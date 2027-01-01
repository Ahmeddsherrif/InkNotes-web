// The object model: what an object is, which ink it owns and how one is made. Every module asks
// here, so a new rule or property is added once. Pure data: no DOM and no imports.
export const Model = (() => {
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  // Sheet rows and sheet layouts are records of type 'obj' too, but they are not objects.
  const isObject = (s) => s.t === 'obj' && !s.row && !s.sheet && !s.slot;
  const isInk = (s) => s.t !== 'obj';
  const create = (props) => ({ id: uid(), t: 'obj', name: '', cat: '', tags: '', label: '', created: Date.now(), ...props });

  // [{ obj, strokes }] in one pass over the page, however many objects there are.
  function group(items, keep = isObject) {
    const ink = new Map();
    for (const s of items) {
      if (!s.o) continue;
      if (!ink.has(s.o)) ink.set(s.o, []);
      ink.get(s.o).push(s);
    }
    return items.filter((s) => s.t === 'obj' && keep(s)).map((obj) => ({ obj, strokes: ink.get(obj.id) || [] }));
  }
  const withInk = (items, keep) => group(items, keep).filter((g) => g.strokes.length);
  const visible = (items) => withInk(items).filter((g) => !g.obj.hide && !g.obj.hb);
  const hiddenIds = (items) => new Set(items.filter((s) => s.hb || (s.t === 'obj' && s.hide)).map((s) => s.id));
  // Ink that no object record claims.
  function loose(items) {
    const ids = new Set(items.filter((s) => s.t === 'obj').map((s) => s.id));
    return items.filter((s) => isInk(s) && !s.tp && !ids.has(s.o));
  }

  const AUTO = /^Object (\d+)$/;
  const autoNumber = (name) => AUTO.exec(name || '')?.[1];
  const autoName = (n) => `Object ${n}`;
  const nextNumber = (items) => 1 + Math.max(0, ...items.filter((s) => s.t === 'obj' && !s.row).map((s) => Number(autoNumber(s.name)) || 0));

  // Sheet rows that only belonged to these objects, and hold nothing but a name, go with them.
  const spareRows = (items, ids) => items.filter((s) => s.row && s.links?.length && s.links.every((l) => ids.includes(l))
    && Object.entries(s.f || {}).every(([k, v]) => !v || k.toLowerCase() === 'name'));

  return { uid, isObject, isInk, create, group, withInk, visible, hiddenIds, loose, autoNumber, autoName, nextNumber, spareRows };
})();
