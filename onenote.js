import { Log } from './log.js';
import { Meta } from './meta.js';
import { Model } from './model.js';
// OneNote export and import (desktop app only; the PowerShell side is onenote.ps1).
export const OneNote = (() => {
  let host = null;
  const uid = Model.uid;
  const COLORS = ['#4f8cff', '#a071e8', '#3fb37f', '#e0699f', '#e5675f', '#d99a3d', '#2fb3bd'];
  async function call(mode, payload, message) {
    host.busy(message);
    Log.debug(`OneNote ${mode} requested`, 'onenote');
    try {
      const res = await window.onenote.run(mode, { ...payload, map: host.tree().onenote || {} });
      if (res.error) throw new Error(res.error);
      return res;
    } finally { host.busy(''); }
  }
  async function guard(job) {
    if (!window.onenote) return host.ask('OneNote export and import need the Windows desktop app with OneNote installed.', null);
    try { await job(); } catch (e) { Log.error('OneNote failed: ' + (e?.message || e), 'onenote'); host.ask('OneNote: ' + (e?.message || e), null); }
  }
  // scope: 'page' | 'section' | 'book' | 'all'
  // What lives outside a page's items: its labels and pin, and the colours and descriptions of
  // every label and category used on it.
  function extra(page, items) {
    const used = { label: [...(page.labels || [])], category: page.cat ? [page.cat] : [] };
    for (const s of items.filter((x) => x.t === 'obj')) {
      used.label.push(...Meta.split(s.tags));
      if (s.cat) used.category.push(s.cat);
      for (const c of items.find((x) => x.sheet)?.cols || []) {
        const value = s.row && s.f?.[c.name];
        if (value && c.type === 'category') used.category.push(value);
        if (value && c.type === 'labels') used.label.push(...Meta.split(value));
      }
    }
    const registry = {};
    for (const [kind, names] of Object.entries(used)) {
      registry[kind] = [...new Set(names)].map((name) => ({ name, color: Meta.entry(kind, name)?.color || '', note: Meta.entry(kind, name)?.note || '' }));
    }
    return { cat: page.cat || '', labels: page.labels || [], pin: page.pin ? 1 : 0, registry };
  }
  // Brings those back. What is already set here wins over what the page carried.
  function restore(page, data) {
    if (!data) return;
    const labels = [].concat(data.labels || []).filter(Boolean);
    if (labels.length) page.labels = Meta.split([...(page.labels || []), ...labels].join('\n'));
    if (data.pin) page.pin = 1;
    if (data.cat && !page.cat) page.cat = String(data.cat);
    for (const kind of ['label', 'category']) {
      for (const one of [].concat(data.registry?.[kind] || [])) {
        if (!one?.name) continue;
        const have = Meta.ensure(kind, one.name);
        if (!have) continue;
        if (one.color && !have.color) have.color = one.color;
        if (one.note && !have.note) have.note = one.note;
      }
    }
  }
  const exportNotes = (scope, toFile, ids) => guard(async () => {
    await host.flush();
    const tree = host.tree(), notebooks = [];
    for (const n of tree.notebooks) {
      if ((scope === 'book' && n !== host.book()) || (scope === 'books' && !ids.includes(n.id))) continue;
      const sections = [], used = new Set();
      const all = n.groups || [];
      // parents come before children, so OneNote can create them in order
      const depth = (g, seen = new Set()) => { const up = all.find((q) => q.id === g.group); return up && !seen.has(g.id) ? 1 + depth(up, seen.add(g.id)) : 0; };
      const need = (gid) => { for (let g = all.find((q) => q.id === gid); g && !used.has(g.id); g = all.find((q) => q.id === g.group)) used.add(g.id); };
      for (const x of n.sections) {
        if ((scope === 'section' || scope === 'page') && x.id !== tree.sel.sec) continue;
        if (scope === 'sections' && !ids.includes(x.id)) continue;
        const pages = [];
        for (const p of x.pages) {
          if ((scope === 'page' && p.id !== tree.sel.page) || (scope === 'pages' && !ids.includes(p.id))) continue;
          const data = await host.read(p.id), items = data?.items || [];
          pages.push({ id: p.id, title: p.title, created: p.created, items, template: data?.template, extra: extra(p, items) });
        }
        if (scope === 'pages' && !pages.length) continue;
        need(x.group);
        sections.push({ id: x.id, name: x.name, color: x.color, group: x.group || '', pages });
      }
      if (sections.length || scope === 'all' || scope === 'book' || scope === 'books') {
        const groups = all.filter((g) => scope === 'all' || scope === 'book' || scope === 'books' || used.has(g.id)).sort((a, b) => depth(a) - depth(b));
        notebooks.push({ id: n.id, name: n.name, groups: groups.map((g) => ({ id: g.id, name: g.name, group: g.group || '' })), sections });
      }
    }
    let publish;
    if (toFile) {
      const sec = host.book()?.sections.find((x) => x.id === tree.sel.sec);
      const target = scope === 'book' ? host.book() : scope === 'section' ? sec : sec?.pages.find((p) => p.id === tree.sel.page);
      if (!target) return;
      publish = { id: target.id, name: target.name || target.title, ext: scope === 'book' ? 'onepkg' : 'one' };
    }
    const res = await call('export', { notebooks, publish }, 'Exporting to OneNote…');
    if (res.cancelled) return;
    host.tree().onenote = res.map; host.save();
    Log.audit(`Exported ${res.count} page(s) to OneNote`, 'onenote');
    await host.ask(res.file ? `Saved ${res.file}` : `Exported ${res.count} page${res.count === 1 ? '' : 's'} to OneNote.`, null);
  });
  async function importFrom(from) {
    const res = await call('import', from, 'Importing from OneNote…');
    if (res.cancelled) return;
    const tree = host.tree(), map = (tree.onenote ||= {});
    const localId = (one) => Object.keys(map).find((k) => map[k].one === one);
    let added = 0, updated = 0, skipped = 0;
    for (const n of res.notebooks || []) {
      let book = tree.notebooks.find((b) => b.id === localId(n.one)) || tree.notebooks.find((b) => b.name === n.name);
      if (!book) tree.notebooks.push(book = { id: uid(), name: n.name, open: true, sections: [] });
      map[book.id] = { one: n.one };
      const local = new Map(); // OneNote group id -> ours
      for (const g of n.groups || []) {
        const up = local.get(g.group) || '';
        let group = (book.groups ||= []).find((q) => q.id === localId(g.one)) || book.groups.find((q) => q.name === g.name && (q.group || '') === up);
        if (!group) book.groups.push(group = { id: uid(), name: g.name });
        group.name = g.name; if (up || group.group !== undefined) group.group = up;
        local.set(g.one, group.id); map[group.id] = { one: g.one };
      }
      for (const x of n.sections || []) {
        const gid = local.get(x.group) || '';
        let sec = book.sections.find((s) => s.id === localId(x.one)) || book.sections.find((s) => s.name === x.name && (s.group || '') === gid);
        if (!sec) book.sections.push(sec = { id: uid(), name: x.name, color: COLORS[book.sections.length % COLORS.length], template: 'blank', pages: [] });
        map[sec.id] = { one: x.one };
        if (gid || sec.group !== undefined) sec.group = gid;
        // earlier imports flattened groups into names such as "Group - Section"
        const up = (n.groups || []).find((g) => g.one === x.group);
        if (up && sec.name === `${up.name} - ${x.name}`) sec.name = x.name;
        for (const p of x.pages || []) {
          if (p.unchanged) continue;
          let page = sec.pages.find((q) => q.id === localId(p.one) || q.id === p.ink);
          if (page) { updated++; if (map[page.id]?.dated) page.created = Date.parse(p.created) || page.created; } else { sec.pages.push(page = { id: p.ink && !tree.notebooks.some((b) => b.sections.some((s) => s.pages.some((q) => q.id === p.ink))) ? p.ink : uid(), created: Date.parse(p.created) || Date.now() }); added++; }
          page.title = p.title || 'Untitled page';
          restore(page, p.extra);
          skipped += p.skipped || 0;
          await host.write(page.id, (p.items || []).map((i) => ({ ...i, id: i.id || uid() })), p.template || sec.template);
          if (p.color) sec.color = p.color;
          map[page.id] = { one: p.one, modified: p.modified, v: 2, dated: true, had: p.had || [], links: {} };
        }
      }
    }
    host.save(); host.refresh();
    Log.audit(`Imported from OneNote: ${added} new, ${updated} updated`, 'onenote');
    if (skipped) Log.warn(`OneNote import skipped ${skipped} picture(s) or file(s)`, 'onenote');
    await host.ask(`Imported from OneNote: ${added} new, ${updated} updated.` + (skipped ? `\n${skipped} pictures or files stay on the OneNote page (Ink Notes shows ink and text only).` : ''), null);
  }
  const run = (from) => guard(async () => {
    if (!(await host.ask('Pages changed in OneNote replace the copies here. A backup is saved to Downloads first. Continue?', null))) return;
    await host.backup();
    await importFrom(from);
  });
  const importFile = () => run({ pick: true });
  // Notebook, then section, then page: each level can be taken whole.
  const importNotes = () => guard(async () => {
    const books = (await call('list', {}, 'Looking for OneNote notebooks…')).notebooks || [];
    const pages = (x) => host.choose([[x.name], ['Whole section', () => run({ only: x.one })], ['One page'], ...(x.pages || []).map((p) => [p.name || 'Untitled page', () => run({ only: p.one })])]);
    const sections = (b) => host.choose([[b.name], ['Whole notebook', () => run({ only: b.one })], ['Sections'], ...(b.sections || []).map((x) => [`${x.name} ›`, () => pages(x)])]);
    host.choose([['A .one or .onepkg file…', importFile], ['All notebooks', () => run({ only: '' })], ['Notebooks'], ...books.map((b) => [`${b.name} ›`, () => sections(b)])]);
  });
  return { init: (h) => { host = h; }, exportNotes, importNotes, importFile };
})();
