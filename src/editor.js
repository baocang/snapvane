import {
  ArrowUpRight, Check, ChevronDown, ChevronLeft, Copy, CopyPlus, Crop, Download, EyeOff,
  Hash, Highlighter, Keyboard, Maximize, Minus, MousePointer2, MoveHorizontal, Pencil,
  Plus, Redo2, Square, Trash2, Type, Undo2, X
} from 'lucide';
import { getItem, saveItem } from './db.js';
import { icon, t } from './ui.js';
import { contains, font, handles, hit, move, pathBox, pixels, rect, render, textBox } from './editor/marks.js';
import { clamp, createViewport } from './editor/viewport.js';

const $ = id => document.getElementById(id);
const sheet = $('sheet');
const workspace = $('workspace');
const entry = $('text-entry');
const measure = document.createElement('canvas').getContext('2d');
const mod = /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl+';
const tools = {
  select: [MousePointer2, t('Select', '选择'), 'V', t('Drag to move an annotation. Double-click text to edit it.', '拖动标注可移动，双击文字可编辑。')],
  crop: [Crop, t('Crop', '裁剪'), 'C', t('Drag to select an area. Press Enter to crop.', '拖动选择范围，按回车键裁剪。')],
  arrow: [ArrowUpRight, t('Arrow', '箭头'), 'A', t('Hold Shift to snap the arrow to 45° angles.', '按住 Shift 可将箭头吸附到 45° 的倍数。')],
  box: [Square, t('Box', '矩形'), 'R', t('Hold Shift to draw a square.', '按住 Shift 可绘制正方形。')],
  pen: [Pencil, t('Draw', '画笔'), 'P', t('Drag to draw freehand.', '拖动鼠标自由绘制。')],
  marker: [Highlighter, t('Highlight', '荧光笔'), 'H', t('Hold Shift to highlight a straight line.', '按住 Shift 可绘制直线。')],
  text: [Type, t('Text', '文字'), 'T', t('Click to type. Shift + Enter adds a line.', '点击输入文字，按 Shift + 回车键换行。')],
  number: [Hash, t('Steps', '步骤'), 'N', t('Click to add numbered steps.', '点击添加带编号的步骤。')],
  redact: [EyeOff, t('Redact', '遮挡'), 'B', t('Drag to cover sensitive content. The original stays in your library.', '拖动遮挡敏感信息。原图仍保留在图库中。')]
};
const colors = [
  ['#ea3952', t('Red', '红色')], ['#ffaf24', t('Orange', '橙色')], ['#ffe438', t('Yellow', '黄色')],
  ['#009866', t('Green', '绿色')], ['#315bef', t('Blue', '蓝色')], ['#8548d2', t('Purple', '紫色')],
  ['#17233d', t('Ink', '深色')], ['#ffffff', t('White', '白色')]
];
const weights = { pen: [2, 4, 8], arrow: [3, 5, 9], box: [2, 4, 8], marker: [10, 18, 28], text: [16, 24, 36], number: [22, 32, 44] };
let tool = 'arrow';
let color = colors[0][0];
let markerColor = colors[2][0];
let weight = 1;
let item, image, view, current, initial, saved;
let selected = -1, selection = null, editing = null, gesture = null, space = false, busy = false;
let noticeTimer, edgeFrame;
const undoStack = [], redoStack = [];

function notice(message, link = false) {
  $('notice').textContent = message;
  if (link) {
    const a = document.createElement('a');
    a.textContent = t('Open library', '打开图库');
    a.href = 'library.html';
    $('notice').append(a);
  }
  $('notice').hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { $('notice').hidden = true; }, 3800);
}

function button(id, glyph, label, action, visible = false, key = '') {
  const element = $(id);
  element.title = label + (key ? ' (' + key + ')' : '');
  element.setAttribute('aria-label', label);
  element.innerHTML = icon(glyph, 18) + (visible ? '<span>' + label + '</span>' : '');
  if (action) element.onclick = action;
}

function initControls() {
  $('tools').setAttribute('aria-label', t('Annotation tools', '标注工具'));
  $('tools').innerHTML = Object.entries(tools).map(([name, [glyph, label, key]]) =>
    (['arrow', 'redact'].includes(name) ? '<span class="tool-break"></span>' : '') +
    `<button data-tool="${name}" title="${label} (${key})" aria-label="${label}">${icon(glyph, 21)}<span>${label}</span></button>`
  ).join('') + '<button id="help" class="icon-btn"></button>';
  for (const el of document.querySelectorAll('[data-tool]')) el.onclick = () => choose(el.dataset.tool);
  const help = t('Keyboard shortcuts', '快捷键');
  button('help', Keyboard, help, () => $('shortcut-dialog').showModal(), false, '?');
  button('close-help', X, t('Close', '关闭'), () => $('shortcut-dialog').close());
  $('shortcut-title').textContent = help;
  const undo = t('Undo', '撤销'), redo = t('Redo', '重做'), copy = t('Copy', '复制'), download = t('Download', '下载');
  const save = t('Save copy', '保存副本');
  $('shortcuts').innerHTML = [
    ...Object.values(tools).map(([, text, key]) => [text, key]),
    [undo, mod + 'Z'], [redo, mod + 'Shift+Z'], [copy, mod + 'C'], [download + ' PNG', mod + 'S'],
    [save, mod + 'Shift+S'], [t('Pan', '平移'), t('Space + drag', '空格 + 拖动')], [t('Cancel', '取消'), 'Esc']
  ].map(([text,key]) => `<dt>${text}</dt><dd>${key}</dd>`).join('');
  button('undo', Undo2, undo, () => historyStep(false), false, mod + 'Z');
  button('redo', Redo2, redo, () => historyStep(true), false, mod + 'Shift+Z');
  button('copy', Copy, copy, () => output('copy'), true, mod + 'C');
  button('save', CopyPlus, save, () => output('save'), true, mod + 'Shift+S');
  button('download', Download, download, () => output('download'), true, mod + 'S');
  button('formats', ChevronDown, t('Download format', '下载格式'));
  for (const el of document.querySelectorAll('[data-mime]')) el.onclick = () => {
    $('format-menu').hidePopover();
    output('download', el.dataset.mime);
  };
  button('zoom-out', Minus, t('Zoom out', '缩小'), () => view.setZoom(view.zoom / 1.25));
  button('zoom-in', Plus, t('Zoom in', '放大'), () => view.setZoom(view.zoom * 1.25));
  $('zoom-value').title = t('Actual size', '实际大小');
  $('zoom-value').onclick = () => view.setZoom(1);
  button('fit', Maximize, t('Fit page', '适合页面'), () => view.setZoom('fit', true), true);
  button('width', MoveHorizontal, t('Fit width', '适合宽度'), () => view.setZoom('width'), true);
  entry.setAttribute('aria-label', t('Annotation text', '标注文字'));
}

function state() {
  const items = current.items.slice();
  if (editing && editing.index >= 0) items[editing.index] = null;
  if (gesture?.mark) items[gesture.index] = gesture.mark;
  return { crop: current.crop, items, selected: items[selected], selection };
}

function choose(name) {
  if (gesture) return;
  finishText();
  tool = name;
  selected = -1;
  selection = null;
  update();
}

function update() {
  for (const el of document.querySelectorAll('[data-tool]')) el.setAttribute('aria-pressed', el.dataset.tool === tool);
  $('undo').disabled = !undoStack.length;
  $('redo').disabled = !redoStack.length;
  $('dimensions').textContent = `${current.crop.w} × ${current.crop.h} px`;
  $('hint').textContent = editing ? tools.text[3]
    : tool === 'select' || tool === 'crop' ? t('Hold Space and drag to pan.', '按住空格键并拖动可平移画布。') : tools[tool][3];
  for (const id of ['download', 'formats', 'copy', 'save']) $(id).disabled = busy || !!selection;
  properties();
  cursor();
  view.redraw();
}

function properties() {
  const bar = $('properties');
  const mark = editing?.mark || current.items[selected];
  const type = mark?.tool || tool;
  const separator = '<span class="editor-divider"></span>';
  let html = '<strong>' + tools[type][1] + '</strong>' + separator;
  if (type === 'crop' && selection) {
    const box = pixels(selection);
    html += `<span id="crop-size">${box.w} × ${box.h} px</span><button id="apply-crop" class="btn primary">${icon(Check, 16)}${t('Apply', '应用')}</button><button class="option-action" id="cancel-crop">${t('Cancel', '取消')}</button>`;
  } else if (weights[type]) {
    const active = mark?.color || (type === 'marker' ? markerColor : color);
    const labels = [t('Small', '小'), t('Medium', '中'), t('Large', '大')];
    html += '<div class="swatches">' + colors.map(([value,label]) =>
      `<button class="swatch" title="${label}" aria-label="${label}" aria-pressed="${active === value}" data-color="${value}"></button>`
    ).join('') + '</div>' + separator + '<div class="weights">' + labels.map((label,i) =>
      `<button class="weight" title="${label}" aria-label="${label}" aria-pressed="${(mark?.weight ?? weight) === i}" data-weight="${i}" ${['text','number'].includes(type) ? 'data-text' : ''}></button>`
    ).join('') + '</div>';
  } else {
    html += '<span class="property-caption">' + (type === 'redact' ? t('Solid cover', '实色遮挡') : tools[type][3]) + '</span>';
  }
  if (editing) html += `<button id="finish-text" class="btn primary">${icon(Check, 16)}${t('Done', '完成')}</button>`;
  else if (mark) html += `<button id="delete-mark" class="option-action">${icon(Trash2, 16)}${t('Delete', '删除')}</button>`;
  bar.innerHTML = html;
  for (const el of bar.querySelectorAll('.swatch')) {
    const value = el.dataset.color;
    el.style.background = value;
    el.style.setProperty('--swatch', value === '#ffffff' ? '#8797b0' : value);
    el.onclick = () => {
      if (editing) {
        editing.mark = { ...mark, color: value };
        layoutEntry(view.zoom);
        properties();
      } else if (mark) replace({ ...mark, color: value });
      else {
        if (type === 'marker') markerColor = value;
        else color = value;
        properties();
      }
    };
  }
  for (const el of bar.querySelectorAll('.weight')) {
    const i = Number(el.dataset.weight);
    el.style.setProperty('--stroke', [2, 4, 7][i] + 'px');
    el.style.setProperty('--type', [12, 16, 20][i] + 'px');
    el.onclick = () => {
      if (!mark) { weight = i; properties(); return; }
      const size = weights[type][i] * mark.scale;
      let updated = { ...mark, size, weight: i };
      if (editing) {
        editing.mark = updated;
        layoutEntry(view.zoom);
        properties();
        return;
      }
      if (type === 'text') updated = textBox(measure, updated);
      if (updated.points) updated = pathBox(updated);
      if (type === 'number') updated = { ...updated, x: mark.x + (mark.w - size) / 2, y: mark.y + (mark.h - size) / 2, w: size, h: size };
      replace(updated);
    };
  }
  if ($('apply-crop')) {
    $('apply-crop').onclick = applyCrop;
    $('cancel-crop').onclick = () => choose('select');
  }
  if ($('delete-mark')) $('delete-mark').onclick = removeSelected;
  if ($('finish-text')) $('finish-text').onclick = () => finishText();
}

function commit(items, crop = current.crop, index = -1) {
  const resized = current.crop !== crop;
  undoStack.push(current);
  if (undoStack.length > 150) undoStack.shift();
  redoStack.length = 0;
  current = { items, crop };
  selected = index;
  selection = null;
  if (resized) view.reset();
  update();
}

function replace(mark) {
  const items = current.items.slice();
  items[selected] = mark;
  commit(items, current.crop, selected);
}

function removeSelected() {
  if (selected >= 0) commit(current.items.filter((_, i) => i !== selected));
}

function historyStep(forward) {
  if (gesture) return;
  const stack = forward ? redoStack : undoStack;
  if (selection) { choose('select'); return; }
  const next = stack.pop();
  if (!next) return;
  const resized = next.crop !== current.crop;
  (forward ? undoStack : redoStack).push(current);
  current = next;
  selected = -1;
  if (resized) view.reset();
  update();
}

function applyCrop() {
  if (!selection || gesture) return;
  const box = pixels(selection);
  tool = 'select';
  if (box.w === current.crop.w && box.h === current.crop.h) choose(tool);
  else commit(current.items, box);
}

async function output(mode, type = 'image/png') {
  if (busy || gesture) return;
  finishText();
  if (selection) return notice(t('Apply or cancel the crop first.', '请先应用或取消裁剪。'));
  busy = true;
  update();
  const snapshot = current;
  const { crop, items } = snapshot;
  try {
    const canvas = new OffscreenCanvas(crop.w, crop.h);
    const ctx = canvas.getContext('2d');
    if (type === 'image/jpeg') {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, crop.w, crop.h);
    }
    ctx.translate(-crop.x, -crop.y);
    render(ctx, image, items, crop);
    const result = canvas.convertToBlob({ type, quality: 0.95 });
    if (mode === 'copy') {
      await navigator.clipboard.write([new ClipboardItem({ [type]: result })]);
      notice(t('Image copied', '图片已复制'));
    } else {
      const blob = await result;
      if (mode === 'save') {
        await saveItem({ kind: 'image', blob, width: crop.w, height: crop.h, name: item.name.slice(0, 110) + t(' – Copy', ' - 副本') });
        saved = snapshot;
        notice(t('Copy saved to your library', '副本已保存至图库'), true);
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = item.name + (type === 'image/png' ? '.png' : '.jpg');
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      }
    }
  } catch {
    notice(mode === 'copy' ? t('Could not copy. Try downloading the image.', '无法复制，请尝试下载图片。')
      : mode === 'save' ? t('Could not save. Check free space or download a copy.', '无法保存。请检查可用空间或下载副本。')
      : t('Could not export. Try cropping a smaller area.', '无法导出，请尝试裁剪更小的区域。'));
  } finally {
    busy = false;
    update();
  }
}

function startText(mark, index = -1) {
  editing = { mark, index };
  selected = -1;
  entry.value = mark.text || '';
  entry.hidden = false;
  layoutEntry(view.zoom);
  entry.focus({ preventScroll: true });
  entry.select();
  update();
}

function layoutEntry(zoom) {
  if (!editing) return;
  const { crop } = current;
  const mark = textBox(measure, { ...editing.mark, text: entry.value });
  const left = (mark.x - crop.x) * zoom;
  const top = (mark.y - crop.y) * zoom;
  Object.assign(entry.style, {
    left: left + 'px', top: top + 'px', color: mark.color,
    font: font(mark.size * zoom), lineHeight: '1.3',
    width: Math.min(crop.w * zoom - left, Math.max(80, mark.w * zoom + 12)) + 'px',
    height: Math.min(crop.h * zoom - top, mark.h * zoom + 3) + 'px'
  });
}

function finishText(cancel = false) {
  if (!editing) return;
  const { mark, index } = editing;
  const text = entry.value.trimEnd();
  editing = null;
  entry.hidden = true;
  if (cancel || !text || (mark.text === text && mark === current.items[index])) return update();
  const items = current.items.slice();
  items[index >= 0 ? index : items.length] = textBox(measure, { ...mark, text });
  commit(items);
}

function markAt(point) {
  return current.items.findLastIndex(m => hit(m, point, 5 / view.zoom));
}

function cropAction(p) {
  if (!selection) return '';
  const handle = handles(selection).find(([, x, y]) => Math.hypot(x - p.x, y - p.y) <= 10 / view.zoom);
  return handle?.[0] || (contains(selection, p) ? 'move' : '');
}

function cursor(point) {
  let value = 'crosshair';
  if (gesture?.mode === 'pan') value = 'grabbing';
  else if (space) value = 'grab';
  else if (tool === 'select') value = point && markAt(point) >= 0 ? 'move' : 'default';
  else if (tool === 'text') value = 'text';
  else if (tool === 'crop' && point) {
    const handle = cropAction(point);
    if (handle) value = handle === 'move' ? 'move' : handle + '-resize';
  }
  sheet.style.cursor = value;
}

function begin(event) {
  if (event.target === entry || gesture || event.button > 1) return;
  event.preventDefault();
  finishText();
  workspace.focus({ preventScroll: true });
  const p = view.position(event.clientX, event.clientY);
  const { crop, items } = current;
  const scale = clamp(1 / view.zoom, 0.25, 5);
  const mark = { tool, color: tool === 'marker' ? markerColor : color, size: weights[tool]?.[weight] * scale || 1, scale, weight };
  let mode = tool, index = items.length;
  if (event.button === 1 || space) mode = 'pan';
  else if (tool === 'select') {
    index = selected = markAt(p);
    mode = selected < 0 ? 'pan' : 'move';
    update();
  } else if (tool === 'text') {
    const i = markAt(p);
    if (items[i]?.tool === 'text') return startText(items[i], i);
    const x = clamp(p.x, crop.x, Math.max(crop.x, crop.x + crop.w - 70 / view.zoom));
    const y = clamp(p.y, crop.y, Math.max(crop.y, crop.y + crop.h - mark.size * 1.3));
    return startText({ ...mark, x, y });
  } else if (tool === 'number') {
    const number = items.reduce((max, m) => Math.max(max, m.number || 0), 0) + 1;
    return commit([...items, { ...mark, x: p.x - mark.size / 2, y: p.y - mark.size / 2, w: mark.size, h: mark.size, number }]);
  }
  sheet.setPointerCapture(event.pointerId);
  gesture = {
    mode, start: p, index, base: mark, points: [p], id: event.pointerId, origin: selection, handle: cropAction(p),
    clientX: event.clientX, clientY: event.clientY, left: workspace.scrollLeft, top: workspace.scrollTop
  };
  cursor(p);
}

function cropDrag(p) {
  const { origin, handle, start } = gesture;
  const { crop } = current;
  if (!handle) return rect(start, p);
  if (handle === 'move') {
    return {
      ...origin, x: clamp(origin.x + p.x - start.x, crop.x, crop.x + crop.w - origin.w),
      y: clamp(origin.y + p.y - start.y, crop.y, crop.y + crop.h - origin.h)
    };
  }
  const a = { x: handle.includes('w') ? p.x : origin.x, y: handle.includes('n') ? p.y : origin.y };
  const b = { x: handle.includes('e') ? p.x : origin.x + origin.w, y: handle.includes('s') ? p.y : origin.y + origin.h };
  return rect(a, b);
}

function drag(event) {
  const g = gesture;
  if (g.mode === 'pan') {
    workspace.scrollTo(g.left + g.clientX - event.clientX, g.top + g.clientY - event.clientY);
    return;
  }
  const { start, mode, base } = g;
  const p = view.position(event.clientX, event.clientY);
  const dx = p.x - start.x, dy = p.y - start.y;
  const { crop } = current;
  if (mode === 'move') {
    const m = current.items[g.index];
    const margin = 2 / view.zoom;
    g.mark = move(m, clamp(dx, crop.x - m.x - m.w + margin, crop.x + crop.w - margin - m.x),
      clamp(dy, crop.y - m.y - m.h + margin, crop.y + crop.h - margin - m.y));
    if (Math.hypot(dx, dy) * view.zoom < 1) g.mark = null;
  } else if (mode === 'crop') {
    selection = cropDrag(p);
    const box = pixels(selection);
    if ($('crop-size')) $('crop-size').textContent = `${box.w} × ${box.h} px`;
  } else if (mode === 'box' || mode === 'redact') {
    if (event.shiftKey && mode === 'box') {
      const side = Math.min(Math.abs(dx), Math.abs(dy));
      p.x = start.x + Math.sign(dx) * side;
      p.y = start.y + Math.sign(dy) * side;
    }
    g.mark = { ...base, ...rect(start, p) };
    if (g.mark.w < 1 || g.mark.h < 1) g.mark = null;
  } else if (mode === 'arrow' || (mode === 'marker' && event.shiftKey)) {
    const length = Math.hypot(dx, dy);
    if (event.shiftKey) {
      const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4;
      p.x = start.x + Math.cos(angle) * length;
      p.y = start.y + Math.sin(angle) * length;
    }
    g.mark = length * view.zoom > 3 ? pathBox({ ...base, points: [start, p] }) : null;
  } else {
    const last = g.points.at(-1);
    if (last.x !== p.x || last.y !== p.y) g.points.push(p);
    g.mark = pathBox({ ...base, points: g.points });
  }
  view.redraw();
}

function edgeScroll(event) {
  cancelAnimationFrame(edgeFrame);
  if (!gesture || gesture.mode === 'pan') return;
  const box = workspace.getBoundingClientRect();
  const velocity = (x, min, max) => clamp(Math.min(0, x - min - 24) + Math.max(0, x - max + 24), -30, 30);
  const dx = velocity(event.clientX, box.left, box.right), dy = velocity(event.clientY, box.top, box.bottom);
  if (!dx && !dy) return;
  edgeFrame = requestAnimationFrame(() => {
    if (!gesture) return;
    const { scrollTop, scrollLeft } = workspace;
    workspace.scrollBy(dx, dy);
    if (scrollTop !== workspace.scrollTop || scrollLeft !== workspace.scrollLeft) {
      drag(event);
      edgeScroll(event);
    }
  });
}

function end(event) {
  if (!gesture || (event && event.pointerId !== gesture.id)) return;
  cancelAnimationFrame(edgeFrame);
  if (event) drag(event);
  const { id, mark, index, mode, origin } = gesture;
  gesture = null;
  if (sheet.hasPointerCapture(id)) sheet.releasePointerCapture(id);
  if (!event) selection = origin;
  else if (mode === 'crop') selection = selection.w >= 1 && selection.h >= 1 ? pixels(selection) : origin;
  else if (mark) {
    const items = current.items.slice();
    items[index] = mark;
    commit(items, current.crop, mode === 'move' ? index : -1);
    return;
  }
  update();
}

function keyboard(event) {
  if (event.isComposing || $('shortcut-dialog').open || $('format-menu').matches(':popover-open')) return;
  const key = event.key.toLowerCase();
  if (editing) {
    if (key === 'escape' || (key === 'enter' && !event.shiftKey)) {
      event.preventDefault();
      finishText(key === 'escape');
    }
    return;
  }
  if (key === 'escape') {
    if (gesture) end();
    else choose('select');
    return;
  }
  if (gesture || event.altKey) return;
  if (event.ctrlKey || event.metaKey) {
    if (key === 'z' || key === 'y') historyStep(event.shiftKey || key === 'y');
    else if (key === 's') output(event.shiftKey ? 'save' : 'download');
    else if (key === 'c') output('copy');
    else return;
  } else if (key === '?') $('shortcut-dialog').showModal();
  else if (key === 'delete' || key === 'backspace') removeSelected();
  else if (key === 'enter' && selection) applyCrop();
  else if (key === ' ' && !event.target.matches('button:focus-visible, a:focus-visible')) { space = true; cursor(); }
  else if (key === '=' || key === '+') view.setZoom(view.zoom * 1.25);
  else if (key === '-') view.setZoom(view.zoom / 1.25);
  else if (key === '0') view.reset();
  else {
    const name = Object.keys(tools).find(id => tools[id][2] === key.toUpperCase());
    if (!name) return;
    choose(name);
  }
  event.preventDefault();
}

function events() {
  $('properties').addEventListener('pointerdown', event => {
    // Keep the textarea focused while applying inline formatting.
    if (editing) event.preventDefault();
  });
  entry.addEventListener('input', () => layoutEntry(view.zoom));
  entry.addEventListener('blur', () => finishText());
  sheet.addEventListener('pointerdown', begin);
  sheet.addEventListener('pointermove', e => {
    if (!gesture) cursor(view.position(e.clientX, e.clientY));
    else if (gesture.id === e.pointerId) { drag(e); edgeScroll(e); }
  });
  sheet.addEventListener('pointerup', end);
  sheet.addEventListener('pointercancel', () => end());
  sheet.addEventListener('lostpointercapture', () => end());
  sheet.addEventListener('dblclick', e => {
    if (tool !== 'select' || editing) return;
    const index = markAt(view.position(e.clientX, e.clientY));
    if (current.items[index]?.tool === 'text') startText(current.items[index], index);
  });
  window.addEventListener('keydown', keyboard);
  window.addEventListener('keyup', e => { if (e.key === ' ') { space = false; cursor(); } });
  window.addEventListener('blur', () => { space = false; end(); cursor(); });
  window.addEventListener('beforeunload', e => {
    const textChanged = editing && ((editing.mark.text || '') !== entry.value ||
      (editing.index >= 0 && editing.mark !== current.items[editing.index]));
    if ((current !== initial && current !== saved) || textChanged) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
}

async function start() {
  const library = t('Back to library', '返回图库');
  const home = document.querySelector('.editor-brand');
  home.title = library;
  home.setAttribute('aria-label', library);
  home.insertAdjacentHTML('afterbegin', icon(ChevronLeft, 17));
  $('message').textContent = t('Opening image…', '正在打开图片…');
  item = await getItem(new URL(location.href).searchParams.get('id'));
  if (item?.kind !== 'image') throw new Error('Missing image');
  image = await createImageBitmap(item.blob);
  initial = current = { crop: { x: 0, y: 0, w: image.width, h: image.height }, items: [] };
  $('filename').textContent = $('filename').title = item.name;
  document.title = item.name + ' · Snapvane';
  initControls();
  $('message').hidden = true;
  $('editor').hidden = $('actions').hidden = false;
  view = createViewport(image, state, layoutEntry);
  events();
  update();
  if (item.scaled) notice(t('This long capture was scaled to fit the image size limit.', '长截图已按图片尺寸限制缩小。'));
}

start().catch(() => {
  $('editor').hidden = $('actions').hidden = true;
  $('message').hidden = false;
  $('message').textContent = t('This image is unavailable. It may have been deleted.', '无法打开此图片，可能已被删除。');
  const link = document.createElement('a');
  link.href = 'library.html';
  link.className = 'btn primary';
  link.textContent = t('Open library', '打开图库');
  $('message').append(link);
});
