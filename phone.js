// iPhone layout, arranged like OneNote: Notebooks > Sections > Pages > page, each a full screen.
// It only re-arranges what is already there: the lists, the canvas and the tool rows are the app's own.
const PhoneUI = (() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  const SVG = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  const ICON = {
    back: 'M15 5l-7 7 7 7', add: 'M12 5v14M5 12h14', edit: 'M4 20l1-4L16.500 4.500a2.100 2.100 0 0 1 3 3L8 19z', more: 'M5 12h.1M12 12h.1M19 12h.1',
    pen: 'M5 4v3h14V4M7 7l4 10h2l4-10M12 17v3', text: 'M5 7V5h14v2M12 5v14M9 19h6', book: 'M6 3h12v18H6zM9 7h6M20 7v2M20 12v2', basket: 'M4 9h16l-2 11H6zM8 9l4-6 4 6',
    search: 'M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM15.500 15.500 21 21'
  };
  let api = null, screen = 'books', mode = null, basket = false, finger = false, wasPage = false, head, tabs, fab, sheet;
  const btn = (title, icon, run, props = {}) => {
    const b = el('button', { type: 'button', title, onclick: run, ...props });
    b.setAttribute('aria-label', title);
    if (icon) b.innerHTML = SVG(ICON[icon]);
    return b;
  };
  const onPage = () => document.body.classList.contains('nonav') || document.body.classList.contains('full');
  const picking = () => !!$('pickBar') && !$('pickBar').hidden;
  const textOf = (node) => node?.firstChild?.textContent || '';

  function go(next) {
    closeSheet();
    if (next === 'page') return document.body.classList.add('nonav');
    if (mode) done();
    screen = next;
    document.body.classList.remove('nonav', 'full');
    update();
  }
  const tab = (name) => document.querySelector(`[data-rtab="${name}"]`).click();
  // A tool row (drawing, or one of the app's other ribbon tabs) under the header, closed with Done.
  function tools(name) {
    closeSheet(); mode = name; go('page'); tab(name);
    if (name === 'draw' && !['pen', 'hl', 'eraser', 'lasso'].includes(Ink.settings.tool)) $('penRow').children[1]?.click();
    update();
  }
  function done() { mode = null; tab('draw'); $('pop').hidden = true; update(); }

  function update() {
    const page = onPage(), body = document.body;
    // A finger scrolls a page until Draw is on, as in OneNote. The saved setting is not changed.
    if (page && !wasPage) finger = !!Ink.settings.finger;
    if (page) Ink.settings.finger = mode === 'draw'; else if (wasPage) { Ink.settings.finger = finger; mode = null; }
    wasPage = page;
    const view = page ? 'page' : screen, recent = body.classList.contains('recent');
    body.dataset.screen = view; body.dataset.mode = page && mode ? mode : '';
    const book = $('colTitle').textContent, section = textOf(document.querySelector('#tabs .item.sel > span'));
    const title = (name, sub, tap) => el('div', { className: 'ph-title', onclick: tap || null }, el('b', { textContent: name, dir: 'auto' }), sub ? el('small', { textContent: sub, dir: 'auto' }) : null);
    const round = (label, icon, run) => btn(label, icon, run, { className: 'ph-round' });
    const pill = (...kids) => el('div', { className: 'ph-pill' }, ...kids);
    const edit = (kind) => btn('Select', 'edit', () => (picking() ? api.clear() : api.select(kind)));
    const band = (name, add) => el('div', { className: 'ph-band' }, el('b', { textContent: name }), add);
    let bar, extra = null;
    if (view === 'books') {
      const avatar = btn('Settings', null, () => $('settingsBtn').click(), { className: 'ph-avatar' });
      avatar.append(el('img', { src: 'assets/icon.png', alt: '' }));
      bar = [avatar, title('Notebooks', `Ink Notes · ${$('syncState').textContent}`, () => Account.center()), pill(btn('New notebook', 'add', () => $('newBook').click()), edit('book'))];
      const part = (label, on) => el('button', { type: 'button', textContent: label, className: recent === on ? 'on' : '', onclick: () => { if (document.body.classList.contains('recent') !== on) $('recentBtn').click(); update(); } });
      extra = el('div', { className: 'ph-seg' }, part('Recent pages', true), part('Notebook list', false));
    } else if (view === 'sections') {
      bar = [round('Back', 'back', () => go('books')), title(book), pill(btn('Notebook options', 'more', () => $('bookDots').click()), edit('section'))];
      extra = band('Sections', btn('New section or group', 'add', () => open([['New section', () => $('newSec').click()], ['New section group', () => $('newGroup').click()]])));
    } else if (view === 'pages') {
      bar = [round('Back', 'back', () => go(basket ? 'books' : 'sections')), title(section || 'Pages', book),
        pill(btn('Section options', 'more', () => document.querySelector('#tabs .item.sel')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))), edit('page'))];
      extra = band('Pages', btn('Sort and filter', 'search', () => { body.classList.toggle('ph-filter'); }));
    } else if (view === 'objects') {
      bar = [round('Back', 'back', () => go('page')), title('Objects', textOf(document.querySelector('#pageList .item.sel > span')))];
    } else {
      bar = [round('Back', 'back', () => { if (mode) done(); go(basket || !document.body.classList.contains('recent') ? 'pages' : 'books'); }), el('div', { className: 'ph-title' }),
        mode ? el('button', { type: 'button', className: 'ph-done', textContent: 'Done', onclick: done }) : round('Draw', 'pen', () => tools('draw')), round('More', 'more', pageMenu)];
    }
    head.replaceChildren(el('div', { className: 'ph-bar' }, ...bar), ...(extra ? [extra] : []));
    const here = body.dataset.search ? 'search' : basket ? 'basket' : 'books';
    for (const b of tabs.children) b.classList.toggle('on', b.dataset.tab === here);
  }

  // ---- the sheet that slides up for More and + ----
  function closeSheet() { if (sheet) sheet.hidden = true; }
  function open(entries) {
    const card = el('div', { className: 'ph-card' }, ...entries.map((x) => (x.length === 1 ? el('h4', { textContent: x[0] }) : el('button', { type: 'button', textContent: x[0], onclick: (e) => { e.stopPropagation(); closeSheet(); x[1](); } }))));
    sheet.replaceChildren(card); sheet.hidden = false;
  }
  function pageMenu() {
    const row = () => document.querySelector('#pageList .item.sel');
    open([['Page'],
      ['Page options (rename, move, delete…)', () => row()?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))],
      ['Share and export…', () => $('export').click()], ['Templates…', () => $('template').click()],
      ['Tools'], ['Insert', () => tools('insert')], ['View and zoom', () => tools('view')], ['Home', () => tools('home')],
      ['Ink Notes'], ['Object tools', () => tools('objects')], ['Object list', () => { mode = null; tab('objects'); go('objects'); if ($('objs').classList.contains('shut')) $('objToggle').click(); }],
      ['Sheet', () => tools('sheet')], ['Manager', () => tools('manager')],
      ['App'], ['Sync center', () => Account.center()], ['Settings…', () => { Ink.settings.finger = finger; $('settingsBtn').click(); }], ['All commands…', () => $('more').click()]]);
  }

  function endSearch() { delete document.body.dataset.search; $('search').value = ''; $('search').blur(); $('menu').hidden = true; update(); }
  function showBasket() {
    endSearch();
    document.querySelector('#bookList .item.inbox')?.click();
    document.querySelector(`#tabs .item[data-id="${Inbox.SECTION}"]`)?.click();
    basket = true; go('pages');
  }

  function build() {
    document.body.classList.add('ph');
    head = el('div', { id: 'phHead' }); tabs = el('nav', { id: 'phTabs' }); sheet = el('div', { id: 'phSheet', hidden: true });
    sheet.onclick = closeSheet;
    for (const [name, label, icon, run] of [['books', 'Notebooks', 'book', () => { basket = false; endSearch(); go('books'); }], ['basket', 'Quick notes', 'basket', showBasket],
      ['search', 'Search', 'search', () => { document.body.dataset.search = '1'; go(screen); $('searchBtn').click(); }]]) {
      const b = btn(label, icon, run); b.dataset.tab = name; b.append(el('span', { textContent: label })); tabs.append(b);
    }
    // The floating buttons of a page list: draw, type, or a plain new page.
    const fresh = (then) => () => { $('newPage').click(); go('page'); then?.(); };
    fab = el('div', { id: 'phFab' }, btn('New drawing', 'pen', fresh(() => tools('draw'))), btn('New text note', 'text', fresh(() => document.querySelector('[data-run="text"]').click())), btn('New page', 'add', fresh(), { className: 'main' }));
    const cancel = el('button', { type: 'button', id: 'phCancel', textContent: 'Cancel', onclick: endSearch });
    $('brand').append(cancel);
    document.body.append(head, tabs, fab, sheet);

    // A tap on a row goes one screen deeper (never while selecting).
    const deeper = (list, selector, next) => $(list).addEventListener('click', (e) => {
      if (picking() || e.ctrlKey || e.metaKey || e.shiftKey || e.target.closest('button') || !e.target.closest(selector)) return;
      if (list === 'bookList') basket = false;
      go(next);
    });
    deeper('bookList', '.item.book', 'sections'); deeper('tabs', '.item.section', 'pages'); deeper('pageList', '.item.page', 'page');
    $('menu').addEventListener('click', (e) => { if (document.body.dataset.search && e.target.closest('button')) { endSearch(); go('page'); } });

    // The app redraws its lists and opens pages on its own: the header follows.
    let queued = 0;
    const later = () => { queued ||= requestAnimationFrame(() => { queued = 0; update(); }); };
    new MutationObserver(later).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    for (const id of ['tabs', 'pageList', 'colTitle', 'syncState']) new MutationObserver(later).observe($(id), { childList: true, subtree: true, characterData: true });
    go('books');
  }

  return {
    ready(hooks) {
      api = hooks;
      if (!window.desktop && matchMedia('(max-width: 600px)').matches) build();
    }
  };
})();
