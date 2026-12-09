import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';
import { nextMove } from '../src/autopilot.js';
import { roundRecap, fightRecap, momentCard, storyLines, mobShape } from '../src/recap.js';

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
const fight = () => run(party(), [{ type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }]);

test('the fight keeps a story of what happened, round by round', () => {
  let s = fight();
  const [mob] = Object.keys(s.encounter.monsters);
  s = run(s, [{ type: 'hp', targetId: mob, delta: -2 }, { type: 'hp', targetId: 'c:rosa', delta: -3 }]);
  assert.deepEqual(s.encounter.story.map((e) => [e.kind, e.round, e.amount]), [['damage', 1, 2], ['damage', 1, 3]]);
  const r = roundRecap(s, idx, 1);
  assert.match(r.title, /Round 1/);
  assert.match(r.text, /took 2/);
  assert.match(r.text, /Rosa Vega \d+\/\d+/, 'crawlers by their numbers');
  assert.doesNotMatch(r.text, new RegExp(`${s.encounter.monsters[mob].name} \\d`), 'mobs never show numbers');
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
  assert.equal(mobShape(100), 'untouched');
  assert.equal(mobShape(40), 'badly hurt');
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
  assert.match(momentCard({ loot: box.id }, s, idx, ['theo']).text, /Gear tab/);
  const boss = pack.monsters.find((x) => x.boss);
  if (boss) assert.equal(momentCard({ bossIntro: boss.id }, s, idx).tone, 'boss');
  assert.equal(momentCard({ tv: 'scene' }, s, idx), null);
});
