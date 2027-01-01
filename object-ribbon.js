// The Objects ribbon tab.
import { View } from './view.js';
import { Ink } from './ink.js';
import { Detect } from './detect.js';
import { Icons } from './icons.js';

export function createRibbon({ host, actions, objects, picked, listed, close }) {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  const phone = () => innerWidth <= 600;
  const SVG = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const GLYPH = {
    detect: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><rect x="8.5" y="8.5" width="7" height="7" rx="1.5"/>',
    lasso: '<path d="M12 4c5 0 9 2.5 9 6s-4 6-9 6-9-2.5-9-6 4-6 9-6zM7 15c-2 3 0 5 3 5"/>',
    boxes: '<rect x="3" y="4" width="11" height="7" rx="1.5"/><rect x="9" y="14" width="12" height="7" rx="1.5"/>',
    merge: '<path d="M4 5h6v6H4zM14 13h6v6h-6zM10 8h7v5M7 11v5h7"/>',
    split: '<path d="M12 3v18M4 7h4v10H4zM16 7h4v10h-4z"/>',
    ungroup: '<path d="M4 4h6v6H4zM14 14h6v6h-6z" stroke-dasharray="2.5 2.5"/><path d="M14 10l5-5M5 19l5-5"/>',
    delete: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5"/>',
    add: '<path d="M12 5v14M5 12h14"/>',
    left: '<path d="M4 4v16"/><rect x="7" y="6" width="13" height="4" rx="1"/><rect x="7" y="14" width="8" height="4" rx="1"/>',
    center: '<path d="M12 3v3M12 10v4M12 18v3"/><rect x="4" y="6" width="16" height="4" rx="1"/><rect x="7" y="14" width="10" height="4" rx="1"/>',
    right: '<path d="M20 4v16"/><rect x="4" y="6" width="13" height="4" rx="1"/><rect x="9" y="14" width="8" height="4" rx="1"/>',
    top: '<path d="M4 4h16"/><rect x="6" y="7" width="4" height="13" rx="1"/><rect x="14" y="7" width="4" height="8" rx="1"/>',
    middle: '<path d="M3 12h3M10 12h4M18 12h3"/><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="7" width="4" height="10" rx="1"/>',
    bottom: '<path d="M4 20h16"/><rect x="6" y="4" width="4" height="13" rx="1"/><rect x="14" y="9" width="4" height="8" rx="1"/>',
    stack: '<rect x="5" y="4" width="14" height="6" rx="1.5"/><rect x="5" y="14" width="14" height="6" rx="1.5"/>',
    row: '<rect x="4" y="5" width="6" height="14" rx="1.5"/><rect x="14" y="5" width="6" height="14" rx="1.5"/>',
    isolate: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/>',
    import: '<path d="M12 3v11m-4.5-4.5L12 14l4.5-4.5M5 16v3a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3"/>',
    export: '<path d="M12 15V4m-4.5 4.5L12 4l4.5 4.5M5 16v3a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3"/>',
    labels: '<path d="M4 12V4h8l8 8-8 8z"/><circle cx="8.5" cy="8.5" r="1.2"/>'
  };
  // Fills the Objects ribbon tab.
  function ribbon() {
    const act = (text, title, run, { icon, className = '', only = false, id = '' } = {}) => {
      const b = el('button', { type: 'button', title, onclick: run, id, className: `${className}${only ? ' ico-only' : ''}`,
        innerHTML: (icon ? SVG(GLYPH[icon]) : '') + (only ? '' : `<span>${text}</span>`) });
      b.setAttribute('aria-label', title);
      return b;
    };
    const seg = (label, ...kids) => { const e = el('div', { className: 'seg' }, ...kids); e.setAttribute('role', 'group'); e.setAttribute('aria-label', label); return e; };
    // One button: isolates the picked objects, and brings everything back when some are hidden.
    const isolate = () => {
      if (objects().some((r) => r.obj.hide)) return actions.hide(() => false);
      if (!picked().size) return host.ask('Pick objects first: Ctrl or Shift + click them in the list.', null);
      const ids = new Set(picked()); actions.hide((o) => !ids.has(o.id));
    };
    // Everything sits in one flat row; each group is named so it can be found at a glance.
    const edits = [['merge', 'Merge', 'Join the picked boxes (M)'], ['split', 'Split', 'Break the picked boxes apart (S)'], ['ungroup', 'Ungroup', 'Remove the object, keep its ink (U)'], ['delete', 'Delete', 'Delete the object and its ink (Delete)']]
      .map(([name, text, title]) => act(text, title, () => Detect.edit(name, [...picked()]), { icon: name, className: name === 'delete' ? 'danger' : '' }));
    const named = (label, ...kids) => seg(label, el('small', { className: 'obj-cap', textContent: label }), ...kids);
    // The same two tools as on the Draw tab; data-tool keeps both sets highlighted together.
    const tool = (name, text, title) => {
      const b = act(text, title, () => host.tool(name), { only: true });
      b.innerHTML = Icons.svg(name); b.dataset.tool = name; b.classList.toggle('on', host.currentTool() === name);
      return b;
    };
    document.querySelector('.rrow[data-tab="objects"]').append(
      named('Tools', tool('select', '', 'Select and move (S)'), tool('lasso', '', 'Lasso: merge or split (L)'), tool('pan', '', 'Pan (V)')),
      named('Create',
        act('Detect', 'Detect objects, then correct them', () => { if (phone()) close(); Detect.start(); }, { icon: 'detect', className: 'primary' }),
        act('Quick', 'Circle ink again and again: each loop is one object', () => { if (phone()) { close(); View.hideSidebar(); } Detect.quick(); }, { icon: 'lasso' }),
        act('', 'Make an object from the selection, or lasso some ink', () => { if (phone()) View.hideSidebar(); host.make(); }, { icon: 'add', only: true })),
      named('Show', el('div', { className: 'obj-modes' }, ...[['off', 'No names', 'Hide name tags'], ['compact', 'Short', 'Short name tags (numbers for unnamed objects)'], ['full', 'Full', 'Full name tags']].map(([mode, text, title]) => {
        const b = act(text, title, () => { Ink.setTagMode(mode); markTags(); });
        b.dataset.mode = mode;
        return b;
      })), act('', 'Show only picked', isolate, { icon: 'isolate', only: true, id: 'objIsolate' })),
      named('Edit boxes', ...edits),
      named('Align', ...[['x', 0, 'left', 'Align left'], ['x', 0.5, 'center', 'Align centre'], ['x', 1, 'right', 'Align right'], ['y', 0, 'top', 'Align top'], ['y', 0.5, 'middle', 'Align middle'], ['y', 1, 'bottom', 'Align bottom']]
        .map(([axis, at, icon, title]) => act('', title, () => actions.align(axis, at), { icon, only: true }))),
      named('Stack',
        act('', 'Stack down the page', () => actions.stack('y'), { icon: 'stack', only: true }),
        act('', 'Stack across the page', () => actions.stack('x'), { icon: 'row', only: true }),
        el('input', { type: 'number', className: 'obj-gap', min: 0, max: 1000, step: 4, value: actions.gap, title: 'Space between stacked objects', ariaLabel: 'Space between stacked objects',
          onchange: (e) => { e.target.value = actions.setGap(e.target.value.trim()); } })),
      seg('Picked', act('', 'Clear the picked objects', () => host.clearPicked(), { id: 'objUnpick', className: 'obj-picked' })));
    markTags();
  }
  function markTags() {
    for (const b of document.querySelectorAll('.obj-modes button')) { const on = b.dataset.mode === Ink.tagMode; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  }
  function tally() {
    if (!host || !$('objUnpick')) return;
    const n = listed().filter((r) => picked().has(r.obj.id)).length;
    $('objUnpick').querySelector('span').textContent = `${n} picked ✕`;
    $('objUnpick').parentElement.hidden = !n;
    const hidden = objects().some((r) => r.obj.hide), b = $('objIsolate'), title = hidden ? 'Show all objects' : 'Show only picked';
    b.title = title; b.setAttribute('aria-label', title); b.classList.toggle('on', hidden);
  }
  return { ribbon, tally };
}
