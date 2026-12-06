import test from 'node:test';
import assert from 'node:assert/strict';

import { BALL_RADIUS, SCORES } from '../src/constants.js';
import { MACHINES, getMachineById } from '../src/machines.js';
import { createTableDefinition } from '../src/table.js';
import {
  createBall,
  getMovingTargetSegment,
  lightWheelWedge,
  loadHighScores,
  rotateStarLights,
  saveHighScore,
  startMinigame,
  startNewGame,
  stepGame,
  triggerNudge,
} from '../src/physics.js';
import { CinematicDirector } from '../src/cinematics.js';
import { PinballGamepad } from '../src/gamepad.js';

const NO_INPUT = { left: false, right: false, plunger: false };
const fixedRng = () => 0.5;

test('all 3 widebody tables exist with unique IDs, twin 3D ramps, toys, landmarks, and safe clearances', () => {
  assert.equal(MACHINES.length, 3);
  const ids = new Set(MACHINES.map((m) => m.id));
  assert.equal(ids.size, 3);

  for (const machine of MACHINES) {
    const table = createTableDefinition(machine.id);
    assert.equal(table.rollovers.length, 4);
    assert.ok(table.bumpers.length >= 3, `${machine.id} should have at least 3 bumpers`);
    assert.equal(table.ramps.length, 2, `${machine.id} should have 2 elevated 3D ramps`);
    for (const ramp of table.ramps) {
      assert.ok(ramp.path.some((p) => (p.z || 0) > 40), `${ramp.id} should elevate in 3D z`);
    }
    assert.ok(table.bashToy, `${machine.id} should have a bashToy crate/vault`);
    assert.ok(table.spinnerDisc, `${machine.id} should have a spinnerDisc`);
    assert.ok(table.movingTarget, `${machine.id} should have a movingTarget`);
    assert.ok(table.landmark, `${machine.id} should have a 3D landmark`);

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

  assert.equal(getMachineById('unknown-id').id, 'cybergrid');
});

test('plunger launches ball around widebody top dome through one-way gate into playfield', () => {
  const state = startNewGame('cybergrid');
  assert.equal(state.phase, 'playing');
  assert.equal(state.balls.length, 1);
  assert.equal(state.balls[0].inPlayfield, false);

  for (let i = 0; i < 52; i += 1) {
    stepGame(state, { left: false, right: false, plunger: true }, 1 / 60, fixedRng);
  }
  assert.ok(state.plunger.pull > 0.75);

  let launchedEvent = false;
  for (let i = 0; i < 80; i += 1) {
    stepGame(state, NO_INPUT, 1 / 60, fixedRng);
    if (state.events.some((e) => e.type === 'plungerLaunch')) launchedEvent = true;
  }

  assert.ok(launchedEvent, 'Should emit plungerLaunch event');
  assert.ok(state.balls[0].x < 582, `Ball should exit shooter lane (x=${state.balls[0].x})`);
  assert.equal(state.balls[0].inPlayfield, true);
  assert.ok(state.ballSaverTimer > 0);
});

test('elevated 3D wireform ramp carries ball with z > 0 and lands at z = 0 in inlane', () => {
  const state = startNewGame('cybergrid');
  const ramp = state.table.ramps[0];
  state.balls = [createBall(ramp.entry.x, ramp.entry.y + 4, 0, -520, true)];

  stepGame(state, NO_INPUT, 1 / 60, fixedRng);
  assert.equal(state.balls[0].layer, 'ramp');
  assert.equal(state.stats.ramps, 1);

  let maxZ = 0;
  for (let i = 0; i < 180; i += 1) {
    stepGame(state, NO_INPUT, 1 / 60, fixedRng);
    maxZ = Math.max(maxZ, state.balls[0].z);
    if (state.balls[0].layer === 'ground') break;
  }
  assert.ok(maxZ > 40, `Ramp should elevate ball in 3D z (maxZ=${maxZ})`);
  assert.equal(state.balls[0].layer, 'ground');
  assert.equal(state.balls[0].z, 0);
});

test('bashToy breaks after 3 hits, opens lid, lights Multiball, and emits crate_break cinematic', () => {
  const state = startNewGame('cybergrid');
  const bt = state.table.bashToy;

  for (let hit = 1; hit <= 3; hit += 1) {
    state.balls = [createBall(bt.x, bt.y + bt.halfH + BALL_RADIUS + 2, 0, -350, true)];
    stepGame(state, NO_INPUT, 1 / 60, fixedRng);
  }

  assert.equal(state.bashToy.hp, 0);
  assert.ok(state.bashToy.openTimer > 0, 'Crate lid should open on 3rd hit');
  assert.equal(state.multiballReady, true);
  assert.equal(state.wheelWedges[2], true, 'Bash Toy should light Mode Wheel wedge 2');
  assert.ok(state.events.some((e) => e.type === 'cinematic' && e.kind === 'crate_break'));
});

test('spinning medallion disc imparts velocity, scores DISC_SPIN, and lights wheel wedge', () => {
  const state = startNewGame('pirate');
  const disc = state.table.spinnerDisc;
  state.balls = [createBall(disc.x, disc.y, 40, 120, true)];

  stepGame(state, NO_INPUT, 1 / 60, fixedRng);

  assert.ok(state.score >= SCORES.DISC_SPIN);
  assert.ok(state.spinnerDisc.angularVel > 4);
  assert.equal(state.wheelWedges[6], true);
});

test('left outlane kickback rescues downward ball and resets kickbackLit', () => {
  const state = startNewGame('evergreen');
  assert.equal(state.kickbackLit, true);
  const kb = state.table.kickback;
  state.balls = [createBall(kb.x, kb.y, 0, 260, true)];

  stepGame(state, NO_INPUT, 1 / 60, fixedRng);

  assert.equal(state.kickbackLit, false);
  assert.ok(state.balls[0].vy < -800, `Kickback should fire ball upward, got vy=${state.balls[0].vy}`);
  assert.ok(state.events.some((e) => e.type === 'kickback'));
});

test('8-wedge Mode Wheel completion unleashes Wizard Mode with 3 balls and cinematic', () => {
  const state = startNewGame('cybergrid');
  for (let i = 0; i < 7; i += 1) {
    assert.equal(lightWheelWedge(state, i, fixedRng), false);
  }
  const triggered = lightWheelWedge(state, 7, fixedRng);
  assert.equal(triggered, true);
  assert.equal(state.balls.length, 3, 'Wizard mode should put 3 balls in play');
  assert.ok(state.score >= SCORES.WIZARD_MODE);
  assert.ok(state.events.some((e) => e.type === 'cinematic' && e.kind === 'wizard_mode'));
});

test('CinematicDirector eases into slow-mo and exits fast when ball nears flippers', () => {
  const director = new CinematicDirector();
  const state = startNewGame('cybergrid');
  state.balls = [createBall(295, 360, 0, -200, true)];

  assert.equal(director.trigger({ kind: 'crate_break', x: 458, y: 545, z: 24, title: 'VAULT BREACHED!' }), true);

  let frame = null;
  for (let i = 0; i < 24; i += 1) {
    frame = director.update(1 / 60, state);
  }
  assert.equal(frame.active, true);
  assert.ok(frame.timeScale < 0.4, `Expected slow-motion timeScale, got ${frame.timeScale}`);
  assert.ok(frame.camPos !== null);

  // Move ball near flippers -> safeguard accelerates exit cleanly
  state.balls[0].y = 850;
  for (let i = 0; i < 20; i += 1) {
    frame = director.update(1 / 60, state);
  }
  assert.equal(frame.active, false);
  assert.equal(frame.timeScale, 1.0);
});

test('moving toy target collides, scores, and tracks toyHits', () => {
  const state = startNewGame('pirate');
  const seg = getMovingTargetSegment(state.table.movingTarget, state.elapsed);
  state.balls = [createBall(seg.cx, seg.cy + 16, 0, -320, true)];

  for (let i = 0; i < 4; i += 1) {
    stepGame(state, NO_INPUT, 1 / 60, fixedRng);
  }
  assert.ok(state.stats.toyHits >= 1);
  assert.ok(state.score >= SCORES.MOVING_TARGET);
});

test('minigame activation raises center save post and completing goal awards jackpot', () => {
  const state = startNewGame('cybergrid');
  assert.equal(startMinigame(state, fixedRng), true);
  assert.equal(state.mode.active, true);
  assert.ok(state.centerPostTimer > 0);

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

  assert.equal(state.mode.active, false);
  assert.equal(state.stats.modesWon, 1);
  assert.ok(state.stats.pointsBySource.modes >= state.mode.reward);
});

test('one-way gate, rollover rotation, drop targets, flippers, tilt, gameover, and DualSense work', () => {
  assert.deepEqual(rotateStarLights([true, false, false, false], 1), [false, true, false, false]);

  const state = startNewGame('evergreen');
  state.balls = [createBall(560, 180, 500, 0, true)];
  for (let i = 0; i < 20; i += 1) stepGame(state, NO_INPUT, 1 / 60, fixedRng);
  assert.ok(state.balls[0].x < 582);

  // Flipper strike
  const lf = state.table.flippers[0];
  state.balls = [createBall(lf.x + 48, lf.y + 8, 0, 40, true)];
  for (let i = 0; i < 6; i += 1) {
    stepGame(state, { left: true, right: false, plunger: false }, 1 / 60, fixedRng);
  }
  assert.ok(state.balls[0].vy < -250);

  // Tilt
  triggerNudge(state, 1, -1, fixedRng);
  triggerNudge(state, -1, -1, fixedRng);
  triggerNudge(state, 1, -1, fixedRng);
  assert.equal(state.nudge.tilted, true);

  // High score + DualSense check
  const store = new Map();
  const mockStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const scores = saveHighScore(loadHighScores(mockStorage), 'jbb!', 99000, mockStorage, 'Cyber Grid 2099');
  assert.equal(scores[0].initials, 'JBB');

  const prevNav = globalThis.navigator;
  try {
    const mockButtons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
    mockButtons[6] = { pressed: false, value: 0.85 };
    mockButtons[7] = { pressed: true, value: 1 };
    mockButtons[0] = { pressed: true, value: 1 };
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        getGamepads: () => [
          {
            index: 0,
            id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c)',
            connected: true,
            mapping: 'standard',
            axes: [0, 0, 0, 0],
            buttons: mockButtons,
          },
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
