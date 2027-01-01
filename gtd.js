import { Bus } from './events.js';
import { Inbox } from './inbox.js';
import { Ink } from './ink.js';
import { ObjectNode } from './object-node.js';
import { Meta } from './meta.js';
import { Log } from './log.js';
import { ObjectPanel } from './objects.js';
import { Detect } from './detect.js';
import { Model } from './model.js';
// Getting Things Done (David Allen) on top of objects: collect, process, organize, review, do.
// An object's decision is kept on it as JSON text in `gtd` and shown in the page's sheet (Category, Labels,
// Next action, Project, Due, Waiting on). The lists are ordinary pages in the "GTD System" notebook.
export const GTD = (() => {
  let host = null;
  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k !== null && k !== undefined && k !== false)); return e; };
  const btn = (text, run, className = '') => el('button', { type: 'button', textContent: text, onclick: run, className });

  // ---------- the structure ----------
  // The permanent GTD System notebook is laid out in inbox.js.
  const { CONTEXTS, contextPage: slug, LISTS } = Inbox;
  const SECTIONS = LISTS.flatMap(([, , list]) => list);
  const BUCKETS = { // bucket -> [category, page]
    next: ['Next Action'], waiting: ['Waiting For', 'gtd-waiting-list'], calendar: ['Calendar', 'gtd-calendar-list'],
    tickler: ['Tickler', 'gtd-tickler-list'], someday: ['Someday/Maybe', 'gtd-someday-list'], reference: ['Reference', 'gtd-reference-list'],
    project: ['Project', 'gtd-projects-list'], done: ['Done', 'gtd-done-list'], trash: ['Trash', 'gtd-trash-list']
  };
  // Puts back anything missing, for instance after a sync with an older version.
  function ensure() {
    const before = JSON.stringify(host.tree().notebooks);
    Inbox.ensure(host.tree());
    if (JSON.stringify(host.tree().notebooks) !== before) host.saveTree();
  }
  const planning = () => (sectionOf('gtd-projects')?.pages || []).filter((p) => p.id !== 'gtd-projects-list');

  // ---------- reading ----------
  const parse = (text) => { try { return JSON.parse(text) || {}; } catch { return {}; } };
  const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const sectionOf = (id) => host.tree().notebooks.flatMap((n) => n.sections).find((s) => s.id === id);
  const top = (strokes) => Math.min(...strokes.map((s) => Ink.bounds(s).y0));
  async function recordsOn(page) {
    const items = (await host.read(page.id))?.items || [];
    return Model.withInk(items).map((r) => ({ page, ...r, g: parse(r.obj.gtd) }))
      .sort((a, b) => top(a.strokes) - top(b.strokes));
  }
  async function all() {
    await host.flush();
    const out = [];
    for (const [id] of [[Inbox.SECTION], ...SECTIONS]) for (const page of sectionOf(id)?.pages || []) out.push(...await recordsOn(page));
    return out;
  }
  // In Basket objects not yet decided on, and In Basket pages with ink that is not an object yet.
  async function inbasket() {
    await host.flush();
    const waiting = [], loose = [];
    for (const page of sectionOf(Inbox.SECTION)?.pages || []) {
      const items = (await host.read(page.id))?.items || [], ids = new Set(items.filter((s) => s.t === 'obj').map((s) => s.id));
      if (items.some((s) => s.t !== 'obj' && !s.tp && !ids.has(s.o))) loose.push(page);
      waiting.push(...(await recordsOn(page)).filter((r) => !r.g.b));
    }
    return { waiting, loose };
  }
  const named = (r) => r.obj.name || 'Unnamed object';
  const generic = (name) => /^(Object|Row|Column) \d+$/.test(name || '');

  // ---------- writing ----------
  const COLS = [['Name', 'text'], ['Category', 'category'], ['Labels', 'labels'], ['Status', 'list'], ['Next action', 'text'], ['Project', 'text'], ['Due', 'date'], ['Waiting on', 'text']]
    .map(([name, type]) => ({ name, type, ...(name === 'Status' && { options: ['To do', 'Doing', 'Done'] }) }));
  // The object as a node carrying its decision, ready to be put on a list.
  function decided(node, g, name) {
    // A decision never changes the category or labels: those are the person's own.
    const category = node.category || '', labels = node.labels || [];
    const values = Object.assign({}, ...(node.sheet?.rows || []).map((r) => r.values), {
      Name: name, Category: category, Labels: labels.join('; '), Status: g.b === 'done' ? 'Done' : 'To do',
      'Next action': g.next || '', Project: g.project || '', Due: g.due || '', 'Waiting on': g.who || ''
    });
    const columns = [...COLS, ...(node.sheet?.columns || []).filter((c) => !COLS.some((k) => k.name === c.name || (ObjectNode.SINGLE[k.type] && k.type === c.type)))];
    return { ...node, name, category, labels, gtd: JSON.stringify(g), sheet: { columns, rows: [{ id: node.id, objects: [node.id], values }] } };
  }
  const put = (pageId, node) => host.edit(pageId, (items) => {
    const records = ObjectNode.unpack(Inbox.below({ format: 'inknotes.objects', version: 1, objects: [node] }, items), items, host.uid);
    const changed = new Map(records.map((r) => [r.id, r]));
    return [...items.map((s) => changed.get(s.id) || s), ...records.filter((r) => !items.some((s) => s.id === r.id))];
  });
  const pageFor = (g) => (g.b === 'next' ? slug(CONTEXTS.includes(g.context) ? g.context : '@Anywhere') : BUCKETS[g.b][1]);
  // Applies a decision: the object moves to its list. The copy is saved before the original goes.
  async function file(record, g, name, pageId) {
    ensure(); await host.flush();
    const items = (await host.read(record.page.id))?.items || [], obj = items.find((s) => s.id === record.obj.id);
    if (!obj) return;
    const to = pageId || pageFor(g);
    const stamp = { ...g, at: record.g.b === g.b && record.g.at ? record.g.at : today(), rev: today() };
    const node = decided(ObjectNode.pack(obj, items), stamp, name);
    if (to === record.page.id) {
      await host.edit(to, (list) => list.map((s) => {
        if (s.id === obj.id) return { ...s, name, gtd: node.gtd };
        if (!s.row || !s.links?.includes(obj.id)) return s;
        const v = node.sheet.rows[0].values;
        return COLS.reduce((row, c) => ObjectNode.write(row, c, v[c.name] || ''), s);
      }));
    } else {
      await put(to, node);
      await host.edit(record.page.id, (list) => Inbox.without(list, [obj.id]));
    }
    host.saveTree();
    Log.audit(`Processed “${name}” → ${BUCKETS[g.b][0]}`);
  }
  const line = (text, y, size = 20) => ({ id: host.uid(), t: 'text', x: 40, y, size, c: '#1b1b1f', s: text });
  // A typed object, for things that start as words: a project, or a next action added during a review.
  const typedNode = (name, g) => decided({ format: 'inknotes.object', version: 1, id: host.uid(), name, colour: '', hidden: false, fields: {}, created: Date.now(), links: [], ink: [line(name, 140)], sheet: { columns: [], rows: [] }, styles: {} }, { ...g, at: today(), rev: today() }, name);
  // A new project goes on the Projects list and gets a support page laid out by the Natural Planning Model.
  async function addProject(name) {
    ensure();
    const known = (await all()).some((r) => r.g.b === 'project' && named(r).toLowerCase() === name.toLowerCase());
    if (known) return;
    await put('gtd-projects-list', typedNode(name, { b: 'project' }));
    const page = { id: host.uid(), title: name, created: Date.now() };
    const parts = ['1. Purpose and principles: why, and within what limits?', '2. Outcome vision: what does "done" look like?', '3. Brainstorm: every idea, no judging', '4. Organize: pieces, order, priorities', '5. Next actions: what moves this forward now?'];
    await host.edit(page.id, () => parts.map((t, i) => line(t, 140 + i * 180, 18)));
    sectionOf('gtd-projects').pages.push(page);
    host.saveTree();
  }

  // ---------- dialog ----------
  let dlg = null, keys = [];
  const SVG = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
  const ICON = {
    yes: 'M5 12l5 5 9-10', someday: 'M12 3a6 6 0 0 0-3 11v3h6v-3a6 6 0 0 0-3-11zM10 21h4', reference: 'M6 3h13v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM4 19a2 2 0 0 1 2-2h13',
    date: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13', one: 'M5 12h14M13 6l6 6-6 6', project: 'M3 6h7l2 3h9v10H3z',
    now: 'M13 3 4 14h6l-1 7 9-11h-6z', delegate: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M16 8h6M19 5l3 3-3 3', list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01'
  };
  function screen(title, kids, { sub = '', progress = null } = {}) {
    if (!dlg) {
      dlg = el('dialog', { className: 'gtd' });
      dlg.addEventListener('close', (e) => { if (e.target === dlg) { dlg.remove(); dlg = null; keys = []; badge(); } });
      // number keys choose a tile, unless something is being typed
      dlg.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.target.matches('input') || e.ctrlKey || e.metaKey || e.altKey) return;
        const tile = keys[Number(e.key) - 1];
        if (tile) { e.preventDefault(); tile.click(); }
      });
      document.body.append(dlg);
    }
    keys = [];
    const x = btn('✕', () => dlg.close(), 'gtd-x'); x.setAttribute('aria-label', 'Close');
    dlg.replaceChildren(el('header', {}, el('div', {}, el('h3', { textContent: title }), sub ? el('small', { textContent: sub }) : null), x,
      progress === null ? null : el('progress', { max: 1, value: progress })), el('div', { className: 'gtd-body' }, ...kids.flat(Infinity).filter(Boolean)));
    keys = [...dlg.querySelectorAll('.gtd-tile')];
    keys.forEach((t, i) => { if (i < 9) t.append(el('kbd', { textContent: i + 1 })); });
    if (!dlg.open) dlg.showModal();
    (dlg.querySelector('[data-focus]') || keys[0])?.focus();
  }
  const close = () => dlg?.close();
  const row = (...kids) => el('div', { className: 'gtd-row' }, ...kids);
  const say = (text, className = '') => el('p', { textContent: text, className });
  const ink = (r) => el('div', { className: 'gtd-ink' }, ObjectPanel.thumb(r.strokes));
  function tile(icon, title, hint, run, className = '') {
    const b = el('button', { type: 'button', className: `gtd-tile ${className}`, onclick: run });
    b.innerHTML = SVG(ICON[icon]);
    b.append(el('span', {}, el('b', { textContent: title }), el('small', { textContent: hint })));
    return b;
  }
  const tiles = (...kids) => el('div', { className: 'gtd-tiles' }, ...kids);
  function input(props, enter) {
    const i = el('input', { autocomplete: 'off', ...props });
    if (enter) i.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); enter(); } };
    return i;
  }
  const show = (r) => { close(); host.go(r.page.id, r.obj.id); };

  // ---------- clarify: one item at a time, three short questions, nothing has to be typed ----------
  const STAGES = ['Actionable?', 'One step or more?', 'What happens to it?'];
  async function clarify(record, then, queue = {}) {
    const projects = (await all()).filter((r) => r.g.b === 'project').map(named);
    const d = { name: generic(record.obj.name) ? '' : record.obj.name || '', next: record.g.next || '', project: record.g.project || '' };
    let busy = false;
    const done = async (g) => {
      if (busy) return;
      busy = true;
      if (d.project && !['trash', 'reference', 'someday', 'tickler'].includes(g.b)) await addProject(d.project);
      else d.project = '';
      await file(record, { next: d.next, project: d.project, ...g }, d.name);
      then();
    };
    const view = (stage, question, guide, back, ...body) => {
      const picture = el('div', { className: 'gtd-hero' }, ObjectPanel.picture(record.strokes));
      const title = input({ value: d.name, placeholder: 'Title (optional, your ink is enough)', className: 'gtd-title' });
      title.oninput = () => { d.name = title.value.trim(); };
      screen('Clarify', [picture, title,
        el('ol', { className: 'gtd-steps' }, ...STAGES.map((s, i) => el('li', { textContent: s, className: i === stage ? 'on' : i < stage ? 'past' : '' }))),
        el('h4', { textContent: question }), guide ? say(guide, 'gtd-guide') : null, body,
        el('footer', {}, back ? btn('← Back', back, 'gtd-link') : el('span'), btn('Show on page', () => show(record), 'gtd-link'))],
      queue.total ? { sub: `Item ${queue.at} of ${queue.total}`, progress: (queue.at - 1) / queue.total } : { sub: 'One item' });
    };
    // 1. actionable?
    const first = () => {
      d.project = record.g.project || '';
      view(0, 'Do you need to act on this?', '', null,
        tiles(tile('yes', 'Yes, act on it', 'Something has to be done', steps, 'wide primary')),
        say('No, so keep it or drop it:', 'gtd-guide'),
        tiles(tile('someday', 'Someday / Maybe', 'Not now, maybe later', () => done({ b: 'someday', next: '' })),
          tile('reference', 'Reference', 'Information worth keeping', () => done({ b: 'reference', next: '' })),
          tile('date', 'Remind me on a date', 'Returns to the In Basket then', later),
          tile('trash', 'Trash', 'No value, let it go', () => done({ b: 'trash', next: '' }), 'danger')));
    };
    const later = () => {
      const date = input({ type: 'date', min: today() }); date.dataset.focus = 1;
      const go = () => { if (date.value) done({ b: 'tickler', due: date.value, next: '' }); else date.focus(); };
      view(0, 'When should it come back?', '', first, row(date, btn('Set reminder', go, 'primary')));
    };
    // 2. one step, or a project?
    const steps = () => view(1, 'Will one action finish it?', '', first,
      tiles(tile('one', 'One step', 'Done after a single action', () => { d.project = ''; act(); }),
        tile('project', 'It is a project', 'Needs two or more steps', project)));
    const project = () => {
      const i = input({ value: d.project || d.name, placeholder: 'Outcome name (optional)' }, () => go());
      i.setAttribute('list', 'gtd-projects-names'); i.dataset.focus = 1;
      const go = () => { d.project = i.value.trim() || `Project ${projects.length + 1}`; act(); };
      view(1, 'What does “done” look like?', 'Pick an existing project or name a new one. A new one gets a planning page.', steps,
        row(i, btn('Continue', go, 'primary')), el('datalist', { id: 'gtd-projects-names' }, ...projects.map((p) => el('option', { value: p }))));
    };
    // 3. do, delegate, date or list
    const act = () => {
      const i = input({ value: d.next, placeholder: 'Next physical action (optional)' });
      i.oninput = () => { d.next = i.value.trim(); };
      view(2, d.project ? 'What moves the project forward next?' : 'What happens to it?', 'Under 2 minutes? Do it now.', d.project ? project : steps, i,
        tiles(tile('now', 'Done now', 'I just did it (under 2 min)', () => done({ b: 'done' })),
          tile('delegate', 'Delegate', 'Wait for someone else', who),
          tile('date', 'On a date', 'Must happen that day', when),
          tile('list', 'Next actions', 'As soon as I can', where, 'primary')));
    };
    const who = () => {
      const i = input({ placeholder: 'Who are you waiting on? (optional)' }, () => go()); i.dataset.focus = 1;
      const go = () => done({ b: 'waiting', who: i.value.trim() || 'someone' });
      view(2, 'Who has it now?', '', act, row(i, btn('Delegate', go, 'primary')));
    };
    const when = () => {
      const date = input({ type: 'date', min: today() }); date.dataset.focus = 1;
      view(2, 'Which day?', 'Only things that must happen that day belong on the calendar.', act,
        row(date, btn('Put on calendar', () => { if (date.value) done({ b: 'calendar', due: date.value }); else date.focus(); }, 'primary')));
    };
    const where = () => {
      const other = input({ placeholder: 'Other context, e.g. @Boss' }, () => use());
      const use = () => { const c = other.value.trim().replace(/[;,]/g, ' '); if (c) done({ b: 'next', context: c[0] === '@' ? c : '@' + c }); else other.focus(); };
      view(2, 'Where can you do it?', '', act,
        el('div', { className: 'gtd-chips' }, ...CONTEXTS.map((c) => btn(c, () => done({ b: 'next', context: c }), 'gtd-tile'))), row(other, btn('Use', use)));
    };
    first();
  }

  // What Clarify works on: the picked objects, else this page's undecided ones, else the In Basket.
  async function queueNow() {
    const page = host.page(), records = page ? await recordsOn(page) : [], picked = host.picked();
    if (picked.length) return { ids: picked, records: records.filter((r) => picked.includes(r.obj.id)) };
    const open = records.filter((r) => !r.g.b);
    return { records: open.length ? open : null };
  }
  async function process(after = dashboard, source) {
    ensure(); await host.flush();
    const chosen = source === 'inbox' ? { records: null } : await queueNow();
    const ids = chosen.records?.map((r) => r.obj.id), pageId = host.page()?.id;
    const total = ids ? ids.length : (await inbasket()).waiting.length;
    let at = 0;
    const next = async () => {
      at++;
      if (ids) {
        if (at <= ids.length) {
          const r = (await recordsOn({ id: pageId })).find((x) => x.obj.id === ids[at - 1]);
          return r ? clarify(r, next, { at, total }) : next();
        }
      } else {
        const { waiting, loose } = await inbasket();
        if (waiting.length) return clarify(waiting[0], next, { at: Math.min(at, total), total });
        if (loose.length) return screen('Almost there', [say(`${loose.length} In Basket page(s) have ink that is not an object yet.`),
          row(btn('Open it and detect objects', () => { close(); host.go(loose[0].id).then(() => Detect.start()); }, 'primary'))]);
      }
      screen('All clear', [say('Every item has a decision and a home.'), row(btn('Continue', () => after(), 'primary'))], { progress: 1 });
    };
    host.clearPicked();
    next();
  }

  // The count on the Clarify button.
  Bus.on(['page', 'open', 'idle'], () => { if (host) badge(); });
  let badgeTimer = 0;
  function badge() {
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(async () => {
      const mark = $('gtdCount');
      if (!mark || Ink.busy) return; // 'idle' asks again
      const page = host.page();
      let n = page ? (await recordsOn(page)).filter((r) => !r.g.b).length : 0;
      if (!n) for (const p of sectionOf(Inbox.SECTION)?.pages || []) n += (await recordsOn(p)).filter((r) => !r.g.b).length;
      mark.textContent = n; mark.hidden = !n;
    }, 500);
  }

  // ---------- item actions shared by the lists and the review ----------
  const finish = (r) => file(r, { ...r.g, b: 'done' }, named(r));
  const bin = (r) => file(r, { ...r.g, b: 'trash' }, named(r));
  const keep = (r) => file(r, r.g, named(r), r.page.id);
  const about = (r) => [r.g.next && r.g.next !== named(r) ? r.g.next : '', r.g.project && `Project: ${r.g.project}`, r.g.who && `Waiting on ${r.g.who} since ${r.g.at}`, r.g.due && `Date: ${r.g.due}`, r.g.context].filter(Boolean).join(' · ');
  const card = (r, ...actions) => el('div', { className: 'gtd-card' }, ink(r), el('div', { className: 'gtd-text' }, r.obj.name ? el('b', { textContent: r.obj.name }) : null, el('small', { textContent: about(r) })), row(...actions));

  // A tickled item returns to "in" on a new In Basket page, undecided.
  async function release(r) {
    await host.flush();
    const items = (await host.read(r.page.id))?.items || [], obj = items.find((s) => s.id === r.obj.id);
    if (!obj) return;
    const page = { id: host.uid(), title: Inbox.nextTitle(host.tree()), created: Date.now() };
    await put(page.id, { ...ObjectNode.pack(obj, items), gtd: '' });
    sectionOf(Inbox.SECTION).pages.push(page);
    await host.edit(r.page.id, (list) => Inbox.without(list, [obj.id]));
    host.saveTree();
  }

  // ---------- do: the lists by context ----------
  let context = '';
  async function actions() {
    ensure();
    const records = await all(), next = records.filter((r) => r.g.b === 'next');
    const calendar = records.filter((r) => r.g.b === 'calendar').sort((a, b) => a.g.due.localeCompare(b.g.due));
    const used = [...new Set(next.map((r) => r.g.context))];
    const act = (r) => card(r, btn('Done', async () => { await finish(r); actions(); }, 'primary'), btn('Change', () => clarify(r, actions)), btn('Show', () => show(r)));
    const list = next.filter((r) => !context || r.g.context === context);
    screen('My actions', [
      el('h4', { textContent: 'Calendar (the hard landscape comes first)' }),
      calendar.length ? calendar.map(act) : say('Nothing dated.'),
      el('h4', { textContent: 'Next actions' }),
      row(btn('All', () => { context = ''; actions(); }, context ? '' : 'primary'), ...used.map((c) => btn(c, () => { context = c; actions(); }, c === context ? 'primary' : ''))),
      list.length ? list.map(act) : say('No next actions here.'),
      row(btn('← Guide', dashboard))], { sub: 'Choose by context, time, energy, priority' });
  }

  // ---------- weekly review ----------
  const REVIEW = 'inknotes.gtdReview';
  const state = () => { try { return JSON.parse(localStorage.getItem(REVIEW)) || {}; } catch { return {}; } };
  const remember = (patch) => { try { localStorage.setItem(REVIEW, JSON.stringify({ ...state(), ...patch })); } catch { /* private mode */ } };
  const overdue = (r) => r.g.b === 'calendar' && r.g.due < today();
  const STEPS = [
    { title: 'Loose papers', text: 'Gather stray papers, cards, receipts and notes. Put each into the In Basket.', capture: true },
    { title: 'Process your notes', text: 'Get “in” to empty.', inbox: true },
    { title: 'Previous calendar', text: 'Any follow-up left from past dates? Mark done, or change the decision.', list: overdue },
    { title: 'Upcoming calendar', text: 'What needs preparing? Capture those actions.', list: (r) => r.g.b === 'calendar' && !overdue(r), capture: true },
    { title: 'Empty your head', text: 'Write down every new project, action, waiting-for and someday idea.', capture: true },
    { title: 'Projects', text: 'Each project needs at least one current next action.', list: (r) => r.g.b === 'project', project: true },
    { title: 'Next actions', text: 'Mark off what is done. Does each one still hold?', list: (r) => r.g.b === 'next' },
    { title: 'Waiting For', text: 'Follow up where needed. Mark off what arrived.', list: (r) => r.g.b === 'waiting' },
    { title: 'Checklists', text: 'Look through your checklists in Reference. Anything left undone?', list: (r) => r.g.b === 'reference' },
    { title: 'Someday / Maybe', text: 'Has anything become active? Delete what no longer interests you.', list: (r) => r.g.b === 'someday' },
    { title: 'Support material', text: 'Browse the project planning pages for new actions.', support: true },
    { title: 'Be creative and courageous', text: 'Any new, bold or hare-brained ideas to add?', capture: true }
  ];
  async function review() {
    ensure();
    const at = Math.min(state().step || 0, STEPS.length - 1), step = STEPS[at], run = state().run || Date.now();
    remember({ run });
    const records = await all();
    const pending = step.list ? records.filter((r) => step.list(r) && r.g.rv !== run) : [];
    const move = (to) => { remember({ step: to }); review(); };
    const complete = () => {
      remember({ step: 0, run: 0, last: Date.now() });
      screen('Weekly review complete', [say('Your system is current. Now trust it.'), row(btn('Choose what to do', actions, 'primary'), btn('Guide', dashboard))], { progress: 1 });
    };
    const r = pending[0];
    let item = null;
    if (r) {
      const own = step.project ? records.filter((x) => ['next', 'waiting', 'calendar'].includes(x.g.b) && (x.g.project || '').toLowerCase() === named(r).toLowerCase()) : [];
      const added = input({ placeholder: 'Add a next action to this project' }, () => add());
      added.dataset.focus = 1;
      const add = async () => {
        const text = added.value.trim();
        if (!text) return added.focus();
        await put(slug('@Anywhere'), typedNode(text, { b: 'next', next: text, project: named(r), context: '@Anywhere' }));
        host.saveTree(); review();
      };
      item = [say(`${pending.length} left to review`), card(r),
        step.project ? [el('ul', {}, ...own.map((x) => el('li', { textContent: `${x.g.next || named(x)}${x.g.who ? ` (waiting on ${x.g.who})` : ''}` }))),
          own.length ? null : el('p', { className: 'gtd-warn', textContent: 'No next action. This project is stuck.' }), added, row(btn('Add action', add))] : null,
        row(btn('Still right', async () => { await keep({ ...r, g: { ...r.g, rv: run } }); review(); }, 'primary'),
          r.g.b === 'reference' ? null : btn(step.project ? 'Project complete' : 'Done', async () => { await finish(r); review(); }),
          btn('Change…', () => clarify(r, review)), btn('Trash', async () => { await bin(r); review(); }), btn('Show', () => show(r)))];
    }
    screen(step.title, [
      say(step.text, 'gtd-guide'), item || (step.list ? say('Nothing left here.') : null),
      step.support ? row(...planning().map((p) => btn(p.title, () => { close(); host.go(p.id); }))) : null,
      row(at ? btn('← Back', () => move(at - 1)) : null,
        step.capture ? btn('Capture on a new page', () => { close(); host.capture(); }) : null,
        step.inbox ? btn('Process the In Basket', () => process(review, 'inbox'), 'primary') : null,
        btn(at === STEPS.length - 1 ? 'Finish review' : 'Next step →', () => (at === STEPS.length - 1 ? complete() : move(at + 1)), r || step.inbox ? '' : 'primary'))], { sub: `Weekly review · step ${at + 1} of ${STEPS.length}`, progress: at / STEPS.length });
  }

  // ---------- the workflow guide ----------
  async function dashboard() {
    ensure();
    const records = await all(), { waiting, loose } = await inbasket();
    const count = (b) => records.filter((r) => r.g.b === b).length;
    const due = records.filter((r) => r.g.b === 'tickler' && r.g.due <= today());
    const active = new Set(records.filter((r) => ['next', 'waiting', 'calendar'].includes(r.g.b)).map((r) => (r.g.project || '').toLowerCase()));
    const stuck = records.filter((r) => r.g.b === 'project' && !active.has(named(r).toLowerCase())).length;
    const last = state().last, stale = !last || Date.now() - last > 7 * 864e5;
    const capture = () => { close(); host.capture(); };
    const [advice, label, run] = due.length ? [`${due.length} reminder(s) are due.`, 'Return them to the In Basket', async () => { for (const r of due) await release(r); dashboard(); }]
      : loose.length ? [`${loose.length} In Basket page(s) have ink that is not an object yet.`, 'Detect objects', () => { close(); host.go(loose[0].id).then(() => Detect.start()); }]
      : waiting.length ? [`${waiting.length} item(s) need a decision.`, 'Clarify now', () => process(dashboard, 'inbox')]
      : stale && records.length ? ['Your weekly review is due.', 'Start review', review]
      : records.some((r) => ['next', 'calendar'].includes(r.g.b)) ? ['Your In Basket is empty. Pick something and do it.', 'Show my actions', actions]
      : ['Write what is on your mind, one item per line.', 'New In Basket page', capture];
    const stage = (n, title, text, ...extra) => el('div', { className: 'gtd-stage' }, el('i', { textContent: n }), el('div', {}, el('b', { textContent: title }), el('small', { textContent: text }), ...extra));
    const lists = [['gtd-next', 'Next', count('next')], ['gtd-calendar', 'Calendar', count('calendar')], ['gtd-waiting', 'Waiting', count('waiting')], ['gtd-projects', 'Projects', count('project')], ['gtd-someday', 'Someday', count('someday')], ['gtd-reference', 'Reference', count('reference')], ['gtd-archive', 'Done', count('done')]];
    screen('Getting Things Done', [
      el('div', { className: 'gtd-next' }, el('div', {}, el('small', { textContent: 'Next step' }), say(advice)), btn(label, run, 'primary')),
      stage(1, 'Collect', `Write on an In Basket page (${Inbox.shortcut.get()} opens one anywhere).`),
      stage(2, 'Make objects', 'Objects tab → Detect. One object per line.'),
      stage(3, 'Clarify', `${waiting.length} waiting. Each one moves to its list.`),
      stage(4, 'Organize', stuck ? `${stuck} project(s) have no next action.` : 'Your lists:', el('div', { className: 'gtd-chips' }, ...lists.map(([id, name, n]) => btn(`${name} ${n}`, () => { close(); host.go(sectionOf(id).pages[0]?.id); })))),
      stage(5, 'Review and do', last ? `Last review ${new Date(last).toLocaleDateString()}` : 'No weekly review yet.', row(btn('Weekly review', review), btn('My actions', actions)))]);
  }

  // The workflow has its own tab, apart from the commands that make and arrange objects.
  function init(h) {
    host = h;
    const bar = document.querySelector('.rrow[data-tab="gtd"]');
    const iconed = (b, d) => { b.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`); return b; };
    const clarifyButton = btn('', () => process(close), 'primary');
    clarifyButton.title = 'Decide what the picked, unprocessed or In Basket objects are';
    clarifyButton.append(el('span', { textContent: 'Clarify' }), el('b', { id: 'gtdCount', className: 'gtd-count', hidden: true }));
    const group = el('div', { className: 'seg' }, iconed(clarifyButton, 'M4 12l5 5L20 6'), iconed(btn('Actions', actions), 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01'),
      iconed(btn('Review', review), 'M20 12a8 8 0 1 1-3-6.2M20 4v5h-5'), iconed(btn('Guide', dashboard), 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9 9a3 3 0 1 1 4 3q-1 .5-1 2m0 3v.5'));
    group.setAttribute('role', 'group'); group.setAttribute('aria-label', 'Getting Things Done');
    bar.append(group);
    // In the In Basket a list is the usual thing written: one object per line. Detecting stops there; Clarify is its own button.
    Detect.defaults = () => (sectionOf(Inbox.SECTION)?.pages.some((p) => p.id === host.page()?.id) ? { lines: true } : {});
    badge();
  }
  const clarifyIds = async (ids) => {
    await host.flush();
    const records = (await recordsOn(host.page())).filter((r) => ids.includes(r.obj.id));
    let at = 0;
    const next = () => (at < records.length ? clarify(records[at++], next, { at, total: records.length }) : close());
    host.clearPicked(); next();
  };
  return { init, dashboard, badge, clarifyIds };
})();
