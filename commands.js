// Every command and shortcut is named once here, then shared by menus, help and the keyboard.
import { Ink } from './ink.js';

const registry = new Map();
export const Commands = {
  define(list) { for (const [id, label, run, opts] of list) registry.set(id, { label, run, opts }); },
  run: (id) => registry.get(id).run(),
  // One menu row: [label, run, options]. opts may be a function, for state that changes.
  item(id) { const c = registry.get(id); return [c.label, c.run, typeof c.opts === 'function' ? c.opts() : c.opts]; },
  menu: (title, ids) => [[title], ...ids.map((id) => Commands.item(id))],
};

export const TOOLS = [['Pen', 'pen', 'P'], ['Highlighter', 'hl', 'H'], ['Eraser', 'eraser', 'E'], ['Select', 'select', 'S'], ['Lasso', 'lasso', 'L'], ['Text', 'text', 'T'], ['Pan', 'pan', 'V']];

Commands.define([
  ['undo', 'Undo', () => Ink.undo(), () => ({ key: 'Ctrl+Z', off: !Ink.canUndo })],
  ['redo', 'Redo', () => Ink.redo(), () => ({ key: 'Ctrl+Y', off: !Ink.canRedo })],
  ['zoomIn', 'Zoom in', () => Ink.setZoom(Ink.zoom * 1.25)],
  ['zoomOut', 'Zoom out', () => Ink.setZoom(Ink.zoom / 1.25)],
  ['zoom100', 'Actual size', () => Ink.resetZoom()],
  ['defaultView', 'Default view', () => Ink.resetView()],
]);

export function bindKeys({ setTool, state }) {
  const $ = (id) => document.getElementById(id);
  addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === ',') { e.preventDefault(); return Settings.open(); }
    if (!$('lockscreen').hidden || !$('logs').hidden || document.querySelector('dialog[open]')) return;
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) { if (e.key === 'Escape') e.target.blur(); return; }
    const k = e.key.toLowerCase();
    if (mod) {
      if (k === 'z') { e.preventDefault(); Commands.run(e.shiftKey ? 'redo' : 'undo'); }
      else if (k === 'y') { e.preventDefault(); Commands.run('redo'); }
      return;
    }
    if (k === 'delete' || k === 'backspace') { Ink.deleteSelection(); return state(); }
    const tool = TOOLS.find((t) => t[2].toLowerCase() === k);
    if (tool) setTool(tool[1]);
  });
}
