// Which ink belongs together: the guesses behind Detect, Shuffle and Split.
import { Ink } from './ink.js';
import { gaps, join, size } from './geometry.js';

export const LEVELS = [0.25, 0.45, 0.7, 1, 1.5, 2.2, 3.2];
export const union = (strokes) => join(strokes.map(Ink.bounds));
// Strokes side by side join into words, and words on one line join up; lines stay apart.
// Dots and dashes join their nearest neighbour, underlines join the line above.
export function cluster(strokes, k) {
  if (!strokes.length) return [];
  const boxes = strokes.map(Ink.bounds), sizes = boxes.map(size).sort((a, b) => a - b);
  const unit = Math.max(24, Math.min(90, sizes[Math.floor(sizes.length / 2)]));
  const root = strokes.map((_, i) => i), find = (i) => (root[i] === i ? i : (root[i] = find(root[i])));
  const big = [], small = [];
  boxes.forEach((b, i) => (size(b) < unit * 0.35 ? small : big).push(i));
  for (let x = 0; x < big.length; x++) for (let y = x + 1; y < big.length; y++) {
    const [dx, dy] = gaps(boxes[big[x]], boxes[big[y]]);
    if (dx <= unit * 0.65 * k && dy <= unit * 0.14 * k) root[find(big[x])] = find(big[y]);
  }
  for (const i of small) {
    let best = -1, far = unit * 0.7 * k;
    for (const j of big) { const d = Math.hypot(...gaps(boxes[i], boxes[j])); if (d <= far) { far = d; best = j; } }
    if (best > -1) root[find(i)] = find(best); else big.push(i);
  }
  const out = new Map();
  strokes.forEach((s, i) => { const r = find(i); if (!out.has(r)) out.set(r, []); out.get(r).push(s); });
  return joinLines([...out.values()], unit, k).map((list) => ({ strokes: list }));
}
function joinLines(lists, unit, k) {
  const parts = lists.map((list) => ({ list, b: union(list) }));
  const height = (b) => b.y1 - b.y0, width = (b) => b.x1 - b.x0;
  const rule = (b) => height(b) < unit * 0.3 && width(b) > unit * 1.2;
  const belongs = (a, b) => {
    const [dx, dy] = gaps(a, b);
    if (rule(a) || rule(b)) {
      const [line, text] = rule(a) ? [a, b] : [b, a];
      const across = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      return dy <= unit * 0.5 * k && line.y0 > (text.y0 + text.y1) / 2 && across > 0.5 * Math.min(width(a), width(b));
    }
    const low = Math.min(height(a), height(b)), overlap = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    return overlap > 0.5 * low && dx <= Math.max(unit, Math.min(low, 90)) * 1.3 * k;
  };
  // A joined line can reach its next neighbour, so repeat until nothing changes.
  for (let again = true; again;) {
    again = false;
    for (let x = 0; x < parts.length; x++) for (let y = parts.length - 1; y > x; y--) {
      if (!belongs(parts[x].b, parts[y].b)) continue;
      parts[x].list.push(...parts[y].list); parts[x].b = union(parts[x].list); parts.splice(y, 1); again = true;
    }
  }
  return parts.map((p) => p.list);
}
// A written list: one group for each line. Dots, crosses and dashes join the nearest line.
export function rows(strokes, k) {
  if (!strokes.length) return [];
  const parts = strokes.map((s) => ({ s, b: Ink.bounds(s) }));
  const heights = parts.map((p) => p.b.y1 - p.b.y0).filter((h) => h > 6).sort((a, b) => a - b);
  const unit = Math.max(18, Math.min(80, heights[Math.floor(heights.length / 2)] || 30));
  const lines = [], small = [], tall = [];
  for (const p of parts.sort((a, b) => (a.b.y0 + a.b.y1) - (b.b.y0 + b.b.y1))) {
    const h = p.b.y1 - p.b.y0;
    if (h < unit * 0.4) { small.push(p); continue; }
    // A stroke several lines high is a drawing: it must not pull those lines together.
    if (h > unit * 2.8) { tall.push(p.s); continue; }
    const line = lines.find((l) => Math.min(l.y1, p.b.y1) - Math.max(l.y0, p.b.y0) > Math.min(h, l.y1 - l.y0) * 0.45 / k);
    if (!line) lines.push({ list: [p], y0: p.b.y0, y1: p.b.y1 });
    else { line.list.push(p); line.y0 = Math.min(line.y0, p.b.y0); line.y1 = Math.max(line.y1, p.b.y1); }
  }
  // A wide gap along a line starts another object (columns, side notes).
  const segments = lines.flatMap((l) => {
    const out = [];
    for (const p of l.list.sort((a, b) => a.b.x0 - b.b.x0)) {
      const last = out[out.length - 1];
      if (last && p.b.x0 - last.b.x1 <= unit * 2.5 * k) {
        last.list.push(p.s);
        last.b = { x0: last.b.x0, y0: Math.min(last.b.y0, p.b.y0), x1: Math.max(last.b.x1, p.b.x1), y1: Math.max(last.b.y1, p.b.y1) };
      } else out.push({ list: [p.s], b: { ...p.b } });
    }
    return out;
  });
  for (const p of small) {
    const far = (g) => Math.hypot(...gaps(p.b, g.b)), near = [...segments].sort((a, b) => far(a) - far(b))[0];
    if (near && far(near) <= unit * 1.2 * k) near.list.push(p.s); else segments.push({ list: [p.s], b: p.b });
  }
  return [...segments.map((g) => ({ strokes: g.list })), ...cluster(tall, k)];
}
// Top to bottom, then left to right.
export function inOrder(groups) {
  return groups.map((g) => ({ g, b: union(g.strokes) })).sort((a, b) => {
    const overlap = Math.min(a.b.y1, b.b.y1) - Math.max(a.b.y0, b.b.y0);
    return overlap > 0.5 * Math.min(a.b.y1 - a.b.y0, b.b.y1 - b.b.y0) ? a.b.x0 - b.b.x0 : a.b.y0 + a.b.y1 - b.b.y0 - b.b.y1;
  }).map((x) => x.g);
}

// The finer parts of one group: its lines, else its words, else its strokes.
export function splitApart(strokes, k = 1) {
  let parts = rows(strokes, k);
  if (parts.length < 2) parts = cluster(strokes, 0.35 * k);
  return parts.length > 1 ? parts : strokes.map((s) => ({ strokes: [s] }));
}
