// Selecting and moving things on the page. Everything that highlights, hit-tests or drags uses this.

// A selection splits into parts: one for each object, and one for any loose ink.
export function parts(items) {
  const by = new Map();
  for (const s of items) { const key = s.o || ''; if (!by.has(key)) by.set(key, []); by.get(key).push(s); }
  return [...by.values()];
}
export const inBox = (b, pt, m = 0) => pt.x >= b.x0 - m && pt.x <= b.x1 + m && pt.y >= b.y0 - m && pt.y <= b.y1 + m;

// A live drag of items: they follow the pointer. cancel() puts them back.
export function createDrag(items, from, shift) {
  let last = from;
  const by = (dx, dy) => { for (const s of items) shift(s, dx, dy); };
  return {
    items, dx: 0, dy: 0,
    to(pt) { const dx = pt.x - last.x, dy = pt.y - last.y; by(dx, dy); this.dx += dx; this.dy += dy; last = pt; },
    cancel() { by(-this.dx, -this.dy); this.dx = this.dy = 0; }
  };
}

// How far to scroll, in screen pixels, while a drag is near or past an edge of the view.
export function edgePull(r, x, y) {
  const pull = (v, low, high) => (v < low + 48 ? -Math.min(24, (low + 48 - v) / 3) : v > high - 48 ? Math.min(24, (v - high + 48) / 3) : 0);
  return [pull(x, r.left, r.right), pull(y, r.top, r.bottom)];
}
