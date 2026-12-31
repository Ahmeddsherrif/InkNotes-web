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
    const version = async () => {
      const name = (await caches.keys()).find((n) => n.startsWith('inknotes-shell-'));
      $('o_version').textContent = name ? `Version ${name.slice(15)}` : 'Version unknown';
    };
    $('settingsBtn').addEventListener('click', version);
    button.onclick = async () => {
      button.disabled = true; say('Downloading the latest app…');
      try {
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
