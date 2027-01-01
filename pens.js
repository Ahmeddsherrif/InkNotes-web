import { dragGesture } from './drag.js';
import { View } from './view.js';
import { Log } from './log.js';
import { Store } from './store.js';
import { Inbox } from './inbox.js';
import { Sync } from './sync.js';
import { Ink } from './ink.js';
import { Icons } from './icons.js';
import { Bus } from './events.js';
import { Undo } from './undo.js';
import { OneNote } from './onenote.js';
import { Sheet } from './sheet.js';
import { Paper } from './templates.js';
// The pens, their toolbar and popups, and the settings that sync with them.
export function createPens(ctx) {
  const $ = (id) => document.getElementById(id);
  // ---- toolbar ----
  const s = Ink.settings;
  s.finger = !!ctx.tree.finger;
  s.eraseMode = ctx.tree.eraseMode || 'stroke';
  // The white pen is permanent: always first after the eraser. Only its size can change.
  const WHITE = '#ffffff';
  const fixPens = (list) => {
    const white = list.find((p) => p.fixed) || list.find((p) => p.t === 'pen' && p.c === WHITE) || { w: 1.5 };
    const rest = list.filter((p) => p !== white && !p.fixed);
    return [{ t: 'pen', c: WHITE, w: white.w, fixed: true }, ...rest];
  };
  const pens = () => {
    const list = ctx.tree.pens || ctx.PENS.map(([t, c, w]) => ({ t, c, w }));
    if (!list[0]?.fixed || list[0].c !== WHITE || list.some((p, i) => i && p.fixed)) ctx.tree.pens = fixPens(list);
    else ctx.tree.pens = list;
    return ctx.tree.pens;
  };
  let current = 1;
  s.size.eraser = ctx.tree.eraseSize || s.size.eraser;
  s.size.text = ctx.tree.textSize || s.size.text;

  // ---- synced settings, in three groups: only a group that changed is uploaded ----
  const GROUPS = {
    pens: {
      read: () => ({ pens: pens(), recent: recent() }),
      apply(v) {
        const was = pens()[current];
        ctx.tree.pens = fixPens(v.pens || []);
        try { localStorage.setItem(RECENT, JSON.stringify(v.recent || [])); } catch { /* private mode */ }
        const i = ctx.tree.pens.findIndex((p) => p.t === was?.t && p.c === was?.c);
        current = i > -1 ? i : Math.min(current, ctx.tree.pens.length - 1);
        if (s.tool === 'pen' || s.tool === 'hl') choose(current);
      }
    },
    input: {
      read: () => ({ finger: !!s.finger, eraseMode: s.eraseMode, eraseSize: s.size.eraser, textSize: s.size.text, pressure: { on: s.pen.on, strength: s.pen.strength, feel: s.pen.feel }, key: Inbox.shortcut.get() }),
      apply(v) {
        s.finger = ctx.tree.finger = !!v.finger; s.eraseMode = ctx.tree.eraseMode = v.eraseMode || 'stroke';
        s.size.eraser = ctx.tree.eraseSize = v.eraseSize || 14; s.size.text = ctx.tree.textSize = v.textSize || 20;
        s.pen = { ...s.pen, ...v.pressure };
        Inbox.shortcut.set(v.key || 'Ctrl+Q');
        try { localStorage.setItem('inknotes.pen', JSON.stringify(s.pen)); } catch { /* private mode */ }
      }
    },
    app: {
      read: () => ({ retention: Log.retention }),
      apply(v) { if (Number.isFinite(v.retention) && v.retention !== Log.retention) Log.setRetention(v.retention); }
    }
  };
  const DEFAULTS = {
    pens: JSON.stringify({ pens: fixPens(ctx.PENS.map(([t, c, w]) => ({ t, c, w }))), recent: [] }),
    input: JSON.stringify({ finger: false, eraseMode: 'stroke', eraseSize: 14, textSize: 20, pressure: { on: true, strength: 100, feel: 0 }, key: 'Ctrl+Q' }),
    app: null // retention has no fixed default here: it is shared once it is changed
  };
  // "at" is when a group last changed; untouched defaults are never uploaded, so they cannot overwrite Drive.
  const seen = {};
  function keepPrefs() {
    for (const [name, group] of Object.entries(GROUPS)) {
      const v = JSON.stringify(group.read()), saved = ctx.tree.prefs?.[name];
      if (saved) { if (saved.v !== v) ctx.tree.prefs[name] = { v, at: Date.now() }; }
      else if (name in seen ? v !== seen[name] : DEFAULTS[name] && v !== DEFAULTS[name]) (ctx.tree.prefs ||= {})[name] = { v, at: name in seen ? Date.now() : 1 };
      seen[name] = v;
    }
  }
  const paintOf = (c) => (c === 'rainbow' ? 'url(#rb)' : Paper.dark && c === '#1b1b1f' ? '#f2f2f2' : c);
  // Pen, marker and eraser pictures, tip up, shaded like the ones in OneNote for iPad.
  function penArt(kind, c) {
    const ink = kind === 'eraser' ? '#f7909f' : paintOf(c);
    const stop = (at, color, o = 1) => `<stop offset="${at}" stop-color="${color}" stop-opacity="${o}"/>`;
    const defs = `<linearGradient id="body" x1="0" x2="1">${stop(0, '#3a3a3d')}${stop(.62, '#737377')}${stop(1, '#4a4a4e')}</linearGradient><linearGradient id="shade" x1="0" x2="1">${stop(0, '#000', .3)}${stop(.6, '#fff', .18)}${stop(1, '#000', .18)}</linearGradient><linearGradient id="rb" x1="0" x2="1" y1="0" y2="1">${stop(0, '#f33')}${stop(.35, '#fd0')}${stop(.65, '#2c6')}${stop(1, '#36f')}</linearGradient>`;
    const shaded = (d, fill) => `<path d="${d}" fill="${fill}"/><path d="${d}" fill="url(#shade)"/>`;
    const art = kind === 'eraser'
      ? shaded('M7 6q0-3 3-3h8q3 0 3 3v9H7z', ink) + '<path d="M5 15q0-1.500 1.500-1.500h15q1.500 0 1.500 1.500v43H5z" fill="url(#body)"/><path d="M5 29h18" stroke="#8a8a8e" stroke-width=".8"/>'
      : (kind === 'hl' ? shaded('M10.500 11V6.500l7-3.500v8z', ink) + '<path d="M10 11h8l6 24H4z" fill="url(#body)"/>'
        : '<path d="M11.300 10h5.400C19 18 23 27 23.500 35h-19C5 27 9 18 11.300 10z" fill="url(#body)"/>' + shaded('M11.300 10C12.400 4 13 2.500 14 2.500s1.600 1.500 2.700 7.500z', ink))
        + shaded('M4.500 35h19l1.800 23h-22.600z', ink);
    return `<svg viewBox="0 0 28 48"><defs>${defs}</defs>${art}</svg>`;
  }
  const lastUsed = {};
  function choose(i) {
    current = i; const p = pens()[i];
    if (!p.fixed) lastUsed[p.t] = p;
    s.color = p.c; s.size[p.t] = p.w; s.tool = p.t;
  }
  function toolbar() {
    // Buttons are reused, not rebuilt, so the pen in use can slide up and down.
    const row = $('penRow'), list = pens();
    while (row.children.length > list.length + 1) row.lastChild.remove();
    while (row.children.length < list.length + 1) row.append(document.createElement('button'));
    const set = (b, html, on, title, run) => {
      if (b.art !== html) { b.innerHTML = html; b.art = html; }
      b.type = 'button'; b.classList.add('pen'); b.classList.toggle('on', on); b.title = title; b.onclick = () => run(b);
    };
    set(row.children[0], penArt('eraser'), s.tool === 'eraser', 'Eraser (E)', (b) => { if (s.tool === 'eraser') popup(b, 'eraser'); else setTool('eraser'); });
    list.forEach((p, i) => set(row.children[i + 1], penArt(p.t, p.c), s.tool === p.t && current === i, p.fixed ? 'White pen (fixed)' : p.t === 'hl' ? 'Highlighter' : 'Pen (drag to move)', () => {
      const again = s.tool === p.t && current === i;
      if (Ink.recolorSelection(p.c)) return; // as on iPad: a pen colours what is selected
      Ink.finishText(); choose(i); toolbar();
      if (again) popup(row.children[i + 1], p.t);
    }));
    document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === s.tool));
    $('ruler').classList.toggle('on', !!s.ruler);
    $('finger').classList.toggle('on', s.finger);
    state(); Ink.cursor();
  }
  // Drag a pen sideways to move it. The eraser and the white pen stay where they are.
  function movePen(from, to) {
    const list = pens(), active = list[current];
    to = Math.max(1, Math.min(list.length - 1, to));
    if (from < 1 || from === to) return;
    list.splice(to, 0, list.splice(from, 1)[0]);
    current = list.indexOf(active); ctx.saveTree(); toolbar();
  }
  let dragging = false, dragged = false;
  $('penRow').addEventListener('pointerdown', (e) => {
    dragged = false;
    const b = e.target.closest('.pen'), i = [...$('penRow').children].indexOf(b) - 1;
    if (i < 1 || e.button) return;
    let mids = [], to = i;
    dragGesture(e, {
      axis: 'x', slop: 8,
      onStart: () => {
        dragging = true; b.setPointerCapture?.(e.pointerId); $('menu').hidden = true;
        mids = [...$('penRow').children].slice(1).map((c) => { const r = c.getBoundingClientRect(); return r.left + r.width / 2; });
      },
      onMove: (m) => {
        const dx = m.clientX - e.clientX;
        b.style.translate = `${dx}px 0`; b.style.zIndex = 2; b.style.opacity = '.75';
        // the new place is the number of other pens whose middle is left of the dragged one
        const at = mids[i] + dx;
        to = Math.max(1, mids.filter((mid, k) => k !== i && mid < at).length);
      },
      onEnd: ({ moved, released }) => {
        dragging = false; b.style.translate = b.style.zIndex = b.style.opacity = '';
        if (!moved) return;
        dragged = true; setTimeout(() => { dragged = false; }, 50);
        if (released) movePen(i, to);
      }
    });
  });
  $('penRow').addEventListener('click', (e) => { if (dragged) { e.preventDefault(); e.stopPropagation(); } }, true);
  $('penRow').addEventListener('contextmenu', (e) => { if (dragging) { e.preventDefault(); e.stopPropagation(); } }, true);
  // Colour and thickness of the pen, eraser or text.
  const NAMES = { '#1b1b1f': 'Black', '#ffffff': 'White', '#d62839': 'Red', '#e8711a': 'Orange', '#f2c200': 'Yellow', '#1b8a4b': 'Green', '#1d6fd1': 'Blue', '#8a2be2': 'Purple', '#c7a6f0': 'Lavender', rainbow: 'Rainbow',
    '#ffe14d': 'Yellow', '#7df08a': 'Green', '#6fd6ff': 'Sky', '#ff8fc7': 'Pink', '#ffa94d': 'Orange' };
  const KINDS = { pen: 'Pen', hl: 'Highlighter', eraser: 'Eraser', text: 'Text' };
  const RECENT = 'inknotes.recentColors';
  const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT)) || []; } catch { return []; } };
  function popup(anchor, kind) {
    const pop = $('pop'), p = kind === 'pen' || kind === 'hl' ? pens()[current] : null;
    const make = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
    const button = (cls, title, run) => { const b = make('button', cls); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title); b.onclick = run; return b; };
    const reopen = () => { toolbar(); popup(kind === 'text' ? anchor : $('penRow').children[kind === 'eraser' ? 0 : current + 1], kind); };
    const set = (key, value) => {
      if (p?.fixed && key === 'c') return;
      if (key === 'c') Ink.recolorSelection(value);
      if (p) { p[key] = value; choose(current); ctx.saveTree(); }
      else if (key === 'c') s.color = value; else { s.size[kind] = value; if (kind === 'text') { ctx.tree.textSize = value; ctx.saveTree(); } }
      reopen();
    };
    const size = s.size[kind], color = s.color, parts = [];
    pop.dataset.kind = kind;
    if (kind === 'eraser') {
      const list = make('div', 'list', ...[['stroke', 14, 'Stroke eraser'], ['partial', 8, 'Small eraser'], ['partial', 14, 'Medium eraser'], ['partial', 30, 'Large eraser']].map(([mode, w, name]) => {
        const on = s.eraseMode === mode && (mode === 'stroke' || size === w);
        const b = button(on ? 'on' : '', name, () => { s.eraseMode = ctx.tree.eraseMode = mode; s.size.eraser = ctx.tree.eraseSize = w; ctx.saveTree(); reopen(); });
        b.innerHTML = Icons.svg('eraser'); b.append(make('span', '', name)); if (on) b.insertAdjacentHTML('beforeend', Icons.svg('check'));
        return b;
      }));
      parts.push(make('header', '', 'Eraser'), list);
    } else {
      const sizes = ctx.SIZES[kind], at = sizes.indexOf(size);
      const stroke = make('i', 'stroke');
      stroke.style.height = `${Math.max(1, Math.min(26, size))}px`;
      stroke.style.background = color === 'rainbow' ? 'linear-gradient(90deg, #f33, #fd0, #2c6, #36f, #a3e)' : paintOf(color);
      if (kind === 'hl') stroke.style.opacity = '.55';
      const step = (d, text) => { const b = button('step', d < 0 ? 'Thinner' : 'Thicker', () => set('w', sizes[Math.max(0, Math.min(sizes.length - 1, (at < 0 ? 2 : at) + d))])); b.textContent = text; return b; };
      const dots = sizes.map((v, i) => { const b = button(size === v ? 'on' : '', `Size ${v}`, () => set('w', v)), dot = make('span', 'dot'); dot.style.width = dot.style.height = `${4 + i * 3}px`; b.append(dot); return b; });
      const swatch = (c) => {
        const b = button('swatch' + (c === color ? ' on' : ''), NAMES[c] || c, () => set('c', c));
        b.style.background = c === 'rainbow' ? 'conic-gradient(red, yellow, lime, cyan, blue, magenta, red)' : c;
        return b;
      };
      const base = (kind === 'hl' ? ctx.MARK : ctx.INK).filter((c) => c !== 'rainbow');
      const custom = make('input'); custom.type = 'color'; custom.value = /^#/.test(color) ? color : '#8a2be2';
      custom.onchange = () => { localStorage.setItem(RECENT, JSON.stringify([custom.value, ...recent().filter((c) => c !== custom.value)].slice(0, 5))); set('c', custom.value); };
      parts.push(make('header', '', p?.fixed ? 'White pen size' : kind === 'text' ? 'Text color' : 'Ink color selector'), make('div', 'preview', stroke),
        make('div', 'sizes', step(-1, '\u2212'), ...dots, step(1, '+')));
      if (!p?.fixed) parts.push(make('div', 'grid', ...base.map(swatch), ...(kind === 'pen' ? [swatch('rainbow')] : []), ...recent().filter((c) => !base.includes(c)).map(swatch)),
        make('label', 'morecolors', 'More ink colors', custom));
      if (p && !p.fixed && pens().length > 1) {
        const del = button('remove', 'Remove this pen', () => { const at = current, [pen] = pens().splice(at, 1); choose(0); ctx.saveTree(); pop.hidden = true; toolbar(); Undo.show('Deleted pen', () => { pens().splice(at, 0, pen); choose(at); ctx.saveTree(); toolbar(); }); });
        del.textContent = 'Delete'; parts.push(del);
      }
    }
    pop.replaceChildren(...parts); pop.hidden = false;
    const r = (anchor.isConnected ? anchor : $('penRow')).getBoundingClientRect(), bar = $('tools').getBoundingClientRect();
    pop.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - pop.offsetWidth / 2, innerWidth - pop.offsetWidth - 8))}px`;
    pop.style.top = `${bar.bottom + 8}px`;
    pop.style.maxHeight = `${innerHeight - bar.bottom - 16}px`;
  }
  addEventListener('pointerdown', (e) => { if (!$('pop').contains(e.target)) $('pop').hidden = true; }, true);
  function state() {
    $('undo').disabled = !Ink.canUndo; $('redo').disabled = !Ink.canRedo;
    $('selTools').hidden = !Ink.selected;
    $('zoom').textContent = `${Math.round(Ink.zoom * 100)}%`;
  }
  Ink.hooks.state = () => { state(); Sheet.sync(); Bus.emit('selection'); };
  // Called on every frame of a zoom, so it only updates the number.
  Ink.hooks.zoom = () => { $('zoom').textContent = `${Math.round(Ink.zoom * 100)}%`; };
  Ink.hooks.removed = (what, items, revert) => {
    const id = ctx.openId;
    Undo.show(`Deleted ${what}`, async () => {
      Ink.finishText();
      if (ctx.openId === id && revert()) return true;
      // The page was left or reloaded since: put the items back into its stored copy.
      ctx.flush();
      const found = await ctx.serial(async () => {
        const data = await Store.get('page:' + id);
        if (!data) return false;
        const back = items.filter((s) => !data.items.some((x) => (s.id ? x.id === s.id : JSON.stringify(x.p || x.s) === JSON.stringify(s.p || s.s))));
        const next = { ...data, items: [...data.items, ...back.map(({ box, ...s }) => s)] };
        await Sync.trackPage(id, data, next); await Store.set('page:' + id, next); ctx.thumbStale(id);
        return true;
      });
      if (found && ctx.openId === id) await ctx.openPage();
      return found;
    });
  };
  function setTool(tool) {
    Ink.finishText();
    if (tool === 'pen' || tool === 'hl') {
      // P and H go back to the last pen used, not to the fixed white one.
      const list = pens();
      let i = list.indexOf(lastUsed[tool]);
      if (i < 0) i = list.findIndex((p) => p.t === tool && !p.fixed);
      if (i < 0) i = list.findIndex((p) => p.t === tool);
      if (i > -1) choose(i); else s.tool = tool;
    } else s.tool = tool;
    toolbar();
  }
  document.querySelectorAll('[data-tool]').forEach((b) => {
    b.onclick = () => {
      const again = s.tool === b.dataset.tool;
      setTool(b.dataset.tool);
      if (b.dataset.tool === 'text' && again) popup(b, 'text');
    };
  });
  $('shapes').onclick = () => ctx.below($('shapes'), [['Shapes'], ...[['Line', 'line'], ['Arrow', 'arrow'], ['Rectangle', 'rect'], ['Ellipse', 'ellipse']].map(([label, kind]) => [label, () => { s.shape = kind; setTool('shape'); }, { on: s.tool === 'shape' && s.shape === kind }])]);
  $('addPen').onclick = () => ctx.below($('addPen'), [['Add to toolbar'], ...[['Pen', 'pen', '#1b1b1f', 3], ['Highlighter', 'hl', '#7df08a', 20]].map(([label, t, c, w]) => [label, () => {
    pens().push({ t, c, w }); choose(pens().length - 1); ctx.saveTree(); toolbar(); popup($('penRow').lastElementChild, t);
  }])]);
  $('ruler').onclick = () => { s.ruler = !s.ruler; if (s.ruler && s.tool !== 'hl') setTool('pen'); else toolbar(); };
  $('undo').onclick = () => { Ink.undo(); Sheet.reload(); }; $('redo').onclick = () => { Ink.redo(); Sheet.reload(); };
  $('finger').onclick = () => { s.finger = !s.finger; ctx.tree.finger = s.finger; ctx.saveTree(); toolbar(); };
  $('manageMeta').onclick = () => View.setTab('labels');
  return { keepPrefs, choose, toolbar, setTool, state, s, GROUPS, seen, pens, movePen, popup, KINDS, currentPen: () => current };
}
