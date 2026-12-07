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
import { buildWing, WING_DROP, buildDeck, DECK_LAND, buildSummit, SUMMIT_DROP, SUMMIT_TIER } from '../src/engine/tables.js';
import { botBoard } from '../tools/sim.mjs';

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

test('every table: completing the missions and shooting the vault starts its own LEVEL UP style', () => {
  const want = { cyber: 'wings', pirate: 'broadside', lodge: 'summit' };
  for (const id of TABLES) {
    const g = new Game(id, { rng: seeded(3) });
    g.startGame();
    g.wizardLit = true;
    const b = g.world.balls[0];
    b.mode = 'held'; b.x = 250; b.y = 688; b.vx = 0; b.vy = 0;
    g.vaultCapture(b.id);
    assert.equal(g.levelUp?.phase, 'build', id);
    assert.equal(g.levelUp.kind, want[id]);
  }
});

for (const id of TABLES) {
  test(`${id}: LEVEL UP freezes the table while it builds, runs a bonus, then relaunches every ball`, () => {
    const g = new Game(id, { rng: seeded(11) });
    g.startGame();
    const b = g.world.balls[0];
    b.x = 250; b.y = 450; b.vx = 300; b.vy = 900; // a ball loose mid-table when it triggers
    g.missionsDone = [true, true, true];
    g.locks = 2;
    g.startLevelUp();
    const S = g.levelUp.style;
    assert.ok(g.custodySafe(), 'build phase must count as custody (physics frozen)');
    stepFor(g, S.build * 0.6);
    assert.deepEqual([b.x, b.y, b.vx, b.vy], [250, 450, 300, 900], 'nothing moves while the table transforms');
    stepFor(g, S.build * 0.4 + 0.1);
    assert.equal(g.levelUp.phase, 'bonus');
    assert.ok(!g.custodySafe(), 'no cinematics while balls are loose in the bonus');
    stepFor(g, 2.5); // opening flights land
    for (const bd of g.levelUp.boards) assert.ok(bd.world.balls.length >= 1, `${bd.id} gets a ball`);

    // a ball that falls off a board comes back; the player can't lose a ball in the bonus
    const before = g.levelUpBallCount();
    const bd = g.levelUp.boards[0];
    bd.world.balls[0].y = -60;
    stepFor(g, 1.5);
    assert.ok(g.levelUpBallCount() >= before, `${g.levelUpBallCount()} < ${before}`);
    assert.equal(g.phase, 'play');

    stepUntil(g, () => g.levelUp.phase === 'collapse', S.bonus);
    assert.equal(g.levelUp.phase, 'collapse');
    const n = g.levelUp.n;
    assert.ok(n >= 2 && n <= S.maxBalls, `relaunch count ${n}`);
    assert.equal(g.renderBalls().length, n, 'every kept ball is shown flying back');
    stepUntil(g, () => !g.levelUp, S.collapse + 0.1);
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
}

function toBonus(id, seed = 4) {
  const g = new Game(id, { rng: seeded(seed) });
  g.startGame();
  g.startLevelUp();
  stepUntil(g, () => g.levelUp.phase === 'bonus', 10);
  return g;
}

test('pirate BROADSIDE: a made ramp fires the ball onto the enemy deck; five hits sink her and raise the plunder', () => {
  const g = toBonus('pirate');
  const deck = g.levelUp.boards[0];
  stepFor(g, 1.5);
  const onDeck = deck.world.balls.length;
  // fake a made ramp on the main table
  const b = addBall(g.world, 250, 600, 0, 0);
  g.levelUp.style.onMainEvent(g, g.levelUp, { type: 'rampMade', rampId: 'ramp-left', ballId: b.id });
  assert.ok(!g.world.balls.includes(b), 'ball leaves the main table');
  assert.equal(g.levelUp.flights.length, 1, 'and flies across');
  stepFor(g, 1.2);
  assert.equal(deck.world.balls.length, onDeck + 1, 'it lands on the deck');
  assert.equal(g.levelUp.mult, 2);
  const m = deck.world.movers[0];
  for (let k = 0; k < 5; k += 1) g.handleBoard(deck, { type: 'mover', id: m.id, x: m.x, y: m.y });
  assert.equal(g.levelUp.ship.sunk, 1);
  assert.equal(g.levelUp.mult, 3, 'plunder multiplier rises');
  assert.ok(m.down);
  stepFor(g, 4);
  assert.ok(!m.down, 'another ship sails in');
});

test('lodge SUMMIT: the main table empties onto the mountain; lifts climb tiers and the summit pays out', () => {
  const g = toBonus('lodge');
  assert.equal(g.world.balls.length, 0, 'main table is hidden and empty');
  stepFor(g, 1.2);
  const mtn = g.levelUp.boards[0];
  assert.ok(mtn.world.balls.length >= 2, 'the whole party arrives at base camp');
  const b = mtn.world.balls[0];
  g.handleBoard(mtn, { type: 'capture', holeId: 'lift-0', ballId: b.id });
  assert.ok(!mtn.world.balls.includes(b));
  stepFor(g, 1.3);
  assert.ok(mtn.world.balls.some((x) => x.y > SUMMIT_TIER), 'lift carries the ball to tier 2');
  const s0 = g.score;
  const top = mtn.world.balls.find((x) => x.y > SUMMIT_TIER);
  top.y = 2 * SUMMIT_TIER + 200;
  g.handleBoard(mtn, { type: 'capture', holeId: 'summit', ballId: top.id });
  assert.equal(g.levelUp.summits, 1);
  assert.ok(g.score - s0 >= 1000000, 'summit jackpot at 4x altitude scoring');
});

test('LEVEL UP boards never trap a ball', () => {
  const rng = seeded(5);
  const boards = [
    ...[0, 1].map((side) => ['wing ' + side, buildWing(side), () => [WING_DROP.x, WING_DROP.y, (rng() - 0.5) * 300, -100]]),
    ['deck', buildDeck(), () => [DECK_LAND.x, DECK_LAND.y, (rng() - 0.5) * 300, 1100]],
    ['summit', buildSummit(), () => { const d = SUMMIT_DROP(Math.floor(rng() * 3)); return [d.x, d.y, (rng() - 0.5) * 300, -100]; }],
  ];
  for (const [name, def, spawn] of boards) {
    const w = createWorld(def);
    w.rng = rng;
    addBall(w, ...spawn());
    let still = 0;
    const bots = [];
    for (let i = 0; i < 120 * 90; i += 1) {
      botBoard(w, bots, rng);
      stepWorld(w);
      for (const e of w.events) if (e.type === 'capture') w.balls = w.balls.filter((b) => b.id !== e.ballId);
      w.events.length = 0;
      if (!w.balls.length) addBall(w, ...spawn());
      for (const b of w.balls) still = Math.max(still, b.still);
      if (w.drops.every((d) => !d.up)) for (const d of w.drops) d.pendingReset = true;
    }
    assert.ok(still < 3, `${name}: ball sat still for ${still.toFixed(1)}s`);
  }
});

for (const id of TABLES) {
  test(`${id}: full demo games through LEVEL UP keep the fairness invariant`, () => {
    const res = playGames(id, 2, 21, 12, { demo: 'levelup' });
    assert.equal(res.violations, 0, JSON.stringify(res.vdetail));
    for (const gm of res.games) assert.equal(gm.levelUps, 1);
  });
}

// ---------------------------------------------------------------- nudge / tilt
function tableBall(g) {
  // keep one ball loose high on the playfield so nudges count and it can't drain
  g.world.balls.length = 0;
  addBall(g.world, 250, 700, 0, 0);
}
const runFor = (g, s) => { for (let i = 0; i < Math.round(s / PHYS.DT); i += 1) g.step(); };

test('nudging now and then never tilts; hammering the nudge does', () => {
  const g = new Game('cyber', { rng: () => 0.5 });
  g.startGame();
  for (let i = 0; i < 25; i += 1) {
    tableBall(g);
    assert.equal(g.nudge(1), true);
    runFor(g, 1);
  }
  assert.equal(g.tilt.tilted, false, 'one nudge a second is always allowed');
  let n = 0;
  while (!g.tilt.tilted && n < 20) {
    tableBall(g);
    if (g.nudge(-1)) n += 1;
    runFor(g, 0.3);
  }
  assert.ok(g.tilt.tilted && n >= 4 && n <= 6, `a quick burst tilts after a few nudges (took ${n})`);
});

test('nudges do not count while the ball waits in the shooter lane, or when double-fired', () => {
  const g = new Game('cyber', { rng: () => 0.5 });
  g.startGame();
  for (let i = 0; i < 10; i += 1) assert.equal(g.nudge(1), false);
  assert.equal(g.tilt.meter, 0);
  tableBall(g);
  assert.equal(g.nudge(1), true);
  assert.equal(g.nudge(1), false, 'a second nudge in the same instant is ignored');
  assert.equal(g.tilt.meter, 1);
});

test('a tilted ball always ends, and the next ball starts with working flippers', () => {
  const g = new Game('cyber', { rng: () => 0.5 });
  g.startGame();
  while (!g.tilt.tilted) { tableBall(g); g.nudge(1); runFor(g, 0.25); }
  assert.equal(g.world.tilted, true);
  // the ball refuses to drain (wedged somewhere): the game still moves on
  for (let i = 0; i < Math.round(9 / PHYS.DT) && g.phase === 'play'; i += 1) {
    if (g.world.balls.length) { g.world.balls[0].x = 250; g.world.balls[0].y = 700; g.world.balls[0].vx = g.world.balls[0].vy = 0; }
    g.step();
  }
  assert.equal(g.phase, 'drained');
  runFor(g, 4);
  assert.equal(g.phase, 'play');
  assert.equal(g.ball, 2);
  assert.equal(g.tilt.tilted, false);
  assert.equal(g.world.tilted, false);
  g.setInput({ left: true, right: false, plunge: false });
  runFor(g, 0.2);
  const f = g.world.flippers.find((x) => x.side === 'left');
  assert.ok(Math.abs(f.angle - f.up) < 0.05, 'left flipper raises again');
});

test('a resting ball is rescued even if a stuck input holds a flipper up', () => {
  const g = new Game('cyber', { rng: () => 0.5 });
  g.startGame();
  tableBall(g);
  g.setInput({ left: true, right: false, plunge: false });
  const b = g.world.balls[0];
  const searched = () => { g.events.length = 0; g.tick(PHYS.DT); return g.events.some((e) => e.type === 'ballSearch'); };
  b.still = 5;
  assert.equal(searched(), false, 'a cradled ball is left alone for a while');
  b.still = 13;
  assert.equal(searched(), true, 'but not for ever');
});

// ---------------------------------------------------------------- missions -> LEVEL UP path
function vaultShot(g) {
  g.vaultOpen = true;
  const b = g.world.balls[0] || addBall(g.world, 250, 688, 0, 0);
  g.vaultCapture((b || g.world.balls[0]).id);
}
function lightMission(g) {
  for (let i = 0; i < 3; i += 1) g.handle({ type: 'standup', id: `target-${i}`, x: 444, y: 540 });
}

test('a lit mission starts at the vault even when a lock is lit; the lock waits', () => {
  const g = new Game('cyber', { rng: () => 0.5 });
  g.startGame();
  tableBall(g);
  g.lockLit = true;
  lightMission(g);
  assert.equal(g.missionLit, true);
  vaultShot(g);
  assert.ok(g.mission && g.mission.idx === 0, 'mission 1 started');
  assert.equal(g.mission.timer, 90, "missions get 90 seconds");
  assert.equal(g.lockLit, true, 'lock still lit');
  assert.equal(g.locks, 0);
});

test('missions can be lit during multiball and start once it ends; a failed last mission can be relit', () => {
  const g = new Game('cyber', { rng: () => 0.5 });
  g.startGame();
  tableBall(g);
  g.missionsDone = [true, true, false];
  g.multiball = { kind: 'mb', jackpots: 0, superLit: false, lit: {} };
  lightMission(g);
  assert.equal(g.missionLit, true, 'lit during multiball');
  g.multiball = null;
  vaultShot(g);
  assert.equal(g.mission.idx, 2);
  g.mission.timer = 0.01;
  g.tick(0.02);
  assert.equal(g.mission, null, 'mission timed out');
  lightMission(g);
  assert.equal(g.missionLit, true, 'the third mission can be lit again');
  vaultShot(g);
  assert.equal(g.mission.idx, 2);
  g.progressMission('orbits', 100, 500);
  g.progressMission('orbits', 100, 500);
  assert.equal(g.wizardLit, true, 'LEVEL UP lit after all three');
});
