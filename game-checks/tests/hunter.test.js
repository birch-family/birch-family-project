import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HUNTER_SECS, HUNTER_GROUPS, HUNTER_ITEMS } from '../src/hunter.js';
import { ITEMS } from '../src/items.js';

const lua = readFileSync(new URL('../addon/WarlockSixty/WarlockSixty.lua', import.meta.url), 'utf8');

test('the Hunter route: unique IDs, valid sections and groups', () => {
  const ids = HUNTER_ITEMS.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length, 'item IDs are unique');
  for (const i of HUNTER_ITEMS) {
    assert.ok(i.id.startsWith('h-'), `${i.id}: Hunter items start with h- so they never meet a Warlock tick`);
    assert.ok(!ITEMS.some((w) => w.id === i.id), `${i.id} is not a Warlock item ID`);
    assert.ok(HUNTER_SECS.some((s) => s.id === i.s), `${i.id}: known section`);
    assert.ok(Number.isInteger(i.g) && i.g >= 0 && i.g < HUNTER_GROUPS.length, `${i.id}: known group`);
    assert.ok(i.t && i.n, `${i.id}: title and note`);
  }
});

test('the Hunter route lists each quest once, and says why to skip one', () => {
  const seen = new Map();
  for (const i of HUNTER_ITEMS) {
    if (!i.qs) continue;
    assert.ok(i.qs.some((q) => q.take), `${i.id}: at least one quest to take`);
    for (const q of i.qs) {
      assert.ok(Number.isInteger(q.q) && q.q > 0, `${i.id}: ${q.t} has a quest ID`);
      assert.ok(!seen.has(q.q), `quest ${q.q} (${q.t}) is in both ${seen.get(q.q)} and ${i.id}`);
      seen.set(q.q, i.id);
      assert.equal(typeof q.take, 'boolean', `${q.q}: take or skip`);
      assert.ok(q.t && q.n, `${q.q}: a name and a note (where it is, or why to skip it)`);
    }
  }
  assert.ok(seen.size >= 80, `the 10-20 route covers the hubs (${seen.size} quests)`);
});

test('every key the Hunter route listens for is one the addon records', () => {
  for (const i of HUNTER_ITEMS) {
    for (const k of i.ev || []) {
      assert.ok(lua.includes(`"${k}"`), `${i.id}: the addon records ${k}`);
    }
  }
});
