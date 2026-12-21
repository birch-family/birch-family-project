import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { indexPack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';

const demoPack = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'demo', 'pack.json'), 'utf8'));

function makeSpellPack() {
  const p = JSON.parse(JSON.stringify(demoPack));
  const rosa = p.crawlers.find((c) => c.id === 'rosa');
  rosa.mana = { max: 3 };
  rosa.attacks.push({
    name: 'Dirt Clod (spell)',
    rank: 3,
    statMod: 2,
    damage: '1d4+2',
    mana: 1,
    range: 100,
    effects: '1 mana, 100 ft',
  });
  return p;
}

test('Crawl Night spell attacks spend mana on submit, refuse when empty, and refund on cancel', () => {
  const pack = makeSpellPack();
  const idx = indexPack(pack);
  let s = createGame(pack);
  const scene = pack.scenes.find((x) => x.encounters?.length);
  const enc = scene.encounters[0];

  s = reduce(s, idx, { type: 'claim', crawlerId: 'rosa', by: 'dev1' }, 1000).state;
  s = reduce(s, idx, { type: 'set-scene', sceneId: scene.id }, 1000).state;
  s = reduce(s, idx, { type: 'encounter-start', sceneId: scene.id, encounterId: enc.id }, 1000).state;
  s = reduce(s, idx, { type: 'phase-set', phase: 'act' }, 1000).state;

  const foeId = Object.keys(s.encounter.monsters)[0];
  const spellIdx = pack.crawlers.find((c) => c.id === 'rosa').attacks.length - 1;
  assert.equal(s.crawlers.rosa.mana, 3);

  // Submit spell attack spends 1 mana and 1 action
  let r = reduce(s, idx, { type: 'submit', crawlerId: 'rosa', action: { kind: 'attack', attack: spellIdx, targetId: foeId }, by: 'dev1' }, 1000);
  assert.equal(r.error, undefined);
  assert.equal(r.state.crawlers.rosa.mana, 2);
  assert.equal(r.state.crawlers.rosa.actions, 1);

  // Cancelling refunds both mana and action
  r = reduce(r.state, idx, { type: 'cancel-submit', crawlerId: 'rosa', by: 'dev1' }, 1000);
  assert.equal(r.error, undefined);
  assert.equal(r.state.crawlers.rosa.mana, 3);
  assert.equal(r.state.crawlers.rosa.actions, 2);

  // Draining mana blocks casting the spell attack
  r.state.crawlers.rosa.mana = 0;
  const blocked = reduce(r.state, idx, { type: 'submit', crawlerId: 'rosa', action: { kind: 'attack', attack: spellIdx, targetId: foeId }, by: 'dev1' }, 1000);
  assert.match(blocked.error || '', /not enough mana/i);
});

test('Crawl Night blocks premature player evade/take-hit during Autopilot declare phase and emits next-pass', () => {
  const pack = makeSpellPack();
  const idx = indexPack(pack);
  let s = createGame(pack);
  const scene = pack.scenes.find((x) => x.encounters?.length);
  const enc = scene.encounters[0];

  s = reduce(s, idx, { type: 'autopilot', on: true }, 1000).state;
  s = reduce(s, idx, { type: 'claim', crawlerId: 'rosa', by: 'dev1' }, 1000).state;
  s = reduce(s, idx, { type: 'set-scene', sceneId: scene.id }, 1000).state;
  s = reduce(s, idx, { type: 'encounter-start', sceneId: scene.id, encounterId: enc.id }, 1000).state;
  const mobId = Object.keys(s.encounter.monsters)[0];
  s = reduce(s, idx, { type: 'clear-board', sceneId: scene.id }, 1000).state;
  s = reduce(s, idx, { type: 'declare', attackerId: mobId, attack: 0, targetId: 'c:rosa' }, 1000).state;
  const incId = s.encounter.attacks[0].id;

  // Still in declare phase under Autopilot: player take-hit and evade MUST wait for react phase
  const earlyTake = reduce(s, idx, { type: 'take-hit', incomingId: incId, by: 'dev1' }, 1000);
  assert.match(earlyTake.error || '', /finish declaring/i);
  const earlyEvade = reduce(s, idx, { type: 'evade', incomingId: incId, by: 'dev1' }, 1000);
  assert.match(earlyEvade.error || '', /finish declaring/i);

  // Move to react phase: now take-hit succeeds!
  s = reduce(s, idx, { type: 'phase-set', phase: 'react' }, 1000).state;
  const okTake = reduce(s, idx, { type: 'take-hit', incomingId: incId, by: 'dev1' }, 1000);
  assert.equal(okTake.error, undefined);

  // Move to act phase and trigger next-pass: emits next-pass fx so phones notify player of Action #2!
  s = reduce(okTake.state, idx, { type: 'phase-set', phase: 'act' }, 1000).state;
  const np = reduce(s, idx, { type: 'next-pass' }, 1000);
  assert.equal(np.error, undefined);
  assert.ok(np.fx.some((f) => f.kind === 'next-pass'), 'next-pass must emit notification event');
});
