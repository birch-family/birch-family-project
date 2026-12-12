#!/usr/bin/env node
// Checks nerf-gun-fight/firebase-rules.json against Firebase's own database emulator: rooms need a
// server-time heartbeat, a live room can't be overwritten, every value has a size and shape, and
// only stale rooms can be listed (so a starting TV can clear them). Not part of check.mjs (it needs
// Java and firebase-tools); run it after changing the rules:
//
//   node nerf-gun-fight/tools/firebase-rules.mjs <dir>/rules.json    (both apps' rules, combined)
//   cd <dir> && npx firebase-tools emulators:start --only database --project demo-crawl
//        (with <dir>/firebase.json: { "database": { "rules": "rules.json" } })
//   node nerf-gun-fight/tools/test-firebase-rules.mjs [http://127.0.0.1:9000]

import { STALE_MS, STATE_Z_MAX, EVENT_J_MAX, SERVER_TIME } from '../js/net-cloud.js';

const base = process.argv[2] || 'http://127.0.0.1:9000';
const ns = 'demo-crawl-default-rtdb';
const rooms = `${base}/nerf/rooms`;

async function call(who, method, path, body) {
  const admin = who === 'admin' ? { authorization: 'Bearer owner' } : {};
  const url = `${path.startsWith('http') ? path : `${rooms}/${path}.json`}`;
  const r = await fetch(`${url}${url.includes('?') ? '&' : '?'}ns=${ns}`, {
    method,
    headers: { 'content-type': 'application/json', ...admin },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json };
}

let fails = 0;
const expect = async (what, want, p) => {
  const { status } = await p;
  const ok = want === 'ok' ? status === 200 || status === 204 : status === 401 || status === 403;
  if (!ok) fails += 1;
  console.log(`${ok ? '✓' : '✗'} ${what}: ${status}`);
};
const check = (what, cond) => {
  if (!cond) fails += 1;
  console.log(`${cond ? '✓' : '✗'} ${what}`);
};

const meta = { hostId: 'host_abc123', mode: 'squad', map: 'livingroom', diff: 'normal', fillBots: true, phase: 'lobby', updatedAt: Date.now() };
const player = { name: 'Kid', color: '#0095ff', teamPref: 'auto', ready: false, joinedAt: Date.now() };
const input = { mx: 0.5, my: -0.5, ang: 1.2, fire: true, tap: 3, dash: 1, bomb: 0, reload: 0, swap: -1, seq: 9, bombX: 100, bombY: 200 };
const ice = { candidate: 'candidate:1 1 udp 2122260223 192.168.1.2 50000 typ host', sdpMid: '0', sdpMLineIndex: 0, usernameFragment: 'abcd' };

await call('admin', 'DELETE', `${base}/nerf.json`);

// Opening a room
await expect('a room needs a heartbeat to be created', 'no', call(null, 'PUT', 'ROOM', { down: { meta } }));
await expect('a TV opens a room (server-time heartbeat + meta)', 'ok', call(null, 'PUT', 'ROOM', { alive: SERVER_TIME, down: { meta } }));
await expect('a lowercase room code is refused', 'no', call(null, 'PUT', 'room', { alive: SERVER_TIME, down: { meta } }));
await expect('a 5-letter room code is refused', 'no', call(null, 'PUT', 'ROOMS', { alive: SERVER_TIME, down: { meta } }));
await expect('a live room can’t be overwritten whole', 'no', call(null, 'PUT', 'ROOM', { alive: SERVER_TIME, down: { meta: { ...meta, hostId: 'thief' } } }));
await expect('the heartbeat refreshes with server time', 'ok', call(null, 'PATCH', 'ROOM', { alive: SERVER_TIME }));
await expect('a heartbeat can’t be backdated', 'no', call(null, 'PUT', 'ROOM/alive', Date.now() - 3 * 3600e3));
await expect('the heartbeat can’t be removed', 'no', call(null, 'DELETE', 'ROOM/alive'));
await expect('meta can be republished', 'ok', call(null, 'PUT', 'ROOM/down/meta', { ...meta, phase: 'playing' }));
await expect('meta can’t carry extra fields', 'no', call(null, 'PUT', 'ROOM/down/meta', { ...meta, junk: 'x' }));
await expect('nothing else goes in a room', 'no', call(null, 'PUT', 'ROOM/junk', 1));
await expect('nothing else goes in down', 'no', call(null, 'PUT', 'ROOM/down/junk', 1));
await expect('a child can’t create a room on its own', 'no', call(null, 'PUT', 'NEWR/down/meta', meta));

// Phones
await expect('a phone joins', 'ok', call(null, 'PUT', 'ROOM/up/players/p_abc123', player));
await expect('a player name longer than 18 is refused', 'no', call(null, 'PUT', 'ROOM/up/players/p_abc123', { ...player, name: 'x'.repeat(19) }));
await expect('a player can’t carry extra fields', 'no', call(null, 'PUT', 'ROOM/up/players/p_abc123', { ...player, blob: 'x' }));
await expect('a phone marks itself ready', 'ok', call(null, 'PATCH', 'ROOM/up/players/p_abc123', { ready: true }));
await expect('a phone sends input', 'ok', call(null, 'PUT', 'ROOM/up/inputs/p_abc123', input));
await expect('input can’t carry extra fields', 'no', call(null, 'PUT', 'ROOM/up/inputs/p_abc123', { ...input, blob: 'x'.repeat(1000) }));
await expect('a phone answers WebRTC', 'ok', call(null, 'PUT', 'ROOM/up/rtc/p_abc123/answer', { type: 'answer', sdp: 'v=0', t: Date.now() }));
await expect('a phone sends an ICE candidate', 'ok', call(null, 'PUT', 'ROOM/up/rtc/p_abc123/ice/c1', ice));
await expect('an oversized SDP is refused', 'no', call(null, 'PUT', 'ROOM/up/rtc/p_abc123/answer', { type: 'answer', sdp: 'x'.repeat(20001) }));
await expect('an odd ICE key is refused', 'no', call(null, 'PUT', 'ROOM/up/rtc/p_abc123/ice/zz', ice));
await expect('nothing else goes in up', 'no', call(null, 'PUT', 'ROOM/up/junk', 1));
await expect('a phone leaves', 'ok', call(null, 'DELETE', 'ROOM/up/players/p_abc123'));

// TV mirrors
await expect('the TV sends deflated state', 'ok', call(null, 'PUT', 'ROOM/state', { q: 5, z: 'abc' }));
await expect('the TV sends plain state', 'ok', call(null, 'PUT', 'ROOM/state', { q: 6, j: '{}' }));
await expect(`state text over ${STATE_Z_MAX} is refused`, 'no', call(null, 'PUT', 'ROOM/state', { q: 7, z: 'x'.repeat(STATE_Z_MAX + 1) }));
await expect('state needs a sequence number', 'no', call(null, 'PUT', 'ROOM/state', { z: 'abc' }));
await expect('state can’t carry extra fields', 'no', call(null, 'PUT', 'ROOM/state', { q: 1, z: 'a', blob: 'b' }));
await expect('the TV clears state when no phone needs it', 'ok', call(null, 'DELETE', 'ROOM/state'));
await expect('the TV sends an event', 'ok', call(null, 'PUT', 'ROOM/down/events/e3', { id: 3, t: Date.now(), j: '{"type":"banner"}' }));
await expect('only eight event slots', 'no', call(null, 'PUT', 'ROOM/down/events/e8', { id: 3, t: 1, j: '{}' }));
await expect(`event text over ${EVENT_J_MAX} is refused`, 'no', call(null, 'PUT', 'ROOM/down/events/e1', { id: 1, t: 1, j: 'x'.repeat(EVENT_J_MAX + 1) }));
await expect('the TV mirrors the roster', 'ok', call(null, 'PUT', 'ROOM/down/roster', { p_abc123: { ...player, link: 'cloud', rttMs: 12 } }));
await expect('roster entries can’t carry extra fields', 'no', call(null, 'PUT', 'ROOM/down/roster', { p_abc123: { ...player, blob: 'x' } }));
await expect('the TV sends a WebRTC offer', 'ok', call(null, 'PUT', 'ROOM/down/rtc/p_abc123/offer', { type: 'offer', sdp: 'v=0', t: Date.now() }));
await expect('the TV sends an ICE candidate', 'ok', call(null, 'PUT', 'ROOM/down/rtc/p_abc123/ice/c2', ice));

// Reading
await expect('anyone with the code reads a room', 'ok', call(null, 'GET', 'ROOM'));
await expect('nobody lists every room', 'no', call(null, 'GET', `${rooms}.json`));
await expect('nobody lists every room (shallow)', 'no', call(null, 'GET', `${rooms}.json?shallow=true`));
await expect('nobody lists rooms with a query either', 'no', call(null, 'GET', `${rooms}.json?orderBy=%22alive%22&endAt=${Date.now() - STALE_MS - 60e3}&limitToFirst=10`));

// Stale rooms: set up by the admin with an old heartbeat (and one from before heartbeats existed)
await call('admin', 'PUT', 'OLD1', { alive: Date.now() - STALE_MS - 3600e3, down: { meta }, up: { players: { p_ghost1: player } } });
await call('admin', 'PUT', 'OLD2', { down: { meta } });
await expect('a room just under 2 hours old still can’t be overwritten', 'no', (async () => {
  await call('admin', 'PUT', 'NEAR/alive', Date.now() - STALE_MS + 60e3);
  await call('admin', 'PUT', 'NEAR/down/meta', meta);
  return call(null, 'PUT', 'NEAR', { alive: SERVER_TIME, down: { meta } });
})());
await expect('a room from before heartbeats can be reopened', 'ok', call(null, 'PUT', 'OLD2', { alive: SERVER_TIME, down: { meta } }));
await expect('a stale room can be reopened whole (ghost players gone)', 'ok', call(null, 'PUT', 'OLD1', { alive: SERVER_TIME, down: { meta } }));
const reopened = await call(null, 'GET', 'OLD1/up');
check('the reopened room has no ghost players', reopened.json === null);
await expect('a TV deletes a room it remembers opening', 'ok', call(null, 'DELETE', 'OLD2'));
await expect('the heartbeat field is readable (to confirm a remembered room is still ours)', 'ok', call(null, 'GET', 'OLD1/down/meta/hostId'));
await expect('a TV deletes its room when it closes', 'ok', call(null, 'DELETE', 'ROOM'));

console.log(fails ? `\n${fails} check(s) failed` : '\nAll rules checks passed');
process.exitCode = fails ? 1 : 0;
