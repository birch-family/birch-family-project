import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAlley, rollBall, stepAlley, releaseSpeed, spinPull, PHYS } from '../src/engine/physics.js';
import { boardToAlley, alleyToBoard, BALL_R, CUPS, HOLES, FENCES, WALL_R, BOARD, LIP } from '../src/engine/alley.js';
import { Game, RULES, HOT_RINGS, chargeAt, ringOf, ticketsFor } from '../src/engine/game.js';

const DEG = Math.PI / 180;
function seeded(seed = 1) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}
function roll(power, deg = 0, spin = 0) {
  const alley = createAlley({ rng: () => 0.7 });
  const b = rollBall(alley, { power, angle: deg * DEG, spin });
  while (b.mode === 'free') stepAlley(alley);
  return { b, end: alley.events.at(-1), events: alley.events };
}

test('board coordinates convert there and back', () => {
  const p = boardToAlley(120, 640, 33);
  const q = alleyToBoard(p.x, p.y, p.z);
  assert.ok(Math.abs(q.u - 120) < 1e-6 && Math.abs(q.v - 640) < 1e-6 && Math.abs(q.h - 33) < 1e-6);
});

test('every hole and every channel between the rings is wide enough for the ball', () => {
  for (const h of HOLES) assert.ok(h.r > BALL_R + 3, `${h.id} hole`);
  assert.ok(FENCES[0].r - CUPS[0].r - WALL_R * 2 > BALL_R * 2, '30 ring to 20 fence');
  assert.ok(FENCES[1].r - FENCES[0].r - WALL_R * 2 > BALL_R * 2, '20 fence to 10 fence');
  assert.ok(BOARD.half - FENCES[1].r - WALL_R > BALL_R * 2, '10 fence to side wall');
});

test('a centred roll scores 10, 20, 30, 40, 50 in order as it gets harder', () => {
  const first = {};
  for (let p = 0.1; p < 0.76; p += 0.01) {
    const { points } = roll(p).end;
    first[points] ??= p;
  }
  const order = [10, 20, 30, 40, 50].map((k) => first[k]);
  assert.ok(order.every((p) => p !== undefined), JSON.stringify(first));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
});

test('the 30, 40 and 50 rings forgive a slightly imperfect roll', () => {
  for (const [power, points] of [[0.33, 30], [0.47, 40], [0.61, 50]]) {
    for (const dp of [-0.02, 0, 0.02]) {
      for (const da of [-0.25, 0, 0.25]) assert.equal(roll(power + dp, da).end.points, points, `${power}+${dp} at ${da}°`);
    }
  }
});

test('the 100s need an angled, hard roll, and overdoing it misses', () => {
  for (const side of [-1, 1]) {
    for (const p of [0.76, 0.78, 0.8]) assert.equal(roll(p, side * 2.9).end.points, 100, `power ${p}`);
    assert.notEqual(roll(1, side * 2.9).end.points, 100);
  }
});

test('left and right play the same: a mirrored roll lands in the mirrored spot', () => {
  for (const [p, a] of [[0.3, 2], [0.55, 4], [0.8, 3.8], [0.95, 8]]) {
    const [l, r] = [roll(p, -a), roll(p, a)].map(({ events }) => events.find((e) => e.type === 'hop'));
    assert.ok(Math.abs(l.x + r.x) < 1e-6 && Math.abs(l.y - r.y) < 1e-6, `power ${p} at ${a}°`);
  }
  assert.equal(roll(0.78, -2.9).end.hole, '100L');
  assert.equal(roll(0.78, 2.9).end.hole, '100R');
});

test('a tap is too soft for the hop and the ball rolls back', () => {
  assert.equal(roll(0.03).b.mode, 'back');
  assert.notEqual(roll(PHYS.TAP + 0.01).b.mode, 'back');
  assert.ok(releaseSpeed(1) > releaseSpeed(0.5));
});

test('no roll gets stuck, escapes the alley or runs forever', () => {
  for (let i = 0; i <= 24; i += 1) {
    for (let k = 0; k <= 9; k += 1) {
      const alley = createAlley({ rng: seeded(i * 31 + k + 1) });
      const b = rollBall(alley, { power: i / 24, angle: k * DEG });
      while (b.mode === 'free') {
        stepAlley(alley);
        assert.ok(Math.abs(b.x) <= BOARD.half && b.z > -80 && b.z < 1600 && Number.isFinite(b.y), `power ${i / 24} at ${k}°`);
      }
      assert.ok(b.age < 12, `power ${i / 24} at ${k}° took ${b.age.toFixed(1)} s`);
    }
  }
});

// ---------------------------------------------------------------- rules
const IDLE = { axis: 0, aim: null, hold: false };
const HOLD = { axis: 0, aim: null, hold: true };
const DT = PHYS.DT;

function newGame(seed = 5) {
  const g = new Game({ rng: seeded(seed) });
  g.start();
  g.step(DT, IDLE);
  return g;
}
/** Score a ball straight away, without rolling it. */
function land(g, hole) {
  g.go('roll');
  g.settle(hole ? Number(ringOf(hole)) : 0, hole, { x: 0, y: 0, z: 0 });
  while (g.phase === 'result') g.step(DT, IDLE);
}

test('the charge climbs to full, falls back and climbs again', () => {
  assert.equal(chargeAt(0), 0);
  assert.ok(Math.abs(chargeAt(RULES.SWEEP) - 1) < 1e-9);
  assert.ok(Math.abs(chargeAt(RULES.SWEEP * 1.5) - 0.5) < 1e-9);
  assert.ok(Math.abs(chargeAt(RULES.SWEEP * 2.25) - 0.25) < 1e-9);
});

test('hold winds up, letting go swings and then rolls the ball', () => {
  const g = newGame();
  for (let t = 0; t < 0.6; t += DT) g.step(DT, HOLD);
  assert.equal(g.phase, 'charge');
  assert.ok(g.power > 0.45 && g.power < 0.6);
  g.step(DT, IDLE);
  assert.equal(g.phase, 'swing');
  assert.equal(g.alley.ball, null, 'the ball is still in his hand during the swing');
  for (let t = 0; t < RULES.SWING + 0.02; t += DT) g.step(DT, IDLE);
  assert.equal(g.phase, 'roll');
  assert.ok(g.alley.ball);
});

test('a button still held from the menu does not start a wind-up', () => {
  const g = new Game({ rng: seeded(2) });
  g.start();
  for (let i = 0; i < 30; i += 1) g.step(DT, HOLD);
  assert.equal(g.phase, 'aim');
  g.step(DT, IDLE);
  g.step(DT, HOLD);
  assert.equal(g.phase, 'charge');
});

test('aiming is limited, and a short tap moves it only a little', () => {
  const g = newGame();
  for (let i = 0; i < 8; i += 1) g.step(DT, { ...IDLE, axis: 1 });
  assert.ok(g.angle > 0 && g.angle < 0.25 * DEG);
  for (let i = 0; i < 600; i += 1) g.step(DT, { ...IDLE, axis: 1 });
  assert.equal(g.angle, PHYS.MAX_ANGLE);
  g.step(DT, { ...IDLE, aim: -99 });
  assert.equal(g.angle, -PHYS.MAX_ANGLE);
});

test('a ball that rolls back is not used up', () => {
  const g = newGame();
  for (let i = 0; i < 3; i += 1) g.step(DT, HOLD);
  for (let t = 0; t < 12 && !(g.phase === 'aim' && g.last?.back); t += DT) g.step(DT, IDLE);
  assert.equal(g.phase, 'aim');
  assert.equal(g.ballsLeft, RULES.BALLS);
  assert.equal(g.ballNo, 1);
});

test('the hot ring pays double and moves every ball', () => {
  const g = newGame();
  g.hot = '40';
  land(g, '40');
  assert.equal(g.score, 80);
  assert.notEqual(g.hot, '40');
  g.hot = '100';
  land(g, '100L');
  assert.equal(g.score, 280);
  assert.equal(g.stats.hots, 2);
});

test('three good balls in a row set it on fire; a weak ball puts it out', () => {
  const g = newGame();
  const cold = () => { g.hot = '20'; };
  for (let i = 0; i < 3; i += 1) { cold(); land(g, '30'); }
  assert.equal(g.score, 90);
  assert.equal(g.onFire, true);
  cold(); land(g, '50');
  assert.equal(g.score, 190);
  cold(); land(g, '10'); // still doubled, then it goes out
  assert.equal(g.score, 210);
  assert.equal(g.onFire, false);
  cold(); land(g, '50');
  assert.equal(g.score, 260);
});

test('a game is nine balls and pays tickets', () => {
  const g = newGame();
  for (let i = 0; i < RULES.BALLS; i += 1) {
    assert.equal(g.playing, true);
    assert.ok(HOT_RINGS.includes(g.hot));
    land(g, null);
  }
  assert.equal(g.phase, 'gameover');
  assert.equal(g.score, 0);
  assert.equal(g.stats.gutters, 9);
  assert.equal(ticketsFor(257), 25);
});

test('a whole game played with the real physics finishes with a sensible score', () => {
  const g = newGame(11);
  let guard = 0;
  while (g.playing) {
    const wind = g.phase === 'aim' ? g.armed : g.phase === 'charge' && g.power < 0.46;
    g.step(DT, { ...IDLE, hold: wind });
    assert.ok((guard += 1) < 120 * 240, 'game never ended');
  }
  assert.equal(g.results.length, RULES.BALLS);
  assert.ok(g.score >= 9 * 40, `aiming for the 40 every time scored ${g.score}`);
});

test('pressing right after Play winds up, even before a frame has gone by', () => {
  const g = new Game();
  g.start();
  g.press();
  g.step(PHYS.DT, { axis: 0, aim: null, hold: true });
  assert.equal(g.phase, 'charge');
});

test('a button still held from the last ball or the menu does not start a wind-up', () => {
  const g = new Game();
  g.press(); // the press that chose Play
  g.start();
  for (let i = 0; i < 60; i += 1) g.step(PHYS.DT, { axis: 0, aim: null, hold: true });
  assert.equal(g.phase, 'aim');
  g.step(PHYS.DT, { axis: 0, aim: null, hold: false });
  g.step(PHYS.DT, { axis: 0, aim: null, hold: true });
  assert.equal(g.phase, 'charge');
});

test('the hop throws the ball well clear of the board', () => {
  const alley = createAlley({ rng: () => 0.7 });
  const b = rollBall(alley, { power: 0.61 });
  let top = 0, air = 0;
  while (b.mode === 'free') {
    stepAlley(alley);
    if (b.hopped && !b.landed) { top = Math.max(top, b.z - LIP.z); air += PHYS.DT; }
  }
  assert.ok(top > 480, `rose ${top.toFixed(0)} mm above the lip`);
  assert.ok(air > 0.55, `in the air for ${air.toFixed(2)} s`);
});

test('spin curves the ball its own way, more the more there is, and more down the lane', () => {
  const lipX = (spin) => roll(0.5, 0, spin).events.find((e) => e.type === 'hop').x;
  const xs = [0, 0.25, 0.5, 1].map(lipX);
  assert.ok(Math.abs(xs[0]) < 1e-9);
  for (let i = 1; i < xs.length; i += 1) assert.ok(xs[i] > xs[i - 1] + 8, xs.join(' '));
  assert.ok(Math.abs(lipX(-1) + xs[3]) < 1e-6, 'left mirrors right');
  assert.ok(xs[3] < 130, 'subtle: it stays off the rails on its own');
  assert.ok(spinPull(1, 2400) > spinPull(1, 200) * 2);
});

test('left and right aim before the wind-up, then add spin that builds while held', () => {
  const g = newGame();
  for (let i = 0; i < 40; i += 1) g.step(DT, { ...IDLE, axis: 1 });
  const aimed = g.angle;
  assert.ok(aimed > 0);
  assert.equal(g.spin, 0);
  const right = { ...HOLD, axis: 1 };
  g.step(DT, right);
  for (let i = 0; i < 24; i += 1) g.step(DT, right);
  const early = g.spin;
  for (let i = 0; i < 24; i += 1) g.step(DT, right);
  assert.equal(g.angle, aimed, 'the aim is locked once he winds up');
  assert.ok(early > 0 && early < 0.2, `a nudge is subtle: ${early}`);
  assert.ok(g.spin - early > early * 1.3, 'and it grows faster the longer it is held');
  for (let i = 0; i < 400; i += 1) g.step(DT, { ...HOLD, axis: -1 });
  assert.equal(g.spin, -1);
  g.step(DT, IDLE);
  while (g.phase === 'swing') g.step(DT, IDLE);
  assert.equal(g.alley.ball.spin, -1);
  while (g.phase !== 'aim') g.step(DT, IDLE);
  assert.equal(g.spin, 0, 'the next ball starts without any');
});

test('time eases off at the ramp and is back to normal once the ball is home', () => {
  const g = newGame();
  while (g.phase !== 'charge' || g.power < 0.46) g.step(DT, HOLD);
  const seen = new Set();
  while (g.phase !== 'result') {
    g.step(DT, IDLE);
    const b = g.alley.ball;
    if (g.phase === 'roll' && b.y < 2000) assert.equal(g.pace, 1);
    if (g.phase === 'roll' && b.hopped) assert.ok(g.pace < 0.8 && g.pace > 0.5);
    seen.add(g.pace);
  }
  assert.deepEqual([...seen], [1, RULES.PACE_AIR, RULES.PACE_BOARD, 1].filter((v, i, a) => a.indexOf(v) === i));
  assert.equal(g.pace, 1);
});
