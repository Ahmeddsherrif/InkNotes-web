// The trash as a notebook → section → page tree, with read-only page viewing and bulk restore and delete.
// The data stays in tree.bin; host.lift() turns something held inside a trashed item into its own entry.
const Trash = (() => {
  let host, dlg, nodes = new Map(), roots = [], viewing = null, drawn = 0;
  const checked = new Set(), shut = new Set();
  const $ = (sel) => dlg.querySelector(sel);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const RANK = { book: 0, group: 1, section: 2, page: 3 };
  const DAY = new Intl.DateTimeFormat(); // one formatter for every row: making one per row is slow on iPad

  function node(kind, obj, parent, extra = {}) {
    const n = { id: obj.id, kind, obj, parent, kids: [], ...extra };
    nodes.set(n.id, n); (parent ? parent.kids : roots).push(n);
    return n;
  }
  const addPages = (sec, pages = []) => pages.forEach((p) => node('page', p, sec));
  const addSections = (parent, list = []) => list.forEach((s) => addPages(node('section', s, parent), s.pages));

  function build() {
    nodes = new Map(); roots = [];
    const bin = host.bin(), live = host.live();
    // A notebook or section that still exists is shown only to hold what was trashed out of it.
    const context = (kind, obj, parent) => nodes.get(obj.id) || node(kind, obj, parent, { context: true });
    const bookFor = (id) => context('book', live.find((b) => b.id === id) || { id: id || '?book', name: 'Unknown notebook' }, null);
    const sectionFor = (id) => {
      const nb = live.find((b) => b.sections.some((s) => s.id === id));
      return context('section', nb?.sections.find((s) => s.id === id) || { id: id || '?section', name: 'Unknown section' }, bookFor(nb?.id));
    };
    for (const e of [...bin].sort((a, b) => RANK[a.kind] - RANK[b.kind])) {
      const parent = e.kind === 'book' ? null : nodes.get(e.from) || (e.kind === 'page' ? sectionFor(e.from) : bookFor(e.from));
      const n = node(e.kind, e.item, parent, { entry: e });
      if (e.kind === 'section') addPages(n, e.item.pages);
      else if (e.kind !== 'page') addSections(n, e.item.sections);
    }
    for (const id of checked) if (!nodes.has(id)) checked.delete(id);
    if (viewing && !nodes.has(viewing)) viewing = null;
  }

  const under = (n) => n.kids.flatMap((k) => [k, ...under(k)]);
  function check(n, on, later) {
    for (const x of [n, ...under(n)]) checked[on ? 'add' : 'delete'](x.id);
    for (let p = n.parent; p; p = p.parent) checked[p.kids.every((k) => checked.has(k.id)) ? 'add' : 'delete'](p.id);
    if (!later) paint();
  }
  // What an action really works on: trashed entries, and held items whose container is not ticked.
  const targets = () => [...checked].map((id) => nodes.get(id)).filter((n) => !n.context && (n.entry || !checked.has(n.parent.id)));
  const name = (n) => n.obj.name || n.obj.title || 'Untitled';
  const count = (list) => {
    const all = new Set(list.flatMap((n) => [n, ...under(n)]).filter((n) => !n.context));
    return ['book', 'group', 'section', 'page'].map((k) => {
      const c = [...all].filter((n) => n.kind === k).length, word = { book: 'notebook', group: 'section group' }[k] || k;
      return c ? `${c} ${word}${c > 1 ? 's' : ''}` : '';
    }).filter(Boolean).join(', ');
  };

  async function act(verb, list = targets()) {
    if (!list.length) return;
    const ids = list.map((n) => n.id);
    const orphan = verb === 'restore' && list.some((n) => !n.entry && !n.context);
    const message = verb === 'purge' ? `Delete ${count(list)} forever? This cannot be undone.`
      : `Restore ${count(list)}?${orphan ? ' Items taken out of a notebook or section that stays in the trash go to “Misplaced”.' : ''}`;
    if (!(await host.ask(message, null))) return;
    build(); // a sync may have changed the trash while the question was open
    const now = ids.map((id) => nodes.get(id)).filter(Boolean).sort((a, b) => RANK[a.kind] - RANK[b.kind]);
    // deepest first, so that lifting a section does not carry off a page that was chosen on its own
    const entries = new Map([...now].reverse().map((n) => [n, n.entry || host.lift(n.kind, n.id, n.parent.id)]));
    checked.clear();
    await host[verb](now.map((n) => entries.get(n)).filter(Boolean));
    refresh();
  }

  function row(n, depth) {
    const box = el('input', { type: 'checkbox', checked: checked.has(n.id), ariaLabel: `Select ${name(n)}` });
    box.indeterminate = !box.checked && under(n).some((k) => checked.has(k.id));
    box.onchange = () => check(n, box.checked);
    const twist = el('button', { type: 'button', className: 'tr-twist', textContent: n.kids.length ? (shut.has(n.id) ? '▸' : '▾') : '', ariaLabel: 'Expand or collapse' });
    const toggle = () => { shut[shut.has(n.id) ? 'delete' : 'add'](n.id); paint(); };
    twist.onclick = toggle;
    const label = el('button', { type: 'button', className: 'tr-name' });
    label.innerHTML = Icons.svg({ book: 'book', group: 'folder', section: 'section', page: 'page' }[n.kind]);
    label.append(el('span', { textContent: name(n) }), el('small', { textContent: n.context ? 'Not in trash' : n.entry ? DAY.format(new Date(n.entry.at) || 0) : '' }));
    label.onclick = () => {
      if (n.kind !== 'page') return toggle();
      viewing = n.id; // only the highlight changes: the tree is not rebuilt
      dlg.querySelector('.tr-row.sel')?.classList.remove('sel'); r.classList.add('sel'); dlg.classList.add('viewing');
      view();
    };
    const r = el('div', { className: `tr-row${n.context ? ' context' : ''}${viewing === n.id ? ' sel' : ''}` }, box, twist, label);
    r.style.paddingLeft = `${8 + depth * 18}px`;
    return r;
  }

  function paint() {
    const out = [], walk = (list, depth) => list.forEach((n) => { out.push(row(n, depth)); if (!shut.has(n.id)) walk(n.kids, depth + 1); });
    walk(roots, 0);
    const scroll = $('.tr-tree').scrollTop;
    $('.tr-tree').replaceChildren(...(out.length ? out : [el('p', { textContent: 'The trash is empty.' })]));
    $('.tr-tree').scrollTop = scroll;
    const picked = targets();
    $('.tr-count').textContent = picked.length ? `${count(picked)} selected` : 'Nothing selected';
    $('.tr-restore').disabled = $('.tr-delete').disabled = !picked.length;
    $('.tr-all').checked = !!roots.length && roots.every((n) => checked.has(n.id));
    $('.tr-all').disabled = $('.tr-empty').disabled = !roots.length;
    dlg.classList.toggle('viewing', !!viewing);
    if (!viewing) { drawn++; $('.tr-page').replaceChildren(el('p', { textContent: 'Choose a page to read it. Pages in the trash cannot be edited.' })); }
  }

  async function view() {
    const n = nodes.get(viewing), turn = ++drawn;
    if (!n) return;
    const data = await Store.get('page:' + n.id);
    if (turn !== drawn) return;
    const items = data?.items || [];
    let x = 800, y = 600;
    for (const s of items) { if (s.t === 'obj') continue; const b = Ink.bounds(s); x = Math.max(x, b.x1 + 60); y = Math.max(y, b.y1 + 60); }
    const k = Math.min(window.devicePixelRatio || 1, 2048 / Math.max(x, y)), c = el('canvas', { width: x * k, height: y * k });
    c.style.width = `${x}px`;
    const g = c.getContext('2d'); g.scale(k, k);
    Ink.paint(g, { x0: 0, y0: 0, x1: x, y1: y }, items, data?.template || 'blank', { title: n.obj.title, date: host.date(n.obj.created) });
    $('.tr-page').replaceChildren(...(data ? [c] : [el('p', { textContent: 'This page has no content stored on this device.' })]));
    $('.tr-page').scrollTo(0, 0);
  }

  function open(h) {
    host = h;
    if (!dlg) {
      dlg = el('dialog', { id: 'trashView' });
      dlg.innerHTML = `<header><h2>Trash</h2><button type="button" class="tr-back">Back to list</button><button type="button" class="tr-empty">Empty trash</button><button type="button" class="tr-close">Close</button></header>
        <div class="tr-bar"><label><input type="checkbox" class="tr-all">Select all</label><span class="tr-count"></span><button type="button" class="tr-restore">Restore</button><button type="button" class="tr-delete">Delete forever</button></div>
        <div class="tr-tree"></div><div class="tr-page"></div>`;
      document.body.append(dlg);
      dlg.addEventListener('keydown', (e) => e.stopPropagation()); // editor shortcuts stay out
      $('.tr-close').onclick = () => dlg.close();
      $('.tr-back').onclick = () => { viewing = null; paint(); };
      $('.tr-all').onchange = (e) => { roots.forEach((n) => check(n, e.target.checked, true)); paint(); };
      $('.tr-restore').onclick = () => act('restore');
      $('.tr-delete').onclick = () => act('purge');
      $('.tr-empty').onclick = () => act('purge', [...nodes.values()].filter((n) => n.entry));
    }
    checked.clear(); shut.clear(); viewing = null;
    $('.tr-tree').replaceChildren(); dlg.classList.remove('viewing'); dlg.showModal();
    requestAnimationFrame(() => setTimeout(() => { if (dlg.open) { build(); paint(); } })); // the window appears first, then fills
  }
  function refresh() { if (dlg?.open) { build(); paint(); } }
  return { open, refresh };
})();
