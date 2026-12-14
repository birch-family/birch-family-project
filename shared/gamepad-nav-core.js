/**
 * Pure, DOM-free gamepad input & 2D spatial menu navigation logic.
 * Shared by the Birch Family Hub landing page and all family apps.
 */

export const DUALSENSE_REGEX = /dualsense|054c|ps5|playstation|^wireless controller/i;

export function isDualSenseId(id) {
  const text = id || '';
  if (/xbox|045e|nintendo|joy-con|pro controller/i.test(text)) return false;
  return DUALSENSE_REGEX.test(text);
}

export function padHasActivity(pad) {
  if (!pad || !pad.connected) return false;
  if (pad.axes) {
    const isStd = pad.mapping === 'standard';
    const isDualSense = isDualSenseId(pad.id);
    const evdevHat = readEvdevDpadAxes(pad, isStd, isDualSense);
    if (evdevHat.up || evdevHat.down || evdevHat.left || evdevHat.right) return true;
    // On raw 8-axis Linux evdev pads (xpad / Steam Virtual Gamepad), axis 2 is LT resting at -1;
    // sticks are axes [0, 1] and [3, 4]. Standard pads use axes [0..3] for both sticks.
    const stickAxes = !isStd && !isDualSense && pad.axes.length >= 8 && pad.axes.length < 10
      ? [0, 1, 3, 4]
      : [0, 1, 2, 3];
    for (const i of stickAxes) {
      if (i < pad.axes.length && Math.abs(pad.axes[i] || 0) > 0.28) return true;
    }
  }
  if (pad.buttons) {
    for (let i = 0; i < pad.buttons.length; i += 1) {
      const b = pad.buttons[i];
      if (b && (b.pressed || (b.value || 0) > 0.35)) return true;
    }
  }
  return false;
}

export function selectActiveGamepad(gamepads, preferredIndex = null) {
  if (!gamepads) return null;

  // Prefer whichever connected controller currently has live input
  for (let i = 0; i < gamepads.length; i += 1) {
    const p = gamepads[i];
    if (padHasActivity(p)) return p;
  }

  if (preferredIndex !== null && gamepads[preferredIndex] && gamepads[preferredIndex].connected) {
    return gamepads[preferredIndex];
  }

  for (let i = 0; i < gamepads.length; i += 1) {
    const p = gamepads[i];
    if (
      p &&
      p.connected &&
      (p.mapping === 'standard' ||
        (p.axes && p.axes.length >= 4) ||
        (p.buttons && p.buttons.length >= 4))
    ) {
      return p;
    }
  }

  return null;
}

function readButton(pad, idx, threshold = 0.35) {
  const b = pad && pad.buttons && pad.buttons[idx];
  if (!b) return false;
  return Boolean(b.pressed || (b.value || 0) > threshold);
}

/**
 * Decode hat-switch axis (axis 9 on some non-standard DualSense/HID mappings)
 * into cardinal booleans. Idle hat values are typically > 1.1 (e.g. 3.2857).
 */
function readHatSwitch(pad) {
  if (!pad || pad.mapping === 'standard' || !pad.axes || pad.axes.length < 10) {
    return { up: false, down: false, left: false, right: false };
  }
  const v = pad.axes[9];
  if (typeof v !== 'number' || v < -1.05 || v > 1.05) {
    return { up: false, down: false, left: false, right: false };
  }
  // Standard HID 8-way hat mapping: -1 = N, -0.71 = NE, -0.43 = E, -0.14 = SE,
  // 0.14 = S, 0.43 = SW, 0.71 = W, 1.0 = NW
  return {
    up: v <= -0.65 || v >= 0.9,
    right: v >= -0.8 && v <= -0.05,
    down: v >= -0.25 && v <= 0.5,
    left: v >= 0.35 && v <= 1.05,
  };
}

/**
 * Decode Linux evdev D-pad axes (ABS_HAT0X = axis 6, ABS_HAT0Y = axis 7) reported by Firefox on
 * Linux/SteamOS when an Xbox 360 or Steam Virtual Gamepad falls back to mapping "".
 */
function readEvdevDpadAxes(pad, isStd, isDualSense) {
  if (!pad || isStd || isDualSense || !pad.axes || pad.axes.length < 8 || pad.axes.length >= 10) {
    return { up: false, down: false, left: false, right: false };
  }
  const hx = pad.axes[6] || 0;
  const hy = pad.axes[7] || 0;
  return {
    left: hx <= -0.5,
    right: hx >= 0.5,
    up: hy <= -0.5,
    down: hy >= 0.5,
  };
}

/**
 * Normalize a raw Gamepad object into menu-navigation controls.
 * Supports standard mapping (Xbox, Steam Deck / Steam Virtual Gamepad, PS5 DualSense, Switch Pro,
 * generic USB/BT), raw Linux evdev Xbox/Steam pads, and raw non-standard DualSense HID mappings.
 */
export function readMenuPadState(pad, prevStickDir = { x: 0, y: 0 }) {
  if (!pad || !pad.connected) {
    return {
      connected: false,
      index: null,
      name: '',
      isDualSense: false,
      dir: null,
      stickDir: { x: 0, y: 0 },
      confirm: false,
      back: false,
      start: false,
      prevShoulder: false,
      nextShoulder: false,
      anyInput: false,
    };
  }

  const isStd = pad.mapping === 'standard';
  const isDualSense = isDualSenseId(pad.id);
  const rawDualSense = !isStd && isDualSense;
  const hat = readHatSwitch(pad);
  const evdevHat = readEvdevDpadAxes(pad, isStd, isDualSense);

  const dpadUp = readButton(pad, 12) || hat.up || evdevHat.up;
  const dpadDown = readButton(pad, 13) || hat.down || evdevHat.down;
  const dpadLeft = readButton(pad, 14) || hat.left || evdevHat.left;
  const dpadRight = readButton(pad, 15) || hat.right || evdevHat.right;

  const axX = (pad.axes && pad.axes[0]) || 0;
  const axY = (pad.axes && pad.axes[1]) || 0;

  const ACTIVATE = 0.52;
  const RELEASE = 0.3;

  let sx = 0;
  if (prevStickDir.x < 0) sx = axX <= -RELEASE ? -1 : axX >= ACTIVATE ? 1 : 0;
  else if (prevStickDir.x > 0) sx = axX >= RELEASE ? 1 : axX <= -ACTIVATE ? -1 : 0;
  else sx = axX <= -ACTIVATE ? -1 : axX >= ACTIVATE ? 1 : 0;

  let sy = 0;
  if (prevStickDir.y < 0) sy = axY <= -RELEASE ? -1 : axY >= ACTIVATE ? 1 : 0;
  else if (prevStickDir.y > 0) sy = axY >= RELEASE ? 1 : axY <= -ACTIVATE ? -1 : 0;
  else sy = axY <= -ACTIVATE ? -1 : axY >= ACTIVATE ? 1 : 0;

  let dir = null;
  if (dpadUp && !dpadDown) dir = 'up';
  else if (dpadDown && !dpadUp) dir = 'down';
  else if (dpadLeft && !dpadRight) dir = 'left';
  else if (dpadRight && !dpadLeft) dir = 'right';
  else if (sx !== 0 || sy !== 0) {
    if (sx !== 0 && sy !== 0) {
      dir = Math.abs(axX) >= Math.abs(axY) ? (sx > 0 ? 'right' : 'left') : sy > 0 ? 'down' : 'up';
    } else if (sx !== 0) {
      dir = sx > 0 ? 'right' : 'left';
    } else {
      dir = sy > 0 ? 'down' : 'up';
    }
  }

  const confirm = readButton(pad, rawDualSense ? 1 : 0);
  const back = readButton(pad, rawDualSense ? 2 : 1);
  const start = readButton(pad, isStd || isDualSense ? 9 : 7);
  const prevShoulder = readButton(pad, 4);
  const nextShoulder = readButton(pad, 5);

  const anyInput = Boolean(
    dir || confirm || back || start || prevShoulder || nextShoulder || padHasActivity(pad),
  );

  return {
    connected: true,
    index: pad.index,
    name: pad.id || 'Game Controller',
    isDualSense,
    dir,
    stickDir: { x: sx, y: sy },
    confirm,
    back,
    start,
    prevShoulder,
    nextShoulder,
    anyInput,
  };
}

/**
 * Stateful edge-trigger & directional auto-repeater for menu navigation.
 */
export function createMenuInputState({ initialDelayMs = 360, repeatIntervalMs = 140 } = {}) {
  let prevDir = null;
  let nextRepeatAt = 0;
  let stickDir = { x: 0, y: 0 };
  let prevButtons = {
    confirm: false,
    back: false,
    start: false,
    prevShoulder: false,
    nextShoulder: false,
  };

  function consumeCurrent(pad, nowMs = 0) {
    const state = readMenuPadState(pad, stickDir);
    stickDir = state.stickDir;
    prevDir = state.dir;
    nextRepeatAt = nowMs + initialDelayMs;
    prevButtons = {
      confirm: state.confirm,
      back: state.back,
      start: state.start,
      prevShoulder: state.prevShoulder,
      nextShoulder: state.nextShoulder,
    };
    return state;
  }

  function update(pad, nowMs = 0) {
    const state = readMenuPadState(pad, stickDir);
    stickDir = state.stickDir;

    if (!state.connected) {
      prevDir = null;
      nextRepeatAt = 0;
      prevButtons = {
        confirm: false,
        back: false,
        start: false,
        prevShoulder: false,
        nextShoulder: false,
      };
      return {
        connected: false,
        moveDir: null,
        confirmJustPressed: false,
        backJustPressed: false,
        startJustPressed: false,
        prevShoulderJustPressed: false,
        nextShoulderJustPressed: false,
        anyAction: false,
        raw: state,
      };
    }

    let moveDir = null;
    if (state.dir !== prevDir) {
      prevDir = state.dir;
      if (state.dir) {
        moveDir = state.dir;
        nextRepeatAt = nowMs + initialDelayMs;
      }
    } else if (state.dir && nowMs >= nextRepeatAt) {
      moveDir = state.dir;
      nextRepeatAt = nowMs + repeatIntervalMs;
    }

    const confirmJustPressed = state.confirm && !prevButtons.confirm;
    const backJustPressed = state.back && !prevButtons.back;
    const startJustPressed = state.start && !prevButtons.start;
    const prevShoulderJustPressed = state.prevShoulder && !prevButtons.prevShoulder;
    const nextShoulderJustPressed = state.nextShoulder && !prevButtons.nextShoulder;

    prevButtons = {
      confirm: state.confirm,
      back: state.back,
      start: state.start,
      prevShoulder: state.prevShoulder,
      nextShoulder: state.nextShoulder,
    };

    const anyAction = Boolean(
      moveDir ||
        confirmJustPressed ||
        backJustPressed ||
        startJustPressed ||
        prevShoulderJustPressed ||
        nextShoulderJustPressed,
    );

    return {
      connected: true,
      moveDir,
      confirmJustPressed,
      backJustPressed,
      startJustPressed,
      prevShoulderJustPressed,
      nextShoulderJustPressed,
      anyAction,
      raw: state,
    };
  }

  return { update, consumeCurrent };
}

function getCenter(r) {
  return {
    cx: r.left + r.width / 2,
    cy: r.top + r.height / 2,
  };
}

function overlap1D(aMin, aMax, bMin, bMax) {
  return Math.max(0, Math.min(aMax, bMax) - Math.max(aMin, bMin));
}

function gap1D(aMin, aMax, bMin, bMax) {
  return Math.max(0, Math.max(aMin, bMin) - Math.min(aMax, bMax));
}

function isSameRow(a, b) {
  const ca = getCenter(a);
  const cb = getCenter(b);
  const ovY = overlap1D(a.top, a.bottom, b.top, b.bottom);
  const minH = Math.max(1, Math.min(a.height, b.height));
  return ovY >= minH * 0.35 || Math.abs(ca.cy - cb.cy) <= minH * 0.45;
}

/**
 * 2D geometric spatial focus finder.
 * Candidates: Array<{ id, rect: { left, top, right, bottom, width, height } }>
 */
export function findNextSpatialCandidate(currentRect, candidates, direction, options = {}) {
  const { wrapRow = true, wrapColumn = false, excludeId = null } = options;
  if (!currentRect || !Array.isArray(candidates) || candidates.length === 0) return null;

  const others = candidates.filter((c) => c && c.rect && c.id !== excludeId);
  if (others.length === 0) return null;

  const cur = getCenter(currentRect);
  const EPS = 4;

  if (direction === 'left' || direction === 'right') {
    const sign = direction === 'right' ? 1 : -1;
    const sameRowOthers = others.filter((c) => isSameRow(currentRect, c.rect));
    const inDirSameRow = sameRowOthers.filter((c) => {
      const cc = getCenter(c.rect);
      return sign > 0 ? cc.cx > cur.cx + EPS : cc.cx < cur.cx - EPS;
    });

    if (inDirSameRow.length > 0) {
      let best = null;
      let bestScore = Infinity;
      for (const cand of inDirSameRow) {
        const cc = getCenter(cand.rect);
        const primaryGap = gap1D(currentRect.left, currentRect.right, cand.rect.left, cand.rect.right);
        const primaryDist = Math.abs(cc.cx - cur.cx);
        const perpDist = Math.abs(cc.cy - cur.cy);
        const score = primaryGap * 2.0 + primaryDist * 0.4 + perpDist * 0.8;
        if (score < bestScore) {
          bestScore = score;
          best = cand;
        }
      }
      return best;
    }

    if (wrapRow && sameRowOthers.length > 0) {
      // Wrap to the opposite end of the same row
      let target = sameRowOthers[0];
      for (let i = 1; i < sameRowOthers.length; i += 1) {
        const tc = getCenter(target.rect);
        const cc = getCenter(sameRowOthers[i].rect);
        if (sign > 0 ? cc.cx < tc.cx : cc.cx > tc.cx) {
          target = sameRowOthers[i];
        }
      }
      return target;
    }

    // Fallback: allow moving horizontally to a nearby candidate in a narrow cone
    let bestCone = null;
    let bestConeScore = Infinity;
    for (const cand of others) {
      const cc = getCenter(cand.rect);
      const dx = (cc.cx - cur.cx) * sign;
      if (dx <= EPS) continue;
      const perpGap = gap1D(currentRect.top, currentRect.bottom, cand.rect.top, cand.rect.bottom);
      if (perpGap > dx * 1.15 + 32) continue;
      const primaryGap = gap1D(currentRect.left, currentRect.right, cand.rect.left, cand.rect.right);
      const score = primaryGap + perpGap * 2.5 + Math.abs(cc.cy - cur.cy) * 0.4;
      if (score < bestConeScore) {
        bestConeScore = score;
        bestCone = cand;
      }
    }
    return bestCone;
  }

  if (direction === 'up' || direction === 'down') {
    const sign = direction === 'down' ? 1 : -1;
    const inDir = others.filter((c) => {
      if (isSameRow(currentRect, c.rect)) return false;
      const cc = getCenter(c.rect);
      return sign > 0 ? cc.cy > cur.cy + EPS : cc.cy < cur.cy - EPS;
    });

    if (inDir.length > 0) {
      let best = null;
      let bestScore = Infinity;
      for (const cand of inDir) {
        const cc = getCenter(cand.rect);
        const primaryGap = gap1D(currentRect.top, currentRect.bottom, cand.rect.top, cand.rect.bottom);
        const perpGap = gap1D(currentRect.left, currentRect.right, cand.rect.left, cand.rect.right);
        const perpCenterDist = Math.abs(cc.cx - cur.cx);
        const score = primaryGap * 1.0 + perpGap * 3.0 + perpCenterDist * 0.25;
        if (score < bestScore) {
          bestScore = score;
          best = cand;
        }
      }
      return best;
    }

    if (wrapColumn) {
      const opposite = others.filter((c) => !isSameRow(currentRect, c.rect));
      if (opposite.length === 0) return null;
      // Find extreme row in the opposite vertical direction
      let extremeY = sign > 0 ? Infinity : -Infinity;
      for (const cand of opposite) {
        const cc = getCenter(cand.rect);
        if (sign > 0 ? cc.cy < extremeY : cc.cy > extremeY) {
          extremeY = cc.cy;
        }
      }
      const extremeRow = opposite.filter((c) => Math.abs(getCenter(c.rect).cy - extremeY) <= 44);
      let best = extremeRow[0];
      let bestPerp = Infinity;
      for (const cand of extremeRow) {
        const cc = getCenter(cand.rect);
        const perpGap = gap1D(currentRect.left, currentRect.right, cand.rect.left, cand.rect.right);
        const score = perpGap * 3.0 + Math.abs(cc.cx - cur.cx);
        if (score < bestPerp) {
          bestPerp = score;
          best = cand;
        }
      }
      return best;
    }
  }

  return null;
}
