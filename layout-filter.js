// Each row and column filters its own objects by category and label. A view of the page: nothing is changed or saved.
import { Ink } from './ink.js';
import { Model } from './model.js';
import { Meta } from './meta.js';
import { Bus } from './events.js';
import { View } from './view.js';
import { Slots } from './slot-model.js';
import { Bands } from './bands.js';
import { passes } from './list-menu.js';

export const LayoutFilter = (() => {
  const FIELDS = ['cat', 'label'], NONE = new Set();
  const picked = new Map(); // row or column id -> { cat, label }: the unticked values
  const key = (v) => v.trim().toLowerCase();
  let page = null, last = '';

  const unticked = (id, field) => picked.get(id)?.[field] || NONE;
  const active = (id) => FIELDS.some((f) => unticked(id, f).size);

  // Each shown object's category and labels, from its sheet row or itself.
  function marked() {
    const items = Ink.page?.items || [];
    return new Map(Model.visible(items).map(({ obj }) => {
      const src = Slots.sources(obj, items).find((s) => s.cat || s.tags) || obj;
      return [obj.id, { cat: src.cat ? [src.cat] : [], label: Meta.split(src.tags) }];
    }));
  }
  // The values to tick in one row or column: key -> { name, count }.
  function tally(id, field, members) {
    const marks = marked(), out = new Map();
    for (const obj of members.get(id) || []) {
      const values = marks.get(obj)?.[field] || [];
      for (const name of new Set(values.length ? values : [''])) {
        const k = key(name), now = out.get(k) || { name, count: 0 };
        now.count++;
        out.set(k, now);
      }
    }
    for (const k of unticked(id, field)) if (!out.has(k)) out.set(k, { name: k, count: 0 });
    return out;
  }
  // The filters show, and apply, on the Layout tab, where the rows and columns are.
  function update() {
    if (Ink.page !== page) { page = Ink.page; picked.clear(); last = ''; }
    let hide = [];
    if (page && picked.size && View.tab === 'layout') {
      const marks = marked(), members = Bands.members(), out = new Set();
      for (const id of picked.keys()) for (const obj of members.get(id) || []) {
        const m = marks.get(obj);
        if (m && !FIELDS.every((f) => passes(unticked(id, f), m[f].map(key)))) out.add(obj);
      }
      hide = [...out];
    }
    const now = hide.join();
    if (now !== last) { last = now; Ink.veil(hide); }
  }
  const refresh = () => { update(); dispatchEvent(new Event('layout-filter')); };
  function set(id, field, values, on) {
    const own = picked.get(id) || { cat: new Set(), label: new Set() };
    for (const v of values) if (on) own[field].delete(v); else own[field].add(v);
    if (own.cat.size || own.label.size) picked.set(id, own); else picked.delete(id);
    refresh();
  }
  const clear = (id) => { picked.delete(id); refresh(); };
  Meta.onReplace((kind, from, to) => {
    for (const own of picked.values()) { const set = own[kind === 'label' ? 'label' : 'cat']; if (set.delete(from) && to) set.add(to); }
    last = '';
  });
  Bus.on(['render', 'open', 'page', 'tab'], Bus.coalesce(update));
  View.onTab(() => requestAnimationFrame(update));
  return { tally, unticked, active, set, clear };
})();
