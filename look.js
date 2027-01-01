// One place for how a notebook, group, section or page looks: the sidebar and the pickers both read it.
import { Icons } from './icons.js';

const COLORS = ['#4f8cff', '#a071e8', '#3fb37f', '#e0699f', '#e5675f', '#d99a3d', '#2fb3bd'];
const GLYPH = { book: 'book', group: 'folder', section: 'section', page: 'page', new: 'add' };
const hue = (id) => [...id].reduce((n, c) => (n * 31 + c.codePointAt(0)) % 360, 7);
const bookColour = (nb) => nb.special?.colour || COLORS[hue(nb.id) % COLORS.length];

// type: book | group | section | page | new. nb is its notebook, sec the section of a page.
function of({ type, obj, nb, sec }) {
  if (type === 'book') return obj.special ? { ...obj.special, kind: 'fixed' } : { icon: GLYPH.book, colour: bookColour(obj), kind: 'book' };
  const colour = type === 'section' ? obj.color : type === 'group' ? 'var(--dim)' : sec?.color || bookColour(nb);
  return { icon: GLYPH[type], colour: colour || 'var(--accent)', kind: type };
}
// A coloured badge: the notebook or section exactly as the sidebar draws it.
function badge(node) {
  const look = of(node), el = document.createElement('i');
  el.className = `lk lk-${look.kind}`;
  el.style.setProperty('--c', look.colour);
  if (look.kind !== 'section') el.innerHTML = Icons.svg(look.icon);
  return el;
}
export const Look = { COLORS, of, badge, bookColour };
