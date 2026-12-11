// A chase on the map (grid.chase, src/chase.js): the runners move along the route leg by leg,
// Ground sets how far behind the quarry each one is, the legs' hazards play on the TV, and the
// quarry changes hands. Before this the tokens stood at the start of the map the whole chase.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack, validatePack } from '../src/pack.js';
import { createGame, reduce, boardKey } from '../src/state.js';
import { publicView } from '../src/view.js';
import { tvStage } from '../src/tvstage.js';
import { nextMove } from '../src/autopilot.js';
import { chaseOf, chasePlan, chaseMove, nearestIndex } from '../src/chase.js';
import { gridOf } from '../src/board.js';
import { stakesOf } from '../src/showtime.js';

const pack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));
const scene = pack.scenes.find((s) => s.id === 'food-court');
const leg = (title) => ({ title, text: `${title}!`, roll: { skill: 'Jumping', stat: 'str', difficulty: 12, bonus: 'move' }, score: { ground: [1, 3] }, showScore: true });
scene.beats = [
  { text: 'Gary bolts', auto: { title: 'Run!', text: 'Gary runs for it.' } },
  { text: 'Leg 1', auto: leg('Leg 1') },
  { text: 'Swap', auto: { title: 'New quarry', text: 'A goblin grabs the pretzel.' } },
  { text: 'Leg 2', auto: leg('Leg 2') },
  { text: 'The end', auto: { title: 'The end', text: 'Over.' } },
];
scene.grid.chase = {
  route: [[1, 7], [14, 7]],
  spacing: 1,
  legs: [
    { step: 1, to: [8, 7], hazard: { fx: 'junk', cells: [[5, 7]], at: 'start' } },
    { step: 3, to: [14, 7], hazard: { fx: 'blast', cells: [[12, 7]], at: 'run', on: 'major' } },
  ],
  quarry: [{ from: 0, npc: 'gary' }, { from: 2, monster: 'pretzel-goblin' }],
  pursuers: { from: 2, monster: 'pigeon', count: 2 },
  until: 4,
};
delete scene.grid.exits;
const idx = indexPack(pack);
const g = gridOf(idx.scenes.get('food-court'));
const KEY = boardKey(idx, 'food-court');

function run(state, actions, now = 1000, fx = []) {
  let s = state;
  for (const a of actions) {
    const r = reduce(s, idx, a, now);
    assert.equal(r.error, undefined, `${a.type}: ${r.error}`);
    s = r.state;
    fx.push(...r.fx);
  }
  return s;
}

/** Rosa on a phone; her rolls land on `face`. One step of the table: autopilot's move, or Rosa's. */
function step(s, now, fx, face = () => 15) {
  const m = nextMove(s, idx, { now, voice: false, rng: () => 10 });
  if (m?.acts) return { s: run(s, m.acts, Math.max(now, m.at ?? now), fx), m };
  const roll = s.rolls.find((r) => r.status === 'waiting' && r.crawlerId === 'rosa');
  if (roll) return { s: run(s, [{ type: 'roll-result', rollId: roll.id, values: Array(Number(roll.expr.match(/^(\d*)d/)[1] || 1)).fill(face(s)), by: 'p1' }], now, fx), m };
  if (s.prompt && !s.prompt.continued) return { s: run(s, [{ type: 'continue', promptId: s.prompt.id, by: 'p1' }], now, fx), m };
  return { s, m, stuck: true };
}

function start() {
  return run(createGame(pack), [
    { type: 'claim', crawlerId: 'rosa', by: 'p1' },
    { type: 'autopilot', on: true },
    { type: 'tv', mode: 'scene' },
    { type: 'set-scene', sceneId: 'food-court' },
  ]);
}
const at = (s, id) => nearestIndex(g, chaseOf(idx.scenes.get('food-court'), g).path, s.board[KEY][id]);

test('the chase format is checked', () => {
  assert.deepEqual(validatePack(pack).errors, []);
  const bad = structuredClone(pack);
  bad.scenes.find((s) => s.id === 'food-court').grid.chase = { route: [[1, 7], [99, 7]], legs: [{ step: 9, hazard: { fx: 'lava' } }], quarry: [{ from: 0, npc: 'nobody' }] };
  const errs = validatePack(bad).errors.join('\n');
  assert.match(errs, /route point \[99,7\] is off/);
  assert.match(errs, /leg 1: step must be a step number/);
  assert.match(errs, /hazard.fx must be junk, blast, fire, torch or dust/);
  assert.match(errs, /unknown npc "nobody"/);
});

test('the route follows the floor from waypoint to waypoint, and each leg ends where it says', () => {
  const ch = chaseOf(idx.scenes.get('food-court'), g);
  assert.deepEqual(ch.path[0], { col: 1, row: 7 });
  assert.deepEqual(ch.path.at(-1), { col: 14, row: 7 });
  assert.equal(ch.legs.length, 2);
  assert.deepEqual(ch.path[ch.legs[0].end], { col: 8, row: 7 });
  assert.equal(ch.start, 0);
  assert.equal(ch.until, 4);
});

test('a chase plays on the map: the quarry runs ahead, the party runs each leg by its Ground, hazards play, and it ends', () => {
  let s = start();
  let now = 5000;
  const fx = [];
  let r;
  // the first card: Gary bolts, and the TV keeps the map up through the chase's cards
  for (let k = 0; k < 6 && !s.board[KEY]['n:gary']; k += 1) ({ s } = step(s, (now += 1000), fx));
  assert.ok(s.board[KEY]['n:gary'], 'the quarry is on the map');
  assert.equal(s.chase?.sceneId, 'food-court');
  const v = publicView(s, idx, pack);
  assert.equal(v.chase, true);
  assert.equal(tvStage(v).mode, 'map', 'the chase stays on the board, card or no card');
  // a phone can't walk its token along: the rolls move it
  assert.match(reduce(s, idx, { type: 'move-token', tokenId: 'c:rosa', col: 6, row: 7, by: 'p1' }, now).error, /in a chase/);

  // leg 1's card: the junk flies as it goes up
  for (let k = 0; k < 30 && !fx.some((f) => f.kind === 'chase' && f.hazard?.fx === 'junk'); k += 1) ({ s } = step(s, (now += 1000), fx));
  assert.ok(fx.some((f) => f.kind === 'chase' && f.hazard?.fx === 'junk' && f.hazard.cells[0].col === 5), 'the junk hazard plays at its cells');
  assert.equal(s.prompt?.index, 1);
  // Rosa rolls a success (+1 Ground); once it's in, everyone runs the leg, a few cells a move
  let moves = 0;
  for (let k = 0; k < 40; k += 1) {
    r = step(s, (now += 1000), fx, () => 15);
    s = r.s;
    if (r.m?.why?.startsWith('The chase: running leg 1')) moves += 1;
    if (s.prompt?.index === 2) break;
  }
  assert.ok(moves >= 2, `the leg is run in hops the TV can follow (${moves})`);
  const marks = fx.find((f) => f.kind === 'chase' && f.marks?.length)?.marks;
  assert.deepEqual(marks.map((m) => [m.tokenId, m.text]), [['c:rosa', '+1']], 'her Ground over her token');
  // the quarry finishes the leg; Rosa (Ground 1) is 3 cells behind; the companions (no roll) run with her average
  const runLeg = () => {
    for (let k = 0; k < 20; k += 1) {
      const m = nextMove(s, idx, { now: (now += 1000), voice: false });
      if (!m?.why?.startsWith('The chase')) break;
      s = run(s, m.acts, now, fx);
    }
  };
  runLeg();
  const Q = chaseOf(idx.scenes.get('food-court'), g).legs[0].end;
  assert.equal(s.chase.at['c:rosa'], Q - 3);
  assert.equal(s.chase.at['c:theo'], Q - 3);

  // the quarry changes hands: the goblin takes it where Gary was, Gary keeps running just behind,
  // and pigeons give chase behind the party
  for (let k = 0; k < 10 && !s.board[KEY]['q:pretzel-goblin']; k += 1) ({ s } = step(s, (now += 1000), fx));
  assert.ok(s.board[KEY]['q:pretzel-goblin'], 'the new quarry is on the map');
  assert.ok(s.board[KEY]['q:pigeon:1'] && s.board[KEY]['q:pigeon:2'], 'the pursuers too');
  assert.ok(publicView(s, idx, pack).board.tokens.some((t) => t.id === 'q:pretzel-goblin' && t.kind === 'monster'));
  // (checked while leg 2's card is up, before its rolls are in)
  for (let k = 0; k < 30 && s.prompt?.index !== 3; k += 1) ({ s } = step(s, (now += 1000), fx));
  runLeg();
  assert.equal(s.prompt?.index, 3);
  assert.equal(s.chase.at['q:pretzel-goblin'], Q);
  assert.equal(s.chase.at['n:gary'], Q - 2);
  assert.ok(s.chase.at['q:pigeon:1'] < s.chase.at['c:rosa'], 'the pigeons are behind the party');

  // leg 2: a Major Fail (Ground −2) drops her back and she's caught in the blast
  for (let k = 0; k < 60 && !(s.prompt?.index === 4); k += 1) ({ s } = step(s, (now += 1000), fx, () => 1));
  const blast = fx.find((f) => f.kind === 'chase' && f.hazard?.fx === 'blast');
  assert.ok(blast, 'the blast plays');
  assert.ok(blast.hazard.cells.length >= 1);
  // the last card is the chase's end: its own tokens leave the map, the run is over
  for (let k = 0; k < 10 && s.chase; k += 1) ({ s } = step(s, (now += 1000), fx));
  assert.equal(s.chase, null);
  assert.ok(!Object.keys(s.board[KEY]).some((t) => t.startsWith('q:')), 'the chase’s own tokens are gone');
});

test('a fight at the end of a chase starts its mobs where the chase left their kind', () => {
  let s = start();
  s = run(s, [{ type: 'chase-move', sceneId: 'food-court', moves: [{ tokenId: 'q:pretzel-goblin', col: 13, row: 7, at: 12 }, { tokenId: 'q:pigeon:1', col: 3, row: 7, at: 2 }] }]);
  s = run(s, [{ type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }]);
  const mobs = Object.values(s.encounter.monsters);
  const gob = mobs.find((m) => m.monsterId === 'pretzel-goblin');
  assert.deepEqual(s.board[KEY][gob.id], { col: 13, row: 7 }, 'the quarry becomes the fight’s goblin, where it stood');
  assert.ok(!Object.keys(s.board[KEY]).some((t) => t.startsWith('q:')));
  assert.equal(s.chase, null);
});

test('chasePlan: nothing moves before the chase’s first step is on the table', () => {
  const s = start();
  assert.equal(chasePlan(s, idx, 'food-court', g).on, false, 'no step seen yet');
  const up = run(s, [{ type: 'prompt', sceneId: 'food-court', index: 0, title: 'Run!', text: 'Gary runs for it.' }]);
  const p = chasePlan(up, idx, 'food-court', g);
  assert.equal(p.on, true);
  assert.ok('n:gary' in p.targets && p.appear['n:gary'] <= p.targets['n:gary'], 'the quarry appears near the party and runs ahead');
});

test('a fight roll says who acts on whom and what it decides', () => {
  const name = (id) => ({ m1: 'Goblin 2', 'c:theo': 'Theo' }[id] || '');
  assert.deepEqual(stakesOf({ purpose: 'to-hit', name: 'Theo', vs: 'Goblin 2', attackerId: 'c:theo', targetId: 'm1' }, name), { from: 'Theo', to: 'Goblin 2', text: "Theo attacks Goblin 2: enough and it's a hit, then damage" });
  const ev = stakesOf({ purpose: 'evade', name: 'Theo', vs: 'Goblin 2', attackerId: 'm1', targetId: 'c:theo' }, name);
  assert.deepEqual([ev.from, ev.to], ['Goblin 2', 'Theo']);
  assert.match(ev.text, /Theo tries to dodge Goblin 2/);
  assert.match(stakesOf({ purpose: 'damage', name: 'Goblin 2', attackerId: 'm1', targetId: 'c:theo' }, name).text, /How hard it hits Theo/);
});

test('a fight that ends a chase brings whoever fell out of the race up to the party first', () => {
  // the same chase, but caught at the end: step 4's card starts a fight, before the chase's last step
  const pk = structuredClone(pack);
  const sc = pk.scenes.find((x) => x.id === 'food-court');
  sc.beats.splice(4, 0, { text: 'Caught', auto: { title: 'Caught', text: 'The goblins turn on you.' }, do: { fight: 'goblins' } });
  sc.grid.chase.until = 5;
  const ix = indexPack(pk);
  const gg = gridOf(ix.scenes.get('food-court'));
  let s = createGame(pk);
  for (const a of [{ type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'autopilot', on: true }, { type: 'tv', mode: 'scene' }, { type: 'set-scene', sceneId: 'food-court' }]) s = reduce(s, ix, a, 1000).state;
  // legs 1 and 2 are done; Rosa fumbled leg 1 (out of the race, back at the start)
  s = structuredClone(s);
  s.beats = { ...s.beats, 'food-court': [0, 1, 2, 3] };
  s.cards = [
    { sceneId: 'food-court', index: 1, results: [{ crawlerId: 'rosa', degree: 'fumble' }] },
    { sceneId: 'food-court', index: 3, results: [] },
  ];
  s = reduce(s, ix, { type: 'chase-move', sceneId: 'food-court', moves: [{ tokenId: 'c:rosa', col: 1, row: 7, at: 0 }], played: '1:start' }, 2000).state;
  // everyone else runs their legs; Rosa stays where she fell
  let m = null;
  for (let k = 0; k < 30; k += 1) {
    m = chaseMove(s, ix, gg);
    if (!m) break;
    s = reduce(s, ix, m.action, 3000 + k).state;
  }
  assert.equal(m, null, 'the run settles');
  const path = chaseOf(ix.scenes.get('food-court'), gg).path;
  const front = Math.max(...['c:theo', 'c:lou', 'c:wren'].filter((id) => s.board[KEY][id]).map((id) => nearestIndex(gg, path, s.board[KEY][id])));
  assert.equal(nearestIndex(gg, path, s.board[KEY]['c:rosa']), 0, 'out of the race, still at the start');
  // the fight's card is next: she catches up before it starts, not after (she'd be rounds away)
  const next = nextMove(s, ix, { now: 9000, voice: false, rng: () => 10 });
  assert.match(next.why, /catches up before the fight/);
  s = run2(s, ix, next.acts);
  const lead = Math.max(s.chase.at['c:theo'], s.chase.at['c:lou'], s.chase.at['c:wren']);
  assert.ok(s.chase.at['c:rosa'] >= lead - 2 && nearestIndex(gg, path, s.board[KEY]['c:rosa']) >= front - 3, `Rosa is with the party (${s.chase.at['c:rosa']} vs ${lead})`);
  assert.equal(chaseMove(s, ix, gg, { fightNext: true }), null, 'once');
});
function run2(s, ix, acts) { for (const a of acts) { const r = reduce(s, ix, a, 9000); assert.equal(r.error, undefined, `${a.type}: ${r.error}`); s = r.state; } return s; }
