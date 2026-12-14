import {
  createMenuInputState,
  findNextSpatialCandidate,
  isDualSenseId,
  selectActiveGamepad,
} from './gamepad-nav-core.js';

export {
  createMenuInputState,
  findNextSpatialCandidate,
  isDualSenseId,
  padHasActivity,
  readMenuPadState,
  selectActiveGamepad,
} from './gamepad-nav-core.js';

/**
 * Check whether a DOM element is visible and selectable for menu navigation.
 */
export function isElementNavigable(el) {
  if (!el || !el.isConnected) return false;
  if (el.disabled || el.hidden) return false;
  if (el.getAttribute && el.getAttribute('aria-disabled') === 'true') return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/**
 * Create a gamepad menu navigator for a page or app.
 *
 * Options:
 * - getItems: () => Element[] (required)
 * - getInitialItem: (items: Element[]) => Element | null
 * - isActive: () => boolean (default () => true)
 * - onConfirm: (el: Element, info) => void (default: el.click())
 * - onBack: (info) => void
 * - onStart: (info) => void
 * - onShoulder: (dir: -1 | 1, info) => void
 * - onConnectionChange: (info | null) => void
 * - onFocusChange: (el | null) => void
 * - wrapRow: boolean (default true)
 * - wrapColumn: boolean (default false)
 * - autoPoll: boolean (default true)
 * - focusClass: string (default 'gp-focus')
 * - bodyActiveClass: string (default 'gp-nav-active')
 * - initialDelayMs: number (default 360)
 * - repeatIntervalMs: number (default 140)
 */
export function createGamepadMenuNav(options = {}) {
  const {
    getItems,
    getInitialItem = null,
    isActive = () => true,
    onConfirm = null,
    onBack = null,
    onStart = null,
    onShoulder = null,
    onConnectionChange = null,
    onFocusChange = null,
    wrapRow = true,
    wrapColumn = false,
    autoPoll = true,
    focusClass = 'gp-focus',
    bodyActiveClass = 'gp-nav-active',
    initialDelayMs = 360,
    repeatIntervalMs = 140,
  } = options;

  const inputState = createMenuInputState({ initialDelayMs, repeatIntervalMs });
  let preferredPadIndex = null;
  let connectedInfo = null;
  let currentEl = null;
  let visualActive = false;
  let wasMenuActive = false;
  let rafId = null;
  let destroyed = false;
  let paused = false;
  let lastFocusCheck = 0;

  // The Gamepad API has no button events, so buttons have to be read every frame, but only
  // while a controller is actually connected. Until the browser reports one (it does on the
  // first button press), step() returns at once and the auto-poll loop stays asleep.
  function countPads(ignoreIndex = -1) {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return 0;
    let n = 0;
    try {
      for (const p of navigator.getGamepads() || []) {
        if (p && p.connected !== false && p.index !== ignoreIndex) n += 1;
      }
    } catch {
      return 0;
    }
    return n;
  }
  let padCount = countPads();

  function getNavigableItems() {
    if (typeof getItems !== 'function') return [];
    const raw = getItems() || [];
    const seen = new Set();
    const out = [];
    for (const el of raw) {
      if (el && !seen.has(el) && isElementNavigable(el)) {
        seen.add(el);
        out.push(el);
      }
    }
    return out;
  }

  function applyFocusVisual(el) {
    if (currentEl && currentEl !== el) {
      currentEl.classList.remove(focusClass);
    }
    currentEl = el || null;
    if (currentEl && visualActive) {
      currentEl.classList.add(focusClass);
      try {
        currentEl.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      } catch {
        // Ignore in environments without scrollIntoView options support
      }
    }
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle(bodyActiveClass, Boolean(visualActive && currentEl));
    }
    if (onFocusChange) onFocusChange(visualActive ? currentEl : null);
  }

  function clearFocusVisual() {
    if (currentEl) {
      currentEl.classList.remove(focusClass);
    }
    visualActive = false;
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.remove(bodyActiveClass);
    }
    if (onFocusChange) onFocusChange(null);
  }

  function pickInitial(items) {
    if (!items.length) return null;
    if (typeof getInitialItem === 'function') {
      const preferred = getInitialItem(items);
      if (preferred && items.includes(preferred)) return preferred;
    }
    return items[0];
  }

  function ensureFocus(preferInitial = false) {
    const items = getNavigableItems();
    if (!items.length) {
      applyFocusVisual(null);
      return null;
    }
    if (!preferInitial && currentEl && items.includes(currentEl)) {
      applyFocusVisual(currentEl);
      return currentEl;
    }
    const next = pickInitial(items);
    applyFocusVisual(next);
    return next;
  }

  function setConnected(info) {
    const prevKey = connectedInfo ? `${connectedInfo.index}:${connectedInfo.name}` : '';
    const nextKey = info ? `${info.index}:${info.name}` : '';
    if (prevKey === nextKey) return;
    connectedInfo = info;
    if (!info) {
      clearFocusVisual();
    } else if (isActive()) {
      visualActive = true;
      ensureFocus(true);
    }
    if (onConnectionChange) onConnectionChange(info);
  }

  function moveFocus(direction) {
    const items = getNavigableItems();
    if (!items.length) {
      applyFocusVisual(null);
      return;
    }

    if (!visualActive || !currentEl || !items.includes(currentEl)) {
      visualActive = true;
      const initial = pickInitial(items);
      applyFocusVisual(initial);
      return;
    }

    const candidates = items.map((el, idx) => {
      const r = el.getBoundingClientRect();
      return {
        id: idx,
        el,
        rect: {
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        },
      };
    });

    const curIdx = items.indexOf(currentEl);
    const curCand = candidates[curIdx];
    const next = findNextSpatialCandidate(curCand.rect, candidates, direction, {
      wrapRow,
      wrapColumn,
      excludeId: curIdx,
    });

    if (next && next.el) {
      visualActive = true;
      applyFocusVisual(next.el);
    }
  }

  function activateCurrent(info) {
    const items = getNavigableItems();
    if (!items.length) return;
    if (!visualActive || !currentEl || !items.includes(currentEl)) {
      visualActive = true;
      ensureFocus(true);
    }
    if (!currentEl) return;

    const target = currentEl;
    // Brief visual press feedback
    target.classList.add('gp-pressed');
    setTimeout(() => target.classList.remove('gp-pressed'), 120);

    if (typeof onConfirm === 'function') {
      onConfirm(target, info);
    } else {
      if (isNavLink(target)) handlePageHide();
      target.click();
    }
  }

  function isNavLink(el) {
    if (!el || el.tagName !== 'A') return false;
    const href = el.getAttribute ? (el.getAttribute('href') || '').trim() : '';
    if (!href || href.startsWith('#') || /^javascript:/i.test(href)) return false;
    if (el.hasAttribute && el.hasAttribute('download')) return false;
    const targetAttr = el.getAttribute ? (el.getAttribute('target') || '').trim().toLowerCase() : '';
    if (targetAttr && targetAttr !== '_self') return false;
    return true;
  }

  function handleLinkClick(e) {
    if (!e || e.defaultPrevented) return;
    const link = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (isNavLink(link)) handlePageHide();
  }

  function getActivePad() {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    const pad = selectActiveGamepad(pads, preferredPadIndex);
    if (pad) preferredPadIndex = pad.index;
    return pad;
  }

  /**
   * Poll gamepad and advance menu navigation by one frame.
   * Safe to call manually inside an existing requestAnimationFrame loop when autoPoll is false.
   */
  function step(nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()) {
    if (destroyed || paused) return null;
    if (!padCount) {
      if (connectedInfo) {
        setConnected(null);
        inputState.update(null, nowMs);
      }
      return null;
    }

    const pad = getActivePad();
    const activeNow = Boolean(isActive());

    if (!pad) {
      setConnected(null);
      wasMenuActive = activeNow;
      inputState.update(null, nowMs);
      return null;
    }

    const padSummary = {
      index: pad.index,
      name: pad.id || 'Game Controller',
      isDualSense: isDualSenseId(pad.id),
    };

    const justConnected = !connectedInfo;

    // Guard against button bleed-through when transitioning into a menu
    // or on the very first frame a controller wakes up/connects.
    if (activeNow && (!wasMenuActive || justConnected)) {
      wasMenuActive = true;
      inputState.consumeCurrent(pad, nowMs);
      setConnected(padSummary);
      visualActive = true;
      ensureFocus(true);
      return null;
    }

    if (!activeNow) {
      if (wasMenuActive) {
        wasMenuActive = false;
        clearFocusVisual();
      }
      setConnected(padSummary);
      inputState.consumeCurrent(pad, nowMs);
      return null;
    }

    wasMenuActive = true;
    setConnected(padSummary);

    // Keep current focus valid if the DOM changed. Checking visibility forces a style/layout
    // pass, so do it a few times a second rather than every frame.
    if (visualActive && (!currentEl || nowMs - lastFocusCheck > 250)) {
      lastFocusCheck = nowMs;
      if (!currentEl || !isElementNavigable(currentEl)) ensureFocus(true);
    }

    const frame = inputState.update(pad, nowMs);
    if (!frame.connected) return frame;

    if (!visualActive && frame.anyAction) {
      visualActive = true;
      ensureFocus(false);
      // If user woke controller focus with Confirm while nothing was highlighted,
      // highlight first instead of blind-clicking an unhighlighted button.
      if (!frame.moveDir && frame.confirmJustPressed) {
        return frame;
      }
    }

    if (frame.moveDir) {
      moveFocus(frame.moveDir);
    }
    if (frame.confirmJustPressed) {
      activateCurrent(frame.raw);
    } else if (frame.backJustPressed && typeof onBack === 'function') {
      onBack(frame.raw);
    } else if (frame.startJustPressed && typeof onStart === 'function') {
      onStart(frame.raw);
    } else if (frame.prevShoulderJustPressed && typeof onShoulder === 'function') {
      onShoulder(-1, frame.raw);
    } else if (frame.nextShoulderJustPressed && typeof onShoulder === 'function') {
      onShoulder(1, frame.raw);
    }

    return frame;
  }

  function refresh(preferInitial = false) {
    if (!isActive()) {
      clearFocusVisual();
      return;
    }
    if (connectedInfo && visualActive) {
      ensureFocus(preferInitial);
    } else if (connectedInfo && preferInitial) {
      visualActive = true;
      ensureFocus(true);
    }
  }

  function focusElement(el) {
    if (!el || !isElementNavigable(el)) return;
    visualActive = Boolean(connectedInfo);
    applyFocusVisual(el);
  }

  function consumeCurrentButtons() {
    const pad = getActivePad();
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    inputState.consumeCurrent(pad, now);
  }

  // Hide visual focus ring when user switches back to pointer/touch
  function handlePointerDown(e) {
    if (e.pointerType === 'mouse' || e.pointerType === 'touch') {
      clearFocusVisual();
    }
  }

  function handleGamepadConnected(e) {
    padCount = Math.max(1, countPads());
    if (e && e.gamepad && preferredPadIndex === null) {
      preferredPadIndex = e.gamepad.index;
    }
    step();
    startLoop();
  }

  function handleGamepadDisconnected(e) {
    padCount = countPads(e && e.gamepad ? e.gamepad.index : -1);
    if (e && e.gamepad && preferredPadIndex === e.gamepad.index) {
      preferredPadIndex = null;
    }
  }

  function handlePageHide() {
    paused = true;
    if (rafId !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function handlePageShow(e) {
    if (destroyed || (!paused && !(e && e.persisted))) return;
    paused = false;
    padCount = countPads();
    if (padCount) startLoop();
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('gamepadconnected', handleGamepadConnected);
    window.addEventListener('gamepaddisconnected', handleGamepadDisconnected);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);
    window.addEventListener('pageshow', handlePageShow);
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('click', handleLinkClick);
  }

  function loop(now) {
    rafId = null;
    if (destroyed || paused) return;
    step(now);
    // sleep once the last controller is gone (step has already cleared the focus ring)
    if (padCount && !paused) rafId = window.requestAnimationFrame(loop);
  }

  function startLoop() {
    if (!autoPoll || destroyed || paused || rafId !== null) return;
    if (typeof window === 'undefined' || !window.requestAnimationFrame) return;
    rafId = window.requestAnimationFrame(loop);
  }

  if (padCount) startLoop();

  function destroy() {
    destroyed = true;
    paused = true;
    if (rafId !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    clearFocusVisual();
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('gamepadconnected', handleGamepadConnected);
      window.removeEventListener('gamepaddisconnected', handleGamepadDisconnected);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);
      window.removeEventListener('pageshow', handlePageShow);
    }
    if (typeof document !== 'undefined' && document.removeEventListener) {
      document.removeEventListener('click', handleLinkClick);
    }
  }

  return {
    step,
    refresh,
    focusElement,
    clearFocus: clearFocusVisual,
    consumeCurrentButtons,
    getFocusedElement: () => (visualActive ? currentEl : null),
    isConnected: () => Boolean(connectedInfo),
    /** True while the browser reports at least one controller (cheap: no polling). */
    hasGamepad: () => padCount > 0,
    destroy,
  };
}

// Expose globally for non-module app scripts (e.g. nerf-gun-fight)
if (typeof window !== 'undefined') {
  window.BirchGamepadNav = {
    createGamepadMenuNav,
    isElementNavigable,
  };
}
