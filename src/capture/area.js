// Chrome serializes this entire function into the page's isolated world.
export function selectArea(key, zh) {
  return new Promise((resolve) => {
    const host = document.createElement('div')
    host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important'
    const shadow = host.attachShadow({mode: 'closed'})
    const style = document.createElement('style')
    style.textContent = `
      dialog {
        position:fixed; inset:0; width:100vw; height:100vh; max-width:none; max-height:none;
        margin:0; border:0; padding:0; background:transparent; overflow:hidden;
        cursor:crosshair; user-select:none; touch-action:none; outline:0;
        color:#17233d; font:500 14px/1.35 system-ui,sans-serif;
      }
      dialog::backdrop { background:transparent }
      #box {
        position:absolute; pointer-events:none; box-sizing:border-box;
        box-shadow:0 0 0 200vmax #09143173;
      }
      #box[style] { outline:2px solid #315bef }
      #hint, #size {
        position:absolute; display:flex; align-items:center; gap:12px; white-space:nowrap;
        background:#fff; border-radius:999px; box-shadow:0 4px 20px #09143138;
        padding:10px 15px; pointer-events:none;
      }
      #hint { top:24px; left:50%; transform:translateX(-50%) }
      #hint::before {
        content:''; width:14px; height:12px; border:2px dashed #315bef; border-radius:3px
      }
      kbd { font:600 12px system-ui,sans-serif; color:#45516b; background:#edf1f9; padding:3px 7px; border-radius:6px }
      #size { background:#315bef; color:#fff; padding:5px 10px; font:600 12px/1.5 system-ui,sans-serif; font-variant-numeric:tabular-nums }
      [hidden] { display:none!important }
      @media (max-width:440px) { #hint { font-size:12px; gap:6px; padding:7px } #hint::before { display:none } }
    `
    const dialog = document.createElement('dialog')
    const hint = document.createElement('div')
    const box = document.createElement('div')
    const size = document.createElement('div')
    const escape = document.createElement('kbd')
    hint.id = 'hint'
    box.id = 'box'
    size.id = 'size'
    size.hidden = true
    const label = zh ? '拖动选择截图区域' : 'Drag to select an area'
    escape.textContent = zh ? 'Esc 取消' : 'Esc to cancel'
    hint.append(label, escape)
    dialog.setAttribute('aria-label', label)
    dialog.append(box, hint, size)
    shadow.append(style, dialog)
    document.documentElement.append(host)
    const controller = new AbortController()
    const options = {capture: true, signal: controller.signal, passive: false}
    let start, pointerId, timeout
    function finish(rect = null) {
      if (controller.signal.aborted) return
      controller.abort()
      clearTimeout(timeout)
      dialog.close()
      host.remove()
      delete globalThis[key]
      resolve(rect)
    }
    function stop(event) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    function cancel(event) {
      if (event) stop(event)
      finish()
    }
    function point(event) {
      return {
        x: Math.max(0, Math.min(innerWidth, Math.round(event.clientX))),
        y: Math.max(0, Math.min(innerHeight, Math.round(event.clientY)))
      }
    }
    function drag(event) {
      stop(event)
      if (!start || event.pointerId !== pointerId) return
      const end = point(event)
      const x = Math.min(start.x, end.x)
      const y = Math.min(start.y, end.y)
      const width = Math.abs(end.x - start.x)
      const height = Math.abs(end.y - start.y)
      Object.assign(box.style, {left: x+'px', top: y+'px', width: width+'px', height: height+'px'})
      hint.hidden = true
      size.hidden = false
      const pixels = (start, length) => Math.round((start + length) * devicePixelRatio) - Math.round(start * devicePixelRatio)
      size.textContent = pixels(x, width) + ' × ' + pixels(y, height)
      size.style.left = Math.max(6, Math.min(innerWidth - size.offsetWidth - 6, x)) + 'px'
      size.style.top = Math.min(innerHeight - 34, y >= 42 ? y - 38 : y + height + 8) + 'px'
      return {x, y, width, height, vw: innerWidth, vh: innerHeight}
    }
    globalThis[key] = {finish: () => finish()}
    dialog.addEventListener('pointerdown', (event) => {
      stop(event)
      if (event.button !== 0 || start) return
      start = point(event)
      pointerId = event.pointerId
      dialog.setPointerCapture(pointerId)
      drag(event)
    }, options)
    dialog.addEventListener('pointermove', drag, options)
    dialog.addEventListener('pointerup', (event) => {
      const rect = drag(event)
      if (!rect) return
      if (rect.width < 2 || rect.height < 2) {
        start = null
        size.hidden = true
        hint.hidden = false
        box.removeAttribute('style')
        return
      }
      // Consume the synthetic click before removing the overlay.
      setTimeout(() => finish(rect), 0)
    }, options)
    dialog.addEventListener('click', stop, options)
    dialog.addEventListener('pointercancel', cancel, options)
    dialog.addEventListener('contextmenu', cancel, options)
    dialog.addEventListener('cancel', cancel, options)
    window.addEventListener('wheel', stop, options)
    window.addEventListener('keydown', (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      stop(event)
      if (event.key === 'Escape') finish()
    }, options)
    window.addEventListener('resize', () => finish(), options)
    window.addEventListener('pagehide', () => finish(), options)
    document.addEventListener('visibilitychange', () => { if (document.hidden) finish() }, options)
    timeout = setTimeout(() => finish(), 180000)
    try {
      dialog.showModal()
    } catch {
      finish()
    }
  })
}
