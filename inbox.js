// Inbox rules in one place: the permanent Inbox notebook and In Basket section, automatic page names,
// and the item changes behind moving objects from one page to another.
const Inbox = (() => {
  const BOOK = 'inbox', SECTION = 'in-basket';
  const locked = (id) => id === BOOK || id === SECTION;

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
    Object.assign(book, { name: 'Inbox', open: book.open ?? true, trash: 0 });
    section ||= { id: SECTION, color: '#4f8cff', template: 'blank', pages: [] };
    Object.assign(section, { name: 'In Basket', trash: 0 }); if (section.group) section.group = '';
    if (!book.sections.includes(section)) book.sections.unshift(section);
    tree.notebooks = [book, ...tree.notebooks.filter((n) => n !== book)];
    if (tree.shut) delete tree.shut[BOOK];
    // Older automatic names get their week day.
    const rename = (node) => {
      if (!node) return;
      if (node.title && isAuto(node.title)) node.title = named(node.title);
      for (const k of ['sections', 'pages']) (node[k] || []).forEach(rename);
    };
    tree.notebooks.forEach(rename); (tree.bin || []).forEach((e) => rename(e.item));
    if (tree.daily) tree.daily.day = tree.daily.day.slice(0, 8);
    arrange(tree);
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
  return { arrange, shortcut, release, BOOK, SECTION, locked, ensure, isAuto, nextTitle, below, without };
})();
