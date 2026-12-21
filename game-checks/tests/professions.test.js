import test from 'node:test';
import assert from 'node:assert/strict';
import { PROFESSIONS, VENDOR, PROF_RANKS, SHOW_STEPS, stepAt, craftsLeft, nextSteps } from '../src/professions.js';
import { HUNTER_ITEMS } from '../src/hunter.js';

const lw = PROFESSIONS.find((p) => p.key === 'leatherworking');
const ench = PROFESSIONS.find((p) => p.key === 'enchanting');

test('each route runs from 1 to 300 with no gaps, and every step says what to make and with what', () => {
  for (const p of PROFESSIONS) {
    assert.equal(p.steps[0].from, 1, `${p.key} starts at 1`);
    assert.equal(p.steps.at(-1).to, 300, `${p.key} ends at 300`);
    p.steps.forEach((s, i) => {
      if (i > 0) assert.equal(s.from, p.steps[i - 1].to, `${p.key} ${s.from}: follows on from the step before`);
      assert.ok(s.to > s.from, `${p.key} ${s.from}-${s.to}: raises the skill`);
      assert.ok(Number.isInteger(s.n) && s.n >= 0 && Number.isInteger(s.safe) && s.safe >= s.n, `${p.key} ${s.t}: a craft count, and a safe count no lower`);
      assert.ok(s.t && s.src, `${p.key} ${s.from}: a recipe and where it comes from`);
      if (s.n > 0) {
        assert.ok(s.sp > 0 && s.mats.length > 0, `${p.key} ${s.t}: a spell ID and materials`);
        for (const m of s.mats) assert.ok(Number.isInteger(m.id) && m.id > 0 && m.t && Number.isInteger(m.n) && m.n > 0, `${p.key} ${s.t}: ${m.t}`);
      }
      if (s.tool) assert.ok(s.tool.id > 0 && s.tool.sp > 0 && s.tool.t && s.tool.mats.length > 0, `${p.key} ${s.t}: its rod`);
    });
  }
  assert.equal(lw.steps.length, 17, 'the planner\'s 17 Leatherworking steps');
  assert.equal(ench.steps.length, 11, 'the planner\'s 11 Enchanting steps');
  assert.deepEqual(ench.steps.filter((s) => s.tool).map((s) => `${s.from} ${s.tool.t}`),
    ['1 Runed Copper Rod', '132 Runed Silver Rod', '164 Runed Golden Rod', '214 Runed Truesilver Rod'], 'each rod is made before the first step that needs it');
});

test('an item ID always has the same name, and every vendor item is one the routes use', () => {
  const names = new Map();
  for (const p of PROFESSIONS) for (const s of p.steps) for (const m of [...s.mats, ...(s.tool ? s.tool.mats : [])]) {
    if (names.has(m.id)) assert.equal(m.t, names.get(m.id), `item ${m.id}`);
    names.set(m.id, m.t);
  }
  for (const id of VENDOR) assert.ok(names.has(id), `vendor item ${id} is used`);
});

test('the Hunter checklist has a row for each profession, and the trainer ranks reach 300', () => {
  for (const p of PROFESSIONS) assert.ok(HUNTER_ITEMS.some((i) => i.prof === p.key && i.n), p.key);
  assert.deepEqual(PROF_RANKS.map((r) => r.cap), [75, 150, 225, 300]);
});

test('the step for a skill, and the crafts left in it', () => {
  assert.equal(stepAt(lw, 0), 0, 'not learned yet: the first step');
  assert.equal(stepAt(lw, 1), 0);
  assert.equal(lw.steps[stepAt(lw, 30)].t, 'Light Armor Kit', 'inside a step, that step');
  assert.equal(lw.steps[stepAt(lw, 40)].t, 'Cured Light Hide', 'at the top of a step, the next one');
  assert.equal(lw.steps[stepAt(lw, 100)].t, 'Gray Leather Boots', 'at 100: Gray Leather Boots (98-105), as in Wowhead\'s planner');
  assert.equal(lw.steps[stepAt(lw, 100) + 1].t, 'Nimble Leather Gloves', 'then Nimble Leather Gloves (105-125)');
  assert.equal(stepAt(lw, 300), lw.steps.length, 'done');
  const boots = lw.steps[stepAt(lw, 100)];
  assert.equal(craftsLeft(boots, 98), 7);
  assert.equal(craftsLeft(boots, 100), 5, '5 of 7 points to go: 5 of 7 crafts');
  assert.equal(craftsLeft(boots, 104), 1);
  assert.equal(craftsLeft(ench.steps[1], 10), 0, 'disenchanting crafts nothing');
});

test('the next five steps, what they need, and what to buy (same numbers as the game simulator)', () => {
  const { steps, shop } = nextSteps(lw, 100, { 2318: 30, 2319: 50 });
  assert.equal(SHOW_STEPS, 5);
  assert.deepEqual(steps.map((s) => `${s.from}-${s.to} ${s.t}`), ['98-105 Gray Leather Boots', '105-125 Nimble Leather Gloves', '125-139 Cured Heavy Hide', '139-155 Heavy Armor Kit', '155-175 Frost Leather Cloak']);
  assert.equal(steps[0].left, 5);
  assert.deepEqual(steps[0].mats.map((m) => [m.t, m.need, m.vendor]), [['Medium Leather', 20, false], ['Fine Thread', 10, true], ['Gray Dye', 5, true]]);
  assert.deepEqual(shop.map((e) => [e.t, e.buy]), [['Medium Leather', 90], ['Elixir of Minor Agility', 20], ['Heavy Hide', 14], ['Heavy Leather', 215], ['Elemental Earth', 40], ['Elemental Water', 40]]);
  assert.ok(!shop.some((e) => VENDOR.has(e.id)), 'thread, dye and salt are left off');
  const end = nextSteps(lw, 290);
  assert.equal(end.steps.length, 2, 'near the end there are fewer than five');
  assert.equal(nextSteps(lw, 300).steps.length, 0);
  assert.deepEqual(nextSteps(lw, 100, { 2319: 999, 2457: 99, 4235: 99, 4234: 999, 7067: 99, 7070: 99 }).shop, [], 'nothing to buy when you have it all');
});

test('an enchanting rod\'s materials count until the rod is in your bags or bank', () => {
  const { steps, shop } = nextSteps(ench, 75);
  assert.deepEqual(steps.map((s) => `${s.from}-${s.to}`), ['20-89', '89-103', '103-132', '132-164', '164-189']);
  assert.equal(steps[0].left, 15, '14 of 69 points to go: 15 of 70 crafts');
  const silver = steps[3];
  assert.ok(silver.rod);
  assert.deepEqual(silver.mats.filter((m) => m.tool).map((m) => [m.t, m.need]), [['Silver Rod', 1], ['Strange Dust', 3], ['Lesser Magic Essence', 4], ['Shadowgem', 1]], 'made once: not scaled by the crafts');
  assert.deepEqual(shop.map((e) => [e.t, e.buy]), [['Lesser Magic Essence', 35], ['Strange Dust', 32], ['Small Glimmering Shard', 29], ['Soul Dust', 60], ['Silver Rod', 1], ['Shadowgem', 1], ['Golden Rod', 1], ['Iridescent Pearl', 1], ['Greater Astral Essence', 1]]);
  const made = nextSteps(ench, 75, { 6339: 1, 11130: 1 });
  assert.ok(!made.steps.some((s) => s.rod || s.mats.some((m) => m.tool)), 'with both rods made, none of their materials');
  assert.deepEqual(made.shop.map((e) => [e.t, e.buy]), [['Lesser Magic Essence', 31], ['Strange Dust', 29], ['Small Glimmering Shard', 29], ['Soul Dust', 59]]);
  assert.ok(nextSteps(ench, 0).steps[0].rod, 'a new enchanter makes the Runed Copper Rod first');
});
