import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';
import { nextMove } from '../src/autopilot.js';
import { tallySteps, verdictOf, showMs, rollMs, paceSpeed, stakesOf, MOMENT_MS, downSound } from '../src/showtime.js';

const pack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));
const idx = indexPack(pack);

const d20 = (value, extra = {}) => ({ kind: 'roll', purpose: 'to-hit', faces: [{ sides: 20, value }], kept: null, mod: 3, total: value + 3, natural: value === 20 ? 'max' : value === 1 ? 'min' : null, bonuses: [], ...extra });

test('a to-hit roll counts up one step at a time: the die, the bonus, the total, the number it needed', () => {
  const steps = tallySteps(d20(12, { made: true, need: 14, vs: 'Pretzel Goblin 1' }));
  assert.deepEqual(steps.map((s) => s.key), ['natural', 'mod', 'total', 'target']);
  assert.deepEqual(steps.map((s) => s.value), [12, 15, 15, 15]);
  assert.equal(steps[1].text, '+3');
  assert.equal(steps[1].label, 'Attack bonus');
  assert.equal(steps[3].label, 'Needs 14');
  assert.equal(steps[3].ok, true);
  assert.equal(steps[3].text, '15 ≥ 14 ✓');
});

test('a miss says so with both numbers, and a penalty shows as a minus', () => {
  const steps = tallySteps(d20(5, { mod: -2, total: 3, made: false, need: 11, purpose: 'evade', vs: 'Pretzel Goblin 2' }));
  assert.equal(steps[1].label, 'Penalty');
  assert.equal(steps[1].text, '−2');
  assert.equal(steps.at(-1).label, 'Needs 11');
  assert.equal(steps.at(-1).ok, false);
  assert.equal(steps.at(-1).text, '3 < 11 ✗');
});

test('a natural 20 or 1 beats the numbers, and says so', () => {
  assert.equal(tallySteps(d20(20, { made: true, need: 30 })).at(-1).text, 'Natural 20 ✓');
  assert.equal(tallySteps(d20(1, { mod: 15, total: 16, made: false, need: 12 })).at(-1).text, 'Natural 1 ✗');
});

test('the phone’s own dice work the verdict out from the number it needs', () => {
  assert.equal(tallySteps(d20(9, { need: 12 })).at(-1).text, '12 ≥ 12 ✓');
  assert.equal(tallySteps({ kind: 'roll', purpose: 'check', faces: [{ sides: 20, value: 4 }], kept: null, mod: 1, total: 5, natural: null, need: 10 }).at(-1).label, 'Needs 10');
  // nothing to measure against: no verdict line
  assert.equal(tallySteps(d20(9)).at(-1).key, 'total');
  assert.equal(stakesOf(d20(9, { name: 'Rosa', vs: 'Goblin', need: 14 })).text, 'Rosa attacks Goblin: 14 or more and it\'s a hit, then damage');
});

test('advantage shows both dice and the one that counts; help from others is its own step', () => {
  const f = { kind: 'roll', purpose: 'check', faces: [{ sides: 20, value: 6 }, { sides: 20, value: 15 }], kept: 1, mod: 2, total: 21, natural: null, bonuses: [{ label: 'Theo intervenes', value: 4 }] };
  const steps = tallySteps(f);
  assert.deepEqual(steps.map((s) => s.key), ['keep', 'mod', 'bonus', 'total']);
  assert.equal(steps[0].text, '6 & 15 → 15');
  assert.match(steps[0].label, /Advantage/);
  assert.equal(steps[2].label, 'Theo intervenes');
  assert.equal(steps.at(-1).value, 21);
});

test('damage dice add up and end on the damage', () => {
  const steps = tallySteps({ kind: 'roll', purpose: 'damage', faces: [{ sides: 6, value: 4 }, { sides: 6, value: 2 }], kept: null, mod: 1, total: 7 });
  assert.deepEqual(steps.map((s) => [s.key, s.text]), [['dice', '4 + 2 = 6'], ['mod', '+1'], ['total', '7']]);
  assert.equal(steps.at(-1).label, 'Damage');
  const one = tallySteps({ kind: 'roll', purpose: 'damage', faces: [{ sides: 4, value: 3 }], kept: null, mod: 0, total: 3 });
  assert.deepEqual(one.map((s) => [s.label, s.text]), [['Damage', '3']]);
});

test('a natural 20 is called out on the die itself', () => {
  assert.equal(tallySteps(d20(20))[0].label, 'Natural 20!');
  assert.equal(tallySteps(d20(20))[0].big, true);
});

test('the verdicts', () => {
  assert.equal(verdictOf({ kind: 'hit', degree: 'crit' }).text, 'CRITICAL HIT!');
  assert.equal(verdictOf({ kind: 'miss', degree: 'fail' }).text, 'MISS');
  assert.equal(verdictOf({ kind: 'evaded', half: true }).text, 'HALF DAMAGE');
  assert.equal(verdictOf({ kind: 'degree', name: 'Near miss', success: false }).tone, 'bad');
  assert.equal(verdictOf({ kind: 'chat' }), null);
});

test('the show takes longer for more dice and steps, and less at a quicker pace', () => {
  assert.ok(rollMs(d20(12, { made: true })) > rollMs({ kind: 'roll', purpose: 'damage', faces: [{ sides: 4, value: 3 }], mod: 0, total: 3 }));
  const fx = [d20(12, { made: true, byPlayer: true }), { kind: 'hit' }, { kind: 'chat' }, { kind: 'damage', amount: 0 }];
  const slow = showMs(fx, 'slow');
  assert.equal(slow, rollMs(fx[0]) + MOMENT_MS.hit);
  assert.equal(showMs(fx, 'quick'), Math.round(slow / paceSpeed('quick')));
  assert.equal(showMs([{ kind: 'phase', quiet: true }]), 0);
  // in Slow-mo a roll nobody at the table made (a companion's, a monster's) plays at Normal speed
  const theirs = d20(12, { made: true });
  assert.equal(showMs([theirs], 'slow'), Math.round(rollMs(theirs) / paceSpeed('normal')));
  assert.equal(showMs([theirs], 'quick'), Math.round(rollMs(theirs) / paceSpeed('quick')), 'never slower than the pace');
});

test('the GM picks the fight pace; a fight notes when the TV will be done showing it', () => {
  let s = createGame(pack);
  assert.equal(s.fightPace, 'slow');
  assert.match(reduce(s, idx, { type: 'fight-pace', pace: 'warp' }, 1000).error, /Slow-mo/);
  assert.ok(reduce(s, idx, { type: 'fight-pace', pace: 'quick', by: 'p1' }, 1000).error, 'only the GM');
  s = reduce(s, idx, { type: 'fight-pace', pace: 'normal' }, 1000).state;
  assert.equal(s.fightPace, 'normal');
  assert.equal(s.showUntil, 0, 'nothing to show outside a fight');
  const r = reduce(s, idx, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }, 5000);
  assert.equal(r.state.showUntil, 5000 + showMs(r.fx, 'normal'));
  assert.ok(r.state.showUntil > 5000 + 3000, 'the fight\'s opening takes a few seconds');
});

test('autopilot waits for the TV to finish showing a fight before its next move', () => {
  let s = createGame(pack);
  s = reduce(s, idx, { type: 'autopilot', on: true }, 1000).state;
  const r = reduce(s, idx, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }, 5000);
  s = r.state;
  const m = nextMove(s, idx, { now: 5000 });
  assert.ok(m.at >= s.showUntil, `next move at ${m.at}, show until ${s.showUntil}`);
  // outside a fight the show time doesn't hold anything up
  const calm = { ...s, encounter: null, showUntil: 99_999_999 };
  const m2 = nextMove(calm, idx, { now: 5000 });
  assert.ok(!m2 || m2.at === null || m2.at < 99_999_999);
});

test('downSound picks primate gory splat for baboons/apes, monster splat for other mobs, and down for crawlers', () => {
  assert.equal(downSound({ kind: 'down', monster: true, name: 'Battle Baboon 1' }), 'baboon-kill');
  assert.equal(downSound({ kind: 'down', monster: true, name: 'General Kong' }), 'baboon-kill');
  assert.equal(downSound({ kind: 'down', monster: true, name: 'Pretzel Goblin 2' }), 'monster-kill');
  assert.equal(downSound({ kind: 'down', monster: false, name: 'Carl' }), 'down');
  assert.equal(downSound({ kind: 'down', name: 'Yolanda' }), 'down');
});
