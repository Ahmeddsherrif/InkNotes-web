// Loaded before the app and depends on none of it, so logs can be read even when start-up fails.
// Opens by itself when the app does not start; Ctrl+Shift+L opens it at any time.
(() => {
  const KEY = 'inknotes.bootlog', lines = [];
  let ready = false, screen = null;
  const clean = (v) => { const s = String(v).split(new URL('.', location.href).href).join(''); return window.redact ? window.redact(s) : s; }; // keeps file names readable
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const before = load(); // what the previous start left behind
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ ready, lines: lines.slice(-50) })); } catch { /* storage blocked */ } };

  function add(level, message) {
    const time = new Date().toISOString(), text = clean(message).slice(0, 2000);
    lines.push(`${time} ${level} ${text}`);
    if (lines.length > 200) lines.shift();
    save();
    // Until the app's own log is running, desktop problems go straight to the log file.
    if (!ready && level === 'ERROR') try { window.logFiles?.write({ time, level, source: 'boot', kind: 'system', message: text }); } catch { /* no bridge */ }
  }
  const describe = (e) => (e?.stack ? `${e.message}\n${e.stack}` : String(e?.message || e));
  function failed(message) {
    add('ERROR', message);
    if (!ready) setTimeout(show, 300);
  }
  addEventListener('error', (e) => {
    const t = e.target;
    if (t && t !== window) { if (t.tagName === 'SCRIPT' || t.tagName === 'LINK') failed(`Could not load ${t.src || t.href}`); return; }
    failed(`${describe(e.error || e)}${e.filename ? `\n  at ${e.filename}:${e.lineno}:${e.colno}` : ''}`);
  }, true);
  addEventListener('unhandledrejection', (e) => failed(`Unhandled: ${describe(e.reason)}`));
  for (const [method, level] of [['error', 'ERROR'], ['warn', 'WARN']]) {
    const native = console[method].bind(console);
    console[method] = (...args) => { native(...args); if (!ready) add(level, args.map((a) => (a instanceof Error ? describe(a) : String(a))).join(' ')); };
  }

  // The app's saved log: files on desktop, IndexedDB on the web. Read directly, without the app.
  async function saved() {
    if (window.logFiles) return (await window.logFiles.read(300)).entries;
    return new Promise((done, fail) => {
      const open = indexedDB.open('inknotes-logs', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('log', { autoIncrement: true });
      open.onerror = () => fail(open.error);
      open.onsuccess = () => {
        const all = open.result.transaction('log').objectStore('log').getAll();
        all.onsuccess = () => { open.result.close(); done(all.result.slice(-300)); };
        all.onerror = () => fail(all.error);
      };
    });
  }
  async function report() {
    const out = ['== This start ==', ...(lines.length ? lines : ['No errors so far.'])];
    if (before.lines?.length) out.push('', `== Previous start${before.ready ? '' : ' (did not finish)'} ==`, ...before.lines);
    try {
      const entries = await Promise.race([saved(), new Promise((_, no) => setTimeout(() => no(new Error('timed out')), 4000))]);
      out.push('', '== Saved app log, newest first ==', ...entries.reverse().map((e) => `${e.time} ${e.level} [${e.source}] ${e.message}`));
    } catch (e) { out.push('', `The saved log could not be read: ${e.message}`); }
    return clean(out.join('\n'));
  }

  const el = (tag, css, text) => { const e = document.createElement(tag); if (css) e.style.cssText = css; if (text) e.textContent = text; return e; };
  async function show() {
    if (screen) return;
    screen = el('div', 'position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;gap:12px;padding:24px;background:#151515;color:#eee;font:13px "Segoe UI",system-ui,sans-serif');
    const text = el('pre', 'flex:1;margin:0;padding:12px;overflow:auto;white-space:pre-wrap;user-select:text;-webkit-user-select:text;background:#000;border-radius:10px;font:12px Consolas,monospace', 'Reading logs…');
    const bar = el('div', 'display:flex;gap:8px;flex-wrap:wrap');
    const button = (label, run) => { const b = el('button', 'padding:8px 16px;border:0;border-radius:8px;background:#333;color:#eee;cursor:pointer', label); b.type = 'button'; b.onclick = () => run(b); bar.append(b); };
    button('Copy', (b) => navigator.clipboard.writeText(text.textContent).then(() => { b.textContent = 'Copied'; }, () => getSelection().selectAllChildren(text)));
    button('Download', () => { const a = el('a'); a.href = URL.createObjectURL(new Blob([text.textContent], { type: 'text/plain' })); a.download = 'InkNotes-boot-log.txt'; document.body.append(a); a.click(); a.remove(); });
    if (window.logFiles) button('Open log folder', () => window.logFiles.openFolder());
    button('Reload', () => location.reload());
    button('Close', () => { screen.remove(); screen = null; });
    screen.append(el('b', 'font-size:18px', ready ? 'Logs' : 'Ink Notes did not start properly'), bar, text);
    document.body.append(screen);
    text.textContent = await report();
  }

  addEventListener('keydown', (e) => { if (e.ctrlKey && e.shiftKey && e.code === 'KeyL') { e.preventDefault(); e.stopPropagation(); show(); } }, true);
  const watchdog = setTimeout(() => { if (!ready) failed('The app had not finished starting after 10 seconds.'); }, 10000);
  addEventListener('DOMContentLoaded', () => { if (location.hash === '#logs') show(); });
  save();
  window.bootGuard = { ready() { ready = true; clearTimeout(watchdog); save(); }, show };
})();
