import { Icons } from './icons.js';
import { checklist, item, popover, shut as shutMenu, isOpen, glyph } from './excel-menu.js';
// The one search + filter / sort / group bar, shared by notebooks, sections, pages and objects.
// Sorting, grouping, filtering and hiding only change the view: the stored order is never touched.
// The menu is the same for every list; what a list can do to its rows is passed in as `commands`.
export const ListBar = (() => {
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>';
  // ids start with their creation time, for records that have no date of their own
  const dateOf = (o) => o.created || parseInt(String(o.id).slice(0, -5), 36) || 0;
  const AGES = [[0, 'Today'], [1, 'Yesterday'], [7, 'Last 7 days'], [30, 'Last 30 days'], [Infinity, 'Older']];
  const ageOf = (time) => { const days = Math.max(0, Math.round((new Date().setHours(0, 0, 0, 0) - new Date(time).setHours(0, 0, 0, 0)) / 864e5)); return AGES.findIndex(([max]) => days <= max); };
  const compare = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  // get(item) is the record, name(record) its title, labels(item) and facet.values(item) are string lists.
  return function ({ id, before, noun, get = (i) => i, name = (o) => o.name || '', labels = (i) => get(i).labels || [], text, facets = [], actions = [], extra = [], title = noun[0].toUpperCase() + noun.slice(1), onChange, commands = {} }) {
    // commands: select(ids), unselect(), remove(ids), can(id) and, when hiding means more than leaving
    // the row out, hidden: { has(item), set(items, on), listed: true }.
    const idOf = (i) => get(i).id, can = (i) => commands.can?.(idOf(i)) ?? true;
    const KEY = `inknotes.list.${id}`;
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* private mode */ }
    const view = { sort: saved.sort || 'manual', desc: !!saved.desc, group: saved.group || '' };
    const all = [{ key: 'labels', title: 'Labels', values: labels, every: true }, ...facets];
    const unticked = Object.fromEntries(all.map((f) => [f.key, new Set()]));
    let query = '', items = [], visible = [], fixedList = false, tab = 'items', pop = null;
    const search = {}; // what is typed in the menu's search box, per tab
    // Rows hidden from this list, remembered on this device.
    const away = new Set();
    try { for (const x of JSON.parse(localStorage.getItem(`${KEY}.hidden`)) || []) away.add(x); } catch { /* private mode */ }
    const hidden = commands.hidden || {
      has: (i) => away.has(idOf(i)),
      set(list, on) {
        for (const i of list) if (on) away.add(idOf(i)); else away.delete(idOf(i));
        try { localStorage.setItem(`${KEY}.hidden`, JSON.stringify([...away])); } catch { /* private mode */ }
      }
    };
    const narrowed = () => Object.values(unticked).some((s) => s.size);
    const filtering = () => !!query || narrowed();
    const arranged = () => filtering() || view.sort !== 'manual' || !!view.group;
    const input = el('input', { type: 'search', placeholder: `Search ${noun}`, autocomplete: 'off', ariaLabel: `Search ${noun}` });
    const button = el('button', { type: 'button', title: 'Filter, sort and group', ariaLabel: `Filter, sort and group ${noun}`, innerHTML: ICON });
    const count = el('small');
    const find = el('button', { type: 'button', title: `Search ${noun}`, ariaLabel: `Search ${noun}`, innerHTML: Icons.svg('search') });
    const shut = el('button', { type: 'button', className: 'lb-shut', title: 'Close search', ariaLabel: 'Close search', innerHTML: Icons.svg('close') });
    const bar = el('div', { className: 'listbar' }, el('div', { className: 'lb-title' }, el('b', { textContent: title }), count),
      el('div', { className: 'lb-search' }, input, shut), find, button, ...extra);
    const collapse = () => bar.classList.remove('searching');
    const clearSearch = () => { collapse(); if (query) { query = input.value = ''; mark(); onChange(); } };
    find.onclick = () => { bar.classList.add('searching'); input.focus(); };
    shut.onclick = () => { clearSearch(); find.focus(); };
    input.onkeydown = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut.click(); } };
    bar.addEventListener('focusout', (e) => { if (!query && !bar.contains(e.relatedTarget)) collapse(); });
    before.before(bar);
    const mark = () => button.classList.toggle('on', narrowed() || view.sort !== 'manual' || !!view.group || items.some((i) => hidden.has(i)));
    const remember = () => { try { localStorage.setItem(KEY, JSON.stringify(view)); } catch { /* private mode */ } };
    const changed = () => { remember(); onChange(); mark(); if (isOpen(KEY)) draw(); };
    function reset() { collapse(); query = input.value = ''; Object.values(unticked).forEach((s) => s.clear()); mark(); }
    input.oninput = () => { query = input.value.trim().toLowerCase(); mark(); onChange(); };

    const chip = (label, on, run) => Object.assign(el('button', { type: 'button', textContent: label, className: `lb-chip${on ? ' on' : ''}`, onclick: run }), { ariaPressed: String(on) });
    const head = (text) => el('h4', { textContent: text });
    const sortItems = () => [['name', false, 'A to Z', 'asc'], ['name', true, 'Z to A', 'desc'], ['date', false, 'Newest first', 'desc'], ['date', true, 'Oldest first', 'asc'], ['labels', false, 'By label', 'tag'], ['manual', false, 'Manual order', 'manual']]
      .map(([sort, desc, text, icon]) => item(text, () => { Object.assign(view, { sort, desc }); changed(); }, { icon, on: view.sort === sort && (sort === 'manual' || view.desc === desc) }));

    // The ticks under one tab: the rows themselves, or the values of one property.
    function ticks() {
      const facet = all.find((f) => f.key === tab);
      if (!facet) {
        return {
          total: items.length, empty: `No matching ${noun}`,
          entries: () => items.map((i) => ({ key: idOf(i), text: name(get(i)) || 'Unnamed', checked: !hidden.has(i) })),
          set: (keys, on) => { const wanted = new Set(keys); hidden.set(items.filter((i) => wanted.has(idOf(i)) && (on || can(i))), !on); changed(); }
        };
      }
      const tally = new Map();
      for (const i of items) { const v = facet.values(i); for (const x of new Set(v.length ? v : [''])) tally.set(x, (tally.get(x) || 0) + 1); }
      for (const x of unticked[tab]) if (!tally.has(x)) tally.set(x, 0);
      return {
        total: items.length,
        entries: () => [...tally.keys()].sort(compare).map((v) => ({ key: v, text: v || '(Empty)', count: tally.get(v), checked: !unticked[facet.key].has(v) })),
        set: (keys, on) => { for (const v of keys) if (on) unticked[facet.key].delete(v); else unticked[facet.key].add(v); changed(); }
      };
    }
    // Buttons that act on every row now in the list.
    function bulk() {
      const ids = () => visible.filter(can).map(idOf), n = visible.filter(can).length, gone = items.filter((i) => hidden.has(i)).length;
      const run = (job) => () => { job(); changed(); };
      return el('div', { className: 'lb-grid' },
        commands.select && item('Select all', () => { const list = ids(); shutMenu(); commands.select(list); }, { icon: 'select', off: !n }),
        commands.unselect && item('Unselect all', run(() => commands.unselect()), { icon: 'unselect' }),
        item('Hide all', run(() => hidden.set(visible.filter(can), true)), { icon: 'hide', off: !visible.some((i) => can(i) && !hidden.has(i)) }),
        item(gone ? `Show all (${gone} hidden)` : 'Show all', run(() => hidden.set(items, false)), { icon: 'show', off: !gone }),
        commands.unlink && item(`Ungroup all (${n}), keep ink`, () => { const list = ids(); shutMenu(); commands.unlink(list); }, { icon: 'ungroup', off: !n }),
        commands.remove && item(`Delete all (${n})…`, () => { const list = ids(); shutMenu(); commands.remove(list); }, { icon: 'trash', danger: true, off: !n }));
    }
    function draw() {
      if (!pop) return;
      const tabs = [{ key: 'items', title }, ...(fixedList ? [] : all)];
      if (!tabs.some((x) => x.key === tab)) tab = 'items';
      const marked = (key) => (key === 'items' ? items.some((i) => hidden.has(i)) : unticked[key].size);
      const list = checklist({ ...ticks(), query: search[tab], typed: (v) => { search[tab] = v; } });
      const close = item('', shutMenu, { icon: 'close' }); close.ariaLabel = close.title = 'Close';
      const top = pop.scrollTop;
      pop.replaceChildren(...[
        el('header', {}, el('strong', { textContent: title }), el('small', { textContent: `${visible.length} of ${items.length}` }), close),
        fixedList ? null : el('section', {}, head('Sort'), el('div', { className: 'lb-grid' }, ...sortItems())),
        fixedList ? null : el('section', {}, head('Group by'), el('div', { className: 'lb-chips' }, ...[['', 'None'], ['date', 'Date'], ...all.map((f) => [f.key, f.title])].map(([k, text]) => chip(text, view.group === k, () => { view.group = k; changed(); })))),
        el('section', {}, head('Filter'), el('nav', { className: 'lb-tabs' }, ...tabs.map((x) => { const b = chip(x.title, tab === x.key, () => { tab = x.key; draw(); }); if (marked(x.key)) b.append(glyph('funnel')); return b; })), ...list.nodes),
        el('section', {}, head(`All ${noun} in this list`), bulk()),
        el('footer', {},
          el('button', { type: 'button', className: 'xl-clear', textContent: 'Reset', onclick: () => { reset(); hidden.set(items, false); Object.assign(view, { sort: 'manual', desc: false, group: '' }); changed(); } }),
          ...actions.map(([text, run]) => el('button', { type: 'button', className: 'xl-clear', textContent: text, onclick: () => { shutMenu(); run(); } })),
          el('button', { type: 'button', className: 'xl-done', textContent: 'Done', onclick: shutMenu }))
      ].filter(Boolean));
      pop.scrollTop = top;
    }
    function open() {
      shutMenu();
      pop = popover(button, KEY, [], 'lb-menu'); draw();
      // placed again now that it has its height
      pop.style.top = `${Math.max(8, Math.min(button.getBoundingClientRect().bottom + 4, innerHeight - pop.offsetHeight - 8))}px`;
    }
    button.onclick = () => (isOpen(KEY) ? shutMenu() : open());

    // Returns the matching items as [heading, items] groups; pinned records stay on top.
    // "fixed" lists keep their order: search still works, nothing else does.
    function apply(list, fixed = false) {
      items = list; fixedList = fixed; bar.classList.toggle('fixed', fixed);
      // a command may keep hidden rows in the list (objects stay there, faded)
      const kept = hidden.listed ? list : list.filter((i) => !hidden.has(i));
      const total = (found) => { visible = found; queueMicrotask(() => { count.textContent = found.length === list.length ? String(list.length) : `${found.length} of ${list.length}`; mark(); }); };
      if (fixed) {
        const found = kept.filter((i) => name(get(i)).toLowerCase().includes(query));
        total(found);
        return { found, groups: [['', found]] };
      }
      const found = kept.filter((i) => {
        const words = [name(get(i)), ...labels(i), text?.(i)].join(' ').toLowerCase();
        // as in Excel: a row stays while any of its values is still ticked
        return words.includes(query) && all.every((f) => { const out = unticked[f.key], has = f.values(i); return !out.size || (has.length ? has : ['']).some((v) => !out.has(v)); });
      });
      total(found);
      const by = { name: (a, b) => compare(name(get(a)), name(get(b))), date: (a, b) => dateOf(get(b)) - dateOf(get(a)),
        labels: (a, b) => compare(labels(a)[0] || '\uffff', labels(b)[0] || '\uffff') || compare(name(get(a)), name(get(b))) }[view.sort];
      if (by) found.sort((a, b) => (view.desc ? -by(a, b) : by(a, b)));
      found.sort((a, b) => (get(b).pin || 0) - (get(a).pin || 0));
      const facet = all.find((f) => f.key === view.group);
      if (!facet && view.group !== 'date') return { found, groups: [['', found]] };
      const groups = new Map();
      for (const i of found) {
        const age = facet ? 0 : ageOf(dateOf(get(i)));
        const title = facet ? facet.values(i)[0] || `No ${facet.title.toLowerCase()}` : AGES[age][1];
        if (!groups.has(title)) groups.set(title, { order: facet ? (facet.values(i)[0] ? 0 : 1) : age, list: [] });
        groups.get(title).list.push(i); // an item with several labels sits under its first
      }
      return { found, groups: [...groups].sort(([a, x], [b, y]) => x.order - y.order || compare(a, b)).map(([t, g]) => [t, g.list]) };
    }
    mark();
    return { apply, reset, open, filtering, isHidden: (i) => hidden.has(i), get searching() { return !!query; }, get arranged() { return arranged(); } };
  };
})();
