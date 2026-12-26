import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAlley, rollBall, stepAlley, stepTargets, releaseSpeed, spinPull, PHYS } from '../src/engine/physics.js';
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
  for (const [power, points] of [[0.4, 30], [0.56, 40], [0.73, 50]]) {
    for (const dp of [-0.02, 0, 0.02]) {
      for (const da of [-0.25, 0, 0.25]) assert.equal(roll(power + dp, da).end.points, points, `${power}+${dp} at ${da}°`);
    }
  }
});

test('the 100s need an angled, hard roll, and overdoing it misses', () => {
  for (const side of [-1, 1]) {
    for (const p of [0.8, 0.82, 0.84]) assert.equal(roll(p, side * 2.9).end.points, 100, `power ${p}`);
    assert.notEqual(roll(1, side * 2.9).end.points, 100);
  }
});

test('left and right play the same: a mirrored roll lands in the mirrored spot', () => {
  for (const [p, a] of [[0.3, 2], [0.55, 4], [0.8, 3.8], [0.95, 8]]) {
    const [l, r] = [roll(p, -a), roll(p, a)].map(({ events }) => events.find((e) => e.type === 'hop'));
    assert.ok(Math.abs(l.x + r.x) < 1e-6 && Math.abs(l.y - r.y) < 1e-6, `power ${p} at ${a}°`);
  }
  assert.equal(roll(0.82, -2.9).end.hole, '100L');
  assert.equal(roll(0.82, 2.9).end.hole, '100R');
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
  g.settle(hole === 'bonus' ? 500 : hole ? Number(ringOf(hole)) : 0, hole, { x: 0, y: 0, z: 0 });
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

test('a whole game with the real physics: the same good shot scores while it is calm, then stops being enough', () => {
  const g = newGame(11);
  let guard = 0;
  while (g.playing) {
    const wind = g.phase === 'aim' ? g.armed : g.phase === 'charge' && g.power < 0.56;
    g.step(DT, { ...IDLE, hold: wind });
    assert.ok((guard += 1) < 120 * 240, 'game never ended');
  }
  assert.equal(g.results.length, RULES.BALLS);
  const got = g.results.map((r) => r.points);
  assert.deepEqual(got.slice(0, 3), [40, 40, 40]);
  assert.ok(got.slice(3).some((p) => p < 40), got.join(' '));
  assert.equal(got[8], 0, 'straight into the gate');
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
  const b = rollBall(alley, { power: 0.73 });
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
  assert.ok(xs[3] < 170, 'subtle: it stays off the rails on its own');
  assert.ok(spinPull(1, 2400) > spinPull(1, 200) * 2);
});

test('left and right aim before the wind-up, then add spin that builds while held', () => {
  const g = newGame();
  for (let i = 0; i < 40; i += 1) g.step(DT, { ...IDLE, axis: 1 });
  const right = { ...HOLD, axis: 1 };
  g.step(DT, right); // the press itself
  const aimed = g.angle;
  assert.ok(aimed > 0);
  assert.equal(g.spin, 0);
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
  while (g.phase !== 'charge' || g.power < 0.56) g.step(DT, HOLD);
  const seen = new Set();
  while (g.phase !== 'result') {
    g.step(DT, IDLE);
    const b = g.alley.ball;
    if (g.phase === 'roll' && b.y < 2000) assert.equal(g.pace, 1);
    if (g.phase === 'roll' && b.hopped) assert.ok(g.pace < 0.8 && g.pace > 0.5);
    seen.add(g.pace);
  }
  assert.ok(seen.has(1) && seen.has(RULES.PACE_AIR));
  assert.equal(g.pace, 1);
});

// ---------------------------------------------------------------- what makes the later balls harder
/** One roll with something set up on the alley first. */
function rollWith(setup, power, deg, spin = 0) {
  const alley = Object.assign(createAlley({ rng: () => 0.7 }), setup);
  const b = rollBall(alley, { power, angle: deg * DEG, spin });
  while (b.mode === 'free') stepAlley(alley);
  return { b, end: alley.events.at(-1), events: alley.events };
}

test('every ball starts aimed at the middle, including one that rolled back', () => {
  const g = newGame();
  g.step(DT, { ...IDLE, aim: 5 * DEG });
  assert.ok(g.angle > 0);
  land(g, '30');
  assert.equal(g.angle, 0);
  g.step(DT, { ...IDLE, aim: -5 * DEG });
  for (let i = 0; i < 3; i += 1) g.step(DT, HOLD);
  while (!(g.phase === 'aim' && g.last?.back)) g.step(DT, IDLE);
  assert.equal(g.angle, 0);
});

test('balls 1-3 are calm, 4-6 get windier, 7-8 move the targets, 9 has the gate', () => {
  const g = newGame();
  const seen = {};
  while (g.playing) {
    const a = g.alley;
    seen[g.ballNo] = { wind: Math.abs(a.wind), u: a.swayU, v: a.swayV, gate: a.gate, bonus: a.bonus };
    land(g, '10');
  }
  for (const i of [1, 2, 3]) assert.deepEqual(seen[i], { wind: 0, u: 0, v: 0, gate: false, bonus: 0 });
  assert.ok(seen[4].wind > 0 && seen[5].wind > seen[4].wind && seen[6].wind > seen[5].wind);
  assert.ok(seen[7].u > 0 && !seen[7].v && !seen[7].wind && seen[8].u > 0 && seen[8].v > 0);
  assert.deepEqual(seen[9], { wind: 0, u: 0, v: 0, gate: true, bonus: 0 });
  assert.equal(g.alley.gate, false, 'cleared away at the end');
});

test('the breeze pushes the ball only while it is in the air, and enough to have to allow for it', () => {
  const at = (wind) => {
    const { events } = rollWith({ wind }, 0.42, 0);
    return ['hop', 'hit'].map((k) => events.find((e) => e.type === k && (k === 'hop' || e.y > LIP.y))?.x);
  };
  const [still, right, left] = [0, 1, -1].map(at);
  assert.ok(Math.abs(right[0] - still[0]) < 1e-9);
  assert.ok(right[1] > 35 && right[1] < 120, `moved ${right[1]}`);
  assert.ok(Math.abs(left[1] + right[1]) < 1e-6);
});

test('the targets slide smoothly, stay between the walls, and take their holes with them', () => {
  const alley = createAlley({ rng: () => 0.7 });
  alley.swayU = 26;
  alley.swayV = 22;
  let last = 0, most = 0;
  for (let i = 0; i < 1200; i += 1) {
    if (i === 900) alley.swayU = alley.swayV = 0;
    stepTargets(alley, DT);
    assert.ok(Math.abs(alley.faceU - last) < 0.6, 'no jumps');
    last = alley.faceU;
    most = Math.max(most, Math.abs(alley.faceU));
  }
  assert.ok(most > 20 && most <= 26);
  const edge = CUPS.find((c) => c.id === '100R');
  assert.ok(edge.u + edge.r + most < BOARD.half);
  for (const u of [-24, 0, 24]) {
    const { end } = rollWith({ faceU: u }, 0.42, 0);
    if (end.type === 'sunk' && end.points === 30) assert.ok(Math.abs(end.x - u) < CUPS[0].r);
  }
});

test('a straight ball never gets a 100 past the gate; a spun one can', () => {
  for (let a = 0; a <= 9; a += 0.3) {
    for (let p = 0.7; p <= 1; p += 0.02) assert.notEqual(rollWith({ gate: true }, p, a).end.points, 100, `power ${p} at ${a}°`);
  }
  let hits = 0;
  for (let a = 6; a <= 7; a += 0.1) for (let p = 0.76; p <= 0.9; p += 0.02) hits += rollWith({ gate: true }, p, a, -0.5).end.points === 100;
  assert.ok(hits >= 4, `${hits} ways through`);
});

test('a ball stopped by the gate is used up, but an accidental tap comes back', () => {
  const { end, b } = rollWith({ gate: true }, 0.7, 0);
  assert.equal(end.type, 'gutter');
  assert.equal(end.blocked, true);
  assert.ok(b.age < 3, 'without a long wait');
  assert.equal(rollWith({ gate: true }, 0.03, 0).b.mode, 'back');
});

test('more than 400 points going into the last ball opens the bonus hole, with bigger meters', () => {
  const g = newGame();
  g.start({ from: 9, score: RULES.BONUS_OVER + 10 });
  assert.equal(g.ballNo, 9);
  assert.equal(g.practice, true);
  assert.equal(Math.abs(g.alley.bonus), 1);
  g.step(DT, IDLE);
  let top = 0;
  for (let t = 0; t < RULES.SWEEP * 1.4; t += DT) { g.step(DT, { ...HOLD, axis: 1 }); top = Math.max(top, g.power); }
  assert.ok(top > 1.3 && top <= PHYS.OVER_POWER);
  assert.ok(g.spin > 1.5 && g.spin <= PHYS.OVER_SPIN);
  const before = g.score;
  land(g, 'bonus');
  assert.equal(g.score, before + 500);

  const short = newGame();
  short.start({ from: 9, score: RULES.BONUS_OVER }); // exactly 400 is not more than 400
  assert.equal(short.alley.bonus, 0);
  assert.equal(short.maxPower, 1);
  short.start();
  assert.equal(short.practice, false);
  assert.equal(short.score, 0);
});

test('a big score opens nothing until the last ball', () => {
  const g = newGame();
  while (g.ballNo < 9) { assert.equal(g.alley.bonus, 0); land(g, '100L'); }
  assert.ok(g.score > RULES.BONUS_OVER);
  assert.notEqual(g.alley.bonus, 0);
});

test('only the bigger meters reach the bonus hole', () => {
  const setup = { gate: true, bonus: 1 };
  for (let a = 5; a <= 9; a += 0.5) {
    for (let p = 0.8; p <= 1; p += 0.05) for (const s of [-1, -0.5, 0]) assert.notEqual(rollWith(setup, p, a, s).end.points, 500);
  }
  let hits = 0;
  for (let p = 1.05; p <= 1.15; p += 0.01) for (const a of [7.4, 7.6]) hits += rollWith(setup, p, a, -1.8).end.points === 500;
  assert.ok(hits >= 3, `${hits} ways in`);
});
