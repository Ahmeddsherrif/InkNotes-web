// Saves the whole app on first visit so it works offline. Notes live in IndexedDB.
const SHELL = 'inknotes-shell-846706651241';
// build.js adds every file of the site, so none can be forgotten.
const APP = ['./', 'account.js', 'app.js', 'boot.js', 'cards.css', 'commands.js', 'ctx.js', 'datagrid.css', 'datagrid.js', 'detect.js', 'diagnose.js', 'drag.js', 'events.js', 'excel-menu.js', 'geometry.js', 'grouping.js', 'gtd.css', 'gtd.js', 'header.css', 'headeredit.js', 'health.js', 'icons.js', 'inbox.js', 'index.html', 'ink.js', 'lasso.js', 'library.js', 'listbar.js', 'lists.css', 'log.js', 'logs.js', 'look.js', 'manager.css', 'manager.js', 'manifest.webmanifest', 'meta.js', 'mirror.js', 'model.js', 'modern.css', 'motion.css', 'node-drag.js', 'nodes.js', 'object-actions.js', 'object-boxes.js', 'object-list.js', 'object-node.js', 'object-ribbon.js', 'objects.css', 'objects.js', 'onenote.js', 'organize.js', 'overlay.js', 'page-actions.css', 'panel.js', 'panels.css', 'pens.js', 'phone.css', 'phone.js', 'picker.js', 'places.css', 'places.js', 'preview.js', 'quick-lasso.js', 'quick.js', 'redact.js', 'regroup.js', 'release.json', 'rename.js', 'rowkit.js', 'selection.js', 'settings-host.js', 'settings.css', 'sheet.css', 'sheet.js', 'shell.css', 'sidebar.css', 'sidemode.css', 'sidemode.js', 'store.js', 'style.css', 'sync.css', 'sync.js', 'templates.js', 'transfer.js', 'trash-model.js', 'trash.css', 'trash.js', 'tree.js', 'ui.css', 'undo.js', 'update.js', 'view.js', 'assets/icon.png'];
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
