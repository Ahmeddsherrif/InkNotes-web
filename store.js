// IndexedDB storage: one record for the notebook tree, one per page.
export const Store = (() => {
  let db = null;
  const open = () => (db ||= new Promise((ok, no) => {
    const r = indexedDB.open('inknotes', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => { const d = r.result; d.onclose = d.onversionchange = () => { db = null; d.close(); }; ok(d); };
    r.onerror = () => { db = null; no(r.error); };
  }));
  const attempt = async (mode, work) => {
    const d = await open();
    return new Promise((ok, no) => {
      const tx = d.transaction('kv', mode), out = work(tx.objectStore('kv'));
      tx.oncomplete = () => ok(out && out.result);
      tx.onerror = tx.onabort = () => no(tx.error);
    });
  };
  // iOS can drop the connection while the app sleeps. Every write is safe to repeat, so reconnect once.
  const run = (mode, work) => attempt(mode, work).catch((e) => {
    if (e?.name === 'QuotaExceededError') throw e;
    db = null;
    return attempt(mode, work);
  });
  return {
    get: (k) => run('readonly', (s) => s.get(k)),
    set: (k, v) => run('readwrite', (s) => { s.put(v, k); }),
    keys: () => run('readonly', (s) => s.getAllKeys()),
    del: (keys) => run('readwrite', (s) => { keys.forEach((k) => s.delete(k)); }),
    replaceAll: (entries) => run('readwrite', (s) => { s.clear(); entries.forEach(([k, v]) => s.put(v, k)); })
  };
})();
