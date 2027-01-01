import { Meta } from './meta.js';
// An object as one self-contained node: its properties, ink, links and sheet rows. This is the export/import format.
export const ObjectNode = (() => {
  const TYPES = { text: 'Text', number: 'Number', date: 'Date', checkbox: 'Checkbox', list: 'List', category: 'Category', labels: 'Labels' };
  const START = [{ name: 'Name', type: 'text' }, { name: 'Category', type: 'category' }, { name: 'Labels', type: 'labels' }, { name: 'Status', type: 'list', options: ['To do', 'Doing', 'Done'] }];
  const SINGLE = { category: 'cat', labels: 'tags' }; // one of each per sheet, stored where Meta renames and merges them
  const columns = (record) => (record?.cols || START).map((c) => (typeof c === 'string' ? { name: c, type: 'text' } : { ...c }));
  const read = (row, col) => String((SINGLE[col.type] ? row[SINGLE[col.type]] : row.f?.[col.name]) ?? '');
  const write = (row, col, value) => {
    if (SINGLE[col.type]) return { ...row, [SINGLE[col.type]]: value };
    const f = { ...row.f }; if (value) f[col.name] = value; else delete f[col.name];
    return { ...row, f };
  };

  // The object's own properties: [name in the file, key on the record, to the file, from the file].
  const text = (v) => String(v ?? '').slice(0, 2000);
  const PROPS = [
    ['name', 'name', text, text],
    ['category', 'cat', text, text],
    ['labels', 'tags', (v) => Meta.split(v), (v) => Meta.join(Array.isArray(v) ? v : [])],
    ['colour', 'label', text, text],
    ['hidden', 'hide', (v) => !!v, (v) => (v ? 1 : 0)],
    ['gtd', 'gtd', text, text], // the GTD decision, as JSON text
    ['fields', 'f', (v) => ({ ...v }), (v) => Object.fromEntries(Object.entries(v || {}).map(([k, x]) => [k, text(x)]))],
    ['placeholder', 'place', text, text], // the template placeholder it belongs to
    ['created', 'created', (v) => v || 0, (v) => Number(v) || Date.now()]
  ];
  const styles = (kind, names) => Object.fromEntries(names.filter(Boolean).map((n) => [n, Meta.colour(kind, n)]));

  function pack(obj, items) {
    const cols = columns(items.find((s) => s.sheet));
    const rows = items.filter((s) => s.row && s.links?.includes(obj.id));
    const all = [obj, ...rows];
    return {
      format: 'inknotes.object', version: 1, id: obj.id,
      ...Object.fromEntries(PROPS.map(([name, key, out]) => [name, out(obj[key])])),
      links: obj.links || [],
      ink: items.filter((s) => s.o === obj.id).map((s) => ({ ...s })),
      sheet: { columns: rows.length ? cols : [], rows: rows.map((r) => ({ id: r.id, objects: r.links, values: Object.fromEntries(cols.map((c) => [c.name, read(r, c)]).filter(([, v]) => v)) })) },
      styles: { category: styles('category', all.map((x) => x.cat)), label: styles('label', all.flatMap((x) => Meta.split(x.tags))) }
    };
  }
  const file = (objs, items) => (objs.length === 1 ? pack(objs[0], items) : { format: 'inknotes.objects', version: 1, objects: objs.map((o) => pack(o, items)) });

  const num = Number.isFinite;
  const validInk = (s) => s && (Array.isArray(s.p) ? s.p.length >= 3 && s.p.length % 3 === 0 && s.p.every(num) && typeof s.c === 'string' && num(s.w)
    : s.t === 'text' && typeof s.s === 'string' && num(s.x) && num(s.y) && num(s.size));

  // Returns the records to add to (or update on) a page holding `items`. Everything gets a new id.
  function unpack(data, items, uid, external) { // external: a file, which may only use names that exist
    const nodes = data?.format === 'inknotes.objects' ? data.objects : data?.format === 'inknotes.object' ? [data] : null;
    if (!Array.isArray(nodes)) throw new Error('This is not an Ink Notes object file.');
    const ids = new Map(nodes.map((n) => [n.id, uid()])), out = [], rows = new Map();
    const sheet = items.find((s) => s.sheet), cols = columns(sheet);
    let added = false, last = Math.max(0, ...items.filter((s) => s.row).map((s) => s.n));
    const allowed = (type, v) => (!external || !SINGLE[type] ? v : type === 'category' ? Meta.known('category', [v])[0] || '' : Meta.join(Meta.known('label', Meta.split(v))));
    const mapped = (list) => (Array.isArray(list) ? list : []).map((id) => ids.get(id)).filter(Boolean);
    for (const node of nodes) {
      const ink = (node.ink || []).filter(validInk);
      if (!ink.length) continue;
      const id = ids.get(node.id);
      out.push({ id, t: 'obj', ...Object.fromEntries(PROPS.map(([name, key, , from]) => [key, from(node[name])])), links: mapped(node.links) });
      const made = out[out.length - 1];
      made.cat = allowed('category', made.cat); made.tags = allowed('labels', made.tags);
      for (const s of ink) { const { box, ...stroke } = s; out.push({ ...stroke, id: uid(), o: id }); }
      for (const r of node.sheet?.rows || []) {
        if (rows.has(r.id)) continue;
        let row = { id: uid(), t: 'obj', row: 1, n: ++last, f: {}, links: mapped(r.objects) };
        for (const c of node.sheet.columns || []) {
          if (!TYPES[c.type] || !c.name || /^(objects|__proto__)$/i.test(c.name)) continue;
          let col = cols.find((x) => x.name.toLowerCase() === String(c.name).toLowerCase()) || (SINGLE[c.type] && cols.find((x) => x.type === c.type));
          if (!col) { cols.push(col = { name: String(c.name), type: c.type, ...(c.options && { options: c.options.map(text) }) }); added = true; }
          const v = allowed(c.type, text(r.values?.[c.name]));
          if (v) row = write(row, col, v);
        }
        rows.set(r.id, row);
      }
    }
    if (rows.size && (!sheet || added)) out.push(sheet ? { ...sheet, cols } : { id: uid(), t: 'obj', sheet: 1, cols });
    return [...out, ...rows.values()];
  }
  return { TYPES, START, SINGLE, columns, read, write, pack, file, unpack };
})();
