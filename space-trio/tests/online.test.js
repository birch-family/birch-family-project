import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanCode, giveShips, joinUrl, newDeviceId, newRoomCode, packStick, readStick } from '../src/crew.js';
import { ONLINE_FIELD, STEP, createGame, resizeGame, step, tilt } from '../src/sim.js';
import { createMirror, pack } from '../src/snapshot.js';
import { explain } from '../src/room.js';
import { STALE_MS, STATE_J_MAX, STATE_Z_MAX, UP_J_MAX } from '../src/net/cloud.js';
import { DB_ROOT_PATH } from '../src/net/config.js';
import { combinedRules } from '../../nerf-gun-fight/tools/firebase-rules.mjs';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const own = read('../firebase-rules.json').rules;

test('codes and links', () => {
  for (let i = 0; i < 50; i++) {
    assert.match(newRoomCode(), /^[A-HJ-NP-Z2-9]{4}$/);
    assert.match(newDeviceId(), /^[a-zA-Z0-9_-]{3,32}$/);
  }
  assert.equal(cleanCode(' ab-c2x '), 'ABC2');
  assert.equal(joinUrl('https://x.test/space-trio/index.html?room=OLD1&demo=1#a', 'ABCD'), 'https://x.test/space-trio/?room=ABCD&demo=1');
});

test('everyone gets the ship they asked for, or the next free one; a fourth device watches', () => {
  const host = { id: 'h', color: 'pink' };
  assert.deepEqual(giveShips(host, []), ['h', null, null]);
  assert.deepEqual(giveShips(host, [{ id: 'a', joinedAt: 1 }, { id: 'b', color: 'blue', joinedAt: 2 }]), ['h', 'b', 'a']);
  assert.deepEqual(giveShips({ id: 'h', color: 'yellow' }, [{ id: 'a', color: 'yellow', joinedAt: 1 }]), ['a', null, 'h']);
  assert.deepEqual(giveShips(host, ['a', 'b', 'c'].map((id, i) => ({ id, joinedAt: i }))), ['h', 'a', 'b']);
});

test('joystick messages survive the trip, and junk is ignored', () => {
  assert.deepEqual(readStick(packStick(-0.5, 1, true, 3)), { x: -0.5, y: 1, held: true, presses: 3, bombs: 0 });
  assert.equal(readStick(packStick(0, 0, true, 3, 2)).bombs, 2);
  assert.equal(readStick('[0,0,1,3]').bombs, 0, 'a device still on the version before bombs');
  assert.equal(readStick(packStick(99, -99, false, 0)).x, 1);
  for (const junk of ['', '{}', '[1]', '["a",0,0,0]', null, undefined]) assert.equal(readStick(junk), null);
  assert.ok(packStick(-1, -1, true, 99999).length <= UP_J_MAX);
});

function playedGame(seconds, planet = 4) {
  const s = createGame({ ...ONLINE_FIELD, seed: 3, planet });
  for (let i = 0; i < seconds / STEP; i++) step(s, null);
  return s;
}

test('a guest sees the same game', () => {
  const s = playedGame(20);
  const mirror = createMirror(ONLINE_FIELD);
  const wire = JSON.parse(JSON.stringify(pack(s, { seq: 1, game: 1, events: [{ n: 0, type: 'pop', x: 5, y: 6, who: 1, size: 1.2 }] })));
  assert.ok(mirror.push(wire, 1000));
  const seen = mirror.show(1100, 0.016, -1, null);
  assert.equal(seen.phase, s.phase);
  assert.equal(seen.foes.length, s.foes.length);
  seen.foes.forEach((f, i) => {
    assert.equal(f.kind, s.foes[i].kind);
    assert.equal(!!f.ahead, !!s.foes[i].ahead);
    assert.ok(Math.abs(f.x - s.foes[i].x) <= 1);
    assert.ok(Math.abs(tilt(f) - tilt(s.foes[i])) < 0.01, `${f.kind} turned ${tilt(f)}`);
  });
  assert.deepEqual(seen.ships.map((o) => o.stars), s.ships.map((o) => o.stars));
  assert.equal(seen.events.length, 1);
  assert.ok(!mirror.push(wire, 1010), 'the same one twice is ignored');
  mirror.push({ ...wire, seq: 2 }, 1050);
  assert.equal(seen.events.length, 1, 'an event sent twice happens once');
});

test('a frame older than the snapshot it draws does not send ships flying off', () => {
  const s = playedGame(5);
  const mirror = createMirror(ONLINE_FIELD);
  for (let i = 0; i < 60; i++) {
    s.ships[1].x = 200 + i * 6;
    mirror.push(JSON.parse(JSON.stringify(pack(s, { seq: i, game: 1 }))), 1000 + i * 50);
    const seen = mirror.show(1000 + i * 50 - 80, 0.016, -1, null);
    for (const o of seen.ships) assert.ok(o.x > -50 && o.x < 900, `ship at ${o.x}`);
  }
});

test('a guest sees who has a bomb, bombs in flight, and what blew up', () => {
  const s = createGame({ ...ONLINE_FIELD, seed: 4 });
  s.ships[1].bomb = true;
  s.bombs.push({ id: 900, x: 300, y: 400, who: 2, left: 100, dead: false });
  s.pickups.push({ id: 901, kind: 'bomb', x: 100, y: 200, t: 0, dead: false });
  const mirror = createMirror(ONLINE_FIELD);
  const events = [{ n: 0, type: 'boom', x: 5, y: 6, who: 2, size: 2.2, kind: '', look: 0 }, { n: 1, type: 'pop', x: 7, y: 8, who: 1, size: 1, kind: 'worm', look: 2 }];
  mirror.push(JSON.parse(JSON.stringify(pack(s, { seq: 1, game: 1, events }))), 1000);
  const view = mirror.show(1100, 0.016, -1, null);
  assert.deepEqual(view.ships.map((o) => o.bomb), [false, true, false]);
  assert.deepEqual([view.bombs.length, view.bombs[0].x, view.bombs[0].who], [1, 300, 2]);
  assert.ok(view.pickups.some((p) => p.kind === 'bomb'));
  assert.deepEqual(view.events.map((e) => [e.type, e.kind, e.look]), [['boom', '', 0], ['pop', 'worm', 2]]);
  // when the host leaves, the page fits this same game to the screen again
  resizeGame(view, 700, 900, 0, 0);
});

test('your own ship answers the joystick before the host does', () => {
  const s = playedGame(1);
  const mirror = createMirror(ONLINE_FIELD);
  mirror.push(JSON.parse(JSON.stringify(pack(s, { seq: 0, game: 1 }))), 0);
  const from = mirror.show(0, 0.016, 0, { x: 0, y: 0 }).ships[0].x;
  for (let i = 1; i < 8; i++) mirror.show(i * 16, 0.016, 0, { x: 1, y: 0 });
  assert.ok(mirror.view.ships[0].x > from + 5);
});

test('the busiest moment of the game fits the database’s size limit', () => {
  let longest = 0;
  for (const planet of [3, 4]) {
    const s = createGame({ ...ONLINE_FIELD, seed: 8, planet });
    for (let i = 0; i < 60 * 90; i++) {
      step(s, null);
      s.events.length = 0;
      if (i % 30 === 0) longest = Math.max(longest, JSON.stringify(pack(s, { seq: 99999, game: 9 })).length);
    }
  }
  assert.ok(longest > 500 && longest < STATE_J_MAX / 2, `${longest}`);
});

test('size limits match the database rules, and the root rule set is up to date', () => {
  assert.equal(DB_ROOT_PATH, 'spacetrio/rooms');
  const room = own.spacetrio.rooms.$roomId;
  assert.match(room.up.inputs.$playerId.j['.validate'], new RegExp(`length <= ${UP_J_MAX}\\b`));
  assert.match(room.state.z['.validate'], new RegExp(`length <= ${STATE_Z_MAX}\\b`));
  assert.match(room.state.j['.validate'], new RegExp(`length <= ${STATE_J_MAX}\\b`));
  assert.match(room['.write'], new RegExp(`now - ${STALE_MS}\\b`));
  const committed = read('../../firebase-database.rules.json');
  assert.deepEqual(committed, combinedRules(), 'run: node nerf-gun-fight/tools/firebase-rules.mjs firebase-database.rules.json');
  assert.deepEqual(committed.rules.spacetrio, own.spacetrio);
});

test('problems are explained in plain words', () => {
  assert.match(explain(new Error('Firebase HTTP 401')), /grown-up/);
  assert.match(explain(new Error('Room ABCD was not found')), /No game with that code/);
  assert.match(explain(new TypeError('Failed to fetch')), /Wi-Fi/);
});
