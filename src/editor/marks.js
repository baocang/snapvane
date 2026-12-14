// Documents and all of their annotations use original image pixels, even when zoomed.
export function rect(a, b) {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

export function pixels(box) {
  const x = Math.floor(box.x);
  const y = Math.floor(box.y);
  return { x, y, w: Math.ceil(box.x + box.w) - x, h: Math.ceil(box.y + box.h) - y };
}

export function contains(box, point, padding = 0) {
  return point.x >= box.x - padding && point.x <= box.x + box.w + padding &&
    point.y >= box.y - padding && point.y <= box.y + box.h + padding;
}

export function move(mark, dx, dy) {
  const shift = p => ({ x: p.x + dx, y: p.y + dy });
  return { ...mark, ...shift(mark), ...(mark.points && { points: mark.points.map(shift) }) };
}

export function font(size) {
  return `600 ${size}px system-ui, sans-serif`;
}

export function textBox(ctx, mark) {
  ctx.font = font(mark.size);
  const lines = mark.text.split('\n');
  let w = 0;
  for (const line of lines) w = Math.max(w, ctx.measureText(line).width);
  return { ...mark, w, h: lines.length * mark.size * 1.3 };
}

export function pathBox(mark) {
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
  for (const p of mark.points) {
    x = Math.min(x, p.x);
    y = Math.min(y, p.y);
    right = Math.max(right, p.x);
    bottom = Math.max(bottom, p.y);
  }
  const radius = mark.size * (mark.tool === 'arrow' ? 1.5 : 0.5);
  return { ...mark, x: x - radius, y: y - radius, w: right - x + 2 * radius, h: bottom - y + 2 * radius };
}

function nearSegment(p, a, b, tolerance) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const ratio = lengthSq ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq)) : 0;
  return Math.hypot(p.x - a.x - ratio * dx, p.y - a.y - ratio * dy) < tolerance;
}

export function hit(mark, point, tolerance) {
  if (!contains(mark, point, tolerance)) return false;
  if (mark.tool === 'box') return !contains(mark, point, -(mark.size / 2 + tolerance));
  if (!mark.points || mark.points.length === 1) return true;
  return mark.points.some((p, i, path) => i > 0 && nearSegment(point, path[i - 1], p, tolerance + mark.size / 2));
}

function arrow(ctx, [a, b], size) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const head = Math.min(size * 4.3, length * 0.55);
  ctx.translate(b.x, b.y);
  ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x));
  ctx.beginPath();
  ctx.moveTo(-length, -size * 0.38);
  ctx.lineTo(-head * 0.76, -size * 0.55);
  ctx.lineTo(-head, -head * 0.47);
  ctx.lineTo(0, 0);
  ctx.lineTo(-head, head * 0.47);
  ctx.lineTo(-head * 0.76, size * 0.55);
  ctx.lineTo(-length, size * 0.38);
  ctx.closePath();
  ctx.fill();
}

export function paint(ctx, mark) {
  const { tool, x, y, w, h, color, size, points } = mark;
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = size;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  switch (tool) {
    case 'pen':
    case 'marker': {
      if (tool === 'marker') ctx.globalAlpha = 0.43;
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (const p of points) ctx.lineTo(p.x, p.y);
      ctx.stroke();
      break;
    }
    case 'arrow':
      arrow(ctx, points, size);
      break;
    case 'box':
      ctx.strokeRect(x, y, w, h);
      break;
    case 'redact': {
      // Solid fill on integral pixel boundaries. The flattened output contains no underlying layers.
      const box = pixels(mark);
      ctx.fillStyle = '#131c2f';
      ctx.fillRect(box.x, box.y, box.w, box.h);
      break;
    }
    case 'text':
      ctx.font = font(size);
      ctx.textBaseline = 'middle';
      mark.text.split('\n').forEach((line, i) => ctx.fillText(line, x, y + (i + 0.5) * size * 1.3));
      break;
    case 'number': {
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h / 2, w / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = ['#ffffff', '#ffe438', '#ffaf24'].includes(color) ? '#17233d' : '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = font(Math.round(size * 0.56));
      ctx.fillText(String(mark.number), x + w / 2, y + h / 2, w * 0.8);
      break;
    }
  }
  ctx.restore();
}

export function render(ctx, image, items, region) {
  const { x, y, w, h } = region;
  ctx.drawImage(image, x, y, w, h, x, y, w, h);
  for (const mark of items) if (mark) paint(ctx, mark);
}

export function handles({ x, y, w, h }) {
  return [
    ['nw', x, y], ['ne', x + w, y], ['sw', x, y + h], ['se', x + w, y + h],
    ['n', x + w / 2, y], ['s', x + w / 2, y + h], ['w', x, y + h / 2], ['e', x + w, y + h / 2]
  ];
}

export function outline(ctx, box, zoom, crop) {
  ctx.save();
  const { x, y, w, h } = box;
  if (crop) {
    ctx.fillStyle = 'rgba(13, 25, 54, 0.5)';
    ctx.beginPath();
    ctx.rect(crop.x, crop.y, crop.w, crop.h);
    ctx.rect(x, y, w, h);
    ctx.fill('evenodd');
  }
  ctx.lineWidth = 3 / zoom;
  ctx.strokeStyle = '#fff';
  ctx.strokeRect(x, y, w, h);
  ctx.lineWidth = 1.5 / zoom;
  ctx.strokeStyle = '#315bef';
  ctx.strokeRect(x, y, w, h);
  if (crop) {
    ctx.fillStyle = '#fff';
    const side = 8 / zoom;
    for (const [, cx, cy] of handles(box)) {
      ctx.fillRect(cx - side / 2, cy - side / 2, side, side);
      ctx.strokeRect(cx - side / 2, cy - side / 2, side, side);
    }
  }
  ctx.restore();
}
