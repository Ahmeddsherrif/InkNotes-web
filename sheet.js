// Sheet view: a typed table for each page. Columns have a type, and every row can link to the page's objects.
// Both are records on the page (t:'obj', never drawn), so they save, sync and copy with it:
//   {sheet:1, cols:[{name, type, options}]}   {row:1, n: position, f:{column: value}, cat, tags, links:[object id]}
const Sheet = (() => {
  const { TYPES, SINGLE } = ObjectNode;
  const picked = new Set(); // rows chosen by their number; actions use these, or every listed row
  let defs = {}, reset, host, rows = [], cols = [], objects = [], sort = null, search = '', filters = {}, seen = '';
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const btn = (textContent, onclick, title = '', className = '') => Icons.compact(el('button', { type: 'button', textContent, onclick, title, className }));
  const box = el('section', { id: 'sheet', className: 'dock', hidden: true });
  const head = el('thead'), body = el('tbody'), count = el('small'), lists = el('div');
  const find = el('input', { type: 'search', placeholder: 'Search sheet', ariaLabel: 'Search sheet' });
  const def = (c) => ({ name: c, type: 'text', ...defs[c] });
  const get = (r, c) => (c === '#linked' ? names({ obj: r }).join('; ') : ObjectNode.read(r, def(c)));
  const items = () => host.page()?.items || [];
  const signature = () => `${host.pageId()}|` + JSON.stringify(items().filter((s) => s.t === 'obj' || s.o).map((s) => (s.row || s.sheet ? s : [s.o || s.id, s.name])));
  function write(record) { host.put(record); seen = signature(); }
  function setColumns(next) {
    cols = next;
    const now = items().find((s) => s.sheet), list = next.map(def);
    write(now ? { ...now, cols: list } : { id: host.uid(), t: 'obj', sheet: 1, cols: list });
  }
  function save(r, col, value) {
    if (get(r.obj, col) === value) return;
    r.obj = ObjectNode.write(r.obj, def(col), value); write(r.obj);
  }
  // Adds empty rows until there are `count` of them.
  function grow(count) {
    if (!items().some((s) => s.sheet)) setColumns(cols);
    while (rows.length < count) {
      const obj = { id: host.uid(), t: 'obj', row: 1, n: (rows[rows.length - 1]?.obj.n || 0) + 1, f: {}, links: [] };
      rows.push({ obj }); write(obj);
    }
  }
  const clean = (name) => String(name || '').replace(/[.#$/[\]]/g, ' ').trim();
  function column(name) {
    const c = clean(name);
    return !c || /^(objects|linked|__proto__)$/i.test(c) ? '' : cols.find((x) => x.toLowerCase() === c.toLowerCase()) || c;
  }
  function addColumn(name, type = 'text') {
    const same = SINGLE[type] && cols.find((x) => def(x).type === type), c = same || column(name);
    if (c && !cols.includes(c)) { defs[c] = { type, ...(type === 'list' && { options: [] }) }; setColumns([...cols, c]); }
    return c;
  }
  function newColumn(anchor) {
    const at = anchor.getBoundingClientRect();
    Ctx.show(at.left, at.bottom, [['Column type'], ...Object.entries(TYPES).map(([type, text]) => [text, async () => {
      const name = SINGLE[type] ? text : await InlineRename(anchor, '');
      const c = name && addColumn(name, type);
      if (!c) return;
      keep({ hidden: view().hidden.filter((x) => x !== c) }); draw();
    }])]);
  }
  function addRow() { grow(rows.length + 1); search = find.value = ''; filters = {}; draw(); body.querySelector(`tr[data-id="${CSS.escape(rows[rows.length - 1].obj.id)}"] input, tr[data-id="${CSS.escape(rows[rows.length - 1].obj.id)}"] select`)?.focus(); }

  // Earlier versions kept custom column values on the objects. Copy them into rows once; the objects keep them.
  function adopt() {
    const old = objects.filter((o) => Object.keys(o.obj.f || {}).length);
    if (!old.length || items().some((s) => s.sheet || s.row)) return;
    const found = [...new Set(old.flatMap((o) => Object.keys(o.obj.f)))];
    cols = ['Name', ...found.filter((c) => c !== 'Name')]; defs = {}; setColumns(cols);
    old.forEach((o, i) => write({ id: host.uid(), t: 'obj', row: 1, n: i + 1, f: { ...o.obj.f, ...(o.obj.name && { Name: o.obj.name }) }, links: [o.obj.id] }));
  }
  function load() { // always the open page
    const all = items();
    objects = all.filter((s) => s.t === 'obj' && !s.row && !s.sheet).map((obj) => ({ obj, strokes: all.filter((s) => s.o === obj.id) })).filter((o) => o.strokes.length);
    adopt();
    const list = ObjectNode.columns(items().find((s) => s.sheet));
    cols = list.map((c) => c.name); defs = Object.fromEntries(list.map((c) => [c.name, c]));
    rows = items().filter((s) => s.row).sort((a, b) => a.n - b.n).map((obj) => ({ obj }));
    draw();
  }
  const linked = (r) => objects.filter((o) => r.obj.links?.includes(o.obj.id));
  const names = (r) => linked(r).map((o) => o.obj.name || 'Unnamed');

  // filters: column -> the values unticked in it (hidden)
  const active = () => !!search || Object.values(filters).some((set) => set.size);
  const valuesIn = (o, c) => (c === '#linked' || def(c).type === 'labels' ? Meta.split(get(o, c)) : [get(o, c)]);
  function visible() {
    const list = rows.filter((r) => (!search || [...cols.map((c) => get(r.obj, c)), ...names(r)].join(' ').toLowerCase().includes(search))
      && Object.entries(filters).every(([c, set]) => { const has = valuesIn(r.obj, c); return !set.size || (has.length ? has : ['']).some((v) => !set.has(v)); }));
    if (sort) list.sort((a, b) => sort[1] * get(a.obj, sort[0]).localeCompare(get(b.obj, sort[0]), undefined, { numeric: true }));
    return list;
  }
  // Updates the count and the page without rebuilding the rows, so typing keeps its place.
  function apply() {
    const list = visible(), shown = new Set(list.map((r) => r.obj.id)), marked = new Set(list.flatMap((r) => r.obj.links || []));
    for (const tr of body.children) if (tr.dataset.id) tr.hidden = !shown.has(tr.dataset.id);
    count.textContent = active() ? `${list.length} of ${rows.length}` : `${rows.length} row${rows.length === 1 ? '' : 's'}`;
    if (reset) reset.hidden = !active();
    let number = 0;
    for (const tr of body.children) if (tr.dataset.id && !tr.hidden) tr.firstElementChild.textContent = ++number;
    host.filter(active() ? marked : null); // the page shows what the listed rows link to
  }
  // One editor per column type.
  function cell(r, c) {
    const col = def(c), value = get(r.obj, c), page = host.pageId();
    const set = (v) => { if (host.pageId() === page) { save(r, c, v); apply(); } }; // never write into another page
    if (SINGLE[col.type]) {
      const kind = col.type === 'labels' ? 'label' : 'category';
      const values = () => (kind === 'label' ? Meta.split(get(r.obj, c)) : [get(r.obj, c)].filter(Boolean));
      const field = el('button', { type: 'button', className: 'meta-field', title: `Choose ${c.toLowerCase()}` });
      const paint = () => field.replaceChildren(...values().map((v) => Meta.chip(v, kind)));
      field.onclick = () => Meta.pick({ kind, title: c, selected: values(), onChange: (next) => { set(kind === 'label' ? Meta.join(next) : next[0] || ''); paint(); } });
      paint();
      return field;
    }
    if (col.type === 'checkbox') {
      const box = el('input', { type: 'checkbox', checked: !!value, ariaLabel: c });
      box.onchange = () => set(box.checked ? 'Yes' : '');
      return box;
    }
    if (col.type === 'list') {
      const options = [...new Set([...(col.options || []), value].filter(Boolean))], NEW = '\u0000new';
      const pick = el('select', { ariaLabel: c }, ...['', ...options].map((v) => el('option', { value: v, textContent: v })), el('option', { value: NEW, textContent: '＋ New option…' }));
      pick.value = value;
      pick.onchange = async () => {
        if (pick.value !== NEW) return set(pick.value);
        const made = String((await InlineRename(pick, '')) || '').trim();
        if (made && host.pageId() === page) { defs[c] = { ...col, options: [...new Set([...options, made])] }; setColumns(cols); save(r, c, made); }
        draw();
      };
      return pick;
    }
    const input = el('input', { value, ariaLabel: c, type: col.type === 'date' ? 'date' : 'text' });
    input.dataset.col = c;
    if (col.type === 'number') input.inputMode = 'decimal';
    if (col.type === 'text') input.setAttribute('list', 'list-' + cols.indexOf(c));
    input.onchange = () => {
      const v = input.value.trim();
      if (col.type === 'number' && v && !Number.isFinite(Number(v))) { input.value = get(r.obj, c); return; }
      set(v);
    };
    input.onkeydown = (e) => {
      if (e.key === 'Escape') { input.value = get(r.obj, c); input.blur(); return; }
      if (col.type === 'date') return;
      const step = e.key === 'Enter' || e.key === 'ArrowDown' ? (e.shiftKey ? -1 : 1) : e.key === 'ArrowUp' ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const list = [...body.querySelectorAll(`tr:not([hidden]) input[data-col="${CSS.escape(c)}"]`)];
      list[list.indexOf(input) + step]?.focus();
    };
    // A block copied from Excel or Sheets fills this and the following columns, adding rows as needed.
    input.onpaste = (e) => {
      const text = e.clipboardData.getData('text').replace(/\r?\n$/, '');
      if (!/[\t\n]/.test(text)) return;
      e.preventDefault();
      const all = shown().filter((k) => k[0] !== '#'), left = all.indexOf(c), lines = text.split(/\r?\n/);
      grow(rows.indexOf(r) + lines.length);
      const list = visible(), top = list.indexOf(r);
      lines.forEach((line, i) => line.split('\t').forEach((v, j) => { if (list[top + i] && all[left + j]) save(list[top + i], all[left + j], v.trim()); }));
      draw();
    };
    return input;
  }
  async function editColumn(c, remove, anchor) {
    const to = remove ? '' : column((await InlineRename(anchor, c)) || '');
    if (remove && !(await host.ask(`Delete the column “${c}” and its values on this page?`, null))) return;
    if (!remove && (!to || to === c || cols.includes(to))) return;
    const move = (list) => list.flatMap((x) => (x === c ? (to ? [to] : []) : [x]));
    const old = def(c), values = rows.map((r) => get(r.obj, c));
    if (remove) {
      const at = host.pageId(), before = rows.map((r) => r.obj), was = [...cols], kept = view();
      const saved = { order: [...kept.order], hidden: [...kept.hidden], widths: { ...kept.widths } };
      Undo.show(`Deleted column “${c}”`, () => {
        if (host.pageId() !== at) return false; // open that page again, then press Undo
        defs[c] = old; before.forEach((o) => write(o)); setColumns(was); keep(saved); load();
        return true;
      });
    }
    if (to) defs[to] = { ...old, name: to };
    rows.forEach((r, i) => {
      if (!values[i]) return;
      r.obj = ObjectNode.write(r.obj, old, '');
      if (to) r.obj = ObjectNode.write(r.obj, defs[to], values[i]);
      write(r.obj);
    });
    setColumns(move(cols));
    delete filters[c]; sort = null;
    const v = view(), w = { ...v.widths };
    if (to && w[c]) w[to] = w[c];
    delete w[c]; keep({ order: move(v.order), hidden: move(v.hidden), widths: w });
    draw();
  }
  // Hides the page's objects that no listed row links to.
  function only() {
    const keep = new Set(visible().flatMap((r) => r.obj.links || []));
    for (const o of objects) host.put({ ...o.obj, hide: keep.has(o.obj.id) ? 0 : 1 });
    close();
  }
  function showAll() { for (const o of objects) if (o.obj.hide) host.put({ ...o.obj, hide: 0 }); load(); }
  function links(r) {
    const on = linked(r);
    const b = btn(on.length ? names(r).join(', ') : '＋', () => {
      if (!objects.length) return host.ask('This page has no objects yet. Circle some ink with the Lasso, then choose Make object.', null);
      const box = b.getBoundingClientRect();
      Ctx.show(box.left, box.bottom, [['Link objects'], ...objects.map((o) => [o.obj.name || 'Unnamed', () => {
        const id = o.obj.id, now = r.obj.links || [];
        r.obj = { ...r.obj, links: now.includes(id) ? now.filter((x) => x !== id) : [...now, id] }; write(r.obj); draw();
      }, { on: on.includes(o) }])]);
    }, 'Link objects on this page', 'meta-field');
    return b;
  }
  // How the table looks (column order, hidden columns, widths) is remembered on this device.
  const VIEW = 'inknotes.sheetView';
  let memory;
  function view() {
    if (!memory) {
      let v; try { v = JSON.parse(localStorage.getItem(VIEW)); } catch { /* private mode */ }
      memory = { order: [], hidden: [], widths: {}, ...v };
    }
    return memory;
  }
  function keep(change) {
    memory = { ...view(), ...change };
    try { localStorage.setItem(VIEW, JSON.stringify(memory)); } catch { /* private mode */ }
  }
  // Keys starting with # are built-in columns; column() never lets a user name contain one.
  const BUILT = { '#ink': 'Ink', '#linked': 'Objects' };
  const heading = (k) => BUILT[k] || k;
  function ordered() {
    const all = ['#linked', '#ink', ...cols], out = view().order.filter((k) => all.includes(k));
    all.forEach((k, i) => { if (!out.includes(k)) out.splice(i ? out.indexOf(all[i - 1]) + 1 : 0, 0, k); });
    return out;
  }
  const shown = () => ordered().filter((k) => !view().hidden.includes(k));

  // The table is always exactly as wide as the screen: Show and Ink keep their size, the rest share what is left.
  const NARROW = { '#ink': 116 }, WIDE = { '#linked': 200 }, FIRST = 40, LAST = 90, MIN = 48;
  function fit() {
    const table = head.parentElement, room = table?.parentElement.clientWidth;
    if (!room) return;
    const list = shown(), saved = view().widths, base = list.map((k) => saved[k] || NARROW[k] || WIDE[k] || 160);
    const fixed = base.reduce((n, w, i) => n + (NARROW[list[i]] ? w : 0), FIRST + LAST), flex = base.reduce((n, w, i) => n + (NARROW[list[i]] ? 0 : w), 0);
    const k = flex ? Math.max(0, room - fixed) / flex : 0;
    const px = [FIRST, ...base.map((w, i) => (NARROW[list[i]] ? w : Math.max(saved[list[i]] ? MIN : 130, w * k))), LAST];
    [...table.querySelector('colgroup').children].forEach((col, i) => { col.style.width = `${px[i]}px`; });
    table.style.width = `${Math.max(room, px.reduce((a, b) => a + b, 0))}px`;
  }
  // Dragging the edge between two headings moves width from one to the other.
  function sizable(th) {
    const grip = el('i', { className: 'grip', title: 'Drag to resize' });
    grip.onpointerdown = (e) => {
      e.preventDefault(); e.stopPropagation(); grip.setPointerCapture(e.pointerId);
      const list = shown(), ths = [...th.parentElement.children].slice(1, -1), now = ths.map((h) => h.getBoundingClientRect().width);
      const i = ths.indexOf(th), from = e.clientX, sum = now[i] + now[i + 1];
      grip.onpointermove = (ev) => {
        const a = Math.max(MIN, Math.min(sum - MIN, now[i] + ev.clientX - from)), next = [...now];
        next[i] = a; next[i + 1] = sum - a;
        keep({ widths: { ...view().widths, ...Object.fromEntries(list.map((k, n) => [k, Math.round(next[n])])) } });
        fit();
      };
      grip.onpointerup = grip.onpointercancel = () => { grip.onpointermove = null; };
    };
    th.append(grip);
  }
  // Drag a heading sideways to move its column.
  let dragged = false;
  function movable(th, key) {
    th.dataset.key = key;
    th.onpointerdown = (e) => {
      if (e.button || e.target.className === 'grip') return;
      const from = e.clientX;
      let target = null, after = false, moving = false, ghost = null;
      // The whole column fades while its name follows the pointer, as dragged notebooks and pages do.
      const fade = (on) => { for (const tr of [...head.children, ...body.children]) tr.children[th.cellIndex]?.classList.toggle('dragging', on); };
      const clear = () => head.querySelectorAll('.drop-before, .drop-after').forEach((h) => h.classList.remove('drop-before', 'drop-after'));
      const move = (ev) => {
        if (!moving && Math.abs(ev.clientX - from) < 8) return;
        if (!moving) { fade(true); ghost = el('div', { className: 'ghost', textContent: heading(key) }); document.body.append(ghost); }
        moving = dragged = true;
        ghost.style.left = `${ev.clientX + 12}px`; ghost.style.top = `${ev.clientY - 18}px`;
        clear();
        target = [...head.querySelectorAll('th[data-key]')].find((h) => { const r = h.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX < r.right; });
        if (!target || target === th) return;
        const r = target.getBoundingClientRect(); after = ev.clientX > r.left + r.width / 2;
        target.classList.add(after ? 'drop-after' : 'drop-before');
      };
      const up = (ev) => {
        removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
        ghost?.remove(); fade(false); clear();
        setTimeout(() => { dragged = false; });
        if (!moving || ev.type === 'pointercancel' || !target || target === th) return;
        const order = ordered().filter((k) => k !== key);
        order.splice(order.indexOf(target.dataset.key) + (after ? 1 : 0), 0, key);
        keep({ order }); draw();
      };
      addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    };
  }

  // Thin line icons for headings and the sort commands.
  const GLYPH = { down: 'm6 9 6 6 6-6', asc: 'M12 19V5m-6 6 6-6 6 6', desc: 'M12 5v14m-6-6 6 6 6-6', funnel: 'M4 5h16l-6 7v6l-4 2v-8z' };
  function glyph(name) {
    const s = el('span', { className: `glyph g-${name}` });
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${GLYPH[name]}"/></svg>`;
    return s;
  }
  // A heading shows its name, the sort direction, and a chevron that becomes a funnel while filtered.
  function label(b, c) {
    b.replaceChildren(el('span', { className: 'xl-name', textContent: heading(c) }),
      ...(sort?.[0] === c ? [glyph(sort[1] > 0 ? 'asc' : 'desc')] : []), glyph(filters[c]?.size ? 'funnel' : 'down'));
    b.classList.toggle('on', !!filters[c]?.size);
    return b;
  }

  // The drop-down under a heading or the Fields button.
  let pop = null;
  function shut() {
    if (!pop) return;
    pop.node.remove(); removeEventListener('pointerdown', pop.away, true); removeEventListener('keydown', pop.esc, true); pop = null;
  }
  function popup(anchor, key, ...kids) {
    const same = pop?.key === key;
    shut(); if (same) return;
    const node = el('div', { className: 'xl-pop' }, ...kids), at = anchor.getBoundingClientRect();
    const away = (e) => { if (!node.contains(e.target) && !anchor.contains(e.target)) shut(); };
    const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut(); } };
    document.body.append(node);
    node.style.left = `${Math.max(8, Math.min(at.left, innerWidth - node.offsetWidth - 8))}px`;
    node.style.top = `${at.bottom + 4}px`;
    node.style.maxHeight = `${Math.max(200, innerHeight - at.bottom - 12)}px`;
    addEventListener('pointerdown', away, true); addEventListener('keydown', esc, true);
    pop = { node, key, away, esc };
  }
  const tick = (text, checked, change, extra = '') => {
    const input = el('input', { type: 'checkbox', checked });
    input.onchange = () => change(input.checked);
    return el('label', { className: 'xl-row' }, input, el('span', { textContent: text }), el('small', { textContent: extra }));
  };
  function columnMenu(c, th) {
    const set = (filters[c] ||= new Set()), tally = new Map();
    for (const r of rows) { const v = valuesIn(r.obj, c); for (const x of new Set(v.length ? v : [''])) tally.set(x, (tally.get(x) || 0) + 1); }
    const values = [...tally.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const order = (d, text) => { const b = btn(text, () => { sort = [c, d]; shut(); draw(); }, '', sort?.[0] === c && sort[1] === d ? 'xl-item on' : 'xl-item'); b.prepend(glyph(d > 0 ? 'asc' : 'desc')); return b; };
    const query = el('input', { type: 'search', placeholder: 'Search', ariaLabel: 'Search values' }), list = el('div', { className: 'xl-list' });
    const clear = btn('Clear filter', () => { set.clear(); paint(); changed(); }, '', 'xl-clear');
    const changed = () => {
      clear.disabled = !set.size;
      const b = head.querySelector(`th[data-key="${CSS.escape(c)}"] button`); if (b) label(b, c);
      apply();
    };
    function paint() {
      const q = query.value.trim().toLowerCase(), found = values.filter((v) => (v || '(empty)').toLowerCase().includes(q));
      const all = tick('Select all', found.every((v) => !set.has(v)), (on) => { for (const v of found) on ? set.delete(v) : set.add(v); paint(); changed(); }, String(rows.length));
      all.firstChild.indeterminate = found.some((v) => set.has(v)) && found.some((v) => !set.has(v));
      list.replaceChildren(...(found.length ? [all, ...found.map((v) => tick(v || '(empty)', !set.has(v), (on) => { on ? set.delete(v) : set.add(v); paint(); changed(); }, String(tally.get(v))))]
        : [el('p', { textContent: rows.length ? 'No matching values' : 'No objects yet' })]));
    }
    query.oninput = paint; paint(); clear.disabled = !set.size;
    const edit = c === '#linked' ? [] : [el('div', { className: 'xl-edit' },
      btn('Rename', () => { shut(); editColumn(c, false, th.firstElementChild); }, '', 'xl-item'), btn('Delete column', () => { shut(); editColumn(c, true); }, '', 'xl-item danger'))];
    popup(th, c, el('strong', { textContent: heading(c) }), el('h4', { textContent: 'Sort' }), order(1, 'Sort A to Z'), order(-1, 'Sort Z to A'),
      el('h4', { textContent: 'Filter' }), query, list, ...edit,
      el('footer', {}, clear, btn('Done', shut, '', 'xl-done')));
  }
  function fields(anchor) {
    const list = el('div', { className: 'xl-list' });
    const paint = () => list.replaceChildren(...ordered().map((k) => {
      const row = tick(heading(k), !view().hidden.includes(k), (on) => {
        const hidden = view().hidden.filter((x) => x !== k);
        if (!on) { hidden.push(k); delete filters[k]; if (sort?.[0] === k) sort = null; }
        keep({ hidden }); draw();
      });
      return row;
    }));
    paint();
    popup(anchor, '#fields', el('strong', { textContent: 'Fields' }), list,
      el('footer', {}, btn('Reset layout', () => { keep({ order: [], hidden: [], widths: {} }); paint(); draw(); }, '', 'xl-clear'), btn('Done', shut, '', 'xl-done')));
  }
  // Tab-separated, so it pastes straight into Excel or Sheets.
  const safe = (v) => (/^[=+\-@]/.test(v) ? "'" + v : v);
  const table = () => [[...cols, 'Objects'], ...visible().map((r) => [...cols.map((c) => get(r.obj, c)), names(r).join('; ')])];
  function copy() { navigator.clipboard.writeText(table().map((l) => l.map((v) => safe(v).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n')); }
  // One canvas of everything a row links to.
  function preview(r) {
    const strokes = linked(r).flatMap((o) => o.strokes);
    if (!strokes.length) return el('td');
    const ink = ObjectPanel.thumb(strokes); ink.onclick = () => { const id = linked(r)[0].obj.id; close(); host.show(id); };
    return el('td', { className: 'c-mid' }, ink);
  }
  function draw() {
    const all = shown();
    const titles = el('tr', {}, el('th', { textContent: '#', className: 'c-num' }), ...all.map((c, i) => {
      const th = el('th', {});
      if (c === '#ink') th.append(el('span', { textContent: BUILT[c] }));
      else th.append(label(btn('', () => { if (!dragged) columnMenu(c, th); }, 'Sort and filter; drag to move', 'col'), c));
      movable(th, c);
      if (i < all.length - 1) sizable(th);
      return th;
    }), el('th', { className: 'c-del' }));
    head.replaceChildren(titles);
    head.parentElement.querySelector('colgroup').replaceChildren(...Array.from({ length: all.length + 2 }, () => el('col')));
    lists.replaceChildren(...cols.map((c, i) => el('datalist', { id: 'list-' + i }, ...[...new Set(rows.map((r) => get(r.obj, c)).filter(Boolean))].map((value) => el('option', { value })))));
    const line = (r, at) => {
      const tr = el('tr', {}, el('td', { className: 'c-num', textContent: at + 1 }),
        ...all.map((c) => (c === '#ink' ? preview(r) : el('td', {}, c === '#linked' ? links(r) : cell(r, c)))),
        el('td', { className: 'c-del' }, btn('Remove', () => { host.remove(r.obj.id); rows = rows.filter((x) => x !== r); seen = signature(); draw(); }, 'Delete this row; linked objects stay')));
      tr.dataset.id = r.obj.id;
      tr.classList.toggle('picked', picked.has(r.obj.id));
      tr.firstElementChild.title = 'Pick this row';
      tr.firstElementChild.onclick = () => { if (!picked.delete(r.obj.id)) picked.add(r.obj.id); tr.classList.toggle('picked', picked.has(r.obj.id)); };
      return tr;
    };
    const order = sort ? visible() : [];
    const more = el('tr', { className: 'blank' }, el('td', { colSpan: all.length + 2 }, btn('＋ Add row', addRow, '', 'add-row')));
    body.replaceChildren(...[...order, ...rows.filter((r) => !order.includes(r))].map(line), more);
    fit();
    apply();
  }

  // ---- actions on the picked rows (all listed rows when none is picked) ----
  function targets() {
    const list = visible(), chosen = list.filter((r) => picked.has(r.obj.id));
    return chosen.length ? chosen : list;
  }
  const targetObjects = () => [...new Set(targets().flatMap(linked))];
  function setHidden(hide) {
    for (const o of targetObjects()) host.put({ ...o.obj, hide });
    load();
  }
  // Moves the picked rows one place. A column sort becomes the saved order first.
  function reorder(step) {
    if (!rows.some((r) => picked.has(r.obj.id))) return host.ask('Click row numbers to pick the rows to move.', null);
    const list = sort ? visible() : [...rows];
    if (sort) { list.push(...rows.filter((r) => !list.includes(r))); sort = null; }
    const shownIds = new Set(visible().map((r) => r.obj.id));
    const at = list.map((r, i) => (shownIds.has(r.obj.id) ? i : -1)).filter((i) => i >= 0), view = at.map((i) => list[i]);
    const indexes = view.map((_, i) => i);
    if (step > 0) indexes.reverse();
    for (const i of indexes) {
      const j = i + step;
      if (picked.has(view[i].obj.id) && view[j] && !picked.has(view[j].obj.id)) [view[i], view[j]] = [view[j], view[i]];
    }
    at.forEach((i, k) => { list[i] = view[k]; });
    list.forEach((r, i) => { if (r.obj.n !== i + 1) { r.obj = { ...r.obj, n: i + 1 }; write(r.obj); } });
    rows = list; draw();
  }
  const quote = (v) => `"${safe(v).replace(/"/g, '""')}"`;
  function exportCsv() {
    host.deliver(new Blob(['\ufeff' + table().map((l) => l.map(quote).join(',')).join('\r\n')], { type: 'text/csv' }), 'InkNotes-sheet.csv');
  }
  function parse(text) {
    const out = [[]]; let v = '', quoted = false;
    text = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) { if (ch !== '"') v += ch; else if (text[i + 1] === '"') { v += ch; i++; } else quoted = false; }
      else if (ch === '"') quoted = true;
      else if (ch === ',' || ch === '\n') { out[out.length - 1].push(v); v = ''; if (ch === '\n') out.push([]); }
      else v += ch;
    }
    out[out.length - 1].push(v);
    return out;
  }
  // Adds the file's lines as new rows; "Linked" matches this page's objects by name.
  async function importCsv(file) {
    const [heads, ...lines] = parse(await file.text());
    const keys = heads.map((n) => (/^(objects|linked( objects)?)$/i.test(n.trim()) ? '#linked' : addColumn(n)));
    for (const line of lines.filter((l) => l.some((v) => v.trim()))) {
      grow(rows.length + 1);
      const r = rows[rows.length - 1];
      keys.forEach((c, i) => {
        const v = (line[i] || '').trim(); if (!c || !v) return;
        if (c !== '#linked') return save(r, c, v);
        const wanted = v.split(';').map((n) => n.trim());
        r.obj = { ...r.obj, links: objects.filter((o) => wanted.includes(o.obj.name)).map((o) => o.obj.id) }; write(r.obj);
      });
    }
    draw();
  }

  // Called on every editor change: reloads only when the page, its sheet or its objects changed.
  function sync() {
    if (box.hidden) return;
    const now = signature();
    if (now !== seen) { seen = now; load(); }
  }
  function close() {
    if (box.hidden) return;
    shut(); picked.clear(); document.activeElement?.blur(); box.hidden = true; document.body.classList.remove('sheetview'); search = ''; filters = {}; host.filter(null); host.closed();
  }
  function open() {
    box.hidden = false;
    find.value = search; document.body.classList.add('sheetview');
    load(); seen = signature();
  }
  let picker = null; // the hidden CSV file input
  // Listed under the top bar's import and export button.
  const transfer = () => [['Copy table (for Excel or Sheets)', copy], ['Import CSV…', () => picker.click()], ['Export CSV', exportCsv]];
  function init(h) {
    host = h;
    find.oninput = () => { search = find.value.trim().toLowerCase(); apply(); };
    const file = el('input', { type: 'file', accept: '.csv', hidden: true });
    picker = file;
    file.onchange = () => { if (file.files[0]) importCsv(file.files[0]); file.value = ''; };
    const icon = (name, label, run, text = '', className = '') => el('button', { type: 'button', title: label, ariaLabel: label, className, onclick: run, innerHTML: Icons.svg(name) + text });
    const seg = (label, ...kids) => { const s = el('div', { className: 'seg' }, ...kids); s.setAttribute('role', 'group'); s.setAttribute('aria-label', label); return s; };
    const add = icon('add', 'Add a column and choose its type', () => newColumn(add), 'Column');
    reset = icon('close', 'Clear search and filters', () => { search = find.value = ''; filters = {}; draw(); });
    reset.hidden = true;
    const choose = icon('list', 'Show or hide columns', () => fields(choose), 'Fields');
    const act = (text, title, run) => el('button', { type: 'button', textContent: text, title, ariaLabel: title, onclick: run });
    document.querySelector('.rrow[data-tab="sheet"]').append(
      seg('Rows', act('Show', 'Show these objects', () => setHidden(0)), act('Hide', 'Hide these objects', () => setHidden(1)),
        act('↑', 'Move picked rows up', () => reorder(-1)), act('↓', 'Move picked rows down', () => reorder(1))),
      seg('Table', icon('plus', 'Add a row', addRow, 'Add row', 'primary'), add, choose),
      seg('Find', find, count, reset),
      seg('Show on the page', icon('eyeOnly', 'Show only objects linked to the listed rows', only), icon('eye', 'Show all objects on the page', showAll)));
    const sheet = el('div', {}, el('table', {}, el('colgroup'), head, body));
    lists.hidden = true;
    box.append(sheet, lists, file);
    new ResizeObserver(fit).observe(sheet);
    document.getElementById('work').append(box); // over the page only; the bars and sidebar stay usable
    document.getElementById('stage').addEventListener('pointerdown', () => { if (box.contains(document.activeElement)) document.activeElement.blur(); });
  }
  const reload = () => { if (!box.hidden) load(); };
  return { init, transfer, open, close, sync, reload, get isOpen() { return !box.hidden; } };
})();
