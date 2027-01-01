// Quick lasso: every loop (or box) becomes an object at once, until Done.
import { Ink } from './ink.js';
import { Log } from './log.js';
import { Bus } from './events.js';
import { ObjectPanel } from './objects.js';
import { Sheet } from './sheet.js';
import { commit, hitsIn, inked, planLoop } from './regroup.js';
import { badge, createLayer, frame, overlays, trace } from './overlay.js';
import { areaMode, button, el, floating, header, row, section, segment } from './panel.js';

let close = null;
export function quickLasso() {
  if (close) return close();
  if (Sheet.isOpen) document.querySelector('[data-rtab="draw"]').click();
  const page = Ink.page;
  if (!page) return;
  Ink.finishText();
  const made = [];
  let adding = false, note = '', drawn = '';
  const alive = () => made.map((id) => page.items.find((s) => s.id === id)).filter(Boolean);
  const modes = areaMode.buttons(() => layer.paint(), true), [lasso, box] = modes;
  const add = button('Add to last object', () => { adding = !adding; note = ''; layer.paint(); }, 'dt-tile', 'The next loops go into the last object (A)', 'plus');
  const undo = button('Undo', () => { document.getElementById('undo').click(); note = ''; layer.paint(); }, 'dt-icon', 'Undo (Ctrl+Z)', 'undo');
  const done = button('Done', () => end(), 'dt-ok', 'Esc or Enter');
  const { head, count, title, hint } = header(undo, button('Close', () => end(), 'dt-icon', 'Close (Esc)', 'close'));
  const bar = el('div', { id: 'quickBar', className: 'float dt-panel' }, head,
    section('Selection', row('Drag with', segment(modes))),
    section('Next loop', add),
    el('footer', {}, done));
  const place = floating(bar, head);

  function draw(gesture) {
    const objects = alive();
    add.disabled = !objects.length; adding = adding && !!objects.length; add.classList.toggle('on', adding);
    undo.disabled = !Ink.canUndo;
    count.textContent = objects.length;
    title.textContent = `object${objects.length === 1 ? '' : 's'} made`;
    hint.textContent = note || (adding ? 'Circle ink to add to the last object' : 'Circle ink: each loop is one object');
    const nodes = inked(page).flatMap((g) => frame(g.strokes, { text: g.obj.name || 'Unnamed' }));
    if (gesture?.loop) {
      const hits = hitsIn(page, gesture.loop);
      nodes.push(...trace(hits), badge(gesture.at, adding ? 'Add' : planLoop(page, hits).label));
    }
    return nodes;
  }
  function pick(loop) {
    const hits = hitsIn(page, loop), last = alive().pop();
    note = hits.length ? '' : 'No ink there';
    if (!hits.length) return;
    if (adding && last) return commit(page, { set: hits.filter((s) => s.o !== last.id).map((s) => [s, s.o, last.id]) });
    const plan = planLoop(page, hits);
    if (plan.kind === 'pick') { note = 'Already one object'; return; }
    commit(page, plan);
    made.push(plan.ids[0]);
    Log.audit('Created an object');
    ObjectPanel.reveal();
    ObjectPanel.refresh(true);
  }
  const layer = createLayer({ mode: () => areaMode.value, draw, pick, tap: () => {} });
  const keys = (e) => {
    const k = e.key.toLowerCase(), command = e.ctrlKey || e.metaKey;
    const act = k === 'escape' || k === 'enter' ? done : command && k === 'z' ? undo : command ? null : { l: lasso, b: box, a: add }[k];
    e.stopImmediatePropagation();
    if (act) { e.preventDefault(); act.click(); }
  };
  function end() {
    off(); layer.remove(); bar.remove();
    removeEventListener('keydown', keys, true);
    close = null; overlays.done(end);
  }
  // Follows scrolling and zooming, and stops when another page is opened.
  const tick = () => {
    if (close !== end) return;
    if (Ink.page !== page) return end();
    place();
    const o = Ink.toScreen(0, 0), now = `${o.x}|${o.y}|${Ink.zoom}`;
    if (now !== drawn) { drawn = now; layer.paint(); }
  };
  overlays.open(end);
  close = end;
  const off = Bus.on(['render', 'tab'], () => tick());
  document.body.append(bar);
  addEventListener('keydown', keys, true);
  tick();
}
