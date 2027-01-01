// Diagnostic log: daily files on desktop (app\data\logs), IndexedDB on the web. Everything is redacted first.
import { Bus } from './events.js';
import { describe, hint, shorten } from './diagnose.js';
export const Log = (() => {
  const files = window.logFiles;
  const native = { warn: console.warn.bind(console), error: console.error.bind(console) };
  // The last few things the user did, attached to every error.
  const trail = [];
  const crumb = (text) => { trail.push(`${new Date().toTimeString().slice(0, 8)} ${text}`); if (trail.length > 8) trail.shift(); };
  const repeats = new Map();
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
    }).catch(native.warn);
  }
  function store(level, message, source, kind) {
    const entry = { time: new Date().toISOString(), level, source, kind, message: redact(message) };
    if (files) files.write(entry);
    else tx('readwrite', (s) => { s.add(entry); }).catch(native.warn);
    queueMicrotask(() => Bus.emit('log'));
  }
  function write(level, message, source = 'app', kind = 'system') {
    let text = shorten(message);
    if (level !== 'ERROR' && level !== 'WARN') return store(level, text, source, kind);
    // The same problem again within 10 seconds is counted, not written again.
    const key = `${level}|${source}|${text}`, seen = repeats.get(key);
    if (seen) { seen.count++; return; }
    const first = { count: 0 };
    repeats.set(key, first);
    setTimeout(() => {
      repeats.delete(key);
      if (first.count) store(level, `Repeated ${first.count} more time(s) in 10 s: ${text.split('\n')[0]}`, source, kind);
    }, 10000);
    const why = !text.includes('\n  Meaning: ') && !text.includes('\n  Effect: ') && hint(text);
    if (why) text += `\n  Meaning: ${why}`;
    if (level === 'ERROR') {
      if (trail.length) text += `\n  Last actions: ${trail.join(' → ')}`;
    }
    store(level, text, source, kind);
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
  // What was pressed, by its label. Typed text is never recorded.
  addEventListener('click', (e) => {
    const t = e.target.closest?.('button,[role=button],[role=menuitem],[role=tab],a,summary,input[type=checkbox]');
    if (!t) return;
    const name = (t.getAttribute('aria-label') || t.title || t.textContent || t.id || t.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
    crumb(`click “${name}”`);
  }, true);
  addEventListener('keydown', (e) => {
    if (e.repeat || e.target.closest?.('input,textarea,[contenteditable]')) return;
    if (e.ctrlKey || e.metaKey || ['Delete', 'Backspace', 'Escape', 'Enter'].includes(e.key)) crumb(`key ${e.ctrlKey || e.metaKey ? 'Ctrl+' : ''}${e.key}`);
  }, true);
  addEventListener('error', (e) => {
    const t = e.target;
    if (t && t !== window) {
      if (t.tagName === 'SCRIPT' || t.tagName === 'LINK') write('ERROR', `Could not load an app file: ${shorten(t.src || t.href)}`, 'app');
      return;
    }
    write('ERROR', describe(e.error || { message: e.message }, 'Uncaught error', { where: e.filename && `${e.filename}:${e.lineno}:${e.colno}` }), 'app');
  }, true);
  addEventListener('unhandledrejection', (e) => write('ERROR', describe(e.reason, 'Unhandled background error'), 'app'));
  // Failures that used to reach only the developer console.
  for (const [method, level] of [['error', 'ERROR'], ['warn', 'WARN']]) console[method] = (...args) => {
    native[method](...args);
    const failed = args.find((a) => a instanceof Error), words = args.filter((a) => a !== failed).map(String).join(' ');
    write(level, failed ? describe(failed, words || 'Console error') : words, 'console');
  };
  // A freeze the user would notice (not reported by every browser).
  try {
    new PerformanceObserver((list) => {
      for (const t of list.getEntries()) if (t.duration > 2000 && !document.hidden) write('WARN', `The app froze for ${(t.duration / 1000).toFixed(1)} s. Last action: ${trail.at(-1) || 'none'}`, 'performance');
    }).observe({ entryTypes: ['longtask'] });
  } catch { /* not supported */ }
  prune();
  return {
    debug: (m, source, kind) => write('DEBUG', m, source, kind),
    info: (m, source, kind) => write('INFO', m, source, kind),
    warn: (m, source, kind) => write('WARN', m, source, kind),
    error: (m, source, kind) => write('ERROR', m, source, kind),
    fail: (what, error, source = 'app') => write('ERROR', describe(error, what), source),
    crumb,
    audit: (m, source = 'notes') => write('INFO', m, source, 'audit'),
    read, clear,
    get retention() { return retention; },
    setRetention(days) { retention = days; localStorage.setItem('inknotes_log_retention', String(days)); prune(); }
  };
})();
