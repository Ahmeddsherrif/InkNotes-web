import { Ink } from './ink.js';
// Inbox rules in one place: the permanent Inbox notebook and In Basket section, automatic page names,
// and the item changes behind moving objects from one page to another.
export const Inbox = (() => {
  const BOOK = 'inbox', SECTION = 'in-basket';
  // The GTD System notebook is permanent too. Its groups, sections and lists, in the order shown:
  const GTD = 'gtd';
  const CONTEXTS = ['@Anywhere', '@Calls', '@Computer', '@Errands', '@Office', '@Home', '@Agendas', '@Read-Review'];
  const contextPage = (c) => 'gtd-next-' + c.replace(/[^\w]/g, '').toLowerCase();
  const LISTS = [ // [group id, group name, [[section id, name, colour, [[page id, title]]]]]
    ['gtd-g-act', '1 · Do', [
      ['gtd-next', 'Next Actions', '#3fb37f', CONTEXTS.map((c) => [contextPage(c), c])],
      ['gtd-calendar', 'Calendar', '#e5675f', [['gtd-calendar-list', 'Calendar'], ['gtd-tickler-list', 'Tickler']]],
      ['gtd-waiting', 'Waiting For', '#d99a3d', [['gtd-waiting-list', 'Waiting For']]]]],
    ['gtd-g-plan', '2 · Plan', [
      ['gtd-projects', 'Projects', '#4f8cff', [['gtd-projects-list', 'Projects list']]],
      ['gtd-someday', 'Someday Maybe', '#a071e8', [['gtd-someday-list', 'Someday Maybe']]]]],
    ['gtd-g-keep', '3 · Keep', [
      ['gtd-reference', 'Reference', '#8e95a7', [['gtd-reference-list', 'General reference'], ['gtd-checklists', 'Checklists']]],
      ['gtd-archive', 'Done', '#e0699f', [['gtd-done-list', 'Done'], ['gtd-trash-list', 'Trash']]]]]
  ];
  // The Templates notebook is permanent as well, and otherwise an ordinary notebook: its pages are the templates.
  const TEMPLATES = 'tpl-book', TEMPLATES_FIRST = 'tpl-general';
  // Its built-in section holds the Blank template, whose content can never change.
  const BLANK = 'tpl-blank', BASICS = ['tpl-basics', 'Basics', '#a071e8', [[BLANK, 'Blank']]];
  const READONLY = new Set([BLANK]);
  const frozen = (id) => READONLY.has(id);
  const FIXED = new Set([BOOK, SECTION, GTD, TEMPLATES, BASICS[0], BLANK, ...LISTS.flatMap(([g, , secs]) => [g, ...secs.flatMap(([s, , , pages]) => [s, ...pages.map((p) => p[0])])])]);
  // `special` on a notebook, group, section or page marks it as built in: it cannot be renamed, moved,
  // closed or deleted, and the lists show it apart from the person's own. A notebook's also sets its look.
  const LOOKS = { [BOOK]: { icon: 'inbox', colour: '#ffb340' }, [GTD]: { icon: 'table', colour: '#3fb37f' }, [TEMPLATES]: { icon: 'page', colour: '#a071e8' } };
  let marked = FIXED;
  const locked = (id) => marked.has(id);
  const collect = (list, into = []) => {
    for (const x of list || []) { if (x.special) into.push(x.id); for (const k of ['groups', 'sections', 'pages']) collect(x[k], into); }
    return into;
  };

  // Takes an item out of wherever it is, trashed ones included. `held` are lists already detached from the tree.
  function pull(tree, id, ...held) {
    const from = (list) => {
      const i = (list || []).findIndex((x) => x.id === id);
      if (i > -1) return list.splice(i, 1)[0];
      for (const x of list || []) for (const k of ['groups', 'sections', 'pages']) { const found = from(x[k]); if (found) return found; }
      return null;
    };
    let found = null;
    for (const list of [...held, tree.notebooks]) found ||= from(list);
    for (let i = 0; !found && i < (tree.bin || []).length; i++) {
      if (tree.bin[i].item.id === id) [{ item: found }] = tree.bin.splice(i, 1);
      else found = from([tree.bin[i].item]);
    }
    if (found) found.trash = 0;
    return found;
  }
  // The fixed entries first and in their order; whatever the person added stays after them.
  const ordered = (fixed, list) => [...fixed, ...(list || []).filter((x) => !fixed.includes(x))];
  // A built-in section with its built-in pages first; whatever the person adds to it stays after them.
  function builtIn(take, [sid, name, color, pages], place = {}) {
    const sec = take(sid) || { id: sid, color, template: 'blank', pages: [] };
    Object.assign(sec, { name, ...place, trash: 0, special: true });
    const fixed = pages.map(([pid, title]) => Object.assign(take(pid, sec.pages) || { id: pid, created: Date.now() }, { title, trash: 0, special: true }));
    sec.pages = ordered(fixed, sec.pages);
    return sec;
  }
  function ensureGtd(tree) {
    const book = pull(tree, GTD) || { id: GTD, open: true, sections: [] };
    Object.assign(book, { name: 'GTD System', open: book.open ?? true, trash: 0, special: LOOKS[GTD] });
    const groups = [], sections = [];
    const take = (id, ...more) => pull(tree, id, book.groups, book.sections, sections, ...more);
    for (const [gid, gname, list] of LISTS) {
      const group = take(gid) || { id: gid };
      Object.assign(group, { name: gname, special: true }); if (group.group) group.group = '';
      groups.push(group);
      for (const entry of list) sections.push(builtIn(take, entry, { group: gid }));
    }
    // Project planning pages used to have a section of their own.
    const support = take('gtd-support');
    if (support) sections.find((s) => s.id === 'gtd-projects').pages.push(...support.pages);
    book.groups = ordered(groups, book.groups);
    book.sections = ordered(sections, book.sections);
    tree.notebooks.splice(1, 0, book);
    if (tree.shut) delete tree.shut[GTD];
  }

  function ensureTemplates(tree) {
    let book = pull(tree, TEMPLATES);
    // The first section is made once, with the notebook. After that the sections are the person's own.
    book ||= { id: TEMPLATES, open: true, sections: [{ id: TEMPLATES_FIRST, name: 'General', color: '#a071e8', template: 'blank', pages: [] }] };
    Object.assign(book, { name: 'Templates', open: book.open ?? true, trash: 0, special: LOOKS[TEMPLATES] });
    const basics = builtIn((id, ...more) => pull(tree, id, book.sections, ...more), BASICS, { group: '' });
    book.sections = ordered([basics], book.sections);
    tree.notebooks.splice(2, 0, book);
    if (tree.shut) delete tree.shut[TEMPLATES];
    adopt(tree, book);
  }
  // Templates from the earlier library become pages here. They keep their ids, so their ink and every section default stay.
  function adopt(tree, book) {
    const old = (tree.templates || []).filter((t) => t.created); // the very first format is converted by library.js
    if (!old.length) return;
    const has = (list, id) => (list || []).some((x) => x.id === id || ['sections', 'pages'].some((k) => has(x[k], id)));
    for (const t of old) {
      if (has(tree.notebooks, t.id) || has((tree.bin || []).map((e) => e.item), t.id)) continue;
      const cat = (tree.tcats || []).find((c) => c.id === t.cat);
      const sid = cat ? `tpl-cat-${cat.id}` : TEMPLATES_FIRST;
      let sec = book.sections.find((s) => s.id === sid);
      if (!sec) book.sections.push(sec = pull(tree, sid) || { id: sid, name: cat?.name || 'General', color: '#a071e8', template: 'blank', pages: [] });
      sec.pages.push({ id: t.id, title: t.name, created: t.created, ...(t.fav && { pin: 1 }), ...(cat && { cat: cat.name }) });
    }
    tree.templates = tree.templates.filter((t) => !t.created);
    tree.adopted = true; // library.js saves and syncs the change
  }

  // Creates, restores or puts back whatever is missing. Safe to call after any change to the tree.
  function ensure(tree) {
    let book = tree.notebooks.find((n) => n.id === BOOK), section;
    // An older version on another device may have trashed or moved them.
    for (const entry of [...(tree.bin || [])]) {
      const inside = entry.item.sections?.find((s) => s.id === SECTION);
      if (entry.item.id !== BOOK && entry.item.id !== SECTION && !inside) continue;
      if (entry.item.id === BOOK) book ||= entry.item;
      else {
        section = inside || entry.item;
        if (inside) { entry.item.sections = entry.item.sections.filter((s) => s !== inside); section.trash = 0; continue; }
      }
      entry.item.trash = 0; tree.bin.splice(tree.bin.indexOf(entry), 1);
    }
    for (const n of tree.notebooks) {
      const found = n.sections.find((s) => s.id === SECTION);
      if (found) { section = found; if (n.id !== BOOK) n.sections = n.sections.filter((s) => s !== found); }
    }
    book ||= { id: BOOK, open: true, sections: [] };
    Object.assign(book, { name: 'Inbox', open: book.open ?? true, trash: 0, special: LOOKS[BOOK] });
    section ||= { id: SECTION, color: '#4f8cff', template: 'blank', pages: [] };
    Object.assign(section, { name: 'In Basket', trash: 0, special: true }); if (section.group) section.group = '';
    if (!book.sections.includes(section)) book.sections.unshift(section);
    tree.notebooks = [book, ...tree.notebooks.filter((n) => n !== book)];
    if (tree.shut) delete tree.shut[BOOK];
    ensureGtd(tree);
    ensureTemplates(tree);
    // Older automatic names get their week day.
    const rename = (node) => {
      if (!node) return;
      if (node.title && isAuto(node.title)) node.title = named(node.title);
      for (const k of ['sections', 'pages']) (node[k] || []).forEach(rename);
    };
    tree.notebooks.forEach(rename); (tree.bin || []).forEach((e) => rename(e.item));
    if (tree.daily) tree.daily.day = tree.daily.day.slice(0, 8);
    arrange(tree);
    marked = new Set(collect(tree.notebooks));
  }

  // In Basket is always oldest first, so the newest day is at the bottom. Year counts before month.
  function order(p) {
    const m = /^(\d\d)\/(\d\d)\/(\d\d).* - (\d+)$/.exec(p.title);
    if (m) return [`${m[3]}${m[1]}${m[2]}`, Number(m[4])];
    const d = new Date(p.created || 0); // a page moved here with its own name goes by its date
    return [`${two(d.getFullYear() % 100)}${two(d.getMonth() + 1)}${two(d.getDate())}`, 1e9];
  }
  function arrange(tree) {
    const section = tree.notebooks.flatMap((n) => n.sections).find((s) => s.id === SECTION);
    section?.pages.sort((a, b) => { const [x, i] = order(a), [y, j] = order(b); return x.localeCompare(y) || i - j || (a.created || 0) - (b.created || 0); });
  }

  // Page names: "mm/dd/yy [Week Day] - 00", counting up through the day and starting again the next.
  const AUTO = /^\d\d\/\d\d\/\d\d( \[[A-Za-z]+\])? - \d\d+$/;
  const isAuto = (title) => AUTO.test(title);
  const two = (n) => String(n).padStart(2, '0');
  const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const weekday = (day) => { const [m, d, y] = day.split('/').map(Number); return WEEK[new Date(2000 + y, m - 1, d).getDay()]; };
  const named = (title) => { const day = title.slice(0, 8); return `${day} [${weekday(day)}] - ${title.split(' - ')[1]}`; };
  function nextTitle(tree, now = new Date()) {
    const day = `${two(now.getMonth() + 1)}/${two(now.getDate())}/${two(now.getFullYear() % 100)}`;
    const pages = [];
    const walk = (node) => { if (!node) return; if (node.title) pages.push(node.title); for (const k of ['sections', 'pages']) (node[k] || []).forEach(walk); };
    tree.notebooks.forEach(walk); (tree.bin || []).forEach((e) => walk(e.item));
    const used = pages.filter((t) => isAuto(t) && t.startsWith(day)).map((t) => Number(t.split(' - ')[1]));
    const n = Math.max(tree.daily?.day === day ? tree.daily.next : 0, ...used.map((x) => x + 1));
    tree.daily = { day, next: n + 1 }; // a number is not handed out twice, even after its page is deleted
    return `${day} [${weekday(day)}] - ${two(n)}`;
  }

  // Shifts the ink of packed objects so that it starts under the last thing on the destination page.
  function below(file, items) {
    const ink = file.objects.flatMap((o) => o.ink);
    if (!ink.length) return file;
    const bottom = Math.max(100, ...items.filter((s) => s.t !== 'obj').map((s) => Ink.bounds(s).y1));
    const dy = bottom + 40 - Math.min(...ink.map((s) => Ink.bounds(s).y0));
    const shift = (s) => (s.p ? { ...s, p: s.p.map((v, i) => (i % 3 === 1 ? Math.round((v + dy) * 10) / 10 : v)) } : { ...s, y: s.y + dy });
    return { ...file, objects: file.objects.map((o) => ({ ...o, ink: o.ink.map(shift) })) };
  }
  // The page without these objects. A row that linked only to them has moved along with them.
  function without(items, ids) {
    const gone = new Set(ids), keep = (list) => list.filter((id) => !gone.has(id));
    return items.filter((s) => !gone.has(s.id) && !gone.has(s.o) && !(s.row && s.links?.length && !keep(s.links).length))
      .map((s) => (s.links?.some((id) => gone.has(id)) ? { ...s, links: keep(s.links) } : s));
  }
  // The quick-capture shortcut, chosen in Settings and remembered on this device.
  const KEY = 'inknotes.quickKey';
  const shortcut = {
    get() {
      try {
        if (!localStorage.getItem(KEY + '.q')) { localStorage.setItem(KEY + '.q', '1'); if (localStorage.getItem(KEY) === 'Ctrl+M') localStorage.removeItem(KEY); } // the old default, saved
        return localStorage.getItem(KEY) || 'Ctrl+Q';
      } catch { return 'Ctrl+Q'; }
    },
    set(value) { try { localStorage.setItem(KEY, value); } catch { /* private mode */ } },
    // "Ctrl+Shift+K" for a key press, or '' when it cannot be a shortcut.
    of(e) {
      const key = /^Key[A-Z]$|^Digit\d$/.test(e.code) ? e.code.slice(-1) : /^F\d\d?$/.test(e.key) ? e.key : '';
      const ctrl = e.ctrlKey || e.metaKey;
      if (!key || (!ctrl && !e.altKey && key.length === 1)) return '';
      return [ctrl && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', key].filter(Boolean).join('+');
    }
  };
  // Hands the last number out again, when the page that took it was never used.
  function release(tree, title) {
    const day = title.slice(0, 8), n = title.split(' - ')[1];
    if (tree.daily?.day === day && tree.daily.next === Number(n) + 1) tree.daily.next = Number(n);
  }
  return { arrange, shortcut, release, BOOK, SECTION, GTD, TEMPLATES, BLANK, frozen, LISTS, CONTEXTS, contextPage, locked, ensure, isAuto, nextTitle, below, without };
})();
