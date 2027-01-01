// On the Layout tab: drag a name to move a row, column or zone, and drag an edge to resize it.
// Each row and column header carries its own sort, filter and visibility menu (band-menu.js).
import { Ink } from './ink.js';
import { Bus } from './events.js';
import { View } from './view.js';
import { Model } from './model.js';
import { Slots } from './slot-model.js';
import { LayoutFit } from './layout-fit.js';
import { Bands } from './bands.js';
import { Icons } from './icons.js';
import { Meta } from './meta.js';
import { BandMenu } from './band-menu.js';
import { LayoutFilter } from './layout-filter.js';

(() => {
  const stage = document.getElementById('stage');
  const layer = Object.assign(document.createElement('div'), { className: 'ly-handles' });
  stage.append(layer);
  let busy = false;

  // One pointer drag: move(dx, dy) while dragging, end(dx, dy, moved) in page units.
  function draggable(node, move, end) {
    node.onpointerdown = (e) => {
      if (e.button > 0) return;
      e.preventDefault(); e.stopPropagation(); node.setPointerCapture(e.pointerId); busy = true; node.classList.add('on');
      const from = { x: e.clientX, y: e.clientY };
      node.onpointermove = (m) => move(m.clientX - from.x, m.clientY - from.y);
      node.onpointerup = node.onpointercancel = (u) => {
        node.onpointermove = node.onpointerup = node.onpointercancel = null; busy = false;
        const ok = u.type === 'pointerup', dx = ok ? u.clientX - from.x : 0, dy = ok ? u.clientY - from.y : 0;
        end(dx / Ink.zoom, dy / Ink.zoom, Math.hypot(dx, dy) > 4);
        paint();
      };
    };
    for (const type of ['touchstart', 'mousedown', 'click', 'dblclick']) node.addEventListener(type, (e) => e.stopPropagation());
    return node;
  }
  const place = (node, x, y, w, h) => Object.assign(node.style, { left: `${x}px`, top: `${y}px`, ...(w != null && { width: `${w}px` }), ...(h != null && { height: `${h}px` }) });
  const div = (className, title) => Object.assign(document.createElement('div'), { className, title: title || '' });

  function edge({ band, x, y, w, h }) {
    const row = band.band === 'row', node = div(`ly-handle ${row ? 'row' : 'col'}`, row ? 'Drag to change the height' : 'Drag to change the width');
    const o = Ink.toScreen(row ? x : x + w, row ? y + h : y), z = Ink.zoom;
    if (row) place(node, o.x, o.y - 5, w * z); else place(node, o.x - 5, o.y, null, h * z);
    return draggable(node, (dx, dy) => { node.style.transform = row ? `translateY(${dy}px)` : `translateX(${dx}px)`; },
      (dx, dy, moved) => { if (moved) Bands.commit(LayoutFit.resize(Ink.page.items, Ink.bounds, band.id, row ? 'y' : 'x', band.size + (row ? dy : dx))); });
  }

  // A copy of what is drawn in a screen box, so the content itself appears to travel.
  function snapshot(o, w, h) {
    const out = document.createElement('canvas'), dpr = devicePixelRatio || 1;
    out.width = Math.max(1, Math.round(w * dpr)); out.height = Math.max(1, Math.round(h * dpr));
    const g = out.getContext('2d'), base = stage.getBoundingClientRect();
    for (const c of stage.querySelectorAll('canvas')) {
      const r = c.getBoundingClientRect();
      if (r.width && r.height) g.drawImage(c, (r.left - base.left - o.x) * dpr, (r.top - base.top - o.y) * dpr, r.width * dpr, r.height * dpr);
    }
    return out;
  }
  // The ink of the objects attached to a row or column, drawn where it sits inside it.
  function carried(ids, o, w, h) {
    const out = document.createElement('canvas'), dpr = devicePixelRatio || 1, z = Ink.zoom, mine = new Set(ids);
    out.width = Math.max(1, Math.round(w * dpr)); out.height = Math.max(1, Math.round(h * dpr));
    const g = out.getContext('2d'), light = document.body.classList.contains('light'), zero = Ink.toScreen(0, 0);
    g.setTransform(dpr * z, 0, 0, dpr * z, (zero.x - o.x) * dpr, (zero.y - o.y) * dpr);
    g.lineCap = g.lineJoin = 'round';
    for (const s of Ink.page.items) {
      if (!mine.has(s.o) || s.hb) continue;
      g.strokeStyle = g.fillStyle = s.c === 'rainbow' ? '#c7a6f0' : !light && s.c === '#1b1b1f' ? '#f2f2f2' : s.c;
      if (s.t === 'text') { g.font = `${s.size}px "Segoe UI", sans-serif`; g.textBaseline = 'top'; s.s.split('\n').forEach((line, i) => g.fillText(line, s.x, s.y + i * s.size * 1.3)); continue; }
      g.globalAlpha = s.t === 'hl' ? 0.35 : 1; g.lineWidth = s.w;
      g.beginPath(); g.moveTo(s.p[0], s.p[1]);
      for (let i = 0; i < s.p.length; i += 3) g.lineTo(s.p[i] + 0.1, s.p[i + 1]);
      g.stroke(); g.globalAlpha = 1;
    }
    return out;
  }
  function block(record, o, w, h, lifted, content) {
    const node = div(`ly-block${lifted ? ' lifted' : ''}`), name = document.createElement('b');
    name.textContent = record.name; name.dir = 'auto';
    if (record.tint) node.style.setProperty('--c', record.tint);
    place(node, o.x, o.y, w, h);
    node.append(content || snapshot(o, w, h), name);
    return node;
  }

  // While a row or column is dragged, its neighbours slide aside to show where it will land.
  function bandPreview(record) {
    const axis = record.band, X = axis === 'col', z = Ink.zoom, ids = Bands.peers(record).map((b) => b.id);
    const list = Slots.bandRects(Ink.page.items).filter((r) => ids.includes(r.band.id))
      .map((r) => ({ id: r.band.id, band: r.band, o: Ink.toScreen(r.x, r.y), w: r.w * z, h: r.h * z }))
      .sort((a, b) => (X ? a.o.x - b.o.x : a.o.y - b.o.y));
    const me = list.find((r) => r.id === record.id);
    if (!me) return null;
    const pos = (r) => (X ? r.o.x : r.o.y), size = (r) => (X ? r.w : r.h), shift = (v) => (X ? `translate(${v}px, 0)` : `translate(0, ${v}px)`);
    const gapsAfter = list.map((r, i) => (list[i + 1] ? pos(list[i + 1]) - pos(r) - size(r) : 0));
    const slot = div('ly-drop');
    place(slot, me.o.x, me.o.y, me.w, me.h);
    const members = Bands.members();
    const blocks = new Map(list.map((r) => [r.id, block(r.band, r.o, r.w, r.h, r === me, carried(members.get(r.id) || [], r.o, r.w, r.h))]));
    for (const node of blocks.values()) node.classList.add('band'); // its header already names it
    layer.append(slot, ...blocks.values());
    // Each header travels with its row or column, along its own line.
    const chips = new Map(list.map((r) => [r.id, layer.querySelector(`.ly-chip[data-band="${CSS.escape(r.id)}"]`)]));
    const carry = (id, value) => { for (const node of [blocks.get(id), chips.get(id)]) if (node) node.style.transform = value; };
    // How far it can slide without passing a neighbour, as Bands.drag allows.
    const i = list.indexOf(me), prev = list[i - 1], next = list[i + 1];
    const low = prev ? pos(prev) + size(prev) - pos(me) : Math.min(0, (10 - Math.min(record.at, 10) - Math.max(0, record.at - 10)) * z);
    const high = next ? pos(next) - pos(me) - size(me) : Infinity;
    let order = list, delta = 0, target = pos(me);
    return {
      move(d) {
        const mid = (r) => pos(r) + size(r) / 2, others = list.filter((r) => r !== me);
        const j = others.filter((r) => mid(r) < mid(me) + d).length;
        order = [...others.slice(0, j), me, ...others.slice(j)];
        const swapping = order.some((r, n) => r !== list[n]);
        // Without a swap it stays between its neighbours, so what is shown is where it lands.
        delta = swapping ? d : Math.max(Math.min(low, 0), Math.min(Math.max(high, 0), d));
        let at = pos(list[0]);
        order.forEach((r, n) => {
          if (r === me) target = swapping ? at : pos(me) + delta;
          else carry(r.id, shift(at - pos(r)));
          at += size(r) + gapsAfter[n];
        });
        slot.style.transform = shift(target - pos(me));
        carry(me.id, shift(delta));
      },
      // Settle into the gap, then rearrange the real page.
      drop(ok) {
        const moved = ok && order.some((r, i) => r !== list[i]), node = blocks.get(me.id);
        node.classList.add('settling');
        if (!ok) for (const id of blocks.keys()) carry(id, '');
        else carry(me.id, shift(moved ? target - pos(me) : delta));
        setTimeout(() => {
          busy = false;
          if (moved) {
            const full = ids.filter((id) => id !== me.id), next = order[order.indexOf(me) + 1];
            full.splice(next ? full.indexOf(next.id) : full.indexOf(order.at(-2).id) + 1, 0, me.id);
            Bands.reorder(axis, full);
          } else if (ok) Bands.drag(me.id, delta / z);
          paint();
        }, 200);
      }
    };
  }

  const ICON_OF = { col: 'colBand', row: 'rowBand', zone: 'zone' };
  const kindIcon = (kind) => Object.assign(document.createElement('i'), { className: 'ly-kind', innerHTML: Icons.svg(ICON_OF[kind]) });

  // The header of a row, column or zone: drag to move, click for its properties.
  function chip(record, box, kind, at, count) {
    const node = div(`ly-chip ${kind}`, `${record.name} · drag to move`);
    const o = Ink.toScreen(box.x, box.y), z = Ink.zoom;
    const name = Object.assign(document.createElement('span'), { textContent: record.name, dir: 'auto' });
    const open = () => dispatchEvent(new CustomEvent('layout-open', { detail: { id: record.id, rect: node.getBoundingClientRect() } }));
    const action = (icon, label, run) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', title: label, ariaLabel: label, innerHTML: Icons.svg(icon) });
      b.onpointerdown = (e) => e.stopPropagation();
      b.onclick = (e) => { e.stopPropagation(); run(); };
      return b;
    };
    node.append(kindIcon(kind), name);
    if (kind === 'zone') node.append(action('eye', `Hide ${record.name}`, () => Bands.apply(new Map([[record.id, { off: 1 }]]))), action('down', `Edit ${record.name}`, open));
    else {
      // What the row or column snaps, then how many objects it holds, then its menu.
      if (record.cat) node.append(Meta.dot('category', record.cat));
      for (const tag of Meta.split(record.tags).slice(0, 2)) node.append(Meta.dot('label', tag));
      if (count) node.append(Object.assign(document.createElement('small'), { textContent: count }));
      const filtered = LayoutFilter.active(record.id);
      const more = action('sliders', `Filter, sort and group ${record.name}`, () => BandMenu.open(more, record.id));
      more.ariaHasPopup = 'menu';
      more.classList.toggle('on', filtered);
      node.append(more);
    }
    if (record.tint) node.style.setProperty('--c', record.tint);
    if (at) place(node, at.x, at.y, at.w, at.h);
    else place(node, o.x + 10, o.y + 8);

    node.onpointerdown = (e) => {
      if (e.button > 0) return;
      e.preventDefault(); e.stopPropagation(); node.setPointerCapture(e.pointerId); busy = true;
      const from = { x: e.clientX, y: e.clientY };
      let live = null;
      const start = () => {
        node.classList.add('on'); layer.classList.add('dragging');
        if (kind !== 'zone') return bandPreview(record);
        const b = block(record, o, box.w * z, box.h * z, true);
        layer.append(b);
        return { move: (dx, dy) => { b.style.transform = `translate(${dx}px, ${dy}px) scale(1.02)`; }, drop: () => {} };
      };
      const finish = (u) => {
        node.onpointermove = node.onpointerup = node.onpointercancel = null;
        removeEventListener('keydown', esc, true);
        layer.classList.remove('dragging'); node.classList.remove('on');
        const ok = u?.type === 'pointerup';
        if (!live) { busy = false; return; }
        if (kind !== 'zone') return live.drop(ok);
        busy = false;
        if (ok) moveZone(record, Math.round((u.clientX - from.x) / z), Math.round((u.clientY - from.y) / z));
        paint();
      };
      const esc = (k) => { if (k.key === 'Escape') { k.stopPropagation(); finish(); } };
      addEventListener('keydown', esc, true);
      node.onpointermove = (m) => {
        const dx = m.clientX - from.x, dy = m.clientY - from.y;
        if (!live && Math.hypot(dx, dy) <= 4) return;
        live ||= start();
        if (kind === 'zone') live.move(dx, dy); else live?.move(kind === 'col' ? dx : dy); // one axis only
      };
      node.onpointerup = node.onpointercancel = finish;
    };
    for (const type of ['touchstart', 'mousedown', 'click', 'dblclick']) node.addEventListener(type, (e) => e.stopPropagation());
    return node;
  }

  // A zone takes what is inside it along.
  function moveZone(zone, dx, dy) {
    const items = Ink.page.items, inside = new Set();
    const units = [...Model.visible(items).map((u) => u.strokes), ...Model.loose(items).filter((s) => !s.line).map((s) => [s])];
    for (const strokes of units) {
      const b = strokes.map((s) => Ink.bounds(s)), x = (Math.min(...b.map((v) => v.x0)) + Math.max(...b.map((v) => v.x1))) / 2, y = (Math.min(...b.map((v) => v.y0)) + Math.max(...b.map((v) => v.y1))) / 2;
      if (x >= zone.x && x <= zone.x + zone.w && y >= zone.y && y <= zone.y + zone.h) strokes.forEach((s) => inside.add(s.id));
    }
    Bands.commit(items.map((s) => {
      if (s.id === zone.id) { const { b0, ...rest } = s; return { ...rest, x: s.x + dx, y: s.y + dy }; }
      if (!inside.has(s.id)) return s;
      if (!s.p) return { ...s, x: s.x + dx, y: s.y + dy };
      const { box, p0, ...rest } = s;
      return { ...rest, p: s.p.map((v, i) => (i % 3 === 0 ? v + dx : i % 3 === 1 ? v + dy : v)) };
    }));
  }

  function corner(zone) {
    const node = div('ly-corner', 'Drag to resize'), o = Ink.toScreen(zone.x + zone.w, zone.y + zone.h);
    place(node, o.x - 8, o.y - 8);
    return draggable(node, (dx, dy) => { node.style.transform = `translate(${dx}px, ${dy}px)`; }, (dx, dy, moved) => {
      if (!moved) return;
      const w = Math.max(60, Math.round(zone.w + dx)), h = Math.max(40, Math.round(zone.h + dy));
      let after = Ink.page.items.map((s) => (s.id === zone.id ? { ...s, w } : s));
      if (h !== zone.h) after = LayoutFit.resize(after, Ink.bounds, zone.id, 'y', h);
      Bands.commit(after);
    });
  }

  // A splitter: a line across the whole page that can be dragged.
  function splitter(c) {
    const h = c.split === 'h', node = div(`ly-split ${c.split}`, 'Drag to move the splitter');
    const o = Ink.toScreen(c.at, Slots.fold(c.at, Slots.gaps(Ink.page.items, h ? 'row' : 'col')));
    const v = Ink.toScreen(Slots.fold(c.at, Slots.gaps(Ink.page.items, 'col')), 0);
    if (h) node.style.top = `${o.y - 6}px`; else node.style.left = `${v.x - 6}px`;
    const remove = Object.assign(document.createElement('button'), { type: 'button', title: 'Remove splitter', ariaLabel: 'Remove splitter', innerHTML: Icons.svg('close') });
    remove.onpointerdown = (e) => e.stopPropagation();
    remove.onclick = (e) => { e.stopPropagation(); Ink.swap([c], []); };
    node.append(remove);
    return draggable(node, (dx, dy) => { node.style.transform = h ? `translateY(${dy}px)` : `translateX(${dx}px)`; },
      (dx, dy, moved) => { if (moved) Bands.commit(LayoutFit.split(Ink.page.items, Ink.bounds, c.id, Math.round(h ? dy : dx))); });
  }

  // Like a spreadsheet: each header is joined to its own row or column, and stays in view while it scrolls.
  function headers(items, rects, members) {
    const z = Ink.zoom, W = Math.min(140, Math.max(96, Slots.ROOM.x * z - 16)), H = 32;
    const keep = (v, start, end, size) => Math.min(Math.max(v, Math.min(4, start)), Math.max(start, end - size));
    return rects.map((r) => {
      const o = Ink.toScreen(r.x, r.y), col = r.band.band === 'col', w = r.w * z, h = r.h * z;
      const at = col ? { x: o.x + 2, y: Math.max(4, o.y - H - 2), w: Math.max(64, w - 4), h: H }
        : { x: Math.max(4, o.x - W - 2), y: o.y + 2, w: W, h: Math.max(H, h - 4) };
      const node = chip(r.band, r, r.band.band, at, members.get(r.band.id)?.length);
      node.dataset.band = r.band.id;
      return node;
    });
  }

  // Hidden rows, columns and zones leave a small button where they were folded away, to bring them back.
  function stubs(items, rects) {
    const gx = Slots.gaps(items, 'col'), gy = Slots.gaps(items, 'row'), used = new Map();
    return items.filter((s) => s.off && !s.gone && (s.band || s.slot === 1)).map((s) => {
      const col = s.band === 'col', kind = s.band || 'zone';
      let o;
      if (!s.band) o = Ink.toScreen(s.x, s.y);
      else {
        const other = rects.filter((r) => r.region === Slots.regionOf(items, s));
        const p = Ink.toScreen(col ? Slots.fold(s.at, gx) : other.length ? Math.min(...other.map((r) => r.x)) : s.from ?? 150,
          col ? (other.length ? Math.min(...other.map((r) => r.y)) : s.from ?? 40) : Slots.fold(s.at, gy));
        o = col ? { x: p.x - 22, y: Math.max(4, p.y - 70) } : { x: Math.max(4, p.x - 220), y: p.y - 14 };
      }
      const spot = `${Math.round(o.x)}:${Math.round(o.y)}`, n = used.get(spot) || 0;
      used.set(spot, n + 1);
      const node = Object.assign(document.createElement('button'), { type: 'button', className: `ly-stub ${kind}`, title: `Show ${s.name}`, ariaLabel: `Show ${s.name}` });
      node.innerHTML = Icons.svg(ICON_OF[kind]) + Icons.svg('eyeOff');
      place(node, o.x, o.y + n * 30);
      node.onpointerdown = (e) => e.stopPropagation();
      node.onclick = (e) => { e.stopPropagation(); Bands.apply(new Map([[s.id, { off: 0 }]])); };
      return node;
    });
  }

  function paint() {
    if (busy) return;
    if (View.tab !== 'layout' || !Ink.page) return layer.replaceChildren();
    const rects = Slots.bandRects(Ink.page.items), zones = Slots.list(Ink.page.items).filter((z) => !z.off);
    const members = rects.length ? Bands.members() : new Map();
    layer.replaceChildren(...['h', 'v'].flatMap((d) => Slots.cuts(Ink.page.items, d)).map(splitter), ...rects.map(edge), ...headers(Ink.page.items, rects, members), ...zones.flatMap((z) => [chip(z, z, 'zone'), corner(z)]), ...stubs(Ink.page.items, rects));
  }
  Bus.on(['render', 'open', 'page', 'tab'], Bus.coalesce(paint));
  addEventListener('layout-filter', paint);
})();
