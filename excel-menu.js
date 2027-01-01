// The parts of every Excel-style drop-down: the pop-over, command items and the tick list with search.
// Used by the sheet's column menus and by the sort and filter menu of every list.
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };

// Thin line icons for headings and menu commands.
const GLYPH = {
  down: 'm6 9 6 6 6-6', left: 'M19 12H5m6-6-6 6 6 6', right: 'M5 12h14m-6-6 6 6-6 6', column: 'M8 3h8v18H8z', row: 'M3 8h18v8H3z', asc: 'M12 19V5m-6 6 6-6 6 6', desc: 'M12 5v14m-6-6 6 6 6-6', funnel: 'M4 5h16l-6 7v6l-4 2v-8z', close: 'M6 6l12 12M18 6 6 18',
  manual: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', tag: 'M4 12V4h8l8 8-8 8zM8.500 8.500h.01',
  select: 'M4 4h16v16H4zM8 12l3 3 5-6', unselect: 'M4 4h16v16H4z', hide: 'M3 3l18 18M10.500 6.200C17 5 22 12 22 12a17 17 0 0 1-3 3.500M6.500 7.500A17 17 0 0 0 2 12s3.500 6 10 6a10 10 0 0 0 4-.800',
  show: 'M2 12s3.500-6 10-6 10 6 10 6-3.500 6-10 6-10-6-10-6zM12 9.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13'
};
export function glyph(name) {
  const s = el('span', { className: `glyph g-${name}` });
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${GLYPH[name]}"/></svg>`;
  return s;
}
export function item(text, run, { icon, on = false, danger = false, off = false } = {}) {
  const b = el('button', { type: 'button', textContent: text, onclick: run, disabled: off, className: `xl-item${on ? ' on' : ''}${danger ? ' danger' : ''}` });
  if (icon) b.prepend(glyph(icon));
  return b;
}
export const tick = (text, checked, change, extra = '', mark = null) => {
  const input = el('input', { type: 'checkbox', checked });
  input.onchange = () => change(input.checked);
  return el('label', { className: 'xl-row' }, input, mark, el('span', { textContent: text }), el('small', { textContent: extra }));
};

// Search box and ticks, with "(Select all)" over whatever the search leaves.
//   entries() -> [{ key, text, count, checked }]   set(keys, on)
//   query: the search text to start with; typed(text) remembers it across redraws
export function checklist({ entries, set, total, empty = 'No matching values', query = '', typed }) {
  const input = el('input', { type: 'search', placeholder: 'Search', ariaLabel: 'Search values', value: query }), list = el('div', { className: 'xl-list' });
  function paint() {
    const q = input.value.trim().toLowerCase(), found = entries().filter((e) => e.text.toLowerCase().includes(q)), top = list.scrollTop;
    if (!found.length) return list.replaceChildren(el('p', { textContent: empty }));
    const change = (keys, on) => { set(keys, on); paint(); };
    const all = tick(q ? '(Select all results)' : '(Select all)', found.every((e) => e.checked), (on) => change(found.map((e) => e.key), on), String(total ?? found.length));
    all.firstChild.indeterminate = found.some((e) => e.checked) && found.some((e) => !e.checked);
    list.replaceChildren(all, ...found.map((e) => tick(e.text, e.checked, (on) => change([e.key], on), e.count === undefined ? '' : String(e.count), e.mark)));
    list.scrollTop = top;
  }
  input.oninput = () => { typed?.(input.value); paint(); };
  paint();
  return { nodes: [input, list], paint };
}

// One pop-over at a time, kept on screen. Asking again with the same key closes it.
let pop = null;
export function shut() {
  if (!pop) return;
  pop.node.remove(); removeEventListener('pointerdown', pop.away, true); removeEventListener('keydown', pop.esc, true); removeEventListener('resize', shut);
  pop = null;
}
export const isOpen = (key) => pop?.key === key;
export function popover(anchor, key, kids, className = '') {
  const same = isOpen(key);
  shut(); if (same) return null;
  const node = el('div', { className: `xl-pop ${className}` }, ...kids), at = anchor.getBoundingClientRect();
  const away = (e) => { if (!node.contains(e.target) && !anchor.contains(e.target)) shut(); };
  const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut(); } };
  document.body.append(node);
  node.style.maxHeight = `${innerHeight - 16}px`;
  node.style.left = `${Math.max(8, Math.min(at.left, innerWidth - node.offsetWidth - 8))}px`;
  node.style.top = `${Math.max(8, Math.min(at.bottom + 4, innerHeight - node.offsetHeight - 8))}px`;
  addEventListener('pointerdown', away, true); addEventListener('keydown', esc, true); addEventListener('resize', shut);
  pop = { node, key, away, esc };
  return node;
}

// A column heading: its name, the sort direction, and a chevron that becomes a funnel while filtered.
export function headLabel(b, text, dir, filtered) {
  b.replaceChildren(el('span', { className: 'xl-name', textContent: text }), ...(dir ? [glyph(dir > 0 ? 'asc' : 'desc')] : []), glyph(filtered ? 'funnel' : 'down'));
  b.classList.toggle('on', filtered);
  return b;
}
// The sort and filter drop-down under a column heading.
//   tally: Map value -> count; unticked: Set of hidden values; sort(1 | -1); changed() after any tick; extra: nodes under the list
export function columnDrop({ anchor, key, title, tally, unticked, total, empty, dir, sort, changed, extra = [] }) {
  const values = [...tally.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const order = (d, text) => item(text, () => { shut(); sort(d); }, { icon: d > 0 ? 'asc' : 'desc', on: dir === d });
  const clear = el('button', { type: 'button', className: 'xl-clear', textContent: 'Clear filter', disabled: !unticked.size });
  const update = () => { clear.disabled = !unticked.size; changed(); };
  const list = checklist({
    total, empty,
    entries: () => values.map((v) => ({ key: v, text: v || '(empty)', count: tally.get(v), checked: !unticked.has(v) })),
    set: (keys, on) => { for (const v of keys) if (on) unticked.delete(v); else unticked.add(v); update(); }
  });
  clear.onclick = () => { unticked.clear(); list.paint(); update(); };
  popover(anchor, key, [el('strong', { textContent: title }), el('h4', { textContent: 'Sort' }), order(1, 'Sort A to Z'), order(-1, 'Sort Z to A'),
    el('h4', { textContent: 'Filter' }), ...list.nodes, ...extra,
    el('footer', {}, clear, el('button', { type: 'button', className: 'xl-done', textContent: 'Done', onclick: shut }))]);
}
