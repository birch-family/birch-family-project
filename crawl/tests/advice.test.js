import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evadeOdds, evadeAdvice, healHint } from '../src/advice.js';

test('evade odds: d20 + mod against a Difficulty, with the bad misses counted', () => {
  // +3 against 16: 13+ dodges (8 faces), 2–3 miss by 10+ (Major Fail), a 1 is a Critical Fail
  assert.deepEqual(evadeOdds(3, 16), { dodge: 0.4, major: 0.1, fumble: 0.05 });
  // a natural 20 always dodges
  assert.equal(evadeOdds(0, 30).dodge, 0.05);
});

test('a big hit is worth an Evade; a small one is worth taking', () => {
  const big = evadeAdvice({ evadeMod: 3, difficulty: 16, damage: '3d6+4', hp: 36, floor: 2 });
  assert.equal(big.pick, 'evade');
  assert.match(big.text, /about even odds/);
  const small = evadeAdvice({ evadeMod: 3, difficulty: 15, damage: '1d6+3', hp: 36, floor: 2 });
  assert.equal(small.pick, 'take');
  assert.match(small.text, /keeps your action/);
  // the same small hit is worth dodging when you're low
  assert.equal(evadeAdvice({ evadeMod: 3, difficulty: 15, damage: '1d6+3', hp: 8, floor: 2 }).pick, 'evade');
});

test('a hit that could drop you, a blast, and a free Evade', () => {
  const drop = evadeAdvice({ evadeMod: 5, difficulty: 16, damage: '3d6+4', hp: 10 });
  assert.equal(drop.pick, 'evade');
  assert.match(drop.text, /could drop you/);
  const blast = evadeAdvice({ evadeMod: 5, difficulty: 14, damage: '2d8', area: true, hp: 10 });
  assert.equal(blast.pick, 'evade');
  assert.match(blast.text, /halves/);
  assert.match(evadeAdvice({ free: true, difficulty: 10, damage: '1d4', hp: 40 }).text, /Free Evade/);
  // the words never carry the Difficulty or the dice
  for (const a of [drop, blast]) assert.doesNotMatch(a.text, /\d/);
});

test('heal hint: at half health or less, a spell you can afford first, else a potion', () => {
  const inv = [
    { itemId: 'rope', name: 'Rope', qty: 1, heal: null },
    { itemId: 'potion', name: 'Healing Potion', qty: 2, heal: { manaCost: 0 } },
    { itemId: 'heal', name: 'Heal', qty: 1, heal: { manaCost: 3 } },
  ];
  assert.equal(healHint({ hp: 30, maxHp: 40, mana: 10, inventory: inv }), null);
  assert.deepEqual(healHint({ hp: 15, maxHp: 40, mana: 10, inventory: inv }), { itemId: 'heal', name: 'Heal' });
  assert.deepEqual(healHint({ hp: 15, maxHp: 40, mana: 1, inventory: inv }), { itemId: 'potion', name: 'Healing Potion' });
  assert.equal(healHint({ hp: 15, maxHp: 40, mana: 1, inventory: inv.slice(0, 1) }), null);
  assert.equal(healHint({ hp: 0, maxHp: 40, mana: 10, inventory: inv }), null, 'down: someone else has to help');
});

test('the public view carries the advice for a declared attack, the number an Evade needs, and the mobs’ numbers', async () => {
  const { readFileSync } = await import('node:fs');
  const { indexPack } = await import('../src/pack.js');
  const { createGame, reduce } = await import('../src/state.js');
  const { publicView } = await import('../src/view.js');
  const pack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));
  const idx = indexPack(pack);
  let s = createGame(pack);
  s = reduce(s, idx, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }, 1).state;
  const { closeQuarters } = await import('./close-quarters.js');
  s = closeQuarters(s, idx);
  const gob = Object.keys(s.encounter.monsters)[0];
  const r = reduce(s, idx, { type: 'declare', attackerId: gob, attack: 0, targetId: 'c:rosa' }, 2);
  assert.ok(!r.error, r.error);
  const v = publicView(r.state, idx, pack);
  const a = v.encounter.attacks[0];
  assert.ok(['evade', 'take'].includes(a.advice.pick));
  assert.ok(a.advice.text.length > 10);
  assert.equal(a.need, r.state.encounter.attacks[0].difficulty, 'the number to reach, so the table can check the Evade');
  assert.ok(Number.isFinite(a.need));
  const live = r.state.encounter.monsters[gob];
  const mob = v.encounter.monsters.find((m) => m.id === gob);
  assert.equal(mob.hp, live.hp);
  assert.equal(mob.maxHp, live.maxHp);
  assert.equal(mob.evade, idx.monsters.get(live.monsterId).evade, 'the number to hit it');
});
