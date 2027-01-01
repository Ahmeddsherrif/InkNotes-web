// A sheet that always fits its width: a title, a heading row, grouped rows and an add row at the bottom.
// Columns share the room there is. Dragging a divider moves space between its two neighbours only, so the
// table can never grow past its container. Widths are kept on this device.
const el = (tag, className = '', ...kids) => { const e = Object.assign(document.createElement(tag), { className }); e.append(...kids.filter(Boolean)); return e; };

// columns: [{ id, label, weight, min }] share the width; [{ id, label, width }] stay fixed
export function DataGrid({ storage, columns }) {
  const name = el('h2'), count = el('small'), hint = el('p', 'dg-hint');
  const select = el('div', 'dg-cell dg-check'), body = el('div', 'dg-body'), foot = el('div', 'dg-line dg-add');
  const flex = columns.filter((c) => c.weight);
  let weights = {};
  const apply = () => root.style.setProperty('--cols', columns.map((c) => (c.width ? `${c.width}px` : `minmax(min(${c.min}px, 17cqw), ${weights[c.id] || c.weight}fr)`)).join(' '));
  const save = () => { try { localStorage.setItem(storage, JSON.stringify(weights)); } catch { /* not kept */ } };

  const heads = columns.map((c) => el('div', `dg-cell dg-c-${c.id}`, Object.assign(el('span'), { textContent: c.label })));
  // moves `by` pixels from the column after the divider to the one before it
  function shift(i, by, from = flex.map((c) => heads[columns.indexOf(c)].getBoundingClientRect().width)) {
    const a = flex[i], b = flex[i + 1], d = Math.max(Math.min(0, a.min - from[i]), Math.min(by, Math.max(0, from[i + 1] - b.min)));
    flex.forEach((c, n) => { weights[c.id] = Math.round(from[n] + (n === i ? d : n === i + 1 ? -d : 0)); });
    apply();
  }
  flex.slice(0, -1).forEach((c, i) => {
    const grip = el('i', 'dg-grip');
    Object.assign(grip, { tabIndex: 0, title: 'Drag to resize, double-click to reset', ondblclick: () => { weights = {}; apply(); save(); } });
    grip.setAttribute('role', 'separator'); grip.setAttribute('aria-label', `Resize ${c.label}`);
    grip.onpointerdown = (e) => {
      e.preventDefault();
      const x = e.clientX, from = flex.map((f) => heads[columns.indexOf(f)].getBoundingClientRect().width);
      grip.setPointerCapture(e.pointerId); grip.classList.add('on');
      grip.onpointermove = (m) => shift(i, m.clientX - x, from);
      grip.onlostpointercapture = () => { grip.onpointermove = null; grip.classList.remove('on'); save(); };
    };
    grip.onkeydown = (e) => {
      const by = e.key === 'ArrowLeft' ? -16 : e.key === 'ArrowRight' ? 16 : 0;
      if (by) { e.preventDefault(); shift(i, by); save(); }
    };
    heads[columns.indexOf(c)].append(grip);
  });

  const scroller = el('div', 'dg-scroll', el('div', 'dg-line dg-head', select, ...heads, el('div', 'dg-cell')), body, foot);
  const root = el('div', 'dg', el('header', 'dg-title', name, count, hint), scroller);
  try { weights = JSON.parse(localStorage.getItem(storage)) || {}; } catch { weights = {}; }
  apply();

  // cells: [check, ...one per column, end]; each is a node, a list of nodes or nothing
  const fill = (line, cells) => {
    const kinds = ['dg-check', ...columns.map((c) => `dg-c-${c.id}`), 'dg-end'];
    line.append(...cells.map((kids, i) => el('div', `dg-cell ${kinds[i]}`, ...[kids].flat())));
    return line;
  };

  return {
    el: root, scroller, body, select, foot,
    row: (line, cells) => { line.classList.add('dg-line'); return fill(line, cells); },
    add: (cells) => fill(foot, cells),
    title(text, n, tip) { name.textContent = text; count.textContent = String(n); hint.textContent = tip; }
  };
}
