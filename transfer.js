import { Log } from './log.js';
import { Store } from './store.js';
import { Library, Pdf } from './library.js';
import { Ink } from './ink.js';
// Getting notes out: PDF, PNG, files and full backups.
export function createTransfer(ctx) {
  const $ = (id) => document.getElementById(id);
  async function exportPdf(scope, ids) {
    Ink.finishText(); await ctx.flush();
    Log.audit(`PDF export started: ${scope}`);
    if (!(ids ? ids.length : scope === 'page' ? ctx.curPage() : scope === 'section' ? ctx.curSection() : ctx.curBook())) return;
    const list = scope === 'pages' ? ctx.sections() : scope === 'sections' ? ctx.sections().filter((x) => ids.includes(x.id)) : scope === 'books' ? ctx.tree.notebooks.filter((n) => ids.includes(n.id)).flatMap((n) => n.sections) : scope === 'book' ? ctx.curBook().sections : [ctx.curSection()].filter(Boolean), pages = [];
    for (const x of list) for (const p of x.pages) {
      if ((scope === 'page' && p.id !== ctx.tree.sel.page) || (scope === 'pages' && !ids.includes(p.id))) continue;
      const data = (await ctx.serial(() => Store.get('page:' + p.id))) || { template: 'blank', items: [] };
      pages.push({ ...data, title: p.title, date: ctx.dateText(p.created) });
    }
    if (!pages.length) return ctx.ask('There are no pages to export.', null);
    const name = ids ? `InkNotes ${pages.length} pages` : scope === 'page' ? ctx.curPage().title : scope === 'section' ? ctx.curSection().name : ctx.curBook().name;
    try { await Pdf.save(pages, name.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'InkNotes'); }
    catch (e) { Log.fail('PDF export failed', e, 'export'); ctx.ask('PDF export failed: ' + (e?.message || e), null); }
  }
  const exportPng = async () => { if (Ink.hasPage) deliver(await Ink.exportPNG(), `${ctx.curPage().title.replace(/[^\p{L}\p{N} ._-]/gu, '') || 'page'}.png`); };

  // ---- export and backup ----
  async function deliver(blob, name) {
    Log.info(`Exported file: ${name} · ${Math.ceil(blob.size / 1024)} KB`, 'export', 'audit');
    const file = new File([blob], name, { type: blob.type });
    // On iPad the share sheet is the reliable way out of a Home Screen web app.
    if (!window.desktop && /iP(ad|hone)|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 && navigator.canShare?.({ files: [file] })) {
      if (await ctx.ask(`${name} is ready.`, null)) await navigator.share({ files: [file] }).catch((e) => { if (e.name !== 'AbortError') Log.warn(`Could not share ${name}: ${e.message}`, 'export'); });
      return;
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  async function backup() {
    Ink.finishText(); await ctx.flush();
    const pages = {};
    for (const p of [...ctx.sections().flatMap((x) => x.pages), ...(ctx.tree.bin || []).flatMap(ctx.pagesIn), ...(ctx.tree.templates || [])]) pages[p.id] = await Store.get('page:' + p.id);
    deliver(new Blob([JSON.stringify({ app: 'inknotes', tree: ctx.tree, pages })], { type: 'application/json' }), `InkNotes-backup-${new Date().toISOString().slice(0, 10)}.json`);
  }
  $('importFile').onchange = async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data.app !== 'inknotes' || !Array.isArray(data.tree?.notebooks)) throw new Error('This is not an Ink Notes backup.');
      if (!(await ctx.ask('Replace ALL current notes with this backup?', null))) return;
      await ctx.flush(); ctx.dirty = null;
      Log.warn(`Restoring backup: all notes are replaced by ${file.name}`, 'backup', 'audit');
      await Store.replaceAll([['tree', data.tree], ...Object.entries(data.pages).filter(([, v]) => v).map(([k, v]) => ['page:' + k, v])]);
      location.reload();
    } catch (err) { Log.fail('Backup import failed', err, 'backup'); ctx.ask('Import failed: ' + err.message, null); }
  };
  window.desktop?.onSaved((text) => ctx.ask(text, null));

  return { exportPdf, deliver, exportPng, backup };
}
