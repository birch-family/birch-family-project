import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checklistKey, normalizePasscode, applyStream, createStore, createDemoStore, isKey, isItemId, isCustomId, makeCustomId, cleanCustom, cleanLog, parseAhList, MAX_LOG_CHARS, DB_ROOT } from '../src/sync.js';
import { combinedRules } from '../../nerf-gun-fight/tools/firebase-rules.mjs';
import { ITEMS } from '../src/items.js';

const here = dirname(fileURLToPath(import.meta.url));
const own = JSON.parse(readFileSync(join(here, '..', 'firebase-rules.json'), 'utf8')).rules;

test('the key matches what the Steam Deck installer works out (Python hashlib)', async () => {
  // python3 -c "import hashlib;print(hashlib.pbkdf2_hmac('sha256', b'dragon fire', b'birch-game-checks-v1', 150000, dklen=24).hex())"
  assert.equal(await checklistKey('  Dragon Fire '), 'c9df92420ac6ff6bfd8e95cfe0061b99439b9157c533f6a1');
  assert.equal(normalizePasscode('  AbC '), 'abc');
  assert.ok(isKey('c9df92420ac6ff6bfd8e95cfe0061b99439b9157c533f6a1'));
  assert.ok(!isKey('xyz'));
});

test('applyStream follows Firebase put and patch semantics', () => {
  let t = applyStream({}, '/', { made: 1, checks: { a: { d: true, a: 5 } } });
  assert.deepEqual(t, { made: 1, checks: { a: { d: true, a: 5 } } });
  t = applyStream(t, '/checks/b', { d: false, a: 6 });
  assert.equal(t.checks.b.a, 6);
  t = applyStream(t, '/', { 'checks/a': null, 'custom/m1': { t: 'x' } }, true);
  assert.deepEqual(Object.keys(t.checks), ['b']);
  assert.equal(t.custom.m1.t, 'x');
  t = applyStream(t, '/checks/b', null);
  assert.equal(t.checks, undefined, 'empty parents disappear');
  assert.deepEqual(applyStream({ a: 1 }, '/', null), {});
});

test('store talks to the right paths with the right bodies', async () => {
  const calls = [];
  const fetchFn = async (url, opt) => {
    calls.push([opt.method, url, opt.body]);
    return { ok: true, status: 200, json: async () => (url.endsWith('/made.json') ? null : {}) };
  };
  const key = 'a'.repeat(48);
  const s = createStore({ db: 'https://db.invalid', key, fetchFn, EventSourceCtor: null });
  assert.equal(await s.exists(), false);
  await s.create();
  await s.setCheck('writ-gz', { d: 1, a: 1234.7 });
  await s.setCustom('m0abcdef12', { t: '  Farm  ', s: 'weekly', a: 99 });
  await s.deleteCustom('m0abcdef12');
  await s.requestUpdate();
  const base = `https://db.invalid/${DB_ROOT}/${key}`;
  assert.deepEqual(calls.map((c) => c.slice(0, 2)), [
    ['GET', `${base}/made.json`],
    ['PUT', `${base}/made.json`],
    ['PUT', `${base}/checks/writ-gz.json`],
    ['PUT', `${base}/custom/m0abcdef12.json`],
    ['PATCH', `${base}.json`],
    ['PUT', `${base}/cmd.json`],
  ]);
  assert.deepEqual(JSON.parse(calls[5][2]), { update: { '.sv': 'timestamp' } }, 'the update request carries the server time');
  assert.deepEqual(JSON.parse(calls[1][2]), { '.sv': 'timestamp' });
  assert.deepEqual(JSON.parse(calls[2][2]), { d: true, a: 1234 });
  assert.deepEqual(JSON.parse(calls[3][2]), { t: 'Farm', s: 'weekly', a: 99 });
  assert.deepEqual(JSON.parse(calls[4][2]), { 'custom/m0abcdef12': null, 'checks/m0abcdef12': null });
  assert.throws(() => s.setCheck('../evil', { d: true, a: 1 }));
  assert.throws(() => createStore({ db: 'x', key: 'short', fetchFn }));
});

test('a refused write surfaces as "denied"', async () => {
  const s = createStore({ db: 'https://db.invalid', key: 'b'.repeat(48), fetchFn: async () => ({ ok: false, status: 401 }) });
  await assert.rejects(s.exists(), /denied/);
});

test('watch builds the tree from streamed events', async () => {
  const listeners = {};
  class FakeES {
    constructor(url) { this.url = url; FakeES.last = this; }
    addEventListener(name, fn) { listeners[name] = fn; }
    close() { this.closed = true; }
  }
  const s = createStore({ db: 'https://db.invalid', key: 'c'.repeat(48), fetchFn: null, EventSourceCtor: FakeES });
  const trees = [];
  const stop = s.watch((t) => trees.push(t));
  assert.match(FakeES.last.url, /gamechecks\/k\/c{48}\.json$/);
  listeners.put({ data: JSON.stringify({ path: '/', data: { made: 1 } }) });
  listeners.patch({ data: JSON.stringify({ path: '/checks', data: { bg: { d: true, a: 2 } } }) });
  listeners.put({ data: 'not json' });
  assert.equal(trees.length, 2);
  assert.deepEqual(trees[1], { made: 1, checks: { bg: { d: true, a: 2 } } });
  stop();
  assert.ok(FakeES.last.closed);
});

test('a pasted log keeps its lines, and the end of one that is too long, and fits the rules', async () => {
  assert.equal(cleanLog({ t: ' \n ' }), null);
  assert.deepEqual(cleanLog({ t: 'a\r\n\tb\x07c', a: 5, n: ' x\ny ' }), { t: 'a\n\tb c', a: 5, n: 'x y' });
  const long = cleanLog({ t: `old${'x'.repeat(MAX_LOG_CHARS)}new`, a: 1, n: 'y'.repeat(300) });
  assert.ok(long.t.length === MAX_LOG_CHARS && long.t.endsWith('new') && long.n.length === 200);
  const rule = own.gamechecks.k.$k.logs.$id;
  assert.ok(rule['.write'].includes("child('made').exists()"));
  assert.ok(rule.t['.validate'].endsWith(`length <= ${MAX_LOG_CHARS}`) && rule.n['.validate'].endsWith('length <= 200'));
  assert.equal(rule.$other['.validate'], false);

  const calls = [];
  const s = createStore({ db: 'https://db.invalid', key: 'd'.repeat(48), fetchFn: async (url, o) => { calls.push([url, o.method, o.body]); return { ok: true, status: 200, json: async () => null }; } });
  await s.setLog('m0abcdef12', { t: 'boom', a: 9 });
  await s.deleteLog('m0abcdef12');
  assert.ok(calls[0][0].endsWith('/logs/m0abcdef12.json') && calls[0][1] === 'PUT' && calls[1][1] === 'DELETE');
  assert.deepEqual(JSON.parse(calls[0][2]), { t: 'boom', a: 9 });
  assert.throws(() => s.setLog('../x', { t: 'boom' }));
});

test('demo store keeps changes in memory', async () => {
  const s = createDemoStore({ checks: {} });
  let latest;
  s.watch((t) => { latest = t; });
  await s.setCheck('bg', { d: true, a: 5 });
  await s.setCustom('m0abcdef12', { t: 'x', s: 'daily', a: 1 });
  await s.deleteCustom('m0abcdef12');
  assert.deepEqual(latest.checks, { bg: { d: true, a: 5 } });
  assert.equal(latest.custom, undefined);
});

test('the preview Deck answers an update request', async () => {
  const s = createDemoStore({});
  let latest;
  s.watch((t) => { latest = t; });
  await s.requestUpdate();
  assert.ok(latest.cmd.update > 0);
  await new Promise((r) => setTimeout(r, 1300));
  assert.ok(latest.deck.at >= latest.cmd.update && /up to date/.test(latest.deck.msg));
});

test('the rules let the page ask for an update and the Deck answer, and nothing else there', () => {
  const k = own.gamechecks.k.$k;
  assert.ok(k.cmd['.write'].includes("child('made').exists()"));
  assert.match(k.cmd.update['.validate'], /now - 60000/);
  assert.equal(k.cmd.$other['.validate'], false);
  assert.deepEqual(Object.keys(k.deck).sort(), ['$other', '.validate', '.write', 'at', 'msg', 'v']);
  assert.match(k.deck.msg['.validate'], /length <= 200/);
});

test('ids and custom tasks fit the database rules', () => {
  for (const i of ITEMS) assert.ok(isItemId(i.id), i.id);
  for (let n = 0; n < 50; n++) assert.ok(isCustomId(makeCustomId()), 'made ids are valid');
  assert.equal(cleanCustom({ t: '   ' }), null);
  assert.equal(cleanCustom({ t: 'x', s: 'yearly', a: 1 }).s, 'once');
  assert.equal(cleanCustom({ t: 'y'.repeat(200), s: 'daily', a: 1 }).t.length, 140);
  assert.deepEqual(parseAhList('Wicked Leather Bracers, Gift of Arthas\nSniper Scope , '), ['Wicked Leather Bracers', 'Gift of Arthas', 'Sniper Scope']);
  assert.equal(parseAhList(Array.from({ length: 20 }, (_, i) => `Item ${i}`)).length, 15);
  assert.deepEqual(
    cleanCustom({ t: 'Plaguelands writs (2)', s: 'once', a: 42, n: '  Ride WPL -> EPL  ', ah: 'Gift of Arthas, Sniper Scope', w: ['Gift of Arthas: Adon'], ev: ['q94320', 'BAD KEY!'] }),
    { t: 'Plaguelands writs (2)', s: 'once', a: 42, n: 'Ride WPL -> EPL', ah: ['Gift of Arthas', 'Sniper Scope'], w: ['Gift of Arthas: Adon'], ev: ['q94320'] },
  );
  const rules = own.gamechecks.k.$k;
  assert.equal(rules.checks.$id['.validate'].includes('[a-z0-9-]{1,40}'), true);
  assert.equal(rules.custom.$id['.validate'].includes('m[a-z0-9]{6,40}'), true);
  assert.ok(rules.custom.$id.ah && rules.custom.$id.w && rules.custom.$id.ev && rules.custom.$id.n, 'custom rules allow optional ah, w, ev and n');
});

test('the database’s complete rules include the checklist', () => {
  assert.deepEqual(combinedRules().rules.gamechecks, own.gamechecks);
});
