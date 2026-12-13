import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createLeaderboard, demoServer, mergeBoards, cleanName, familyKey, toRecord, fromRecords, KEY_LEN, MAX_SCORE, DB_ROOT,
} from '../src/leaderboard.js';
import { TABLE_ORDER } from '../src/themes.js';
import { combinedRules } from '../../nerf-gun-fight/tools/firebase-rules.mjs';

function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}
let seed = 1;
const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
// the real key derivation, made quick for tests
const quickKey = (p) => familyKey(p, { iterations: 10 });
const boards = ['cyber', 'pirate', 'lodge'];
const DB = 'https://demo.invalid';
const make = (st, fetchFn, extra = {}) => createLeaderboard({ dbUrl: DB, boards, storage: st, fetchFn, prefix: 't', rng, deriveKey: quickKey, ...extra });
const server = (o = {}) => demoServer({ latency: 0, deriveKey: quickKey, ...o });

// ---------------------------------------------------------------- client
test('local only: scores save on the device and rank highest first', () => {
  const lb = createLeaderboard({ dbUrl: '', storage: memStorage(), fetchFn: null, prefix: 't', rng });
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
  const lb = createLeaderboard({ dbUrl: '', storage: st, fetchFn: null, prefix: 't', rng });
  const [e] = lb.top('lodge');
  assert.equal(e.name, 'OLD');
  assert.ok(e.id && e.id.length >= 8);
});

test('the family key: same for the same passcode (case and spaces forgiven), different otherwise', async () => {
  const a = await familyKey('Birch Rocks');
  assert.equal(a.length, KEY_LEN);
  assert.match(a, /^[a-f0-9]+$/);
  assert.equal(await familyKey('  birch rocks '), a);
  assert.notEqual(await familyKey('birch rock'), a);
});

test('joining the family board uploads this device’s scores and shows the merged board', async () => {
  const st = memStorage();
  st.setItem('t-scores', JSON.stringify({ cyber: [{ name: 'OLD', score: 9999999, date: 1 }] }));
  const lb = make(st, server());
  assert.equal((await lb.connect('nope')).error, 'no-board', 'a typo doesn’t quietly start a new board');
  assert.equal(lb.connected, false);
  assert.ok((await lb.connect('DEMO')).ok);
  assert.equal(lb.status, 'synced');
  const top = lb.top('cyber');
  assert.equal(top[0].name, 'OLD', 'device score uploaded and on top');
  assert.equal(top.length, 7, '6 sample scores + ours');
  assert.ok(!st.m.get('t-family').includes('demo'), 'the passcode itself is not stored');
});

test('starting a new board: a second device with the same passcode sees the first one’s scores', async () => {
  const fetchFn = server();
  const a = make(memStorage(), fetchFn);
  assert.equal((await a.connect('pickles')).error, 'no-board');
  assert.ok((await a.connect('pickles', { create: true })).ok);
  assert.deepEqual(a.top('cyber'), [], 'a new board starts empty');
  a.add('cyber', 'DAD', 123456);
  assert.equal(await a.sync(), 'synced');
  const b = make(memStorage(), fetchFn);
  assert.ok((await b.connect('Pickles')).ok);
  assert.deepEqual(b.top('cyber').map((e) => [e.name, e.score]), [['DAD', 123456]]);
  // starting the same board again just joins it
  assert.ok((await make(memStorage(), fetchFn).connect('pickles', { create: true })).ok);
  assert.equal(make(memStorage(), fetchFn).top('cyber').length, 0, 'other families’ boards are untouched');
});

test('offline: a score is saved locally, shown, and uploaded exactly once when back online', async () => {
  let online = false;
  const srv = server();
  let uploads = 0;
  const fetchFn = async (u, o = {}) => {
    if (!online) throw new TypeError('Failed to fetch');
    if (o.method === 'PATCH') uploads += 1;
    return srv(u, o);
  };
  const st = memStorage();
  const lb = make(st, fetchFn);
  online = true;
  await lb.connect('demo');
  online = false;
  const e = lb.add('pirate', 'NEW', 8000000);
  assert.equal(await lb.sync(), 'offline');
  assert.equal(lb.top('pirate')[0].id, e.id, 'pending score still shows while offline');
  online = true;
  assert.equal(await lb.sync(), 'synced');
  assert.equal(await lb.sync(), 'synced');
  assert.equal(uploads, 1, 'uploaded once');
  assert.equal(lb.top('pirate').filter((x) => x.id === e.id).length, 1);
  // a fresh client on the same storage remembers the connection and the board
  const lb2 = make(st, fetchFn);
  assert.ok(lb2.connected);
  assert.equal(lb2.top('pirate')[0].id, e.id);
  lb2.disconnect();
  assert.equal(lb2.connected, false);
  assert.equal(lb2.top('pirate')[0].id, e.id, 'leaving keeps this device’s scores');
});

test('an upload whose answer was lost can be sent again without counting twice', async () => {
  const srv = server();
  let dropNext = false;
  const fetchFn = async (u, o = {}) => {
    const r = await srv(u, o);
    if (o.method === 'PATCH' && dropNext) { dropNext = false; throw new TypeError('connection reset'); }
    return r;
  };
  const lb = make(memStorage(), fetchFn);
  await lb.connect('demo');
  const e = lb.add('lodge', 'RET', 7777777);
  dropNext = true;
  assert.equal(await lb.sync(), 'offline');
  assert.equal(await lb.sync(), 'synced', 'the identical re-send is accepted');
  const b = make(memStorage(), srv);
  await b.connect('demo');
  assert.equal(b.top('lodge').filter((x) => x.id === e.id).length, 1);
});

test('a board that disappears is reported, not silently ignored', async () => {
  const st = memStorage();
  await make(st, server()).connect('demo');
  // another database without that board (e.g. it was deleted in the console)
  const lb2 = make(st, server({ passcode: 'other' }));
  lb2.add('cyber', 'X', 5);
  assert.equal(await lb2.sync(), 'bad-passcode');
});

test('database records: short, clean, and read back safely', () => {
  assert.deepEqual(toRecord({ name: 'a<b', score: 12.7, date: 5, stats: { ramps: 3, jackpots: 1, levelUps: 0, junk: 'x' } }), { n: 'AB', s: 12, d: 5, st: { ramps: 3, jackpots: 1, levelUps: 0 } });
  assert.equal(toRecord({ name: 'A', score: 9e12, date: 1 }).s, MAX_SCORE);
  const list = fromRecords({ id1: { n: 'A', s: 5, d: 1 }, id2: { n: 'B', s: 9, d: 2 }, bad: { s: 'x' }, worse: null });
  assert.deepEqual(list.map((e) => e.id), ['id2', 'id1']);
  assert.deepEqual(fromRecords(null), []);
});

test('top 10 per table: only the best ten are downloaded and shown', async () => {
  const fetchFn = server();
  const lb = make(memStorage(), fetchFn);
  await lb.connect('fresh', { create: true });
  for (let i = 0; i < 24; i += 1) lb.add('pirate', `P${i}`, 1000 * (i + 1));
  await lb.sync(); // 20 at a time
  assert.equal(lb.status, 'stale');
  assert.equal(await lb.sync(), 'synced');
  const top = lb.top('pirate');
  assert.equal(top.length, 10);
  assert.equal(top[0].score, 24000);
});

test('mergeBoards de-duplicates by id and keeps the top 10', () => {
  const r = Array.from({ length: 12 }, (_, i) => ({ id: `r${i}`, name: 'A', score: i * 10 }));
  const m = mergeBoards(r, [{ id: 'r11', name: 'A', score: 110 }, { id: 'p1', name: 'B', score: 55 }]);
  assert.equal(m.length, 10);
  assert.equal(m[0].id, 'r11');
  assert.equal(m.filter((e) => e.id === 'r11').length, 1);
});

// ---------------------------------------------------------------- database rules
const own = JSON.parse(readFileSync(new URL('../firebase-rules.json', import.meta.url), 'utf8')).rules;
const fam = own.pinball.fam.$fam;
const entry = fam.s.$board.$id;

test('the rules guard the place the game writes to', () => {
  assert.equal(DB_ROOT, 'pinball/fam');
  assert.match(fam['.read'], new RegExp(`\\{${KEY_LEN}\\}`), 'key length matches');
  assert.match(entry.s['.validate'], new RegExp(`<= ${MAX_SCORE}\\b`), 'score cap matches');
  assert.deepEqual(fam.s.$board['.indexOn'], ['s'], 'top-10 queries are indexed');
  for (const t of TABLE_ORDER) assert.match(t, /^[a-z][a-z0-9]{1,15}$/, `table id ${t} passes the rules`);
  assert.deepEqual(Object.keys(toRecord({ name: 'A', score: 1, date: 1, stats: { ramps: 1, jackpots: 1, levelUps: 1 } })).sort(), ['d', 'n', 's', 'st']);
  for (const k of ['ramps', 'jackpots', 'levelUps']) assert.ok(entry.st[k], `${k} allowed`);
});

test('the database’s complete rules include pinball', () => {
  assert.deepEqual(combinedRules().rules.pinball, own.pinball);
});
