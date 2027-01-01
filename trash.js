import { Icons } from './icons.js';
import { Store } from './store.js';
import { Ink } from './ink.js';
import { pickable, tick } from './places.js';
import { elements, grouped } from './tree.js';
import { createTrashModel } from './trash-model.js';
import { SideMode } from './sidemode.js';
import { Model } from './model.js';
import { Meta } from './meta.js';

// The trash is a mode of the main window (sidemode.js): the sidebar's columns list what was deleted and the
// page canvas shows it, read-only. What it holds is worked out in trash-model.js.
// The data stays in tree.bin; host.lift() turns something held inside a trashed item into its own entry.
export const Trash = (() => {
  let host = null, model, sel = {}, shown = null, drawn = 0, held = [], picked = '';
  const $ = (id) => document.getElementById(id);
  // one formatter each for every row: making one per row is slow on iPad
  const DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }), OLD = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const day = (at) => {
    const d = new Date(at || 0), now = new Date(), ago = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
    return ago === 0 ? 'today' : ago === 1 ? 'yesterday' : (d.getFullYear() === now.getFullYear() ? DAY : OLD).format(d);
  };
  const inside = (n) => n.kids.reduce((sum, k) => sum + (k.entry ? 1 : inside(k)), 0);
  const note = (n) => (n.entry ? `Deleted ${day(n.entry.at)}` : n.context ? `${inside(n)} deleted` : `In deleted ${n.parent.type === 'book' ? 'notebook' : n.parent.type}`);
  const holds = (n) => !n.context || inside(n) > 0;

  const button = (cls, icon, label, run) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: cls, title: label, onclick: run });
    b.setAttribute('aria-label', label);
    b.innerHTML = `${Icons.svg(icon)}<span>${label}</span>`;
    return b;
  };
  const parts = {};
  function buildBar() {
    parts.all = tick('Select all', { onchange: () => { model.checkAll(parts.all.checked); render(); } });
    const all = document.createElement('label'); all.className = 'tr-all'; all.append(parts.all, 'Select all');
    // what is ticked, or else the page being read
    const targets = () => { const ticked = model.targets(); return ticked.length ? ticked : [model.get(sel.page)].filter((n) => n && !n.context); };
    parts.targets = targets;
    parts.restore = button('tr-restore', 'undo', 'Restore', () => act('restore', targets()));
    parts.purge = button('tr-delete', 'trash', 'Delete forever', () => act('purge', targets()));
    parts.empty = button('tr-empty', 'trash', 'Empty trash', () => act('purge', model.entries()));
    const mark = document.createElement('template'); mark.innerHTML = Icons.svg('trash');
    parts.banner = { back: { label: 'Back to notes' }, mark: mark.content.firstElementChild, title: 'You’re in Trash', actions: [all, parts.restore, parts.purge, parts.empty], actionsClass: 'tr-acts' };
  }

  async function act(verb, list) {
    if (!list.length) return;
    const ids = list.map((n) => n.id);
    const orphan = verb === 'restore' && list.some((n) => !n.entry && !n.context);
    const message = verb === 'purge' ? `Delete ${model.count(list)} forever? This cannot be undone.`
      : `Restore ${model.count(list)}?${orphan ? ' Items taken out of a notebook or section that stays in the trash go to “Misplaced”.' : ''}`;
    if (!(await host.ask(message, null)) || !host) return;
    model.build(); // a sync may have changed the trash while the question was open
    const now = ids.map((id) => model.get(id)).filter(Boolean).sort(model.byRank);
    // deepest first, so that lifting a section does not carry off a page that was chosen on its own
    const entries = new Map([...now].reverse().map((n) => [n, n.entry || host.lift(n.type, n.id, n.parent.id)]));
    model.clear();
    await host[verb](now.map((n) => entries.get(n)).filter(Boolean)); // redraws through render()
  }

  // One sidebar row. Every row with something deleted can be ticked. Ticking a notebook or section that
  // still exists picks what was deleted from it, never the notebook or section itself.
  function row(n, depth = 0) {
    const group = n.type === 'group';
    const el = SideMode.row({ kind: n.type, obj: n.obj, name: n.name, sub: note(n), depth, selected: n.id === sel[n.type], shut: group && sel.shut.has(n.id) }, () => {
      if (group) sel.shut[sel.shut.has(n.id) ? 'delete' : 'add'](n.id);
      else if (n.type === 'book') Object.assign(sel, { book: n.id, section: null, page: null });
      else if (n.type === 'section') Object.assign(sel, { section: n.id, page: null });
      else sel.page = n.id;
      render();
    });
    el.classList.toggle('gone', !!n.entry);
    el.oncontextmenu = (e) => {
      e.preventDefault(); e.stopPropagation();
      if (!holds(n)) return;
      // a container that still exists stands for what was deleted from it
      const list = () => { if (!n.context) return [n]; model.clear(); model.check(n, true); const out = model.targets(); model.clear(); return out; };
      host.menu(e.clientX, e.clientY, [[n.name], ['Restore', () => act('restore', list())], ['Danger'], ['Delete forever', () => act('purge', list()), { danger: true }]]);
    };
    const wrap = pickable(el, { label: `Select ${n.name}`, checked: model.isChecked(n), partly: model.isPartly(n), off: !holds(n), onChange: (on) => { model.check(n, on); render(); } });
    return wrap;
  }

  const render = () => { if (host) SideMode.render(); };
  function view() {
    const roots = model.build().filter(holds); // only what has something deleted is shown
    const book = SideMode.choose(roots, sel.book);
    const walk = (list, depth = 0) => list.filter((n) => n.type !== 'page' && holds(n)).flatMap((n) => [[n, depth], ...(n.type === 'group' && !sel.shut.has(n.id) ? walk(n.kids, depth + 1) : [])]);
    const all = (list) => list.flatMap((n) => [n, ...all(n.kids)]);
    const sections = book ? all(book.kids).filter((n) => n.type === 'section' && holds(n)) : [];
    const section = SideMode.choose(sections, sel.section);
    const pages = section ? section.kids.filter((n) => n.type === 'page') : [];
    const page = SideMode.choose(pages, sel.page);
    Object.assign(sel, { book: book?.id, section: section?.id, page: page?.id });

    $('winTitle').textContent = document.title = 'Trash';

    const ticked = model.targets(), none = !model.entries().length;
    parts.restore.disabled = parts.purge.disabled = !parts.targets().length;
    parts.all.checked = !none && model.allChecked(); parts.all.disabled = parts.empty.disabled = none;
    show(page, none);
    return {
      title: book?.name || 'Trash',
      books: { rows: elements(grouped(roots, (n) => n.obj, 'notebooks'), (n) => row(n)), empty: '' },
      sections: { rows: book ? walk(book.kids).map(([n, depth]) => row(n, depth)) : [], empty: '' },
      pages: { rows: pages.map((n) => row(n)), empty: '' },
      objects: objects(),
      banner: { ...parts.banner, sub: ticked.length ? `${model.count(ticked)} selected` : none ? 'The trash is empty' : 'Deleted pages are read-only' }
    };
  }

  // The Objects column lists what is on the page being read.
  const objects = () => ({ empty: sel.page ? 'No objects on this page.' : 'Choose a deleted page to see its objects.', items: held.map(({ obj, strokes }) => ({
    strokes, name: obj.name || 'Unnamed object', extra: [Meta.marksOf(obj)], selected: picked === obj.id,
    open: () => { picked = obj.id; Ink.focusObject(obj.id, true); SideMode.objects(objects()); }
  })) });

  // The page canvas, read-only. It is only reloaded when another page is chosen.
  async function show(n, none) {
    const key = n ? n.id : none ? 'empty' : 'none';
    if (key === shown) return;
    shown = key; held = []; picked = ''; SideMode.objects(objects());
    const turn = ++drawn, data = n ? await Store.get('page:' + n.id) : null;
    if (turn !== drawn || !host) return;
    Ink.load(data ? { ...data, items: data.items || [] } : null, n ? { title: n.obj.title, date: host.date(n.obj.created), editable: false } : {});
    held = Model.withInk(data?.items || [], () => true).filter((r) => !r.obj.row && !r.obj.sheet && r.strokes.length);
    SideMode.objects(objects());
    $('empty').hidden = !!data;
    $('empty').textContent = n ? 'This page has no content stored on this device.' : none ? 'The trash is empty.' : 'Choose a deleted page to read it.';
  }

  function enter(h) {
    if (host) return;
    SideMode.leave();
    host = h;
    model = createTrashModel(h);
    model.clear(); sel = { shut: new Set() }; shown = null; held = []; picked = '';
    if (!parts.banner) buildBar();
    Ink.readOnly = true;
    // Esc clears the ticks first
    SideMode.enter({ name: 'trash', view, exit: closed, escape: () => { if (!model.targets().length) return false; model.clear(); render(); return true; } });
  }
  function closed() {
    const { exit } = host;
    host = null; drawn++;
    Ink.readOnly = false;
    exit();
  }
  const leave = () => { if (host) SideMode.leave(); };

  return { enter, leave, render, get on() { return !!host; } };
})();
