import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';
import { nextMove } from '../src/autopilot.js';
import { companionAction, companionEvades, followMoves, avgDice } from '../src/companions.js';
import { gridOf, distance, neighbors } from '../src/board.js';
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
const seeded = (seed = 7) => { let x = seed; return (sides) => { x = (x * 1103515245 + 12345) % 2147483648; return 1 + (x % sides); }; };

/** Rosa on a phone; Theo, Lou and Wren are companions; a goblin fight in the act phase. */
function fight() {
  let s = run(createGame(pack), [
    { type: 'claim', crawlerId: 'rosa', by: 'p1' },
    { type: 'set-scene', sceneId: 'food-court' },
    { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' },
    { type: 'phase-set', phase: 'act' },
  ]);
  return closeQuarters(s, idx);
}

test('avgDice', () => {
  assert.equal(avgDice('2d6+3'), 10);
  assert.equal(avgDice('1d4'), 2.5);
  assert.equal(avgDice('nonsense'), 0);
});

test('a companion attacks the weakest mob with its best attack', () => {
  let s = fight();
  const mobs = Object.values(s.encounter.monsters);
  s = run(s, [{ type: 'hp', targetId: mobs[1].id, set: 2 }]);
  const { action } = companionAction(s, idx, 'theo');
  assert.equal(action.type, 'submit');
  assert.equal(action.action.kind, 'attack');
  assert.equal(action.action.targetId, mobs[1].id, 'finishes off the hurt one');
  assert.equal(pack.crawlers.find((c) => c.id === 'theo').attacks[action.action.attack].name, 'Thrown mugs', 'the better attack');
  // the reducer takes it as the GM playing Theo
  s = run(s, [action]);
  assert.equal(s.queue.at(-1).crawlerId, 'theo');
});

test('a hurt companion heals itself; a downed friend gets a potion first', () => {
  let s = fight();
  s = run(s, [{ type: 'hp', targetId: 'c:theo', set: 5 }]);
  let { action } = companionAction(s, idx, 'theo');
  assert.deepEqual(action.action, { kind: 'item', itemId: 'smoothie', targetId: 'c:theo' });
  s = run(s, [{ type: 'hp', targetId: 'c:lou', set: 0 }]);
  ({ action } = companionAction(s, idx, 'theo'));
  assert.deepEqual(action.action, { kind: 'item', itemId: 'smoothie', targetId: 'c:lou' }, 'Lou is dying: Theo saves him');
  // Lou has nothing to heal with: hurt, he still attacks
  s = run(s, [{ type: 'hp', targetId: 'c:lou', set: 4 }]);
  ({ action } = companionAction(s, idx, 'lou'));
  assert.equal(action.action.kind, 'attack');
});

test('no actions left, or no mobs: the companion is done for the round', () => {
  let s = fight();
  s = run(s, [{ type: 'actions', crawlerId: 'wren', delta: -9 }]);
  assert.equal(companionAction(s, idx, 'wren').action.type, 'actions');
  s = fight();
  s = run(s, Object.values(s.encounter.monsters).map((m) => ({ type: 'hp', targetId: m.id, set: 0 })));
  const { action } = companionAction(s, idx, 'wren');
  assert.deepEqual(action, { type: 'actions', crawlerId: 'wren', delta: -2 });
});

test('a companion Evades when it can spare the action or the hit is big', () => {
  const s = fight();
  assert.equal(companionEvades(s, idx, 'theo', { damage: '1d4' }), true, 'two actions: spend one on Evade');
  const one = run(s, [{ type: 'actions', crawlerId: 'theo', delta: -1 }]);
  assert.equal(companionEvades(one, idx, 'theo', { damage: '1d4' }), false, 'last action: keep it to attack');
  assert.equal(companionEvades(one, idx, 'theo', { damage: '3d6+4' }), true, 'unless it would hurt a lot');
  assert.equal(companionEvades(one, idx, 'theo', { damage: '1d4', free: true }), true, 'a free Evade is always taken');
});

test('autopilot plays the companions in a fight, and mobs go after them too', () => {
  let s = run(createGame(pack), [
    { type: 'claim', crawlerId: 'rosa', by: 'p1' },
    { type: 'autopilot', on: true, wait: 0 },
    { type: 'set-scene', sceneId: 'food-court' },
    { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' },
  ]);
  assert.equal(Object.values(s.crawlers).filter((c) => c.absent).length, 0, 'nobody sits out');
  const targets = new Set();
  let companionAttacks = 0;
  let now = 2000;
  for (let k = 0; k < 400 && s.encounter; k += 1) {
    const m = nextMove(s, idx, { now, voice: false, rng: seeded(k + 3) });
    if (!m?.acts) {
      // Rosa's player: take every hit and pass, so the companions carry the fight
      const mine = s.encounter.attacks.find((a) => a.status === 'declared' && a.targetId === 'c:rosa');
      if (mine) { s = run(s, [{ type: 'take-hit', incomingId: mine.id, by: 'p1' }], now); continue; }
      if (s.encounter.phase === 'act' && s.crawlers.rosa.actions > 0) { s = run(s, [{ type: 'actions', crawlerId: 'rosa', delta: -9 }], now); continue; }
      const p = s.prompt;
      if (p && !p.continued) { s = run(s, [{ type: 'continue', promptId: p.id, by: 'p1' }], now); continue; }
      break;
    }
    for (const a of m.acts) {
      if (a.type === 'declare') a.targetIds.forEach((t) => targets.add(t));
      if (a.type === 'submit' && a.action.kind === 'attack') companionAttacks += 1;
    }
    now = Math.max(now, m.at ?? now) + 1;
    s = run(s, m.acts, now);
  }
  assert.ok(companionAttacks >= 3, `the companions attacked (${companionAttacks})`);
  assert.ok([...targets].some((t) => t !== 'c:rosa'), 'mobs attacked companions too');
});

test('a boss swings once a round, plus each once-a-round special', () => {
  const p = structuredClone(pack);
  p.monsters.find((m) => m.id === 'escalator-king').attacks.find((a) => a.area).perRound = 1;
  const ix = indexPack(p);
  let s = createGame(p);
  for (const a of [...['rosa', 'theo', 'lou', 'wren'].map((crawlerId, i) => ({ type: 'claim', crawlerId, by: `p${i}` })), { type: 'autopilot', on: true }, { type: 'set-scene', sceneId: 'boss' }, { type: 'encounter-start', sceneId: 'boss', encounterId: 'king' }]) s = reduce(s, ix, a, 1000).state;
  const king = Object.values(s.encounter.monsters).find((m) => m.monsterId === 'escalator-king');
  const names = [];
  for (let k = 0; k < 12 && s.encounter.phase === 'declare'; k += 1) {
    const m = nextMove(s, ix, { now: 9000 + k, voice: false, rng: seeded(k + 1) });
    for (const d of m.acts.filter((a) => a.type === 'declare' && a.attackerId === king.id)) names.push(ix.monsters.get('escalator-king').attacks[d.attack].name);
    for (const a of m.acts) s = reduce(s, ix, a, m.at).state;
  }
  assert.deepEqual(names.sort(), ['Handrail lash', 'Step crush'], 'four crawlers, still two swings: one plain, one special');
});

test('companion tokens catch up with the players on the map', () => {
  const g = gridOf(pack.scenes.find((x) => x.id === 'food-court'));
  const s = run(createGame(pack), [{ type: 'claim', crawlerId: 'rosa', by: 'p1' }]);
  const board = { 'c:rosa': { col: 10, row: 5 }, 'c:theo': { col: 2, row: 1 }, 'c:lou': { col: 11, row: 5 }, 'c:wren': { col: 20, row: 9 } };
  const moves = followMoves(s, board, { neighbors: (c) => neighbors(g, c), distance: (a, b) => distance(g, a, b) });
  assert.deepEqual(moves.map((m) => m.crawlerId).sort(), ['theo', 'wren'], 'Lou is already beside Rosa');
  for (const m of moves) {
    assert.equal(distance(g, m.cell, board['c:rosa']), 1);
    assert.ok(!Object.values(board).some((p) => p.col === m.cell.col && p.row === m.cell.row), 'onto a free cell');
  }
  assert.notDeepEqual(moves[0].cell, moves[1].cell, 'not the same cell');
});

test('mobs spread out: one on each crawler before any doubles up', () => {
  let s = closeQuarters(run(createGame(pack), [{ type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'autopilot', on: true }, { type: 'set-scene', sceneId: 'food-court' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }]), idx);
  const targets = [];
  for (let k = 0; k < 10 && s.encounter.phase === 'declare'; k += 1) {
    const m = nextMove(s, idx, { now: 5000 + k, voice: false, rng: seeded(k + 1) });
    for (const a of m.acts) if (a.type === 'declare') targets.push(...a.targetIds);
    s = run(s, m.acts, m.at);
  }
  assert.ok(targets.length >= 3);
  assert.equal(new Set(targets.slice(0, 4)).size, Math.min(4, targets.length), `no doubling up while someone is free: ${targets}`);
});

test('in the crawlers’ step the players pick first, then the companions; the picks play out quickest (DEX) first', () => {
  let s = run(fight(), [{ type: 'autopilot', on: true }]);
  const mob = Object.values(s.encounter.monsters).find((m) => !m.down).id;
  let now = 5000;
  // nobody moves before Rosa's player has picked
  let m = nextMove(s, idx, { now, voice: false });
  assert.equal(m.acts, undefined, 'the companions wait');
  assert.match(m.why, /Waiting for Rosa Vega to pick/);
  assert.deepEqual(m.waitingOn, ['rosa']);
  s = run(s, [{ type: 'submit', crawlerId: 'rosa', by: 'p1', action: { kind: 'attack', attack: 0, targetId: mob } }], now);
  // her pick waits too, while the three companions pick
  const order = [];
  const picked = [];
  for (let k = 0; k < 200; k += 1) {
    m = nextMove(s, idx, { now, voice: false, rng: seeded(k + 1) });
    if (!m?.acts) {
      const p = s.prompt;
      if (p && !p.continued) { s = run(s, [{ type: 'continue', promptId: p.id, by: 'p1' }], now); continue; }
      break;
    }
    if (m.acts.some((a) => a.type === 'next-pass' || a.type === 'phase-next')) break;
    for (const a of m.acts) {
      if (a.type === 'submit') { assert.equal(order.length, 0, 'every pick is in before any plays out'); picked.push(a.crawlerId); }
      if (a.type === 'resolve-queue') order.push(s.queue.find((q) => q.id === a.queueId).crawlerId);
    }
    now = Math.max(now, m.at ?? now) + 1;
    s = run(s, m.acts, now);
  }
  assert.deepEqual(picked.sort(), ['lou', 'theo', 'wren']);
  // Theo (DEX 6), Wren (4), then Rosa and Lou (3 each: in the order they picked)
  const live = order.filter((cid, i) => order.indexOf(cid) === i);
  assert.deepEqual(live, ['theo', 'wren', 'rosa', 'lou'].filter((cid) => live.includes(cid)));
  assert.equal(live[0], 'theo');
  assert.ok(live.includes('rosa'), `Rosa’s pick played out (${live})`);
});
