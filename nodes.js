// Everything in the sidebar is a node: notebook, section group, section, page, object, and the trash.
// A node wraps a plain record of the tree (the saved and synced format is unchanged) and says, as a
// drop target, what it takes. Dragging, "Move to…", arranging and pasting all go through these rules.
//
// To add a kind: extend TreeNode, fill in takes() (and reveal() if a resting drag should open it),
// register it in TYPES, and give its rows data-kind and data-id.
import { Inbox } from './inbox.js';
import { Log } from './log.js';

// ---- section groups: sections stay in one flat list per notebook and point at their group ----
export const groupsOf = (nb) => nb?.groups || [];
// The chain of groups from the notebook down to this one; empty when it is missing or loops.
export function groupPath(nb, gid) {
  const out = [], seen = new Set();
  while (gid) {
    const g = groupsOf(nb).find((x) => x.id === gid);
    if (!g || seen.has(gid)) return [];
    seen.add(gid); out.unshift(g); gid = g.group;
  }
  return out;
}
export const groupOf = (nb, item) => groupPath(nb, item.group).at(-1)?.id || '';
export const setGroup = (item, gid) => { if (gid || item.group !== undefined) item.group = gid || ''; };
export function subtree(nb, gid) {
  const groups = groupsOf(nb).filter((g) => groupPath(nb, g.id).some((c) => c.id === gid));
  const ids = new Set(groups.map((g) => g.id));
  return { groups, sections: nb.sections.filter((x) => ids.has(x.group)) };
}

// ---- the node types ----
export class TreeNode {
  static kind = '';
  static label = '';
  static icon = '';
  static key = 'name'; // the property of the record that holds its name
  // The [parent, list] pairs of the tree that hold nodes of this kind.
  static lists() { return []; }

  constructor(env, record = {}, parent = null) { this.env = env; this.record = record; this.parent = parent; }
  get id() { return this.record.id; }
  get kind() { return this.constructor.kind; }
  get name() { return this.record[this.constructor.key]; }
  get locked() { return Inbox.locked(this.id); }

  // What this node takes when dropped on it: { draggedKind: (ids, at) => ({ mode, run }) or null }.
  takes() { return {}; }
  // at: { after: lower half of the row, dragging: false for menu commands }. mode: 'over', 'before' or 'after'.
  dropPlan({ kind, ids }, at = {}) {
    const free = ids.filter((id) => !Inbox.locked(id));
    if (!free.length || ids.includes(this.id)) return null;
    return this.takes()[kind]?.(free, at) || null;
  }
  // What a drag resting on this node does to open it, if the dragged kind could go inside.
  reveal() { return null; }

  into(run) { return { mode: 'over', run }; }
  // A place between rows; a sorted or filtered list has none to offer.
  beside(at, run) { return at.dragging && this.env.arranged(this.kind) ? null : { mode: at.after ? 'after' : 'before', run }; }
}

export class BookNode extends TreeNode {
  static kind = 'book';
  static label = 'Notebook';
  static icon = 'book';
  static lists(tree) { return [[null, tree.notebooks]]; }
  takes() {
    const { move } = this.env;
    return {
      book: (ids, at) => this.beside(at, () => move.books(ids, this.id, at.after)),
      group: ([id]) => this.into(() => move.group(id, this.record, '')),
      section: (ids) => this.into(() => move.sections(ids, this.id)),
      page: (ids) => this.into(() => move.pages(ids, move.lostSection(this.record).id))
    };
  }
  reveal(kind) {
    return kind === 'book' ? null : () => { this.env.tree().sel = { nb: this.id, sec: this.record.sections[0]?.id }; this.env.fly(2); };
  }
}

export class GroupNode extends TreeNode {
  static kind = 'group';
  static label = 'Section group';
  static icon = 'folder';
  static lists(tree) { return tree.notebooks.map((n) => [n, groupsOf(n)]); }
  takes() {
    const { move } = this.env, nb = this.parent;
    return {
      group: ([id]) => (subtree(nb, id).groups.some((g) => g.id === this.id) ? null : this.into(() => move.group(id, nb, this.id))), // never inside itself
      section: (ids) => this.into(() => move.sections(ids, nb.id, this.id)),
      page: (ids) => this.into(() => move.pages(ids, move.lostSection(nb, this.id).id))
    };
  }
  reveal(kind) {
    const closed = this.env.tree().closed;
    return kind === 'book' || !closed?.[this.id] ? null : () => { delete closed[this.id]; };
  }
}

export class SectionNode extends TreeNode {
  static kind = 'section';
  static label = 'Section';
  static icon = 'section';
  static lists(tree) { return tree.notebooks.map((n) => [n, n.sections]); }
  takes() {
    const { move } = this.env, nb = this.parent, gid = groupOf(nb, this.record);
    return {
      section: (ids, at) => this.beside(at, () => move.sections(ids, nb.id, gid, this.id, at.after)),
      group: ([id]) => (gid && subtree(nb, id).groups.some((g) => g.id === gid) ? null : this.into(() => move.group(id, nb, gid))),
      page: (ids) => this.into(() => move.pages(ids, this.id)),
      object: (ids) => this.into(() => this.env.moveObjects(ids, this.record)) // onto a new page
    };
  }
  reveal(kind) {
    return kind === 'page' || kind === 'object' ? () => { this.env.tree().sel = { nb: this.parent.id, sec: this.id }; this.env.fly(3); } : null;
  }
}

export class PageNode extends TreeNode {
  static kind = 'page';
  static label = 'Page';
  static icon = 'page';
  static key = 'title';
  static lists(tree) { return tree.notebooks.flatMap((n) => n.sections).map((s) => [s, s.pages]); }
  takes() {
    const { move } = this.env, sec = this.parent;
    return {
      page: (ids, at) => {
        // a list with its own order takes no position between rows, only "into this section"
        if (at.dragging && this.env.unordered(this.id)) {
          return ids.every((id) => sec.pages.some((p) => p.id === id)) ? null : this.into(() => move.pages(ids, sec.id));
        }
        return { mode: at.after ? 'after' : 'before', run: () => move.pages(ids, sec.id, this.id, at.after) };
      },
      object: (ids) => this.into(() => this.env.moveObjects(ids, sec, this.record))
    };
  }
}

// An object lives on the open page, not in the tree. It is dragged, but takes nothing itself.
export class PageObjectNode extends TreeNode {
  static kind = 'object';
  static label = 'Object';
}

export class TrashNode extends TreeNode {
  static kind = 'trash';
  takes() {
    return Object.fromEntries(Object.keys(TYPES).map((kind) => [kind, (ids) => this.into(() => this.env.trash(kind, ids))]));
  }
}

// The empty part of the notebook column: what has no place goes into a "Misplaced notebook".
export class LostNode extends TreeNode {
  static kind = 'lost';
  takes() {
    const { move } = this.env;
    return {
      group: ([id]) => this.into(() => move.group(id, move.lostBook(), '')),
      section: (ids) => this.into(() => move.sections(ids, move.lostBook().id)),
      page: (ids) => this.into(() => move.pages(ids, move.lostSection(move.lostBook()).id))
    };
  }
}

export const TYPES = Object.fromEntries([BookNode, GroupNode, SectionNode, PageNode, PageObjectNode].map((T) => [T.kind, T]));

// env: { tree, reselect, moved, newSection, uid, fly, arranged, unordered, trash, moveObjects }
export function createNodes(env) {
  function locate(kind, id) {
    for (const [parent, list] of TYPES[kind]?.lists(env.tree()) || []) {
      const i = list.findIndex((o) => o.id === id);
      if (i > -1) return { parent, list, i, obj: list[i] };
    }
  }
  const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const done = (text) => { Log.audit(text); env.reselect(); env.moved(); };
  const take = (kind, ids) => ids.map((id) => { const f = !Inbox.locked(id) && locate(kind, id); return f && f.list.splice(f.i, 1)[0]; }).filter(Boolean);
  // Inserts before or after a sibling, or at the end.
  const insert = (list, items, beside, after) => {
    const at = list.findIndex((x) => x.id === beside);
    list.splice(at < 0 ? list.length : at + (after ? 1 : 0), 0, ...items);
  };

  // The only code that moves tree records around.
  const move = {
    // Puts pages into a section, before or after another page, or at the end.
    pages(ids, secId, beside, after) {
      const sec = locate('section', secId)?.obj;
      if (!sec || ids.includes(beside)) return;
      const moving = take('page', ids);
      insert(sec.pages, moving, beside, after);
      done(`Moved ${count(moving.length, 'page')} to “${sec.name}”`);
    },
    // The same for sections: into a notebook or group, or beside another section.
    sections(ids, bookId, gid = '', beside, after) {
      const nb = locate('book', bookId)?.obj;
      if (!nb || ids.includes(beside)) return;
      const moving = take('section', ids);
      for (const x of moving) setGroup(x, gid);
      insert(nb.sections, moving, beside, after);
      done(`Moved ${count(moving.length, 'section')} to “${nb.name}”`);
    },
    books(ids, beside, after) {
      if (ids.includes(beside)) return;
      const tree = env.tree(), moving = tree.notebooks.filter((n) => ids.includes(n.id) && !Inbox.locked(n.id));
      const rest = tree.notebooks.filter((n) => !moving.includes(n));
      insert(rest, moving, beside, after);
      tree.notebooks = rest;
      done(`Moved ${count(moving.length, 'notebook')}`);
    },
    // A section group takes everything inside it along.
    group(id, nb, parentId) {
      const from = !Inbox.locked(id) && locate('group', id);
      if (!from) return;
      const moving = subtree(from.parent, id);
      if (moving.groups.some((g) => g.id === parentId)) return;
      if (nb !== from.parent) {
        from.parent.sections = from.parent.sections.filter((x) => !moving.sections.includes(x));
        from.parent.groups = from.parent.groups.filter((x) => !moving.groups.includes(x));
        nb.sections.push(...moving.sections);
        (nb.groups ||= []).push(...moving.groups);
      }
      setGroup(from.obj, parentId);
      done(`Moved section group “${from.obj.name}”`);
    },
    // Anything can be dropped anywhere. What does not fit there goes into a "Misplaced" container.
    lostSection(nb, gid = '') {
      let sec = nb.sections.find((x) => x.name === 'Misplaced pages' && groupOf(nb, x) === gid);
      if (!sec) { sec = env.newSection('Misplaced pages', env.tree().notebooks.flatMap((n) => n.sections).length); setGroup(sec, gid); nb.sections.push(sec); }
      return sec;
    },
    lostBook() {
      const tree = env.tree();
      let nb = tree.notebooks.find((n) => n.name === 'Misplaced notebook');
      if (!nb) tree.notebooks.push(nb = { id: env.uid(), name: 'Misplaced notebook', open: true, sections: [] });
      return nb;
    }
  };

  const shared = { ...env, move };
  function get(kind, id) {
    const at = locate(kind, id);
    return at ? new TYPES[kind](shared, at.obj, at.parent) : null;
  }
  return { locate, get, move, trash: new TrashNode(shared), lost: new LostNode(shared) };
}
