import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  STATE_Z_MAX,
  STATE_J_MAX,
  EVENT_J_MAX,
  STALE_MS,
  REMEMBER_ROOMS,
  silentUrl,
  needsCloud,
  shouldAcceptCloudInput,
  isStaleSeq,
  encodeCloudState,
  decodeCloudState,
  encodeCloudEvent,
  decodeCloudEvent,
  rememberRoom,
  roomsToClear,
  roomIsOurs,
} from '../js/net-cloud.js';
import { packWorldSnapshot } from '../js/net-protocol.js';
import { createClientTransport } from '../js/net-transport.js';

const here = dirname(fileURLToPath(import.meta.url));
const rules = JSON.parse(readFileSync(join(here, '..', 'firebase-rules.json'), 'utf8')).rules.nerf.rooms.$roomId;

// A crowded match: 12 fighters, 120 darts in the air, 48 on the floor, bombs, pickups, boxes.
function crowdedGame() {
  const fighter = (i) => ({
    id: `fighter-${i}`, name: `Player${i}`, team: i % 2 ? 'orange' : 'blue', color: '#ff6b00', isHuman: i < 6, isBoss: false,
    alive: true, x: 100 + i * 37.3, y: 200 + i * 11.7, vx: 120, vy: -40, angle: 0.555 + i,
    hp: 88.2, maxHp: 100, shield: 20, maxShield: 50, activeSlot: i % 3,
    currentWeapon: { mag: 60, reserve: 140 }, isReloading: i % 4 === 0, reloadTimer: 0.4, reloadDuration: 1,
    dashCooldown: 0.4, bombCooldown: 2.1, overdriveTimer: 0, invulnTimer: 0, hitFlashTimer: 0.1,
    recoilOffset: 1.2, barrelSpin: 0.5, walkPhase: 1.2, respawnTimer: 0, tags: 3, deaths: 2, damageDealt: 412.4, dartsScavenged: 5, streak: 1,
  });
  return {
    time: 92.345, state: 'playing', selectedMode: 'squad', selectedMap: 'livingroom', matchTimer: 57.8,
    blueScore: 9, orangeScore: 11, scoreLimit: 15, waveNumber: 1, zones: [],
    fighters: Array.from({ length: 12 }, (_, i) => fighter(i)),
    darts: Array.from({ length: 120 }, (_, i) => ({ x: i * 13.37, y: i * 7.77, vx: 900, vy: -300, angle: i / 10, radius: 4, length: 18, color: '#ff6b00', tipColor: '#111111' })),
    floorDarts: Array.from({ length: 60 }, (_, i) => ({ x: i * 40, y: i * 22, angle: i / 7, color: '#0095ff', tipColor: '#111111' })),
    bombs: [{ x: 300, y: 400, progress: 0.5 }],
    pickups: Array.from({ length: 4 }, (_, i) => ({ x: i * 200, y: 300, type: 'ammo', label: 'AMMO', color: '#22c55e' })),
    obstacles: Array.from({ length: 30 }, (_, i) => ({ type: 'box', x: i * 80, y: 600, hp: 40, maxHp: 60 })),
  };
}

test('writes ask Firebase not to echo the data back', () => {
  assert.equal(silentUrl('https://x.firebaseio.com/a.json'), 'https://x.firebaseio.com/a.json?print=silent');
  assert.equal(silentUrl('https://x.firebaseio.com/a.json?ns=n'), 'https://x.firebaseio.com/a.json?ns=n&print=silent');
});

test('cloud state round-trips deflated, much smaller than the JSON, and under the rules cap', async () => {
  const snap = packWorldSnapshot(crowdedGame(), 42);
  const json = JSON.stringify(snap);
  const node = await encodeCloudState(snap);
  assert.equal(node.q, 42);
  assert.equal(typeof node.z, 'string');
  assert.ok(node.z.length < json.length * 0.5, `deflated ${node.z.length} vs JSON ${json.length}`);
  assert.ok(node.z.length <= STATE_Z_MAX);
  assert.ok(json.length <= STATE_J_MAX, `a crowded snapshot (${json.length}) fits the plain cap too`);
  assert.deepEqual(await decodeCloudState(node), snap);
});

test('cloud state falls back to plain JSON where CompressionStream is missing', async () => {
  const saved = globalThis.CompressionStream;
  try {
    globalThis.CompressionStream = undefined;
    const snap = { seq: 3, t: 1, f: [] };
    const node = await encodeCloudState(snap);
    assert.deepEqual(node, { q: 3, j: JSON.stringify(snap) });
    assert.deepEqual(await decodeCloudState(node), snap);
  } finally {
    globalThis.CompressionStream = saved;
  }
});

test('unreadable cloud state decodes to null instead of throwing', async () => {
  assert.equal(await decodeCloudState(null), null);
  assert.equal(await decodeCloudState({ q: 1, z: 'not base64 deflate!!' }), null);
  assert.equal(await decodeCloudState({ q: 1, j: '{broken' }), null);
  assert.equal(await decodeCloudState({ q: 1 }), null);
});

test('events round-trip as capped JSON text', () => {
  const evt = { type: 'banner', text: 'WAVE 3', id: 7, t: 1000 };
  const node = encodeCloudEvent(evt);
  assert.deepEqual(node, { id: 7, t: 1000, j: JSON.stringify(evt) });
  assert.deepEqual(decodeCloudEvent(node), evt);
  assert.equal(encodeCloudEvent({ type: 'x', text: 'y'.repeat(EVENT_J_MAX) }), null);
  assert.equal(decodeCloudEvent({ j: '{nope' }), null);
  assert.equal(decodeCloudEvent({ type: 'old-format-event' }), null);
});

test('a match-end event with a full standings table fits the event cap', () => {
  const standings = Array.from({ length: 12 }, (_, i) => ({ id: `fighter-${i}`, name: `Player${i}`, team: 'blue', color: '#0095ff', isHuman: true, tags: 12, deaths: 4, damage: 1234, scavenged: 9, streak: 5 }));
  const evt = { type: 'matchEnd', result: { title: 'BLUE SQUAD WINS!', winningTeam: 'blue', blueScore: 15, orangeScore: 12, waveNumber: 1, standings }, potgAttacker: 'Player3', potgBadge: 'PLAY OF THE GAME', id: 99, t: Date.now() };
  assert.ok(encodeCloudEvent(evt), `matchEnd is ${JSON.stringify(evt).length} chars`);
});

test('the TV mirrors to Firebase only while some joined phone lacks an open P2P link', () => {
  const open = { link: 'p2p', gameCh: { readyState: 'open' } };
  const peers = new Map([['a', open], ['b', open]]);
  assert.equal(needsCloud(['a', 'b'], peers), false);
  assert.equal(needsCloud([], peers), false);
  assert.equal(needsCloud(['a', 'c'], peers), true, 'c has no peer yet');
  peers.set('b', { link: 'cloud', gameCh: { readyState: 'open' } });
  assert.equal(needsCloud(['a', 'b'], peers), true);
  peers.set('b', { link: 'p2p', gameCh: { readyState: 'closing' } });
  assert.equal(needsCloud(['a', 'b'], peers), true);
  assert.equal(needsCloud(['a', 'b'], peers, new Set(['b'])), false, 'kicked players do not count');
});

test('older cloud states are dropped, but a TV restart (much lower seq) is accepted', () => {
  assert.equal(isStaleSeq(5, NaN), false);
  assert.equal(isStaleSeq(11, 10), false);
  assert.equal(isStaleSeq(10, 10), true);
  assert.equal(isStaleSeq(9, 10), true);
  assert.equal(isStaleSeq(1, 5000), false);
});

test('a TV remembers its own rooms and clears the others it opened', () => {
  let list = [];
  for (let i = 0; i < REMEMBER_ROOMS + 3; i += 1) list = rememberRoom(list, { code: `R00${i}`.slice(-4), hostId: `host_${i}` });
  assert.equal(list.length, REMEMBER_ROOMS);
  assert.equal(list[0].hostId, `host_${REMEMBER_ROOMS + 2}`, 'newest first');
  list = rememberRoom(list, { code: list[3].code, hostId: 'host_again' });
  assert.equal(list.filter((r) => r.code === list[0].code).length, 1, 'no duplicate codes');
  assert.deepEqual(rememberRoom('garbage', { code: 'ABCD', hostId: 'h' }), [{ code: 'ABCD', hostId: 'h' }]);
  assert.deepEqual(roomsToClear([{ code: 'ABCD', hostId: 'h1' }, { code: 'WXYZ', hostId: 'h2' }], 'ABCD'), [{ code: 'WXYZ', hostId: 'h2' }]);
  assert.equal(roomIsOurs('h2', { code: 'WXYZ', hostId: 'h2' }), true);
  assert.equal(roomIsOurs('someone-else', { code: 'WXYZ', hostId: 'h2' }), false, 'a reused code is left alone');
  assert.equal(roomIsOurs(null, { code: 'WXYZ', hostId: 'h2' }), false, 'already gone');
});

test('size caps and the stale age match firebase-rules.json', () => {
  assert.match(rules.state.z['.validate'], new RegExp(`length <= ${STATE_Z_MAX}\\b`));
  assert.match(rules.state.j['.validate'], new RegExp(`length <= ${STATE_J_MAX}\\b`));
  assert.match(rules.down.events.$slot.j['.validate'], new RegExp(`length <= ${EVENT_J_MAX}\\b`));
  assert.match(rules['.write'], new RegExp(`now - ${STALE_MS}\\b`));
  assert.match(rules['.validate'], /hasChildren\(\['alive'\]\)/);
});

test('host only suppresses cloud fallback inputs while P2P is actively delivering inputs', () => {
  assert.equal(shouldAcceptCloudInput(null, 5000), true);
  assert.equal(shouldAcceptCloudInput({ link: 'cloud', lastP2pInputAt: 4900 }, 5000), true);
  // P2P channel marked open on host, but no P2P input has ever arrived (e.g. Safari ondatachannel mismatch)
  assert.equal(shouldAcceptCloudInput({ link: 'p2p', lastP2pInputAt: 0 }, 5000), true);
  // Active P2P inputs arriving -> suppress stale cloud mirror
  assert.equal(shouldAcceptCloudInput({ link: 'p2p', lastP2pInputAt: 4500 }, 5000), false);
  // P2P inputs stalled past freshness window -> accept cloud fallback again
  assert.equal(shouldAcceptCloudInput({ link: 'p2p', lastP2pInputAt: 3000 }, 5000), true);
});

test('Safari/WebKit already-open ondatachannel upgrades client to P2P and sends inputs over gameCh', async () => {
  const saved = {
    fetch: globalThis.fetch,
    EventSource: globalThis.EventSource,
    RTCPeerConnection: globalThis.RTCPeerConnection,
    RTCSessionDescription: globalThis.RTCSessionDescription,
    document: globalThis.document,
  };
  const streams = new Map();
  let lastPc = null;
  const fetchCalls = [];
  const sentOnGameCh = [];

  try {
    globalThis.document = {
      visibilityState: 'visible',
      addEventListener() {},
      removeEventListener() {},
    };
    globalThis.fetch = async (url, opts) => {
      fetchCalls.push({ url, method: opts?.method || 'GET' });
      if (String(url).includes('/down/meta.json')) {
        return { ok: true, status: 200, json: async () => ({ hostId: 'h1', phase: 'lobby', mode: 'squad', updatedAt: 1 }) };
      }
      return { ok: true, status: 204, json: async () => null };
    };
    globalThis.EventSource = class FakeES {
      constructor(url) {
        this.url = url;
        this.listeners = new Map();
        this.readyState = 1;
        streams.set(url, this);
      }
      addEventListener(type, fn) {
        this.listeners.set(type, fn);
      }
      emit(type, payload) {
        this.listeners.get(type)?.({ data: JSON.stringify(payload) });
      }
      close() {
        this.readyState = 2;
      }
    };
    globalThis.RTCSessionDescription = class FakeDesc {
      constructor(d) { Object.assign(this, d); }
    };
    globalThis.RTCPeerConnection = class FakePC {
      constructor() {
        this.connectionState = 'new';
        lastPc = this;
      }
      async setRemoteDescription() {}
      async createAnswer() { return { type: 'answer', sdp: 'v=0' }; }
      async setLocalDescription() {}
      close() {}
    };

    const links = [];
    const client = createClientTransport({
      roomCode: 'ABCD',
      dbUrl: 'https://fake.firebaseio.com',
      playerId: 'p_safari',
      profile: { name: 'SafariPhone' },
      onLinkChange: (l) => links.push(l),
    });

    await client.join();
    const downStream = [...streams.entries()].find(([u]) => u.endsWith('/down.json'))?.[1];
    assert.ok(downStream, 'down stream should be open');

    // Deliver host offer; wait a tick for async handleOffer to attach pc.ondatachannel
    downStream.emit('put', {
      path: '/rtc/p_safari/offer',
      data: { type: 'offer', sdp: 'v=0' },
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(lastPc && typeof lastPc.ondatachannel === 'function');

    // Simulate WebKit/Safari: channels arrive with readyState ALREADY 'open' and ch.onopen NEVER fires
    const gameCh = { label: 'game', readyState: 'open', send: (d) => sentOnGameCh.push(JSON.parse(d)), close() {} };
    const ctrlCh = { label: 'ctrl', readyState: 'open', send: () => {}, close() {} };
    lastPc.ondatachannel({ channel: gameCh });
    lastPc.ondatachannel({ channel: ctrlCh });

    assert.equal(links[links.length - 1], 'p2p', 'client must upgrade to p2p even when onopen never fires');

    const beforeFetchCount = fetchCalls.length;
    client.sendInput({ mx: 1, my: 0, seq: 1 }, true);
    assert.equal(sentOnGameCh.length, 1, 'input must go over gameCh DataChannel');
    assert.equal(sentOnGameCh[0].input.mx, 1);
    assert.equal(fetchCalls.length, beforeFetchCount, 'input must not fall back to Firebase HTTP PUT');

    client.leave();
  } finally {
    globalThis.fetch = saved.fetch;
    globalThis.EventSource = saved.EventSource;
    globalThis.RTCPeerConnection = saved.RTCPeerConnection;
    globalThis.RTCSessionDescription = saved.RTCSessionDescription;
    globalThis.document = saved.document;
  }
});
