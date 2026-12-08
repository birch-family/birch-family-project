import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, onRoad } from '../src/world.js';
import { createSim, step, setPlayers } from '../src/sim.js';
import { createMissions, updateMissions, cancelChallenge, saveData, CHALLENGES } from '../src/missions.js';

const world = createWorld(7);

function park(car, x, z) { Object.assign(car, { x, z, y: 0, vx: 0, vy: 0, vz: 0 }); }

test('every challenge pad is open ground with a known challenge', () => {
  for (const p of world.pads) {
    assert.ok(CHALLENGES[p.challenge], `unknown challenge ${p.challenge}`);
    assert.ok(!onRoad(p.x, p.z), 'pad is off the road');
    const inside = world.blocks.filter((b) => Math.abs(b.x - p.x) < b.hx + p.r && Math.abs(b.z - p.z) < b.hz + p.r);
    assert.equal(inside.length, 0, `${p.challenge} pad has ${inside.length} blocks on it`);
  }
  assert.equal(new Set(world.pads.map((p) => p.challenge)).size, Object.keys(CHALLENGES).length, 'every challenge has a pad');
});

test('collectibles are reachable: not buried inside anything', () => {
  assert.ok(world.collectibles.length >= 25, `${world.collectibles.length} collectibles`);
  for (const c of world.collectibles) {
    const buried = world.blocks.find((b) => Math.abs(b.x - c.x) < b.hx && Math.abs(b.y - c.y) < b.hy && Math.abs(b.z - c.z) < b.hz);
    assert.ok(!buried, `collectible ${c.id} at ${c.x.toFixed(0)},${c.y.toFixed(0)},${c.z.toFixed(0)} is inside a ${buried && buried.mat}`);
  }
});

test('driving onto a pad starts its challenge; reaching the goal in good time wins gold', () => {
  const sim = createSim(world, 2);
  const m = createMissions(world);
  const pad = world.pads.find((p) => p.challenge === 'traffic');
  park(sim.car, pad.x, pad.z);
  const ev = updateMissions(m, sim, 0.1);
  assert.ok(ev.some((e) => e.type === 'start' && e.id === 'traffic'));
  sim.stats.wrecked += 6;
  const done = updateMissions(m, sim, 1);
  const win = done.find((e) => e.type === 'complete');
  assert.ok(win && win.medal === 'gold' && win.points === 1000);
  assert.equal(m.medals.traffic, 'gold');
  assert.equal(m.active, null);
});

test('a slow finish is bronze; a worse medal never replaces a better one', () => {
  const sim = createSim(world, 2);
  const m = createMissions(world, { medals: { traffic: 'silver' } });
  const pad = world.pads.find((p) => p.challenge === 'traffic');
  park(sim.car, pad.x, pad.z);
  updateMissions(m, sim, 0.1);
  updateMissions(m, sim, 55); // 5 s left of 60
  sim.stats.wrecked += 6;
  const win = updateMissions(m, sim, 0.1).find((e) => e.type === 'complete');
  assert.equal(win.medal, 'bronze');
  assert.equal(win.newBest, false);
  assert.equal(m.medals.traffic, 'silver');
});

test('running out of time fails, and the pad does not restart until you drive off it', () => {
  const sim = createSim(world, 2);
  const m = createMissions(world);
  const pad = world.pads.find((p) => p.challenge === 'towers');
  park(sim.car, pad.x, pad.z);
  updateMissions(m, sim, 0.1);
  const ev = updateMissions(m, sim, 100);
  assert.ok(ev.some((e) => e.type === 'fail'));
  assert.equal(updateMissions(m, sim, 0.1).length, 0, 'still parked on the pad: no restart');
  park(sim.car, pad.x + 40, pad.z);
  updateMissions(m, sim, 0.1);
  park(sim.car, pad.x, pad.z);
  assert.ok(updateMissions(m, sim, 0.1).some((e) => e.type === 'start'), 'drove off and back on: starts again');
});

test('the tallest-tower challenge picks a standing tower and finishes when it collapses', () => {
  const sim = createSim(world, 2);
  const m = createMissions(world);
  const pad = world.pads.find((p) => p.challenge === 'tallest');
  park(sim.car, pad.x, pad.z);
  const start = updateMissions(m, sim, 0.1).find((e) => e.type === 'start');
  assert.ok(start.building >= 0);
  const bd = world.buildings[start.building];
  assert.ok(bd.blocks.length / bd.groundTotal >= 8, 'a tall one');
  bd.collapsed = true;
  assert.ok(updateMissions(m, sim, 0.1).some((e) => e.type === 'complete'));
  bd.collapsed = false;
});

test('collectibles are picked up by either player, once, and saved', () => {
  const sim = createSim(world, 2);
  setPlayers(sim, 2);
  const m = createMissions(world);
  const c = world.collectibles[0];
  Object.assign(sim.cars[1], { x: c.x, y: c.y - 0.6, z: c.z });
  const ev = updateMissions(m, sim, 0.1);
  const got = ev.find((e) => e.type === 'collect');
  assert.ok(got && got.player === 1 && got.found === 1);
  assert.equal(updateMissions(m, sim, 0.1).filter((e) => e.type === 'collect').length, 0, 'only once');
  const again = createMissions(world, JSON.parse(JSON.stringify(saveData(m))));
  assert.ok(again.found.has(c.id), 'remembered after saving');
});

test('cancelling a challenge stops it', () => {
  const sim = createSim(world, 2);
  const m = createMissions(world);
  const pad = world.pads[0];
  park(sim.car, pad.x, pad.z);
  updateMissions(m, sim, 0.1);
  cancelChallenge(m);
  assert.equal(m.active, null);
  step(sim, {});
});
