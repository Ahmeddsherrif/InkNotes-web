import { View } from './view.js';
import { Log } from './log.js';
import { Store } from './store.js';
import { Inbox } from './inbox.js';
import { Sync } from './sync.js';
import { Ink } from './ink.js';
// Quick capture: a new In Basket page that disappears again if nothing is put on it.
export function createQuick(ctx) {
  const $ = (id) => document.getElementById(id);
  // ---- quick capture: a new In Basket page that disappears again if nothing is put on it ----
  const QUICK = 'inknotes.quickPage';
  try { ctx.quick = JSON.parse(localStorage.getItem(QUICK)); } catch { /* private mode */ }
  const setQuick = (value) => { ctx.quick = value; try { localStorage.setItem(QUICK, JSON.stringify(value)); } catch { /* private mode */ } };
  async function untouched(entry) {
    await ctx.flush();
    const data = await ctx.serial(() => Store.get('page:' + entry.id)), page = ctx.locate('page', entry.id)?.obj;
    return !!page && !!data && !page.pin && !page.labels?.length && !page.cat && JSON.stringify(data.items) === entry.mark;
  }
  async function settleQuick() {
    const entry = ctx.quick; if (!entry) return;
    setQuick(null);
    if (!(await untouched(entry))) return;
    const at = ctx.locate('page', entry.id);
    at.list.splice(at.i, 1); Inbox.release(ctx.tree, at.obj.title); ctx.thumbs.delete(entry.id);
    ctx.serial(async () => { await Sync.remove([entry.id]); await Store.del(['page:' + entry.id]); });
    Log.audit(`Removed the unused page “${at.obj.title}”`);
    if (ctx.tree.sel.page === entry.id) ctx.reselect(); else { ctx.saveTree(); ctx.renderLists(); }
  }
  // One press opens a capture page full screen; the next puts you back where you were.
  let session = null; // { id, back, full, tab }
  // Layout changes made by quick capture happen at once: no sliding sidebar or toolbar.
  const snap = () => document.body.classList.add('snap');
  const unsnap = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => { document.body.classList.remove('snap'); done(); })));
  async function quickCapture() {
    if (ctx.capturing || ctx.editing) return;
    ctx.capturing = true;
    try {
      Ink.finishText();
      if (session && session.id === ctx.openId) return await closeCapture();
      const back = { sel: { ...ctx.tree.sel }, recent: ctx.recentView };
      const full = View.isFull, tab = View.tab;
      snap(); View.setFull(true); // before any waiting, so the sidebar is never seen
      View.setTab('draw'); // always the drawing tools, whatever tab was open
      if (!(ctx.quick && ctx.quick.id === ctx.openId && (await untouched(ctx.quick)))) { // a blank one already open is reused
        await settleQuick();
        ctx.recentView = false;
        ctx.tree.sel = { nb: Inbox.BOOK, sec: Inbox.SECTION };
        await ctx.addPage();
        const id = ctx.tree.sel.page, data = await ctx.serial(() => Store.get('page:' + id));
        setQuick({ id, mark: JSON.stringify(data.items) });
      }
      session = { id: ctx.quick.id, back, full, tab };
      ctx.choose(0); ctx.toolbar(); // quick capture always starts with the white pen, at its saved size
      if (innerWidth <= 600) View.hideSidebar();
    } finally { ctx.capturing = false; unsnap(); }
  }
  async function closeCapture() {
    const { back, full, tab } = session; session = null;
    await window.desktop?.quickClosed(); // a summoned window hides first, so the sidebar coming back is not seen
    snap(); View.setFull(full);
    ctx.recentView = back.recent;
    ctx.tree.sel = { ...back.sel };
    ctx.saveTree(); ctx.renderLists(); ctx.openPage(); // leaving an unused page removes it
    if (!ctx.curPage()) ctx.reselect();
    if (tab === 'sheet') View.setTab('sheet');
  }
  addEventListener('keydown', (e) => {
    if (e.repeat || !$('lockscreen').hidden || document.querySelector('dialog[open]') || Inbox.shortcut.of(e) !== Inbox.shortcut.get()) return;
    e.preventDefault(); e.stopPropagation();
    quickCapture();
  }, true);
  // The same shortcut pressed anywhere in Windows, while Ink Notes runs in the background.
  window.desktop?.onQuick(async (mode) => {
    const blocked = !ctx.started || !$('lockscreen').hidden || document.querySelector('dialog[open]') || (mode === 'open' && session && session.id === ctx.openId);
    try {
      if (!blocked) await quickCapture();
      else if (mode === 'open' && session && session.id === ctx.openId) { View.setTab('draw'); ctx.choose(0); ctx.toolbar(); } // already on the quick page
      await unsnap();
    }
    finally { window.desktop.quickReady(); } // the window appears only once the page is ready
  });
  return { settleQuick, setQuick };
}
