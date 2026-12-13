#!/usr/bin/env node
// Checks the "pinball" block of the database rules against Firebase's own database emulator, using
// the real client (src/leaderboard.js) for the happy path and raw requests for what must be
// refused: listing boards, changing or deleting a score, junk names and sizes, boards nobody
// started. Not part of check.mjs (it needs Java and firebase-tools); run it after changing
// pinball/firebase-rules.json:
//
//   cp firebase-database.rules.json <dir>/rules.json
//   cd <dir> && npx firebase-tools emulators:start --only database --project demo-crawl
//        (with <dir>/firebase.json: { "database": { "rules": "rules.json" } })
//   node pinball/tools/test-firebase-rules.mjs [http://127.0.0.1:9000]

import { createLeaderboard, familyKey, DB_ROOT, KEY_LEN } from '../src/leaderboard.js';
import { TABLE_ORDER } from '../src/themes.js';

const base = process.argv[2] || 'http://127.0.0.1:9000';
const ns = 'demo-crawl-default-rtdb';
const withNs = (u) => `${u}${u.includes('?') ? '&' : '?'}ns=${ns}`;
const SERVER_TIME = { '.sv': 'timestamp' };

async function call(method, path, body, admin = false) {
  const url = path.startsWith('http') ? path : `${base}/${DB_ROOT}/${path}.json`;
  const r = await fetch(withNs(url), {
    method,
    headers: { 'content-type': 'application/json', ...(admin ? { authorization: 'Bearer owner' } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* */ }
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
function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
const client = () => createLeaderboard({
  dbUrl: base, boards: TABLE_ORDER, storage: memStorage(), prefix: 't',
  fetchFn: (u, o) => fetch(withNs(u), o),
});

await call('DELETE', `${base}/pinball.json`, undefined, true);

// ---------------------------------------------------------------- the game's own requests
const a = client();
check('joining with an unused passcode asks before starting a board', (await a.connect('test family')).error === 'no-board');
check('starting a board works', (await a.connect('test family', { create: true })).ok);
a.add('cyber', 'mom', 4200000, { ramps: 9, jackpots: 2, levelUps: 1 });
a.add('lodge', 'kid', 990000);
check('scores upload and read back (orderBy + limitToLast)', (await a.sync()) === 'synced');
const b = client();
check('another device joins with the same passcode', (await b.connect('Test Family')).ok);
check('…and sees the scores', b.top('cyber')[0]?.name === 'MOM' && b.top('lodge')[0]?.score === 990000);
for (let i = 0; i < 12; i += 1) b.add('pirate', `P${i}`, 1000 * (i + 1));
check('a batch of twelve uploads in one write', (await b.sync()) === 'synced');
check('only the top 10 come back', b.top('pirate').length === 10 && b.top('pirate')[0].score === 12000);

// ---------------------------------------------------------------- what must be refused
const key = await familyKey('test family');
const id = 'aaaaaaaaaaaa';
const rec = { n: 'ABC', s: 1000, d: Date.now() };
await expect('boards can’t be listed', 'no', call('GET', `${base}/${DB_ROOT}.json`));
await expect('the whole database can’t be read', 'no', call('GET', `${base}/.json`));
await expect('a board can be read with its key', 'ok', call('GET', `${key}`));
await expect('a short key is refused', 'no', call('GET', 'abc123'));
await expect('a score is added', 'ok', call('PUT', `${key}/s/cyber/${id}`, rec));
await expect('the identical score can be re-sent (lost answer, retry)', 'ok', call('PUT', `${key}/s/cyber/${id}`, rec));
await expect('a score can’t be changed', 'no', call('PUT', `${key}/s/cyber/${id}`, { ...rec, s: 9e9 }));
await expect('a score can’t be renamed', 'no', call('PUT', `${key}/s/cyber/${id}`, { ...rec, n: 'ZZZ' }));
await expect('a score can’t be deleted', 'no', call('DELETE', `${key}/s/cyber/${id}`));
await expect('a table can’t be wiped', 'no', call('PUT', `${key}/s/cyber`, null));
await expect('the board can’t be wiped', 'no', call('DELETE', `${key}`));
await expect('a name over 3 letters is refused', 'no', call('PUT', `${key}/s/cyber/bbbbbbbbbb`, { ...rec, n: 'ABCD' }));
await expect('lowercase / symbols in a name are refused', 'no', call('PUT', `${key}/s/cyber/bbbbbbbbbb`, { ...rec, n: '<b>' }));
await expect('a zero score is refused', 'no', call('PUT', `${key}/s/cyber/bbbbbbbbbb`, { ...rec, s: 0 }));
await expect('an absurd score is refused', 'no', call('PUT', `${key}/s/cyber/bbbbbbbbbb`, { ...rec, s: 6e9 }));
await expect('a text score is refused', 'no', call('PUT', `${key}/s/cyber/bbbbbbbbbb`, { ...rec, s: '1000' }));
await expect('extra fields are refused', 'no', call('PUT', `${key}/s/cyber/bbbbbbbbbb`, { ...rec, note: 'hi' }));
await expect('unknown stats are refused', 'no', call('PUT', `${key}/s/cyber/bbbbbbbbbb`, { ...rec, st: { cheat: 1 } }));
await expect('stats must be an object', 'no', call('PUT', `${key}/s/cyber/bbbbbbbbbb`, { ...rec, st: 5 }));
await expect('known stats are fine', 'ok', call('PUT', `${key}/s/cyber/bbbbbbbbbb`, { ...rec, st: { ramps: 1 } }));
await expect('a short entry id is refused', 'no', call('PUT', `${key}/s/cyber/short`, rec));
await expect('a weird table name is refused', 'no', call('PUT', `${key}/s/CYBER!/cccccccccc`, rec));
await expect('other things on a board are refused', 'no', call('PUT', `${key}/junk`, 'hello'));
await expect('the start time can’t be changed', 'no', call('PUT', `${key}/made`, SERVER_TIME));
const other = 'f'.repeat(KEY_LEN);
await expect('scores on a board nobody started are refused', 'no', call('PUT', `${other}/s/cyber/${id}`, rec));
await expect('a board must start with server time', 'no', call('PUT', `${other}/made`, 12345));
await expect('a board key must be 48 hex characters', 'no', call('PUT', `${'g'.repeat(KEY_LEN)}/made`, SERVER_TIME));
await expect('a board starts with server time', 'ok', call('PUT', `${other}/made`, SERVER_TIME));
await expect('the rest of the database is still closed', 'no', call('PUT', `${base}/pinball/other.json`, 1));

console.log(fails ? `\n${fails} check(s) failed` : '\nall pinball rules checks passed');
process.exit(fails ? 1 : 0);
