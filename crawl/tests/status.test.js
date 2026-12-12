import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';
import { publicView } from '../src/view.js';
import { roomStatus, myStatus, toneOf } from '../src/status.js';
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
const party = (extra = []) => run(createGame(pack), [
  { type: 'claim', crawlerId: 'rosa', by: 'p1' },
  { type: 'claim', crawlerId: 'theo', by: 'p2' },
  { type: 'absent', crawlerId: 'lou', absent: true },
  { type: 'absent', crawlerId: 'wren', absent: true },
  { type: 'set-scene', sceneId: 'food-court' },
  ...extra,
]);
const views = (s) => {
  const v = publicView(s, idx, pack);
  return { v, room: roomStatus(v), rosa: myStatus(v, v.crawlers.find((c) => c.id === 'rosa')), theo: myStatus(v, v.crawlers.find((c) => c.id === 'theo')) };
};

test('exploring: it is the players’ call', () => {
  const { room, rosa } = views(party());
  assert.match(room.text, /Your call/);
  assert.match(rosa.text, /Your call/);
});

test('autopilot between steps: the game moves on by itself, so nobody is told it is their call', () => {
  const { room, rosa } = views(party([{ type: 'autopilot', on: true }]));
  assert.doesNotMatch(room.text, /Your call/);
  assert.doesNotMatch(rosa.text, /Your call/);
  assert.match(room.text, /next/i);
});

test('a card: each phone knows whether it still needs to tap Ready', () => {
  let s = party([{ type: 'prompt', title: 'A door', text: 'It creaks.', tone: 'npc' }]);
  assert.match(views(s).rosa.text, /tap Ready/);
  s = run(s, [{ type: 'continue', by: 'p1' }]);
  const { room, rosa, theo, v } = views(s);
  assert.match(rosa.text, /waiting on Theo/);
  assert.equal(rosa.hot, false);
  assert.equal(theo.hot, true);
  assert.match(room.text, /waiting on Theo/);
  assert.equal(toneOf(v.prompt).icon, '💬');
});

test('a fight: whose move it is, and who is under attack', () => {
  let s = closeQuarters(party([{ type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }]), idx);
  const mob = Object.keys(s.encounter.monsters)[0];
  s = run(s, [{ type: 'declare', attackerId: mob, attack: 0, targetIds: ['c:rosa'] }, { type: 'phase-next' }]);
  let st = views(s);
  assert.match(st.rosa.text, /being attacked/);
  assert.match(st.room.text, /Rosa Vega: Evade/);
  s = run(s, [{ type: 'take-hit', incomingId: s.encounter.attacks[0].id }]);
  while (s.encounter.phase !== 'act') s = run(s, [{ type: 'phase-next' }]);
  st = views(s);
  assert.match(st.rosa.text, /Your move: 2 actions/);
  assert.match(st.room.text, /Your move: Rosa Vega \(2\) · Theo Park \(2\)/);
});

test('a roll waiting beats everything else', () => {
  const s = party([{ type: 'request-roll', crawlerId: 'theo', expr: '1d20', label: 'Sneak' }]);
  const { room, theo, rosa } = views(s);
  assert.match(room.text, /Waiting on Theo Park to roll/);
  assert.match(theo.text, /Roll!/);
  assert.match(rosa.text, /Your call/);
});

test('icons: attacks and skills get one from their name, never a wrong one from a word inside', async () => {
  const { attackLook, skillIcon } = await import('../src/icons.js');
  assert.deepEqual(attackLook({ name: 'Slice Attack' }), { icon: '🗡️', kind: 'slash' }, 'not "ice"');
  assert.equal(attackLook({ name: 'Unarmed Combat' }).icon, '👊', 'not "bat"');
  assert.equal(attackLook({ name: 'Magic Missile' }).kind, 'magic');
  assert.equal(attackLook({ name: 'Twisty bite', type: 'piercing' }).kind, 'bite');
  assert.equal(attackLook({ name: 'Mystery move', type: 'fire' }).icon, '🔥');
  assert.equal(attackLook({ name: 'Tire iron', effects: 'Bludgeoning damage' }).kind, 'smash');
  assert.equal(attackLook({ name: 'Wiggle' }).icon, '⚔️');
  assert.equal(attackLook({ name: 'Thing', icon: '🦆' }).icon, '🦆');
  assert.equal(skillIcon({ name: 'Detect Lies' }), '🕵️');
  assert.equal(skillIcon({ name: 'First Aid' }), '🩹');
  assert.equal(skillIcon({ name: 'Good First Impression' }), '😊');
  assert.equal(skillIcon({ name: 'Sneaking' }), '🥷');
  assert.equal(skillIcon({ name: 'Underwater basket weaving' }), '🎲');
});
