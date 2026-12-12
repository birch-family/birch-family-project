// Distances in a fight, by the book: melee reaches the next space, a Step comes with every action,
// a Move Action covers Move + Step, ranged attacks use their range, and nobody walks through enemies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validatePack, indexPack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';
import { gridOf, neighbors, distance, cellKey } from '../src/board.js';
import { attackRange, rangeText, reachable, approach, sidesFor, moveActionFt, mobReachFt, howToReach, MELEE_FT } from '../src/range.js';

const pack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));
const idx = indexPack(pack);
const g = gridOf(idx.scenes.get('food-court'));

function run(state, ...actions) {
  let s = state;
  const fx = [];
  for (const a of actions) {
    const r = reduce(s, idx, a, 1000);
    assert.equal(r.error, undefined, `${a.type}: ${r.error}`);
    s = r.state;
    fx.push(...r.fx);
  }
  return { state: s, fx };
}
const monstersOf = (s, mid) => Object.values(s.encounter.monsters).filter((m) => m.monsterId === mid).map((m) => m.id);

/** A fight in the food court with the tokens where a test wants them (everyone else off to the side). */
function fight(encounterId, where) {
  let { state: s } = run(createGame(pack), { type: 'set-scene', sceneId: 'food-court' }, { type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'claim', crawlerId: 'theo', by: 'p2' }, { type: 'encounter-start', sceneId: 'food-court', encounterId });
  s = structuredClone(s);
  const board = s.board['food-court'];
  // park everyone in the bottom row, far apart, then place the ones the test names
  Object.keys(board).forEach((t, i) => { board[t] = { col: (i * 3) % g.cols, row: g.rows - 1 - Math.floor((i * 3) / g.cols) }; });
  for (const [t, c] of Object.entries(where(s))) board[t] = c;
  return s;
}
const at = (col, row) => ({ col, row });
/** A cell `n` spaces from `c`, straight across the row. */
const across = (c, n) => at(c.col + n, c.row);

test('an attack reaches its range: melee by default, feet, or line of sight', () => {
  assert.equal(attackRange({}), MELEE_FT);
  assert.equal(attackRange({ range: 30 }), 30);
  assert.equal(attackRange({ range: 'sight' }), Infinity);
  assert.equal(rangeText(Infinity), 'line of sight');
  assert.equal(moveActionFt({}), 30, 'Move 20 + Step 10');
  assert.equal(mobReachFt({}), 40, 'a mob’s Move, its Step, and the Step with its attack');
  // packs: range is feet or "sight"; a range only in the effects text gets a warning
  const p = structuredClone(pack);
  p.crawlers[0].attacks[0].range = 'far';
  p.crawlers[0].attacks[1].effects = 'Range 60 ft';
  const v = validatePack(p);
  assert.ok(v.errors.some((e) => /range must be feet/.test(e)));
  assert.ok(v.warnings.some((w) => /mention feet but it has no range/.test(w)));
  assert.deepEqual(validatePack(pack).errors, []);
});

test('a punch can’t land from across the room: too far is refused, with what to do', () => {
  const row = 4;
  let s = fight('goblins-cart', (st) => ({ 'c:rosa': at(1, row), [monstersOf(st, 'cart')[0]]: at(10, row) }));
  const [cart] = monstersOf(s, 'cart');
  ({ state: s } = run(s, { type: 'phase-set', phase: 'act' }));
  const r = reduce(s, idx, { type: 'submit', crawlerId: 'rosa', action: { kind: 'attack', attack: 0, targetId: cart }, by: 'p1' });
  assert.match(r.error, /45 ft away; Tire iron reaches 5 ft\. Move closer first/);
});

test('a Step comes with the attack: 10 ft away, she steps in and swings', () => {
  const row = 4;
  let s = fight('goblins-cart', (st) => ({ 'c:rosa': at(2, row), [monstersOf(st, 'cart')[0]]: at(5, row) }));
  const [cart] = monstersOf(s, 'cart');
  assert.equal(distance(g, s.board['food-court']['c:rosa'], s.board['food-court'][cart]) * g.feet, 15);
  let fx;
  ({ state: s, fx } = run(s, { type: 'phase-set', phase: 'act' }, { type: 'submit', crawlerId: 'rosa', action: { kind: 'attack', attack: 0, targetId: cart }, by: 'p1' }));
  assert.equal(distance(g, s.board['food-court']['c:rosa'], s.board['food-court'][cart]), 1, 'now next to it');
  const moved = fx.find((f) => f.kind === 'moved');
  assert.equal(moved.step, true);
  assert.equal(moved.ft, 10);
  assert.equal(s.crawlers.rosa.actions, 1, 'the Step is part of the attack: one action in all');
});

test('a ranged attack works at a distance, and only within its range', () => {
  const row = 4;
  let s = fight('goblins-cart', (st) => ({ 'c:theo': at(1, row), [monstersOf(st, 'cart')[0]]: at(6, row) }));
  const [cart] = monstersOf(s, 'cart');
  ({ state: s } = run(s, { type: 'phase-set', phase: 'act' }));
  const before = s.board['food-court']['c:theo'];
  ({ state: s } = run(s, { type: 'submit', crawlerId: 'theo', action: { kind: 'attack', attack: 0, targetId: cart }, by: 'p2' }));
  assert.deepEqual(s.board['food-court']['c:theo'], before, 'mugs fly 30 ft: no need to move');
  // 50 ft: past the mugs' 30 ft even with a Step
  s = fight('goblins-cart', (st) => ({ 'c:theo': at(1, row), [monstersOf(st, 'cart')[0]]: at(11, row) }));
  ({ state: s } = run(s, { type: 'phase-set', phase: 'act' }));
  assert.match(reduce(s, idx, { type: 'submit', crawlerId: 'theo', action: { kind: 'attack', attack: 0, targetId: monstersOf(s, 'cart')[0] }, by: 'p2' }).error, /reaches 30 ft/);
});

test('mobs close in a round at a time, and only swing at someone in reach', () => {
  const row = 4;
  let s = fight('goblins-cart', (st) => ({ 'c:rosa': at(1, row), [monstersOf(st, 'cart')[0]]: at(14, row) }));
  const [cart] = monstersOf(s, 'cart');
  assert.match(reduce(s, idx, { type: 'declare', attackerId: cart, attack: 0, targetId: 'c:rosa' }).error, /away|reach/, 'no ramming from 65 ft');
  const rosa = s.board['food-court']['c:rosa'];
  const plan = approach(g, s.board['food-court'][cart], rosa, 5, mobReachFt({}), sidesFor(s.board['food-court'], cart));
  ({ state: s } = run(s, { type: 'mob-move', attackerId: cart, col: plan.cell.col, row: plan.cell.row, toward: 'c:rosa' }));
  assert.equal(distance(g, s.board['food-court'][cart], rosa) * g.feet, 25, '40 ft closer');
  assert.match(reduce(s, idx, { type: 'mob-move', attackerId: cart, ...across(plan.cell, -1) }).error, /already moved/);
  assert.match(reduce(s, idx, { type: 'declare', attackerId: cart, attack: 0, targetId: 'c:rosa' }).error, /away|reach/, 'still too far this round');
  // next round it gets there and swings
  ({ state: s } = run(s, { type: 'phase-set', phase: 'cleanup' }, { type: 'phase-next' }));
  const next = approach(g, s.board['food-court'][cart], rosa, 5, mobReachFt({}), sidesFor(s.board['food-court'], cart));
  assert.equal(next.inRange, true);
  ({ state: s } = run(s, { type: 'mob-move', attackerId: cart, col: next.cell.col, row: next.cell.row }, { type: 'declare', attackerId: cart, attack: 0, targetId: 'c:rosa' }));
  assert.equal(s.encounter.attacks.length, 1);
});

test('nobody walks through enemies; allies can be passed but not stood on', () => {
  // a wall of mobs right across a narrow strip: the crawler has to go around
  const from = at(5, 5);
  const wall = new Set(neighbors(g, from).map(cellKey));
  const boxed = reachable(g, from, 10, { blocked: wall });
  assert.equal(boxed.size, 1, 'boxed in by enemies: can’t move at all');
  const friends = reachable(g, from, 10, { occupied: wall });
  assert.ok(friends.size > 1, 'through friends');
  for (const k of wall) assert.ok(!friends.has(k), 'but not onto them');
  // a phone's Move in a fight follows the same rule
  const row = 4;
  let s = fight('goblins', (st) => {
    const ids = monstersOf(st, 'pretzel-goblin');
    return { 'c:rosa': at(3, row), [ids[0]]: at(4, row), [ids[1]]: at(4, row - 1), [ids[2]]: at(4, row + 1) };
  });
  ({ state: s } = run(s, { type: 'phase-set', phase: 'act' }));
  const behind = at(5, row);
  assert.ok(distance(g, s.board['food-court']['c:rosa'], behind) * g.feet <= 30);
  // straight through the goblins is 5 ft; the way around them is longer than her 30 ft
  const open = reachable(g, at(3, row), 30, {}).get(cellKey(behind));
  const around = reachable(g, at(3, row), 30, sidesFor(s.board['food-court'], 'c:rosa')).get(cellKey(behind));
  assert.equal(open.ft, 10);
  const r = reduce(s, idx, { type: 'move-token', tokenId: 'c:rosa', ...behind, by: 'p1' });
  if (around) {
    assert.ok(around.ft > open.ft, 'the only way is around');
    assert.equal(r.error, undefined);
  } else assert.match(r.error, /blocked/);
});

test('the phone’s target list: in reach, a Step away, or a Move first (and whether the swing follows)', () => {
  const board = { 'c:rosa': at(2, 4), near: at(1, 4), step: at(5, 4), move: at(8, 4), far: at(14, 4) };
  const opts = { reachFt: 5, stepFeet: 10, moveFeet: 30 };
  assert.deepEqual(howToReach(g, board, 'c:rosa', 'near', opts), { how: 'reach', ft: 5 });
  assert.deepEqual(howToReach(g, board, 'c:rosa', 'step', opts), { how: 'step', ft: 15 });
  const m = howToReach(g, board, 'c:rosa', 'move', opts);
  assert.equal(m.how, 'move');
  assert.equal(m.then, true, '30 ft away: Move 25, then swing');
  assert.equal(distance(g, m.moveTo, board.move), 1);
  const f = howToReach(g, board, 'c:rosa', 'far', opts);
  assert.equal(f.how, 'move');
  assert.equal(f.then, false, '60 ft: a Move only gets her closer');
  assert.equal(howToReach(g, board, 'c:rosa', 'nobody', opts), null);
  assert.deepEqual(howToReach(g, board, 'c:rosa', 'far', { ...opts, reachFt: Infinity }), { how: 'reach', ft: 60 }, 'line of sight');
});
