import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.js';
import { styleOf, houseIds, FACADES } from '../src/styles.js';
import { rubbleKind, rubbleColor, smashEffect, scaled, mixHex } from '../src/rubble.js';
import { MATERIALS } from '../src/tuning.js';

const world = createWorld(7);
const houses = houseIds(world);
const blocks = world.blocks.map((b) => ({ b, style: styleOf(b, houses) }));

test('no building storey, container, crate or roof is ever drawn as a flying box once broken', () => {
  for (const { b, style } of blocks) {
    const boxy = FACADES.includes(style) || style === 'roof' || (style === 'box' && Math.min(b.hx, b.hy, b.hz) >= 0.3);
    if (boxy) assert.ok(rubbleKind(b, style), `${style} ${b.mat} has no rubble`);
  }
});

test('rubble matches the material: masonry is stone, timber is wood, sheds and tanks are metal', () => {
  for (const { b, style } of blocks) {
    const k = rubbleKind(b, style);
    if (!k) continue;
    if (style === 'roof') assert.equal(k, 'stone');
    else if (b.mat === 'metal') assert.equal(k, 'metal');
    else if (b.mat === 'wood' || b.mat === 'crate') assert.equal(k, 'wood');
    else assert.equal(k, 'stone', `${style} ${b.mat}`);
  }
});

test('small round things and fence boards keep their own shape', () => {
  for (const { b, style } of blocks) {
    if (b.mat === 'lamp' || b.mat === 'hay' || b.mat === 'trunk' || b.mat === 'leaves' || b.mat === 'fence') assert.equal(rubbleKind(b, style), null, `${b.mat}`);
  }
});

test('rubble colour is the block colour dulled towards dust, never brighter than both', () => {
  const b = { color: 0xb03a2e, mat: 'brick' };
  const c = rubbleColor(b, 'stone');
  assert.notEqual(c, b.color);
  for (const s of [16, 8, 0]) {
    const ch = (h) => (h >> s) & 255;
    assert.ok(ch(c) <= Math.max(ch(b.color), ch(0x9c968c)) && ch(c) >= Math.min(ch(b.color), ch(0x9c968c)));
  }
  // glass towers break into their concrete frame, not blue stone
  assert.equal(rubbleColor({ color: 0x4f7ea8, mat: 'glass' }, 'stone'), rubbleColor({ color: 0x8f969c, mat: 'concrete' }, 'stone'));
});

test('every material throws something, and glass throws shards', () => {
  for (const mat of Object.keys(MATERIALS)) {
    const e = smashEffect({ mat, color: 0x808080, hx: 1.75, hy: 1.75, hz: 1.75 }, 'box');
    const total = (e.chips || 0) + (e.shards || 0) + (e.dust || 0) + (e.leaves || 0) + (e.straw || 0) + (e.sparks || 0);
    assert.ok(total > 0, mat);
  }
  assert.ok(smashEffect({ mat: 'glass', color: 0, hx: 1.75, hy: 1.75, hz: 1.75 }, 'glass').shards > 0);
});

test('effects level scales counts but keeps at least one of anything asked for', () => {
  assert.equal(scaled(6, 1), 6);
  assert.equal(scaled(6, 0.5), 3);
  assert.equal(scaled(1, 0.4), 1);
  assert.equal(scaled(0, 1), 0);
  assert.equal(scaled(undefined, 1), 0);
  assert.equal(scaled(5, 0), 0);
});

test('mixHex blends each channel', () => {
  assert.equal(mixHex(0x000000, 0xffffff, 0.5), 0x808080);
  assert.equal(mixHex(0xff0000, 0x0000ff, 0), 0xff0000);
  assert.equal(mixHex(0xff0000, 0x0000ff, 1), 0x0000ff);
});
