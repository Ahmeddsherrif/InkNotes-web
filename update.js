// Settings > Software update (web app only): downloads the newest app files and reloads.
// Only the app's file cache is replaced. Notes (IndexedDB) and settings (localStorage) are never touched.
const AppUpdate = (() => {
  const $ = (id) => document.getElementById(id);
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
  function init(flush) {
    if (window.desktop || !('serviceWorker' in navigator)) return;
    $('sdnav').querySelector('[data-tab=update]').hidden = false;
    const button = $('o_update'), say = (text) => { $('o_update_s').textContent = text; };
    const installed = async () => (await caches.keys()).find((n) => n.startsWith('inknotes-shell-'));
    const loaded = installed(); // the version this page is running, even if a newer one downloads later
    // The version on the server, read past every cache.
    const newest = async () => {
      const res = await within(fetch(`sw.js?check=${Date.now()}`, { cache: 'no-store' }), 15000);
      const name = res.ok && (await res.text()).match(/'(inknotes-shell-[^']+)'/)?.[1];
      if (!name) throw new Error('the server did not answer');
      return name;
    };
    const LATEST = 'You are on the latest version.';
    const check = async () => {
      const name = await loaded;
      $('o_version').textContent = name ? `Version ${name.slice(15)}` : 'Version unknown';
      say('Checking for a newer version…');
      try { say((await newest()) === name ? LATEST : 'A newer version is available. Tap Update now.'); }
      catch { say('Could not check for a newer version. Connect to the internet and try again.'); }
    };
    $('settingsBtn').addEventListener('click', check);
    $('sdnav').querySelector('[data-tab=update]').addEventListener('click', check);
    button.onclick = async () => {
      button.disabled = true; say('Checking for a newer version…');
      try {
        if ((await newest()) === await loaded) { say(LATEST); button.disabled = false; return; }
        say('Downloading the latest app…');
        await within((async () => {
          const reg = await navigator.serviceWorker.getRegistration();
          if (!reg) throw new Error('the offline copy is not installed yet');
          await reg.update();
          const next = reg.installing || reg.waiting;
          if (next) await activated(next); else await refetch(reg.active);
        })());
        await flush();
        location.reload();
      } catch (e) {
        Log.warn(`Software update failed: ${e.message}`, 'app');
        say(`Could not update: ${e.message}. Check your connection and try again. Your notes are unchanged.`);
        button.disabled = false;
      }
    };
  }
  return { init };
})();
