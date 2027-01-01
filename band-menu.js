// The menu of one row or column: the same Excel-style sorting and filtering as notebooks, sections and pages.
import { Ink } from './ink.js';
import { Bus } from './events.js';
import { Meta } from './meta.js';
import { View } from './view.js';
import { Slots } from './slot-model.js';
import { Bands } from './bands.js';
import { LayoutFilter } from './layout-filter.js';
import { item, shut, isOpen, glyph } from './excel-menu.js';
import { openMenu, fillMenu, menuSection } from './list-menu.js';

export const BandMenu = (() => {
  const KEY = 'band-menu';
  const SORTS = [['az', 'A to Z', 'asc'], ['za', 'Z to A', 'desc'], ['cat', 'By category', 'tag'], ['label', 'By label', 'tag'], ['most', 'Most objects', 'desc'], ['few', 'Fewest objects', 'asc']];
  let node = null, id = '', tab = 'items', search = {};
  const items = () => Ink.page?.items || [];

  function draw() {
    const band = items().find((s) => s.id === id && !s.gone);
    if (!band || View.tab !== 'layout') return shut();
    const col = band.band === 'col', noun = col ? 'column' : 'row', Noun = col ? 'Column' : 'Row';
    const peers = Bands.peers(band), members = Bands.members(), n = (b) => members.get(b.id)?.length || 0;
    const hidden = peers.filter((b) => b.off).length, order = peers.map((b) => b.id), at = order.indexOf(id);
    const run = (job) => () => { job(); draw(); };
    const setOff = (list, off) => Bands.apply(new Map(list.map((b) => [b.id, { off: off ? 1 : 0 }])));

    const ticks = () => {
      if (tab === 'items') return {
        total: peers.length, empty: `No matching ${noun}s`,
        entries: () => peers.map((b) => ({ key: b.id, text: b.name, count: n(b), checked: !items().find((s) => s.id === b.id)?.off })),
        set: (keys, on) => { setOff(peers.filter((b) => keys.includes(b.id)), !on); draw(); }
      };
      const tally = LayoutFilter.tally(id, tab, members);
      return {
        total: n(band), empty: 'No matching values',
        entries: () => [...tally].sort((a, b) => a[1].name.localeCompare(b[1].name, undefined, { numeric: true }))
          .map(([key, v]) => ({ key, text: v.name || '(Empty)', count: v.count, checked: !LayoutFilter.unticked(id, tab).has(key) })),
        set: (keys, on) => { LayoutFilter.set(id, tab, keys, on); draw(); }
      };
    };
    const tabs = [{ key: 'items', title: `${Noun}s`, marked: hidden }, ...[['cat', 'Categories'], ['label', 'Labels']].map(([key, title]) => ({ key, title, marked: LayoutFilter.unticked(id, key).size }))];

    fillMenu(node, {
      lead: glyph(col ? 'column' : 'row'), title: band.name, count: `${n(band)} object${n(band) === 1 ? '' : 's'}`,
      top: [menuSection(`Sort ${noun}s`, 'lb-grid', ...SORTS.map(([how, text, icon]) => item(text, run(() => Bands.sortBands(band.band, how, Slots.regionOf(items(), band))), { icon, off: peers.length < 2 })))],
      tabs, tab, pick: (key) => { tab = key; draw(); },
      list: { ...ticks(), query: search[tab], typed: (v) => { search[tab] = v; } },
      // What this row or column gives to the objects snapped into it.
      tags: ['category', 'label'].map((kind) => Meta.selector({ kind, selected: Meta.split(kind === 'label' ? band.tags : band.cat), leave: shut,
        onChange: (v) => { Bands.apply(new Map([[id, kind === 'label' ? { tags: Meta.join(v) } : { cat: v[0] || '' }]])); draw(); } })),
      bottom: [
        menuSection('Name', 'lb-column', Object.assign(document.createElement('input'), { value: band.name, dir: 'auto', ariaLabel: 'Name',
          onchange: (e) => { const name = e.target.value.trim(); if (name) { Bands.apply(new Map([[id, { name }]])); e.target.blur(); draw(); } },
          onkeydown: (e) => { if (e.key !== 'Escape') e.stopPropagation(); } })),
        menuSection('Arrange', 'lb-grid',
          item(col ? 'Move left' : 'Move up', run(() => Bands.step(band, -1)), { icon: col ? 'left' : 'asc', off: at <= 0 }),
          item(col ? 'Move right' : 'Move down', run(() => Bands.step(band, 1)), { icon: col ? 'right' : 'desc', off: at < 0 || at >= order.length - 1 })),
        menuSection('Visibility', 'lb-column',
          item(band.off ? `Show this ${noun}` : `Hide this ${noun}`, run(() => setOff([band], !band.off)), { icon: band.off ? 'show' : 'hide' }),
          item(hidden ? `Show all (${hidden} hidden)` : 'Show all', run(() => setOff(peers, false)), { icon: 'show', off: !hidden }),
          item(`Hide empty ${noun}s`, run(() => setOff(peers.filter((b) => !b.off && !n(b)), true)), { icon: 'hide', off: !peers.some((b) => !b.off && !n(b)) })),
        menuSection('Manage', 'lb-column',
          item(`Delete ${noun}`, () => { shut(); Bands.apply(new Map([[id, { gone: 1, off: 0 }]])); }, { icon: 'trash', danger: true }))
      ],
      reset: run(() => { LayoutFilter.clear(id); if (hidden) setOff(peers, false); })
    });
  }

  function open(anchor, bandId) {
    if (isOpen(KEY) && id === bandId) return shut();
    dispatchEvent(new Event('layout-close'));
    id = bandId; tab = 'items'; search = {};
    openMenu(anchor, KEY, (n) => { node = n; draw(); });
  }
  // Undo and other changes made while the menu is open.
  Bus.on(['render', 'open', 'page'], Bus.coalesce(() => { if (isOpen(KEY) && !node.contains(document.activeElement)) draw(); }));
  View.onTab(() => { if (isOpen(KEY)) shut(); });
  return { open };
})();
