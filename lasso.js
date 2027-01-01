// What a loop captures. The one rule used by the Draw tab's lasso and by every object tool.
import { centre, grow, holds, inLoop, join, boxOfPoints, overlaps, size } from './geometry.js';

const STEP = 6, SHARE = 0.5, SPECK = 14;
// The share of a stroke's length inside the loop. Length, not points: slow writing has many more points.
function covered(p, loop) {
  let total = 0, inside = 0;
  for (let i = 3; i < p.length; i += 3) {
    const dx = p[i] - p[i - 3], dy = p[i + 1] - p[i - 2], length = Math.hypot(dx, dy), n = Math.ceil(length / STEP);
    for (let k = 0; k < n; k++) if (inLoop(p[i - 3] + dx * (k + 0.5) / n, p[i - 2] + dy * (k + 0.5) / n, loop)) inside += length / n;
    total += length;
  }
  return total ? inside / total : Number(inLoop(p[0], p[1], loop));
}
// Typed text counts by its centre; ink when at least half of it is inside. box: the stroke's bounds.
export function captures(stroke, loop, box, around = boxOfPoints(loop)) {
  if (!overlaps(box, around)) return false;
  if (stroke.t === 'text') { const c = centre(box); return inLoop(c.x, c.y, loop); }
  return covered(stroke.p, loop) >= SHARE;
}
export function captured(strokes, loop, bounds) {
  if (loop.length < 3) return [];
  const around = boxOfPoints(loop);
  return strokes.filter((s) => captures(s, loop, bounds(s), around));
}
// A dot or a crossbar the loop just missed goes with the writing around it.
export function withSpecks(hits, groups, bounds) {
  const taken = new Set(hits);
  for (const { strokes } of groups) {
    const mine = strokes.filter((s) => taken.has(s));
    if (!mine.length || mine.length === strokes.length) continue;
    const near = grow(join(mine.map(bounds)), SPECK);
    for (const s of strokes) if (!taken.has(s) && size(bounds(s)) < SPECK && holds(near, centre(bounds(s)))) taken.add(s);
  }
  return [...taken];
}
