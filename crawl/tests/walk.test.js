// Stage directions (auto.walk, a fight prompt's walk): the tokens go where the story puts them.
// Before this the map stood still while the cards said "they cross the bridge" or "he charges the
// doors", and the table had no idea who was where.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack, validatePack } from '../src/pack.js';
import { createGame, reduce, boardKey } from '../src/state.js';
import { nextMove } from '../src/autopilot.js';
import { walkMoves } from '../src/chase.js';
import { gridOf, distance } from '../src/board.js';
import { publicView } from '../src/view.js';
import { tvStage } from '../src/tvstage.js';

const pack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));
const scene = pack.scenes.find((s) => s.id === 'food-court');
scene.beats = [
  { text: 'Who crosses?', auto: { title: 'Cross over', text: 'Someone has to go with Gary.', ask: 'Who goes?', walk: [{ who: 'answer', to: [[13, 7], [13, 8]] }, { who: 'npc:gary', to: [[14, 7]] }] } },
  { text: 'Boom', auto: { title: 'Boom', text: 'It goes up.', walk: [{ who: 'npc:gary', to: [[12, 7]], fx: { fx: 'blast', cells: [[10, 7], [10, 8]] } }] } },
  { text: 'Fight', do: { fight: 'goblins' } },
];
delete scene.grid.exits;
const enc = scene.encounters.find((e) => e.id === 'goblins');
enc.guide = [...(enc.guide || []), { when: { round: 1, phase: 'act' }, text: 'Fall back!', say: 'Fall back over the bridge!', walk: [{ who: 'party', to: [[14, 7], [14, 8], [13, 7]] }] }];
const idx = indexPack(pack);
const g = gridOf(idx.scenes.get('food-court'));
const KEY = boardKey(idx, 'food-court');

function run(s, acts, now, fx = []) {
  for (const a of acts) { const r = reduce(s, idx, a, now); assert.equal(r.error, undefined, `${a.type}: ${r.error}`); s = r.state; fx.push(...r.fx); }
  return s;
}

test('walk is checked in the pack', () => {
  assert.deepEqual(validatePack(pack).errors, []);
  const bad = structuredClone(pack);
  bad.scenes.find((s) => s.id === 'food-court').beats[0].auto.walk = [{ who: 'everybody', to: [[99, 99]] }, { who: 'party', to: [[1, 1]], fx: { fx: 'confetti' } }];
  const errs = validatePack(bad).errors.join('\n');
  assert.match(errs, /who must be answer, others, party/);
  assert.match(errs, /off the 16×/);
  assert.match(errs, /fx.fx must be/);
});

test('the ones a question picks walk where the story puts them, once, and the map plays what goes off', () => {
  let s = run(createGame(pack), [
    { type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'autopilot', on: true }, { type: 'tv', mode: 'scene' }, { type: 'set-scene', sceneId: 'food-court' },
  ], 1000);
  let now = 2000;
  const fx = [];
  // the card goes up; nobody moves until the question is answered
  let m = nextMove(s, idx, { now, voice: false });
  s = run(s, m.acts, now, fx);
  assert.equal(s.prompt?.index, 0);
  assert.ok(!s.board[KEY]['n:gary'], 'Gary waits for the answer');
  const stage = () => tvStage(publicView(s, idx, pack)).mode;
  assert.equal(stage(), 'story', 'a card on its own: the art');
  s = run(s, [{ type: 'answer', promptId: s.prompt.id, crawlerIds: ['rosa'], by: 'p1' }], (now += 1000), fx);
  m = nextMove(s, idx, { now: (now += 10000), voice: false });
  assert.match(m.why, /on the move/);
  s = run(s, m.acts, now, fx);
  assert.ok(distance(g, s.board[KEY]['c:rosa'], { col: 13, row: 7 }) <= 1, 'Rosa crossed');
  assert.ok(distance(g, s.board[KEY]['n:gary'], { col: 14, row: 7 }) <= 1, 'Gary is over there too');
  assert.ok(s.board[KEY]['c:theo'].col < 5, 'the others stay on this side');
  assert.equal(stage(), 'map', 'the TV shows the map while they walk, with the card on it');
  // once: the step goes on to Ready, not round again
  m = nextMove(s, idx, { now: (now += 10000), voice: false });
  assert.doesNotMatch(m.why || '', /on the move/);
  s = run(s, [{ type: 'continue', promptId: s.prompt.id, by: 'p1' }], now, fx);
  for (let k = 0; k < 4 && s.prompt?.index !== 1; k += 1) { m = nextMove(s, idx, { now: (now += 10000), voice: false }); if (m.acts) s = run(s, m.acts, now, fx); }
  assert.ok(s.board[KEY]['c:theo'].col < 5, 'the companions hold this side: they don’t trail after Rosa');
  // once Rosa walks on her own, the companions keep up with her again
  s = run(s, [{ type: 'move-token', sceneId: 'food-court', tokenId: 'c:rosa', col: s.board[KEY]['c:rosa'].col, row: s.board[KEY]['c:rosa'].row + 1 }], now, fx);
  const follow = nextMove(s, idx, { now: now + 1, voice: false });
  assert.match(follow.why || '', /catch up/);
  s = run(s, [{ type: 'move-token', sceneId: 'food-court', tokenId: 'c:rosa', col: s.board[KEY]['c:rosa'].col, row: s.board[KEY]['c:rosa'].row - 1 }], now, fx);
  // the next step's walk goes with its card, and its blast plays on the map
  assert.equal(s.prompt?.index, 1);
  assert.ok(distance(g, s.board[KEY]['n:gary'], { col: 12, row: 7 }) <= 1);
  const boom = fx.find((f) => f.kind === 'stage');
  assert.equal(boom?.hazard.fx, 'blast');
  assert.deepEqual(boom.hazard.cells.map((c) => [c.col, c.row]), [[10, 7], [10, 8]]);
  assert.ok(boom.hazard.cells[0].x > 0, 'with where on the map to draw it');
  assert.equal(stage(), 'map', 'and the blast is on the map, not behind the art');
});

test('a fight prompt’s walk moves the party with its card', () => {
  let s = run(createGame(pack), [{ type: 'autopilot', on: true }, { type: 'tv', mode: 'scene' }, { type: 'set-scene', sceneId: 'food-court' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }], 1000);
  s = structuredClone(s);
  s.encounter.round = 1;
  s.encounter.phase = 'act';
  const m = nextMove(s, idx, { now: 5000, voice: false });
  const walk = m.acts.find((a) => a.type === 'walk');
  assert.ok(walk, `the fall-back walk (${m.why})`);
  assert.ok(m.acts.some((a) => ['prompt', 'announce'].includes(a.type) && /Fall back/.test(a.text)), 'with what the story says');
  s = run(s, m.acts, 5000);
  for (const cid of ['rosa', 'theo', 'lou', 'wren']) assert.ok(s.board[KEY][`c:${cid}`].col >= 12, `${cid} fell back`);
  assert.deepEqual(walkMoves(s, idx, 'food-court', g, [{ who: 'party', to: [[14, 7], [14, 8], [13, 7]] }]).moves, [], 'nobody left to move');
});
