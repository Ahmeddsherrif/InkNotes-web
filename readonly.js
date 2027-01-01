// Read-only pages, in one place. To show a page nobody may change, call PageLock.load(data, info, label);
// the label is the badge on the page. Nothing else is needed, for any kind of page.
//  - the editor (ink.js) refuses every edit and hides the page from the editing tools (Ink.page is null)
//  - the editing tabs and tools are put away (readonly.css)
import { Ink } from './ink.js';
import { View } from './view.js';

export const PageLock = (() => {
  const EDITING = ['draw', 'layout', 'objects', 'sheet', 'gtd']; // tabs that change the page
  let label = '', back = null;

  function set(next = '') {
    if (next === label) return;
    const was = !!label, stage = document.getElementById('stage');
    label = next;
    Ink.readOnly = !!label;
    document.body.classList.toggle('locked', !!label);
    if (label) stage.dataset.lock = label; else delete stage.dataset.lock;
    if (label && !was && EDITING.includes(View.tab)) { back = View.tab; View.setTab('view'); }
    else if (!label) {
      const tab = back; back = null;
      if (tab && View.tab === 'view') View.setTab(tab);
    }
  }
  // Locks before the page appears, and unlocks only once an editable one has replaced it.
  function load(data, info, lock = '') {
    if (lock) set(lock);
    Ink.load(data, lock ? { ...info, editable: false } : info);
    if (!lock) set('');
  }
  // Code that opens an editing tab by itself is sent back (after the other tab listeners have run).
  View.onTab((tab) => { if (label && EDITING.includes(tab)) queueMicrotask(() => { if (label) View.setTab('view'); }); });

  return { set, load, get locked() { return !!label; } };
})();
