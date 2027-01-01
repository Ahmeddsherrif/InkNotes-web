import { Inbox } from './inbox.js';
import { Paper } from './templates.js';
// What the Settings window reads and changes.
export function bindSettings(ctx) {
  Settings.host = {
    get: () => ({ key: Inbox.shortcut.get(), light: !Paper.dark, finger: !!ctx.s.finger, pen: { ...ctx.s.pen } }),
    set(v) { if (v.light === Paper.dark) ctx.toggleTheme(); if (v.finger !== ctx.s.finger) { ctx.s.finger = ctx.tree.finger = v.finger; ctx.saveTree(); ctx.toolbar(); }
      ctx.s.pen = { ...v.pen };
      Inbox.shortcut.set(v.key);
      try { localStorage.setItem('inknotes.pen', JSON.stringify(ctx.s.pen)); } catch { /* private mode */ }
      ctx.saveTree();
      if (v.background !== undefined) window.desktop?.setBackground(v.background, v.key).then((r) => { if (r.error) ctx.ask(r.error, null); });
    }
  };
}
