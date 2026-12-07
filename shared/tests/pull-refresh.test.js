import test from 'node:test';
import assert from 'node:assert/strict';
import { createPullTracker } from '../pull-refresh-core.js';

test('pulling down far enough from the top refreshes on release', () => {
  const p = createPullTracker({ trigger: 70, resistance: 0.5 });
  p.start(100, true);
  assert.deepEqual(p.move(200), { pulling: true, distance: 50, armed: false });
  assert.equal(p.move(260).armed, true);
  assert.equal(p.end(), true);
});

test('a short pull springs back without refreshing', () => {
  const p = createPullTracker({ trigger: 70, resistance: 0.5 });
  p.start(100, true);
  p.move(200);
  assert.equal(p.end(), false);
});

test('pulling back up before letting go cancels it', () => {
  const p = createPullTracker({ trigger: 70, resistance: 0.5 });
  p.start(100, true);
  assert.equal(p.move(300).armed, true);
  assert.equal(p.move(150).armed, false);
  assert.equal(p.end(), false);
});

test('no pull when the page is scrolled down', () => {
  const p = createPullTracker();
  p.start(100, false);
  assert.equal(p.move(400).pulling, false);
  assert.equal(p.end(), false);
});

test('a gesture that starts by scrolling up is a normal scroll, not a pull', () => {
  const p = createPullTracker({ trigger: 70, resistance: 0.5 });
  p.start(300, true);
  p.move(250);
  assert.equal(p.move(500).pulling, false, 'does not turn into a pull later in the same touch');
  assert.equal(p.end(), false);
});

test('the indicator stops at max', () => {
  const p = createPullTracker({ max: 110, resistance: 0.5 });
  p.start(0, true);
  assert.equal(p.move(1000).distance, 110);
});

test('cancel (e.g. a second finger) drops the pull', () => {
  const p = createPullTracker({ trigger: 70, resistance: 0.5 });
  p.start(0, true);
  p.move(300);
  p.cancel();
  assert.equal(p.end(), false);
});
