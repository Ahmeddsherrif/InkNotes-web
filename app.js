// Notebooks, sections, pages, drag and drop, toolbar, saving and backup.
(async () => {
  const $ = (id) => document.getElementById(id);
  AppUpdate.init(() => flush());
  if (!window.desktop && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => Log.warn(`Offline copy not installed: ${e.message}`, 'app'));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const COLORS = ['#4f8cff', '#a071e8', '#3fb37f', '#e0699f', '#e5675f', '#d99a3d', '#2fb3bd'];
  const INK = ['#1b1b1f', '#ffffff', '#d62839', '#e8711a', '#f2c200', '#1b8a4b', '#1d6fd1', '#8a2be2', '#c7a6f0', '#755200', '#b84a0a', '#ff0066', '#ff66e0', '#ff52ac', '#74bfff', '#00749c', '#00506b', '#2f6000', '#cacaca', '#849398', 'rainbow'];
  const MARK = ['#ffe14d', '#7df08a', '#6fd6ff', '#ff8fc7', '#ffa94d'];
  const SIZES = { pen: [1, 1.5, 3, 5, 9, 14], hl: [8, 12, 20, 26, 32, 44], eraser: [8, 14, 30], text: [14, 16, 20, 24, 30, 40] };
  const PENS = [['pen', '#1b1b1f', 3], ['pen', '#ffffff', 1.5], ['pen', '#e8711a', 3], ['pen', '#d62839', 3], ['pen', '#1d6fd1', 3], ['pen', 'rainbow', 5], ['pen', '#1b8a4b', 3], ['hl', '#ffe14d', 20], ['pen', '#c7a6f0', 3]];

  // ---- data ----
  const newPage = (title = 'Untitled page') => ({ id: uid(), title, created: Date.now() });
  const newSection = (name, i = 0) => ({ id: uid(), name, color: COLORS[i % COLORS.length], template: 'blank', pages: [] });
  let tree = await Store.get('tree');
  if (!tree) {
    const page = { ...newPage('Welcome'), id: 'welcome-page' }, sec = { ...newSection('Quick notes'), id: 'welcome-section' };
    sec.pages.push(page);
    tree = { notebooks: [{ id: 'welcome-book', name: 'My notebook', open: true, sections: [sec] }], sel: { sec: sec.id, page: page.id }, finger: false };
    await Store.set('tree', tree);
    await Store.set('page:' + page.id, { template: 'blank', items: [{ id: 'welcome-text', t: 'text', x: 40, y: 140, size: 20, c: '#1b1b1f', s: 'Write with your pen. Pinch to zoom, two fingers to move.\nHold a page or section, then drag it to move it.' }] });
  }
  Inbox.ensure(tree);
  await Store.set('tree', tree);
  const sections = () => tree.notebooks.flatMap((n) => n.sections);
  // Closed notebooks are a choice of this device only: they are not shown, searched or downloaded.
  const openBooks = () => tree.notebooks.filter((n) => !tree.shut?.[n.id]);
  const openSections = () => openBooks().flatMap((n) => n.sections);
  const curSection = () => sections().find((s) => s.id === tree.sel.sec);
  const curBook = () => openBooks().find((n) => n.sections.some((x) => x.id === tree.sel.sec)) || openBooks().find((n) => n.id === tree.sel.nb) || openBooks()[0];
  const curPage = () => curSection()?.pages.find((p) => p.id === tree.sel.page);

  // ---- saving ----
  let dirty = null, timer = 0, chain = Promise.resolve(), openId = null, editing = null;
  let quick = null, capturing = false, started = false;
  const report = (e) => { Log.error('Saving failed: ' + (e?.stack || e), 'storage'); ask('Saving failed: ' + (e?.message || e) + '. Export a backup now.', null); };
  // Every storage job runs in turn, so a save and a sync never overwrite each other.
  const serial = (job) => { const done = chain.then(job); chain = done.catch(report); return done; };
  // Much faster than a JSON round trip: ink points are plain numbers, so a slice copies them.
  const copyPage = (data) => ({ ...data, items: data.items.map((s) => (s.p ? { ...s, p: s.p.slice() } : JSON.parse(JSON.stringify(s)))) });
  let since = 0; // oldest unsaved change
  function flush() {
    clearTimeout(timer); since = 0;
    if (dirty) {
      const [id, data] = dirty; dirty = null;
      data.items.forEach((s) => { s.id ||= uid(); });
      const copy = copyPage(data);
      const tpl = tree.templates?.find((t) => t.id === id);
      if (tpl) { tpl.edited = Date.now(); Library.forget(id); saveTree(); }
      serial(async () => { await Sync.trackPage(id, await Store.get('page:' + id), copy); await Store.set('page:' + id, copy); thumbStale(id, copy); Log.debug(`Saved page: ${copy.items.length} item(s)`, 'editor'); });
    }
    return chain;
  }
  const saveTree = () => { keepPrefs(); serial(async () => { await Store.set('tree', tree); await Sync.trackTree(tree); }); };
  Ink.hooks.change = () => { ObjectPanel.refresh(); dirty = [openId, Ink.page]; since ||= Date.now(); clearTimeout(timer); timer = setTimeout(idleFlush, Math.max(0, Math.min(2000, since + 20000 - Date.now()))); };
  Ink.hooks.draft = (data) => { dirty = [openId, data]; clearTimeout(timer); timer = setTimeout(flush, 500); };
  // Waits for a pause in writing, but never leaves work unsaved for much more than 20 seconds.
  function idleFlush() { if (Ink.busy || (Ink.writing && Date.now() - since < 20000)) timer = setTimeout(idleFlush, 400); else flush(); }
  addEventListener('pagehide', () => { Ink.finishText(); flush().then(Sync.flush); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { Ink.finishText(); flush().then(Sync.flush); window.desktop?.flush(); } });
  navigator.storage?.persist?.();

  const dateText = (t) => { // as OneNote on iPad prints it; the tab splits the date and time columns
    const d = new Date(t), part = (o) => d.toLocaleDateString('en-GB', o);
    return `${part({ weekday: 'long' })}, ${part({ day: 'numeric', month: 'long', year: 'numeric' })}\t${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
  };
  const headerOf = (p) => ({ title: p.title, date: dateText(p.created), editable: true });
  let loading = 0;
  async function openPage() {
    const n = ++loading, p = curPage();
    editing = null; $('tplbar').hidden = true;
    Ink.finishText(); flush();
    if (started && quick && quick.id !== p?.id) settleQuick();
    $('empty').hidden = !!p;
    $('empty').textContent = openBooks().length ? 'Add a section, then a page.' : 'All notebooks are closed. Open one from More Notebooks.';
    await serial(async () => {
      const data = p && ((await Store.get('page:' + p.id)) || { ...(await Library.fresh(curSection().template)), items: [] });
      if (n !== loading) return;
      flush(); // ink drawn while this page was loading stays with the old one
      openId = p?.id || null;
      if (p) remember(p.id);
      if (p) Log.debug(`Opened page “${p.title}” · ${data.items.length} item(s)`, 'editor');
      Ink.load(data || null, p && headerOf(p));
      ObjectPanel.refresh(true);
    });
  }

  Ink.hooks.header = (kind, box) => {
    const id = openId, find = () => sections().flatMap((x) => x.pages).find((p) => p.id === id), p = find();
    if (!p || editing || (kind === 'title' && Inbox.isAuto(p.title))) return;
    HeaderEdit.open(kind, box, p, (key, value) => {
      const now = find(); // a sync may have rebuilt the tree meanwhile
      if (!now || now[key] === value) return;
      Log.audit(key === 'title' ? `Renamed “${now.title}” to “${value}”` : `Changed the date of “${now.title}”`);
      now[key] = value; saveTree(); renderLists();
      if (openId === id) Ink.header(headerOf(now));
    });
  };

  // ---- thumbnails and recent notes ----
  const thumbs = new Map(), previews = new Map(), RECENTS = 'inknotes.recentPages';
  let recentView = false;
  const recentIds = () => { try { return JSON.parse(localStorage.getItem(RECENTS)) || []; } catch { return []; } };
  function remember(id) {
    if (recentView) return; // the list must not reorder while it is being used
    try { localStorage.setItem(RECENTS, JSON.stringify([id, ...recentIds().filter((x) => x !== id)].slice(0, 20))); } catch { /* private mode */ }
  }
  // The one line of typed text shown under a page's title.
  async function drawPreview(note) {
    const id = note.dataset.page;
    if (!previews.has(id)) {
      const data = await Store.get('page:' + id);
      previews.set(id, previewOf(data));
    }
    note.textContent = previews.get(id) || 'No additional text';
  }
  const watcher = new IntersectionObserver((list) => list.forEach((e) => { if (e.isIntersecting) { watcher.unobserve(e.target); drawPreview(e.target); } }));
  const previewOf = (data) => (data?.items || []).filter((s) => s.t === 'text').map((s) => s.s).join(' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  function thumbStale(id, data) { // with the saved data at hand, the page is not read back from storage
    if (data) previews.set(id, previewOf(data)); else previews.delete(id);
    document.querySelectorAll(`em[data-page="${CSS.escape(id)}"]`).forEach(drawPreview);
  }

  // ---- dialogs and menus ----
  function ask(message, value) { // value: string = text input, null = confirmation
    const d = $('dlg'), input = d.querySelector('input');
    d.querySelector('p').textContent = message;
    input.hidden = value === null; input.value = value || '';
    d.returnValue = ''; if (!d.open) d.showModal();
    if (value !== null) input.select();
    return new Promise((ok) => d.addEventListener('close', () => ok(d.returnValue === 'ok' ? (value === null ? true : input.value.trim()) : null), { once: true }));
  }
  $('dlg').querySelector('input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('dlg').close('ok'); }
  });
  const menu = Ctx.show;
  addEventListener('pointerdown', (e) => { if (!$('menu').contains(e.target)) Ctx.close(); }, true);

  // ---- lists ----
  // One bar per list. Page entries are [page, section]; the others start with the record.
  const bar = (id, host, noun, more = {}) => ListBar({ id, before: $(host), noun, get: (e) => e[0], name: (o) => o.name || o.title || '', onChange: () => renderLists(), actions: [['Manage labels…', () => document.querySelector('[data-rtab="manager"]').click()]], ...more });
  const bars = {
    book: bar('books', 'recentBtn', 'notebooks'), // above Recent notes, level with the other headers
    section: bar('sections', 'tabs', 'sections'),
    page: bar('pages', 'pageList', 'pages', { labels: ([p, x]) => [...new Set(labelsOf(x, p))] })
  };
  const hue = (name) => [...name].reduce((n, c) => (n * 31 + c.codePointAt(0)) % 360, 7);
  // A page also matches the labels of its section, section groups and notebook.
  const labelsOf = (x, p) => { const nb = tree.notebooks.find((n) => n.sections.includes(x)); return [nb, ...groupPath(nb, x.group), x, p].flatMap((o) => o?.labels || []); };
  const usedLabels = () => Meta.split(openBooks().flatMap((n) => [n, ...groupsOf(n), ...n.sections, ...n.sections.flatMap((x) => x.pages)]).flatMap((o) => o.labels || []).join('\n')).sort((a, b) => a.localeCompare(b));
  const relist = () => { saveTree(); renderLists(); };
  function editLabels(kind, id) {
    const obj = locate(kind, id)?.obj;
    if (!obj) return;
    const name = obj.name || obj.title;
    Meta.pick({ title: `Labels for ${name}`, selected: obj.labels || [], onChange: (labels) => {
      const now = locate(kind, id)?.obj; // a sync may have rebuilt the tree meanwhile
      if (!now) return;
      now.labels = labels; Log.audit(`Changed the labels of “${name}”`); relist();
    } });
  }
  // Notebooks, sections and pages are the same kind of node. Only what differs is listed here.
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  // Columns: 3 = notebooks, sections and pages; 2 = notebooks folded away.
  const fly = (depth) => { $('nav').dataset.depth = depth; };
  const LEVELS = {
    book: { footer: true, host: 'bookList', key: 'name', label: 'Notebook', icon: 'book', sub: (n) => plural(n.sections.length, 'section'),
      selected: (n) => n.id === tree.sel.nb, open: (n) => { recentView = false; openSection(n, n.sections[0]); }, add: () => addBook(),
      decorate: (el, n) => el.style.setProperty('--c', COLORS[hue(n.id) % COLORS.length]) },
    section: { footer: true, host: 'tabs', key: 'name', label: 'Section', icon: 'section', sub: (x) => plural(x.pages.length, 'page'),
      selected: (x) => x.id === tree.sel.sec, open: (x, nb) => openSection(nb, x), add: () => addSection(curBook()),
      decorate: (el, x) => el.style.setProperty('--c', x.color) },
    page: { footer: true, host: 'pageList', key: 'title', label: 'Page', icon: 'page',
      sub: (p, sec) => (bars.page.filtering() || recentView ? sec.name : ''),
      selected: (p) => p.id === tree.sel.page, add: () => addPage(),
      open: (p, sec) => {
        tree.sel = { nb: tree.sel.nb, sec: sec.id, page: p.id }; relist(); openPage(); ObjectPanel.reveal();
        if (ObjectPanel.isOpen && innerWidth > 600 && innerWidth < 1100) fly(2); // room for the page
      },
      decorate: pageExtras }
  };
  LEVELS.group = { host: 'tabs', key: 'name', label: 'Section group', icon: 'folder', selected: () => false, add: () => addGroup(curBook()),
    sub: (g, nb) => plural(nb.sections.filter((x) => x.group === g.id).length, 'section'),
    open: (g) => { const c = (tree.closed ||= {}); if (c[g.id]) delete c[g.id]; else c[g.id] = 1; relist(); },
    decorate: (el, g) => {
      el.classList.toggle('closed', !!tree.closed?.[g.id]);
      el.setAttribute('aria-expanded', !tree.closed?.[g.id]);
      el.insertAdjacentHTML('afterbegin', '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>');
    } };
  // Section groups nest like OneNote. Sections stay in one flat list per notebook and point at their group.
  const groupsOf = (nb) => nb?.groups || [];
  // The chain of groups from the notebook down to this one; empty when it is missing or loops.
  function groupPath(nb, gid) {
    const out = [], seen = new Set();
    while (gid) {
      const g = groupsOf(nb).find((x) => x.id === gid);
      if (!g || seen.has(gid)) return [];
      seen.add(gid); out.unshift(g); gid = g.group;
    }
    return out;
  }
  const groupOf = (nb, item) => groupPath(nb, item.group).at(-1)?.id || '';
  const setGroup = (item, gid) => { if (gid || item.group !== undefined) item.group = gid || ''; };
  function subtree(nb, gid) {
    const groups = groupsOf(nb).filter((g) => groupPath(nb, g.id).some((c) => c.id === gid));
    const ids = new Set(groups.map((g) => g.id));
    return { groups, sections: nb.sections.filter((x) => ids.has(x.group)) };
  }
  function outline(nb, gid = '', depth = 0) {
    return [
      ...(nb?.sections || []).filter((x) => groupOf(nb, x) === gid).map((x) => [x, nb, 'section', depth]),
      ...groupsOf(nb).filter((g) => (groupPath(nb, g.id).at(-2)?.id || '') === gid && groupPath(nb, g.id).length)
        .flatMap((g) => [[g, nb, 'group', depth], ...(tree.closed?.[g.id] ? [] : outline(nb, g.id, depth + 1))])
    ];
  }
  function addGroup(nb, parent = '') {
    if (!nb) return;
    const name = freeName(groupsOf(nb).filter((g) => (g.group || '') === parent), 'New section group');
    const g = { id: uid(), name }; setGroup(g, parent); (nb.groups ||= []).push(g);
    if (tree.closed) delete tree.closed[parent];
    Log.audit(`Created section group “${name}”`); relist();
  }
  // In Basket pages keep their order and carry no pins or labels.
  const inBasket = (id) => !!sections().find((x) => x.id === Inbox.SECTION)?.pages.some((p) => p.id === id);
  let shownPage = null;
  // A card is title, preview text and quick actions; the rest is in its right-click / long-press menu.
  function pageExtras(el, p) {
    el.classList.add('card'); el.title = p.title; el.querySelector(':scope > .dots').remove();
    const line = el.querySelector('small'), note = document.createElement('em');
    note.dataset.page = p.id; note.textContent = previews.get(p.id) || 'No additional text'; line.prepend(note);
    const bar = RowKit.tray({
      noun: 'page', pinned: p.pin,
      pin: inBasket(p.id) ? null : () => { p.pin = p.pin ? 0 : 1; saveTree(); renderLists(); },
      move: () => movePicker('page', [p.id]),
      copy: () => duplicate(p.id),
      trash: { title: 'Move page to trash', run: () => remove('page', p.id) }
    });
    el.append(bar); watcher.observe(note);
  }
  function row(kind, obj, parent) {
    const level = LEVELS[kind], el = document.createElement('div');
    el.className = `item ${kind}`; el.dataset.kind = kind; el.dataset.id = obj.id;
    el.classList.toggle('sel', level.selected(obj));
    const inbox = obj.id === Inbox.BOOK; // the permanent notebook looks different from the rest
    el.classList.toggle('inbox', inbox);
    el.innerHTML = Icons.svg(inbox ? 'inbox' : level.icon);
    const span = document.createElement('span'); span.textContent = obj[level.key];
    const small = document.createElement('small'); small.textContent = level.sub(obj, parent); span.append(small);
    const dots = document.createElement('button'); dots.className = 'dots'; dots.textContent = '⋯';
    dots.onclick = (e) => { e.stopPropagation(); const r = dots.getBoundingClientRect(); itemMenu(kind, obj.id, r.left, r.bottom); };
    el.append(span, dots);
    if (obj.labels?.length && !(kind === 'page' && inBasket(obj.id))) { const box = document.createElement('div'); box.className = 'chips'; box.append(...obj.labels.map((l) => Meta.chip(l))); span.append(box); }
    level.decorate?.(el, obj);
    el.onclick = (e) => {
      if (pickClick(e, kind, obj.id)) return;
      if (e.detail === 2) rename(obj, level.key); else level.open(obj, parent); // second click renames
    };
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!drag) rowMenu(kind, obj.id, e.clientX, e.clientY); });
    draggable(el);
    return el;
  }
  // One list for any level: its nodes, then the ghost "new" button.
  function renderLevel(kind, entries, canAdd = true, more = []) {
    const level = LEVELS[kind];
    const ghost = (k) => { const b = document.createElement('button'); b.className = 'plus'; b.textContent = b.title = `+ New ${LEVELS[k].label.toLowerCase()}`; b.onclick = LEVELS[k].add; return b; };
    $(level.host).replaceChildren(...entries.map((entry) => {
      if (entry.head) return Object.assign(document.createElement('h6'), { className: 'list-group', textContent: entry.head });
      const [obj, parent, k = kind, depth = 0] = entry;
      const el = row(k, obj, parent); el.style.setProperty('--depth', depth); return el;
    }), ...(canAdd && !level.footer ? [kind, ...more].map(ghost) : []));
  }
  const freeName = (list, base) => {
    const names = new Set(list.map((x) => x.name));
    let name = base;
    for (let i = 2; names.has(name); i++) name = `${base} ${i}`;
    return name;
  };
  // Shows a notebook's first section and page.
  function openSection(nb, sec) {
    tree.sel = { nb: nb?.id, sec: sec?.id, page: sec?.pages[0]?.id };
    saveTree(); renderLists(); openPage();
  }
  function renderLists() {
    Manager.refresh();
    Inbox.arrange(tree);
    $('trashBtn').textContent = `Trash (${(tree.bin || []).length})`;
    document.body.classList.toggle('recent', recentView);
    $('recentBtn').classList.toggle('on', recentView);
    Trash.refresh();
    const nb = curBook(), sec = curSection();
    tree.sel.nb = nb?.id;
    // A searched, sorted or grouped list is shown with group headings; otherwise the stored order.
    const listed = ({ groups }) => groups.flatMap(([title, list]) => [...(title ? [{ head: title }] : []), ...list]);
    const books = openBooks().map((n) => [n]), shownBooks = bars.book.apply(books);
    shown.book = listed(shownBooks).filter((x) => !x.head).map(([n]) => n.id);
    renderLevel('book', listed(shownBooks));
    const moreBooks = document.createElement('button'); moreBooks.type = 'button'; moreBooks.id = 'moreBooks'; moreBooks.className = 'plus';
    moreBooks.textContent = 'More Notebooks'; moreBooks.onclick = showMore; $('bookList').append(moreBooks);
    const shownSections = bars.section.apply((nb?.sections || []).map((x) => [x, nb]));
    const sectionRows = bars.section.arranged ? listed(shownSections) : outline(nb);
    shown.section = sectionRows.filter((x) => !x.head && (x[2] || 'section') === 'section').map(([x]) => x.id);
    renderLevel('section', sectionRows, !!nb, ['group']);
    $('colTitle').textContent = recentView ? 'Recent notes' : nb?.name || '';
    const ids = recentIds(), every = openSections().flatMap((x) => x.pages.map((p) => [p, x]));
    const source = recentView ? ids.map((id) => every.find(([p]) => p.id === id)).filter(Boolean)
      : (bars.page.filtering() ? (nb?.sections || []) : [sec].filter(Boolean)).flatMap((x) => x.pages.map((p) => [p, x]));
    const fixed = !recentView && sec?.id === Inbox.SECTION;
    const shownPages = bars.page.apply(fixed ? sec.pages.map((p) => [p, sec]) : source, fixed);
    $('pageCount').textContent = shownPages.found.length;
    if (!bars.page.arranged && !recentView && !fixed) {
      const all = shownPages.groups.flatMap(([, list]) => list), pinned = all.filter(([p]) => p.pin);
      if (pinned.length) shownPages.groups = [['Pinned', pinned], ['Pages', all.filter(([p]) => !p.pin)]].filter(([, list]) => list.length);
    }
    shown.page = listed(shownPages).filter((x) => !x.head).map(([p]) => p.id);
    if (!drag) for (const id of picked) if (!shown[pickKind].includes(id)) picked.delete(id);
    renderLevel('page', listed(shownPages), !!sec);
    paintPicked();
    if (shownPage !== tree.sel.page) { shownPage = tree.sel.page; $('pageList').querySelector('.item.sel')?.scrollIntoView({ block: 'nearest' }); }
    windowTitle();
  }
  function windowTitle() { const p = curPage(); document.title = p ? `${p.title}  -  Ink Notes` : 'Ink Notes'; $('winTitle').textContent = curBook()?.name || 'Ink Notes'; }

  // Finds an item and the list that holds it.
  function locate(kind, id) {
    const lists = kind === 'book' ? [[null, tree.notebooks]] : kind === 'group' ? tree.notebooks.map((n) => [n, groupsOf(n)]) : kind === 'section' ? tree.notebooks.map((n) => [n, n.sections]) : sections().map((s) => [s, s.pages]);
    for (const [parent, list] of lists) {
      const i = list.findIndex((o) => o.id === id);
      if (i > -1) return { parent, list, i, obj: list[i] };
    }
  }
  async function rename(old, key) {
    if (Inbox.locked(old.id) || (key === 'title' && Inbox.isAuto(old.title))) return;
    const name = await InlineRename(document.querySelector(`#nav .item[data-id="${CSS.escape(old.id)}"] span`), old[key]);
    const obj = [...tree.notebooks, ...tree.notebooks.flatMap(groupsOf), ...sections(), ...sections().flatMap((x) => x.pages)].find((o) => o.id === old.id);
    if (!name || !obj || (key === 'title' && Inbox.isAuto(name))) return; // automatic names are never typed
    Log.audit(`Renamed “${obj[key]}” to “${name}”`); obj[key] = name; saveTree(); renderLists(); windowTitle();
    const p = curPage(); if (p && !editing) Ink.header(headerOf(p));
  }
  // Keeps the selection pointing at something that exists.
  function reselect() {
    Inbox.ensure(tree);
    const sec = curSection() || curBook()?.sections[0];
    const page = sec?.pages.find((p) => p.id === tree.sel.page) || sec?.pages[0];
    const changed = page?.id !== tree.sel.page;
    tree.sel = { nb: curBook()?.id, sec: sec?.id, page: page?.id };
    saveTree(); renderLists(); if (changed) openPage();
  }
  // ---- trash ----
  // Trashed items leave the live tree but keep their ink, and sync like everything else.
  // Takes a live item out of the tree into the trash and returns its entry.
  function take(kind, id) {
    const at = locate(kind, id);
    if (!at || Inbox.locked(id)) return;
    const from = kind === 'book' ? undefined : at.parent.id;
    let item = at.obj;
    if (kind === 'group') {
      const inside = subtree(at.parent, id);
      item = { ...at.obj, groups: inside.groups.filter((g) => g.id !== id), sections: inside.sections };
      at.parent.sections = at.parent.sections.filter((x) => !inside.sections.includes(x));
      at.parent.groups = at.parent.groups.filter((x) => !inside.groups.includes(x));
    } else at.list.splice(at.i, 1);
    delete item.trash;
    const entry = { kind, from, at: Date.now(), order: at.i, item };
    (tree.bin ||= []).unshift(entry);
    return entry;
  }
  const titled = (item) => `“${item.name || item.title}”`;
  // Puts just-trashed items back where they were, last removed first.
  function offerUndo(text, entries, sel) {
    const ids = entries.map((e) => e.item.id).reverse();
    Undo.show(text, () => {
      const open = tree.sel.page;
      for (const id of ids) {
        const entry = (tree.bin || []).find((e) => e.item.id === id);
        if (!entry) continue; // already restored, or deleted forever
        restore(entry);
        const at = entry.kind !== 'group' && locate(entry.kind, id);
        if (at) at.list.splice(entry.order, 0, ...at.list.splice(at.i, 1));
      }
      tree.sel = { ...sel }; reselect(); saveTree(); renderLists();
      if (tree.sel.page !== open) openPage();
    });
  }
  function remove(kind, id) {
    const sel = { ...tree.sel }, entry = take(kind, id);
    if (!entry) return;
    Log.audit(`Moved ${LEVELS[kind].label.toLowerCase()} ${titled(entry.item)} to the trash`);
    reselect();
    offerUndo(`Deleted ${titled(entry.item)}`, [entry], sel);
  }
  function restore(entry) {
    const { kind, from, item } = entry;
    tree.bin.splice(tree.bin.indexOf(entry), 1);
    item.trash = 0;
    if (kind === 'book') tree.notebooks.push(item);
    else if (kind === 'page') (locate('section', from)?.obj || lostSection(lostBook())).pages.push(item);
    else {
      const nb = locate('book', from)?.obj || lostBook();
      if (item.group && !groupsOf(nb).some((g) => g.id === item.group)) item.group = ''; // its group is gone or still trashed
      if (kind === 'section') nb.sections.push(item);
      else {
        const { groups, sections: inside, ...group } = item; // the group and what it held
        group.trash = 0; (nb.groups ||= []).push(group, ...groups); nb.sections.push(...inside);
      }
    }
    Log.audit(`Restored “${item.name || item.title}” from the trash`);
    saveTree(); renderLists();
  }
  const pagesIn = (e) => (e.kind === 'page' ? [e.item] : e.kind === 'section' ? e.item.pages : e.item.sections.flatMap((s) => s.pages));
  const idsIn = (e) => [e.item.id, ...(e.item.groups || []).map((g) => g.id), ...(e.item.sections || []).flatMap((s) => [s.id, ...s.pages.map((p) => p.id)]), ...(e.item.pages || []).map((p) => p.id)];
  // Permanent: removed here, on Drive and on every other device.
  async function purge(entries) { // the trash view has already asked
    if (!entries.length) return;
    await flush();
    const doomed = new Set(entries), ids = new Set(entries.flatMap(idsIn));
    for (let more = true; more;) { // things trashed earlier out of a doomed item go with it
      more = false;
      for (const e of tree.bin || []) if (!doomed.has(e) && ids.has(e.from)) { doomed.add(e); idsIn(e).forEach((id) => ids.add(id)); more = true; }
    }
    const pages = [...doomed].flatMap(pagesIn).map((p) => p.id);
    tree.bin = (tree.bin || []).filter((e) => !doomed.has(e));
    Log.audit(`Permanently deleted ${doomed.size} item(s) from the trash`);
    serial(async () => { await Sync.remove([...ids]); await Store.del(pages.map((p) => 'page:' + p)); });
    saveTree(); renderLists();
  }
  // Takes something out of a trashed container and gives it its own trash entry.
  function lift(kind, id, parentId) {
    for (const entry of tree.bin || []) {
      const held = entry.item.sections || (entry.kind === 'section' ? [entry.item] : []);
      for (const list of kind === 'section' ? [entry.item.sections || []] : held.map((x) => x.pages)) {
        const i = list.findIndex((o) => o.id === id);
        if (i < 0) continue;
        const own = { kind, from: parentId, at: entry.at, order: i, item: list.splice(i, 1)[0] };
        tree.bin.unshift(own);
        return own;
      }
    }
  }
  function showTrash() {
    picked.clear(); paintPicked();
    Trash.open({
      bin: () => tree.bin || [], live: () => tree.notebooks, ask, lift, date: dateText,
      restore: (entries) => {
        const marks = entries.map((e) => ({ kind: e.kind, id: e.item.id, from: e.from, at: e.at, order: e.order })).reverse();
        const text = entries.length === 1 ? titled(entries[0].item) : `${entries.length} items`;
        entries.forEach(restore); reselect();
        if (marks.length) Undo.show(`Restored ${text}`, () => {
          for (const { kind, id, ...was } of marks) { const entry = take(kind, id); if (entry) Object.assign(entry, was); }
          reselect(); saveTree(); renderLists();
        });
      },
      purge
    });
  }
  async function duplicate(id) {
    await flush();
    const at = locate('page', id), copy = { ...at.obj, id: uid(), title: inBasket(id) ? Inbox.nextTitle(tree) : Inbox.isAuto(at.obj.title) ? 'Untitled page' : at.obj.title, created: Date.now() };
    const data = await Store.get('page:' + id);
    if (data) {
      await Store.set('page:' + copy.id, { ...data, items: Ink.remap(data.items, uid) });
    }
    at.list.splice(at.i + 1, 0, copy); Log.audit(`Duplicated page “${at.obj.title}”`); saveTree(); renderLists();
  }
  async function addSection(nb, group = '') {
    nb = tree.notebooks.find((n) => n.id === nb.id);
    if (!nb) return;
    const name = freeName(nb.sections.filter((x) => groupOf(nb, x) === group), 'New section');
    const sec = newSection(name, sections().length); setGroup(sec, group); if (tree.closed) delete tree.closed[group]; nb.sections.push(sec); nb.open = true; Log.audit(`Created section “${name}”`);
    tree.sel = { nb: nb.id, sec: sec.id }; addPage();
  }
  function itemMenu(kind, id, x, y) {
    const { obj, list, i, parent } = locate(kind, id), key = kind === 'page' ? 'title' : 'name', label = LEVELS[kind].label;
    const peers = kind === 'section' || kind === 'group' ? list.filter((o) => groupOf(parent, o) === groupOf(parent, obj)) : kind === 'book' ? openBooks() : kind === 'page' ? list.filter((o) => !o.pin === !obj.pin) : list, at = peers.indexOf(obj);
    const shiftBy = (d) => {
      if (kind !== 'group') return moveItem(kind, id, kind, peers[at + d].id, d > 0);
      const a = list.indexOf(obj), b = list.indexOf(peers[at + d]); [list[a], list[b]] = [list[b], list[a]]; relist();
    };
    const e = [[label], ['Open', () => { if (kind === 'group') LEVELS.group.open(obj); else if (kind === 'book') openSection(obj, obj.sections[0]); else if (kind === 'section') openSection(parent, obj); else { tree.sel.page = id; saveTree(); renderLists(); openPage(); } }],
      ['Rename', () => rename(obj, key)], ['Copy name', () => navigator.clipboard.writeText(obj[key])], ['Labels…', () => editLabels(kind, id)]];
    if (pickable(kind, id)) e.push(['Select', () => selectOne(kind, id)]);
    if (kind === 'group') e.push(['New section here', () => addSection(parent, id)], ['New section group here', () => addGroup(parent, id)]);
    if (kind === 'book') e.push(['New section', () => addSection(obj)], ['New section group', () => addGroup(obj)], ['New notebook', addBook], ['Close notebook', () => closeBook(id)]);
    if (kind === 'section') e.push(['New page here', () => { openSection(parent, obj); addPage(); }], ['Templates for this section…', () => { openSection(parent, obj); Library.open(); }],
      ['Export as PDF', () => { openSection(parent, obj); exportPdf('section'); }], ['Colour'], { colors: COLORS, current: obj.color, pick: (c) => { obj.color = c; saveTree(); renderLists(); } });
    if (kind === 'page') e.push([obj.pin ? 'Unpin page' : 'Pin page', () => { obj.pin = obj.pin ? 0 : 1; relist(); }], ['New page', () => addPage()], ['Duplicate', () => duplicate(id)]);
    const pickThis = () => { if (kind === 'book') openSection(obj, obj.sections[0]); else if (kind === 'section') openSection(parent, obj); else { tree.sel = { sec: parent.id, page: id }; reselect(); openPage(); } };
    e.push(['OneNote'], ['Send to OneNote', () => { pickThis(); OneNote.exportNotes(kind); }], [kind === 'book' ? 'Save as .onepkg file…' : 'Save as .one file…', () => { pickThis(); OneNote.exportNotes(kind, true); }]);
    e.push(['Arrange'], ['Move up', () => shiftBy(-1), { off: at < 1 }], ['Move down', () => shiftBy(1), { off: at === peers.length - 1 }]);
    e.push(['Move to…', () => movePicker(kind, [id])]);
    if (kind === 'book') e.pop(); // notebooks never go inside anything
    e.push(['Danger'], [`Move ${label.toLowerCase()} to trash`, () => remove(kind, id), { danger: true }]);
    const basket = kind === 'page' && parent.id === Inbox.SECTION;
    if (kind === 'page') {
      const pick = (t) => e.find((x) => x[0] === t), line = [' '];
      e.splice(0, e.length, ...['Open', 'Rename', obj.pin ? 'Unpin page' : 'Pin page', 'Labels…'].map(pick), line,
        ...['New page', 'Duplicate', 'Copy name', 'Select'].map(pick), line,
        ...['Move to…', 'Move up', 'Move down'].map(pick), line,
        ['Export as PDF', () => { pickThis(); exportPdf('page'); }], ...['Send to OneNote', 'Save as .one file…'].map(pick), line,
        pick('Move page to trash'));
    }
    // Inbox and In Basket stay put, and automatic page names cannot be changed.
    const fixed = Inbox.locked(id), barred = (t) => (t === 'Rename' && (fixed || (kind === 'page' && Inbox.isAuto(obj.title)))) || (fixed && /^(Close notebook|Move |Move$|Danger|Arrange)/.test(t));
    const sorted = (t) => basket && /^(Labels|Pin page|Unpin page|Arrange|Move up|Move down)/.test(t);
    const allowed = (entry) => !!entry && !barred(String(entry[0] || '')) && !sorted(String(entry[0] || ''));
    menu(x, y, e.filter(allowed));
  }

  // "Move to": every open notebook as a tree, with the same icons as the sidebar.
  // Pages go into sections; sections and section groups go into notebooks or section groups.
  function movePicker(kind, ids) {
    const things = kind === 'object';
    if (!things) ids = ids.filter((id) => !Inbox.locked(id) && locate(kind, id));
    if (!ids.length || (things && !openId)) return;
    const found = things ? [] : ids.map((id) => locate(kind, id));
    const homes = new Set(things ? [openId] : found.map((f) => (kind === 'page' ? f.parent.id : groupOf(f.parent, f.obj) || f.parent.id)));
    const own = new Set(kind === 'group' ? found.flatMap((f) => subtree(f.parent, f.obj.id).groups.map((g) => g.id)) : []);
    const node = (type, obj, nb, kids, sec) => ({ type, obj, nb, kids, sec, name: obj.name ?? obj.title });
    const pagesOf = (nb, sec) => [node('new', { id: `${sec.id}:new`, name: 'New page' }, nb, [], sec), ...sec.pages.map((p) => node('page', p, nb, [], sec))];
    const inside = (nb, gid) => [
      ...(kind === 'page' || things ? nb.sections.filter((x) => groupOf(nb, x) === gid).map((x) => node('section', x, nb, things ? pagesOf(nb, x) : [])) : []),
      ...groupsOf(nb).filter((g) => !own.has(g.id) && groupPath(nb, g.id).length && groupOf(nb, g) === gid).map((g) => node('group', g, nb, inside(nb, g.id)))
    ];
    const roots = openBooks().map((nb) => node('book', nb, nb, inside(nb, '')));
    // Start open along the way to where the item is now.
    const open = new Set();
    const reveal = (n) => { const hit = n.kids.map(reveal).includes(true) || homes.has(n.obj.id); if (hit) open.add(n.obj.id); return hit; };
    roots.forEach(reveal);
    const make = (tag, props) => Object.assign(document.createElement(tag), props);
    const box = make('dialog', { className: 'mover' });
    const name = found[0]?.obj.name ?? found[0]?.obj.title;
    const head = make('h3', { textContent: things ? `Move ${ids.length > 1 ? `${ids.length} objects` : 'object'}` : ids.length > 1 ? `Move ${word(kind, ids.length)}` : `Move “${name}”` });
    const find = make('input', { type: 'search', placeholder: things ? 'Find a page or section' : kind === 'page' ? 'Find a section' : 'Find a notebook or group' });
    const list = make('div', { className: 'mv-list' });
    const cancel = make('button', { type: 'button', className: 'mv-cancel', textContent: 'Cancel', onclick: () => box.close() });
    const go = (n) => {
      box.close();
      const to = n.obj.id;
      if (things) return moveObjects(ids, n.sec, n.type === 'page' ? n.obj : undefined);
      if (kind === 'page') return ids.length > 1 ? placePages(ids, to) : moveItem('page', ids[0], 'section', to);
      if (kind === 'section' && ids.length > 1) return placeSections(ids, n.nb.id, n.type === 'group' ? to : '');
      moveItem(kind, ids[0], n.type, to);
    };
    const canTake = (n) => (things ? n.type === 'page' || n.type === 'new' : kind === 'page' ? n.type === 'section' : true);
    function draw() {
      const q = find.value.trim().toLowerCase(), rows = [];
      const matches = (n) => !q || n.name.toLowerCase().includes(q) || n.kids.some(matches);
      const walk = (n, depth, all) => {
        if (!all && !matches(n)) return;
        const here = homes.size === 1 && homes.has(n.obj.id), shown = q ? true : open.has(n.obj.id);
        const flip = () => { if (open.has(n.obj.id)) open.delete(n.obj.id); else open.add(n.obj.id); draw(); };
        const line = make('div', { className: 'mv-line' });
        line.style.setProperty('--depth', depth);
        const chev = make('button', { type: 'button', className: `mv-chev${shown ? ' open' : ''}`, disabled: !n.kids.length, title: shown ? 'Collapse' : 'Expand', onclick: flip });
        if (n.kids.length) chev.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>';
        const takes = canTake(n);
        const b = make('button', { type: 'button', className: 'mv-row', disabled: takes ? here && !things : !n.kids.length, onclick: takes ? () => go(n) : flip });
        b.innerHTML = Icons.svg(n.obj.id === Inbox.BOOK ? 'inbox' : LEVELS[n.type === 'new' ? 'page' : n.type].icon);
        if (n.type === 'section' && n.obj.color) b.firstElementChild.style.color = n.obj.color;
        b.append(make('span', { textContent: n.name }));
        if (here) b.append(make('em', { textContent: things ? 'Move to bottom' : 'Current' }));
        if (takes && (!here || things)) b.dataset.target = '1';
        line.append(chev, b); rows.push(line);
        if (shown) n.kids.forEach((k) => walk(k, depth + 1, all || (!!q && n.name.toLowerCase().includes(q))));
      };
      roots.forEach((n) => walk(n, 0, false));
      list.replaceChildren(...(rows.length ? rows : [make('p', { textContent: 'Nothing matches.' })]));
    }
    find.oninput = draw;
    find.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); list.querySelector('[data-target]')?.click(); } };
    box.onclose = () => box.remove();
    box.onclick = (e) => { if (e.target === box) box.close(); };
    const body = make('div', { className: 'mv-body' });
    body.append(head, find, list, cancel); box.append(body);
    document.body.append(box); draw(); box.showModal();
  }

  // Moves an item before or after a sibling, or into a container.
  function moveItem(kind, id, targetKind, targetId, after) {
    if (id === targetId || Inbox.locked(id)) return;
    const from = locate(kind, id);
    if (kind === 'section' || kind === 'group') {
      const to = locate(targetKind, targetId), nb = targetKind === 'book' ? to.obj : to.parent;
      const gid = targetKind === 'group' ? targetId : targetKind === 'section' ? groupOf(nb, to.obj) : '';
      const moving = kind === 'group' ? subtree(from.parent, id) : { groups: [], sections: [from.obj] };
      if (moving.groups.some((g) => g.id === gid)) return; // a group cannot go inside itself
      Log.audit(`Moved ${LEVELS[kind].label.toLowerCase()} “${from.obj.name}”`);
      if (nb !== from.parent || targetKind === 'section') {
        from.parent.sections = from.parent.sections.filter((x) => !moving.sections.includes(x));
        if (moving.groups.length) from.parent.groups = from.parent.groups.filter((x) => !moving.groups.includes(x));
        const spot = targetKind === 'section' ? nb.sections.indexOf(to.obj) + (after ? 1 : 0) : nb.sections.length;
        nb.sections.splice(spot, 0, ...moving.sections);
        if (moving.groups.length) (nb.groups ||= []).push(...moving.groups);
      }
      setGroup(from.obj, gid);
      return reselect();
    }
    Log.audit(`Moved ${kind} “${from.obj.name || from.obj.title}”`);
    if (kind === targetKind) {
      from.list.splice(from.i, 1);
      const to = locate(kind, targetId);
      to.list.splice(to.i + (after ? 1 : 0), 0, from.obj);
    } else {
      const to = locate(targetKind, targetId).obj;
      from.list.splice(from.i, 1);
      (kind === 'page' ? to.pages : to.sections).push(from.obj);
    }
    reselect();
  }

  // Anything can be dropped anywhere. What does not fit there goes into a "Misplaced" container.
  function lostSection(nb, gid = '') {
    let sec = nb.sections.find((x) => x.name === 'Misplaced pages' && groupOf(nb, x) === gid);
    if (!sec) { sec = newSection('Misplaced pages', sections().length); setGroup(sec, gid); nb.sections.push(sec); }
    return sec;
  }
  function lostBook() {
    let nb = tree.notebooks.find((n) => n.name === 'Misplaced notebook');
    if (!nb) tree.notebooks.push(nb = { id: uid(), name: 'Misplaced notebook', open: true, sections: [] });
    return nb;
  }
  // Notebooks never nest or go into sections; sections and groups never go into pages.
  const accepts = (kind, onto) => (kind === 'book' ? onto === 'book' : kind === 'page' || onto !== 'page');
  function drop(kind, id, tk, tid, after) {
    if (id === tid || Inbox.locked(id)) return;
    if (tk === 'trash') return remove(kind, id);
    if (tk !== 'lost' && !accepts(kind, tk)) return;
    if (tk === 'lost') { // the empty part of the notebook column
      const nb = lostBook();
      return kind === 'page' ? moveItem(kind, id, 'section', lostSection(nb).id) : moveItem(kind, id, 'book', nb.id);
    }
    const at = locate(tk, tid);
    if (!at) return;
    const nbOf = () => (tk === 'book' ? at.obj : tk === 'page' ? locate('section', at.parent.id).parent : at.parent);
    if (kind === 'page' && (tk === 'book' || tk === 'group')) return moveItem(kind, id, 'section', lostSection(nbOf(), tk === 'group' ? tid : '').id);
    if (kind === 'group' && tk === 'section') {
      const nb = nbOf(), gid = groupOf(nb, at.obj);
      return gid === id ? undefined : moveItem(kind, id, gid ? 'group' : 'book', gid || nb.id);
    }
    moveItem(kind, id, tk, tid, after);
  }

  // ---- selecting several of one kind: Ctrl+click toggles, Shift+click takes a range, Ctrl+Shift+click adds one ----
  // A selection is all pages, sections, notebooks or objects: picking another kind starts again.
  const picked = new Set();
  let pickKind = 'page', anchor = null, picking = false; // picking: taps toggle (touch screens)
  const shown = { book: [], section: [], page: [], object: [] }; // ids on screen, in order
  const HOSTS = { book: 'bookList', section: 'tabs', page: 'pageList', object: 'objList' };
  const bulk = () => shown[pickKind].filter((id) => picked.has(id));
  const word = (kind, n) => `${n} ${kind === 'book' ? 'notebook' : kind}${n === 1 ? '' : 's'}`;
  // The permanent Inbox and In Basket, and section groups, are never part of a selection.
  const pickable = (kind, id) => kind in shown && !Inbox.locked(id);
  const opened = (kind) => (kind === 'book' ? tree.sel.nb : kind === 'section' ? tree.sel.sec : kind === 'object' ? ObjectPanel.active : tree.sel.page);
  function paintPicked() {
    for (const el of document.querySelectorAll('#bookList .item, #tabs .item, #pageList .item')) {
      const on = el.dataset.kind === pickKind && picked.has(el.dataset.id);
      el.classList.toggle('picked', on); el.setAttribute('aria-selected', on);
    }
    for (const el of document.querySelectorAll('#objList .obj')) {
      const on = pickKind === 'object' && picked.has(el.dataset.id);
      el.classList.toggle('picked', on); el.setAttribute('aria-selected', on);
    }
    for (const el of document.querySelectorAll('#bookList .item, #tabs .item, #pageList .item, #objList .obj'))
      el.classList.toggle('cut', !!clipped?.cut && clipped.ids.includes(el.dataset.id));
    ObjectPanel.tally();
    const bar = $('pickBar'), n = picked.size;
    bar.hidden = (!picking && n < 2);
    if ($(HOSTS[pickKind]).previousElementSibling !== bar) $(HOSTS[pickKind]).before(bar);
    bar.querySelector('b').textContent = `${word(pickKind, n)} selected`;
    for (const b of bar.querySelectorAll('button[data-need]')) b.disabled = !n;
  }
  function clearPicked() { picked.clear(); picking = false; anchor = null; paintPicked(); }
  function startPicking(kind) { if (kind !== pickKind) { clearPicked(); pickKind = kind; } }
  // True if the click only changed the selection.
  function pickClick(e, kind, id) {
    if (!(kind in shown)) return false;
    const toggle = e.ctrlKey || e.metaKey || (picking && kind === pickKind && !e.shiftKey);
    if (!toggle && !e.shiftKey) { clearPicked(); pickKind = kind; anchor = id; return false; }
    startPicking(kind);
    if (!pickable(kind, id)) return true;
    const list = shown[kind].filter((x) => pickable(kind, x));
    const from = list.indexOf(anchor ?? opened(kind)), to = list.indexOf(id);
    if (e.shiftKey) {
      if (!e.ctrlKey && !e.metaKey) picked.clear();
      for (const x of from < 0 ? [id] : list.slice(Math.min(from, to), Math.max(from, to) + 1)) picked.add(x);
      anchor ??= from < 0 ? id : list[from];
    } else {
      // what is already open is part of the first Ctrl+click
      if (!picked.size && !picking && opened(kind) !== id && list.includes(opened(kind))) picked.add(opened(kind));
      if (!picked.delete(id)) picked.add(id);
      anchor = id;
    }
    paintPicked();
    return true;
  }
  const itemOf = (kind, id) => locate(kind, id)?.obj;
  const basketOnly = (ids) => pickKind === 'page' && ids.every(inBasket);
  async function trashItems(kind, ids) {
    if (kind === 'object') { clearPicked(); return ObjectPanel.remove(ids); }
    Ink.finishText(); await flush();
    const open = tree.sel.page, list = curSection()?.pages || [], at = list.findIndex((p) => p.id === open);
    const sel = { ...tree.sel }, gone = ids.map((id) => take(kind, id)).filter(Boolean), n = gone.length;
    Log.audit(`Moved ${word(kind, n)} to the trash`);
    clearPicked();
    // stay near where the open page was
    if (kind === 'page' && ids.includes(open)) tree.sel.page = (list.slice(at).find((p) => !ids.includes(p.id)) || list.filter((p) => !ids.includes(p.id)).at(-1))?.id;
    reselect();
    if (kind === 'page' && ids.includes(open)) openPage();
    if (n) offerUndo(`Deleted ${n === 1 ? titled(gone[0].item) : word(kind, n)}`, gone, sel);
  }
  // Puts pages into a section, before or after another page, or at the end.
  function placePages(ids, secId, beside, after) {
    const sec = itemOf('section', secId);
    if (!sec || ids.includes(beside)) return;
    const moving = ids.map((id) => { const f = locate('page', id); return f && f.list.splice(f.i, 1)[0]; }).filter(Boolean);
    const at = sec.pages.findIndex((p) => p.id === beside);
    sec.pages.splice(at < 0 ? sec.pages.length : at + (after ? 1 : 0), 0, ...moving);
    Log.audit(`Moved ${word('page', moving.length)} to “${sec.name}”`);
    reselect(); paintPicked();
  }
  // The same for sections: into a notebook or group, or beside another section.
  function placeSections(ids, bookId, gid = '', beside, after) {
    const nb = itemOf('book', bookId);
    if (!nb || ids.includes(beside)) return;
    const moving = ids.map((id) => { const f = !Inbox.locked(id) && locate('section', id); return f && f.list.splice(f.i, 1)[0]; }).filter(Boolean);
    for (const x of moving) setGroup(x, gid);
    const at = nb.sections.findIndex((x) => x.id === beside);
    nb.sections.splice(at < 0 ? nb.sections.length : at + (after ? 1 : 0), 0, ...moving);
    Log.audit(`Moved ${word('section', moving.length)} to “${nb.name}”`);
    reselect(); paintPicked();
  }
  function placeBooks(ids, beside, after) {
    if (ids.includes(beside)) return;
    const moving = tree.notebooks.filter((n) => ids.includes(n.id) && !Inbox.locked(n.id));
    const rest = tree.notebooks.filter((n) => !moving.includes(n)), at = rest.findIndex((n) => n.id === beside);
    rest.splice(at < 0 ? rest.length : at + (after ? 1 : 0), 0, ...moving);
    tree.notebooks = rest;
    Log.audit(`Moved ${word('book', moving.length)}`);
    reselect(); paintPicked();
  }
  async function duplicatePages(ids) {
    for (const id of ids) await duplicate(id);
    clearPicked();
  }
  function labelItems(kind, ids) {
    const own = () => ids.map((id) => itemOf(kind, id)).filter(Boolean);
    const first = own();
    let shared = first.reduce((all, o) => all.filter((l) => (o.labels || []).includes(l)), first[0]?.labels || []);
    Meta.pick({ title: `Labels for ${word(kind, first.length)}`, selected: shared, onChange: (labels) => {
      // only what was ticked or unticked changes; each item keeps its other labels
      const gone = shared.filter((l) => !labels.includes(l));
      for (const o of own()) o.labels = [...new Set([...(o.labels || []).filter((l) => !gone.includes(l)), ...labels])];
      shared = [...labels]; relist();
    } });
  }
  function pinPages(ids, pin) { for (const id of ids) if (!inBasket(id)) itemOf('page', id).pin = pin; relist(); }
  // To the top or bottom of whatever list each one is in.
  function sendToEnd(kind, ids, end) {
    const order = (list) => {
      const mine = list.filter((o) => ids.includes(o.id)), rest = list.filter((o) => !ids.includes(o.id));
      return !mine.length ? list : end < 0 ? [...mine, ...rest] : [...rest, ...mine];
    };
    if (kind === 'book') tree.notebooks = order(tree.notebooks);
    else if (kind === 'section') for (const n of tree.notebooks) n.sections = order(n.sections);
    else for (const sec of sections()) if (sec.id !== Inbox.SECTION) sec.pages = order(sec.pages);
    Inbox.ensure(tree); relist();
  }
  function bulkMenu(x, y) {
    const kind = pickKind, ids = bulk(); if (!ids.length) return;
    if (kind === 'object') return menu(x, y, [[word(kind, ids.length)], ...ObjectPanel.bulkItems(ids, x, y),
      ['Selection'], ['Select all', () => selectAll(kind)], ['Clear selection', clearPicked, { key: 'Esc' }],
      ['Danger'], [`Remove ${word(kind, ids.length)} (ink stays)`, () => trashItems(kind, ids), { key: 'Del', danger: true }]]);
    const free = kind === 'page' ? ids.filter((id) => !inBasket(id)) : ids;
    const choose = (title, entries) => () => menu(x, y, [[title], ...entries]);
    const own = [];
    if (kind === 'page') {
      own.push(['Move to…', () => movePicker('page', ids)],
        ['Duplicate', () => duplicatePages(ids)]);
    }
    if (kind === 'section') {
      own.push(['Move to…', () => movePicker('section', ids)]);
      own.push(['Colour'], { colors: COLORS, pick: (c) => { for (const id of ids) itemOf('section', id).color = c; relist(); } });
    }
    if (kind === 'book') own.push(['Close notebooks', async () => { clearPicked(); for (const id of ids) await closeBook(id); }]);
    const scope = `${kind}s`;
    menu(x, y, [[word(kind, ids.length)], ...own,
      ['Copy names', () => navigator.clipboard.writeText(ids.map((id) => { const o = itemOf(kind, id); return o?.title ?? o?.name; }).join('\n'))],
      ...(basketOnly(ids) ? [] : [['Labels…', () => labelItems(kind, free)],
        ...(kind === 'page' ? [['Pin pages', () => pinPages(free, 1)], ['Unpin pages', () => pinPages(free, 0)]] : []),
        ['Arrange'], ['Move to top', () => sendToEnd(kind, free, -1)], ['Move to bottom', () => sendToEnd(kind, free, 1)]]),
      ['Export'], ['Send to OneNote', () => OneNote.exportNotes(scope, false, ids)], ['Export as PDF', () => exportPdf(scope, ids)],
      ['Selection'], ['Select all', () => selectAll(kind)], ['Clear selection', clearPicked, { key: 'Esc' }],
      ['Danger'], [`Move ${ids.length} to trash`, () => trashItems(kind, ids), { key: 'Del', danger: true }]]);
  }
  function selectAll(kind = pickKind) {
    startPicking(kind);
    shown[kind].filter((id) => pickable(kind, id)).forEach((id) => picked.add(id)); picking = true; paintPicked();
  }
  // What a right-click or long press on a row opens.
  function rowMenu(kind, id, x, y) {
    if (kind === pickKind && picked.has(id) && picked.size > 1) return bulkMenu(x, y);
    if (picked.size || picking) clearPicked();
    if (kind === 'object') ObjectPanel.menu(id, x, y); else itemMenu(kind, id, x, y);
  }
  function selectOne(kind, id) { startPicking(kind); picking = true; picked.add(id); anchor = id; paintPicked(); }
  // ---- copy, cut and paste of list items ----
  let clipped = null, listKind = null; // listKind: the list last touched, until something else is
  addEventListener('pointerdown', (e) => {
    const list = e.target.closest?.('#bookList, #tabs, #pageList, #objList');
    if (list) listKind = Object.keys(HOSTS).find((k) => HOSTS[k] === list.id);
    else if (!e.target.closest?.('#pickBar, #menu, dialog')) listKind = null;
  }, true);
  // The selection, or else the open item of that list.
  function copyItems(kind, cut) {
    const ids = (picked.size && kind === pickKind ? bulk() : [opened(kind)]).filter((id) => id && !Inbox.locked(id));
    if (!ids.length || (kind === 'object' && !openId)) return false;
    let file;
    if (kind === 'object') {
      file = objectFile(Ink.page.items, ids);
      if (!file.objects.length) return false;
    }
    clipped = { kind, ids, cut, file, from: openId };
    paintPicked();
    return true;
  }
  const objectFile = (items, ids) => ({ format: 'inknotes.objects', version: 1, objects: items.filter((s) => s.t === 'obj' && ids.includes(s.id)).map((o) => ObjectNode.pack(o, items)) });
  // A copy of a page and its ink, put into a section's list at the given place.
  async function clonePage(page, sec, at) {
    const auto = Inbox.isAuto(page.title);
    const copy = { ...page, id: uid(), title: sec.id === Inbox.SECTION && auto ? Inbox.nextTitle(tree) : auto ? 'Untitled page' : page.title, created: Date.now() };
    const data = await serial(() => Store.get('page:' + page.id));
    if (data) await serial(async () => { const next = { ...data, items: Ink.remap(data.items, uid) }; await Sync.trackPage(copy.id, null, next); await Store.set('page:' + copy.id, next); });
    sec.pages.splice(at, 0, copy);
  }
  async function cloneSection(sec, name) {
    const copy = { ...sec, id: uid(), name, pages: [] };
    for (const p of [...sec.pages]) await clonePage(p, copy, copy.pages.length);
    return copy;
  }
  const after = (list, id) => { const i = list.findIndex((o) => o.id === id); return i < 0 ? list.length : i + 1; };
  async function pasteItems() {
    const { kind, ids, cut, file, from } = clipped;
    Ink.finishText(); await flush();
    if (kind === 'object') return pasteObjects(ids, cut, file, from);
    const found = ids.map((id) => locate(kind, id)).filter(Boolean), nb = curBook(), sec = curSection();
    if (!found.length || (kind === 'page' && !sec) || (kind === 'section' && !nb)) return;
    if (cut) {
      clipped = null;
      const open = opened(kind), beside = ids.includes(open) ? undefined : open;
      const there = found.every((f) => (kind === 'page' ? f.parent === sec : kind === 'section' ? f.parent === nb : true));
      if (!beside && there) return paintPicked(); // already where it would go
      if (kind === 'page') placePages(ids, sec.id, beside, true);
      else if (kind === 'section') placeSections(ids, nb.id, sec ? groupOf(nb, sec) : '', beside, true);
      else placeBooks(ids, beside, true);
      return paintPicked();
    }
    if (kind === 'page') {
      let at = after(sec.pages, tree.sel.page);
      for (const f of found) await clonePage(f.obj, sec, at++);
    } else if (kind === 'section') {
      const gid = sec ? groupOf(nb, sec) : '';
      let at = after(nb.sections, sec?.id);
      for (const f of found) {
        const copy = await cloneSection(f.obj, freeName(nb.sections, f.obj.name));
        setGroup(copy, gid); nb.sections.splice(at++, 0, copy);
      }
    } else {
      let at = after(tree.notebooks, nb?.id);
      for (const { obj } of found) {
        const gids = new Map(groupsOf(obj).map((g) => [g.id, uid()]));
        const moved = (x) => (x.group ? { ...x, group: gids.get(x.group) || '' } : x);
        const copy = { ...obj, id: uid(), name: freeName(tree.notebooks, obj.name), open: true, groups: groupsOf(obj).map((g) => ({ ...moved(g), id: gids.get(g.id) })), sections: [] };
        for (const x of obj.sections) if (!Inbox.locked(x.id)) copy.sections.push(moved(await cloneSection(x, x.name)));
        tree.notebooks.splice(at++, 0, copy);
      }
    }
    Log.audit(`Pasted ${word(kind, found.length)}`);
    reselect(); paintPicked();
  }
  // Pasted objects go below what is on the open page. A cut leaves its page only once the copy is saved.
  async function pasteObjects(ids, cut, file, from) {
    const to = openId;
    if (!to || (cut && from === to)) return;
    if (cut) {
      const data = await serial(() => Store.get('page:' + from));
      file = objectFile(data?.items || [], ids);
      if (openId !== to) return;
    }
    if (!file.objects.length) return;
    Ink.addItems(ObjectNode.unpack(Inbox.below(file, Ink.page.items), Ink.page.items, uid));
    await flush();
    if (cut) { clipped = null; await editPage(from, (items) => Inbox.without(items, ids)); }
    saveTree(); Sheet.reload(); ObjectPanel.refresh(true);
    Log.audit(`Pasted ${word('object', file.objects.length)}`);
  }
  {
    const bar = document.createElement('div'); bar.id = 'pickBar'; bar.hidden = true;
    const make = (text, run, need = true) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.onclick = () => run(b.getBoundingClientRect()); if (need) b.dataset.need = 1; return b; };
    bar.append(document.createElement('b'), make('All', () => selectAll(), false), make('Actions…', (r) => bulkMenu(r.left, r.bottom + 4)), make('Delete', () => trashItems(pickKind, bulk())), make('✕', clearPicked, false));
    bar.lastChild.title = 'Clear selection';
    $('pageList').before(bar);
  }
  // Capture phase: these keys act on the selection before the canvas sees them.
  addEventListener('keydown', (e) => {
    if (e.defaultPrevented || !$('lockscreen').hidden || !$('logs').hidden || !$('menu').hidden || document.querySelector('dialog[open]') || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    const some = picked.size || picking, kind = some ? pickKind : listKind, mod = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey, k = e.key.toLowerCase();
    if (!kind) return;
    // an object shown from its list has its ink selected, which must not block deleting the selection
    if (k === 'escape' && some) clearPicked();
    else if (k === 'delete' && picked.size > 1 && (pickKind === 'object' || !Ink.selected)) trashItems(pickKind, bulk());
    else if (mod && k === 'a') selectAll(kind);
    else if (mod && (k === 'c' || k === 'x') && !String(getSelection())) { if (!copyItems(kind, k === 'x')) return; }
    else if (mod && k === 'v' && clipped) { if (!e.repeat) pasteItems(); }
    else return;
    e.preventDefault(); e.stopPropagation();
  }, true);
  // Writing on the page ends the selection, so Delete cannot hit anything by surprise.
  $('stage').addEventListener('pointerdown', () => { if (picked.size || picking) clearPicked(); });

  // Rows glide from where they were to where they are now.
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  function glide(change) {
    const rows = () => [...document.querySelectorAll('#bookList .item, #tabs .item, #pageList .item')];
    const was = new Map(rows().map((el) => [el.dataset.id, el.getBoundingClientRect().top]));
    change();
    if (calm.matches) return;
    for (const el of rows()) {
      const top = was.get(el.dataset.id);
      if (top === undefined) continue;
      const by = top - el.getBoundingClientRect().top;
      if (by) el.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.32,.72,0,1)' });
    }
  }

  // Pointer-based drag and drop: works with mouse, finger and Pencil (HTML5 drag does not on iPad).
  let drag = null, swallow = false;
  function draggable(el) {
    el.addEventListener('pointerdown', (e) => {
      const kind = el.dataset.kind, page = kind === 'page', id = el.dataset.id;
      // Anything can be dragged elsewhere; only reordering is off in a sorted or recent list.
      if (e.button > 0 || drag || e.target.closest('.dots')) return;
      if (e.shiftKey || e.ctrlKey || e.metaKey) e.preventDefault(); // no text selection while picking
      const mouse = e.pointerType === 'mouse', sx = e.clientX, sy = e.clientY, pid = e.pointerId;
      let armed = mouse, moved = false, target = null, after = false, ghost = null, hover = null, wait = 0, home = null;
      let ids = [id], x = sx, y = sy, gx = sx, gy = sy, frame = 0, over = null;
      // Resting on a notebook, group or section opens it, so a drag can go all the way down.
      const spring = (node) => {
        if (node === hover) return;
        clearTimeout(wait); hover = node;
        const k = node?.dataset.kind, at = node && node.dataset.id !== id && locate(k, node.dataset.id);
        // only open what the dragged thing could go into
        if (!at || k === 'page' || kind === 'book' || (k === 'section' && !page)) return;
        wait = setTimeout(() => {
          home ||= { ...tree.sel };
          if (k === 'book') { tree.sel = { nb: at.obj.id, sec: at.obj.sections[0]?.id }; fly(2); }
          else if (k === 'section') { tree.sel = { nb: at.parent.id, sec: at.obj.id }; fly(3); }
          else if (tree.closed?.[at.obj.id]) delete tree.closed[at.obj.id]; else return;
          renderLists();
        }, 600);
      };
      const lift = () => {
        moved = true; drag = el;
        if (pickKind !== kind || !picked.has(id)) clearPicked();
        else if (picked.size > 1) ids = bulk();
        document.body.classList.add('dragging-rows');
        ghost = document.createElement('div'); ghost.className = `ghost${ids.length > 1 ? ' stack' : ''}`;
        const thumb = el.querySelector('.thumb')?.src, label = document.createElement('span');
        if (thumb) { const img = document.createElement('img'); img.src = thumb; img.alt = ''; ghost.append(img); }
        label.textContent = el.querySelector('span').firstChild.textContent; ghost.append(label);
        if (ids.length > 1) { const n = document.createElement('sup'); n.textContent = ids.length; ghost.append(n); }
        document.body.append(ghost);
        gx = sx; gy = sy; frame = requestAnimationFrame(step);
      };
      const clear = () => document.querySelectorAll('.over,.before,.after').forEach((n) => n.classList.remove('over', 'before', 'after'));
      const mark = () => document.querySelectorAll('#nav .item').forEach((n) => n.classList.toggle('dragging', ids.includes(n.dataset.id)));
      // Where a drop would land right now.
      function aim() {
        clear(); target = null;
        const under = document.elementFromPoint(x, y);
        const onBin = under?.closest('#trashBtn'), node = under?.closest('#nav .item'), list = under?.closest('#bookList,#tabs,#pageList')?.id;
        spring(node);
        if (onBin) { target = { kind: 'trash' }; onBin.classList.add('over'); }
        else if (node) {
          if (ids.includes(node.dataset.id)) return;
          if (!accepts(kind, node.dataset.kind)) return;
          const r = node.getBoundingClientRect(), same = node.dataset.kind === kind && kind !== 'group';
          if (same && !page && bars[kind].arranged) return;
          // a list with its own order takes no position between rows
          if (page && node.dataset.kind === 'page' && (recentView || bars.page.arranged || inBasket(node.dataset.id))) {
            const sec = sections().find((c) => c.pages.some((p) => p.id === node.dataset.id));
            if (!sec || ids.every((i) => sec.pages.some((p) => p.id === i))) return;
            target = { kind: 'section', id: sec.id }; node.classList.add('over'); return;
          }
          after = y > r.top + r.height / 2;
          target = { kind: node.dataset.kind, id: node.dataset.id };
          node.classList.add(same ? (after ? 'after' : 'before') : 'over');
        } else if (list) { // empty space in a column
          const nb = curBook(), sec = curSection();
          if (list === 'bookList' && kind !== 'book') target = { kind: 'lost' };
          else if (list === 'tabs' && nb && kind !== 'book') target = { kind: 'book', id: nb.id };
          else if (list === 'pageList' && sec && page) target = { kind: 'section', id: sec.id };
        }
      }
      // One frame: the card eases after the pointer, lists scroll near their edges.
      function step() {
        if (!ghost) return;
        const ease = calm.matches ? 1 : 0.32;
        gx += (x - gx) * ease; gy += (y - gy) * ease;
        const tilt = calm.matches ? 0 : Math.max(-4, Math.min(4, (x - gx) / 12));
        ghost.style.transform = `translate3d(${gx + 12}px, ${gy - 20}px, 0) rotate(${tilt}deg)`;
        const scroller = document.elementFromPoint(x, y)?.closest('.scroll, #bookList, #tabs, #pageList');
        let scrolled = false;
        if (scroller) {
          const r = scroller.getBoundingClientRect(), edge = 48, before = scroller.scrollTop;
          if (y < r.top + edge) scroller.scrollTop -= Math.ceil((r.top + edge - y) / 4);
          else if (y > r.bottom - edge) scroller.scrollTop += Math.ceil((y - r.bottom + edge) / 4);
          scrolled = before !== scroller.scrollTop;
        }
        const now = document.elementFromPoint(x, y)?.closest('#nav .item, #trashBtn');
        if (scrolled || now !== over) { over = now; aim(); mark(); }
        frame = requestAnimationFrame(step);
      }
      const hold = mouse ? 0 : setTimeout(() => { armed = true; drag = el; el.classList.add('dragging'); navigator.vibrate?.(20); }, 350);
      const move = (ev) => {
        if (ev.pointerId !== pid) return;
        const far = Math.hypot(ev.clientX - sx, ev.clientY - sy) > 6;
        if (!armed) { if (far) done(); return; } // a scroll, not a drag
        if (!far && !moved) return;
        x = ev.clientX; y = ev.clientY;
        if (!moved) lift();
        aim(); mark();
      };
      const done = (ev) => {
        if (ev && ev.pointerId !== undefined && ev.pointerId !== pid) return;
        clearTimeout(hold); clearTimeout(wait); cancelAnimationFrame(frame);
        removeEventListener('pointermove', move); removeEventListener('pointerup', done); removeEventListener('pointercancel', done);
        removeEventListener('keydown', cancel, true); removeEventListener('blur', done);
        const card = ghost; ghost = null; clear(); drag = null;
        document.body.classList.remove('dragging-rows');
        document.querySelectorAll('.item.dragging').forEach((n) => n.classList.remove('dragging'));
        if (home) tree.sel = home;
        const released = ev?.type === 'pointerup' && armed;
        if (card) { // the card settles into its target, or flies back
          const to = released && target ? { x, y } : { x: sx, y: sy };
          if (calm.matches) card.remove();
          else card.animate([{ transform: card.style.transform, opacity: 1 }, { transform: `translate3d(${to.x}px, ${to.y - 20}px, 0) scale(.6)`, opacity: 0 }], { duration: 200, easing: 'ease-out' }).onfinish = () => card.remove();
        }
        if (moved || (released && !mouse)) { swallow = true; setTimeout(() => { swallow = false; }, moved ? 80 : 400); }
        if (!released) { if (home) reselect(); return; }
        if (moved && target) glide(() => (ids.length > 1 ? dropMany(kind, ids, target, after) : drop(kind, id, target.kind, target.id, after)));
        if (home) { reselect(); paintPicked(); }
        if (!moved && !mouse) { if (picking && kind === pickKind) pickClick({}, kind, id); else rowMenu(kind, id, sx, sy); } // long press
      };
      const cancel = (ev) => { if (ev.key === 'Escape' && moved) { ev.preventDefault(); ev.stopPropagation(); done(); } };
      addEventListener('pointermove', move); addEventListener('pointerup', done); addEventListener('pointercancel', done);
      addEventListener('keydown', cancel, true); addEventListener('blur', done);
    });
  }
  function dropMany(kind, ids, to, after) {
    if (to.kind === 'trash') return trashItems(kind, ids);
    if (kind === 'book') return to.kind === 'book' ? placeBooks(ids, to.id, after) : undefined;
    if (kind === 'section') {
      if (to.kind === 'book') return placeSections(ids, to.id);
      if (to.kind === 'lost') return placeSections(ids, lostBook().id);
      const at = locate(to.kind, to.id); // a section or a group
      return to.kind === 'group' ? placeSections(ids, at.parent.id, to.id) : placeSections(ids, at.parent.id, groupOf(at.parent, at.obj), to.id, after);
    }
    if (to.kind === 'page') return placePages(ids, locate('page', to.id).parent.id, to.id, after);
    if (to.kind === 'section') return placePages(ids, to.id);
    // a notebook or group takes pages into its "Misplaced pages" section
    const nb = to.kind === 'lost' ? lostBook() : to.kind === 'book' ? locate('book', to.id).obj : locate('group', to.id).parent;
    placePages(ids, lostSection(nb, to.kind === 'group' ? to.id : '').id);
  }
  document.addEventListener('touchmove', (e) => { if (drag) e.preventDefault(); }, { passive: false });
  // The click that follows a drop or long press must not select or close anything.
  // On a narrow screen the notebooks get out of the way as soon as the page is touched.
  // On a touch screen the Pencil also puts the sidebar away. That press leaves no mark, as the page moves under it.
  $('stage').addEventListener('pointerdown', (e) => {
    const away = e.pointerType === 'pen' && matchMedia('(pointer: coarse)').matches;
    const open = !document.body.classList.contains('nonav') && !document.body.classList.contains('full');
    if (open && (away || innerWidth <= 600)) { e.preventDefault(); e.stopPropagation(); }
    if (away || innerWidth < 900) document.body.classList.add('nonav');
  }, true);
  $('navOpen').onclick = () => document.body.classList.remove('nonav', 'full');
  $('navBack').onclick = () => fly($('nav').dataset.depth === '3' ? 2 : 3);
  $('recentBtn').onclick = () => { recentView = !recentView; renderLists(); };
  $('newBook').onclick = () => { recentView = false; addBook(); };
  $('newSec').onclick = () => { const nb = curBook(); if (nb) addSection(nb); };
  $('newGroup').onclick = () => addGroup(curBook());
  $('newPage').onclick = () => addPage();
  $('bookDots').onclick = () => { const nb = curBook(), r = $('bookDots').getBoundingClientRect(); if (nb) itemMenu('book', nb.id, r.left, r.bottom); };
  $('settingsBtn').onclick = () => Settings.open();
  $('searchBtn').onclick = () => { document.body.classList.add('searching'); $('search').focus(); };
  $('search').onblur = () => { if (!$('search').value) document.body.classList.remove('searching'); };
  for (const area of [$('bookList'), $('tabs'), $('pageList')]) area.addEventListener('click', (e) => { if (swallow) { swallow = false; e.stopPropagation(); e.preventDefault(); } }, true);

  // Dated, numbered names belong to the In Basket only; pages anywhere else are ordinary untitled pages.
  const titleIn = (secId) => (secId === Inbox.SECTION ? Inbox.nextTitle(tree) : undefined);
  async function addPage(key) {
    const sec = curSection(); if (!sec) return;
    bars.page.reset(); // a new page has no labels, so a filter would hide it
    const p = newPage(titleIn(sec.id)); sec.pages.push(p); Log.audit(`Added page to “${sec.name}”`);
    const t = await Library.fresh(typeof key === 'string' ? key : sec.template), items = Ink.remap(t.items, uid);
    serial(async () => { const data = { template: t.template, items }; await Sync.trackPage(p.id, null, data); await Store.set('page:' + p.id, data); });
    tree.sel.page = p.id; saveTree(); renderLists(); openPage();
  }
  // ---- quick capture: a new In Basket page that disappears again if nothing is put on it ----
  const QUICK = 'inknotes.quickPage';
  try { quick = JSON.parse(localStorage.getItem(QUICK)); } catch { /* private mode */ }
  const setQuick = (value) => { quick = value; try { localStorage.setItem(QUICK, JSON.stringify(value)); } catch { /* private mode */ } };
  async function untouched(entry) {
    await flush();
    const data = await serial(() => Store.get('page:' + entry.id)), page = locate('page', entry.id)?.obj;
    return !!page && !!data && !page.pin && !page.labels?.length && JSON.stringify(data.items) === entry.mark;
  }
  async function settleQuick() {
    const entry = quick; if (!entry) return;
    setQuick(null);
    if (!(await untouched(entry))) return;
    const at = locate('page', entry.id);
    at.list.splice(at.i, 1); Inbox.release(tree, at.obj.title); thumbs.delete(entry.id);
    serial(async () => { await Sync.remove([entry.id]); await Store.del(['page:' + entry.id]); });
    Log.audit(`Removed the unused page “${at.obj.title}”`);
    if (tree.sel.page === entry.id) reselect(); else { saveTree(); renderLists(); }
  }
  // One press opens a capture page full screen; the next puts you back where you were.
  let session = null; // { id, back, full, tab }
  // Layout changes made by quick capture happen at once: no sliding sidebar or toolbar.
  const snap = () => document.body.classList.add('snap');
  const unsnap = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => { document.body.classList.remove('snap'); done(); })));
  async function quickCapture() {
    if (capturing || editing) return;
    capturing = true;
    try {
      Ink.finishText();
      if (session && session.id === openId) return await closeCapture();
      const back = { sel: { ...tree.sel }, recent: recentView };
      const full = document.body.classList.contains('full'), tab = document.querySelector('[data-rtab].on')?.dataset.rtab;
      snap(); document.body.classList.add('full'); // before any waiting, so the sidebar is never seen
      if (Sheet.isOpen || Manager.isOpen) document.querySelector('[data-rtab="draw"]').click();
      if (!(quick && quick.id === openId && (await untouched(quick)))) { // a blank one already open is reused
        await settleQuick();
        recentView = false;
        tree.sel = { nb: Inbox.BOOK, sec: Inbox.SECTION };
        await addPage();
        const id = tree.sel.page, data = await serial(() => Store.get('page:' + id));
        setQuick({ id, mark: JSON.stringify(data.items) });
      }
      session = { id: quick.id, back, full, tab };
      choose(0); toolbar(); // quick capture always starts with the white pen, at its saved size
      if (innerWidth <= 600) document.body.classList.add('nonav');
    } finally { capturing = false; unsnap(); }
  }
  async function closeCapture() {
    const { back, full, tab } = session; session = null;
    await window.desktop?.quickClosed(); // a summoned window hides first, so the sidebar coming back is not seen
    snap(); document.body.classList.toggle('full', full);
    recentView = back.recent;
    tree.sel = { ...back.sel };
    saveTree(); renderLists(); openPage(); // leaving an unused page removes it
    if (!curPage()) reselect();
    if (tab === 'sheet') document.querySelector('[data-rtab="sheet"]').click();
  }
  addEventListener('keydown', (e) => {
    if (e.repeat || !$('lockscreen').hidden || document.querySelector('dialog[open]') || Inbox.shortcut.of(e) !== Inbox.shortcut.get()) return;
    e.preventDefault(); e.stopPropagation();
    quickCapture();
  }, true);
  // The same shortcut pressed anywhere in Windows, while Ink Notes runs in the background.
  window.desktop?.onQuick(async (mode) => {
    const blocked = !started || !$('lockscreen').hidden || document.querySelector('dialog[open]') || (mode === 'open' && session && session.id === openId);
    try { if (!blocked) await quickCapture(); await unsnap(); }
    finally { window.desktop.quickReady(); } // the window appears only once the page is ready
  });
  async function closeBook(id) {
    if (Inbox.locked(id)) return;
    Ink.finishText(); await flush(); // what was just written is queued before the notebook goes away
    const nb = tree.notebooks.find((n) => n.id === id);
    if (!nb) return;
    const here = curBook()?.id === id;
    (tree.shut ||= {})[id] = 1; Log.audit(`Closed notebook “${nb.name}”`);
    if (here) { const next = openBooks()[0]; openSection(next, next?.sections[0]); } else { saveTree(); renderLists(); }
  }
  function openBook(id) {
    const nb = tree.notebooks.find((n) => n.id === id);
    if (!nb) return;
    if (tree.shut?.[id]) { delete tree.shut[id]; Log.audit(`Opened notebook “${nb.name}”`); }
    recentView = false; openSection(nb, nb.sections[0]);
    Sync.poke(); // fetches what changed while it was closed
  }
  // Read from the copy on this device, which sync keeps up to date, so it opens at once and offline.
  function fillMore() {
    const d = $('moreDlg'), list = d.querySelector('.more-list');
    const closed = tree.notebooks.filter((n) => tree.shut?.[n.id]);
    const none = document.createElement('p'); none.textContent = 'No closed notebooks.';
    list.replaceChildren(...(closed.length ? closed.map((n) => {
      const b = document.createElement('button'), text = document.createElement('span'), name = document.createElement('b'), note = document.createElement('small');
      b.type = 'button'; name.textContent = n.name; name.dir = 'auto';
      note.textContent = `${n.sections.length} section${n.sections.length === 1 ? '' : 's'}`;
      text.append(name, note); b.innerHTML = Icons.svg(LEVELS.book.icon); b.append(text);
      b.onclick = () => { d.close(); openBook(n.id); };
      return b;
    }) : [none]));
  }
  function showMore() { fillMore(); $('moreDlg').showModal(); }
  function addBook() {
    const name = freeName(tree.notebooks, 'New notebook');
    const nb = { id: uid(), name, open: true, sections: [] }; tree.notebooks.push(nb); Log.audit(`Created notebook “${name}”`);
    tree.sel = { nb: nb.id }; addSection(nb);
  }
  $('trashBtn').onclick = showTrash;
  $('search').oninput = () => {
    const q = $('search').value.trim().toLowerCase(), r = $('search').getBoundingClientRect();
    const hits = !q ? [] : openBooks().flatMap((n) => n.sections.flatMap((x) => x.pages.filter((p) => [p.title, ...labelsOf(x, p)].some((v) => v.toLowerCase().includes(q))).map((p) => [
      `${p.title}  (${n.name} › ${x.name})`, () => { $('search').value = ''; tree.sel = { nb: n.id, sec: x.id, page: p.id }; saveTree(); renderLists(); openPage(); }])));
    if (hits.length) menu(r.left, r.bottom + 2, hits.slice(0, 30)); else $('menu').hidden = true;
  };

  // ---- toolbar ----
  const s = Ink.settings;
  s.finger = !!tree.finger;
  s.eraseMode = tree.eraseMode || 'stroke';
  // The white pen is permanent: always first after the eraser. Only its size can change.
  const WHITE = '#ffffff';
  const fixPens = (list) => {
    const white = list.find((p) => p.fixed) || list.find((p) => p.t === 'pen' && p.c === WHITE) || { w: 1.5 };
    const rest = list.filter((p) => p !== white && !p.fixed);
    return [{ t: 'pen', c: WHITE, w: white.w, fixed: true }, ...rest];
  };
  const pens = () => {
    const list = tree.pens || PENS.map(([t, c, w]) => ({ t, c, w }));
    if (!list[0]?.fixed || list[0].c !== WHITE || list.some((p, i) => i && p.fixed)) tree.pens = fixPens(list);
    else tree.pens = list;
    return tree.pens;
  };
  let current = 1;
  s.size.eraser = tree.eraseSize || s.size.eraser;
  s.size.text = tree.textSize || s.size.text;

  // ---- synced settings, in three groups: only a group that changed is uploaded ----
  const GROUPS = {
    pens: {
      read: () => ({ pens: pens(), recent: recent() }),
      apply(v) {
        const was = pens()[current];
        tree.pens = fixPens(v.pens || []);
        try { localStorage.setItem(RECENT, JSON.stringify(v.recent || [])); } catch { /* private mode */ }
        const i = tree.pens.findIndex((p) => p.t === was?.t && p.c === was?.c);
        current = i > -1 ? i : Math.min(current, tree.pens.length - 1);
        if (s.tool === 'pen' || s.tool === 'hl') choose(current);
      }
    },
    input: {
      read: () => ({ finger: !!s.finger, eraseMode: s.eraseMode, eraseSize: s.size.eraser, textSize: s.size.text, pressure: { on: s.pen.on, strength: s.pen.strength, feel: s.pen.feel }, key: Inbox.shortcut.get() }),
      apply(v) {
        s.finger = tree.finger = !!v.finger; s.eraseMode = tree.eraseMode = v.eraseMode || 'stroke';
        s.size.eraser = tree.eraseSize = v.eraseSize || 14; s.size.text = tree.textSize = v.textSize || 20;
        s.pen = { ...s.pen, ...v.pressure };
        Inbox.shortcut.set(v.key || 'Ctrl+Q');
        try { localStorage.setItem('inknotes.pen', JSON.stringify(s.pen)); } catch { /* private mode */ }
      }
    },
    app: {
      read: () => ({ retention: Log.retention }),
      apply(v) { if (Number.isFinite(v.retention) && v.retention !== Log.retention) Log.setRetention(v.retention); }
    }
  };
  const DEFAULTS = {
    pens: JSON.stringify({ pens: fixPens(PENS.map(([t, c, w]) => ({ t, c, w }))), recent: [] }),
    input: JSON.stringify({ finger: false, eraseMode: 'stroke', eraseSize: 14, textSize: 20, pressure: { on: true, strength: 100, feel: 0 }, key: 'Ctrl+Q' }),
    app: null // retention has no fixed default here: it is shared once it is changed
  };
  // "at" is when a group last changed; untouched defaults are never uploaded, so they cannot overwrite Drive.
  const seen = {};
  function keepPrefs() {
    for (const [name, group] of Object.entries(GROUPS)) {
      const v = JSON.stringify(group.read()), saved = tree.prefs?.[name];
      if (saved) { if (saved.v !== v) tree.prefs[name] = { v, at: Date.now() }; }
      else if (name in seen ? v !== seen[name] : DEFAULTS[name] && v !== DEFAULTS[name]) (tree.prefs ||= {})[name] = { v, at: name in seen ? Date.now() : 1 };
      seen[name] = v;
    }
  }
  const paintOf = (c) => (c === 'rainbow' ? 'url(#rb)' : darkPaper && c === '#1b1b1f' ? '#f2f2f2' : c);
  // Pen, marker and eraser pictures, tip up, shaded like the ones in OneNote for iPad.
  function penArt(kind, c) {
    const ink = kind === 'eraser' ? '#f7909f' : paintOf(c);
    const stop = (at, color, o = 1) => `<stop offset="${at}" stop-color="${color}" stop-opacity="${o}"/>`;
    const defs = `<linearGradient id="body" x1="0" x2="1">${stop(0, '#3a3a3d')}${stop(.62, '#737377')}${stop(1, '#4a4a4e')}</linearGradient><linearGradient id="shade" x1="0" x2="1">${stop(0, '#000', .3)}${stop(.6, '#fff', .18)}${stop(1, '#000', .18)}</linearGradient><linearGradient id="rb" x1="0" x2="1" y1="0" y2="1">${stop(0, '#f33')}${stop(.35, '#fd0')}${stop(.65, '#2c6')}${stop(1, '#36f')}</linearGradient>`;
    const shaded = (d, fill) => `<path d="${d}" fill="${fill}"/><path d="${d}" fill="url(#shade)"/>`;
    const art = kind === 'eraser'
      ? shaded('M7 6q0-3 3-3h8q3 0 3 3v9H7z', ink) + '<path d="M5 15q0-1.500 1.500-1.500h15q1.500 0 1.500 1.500v43H5z" fill="url(#body)"/><path d="M5 29h18" stroke="#8a8a8e" stroke-width=".8"/>'
      : (kind === 'hl' ? shaded('M10.500 11V6.500l7-3.500v8z', ink) + '<path d="M10 11h8l6 24H4z" fill="url(#body)"/>'
        : '<path d="M11.300 10h5.400C19 18 23 27 23.500 35h-19C5 27 9 18 11.300 10z" fill="url(#body)"/>' + shaded('M11.300 10C12.400 4 13 2.500 14 2.500s1.600 1.500 2.700 7.500z', ink))
        + shaded('M4.500 35h19l1.800 23h-22.600z', ink);
    return `<svg viewBox="0 0 28 48"><defs>${defs}</defs>${art}</svg>`;
  }
  const lastUsed = {};
  function choose(i) {
    current = i; const p = pens()[i];
    if (!p.fixed) lastUsed[p.t] = p;
    s.color = p.c; s.size[p.t] = p.w; s.tool = p.t;
  }
  function toolbar() {
    // Buttons are reused, not rebuilt, so the pen in use can slide up and down.
    const row = $('penRow'), list = pens();
    while (row.children.length > list.length + 1) row.lastChild.remove();
    while (row.children.length < list.length + 1) row.append(document.createElement('button'));
    const set = (b, html, on, title, run) => {
      if (b.art !== html) { b.innerHTML = html; b.art = html; }
      b.type = 'button'; b.classList.add('pen'); b.classList.toggle('on', on); b.title = title; b.onclick = () => run(b);
    };
    set(row.children[0], penArt('eraser'), s.tool === 'eraser', 'Eraser (E)', (b) => { if (s.tool === 'eraser') popup(b, 'eraser'); else setTool('eraser'); });
    list.forEach((p, i) => set(row.children[i + 1], penArt(p.t, p.c), s.tool === p.t && current === i, p.fixed ? 'White pen (fixed)' : p.t === 'hl' ? 'Highlighter' : 'Pen (drag to move)', () => {
      const again = s.tool === p.t && current === i;
      if (Ink.recolorSelection(p.c)) return; // as on iPad: a pen colours what is selected
      Ink.finishText(); choose(i); toolbar();
      if (again) popup(row.children[i + 1], p.t);
    }));
    document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === s.tool));
    $('ruler').classList.toggle('on', !!s.ruler);
    $('finger').classList.toggle('on', s.finger);
    state(); Ink.cursor();
  }
  // Drag a pen sideways to move it. The eraser and the white pen stay where they are.
  function movePen(from, to) {
    const list = pens(), active = list[current];
    to = Math.max(1, Math.min(list.length - 1, to));
    if (from < 1 || from === to) return;
    list.splice(to, 0, list.splice(from, 1)[0]);
    current = list.indexOf(active); saveTree(); toolbar();
  }
  let penDrag = null, dragged = false;
  $('penRow').addEventListener('pointerdown', (e) => {
    dragged = false;
    const b = e.target.closest('.pen'), i = [...$('penRow').children].indexOf(b) - 1;
    if (i < 1 || e.button) return;
    penDrag = { b, i, id: e.pointerId, x: e.clientX, to: i, on: false };
  });
  addEventListener('pointermove', (e) => {
    if (!penDrag || e.pointerId !== penDrag.id) return;
    const dx = e.clientX - penDrag.x;
    if (!penDrag.on) {
      if (Math.abs(dx) < 8) return;
      penDrag.on = true; penDrag.b.setPointerCapture?.(e.pointerId); $('menu').hidden = true;
      penDrag.mids = [...$('penRow').children].slice(1).map((c) => { const r = c.getBoundingClientRect(); return r.left + r.width / 2; });
    }
    penDrag.b.style.translate = `${dx}px 0`; penDrag.b.style.zIndex = 2; penDrag.b.style.opacity = '.75';
    // the new place is the number of other pens whose middle is left of the dragged one
    const at = penDrag.mids[penDrag.i] + dx;
    penDrag.to = Math.max(1, penDrag.mids.filter((m, k) => k !== penDrag.i && m < at).length);
  });
  const endDrag = (e) => {
    if (!penDrag || e.pointerId !== penDrag.id) return;
    const { b, i, to, on } = penDrag; penDrag = null;
    b.style.translate = b.style.zIndex = b.style.opacity = '';
    if (!on) return;
    dragged = true; setTimeout(() => { dragged = false; }, 50);
    if (e.type === 'pointerup') movePen(i, to);
  };
  addEventListener('pointerup', endDrag); addEventListener('pointercancel', endDrag);
  $('penRow').addEventListener('click', (e) => { if (dragged) { e.preventDefault(); e.stopPropagation(); } }, true);
  $('penRow').addEventListener('contextmenu', (e) => { if (penDrag?.on) { e.preventDefault(); e.stopPropagation(); } }, true);
  // Colour and thickness of the pen, eraser or text.
  const NAMES = { '#1b1b1f': 'Black', '#ffffff': 'White', '#d62839': 'Red', '#e8711a': 'Orange', '#f2c200': 'Yellow', '#1b8a4b': 'Green', '#1d6fd1': 'Blue', '#8a2be2': 'Purple', '#c7a6f0': 'Lavender', rainbow: 'Rainbow',
    '#ffe14d': 'Yellow', '#7df08a': 'Green', '#6fd6ff': 'Sky', '#ff8fc7': 'Pink', '#ffa94d': 'Orange' };
  const KINDS = { pen: 'Pen', hl: 'Highlighter', eraser: 'Eraser', text: 'Text' };
  const RECENT = 'inknotes.recentColors';
  const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT)) || []; } catch { return []; } };
  function popup(anchor, kind) {
    const pop = $('pop'), p = kind === 'pen' || kind === 'hl' ? pens()[current] : null;
    const make = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
    const button = (cls, title, run) => { const b = make('button', cls); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title); b.onclick = run; return b; };
    const reopen = () => { toolbar(); popup(kind === 'text' ? anchor : $('penRow').children[kind === 'eraser' ? 0 : current + 1], kind); };
    const set = (key, value) => {
      if (p?.fixed && key === 'c') return;
      if (key === 'c') Ink.recolorSelection(value);
      if (p) { p[key] = value; choose(current); saveTree(); }
      else if (key === 'c') s.color = value; else { s.size[kind] = value; if (kind === 'text') { tree.textSize = value; saveTree(); } }
      reopen();
    };
    const size = s.size[kind], color = s.color, parts = [];
    pop.dataset.kind = kind;
    if (kind === 'eraser') {
      const list = make('div', 'list', ...[['stroke', 14, 'Stroke eraser'], ['partial', 8, 'Small eraser'], ['partial', 14, 'Medium eraser'], ['partial', 30, 'Large eraser']].map(([mode, w, name]) => {
        const on = s.eraseMode === mode && (mode === 'stroke' || size === w);
        const b = button(on ? 'on' : '', name, () => { s.eraseMode = tree.eraseMode = mode; s.size.eraser = tree.eraseSize = w; saveTree(); reopen(); });
        b.innerHTML = Icons.svg('eraser'); b.append(make('span', '', name)); if (on) b.insertAdjacentHTML('beforeend', Icons.svg('check'));
        return b;
      }));
      parts.push(make('header', '', 'Eraser'), list);
    } else {
      const sizes = SIZES[kind], at = sizes.indexOf(size);
      const stroke = make('i', 'stroke');
      stroke.style.height = `${Math.max(1, Math.min(26, size))}px`;
      stroke.style.background = color === 'rainbow' ? 'linear-gradient(90deg, #f33, #fd0, #2c6, #36f, #a3e)' : paintOf(color);
      if (kind === 'hl') stroke.style.opacity = '.55';
      const step = (d, text) => { const b = button('step', d < 0 ? 'Thinner' : 'Thicker', () => set('w', sizes[Math.max(0, Math.min(sizes.length - 1, (at < 0 ? 2 : at) + d))])); b.textContent = text; return b; };
      const dots = sizes.map((v, i) => { const b = button(size === v ? 'on' : '', `Size ${v}`, () => set('w', v)), dot = make('span', 'dot'); dot.style.width = dot.style.height = `${4 + i * 3}px`; b.append(dot); return b; });
      const swatch = (c) => {
        const b = button('swatch' + (c === color ? ' on' : ''), NAMES[c] || c, () => set('c', c));
        b.style.background = c === 'rainbow' ? 'conic-gradient(red, yellow, lime, cyan, blue, magenta, red)' : c;
        return b;
      };
      const base = (kind === 'hl' ? MARK : INK).filter((c) => c !== 'rainbow');
      const custom = make('input'); custom.type = 'color'; custom.value = /^#/.test(color) ? color : '#8a2be2';
      custom.onchange = () => { localStorage.setItem(RECENT, JSON.stringify([custom.value, ...recent().filter((c) => c !== custom.value)].slice(0, 5))); set('c', custom.value); };
      parts.push(make('header', '', p?.fixed ? 'White pen size' : kind === 'text' ? 'Text color' : 'Ink color selector'), make('div', 'preview', stroke),
        make('div', 'sizes', step(-1, '\u2212'), ...dots, step(1, '+')));
      if (!p?.fixed) parts.push(make('div', 'grid', ...base.map(swatch), ...(kind === 'pen' ? [swatch('rainbow')] : []), ...recent().filter((c) => !base.includes(c)).map(swatch)),
        make('label', 'morecolors', 'More ink colors', custom));
      if (p && !p.fixed && pens().length > 1) {
        const del = button('remove', 'Remove this pen', () => { const at = current, [pen] = pens().splice(at, 1); choose(0); saveTree(); pop.hidden = true; toolbar(); Undo.show('Deleted pen', () => { pens().splice(at, 0, pen); choose(at); saveTree(); toolbar(); }); });
        del.textContent = 'Delete'; parts.push(del);
      }
    }
    pop.replaceChildren(...parts); pop.hidden = false;
    const r = (anchor.isConnected ? anchor : $('penRow')).getBoundingClientRect(), bar = $('tools').getBoundingClientRect();
    pop.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - pop.offsetWidth / 2, innerWidth - pop.offsetWidth - 8))}px`;
    pop.style.top = `${bar.bottom + 8}px`;
    pop.style.maxHeight = `${innerHeight - bar.bottom - 16}px`;
  }
  addEventListener('pointerdown', (e) => { if (!$('pop').contains(e.target)) $('pop').hidden = true; }, true);
  function state() {
    $('undo').disabled = !Ink.canUndo; $('redo').disabled = !Ink.canRedo;
    $('selTools').hidden = !Ink.selected;
    $('zoom').textContent = `${Math.round(Ink.zoom * 100)}%`;
  }
  Ink.hooks.state = () => { state(); Sheet.sync(); ObjectPanel.refresh(); };
  Ink.hooks.removed = (what, items, revert) => {
    const id = openId;
    Undo.show(`Deleted ${what}`, async () => {
      Ink.finishText();
      if (openId === id && revert()) return true;
      // The page was left or reloaded since: put the items back into its stored copy.
      flush();
      const found = await serial(async () => {
        const data = await Store.get('page:' + id);
        if (!data) return false;
        const back = items.filter((s) => !data.items.some((x) => (s.id ? x.id === s.id : JSON.stringify(x.p || x.s) === JSON.stringify(s.p || s.s))));
        const next = { ...data, items: [...data.items, ...back.map(({ box, ...s }) => s)] };
        await Sync.trackPage(id, data, next); await Store.set('page:' + id, next); thumbStale(id);
        return true;
      });
      if (found && openId === id) await openPage();
      return found;
    });
  };
  function setTool(tool) {
    Ink.finishText();
    if (tool === 'pen' || tool === 'hl') {
      // P and H go back to the last pen used, not to the fixed white one.
      const list = pens();
      let i = list.indexOf(lastUsed[tool]);
      if (i < 0) i = list.findIndex((p) => p.t === tool && !p.fixed);
      if (i < 0) i = list.findIndex((p) => p.t === tool);
      if (i > -1) choose(i); else s.tool = tool;
    } else s.tool = tool;
    toolbar();
  }
  document.querySelectorAll('[data-tool]').forEach((b) => {
    b.onclick = () => {
      const again = s.tool === b.dataset.tool;
      setTool(b.dataset.tool);
      if (b.dataset.tool === 'text' && again) popup(b, 'text');
    };
  });
  $('shapes').onclick = () => below($('shapes'), [['Shapes'], ...[['Line', 'line'], ['Arrow', 'arrow'], ['Rectangle', 'rect'], ['Ellipse', 'ellipse']].map(([label, kind]) => [label, () => { s.shape = kind; setTool('shape'); }, { on: s.tool === 'shape' && s.shape === kind }])]);
  $('addPen').onclick = () => below($('addPen'), [['Add to toolbar'], ...[['Pen', 'pen', '#1b1b1f', 3], ['Highlighter', 'hl', '#7df08a', 20]].map(([label, t, c, w]) => [label, () => {
    pens().push({ t, c, w }); choose(pens().length - 1); saveTree(); toolbar(); popup($('penRow').lastElementChild, t);
  }])]);
  $('ruler').onclick = () => { s.ruler = !s.ruler; if (s.ruler && s.tool !== 'hl') setTool('pen'); else toolbar(); };
  $('undo').onclick = Ink.undo; $('redo').onclick = Ink.redo;
  $('finger').onclick = () => { s.finger = !s.finger; tree.finger = s.finger; saveTree(); toolbar(); };
  $('manageMeta').onclick = () => document.querySelector('[data-rtab="manager"]').click();
  // ---- objects and table ----
  async function editPage(pageId, change) {
    await flush();
    await serial(async () => {
      const data = await Store.get('page:' + pageId);
      if (!data) return;
      const next = { ...data, items: change(data.items) };
      await Sync.trackPage(pageId, data, next); await Store.set('page:' + pageId, next);
    });
  }
  // Every object on every page, closed notebooks and trash included.
  async function allObjects() {
    Ink.finishText(); await flush();
    await serial(() => {});
    const out = [];
    for (const p of [...sections().flatMap((x) => x.pages), ...(tree.bin || []).flatMap(pagesIn)]) {
      const data = p.id === openId ? Ink.page : await serial(() => Store.get('page:' + p.id));
      for (const obj of data?.items || []) if (obj.t === 'obj') out.push({ pageId: p.id, obj });
    }
    return out;
  }
  const saveObject = (pageId, obj) => (pageId === openId ? Ink.putObject(obj) : editPage(pageId, (items) => items.map((s) => (s.id === obj.id ? obj : s))));
  // Every object and sheet row on the live pages, with its ink.
  async function allRecords() {
    Ink.finishText(); await flush();
    await serial(() => {});
    const out = [];
    for (const p of sections().flatMap((x) => x.pages)) {
      const items = (p.id === openId ? Ink.page : await serial(() => Store.get('page:' + p.id)))?.items || [];
      for (const obj of items) if (obj.t === 'obj' && !obj.sheet) out.push({ pageId: p.id, obj, strokes: items.filter((s) => s.o === obj.id) });
    }
    return out;
  }
  Manager.init({
    tree: () => tree, records: allRecords, saveObject, ask: (...args) => ask(...args),
    changed: () => { saveTree(); renderLists(); Library.refresh(); ObjectPanel.refresh(true); },
    // Leaves the manager and shows the notebook, section, page or object that was clicked.
    go: async (nbId, secId, pageId, objId) => {
      const nb = tree.notebooks.find((n) => n.id === nbId), sec = nb?.sections.find((x) => x.id === secId) || nb?.sections[0];
      if (!nb) return;
      if (tree.shut) delete tree.shut[nb.id];
      recentView = false;
      tree.sel = { nb: nb.id, sec: sec?.id, page: pageId || sec?.pages[0]?.id };
      document.querySelector('[data-rtab="draw"]').click();
      saveTree(); renderLists(); await openPage();
      if (objId) { ObjectPanel.reveal(); Ink.focusObject(objId); }
    }
  });
  Meta.init({
    uid, ask: (...args) => ask(...args), tree: () => tree, objects: allObjects, saveObject,
    drop: (ids) => serial(() => Sync.remove(ids)),
    changed: (reload) => { saveTree(); renderLists(); Library.refresh(); if (reload) Sheet.reload(); ObjectPanel.refresh(true); }
  });
  // Objects move with their ink, properties and sheet rows, to the bottom of the chosen page.
  async function moveObjects(ids, sec, target) {
    Ink.finishText(); await flush();
    const from = openId, source = Ink.page;
    if (!from) return;
    const objs = source.items.filter((s) => s.t === 'obj' && ids.includes(s.id));
    if (!objs.length) return;
    if (target?.id === from) {
      const mine = (s) => ids.includes(s.o);
      const [moved] = Inbox.below({ objects: [{ ink: source.items.filter(mine) }] }, source.items.filter((s) => !mine(s))).objects;
      const shifted = new Map(moved.ink.map((s) => [s.id, s]));
      Ink.replaceItems(source.items.map((s) => shifted.get(s.id) || s));
      await flush(); ObjectPanel.refresh(true);
      return Log.audit(`Moved ${objs.length} object(s) to the bottom of “${target.title}”`);
    }
    const page = target || newPage(titleIn(sec.id));
    if (quick?.id === from) setQuick(null); // it was used
    const blank = target ? null : await Library.fresh(sec.template);
    const file = { format: 'inknotes.objects', version: 1, objects: objs.map((o) => ObjectNode.pack(o, source.items)) };
    await serial(async () => {
      const old = await Store.get('page:' + page.id), data = old || { template: blank?.template || sec.template, items: blank ? Ink.remap(blank.items, uid) : [] };
      const records = ObjectNode.unpack(Inbox.below(file, data.items), data.items, uid), changed = new Map(records.map((r) => [r.id, r]));
      const next = { ...data, items: [...data.items.map((s) => changed.get(s.id) || s), ...records.filter((r) => !data.items.some((s) => s.id === r.id))] };
      await Sync.trackPage(page.id, old || null, next); await Store.set('page:' + page.id, next); thumbStale(page.id);
    });
    if (!target) locate('section', sec.id)?.obj.pages.push(page);
    // Only now that the copy is saved does the original leave this page.
    if (openId === from) Ink.replaceItems(Inbox.without(Ink.page.items, ids)); else await editPage(from, (items) => Inbox.without(items, ids));
    await flush();
    saveTree(); renderLists(); ObjectPanel.refresh(true); Sheet.reload();
    Log.audit(`Moved ${objs.length} object(s) to “${page.title}”`);
  }
  ObjectPanel.init({
    move: (ids) => movePicker('object', ids),
    picked: () => (pickKind === 'object' ? picked : new Set()), clearPicked: () => clearPicked(),
    pickClick: (e, id) => pickClick(e, 'object', id), rowMenu: (id, x, y) => rowMenu('object', id, x, y), select: (id) => selectOne('object', id),
    listed: (ids) => {
      shown.object = ids;
      if (pickKind !== 'object') return paintPicked();
      for (const id of picked) if (!ids.includes(id)) picked.delete(id);
      if (!ids.length) picking = false;
      paintPicked();
    },
    dropMany: (ids) => { Ink.dropObjects(ids); Sheet.reload(); },
    page: () => (openId ? Ink.page : null), pageId: () => openId, ask: (...args) => ask(...args),
    uid, add: (records) => { Ink.addItems(records); saveTree(); Sheet.reload(); }, deliver: (blob, name) => deliver(blob, name),
    save: (obj) => { Ink.putObject(obj); Sheet.reload(); },
    drop: (id) => { Ink.dropObject(id); Sheet.reload(); },
    show: (id) => Ink.focusObject(id), filter: (ids) => Ink.filter(ids),
    make: () => { if (Ink.selected) $('selObj').click(); else setTool('lasso'); }
  });
  Sheet.init({
    uid, page: () => (openId ? Ink.page : null), pageId: () => openId,
    put: (record) => Ink.putObject(record),
    remove: (id) => Ink.dropObject(id),
    filter: (ids) => Ink.filter(ids),
    show: (id) => Ink.focusObject(id),
    ask: (...args) => ask(...args),
    deliver: (blob, name) => deliver(blob, name),
    closed: () => { if (sheetTab().classList.contains('on')) document.querySelector('[data-rtab="draw"]').click(); }
  });
  const sheetTab = () => document.querySelector('[data-rtab="sheet"]');
  $('selObj').onclick = () => {
    if (!Ink.selected) return;
    const obj = { id: uid(), t: 'obj', name: '', cat: '', tags: '', label: '', created: Date.now() };
    Log.audit('Created an object');
    Ink.makeObject(obj);
    ObjectPanel.reveal(); // stay on the page, so the next one is quick
  };
  const slice = (axis) => () => {
    if (Ink.slice(axis, uid)) { Log.audit('Split the page into objects'); ObjectPanel.reveal(); }
    else ask('Select the ink that marks at least two rows or columns, such as the times or the headings.', null);
  };
  $('selSplit').onclick = () => below($('selSplit'), [['Split into objects'], ['By rows', slice('y')], ['By columns', slice('x')]]);
  $('selDel').onclick = () => { Log.debug('Deleted the selection', 'editor'); Ink.deleteSelection(); state(); };
  $('selDup').onclick = Ink.duplicateSelection;
  // One colour picker for the selection bar and the right-click menu.
  const recolourItems = () => [['Recolour'], { colors: INK.filter((c) => c !== 'rainbow'), pick: (c) => { const old = s.color; s.color = c; Ink.recolorSelection(); s.color = old; } }];
  $('selColor').onclick = () => below($('selColor'), recolourItems());
  // The hidden sidebar is pulled left by its own width, so keep that width up to date.
  new ResizeObserver(() => document.body.style.setProperty('--navw', `${$('nav').offsetWidth}px`)).observe($('nav'));
  $('toggleNav').onclick = () => document.body.classList.toggle('nonav');
  darkPaper = !tree.lightPaper;
  const theme = () => document.body.classList.toggle('light', !darkPaper);
  const toggleTheme = () => { darkPaper = !darkPaper; tree.lightPaper = !darkPaper; tree.paperAt = Date.now(); theme(); thumbs.clear(); saveTree(); renderLists(); Ink.invalidate(); toolbar(); };
  theme();
  const help = () => ask(Inbox.shortcut.get() + ' open or close quick capture\nP pen, H marker, E eraser, L lasso, T text, V pan\nCtrl+Z undo, Ctrl+Y redo, Delete removes a selection\nIn a list: Ctrl or Shift+click selects, Ctrl+A all, Ctrl+C, X, V copy, cut, paste\nPinch or Ctrl+wheel to zoom, two fingers to move\nHold or right-click a tab or page for its menu; hold and drag to move it', null);
  const below = (el, entries) => { const r = el.getBoundingClientRect(); menu(r.left, r.bottom + 4, entries); };
  $('template').onclick = () => Library.open();
  $('sheetBtn').onclick = () => sheetTab().click();
  $('more').onclick = () => below($('more'), [
    ['Create'], ['New section', () => { const nb = curBook(); if (nb) addSection(nb); }], ['New notebook', addBook],
    ['View'], ['Replay ink', Ink.replay], [darkPaper ? 'Light appearance' : 'Dark appearance', toggleTheme],
    ['App'], ['Sync center', () => Account.center()], ['Settings…', () => Settings.open(), { key: 'Ctrl+,' }], ['Activity log', () => { $('open-logs').click(); }], ['Help and shortcuts', help]
  ]);
  $('export').onclick = () => below($('export'), [
    ['PDF'], ['This page', () => exportPdf('page')], ['This section', () => exportPdf('section')], ['This notebook', () => exportPdf('book')],
    ['Image'], ['This page as PNG', exportPng],
    ['OneNote'], ['Send page', () => OneNote.exportNotes('page')], ['Send section', () => OneNote.exportNotes('section')], ['Send notebook', () => OneNote.exportNotes('book')], ['Send everything', () => OneNote.exportNotes('all')], ['Import from OneNote…', OneNote.importNotes],
    ['OneNote files'], ['Import a .one or .onepkg file…', OneNote.importFile], ['Save page as .one', () => OneNote.exportNotes('page', true)], ['Save section as .one', () => OneNote.exportNotes('section', true)], ['Save notebook as .onepkg', () => OneNote.exportNotes('book', true)],
    ['Organise'], ['Manage labels and categories…', () => document.querySelector('[data-rtab="manager"]').click()],
    ['Organise in Excel'], ['Export structure (.xlsx)', Organize.exportBook], ['Import structure (.xlsx)…', Organize.importBook],
    ['Templates'], ['Export all templates', Library.exportAll], ['Import templates…', Library.importFile],
    ['Backup'], ['Back up all notes', backup], ['Restore a backup…', () => $('importFile').click()]
  ]);
  async function exportPdf(scope, ids) {
    Ink.finishText(); await flush();
    Log.audit(`PDF export started: ${scope}`);
    if (!(ids ? ids.length : scope === 'page' ? curPage() : scope === 'section' ? curSection() : curBook())) return;
    const list = scope === 'pages' ? sections() : scope === 'sections' ? sections().filter((x) => ids.includes(x.id)) : scope === 'books' ? tree.notebooks.filter((n) => ids.includes(n.id)).flatMap((n) => n.sections) : scope === 'book' ? curBook().sections : [curSection()].filter(Boolean), pages = [];
    for (const x of list) for (const p of x.pages) {
      if ((scope === 'page' && p.id !== tree.sel.page) || (scope === 'pages' && !ids.includes(p.id))) continue;
      const data = (await serial(() => Store.get('page:' + p.id))) || { template: 'blank', items: [] };
      pages.push({ ...data, title: p.title, date: dateText(p.created) });
    }
    if (!pages.length) return ask('There are no pages to export.', null);
    const name = ids ? `InkNotes ${pages.length} pages` : scope === 'page' ? curPage().title : scope === 'section' ? curSection().name : curBook().name;
    try { await Pdf.save(pages, name.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'InkNotes'); }
    catch (e) { Log.error('PDF export failed: ' + (e?.message || e), 'export'); ask('PDF export failed: ' + (e?.message || e), null); }
  }
  const exportPng = async () => { if (Ink.page) deliver(await Ink.exportPNG(), `${curPage().title.replace(/[^\p{L}\p{N} ._-]/gu, '') || 'page'}.png`); };

  // ---- export and backup ----
  async function deliver(blob, name) {
    Log.info(`Exported file: ${name} · ${Math.ceil(blob.size / 1024)} KB`, 'export', 'audit');
    const file = new File([blob], name, { type: blob.type });
    // On iPad the share sheet is the reliable way out of a Home Screen web app.
    if (!window.desktop && /iP(ad|hone)|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 && navigator.canShare?.({ files: [file] })) {
      if (await ask(`${name} is ready.`, null)) await navigator.share({ files: [file] }).catch(() => {});
      return;
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  async function backup() {
    Ink.finishText(); await flush();
    const pages = {};
    for (const p of [...sections().flatMap((x) => x.pages), ...(tree.bin || []).flatMap(pagesIn), ...(tree.templates || [])]) pages[p.id] = await Store.get('page:' + p.id);
    deliver(new Blob([JSON.stringify({ app: 'inknotes', tree, pages })], { type: 'application/json' }), `InkNotes-backup-${new Date().toISOString().slice(0, 10)}.json`);
  }
  $('importFile').onchange = async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data.app !== 'inknotes' || !Array.isArray(data.tree?.notebooks)) throw new Error('This is not an Ink Notes backup.');
      if (!(await ask('Replace ALL current notes with this backup?', null))) return;
      await flush(); dirty = null;
      Log.warn(`Restoring backup: all notes are replaced by ${file.name}`, 'backup', 'audit');
      await Store.replaceAll([['tree', data.tree], ...Object.entries(data.pages).filter(([, v]) => v).map(([k, v]) => ['page:' + k, v])]);
      location.reload();
    } catch (err) { Log.error('Import failed: ' + err.message, 'backup'); ask('Import failed: ' + err.message, null); }
  };
  window.desktop?.onSaved((text) => ask(text, null));

  addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === ',') { e.preventDefault(); return Settings.open(); }
    if (!$('lockscreen').hidden || !$('logs').hidden || document.querySelector('dialog[open]')) return;
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) { if (e.key === 'Escape') e.target.blur(); return; }
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (k === 'z') { e.preventDefault(); e.shiftKey ? Ink.redo() : Ink.undo(); }
      else if (k === 'y') { e.preventDefault(); Ink.redo(); }
      return;
    }
    if (k === 'delete' || k === 'backspace') { Ink.deleteSelection(); return state(); }
    const tool = { p: 'pen', h: 'hl', e: 'eraser', l: 'lasso', s: 'select', t: 'text', v: 'pan' }[k];
    if (tool) setTool(tool);
  });

  Settings.host = {
    get: () => ({ key: Inbox.shortcut.get(), light: !darkPaper, finger: !!s.finger, pen: { ...s.pen } }),
    set(v) { if (v.light === darkPaper) toggleTheme(); if (v.finger !== s.finger) { s.finger = tree.finger = v.finger; saveTree(); toolbar(); }
      s.pen = { ...v.pen };
      Inbox.shortcut.set(v.key);
      try { localStorage.setItem('inknotes.pen', JSON.stringify(s.pen)); } catch { /* private mode */ }
      saveTree();
      if (v.background !== undefined) window.desktop?.setBackground(v.background, v.key).then((r) => { if (r.error) ask(r.error, null); });
    }
  };

  // ---- what sync changes on this device ----
  const host = {
    serial,
    closed: () => tree.shut || {},
    // Rebuilds the lists from the synced records.
    async tree(records) {
      Log.info('Notebook list updated from another device', 'sync', 'sync');
      const next = Sync.build(records, tree), library = Sync.buildTemplates(records), bin = Sync.buildBin(records, tree);
      const before = curPage(), title = before?.title;
      tree = { ...tree, notebooks: next, bin, ...library };
      Inbox.ensure(tree);
      const paper = records['pref-paper'];
      if (paper?.name && (paper.name === 'light') === darkPaper) {
        darkPaper = paper.name !== 'light'; tree.lightPaper = !darkPaper; theme(); thumbs.clear(); Ink.invalidate(); toolbar();
      }
      let applied = false;
      for (const [name, group] of Object.entries(GROUPS)) {
        const v = records['pref-' + name]?.name;
        if (!v || v === tree.prefs?.[name]?.v) continue;
        try { group.apply(JSON.parse(v)); } catch (e) { Log.warn(`Unreadable synced settings (${name}): ${e.message}`, 'sync'); continue; }
        (tree.prefs ||= {})[name] = { v, at: records['pref-' + name].at || 1 }; seen[name] = v; applied = true;
      }
      if (applied) { window.desktop?.setBackground(null, Inbox.shortcut.get()); toolbar(); Log.info('Settings updated from another device', 'sync', 'sync'); }
      Library.refresh();
      const sec = curSection() || curBook()?.sections[0];
      const page = sec?.pages.find((p) => p.id === tree.sel.page) || sec?.pages[0];
      tree.sel = { nb: curBook()?.id, sec: sec?.id, page: page?.id };
      await Store.set('tree', tree);
      renderLists();
      if ($('moreDlg').open) fillMore();
      if (editing) { if (!tree.templates.some((t) => t.id === editing)) setTimeout(openPage); }
      else if (page?.id !== openId) setTimeout(openPage);
      else if (page && (page.title !== title || page.created !== before?.created)) Ink.header(headerOf(page));
    },
    async page(id, changes) {
      Log.debug(`Merged ${changes.length} remote change(s) into a page`, 'sync', 'sync');
      const data = (await Store.get('page:' + id)) || { template: 'blank', items: [] };
      const items = new Map(data.items.map((s) => [s.id, s]));
      for (const [key, value] of changes) {
        if (key === 'template') { if (value) data.template = value; }
        else if (value) items.set(key, value); else items.delete(key);
      }
      data.items = [...items.values()];
      await Store.set('page:' + id, data);
      Library.forget(id);
      thumbStale(id);
      if (id === openId) { Ink.merge(changes); ObjectPanel.refresh(); }
    }
  };

  // ---- right-click menus by place ----
  const viewItems = () => [['View'], ['Zoom in', () => Ink.setZoom(Ink.zoom * 1.25)], ['Zoom out', () => Ink.setZoom(Ink.zoom / 1.25)], ['Actual size', Ink.resetZoom], ['Default view', Ink.resetView],
    ['Show sidebar', () => $('toggleNav').click(), { on: !document.body.classList.contains('nonav') }],
    ['Light appearance', toggleTheme, { on: !darkPaper }]];
  const appItems = () => [['App'], ['Sync center', () => Account.center()], ['Settings…', () => Settings.open(), { key: 'Ctrl+,' }], ['Activity log', () => $('open-logs').click()], ['Help and shortcuts', help]];
  const history = () => [['History'], ['Undo', Ink.undo, { key: 'Ctrl+Z', off: !Ink.canUndo }], ['Redo', Ink.redo, { key: 'Ctrl+Y', off: !Ink.canRedo }]];
  const toolItems = () => [['Tools'], ...[['Pen', 'pen', 'P'], ['Highlighter', 'hl', 'H'], ['Eraser', 'eraser', 'E'], ['Select', 'select', 'S'], ['Lasso', 'lasso', 'L'], ['Text', 'text', 'T'], ['Pan', 'pan', 'V']]
    .map(([n, t, key]) => [n, () => setTool(t), { key, on: s.tool === t }])];
  Ctx.app = (e) => {
    const t = e.target, x = e.clientX, y = e.clientY, at = { clientX: x, clientY: y };
    if (t.closest('#stage')) {
      if (!openId) return appItems();
      if (Ink.pickAt(at)) return [['Selection'],
        ['Cut', () => { Ink.copySelection(); Ink.deleteSelection(); }], ['Copy', Ink.copySelection], ['Duplicate', Ink.duplicateSelection],
        ['Make object…', () => $('selObj').click()], ...recolourItems(),
        ['Danger'], ['Delete', () => $('selDel').click(), { key: 'Del', danger: true }]];
      return [...history(), ['Insert'], ['Paste here', () => Ink.paste(at), { off: !Ink.canPaste }], ['Text here', () => { setTool('text'); Ink.textAt(at); }],
        ['Select all', Ink.selectAll], ['New page', () => addPage()], ...toolItems(), ...viewItems(),
        ['Page'], ['Templates…', () => Library.open()], ['Rename page…', () => rename(curPage(), 'title'), { off: !curPage() }], ['Export as PDF', () => exportPdf('page')], ['Export as PNG', exportPng]];
    }
    const pen = t.closest('#penRow .pen'), i = pen ? [...$('penRow').children].indexOf(pen) - 1 : -2;
    if (i >= 0) {
      const list = pens(), p = list[i], pickPen = (n) => { choose(n); saveTree(); toolbar(); };
      const move = (d) => { movePen(i, i + d); pickPen(i + d); };
      if (p.fixed) return [['White pen'], ['Use', () => pickPen(i)], ['Size…', () => { pickPen(i); popup($('penRow').children[i + 1], p.t); }]];
      return [[KINDS[p.t]], ['Use', () => pickPen(i)], ['Colour and size…', () => { pickPen(i); popup($('penRow').children[i + 1], p.t); }],
        ['Arrange'], ['Duplicate', () => { list.splice(i + 1, 0, { t: p.t, c: p.c, w: p.w }); pickPen(i + 1); }], ['Move left', () => move(-1), { off: i < 2 }], ['Move right', () => move(1), { off: i === list.length - 1 }],
        ['Danger'], ['Remove', () => { list.splice(i, 1); pickPen(0); }, { off: list.length < 2, danger: true }]];
    }
    if (i === -1) return [['Eraser'], ['Use', () => setTool('eraser')], ['Size…', () => { setTool('eraser'); popup($('penRow').children[0], 'eraser'); }]];
    if (t.closest('#zoom')) return [...viewItems(), ['Zoom level'], ...[0.5, 1, 1.5, 2].map((z) => [`${z * 100}%`, () => Ink.setZoom(z)])];
    if (t.closest('#dock')) return [['Toolbar'], ['Add pen or highlighter…', () => $('addPen').click()], ['Shapes…', () => $('shapes').click()],
      ['Straight lines', () => $('ruler').click(), { on: !!s.ruler }], ['Draw with a finger', () => $('finger').click(), { on: s.finger }], ...toolItems()];
    if (t.closest('#history')) return history();
    if (t.closest('#books')) return [['Notebooks'], ['New notebook', addBook]];
    if (t.closest('#pages')) return [['Pages'], ['New page', () => addPage(), { off: !curSection() }], ['Templates…', () => Library.open()],
      ['Sort, filter and group…', () => bars.page.open()],
      ['Export'], ['Section as PDF', () => exportPdf('section'), { off: !curSection() }]];
    if (t.closest('#nav')) return [['Organise'], ['New section', () => addSection(curBook()), { off: !curBook() }], ['New section group', () => addGroup(curBook()), { off: !curBook() }], ['New notebook', addBook], ['Manage labels and categories…', () => Meta.manage()],
      ['Export'], ['Notebook as PDF', () => exportPdf('book')], ['Back up all notes', backup], ['View'], ['Hide sidebar', () => $('toggleNav').click()]];
    if (t.closest('#export')) { $('export').click(); return []; }
    return [['Create'], ['New page', () => addPage(), { off: !curSection() }], ['New notebook', addBook], ['Find a page', () => $('searchBtn').click()],
      ...viewItems(), ['Data'], ['Sync now', () => Sync.syncNow()], ['Back up all notes', backup], ['Restore a backup…', () => $('importFile').click()], ...appItems()];
  };

  OneNote.init({
    ask, flush, backup, tree: () => tree, book: curBook, save: saveTree,
    busy: (text) => { $('busy').textContent = text; $('busy').hidden = !text; },
    read: (id) => serial(() => Store.get('page:' + id)),
    write: (id, items, template) => serial(async () => { const data = { template: template || 'blank', items }; await Sync.trackPage(id, await Store.get('page:' + id), data); await Store.set('page:' + id, data); }),
    refresh: () => { openId = null; reselect(); openPage(); },
    choose: (entries) => menu(innerWidth / 2 - 110, 90, [['Import from'], ...entries])
  });

  // ---- ribbon tabs ----
  for (const tab of document.querySelectorAll('[data-rtab]')) tab.onclick = () => {
    const on = tab.dataset.rtab;
    $('dock').dataset.on = on; $('pop').hidden = true;
    document.querySelectorAll('[data-rtab]').forEach((t) => t.classList.toggle('on', t === tab));
    if (on === 'sheet') Sheet.open(); else Sheet.close();
    if (on === 'manager') Manager.open(); else Manager.close();
    document.querySelectorAll('.rrow').forEach((r) => { r.hidden = r.dataset.tab !== on; });
    if (on === 'objects') ObjectPanel.reveal(innerWidth > 600);
  };
  const middle = () => { const r = $('stage').getBoundingClientRect(); return { clientX: r.left + 60, clientY: r.top + 140 }; };
  const RUN = {
    page: () => addPage(), section: () => { const nb = curBook(); if (nb) addSection(nb); }, text: () => setTool('text'), selectAll: () => Ink.selectAll(), paste: () => Ink.paste(middle()),
    import: () => OneNote.importNotes(), file: () => OneNote.importFile(), space: () => setTool('space'),
    shapes: (b) => below(b, [['Shapes'], ...[['Line', 'line'], ['Arrow', 'arrow'], ['Rectangle', 'rect'], ['Ellipse', 'ellipse']].map(([n, k]) => [n, () => { s.shape = k; setTool('shape'); }])]),
    zoomIn: () => Ink.setZoom(Ink.zoom * 1.25), zoomOut: () => Ink.setZoom(Ink.zoom / 1.25), zoom100: () => Ink.resetZoom(), defaultView: () => Ink.resetView(), nav: () => $('toggleNav').click(),
    theme: () => toggleTheme(), logs: () => $('open-logs').click(), settings: () => Settings.open()
  };
  document.querySelectorAll('[data-run]').forEach((b) => { b.onclick = () => RUN[b.dataset.run](b); });

  if (innerWidth < 700) document.body.classList.add('nonav');
  // Phones: sections and pages first, and opening a page puts the drawer away.
  if (matchMedia('(max-width: 600px)').matches) { $('toggleNav').innerHTML = Icons.svg('sidebar'); $('nav').dataset.depth = 2; }
  $('tabs').addEventListener('click', (e) => {
    if (innerWidth <= 600 && e.target.closest('.item.section') && !e.target.closest('button')) $('nav').dataset.depth = 2;
  });
  $('pageList').addEventListener('click', (e) => {
    if (innerWidth <= 600 && !picking && !e.target.closest('.picked') && e.target.closest('.item.page') && !e.target.closest('button')) document.body.classList.add('nonav');
  });
  choose(Math.min(1, pens().length - 1)); keepPrefs(); toolbar(); renderLists(); openPage();
  PhoneUI.ready({ select: (kind) => { startPicking(kind); picking = true; paintPicked(); }, clear: () => clearPicked() });
  // A template opens on the canvas like a page: draw on it, and it saves and syncs by itself.
  async function editTemplate(t) {
    Ink.finishText(); await flush();
    const n = ++loading;
    await serial(async () => {
      const data = (await Store.get('page:' + t.id)) || { template: 'blank', items: [] };
      if (n !== loading) return;
      flush(); openId = editing = t.id; $('empty').hidden = true;
      Ink.load(data, { title: t.name, date: 'Template' });
      $('tplbar').querySelector('b').textContent = `Editing template “${t.name}”`;
      $('tplbar').hidden = false;
      document.body.classList.remove('nonav', 'full');
      ObjectPanel.reveal();
    });
  }
  const leave = (run) => async () => {
    const id = editing;
    Ink.finishText(); await flush(); await serial(() => {});
    if (id) await run(id);
  };
  $('tplDone').onclick = leave(async (id) => { await openPage(); await Library.done(id); });
  $('tplNext').onclick = leave(async (id) => { await openPage(); await Library.done(id, true); });
  $('tplCancel').onclick = leave(async (id) => { await openPage(); await Library.cancel(id); });
  Organize.init({
    ask, uid, backup, deliver: (blob, name) => deliver(blob, name), tree: () => tree,
    flush: () => { Ink.finishText(); return flush(); },
    read: (id) => serial(() => Store.get('page:' + id)),
    write: (id, data) => serial(async () => { await Sync.trackPage(id, await Store.get('page:' + id), data); await Store.set('page:' + id, data); thumbStale(id); }),
    refresh: () => { openId = null; Library.refresh(); reselect(); openPage(); }
  });
  await Library.init({
    ask, flush, edit: editTemplate, newPage: (key) => addPage(key), deliver: (blob, name) => deliver(blob, name), title: () => curPage()?.title || 'My template',
    write: (id, data) => serial(async () => { await Sync.trackPage(id, await Store.get('page:' + id), data); await Store.set('page:' + id, data); }),
    drop: (ids) => { serial(() => Sync.remove(ids)); serial(() => Store.del(ids.map((id) => 'page:' + id))); if (ids.includes(editing)) openPage(); }, tree: () => tree, section: curSection, page: () => Ink.page, save: saveTree,
    apply(paper, items) { Ink.page.template = paper; Ink.hooks.change(); Ink.invalidate(); Ink.stamp(items); },
    async applySection(paper) {
      const sec = curSection();
      for (const p of sec.pages) {
        if (p.id === openId) { Ink.page.template = paper; Ink.hooks.change(); Ink.invalidate(); continue; }
        await serial(async () => {
          const data = await Store.get('page:' + p.id);
          if (!data) return;
          const next = { ...data, template: paper };
          await Sync.trackPage(p.id, data, next); await Store.set('page:' + p.id, next);
        });
      }
    }
  });
  Log.info(`Ink Notes started (${window.desktop ? 'desktop' : 'web'}): ${tree.notebooks.length} notebook(s), ${sections().length} section(s), ${sections().reduce((n, x) => n + x.pages.length, 0)} page(s)`, 'app');
  await Account.init({ flush: () => { Ink.finishText(); return flush(); } });
  await Sync.start(host, tree);
  Account.ready();
  started = true;
  // A synced shortcut change reaches the Windows-wide shortcut too.
  window.desktop?.setBackground(null, Inbox.shortcut.get());
  if (quick && quick.id !== curPage()?.id) await settleQuick(); // left over from last time
  if (!tree.v2) { // lined paper used to be the default: switch existing notes to plain paper once
    await flush();
    for (const x of sections()) {
      if (x.template === 'ruled') x.template = 'blank';
      for (const p of x.pages) await serial(async () => {
        const data = await Store.get('page:' + p.id);
        if (data?.template !== 'ruled') return;
        const next = { ...data, template: 'blank' };
        await Sync.trackPage(p.id, data, next); await Store.set('page:' + p.id, next);
      });
    }
    tree.v2 = true; saveTree(); openId = null; openPage();
  }
})();
