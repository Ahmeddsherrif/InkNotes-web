// How an object looks in a list: its thumbnail and its row. Thumbnails are the costly part, so each is kept until its ink changes shape.
import { Ink } from './ink.js';
import { Meta } from './meta.js';
import { RowKit } from './rowkit.js';
import { Slots } from './slot-model.js';
import { Icons } from './icons.js';

export const COLOURS = { Red: '#e5675f', Orange: '#e8711a', Yellow: '#d9b21f', Green: '#3fb37f', Blue: '#4f8cff', Purple: '#a071e8' };
export const valuesOf = (o) => ({ category: o.cat ? [o.cat] : [], label: Meta.split(o.tags), colour: o.label ? [o.label] : [] });
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  function draw2d(strokes, width, height, pad, zoom) {
    const c = el('canvas', { width, height, ariaLabel: 'Show on page' }), g = c.getContext('2d');
    const all = strokes.map(Ink.bounds), x0 = Math.min(...all.map((b) => b.x0)), y0 = Math.min(...all.map((b) => b.y0));
    const w = Math.max(...all.map((b) => b.x1)) - x0, h = Math.max(...all.map((b) => b.y1)) - y0;
    const k = Math.min(zoom, (width - 2 * pad) / (w || 1), (height - 2 * pad) / (h || 1));
    const centre = width > 200;
    g.setTransform(k, 0, 0, k, (centre ? (width - w * k) / 2 : pad) - x0 * k, (centre ? (height - h * k) / 2 : pad) - y0 * k); g.lineCap = g.lineJoin = 'round';
    for (let s of strokes) {
      if (s.p) s = Ink.smooth(s);
      g.strokeStyle = g.fillStyle = s.c === '#1b1b1f' ? '#f2f2f2' : s.c === 'rainbow' ? '#c7a6f0' : s.c;
      if (!s.p) { g.font = `${s.size}px sans-serif`; g.textBaseline = 'top'; s.s.split('\n').forEach((l, i) => g.fillText(l, s.x, s.y + i * s.size * 1.3)); continue; }
      g.globalAlpha = s.t === 'hl' ? 0.35 : 1; g.lineWidth = Math.max(s.w, 1.2 / k);
      g.beginPath(); g.moveTo(s.p[0], s.p[1]);
      for (let i = 0; i < s.p.length; i += 3) g.lineTo(s.p[i] + 0.1, s.p[i + 1]);
      g.stroke(); g.globalAlpha = 1;
    }
    return c;
  }
export const thumb = (strokes) => draw2d(strokes, 440, 160, 14, 3);
export const picture = (strokes) => draw2d(strokes, 960, 300, 28, 4);

// What a thumbnail depends on. Moving a whole object leaves it unchanged.
export function shape(strokes) {
  const first = strokes.length ? Ink.bounds(strokes[0]) : null;
  return strokes.map((s) => { const b = Ink.bounds(s); return [s.id, s.c, s.w, s.s, s.size, Math.round(b.x0 - first.x0), Math.round(b.y0 - first.y0), Math.round(b.x1 - b.x0), Math.round(b.y1 - b.y0)].join(); }).join(';');
}

export function createRows({ host, change, show, rename, duplicate, refresh, moving, activeId }) {
  const thumbs = new Map(); // object id -> { key, canvas }
  function cached(id, strokes) {
    const key = shape(strokes), had = thumbs.get(id);
    if (had?.key === key) return had.canvas;
    const canvas = thumb(strokes);
    thumbs.set(id, { key, canvas });
    return canvas;
  }
  // Which row and column an object is attached to, on pages that have any.
  function where(obj) {
    const items = Ink.page?.items || [];
    if (!items.some((s) => s.band && !s.gone)) return null;
    const { row, col } = Slots.attached(items, obj);
    const tag = (icon, kind, band) => {
      const node = el('span', { className: 'obj-at', title: `${kind}: ${band.name}`, innerHTML: Icons.svg(icon) }, el('b', { textContent: band.name, dir: 'auto' }));
      if (band.tint) node.style.setProperty('--at', band.tint);
      return node;
    };
    return el('div', { className: 'obj-where' }, row && tag('rowBand', 'Row', row), col && tag('colBand', 'Column', col),
      !row && !col && el('span', { className: 'obj-at none', textContent: 'Not attached' }));
  }
  function row({ obj, strokes }, selected, chosen) {
    const marks = Meta.marks(obj.cat, Meta.split(obj.tags));
    const tray = RowKit.tray({
      noun: 'object', pinned: obj.pin,
      pin: () => { change(obj, { pin: obj.pin ? 0 : 1 }); refresh(true); },
      move: (r) => host.move(moving(obj), r.left, r.bottom),
      copy: () => duplicate(obj),
      unlink: { title: 'Ungroup (keep ink)', run: () => { host.drop(obj.id); refresh(true); } },
      trash: { title: 'Delete object and ink', run: () => { host.destroy([obj.id]); refresh(true); } }
    });
    const node = el('div', { className: 'obj' + (selected.has(obj.id) || (obj.hide && obj.id === activeId()) ? ' sel' : '') + (chosen.has(obj.id) ? ' picked' : ''), tabIndex: 0 },
      cached(obj.id, strokes),
      el('div', { className: 'obj-text' }, el('span', { textContent: obj.name || 'Unnamed object' }), where(obj), marks),
      el('input', { type: 'checkbox', checked: !obj.hide, title: obj.hide ? 'Show on the page' : 'Hide from the page', ariaLabel: 'Visible on the page', onclick: (e) => e.stopPropagation(), onchange: (e) => change(obj, { hide: e.target.checked ? 0 : 1 }) }),
      tray);
    node.dataset.id = obj.id; node.dataset.kind = 'object';
    node.classList.toggle('off', !!obj.hide); // only looks faded: it works like any other
    node.onmousedown = (e) => { if (e.shiftKey || e.ctrlKey || e.metaKey) e.preventDefault(); }; // no text selection while picking
    node.style.setProperty('--c', COLOURS[obj.label] || 'transparent');
    node.onclick = (e) => { if (host.pickClick(e, obj.id)) return; if (e.detail === 2) rename(obj); else show(obj); };
    node.onkeydown = (e) => { if (e.key === 'Enter' && e.target === node) show(obj); };
    node.oncontextmenu = (e) => { e.preventDefault(); if (!host.dragging()) host.rowMenu(obj.id, e.clientX, e.clientY); };
    host.draggable(node); // a long press opens the menu too
    return node;
  }
  return { row, clear: () => thumbs.clear() };
}
