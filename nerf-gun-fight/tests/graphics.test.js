import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  QUALITY_PRESETS,
  computeCanvasScale,
  GraphicsController,
} from '../js/graphics-core.js';

test('computeCanvasScale caps 4K/HiDPI backing store to preset pixel budgets', () => {
  // 1920x1080 CSS at DPR=2 would naively allocate 3840x2160 = 8,294,400 px
  const smooth = computeCanvasScale(1920, 1080, 2, 'smooth');
  assert.ok(smooth.width * smooth.height <= QUALITY_PRESETS.smooth.maxPixels * 1.01);
  assert.equal(smooth.width, 1280);
  assert.equal(smooth.height, 720);

  const balanced = computeCanvasScale(1920, 1080, 2, 'balanced');
  assert.ok(balanced.width * balanced.height <= QUALITY_PRESETS.balanced.maxPixels * 1.01);
  assert.ok(balanced.width <= 1605 && balanced.height <= 905);

  const sharp = computeCanvasScale(1920, 1080, 2, 'sharp');
  assert.ok(sharp.width * sharp.height <= QUALITY_PRESETS.sharp.maxPixels * 1.01);
  assert.equal(sharp.width, 1920);
  assert.equal(sharp.height, 1080);

  // Small iPhone viewport keeps sharp DPR up to preset maxDpr
  const phone = computeCanvasScale(390, 844, 3, 'balanced');
  assert.equal(phone.dpr, QUALITY_PRESETS.balanced.maxDpr);
});

function feedSecond(gfx, fps) {
  const dt = 1 / fps;
  let res = null;
  let guard = 0;
  while (!res && guard < 1000) {
    res = gfx.recordFrame(dt);
    guard += 1;
  }
  return res;
}

test('GraphicsController Auto mode steps down on low FPS and requires sustained headroom to step up', () => {
  const gfx = new GraphicsController('auto', 'balanced');
  assert.equal(gfx.level, 'balanced');
  assert.match(gfx.badgeText, /AUTO \(BALANCED\)/);

  // Simulate 1 second at ~30 FPS -> should immediately step down to smooth
  let res = feedSecond(gfx, 30);
  assert.ok(res && res.changed === true);
  assert.equal(gfx.level, 'smooth');

  // 5 seconds of 60 FPS is not enough yet (needs 6s sustained)
  for (let sec = 0; sec < 5; sec += 1) {
    res = feedSecond(gfx, 60);
    assert.equal(res.changed, false);
    assert.equal(gfx.level, 'smooth');
  }

  // 6th consecutive second at 60 FPS -> steps back up to balanced
  res = feedSecond(gfx, 60);
  assert.equal(res.changed, true);
  assert.equal(gfx.level, 'balanced');
});

test('GraphicsController manual cycling locks quality level and disables auto step-down', () => {
  const gfx = new GraphicsController('auto', 'balanced');
  assert.equal(gfx.cycleMode(), 'smooth');
  assert.equal(gfx.level, 'smooth');
  assert.equal(gfx.cycleMode(), 'balanced');
  assert.equal(gfx.level, 'balanced');
  assert.equal(gfx.cycleMode(), 'sharp');
  assert.equal(gfx.level, 'sharp');
  assert.match(gfx.badgeText, /FPS • SHARP$/);

  // Even at 20 FPS, manual SHARP mode stays on sharp
  const res = feedSecond(gfx, 20);
  assert.equal(res.changed, false);
  assert.equal(gfx.level, 'sharp');

  assert.equal(gfx.cycleMode(), 'auto');
});

test('analytical segmentIntersectsRect and hasLineOfSight handle hits, misses, and axis-aligned rays', () => {
  const entitiesPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'js', 'entities.js');
  const sandbox = { window: { NERF: { CONSTANTS: { BLASTERS: [] } } }, Math };
  vm.runInNewContext(readFileSync(entitiesPath, 'utf8'), sandbox);
  const { segmentIntersectsRect, hasLineOfSight } = sandbox.window.NERF.PHYSICS;

  const box = { x: 100, y: 100, w: 50, h: 50 };
  // Diagonal crossing through box
  assert.equal(segmentIntersectsRect(50, 50, 200, 200, box), true);
  // Diagonal missing box completely
  assert.equal(segmentIntersectsRect(0, 50, 80, 200, box), false);
  // Horizontal ray hitting box
  assert.equal(segmentIntersectsRect(0, 125, 200, 125, box), true);
  // Horizontal ray stopping before box
  assert.equal(segmentIntersectsRect(0, 125, 90, 125, box), false);
  // Vertical ray hitting box
  assert.equal(segmentIntersectsRect(125, 0, 125, 200, box), true);
  // Vertical ray outside box X range
  assert.equal(segmentIntersectsRect(160, 0, 160, 200, box), false);
  // Segment entirely inside box
  assert.equal(segmentIntersectsRect(110, 110, 140, 140, box), true);

  assert.equal(hasLineOfSight(0, 125, 200, 125, [box]), false);
  assert.equal(hasLineOfSight(0, 50, 200, 50, [box]), true);
});

