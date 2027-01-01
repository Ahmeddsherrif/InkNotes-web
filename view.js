// What is on screen: the chosen tab, and whether the sidebar is put away. Code asks here
// instead of pressing buttons or reading classes.
const body = document.body.classList;
const buttons = () => document.querySelectorAll('[data-rtab]');
const listeners = [];
let tab = 'draw';

export const View = {
  get tab() { return tab; },
  onTab: (run) => listeners.push(run),
  setTab(name) {
    tab = name;
    for (const b of buttons()) b.classList.toggle('on', b.dataset.rtab === name);
    for (const run of listeners) run(name);
  },
  get isFull() { return body.contains('full'); },
  get sidebarHidden() { return body.contains('full') || body.contains('nonav'); },
  setFull: (on) => { body.toggle('full', on); },
  hideSidebar: () => { body.add('nonav'); },
  showSidebar: () => { body.remove('nonav', 'full'); },
  toggleSidebar: () => { if (body.contains('full')) View.showSidebar(); else body.toggle('nonav'); },
  toggleFull: () => { if (View.sidebarHidden) View.showSidebar(); else View.setFull(true); },
};

for (const b of buttons()) b.onclick = () => View.setTab(b.dataset.rtab);
