// Detect objects: guess which loose ink belongs together, let the person correct the guess,
// then make one object and one sheet row for each. The other object tools are wired up here too.
import { Ink } from './ink.js';
import { Log } from './log.js';
import { ObjectPanel } from './objects.js';
import { Sheet } from './sheet.js';
import { Model } from './model.js';
import { Bus } from './events.js';
import { LEVELS, cluster, rows, inOrder, splitApart } from './grouping.js';
import { commit, hitsIn, inked, loose, planLoop, rowsFor } from './regroup.js';
import { badge, createLayer, frame, groupAt, overlays, trace } from './overlay.js';
import { areaMode, button, el, floating, header, light, row, section, segment } from './panel.js';
import { createBoxes } from './object-boxes.js';
import { quickLasso } from './quick-lasso.js';

export const Detect = (() => {
  const uid = Model.uid;
  let state = null; // { page, groups: [{strokes, fixed}], picked: Set, level, history, layer, bar }
  let currentTool = () => 'select';
  const boxes = createBoxes(() => currentTool());

  // Typed lists: one text item per line, so each line can be its own object.
  function splitText(page) {
    const free = new Set(loose(page)), multi = (s) => s.t === 'text' && free.has(s) && s.s.includes('\n');
    if (!page.items.some(multi)) return;
    Ink.replaceItems(page.items.flatMap((s) => (multi(s) ? s.s.split('\n').map((text, i) => ({ ...s, id: uid(), s: text, y: s.y + i * s.size * 1.3 })).filter((x) => x.s.trim()) : [s])));
  }
  function change(groups, picked = []) {
    state.history.push(state.groups);
    state.groups = inOrder(groups.filter((g) => g.strokes.length));
    state.picked = new Set(picked);
    state.layer.paint();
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
      return splitApart(g.strokes, LEVELS[state.level]).map((p) => ({ ...p, fixed: true }));
    });
    change([...state.groups.filter((g) => !state.picked.has(g)), ...parts]);
  }
  const drop = () => { if (state.picked.size) change(state.groups.filter((g) => !state.picked.has(g))); };
  function regroup(step) {
    const level = Math.max(0, Math.min(LEVELS.length - 1, state.level + step));
    if (level === state.level) return;
    state.level = level;
    const fixed = state.groups.filter((g) => g.fixed), free = state.groups.filter((g) => !g.fixed).flatMap((g) => g.strokes);
    change([...fixed, ...(state.lines ? rows : cluster)(free, LEVELS[level])]);
  }
  function back() {
    const last = state.history.pop();
    if (last) { state.groups = last; state.picked = new Set(); state.layer.paint(); }
  }


  function draw(gesture) {
    const nodes = inked(state.page).flatMap((g) => frame(g.strokes, { text: g.obj.name || 'Unnamed' }));
    nodes.push(...state.groups.flatMap((g, i) => frame(g.strokes, { on: state.picked.has(g), text: state.picked.has(g) ? '✓' : String(i + 1), fill: 0.07 })));
    if (gesture?.loop) {
      const hits = hitsIn(state.page, gesture.loop), owned = new Set(inked(state.page).flatMap((g) => g.strokes));
      nodes.push(...trace(hits), badge(gesture.at, hits.some((s) => owned.has(s)) ? planLoop(state.page, hits).label : hits.length ? 'Group' : ''));
    }
    const n = state.groups.length, k = state.picked.size, s = n === 1 ? '' : 's';
    state.count.textContent = n;
    state.title.textContent = `object${s} found`;
    state.hint.textContent = k ? `${k} picked` : state.page.items.some((s) => s.tp) ? 'Faded grey ink is template: skipped' : 'Drag to group, tap to rename';
    state.ok.textContent = n ? `Create ${n} object${s}` : 'Nothing to create';
    state.ok.disabled = !n;
    state.edit.hidden = !k;
    state.needTwo.disabled = k < 2;
    state.fewer.disabled = state.level === LEVELS.length - 1;
    state.more.disabled = !state.level;
    state.undo.disabled = !state.history.length;
    return nodes;
  }
  // Loose ink is regrouped among the suggestions. Ink of an existing object follows the lasso rule at once.
  function pick(loop) {
    const hits = hitsIn(state.page, loop), owned = new Set(inked(state.page).flatMap((g) => g.strokes));
    if (!hits.some((s) => owned.has(s))) return gather(hits);
    const plan = planLoop(state.page, hits), taken = new Set(hits);
    if (plan.kind === 'pick') return;
    commit(state.page, plan);
    const clean = (groups) => groups.map((g) => (g.strokes.some((s) => taken.has(s)) ? { ...g, strokes: g.strokes.filter((s) => !taken.has(s)) } : g)).filter((g) => g.strokes.length);
    state.groups = clean(state.groups); state.history = state.history.map(clean); state.picked = new Set();
    Log.audit('Updated an object');
    ObjectPanel.reveal();
    ObjectPanel.refresh(true);
  }
  function tap(at) {
    const hit = groupAt(state.groups, at);
    if (hit) { if (!state.picked.delete(hit)) state.picked.add(hit); return; }
    const existing = groupAt(inked(state.page), at);
    if (existing) rename(existing.obj);
    state.picked.clear();
  }
  function rename(obj) {
    const name = el('input', { type: 'text', ariaLabel: 'Object name', value: obj.name || '' });
    const dlg = el('dialog', { className: 'dt-panel' });
    const top = header(button('Cancel', () => dlg.close(), 'dt-icon', 'Cancel (Esc)', 'close'));
    top.count.textContent = '✎';
    top.title.textContent = 'Rename object';
    const ok = button('Update', null, 'dt-ok');
    ok.type = 'submit';
    const form = el('form', {}, top.head, section('Name', name), el('footer', {}, ok));
    form.onsubmit = (e) => {
      e.preventDefault();
      const value = name.value.trim();
      if (value !== (obj.name || '')) { Ink.putObject({ ...obj, name: value }); Sheet.reload(); ObjectPanel.refresh(true); }
      dlg.close();
    };
    dlg.append(form);
    dlg.onclose = () => dlg.remove();
    state.dialog = dlg;
    document.body.append(dlg);
    dlg.showModal();
  }

  // Steps to the next different way of grouping; groups made by hand stay as they are.
  function shuffle() {
    const fixed = state.groups.filter((g) => g.fixed), taken = new Set(fixed.flatMap((g) => g.strokes));
    const free = state.loose().filter((s) => !taken.has(s));
    const key = (groups) => groups.map((g) => g.strokes.map((s) => free.indexOf(s)).sort((a, b) => a - b).join()).sort().join('|');
    const ways = new Map();
    for (const lines of [true, false]) for (const level of [3, 4, 2, 5, 1, 6, 0]) {
      const groups = (lines ? rows : cluster)(free, LEVELS[level]), k = key(groups);
      if (!ways.has(k)) ways.set(k, { lines, level, groups });
    }
    const keys = [...ways.keys()], now = keys.indexOf(key(state.groups.filter((g) => !g.fixed)));
    if (keys.length < 2) { state.hint.textContent = 'There is only one way to group this ink'; return; }
    const next = ways.get(keys[(now + 1) % keys.length]);
    state.lines = next.lines; state.level = next.level; light(state.byLine, next.lines ? 0 : 1);
    change([...fixed, ...next.groups]);
  }
  function reset() {
    state.level = LEVELS.indexOf(1);
    change((state.lines ? rows : cluster)(state.loose(), 1));
  }

  function accept() {
    const { page, groups, done } = state;
    close();
    if (Ink.page !== page) return;
    const there = new Set(page.items);
    const old = page.items.filter((s) => s.t === 'obj' && !s.row && !s.sheet && page.items.some((x) => x.o === s.id));
    let n = old.length;
    const free = new Set(loose(page));
    const made = groups.map((g) => ({ strokes: g.strokes.filter((s) => there.has(s) && free.has(s)) })).filter((g) => g.strokes.length)
      .map((g) => ({ ...g, obj: { id: uid(), t: 'obj', name: `Object ${++n}`, cat: '', tags: '', label: '', created: Date.now() + n } }));
    Ink.makeObjects(made, rowsFor(page.items, [...old, ...made.map((m) => m.obj)]));
    Log.audit('Detected objects');
    ObjectPanel.reveal();
    ObjectPanel.refresh(true);
    done?.();
  }

  function keys(e) {
    if (state.dialog?.open) return;
    const act = e.key === 'Escape' ? close : e.key === 'Enter' ? accept : e.key === 'Delete' || e.key === 'Backspace' ? drop : (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' ? back : null;
    e.stopImmediatePropagation();
    if (act) { e.preventDefault(); act(); }
  }
  function close() {
    if (!state) return;
    state.off(); state.dialog?.remove(); state.layer.remove(); state.bar.remove();
    removeEventListener('keydown', keys, true);
    state = null; overlays.done(close);
  }
  // options: { lines: one object per line, done: runs after the objects are made }
  function start(given) {
    if (state) return;
    const options = given || api.defaults();
    if (Sheet.isOpen) document.querySelector('[data-rtab="draw"]').click();
    const page = Ink.page;
    if (!page) return;
    Ink.finishText();
    if (options.lines) splitText(page);
    const free = () => loose(page);
    if (!free().length && (options.done || !inked(page).length)) {
      // Nothing new to detect: make sure existing objects have rows.
      const objects = Model.withInk(page.items).map((g) => g.obj);
      const rows = rowsFor(page.items, objects);
      if (rows.length) Ink.addItems(rows);
      ObjectPanel.reveal();
      if (options.done && objects.length) return options.done();
      // Say why no review bar opened.
      const dlg = document.getElementById('dlg');
      dlg.querySelector('p').textContent = page.items.some((s) => s.tp) ? 'Nothing new to detect: template ink is never turned into objects.' : page.items.some((s) => s.t !== 'obj') ? 'Nothing new to detect: all visible ink is already in objects.' : 'Nothing to detect: this page has no ink yet.';
      dlg.querySelector('input').hidden = true;
      if (!dlg.open) dlg.showModal();
      return;
    }
    const two = button('Merge', merge, 'dt-tile', 'Join the picked boxes', 'merge');
    const cut = button('Split', split, 'dt-tile', 'Break the picked boxes apart', 'split');
    const remove = button('Exclude', drop, 'dt-tile danger', 'Not an object (Delete)', 'exclude');
    const modes = areaMode.buttons();
    // How ink is grouped to begin with; changing it regroups everything.
    const byLine = [button('Lines', () => group(true), '', 'One object per line, for written lists', 'lines'),
      button('Shapes', () => group(false), '', 'By shape, for drawings and free notes', 'shapes')];
    const group = (on) => { state.lines = on; light(byLine, on ? 0 : 1); change((on ? rows : cluster)(free(), LEVELS[state.level])); };
    light(byLine, options.lines ? 0 : 1);
    const fewer = button('Bigger', () => regroup(1), '', 'Join more ink into each object', 'minus');
    const more = button('Smaller', () => regroup(-1), '', 'Separate ink into more objects', 'plus');
    const ok = button('', accept, 'dt-ok', 'Enter');
    const undo = button('Undo', back, 'dt-icon', 'Undo (Ctrl+Z)', 'undo');
    const { head, count, title, hint } = header(undo, button('Cancel', close, 'dt-icon', 'Cancel (Esc)', 'close'));
    const again = el('div', { className: 'dt-pair' }, button('Shuffle', shuffle, 'dt-soft', 'Try another way of grouping', 'shuffle'), button('Reset', reset, 'dt-soft', 'Group again from scratch', 'reset'));
    // Only there while something is picked.
    const edit = section('Picked', el('div', { className: 'dt-tiles' }, two, cut, remove));
    const bar = el('div', { id: 'detectBar', className: 'float dt-panel' }, head,
      section('Grouping', segment(byLine), row('Size', segment([more, fewer])), again),
      section('Selection', row('Drag with', segment(modes))),
      edit,
      el('footer', {}, ok));
    overlays.open(close);
    const place = floating(bar, head);
    const level = LEVELS.indexOf(1);
    state = { page, loose: free, lines: options.lines, done: options.done, groups: inOrder((options.lines ? rows : cluster)(free(), 1)), picked: new Set(), level, history: [], bar, place, count, title, hint, ok, edit, undo, fewer, more, needTwo: two, byLine };
    state.layer = createLayer({ mode: () => areaMode.value, draw, pick, tap });
    document.body.append(bar);
    addEventListener('keydown', keys, true);
    let drawn = '';
    const tick = () => {
      if (!state) return;
      if (Ink.page !== state.page) return close(); // another page was opened
      state.place();
      const o = Ink.toScreen(0, 0), now = `${o.x}|${o.y}|${Ink.zoom}`;
      if (now !== drawn) { drawn = now; state.layer.paint(); }
    };
    state.off = Bus.on('render', tick);
    tick();
  }
  function quick() {
    if (state) close();
    quickLasso();
  }
  new MutationObserver(() => Bus.emit('tab')).observe(document.getElementById('dock'), { attributes: true, attributeFilter: ['data-on'] });
  // useTool: how the boxes learn which toolbar tool is on.
  const api = { edit: boxes.edit, start, quick, rowsFor, useTool: (get) => { currentTool = get; }, defaults: () => ({}) };
  return api;
})();
// A mouse wheel scrolls the toolbar row sideways when it does not fit.
for (const row of document.querySelectorAll('.rrow')) row.addEventListener('wheel', (e) => {
  if (e.ctrlKey || row.scrollWidth <= row.clientWidth) return;
  e.preventDefault(); row.scrollLeft += e.deltaX || e.deltaY;
}, { passive: false });
