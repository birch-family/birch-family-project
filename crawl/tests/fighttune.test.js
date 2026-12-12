// Fixes from play-testing multi-crawler fights in the TV arena.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack } from '../src/pack.js';
import { createGame, reduce, boardKey } from '../src/state.js';
import { nextMove, closeIn } from '../src/autopilot.js';
import { fightGuide } from '../src/guide.js';
import { feetBetween } from '../src/range.js';
import { gridOf } from '../src/board.js';
import { showCapMs } from '../src/showtime.js';
import { closeQuarters } from './close-quarters.js';

const pack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));
const idx = indexPack(pack);

function run(state, actions, now = 1000) {
  let s = state;
  for (const a of actions) {
    const r = reduce(s, idx, a, now);
    assert.equal(r.error, undefined, `${a.type}: ${r.error}`);
    s = r.state;
  }
  return s;
}
const party = () => run(createGame(pack), [
  { type: 'claim', crawlerId: 'rosa', by: 'p1' },
  { type: 'claim', crawlerId: 'theo', by: 'p2' },
  { type: 'absent', crawlerId: 'lou', absent: true },
  { type: 'absent', crawlerId: 'wren', absent: true },
  { type: 'set-scene', sceneId: 'food-court' },
]);
const toPhase = (s, phase) => { while (s.encounter.phase !== phase) s = run(s, [{ type: 'phase-next' }]); return s; };

test('a fight started from the Scene tab ticks its step, so autopilot doesn’t start it again', () => {
  const beat = pack.scenes.find((x) => x.id === 'food-court').beats.findIndex((b) => b.do?.fight === 'goblins');
  let s = run(party(), [{ type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }]);
  assert.ok(s.beats['food-court'].includes(beat));
  s = run(s, [{ type: 'encounter-end' }]);
  s = run(s, [{ type: 'autopilot', on: true }]);
  for (let i = 0; i < 6; i += 1) {
    const m = nextMove(s, idx, { now: 10_000_000 + i });
    const acts = m?.acts ? (Array.isArray(m.acts) ? m.acts : [m.acts]) : [];
    assert.ok(!acts.some((a) => a.type === 'encounter-start' && a.encounterId === 'goblins'), 'the same fight again');
    if (!acts.length) break;
    const r = reduce(s, idx, acts[0], 10_000_000 + i);
    if (r.error) break;
    s = r.state;
  }
});

test('the game only waits on the TV for a fight on a battle map, and never too long', () => {
  // the demo boss scene has no battle map: no arena, so nothing to wait for
  let s = run(createGame(pack), [{ type: 'set-scene', sceneId: 'boss' }, { type: 'encounter-start', sceneId: 'boss', encounterId: 'king' }], 5000);
  assert.equal(s.showUntil, 0);
  // on a map, a burst of moments is capped: past that the TV hurries through its backlog
  s = run(party(), [{ type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }], 5000);
  const mob = Object.keys(s.encounter.monsters)[0];
  for (let i = 0; i < 12; i += 1) s = run(s, [{ type: 'hp', targetId: mob, delta: -1 }], 5000);
  assert.ok(s.showUntil <= 5000 + showCapMs(s.fightPace), `${s.showUntil - 5000} ms`);
});

test('an attack queued at a mob that’s already down gives the action back', () => {
  let s = closeQuarters(run(party(), [{ type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }]), idx);
  s = toPhase(s, 'act');
  const mob = Object.keys(s.encounter.monsters)[0];
  const before = s.crawlers.rosa.actions;
  s = run(s, [{ type: 'submit', crawlerId: 'rosa', action: { kind: 'attack', attack: 0, targetId: mob }, by: 'p1' }]);
  assert.equal(s.crawlers.rosa.actions, before - 1);
  s = run(s, [{ type: 'hp', targetId: mob, delta: -999 }]);
  const r = reduce(s, idx, { type: 'resolve-queue', queueId: s.queue.at(-1).id }, 1000);
  assert.equal(r.error, undefined);
  assert.equal(r.state.queue.length, 0);
  assert.equal(r.state.crawlers.rosa.actions, before, 'the action comes back');
  assert.ok(!r.state.rolls.some((x) => x.purpose === 'to-hit' && x.status === 'waiting'), 'no swing at nothing');
  assert.ok(r.fx.some((f) => f.kind === 'target-gone' && f.crawlerId === 'rosa'));
});

test('the GM’s attack button closes a mob in first when it’s out of reach', () => {
  let s = run(party(), [{ type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }]);
  const g = gridOf(idx.scenes.get('food-court'));
  const board = () => s.board[boardKey(idx, 'food-court')];
  const mob = Object.keys(s.encounter.monsters)[0];
  const far = feetBetween(g, board()[mob], board()['c:rosa']);
  assert.ok(far > 5, 'the goblins start across the room');
  const cell = closeIn(s, idx, mob, 'c:rosa', 0);
  assert.ok(cell, 'somewhere closer');
  s = run(s, [{ type: 'mob-move', attackerId: mob, col: cell.col, row: cell.row, toward: 'c:rosa' }]);
  assert.ok(feetBetween(g, board()[mob], board()['c:rosa']) < far);
  assert.equal(closeIn(s, idx, mob, 'c:rosa', 0), null, 'one Move a round');
  // a refused declare after the move says it has used its Move, not "move closer first"
  const r = reduce(s, idx, { type: 'declare', attackerId: mob, attack: 0, targetIds: ['c:rosa'] }, 1000);
  if (r.error) assert.match(r.error, /already used its Move/);
});

test('the GM’s Next step doesn’t glow while players still have actions', () => {
  let s = closeQuarters(run(party(), [{ type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }]), idx);
  s = toPhase(s, 'act');
  assert.ok(s.crawlers.rosa.actions > 0);
  assert.equal(fightGuide(s, idx).ready, false);
});

test('a roll says whether a player made it (their rolls keep the full slow motion)', () => {
  let s = closeQuarters(run(party(), [{ type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }]), idx);
  s = toPhase(s, 'act');
  const mob = Object.keys(s.encounter.monsters)[0];
  s = run(s, [{ type: 'submit', crawlerId: 'rosa', action: { kind: 'attack', attack: 0, targetId: mob }, by: 'p1' }, { type: 'resolve-queue', queueId: s.queue?.at(-1)?.id ?? 'x' }].slice(0, 1));
  s = run(s, [{ type: 'resolve-queue', queueId: s.queue.at(-1).id }]);
  const roll = s.rolls.find((x) => x.purpose === 'to-hit' && x.status === 'waiting');
  const mine = reduce(s, idx, { type: 'roll-result', rollId: roll.id, values: [10], by: 'p1' }, 1000).fx.find((f) => f.kind === 'roll');
  assert.equal(mine.byPlayer, true);
  const gms = reduce(s, idx, { type: 'roll-result', rollId: roll.id, values: [10] }, 1000).fx.find((f) => f.kind === 'roll');
  assert.equal(gms.byPlayer, false);
});
