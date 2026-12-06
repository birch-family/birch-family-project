import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTable, BALL_R } from '../src/engine/tables.js';
import { createWorld, stepWorld, addBall, addBallToShooter, setPlunger, predictRailExit, PHYS } from '../src/engine/physics.js';
import { Game } from '../src/engine/game.js';
import { sampleSpline3, samplePath } from '../src/engine/geometry.js';
import { playGames } from '../tools/playtest.mjs';

const TABLES = ['cyber', 'pirate', 'lodge'];

function run(world, seconds, onEvent) {
  for (let i = 0; i < Math.round(seconds / PHYS.DT); i += 1) {
    stepWorld(world);
    if (onEvent) for (const e of world.events) onEvent(e);
    world.events.length = 0;
  }
}

test('spline sampling is evenly spaced and ends at the last control point', () => {
  const p = sampleSpline3([[0, 0, 0], [100, 0, 0], [100, 100, 50]], 2);
  assert.ok(Math.abs(p.spacing - 2) < 0.5);
  const end = samplePath(p, p.length);
  assert.ok(Math.abs(end.x - 100) < 0.01 && Math.abs(end.y - 100) < 0.01 && Math.abs(end.z - 50) < 0.01);
});

for (const id of TABLES) {
  test(`${id}: every ramp and the vault wire end on the playfield inside an inlane`, () => {
    const t = buildTable(id);
    for (const r of [...t.ramps, ...t.rails]) {
      const end = samplePath(r.path, r.path.length);
      assert.ok(end.z < 0.5, `${r.id} ends at z=${end.z}`);
      const inLeft = end.x > 50 + BALL_R && end.x < 100 - BALL_R;
      const inRight = end.x > 400 + BALL_R && end.x < 450 - BALL_R;
      assert.ok(inLeft || inRight, `${r.id} lands at x=${end.x.toFixed(1)}`);
      assert.ok(end.ty < -0.9, `${r.id} should deliver the ball heading down toward the flipper`);
    }
  });

  test(`${id}: plunger launches the ball out of the shooter lane`, () => {
    const w = createWorld(buildTable(id));
    const b = addBallToShooter(w);
    run(w, 0.2);
    setPlunger(w, true);
    run(w, 0.6);
    setPlunger(w, false);
    let exited = false;
    run(w, 1.2, (e) => { if (e.type === 'line' && e.id === 'shooter-exit') exited = true; });
    assert.ok(exited, 'ball should leave the shooter lane');
    assert.notEqual(b.mode, 'drained');
  });

  test(`${id}: balls dropped anywhere never get permanently stuck`, () => {
    let seed = 99;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let n = 0; n < 40; n += 1) {
      const w = createWorld(buildTable(id));
      w.rng = rng;
      w.kickbackLit = false;
      const b = addBall(w, 70 + rng() * 360, 380 + rng() * 560, (rng() - 0.5) * 800, (rng() - 0.5) * 800);
      let t = 0;
      while (t < 40 && w.balls.length) {
        stepWorld(w);
        w.events.length = 0;
        t += PHYS.DT;
        if (b.mode === 'held') break;
        assert.ok(b.still < 6, `ball stuck at ${b.x.toFixed(0)},${b.y.toFixed(0)}`);
      }
    }
  });
}

test('a weak ramp shot rolls back out; a strong one is made and lands in the inlane', () => {
  const t = buildTable('cyber');
  const r = t.ramps.find((x) => x.id === 'ramp-left');
  const cx = (r.sensor.a[0] + r.sensor.b[0]) / 2, cy = (r.sensor.a[1] + r.sensor.b[1]) / 2;
  const shoot = (v) => {
    const w = createWorld(t);
    addBall(w, cx - r.sensor.dir[0] * 20, cy - r.sensor.dir[1] * 20, r.sensor.dir[0] * v, r.sensor.dir[1] * v);
    const evs = [];
    run(w, 2, (e) => evs.push(e.type));
    return evs;
  };
  const weak = shoot(1300);
  assert.ok(weak.includes('rampEnter') && weak.includes('rampFail') && !weak.includes('rampMade'));
  const strong = shoot(2600);
  assert.ok(strong.includes('rampMade') && strong.includes('railExit') && !strong.includes('rampFail'));
});

test('predictRailExit matches the simulated rail exit time', () => {
  const t = buildTable('cyber');
  const w = createWorld(t);
  const r = t.ramps[0];
  const cx = (r.sensor.a[0] + r.sensor.b[0]) / 2, cy = (r.sensor.a[1] + r.sensor.b[1]) / 2;
  const b = addBall(w, cx - r.sensor.dir[0] * 20, cy - r.sensor.dir[1] * 20, r.sensor.dir[0] * 2600, r.sensor.dir[1] * 2600);
  let predicted = null, madeAt = 0, exitAt = 0, time = 0;
  for (let i = 0; i < 400; i += 1) {
    stepWorld(w);
    time += PHYS.DT;
    for (const e of w.events) {
      if (e.type === 'rampMade') { predicted = predictRailExit(b); madeAt = time; }
      if (e.type === 'railExit') exitAt = time;
    }
    w.events.length = 0;
    if (exitAt) break;
  }
  assert.ok(predicted > 0.3, `post-crest window ${predicted}`);
  assert.ok(Math.abs(exitAt - madeAt - predicted) < 0.03);
});

test('vault capture holds the ball until the director resolves its show', () => {
  const g = new Game('cyber', { rng: () => 0.5 });
  g.startGame();
  const w = g.world;
  w.balls.length = 0;
  const b = addBall(w, 250, 700, 0, -50);
  g.step();
  assert.equal(b.mode, 'held');
  assert.equal(g.shows.length, 1);
  const show = g.shows.shift();
  assert.ok(g.custodySafe());
  for (let i = 0; i < 240; i += 1) g.step();
  assert.equal(b.mode, 'held', 'ball must stay held while the show is running');
  g.resolveShow(show.id, true);
  g.step();
  assert.equal(b.mode, 'rail', 'ball is released onto the return wire after the show');
  assert.ok(g.grace > 0, 'a played show grants a grace ball save');
});

test('ball save returns a drained ball, then a real drain ends the ball', () => {
  const g = new Game('cyber', { rng: () => 0.5 });
  g.startGame();
  g.ballSave = 5;
  g.world.balls.length = 0;
  addBall(g.world, 250, -20, 0, -500);
  for (let i = 0; i < 20; i += 1) g.step();
  assert.equal(g.phase, 'play');
  assert.ok(g.pendingLaunches.length + g.world.balls.length >= 1);
  g.ballSave = 0; g.grace = 0;
  g.pendingLaunches.length = 0;
  g.world.balls.length = 0;
  addBall(g.world, 250, -20, 0, -500);
  for (let i = 0; i < 20; i += 1) g.step();
  assert.equal(g.phase, 'drained');
});

test('fairness invariant: no ball is ever free while a show runs (full bot games, all tables)', () => {
  for (const id of TABLES) {
    const res = playGames(id, 3, 5, 12);
    assert.equal(res.violations, 0, `${id}: ${JSON.stringify(res.vdetail)}`);
    for (const gm of res.games) assert.ok(gm.minutes < 12, `${id}: game did not finish (stuck state?)`);
  }
});

// ---------------------------------------------------------------- LEVEL UP (Cyber Grid)
import { LEVELUP } from '../src/engine/game.js';
import { buildWing, WING_DROP } from '../src/engine/tables.js';

function seeded(seed) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

function stepFor(g, seconds) {
  for (let i = 0; i < Math.round(seconds / PHYS.DT); i += 1) {
    g.step(PHYS.DT);
    g.events.length = 0;
  }
}

function stepUntil(g, pred, maxSeconds) {
  for (let i = 0; i < Math.round(maxSeconds / PHYS.DT) && !pred(); i += 1) {
    g.step(PHYS.DT);
    g.events.length = 0;
  }
}

test('cyber: completing the missions and shooting the vault starts LEVEL UP (other tables keep their wizard)', () => {
  for (const id of TABLES) {
    const g = new Game(id, { rng: seeded(3) });
    g.startGame();
    g.wizardLit = true;
    const b = g.world.balls[0];
    b.mode = 'held'; b.x = 250; b.y = 688; b.vx = 0; b.vy = 0;
    g.vaultCapture(b.id);
    if (id === 'cyber') assert.equal(g.levelUp?.phase, 'build');
    else assert.equal(g.levelUp, null);
  }
});

test('cyber: LEVEL UP freezes the table while it builds, runs a bonus, then relaunches every ball', () => {
  const g = new Game('cyber', { rng: seeded(11) });
  g.startGame();
  const b = g.world.balls[0];
  b.x = 250; b.y = 450; b.vx = 300; b.vy = 900; // a ball loose mid-table when it triggers
  g.missionsDone = [true, true, true];
  g.locks = 2;
  g.startLevelUp();
  assert.ok(g.custodySafe(), 'build phase must count as custody (physics frozen)');
  stepFor(g, LEVELUP.build * 0.6);
  assert.deepEqual([b.x, b.y, b.vx, b.vy], [250, 450, 300, 900], 'nothing moves while the table transforms');
  stepFor(g, LEVELUP.build * 0.4 + 0.1);
  assert.equal(g.levelUp.phase, 'bonus');
  for (const wg of g.levelUp.wings) assert.equal(wg.world.balls.length, 1, 'each wing gets a ball');
  assert.ok(!g.custodySafe(), 'no cinematics while balls are loose in the bonus');

  // a drained wing ball is served straight back; the player can't lose a ball in the bonus
  const wg = g.levelUp.wings[0];
  wg.world.balls[0].y = -60;
  stepFor(g, 1);
  assert.equal(wg.world.balls.length, 1);
  assert.equal(g.phase, 'play');

  stepUntil(g, () => g.levelUp.phase === 'collapse', LEVELUP.bonus);
  assert.equal(g.levelUp.phase, 'collapse');
  const n = g.levelUp.n;
  assert.ok(n >= 3 && n <= LEVELUP.maxBalls, `relaunch count ${n}`);
  assert.equal(g.renderBalls().length, n, 'every kept ball is shown flying back');
  stepUntil(g, () => !g.levelUp, LEVELUP.collapse + 0.1);
  assert.equal(g.levelUp, null);
  assert.equal(g.world.balls.length, n);
  for (const ball of g.world.balls) {
    assert.equal(ball.mode, 'free');
    assert.ok(ball.vy > 0, 'relaunched balls head up the table');
    assert.ok(ball.x > 60 && ball.x < 440);
  }
  assert.deepEqual(g.missionsDone, [false, false, false], 'objectives reset');
  assert.equal(g.locks, 0);
  assert.ok(g.multiball, 'several balls → multiball');
  assert.ok(g.ballSave > 0);
});

test('LEVEL UP wings never trap a ball', () => {
  const rng = seeded(5);
  for (const side of [0, 1]) {
    const w = createWorld(buildWing(side));
    w.rng = rng;
    addBall(w, WING_DROP.x, WING_DROP.y, 120, -100);
    let still = 0;
    for (let i = 0; i < 120 * 90; i += 1) {
      stepWorld(w);
      w.events.length = 0;
      if (!w.balls.length) addBall(w, WING_DROP.x, WING_DROP.y, (rng() - 0.5) * 300, -100);
      for (const b of w.balls) still = Math.max(still, b.still);
      if (w.drops.every((d) => !d.up)) for (const d of w.drops) d.pendingReset = true;
    }
    assert.ok(still < 3, `wing ${side} ball sat still for ${still.toFixed(1)}s`);
  }
});

test('cyber: full demo games through LEVEL UP keep the fairness invariant', () => {
  const res = playGames('cyber', 2, 21, 12, { demo: 'levelup' });
  assert.equal(res.violations, 0, JSON.stringify(res.vdetail));
  for (const gm of res.games) assert.equal(gm.levelUps, 1);
});
