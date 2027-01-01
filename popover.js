// A reusable floating card: anchored to a rectangle, kept on screen, closed by Escape or an outside press.
// Build its contents with popHeader, popCard and popAction so every pop-up looks the same. Styles: popover.css.
import { Icons } from './icons.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.flat().filter((k) => k || k === 0)); return e; };
const svg = (name) => { const i = el('i', { className: `pop-ico ico-${name}` }); i.innerHTML = Icons.svg(name); return i; };

export function popHeader({ lead, title, sub, onClose }) {
  const x = el('button', { type: 'button', className: 'pop-x', title: 'Close', ariaLabel: 'Close', onclick: onClose }, svg('close'));
  return el('header', { className: 'pop-head' }, lead, el('div', { className: 'pop-titles' }, typeof title === 'string' ? el('b', { textContent: title, dir: 'auto' }) : title, sub && el('small', { textContent: sub })), x);
}
export const popCard = (title, ...kids) => el('section', { className: 'pop-card' }, title && el('h5', { textContent: title }), ...kids);
export const popAction = (icon, label, run, { danger = false, turn = 0, off = false } = {}) => {
  const i = svg(icon);
  if (turn) i.style.transform = `rotate(${turn}deg)`;
  return el('button', { type: 'button', className: `pop-action${danger ? ' danger' : ''}`, onclick: run, disabled: off }, i, el('span', { textContent: label }));
};

export function Popover({ id, className = '', keep = '', onClose }) {
  const node = el('div', { id, className: `pop ${className}`, hidden: true, role: 'dialog' });
  document.body.append(node);
  let rect = null;
  function place() {
    const w = node.offsetWidth, h = node.offsetHeight;
    node.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - w - 8))}px`;
    node.style.top = `${Math.max(8, Math.min(rect.bottom + 8, innerHeight - h - 8))}px`;
  }
  function close() {
    if (node.hidden) return;
    node.hidden = true; node.replaceChildren();
    onClose?.();
  }
  addEventListener('pointerdown', (e) => {
    if (node.hidden || node.contains(e.target) || (keep && e.target.closest?.(keep))) return;
    document.activeElement?.blur?.(); close();
  }, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  return {
    node, close,
    show(nodes, at) {
      const top = node.scrollTop;
      rect = at;
      node.replaceChildren(...nodes.flat(2).filter(Boolean));
      node.hidden = false; node.scrollTop = top;
      place();
    }
  };
}
