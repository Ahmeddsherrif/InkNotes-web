// The one pointer gesture behind everything that is dragged: rows, object cards, pens and column headings.
// Works with mouse, finger and Pencil (HTML5 drag does not on iPad). It knows nothing about what moves.
//   hold  ms a finger or Pencil must rest before it may drag (0 = at once); a mouse never waits
//   slop  pixels of movement that turn a press into a drag
//   axis  'x' measures sideways movement only
// Callbacks: onArm (the hold is over), onStart, onMove(event), onEnd({ event, moved, released, mouse }).
export function dragGesture(down, { hold = 0, slop = 7, axis, onArm, onStart, onMove, onEnd }) {
  const { pointerId, clientX, clientY, target } = down, mouse = down.pointerType === 'mouse';
  let armed = mouse || !hold, held = false, moved = false, over = false;
  const timer = armed ? 0 : setTimeout(() => { armed = held = true; onArm?.(); }, hold);
  // On the pressed element itself, so it still arrives if the list is redrawn under the finger.
  const still = (e) => { if ((held || moved) && e.cancelable) e.preventDefault(); };
  const move = (e) => {
    if (e.pointerId !== pointerId) return;
    const dx = e.clientX - clientX, far = (axis === 'x' ? Math.abs(dx) : Math.hypot(dx, e.clientY - clientY)) >= slop;
    if (!armed) { if (far) end(); return; } // a scroll, not a drag
    if (!moved) { if (!far) return; moved = true; onStart?.(e); }
    onMove?.(e);
  };
  function end(event) {
    if (over || (event?.pointerId !== undefined && event.pointerId !== pointerId)) return;
    over = true; clearTimeout(timer);
    removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
    removeEventListener('keydown', escape, true); removeEventListener('blur', end);
    target.removeEventListener('touchmove', still);
    onEnd?.({ event, moved, mouse, released: event?.type === 'pointerup' && armed });
  }
  const escape = (e) => { if (e.key === 'Escape' && moved) { e.preventDefault(); e.stopPropagation(); end(); } };
  addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  addEventListener('keydown', escape, true); addEventListener('blur', end);
  target.addEventListener('touchmove', still, { passive: false });
}
