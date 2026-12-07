import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuto } from '../src/quality.js';

const feed = (a, fps, n) => { let changed = 0; for (let i = 0; i < n; i++) if (a.sample(fps)) changed += 1; return changed; };

test('Auto steps down after two slow seconds', () => {
  const a = createAuto(2);
  feed(a, 30, 2); // settling seconds are ignored
  assert.equal(a.tier, 2);
  feed(a, 30, 2);
  assert.equal(a.tier, 1);
  feed(a, 30, 4);
  assert.equal(a.tier, 0);
  feed(a, 20, 10);
  assert.equal(a.tier, 0, 'never below the lowest level');
});

test('Auto only steps up after holding 60 fps, and gives up on a level that cannot hold it', () => {
  const a = createAuto(0, 2);
  feed(a, 60, 9);
  assert.equal(a.tier, 0, 'waits 8 good seconds');
  feed(a, 60, 1);
  assert.equal(a.tier, 1, 'tries the next level');
  feed(a, 40, 6); // the new level is too slow while being probed
  assert.equal(a.tier, 0, 'falls back');
  feed(a, 60, 30);
  assert.equal(a.tier, 0, 'and does not try that level again');
});

test('a level that holds is kept', () => {
  const a = createAuto(0, 1);
  feed(a, 60, 12);
  assert.equal(a.tier, 1);
  feed(a, 60, 20);
  assert.equal(a.tier, 1, 'stays at its ceiling');
});
