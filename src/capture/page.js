// Every function passed to chrome.scripting.executeScript must be self-contained.
export function preparePage(key) {
  const root = document.scrollingElement || document.documentElement
  const vw = innerWidth
  const vh = innerHeight
  let scroller = root
  const pinned = []
  const fixed = []
  let bestArea = vw * vh * 0.30
  const lookForPane = root.scrollHeight <= vh + 2 && root.scrollWidth <= vw + 2
  const elements = document.querySelectorAll('body,body *')
  for (const element of elements) {
    const css = getComputedStyle(element)
    if (css.position === 'fixed') fixed.push(element)
    if (css.position === 'sticky') pinned.push(element)
    // Web apps often have a static shell around a single scrolling document.
    if (!lookForPane || element === root || !['auto','scroll','overlay'].includes(css.overflowY)) continue
    const area = element.clientWidth * element.clientHeight
    if (area <= bestArea || element.scrollHeight <= element.clientHeight + 2) continue
    const rect = element.getBoundingClientRect()
    if (rect.x < -1 || rect.y < -1 || rect.right > vw + 1 || rect.bottom > vh + 1 ||
        Math.abs(rect.width - element.offsetWidth) > 1 || Math.abs(rect.height - element.offsetHeight) > 1) continue
    scroller = element
    bestArea = area
  }
  const pane = scroller !== root
  const originalX = scroller.scrollLeft
  const originalY = scroller.scrollTop
  const rtl = getComputedStyle(scroller).direction === 'rtl'
  const undo = []
  const originalStyles = new Map()
  const events = new AbortController()
  const options = {capture: true, signal: events.signal, passive: false}
  let timer
  function change(element, property, value) {
    const css = element.style
    const previous = css.getPropertyValue(property)
    const priority = css.getPropertyPriority(property)
    if (!originalStyles.has(element)) {
      originalStyles.set(element, {raw:element.getAttribute('style'), css:css.cssText})
    }
    undo.push(() => css.setProperty(property, previous, priority))
    css.setProperty(property, value, 'important')
  }
  function finish() {
    if (events.signal.aborted) return
    events.abort()
    clearTimeout(timer)
    delete globalThis[key]
    for (const restore of undo.reverse()) restore()
    // CSSOM normalizes whitespace and colors. Keep the original attribute when
    // the page has not changed other properties during capture.
    for (const [element, {raw,css}] of originalStyles) {
      if (element.style.cssText !== css) continue
      // Read first to synchronize Chrome's lazily serialized style attribute.
      if (element.getAttribute('style') === raw) continue
      if (raw === null) element.removeAttribute('style')
      else element.setAttribute('style', raw)
    }
    scroller.scrollTo({left:originalX, top:originalY, behavior:'instant'})
  }
  function heartbeat() {
    clearTimeout(timer)
    // Restore the page even if the extension is disabled or the worker exits.
    timer = setTimeout(finish, 15000)
  }
  function block(event) {
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  function geometry() {
    const rect = pane ? scroller.getBoundingClientRect() : null
    const width = pane ? scroller.clientWidth : innerWidth
    const height = pane ? scroller.clientHeight : innerHeight
    const fullWidth = Math.max(width, scroller.scrollWidth)
    const fullHeight = Math.max(height, scroller.scrollHeight)
    return {
      vw: innerWidth, vh: innerHeight, dpr: devicePixelRatio,
      x: pane ? rect.left + scroller.clientLeft : 0,
      y: pane ? rect.top + scroller.clientTop : 0, width, height,
      fullWidth, fullHeight, top: scroller.scrollTop,
      left: scroller.scrollLeft + (rtl ? fullWidth - width : 0)
    }
  }
  try {
    heartbeat()
    window.addEventListener('pagehide', finish, options)
    document.addEventListener('visibilitychange', () => { if (document.hidden) finish() }, options)
    window.addEventListener('wheel', block, options)
    window.addEventListener('touchmove', block, options)
    window.addEventListener('keydown', event => {
      if (event.key === 'Escape') { block(event); finish() }
      if (['PageUp','PageDown',' ','ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Home','End'].includes(event.key)) block(event)
    }, options)
    for (const element of new Set([scroller, ...(pane ? [] : [document.documentElement, document.body])])) {
      if (!element) continue
      change(element, 'scroll-behavior', 'auto')
      change(element, 'scroll-snap-type', 'none')
      change(element, 'scrollbar-width', 'none')
      change(element, 'overflow-anchor', 'none')
    }
    if (scroller.scrollHeight > scroller.clientHeight || scroller.scrollWidth > scroller.clientWidth) {
      // A sticky element keeps its normal place in document flow on every tile.
      for (const element of pinned) {
        if (!scroller.contains(element) || element === scroller) continue
        change(element, 'transition-property', 'none')
        change(element, 'position', 'relative')
        for (const side of ['top','bottom','left','right']) change(element, side, 'auto')
      }
    }
    const initial = geometry()
    const overlays = []
    for (const element of fixed) {
      if (element.contains(scroller) || element.contains(document.body)) continue
      const rect = element.getBoundingClientRect()
      if (!rect.width || !rect.height || rect.width * rect.height >= vw * vh * 0.8) continue
      // Preserve fixed controls once, on the tile nearest their viewport edge.
      overlays.push({
        element, bottom: rect.top + rect.height / 2 > vh / 2,
        right: rect.left + rect.width / 2 > vw / 2,
        old: element.style.getPropertyValue('opacity'),
        priority: element.style.getPropertyPriority('opacity')
      })
    }
    for (const {element,old} of overlays) {
      change(element, 'transition-property', 'none')
      change(element, 'opacity', old)
    }
    function inspect() {
      if (!scroller.isConnected || events.signal.aborted || document.hidden) return null
      heartbeat()
      return geometry()
    }
    async function move(x,y,lastX,lastY) {
      if (!inspect()) return null
      for (const {element, bottom, right, old, priority} of overlays) {
        const show = (bottom ? lastY : y === 0) && (right ? lastX : x === 0)
        element.style.setProperty('opacity', show ? old : '0', show ? priority : 'important')
      }
      scroller.scrollTo({left: x - (rtl ? initial.fullWidth - initial.width : 0), top: y, behavior:'instant'})
      // Let scroll listeners, virtual lists and lazy image requests run before capture.
      await Promise.race([
        new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
        new Promise(resolve => setTimeout(resolve, 250))
      ])
      const pending = [...document.images].filter(img => {
        if (img.complete || !img.currentSrc) return false
        const r = img.getBoundingClientRect()
        return r.top < vh && r.bottom > 0 && r.left < vw && r.right > 0
      })
      if (pending.length) await Promise.race([
        Promise.allSettled(pending.map(img => img.decode())),
        new Promise(resolve => setTimeout(resolve, 800))
      ])
      return inspect()
    }
    globalThis[key] = {move, finish, inspect}
    return initial
  } catch (error) {
    finish()
    throw error
  }
}

export function pageCommand(key, command, ...args) {
  return globalThis[key]?.[command](...args) ?? null
}
