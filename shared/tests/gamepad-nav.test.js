import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createMenuInputState,
  findNextSpatialCandidate,
  isDualSenseId,
  readMenuPadState,
  selectActiveGamepad,
} from '../gamepad-nav-core.js';
import { createGamepadMenuNav } from '../gamepad-nav.js';

function makePad({
  index = 0,
  id = 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)',
  mapping = 'standard',
  connected = true,
  axes = [0, 0, 0, 0],
  pressedButtons = [],
} = {}) {
  const buttons = Array.from({ length: 17 }, (_, i) => ({
    pressed: pressedButtons.includes(i),
    value: pressedButtons.includes(i) ? 1 : 0,
  }));
  return { index, id, mapping, connected, axes, buttons };
}

function makeRect(left, top, width, height) {
  return { left, top, right: left + width, bottom: top + height, width, height };
}

test('selectActiveGamepad prefers active controller over idle preferred controller', () => {
  const idlePad = makePad({ index: 0, id: 'Virtual Idle Pad' });
  const activePad = makePad({ index: 1, id: 'PS5 DualSense', pressedButtons: [0] });

  assert.equal(selectActiveGamepad([idlePad, activePad], 0), activePad);
  assert.equal(selectActiveGamepad([idlePad, makePad({ index: 1 })], 1).index, 1);
  assert.equal(selectActiveGamepad([makePad({ connected: false })], 0), null);
  assert.equal(isDualSenseId(activePad.id), true);
  assert.equal(isDualSenseId('Xbox Wireless Controller'), false);
});

test('readMenuPadState handles standard mapping, stick hysteresis, and diagonals', () => {
  // D-pad right + Cross
  const pad1 = makePad({ pressedButtons: [0, 15] });
  const s1 = readMenuPadState(pad1);
  assert.equal(s1.connected, true);
  assert.equal(s1.dir, 'right');
  assert.equal(s1.confirm, true);
  assert.equal(s1.back, false);

  // Stick below activate threshold stays neutral
  const padIdleStick = makePad({ axes: [0.4, 0, 0, 0] });
  const sIdle = readMenuPadState(padIdleStick, { x: 0, y: 0 });
  assert.equal(sIdle.dir, null);

  // Stick above activate threshold activates right, and stays active at 0.35 (hysteresis)
  const padRight = makePad({ axes: [0.65, 0, 0, 0] });
  const sRight = readMenuPadState(padRight, { x: 0, y: 0 });
  assert.equal(sRight.dir, 'right');
  assert.equal(sRight.stickDir.x, 1);

  const padHold = makePad({ axes: [0.35, 0, 0, 0] });
  const sHold = readMenuPadState(padHold, sRight.stickDir);
  assert.equal(sHold.dir, 'right');

  const padRelease = makePad({ axes: [0.2, 0, 0, 0] });
  const sRel = readMenuPadState(padRelease, sHold.stickDir);
  assert.equal(sRel.dir, null);

  // Diagonal stick picks dominant axis
  const padDiag = makePad({ axes: [0.58, -0.82, 0, 0] });
  assert.equal(readMenuPadState(padDiag).dir, 'up');

  // D-pad overrides stick
  const padOverride = makePad({ axes: [0.9, 0, 0, 0], pressedButtons: [13] });
  assert.equal(readMenuPadState(padOverride).dir, 'down');
});

test('readMenuPadState supports non-standard DualSense buttons and hat switch', () => {
  // Non-standard raw DualSense: Cross=1, Circle=2, hat axis 9 idle = 3.2857
  const idleRaw = makePad({
    mapping: '',
    axes: [0, 0, 0, 0, 0, 0, 0, 0, 0, 3.2857],
    pressedButtons: [1],
  });
  const s1 = readMenuPadState(idleRaw);
  assert.equal(s1.confirm, true);
  assert.equal(s1.back, false);
  assert.equal(s1.dir, null);

  const hatDown = makePad({
    mapping: '',
    axes: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.14],
    pressedButtons: [2],
  });
  const s2 = readMenuPadState(hatDown);
  assert.equal(s2.dir, 'down');
  assert.equal(s2.back, true);
});

test('readMenuPadState supports Steam Deck / Xbox controllers in both standard and raw Linux evdev mappings', () => {
  // Standard-mapped Steam Virtual Gamepad / Xbox pad
  const stdDeck = makePad({
    id: '28de-11ff-Valve Software Steam Virtual Gamepad',
    mapping: 'standard',
    pressedButtons: [0, 12],
  });
  const sStd = readMenuPadState(stdDeck);
  assert.equal(sStd.isDualSense, false);
  assert.equal(sStd.confirm, true);
  assert.equal(sStd.dir, 'up');

  // Raw Linux evdev Xbox 360 / Steam Virtual Gamepad (mapping "", 8 axes: HAT0X=6, HAT0Y=7; A=0, B=1, Start=7)
  const rawDeckA = makePad({
    id: '045e-028e-Microsoft X-Box 360 pad',
    mapping: '',
    axes: [0, 0, -1, 0, 0, -1, 0, 0],
    pressedButtons: [0],
  });
  const sRawA = readMenuPadState(rawDeckA);
  assert.equal(sRawA.confirm, true, 'A button (0) confirms on raw Xbox/Steam Deck pads');
  assert.equal(sRawA.back, false);
  assert.equal(sRawA.dir, null);

  const rawDeckDpad = makePad({
    id: '28de-11ff-Valve Software Steam Virtual Gamepad',
    mapping: '',
    axes: [0, 0, -1, 0, 0, -1, -1, 0],
    pressedButtons: [1, 7],
  });
  const sRawDpad = readMenuPadState(rawDeckDpad);
  assert.equal(sRawDpad.dir, 'left', 'evdev ABS_HAT0X=-1 maps to D-pad left');
  assert.equal(sRawDpad.back, true, 'B button (1) maps to back');
  assert.equal(sRawDpad.start, true, 'Start/Menu button (7) maps to start');

  const rawDeckIdle = makePad({
    index: 0,
    id: '28de-11ff-Valve Software Steam Virtual Gamepad',
    mapping: '',
    axes: [0, 0, -1, 0, 0, -1, 0, 0],
  });
  const rawDeckDown = makePad({
    index: 1,
    id: '28de-11ff-Valve Software Steam Virtual Gamepad',
    mapping: '',
    axes: [0, 0, -1, 0, 0, -1, 0, 1],
  });
  assert.equal(readMenuPadState(rawDeckDown).dir, 'down', 'evdev ABS_HAT0Y=+1 maps to D-pad down');
  assert.equal(selectActiveGamepad([rawDeckIdle, rawDeckDown], 0), rawDeckDown,
    'resting LT/RT (-1) is idle, while evdev D-pad axis activity selects the active controller');
});

test('createMenuInputState enforces edge triggers, repeat cadence, and consumeCurrent guard', () => {
  const input = createMenuInputState({ initialDelayMs: 360, repeatIntervalMs: 140 });
  const downAndConfirm = makePad({ pressedButtons: [0, 13] });

  // Simulate entering a menu while buttons are already held
  input.consumeCurrent(downAndConfirm, 1000);
  const f0 = input.update(downAndConfirm, 1016);
  assert.equal(f0.confirmJustPressed, false, 'Held confirm must not fire on menu entry');
  assert.equal(f0.moveDir, null, 'Held direction must not immediately fire on menu entry');

  // Release all
  const idle = makePad();
  input.update(idle, 1050);

  // Fresh Down press fires immediately
  const downOnly = makePad({ pressedButtons: [13] });
  const f1 = input.update(downOnly, 1100);
  assert.equal(f1.moveDir, 'down');

  // Still held before initialDelayMs: no repeat
  assert.equal(input.update(downOnly, 1300).moveDir, null);

  // After initialDelayMs (1100 + 360 = 1460): repeats
  assert.equal(input.update(downOnly, 1470).moveDir, 'down');

  // Before next repeatIntervalMs (1470 + 140 = 1610): no repeat
  assert.equal(input.update(downOnly, 1550).moveDir, null);

  // After repeatIntervalMs: repeats again
  assert.equal(input.update(downOnly, 1620).moveDir, 'down');

  // Switching direction emits immediately
  const rightOnly = makePad({ pressedButtons: [15] });
  assert.equal(input.update(rightOnly, 1636).moveDir, 'right');
});

test('findNextSpatialCandidate navigates horizontal rows and wraps cleanly', () => {
  // Landing page 3 cards side-by-side
  const cards = [
    { id: 'wizard', rect: makeRect(40, 200, 280, 220) },
    { id: 'nerf', rect: makeRect(340, 200, 280, 220) },
    { id: 'pinball', rect: makeRect(640, 200, 280, 220) },
  ];

  assert.equal(
    findNextSpatialCandidate(cards[0].rect, cards, 'right', { excludeId: 'wizard' }).id,
    'nerf',
  );
  assert.equal(
    findNextSpatialCandidate(cards[2].rect, cards, 'right', { excludeId: 'pinball', wrapRow: true }).id,
    'wizard',
  );
  assert.equal(
    findNextSpatialCandidate(cards[0].rect, cards, 'left', { excludeId: 'wizard', wrapRow: true }).id,
    'pinball',
  );
});

test('findNextSpatialCandidate navigates 2+1 tablet grid and multi-row config screens', () => {
  // Tablet 2+1 layout
  const tabletCards = [
    { id: 'wizard', rect: makeRect(20, 180, 320, 200) },
    { id: 'nerf', rect: makeRect(360, 180, 320, 200) },
    { id: 'pinball', rect: makeRect(20, 400, 320, 200) },
  ];
  assert.equal(
    findNextSpatialCandidate(tabletCards[1].rect, tabletCards, 'down', { excludeId: 'nerf' }).id,
    'pinball',
  );
  assert.equal(
    findNextSpatialCandidate(tabletCards[2].rect, tabletCards, 'up', { excludeId: 'pinball' }).id,
    'wizard',
  );

  // FOAM BLITZ config menu: back link, 2 rows of 3 pills, centered launch button
  const nerfMenu = [
    { id: 'back', rect: makeRect(100, 40, 110, 32) },
    { id: 'm1', rect: makeRect(100, 140, 200, 56) },
    { id: 'm2', rect: makeRect(310, 140, 200, 56) },
    { id: 'm3', rect: makeRect(520, 140, 200, 56) },
    { id: 'map1', rect: makeRect(100, 230, 200, 56) },
    { id: 'map2', rect: makeRect(310, 230, 200, 56) },
    { id: 'map3', rect: makeRect(520, 230, 200, 56) },
    { id: 'launch', rect: makeRect(290, 330, 240, 52) },
  ];

  // Down from col 3 mode goes to col 3 map
  assert.equal(
    findNextSpatialCandidate(nerfMenu[3].rect, nerfMenu, 'down', { excludeId: 'm3' }).id,
    'map3',
  );
  // Down from col 3 map reaches centered launch button
  assert.equal(
    findNextSpatialCandidate(nerfMenu[6].rect, nerfMenu, 'down', { excludeId: 'map3' }).id,
    'launch',
  );
  // Up from centered launch hits middle map pill
  assert.equal(
    findNextSpatialCandidate(nerfMenu[7].rect, nerfMenu, 'up', { excludeId: 'launch' }).id,
    'map2',
  );
  // Up from top row reaches back link
  assert.equal(
    findNextSpatialCandidate(nerfMenu[1].rect, nerfMenu, 'up', { excludeId: 'm1' }).id,
    'back',
  );
  // Column wrap from launch back to top (back link)
  assert.equal(
    findNextSpatialCandidate(nerfMenu[7].rect, nerfMenu, 'down', { excludeId: 'launch', wrapColumn: true }).id,
    'back',
  );
});

test('findNextSpatialCandidate navigates 2x2 battle grid when one button is disabled/absent', () => {
  // Top-left (attack), bottom-left (defend), bottom-right (heal); top-right (combo) disabled
  const moves = [
    { id: 'feature', rect: makeRect(40, 400, 300, 64) },
    { id: 'defend', rect: makeRect(40, 480, 300, 64) },
    { id: 'heal', rect: makeRect(360, 480, 300, 64) },
  ];

  assert.equal(
    findNextSpatialCandidate(moves[0].rect, moves, 'down', { excludeId: 'feature' }).id,
    'defend',
  );
  assert.equal(
    findNextSpatialCandidate(moves[1].rect, moves, 'right', { excludeId: 'defend' }).id,
    'heal',
  );
  assert.equal(
    findNextSpatialCandidate(moves[2].rect, moves, 'up', { excludeId: 'heal' }).id,
    'feature',
  );
});

function createMockElement(id, rect, { disabled = false, hidden = false } = {}) {
  const classes = new Set();
  const el = {
    id,
    isConnected: true,
    disabled,
    hidden,
    clicked: 0,
    scrolled: 0,
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      toggle: (c, force) => (force ? classes.add(c) : classes.delete(c)),
      contains: (c) => classes.has(c),
    },
    getAttribute: () => null,
    getBoundingClientRect: () => rect,
    scrollIntoView: () => {
      el.scrolled += 1;
    },
    click: () => {
      el.clicked += 1;
    },
  };
  return el;
}

test('createGamepadMenuNav moves focus, skips disabled items, clicks on confirm, and guards transitions', () => {
  const origWindow = globalThis.window;
  const origDocument = globalThis.document;
  const origNavigator = globalThis.navigator;

  const listeners = new Map();
  let currentPads = [];

  globalThis.window = {
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => {
      if (listeners.has(type)) listeners.get(type).delete(fn);
    },
  };
  const bodyClasses = new Set();
  const docListeners = new Map();
  globalThis.document = {
    addEventListener: (type, fn) => {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => {
      if (docListeners.has(type)) docListeners.get(type).delete(fn);
    },
    body: {
      classList: {
        add: (c) => bodyClasses.add(c),
        remove: (c) => bodyClasses.delete(c),
        toggle: (c, force) => (force ? bodyClasses.add(c) : bodyClasses.delete(c)),
      },
    },
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { getGamepads: () => currentPads },
  });

  try {
    const btnA = createMockElement('a', makeRect(20, 100, 140, 48));
    const btnDisabled = createMockElement('disabled', makeRect(180, 100, 140, 48), { disabled: true });
    const btnB = createMockElement('b', makeRect(340, 100, 140, 48));
    const btnC = createMockElement('c', makeRect(20, 180, 300, 48));

    let menuOpen = true;
    let backCount = 0;
    let startCount = 0;
    let connStatus = null;

    const nav = createGamepadMenuNav({
      autoPoll: false,
      isActive: () => menuOpen,
      getItems: () => [btnA, btnDisabled, btnB, btnC],
      getInitialItem: () => btnA,
      onBack: () => {
        backCount += 1;
      },
      onStart: () => {
        startCount += 1;
      },
      onConnectionChange: (info) => {
        connStatus = info;
      },
    });

    // No gamepad yet
    nav.step(100);
    assert.equal(nav.isConnected(), false);
    assert.equal(btnA.classList.contains('gp-focus'), false);

    // No polling at all until the browser reports a controller
    let reads = 0;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { getGamepads: () => { reads += 1; return currentPads; } },
    });
    nav.step(120);
    nav.step(140);
    assert.equal(reads, 0, 'should not read gamepads before one connects');
    assert.equal(nav.hasGamepad(), false);

    // Connect pad while Confirm is already held -> highlights immediately, must NOT click on frame 1!
    currentPads = [makePad({ pressedButtons: [0] })];
    for (const fn of listeners.get('gamepadconnected') || []) fn({ gamepad: currentPads[0] });
    assert.equal(nav.hasGamepad(), true);
    assert.equal(nav.isConnected(), true);
    assert.equal(btnA.classList.contains('gp-focus'), true);
    assert.equal(btnA.clicked, 0);
    nav.step(200);
    assert.equal(nav.isConnected(), true);
    assert.equal(connStatus.isDualSense, true);
    assert.equal(btnA.classList.contains('gp-focus'), true);
    assert.equal(btnA.clicked, 0);

    // Release buttons
    currentPads = [makePad()];
    nav.step(250);

    // Press Right -> skips disabled item and lands on btnB
    currentPads = [makePad({ pressedButtons: [15] })];
    nav.step(300);
    assert.equal(btnA.classList.contains('gp-focus'), false);
    assert.equal(btnB.classList.contains('gp-focus'), true);

    // Release, then press Down -> moves to btnC
    currentPads = [makePad()];
    nav.step(350);
    currentPads = [makePad({ pressedButtons: [13] })];
    nav.step(400);
    assert.equal(btnC.classList.contains('gp-focus'), true);

    // Release, then press Confirm -> clicks btnC
    currentPads = [makePad()];
    nav.step(450);
    currentPads = [makePad({ pressedButtons: [0] })];
    nav.step(500);
    assert.equal(btnC.clicked, 1);

    // Release, then press Circle -> fires onBack; Options -> fires onStart
    currentPads = [makePad()];
    nav.step(550);
    currentPads = [makePad({ pressedButtons: [1] })];
    nav.step(600);
    assert.equal(backCount, 1);

    currentPads = [makePad()];
    nav.step(650);
    currentPads = [makePad({ pressedButtons: [9] })];
    nav.step(700);
    assert.equal(startCount, 1);

    // Pointer click hides visual focus, and waking with Confirm shows focus without blind-clicking
    for (const fn of listeners.get('pointerdown') || []) {
      fn({ pointerType: 'mouse' });
    }
    assert.equal(btnC.classList.contains('gp-focus'), false);
    currentPads = [makePad()];
    nav.step(750);
    currentPads = [makePad({ pressedButtons: [0] })];
    nav.step(800);
    assert.equal(btnC.classList.contains('gp-focus'), true);
    assert.equal(btnC.clicked, 1, 'Waking focus with Confirm should highlight first, not blind-click');

    // Menu closes -> clears focus
    menuOpen = false;
    nav.step(850);
    assert.equal(btnC.classList.contains('gp-focus'), false);

    // Unplugging the last controller stops polling again
    menuOpen = true;
    const gone = currentPads[0];
    currentPads = [];
    for (const fn of listeners.get('gamepaddisconnected') || []) fn({ gamepad: gone });
    nav.step(900);
    assert.equal(nav.hasGamepad(), false);
    assert.equal(nav.isConnected(), false);
    reads = 0;
    nav.step(950);
    assert.equal(reads, 0);

    // Initial non-persisted pageshow (when not paused) does not trigger extra getGamepads reads
    reads = 0;
    for (const fn of listeners.get('pageshow') || []) fn({ persisted: false });
    assert.equal(reads, 0, 'non-persisted initial pageshow does not poll getGamepads');

    // pagehide pauses gamepad polling during navigation; pageshow resumes cleanly
    currentPads = [makePad({ pressedButtons: [13] })];
    for (const fn of listeners.get('gamepadconnected') || []) fn({ gamepad: currentPads[0] });
    for (const fn of listeners.get('pagehide') || []) fn({});
    reads = 0;
    nav.step(960);
    assert.equal(reads, 0, 'pagehide stops navigator.getGamepads polling during teardown');
    for (const fn of listeners.get('pageshow') || []) fn({ persisted: true });
    nav.step(980);
    assert.ok(reads > 0, 'pageshow resumes polling if restored from bfcache with a pad');

    // beforeunload also pauses gamepad polling cleanly
    for (const fn of listeners.get('beforeunload') || []) fn({});
    reads = 0;
    nav.step(1000);
    assert.equal(reads, 0, 'beforeunload stops navigator.getGamepads polling before navigation');

    // Clicking an in-page #hash link does not pause; clicking a real navigation link pauses immediately
    for (const fn of listeners.get('pageshow') || []) fn({ persisted: true });
    const makeLink = (href) => ({
      tagName: 'A',
      getAttribute: (k) => (k === 'href' ? href : null),
      hasAttribute: () => false,
      closest: (sel) => (sel === 'a[href]' ? makeLink(href) : null),
    });
    for (const fn of docListeners.get('click') || []) fn({ defaultPrevented: false, target: makeLink('#daily') });
    reads = 0;
    nav.step(1020);
    assert.ok(reads > 0, 'clicking a #hash anchor does not stop gamepad polling');
    for (const fn of docListeners.get('click') || []) fn({ defaultPrevented: false, target: makeLink('pinball/') });
    reads = 0;
    nav.step(1040);
    assert.equal(reads, 0, 'clicking a real navigation link immediately stops gamepad polling');

    nav.destroy();
  } finally {
    globalThis.window = origWindow;
    globalThis.document = origDocument;
    if (origNavigator === undefined) {
      delete globalThis.navigator;
    } else {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: origNavigator,
      });
    }
  }
});

// A page with a stand-in clock: frames and timers run only when the test says so.
function withPage(run) {
  const keep = {};
  for (const k of ['window', 'document', 'setTimeout', 'clearTimeout', 'performance']) keep[k] = globalThis[k];
  const origNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const page = { now: 0, focused: true, pads: [], reads: 0, frames: new Map(), timers: new Map(), on: new Map(), id: 0 };
  const listen = (type, fn) => { if (!page.on.has(type)) page.on.set(type, new Set()); page.on.get(type).add(fn); };
  const unlisten = (type, fn) => page.on.get(type)?.delete(fn);
  page.fire = (type, e = {}) => { for (const fn of [...(page.on.get(type) || [])]) fn(e); };
  page.advance = (ms, frameMs = 16) => {
    for (const end = page.now + ms; page.now < end;) {
      page.now += frameMs;
      const due = [...page.frames.values()];
      page.frames.clear();
      due.forEach((fn) => fn(page.now));
      for (const [id, t] of [...page.timers]) if (t.at <= page.now && page.timers.delete(id)) t.fn();
    }
  };
  globalThis.window = {
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
    addEventListener: listen,
    removeEventListener: unlisten,
    requestAnimationFrame: (fn) => { page.id += 1; page.frames.set(page.id, fn); return page.id; },
    cancelAnimationFrame: (id) => page.frames.delete(id),
  };
  globalThis.document = {
    hasFocus: () => page.focused,
    addEventListener() {},
    removeEventListener() {},
    body: { classList: { add() {}, remove() {}, toggle() {} } },
  };
  globalThis.performance = { now: () => page.now };
  globalThis.setTimeout = (fn, ms = 0) => { page.id += 1; page.timers.set(page.id, { fn, at: page.now + ms }); return page.id; };
  globalThis.clearTimeout = (id) => page.timers.delete(id);
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => { page.reads += 1; return page.pads; } } });
  try {
    run(page);
  } finally {
    Object.assign(globalThis, keep);
    if (origNavigator) Object.defineProperty(globalThis, 'navigator', origNavigator); else delete globalThis.navigator;
  }
}
const readsIn = (page, ms) => { page.reads = 0; page.advance(ms); return page.reads; };

test('sleepWhenAway: a page behind another window leaves the controller alone, and wakes cleanly', () => withPage((page) => {
  page.pads = [makePad()];
  const btn = createMockElement('a', makeRect(20, 100, 140, 48));
  const nav = createGamepadMenuNav({ getItems: () => [btn], sleepWhenAway: true });
  assert.ok(readsIn(page, 1000) > 50, 'in front it is read every frame');

  page.fire('blur');
  assert.ok(readsIn(page, 1000) > 50, 'a blur into an iframe of the same page changes nothing');

  page.fire('blur'); // Firefox: the page still counts as focused during the event
  page.focused = false;
  page.advance(300);
  page.pads = [makePad({ pressedButtons: [0] })]; // pressed for the game in front
  assert.equal(readsIn(page, 10000), 0, 'behind another window it is never read');
  assert.equal(page.frames.size, 0, 'and asks for no animation frames');
  assert.equal(btn.clicked, 0);

  page.focused = true;
  page.fire('focus');
  page.advance(200);
  assert.equal(btn.clicked, 0, 'a button still held from the game does not press anything here');
  page.pads = [makePad()];
  page.advance(100);
  page.pads = [makePad({ pressedButtons: [0] })];
  page.advance(100);
  assert.equal(btn.clicked, 1, 'the next press works');

  page.pads = [makePad()];
  page.focused = false;
  page.fire('blur');
  page.advance(3000);
  page.focused = true; // and no focus event
  page.advance(1100);
  assert.ok(readsIn(page, 1000) > 50, 'it notices by itself when the focus event does not come');

  page.focused = false;
  page.fire('blur');
  page.advance(300);
  page.fire('pointerdown', { pointerType: 'touch' });
  assert.ok(readsIn(page, 1000) > 50, 'a touch wakes it too');

  nav.destroy();
  assert.equal(readsIn(page, 3000), 0);
}));

test('sleepWhenAway: read less often after a minute without input, and every frame again on a press', () => withPage((page) => {
  page.pads = [makePad()];
  const btn = createMockElement('a', makeRect(20, 100, 140, 48));
  const nav = createGamepadMenuNav({ getItems: () => [btn], sleepWhenAway: true });
  page.advance(62000);
  const idle = readsIn(page, 1000);
  assert.ok(idle > 5 && idle <= 20, `about 16-20 a second when idle, got ${idle}`);
  page.pads = [makePad({ pressedButtons: [0] })];
  page.advance(100);
  assert.equal(btn.clicked, 1, 'the first press after a pause still counts');
  page.pads = [makePad()];
  assert.ok(readsIn(page, 1000) > 50);
  nav.destroy();
}));

test('without sleepWhenAway, or when the page never had focus, the controller keeps working', () => withPage((page) => {
  page.pads = [makePad()];
  const btn = createMockElement('a', makeRect(20, 100, 140, 48));
  const tv = createGamepadMenuNav({ getItems: () => [btn] });
  page.focused = false;
  page.fire('blur');
  assert.ok(readsIn(page, 1000) > 50, 'a TV view in an unfocused window is still controlled');
  tv.destroy();
  const never = createGamepadMenuNav({ getItems: () => [btn], sleepWhenAway: true });
  assert.ok(readsIn(page, 1000) > 50, 'no blur, no sleep: hasFocus() alone is not trusted');
  never.destroy();
}));
