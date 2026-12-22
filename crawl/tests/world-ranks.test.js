import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RANK_CAP, boostDice, extraDice, learnChance, pointsNeeded, rankProgress, skillBonus, skillForBase, useOnce, usesNeeded } from '../src/world/ranks.js';
import { buildWorldCatalog, createWorld, reduceWorld, sheetCrawlerFromWorld } from '../src/world/state.js';
import { BASES } from '../src/kit/parts.js';

const NOW = 1_700_000_000_000;
const catalog = buildWorldCatalog();
function seeded(seed) { let s = seed; return (sides) => { s = (s * 16807) % 2147483647; return 1 + (s % sides); }; }
function inHallway(patch = {}) {
  let w = createWorld({ now: NOW });
  w = reduceWorld(w, { type: 'world/register', playerId: 'p', name: 'Tester' }, { catalog, now: NOW }).world;
  Object.assign(w.crawlers.p, { roomId: 'hallway', hp: 9999, maxHp: 9999, ...patch });
  Object.assign(w.rooms.hallway.mobs[0], { hp: 1e6, maxHp: 1e6 });
  return w;
}
function swing(w, times, rng, now = NOW, find = () => 0) {
  for (let i = 0; i < times; i += 1) {
    const attackIndex = find(sheetCrawlerFromWorld(w, 'p', catalog));
    const r = reduceWorld(w, { type: 'world/attack', playerId: 'p', mobId: w.rooms.hallway.mobs[0].id, attackIndex }, { catalog, now: now + i, rng });
    assert.ok(r.ok, r.error); w = r.world;
  }
  return w;
}

test('each rank costs more practice than the last, and past ten it is a different order of thing', () => {
  for (let r = 1; r < RANK_CAP; r += 1) {
    assert.ok(pointsNeeded(r) > pointsNeeded(r - 1), `rank ${r} needs more points`);
    assert.ok(learnChance(r) <= learnChance(r - 1));
    assert.ok(usesNeeded(r) > usesNeeded(r - 1));
  }
  const sum = (a, b) => { let n = 0; for (let r = a; r < b; r += 1) n += usesNeeded(r); return n; };
  assert.ok(sum(1, 5) < 80, 'ranks two to five come in an evening or two');
  assert.ok(sum(5, 10) > 5 * sum(1, 5), 'five to ten is a long haul');
  assert.ok(sum(10, 15) > 15 * sum(5, 10), 'ten to fifteen is a career');
  assert.equal(pointsNeeded(15), Infinity);
});

test('the power between ten and fifteen dwarfs everything before it', () => {
  assert.deepEqual([1, 4, 5, 9, 10, 15].map(extraDice), [0, 0, 1, 1, 3, 10]);
  assert.ok(extraDice(15) - extraDice(10) > 2 * extraDice(10));
  assert.equal(skillBonus(4), 4);
  assert.equal(skillBonus(15), 30);
  for (let r = 1; r <= RANK_CAP; r += 1) { assert.ok(extraDice(r) >= extraDice(r - 1)); assert.ok(skillBonus(r) > skillBonus(r - 1)); }
  assert.equal(boostDice('1d8+2', 3), '4d8+2');
  assert.equal(boostDice('d6', 1), '2d6');
  assert.equal(boostDice('2d6-1', 0), '2d6-1');
});

test('one use: the roll decides, a critical always teaches, and the cap holds', () => {
  assert.deepEqual(useOnce({ rank: 2, pts: 1 }, { die: 60 }), { rank: 2, pts: 2, gained: true, up: false });
  assert.equal(useOnce({ rank: 2, pts: 1 }, { die: 61 }).gained, false);
  assert.equal(useOnce({ rank: 12, pts: 1 }, { die: 13 }).gained, false);
  assert.equal(useOnce({ rank: 12, pts: 1 }, { die: 99, crit: true }).gained, true);
  assert.deepEqual(useOnce({ rank: 1, pts: pointsNeeded(1) - 1 }, { die: 1 }), { rank: 2, pts: 0, gained: true, up: true });
  assert.deepEqual(useOnce({ rank: 15, pts: 0 }, { die: 1, crit: true }), { rank: 15, pts: 0, gained: false, up: false });
  assert.equal(rankProgress({ rank: 15 }).pct, 100);
  assert.equal(rankProgress({ rank: 3, pts: 3 }).text, `3 / ${pointsNeeded(3)} to Rank 4`);
  assert.equal(rankProgress({ rank: 3, pts: 999 }).pct < 100, true, 'a bad save can’t show a full bar that never fills');
});

test('fighting with your own attack ranks it up, says so, and the sheet shows the bar', () => {
  let w = inHallway();
  const before = w.crawlers.p.attacks[0].rank;
  w = swing(w, 40, seeded(5));
  const me = w.crawlers.p;
  assert.ok(me.attacks[0].rank > before, `went from ${before} to ${me.attacks[0].rank}`);
  assert.ok(me.feed.some((f) => /is now Rank/.test(f.text)));
  assert.ok(me.feed.some((f) => (f.gains || []).some((g) => g.k === 'skill')));
  const row = sheetCrawlerFromWorld(w, 'p', catalog).training.find((t) => t.name === me.attacks[0].name);
  assert.equal(row.rank, me.attacks[0].rank);
  assert.match(row.progress.text, /to Rank/);
});

test('a weapon nobody taught you is learned by using it, and then its rank counts to hit', () => {
  let w = inHallway();
  w.customItems.sg = { id: 'sg', custom: true, name: 'Pipe Shotgun', kind: 'weapon', base: 'shotgun', equippable: true, attack: { hitStat: 'dex', damage: '1d10', type: 'piercing', range: 40 } };
  w.crawlers.p.inventory = [{ itemId: 'sg', qty: 1, equipped: true }];
  const which = (s) => s.attacks.findIndex((a) => a.fromItem === 'sg');
  const hit0 = sheetCrawlerFromWorld(w, 'p', catalog).attacks.find((a) => a.fromItem === 'sg').rank;
  w = swing(w, 12, seeded(9), NOW, which);
  const sk = w.crawlers.p.skills.find((s) => s.name === 'Firearms');
  assert.ok(sk?.rank >= 1, 'Firearms was learned');
  assert.equal(w.crawlers.p.learning.firearms, undefined);
  const sheet = sheetCrawlerFromWorld(w, 'p', catalog);
  assert.equal(sheet.attacks.find((a) => a.fromItem === 'sg').rank, hit0 + sk.rank);
  assert.ok(sheet.skills.find((s) => s.name === 'Firearms').progress.need > 0);
  sk.rank = 15;
  assert.match(sheetCrawlerFromWorld(w, 'p', catalog).attacks.find((a) => a.fromItem === 'sg').damage, /^11d10/);
});

test('every kind of weapon trains a skill, and the skill it trains is the one that covers it', () => {
  for (const b of Object.values(BASES).filter((x) => x.slot === 'hands')) {
    let w = inHallway();
    w.customItems.x = { id: 'x', custom: true, name: b.id, kind: 'weapon', base: b.id, equippable: true, attack: { hitStat: 'str', damage: '1d6' } };
    Object.assign(w.crawlers.p, { inventory: [{ itemId: 'x', qty: 1, equipped: true }], skills: [{ name: skillForBase(b.id), rank: 3, pts: 0, stat: 'str', type: 'Attack' }] });
    const which = (s) => s.attacks.findIndex((a) => a.fromItem === 'x');
    assert.equal(sheetCrawlerFromWorld(w, 'p', catalog).attacks[which(sheetCrawlerFromWorld(w, 'p', catalog))].rank, 3, `${b.id} uses ${skillForBase(b.id)}`);
    w = swing(w, 6, seeded(3), NOW, which);
    assert.equal(w.crawlers.p.skills.length, 1, `${b.id} didn’t teach a second skill`);
    assert.ok(w.crawlers.p.skills[0].pts > 0 || w.crawlers.p.skills[0].rank > 3);
  }
});

test('passive skills and nonsense names never train', () => {
  let w = inHallway({ skills: [{ name: 'Night Vision', rank: 1, type: 'Passive' }] });
  w.crawlers.p.pendingRoll = { id: 'r1', kind: 'ai', label: 'x', expr: '1d20', difficulty: 5, skill: 'Night Vision' };
  w = reduceWorld(w, { type: 'world/roll-resolve', playerId: 'p' }, { catalog, now: NOW, rng: () => 1 }).world;
  assert.equal(w.crawlers.p.skills[0].pts, undefined);
  w.crawlers.p.pendingRoll = { id: 'r2', kind: 'ai', label: 'x', expr: '1d20', difficulty: 5, skill: '<b>9</b>' };
  w = reduceWorld(w, { type: 'world/roll-resolve', playerId: 'p' }, { catalog, now: NOW, rng: () => 1 }).world;
  assert.deepEqual(Object.keys(w.crawlers.p.learning || {}), []);
});

test('nothing training writes can be refused by Firebase', () => {
  let w = inHallway();
  for (const skill of ['Lock/Picking', 'A.B', 'Tinkering', 'First [Aid]']) {
    w.crawlers.p.pendingRoll = { id: skill, kind: 'ai', label: 'x', expr: '1d20', difficulty: 5, skill, stat: 'dex' };
    w = reduceWorld(w, { type: 'world/roll-resolve', playerId: 'p' }, { catalog, now: NOW, rng: () => 1 }).world;
  }
  w = swing(w, 10, seeded(4));
  const walk = (o, at) => { for (const [k, v] of Object.entries(o)) { assert.ok(!/[.#$/[\]]/.test(k), at + k); assert.notEqual(v, undefined, at + k); assert.ok(typeof v !== 'number' || Number.isFinite(v), at + k); if (v && typeof v === 'object') walk(v, at + k + ' > '); } };
  walk(w.crawlers.p, '');
  assert.ok(w.crawlers.p.learning.tinkering);
});
