// A page that redraws itself swaps its buttons for new ones. Do that between a finger going down and
// coming up, and the browser drops the click: the button was pressed, and nothing happened. So while
// something is being pressed, the redraw waits for the click to land.
// createPressGuard is pure (timers can be passed in); guardPresses connects it to a page.

export const MAX_HOLD_MS = 2500; // a finger left resting on a button must not freeze the page
export const CLICK_WAIT_MS = 80; // on touch screens the click comes a moment after the finger lifts

export function createPressGuard(draw, { later = (f, ms) => setTimeout(f, ms), cancel = (t) => clearTimeout(t) } = {}) {
  let held = false;
  let waiting = false;
  let timer = null;
  const after = (ms) => { if (timer !== null) cancel(timer); timer = later(release, ms); };
  function release() {
    timer = null;
    held = false;
    if (waiting) request();
  }
  /** Draw now, or as soon as the press is over. */
  function request() {
    if (held) { waiting = true; return; }
    waiting = false;
    draw();
  }
  return {
    request,
    down() { held = true; after(MAX_HOLD_MS); },
    up() { if (held) after(CLICK_WAIT_MS); },
    /** The click got through: whatever it does may draw at once, and anything that waited goes next. */
    click() { if (held) { held = false; after(0); } },
  };
}

export function guardPresses(draw, doc = document) {
  const g = createPressGuard(draw);
  doc.addEventListener('pointerdown', (e) => { if (e.target.closest?.('button, a, label, summary, [role="button"]')) g.down(); }, true);
  doc.addEventListener('pointerup', () => g.up(), true);
  doc.addEventListener('pointercancel', () => g.up(), true);
  doc.addEventListener('click', () => g.click(), true);
  return g.request;
}
