// What the trash holds, as places.js nodes, and what is ticked in it. No page elements here.
// host: { bin(), live() }
const RANK = { book: 0, group: 1, section: 2, page: 3 };
const WORDS = { book: 'notebook', group: 'section group' };

export function createTrashModel(host) {
  let nodes = new Map(), roots = [];
  const checked = new Set();

  function add(type, obj, parent, extra = {}) {
    const n = { id: obj.id, type, obj, parent, kids: [], name: obj.name || obj.title || 'Untitled', ...extra };
    n.nb = parent ? parent.nb : obj;
    if (type === 'page') n.sec = parent.obj;
    nodes.set(n.id, n); (parent ? parent.kids : roots).push(n);
    return n;
  }
  const addPages = (sec, pages = []) => pages.forEach((p) => add('page', p, sec));
  const addSections = (parent, list = []) => list.forEach((s) => addPages(add('section', s, parent), s.pages));

  // A notebook or section that still exists is shown only to hold what was trashed out of it.
  function build() {
    nodes = new Map(); roots = [];
    const live = host.live();
    const context = (type, obj, parent) => nodes.get(obj.id) || add(type, obj, parent, { context: true });
    const bookFor = (id) => context('book', live.find((b) => b.id === id) || { id: id || '?book', name: 'Unknown notebook' }, null);
    const sectionFor = (id) => {
      const nb = live.find((b) => b.sections.some((s) => s.id === id));
      return context('section', nb?.sections.find((s) => s.id === id) || { id: id || '?section', name: 'Unknown section' }, bookFor(nb?.id));
    };
    // Inbox and GTD System are always listed, laid out as in the sidebar. They are only the way to what was
    // deleted inside them: containers that still exist are never a target of Restore or Delete.
    for (const b of live.filter((x) => x.special)) {
      const book = context('book', b, null);
      const group = (g) => nodes.get(g.id) || context('group', g, (b.groups || []).find((x) => x.id === g.group) ? group(b.groups.find((x) => x.id === g.group)) : book);
      (b.groups || []).forEach(group);
      for (const s of b.sections) context('section', s, nodes.get(s.group) || book);
    }
    for (const e of [...host.bin()].sort((a, b) => RANK[a.kind] - RANK[b.kind])) {
      const parent = e.kind === 'book' ? null : nodes.get(e.from) || (e.kind === 'page' ? sectionFor(e.from) : bookFor(e.from));
      const n = add(e.kind, e.item, parent, { entry: e });
      if (e.kind === 'section') addPages(n, e.item.pages);
      else if (e.kind !== 'page') addSections(n, e.item.sections);
    }
    for (const id of checked) if (!nodes.has(id)) checked.delete(id);
    return roots;
  }

  const under = (n) => n.kids.flatMap((k) => [k, ...under(k)]);
  // Whether there is anything deleted here: empty containers do not count towards "all ticked".
  const holds = (n) => !n.context || n.kids.some(holds);
  function check(n, on) {
    for (const x of [n, ...under(n)]) checked[on ? 'add' : 'delete'](x.id);
    for (let p = n.parent; p; p = p.parent) checked[p.kids.filter(holds).every((k) => checked.has(k.id)) ? 'add' : 'delete'](p.id);
  }
  // What an action really works on: trashed entries, and held items whose container is not ticked.
  const targets = () => [...checked].map((id) => nodes.get(id)).filter((n) => !n.context && (n.entry || !checked.has(n.parent.id)));
  const count = (list) => {
    const all = new Set(list.flatMap((n) => [n, ...under(n)]).filter((n) => !n.context));
    return Object.keys(RANK).map((type) => {
      const c = [...all].filter((n) => n.type === type).length;
      return c ? `${c} ${WORDS[type] || type}${c > 1 ? 's' : ''}` : '';
    }).filter(Boolean).join(', ');
  };

  return {
    build, check, targets, count,
    get: (id) => nodes.get(id),
    entries: () => [...nodes.values()].filter((n) => n.entry),
    isChecked: (n) => checked.has(n.id),
    isPartly: (n) => !checked.has(n.id) && under(n).some((k) => checked.has(k.id)),
    allChecked: () => roots.some(holds) && roots.filter(holds).every((n) => checked.has(n.id)),
    checkAll: (on) => roots.forEach((n) => check(n, on)),
    clear: () => checked.clear(),
    byRank: (a, b) => RANK[a.type] - RANK[b.type]
  };
}
