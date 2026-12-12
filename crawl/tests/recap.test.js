import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';
import { nextMove, facesFor } from '../src/autopilot.js';
import { roundRecap, fightRecap, momentCard, storyLines } from '../src/recap.js';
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
const fight = () => closeQuarters(run(party(), [{ type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }]), idx);

test('the fight keeps a story of what happened, round by round', () => {
  let s = fight();
  const [mob] = Object.keys(s.encounter.monsters);
  s = run(s, [{ type: 'hp', targetId: mob, delta: -2 }, { type: 'hp', targetId: 'c:rosa', delta: -3 }]);
  assert.deepEqual(s.encounter.story.map((e) => [e.kind, e.round, e.amount]), [['damage', 1, 2], ['damage', 1, 3]]);
  const r = roundRecap(s, idx, 1);
  assert.match(r.title, /Round 1/);
  assert.match(r.text, /took 2/);
  assert.match(r.text, /Rosa Vega \d+\/\d+/, 'crawlers by their numbers');
  const m = s.encounter.monsters[mob];
  assert.ok(r.text.includes(`${m.name} ${m.hp}/${m.maxHp}`), 'mobs by their numbers too');
  assert.match(r.text, /round 2/);
});

test('story lines read like a play-by-play', () => {
  assert.deepEqual(storyLines([
    { kind: 'damage', attacker: 'Rosa', name: 'Goblin', amount: 4, targetId: 'm1' },
    { kind: 'miss', attacker: 'Theo', target: 'Goblin' },
    { kind: 'evaded', name: 'Theo', attacker: 'Goblin' },
    { kind: 'down', name: 'Goblin', targetId: 'm1' },
    { kind: 'down', name: 'Rosa', targetId: 'c:rosa' },
  ]), ['💥 Rosa hit Goblin: −4', '💨 Theo missed Goblin', '🛡️ Theo dodged Goblin', '☠️ Goblin is down!', '🩸 Rosa is down and dying!']);
});

test('the end of a round holds on a recap until every phone is ready', () => {
  let s = run(fight(), [{ type: 'autopilot', on: true }]);
  while (s.encounter.phase !== 'cleanup') s = run(s, [{ type: 'phase-next' }]);
  let m = nextMove(s, idx, { now: 2000 });
  assert.equal(m.acts[0].type, 'prompt');
  assert.equal(m.acts[0].index, 'recap:1');
  s = run(s, m.acts, m.at);
  m = nextMove(s, idx, { now: 999999 });
  assert.equal(m.at, null, 'no timeout: the table talks as long as it likes');
  assert.deepEqual(m.waitingOn.sort(), ['rosa', 'theo']);
  s = run(s, [{ type: 'continue', by: 'p1' }, { type: 'continue', by: 'p2' }]);
  m = nextMove(s, idx, { now: 999999 });
  assert.deepEqual(m.acts, [{ type: 'prompt-clear' }, { type: 'phase-next' }]);
  s = run(s, m.acts);
  assert.equal(s.encounter.round, 2);
  assert.equal(s.cards.length, 0, 'a recap is not one of the scene’s cards');
});

test('when the last mob drops, a card says how the fight went', () => {
  let s = run(fight(), [{ type: 'autopilot', on: true }]);
  for (const mid of Object.keys(s.encounter.monsters)) s = run(s, [{ type: 'hp', targetId: mid, set: 0 }]);
  // the adventure's own end-of-fight moments come first (each on a card everyone readies)
  let m = nextMove(s, idx, { now: 999999 });
  for (let i = 0; i < 20 && m.acts?.[0]?.type !== 'encounter-end'; i += 1) {
    s = m.acts ? run(s, m.acts) : run(s, [{ type: 'continue', by: 'p1' }, { type: 'continue', by: 'p2' }]);
    m = nextMove(s, idx, { now: 999999 });
  }
  assert.deepEqual(m.acts.map((a) => a.type), ['encounter-end', 'prompt']);
  assert.match(m.acts[1].title, /^Fight over/);
  s = run(s, m.acts);
  assert.equal(s.lastFight.story.length > 0, true);
  assert.match(fightRecap(s, idx).text, /Catch your breath/);
  const next = nextMove(s, idx, { now: 120000 });
  assert.equal(next.at, null, 'the story waits for everyone');
  s = run(s, [{ type: 'continue', by: 'p1' }, { type: 'continue', by: 'p2' }]);
  assert.deepEqual(nextMove(s, idx, { now: 120000 }).acts, [{ type: 'prompt-clear' }]);
});

test('story moments become cards: an NPC line, a System message, a reward, the boss', () => {
  const s = party();
  const npc = pack.npcs.find((n) => n.lines?.length);
  assert.match(momentCard({ npc: npc.id, line: 0 }, s, idx).text, /“.+”/);
  assert.equal(momentCard({ npc: npc.id, line: 0 }, s, idx).tone, 'npc');
  const ann = pack.announcements[0];
  assert.equal(momentCard({ announce: ann.id }, s, idx).title, ann.title);
  const ach = pack.achievements[0];
  assert.match(momentCard({ achievement: ach.id }, s, idx, ['rosa', 'theo']).text, /Earned by Rosa Vega and Theo Park/);
  assert.equal(momentCard({ achievement: ach.id }, s, idx, []), null, 'nobody earned it: nothing to show');
  const box = pack.lootBoxes[0];
  assert.match(momentCard({ loot: box.id }, s, idx, ['theo']).text, /You ▸ Gear/);
  const boss = pack.monsters.find((x) => x.boss);
  if (boss) assert.equal(momentCard({ bossIntro: boss.id }, s, idx).tone, 'boss');
  assert.equal(momentCard({ tv: 'scene' }, s, idx), null);
});

test('each line of the recap shows the dice behind it: your roll and theirs', () => {
  assert.deepEqual(storyLines([
    { kind: 'damage', attacker: 'Goblin', name: 'Rosa', amount: 4, rolled: 6, targetId: 'c:rosa', attack: { name: 'Shiv' }, dice: { hit: null, evade: { total: 9, natural: null, ok: false }, tookIt: false, damage: 6 } },
    { kind: 'damage', attacker: 'Goblin', name: 'Theo', amount: 5, rolled: 5, targetId: 'c:theo', attack: { name: 'Shiv' }, dice: { hit: null, evade: null, tookIt: true, damage: 5 } },
    { kind: 'damage', attacker: 'Rosa', name: 'Goblin', amount: 7, rolled: 8, targetId: 'm1', attack: { name: 'Bat' }, dice: { hit: { total: 21, natural: 'max' }, evade: null, tookIt: false, damage: 8 } },
    { kind: 'miss', attacker: 'Theo', target: 'Goblin', roll: { total: 6, natural: null } },
    { kind: 'evaded', name: 'Theo', attacker: 'Goblin', roll: { total: 17, natural: null, ok: true } },
  ]), [
    '💥 Goblin hit Rosa: −4 — Rosa’s Evade 🎲 9 ✗ · Shiv 🎲 6, 2 soaked',
    '💥 Goblin hit Theo: −5 — Theo took it · Shiv 🎲 5',
    '💥 Rosa hit Goblin: −7 — to hit 🎲 21 ✓ (natural 20!) · Bat 🎲 8, 1 soaked',
    '💨 Theo missed Goblin — to hit 🎲 6 ✗',
    '🛡️ Theo dodged Goblin — Evade 🎲 17 ✓',
  ]);
});

test('the reducer keeps those dice: a failed Evade then the mob’s damage, a crawler’s hit then theirs', () => {
  let s = fight();
  const mob = Object.values(s.encounter.monsters)[0];
  while (s.encounter.phase !== 'declare') s = run(s, [{ type: 'phase-next' }]);
  s = run(s, [{ type: 'declare', attackerId: mob.id, attack: 0, targetIds: ['c:rosa'] }, { type: 'phase-next' }]);
  const inc = s.encounter.attacks[0];
  s = run(s, [{ type: 'evade', incomingId: inc.id, by: 'p1' }]);
  const ev = s.rolls.find((r) => r.purpose === 'evade');
  s = run(s, [{ type: 'roll-result', rollId: ev.id, values: [2], by: 'p1' }, { type: 'announce-roll', rollId: ev.id, final: true }]);
  s = run(s, [{ type: 'phase-next' }, { type: 'mob-damage', incomingId: inc.id }]);
  const dmg = s.rolls.find((r) => r.purpose === 'damage' && r.status === 'waiting');
  s = run(s, [{ type: 'roll-result', rollId: dmg.id, values: facesFor(dmg.expr, () => 1) }, { type: 'apply-damage', rollId: dmg.id, amount: 2 }]);
  const hit = s.encounter.story.find((e) => e.kind === 'damage');
  assert.equal(hit.dice.evade.ok, false);
  assert.equal(hit.dice.evade.total, s.rolls.find((r) => r.id === ev.id).total, 'the Evade roll the phone made');
  assert.equal(hit.rolled, s.rolls.find((r) => r.id === dmg.id).total, 'the damage roll');
  assert.match(storyLines([hit])[0], /Rosa Vega’s Evade 🎲 \d+ vs \d+ ✗ · .+ 🎲 \d+/);
  // Rosa swings back: her to-hit roll, then her damage roll
  while (s.encounter.phase !== 'act') s = run(s, [{ type: 'phase-next' }]);
  s = run(s, [{ type: 'submit', crawlerId: 'rosa', action: { kind: 'attack', attack: 0, targetId: mob.id }, by: 'p1' }]);
  s = run(s, [{ type: 'resolve-queue', queueId: s.queue.at(-1).id }]);
  const toHit = s.rolls.find((r) => r.purpose === 'to-hit' && r.status === 'waiting');
  // the roll event says the number it needed (the monster's Evade) and whether it got there, so
  // every screen can show both and the table can check the verdict
  const sent = reduce(s, idx, { type: 'roll-result', rollId: toHit.id, values: facesFor(toHit.expr, () => 19), by: 'p1' }, 1000).fx.find((f) => f.kind === 'roll');
  const evade = idx.monsters.get(mob.monsterId).evade;
  assert.equal(sent.need, evade);
  assert.equal(sent.made, sent.total >= evade || sent.natural === 'max');
  s = run(s, [{ type: 'roll-result', rollId: toHit.id, values: facesFor(toHit.expr, () => 19), by: 'p1' }, { type: 'announce-roll', rollId: toHit.id, final: true }]);
  const dmg2 = s.rolls.find((r) => r.purpose === 'damage' && r.status === 'waiting');
  s = run(s, [{ type: 'roll-result', rollId: dmg2.id, values: facesFor(dmg2.expr, () => 1), by: 'p1' }, { type: 'apply-damage', rollId: dmg2.id, amount: 1 }]);
  const mine = s.encounter.story.filter((e) => e.kind === 'damage').at(-1);
  assert.equal(mine.dice.hit.total, s.rolls.find((r) => r.id === toHit.id).total);
  assert.match(storyLines([mine])[0], new RegExp(`^💥 Rosa Vega hit .+ — to hit 🎲 \\d+ vs ${evade} ✓`));
});
