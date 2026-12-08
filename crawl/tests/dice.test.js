import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDice, formatDice, withMod, dieList, rollDice, scoreFaces, secureRandomInt } from '../src/dice.js';

test('parses the shapes written on character sheets', () => {
  assert.deepEqual(parseDice('1d20+6'), { dice: [{ count: 1, sides: 20 }], mod: 6 });
  assert.deepEqual(parseDice('d10 + 3'), { dice: [{ count: 1, sides: 10 }], mod: 3 });
  assert.deepEqual(parseDice('1d4-1'), { dice: [{ count: 1, sides: 4 }], mod: -1 });
  assert.deepEqual(parseDice('2d6+1d6'), { dice: [{ count: 3, sides: 6 }], mod: 0 });
  assert.deepEqual(parseDice('5'), { dice: [], mod: 5 });
});

test('rejects things that are not dice', () => {
  for (const bad of ['', 'banana', '1d1', '1d20++3', '-1d6', '30d6', 'd']) {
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
