import { captured } from './lasso.js';
import { Bus } from './events.js';
import { drawTemplate, isDark } from './templates.js';
import { Slots } from './slot-model.js';
import { Model } from './model.js';
import { InsertSpace } from './insert-space.js';
import { createDrag, edgePull, inBox, parts } from './selection.js';
// Ink canvas: pen/tablet drawing, palm rejection, pan and pinch zoom, eraser, lasso, text.
export const Ink = (() => {
  const stage = document.getElementById('stage'), base = document.getElementById('base'), live = document.getElementById('live');
  const textLayer = document.getElementById('textLayer');
  const bg = base.getContext('2d', { alpha: false }), fg = live.getContext('2d', { desynchronized: false });
  // A third layer holds the short predicted end of the stroke, which is wiped and redrawn on every sample.
  const tip = document.createElement('canvas'); tip.style.pointerEvents = 'none'; live.after(tip);
  const tg = tip.getContext('2d');
  let ahead = null, seen = null; // ahead: screen area the tip covers; seen: the previous pen sample
  function clearTip() {
    if (!ahead) return;
    tg.setTransform(1, 0, 0, 1, 0, 0); tg.clearRect(...ahead); ahead = null;
  }
  const settings = { tool: 'pen', color: '#1b1b1f', size: { pen: 3, hl: 20, eraser: 14, text: 20 }, eraseMode: 'stroke' };
  // Pen pressure is a choice of this device, because every pen and tablet feels different.
  settings.pen = { on: true, strength: 100, feel: 0 };
  try { Object.assign(settings.pen, JSON.parse(localStorage.getItem('inknotes.pen'))); } catch { /* private mode */ }
  let page = null, header = {}, W = 1, H = 1, dpr = 1;
  let view = { x: 0, y: 0, z: 1 };
  let undo = [], redo = [], selection = [];
  let layoutOn = false; // zones, rows and columns are only ever seen on the Layout tab
  let hid = null, hidPage = null; // hidden object ids, cleared by invalidate()
  let action = null; // the pen or mouse gesture in progress
  const touches = new Map();
  let lastInk = 0; // when the last stroke or gesture started or ended
  let lastPen = 0, lastHover = 0, editing = null, frame = 0;
  let penDown = false, penUsed = false, gesture = null; // gesture: where the view was when fingers landed
  // True while the pen is writing or has only just lifted: every finger and palm is ignored.
  // A lift Safari never reported goes stale, so it cannot lock fingers out of the page, toolbar and lists.
  const penBusy = () => Date.now() - lastPen < (penDown ? 1500 : 500);
  // The page itself takes a finger back sooner than the buttons do, so scrolling can follow writing at once.
  const penOnPage = () => Date.now() - lastPen < (penDown ? 1500 : 120);
  const capture = (id) => { try { stage.setPointerCapture(id); } catch { /* the pointer already ended */ } };
  const hooks = { change() {}, state() {}, zoom() {}, header() {}, draft() {}, removed() {} };
  let clip = '';

  let rect = null; // cached while a stroke is being drawn
  const world = (e) => { const r = rect || stage.getBoundingClientRect(); return { x: (e.clientX - r.left) / view.z + view.x, y: (e.clientY - r.top) / view.z + view.y }; };
  const setTransform = (g) => g.setTransform(dpr * view.z, 0, 0, dpr * view.z, Math.round(-view.x * view.z * dpr), Math.round(-view.y * view.z * dpr));
  let veil = new Set(); // object ids a layout filter is hiding from view
  let only = null, dim = null; // only: object ids the objects view is filtering to
  let paperNow = null; // set while painting a preview or an export
  let markTemplate = false, tint = null; // on the Objects tab, template ink is drawn in faded grey
  const shown = (c) => { if (tint) return tint; const t = paperNow || page?.template; if (!t) return c; return isDark(t) ? (c === '#1b1b1f' ? '#f2f2f2' : c) : c === '#ffffff' ? '#1b1b1f' : c; };

  const drawn = new WeakMap(); // stroke -> { key, runs: [[width, Path2D]] }
  function runs(s) {
    const p = s.p, n = p.length / 3, key = `${n}|${p[0]}|${p[1]}|${s.w}`;
    let c = drawn.get(s);
    if (c?.key === key) return c.runs;
    c = { key, runs: [] };
    let x = p[0], y = p[1], last = -1, path;
    for (let i = 1; i < n; i++) {
      const a = (i - 1) * 3, b = i * 3, w = Math.round(s.w * (0.35 + 0.65 * (p[a + 2] + p[b + 2])) * 2) / 2;
      if (w !== last) { path = new Path2D(); path.moveTo(x, y); c.runs.push([w, path]); last = w; }
      x = (p[a] + p[b]) / 2; y = (p[a + 1] + p[b + 1]) / 2;
      path.quadraticCurveTo(p[a], p[a + 1], x, y);
      if (i === n - 1) path.lineTo(p[b], p[b + 1]);
    }
    drawn.set(s, c);
    return c.runs;
  }
  // Rounds off corners and hand jitter when a stroke is drawn. The saved points are untouched, so old
  // ink is smoothed too. Each pass averages a point with its neighbours; both ends stay where they were.
  const PASSES = 4, smoothed = new WeakMap();
  function smooth(s) {
    const n = s.p.length;
    if (s.sh || n < 9) return s;
    const key = `${n}|${s.p[0]}|${s.p[1]}|${s.p[n - 3]}|${s.p[n - 2]}|${s.p[n >> 1]}`;
    let c = smoothed.get(s);
    if (c?.key !== key) {
      let p = s.p;
      for (let pass = 0; pass < PASSES; pass++) {
        const q = p.slice();
        for (let i = 3; i < n - 3; i++) q[i] = (p[i - 3] + 2 * p[i] + p[i + 3]) / 4;
        p = q;
      }
      const copy = Object.create(s, { p: { value: p } }); // colour and width still follow the stroke
      smoothed.set(s, c = { key, copy });
    }
    return c.copy;
  }
  // open: the pen is still down, so the line stops at the last midpoint and the tip layer draws the rest.
  function drawStroke(g, s, from = 1, open = false) {
    if (from === 1 && !open) s = smooth(s);
    const p = s.p, n = p.length / 3;
    g.lineCap = g.lineJoin = 'round';
    const rainbow = s.c === 'rainbow' && !tint, hue = (i) => `hsl(${(i * 7) % 360} 90% 60%)`;
    g.strokeStyle = g.fillStyle = rainbow ? hue(0) : shown(s.c);
    if (s.sh) { // shapes keep sharp corners
      g.lineWidth = s.w; g.beginPath(); g.moveTo(p[0], p[1]);
      for (let i = 1; i < n; i++) g.lineTo(p[i * 3], p[i * 3 + 1]);
      g.stroke(); return;
    }
    const width = (i) => s.w * (0.35 + 1.3 * p[i * 3 + 2]);
    if (s.t === 'hl') { // one path, so overlapping parts do not darken
      const alpha = g.globalAlpha; g.globalAlpha = alpha * 0.35; g.lineWidth = s.w; g.beginPath(); g.moveTo(p[0], p[1]);
      for (let i = 1; i < n; i++) g.lineTo(p[i * 3], p[i * 3 + 1]);
      if (n === 1) g.lineTo(p[0] + 0.1, p[1]);
      g.stroke(); g.globalAlpha = alpha; return;
    }
    if (n === 1) { g.beginPath(); g.arc(p[0], p[1], width(0) / 2, 0, 7); g.fill(); return; }
    if (from === 1 && !rainbow && !open) { for (const [w, path] of runs(s)) { g.lineWidth = w; g.stroke(path); } return; }
    // Smooth curve through the midpoints, width following pressure.
    for (let i = from; i < n; i++) {
      const a = (i - 1) * 3, b = i * 3, z = Math.max(0, i - 2) * 3;
      if (rainbow) g.strokeStyle = hue(i);
      g.lineWidth = (width(i - 1) + width(i)) / 2; g.beginPath();
      g.moveTo(i === 1 ? p[a] : (p[z] + p[a]) / 2, i === 1 ? p[a + 1] : (p[z + 1] + p[a + 1]) / 2);
      const mx = (p[a] + p[b]) / 2, my = (p[a + 1] + p[b + 1]) / 2;
      const w0 = i === 1 ? width(0) : (width(i - 2) + width(i - 1)) / 2, w1 = (width(i - 1) + width(i)) / 2;
      if (Math.abs(w1 - w0) < 0.6) { g.lineWidth = w1; g.quadraticCurveTo(p[a], p[a + 1], mx, my); }
      else { // taper the width along the curve so pressure changes do not look stepped
        const sx = i === 1 ? p[a] : (p[z] + p[a]) / 2, sy = i === 1 ? p[a + 1] : (p[z + 1] + p[a + 1]) / 2;
        let lx = sx, ly = sy;
        for (let k = 1; k <= 4; k++) {
          const t = k / 4, u = 1 - t;
          const qx = u * u * sx + 2 * u * t * p[a] + t * t * mx, qy = u * u * sy + 2 * u * t * p[a + 1] + t * t * my;
          g.beginPath(); g.moveTo(lx, ly); g.lineTo(qx, qy); g.lineWidth = w0 + (w1 - w0) * t; g.stroke(); lx = qx; ly = qy;
        }
        g.beginPath(); g.moveTo(mx, my);
      }
      if (i === n - 1 && !open) { g.lineWidth = width(i); g.lineTo(p[b], p[b + 1]); }
      g.stroke();
    }
  }

  function bounds(s) {
    if (s.slot === 1) return { x0: s.x, y0: s.y, x1: s.x + s.w, y1: s.y + s.h };
    if (s.t === 'obj') return { x0: Infinity, y0: -Infinity, x1: -Infinity, y1: -Infinity }; // a record, not ink
    if (s.t === 'text') {
      const lines = s.s.split('\n');
      return { x0: s.x, y0: s.y, x1: s.x + Math.max(...lines.map((l) => l.length)) * s.size * 0.58, y1: s.y + lines.length * s.size * 1.3 };
    }
    if (!s.box) {
      const b = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
      for (let i = 0; i < s.p.length; i += 3) { b.x0 = Math.min(b.x0, s.p[i]); b.x1 = Math.max(b.x1, s.p[i]); b.y0 = Math.min(b.y0, s.p[i + 1]); b.y1 = Math.max(b.y1, s.p[i + 1]); }
      Object.defineProperty(s, 'box', { value: b, writable: true, configurable: true }); // not saved
    }
    return s.box;
  }

  function drawItem(g, s) {
    const seen = layoutOn && g === bg; // never in a picture, a PDF or a thumbnail
    if (s.slot === 1 || s.line) { if (!seen) return; if (s.slot === 1) return drawSlot(g, s, s.tint); }
    if (s.t === 'obj') return;
    if (s.t !== 'text') return drawStroke(g, s);
    g.fillStyle = shown(s.c); g.font = `${s.size}px -apple-system, "Segoe UI", sans-serif`; g.textBaseline = 'top';
    s.s.split('\n').forEach((l, i) => g.fillText(l, s.x, s.y + i * s.size * 1.3 + s.size * 0.15));
    g.textBaseline = 'alphabetic';
  }

  // The one colour of rows, columns and zones: the theme's accent, as in layout.css.
  const laneColour = () => (document.body.classList.contains('light') ? '#7a45b0' : '#c5a8e6');

  // A placeholder: a soft rounded frame. Names are drawn over it as chips that can be dragged (layout-handles.js).
  function drawSlot(g, s, colour) {
    const { x, y, w, h } = s, own = colour || laneColour();
    g.beginPath(); if (g.roundRect) g.roundRect(x + 2, y + 2, w - 4, h - 4, 10); else g.rect(x + 2, y + 2, w - 4, h - 4);
    g.fillStyle = `${own}0d`; g.fill?.();
    g.strokeStyle = `${own}38`; g.lineWidth = 1; g.stroke();
  }

  // Paper, title and items inside a rectangle of page coordinates.
  function paint(g, rect, items = page.items, paper = page.template, head = header) {
    paperNow = paper;
    const hid = Model.hiddenIds(items);
    if (hid.size) items = items.filter((s) => !hid.has(s.o) && !hid.has(s.id));
    if (veil.size && g === bg) items = items.filter((s) => !veil.has(s.o)); // on screen only, never in exports
    drawTemplate(g, paper, rect);
    const dark = isDark(paper);
    // Title, rule, then date and time in two columns: measured from OneNote on iPad at 100%.
    const wide = (t) => g.measureText?.(t).width ?? t.length * g.fontWidth;
    g.fillStyle = dark ? '#eef2f2' : '#1d2424'; g.font = '400 26px "Segoe UI", -apple-system, sans-serif'; g.fontWidth = 13;
    g.fillText(head.title || '', 55, 44);
    if (head.title) g.fillRect(41, 55, Math.max(291, wide(head.title) + 28), 1);
    const [day = '', time = ''] = (head.date || '').split('\t');
    g.fillStyle = dark ? '#a9a7a5' : '#6f7474'; g.font = '13px "Segoe UI", -apple-system, sans-serif'; g.fontWidth = 6.3;
    g.fillText(day, 54, 69);
    if (time) g.fillText(time, Math.max(245, 54 + wide(day) + 30), 69);
    for (const s of items) {
      if (s === editing?.found) continue;
      const b = bounds(s), m = 40;
      if (b.x1 + m < rect.x0 || b.x0 - m > rect.x1 || b.y1 + m < rect.y0 || b.y0 - m > rect.y1) continue;
      const faded = markTemplate && s.tp && g === bg; // on screen only
      tint = faded ? (dark ? '#8b94a3' : '#8d96a5') : null;
      g.globalAlpha = (dim && !dim.has(s.o) ? 0.1 : 1) * (faded ? 0.5 : 1);
      drawItem(g, s);
      tint = null;
    }
    g.globalAlpha = 1;
    if (layoutOn && g === bg) drawBands(g, items);
    paperNow = null;
  }

  // Rows and columns as ghost lanes in one colour and strength, so each crossing reads darker.
  // An an area below or beside a splitter has lanes that start at it.
  function drawBands(g, items) {
    for (const r of Slots.bandRects(items)) {
      g.save();
      g.fillStyle = g.strokeStyle = r.band.tint || laneColour();
      g.beginPath(); g.roundRect(r.x + 2, r.y + 2, Math.max(0, r.w - 4), Math.max(0, r.h - 4), 8);
      g.globalAlpha = 0.04; g.fill();
      g.globalAlpha = 0.22; g.lineWidth = 1 / view.z; g.stroke();
      g.restore();
    }
  }

  // Object name tags: a small pill beside each object, the same size on screen at any zoom.
  // 'compact' shortens the default "Object 7" to "7"; 'full' shows whole names.
  let tagMode = 'compact';
  try { tagMode = localStorage.getItem('inknotes.objectTags') || tagMode; } catch { /* private mode */ }
  const TAG_DOTS = { Red: '#e5675f', Orange: '#e8711a', Yellow: '#d9b21f', Green: '#3fb37f', Blue: '#4f8cff', Purple: '#a071e8' };
  let quiet = false; // the Boxes view labels objects itself, so the page tags step aside
  function drawTags() {
    if (quiet || tagMode === 'off') return;
    const k = 1 / view.z, h = 17 * k, gap = 7 * k;
    bg.save();
    bg.font = `600 ${11 * k}px system-ui, sans-serif`; bg.textBaseline = 'middle'; bg.textAlign = 'left';
    for (const { obj: o, strokes: own } of Model.withInk(page.items, (x) => x.name && !x.hide && !x.hb && !veil.has(x.id) && (!only || only.has(x.id)))) {
      const b = union(own), auto = tagMode === 'compact' && /^Object (\d+)$/.exec(o.name);
      let text = auto ? auto[1] : o.name;
      if (tagMode === 'compact' && text.length > 14) text = `${text.slice(0, 13)}…`;
      const dot = TAG_DOTS[o.label], pad = 6 * k, lead = dot ? 10 * k : 0;
      const w = Math.max(h, bg.measureText(text).width + 2 * pad + lead);
      // Left of the object, clear of the writing above and below; above it when there is no room.
      let x = b.x0 - gap - w, y = b.y0;
      if (x < view.x && b.x0 >= view.x) { x = b.x0; y = b.y0 - h - 3 * k; }
      bg.globalAlpha = 0.88; bg.fillStyle = '#0f6f76';
      bg.beginPath(); bg.roundRect(x, y, w, h, h / 2); bg.fill();
      bg.globalAlpha = 1;
      if (dot) { bg.fillStyle = dot; bg.beginPath(); bg.arc(x + pad + 2 * k, y + h / 2, 3 * k, 0, 7); bg.fill(); }
      bg.fillStyle = '#fff'; bg.fillText(text, x + (w - bg.measureText(text).width + lead) / 2, y + h / 2 + 0.5 * k);
    }
    bg.restore();
  }

  // Zooming and scrolling a full page: slide and scale a picture of the last sharp frame instead of redrawing
  // every stroke on every frame, then redraw sharply once the movement pauses.
  const still_ = document.createElement('canvas');
  let sharpView = null, sharpPage = null, shownView = null, cached = false, heavy = false, settle = 0;
  function sharpen() { clearTimeout(settle); settle = 0; render(true); }
  // Waits while fingers are still on the page: a full redraw in the middle of a gesture is felt as a hitch.
  function settleDown() { if (mine.size) settle = setTimeout(settleDown, 110); else sharpen(); }
  function reuse() {
    if (!heavy || !sharpView || page !== sharpPage || editing || only || selection.length || (action && action.tool !== 'pan')) return false;
    if (view.x === shownView.x && view.y === shownView.y && view.z === shownView.z) return false; // the ink changed, not the view
    const s = view.z / sharpView.z, dx = (sharpView.x - view.x) * view.z * dpr, dy = (sharpView.y - view.y) * view.z * dpr;
    if (s < 0.5 || s > 2.5 || Math.abs(dx) > base.width * 0.7 || Math.abs(dy) > base.height * 0.7) return false; // too far from the picture
    if (!cached) { still_.width = base.width; still_.height = base.height; still_.getContext('2d').drawImage(base, 0, 0); cached = true; }
    replaying++; clearLive();
    const cw = base.width, ch = base.height;
    bg.setTransform(1, 0, 0, 1, 0, 0); bg.drawImage(still_, dx, dy, cw * s, ch * s);
    // Only the edges the picture does not cover are drawn afresh, ink included.
    bg.save(); bg.beginPath(); bg.rect(0, 0, cw, ch); bg.rect(dx, dy, cw * s, ch * s); bg.clip('evenodd'); setTransform(bg);
    const had = { x0: sharpView.x, y0: sharpView.y, x1: sharpView.x + cw / dpr / sharpView.z, y1: sharpView.y + ch / dpr / sharpView.z };
    const fresh = page.items.filter((it) => { if (it.t === 'obj') return true; const q = bounds(it); return q.x0 < had.x0 || q.y0 < had.y0 || q.x1 > had.x1 || q.y1 > had.y1; });
    paint(bg, { x0: view.x, y0: view.y, x1: view.x + cw / dpr / view.z, y1: view.y + ch / dpr / view.z }, fresh);
    bg.restore();
    shownView = { ...view }; updateBars();
    clearTimeout(settle); settle = setTimeout(settleDown, 110);
    return true;
  }

  function render(sharp) {
    frame = 0;
    queueMicrotask(() => Bus.emit('render')); // overlays follow the canvas
    if (sharp !== true && page && reuse()) return;
    clearTimeout(settle); settle = 0; replaying++;
    bg.setTransform(1, 0, 0, 1, 0, 0); bg.clearRect(0, 0, base.width, base.height);
    clearLive();
    if (!page) return;
    setTransform(bg);
    dim = only;
    paint(bg, { x0: view.x, y0: view.y, x1: view.x + base.width / dpr / view.z, y1: view.y + base.height / dpr / view.z });
    dim = null;
    drawTags();
    overlay();
    if (editing) placeEditor();
    updateBars();
    sharpView = { ...view }; shownView = { ...view }; sharpPage = page; cached = false;
    heavy = page.items.reduce((n, s) => n + (s.p ? s.p.length / 3 : 10), 0) > 150;
  }

  let replaying = 0;
  function replay() {
    if (!page) return;
    finishText(); selection = []; render();
    const run = replaying, items = [...page.items];
    const total = items.reduce((n, s) => n + (s.p ? s.p.length / 3 : 10), 0), per = Math.max(2, Math.ceil(total / 300));
    setTransform(bg); paint(bg, { x0: view.x, y0: view.y, x1: view.x + base.width / dpr / view.z, y1: view.y + base.height / dpr / view.z }, []);
    let i = 0, k = 1;
    const tick = () => {
      if (run !== replaying) return; // anything that redraws the page ends the replay
      setTransform(bg);
      for (let budget = per; budget > 0 && i < items.length;) {
        const s = items[i];
        if (!s.p || s.t === 'hl' || s.sh) { drawItem(bg, s); budget -= s.p ? s.p.length / 3 : 10; i++; k = 1; continue; }
        const n = s.p.length / 3, to = Math.min(n, k + budget);
        drawStroke(bg, { ...s, p: s.p.slice(0, to * 3) }, k);
        budget -= to - k + 1; k = to;
        if (to === n) { i++; k = 1; }
      }
      if (i < items.length) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  // Points of a shape dragged from a to b.
  function shapePoints(kind, a, b) {
    let pts = [a, b];
    if (kind === 'rect') pts = [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }, a];
    if (kind === 'ellipse') pts = Array.from({ length: 49 }, (_, i) => ({ x: (a.x + b.x) / 2 + (b.x - a.x) / 2 * Math.cos(i / 24 * Math.PI), y: (a.y + b.y) / 2 + (b.y - a.y) / 2 * Math.sin(i / 24 * Math.PI) }));
    if (kind === 'arrow') {
      const d = Math.atan2(b.y - a.y, b.x - a.x), head = (t) => ({ x: b.x - 16 * Math.cos(d + t), y: b.y - 16 * Math.sin(d + t) });
      pts = [a, b, head(0.5), b, head(-0.5)];
    }
    return pts.flatMap((q) => [Math.round(q.x * 100) / 100, Math.round(q.y * 100) / 100, 0.5]);
  }
  // Line shapes: a straight line that snaps to level, upright and diagonal.
  function straight(a, b) {
    const d = Math.atan2(b.y - a.y, b.x - a.x), step = Math.PI / 4, snap = Math.round(d / step) * step;
    if (Math.abs(d - snap) > 0.07) return b;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    return { x: a.x + len * Math.cos(snap), y: a.y + len * Math.sin(snap) };
  }
  const invalidate = () => { hid = null; if (!frame) frame = requestAnimationFrame(render); };
  const clearLive = () => { clearTip(); fg.setTransform(1, 0, 0, 1, 0, 0); fg.clearRect(0, 0, live.width, live.height); };
  const union = (list) => list.map(bounds).reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }));

  // Scroll bars for an endless page: the range covers the ink plus some room past where you are,
  // so the thumb shrinks as you go further and grows again as you come back.
  const bars = ['y', 'x'].map((axis) => {
    const track = document.createElement('div'), thumb = document.createElement('i');
    track.className = `sbar ${axis}`; track.append(thumb); stage.append(track);
    const bar = { axis, track, thumb, drag: null };
    const along = (e) => (axis === 'y' ? e.clientY : e.clientX);
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'touchstart', 'touchmove']) track.addEventListener(type, (e) => e.stopPropagation());
    track.addEventListener('pointerdown', (e) => {
      e.preventDefault(); if (e.target === thumb) stopMotion();
      if (e.target !== thumb) { // a click beside the thumb moves one screen
        const r = thumb.getBoundingClientRect(), dir = along(e) < (axis === 'y' ? r.top : r.left) ? -1 : 1;
        const by = dir * bar.screen * 0.9 * view.z; return ease(axis === 'x' ? by : 0, axis === 'y' ? by : 0);
      }
      track.setPointerCapture(e.pointerId); track.classList.add('on');
      bar.drag = { at: along(e), from: view[axis], ratio: bar.ratio }; // the range stays fixed while dragging
    });
    track.addEventListener('pointermove', (e) => {
      if (!bar.drag) return;
      view[axis] = bar.drag.from + (along(e) - bar.drag.at) * bar.drag.ratio; clamp(); invalidate();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) track.addEventListener(type, () => { if (bar.drag) { bar.drag = null; track.classList.remove('on'); invalidate(); } });
    return bar;
  });
  // Touch screens only show the bars while the page moves (see the style sheet).
  let seenAt = '', barTimer = 0;
  function updateBars() {
    const at = `${view.x} ${view.y} ${view.z}`;
    if (at !== seenAt) {
      seenAt = at; stage.classList.add('scrolling');
      clearTimeout(barTimer); barTimer = setTimeout(() => stage.classList.remove('scrolling'), 800);
    }
    for (const bar of bars) {
      const y = bar.axis === 'y', screen = (y ? H : W) / view.z, start = y ? -20 : -40;
      let ink = 0;
      const hid = Model.hiddenIds(page.items);
      for (const s of page.items) { if ((s.t === 'obj' && !s.slot) || hid.has(s.o) || hid.has(s.id)) continue; const b = bounds(s); ink = Math.max(ink, y ? b.y1 : b.x1); }
      const end = Math.max(ink + screen * (y ? 0.5 : 0.1), view[bar.axis] + screen * (y ? 1.25 : 1));
      const length = (y ? bar.track.clientHeight : bar.track.clientWidth) || 1;
      const size = Math.max(32, length * Math.min(1, screen / (end - start))), room = Math.max(1, end - start - screen);
      bar.screen = screen; bar.ratio = room / Math.max(1, length - size);
      bar.track.hidden = !y && end - start <= screen + 45; // no sideways bar when the page fits
      if (bar.drag) { // keep the thumb under the pointer
        bar.ratio = bar.drag.ratio;
      }
      const offset = Math.min(length - size, Math.max(0, (view[bar.axis] - start) / bar.ratio));
      bar.thumb.style[y ? 'height' : 'width'] = `${size}px`;
      bar.thumb.style.transform = y ? `translateY(${offset}px)` : `translateX(${offset}px)`;
    }
  }

  function clamp() {
    view.z = Math.min(6, Math.max(0.25, view.z));
    view.x = Math.max(-40, view.x); view.y = Math.max(-20, view.y); // the page grows right and down
  }
  function zoomAt(cx, cy, z) {
    const wx = cx / view.z + view.x, wy = cy / view.z + view.y;
    view.z = Math.min(6, Math.max(0.25, z));
    view.x = wx - cx / view.z; view.y = wy - cy / view.z;
    clamp(); invalidate(); hooks.zoom();
  }
  // Zoom glides toward its target a little every frame, like OneNote, instead of jumping.
  const GLIDE = 45; // ms time constant: higher is slower and softer
  let glide = null; // { x, y, z, at }
  const stopZoom = () => { glide = null; };
  // Panning keeps its momentum after release, and mouse-wheel steps are eased. All in screen pixels.
  let flow = null, speed = { x: 0, y: 0, t: 0 };
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const stopMotion = () => { glide = flow = null; speed = { x: 0, y: 0, t: 0 }; };
  const scroll = (dx, dy) => { view.x += dx / view.z; view.y += dy / view.z; clamp(); invalidate(); };
  function track(dx, dy) { // pixels per ms, smoothed
    const t = performance.now(), gap = Math.max(8, t - speed.t), keep = gap > 80 ? 0 : 0.6;
    speed = { x: speed.x * keep + (dx / gap) * (1 - keep), y: speed.y * keep + (dy / gap) * (1 - keep), t };
  }
  function run(next) { const idle = !flow; flow = { ...next, at: idle ? performance.now() : flow.at }; if (idle) requestAnimationFrame(flowStep); }
  function fling() {
    if (!calm.matches && performance.now() - speed.t < 80 && Math.hypot(speed.x, speed.y) > 0.15) run({ vx: -speed.x, vy: -speed.y });
    speed = { x: 0, y: 0, t: 0 };
  }
  const paintNow = () => { if (frame) cancelAnimationFrame(frame); render(); };
  function glideStep(now) {
    if (!glide) return;
    const dt = Math.min(50, Math.max(0, now - glide.at)); glide.at = now;
    const part = 1 - Math.exp(-dt / GLIDE), left = Math.log(glide.z / view.z), done = Math.abs(left) < 0.004;
    const { x, y } = glide;
    zoomAt(x, y, done ? glide.z : view.z * Math.exp(left * part));
    paintNow();
    if (done) glide = null; else requestAnimationFrame(glideStep);
  }
  function flowStep(now) {
    if (!flow) return;
    const dt = Math.min(50, Math.max(0, now - flow.at)); flow.at = now;
    if ('vx' in flow) { // coasting
      scroll(flow.vx * dt, flow.vy * dt);
      const slow = Math.exp(-dt / 450); flow.vx *= slow; flow.vy *= slow;
      if (Math.hypot(flow.vx, flow.vy) < 0.02) flow = null;
    } else { // easing a wheel step
      const part = 1 - Math.exp(-dt / 30), x = flow.x * part, y = flow.y * part;
      scroll(x, y); flow.x -= x; flow.y -= y;
      if (Math.hypot(flow.x, flow.y) < 0.5) flow = null;
    }
    paintNow();
    if (flow) requestAnimationFrame(flowStep);
  }
  const zoomTo = (cx, cy, z) => {
    flow = null; z = Math.min(6, Math.max(0.25, z));
    if (calm.matches) { glide = null; return zoomAt(cx, cy, z); }
    const idle = !glide; glide = { x: cx, y: cy, z, at: idle ? performance.now() : glide.at };
    if (idle) requestAnimationFrame(glideStep);
  };
  const zoomBy = (cx, cy, factor) => zoomTo(cx, cy, (glide ? glide.z : view.z) * factor); // quick notches add up
  // Eases a jump of dx, dy screen pixels; further steps add to what is left.
  const ease = (dx, dy) => {
    glide = null;
    if (calm.matches) return scroll(dx, dy);
    const left = flow && !('vx' in flow) ? flow : { x: 0, y: 0 };
    if (left === flow) { flow.x += dx; flow.y += dy; } else run({ x: left.x + dx, y: left.y + dy });
  };


  // ---- history ----
  function commit(op) {
    op.add?.forEach((s) => { s.id ||= Model.uid(); }); // layouts tell records apart by id, before the first save too
    undo.push(op); if (undo.length > 200) undo.shift(); redo = []; hooks.change(); hooks.state(); }
  function apply(op, back) {
    if (op.set) {
      for (const [s, before, after] of op.set) { const v = back ? before : after; if (v === undefined) delete s.o; else s.o = v; }
    }
    if (op.xf) {
      for (const [s, before, after] of op.xf) restore(s, back ? before : after);
    } else if (op.moves) {
      for (const { strokes, dx, dy } of op.moves) strokes.forEach((s) => shift(s, (back ? -dx : dx), (back ? -dy : dy)));
    } else if (op.move) {
      const k = back ? -1 : 1; op.move.forEach((s) => shift(s, k * op.dx, k * op.dy));
      if (op.add) { const add = back ? op.del : op.add, del = back ? op.add : op.del; page.items = page.items.filter((s) => !del.includes(s)).concat(add); hid = null; }
    } else {
      const add = back ? op.del : op.add, del = back ? op.add : op.del;
      if (del) page.items = page.items.filter((s) => !del.includes(s));
      if (add) page.items.push(...add);
    }
  }
  function shift(s, dx, dy) {
    if (s.t === 'text') { s.x += dx; s.y += dy; return; }
    for (let i = 0; i < s.p.length; i += 3) { s.p[i] += dx; s.p[i + 1] += dy; }
    s.box = null;
  }
  function step(from, to, back) {
    finishText();
    const op = from.pop(); if (!op) return;
    apply(op, back); to.push(op); selection = []; invalidate(); hooks.change(); hooks.state();
  }

  // Tells the app what was deleted, with a way to take back just that step.
  function deleted(what, op) {
    const on = page;
    hooks.removed(what, op.del, () => {
      const i = page === on ? undo.indexOf(op) : -1;
      if (i < 0) return false;
      undo.splice(i, 1); apply(op, true); redo.push(op); selection = []; invalidate(); hooks.change(); hooks.state();
      return true;
    });
  }

  // ---- eraser and lasso ----
  const off = (s) => { // ink of a hidden object
    if (!hid || hidPage !== page) { hidPage = page; hid = Model.hiddenIds(page.items); }
    return hid.has(s.o) || hid.has(s.id) || veil.has(s.o) || (!!s.line && !layoutOn);
  };
  function near(s, pt, r) {
    if (off(s) || s.t === 'obj') return false;
    const b = bounds(s);
    if (pt.x < b.x0 - r - 20 || pt.x > b.x1 + r + 20 || pt.y < b.y0 - r - 20 || pt.y > b.y1 + r + 20) return false;
    if (s.t === 'text') return true;
    const p = s.p, reach = r + s.w / 2;
    for (let i = 0; i < p.length; i += 3) {
      const j = Math.min(i + 3, p.length - 3), vx = p[j] - p[i], vy = p[j + 1] - p[i + 1], len = vx * vx + vy * vy;
      const t = len ? Math.max(0, Math.min(1, ((pt.x - p[i]) * vx + (pt.y - p[i + 1]) * vy) / len)) : 0;
      if (Math.hypot(pt.x - p[i] - t * vx, pt.y - p[i + 1] - t * vy) <= reach) return true;
    }
    return false;
  }
  function erase(pt) {
    const r = settings.size.eraser / view.z;
    const hit = page.items.filter((s) => near(s, pt, r));
    if (!hit.length) return;
    const partial = settings.eraseMode === 'partial';
    let changed = false;
    for (const s of hit) {
      if (partial && s.t === 'text') continue; // only the stroke eraser removes typed text
      const parts = partial ? cut(s, pt, r) : [];
      if (!parts) continue;
      page.items.splice(page.items.indexOf(s), 1, ...parts);
      const fresh = action.added.indexOf(s); // a piece made earlier in this same swipe
      if (fresh > -1) action.added.splice(fresh, 1); else action.removed.push(s);
      action.added.push(...parts); changed = true;
    }
    if (changed) invalidate();
  }
  // The pieces of a stroke that stay outside the eraser circle, or null if it was not touched.
  function cut(s, pt, r) {
    const p = s.p, reach = r + s.w / 2, step = Math.max(1, reach / 3), runs = [[]];
    let touched = false;
    const add = (x, y, f) => {
      if (Math.hypot(x - pt.x, y - pt.y) <= reach) { touched = true; if (runs[runs.length - 1].length) runs.push([]); }
      else runs[runs.length - 1].push(Math.round(x * 100) / 100, Math.round(y * 100) / 100, f);
    };
    add(p[0], p[1], p[2]);
    for (let i = 3; i < p.length; i += 3) {
      const n = Math.max(1, Math.ceil(Math.hypot(p[i] - p[i - 3], p[i + 1] - p[i - 2]) / step));
      for (let k = 1; k <= n; k++) add(p[i - 3] + (p[i] - p[i - 3]) * k / n, p[i - 2] + (p[i + 1] - p[i - 2]) * k / n, p[i + 2]);
    }
    if (!touched) return null;
    const { id, box, p: _, ...rest } = s;
    return runs.filter((q) => q.length >= 6).map((q) => ({ ...rest, p: q }));
  }
  const lassoPick = (poly) => captured(page.items.filter((s) => s.t !== 'obj' && !off(s)), poly, bounds);
  // Objects whose ink is all in the list: copying them makes objects again. Part of an object stays loose ink.
  const wholeObjects = (list) => {
    const picked = new Set(list);
    return Model.withInk(page.items).filter((g) => g.strokes.every((s) => picked.has(s))).map((g) => g.obj);
  };
  function addCopies(ink, objects, dx, dy) {
    let n = Model.nextNumber(page.items);
    const ids = new Map();
    const made = objects.map((o) => {
      const id = Model.uid(), taken = page.items.some((s) => s.o === o.id); // after a cut, the name is free again
      ids.set(o.id, id);
      const name = !taken ? o.name : Model.autoNumber(o.name) ? Model.autoName(n++) : o.name ? `${o.name} copy` : '';
      return { ...o, id, name, pin: 0, hide: o.hide ? 1 : 0, created: Date.now() };
    });
    const copies = ink.map((s) => { const o = ids.get(s.o); delete s.id; delete s.o; if (o) s.o = o; s.box = null; shift(s, dx, dy); return s; });
    const add = [...made, ...copies];
    page.items.push(...add); hid = null; selection = copies.filter((s) => !off(s)); commit({ add }); invalidate();
  }

  const grouped = (hits) => { const ids = new Set(hits.map((s) => s.o).filter(Boolean)); return page.items.filter((s) => s.t !== 'obj' && (hits.includes(s) || ids.has(s.o))); };
  const boxOf = ({ a, b }) => ({ x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) });
  // Whether the line from (x, y) to (u, v) passes through the box.
  function crosses(x, y, u, v, r) {
    let from = 0, to = 1;
    for (const [d, q] of [[x - u, x - r.x0], [u - x, r.x1 - x], [y - v, y - r.y0], [v - y, r.y1 - y]]) {
      if (!d) { if (q < 0) return false; } else if (d < 0) from = Math.max(from, q / d); else to = Math.min(to, q / d);
    }
    return from <= to;
  }
  // Everything the drag rectangle touches.
  function boxPick(r) {
    return grouped(page.items.filter((s) => {
      if (s.t === 'obj' || off(s)) return false;
      const b = bounds(s);
      if (b.x1 < r.x0 || b.x0 > r.x1 || b.y1 < r.y0 || b.y0 > r.y1) return false;
      if (s.t === 'text') return true;
      const p = s.p;
      for (let i = 0; i < p.length; i += 3) { const j = Math.min(i + 3, p.length - 3); if (crosses(p[i], p[i + 1], p[j], p[j + 1], r)) return true; }
      return false;
    }));
  }

  // ---- lasso and insert space: overlay, handles and motion ----
  let fx = null, fxFrame = 0;
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const outCubic = (t) => 1 - (1 - t) ** 3;
  const spring = (t) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2; // slight overshoot
  const pad = (b, m) => ({ x0: b.x0 - m, y0: b.y0 - m, x1: b.x1 + m, y1: b.y1 + m });
  // One box for each selected object (and one for loose ink), never one box round them all.
  const selBoxes = () => parts(selection).map((list) => pad(union(list), 10 / view.z));
  const selectedAt = (pt, m = 0) => selBoxes().some((b) => inBox(b, pt, m));
  // Only a single box can be resized.
  const handleUnder = (pt) => { const boxes = selBoxes(); return boxes.length === 1 ? handleAt(pt, boxes[0]) : null; };
  // What a press here picks: the ink under it with the rest of its object. While objects are outlined,
  // anywhere inside an outline counts, and the smallest one wins.
  function partAt(pt, r = 6 / view.z) {
    const hit = [...page.items].reverse().find((s) => s.t !== 'obj' && near(s, pt, r));
    if (hit) return grouped([hit]);
    if (!quiet) return null;
    const size = (b) => (b.x1 - b.x0) * (b.y1 - b.y0);
    const under = Model.withInk(page.items, (o) => !o.hide && !veil.has(o.id) && (!only || only.has(o.id)))
      .map((g) => ({ g, box: union(g.strokes) })).filter(({ box }) => inBox(box, pt, 8 / view.z))
      .sort((a, b) => size(a.box) - size(b.box))[0];
    return under ? [...under.g.strokes] : null;
  }
  // [x, y, round]: 0 or 1 across and down the box. Corners resize evenly, top and bottom stretch.
  const HANDLES = [[0, 0, true], [1, 0, true], [0, 1, true], [1, 1, true], [0.5, 0], [0.5, 1]];
  const at = (b, h) => ({ x: b.x0 + (b.x1 - b.x0) * h[0], y: b.y0 + (b.y1 - b.y0) * h[1] });
  const handleAt = (pt, b) => HANDLES.find((h) => { const q = at(b, h); return Math.hypot(pt.x - q.x, pt.y - q.y) * view.z <= 18; });
  const snapshot = (s) => (s.t === 'text' ? { x: s.x, y: s.y, size: s.size } : { p: s.p.slice(), w: s.w });
  function restore(s, v) { Object.assign(s, v, v.p && { p: v.p.slice() }); if (s.p) s.box = null; drawn.delete(s); }

  // A press on a handle resizes, a press inside a selected box moves. False means the press was elsewhere.
  function grab(pt) {
    if (!selection.length) return false;
    const h = handleUnder(pt);
    if (h) {
      const b = selBoxes()[0];
      action.xf = { h, from: at(b, h), anchor: at(b, [1 - h[0], 1 - h[1]]), before: selection.map(snapshot), k: 1 };
      return true;
    }
    if (!selectedAt(pt, 8 / view.z)) return false;
    action.move = createDrag(selection, pt, shift);
    return true;
  }
  const round = (n) => Math.round(n * 100) / 100;
  function resize(pt) {
    const t = action.xf, { anchor: o, from, h } = t;
    const vx = from.x - o.x, vy = from.y - o.y;
    let kx = 1, ky = 1;
    if (h[2]) kx = ky = Math.max(0.15, ((pt.x - o.x) * vx + (pt.y - o.y) * vy) / (vx * vx + vy * vy || 1));
    else ky = Math.max(0.15, (pt.y - o.y) / (vy || 1));
    const kw = Math.sqrt(kx * ky);
    t.k = kx * ky;
    selection.forEach((s, i) => {
      const v = t.before[i];
      if (s.t === 'text') { s.x = round(o.x + (v.x - o.x) * kx); s.y = round(o.y + (v.y - o.y) * ky); s.size = round(v.size * kw); return; }
      s.p = v.p.map((n, j) => (j % 3 === 0 ? round(o.x + (n - o.x) * kx) : j % 3 === 1 ? round(o.y + (n - o.y) * ky) : n));
      s.w = round(v.w * kw); s.box = null; drawn.delete(s);
    });
    invalidate();
  }
  // Drops a half-done gesture (a palm, or a second finger) without leaving the page changed.
  function abort(a) {
    a.text?.drag?.cancel(); a.space?.cancel(); a.move?.cancel();
    if (a.xf) selection.forEach((s, i) => restore(s, a.xf.before[i]));
  }

  // A drag near an edge scrolls the page, and what is being dragged keeps following the pointer.
  let edgeFrame = 0;
  function edgeScroll() {
    edgeFrame = 0;
    const a = action;
    if (!a?.pointer || !(a.move || a.marq)) return;
    if (!a.dragged) { edgeFrame = requestAnimationFrame(edgeScroll); return; } // a click near an edge stays put
    const r = stage.getBoundingClientRect(), { clientX: x, clientY: y } = a.pointer, [dx, dy] = edgePull(r, x, y);
    if (dx || dy) {
      stopMotion(); scroll(dx, dy); rect = null;
      const pt = world(a.pointer);
      if (a.move) a.move.to(pt); else a.marq.b = pt;
      invalidate();
    }
    edgeFrame = requestAnimationFrame(edgeScroll);
  }
  function animate(next) {
    if (next !== undefined) fx = next && !still() ? { ...next, t0: performance.now() } : null;
    if (!fxFrame) fxFrame = requestAnimationFrame(tick);
  }
  function tick() {
    fxFrame = 0;
    if (action?.stroke) { fx = null; return; } // never wipe ink being written
    overlay();
    if (fx || (action?.poly && !still())) fxFrame = requestAnimationFrame(tick);
  }

  function loop(poly, alpha, dark) {
    if (poly.length < 2) return;
    const z = view.z, a = poly[0], b = poly[poly.length - 1];
    fg.save(); fg.globalAlpha = alpha; fg.lineCap = fg.lineJoin = 'round';
    fg.beginPath(); poly.forEach((q, i) => fg[i ? 'lineTo' : 'moveTo'](q.x, q.y));
    fg.fillStyle = dark ? 'rgba(197,168,230,.07)' : 'rgba(122,69,176,.07)'; fg.fill();
    fg.strokeStyle = dark ? '#c9c9cf' : '#62626a'; fg.lineWidth = 1.6 / z;
    fg.setLineDash([3 / z, 5 / z]); fg.lineDashOffset = still() ? 0 : -performance.now() / 45 / z; fg.stroke();
    fg.setLineDash([]); fg.globalAlpha = alpha * 0.5; fg.lineWidth = 1 / z;
    fg.beginPath(); fg.moveTo(b.x, b.y); fg.lineTo(a.x, a.y); fg.stroke(); // where the loop will close
    fg.restore();
  }
  const BLUE = '#2f80ed', BLUE_TINT = 'rgba(47,128,237,.14)';
  function marquee(b) {
    fg.save(); fg.fillStyle = BLUE_TINT; fg.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
    fg.strokeStyle = BLUE; fg.lineWidth = 1.2 / view.z; fg.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); fg.restore();
  }
  function frameBox(b, grow, dark, active, handles) {
    const z = view.z, blue = settings.tool === 'select';
    fg.save();
    fg.fillStyle = blue ? BLUE_TINT : dark ? 'rgba(197,168,230,.07)' : 'rgba(122,69,176,.06)'; fg.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
    fg.strokeStyle = blue ? BLUE : dark ? '#a9a9b0' : '#6e6e76'; fg.lineWidth = 1.2 / z; fg.setLineDash(blue ? [] : [2.5 / z, 3.5 / z]);
    fg.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); fg.setLineDash([]);
    for (const h of handles ? HANDLES : []) {
      const q = at(b, h), r = (h[2] ? 8 : 7) * grow * (h === active ? 1.3 : 1) / z;
      if (r <= 0) continue;
      fg.beginPath();
      if (h[2]) fg.arc(q.x, q.y, r, 0, 7); else fg.roundRect(q.x - r, q.y - r, r * 2, r * 2, 3 / z);
      fg.shadowColor = 'rgba(0,0,0,.35)'; fg.shadowBlur = 8 * dpr; fg.shadowOffsetY = 2 * dpr;
      fg.fillStyle = blue ? BLUE : h === active ? (dark ? '#c5a8e6' : '#7a45b0') : '#6c6c72'; fg.fill();
      fg.shadowColor = 'transparent'; fg.strokeStyle = '#fff'; fg.lineWidth = 2.5 / z; fg.stroke();
    }
    fg.restore();
  }
  const spaceGuide = (g, alpha, dark) => InsertSpace.guide(fg, g, { view, W, H, dark, alpha, boxes: g.items.map((s) => pad(bounds(s), 4 / view.z)) });
  // Keeps the selection menu floating just above (or below) the selection.
  function placeMenu(b) {
    const menu = document.getElementById('selTools');
    const busy = !!(action?.move || action?.xf || action?.poly || action?.marq);
    menu.classList.toggle('away', busy);
    if (!b || menu.hidden || !menu.offsetParent) return;
    const r = stage.getBoundingClientRect(), o = menu.offsetParent.getBoundingClientRect(), gap = 20;
    const w = menu.offsetWidth, h = menu.offsetHeight, top = (b.y0 - view.y) * view.z, bottom = (b.y1 - view.y) * view.z;
    let y = top - h - gap;
    if (y < 8) y = bottom + gap;
    y = Math.max(8, Math.min(y, r.height - h - 8));
    const x = Math.max(8, Math.min(((b.x0 + b.x1) / 2 - view.x) * view.z - w / 2, r.width - w - 8));
    Object.assign(menu.style, { left: `${x + r.left - o.left}px`, top: `${y + r.top - o.top}px`, bottom: 'auto' });
  }
  function overlay() {
    clearLive();
    if (!page) return;
    setTransform(fg);
    const dark = isDark(page.template);
    const t = fx ? Math.min(1, (performance.now() - fx.t0) / fx.ms) : 1;
    if (action?.space) spaceGuide(action.space, 1, dark);
    if (action?.poly) loop(action.poly, 1, dark);
    if (fx?.poly) loop(fx.poly, 1 - outCubic(t), dark);
    if (fx?.space) spaceGuide(fx.space, 1 - t * t, dark);
    if (action?.marq) marquee(boxOf(action.marq));
    const boxes = selection.length ? selBoxes() : [], one = boxes.length === 1;
    for (const box of boxes) {
      let shownBox = box, grow = 1;
      if (one && fx?.from) { // the box settles from the loop onto the ink
        const k = spring(t);
        shownBox = Object.fromEntries(Object.keys(box).map((n) => [n, fx.from[n] + (box[n] - fx.from[n]) * k]));
        grow = Math.max(0, spring(Math.max(0, t * 1.4 - 0.4)));
      }
      frameBox(shownBox, grow, dark, action?.xf?.h, one);
    }
    placeMenu(boxes.sort((a, b) => a.y0 - b.y0)[0] || null); // beside the topmost one
    if (fx && t >= 1) fx = null;
  }

  // ---- text ----
  // A text container, as in OneNote on iPad: a move bar and delete button show only while it is being edited.
  const textUnder = (pt) => [...page.items].reverse().find((s) => s.t === 'text' && near(s, pt, 4));
  function placeEditor() {
    const { el, box, item } = editing, top = (item.y - view.y) * view.z;
    box.style.left = `${(item.x - view.x) * view.z}px`; box.style.top = `${top}px`;
    box.classList.toggle('under', top < 44); // no room above: the bar goes below
    // iOS zooms the whole app into any field under 16px, so small text is typed at 16px and scaled down.
    const px = item.size * view.z, font = Math.max(16, px), k = px / font;
    el.style.fontSize = `${font}px`; el.style.color = shown(item.c);
    el.style.transform = `scale(${k})`; el.style.minWidth = `${160 / k}px`;
    // The box is always exactly as large as its text: no wrapping and no scrolling inside it.
    el.style.width = el.style.height = '0px';
    const w = Math.max(160 / k, el.scrollWidth + font), h = el.scrollHeight;
    el.style.width = `${w}px`; el.style.height = `${h}px`;
    el.style.margin = `0 ${w * (k - 1)}px ${h * (k - 1)}px 0`; // the frame takes the size seen, not the size laid out
  }
  // Moves the page, not the text, so the line being typed stays visible above the toolbar or keyboard.
  function followTyping() {
    if (!editing) return;
    placeEditor();
    const r = stage.getBoundingClientRect(), box = editing.el.getBoundingClientRect();
    const bottom = Math.min(r.bottom - 90, (window.visualViewport?.height || innerHeight) - 12);
    if (box.bottom > bottom) { view.y += (box.bottom - bottom) / view.z; invalidate(); }
  }
  // Buttons on the container must not take the focus from the text or draw on the page.
  function hold(node) {
    node.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); });
    node.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); }, { passive: false });
    node.addEventListener('mousedown', (e) => e.preventDefault());
  }
  function textBar() {
    const bar = document.createElement('div'); bar.className = 'tbar';
    const grip = document.createElement('div'); grip.className = 'tgrip'; grip.title = 'Drag to move';
    const del = document.createElement('button'); del.type = 'button'; del.className = 'tdel'; del.title = 'Delete text'; del.textContent = '\u2715';
    bar.append(grip, del); hold(bar);
    let drag = null;
    grip.addEventListener('pointerdown', (e) => {
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, from: { x: editing.item.x, y: editing.item.y } };
      grip.setPointerCapture(e.pointerId);
    });
    grip.addEventListener('pointermove', (e) => {
      if (!drag || !editing || e.pointerId !== drag.id) return;
      editing.item.x = drag.from.x + (e.clientX - drag.x) / view.z; editing.item.y = drag.from.y + (e.clientY - drag.y) / view.z;
      placeEditor();
    });
    for (const type of ['pointerup', 'pointercancel']) grip.addEventListener(type, () => { drag = null; });
    del.addEventListener('pointerup', (e) => { e.stopPropagation(); if (!editing) return; editing.el.value = ''; finishText(); });
    return bar;
  }
  function editText(pt) {
    finishText();
    const found = textUnder(pt);
    const item = found ? { ...found } : { t: 'text', x: pt.x, y: pt.y, s: '', c: settings.color, size: settings.size.text };
    const box = document.createElement('div'); box.className = 'tbox';
    const el = document.createElement('textarea'); el.className = 'tin';
    el.value = item.s; el.wrap = 'off'; el.dir = 'ltr'; el.placeholder = 'Type here';
    box.append(textBar(), el); textLayer.append(box);
    selection = []; hooks.state();
    el.addEventListener('input', () => { followTyping(); keepDraft(); });
    editing = { el, box, item, found };
    invalidate(); placeEditor(); el.focus({ preventScroll: true });
    el.addEventListener('blur', () => { if (editing?.el === el) finishText(); });
  }
  // A copy of the page with what is in the open box, so closing the app mid-sentence loses nothing.
  function keepDraft() {
    if (!editing) return;
    const { el, item } = editing, value = el.value.replace(/\s+$/, '');
    item.id ||= Model.uid();
    editing.drafted = true;
    const items = page.items.filter((s) => s.id !== item.id);
    if (value) items.push({ ...item, s: value });
    hooks.draft({ ...page, items });
  }
  function finishText() {
    if (!editing) return;
    const { el, box, item, found, drafted } = editing; editing = null;
    const value = el.value.replace(/\s+$/, ''); box.remove();
    scrollTo(0, 0); // iPad shifts the window while its keyboard is open
    const old = found && (page.items.find((s) => found.id && s.id === found.id) || found);
    if (old ? value !== old.s || item.x !== old.x || item.y !== old.y : value) {
      const next = value ? { ...item, s: value } : null;
      if (old) page.items = page.items.filter((s) => s !== old);
      if (next) page.items.push(next);
      commit({ add: next ? [next] : [], del: old ? [old] : [] });
    } else if (drafted) hooks.change(); // typed and taken back: overwrite the draft
    invalidate();
  }

  // ---- title, date and time: double-tap to change them ----
  function headerBoxes() {
    const [day = '', time = ''] = (header.date || '').split('\t');
    bg.save();
    bg.font = '400 26px "Segoe UI", -apple-system, sans-serif'; const tw = bg.measureText(header.title || '').width;
    bg.font = '13px "Segoe UI", -apple-system, sans-serif'; const dw = bg.measureText(day).width, mw = bg.measureText(time).width;
    bg.restore();
    const tx = Math.max(245, 54 + dw + 30);
    return [
      { kind: 'title', x0: 41, y0: 14, x1: 41 + Math.max(291, tw + 28), y1: 56 },
      { kind: 'date', x0: 46, y0: 56, x1: 62 + dw, y1: 82 },
      { kind: 'time', x0: tx - 8, y0: 56, x1: tx + mw + 14, y1: 82 }
    ];
  }
  const headerHit = (pt) => (header.editable ? headerBoxes().find((b) => pt.x >= b.x0 && pt.x <= b.x1 && pt.y >= b.y0 && pt.y <= b.y1) : null);
  let lastTap = null, pendingTap = null;
  let readOnly = false; // a deleted page is shown: it can be moved and zoomed, never changed
  function doubleTap(e) {
    if (readOnly) return false;
    rect = null;
    const pt = world(e), head = headerHit(pt), key = head ? head.kind : settings.tool === 'select' ? textUnder(pt) : null;
    if (!key) { lastTap = null; return false; }
    const t = Date.now(), first = lastTap;
    if (!first || first.key !== key || t - first.t > 450 || Math.hypot(e.clientX - first.x, e.clientY - first.y) > 30) {
      lastTap = { key, t, x: e.clientX, y: e.clientY, top: undo[undo.length - 1] };
      return false;
    }
    lastTap = null;
    // Take back the dot that the first tap drew.
    const op = undo[undo.length - 1], dot = op !== first.top && op?.add?.length === 1 && !op.del && op.add[0].p ? bounds(op.add[0]) : null;
    if (dot && (dot.x1 - dot.x0) * view.z < 10 && (dot.y1 - dot.y0) * view.z < 10) { undo.pop(); apply(op, true); hooks.change(); hooks.state(); invalidate(); }
    pendingTap = { id: e.pointerId, run: () => {
      if (!head) return editText(pt);
      finishText();
      const r = stage.getBoundingClientRect(), x = r.left + (head.x0 - view.x) * view.z, y = r.top + (head.y0 - view.y) * view.z;
      hooks.header(head.kind, { left: x, top: y, width: (head.x1 - head.x0) * view.z, height: (head.y1 - head.y0) * view.z, zoom: view.z });
    } };
    return true;
  }

  // ---- pointer input ----
  // What gets stored in a stroke (0 to 1; 0.5 is the chosen thickness), so it looks the same on every device.
  // feel: below 0 a light touch is enough, above 0 you press harder. strength: how much the width varies.
  function curve(raw, o = settings.pen) {
    return o.on ? Math.max(0, Math.min(1, 0.5 + (raw ** (2 ** (o.feel / 100)) - 0.5) * o.strength / 100)) : 0.5;
  }
  const pressure = (e) => (e.pointerType === 'pen' ? curve(e.pressure || 0.5) : 0.5); // mouse and finger draw evenly

  function start(e) {
    if (settle) sharpen(); // write on the sharp page, never under a redraw that is still due
    const pt = world(e);
    let tool = settings.tool;
    if (e.pointerType === 'pen' && (e.buttons & 32 || e.button === 5)) tool = 'eraser'; // tablet eraser end
    if (readOnly || e.button === 1 || space) tool = 'pan';
    rect = null; rect = stage.getBoundingClientRect();
    action = { id: e.pointerId, tool }; lastInk = Date.now(); seen = null; clearTip();
    if (tool === 'text') { // a tap types, a drag moves the text under it (or the page)
      const was = !!editing;
      finishText();
      if (headerHit(pt)) { action = null; return; }
      const hit = textUnder(pt); // tapping away from a box only closes it
      action.text = { hit, pt, x: e.clientX, y: e.clientY, drag: hit && createDrag([hit], pt, shift), moved: false, idle: was && !hit, last: { x: e.clientX, y: e.clientY } };
      return;
    }
    finishText();
    replaying++;
    fx = null;
    if (tool === 'select') {
      action.pointer = action.down = { clientX: e.clientX, clientY: e.clientY };
      const add = e.shiftKey || e.ctrlKey || e.metaKey; // adds to the selection, or takes away
      if (add) {
        const hit = partAt(pt);
        if (!hit) action.marq = { a: pt, b: pt, keep: [...selection] };
        else if (hit.every((s) => selection.includes(s))) selection = selection.filter((s) => !hit.includes(s));
        else selection = [...new Set([...selection, ...hit])];
      } else if (!grab(pt)) {
        const hit = partAt(pt);
        selection = hit || [];
        if (hit) action.move = createDrag(selection, pt, shift);
        else action.marq = { a: pt, b: pt };
      }
      edgeFrame ||= requestAnimationFrame(edgeScroll);
      invalidate(); hooks.state(); return;
    }
    const axis = InsertSpace.TOOLS[tool];
    if (axis) {
      selection = []; hooks.state();
      const side = axis === 'y' ? 'y0' : 'x0';
      action.space = Object.assign(createDrag(page.items.filter((s) => s.t !== 'obj' && !off(s) && bounds(s)[side] >= pt[axis]), pt, shift),
        { axis, start: pt, line: pt[axis], at: pt[axis === 'y' ? 'x' : 'y'] });
      invalidate(); return;
    }
    if (tool === 'pan') { action.last = { x: e.clientX, y: e.clientY }; return; }
    if (tool === 'eraser') { selection = []; action.removed = []; action.added = []; erase(pt); return; }
    if (tool === 'lasso') {
      action.pointer = action.down = { clientX: e.clientX, clientY: e.clientY };
      if (grab(pt)) { edgeFrame ||= requestAnimationFrame(edgeScroll); invalidate(); return; }
      selection = []; action.poly = [pt]; invalidate(); hooks.state(); animate(); return;
    }
    if (selection.length) { selection = []; hooks.state(); } // nothing to update when starting an ordinary stroke
    if (tool === 'shape') { action.from = pt; action.shape = settings.shape; action.stroke = { t: 'pen', sh: 1, c: settings.color, w: settings.size.pen, p: [pt.x, pt.y, 0.5] }; }
    else {
      action.stroke = { t: tool, c: settings.color, w: settings.size[tool], p: [pt.x, pt.y, pressure(e)] };
    }
    clearLive(); setTransform(fg); drawStroke(fg, action.stroke);
  }

  // The end of the line being written: a curve from where the fixed ink stops to the pen, and a little past it,
  // because Safari shows ink a few frames late. Only this layer is redrawn, so a wrong guess never stays.
  function drawTip(s, e) {
    clearTip();
    const at = action.raw, n = s.p.length, last = seen;
    const dt = last ? e.timeStamp - last.t : 0;
    const vx = dt > 0 ? (at.x - last.x) / dt : 0, vy = dt > 0 ? (at.y - last.y) / dt : 0;
    // the speed is averaged, so the guessed end does not jitter from one sample to the next
    seen = { x: at.x, y: at.y, t: e.timeStamp, vx: last ? ((last.vx ?? vx) + vx) / 2 : 0, vy: last ? ((last.vy ?? vy) + vy) / 2 : 0 };
    if (n < 3) return;
    let end = at;
    if (e.pointerType !== 'mouse') {
      const guess = e.getPredictedEvents?.()[0];
      let dx = guess ? world(guess).x - at.x : seen.vx * 14, dy = guess ? world(guess).y - at.y : seen.vy * 14;
      const far = Math.hypot(dx, dy) * view.z, cut = far > 14 ? 14 / far : 1; // never more than 14 screen pixels
      end = { x: at.x + dx * cut, y: at.y + dy * cut };
    }
    const ctrl = { x: s.p[n - 3], y: s.p[n - 2] };
    const from = n >= 6 ? { x: (s.p[n - 6] + ctrl.x) / 2, y: (s.p[n - 5] + ctrl.y) / 2 } : ctrl;
    const w = s.w * (0.35 + 1.3 * s.p[n - 1]);
    setTransform(tg); tg.lineCap = tg.lineJoin = 'round'; tg.lineWidth = w;
    tg.strokeStyle = s.c === 'rainbow' ? `hsl(${(n / 3 * 7) % 360} 90% 60%)` : shown(s.c);
    tg.beginPath(); tg.moveTo(from.x, from.y); tg.quadraticCurveTo(ctrl.x, ctrl.y, end.x, end.y); tg.stroke();
    const k = dpr * view.z, m = w * k + 4, pts = [from, ctrl, end];
    const xs = pts.map((q) => (q.x - view.x) * k), ys = pts.map((q) => (q.y - view.y) * k);
    const x = Math.min(...xs) - m, y = Math.min(...ys) - m;
    ahead = [x, y, Math.max(...xs) + m - x, Math.max(...ys) + m - y];
  }

  function move(e) {
    const merged = e.getCoalescedEvents?.(), events = merged?.length ? merged : [e];
    if (action.tool === 'pan') {
      track(e.clientX - action.last.x, e.clientY - action.last.y);
      view.x -= (e.clientX - action.last.x) / view.z; view.y -= (e.clientY - action.last.y) / view.z;
      action.last = { x: e.clientX, y: e.clientY }; clamp(); invalidate(); return;
    }
    if (action.text) {
      const t = action.text;
      if (!t.moved && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 8) return;
      t.moved = true;
      if (t.drag) t.drag.to(world(e));
      else { view.x -= (e.clientX - t.last.x) / view.z; view.y -= (e.clientY - t.last.y) / view.z; clamp(); }
      t.last = { x: e.clientX, y: e.clientY }; invalidate(); return;
    }
    if (action.space) {
      const g = action.space, q = world(e), y = g.axis === 'y';
      g.to(y ? { x: g.start.x, y: q.y } : { x: q.x, y: g.start.y }); g.at = y ? q.x : q.y; invalidate(); return;
    }
    if (action.shape) {
      let to = world(e);
      if (action.shape === 'line') to = straight(action.from, to);
      action.stroke.p = shapePoints(action.shape, action.from, to);
      clearLive(); setTransform(fg); drawStroke(fg, action.stroke); return;
    }
    if (action.stroke) {
      const s = action.stroke, before = s.p.length / 3;
      for (const ev of events) {
        const raw = world(ev), n = s.p.length;
        // A very light stabiliser takes the sensor jitter off the Pencil; the tip layer still reaches the pen.
        const k = ev.pointerType === 'mouse' ? 0.55 : ev.pointerType === 'pen' ? 0.75 : 0.9, f = action.f || { x: s.p[0], y: s.p[1] };
        const pt = { x: f.x + (raw.x - f.x) * k, y: f.y + (raw.y - f.y) * k };
        action.f = pt; action.raw = raw;
        if (Math.hypot(pt.x - s.p[n - 3], pt.y - s.p[n - 2]) * view.z < 0.4) continue;
        const pr = s.p[n - 1] * 0.5 + pressure(ev) * 0.5; // steadies tablet pressure
        s.p.push(Math.round(pt.x * 100) / 100, Math.round(pt.y * 100) / 100, Math.round(pr * 1000) / 1000);
      }
      if (s.t === 'hl') { if (s.p.length / 3 > before) { clearLive(); setTransform(fg); drawStroke(fg, s); } return; }
      if (s.p.length / 3 > before) { setTransform(fg); drawStroke(fg, s, before, true); }
      drawTip(s, e);
      return;
    }
    const pt = world(e);
    if (action.pointer) {
      action.pointer = { clientX: e.clientX, clientY: e.clientY };
      action.dragged ||= Math.hypot(e.clientX - action.down.clientX, e.clientY - action.down.clientY) >= 8;
    }
    if (action.tool === 'eraser') { events.forEach((ev) => erase(world(ev))); return; }
    if (action.xf) return resize(pt);
    if (action.move) { action.move.to(pt); invalidate(); return; }
    if (action.marq) { action.marq.b = pt; animate(); }
    if (action.poly) { action.poly.push(pt); animate(); }
  }

  function end() {
    const a = action; action = null;
    queueMicrotask(() => Bus.emit('idle')); // after this gesture's changes are saved
    if (!a) return;
    lastInk = Date.now();
    if (a.text) {
      const t = a.text; rect = null;
      if (t.moved) { if (t.drag) commit({ move: t.drag.items, dx: t.drag.dx, dy: t.drag.dy }); }
      else if (!t.idle && !a.cancelled) editText(t.pt);
      invalidate(); return;
    }
    if (a.space) {
      const g = a.space, dist = g.axis === 'y' ? g.dy : g.dx;
      // Rows, columns and zones move (or stretch) with the space, though they are only seen on the Layout tab.
      const layout = page.items.filter((s) => s.t === 'obj' || s.hb);
      const after = InsertSpace.shift(layout, g.axis, g.line, Math.abs(dist) > 2 ? dist : 0, { span: true, start: (s) => bounds(s)[g.axis === 'y' ? 'y0' : 'x0'] });
      const del = layout.filter((s, i) => after[i] !== s), add = after.filter((s, i) => layout[i] !== s);
      if ((g.items.length || del.length) && Math.abs(dist) > 2) {
        const op = { move: g.items, dx: g.dx, dy: g.dy, ...(del.length && { del, add }) };
        if (del.length) { page.items = page.items.filter((s) => !del.includes(s)).concat(add); hid = null; }
        commit(op); animate({ space: g, ms: 550 });
      } else abort(a);
      rect = null; invalidate(); return;
    }
    rect = null;
    if (a.marq) {
      const r = boxOf(a.marq); // a plain click selects nothing
      const found = (r.x1 - r.x0) * view.z > 3 || (r.y1 - r.y0) * view.z > 3 ? boxPick(r) : [];
      selection = [...new Set([...(a.marq.keep || []), ...found])];
      hooks.state(); invalidate(); return;
    }
    if (a.stroke) {
      if (a.raw && !a.shape) { // finish exactly where the pen lifted
        const p = a.stroke.p, n = p.length;
        if (Math.hypot(a.raw.x - p[n - 3], a.raw.y - p[n - 2]) * view.z > 0.4) p.push(Math.round(a.raw.x * 100) / 100, Math.round(a.raw.y * 100) / 100, p[n - 1]);
      }
      page.items.push(a.stroke); commit({ add: [a.stroke] });
      setTransform(bg); drawStroke(bg, a.stroke); clearLive(); // no full redraw per stroke
    } else if (a.removed?.length) commit({ del: a.removed, add: a.added });
    else if (a.xf) { if (Math.abs(a.xf.k - 1) > 0.001) commit({ xf: selection.map((s, i) => [s, a.xf.before[i], snapshot(s)]) }); invalidate(); }
    else if (a.move) { if (a.move.dx || a.move.dy) commit({ move: [...a.move.items], dx: a.move.dx, dy: a.move.dy }); invalidate(); }
    else if (a.poly) {
      selection = a.poly.length > 2 ? lassoPick(a.poly) : [];
      const xs = a.poly.map((q) => q.x), ys = a.poly.map((q) => q.y);
      const from = selection.length ? { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } : null;
      hooks.state(); animate({ poly: a.poly, from, ms: 320 }); invalidate();
    }
  }

  // Scrolling and zooming with one or two fingers. Every touch event carries the fingers that are really on
  // the screen, so a lift that Safari never reports cannot break the next pinch.
  const mine = new Map(); // finger id -> where and when it landed
  let nav = null;         // the fingers being followed and where they were last
  const badge = document.createElement('div');
  badge.className = 'zoom-badge'; badge.setAttribute('aria-hidden', 'true'); stage.append(badge);
  let badgeTimer = 0;
  const hideBadge = () => { clearTimeout(badgeTimer); badge.classList.remove('on'); };
  function showBadge() { // as OneNote: the zoom level in the middle of the page while pinching
    badge.textContent = view.z >= 5.999 ? 'Maximum' : view.z <= 0.2501 ? 'Minimum' : `${Math.round(view.z * 100)}%`;
    badge.classList.add('on'); clearTimeout(badgeTimer); badgeTimer = setTimeout(hideBadge, 700);
  }
  function navigate(e) {
    if (!page) return;
    const down = [...e.touches], ids = new Set(down.map((t) => t.identifier));
    for (const id of mine.keys()) if (!ids.has(id)) mine.delete(id);
    if (e.type === 'touchstart' && !e.target.closest?.('.tbox')) {
      for (const t of e.changedTouches) {
        if (t.touchType === 'stylus' || penOnPage() || (t.radiusX || 0) > 45) continue; // pencil or palm
        // A palm that came to rest between words must not turn the next finger's scroll into a pinch.
        if (penUsed) for (const [id, f] of mine) if (Date.now() - f.t > 700 && !f.moved) mine.delete(id);
        if (!mine.size) { gesture = { view: { ...view }, far: 0 }; stopMotion(); }
        mine.set(t.identifier, { t: Date.now(), x: t.clientX, y: t.clientY, moved: false });
      }
    }
    const two = down.filter((t) => mine.has(t.identifier)).slice(0, 2);
    for (const t of two) {
      const f = mine.get(t.identifier), far = Math.hypot(t.clientX - f.x, t.clientY - f.y);
      if (far > 8) f.moved = true;
      if (gesture) gesture.far = Math.max(gesture.far, far);
    }
    if (!two.length || action) { // a finger that picks does not also scroll
      if (!two.length && nav?.moving && e.type === 'touchend') fling();
      nav = null; return;
    }
    const r = stage.getBoundingClientRect(), [a, b] = two;
    const now = { key: two.map((t) => t.identifier).join(), x: (b ? (a.clientX + b.clientX) / 2 : a.clientX) - r.left,
      y: (b ? (a.clientY + b.clientY) / 2 : a.clientY) - r.top, d: b ? Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) : 0 };
    // A finger added or lifted starts again from where the fingers are now, so the page never jumps.
    if (nav?.key !== now.key) { nav = { ...now, moving: !!nav?.moving }; return; }
    if (!nav.moving) {
      const need = two.length > 1 ? 3 : Date.now() - lastHover < 500 ? 20 : penUsed ? 6 : 3;
      if (Math.hypot(now.x - nav.x, now.y - nav.y) < need && Math.abs(now.d - nav.d) < need) return;
      nav = { ...now, moving: true }; return;
    }
    const dx = now.x - nav.x, dy = now.y - nav.y;
    track(dx, dy);
    view.x -= dx / view.z; view.y -= dy / view.z;
    if (nav.d > 20 && now.d > 20) { zoomAt(now.x, now.y, view.z * (now.d / nav.d)); if (Math.abs(now.d - nav.d) > 0.5) showBadge(); }
    clamp(); invalidate(); nav = { ...now, moving: true };
  }
  for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) stage.addEventListener(type, navigate, { passive: true });

  // A palm that landed just before the pen must not leave the page moved or marked.
  function dropTouches() {
    if (action?.touch) { abort(action); if (action.removed?.length) { page.items = page.items.filter((s) => !action.added.includes(s)); page.items.push(...action.removed); } action = null; rect = null; clearLive(); queueMicrotask(() => Bus.emit('idle')); }
    if (gesture && (gesture.far || 0) < 30) /* only a palm's drift is undone, never a real scroll or zoom */ { view = { ...gesture.view }; hooks.state(); }
    touches.clear(); mine.clear(); nav = null; gesture = null; hideBadge(); invalidate();
  }
  stage.addEventListener('pointerdown', (e) => {
    if (!page || e.target.closest?.('.tbox') || (e.pointerType === 'mouse' && e.button === 2)) return;
    e.preventDefault();
    stopMotion(); // ink must never move under the pen
    if (e.pointerType === 'pen') {
      lastPen = Date.now(); penDown = penUsed = true;
      if (touches.size || action?.touch) dropTouches();
      if (action) end(); // a lift that was never reported must not block the next stroke
    }
    if (e.pointerType === 'touch') {
      // A pen lift that Safari never reported must not leave fingers ignored for good.
      if (penOnPage() || Math.max(e.width, e.height) > 90) return; // palm (Safari reports many fingertips above 60)
      penDown = false;
      if (action && !action.touch && action.pen) end(); // a pen stroke whose lift went missing
    }
    if (!touches.size && !mine.size && doubleTap(e)) return;
    if (e.pointerType === 'touch') {
      // Only picking with a finger is handled here. Scroll and zoom are handled by the touch events below.
      if (action?.touch) { if (action.removed?.length) commit({ del: action.removed, add: action.added }); abort(action); action = null; touches.clear(); clearLive(); invalidate(); queueMicrotask(() => Bus.emit('idle')); return; }
      if (action || mine.size) return;
      const at = () => { rect = null; return world(e); };
      const picks = settings.tool === 'text' || (settings.tool === 'select' && (() => { const pt = at(); return selectedAt(pt) || !!partAt(pt); })());
      if (!readOnly && picks) { touches.set(e.pointerId, true); capture(e.pointerId); start(e); if (action) action.touch = true; }
      return;
    }
    if (action) return;
    capture(e.pointerId);
    start(e);
    if (action) action.pen = e.pointerType === 'pen';
    cursor(e);
  });
  // Raw updates arrive before the next frame, which lowers pen latency where supported.
  const rawInput = 'onpointerrawupdate' in window;
  const freehand = (e) => action?.stroke && !action.shape && !action.touch && e.pointerId === action.id;
  if (rawInput) stage.addEventListener('pointerrawupdate', (e) => { if (freehand(e)) move(e); });
  stage.addEventListener('pointermove', (e) => {
    if (rawInput && freehand(e)) { if (e.pointerType === 'pen' && e.buttons) lastPen = Date.now(); cursor(e); return; }
    if (e.pointerType === 'pen') { if (e.buttons) lastPen = Date.now(); else lastHover = Date.now(); } // hovering does not block fingers
    cursor(e);
    if (action && e.pointerId === action.id) move(e);
  });
  const up = (e) => {
    if (e.pointerType === 'pen') { penDown = false; lastPen = Date.now(); }
    if (pendingTap?.id === e.pointerId) { const tap = pendingTap; pendingTap = null; if (e.type === 'pointerup') tap.run(); return; }
    if (action && e.pointerId === action.id) action.cancelled = e.type === 'pointercancel';
    if (touches.delete(e.pointerId)) { if (action?.touch && e.pointerId === action.id) end(); return; }
    if (action && e.pointerId === action.id) {
      const panned = action.tool === 'pan';
      end();
      if (panned && e.type === 'pointerup') fling();
    }
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointerup', (e) => cursor(e));
  stage.addEventListener('pointercancel', up);
  // The same for a finger: once none is left on the screen, forget any whose lift went missing.
  for (const name of ['touchend', 'touchcancel']) document.addEventListener(name, (e) => {
    if ([...e.touches].some((t) => t.touchType !== 'stylus') || !touches.size) return;
    if (action?.touch) end();
    touches.clear();
  }, true);

  // Safari can lose the Pencil's lift on the canvas, which left every finger ignored. Catch it anywhere.
  const penLifted = () => {
    if (penDown) { penDown = false; lastPen = Date.now(); }
    if (action?.pen) end(); // even if the lift came with another pointer id
  };
  stage.addEventListener('lostpointercapture', (e) => { if (e.pointerType === 'pen') setTimeout(penLifted); });
  for (const name of ['pointerup', 'pointercancel']) addEventListener(name, (e) => { if (e.pointerType === 'pen') setTimeout(penLifted); }, true);
  for (const name of ['touchend', 'touchcancel']) document.addEventListener(name, (e) => {
    const stylus = (list) => [...list].some((t) => t.touchType === 'stylus');
    if (stylus(e.changedTouches) && !stylus(e.touches)) setTimeout(penLifted);
  }, true);

  // ---- the ink dot that replaces the mouse pointer ----
  const dot = document.createElement('div'); dot.id = 'inkDot'; dot.hidden = true; stage.append(dot);
  const INKING = ['pen', 'hl', 'eraser', 'shape'];
  let hover = null;
  const resizeCursor = (h) => (!h[2] ? 'ns-resize' : h[0] === h[1] ? 'nwse-resize' : 'nesw-resize');
  // The mouse pointer for every tool that does not draw with the ink dot.
  function pointerFor(tool) {
    if (space || tool === 'pan') return action?.tool === 'pan' ? 'grabbing' : 'grab';
    if (action?.xf) return resizeCursor(action.xf.h);
    if (action?.move) return 'move';
    if (tool === 'text') return 'text';
    if (InsertSpace.TOOLS[tool]) return InsertSpace.TOOLS[tool] === 'y' ? 'ns-resize' : 'ew-resize';
    if (tool !== 'select' && tool !== 'lasso') return '';
    const idle = tool === 'select' ? 'default' : 'crosshair';
    if (action || !hover || !page) return idle;
    const r = stage.getBoundingClientRect(), pt = { x: (hover.x - r.left) / view.z + view.x, y: (hover.y - r.top) / view.z + view.y };
    if (selection.length) {
      const h = handleUnder(pt);
      if (h) return resizeCursor(h);
      if (selectedAt(pt)) return 'move';
    }
    return tool === 'select' && partAt(pt) ? 'move' : idle;
  }
  // iPad and iPhone (iPadOS calls itself a Mac): no dot under the Pencil, hovering or writing.
  const applePencil = /iPad|iPhone|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
  function cursor(e) {
    // While a pen or finger is writing, the dot is not needed, and placing it forces a layout on every sample.
    if (action?.stroke && e && e.pointerType !== 'mouse') { if (!dot.hidden) dot.hidden = true; hover = null; return; }
    if (e) hover = e.pointerType === 'touch' || (applePencil && e.pointerType === 'pen') ? null : { x: e.clientX, y: e.clientY, eraser: e.pointerType === 'pen' && !!(e.buttons & 32) };
    const tool = readOnly ? 'pan' : hover?.eraser ? 'eraser' : settings.tool, on = INKING.includes(tool) && !space;
    stage.classList.toggle('inking', on);
    stage.style.cursor = on ? '' : pointerFor(tool);
    dot.hidden = !on || !hover || !page;
    if (dot.hidden) return;
    const r = stage.getBoundingClientRect(), eraser = tool === 'eraser';
    const d = eraser ? settings.size.eraser * 2 : Math.max(5, settings.size[tool === 'hl' ? 'hl' : 'pen'] * view.z);
    dot.className = eraser ? 'eraser' : '';
    dot.style.width = dot.style.height = `${d}px`;
    dot.style.background = eraser ? 'transparent' : settings.color === 'rainbow' ? 'conic-gradient(red, yellow, lime, cyan, blue, magenta, red)' : shown(settings.color);
    dot.style.opacity = tool === 'hl' ? 0.6 : 1;
    dot.style.transform = `translate(${hover.x - r.left - d / 2}px, ${hover.y - r.top - d / 2}px)`;
  }
  stage.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') { hover = null; cursor(); } });
  // A palm resting on the toolbar, undo or a list while writing must not press anything.
  for (const name of ['touchstart', 'touchend']) document.addEventListener(name, (e) => {
    if (penBusy() && [...e.changedTouches].every((t) => t.touchType !== 'stylus') && e.cancelable) e.preventDefault();
  }, { capture: true, passive: false });
  for (const name of ['pointerdown', 'pointerup', 'click', 'contextmenu']) document.addEventListener(name, (e) => {
    if (e.pointerType === 'touch' && penBusy() && !stage.contains(e.target)) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  // Safari's own pinch must never zoom the app itself; the page has its own pinch zoom.
  for (const name of ['gesturestart', 'gesturechange']) document.addEventListener(name, (e) => e.preventDefault(), { passive: false });
  // Safari's own pinch and Scribble gestures.
  for (const name of ['gesturestart', 'gesturechange', 'dblclick']) stage.addEventListener(name, (e) => e.preventDefault());
  // Stops iPadOS Scribble, the magnifier and page scrolling from taking over the pen.
  for (const name of ['touchstart', 'touchmove']) stage.addEventListener(name, (e) => { if (!e.target.closest?.('.tbox')) e.preventDefault(); }, { passive: false });
  stage.addEventListener('contextmenu', (e) => e.preventDefault());
  // The browser must never scroll the canvas area itself to chase the text cursor.
  for (const box of [stage, textLayer]) box.addEventListener('scroll', () => { box.scrollTop = box.scrollLeft = 0; });
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    if (e.ctrlKey) {
      // About 10% per mouse notch; touchpad pinches send many small steps.
      const delta = e.deltaY * (e.deltaMode === 1 ? 33 : 1);
      return zoomBy(e.clientX - r.left, e.clientY - r.top, Math.exp(-delta / (Math.abs(delta) >= 40 ? 550 : 120)));
    }
    const k = e.deltaMode === 1 ? 33 : 1, dx = (e.shiftKey ? e.deltaY : e.deltaX) * k, dy = (e.shiftKey ? 0 : e.deltaY) * k;
    if (e.deltaMode === 1 || Math.max(Math.abs(dx), Math.abs(dy)) >= 50) return ease(dx, dy);
    glide = flow = null; scroll(dx, dy);
  }, { passive: false });
  let space = false;
  addEventListener('keydown', (e) => { if (e.code === 'Space' && !/INPUT|TEXTAREA/.test(e.target.tagName)) { space = true; cursor(); } });
  addEventListener('keyup', (e) => { if (e.code === 'Space') { space = false; cursor(); } });

  new ResizeObserver(() => {
    W = stage.clientWidth || 1; H = stage.clientHeight || 1; dpr = window.devicePixelRatio || 1;
    const cw = Math.round(Math.max(W, innerWidth) * dpr), ch = Math.round(Math.max(H, innerHeight) * dpr);
    if (cw === base.width && ch === base.height) { // the picture already covers the new size: nothing to redraw
      if (page) { updateBars(); if (editing) placeEditor(); } return;
    }
    ahead = null; sharpView = null;
    for (const c of [base, live, tip]) { // one canvas pixel per screen pixel, never resampled
      c.width = cw; c.height = ch;
      c.style.width = `${cw / dpr}px`; c.style.height = `${ch / dpr}px`;
    }
    render();
  }).observe(stage);

  // Everything that changes the page. A read-only page (readonly.js) refuses all of it here, whoever asks.
  const EDITS = ['copyObjects', 'putObjects', 'makeObjects', 'moveStrokes', 'addToObject', 'regroup', 'makeObject', 'slice', 'addItems', 'replaceItems', 'putObject',
    'dropObject', 'dropObjects', 'deleteObjects', 'stamp', 'swap', 'glide', 'undo', 'redo', 'paste', 'textAt', 'deleteSelection', 'duplicateSelection', 'recolorSelection'];
  const api = {
    settings, hooks, curve,
    set readOnly(on) { readOnly = on; cursor(); },
    get page() { return readOnly ? null : page; }, // editing tools find no page to work on
    get hasPage() { return !!page; },
    get zoom() { return view.z; },
    get canUndo() { return undo.length > 0; },
    get canRedo() { return redo.length > 0; },
    get selected() { return selection.length; },
    get selectedItems() { return selection; },
    get busy() { return !!action; },
    // Copies whole objects, set slightly aside, as one undo step.
    copyObjects(ids, by = 24) {
      const found = Model.withInk(page.items, () => true).filter((g) => ids.includes(g.obj.id));
      if (found.length) addCopies(found.flatMap((g) => g.strokes.map(({ box, ...s }) => JSON.parse(JSON.stringify(s)))), found.map((g) => g.obj), by, by);
      hooks.state();
    },
    putObjects(list) {
      if (!list.length) return;
      const byId = new Map(list.map((o) => [o.id, o]));
      page.items = page.items.map((s) => byId.get(s.id) || s);
      hid = null; hooks.change(); invalidate(); hooks.state();
    },
    // Ids of the objects whose ink is fully selected on the page.
    get selectedObjects() { return page && selection.length ? wholeObjects(selection).map((o) => o.id) : []; },
    // True while writing, including the short gaps between letters and words.
    get writing() { return !!action || Date.now() - lastInk < 3000; },
    veil(ids) { veil = new Set(ids); selection = selection.filter((s) => !veil.has(s.o)); sharpView = null; invalidate(); hooks.state(); },
    load(data, info) {
      veil = new Set();
      stopMotion();
      finishText(); action = null; fx = null; page = data; header = info || {}; undo = []; redo = []; selection = [];
      view = { x: 0, y: 0, z: W && W < 600 ? 0.6 : 1 }; // top of the page at 100%, as iPad opens it (smaller only on phones)
      invalidate(); hooks.state();
    },
    // Turns the selected ink into one object.
    smooth,
    toScreen: (x, y) => ({ x: (x - view.x) * view.z, y: (y - view.y) * view.z }),
    toWorld: (e) => { rect = null; return world(e); },
    // Scrolls by screen pixels, for tools that drag past the edge of the page.
    panBy: (dx, dy) => { stopMotion(); scroll(dx, dy); },
    // Several objects at once, with any records that go with them, as one undo step.
    makeObjects(list, records = []) {
      const set = list.flatMap((g) => g.strokes.map((s) => [s, s.o, g.obj.id])), add = [...list.map((g) => g.obj), ...records];
      if (!add.length) return;
      const op = { set, add }; selection = []; apply(op); commit(op); invalidate();
    },
    // [{strokes, dx, dy}], as one undo step.
    moveStrokes(moves) {
      if (!moves.length) return;
      const op = { moves }; selection = []; apply(op); commit(op); invalidate();
    },
    // Moves this ink into an object that already exists, as one undo step.
    addToObject(strokes, id) {
      const op = { set: strokes.map((s) => [s, s.o, id]) }; selection = []; apply(op); commit(op); invalidate();
    },
    // New groupings ([stroke, before, after]) with the records made and removed, as one undo step.
    regroup(set, add, del) {
      const op = { set, add, del }; selection = []; apply(op); commit(op); invalidate();
    },
    makeObject(obj) {
      const set = selection.map((s) => [s, s.o, obj.id]);
      const op = { set, add: [obj] };
      apply(op); commit(op); invalidate();
    },
    // One object per row ('y') or column ('x'): the selected ink marks where each one is,
    // and all loose ink on the page joins the nearest one. Returns how many were made.
    slice(axis, uid) {
      const span = (s) => { const b = bounds(s); return axis === 'y' ? [b.y0, b.y1] : [b.x0, b.x1]; };
      const groups = [], gap = axis === 'y' ? 12 : 40;
      for (const [a, b] of selection.map(span).sort((p, q) => p[0] - q[0])) {
        const last = groups[groups.length - 1];
        if (last && a <= last[1] + gap) last[1] = Math.max(last[1], b); else groups.push([a, b]);
      }
      if (groups.length < 2) return 0;
      const mid = groups.map(([a, b]) => (a + b) / 2), half = (mid[mid.length - 1] - mid[0]) / (mid.length - 1) / 2;
      const edges = [mid[0] - half, ...mid.slice(1).map((v, i) => (v + mid[i]) / 2), mid[mid.length - 1] + half];
      const kind = axis === 'y' ? 'Row' : 'Column';
      const made = mid.map((_, i) => Model.create({ id: uid(), name: `${kind} ${i + 1}`, cat: kind, created: Date.now() + i }));
      const set = [], used = new Set();
      for (const s of page.items) {
        if (s.t === 'obj' || s.o || s.tp) continue;
        const [a, b] = span(s), c = (a + b) / 2, i = made.findIndex((_, k) => c >= edges[k] && c < edges[k + 1]);
        if (i > -1) { set.push([s, undefined, made[i].id]); used.add(made[i]); }
      }
      if (!used.size) return 0;
      const op = { set, add: [...used] };
      selection = []; apply(op); commit(op); invalidate();
      return used.size;
    },
    // Copies with new ids that keep their objects and links together.
    remap(items, uid) {
      const ids = new Map(items.filter((s) => s.id).map((s) => [s.id, uid()]));
      return items.map((s) => ({ ...s, id: ids.get(s.id) || uid(), ...(s.o && { o: ids.get(s.o) }), ...(s.atRow && { atRow: ids.get(s.atRow) || '' }), ...(s.atCol && { atCol: ids.get(s.atCol) || '' }), ...(s.links && { links: s.links.map((l) => ids.get(l)).filter(Boolean) }) }));
    },
    addItems(records) {
      const ids = new Map(records.map((r) => [r.id, r]));
      page.items = [...page.items.map((s) => ids.get(s.id) || s), ...records.filter((r) => !page.items.some((s) => s.id === r.id))];
      hooks.change(); invalidate(); hooks.state();
    },
    // For moves between pages: history is cleared so that undo cannot bring back a second copy.
    replaceItems(items) { page.items = items; selection = []; undo = []; redo = []; hooks.change(); invalidate(); hooks.state(); },
    putObject(obj) {
      const i = page.items.findIndex((s) => s.id === obj.id);
      if (i > -1) page.items[i] = obj; else page.items.push(obj); // new records, such as sheet rows
      hid = null; // the next line must see the new state
      if (obj.hide && selection.some(off)) { selection = selection.filter((s) => !off(s)); hooks.state(); }
      hooks.change(); invalidate();
    },
    dropObject(id) {
      const del = page.items.filter((s) => s.id === id);
      page.items = page.items.filter((s) => s.id !== id); const op = { del }; commit(op); invalidate(); deleted('object', op);
    },
    // Several objects as one undo step; their ink stays.
    dropObjects(ids) {
      const del = page.items.filter((s) => ids.includes(s.id));
      if (!del.length) return;
      page.items = page.items.filter((s) => !del.includes(s)); selection = []; const op = { del }; commit(op); invalidate(); hooks.state(); deleted('object', op);
    },
    // The objects and their ink, as one undo step. A sheet row with nothing else in it goes too.
    deleteObjects(ids) {
      const rows = new Set(Model.spareRows(page.items, ids));
      const del = page.items.filter((s) => ids.includes(s.id) || ids.includes(s.o) || rows.has(s));
      if (!del.length) return;
      page.items = page.items.filter((s) => !del.includes(s)); selection = []; const op = { del }; commit(op); invalidate(); hooks.state(); deleted('object', op);
    },
    focusObject(id, move = true) {
      const ids = [].concat(id);
      selection = page.items.filter((s) => ids.includes(s.o) && !off(s));
      if (move && selection.length) { const b = union(selection); view.x = b.x0 - 60; view.y = b.y0 - 100; clamp(); }
      invalidate(); hooks.state();
    },
    header(info) { header = info; invalidate(); },
    filter(ids) { only = ids; invalidate(); },
    get tagMode() { return tagMode; },
    markTemplate(on) { if (on !== markTemplate) { markTemplate = on; invalidate(); } },
    quietTags(on) { quiet = on; invalidate(); },
    setTagMode(mode) { tagMode = mode; try { localStorage.setItem('inknotes.objectTags', mode); } catch { /* private mode */ } invalidate(); },
    get lastOp() { return undo[undo.length - 1]; },
    showLayout(on) { if (on !== layoutOn) { layoutOn = on; invalidate(); } },
    finishText, invalidate, replay, paint, bounds, cursor: () => cursor(),
    // Adds copies of a template's ink and text to the page (undoable).
    stamp(items) {
      if (!page || !items.length) return;
      const add = this.remap(JSON.parse(JSON.stringify(items)), Model.uid);
      page.items.push(...add); commit({ add }); invalidate();
    },
    // Several records out and in, as one undo step. A changed record keeps its id.
    swap(del, add) {
      if (!page || (!del.length && !add.length)) return;
      const gone = new Set(del);
      page.items = page.items.filter((s) => !gone.has(s)).concat(add); selection = []; hid = null;
      commit({ add, del, laid: true }); invalidate(); // laid: already placed, nothing to refit
    },
    // Ids of the whole objects being dragged right now.
    get draggedObjects() { return action?.move && selection.length ? wholeObjects(selection).map((o) => o.id) : []; },
    // swap(), with ink that changes place gliding from where it was.
    glide(del, add, ms = 320) {
      const pose = (s) => (s.p ? s.p.slice() : { x: s.x, y: s.y, size: s.size });
      const was = new Map(del.filter((s) => s.p || s.t === 'text').map((s) => [s.id, pose(s)]));
      this.swap(del, add);
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return Promise.resolve();
      const runs = add.filter((s) => was.has(s.id)).map((s) => ({ s, a: was.get(s.id), b: pose(s) }));
      const set = (k) => {
        const mix = (a, b) => a + (b - a) * k;
        for (const { s, a, b } of runs) {
          if (s.p) s.p = b.map((v, i) => (k === 1 ? v : mix(a[i], v)));
          else Object.assign(s, { x: mix(a.x, b.x), y: mix(a.y, b.y), size: mix(a.size, b.size) });
          s.box = null;
        }
        invalidate();
      };
      set(0);
      return new Promise((done) => {
        const t0 = performance.now(), tick = (now) => {
          const t = Math.max(0, Math.min(1, (now - t0) / ms));
          set(t === 1 ? 1 : 1 - (1 - t) ** 3);
          if (t < 1) return requestAnimationFrame(tick);
          hooks.change(); done();
        };
        requestAnimationFrame(tick);
      });
    },
    // Changes from another device: [[itemId or 'template', value or null]].
    merge(changes) {
      if (!page) return;
      for (const [key, value] of changes) {
        if (key === 'template') { if (value) page.template = value; continue; }
        const i = page.items.findIndex((s) => s.id === key);
        if (!value) { if (i > -1) page.items.splice(i, 1); }
        else if (i > -1) page.items[i] = { ...value };
        else page.items.push({ ...value });
      }
      selection = []; invalidate(); hooks.state();
    },
    undo: () => step(undo, redo, true),
    redo: () => step(redo, undo, false),
    resetZoom: () => zoomTo(W / 2, H / 2, 1),
    // Back to how a page opens: normal size, scrolled to the top left.
    resetView() { stopMotion(); view = { x: 0, y: 0, z: W && W < 600 ? 0.6 : 1 }; invalidate(); hooks.state(); },
    setZoom: (z) => zoomTo(W / 2, H / 2, z),
    // Right-click: select what is under the pointer, unless the click is inside the selection.
    pickAt(e) {
      rect = null;
      if (!page) return 0;
      finishText();
      const pt = world(e);
      if (!selectedAt(pt)) { selection = partAt(pt, 8 / view.z) || []; invalidate(); hooks.state(); }
      return selection.length;
    },
    selectAll() { if (!page) return; selection = page.items.filter((s) => s.t !== 'obj' && !off(s)); invalidate(); hooks.state(); },
    copySelection() { if (selection.length) clip = JSON.stringify({ ink: selection, objects: wholeObjects(selection) }); },
    get canPaste() { return !!clip; },
    paste(e) {
      rect = null;
      if (!page || !clip) return;
      const { ink, objects } = JSON.parse(clip), from = union(ink), to = world(e);
      addCopies(ink, objects, to.x - from.x0, to.y - from.y0); hooks.state();
    },
    textAt(e) { rect = null; if (page) editText(world(e)); },
    deleteSelection() {
      if (!selection.length) return;
      const del = selection; selection = []; page.items = page.items.filter((s) => !del.includes(s)); const op = { del }; commit(op); invalidate(); deleted('selection', op);
    },
    duplicateSelection() {
      if (!selection.length) return;
      addCopies(JSON.parse(JSON.stringify(selection)), wholeObjects(selection), 30, 30); hooks.state();
    },
    // False when there is nothing to change, so the caller can treat the tap as a normal one.
    recolorSelection(color = settings.color) {
      if (!selection.some((s) => s.c !== color)) return false;
      const del = selection, add = del.map((s) => ({ ...JSON.parse(JSON.stringify(s)), c: color }));
      page.items = page.items.filter((s) => !del.includes(s)).concat(add); selection = add; commit({ add, del }); invalidate();
      return true;
    },
    // The used part of the page as a PNG blob.
    paint,
    exportPNG() {
      finishText();
      const all = page.items.length ? union(page.items) : { x1: 0, y1: 0 };
      const w = Math.max(1000, all.x1 + 40), h = Math.max(1200, all.y1 + 40), k = Math.min(2, 4000 / Math.max(w, h));
      const c = document.createElement('canvas'); c.width = w * k; c.height = h * k;
      const g = c.getContext('2d'); g.scale(k, k); paint(g, { x0: 0, y0: 0, x1: w, y1: h });
      return new Promise((ok) => c.toBlob(ok, 'image/png'));
    }
  };
  const refused = { slice: () => 0, recolorSelection: () => false, glide: () => Promise.resolve() };
  for (const name of EDITS) {
    const edit = api[name];
    api[name] = (...args) => (readOnly ? refused[name]?.() : edit.apply(api, args));
  }
  return api;
})();
