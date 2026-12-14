// Safe page-navigation teardown for Steam Deck Flatpak Firefox (and all browsers).
//
// In SteamOS Gaming Mode (gamescope + Flatpak Firefox --kiosk), navigating away synchronously
// while a page still has an active WebGL context, AudioContext, EventSource, requestAnimationFrame
// loop, or Gamepad polling/rumble can deadlock Firefox during document swap.
//
// How this works:
// 1. Pages & subsystems register teardown callbacks via registerPageCleanup(fn) (e.g. stop rAF,
//    close AudioContext, dispose WebGL + WEBGL_lose_context, close EventSource, destroy gamepad-nav).
// 2. installSafeLinkNavigation() intercepts every same-tab page-changing <a href> click in capture
//    phase, calls preventDefault(), runs all registered cleanups, yields ~80 ms so Firefox finishes
//    an idle frame with zero active GPU/audio/gamepad handles, and then navigates cleanly.
// 3. JS-triggered navigations (Refresh, Play Solo, Leave, etc.) call navigateSafely(url) for the
//    exact same teardown-then-settle sequence.

export const DEFAULT_NAV_DELAY_MS = 80;

const cleanups = new Set();
const installedDocs = new WeakSet();
const installedWins = new WeakSet();

let navigating = false;
let cleaned = false;

/** Stop any active controller vibration motors so evdev isn't busy across document unload. */
export function stopAllRumble(nav = typeof navigator !== 'undefined' ? navigator : null) {
  if (!nav || typeof nav.getGamepads !== 'function') return;
  try {
    const pads = nav.getGamepads() || [];
    for (const pad of pads) {
      const act = pad && pad.vibrationActuator;
      if (!act) continue;
      if (typeof act.reset === 'function') {
        const p = act.reset();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } else if (typeof act.playEffect === 'function') {
        const p = act.playEffect('dual-rumble', { duration: 0, weakMagnitude: 0, strongMagnitude: 0 });
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    }
  } catch {
    // Ignore restricted/sandboxed Gamepad implementations
  }
}

/** Dispose a Three.js WebGLRenderer and explicitly lose its GL context before unloading. */
export function disposeWebGLRenderer(renderer) {
  if (!renderer) return;
  let gl = null;
  try {
    if (typeof renderer.getContext === 'function') gl = renderer.getContext();
  } catch { /* ignore */ }
  try {
    if (typeof renderer.dispose === 'function') renderer.dispose();
  } catch { /* ignore */ }
  try {
    if (gl && typeof gl.getExtension === 'function') {
      const ext = gl.getExtension('WEBGL_lose_context');
      if (ext && typeof ext.loseContext === 'function') ext.loseContext();
    }
  } catch { /* ignore */ }
}

/** Register a teardown callback to run before leaving the page. Returns an unregister function. */
export function registerPageCleanup(fn) {
  if (typeof fn !== 'function') return () => {};
  cleanups.add(fn);
  return () => { cleanups.delete(fn); };
}

/** Run every registered cleanup callback once per unload/navigation. */
export function runPageCleanup() {
  if (cleaned) return;
  cleaned = true;
  stopAllRumble();
  for (const fn of Array.from(cleanups)) {
    try {
      fn();
    } catch {
      // Never let one teardown error block navigation or other cleanups
    }
  }
}

/** Determine whether an <a> element performs a same-tab page navigation. */
export function isPageNavLink(el, currentHref = typeof location !== 'undefined' ? location.href : '') {
  if (!el || el.tagName !== 'A') return false;
  const rawHref = el.getAttribute ? (el.getAttribute('href') || '').trim() : (el.href || '').trim();
  if (!rawHref || rawHref.startsWith('#') || /^(?:javascript|mailto|tel):/i.test(rawHref)) return false;
  if (el.hasAttribute && el.hasAttribute('download')) return false;
  const targetAttr = el.getAttribute ? (el.getAttribute('target') || '').trim().toLowerCase() : '';
  if (targetAttr && targetAttr !== '_self') return false;
  if (currentHref && el.href) {
    try {
      const cur = new URL(currentHref);
      const next = new URL(el.href, cur);
      if (next.origin === cur.origin && next.pathname === cur.pathname && next.search === cur.search && next.hash) {
        return false; // in-page hash jump only
      }
    } catch { /* keep treating as navigation */ }
  }
  return true;
}

/**
 * Tear down all active page resources, wait briefly for Firefox's GPU/audio/gamepad threads to
 * settle completely idle, and then navigate to `href`.
 */
export function navigateSafely(href, {
  replace = false,
  delayMs = DEFAULT_NAV_DELAY_MS,
  loc = typeof location !== 'undefined' ? location : null,
  schedule = typeof setTimeout === 'function' ? setTimeout : (fn) => fn(),
} = {}) {
  if (!href || navigating) return false;
  navigating = true;
  runPageCleanup();
  const go = () => {
    if (!loc) return;
    if (replace && typeof loc.replace === 'function') loc.replace(href);
    else if (typeof loc.assign === 'function') loc.assign(href);
    else loc.href = href;
  };
  if (delayMs > 0) schedule(go, delayMs);
  else go();
  return true;
}

function resetNavState() {
  navigating = false;
  cleaned = false;
}

/**
 * Install capture-phase click interception on `doc` and lifecycle teardown on `win` so every
 * same-tab page-changing link automatically tears down WebGL/Audio/SSE/rAF/Gamepad before moving.
 */
export function installSafeLinkNavigation({
  doc = typeof document !== 'undefined' ? document : null,
  win = typeof window !== 'undefined' ? window : null,
  delayMs = DEFAULT_NAV_DELAY_MS,
} = {}) {
  if (win && typeof win.addEventListener === 'function' && !installedWins.has(win)) {
    installedWins.add(win);
    win.addEventListener('pagehide', runPageCleanup);
    win.addEventListener('beforeunload', runPageCleanup);
    win.addEventListener('pageshow', resetNavState);
  }
  if (doc && typeof doc.addEventListener === 'function' && !installedDocs.has(doc)) {
    installedDocs.add(doc);
    doc.addEventListener('click', (e) => {
      if (!e || e.defaultPrevented) return;
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      if (typeof e.button === 'number' && e.button !== 0) return;
      const link = e.target && typeof e.target.closest === 'function' ? e.target.closest('a[href]') : null;
      const loc = (win && win.location) || (typeof location !== 'undefined' ? location : null);
      if (!isPageNavLink(link, loc && loc.href ? loc.href : '')) return;
      const dest = (link.href && String(link.href)) || (link.getAttribute && link.getAttribute('href')) || '';
      if (!dest) return;
      // Only intercept with preventDefault when we actually have a real location to navigate to.
      if (loc && typeof e.preventDefault === 'function') {
        e.preventDefault();
        navigateSafely(dest, { delayMs, loc });
      } else {
        runPageCleanup();
      }
    }, true);
  }
}

/** Reset internal state (for unit tests). */
export function _resetForTests() {
  cleanups.clear();
  navigating = false;
  cleaned = false;
}

if (typeof window !== 'undefined') {
  window.BirchPageNav = {
    registerPageCleanup,
    runPageCleanup,
    navigateSafely,
    installSafeLinkNavigation,
    disposeWebGLRenderer,
    stopAllRumble,
  };
}
