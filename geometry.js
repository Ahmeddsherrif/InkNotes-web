// Plane geometry for picking and grouping ink. Pure: no DOM and no imports.
// A box is { x0, y0, x1, y1 }; a loop is a list of { x, y } that closes itself.
export const size = (b) => Math.max(b.x1 - b.x0, b.y1 - b.y0);
export const area = (b) => (b.x1 - b.x0) * (b.y1 - b.y0);
export const centre = (b) => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });
export const gaps = (a, b) => [Math.max(0, Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1)), Math.max(0, Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1))];
export const grow = (b, by) => ({ x0: b.x0 - by, y0: b.y0 - by, x1: b.x1 + by, y1: b.y1 + by });
export const overlaps = (a, b) => a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0;
export const holds = (b, p) => p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1;
export const join = (boxes) => boxes.reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }));
export const boxOfPoints = (points) => join(points.map((p) => ({ x0: p.x, y0: p.y, x1: p.x, y1: p.y })));
// The box between two corners, as a loop: a dragged rectangle picks by the same rules as a lasso.
export const rectangle = (a, b) => [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];

// Non-zero winding, as the loop is drawn on screen: where a loop crosses over itself stays inside.
export function inLoop(x, y, loop) {
  let winding = 0;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[j], b = loop[i], side = (b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y);
    if (a.y <= y) { if (b.y > y && side > 0) winding++; } else if (b.y <= y && side < 0) winding--;
  }
  return winding !== 0;
}
// Distance from a point to a line of [x, y, pressure, …] points.
export function distance(pt, p) {
  let best = Infinity;
  for (let i = 0; i < p.length; i += 3) {
    const j = Math.min(i + 3, p.length - 3), vx = p[j] - p[i], vy = p[j + 1] - p[i + 1], len = vx * vx + vy * vy;
    const t = len ? Math.max(0, Math.min(1, ((pt.x - p[i]) * vx + (pt.y - p[i + 1]) * vy) / len)) : 0;
    best = Math.min(best, Math.hypot(pt.x - p[i] - t * vx, pt.y - p[i + 1] - t * vy));
  }
  return best;
}
