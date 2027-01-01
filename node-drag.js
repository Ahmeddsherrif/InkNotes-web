// Dragging nodes around the sidebar. Any element with data-kind and data-id can be attached; what a drop
// does is decided by the node under the pointer (nodes.js), never here.
import { dragGesture } from './drag.js';
import { dragCard } from './drag-card.js';

export function createNodeDrag(host) {
  const ROW = '#nav .item, #nav .obj';
  // Places that are not rows: which node stands for them and which kinds they accept.
  const ZONES = [
    ['#trashBtn', () => host.nodes.trash, () => true],
    ['#bookList', () => host.nodes.lost, () => true],
    ['#tabs', () => host.current('book'), (kind) => kind !== 'book'],
    ['#pageList', () => host.current('section'), (kind) => kind === 'page' || kind === 'object']
  ];
  let busy = false;

  // The click that follows a drop or long press must not select or close anything.
  function swallowClick(ms) {
    const off = () => removeEventListener('click', stop, true);
    const stop = (e) => { if (e.target.closest('#nav')) { e.stopPropagation(); e.preventDefault(); off(); } };
    addEventListener('click', stop, true); setTimeout(off, ms);
  }

  function press(el, down) {
    const { kind, id } = el.dataset, sx = down.clientX, sy = down.clientY;
    let ids = [id], x = sx, y = sy, plan = null, ghost = null, hover = null, wait = 0, home = null, over = null;

    // Resting on a notebook, group or section opens it, so a drag can go all the way down.
    const spring = (row) => {
      if (row === hover) return;
      clearTimeout(wait); hover = row;
      const open = row && row.dataset.id !== id && host.nodes.get(row.dataset.kind, row.dataset.id)?.reveal(kind);
      if (open) wait = setTimeout(() => { home ||= host.selection(); open(); host.render(); }, 600);
    };
    const clear = () => document.querySelectorAll('.over,.before,.after').forEach((n) => n.classList.remove('over', 'before', 'after'));
    const mark = () => document.querySelectorAll(ROW).forEach((n) => n.classList.toggle('dragging', ids.includes(n.dataset.id)));
    // Where a drop would land right now.
    function aim() {
      clear(); plan = null;
      const under = document.elementFromPoint(x, y), row = under?.closest(ROW);
      spring(row);
      if (row) {
        const r = row.getBoundingClientRect();
        plan = host.nodes.get(row.dataset.kind, row.dataset.id)?.dropPlan({ kind, ids }, { after: y > r.top + r.height / 2, dragging: true });
        if (plan) row.classList.add(plan.mode);
        return;
      }
      for (const [selector, node, accepts] of ZONES) {
        const zone = under?.closest(selector);
        if (!zone) continue;
        plan = accepts(kind) ? node()?.dropPlan({ kind, ids }, { dragging: true }) : null;
        if (plan && selector === '#trashBtn') zone.classList.add('over');
        return;
      }
    }
    // Each frame: aim again if the list scrolled or something else is under the pointer.
    function step(scrolled) {
      const now = document.elementFromPoint(x, y)?.closest(`${ROW}, #trashBtn`);
      if (scrolled || now !== over) { over = now; aim(); mark(); }
    }

    dragGesture(down, {
      hold: 350,
      onArm: () => { busy = true; el.classList.add('dragging'); navigator.vibrate?.(20); },
      onStart: () => {
        busy = true; ids = host.lift(kind, id);
        document.body.classList.add('dragging-rows');
        ghost = dragCard({ label: el.querySelector('span').firstChild.textContent, count: ids.length, picture: el.querySelector('canvas'), x: sx, y: sy, scrollers: '.scroll, #bookList, #tabs, #pageList', frame: step });
      },
      onMove: (e) => { x = e.clientX; y = e.clientY; ghost.to(x, y); aim(); mark(); },
      onEnd: ({ moved, released, mouse }) => {
        clearTimeout(wait);
        const card = ghost; ghost = null; clear(); busy = false;
        document.body.classList.remove('dragging-rows');
        el.classList.remove('dragging');
        document.querySelectorAll('.dragging').forEach((n) => { if (n.matches(ROW)) n.classList.remove('dragging'); });
        if (home) host.restore(home);
        card?.drop(released && plan);
        if (moved || (released && !mouse)) swallowClick(moved ? 80 : 400);
        if (released && moved && plan) host.glide(plan.run);
        if (home) host.reselect();
        if (released && !moved && !mouse) host.longPress(kind, id, sx, sy);
      }
    });
  }

  function attach(el) {
    el.addEventListener('pointerdown', (e) => {
      if (e.button > 0 || busy || e.target.closest('.dots, input')) return;
      if (e.shiftKey || e.ctrlKey || e.metaKey) e.preventDefault(); // no text selection while picking
      press(el, e);
    });
  }
  return { attach, get active() { return busy; } };
}
