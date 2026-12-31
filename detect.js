// Detect objects: guess which loose ink belongs together, let the person correct the guess,
// then make one object and one sheet row for each.
const Detect = (() => {
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const NS = 'http://www.w3.org/2000/svg', LEVELS = [0.25, 0.45, 0.7, 1, 1.5, 2.2, 3.2];
  const stage = document.getElementById('stage');
  let state = null; // { page, groups: [{strokes, fixed}], picked: Set, level, history, svg, bar, frame, drag }

  const union = (strokes) => strokes.map(Ink.bounds).reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }));
  const size = (b) => Math.max(b.x1 - b.x0, b.y1 - b.y0);
  const gaps = (a, b) => [Math.max(0, Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1)), Math.max(0, Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1))];

  // Strokes side by side join into words, and words on one line join up; lines stay apart.
  // Dots and dashes join their nearest neighbour, underlines join the line above.
  function cluster(strokes, k) {
    if (!strokes.length) return [];
    const boxes = strokes.map(Ink.bounds), sizes = boxes.map(size).sort((a, b) => a - b);
    const unit = Math.max(24, Math.min(90, sizes[Math.floor(sizes.length / 2)]));
    const root = strokes.map((_, i) => i), find = (i) => (root[i] === i ? i : (root[i] = find(root[i])));
    const big = [], small = [];
    boxes.forEach((b, i) => (size(b) < unit * 0.35 ? small : big).push(i));
    for (let x = 0; x < big.length; x++) for (let y = x + 1; y < big.length; y++) {
      const [dx, dy] = gaps(boxes[big[x]], boxes[big[y]]);
      if (dx <= unit * 0.65 * k && dy <= unit * 0.14 * k) root[find(big[x])] = find(big[y]);
    }
    for (const i of small) {
      let best = -1, far = unit * 0.7 * k;
      for (const j of big) { const d = Math.hypot(...gaps(boxes[i], boxes[j])); if (d <= far) { far = d; best = j; } }
      if (best > -1) root[find(i)] = find(best); else big.push(i);
    }
    const out = new Map();
    strokes.forEach((s, i) => { const r = find(i); if (!out.has(r)) out.set(r, []); out.get(r).push(s); });
    return joinLines([...out.values()], unit, k).map((list) => ({ strokes: list }));
  }
  function joinLines(lists, unit, k) {
    const parts = lists.map((list) => ({ list, b: union(list) }));
    const height = (b) => b.y1 - b.y0, width = (b) => b.x1 - b.x0;
    const rule = (b) => height(b) < unit * 0.3 && width(b) > unit * 1.2;
    const belongs = (a, b) => {
      const [dx, dy] = gaps(a, b);
      if (rule(a) || rule(b)) {
        const [line, text] = rule(a) ? [a, b] : [b, a];
        const across = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
        return dy <= unit * 0.5 * k && line.y0 > (text.y0 + text.y1) / 2 && across > 0.5 * Math.min(width(a), width(b));
      }
      const low = Math.min(height(a), height(b)), overlap = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      return overlap > 0.5 * low && dx <= Math.max(unit, Math.min(low, 90)) * 1.3 * k;
    };
    // A joined line can reach its next neighbour, so repeat until nothing changes.
    for (let again = true; again;) {
      again = false;
      for (let x = 0; x < parts.length; x++) for (let y = parts.length - 1; y > x; y--) {
        if (!belongs(parts[x].b, parts[y].b)) continue;
        parts[x].list.push(...parts[y].list); parts[x].b = union(parts[x].list); parts.splice(y, 1); again = true;
      }
    }
    return parts.map((p) => p.list);
  }
  // Top to bottom, then left to right.
  function inOrder(groups) {
    return groups.map((g) => ({ g, b: union(g.strokes) })).sort((a, b) => {
      const overlap = Math.min(a.b.y1, b.b.y1) - Math.max(a.b.y0, b.b.y0);
      return overlap > 0.5 * Math.min(a.b.y1 - a.b.y0, b.b.y1 - b.b.y0) ? a.b.x0 - b.b.x0 : a.b.y0 + a.b.y1 - b.b.y0 - b.b.y1;
    }).map((x) => x.g);
  }

  function change(groups, picked = []) {
    state.history.push(state.groups);
    state.groups = inOrder(groups.filter((g) => g.strokes.length));
    state.picked = new Set(picked);
    paint(true);
  }
  // Gathers these strokes into one group, taking them out of any other.
  function gather(strokes) {
    if (!strokes.length) return;
    const taken = new Set(strokes), made = { strokes, fixed: true };
    change([...state.groups.map((g) => (g.strokes.some((s) => taken.has(s)) ? { ...g, strokes: g.strokes.filter((s) => !taken.has(s)) } : g)), made], [made]);
  }
  const merge = () => { if (state.picked.size > 1) gather([...state.picked].flatMap((g) => g.strokes)); };
  function split() {
    if (!state.picked.size) return;
    const parts = [...state.picked].flatMap((g) => {
      const smaller = cluster(g.strokes, LEVELS[state.level] * 0.35);
      return (smaller.length > 1 ? smaller : g.strokes.map((s) => ({ strokes: [s] }))).map((p) => ({ ...p, fixed: true }));
    });
    change([...state.groups.filter((g) => !state.picked.has(g)), ...parts]);
  }
  const drop = () => { if (state.picked.size) change(state.groups.filter((g) => !state.picked.has(g))); };
  function regroup(step) {
    const level = Math.max(0, Math.min(LEVELS.length - 1, state.level + step));
    if (level === state.level) return;
    state.level = level;
    const fixed = state.groups.filter((g) => g.fixed), free = state.groups.filter((g) => !g.fixed).flatMap((g) => g.strokes);
    change([...fixed, ...cluster(free, LEVELS[level])]);
  }
  function back() {
    const last = state.history.pop();
    if (last) { state.groups = last; state.picked = new Set(); paint(true); }
  }

  const shape = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  const screen = (b) => { const a = Ink.toScreen(b.x0, b.y0), c = Ink.toScreen(b.x1, b.y1); return { x: a.x - 6, y: a.y - 6, width: c.x - a.x + 12, height: c.y - a.y + 12 }; };
  function paint(force) {
    const origin = Ink.toScreen(0, 0), key = `${origin.x}|${origin.y}|${Ink.zoom}`;
    if (!force && key === state.key) return;
    state.key = key;
    const nodes = state.groups.flatMap((g, i) => {
      const r = screen(union(g.strokes)), on = state.picked.has(g), colour = on ? '#ffb020' : '#6c7cff';
      const label = shape('text', { x: r.x + 3, y: r.y - 3, fill: colour, 'font-size': 13, 'font-weight': 700 });
      label.textContent = i + 1;
      return [shape('rect', { ...r, rx: 8, fill: colour, 'fill-opacity': on ? 0.22 : 0.08, stroke: colour, 'stroke-width': on ? 2.5 : 1.5 }), label];
    });
    if (state.drag?.to && state.drag.path) {
      const points = state.drag.path.map((p) => { const q = Ink.toScreen(p.x, p.y); return `${q.x},${q.y}`; }).join(' ');
      nodes.push(shape('polygon', { points, fill: '#ffb020', 'fill-opacity': 0.08, stroke: '#ffb020', 'stroke-width': 1.5, 'stroke-dasharray': '6 4', 'stroke-linejoin': 'round' }));
    } else if (state.drag?.to) {
      const { from, to } = state.drag;
      nodes.push(shape('rect', { ...screen({ x0: Math.min(from.x, to.x), y0: Math.min(from.y, to.y), x1: Math.max(from.x, to.x), y1: Math.max(from.y, to.y) }), fill: 'none', stroke: '#ffb020', 'stroke-dasharray': '6 4' }));
    }
    state.svg.replaceChildren(...nodes);
    state.count.textContent = `${state.groups.length} object${state.groups.length === 1 ? '' : 's'}`;
    for (const b of state.needPick) b.disabled = !state.picked.size;
    state.needTwo.disabled = state.picked.size < 2;
  }

  const MODE = 'inknotes.detectMode';
  let mode = 'lasso';
  try { if (localStorage.getItem(MODE) === 'box') mode = 'box'; } catch { /* private mode */ }

  // Tap a box to pick it; drag anywhere to lasso or box what belongs together.
  function down(e) {
    e.preventDefault();
    if (e.button) return;
    state.svg.setPointerCapture(e.pointerId);
    const from = Ink.toWorld(e);
    state.drag = { from, x: e.clientX, y: e.clientY, path: mode === 'lasso' ? [from] : null };
  }
  function move(e) {
    const d = state.drag;
    if (!d) return;
    const at = Ink.toWorld(e);
    d.path?.push(at);
    if (!d.to && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8) return;
    d.to = at; paint(true);
  }
  function up() {
    const d = state.drag;
    if (!d) return;
    state.drag = null;
    const { from, to, path } = d;
    if (to) {
      const x0 = Math.min(from.x, to.x), x1 = Math.max(from.x, to.x), y0 = Math.min(from.y, to.y), y1 = Math.max(from.y, to.y);
      gather(state.groups.flatMap((g) => g.strokes).concat(state.loose()).filter((s, i, all) => all.indexOf(s) === i).filter((s) => {
        if (path) return Ink.lassoed(s, path);
        const b = Ink.bounds(s), x = (b.x0 + b.x1) / 2, y = (b.y0 + b.y1) / 2;
        return x >= x0 && x <= x1 && y >= y0 && y <= y1;
      }));
      return paint(true);
    }
    const slack = 6 / Ink.zoom;
    const hit = state.groups.map((g) => ({ g, b: union(g.strokes) }))
      .filter(({ b }) => from.x >= b.x0 - slack && from.x <= b.x1 + slack && from.y >= b.y0 - slack && from.y <= b.y1 + slack)
      .sort((a, b) => size(a.b) - size(b.b))[0]?.g;
    if (!hit) state.picked.clear(); else if (!state.picked.delete(hit)) state.picked.add(hit);
    paint(true);
  }

  // Deleting an object leaves its ink still pointing at it. That ink is free to be detected again.
  const objectIds = (page) => new Set(page.items.filter((s) => s.t === 'obj').map((s) => s.id));

  // One row for every object that has none, so each has somewhere to keep its metadata.
  function rowsFor(items, objects) {
    const out = [], linked = new Set(items.filter((s) => s.row).flatMap((s) => s.links || []));
    const sheet = items.find((s) => s.sheet), cols = ObjectNode.columns(sheet);
    const nameCol = cols.find((c) => c.name.toLowerCase() === 'name' && !ObjectNode.SINGLE[c.type]);
    let n = Math.max(0, ...items.filter((s) => s.row).map((s) => s.n || 0));
    for (const obj of objects) {
      if (linked.has(obj.id)) continue;
      out.push({ id: uid(), t: 'obj', row: 1, n: ++n, f: nameCol && obj.name ? { [nameCol.name]: obj.name } : {}, links: [obj.id] });
    }
    if (out.length && !sheet) out.unshift({ id: uid(), t: 'obj', sheet: 1, cols });
    return out;
  }
  function accept() {
    const { page, groups } = state;
    close();
    if (Ink.page !== page) return;
    const there = new Set(page.items);
    const old = page.items.filter((s) => s.t === 'obj' && !s.row && !s.sheet && page.items.some((x) => x.o === s.id));
    let n = old.length;
    const live = objectIds(page);
    const made = groups.map((g) => ({ strokes: g.strokes.filter((s) => there.has(s) && !live.has(s.o)) })).filter((g) => g.strokes.length)
      .map((g) => ({ ...g, obj: { id: uid(), t: 'obj', name: `Object ${++n}`, cat: '', tags: '', label: '', created: Date.now() + n } }));
    Ink.makeObjects(made, rowsFor(page.items, [...old, ...made.map((m) => m.obj)]));
    Log.audit('Detected objects');
    ObjectPanel.reveal();
    ObjectPanel.refresh(true);
  }

  function keys(e) {
    const act = e.key === 'Escape' ? close : e.key === 'Enter' ? accept : e.key === 'Delete' || e.key === 'Backspace' ? drop : (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' ? back : null;
    e.stopImmediatePropagation();
    if (act) { e.preventDefault(); act(); }
  }
  function close() {
    if (!state) return;
    cancelAnimationFrame(state.frame); state.svg.remove(); state.bar.remove();
    removeEventListener('keydown', keys, true);
    state = null;
  }
  function start() {
    if (state) return;
    if (Sheet.isOpen) document.querySelector('[data-rtab="draw"]').click();
    const page = Ink.page;
    if (!page) return;
    Ink.finishText();
    const loose = () => { const live = objectIds(page); return page.items.filter((s) => s.t !== 'obj' && !live.has(s.o)); };
    if (!loose().length) {
      // Nothing new to detect: make sure existing objects have rows.
      const objects = page.items.filter((s) => s.t === 'obj' && !s.row && !s.sheet && page.items.some((x) => x.o === s.id));
      const rows = rowsFor(page.items, objects);
      if (rows.length) Ink.addItems(rows);
      ObjectPanel.reveal();
      // Say why no review bar opened.
      const dlg = document.getElementById('dlg');
      dlg.querySelector('p').textContent = page.items.some((s) => s.t !== 'obj') ? 'Nothing new to detect: all visible ink is already in objects.' : 'Nothing to detect: this page has no ink yet.';
      dlg.querySelector('input').hidden = true;
      if (!dlg.open) dlg.showModal();
      return;
    }
    const svg = shape('svg', {});
    svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:3;touch-action:none;cursor:crosshair';
    const button = (text, run, className = '', title = '') => el('button', { type: 'button', textContent: text, onclick: run, className, title });
    const two = button('Merge', merge, '', 'Join the picked boxes'), cut = button('Split', split), remove = button('Not an object', drop);
    const count = el('strong');
    const modes = ['lasso', 'box'].map((m) => button(m === 'lasso' ? 'Lasso' : 'Box', () => setMode(m), '', `Drag to ${m} ink together`));
    const setMode = (m) => {
      mode = m;
      try { localStorage.setItem(MODE, m); } catch { /* private mode */ }
      modes.forEach((b, i) => { const on = m === ['lasso', 'box'][i]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    };
    setMode(mode);
    const bar = el('div', { id: 'detectBar', className: 'float' },
      el('small', { textContent: 'Tap boxes to pick. Drag around ink to group it.' }),
      el('div', { className: 'seg-mode' }, ...modes),
      el('div', {}, count, button('Group less', () => regroup(-1)), button('Group more', () => regroup(1)), two, cut, remove,
        button('Undo', back), button('Cancel', close), button('OK', accept, 'primary')));
    state = { page, loose, groups: inOrder(cluster(loose(), 1)), picked: new Set(), level: LEVELS.indexOf(1), history: [], svg, bar, count, needPick: [cut, remove], needTwo: two };
    svg.onpointerdown = down; svg.onpointermove = move; svg.onpointerup = up; svg.onpointercancel = () => { state.drag = null; paint(true); };
    // Keep the pen from drawing underneath. The wheel still reaches the page, so it scrolls and zooms.
    for (const name of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'contextmenu']) svg.addEventListener(name, (e) => e.stopPropagation());
    stage.append(svg);
    document.body.append(bar);
    addEventListener('keydown', keys, true);
    const tick = () => {
      if (!state) return;
      if (Ink.page !== state.page) return close(); // another page was opened
      paint(); state.frame = requestAnimationFrame(tick);
    };
    paint(true); tick();
  }
  return { start, rowsFor };
})();
// A mouse wheel scrolls the toolbar row sideways when it does not fit.
for (const row of document.querySelectorAll('.rrow')) row.addEventListener('wheel', (e) => {
  if (e.ctrlKey || row.scrollWidth <= row.clientWidth) return;
  e.preventDefault(); row.scrollLeft += e.deltaX || e.deltaY;
}, { passive: false });
