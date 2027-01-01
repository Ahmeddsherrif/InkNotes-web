// Changes to which ink belongs to which object. planLoop() decides, commit() applies as one undo step.
import { Ink } from './ink.js';
import { ObjectNode } from './object-node.js';
import { Model } from './model.js';
import { captured, withSpecks } from './lasso.js';
import { splitApart } from './grouping.js';

// The visible objects on a page, each with its ink.
export const inked = (page) => Model.visible(page.items);
// Ink no object claims (an object that was removed leaves its ink free again).
export const loose = (page) => Model.loose(page.items);
const blank = (page, i = 0) => Model.create({ name: Model.autoName(Model.nextNumber(page.items) + i), created: Date.now() + i });

// One sheet row for every object that has none, so each has somewhere to keep its metadata.
export function rowsFor(items, objects) {
  const out = [], linked = new Set(items.filter((s) => s.row).flatMap((s) => s.links || []));
  const sheet = items.find((s) => s.sheet), cols = ObjectNode.columns(sheet);
  const nameCol = cols.find((c) => c.name.toLowerCase() === 'name' && !ObjectNode.SINGLE[c.type]);
  let n = Math.max(0, ...items.filter((s) => s.row).map((s) => s.n || 0));
  for (const obj of objects) {
    if (linked.has(obj.id)) continue;
    out.push({ id: Model.uid(), t: 'obj', row: 1, n: ++n, f: nameCol && obj.name ? { [nameCol.name]: obj.name } : {}, links: [obj.id] });
  }
  if (out.length && !sheet) out.unshift({ id: Model.uid(), t: 'obj', sheet: 1, cols });
  return out;
}

// set: [stroke, old owner, new owner]. add and gone: object records made and removed.
export function commit(page, { set, add = [], gone = [] }) {
  if (!set.length && !add.length && !gone.length) return;
  Ink.regroup(set, add.length ? [...add, ...rowsFor(page.items, add)] : [], [...gone, ...Model.spareRows(page.items, gone.map((o) => o.id))]);
}

// Everything the loop captures among the visible ink.
export function hitsIn(page, loop) {
  const groups = inked(page);
  return withSpecks(captured([...loose(page), ...groups.flatMap((g) => g.strokes)], loop, Ink.bounds), groups, Ink.bounds);
}

// The rule: what you circle becomes one object, and what you leave out stays as it was.
//   one whole object            -> pick it
//   part of one object          -> split that part off
//   several, or with loose ink  -> merge (a whole one keeps its name; a picked one first)
//   loose ink only              -> new object
export function planLoop(page, hits, picked = new Set()) {
  const taken = new Set(hits), groups = inked(page), owned = new Set(groups.flatMap((g) => g.strokes));
  const touched = groups.filter((g) => g.strokes.some((s) => taken.has(s)));
  const whole = touched.filter((g) => g.strokes.every((s) => taken.has(s)));
  const free = hits.filter((s) => !owned.has(s));
  if (!hits.length) return { kind: 'none', label: '', ids: [], set: [], add: [], gone: [] };
  if (whole.length === 1 && touched.length === 1 && !free.length) return { kind: 'pick', label: 'Pick', ids: [whole[0].obj.id], set: [], add: [], gone: [] };
  const keep = [...whole].sort((a, b) => picked.has(b.obj.id) - picked.has(a.obj.id) || b.strokes.length - a.strokes.length)[0]?.obj;
  const target = keep || blank(page);
  const splitting = touched.length === 1 && !whole.length && !free.length;
  const merging = touched.length > 1 || (touched.length && free.length);
  return {
    kind: splitting ? 'split' : merging ? 'merge' : 'make',
    label: splitting ? 'Split off' : merging ? 'Merge' : 'New object',
    ids: [target.id],
    set: hits.filter((s) => s.o !== target.id).map((s) => [s, s.o, target.id]),
    add: keep ? [] : [target],
    gone: whole.filter((g) => g.obj !== keep).map((g) => g.obj)
  };
}

// The Merge, Split and Ungroup commands, for [{ obj, strokes }].
export const commands = {
  merge(page, [first, ...rest]) {
    if (!rest.length) return null;
    commit(page, { set: rest.flatMap((g) => g.strokes.map((s) => [s, s.o, first.obj.id])), gone: rest.map((g) => g.obj) });
    return { label: 'Merged objects', ids: [first.obj.id] };
  },
  split(page, groups) {
    const set = [], add = [];
    for (const g of groups) for (const part of splitApart(g.strokes).slice(1)) {
      const obj = blank(page, add.length);
      add.push(obj); set.push(...part.strokes.map((s) => [s, s.o, obj.id]));
    }
    if (!add.length) return null;
    commit(page, { set, add });
    return { label: 'Split objects', ids: [...groups.map((g) => g.obj.id), ...add.map((o) => o.id)] };
  },
  delete(page, groups) {
    if (!groups.length) return null;
    Ink.deleteObjects(groups.map((g) => g.obj.id));
    return { label: 'Deleted objects', ids: [] };
  },
  ungroup(page, groups) {
    if (!groups.length) return null;
    commit(page, { set: groups.flatMap((g) => g.strokes.map((s) => [s, s.o, undefined])), gone: groups.map((g) => g.obj) });
    return { label: 'Ungrouped objects', ids: [] };
  }
};
