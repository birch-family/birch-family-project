import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { newKey } from '../src/seal.js';
import { logKeys, chunkEntries, pieces, sealPiece, openPiece, takeChunks, webLogFile, cleanUp, UP_CHARS, pushIdTime, oldLogIds, LOG_KEEP_DAYS } from '../src/relaylog.js';
import { expiredRooms } from '../src/cloud-config.js';
import { createNightLog } from '../src/nightlog.js';
import { fetchRelayLogs } from '../src/logfetch.js';

test('the log box and key come from the GM key, and give nothing away', async () => {
  const gm = newKey();
  const a = await logKeys(gm);
  const b = await logKeys(gm);
  assert.deepEqual(a, b, 'the same GM key finds the same box');
  assert.notEqual(a.box, a.key);
  assert.ok(a.box.length >= 20 && a.box.length <= 64, 'the relay rules take this box name');
  assert.ok(!a.box.includes(gm.slice(0, 8)) && !a.key.includes(gm.slice(0, 8)));
  const c = await logKeys(newKey());
  assert.notEqual(c.box, a.box);
});

test('screens send their log up in pieces the relay takes', () => {
  const e = (i, extra = '') => ({ t: '2026-01-01T00:00:00Z', page: 'play', lvl: 'info', ev: 'x', i, extra });
  const many = Array.from({ length: 300 }, (_, i) => e(i, 'y'.repeat(100)));
  const parts = chunkEntries(many);
  assert.ok(parts.length > 1);
  assert.equal(parts.flat().length, 300, 'nothing lost');
  for (const p of parts) assert.ok(JSON.stringify(p).length <= UP_CHARS);
  const huge = chunkEntries([e(1, 'z'.repeat(UP_CHARS * 2))]);
  assert.equal(huge.length, 1);
  assert.match(huge[0][0].cut, /too big/);
  assert.deepEqual(chunkEntries([]), []);
  // the GM checks what a phone sent, like the party server does
  const clean = cleanUp([{ ev: 'x'.repeat(100), lvl: 'weird', page: 'p'.repeat(50) }, 'junk', null]);
  assert.equal(clean.length, 1);
  assert.equal(clean[0].lvl, 'info');
  assert.equal(clean[0].ev.length, 60);
});

test('a piece seals, opens only with its key, and keeps to its file name', async () => {
  const { key } = await logKeys(newKey());
  const file = webLogFile(new Date(2026, 11, 9, 20, 15, 3));
  assert.equal(file, 'crawl-2026-12-09_201503-web.jsonl');
  const text = await sealPiece(key, file, ['{"a":1}', '{"b":2}']);
  assert.ok(!text.includes('"a"'), 'sealed');
  assert.deepEqual((await openPiece(key, text)).lines, ['{"a":1}', '{"b":2}']);
  await assert.rejects(openPiece((await logKeys(newKey())).key, text));
  await assert.rejects(openPiece(key, await sealPiece(key, '../../etc/passwd', ['x'])), /odd file name/);
  assert.deepEqual(pieces(['aaaa', 'bbbb', 'cccc'], 10), [['aaaa', 'bbbb'], ['cccc']]);
  assert.deepEqual(pieces(['x'.repeat(20), 'y'], 10), [['x'.repeat(20)], ['y']]);
});

test('pieces already taken are never written twice', () => {
  const p = (file, ...lines) => ({ v: 1, file, lines });
  const r = takeChunks([{ id: 'b', piece: p('f1', '2') }, { id: 'a', piece: p('f1', '1') }, { id: 'c', piece: p('f2', '3') }, { id: 'd', piece: null }], new Set(['d', 'c']));
  assert.deepEqual(r.files, { f1: ['1', '2'] }, 'in the order they were saved');
  assert.deepEqual(r.ids, ['a', 'b', 'c', 'd'], 'all can be cleared');
});

/** A pretend relay: a map of logs/<box>/<id> → { c }, with the calls the app and fetch make. */
function fakeRelay() {
  const store = new Map();
  let n = 0;
  let failPatch = false;
  const night = { async keepLog(box, c) { n += 1; store.set(`${box}/-${String(n).padStart(4, '0')}`, { c }); } };
  const doFetch = async (u, { method, body } = {}) => {
    const m = /\/logs\/([^/.]+)(?:\/([^/.]+))?\.json/.exec(u);
    const [, box, id] = m;
    const res = (v, ok = true) => ({ ok, status: ok ? 200 : 503, json: async () => v });
    if (method === 'GET' && !id) {
      const out = {};
      for (const k of store.keys()) if (k.startsWith(`${box}/`)) out[k.slice(box.length + 1)] = true;
      return res(Object.keys(out).length ? out : null);
    }
    if (method === 'GET') return res(store.get(`${box}/${id}`) ?? null);
    if (method === 'PATCH') {
      if (failPatch) return res(null, false);
      for (const [k, v] of Object.entries(JSON.parse(body))) if (v === null) store.delete(`${box}/${k}`);
      return res({});
    }
    throw new Error(`unexpected ${method}`);
  };
  return { store, night, doFetch, failPatchNext: (v) => { failPatch = v; } };
}

test('game night’s log goes from the GM console to the relay, sealed, and home with fetch', async () => {
  const gm = newKey();
  const relay = fakeRelay();
  const dir = mkdtempSync(join(tmpdir(), 'crawl-relaylog-'));
  try {
    const nl = createNightLog({ night: relay.night, gmKey: gm });
    assert.equal((await nl.save()).sent, false, 'nothing to send yet');
    nl.add([{ t: '2026-01-01T00:00:01Z', page: 'gm', lvl: 'info', ev: 'snapshot', state: { big: 'x'.repeat(5000) } }]);
    nl.add([{ t: '2026-01-01T00:00:02Z', page: 'play', dev: 'd1', lvl: 'bug', ev: 'bug', note: 'stuck' }], { fromScreen: true });
    const r = await nl.save();
    assert.equal(r.sent, true);
    assert.equal(relay.store.size, 1);
    const [[, v]] = [...relay.store];
    assert.ok(!v.c.includes('stuck'), 'the relay only sees noise');
    assert.equal(nl.status().waiting, 0);

    // the relay says no: the lines wait for the next try, then go
    const keep = relay.night.keepLog;
    relay.night.keepLog = async () => { throw Object.assign(new Error('no'), { status: 401 }); };
    nl.add([{ t: '2026-01-01T00:00:03Z', page: 'gm', lvl: 'info', ev: 'later' }]);
    const no = await nl.save();
    assert.equal(no.failed, true);
    assert.match(no.message, /GM list/);
    assert.equal(nl.status().waiting, 1);
    relay.night.keepLog = keep;
    assert.equal((await nl.save()).sent, true);
    assert.equal(relay.store.size, 2);

    // fetch: opens both pieces into the night's file, clears the relay
    const f = await fetchRelayLogs({ gmKey: gm, logDir: dir, db: 'https://relay.example', doFetch: relay.doFetch });
    assert.equal(f.lines, 3);
    assert.equal(f.cleared, 2);
    assert.equal(relay.store.size, 0);
    const file = join(dir, nl.status().file);
    const lines = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.deepEqual(lines.map((e) => e.ev), ['snapshot', 'bug', 'later']);
    assert.equal(lines[0].state.big.length, 5000, 'the GM’s snapshot stays whole');
    assert.equal(lines[1].note, 'stuck');

    // a clear that fails: the next fetch clears it without writing it again
    nl.add([{ t: '2026-01-01T00:00:04Z', page: 'gm', lvl: 'info', ev: 'once' }]);
    await nl.save();
    relay.failPatchNext(true);
    assert.equal((await fetchRelayLogs({ gmKey: gm, logDir: dir, db: 'https://relay.example', doFetch: relay.doFetch })).cleared, 0);
    relay.failPatchNext(false);
    const again = await fetchRelayLogs({ gmKey: gm, logDir: dir, db: 'https://relay.example', doFetch: relay.doFetch });
    assert.equal(again.lines, 0);
    assert.equal(again.cleared, 1);
    assert.equal(readFileSync(file, 'utf8').trim().split('\n').filter((l) => l.includes('"once"')).length, 1);
    assert.match((await fetchRelayLogs({ gmKey: gm, logDir: dir, db: 'https://relay.example', doFetch: relay.doFetch })).message, /No logs/);

    // someone else's GM key opens nothing, and leaves it be
    nl.add([{ t: '2026-01-01T00:00:05Z', page: 'gm', lvl: 'info', ev: 'mine' }]);
    await nl.save();
    const [[k, val]] = [...relay.store];
    const other = await logKeys(newKey());
    relay.store.set(`${other.box}/-x`, val);
    relay.store.delete(k);
    const odd = await fetchRelayLogs({ gmKey: gm, logDir: dir, db: 'https://relay.example', doFetch: relay.doFetch });
    assert.match(odd.message, /No logs/);
    assert.ok(existsSync(file));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('without the GM key the console says so instead of sending', async () => {
  const nl = createNightLog({ night: fakeRelay().night, gmKey: '' });
  nl.add([{ ev: 'x' }]);
  const r = await nl.save();
  assert.equal(r.failed, true);
  assert.match(r.message, /GM key/);
});

// A push id the way Firebase makes one: 8 characters of time, then 12 random ones.
const PUSH = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
function pushId(ms) {
  let t = '';
  for (let i = 0; i < 8; i += 1) { t = PUSH[ms % 64] + t; ms = Math.floor(ms / 64); }
  return `${t}abcdefghijkl`;
}

test('log pieces older than LOG_KEEP_DAYS are found by their push id’s time', () => {
  const now = Date.parse('2026-12-12T12:00:00Z');
  assert.equal(pushIdTime(pushId(now)), now);
  assert.equal(pushIdTime(pushId(1)), 1);
  assert.ok(Number.isNaN(pushIdTime('short')));
  assert.ok(Number.isNaN(pushIdTime('!!!!!!!!rest')));
  const day = 86400e3;
  const fresh = pushId(now - day);
  const edge = pushId(now - LOG_KEEP_DAYS * day + 60e3);
  const old = pushId(now - (LOG_KEEP_DAYS + 1) * day);
  assert.deepEqual(oldLogIds([fresh, edge, old, 'not-a-push-id!'], now), [old]);
  assert.deepEqual(oldLogIds(undefined, now), []);
});

test('the night log clears old pieces once per console session', async () => {
  const gm = newKey();
  const calls = [];
  const night = { keepLog: async () => ({ name: 'x' }), pruneLogs: async (box) => { calls.push(box); return 0; } };
  const nl = createNightLog({ night, gmKey: gm });
  await nl.save();
  nl.add([{ t: '2026-01-01T00:00:01Z', page: 'gm', lvl: 'info', ev: 'x' }]);
  await nl.save();
  assert.deepEqual(calls, [(await logKeys(gm)).box]);
});

test('the GM console clears its rooms whose time is up, and keeps the live ones', () => {
  const now = 1_000_000;
  const list = [{ room: 'a', expires: now - 1 }, { room: 'b', expires: now + 60e3 }, { room: 'c', expires: now }];
  assert.deepEqual(expiredRooms(list, now), { drop: [{ room: 'a', expires: now - 1 }, { room: 'c', expires: now }], live: [{ room: 'b', expires: now + 60e3 }] });
  assert.deepEqual(expiredRooms(undefined, now), { drop: [], live: [] });
});
