// The notebook tree as both the sidebar and the Move dialog show it: the same rows, the same
// nesting and the same folding. Their styles are shared too (:is(#nav, .mover) in the CSS).
import { Icons } from './icons.js';
import { Look } from './look.js';
import { Meta } from './meta.js';
import { groupsOf, groupPath, groupOf } from './nodes.js';

const CHEVRON = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// Built-in entries first and apart from the person's own, as [[heading, items, own]]. Headings appear
// only when there are both, or when `always` asks for the "My …" heading of an empty list.
export function partition(items, objOf, noun, always = false) {
  const built = items.filter((x) => objOf(x).special), own = items.filter((x) => !objOf(x).special);
  if (!built.length || (!own.length && !always)) return [['', items, false]];
  return [['Built-in', built, false], [`My ${noun}`, own, true]];
}
export const heading = (text, own) => Object.assign(document.createElement('h6'), { className: `list-group${own ? ' own' : ''}`, textContent: text });
// The one way both lists put entries under those headings, as a flat list for elements().
export const grouped = (items, objOf, noun, rows = (list) => list) =>
  partition(items, objOf, noun, true).flatMap(([head, list, own]) => [...(head ? [{ head, own }] : []), ...rows(list)]);
// The same for a ListBar result: grouping by something else brings its own headings instead.
export function arranged({ groups }, objOf, noun) {
  const [[title, flat] = ['', []]] = groups;
  if (groups.length < 2 && !title) return grouped(flat, objOf, noun);
  return groups.flatMap(([head, list]) => [...(head ? [{ head }] : []), ...list]);
}
export const elements = (entries, row) => entries.map((e) => (e.head ? heading(e.head, e.own) : row(e)));

// What sits in the notebooks column besides notebooks, drawn alike in the sidebar and Move to.
const EXTRAS = { recent: ['clock', 'Recent'], more: ['book', 'More Notebooks'], trash: ['trash', 'Trash'] };
export function extraRow(kind, { el = document.createElement('button'), count, onclick } = {}) {
  const [icon, label] = EXTRAS[kind];
  el.type = 'button'; el.classList.add('nav-extra');
  el.innerHTML = Icons.svg(icon);
  el.append(Object.assign(document.createElement('span'), { textContent: label }));
  if (count) el.append(tally(count));
  if (onclick) el.onclick = onclick;
  return el;
}
// The pinned “Library” group at the foot of the notebooks column, in the sidebar and in Move to.
export function libraryGroup(rows, el = document.createElement('div')) {
  el.classList.add('nav-library');
  el.replaceChildren(heading('Library'), ...rows.filter(Boolean));
  return el;
}
export const tally = (n) => Object.assign(document.createElement('b'), { className: 'tally', textContent: n });

// A copy of a built-in entry belongs to the person.
export const plain = ({ special, ...obj }) => obj;

// What sits directly in a notebook (gid '') or a section group.
export const childrenOf = (nb, gid = '') => ({
  sections: (nb?.sections || []).filter((x) => groupOf(nb, x) === gid),
  groups: groupsOf(nb).filter((g) => groupPath(nb, g.id).length && groupOf(nb, g) === gid)
});

// Rows top to bottom as [item, depth]. inside(item) gives what is shown under it.
export const flatten = (items, inside, depth = 0) => items.flatMap((x) => [[x, depth], ...flatten(inside(x), inside, depth + 1)]);

// kind: book | group | section | page. shut: a group that is folded away.
export function treeRow(tag, { kind, obj, name, sub = '', depth = 0, selected = false, shut = false }) {
  const look = kind === 'page' ? { icon: 'page' } : Look.of({ type: kind, obj });
  const el = document.createElement(tag);
  el.className = `item ${kind}${obj.special ? ' special' : ''}`; el.dataset.kind = kind; el.dataset.id = obj.id;
  el.classList.toggle('sel', selected);
  el.style.setProperty('--depth', depth);
  if (kind === 'section' || kind === 'book') el.style.setProperty('--c', look.colour);
  el.innerHTML = Icons.svg(look.icon);
  const span = document.createElement('span'), small = document.createElement('small');
  span.textContent = name; small.textContent = sub; span.append(small); el.append(span);
  const marks = Meta.marksOf(obj);
  if (marks) span.append(marks);
  if (kind === 'group') {
    el.classList.toggle('closed', shut);
    el.setAttribute('aria-expanded', !shut);
    el.insertAdjacentHTML('afterbegin', CHEVRON);
  }
  return el;
}
