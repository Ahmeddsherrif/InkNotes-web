// The Objects tab on the page: every object is outlined. Selecting and moving are the page's own (ink.js),
// so they look and behave as everywhere else. Only the Lasso, which merges and splits, is handled here.
import { Ink } from './ink.js';
import { Log } from './log.js';
import { Bus } from './events.js';
import { ObjectPanel } from './objects.js';
import { Sheet } from './sheet.js';
import { inOrder, union } from './grouping.js';
import { commands, commit, hitsIn, inked, planLoop } from './regroup.js';
import { badge, createLayer, frame, groupAt, overlays, trace } from './overlay.js';
import { el } from './panel.js';

const onTab = () => document.querySelector('[data-rtab].on')?.dataset.rtab === 'objects';

export function createBoxes(currentTool) {
  let view = null;
  function open() {
    const page = Ink.page;
    if (view || !page) return;
    if (Sheet.isOpen) document.querySelector('[data-rtab="draw"]').click();
    Ink.finishText();
    let drawn = '';
    const hint = el('div', { id: 'boxHint', className: 'float', role: 'status' });
    // Every visible object with its ink, top to bottom.
    const groups = () => inOrder(inked(page));
    // The page's selection is the only one there is.
    const picked = () => new Set(Ink.selectedObjects);
    const chosen = () => { const ids = picked(); return groups().filter((g) => ids.has(g.obj.id)); };
    const mode = () => (currentTool() === 'lasso' ? 'lasso' : 'pass');
    const select = (ids) => Ink.focusObject(ids, false);
    function changed(label) { Log.audit(label); ObjectPanel.refresh(true); }
    function run(name) {
      const result = commands[name](page, chosen());
      if (result) { select(result.ids); changed(result.label); if (name === 'delete') Sheet.reload(); }
      layer.paint();
    }
    function tag(g, i) {
      const tags = Ink.tagMode, auto = tags === 'compact' && /^Object (\d+)$/.exec(g.obj.name);
      let text = tags === 'off' ? '' : auto ? auto[1] : g.obj.name || `${i + 1}`;
      if (tags === 'compact' && text.length > 14) text = `${text.slice(0, 13)}…`;
      return text;
    }
    function draw(gesture) {
      const list = groups(), selected = picked();
      // A selected object already has the page's own highlight, so only its name tag is added.
      const nodes = list.flatMap((g, i) => frame(g.strokes, { text: tag(g, i), outline: !selected.has(g.obj.id) }));
      // Show what letting go would do, before letting go.
      if (gesture?.kind === 'lasso') {
        const hits = hitsIn(page, gesture.loop);
        nodes.push(...trace(hits), badge(gesture.at, planLoop(page, hits, selected).label));
      }
      const k = selected.size, lasso = mode() === 'lasso';
      hint.textContent = !list.length ? 'No objects yet. Choose Lasso and circle ink to make one.'
        : lasso ? 'Circle several to merge them, or part of one to split it off.'
        : k > 1 ? `${k} picked. Merge (M), Split (S), Ungroup (U), Delete (Del), or drag to move.`
        : k ? '1 picked. Drag to move it, or press Split (S).'
        : `${list.length} object${list.length === 1 ? '' : 's'}. Click to pick, Ctrl or Shift adds more, drag to move. Lasso (L) merges and splits.`;
      if (page.items.some((s) => s.tp)) hint.textContent += ' Faded grey ink is from the template and is never detected.';
      return nodes;
    }
    const layer = createLayer({
      mode, draw,
      tap(at) { const hit = groupAt(groups(), at); select(hit ? [hit.obj.id] : []); },
      pick(loop) {
        const plan = planLoop(page, hitsIn(page, loop), picked());
        if (plan.kind === 'none') return select([]);
        commit(page, plan);
        select(plan.ids);
        if (plan.kind !== 'pick') changed(plan.kind === 'split' ? 'Split an object' : plan.kind === 'merge' ? 'Merged ink into one object' : 'Created an object');
      }
    });
    const keys = (e) => {
      if (e.defaultPrevented || document.querySelector('dialog[open]') || e.target.matches?.('input, textarea, [contenteditable]')) return;
      const k = e.key.toLowerCase(), command = e.ctrlKey || e.metaKey;
      const act = command || !picked().size ? null : k === 'escape' ? () => { select([]); layer.paint(); }
        : k === 'm' ? () => run('merge') : k === 's' ? () => run('split') : k === 'u' ? () => run('ungroup') : k === 'delete' || k === 'backspace' ? () => run('delete') : null;
      if (act) { e.preventDefault(); e.stopImmediatePropagation(); act(); }
    };
    function end() {
      off(); layer.remove(); hint.remove();
      removeEventListener('keydown', keys, true);
      removeEventListener('click', later); removeEventListener('keyup', later);
      view = null; overlays.done(end); Ink.quietTags(false);
    }
    // Repaints on scroll, zoom, a change of tool or of the page; ends on leaving the page or the tab.
    const tick = () => {
      if (view?.end !== end) return;
      if (Ink.page !== page || !onTab()) return end();
      const o = Ink.toScreen(0, 0), now = `${o.x}|${o.y}|${Ink.zoom}|${Ink.tagMode}|${currentTool()}|${Ink.selectedObjects}|${groups().map((g) => { const b = union(g.strokes); return [g.obj.id, g.obj.name, b.x0, b.y0, b.x1, b.y1]; })}`;
      if (now !== drawn) { drawn = now; layer.paint(); }
    };
    const later = () => requestAnimationFrame(tick); // after the click has done its work
    overlays.open(end);
    const off = Bus.on(['render', 'tab'], () => tick());
    addEventListener('click', later); addEventListener('keyup', later);
    document.body.append(hint);
    addEventListener('keydown', keys, true);
    Ink.quietTags(true);
    view = { end, run: (name, ids) => { if (!picked().size) select(ids); run(name); } };
    tick();
  }
  // Boxes are part of the Objects tab: they return whenever nothing else is using the page.
  const offer = Bus.coalesce(() => { if (!overlays.busy && Ink.page && !Ink.busy && !Sheet.isOpen && onTab()) open(); });
  Bus.on(['page', 'open', 'selection', 'idle', 'tab'], offer);
  for (const type of ['click', 'keyup']) addEventListener(type, offer, true); // closing an overlay or the table
  return { edit: (name, ids = []) => { open(); view?.run(name, ids); } };
}
