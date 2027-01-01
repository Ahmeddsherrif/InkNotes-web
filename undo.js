// Bottom-left "Undo" toasts. run() may return false to say it could not undo yet, which keeps the toast.
export const Undo = (() => {
  let box;
  function show(text, run) {
    if (!box) { box = document.createElement('div'); box.id = 'undoBox'; box.setAttribute('role', 'status'); }
    // A modal dialog makes everything outside it unclickable, so the toasts live inside it while it is open.
    const dlg = [...document.querySelectorAll('dialog[open]')].pop(), host = dlg || document.fullscreenElement || document.body;
    if (box.parentNode !== host) host.append(box);
    dlg?.addEventListener('close', () => document.body.append(box), { once: true });
    const t = document.createElement('div'), label = document.createElement('span'), b = document.createElement('button'), x = document.createElement('button');
    let timer;
    const wait = () => { timer = setTimeout(() => t.remove(), 7000); };
    label.textContent = text; b.type = x.type = 'button'; b.textContent = 'Undo'; x.textContent = '×'; x.className = 'x'; x.title = 'Dismiss';
    b.onclick = async () => { b.disabled = true; clearTimeout(timer); if ((await run()) === false) { b.disabled = false; wait(); } else t.remove(); };
    x.onclick = () => t.remove();
    t.onpointerenter = () => clearTimeout(timer); t.onpointerleave = () => { clearTimeout(timer); wait(); };
    for (const type of ['pointerdown', 'keydown']) t.addEventListener(type, (e) => e.stopPropagation());
    t.append(label, b, x); box.append(t); wait();
    while (box.children.length > 3) box.firstChild.remove();
  }
  return { show };
})();
