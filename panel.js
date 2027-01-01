// One look for Detect, Quick and the rename pop-up: a header, titled sections, one main button.
export const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const GLYPHS = {
  merge: 'M4 5h6v6H4zM14 13h6v6h-6zM10 8h7v5M7 11v5h7', split: 'M12 3v18M4 7h4v10H4zM16 7h4v10h-4z', exclude: 'M12 3a9 9 0 100 18 9 9 0 000-18zM6 6l12 12',
  lasso: 'M12 4c5 0 9 2.5 9 6s-4 6-9 6-9-2.5-9-6 4-6 9-6zM7 15c-2 3 0 5 3 5', box: 'M4 5h16v14H4z', lines: 'M4 7h16M4 12h16M4 17h10',
  shapes: 'M4 13h7v7H4zM16.5 13a3.5 3.5 0 100 7 3.5 3.5 0 000-7zM12 3l4 7H8z', minus: 'M5 12h14', plus: 'M5 12h14M12 5v14',
  undo: 'M9 7L4 12l5 5M4 12h10a6 6 0 016 6', close: 'M6 6l12 12M18 6L6 18', shuffle: 'M3 7h4l10 10h4M17 13l4 4-4 4M3 17h4l3-3M14 10l3-3h4M17 3l4 4-4 4',
  reset: 'M4 12a8 8 0 1 0 2.5-5.800M4 4v5h5'
};
export const button = (text, run, className = '', title = '', glyph = '') => {
  const b = el('button', { type: 'button', onclick: run, className, title });
  if (glyph) b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${GLYPHS[glyph]}"/></svg>`;
  b.append(el('span', { textContent: text }));
  return b;
};
export const segment = (items) => el('div', { className: 'dt-seg' }, ...items);
// A setting: its name on the left, its control on the right.
export const row = (name, control) => el('div', { className: 'dt-row' }, el('span', { textContent: name }), control);
export const section = (name, ...kids) => el('section', {}, el('h4', { textContent: name }), ...kids);
export const light = (list, index) => list.forEach((b, i) => { b.classList.toggle('on', i === index); b.setAttribute('aria-pressed', i === index); });
export function header(...icons) {
  const count = el('strong'), title = el('b'), hint = el('small');
  return { count, title, hint, head: el('header', {}, count, el('div', {}, title, hint), ...icons) };
}
// How a drag picks, in Detect and Quick: a loop or a rectangle. Remembered on this device.
const KEY = 'inknotes.detectMode';
let mode = 'lasso';
try { if (localStorage.getItem(KEY) === 'box') mode = 'box'; } catch { /* private mode */ }
export const areaMode = {
  get value() { return mode; },
  buttons(changed, keys = false) {
    const list = [['lasso', 'Lasso', 'Draw a loop around ink', 'L'], ['box', 'Box', 'Drag a rectangle over ink', 'B']].map(([m, text, title, key]) => button(text, () => {
      mode = m;
      try { localStorage.setItem(KEY, m); } catch { /* private mode */ }
      light(list, m === 'box' ? 1 : 0); changed?.();
    }, '', keys ? `${title} (${key})` : title, m));
    light(list, mode === 'box' ? 1 : 0);
    return list;
  }
};
// The panel sits at the top right of the page (a bottom sheet on phones); drag its header to move it.
export function floating(bar, head) {
  let moved = false;
  head.onpointerdown = (e) => {
    if (innerWidth <= 700 || e.target.closest('button')) return;
    const r = bar.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    head.setPointerCapture(e.pointerId);
    head.onpointermove = (m) => {
      moved = true;
      bar.style.right = 'auto';
      bar.style.left = `${Math.max(0, Math.min(innerWidth - r.width, m.clientX - dx))}px`;
      bar.style.top = `${Math.max(0, Math.min(innerHeight - 60, m.clientY - dy))}px`;
    };
    head.onpointerup = head.onpointercancel = () => { head.onpointermove = null; };
  };
  return () => {
    if (moved) return;
    const r = document.getElementById('stage').getBoundingClientRect(), wide = innerWidth > 700;
    const top = wide ? `${Math.max(8, r.top + 12)}px` : '', right = wide ? `${Math.max(8, innerWidth - r.right + 16)}px` : '';
    if (bar.style.top !== top) bar.style.top = top;
    if (bar.style.right !== right) bar.style.right = right;
  };
}
