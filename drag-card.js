// What a dragged row looks like everywhere: a card that eases after the pointer, lists that scroll near
// their edges, a settle on release, and rows that glide to their new places. Gesture: drag.js.
import { dragGesture } from './drag.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)');

// Makes a card for `label` and follows (x, y). frame(scrolled) runs once per frame.
export function dragCard({ label, count = 1, picture, x, y, scrollers, frame }) {
  const card = document.createElement('div'), text = document.createElement('span');
  card.className = `ghost${count > 1 ? ' stack' : ''}`;
  if (picture) card.append(Object.assign(document.createElement('img'), { src: picture.toDataURL(), alt: '', className: 'ink' }));
  text.textContent = label; card.append(text);
  if (count > 1) card.append(Object.assign(document.createElement('sup'), { textContent: count }));
  document.body.append(card);
  const home = { x, y };
  let gx = x, gy = y, run = 0;
  function step() {
    const ease = calm.matches ? 1 : 0.32;
    gx += (x - gx) * ease; gy += (y - gy) * ease;
    const tilt = calm.matches ? 0 : Math.max(-4, Math.min(4, (x - gx) / 12));
    card.style.transform = `translate3d(${gx + 12}px, ${gy - 20}px, 0) rotate(${tilt}deg)`;
    const scroller = document.elementFromPoint(x, y)?.closest(scrollers);
    let scrolled = false;
    if (scroller) {
      const r = scroller.getBoundingClientRect(), edge = 48, before = scroller.scrollTop;
      if (y < r.top + edge) scroller.scrollTop -= Math.ceil((r.top + edge - y) / 4);
      else if (y > r.bottom - edge) scroller.scrollTop += Math.ceil((y - r.bottom + edge) / 4);
      scrolled = before !== scroller.scrollTop;
    }
    frame?.(scrolled);
    run = requestAnimationFrame(step);
  }
  run = requestAnimationFrame(step);
  return {
    to(nx, ny) { x = nx; y = ny; },
    // The card settles into its target, or flies back.
    drop(landed) {
      cancelAnimationFrame(run);
      if (calm.matches) return card.remove();
      const end = landed ? { x, y } : home;
      card.animate([{ transform: card.style.transform, opacity: 1 }, { transform: `translate3d(${end.x}px, ${end.y - 20}px, 0) scale(.6)`, opacity: 0 }], { duration: 200, easing: 'ease-out' }).onfinish = () => card.remove();
    }
  };
}

// Rows (matching `selector`, each with data-id) glide from where they were to where they are now.
export function glideRows(selector, change) {
  const rows = () => [...document.querySelectorAll(selector)];
  const was = new Map(rows().map((el) => [el.dataset.id, el.getBoundingClientRect().top]));
  change();
  if (calm.matches) return;
  for (const el of rows()) {
    const top = was.get(el.dataset.id);
    if (top === undefined) continue;
    const by = top - el.getBoundingClientRect().top;
    if (by) el.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.32,.72,0,1)' });
  }
}

// Drag to reorder within one list. A finger holds first, as in the sidebar; `handle` drags at once.
// onDrop(index) gets the row's new place. sortState.active is true meanwhile, so the list is not redrawn.
export const sortState = { active: false };
export function sortable(row, { handle, label, onDrop, onClick }) {
  row.addEventListener('pointerdown', (down) => {
    const grabbed = down.target.closest('button, input, select');
    if (down.button > 0 || sortState.active || !down.target.closest('.ly-top') || (grabbed && grabbed !== handle)) return;
    const list = row.parentNode, others = [...list.children].filter((n) => n !== row);
    let card = null, to = null, x = down.clientX, y = down.clientY;
    const clear = () => others.forEach((n) => n.classList.remove('before', 'after'));
    const aim = () => {
      clear(); to = null;
      const box = list.getBoundingClientRect();
      if (x < box.left - 40 || x > box.right + 40) return;
      to = others.filter((n) => { const r = n.getBoundingClientRect(); return r.top + r.height / 2 < y; }).length;
      if (to < others.length) others[to].classList.add('before');
      else others.at(-1)?.classList.add('after');
    };
    dragGesture(down, {
      hold: grabbed ? 0 : 350,
      onArm: () => { row.classList.add('dragging'); navigator.vibrate?.(20); },
      onStart: () => {
        sortState.active = true; row.classList.add('dragging');
        card = dragCard({ label, x: down.clientX, y: down.clientY, scrollers: '#inspector, .ly', frame: (scrolled) => { if (scrolled) aim(); } });
      },
      onMove: (e) => { x = e.clientX; y = e.clientY; card.to(x, y); aim(); },
      onEnd: ({ event, moved, released }) => {
        row.classList.remove('dragging'); clear(); sortState.active = false;
        card?.drop(released && to !== null);
        if (event?.type === 'pointerup' && !moved) onClick?.(); // a quick tap too
        else if (released && moved && to !== null) onDrop(to);
      }
    });
  });
}
