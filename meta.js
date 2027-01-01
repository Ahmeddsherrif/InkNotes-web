import { Icons } from './icons.js';
import { InlineRename } from './rename.js';
// The one place for labels and categories: their names, colours, chips, picker and manager.
// An item has at most one category and any number of labels. All of them are the person's own: none are built in.
// Labels: `labels` on notebooks, section groups, sections and pages; `tags` text on objects.
// Categories: `cat` (the name) on all of those; templates point at the id in tree.tcats.
export const Meta = (() => {
  let host = null;
  const COLOURS = ['#4f8cff', '#a071e8', '#3fb37f', '#e0699f', '#e5675f', '#d99a3d', '#2fb3bd', '#8e95a7', '#6c6fe0', '#7ea83a', '#d4743c', '#b65fc4'];
  // Any other stored colour shows as the closest one in the palette.
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const snap = (hex) => {
    if (COLOURS.includes(hex)) return hex;
    const from = rgb(hex), far = (c) => rgb(c).reduce((n, v, i) => n + (v - from[i]) ** 2, 0);
    return [...COLOURS].sort((a, b) => far(a) - far(b))[0];
  };
  const WORD = { label: ['label', 'Labels'], category: ['category', 'Categories'] };
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  const btn = (textContent, onclick, className = '', props = {}) => Icons.compact(el('button', { type: 'button', textContent, onclick, className, ...props }));
  const key = (name) => String(name).trim().toLowerCase();
  const unique = (list) => [...new Map(list.map((n) => String(n).trim()).filter(Boolean).map((n) => [key(n), n])).values()];
  const split = (text) => unique(String(text || '').split(/[;,\n]/));
  const join = (list) => unique(list).join('; ');

  const registry = (kind) => (kind === 'label' ? (host.tree().labels ||= []) : (host.tree().tcats ||= []));
  const entry = (kind, name) => registry(kind).find((x) => key(x.name) === key(name));
  // Every notebook, group, section and page, the trashed ones included.
  function containers() {
    const out = [];
    const walk = (node) => { if (!node) return; out.push(node); for (const k of ['groups', 'sections', 'pages']) (node[k] || []).forEach(walk); };
    host.tree().notebooks.forEach(walk);
    (host.tree().bin || []).forEach((e) => walk(e.item));
    return out;
  }
  const used = (kind) => containers().flatMap((x) => (kind === 'label' ? x.labels || [] : x.cat ? [x.cat] : []));
  const inObjects = (kind, list) => list.flatMap((r) => (kind === 'label' ? split(r.obj.tags) : [r.obj.cat || '']));
  // Registered names first, so their spelling wins.
  const names = (kind, more = []) => unique([...more, ...used(kind), ...registry(kind).map((x) => x.name)]).sort((a, b) => a.localeCompare(b));

  function colour(kind, name) {
    const set = entry(kind, name)?.color;
    if (set) return snap(set);
    return COLOURS[[...key(name)].reduce((n, c) => (n * 31 + c.codePointAt(0)) % 9973, 7) % 8];
  }
  function chip(name, kind = 'label', tag = 'i') {
    const c = el(tag, { className: `chip ${kind}`, textContent: name, title: WORD[kind] ? `${WORD[kind][0]}: ${name}` : name });
    c.style.setProperty('--c', colour(kind, name));
    return c;
  }
  const dot = (kind, name) => { const d = el('i', { className: `meta-dot ${kind}` }); d.style.setProperty('--c', colour(kind, name)); return d; };
  // How any item shows what it carries: the category first, then a few labels and a count of the rest, on one line.
  function marks(cat, labels = [], max = 2) {
    if (!cat && !labels.length) return null;
    const rest = labels.slice(max);
    return el('div', { className: 'chips' }, cat ? chip(cat, 'category') : null, ...labels.slice(0, max).map((n) => chip(n)),
      rest.length ? el('i', { className: 'chip more', textContent: `+${rest.length}`, title: rest.join(', ') }) : null);
  }

  // The marks of a notebook, group, section or page (`labels`) or of an object (`tags`).
  const marksOf = (o) => marks(o.cat, o.t === 'obj' ? split(o.tags) : o.labels || []);

  // Registers a name (once) and returns its entry.
  function ensure(kind, name) {
    const clean = String(name).replace(/[;,\n]/g, ' ').trim().slice(0, 60);
    if (!clean) return null;
    let found = entry(kind, clean);
    if (!found) { registry(kind).push(found = { id: host.uid(), name: clean }); host.changed(); }
    return found;
  }
  function paint(kind, name, color) { const e = ensure(kind, name); if (e) { e.color = snap(color); host.changed(true); } }

  function describe(kind, name, note) { const e = ensure(kind, name); if (e) { e.note = note; host.changed(); } }

  // Renames or (with an empty `to`) removes a name everywhere. An existing `to` merges the two.
  async function replace(kind, from, to) {
    const source = entry(kind, from), target = to && key(to) !== key(from) ? entry(kind, to) : null, final = target ? target.name : to;
    const swap = (list) => unique(list.flatMap((n) => (key(n) === key(from) ? (final ? [final] : []) : [n])));
    if (kind === 'label') for (const x of containers()) { if (x.labels?.some((n) => key(n) === key(from))) x.labels = swap(x.labels); }
    else for (const x of containers()) if (x.cat && key(x.cat) === key(from)) x.cat = final || '';
    for (const r of await host.objects()) {
      const old = kind === 'label' ? split(r.obj.tags) : [r.obj.cat || ''];
      if (!old.some((n) => key(n) === key(from))) continue;
      await host.saveObject(r.pageId, kind === 'label' ? { ...r.obj, tags: join(swap(old)) } : { ...r.obj, cat: final });
    }
    if (source) {
      if (target || !to) {
        if (kind === 'category') for (const t of host.tree().templates || []) if (t.cat === source.id) t.cat = target ? target.id : '';
        const list = registry(kind); list.splice(list.indexOf(source), 1); host.drop([source.id]);
      } else source.name = to;
    } else if (to && !target) ensure(kind, to);
    host.changed(true);
  }
  async function rename(kind, name, anchor) {
    const to = (await InlineRename(anchor, name))?.replace(/[;,]/g, ' ').trim();
    if (!to || to === name) return;
    if (key(to) !== key(name) && entry(kind, to) && !(await host.ask(`“${to}” already exists. Merge “${name}” into it?`, null))) return;
    await replace(kind, name, to);
  }
  async function remove(kind, name) {
    if (!(await host.ask(`Delete the ${WORD[kind][0]} “${name}” everywhere? Your notes, objects and templates stay.`, null))) return false;
    await replace(kind, name, '');
    return true;
  }

  function dialog() {
    const d = el('dialog', { className: 'meta' });
    d.addEventListener('close', (e) => { if (e.target === d) d.remove(); });
    document.body.append(d);
    return d;
  }
  // The picker used everywhere. multi: any number of names; otherwise one or none.
  function pick({ kind = 'label', title, selected = [], multi = kind === 'label', onChange }) {
    const d = dialog(), list = el('div', { className: 'meta-list' });
    let chosen = unique(selected), more = [];
    const search = el('input', { type: 'search', placeholder: `Find or create a ${WORD[kind][0]}`, maxLength: 60 });
    const has = (n) => chosen.some((c) => key(c) === key(n));
    function choose(name) {
      chosen = multi ? (has(name) ? chosen.filter((c) => key(c) !== key(name)) : [...chosen, name]) : name ? [name] : [];
      onChange([...chosen]);
      if (multi) draw(); else d.close();
    }
    function create() {
      const made = ensure(kind, search.value);
      if (!made) return;
      search.value = '';
      if (!multi || !has(made.name)) choose(made.name); else draw();
    }
    function row(name) {
      const on = name ? has(name) : !chosen.length;
      return el('button', { type: 'button', className: 'meta-row' + (on ? ' on' : ''), onclick: () => choose(name) },
        name ? dot(kind, name) : el('i', { className: 'meta-dot' }), el('span', { textContent: name || 'None' }), el('b', { textContent: on ? '✓' : '' }));
    }
    function draw() {
      const q = key(search.value), all = names(kind, [...more, ...chosen]), found = all.filter((n) => key(n).includes(q));
      list.replaceChildren(...[!multi && !q ? row('') : null, ...found.map(row),
        q && !all.some((n) => key(n) === q) ? btn(`＋ Create “${search.value.trim()}”`, create, 'meta-row') : null,
        !all.length && !q ? el('p', { textContent: `No ${WORD[kind][1].toLowerCase()} yet. Type a name to create one.` }) : null].filter(Boolean));
    }
    search.oninput = draw;
    search.onkeydown = (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      const q = key(search.value), match = names(kind, more).find((n) => key(n) === q);
      if (match) { search.value = ''; choose(match); } else if (q) create();
    };
    d.append(el('header', {}, el('h3', { textContent: title || WORD[kind][1] })), search, list,
      el('footer', {}, btn('Manage…', () => { d.close(); manage(kind); }), btn('Done', () => d.close(), 'primary')));
    draw(); d.showModal();
    host.objects().then((all) => { more = inObjects(kind, all); if (d.isConnected) draw(); });
  }

  async function manage(kind = 'label') {
    const d = dialog(), list = el('div', { className: 'meta-list' }), tabs = el('nav');
    let objects = [], painting = '';
    const add = el('input', { maxLength: 60 });
    const plural = (n, word) => (n ? `${n} ${word}${n === 1 ? '' : 's'}` : '');
    function usage(name) {
      const has = (v) => v.some((n) => key(n) === key(name)), id = entry(kind, name)?.id;
      return [plural(used(kind).filter((n) => key(n) === key(name)).length, 'note item'),
        plural(objects.filter((r) => has(inObjects(kind, [r]))).length, 'object'),
        plural(kind === 'category' && id ? (host.tree().templates || []).filter((t) => t.cat === id).length : 0, 'template')].filter(Boolean).join(', ') || 'Not used';
    }
    function draw() {
      tabs.replaceChildren(...Object.keys(WORD).map((k) => btn(WORD[k][1], () => { kind = k; painting = ''; draw(); }, k === kind ? 'on' : '')));
      add.placeholder = `New ${WORD[kind][0]}`;
      const all = names(kind, inObjects(kind, objects));
      list.replaceChildren(...(all.length ? all.flatMap((name) => [
        el('div', { className: 'meta-row' },
          btn('', () => { painting = painting === name ? '' : name; draw(); }, `meta-dot ${kind}`, { title: 'Colour', ariaLabel: `Colour of ${name}` }),
          el('span', {}, el('span', { textContent: name }), el('small', { textContent: usage(name) })),
          btn('Rename', async (e) => { await rename(kind, name, e.target.closest('.meta-row').querySelector('span > span')); await load(); }),
          btn('Delete', async () => { await remove(kind, name); await load(); }, 'danger')),
        painting === name ? el('div', { className: 'meta-colours' }, ...COLOURS.map((c) => {
          const b = btn('', () => { paint(kind, name, c); painting = ''; draw(); }, c === colour(kind, name) ? 'on' : '', { title: c });
          b.style.background = c; return b;
        })) : null
      ].filter(Boolean)) : [el('p', { textContent: `No ${WORD[kind][1].toLowerCase()} yet.` })]));
      all.length && list.querySelectorAll('.meta-row > button.meta-dot').forEach((b, i) => { b.style.setProperty('--c', colour(kind, all[i])); });
    }
    async function load() { objects = await host.objects(); if (d.isConnected) draw(); }
    const create = () => { if (ensure(kind, add.value)) { add.value = ''; draw(); } };
    add.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); create(); } };
    d.append(el('header', {}, el('h3', { textContent: 'Labels and categories' })), tabs, el('div', { className: 'meta-add' }, add, btn('Add', create, 'primary')), list,
      el('footer', {}, btn('Done', () => d.close(), 'primary')));
    draw(); d.showModal();
    await load();
  }

  return { init: (h) => { host = h; }, split, join, names, ensure, entry, colour, chip, marks, marksOf, dot, pick, manage, rename, remove, replace, paint, describe, COLOURS };
})();
