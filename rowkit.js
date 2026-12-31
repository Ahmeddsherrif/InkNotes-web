// Row behaviour shared by the sidebar's pages and objects: the quick icon tray and the row menu gesture.
const RowKit = (() => {
  function button(icon, title, cls, run) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = `dots ${cls}`; b.title = title; b.setAttribute('aria-label', title); b.innerHTML = Icons.svg(icon);
    b.onclick = (e) => { e.stopPropagation(); run(b.getBoundingClientRect()); };
    b.ondblclick = (e) => e.stopPropagation();
    return b;
  }
  // Pin, move, duplicate, trash: the same order and look on every row. Leave a handler out to hide its button.
  function tray({ noun, pinned, pin, move, copy, trash }) {
    const bar = document.createElement('div'); bar.className = 'tray';
    bar.append(...[
      pin && button('pin', `${pinned ? 'Unpin' : 'Pin'} ${noun}`, pinned ? 'on' : '', pin),
      move && button('folder', `Move ${noun}`, '', move),
      copy && button('copy', `Duplicate ${noun}`, '', copy),
      trash && button('trash', trash.title, 'del', trash.run)
    ].filter(Boolean));
    return bar;
  }
  // Right-click, or a finger held still (iPad sends no contextmenu of its own).
  function menuGesture(el, open) {
    let timer = 0, held = false, x = 0, y = 0;
    const stop = () => clearTimeout(timer);
    el.addEventListener('pointerdown', (e) => {
      stop(); held = false;
      if (e.pointerType === 'mouse' || e.target.closest('button, input')) return;
      x = e.clientX; y = e.clientY;
      timer = setTimeout(() => { held = true; open(x, y); }, 500);
    });
    el.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - x, e.clientY - y) > 8) stop(); });
    for (const name of ['pointerup', 'pointercancel']) el.addEventListener(name, stop);
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); stop(); if (!held) open(e.clientX, e.clientY); });
    el.addEventListener('click', (e) => { if (held) { held = false; e.stopImmediatePropagation(); } }, true);
  }
  return { tray, menuGesture };
})();
