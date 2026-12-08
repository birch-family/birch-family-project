import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.js';
import { styleOf, houseIds, STYLES } from '../src/styles.js';

const world = createWorld(7);
const houses = houseIds(world);
const styles = world.blocks.map((b) => styleOf(b, houses));

test('every block gets a known style, and every facade is used somewhere', () => {
  for (const s of styles) assert.ok(STYLES.includes(s), s);
  for (const s of STYLES) assert.ok(styles.includes(s), `${s} is never used`);
});

test('shopfronts are only at street level, and never on houses', () => {
  world.blocks.forEach((b, i) => {
    if (styles[i] === 'shop') {
      assert.equal(b.floor, 0);
      assert.ok(!houses.has(b.building));
    }
  });
});

test('houses keep one look top to bottom; towers above the ground floor match their material', () => {
  world.blocks.forEach((b, i) => {
    if (b.shape !== 'win') return;
    if (houses.has(b.building)) assert.equal(styles[i], 'house');
    else if (b.floor > 0 && b.mat === 'glass') assert.equal(styles[i], 'glass');
    else if (b.floor > 0 && b.mat === 'brick') assert.equal(styles[i], 'brick');
  });
});

test('containers and warehouses are corrugated metal; barns and crates are planks', () => {
  world.blocks.forEach((b, i) => {
    if (b.shape === 'box' && b.mat === 'metal') assert.equal(styles[i], 'metal');
    if (b.shape === 'box' && (b.mat === 'crate' || b.mat === 'wood')) assert.equal(styles[i], 'plank');
  });
});
