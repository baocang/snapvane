import { outline, render } from './marks.js';

export const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

// A viewport-sized canvas keeps long captures scrollable even at 800% zoom.
export function createViewport(image, state, onResize) {
  const surface = document.querySelector('#sheet');
  const w = document.querySelector('#workspace');
  const canvas = document.querySelector('#preview');
  const ctx = canvas.getContext('2d');
  let zoom = 1;
  let fitMode = 'fit';
  let frame;

  function position(clientX, clientY, limit = true) {
    const { crop } = state();
    const bounds = surface.getBoundingClientRect();
    const x = (clientX - bounds.left) / zoom;
    const y = (clientY - bounds.top) / zoom;
    return { x: crop.x + (limit ? clamp(x, 0, crop.w) : x), y: crop.y + (limit ? clamp(y, 0, crop.h) : y) };
  }

  function draw() {
    frame = null;
    const { crop, items, selected, selection } = state();
    const box = surface.getBoundingClientRect();
    const area = w.getBoundingClientRect();
    const left = Math.max(0, Math.floor(area.left - box.left) - 100);
    const top = Math.max(0, Math.floor(area.top - box.top) - 100);
    const width = Math.min(Math.ceil(box.width) - left, w.clientWidth + 200);
    const height = Math.min(Math.ceil(box.height) - top, w.clientHeight + 200);
    if (width <= 0 || height <= 0) return;

    const ratio = Math.min(devicePixelRatio, 2, 6000 / Math.max(width, height));
    const cw = Math.ceil(width * ratio);
    const ch = Math.ceil(height * ratio);
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
    Object.assign(canvas.style, { left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px' });
    ctx.resetTransform();
    ctx.clearRect(0, 0, cw, ch);
    ctx.save();
    ctx.scale(cw / width, ch / height);
    ctx.translate(-left, -top);
    ctx.scale(zoom, zoom);
    ctx.translate(-crop.x, -crop.y);
    ctx.beginPath();
    ctx.rect(crop.x, crop.y, crop.w, crop.h);
    ctx.clip();
    render(ctx, image, items, crop);
    if (selection) outline(ctx, selection, zoom, crop);
    else if (selected) {
      const d = 5 / zoom;
      outline(ctx, {x: selected.x - d, y: selected.y - d, w: selected.w + d * 2, h: selected.h + d * 2}, zoom);
    }
    ctx.restore();
  }

  function redraw() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function available() {
    const { crop } = state();
    const width = Math.max(1, w.clientWidth - 65) / crop.w;
    const height = Math.max(1, w.clientHeight - 65) / crop.h;
    return { width, fit: Math.min(width, height) };
  }

  function setZoom(value, reset = false, at) {
    const { crop } = state();
    const box = w.getBoundingClientRect();
    const anchor = at ?? { x: box.left + w.clientWidth / 2, y: box.top + w.clientHeight / 2 };
    const point = position(anchor.x, anchor.y);
    const sizes = available();
    fitMode = typeof value === 'string' ? value : null;
    const min = Math.min(0.1, sizes.fit);
    const requested = value === 'fit' ? Math.min(1, sizes.fit) : value === 'width' ? sizes.width : value;
    zoom = clamp(requested, min, 8);
    surface.style.width = crop.w * zoom + 'px';
    surface.style.height = crop.h * zoom + 'px';
    if (reset) w.scrollTo(0, 0);
    else {
      const pos = surface.getBoundingClientRect();
      w.scrollBy(pos.left + (point.x - crop.x) * zoom - anchor.x, pos.top + (point.y - crop.y) * zoom - anchor.y);
    }
    document.querySelector('#zoom-value').textContent = (zoom < 0.1 ? (zoom * 100).toFixed(1) : Math.round(zoom * 100)) + '%';
    document.querySelector('#fit').setAttribute('aria-pressed', fitMode === 'fit');
    document.querySelector('#width').setAttribute('aria-pressed', fitMode === 'width');
    document.querySelector('#zoom-out').disabled = zoom <= min;
    document.querySelector('#zoom-in').disabled = zoom >= 8;
    onResize(zoom);
    redraw();
  }

  function reset() {
    const { width, fit } = available();
    setZoom(fit < Math.min(1, width) * 0.55 ? 'width' : 'fit', true);
  }

  w.addEventListener('scroll', redraw);
  w.addEventListener('wheel', event => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    setZoom(zoom * Math.exp(-event.deltaY * 0.01), false, { x: event.clientX, y: event.clientY });
  }, { passive: false });
  new ResizeObserver(() => setZoom(fitMode || zoom)).observe(w);
  reset();
  return { get zoom() { return zoom; }, position, setZoom, redraw, reset };
}
