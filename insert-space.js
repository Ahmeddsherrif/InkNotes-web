// Insert space, downwards ('y') or sideways ('x'): what moves past a line, and the guide drawn while dragging.
// The toolbar tools and the layout's grow-to-fit both use this. No DOM.
import { Slots } from './slot-model.js';

export const InsertSpace = (() => {
  const TOOLS = { space: 'y', hspace: 'x' };
  const movePoints = (p, k, d) => p.map((v, i) => (i % 3 === k ? v + d : v));
  // Everything starting at or past `edge` (page coordinates as seen) moves by `delta`. Unchanged records keep their identity.
  // span: rows, columns and zones that the line crosses stretch with the space. keep: ids that stay put.
  // start(s): where a stroke or text begins along the axis.
  function shift(items, axis, edge, delta, { start, keep, span, only } = {}) {
    if (!delta) return items;
    const y = axis === 'y', along = y ? 'row' : 'col', pos = axis, len = y ? 'h' : 'w';
    const full = Slots.unfold(edge, Slots.gaps(items, along)); // hidden rows and columns keep uncollapsed places
    const grow = (v) => Math.max(40, v + delta);
    return items.map((s) => {
      if (keep?.has(s.id) || (only && !only(s))) return s;
      if (s.split) return s.split === (y ? 'h' : 'v') && s.at >= full - 1 ? { ...s, at: s.at + delta, min: (s.min ?? s.at) + delta } : s;
      if (s.band === along) {
        if (s.at >= full - 1) return { ...s, at: s.at + delta };
        return span && s.at + s.size > full + 1 ? { ...s, size: grow(s.size), ...(s.min && { min: grow(s.min) }) } : s;
      }
      if (s.band) {
        if (s.from == null) return s;
        if (s.from >= full - 1) return { ...s, from: s.from + delta };
        return span && s.len && s.from + s.len > full + 1 ? { ...s, len: grow(s.len) } : s;
      }
      if (s.t === 'obj' && s.slot !== 1) return s;
      const lim = s.hb ? full : edge;
      if (s.slot === 1) {
        if (s[pos] >= lim - 1) return { ...s, [pos]: s[pos] + delta, ...(s.b0 && { b0: { ...s.b0, [pos]: s.b0[pos] + delta } }) };
        return span && s[pos] + s[len] > lim + 1 ? { ...s, [len]: grow(s[len]) } : s;
      }
      if (!start || start(s) < lim - 0.5) return s;
      if (!s.p) return { ...s, [pos]: s[pos] + delta };
      const { box, p0, ...rest } = s, k = y ? 1 : 0;
      return { ...rest, p: movePoints(s.p, k, delta), ...(p0 && { p0: movePoints(p0, k, delta) }) };
    });
  }

  // The two edges of the gap, a wide arrow between them and a tint on what moves.
  // g: the live drag, with axis, the line's start (line) and the pointer position across it (at).
  function guide(ctx, g, { view, W, H, dark, alpha, boxes }) {
    const y = g.axis === 'y', z = view.z, dist = y ? g.dy : g.dx, end = g.line + dist, d = Math.sign(dist), h = Math.abs(dist);
    const pt = (across, a) => (y ? [across, a] : [a, across]);
    ctx.save(); ctx.globalAlpha = alpha;
    ctx.fillStyle = dark ? 'rgba(255,255,255,.13)' : 'rgba(60,40,90,.1)';
    for (const b of boxes) {
      if (b.y1 < view.y || b.y0 > view.y + H / z || b.x1 < view.x || b.x0 > view.x + W / z) continue;
      ctx.beginPath(); ctx.roundRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0, 4 / z); ctx.fill();
    }
    ctx.strokeStyle = dark ? 'rgba(235,235,245,.45)' : 'rgba(40,40,50,.4)'; ctx.lineWidth = 1 / z;
    const from = y ? view.x : view.y, to = from + (y ? W : H) / z;
    for (const a of [g.line, end]) { ctx.beginPath(); ctx.moveTo(...pt(from, a)); ctx.lineTo(...pt(to, a)); ctx.stroke(); }
    if (h * z > 6) {
      const head = Math.min(30 / z, h * 0.65), neck = end - d * head, a = 62 / z, w = 124 / z;
      const ink = ctx.createLinearGradient(...pt(0, g.line), ...pt(0, end));
      ink.addColorStop(0, dark ? 'rgba(170,170,178,.45)' : 'rgba(110,100,130,.2)');
      ink.addColorStop(1, dark ? 'rgba(180,180,188,.8)' : 'rgba(110,100,130,.5)');
      ctx.fillStyle = ink; ctx.beginPath();
      [[-a, g.line], [a, g.line], [a, neck], [w, neck], [0, end], [-w, neck], [-a, neck]]
        .forEach(([across, al], i) => ctx[i ? 'lineTo' : 'moveTo'](...pt(g.at + across, al)));
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  return { TOOLS, shift, guide };
})();
