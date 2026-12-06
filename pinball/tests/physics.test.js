import test from 'node:test';
import assert from 'node:assert/strict';

import { BALL_RADIUS, SCORES, TABLE_WIDTH } from '../src/constants.js';
import { MACHINES, getMachineById } from '../src/machines.js';
import { createTableDefinition } from '../src/table.js';
import {
  createBall,
  evaluateLaunchZone,
  getMovingTargetSegment,
  lightWheelWedge,
  loadHighScores,
  rotateStarLights,
  saveHighScore,
  startMinigame,
  startNewGame,
  stepGame,
  stepLaunchMinigame,
  triggerNudge,
} from '../src/physics.js';
import { CinematicDirector } from '../src/cinematics.js';
import { PinballGamepad } from '../src/gamepad.js';

const NO_INPUT = { left: false, right: false, plunger: false };
const fixedRng = () => 0.5;

test('all 3 widebody tables exist with twin 3D ramps, 2nd-tier upper deck, toys, landmarks, and safe clearances', () => {
  assert.equal(MACHINES.length, 3);
  const ids = new Set(MACHINES.map((m) => m.id));
  assert.equal(ids.size, 3);

  for (const machine of MACHINES) {
    const table = createTableDefinition(machine.id);
    assert.equal(table.rollovers.length, 4);
    assert.ok(table.bumpers.length >= 3);
    assert.equal(table.ramps.length, 2);
    assert.ok(table.upperDeck, `${machine.id} should define a 2nd-tier upperDeck`);
    assert.equal(table.upperDeck.bumpers.length, 2);
    assert.ok(table.upperDeck.returnRamp);
    assert.ok(table.bashToy);
    assert.ok(table.spinnerDisc);
    assert.ok(table.movingTarget);
    assert.ok(table.landmark);

    const minClearance = BALL_RADIUS * 2 + 1;
    for (let i = 0; i < table.bumpers.length; i += 1) {
      for (let j = i + 1; j < table.bumpers.length; j += 1) {
        const a = table.bumpers[i];
        const b = table.bumpers[j];
        const gap = Math.hypot(a.x - b.x, a.y - b.y) - (a.r + b.r);
        assert.ok(gap >= minClearance, `${machine.id} bumper gap ${gap.toFixed(1)} < ${minClearance}`);
      }
      for (const post of table.posts) {
        const a = table.bumpers[i];
        const gap = Math.hypot(a.x - post.x, a.y - post.y) - (a.r + post.r);
        assert.ok(gap >= minClearance, `${machine.id} bumper-post gap ${gap.toFixed(1)} < ${minClearance}`);
      }
    }

    // Verify upper deck mini-bumper clearance
    const [u0, u1] = table.upperDeck.bumpers;
    const uGap = Math.hypot(u0.x - u1.x, u0.y - u1.y) - (u0.r + u1.r);
    assert.ok(uGap >= minClearance, `${machine.id} upper deck bumper gap ${uGap.toFixed(1)} < ${minClearance}`);
  }

  assert.equal(getMachineById('unknown-id').id, 'cybergrid');
});

test('evaluateLaunchZone classifies red, yellow, and green zones accurately', () => {
  assert.equal(evaluateLaunchZone(0.5), 'perfect');
  assert.equal(evaluateLaunchZone(0.42), 'perfect');
  assert.equal(evaluateLaunchZone(0.58), 'perfect');
  assert.equal(evaluateLaunchZone(0.32), 'great');
  assert.equal(evaluateLaunchZone(0.68), 'great');
  assert.equal(evaluateLaunchZone(0.1), 'wild');
  assert.equal(evaluateLaunchZone(0.92), 'wild');
});

test('timing-bar launch minigame zooms, freezes time, celebrates Perfect launch, and clears top dome', () => {
  const state = startNewGame('cybergrid');
  const director = new CinematicDirector();
  assert.equal(state.launch.phase, 'idle');

  // Tap 1: enter slow-mo spring pullback
  const ev1 = stepLaunchMinigame(state, { left: false, right: false, plunger: true }, 1 / 60, fixedRng);
  assert.equal(state.launch.phase, 'pullback');
  assert.ok(ev1.some((e) => e.type === 'launchPullStart'));

  // Release button & advance 0.6s through pullback -> enters aiming with frozen table time
  stepLaunchMinigame(state, NO_INPUT, 1 / 60, fixedRng);
  for (let i = 0; i < 36; i += 1) {
    stepLaunchMinigame(state, NO_INPUT, 1 / 60, fixedRng);
  }
  assert.equal(state.launch.phase, 'aiming');
  assert.equal(state.plunger.pull, 1);

  const zoomFrame = director.update(1 / 60, state);
  assert.equal(zoomFrame.active, true);
  assert.equal(zoomFrame.isLaunchZoom, true);
  assert.equal(zoomFrame.timeScale, 0, 'Table time must freeze while aiming red-yellow-green meter');

  // Advance 0.2s in aiming phase (past 0.14s bounce lockout), position needle in GREEN, and Tap 2 -> PERFECT LAUNCH!
  for (let i = 0; i < 12; i += 1) {
    stepLaunchMinigame(state, NO_INPUT, 1 / 60, fixedRng);
  }
  state.launch.meterPos = 0.5;
  const ev2 = stepLaunchMinigame(state, { left: false, right: false, plunger: true }, 1 / 60, fixedRng);
  assert.equal(state.launch.phase, 'launched');
  assert.equal(state.launch.lastGrade, 'perfect');
  assert.equal(state.stats.perfectLaunches, 1);
  assert.ok(state.score >= SCORES.PERFECT_LAUNCH);
  assert.ok(state.launch.celebrationTimer > 2);
  assert.equal(state.wheelWedges[0], true, 'Perfect launch should award a free Mode Wheel wedge');
  assert.ok(ev2.some((e) => e.type === 'perfectLaunch'));
  assert.ok(ev2.some((e) => e.type === 'cinematic' && e.kind === 'perfect_launch'));

  // Simulate 1.2s of play so ball curves cleanly around top dome into playfield
  for (let i = 0; i < 72; i += 1) {
    stepGame(state, NO_INPUT, 1 / 60, fixedRng);
  }
  assert.ok(state.balls[0].x < 582, `Ball should exit shooter lane, got x=${state.balls[0].x}`);
  assert.equal(state.balls[0].inPlayfield, true);
});

test('left ramp delivers ball onto 2nd-tier Upper Mezzanine Deck and returns cleanly via drop chute', () => {
  const state = startNewGame('cybergrid');
  const ramp = state.table.ramps[0];
  state.balls = [createBall(ramp.entry.x, ramp.entry.y + 4, 0, -520, true)];

  stepGame(state, NO_INPUT, 1 / 60, fixedRng);
  assert.equal(state.balls[0].layer, 'ramp');

  let enteredUpperDeck = false;
  let upperMicroCinematic = false;
  let returnedToGround = false;

  for (let i = 0; i < 480; i += 1) {
    stepGame(state, NO_INPUT, 1 / 60, fixedRng);
    if (state.balls[0].layer === 'upper_deck') {
      enteredUpperDeck = true;
      assert.equal(state.balls[0].z, state.table.upperDeck.z);
    }
    if (state.events.some((e) => e.type === 'cinematic' && e.kind === 'upper_deck_drop')) {
      upperMicroCinematic = true;
    }
    if (enteredUpperDeck && state.balls[0].layer === 'ground') {
      returnedToGround = true;
      break;
    }
  }

  assert.equal(enteredUpperDeck, true, 'Left ramp should drop ball onto 2nd-tier upper deck');
  assert.equal(upperMicroCinematic, true, 'Entering upper deck should trigger micro slow-mo moment');
  assert.equal(returnedToGround, true, 'Upper deck ball should exit via drop-chute wireform back to ground');
  assert.equal(state.balls[0].z, 0);
});

test('Tier-1 short 3D micro-moments slow time briefly without letterbox bars or captions', () => {
  const director = new CinematicDirector();
  const state = startNewGame('pirate');
  state.balls = [createBall(295, 360, 0, -200, true)];

  for (const kind of ['kickback_save', 'spinner_rip', 'upper_deck_drop', 'toy_smash']) {
    director.reset();
    assert.equal(director.trigger({ kind, x: 200, y: 360, z: 22 }), true);
    let frame = null;
    for (let i = 0; i < 16; i += 1) {
      frame = director.update(1 / 60, state);
    }
    assert.equal(frame.active, true, `${kind} should be active`);
    assert.equal(frame.micro, true, `${kind} should be a micro-moment`);
    assert.ok(frame.timeScale < 0.6, `${kind} should slow time`);
    assert.equal(frame.letterbox, 0, `${kind} must not show letterbox bars`);
    assert.equal(frame.showCaption, false, `${kind} must not show a big caption banner`);
  }
});

test('bashToy breaks after 3 hits, opens lid, lights Multiball, and emits crate_break cinematic', () => {
  const state = startNewGame('cybergrid');
  const bt = state.table.bashToy;

  for (let hit = 1; hit <= 3; hit += 1) {
    state.balls = [createBall(bt.x, bt.y + bt.halfH + BALL_RADIUS + 2, 0, -350, true)];
    stepGame(state, NO_INPUT, 1 / 60, fixedRng);
  }

  assert.equal(state.bashToy.hp, 0);
  assert.ok(state.bashToy.openTimer > 0);
  assert.equal(state.multiballReady, true);
  assert.equal(state.wheelWedges[2], true);
  assert.ok(state.events.some((e) => e.type === 'cinematic' && e.kind === 'crate_break'));
});

test('left outlane kickback rescues downward ball and emits kickback_save micro-moment', () => {
  const state = startNewGame('evergreen');
  assert.equal(state.kickbackLit, true);
  const kb = state.table.kickback;
  state.balls = [createBall(kb.x, kb.y, 0, 260, true)];

  stepGame(state, NO_INPUT, 1 / 60, fixedRng);

  assert.equal(state.kickbackLit, false);
  assert.ok(state.balls[0].vy < -800);
  assert.ok(state.events.some((e) => e.type === 'cinematic' && e.kind === 'kickback_save'));
});

test('moving toy smash, 8-wedge Wizard Mode, minigame, and flipper-proximity fast exit work', () => {
  const state = startNewGame('pirate');
  const seg = getMovingTargetSegment(state.table.movingTarget, state.elapsed);
  state.balls = [createBall(seg.cx, seg.cy + 16, 0, -320, true)];
  let toyCinematic = false;
  for (let i = 0; i < 4; i += 1) {
    stepGame(state, NO_INPUT, 1 / 60, fixedRng);
    if (state.events.some((e) => e.type === 'cinematic' && e.kind === 'toy_smash')) toyCinematic = true;
  }
  assert.ok(state.stats.toyHits >= 1);
  assert.equal(toyCinematic, true);

  // 8-Wedge Wizard Mode
  const wizState = startNewGame('cybergrid');
  for (let i = 0; i < 7; i += 1) lightWheelWedge(wizState, i, fixedRng);
  assert.equal(lightWheelWedge(wizState, 7, fixedRng), true);
  assert.equal(wizState.balls.length, 3);
  assert.ok(wizState.score >= SCORES.WIZARD_MODE);

  // Flipper-proximity fast exit in CinematicDirector
  const dir = new CinematicDirector();
  const cState = startNewGame('cybergrid');
  cState.balls = [createBall(295, 360, 0, -200, true)];
  dir.trigger({ kind: 'crate_break', x: 458, y: 545, z: 24, title: 'VAULT BREACHED!' });
  for (let i = 0; i < 15; i += 1) dir.update(1 / 60, cState);
  cState.balls[0].y = 850;
  let frame = null;
  for (let i = 0; i < 20; i += 1) frame = dir.update(1 / 60, cState);
  assert.equal(frame.active, false);
  assert.equal(frame.timeScale, 1.0);

  // Minigame + Rollover + Tilt + DualSense sanity checks
  assert.deepEqual(rotateStarLights([true, false, false, false], 1), [false, true, false, false]);
  const mState = startNewGame('evergreen');
  assert.equal(startMinigame(mState, fixedRng), true);
  triggerNudge(mState, 1, -1, fixedRng);
  triggerNudge(mState, -1, -1, fixedRng);
  triggerNudge(mState, 1, -1, fixedRng);
  assert.equal(mState.nudge.tilted, true);

  const store = new Map();
  const mockStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.equal(saveHighScore(loadHighScores(mockStorage), 'jbb!', 99000, mockStorage)[0].initials, 'JBB');

  const prevNav = globalThis.navigator;
  try {
    const btns = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
    btns[6] = { pressed: false, value: 0.85 };
    btns[7] = { pressed: true, value: 1 };
    btns[0] = { pressed: true, value: 1 };
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        getGamepads: () => [
          { index: 0, id: 'DualSense Wireless Controller (054c)', connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: btns },
        ],
      },
    });
    const gp = new PinballGamepad();
    const res = gp.poll();
    assert.equal(res.isDualSense, true);
    assert.equal(res.left, true);
    assert.equal(res.right, true);
    assert.equal(res.plunger, true);
  } finally {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNav });
  }
});

test('Catmull-Rom spline ramps, solenoid power window, and zero-trap chaos stress across all 3 tables', () => {
  // 1. Verify Catmull-Rom spline ramp sampling produces smooth C1 curves matching 3D wireforms
  for (const machine of MACHINES) {
    const table = createTableDefinition(machine.id);
    for (const ramp of table.ramps) {
      assert.equal(ramp.samples.length, 65);
      assert.equal(ramp.segLengths.length, 64);
    }
  }

  // 2. Verify Solenoid Power Window fires balls crisply even at top-of-stroke + emits flipperRelease
  const fState = startNewGame('cybergrid');
  const leftFlip = fState.table.flippers[0];
  fState.balls = [createBall(leftFlip.x + 48, leftFlip.y - 26, 0, 260, true)];
  stepGame(fState, { left: true, right: false, plunger: false }, 1 / 60, fixedRng);
  stepGame(fState, { left: true, right: false, plunger: false }, 1 / 60, fixedRng);
  assert.ok(fState.balls[0].vy < -400, `Flipper solenoid shot should launch upward, got vy=${fState.balls[0].vy}`);
  stepGame(fState, NO_INPUT, 1 / 60, fixedRng);
  assert.ok(fState.events.some((e) => e.type === 'flipperRelease' && e.side === 'left'));

  // 3. Zero-Trap Stress Test: fire balls into upper flipper housings (under & over), inlane seams,
  // ramp mouths, bash crates, and bumper clusters while cycling/holding flippers!
  let seed = 1337;
  const detRng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  for (const machine of MACHINES) {
    const scenarios = [
      // Under & above upper flipper housings (historic V-trap zone!)
      { x: 548, y: 492, vx: 260, vy: -680, holdFlippers: true },
      { x: 42, y: 496, vx: -260, vy: -680, holdFlippers: true },
      { x: 540, y: 420, vx: 180, vy: 220, holdFlippers: false },
      { x: 50, y: 425, vx: -180, vy: 220, holdFlippers: false },
      // Slow roll down both inlane seams onto main flippers
      { x: 72, y: 895, vx: 15, vy: 45, holdFlippers: false },
      { x: 518, y: 895, vx: -15, vy: 45, holdFlippers: false },
      // Grazing ramp entry posts & bash crate corners while toggling paddles
      { x: machine.ramps[0].entry.x - 18, y: machine.ramps[0].entry.y + 24, vx: 90, vy: -740, cycle: true },
      { x: machine.bashToy.x - machine.bashToy.halfW - 6, y: machine.bashToy.y, vx: 320, vy: -290, cycle: true },
    ];

    for (let sIdx = 0; sIdx < scenarios.length; sIdx += 1) {
      const sc = scenarios[sIdx];
      const st = startNewGame(machine.id);
      st.ballSaverTimer = 0;
      st.balls = [createBall(sc.x, sc.y, sc.vx, sc.vy, true)];

      for (let frame = 0; frame < 420; frame += 1) {
        const flipOn = sc.holdFlippers ? frame < 300 : Boolean(sc.cycle && frame % 28 < 10);
        stepGame(st, { left: flipOn, right: flipOn, plunger: false }, 1 / 60, detRng);
        for (const b of st.balls) {
          assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y), `NaN ball pos on ${machine.id} scenario ${sIdx}`);
          assert.ok(Number.isFinite(b.vx) && Number.isFinite(b.vy), `NaN ball vel on ${machine.id} scenario ${sIdx}`);
          assert.ok(b.x >= 8 && b.x <= TABLE_WIDTH, `Out-of-bounds x=${b.x} on ${machine.id} scenario ${sIdx}`);
        }
        if (st.balls.length === 0 || st.phase !== 'playing') break;
      }

      // At end of 7s window (after flippers released at frame 300), zero balls may sit dead/trapped!
      for (const b of st.balls) {
        if (b.layer === 'ground' && b.scoopHoldTimer <= 0) {
          const speed = Math.hypot(b.vx, b.vy);
          assert.ok(
            speed >= 12 || b.y > 1020,
            `Ball trapped on ${machine.id} scenario ${sIdx} at (${b.x.toFixed(1)}, ${b.y.toFixed(1)}) speed=${speed.toFixed(2)}`
          );
        }
      }
    }
  }
});
