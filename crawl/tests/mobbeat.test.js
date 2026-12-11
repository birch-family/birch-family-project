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
