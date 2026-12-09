import test from 'node:test';
import assert from 'node:assert/strict';
import { gridOf, center, cellAt, distance, neighbors, nearestFree, placeMany, inBounds, cellKey, tokenScale, initials } from '../src/board.js';

const hex = gridOf({ map: 'm.jpg', grid: { type: 'hex', cols: 30, party: [[2, 15]], foes: [[20, 4], [21, 4]] } });
const sq = gridOf({ map: 'm.jpg', grid: { type: 'square', cols: 24 } });

test('gridOf works out the hex board a 1920×1080 map was drawn with', () => {
  assert.equal(hex.rows, 19);
  assert.equal(hex.cell, 64);
  assert.ok(Math.abs(hex.r - 64 / Math.sqrt(3)) < 1e-9);
  assert.deepEqual(hex.party, [{ col: 2, row: 15 }]);
  assert.equal(sq.rows, 13);
  assert.equal(gridOf({ grid: { type: 'hex', cols: 30 } }), null, 'no map, no board');
  assert.equal(gridOf({ map: 'm.jpg' }), null, 'no grid, no board');
  assert.equal(gridOf({ map: 'm.jpg', grid: { type: 'hex' } }), null, 'grid needs cols');
});

test('every hex centre maps back to its own cell, odd rows shifted right', () => {
  assert.deepEqual(center(hex, { col: 0, row: 0 }), { x: 32, y: hex.r });
  assert.equal(center(hex, { col: 0, row: 1 }).x, 64);
  for (let row = 0; row < hex.rows; row += 1) {
    for (let col = 0; col < hex.cols; col += 1) {
      const p = center(hex, { col, row });
      assert.deepEqual(cellAt(hex, p.x, p.y), { col, row });
      assert.deepEqual(cellAt(hex, p.x + hex.r * 0.6, p.y - hex.r * 0.3), { col, row }, 'a point inside the hex');
    }
  }
  assert.deepEqual(cellAt(sq, 81, 79), { col: 1, row: 0 });
});

test('cellAt clamps clicks outside the map onto the board', () => {
  assert.deepEqual(cellAt(hex, -500, -500), { col: 0, row: 0 });
  assert.deepEqual(cellAt(hex, 99999, 99999), { col: 29, row: 18 });
});

test('distance counts hex steps, and square diagonals as one step', () => {
  assert.equal(distance(hex, { col: 5, row: 5 }, { col: 5, row: 5 }), 0);
  for (const n of neighbors(hex, { col: 5, row: 5 })) assert.equal(distance(hex, { col: 5, row: 5 }, n), 1);
  for (const n of neighbors(hex, { col: 5, row: 6 })) assert.equal(distance(hex, { col: 5, row: 6 }, n), 1);
  assert.equal(distance(hex, { col: 0, row: 0 }, { col: 4, row: 0 }), 4);
  assert.equal(distance(hex, { col: 0, row: 0 }, { col: 0, row: 4 }), 4);
  assert.equal(distance(sq, { col: 0, row: 0 }, { col: 3, row: 3 }), 3);
  assert.equal(neighbors(hex, { col: 0, row: 0 }).length, 2, 'corner hex');
  assert.equal(neighbors(sq, { col: 4, row: 4 }).length, 8);
});

test('nearestFree and placeMany never stack tokens', () => {
  const taken = new Set([cellKey({ col: 20, row: 4 })]);
  const c = nearestFree(hex, { col: 20, row: 4 }, taken);
  assert.equal(distance(hex, c, { col: 20, row: 4 }), 1);
  const placed = placeMany(hex, hex.foes, 12, taken);
  assert.equal(placed.length, 12);
  const keys = new Set(placed.map(cellKey));
  assert.equal(keys.size, 12);
  assert.ok(!keys.has('20,4'));
  for (const p of placed) assert.ok(inBounds(hex, p));
  assert.deepEqual(placeMany(hex, hex.foes, 2, taken), [{ col: 21, row: 4 }, nearestFree(hex, { col: 21, row: 4 }, new Set(['20,4', '21,4']))], 'the next free start cell before spreading');
  assert.equal(placeMany(gridOf({ map: 'm', grid: { type: 'square', cols: 2, width: 2, height: 1 } }), [], 5, new Set()).length, 2, 'a full board stops early');
});

test('token sizes and labels', () => {
  assert.equal(tokenScale('Medium (4)'), 1);
  assert.equal(tokenScale('Huge (6)'), 2);
  assert.equal(tokenScale('Large'), 1.25);
  assert.equal(tokenScale(''), 1);
  assert.equal(initials('Big Cave Rat 3'), 'BR3');
  assert.equal(initials('Goblin Chief'), 'GC');
  assert.equal(initials('Ogre'), 'O');
});
