import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CODE_ALPHABET,
  LIVE_BEACON_ROOM,
  normalizeRoomCode,
  isValidRoomCode,
  generateRoomCode,
  roomCodeKeys,
  sealRoomCodePayload,
  checkLiveBeacon,
  redeemRoomCode,
  joinUrlForRole,
  formatMinutesLeft,
} from '../src/roomcode.js';

test('4-character room code generation, normalization, and validation use unambiguous alphabet', () => {
  assert.equal(CODE_ALPHABET.length, 31);
  assert.equal(/[01OIL]/.test(CODE_ALPHABET), false, 'excludes ambiguous characters');
  assert.equal(LIVE_BEACON_ROOM.length >= 20 && LIVE_BEACON_ROOM.length <= 64, true);

  for (let i = 0; i < 20; i += 1) {
    const code = generateRoomCode();
    assert.equal(code.length, 4);
    assert.equal(isValidRoomCode(code), true, code);
  }
  assert.equal(normalizeRoomCode(' k7-mp! '), 'K7MP');
  assert.equal(isValidRoomCode('k7mp'), true);
  assert.equal(isValidRoomCode('O0IL'), false);
  assert.equal(isValidRoomCode('AB'), false);
});

test('roomCodeKeys derives valid Firebase room IDs and seals/redeems night secrets round-trip', async () => {
  const k1 = await roomCodeKeys('k7mp');
  const k2 = await roomCodeKeys('K7MP');
  const k3 = await roomCodeKeys('W9QX');
  assert.equal(k1.room, k2.room);
  assert.notEqual(k1.room, k3.room);
  assert.equal(k1.room.length >= 20 && k1.room.length <= 64, true, `room length ${k1.room.length}`);

  const future = Date.now() + 3600e3;
  const sealed = await sealRoomCodePayload(k1.msgKey, { secret: 'secret-night-token-123', expires: future });

  const good = await redeemRoomCode('k7mp', 'https://example.firebaseio.com', {
    fetchImpl: async (url) => {
      assert.equal(url, `https://example.firebaseio.com/rooms/${k1.room}/pub/view.json`);
      return { ok: true, status: 200, json: async () => ({ c: sealed }) };
    },
  });
  assert.equal(good.ok, true);
  assert.equal(good.secret, 'secret-night-token-123');
  assert.equal(good.code, 'K7MP');

  const wrong = await redeemRoomCode('W9QX', 'https://example.firebaseio.com', {
    fetchImpl: async () => ({ ok: false, status: 401, json: async () => null }),
  });
  assert.equal(wrong.ok, false);
  assert.match(wrong.error, /W9QX/);
});

test('checkLiveBeacon detects open games and ignores expired or locked rooms', async () => {
  const future = Date.now() + 1800e3;
  const open = await checkLiveBeacon('https://example.firebaseio.com', {
    fetchImpl: async (url) => {
      assert.equal(url, `https://example.firebaseio.com/rooms/${LIVE_BEACON_ROOM}/pub/view.json`);
      return { ok: true, status: 200, json: async () => ({ c: JSON.stringify({ live: true, expires: future }) }) };
    },
  });
  assert.equal(open.live, true);
  assert.equal(open.expires, future);

  const locked = await checkLiveBeacon('https://example.firebaseio.com', {
    fetchImpl: async () => ({ ok: false, status: 401 }),
  });
  assert.equal(locked.live, false);

  const expired = await checkLiveBeacon('https://example.firebaseio.com', {
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ c: JSON.stringify({ live: true, expires: Date.now() - 5000 }) }) }),
  });
  assert.equal(expired.live, false);
});

test('joinUrlForRole and formatMinutesLeft build expected links and labels', () => {
  assert.equal(joinUrlForRole('tv', 'abc_123'), 'crawl/tv.html#s=abc_123');
  assert.equal(joinUrlForRole('player', 'abc_123'), 'crawl/play.html#s=abc_123');
  assert.equal(joinUrlForRole('sheet', 'abc_123', { basePath: '' }), 'play.html?view=sheet#s=abc_123');
  assert.equal(joinUrlForRole('world', 'abc_123'), 'crawl/world.html#w=abc_123');
  assert.equal(formatMinutesLeft(Date.now() + 45 * 60000), '45m left');
  assert.equal(formatMinutesLeft(Date.now() + 90 * 60000), '1h 30m left');
  assert.equal(formatMinutesLeft(Date.now() + (5 * 24 + 23) * 3600000), '5d 23h left');
});

test('roomCode and live beacon carry mode:"world" and collapseAt for Crawl World', async () => {
  const k = await roomCodeKeys('W9QX');
  const future = Date.now() + 5 * 3600e3;
  const collapseAt = Date.now() + 5.5 * 86400e3;
  const sealed = await sealRoomCodePayload(k.msgKey, { secret: 'world-secret-xyz', expires: future, mode: 'world' });

  const redeemed = await redeemRoomCode('W9QX', 'https://example.firebaseio.com', {
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ c: sealed }) }),
  });
  assert.equal(redeemed.ok, true);
  assert.equal(redeemed.mode, 'world');
  assert.equal(redeemed.secret, 'world-secret-xyz');

  const beacon = await checkLiveBeacon('https://example.firebaseio.com', {
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ c: JSON.stringify({ live: true, mode: 'world', expires: future, collapseAt }) }) }),
  });
  assert.equal(beacon.live, true);
  assert.equal(beacon.mode, 'world');
  assert.equal(beacon.collapseAt, collapseAt);
});
