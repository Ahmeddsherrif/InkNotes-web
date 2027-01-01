// The open page's objects in the sidebar. It listens for changes and redraws; it never checks on a timer.
import { View } from './view.js';
import { Ink } from './ink.js';
import { Meta } from './meta.js';
import { InlineRename } from './rename.js';
import { GTD } from './gtd.js';
import { Ctx } from './ctx.js';
import { Icons } from './icons.js';
import { ListBar } from './listbar.js';
import { Model } from './model.js';
import { Bus } from './events.js';
import { COLOURS, valuesOf, thumb, picture, shape, createRows } from './object-list.js';
import { createActions } from './object-actions.js';
import { createRibbon } from './object-ribbon.js';

export const ObjectPanel = (() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  const PREF = 'inknotes.objectPanel';
  const phone = () => innerWidth <= 600;
  let listed = [];
  let host = null, open = false, bar = null, active = '', pageId = null, seen = '', faded = false, marked = '', stale = false;
  let actions = null, panel = null, rows = null;

  const objects = () => Model.withInk(host.page()?.items || [], () => true);
  const picked = () => new Set(host.picked());
  const change = (obj, changes) => { const now = objects().find((r) => r.obj.id === obj.id)?.obj; if (now) host.save({ ...now, ...changes }); };
  async function rename(obj) {
    const name = await InlineRename($('objList').querySelector(`[data-id="${CSS.escape(obj.id)}"] .obj-text > span`), obj.name || '');
    if (name !== null) change(obj, { name });
  }
  // One category, or labels added and removed, for many objects at once.
  function assign(kind, ids) {
    const found = () => objects().filter((r) => ids.includes(r.obj.id)).map((r) => r.obj);
    const read = (o) => (kind === 'label' ? Meta.split(o.tags) : o.cat ? [o.cat] : []);
    let shared = found().map(read).reduce((all, mine) => all.filter((n) => mine.includes(n)), found().map(read)[0] || []);
    Meta.pick({ kind, title: `${kind === 'label' ? 'Labels' : 'Category'} for ${ids.length} object${ids.length === 1 ? '' : 's'}`, selected: shared, onChange: (next) => {
      const gone = shared.filter((n) => !next.includes(n));
      host.saveMany(found().map((o) => ({ ...o, ...(kind === 'label' ? { tags: Meta.join([...read(o).filter((n) => !gone.includes(n)), ...next]) } : { cat: next[0] || '' }) })));
      shared = next;
    } });
  }
  const pickCategory = (obj) => Meta.pick({ kind: 'category', title: `Category for ${obj.name || 'object'}`, selected: valuesOf(obj).category, onChange: ([v]) => change(obj, { cat: v || '' }) });
  const pickLabels = (obj) => Meta.pick({ title: `Labels for ${obj.name || 'object'}`, selected: Meta.split(obj.tags), onChange: (v) => change(obj, { tags: Meta.join(v) }) });
  function show(obj, move) {
    active = obj.id; host.tool('select'); host.show(obj.id, move);
    if (obj.hide) for (const node of $('objList').querySelectorAll('.obj')) node.classList.toggle('sel', node.dataset.id === obj.id);
    if (phone()) View.hideSidebar();
    refresh(true);
  }
  // Moving a picked object takes the other picked ones with it.
  const moving = (obj) => (picked().has(obj.id) ? [...picked()] : [obj.id]);
  function menu(id, x, y) {
    const obj = objects().find((r) => r.obj.id === id)?.obj;
    if (!obj) return;
    Ctx.show(x, y, [[obj.name || 'Object'], ['Clarify (GTD)…', () => GTD.clarifyIds([obj.id])], ['Show on page', () => show(obj, true)], ['Select', () => host.select(obj.id)], ['Show only this', () => actions.only(obj)], [obj.hide ? 'Show' : 'Hide', () => change(obj, { hide: obj.hide ? 0 : 1 })], ['Show all', () => actions.hide(() => false)], ['Rename', () => rename(obj)], ['Move to…', () => host.move(moving(obj), x, y)], ['Export object', () => actions.exportObjects([obj.id])], ['Category…', () => pickCategory(obj)], ['Labels…', () => pickLabels(obj)],
      ['Colour'], { colors: Object.values(COLOURS), current: COLOURS[obj.label], pick: (hex) => change(obj, { label: Object.keys(COLOURS).find((n) => COLOURS[n] === hex) }) },
      obj.label ? ['No colour', () => change(obj, { label: '' })] : null,
      ['Remove'], ['Ungroup (keep ink)', () => actions.ungroup(moving(obj))], ['Delete object and ink', () => actions.destroy(moving(obj)), { danger: true }]]);
  }
  // The page's selection is the one the list highlights, whichever side it was made on.
  function sync() {
    if (!host) return;
    const ids = new Set(Ink.selectedObjects), key = [...ids].sort().join();
    if (key === marked) return;
    marked = key;
    active = ids.has(active) ? active : [...ids][0] || '';
    let first = null;
    for (const node of $('objList').querySelectorAll('.obj')) {
      const on = ids.has(node.dataset.id);
      node.classList.toggle('sel', on);
      if (on) first ||= node;
    }
    if (open) first?.scrollIntoView({ block: 'nearest' });
  }
  // Fades what does not match on the page, and never undoes a filter set by the objects table.
  function fade(ids) { if (ids) { host.filter(ids); faded = true; } else if (faded) { host.filter(null); faded = false; } }
  function draw(force) {
    stale = false;
    if (host.pageId() !== pageId) { pageId = host.pageId(); active = ''; bar.reset(); rows.clear(); force = true; }
    if (!open) { listed = []; host.listed([]); return fade(null); }
    const all = objects(), now = JSON.stringify(all.map((r) => [r.obj, shape(r.strokes)]));
    if (!force && now === seen) return;
    seen = now;
    const { found: list, groups } = bar.apply(all), filtering = bar.filtering();
    listed = [...new Set(groups.flatMap(([, items]) => items))];
    $('objCount').textContent = filtering ? `${list.length} of ${all.length}` : String(all.length);
    panel.tally();
    const selected = new Set(Ink.selectedObjects), chosen = picked();
    const nodes = groups.flatMap(([title, items]) => [...(title ? [el('h6', { className: 'list-group', textContent: title })] : []), ...items.map((r) => rows.row(r, selected, chosen))]);
    $('objList').replaceChildren(...(list.length ? nodes : [el('p', { textContent: all.length ? 'No object matches these filters.' : 'No objects on this page yet. Open the Objects tab to detect them.' })]));
    host.listed(listed.map((r) => r.obj.id));
    fade(filtering ? new Set(list.map((r) => r.obj.id)) : null);
  }
  // A change redraws on the next frame. During a gesture it waits for the gesture to end.
  let later = () => {};
  function refresh(force) {
    if (!host) return;
    if (force) return draw(true);
    if (Ink.busy) stale = true; else later();
  }
  function setOpen(value, keep) {
    open = value; $('objs').classList.toggle('shut', !open); $('objs').inert = !open; $('objToggle').classList.toggle('on', open);
    if (keep && !phone()) try { localStorage.setItem(PREF, open ? '1' : '0'); } catch { /* private mode */ }
    refresh(true);
  }
  const wanted = () => phone() || localStorage.getItem(PREF) !== '0';
  function init(h) {
    host = h;
    $('objClose').innerHTML = Icons.svg('close'); $('objClose').title = 'Close';
    actions = createActions({ host, objects, picked, listed: () => listed, refresh });
    panel = createRibbon({ host, actions, objects, picked, listed: () => listed, close: () => setOpen(false) });
    rows = createRows({ host, change, show, rename, refresh, moving, activeId: () => active, duplicate: (obj) => actions.duplicate([obj.id]) });
    later = Bus.coalesce(() => draw());
    Bus.on('page', () => refresh());
    Bus.on('open', () => refresh(true));
    Bus.on('idle', () => { if (stale) later(); });
    Bus.on('selection', () => { sync(); refresh(); });
    bar = ListBar({
      id: 'objects', before: $('objList'), noun: 'objects', extra: [$('objClose')], get: (r) => r.obj, name: (o) => o.name || '',
      labels: (r) => valuesOf(r.obj).label,
      text: (r) => [r.obj.cat, r.obj.label, ...Object.values(r.obj.f || {})].join(' '),
      facets: [
        { key: 'category', title: 'Category', values: (r) => valuesOf(r.obj).category, chip: (n) => Meta.chip(n, 'category', 'button') },
        { key: 'colour', title: 'Colour', values: (r) => valuesOf(r.obj).colour }
      ],
      onChange: () => refresh(true),
      commands: {
        select: (ids) => { host.clearPicked(); ids.forEach((id) => host.select(id)); },
        unselect: () => { host.clearPicked(); host.show([]); },
        category: (ids) => assign('category', ids),
        labels: (ids) => assign('label', ids),
        unlink: (ids) => { host.clearPicked(); actions.ungroup(ids); },
        remove: async (ids) => { if (await host.ask(`Delete ${ids.length} object${ids.length === 1 ? '' : 's'} and their ink?`, null)) { host.clearPicked(); actions.destroy(ids); } },
        // hidden objects leave the page, and stay listed (faded) so they can be shown again
        hidden: { listed: true, has: (r) => !!r.obj.hide, set: (list, on) => host.saveMany(list.map((r) => ({ ...r.obj, hide: on ? 1 : 0 }))) }
      }
    });
    panel.ribbon();
    panel.tally();
    $('objToggle').onclick = () => setOpen(!open, true);
    $('objClose').onclick = () => setOpen(false, true);
    // Restore the saved state without sliding; only a person's action animates.
    $('objs').style.transition = 'none';
    setOpen(!phone() && wanted());
    void $('objs').offsetWidth; $('objs').style.transition = '';
  }
  // Listed under the top bar's import and export button: the picked objects, or all of them.
  const transfer = () => [['Import objects…', () => actions.picker.click()], ['Export objects', () => actions.exportObjects(picked().size ? [...picked()] : objects().map((r) => r.obj.id))]];
  return { init, transfer, refresh, thumb, picture, menu, tally: () => panel?.tally(), bulkItems: (...a) => actions.bulkItems(...a), remove: (ids) => actions.destroy(ids), ungroup: (ids) => actions.ungroup(ids), get active() { return active; }, reveal: (force) => { if (host && (force || wanted())) setOpen(true); }, get isOpen() { return open; } };
})();
