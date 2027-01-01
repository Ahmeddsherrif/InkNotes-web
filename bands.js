// Show and hide rows, columns and placeholders. Hidden rows and columns collapse, and showing them puts everything back.
// A row or column is a record { t: 'obj', band: 'row'|'col', name, at, size, cat, tags, off }, with `at` in uncollapsed coordinates.
import { Ink } from './ink.js';
import { Model } from './model.js';
import { Log } from './log.js';
import { Slots } from './slot-model.js';

export const Bands = (() => {
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  const items = () => Ink.page?.items || [];

  const { gaps, fold, unfold } = Slots;
  const inside = (v, g) => g.some(([a, b]) => v >= a && v < b);
  const isLine = (s) => !!s.p && (s.line || (!s.o && s.p.length === 6)); // headings are text, and move with their row

  // A free zone (Brainstorm) sits outside the grid: hiding and moving rows and columns leaves it and its ink alone.
  function outside(list) {
    const areas = list.filter((s) => s.free), ink = new Map();
    const within = (b) => areas.some((a) => { const x = (b.x0 + b.x1) / 2, y = (b.y0 + b.y1) / 2; return x >= a.x && x <= a.x + a.w && y >= a.y && y <= a.y + a.h; });
    for (const s of list) if (s.o && s.t !== 'obj') ink.set(s.o, [...(ink.get(s.o) || []), Ink.bounds(s)]);
    // Whatever sits well above the grid (brainstorming, notes) is outside it too. Column headings are just above it.
    const tops = list.flatMap((s) => (s.band === 'row' ? [s.at] : s.band === 'col' && s.from != null ? [s.from] : []));
    const top = tops.length ? Math.min(...tops) - 60 : -Infinity;
    return (s) => {
      if (s.free) return true;
      if (s.t !== 'obj' && !s.hb && !s.o && Ink.bounds(s).y1 < top) return true;
      if (s.o && ink.get(s.o)?.every((v) => v.y1 < top)) return true;
      if (!areas.length) return false;
      if (s.o) { const b = ink.get(s.o); return !!b && within({ x0: Math.min(...b.map((v) => v.x0)), y0: Math.min(...b.map((v) => v.y0)), x1: Math.max(...b.map((v) => v.x1)), y1: Math.max(...b.map((v) => v.y1)) }); }
      return s.t !== 'obj' && !s.hb && within(Ink.bounds(s));
    };
  }

  // The whole page laid out again with these changes to its records.
  function relay(old, patches) {
    const list = old.map((s) => (patches.has(s.id) ? { ...s, ...patches.get(s.id) } : s)).filter((s) => !s.gone);
    const ox = gaps(old, 'col'), oy = gaps(old, 'row'), nx = gaps(list, 'col'), ny = gaps(list, 'row');
    // Compared in uncollapsed coordinates, like everything they may cover.
    const areas = list.filter((s) => s.slot === 1 && s.off).map((s) => (s.hb ? s : { ...s, x: unfold(s.x + s.w / 2, ox) - s.w / 2, y: unfold(s.y + s.h / 2, oy) - s.h / 2 }));
    // Where a unit really is, then whether it is hidden or how far it moves.
    function place(box, was) {
      const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
      const x = was ? cx : unfold(cx, ox), y = was ? cy : unfold(cy, oy);
      const hidden = inside(x, nx) || inside(y, ny) || areas.some((a) => x >= a.x && x <= a.x + a.w && y >= a.y && y <= a.y + a.h);
      return { hidden, dx: (hidden ? x : fold(x, nx)) - cx, dy: (hidden ? y : fold(y, ny)) - cy };
    }
    const flag = (s, hidden) => { const { hb, box, ...rest } = s; return hidden ? { ...rest, hb: 1 } : rest; };
    const move = (s, { hidden, dx, dy }) => {
      const out = flag(s, hidden);
      if (s.p) out.p = s.p.map((v, i) => (i % 3 === 0 ? v + dx : i % 3 === 1 ? v + dy : v));
      else { out.x = s.x + dx; out.y = s.y + dy; }
      return out;
    };
    const next = new Map(), objects = new Map(), free = outside(list);
    for (const s of list) {
      if (free(s) || (s.t === 'obj' && s.slot !== 1)) continue;
      if (s.o) { objects.set(s.o, [...(objects.get(s.o) || []), s]); continue; }
      if (s.slot === 1) {
        // A tall or wide zone that crosses a hidden stretch shrinks instead of hiding; b0 keeps its full size.
        const { b0, ...bare } = s;
        const full = b0 || (s.hb ? { x: s.x, y: s.y, w: s.w, h: s.h } : { x: unfold(s.x, ox), y: unfold(s.y, oy), w: unfold(s.x + s.w, ox) - unfold(s.x, ox), h: unfold(s.y + s.h, oy) - unfold(s.y, oy) });
        const crosses = (a0, len, g) => g.some(([a, b]) => a0 < a && a0 + len > b);
        if (!s.off && (crosses(full.x, full.w, nx) || crosses(full.y, full.h, ny))) {
          const x = fold(full.x, nx), y = fold(full.y, ny);
          next.set(s, { ...flag(bare, false), b0: full, x, y, w: fold(full.x + full.w, nx) - x, h: fold(full.y + full.h, ny) - y });
          continue;
        }
        const zone = { ...bare, ...full };
        const at = place({ x0: zone.x, y0: zone.y, x1: zone.x + zone.w, y1: zone.y + zone.h }, true);
        next.set(s, move(zone, { ...at, hidden: at.hidden || !!s.off }));
        continue;
      }
      // Long strokes such as table lines shrink over a hidden stretch; the full shape is kept in p0.
      const raw = s.p0 || s.p;
      if (raw) {
        const full = s.p0 ? raw : raw.map((v, i) => (i % 3 === 0 ? unfold(v, ox) : i % 3 === 1 ? unfold(v, oy) : v));
        const xs = full.filter((_, i) => i % 3 === 0), ys = full.filter((_, i) => i % 3 === 1);
        const over = (values, g) => g.some(([a, b]) => Math.min(...values) < a && Math.max(...values) > b);
        if (over(xs, nx) || over(ys, ny)) {
          next.set(s, { ...flag(s, false), p0: full, p: full.map((v, i) => (i % 3 === 0 ? fold(v, nx) : i % 3 === 1 ? fold(v, ny) : v)) });
          continue;
        }
        if (s.p0) { const { p0, ...rest } = flag(s, false); const b = Ink.bounds({ ...rest, p: full }); next.set(s, move({ ...rest, p: full }, place(b, true))); continue; }
      }
      next.set(s, move(s, place(Ink.bounds(s), s.hb)));
    }
    // The ink of one object always moves together.
    for (const [id, strokes] of objects) {
      const boxes = strokes.map((s) => Ink.bounds(s));
      const at = place({ x0: Math.min(...boxes.map((b) => b.x0)), y0: Math.min(...boxes.map((b) => b.y0)), x1: Math.max(...boxes.map((b) => b.x1)), y1: Math.max(...boxes.map((b) => b.y1)) }, strokes[0].hb);
      for (const s of strokes) next.set(s, move(s, at));
      const obj = list.find((s) => s.id === id);
      if (obj) next.set(obj, flag(obj, at.hidden));
    }
    const after = list.map((s) => next.get(s) || s);
    return after;
  }
  // One undo step from what is on the page to `after`.
  function commit(after) {
    const old = items();
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const byId = new Map(old.map((s) => [s.id, s])), ids = new Set(after.map((s) => s.id));
    const add = after.filter((s) => !byId.has(s.id) || !same(byId.get(s.id), s));
    const changed = new Set(add.map((s) => s.id));
    Ink.swap(old.filter((s) => changed.has(s.id) || !ids.has(s.id)), add);
  }
  const apply = (patches) => commit(relay(items(), patches));

  // Everything shown, so that positions can be read and rearranged.
  const opened_ = (list) => relay(list, new Map(list.filter((s) => s.band && s.off).map((s) => [s.id, { off: 0 }])));
  const middle = (s, axis) => { const b = Ink.bounds(s); return axis === 'row' ? (b.y0 + b.y1) / 2 : (b.x0 + b.x1) / 2; };
  // Puts the rows (or columns) in this order. The objects attached to each one travel with it.
  function reorder(axis, order) {
    rearrange(axis, order, (now) => {
      const at = new Map();
      let pos = now[0]?.at;
      order.forEach((id, i) => {
        at.set(id, pos);
        pos += now.find((b) => b.id === id).size + (now[i + 1] ? now[i + 1].at - now[i].at - now[i].size : 0);
      });
      return at;
    });
  }
  // A row or column dragged by `delta`: past a neighbour's middle they swap places, otherwise it slides in its gap.
  function drag(id, delta) {
    const band = items().find((s) => s.id === id), list = peers(band), i = list.findIndex((b) => b.id === id);
    const mid = (b) => b.at + b.size / 2, to = mid(band) + delta;
    const order = list.map((b) => b.id).filter((x) => x !== id);
    const j = list.filter((b) => b.id !== id && mid(b) < to).length;
    if (j !== i) { order.splice(j, 0, id); return reorder(band.band, order); }
    const prev = list[i - 1], next = list[i + 1];
    const min = (prev ? prev.at + prev.size : Math.min(band.at, 10)) - band.at, max = next ? next.at - band.at - band.size : Infinity;
    const d = Math.max(Math.min(min, 0), Math.min(Math.max(max, 0), delta));
    if (d) rearrange(band.band, list.map((b) => b.id), (now) => new Map(now.map((b) => [b.id, b.at + (b.id === id ? d : 0)])));
  }
  // Moves the rows (or columns) to new places, with the objects attached to them.
  function rearrange(axis, order, places) {
    const off = items().filter((s) => s.band && s.off).map((s) => [s.id, { off: 1 }]);
    const list = opened_(items()), now = list.filter((s) => s.band === axis && order.includes(s.id)).sort((a, b) => a.at - b.at);
    const area = Slots.regionOf(list, now[0]);
    // Only what is in the same area moves.
    const elsewhere = (s) => (s.band ? Slots.regionOf(list, s) !== area : s.split || (s.t === 'obj' && s.slot !== 1) ? false : Slots.regionAt(list, middle(s, 'col'), middle(s, 'row')) !== area);
    const at = places(now);
    const shift = (v) => { const b = now.find((x) => v >= x.at && v < x.at + x.size); return b ? at.get(b.id) - b.at : 0; };
    const move = (s, d) => {
      if (!d) return s;
      if (s.p) { const { box, ...rest } = s; return { ...rest, p: s.p.map((v, i) => (i % 3 === (axis === 'row' ? 1 : 0) ? v + d : v)) }; }
      return axis === 'row' ? { ...s, y: s.y + d } : { ...s, x: s.x + d };
    };
    // Ink of one object moves by one amount.
    const groups = new Map();
    for (const s of list) if (s.o) groups.set(s.o, [...(groups.get(s.o) || []), s]);
    const byObject = new Map([...groups].map(([id, strokes]) => { const v = strokes.map((s) => middle(s, axis)); return [id, shift((Math.min(...v) + Math.max(...v)) / 2)]; }));
    const free = outside(list);
    const next = list.map((s) => {
      if (free(s) || elsewhere(s)) return s;
      if (s.band === axis) return { ...s, at: at.get(s.id) };
      if (s.t === 'obj' && s.slot !== 1) return s;
      if (s.o) return move(s, byObject.get(s.o));
      if (isLine(s)) {
        // A border between two rows stays a border: it goes to the top of whatever now sits in that position.
        const b = Ink.bounds(s), flat = (axis === 'row' ? b.y1 - b.y0 : b.x1 - b.x0) < 2, i = flat ? now.findIndex((x) => Math.abs(x.at - middle(s, axis)) < 2) : -1;
        return i > 0 ? move(s, at.get(order[i]) - now[i].at) : s;
      }
      return move(s, shift(middle(s, axis)));
    });
    commit(Slots.follow(items(), relay(next, new Map(off))));
  }
  const bandsOf = (axis) => items().filter((s) => s.band === axis).sort((a, b) => a.at - b.at);
  // The rows (or columns) in the same area as this one.
  const peers = (b) => bandsOf(b.band).filter((x) => Slots.regionOf(items(), x) === Slots.regionOf(items(), b));
  // The ids of the objects attached to every row and column.
  function members() {
    const list = items(), inked = new Set(list.map((s) => s.o));
    const out = new Map(list.filter((s) => s.band).map((b) => [b.id, []]));
    for (const obj of list) {
      if (obj.t !== 'obj' || !inked.has(obj.id)) continue;
      const { row, col } = Slots.attached(list, obj);
      out.get(row?.id)?.push(obj.id); out.get(col?.id)?.push(obj.id);
    }
    return out;
  }
  // How many objects sit in each row or column.
  function counts(axis) {
    const all = members();
    return new Map(bandsOf(axis).map((b) => [b.id, all.get(b.id)?.length || 0]));
  }
  const words = (b) => [b.name, b.cat, b.tags, b.colour].filter(Boolean).join(' ').toLowerCase();
  function sortBands(axis, how, only) { // only: one area, else all of them
    const text = (a, b) => a.localeCompare(b, undefined, { numeric: true }), n = how === 'most' || how === 'few' ? counts(axis) : null;
    const by_ = { az: (a, b) => text(a.name, b.name), za: (a, b) => text(b.name, a.name), cat: (a, b) => text(a.cat || '\uffff', b.cat || '\uffff') || text(a.name, b.name),
      label: (a, b) => text(a.tags || '\uffff', b.tags || '\uffff') || text(a.name, b.name), most: (a, b) => n.get(b.id) - n.get(a.id), few: (a, b) => n.get(a.id) - n.get(b.id) }[how];
    for (const area of only ? [only] : new Set(bandsOf(axis).map((b) => Slots.regionOf(items(), b)))) reorder(axis, bandsOf(axis).filter((b) => Slots.regionOf(items(), b) === area).sort(by_).map((b) => b.id));
  }
  function step(s, d) {
    const order = peers(s).map((b) => b.id), i = order.indexOf(s.id);
    if (!order[i + d]) return;
    [order[i], order[i + d]] = [order[i + d], order[i]];
    reorder(s.band, order);
  }
  const show = (list, test) => apply(new Map(list.map((s) => [s.id, { off: test(s) ? 0 : 1 }])));
  // Drag over the page to mark a row, a column or a zone; click to place a splitter.
  // changed(axis) while waiting, changed('', id) when done.
  function mark(axis, changed) {
    document.querySelector('.band-layer')?.remove();
    changed(axis);
    const layer = el('div', { className: 'band-layer' }), ghost = el('div'), cut = axis === 'hsplit' ? 'h' : axis === 'vsplit' ? 'v' : '';
    let from = null;
    const done = (id) => { layer.remove(); from = null; removeEventListener('keydown', esc, true); changed('', id); };
    const esc = (e) => { if (e.key === 'Escape' || !layer.isConnected) { e.stopPropagation(); done(); } };
    addEventListener('keydown', esc, true);
    layer.onpointerdown = (e) => { e.stopPropagation(); from = { x: e.clientX, y: e.clientY, w: Ink.toWorld(e) }; layer.setPointerCapture(e.pointerId); layer.append(ghost); };
    layer.onpointermove = (e) => {
      const r = layer.getBoundingClientRect();
      if (cut) { // the line follows the pointer
        layer.append(ghost);
        return Object.assign(ghost.style, cut === 'h' ? { left: 0, right: 0, top: `${e.clientY - r.top}px`, height: '2px' } : { top: 0, bottom: 0, left: `${e.clientX - r.left}px`, width: '2px' });
      }
      if (!from) return;
      const x = { left: `${Math.min(from.x, e.clientX) - r.left}px`, width: `${Math.abs(e.clientX - from.x)}px` };
      const y = { top: `${Math.min(from.y, e.clientY) - r.top}px`, height: `${Math.abs(e.clientY - from.y)}px` };
      Object.assign(ghost.style, axis === 'row' ? { left: 0, right: 0, ...y } : axis === 'col' ? { top: 0, bottom: 0, ...x } : { ...x, ...y });
    };
    layer.onpointerup = (e) => {
      if (!from) return;
      const p = from.w, q = Ink.toWorld(e);
      let made = null;
      if (cut) made = addSplit(cut, q);
      else if (axis === 'zone') {
        const w = Math.abs(q.x - p.x), h = Math.abs(q.y - p.y), count = items().filter((s) => s.slot === 1).length;
        if (w >= 60 && h >= 40) made = Slots.make(Model.uid, { name: `Zone ${count + 1}`, x: Math.round(Math.min(p.x, q.x)), y: Math.round(Math.min(p.y, q.y)), w: Math.round(w), h: Math.round(h) });
        if (made) Ink.swap([], [made]);
      } else {
        const key = axis === 'row' ? 'y' : 'x', g = gaps(items(), axis), a = unfold(Math.min(p[key], q[key]), g), b = unfold(Math.max(p[key], q[key]), g);
        const count = items().filter((s) => s.band === axis).length;
        const px = unfold(p.x, gaps(items(), 'col')), py = unfold(p.y, gaps(items(), 'row'));
        const start = Slots.startAt(items(), axis, px, py), first = Slots.firstAt(items(), axis, px, py);
        if (b - a >= 20) made = { id: Model.uid(), t: 'obj', band: axis, name: `${axis === 'row' ? 'Row' : 'Column'} ${count + 1}`, at: first, size: b - a, from: start, cat: '', tags: '', off: 0 };
        if (made) Ink.swap([], [made]);
      }
      if (made) Log.audit('Added to the layout');
      done(made?.id);
    };
    document.getElementById('stage').append(layer);
  }
  // A new splitter never cuts through a row, a column or writing: it lands just past them.
  function addSplit(dir, point) {
    const h = dir === 'h', axis = h ? 'row' : 'col', list = items();
    let at = unfold(h ? point.y : point.x, gaps(list, axis));
    const spans = [
      ...list.filter((s) => s.band === axis).map((s) => [s.at, s.at + s.size]),
      ...Model.visible(list).map(({ strokes }) => { const b = strokes.map((s) => Ink.bounds(s)); return [Math.min(...b.map((v) => (h ? v.y0 : v.x0))), Math.max(...b.map((v) => (h ? v.y1 : v.x1)))]; })
    ].sort((a, b) => a[0] - b[0]);
    for (const [a, b] of spans) if (a < at && b + Slots.BEFORE > at) at = b + Slots.BEFORE;
    at = Math.round(Math.max(at, Slots.ORIGIN[h ? 'y' : 'x'] + Slots.ROOM[h ? 'y' : 'x'] + 40)); // always past the built-in split
    const made = { id: Model.uid(), t: 'obj', split: dir, at, min: at };
    // Every row and column records where it starts, so it stays in its own area.
    const old = list.filter((s) => s.band && s.from == null);
    const fresh = old.map((s) => { const across = list.filter((o) => o.band && o.band !== s.band).map((o) => o.at); return { ...s, from: across.length ? Math.min(...across) : s.band === 'col' ? 150 : 40 }; });
    Ink.swap(old, [...fresh, made]);
    return made;
  }
  // Adds the next row or column of the area in view: no drawing, so it always lines up.
  function add(axis) {
    // Joins the grid that is already there, else starts at the built-in split.
    const last = items().filter((s) => s.band).pop(), row = axis === 'row';
    const px = !last ? Slots.ORIGIN.x + Slots.ROOM.x : last.band === 'col' ? last.at + last.size / 2 : last.from ?? Slots.ORIGIN.x + Slots.ROOM.x;
    const py = !last ? Slots.ORIGIN.y + Slots.ROOM.y : last.band === 'row' ? last.at + last.size / 2 : last.from ?? Slots.ORIGIN.y + Slots.ROOM.y;
    const made = { id: Model.uid(), t: 'obj', band: axis, name: `${row ? 'Row' : 'Column'} ${bandsOf(axis).length + 1}`,
      at: Slots.firstAt(items(), axis, px, py), size: row ? 160 : 260, from: Slots.startAt(items(), axis, px, py), cat: '', tags: '', off: 0 };
    Ink.swap([], [made]);
    Log.audit('Added to the layout');
  }
  // Lines every row and column up into one gapless grid at the guide. Attached objects travel with theirs.
  function tidy() {
    const list = items(), next = new Map(), areas = new Map();
    for (const b of list.filter((s) => s.band)) areas.set(Slots.regionOf(list, b), [...(areas.get(Slots.regionOf(list, b)) || []), b]);
    for (const [area, bands] of areas) {
      const [v, h] = area.split(':').map(Number);
      const x = (Slots.cuts(list, 'v')[v - 1]?.at ?? Slots.ORIGIN.x) + Slots.ROOM.x, y = (Slots.cuts(list, 'h')[h - 1]?.at ?? Slots.ORIGIN.y) + Slots.ROOM.y;
      for (const [axis, start, across] of [['col', x, y], ['row', y, x]]) {
        let at = start;
        for (const b of bands.filter((s) => s.band === axis).sort((a, c) => a.at - c.at)) { next.set(b.id, { ...b, at, from: across }); at += b.size; }
      }
    }
    commit(Slots.follow(list, list.map((s) => next.get(s.id) || s)));
  }
  return { add, tidy, relay, commit, apply, reorder, drag, peers, bandsOf, members, counts, words, sortBands, step, show, mark };
})();
