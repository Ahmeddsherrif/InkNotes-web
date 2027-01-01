// What can be done to objects: show, copy, move, align, stack, import and export.
import { Ink } from './ink.js';
import { Log } from './log.js';
import { Meta } from './meta.js';
import { ObjectNode } from './object-node.js';
import { GTD } from './gtd.js';
import { join } from './geometry.js';

// The box round a set of strokes.
const extent = (strokes) => join(strokes.map(Ink.bounds));

export function createActions({ host, objects, picked, listed, refresh }) {
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  const note = (what, n) => { const text = `${what}: ${n} object${n === 1 ? '' : 's'}`; Log.crumb(text); Log.audit(text, 'objects'); };
  const hide = (test) => { host.saveMany(objects().map((r) => r.obj).filter((o) => !!o.hide !== !!test(o)).map((o) => ({ ...o, hide: test(o) ? 1 : 0 }))); refresh(true); };
  const only = (obj) => hide((o) => o.id !== obj.id && !obj.links?.includes(o.id));
  // One object exports as one node; several as a list of nodes.
  function exportObjects(ids) {
    const list = objects().map((r) => r.obj).filter((o) => ids.includes(o.id));
    if (!list.length) return host.ask('This page has no objects to export.', null);
    const name = (list.length === 1 && list[0].name.replace(/[^\p{L}\p{N} _-]/gu, '').trim()) || (list.length === 1 ? 'object' : 'objects');
    host.deliver(new Blob([JSON.stringify(ObjectNode.file(list, host.page().items))], { type: 'application/json' }), `${name}.inkobject.json`);
  }
  async function importObjects(file) {
    const page = host.pageId();
    try {
      const data = JSON.parse(await file.text());
      if (!host.page() || host.pageId() !== page) return;
      host.add(ObjectNode.unpack(data, host.page().items, host.uid, true));
      refresh(true);
    } catch (err) { Log.fail('Object import failed', err, 'objects'); host.ask(`Could not import: ${err.message}`, null); }
  }
  const picker = el('input', { type: 'file', accept: '.json,application/json', hidden: true });
  picker.onchange = () => { if (picker.files[0]) importObjects(picker.files[0]); picker.value = ''; };
  // All copies are made in one step: one undo, one redraw.
  function duplicate(ids) { note('Duplicate', ids.length); host.copy(ids); refresh(true); }
  const ungroup = (ids) => { note('Ungroup, ink kept', ids.length); host.dropMany(ids); refresh(true); }; // the ink stays
  const destroy = (ids) => { note('Delete with ink', ids.length); host.destroy(ids); refresh(true); }; // the ink goes too
  function bulkItems(ids, x, y) {
    const found = () => objects().filter((r) => ids.includes(r.obj.id));
    const each = (changes) => () => { host.saveMany(found().map(({ obj }) => ({ ...obj, ...changes(obj) }))); refresh(true); };
    const labels = () => {
      let shared = found().map((r) => Meta.split(r.obj.tags)).reduce((all, mine) => all.filter((l) => mine.includes(l)));
      Meta.pick({ title: `Labels for ${ids.length} objects`, selected: shared, onChange: (next) => {
        const gone = shared.filter((l) => !next.includes(l));
        each((o) => ({ tags: Meta.join([...new Set([...Meta.split(o.tags).filter((l) => !gone.includes(l)), ...next])]) }))();
        shared = [...next];
      } });
    };
    return [['Clarify (GTD)…', () => GTD.clarifyIds(ids)], ['Move to…', () => host.move(ids, x, y)], ['Duplicate', () => { duplicate(ids); host.clearPicked(); }],
      ['Copy names', () => navigator.clipboard.writeText(found().map((r) => r.obj.name || 'Unnamed object').join('\n'))],
      ['Labels…', labels], ['Pin objects', each(() => ({ pin: 1 }))], ['Unpin objects', each(() => ({ pin: 0 }))],
      ['Show only these', () => hide((o) => !ids.includes(o.id))], ['Export objects', () => exportObjects(ids)]];
  }
  // Align and Stack only ever touch the selection, never the rest of the page. An object counts when it is
  // picked in the list or any of its ink is selected on the page. Hidden ones stay put.
  function boxed() {
    const ids = picked(), ink = new Set(Ink.selectedItems);
    const list = objects().filter((r) => !r.obj.hide && r.strokes.length && (ids.has(r.obj.id) || r.strokes.some((s) => ink.has(s))))
      .map((r) => ({ ...r, b: extent(r.strokes) }));
    if (list.length > 1) return list;
    host.ask('Select at least two objects first.', null);
    return null;
  }
  // at: 0 = left or top, 0.5 = centre, 1 = right or bottom.
  function align(axis, at) {
    const list = boxed();
    if (!list) return;
    const all = extent(list.flatMap((r) => r.strokes)), point = (b) => b[`${axis}0`] + (b[`${axis}1`] - b[`${axis}0`]) * at;
    const chosen = list.map((r) => r.obj.id);
    note(`Align ${(axis === 'x' ? ['left', 'centre', 'right'] : ['top', 'middle', 'bottom'])[at * 2]}`, list.length);
    Ink.moveStrokes(list.map((r) => { const d = point(all) - point(r.b); return { strokes: r.strokes, dx: axis === 'x' ? d : 0, dy: axis === 'y' ? d : 0 }; }).filter((m) => m.dx || m.dy));
    Ink.focusObject(chosen, false); // moving drops the selection
    refresh(true);
  }
  // The space left between stacked objects, in page units. Remembered on this device.
  const GAP = 'inknotes.stackGap';
  let gap = 24;
  try { const v = localStorage.getItem(GAP); if (v !== null && Number(v) >= 0) gap = Number(v); } catch { /* private mode */ }
  // 'y' stacks down the page; 'x' makes a row from left to right, with the tops level.
  function stack(axis) {
    const list = boxed();
    if (!list) return;
    // Stack in the order the objects are on the page, whatever order the list is sorted in.
    list.sort((a, b) => a.b[`${axis}0`] - b.b[`${axis}0`]);
    const all = extent(list.flatMap((r) => r.strokes)), chosen = list.map((r) => r.obj.id);
    note(axis === 'x' ? 'Stack in a row' : 'Stack down the page', list.length);
    let at = all[`${axis}0`];
    Ink.moveStrokes(list.map((r) => {
      const d = at - r.b[`${axis}0`];
      at += r.b[`${axis}1`] - r.b[`${axis}0`] + gap;
      return { strokes: r.strokes, dx: axis === 'x' ? d : 0, dy: axis === 'x' ? all.y0 - r.b.y0 : d };
    }).filter((m) => m.dx || m.dy));
    Ink.focusObject(chosen, false); // moving drops the selection
    refresh(true);
  }
  return { hide, only, exportObjects, picker, duplicate, ungroup, destroy, bulkItems, align, stack, get gap() { return gap; },
    setGap: (v) => { if (v !== '' && Number(v) >= 0) gap = Math.min(1000, Number(v)); try { localStorage.setItem(GAP, gap); } catch { /* private mode */ } return gap; } };
}
