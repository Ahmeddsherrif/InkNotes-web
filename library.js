import { Icons } from './icons.js';
import { Store } from './store.js';
import { Paper, TEMPLATES, paperString, parsePaper } from './templates.js';
import { Ink } from './ink.js';
import { Log } from './log.js';
import { Meta } from './meta.js';
import { Model } from './model.js';
import { View } from './view.js';
import { Bus } from './events.js';
// The Templates tab: a view over the page (like the sheet), with its commands in the top row. Built for a large and changing collection: categories, favourites, search, filters, bulk actions.
// Metadata is in tree.templates / tree.tcats; each template's paper and ink is stored (and synced) like a page, under its id.
export const Library = (() => {
  const view_ = document.getElementById('tplView');
  const leavePanel = () => View.setTab('draw');
  let wanted = null, ribbon = null;
  const uid = Model.uid;
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  const btn = (text, onclick, className = '', props = {}) => Icons.compact(el('button', { type: 'button', textContent: text, onclick, className, ...props }));
  const select = (options, value, onchange, props = {}) => { const s = el('select', props, ...options.map(([v, textContent]) => el('option', { value: v, textContent }))); s.value = value; s.onchange = () => onchange(s.value); return s; };
  const BLANK = { id: 'blank', name: 'Blank', builtIn: true };
  const STYLES = [['blank', 'Plain'], ['ruled', 'Lines'], ['grid', 'Grid'], ['dots', 'Dots']];
  const pref = (key, fallback) => localStorage.getItem('inknotes.tpl.' + key) || fallback;
  const setPref = (key, value) => localStorage.setItem('inknotes.tpl.' + key, value);
  let host = null, scope = 'all', picked = 'blank', query = '', style = 'any', marked = new Set(), selecting = false, parts = null, watcher = null, back = null, watching = null;
  const content = new Map(), thumbs = new Map();

  const all = () => (host.tree().templates ||= []);
  const cats = () => (host.tree().tcats ||= []);
  const byId = (id) => (id === 'blank' ? BLANK : all().find((t) => t.id === id));
  const catName = (id) => cats().find((c) => c.id === id)?.name || 'Uncategorised';
  const used = () => { try { return JSON.parse(pref('used', '{}')); } catch { return {}; } };
  const touch = (id) => setPref('used', JSON.stringify({ ...used(), [id]: Date.now() }));
  async function data(id) {
    if (id === 'blank') return { template: 'blank', items: [] };
    if (!content.has(id)) {
      const raw = (await Store.get('page:' + id)) || { template: 'blank', items: [] };
      content.set(id, { ...raw, items: raw.items.filter((s) => !s.ver) });
    }
    return content.get(id);
  }
  function forget(id) { content.delete(id); for (const key of [...thumbs.keys()]) if (key.startsWith(id + '|')) thumbs.delete(key); }
  // Versions ride inside the template's own data (as records no page view draws), so they sync with it.
  const versions = async (id) => ((await Store.get('page:' + id))?.items || []).filter((s) => s.ver).sort((a, b) => a.ver.n - b.ver.n);
  async function write(id, next) { const kept = await versions(id); forget(id); await host.write(id, { ...next, items: [...next.items.filter((s) => !s.ver), ...kept] }); forget(id); }
  // Records the template as it is now as a new version, unless nothing changed. The last 20 are kept.
  async function commit(id) {
    forget(id);
    const now = await data(id), old = await versions(id), last = old[old.length - 1]?.ver;
    if (last && JSON.stringify([last.paper, last.items]) === JSON.stringify([now.template, now.items])) return;
    old.push({ id: uid(), t: 'obj', ver: { n: (last?.n || 0) + 1, at: Date.now(), paper: now.template, items: now.items } });
    await host.write(id, { template: now.template, items: [...now.items, ...old.slice(-20)] });
    forget(id);
  }
  async function restore(t, ver) {
    if (!(await host.ask(`Restore version ${ver.n} of “${t.name}”? It becomes the newest version.`, null))) return;
    await write(t.id, { template: ver.paper, items: ver.items }); await commit(t.id);
    t.edited = Date.now(); save();
  }
  async function clearHistory(t) {
    if (!(await host.ask(`Clear the version history of “${t.name}”? The template stays as it is now.`, null))) return;
    forget(t.id); await host.write(t.id, await data(t.id)); forget(t.id); save();
  }
  async function edit(t) { await commit(t.id); leavePanel(); host.edit(t); }
  // An edit started outside this dialog returns to where it came from.
  const leaveTo = () => { const go = back; back = null; go?.(); return !!go; };
  // OK or Next in the editor.
  async function done(id, next) {
    const t = byId(id);
    if (t) { await commit(id); t.edited = Date.now(); host.save(); }
    const list = [...all()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (next && list.length) return edit(list[(list.findIndex((x) => x.id === id) + 1) % list.length]);
    if (leaveTo()) return;
    open(t ? id : 'blank');
  }
  // Puts the template back as it was when the editor opened.
  async function cancel(id) {
    const last = (await versions(id)).pop()?.ver;
    if (last) await write(id, { template: last.paper, items: last.items });
    if (leaveTo()) return;
    open(id);
  }
  // What a new page gets from a section's default.
  async function fresh(key) {
    const id = String(key).startsWith('t:') ? key.slice(2) : null;
    if (id && byId(id)) { const d = await data(id); return { template: d.template, items: d.items }; }
    return { template: TEMPLATES[key] || parsePaper(key) ? key : 'blank', items: [] };
  }

  // ---------- changes ----------
  const save = () => { host.save(); refresh(); };
  async function create(name, paper, items, cat) {
    const t = { id: uid(), name, cat: cat ?? (cats().some((c) => c.id === scope) ? scope : ''), fav: 0, created: Date.now(), edited: Date.now() };
    await write(t.id, { template: paper, items: Ink.remap(items, uid) });
    all().push(t); picked = t.id; save();
    Log.audit(`Created template “${name}”`, 'templates');
    return t;
  }
  async function destroy(ids) {
    const list = ids.filter((id) => id !== 'blank' && byId(id));
    if (!list.length || !(await host.ask(list.length === 1 ? `Delete the template “${byId(list[0]).name}”?` : `Delete ${list.length} templates?`, null))) return;
    host.tree().templates = all().filter((t) => !list.includes(t.id));
    for (const n of host.tree().notebooks) for (const x of n.sections) if (list.includes(String(x.template).slice(2))) x.template = 'blank';
    list.forEach(forget); marked.clear(); picked = 'blank';
    host.drop(list); save();
    Log.audit(`Deleted ${list.length} template(s)`, 'templates');
  }
  async function duplicate(t) {
    const d = await data(t.id);
    await create(t.builtIn ? 'My template' : `${t.name} copy`, d.template, d.items, t.builtIn ? undefined : t.cat);
  }
  async function newCategory() {
    const name = await host.ask('Category name', 'New category');
    return name ? Meta.ensure('category', name) : null;
  }
  async function savePage() {
    const p = host.page(), name = p && await host.ask('Template name', host.title());
    if (name) await create(name, p.template, JSON.parse(JSON.stringify(p.items)));
  }
  const setCategory = (t) => Meta.pick({ kind: 'category', title: `Category for ${t.name}`, selected: cats().some((c) => c.id === t.cat) ? [catName(t.cat)] : [],
    onChange: ([v]) => { const now = byId(t.id); if (now) { now.cat = v ? Meta.ensure('category', v).id : ''; save(); } } });
  function move(ids, cat) {
    for (const id of ids) { const t = byId(id); if (t && !t.builtIn) t.cat = cat; }
    save();
  }
  function exportFile(ids) {
    return Promise.all(ids.filter((id) => id !== 'blank').map(async (id) => ({ ...byId(id), category: byId(id).cat ? catName(byId(id).cat) : '', ...(await data(id)) }))).then((templates) => {
      if (!templates.length) return host.ask('There are no templates to export.', null);
      host.deliver(new Blob([JSON.stringify({ app: 'inknotes-templates', templates })], { type: 'application/json' }), `InkNotes-templates-${new Date().toISOString().slice(0, 10)}.json`);
    });
  }
  function importFile() {
    const input = el('input', { type: 'file', accept: '.json,application/json' });
    input.onchange = async () => {
      try {
        const file = JSON.parse(await input.files[0].text());
        if (file.app !== 'inknotes-templates' || !Array.isArray(file.templates)) throw new Error('This is not a template export.');
        for (const t of file.templates) {
          let cat = '';
          if (t.category) { let c = cats().find((x) => x.name === t.category); if (!c) cats().push(c = { id: uid(), name: String(t.category).slice(0, 60) }); cat = c.id; }
          await create(String(t.name || 'Template').slice(0, 80), String(t.template || 'blank'), Array.isArray(t.items) ? t.items : [], cat);
        }
      } catch (e) { Log.error('Template import failed: ' + e.message, 'templates'); host.ask('Import failed: ' + e.message, null); }
    };
    input.click();
  }

  // ---------- thumbnails: drawn only when scrolled into view, then cached ----------
  function draw(canvas, d) {
    const w = canvas.width / 2, right = Math.max(0, ...d.items.map((i) => Ink.bounds(i).x1));
    const scale = d.items.length ? w / Math.max(600, right + 40) : w / 340, g = canvas.getContext('2d');
    g.setTransform(2 * scale, 0, 0, 2 * scale, 0, 0);
    Ink.paint(g, { x0: 0, y0: 0, x1: w / scale, y1: canvas.height / 2 / scale }, d.items, d.template, {});
  }
  async function thumb(img, t) {
    const key = `${t.id}|${t.edited || 0}|${Paper.dark}`;
    if (!thumbs.has(key)) {
      const c = el('canvas', { width: 360, height: 260 });
      draw(c, await data(t.id));
      thumbs.set(key, c.toDataURL('image/png'));
    }
    img.src = thumbs.get(key);
  }

  // ---------- what is shown ----------
  function visible() {
    const q = query.toLowerCase(), recent = used(), sort = pref('sort', 'name');
    let list = all().filter((t) => (scope === 'all' || (scope === 'fav' ? t.fav : scope === 'recent' ? recent[t.id] : scope === 'none' ? !cats().some((c) => c.id === t.cat) : t.cat === scope))
      && (!q || `${t.name} ${catName(t.cat)}`.toLowerCase().includes(q)));
    const order = { name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }), edited: (a, b) => b.edited - a.edited, used: (a, b) => (recent[b.id] || 0) - (recent[a.id] || 0), created: (a, b) => b.created - a.created };
    list.sort(order[scope === 'recent' ? 'used' : sort]);
    if (scope === 'all' && !q) list.unshift(BLANK);
    return list;
  }
  async function filtered() {
    const list = visible();
    if (style === 'any') return list;
    const papers = await Promise.all(list.map((t) => data(t.id)));
    return list.filter((t, i) => (style === 'ink' ? papers[i].items.length : (parsePaper(papers[i].template)?.style || papers[i].template) === style));
  }

  function renderSide() {
    const recent = used(), list = all();
    const item = (key, label, count, extra) => {
      const b = el('button', { type: 'button', className: 'tm-cat' + (scope === key ? ' on' : ''), onclick: () => { scope = key; marked.clear(); refresh(); } }, cats().some((c) => c.id === key) ? Meta.dot('category', label) : null, el('span', { textContent: label }), el('small', { textContent: count }), extra);
      if (cats().some((c) => c.id === key) || key === 'none') {
        b.ondragover = (e) => { e.preventDefault(); b.classList.add('drop'); };
        b.ondragleave = () => b.classList.remove('drop');
        b.ondrop = (e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); move(marked.has(id) ? [...marked] : [id], key === 'none' ? '' : key); };
      }
      return b;
    };
    if (!['all', 'fav', 'recent', 'none'].includes(scope) && !cats().some((c) => c.id === scope)) scope = 'all';
    parts.side.replaceChildren(
      item('all', 'All templates', list.length + 1), item('fav', '★ Favourites', list.filter((t) => t.fav).length), item('recent', 'Recently used', list.filter((t) => recent[t.id]).length),
      el('h4', { textContent: 'Categories' }),
      ...[...cats()].sort((a, b) => a.name.localeCompare(b.name)).map((c) => item(c.id, c.name, list.filter((t) => t.cat === c.id).length)),
      item('none', 'Uncategorised', list.filter((t) => !cats().some((c) => c.id === t.cat)).length),
      btn('＋ New category', async () => { const c = await newCategory(); if (c) { scope = c.id; refresh(); } }, 'tm-add'),
      ...(cats().some((c) => c.id === scope) ? [el('div', { className: 'tm-manage' },
        btn('Rename', (e) => Meta.rename('category', catName(scope), e.currentTarget)),
        btn('Delete', () => Meta.remove('category', catName(scope)), 'danger'))] : []),
      btn('Manage categories', () => Meta.manage('category'), 'tm-add'));
  }
  let drawn = 0;
  async function renderList() {
    const run = ++drawn, list = await filtered();
    if (run !== drawn) return;
    const view = pref('view', 'grid'), scroll = parts.list.scrollTop, def = host.section()?.template;
    watcher?.disconnect();
    watcher = new IntersectionObserver((entries) => entries.forEach((e) => { if (e.isIntersecting) { watcher.unobserve(e.target); thumb(e.target, byId(e.target.dataset.id) || BLANK); } }), { root: parts.list, rootMargin: '300px' });
    const card = (t) => {
      const img = el('img', { alt: '' }); img.dataset.id = t.id; watcher.observe(img);
      const c = el('div', { className: `tm-card${picked === t.id ? ' on' : ''}${marked.has(t.id) ? ' marked' : ''}`, tabIndex: 0, draggable: !t.builtIn },
        img, el('div', { className: 'tm-label' }, el('b', { textContent: t.name }), el('small', { textContent: t.builtIn ? 'Built in' : catName(t.cat) })),
        def === 't:' + t.id || def === t.id ? el('em', { textContent: 'Default' }) : null,
        t.builtIn ? null : btn(t.fav ? '★' : '☆', (e) => { e.stopPropagation(); t.fav = t.fav ? 0 : 1; save(); }, 'tm-star' + (t.fav ? ' on' : ''), { title: 'Favourite' }));
      c.onclick = (e) => {
        if (!t.builtIn && (selecting || e.ctrlKey || e.metaKey)) { selecting = true; marked.has(t.id) ? marked.delete(t.id) : marked.add(t.id); }
        picked = t.id; for (const x of parts.list.querySelectorAll('.tm-card')) { x.classList.toggle('on', x === c); } c.classList.toggle('marked', marked.has(t.id)); renderBulk(); renderDetails();
      };
      c.ondblclick = () => { if (!selecting) use(t); };
      c.onkeydown = (e) => { if (e.key === 'Enter') use(t); };
      c.ondragstart = (e) => e.dataTransfer.setData('text/plain', t.id);
      return c;
    };
    parts.list.className = `tm-list ${view}`;
    // Everything, unsearched, is laid out by category.
    let shownCards;
    if (scope === 'all' && !query) {
      const of = (t) => (t.builtIn ? 'Built in' : catName(t.cat));
      const names = ['Built in', ...[...cats()].map((c) => c.name).sort((a, b) => a.localeCompare(b)), 'Uncategorised'];
      shownCards = [...new Set(names)].flatMap((name) => { const own = list.filter((t) => of(t) === name); return own.length ? [el('h6', { className: 'list-group tm-group', textContent: `${name} (${own.length})` }), ...own.map(card)] : []; });
    } else shownCards = list.map(card);
    parts.list.replaceChildren(...(list.length ? shownCards : [el('p', { className: 'tm-empty', textContent: query ? 'No template matches your search.' : 'Nothing here yet. Create a template or save a page as one.' })]));
    parts.list.scrollTop = scroll;
    parts.count.textContent = `${list.length} ${list.length === 1 ? 'template' : 'templates'}`;
  }
  function renderBulk() {
    parts.bulk.hidden = !selecting;
    if (!selecting) return;
    const ids = [...marked];
    parts.bulk.replaceChildren(el('b', { textContent: `${ids.length} selected` }),
      btn('All shown', () => { visible().forEach((t) => { if (!t.builtIn) marked.add(t.id); }); refresh(); }),
      select([['-', 'Move to…'], ['', 'Uncategorised'], ...cats().map((c) => [c.id, c.name])], '-', (v) => { if (v !== '-') move(ids, v); }),
      btn('★ Favourite', () => { const on = ids.some((id) => !byId(id)?.fav); ids.forEach((id) => { if (byId(id)) byId(id).fav = on ? 1 : 0; }); save(); }),
      btn('Export', () => exportFile(ids)), btn('Delete', () => destroy(ids), 'danger'),
      btn('Done', () => { selecting = false; marked.clear(); refresh(); }));
  }
  async function use(t) {
    const d = await data(t.id);
    if (!host.page()) return host.ask('Open a page first.', null);
    touch(t.id); leavePanel(); host.apply(d.template, d.items);
    Log.audit(`Applied template “${t.name}” to the page`, 'templates');
  }
  let shownDetails = 0;
  async function renderDetails() {
    const run = ++shownDetails, t = byId(picked) || BLANK, d = await data(t.id);
    if (run !== shownDetails) return;
    const sec = host.section(), page = host.page(), key = t.builtIn ? 'blank' : 't:' + t.id;
    const history = t.builtIn ? [] : (await versions(t.id)).reverse();
    if (run !== shownDetails) return;
    const canvas = el('canvas', { width: 560, height: 420, className: 'tm-preview' });
    draw(canvas, d);
    const changed = () => { t.edited = Date.now(); };
    const field = (label, control) => el('label', { className: 'tm-field' }, el('span', { textContent: label }), control);
    let meta = [], paper = [], manage = [];
    if (!t.builtIn) {
      const name = el('input', { value: t.name, maxLength: 80, className: 'tm-name' });
      name.onchange = () => { t.name = name.value.trim() || t.name; save(); };
      const has = cats().some((c) => c.id === t.cat);
      meta = [field('Category', btn('', () => Meta.pick({ kind: 'category', title: `Category for ${t.name}`, selected: has ? [catName(t.cat)] : [],
        onChange: ([v]) => { const now = byId(t.id); if (now) { now.cat = v ? Meta.ensure('category', v).id : ''; save(); } } }), 'meta-field'))];
      if (has) meta[0].querySelector('button').append(Meta.chip(catName(t.cat), 'category'));
      meta.unshift(field('Name', name));
      const p = parsePaper(d.template) || { style: STYLES.some(([v]) => v === d.template) ? d.template : 'blank', gap: 32, bg: '', line: '', margin: false };
      const set = async (changes) => { const next = { ...d, template: paperString({ ...p, ...changes }) }; changed(); await write(t.id, next); save(); };
      const gap = el('input', { type: 'range', min: 16, max: 64, step: 2, value: p.gap, onchange: () => set({ gap: +gap.value }) });
      const colour = (k, fallback) => el('span', { className: 'tm-colour' }, el('input', { type: 'color', value: p[k] || fallback, onchange: (e) => set({ [k]: e.target.value }) }), p[k] ? btn('Match theme', () => set({ [k]: '' })) : el('small', { textContent: 'Matches theme' }));
      paper = [el('details', {}, el('summary', { textContent: 'Paper' }),
        field('Style', select(STYLES, p.style, (v) => set({ style: v }))), field('Spacing', gap), field('Paper colour', colour('bg', '#fdf6e3')), field('Line colour', colour('line', '#8aa9c4')),
        field('Margin line', el('input', { type: 'checkbox', checked: p.margin, onchange: (e) => set({ margin: e.target.checked }) })))];
      paper[0].open = pref('paper', '') === '1';
      paper[0].ontoggle = () => setPref('paper', paper[0].open ? '1' : '0');
      manage = [el('h4', { textContent: 'Update' }), el('div', { className: 'tm-actions two' },
        btn('Replace with this page', async () => {
          if (!page || !(await host.ask(`Replace the contents of “${t.name}” with the current page?`, null))) return;
          changed(); await write(t.id, { template: page.template, items: JSON.parse(JSON.stringify(page.items)) }); save();
        }, '', { disabled: !page }),
        btn('Duplicate', () => duplicate(t)), btn('Export', () => exportFile([t.id])), btn('Delete', () => destroy([t.id]), 'danger'))];
      const things = d.items.filter(Model.isObject);
      if (things.length) manage.push(el('h4', { textContent: `Objects (${things.length})` }), el('div', { className: 'chips' }, ...things.map((o) => Meta.chip(o.name || 'Unnamed', 'plain'))));
      manage.push(el('h4', { textContent: 'Versions' }), ...(history.length ? history.map(({ ver }, i) => el('div', { className: 'tm-version' },
        el('span', { textContent: `v${ver.n}, ${new Date(ver.at).toLocaleString()}` }), i ? btn('Restore', () => restore(t, ver)) : el('small', { textContent: 'Latest' })))
        : [el('small', { textContent: 'A version is saved each time you edit.' })]),
        ...(history.length ? [btn('Clear history', () => clearHistory(t), 'danger')] : []));
    }
    parts.details.replaceChildren(...[canvas, t.builtIn ? el('h3', { textContent: t.name }) : btn('✎ Edit template', () => edit(t), 'primary'), ...meta,
      el('div', { className: 'tm-actions' },
        btn('Use on this page', () => use(t), 'primary', { disabled: !page }),
        btn('New page from this', () => { touch(t.id); leavePanel(); host.newPage(key); }, 'soft', { disabled: !sec }),
        sec ? btn(`Default for “${sec.name}”`, () => { sec.template = key; save(); }, 'soft') : null,
        sec ? btn('Change paper on all pages in section', async () => {
          if (await host.ask(`Change the paper of every page in “${sec.name}”? Your ink stays.`, null)) { leavePanel(); Log.audit(`Changed the paper of section “${sec.name}”`); await host.applySection(d.template); }
        }, 'soft') : null),
      ...paper, ...manage, t.builtIn ? el('div', { className: 'tm-actions' }, btn('Duplicate', () => duplicate(t))) : null].filter(Boolean));
  }
  function refresh() {
    watching?.();
    if (view_.hidden || !parts) return;
    renderSide(); renderBulk(); renderList(); renderDetails();
  }
  // The commands sit in the top row, like those of every other tab.
  function buildRibbon() {
    const search = el('input', { type: 'search', placeholder: 'Search templates', ariaLabel: 'Search templates', oninput: () => { query = search.value; renderList(); } });
    const seg = (label, ...kids) => { const s = el('div', { className: 'seg' }, ...kids); s.setAttribute('role', 'group'); s.setAttribute('aria-label', label); return s; };
    const button = (text, run, className = '', title = text) => el('button', { type: 'button', textContent: text, onclick: run, className, title });
    const label = () => (pref('view', 'grid') === 'grid' ? 'List view' : 'Grid view');
    const layout = button(label(), () => { setPref('view', pref('view', 'grid') === 'grid' ? 'list' : 'grid'); layout.textContent = label(); renderList(); });
    ribbon = { search };
    document.querySelector('.rrow[data-tab="templates"]').append(
      seg('Create', button('＋ New', () => create('New template', 'blank', []), 'primary'), button('Save page', savePage, '', 'Save this page as a template')),
      seg('Find', search),
      seg('View', select([['name', 'Name'], ['edited', 'Recently edited'], ['used', 'Recently used'], ['created', 'Newest']], pref('sort', 'name'), (v) => { setPref('sort', v); renderList(); }, { title: 'Sort by' }),
        layout, button('Select', () => { selecting = !selecting; marked.clear(); refresh(); })),
      seg('Files', button('Import', importFile), button('Export all', () => exportFile(all().map((t) => t.id)))));
  }
  function build() {
    parts = { side: el('nav', { className: 'tm-side' }), list: el('div'), details: el('aside'), bulk: el('div', { className: 'tm-bulk', hidden: true }), count: el('small') };
    const chips = el('div', { className: 'tm-chips' });
    const paint = () => chips.replaceChildren(...[['any', 'Any paper'], ...STYLES, ['ink', 'With content']].map(([v, label]) => btn(label, () => { style = v; paint(); renderList(); }, style === v ? 'on' : '')));
    paint();
    view_.replaceChildren(el('div', { className: 'tm-body' }, parts.side,
      el('section', { className: 'tm-main' }, el('div', { className: 'tm-tools' }, chips, parts.count), parts.bulk, parts.list),
      parts.details));
  }
  view_.addEventListener('keydown', (e) => {
    e.stopPropagation(); // typing here never triggers editor shortcuts
    if (e.key === '/' && !/INPUT|SELECT/.test(e.target.tagName)) { e.preventDefault(); ribbon.search.focus(); }
  });
  // Opens the tab, optionally at one template.
  function open(pick) { wanted = typeof pick === 'string' ? pick : null; View.setTab('templates'); }
  async function show() {
    await host.flush();
    if (View.tab !== 'templates') return;
    back = null; content.clear(); selecting = false; marked.clear();
    const def = String(host.section()?.template || '').slice(2);
    picked = byId(wanted) ? wanted : byId(def) ? def : 'blank'; wanted = null;
    if (!ribbon) buildRibbon();
    build(); view_.hidden = false; document.body.classList.add('tplview'); refresh();
  }
  function hide() {
    if (view_.hidden) return;
    view_.hidden = true; document.body.classList.remove('tplview'); watcher?.disconnect();
  }
  Bus.on('open', () => { if (!view_.hidden) renderDetails(); });
  // Templates made by the earlier version move into the new layout once.
  async function init(h) {
    host = h;
    const old = all().filter((t) => !t.created);
    for (const t of old) {
      const sec = host.tree().notebooks.flatMap((n) => n.sections).find((s) => s.id === t.section);
      let cat = '';
      if (sec) { let c = cats().find((x) => x.name === sec.name); if (!c) cats().push(c = { id: uid(), name: sec.name }); cat = c.id; }
      await host.write(t.id, { template: paperString(t), items: (t.items || []).map((i) => ({ ...i, id: i.id || uid() })) });
      Object.assign(t, { cat, fav: 0, created: Date.now(), edited: Date.now() });
      for (const k of ['style', 'gap', 'bg', 'line', 'margin', 'items', 'section']) delete t[k];
    }
    if (old.length) { host.save(); Log.info(`Moved ${old.length} template(s) to the new library`, 'templates'); }
  }
  // What the Tags tab needs to know about templates.
  const shelf = { list: () => [...all()], watch: (run) => { watching = run; } };
  return { shelf, init, open, show, hide, done, cancel, fresh, forget, refresh, importFile, exportAll: () => exportFile(all().map((t) => t.id)) };
})();

// Vector PDF: the same drawing code renders into SVG, then the browser prints it.
export const Pdf = (() => {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const n = (v) => Math.round(v * 100) / 100;
  // The part of the canvas API that the page painter uses.
  function svgContext(out) {
    let d = '', last = null;
    const push = (kind, attrs) => {
      const key = kind + attrs;
      if (last?.key === key) last.d += d; else { last = { key, d, attrs }; out.push(last); }
    };
    return {
      fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', globalAlpha: 1, font: '10px sans-serif', textBaseline: 'alphabetic',
      beginPath() { d = ''; }, moveTo(x, y) { d += `M${n(x)} ${n(y)}`; }, lineTo(x, y) { d += `L${n(x)} ${n(y)}`; },
      quadraticCurveTo(a, b, x, y) { d += `Q${n(a)} ${n(b)} ${n(x)} ${n(y)}`; },
      rect(x, y, w, h) { d += `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`; },
      arc(x, y, r) { d += `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0Z`; },
      stroke() {
        const attrs = `fill="none" stroke="${this.strokeStyle}" stroke-width="${n(this.lineWidth)}" stroke-linecap="${this.lineCap}" stroke-linejoin="${this.lineJoin}" stroke-opacity="${this.globalAlpha}"`;
        if (this.globalAlpha < 1) last = null;
        push('s', attrs);
      },
      fill() { last = null; push('f', `fill="${this.fillStyle}"`); last = null; },
      fillRect(x, y, w, h) { last = null; out.push({ raw: `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${this.fillStyle}"/>` }); },
      fillText(text, x, y) {
        last = null;
        const size = parseFloat(this.font.match(/([\d.]+)px/)[1]);
        out.push({ raw: `<text x="${n(x)}" y="${n(y + (this.textBaseline === 'top' ? size * 0.82 : 0))}" style="font:${esc(this.font)};white-space:pre" fill="${this.fillStyle}">${esc(text)}</text>` });
      }
    };
  }
  // Light paper prints best; each long page is split into A4 sheets.
  function build(pages) {
    const sheets = [], wasDark = Paper.dark;
    Paper.dark = false;
    try {
      for (const page of pages) {
        const boxes = page.items.filter((s) => s.t !== 'obj').map(Ink.bounds);
        const W = Math.max(1000, ...boxes.map((b) => b.x1 + 40)), H = W * 297 / 210;
        const count = Math.max(1, Math.ceil(Math.max(0, ...boxes.map((b) => b.y1 + 20)) / H));
        for (let i = 0; i < count; i++) {
          const rect = { x0: 0, y0: i * H, x1: W, y1: (i + 1) * H };
          if (i && !boxes.some((b) => b.y1 > rect.y0 && b.y0 < rect.y1)) continue;
          const out = [];
          Ink.paint(svgContext(out), rect, page.items, page.template, { title: page.title, date: page.date });
          sheets.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${n(rect.y0)} ${n(W)} ${n(H)}">${out.map((o) => o.raw || `<path d="${o.d}" ${o.attrs}/>`).join('')}</svg>`);
        }
      }
    } finally { Paper.dark = wasDark; }
    return sheets.join('');
  }
  async function save(pages, name) {
    const area = document.getElementById('printArea'), busy = document.getElementById('busy');
    busy.textContent = 'Creating PDF…'; busy.hidden = false;
    const title = document.title, done = () => { area.replaceChildren(); document.title = title; };
    try {
      area.innerHTML = build(pages);
      await document.fonts.ready;
      if (window.desktop?.savePdf) {
        const file = await window.desktop.savePdf(name);
        done(); busy.hidden = true;
        const d = document.getElementById('dlg'); d.querySelector('p').textContent = `Saved to Downloads: ${file}`; d.querySelector('input').hidden = true; d.showModal();
      } else { // web and iPad: choose "Save as PDF" in the print sheet
        busy.hidden = true; document.title = name;
        addEventListener('afterprint', done, { once: true });
        window.print();
      }
    } catch (e) { done(); throw e; } finally { busy.hidden = true; }
  }
  return { save, build };
})();
