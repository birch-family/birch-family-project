#!/usr/bin/env node
// Checks the "roadster" block of the database rules against Firebase's own database emulator, using
// the exact writes the party makes (src/net/transport.js): opening a room, the lobby meta, players
// joining and changing colour, their 20-a-second updates, the host's state and roster. Not part of
// check.mjs (it needs Java and firebase-tools); run it after changing open-roadster/firebase-rules.json:
//
//   cp firebase-database.rules.json <dir>/rules.json
//   cd <dir> && npx firebase-tools emulators:start --only database --project demo-crawl
//        (with <dir>/firebase.json: { "database": { "rules": "rules.json" } })
//   node open-roadster/tools/test-firebase-rules.mjs [http://127.0.0.1:9000]

import { SERVER_TIME, UP_J_MAX, encodeCloudState } from '../src/net/cloud.js';
import { DB_ROOT_PATH } from '../src/net/config.js';
import { generateClientId, MAX_PARTY, packPose } from '../src/party.js';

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

await call('DELETE', `${base}/roadster.json`, undefined, true);

const hostId = generateClientId();
const guestId = generateClientId();
const order = [hostId, ...Array.from({ length: MAX_PARTY - 1 }, () => generateClientId())].join(',');
const meta = { phase: 'lobby', order: '', hostName: 'Dad', hostColor: 'red', hostReady: false, hostId, updatedAt: Date.now() };

await expect('the host opens a room (server-time heartbeat + meta)', 'ok', call('PUT', 'ABCD', { alive: SERVER_TIME, down: { meta } }));
await expect('a live room can’t be taken over', 'no', call('PUT', 'ABCD', { alive: SERVER_TIME, down: { meta: { ...meta, hostId: 'thief_123' } } }));
await expect('the heartbeat refreshes', 'ok', call('PUT', 'ABCD/alive', SERVER_TIME));
await expect('host turns ready / changes colour', 'ok', call('PUT', 'ABCD/down/meta', { ...meta, hostReady: true, hostColor: 'blue', updatedAt: Date.now() }));
await expect('the party starts with six in the order', 'ok', call('PUT', 'ABCD/down/meta', { ...meta, phase: 'play', order, updatedAt: Date.now() }));
await expect('the host ends the party', 'ok', call('PUT', 'ABCD/down/meta', { ...meta, phase: 'closed', order, updatedAt: Date.now() }));
await expect('meta with an unknown field is refused', 'no', call('PUT', 'ABCD/down/meta', { ...meta, sneaky: 1 }));
await expect('a huge order is refused', 'no', call('PUT', 'ABCD/down/meta', { ...meta, order: 'x'.repeat(500) }));

const profile = { name: 'Kid', color: 'lime', ready: false };
await expect('a player joins', 'ok', call('PUT', `ABCD/up/players/${guestId}`, { ...profile, joinedAt: Date.now() }));
await expect('a player changes colour and says ready', 'ok', call('PATCH', `ABCD/up/players/${guestId}`, { color: 'purple', ready: true }));
await expect('a 40-letter name is refused', 'no', call('PATCH', `ABCD/up/players/${guestId}`, { name: 'x'.repeat(40) }));
await expect('the host mirrors the roster', 'ok', call('PUT', 'ABCD/down/roster', { [guestId]: { ...profile, joinedAt: 1, teamPref: 'auto', link: 'cloud', rttMs: null } }));

const update = JSON.stringify({ p: packPose({ x: 1, y: 2, z: 3, yaw: 0, pitch: 0, roll: 0, vx: 0, vy: 0, vz: 0, grounded: true, boost: 0, jet: 0 }), s: 120, b: [1, 455, 2.5, 1, 0], a: 3, f: [[1, 'Building down!', 500]] });
await expect('a player sends an update (pose, breaks, feats)', 'ok', call('PUT', `ABCD/up/inputs/${guestId}`, { seq: 7, j: update }));
await expect(`an update over ${UP_J_MAX} characters is refused`, 'no', call('PUT', `ABCD/up/inputs/${guestId}`, { seq: 8, j: 'x'.repeat(UP_J_MAX + 1) }));
await expect('an update with other fields is refused', 'no', call('PUT', `ABCD/up/inputs/${guestId}`, { seq: 8, j: '{}', mx: 1 }));

const state = await encodeCloudState({ seq: 12, ps: [[0, [1, 2, 3, 0, 0, 0, 0, 0, 0, 1, 0, 0], 100, []]], b: [], k: {} });
await expect('the host sends the state', 'ok', call('PUT', 'ABCD/state', state));
await expect('the player leaves', 'ok', call('DELETE', `ABCD/up/players/${guestId}`));
await expect('the host deletes the room', 'ok', call('DELETE', 'ABCD'));
await expect('writing outside roadster/rooms is refused', 'no', call('PUT', `${base}/roadster/other.json`, { a: 1 }));

console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
