import { View } from './view.js';
import { Ink } from './ink.js';
import { Account } from './account.js';
import { Sync } from './sync.js';
import { Library } from './library.js';
import { Inbox } from './inbox.js';
// iPhone layout, arranged like OneNote: Notebooks > Sections > Pages > page, each a full screen.
// It only re-arranges what is already there: the lists, the canvas and the tool rows are the app's own.
export const PhoneUI = (() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  const SVG = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  const ICON = {
    back: 'M15 5l-7 7 7 7', add: 'M12 5v14M5 12h14', edit: 'M4 20l1-4L16.500 4.500a2.100 2.100 0 0 1 3 3L8 19z', more: 'M5 12h.1M12 12h.1M19 12h.1',
    pen: 'M5 4v3h14V4M7 7l4 10h2l4-10M12 17v3', text: 'M5 7V5h14v2M12 5v14M9 19h6', book: 'M6 3h12v18H6zM9 7h6M20 7v2M20 12v2', basket: 'M4 9h16l-2 11H6zM8 9l4-6 4 6',
    search: 'M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM15.500 15.500 21 21',
    hl: 'M6 4v3h12V4M8 7v5l2 3h4l2-3V7M10 15v3l4-2v-1', eraser: 'M6 4h12v16H6zM6 13h12', lasso: 'M12 4c5 0 8 2.500 8 6s-3 6-8 6-8-2.500-8-6 3-6 8-6zM8 15c-1 2 0 4 3 5',
    undo: 'M9 5 4 10l5 5M4 10h10a5 5 0 0 1 5 5v3', trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', move: 'M8 8V4h12v12h-4M4 8h12v12H4zM8 14h5M11 12l2 2-2 2',
    share: 'M12 15V4M8 8l4-4 4 4M5 12v8h14v-8', sync: 'M19 8a8 8 0 0 0-14 1M5 16a8 8 0 0 0 14-1M19 4v4h-4M5 20v-4h4', sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
    gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M18 6l-2 2M8 16l-2 2'
  };
  let api = null, screen = 'books', mode = null, basket = false, finger = false, wasPage = false, head, tabs, fab, sheet;
  const btn = (title, icon, run, props = {}) => {
    const b = el('button', { type: 'button', title, onclick: run, ...props });
    b.setAttribute('aria-label', title);
    if (icon) b.innerHTML = SVG(ICON[icon]);
    return b;
  };
  const onPage = () => View.sidebarHidden;
  const picking = () => !!$('pickBar') && !$('pickBar').hidden;
  const textOf = (node) => node?.firstChild?.textContent || '';

  function go(next) {
    closeSheet();
    if (next === 'page') return View.hideSidebar();
    if (mode) done();
    screen = next;
    View.showSidebar();
    update();
  }
  const tab = (name) => View.setTab(name);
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
    if (view === 'page' && mode === 'draw') {
      const now = Ink.settings.tool;
      const item = (label, icon, kind) => btn(label, icon, () => { api.tool(kind); update(); }, { className: now === kind ? 'on' : '' });
      extra = el('div', { className: 'ph-tools' }, item('Pen', 'pen', 'pen'), item('Highlighter', 'hl', 'hl'), item('Eraser', 'eraser', 'eraser'), item('Lasso', 'lasso', 'lasso'), btn('Undo', 'undo', () => $('undo').click()));
    }
    head.replaceChildren(el('div', { className: 'ph-bar' }, ...bar), ...(extra ? [extra] : []));
    const here = body.dataset.search ? 'search' : basket ? 'basket' : 'books';
    for (const b of tabs.children) b.classList.toggle('on', b.dataset.tab === here);
  }

  // ---- the sheet that slides up for More and + ----
  function closeSheet() { if (sheet) sheet.hidden = true; }
  function open(entries, top) {
    const row = ([label, run, icon]) => {
      if (!run) return el('h4', { textContent: label });
      const node = el('button', { type: 'button', onclick: (e) => { e.stopPropagation(); closeSheet(); run(); } });
      if (icon) node.innerHTML = SVG(ICON[icon]);
      node.append(el('span', { textContent: label }));
      return node;
    };
    sheet.className = top ? 'top' : '';
    sheet.replaceChildren(el('div', { className: 'ph-card' }, ...entries.map(row))); sheet.hidden = false;
  }
  function pageMenu() {
    open([
      ['Delete Page', () => { api.remove(); if (mode) done(); go('pages'); }, 'trash'],
      ['Move Page', () => api.move(), 'move'],
      ['Send Copy of Page', () => $('export').click(), 'share'],
      ['Sync Now', () => Sync.syncNow(), 'sync'],
      ['Switch Background', () => { api.theme(); update(); }, 'sun'],
      ['Settings', () => { Ink.settings.finger = finger; $('settingsBtn').click(); }, 'gear'],
      ['More Tools', moreTools, 'more']], true);
  }
  function moreTools() {
    open([['Page'], ['Page options', () => document.querySelector('#pageList .item.sel')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))],
      ['Templates', () => tools('templates')], ['View and zoom', () => tools('view')],
      ['Ink Notes'], ['Object tools', () => tools('objects')], ['GTD tools', () => tools('gtd')], ['Object list', () => { mode = null; tab('objects'); go('objects'); if ($('objs').classList.contains('shut')) $('objToggle').click(); }],
      ['Table', () => tools('sheet')], ['Labels', () => tools('labels')], ['Categories', () => tools('categories')],
      ['App'], ['Sync center', () => Account.center()], ['All commands', () => $('more').click()]]);
  }

  // Swipe a page to the left for Delete, as OneNote does.
  function swipeToDelete() {
    let row = null, from = null, dx = 0, opened = null;
    const shut = () => { if (opened) { opened.style.translate = ''; opened.querySelector('.ph-del')?.remove(); opened = null; } };
    const list = $('pageList');
    list.addEventListener('touchstart', (e) => {
      const hit = e.target.closest('.item.page');
      if (opened && hit !== opened) shut();
      row = picking() || opened || document.body.classList.contains('sidemode') ? null : hit; dx = 0;
      from = { x: e.touches[0].clientX, y: e.touches[0].clientY, on: false };
    }, { passive: true });
    list.addEventListener('touchmove', (e) => {
      if (!row || document.body.classList.contains('dragging-rows')) return;
      const x = e.touches[0].clientX - from.x, y = e.touches[0].clientY - from.y;
      if (!from.on && (x > -12 || Math.abs(x) < Math.abs(y) * 1.5)) return;
      from.on = true; dx = Math.max(-120, Math.min(0, x)); row.style.translate = `${dx}px 0`;
    }, { passive: true });
    for (const type of ['touchend', 'touchcancel']) list.addEventListener(type, () => {
      if (!row || !from.on) return;
      const id = row.dataset.id;
      if (dx > -60) row.style.translate = '';
      else { opened = row; row.style.translate = '-96px 0'; row.append(el('button', { type: 'button', className: 'ph-del', textContent: 'Delete', onclick: (e) => { e.stopPropagation(); opened = null; api.remove(id); } })); }
      row = null;
    });
    list.addEventListener('click', (e) => { if (opened && !e.target.closest('.ph-del')) { e.stopPropagation(); e.preventDefault(); shut(); } }, true);
  }

  function endSearch() { delete document.body.dataset.search; $('search').value = ''; $('search').blur(); $('menu').hidden = true; update(); }
  function showBasket() {
    endSearch();
    document.querySelector(`#bookList .item[data-id="${Inbox.BOOK}"]`)?.click();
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
    swipeToDelete();
    go('books');
  }

  return {
    // The list screens, without leaving the tab that is open.
    lists() { if (!document.body.classList.contains('ph')) return; closeSheet(); screen = 'books'; View.showSidebar(); update(); },
    ready(hooks) {
      api = hooks;
      if (!window.desktop && matchMedia('(max-width: 600px)').matches) build();
    }
  };
})();
