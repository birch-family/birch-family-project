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
      assert.ok(Number.isInteger(s.n) && s.n >= 0, `${p.key} ${s.t}: a craft count`);
      assert.ok(s.t && s.src, `${p.key} ${s.from}: a recipe and where it comes from`);
      if (s.n > 0) {
        assert.ok(s.sp > 0 && s.mats.length > 0, `${p.key} ${s.t}: a spell ID and materials`);
        for (const m of s.mats) assert.ok(Number.isInteger(m.id) && m.id > 0 && m.t && Number.isInteger(m.n) && m.n > 0, `${p.key} ${s.t}: ${m.t}`);
      }
    });
  }
  assert.equal(lw.steps.length, 25, 'Wowhead\'s 25 Leatherworking steps');
  assert.equal(ench.steps.length, 22, 'Wowhead\'s 22 Enchanting steps');
});

test('an item ID always has the same name, and every vendor item is one the routes use', () => {
  const names = new Map();
  for (const p of PROFESSIONS) for (const s of p.steps) for (const m of s.mats) {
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
  assert.equal(lw.steps[stepAt(lw, 30)].t, 'Light Armor Kit', 'at the top of a step, the next one');
  assert.equal(lw.steps[stepAt(lw, 87)].t, 'Fine Leather Belt');
  assert.equal(stepAt(lw, 300), lw.steps.length, 'done');
  const belt = lw.steps[stepAt(lw, 87)];
  assert.equal(craftsLeft(belt, 85), 20);
  assert.equal(craftsLeft(belt, 87), 18, '13 of 15 points to go: 18 of 20 crafts');
  assert.equal(craftsLeft(belt, 99), 2);
  assert.equal(craftsLeft(ench.steps[1], 10), 0, 'disenchanting crafts nothing');
});

test('the next five steps, what they need, and what to buy (same numbers as the game simulator)', () => {
  const { steps, shop } = nextSteps(lw, 87, { 2318: 30, 2319: 50 });
  assert.equal(SHOW_STEPS, 5);
  assert.deepEqual(steps.map((s) => `${s.from}-${s.to}`), ['85-100', '100-115', '115-118', '118-125', '125-135']);
  assert.equal(steps[0].left, 18);
  assert.deepEqual(steps[0].mats.map((m) => [m.t, m.need, m.vendor]), [['Light Leather', 108, false], ['Coarse Thread', 36, true]]);
  assert.deepEqual(shop.map((e) => [e.t, e.buy]), [['Light Leather', 78], ['Medium Leather', 158], ['Fine Leather Belt', 7], ['Cured Medium Hide', 7], ['Heavy Hide', 10]]);
  assert.ok(!shop.some((e) => VENDOR.has(e.id)), 'thread, dye and salt are left off');
  const end = nextSteps(lw, 290);
  assert.equal(end.steps.length, 1, 'near the end there are fewer than five');
  assert.equal(nextSteps(lw, 300).steps.length, 0);
  assert.deepEqual(nextSteps(lw, 87, { 2318: 999, 2319: 999, 4246: 99, 4233: 99, 4235: 99 }).shop, [], 'nothing to buy when you have it all');
});
