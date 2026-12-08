import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDice, formatDice, withMod, withAdvantage, doubleDice, hasD20, dieList, rollDice, scoreFaces, secureRandomInt } from '../src/dice.js';

test('parses the shapes written on character sheets', () => {
  assert.deepEqual(parseDice('1d20+6'), { dice: [{ count: 1, sides: 20 }], mod: 6, keep: null });
  assert.deepEqual(parseDice('d10 + 3'), { dice: [{ count: 1, sides: 10 }], mod: 3, keep: null });
  assert.deepEqual(parseDice('1d4-1'), { dice: [{ count: 1, sides: 4 }], mod: -1, keep: null });
  assert.deepEqual(parseDice('2d6+1d6'), { dice: [{ count: 3, sides: 6 }], mod: 0, keep: null });
  assert.deepEqual(parseDice('5'), { dice: [], mod: 5, keep: null });
});

test('rejects things that are not dice', () => {
  for (const bad of ['', 'banana', '1d1', '1d20++3', '-1d6', '41d6', 'd', '1d20kh1', '2d20kh1+1d6', '1d6+2d20kh1']) {
    assert.throws(() => parseDice(bad), `${bad} should be rejected`);
  }
});

test('formats back to readable text, biggest die first', () => {
  assert.equal(formatDice(parseDice('3+1d4+1d10')), '1d10+1d4+3');
  assert.equal(formatDice(parseDice('1d20-2')), '1d20-2');
  assert.equal(withMod('1d20', 6), '1d20+6');
  assert.equal(withMod('1d10+3', -3), '1d10');
});

test('dieList gives one entry per physical die', () => {
  assert.deepEqual(dieList(parseDice('2d6+1d20')), [{ sides: 20 }, { sides: 6 }, { sides: 6 }]);
});

test('rollDice adds the modifier and flags a natural 20 or 1', () => {
  const r = rollDice(parseDice('1d20+6'), () => 20);
  assert.equal(r.total, 26);
  assert.equal(r.natural, 'max');
  assert.equal(rollDice(parseDice('1d20'), () => 1).natural, 'min');
  assert.equal(rollDice(parseDice('2d6'), () => 6).natural, null);
});

test('scoreFaces scores real dice and refuses impossible faces', () => {
  const r = scoreFaces(parseDice('1d10+3'), [7]);
  assert.equal(r.total, 10);
  assert.throws(() => scoreFaces(parseDice('1d20'), [21]));
  assert.throws(() => scoreFaces(parseDice('1d20'), [0]));
  assert.throws(() => scoreFaces(parseDice('2d6'), [3]));
});

test('secureRandomInt stays on the die and reaches every face', () => {
  const seen = new Set();
  for (let i = 0; i < 2000; i += 1) {
    const v = secureRandomInt(6);
    assert.ok(v >= 1 && v <= 6);
    seen.add(v);
  }
  assert.equal(seen.size, 6);
});

test('Advantage and Disadvantage roll two d20s and keep one', () => {
  assert.equal(withAdvantage('1d20+5', 'adv'), '2d20kh1+5');
  assert.equal(withAdvantage('1d20+5', 'dis'), '2d20kl1+5');
  assert.equal(withAdvantage('1d20+5', null), '1d20+5');
  assert.equal(withAdvantage('2d6', 'adv'), '2d6', 'only a single d20 gets advantage');
  const spec = parseDice('2d20kh1+5');
  assert.deepEqual(spec, { dice: [{ count: 2, sides: 20 }], mod: 5, keep: 'high' });
  const hi = scoreFaces(spec, [4, 17]);
  assert.equal(hi.total, 22);
  assert.equal(hi.kept, 1);
  const lo = scoreFaces(parseDice('2d20kl1+5'), [4, 17]);
  assert.equal(lo.total, 9);
  assert.equal(lo.kept, 0);
  assert.equal(withMod('2d20kl1+5', -2), '2d20kl1+3', 'keeps the keep');
});

test('a natural 20 or 1 counts only on the d20 that is kept', () => {
  assert.equal(scoreFaces(parseDice('2d20kh1'), [20, 1]).natural, 'max');
  assert.equal(scoreFaces(parseDice('2d20kl1'), [20, 1]).natural, 'min');
  assert.equal(scoreFaces(parseDice('2d20kh1'), [1, 12]).natural, null, 'the 1 was thrown away');
});

test('critical damage doubles the dice, not the modifier', () => {
  assert.equal(doubleDice('1d10+3'), '2d10+3');
  assert.equal(doubleDice('2d6+1d4'), '4d6+2d4');
});

test('hasD20 spots rolls that can crit', () => {
  assert.equal(hasD20('1d20+4'), true);
  assert.equal(hasD20('2d20kh1+4'), true);
  assert.equal(hasD20('1d8+2'), false);
  assert.equal(hasD20('2d20'), false);
  assert.equal(hasD20('nonsense'), false);
});
