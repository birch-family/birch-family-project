import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { trimForLog, makeEntry, createRateCap, cleanBatch, logFileName, summarizeChange, MAX_RAW_BYTES } from '../src/logcore.js';
import { logDirFor, isInside } from '../src/server-core.js';
import { indexPack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';

const pack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));
const idx = indexPack(pack);

test('trimForLog keeps entries small and plain', () => {
  const long = 'x'.repeat(1000);
  const out = trimForLog({ s: long, list: Array.from({ length: 50 }, (_, i) => i), fn: () => 1, deep: { a: { b: { c: { d: { e: { f: { g: 1 } } } } } } } });
  assert.ok(out.s.length < 450 && out.s.endsWith('(1000 chars)'));
  assert.equal(out.list.length, 31);
  assert.equal(out.list[30], '…(20 more)');
  assert.equal('fn' in out, false);
  assert.equal(out.deep.a.b.c.d.e, '…');
  const err = trimForLog(new Error('boom'));
  assert.equal(err.message, 'boom');
  assert.ok(err.stack.includes('boom'));
});

test('makeEntry stamps time, page and level; raw keeps snapshots whole', () => {
  const now = new Date('2026-12-20T19:30:00Z');
  const e = makeEntry({ page: 'play', dev: 'dev-1', lvl: 'nonsense', ev: 'tap', data: { list: Array(40).fill(1) }, now });
  assert.equal(e.t, '2026-12-20T19:30:00.000Z');
  assert.equal(e.lvl, 'info');
  assert.equal(e.list.length, 31);
  const raw = makeEntry({ page: 'gm', ev: 'snapshot', data: { state: { log: Array(40).fill(1) } }, now, raw: true });
  assert.equal(raw.state.log.length, 40);
});

test('the flood guard drops past the cap and reports how many', () => {
  const cap = createRateCap({ max: 3, windowMs: 1000 });
  assert.deepEqual([0, 1, 2, 3, 4].map((t) => cap.allow(t)), [true, true, true, false, false]);
  assert.equal(cap.takeDropped(), 2);
  assert.equal(cap.takeDropped(), 0);
  assert.equal(cap.allow(1500), true, 'a new window starts fresh');
});

test('cleanBatch takes only entry objects, trimmed, but keeps snapshots whole', () => {
  const big = { ev: 'snapshot', lvl: 'info', page: 'gm', state: { log: Array(100).fill({ text: 'x' }) } };
  const out = cleanBatch({ entries: [{ ev: 'tap', lvl: 'weird', page: 'play', note: 'y'.repeat(600) }, 'junk', [1], null, big] });
  assert.equal(out.length, 2);
  assert.equal(out[0].lvl, 'info');
  assert.ok(out[0].note.length < 450);
  assert.equal(out[1].state.log.length, 100, 'snapshot kept whole');
  const huge = { ev: 'snapshot', state: { s: 'z'.repeat(MAX_RAW_BYTES) } };
  assert.ok(cleanBatch({ entries: [huge] })[0].state.s.length < 450, 'an oversized snapshot is trimmed instead');
  assert.deepEqual(cleanBatch({}), []);
  assert.equal(cleanBatch({ entries: Array(500).fill({ ev: 'x' }) }).length, 200);
});

test('log files are named by the night and split into parts', () => {
  const d = new Date(2026, 11, 20, 19, 5, 9);
  assert.equal(logFileName(d), 'crawl-2026-12-20_190509.jsonl');
  assert.equal(logFileName(d, 1), 'crawl-2026-12-20_190509-part2.jsonl');
});

test('summarizeChange reads like a play-by-play', () => {
  let s = createGame(pack);
  const run = (action) => { const r = reduce(s, idx, action, 1000); assert.ok(!r.error, r.error); const before = s; s = r.state; return summarizeChange(before, s); };
  assert.deepEqual(summarizeChange(s, s), {}, 'nothing changed');
  const claim = run({ type: 'claim', crawlerId: 'rosa', by: 'dev-a' });
  assert.ok(claim.crawlers.some((t) => t.startsWith('rosa: claimed by dev-a')));
  const scene = run({ type: 'set-scene', sceneId: 'food-court' });
  assert.match(scene.scene, /→ food-court/);
  const fight = run({ type: 'encounter-start', sceneId: 'food-court', encounterId: pack.scenes.find((x) => x.id === 'food-court').encounters[0].id });
  assert.match(fight.fight, /^started: /);
  assert.ok(fight.monsters.length >= 1 && fight.monsters.every((m) => m.includes('joins')));
  assert.ok(fight.tokens.some((t) => t.includes('c:rosa off→')), 'the party token was placed');
  assert.ok(fight.said?.length, 'the game log line is included');
  const hurt = run({ type: 'hp', targetId: 'c:rosa', delta: -3 });
  assert.ok(hurt.crawlers.some((t) => /rosa: hp \d+→\d+/.test(t)));
  const end = run({ type: 'encounter-end' });
  assert.equal(end.fight, 'ended');
});

test('logs go in the private content folder, never served or pushed from the public repo', () => {
  const app = resolve('/code/birch-family-project/crawl');
  assert.equal(logDirFor({ contentFound: true, content: '/code/rpg-gamemaster', appDir: app }), resolve('/code/rpg-gamemaster/logs'));
  assert.equal(logDirFor({ contentFound: false, content: '/code/rpg-gamemaster', appDir: app }), join(app, 'logs'));
  assert.equal(logDirFor({ override: '/tmp/x', contentFound: true, content: '/c', appDir: app }), resolve('/tmp/x'));
  assert.ok(isInside(join(app, 'logs'), resolve('/code/birch-family-project')));
  assert.ok(!isInside('/code/rpg-gamemaster/logs', '/code/birch-family-project'));
  assert.ok(!isInside('/code/birch-family-project-2', '/code/birch-family-project'), 'a sibling with a longer name is not inside');
});
