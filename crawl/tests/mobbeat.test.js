// The mobs' turn on the map: the ones that only close in (nobody in reach yet) all step up in one
// beat, and a mob that can swing gets a beat of its own. A dozen mobs walking up one at a time kept
// the table waiting a minute before the first die was rolled.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';
import { nextMove } from '../src/autopilot.js';
import { gridOf, distance } from '../src/board.js';

const pack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));
const idx = indexPack(pack);
const g = gridOf(idx.scenes.get('food-court'));

function run(state, actions) {
  let s = state;
  for (const a of actions) {
    const r = reduce(s, idx, a, 1000);
    assert.equal(r.error, undefined, `${a.type}: ${r.error}`);
    s = r.state;
  }
  return s;
}

/** A goblin fight: the party on the left, the goblins far off on the right, maybe one up close. */
function fight(close = false) {
  let s = run(createGame(pack), [
    { type: 'set-scene', sceneId: 'food-court' }, { type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'autopilot', on: true },
    { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' },
  ]);
  s = structuredClone(s);
  const board = s.board['food-court'];
  const gobs = Object.values(s.encounter.monsters).map((m) => m.id);
  ['rosa', 'theo', 'lou', 'wren'].forEach((c, i) => { board[`c:${c}`] = { col: 1, row: 2 + i }; });
  gobs.forEach((id, i) => { board[id] = { col: g.cols - 2, row: 2 + i * 2 }; });
  if (close) board[gobs[1]] = { col: 2, row: 2 };
  s.encounter.phase = 'declare';
  return { s, gobs };
}

test('mobs that only close in step up together, in one beat', () => {
  const { s, gobs } = fight();
  const m = nextMove(s, idx, { now: 2000, voice: false });
  const moves = (m.acts || []).filter((a) => a.type === 'mob-move');
  assert.equal(moves.length, gobs.length, `all ${gobs.length} goblins move in one go (${m.why})`);
  assert.equal(new Set(moves.map((a) => `${a.col},${a.row}`)).size, moves.length, 'each to its own cell');
  const after = run(s, m.acts);
  // and none of them could swing yet, so the mobs' turn is over
  const done = nextMove(after, idx, { now: 5000, voice: false });
  assert.match(done.why, /Every mob has its attack/);
});

test('a mob that can swing gets its own beat, after the ones closing in', () => {
  const { s, gobs } = fight(true);
  const first = nextMove(s, idx, { now: 2000, voice: false });
  assert.ok(!(first.acts || []).some((a) => a.type === 'declare'), 'the movers go first, with no swing mixed in');
  const s2 = run(s, first.acts);
  const second = nextMove(s2, idx, { now: 5000, voice: false });
  const decl = (second.acts || []).filter((a) => a.type === 'declare');
  assert.equal(decl.length, 1, `then one swing, on its own (${second.why})`);
  assert.equal(decl[0].attackerId, gobs[1]);
  assert.ok(distance(g, s2.board['food-court'][gobs[1]], s2.board['food-court']['c:rosa']) <= 2);
});

// A blast thrown from a distance: aimed at someone in range, hitting whoever is near them. The one
// it's aimed at goes first (the game measures the throw to the first target); in party order a
// friend standing farther off could come first, the game refused the throw, and autopilot asked
// again and again until it gave up (seen with a boss's barrel).
test('a blast is aimed at the one in range, with the others near them caught in it', () => {
  const p2 = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));
  p2.monsters.find((m) => m.id === 'cart').attacks = [{ name: 'Hurled cart', range: 60, blast: 20, area: '20 ft blast, range 60 ft', difficulty: 13, damage: '1d6' }];
  const ix = indexPack(p2);
  const g2 = gridOf(ix.scenes.get('food-court'));
  const step = (s, acts) => { for (const a of acts) { const r = reduce(s, ix, a, 1000); assert.equal(r.error, undefined, `${a.type}: ${r.error}`); s = r.state; } return s; };
  let s = step(createGame(p2), [
    { type: 'set-scene', sceneId: 'food-court' }, { type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'autopilot', on: true },
    { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins-cart' },
  ]);
  s = structuredClone(s);
  const board = s.board['food-court'];
  const cart = Object.values(s.encounter.monsters).find((m) => m.monsterId === 'cart').id;
  const row = 3;
  board[cart] = { col: 15, row };
  board['c:theo'] = { col: 4, row }; // 55 ft: in range
  board['c:rosa'] = { col: 2, row }; // 65 ft: out of range, but 10 ft from Theo
  board['c:lou'] = { col: 0, row: g2.rows - 1 };
  board['c:wren'] = { col: 1, row: g2.rows - 1 };
  // the goblins far off in a corner (they just close in)
  Object.values(s.encounter.monsters).filter((m) => m.id !== cart).forEach((m, i) => { board[m.id] = { col: 15 - i, row: g2.rows - 1 }; });
  s.encounter.phase = 'declare';
  let decl = null;
  for (let k = 0; k < 6 && !decl; k += 1) {
    const m = nextMove(s, ix, { now: 2000 + k * 5000, voice: false, rng: () => 1 });
    decl = (m.acts || []).find((a) => a.type === 'declare' && a.attackerId === cart);
    s = step(s, m.acts || []);
  }
  assert.ok(decl, 'the cart throws');
  assert.equal(decl.targetIds[0], 'c:theo', 'aimed at the one in range');
  assert.ok(decl.targetIds.includes('c:rosa'), 'and Rosa, standing next to him, is caught in it');
  assert.ok(distance(g2, board[cart], board['c:rosa']) * g2.feet > 60);
});
