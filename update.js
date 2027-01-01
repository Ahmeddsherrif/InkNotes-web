import { Log } from './log.js';
import { Ink } from './ink.js';
// Software update: shows what each release changed (release.json) and, in the web app, announces and
// installs newer ones. Only the app's file cache is replaced. Notes (IndexedDB) and settings are never touched.
export const AppUpdate = (() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  const within = (promise, ms = 30000) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error('it took too long')), ms))]);
  const activated = (worker) => new Promise((yes, no) => {
    const check = () => { if (worker.state === 'activated') yes(); else if (worker.state === 'redundant') no(new Error('the download did not finish')); };
    worker.addEventListener('statechange', check); check();
  });
  // Asks the running service worker to download its files again.
  const refetch = (worker) => new Promise((yes, no) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = (e) => (e.data ? yes() : no(new Error('the download did not finish')));
    worker.postMessage('refresh', [channel.port2]);
  });
  const day = (text) => { const d = new Date(text?.length === 10 ? `${text}T12:00` : text); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }); };
  const readRelease = async (url, options) => {
    try { const res = await within(fetch(url, options), 15000); const data = res.ok && await res.json(); return data?.releases?.length ? data : null; } catch { return null; }
  };
  const list = (notes = []) => el('ul', { className: 'up-notes' }, ...notes.map((n) => el('li', { textContent: n })));

  // When the server last answered a version check, on this device.
  const LAST = 'inknotes.lastUpdateCheck';
  const stamp = () => { try { localStorage.setItem(LAST, String(Date.now())); } catch { /* storage is full or off */ } showLast(); };
  function showLast() {
    let at = 0;
    try { at = Number(localStorage.getItem(LAST)) || 0; } catch { /* nothing saved */ }
    const d = new Date(at), time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    const when = d.toDateString() === new Date().toDateString() ? `today at ${time}` : `${day(d)} at ${time}`;
    $('o_last').textContent = at ? `Last checked ${when}` : 'Not checked on this device yet';
  }

  function init(flush) {
    const button = $('o_update'), say = (text) => { $('o_update_s').textContent = text; };
    const web = !window.desktop && 'serviceWorker' in navigator;
    $('sdnav').querySelector('[data-tab=update]').hidden = false;
    const checker = $('o_check');
    button.hidden = true;
    $('o_actions').hidden = $('o_last').hidden = !web;
    const mine = readRelease('release.json');
    const installed = async () => (web ? (await caches.keys()).find((n) => n.startsWith('inknotes-shell-')) : undefined);
    const loaded = installed(); // the version this page is running, even if a newer one downloads later

    // Fills the Settings pane. `next` is the release waiting to be installed, if any.
    function render(data, next) {
      const top = (next || data)?.releases[0];
      $('o_version').textContent = top ? `Version ${top.version}` : 'Version unknown';
      $('o_badge').textContent = next ? 'New version available' : 'Installed';
      $('o_badge').classList.toggle('new', !!next);
      $('o_title').textContent = top?.title || '';
      $('o_meta').replaceChildren(...[['Released', day(top?.date)], ['Published', day((next || data)?.builtAt)], ['Build', (next || data)?.build]]
        .filter(([, v]) => v).map(([k, v]) => el('div', { className: 'up-line' }, el('span', { textContent: k }), el('b', { textContent: v }))));
      $('o_nl').textContent = next ? 'In this update' : 'What’s new';
      $('o_notes').replaceChildren(...(top ? [list(top.notes)] : []));
      const past = (next || data)?.releases.slice(1) || [];
      $('o_history').hidden = !past.length;
      $('o_past').replaceChildren(...past.map((r) => el('details', {}, el('summary', {},
        el('span', { className: 'up-sum' }, el('b', { textContent: r.title }), el('small', { textContent: `Version ${r.version} · ${day(r.date)}` }))), list(r.notes))));
    }
    // The version on the server, read past every cache. Null when this one is current.
    const newest = async () => {
      const res = await within(fetch(`sw.js?check=${Date.now()}`, { cache: 'no-store' }), 15000);
      const name = res.ok && (await res.text()).match(/'(inknotes-shell-[^']+)'/)?.[1];
      if (!name) throw new Error('the server did not answer');
      const now = await loaded;
      stamp();
      return !now || now === name ? null : { name, data: await readRelease(`release.json?check=${Date.now()}`, { cache: 'no-store' }) };
    };

    async function install(report) {
      report('Downloading the new version…');
      await within((async () => {
        const reg = await navigator.serviceWorker.getRegistration();
        if (!reg) throw new Error('the offline copy is not installed yet');
        await reg.update();
        const next = reg.installing || reg.waiting;
        if (next) await activated(next); else await refetch(reg.active);
      })());
      await flush();
      location.reload();
    }
    async function run(trigger, report) {
      trigger.disabled = true;
      try { await install(report); }
      catch (e) {
        Log.warn(`Software update failed: ${e.message}`, 'app');
        report(`Could not update: ${e.message}. Check your connection and try again. Your notes are unchanged.`);
        trigger.disabled = false;
      }
    }

    const check = async () => {
      render(await mine);
      if (!web) return say('The desktop app updates when you run manager.bat.');
      showLast();
      say('Checking for a newer version…');
      checker.disabled = true; checker.textContent = 'Checking…';
      try {
        const next = await newest();
        render(await mine, next?.data);
        button.hidden = !next; checker.hidden = !!next;
        say(next ? 'A new version is ready to install.' : 'You are on the latest version.');
      } catch { say('Could not check for a newer version. Connect to the internet and try again.'); }
      finally { checker.disabled = false; checker.textContent = 'Check for updates'; }
    };
    checker.onclick = check;
    $('settingsBtn').addEventListener('click', check);
    $('sdnav').querySelector('[data-tab=update]').addEventListener('click', check);
    button.onclick = () => run(button, say);
    if (!web) return;

    // The popup. "Later" keeps it quiet for that version until the app is opened again.
    let later = '';
    async function announce() {
      if (document.hidden || Ink.writing || document.querySelector('dialog[open]')) return;
      let next;
      try { next = await newest(); } catch { return; } // offline
      if (!next || next.name === later || Ink.writing || document.querySelector('dialog[open]')) return;
      const top = next.data?.releases[0];
      const status = el('p', { className: 'up-status', role: 'status', textContent: 'Your notes and settings stay on this device.' });
      const d = el('dialog', { className: 'up-pop' });
      const skip = el('button', { type: 'button', textContent: 'Later', onclick: () => d.close() });
      const go = el('button', { type: 'button', className: 'primary', textContent: 'Update now', onclick: () => run(go, (t) => { status.textContent = t; }) });
      d.append(el('span', { className: 'up-badge new', textContent: 'New version available' }),
        el('h3', { textContent: top?.title || 'A new version is ready' }),
        top ? el('small', { textContent: `Version ${top.version}, released ${day(top.date)}` }) : '',
        top ? list(top.notes) : '', status, el('footer', {}, skip, go));
      d.addEventListener('close', () => { later = next.name; d.remove(); });
      document.body.append(d);
      d.showModal();
    }
    setTimeout(announce, 4000);
    setInterval(announce, 30 * 60000);
    document.addEventListener('visibilitychange', () => setTimeout(announce, 1000));
    addEventListener('online', announce);
  }
  return { init };
})();
