import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createLeaderboard, demoServer, mergeBoards, cleanName } from '../src/leaderboard.js';

function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}
let seed = 1;
const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

// ---------------------------------------------------------------- client
test('local only: scores save on the device and rank highest first', () => {
  const lb = createLeaderboard({ url: '', storage: memStorage(), fetchFn: null, prefix: 't', rng });
  assert.equal(lb.available, false);
  lb.add('cyber', 'abc', 500);
  lb.add('cyber', 'z!z', 900);
  const top = lb.top('cyber');
  assert.deepEqual(top.map((e) => [e.name, e.score]), [['ZZ', 900], ['ABC', 500]]);
  assert.equal(cleanName(''), 'AAA');
  assert.ok(lb.qualifies('cyber', 1));
});

test('older saves (no ids) are kept and given ids', () => {
  const st = memStorage();
  st.setItem('t-scores', JSON.stringify({ lodge: [{ name: 'OLD', score: 1234, date: 1 }] }));
  const lb = createLeaderboard({ url: '', storage: st, fetchFn: null, prefix: 't', rng });
  const [e] = lb.top('lodge');
  assert.equal(e.name, 'OLD');
  assert.ok(e.id && e.id.length >= 8);
});

test('joining the family board uploads this device’s scores and shows the merged board', async () => {
  const st = memStorage();
  st.setItem('t-scores', JSON.stringify({ cyber: [{ name: 'OLD', score: 9999999, date: 1 }] }));
  const lb = createLeaderboard({ url: 'https://x/exec', storage: st, fetchFn: demoServer({ latency: 0 }), prefix: 't', rng });
  assert.equal((await lb.connect('nope')).error, 'bad-passcode');
  assert.equal(lb.connected, false);
  assert.ok((await lb.connect('demo')).ok);
  assert.equal(lb.status, 'synced');
  const top = lb.top('cyber');
  assert.equal(top[0].name, 'OLD', 'device score uploaded and on top');
  assert.equal(top.length, 7, '6 sample scores + ours');
});

test('offline: a score is saved locally, shown, and uploaded exactly once when back online', async () => {
  let online = false;
  const server = demoServer({ latency: 0 });
  let submits = 0;
  const fetchFn = async (u, o) => {
    if (!online) throw new TypeError('Failed to fetch');
    if (o.method === 'POST') submits += 1;
    return server(u, o);
  };
  const st = memStorage();
  const lb = createLeaderboard({ url: 'https://x/exec', storage: st, fetchFn, prefix: 't', rng });
  online = true;
  await lb.connect('demo');
  online = false;
  const e = lb.add('pirate', 'NEW', 8000000);
  assert.equal(await lb.sync(), 'offline');
  assert.equal(lb.top('pirate')[0].id, e.id, 'pending score still shows while offline');
  online = true;
  assert.equal(await lb.sync(), 'synced');
  assert.equal(await lb.sync(), 'synced');
  assert.equal(submits, 1, 'uploaded once');
  assert.equal(lb.top('pirate').filter((x) => x.id === e.id).length, 1);
  // a fresh client on the same storage remembers the connection and the board
  const lb2 = createLeaderboard({ url: 'https://x/exec', storage: st, fetchFn, prefix: 't', rng });
  assert.ok(lb2.connected);
  assert.equal(lb2.top('pirate')[0].id, e.id);
  lb2.disconnect();
  assert.equal(lb2.connected, false);
  assert.equal(lb2.top('pirate')[0].id, e.id, 'leaving keeps this device’s scores');
});

test('a changed passcode is reported, not silently ignored', async () => {
  const st = memStorage();
  const lb = createLeaderboard({ url: 'https://x/exec', storage: st, fetchFn: demoServer({ latency: 0 }), prefix: 't', rng });
  await lb.connect('demo');
  const lb2 = createLeaderboard({ url: 'https://x/exec', storage: st, fetchFn: demoServer({ latency: 0, passcode: 'new' }), prefix: 't', rng });
  assert.equal(await lb2.sync(), 'bad-passcode');
});

test('mergeBoards de-duplicates by id and keeps the top 10', () => {
  const r = Array.from({ length: 12 }, (_, i) => ({ id: `r${i}`, name: 'A', score: i * 10 }));
  const m = mergeBoards(r, [{ id: 'r11', name: 'A', score: 110 }, { id: 'p1', name: 'B', score: 55 }]);
  assert.equal(m.length, 10);
  assert.equal(m[0].id, 'r11');
  assert.equal(m.filter((e) => e.id === 'r11').length, 1);
});

// ---------------------------------------------------------------- Apps Script (mocked Google services)
function loadScript(props = { FAMILY_PASSCODE: 'secret', SHEET_ID: 'sheet' }) {
  const rows = [];
  const sheet = {
    getLastRow: () => rows.length,
    appendRow: (r) => rows.push(r),
    setFrozenRows() {},
    deleteRow: (i) => rows.splice(i - 1, 1),
    getRange: (r, c, nr, nc) => ({
      getValues: () => rows.slice(r - 1, r - 1 + nr).map((row) => row.slice(c - 1, c - 1 + nc)),
      setValues: (vals) => vals.forEach((v, k) => { rows[r - 1 + k] = v; }),
    }),
  };
  const cache = new Map();
  const ctx = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
    SpreadsheetApp: { openById: () => ({ getSheetByName: () => sheet, insertSheet: () => sheet }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache.get(k) ?? null, put: (k, v) => cache.set(k, v), remove: (k) => cache.delete(k), removeAll: (ks) => ks.forEach((k) => cache.delete(k)) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ text: t, setMimeType() { return this; } }) },
    Logger: { log() {} },
    Date, JSON, Math, Number, String, Object, Array, isFinite,
  };
  vm.createContext(ctx);
  vm.runInContext(readFileSync(new URL('../apps-script/Code.js', import.meta.url), 'utf8'), ctx);
  sheet.appendRow(['timestamp', 'game', 'board', 'name', 'score', 'entryId', 'stats']);
  const get = (p) => JSON.parse(ctx.doGet({ parameter: p }).text);
  const post = (b) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(b) } }).text);
  return { ctx, rows, get, post, cache };
}

test('Apps Script: passcode is required and checked', () => {
  const s = loadScript();
  assert.equal(s.get({ action: 'ping', passcode: 'wrong' }).error, 'bad-passcode');
  assert.equal(s.get({ action: 'ping', passcode: 'secret' }).ok, true);
  assert.equal(loadScript({ SHEET_ID: 'x' }).get({ action: 'ping', passcode: '' }).error, 'not-configured');
  assert.equal(s.get({ action: 'submit', passcode: 'secret' }).error, 'bad-action', 'writes only via POST');
});

test('Apps Script: submissions are validated, de-duplicated and ranked', () => {
  const s = loadScript();
  const entries = [
    { id: 'aaaaaaaa1', board: 'cyber', name: 'ace', score: 5000, date: 1 },
    { id: 'aaaaaaaa2', board: 'cyber', name: 'BOB', score: 9000, date: 2 },
    { id: 'aaaaaaaa3', board: 'nope', name: 'BAD', score: 9000, date: 2 },
    { id: 'aaaaaaaa4', board: 'cyber', name: 'NEG', score: -5, date: 2 },
    { id: 'short', board: 'cyber', name: 'IDS', score: 7, date: 2 },
    { id: 'aaaaaaaa5', board: 'lodge', name: '<b>', score: 100, date: 2 },
  ];
  const r = s.post({ action: 'submit', passcode: 'secret', game: 'pinball', entries });
  assert.equal(r.ok, true);
  assert.equal(r.accepted, 3);
  assert.deepEqual(r.boards.cyber.map((e) => [e.name, e.score]), [['BOB', 9000], ['ACE', 5000]]);
  assert.equal(r.boards.lodge[0].name, 'B', 'names are cleaned to letters/digits');
  // retrying the same upload adds nothing
  const again = s.post({ action: 'submit', passcode: 'secret', game: 'pinball', entries });
  assert.equal(again.accepted, 0);
  assert.equal(s.rows.length, 4);
  assert.deepEqual(s.get({ action: 'top', game: 'pinball', passcode: 'secret' }).boards.pirate, []);
  assert.equal(s.post({ action: 'submit', passcode: 'nope', game: 'pinball', entries }).error, 'bad-passcode');
});

test('Apps Script: repeated wrong passcodes lock it for a while', () => {
  const s = loadScript();
  for (let i = 0; i < 25; i += 1) s.get({ action: 'ping', passcode: 'guess' + i });
  assert.equal(s.get({ action: 'ping', passcode: 'secret' }).error, 'locked');
});

test('Apps Script: top 10 per table and the client understand each other', async () => {
  const s = loadScript();
  const fetchFn = async (u, o) => {
    const out = o.method === 'POST' ? s.post(JSON.parse(o.body)) : s.get(Object.fromEntries(new URL(u).searchParams));
    return { ok: true, status: 200, json: async () => out };
  };
  const lb = createLeaderboard({ url: 'https://script.example/exec', storage: memStorage(), fetchFn, prefix: 't', rng });
  assert.ok((await lb.connect('secret')).ok);
  for (let i = 0; i < 14; i += 1) lb.add('pirate', 'P' + i, 1000 * (i + 1));
  await lb.sync();
  assert.equal(lb.status, 'synced');
  const top = lb.top('pirate');
  assert.equal(top.length, 10);
  assert.equal(top[0].score, 14000);
  assert.equal(s.rows.length - 1, 14, 'every score is recorded on the sheet');
});
