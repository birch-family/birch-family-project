// Everybody has a joystick and a bomb button: on the screen in their ship's colour, on a controller,
// or on the keyboard. They all end up in the three inputs ({ x, y, held, bomb }) that sim.js reads.

import { readMenuPadState } from '../../shared/gamepad-nav-core.js';

// Three spots on one keyboard, left to right like the joysticks on the screen.
export const KEYS = {
  KeyW: [0, 'up'], KeyS: [0, 'down'], KeyA: [0, 'left'], KeyD: [0, 'right'],
  KeyI: [1, 'up'], KeyK: [1, 'down'], KeyJ: [1, 'left'], KeyL: [1, 'right'],
  ArrowUp: [2, 'up'], ArrowDown: [2, 'down'], ArrowLeft: [2, 'left'], ArrowRight: [2, 'right'],
};

// The first one for each ship is the one the page shows. Space is for whoever steered last.
export const BOMB_KEYS = { KeyE: 0, KeyQ: 0, KeyO: 1, KeyU: 1, Enter: 2, NumpadEnter: 2, ShiftRight: 2, Slash: 2 };

const DEAD_ZONE = 0.22;

/** How far a finger has pushed a joystick, as { x, y } inside a circle of size 1. */
export function stickMove(dx, dy, reach) {
  const d = Math.hypot(dx, dy);
  if (d < reach * 0.15) return { x: 0, y: 0 };
  const k = 1 / Math.max(d, reach);
  return { x: dx * k, y: dy * k };
}

/** Which ship a controller gets the first time it's used: one nobody is flying, pink first. */
export function pickShipForPad(ships, padShips) {
  const used = new Set(padShips.values());
  const free = ships.find((ship) => !ship.human && !used.has(ship.id)) || ships.find((ship) => !used.has(ship.id));
  return free ? free.id : -1;
}

/** Stick or D-pad as a direction, written into `out`. */
export function readPadMove(pad, out) {
  const ax = (pad.axes && pad.axes[0]) || 0;
  const ay = (pad.axes && pad.axes[1]) || 0;
  const pressed = (i) => !!(pad.buttons && pad.buttons[i] && pad.buttons[i].pressed);
  out.x = (pressed(15) ? 1 : 0) - (pressed(14) ? 1 : 0);
  out.y = (pressed(13) ? 1 : 0) - (pressed(12) ? 1 : 0);
  if (!out.x && !out.y && Math.hypot(ax, ay) > DEAD_ZONE) { out.x = ax; out.y = ay; }
  const menu = readMenuPadState(pad); // knows the odd D-pads (Firefox on Linux, raw DualSense)
  if (!out.x && !out.y && menu.dir) {
    out.x = menu.dir === 'right' ? 1 : menu.dir === 'left' ? -1 : 0;
    out.y = menu.dir === 'down' ? 1 : menu.dir === 'up' ? -1 : 0;
  }
  out.start = menu.start;
  out.bomb = pressed(0) || pressed(1) || pressed(2) || pressed(3) || pressed(5) || pressed(7);
  return out;
}

/**
 * `sticks` are the three joystick areas on the screen, each with a knob inside; `buttons` their bomb
 * buttons. `getGame()` returns the game being played, or null. Call measure() after the page's layout changes.
 */
export function createInput(sticks, buttons, getGame) {
  const inputs = [0, 1, 2].map(() => ({ x: 0, y: 0, held: false, bomb: false }));
  const pressed = [false, false, false]; // bomb buttons since the last read
  const how = ['', '', '']; // what each ship was last steered with: touch, keys or pad
  let lastKeys = 0; // the ship steered from the keyboard most recently
  const keys = [0, 1, 2].map(() => ({ up: false, down: false, left: false, right: false }));
  const joys = sticks.map((el) => ({ el, knob: el.querySelector('i'), cx: 0, cy: 0, reach: 1, finger: null, x: 0, y: 0 }));
  const padShips = new Map(); // controller index -> ship
  const startWasDown = new Map();
  const bombWasDown = new Map();
  const move = { x: 0, y: 0, start: false, bomb: false };

  function measure() {
    for (const j of joys) {
      const box = j.el.getBoundingClientRect();
      j.cx = box.left + box.width / 2;
      j.cy = box.top + box.height / 2;
      j.reach = Math.max(1, j.knob.offsetWidth * 0.75);
    }
  }

  function push(j, x, y) {
    j.x = x;
    j.y = y;
    j.knob.style.transform = `translate(${x * j.reach}px, ${y * j.reach}px)`;
  }

  function letGo(j) {
    j.finger = null;
    push(j, 0, 0);
  }

  function clear() {
    joys.forEach(letGo);
    for (const k of keys) k.up = k.down = k.left = k.right = false;
    for (const i of inputs) { i.x = i.y = 0; i.held = i.bomb = false; }
    pressed.fill(false);
    // a button that closed a menu isn't a new press
    for (const index of startWasDown.keys()) { startWasDown.set(index, true); bombWasDown.set(index, true); }
  }

  window.addEventListener('keydown', (e) => {
    const k = KEYS[e.code];
    const bomb = e.code === 'Space' ? lastKeys : BOMB_KEYS[e.code];
    if ((!k && bomb === undefined) || !getGame() || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault(); // arrows and Space would scroll
    if (k) {
      keys[k[0]][k[1]] = true;
      lastKeys = k[0];
      how[k[0]] = 'keys';
    } else if (!e.repeat) pressed[bomb] = true;
  });
  window.addEventListener('keyup', (e) => {
    const k = KEYS[e.code];
    if (k) keys[k[0]][k[1]] = false;
  });
  window.addEventListener('blur', clear);

  buttons.forEach((b, i) => {
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault(); // acts at once, and never takes the keyboard focus
      if (getGame()) pressed[i] = true;
    });
  });

  for (const j of joys) {
    const drag = (e) => {
      const m = stickMove(e.clientX - j.cx, e.clientY - j.cy, j.reach);
      push(j, m.x, m.y);
    };
    j.el.addEventListener('pointerdown', (e) => {
      if (j.finger !== null || !getGame()) return;
      e.preventDefault();
      j.finger = e.pointerId;
      how[joys.indexOf(j)] = 'touch';
      try { j.el.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
      drag(e);
    });
    j.el.addEventListener('pointermove', (e) => { if (e.pointerId === j.finger) drag(e); });
    const lift = (e) => { if (e.pointerId === j.finger) letGo(j); };
    j.el.addEventListener('pointerup', lift);
    j.el.addEventListener('pointercancel', lift);
  }

  /**
   * Once per frame while playing. Returns true if someone pressed Start (pause).
   * `solo`: playing on several devices, so everything on this one flies that ship (-1: nobody).
   */
  function read(game, hasGamepad, solo = null) {
    for (let i = 0; i < 3; i++) {
      const k = keys[i];
      inputs[i].x = (k.right ? 1 : 0) - (k.left ? 1 : 0);
      inputs[i].y = (k.down ? 1 : 0) - (k.up ? 1 : 0);
      inputs[i].held = joys[i].finger !== null;
      if (joys[i].x || joys[i].y) { inputs[i].x = joys[i].x; inputs[i].y = joys[i].y; }
    }
    let paused = false;
    if (solo !== null) gather(solo);
    else for (let i = 0; i < 3; i++) if (pressed[i]) inputs[i].bomb = true;
    pressed.fill(false);
    if (hasGamepad) {
      for (const pad of navigator.getGamepads()) {
        if (!pad || !pad.connected) continue;
        readPadMove(pad, move);
        if (move.start && startWasDown.get(pad.index) === false) paused = true;
        startWasDown.set(pad.index, move.start);
        const bomb = move.bomb && bombWasDown.get(pad.index) === false;
        bombWasDown.set(pad.index, move.bomb);
        if (!move.x && !move.y && !bomb) continue;
        if (solo !== null) {
          if (solo >= 0) { how[solo] = 'pad'; if (move.x || move.y) { inputs[solo].x = move.x; inputs[solo].y = move.y; } if (bomb) inputs[solo].bomb = true; }
          continue;
        }
        if (!padShips.has(pad.index)) {
          const ship = pickShipForPad(game.ships, padShips);
          if (ship < 0) continue; // a fourth controller: all three ships have one
          padShips.set(pad.index, ship);
        }
        const input = inputs[padShips.get(pad.index)];
        how[padShips.get(pad.index)] = 'pad';
        if (move.x || move.y) { input.x = move.x; input.y = move.y; }
        if (bomb) input.bomb = true;
      }
    }
    return paused;
  }

  function gather(ship) {
    let x = 0;
    let y = 0;
    let held = false;
    for (const i of inputs) {
      if (!x && !y) { x = i.x; y = i.y; }
      held ||= i.held;
      i.x = i.y = 0;
      i.held = false;
    }
    if (ship < 0) return;
    Object.assign(inputs[ship], { x, y, held });
    if (held) how[ship] = 'touch';
    else if (x || y) how[ship] = 'keys';
    if (pressed.includes(true)) inputs[ship].bomb = true;
  }

  window.addEventListener('gamepaddisconnected', (e) => {
    padShips.delete(e.gamepad.index);
    startWasDown.delete(e.gamepad.index);
    bombWasDown.delete(e.gamepad.index);
  });

  return { inputs, how, read, clear, measure };
}
