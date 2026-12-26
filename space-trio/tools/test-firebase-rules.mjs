#!/usr/bin/env node
// Checks the "spacetrio" block of the database rules against Firebase's own database emulator, using
// the writes the game makes (src/room.js, src/net/transport.js): opening a room, choosing ships,
// joysticks and the host's snapshots. Not part of check.mjs (it needs Java and firebase-tools); run
// it after changing space-trio/firebase-rules.json:
//
//   cp firebase-database.rules.json <dir>/rules.json
//   cd <dir> && npx firebase-tools emulators:start --only database --project demo-crawl
//        (with <dir>/firebase.json: { "database": { "rules": "rules.json" } })
//   node space-trio/tools/test-firebase-rules.mjs [http://127.0.0.1:9000]

import { SERVER_TIME, UP_J_MAX, encodeCloudState } from '../src/net/cloud.js';
import { DB_ROOT_PATH } from '../src/net/config.js';
import { newDeviceId, packStick } from '../src/crew.js';
import { ONLINE_FIELD, createGame, step } from '../src/sim.js';
import { pack } from '../src/snapshot.js';

const base = process.argv[2] || 'http://127.0.0.1:9000';
const ns = 'demo-crawl-default-rtdb';
const rooms = `${base}/${DB_ROOT_PATH}`;

async function call(method, path, body, admin = false) {
  const url = path.startsWith('http') ? path : `${rooms}/${path}.json`;
  const r = await fetch(`${url}${url.includes('?') ? '&' : '?'}ns=${ns}`, {
    method,
    headers: { 'content-type': 'application/json', ...(admin ? { authorization: 'Bearer owner' } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  await r.text();
  return r.status;
}
let fails = 0;
const expect = async (what, want, p) => {
  const status = await p;
  const ok = want === 'ok' ? status === 200 || status === 204 : status === 401 || status === 403;
  if (!ok) fails += 1;
  console.log(`${ok ? '✓' : '✗'} ${what}: ${status}`);
};

await call('DELETE', `${base}/spacetrio.json`, undefined, true);

const hostId = newDeviceId();
const guestId = newDeviceId();
const meta = { phase: 'lobby', hostColor: 'pink', hostId, updatedAt: Date.now() };
const profile = { name: 'Pilot' };

await expect('the host opens a room', 'ok', call('PUT', 'ABCD', { alive: SERVER_TIME, down: { meta } }));
await expect('a live room can’t be taken over', 'no', call('PUT', 'ABCD', { alive: SERVER_TIME, down: { meta: { ...meta, hostId: 'thief_123' } } }));
await expect('the heartbeat refreshes', 'ok', call('PUT', 'ABCD/alive', SERVER_TIME));
for (const phase of ['play', 'closed']) await expect(`the game goes to "${phase}"`, 'ok', call('PUT', 'ABCD/down/meta', { ...meta, phase, updatedAt: Date.now() }));
await expect('meta with an unknown field is refused', 'no', call('PUT', 'ABCD/down/meta', { ...meta, sneaky: 1 }));
await expect('a guest joins', 'ok', call('PUT', `ABCD/up/players/${guestId}`, { ...profile, joinedAt: Date.now() }));
await expect('a guest picks another ship', 'ok', call('PATCH', `ABCD/up/players/${guestId}`, { color: 'yellow' }));
await expect('a 40-letter name is refused', 'no', call('PATCH', `ABCD/up/players/${guestId}`, { name: 'x'.repeat(40) }));
await expect('the host mirrors the roster', 'ok', call('PUT', 'ABCD/down/roster', { [guestId]: { ...profile, color: 'yellow', joinedAt: 1, teamPref: 'auto', link: 'cloud', rttMs: null } }));
await expect('a guest moves its joystick', 'ok', call('PUT', `ABCD/up/inputs/${guestId}`, { seq: 7, j: packStick(-1, 0.5, true, 12) }));
await expect(`a message over ${UP_J_MAX} characters is refused`, 'no', call('PUT', `ABCD/up/inputs/${guestId}`, { seq: 8, j: 'x'.repeat(UP_J_MAX + 1) }));
await expect('a message with other fields is refused', 'no', call('PUT', `ABCD/up/inputs/${guestId}`, { seq: 8, j: '[]', mx: 1 }));

const game = createGame({ ...ONLINE_FIELD, planet: 4, seed: 2 });
for (let i = 0; i < 60 * 25; i++) step(game, null);
await expect('the host sends a busy game', 'ok', call('PUT', 'ABCD/state', await encodeCloudState(pack(game, { seq: 12, game: 1 }))));
await expect('the guest leaves', 'ok', call('DELETE', `ABCD/up/players/${guestId}`));
await expect('the host deletes the room', 'ok', call('DELETE', 'ABCD'));
await expect('writing outside spacetrio/rooms is refused', 'no', call('PUT', `${base}/spacetrio/other.json`, { a: 1 }));

console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
