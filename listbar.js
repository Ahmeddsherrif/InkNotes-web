// The one search + filter / sort / group bar, shared by notebooks, sections, pages and objects.
// Sorting and grouping only change the view: the stored order is never touched.
const ListBar = (() => {
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>';
  // ids start with their creation time, for records that have no date of their own
  const dateOf = (o) => o.created || parseInt(String(o.id).slice(0, -5), 36) || 0;
  const AGES = [[0, 'Today'], [1, 'Yesterday'], [7, 'Last 7 days'], [30, 'Last 30 days'], [Infinity, 'Older']];
  const ageOf = (time) => { const days = Math.max(0, Math.round((new Date().setHours(0, 0, 0, 0) - new Date(time).setHours(0, 0, 0, 0)) / 864e5)); return AGES.findIndex(([max]) => days <= max); };
  const compare = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  let pop = null, owner = null;
  function close() { pop?.remove(); pop = owner = null; }
  addEventListener('pointerdown', (e) => { if (pop && !pop.contains(e.target) && !owner.contains(e.target)) close(); }, true);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && pop) { e.stopPropagation(); close(); } }, true);
  addEventListener('resize', close);

  // get(item) is the record, name(record) its title, labels(item) and facet.values(item) are string lists.
  return function ({ id, before, noun, get = (i) => i, name = (o) => o.name || '', labels = (i) => get(i).labels || [], text, facets = [], actions = [], extra = [], title = noun[0].toUpperCase() + noun.slice(1), onChange }) {
    const KEY = `inknotes.list.${id}`;
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* private mode */ }
    const view = { sort: saved.sort || 'manual', desc: !!saved.desc, group: saved.group || '' };
    const all = [{ key: 'labels', title: 'Labels', values: labels, every: true }, ...facets];
    const chosen = Object.fromEntries(all.map((f) => [f.key, new Set()]));
    let query = '', items = [], shown = 0;
    const filtering = () => !!query || Object.values(chosen).some((s) => s.size);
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
    const mark = () => button.classList.toggle('on', arranged() && (!query || view.sort !== 'manual' || !!view.group || Object.values(chosen).some((s) => s.size)));
    const changed = () => {
      try { localStorage.setItem(KEY, JSON.stringify(view)); } catch { /* private mode */ }
      mark(); onChange(); if (pop && owner === button) draw();
    };
    function reset() { collapse(); query = input.value = ''; Object.values(chosen).forEach((s) => s.clear()); mark(); }
    input.oninput = () => { query = input.value.trim().toLowerCase(); mark(); onChange(); };

    const chip = (label, on, run, facet) => {
      const c = facet?.chip ? facet.chip(label) : el('button', { textContent: label });
      c.type = 'button'; c.classList.add('lb-chip'); c.classList.toggle('on', on); c.setAttribute('aria-pressed', on); c.onclick = run;
      return c;
    };
    const section = (title, chips) => el('section', {}, el('h5', { textContent: title }), el('div', {}, ...chips));
    function draw() {
      const pick = (key, value) => () => { view[key] = value; changed(); };
      const sorts = [['manual', 'Manual'], ['name', 'Name'], ['date', 'Date'], ['labels', 'Labels']];
      const groups = [['', 'None'], ['date', 'Date'], ...all.map((f) => [f.key, f.title])];
      const filters = all.map((f) => {
        const names = [...new Set(items.flatMap(f.values).concat(...chosen[f.key]))].sort(compare);
        return names.length ? section(`Filter by ${f.title.toLowerCase()}`, names.map((n) => chip(n, chosen[f.key].has(n), () => { if (!chosen[f.key].delete(n)) chosen[f.key].add(n); changed(); }, f))) : null;
      });
      const order = view.sort === 'date' ? (view.desc ? 'Oldest first' : 'Newest first') : (view.desc ? 'Z to A' : 'A to Z');
      pop.replaceChildren(...[
        section('Sort by', [...sorts.map(([k, t]) => chip(t, view.sort === k, pick('sort', k))), view.sort === 'manual' ? null : chip(`⇅ ${order}`, false, pick('desc', !view.desc))]),
        section('Group by', groups.map(([k, t]) => chip(t, view.group === k, pick('group', k)))),
        ...filters,
        el('footer', {}, Icons.compact(el('button', { type: 'button', textContent: 'Reset', onclick: () => { reset(); Object.assign(view, { sort: 'manual', desc: false, group: '' }); changed(); } })),
          ...actions.map(([t, run]) => Icons.compact(el('button', { type: 'button', textContent: t, onclick: () => { close(); run(); } }))))
      ].filter(Boolean));
    }
    function open() {
      close(); owner = button; pop = el('div', { className: 'lb-pop' }); document.body.append(pop); draw();
      const r = button.getBoundingClientRect();
      pop.style.left = `${Math.max(8, Math.min(r.left, innerWidth - pop.offsetWidth - 8))}px`;
      pop.style.top = `${r.bottom + 6}px`; pop.style.maxHeight = `${innerHeight - r.bottom - 16}px`;
    }
    button.onclick = () => (owner === button ? close() : open());

    // Returns the matching items as [heading, items] groups; pinned records stay on top.
    // "fixed" lists keep their order: search still works, nothing else does.
    function apply(list, fixed = false) {
      items = list; bar.classList.toggle('fixed', fixed);
      if (fixed) {
        if (owner === button) close();
        const found = list.filter((i) => name(get(i)).toLowerCase().includes(query));
        shown = found.length; queueMicrotask(() => { count.textContent = query ? `${shown} of ${list.length}` : String(list.length); });
        return { found, groups: [['', found]] };
      }
      queueMicrotask(() => { count.textContent = filtering() ? `${shown} of ${list.length}` : String(list.length); });
      const found = list.filter((i) => {
        const words = [name(get(i)), ...labels(i), text?.(i)].join(' ').toLowerCase();
        return words.includes(query) && all.every((f) => { const has = f.values(i), want = [...chosen[f.key]]; return !want.length || (f.every ? want.every((w) => has.includes(w)) : want.some((w) => has.includes(w))); });
      });
      shown = found.length;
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
    return { apply, reset, open, filtering, get arranged() { return arranged(); } };
  };
})();
