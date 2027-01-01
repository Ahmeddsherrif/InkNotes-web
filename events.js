// The app's event bus: whoever changes something announces it, whoever shows it listens.
//   page: ink or objects changed    selection: the canvas selection changed    open: another page was loaded
//   idle: a pen or mouse gesture ended    render: the canvas was redrawn    tab: another ribbon tab    log: a log line was written
export const Bus = (() => {
  const subs = new Map();
  function on(names, fn) {
    const list = [].concat(names);
    for (const name of list) (subs.get(name) || subs.set(name, new Set()).get(name)).add(fn);
    return () => list.forEach((name) => subs.get(name)?.delete(fn));
  }
  // One failing listener never stops the others.
  function emit(name, data) {
    for (const fn of [...(subs.get(name) || [])]) try { fn(data); } catch (e) { console.error(`A "${name}" event handler failed`, e); }
  }
  // Runs fn once on the next frame, however many times it is asked.
  function coalesce(fn) {
    let frame = 0;
    return () => { frame ||= requestAnimationFrame(() => { frame = 0; fn(); }); };
  }
  return { on, emit, coalesce };
})();
