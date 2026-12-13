import test from 'node:test';
import assert from 'node:assert/strict';
import { createFragments, setFragmentLevel, shatter, stepFragments, clearFragments, restTop, countFragments } from '../src/fracture.js';

const flat = (blocks = []) => ({
  gravity: 22,
  groundAt: () => 0,
  forBlocksNear: (x, z, r, fn) => { for (const b of blocks) fn(b); },
  kickers: [],
});
const run = (F, env, secs, dt = 1 / 60) => { for (let t = 0; t < secs; t += dt) stepFragments(F, dt, env); };
const storey = (x = 0, z = 0, y = 1.75) => ({ x, y, z, hx: 1.75, hy: 1.75, hz: 1.75 });
const finite = (F) => {
  for (let s = 0; s < F.used; s++) for (const k of ['x', 'y', 'z', 'qx', 'qy', 'qz', 'qw']) if (!Number.isFinite(F[k][s])) return false;
  return true;
};

test('a storey breaks into as many pieces as the graphics level allows, inside its own box', () => {
  for (const perBlock of [6, 10, 16]) {
    const F = createFragments(500, 1);
    setFragmentLevel(F, { cap: 500, awake: 300, perBlock });
    const n = shatter(F, storey(), 'stone', 0x888888, 0, 0, 0, 0);
    assert.equal(n, perBlock);
    let vol = 0;
    for (let s = 0; s < F.used; s++) {
      assert.ok(Math.abs(F.x[s]) < 1.75 && Math.abs(F.z[s]) < 1.75 && F.y[s] > 0 && F.y[s] < 3.5, 'starts inside the block');
      vol += 8 * F.hx[s] * F.hy[s] * F.hz[s];
    }
    // mostly air: the rubble is a fraction of the block, not a solid cube's worth
    assert.ok(vol > 0.08 * 42.875 && vol < 0.4 * 42.875, `rubble volume ${vol.toFixed(1)} m³`);
  }
});

test('pieces fly with the hit, land, stop, and lie flat on a face on the ground', () => {
  const F = createFragments(200, 2);
  setFragmentLevel(F, { perBlock: 12, awake: 200 });
  shatter(F, storey(0, 0, 4), 'stone', 0x888888, 0, 2, 15, 15);
  run(F, flat(), 0.3);
  let ahead = 0;
  for (let s = 0; s < F.used; s++) if (F.z[s] > 2) ahead += 1;
  assert.ok(ahead >= 8, `pieces fly the way the car hit (${ahead} of 12 ahead)`);
  run(F, flat(), 8);
  assert.equal(F.nAwake, 0, 'all asleep');
  assert.ok(finite(F));
  for (let s = 0; s < F.used; s++) {
    const qx = F.qx[s], qy = F.qy[s], qz = F.qz[s], qw = F.qw[s];
    const up = [Math.abs(2 * (qx * qy + qz * qw)), Math.abs(1 - 2 * (qx * qx + qz * qz)), Math.abs(2 * (qy * qz - qx * qw))];
    assert.ok(Math.max(...up) > 0.99, `piece ${s} lies on a face (best axis ${Math.max(...up).toFixed(3)})`);
    assert.ok(F.y[s] - F.ey[s] > -0.05, `piece ${s} is not under the ground`);
  }
});

test('pieces pile on each other, and a falling block can find the top of the pile', () => {
  const F = createFragments(400, 3);
  setFragmentLevel(F, { perBlock: 16, awake: 400 });
  // like a collapse in the game: each storey comes down whole and bursts where it lands, on the
  // rubble of the ones below
  for (let k = 0; k < 6; k++) {
    const under = Math.max(0, restTop(F, 0, 0, 1.75));
    shatter(F, storey(0, 0, under + 1.75), 'stone', 0x888888, 0, 0, 0, 6);
    run(F, flat(), 2.5);
  }
  run(F, flat(), 4);
  const { moving, resting } = countFragments(F);
  assert.equal(moving, 0);
  assert.equal(resting, 96);
  const top = restTop(F, 0, 0, 2);
  assert.ok(top > 1.6, `a heap, not a flat layer (top ${top.toFixed(2)} m)`);
  assert.equal(restTop(F, 50, 50, 2), -Infinity);
});

test('walls stop pieces; they land on roofs', () => {
  const roof = { x: 0, y: 3, z: 6, hx: 3, hy: 3, hz: 1 }; // a wall 1 m thick at z = 5..7, 6 m tall
  const F = createFragments(100, 4);
  setFragmentLevel(F, { perBlock: 8 });
  shatter(F, { x: 0, y: 1, z: 0, hx: 0.8, hy: 0.8, hz: 0.8 }, 'stone', 0x888888, 0, 1, 20, 5);
  run(F, flat([roof]), 4);
  for (let s = 0; s < F.used; s++) assert.ok(F.z[s] < 5.2 || F.y[s] > 5.9, `piece ${s} went through the wall (z ${F.z[s].toFixed(2)})`);
  const top = { x: 0, y: 3, z: 0, hx: 3, hy: 3, hz: 3 }; // a 6 × 6 m building, roof at 6 m
  const G = createFragments(100, 5);
  setFragmentLevel(G, { perBlock: 6 });
  shatter(G, { x: 0, y: 8, z: 0, hx: 0.6, hy: 0.6, hz: 0.6 }, 'stone', 0x888888, 0, 0, 0, 0);
  run(G, flat([top]), 4);
  let onRoof = 0;
  for (let s = 0; s < G.used; s++) if (G.y[s] > 6) onRoof += 1;
  assert.ok(onRoof >= 4, `pieces dropped on a roof stay on it (${onRoof} of 6)`);
});

test('a car ploughs through a pile: pieces fly ahead, the car loses a little speed', () => {
  const F = createFragments(200, 6);
  setFragmentLevel(F, { perBlock: 12 });
  shatter(F, storey(0, 10), 'stone', 0x888888, 0, 0, 0, 0);
  const env = flat();
  run(F, env, 6);
  assert.equal(F.nAwake, 0);
  const car = { x: 0, z: 0, y: 0, h: 1.3, vx: 0, vz: 25, r: 1.05, mass: 2200, onKick(share) { this.vz *= 1 - Math.min(0.03, share); } };
  env.kickers = [car];
  for (let t = 0; t < 1; t += 1 / 60) { car.z += car.vz / 60; stepFragments(F, 1 / 60, env); }
  let ahead = 0;
  for (let s = 0; s < F.used; s++) if (F.z[s] > 14) ahead += 1;
  assert.ok(ahead >= 6, `pieces shoved ahead (${ahead} of 12)`);
  assert.ok(car.vz < 25 && car.vz > 18, `car slowed a little (${car.vz.toFixed(1)} m/s)`);
  assert.ok(finite(F));
});

test('limits: no more movers than allowed, and a full pool reuses the oldest resting pieces', () => {
  const F = createFragments(60, 7);
  setFragmentLevel(F, { cap: 40, awake: 20, perBlock: 10 });
  shatter(F, storey(), 'stone', 0x888888, 0, 0, 0, 0);
  shatter(F, storey(10), 'stone', 0x888888, 0, 0, 0, 0);
  shatter(F, storey(20), 'stone', 0x888888, 0, 0, 0, 0);
  assert.ok(F.nAwake <= 20, `${F.nAwake} moving`);
  run(F, flat(), 6);
  for (let k = 0; k < 6; k++) { shatter(F, storey(40 + k * 10), 'stone', 0x888888, 0, 0, 0, 0); run(F, flat(), 3); }
  assert.ok(F.used <= 40, 'stays inside its pool');
  const { resting } = countFragments(F);
  assert.ok(resting <= 40 && resting >= 30);
  // the newest pieces are the ones kept
  let newest = 0;
  for (let s = 0; s < F.used; s++) if (F.state[s] === 2 && F.x[s] > 75) newest += 1;
  assert.ok(newest >= 8, `latest block's pieces are there (${newest})`);
  clearFragments(F);
  assert.deepEqual(countFragments(F), { moving: 0, resting: 0 });
});

test('wood breaks into planks, metal into thin sheets', () => {
  const F = createFragments(100, 8);
  setFragmentLevel(F, { perBlock: 8 });
  shatter(F, storey(), 'wood', 0x996633, 0, 0, 0, 0);
  for (let s = 0; s < F.used; s++) {
    const h = [F.hx[s], F.hy[s], F.hz[s]].sort((a, b) => a - b);
    assert.ok(h[2] > h[0] * 2.5, 'a plank is long and thin');
  }
  const G = createFragments(100, 9);
  setFragmentLevel(G, { perBlock: 8 });
  shatter(G, storey(), 'metal', 0x999999, 0, 0, 0, 0);
  for (let s = 0; s < G.used; s++) {
    const h = [G.hx[s], G.hy[s], G.hz[s]].sort((a, b) => a - b);
    assert.ok(h[0] < 0.2 && h[1] >= 0.25, 'a sheet is thin');
  }
});
