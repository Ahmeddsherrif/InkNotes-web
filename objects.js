// The open page's objects: a plain list in the sidebar, and their commands on the Objects ribbon tab.
const ObjectPanel = (() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  const COLOURS = { Red: '#e5675f', Orange: '#e8711a', Yellow: '#d9b21f', Green: '#3fb37f', Blue: '#4f8cff', Purple: '#a071e8' };
  const PREF = 'inknotes.objectPanel';
  const phone = () => innerWidth <= 600;
  let listed = [];
  let host = null, open = false, bar = null, active = '', pageId = null, seen = '', timer = 0, faded = false;

  const thumb = (strokes) => HoverPreview.attach(draw2d(strokes, 200, 72, 6, 2), () => draw2d(strokes, 1440, 960, 72, 6));
  function draw2d(strokes, width, height, pad, zoom) {
    const c = el('canvas', { width, height, ariaLabel: 'Show on page' }), g = c.getContext('2d');
    const all = strokes.map(Ink.bounds), x0 = Math.min(...all.map((b) => b.x0)), y0 = Math.min(...all.map((b) => b.y0));
    const w = Math.max(...all.map((b) => b.x1)) - x0, h = Math.max(...all.map((b) => b.y1)) - y0;
    const k = Math.min(zoom, (width - 2 * pad) / (w || 1), (height - 2 * pad) / (h || 1));
    const centre = width > 200; // the preview is centred; thumbnails stay top left
    g.setTransform(k, 0, 0, k, (centre ? (width - w * k) / 2 : pad) - x0 * k, (centre ? (height - h * k) / 2 : pad) - y0 * k); g.lineCap = g.lineJoin = 'round';
    for (let s of strokes) {
      if (s.p) s = Ink.smooth(s);
      g.strokeStyle = g.fillStyle = s.c === '#1b1b1f' ? '#f2f2f2' : s.c === 'rainbow' ? '#c7a6f0' : s.c;
      if (!s.p) { g.font = `${s.size}px sans-serif`; g.textBaseline = 'top'; s.s.split('\n').forEach((l, i) => g.fillText(l, s.x, s.y + i * s.size * 1.3)); continue; }
      g.globalAlpha = s.t === 'hl' ? 0.35 : 1; g.lineWidth = Math.max(s.w, 1.2 / k);
      g.beginPath(); g.moveTo(s.p[0], s.p[1]);
      for (let i = 0; i < s.p.length; i += 3) g.lineTo(s.p[i] + 0.1, s.p[i + 1]);
      g.stroke(); g.globalAlpha = 1;
    }
    return c;
  }
  const valuesOf = (o) => ({ category: o.cat ? [o.cat] : [], label: Meta.split(o.tags), colour: o.label ? [o.label] : [] });
  function objects() {
    const items = host.page()?.items || [];
    return items.filter((s) => s.t === 'obj').map((obj) => ({ obj, strokes: items.filter((s) => s.o === obj.id) })).filter((r) => r.strokes.length);
  }
  const change = (obj, changes) => { const now = objects().find((r) => r.obj.id === obj.id)?.obj; if (now) host.save({ ...now, ...changes }); };
  async function rename(obj) {
    const name = await InlineRename($('objList').querySelector(`[data-id="${CSS.escape(obj.id)}"] .obj-text > span`), obj.name || '');
    if (name !== null) change(obj, { name });
  }
  const pickCategory = (obj) => Meta.pick({ kind: 'category', title: `Category for ${obj.name || 'object'}`, selected: valuesOf(obj).category, onChange: ([v]) => change(obj, { cat: v || '' }) });
  const pickLabels = (obj) => Meta.pick({ title: `Labels for ${obj.name || 'object'}`, selected: Meta.split(obj.tags), onChange: (v) => change(obj, { tags: Meta.join(v) }) });
  function show(obj) {
    active = obj.id; host.show(obj.id);
    if (phone()) document.body.classList.add('nonav');
    refresh(true);
  }
  const hide = (ids) => { for (const { obj } of objects()) { const v = ids(obj) ? 1 : 0; if (!!obj.hide !== !!v) host.save({ ...obj, hide: v }); } refresh(true); };
  const only = (obj) => hide((o) => o.id !== obj.id && !obj.links?.includes(o.id));
  // One object exports as one node; several as a list of nodes.
  function exportObjects(ids) {
    const list = objects().map((r) => r.obj).filter((o) => ids.includes(o.id));
    if (!list.length) return host.ask('This page has no objects to export.', null);
    const name = (list.length === 1 && list[0].name.replace(/[^\p{L}\p{N} _-]/gu, '').trim()) || (list.length === 1 ? 'object' : 'objects');
    host.deliver(new Blob([JSON.stringify(ObjectNode.file(list, host.page().items))], { type: 'application/json' }), `${name}.inkobject.json`);
  }
  async function importObjects(file) {
    const page = pageId;
    try {
      const data = JSON.parse(await file.text());
      if (!host.page() || host.pageId() !== page) return;
      host.add(ObjectNode.unpack(data, host.page().items, host.uid));
      refresh(true);
    } catch (err) { host.ask(`Could not import: ${err.message}`, null); }
  }
  const picker = el('input', { type: 'file', accept: '.json,application/json', hidden: true });
  picker.onchange = () => { if (picker.files[0]) importObjects(picker.files[0]); picker.value = ''; };
  // A copy of the object and its ink, set slightly aside so both can be seen.
  function duplicate(obj, by = 24) {
    const found = objects().find((r) => r.obj.id === obj.id);
    if (!found) return;
    const id = host.uid();
    const ink = found.strokes.map(({ box, ...s }) => ({ ...s, id: host.uid(), o: id,
      ...(s.p ? { p: s.p.map((v, i) => (i % 3 < 2 ? v + by : v)) } : { x: s.x + by, y: s.y + by }) }));
    host.add([{ ...found.obj, id, pin: 0, name: found.obj.name ? `${found.obj.name} copy` : '', created: Date.now() }, ...ink]);
    refresh(true);
  }
  const picked = () => host.picked();
  const remove = (ids) => { host.dropMany(ids); refresh(true); };
  function bulkItems(ids, x, y) {
    const found = () => objects().filter((r) => ids.includes(r.obj.id));
    const each = (changes) => () => { for (const { obj } of found()) change(obj, changes(obj)); refresh(true); };
    const labels = () => {
      let shared = found().map((r) => Meta.split(r.obj.tags)).reduce((all, mine) => all.filter((l) => mine.includes(l)));
      Meta.pick({ title: `Labels for ${ids.length} objects`, selected: shared, onChange: (next) => {
        const gone = shared.filter((l) => !next.includes(l));
        each((o) => ({ tags: Meta.join([...new Set([...Meta.split(o.tags).filter((l) => !gone.includes(l)), ...next])]) }))();
        shared = [...next];
      } });
    };
    return [['Move to…', () => host.move(ids, x, y)], ['Duplicate', () => { for (const { obj } of found()) duplicate(obj); host.clearPicked(); }],
      ['Copy names', () => navigator.clipboard.writeText(found().map((r) => r.obj.name || 'Unnamed object').join('\n'))],
      ['Labels…', labels], ['Pin objects', each(() => ({ pin: 1 }))], ['Unpin objects', each(() => ({ pin: 0 }))],
      ['Show only these', () => hide((o) => !ids.includes(o.id))], ['Export objects', () => exportObjects(ids)]];
  }
  // Actions use the picked objects, or every listed one when none is picked. The order is the list's.
  const targets = () => { const chosen = listed.filter((r) => picked().has(r.obj.id)); return chosen.length ? chosen : listed; };
  const extent = (strokes) => strokes.map(Ink.bounds).reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }));
  function boxed() {
    const list = targets().filter((r) => !r.obj.hide).map((r) => ({ ...r, b: extent(r.strokes) }));
    if (list.length > 1) return list;
    host.ask('This needs at least two visible objects.', null);
    return null;
  }
  // at: 0 = left or top, 0.5 = centre, 1 = right or bottom.
  function align(axis, at) {
    const list = boxed();
    if (!list) return;
    const all = extent(list.flatMap((r) => r.strokes)), point = (b) => b[`${axis}0`] + (b[`${axis}1`] - b[`${axis}0`]) * at;
    Ink.moveStrokes(list.map((r) => { const d = point(all) - point(r.b); return { strokes: r.strokes, dx: axis === 'x' ? d : 0, dy: axis === 'y' ? d : 0 }; }).filter((m) => m.dx || m.dy));
    refresh(true);
  }
  // Lays the objects out down the page, one under the other.
  function stack() {
    const list = boxed();
    if (!list) return;
    let y = Math.min(...list.map((r) => r.b.y0));
    Ink.moveStrokes(list.map((r) => { const dy = y - r.b.y0; y += r.b.y1 - r.b.y0 + 24; return { strokes: r.strokes, dx: 0, dy }; }));
    refresh(true);
  }
  const SVG = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const GLYPH = {
    detect: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><rect x="8.5" y="8.5" width="7" height="7" rx="1.5"/>',
    add: '<path d="M12 5v14M5 12h14"/>',
    left: '<path d="M4 4v16"/><rect x="7" y="6" width="13" height="4" rx="1"/><rect x="7" y="14" width="8" height="4" rx="1"/>',
    center: '<path d="M12 3v3M12 10v4M12 18v3"/><rect x="4" y="6" width="16" height="4" rx="1"/><rect x="7" y="14" width="10" height="4" rx="1"/>',
    right: '<path d="M20 4v16"/><rect x="4" y="6" width="13" height="4" rx="1"/><rect x="9" y="14" width="8" height="4" rx="1"/>',
    top: '<path d="M4 4h16"/><rect x="6" y="7" width="4" height="13" rx="1"/><rect x="14" y="7" width="4" height="8" rx="1"/>',
    middle: '<path d="M3 12h3M10 12h4M18 12h3"/><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="7" width="4" height="10" rx="1"/>',
    bottom: '<path d="M4 20h16"/><rect x="6" y="4" width="4" height="13" rx="1"/><rect x="14" y="9" width="4" height="8" rx="1"/>',
    stack: '<rect x="5" y="4" width="14" height="6" rx="1.5"/><rect x="5" y="14" width="14" height="6" rx="1.5"/>',
    isolate: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/>',
    import: '<path d="M12 3v11m-4.5-4.5L12 14l4.5-4.5M5 16v3a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3"/>',
    export: '<path d="M12 15V4m-4.5 4.5L12 4l4.5 4.5M5 16v3a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3"/>',
    labels: '<path d="M4 12V4h8l8 8-8 8z"/><circle cx="8.5" cy="8.5" r="1.2"/>'
  };
  // Fills the Objects ribbon tab.
  function ribbon() {
    const act = (text, title, run, { icon, className = '', only = false, id = '' } = {}) => {
      const b = el('button', { type: 'button', title, onclick: run, id, className: `${className}${only ? ' ico-only' : ''}`,
        innerHTML: (icon ? SVG(GLYPH[icon]) : '') + (only ? '' : `<span>${text}</span>`) });
      b.setAttribute('aria-label', title);
      return b;
    };
    const seg = (label, ...kids) => { const e = el('div', { className: 'seg' }, ...kids); e.setAttribute('role', 'group'); e.setAttribute('aria-label', label); return e; };
    const all = () => objects().map((r) => r.obj.id);
    // One button: isolates the picked objects, and brings everything back when some are hidden.
    const isolate = () => {
      if (objects().some((r) => r.obj.hide)) return hide(() => false);
      if (!picked().size) return host.ask('Pick objects first: Ctrl or Shift + click them in the list.', null);
      const ids = new Set(picked()); hide((o) => !ids.has(o.id));
    };
    const tags = seg('Name tags on the page', el('small', { textContent: 'Tags' }),
      el('div', { className: 'obj-modes' }, ...[['off', 'Off', 'Hide name tags'], ['compact', 'Compact', 'Short name tags (numbers for unnamed objects)'], ['full', 'Full', 'Full name tags']].map(([mode, text, title]) => {
        const b = act(text, title, () => { Ink.setTagMode(mode); markTags(); });
        b.dataset.mode = mode;
        return b;
      })));
    document.querySelector('.rrow[data-tab="objects"]').append(
      seg('Create',
        act('Detect', 'Detect objects, then correct them', () => { if (phone()) setOpen(false); Detect.start(); }, { icon: 'detect', className: 'primary' }),
        act('New object', 'Make an object from the selection, or lasso some ink', () => { if (phone()) document.body.classList.add('nonav'); host.make(); }, { icon: 'add', only: true })),
      seg('Arrange',
        ...[['left', 'x', 0, 'Align left'], ['center', 'x', 0.5, 'Align centre'], ['right', 'x', 1, 'Align right'], ['top', 'y', 0, 'Align top'], ['middle', 'y', 0.5, 'Align middle'], ['bottom', 'y', 1, 'Align bottom']]
          .map(([icon, axis, at, title]) => act(title, title, () => align(axis, at), { icon, only: true })),
        act('Stack', 'Stack down the page in list order', stack, { icon: 'stack', only: true })),
      tags,
      seg('Visibility', act('Show only picked', 'Show only picked', isolate, { icon: 'isolate', only: true, id: 'objIsolate' })),
      seg('Manage',
        act('Import', 'Import objects', () => picker.click(), { icon: 'import', only: true }),
        act('Export', 'Export the picked objects, or all of them', () => exportObjects(picked().size ? [...picked()] : all()), { icon: 'export', only: true }),
        act('Labels', 'Manage labels', () => document.querySelector('[data-rtab="manager"]').click(), { icon: 'labels', only: true })),
      seg('Picked', act('', 'Clear the picked objects', () => host.clearPicked(), { id: 'objUnpick', className: 'obj-picked' })));
    markTags();
  }
  function markTags() {
    for (const b of document.querySelectorAll('.obj-modes button')) { const on = b.dataset.mode === Ink.tagMode; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  }
  function tally() {
    if (!host || !$('objUnpick')) return;
    const n = listed.filter((r) => picked().has(r.obj.id)).length;
    $('objUnpick').querySelector('span').textContent = `${n} picked ✕`;
    $('objUnpick').parentElement.hidden = !n;
    const hidden = objects().some((r) => r.obj.hide), b = $('objIsolate'), title = hidden ? 'Show all objects' : 'Show only picked';
    b.title = title; b.setAttribute('aria-label', title); b.classList.toggle('on', hidden);
  }
  // Moving a picked object takes the other picked ones with it.
  const moving = (obj) => (picked().has(obj.id) ? [...picked()] : [obj.id]);
  function menu(id, x, y) {
    const obj = objects().find((r) => r.obj.id === id)?.obj;
    if (!obj) return;
    Ctx.show(x, y, [[obj.name || 'Object'], ['Show on page', () => show(obj)], ['Select', () => host.select(obj.id)], ['Show only this', () => only(obj)], ['Show all', () => hide(() => false)], ['Rename', () => rename(obj)], ['Move to…', () => host.move(moving(obj), x, y)], ['Export object', () => exportObjects([obj.id])], ['Category…', () => pickCategory(obj)], ['Labels…', () => pickLabels(obj)],
      ['Colour'], { colors: Object.values(COLOURS), current: COLOURS[obj.label], pick: (hex) => change(obj, { label: Object.keys(COLOURS).find((n) => COLOURS[n] === hex) }) },
      obj.label ? ['No colour', () => change(obj, { label: '' })] : null,
      ['Danger'], ['Remove object (ink stays)', () => host.drop(obj.id), { danger: true }]]);
  }
  function row({ obj, strokes }) {
    const marks = [obj.cat ? Meta.chip(obj.cat, 'category') : null, ...Meta.split(obj.tags).map((n) => Meta.chip(n))].filter(Boolean);
    const tray = RowKit.tray({
      noun: 'object', pinned: obj.pin,
      pin: () => { change(obj, { pin: obj.pin ? 0 : 1 }); refresh(true); },
      move: (r) => host.move(moving(obj), r.left, r.bottom),
      copy: () => duplicate(obj),
      trash: { title: 'Remove object (ink stays)', run: () => { host.drop(obj.id); refresh(true); } }
    });
    const node = el('div', { className: 'obj' + (obj.id === active ? ' sel' : '') + (picked().has(obj.id) ? ' picked' : ''), tabIndex: 0 },
      thumb(strokes),
      el('div', { className: 'obj-text' }, el('span', { textContent: obj.name || 'Unnamed object' }), marks.length ? el('div', { className: 'chips' }, ...marks) : null),
      el('input', { type: 'checkbox', checked: !obj.hide, title: 'Visible on the page', onclick: (e) => e.stopPropagation(), onchange: (e) => change(obj, { hide: e.target.checked ? 0 : 1 }) }),
      tray);
    node.dataset.id = obj.id;
    node.onmousedown = (e) => { if (e.shiftKey || e.ctrlKey || e.metaKey) e.preventDefault(); }; // no text selection while picking
    node.style.setProperty('--c', COLOURS[obj.label] || 'transparent');
    node.onclick = (e) => { if (!host.pickClick(e, obj.id)) (e.detail === 2 ? rename(obj) : show(obj)); };
    node.onkeydown = (e) => { if (e.key === 'Enter' && e.target === node) show(obj); };
    RowKit.menuGesture(node, (x, y) => host.rowMenu(obj.id, x, y));
    return node;
  }
  // Fades what does not match on the page, and never undoes a filter set by the objects table.
  function fade(ids) { if (ids) { host.filter(ids); faded = true; } else if (faded) { host.filter(null); faded = false; } }
  function draw(force) {
    if (host.pageId() !== pageId) { pageId = host.pageId(); active = ''; bar.reset(); force = true; }
    if (!open) { listed = []; host.listed([]); return fade(null); }
    const rows = objects(), now = JSON.stringify(rows.map((r) => [r.obj, r.strokes.length]));
    if (!force && now === seen) return;
    seen = now;
    const { found: list, groups } = bar.apply(rows), filtering = bar.filtering();
    listed = [...new Set(groups.flatMap(([, items]) => items))];
    $('objCount').textContent = filtering ? `${list.length} of ${rows.length}` : String(rows.length);
    tally();
    const nodes = groups.flatMap(([title, items]) => [...(title ? [el('h6', { className: 'list-group', textContent: title })] : []), ...items.map(row)]);
    $('objList').replaceChildren(...(list.length ? nodes : [el('p', { textContent: rows.length ? 'No object matches these filters.' : 'No objects on this page yet. Open the Objects tab to detect them.' })]));
    host.listed(listed.map((r) => r.obj.id));
    fade(filtering ? new Set(list.map((r) => r.obj.id)) : null);
  }
  // Called after every editor change, so bursts are drawn once.
  function refresh(force) {
    if (!host) return;
    if (force) { clearTimeout(timer); timer = 0; return draw(true); }
    const later = () => { if (Ink.writing) timer = setTimeout(later, 500); else { timer = 0; draw(); } };
    timer ||= setTimeout(later, 150);
  }
  function setOpen(value, keep) {
    open = value; $('objs').classList.toggle('shut', !open); $('objs').inert = !open; $('objToggle').classList.toggle('on', open);
    if (keep && !phone()) try { localStorage.setItem(PREF, open ? '1' : '0'); } catch { /* private mode */ }
    refresh(true);
  }
  const wanted = () => phone() || localStorage.getItem(PREF) !== '0';
  function init(h) {
    host = h;
    $('objClose').innerHTML = Icons.svg('close'); $('objClose').title = 'Close';
    bar = ListBar({
      id: 'objects', before: $('objList'), noun: 'objects', extra: [$('objClose')], get: (r) => r.obj, name: (o) => o.name || '',
      labels: (r) => valuesOf(r.obj).label,
      text: (r) => [r.obj.cat, r.obj.label, ...Object.values(r.obj.f || {})].join(' '),
      facets: [
        { key: 'category', title: 'Category', values: (r) => valuesOf(r.obj).category, chip: (n) => Meta.chip(n, 'category', 'button') },
        { key: 'colour', title: 'Colour', values: (r) => valuesOf(r.obj).colour }
      ],
      onChange: () => refresh(true)
    });
    ribbon();
    tally();
    $('objToggle').onclick = () => setOpen(!open, true);
    $('objClose').onclick = () => setOpen(false, true);
    // Restore the saved state without sliding; only a person's action animates.
    $('objs').style.transition = 'none';
    setOpen(!phone() && wanted());
    void $('objs').offsetWidth; $('objs').style.transition = '';
  }
  return { init, refresh, thumb, tally, menu, bulkItems, remove, get active() { return active; }, reveal: (force) => { if (host && (force || wanted())) setOpen(true); }, get isOpen() { return open; } };
})();
