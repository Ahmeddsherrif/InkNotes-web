// Choosing a template: the shared sidebar view (sidemode.js) showing only the Templates notebook, the page read-only on
// the canvas (reader.js), and what can be done with it in the banner. The caller says which actions are offered.
import { SideMode } from './sidemode.js';
import { createReader } from './reader.js';
import { elements, grouped } from './tree.js';
import { icon, make } from './places.js';

export const TemplateView = (() => {
  let host = null, actions = [], sel = {};
  const reader = createReader({
    text: { choose: 'Choose a template to see its objects.', noObjects: 'No objects in this template.', blank: 'Choose a template to read it.' },
    fallback: { template: 'blank', items: [] }
  });
  const name = (p) => p.title || 'Untitled page';
  const search = make('input', { type: 'search', placeholder: 'Find a template', ariaLabel: 'Find a template', oninput: () => { SideMode.render(); search.focus(); } });
  const render = () => SideMode.render();

  function run(action, page) {
    if (!page) return;
    if (action.stay) { action.run(page); return render(); }
    SideMode.leave();
    action.run(page);
  }

  function view() {
    const nb = host.book(), query = search.value.trim().toLowerCase();
    const entries = host.outline(nb), sections = entries.filter((e) => !e.head && e[2] === 'section').map(([x]) => x);
    // a section inside a folded group stays chosen
    const section = nb.sections.find((x) => x.id === sel.section) || sections.find((x) => x.pages.some((p) => !p.special)) || sections[0];
    const pages = query ? nb.sections.flatMap((x) => x.pages).filter((p) => name(p).toLowerCase().includes(query)) : section?.pages || [];
    const page = SideMode.choose(pages, sel.page);
    sel = { section: section?.id, page: page?.id };
    document.getElementById('winTitle').textContent = document.title = nb.name;
    reader.show(page ? { id: page.id, title: name(page), date: host.date(page.created) } : null);

    const branch = ([obj, , kind, depth]) => SideMode.row({ kind, obj, name: obj.name, depth, selected: !query && obj.id === sel.section, shut: kind === 'group' && host.folds.shut(obj.id) }, () => {
      if (kind === 'group') return host.folds.toggle(obj.id);
      search.value = ''; sel = { section: obj.id }; render();
    });
    const buttons = actions.map((action, i) => make('button', { type: 'button', textContent: typeof action.label === 'function' ? action.label(page) : action.label, disabled: !page || !!action.off,
      className: i ? '' : 'side-main', ariaPressed: action.pressed ? String(action.pressed(page)) : null, onclick: () => run(action, page) }));
    const status = actions.map((a) => a.status?.()).find(Boolean);
    return {
      title: nb.name,
      books: { rows: [SideMode.row({ kind: 'book', obj: nb, name: nb.name, selected: true }, render)], empty: '' },
      sections: { rows: elements(entries, branch), empty: 'No sections yet.' },
      pages: { rows: elements(grouped(pages, (p) => p, 'pages'), (p) => SideMode.row({ kind: 'page', obj: p, name: name(p), selected: p.id === page?.id }, () => { sel.page = p.id; render(); })),
        empty: query ? 'No template matches.' : 'No templates in this section.' },
      objects: reader.objects(),
      banner: { back: { label: 'Back to notes' }, mark: icon('page'), title: page ? name(page) : 'Templates', sub: status || 'Read-only preview', actions: [search, ...buttons] }
    };
  }

  // h: { book(), outline(nb), folds, date(time), closed() }. list: [{ label, off, run(page) }], the main one first. A label may depend on the page;
  // stay keeps the view open, pressed marks a switch that is on, status is the line under the title.
  function enter(h, list) {
    SideMode.leave();
    host = h; actions = list; sel = {}; search.value = ''; reader.reset();
    SideMode.enter({ name: 'tplview', reader: 'Template · Read only', view, exit: () => { reader.reset(); const { closed } = host; host = null; closed(); },
      escape: () => { if (!search.value) return false; search.value = ''; render(); return true; } });
  }
  return { enter };
})();
