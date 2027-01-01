import { Store } from './store.js';
import { Sync } from './sync.js';
import { Log } from './log.js';
// Desktop only: after every local save, the same files as in Google Drive are written under app\data.
(() => {
  if (!window.mirror) return;
  const waiting = new Set();
  let timer = 0, chain = Promise.resolve(), all = true;
  const soon = () => { clearTimeout(timer); timer = setTimeout(flush, 1000); };
  const note = (key) => { if (key === 'base' || key === 'tree' || key.startsWith('page:')) { waiting.add(key); soon(); } };

  // ---- readable folders: Notebooks\\group\\section\\page.json and templates\\category\\name\\ ----
  const pages = new Map(); // page id -> data, so unchanged pages are not read again
  const read = async (id) => { if (!pages.has(id)) pages.set(id, (await Store.get('page:' + id)) || { template: 'blank', items: [] }); return pages.get(id); };
  const safe = (name) => String(name || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').trim().slice(0, 60).replace(/[. ]+$/, '').replace(/^(con|prn|aux|nul|com\d|lpt\d)$/i, '_$1') || 'Untitled';
  async function folders() {
    const tree = await Store.get('tree');
    if (!tree) return;
    const files = [], taken = new Set();
    const unique = (dir, name, id) => { let n = safe(name); if (taken.has([...dir, n].join('/').toLowerCase())) n += ` (${id.slice(-5)})`; taken.add([...dir, n].join('/').toLowerCase()); return n; };
    const add = (parts, value) => files.push([parts, JSON.stringify(value, null, 1)]);
    for (const nb of tree.notebooks) {
      const book = ['Notebooks', unique(['Notebooks'], nb.name, nb.id)];
      for (const sec of nb.sections) {
        const chain = [];
        for (let g = (nb.groups || []).find((x) => x.id === sec.group); g && chain.length < 20; g = nb.groups.find((x) => x.id === g.group)) chain.unshift(safe(g.name));
        const dir = [...book, ...chain];
        dir.push(unique(dir, sec.name, sec.id));
        for (const p of sec.pages) {
          const d = await read(p.id);
          add([...dir, `${unique(dir, p.title, p.id)}.json`], { ...p, paper: d.template, items: d.items });
        }
      }
    }
    for (const t of tree.templates || []) {
      const top = ['templates', safe((tree.tcats || []).find((c) => c.id === t.cat)?.name || 'Uncategorised')];
      const dir = [...top, unique(top, t.name, t.id)], d = await read(t.id), items = d.items.filter((s) => !s.ver);
      add([...dir, 'template.json'], { ...t, paper: d.template, items });
      add([...dir, 'objects.json'], items.filter((s) => s.t === 'obj'));
      for (const { ver } of d.items.filter((s) => s.ver)) add([...dir, 'versions', `v${ver.n}.json`], ver);
    }
    await window.mirror.tree(files);
  }
  async function copy(key) {
    if (key === 'tree') return;
    pages.delete(key.slice(5));
    if (key === 'base') return window.mirror.write(null, (await Store.get('cursor')) || 1, (await Store.get('base')) || {});
    const id = key.slice(5), data = await Store.get(key);
    if (!data) return window.mirror.remove(id);
    const p = {};
    data.items.forEach((s, i) => { const item = { ...s, id: s.id || `${id}-${i}` }; p[item.id] = Sync.pack(item); });
    if (data.template) p.template = data.template;
    return window.mirror.write(id, (await Store.get('rev:' + id)) || 1, { p });
  }
  function flush() {
    chain = chain.then(async () => {
      if (all) { // at start, and after a restore: everything, and files of vanished pages go
        all = false; pages.clear();
        const keys = (await Store.keys()).filter((k) => k.startsWith('page:'));
        await window.mirror.keep(keys.map((k) => k.slice(5)));
        waiting.add('base'); keys.forEach((k) => waiting.add(k));
      }
      const changed = waiting.size;
      for (const key of [...waiting]) {
        waiting.delete(key);
        try { await copy(key); } catch (e) { Log.warn(`Could not write the data folder copy of ${key}: ${e.message}`, 'storage'); }
      }
      if (changed) try { await folders(); } catch (e) { Log.warn(`Could not write the data folders: ${e.message}`, 'storage'); }
    }).catch((e) => { all = true; Log.warn(`Could not write the data folder copy: ${e.message}`, 'storage'); }); // tried again in full at the next save
  }

  const { set, del, replaceAll } = Store;
  Store.set = async (key, value) => { await set(key, value); note(key); };
  Store.del = async (keys) => { await del(keys); keys.forEach(note); };
  Store.replaceAll = async (entries) => { await replaceAll(entries); all = true; soon(); };
  addEventListener('load', soon);
})();
