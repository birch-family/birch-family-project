import { test } from 'node:test';
import assert from 'node:assert/strict';
import { degreeOf, difficultyFor, statModFor, combineAdvantage, healthDamage, areaDamage, slotSize, isSuccess, encounterSize } from '../src/rules.js';

test('degrees of success by margin, with naturals beating everything', () => {
  assert.equal(degreeOf(25, 15), 'amazing', 'beat by 10');
  assert.equal(degreeOf(24, 15), 'success', 'beat by 9');
  assert.equal(degreeOf(15, 15), 'success', 'meeting it is enough');
  assert.equal(degreeOf(14, 15), 'near');
  assert.equal(degreeOf(13, 15), 'near', 'missed by 2');
  assert.equal(degreeOf(12, 15), 'fail', 'missed by 3');
  assert.equal(degreeOf(6, 15), 'fail', 'missed by 9');
  assert.equal(degreeOf(5, 15), 'major', 'missed by 10');
  assert.equal(degreeOf(3, 30, 'max'), 'crit', 'a natural 20 always works');
  assert.equal(degreeOf(40, 10, 'min'), 'fumble', 'a natural 1 always fails');
  assert.equal(degreeOf(12, null), null, 'no Difficulty, no degree');
  assert.equal(isSuccess('amazing'), true);
  assert.equal(isSuccess('near'), false);
});

test('standard Difficulties', () => {
  assert.equal(difficultyFor('stat', 1), 11);
  assert.equal(difficultyFor('unopposed', 2), 14);
  assert.equal(difficultyFor('opposed', 1, 3), 14);
});

test('stat modifiers come from the table', () => {
  assert.equal(statModFor(2), 1);
  assert.equal(statModFor(3), 2);
  assert.equal(statModFor(5), 2);
  assert.equal(statModFor(6), 3);
  assert.equal(statModFor(19), 4);
  assert.equal(statModFor(300), 10);
});

test('advantage and disadvantage cancel and never stack', () => {
  assert.equal(combineAdvantage(['adv', 'adv']), 'adv');
  assert.equal(combineAdvantage(['adv', 'dis']), null);
  assert.equal(combineAdvantage(['dis']), 'dis');
  assert.equal(combineAdvantage([]), null);
});

test('health bar damage: DR first, then whole slots; leftovers are lost', () => {
  // 14 damage into slots of 3: four slots, 2 ignored
  assert.equal(healthDamage({ amount: 14, slot: 3 }).loss, 12);
  assert.equal(healthDamage({ amount: 14, slot: 3 }).slots, 4);
  // 4 damage against DR 3 and slots of 4: nothing
  assert.equal(healthDamage({ amount: 4, dr: 3, slot: 4 }).loss, 0);
  // fire resistance after DR halves and rounds down: 23 − 3 = 20 → 10, slots of 4 → 2 slots
  const r = healthDamage({ amount: 23, dr: 3, resist: true, slot: 4 });
  assert.equal(r.final, 10);
  assert.equal(r.loss, 8);
  assert.equal(healthDamage({ amount: 7, dr: 5, bypassDR: true, slot: 1 }).loss, 7, 'damage over time ignores DR');
  assert.equal(healthDamage({ amount: 6, vulnerable: true, slot: 1 }).loss, 12);
  assert.equal(healthDamage({ amount: 6, immune: true, slot: 1 }).loss, 0);
  assert.equal(healthDamage({ amount: 5, slot: 2, slotDamage: false }).loss, 5);
  assert.equal(slotSize(20, 10), 2);
});

test('area damage: evading halves it, the splash zone halves it again', () => {
  assert.equal(areaDamage(9), 9);
  assert.equal(areaDamage(9, { evaded: true }), 4);
  assert.equal(areaDamage(9, { splash: true }), 4);
  assert.equal(areaDamage(9, { splash: true, evaded: true }), 2);
});

test('fight size can follow the number of crawlers playing', () => {
  assert.equal(encounterSize({ count: 3 }, 2), 3, 'a plain count ignores the party');
  assert.equal(encounterSize({}, 4), 1);
  assert.equal(encounterSize({ perCrawler: 2 }, 4), 8);
  assert.equal(encounterSize({ perCrawler: 2 }, 3), 6, 'someone called in sick');
  assert.equal(encounterSize({ perCrawler: 1, count: 1 }, 3), 4);
  assert.equal(encounterSize({ perCrawler: 0.5 }, 3), 2, 'halves round up');
  assert.equal(encounterSize({ perCrawler: 2 }, 0), 2, 'never zero');
});
