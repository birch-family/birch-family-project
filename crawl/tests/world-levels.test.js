// XP and levels in Crawl World: kills add XP, XP adds up to levels, and the player can always see
// how far the next one is.
import test from 'node:test';
import assert from 'node:assert/strict';

import { xpForLevel, levelForXp, xpProgress } from '../src/world/levels.js';
import { buildWorldCatalog, createWorld, migrateWorld, reduceWorld, sheetCrawlerFromWorld, worldRosterSummary } from '../src/world/state.js';

const T0 = 1_800_000_000_000;
const catalog = buildWorldCatalog();
const register = (w = createWorld({ now: T0 }), playerId = 'p1') => reduceWorld(w, { type: 'world/register', playerId, name: 'Testy' }, { catalog, now: T0 }).world;

/** Kill whatever is in the hallway with maximum rolls; returns the world afterwards. */
function killScout(world, now = T0 + 1000) {
  let w = structuredClone(world);
  Object.assign(w.crawlers.p1, { roomId: 'hallway', hp: 20 });
  const rng = (sides) => sides;
  for (let i = 0; i < 12; i += 1) {
    const mob = w.rooms.hallway.mobs.find((m) => !m.down);
    if (!mob) return w;
    const res = reduceWorld(w, { type: 'world/attack', playerId: 'p1', mobId: mob.id, attackIndex: 0 }, { catalog, now: now + i, rng });
    assert.ok(res.ok, res.error);
    w = res.world;
  }
  throw new Error('nothing died');
}

test('each level costs 100 XP more than the last', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(xpForLevel), [0, 100, 300, 600, 1000]);
  assert.deepEqual([0, 99, 100, 299, 300, 1000].map(levelForXp), [1, 1, 2, 2, 3, 5]);
});

test('progress says how much XP this level needs and how much is left', () => {
  assert.deepEqual(xpProgress(0), { level: 1, xp: 0, into: 0, need: 100, left: 100, pct: 0 });
  assert.deepEqual(xpProgress(150), { level: 2, xp: 150, into: 50, need: 200, left: 150, pct: 25 });
  for (const junk of [undefined, null, NaN, -5, 'lots']) assert.equal(xpProgress(junk).level, 1, String(junk));
});

test('a kill that crosses the line levels the crawler up and says so', () => {
  const w = register();
  w.crawlers.p1.xp = 90;
  const after = killScout(w);
  const me = after.crawlers.p1;
  assert.equal(me.xp, 105);
  assert.equal(me.level, 2);
  assert.ok(me.feed.some((f) => /Level 2/.test(f.text)), 'the player is told');
  assert.ok(after.ticker.some((t) => /Testy.*Level 2/.test(t.text)), 'so is everyone else');
});

test('a kill that does not cross the line leaves the level alone', () => {
  const me = killScout(register()).crawlers.p1;
  assert.equal(me.xp, 15);
  assert.equal(me.level, 1);
  assert.ok(!me.feed.some((f) => /Level \d/.test(f.text)));
});

test('the sheet and the roster show the level and the progress', () => {
  const w = register();
  Object.assign(w.crawlers.p1, { xp: 150, level: 2 });
  const sheet = sheetCrawlerFromWorld(w, 'p1', catalog);
  assert.equal(sheet.level, 2);
  assert.deepEqual(sheet.xpProgress, xpProgress(150));
  assert.equal(worldRosterSummary(w, 'p1', T0)[0].level, 2);
});

test('XP earned before levels existed counts, and loading twice changes nothing more', () => {
  const w = register();
  Object.assign(w.crawlers.p1, { xp: 320, level: 1 });
  const once = migrateWorld(w, { now: T0 });
  assert.equal(once.crawlers.p1.level, 3);
  assert.equal(once.crawlers.p1.xp, 320);
  assert.equal(once.crawlers.p1.feed.filter((f) => /Level 3/.test(f.text)).length, 1);
  assert.deepEqual(migrateWorld(once, { now: T0 }), once);
});

test('a crawler who starts above level 1 keeps that level and progresses from it', () => {
  const pack = buildWorldCatalog({ items: [], campaign: { pregens: [{ id: 'vet', name: 'Vet', level: 3, stats: {}, attacks: [], skills: [], inventory: [] }] } });
  const w = reduceWorld(createWorld({ now: T0 }), { type: 'world/register', playerId: 'p1', pregenId: 'vet' }, { catalog: pack, now: T0 }).world;
  assert.equal(w.crawlers.p1.level, 3);
  assert.equal(xpProgress(w.crawlers.p1.xp).level, 3);
  assert.equal(migrateWorld(w, { now: T0 }).crawlers.p1.level, 3);
});
