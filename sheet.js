import { inkPreview } from './preview.js';
import { Meta } from './meta.js';
import { Model } from './model.js';
// Sheets has one job: give the page's objects a category and labels.
export const Sheet = (() => {
  const picked = new Set();
  let host, search = '', seen = '', past = [], pageAt = null, filtering = false;
  const VIEW = 'inknotes.sheets.view', view = { group: 'cat', sort: 'created', desc: false, list: false };
  try { Object.assign(view, JSON.parse(localStorage.getItem(VIEW))); } catch { /* defaults */ }
  const keepView = () => { try { localStorage.setItem(VIEW, JSON.stringify(view)); } catch { /* not kept */ } };
  const filters = { cat: new Set(), label: new Set(), colour: new Set() }, shut = new Set();
  Meta.onReplace((kind, from, to) => { const set = filters[kind === 'label' ? 'label' : 'cat']; if (set.delete(from) && to) set.add(to); });
  // The three things objects can be grouped and filtered by.
  const FACETS = {
    cat: { title: 'Category', kind: 'category', none: 'No category', of: (r) => (r.cat ? [r.cat] : []) },
    label: { title: 'Label', kind: 'label', none: 'No labels', of: (r) => r.labels },
    colour: { title: 'Colour', none: 'No colour', of: (r) => (r.obj.label ? [r.obj.label] : []) }
  };
  const valuesOf = (f, r) => { const v = FACETS[f].of(r); return v.length ? v : ['']; };
  const SORTS = { created: 'Date created', name: 'Name', cat: 'Category', labels: 'Number of labels', page: 'Position on page' };
  const top = (r) => Math.min(...r.strokes.map((x) => (x.p ? x.p[1] : x.y)));
  const COMPARE = {
    created: (a, b) => (a.obj.created || 0) - (b.obj.created || 0),
    name: (a, b) => (a.obj.name || '').localeCompare(b.obj.name || '', undefined, { numeric: true }),
    cat: (a, b) => a.cat.localeCompare(b.cat),
    labels: (a, b) => a.labels.length - b.labels.length,
    page: (a, b) => top(a) - top(b)
  };
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  const btn = (textContent, onclick, props = {}) => el('button', { type: 'button', textContent, onclick, ...props });
  const box = el('section', { id: 'assign', hidden: true }), main = el('div', { className: 'as-main' }), rail = el('aside', { className: 'as-rail' });
  const tools = el('div', { className: 'as-tools' });
  const key = (v) => String(v).trim().toLowerCase();
  const items = () => host.page()?.items || [];
  const signature = () => `${host.pageId()}|` + JSON.stringify(items().filter((s) => s.t === 'obj' || s.o).map((s) => (s.t === 'obj' ? s : s.o)));
  const rowsOf = (id) => items().filter((s) => s.row && s.links?.includes(id));
  // Values set earlier on linked sheet rows still count.
  const marks = (obj) => {
    const rows = rowsOf(obj.id);
    return { cat: rows.find((r) => r.cat)?.cat || obj.cat || '', labels: Meta.split([obj.tags, ...rows.map((r) => r.tags)].join(';')) };
  };
  const all = () => Model.withInk(items(), () => true).map((r) => ({ ...r, ...marks(r.obj) }));
  const has = (r, name) => r.labels.some((l) => key(l) === key(name));
  const known = (kind, list) => Meta.names(kind, list.flatMap((r) => (kind === 'label' ? r.labels : r.cat ? [r.cat] : [])));

  // Writes the new values on the object and clears them from its rows, so there is one source.
  function change(ids, edit) {
    if (!ids.length) return;
    const list = all(), touched = new Set(ids), rows = new Set(ids.flatMap(rowsOf));
    for (const row of rows) for (const id of row.links) touched.add(id);
    const next = list.filter((r) => touched.has(r.obj.id)).map((r) => {
      const now = ids.includes(r.obj.id) ? edit(r) : r;
      return { ...r.obj, cat: now.cat, tags: Meta.join(now.labels) };
    });
    const cleared = [...rows].filter((r) => r.cat || r.tags);
    past.push([...next.map((o) => list.find((r) => r.obj.id === o.id).obj), ...cleared]);
    for (const record of [...next, ...cleared.map((r) => ({ ...r, cat: '', tags: '' }))]) host.put(record);
    draw();
  }
  const setCat = (cat, ids = [...picked]) => change(ids, (r) => ({ ...r, cat }));
  function toggleLabel(name, ids = [...picked]) {
    const every = all().filter((r) => ids.includes(r.obj.id)).every((r) => has(r, name));
    change(ids, (r) => ({ ...r, labels: every ? r.labels.filter((l) => key(l) !== key(name)) : Meta.join([...r.labels, name]).split('; ') }));
  }
  function undo() { for (const record of past.pop() || []) host.put(record); draw(); }

  function card(r) {
    const id = r.obj.id;
    const node = el('div', { className: 'as-card' + (picked.has(id) ? ' on' : ''), tabIndex: 0, draggable: true, role: 'checkbox', ariaChecked: String(picked.has(id)) },
      el('div', { className: 'as-ink' }, inkPreview(r.strokes)),
      el('b', { textContent: r.obj.name || 'Unnamed' }),
      el('div', { className: 'as-chips' }, r.cat && Meta.chip(r.cat, 'category'), ...r.labels.map((l) => Meta.chip(l))),
      btn('↗', (e) => { e.stopPropagation(); close(); host.show(id); }, { className: 'as-go', title: 'Show on the page' }));
    node.onclick = () => { if (!picked.delete(id)) picked.add(id); draw(); };
    node.onkeydown = (e) => { if ((e.key === ' ' || e.key === 'Enter') && e.target === node) { e.preventDefault(); node.onclick(); } };
    node.ondragstart = (e) => e.dataTransfer.setData('text/plain', JSON.stringify(picked.has(id) ? [...picked] : [id]));
    return node;
  }
  // A category or label in the side rail: click to apply to the selection, or drop objects on it.
  function target(kind, name, list) {
    const mine = list.filter((r) => picked.has(r.obj.id)), holds = (r) => (kind === 'label' ? has(r, name) : key(r.cat) === key(name));
    const hits = mine.filter(holds).length, state = !hits ? '' : hits === mine.length ? ' on' : ' some';
    const apply = (ids) => (kind === 'label' ? toggleLabel(name, ids) : setCat(name, ids));
    const node = btn('', () => apply([...picked]), { className: `as-pick${state}` });
    node.append(Meta.dot(kind, name), el('span', { textContent: name }), el('small', { textContent: list.filter(holds).length || '' }));
    node.ondragover = (e) => { e.preventDefault(); node.classList.add('over'); };
    node.ondragleave = () => node.classList.remove('over');
    node.ondrop = (e) => { e.preventDefault(); apply(JSON.parse(e.dataTransfer.getData('text/plain') || '[]')); };
    return node;
  }
  function section(kind, title, list) {
    return el('div', { className: 'as-set' }, el('h4', { textContent: title }), ...known(kind, list).map((n) => target(kind, n, list)),
      kind !== 'label' && btn('No category', () => setCat(''), { className: 'as-pick none' }),
      btn(kind === 'label' ? 'Manage labels…' : 'Manage categories…', () => Meta.manage(kind), { className: 'as-pick none' }));
  }
  function draw() {
    if (box.hidden) return;
    const list = all(), ids = new Set(list.map((r) => r.obj.id));
    for (const id of picked) if (!ids.has(id)) picked.delete(id);
    const passes = (r) => Object.entries(filters).every(([f, set]) => !set.size || valuesOf(f, r).some((v) => set.has(key(v))));
    const shown = list.filter((r) => passes(r) && (!search || [r.obj.name, r.cat, ...r.labels].join(' ').toLowerCase().includes(search)))
      .sort((a, b) => (view.desc ? -1 : 1) * COMPARE[view.sort](a, b));
    const facet = FACETS[view.group], groups = new Map();
    for (const r of shown) for (const name of facet ? valuesOf(view.group, r) : ['']) {
      const k = key(name);
      if (!groups.has(k)) groups.set(k, { k: `${view.group}:${k}`, name, members: [] });
      groups.get(k).members.push(r);
    }
    const title = (name) => (!name ? el('strong', { textContent: facet ? facet.none : 'All objects' })
      : facet.kind ? Meta.chip(name, facet.kind) : el('strong', { textContent: name }));
    const block = ({ k, name, members }) => el('section', {},
      el('header', {}, btn(shut.has(k) ? '▸' : '▾', () => { if (!shut.delete(k)) shut.add(k); draw(); }, { ariaExpanded: String(!shut.has(k)), ariaLabel: 'Collapse group' }),
        title(name), el('small', { textContent: members.length }), btn('Select all', () => { for (const r of members) picked.add(r.obj.id); draw(); }, { className: 'as-all' })),
      shut.has(k) ? null : el('div', { className: view.list ? 'as-grid list' : 'as-grid' }, ...members.map(card)));
    const active = Object.values(filters).reduce((n, set) => n + set.size, 0);
    const chips = filtering && el('div', { className: 'as-filters' }, ...Object.entries(FACETS).map(([f, { title: label, none }]) => {
      const values = new Map(list.flatMap((r) => valuesOf(f, r)).map((v) => [key(v), v]));
      return el('div', {}, el('b', { textContent: label }), ...[...values].sort((a, b) => a[1].localeCompare(b[1])).map(([k, v]) =>
        btn(`${v || none} ${list.filter((r) => valuesOf(f, r).some((x) => key(x) === k)).length}`, () => { if (!filters[f].delete(k)) filters[f].add(k); draw(); },
          { className: filters[f].has(k) ? 'on' : '', ariaPressed: String(filters[f].has(k)) })));
    }));
    const empty = !list.length ? 'No objects yet. Lasso some ink on the page and choose Make object.' : 'Nothing matches. Clear the filters or the search.';
    const scroll = main.scrollTop;
    main.replaceChildren(...[chips].filter(Boolean), ...(shown.length
      ? [...groups.values()].sort((a, b) => !!a.name - !!b.name || a.name.localeCompare(b.name)).map(block)
      : [el('p', { className: 'as-empty', textContent: empty })]));
    main.scrollTop = scroll;
    const at = rail.scrollTop;
    rail.replaceChildren(el('div', { className: 'as-sel' }, el('b', { textContent: picked.size ? `${picked.size} selected` : 'Select objects, then pick' }),
      picked.size ? btn('Clear', () => { picked.clear(); draw(); }) : null), section('category', 'Category', list), section('label', 'Labels', list));
    rail.scrollTop = at;
    const done = list.filter((r) => r.cat).length;
    const set = (patch) => { Object.assign(view, patch); keepView(); draw(); };
    const choose = (label, options, value, run) => {
      const e = el('select', { onchange: () => run(e.value) }, ...options.map(([v, t]) => el('option', { value: v, textContent: t })));
      e.value = value;
      return el('label', {}, `${label} `, e);
    };
    tools.querySelector('.as-state').replaceChildren(...[
      btn(active ? `Filter (${active})` : 'Filter', () => { filtering = !filtering; draw(); }, { className: filtering || active ? 'on' : '' }),
      active || search ? btn('Clear', () => { for (const f of Object.values(filters)) f.clear(); search = tools.querySelector('input').value = ''; draw(); }) : null,
      choose('Group', [...Object.entries(FACETS).map(([v, f]) => [v, f.title]), ['none', 'None']], view.group, (v) => set({ group: v })),
      choose('Sort', Object.entries(SORTS), view.sort, (v) => set({ sort: v })),
      btn(view.desc ? '↓' : '↑', () => set({ desc: !view.desc }), { title: view.desc ? 'Descending' : 'Ascending' }),
      btn(view.list ? 'Grid view' : 'List view', () => set({ list: !view.list })),
      btn('Select all shown', () => { for (const r of shown) picked.add(r.obj.id); draw(); }),
      el('small', { textContent: `${shown.length} of ${list.length} shown, ${done} categorised` }), btn('Undo', undo, { disabled: !past.length })].filter(Boolean));
    seen = signature();
  }
  function sync() { if (!box.hidden && signature() !== seen) reload(); }
  function reload() {
    if (box.hidden) return;
    if (pageAt !== host.pageId()) { pageAt = host.pageId(); picked.clear(); past = []; shut.clear(); for (const f of Object.values(filters)) f.clear(); }
    draw();
  }
  function open() { box.hidden = false; document.body.classList.add('sheetview'); pageAt = null; reload(); }
  function close() {
    if (box.hidden) return;
    picked.clear(); box.hidden = true; document.body.classList.remove('sheetview'); host.filter(null); host.closed();
  }
  function init(h) {
    host = h;
    const find = el('input', { type: 'search', placeholder: 'Search objects', ariaLabel: 'Search objects', oninput: () => { search = find.value.trim().toLowerCase(); draw(); } });
    tools.append(find, el('div', { className: 'as-state' }));
    document.querySelector('.rrow[data-tab="sheet"]').append(tools);
    box.append(main, rail);
    document.getElementById('work').append(box);
    addEventListener('keydown', (e) => {
      if (box.hidden || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, dialog')) return;
      const name = /^[1-9]$/.test(e.key) && known('category', all())[e.key - 1];
      if (name) setCat(name); else if (e.key === 'Escape' && picked.size) { picked.clear(); draw(); }
    });
  }
  return { init, transfer: () => [], open, close, sync, reload, get isOpen() { return !box.hidden; } };
})();
