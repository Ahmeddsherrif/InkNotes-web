// The "choose a destination" dialog: places.js plus what moving needs.
// It knows nothing about what is being moved: the caller passes a tree of nodes and says which
// ones can be picked.
import { extraRow, heading, libraryGroup } from './tree.js';
import { icon, make, open as browse, placeRow } from './places.js';

const RECENT = 'inknotes-recent-places';
const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT)) || []; } catch { return []; } };
const remember = (id) => { try { localStorage.setItem(RECENT, JSON.stringify([id, ...recent().filter((x) => x !== id)].slice(0, 8))); } catch { /* storage blocked */ } };

// isHere marks where the item is now; hereText, when given, keeps that place pickable.
function open({ title, hint, placeholder, roots, folds, canTake, isHere, hereText, onPick, trashCount, onTrash }) {
  const every = (list) => list.flatMap((n) => [n, ...every(n.kids)]), all = every(roots);
  const takes = (n) => canTake(n) && (!isHere(n) || !!hereText);
  let showClosed = false;
  const pick = (ui, n) => { ui.close(); remember(n.obj.id); onPick(n); };
  const here = all.find(isHere);
  const way = (list) => { for (const n of list) { if (n === here) return [n]; const down = way(n.kids); if (down) return [n, ...down]; } return null; };
  const path = here ? way(roots) : [roots[0]];
  // Recently used places that can still take this, outside closed notebooks.
  const shut = new Set(every(roots.filter((r) => r.closed)));
  const recents = () => recent().map((id) => all.find((n) => n.obj.id === id)).filter((n) => n && takes(n) && !shut.has(n));

  browse({
    title, hint, placeholder, folds,
    roots: () => roots,
    at: { book: path[0]?.obj.id, section: path.find((n) => n.type === 'section')?.obj.id },
    withPages: all.some((n) => n.type === 'section' && n.kids.length),
    activate: (n, ui) => (takes(n) ? () => pick(ui, n) : null),
    mark: (el, n) => {
      if (isHere(n) && n.type !== 'book') { el.append(make('em', { textContent: hereText || 'Current' })); el.classList.add('here'); }
      return el;
    },
    books: (ui, { row, listed }) => {
      const items = listed(ui.roots.filter((r) => !r.closed));
      if (recents().length) {
        const recentRow = extraRow('recent', { onclick: () => { ui.state.book = ui.state.section = null; ui.draw(); } });
        recentRow.classList.toggle('on', !ui.state.book);
        items.unshift(recentRow);
      }
      const closed = ui.roots.filter((r) => r.closed);
      const more = extraRow('more', { count: closed.length, onclick: () => {
        showClosed = !showClosed;
        if (!showClosed && ui.state.book?.closed) { ui.state.book = ui.roots[0]; ui.state.section = null; }
        ui.draw();
      } });
      more.setAttribute('aria-expanded', showClosed);
      more.classList.toggle('on', showClosed);
      if (showClosed) items.push(heading('Closed notebooks', true), ...(closed.length ? closed.map(row) : [make('p', { textContent: 'No closed notebooks.' })]));
      const trash = onTrash && extraRow('trash', { count: trashCount, onclick: () => { ui.close(); onTrash(); } });
      return { items, count: ui.roots.length - (showClosed ? 0 : closed.length), foot: libraryGroup([more, trash]) };
    },
    top: (ui, book) => {
      if (!canTake(book)) return [];
      const row = placeRow(book, { label: 'Top level', on: takes(book) ? () => pick(ui, book) : null });
      if (isHere(book)) row.append(make('em', { textContent: hereText || 'Current' }));
      return [row];
    },
    pagesFoot: (ui, section) => {
      const add = section?.kids.find((n) => n.type === 'new');
      return add && make('button', { type: 'button', className: 'mv-add', onclick: () => pick(ui, add) }, icon('add'), make('span', { textContent: 'New page' }));
    },
    searchable: (n, ui) => takes(n) && n.type !== 'new' && (showClosed || !ui.chain(n)[0].closed),
    foundLabel: (n) => (n.type === 'new' ? `New page in ${n.sec.name}` : n.name),
    recent: { title: 'Recently used', nodes: recents }
  });
}
export const Picker = { open };
