// Diagnostic log: daily files on desktop (app\data\logs), IndexedDB on the web. Everything is redacted first.
import { Bus } from './events.js';
export const Log = (() => {
  const files = window.logFiles;
  let retention = Number(localStorage.getItem('inknotes_log_retention') ?? 30);
  const db = files ? null : new Promise((ok, no) => {
    const r = indexedDB.open('inknotes-logs', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('log', { autoIncrement: true });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  const tx = async (mode, work) => {
    const d = await db;
    return new Promise((ok, no) => {
      const t = d.transaction('log', mode), out = work(t.objectStore('log'));
      t.oncomplete = () => ok(out && out.result);
      t.onerror = t.onabort = () => no(t.error);
    });
  };
  // Entries are stored in time order, so pruning stops at the first one that is still wanted.
  function prune() {
    if (files) return files.retention(retention);
    const cutoff = retention ? Date.now() - retention * 864e5 : 0;
    return tx('readwrite', (s) => {
      const count = s.count();
      count.onsuccess = () => {
        let extra = count.result - 100000;
        s.openCursor().onsuccess = (e) => {
          const c = e.target.result;
          if (c && (extra-- > 0 || Date.parse(c.value.time) < cutoff)) { c.delete(); c.continue(); }
        };
      };
    }).catch(console.warn);
  }
  function write(level, message, source = 'app', kind = 'system') {
    const entry = { time: new Date().toISOString(), level, source, kind, message: redact(message) };
    if (files) files.write(entry);
    else tx('readwrite', (s) => { s.add(entry); }).catch(console.warn);
    queueMicrotask(() => Bus.emit('log'));
  }
  async function read(limit) {
    if (files) return files.read(limit);
    const all = (await tx('readonly', (s) => s.getAll())) || [];
    return { entries: all.slice(-limit).map((e, i) => ({ ...e, id: `${e.time}:${all.length - Math.min(all.length, limit) + i}` })), truncated: all.length > limit };
  }
  async function clear() {
    if (files) return files.clear();
    await tx('readwrite', (s) => { s.clear(); });
    return { removed: 1 };
  }
  addEventListener('error', (e) => write('ERROR', `Uncaught error: ${e.error?.stack || e.message}`, 'app'));
  addEventListener('unhandledrejection', (e) => write('ERROR', `Unhandled rejection: ${e.reason?.stack || e.reason}`, 'app'));
  prune();
  return {
    debug: (m, source, kind) => write('DEBUG', m, source, kind),
    info: (m, source, kind) => write('INFO', m, source, kind),
    warn: (m, source, kind) => write('WARN', m, source, kind),
    error: (m, source, kind) => write('ERROR', m, source, kind),
    audit: (m, source = 'notes') => write('INFO', m, source, 'audit'),
    read, clear,
    get retention() { return retention; },
    setRetention(days) { retention = days; localStorage.setItem('inknotes_log_retention', String(days)); prune(); }
  };
})();
