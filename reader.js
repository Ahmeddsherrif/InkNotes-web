// A page shown on the canvas to be read, never changed, with its objects in the side column.
// Shared by every view that borrows the canvas (trash.js, template-view.js).
import { Store } from './store.js';
import { Ink } from './ink.js';
import { PageLock } from './readonly.js';
import { Model } from './model.js';
import { Meta } from './meta.js';
import { SideMode } from './sidemode.js';

// text: { choose, noObjects, blank }. fallback: what a page with nothing stored looks like; without one it says so.
export function createReader({ text, fallback = null }) {
  let key = null, turn = 0, held = [], picked = '', open = false;
  const objects = () => ({ empty: open ? text.noObjects : text.choose, items: held.map(({ obj, strokes }) => ({
    strokes, name: obj.name || 'Unnamed object', extra: [Meta.marksOf(obj)], selected: picked === obj.id,
    open: () => { picked = obj.id; Ink.focusObject(obj.id, true); SideMode.objects(objects()); }
  })) });

  // page: { id, title, date } or null. The canvas is only reloaded when another page is chosen.
  async function show(page, blank = text.blank) {
    const next = page ? page.id : blank;
    if (next === key) return;
    key = next; open = !!page; held = []; picked = ''; SideMode.objects(objects());
    if (!SideMode.reading) return;
    const mine = ++turn, data = page ? (await Store.get('page:' + page.id)) || fallback : null;
    if (mine !== turn) return;
    const items = (data?.items || []).filter((s) => !s.ver);
    PageLock.set(SideMode.reading); // stays locked while this view has the canvas
    Ink.load(data ? { ...data, items } : null, page ? { title: page.title, date: page.date, editable: false } : {});
    held = Model.withInk(items, () => true).filter((r) => !r.obj.row && !r.obj.sheet && r.strokes.length);
    SideMode.objects(objects());
    const empty = document.getElementById('empty');
    empty.hidden = !!data;
    empty.textContent = page ? 'This page has no content stored on this device.' : blank;
  }
  const reset = () => { turn++; key = null; open = false; held = []; picked = ''; };
  return { show, reset, objects };
}
