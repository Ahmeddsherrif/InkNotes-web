import { TEMPLATES, paperString, parsePaper } from './templates.js';
import { Ink } from './ink.js';
import { Log } from './log.js';
import { Meta } from './meta.js';
import { Model } from './model.js';
import { Store } from './store.js';
import { Inbox } from './inbox.js';
// Templates are the ordinary pages of the permanent Templates notebook. This file only copies from them and into them.
export const Library = (() => {
  const uid = Model.uid;
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
  let host = null;

  const book = () => host.tree().notebooks.find((n) => n.id === Inbox.TEMPLATES);
  const pages = () => book()?.sections.flatMap((s) => s.pages) || [];
  const byId = (id) => pages().find((p) => p.id === id);
  const has = (id) => !!byId(id);
  // True while the open section is in the Templates notebook: a template is never built from another one.
  const inside = () => !!book()?.sections.includes(host.section());
  // A template's paper and ink, without the version records the earlier library kept inside it.
  async function data(id) {
    const raw = (!Inbox.frozen(id) && (await Store.get('page:' + id))) || { template: 'blank', items: [] };
    return { template: raw.template, items: raw.items.filter((s) => !s.ver) };
  }
  // A template's own writing is marked on a page, so it is never mistaken for the person's, and unmarked when saved back.
  const stamped = (items) => items.map((s) => (s.t === 'obj' ? s : { ...s, tp: 1 }));
  const plain = (items) => items.filter((s) => !s.ver).map(({ tp, box, ...s }) => JSON.parse(JSON.stringify(s)));
  // What a new page gets: from a template page ('t:<id>'), or else a kind of paper.
  async function fresh(key) {
    const id = String(key).startsWith('t:') ? key.slice(2) : null;
    if (id && has(id)) { const d = await data(id); return { template: d.template, items: stamped(d.items) }; }
    return { template: TEMPLATES[key] || parsePaper(key) ? key : 'blank', items: [] };
  }

  // What can be done with a template. The chooser (template-view.js) shows these in its banner.
  function applying() {
    const target = host.curPage()?.id;
    return { label: 'Apply to this page', off: !target, run: async (t) => {
      await host.ready(); // the page being applied to is back on the canvas
      if (host.curPage()?.id !== target) return;
      const d = await data(t.id);
      host.apply(d.template, stamped(d.items));
      Log.audit(`Applied template “${t.title}” to the page`, 'templates');
    } };
  }
  const creating = () => ({ label: 'New page from template', off: !host.section(), run: (t) => host.newPage('t:' + t.id) });
  // Ties a section to a template. Only the link is stored, so every new page reads the template as it is then.
  function keeping(id = host.section()?.id) {
    const find = () => host.tree().notebooks.flatMap((n) => n.sections).find((s) => s.id === id);
    const on = (t) => !!t && find()?.template === 't:' + t.id;
    return {
      stay: true, off: !find(), pressed: on,
      label: (t) => (on(t) ? '✓ Used for new pages' : 'Use for new pages'),
      status: () => {
        const sec = find(), used = sec && pages().find((p) => 't:' + p.id === sec.template);
        return sec ? `New pages in “${sec.name}” ${used ? `use “${used.title || 'Untitled page'}”` : 'start without a template'}` : '';
      },
      run: (t) => {
        const sec = find();
        if (!sec) return;
        sec.template = on(t) ? 'blank' : 't:' + t.id; host.save();
      }
    };
  }
  const browse = (actions) => (pages().length ? host.browse(actions) : host.ask('There are no templates yet. Add a page to the Templates notebook first.', null));
  const newPage = () => inside() ? null : (host.section() ? browse([creating(), applying(), keeping()]) : host.ask('Open a section first.', null));
  const applyTo = () => inside() ? null : (host.curPage() ? browse([applying(), creating(), keeping()]) : host.ask('Open a page first.', null));
  const setDefault = (sec) => browse([keeping(sec.id)]);

  // The section of the Templates notebook with this name, or its first one.
  function shelf(name) {
    const nb = book();
    let sec = name ? nb.sections.find((s) => s.name === name) : nb.sections.find((s) => !s.special);
    if (!sec) nb.sections.push(sec = { id: uid(), name: name || 'General', color: '#a071e8', template: 'blank', pages: [] });
    return sec;
  }
  async function add(title, paper, items, section, extra = {}) {
    const p = { id: uid(), title, created: Date.now(), ...extra };
    await host.write(p.id, { template: paper, items: Ink.remap(items, uid) });
    shelf(section).pages.push(p); host.save();
    Log.audit(`Created template “${title}”`, 'templates');
  }
  async function savePage() {
    if (!host.curPage()) return;
    await host.flush();
    const d = await data(host.curPage().id), name = await host.ask('Template name', host.curPage().title);
    if (name?.trim()) await add(name.trim().slice(0, 80), d.template, plain(d.items));
  }

  // ---------- files ----------
  async function exportAll() {
    await host.flush();
    const list = (book()?.sections || []).flatMap((s) => s.pages.filter((p) => !p.special).map((p) => [p, s]));
    if (!list.length) return host.ask('There are no templates to export.', null);
    const templates = await Promise.all(list.map(async ([p, s]) => ({ name: p.title, category: s.name, fav: p.pin ? 1 : 0, ...(await data(p.id)) })));
    host.deliver(new Blob([JSON.stringify({ app: 'inknotes-templates', templates })], { type: 'application/json' }), `InkNotes-templates-${new Date().toISOString().slice(0, 10)}.json`);
  }
  function importFile() {
    const input = el('input', { type: 'file', accept: '.json,application/json' });
    input.onchange = async () => {
      try {
        const file = JSON.parse(await input.files[0].text());
        if (file.app !== 'inknotes-templates' || !Array.isArray(file.templates)) throw new Error('This is not a template export.');
        for (const t of file.templates) {
          const items = Array.isArray(t.items) ? t.items : [];
          // A design may only ask for categories and labels that already exist.
          for (const s of items) if (s.want) s.want = { ...s.want, cat: Meta.known('category', [s.want.cat || ''])[0] || '', tags: Meta.join(Meta.known('label', Meta.split(s.want.tags))) };
          await add(String(t.name || 'Template').slice(0, 80), String(t.template || 'blank'), items, String(t.category || '').slice(0, 60), t.fav ? { pin: 1 } : {});
        }
      } catch (e) { Log.fail('Template import failed', e, 'templates'); host.ask('Import failed: ' + e.message, null); }
    };
    input.click();
  }

  async function init(h) {
    host = h;
    // Templates of the very first version get their ink stored like a page, then join the notebook.
    const old = (host.tree().templates || []).filter((t) => !t.created);
    for (const t of old) {
      await host.write(t.id, { template: paperString(t), items: (t.items || []).map((i) => ({ ...i, id: i.id || uid() })) });
      t.created = Date.now();
    }
    if (old.length) Inbox.ensure(host.tree());
    if (host.tree().adopted) { delete host.tree().adopted; host.save(); Log.info('Moved your templates into the Templates notebook', 'templates'); }
  }
  const open = () => host.open();
  return { init, open, inside, fresh, newPage, applyTo, setDefault, savePage, importFile, exportAll };
})();

// Vector PDF: the same drawing code renders into SVG, then the browser prints it.
export const Pdf = (() => {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const n = (v) => Math.round(v * 100) / 100;
  // The part of the canvas API that the page painter uses.
  function svgContext(out) {
    let d = '', last = null;
    const push = (kind, attrs) => {
      const key = kind + attrs;
      if (last?.key === key) last.d += d; else { last = { key, d, attrs }; out.push(last); }
    };
    return {
      fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', globalAlpha: 1, font: '10px sans-serif', textBaseline: 'alphabetic',
      beginPath() { d = ''; }, moveTo(x, y) { d += `M${n(x)} ${n(y)}`; }, lineTo(x, y) { d += `L${n(x)} ${n(y)}`; },
      quadraticCurveTo(a, b, x, y) { d += `Q${n(a)} ${n(b)} ${n(x)} ${n(y)}`; },
      rect(x, y, w, h) { d += `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}Z`; },
      arc(x, y, r) { d += `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0Z`; },
      stroke() {
        const attrs = `fill="none" stroke="${this.strokeStyle}" stroke-width="${n(this.lineWidth)}" stroke-linecap="${this.lineCap}" stroke-linejoin="${this.lineJoin}" stroke-opacity="${this.globalAlpha}"`;
        if (this.globalAlpha < 1) last = null;
        push('s', attrs);
      },
      fill() { last = null; push('f', `fill="${this.fillStyle}"`); last = null; },
      fillRect(x, y, w, h) { last = null; out.push({ raw: `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${this.fillStyle}"/>` }); },
      fillText(text, x, y) {
        last = null;
        const size = parseFloat(this.font.match(/([\d.]+)px/)[1]);
        out.push({ raw: `<text x="${n(x)}" y="${n(y + (this.textBaseline === 'top' ? size * 0.82 : 0))}" style="font:${esc(this.font)};white-space:pre" fill="${this.fillStyle}">${esc(text)}</text>` });
      }
    };
  }
  // Light paper prints best; each long page is split into A4 sheets.
  function build(pages) {
    const sheets = [], wasDark = Paper.dark;
    Paper.dark = false;
    try {
      for (const page of pages) {
        const boxes = page.items.filter((s) => s.t !== 'obj').map(Ink.bounds);
        const W = Math.max(1000, ...boxes.map((b) => b.x1 + 40)), H = W * 297 / 210;
        const count = Math.max(1, Math.ceil(Math.max(0, ...boxes.map((b) => b.y1 + 20)) / H));
        for (let i = 0; i < count; i++) {
          const rect = { x0: 0, y0: i * H, x1: W, y1: (i + 1) * H };
          if (i && !boxes.some((b) => b.y1 > rect.y0 && b.y0 < rect.y1)) continue;
          const out = [];
          Ink.paint(svgContext(out), rect, page.items, page.template, { title: page.title, date: page.date });
          sheets.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${n(rect.y0)} ${n(W)} ${n(H)}">${out.map((o) => o.raw || `<path d="${o.d}" ${o.attrs}/>`).join('')}</svg>`);
        }
      }
    } finally { Paper.dark = wasDark; }
    return sheets.join('');
  }
  async function save(pages, name) {
    const area = document.getElementById('printArea'), busy = document.getElementById('busy');
    busy.textContent = 'Creating PDF…'; busy.hidden = false;
    const title = document.title, done = () => { area.replaceChildren(); document.title = title; };
    try {
      area.innerHTML = build(pages);
      await document.fonts.ready;
      if (window.desktop?.savePdf) {
        const file = await window.desktop.savePdf(name);
        done(); busy.hidden = true;
        const d = document.getElementById('dlg'); d.querySelector('p').textContent = `Saved to Downloads: ${file}`; d.querySelector('input').hidden = true; d.showModal();
      } else { // web and iPad: choose "Save as PDF" in the print sheet
        busy.hidden = true; document.title = name;
        addEventListener('afterprint', done, { once: true });
        window.print();
      }
    } catch (e) { done(); throw e; } finally { busy.hidden = true; }
  }
  return { save, build };
})();
