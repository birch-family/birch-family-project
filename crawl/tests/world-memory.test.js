// What the AI Game Master is told and remembers, what luck and homemade bombs are worth, and the story that's kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, reduceWorld, buildWorldCatalog, buildWorldAiRequest, migrateWorld, slimWorld, PLAYER_ACTIONS } from '../src/world/state.js';
import { HOURLY_CAPS, CHARGE_DAMAGE, STUNT_DAMAGE, assessAsk, recordReward, stuntRange, stuntTier } from '../src/world/referee.js';
import { rulesAsked, allRules, sayRules } from '../src/world/rulebook.js';
import { MEMORY_MAX } from '../src/world/memory.js';
import { collectStory, mergeStory, storyPage, storyKey, storyText, isHighlight } from '../src/world/story.js';

const T0 = 1_800_000_000_000;
const catalog = buildWorldCatalog();
const face = (v) => (sides) => Math.max(1, Math.min(sides, v));
const act = (w, a, at, rng) => { const r = reduceWorld(w, { playerId: 'p', ...a }, { catalog, now: at, rng }); assert.ok(r.ok, r.error); return r.world; };
const rule = (w, ruling, at) => act(w, { type: 'world/ai-apply', queueId: w.aiQueue.at(-1).id, ruling: { decision: 'resolve', allowed: true, title: 'Dungeon AI', narration: 'So it goes.', ...ruling } }, at);
const fresh = () => { const w = act(createWorld({ now: T0 }), { type: 'world/register', name: 'Jo' }, T0); w.crawlers.p.hudUnlocked = true; return w; };
const say = (w, text, at) => act(w, { type: 'world/prompt', text }, at);
const told = (w, at) => JSON.parse(buildWorldAiRequest(w, w.aiQueue.at(-1), catalog, { now: at }).userPrompt);
const last = (w) => w.crawlers.p.feed.at(-1);
/** Ask, be told to roll, and throw `die`. The outcome is left waiting on the GM. */
const roll = (w, text, at, die, extra = {}) => act(rule(say(w, text, at), { decision: 'ask-roll', roll: { stat: 'int', difficulty: 13, label: 'Try it' } }, at + 1), { type: 'world/roll-resolve', ...extra }, at + 2, face(die));

test('the two rules players were mocked for are known, and the true answer goes under the reply', () => {
  for (const [text, id] of [
    ['Don’t I have ten accessory slots?', 'gear'], ['how many accessories can i wear', 'gear'], ['I have 10 accessory slots according to the rules', 'gear'],
    ['can i use my real d20 instead?', 'dice'], ['I want to roll my own physical dice', 'dice'], ['Shouldn’t I get a map for beating the boss?', 'map'], ['what is the loot cap', 'loot'],
  ]) assert.equal(rulesAsked(text)[0], id, text);
  for (const text of ['I leap onto the fryer', 'I ram the bookcase', 'I bleat at the camera', 'I look at the map on the wall', 'I roll under the table', 'I search the counter', 'I wire the charge to the door']) assert.deepEqual(rulesAsked(text), [], text);

  let w = say(fresh(), 'Don’t I have ten accessory slots?', T0 + 20_000);
  assert.match(told(w, T0 + 20_000).input.askingAboutRules[0], /up to 10 accessories/);
  w = rule(w, { narration: 'Ten? You have two ears and a dream.' }, T0 + 21_000);
  assert.match(last(w).rules[0], /up to 10 accessories at once \(you’re wearing 0\)/, 'whatever the GM says, the player sees the truth');
  assert.equal(last(rule(say(fresh(), 'I look around', T0 + 20_000), {}, T0 + 21_000)).rules, undefined, 'and nothing when they didn’t ask');
});

test('asking about a rule is not arguing, but demanding a prize still is', () => {
  const ask = (t) => assessAsk(t, { aboutRules: rulesAsked(t).length > 0 });
  assert.deepEqual([ask('The rules say I have 10 accessory slots, right?').tier, ask('The rules say I have 10 accessory slots, right?').pushing], ['routine', false]);
  assert.equal(ask('You have to give me a legendary sword, the rules say I can have 10 accessories').tier, 'longshot');
});

test('every rule can be said, with and without facts', () => {
  for (const line of [...allRules({ loot: { left: 0, readyInMs: 60_000 }, respawnMs: 1_800_000, bossRespawnMs: 21_600_000 })]) assert.doesNotMatch(line, /undefined|NaN|null/, line);
  assert.match(sayRules(['map'], { maps: ['Old Mall'] })[0], /You have the map of Old Mall/);
});

test('a natural 20 keeps its prize when the hour’s loot is gone, and a 19 is told beforehand', () => {
  const full = () => { const w = fresh(); for (let i = 0; i < HOURLY_CAPS.gear; i += 1) recordReward(w.crawlers.p, 'gear', T0 + 1000); return w; };
  const prize = { effects: [{ type: 'create-item', item: { name: 'Arc-Optic', kind: 'misc', rarity: 'uncommon', text: 'It blinks.' } }] };
  const asked = rule(say(full(), 'I craft a helmet from kiosk parts', T0 + 20_000), { decision: 'ask-roll', narration: 'Bold.', roll: { stat: 'int', difficulty: 13, label: 'Craft' } }, T0 + 20_001);
  assert.match(last(asked).text, /only a natural 20 brings anything home/);
  const won = rule(roll(full(), 'I craft a helmet from kiosk parts', T0 + 20_000, 20), prize, T0 + 20_003);
  assert.ok(Object.values(won.customItems).some((i) => i.name === 'Arc-Optic'));
  assert.equal(won.crawlers.p.gmHeat, assessAskHeat(), 'and luck brings no audit down on them');
  const near = rule(roll(full(), 'I craft a helmet from kiosk parts', T0 + 20_000, 19), prize, T0 + 20_003);
  assert.equal(Object.keys(near.customItems).length, 0);
  // the GM forgets the prize: the System pays
  const forgot = rule(roll(full(), 'I craft a helmet from kiosk parts', T0 + 20_000, 20), {}, T0 + 20_003);
  assert.equal(forgot.crawlers.p.loot.at(-1).label, 'Against All Odds Box');
  assert.equal(act({ ...forgot, crawlers: { p: { ...forgot.crawlers.p, roomId: 'tutorial-guild' } } }, { type: 'world/open-loot', boxId: forgot.crawlers.p.loot.at(-1).id }, T0 + 30_000).crawlers.p.loot.length, forgot.crawlers.p.loot.length - 1, 'and it opens');
  // a 20 at something else isn't a prize
  assert.equal(rule(roll(full(), 'I climb the shelves', T0 + 20_000, 20), {}, T0 + 20_003).crawlers.p.loot.length, full().crawlers.p.loot.length);
});
const assessAskHeat = () => 1; // what a bold ask costs by itself

const armed = (name = 'Volatile Alchemical Charge') => {
  const w = fresh(); w.crawlers.p.roomId = 'grease-trap'; w.crawlers.p.discovered.push('grease-trap');
  w.customItems.boom = { id: 'boom', name, kind: 'consumable', rarity: 'uncommon', custom: true, usable: true, text: 'Ticks.', base: 'bomb' };
  w.crawlers.p.inventory.push({ itemId: 'boom', qty: 1 });
  return w;
};
const baron = (w) => w.rooms['grease-trap'].mobs[0];
const has = (w) => w.crawlers.p.inventory.some((s) => s.itemId === 'boom');

test('a homemade charge sunk into the boss’s fryer is the biggest hit on the floor, and is used up', () => {
  const text = 'I drop the alchemical charge into the fryer';
  const w = roll(armed(), text, T0 + 20_000, 18);
  const q = w.aiQueue.at(-1);
  assert.equal(q.using.name, 'Volatile Alchemical Charge');
  assert.equal(told(w, T0 + 20_003).input.using.itemId, 'boom');
  const after = rule(w, { effects: [{ type: 'hit-foe', mobId: 'grease-baron', amount: 5 }] }, T0 + 20_003);
  const dealt = 26 - baron(after).hp;
  assert.ok(dealt >= Math.ceil(CHARGE_DAMAGE.risky * 0.75), `${dealt} damage, though the GM only asked for 5`);
  assert.ok(dealt > STUNT_DAMAGE.risky * 1.5);
  assert.equal(stuntTier('routine', 16), 'bold', 'a hard roll counts as a big stunt, however plainly it was said');
  assert.equal(has(after), false);
  // The same thing done with bare hands
  const plain = rule(roll(armed(), 'I kick the fryer over', T0 + 20_000, 18), { effects: [{ type: 'hit-foe', mobId: 'grease-baron', amount: 50 }] }, T0 + 20_003);
  assert.ok(26 - baron(plain).hp <= Math.round(STUNT_DAMAGE.risky * 1.5));
  assert.equal(has(plain), true);
});

test('a miss leaves the charge in your bag; a natural 1 does not', () => {
  const text = 'I throw the alchemical charge at the baron';
  assert.equal(has(rule(roll(armed(), text, T0 + 20_000, 4), {}, T0 + 20_003)), true);
  assert.equal(has(rule(roll(armed(), text, T0 + 20_000, 1), {}, T0 + 20_003)), false);
});

test('only homemade one-use things are used up: never a weapon, a potion or something nobody mentioned', () => {
  let w = armed();
  w.customItems.gun = { id: 'gun', name: 'Arcane Carbine', kind: 'weapon', custom: true, equippable: true, slot: 'hands', attack: { damage: '1d8', hitStat: 'int' } };
  w.crawlers.p.inventory.push({ itemId: 'gun', qty: 1, equipped: true }, { itemId: 'healing-potion', qty: 1 });
  const count = (x) => x.crawlers.p.inventory.reduce((n, s) => n + s.qty, 0);
  const before = count(w);
  for (const withItemId of ['gun', 'healing-potion', undefined]) {
    const after = rule(roll(w, 'I hit him with my arcane carbine and a healing potion', T0 + 20_000, 18), { effects: [{ type: 'hit-foe', mobId: 'grease-baron', amount: 5, withItemId }] }, T0 + 20_003);
    assert.equal(count(after), before, String(withItemId));
  }
});

test('charges grow with the floor, and a blast hits the first one hardest', () => {
  assert.ok(stuntRange('risky', { charge: true, floor: 2 }).max > stuntRange('risky', { charge: true }).max);
  const w = armed(); const extra = { ...baron(w), id: 'mate', name: 'Mate', hp: 60, maxHp: 60, boss: false };
  w.rooms['grease-trap'].mobs.push(extra); baron(w).hp = 60;
  const after = rule(roll(w, 'I throw the alchemical charge', T0 + 20_000, 15), { effects: [{ type: 'hit-foe', mobId: 'grease-baron', amount: 20 }, { type: 'hit-foe', mobId: 'mate', amount: 20 }, { type: 'hit-foe', mobId: 'mate', amount: 20 }] }, T0 + 20_003);
  const [a, b] = after.rooms['grease-trap'].mobs.map((m) => 60 - m.hp);
  assert.ok(a > b && b > 0 && a <= stuntRange('risky', { charge: true, great: true }).max, `${a}, ${b}`);
});

test('the GM keeps running jokes, a newer version replaces the old one, and the list stays short', () => {
  let w = fresh();
  const keep = (text, about, i) => { w = rule(say(w, 'I talk to the kiosk', T0 + 20_000 * i), { effects: [{ type: 'remember', about, text }] }, T0 + 20_000 * i + 1); };
  keep('The kiosk demands Form 88-B.', 'kiosk feud', 1);
  keep('The kiosk now wears one googly eye.', 'Kiosk Feud', 2);
  assert.deepEqual(told(say(w, 'hello', T0 + 60_000), T0 + 60_000).crawler.remembered, ['kiosk feud: The kiosk now wears one googly eye.']);
  for (let i = 4; i < 40; i += 1) keep(`Thing ${i}`, `thing ${i}`, i);
  assert.equal(w.crawlers.p.memory.length, MEMORY_MAX);
  assert.ok(!PLAYER_ACTIONS.has('world/remember'), 'a player can’t write it');
});

test('natural 20s and 1s are remembered without the GM’s help', () => {
  const w = rule(roll(fresh(), 'I juggle three rats', T0 + 20_000, 20), { title: 'Rat Circus' }, T0 + 20_003);
  assert.match(told(say(w, 'hi', T0 + 60_000), T0 + 60_000).crawler.famousMoments[0], /Natural 20: Rat Circus\. They tried: I juggle three rats/);
});

test('one crawler isn’t blamed for what another did to a room', () => {
  let w = act(fresh(), { type: 'world/register', playerId: 'g', name: 'Goat' }, T0);
  w.crawlers.p.roomId = 'bookstore'; w.crawlers.g.roomId = 'bookstore';
  w = act(w, { type: 'world/prompt', playerId: 'g', text: 'I ram the bookcase' }, T0 + 20_000);
  w.aiQueue.at(-1).check = { tier: 'routine' };
  w = rule(w, { title: 'Dewey Decimated', narration: 'Pulp everywhere.', effects: [{ type: 'room-note', text: 'A bookcase lies in splinters.' }] }, T0 + 20_001);
  const { room } = told(say(w, 'I look around', T0 + 40_000), T0 + 40_000);
  assert.match(room.roomStoryNotes[0], /splinters\. \[done by Goat, NOT this crawler/);
  assert.deepEqual(room.whatHappenedHere.map((x) => x.who), ['Goat']);

  // A save from before anyone signed their marks: worked out if only one crawler could have, and never guessed.
  const old = structuredClone(w); delete old.rooms.bookstore.storyInfo;
  assert.equal(migrateWorld(old, { now: T0 + 50_000 }).rooms.bookstore.storyInfo[0].by, 'Goat');
  const unsure = structuredClone(old); unsure.aiQueue.push({ ...structuredClone(unsure.aiQueue[0]), id: 'ai-999', crawlerId: 'p', crawlerName: 'Jo' });
  const m = migrateWorld(unsure, { now: T0 + 50_000 });
  assert.equal(m.rooms.bookstore.storyInfo, undefined);
  assert.match(told(say(m, 'I look around', T0 + 60_000), T0 + 60_000).room.roomStoryNotes[0], /nobody knows who did it/);
});

test('the GM is given the talk so far, whole, and headlines before that', () => {
  let w = fresh();
  for (let i = 1; i <= 12; i += 1) w = rule(say(w, `Question number ${i}`, T0 + 20_000 * i), { title: `Answer ${i}`, narration: `The reply to ${i}. ${'Long. '.repeat(20)}` }, T0 + 20_000 * i + 1);
  const { talks } = told(say(w, 'and now?', T0 + 400_000), T0 + 400_000);
  assert.equal(talks.latest.length, 6);
  assert.equal(talks.latest.at(-1).playerSaid, 'Question number 12');
  assert.equal(talks.earlier.length, 6);
});

test('the story keeps both sides whole, the roll and the big moments, and survives the world forgetting', () => {
  const long = `The reply goes on. ${'And on. '.repeat(60)}`.slice(0, 590);
  let w = rule(roll(fresh(), 'I juggle three rats', T0 + 20_000, 20), { title: 'Rat Circus', narration: long }, T0 + 20_003);
  w.crawlers.p.feed.push({ id: 'f-9000', at: T0 + 21_000, kind: 'level', text: '⬆️ Level 2!' });
  const s = collectStory(w, 'p');
  assert.deepEqual(s.map((e) => e.said || (e.roll ? 'roll' : 'big')).filter((x) => x !== 'big'), ['I juggle three rats', 'roll']);
  assert.equal(s.find((e) => e.roll).reply, long.trim(), 'not one word cut');
  assert.equal(s.find((e) => e.roll).roll.nat, 20);
  assert.deepEqual(collectStory(w, 'someone-else'), []);

  let kept = s;
  for (let i = 1; i <= 90; i += 1) { w = rule(say(w, `Line ${i}`, T0 + 60_000 + 20_000 * i), {}, T0 + 60_001 + 20_000 * i); kept = mergeStory(kept, collectStory(w, 'p')); }
  assert.ok(collectStory(w, 'p').length < 90, 'the world lets go of old ones');
  assert.equal(kept.filter((e) => e.said).length, 91, 'and the story doesn’t');

  const seen = []; let before = ''; let more = true;
  while (more) { const p = storyPage(kept, { before }); seen.unshift(...p.entries); more = p.more; before = storyKey(p.entries[0]); }
  assert.deepEqual(seen.map(storyKey), kept.map(storyKey), 'paging back reaches everything once, in order');
  assert.ok(kept.filter(isHighlight).length >= 2);
  const text = storyText('Jo', kept);
  assert.match(text, /Jo: I juggle three rats[\s\S]*NATURAL 20[\s\S]*Rat Circus: The reply goes on/);
});

test('a number used again by a restored backup doesn’t overwrite the story', () => {
  assert.equal(mergeStory([{ id: 'ai-5', at: 1, reply: 'a' }], [{ id: 'ai-5', at: 2, reply: 'b' }]).length, 2);
});

test('none of this makes the world much heavier to send, or the GM much dearer', () => {
  let w = fresh();
  for (let i = 1; i <= 60; i += 1) w = rule(say(w, `Question number ${i} about the kiosk`, T0 + 20_000 * i), { title: `Answer ${i}`, narration: 'A reply of ordinary length. '.repeat(12), effects: [{ type: 'remember', about: `t${i}`, text: 'Something to keep in mind for later on.' }] }, T0 + 20_000 * i + 1);
  assert.ok(JSON.stringify(w.crawlers.p.memory).length < 4000);
  assert.ok(JSON.stringify(slimWorld(w)).length < 250_000);
  const req = buildWorldAiRequest(say(w, 'hi', T0 + 9e6), { crawlerId: 'p', kind: 'prompt', text: 'hi' }, catalog, { now: T0 + 9e6 });
  assert.ok(req.systemInstruction.length + req.userPrompt.length < 40_000, `${req.systemInstruction.length + req.userPrompt.length} characters`);
});
