// A crawler's miss says "anyone want to Intervene?" on the TV only when someone can: another player
// on a phone, and (with autopilot running) only on a player's own roll, since autopilot closes a
// companion's miss straight away. The TV used to ask about every miss, companions' included.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';
import { beside } from './close-quarters.js';

const pack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));
const idx = indexPack(pack);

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

/** `who` swings at the cart and misses (not a natural 1); the verdict's fx. */
function miss(setup, who, by, value = 5) {
  let { state: s } = run(createGame(pack), ...setup, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins-cart' }, { type: 'phase-set', phase: 'act' });
  const cart = Object.values(s.encounter.monsters).find((m) => m.monsterId === 'cart').id;
  s = beside(s, idx, cart, who);
  ({ state: s } = run(s, { type: 'submit', crawlerId: who, action: { kind: 'attack', attack: 0, targetId: cart }, by }));
  ({ state: s } = run(s, { type: 'resolve-queue', queueId: s.queue[0].id }));
  const r = s.rolls[0];
  const { fx } = run(s, { type: 'roll-result', rollId: r.id, values: [value], by }, { type: 'announce-roll', rollId: r.id });
  const d = fx.find((f) => f.kind === 'degree');
  assert.equal(d.success, false);
  return d;
}

test('a player’s miss with a friend on another phone: anyone can Intervene', () => {
  const d = miss([{ type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'claim', crawlerId: 'theo', by: 'p2' }], 'rosa', 'p1');
  assert.equal(d.help, true);
});

test('nobody else on a phone: nobody to ask', () => {
  const d = miss([{ type: 'claim', crawlerId: 'rosa', by: 'p1' }], 'rosa', 'p1');
  assert.equal(d.help, false);
});

test('with autopilot, a companion’s miss closes at once: nobody is asked', () => {
  const d = miss([{ type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'claim', crawlerId: 'lou', by: 'p2' }, { type: 'autopilot', on: true }], 'theo', 'gm', 2);
  assert.equal(d.help, false);
});
