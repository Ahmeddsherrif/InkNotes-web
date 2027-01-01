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

  // Views that remember names (filters) follow a rename or a delete.
  const followers = new Set();
  const onReplace = (fn) => followers.add(fn);
  // One record on a page (object, sheet row, row, column or zone) with a name swapped. The same record if unaffected.
  function retag(r, kind, from, swap) {
    const hit = (v) => split(v).some((n) => key(n) === key(from));
    const field = kind === 'label' ? 'tags' : 'cat';
    const change = (o) => (o && (kind === 'label' ? hit(o[field]) : o[field] && key(o[field]) === key(from))
      ? { ...o, [field]: kind === 'label' ? join(swap(split(o[field]))) : swap([o[field]])[0] || '' } : o);
    if (r.t !== 'obj') return r;
    const out = change(r), want = change(r.want);
    return want === r.want ? out : { ...out, want };
  }
  // Renames or (with an empty `to`) removes a name everywhere. An existing `to` merges the two.
  async function replace(kind, from, to) {
    const source = entry(kind, from), target = to && key(to) !== key(from) ? entry(kind, to) : null, final = target ? target.name : to;
    const swap = (list) => unique(list.flatMap((n) => (key(n) === key(from) ? (final ? [final] : []) : [n])));
    if (kind === 'label') for (const x of containers()) { if (x.labels?.some((n) => key(n) === key(from))) x.labels = swap(x.labels); }
    else for (const x of containers()) if (x.cat && key(x.cat) === key(from)) x.cat = final || '';
    await host.retag((r) => retag(r, kind, from, swap));
    for (const fn of followers) fn(kind, key(from), key(final || ''));
    if (source) {
      if (target || !to) {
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
  // The one way to choose categories and labels, everywhere. It only selects: names are made in their tabs.
  // multi: any number of names; otherwise one or none. leave() runs before the tab opens.
  function selector({ kind = 'label', selected = [], multi = kind === 'label', onChange, leave }) {
    let chosen = unique(selected), more = [];
    const one = WORD[kind][0], many = WORD[kind][1];
    const search = el('input', { type: 'search', placeholder: `Find a ${one}`, ariaLabel: `Find a ${one}`, maxLength: 60 });
    const list = el('div', { className: 'ms-list', role: 'group', ariaLabel: many }), count = el('small');
    const has = (n) => chosen.some((c) => key(c) === key(n));
    function choose(name) {
      chosen = !name ? [] : has(name) ? chosen.filter((c) => key(c) !== key(name)) : multi ? [...chosen, name] : [name];
      draw();
      onChange([...chosen]);
    }
    function option(name) {
      const on = name ? has(name) : !chosen.length;
      const b = el('button', { type: 'button', className: `ms-option${on ? ' on' : ''}`, ariaPressed: String(on), onclick: () => choose(name) },
        name ? dot(kind, name) : null, el('span', { textContent: name || 'None', dir: 'auto' }));
      if (name) b.style.setProperty('--c', colour(kind, name));
      return b;
    }
    function draw() {
      const q = key(search.value), all = names(kind, [...more, ...chosen]);
      search.hidden = all.length < 8;
      count.textContent = chosen.length ? `${chosen.length} selected` : '';
      list.replaceChildren(...[!multi && !q && all.length ? option('') : null, ...all.filter((n) => key(n).includes(q)).map(option),
        !all.length ? el('p', { textContent: `No ${many.toLowerCase()} yet.` }) : null].filter(Boolean));
    }
    search.oninput = draw;
    search.onkeydown = (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      const q = key(search.value), match = names(kind, more).find((n) => key(n) === q);
      if (match) { search.value = ''; choose(match); }
    };
    const node = el('div', { className: `ms ${kind}` }, el('div', { className: 'ms-head' }, el('b', { textContent: multi ? many : one[0].toUpperCase() + one.slice(1) }), count,
      el('button', { type: 'button', className: 'ms-manage', textContent: `Edit in ${many} tab ›`, onclick: () => { leave?.(); manage(kind); } })), search, list);
    draw();
    host.objects().then((all) => { more = inObjects(kind, all); if (node.isConnected) draw(); });
    return node;
  }
  function pick({ kind = 'label', title, selected, multi = kind === 'label', onChange }) {
    const d = dialog(), done = () => d.close();
    d.append(el('header', {}, el('h3', { textContent: title || WORD[kind][1] })),
      selector({ kind, selected, multi, leave: done, onChange: (v) => { onChange(v); if (!multi) done(); } }),
      el('footer', {}, btn('Done', done, 'primary')));
    d.showModal();
  }
  // The names among `list` that exist, in their own spelling. Imports may only choose these.
  const known = (kind, list) => { const all = names(kind); return unique(list).map((n) => all.find((x) => key(x) === key(n))).filter(Boolean); };

  // Creating, renaming and deleting happen only in the Categories and Labels tabs.
  const manage = (kind = 'label') => host.openManager(kind);

  return { init: (h) => { host = h; }, split, join, names, ensure, entry, colour, chip, marks, marksOf, dot, pick, selector, known, onReplace, manage, rename, remove, replace, paint, describe, COLOURS };
})();
