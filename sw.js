// Saves the whole app on first visit so it works offline. Notes live in IndexedDB.
const SHELL = 'inknotes-shell-e64108ab4b80';
const APP = ['./', 'index.html', 'style.css', 'settings.css', 'motion.css', 'ipad.css', 'sidebar.css', 'modern.css', 'manager.css', 'phone.css', 'phone.js', 'manager.js', 'rowkit.js', 'update.js', 'redact.js', 'log.js', 'logs.js', 'account.js', 'store.js', 'mirror.js', 'icons.js', 'templates.js', 'rename.js', 'listbar.js', 'preview.js', 'ink.js', 'trash.js', 'undo.js', 'headeredit.js', 'sync.js', 'meta.js', 'objects.js', 'object-node.js', 'inbox.js', 'sheet.js', 'detect.js', 'onenote.js', 'library.js', 'organize.js', 'ctx.js', 'app.js', 'release.json', 'manifest.webmanifest', 'assets/icon.png'];
// Skips the browser's HTTP cache, and replaces nothing unless every file arrives.
const download = async () => (await caches.open(SHELL)).addAll(APP.map((url) => new Request(url, { cache: 'reload' })));
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(download());
});
self.addEventListener('message', (e) => {
  if (e.data === 'refresh') e.waitUntil(download().then(() => e.ports[0].postMessage(true), () => e.ports[0].postMessage(false)));
});
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('inknotes-') && name !== SHELL) await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.searchParams.has('check')) return; // version checks go to the server
  e.respondWith((async () => {
    const cache = await caches.open(SHELL), saved = await cache.match(request, { ignoreSearch: true });
    if (saved) return saved;
    try { return await fetch(request); }
    catch (err) { if (request.mode === 'navigate') return cache.match('index.html'); throw err; }
  })());
});
