import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validatePack, indexPack } from '../src/pack.js';
import { createGame, reduce, currentTurnId, damageSuggestion, toHitExpr } from '../src/state.js';
import { publicView } from '../src/view.js';

const pack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));
const idx = indexPack(pack);

/** Run a list of changes, failing the test on any refused one. */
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

test('the demo pack is valid', () => {
  const v = validatePack(pack);
  assert.deepEqual(v.errors, []);
  assert.equal(v.ok, true);
});

test('validation catches broken references and bad dice', () => {
  const broken = structuredClone(pack);
  broken.crawlers[0].attacks[0].damage = '1d';
  broken.scenes[1].encounters[0].monsters[0].monsterId = 'nobody';
  broken.lootBoxes[0].items[0].itemId = 'ghost';
  broken.items.push({ ...broken.items[0] });
  const v = validatePack(broken);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes('used twice')));
  const v2 = validatePack({ ...structuredClone(pack), items: pack.items });
  assert.equal(v2.ok, true);
  const fixedIds = structuredClone(broken);
  fixedIds.items.pop();
  const v3 = validatePack(fixedIds);
  assert.ok(v3.errors.some((e) => e.includes('damage')));
  assert.ok(v3.errors.some((e) => e.includes('unknown monster "nobody"')));
  assert.ok(v3.errors.some((e) => e.includes('unknown item "ghost"')));
});

test('validation counts [?] marks left by photo transcription', () => {
  const p = structuredClone(pack);
  p.npcs[0].description = 'Wears a [?] hat';
  assert.match(validatePack(p).warnings.join(' '), /1 spot/);
});

test('a phone can claim one crawler and only act for it', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'claim', crawlerId: 'rosa', by: 'phone-A' }));
  assert.equal(s.crawlers.rosa.claimedBy, 'phone-A');
  // the same phone switching crawler releases the first one
  ({ state: s } = run(s, { type: 'claim', crawlerId: 'theo', by: 'phone-A' }));
  assert.equal(s.crawlers.rosa.claimedBy, null);
  assert.equal(s.crawlers.theo.claimedBy, 'phone-A');
  const r = reduce(s, idx, { type: 'equip', crawlerId: 'rosa', itemId: 'tire-iron', equipped: false, by: 'phone-A' });
  assert.match(r.error, /not your crawler/);
  const gmOnly = reduce(s, idx, { type: 'hp', targetId: 'c:theo', delta: 5, by: 'phone-A' });
  assert.match(gmOnly.error, /GM-only/);
});

test('a refused change leaves the state untouched', () => {
  const s = createGame(pack);
  const r = reduce(s, idx, { type: 'give-item', crawlerId: 'rosa', itemId: 'nope' });
  assert.ok(r.error);
  assert.equal(r.state, s);
});

test('encounters skip absent crawlers and defeated monsters, and count rounds', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'absent', crawlerId: 'wren', absent: true }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }));
  const order = s.encounter.order;
  assert.deepEqual(order.slice(0, 3), ['c:rosa', 'c:theo', 'c:lou']);
  assert.equal(order.length, 6);
  assert.deepEqual(Object.values(s.encounter.monsters).map((m) => m.name), ['Pretzel Goblin 1', 'Pretzel Goblin 2', 'Pretzel Goblin 3']);
  const [g1, g2] = order.slice(3);
  ({ state: s } = run(s, { type: 'hp', targetId: g2, delta: -99 }));
  assert.equal(s.encounter.monsters[g2].down, true);
  ({ state: s } = run(s, { type: 'turn-set', targetId: g1 }, { type: 'turn-next' }));
  assert.notEqual(currentTurnId(s), g2, 'skips the downed goblin');
  ({ state: s } = run(s, { type: 'turn-next' }));
  assert.equal(currentTurnId(s), 'c:rosa');
  assert.equal(s.encounter.round, 2);
});

test('a player attack runs submit → to-hit roll → hit → damage roll → apply, with real dice', () => {
  let s = createGame(pack);
  let fx;
  ({ state: s } = run(s, { type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins-cart' }));
  const cart = Object.values(s.encounter.monsters).find((m) => m.monsterId === 'cart').id;
  ({ state: s } = run(s, { type: 'submit', crawlerId: 'rosa', action: { kind: 'attack', attack: 0, targetId: cart }, by: 'p1' }));
  assert.equal(s.queue[0].summary, 'Tire iron → Possessed Shopping Cart');
  ({ state: s } = run(s, { type: 'resolve-queue', queueId: s.queue[0].id }));
  const toHit = s.rolls.find((r) => r.purpose === 'to-hit');
  assert.equal(toHit.expr, '1d20+5');
  assert.equal(toHit.crawlerId, 'rosa');

  // another phone can't answer Rosa's roll, and a d20 can't show 25
  assert.ok(reduce(s, idx, { type: 'roll-result', rollId: toHit.id, values: [12], by: 'p2' }).error);
  assert.ok(reduce(s, idx, { type: 'roll-result', rollId: toHit.id, values: [25], by: 'p1' }).error);
  ({ state: s, fx } = run(s, { type: 'roll-result', rollId: toHit.id, values: [12], physical: true, by: 'p1' }));
  assert.equal(fx[0].total, 17);
  assert.equal(fx[0].physical, true);

  ({ state: s, fx } = run(s, { type: 'decide-hit', rollId: toHit.id, hit: true }));
  assert.equal(fx[0].kind, 'hit');
  const dmg = s.rolls.find((r) => r.purpose === 'damage');
  assert.equal(dmg.expr, '1d8+2');
  ({ state: s } = run(s, { type: 'roll-result', rollId: dmg.id, values: [6], by: 'p1' }));
  const done = s.rolls.find((r) => r.id === dmg.id);
  assert.equal(damageSuggestion(s, idx, done), 7, '8 damage minus the cart’s 1 DR');
  ({ state: s, fx } = run(s, { type: 'apply-damage', rollId: dmg.id, amount: 7 }));
  assert.equal(s.encounter.monsters[cart].hp, 7);
  assert.equal(s.queue.length, 0, 'the action is finished');
  assert.equal(fx[0].kind, 'damage');
});

test('a monster attack is rolled by the GM and a miss ends it', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'encounter-start', sceneId: 'boss', encounterId: 'king' }));
  const king = s.encounter.order.at(-1);
  ({ state: s } = run(s, { type: 'monster-attack', attackerId: king, attack: 0, targetId: 'c:lou' }));
  const r = s.rolls[0];
  assert.equal(r.crawlerId, null);
  assert.equal(r.expr, toHitExpr(idx, pack.monsters[3].attacks[0]));
  let fx;
  ({ state: s } = run(s, { type: 'roll-result', rollId: r.id, values: [3] }));
  ({ state: s, fx } = run(s, { type: 'decide-hit', rollId: r.id, hit: false }));
  assert.equal(fx[0].kind, 'miss');
  assert.equal(s.rolls.filter((x) => x.status === 'waiting').length, 0);
});

test('loot boxes wait on the phone until the player opens them', () => {
  let s = createGame(pack);
  let fx;
  ({ state: s } = run(s, { type: 'claim', crawlerId: 'theo', by: 'p1' }, { type: 'give-loot', crawlerId: 'theo', lootBoxId: 'gold-boss' }));
  const box = s.crawlers.theo.pendingLoot[0];
  ({ state: s, fx } = run(s, { type: 'open-loot', crawlerId: 'theo', pendingId: box.id, by: 'p1' }));
  assert.equal(fx[0].kind, 'loot-open');
  assert.equal(s.crawlers.theo.pendingLoot.length, 0);
  assert.equal(s.crawlers.theo.inventory.find((x) => x.itemId === 'smoothie').qty, 5);
  assert.ok(s.crawlers.theo.inventory.some((x) => x.itemId === 'foam-finger'));
  assert.ok(reduce(s, idx, { type: 'open-loot', crawlerId: 'theo', pendingId: box.id, by: 'p1' }).error, 'can’t open twice');
});

test('using an item can consume it', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'submit', crawlerId: 'rosa', action: { kind: 'item', itemId: 'smoothie' }, by: 'p1' }));
  ({ state: s } = run(s, { type: 'finish-queue', queueId: s.queue[0].id, consume: true }));
  assert.equal(s.crawlers.rosa.inventory.some((x) => x.itemId === 'smoothie'), false);
});

test('health never goes below 0 or above max', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'hp', targetId: 'c:wren', delta: -100 }));
  assert.equal(s.crawlers.wren.hp, 0);
  ({ state: s } = run(s, { type: 'hp', targetId: 'c:wren', delta: 100 }));
  assert.equal(s.crawlers.wren.hp, 14);
});

test('achievements go to every crawler picked', () => {
  let s = createGame(pack);
  let fx;
  ({ state: s, fx } = run(s, { type: 'award-achievement', achievementId: 'first-blood', crawlerIds: ['rosa', 'lou'] }));
  assert.equal(s.crawlers.rosa.achievements[0].title, 'First Blood!');
  assert.equal(s.crawlers.lou.achievements.length, 1);
  assert.deepEqual(fx[0].names, ['Rosa Vega', 'Big Lou']);
});

test('the public view hides GM notes, read-aloud text and monster numbers', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'set-scene', sceneId: 'food-court' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins-cart' }, { type: 'table', mode: 'npc', npcId: 'gary', line: 'Hi!' }));
  const view = publicView(s, idx, pack);
  const text = JSON.stringify(view);
  assert.ok(!text.includes('gmNotes'));
  assert.ok(!text.includes('Cowards'), 'monster GM notes stay private');
  assert.ok(!text.includes('shortcut through the kitchens'), 'NPC GM notes stay private');
  assert.ok(!text.includes('Plastic trays'), 'read-aloud text stays with the GM');
  assert.ok(!text.includes('"toHit":4'), 'monster attack numbers stay private');
  const goblin = view.encounter.monsters[0];
  assert.equal(goblin.hpPct, 1);
  assert.equal(goblin.hp, undefined);
  assert.equal(view.crawlers[0].attacks[0].toHit, '1d20+5');
  assert.equal(view.table.npc.name, 'Gary the Hot Dog');
});
