// Dragging nodes around the sidebar. Any element with data-kind and data-id can be attached; what a drop
// does is decided by the node under the pointer (nodes.js), never here.
import { dragGesture } from './drag.js';

export function createNodeDrag(host) {
  const ROW = '#nav .item, #nav .obj';
  // Places that are not rows: which node stands for them and which kinds they accept.
  const ZONES = [
    ['#trashBtn', () => host.nodes.trash, () => true],
    ['#bookList', () => host.nodes.lost, () => true],
    ['#tabs', () => host.current('book'), (kind) => kind !== 'book'],
    ['#pageList', () => host.current('section'), (kind) => kind === 'page' || kind === 'object']
  ];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let busy = false;

  // The click that follows a drop or long press must not select or close anything.
  function swallowClick(ms) {
    const off = () => removeEventListener('click', stop, true);
    const stop = (e) => { if (e.target.closest('#nav')) { e.stopPropagation(); e.preventDefault(); off(); } };
    addEventListener('click', stop, true); setTimeout(off, ms);
  }

  function ghostOf(el, count) {
    const ghost = document.createElement('div'), label = document.createElement('span');
    ghost.className = `ghost${count > 1 ? ' stack' : ''}`;
    const picture = el.querySelector('canvas');
    if (picture) ghost.append(Object.assign(document.createElement('img'), { src: picture.toDataURL(), alt: '', className: 'ink' }));
    label.textContent = el.querySelector('span').firstChild.textContent; ghost.append(label);
    if (count > 1) ghost.append(Object.assign(document.createElement('sup'), { textContent: count }));
    document.body.append(ghost);
    return ghost;
  }

  function press(el, down) {
    const { kind, id } = el.dataset, sx = down.clientX, sy = down.clientY;
    let ids = [id], x = sx, y = sy, gx = sx, gy = sy, plan = null, ghost = null, hover = null, wait = 0, home = null, frame = 0, over = null;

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
    // One frame: the card eases after the pointer, lists scroll near their edges.
    function step() {
      if (!ghost) return;
      const ease = calm.matches ? 1 : 0.32;
      gx += (x - gx) * ease; gy += (y - gy) * ease;
      const tilt = calm.matches ? 0 : Math.max(-4, Math.min(4, (x - gx) / 12));
      ghost.style.transform = `translate3d(${gx + 12}px, ${gy - 20}px, 0) rotate(${tilt}deg)`;
      const scroller = document.elementFromPoint(x, y)?.closest('.scroll, #bookList, #tabs, #pageList');
      let scrolled = false;
      if (scroller) {
        const r = scroller.getBoundingClientRect(), edge = 48, before = scroller.scrollTop;
        if (y < r.top + edge) scroller.scrollTop -= Math.ceil((r.top + edge - y) / 4);
        else if (y > r.bottom - edge) scroller.scrollTop += Math.ceil((y - r.bottom + edge) / 4);
        scrolled = before !== scroller.scrollTop;
      }
      const now = document.elementFromPoint(x, y)?.closest(`${ROW}, #trashBtn`);
      if (scrolled || now !== over) { over = now; aim(); mark(); }
      frame = requestAnimationFrame(step);
    }

    dragGesture(down, {
      hold: 350,
      onArm: () => { busy = true; el.classList.add('dragging'); navigator.vibrate?.(20); },
      onStart: () => {
        busy = true; ids = host.lift(kind, id);
        document.body.classList.add('dragging-rows');
        ghost = ghostOf(el, ids.length);
        frame = requestAnimationFrame(step);
      },
      onMove: (e) => { x = e.clientX; y = e.clientY; aim(); mark(); },
      onEnd: ({ moved, released, mouse }) => {
        clearTimeout(wait); cancelAnimationFrame(frame);
        const card = ghost; ghost = null; clear(); busy = false;
        document.body.classList.remove('dragging-rows');
        el.classList.remove('dragging');
        document.querySelectorAll('.dragging').forEach((n) => { if (n.matches(ROW)) n.classList.remove('dragging'); });
        if (home) host.restore(home);
        if (card) { // the card settles into its target, or flies back
          const to = released && plan ? { x, y } : { x: sx, y: sy };
          if (calm.matches) card.remove();
          else card.animate([{ transform: card.style.transform, opacity: 1 }, { transform: `translate3d(${to.x}px, ${to.y - 20}px, 0) scale(.6)`, opacity: 0 }], { duration: 200, easing: 'ease-out' }).onfinish = () => card.remove();
        }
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
