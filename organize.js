import { Meta } from './meta.js';
import { Inbox } from './inbox.js';
import { Log } from './log.js';
import { Model } from './model.js';
// Reorganise everything through an Excel workbook: names, order, grouping, labels, objects and template categories.
// Rows are matched by ID. Nothing is ever deleted by an import, and a workbook with any problem changes nothing.
export const Organize = (() => {
  let host = null;
  const SHEETS = { // [header, width, editable]
    Notebooks: [['ID', 20], ['Name', 34, 1], ['Order', 8, 1], ['Labels', 28, 1], ['Category', 22, 1]],
    Groups: [['ID', 20], ['Name', 34, 1], ['Notebook ID', 20, 1], ['Parent group ID', 20, 1], ['Order', 8, 1], ['Path (info)', 50], ['Labels', 28, 1], ['Category', 22, 1]],
    Sections: [['ID', 20], ['Name', 34, 1], ['Notebook ID', 20, 1], ['Group ID', 20, 1], ['Order', 8, 1], ['Colour', 11, 1], ['Path (info)', 50], ['Pages (info)', 13], ['Labels', 28, 1], ['Category', 22, 1]],
    Pages: [['ID', 20], ['Title', 40, 1], ['Section ID', 20, 1], ['Order', 8, 1], ['Labels', 28, 1], ['Pinned', 9, 1], ['Path (info)', 50], ['Created (info)', 18], ['Typed text (info)', 60], ['Objects (info)', 30], ['Handwritten strokes (info)', 27], ['Category', 22, 1]],
    Objects: [['ID', 20], ['Name', 34, 1], ['Category', 22, 1], ['Labels', 30, 1], ['Colour', 14, 1], ['Page ID (info)', 20], ['Page path (info)', 50]],
    Templates: [['ID', 20], ['Name', 34, 1], ['Category', 24, 1], ['Favourite', 11, 1], ['Paper (info)', 22], ['Typed text (info)', 50], ['Handwritten strokes (info)', 27]]
  };
  const GUIDE = [
    ['How to reorganise these notes'],
    ['Edit only the columns with a dark blue header. Columns marked (info) and grey-headed ID columns are for reading; changes to (info) columns are ignored.'],
    ['Never change an existing ID. Keep every row.'],
    ['Rename: change Name or Title.'],
    ['Move a page: put another section’s ID in "Section ID". Move a section or group: change its "Notebook ID", "Group ID" or "Parent group ID" (blank means directly in the notebook).'],
    ['Create a notebook, group or section: add a row with a new ID that starts with "new-" (for example new-work), then use that ID elsewhere.'],
    ['Order: a number. Lower comes first inside the same parent.'],
    ['Category: one per row. Labels (notebooks, groups, sections, pages and objects): separate with a semicolon, for example Urgent; Work. Pinned and Favourite: yes or no.'],
    ['Object colour: blank, Red, Orange, Yellow, Green, Blue or Purple.'],
    ['Templates: rename, or type any category name (a new one is created). Blank means uncategorised.'],
    ['A removed row leaves that item as it is. Nothing is deleted by importing.'],
    ['Handwriting is not converted to text, so judge handwritten pages by title, labels, objects and typed text.'],
    ['Return the whole workbook as .xlsx with the same sheet names and headers.']
  ];
  const COLOURS = ['', 'Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple'];

  // ---------- .xlsx writing (a zip of XML files, stored without compression) ----------
  const enc = new TextEncoder();
  const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = (b) => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  function zip(files) {
    const out = [], dir = []; let at = 0;
    const rec = (parts) => { const b = []; for (const [v, n] of parts) for (let i = 0; i < n; i++) b.push((v >>> (8 * i)) & 255); return Uint8Array.from(b); };
    for (const [name, text] of files) {
      const n = enc.encode(name), d = enc.encode(text), c = crc(d);
      const common = [[20, 2], [0x800, 2], [0, 2], [0, 2], [33, 2], [c, 4], [d.length, 4], [d.length, 4], [n.length, 2], [0, 2]];
      out.push(rec([[0x04034b50, 4], ...common]), n, d);
      dir.push(rec([[0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]]), n);
      at += 30 + n.length + d.length;
    }
    const size = dir.reduce((s, x) => s + x.length, 0);
    return new Blob([...out, ...dir, rec([[0x06054b50, 4], [0, 4], [files.length, 2], [files.length, 2], [size, 4], [at, 4], [0, 2]])], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  const esc = (v) => String(v).replace(/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const letter = (i) => String.fromCharCode(65 + i);
  function sheetXml(rows, cols, guide) {
    const cell = (v, r, i) => {
      const style = guide ? (r ? 3 : 4) : r ? 3 : cols[i][2] ? 1 : 2, ref = letter(i) + (r + 1);
      return typeof v === 'number' ? `<c r="${ref}" s="${style}"><v>${v}</v></c>` : `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(v ?? '')}</t></is></c>`;
    };
    return `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0">${guide ? '' : '<pane xSplit="2" ySplit="1" topLeftCell="C2" activePane="bottomRight" state="frozen"/>'}</sheetView></sheetViews><cols>${cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c[1]}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.map((row, r) => `<row r="${r + 1}">${row.map((v, i) => cell(v, r, i)).join('')}</row>`).join('')}</sheetData>${guide ? '' : `<autoFilter ref="A1:${letter(cols.length - 1)}${rows.length}"/>`}</worksheet>`;
  }
  function workbook(data) {
    const names = ['Guide', ...Object.keys(SHEETS)], ns = 'http://schemas.openxmlformats.org', rel = `${ns}/officeDocument/2006/relationships`, ct = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
    const fill = (c) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/></patternFill></fill>`;
    const xf = (font, fillId) => `<xf numFmtId="0" fontId="${font}" fillId="${fillId}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>`;
    return zip([
      ['[Content_Types].xml', `<?xml version="1.0"?><Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${ct}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${ct}.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${ct}.worksheet+xml"/>`).join('')}</Types>`],
      ['_rels/.rels', `<?xml version="1.0"?><Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `<?xml version="1.0"?><workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${rel}"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `<?xml version="1.0"?><Relationships xmlns="${ns}/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', `<?xml version="1.0"?><styleSheet xmlns="${ns}/spreadsheetml/2006/main"><fonts count="3"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="14"/><name val="Arial"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill('1F3A68')}${fill('6B7280')}</fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5">${xf(0, 0)}${xf(1, 2)}${xf(1, 3)}${xf(0, 0)}${xf(2, 0)}</cellXfs></styleSheet>`],
      ...names.map((n, i) => [`xl/worksheets/sheet${i + 1}.xml`, n === 'Guide' ? sheetXml(GUIDE, [['', 120]], true) : sheetXml([SHEETS[n].map((c) => c[0]), ...data[n]], SHEETS[n])])
    ]);
  }

  // ---------- .xlsx reading (also files saved again by Excel or a script) ----------
  async function unzip(buf) {
    const v = new DataView(buf), text = new TextDecoder();
    let end = buf.byteLength - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('This is not an .xlsx file.');
    const files = {};
    for (let i = 0, at = v.getUint32(end + 16, true); i < v.getUint16(end + 10, true); i++) {
      const method = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), n = v.getUint16(at + 28, true), local = v.getUint32(at + 42, true);
      const name = text.decode(new Uint8Array(buf, at + 46, n));
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true), raw = new Uint8Array(buf, start, size);
      if (/\.(xml|rels)$/.test(name)) files[name] = method ? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : text.decode(raw);
      at += 46 + n + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    }
    return files;
  }
  async function readBook(buf) {
    const files = await unzip(buf);
    const xml = (name) => new DOMParser().parseFromString(files[name] || '<x/>', 'application/xml');
    const tags = (node, name) => Array.from(node.getElementsByTagNameNS('*', name));
    const words = (node) => tags(node, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('');
    const shared = tags(xml('xl/sharedStrings.xml'), 'si').map(words);
    const targets = Object.fromEntries(tags(xml('xl/_rels/workbook.xml.rels'), 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]));
    const out = {};
    for (const s of tags(xml('xl/workbook.xml'), 'sheet')) {
      const id = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      const target = targets[id] || '', path = target.startsWith('/') ? target.slice(1) : 'xl/' + target;
      const rows = tags(xml(path), 'row').map((row) => {
        const cells = [];
        let next = 0;
        for (const c of tags(row, 'c')) {
          const ref = (c.getAttribute('r') || '').match(/^[A-Z]+/)?.[0];
          const i = ref ? [...ref].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : next;
          next = i + 1;
          const type = c.getAttribute('t'), value = tags(c, 'v')[0]?.textContent ?? '';
          cells[i] = type === 's' ? shared[+value] : type === 'inlineStr' ? words(c) : type === 'b' ? (value === '1' ? 'yes' : 'no') : value;
        }
        return cells;
      });
      const head = (rows.shift() || []).map((h) => String(h || '').trim());
      out[s.getAttribute('name')] = { head, rows: rows.map((r) => Object.fromEntries(head.map((h, i) => [h, String(r[i] ?? '').trim()]))).filter((r) => Object.values(r).some(Boolean)) };
    }
    return out;
  }

  // ---------- export ----------
  const typed = (items) => items.filter((s) => s.t === 'text').map((s) => s.s).join('\n').slice(0, 1500);
  const strokes = (items) => items.filter((s) => s.p).length;
  async function collect() {
    const tree = host.tree(), data = Object.fromEntries(Object.keys(SHEETS).map((n) => [n, []]));
    for (const [i, n] of tree.notebooks.entries()) {
      data.Notebooks.push([n.id, n.name, i + 1, Meta.join(n.labels || []), n.cat || '']);
      const groups = n.groups || [];
      const path = (gid) => { const out = []; for (let g = groups.find((x) => x.id === gid), k = 0; g && k < 50; g = groups.find((x) => x.id === g.group), k++) out.unshift(g.name); return [n.name, ...out]; };
      groups.forEach((g, j) => data.Groups.push([g.id, g.name, n.id, g.group || '', j + 1, path(g.id).join(' / '), Meta.join(g.labels || []), g.cat || '']));
      for (const [j, x] of n.sections.entries()) {
        const where = [...path(x.group), x.name].join(' / ');
        data.Sections.push([x.id, x.name, n.id, x.group || '', j + 1, x.color || '', where, x.pages.length, Meta.join(x.labels || []), x.cat || '']);
        for (const [k, p] of x.pages.entries()) {
          const items = (await host.read(p.id))?.items || [], objects = items.filter(Model.isObject), at = `${where} / ${p.title}`;
          data.Pages.push([p.id, p.title, x.id, k + 1, (p.labels || []).join('; '), p.pin ? 'yes' : 'no', at, new Date(p.created).toISOString().slice(0, 16).replace('T', ' '), typed(items), objects.map((o) => o.name || 'unnamed').join('; '), strokes(items), p.cat || '']);
          for (const o of objects) data.Objects.push([o.id, o.name || '', o.cat || '', o.tags || '', o.label || '', p.id, at]);
        }
      }
    }
    const cats = tree.tcats || [];
    for (const t of tree.templates || []) {
      const d = (await host.read(t.id)) || { template: 'blank', items: [] };
      data.Templates.push([t.id, t.name, cats.find((c) => c.id === t.cat)?.name || '', t.fav ? 'yes' : 'no', d.template, typed(d.items), strokes(d.items)]);
    }
    return data;
  }

  // ---------- import: work out every change first, apply only when all of it is valid ----------
  async function plan(book) {
    const tree = host.tree(), errors = [], changes = { renamed: 0, moved: 0, created: 0, edited: 0 };
    // Workbooks exported earlier call the object columns "Tags" and "Label colour".
    const objectSheet = book.Objects;
    for (const [old, now] of [['Tags', 'Labels'], ['Label colour', 'Colour']]) if (objectSheet?.head.includes(old) && !objectSheet.head.includes(now)) {
      objectSheet.head.push(now); objectSheet.rows.forEach((r) => { r[now] = r[old]; });
    }
    for (const [name, cols] of Object.entries(SHEETS)) {
      if (!book[name]) errors.push(`The sheet “${name}” is missing.`);
      else for (const [h] of cols) if (!h.endsWith('(info)') && !(h === 'Labels' && !['Pages', 'Objects'].includes(name)) && !(h === 'Category' && !['Objects', 'Templates'].includes(name)) && !book[name].head.includes(h)) errors.push(`${name}: the column “${h}” is missing.`);
    }
    if (errors.length) return { errors };
    const have = { Notebooks: new Map(), Groups: new Map(), Sections: new Map(), Pages: new Map() };
    tree.notebooks.forEach((n, i) => {
      have.Notebooks.set(n.id, { obj: n, parent: '', order: i + 1 });
      (n.groups || []).forEach((g, j) => have.Groups.set(g.id, { obj: g, book: n.id, parent: g.group || '', order: j + 1 }));
      n.sections.forEach((x, j) => {
        have.Sections.set(x.id, { obj: x, book: n.id, parent: x.group || '', order: j + 1 });
        x.pages.forEach((p, k) => have.Pages.set(p.id, { obj: p, parent: x.id, order: k + 1 }));
      });
    });
    const fresh = new Map(); // "new-…" -> real ID
    const next = Object.fromEntries(Object.entries(have).map(([kind, map]) => [kind, new Map([...map].map(([id, e]) => [id, { ...e, set: {} }]))]));
    const real = (id) => fresh.get(id) || id;
    for (const kind of Object.keys(have)) {
      const seen = new Set();
      for (const r of book[kind].rows) {
        const id = r.ID;
        if (!id) { errors.push(`${kind}: a row has no ID (“${r.Name || r.Title || ''}”).`); continue; }
        if (seen.has(id)) { errors.push(`${kind}: the ID ${id} appears twice.`); continue; }
        seen.add(id);
        if (next[kind].has(id)) continue;
        if (!id.startsWith('new-') || kind === 'Pages') { errors.push(`${kind}: unknown ID ${id}. ${kind === 'Pages' ? 'Pages cannot be created here.' : 'New rows need an ID that starts with new-.'}`); continue; }
        if (fresh.has(id)) { errors.push(`The new ID ${id} is used on two sheets.`); continue; }
        fresh.set(id, host.uid());
        next[kind].set(fresh.get(id), { isNew: true, obj: { id: fresh.get(id) }, parent: '', order: 1e6, set: {} });
        changes.created++;
      }
    }
    for (const kind of Object.keys(have)) {
      for (const r of book[kind].rows) {
        const e = next[kind].get(real(r.ID));
        if (!e) continue;
        const key = kind === 'Pages' ? 'title' : 'name', name = kind === 'Pages' && !e.isNew && Inbox.isAuto(e.obj.title) ? e.obj.title : r[kind === 'Pages' ? 'Title' : 'Name'];
        if (!name) errors.push(`${kind}: ${r.ID} has an empty name.`);
        if (!e.isNew && name !== e.obj[key]) changes.renamed++;
        e.set[key] = name;
        const order = Number(r.Order), reordered = r.Order !== '' && Number.isFinite(order);
        if (reordered && !e.isNew && order !== e.order) changes.moved++;
        if (reordered) e.order = order;
        if (kind !== 'Pages' && r.Labels !== undefined) {
          const labels = Meta.split(r.Labels);
          if (labels.join(';') !== (e.obj.labels || []).join(';')) { changes.edited++; e.set.labels = labels; }
        }
        if (r.Category !== undefined) {
          const cat = r.Category.trim();
          if (cat !== (e.obj.cat || '')) { changes.edited++; e.set.cat = cat; }
        }
        const before = `${e.book || ''}|${e.parent}`;
        if (kind === 'Groups') { e.book = real(r['Notebook ID']); e.parent = real(r['Parent group ID']); }
        if (kind === 'Sections') { e.book = real(r['Notebook ID']); e.parent = real(r['Group ID']); if (/^#[0-9a-f]{6}$/i.test(r.Colour)) { if (!e.isNew && r.Colour !== e.obj.color) changes.edited++; e.set.color = r.Colour; } }
        if (kind === 'Pages') {
          e.parent = real(r['Section ID']);
          const labels = [...new Set(r.Labels.split(/[;\n]/).map((l) => l.trim()).filter(Boolean))], pin = /^(yes|true|1)$/i.test(r.Pinned) ? 1 : 0;
          if (labels.join(';') !== (e.obj.labels || []).join(';') || pin !== (e.obj.pin ? 1 : 0)) { changes.edited++; Object.assign(e.set, { labels, pin }); }
        }
        if (!e.isNew && before !== `${e.book || ''}|${e.parent}`) changes.moved++;
      }
    }
    for (const [id, g] of next.Groups) {
      if (!next.Notebooks.has(g.book)) errors.push(`Group “${g.set.name || g.obj.name}” points to a notebook that does not exist.`);
      const seen = new Set([id]);
      for (let up = g.parent; up; up = next.Groups.get(up).parent) {
        if (!next.Groups.has(up) || seen.has(up) || next.Groups.get(up).book !== g.book) { errors.push(`Group “${g.set.name || g.obj.name}” has a parent group that is missing, circular or in another notebook.`); break; }
        seen.add(up);
      }
    }
    for (const x of next.Sections.values()) {
      const label = x.set.name || x.obj.name;
      if (!next.Notebooks.has(x.book)) errors.push(`Section “${label}” points to a notebook that does not exist.`);
      if (x.parent && next.Groups.get(x.parent)?.book !== x.book) errors.push(`Section “${label}” points to a group that is not in its notebook.`);
    }
    for (const p of next.Pages.values()) if (!next.Sections.has(p.parent)) errors.push(`Page “${p.set.title || p.obj.title}” points to a section that does not exist.`);

    // objects live inside their page
    const objects = new Map(), rows = new Map(book.Objects.rows.map((r) => [r.ID, r]));
    for (const id of have.Pages.keys()) {
      const data = await host.read(id);
      let dirty = false;
      const items = (data?.items || []).map((s) => {
        const r = s.t === 'obj' && rows.get(s.id);
        if (!r) return s;
        rows.delete(s.id);
        const colour = COLOURS.find((c) => c.toLowerCase() === r.Colour.toLowerCase());
        if (colour === undefined) errors.push(`Objects: “${r.Colour}” is not a label colour.`);
        const to = { name: r.Name, cat: r.Category, tags: r.Labels, label: colour || '' };
        if (Object.entries(to).every(([k, v]) => (s[k] || '') === v)) return s;
        dirty = true; changes.edited++;
        return { ...s, ...to };
      });
      if (dirty) objects.set(id, { ...data, items });
    }
    for (const id of rows.keys()) errors.push(`Objects: unknown ID ${id}.`);

    const templates = [];
    for (const r of book.Templates.rows) {
      const t = (tree.templates || []).find((x) => x.id === r.ID);
      if (!t) { errors.push(`Templates: unknown ID ${r.ID}. New templates come in through Import templates.`); continue; }
      if (!r.Name) errors.push(`Templates: ${r.ID} has an empty name.`);
      const cat = (tree.tcats || []).find((c) => c.id === t.cat)?.name || '', fav = /^(yes|true|1)$/i.test(r.Favourite) ? 1 : 0;
      if (r.Name === t.name && r.Category === cat && fav === (t.fav ? 1 : 0)) continue;
      templates.push({ t, name: r.Name, category: r.Category, fav });
      changes.edited++;
    }
    return { errors, changes, next, objects, templates };
  }
  async function apply({ next, objects, templates }) {
    const tree = host.tree();
    for (const map of Object.values(next)) for (const e of map.values()) Object.assign(e.obj, e.set);
    const kids = (map, test) => [...map.values()].filter(test).sort((a, b) => a.order - b.order);
    for (const [id, x] of next.Sections) {
      const o = x.obj;
      o.pages = kids(next.Pages, (p) => p.parent === id).map((p) => p.obj);
      o.template ||= 'blank'; o.color ||= '#4f8cff';
      if (x.parent || o.group !== undefined) o.group = x.parent;
    }
    for (const g of next.Groups.values()) if (g.parent || g.obj.group !== undefined) g.obj.group = g.parent;
    tree.notebooks = kids(next.Notebooks, () => true).map(({ obj }) => Object.assign(obj, {
      open: obj.open ?? true,
      groups: kids(next.Groups, (g) => g.book === obj.id).map((g) => g.obj),
      sections: kids(next.Sections, (x) => x.book === obj.id).map((x) => x.obj)
    }));
    for (const { t, name, category, fav } of templates) {
      let c = category && (tree.tcats ||= []).find((x) => x.name === category);
      if (category && !c) tree.tcats.push(c = { id: host.uid(), name: category });
      Object.assign(t, { name, cat: c ? c.id : '', fav, edited: Date.now() });
    }
    for (const [id, data] of objects) await host.write(id, data);
  }

  const guard = (job) => async () => {
    try { await job(); } catch (e) { Log.error('Workbook: ' + (e?.stack || e), 'export'); host.ask('Workbook: ' + (e?.message || e), null); }
  };
  const exportBook = guard(async () => {
    await host.flush();
    host.deliver(workbook(await collect()), `InkNotes-structure-${new Date().toISOString().slice(0, 10)}.xlsx`);
  });
  async function importBuffer(buf) {
    await host.flush();
    const p = await plan(await readBook(buf));
    if (p.errors.length) return host.ask(`Nothing was changed. Fix these and import again:\n${p.errors.slice(0, 8).join('\n')}${p.errors.length > 8 ? `\n…and ${p.errors.length - 8} more.` : ''}`, null);
    const c = p.changes;
    if (!Object.values(c).some(Boolean)) return host.ask('The workbook matches your notes. There is nothing to change.', null);
    if (!(await host.ask(`Apply ${c.renamed} rename(s), ${c.moved} move(s), ${c.created} new container(s) and ${c.edited} other edit(s)?\nA backup is saved first.`, null))) return;
    await host.backup();
    await apply(p);
    host.refresh();
    Log.audit('Reorganised notes from a workbook', 'export');
    await host.ask('Your notes are reorganised.', null);
  }
  function importBook() {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.xlsx' });
    input.onchange = guard(async () => importBuffer(await input.files[0].arrayBuffer()));
    input.click();
  }
  return { init: (h) => { host = h; }, exportBook, importBook, importBuffer };
})();
