import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAR_COLORS, MAX_PARTY, colorById, generateRoomCode, normalizeRoomCode, sanitizeName, buildJoinUrl, lobbyList,
  canStart, freeColor, slotsFromOrder, packPose, unpackPose, followPose, createOutbox, createRelay, applyRelayed,
  createFeats, newFeats,
} from '../src/party.js';
import { createWorld } from '../src/world.js';
import { createSim, step, addRemoteCar, applyRemoteBreak, breakBlock, spawnFor } from '../src/sim.js';

test('room codes: 4 letters/numbers, typed codes are cleaned up', () => {
  for (let i = 0; i < 50; i++) assert.match(generateRoomCode(), /^[A-Z2-9]{4}$/);
  assert.equal(normalizeRoomCode(' ab-c9x '), 'ABC9');
  assert.equal(normalizeRoomCode(null), '');
  assert.equal(sanitizeName('   Big   Dave the driver extraordinaire '), 'Big Dave the dri');
  assert.equal(sanitizeName('   ', 'Driver'), 'Driver');
});

test('the QR link opens this game in the right room', () => {
  assert.equal(buildJoinUrl({ origin: 'https://x.io', pathname: '/repo/open-roadster/index.html', roomCode: 'ab12' }), 'https://x.io/repo/open-roadster/?room=AB12');
  assert.equal(buildJoinUrl({ origin: 'http://h', pathname: '/open-roadster/', roomCode: 'QQQQ', demo: true }), 'http://h/open-roadster/?room=QQQQ&demo=1');
});

test('lobby: host first, then by join time; start needs 2+ and everyone ready', () => {
  const host = { id: 'h', name: 'Dad', color: 'red', ready: true };
  const roster = [{ id: 'b', joinedAt: 2, ready: true }, { id: 'a', joinedAt: 1, ready: false }, { id: 'h', joinedAt: 0 }];
  const list = lobbyList(host, roster);
  assert.deepEqual(list.map((p) => p.id), ['h', 'a', 'b']);
  assert.equal(list[0].host, true);
  assert.equal(canStart(list), false);
  list[1].ready = true;
  assert.equal(canStart(list), true);
  assert.equal(canStart([host]), false);
  const many = Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, joinedAt: i }));
  assert.equal(lobbyList(host, many).length, MAX_PARTY);
});

test('colours: a taken colour moves you to a free one', () => {
  assert.equal(freeColor('blue', ['red']), 'blue');
  assert.equal(freeColor('red', ['red']), 'blue');
  assert.equal(freeColor('nope', []), 'red');
  assert.equal(colorById('lime').hex, 0x5cc428);
  assert.equal(colorById('???').id, 'red');
  assert.equal(new Set(CAR_COLORS.map((c) => c.id)).size, CAR_COLORS.length);
  assert.ok(CAR_COLORS.length >= MAX_PARTY);
});

test('slots follow the published order', () => {
  const s = slotsFromOrder('h,a,b');
  assert.deepEqual([...s], [['h', 0], ['a', 1], ['b', 2]]);
  assert.equal(slotsFromOrder('').size, 0);
});

test('poses round-trip, and a remote car glides to where it was seen', () => {
  const car = { x: 10.123, y: 2, z: -5, yaw: 1.5, pitch: 0.1, roll: -0.2, vx: 10, vy: 0, vz: 0, grounded: true, boost: 0.5, jet: 0 };
  const p = unpackPose(packPose(car));
  assert.equal(p.x, 10.12);
  assert.equal(p.grounded, true);
  assert.equal(unpackPose([1, 2, 3]), null);
  assert.equal(unpackPose([1, 2, 3, 4, 5, 6, 7, 8, 9, 1, 0, NaN]), null);
  const remote = { x: 0, y: 2, z: -5, yaw: 1.5, pitch: 0, roll: 0 };
  p.age = 0;
  for (let i = 0; i < 60; i++) followPose(remote, p, 1 / 60);
  assert.ok(Math.abs(remote.x - 10.12) < 0.1, `x ${remote.x}`);
  // far away (a respawn): jumps straight there
  const far = { ...p, x: 500, age: 0 };
  followPose(remote, far, 1 / 60);
  assert.equal(remote.x, 500);
});

test('breaks: numbered, resent until acked, relayed once to everyone else', () => {
  const out = createOutbox();
  out.add([5, 1, 2, 3, 6, 1, 2, 3]);
  assert.deepEqual(out.unacked(), [1, 5, 1, 2, 3, 2, 6, 1, 2, 3]);
  const relay = createRelay();
  // the message arrives twice: the second time adds nothing
  assert.equal(relay.receive('g1', 1, out.unacked()).length, 2);
  assert.equal(relay.receive('g1', 1, out.unacked()).length, 0);
  out.ack(relay.gotFrom.get('g1'));
  assert.deepEqual(out.unacked(), []);
  relay.push(9, 0, 0, 0, 0); // the host's own
  // g2 hasn't confirmed anything: it gets all three; g1's own come back to it but it skips them
  const flat = relay.pending(['g1', 'g2']);
  assert.equal(flat.length, 18);
  const got = [];
  let g = applyRelayed(flat, 0, 2, (i) => got.push(i));
  assert.deepEqual(got, [5, 6, 9]);
  assert.equal(g, 3);
  const mine = [];
  applyRelayed(flat, 0, 1, (i) => mine.push(i));
  assert.deepEqual(mine, [9]);
  // repeats are ignored
  g = applyRelayed(flat, g, 2, () => assert.fail('applied twice'));
  relay.confirm('g1', 3);
  relay.confirm('g2', 3);
  assert.deepEqual(relay.pending(['g1', 'g2']), []);
});

test('feats: each shows once', () => {
  const f = createFeats(2);
  f.add('Building down!', 500);
  f.add('Star', 250);
  f.add('Medal', 900);
  assert.equal(f.list.length, 2);
  const a = newFeats(f.list, 0);
  assert.deepEqual(a.feats.map((x) => x[1]), ['Star', 'Medal']);
  assert.equal(newFeats(f.list, a.seen).feats.length, 0);
  assert.equal(newFeats('junk', 0).feats.length, 0);
});

test('sim: a remote car is never stepped, and up to six spawn apart', () => {
  const sim = createSim(createWorld(7), 1, 1);
  const r = addRemoteCar(sim);
  r.x = 1; r.z = 2;
  for (let i = 0; i < 30; i++) step(sim, [{ throttle: 1 }]);
  assert.equal(r.x, 1);
  assert.equal(r.z, 2);
  const spots = Array.from({ length: 6 }, (_, i) => spawnFor(sim.world, i));
  for (let i = 0; i < 6; i++) for (let k = i + 1; k < 6; k++) assert.ok(Math.hypot(spots[i].x - spots[k].x, spots[i].z - spots[k].z) > 4);
});

test('sim: only first-hand breaks are logged; a remote break scores nothing here but falls the same', () => {
  const a = createSim(createWorld(7), 1, 1);
  const b = createSim(createWorld(7), 1, 1);
  a.breakLog = [];
  b.breakLog = [];
  const bd = a.world.buildings.find((x) => x.blocks.length > 12);
  // knock out every ground block of one building on A (its collapse then cascades by itself)
  const ground = bd.blocks.map((i) => a.world.blocks[i]).filter((x) => x.floor === 0);
  let made = 0;
  for (const blk of ground) { if (blk.alive) made += 1; a.actor = 0; breakBlock(a, blk, 2, 1, 0); }
  assert.ok(bd.collapsed, 'building fell on A');
  assert.ok(made < ground.length, 'the collapse took the rest');
  assert.equal(a.breakLog.length, made * 4, 'only the hand-made breaks are logged');
  // B applies A's log: same building falls, B gets no points, logs nothing
  for (let i = 0; i < a.breakLog.length; i += 4) applyRemoteBreak(b, a.breakLog[i], a.breakLog[i + 1], a.breakLog[i + 2], a.breakLog[i + 3]);
  assert.ok(b.world.buildings[bd.id].collapsed, 'building fell on B');
  assert.equal(b.score, 0);
  assert.equal(b.stats.smashed, 0);
  assert.equal(b.breakLog.length, 0);
  const ev = b.events.find((e) => e.type === 'collapse');
  assert.ok(ev && ev.remote && ev.points === 0);
  const aliveA = a.world.blocks.filter((x) => x.alive).length;
  const aliveB = b.world.blocks.filter((x) => x.alive).length;
  assert.equal(aliveA, aliveB);
  assert.equal(applyRemoteBreak(b, ground[0].i, 0, 0, 0), false, 'already broken');
});
