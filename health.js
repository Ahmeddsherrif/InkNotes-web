// Warnings that are still happening. Each is logged once when it starts and once when it ends,
// and stays visible in a chip on screen until then.
import { Log } from './log.js';
import { Bus } from './events.js';

export const Health = (() => {
  const active = new Map();
  const chip = Object.assign(document.createElement('button'), { type: 'button', className: 'health-chip', hidden: true });
  const panel = Object.assign(document.createElement('div'), { className: 'health-panel', hidden: true });
  const line = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  function paint() {
    const n = active.size;
    chip.hidden = !n;
    if (!n) panel.hidden = true;
    chip.textContent = `⚠ ${n} warning${n === 1 ? '' : 's'}`;
    chip.setAttribute('aria-label', `${n} active warning${n === 1 ? '' : 's'}`);
    panel.replaceChildren(...[...active.values()].map((w) => {
      const box = document.createElement('section');
      box.append(line('b', w.title), line('p', w.effect), line('p', `What to do: ${w.todo}`), line('small', `Since ${new Date(w.since).toLocaleTimeString()}`));
      return box;
    }));
    Bus.emit('health');
  }
  function set(id, title, effect, todo, source = 'app') {
    const had = active.get(id);
    if (had?.title === title && had.effect === effect) return;
    active.set(id, { title, effect, todo, source, since: had?.since || Date.now() });
    if (!had) Log.warn(`${title}\n  Effect: ${effect}\n  What to do: ${todo}`, source);
    paint();
  }
  function clear(id) {
    const w = active.get(id);
    if (!w) return;
    active.delete(id);
    Log.info(`Resolved after ${Math.round((Date.now() - w.since) / 1000)} s: ${w.title}`, w.source);
    paint();
  }
  const toggle = (id, on, ...details) => (on ? set(id, ...details) : clear(id));

  chip.onclick = () => { panel.hidden = !panel.hidden; };
  document.body.append(panel, chip);

  const network = () => toggle('offline', !navigator.onLine, 'No internet connection',
    'Changes are kept on this device and are not synced.', 'Reconnect; syncing resumes by itself.', 'sync');
  async function device() {
    let blocked = false;
    try { localStorage.setItem('inknotes.probe', '1'); localStorage.removeItem('inknotes.probe'); } catch { blocked = true; }
    toggle('prefs', blocked, 'Settings cannot be saved on this device',
      'Preferences will be forgotten when the app closes.', 'Free some space, or leave private browsing.', 'storage');
    try {
      const { usage = 0, quota = 0 } = (await navigator.storage?.estimate?.()) || {};
      const used = quota ? usage / quota : 0;
      toggle('quota', used > 0.8, 'Device storage is almost full',
        `${Math.round(used * 100)}% of the space allowed to the app is used. New ink may fail to save.`, 'Export a backup, then empty the Trash or free device space.', 'storage');
    } catch { /* not reported by this browser */ }
  }
  addEventListener('online', network);
  addEventListener('offline', network);
  network(); device();
  setInterval(device, 5 * 60000);
  return { set, clear, toggle, list: () => [...active.values()] };
})();
