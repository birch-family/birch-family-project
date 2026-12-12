// A map's floor (grid.mask): nobody stands on or crosses rock, walls or a drop-off. Every move, every
// placement, the phone's reach and the TV's walk all keep to the floor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validatePack, indexPack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';
import { publicView } from '../src/view.js';
import { closeIn } from '../src/autopilot.js';
import { gridOf, isOpen, neighbors, nearestFree, placeMany, pathBetween, distance, cellKey } from '../src/board.js';
import { reachable } from '../src/range.js';

// the demo food court (16 × 10 hexes) with a wall down column 10, open only in the bottom row
const WALL = 10;
const mask = Array.from({ length: 10 }, (_, row) => [...'.'.repeat(16)].map((ch, col) => (col === WALL && row < 9 ? '#' : ch)).join(''));
const pack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));
pack.scenes.find((s) => s.id === 'food-court').grid.mask = mask;
const idx = indexPack(pack);
const g = gridOf(idx.scenes.get('food-court'));
const at = (col, row) => ({ col, row });
const rock = (c) => !isOpen(g, c);

function run(state, ...actions) {
  let s = state;
  for (const a of actions) {
    const r = reduce(s, idx, a, 1000);
    assert.equal(r.error, undefined, `${a.type}: ${r.error}`);
    s = r.state;
  }
  return s;
}

test('the grid keeps the mask, and isOpen reads it', () => {
  assert.deepEqual(g.mask, mask);
  assert.ok(isOpen(g, at(9, 4)));
  assert.ok(!isOpen(g, at(WALL, 4)), 'the wall');
  assert.ok(isOpen(g, at(WALL, 9)), 'the gap at the bottom');
  assert.ok(!isOpen(g, at(16, 4)), 'off the board');
  const plain = gridOf({ map: 'm.jpg', grid: { type: 'hex', cols: 16, mask: ['....'] } });
  assert.equal(plain.mask, undefined, 'a mask with no rock in it is no mask');
  assert.ok(isOpen(plain, at(15, 9)));
});

test('neighbours, reach and placement skip the rock', () => {
  for (const n of neighbors(g, at(9, 4))) assert.ok(!rock(n));
  // straight across the wall is 2 steps; the way round is through the gap at the bottom
  assert.equal(distance(g, at(9, 4), at(11, 4)), 2);
  const r30 = reachable(g, at(9, 4), 30);
  assert.ok(!r30.has(cellKey(at(11, 4))), 'can’t step through the wall');
  for (const { cell } of r30.values()) assert.ok(!rock(cell));
  const far = reachable(g, at(9, 4), 100);
  assert.ok(far.get(cellKey(at(11, 4))).ft > 10, 'the way round is longer');
  // a start cell on the rock gets the floor nearest it
  const c = nearestFree(g, at(WALL, 4), new Set());
  assert.ok(!rock(c));
  assert.equal(distance(g, c, at(WALL, 4)), 1);
  const placed = placeMany(g, [at(WALL, 3), at(WALL, 4)], 2, new Set());
  for (const p of placed) assert.ok(!rock(p), `placed on ${cellKey(p)}`);
});

test('a walk goes round the wall, one floor cell at a time', () => {
  const p = pathBetween(g, at(9, 4), at(11, 4));
  assert.deepEqual(p[0], at(9, 4));
  assert.deepEqual(p.at(-1), at(11, 4));
  for (const c of p) assert.ok(!rock(c), `walks over ${cellKey(c)}`);
  for (let i = 1; i < p.length; i += 1) assert.equal(distance(g, p[i - 1], p[i]), 1);
  assert.ok(p.some((c) => c.row === 9), 'through the gap');
  // no wall in the way: the straight line
  const open = gridOf({ map: 'm.jpg', grid: { type: 'hex', cols: 16, width: 1600, height: 900 } });
  assert.equal(pathBetween(open, at(2, 4), at(7, 4)).length, 6);
  assert.deepEqual(pathBetween(g, at(3, 3), at(3, 3)), [at(3, 3)]);
});

test('nobody can be moved onto rock: GM, phone or mob', () => {
  let s = run(createGame(pack), { type: 'set-scene', sceneId: 'food-court' }, { type: 'claim', crawlerId: 'rosa', by: 'p1' });
  assert.match(reduce(s, idx, { type: 'move-token', tokenId: 'c:rosa', ...at(WALL, 4) }).error, /not floor/);
  s = run(s, { type: 'move-token', tokenId: 'c:rosa', ...at(9, 4) });
  s = run(s, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }, { type: 'phase-set', phase: 'act' });
  assert.match(reduce(s, idx, { type: 'move-token', tokenId: 'c:rosa', ...at(WALL, 5), by: 'p1' }).error, /not floor/);
  assert.match(reduce(s, idx, { type: 'fight-move', crawlerId: 'rosa', ...at(WALL, 5), by: 'p1' }).error, /not floor/);
  const mob = Object.keys(s.encounter.monsters)[0];
  s = structuredClone(s);
  s.board['food-court'][mob] = at(11, 4);
  s.board['food-court']['c:rosa'] = at(8, 4);
  assert.match(reduce(s, idx, { type: 'mob-move', attackerId: mob, ...at(WALL, 4) }).error, /can’t get there/);
  // the mob closing in on her goes round, never onto the wall
  const to = closeIn(s, idx, mob, 'c:rosa', 0);
  if (to) assert.ok(!rock(to), `closes in to ${cellKey(to)}`);
  // and every token the fight placed is on floor
  for (const c of Object.values(s.board['food-court'])) assert.ok(!rock(c));
});

test('the view hands the mask to the TV and phones', () => {
  const s = run(createGame(pack), { type: 'set-scene', sceneId: 'food-court' });
  assert.deepEqual(publicView(s, idx, pack).board.grid.mask, mask);
});

test('the pack check: a mask the wrong size, or a start cell on rock', () => {
  const bad = structuredClone(pack);
  const sc = bad.scenes.find((x) => x.id === 'food-court');
  sc.grid.mask = mask.slice(1);
  assert.ok(validatePack(bad).errors.some((e) => /grid.mask must be 10 strings of 16/.test(e)));
  sc.grid.mask = mask;
  sc.grid.foes = [[WALL, 2]];
  assert.ok(validatePack(bad).errors.some((e) => /grid.foes cell \[10,2\] is rock/.test(e)));
  assert.deepEqual(validatePack(pack).errors, []);
});
