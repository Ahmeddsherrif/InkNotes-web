// Editors for a page's title, date and time, opened by double-tapping them on the page.
export const HeaderEdit = (() => {
  let current = null; // { node, done }
  const make = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const button = (text, cls, run) => { const b = make('button', cls, text); b.type = 'button'; b.onclick = run; return b; };
  function close(save = true) {
    if (!current) return;
    const { node, done } = current; current = null;
    if (save) done?.();
    node.remove();
  }
  function show(node, box, done) {
    current = { node, done };
    document.body.append(node);
  }
  const fit = (node, box) => {
    node.style.left = `${Math.max(8, Math.min(box.left, innerWidth - node.offsetWidth - 8))}px`;
    node.style.top = `${Math.max(8, Math.min(box.top + box.height + 6, innerHeight - node.offsetHeight - 8))}px`;
  };

  function title(box, page, set) {
    const input = make('input', 'hd-title');
    input.value = page.title; input.maxLength = 200; input.setAttribute('aria-label', 'Page name');
    Object.assign(input.style, { left: `${Math.max(4, box.left)}px`, top: `${box.top}px`, width: `${Math.min(Math.max(box.width, 240), innerWidth - Math.max(4, box.left) - 8)}px`, height: `${Math.max(32, box.height)}px`, fontSize: `${Math.max(16, 26 * box.zoom)}px` });
    show(input, box, () => { const v = input.value.trim(); if (v) set('title', v); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); close(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(false); }
    });
    input.addEventListener('blur', () => { if (current?.node === input) close(); });
    input.focus({ preventScroll: true }); input.select();
  }

  function date(box, page, set) {
    const pop = make('div', 'hd-pop');
    let value = new Date(page.created);
    let month = new Date(value.getFullYear(), value.getMonth(), 1);
    const pick = (y, m, d) => { const next = new Date(value); next.setFullYear(y, m, d); set('created', next.getTime()); close(); };
    const draw = () => {
      const y = month.getFullYear(), m = month.getMonth(), today = new Date();
      const go = (by) => { month = new Date(y, m + by, 1); draw(); };
      const head = make('div', 'hd-head');
      head.append(button('\u2039', '', () => go(-1)), make('b', '', month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })), button('\u203a', '', () => go(1)));
      const days = make('div', 'hd-days');
      for (const d of ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']) days.append(make('small', '', d));
      for (let i = 0; i < month.getDay(); i++) days.append(make('span'));
      const same = (a, d) => a.getFullYear() === y && a.getMonth() === m && a.getDate() === d;
      for (let d = 1, n = new Date(y, m + 1, 0).getDate(); d <= n; d++) days.append(button(d, same(value, d) ? 'on' : same(today, d) ? 'today' : '', () => pick(y, m, d)));
      const foot = make('div', 'hd-foot');
      foot.append(button('Now', '', () => { const t = new Date(); pick(t.getFullYear(), t.getMonth(), t.getDate()); }), button('Close', '', () => close()));
      pop.replaceChildren(head, days, foot);
    };
    draw(); show(pop, box); fit(pop, box);
  }

  function time(box, page, set) {
    const pop = make('div', 'hd-pop');
    const value = new Date(page.created);
    const head = make('div', 'hd-head'), label = make('b'), cols = make('div', 'hd-cols');
    head.append(label);
    const two = (n) => String(n).padStart(2, '0');
    const parts = [
      { list: Array.from({ length: 12 }, (_, i) => i + 1), text: String, get: () => value.getHours() % 12 || 12, put: (h) => value.setHours((h % 12) + (value.getHours() >= 12 ? 12 : 0)) },
      { list: Array.from({ length: 60 }, (_, i) => i), text: two, get: () => value.getMinutes(), put: (n) => value.setMinutes(n) },
      { list: [0, 1], text: (p) => (p ? 'PM' : 'AM'), get: () => (value.getHours() >= 12 ? 1 : 0), put: (p) => value.setHours((value.getHours() % 12) + p * 12) }
    ];
    const mark = () => {
      label.textContent = value.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      parts.forEach((p) => p.buttons.forEach(([v, b]) => b.classList.toggle('on', v === p.get())));
    };
    for (const p of parts) {
      const col = make('div');
      p.buttons = p.list.map((v) => [v, button(p.text(v), '', () => { p.put(v); mark(); })]);
      col.append(...p.buttons.map(([, b]) => b)); cols.append(col);
    }
    const foot = make('div', 'hd-foot');
    foot.append(button('Now', '', () => { const t = new Date(); value.setHours(t.getHours(), t.getMinutes(), t.getSeconds()); set('created', value.getTime()); close(false); }), button('Done', '', () => close()));
    pop.append(head, cols, foot);
    // Tapping outside keeps the chosen time too.
    show(pop, box, () => { if (value.getTime() !== page.created) set('created', value.getTime()); });
    fit(pop, box); mark();
    for (const col of cols.children) { const on = col.querySelector('.on'); col.scrollTop = on.offsetTop - col.offsetTop - (col.clientHeight - on.offsetHeight) / 2; }
  }

  // A press outside closes the editor, and does nothing else on the page.
  addEventListener('pointerdown', (e) => {
    if (!current || current.node.contains(e.target)) return;
    if (e.target.closest('#stage')) { e.preventDefault(); e.stopPropagation(); }
    close();
  }, true);
  addEventListener('keydown', (e) => { if (current && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(false); } }, true);

  return {
    open(kind, box, page, set) { close(); ({ title, date, time })[kind](box, page, set); },
    close
  };
})();
