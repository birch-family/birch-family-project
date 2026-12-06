import test from 'node:test';
import assert from 'node:assert/strict';

import { BALL_RADIUS, SCORES } from '../src/constants.js';
import { MACHINES, getMachineById } from '../src/machines.js';
import { createTableDefinition } from '../src/table.js';
import {
  createBall,
  createGameState,
  loadHighScores,
  rotateStarLights,
  saveHighScore,
  startNewGame,
  stepGame,
  triggerNudge,
} from '../src/physics.js';
import { PinballGamepad } from '../src/gamepad.js';

const NO_INPUT = { left: false, right: false, plunger: false };
const fixedRng = () => 0.5;

test('all 10 pinball machines exist with unique IDs and safe obstacle clearances', () => {
  assert.equal(MACHINES.length, 10);
  const ids = new Set(MACHINES.map((m) => m.id));
  assert.equal(ids.size, 10);

  for (const machine of MACHINES) {
    const table = createTableDefinition(machine.id);
    assert.equal(table.rollovers.length, 4);
    assert.ok(table.bumpers.length >= 2, `${machine.id} should have at least 2 bumpers`);
    assert.ok(table.flippers.length >= 2, `${machine.id} should have at least 2 flippers`);

    // Verify no bumper-to-bumper or bumper-to-post gap traps a 2*BALL_RADIUS ball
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
  }

  assert.equal(getMachineById('unknown-id').id, 'starlight');
});

test('plunger pull & release launches ball out of shooter lane through one-way gate into playfield', () => {
  let state = startNewGame('starlight');
  assert.equal(state.phase, 'playing');
  assert.equal(state.balls.length, 1);
  assert.equal(state.balls[0].inPlayfield, false);

  // Pull plunger for 0.8s
  for (let i = 0; i < 48; i += 1) {
    stepGame(state, { left: false, right: false, plunger: true }, 1 / 60, fixedRng);
  }
  assert.ok(state.plunger.pull > 0.7);

  // Release plunger and simulate 1.2s so ball curves around top dome into main playfield
  let launchedEvent = false;
  for (let i = 0; i < 72; i += 1) {
    stepGame(state, NO_INPUT, 1 / 60, fixedRng);
    if (state.events.some((e) => e.type === 'plungerLaunch')) launchedEvent = true;
  }

  assert.ok(launchedEvent, 'Should emit plungerLaunch event');
  assert.ok(state.balls[0].x < 424, `Ball should exit plunger lane (x=${state.balls[0].x})`);
  assert.equal(state.balls[0].inPlayfield, true);
  assert.ok(state.ballSaverTimer > 0, 'Ball saver should activate on playfield entry');
});

test('one-way gate prevents playfield balls from re-entering plunger lane', () => {
  const state = startNewGame('starlight');
  state.balls = [createBall(400, 150, 500, 0, true)];

  for (let i = 0; i < 20; i += 1) {
    stepGame(state, NO_INPUT, 1 / 60, fixedRng);
  }

  assert.ok(state.balls[0].x < 424, `Ball should bounce off one-way gate, got x=${state.balls[0].x}`);
  assert.ok(state.balls[0].vx < 0, 'Ball velocity should reverse leftward');
});

test('pop bumper awards points and kicks ball away energetically', () => {
  const state = startNewGame('starlight');
  const b0 = state.table.bumpers[0];
  state.balls = [createBall(b0.x, b0.y - b0.r - BALL_RADIUS + 2, 0, 120, true)];

  stepGame(state, NO_INPUT, 1 / 60, fixedRng);

  assert.ok(state.score >= SCORES.BUMPER);
  assert.ok(state.balls[0].vy < -300, `Expected strong upward kick, got vy=${state.balls[0].vy}`);
  assert.ok(state.events.some((e) => e.type === 'bumper'));
});

test('S-T-A-R rollover rotation and completion increases multiplier to 2X', () => {
  assert.deepEqual(rotateStarLights([true, false, false, false], 1), [false, true, false, false]);
  assert.deepEqual(rotateStarLights([true, false, false, false], -1), [false, false, false, true]);

  const state = startNewGame('starlight');
  state.starLit = [true, true, true, false];
  const ro3 = state.table.rollovers[3];
  state.balls = [createBall(ro3.x, ro3.y, 0, 50, true)];

  stepGame(state, NO_INPUT, 1 / 60, fixedRng);

  assert.equal(state.multiplier, 2);
  assert.deepEqual(state.starLit, [false, false, false, false]);
  assert.ok(state.score >= SCORES.STAR_COMPLETE);
});

test('clearing 3 left drop targets lights Multiball, and Star Scoop spawns 2nd ball', () => {
  const state = startNewGame('starlight');
  state.dropTargetsDown = [true, true, false];

  const dt2 = state.table.dropTargets[2];
  const midX = (dt2.x1 + dt2.x2) / 2;
  const midY = (dt2.y1 + dt2.y2) / 2;
  state.balls = [createBall(midX + 18, midY, -350, 0, true)];

  for (let i = 0; i < 4; i += 1) {
    stepGame(state, NO_INPUT, 1 / 60, fixedRng);
  }
  assert.equal(state.multiballReady, true, 'All 3 drop targets should light Multiball');

  // Now drop ball into Center Star Scoop
  const sc = state.table.scoop;
  state.balls = [createBall(sc.x, sc.y, 0, 100, true)];
  stepGame(state, NO_INPUT, 1 / 60, fixedRng);

  assert.equal(state.balls.length, 2, 'Multiball should spawn a 2nd active ball');
  assert.equal(state.multiballReady, false);
  assert.ok(state.events.some((e) => e.type === 'multiball'));
});

test('flippers swing upward on input and launch resting ball upward', () => {
  const state = startNewGame('cybergrid'); // 3-flipper machine
  assert.equal(state.flipperStates.length, 3);

  const lf = state.table.flippers[0];
  state.balls = [createBall(lf.x + 42, lf.y + 8, 0, 40, true)];

  for (let i = 0; i < 6; i += 1) {
    stepGame(state, { left: true, right: false, plunger: false }, 1 / 60, fixedRng);
  }

  assert.ok(state.balls[0].vy < -250, `Left flipper should strike ball upward, vy=${state.balls[0].vy}`);
  assert.ok(state.flipperStates[0].active);
});

test('nudge warns then locks flippers on TILT, and ball saver rescues early drain', () => {
  const state = startNewGame('candy');
  state.balls = [createBall(220, 842, 0, 260, true)];
  state.ballSaverTimer = 8.0;

  stepGame(state, NO_INPUT, 1 / 60, fixedRng);
  assert.equal(state.balls.length, 1, 'Ball saver should rescue ball');
  assert.ok(state.events.some((e) => e.type === 'ballSaved'));

  // Trigger 3 rapid nudges to reach TILT
  triggerNudge(state, 1, -1, fixedRng);
  triggerNudge(state, -1, -1, fixedRng);
  assert.equal(state.nudge.warned, true);
  triggerNudge(state, 1, -1, fixedRng);
  assert.equal(state.nudge.tilted, true);

  stepGame(state, { left: true, right: true, plunger: false }, 1 / 60, fixedRng);
  assert.equal(state.flipperStates[0].active, false, 'Flippers must stay locked when tilted');
});

test('draining all 3 balls transitions to gameover and high scores sort cleanly', () => {
  const state = startNewGame('retro');
  state.score = 12000;

  for (let ball = 1; ball <= 3; ball += 1) {
    state.ballSaverTimer = 0;
    state.balls = [createBall(220, 840, 0, 300, true)];
    stepGame(state, NO_INPUT, 1 / 60, fixedRng);
    assert.equal(state.phase, 'bonus');

    // Advance 2.2s through bonus tally
    for (let i = 0; i < 135; i += 1) {
      stepGame(state, NO_INPUT, 1 / 60, fixedRng);
    }
  }

  assert.equal(state.phase, 'gameover');

  const store = new Map();
  const mockStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  };
  let scores = loadHighScores(mockStorage);
  scores = saveHighScore(scores, 'jbb!', 99000, mockStorage, '1978 Silverball');
  assert.equal(scores[0].initials, 'JBB');
  assert.equal(scores[0].score, 99000);
  assert.equal(loadHighScores(mockStorage)[0].score, 99000);
});

test('PinballGamepad recognizes PS5 DualSense L2/R2 triggers and buttons', () => {
  const prevNav = globalThis.navigator;
  try {
    const mockButtons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
    mockButtons[6] = { pressed: false, value: 0.85 }; // L2 analog trigger
    mockButtons[7] = { pressed: true, value: 1 }; // R2 trigger
    mockButtons[0] = { pressed: true, value: 1 }; // Cross -> plunger

    const fakePad = {
      index: 0,
      id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)',
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: mockButtons,
    };

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { getGamepads: () => [fakePad] },
    });

    const gp = new PinballGamepad();
    const res = gp.poll();
    assert.equal(res.connected, true);
    assert.equal(res.isDualSense, true);
    assert.equal(res.left, true, 'L2 should trigger left flipper');
    assert.equal(res.right, true, 'R2 should trigger right flipper');
    assert.equal(res.plunger, true, 'Cross should pull plunger');
  } finally {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNav });
  }
});
