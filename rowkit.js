import { Icons } from './icons.js';
// Row behaviour shared by the sidebar's pages and objects: the quick icon tray.
export const RowKit = (() => {
  function button(icon, title, cls, run) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = `dots ${cls}`; b.title = title; b.setAttribute('aria-label', title); b.innerHTML = Icons.svg(icon);
    b.onclick = (e) => { e.stopPropagation(); run(b.getBoundingClientRect()); };
    b.ondblclick = (e) => e.stopPropagation();
    return b;
  }
  // Pin, move, duplicate, trash: the same order and look on every row. Leave a handler out to hide its button.
  function tray({ noun, pinned, pin, move, copy, unlink, trash }) {
    const bar = document.createElement('div'); bar.className = 'tray';
    bar.append(...[
      pin && button('pin', `${pinned ? 'Unpin' : 'Pin'} ${noun}`, pinned ? 'on' : '', pin),
      move && button('folder', `Move ${noun}`, '', move),
      copy && button('copy', `Duplicate ${noun}`, '', copy),
      unlink && button('ungroup', unlink.title, '', unlink.run),
      trash && button('trash', trash.title, 'del', trash.run)
    ].filter(Boolean));
    return bar;
  }
  return { tray };
})();
