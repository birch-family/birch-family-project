import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validatePack, indexPack } from '../src/pack.js';
import { createGame, reduce, damagePreview } from '../src/state.js';
import { publicView } from '../src/view.js';
import { center, gridOf, neighbors, distance } from '../src/board.js';
import { beside } from './close-quarters.js';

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

const monstersOf = (s, monsterId) => Object.values(s.encounter.monsters).filter((m) => m.monsterId === monsterId).map((m) => m.id);

test('a fight runs in five steps and a new round gives everyone two actions again', () => {
  let s = createGame(pack);
  let fx;
  ({ state: s, fx } = run(s, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }));
  assert.equal(s.encounter.phase, 'declare');
  assert.equal(s.encounter.round, 1);
  assert.deepEqual(Object.values(s.encounter.monsters).map((m) => m.name), ['Pretzel Goblin 1', 'Pretzel Goblin 2', 'Pretzel Goblin 3']);
  assert.ok(fx.some((f) => f.kind === 'phase' && f.phase === 'declare'));
  const steps = [];
  for (let i = 0; i < 5; i += 1) { ({ state: s } = run(s, { type: 'phase-next' })); steps.push(s.encounter.phase); }
  assert.deepEqual(steps, ['react', 'resolve', 'act', 'cleanup', 'declare']);
  assert.equal(s.encounter.round, 2);
  assert.equal(s.crawlers.rosa.actions, 2);
});

test('an ambush starts with a surprise step of one action each', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins', surprise: 'crawlers' }));
  assert.equal(s.encounter.phase, 'surprise');
  assert.equal(s.crawlers.theo.actions, 1);
  ({ state: s } = run(s, { type: 'phase-next' }));
  assert.equal(s.encounter.phase, 'declare');
  assert.equal(s.encounter.round, 1);
  assert.equal(s.crawlers.theo.actions, 2);
});

test('a player attack: roll vs the mob’s Evade, the GM announces, an amazing hit adds the floor to damage', () => {
  let s = createGame(pack);
  let fx;
  ({ state: s } = run(s, { type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins-cart' }));
  const [cart] = monstersOf(s, 'cart');
  s = beside(s, idx, cart, 'rosa'); // close enough to swing (range.test.js covers walking up)
  // attacks wait for the crawlers' step
  assert.match(reduce(s, idx, { type: 'submit', crawlerId: 'rosa', action: { kind: 'attack', attack: 0, targetId: cart }, by: 'p1' }).error, /Crawlers act/);
  ({ state: s } = run(s, { type: 'phase-set', phase: 'act' }, { type: 'submit', crawlerId: 'rosa', action: { kind: 'attack', attack: 0, targetId: cart }, by: 'p1' }));
  assert.equal(s.queue[0].summary, 'Tire iron → Possessed Shopping Cart');
  assert.equal(s.crawlers.rosa.actions, 1, 'sending an action spends one');
  ({ state: s } = run(s, { type: 'resolve-queue', queueId: s.queue[0].id }));
  const toHit = s.rolls.find((r) => r.purpose === 'to-hit');
  assert.equal(toHit.expr, '1d20+5');
  assert.equal(toHit.difficulty, 11, 'the cart’s Evade score');

  assert.ok(reduce(s, idx, { type: 'roll-result', rollId: toHit.id, values: [12], by: 'p2' }).error, 'another phone can’t answer');
  assert.ok(reduce(s, idx, { type: 'roll-result', rollId: toHit.id, values: [25], by: 'p1' }).error, 'a d20 can’t show 25');
  ({ state: s, fx } = run(s, { type: 'roll-result', rollId: toHit.id, values: [16], physical: true, by: 'p1' }));
  assert.equal(fx[0].total, 21);
  assert.equal(s.rolls.find((r) => r.id === toHit.id).degree, 'amazing', '21 beats 11 by 10');

  ({ state: s, fx } = run(s, { type: 'announce-roll', rollId: toHit.id }));
  assert.equal(fx[0].kind, 'degree');
  assert.equal(fx[0].name, 'Amazing Success');
  const dmg = s.rolls.find((r) => r.purpose === 'damage');
  assert.equal(dmg.expr, '1d8+3', 'damage + floor 1');
  ({ state: s } = run(s, { type: 'roll-result', rollId: dmg.id, values: [6], by: 'p1' }));
  const preview = damagePreview(s, idx, s.rolls.find((r) => r.id === dmg.id));
  // 9 − DR 1 = 8 → two slots of 4
  assert.equal(preview.loss, 8);
  ({ state: s, fx } = run(s, { type: 'apply-damage', rollId: dmg.id, amount: preview.loss }));
  assert.equal(s.encounter.monsters[cart].hp, 8);
  assert.equal(s.queue.length, 0, 'the action is finished');
});

test('a natural 20 doubles the damage dice', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'claim', crawlerId: 'lou', by: 'p1' }, { type: 'encounter-start', sceneId: 'boss', encounterId: 'king', surprise: 'crawlers' }));
  const [king] = monstersOf(s, 'escalator-king');
  ({ state: s } = run(s, { type: 'submit', crawlerId: 'lou', action: { kind: 'attack', attack: 0, targetId: king }, by: 'p1' }));
  ({ state: s } = run(s, { type: 'resolve-queue', queueId: s.queue[0].id }));
  const r = s.rolls[0];
  ({ state: s } = run(s, { type: 'roll-result', rollId: r.id, values: [20], by: 'p1' }, { type: 'announce-roll', rollId: r.id }));
  assert.equal(s.rolls.find((x) => x.purpose === 'damage').expr, '2d6+3');
});

test('a failed attack stays open so a friend can Intervene, then the GM announces again', () => {
  let s = createGame(pack);
  let fx;
  ({ state: s } = run(s, { type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'claim', crawlerId: 'theo', by: 'p2' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins-cart' }, { type: 'phase-set', phase: 'act' }));
  const [cart] = monstersOf(s, 'cart');
  s = beside(s, idx, cart, 'rosa');
  ({ state: s } = run(s, { type: 'submit', crawlerId: 'rosa', action: { kind: 'attack', attack: 0, targetId: cart }, by: 'p1' }));
  ({ state: s } = run(s, { type: 'resolve-queue', queueId: s.queue[0].id }));
  const r = s.rolls[0];
  ({ state: s } = run(s, { type: 'roll-result', rollId: r.id, values: [5], by: 'p1' }, { type: 'announce-roll', rollId: r.id }));
  assert.equal(s.rolls[0].degree, 'near', '10 vs 11');
  assert.equal(s.rolls[0].window, true);
  assert.equal(publicView(s, idx, pack).openRolls[0].degreeName, 'Near Miss');
  assert.ok(reduce(s, idx, { type: 'intervene', rollId: r.id, crawlerId: 'rosa', by: 'p1' }).error, 'not on your own roll');
  ({ state: s } = run(s, { type: 'intervene', rollId: r.id, crawlerId: 'theo', by: 'p2' }));
  assert.equal(s.crawlers.theo.actions, 1);
  const help = s.rolls.find((x) => x.purpose === 'intervene');
  assert.equal(help.expr, '1d6');
  ({ state: s, fx } = run(s, { type: 'roll-result', rollId: help.id, values: [4], by: 'p2' }));
  const parent = s.rolls.find((x) => x.id === r.id);
  assert.equal(parent.total, 14);
  assert.equal(parent.degree, 'success');
  assert.equal(parent.announced, false, 'the GM announces the new result');
  ({ state: s, fx } = run(s, { type: 'announce-roll', rollId: r.id }));
  assert.ok(fx.some((f) => f.kind === 'hit'));
});

test('a failed attack with no one intervening is a miss once the GM closes it', () => {
  let s = createGame(pack);
  let fx;
  ({ state: s } = run(s, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins-cart' }, { type: 'phase-set', phase: 'act' }));
  const [cart] = monstersOf(s, 'cart');
  s = beside(s, idx, cart, 'rosa');
  ({ state: s } = run(s, { type: 'submit', crawlerId: 'rosa', action: { kind: 'attack', attack: 0, targetId: cart } }));
  ({ state: s } = run(s, { type: 'resolve-queue', queueId: s.queue[0].id }));
  const r = s.rolls[0];
  ({ state: s } = run(s, { type: 'roll-result', rollId: r.id, values: [3] }, { type: 'announce-roll', rollId: r.id }));
  ({ state: s, fx } = run(s, { type: 'close-roll', rollId: r.id }));
  assert.equal(fx[0].kind, 'miss');
  assert.equal(s.queue.length, 0);
});

test('AI Favor rerolls a d20 before the announcement, once, and never a natural 1', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'claim', crawlerId: 'wren', by: 'p1' }, { type: 'request-roll', crawlerId: 'wren', label: 'Charm the guard', expr: '1d20+3', difficulty: 12 }));
  const r = s.rolls[0];
  ({ state: s } = run(s, { type: 'roll-result', rollId: r.id, values: [1], by: 'p1' }));
  assert.match(reduce(s, idx, { type: 'reroll', rollId: r.id, by: 'p1' }).error, /natural 1/);
  ({ state: s } = run(s, { type: 'request-roll', crawlerId: 'wren', label: 'Again', expr: '1d20+3', difficulty: 12 }));
  const r2 = s.rolls.at(-1);
  ({ state: s } = run(s, { type: 'roll-result', rollId: r2.id, values: [5], by: 'p1' }, { type: 'reroll', rollId: r2.id, by: 'p1' }));
  assert.equal(s.crawlers.wren.favor, 1, 'Wren had 2');
  assert.equal(s.rolls.find((x) => x.id === r2.id).status, 'waiting');
  ({ state: s } = run(s, { type: 'roll-result', rollId: r2.id, values: [6], by: 'p1' }));
  assert.match(reduce(s, idx, { type: 'reroll', rollId: r2.id, by: 'p1' }).error, /one reroll/);
  ({ state: s } = run(s, { type: 'announce-roll', rollId: r2.id }));
  assert.match(reduce(s, idx, { type: 'reroll', rollId: r2.id, by: 'p1' }).error, /too late/);
});

test('mob attacks are Evade checks by the crawler; a failed Evade gets hit by GM-rolled damage', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'claim', crawlerId: 'theo', by: 'p1' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins-cart' }));
  const [cart] = monstersOf(s, 'cart');
  s = beside(s, idx, cart, 'theo');
  ({ state: s } = run(s, { type: 'declare', attackerId: cart, attack: 0, targetId: 'c:theo' }, { type: 'phase-next' }));
  const inc = s.encounter.attacks[0];
  assert.equal(inc.difficulty, 13);
  assert.equal(publicView(s, idx, pack).encounter.attacks[0].difficulty, undefined, 'players never see the number');
  ({ state: s } = run(s, { type: 'evade', incomingId: inc.id, by: 'p1' }));
  assert.equal(s.crawlers.theo.actions, 1, 'Evade costs an action');
  const ev = s.rolls[0];
  assert.equal(ev.purpose, 'evade');
  assert.equal(ev.expr, '1d20+3');
  ({ state: s } = run(s, { type: 'roll-result', rollId: ev.id, values: [2], by: 'p1' }));
  assert.equal(s.rolls[0].degree, 'fail', '5 vs 13');
  // the GM can override the result (here: the table agrees it was worse)
  ({ state: s } = run(s, { type: 'announce-roll', rollId: ev.id, degree: 'major', final: true }));
  assert.equal(s.encounter.attacks[0].status, 'hit');
  assert.equal(s.encounter.attacks[0].extra, 1, 'major fail: + floor damage');
  ({ state: s } = run(s, { type: 'phase-next' }, { type: 'mob-damage', incomingId: inc.id }));
  const dmg = s.rolls.find((r) => r.purpose === 'damage');
  assert.equal(dmg.crawlerId, null, 'the GM rolls mob damage');
  ({ state: s } = run(s, { type: 'roll-result', rollId: dmg.id, values: [3] }));
  const p = damagePreview(s, idx, s.rolls.find((r) => r.id === dmg.id));
  assert.equal(p.loss, 6, '3 + 2 + 1 = 6 → three slots of 2');
  ({ state: s } = run(s, { type: 'apply-damage', rollId: dmg.id, amount: p.loss }, { type: 'encounter-end' }));
  assert.equal(s.crawlers.theo.hp, 14);
  assert.ok(s.crawlers.theo.effects.some((e) => e.name === 'Minor Injury'), 'injury lands after the fight');
  assert.equal(s.crawlers.theo.actions, 2);
});

test('a great Evade gives Advantage on the next attack against that mob, used up once rolled', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'claim', crawlerId: 'theo', by: 'p1' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins-cart' }));
  const [cart] = monstersOf(s, 'cart');
  s = beside(s, idx, cart, 'theo');
  ({ state: s } = run(s, { type: 'declare', attackerId: cart, attack: 0, targetId: 'c:theo' }));
  ({ state: s } = run(s, { type: 'evade', incomingId: s.encounter.attacks[0].id, by: 'p1' }));
  ({ state: s } = run(s, { type: 'roll-result', rollId: s.rolls[0].id, values: [20], by: 'p1' }, { type: 'announce-roll', rollId: s.rolls[0].id }));
  assert.equal(s.encounter.attacks[0].status, 'evaded');
  assert.equal(s.crawlers.theo.effects[0].adv, 'adv');
  ({ state: s } = run(s, { type: 'phase-set', phase: 'act' }, { type: 'submit', crawlerId: 'theo', action: { kind: 'attack', attack: 0, targetId: cart }, by: 'p1' }));
  ({ state: s } = run(s, { type: 'resolve-queue', queueId: s.queue[0].id }));
  assert.equal(s.rolls.find((r) => r.purpose === 'to-hit').expr, '2d20kh1+6');
  assert.equal(s.crawlers.theo.effects.length, 0);
});

test('an area attack that is evaded still lands for half', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'encounter-start', sceneId: 'boss', encounterId: 'king' }));
  const [king] = monstersOf(s, 'escalator-king');
  ({ state: s } = run(s, { type: 'declare', attackerId: king, attack: 1, targetIds: ['c:rosa', 'c:lou'] }));
  assert.equal(s.encounter.attacks.length, 2);
  const inc = s.encounter.attacks[0];
  ({ state: s } = run(s, { type: 'evade', incomingId: inc.id }));
  ({ state: s } = run(s, { type: 'roll-result', rollId: s.rolls[0].id, values: [15] }, { type: 'announce-roll', rollId: s.rolls[0].id }));
  assert.equal(s.encounter.attacks[0].status, 'hit');
  ({ state: s } = run(s, { type: 'mob-damage', incomingId: inc.id }));
  const dmg = s.rolls.find((r) => r.purpose === 'damage');
  ({ state: s } = run(s, { type: 'roll-result', rollId: dmg.id, values: [6, 6] }));
  // 12 halved to 6, minus Rosa's DR 1 = 5 → one slot of 3
  assert.equal(damagePreview(s, idx, s.rolls.find((r) => r.id === dmg.id)).loss, 3);
});

test('a mob with Disadvantage gives a free Evade; failing it allows a paid second try', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }));
  const [g1] = monstersOf(s, 'pretzel-goblin');
  s = beside(s, idx, g1, 'rosa');
  ({ state: s } = run(s, { type: 'declare', attackerId: g1, attack: 0, targetId: 'c:rosa', adv: 'dis' }));
  const inc = s.encounter.attacks[0];
  assert.equal(inc.difficulty, 6, '11 − 5');
  ({ state: s } = run(s, { type: 'evade', incomingId: inc.id, by: 'p1' }));
  assert.equal(s.crawlers.rosa.actions, 2, 'the first try is free');
  ({ state: s } = run(s, { type: 'roll-result', rollId: s.rolls[0].id, values: [2], by: 'p1' }, { type: 'announce-roll', rollId: s.rolls[0].id, final: true }));
  assert.equal(publicView(s, idx, pack).encounter.attacks[0].retry, true);
  ({ state: s } = run(s, { type: 'evade', incomingId: inc.id, by: 'p1' }));
  assert.equal(s.crawlers.rosa.actions, 1);
  assert.match(reduce(s, idx, { type: 'evade', incomingId: inc.id, by: 'p1' }).error, /too late/);
});

test('going to 0 health starts the dying countdown; healing stops it', () => {
  let s = createGame(pack);
  let fx;
  ({ state: s } = run(s, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }));
  ({ state: s, fx } = run(s, { type: 'hp', targetId: 'c:lou', delta: -100 }));
  assert.equal(fx.find((f) => f.kind === 'down').rounds, 2, 'Lou’s CON mod');
  assert.equal(publicView(s, idx, pack).crawlers.find((c) => c.id === 'lou').dying, 2);
  assert.match(reduce(s, idx, { type: 'submit', crawlerId: 'lou', action: { kind: 'other', text: 'I crawl away' } }).error, /0 health/);
  ({ state: s } = run(s, { type: 'phase-set', phase: 'cleanup' }));
  assert.equal(s.crawlers.lou.effects[0].rounds, 1);
  ({ state: s, fx } = run(s, { type: 'hp', targetId: 'c:lou', delta: -2 }));
  assert.ok(fx.some((f) => f.kind === 'dead'), 'damage while dying takes a round off');
  ({ state: s } = run(s, { type: 'hp', targetId: 'c:lou', delta: 4 }));
  assert.equal(s.crawlers.lou.effects.length, 0);
});

test('injuries take off from checks; rests clear them, heal by slots and use up the clock', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'effect-add', targetId: 'c:rosa', effectId: 'minor-injury' }));
  assert.equal(publicView(s, idx, pack).crawlers[0].attacks[0].toHit, '1d20+3', 'injury: −2 to checks');
  ({ state: s } = run(s, { type: 'hp', targetId: 'c:rosa', delta: -15 }, { type: 'mana', crawlerId: 'rosa', delta: -3 }));
  ({ state: s } = run(s, { type: 'rest', kind: 'short' }));
  assert.equal(s.crawlers.rosa.hp, 30, '15 + 5 slots of 3, capped');
  assert.equal(s.crawlers.rosa.mana, 1, 'half of INT 3, rounded down');
  assert.equal(s.crawlers.rosa.effects.length, 0);
  assert.equal(s.clock.hoursLeft, 148);
});

test('the same non-stacking effect only lands once', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'effect-add', targetId: 'c:rosa', effectId: 'stunned' }));
  assert.match(reduce(s, idx, { type: 'effect-add', targetId: 'c:rosa', effectId: 'stunned' }).error, /doesn't stack/);
  ({ state: s } = run(s, { type: 'effect-add', targetId: 'c:rosa', effectId: 'bleeding' }, { type: 'effect-add', targetId: 'c:rosa', effectId: 'bleeding' }));
  assert.equal(s.crawlers.rosa.effects.length, 3);
});

test('the floor clock counts down and a new floor resets it', () => {
  let s = createGame(pack);
  assert.deepEqual(s.clock, { floor: 1, hoursLeft: 150 });
  ({ state: s } = run(s, { type: 'clock', advance: 10 }));
  assert.equal(s.clock.hoursLeft, 140);
  ({ state: s } = run(s, { type: 'clock', floor: 2 }));
  assert.deepEqual(s.clock, { floor: 2, hoursLeft: 180 });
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

test('loot boxes only open in a saferoom, when the pack marks one', () => {
  // a pack with a saferoom: the second scene. The game starts in the first, out in the open.
  const p2 = structuredClone(pack);
  p2.scenes[1].saferoom = true;
  assert.deepEqual(validatePack(p2).errors, []);
  const idx2 = indexPack(p2);
  const go = (st, a) => reduce(st, idx2, a, 1000);
  let s = createGame(p2);
  s = go(s, { type: 'claim', crawlerId: 'theo', by: 'p1' }).state;
  s = go(s, { type: 'give-loot', crawlerId: 'theo', lootBoxId: 'gold-boss' }).state;
  const box = s.crawlers.theo.pendingLoot[0];
  assert.equal(publicView(s, idx2, p2).lootOpens, false, 'the phone shows it locked');
  const no = go(s, { type: 'open-loot', crawlerId: 'theo', pendingId: box.id, by: 'p1' });
  assert.match(no.error, /saferoom/);
  // the GM can still bend the rule
  assert.equal(go(s, { type: 'open-loot', crawlerId: 'theo', pendingId: box.id, by: 'gm' }).error, undefined);
  // in the saferoom it opens
  s = go(s, { type: 'set-scene', sceneId: p2.scenes[1].id }).state;
  assert.equal(s.sceneId, p2.scenes[1].id);
  assert.equal(publicView(s, idx2, p2).lootOpens, true);
  const yes = go(s, { type: 'open-loot', crawlerId: 'theo', pendingId: box.id, by: 'p1' });
  assert.equal(yes.error, undefined);
  assert.equal(yes.state.crawlers.theo.pendingLoot.length, 0);
  // a pack that marks no saferoom opens boxes anywhere (the demo above), and the flag must be true/false
  p2.scenes[0].saferoom = 'yes';
  assert.ok(validatePack(p2).errors.some((e) => /saferoom is true or false/.test(e)));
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
  assert.equal(s.crawlers.wren.hp, 20);
});

test('achievements go to every crawler picked', () => {
  let s = createGame(pack);
  let fx;
  ({ state: s, fx } = run(s, { type: 'award-achievement', achievementId: 'first-blood', crawlerIds: ['rosa', 'lou'] }));
  assert.equal(s.crawlers.rosa.achievements[0].title, 'First Blood!');
  assert.equal(s.crawlers.lou.achievements.length, 1);
  assert.deepEqual(fx[0].names, ['Rosa Vega', 'Big Lou']);
});

test('the public view hides GM notes and read-aloud text, and shows a monster’s health and Evade', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'set-scene', sceneId: 'food-court' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins-cart' }, { type: 'table', mode: 'npc', npcId: 'gary', line: 'Hi!' }));
  const view = publicView(s, idx, pack);
  const text = JSON.stringify(view);
  assert.ok(!text.includes('gmNotes'));
  assert.ok(!text.includes('Cowards'), 'monster GM notes stay private');
  assert.ok(!text.includes('shortcut through the kitchens'), 'NPC GM notes stay private');
  assert.ok(!text.includes('Plastic trays'), 'read-aloud text stays with the GM');
  assert.ok(!text.includes('"difficulty"'), 'the GM’s own fields stay private (a roll’s number goes out as "need")');
  const goblin = view.encounter.monsters[0];
  const live = s.encounter.monsters[goblin.id];
  assert.equal(goblin.hpPct, 1);
  assert.deepEqual([goblin.hp, goblin.maxHp], [live.hp, live.maxHp], 'health in numbers, like a crawler’s');
  assert.equal(goblin.evade, idx.monsters.get(live.monsterId).evade, 'the number to hit it');
  assert.equal(view.crawlers[0].attacks[0].toHit, '1d20+5');
  assert.equal(view.table.npc.name, 'Gary the Hot Dog');
});

test('a per-crawler fight scales with the party: everyone not sitting out, phone or not', () => {
  let { state } = run(createGame(pack), { type: 'claim', crawlerId: 'rosa', by: 'phone-a' }, { type: 'claim', crawlerId: 'lou', by: 'phone-b' });
  ({ state } = run(state, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'pigeons' }));
  assert.equal(Object.keys(state.encounter.monsters).length, 5, 'two players and two companions: one pigeon each plus one');
  ({ state } = run(createGame(pack), { type: 'absent', crawlerId: 'theo', absent: true }, { type: 'absent', crawlerId: 'wren', absent: true }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'pigeons' }));
  assert.equal(Object.keys(state.encounter.monsters).length, 3, 'two sitting out: sized for the other two');
  ({ state } = run(createGame(pack), { type: 'encounter-start', sceneId: 'food-court', encounterId: 'pigeons' }));
  assert.equal(Object.keys(state.encounter.monsters).length, 5, 'nobody joined yet: sized for all four');
});

test('skills and sheet notes reach the phone with the check number worked out', () => {
  const v = publicView(createGame(pack), idx, pack);
  const rosa = v.crawlers.find((c) => c.id === 'rosa');
  const climb = rosa.skills.find((k) => k.name === 'Climbing');
  assert.equal(climb.check, 2 + pack.crawlers[0].stats.str.mod);
  assert.equal(rosa.skills.find((k) => k.name === 'Bodyguard').check, null, 'passive skills have no roll');
  assert.equal(rosa.notes[0].title, 'Before the dungeon');
  const bad = structuredClone(pack);
  bad.crawlers[0].skills.push({ name: 'Juggling', rank: -1, stat: 'luck' });
  const r = validatePack(bad);
  assert.ok(r.errors.some((e) => e.includes('rank must be')));
  assert.ok(r.errors.some((e) => e.includes('stat must be one of')));
});

test('battle map: a fight puts the party and the mobs on the board, and the TV shows it', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'set-scene', sceneId: 'food-court' }, { type: 'absent', crawlerId: 'wren', absent: true }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }));
  const board = s.board['food-court'];
  const monsters = Object.keys(s.encounter.monsters);
  assert.deepEqual(board['c:rosa'], { col: 1, row: 7 }, 'first crawler on the first party cell');
  assert.equal(board['c:wren'], undefined, 'a crawler sitting out gets no token');
  for (const m of monsters) assert.ok(board[m], `${m} is on the board`);
  const cells = Object.values(board).map((c) => `${c.col},${c.row}`);
  assert.equal(new Set(cells).size, cells.length, 'no two tokens share a cell');
  assert.equal(s.tv.mode, 'map');
  const v = publicView(s, idx, pack);
  assert.equal(v.board.grid.type, 'hex');
  assert.equal(v.board.tokens.filter((t) => t.kind === 'monster').length, monsters.length);
  const rosa = v.board.tokens.find((t) => t.id === 'c:rosa');
  assert.deepEqual({ x: rosa.x, y: rosa.y }, center(v.board.grid, { col: 1, row: 7 }), 'the first party cell');
  ({ state: s } = run(s, { type: 'encounter-remove', targetId: monsters[0] }));
  assert.equal(s.board['food-court'][monsters[0]], undefined);
  ({ state: s } = run(s, { type: 'encounter-end' }));
  assert.deepEqual(Object.keys(s.board['food-court']).sort(), ['c:lou', 'c:rosa', 'c:theo'], 'mob tokens leave with the fight, the party stays');
});

test('battle map: a phone moves only its own crawler, onto the map', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'set-scene', sceneId: 'food-court' }, { type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'place-party' }));
  ({ state: s } = run(s, { type: 'move-approval', value: 'always' }, { type: 'move-token', tokenId: 'c:rosa', col: 5, row: 4, by: 'p1' }, { type: 'accept-move', crawlerId: 'rosa' }));
  assert.deepEqual(s.board['food-court']['c:rosa'], { col: 5, row: 4 });
  assert.match(reduce(s, idx, { type: 'move-token', tokenId: 'c:theo', col: 5, row: 5, by: 'p1' }).error, /own crawler/);
  assert.match(reduce(s, idx, { type: 'move-token', tokenId: 'c:rosa', col: 16, row: 0, by: 'p1' }).error, /off the map/);
  assert.match(reduce(s, idx, { type: 'remove-token', tokenId: 'c:rosa', by: 'p1' }).error, /GM-only/);
  ({ state: s } = run(s, { type: 'move-token', tokenId: 'n:gary', col: 3, row: 3 }));
  assert.equal(publicView(s, idx, pack).board.tokens.find((t) => t.id === 'n:gary').kind, 'npc');
  ({ state: s } = run(s, { type: 'set-scene', sceneId: 'boss' }));
  assert.equal(publicView(s, idx, pack).board, null, 'no board on a scene without a gridded map');
  assert.match(reduce(s, idx, { type: 'move-token', tokenId: 'c:rosa', col: 1, row: 1, by: 'p1' }).error, /no battle map/);
  ({ state: s } = run(s, { type: 'set-scene', sceneId: 'food-court' }, { type: 'clear-board' }));
  assert.deepEqual(s.board['food-court'], {});
});

test('battle map: saves from before the board still load', () => {
  const old = createGame(pack);
  delete old.board;
  const { state: s } = run(old, { type: 'set-scene', sceneId: 'food-court' }, { type: 'place-party' });
  assert.equal(Object.keys(s.board['food-court']).length, 4);
  assert.ok(publicView(s, idx, pack).board);
});

test('battle map: exploring, a phone asks to move and the GM accepts or declines', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'set-scene', sceneId: 'food-court' }, { type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'claim', crawlerId: 'theo', by: 'p2' }, { type: 'place-party' }));
  const start = s.board['food-court']['c:rosa'];
  let fx;
  ({ state: s, fx } = run(s, { type: 'move-token', tokenId: 'c:rosa', col: 6, row: 5, by: 'p1' }));
  assert.deepEqual(s.board['food-court']['c:rosa'], start, 'nothing moves yet');
  assert.ok(fx.some((f) => f.kind === 'move-proposed' && f.crawlerId === 'rosa'));
  const v = publicView(s, idx, pack);
  assert.deepEqual(v.board.proposals.map((p) => [p.crawlerId, p.col, p.row, p.x, p.y]), [['rosa', 6, 5, 700, center(v.board.grid, { col: 6, row: 5 }).y]]);
  ({ state: s } = run(s, { type: 'move-token', tokenId: 'c:theo', col: 7, row: 6, by: 'p2' }, { type: 'decline-move', crawlerId: 'theo' }));
  assert.equal(s.proposals.theo, undefined);
  ({ state: s } = run(s, { type: 'move-token', tokenId: 'c:theo', col: 7, row: 6, by: 'p2' }, { type: 'accept-move' }));
  assert.deepEqual(s.board['food-court']['c:rosa'], { col: 6, row: 5 }, 'accept all');
  assert.deepEqual(s.board['food-court']['c:theo'], { col: 7, row: 6 });
  assert.deepEqual(s.proposals, {});
  ({ state: s } = run(s, { type: 'move-token', tokenId: 'c:rosa', col: 2, row: 2, by: 'p1' }));
  assert.match(reduce(s, idx, { type: 'cancel-move', crawlerId: 'rosa', by: 'p2' }).error, /not your crawler/);
  ({ state: s } = run(s, { type: 'cancel-move', crawlerId: 'rosa', by: 'p1' }));
  assert.deepEqual(s.proposals, {});
  ({ state: s } = run(s, { type: 'move-token', tokenId: 'c:rosa', col: 2, row: 2, by: 'p1' }, { type: 'set-scene', sceneId: 'boss' }));
  assert.deepEqual(s.proposals, {}, 'a new scene drops old requests');
});

test('battle map: the whole party gets placed, companions too, but not anyone sitting out', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'set-scene', sceneId: 'food-court' }, { type: 'claim', crawlerId: 'theo', by: 'p1' }, { type: 'absent', crawlerId: 'lou', absent: true }, { type: 'place-party' }));
  assert.deepEqual(Object.keys(s.board['food-court']).sort(), ['c:rosa', 'c:theo', 'c:wren']);
  ({ state: s } = run(s, { type: 'move-token', tokenId: 'c:lou', col: 4, row: 4 }));
  assert.ok(s.board['food-court']['c:lou'], 'the GM can still put anyone on the map');
});

test('battle map: in a fight a phone moves straight away, unless the GM wants to approve every move', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'set-scene', sceneId: 'food-court' }, { type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }));
  // the book: a Move Action, in the crawlers' step, as far as Move + Step (30 ft), costing an action
  const g = gridOf(idx.scenes.get('food-court'));
  const at = s.board['food-court']['c:rosa'];
  const free = (c) => !Object.values(s.board['food-court']).some((x) => x.col === c.col && x.row === c.row);
  const next = neighbors(g, at).find(free);
  assert.match(reduce(s, idx, { type: 'move-token', tokenId: 'c:rosa', ...next, by: 'p1' }).error, /Moving happens in/, 'not while the mobs declare');
  ({ state: s } = run(s, { type: 'phase-set', phase: 'act' }, { type: 'move-token', tokenId: 'c:rosa', ...next, by: 'p1' }));
  assert.deepEqual(s.board['food-court']['c:rosa'], next);
  assert.equal(s.crawlers.rosa.actions, 1, 'a Move costs an action');
  const far = [...Array(g.rows).keys()].flatMap((row) => [...Array(g.cols).keys()].map((col) => ({ col, row }))).find((c) => distance(g, next, c) * g.feet > 30 && free(c));
  assert.match(reduce(s, idx, { type: 'move-token', tokenId: 'c:rosa', ...far, by: 'p1' }).error, /Too far/);
  const again = neighbors(g, next).find((c) => free(c) && !(c.col === at.col && c.row === at.row));
  ({ state: s } = run(s, { type: 'move-approval', value: 'always' }, { type: 'move-token', tokenId: 'c:rosa', ...again, by: 'p1' }));
  assert.deepEqual(s.board['food-court']['c:rosa'], next);
  assert.deepEqual(s.proposals.rosa, { ...again, sceneId: 'food-court' });
  assert.match(reduce(s, idx, { type: 'accept-move', crawlerId: 'rosa', by: 'p1' }).error, /GM-only/);
});

test('battle map: scenes that name the same board share token positions', () => {
  const p2 = structuredClone(pack);
  const fc = p2.scenes.find((x) => x.id === 'food-court');
  p2.scenes.push({ ...structuredClone(fc), id: 'food-court-later', title: 'Later', encounters: [], beats: [], secrets: [] });
  fc.grid.board = 'court';
  p2.scenes.at(-1).grid.board = 'court';
  const i2 = indexPack(p2);
  assert.deepEqual(validatePack(p2).errors, []);
  let s = createGame(p2);
  const go = (a) => { const r = reduce(s, i2, a, 1000); assert.equal(r.error, undefined); s = r.state; };
  go({ type: 'set-scene', sceneId: 'food-court' });
  go({ type: 'place-party' });
  go({ type: 'move-token', tokenId: 'c:rosa', col: 9, row: 4 });
  go({ type: 'set-scene', sceneId: 'food-court-later' });
  assert.deepEqual(s.board.court['c:rosa'], { col: 9, row: 4 });
  assert.equal(publicView(s, i2, p2).board.tokens.find((t) => t.id === 'c:rosa').col, 9);
  p2.scenes.at(-1).grid.party = [[99, 0]];
  assert.match(validatePack(p2).errors.join(' '), /off the 16×10 board/);
});

test('an achievement can carry its reward: AI Favor and a loot box', () => {
  const p = structuredClone(pack);
  p.achievements[0].favor = 1;
  p.achievements[0].lootBoxId = p.lootBoxes[0].id;
  assert.deepEqual(validatePack(p).errors, []);
  const i2 = indexPack(p);
  const s = createGame(p);
  const before = s.crawlers.rosa.favor;
  const r = reduce(s, i2, { type: 'award-achievement', crawlerIds: ['rosa'], achievementId: p.achievements[0].id }, 1000);
  assert.equal(r.error, undefined);
  assert.equal(r.state.crawlers.rosa.favor, before + 1);
  assert.deepEqual(r.state.crawlers.rosa.pendingLoot.map((x) => x.lootBoxId), [p.lootBoxes[0].id]);
  assert.equal(r.state.crawlers.theo.pendingLoot.length, 0);
  // a plain achievement gives only the title
  const r2 = reduce(s, idx, { type: 'award-achievement', crawlerIds: ['rosa'], achievementId: pack.achievements[0].id }, 1000);
  assert.equal(r2.state.crawlers.rosa.favor, before);
  assert.equal(r2.state.crawlers.rosa.pendingLoot.length, 0);
  p.achievements[1].lootBoxId = 'nope';
  assert.ok(validatePack(p).errors.some((e) => e.includes('unknown loot box "nope"')));
});

test('a round-limited effect lasts through the next round, then wears off; the fight ending clears it too', () => {
  let s = createGame(pack);
  ({ state: s } = run(s, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }));
  ({ state: s } = run(s, { type: 'effect-add', targetId: 'c:rosa', name: 'Marked', kind: 'debuff', rounds: 1 }));
  const has = () => s.crawlers.rosa.effects.some((x) => x.name === 'Marked');
  const toCleanup = () => { while (s.encounter.phase !== 'cleanup') ({ state: s } = run(s, { type: 'phase-next' })); };
  toCleanup();
  assert.ok(has(), 'still on after the round it was given');
  ({ state: s } = run(s, { type: 'phase-next' }));
  assert.equal(s.encounter.round, 2);
  assert.ok(has(), 'on for the next round’s declare');
  toCleanup();
  assert.ok(!has(), 'gone after the next round');
  assert.ok(s.log.some((l) => /Marked wore off/.test(l.text)));
  // a longer one is cleared when the fight ends
  ({ state: s } = run(s, { type: 'effect-add', targetId: 'c:rosa', name: 'Marked', kind: 'debuff', rounds: 5 }));
  ({ state: s } = run(s, { type: 'encounter-end' }));
  assert.ok(!has());
});

test('numbered mobs use the short name when the pack gives one', () => {
  const p2 = JSON.parse(JSON.stringify(pack));
  const gob = p2.monsters.find((m) => /goblin/i.test(m.name));
  gob.short = 'Goblin';
  const idx2 = indexPack(p2);
  const s = reduce(createGame(p2), idx2, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }, 1).state;
  assert.deepEqual(Object.values(s.encounter.monsters).map((m) => m.name), ['Goblin 1', 'Goblin 2', 'Goblin 3']);
});

test('moving to another scene takes the last scene’s NPC off the table (a fight or idle stays)', () => {
  const [a, b] = pack.scenes;
  const npc = pack.npcs[0];
  let { state: s } = run(createGame(pack), { type: 'set-scene', sceneId: a.id }, { type: 'table', mode: 'npc', npcId: npc.id, line: 'Hi' });
  assert.equal(s.table.mode, 'npc');
  ({ state: s } = run(s, { type: 'set-scene', sceneId: b.id }));
  assert.deepEqual(s.table, { mode: 'idle', npcId: null, line: '' });
  ({ state: s } = run(s, { type: 'table', mode: 'encounter' }, { type: 'set-scene', sceneId: a.id }));
  assert.equal(s.table.mode, 'encounter');
});
