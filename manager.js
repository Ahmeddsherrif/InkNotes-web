import { Meta } from './meta.js';
import { Log } from './log.js';
import { Ctx } from './ctx.js';
import { ObjectPanel } from './objects.js';
import { inkPreview } from './preview.js'; // thumbnails in the phone's page rows
import { Icons } from './icons.js';
import { SideMode } from './sidemode.js';
import { DataGrid } from './datagrid.js';
import { columnDrop, headLabel, shut as shutMenu, glyph } from './excel-menu.js';
import { elements, grouped, heading } from './tree.js';
// Tags view: labels and categories as a sheet over the page, with resizable columns; its commands sit in the top row. Choosing one fills
// the left sidebar (sidemode.js) with only what carries it. A row can be dragged onto any sidebar row.
export const Manager = (() => {
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  const btn = (textContent, onclick, className = '', title = '') => el('button', { type: 'button', textContent, onclick, className, title, ariaLabel: title || textContent });
  const key = (n) => String(n).trim().toLowerCase();
  const has = (list, name) => list.some((n) => key(n) === key(name));
  const DRAG = 'text/x-inkmeta';
  const WORD = { label: ['label', 'Labels'], category: ['category', 'Categories'] };
  let host, box, main, grid, search, finder, adder, noteIn, tools, colourIn, rows, ghost;
  let colour_ = '', tab = 'label';
  let table;
  // each heading sorts and filters like the Sheets tab; the sort is kept on this device
  const HEADS = { name: 'Name', note: 'Description', use: 'Used in', count: 'Items' };
  let order = { col: 'name', dir: 1 }, filters = {}, listed = [], cellOf = () => [''], everyName = [];
  const closed = new Set(); // collapsed groups
  let kind = 'label', active = '', records = [], timer = 0, run = 0;
  let at = {}, peeking = false; // where the filtered sidebar is, and whether a page is being looked at
  const selected = new Set();

  // ---------- data ----------
  // Live notebooks, groups, sections and pages, with where each one is.
  function nodes() {
    const out = [];
    for (const nb of host.tree().notebooks) {
      out.push({ type: 'Notebook', id: nb.id, node: nb, name: nb.name, path: '', nb });
      const trail = (gid) => { const names = []; for (let g = (nb.groups || []).find((x) => x.id === gid), i = 0; g && i < 50; g = nb.groups.find((x) => x.id === g.group), i++) names.unshift(g.name); return [nb.name, ...names].join(' › '); };
      for (const g of nb.groups || []) out.push({ type: 'Section group', id: g.id, node: g, name: g.name, path: trail(g.group), nb });
      for (const sec of nb.sections) {
        const where = trail(sec.group);
        out.push({ type: 'Section', id: sec.id, node: sec, name: sec.name, path: where, nb, sec });
        for (const p of sec.pages) out.push({ type: 'Page', id: p.id, node: p, name: p.title || 'Untitled page', path: `${where} › ${sec.name}`, nb, sec, page: p });
      }
    }
    return out;
  }
  // Objects and sheet rows on live pages.
  function things(all = nodes()) {
    const pages = new Map(all.filter((n) => n.page).map((n) => [n.id, n]));
    return records.filter((r) => pages.has(r.pageId) && (r.obj.row || r.strokes.length)).map((r) => {
      const at = pages.get(r.pageId), row = !!r.obj.row;
      return { type: row ? 'Sheet row' : 'Object', id: r.obj.id, record: r, name: (row ? r.obj.f?.Name || `Row ${r.obj.n}` : r.obj.name) || 'Unnamed object', path: `${at.path} › ${at.name}`, nb: at.nb, sec: at.sec, page: at.page };
    });
  }
  const catName = (id) => (host.tree().tcats || []).find((c) => c.id === id)?.name || '';
  // The labels or categories (of the shown kind) that an item carries.
  function marks(it, k = kind) {
    if (it.node) return k === 'label' ? it.node.labels || [] : it.node.cat ? [it.node.cat] : [];
    return k === 'label' ? Meta.split(it.record.obj.tags) : it.record.obj.cat ? [it.record.obj.cat] : [];
  }
  const everything = () => { const all = nodes(); return [...all, ...things(all)]; };
  const names = (k = kind) => Meta.names(k, records.flatMap((r) => (k === 'label' ? Meta.split(r.obj.tags) : [r.obj.cat || ''])));

  // ---------- changes ----------
  // Adds or removes names on one item. A category replaces the one the item had.
  async function mark(id, list, on = true) {
    const it = everything().find((x) => x.id === id);
    if (!it || !list.length) return;
    const now = marks(it), next = on ? Meta.split([...now, ...list].join('\n')) : now.filter((n) => !has(list, n));
    if (it.node) { if (kind === 'label') it.node.labels = next; else it.node.cat = on ? Meta.ensure('category', list[0]).name : ''; host.changed(); }
    else {
      const obj = kind === 'label' ? { ...it.record.obj, tags: Meta.join(next) } : { ...it.record.obj, cat: on ? list[0] : '' };
      it.record.obj = obj;
      await host.saveObject(it.record.pageId, obj);
      host.changed();
    }
    Log.audit(`${on ? 'Added' : 'Removed'} ${WORD[kind][0]} “${list.join(', ')}” ${on ? 'to' : 'from'} “${it.name}”`);
    draw();
  }
  // One name, or several separated by commas.
  function create() {
    const made = adder.value.split(/[,;\n]/).map((n) => Meta.ensure(kind, n)).filter(Boolean);
    if (!made.length) return;
    for (const m of made) {
      if (colour_) Meta.paint(kind, m.name, colour_);
      if (noteIn.value.trim()) Meta.describe(kind, m.name, noteIn.value.trim());
    }
    adder.value = noteIn.value = search.value = ''; closed.delete('unused'); setColour(''); draw(); adder.focus(); ghost.scrollIntoView({ block: 'nearest' });
  }
  async function removeMany(list) {
    if (!list.length || !(await host.ask(`Delete ${list.length} ${list.length === 1 ? WORD[kind][0] : WORD[kind][1].toLowerCase()} everywhere? Your notes, objects and templates stay.`, null))) return;
    for (const n of list) await Meta.replace(kind, n, '');
    selected.clear(); SideMode.leave(); await load();
  }
  function merge(anchor) {
    const picked = [...selected], at = anchor.getBoundingClientRect();
    Ctx.show(at.left, at.bottom, [['Merge into'], ...picked.map((into) => [into, async () => {
      if (!(await host.ask(`Merge ${picked.length} ${WORD[kind][1].toLowerCase()} into “${into}”?`, null))) return;
      for (const n of picked) if (key(n) !== key(into)) await Meta.replace(kind, n, into);
      selected.clear(); SideMode.leave(); await load();
    }])]);
  }
  const setColour = (c) => { colour_ = c; if (c) colourIn.style.setProperty('--c', c); else colourIn.style.removeProperty('--c'); };
  const paintMany = (list, colour) => { list.forEach((n) => Meta.paint(kind, n, colour)); draw(); };

  // ---------- the sidebar, filtered to the chosen label or category ----------
  function sideRow(kind_, obj, name, sub, { selected: on = false, direct = null, onclick, depth = 0 } = {}) {
    const el_ = SideMode.row({ kind: kind_, obj, name, sub, selected: on, depth }, onclick);
    if (direct) { // carries it itself: it can be taken off here
      el_.classList.add('has-tag');
      el_.style.setProperty('--tag', Meta.colour(kind, active));
      el_.append(el('button', { type: 'button', className: 'untag', title: `Remove “${active}”`, ariaLabel: `Remove “${active}” from ${name}`, innerHTML: Icons.svg('close'),
        onclick: (e) => { e.stopPropagation(); mark(direct.id, [active], false); } }));
    }
    return el_;
  }
  const TYPE_WORDS = { Notebook: 'notebook', 'Section group': 'section group', Section: 'section', Page: 'page', Object: 'object', 'Sheet row': 'sheet row' };
  const summary = (found) => Object.entries(TYPE_WORDS).map(([type, word]) => { const n = found.filter((it) => it.type === type).length; return n ? plural(n, word) : ''; }).filter(Boolean).join(', ');
  function side() {
    const found = everything().filter((it) => has(marks(it), active));
    const notes = found;
    const direct = (id) => notes.find((it) => it.id === id);
    const note = (id, within) => [direct(id) ? 'Tagged' : '', within ? `${within} inside` : ''].filter(Boolean).join(' · ');
    const books = [...new Map(notes.map((it) => [it.nb.id, it.nb])).values()];
    const book = SideMode.choose(books, at.book);
    const mine = notes.filter((it) => it.nb.id === book?.id);
    const sections = (book?.sections || []).filter((x) => mine.some((it) => it.sec?.id === x.id));
    const groups = (book?.groups || []).filter((g) => direct(g.id));
    const section = SideMode.choose(sections, at.section, (x) => mine.some((it) => it.page && it.sec.id === x.id));
    at.book = book?.id; at.section = section?.id;

    const pages = (section?.pages || []).filter((p) => mine.some((it) => it.page?.id === p.id));
    const see = (p, objId, thing) => { at.page = p.id; at.object = objId; at.thing = thing && { id: thing.id, row: !!thing.record.obj.row }; peek(true); host.peek(book.id, section.id, p.id, objId); };
    const phone = innerWidth <= 600 || document.body.classList.contains('ph'); // no Objects column there
    const shownPage = SideMode.choose(pages, at.page);
    const pageRows = grouped(pages, (p) => p, 'pages').flatMap((p) => {
      if (p.head) return [heading(p.head, p.own)];
      const things_ = mine.filter((it) => it.record && it.page.id === p.id);
      return [sideRow('page', p, p.title || 'Untitled page', note(p.id, things_.length), { direct: direct(p.id), selected: peeking && at.page === p.id && !at.object, onclick: () => see(p) }),
        ...(phone ? things_ : []).map((it) => {
          const row_ = sideRow('page', it.record.obj, it.name, it.type, { direct: it, selected: peeking && at.object === it.id, onclick: () => see(p, it.record.obj.row ? undefined : it.id, it) });
          row_.classList.add('sub-item');
          if (it.record.strokes.length) row_.prepend(inkPreview(it.record.strokes));
          return row_;
        })];
    });
    // every object and row of the chosen page; those that carry the name are marked
    const onPage = !shownPage ? [] : things().filter((it) => it.page.id === shownPage.id);
    const cards = onPage.map((it) => {
      const tagged = direct(it.id);
      return { strokes: it.record.strokes, name: it.name, selected: peeking && at.object === it.id, tag: tagged && Meta.colour(kind, active),
        open: () => see(shownPage, it.record.obj.row ? undefined : it.id, it),
        extra: [el('small', { textContent: it.type }), tagged ? el('button', { type: 'button', className: 'untag', title: `Remove “${active}”`, ariaLabel: `Remove “${active}” from ${it.name}`, innerHTML: Icons.svg('close'), onclick: (e) => { e.stopPropagation(); mark(it.id, [active], false); } }) : null] };
    });

    const columns = {
      title: book?.name || active,
      books: { empty: `Nothing has “${active}” yet.`,
        rows: elements(grouped(books, (b) => b, 'notebooks'), (b) => sideRow('book', b, b.name, note(b.id, notes.filter((it) => it.nb.id === b.id && it.id !== b.id).length),
          { selected: b.id === book?.id, direct: direct(b.id), onclick: () => { at = { book: b.id }; SideMode.render(); } })) },
      sections: { empty: book && direct(book.id) ? 'The notebook itself has it. Nothing inside does.' : '',
        rows: [...groups.map((g) => sideRow('group', g, g.name, 'Tagged', { direct: direct(g.id), onclick: () => {} })),
          ...elements(grouped(sections, (x) => x, 'sections'), (x) => sideRow('section', x, x.name, note(x.id, mine.filter((it) => it.sec?.id === x.id && it.id !== x.id).length),
            { selected: x.id === section?.id, direct: direct(x.id), onclick: () => { at = { book: book.id, section: x.id }; SideMode.render(); } }))] },
      pages: { rows: pageRows, empty: section ? 'The section itself has it. No page inside does.' : '' }
    };

    const add = kind === 'label' || host.current().Page ? btn('Add to open page', () => { const id = host.current().Page; if (id) mark(id, [active]); }) : null;
    // What is being looked at can be opened for editing, outside this view.
    const thing = at.thing, goTo = () => { const to = [book.id, section.id, at.page, thing?.id, thing?.row]; SideMode.leave(); host.go(...to); };
    const go = peeking ? btn(`Go to ${thing ? (thing.row ? 'row' : 'object') : 'page'}`, goTo, '', 'Open it to edit') : null;
    return { ...columns,
      objects: { items: cards, empty: shownPage ? 'No objects on this page.' : 'Choose a page to see its objects.' },
      banner: {
        back: { label: `Back to ${WORD[kind][1].toLowerCase()}`, run: () => { if (peeking) { peek(false); SideMode.render(); } else SideMode.leave(); } },
        mark: Meta.chip(active, kind), title: `Only this ${WORD[kind][0]} is in the sidebar`, sub: summary(found) || 'Nothing has it yet',
        actions: [go, add].filter(Boolean)
      } };
  }
  // The sheet steps aside to show the page under them.
  function peek(on) {
    peeking = on;
    box.classList.toggle('peek', on);
    document.body.classList.toggle('mgrview', !on && !box.hidden);
    host.title();
  }
  function unfiltered() {
    active = ''; at = {}; peek(false);
    host.relist(); draw();
  }

  // ---------- list ----------
  const plural = (n, word) => `${n} ${word.toLowerCase()}${n === 1 ? '' : 's'}`;
  const pickColour = (anchor, current, list) => {
    const at = anchor.getBoundingClientRect();
    Ctx.show(at.left, at.bottom, [['Colour'], { colors: Meta.COLOURS, current, pick: (c) => paintMany(list, c) }]);
  };
  // Rows are only re-marked, not rebuilt, so a double-click still reaches the name.
  const remark = () => { for (const r of grid.querySelectorAll('.mgr-row')) r.classList.toggle('on', key(r.dataset.name) === key(active)); };
  const select = (name) => {
    if (active === name) return;
    active = name; at = {}; peek(false); remark();
    host.showColumns();
    ObjectPanel.reveal(innerWidth > 600);
    SideMode.enter({ name: 'tagview', view: side, exit: unfiltered });
  };
  function menu(name, anchor, rename) {
    const now = host.current(), r = anchor.getBoundingClientRect();
    const adds = ['Page', 'Section', 'Notebook'].map((type) => [`Add to this ${type.toLowerCase()}`, () => mark(now[type], [name]), { off: !now[type] }]);
    Ctx.show(r.left, r.bottom + 4, [[name], ...adds,
      ['Colour…', () => pickColour(anchor, Meta.colour(kind, name), [name])],
      ['Rename', rename], ['Danger'],
      ['Delete', async () => { if (await Meta.remove(kind, name)) { selected.delete(name); if (key(active) === key(name)) SideMode.leave(); await load(); } }, { danger: true }]]);
  }
  function row(name, found) {
    const entry = Meta.entry(kind, name), colour = Meta.colour(kind, name);
    const pick = el('input', { type: 'checkbox', className: 'mgr-pick', checked: selected.has(name), ariaLabel: `Select ${name}`, onchange: (e) => { if (e.target.checked) selected.add(name); else selected.delete(name); draw(); } });
    const swatch = btn('', (e) => pickColour(e.currentTarget, colour, [name]), `mgr-swatch ${kind}`, `Colour of ${name}`);
    const title = el('span', { textContent: name, title: 'Double-click to rename' });
    const rename = async () => { const before = new Set(names().map(key)); line.draggable = false; await Meta.rename(kind, name, title); line.draggable = true; const now = names(); if (!has(now, name)) { if (key(active) === key(name)) active = now.find((n) => !before.has(key(n))) || ''; selected.delete(name); } await load(); };
    const types = new Map();
    for (const it of found) types.set(it.type, (types.get(it.type) || 0) + 1);
    const line = el('div', { className: 'mgr-row' + (key(active) === key(name) ? ' on' : '') + (selected.has(name) ? ' picked' : ''), draggable: true, tabIndex: 0 });
    const note = el('input', { className: 'mgr-note', value: entry?.note || '', placeholder: 'Add a description', ariaLabel: `Description of ${name}`, maxLength: 200,
      onchange: (e) => Meta.describe(kind, name, e.target.value.trim()), onfocus: () => { line.draggable = false; }, onblur: () => { line.draggable = true; },
      onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); } });
    title.ondblclick = rename;
    const more = btn('⋯', (e) => menu(name, e.currentTarget, rename), 'mgr-more', `Options for ${name}`);
    table.row(line, [pick, [swatch, el('div', { className: 'mgr-name' }, title)], note,
      found.length ? [...types].map(([t, n]) => el('i', { className: 'mgr-chip', textContent: plural(n, t) })) : el('small', { textContent: 'Not used yet' }),
      el('span', { textContent: String(found.length) }), more]);
    line.dataset.name = name;
    line.style.setProperty('--c', colour);
    line.onclick = (e) => { if (e.target.closest('button, input')) return; if (key(active) === key(name)) SideMode.leave(); else select(name); };
    line.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); menu(name, more, rename); };
    line.onkeydown = (e) => { if (e.target !== line) return; if (e.key === 'Enter') select(name); if (e.key === 'F2') rename(); };
    // dragging needs the whole sidebar to drop on
    line.ondragstart = (e) => { e.dataTransfer.setData(DRAG, JSON.stringify({ kind, names: kind === 'label' && selected.has(name) ? [...selected] : [name] })); e.dataTransfer.effectAllowed = 'copy'; setTimeout(() => { SideMode.leave(); host.showColumns(); host.relist(); }); };
    return line;
  }
  // ---------- sort and filter ----------
  const remember = () => { try { localStorage.setItem('inknotes.tagView', JSON.stringify({ order })); } catch { /* not kept */ } };
  const narrowed = () => !!search.value || Object.values(filters).some((set) => set.size);
  function clearFilters() { search.value = ''; filters = {}; grid.scrollTop = 0; draw(); }
  const label = (col) => headLabel(table.el.querySelector(`.dg-head .dg-c-${col} .mgr-head`), HEADS[col], order.col === col ? order.dir : 0, !!filters[col]?.size);
  function columnMenu(col, anchor) {
    const tally = new Map();
    for (const n of everyName) for (const v of cellOf(n, col)) tally.set(v, (tally.get(v) || 0) + 1);
    columnDrop({ anchor, key: `manager:${col}`, title: HEADS[col], tally, unticked: (filters[col] ||= new Set()), total: everyName.length,
      empty: 'No matching values', dir: order.col === col ? order.dir : 0,
      sort: (dir) => { order = { col, dir }; remember(); grid.scrollTop = 0; draw(); },
      changed: () => { grid.scrollTop = 0; draw(); } });
  }

  // ---------- drawing ----------
  function draw() {
    if (box.hidden) return;
    const all = names(), items = everything(), found = new Map();
    for (const it of items) for (const k of new Set(marks(it).map(key))) { if (!found.has(k)) found.set(k, []); found.get(k).push(it); }
    const uses = new Map(all.map((n) => [n, found.get(key(n)) || []]));
    if (active && !has(all, active)) SideMode.leave();
    for (const n of [...selected]) if (!all.includes(n)) selected.delete(n);
    everyName = all;
    cellOf = (n, col) => {
      if (col === 'name') return [n];
      if (col === 'note') return [Meta.entry(kind, n)?.note || ''];
      if (col === 'count') return [String(uses.get(n).length)];
      const types = [...new Set(uses.get(n).map((it) => `${it.type}s`))];
      return types.length ? types : ['Not used yet'];
    };
    const q = key(search.value);
    const list = all.filter((n) => Object.entries(filters).every(([col, set]) => !set.size || cellOf(n, col).some((v) => !set.has(v)))
      && (key(n).includes(q) || key(Meta.entry(kind, n)?.note || '').includes(q) || uses.get(n).some((it) => key(it.name).includes(q))));
    list.sort((a, b) => order.dir * cellOf(a, order.col).join().localeCompare(cellOf(b, order.col).join(), undefined, { numeric: true }));
    listed = list;
    for (const col in HEADS) label(col);
    search.placeholder = `Search ${WORD[kind][1].toLowerCase()}`;
    adder.placeholder = `New ${WORD[kind][0]}`;
    table.title(WORD[kind][1], list.length, 'Click to filter the sidebar. Drag onto a note to tag it.');
    const own = list;
    const shown = own.filter((n) => selected.has(n)).length;
    const every = el('input', { type: 'checkbox', checked: !!own.length && shown === own.length, indeterminate: shown > 0 && shown < own.length, disabled: !own.length, ariaLabel: 'Select all', onchange: (e) => { own.forEach((n) => (e.target.checked ? selected.add(n) : selected.delete(n))); draw(); } });
    tools.hidden = !selected.size;
    const page = host.current().Page;
    tools.replaceChildren(...[el('small', { textContent: `${selected.size} selected` }),
      kind === 'label' && page ? btn('Add to open page', () => mark(page, [...selected])) : null,
      selected.size > 1 ? btn('Merge…', (e) => merge(e.currentTarget)) : null,
      btn('Colour…', (e) => pickColour(e.currentTarget, '', [...selected])),
      btn('Delete', () => removeMany([...selected]), 'danger'),
      btn('Clear selection', () => { selected.clear(); draw(); })].filter(Boolean));
    table.select.replaceChildren(every);
    const top = grid.scrollTop;
    // [id, title, names] for the chosen grouping
    const sets = () => {
      // split by whether anything carries them
      return [['used', 'In use', own.filter((n) => uses.get(n).length)], ['unused', 'Unused', own.filter((n) => !uses.get(n).length)]];
    };
    const section = ([id, title, names_]) => {
      if (!names_.length) return [];
      const shut = closed.has(id);
      const head = el('div', { className: 'dg-group' },
        btn(`${shut ? '▸' : '▾'} ${title}`, () => { if (!closed.delete(id)) closed.add(id); draw(); }, 'mgr-toggle'),
        el('small', { textContent: String(names_.length) }),
        id === 'unused' && !q ? btn('Delete all unused', () => removeMany(names_), 'danger') : null);
      const node = el('section', { className: `mgr-set ${id}` }, head, shut ? null : el('div', {}, ...names_.map((n) => row(n, uses.get(n)))));
      node.dataset.group = id;
      return [node];
    };
    const plural = WORD[kind][1].toLowerCase(), typed = search.value.trim();
    // One removable chip per thing that is narrowing the list.
    const chip = (title, value, drop) => {
      const c = btn('', () => { drop(); grid.scrollTop = 0; draw(); }, 'mgr-chip', `Remove the ${title.toLowerCase()} filter`);
      c.append(el('small', { textContent: title }), el('b', { textContent: value, dir: 'auto' }), glyph('close'));
      return c;
    };
    const active_ = () => el('div', { className: 'mgr-filters', role: 'status' }, glyph('funnel'),
      el('span', { textContent: `${list.length} of ${all.length}` }),
      ...[typed && chip('Search', typed, () => { search.value = ''; }),
        ...Object.entries(filters).filter(([, set]) => set.size).map(([col, set]) => chip(HEADS[col], `${set.size} hidden`, () => { set.clear(); }))].filter(Boolean),
      btn('Clear all', clearFilters, 'mgr-clear'));
    const empty = () => {
      const on = narrowed(), icon = el('i', {}, glyph(on ? 'funnel' : 'tag'));
      const actions = on ? el('div', {}, btn('Clear filters', clearFilters, 'primary'),
        typed && !has(all, typed) ? btn(`Create “${typed}”`, () => { adder.value = typed; search.value = ''; create(); }) : '') : '';
      return el('div', { className: 'mgr-empty' }, icon,
        el('b', { textContent: on ? `No ${plural} match` : `No ${plural} yet` }),
        el('p', { textContent: on ? 'Remove a filter or try a different search.' : 'Type a name in the bottom row and press Enter.' }), actions);
    };
    rows.replaceChildren(...[narrowed() ? active_() : null, ...(!list.length ? [empty()] : sets().flatMap(section))].filter(Boolean));
    grid.scrollTop = top;
    SideMode.render();
  }
  async function load() {
    const id = ++run, found = await host.records();
    if (id !== run || box.hidden) return;
    records = found; draw();
  }
  // Something changed elsewhere (a sync, a rename). Waits while a field is being typed in.
  function refresh() {
    if (!box || box.hidden) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const a = document.activeElement;
      if (a && a !== search && box.contains(a) && a.matches('input:not([type=checkbox]), [contenteditable]') && (a.value || a.classList.contains('mgr-note') || a.isContentEditable)) return refresh();
      load();
    }, 250);
  }
  function setTab(next) {
    if (next === tab) return;
    SideMode.leave();
    tab = next; shutMenu(); search.value = ''; filters = {}; closed.clear(); grid.scrollTop = 0;
    kind = next; setColour(''); selected.clear();
    draw();
  }

  function show(next = tab) {
    setTab(next);
    box.hidden = false; document.body.classList.add('mgrview');
    ObjectPanel.reveal(innerWidth > 600); // open unless it was closed by hand
    draw(); load();
  }
  function close() {
    if (!box || box.hidden) return;
    shutMenu(); box.hidden = true; document.body.classList.remove('mgrview'); selected.clear();
    if (SideMode.is('tagview')) SideMode.leave();
  }
  function init(h) {
    host = h;
    const seg = (label, ...kids) => { const s = el('div', { className: 'seg' }, ...kids); s.setAttribute('role', 'group'); s.setAttribute('aria-label', label); return s; };
    try { const saved = JSON.parse(localStorage.getItem('inknotes.tagView')) || {}; if (HEADS[saved.order?.col]) order = { col: saved.order.col, dir: saved.order.dir < 0 ? -1 : 1 }; } catch { /* defaults */ }
    // Enter creates the typed name when nothing is called that; Escape clears.
    search = el('input', { type: 'search', ariaLabel: 'Search', oninput: () => draw(), onkeydown: (e) => {
      if (e.key === 'Escape' && search.value) { e.preventDefault(); e.stopPropagation(); search.value = ''; draw(); }
      else if (e.key === 'Enter' && !e.isComposing && search.value.trim() && !listed.length) { e.preventDefault(); adder.value = search.value; search.value = ''; create(); }
    } });
    finder = el('label', { className: 'mgr-search' });
    finder.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>';
    finder.append(search, el('kbd', { textContent: '/', title: 'Press / to search' }));
    document.querySelector('.rrow[data-tab="manager"]').append(finder);
    colourIn = btn('', (e) => { const at = e.currentTarget.getBoundingClientRect(); Ctx.show(at.left, at.top - 120, [['Colour'], { colors: Meta.COLOURS, current: colour_, pick: setColour }]); }, 'mgr-swatch', 'Colour (automatic unless you choose)');
    const enter = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); create(); } };
    adder = el('input', { className: 'mgr-new', onkeydown: enter, ariaLabel: 'Name', onpaste: (e) => {
      const text = e.clipboardData.getData('text');
      if (!text.includes('\n')) return;
      e.preventDefault(); adder.setRangeText(text.trim().split(/\r?\n/).join(', '), adder.selectionStart, adder.selectionEnd, 'end');
    } });
    noteIn = el('input', { className: 'mgr-newnote', placeholder: 'Description (optional)', ariaLabel: 'Description', maxLength: 200, onkeydown: enter });
    tools = el('div', { className: 'mgr-bulk' });
    // The ghost row: always the bottom row of the sheet, so adding happens where the new one will appear.
    // It is kept outside the rows, so a redraw never takes the cursor out of it.
    rows = el('div');
    adder.classList.add('mgr-field'); noteIn.classList.add('mgr-field');
    table = DataGrid({ storage: 'inknotes.tagGrid', columns: [
      { id: 'name', label: 'Name', weight: 240, min: 140 }, { id: 'note', label: 'Description', weight: 380, min: 130 },
      { id: 'use', label: 'Used in', weight: 260, min: 110 }, { id: 'count', label: 'Items', width: 104 }] });
    rows = table.body; grid = table.scroller; ghost = table.foot;
    for (const col in HEADS) {
      const cell = table.el.querySelector(`.dg-head .dg-c-${col}`), b = btn('', () => columnMenu(col, b), 'mgr-head', `Sort and filter ${HEADS[col]}`);
      cell.firstElementChild.replaceWith(b);
    }
    // "/" jumps to the search box
    addEventListener('keydown', (e) => { if (e.key === '/' && !box.hidden && !box.classList.contains('peek') && !e.target.closest('input, textarea, [contenteditable], dialog')) { e.preventDefault(); search.focus(); } });
    table.add([el('span', { className: 'mgr-plus', textContent: '+' }), [colourIn, adder], noteIn, el('small', { textContent: 'Enter to add · commas add several' }), null, btn('Add', create, 'primary')]);
    ghost.onclick = (e) => { if (!e.target.closest('input, button')) adder.focus(); };
    main = el('div', { className: 'mgr-main' }, tools, table.el);
    box = el('section', { id: 'manager', hidden: true, ariaLabel: 'Manage labels and categories' }, main);
    box.addEventListener('keydown', (e) => e.stopPropagation()); // typing here never triggers editor shortcuts
    document.getElementById('work').append(box); // over the page only, like the sheet; the sidebar stays usable
    const nav = document.getElementById('nav'), row_ = (e) => (!box.hidden && e.dataTransfer.types.includes(DRAG) ? e.target.closest('.item[data-id]') : null);
    const clear = () => nav.querySelector('.tag-drop')?.classList.remove('tag-drop');
    nav.addEventListener('dragover', (e) => { const r = row_(e); clear(); if (r) { e.preventDefault(); r.classList.add('tag-drop'); } });
    nav.addEventListener('dragleave', clear);
    nav.addEventListener('drop', (e) => { const r = row_(e); clear(); if (!r) return; e.preventDefault(); const d = JSON.parse(e.dataTransfer.getData(DRAG) || 'null'); if (d && d.kind === kind) mark(r.dataset.id, d.names); });
  }
  return { init, open: show, close, refresh, get isOpen() { return !!box && !box.hidden; } };
})();
