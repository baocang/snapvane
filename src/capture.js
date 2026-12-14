import {selectArea} from './capture/area.js'
import {preparePage, pageCommand} from './capture/page.js'

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const cancelled = () => new DOMException('Cancelled', 'AbortError')

// Space calls even across consecutive captures to respect Chrome's two-per-second quota.
let nextFrameAt = 0

function segments(length, viewport) {
  const offsets = [0]
  for (let end = viewport; end < length; end += viewport) offsets.push(Math.min(end, length - viewport))
  return offsets.map((offset, i) => ({
    offset, last: i === offsets.length - 1,
    from: i ? (offsets[i-1] + viewport + offset) / 2 : 0,
    to: i + 1 < offsets.length ? (offset + viewport + offsets[i+1]) / 2 : length
  }))
}

function surface(width, height, memoryError) {
  const ratio = Math.min(1, 32000 / Math.max(width, height), Math.sqrt(80000000 / (width * height)))
  const scaled = ratio < 1
  width = Math.max(1, Math.floor(width * ratio))
  height = Math.max(1, Math.floor(height * ratio))
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d', {alpha:false, willReadFrequently:true})
  if (!ctx || ctx.isContextLost()) throw new Error(memoryError)
  ctx.imageSmoothingQuality = 'high'
  return {
    ctx, width, height, scaled,
    async png() {
      try {
        const blob = await canvas.convertToBlob({type:'image/png'})
        if (!blob.size || ctx.isContextLost()) throw new Error()
        return {blob, width, height, scaled}
      } catch {
        throw new Error(memoryError)
      } finally {
        canvas.width = canvas.height = 1
      }
    }
  }
}

export async function capture(tab, mode, {lang = 'en', onProgress, signal} = {}) {
  const zh = lang === 'zh'
  const changed = zh ? '页面尺寸或位置已改变。请等待页面稳定后重试。' :
    'The page moved or resized. Wait for it to settle and try again.'
  const memoryError = zh ? '无法生成这么大的图片。请缩小网页后重试。' :
    'The image is too large. Zoom out on the page and try again.'
  const restricted = zh ? '无法在此页面操作。请打开普通网页，或尝试截取可见区域。' :
    'Chrome limits access to this page. Try a regular website or capture the visible area.'
  const key = '__snapvane_' + crypto.randomUUID()
  const tabId = tab.id
  const windowId = tab.windowId
  const target = {tabId}
  let interrupted = false
  let injected = false
  let keepAlive

  async function run(func, ...args) {
    const [frame] = await chrome.scripting.executeScript({target, func, args:[key, ...args], injectImmediately:true})
    return frame?.result
  }
  async function restore() {
    if (injected) await run(pageCommand, 'finish').catch(() => {})
  }
  function interrupt() {
    interrupted = true
    void restore()
  }
  const activate = info => { if (info.windowId === windowId && info.tabId !== tabId) interrupt() }
  const close = id => { if (id === tabId) interrupt() }
  const update = (id, info) => { if (id === tabId && info.status === 'loading') interrupt() }
  function guard() {
    if (interrupted || signal?.aborted) throw cancelled()
  }
  async function active() {
    guard()
    const current = await chrome.tabs.get(tabId).catch(() => null)
    if (!current?.active || current.windowId !== windowId) throw cancelled()
    guard()
  }

  async function frame(validate) {
    let data
    for (let attempt = 0; attempt < 2; attempt++) {
      await sleep(Math.max(55, nextFrameAt - performance.now()))
      await active()
      if (validate) await validate()
      guard()
      nextFrameAt = performance.now() + 545
      try {
        data = await chrome.tabs.captureVisibleTab(windowId, {format:'png'})
        break
      } catch (error) {
        guard()
        if (attempt || !/MAX_CAPTURE_VISIBLE_TAB|quota/i.test(error.message)) {
          throw new Error(zh ? '无法截取此标签页。请返回网页并重新打开 Snapvane。' :
            'Could not capture this tab. Return to the page and reopen Snapvane.')
        }
        nextFrameAt = performance.now() + 1100
      }
    }
    await active()
    if (validate) await validate()
    // Decode locally. No host permissions or remote image requests are needed.
    const binary = atob(data.slice(data.indexOf(',') + 1))
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    const blob = new Blob([bytes], {type:'image/png'})
    return {blob, image: await createImageBitmap(blob)}
  }

  async function single() {
    let rect
    if (mode === 'area') {
      injected = true
      keepAlive = setInterval(() => { active().catch(interrupt) }, 15000)
      rect = await run(selectArea, zh).catch(() => { throw new Error(restricted) })
      clearInterval(keepAlive)
      if (!rect) throw cancelled()
      injected = false
    }
    const {image, blob} = await frame()
    try {
      guard()
      if (!rect && image.width <= 32000 && image.height <= 32000 && image.width * image.height <= 80000000) {
        return {blob, width:image.width, height:image.height, scaled:false}
      }
      const sx = rect ? image.width / rect.vw : 1
      const sy = rect ? image.height / rect.vh : 1
      const x = rect ? Math.round(rect.x * sx) : 0
      const y = rect ? Math.round(rect.y * sy) : 0
      const width = rect ? Math.max(1, Math.round((rect.x + rect.width) * sx) - x) : image.width
      const height = rect ? Math.max(1, Math.round((rect.y + rect.height) * sy) - y) : image.height
      const output = surface(width, height, memoryError)
      output.ctx.drawImage(image, x, y, width, height, 0, 0, output.width, output.height)
      return output.png()
    } finally {
      image.close()
    }
  }

  async function full() {
    injected = true
    const page = await run(preparePage).catch(() => { throw new Error(restricted) })
    if (!page?.width || !page.height) throw new Error(restricted)
    if (Math.ceil(page.fullWidth/page.width) * Math.ceil(page.fullHeight/page.height) > 240) {
      throw new Error(zh ? '网页超过 240 屏，请缩小网页后重试。' : 'This page spans over 240 screens. Zoom out and try again.')
    }
    const columns = segments(page.fullWidth, page.width)
    const rows = segments(page.fullHeight, page.height)
    const total = columns.length * rows.length
    let count = 0
    let output, sx, sy
    await onProgress?.(count, total)
    for (const row of rows) {
      for (const col of columns) {
        guard()
        const inspect = pos => {
          guard()
          if (!pos) throw cancelled()
          if (['vw', 'vh', 'width', 'height', 'dpr'].some(k => pos[k] !== page[k]) ||
              Math.abs(pos.left - col.offset) > 1 || Math.abs(pos.top - row.offset) > 1) throw new Error(changed)
          return pos
        }
        const pos = inspect(await run(pageCommand, 'move', col.offset, row.offset, col.last, row.last))
        const {image} = await frame(async () => inspect(await run(pageCommand, 'inspect')))
        try {
          guard()
          if (!output) {
            sx = image.width / page.vw
            sy = image.height / page.vh
            output = surface(Math.round(page.fullWidth * sx), Math.round(page.fullHeight * sy), memoryError)
          }
          if (image.width !== Math.round(page.vw*sx) || image.height !== Math.round(page.vh*sy)) throw new Error(changed)
          // Split the overlapping final tiles at their midpoint. Round common
          // destination edges once, so fractional zoom never leaves a gap.
          const dx = value => Math.round(value * output.width / page.fullWidth)
          const dy = value => Math.round(value * output.height / page.fullHeight)
          const px = value => Math.max(0, Math.min(image.width, Math.round((pos.x + value - pos.left) * sx)))
          const py = value => Math.max(0, Math.min(image.height, Math.round((pos.y + value - pos.top) * sy)))
          output.ctx.drawImage(image,
            px(col.from), py(row.from), px(col.to)-px(col.from), py(row.to)-py(row.from),
            dx(col.from), dy(row.from), dx(col.to)-dx(col.from), dy(row.to)-dy(row.from))
        } finally {
          image.close()
        }
        await onProgress?.(++count, total)
      }
    }
    // Release page input and restore scroll before the potentially slow PNG encode.
    await restore()
    injected = false
    guard()
    return output.png()
  }

  signal?.addEventListener('abort', interrupt, {once:true})
  chrome.tabs.onActivated.addListener(activate)
  chrome.tabs.onRemoved.addListener(close)
  chrome.tabs.onDetached.addListener(close)
  chrome.tabs.onUpdated.addListener(update)
  try {
    await active()
    const result = mode === 'full' ? await full() : await single()
    guard()
    return result
  } catch (error) {
    guard()
    throw error
  } finally {
    clearInterval(keepAlive)
    signal?.removeEventListener('abort', interrupt)
    chrome.tabs.onActivated.removeListener(activate)
    chrome.tabs.onRemoved.removeListener(close)
    chrome.tabs.onDetached.removeListener(close)
    chrome.tabs.onUpdated.removeListener(update)
    await restore()
  }
}
