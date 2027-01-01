// The one inline rename editor: a text box laid over the name being changed.
// InlineRename(el, value) resolves to the new text, or null if cancelled or unchanged.
export const InlineRename = (() => {
  let finish = null;
  function textRect(el) {
    const box = el.getBoundingClientRect(), text = el.firstChild;
    if (text?.nodeType !== 3) return box;
    const range = document.createRange(); range.selectNodeContents(text);
    const line = range.getBoundingClientRect();
    return { left: box.left, width: box.width, top: line.top, height: line.height };
  }
  return function (el, value = '') {
    finish?.(true);
    const host = el?.closest('dialog') || document.body;
    const found = el?.getBoundingClientRect().width ? textRect(el) : null; // hidden or missing: top centre
    const box = found || { left: innerWidth / 2 - 130, top: 80, width: 260, height: 20 };
    const input = document.createElement('input');
    input.className = 'inline-rename'; input.value = value; input.maxLength = 200; input.setAttribute('aria-label', 'Name');
    const width = Math.min(Math.max(box.width, 140), innerWidth - 16), height = Math.max(28, box.height + 8);
    const left = Math.max(8, Math.min(box.left - 6, innerWidth - width - 8)), top = box.top + box.height / 2 - height / 2;
    Object.assign(input.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
    host.append(input);
    const at = input.getBoundingClientRect(); // a transformed dialog shifts fixed children
    input.style.left = `${2 * left - at.left}px`; input.style.top = `${2 * top - at.top}px`;
    return new Promise((resolve) => {
      const done = (save) => {
        if (finish !== done) return;
        finish = null; removeEventListener('resize', onResize);
        const next = input.value.trim(); input.remove();
        resolve(save && next !== value ? next : null);
      };
      const onResize = () => done(true);
      finish = done; addEventListener('resize', onResize);
      input.onkeydown = (e) => {
        e.stopPropagation();
        if (e.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
        e.preventDefault(); done(e.key === 'Enter');
      };
      input.onblur = () => done(true);
      input.focus({ preventScroll: true }); input.select();
    });
  };
})();
