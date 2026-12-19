import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tally, decide, record } from '../src/campaign/crossroads.js';
import { createRng } from '../src/campaign/rng.js';

const FORK = {
  id: 'fork',
  kind: 'route',
  options: [
    { id: 'left', label: 'The flooded street', split: true },
    { id: 'right', label: 'The alley', split: true },
    { id: 'back', label: 'Go back' },
  ],
};

test('tally counts only the voters who get a say', () => {
  const t = tally(FORK, { a: 'left', b: 'right', c: 'left', stranger: 'right' }, ['a', 'b', 'c']);
  assert.deepEqual(t.counts, { left: 2, right: 1, back: 0 });
  assert.deepEqual(t.leaders, ['left']);
  assert.equal(t.tie, false);
  assert.deepEqual(tally(FORK, { a: 'left' }, ['a', 'b']).missing, ['b']);
  assert.deepEqual(tally(FORK, { a: 'nonsense' }, ['a']).leaders, []);
});

test('the majority wins and the dissent is remembered', () => {
  const d = decide(FORK, { a: 'left', b: 'right', c: 'left' }, ['a', 'b', 'c']);
  assert.equal(d.choice, 'left');
  assert.equal(d.how, 'majority');
  assert.deepEqual(d.dissent, [{ crawler: 'b', option: 'right' }]);
  assert.equal(d.canSplit, true, 'both sides allow splitting the party');
  assert.deepEqual(record(FORK, d, 12.5), { id: 'fork', kind: 'route', choice: 'left', how: 'majority', dissent: [{ crawler: 'b', option: 'right' }], hour: 12.5 });
  const back = decide(FORK, { a: 'left', b: 'back', c: 'left' }, ['a', 'b', 'c']);
  assert.equal(back.canSplit, false, 'going back alone is not on offer');
});

test('waits for everyone unless the GM closes the vote', () => {
  assert.equal(decide(FORK, { a: 'left' }, ['a', 'b']), null);
  assert.equal(decide(FORK, { a: 'left' }, ['a', 'b'], { close: true }).choice, 'left');
  assert.equal(decide(FORK, {}, ['a'], { close: true }), null, 'nobody voted');
});

test('a tie goes to the GM ruling, or a repeatable d20 roll-off', () => {
  const votes = { a: 'left', b: 'right' };
  assert.equal(decide(FORK, votes, ['a', 'b']), null, 'no ruling, no roll-off: still open');
  assert.equal(decide(FORK, votes, ['a', 'b'], { ruling: 'right' }).how, 'ruling');
  assert.equal(decide(FORK, votes, ['a', 'b'], { ruling: 'back', rng: createRng(1) }).how, 'roll-off', 'the GM can only break the tie between the tied options');
  const r1 = decide(FORK, votes, ['a', 'b'], { rng: createRng('tie') });
  const r2 = decide(FORK, votes, ['a', 'b'], { rng: createRng('tie') });
  assert.deepEqual(r1, r2);
  assert.ok(['left', 'right'].includes(r1.choice));
  // A roll-off that ties again rolls again.
  const seq = [10, 10, 3, 17];
  const d = decide(FORK, votes, ['a', 'b'], { rng: () => seq.shift() });
  assert.equal(d.choice, 'right');
  assert.equal(d.rolls.length, 2);
});
