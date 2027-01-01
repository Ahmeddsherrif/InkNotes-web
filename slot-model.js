// Placeholders ("slots") and how objects fill them. Pure data: no DOM.
// A slot is a record on the page or template: { t: 'obj', slot: 1, name, x, y, w, h, flow, rtl, want }.
// An object remembers its slot by name (obj.place), so any template with that name picks it up again.
import { Model } from './model.js';

export const Slots = (() => {
  const key = (name) => String(name || '').trim().toLowerCase();
  const list = (items) => items.filter((s) => s.slot === 1 && !s.hb);
  const make = (uid, props) => ({ id: uid(), t: 'obj', slot: 1, name: 'Placeholder', x: 40, y: 120, w: 260, h: 140, flow: 'down', rtl: 0, want: {}, ...props });
  const HEAD = 24, PAD = 8;

  // Rows and columns keep uncollapsed coordinates; hidden stretches are folded away on screen.
  const gaps = (items, axis) => items.filter((s) => s.band === axis && s.off).map((s) => [s.at, s.at + s.size]).sort((a, b) => a[0] - b[0])
    .reduce((out, [a, b]) => { const last = out[out.length - 1]; if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]); return out; }, []);
  const fold = (v, g) => g.reduce((n, [a, b]) => n - Math.max(0, Math.min(v, b) - a), v); // uncollapsed -> on screen
  const unfold = (v, g) => g.reduce((n, [a, b]) => (n > a ? n + b - a : n), v); // on screen -> uncollapsed

  // Splitters cut the page into areas: { t: 'obj', split: 'h'|'v', at, min }. 'h' is a horizontal line, 'v' a vertical one.
  // Rows and columns belong to the area they start in, and each area lays out on its own.
  const BEFORE = 16, AFTER = 60; // room kept on each side of a splitter
  // The page's own split is built in: never drawn, never removed. A line placed on top of it counts as that same split.
  const FLOOR = { h: 110, v: 128 };
  const cuts = (items, dir) => items.filter((s) => s.split === dir && s.at > FLOOR[dir]).sort((a, b) => a.at - b.at);
  const regionAt = (items, x, y) => `${cuts(items, 'v').filter((c) => c.at <= x).length}:${cuts(items, 'h').filter((c) => c.at <= y).length}`;
  const regionOf = (items, b) => (b.band === 'col' ? regionAt(items, b.at + b.size / 2, b.from ?? 0) : regionAt(items, b.from ?? 0, b.at + b.size / 2));
  // The first splitter after `v`.
  const nextCut = (items, dir, v) => cuts(items, dir).find((c) => c.at > v);
  // Every page has an invisible split that is always there. Rows and columns start from it, leaving room for their headers.
  const ORIGIN = { x: 40, y: 90 }, ROOM = { x: 176, y: 46 };
  // The guide of an area on one axis: its splitter, else the page's own.
  const lineAt = (items, axis, v) => cuts(items, axis === 'x' ? 'v' : 'h').filter((c) => c.at <= v).pop()?.at ?? ORIGIN[axis];
  // Where the next row (y) or column (x) of an area goes: after the last one, else at the guide.
  function firstAt(items, axis, x, y) {
    const region = regionAt(items, x, y), mine = items.filter((s) => s.band && regionOf(items, s) === region);
    const same = mine.filter((s) => s.band === axis), across = mine.filter((s) => s.band !== axis && s.from != null);
    if (same.length) return Math.max(...same.map((s) => s.at + s.size));
    if (across.length) return Math.min(...across.map((s) => s.from));
    return axis === 'row' ? lineAt(items, 'y', y) + ROOM.y : lineAt(items, 'x', x) + ROOM.x;
  }
  // Where new rows and columns begin in the area around a point.
  function startAt(items, axis, x, y) {
    const region = regionAt(items, x, y), mine = items.filter((s) => s.band && regionOf(items, s) === region);
    const same = mine.find((s) => s.band === axis && s.from != null), other = mine.filter((s) => s.band !== axis);
    if (same) return same.from;
    if (other.length) return Math.min(...other.map((s) => s.at));
    return axis === 'col' ? lineAt(items, 'y', y) + ROOM.y : lineAt(items, 'x', x) + ROOM.x;
  }

  // Where each shown row and column is on screen. It runs across the other axis, up to a splitter, or a default length.
  function bandRects(items) {
    const gx = gaps(items, 'col'), gy = gaps(items, 'row');
    const bands = items.filter((s) => s.band).map((band) => ({ band, region: regionOf(items, band) }));
    return ['row', 'col'].flatMap((axis) => bands.filter((b) => b.band.band === axis && !b.band.off).sort((a, b) => a.band.at - b.band.at).map(({ band, region }) => {
      const row = axis === 'row', across = bands.filter((b) => b.region === region && b.band.band !== axis).map((b) => b.band).sort((a, b) => a.at - b.at);
      const start = across.length ? across[0].at : band.from ?? (row ? 40 : 150);
      const cut = nextCut(items, row ? 'v' : 'h', start);
      const end = across.length ? Math.max(...across.map((a) => a.at + a.size)) : cut ? Math.max(start + 40, cut.at - BEFORE) : start + (band.len ?? (row ? 720 : 480));
      const main = row ? gy : gx, g = row ? gx : gy, a = fold(band.at, main), size = fold(band.at + band.size, main) - a, c = fold(start, g), len = fold(end, g) - c;
      return row ? { band, region, x: c, y: a, w: len, h: size } : { band, region, x: a, y: c, w: size, h: len };
    }));
  }
  const rule = (b) => ({ cat: b.cat || '', tags: b.tags || '' });
  // The places rows and columns make: each crossing, or the whole row or column when there is only one direction.
  function cells(items) {
    const all = bandRects(items), rows = all.filter((r) => r.band.band === 'row'), cols = all.filter((r) => r.band.band === 'col');
    const place = (id, name, box, want, flow, rtl, atRow, atCol) => ({ id, t: 'obj', slot: 1, virtual: 1, atRow, atCol, name, x: box.x, y: box.y, w: box.w, h: box.h, want, flow, rtl });
    const names = (r, c) => {
      const a = rule(r.band), b = rule(c.band), clash = a.cat && b.cat && a.cat !== b.cat;
      const want = clash ? {} : { cat: a.cat || b.cat, tags: [a.tags, b.tags].filter(Boolean).join('; ') };
      return place(`v:${r.band.id}:${c.band.id}`, `${c.band.name} ${r.band.name}`, { x: c.x, w: c.w, y: r.y, h: r.h }, want, 'down', c.band.rtl || r.band.rtl || 0, r.band.id, c.band.id);
    };
    return [...new Set(all.map((r) => r.region))].flatMap((region) => {
      const r = rows.filter((x) => x.region === region), c = cols.filter((x) => x.region === region);
      if (r.length && c.length) return r.flatMap((a) => c.map((b) => names(a, b)));
      return [...r, ...c].map((x) => place(`v:${x.band.id}`, x.band.name, x, rule(x.band), x.band.band === 'row' ? 'right' : 'down', x.band.rtl || 0, x.band.band === 'row' ? x.band.id : '', x.band.band === 'col' ? x.band.id : ''));
    });
  }
  // Every place an object can go: drawn zones, then rows and columns. An old grid zone gives way to its crossing.
  function every(items) {
    const made = cells(items), near = (a, b) => ['x', 'y', 'w', 'h'].every((k) => Math.abs(a[k] - b[k]) < 3);
    return [...list(items).filter((z) => !made.some((c) => key(c.name) === key(z.name) && near(c, z))), ...made];
  }
  const distance = (s, b) => (b ? Math.hypot(Math.max(s.x - b.x, 0, b.x - s.x - s.w), Math.max(s.y - b.y, 0, b.y - s.y - s.h)) : 0);

  const centre = (b) => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });
  const union = (boxes) => ({ x0: Math.min(...boxes.map((b) => b.x0)), y0: Math.min(...boxes.map((b) => b.y0)), x1: Math.max(...boxes.map((b) => b.x1)), y1: Math.max(...boxes.map((b) => b.y1)) });
  // The smallest slot under a point.
  const at = (slots, p) => slots.filter((s) => p.x >= s.x && p.x <= s.x + s.w && p.y >= s.y && p.y <= s.y + s.h).sort((a, b) => a.w * a.h - b.w * b.h)[0];
  const tagsOf = (v) => String(v || '').split(/[;,]/).map((t) => t.trim()).filter(Boolean);
  function matches(obj, { cat, tags, colour } = {}) {
    if (!cat && !tags && !colour) return false;
    return (!cat || key(obj.cat) === key(cat)) && (!colour || obj.label === colour) && tagsOf(tags).every((t) => tagsOf(obj.tags).map(key).includes(key(t)));
  }
  // Category and labels can be set on the object or on a sheet row linked to it. Rows come first.
  const sources = (obj, items) => [...items.filter((s) => s.row && s.links?.includes(obj.id)), obj];
  const marksOf = (obj, src) => ({ ...obj, cat: src.cat || '', tags: src.tags || '' });
  const weight = ({ cat, tags, colour } = {}) => (cat ? 1 : 0) + (colour ? 1 : 0) + tagsOf(tags).length;
  // The slot whose rule fits best: the one asking for the most.
  const ruled = (slots, marked, near) => slots.filter((s) => matches(marked, s.want)).sort((a, b) => weight(b.want) - weight(a.want) || distance(a, near) - distance(b, near))[0];
  // Where the template design says every object goes: its rule, else the slot it remembers.
  function home(items, boundsOf) {
    const slots = every(items), out = new Map(), bounds = boundsOf;
    for (const { obj, strokes } of Model.visible(items)) {
      const near = bounds && centre(union(strokes.map(bounds)));
      const slot = sources(obj, items).map((src) => ruled(slots, marksOf(obj, src), near)).find(Boolean) || slots.find((s) => key(s.name) === key(obj.place));
      if (slot) out.set(obj.id, slot);
    }
    return out;
  }
  // What an object takes on by being in a slot.
  function adopt(obj, slot) {
    const { cat, tags, colour } = slot.want || {}, all = [...new Set([...tagsOf(obj.tags), ...tagsOf(tags)])].join('; ');
    return { ...obj, place: slot.name, atRow: slot.atRow || '', atCol: slot.atCol || '', ...(cat && { cat }), ...(colour && { label: colour }), ...(tagsOf(tags).length && { tags: all }) };
  }

  // The one row and the one column an object is attached to. Sitting on top of them does not attach it.
  function attached(items, obj) {
    let { atRow, atCol } = obj;
    if (atRow === undefined && atCol === undefined && obj.place) { // placed before rows and columns were recorded
      const cell = cells(items.map((s) => (s.band && s.off ? { ...s, off: 0 } : s))).find((c) => key(c.name) === key(obj.place));
      ({ atRow, atCol } = cell || {});
    }
    const find = (id) => (id ? items.find((s) => s.id === id && s.band && !s.gone) : undefined);
    return { row: find(atRow), col: find(atCol) };
  }
  // After rows or columns changed places: ink travels only with the row and column its object is attached to.
  // All other writing and text stays exactly where it was.
  function follow(before, after) {
    const old = new Map(before.map((s) => [s.id, s])), now = new Map(after.map((s) => [s.id, s]));
    const seen = (list, b) => fold(b.at, gaps(list, b.band));
    const travel = (b) => (b && now.has(b.id) ? seen(after, now.get(b.id)) - seen(before, b) : 0);
    const ties = new Map(before.filter((s) => s.t === 'obj' && !s.slot && !s.band && !s.split && !s.row && !s.sheet).map((o) => {
      const { row, col } = attached(before, o);
      return [o.id, { x: travel(col), y: travel(row), atRow: row?.id || '', atCol: col?.id || '' }];
    }));
    const points = (p, x, y) => p.map((v, i) => (i % 3 === 0 ? v + x : i % 3 === 1 ? v + y : v));
    return after.map((s) => {
      const was = old.get(s.id), tie = ties.get(s.id);
      if (tie) return tie.x || tie.y ? { ...s, atRow: tie.atRow, atCol: tie.atCol } : s;
      if (!was || s.t === 'obj' || s.line || was.hb) return s;
      const { x = 0, y = 0 } = ties.get(was.o) || {};
      if (!x && !y) return was;
      if (!was.p) return { ...was, x: was.x + x, y: was.y + y };
      const { box, p0, ...rest } = was;
      return { ...rest, p: points(was.p, x, y), ...(p0 && { p0: points(p0, x, y) }) };
    });
  }

  // Loose handwriting inside slots becomes objects: strokes that sit close together are one object.
  function collect(items, bounds, uid) {
    const slots = every(items), groups = [];
    for (const s of Model.loose(items)) {
      // Table lines and headings are part of the layout, not writing.
      if (s.line || (s.p && s.p.length === 6)) continue;
      const b = bounds(s), slot = at(slots, centre(b));
      if (!slot || b.x1 - b.x0 > slot.w + 20 || b.y1 - b.y0 > slot.h + 20) continue;
      let group = { slot, strokes: [s], box: b };
      for (let i = groups.length - 1; i >= 0; i--) {
        const g = groups[i], o = g.box, n = group.box;
        if (g.slot !== slot || n.x0 > o.x1 + 30 || n.x1 < o.x0 - 30 || n.y0 > o.y1 + 8 || n.y1 < o.y0 - 8) continue;
        group = { slot, strokes: [...g.strokes, ...group.strokes], box: union([o, n]) };
        groups.splice(i, 1);
        i = groups.length; // the box grew: look again
      }
      groups.push(group);
    }
    let n = Model.nextNumber(items);
    const del = [], add = [];
    for (const g of groups.sort((a, b) => a.box.y0 - b.box.y0)) {
      const obj = adopt(Model.create({ id: uid(), name: Model.autoName(n++) }), g.slot);
      del.push(...g.strokes);
      add.push(obj, ...g.strokes.map((s) => ({ ...s, o: obj.id })));
    }
    return { del, add };
  }

  // A copy of one stroke or text, scaled by k around (ox, oy) and then moved to (nx, ny).
  function moved({ box, ...s }, k, ox, oy, nx, ny) { // box: cached bounds, stale once moved
    const fx = (x) => Math.round((nx + (x - ox) * k) * 10) / 10, fy = (y) => Math.round((ny + (y - oy) * k) * 10) / 10;
    if (s.t === 'text') return { ...s, x: fx(s.x), y: fy(s.y), size: Math.round(s.size * k * 10) / 10 };
    return { ...s, w: Math.round(s.w * k * 10) / 10, p: s.p.map((v, i) => (i % 3 === 0 ? fx(v) : i % 3 === 1 ? fy(v) : v)) };
  }

  // Where each object belongs, first match wins:
  // `forced` (an explicit choice), the slot it sits in now, the slot it remembers, then the slot's rule.
  function assign(items, bounds, forced = new Map()) {
    const slots = every(items), out = new Map();
    for (const { obj, strokes } of Model.visible(items)) {
      const box = union(strokes.map(bounds)), chosen = forced.get(obj.id);
      const slot = (chosen && slots.find((s) => s.id === chosen.id)) || at(slots, centre(box)) || slots.find((s) => key(s.name) === key(obj.place)) || ruled(slots, obj, centre(box));
      if (slot) out.set(obj.id, slot.id);
    }
    return out;
  }
  // Where a slot's members ({ box }) go, in the order given, and the height that takes.
  function stack(slot, group) {
    let x = 0, y = HEAD + PAD, line = 0;
    const spots = group.map(({ box }) => {
      const k = Math.min(1, (slot.w - 2 * PAD) / (box.x1 - box.x0 || 1)), w = (box.x1 - box.x0) * k, h = (box.y1 - box.y0) * k;
      if (slot.flow !== 'right') x = 0;
      else if (x && x + w > slot.w - 2 * PAD) { x = 0; y += line + PAD; line = 0; }
      const nx = slot.rtl ? slot.x + slot.w - PAD - x - w : slot.x + PAD + x, ny = slot.y + y;
      if (slot.flow === 'right') { x += w + 2 * PAD; line = Math.max(line, h); } else y += h + PAD;
      return { k, nx, ny };
    });
    return { spots, height: slot.flow === 'right' && line ? y + line + PAD : y };
  }
  // Puts every object that belongs to a slot inside it.
  function arrange(items, bounds, forced = new Map(), only = null) {
    const slots = every(items), del = [], add = [], members = new Map(slots.map((s) => [s, []]));
    const chosen = assign(items, bounds, forced);
    for (const { obj, strokes } of Model.visible(items)) {
      const box = union(strokes.map(bounds)), slot = slots.find((s) => s.id === chosen.get(obj.id));
      if (slot && (!only || slot.id === only.id)) members.get(slot).push({ obj, strokes, box, here: at(slots, centre(box)) === slot });
    }
    for (const [slot, group] of members) {
      group.sort((a, b) => b.here - a.here || (a.here ? a.box.y0 - b.box.y0 || (slot.rtl ? b.box.x0 - a.box.x0 : a.box.x0 - b.box.x0) : a.obj.created - b.obj.created));
      const { spots } = stack(slot, group);
      group.forEach(({ obj, strokes, box }, i) => {
        const { k, nx, ny } = spots[i];
        if (k < 1 || Math.abs(nx - box.x0) > 0.5 || Math.abs(ny - box.y0) > 0.5) {
          del.push(...strokes);
          add.push(...strokes.map((s) => moved(s, k, box.x0, box.y0, nx, ny)));
        }
        const next = adopt(obj, slot);
        if (['place', 'atRow', 'atCol', 'cat', 'label', 'tags'].some((f) => (next[f] || '') !== (obj[f] || ''))) { del.push(obj); add.push(next); }
      });
    }
    return { del, add };
  }

  // Applies { del, add } to a list, keeping records that were replaced in their place.
  function patch(items, { del, add }) {
    const gone = new Set(del), fresh = new Map(add.map((s) => [s.id, s]));
    const out = items.flatMap((s) => { if (!gone.has(s)) return [s]; const now = fresh.get(s.id); fresh.delete(s.id); return now ? [now] : []; });
    return [...out, ...fresh.values()];
  }

  // Slots in rows and columns, with their headings as text. Names are "column row".
  function grid(uid, { cols, rows, x = 40, y = 170, w = 190, h = 120, label = 90, rtl = 0, extra = {}, want = () => ({}) }) {
    const out = [], width = cols.length * w + (rows.length > 1 || rows[0] ? label : 0), side = width - cols.length * w;
    const text = (s, tx, ty, size, c) => s && out.push({ id: uid(), t: 'text', x: tx, y: ty, size, c, s });
    cols.forEach((col, i) => {
      const cx = rtl ? x + width - side - (i + 1) * w : x + side + i * w;
      text(col, cx + 10, y - 30, 16, '#e8711a');
      rows.forEach((row, j) => out.push(make(uid, { name: `${col} ${row}`.trim(), x: cx, y: y + j * h, w, h, rtl, want: want(i, j), ...extra })));
    });
    if (side) rows.forEach((row, j) => text(row, rtl ? x + width - side + 14 : x + 10, y + j * h + h / 2 - 12, 20, '#4f8cff'));
    return out;
  }
  return { BEFORE, AFTER, cuts, regionAt, regionOf, nextCut, startAt, firstAt, ORIGIN, ROOM, every, cells, bandRects, gaps, fold, unfold, list, make, at, matches, collect, assign, stack, arrange, patch, grid, key, sources, marksOf, ruled, home, attached, follow };
})();
