import { Store } from './store.js';
import { Log } from './log.js';
import { Health } from './health.js';
import { Ink } from './ink.js';
// Apps Script sync: passcode + e-mailed code, a field-by-field queue that survives offline, newest edit wins.
export const Sync = (() => {
  const $ = (id) => document.getElementById(id);
  const BATCH = 200 * 1024; // characters per request: a weak connection still makes progress
  const FIELDS = ['kind', 'name', 'parent', 'order', 'color', 'template', 'created', 'fav', 'edited', 'labels', 'pin', 'group', 'trash', 'note'];
  // Equal as JSON would see it, without building two strings for every stroke on the page.
  function same(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    if (Array.isArray(a)) {
      if (!Array.isArray(b) || a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (!same(a[i], b[i])) return false;
      return true;
    }
    for (const k in a) if (a[k] !== undefined && !same(a[k], b[k])) return false;
    for (const k in b) if (b[k] !== undefined && a[k] === undefined) return false;
    return true;
  }
  const get = async (k, fallback) => (await Store.get(k)) ?? fallback;
  let host = null, conn = null, changed = () => {};
  const hooks = {};   // account.js fills: changed, lock, live
  const traffic = { up: 0, down: 0 }; // running byte count, to size each log line

  // ---------- connection: encrypted by the OS on desktop, browser storage on the web ----------
  const secure = window.secure || {
    // Kept twice, in browser storage and beside the notes, so losing one does not remove the web app link.
    load: async () => {
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem('inknotes.connection')); } catch { /* unreadable */ }
      try {
        if (saved) await Store.set('connection', saved);
        else if ((saved = await Store.get('connection'))) localStorage.setItem('inknotes.connection', JSON.stringify(saved));
      } catch { /* the other copy still works */ }
      return saved || {};
    },
    save: async (d) => {
      try { localStorage.setItem('inknotes.connection', JSON.stringify(d)); } finally { await Store.set('connection', d); }
    }
  };
  const connection = async () => (conn ||= await secure.load());
  const saveConnection = async (changes) => { conn = { ...(await connection()), ...changes }; await secure.save(conn); };
  let id = localStorage.getItem('inknotes.deviceId');
  if (!id) localStorage.setItem('inknotes.deviceId', id = Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
  const deviceName = () => (localStorage.getItem('inknotes.deviceName') || '').trim() || kindName();
  // The automatic name: the computer's own name in the desktop app, otherwise the kind of device and what it runs in.
  // Browsers do not reveal the name the user gave the device.
  const kindName = () => {
    const host = window.desktop?.computerName;
    if (host) return host.slice(0, 24);
    const ua = navigator.userAgent, ios = /iPhone|iPod/.test(ua) ? 'iPhone' : /iPad/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPad' : '';
    const device = ios || (/Android/.test(ua) ? (/Mobile/.test(ua) ? 'Android phone' : 'Android tablet')
      : /Windows/.test(ua) ? 'Windows PC' : /Mac/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux PC' : 'Computer');
    const app = navigator.standalone || matchMedia('(display-mode: standalone)').matches ? (ios ? 'Home Screen' : 'App')
      : /Edg|EdgiOS/.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '';
    return app ? `${device} (${app})` : device;
  };

  // ---------- compact wire format: points as small differences, about a third of the size ----------
  function pack(item) {
    if (!item?.p) return item;
    const { p, ...rest } = item, d = [];
    let x = 0, y = 0, f = 0;
    for (let i = 0; i < p.length; i += 3) {
      const nx = Math.round(p[i] * 10), ny = Math.round(p[i + 1] * 10), nf = Math.round(p[i + 2] * 100);
      d.push(nx - x, ny - y, nf - f); x = nx; y = ny; f = nf;
    }
    return { ...rest, d };
  }
  function unpack(item) {
    if (!item?.d) return item; // also reads ink saved by earlier versions
    const { d, ...rest } = item, p = [];
    let x = 0, y = 0, f = 0;
    for (let i = 0; i < d.length; i += 3) { x += d[i]; y += d[i + 1]; f += d[i + 2]; p.push(x / 10, y / 10, f / 100); }
    return { ...rest, p };
  }

  // ---------- activity record, kept on this device ----------
  let paused = localStorage.getItem('inknotes.syncPaused') === '1';
  let logChain = Promise.resolve();
  const bytes = (text) => new TextEncoder().encode(text).length;
  function record(entry, up = 0, down = 0, saved = 0) {
    logChain = logChain.then(async () => {
      const day = new Date().toDateString(), info = await get('synclog', { day, up: 0, down: 0, saved: 0, rows: [] });
      if (info.day !== day) Object.assign(info, { day, up: 0, down: 0, saved: 0 });
      info.up += up; info.down += down; info.saved += saved;
      if (entry) {
        const top = info.rows[0];
        if (entry.error && top?.text === entry.text) { top.at = Date.now(); top.count = (top.count || 1) + 1; }
        else info.rows.unshift({ at: Date.now(), up, down, ...entry });
        info.rows.length = Math.min(info.rows.length, 200);
      }
      await Store.set('synclog', info);
      changed();
    }).catch(console.warn);
  }

  // ---------- live transfers (this session), for the sync center ----------
  const jobs = [], speed = { up: 0, down: 0 };
  let net = null, seq = 0; // the request on the wire now
  function job(dir, key, props) {
    let j = jobs.find((x) => x.dir === dir && x.key === key && x.status !== 'done');
    if (!j) { j = { uid: ++seq, dir, key, size: 0, status: 'queued' }; jobs.unshift(j); if (jobs.length > 200) jobs.length = 200; }
    return Object.assign(j, props, { at: Date.now() });
  }
  const dropJobs = (test) => { for (let i = jobs.length - 1; i >= 0; i--) if (test(jobs[i])) jobs.splice(i, 1); };
  // Reads the answer piece by piece, so a download shows how far it is and how fast.
  async function read(res, live) {
    if (!res.body?.getReader) return res.text();
    const reader = res.body.getReader(), decoder = new TextDecoder();
    let text = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      text += decoder.decode(value, { stream: true });
      if (live) { live.got += value.length; changed(); }
    }
  }

  async function call(action, payload = {}, urgent = false) {
    const c = await connection(), began = Date.now();
    if (!c.url) throw new Error('Not connected.');
    let text;
    try {
      // No Content-Type header: a "simple" request, so Apps Script needs no CORS preflight.
      const body = JSON.stringify({ action, pass: c.pass, tok: c.tok || '', dev: deviceName(), src: id, ...payload });
      const live = /^(delta|pages?)$/.test(action) ? (net = { phase: 'send', out: bytes(body), got: 0, began }) : null;
      if (live) changed();
      const res = await fetch(c.url, { method: 'POST', body, keepalive: urgent && body.length < 60000, signal: AbortSignal.timeout?.(90000) });
      // An upload cannot be watched as it goes (Apps Script refuses the preflight), so its speed is measured up to the answer.
      if (live) { speed.up = live.out / Math.max(0.05, (Date.now() - began) / 1000); live.phase = 'receive'; live.since = Date.now(); changed(); }
      text = await read(res, live);
      if (live) { speed.down = bytes(text) / Math.max(0.05, (Date.now() - live.since) / 1000); net = null; }
      // Delta and page requests run on every check, so they are pings; sign-in actions are not.
      if (action !== 'presence') Log.debug(`POST ${action} ${res.status} · ${Date.now() - began} ms · sent ${size(bytes(body))}, received ${size(bytes(text))}`, 'api', /^(delta|pages?)$/.test(action) ? 'ping' : 'system');
      if (action !== 'presence') record(null, bytes(body), bytes(text));
      traffic.up += bytes(body); traffic.down += bytes(text);
    } catch (e) { net = null; Log.warn(`[API] ${action} did not reach Apps Script after ${Date.now() - began} ms: ${e.name}`, 'api'); throw new Error('Network error. Check your connection and the web app link.'); }
    let data;
    if (Date.now() - began > 10000) Log.warn(`[API] ${action} was slow: ${((Date.now() - began) / 1000).toFixed(1)} s. The connection or Apps Script is struggling.`, 'api');
    try { data = JSON.parse(text); } catch { Log.error(`[API] ${action} failed: Apps Script returned a web page`, 'api'); throw new Error('Apps Script returned a web page. Use the /exec link and set access to "Anyone".'); }
    if (data.mfa && c.tok) { Log.warn('[API] The sign-in expired: an e-mail code is needed again', 'auth'); await saveConnection({ tok: '' }); hooks.lock?.(); }
    if (data.error) { if (action !== 'presence') Log.error(`[API] ${action} was refused: ${data.error}`, 'api'); throw new Error(data.error); }
    return data;
  }

  // ---------- what changed on this device ----------
  // The notebook tree, trash included, as one flat record per notebook, group, section and page.
  function flatten(tree) {
    const out = {};
    const text = (o) => o.labels?.join('\n');
    const page = (p, parent, order, trash = p.trash) => { out[p.id] = { kind: 'page', name: p.title, parent, order, created: p.created, labels: text(p), cat: p.cat, pin: p.pin, trash }; };
    const section = (s, parent, order, trash = s.trash) => {
      out[s.id] = { kind: 'section', name: s.name, parent, order, color: s.color, template: s.template, group: s.group, labels: text(s), cat: s.cat, trash };
      s.pages.forEach((p, k) => page(p, s.id, k));
    };
    const group = (g, parent, order, trash = g.trash) => { out[g.id] = { kind: 'group', name: g.name, parent, order, group: g.group, labels: text(g), cat: g.cat, trash }; };
    const book = (n, order, trash = n.trash) => {
      out[n.id] = { kind: 'book', name: n.name, order, labels: text(n), cat: n.cat, trash };
      (n.groups || []).forEach((g, j) => group(g, n.id, j));
      n.sections.forEach((s, j) => section(s, n.id, j));
    };
    tree.notebooks.forEach((n, i) => book(n, i));
    for (const { kind, item, from, at, order } of tree.bin || []) {
      if (kind === 'book') book(item, order, at);
      else if (kind === 'section') section(item, from, order, at);
      else if (kind === 'page') page(item, from, order, at);
      else {
        group(item, from, order, at);
        item.groups.forEach((g, j) => group(g, from, j));
        item.sections.forEach((s, j) => section(s, from, j));
      }
    }
    // Templates and their categories are records too; a template's paper and ink travel like a page.
    for (const c of tree.tcats || []) out[c.id] = { kind: 'tcat', name: c.name, color: c.color, note: c.note };
    for (const l of tree.labels || []) out[l.id] = { kind: 'label', name: l.name, color: l.color, note: l.note };
    for (const t of tree.templates || []) if (t.created) out[t.id] = { kind: 'tpl', name: t.name, parent: t.cat || '', created: t.created, fav: t.fav || 0, edited: t.edited || t.created };
    // Light or dark paper. "at" is when it was chosen, so an old choice never beats a newer one.
    if (tree.lightPaper !== undefined) out['pref-paper'] = { kind: 'pref', name: tree.lightPaper ? 'light' : 'dark', at: tree.paperAt || 1 };
    // Settings groups (see app.js). One record each, so only the group that changed travels.
    for (const [group, p] of Object.entries(tree.prefs || {})) out['pref-' + group] = { kind: 'pref', name: p.v, at: p.at };
    return out;
  }
  function buildTemplates(records) {
    const of = (kind) => Object.entries(records).filter(([, r]) => r.kind === kind && !r.gone);
    return {
      tcats: of('tcat').map(([id, r]) => ({ id, name: r.name, color: r.color, ...(r.note && { note: r.note }) })),
      labels: of('label').map(([id, r]) => ({ id, name: r.name, color: r.color, ...(r.note && { note: r.note }) })),
      templates: of('tpl').map(([id, r]) => ({ id, name: r.name, cat: r.parent || '', created: r.created, fav: r.fav || 0, edited: r.edited || r.created }))
    };
  }
  // The reverse, keeping what is local only (which notebooks are open).
  function build(source, old) {
    const records = { ...source }, dead = (id) => source[id]?.gone;
    // A live item inside a deleted container moves to a "Misplaced" one. The id is the same on every device.
    for (const [kind, into] of [['section', 'book'], ['page', 'section']]) {
      for (const [id, r] of Object.entries(records)) {
        if (r.kind !== kind || r.gone || !dead(r.parent)) continue;
        const home = `lost-${r.parent}`.slice(0, 60);
        if (dead(home)) continue;
        let holder = records[home];
        if (!holder) {
          const book = Object.keys(records).find((k) => records[k].kind === 'book' && !dead(k));
          if (into === 'section' && !book) continue;
          holder = records[home] = into === 'book' ? { kind: 'book', name: 'Misplaced notebook', order: 999 }
            : { kind: 'section', name: 'Misplaced pages', parent: book, order: 999, color: '#d99a3d', template: 'blank' };
        }
        records[id] = { ...r, parent: home };
      }
    }
    const make = nodes(records, old);
    return make.of('book').map(make.book);
  }
  function nodes(records, old) {
    const of = (kind, parent) => Object.entries(records).filter(([, r]) => r.kind === kind && !r.gone && !(r.trash > 0) && r.parent === parent)
      .sort(([a, x], [b, y]) => x.order - y.order || a.localeCompare(b));
    // Walks up a group chain: is anything on it in the trash?
    const binned = (gid) => { for (let n = 0; gid && records[gid] && n < 50; n++) { if (records[gid].trash > 0) return true; gid = records[gid].group; } return false; };
    // Is this group chain inside the given trashed group, with nothing trashed separately in between?
    const under = (gid, root) => { for (let n = 0; gid && n < 50; n++) { if (gid === root) return true; if (!records[gid] || records[gid].trash > 0) return false; gid = records[gid].group; } return false; };
    const extra = (r, keys) => Object.fromEntries(keys.filter((k) => r[k] !== undefined).map((k) => [k, r[k]]));
    const marks = (r) => ({ ...(r.labels !== undefined && { labels: r.labels.split('\n').filter(Boolean) }), ...(r.cat && { cat: r.cat }) });
    const group = ([id, g]) => ({ id, name: g.name, ...extra(g, ['group', 'trash']), ...marks(g) });
    const page = ([id, p]) => ({ id, title: p.name, created: p.created, ...extra(p, ['pin', 'trash']), ...marks(p) });
    const section = ([id, s]) => ({ id, name: s.name, color: s.color, template: s.template, ...extra(s, ['group', 'trash']), ...marks(s), pages: of('page', id).map(page) });
    const book = ([id, n]) => ({
      id, name: n.name, open: old.notebooks.find((x) => x.id === id)?.open ?? true, ...extra(n, ['trash']), ...marks(n),
      groups: of('group', id).filter(([, g]) => !binned(g.group)).map(group),
      sections: of('section', id).filter(([, s]) => !binned(s.group)).map(section)
    });
    return { of, under, group, page, section, book };
  }
  // Everything marked as trashed, newest first. Deleted-parent rescue matches build().
  function buildBin(records, old) {
    const make = nodes(records, old);
    return Object.entries(records).filter(([, r]) => r.trash > 0 && !r.gone && ['book', 'group', 'section', 'page'].includes(r.kind))
      .map(([id, r]) => {
        const item = make[r.kind]([id, r]);
        delete item.trash;
        if (r.kind === 'group') {
          item.groups = make.of('group', r.parent).filter(([, g]) => make.under(g.group, id)).map(make.group);
          item.sections = make.of('section', r.parent).filter(([, s]) => make.under(s.group, id)).map(make.section);
        }
        return { kind: r.kind, from: r.parent, at: r.trash, order: r.order, item };
      }).sort((a, b) => b.at - a.at);
  }
  async function queuePage(id, fields, t) {
    if (!Object.keys(fields).length) return;
    const pending = await get('dirty:' + id, {});
    for (const [key, value] of Object.entries(fields)) pending[key] = [value, t];
    await Store.set('dirty:' + id, pending);
    Log.debug(`[Queue] ${Object.keys(fields).length} page change(s) waiting to upload`, 'sync', 'sync');
    soon();
  }
  async function trackPage(id, before, after) {
    const old = new Map((before?.items || []).map((s) => [s.id, s])), out = {};
    for (const s of after.items) { if (!same(old.get(s.id), s)) out[s.id] = s; old.delete(s.id); }
    for (const key of old.keys()) out[key] = null;
    if (before ? before.template !== after.template : after.template && after.template !== 'blank') out.template = after.template;
    await queuePage(id, out, Date.now());
  }
  async function trackTree(tree) {
    const base = await get('base', {}), pending = await get('dirty', {}), added = [];
    let changed = false;
    for (const [id, rec] of Object.entries(flatten(tree))) {
      if (base[id]?.gone) continue;
      // The untouched starter notebook never overrides what Drive already has.
      const t = rec.at || (!base[id] && /^(welcome|tpl)-/.test(id) ? 1 : Date.now());
      if (!base[id] && (rec.kind === 'page' || rec.kind === 'tpl')) added.push([id, t]);
      for (const f of FIELDS) {
        if (rec[f] === undefined || base[id]?.[f] === rec[f]) continue;
        (base[id] ||= {})[f] = rec[f];
        (pending[id] ||= {})[f] = [rec[f], t];
        changed = true;
      }
    }
    // A page this device has never synced sends all its ink.
    for (const [id, t] of added) {
      const data = await Store.get('page:' + id);
      if (!data) continue;
      data.items.forEach((s, i) => { s.id ||= `${id}-${i}`; });
      await Store.set('page:' + id, data);
      await queuePage(id, Object.fromEntries([...data.items.map((s) => [s.id, s]), ['template', data.template]]), t);
    }
    if (changed) { await Store.set('base', base); await Store.set('dirty', pending); soon(); }
  }
  async function remove(ids) {
    const base = await get('base', {}), pending = await get('dirty', {});
    for (const id of ids) {
      (base[id] ||= {}).gone = true;
      (pending[id] ||= {}).gone = [true, Date.now()];
    }
    await Store.set('base', base); await Store.set('dirty', pending);
    await Store.del(ids.flatMap((id) => ['dirty:' + id, 'rev:' + id]));
    soon();
  }

  // ---------- sending and receiving ----------
  function nextBatch(rows) {
    const out = [];
    let size = 0;
    for (const row of rows) {
      const cost = JSON.stringify(row).length;
      if (size && size + cost > BATCH) break;
      size += cost; out.push(row);
    }
    return { out, size, left: rows.length - out.length };
  }
  async function zip(text) {
    const bytes = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(binary);
  }
  async function exchange(action, extra, changes, size, urgent) {
    // Leaving the app: no time to compress.
    const json = JSON.stringify(changes);
    let packed = !urgent && json.length > 600 && window.CompressionStream ? await zip(json) : '';
    if (packed.length >= json.length) packed = '';
    const r = await call(action, { ...extra, now: Date.now(), ...(packed ? { z: packed } : { changes }) }, urgent);
    if (size) record(null, 0, 0, Math.max(0, size - (packed || json).length));
    return r;
  }

  // Notebooks, sections and the page list. Resolves true if more are queued.
  async function sendTree(urgent) {
    const rows = Object.entries(await get('dirty', {})).flatMap(([id, fields]) => Object.entries(fields).map(([path, entry]) => [id, path, entry]));
    const { out, size, left } = nextBatch(rows), changes = {};
    for (const [id, path, entry] of out) (changes[id] ||= {})[path] = entry;
    const from = { ...traffic };
    const known = await get('base', {});
    const label = (id, fields) => (id.startsWith('pref-') ? `Settings: ${id.slice(5)}` : known[id]?.name || fields?.name || 'Item');
    const sending = Object.entries(changes).map(([id, f]) => job('up', `tree:${id}`, { name: label(id, { name: f.name?.[0] }), what: 'Notebooks and settings', size: bytes(JSON.stringify(f)), status: 'active' }));
    const r = await exchange('delta', { since: await get('cursor', 0) }, changes, size, urgent);
    for (const j of sending) Object.assign(j, { status: 'done', speed: speed.up, at: Date.now() });
    for (const id of new Set(r.changes.map(([key]) => key))) {
      const mine = r.changes.filter(([key]) => key === id), fields = Object.fromEntries(mine.map(([, path, value]) => [path, value]));
      job('down', `tree:${id}`, { name: label(id, fields), what: 'Notebooks and settings', size: bytes(JSON.stringify(mine)), status: 'done', speed: speed.down });
    }
    if (out.length || r.changes.length) busy = true;
    if (out.length || r.changes.length) Log.info(`[Run] Notebook list synced: ${out.length} sent, ${r.changes.length} received`, 'sync', 'sync');
    // History is split into settings and notebooks; both still share this one compressed request.
    const sent = traffic.up - from.up, got = traffic.down - from.down, isPref = ([key]) => key.startsWith('pref-');
    const parts = [['settings', 'Settings', out.filter(isPref), r.changes.filter(isPref)],
      ['list', 'Notebook list', out.filter((x) => !isPref(x)), r.changes.filter((x) => !isPref(x))]].filter(([, , a, b]) => a.length || b.length);
    parts.forEach(([cat, title, a, b], i) => {
      const what = cat === 'settings' ? ` (${[...new Set([...a, ...b].map(([key]) => key.slice(5)))].join(', ')})` : '';
      record({ cat, text: `${title}${what}: ${a.length} sent, ${b.length} received`, sentUp: i ? 0 : sent, got: i ? 0 : got });
    });
    await host.serial(async () => {
      const base = await get('base', {}), pending = await get('dirty', {}), deleted = [];
      for (const [id, path, entry] of out) {
        if (same(pending[id]?.[path], entry)) delete pending[id][path];
        if (pending[id] && !Object.keys(pending[id]).length) delete pending[id];
      }
      let news = false;
      for (const [id, path, value] of r.changes) {
        if (pending[id]?.[path] || (base[id]?.gone && path !== 'gone') || same(base[id]?.[path], value)) continue;
        (base[id] ||= {})[path] = value;
        if (path === 'gone') deleted.push(id);
        if (path !== 'ink') news = true;
      }
      await Store.set('base', base); await Store.set('dirty', pending);
      if (deleted.length) await Store.del(deleted.flatMap((id) => ['page:' + id, 'dirty:' + id, 'rev:' + id]));
      if (news) await host.tree(base);
      // Cursor last: if the app dies here, the same changes are simply fetched again.
      await Store.set('cursor', r.rev);
    });
    advance(out.length, out.length ? 'Notebooks and sections' : '');
    return left > 0;
  }

  // Takes one page's answer: clears what was sent and merges what is new.
  async function applyPage({ id, out, size }, r) {
    if (r.gone) return;
    if (out.length || r.changes.length) busy = true;
    if (out.length || r.changes.length) {
      const name = (await get('base', {}))[id]?.name || 'Page';
      Log.info(`[Run] Page “${name}” synced: ${out.length} sent, ${r.changes.length} received`, 'sync', 'sync');
      record({ cat: 'page', text: `“${name}”: ${out.length} sent, ${r.changes.length} received`, sentUp: size, got: JSON.stringify(r.changes).length });
    }
    await host.serial(async () => {
      const pending = await get('dirty:' + id, {});
      for (const [key, entry] of out) if (same(pending[key], entry)) delete pending[key];
      if (Object.keys(pending).length) await Store.set('dirty:' + id, pending); else await Store.del(['dirty:' + id]);
      const news = r.changes.filter(([, key]) => !pending[key]).map(([, key, value]) => [key, unpack(value)]);
      if (news.length) await host.page(id, news);
      await Store.set('rev:' + id, r.rev);
    });
    advance(Math.max(1, out.length), (await get('base', {}))[id]?.name || 'Page');
  }

  // A page of a notebook closed on this device is not downloaded. Its own queued changes still upload.
  const asleep = (base, id) => !window.mirror && base[id]?.kind === 'page' && !!host?.closed?.()[base[base[id].parent]?.parent];

  // Pages with queued ink, or newer ink on Drive. Every page ends up on the device, ready offline.
  // Many pages share one request; a script that is not redeployed yet gets one page at a time.
  let onePerRequest = false;
  async function syncPages(urgent) {
    const base = await get('base', {}), keys = await Store.keys();
    const ids = new Set(keys.filter((k) => k.startsWith('dirty:')).map((k) => k.slice(6)));
    for (const [id, r] of Object.entries(base)) if (!asleep(base, id) && r.ink > (await get('rev:' + id, 0))) ids.add(id);
    const queue = [...ids].filter((id) => !base[id]?.gone);
    const what = 'Page ink and text';
    for (const id of queue) {
      const name = base[id]?.name || 'Page';
      if (keys.includes('dirty:' + id)) job('up', `ink:${id}`, { name, what, size: bytes(JSON.stringify(await get('dirty:' + id, {}))), status: 'queued' });
      if (base[id]?.ink > (await get('rev:' + id, 0))) job('down', `ink:${id}`, { name, what, status: 'queued' });
    }
    // Moves a page's rows along once its answer is in.
    const settle = async (page, answer) => {
      const key = `ink:${page.id}`, name = (await get('base', {}))[page.id]?.name || 'Page';
      if (answer.gone) return dropJobs((j) => j.key === key && j.status !== 'done');
      if (page.out.length) job('up', key, { name, what, status: page.left > 0 ? 'queued' : 'done', speed: speed.up });
      if (answer.changes.length) job('down', key, { name, what, size: bytes(JSON.stringify(answer.changes)), status: 'done', speed: speed.down });
      else dropJobs((j) => j.dir === 'down' && j.key === key && j.status !== 'done');
    };
    while (queue.length && !halted()) {
      const batch = [];
      let total = 0;
      while (queue.length && total < BATCH && batch.length < (onePerRequest ? 1 : 20)) {
        const id = queue.shift(), next = nextBatch(Object.entries(await get('dirty:' + id, {})));
        batch.push({ id, ...next, since: await get('rev:' + id, 0) });
        total += next.size;
      }
      for (const j of jobs) if (j.status !== 'done' && batch.some((p) => j.key === `ink:${p.id}`)) j.status = 'active';
      changed();
      const ink = ({ out }) => (out.length ? { p: Object.fromEntries(out.map(([key, [value, t]]) => [key, [pack(value), t]])) } : {});
      if (onePerRequest) {
        const [page] = batch;
        const answer = await exchange('page', { id: page.id, since: page.since }, ink(page), page.size, urgent);
        await applyPage(page, answer);
        await settle(page, answer);
      } else {
        let r;
        try {
          r = await exchange('pages', { revs: Object.fromEntries(batch.map((p) => [p.id, p.since])) }, Object.fromEntries(batch.map((p) => [p.id, ink(p)])), total, urgent);
        } catch (e) {
          if (!/^Unknown action/.test(e.message)) throw e;
          onePerRequest = true; queue.unshift(...batch.map((p) => p.id)); continue;
        }
        for (const page of batch) { await applyPage(page, r.pages[page.id]); await settle(page, r.pages[page.id]); }
      }
      queue.push(...batch.filter((p) => p.left > 0).map((p) => p.id));
    }
  }

  let state = 'Sync', problem = '';
  const status = (text) => { state = text; changed(); };
  let quiet = 0, busy = false; // checks in a row that moved nothing
  // What the running sync has moved so far, for the progress bar.
  let progress = null, manualRun = false;
  const halted = () => paused && !manualRun;
  const advance = (n, label) => { if (!progress) return; progress.done = Math.min(progress.total, progress.done + n); if (label) progress.label = label; changed(); };
  async function measure() {
    const base = await get('base', {}), ids = new Set((await Store.keys()).filter((k) => k.startsWith('dirty:')).map((k) => k.slice(6)));
    for (const [id, r] of Object.entries(base)) if (!r.gone && !asleep(base, id) && r.ink > (await get('rev:' + id, 0))) ids.add(id);
    let total = Object.values(await get('dirty', {})).reduce((n, f) => n + Object.keys(f).length, 0);
    for (const id of ids) total += Math.max(1, Object.keys(await get('dirty:' + id, {})).length);
    return { done: 0, total, label: 'Checking for changes' };
  }
  let running = null, again = false, timer = 0, retryAt = 0, failures = 0, last = 0;
  let lastAt = Number(localStorage.getItem('inknotes.lastSync')) || 0; // last finished sync, kept across restarts
  // Only one tab talks to Drive at a time, so two never fight over the queue.
  const locked = (job) => (navigator.locks ? navigator.locks.request('inknotes-sync', job) : job());
  function run(urgent = false, manual = false) {
    if (paused && !manual) { status(state); return Promise.resolve(); }
    if (!running) manualRun = manual;
    clearTimeout(timer); timer = 0; firstEdit = 0;
    if (running) { again = true; return running; }
    running = locked(async () => {
      const started = Date.now();
      if (!(await connection()).tok) return status(conn.url ? 'Sign in' : 'Sync');
      if (!navigator.onLine) return status('Offline');
      status('Syncing');
      busy = false;
      progress = await measure(); changed();
      while (await sendTree(urgent) && !halted());
      await syncPages(urgent);
      quiet = busy ? 0 : Math.min(quiet + 1, 2);
      last = Date.now(); failures = retryAt = 0; problem = '';
      if (!halted()) dropJobs((j) => j.status !== 'done');
      if (!halted()) { lastAt = last; localStorage.setItem('inknotes.lastSync', String(last)); }
      status(halted() ? 'Sync' : 'Synced');
      Health.clear('sync');
      Log.debug(`[Run] Sync check finished · ${Date.now() - started} ms`, 'sync', 'ping');
    }).catch((e) => {
      // Backs off to 5 minutes while Drive is unreachable; coming back online or to the app retries at once.
      console.warn('Sync failed:', e);
      Log.error(`[Run] Sync failed (attempt ${failures + 1}): ${e.message}`, 'sync', 'sync');
      problem = e.message;
      Health.set('sync', 'Sync is failing', `${e.message} Changes stay on this device until a sync succeeds.`, 'Check the connection and Settings; the app retries by itself.', 'sync');
      for (const j of jobs) if (j.status === 'active') Object.assign(j, { status: 'failed', error: e.message });
      record({ text: e.message, error: true });
      retryAt = Date.now() + Math.min(300000, 5000 * 2 ** failures++);
      status(conn?.tok ? 'Offline' : 'Sign in');
    }).finally(() => { running = null; progress = null; changed(); if (again) { again = false; soon(); } });
    return running;
  }
  // Waits for a pause in writing (8 s, never more than 45 s), so many strokes travel in one request.
  let firstEdit = 0;
  function soon() {
    firstEdit ||= Date.now();
    clearTimeout(timer);
    const upload = () => {
      if (Ink.writing && Date.now() - firstEdit < 90000) { timer = setTimeout(upload, 2000); return; }
      timer = 0; firstEdit = 0; if (Date.now() >= retryAt) run();
    };
    timer = setTimeout(upload, Math.max(0, Math.min(8000, firstEdit + 45000 - Date.now())));
    changed();
  }
  const back = () => { failures = retryAt = 0; if (Date.now() - last > 5000) run(); };

  // Another Drive or script: everything on this device is queued again.
  async function reset(tree) {
    Log.warn('[Queue] The web app link changed: everything on this device is queued again', 'sync', 'sync');
    await Store.del((await Store.keys()).filter((k) => /^(base|dirty|cursor|dirty:.*|rev:.*)$/.test(k)));
    await trackTree(tree);
  }

  // ---------- what is waiting (shown in the sync center) ----------
  const size = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);
  async function waiting() {
    const base = await get('base', {}), keys = await Store.keys(), up = [], down = [];
    for (const [id, fields] of Object.entries(await get('dirty', {}))) {
      const what = fields.gone ? 'deleted' : fields.name && fields.kind ? 'new' : Object.keys(fields).map((f) => ({ name: 'renamed', order: 'reordered', parent: 'moved', template: 'template', color: 'colour' })[f] || f).join(', ');
      up.push({ key: `tree:${id}`, type: 'list', kind: base[id]?.kind, name: id.startsWith('pref-') ? `Settings: ${id.slice(5)}` : base[id]?.name || 'Item', what: id.startsWith('pref-') ? 'changed' : what, size: JSON.stringify(fields).length });
    }
    for (const key of keys.filter((k) => k.startsWith('dirty:'))) {
      const entries = Object.entries(await get(key, {})), removed = entries.filter(([, v]) => v[0] === null).length;
      up.push({ key: `ink:${key.slice(6)}`, type: 'ink', name: base[key.slice(6)]?.name || 'Page', what: `${entries.length - removed} changed${removed ? `, ${removed} erased` : ''}`,
        size: JSON.stringify(entries.map(([k, [v, t]]) => [k, pack(v), t])).length });
    }
    for (const [id, r] of Object.entries(base)) if (!r.gone && !asleep(base, id) && r.ink > (await get('rev:' + id, 0))) down.push({ key: `ink:${id}`, name: r.name || 'Page', what: 'newer ink on Drive' });
    return { up, down };
  }
  let soonPanel = 0;
  changed = () => { if (!soonPanel) soonPanel = setTimeout(() => { soonPanel = 0; hooks.changed?.(); }, 150); };
  let resumeTimer = 0;
  function setPaused(on, minutes) {
    clearTimeout(resumeTimer);
    paused = on;
    if (on) manualRun = false; // also stops a run started by hand, after its current request
    localStorage.setItem('inknotes.syncPaused', on ? '1' : '0');
    localStorage.setItem('inknotes.syncResumeAt', on && minutes ? Date.now() + minutes * 60000 : 0);
    Log.info(on ? `Sync paused${minutes ? ` for ${minutes} minutes` : ''}` : 'Sync resumed', 'sync', 'audit');
    if (on && minutes) resumeTimer = setTimeout(() => setPaused(false), minutes * 60000);
    status(state); changed();
    if (!on) run();
  }
  // Another web app link: queue everything on this device again.
  const moved = () => host.serial(async () => reset(await Store.get('tree')));
  // A realtime signal says the revision changed: fetch now.
  const poke = () => { if (!running) run(); else again = true; };

  async function start(h, tree) {
    host = h;
    const resumeAt = Number(localStorage.getItem('inknotes.syncResumeAt'));
    if (paused && resumeAt) resumeTimer = setTimeout(() => setPaused(false), Math.max(0, resumeAt - Date.now()));
    await host.serial(() => trackTree(tree));
    addEventListener('online', () => { failures = retryAt = 0; run(); });
    // Conditions that raise no event are looked at every 30 seconds.
    let waitingSince = 0;
    const watch = async () => {
      Health.toggle('paused', paused, 'Sync is paused', 'Changes on this device are not sent, and other devices’ changes are not received.', 'Resume sync when ready.', 'sync');
      Health.toggle('signin', !!conn?.url && !conn.tok, 'Sign-in needed', 'Nothing syncs until you sign in again.', 'Open Settings and enter the e-mail code.', 'auth');
      const count = conn?.tok ? Object.keys(await get('dirty', {})).length + (await Store.keys()).filter((k) => k.startsWith('dirty:')).length : 0;
      waitingSince = count ? waitingSince || Date.now() : 0;
      Health.toggle('backlog', !!count && Date.now() - waitingSince > 10 * 60000, 'Changes have waited more than 10 minutes to sync', 'Other devices do not have your latest work.', 'Open the sync center and sync now.', 'sync');
    };
    const check = () => watch().catch((e) => Log.fail('Sync health check failed', e, 'sync'));
    setInterval(check, 30000);
    check();
    addEventListener('online', () => status('Sync'));
    addEventListener('offline', () => status('Offline'));
    addEventListener('focus', back);
    addEventListener('pointerdown', () => { quiet = 0; }, true);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) back(); });
    // News from other devices: every 30 s while the app is visible.
    setInterval(() => { if (!document.hidden && Date.now() >= retryAt && Date.now() - last >= (hooks.live ? 300000 : 60000 * (1 + quiet))) run(); }, 5000);
    run();
  }

  return {
    pack, start, build, buildBin, buildTemplates, trackTree, trackPage, remove, flush: () => { if (navigator.onLine) run(true); },
    hooks, id, deviceName,
    // How many items still have to upload; cheap enough for the status button.
    pending: async () => Object.keys(await get('dirty', {})).length + (await Store.keys()).filter((k) => k.startsWith('dirty:')).length,
    kindName, call, connection, saveConnection, waiting, size, moved, poke, setPaused,
    syncNow: () => { failures = retryAt = 0; return run(false, true); },
    transfers: () => ({ jobs, speed, net }),
    clearTransfers: () => { dropJobs((j) => j.status === 'done'); changed(); },
    activity: () => get('synclog', { up: 0, down: 0, saved: 0, rows: [] }),
    clearActivity: async () => { await Store.set('synclog', { ...(await get('synclog', { up: 0, down: 0, saved: 0 })), rows: [] }); changed(); },
    status: () => status(state),
    get info() { return { state, problem, paused, last: lastAt, next: Math.max(retryAt, last + (hooks.live ? 300000 : 60000 * (1 + quiet))), progress, retryAt, failures, resumeAt: Number(localStorage.getItem('inknotes.syncResumeAt')) || 0 }; }
  };
})();
