// Manager view: every label and category in one full-width list. A panel on the right shows what carries
// the chosen one, or everything, so a label or category can be dragged (or added with +) onto any item.
const Manager = (() => {
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  const btn = (textContent, onclick, className = '', title = '') => el('button', { type: 'button', textContent, onclick, className, title, ariaLabel: title || textContent });
  const key = (n) => String(n).trim().toLowerCase();
  const has = (list, name) => list.some((n) => key(n) === key(name));
  const DRAG = 'text/x-inkmeta';
  const WORD = { label: ['label', 'Labels'], category: ['category', 'Categories'] };
  let host, box, side, main, grid, search, adder, noteIn, tools, colourIn, rows, ghost, panelBtn;
  let panel = false, coloured = false;
  const closed = new Set(); // collapsed groups
  const COLS = 'inknotes.managerColumns';
  let kind = 'label', active = '', mode = 'tagged', sort = 'name', records = [], timer = 0, run = 0;
  const selected = new Set(), open = new Set();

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
  const templates = () => (host.tree().templates || []).map((t) => ({ type: 'Template', id: t.id, template: t, name: t.name, path: 'Templates' }));
  const catName = (id) => (host.tree().tcats || []).find((c) => c.id === id)?.name || '';
  // The labels or categories (of the shown kind) that an item carries.
  function marks(it, k = kind) {
    if (it.node) return k === 'label' ? it.node.labels || [] : [];
    if (it.template) return k === 'category' && catName(it.template.cat) ? [catName(it.template.cat)] : [];
    return k === 'label' ? Meta.split(it.record.obj.tags) : it.record.obj.cat ? [it.record.obj.cat] : [];
  }
  const accepts = (it) => (it.node ? kind === 'label' : it.template ? kind === 'category' : true);
  const everything = () => { const all = nodes(); return [...all, ...things(all), ...templates()]; };
  const names = () => Meta.names(kind, records.flatMap((r) => (kind === 'label' ? Meta.split(r.obj.tags) : [r.obj.cat || ''])));

  // ---------- changes ----------
  // Adds or removes names on one item. A category replaces the one the item had.
  async function mark(id, list, on = true) {
    const it = everything().find((x) => x.id === id);
    if (!it || !list.length) return;
    if (!accepts(it)) return host.ask(kind === 'category' ? 'Categories go on objects, sheet rows and templates. Use a label for notebooks, sections and pages.' : 'Templates take a category, not labels.', null);
    const now = marks(it), next = on ? Meta.split([...now, ...list].join('\n')) : now.filter((n) => !has(list, n));
    if (it.node) { it.node.labels = next; host.changed(); }
    else if (it.template) { it.template.cat = on ? Meta.ensure('category', list[0]).id : ''; host.changed(); }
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
      if (coloured) Meta.paint(kind, m.name, colourIn.value);
      if (noteIn.value.trim()) Meta.describe(kind, m.name, noteIn.value.trim());
    }
    adder.value = noteIn.value = search.value = ''; closed.delete('unused'); coloured = false; active = made[0].name; draw(); adder.focus(); ghost.scrollIntoView({ block: 'nearest' });
  }
  async function removeMany(list) {
    if (!list.length || !(await host.ask(`Delete ${list.length} ${list.length === 1 ? WORD[kind][0] : WORD[kind][1].toLowerCase()} everywhere? Your notes, objects and templates stay.`, null))) return;
    for (const n of list) await Meta.replace(kind, n, '');
    selected.clear(); active = ''; await load();
  }
  function merge(anchor) {
    const picked = [...selected], at = anchor.getBoundingClientRect();
    Ctx.show(at.left, at.bottom, [['Merge into'], ...picked.map((into) => [into, async () => {
      if (!(await host.ask(`Merge ${picked.length} ${WORD[kind][1].toLowerCase()} into “${into}”?`, null))) return;
      for (const n of picked) if (key(n) !== key(into)) await Meta.replace(kind, n, into);
      selected.clear(); active = into; await load();
    }])]);
  }
  const paintMany = (list, colour) => { list.forEach((n) => Meta.paint(kind, n, colour)); draw(); };

  // ---------- sidebar ----------
  function dropOn(node, id) {
    node.ondragover = (e) => { if (e.dataTransfer.types.includes(DRAG)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; node.classList.add('drop'); } };
    node.ondragleave = () => node.classList.remove('drop');
    node.ondrop = (e) => { e.preventDefault(); node.classList.remove('drop'); const d = JSON.parse(e.dataTransfer.getData(DRAG) || 'null'); if (d && d.kind === kind) mark(id, d.names); };
  }
  function itemRow(it, { depth = 0, kids = false, path = false } = {}) {
    const own = marks(it);
    const chips = own.map((n) => { const c = Meta.chip(n, kind); if (mode === 'all') { c.title = 'Click to remove'; c.onclick = (e) => { e.stopPropagation(); mark(it.id, [n], false); }; } return c; });
    let action = null;
    if (active && accepts(it)) action = has(own, active) ? btn('✕', () => mark(it.id, [active], false), 'mgr-act', `Remove “${active}”`) : btn('＋', () => mark(it.id, [active]), 'mgr-act', `Add “${active}”`);
    const row = el('div', { className: 'mgr-item' },
      mode === 'all' ? (kids ? btn(open.has(it.id) ? '▾' : '▸', () => { if (!open.delete(it.id)) open.add(it.id); drawSide(); }, 'mgr-fold', 'Expand or collapse') : el('i', { className: 'mgr-fold' })) : null,
      it.record && it.record.strokes.length ? ObjectPanel.thumb(it.record.strokes) : null,
      el('button', { type: 'button', className: 'mgr-go', title: `Open ${it.name}`, onclick: () => (it.template ? Library.open?.() : host.go(it.nb.id, it.sec?.id, it.page?.id, it.record && !it.record.obj.row ? it.id : '')) },
        el('span', { textContent: it.name }), path && it.path ? el('small', { textContent: it.path }) : mode === 'all' ? el('small', { textContent: it.type }) : null,
        chips.length ? el('span', { className: 'chips' }, ...chips) : null),
      action);
    row.style.paddingLeft = `${6 + depth * 14}px`;
    dropOn(row, it.id);
    return row;
  }
  function browse() {
    const all = nodes(), objs = things(all), out = [];
    const objectsOf = (pid) => objs.filter((o) => o.page.id === pid);
    const add = (it, depth, children) => {
      out.push(itemRow(it, { depth, kids: children.length > 0 }));
      if (open.has(it.id)) children.forEach((c) => c(depth + 1));
    };
    const page = (p) => (d) => add(p, d, objectsOf(p.id).map((o) => (d2) => add(o, d2, [])));
    const section = (s) => (d) => add(s, d, all.filter((n) => n.type === 'Page' && n.sec.id === s.id).map(page));
    const inside = (nb, gid) => [
      ...all.filter((n) => n.type === 'Section' && n.nb === nb && (n.sec.group || '') === gid).map(section),
      ...all.filter((n) => n.type === 'Section group' && n.nb === nb && (n.node.group || '') === gid).map((g) => (d) => add(g, d, inside(nb, g.id)))];
    all.filter((n) => n.type === 'Notebook').forEach((n) => add(n, 0, inside(n.nb, '')));
    const tpl = templates();
    if (kind === 'category' && tpl.length) out.push(el('h6', { textContent: 'Templates' }), ...tpl.map((t) => itemRow(t)));
    return out;
  }
  function tagged() {
    if (!active) return [el('p', { textContent: `Click a ${WORD[kind][0]} to see everything that has it.` })];
    const found = everything().filter((it) => has(marks(it), active));
    const out = [];
    for (const type of ['Notebook', 'Section group', 'Section', 'Page', 'Object', 'Sheet row', 'Template']) {
      const list = found.filter((it) => it.type === type);
      if (list.length) out.push(el('h6', { textContent: `${type}s (${list.length})` }), ...list.map((it) => itemRow(it, { path: true })));
    }
    return out.length ? out : [el('p', { textContent: `Nothing has “${active}” yet. Switch to All items, then drag it onto something or press ＋.` })];
  }
  function drawSide() {
    const list = side.querySelector('.mgr-list'), top = list.scrollTop;
    for (const b of side.querySelectorAll('nav button')) b.classList.toggle('on', b.dataset.mode === mode);
    side.querySelector('h3').replaceChildren(...(active ? [Meta.chip(active, kind)] : [el('span', { textContent: 'Items' })]));
    list.replaceChildren(...(mode === 'all' ? browse() : tagged()));
    list.scrollTop = top;
  }

  // ---------- list ----------
  const plural = (n, word) => `${n} ${word.toLowerCase()}${n === 1 ? '' : 's'}`;
  const pickColour = (anchor, current, list) => {
    const at = anchor.getBoundingClientRect();
    Ctx.show(at.left, at.bottom, [['Colour'], { colors: Meta.COLOURS, current, pick: (c) => paintMany(list, c) }]);
  };
  // Rows are only re-marked, not rebuilt, so a double-click still reaches the name.
  const select = (name) => {
    active = name; panel = true;
    for (const r of grid.querySelectorAll('.mgr-row')) r.classList.toggle('on', key(r.dataset.name) === key(name));
    layout(); drawSide();
  };
  function row(name, found) {
    const entry = Meta.entry(kind, name), colour = Meta.colour(kind, name);
    const pick = el('input', { type: 'checkbox', checked: selected.has(name), ariaLabel: `Select ${name}`, onchange: (e) => { if (e.target.checked) selected.add(name); else selected.delete(name); draw(); } });
    const swatch = btn('', (e) => pickColour(e.currentTarget, colour, [name]), 'mgr-swatch', `Colour of ${name}`);
    const title = el('span', { textContent: name, title: 'Double-click to rename' });
    const rename = async () => { const before = new Set(names().map(key)); line.draggable = false; await Meta.rename(kind, name, title); line.draggable = true; const now = names(); if (!has(now, name)) { if (key(active) === key(name)) active = now.find((n) => !before.has(key(n))) || ''; selected.delete(name); } await load(); };
    const types = new Map();
    for (const it of found) types.set(it.type, (types.get(it.type) || 0) + 1);
    const line = el('div', { className: 'mgr-row' + (key(active) === key(name) ? ' on' : '') + (selected.has(name) ? ' picked' : ''), draggable: true, tabIndex: 0 });
    const note = el('input', { className: 'mgr-note', value: entry?.note || '', placeholder: 'Add a description', ariaLabel: `Description of ${name}`, maxLength: 200,
      onchange: (e) => Meta.describe(kind, name, e.target.value.trim()), onfocus: () => { line.draggable = false; }, onblur: () => { line.draggable = true; },
      onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); } });
    title.ondblclick = rename;
    line.append(pick, swatch, el('div', { className: 'mgr-name' }, title), note,
      el('div', { className: 'mgr-use' }, ...(found.length ? [...types].map(([t, n]) => el('i', { textContent: plural(n, t) })) : [el('small', { textContent: 'Unused' })])),
      el('div', { className: 'mgr-tools' }, btn('✎', rename, '', `Rename ${name}`),
        btn('✕', async () => { if (await Meta.remove(kind, name)) { selected.delete(name); if (key(active) === key(name)) active = ''; await load(); } }, 'danger', `Delete ${name}`)));
    line.dataset.name = name;
    line.style.setProperty('--c', colour);
    line.onclick = (e) => { if (!e.target.closest('button, input')) select(name); };
    line.onkeydown = (e) => { if (e.target !== line) return; if (e.key === 'Enter') select(name); if (e.key === 'F2') rename(); };
    line.ondragstart = (e) => { e.dataTransfer.setData(DRAG, JSON.stringify({ kind, names: kind === 'label' && selected.has(name) ? [...selected] : [name] })); e.dataTransfer.effectAllowed = 'copy'; if (!panel || mode !== 'all') setTimeout(() => { panel = true; mode = 'all'; layout(); drawSide(); }); };
    return line;
  }
  // Column widths: drag a divider, double-click it to reset. Remembered on this device.
  function widths(next) {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(COLS)) || {}; } catch { /* nothing saved */ }
    if (next) { saved = { ...saved, ...next }; try { localStorage.setItem(COLS, JSON.stringify(saved)); } catch { /* storage is full or off */ } }
    for (const id of ['name', 'use']) {
      if (saved[id]) main.style.setProperty(`--w-${id}`, `${saved[id]}px`); else main.style.removeProperty(`--w-${id}`);
    }
  }
  function grip(id, side_, title) {
    const g = el('i', { className: `mgr-grip ${side_}`, title });
    g.ondblclick = () => widths({ [id]: 0 });
    g.onpointerdown = (e) => {
      e.preventDefault(); g.setPointerCapture(e.pointerId);
      const head = main.querySelector('.mgr-columns'), cell = head.children[id === 'name' ? 2 : 4];
      const from = e.clientX, start = cell.getBoundingClientRect().width, max = Math.max(120, head.clientWidth - 480);
      const at = (ev) => Math.round(Math.min(id === 'name' ? max : 420, Math.max(110, start + (id === 'name' ? 1 : -1) * (ev.clientX - from))));
      g.onpointermove = (ev) => main.style.setProperty(`--w-${id}`, `${at(ev)}px`);
      g.onpointerup = (ev) => { g.onpointermove = g.onpointerup = null; widths({ [id]: at(ev) }); };
    };
    return g;
  }
  function layout() {
    side.hidden = !panel;
    panelBtn.classList.toggle('on', panel);
  }
  function draw() {
    if (box.hidden) return;
    const all = names(), items = everything(), found = new Map();
    for (const it of items) for (const k of new Set(marks(it).map(key))) { if (!found.has(k)) found.set(k, []); found.get(k).push(it); }
    const uses = new Map(all.map((n) => [n, found.get(key(n)) || []]));
    if (active && !has(all, active)) active = '';
    for (const n of [...selected]) if (!all.includes(n)) selected.delete(n);
    const q = key(search.value);
    const list = all.filter((n) => key(n).includes(q) || key(Meta.entry(kind, n)?.note || '').includes(q));
    if (sort.startsWith('used')) list.sort((a, b) => uses.get(b).length - uses.get(a).length);
    if (sort.endsWith('-desc')) list.reverse();
    for (const b of main.querySelectorAll('.mgr-kinds button')) {
      const k = b.dataset.kind;
      b.classList.toggle('on', k === kind);
      b.querySelector('b').textContent = Meta.names(k, records.flatMap((r) => (k === 'label' ? Meta.split(r.obj.tags) : [r.obj.cat || '']))).length;
    }
    adder.placeholder = `New ${WORD[kind][0]}`;
    search.placeholder = `Search ${WORD[kind][1].toLowerCase()}`;
    const shown = list.filter((n) => selected.has(n)).length;
    const every = el('input', { type: 'checkbox', checked: !!list.length && shown === list.length, indeterminate: shown > 0 && shown < list.length, disabled: !list.length, ariaLabel: 'Select all', onchange: (e) => { list.forEach((n) => (e.target.checked ? selected.add(n) : selected.delete(n))); draw(); } });
    tools.hidden = !selected.size;
    tools.replaceChildren(...[el('small', { textContent: `${selected.size} selected` }),
      selected.size > 1 ? btn('Merge…', (e) => merge(e.currentTarget)) : null,
      btn('Colour…', (e) => pickColour(e.currentTarget, '', [...selected])),
      btn('Delete', () => removeMany([...selected]), 'danger'),
      btn('Clear selection', () => { selected.clear(); draw(); })].filter(Boolean));
    const column = (text, id) => btn(text + (sort === id ? ' ↑' : sort === `${id}-desc` ? ' ↓' : ''), () => { sort = sort === id ? `${id}-desc` : id; draw(); }, 'mgr-col', `Sort by ${text.toLowerCase()}`);
    main.querySelector('.mgr-columns').replaceChildren(every, el('span'), column('Name', 'name'),
      el('span', { className: 'mgr-desc' }, el('span', { textContent: 'Description' }), grip('name', 'left', 'Resize name column')),
      el('span', { className: 'mgr-used' }, grip('use', 'left', 'Resize used on column'), column('Used on', 'used')), el('span'));
    const top = grid.scrollTop;
    // Two groups, each collapsible: what is on something, and what is not.
    const group = (id, title, names_) => {
      if (!names_.length) return [];
      const shut = closed.has(id);
      const head = el('div', { className: 'mgr-group' },
        btn(`${shut ? '▸' : '▾'} ${title}`, () => { if (!closed.delete(id)) closed.add(id); draw(); }, 'mgr-toggle'),
        el('small', { textContent: String(names_.length) }),
        id === 'unused' && !q ? btn('Delete all', () => removeMany(names_), 'danger') : null);
      return [head, ...(shut ? [] : names_.map((n) => row(n, uses.get(n))))];
    };
    rows.replaceChildren(...(list.length
      ? [...group('used', 'In use', list.filter((n) => uses.get(n).length)), ...group('unused', 'Unused', list.filter((n) => !uses.get(n).length))]
      : [el('p', { textContent: q ? 'Nothing matches that search.' : `No ${WORD[kind][1].toLowerCase()} yet. Type in the row below and press Enter.` })]));
    grid.scrollTop = top;
    layout(); drawSide();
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
  const setKind = (k) => { if (k === kind) return; kind = k; active = ''; coloured = false; selected.clear(); search.value = ''; draw(); };

  function show() {
    box.hidden = false; document.body.classList.add('mgrview');
    draw(); load();
  }
  function close() {
    if (!box || box.hidden) return;
    box.hidden = true; document.body.classList.remove('mgrview'); selected.clear();
  }
  function init(h) {
    host = h;
    const modes = [['tagged', 'Tagged'], ['all', 'All items']].map(([m, t]) => { const b = btn(t, () => { mode = m; drawSide(); }); b.dataset.mode = m; return b; });
    const shut = btn('✕', () => { panel = false; layout(); }, 'mgr-shut', 'Close panel');
    side = el('aside', { className: 'mgr-side', hidden: true }, el('header', {}, el('h3'), shut), el('nav', {}, ...modes), el('div', { className: 'mgr-list' }));
    const kinds = Object.keys(WORD).map((k) => { const b = btn(WORD[k][1], () => setKind(k)); b.dataset.kind = k; b.append(el('b')); return b; });
    search = el('input', { type: 'search', ariaLabel: 'Search', oninput: () => draw() });
    panelBtn = btn('Items', () => { panel = !panel; layout(); drawSide(); }, 'mgr-panel', 'Show or hide the items panel');
    colourIn = el('input', { type: 'color', value: '#4f8cff', title: 'Colour (automatic unless you choose)', ariaLabel: 'Colour of the new one', oninput: () => { coloured = true; } });
    const enter = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); create(); } };
    adder = el('input', { className: 'mgr-new', onkeydown: enter, ariaLabel: 'Name', onpaste: (e) => {
      const text = e.clipboardData.getData('text');
      if (!text.includes('\n')) return;
      e.preventDefault(); adder.setRangeText(text.trim().split(/\r?\n/).join(', '), adder.selectionStart, adder.selectionEnd, 'end');
    } });
    noteIn = el('input', { className: 'mgr-newnote', placeholder: 'Description (optional)', ariaLabel: 'Description', maxLength: 200, onkeydown: enter });
    tools = el('div', { className: 'mgr-bulk' });
    // The ghost row: always last in the list, so adding happens where the new one will appear.
    // It is kept outside the rows, so a redraw never takes the cursor out of it.
    rows = el('div');
    ghost = el('div', { className: 'mgr-ghost', onclick: (e) => { if (e.target === ghost || e.target.tagName === 'SPAN' || e.target.tagName === 'SMALL') adder.focus(); } },
      el('span', { className: 'mgr-plus', textContent: '＋' }), colourIn, adder, noteIn,
      el('small', { textContent: 'Enter to add. Commas add several.' }), btn('Add', create, 'primary'));
    grid = el('div', { className: 'mgr-grid' }, rows, ghost);
    main = el('div', { className: 'mgr-main' },
      el('div', { className: 'mgr-head' }, el('div', { className: 'mgr-kinds' }, ...kinds), search, panelBtn),
      tools, el('div', { className: 'mgr-table' }, el('div', { className: 'mgr-columns' }), grid));
    box = el('section', { id: 'manager', hidden: true, ariaLabel: 'Manage labels and categories' }, main, side);
    box.addEventListener('keydown', (e) => e.stopPropagation()); // typing here never triggers editor shortcuts
    widths();
    document.querySelector('main').append(box);
  }
  return { init, open: show, close, refresh, get isOpen() { return !!box && !box.hidden; } };
})();
