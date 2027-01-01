// The left sidebar, lent to another view. While a mode is on, its own rows fill the notebooks, sections and
// pages columns, an Objects column follows them, and a bar under the header says where you are.
// Trash (trash.js), Templates (template-view.js) and Labels / Categories (manager.js) use it. Everything they share is here; a mode gives only
// what differs: { name, view, exit, escape, reader }. A reader mode borrows the canvas to show pages read-only
// (reader.js); reader is the badge on them (readonly.js). The page opened after leaving unlocks the canvas. view() returns { title, books, sections, pages, objects, banner }.
import { Icons } from './icons.js';
import { treeRow } from './tree.js';
import { inkPreview } from './preview.js';
import { PageLock } from './readonly.js';
export const SideMode = (() => {
  const $ = (id) => document.getElementById(id);
  let mode = null, parts = null;
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const iconButton = (icon, label, run, props = {}) => { const b = el('button', { type: 'button', title: label, innerHTML: Icons.svg(icon), onclick: run, ...props }); b.setAttribute('aria-label', label); return b; };
  function showObjects(on) {
    parts.column.classList.toggle('shut', !on); parts.column.inert = !on; parts.toggle.classList.toggle('on', on);
  }
  // A column heading shaped like the notes' own: name, count and, where it folds, its button.
  function head(title, ...buttons) {
    const count = el('small');
    return { count, node: el('div', { className: 'listbar side-head' }, el('div', { className: 'lb-title' }, el('b', { textContent: title }), count), ...buttons) };
  }
  // Built once, shown only while a mode is on (sidemode.css).
  function build() {
    if (parts) return;
    const fold = () => { $('nav').dataset.depth = $('nav').dataset.depth === '3' ? 2 : 3; };
    const books = head('Notebooks', iconButton('back', 'Hide notebooks', fold)), sections = head('Sections'), pages = head('Pages');
    const objects = head('Objects', iconButton('close', 'Hide objects', () => showObjects(false)));
    const list = el('div', { id: 'sideObjList', className: 'scroll' });
    const column = el('section', { id: 'sideObjs', className: 'slide-col', ariaLabel: 'Objects' }, objects.node, list);
    const toggle = iconButton('table', 'Show or hide objects', () => showObjects(parts.column.classList.contains('shut')), { id: 'sideObjToggle' });
    $('bookList').before(books.node); $('tabs').before(sections.node); $('pageList').before(pages.node);
    $('objs').after(column); $('objToggle').after(toggle);
    parts = { column, list, toggle, counts: { books, sections, pages, objects } };
  }
  const count = (key, rows) => { parts.counts[key].count.textContent = rows.length ? String(rows.length) : ''; };

  // name: a class for <body>. exit: the sidebar is the notes' again. escape: returns true if it used the key.
  function enter(next) {
    if (mode && mode.name !== next.name) leave();
    const fresh = !mode;
    mode = next;
    document.body.classList.add('sidemode', mode.name);
    document.body.classList.toggle('reading', !!mode.reader);
    if (mode.reader) PageLock.set(mode.reader); // before anything can touch what is on the canvas
    $('sideBar').hidden = false;
    build();
    // starts as the notes' Objects column was: collapsed stays collapsed
    if (fresh) showObjects(!$('objs').classList.contains('shut'));
    render();
  }
  function leave() {
    if (!mode) return;
    const was = mode; mode = null;
    document.body.classList.remove('sidemode', 'reading', was.name);
    $('sideBar').hidden = true; $('sideBar').replaceChildren(); parts?.list.replaceChildren();
    was.exit?.();
  }
  const note = (textContent) => Object.assign(document.createElement('p'), { className: 'side-none', textContent });
  function column(id, { rows, empty }) {
    const list = $(id), top = list.scrollTop;
    list.replaceChildren(...(rows.length ? rows : [note(empty)]));
    list.scrollTop = top;
  }

  // One object's card: its ink, its name, then whatever the mode adds.
  function card({ strokes, name, extra = [], selected, tag, open }) {
    const c = el('div', { className: `side-obj${selected ? ' sel' : ''}${tag ? ' tagged' : ''}`, tabIndex: 0, onclick: open, onkeydown: (e) => { if (e.key === 'Enter') c.click(); } });
    if (tag) c.style.setProperty('--tag', tag);
    c.append(...[strokes.length ? inkPreview(strokes) : null, el('span', { textContent: name }), ...extra].filter(Boolean));
    return c;
  }
  // The Objects column: cards for the page being shown.
  function objects({ items, empty }) {
    build(); count('objects', items); column('sideObjList', { rows: items.map(card), empty });
  }
  function fill({ title, books, sections, pages }) {
    for (const [key, id, list] of [['books', 'bookList', books], ['sections', 'tabs', sections], ['pages', 'pageList', pages]]) {
      count(key, list.rows.filter((r) => r.matches('.item, .pick'))); column(id, list);
    }
    $('colTitle').textContent = title;
  }
  // The banner over the ribbon, led by its way back.
  function banner({ back, mark, title, sub = '', actions = [], actionsClass = '' }) {
    const out = el('button', { type: 'button', className: 'side-main side-back', innerHTML: Icons.svg('back'), onclick: back.run || leave });
    out.append(el('span', { textContent: back.label }));
    $('sideBar').replaceChildren(out, el('div', { className: 'side-title' }, mark, el('div', {}, el('b', { textContent: title }), el('small', { textContent: sub }))),
      el('div', { className: `side-acts ${actionsClass}` }, ...actions));
  }
  function render() {
    if (!mode) return;
    const v = mode.view();
    build(); fill(v); objects(v.objects); banner(v.banner);
  }
  // Esc is the mode's first, and otherwise goes back to the notes.
  addEventListener('keydown', (e) => {
    if (!mode || e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]') || !$('menu').hidden) return;
    e.preventDefault();
    if (!mode.escape?.()) leave();
  });

  return {
    enter, leave, render, objects,
    // A row of any column, opened by a click or Enter.
    row(look, open) {
      const r = treeRow('div', look);
      r.tabIndex = 0; r.onclick = open;
      r.onkeydown = (e) => { if (e.key === 'Enter') r.click(); };
      return r;
    },
    // the chosen one, or else the fallback, or else the first
    choose: (list, id, fallback) => list.find((x) => x.id === id) || (fallback && list.find(fallback)) || list[0],
    is: (name) => mode?.name === name,
    get on() { return !!mode; },
    get reading() { return mode?.reader || ''; }
  };
})();
