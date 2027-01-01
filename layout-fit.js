// Rows, columns and zones grow to hold their content and shrink back, pushing or pulling the rest of the page.
// Pure data: bounds(stroke) is passed in.
import { Slots } from './slot-model.js';
import { Model } from './model.js';
import { InsertSpace } from './insert-space.js';

export const LayoutFit = (() => {
  const PAD = 8, LEN = 480; // LEN: how long a column is when there are no rows
  const union = (list) => list.reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }));
  const inside = (b, s) => { const x = (b.x0 + b.x1) / 2; return x >= s.x && x <= s.x + s.w && b.y0 >= s.y - 1 && b.y0 < s.y + s.h; };

  // What moves as one: each object's ink, and each loose stroke or text. Table lines are part of the layout.
  function units(items, bounds) {
    const out = Model.visible(items).map(({ obj, strokes }) => ({ id: obj.id, strokes, box: union(strokes.map(bounds)) }));
    for (const s of Model.loose(items)) if (!s.hb && !s.line && !(s.p && s.p.length === 6)) out.push({ strokes: [s], box: bounds(s) });
    return out;
  }
  // The height this slot needs, and the ink that belongs to it.
  function need(slot, list, assign, only, bounds) {
    const mine = list.filter((u) => (assign?.has(u.id) ? assign.get(u.id) === slot.id : inside(u.box, slot)));
    const stacked = assign && (!only || only === slot.id);
    const placed = stacked ? mine.filter((u) => assign.has(u.id)) : [];
    const rest = mine.filter((u) => !placed.includes(u));
    const height = Math.max(0, placed.length ? Slots.stack(slot, placed).height : 0, ...rest.map((u) => u.box.y1 - slot.y + PAD));
    return { height, ids: mine.flatMap((u) => u.strokes.map((s) => s.id)) };
  }
  // Resizes one stretch along y and moves what is below it.
  function push(items, bounds, slots, delta, edge, assign, only) {
    const list = units(items, bounds), keep = new Set(slots.flatMap((s) => need(s, list, assign, only, bounds).ids));
    // Zones beside the one that changed keep what is in them.
    for (const z of Slots.list(items)) if (z.y < edge - 1 && z.y + z.h > edge + 1) for (const u of list) if (inside(u.box, z)) u.strokes.forEach((s) => keep.add(s.id));
    const top = new Map(list.flatMap((u) => u.strokes.map((s) => [s.id, u.box.y0])));
    const moved = InsertSpace.shift(items, 'y', edge, delta, { keep, start: (s) => top.get(s.id) ?? bounds(s).y0 });
    return slots[0]?.virtual ? Slots.follow(items, moved) : moved; // rows and columns take only what is attached
  }

  // assign: Map(object id -> slot id) of where objects are about to be stacked; without it, only what is there counts.
  function fit(items, bounds, { assign = null, only = null } = {}) {
    const tallest = (slots, list) => Math.max(0, ...slots.map((s) => need(s, list, assign, only, bounds).height));
    // One stretch: `ids` are the slots in it, `size` its height now, `base` the height it was given.
    function settle(ids, size, base, edge, write) {
      const slots = Slots.every(items).filter((s) => ids(s));
      const next = Math.ceil(Math.max(base, tallest(slots, units(items, bounds))));
      if (Math.abs(next - size) < 1) return;
      const moved = push(items, bounds, slots, next - size, edge, assign, only);
      items = write(moved, next);
    }
    const bandsOf = (axis) => items.filter((s) => s.band === axis && !s.off).sort((a, b) => a.at - b.at);
    const rows = bandsOf('row'), cols = bandsOf('col');
    for (const { id } of rows) {
      const b = items.find((s) => s.id === id);
      settle((s) => s.virtual && s.id.split(':')[1] === id, b.size, b.min ?? b.size, Slots.fold(b.at + b.size, Slots.gaps(items, 'row')),
        (list, size) => list.map((s) => (s.id === id ? { ...s, size, min: b.min ?? b.size } : s)));
    }
    // Areas with only columns grow downwards; areas with only rows grow sideways. A splitter after them is pushed.
    const areas = new Set([...rows, ...cols].map((b) => Slots.regionOf(items, b)));
    for (const region of areas) {
      const mine = (axis) => bandsOf(axis).filter((b) => Slots.regionOf(items, b) === region);
      const c = mine('col'), r = mine('row');
      if (c.length && r.length) continue;
      const axis = c.length ? 'col' : 'row', list = c.length ? c : r, y = axis === 'col';
      const start = list[0].from ?? (y ? 150 : 40), cut = Slots.nextCut(items, y ? 'h' : 'v', start);
      const len = cut ? cut.at - Slots.BEFORE - start : Math.max(...list.map((b) => b.len ?? (y ? LEN : 720)));
      const base = cut ? (cut.min ?? cut.at) - Slots.BEFORE - start : Math.max(...list.map((b) => b.minLen ?? b.len ?? (y ? LEN : 720)));
      const ids = new Set(list.map((b) => b.id)), slots = Slots.every(items).filter((s) => s.virtual && ids.has(s.id.split(':')[1]));
      const all = units(items, bounds);
      const inner = y ? slots.map((s) => need(s, all, assign, only, bounds).height)
        : all.filter((u) => slots.some((s) => { const m = (u.box.y0 + u.box.y1) / 2; return m >= s.y && m <= s.y + s.h && u.box.x0 >= s.x - 1 && u.box.x0 < s.x + s.w; })).map((u) => u.box.x1 - start + PAD);
      const next = Math.ceil(Math.max(base, 40, ...inner));
      if (Math.abs(next - len) < 1) continue;
      const edge = Slots.fold(start + len, Slots.gaps(items, y ? 'row' : 'col'));
      let moved;
      if (y) moved = push(items, bounds, slots, next - len, edge, assign, only);
      else {
        const left = new Map(all.flatMap((u) => u.strokes.map((s) => [s.id, u.box.x0])));
        const keep = new Set(all.filter((u) => u.box.x0 < start + len).flatMap((u) => u.strokes.map((s) => s.id)));
        moved = Slots.follow(items, InsertSpace.shift(items, 'x', edge, next - len, { keep, start: (s) => left.get(s.id) ?? bounds(s).x0 }));
      }
      // What was chosen by hand is remembered, so the area closes up again.
      items = moved.map((s) => (cut && s.id === cut.id ? { ...s, min: cut.min ?? cut.at } : !cut && ids.has(s.id) ? { ...s, len: next, minLen: base } : s));
    }
    for (const { id } of Slots.list(items).filter((z) => !z.off && !z.hb).sort((a, b) => a.y - b.y)) {
      const z = items.find((s) => s.id === id);
      settle((s) => s.id === id, z.h, z.minH ?? z.h, z.y + z.h,
        (list, h) => list.map((s) => (s.id === id ? { ...s, h, minH: z.minH ?? z.h } : s)));
    }
    return items;
  }

  // Every object to its slot, making room first. Returns the new list of items.
  function snap(items, bounds, { forced, only = null, grow = true } = {}) {
    const assign = Slots.assign(items, bounds, forced);
    const roomy = grow ? fit(items, bounds, { assign, only: only?.id }) : items;
    const to = new Map([...assign].map(([obj, id]) => [obj, { id }]));
    return Slots.patch(roomy, Slots.arrange(roomy, bounds, to, only));
  }

  // A row, column or zone set to a new size by hand: what comes after it is pushed or pulled. axis: 'x' or 'y'.
  function resize(items, bounds, id, axis, size) {
    const r = items.find((s) => s.id === id);
    if (!r) return items;
    const y = axis === 'y', key = r.band ? 'size' : y ? 'h' : 'w';
    let edge;
    if (r.band) edge = Slots.fold(r.at + r.size, Slots.gaps(items, r.band));
    else edge = y ? r.y + r.h : r.x + r.w;
    // Never smaller than what is inside.
    const slots = Slots.every(items).filter((s) => (r.band ? s.virtual && s.id.split(':').includes(id) : s.id === id));
    const list = units(items, bounds), mine = list.filter((u) => slots.some((s) => inside(u.box, s)));
    const least = Math.max(40, ...mine.map((u) => { const s = slots.find((z) => inside(u.box, z)); return (y ? u.box.y1 - s.y : u.box.x1 - s.x) + PAD; }));
    const next = Math.round(Math.max(size, least)), keep = new Set(mine.flatMap((u) => u.strokes.map((s) => s.id)));
    const start = new Map(list.flatMap((u) => u.strokes.map((s) => [s.id, y ? u.box.y0 : u.box.x0])));
    // With no splitter to push, a resize stays inside its own area.
    let within;
    if (r.band && Slots.cuts(items, y ? 'v' : 'h').length && !Slots.nextCut(items, y ? 'h' : 'v', r.at)) {
      const area = Slots.regionOf(items, r);
      within = (s) => {
        if (s.band) return Slots.regionOf(items, s) === area;
        if (s.split || (s.t === 'obj' && s.slot !== 1)) return true;
        const b = s.slot === 1 ? { x0: s.x, x1: s.x + s.w, y0: s.y, y1: s.y + s.h } : bounds(s);
        return Slots.regionAt(items, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2) === area;
      };
    }
    const moved = InsertSpace.shift(items, axis, edge, next - r[key], { keep, only: within, start: (s) => start.get(s.id) ?? bounds(s)[y ? 'y0' : 'x0'] });
    const base = r.band ? { min: next } : y ? { minH: next } : {};
    return (r.band ? Slots.follow(items, moved) : moved).map((s) => (s.id === id ? { ...s, [key]: next, ...base } : s));
  }
  // A splitter dragged by hand: everything after it moves along. It stops at what is before it.
  function split(items, bounds, id, by) {
    const c = items.find((s) => s.id === id), y = c.split === 'h', end = y ? 'y1' : 'x1', begin = y ? 'y0' : 'x0';
    const before = units(items, bounds).filter((u) => u.box[begin] < c.at);
    const rows = items.filter((s) => s.band === (y ? 'row' : 'col') && s.at < c.at).map((s) => s.at + s.size);
    const froms = items.filter((s) => s.band === (y ? 'col' : 'row') && s.from < c.at).map((s) => s.from + 40);
    const least = Math.max(140, ...before.map((u) => u.box[end]), ...rows, ...froms) + Slots.BEFORE;
    const d = Math.max(Math.min(0, least - c.at), by);
    const keep = new Set(before.flatMap((u) => u.strokes.map((s) => s.id)));
    const moved = InsertSpace.shift(items, y ? 'y' : 'x', Slots.fold(c.at, Slots.gaps(items, y ? 'row' : 'col')), d, { keep });
    return Slots.follow(items, moved).map((s) => (s.id === id ? { ...s, at: c.at + d, min: c.at + d } : s));
  }
  return { fit, snap, resize, split };
})();
