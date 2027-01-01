// The Excel-style sort, filter and manage menu, shared by every list and by each row and column.
import { item, glyph, checklist, popover, shut } from './excel-menu.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };

// As in Excel: something stays while any of its values is still ticked.
export const passes = (unticked, values) => !unticked.size || (values.length ? values : ['']).some((v) => !unticked.has(v));

export const menuChip = (label, on, run) => Object.assign(el('button', { type: 'button', textContent: label, className: `lb-chip${on ? ' on' : ''}`, onclick: run }), { ariaPressed: String(on) });
export const menuSection = (title, className, ...kids) => (kids.some(Boolean) ? el('section', {}, el('h4', { textContent: title }), el('div', { className }, ...kids)) : null);

// Opens the pop-over under `anchor`, lets draw(node) fill it, then places it again now that it has its height.
export function openMenu(anchor, key, draw) {
  shut();
  const at = anchor.getBoundingClientRect(), node = popover(anchor, key, [], 'lb-menu');
  draw(node);
  node.style.top = `${Math.max(8, Math.min(at.bottom + 4, innerHeight - node.offsetHeight - 8))}px`;
  return node;
}

// Header, then one pane at a time (Filter, Sort, Tags, Actions), then Reset and Done.
//   tabs: [{ key, title, marked }]; list: the options of checklist(); top: sorting; tags: selectors; bottom: actions
export function fillMenu(node, { lead, title, count, top = [], tags = [], tabs, tab, pick, list, bottom = [], reset }) {
  const close = item('', shut, { icon: 'close' }); close.ariaLabel = close.title = 'Close';
  const scroll = node.scrollTop;
  const filter = el('section', {}, el('nav', { className: 'lb-tabs' }, ...tabs.map((x) => { const b = menuChip(x.title, tab === x.key, () => pick(x.key)); if (x.marked) b.append(glyph('funnel')); return b; })), ...checklist(list).nodes);
  const panes = [['filter', 'Filter', [filter]], ['sort', 'Sort', top], ['tags', 'Tags', tags], ['actions', 'Actions', bottom]]
    .map(([key, name, nodes]) => [key, name, nodes.filter(Boolean)]).filter(([, , nodes]) => nodes.length);
  const boxes = panes.map(([key, , nodes]) => Object.assign(el('div', { className: 'lb-pane' }, ...nodes), { id: `pane-${key}` }));
  const buttons = panes.map(([key, name]) => menuChip(name, false, () => show(key)));
  // Only shows and hides, so ticks and search text stay as they are.
  function show(key) {
    const now = panes.some(([k]) => k === key) ? key : 'filter';
    node.dataset.pane = now;
    panes.forEach(([k], i) => { boxes[i].hidden = k !== now; buttons[i].classList.toggle('on', k === now); buttons[i].ariaPressed = String(k === now); });
  }
  node.replaceChildren(...[
    el('header', {}, lead, el('strong', { textContent: title, dir: 'auto' }), el('small', { textContent: count }), close),
    el('nav', { className: 'lb-panes', ariaLabel: 'Menu sections' }, ...buttons),
    ...boxes,
    el('footer', {},
      el('button', { type: 'button', className: 'xl-clear', textContent: 'Reset', onclick: reset }),
      el('button', { type: 'button', className: 'xl-done', textContent: 'Done', onclick: shut }))
  ].filter(Boolean));
  show(node.dataset.pane);
  node.scrollTop = scroll;
}
