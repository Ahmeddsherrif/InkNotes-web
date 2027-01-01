import { glideRows } from './drag-card.js';
import { Commands, TOOLS, bindKeys } from './commands.js';
import { bindSettings } from './settings-host.js';
import { View } from './view.js';
import { createTransfer } from './transfer.js';
import { createPens } from './pens.js';
import { createQuick } from './quick.js';
import { AppUpdate } from './update.js';
import { Log } from './log.js';
import { Health } from './health.js';
import { Store } from './store.js';
import { Inbox } from './inbox.js';
import { Bus } from './events.js';
import { Look } from './look.js';
import { Picker } from './picker.js';
import { Library, Pdf } from './library.js';
import { Sync } from './sync.js';
import { Ink } from './ink.js';
import { ObjectPanel } from './objects.js';
import { HeaderEdit } from './headeredit.js';
import { Ctx } from './ctx.js';
import { ListBar } from './listbar.js';
import { Meta } from './meta.js';
import { RowKit } from './rowkit.js';
import { Icons } from './icons.js';
import { Manager } from './manager.js';
import { Trash } from './trash.js';
import { SideMode } from './sidemode.js';
import { PageLock } from './readonly.js';
import { TemplateView } from './template-view.js';
import { InlineRename } from './rename.js';
import { Undo } from './undo.js';
import { OneNote } from './onenote.js';
import { ObjectNode } from './object-node.js';
import { Sheet } from './sheet.js';
import { Paper } from './templates.js';
import { Slots } from './slot-model.js';
import { Account } from './account.js';
import { Organize } from './organize.js';
import { GTD } from './gtd.js';
import { PhoneUI } from './phone.js';
import { Model } from './model.js';
import { arranged, childrenOf, elements, extraRow, flatten, grouped, libraryGroup, plain, treeRow } from './tree.js';
import { createNodes, TYPES, groupsOf, groupPath, groupOf, setGroup, subtree } from './nodes.js';
import { createNodeDrag } from './node-drag.js';
import { Detect } from './detect.js';
// Notebooks, sections, pages, drag and drop, toolbar, saving and backup.
(async () => {
  const $ = (id) => document.getElementById(id);
  AppUpdate.init(() => flush());
  if (!window.desktop && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => Log.warn(`The offline copy was not installed: ${e.message}. The app may not open without a connection.`, 'app'));
  const uid = Model.uid;
  const COLORS = Look.COLORS;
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
    tree = { notebooks: [{ id: 'welcome-book', name: 'My notebook', open: true, sections: [sec] }], sel: { sec: sec.id, page: page.id } };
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
  let dirty = null, timer = 0, chain = Promise.resolve(), openId = null;
  let quick = null, capturing = false, started = false;
  const report = (e) => { Log.fail('Saving failed', e, 'storage'); Health.set('save', 'A save failed', e?.message || String(e), 'Export a backup now, then reload the app.', 'storage'); ask('Saving failed: ' + (e?.message || e) + '. Export a backup now.', null); };
  // Every storage job runs in turn, so a save and a sync never overwrite each other.
  const serial = (job) => {
    const done = chain.then(async () => {
      const began = Date.now();
      try { return await job(); } finally {
        if (Date.now() - began > 5000) Log.warn(`A storage task took ${((Date.now() - began) / 1000).toFixed(1)} s. Saving may lag behind your writing.`, 'storage');
      }
    });
    chain = done.catch(report);
    return done;
  };
  // Much faster than a JSON round trip: ink points are plain numbers, so a slice copies them.
  const copyPage = (data) => ({ ...data, items: data.items.map((s) => (s.p ? { ...s, p: s.p.slice() } : JSON.parse(JSON.stringify(s)))) });
  let since = 0; // oldest unsaved change
  function flush() {
    clearTimeout(timer); since = 0;
    if (dirty) {
      const [id, data] = dirty; dirty = null;
      data.items.forEach((s) => { s.id ||= uid(); });
      const copy = copyPage(data);
      serial(async () => { await Sync.trackPage(id, await Store.get('page:' + id), copy); await Store.set('page:' + id, copy); thumbStale(id, copy); Log.debug(`Saved page: ${copy.items.length} item(s)`, 'editor'); });
    }
    return chain;
  }
  const saveTree = () => { keepPrefs(); serial(async () => { await Store.set('tree', tree); await Sync.trackTree(tree); }); };
  Ink.hooks.change = () => { if (!openId) return; dirty = [openId, Ink.page]; since ||= Date.now(); saveSoon(); Bus.emit('page'); };
  // Saves after a pause, but never leaves work unsaved for much more than a minute.
  function saveSoon() { clearTimeout(timer); timer = setTimeout(() => { if (!Ink.busy) flush(); }, Math.max(0, Math.min(3000, since + 60000 - Date.now()))); }
  Bus.on('idle', () => { if (dirty) saveSoon(); });
  Ink.hooks.draft = (data) => { if (!openId) return; dirty = [openId, data]; clearTimeout(timer); timer = setTimeout(flush, 500); };
  addEventListener('pagehide', () => { Ink.finishText(); flush().then(Sync.flush); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { Ink.finishText(); flush().then(Sync.flush); window.desktop?.flush(); } });
  navigator.storage?.persist?.();

  const dateText = (t) => { // as OneNote on iPad prints it; the tab splits the date and time columns
    const d = new Date(t), part = (o) => d.toLocaleDateString('en-GB', o);
    return `${part({ weekday: 'long' })}, ${part({ day: 'numeric', month: 'long', year: 'numeric' })}\t${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
  };
  const headerOf = (p) => ({ title: p.title, date: dateText(p.created), editable: true });
  let loading = 0;
  // Every open page has the design tools, in the Layout panel.
  async function openPage() {
    if (SideMode.reading) return; // the canvas is showing a page to be read
    const n = ++loading, p = curPage();
    // A read-only page is shown like no page is open for editing: nothing on it can be saved.
    const frozen = !!p && Inbox.frozen(p.id);
    Ink.finishText(); flush();
    if (started && quick && quick.id !== p?.id) settleQuick();
    $('empty').hidden = !!p;
    $('empty').textContent = openBooks().length ? 'Add a section, then a page.' : 'All notebooks are closed. Open one from More Notebooks.';
    await serial(async () => {
      const data = p && ((frozen ? { template: 'blank', items: [] } : await Store.get('page:' + p.id)) || { ...(await Library.fresh(curSection().template)), items: [] });
      if (n !== loading) return;
      flush(); // ink drawn while this page was loading stays with the old one
      openId = frozen ? null : p?.id || null;
      if (p) remember(p.id);
      if (p) Log.debug(`Opened page “${p.title}” · ${data.items.length} item(s)`, 'editor');
      PageLock.load(data || null, p && headerOf(p), frozen ? 'Built-in · Read only' : '');
      Bus.emit('open');
    });
  }

  Ink.hooks.header = (kind, box) => {
    const id = openId, find = () => sections().flatMap((x) => x.pages).find((p) => p.id === id), p = find();
    if (!p || (kind === 'title' && Inbox.isAuto(p.title))) return;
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
  const previewOf = (data) => (data?.items || []).filter((s) => s.t === 'text' && !s.tp).map((s) => s.s).join(' ').replace(/\s+/g, ' ').trim().slice(0, 80);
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
  // What the list menu's "all" buttons do to notebooks, sections and pages.
  const listCommands = (kind) => ({
    can: (id) => !Inbox.locked(id),
    select: (ids) => { clearPicked(); startPicking(kind); picking = true; ids.filter((id) => pickable(kind, id)).forEach((id) => picked.add(id)); if (kind === 'object') toPage(); else paintPicked(); },
    unselect: () => clearPicked(),
    category: (ids) => categoryItems(kind, ids),
    labels: (ids) => labelItems(kind, ids),
    remove: async (ids) => { if (await ask(`Move ${word(kind, ids.length)} to the trash?`, null)) { pickKind = kind; await trashItems(kind, ids); } }
  });
  const bar = (id, host, kind, noun, more = {}) => ListBar({ id, before: $(host), noun, get: (e) => e[0], name: (o) => o.name || o.title || '', onChange: () => renderLists(), commands: listCommands(kind), ...more });
  const bars = {
    book: bar('books', 'recentBtn', 'book', 'notebooks'), // above Recent notes, level with the other headers
    section: bar('sections', 'tabs', 'section', 'sections'),
    page: bar('pages', 'pageList', 'page', 'pages', { labels: ([p, x]) => [...new Set(labelsOf(x, p))] })
  };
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
  function editCategory(kind, id) {
    const obj = locate(kind, id)?.obj;
    if (!obj) return;
    const name = obj.name || obj.title;
    Meta.pick({ kind: 'category', title: `Category for ${name}`, selected: obj.cat ? [obj.cat] : [], onChange: ([v]) => {
      const now = locate(kind, id)?.obj;
      if (!now) return;
      now.cat = v || ''; Log.audit(`Changed the category of “${name}”`); relist();
    } });
  }
  // How each kind of row looks and opens. What it is and what it takes is in nodes.js.
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  // Columns: 3 = notebooks, sections and pages; 2 = notebooks folded away.
  const fly = (depth) => { $('nav').dataset.depth = depth; };
  const meta = ({ key, label, icon }) => ({ key, label, icon });
  const LEVELS = {
    book: { ...meta(TYPES.book), footer: true, host: 'bookList', sub: (n) => plural(n.sections.length, 'section'),
      selected: (n) => n.id === tree.sel.nb, open: (n) => { recentView = false; openSection(n, n.sections[0]); }, add: () => addBook(),
      decorate: (el, n) => el.style.setProperty('--c', Look.bookColour(n)) },
    section: { ...meta(TYPES.section), footer: true, host: 'tabs', sub: (x) => plural(x.pages.length, 'page'),
      selected: (x) => x.id === tree.sel.sec, open: (x, nb) => openSection(nb, x), add: () => addSection(curBook()) },
    page: { ...meta(TYPES.page), footer: true, host: 'pageList',
      sub: (p, sec) => (bars.page.filtering() || recentView ? sec.name : ''),
      selected: (p) => p.id === tree.sel.page, add: () => addPage(),
      open: (p, sec) => {
        tree.sel = { nb: tree.sel.nb, sec: sec.id, page: p.id }; relist(); openPage(); ObjectPanel.reveal();
        if (ObjectPanel.isOpen && innerWidth > 600 && innerWidth < 1100) fly(2); // room for the page
      },
      decorate: pageExtras }
  };
  LEVELS.group = { ...meta(TYPES.group), host: 'tabs', selected: () => false, add: () => addGroup(curBook()),
    sub: (g, nb) => plural(nb.sections.filter((x) => x.group === g.id).length, 'section'),
    open: (g) => folds.toggle(g.id) };
  // Which section groups are folded, for the sidebar and the Move dialog alike.
  const folds = {
    shut: (id) => !!tree.closed?.[id],
    toggle: (id) => { const c = (tree.closed ||= {}); if (c[id]) delete c[id]; else c[id] = 1; relist(); }
  };
  // Section groups nest like OneNote.
  function outline(nb) {
    const under = (gid) => { const { sections: list, groups } = childrenOf(nb, gid); return [...list.map((x) => [x, 'section']), ...groups.map((g) => [g, 'group'])]; };
    const rows = (list) => flatten(list, ([x, kind]) => (kind === 'group' && !folds.shut(x.id) ? under(x.id) : []))
      .map(([[x, kind], depth]) => [x, nb, kind, depth]);
    return grouped(under(''), ([x]) => x, 'sections', rows);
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
      move: Inbox.locked(p.id) ? null : () => movePicker('page', [p.id]),
      copy: () => duplicate(p.id),
      trash: Inbox.locked(p.id) ? null : { title: 'Move page to trash', run: () => remove('page', p.id) }
    });
    el.append(bar); watcher.observe(note);
  }
  function row(kind, obj, parent) {
    const level = LEVELS[kind];
    const el = treeRow('div', { kind, obj, name: obj[level.key], sub: level.sub(obj, parent), selected: level.selected(obj), shut: kind === 'group' && folds.shut(obj.id) });
    const span = el.querySelector(':scope > span');
    const dots = document.createElement('button'); dots.className = 'dots'; dots.textContent = '⋯';
    dots.onclick = (e) => { e.stopPropagation(); const r = dots.getBoundingClientRect(); itemMenu(kind, obj.id, r.left, r.bottom); };
    el.append(dots);
    if (kind === 'page' && inBasket(obj.id)) span.querySelector('.chips')?.remove();
    level.decorate?.(el, obj);
    el.onclick = (e) => {
      if (pickClick(e, kind, obj.id)) return;
      if (e.detail === 2 && !document.body.classList.contains('ph')) rename(obj, level.key); else level.open(obj, parent); // second click renames
    };
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!nodeDrag.active) rowMenu(kind, obj.id, e.clientX, e.clientY); });
    nodeDrag.attach(el);
    return el;
  }
  // One list for any level: its nodes, then the ghost "new" button.
  function renderLevel(kind, entries, canAdd = true, more = []) {
    const level = LEVELS[kind];
    const ghost = (k) => { const b = document.createElement('button'); b.className = 'plus'; b.textContent = b.title = `+ New ${LEVELS[k].label.toLowerCase()}`; b.onclick = LEVELS[k].add; return b; };
    $(level.host).replaceChildren(...elements(entries, ([obj, parent, k = kind, depth = 0]) => {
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
  const isTemplates = (sec) => !!tree.notebooks.find((n) => n.id === Inbox.TEMPLATES)?.sections.includes(sec);
  function renderLists() {
    $('newFromTpl').hidden = isTemplates(curSection());
    Manager.refresh();
    Inbox.arrange(tree);
    libraryGroup([
      extraRow('more', { el: $('moreBooks'), count: tree.notebooks.length - openBooks().length, onclick: showMore }),
      extraRow('trash', { el: $('trashBtn'), count: (tree.bin || []).length })
    ], $('library'));
    document.body.classList.toggle('recent', recentView);
    $('recentBtn').classList.toggle('on', recentView);
    if (SideMode.on) { document.body.classList.remove('recent'); SideMode.render(); return; }
    const nb = curBook(), sec = curSection();
    tree.sel.nb = nb?.id;
    // A searched, sorted or grouped list is shown with group headings; otherwise the stored order.
    const listed = ({ groups }) => groups.flatMap(([title, list]) => [...(title ? [{ head: title }] : []), ...list]);
    const books = openBooks().map((n) => [n]), shownBooks = bars.book.apply(books);
    shown.book = listed(shownBooks).filter((x) => !x.head).map(([n]) => n.id);
    renderLevel('book', arranged(shownBooks, ([n]) => n, 'notebooks'));
    const shownSections = bars.section.apply((nb?.sections || []).map((x) => [x, nb]));
    const sectionRows = bars.section.arranged ? arranged(shownSections, ([x]) => x, 'sections') : outline(nb).filter((e) => e.head || e[2] !== 'section' || !bars.section.isHidden([e[0]]));
    shown.section = sectionRows.filter((x) => !x.head && (x[2] || 'section') === 'section').map(([x]) => x.id);
    renderLevel('section', sectionRows, !!nb, ['group']);
    $('colTitle').textContent = recentView ? 'Recent notes' : nb?.name || '';
    const ids = recentIds(), every = openSections().flatMap((x) => x.pages.map((p) => [p, x]));
    const source = recentView ? ids.map((id) => every.find(([p]) => p.id === id)).filter(Boolean)
      : (bars.page.searching ? (nb?.sections || []) : [sec].filter(Boolean)).flatMap((x) => x.pages.map((p) => [p, x]));
    const fixed = !recentView && sec?.id === Inbox.SECTION;
    const shownPages = bars.page.apply(fixed ? sec.pages.map((p) => [p, sec]) : source, fixed);
    $('pageCount').textContent = shownPages.found.length;
    if (!bars.page.arranged && !recentView && !fixed) {
      const all = shownPages.groups.flatMap(([, list]) => list), pinned = all.filter(([p]) => p.pin);
      const rest = all.filter(([p]) => !p.pin);
      // With built-in pages the headings are theirs and yours, as for sections and notebooks; pinned ones just come first.
      if (pinned.length) shownPages.groups = all.some(([p]) => p.special) ? [['', [...pinned, ...rest]]]
        : [['Pinned', pinned], ['Pages', rest]].filter(([, list]) => list.length);
    }
    shown.page = listed(shownPages).filter((x) => !x.head).map(([p]) => p.id);
    if (!nodeDrag.active) for (const id of picked) if (!shown[pickKind].includes(id)) picked.delete(id);
    renderLevel('page', recentView ? listed(shownPages) : arranged(shownPages, ([p]) => p, 'pages'), !!sec);
    paintPicked();
    if (shownPage !== tree.sel.page) { shownPage = tree.sel.page; $('pageList').querySelector('.item.sel')?.scrollIntoView({ block: 'nearest' }); }
    windowTitle();
  }
  // A view over the page is named in the title; otherwise the open page is.
  function windowTitle() {
    if (SideMode.reading) return;
    const over = document.body.classList, p = curPage();
    const view = over.contains('mgrview') ? { labels: 'Labels', categories: 'Categories' }[$('dock').dataset.on] : '';
    const title = view || p?.title;
    document.title = title ? `${title}  -  Ink Notes` : 'Ink Notes';
    $('winTitle').textContent = view || curBook()?.name || 'Ink Notes';
  }

  // The node model: finding, moving and dropping (see nodes.js).
  const nodes = createNodes({
    tree: () => tree, uid, newSection, fly,
    reselect: () => reselect(), moved: () => paintPicked(),
    arranged: (kind) => !!bars[kind]?.arranged,
    unordered: (pageId) => recentView || bars.page.arranged || inBasket(pageId),
    trash: (kind, ids) => (ids.length === 1 && kind !== 'object' ? remove(kind, ids[0]) : trashItems(kind, ids)),
    moveObjects: (ids, sec, page) => moveObjects(ids, sec, page)
  });
  const { locate } = nodes;
  const { lostSection, lostBook } = nodes.move;
  async function rename(old, key) {
    if (Inbox.locked(old.id) || (key === 'title' && Inbox.isAuto(old.title))) return;
    const name = await InlineRename(document.querySelector(`#nav .item[data-id="${CSS.escape(old.id)}"] span`), old[key]);
    const obj = [...tree.notebooks, ...tree.notebooks.flatMap(groupsOf), ...sections(), ...sections().flatMap((x) => x.pages)].find((o) => o.id === old.id);
    if (!name || !obj || (key === 'title' && Inbox.isAuto(name))) return; // automatic names are never typed
    Log.audit(`Renamed “${obj[key]}” to “${name}”`); obj[key] = name; saveTree(); renderLists(); windowTitle();
    const p = curPage(); if (p) Ink.header(headerOf(p));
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
    // built-in ids are never marked as deleted, whatever an entry holds: that mark would reach every device
    serial(async () => { await Sync.remove([...ids].filter((id) => !Inbox.locked(id))); await Store.del(pages.map((p) => 'page:' + p)); });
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
  // Hands the canvas and the sidebar to a read-only view. Nothing is open for editing meanwhile.
  async function borrowCanvas() {
    Ink.finishText(); View.setTab('draw'); clearPicked(); await flush();
    // whatever page was still loading is dropped
    loading++; openId = null; recentView = false; 
    document.body.classList.remove('recent'); fly(3); View.showSidebar();
  }
  async function browseTemplates(actions) {
    await borrowCanvas();
    TemplateView.enter({
      book: () => tree.notebooks.find((n) => n.id === Inbox.TEMPLATES), outline, folds, date: dateText,
      closed: () => { renderLists(); openPage(); }
    }, actions);
  }
  async function showTrash() {
    await borrowCanvas();
    Trash.enter({
      bin: () => tree.bin || [], live: () => tree.notebooks, ask, lift, menu, date: dateText,
      exit: () => { renderLists(); openPage(); },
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
    const at = locate('page', id), copy = { ...plain(at.obj), id: uid(), title: inBasket(id) ? Inbox.nextTitle(tree) : Inbox.isAuto(at.obj.title) ? 'Untitled page' : at.obj.title, created: Date.now() };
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
      ['Rename', () => rename(obj, key)], ['Copy name', () => navigator.clipboard.writeText(obj[key])], ['Category…', () => editCategory(kind, id)], ['Labels…', () => editLabels(kind, id)]];
    if (pickable(kind, id)) e.push(['Select', () => selectOne(kind, id)]);
    if (kind === 'group') e.push(['New section here', () => addSection(parent, id)], ['New section group here', () => addGroup(parent, id)]);
    if (kind === 'book') e.push(['New section', () => addSection(obj)], ['New section group', () => addGroup(obj)], ['New notebook', addBook], ['Close notebook', () => closeBook(id)]);
    if (kind === 'section') e.push(['New page here', () => { openSection(parent, obj); addPage(); }], ...(isTemplates(obj) ? [] : [['New page from template…', () => { openSection(parent, obj); Library.newPage(); }], ['Default template for new pages…', () => Library.setDefault(obj)]]),
      ...(String(obj.template).startsWith('t:') ? [['No default template', () => { obj.template = 'blank'; saveTree(); }]] : []),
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
      e.splice(0, e.length, ...['Open', 'Rename', obj.pin ? 'Unpin page' : 'Pin page', 'Category…', 'Labels…'].map(pick), line,
        ...['New page', 'Duplicate', 'Copy name', 'Select'].map(pick), line,
        ...(isTemplates(parent) ? [] : [['New page from template…', () => { pickThis(); Library.newPage(); }], ['Apply template…', () => { pickThis(); Library.applyTo(); }]]),
        ...(parent.id && tree.notebooks.find((n) => n.id === Inbox.TEMPLATES)?.sections.includes(parent)
          ? []
          : [['Save as template…', async () => { pickThis(); await openPage(); Library.savePage(); }]]), line,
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

  // "Move to": builds the tree of destinations; picker.js shows it.
  // Pages go into sections; sections and section groups go into notebooks or section groups.
  function movePicker(kind, ids) {
    const things = kind === 'object';
    if (!things) ids = ids.filter((id) => !Inbox.locked(id) && locate(kind, id));
    if (!ids.length || (things && !openId)) return;
    const found = things ? [] : ids.map((id) => locate(kind, id));
    const homes = new Set(things ? [openId] : found.map((f) => (kind === 'page' ? f.parent.id : groupOf(f.parent, f.obj) || f.parent.id)));
    const own = new Set(kind === 'group' ? found.flatMap((f) => subtree(f.parent, f.obj.id).groups.map((g) => g.id)) : []);
    const node = (type, obj, nb, kids, sec) => ({ type, obj, nb, kids, sec, name: obj.name ?? obj.title });
    const pagesOf = (nb, sec) => [node('new', { id: `${sec.id}:new`, name: 'New page' }, nb, [], sec), ...sec.pages.filter((p) => !Inbox.frozen(p.id)).map((p) => node('page', p, nb, [], sec))];
    const inside = (nb, gid) => {
      const { sections: list, groups } = childrenOf(nb, gid);
      return [
        ...(kind === 'page' || things ? list.map((x) => node('section', x, nb, things ? pagesOf(nb, x) : [])) : []),
        ...groups.filter((g) => !own.has(g.id)).map((g) => node('group', g, nb, inside(nb, g.id)))
      ];
    };
    // Closed notebooks are offered only once “More Notebooks” is pressed.
    const roots = tree.notebooks.map((nb) => ({ ...node('book', nb, nb, inside(nb, '')), closed: !!tree.shut?.[nb.id] }));
    const name = found[0]?.obj.name ?? found[0]?.obj.title;
    Picker.open({
      title: things ? `Move ${ids.length > 1 ? `${ids.length} objects` : 'object'}` : ids.length > 1 ? `Move ${word(kind, ids.length)}` : `Move “${name}”`,
      hint: things ? 'Choose a page' : kind === 'page' ? 'Choose a section' : 'Choose a notebook or section group',
      placeholder: things ? 'Find a page or section' : kind === 'page' ? 'Find a section' : 'Find a notebook or group',
      roots, folds,
      trashCount: (tree.bin || []).length,
      onTrash: () => trashItems(kind, ids), // offers Undo, like the sidebar
      canTake: (n) => (things ? n.type === 'page' || n.type === 'new' : kind === 'page' ? n.type === 'section' : n.type === 'book' || n.type === 'group'),
      isHere: (n) => homes.size === 1 && homes.has(n.obj.id),
      hereText: things ? 'Move to bottom' : '',
      onPick: (n) => {
        const to = n.obj.id;
        if (things) return moveObjects(ids, n.sec, n.type === 'page' ? n.obj : undefined);
        if (ids.length === 1) return moveItem(kind, ids[0], n.type, to);
        if (kind === 'page') return nodes.move.pages(ids, to);
        nodes.move.sections(ids, n.nb.id, n.type === 'group' ? to : '');
      }
    });
  }

  // Moves one item before or after a sibling, or into a container.
  function moveItem(kind, id, targetKind, targetId, after) {
    nodes.get(targetKind, targetId)?.dropPlan({ kind, ids: [id] }, { after })?.run();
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
  function clearPicked() {
    const had = pickKind === 'object' && picked.size;
    picked.clear(); picking = false; anchor = null;
    if (had) toPage(); else paintPicked();
  }
  // Object rows and the ink on the page are one selection. fromPage: it was last made on the page,
  // where Delete and Escape keep their page meaning.
  let fromPage = false;
  function toPage() {
    fromPage = false;
    const ids = [...picked];
    if (ids.length && !['select', 'lasso'].includes(s.tool)) setTool('select');
    if (openId && Ink.page) Ink.focusObject(ids, false);
    paintPicked();
  }
  function fromSelection() {
    const ids = Ink.selectedObjects;
    if (pickKind !== 'object') {
      if (!ids.length) return;
      picked.clear(); picking = false; pickKind = 'object';
    }
    const unseen = Model.hiddenIds(Ink.page?.items || []); // hidden objects can be picked in the list only
    const seen = [...picked].filter((id) => !unseen.has(id));
    if (seen.length === ids.length && ids.every((id) => picked.has(id))) return;
    const keep = ids.length ? [...picked].filter((id) => unseen.has(id)) : [];
    picked.clear(); for (const id of [...keep, ...ids]) picked.add(id);
    fromPage = true; anchor = ids[0] ?? null;
    if (!ids.length) picking = false;
    paintPicked();
  }
  Bus.on('selection', fromSelection);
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
    if (kind === 'object') toPage(); else paintPicked();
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
  function categoryItems(kind, ids) {
    const own = () => ids.map((id) => itemOf(kind, id)).filter(Boolean);
    const first = own(), same = first.every((o) => o.cat === first[0].cat) ? first[0]?.cat : '';
    Meta.pick({ kind: 'category', title: `Category for ${word(kind, first.length)}`, selected: same ? [same] : [], onChange: ([v]) => {
      for (const o of own()) o.cat = v || '';
      relist();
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
      ['Danger'], [`Ungroup ${word(kind, ids.length)} (keep ink)`, () => { clearPicked(); ObjectPanel.ungroup(ids); }],
      [`Delete ${word(kind, ids.length)} and ink`, () => trashItems(kind, ids), { key: 'Del', danger: true }]]);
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
      ...(basketOnly(ids) ? [] : [['Category…', () => categoryItems(kind, free)], ['Labels…', () => labelItems(kind, free)],
        ...(kind === 'page' ? [['Pin pages', () => pinPages(free, 1)], ['Unpin pages', () => pinPages(free, 0)]] : []),
        ['Arrange'], ['Move to top', () => sendToEnd(kind, free, -1)], ['Move to bottom', () => sendToEnd(kind, free, 1)]]),
      ['Export'], ['Send to OneNote', () => OneNote.exportNotes(scope, false, ids)], ['Export as PDF', () => exportPdf(scope, ids)],
      ['Selection'], ['Select all', () => selectAll(kind)], ['Clear selection', clearPicked, { key: 'Esc' }],
      ['Danger'], [`Move ${ids.length} to trash`, () => trashItems(kind, ids), { key: 'Del', danger: true }]]);
  }
  function selectAll(kind = pickKind) {
    startPicking(kind);
    shown[kind].filter((id) => pickable(kind, id)).forEach((id) => picked.add(id)); picking = true;
    if (kind === 'object') toPage(); else paintPicked();
  }
  // What a right-click or long press on a row opens.
  function rowMenu(kind, id, x, y) {
    if (kind === pickKind && picked.has(id) && picked.size > 1) return bulkMenu(x, y);
    if (picked.size || picking) clearPicked();
    if (kind === 'object') ObjectPanel.menu(id, x, y); else itemMenu(kind, id, x, y);
  }
  function selectOne(kind, id) { startPicking(kind); picking = true; picked.add(id); anchor = id; if (kind === 'object') toPage(); else paintPicked(); }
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
    const copy = { ...plain(page), id: uid(), title: sec.id === Inbox.SECTION && auto ? Inbox.nextTitle(tree) : auto ? 'Untitled page' : page.title, created: Date.now() };
    const data = await serial(() => Store.get('page:' + page.id));
    if (data) await serial(async () => { const next = { ...data, items: Ink.remap(data.items, uid) }; await Sync.trackPage(copy.id, null, next); await Store.set('page:' + copy.id, next); });
    sec.pages.splice(at, 0, copy);
  }
  async function cloneSection(sec, name) {
    const copy = { ...plain(sec), id: uid(), name, pages: [] };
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
      if (kind === 'page') nodes.move.pages(ids, sec.id, beside, true);
      else if (kind === 'section') nodes.move.sections(ids, nb.id, sec ? groupOf(nb, sec) : '', beside, true);
      else nodes.move.books(ids, beside, true);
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
        const copy = { ...plain(obj), id: uid(), name: freeName(tree.notebooks, obj.name), open: true, groups: groupsOf(obj).map((g) => ({ ...plain(moved(g)), id: gids.get(g.id) })), sections: [] };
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
    Ink.addItems(ObjectNode.unpack(Inbox.below(file, Ink.page.items), Ink.page.items, uid, true));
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
    if (e.defaultPrevented || SideMode.on || !$('lockscreen').hidden || !$('logs').hidden || !$('menu').hidden || document.querySelector('dialog[open]') || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    const some = (picked.size || picking) && !(pickKind === 'object' && fromPage), kind = some ? pickKind : listKind, mod = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey, k = e.key.toLowerCase();
    if (!kind) return;
    // an object shown from its list has its ink selected, which must not block deleting the selection
    if (k === 'escape' && some) clearPicked();
    else if (k === 'delete' && picked.size > 1 && (pickKind === 'object' ? !fromPage : !Ink.selected)) trashItems(pickKind, bulk());
    else if (mod && k === 'a') selectAll(kind);
    else if (mod && (k === 'c' || k === 'x') && !String(getSelection())) { if (!copyItems(kind, k === 'x')) return; }
    else if (mod && k === 'v' && clipped) { if (!e.repeat) pasteItems(); }
    else return;
    e.preventDefault(); e.stopPropagation();
  }, true);
  // Writing on the page ends the selection, so Delete cannot hit anything by surprise.
  $('stage').addEventListener('pointerdown', () => { if (pickKind !== 'object' && (picked.size || picking)) clearPicked(); });

  const glide = (change) => glideRows('#bookList .item, #tabs .item, #pageList .item', change);

  // Drag and drop of every sidebar row and object card (gesture: drag.js, rules: nodes.js).
  const nodeDrag = createNodeDrag({
    nodes, glide, render: () => renderLists(), reselect: () => reselect(),
    current: (kind) => { const now = kind === 'book' ? curBook() : curSection(); return now && nodes.get(kind, now.id); },
    selection: () => ({ ...tree.sel }), restore: (sel) => { tree.sel = sel; },
    // What travels with the grabbed row: the whole selection if it is part of one.
    lift: (kind, id) => {
      if (pickKind !== kind || !picked.has(id)) { clearPicked(); return [id]; }
      return picked.size > 1 ? bulk() : [id];
    },
    longPress: (kind, id, x, y) => { if (picking && kind === pickKind) pickClick({}, kind, id); else rowMenu(kind, id, x, y); paintPicked(); }
  });
  // On a narrow screen the notebooks get out of the way as soon as the page is touched.
  // On a touch screen the Pencil also puts the notebooks column away. That press leaves no mark, as the page moves under it.
  $('stage').addEventListener('pointerdown', (e) => {
    const away = e.pointerType === 'pen' && matchMedia('(pointer: coarse)').matches;
    const open = !View.sidebarHidden;
    // The Pencil puts away only the notebooks column; sections and pages stay until full screen.
    if (away && innerWidth > 600) {
      if (open && $('nav').dataset.depth === '3') { e.preventDefault(); e.stopPropagation(); fly(2); }
      return;
    }
    if (open && innerWidth <= 600) { e.preventDefault(); e.stopPropagation(); }
    if (innerWidth < 900) View.hideSidebar();
  }, true);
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

  // Dated, numbered names belong to the In Basket only; pages anywhere else are ordinary untitled pages.
  const titleIn = (secId) => (secId === Inbox.SECTION ? Inbox.nextTitle(tree) : undefined);
  async function addPage(key) {
    SideMode.leave();
    const sec = curSection(); if (!sec) return;
    bars.page.reset(); // a new page has no labels, so a filter would hide it
    const p = newPage(titleIn(sec.id)); sec.pages.push(p); Log.audit(`Added page to “${sec.name}”`);
    await flush(); // the template may be the page just written on
    const t = await Library.fresh(typeof key === 'string' ? key : isTemplates(sec) ? 'blank' : sec.template), items = Ink.remap(t.items, uid);
    serial(async () => { const data = { template: t.template, items }; await Sync.trackPage(p.id, null, data); await Store.set('page:' + p.id, data); });
    tree.sel.page = p.id; saveTree(); renderLists(); openPage();
  }
  const { settleQuick, setQuick } = createQuick({
    get quick() { return quick; }, set quick(v) { quick = v; },
    get flush() { return flush; },
    get serial() { return serial; },
    get locate() { return locate; },
    get tree() { return tree; },
    get thumbs() { return thumbs; },
    get reselect() { return reselect; },
    get saveTree() { return saveTree; },
    get renderLists() { return renderLists; },
    get capturing() { return capturing; }, set capturing(v) { capturing = v; },
    get openId() { return openId; },
    get recentView() { return recentView; }, set recentView(v) { recentView = v; },
    get addPage() { return addPage; },
    get choose() { return choose; },
    get toolbar() { return toolbar; },
    get openPage() { return openPage; },
    get curPage() { return curPage; },
    get started() { return started; },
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

  const { keepPrefs, choose, toolbar, setTool, state, s, GROUPS, seen, pens, movePen, popup, KINDS, currentPen } = createPens({
    get tree() { return tree; },
    get PENS() { return PENS; },
    get saveTree() { return saveTree; },
    get SIZES() { return SIZES; },
    get MARK() { return MARK; },
    get INK() { return INK; },
    get openId() { return openId; },
    get flush() { return flush; },
    get serial() { return serial; },
    get thumbStale() { return thumbStale; },
    get openPage() { return openPage; },
    get below() { return below; },
  });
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
  // Changes records on every page, trash included, after a category or label is renamed or deleted.
  async function retag(change) {
    Ink.finishText(); await flush();
    const moved = (before, after) => after.some((s, i) => s !== before[i]);
    for (const p of [...sections().flatMap((x) => x.pages), ...(tree.bin || []).flatMap(pagesIn)]) {
      if (p.id === openId && Ink.page) {
        const items = Ink.page.items, next = items.map(change);
        if (moved(items, next)) Ink.replaceItems(next);
      } else await serial(async () => {
        const data = await Store.get('page:' + p.id);
        if (!data) return;
        const next = { ...data, items: data.items.map(change) };
        if (!moved(data.items, next.items)) return;
        await Sync.trackPage(p.id, data, next); await Store.set('page:' + p.id, next); thumbStale(p.id);
      });
    }
    await flush();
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
      for (const r of Model.group(items, (s) => !s.sheet)) out.push({ pageId: p.id, ...r });
    }
    return out;
  }
  // Brings the sidebar forward with all three columns, for a view that borrows it.
  const showColumns = () => { recentView = false; document.body.classList.remove('recent'); clearPicked(); fly(3); View.showSidebar(); PhoneUI.lists(); };
  // Brings a table row into view once the table has drawn, ready to edit.
  function showRow(id, tries = 40) {
    const tr = document.querySelector(`tr[data-id="${CSS.escape(id)}"]`);
    if (!tr) { if (tries) setTimeout(() => showRow(id, tries - 1), 50); return; }
    tr.scrollIntoView({ block: 'center' });
    tr.animate([{ background: 'color-mix(in srgb, var(--accent) 45%, transparent)' }, { background: 'transparent' }], 1600);
  }
  Manager.init({
    showColumns, relist: () => renderLists(), title: () => windowTitle(),
    current: () => ({ Page: curPage()?.id, Section: curSection()?.id, Notebook: curBook()?.id }),
    // Shows a page on the canvas while the sidebar stays as the view filled it.
    peek: async (nbId, secId, pageId, objId) => {
      tree.sel = { nb: nbId, sec: secId, page: pageId };
      saveTree(); await openPage(); renderLists(); windowTitle();
      if (objId) Ink.focusObject(objId, true);
    },
    tree: () => tree, records: allRecords, saveObject, ask: (...args) => ask(...args),
    changed: () => { saveTree(); renderLists(); ObjectPanel.refresh(true); },
    // Leaves the manager and shows the notebook, section, page or object that was clicked.
    go: async (nbId, secId, pageId, objId, row) => {
      const nb = tree.notebooks.find((n) => n.id === nbId), sec = nb?.sections.find((x) => x.id === secId) || nb?.sections[0];
      if (!nb) return;
      if (tree.shut) delete tree.shut[nb.id];
      recentView = false;
      tree.sel = { nb: nb.id, sec: sec?.id, page: pageId || sec?.pages[0]?.id };
      View.setTab('draw');
      saveTree(); renderLists(); await openPage();
      if (row) { View.setTab('sheet'); showRow(objId); }
      else if (objId) { ObjectPanel.reveal(); Ink.focusObject(objId); }
    }
  });
  Meta.init({
    uid, ask: (...args) => ask(...args), tree: () => tree, objects: allObjects, saveObject, retag,
    drop: (ids) => serial(() => Sync.remove(ids)),
    openManager: (kind) => View.setTab(kind === 'label' ? 'labels' : 'categories'),
    changed: (reload) => { saveTree(); renderLists(); if (reload) Sheet.reload(); ObjectPanel.refresh(true); Bus.emit('render'); }
  });
  // Objects move with their ink, properties and sheet rows, to the bottom of the chosen page.
  async function moveObjects(ids, sec, target) {
    Ink.finishText(); await flush();
    const from = openId, source = Ink.page;
    if (!from) return;
    const objs = source.items.filter((s) => s.t === 'obj' && ids.includes(s.id));
    if (!objs.length || (target && Inbox.frozen(target.id))) return;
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
    draggable: (el) => nodeDrag.attach(el), dragging: () => nodeDrag.active,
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
    destroy: (ids) => { Ink.deleteObjects(ids); saveTree(); Sheet.reload(); },
    page: () => (openId ? Ink.page : null), pageId: () => openId, ask: (...args) => ask(...args),
    uid, add: (records) => { Ink.addItems(records); saveTree(); Sheet.reload(); }, deliver: (blob, name) => deliver(blob, name),
    save: (obj) => { Ink.putObject(obj); Sheet.reload(); },
    drop: (id) => { Ink.dropObject(id); Sheet.reload(); },
    copy: (ids) => { Ink.copyObjects(ids); saveTree(); Sheet.reload(); },
    saveMany: (list) => { if (list.length) { Ink.putObjects(list); Sheet.reload(); } },
    tool: (name) => setTool(name), currentTool: () => s.tool,
    show: (id, move = false) => Ink.focusObject(id, move), filter: (ids) => Ink.filter(ids),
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
    closed: () => { if (View.tab === 'sheet') View.setTab('draw'); }
  });
  $('selObj').onclick = () => {
    if (!Ink.selected) return;
    const obj = Model.create();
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
  // The header is the same everywhere; full screen only puts the sidebar away.
  $('toggleNav').onclick = View.toggleSidebar;
  $('fullBtn').onclick = View.toggleFull;
  const paintFull = () => {
    const on = View.sidebarHidden, b = $('fullBtn');
    if (b.getAttribute('aria-pressed') === String(on)) return;
    b.setAttribute('aria-pressed', on); b.title = on ? 'Exit full screen' : 'Full screen'; b.innerHTML = Icons.svg(on ? 'collapse' : 'expand');
  };
  new MutationObserver(paintFull).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  paintFull();
  $('quickPage').onclick = () => $('newPage').click();
  // Results are listed in the sidebar, so typing a search leaves full screen to show them.
  $('search').addEventListener('input', () => { if ($('search').value && View.isFull) View.showSidebar(); });
  Paper.dark = !tree.lightPaper;
  const theme = () => document.body.classList.toggle('light', !Paper.dark);
  const toggleTheme = () => { Paper.dark = !Paper.dark; tree.lightPaper = !Paper.dark; tree.paperAt = Date.now(); theme(); thumbs.clear(); saveTree(); renderLists(); Ink.invalidate(); toolbar(); };
  theme();
  const help = () => ask(Inbox.shortcut.get() + ' open or close quick capture\n' + TOOLS.map(([n, , key]) => key + ' ' + n.toLowerCase()).join(', ') + '\nCtrl+Z undo, Ctrl+Y redo, Delete removes a selection\nIn a list: Ctrl or Shift+click selects, Ctrl+A all, Ctrl+C, X, V copy, cut, paste\nPinch or Ctrl+wheel to zoom, two fingers to move\nHold or right-click a tab or page for its menu; hold and drag to move it', null);
  const below = (el, entries) => { const r = el.getBoundingClientRect(); menu(r.left, r.bottom + 4, entries); };
  Commands.define([
    ['sync', 'Sync center', () => Account.center()], ['templates', 'Templates notebook', () => Library.open()], ['replay', 'Replay ink', () => Ink.replay()],
    ['logs', 'Activity log', () => $('open-logs').click()], ['help', 'Help and shortcuts', help],
    ['theme', 'Light appearance', () => toggleTheme(), () => ({ on: !Paper.dark })],
  ]);
  $('more').onclick = () => below($('more'), Commands.menu('App', ['sync', 'templates', 'replay', 'logs', 'help']));
  // Every import and export lives behind this one button, including those of the open sheet and objects.
  $('export').onclick = () => below($('export'), [

    ['PDF'], ['This page', () => exportPdf('page')], ['This section', () => exportPdf('section')], ['This notebook', () => exportPdf('book')],
    ['Image'], ['This page as PNG', exportPng],
    ['Objects'], ...ObjectPanel.transfer(),
    ['OneNote'], ['Send page', () => OneNote.exportNotes('page')], ['Send section', () => OneNote.exportNotes('section')], ['Send notebook', () => OneNote.exportNotes('book')], ['Send everything', () => OneNote.exportNotes('all')], ['Import from OneNote…', OneNote.importNotes],
    ['OneNote files'], ['Import a .one or .onepkg file…', OneNote.importFile], ['Save page as .one', () => OneNote.exportNotes('page', true)], ['Save section as .one', () => OneNote.exportNotes('section', true)], ['Save notebook as .onepkg', () => OneNote.exportNotes('book', true)],
    ['Organise in Excel'], ['Export structure (.xlsx)', Organize.exportBook], ['Import structure (.xlsx)…', Organize.importBook],
    ['Templates'], ['Export all templates', Library.exportAll], ['Import templates…', Library.importFile],
    ['Backup'], ['Back up all notes', backup], ['Restore a backup…', () => $('importFile').click()]
  ]);
  const { exportPdf, deliver, exportPng, backup } = createTransfer({
    get flush() { return flush; },
    get curPage() { return curPage; },
    get curSection() { return curSection; },
    get curBook() { return curBook; },
    get sections() { return sections; },
    get tree() { return tree; },
    get serial() { return serial; },
    get dateText() { return dateText; },
    get ask() { return ask; },
    get pagesIn() { return pagesIn; },
    get dirty() { return dirty; }, set dirty(v) { dirty = v; },
    get state() { return state; },
    get setTool() { return setTool; },
    get s() { return s; },
    get toggleTheme() { return toggleTheme; },
    get saveTree() { return saveTree; },
    get toolbar() { return toolbar; },
  });
  bindKeys({ setTool: (tool) => setTool(tool), state: () => state() });
  bindSettings({ get s() { return s; }, get tree() { return tree; }, saveTree: () => saveTree(), toolbar: () => toolbar(), toggleTheme: () => toggleTheme(), ask: (...a) => ask(...a) });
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
      if (paper?.name && (paper.name === 'light') === Paper.dark) {
        Paper.dark = paper.name !== 'light'; tree.lightPaper = !Paper.dark; theme(); thumbs.clear(); Ink.invalidate(); toolbar();
      }
      let applied = false;
      for (const [name, group] of Object.entries(GROUPS)) {
        const v = records['pref-' + name]?.name;
        if (!v || v === tree.prefs?.[name]?.v) continue;
        try { group.apply(JSON.parse(v)); } catch (e) { Log.warn(`Unreadable synced settings (${name}): ${e.message}`, 'sync'); continue; }
        (tree.prefs ||= {})[name] = { v, at: records['pref-' + name].at || 1 }; seen[name] = v; applied = true;
      }
      if (applied) { window.desktop?.setBackground(null, Inbox.shortcut.get()); toolbar(); Log.info('Settings updated from another device', 'sync', 'sync'); }
      if (tree.adopted) { delete tree.adopted; saveTree(); }
      const sec = curSection() || curBook()?.sections[0];
      const page = sec?.pages.find((p) => p.id === tree.sel.page) || sec?.pages[0];
      tree.sel = { nb: curBook()?.id, sec: sec?.id, page: page?.id };
      await Store.set('tree', tree);
      renderLists();
      if ($('moreDlg').open) fillMore();
      if (page?.id !== openId && !Inbox.frozen(page?.id)) setTimeout(openPage);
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
      thumbStale(id);
      if (id === openId) { Ink.merge(changes); ObjectPanel.refresh(); }
    }
  };

  // ---- right-click menus by place ----
  const viewItems = () => [...Commands.menu('View', ['zoomIn', 'zoomOut', 'zoom100', 'defaultView']), Commands.item('theme')];
  const appItems = () => Commands.menu('App', ['help']);
  const history = () => Commands.menu('History', ['undo', 'redo']);
  const toolItems = () => [['Tools'], ...TOOLS.map(([n, t, key]) => [n, () => setTool(t), { key, on: s.tool === t }])];
  Ctx.app = (e) => {
    if (SideMode.reading || (SideMode.on && e.target.closest('#nav'))) return [];
    const t = e.target, x = e.clientX, y = e.clientY, at = { clientX: x, clientY: y };
    if (t.closest('#stage')) {
      if (!openId) return appItems();
      if (Ink.pickAt(at)) return [['Selection'],
        ['Cut', () => { Ink.copySelection(); Ink.deleteSelection(); }], ['Copy', Ink.copySelection], ['Duplicate', Ink.duplicateSelection],
        ['Make object…', () => $('selObj').click()], ...recolourItems(),
        ['Danger'], ['Delete', () => $('selDel').click(), { key: 'Del', danger: true }]];
      return [...history(), ['Insert'], ['Paste here', () => Ink.paste(at), { off: !Ink.canPaste }], ['Text here', () => { setTool('text'); Ink.textAt(at); }],
        ['Select all', Ink.selectAll], ['New page', () => addPage()], ...toolItems(), ...viewItems(),
        ['Page'], ...(isTemplates(curSection()) ? [] : [['Apply template…', () => Library.applyTo()], ['New page from template…', () => Library.newPage()]]), ['Rename page…', () => rename(curPage(), 'title'), { off: !curPage() }]];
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
      ...toolItems()];
    if (t.closest('#history')) return history();
    if (t.closest('#books')) return [['Notebooks'], ['New notebook', addBook]];
    if (t.closest('#pages')) return [['Pages'], ['New page', () => addPage(), { off: !curSection() }], ...(isTemplates(curSection()) ? [] : [['New page from template…', () => Library.newPage(), { off: !curSection() }]]),
      ['Sort, filter and group…', () => bars.page.open()]];
    if (t.closest('#nav')) return [['Organise'], ['New section', () => addSection(curBook()), { off: !curBook() }], ['New section group', () => addGroup(curBook()), { off: !curBook() }], ['New notebook', addBook], ['Manage labels and categories…', () => Meta.manage()]];
    if (t.closest('#export')) { $('export').click(); return []; }
    return [['Create'], ['New page', () => addPage(), { off: !curSection() }], ['New notebook', addBook], ['Find a page', () => $('searchBtn').click()],
      ...viewItems(), ...appItems()];
  };

  OneNote.init({
    ask, flush, backup, tree: () => tree, book: curBook, save: saveTree,
    busy: (text) => { $('busy').textContent = text; $('busy').hidden = !text; },
    read: (id) => serial(() => Store.get('page:' + id)),
    write: (id, items, template) => serial(async () => { const data = { template: template || 'blank', items }; await Sync.trackPage(id, await Store.get('page:' + id), data); await Store.set('page:' + id, data); }),
    refresh: () => { openId = null; reselect(); openPage(); },
    choose: (entries) => menu(innerWidth / 2 - 110, 90, [['Import from'], ...entries])
  });

  // ---- Getting Things Done ----
  const gtdHost = {
    picked: () => (pickKind === 'object' ? [...picked] : []), clearPicked: () => clearPicked(),
    uid, tree: () => tree, saveTree: () => { saveTree(); renderLists(); },
    flush: async () => { Ink.finishText(); await flush(); await serial(() => {}); },
    page: () => (openId ? curPage() : null),
    read: (id) => (id === openId ? Ink.page : serial(() => Store.get('page:' + id))),
    // Changes any page's items, the open one included; a page with nothing stored yet starts blank.
    edit: async (id, change) => {
      if (id === openId) { Ink.replaceItems(change(Ink.page.items)); await flush(); Sheet.reload(); ObjectPanel.refresh(true); return; }
      await serial(async () => {
        const old = await Store.get('page:' + id), data = old || { template: 'blank', items: [] };
        const next = { ...data, items: change(data.items) };
        await Sync.trackPage(id, old || null, next); await Store.set('page:' + id, next); thumbStale(id);
      });
    },
    go: async (pageId, objId) => {
      SideMode.leave();
      const nb = tree.notebooks.find((n) => n.sections.some((x) => x.pages.some((p) => p.id === pageId)));
      if (!nb) return;
      if (tree.shut) delete tree.shut[nb.id];
      recentView = false;
      tree.sel = { nb: nb.id, sec: nb.sections.find((x) => x.pages.some((p) => p.id === pageId)).id, page: pageId };
      View.setTab('draw');
      saveTree(); renderLists(); await openPage();
      if (objId) { ObjectPanel.reveal(); Ink.focusObject(objId); }
    },
    capture: async () => {
      View.setTab('draw');
      recentView = false; tree.sel = { nb: Inbox.BOOK, sec: Inbox.SECTION };
      await addPage();
      choose(0); toolbar();
    }
  };
  // gtd.js loads after this file, possibly after this point has already run.
  const startGtd = () => { GTD.init(gtdHost); window.gtdBadge = GTD.badge; };
  startGtd();

  // ---- ribbon tabs ----
  // The Objects tab starts on Select and move; leaving it brings back the tool from before.
  let toolBefore = null;
  Detect.useTool(() => s.tool);
  View.onTab((on) => {
    if (on === 'objects') { if (toolBefore === null) { toolBefore = s.tool; setTool('select'); } }
    else if (toolBefore !== null) { setTool(toolBefore); toolBefore = null; }
    $('dock').dataset.on = on; $('pop').hidden = true;
    Ink.markTemplate(on === 'objects');
    if (on === 'sheet') Sheet.open(); else Sheet.close();
    const tags = on === 'labels' || on === 'categories';
    if (tags) Manager.open(on === 'labels' ? 'label' : 'category'); else Manager.close();
    document.querySelectorAll('.rrow').forEach((r) => { r.hidden = r.dataset.tab !== (tags ? 'manager' : on); });
    if (on === 'objects') ObjectPanel.reveal(innerWidth > 600);
    windowTitle();
  });
  document.querySelectorAll('[data-run]').forEach((b) => { b.onclick = () => Commands.run(b.dataset.run); });

  if (innerWidth < 700) View.hideSidebar();
  // Phones: sections and pages first, and opening a page puts the drawer away.
  if (matchMedia('(max-width: 600px)').matches) { $('nav').dataset.depth = 2; }
  $('tabs').addEventListener('click', (e) => {
    if (innerWidth <= 600 && e.target.closest('.item.section') && !e.target.closest('button')) $('nav').dataset.depth = 2;
  });
  $('pageList').addEventListener('click', (e) => {
    if (innerWidth <= 600 && !picking && !e.target.closest('.picked') && e.target.closest('.item.page') && !e.target.closest('button')) View.hideSidebar();
  });
  choose(0); keepPrefs(); // the white pen is the default
  toolbar(); renderLists(); openPage();
  PhoneUI.ready({
    select: (kind) => { startPicking(kind); picking = true; paintPicked(); }, clear: () => clearPicked(),
    remove: (id = tree.sel.page) => remove('page', id), move: () => movePicker('page', [tree.sel.page]), theme: () => toggleTheme(),
    // the app's own pen buttons do the work: a second tap on the tool in use opens its colors and sizes
    tool: (kind) => {
      if (kind === 'lasso') return document.querySelector('#tools [data-tool="lasso"]').click();
      const list = pens(), i = kind === 'eraser' ? -1 : list[currentPen()]?.t === kind ? currentPen() : list.findIndex((p) => p.t === kind);
      if (kind !== 'eraser' && i < 0) return;
      $('penRow').children[i + 1].click();
    }
  });
  Organize.init({
    ask, uid, backup, deliver: (blob, name) => deliver(blob, name), tree: () => tree,
    flush: () => { Ink.finishText(); return flush(); },
    read: (id) => serial(() => Store.get('page:' + id)),
    write: (id, data) => serial(async () => { await Sync.trackPage(id, await Store.get('page:' + id), data); await Store.set('page:' + id, data); thumbStale(id); }),
    refresh: () => { openId = null; reselect(); openPage(); }
  });
  await Library.init({
    ask, flush, browse: browseTemplates, ready: () => openPage(), newPage: (key) => addPage(key), deliver: (blob, name) => deliver(blob, name),
    write: (id, data) => serial(async () => { await Sync.trackPage(id, await Store.get('page:' + id), data); await Store.set('page:' + id, data); }),
    tree: () => tree, section: curSection, curPage, page: () => (openId ? Ink.page : null),
    save: () => { saveTree(); renderLists(); }, open: () => { View.setTab('draw'); View.showSidebar(); openBook(Inbox.TEMPLATES); },
    paper(value) { Ink.page.template = value; Ink.hooks.change(); Ink.invalidate(); },
    apply(paper, items) {
      Ink.page.template = paper; Ink.hooks.change(); Ink.invalidate();
      if (!items.some((s) => s.slot || s.band)) return Ink.stamp(items);
      // A layout replaces the page's previous one, and the objects move into the new placeholders.
      const add = Ink.remap(JSON.parse(JSON.stringify(items)), uid), now = Ink.page.items;
      const next = [...now.filter((s) => !(s.tp && !s.o) && !s.slot && !s.band), ...add];
      const after = Slots.patch(next, Slots.arrange(next, Ink.bounds)), had = new Set(now), kept = new Set(after);
      Ink.swap(now.filter((s) => !kept.has(s)), after.filter((s) => !had.has(s)));
    }
  });
  $('newFromTpl').onclick = () => Library.newPage();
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
