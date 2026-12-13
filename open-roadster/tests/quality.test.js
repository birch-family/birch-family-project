import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuto, startLevels, TIERS } from '../src/quality.js';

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

test('each level costs at least as much as the one below it', async () => {
  const { TIERS } = await import('../src/quality.js');
  for (let i = 1; i < TIERS.length; i++) {
    for (const k of ['pixelRatio', 'far', 'shadows', 'fx', 'aniso']) assert.ok(TIERS[i][k] >= TIERS[i - 1][k], `${TIERS[i].id}.${k}`);
  }
  assert.equal(TIERS[0].shadows, 0, 'the lowest level has no shadows');
  for (const t of TIERS) assert.ok(t.fx > 0 && t.fx <= 1);
});

test('starting level: Fire tablets start on Smooth; phones and laptops on Balanced', () => {
  assert.deepEqual(startLevels('Mozilla/5.0 (Linux; Android 11; KFTRWI) AppleWebKit/537.36 (KHTML, like Gecko) Silk/120.4.1 like Chrome/120.0 Safari/537.36'), { start: 0, ceiling: 1 });
  assert.deepEqual(startLevels('Mozilla/5.0 (Linux; Android 6.0; Nexus 5) AppleWebKit/537.36'), { start: 0, ceiling: 1 });
  assert.deepEqual(startLevels('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'), { start: 1, ceiling: 2 });
  assert.deepEqual(startLevels('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'), { start: 1, ceiling: 2 });
});

test('every level breaks blocks into more pieces than the one below, and keeps more around', () => {
  for (let i = 1; i < TIERS.length; i++) {
    const a = TIERS[i - 1].pieces, b = TIERS[i].pieces;
    assert.ok(b.perBlock > a.perBlock && b.awake > a.awake && b.cap > a.cap);
  }
  assert.ok(TIERS[0].pixelRatio >= 1, 'Smooth is not drawn at a blurry fraction of the screen');
});
