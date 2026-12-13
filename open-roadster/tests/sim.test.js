import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, indexWorld, onRoad, rampHeight } from '../src/world.js';
import { createSim, step, breakBlock, rebuildWorld, setPlayers } from '../src/sim.js';
import { TUNING as T, MATERIALS } from '../src/tuning.js';

// A tiny hand-made world: flat ground, optional blocks/buildings/ramps, no traffic.
function testWorld({ blocks = [], buildings = [], ramps = [] } = {}) {
  const w = indexWorld({ seed: 0, blocks, buildings, ramps, parks: [], spawn: { x: 0, z: 0, yaw: 0 }, bounds: 1e5 });
  return w;
}
function block(x, y, z, h, mat, extra = {}) {
  const m = MATERIALS[mat];
  return {
    x, y, z, hx: h, hy: h, hz: h, mat, color: 0, strength: m.strength, mass: m.mass,
    above: -1, building: -1, floor: 0, alive: true,
    vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0, active: false, delay: 0, sleepT: 0, q: 0,
    ...extra,
  };
}
// A building of n×n columns, `floors` high, 3.5 m blocks, front face at z = z0 (extends towards +z).
function building(blocks, buildings, cx, z0, n, floors, mat) {
  const id = buildings.length;
  const bd = { id, blocks: [], groundTotal: n * n, groundAlive: n * n, collapsed: false, cx, cz: z0 + (n * 3.5) / 2, mat };
  buildings.push(bd);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < n; k++) {
      let below = -1;
      for (let f = 0; f < floors; f++) {
        blocks.push(block(cx + (i - (n - 1) / 2) * 3.5, 1.75 + f * 3.5, z0 + 1.75 + k * 3.5, 1.75, mat, { building: id, floor: f }));
        const idx = blocks.length - 1;
        if (below >= 0) blocks[below].above = idx;
        below = idx;
        bd.blocks.push(idx);
      }
    }
  }
  return bd;
}
function quietSim(world) {
  const sim = createSim(world, 3);
  sim.traffic.length = 0;
  return sim;
}
function run(sim, input, secs) {
  const n = Math.round(secs / T.dt);
  for (let i = 0; i < n; i++) step(sim, input);
}

test('world: same seed gives the same map, and nothing is built on a road', () => {
  const a = createWorld(7);
  const b = createWorld(7);
  assert.equal(a.blocks.length, b.blocks.length);
  assert.deepEqual(a.blocks.slice(0, 50).map((x) => [x.x, x.y, x.z]), b.blocks.slice(0, 50).map((x) => [x.x, x.y, x.z]));
  for (const bl of a.blocks) {
    for (const [sx, sz] of [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, 0]]) {
      assert.ok(!onRoad(bl.x + sx * bl.hx * 0.99, bl.z + sz * bl.hz * 0.99), `${bl.mat} block on a road at ${bl.x},${bl.z}`);
    }
  }
  assert.ok(onRoad(a.spawn.x, a.spawn.z), 'car spawns on a road');
  assert.ok(a.blocks.length < 12000, `world stays light enough for the Fire tablet (${a.blocks.length} blocks)`);
});

test('ramps rise from 0 to their height in the direction they face', () => {
  const w = testWorld({ ramps: [{ x: 32, z: 32, axis: 'z', sign: 1, halfLen: 10, halfWid: 4, h: 5 }] });
  assert.equal(rampHeight(w, 32, 21), 0);
  assert.ok(Math.abs(rampHeight(w, 32, 32) - 2.5) < 1e-9);
  assert.ok(Math.abs(rampHeight(w, 32, 41.9) - 4.975) < 0.01);
  assert.equal(rampHeight(w, 40, 32), 0, 'beside the ramp');
});

test('throttle accelerates to top speed; the booster goes well past it; it bleeds off after', () => {
  const sim = quietSim(testWorld());
  run(sim, { throttle: 1 }, 2);
  assert.ok(sim.car.speed > 20, `0-60 mph in about 2 s (got ${sim.car.speed.toFixed(1)} m/s)`);
  run(sim, { throttle: 1 }, 20);
  assert.ok(sim.car.speed <= T.topSpeed + 0.5 && sim.car.speed > T.topSpeed * 0.85, `top speed ${sim.car.speed}`);
  sim.infiniteFuel = true;
  run(sim, { throttle: 1, boost: true }, 6);
  assert.ok(sim.car.speed > T.topSpeed * 1.6, `boost speed ${sim.car.speed}`);
  run(sim, { throttle: 1 }, 8);
  assert.ok(sim.car.speed < T.topSpeed + 3, 'drops back to normal top speed');
});

test('lift jets take the car up, fuel runs out, and gravity brings it back down', () => {
  const sim = quietSim(testWorld());
  run(sim, { jet: true }, 1);
  assert.ok(!sim.car.grounded && sim.car.y > 3, `flying at ${sim.car.y.toFixed(1)} m`);
  run(sim, { jet: true }, 6);
  assert.ok(sim.car.fuelLock, 'tank ran dry');
  run(sim, {}, 6);
  assert.ok(sim.car.grounded && sim.car.y === 0, 'landed');
  run(sim, {}, 3);
  assert.ok(!sim.car.fuelLock && sim.car.fuel > T.fuelRelock, 'refuels on the ground');
});

test('a ramp launches the car into the air', () => {
  const sim = quietSim(testWorld({ ramps: [{ x: 0, z: 60, axis: 'z', sign: 1, halfLen: 11, halfWid: 5, h: 5 }] }));
  sim.car.vz = 40;
  let maxY = 0;
  for (let i = 0; i < 400; i++) { step(sim, { throttle: 1 }); maxY = Math.max(maxY, sim.car.y); }
  assert.ok(maxY > 7, `flew higher than the ramp top (max ${maxY.toFixed(1)} m)`);
  assert.ok(sim.car.z > 90, 'and landed beyond it');
});

test('hitting a ramp from its tall end is a wall, not a teleport onto it', () => {
  const sim = quietSim(testWorld({ ramps: [{ x: 0, z: 30, axis: 'z', sign: -1, halfLen: 11, halfWid: 5, h: 5 }] }));
  sim.car.vz = 20;
  run(sim, { throttle: 1 }, 2);
  assert.ok(sim.car.y < 0.1 && sim.car.z < 20, `stopped at the wall (z ${sim.car.z.toFixed(1)}, y ${sim.car.y.toFixed(1)})`);
});

test('a gentle bump into a brick building does not break it; the car bounces back', () => {
  const blocks = []; const buildings = [];
  building(blocks, buildings, 0, 10, 2, 3, 'brick');
  const sim = quietSim(testWorld({ blocks, buildings }));
  sim.car.vz = 4;
  run(sim, {}, 3);
  assert.equal(sim.stats.smashed, 0);
  assert.ok(sim.car.z < 10 - T.carCircleOffset - T.carRadius + 0.05, 'did not go inside');
});

test('a fast crash smashes through, and the floors above come down', () => {
  const blocks = []; const buildings = [];
  building(blocks, buildings, 0, 10, 2, 4, 'brick');
  const sim = quietSim(testWorld({ blocks, buildings }));
  sim.car.vz = 35;
  run(sim, { throttle: 1 }, 1);
  assert.ok(sim.stats.smashed >= 2, `smashed ${sim.stats.smashed}`);
  assert.ok(sim.car.z > 17, `drove through (z ${sim.car.z.toFixed(1)})`);
  assert.ok(sim.car.speed < 35, 'lost some speed doing it');
  const upper = blocks.filter((b) => b.floor > 0 && !b.alive);
  assert.ok(upper.length >= 3, 'blocks above the smashed ones fell');
});

test('taking out most of the ground floor brings the whole building down', () => {
  const blocks = []; const buildings = [];
  const bd = building(blocks, buildings, 0, 10, 3, 5, 'concrete');
  const sim = quietSim(testWorld({ blocks, buildings }));
  const ground = bd.blocks.map((i) => blocks[i]).filter((b) => b.floor === 0);
  for (let i = 0; i < 5; i++) breakBlock(sim, ground[i], 0, 0, 10);
  assert.ok(bd.collapsed, 'collapsed');
  assert.equal(blocks.filter((b) => b.alive).length, 0, 'every block is debris');
  assert.ok(sim.events.some((e) => e.type === 'collapse'));
  run(sim, {}, 8);
  assert.equal(sim.debris.length, 0, 'every storey landed (and burst into pieces)');
  assert.ok(blocks.every((b) => b.gone), 'no storey is left lying whole');
  const F = sim.frags;
  assert.equal(F.nAwake, 0, 'all the pieces settle and sleep');
  const tops = [];
  for (let s = 0; s < F.used; s++) if (F.state[s] === 2) tops.push(F.y[s] + F.ey[s]);
  assert.ok(tops.length > blocks.length * 3, `a storey breaks into several pieces (${tops.length} from ${blocks.length})`);
  const maxY = Math.max(...tops);
  assert.ok(maxY < 12, `rubble piles up but stays low (top ${maxY.toFixed(1)} m)`);
  assert.ok(maxY > 1.5, `pieces pile on each other instead of all lying flat (top ${maxY.toFixed(1)} m)`);
});

test('a hard landing on a roof crashes through it; a soft one parks on top', () => {
  const blocks = []; const buildings = [];
  building(blocks, buildings, 0, -3.5, 2, 2, 'brick'); // roof at y = 7, centred on the car
  const sim = quietSim(testWorld({ blocks, buildings }));
  sim.car.x = 0; sim.car.z = 0; sim.car.y = 9; sim.car.grounded = false; sim.car.vy = -3;
  run(sim, {}, 1);
  assert.ok(sim.car.grounded && Math.abs(sim.car.y - 7) < 0.01, `parked on the roof at ${sim.car.y}`);
  sim.car.y = 30; sim.car.grounded = false; sim.car.vy = -25;
  run(sim, {}, 2);
  assert.ok(sim.stats.smashed > 0 && sim.car.y < 7, 'smashed down through it');
});

test('traffic keeps to the road grid and turns at intersections', () => {
  const sim = createSim(createWorld(7), 11);
  const dirs0 = sim.traffic.map((t) => t.dir);
  for (let i = 0; i < 120 * 30; i++) {
    step(sim, {});
    if (i % 30 === 0) {
      for (const t of sim.traffic) assert.ok(onRoad(t.x, t.z), `car ${t.id} left the road at ${t.x.toFixed(1)},${t.z.toFixed(1)}`);
    }
  }
  const turned = sim.traffic.filter((t, i) => t.dir !== dirs0[i]).length;
  assert.ok(turned > 5, `${turned} cars changed direction`);
});

test('ramming a traffic car wrecks it and throws it; the Roadster keeps most of its speed', () => {
  const sim = quietSim(testWorld());
  const t = { id: 0, x: 0, y: 0, z: 20, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, roll: 0, wy: 0, wp: 0, wr: 0, dir: 1, speed: 0, cruise: 0, nextDir: 1, ix: 0, iz: 64, wrecked: false, settled: 0, grounded: true };
  sim.traffic.push(t);
  sim.car.vz = 30;
  run(sim, {}, 1.2);
  assert.ok(t.wrecked, 'wrecked');
  assert.ok(sim.stats.wrecked === 1 && sim.score >= 100);
  assert.ok(t.z > 30, 'knocked forward');
  assert.ok(sim.car.speed > 15, `car kept going at ${sim.car.speed.toFixed(1)}`);
});

test('a light tap on a traffic car does not wreck it', () => {
  const sim = quietSim(testWorld());
  const t = { id: 0, x: 0, y: 0, z: 6, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, roll: 0, wy: 0, wp: 0, wr: 0, dir: 1, speed: 0, cruise: 0, nextDir: 1, ix: 0, iz: 64, wrecked: false, settled: 0, grounded: true };
  sim.traffic.push(t);
  sim.car.vz = 2;
  run(sim, {}, 1);
  assert.equal(t.wrecked, false);
});

test('driving into rubble shoves it out of the way', () => {
  const blocks = [block(0, 0.7, 15, 0.7, 'crate')];
  const sim = quietSim(testWorld({ blocks }));
  breakBlock(sim, blocks[0], 0, 0, 0);
  run(sim, {}, 2);
  const F = sim.frags;
  assert.ok(blocks[0].gone && F.used >= 2, 'the crate broke into planks');
  assert.equal(F.nAwake, 0, 'the planks came to rest');
  const before = [];
  for (let s = 0; s < F.used; s++) before.push(F.z[s]);
  sim.car.vz = 20;
  run(sim, { throttle: 1 }, 1.2);
  let pushed = 0;
  for (let s = 0; s < F.used; s++) if (F.z[s] > before[s] + 3) pushed += 1;
  assert.ok(pushed >= Math.ceil(F.used / 2), `planks got shoved ahead (${pushed} of ${F.used})`);
});

test('a lamp post (thin, round) still falls whole; a storey hit by the car bursts on the spot', () => {
  const blocks = [block(0, 2, 15, 0.15, 'metal', { hy: 2, shape: 'cyl' }), block(6, 1.75, 15, 1.75, 'brick', { building: -1 })];
  const sim = quietSim(testWorld({ blocks }));
  breakBlock(sim, blocks[0], 0, 0, 5);
  breakBlock(sim, blocks[1], 0, 1, 20);
  assert.ok(!blocks[0].gone && sim.debris.includes(blocks[0]), 'lamp post flies as one piece');
  assert.ok(blocks[1].gone && sim.frags.nAwake >= 4, `storey burst (${sim.frags.nAwake} pieces)`);
});

test('rebuilding the city puts every block back', () => {
  const blocks = []; const buildings = [];
  const bd = building(blocks, buildings, 0, 10, 2, 3, 'brick');
  const sim = quietSim(testWorld({ blocks, buildings }));
  const before = blocks.map((b) => [b.x, b.y, b.z]);
  for (const b of blocks.filter((x) => x.floor === 0)) breakBlock(sim, b, 5, 3, 5);
  run(sim, {}, 3);
  rebuildWorld(sim);
  assert.deepEqual(blocks.map((b) => [b.x, b.y, b.z]), before);
  assert.ok(blocks.every((b) => b.alive) && !bd.collapsed && sim.debris.length === 0 && sim.broken.length === 0);
});

test('two players: each drives with their own input, they bump instead of overlapping, points go to whoever scored', () => {
  const blocks = [block(-3, 0.7, 14, 0.7, 'crate')];
  const sim = quietSim(testWorld({ blocks }));
  setPlayers(sim, 2);
  assert.equal(sim.cars.length, 2);
  const [a, b] = sim.cars;
  Object.assign(a, { x: -3, z: 0 });
  Object.assign(b, { x: 3, z: 0 });
  run(sim, [{ throttle: 1 }, {}], 2);
  assert.ok(a.speed > 15 && b.speed < 0.1, 'only player 1 moved');
  assert.ok(a.score > 0 && b.score === 0, 'player 1 smashed the crate and got the points');
  assert.equal(sim.score, a.score + b.score);
  // head-on
  Object.assign(a, { x: 0, z: 0, vx: 0, vz: 10, yaw: 0 });
  Object.assign(b, { x: 0, z: 8, vx: 0, vz: -10, yaw: Math.PI });
  run(sim, [{}, {}], 1);
  assert.ok(b.z - a.z > 2 * T.carRadius, 'they did not drive through each other');
  setPlayers(sim, 1);
  assert.equal(sim.cars.length, 1);
});

test('flying into a balloon pops it for points', () => {
  const sim = quietSim(testWorld());
  sim.world.balloonSpots = [{ x: 0, y: 30, z: 0 }];
  sim.balloons.push({ id: 0, x: 0, y: 30, z: 0, home: { x: 0, y: 30, z: 0 }, phase: 0, alive: true, respawn: 0 });
  const bl = sim.balloons[0];
  // balloons drift in a 40 m circle round their spot; at phase 0 that's 40 m along +x
  Object.assign(sim.car, { x: 40, y: 29, z: 0, grounded: false });
  step(sim, {});
  assert.equal(bl.alive, false);
  assert.ok(sim.stats.popped === 1 && sim.score >= 150);
});
