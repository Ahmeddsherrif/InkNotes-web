import { thumb, picture } from './object-list.js';
// Enlarged preview over a blurred background while a mouse or pen rests on a small picture.
export const HoverPreview = (() => {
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

// The one small preview of ink, used by the sheet and the manager: click to open, rest on it to enlarge.
export function inkPreview(strokes, onClick) {
  const c = thumb(strokes);
  c.classList.add('ink-thumb');
  if (onClick) c.onclick = onClick;
  return HoverPreview.attach(c, () => picture(strokes));
}
// The same for a picture that is already an image (a template).
export const imagePreview = (img) => HoverPreview.attach(img, () => Object.assign(document.createElement('img'), { src: img.src, alt: '' }));
