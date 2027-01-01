// Layout tools: a grouped toolbar in the top header, and one popover for menus and for the item clicked on the page.
import { Ink } from './ink.js';
import { Model } from './model.js';
import { Meta } from './meta.js';
import { Bus } from './events.js';
import { View } from './view.js';
import { Icons } from './icons.js';
import { Slots } from './slot-model.js';
import { LayoutFit } from './layout-fit.js';
import { Bands } from './bands.js';
import { Popover, popHeader, popCard, popAction } from './popover.js';

(() => {
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.flat().filter((k) => k || k === 0)); return e; };
  const btn = (textContent, onclick, props = {}) => el('button', { type: 'button', textContent, onclick, ...props });
  const icon = (name, label, onclick, props = {}) => { const b = btn('', onclick, { title: label, ariaLabel: label, ...props }); b.innerHTML = Icons.svg(name); return b; };
  const items = () => Ink.page?.items || [];
  const { apply, counts, step } = Bands;
  const one = (id, patch) => apply(new Map([[id, patch]]));

  let adding = '';
  let open = null; // { id, rect }
  const blur = () => document.activeElement?.blur?.();
  const popover = Popover({ id: 'lypop', className: 'ly', keep: '.ly-tool, .ly-chip', onClose: () => { open = null; sync(); } });
  const pop = popover.node, close = () => popover.close();
  const show_ = (what, rect) => { open = { ...what, rect }; draw(); };
  const mark = (axis) => { close(); Bands.mark(axis, (now, id) => { adding = now; sync(); }); sync(); };

  // ---------- one item ----------
  const swatches = (s) => el('div', { className: 'pop-swatches' }, ['', ...Meta.COLOURS].map((c) => {
    const b = btn('', () => { one(s.id, { tint: c, colour: '' }); draw(); }, { ariaLabel: c || 'No colour', title: c ? '' : 'No colour', ariaPressed: String((s.tint || '') === c), className: c ? '' : 'none' });
    if (c) b.style.setProperty('--c', c);
    return b;
  }));

  function size(label, value, set) {
    const put = (v) => { blur(); set(Math.max(40, v || value)); draw(); };
    const input = el('input', { type: 'number', min: 40, step: 10, value: Math.round(value), ariaLabel: label, onchange: () => put(+input.value) });
    return el('div', { className: 'pop-step' }, el('span', { textContent: label }),
      el('div', {}, btn('−', () => put(Math.round(value) - 10), { ariaLabel: `Smaller ${label}` }), input, btn('+', () => put(Math.round(value) + 10), { ariaLabel: `Larger ${label}` })));
  }

  // ---------- pop-up contents ----------
  function itemView(s) {
    const zone = !s.band, col = s.band === 'col';
    const resize = (axis) => (v) => Bands.commit(LayoutFit.resize(items(), Ink.bounds, s.id, axis, v));
    const rule = (patch) => one(s.id, zone ? { want: { ...s.want, ...patch } } : patch);
    const now = zone ? s.want || {} : s;
    const rename = el('input', { value: s.name, dir: 'auto', ariaLabel: 'Name', onchange: () => { const v = rename.value.trim() || s.name; blur(); one(s.id, { name: v }); draw(); } });
    const dot = el('i', { className: 'pop-lead' });
    dot.innerHTML = Icons.svg(col ? 'colBand' : zone ? 'zone' : 'rowBand');
    if (s.tint) dot.style.setProperty('--c', s.tint);
    const count = zone ? 0 : counts(s.band).get(s.id) || 0;
    const kind = col ? 'Column' : zone ? 'Zone' : 'Row';
    const move = (d) => () => { step(s, d); draw(); };
    const copy = () => { const c = { ...s, id: Model.uid(), name: `${s.name} 2`, y: s.y + s.h + 10 }; Ink.swap([], [c]); open.id = c.id; draw(); };
    return [
      popHeader({ lead: dot, title: rename, sub: zone ? kind : `${kind} · ${count} object${count === 1 ? '' : 's'}`, onClose: close }),
      el('div', { className: 'pop-bar' },
        !zone && popAction('back', col ? 'Left' : 'Up', move(-1), { turn: col ? 0 : 90 }),
        !zone && popAction('back', col ? 'Right' : 'Down', move(1), { turn: col ? 180 : -90 }),
        zone && popAction('copy', 'Duplicate', copy),
        popAction(s.off ? 'eye' : 'eyeOff', s.off ? 'Show' : 'Hide', () => { one(s.id, { off: s.off ? 0 : 1 }); draw(); }),
        popAction('trash', 'Delete', () => { close(); if (zone) Ink.swap([s], []); else one(s.id, { gone: 1, off: 0 }); }, { danger: true })),
      popCard('Colour', swatches(s)),
      popCard('Size', zone
        ? [size('Width', s.w, (v) => one(s.id, { w: Math.max(60, v) })), size('Height', s.h, resize('y'))]
        : size(col ? 'Width' : 'Height', s.size, resize(col ? 'x' : 'y'))),
      popCard('Auto-snap objects with',
        Meta.selector({ kind: 'category', selected: Meta.split(now.cat), leave: close, onChange: (v) => { rule({ cat: v[0] || '' }); draw(); } }),
        Meta.selector({ kind: 'label', selected: Meta.split(now.tags), leave: close, onChange: (v) => { rule({ tags: Meta.join(v) }); draw(); } }),
        zone && el('label', { className: 'ly-toggle' }, el('span', { textContent: 'Right to left' }), el('input', { type: 'checkbox', checked: !!s.rtl, onchange: (e) => one(s.id, { rtl: e.target.checked ? 1 : 0 }) })))
    ];
  }

  // ---------- header ----------
  const tile = (name, label, run) => { const b = btn('', run, { className: 'ly-tool' }); b.innerHTML = `${Icons.svg(name)}<span>${label}</span>`; b.title = b.ariaLabel = label; return b; };
  const tiles = {
    col: tile('colAdd', 'Add column', () => { close(); Bands.add('col'); }),
    row: tile('rowAdd', 'Add row', () => { close(); Bands.add('row'); }),
    hsplit: tile('splitH', 'Split horizontally', () => mark('hsplit')),
    vsplit: tile('splitV', 'Split vertically', () => mark('vsplit'))
  };
  const tidy = tile('snap', 'Tidy grid', () => { close(); Bands.tidy(); });
  const note = el('span', { className: 'ly-note', hidden: true });
  // Capsules like the app's top header: add, arrange, view, page.
  const group = (label, ...kids) => el('div', { className: 'ly-group', role: 'group', ariaLabel: label }, ...kids);
  const split = () => el('i', { className: 'ly-sep' });
  const bar = document.querySelector('.rrow[data-tab="layout"]');
  bar.prepend(
    group('Add', tiles.col, tiles.row, split(), tiles.hsplit, tiles.vsplit, tidy));
  document.getElementById('stage').append(note); // over the page, so the header never shifts

  function sync() {
    for (const key of ['col', 'row', 'hsplit', 'vsplit']) tiles[key].setAttribute('aria-pressed', String(adding === key));
    tidy.disabled = !items().some((s) => s.band);
    note.hidden = !adding;
    note.textContent = /split/.test(adding) ? 'Click the page to place the splitter · Esc cancels' : 'Drag on the page to draw it · Esc cancels';
  }

  function draw() {
    if (View.tab !== 'layout' || !Ink.page) return close();
    sync();
    if (!open) return;
    if (pop.contains(document.activeElement) && /text|search|number/.test(document.activeElement.type)) return;
    const s = items().find((x) => x.id === open.id && !x.gone);
    if (!s) return close();
    popover.show(itemView(s), open.rect);
  }

  addEventListener('layout-close', close);
  addEventListener('layout-open', (e) => show_({ id: e.detail.id }, e.detail.rect));
  View.onTab(() => requestAnimationFrame(draw));
  Bus.on(['render', 'open', 'page', 'tab'], Bus.coalesce(draw));
})();
