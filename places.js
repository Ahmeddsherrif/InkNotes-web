// The Notebooks → Sections → Pages browser of Move to (picker.js), laid out like the sidebar.
// Trash (trash.js) shares its tick boxes.
// A node is { type: 'book' | 'group' | 'section' | 'page' | 'new', obj, nb, sec, name, kids }.
import { Icons } from './icons.js';
import { Look } from './look.js';
import { elements, flatten, grouped, tally, treeRow } from './tree.js';

export const make = (tag, props = {}, ...kids) => { const el = Object.assign(document.createElement(tag), props); el.append(...kids.filter(Boolean)); return el; };
export const icon = (name) => make('template', { innerHTML: Icons.svg(name) }).content.firstChild;

// The round tick used wherever rows are selected.
export const tick = (label, props = {}) => make('input', { type: 'checkbox', className: 'tick', ariaLabel: label, ...props });
// A browser row with its tick inside its right edge (beside the button in the page, never nested in it).
export function pickable(row, { label, checked = false, partly = false, onChange, off = false }) {
  const wrap = make('div', { className: `pick${checked ? ' on' : ''}${partly ? ' partly' : ''}${off ? ' off' : ''}` }, row);
  if (!off) wrap.append(tick(label, { checked, indeterminate: partly, onchange: (e) => onChange(e.target.checked) }));
  return wrap;
}

// One column: a title with a count, a scrolling list and an optional footer.
export const column = (title, count, items, { cls, empty, foot } = {}) => make('section', { className: `mv-col ${cls}` },
  make('h4', { textContent: title }, make('small', { textContent: count })),
  make('div', { className: `mv-items${cls === 'mv-mid' || cls === 'mv-books' ? ' mv-tree' : ''}` }, ...(items.length ? items : [make('p', { textContent: empty })])), foot);

// The card used for pages, search results and recent places.
export function placeRow(n, { on, selected = false, label = n.name, sub = '', cls = '' } = {}) {
  const b = make('button', { type: 'button', className: `mv-row mv-${n.type}${selected ? ' on' : ''}${cls}`, disabled: !on, onclick: on },
    Look.badge(n), make('span', {}, make('b', { textContent: label }), sub && make('small', { textContent: sub })));
  b.dataset.id = n.obj.id;
  b.style.setProperty('--c', Look.of(n).colour);
  return b;
}

// Hooks, all but the first two optional:
//   roots()          the notebook nodes, read again by reload()
//   folds            { shut(id), toggle(id) } for section groups
//   activate(node)   what a click on a group, section or page does; without one a section just opens
//   mark(el, node)   decorates or wraps every row: the place to add badges, dates or tick boxes
//   isSelected(node) which page is highlighted
//   browse           sections open even when they hold no pages
//   withPages        show the Pages column
//   books(ui, rows)  adds the notebooks column's extras: returns { items, count, foot }
//   top(ui, book)    rows above the sections
//   pagesFoot(ui, section)
//   searchable(node), foundLabel(node)
//   recent           { title, nodes() }, shown while no notebook is chosen
//   actions, bar     header buttons and a toolbar under the search box
//   side             an extra column after the others
//   empty            shown instead of the columns when there are no notebooks
export function open(hooks) {
  const { title, hint, placeholder, folds, withPages = true, mark = (el) => el, actions = [], bar, side, id = '' } = hooks;
  let roots = [], all = [];
  const parents = new Map();
  const chain = (n) => { const out = []; for (let p = n; p; p = parents.get(p)) out.unshift(p); return out; };
  const index = (n, up) => { all.push(n); parents.set(n, up); n.kids.forEach((k) => index(k, n)); };
  const state = { book: null, section: null };

  const box = make('dialog', { className: `mover${withPages ? ' wide' : ''}`, id });
  const find = make('input', { type: 'search', placeholder, autofocus: innerWidth > 600 });
  const cols = make('div', { className: 'mv-cols' });
  const ui = { box, state, chain, draw, reload, show, close: () => box.close(), get all() { return all; }, get roots() { return roots; } };

  const firstSection = (book) => all.find((n) => n.type === 'section' && (hooks.browse || n.kids.length) && chain(n)[0] === book) || null;
  const midTitle = () => (all.some((n) => n.type === 'section') ? 'Sections' : 'Section groups');
  const held = (n) => flatten(n.kids, (k) => (k.type === 'group' ? k.kids : [])).filter(([k]) => k.type === (midTitle() === 'Sections' ? 'section' : 'group')).length;

  function booksColumn() {
    const row = (r) => {
      const b = treeRow('button', { kind: 'book', obj: r.obj, name: r.name, selected: r === state.book });
      b.type = 'button'; b.append(tally(held(r)));
      b.onclick = () => { state.book = r; state.section = null; draw(); };
      return mark(b, r);
    };
    const listed = (list) => elements(grouped(list, (r) => r.obj, 'notebooks'), row);
    const { items, count, foot } = hooks.books?.(ui, { row, listed }) || { items: listed(roots), count: roots.length };
    return column('Notebooks', count, items, { cls: 'mv-books', foot });
  }
  // A section or section group: the sidebar's own row. A group folds by its arrow, or by the whole
  // row when a click has nothing else to do.
  function branch([n, depth]) {
    const group = n.type === 'group';
    const on = hooks.activate?.(n, ui) || (n.type === 'section' && (hooks.browse || n.kids.length) ? () => { state.section = n; draw(); } : null);
    const b = treeRow('button', { kind: n.type, obj: n.obj, name: n.name, depth, selected: n === state.section, shut: group && folds.shut(n.obj.id) });
    b.type = 'button';
    b.disabled = !on && !group;
    b.onclick = (e) => { if (group && (!on || e.target.closest('.chev'))) { folds.toggle(n.obj.id); draw(); } else on(); };
    return mark(b, n);
  }
  function sectionsColumn() {
    const book = state.book, inside = (n) => (n.type === 'group' && !folds.shut(n.obj.id) ? n.kids : []);
    const items = [...(hooks.top?.(ui, book) || []), ...elements(grouped(book.kids.filter((n) => n.type !== 'page'), (n) => n.obj, 'sections', (list) => flatten(list, inside)), branch)];
    return column(midTitle(), held(book), items, { cls: 'mv-mid', empty: 'Nothing here yet.' });
  }
  function pagesColumn() {
    const list = state.section?.kids.filter((n) => n.type === 'page') || [];
    const rows = list.map((n) => mark(placeRow(n, { on: hooks.activate?.(n, ui), selected: !!hooks.isSelected?.(n) }), n));
    return column('Pages', list.length, rows, { cls: 'mv-pages', empty: state.section ? 'No pages in this section.' : 'Choose a section.', foot: hooks.pagesFoot?.(ui, state.section) });
  }
  // Search and Recent: one list, each place with the way to it.
  function flat(name, nodes) {
    return column(name, nodes.length, nodes.map((n) => mark(placeRow(n, { on: hooks.activate?.(n, ui) || (() => show(n)),
      label: hooks.foundLabel?.(n) || n.name, sub: chain(n).slice(0, -1).map((p) => p.name).join(' › ') }), n)), { cls: 'mv-found', empty: 'Nothing matches.' });
  }
  // Leaves search and opens the columns at this place.
  function show(n) {
    const way = chain(n);
    find.value = ''; state.book = way[0]; state.section = way.findLast((p) => p.type === 'section') || null; draw();
  }

  function draw() {
    const q = find.value.trim().toLowerCase();
    // Keep each column where it was scrolled, and the keyboard where it was.
    const scrolled = new Map([...cols.children].map((c) => [c.classList[1], c.querySelector('.mv-items')?.scrollTop]));
    const active = cols.contains(document.activeElement) ? document.activeElement : null;
    const at = active?.closest('.mv-col')?.classList[1], atId = active?.dataset.id, atTag = active?.localName;
    if (!roots.length) cols.replaceChildren(hooks.empty);
    else if (q) cols.replaceChildren(flat('Results', all.filter((n) => hooks.searchable(n, ui) && n.name.toLowerCase().includes(q))), ...(side ? [side] : []));
    else if (!state.book) cols.replaceChildren(booksColumn(), flat(hooks.recent.title, hooks.recent.nodes()));
    else {
      if (withPages && (!state.section || chain(state.section)[0] !== state.book)) state.section = firstSection(state.book);
      cols.replaceChildren(booksColumn(), sectionsColumn(), ...(withPages ? [pagesColumn()] : []), ...(side ? [side] : []));
    }
    for (const c of cols.children) { const list = c.querySelector('.mv-items'); if (list && c !== side) list.scrollTop = scrolled.get(c.classList[1]) || 0; }
    if (at) (cols.querySelector(`.${at} ${atTag}[data-id="${CSS.escape(atId || '')}"]`) || cols.querySelector(`.${at} button:is(.on, .sel)`))?.focus();
    if (q) cols.querySelector('.mv-found .mv-row:not(:disabled)')?.classList.add('first'); // what Enter picks
  }

  // Reads the tree again and stays at the same place where it still exists.
  function reload(at) {
    const book = at?.book || state.book?.obj.id, section = at?.section || state.section?.obj.id;
    roots = hooks.roots(); all = []; parents.clear();
    roots.forEach((r) => index(r, null));
    state.book = roots.find((n) => n.obj.id === book) || roots[0] || null;
    state.section = all.find((n) => n.obj.id === section && n.type === 'section') || null;
    draw();
  }

  // Up and down move within a column, left and right between columns.
  find.oninput = draw;
  box.onkeydown = (e) => {
    e.stopPropagation(); // editor shortcuts stay out
    const usable = (c) => [...c.querySelectorAll('button:not(:disabled)')];
    if (e.target === find) {
      if (e.key === 'Enter') { e.preventDefault(); cols.querySelector('.mv-row.first')?.click(); }
      if (e.key === 'ArrowDown') { e.preventDefault(); usable(cols.firstElementChild)[0]?.focus(); }
      return;
    }
    const col = e.target.closest('.mv-col'), step = { ArrowDown: 1, ArrowUp: -1 }[e.key], next = { ArrowRight: 'nextElementSibling', ArrowLeft: 'previousElementSibling' }[e.key];
    if (!col || (!step && !next)) return;
    e.preventDefault();
    if (step) { const list = usable(col); list[(list.indexOf(e.target) + step + list.length) % list.length]?.focus(); }
    else if (col[next]) (col[next].querySelector('button:is(.on, .sel):not(:disabled)') || usable(col[next])[0])?.focus();
  };

  const head = make('header', {},
    make('div', {}, make('h3', { textContent: title }), make('small', { textContent: hint })), ...actions,
    make('button', { type: 'button', className: 'mv-x', title: 'Close (Esc)', innerHTML: Icons.svg('close'), onclick: ui.close }));
  box.append(make('div', { className: 'mv-body' }, head, make('label', { className: 'mv-find' }, icon('search'), find), bar, cols));
  box.onclose = () => { box.remove(); hooks.onClose?.(); };
  box.onclick = (e) => { if (e.target === box) ui.close(); };
  document.body.append(box);
  reload(hooks.at); box.showModal();
  return ui;
}
