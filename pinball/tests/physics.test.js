import test from 'node:test';
import assert from 'node:assert/strict';

import { BALL_RADIUS, SCORES } from '../src/constants.js';
import { MACHINES, getMachineById } from '../src/machines.js';
import { createTableDefinition } from '../src/table.js';
import {
  createBall,
  getMovingTargetSegment,
  loadHighScores,
  rotateStarLights,
  saveHighScore,
  startMinigame,
  startNewGame,
  stepGame,
  triggerNudge,
} from '../src/physics.js';
import { PinballGamepad } from '../src/gamepad.js';

const NO_INPUT = { left: false, right: false, plunger: false };
const fixedRng = () => 0.5;

test('all 3 deep pinball tables exist with unique IDs, ramps, toys, minigames, and safe clearances', () => {
  assert.equal(MACHINES.length, 3);
  const ids = new Set(MACHINES.map((m) => m.id));
  assert.equal(ids.size, 3);

  for (const machine of MACHINES) {
    const table = createTableDefinition(machine.id);
    assert.equal(table.rollovers.length, 4);
    assert.ok(table.bumpers.length >= 2, `${machine.id} should have at least 2 bumpers`);
    assert.ok(table.ramps.length >= 1, `${machine.id} should have at least 1 elevated ramp`);
    assert.ok(table.movingTarget, `${machine.id} should have a moving toy target`);
    assert.ok(machine.minigame && machine.minigame.name, `${machine.id} should define a minigame`);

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

  assert.equal(getMachineById('unknown-id').id, 'pirate');
});

test('plunger pull & release launches ball out of shooter lane through one-way gate into playfield', () => {
  const state = startNewGame('pirate');
  assert.equal(state.phase, 'playing');
  assert.equal(state.balls.length, 1);
  assert.equal(state.balls[0].inPlayfield, false);

  for (let i = 0; i < 48; i += 1) {
    stepGame(state, { left: false, right: false, plunger: true }, 1 / 60, fixedRng);
  }
  assert.ok(state.plunger.pull > 0.7);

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

test('elevated wireform ramp carries ball over playfield and returns it to ground layer', () => {
  const state = startNewGame('cybergrid');
  const ramp = state.table.ramps[0];
  state.balls = [createBall(ramp.entry.x, ramp.entry.y + 4, 0, -480, true)];

  stepGame(state, NO_INPUT, 1 / 60, fixedRng);
  assert.equal(state.balls[0].layer, 'ramp', 'Ball should enter elevated ramp layer');
  assert.equal(state.stats.ramps, 1);
  assert.ok(state.stats.pointsBySource.ramps >= SCORES.RAMP_BASE);

  // Advance until ramp completes and drops back to ground
  for (let i = 0; i < 160; i += 1) {
    stepGame(state, NO_INPUT, 1 / 60, fixedRng);
    if (state.balls[0].layer === 'ground') break;
  }
  assert.equal(state.balls[0].layer, 'ground', 'Ball should exit ramp back onto ground layer');
});

test('moving toy target collides, scores, and tracks toyHits', () => {
  const state = startNewGame('pirate');
  const seg = getMovingTargetSegment(state.table.movingTarget, state.elapsed);
  state.balls = [createBall(seg.cx, seg.cy + 16, 0, -320, true)];

  for (let i = 0; i < 4; i += 1) {
    stepGame(state, NO_INPUT, 1 / 60, fixedRng);
  }
  assert.ok(state.stats.toyHits >= 1, 'Should register moving Ghost Galleon hit');
  assert.ok(state.score >= SCORES.MOVING_TARGET);
});

test('minigame activation raises center save post and completing goal awards jackpot', () => {
  const state = startNewGame('cybergrid');
  assert.equal(startMinigame(state, fixedRng), true);
  assert.equal(state.mode.active, true);
  assert.ok(state.centerPostTimer > 0, 'Center save post should rise during minigame');

  // Complete all 4 Virus Purge nodes: rollover, ramp 0, ramp 1, bumper
  const ro = state.table.rollovers[0];
  state.balls = [createBall(ro.x, ro.y, 0, 50, true)];
  stepGame(state, NO_INPUT, 1 / 60, fixedRng);

  const r0 = state.table.ramps[0];
  state.balls = [createBall(r0.entry.x, r0.entry.y, 0, -450, true)];
  stepGame(state, NO_INPUT, 1 / 60, fixedRng);

  const r1 = state.table.ramps[1];
  state.balls = [createBall(r1.entry.x, r1.entry.y, 0, -450, true)];
  stepGame(state, NO_INPUT, 1 / 60, fixedRng);

  const b0 = state.table.bumpers[0];
  state.balls = [createBall(b0.x, b0.y - b0.r - BALL_RADIUS + 2, 0, 120, true)];
  stepGame(state, NO_INPUT, 1 / 60, fixedRng);

  assert.equal(state.mode.active, false, 'Minigame should finish once all 4 nodes are purged');
  assert.equal(state.stats.modesWon, 1);
  assert.ok(state.stats.pointsBySource.modes >= state.mode.reward);
});

test('one-way gate prevents playfield balls from re-entering plunger lane', () => {
  const state = startNewGame('evergreen');
  state.balls = [createBall(400, 150, 500, 0, true)];

  for (let i = 0; i < 20; i += 1) {
    stepGame(state, NO_INPUT, 1 / 60, fixedRng);
  }

  assert.ok(state.balls[0].x < 424, `Ball should bounce off one-way gate, got x=${state.balls[0].x}`);
  assert.ok(state.balls[0].vx < 0);
});

test('rollover lane rotation and completion increases multiplier to 2X', () => {
  assert.deepEqual(rotateStarLights([true, false, false, false], 1), [false, true, false, false]);
  assert.deepEqual(rotateStarLights([true, false, false, false], -1), [false, false, false, true]);

  const state = startNewGame('evergreen');
  state.starLit = [true, true, true, false];
  const ro3 = state.table.rollovers[3];
  state.balls = [createBall(ro3.x, ro3.y, 0, 50, true)];

  stepGame(state, NO_INPUT, 1 / 60, fixedRng);

  assert.equal(state.multiplier, 2);
  assert.deepEqual(state.starLit, [false, false, false, false]);
  assert.ok(state.score >= SCORES.STAR_COMPLETE);
});

test('clearing 3 left drop targets lights Multiball, and Scoop spawns 2nd ball', () => {
  const state = startNewGame('evergreen');
  state.dropTargetsDown = [true, true, false];

  const dt2 = state.table.dropTargets[2];
  const midX = (dt2.x1 + dt2.x2) / 2;
  const midY = (dt2.y1 + dt2.y2) / 2;
  state.balls = [createBall(midX + 18, midY, -350, 0, true)];

  for (let i = 0; i < 4; i += 1) {
    stepGame(state, NO_INPUT, 1 / 60, fixedRng);
  }
  assert.equal(state.multiballReady, true);

  const sc = state.table.scoop;
  state.balls = [createBall(sc.x, sc.y, 0, 100, true)];
  stepGame(state, NO_INPUT, 1 / 60, fixedRng);

  assert.equal(state.balls.length, 2);
  assert.equal(state.multiballReady, false);
  assert.ok(state.events.some((e) => e.type === 'multiball'));
});

test('flippers swing upward on input and launch resting ball upward', () => {
  const state = startNewGame('cybergrid');
  assert.equal(state.flipperStates.length, 3);

  const lf = state.table.flippers[0];
  state.balls = [createBall(lf.x + 42, lf.y + 8, 0, 40, true)];

  for (let i = 0; i < 6; i += 1) {
    stepGame(state, { left: true, right: false, plunger: false }, 1 / 60, fixedRng);
  }

  assert.ok(state.balls[0].vy < -250);
  assert.ok(state.flipperStates[0].active);
});

test('nudge warns then locks flippers on TILT, and ball saver rescues early drain', () => {
  const state = startNewGame('evergreen');
  state.balls = [createBall(220, 842, 0, 260, true)];
  state.ballSaverTimer = 8.0;

  stepGame(state, NO_INPUT, 1 / 60, fixedRng);
  assert.equal(state.balls.length, 1);
  assert.ok(state.events.some((e) => e.type === 'ballSaved'));

  triggerNudge(state, 1, -1, fixedRng);
  triggerNudge(state, -1, -1, fixedRng);
  assert.equal(state.nudge.warned, true);
  triggerNudge(state, 1, -1, fixedRng);
  assert.equal(state.nudge.tilted, true);

  stepGame(state, { left: true, right: true, plunger: false }, 1 / 60, fixedRng);
  assert.equal(state.flipperStates[0].active, false);
});

test('draining all 3 balls transitions to gameover and high scores sort cleanly', () => {
  const state = startNewGame('pirate');
  state.score = 12000;

  for (let ball = 1; ball <= 3; ball += 1) {
    state.ballSaverTimer = 0;
    state.balls = [createBall(220, 840, 0, 300, true)];
    stepGame(state, NO_INPUT, 1 / 60, fixedRng);
    assert.equal(state.phase, 'bonus');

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
  scores = saveHighScore(scores, 'jbb!', 99000, mockStorage, "Pirate's Cove");
  assert.equal(scores[0].initials, 'JBB');
  assert.equal(scores[0].score, 99000);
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
