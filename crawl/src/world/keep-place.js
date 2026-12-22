// This page redraws itself when the world changes. That used to throw away the box you were typing in
// (and the phone keyboard with it) and scroll the feed back to the top.

const SCROLLERS = '.wmap-places, .world-feed, .world-chat-log, .world-ticker-log';
const nameOf = (el) => `${el.tagName}|${el.id || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.textContent.trim().slice(0, 60)}`;

let restoring = false;
/** True while focus is being put back after a redraw, so nothing treats it as the player moving there. */
export const isRestoring = () => restoring;

/** Run `redraw`, then put focus, the cursor, half-typed text and scrolling back where they were. */
export function keepPlace(root, redraw) {
  const active = document.activeElement;
  const had = active && active !== root && root.contains(active) ? active : null;
  const key = had ? nameOf(had) : '';
  const typing = !!had && /^(INPUT|TEXTAREA)$/.test(had.tagName);
  const value = typing ? had.value : null;
  let sel = null;
  try { if (typing && had.selectionStart !== null) sel = [had.selectionStart, had.selectionEnd]; } catch { /* number inputs have no selection */ }
  const scrolls = [...root.querySelectorAll(SCROLLERS)].map((el) => [el.className, el.scrollTop, el.scrollLeft]);

  redraw();

  for (const [cls, top, left] of scrolls) if (top || left) {
    const el = [...root.querySelectorAll(SCROLLERS)].find((x) => x.className === cls);
    if (el) { el.scrollTop = top; el.scrollLeft = left; }
  }
  if (!had) return;
  // The map keeps its elements from one redraw to the next, and many of them share a label.
  const again = root.contains(had) && !had.disabled ? had : [...root.querySelectorAll(had.tagName)].find((el) => nameOf(el) === key && !el.disabled);
  if (!again) return;
  // A box the page fills in from its own draft already has its text. One with no draft gets it back here.
  if (typing && !again.dataset.draft && again.value !== value) again.value = value;
  restoring = true;
  try { again.focus({ preventScroll: true }); } finally { restoring = false; }
  try { if (sel) again.setSelectionRange(...sel); } catch { /* */ }
}
