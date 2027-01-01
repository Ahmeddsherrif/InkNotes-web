// Right-click menus: one renderer, and the menu for each place in the app.
export const Ctx = (() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props) => Object.assign(document.createElement(tag), props);
  const close = () => { const m = $('menu'); m.hidden = true; if (m.parentElement !== document.body) document.body.append(m); };
  // Menu icons, picked from the words of the label (first match wins).
  const ART = [
    [/trash/i, 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13'], [/pin/i, 'M9 4h6l-1 6 3 4H7l3-4zM12 14v6'], [/label/i, 'M4 12V4h8l8 8-8 8zM8 8h.01'],
    [/^open$/i, 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6'], [/^select$/i, 'M4 4h16v16H4zM8 12l3 3 5-6'], [/move up/i, 'M12 19V5M6 11l6-6 6 6'],
    [/move down/i, 'M12 5v14M6 13l6 6 6-6'], [/move to/i, 'M4 12h15M13 6l6 6-6 6'], [/onenote|\.one/i, 'M6 3h13v18H6zM9 16V8l6 8V8'],
    [/delete|remove|clear|forget/i, 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13'], [/undo/i, 'M9 5 4 10l5 5M4 10h10a6 6 0 0 1 0 12h-3'], [/redo/i, 'm15 5 5 5-5 5M20 10H10a6 6 0 0 0 0 12h3'],
    [/import|restore/i, 'M12 3v12m-5-5 5 5 5-5M4 20h16'], [/export|save|back up|send|png|pdf/i, 'M12 16V4M7 9l5-5 5 5M4 20h16'],
    [/notebook/i, 'M6 3h13v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM4 19a2 2 0 0 1 2-2h13'], [/section/i, 'M3 6h7l2 3h9v10H3z'],
    [/new|add/i, 'M12 5v14M5 12h14'], [/rename|text|edit/i, 'm4 20 1-5L16 4l4 4L9 19z'], [/copy|duplicate/i, 'M9 9h11v11H9zM5 15H4V4h11v1'], [/cut/i, 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm0 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8.500 7.500 20 18M8.500 16.500 20 6'],
    [/paste/i, 'M8 4H5v17h14V4h-3M9 2h6v4H9z'], [/settings|size|options/i, 'M4 7h10m4 0h2M4 17h4m4 0h8M14 4v6M8 14v6'], [/sync|replay/i, 'M20 8a8 8 0 0 0-14-2L4 9m0-5v5h5M4 16a8 8 0 0 0 14 2l2-3m0 5v-5h-5'],
    [/help/i, 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9 9a3 3 0 1 1 4 3q-1 .5-1 2m0 3v.5'], [/appearance/i, 'M20 14A8 8 0 1 1 10 4a7 7 0 0 0 10 10z'], [/zoom|find|%|actual/i, 'M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12zm5 11 6 6'],
    [/line|arrow|straight/i, 'M5 19 19 5m-8 0h8v8'], [/rect|shape/i, 'M4 6h16v12H4z'], [/ellipse/i, 'M12 5c5 0 9 3 9 7s-4 7-9 7-9-3-9-7 4-7 9-7z'], [/pen|highlight|eraser|lasso|select|pan/i, 'm4 20 4-1L20 7l-3-3L5 16z'],
    [/page|template|log/i, 'M6 3h8l4 4v14H6zM14 3v4h4'], [/./, 'M9 6l6 6-6 6']];
  const icon = (label, on) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${on ? 'm5 12 5 5 9-10' : ART.find(([r]) => r.test(label))[1]}"/></svg>`;
  // Entry: [heading] | [label, run, { key, off, on, danger }] | { colors, current, pick }
  function show(x, y, entries, host) {
    const m = $('menu');
    (host || document.body).append(m); // a menu inside an open dialog must live in that dialog
    const render = (e) => {
      if (e.colors) {
        const row = el('div', { className: 'ctx-colors' });
        row.append(...e.colors.map((c) => {
          const b = el('button', { type: 'button', title: c, className: c === e.current ? 'on' : '', onclick: () => { close(); e.pick(c); } });
          b.style.background = c; return b;
        }));
        return row;
      }
      const [label, run, o = {}] = e;
      if (!run) return el('h4', { textContent: label.trim(), className: label.trim() ? '' : 'line' });
      const b = el('button', { type: 'button', disabled: !!o.off, className: o.danger || /^(delete|remove|clear)/i.test(label) ? 'danger' : o.on ? 'on' : '', onclick: () => { close(); run(); } });
      b.innerHTML = icon(label, o.on);
      b.append(el('span', { textContent: label }), el('kbd', { textContent: o.key || '' }));
      return b;
    };
    m.replaceChildren(...entries.filter(Boolean).map(render));
    m.hidden = false;
    m.style.left = `${Math.max(4, Math.min(x, innerWidth - m.offsetWidth - 4))}px`;
    m.style.top = `${Math.max(4, Math.min(y, innerHeight - m.offsetHeight - 4))}px`;
  }
  $('menu').addEventListener('mousedown', (e) => e.preventDefault()); // keep the text box focused

  function field(t) {
    const from = t.selectionStart, to = t.selectionEnd, some = from !== to, secret = t.type === 'password';
    const edit = (cmd, text) => { t.focus(); document.execCommand(cmd, false, text); };
    return [['Edit'],
      ['Undo', () => edit('undo'), { key: 'Ctrl+Z' }], ['Redo', () => edit('redo'), { key: 'Ctrl+Y' }],
      ['Clipboard'],
      ['Cut', () => edit('cut'), { key: 'Ctrl+X', off: !some || secret || t.readOnly }],
      ['Copy', () => edit('copy'), { key: 'Ctrl+C', off: !some || secret }],
      ['Paste', async () => { const s = await navigator.clipboard.readText().catch(() => ''); if (s) edit('insertText', s); }, { key: 'Ctrl+V', off: t.readOnly }],
      ['Selection'],
      ['Select all', () => { t.focus(); t.select(); }, { key: 'Ctrl+A', off: !t.value }],
      ['Clear', () => { t.focus(); t.select(); edit('delete'); }, { off: !t.value || t.readOnly }]];
  }
  const press = (id) => () => $(id).click();
  function logs(t) {
    const row = t.closest('.logs-row'), box = row?.querySelector('input[type=checkbox]'), copy = row?.querySelector('.logs-row-copy');
    return [
      row && ['This line'], copy && ['Copy line', () => copy.click()], row && ['Expand or collapse', () => row.click()], box && ['Select line', () => box.click(), { on: box.checked }],
      ['Entries'], ['Fold all', press('logs-fold')], ['Unfold all', press('logs-unfold')], ['Follow new entries', press('logs-follow'), { on: $('logs-follow').classList.contains('on') }],
      ['Export'], ['Copy visible log', press('logs-copy')], ...['log', 'jsonl'].map((k) => [`Export as .${k}`, () => document.querySelector(`[data-log-export="${k}"]`).click()]),
      ['Log'], ['Full screen', press('logs-fullscreen')], ['Logging settings…', press('logs-wizard')], ['Clear log', press('logs-trash'), { danger: true }], ['Close log viewer', press('logs-close')]];
  }
  // Dialogs and panels: offer the actions of the card or row that was clicked.
  function nearby(t) {
    for (let n = t; n && n !== document.body; n = n.parentElement) {
      const list = [...n.querySelectorAll('button'), ...(n.tagName === 'BUTTON' ? [n] : [])].filter((b) => b.offsetParent && !b.closest('#menu'));
      if (list.length > 10) break;
      const out = list.map((b) => [(b.textContent.trim() || b.title || b.getAttribute('aria-label') || '').slice(0, 40), () => b.click(), { off: b.disabled }]).filter((e) => e[0]);
      if (out.length) return [['Actions'], ...out];
      if (n.tagName === 'DIALOG') break;
    }
    return [];
  }
  const api = { show, close, app: () => null };
  addEventListener('contextmenu', (e) => {
    const t = e.target, touch = e.pointerType === 'touch';
    if (t.closest('#menu')) return e.preventDefault();
    const input = t.closest('textarea, input:not([type=checkbox], [type=color], [type=file], [type=range])');
    const stage = t.closest('#stage');
    if (e.defaultPrevented && !stage) return; // this element already opened its own menu
    if (touch && (input || stage)) return;
    const picked = String(getSelection()).trim();
    let entries;
    if (input) entries = field(input);
    else {
      if (t.closest('#logs')) entries = logs(t);
      else if (t.closest('dialog, #lockscreen, #pop')) entries = nearby(t);
      else { entries = api.app(e) || nearby(t); if (!entries.length) return e.preventDefault(); }
      if (picked && !stage) entries = [['Selected text'], ['Copy', () => navigator.clipboard.writeText(picked)], ...entries];
      const dlg = t.closest('dialog');
      if (dlg) entries.push(['Window'], ['Close', () => dlg.close()]);
    }
    e.preventDefault();
    if (entries.length) show(e.clientX, e.clientY, entries, t.closest('dialog')); else close();
  });
  addEventListener('keydown', (e) => {
    const m = $('menu'); if (m.hidden) return;
    const items = [...m.querySelectorAll('button:not(:disabled)')], i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowDown') items[(i + 1) % items.length]?.focus();
    else if (e.key === 'ArrowUp') items[(i <= 0 ? items.length : i) - 1]?.focus();
    else return;
    e.preventDefault(); e.stopPropagation();
  }, true);
  addEventListener('resize', close);
  document.addEventListener('close', close, true); // a closing dialog takes its menu with it
  return api;
})();
