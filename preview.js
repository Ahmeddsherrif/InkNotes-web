// Enlarged preview over a blurred background while a mouse or pen rests on a small picture.
const HoverPreview = (() => {
  let source = null, veil = null, timer = 0;
  function close() { clearTimeout(timer); veil?.remove(); veil = source = null; }
  // The list may be redrawn under a still pointer, which never fires pointerleave.
  addEventListener('pointermove', (e) => { if (source && e.target !== source) close(); }, true);
  for (const type of ['pointerdown', 'wheel', 'keydown', 'blur']) addEventListener(type, close, true);
  function attach(node, make) {
    node.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch' || e.buttons) return;
      close(); source = node;
      timer = setTimeout(() => {
        if (!node.isConnected) return close();
        veil = document.createElement('div'); veil.className = 'preview-veil'; veil.append(make());
        (node.closest('dialog') || document.body).append(veil);
      }, 250);
    });
    node.addEventListener('pointerleave', close);
    return node;
  }
  return { attach };
})();
