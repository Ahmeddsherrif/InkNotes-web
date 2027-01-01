// The layer over the page that every object tool draws and gestures on, plus the shapes they share.
import { Ink } from './ink.js';
import { area, distance, grow, holds, rectangle } from './geometry.js';
import { union } from './grouping.js';
import { edgePull } from './selection.js';

const NS = 'http://www.w3.org/2000/svg';
const HOT = '#ffb020';
export const shape = (tag, attrs, style = {}) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  Object.assign(e.style, style);
  return e;
};
export const screen = (b) => { const a = Ink.toScreen(b.x0, b.y0), c = Ink.toScreen(b.x1, b.y1); return { x: a.x - 6, y: a.y - 6, width: c.x - a.x + 12, height: c.y - a.y + 12 }; };
const points = (list) => list.map((p) => { const q = Ink.toScreen(p.x, p.y); return `${q.x},${q.y}`; }).join(' ');

// The box round a group, with a tag at its corner when there is text for one.
export function frame(strokes, { on = false, text = '', fill = 0.06, outline = true } = {}) {
  const r = screen(union(strokes)), colour = on ? HOT : 'var(--accent)';
  const box = shape('rect', { ...r, rx: 10, 'fill-opacity': on ? 0.18 : fill, 'stroke-width': on ? 2.5 : 1.5 }, { fill: colour, stroke: colour });
  const boxes = outline ? [box] : [];
  if (!text) return boxes;
  const width = Math.max(20, text.length * 6.5 + 12);
  const tag = shape('rect', { x: r.x - 6, y: r.y - 10, width, height: 20, rx: 10 }, { fill: colour });
  const label = shape('text', { x: r.x - 6 + width / 2, y: r.y + 4, 'font-size': 11, 'font-weight': 700, 'text-anchor': 'middle' }, { fill: on ? '#241800' : 'var(--on-accent)' });
  label.textContent = text;
  return [...boxes, tag, label];
}
// Strokes drawn over the page: what a loop has caught.
export const trace = (strokes) => strokes.filter((s) => s.p).map((s) => {
  const at = [];
  for (let i = 0; i < s.p.length; i += 3) at.push({ x: s.p[i], y: s.p[i + 1] });
  return shape('polyline', { points: points(at), fill: 'none', stroke: HOT, 'stroke-width': Math.max(2, s.w * Ink.zoom), 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'stroke-opacity': 0.85 });
});
export function badge(at, text) {
  const q = Ink.toScreen(at.x, at.y), label = shape('text', { x: q.x + 16, y: q.y - 12, 'font-size': 13, 'font-weight': 700, 'paint-order': 'stroke', stroke: '#000', 'stroke-width': 4 }, { fill: HOT });
  label.textContent = text;
  return label;
}

// The group under a tap: the one whose ink is there, else the smallest box around it.
export function groupAt(groups, at) {
  const slack = 8 / Ink.zoom;
  const under = groups.map((g) => ({ g, box: union(g.strokes) })).filter(({ box }) => holds(grow(box, slack), at));
  const onInk = under.find(({ g }) => g.strokes.some((s) => s.p && distance(at, s.p) <= slack));
  return (onInk || under.sort((a, b) => area(a.box) - area(b.box))[0])?.g;
}

// Only one tool covers the page at a time.
let current = null;
export const overlays = {
  open(close) { current?.(); current = close; },
  done(close) { if (current === close) current = null; },
  get busy() { return !!current; }
};

// Pointer gestures on the page, turned into a tap or an area (lasso or box). Moving is the page's own job.
//   mode()          'lasso' | 'box' | 'pass' (let the page have the pointer)
//   draw(gesture)   the SVG nodes to show; gesture: { kind, loop, at } or null
//   tap(at), pick(loop, kind)
export function createLayer({ mode, draw, tap, pick }) {
  const stage = document.getElementById('stage');
  const svg = shape('svg', {}, { position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 3, touchAction: 'none' });
  let drag = null, painting = 0, scrolling = 0, seen = '';

  const origin = () => { const o = Ink.toScreen(0, 0); return `${o.x}|${o.y}|${Ink.zoom}`; };
  function gesture() {
    if (!drag?.moved) return null;
    const { kind, from, at, path } = drag;
    return { kind, at, loop: kind === 'lasso' ? path : rectangle(from, at) };
  }
  function paint() {
    cancelAnimationFrame(painting); painting = 0;
    const m = mode(), g = gesture();
    svg.style.pointerEvents = m === 'pass' ? 'none' : 'auto';
    svg.style.cursor = 'crosshair';
    const nodes = draw(g);
    if (g?.loop) nodes.push(shape('polygon', { points: points(g.loop), fill: HOT, 'fill-opacity': 0.08, stroke: HOT, 'stroke-width': 1.5, 'stroke-dasharray': '6 4', 'stroke-linejoin': 'round' }));
    svg.replaceChildren(...nodes);
  }
  const repaint = () => { painting ||= requestAnimationFrame(paint); };

  function extend(e) {
    const at = Ink.toWorld(e), last = drag.path.at(-1);
    drag.at = at;
    if (Math.hypot(at.x - last.x, at.y - last.y) * Ink.zoom >= 2) drag.path.push(at);
  }
  // Near an edge the page scrolls, and the shape keeps growing under the pointer, also with the wheel.
  function follow() {
    scrolling = 0;
    if (!drag) return;
    if (drag.moved) {
      const r = stage.getBoundingClientRect(), { clientX: x, clientY: y } = drag.pointer;
      const [dx, dy] = edgePull(r, x, y);
      if (dx || dy) Ink.panBy(dx, dy);
      if (origin() !== seen) { seen = origin(); extend(drag.pointer); repaint(); }
    }
    scrolling = requestAnimationFrame(follow);
  }
  function down(e) {
    e.preventDefault();
    if (e.button || drag) return; // a second finger or a resting palm
    svg.setPointerCapture(e.pointerId);
    const from = Ink.toWorld(e);
    drag = { id: e.pointerId, from, at: from, path: [from], moved: false, kind: mode(), pointer: { clientX: e.clientX, clientY: e.clientY }, start: { x: e.clientX, y: e.clientY } };
    seen = origin(); scrolling ||= requestAnimationFrame(follow);
  }
  function motion(e) {
    if (!drag || e.pointerId !== drag.id) return;
    drag.pointer = { clientX: e.clientX, clientY: e.clientY };
    for (const step of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) extend(step);
    drag.moved ||= Math.hypot(e.clientX - drag.start.x, e.clientY - drag.start.y) >= 8;
    if (drag.moved) repaint();
  }
  function finish(e) {
    if (!drag || e.pointerId !== drag.id) return;
    if (e.type === 'pointerup') motion(e);
    const g = gesture(), { from } = drag;
    drag = null; cancelAnimationFrame(scrolling); scrolling = 0;
    if (e.type === 'pointerup') {
      if (!g) tap(from);
      else pick(g.loop, g.kind);
    }
    paint();
  }
  svg.onpointerdown = down; svg.onpointermove = motion; svg.onpointerup = svg.onpointercancel = finish;
  // Keep the pen from drawing underneath. The wheel still reaches the page, so it scrolls and zooms.
  for (const name of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'contextmenu']) svg.addEventListener(name, (e) => e.stopPropagation());
  stage.append(svg);
  return { paint, repaint, remove() { drag = null; cancelAnimationFrame(painting); cancelAnimationFrame(scrolling); svg.remove(); } };
}
