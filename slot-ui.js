// Filling a page's rows, columns and zones.
import { Ink } from './ink.js';
import { Model } from './model.js';
import { Slots } from './slot-model.js';
import { Bus } from './events.js';
import { Log } from './log.js';
import { LayoutFit } from './layout-fit.js';
import { View } from './view.js';
import { Icons } from './icons.js';

(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  const btn = (textContent, onclick, props = {}) => el('button', { type: 'button', textContent, onclick, ...props });
  const uid = Model.uid;
  const showing = () => View.tab === 'layout'; // the only place the layout is ever drawn
  const slots = () => Slots.every(Ink.page?.items || []);

  // One undo step from what is on the page to `after`.
  function commit(after, glide) {
    const items = Ink.page.items, old = new Set(items), kept = new Set(after);
    const del = items.filter((s) => !kept.has(s)), add = after.filter((s) => !old.has(s));
    if (!del.length && !add.length) return Promise.resolve(false);
    if (glide) return Ink.glide(del, add).then(() => true);
    Ink.swap(del, add);
    return Promise.resolve(true);
  }

  // ---------- filling a page ----------
  // Handwriting in slots becomes objects, then every object goes to its slot. One undo step.
  function fill(forced) {
    if (!Ink.page) return;
    Ink.finishText();
    const page = Ink.page, made = Slots.collect(page.items, Ink.bounds, uid), items = Slots.patch(page.items, made);
    commit(LayoutFit.snap(items, Ink.bounds, { forced, grow: true }), true);
    Log.audit('Snapped the page to its layout');
  }
  // Assigning a category, label or colour (on the object or its sheet row) sends the object to its slot at once.
  // Only a change of those moves it, so anything dragged by hand stays put until the snap button.
  let seenPage = null, seenMarks = new Map();
  function route() {
    const page = Ink.page;
    if (!page) { seenPage = null; return; }
    const items = page.items, list = slots(), now = new Map(), forced = new Map();
    if (list.length) for (const { obj } of Model.visible(items)) {
      const before = seenPage === page ? seenMarks.get(obj.id) : null, mine = new Map();
      for (const src of Slots.sources(obj, items)) {
        const mark = [src.cat || '', src.tags || '', obj.label || ''].join('|');
        mine.set(src.id, mark);
        if (!before || (before.get(src.id) ?? '||' + (obj.label || '')) === mark) continue;
        const slot = Slots.ruled(list, Slots.marksOf(obj, src));
        if (slot && !forced.has(obj.id)) forced.set(obj.id, slot);
      }
      now.set(obj.id, mine);
    }
    seenPage = page; seenMarks = now;
    if (!forced.size) return;
    commit(LayoutFit.snap(items, Ink.bounds, { forced, grow: true }), true);
    for (const slot of new Set(forced.values())) pulse(slot);
    Log.audit('Placed objects by their category and labels');
  }
  Bus.on(['render', 'open', 'page', 'tab'], Bus.coalesce(route));

  const into = el('select', { ariaLabel: 'Put the selected objects in a placeholder' });
  into.onchange = () => {
    const slot = slots().find((s) => s.id === into.value);
    if (slot) fill(new Map(Ink.selectedObjects.map((id) => [id, slot])));
  };
  const bar = el('div', { id: 'slotbar', className: 'float', hidden: true, onpointerdown: (e) => e.stopPropagation() }, into);
  $('stage').append(bar);
  // The same button among the drawing tools, on pages that have a layout.
  const snapTool = btn('', () => fill(Slots.home(Ink.page.items, Ink.bounds)), { id: 'snapTool', hidden: true, title: 'Snap to layout', ariaLabel: 'Snap to layout' });
  snapTool.innerHTML = Icons.svg('snap');
  $('shapes').parentNode.append(snapTool);
  View.onTab((tab) => { Ink.showLayout(tab === 'layout'); if (tab !== 'layout') bar.hidden = true; });
  // ---------- drag an object into a placeholder ----------
  // Works for ink dragged on the page and for a row dragged out of the object list.
  // While objects are dragged the whole layout shows for a moment, on any tab, and the slot under the pointer lifts.
  let layer = null, target = null, carried = [], pressed = null;
  function preview(over) {
    target = over;
    const list = slots().filter((s) => !s.off);
    if (!list.length) return clear();
    if (!layer) $('stage').append(layer = el('div', { className: 'snap-layer' }));
    const z = Ink.zoom;
    while (layer.children.length > list.length) layer.lastChild.remove();
    list.forEach((slot, i) => {
      let box = layer.children[i];
      if (!box) {
        layer.append(box = el('div', { className: 'snap-slot' }, el('b')));
        box.style.animationDelay = `${Math.min(i * 22, 220)}ms`;
      }
      const o = Ink.toScreen(slot.x, slot.y), hot = over?.id === slot.id;
      Object.assign(box.style, { left: `${o.x}px`, top: `${o.y}px`, width: `${slot.w * z}px`, height: `${slot.h * z}px` });
      if (slot.tint) box.style.setProperty('--c', slot.tint);
      box.classList.toggle('hot', hot);
      box.firstChild.textContent = hot ? `Release to snap · ${slot.name}` : slot.name;
    });
    layer.classList.toggle('aiming', !!over);
  }
  // The preview fades away once the drag ends.
  function clear() {
    const old = layer;
    layer = target = null;
    if (!old) return;
    old.classList.add('leaving');
    setTimeout(() => old.remove(), 220);
  }
  const rows = () => [...document.querySelectorAll('#nav .obj.dragging')].map((n) => n.dataset.id);
  function hover(e) {
    if (!pressed || Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) < 8) return;
    const listed = document.body.classList.contains('dragging-rows');
    carried = listed ? rows() : Ink.draggedObjects;
    const r = $('stage').getBoundingClientRect(), inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (!carried.length) return clear();
    preview(inside ? Slots.at(slots().filter((s) => !s.off), Ink.toWorld(e)) : null);
  }
  function drop(ids, slot) {
    const page = Ink.page, items = page.items;
    let after;
    if (slot) after = LayoutFit.snap(items, Ink.bounds, { forced: new Map(ids.map((id) => [id, slot])), only: slot });
    else { // dragged out
      after = items.map((s) => (ids.includes(s.id) && (s.place || s.atRow || s.atCol) ? { ...s, place: '', atRow: '', atCol: '' } : s));
      after = LayoutFit.fit(after, Ink.bounds);
    }
    commit(after, true).then((changed) => { if (changed && Ink.page === page) Ink.focusObject(ids, false); });
    if (slot) { pulse(slot); Log.audit(`Moved ${ids.length === 1 ? 'an object' : `${ids.length} objects`} into “${slot.name}”`); }
  }
  function pulse(slot) {
    const o = Ink.toScreen(slot.x, slot.y), z = Ink.zoom, node = el('div', { className: 'slot-hint landed' });
    Object.assign(node.style, { left: `${o.x}px`, top: `${o.y}px`, width: `${slot.w * z}px`, height: `${slot.h * z}px` });
    $('stage').append(node);
    setTimeout(() => node.remove(), 600);
  }
  function release(e) {
    if (!pressed) return;
    const slot = target, ids = carried, moved = Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) >= 8;
    const fromPage = pressed.page;
    pressed = null; carried = []; clear();
    if (e.type !== 'pointerup' || !moved || !ids.length || !slots().length) return;
    // After the page's own gesture has finished. A drag on the page that ends outside every slot lets the object go.
    const r = $('stage').getBoundingClientRect(), inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (slot || (fromPage && inside)) setTimeout(() => drop(ids, slot));
  }
  addEventListener('pointerdown', (e) => { pressed = { x: e.clientX, y: e.clientY, page: !!e.target.closest?.('#stage') }; carried = []; }, true);
  addEventListener('pointermove', hover); // bubbles up after the page has moved the ink
  addEventListener('pointerup', release, true);
  addEventListener('pointercancel', release, true);

  let listed = '';
  function update() {
    const list = slots();
    snapTool.hidden = !list.length;
    bar.hidden = View.tab !== 'layout' || !list.length || !Ink.selectedObjects.length || $('stage').offsetParent === null;
    into.hidden = !Ink.selectedObjects.length;
    const now = list.map((s) => s.id + s.name).join();
    if (now !== listed) { listed = now; into.replaceChildren(el('option', { value: '', textContent: 'Put selected in…' }), ...list.map((s) => el('option', { value: s.id, textContent: s.name }))); }
    into.value = '';
  }
  Bus.on(['render', 'selection', 'open', 'page', 'tab'], Bus.coalesce(update));
})();
