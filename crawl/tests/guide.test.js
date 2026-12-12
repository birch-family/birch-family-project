import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validatePack, indexPack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';
import { sceneGuide, fightGuide, readAloudPlan } from '../src/guide.js';
import { closeQuarters, beside } from './close-quarters.js';

const pack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));
const idx = indexPack(pack);

function run(state, ...actions) {
  let s = state;
  for (const a of actions) {
    const r = reduce(s, idx, a, 1000);
    assert.equal(r.error, undefined, `${a.type}: ${r.error}`);
    s = r.state;
  }
  return s;
}
const texts = (g) => g.items.map((i) => i.text).join('\n');

test('a scene’s checklist starts at the first step and moves on as steps are ticked', () => {
  let s = createGame(pack);
  let g = sceneGuide(s, idx, 'closing-time');
  assert.equal(g.count, 6);
  assert.equal(g.current.index, 0);
  assert.deepEqual(g.current.do, { tv: 'scene' });
  assert.equal(g.complete, false);
  assert.equal(g.next.id, 'food-court', 'without "next", the following scene in the list');
  assert.ok(g.tips.length && g.goal);

  s = run(s, { type: 'beat', sceneId: 'closing-time', index: 0 }, { type: 'beat', sceneId: 'closing-time', index: 2 });
  g = sceneGuide(s, idx, 'closing-time');
  assert.equal(g.current.index, 1, 'a skipped step is still the one that’s up');
  assert.equal(g.doneCount, 2);
  s = run(s, ...[1, 3, 4, 5].map((index) => ({ type: 'beat', sceneId: 'closing-time', index })));
  g = sceneGuide(s, idx, 'closing-time');
  assert.equal(g.complete, true);
  assert.equal(g.current, null);
  s = run(s, { type: 'beat', sceneId: 'closing-time', index: 4, done: false });
  assert.equal(sceneGuide(s, idx, 'closing-time').current.index, 4, 'unticking puts it back');
});

test('the last scene says nothing comes next, and bad steps are refused', () => {
  const s = createGame(pack);
  assert.equal(sceneGuide(s, idx, 'boss').next, null);
  assert.equal(sceneGuide(s, idx, 'nowhere'), null);
  for (const bad of [{ sceneId: 'boss', index: 99 }, { sceneId: 'nowhere', index: 0 }, { sceneId: 'boss', index: -1 }]) {
    assert.ok(reduce(s, idx, { type: 'beat', ...bad }, 1000).error);
  }
  assert.ok(reduce(s, idx, { type: 'beat', sceneId: 'boss', index: 0, by: 'phone-1' }, 1000).error, 'phones can’t tick the GM’s checklist');
});

test('old saves without a checklist still work', () => {
  const s = createGame(pack);
  delete s.beats;
  assert.equal(sceneGuide(s, idx, 'closing-time').current.index, 0);
  const s2 = run(s, { type: 'beat', sceneId: 'closing-time', index: 0 });
  assert.deepEqual(s2.beats['closing-time'], [0]);
});

test('checklist buttons must point at real things', () => {
  const p = structuredClone(pack);
  p.scenes[0].beats.push({ text: 'x', do: { announce: 'nope' } }, { text: 'y', do: { fight: 'goblins' } }, { text: '', do: { narrate: [9] } });
  p.scenes[1].encounters[0].guide.push({ when: { bigHitOn: 'nobody' }, text: 'z', do: { achievement: 'nope' } });
  const v = validatePack(p);
  for (const bit of ['unknown announcement "nope"', 'no fight "goblins" in this scene', 'has no text', 'paragraph', 'unknown monster "nobody"', 'unknown achievement "nope"']) {
    assert.ok(v.errors.some((e) => e.includes(bit)), `${bit}\n${v.errors.join('\n')}`);
  }
});

test('outside a fight there is no fight guide', () => {
  assert.equal(fightGuide(createGame(pack), idx), null);
});

test('declare step: names the mobs still to declare, then says go on', () => {
  let s = closeQuarters(run(createGame(pack), { type: 'set-scene', sceneId: 'food-court' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }), idx);
  let g = fightGuide(s, idx);
  assert.equal(g.phase, 'declare');
  assert.equal(g.ready, false);
  assert.match(texts(g), /Pretzel Goblin 1, Pretzel Goblin 2 and Pretzel Goblin 3/);
  assert.match(texts(g), /one Move and one attack/);
  const ids = Object.keys(s.encounter.monsters);
  for (const id of ids) s = beside(s, idx, id, 'rosa'); // all three crowd Rosa
  s = run(s, ...ids.map((id) => ({ type: 'declare', attackerId: id, attack: 0, targetIds: ['c:rosa'] })));
  g = fightGuide(s, idx);
  assert.equal(g.ready, true);
  assert.match(texts(g), /Every mob has its attack/);
});

test('react and resolve steps wait for Evades and damage', () => {
  let s = closeQuarters(run(createGame(pack), { type: 'set-scene', sceneId: 'food-court' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }), idx);
  const [m1, m2] = Object.keys(s.encounter.monsters);
  s = beside(beside(s, idx, m1, 'rosa'), idx, m2, 'theo');
  s = run(s, { type: 'declare', attackerId: m1, attack: 0, targetIds: ['c:rosa'] }, { type: 'declare', attackerId: m2, attack: 0, targetIds: ['c:theo'] }, { type: 'phase-next' });
  let g = fightGuide(s, idx);
  assert.equal(g.phase, 'react');
  assert.equal(g.ready, false);
  assert.match(texts(g), /Waiting on Rosa Vega and Theo Park/);
  assert.match(texts(g), /No phone/);
  const [a1, a2] = s.encounter.attacks;
  s = run(s, { type: 'take-hit', incomingId: a1.id }, { type: 'take-hit', incomingId: a2.id });
  g = fightGuide(s, idx);
  assert.equal(g.ready, true);
  s = run(s, { type: 'phase-next' });
  g = fightGuide(s, idx);
  assert.equal(g.phase, 'resolve');
  assert.match(texts(g), /Roll damage for 2 hits/);
  assert.equal(g.ready, false);
});

test('act step lists who still has actions; clean up offers Regeneration and warns about dying', () => {
  const p = structuredClone(pack);
  p.crawlers[0].skills = [...(p.crawlers[0].skills || []), { name: 'Regeneration', rank: 3, type: 'Passive' }];
  const i2 = indexPack(p);
  let s = createGame(p);
  const go = (...as) => { for (const a of as) { const r = reduce(s, i2, a, 1000); assert.equal(r.error, undefined, r.error); s = r.state; } };
  go({ type: 'set-scene', sceneId: 'food-court' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' });
  go({ type: 'phase-set', phase: 'act' });
  let g = fightGuide(s, i2);
  assert.match(texts(g), /Actions left: Rosa Vega ●●/);
  const rosa = p.crawlers[0];
  go({ type: 'hp', targetId: 'c:rosa', delta: -rosa.health.max / 2 });
  go({ type: 'hp', targetId: 'c:theo', delta: -1000 });
  go({ type: 'phase-set', phase: 'cleanup' });
  g = fightGuide(s, i2);
  const regen = g.items.find((x) => /Regeneration/.test(x.text));
  assert.ok(regen, texts(g));
  assert.deepEqual(regen.do, { heal: 'c:rosa', amount: rosa.health.max / (rosa.health.boxes ?? 10) });
  assert.match(texts(g), /Theo Park is dying/);
  go({ type: 'fight-tick', key: regen.key });
  assert.ok(!fightGuide(s, i2).items.some((x) => /Regeneration/.test(x.text)), 'a ticked prompt stops showing');
});

test('a Boss is reminded it acts once per crawler', () => {
  const s = run(createGame(pack), { type: 'set-scene', sceneId: 'boss' }, { type: 'encounter-start', sceneId: 'boss', encounterId: 'king' });
  assert.match(texts(fightGuide(s, idx)), /is a Boss: one action per crawler, so 4 this round/);
});

test('the adventure’s prompts fire on the first kill (naming the killer) and from a round on', () => {
  let s = closeQuarters(run(createGame(pack), { type: 'set-scene', sceneId: 'food-court' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }), idx);
  assert.ok(!/First goblin down/.test(texts(fightGuide(s, idx))));
  const [m1] = Object.keys(s.encounter.monsters);
  // Rosa hits and kills goblin 1: to-hit roll → damage roll → apply
  s = run(s, { type: 'phase-set', phase: 'act' }, { type: 'submit', crawlerId: 'rosa', action: { kind: 'attack', attack: 0, targetId: m1 } });
  const q = s.queue[0];
  s = run(s, { type: 'resolve-queue', queueId: q.id });
  const hit = s.rolls.find((r) => r.purpose === 'to-hit');
  s = run(s, { type: 'roll-result', rollId: hit.id, values: [15], physical: true }, { type: 'announce-roll', rollId: hit.id, degree: 'success' });
  const dmg = s.rolls.find((r) => r.purpose === 'damage');
  s = run(s, { type: 'roll-result', rollId: dmg.id, values: dmg.expr.match(/\d+d\d+/g).flatMap((d) => Array(Number(d.split('d')[0])).fill(1)), physical: true }, { type: 'apply-damage', rollId: dmg.id, amount: 999 });
  assert.equal(s.encounter.downs.length, 1);
  assert.equal(s.encounter.downs[0].by, 'c:rosa');
  const first = fightGuide(s, idx).items.find((x) => /First goblin down/.test(x.text));
  assert.ok(first);
  assert.match(first.text, /on Rosa Vega/);
  assert.deepEqual(first.do, { achievement: 'first-blood', on: 'killer', targetId: 'c:rosa' });
  s = run(s, { type: 'fight-tick', key: first.key });
  assert.ok(!/First goblin down/.test(texts(fightGuide(s, idx))));
  assert.ok(!/Round 3/.test(texts(fightGuide(s, idx))));
  for (let i = 0; i < 10; i += 1) s = run(s, { type: 'phase-next' });
  assert.equal(s.encounter.round, 3);
  assert.match(texts(fightGuide(s, idx)), /Round 3: if the goblins are losing/);
});

test('big hits on a monster are remembered for "bigHitOn" prompts', () => {
  const p = structuredClone(pack);
  p.scenes.find((x) => x.id === 'boss').encounters[0].guide = [{ when: { bigHitOn: 'escalator-king' }, text: '{by} cracked his handrail!' }];
  const i2 = indexPack(p);
  let s = createGame(p);
  const go = (...as) => { for (const a of as) { const r = reduce(s, i2, a, 1000); assert.equal(r.error, undefined, r.error); s = r.state; } };
  go({ type: 'set-scene', sceneId: 'boss' }, { type: 'encounter-start', sceneId: 'boss', encounterId: 'king' }, { type: 'phase-set', phase: 'act' });
  const king = Object.keys(s.encounter.monsters)[0];
  go({ type: 'submit', crawlerId: 'theo', action: { kind: 'attack', attack: 0, targetId: king } });
  go({ type: 'resolve-queue', queueId: s.queue[0].id });
  const hit = s.rolls.find((r) => r.purpose === 'to-hit');
  go({ type: 'roll-result', rollId: hit.id, values: [19], physical: true }, { type: 'announce-roll', rollId: hit.id, degree: 'amazing' });
  assert.equal(s.encounter.bigHits[0].by, 'c:theo');
  assert.match(texts(fightGuide(s, i2)), /Theo Park cracked his handrail!/);
});

test('crawlers with no phone are in the fight: the GM is told, and autopilot plays them', () => {
  let s = run(createGame(pack), { type: 'claim', crawlerId: 'rosa', by: 'phone-1' }, { type: 'set-scene', sceneId: 'food-court' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'pigeons' });
  assert.equal(Object.keys(s.encounter.monsters).length, 5, 'one pigeon per crawler in the party (4) plus one');
  const warn = fightGuide(s, idx).items.find((i) => i.key === 'no-phone');
  assert.ok(warn);
  assert.match(warn.text, /Theo Park, Big Lou and Wren Okafor have no phone: they’re in this fight too, and it was sized for all 4/);
  assert.ok(!warn.do, 'no button to sit them out');
  s = run(s, { type: 'autopilot', on: true });
  assert.ok(!fightGuide(s, idx).items.some((i) => i.key === 'no-phone'), 'under autopilot they’re companions: nothing to tell the GM');
  s = run(s, { type: 'autopilot', on: false }, ...['theo', 'lou', 'wren'].map((crawlerId) => ({ type: 'absent', crawlerId, absent: true })));
  assert.ok(!fightGuide(s, idx).items.some((i) => i.key === 'no-phone'), 'gone once they sit out');
});

test('a prompt that needs the killer says "whoever did it" when the damage was typed in by hand', () => {
  let s = closeQuarters(run(createGame(pack), { type: 'set-scene', sceneId: 'food-court' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }), idx);
  const [m1] = Object.keys(s.encounter.monsters);
  s = run(s, { type: 'hp', targetId: m1, delta: -999 });
  const first = fightGuide(s, idx).items.find((x) => /First goblin down/.test(x.text));
  assert.match(first.text, /on whoever did it/);
  assert.equal(first.do.targetId, null);
});

test('an effect’s fightWarning names the crawlers who have it while the mobs declare', () => {
  const p = structuredClone(pack);
  p.effects.push({ id: 'marked', name: 'Marked', kind: 'debuff', rounds: 1, fightWarning: 'Every mob goes after {who} this round.' });
  const ix = indexPack(p);
  assert.deepEqual(validatePack(p).errors, []);
  const go = (s, ...as) => as.reduce((st, a) => { const r = reduce(st, ix, a, 1000); assert.equal(r.error, undefined, `${a.type}: ${r.error}`); return r.state; }, s);
  let s = go(createGame(p), { type: 'set-scene', sceneId: 'food-court' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' });
  assert.ok(!/Every mob goes after/.test(texts(fightGuide(s, ix))), 'nobody is marked yet');
  s = go(s, { type: 'effect-add', targetId: 'c:rosa', effectId: 'marked' });
  assert.equal(fightGuide(s, ix).phase, 'declare');
  assert.match(texts(fightGuide(s, ix)), /Every mob goes after Rosa Vega this round\./);
});

// A scene like the real prologue: paragraph 0 opens it, a later step reads paragraph 1.
function splitPack() {
  const p = structuredClone(pack);
  const sc = p.scenes.find((x) => x.id === 'closing-time');
  sc.readAloud = ['The opening.', 'A stranger walks up.', 'An aside nobody reads in a step.'];
  sc.beats = [{ text: 'Open', do: { narrate: [0] } }, { text: 'Talk' }, { text: 'The stranger', do: { narrate: [1] } }];
  return { p, i: indexPack(p) };
}

test('readAloudPlan: Narrate reads what is due now, never a later step’s paragraph', () => {
  const { p, i } = splitPack();
  let s = createGame(p);
  const go = (st, a) => { const r = reduce(st, i, a, 1000); assert.equal(r.error, undefined, r.error); return r.state; };
  let plan = readAloudPlan(s, i, 'closing-time');
  assert.deepEqual(plan.now, [0], 'step 1 is up and it reads paragraph 0');
  assert.deepEqual(plan.owner, [0, 2, null]);
  s = go(s, { type: 'read-aloud', sceneId: 'closing-time', paras: [0] });
  s = go(s, { type: 'beat', sceneId: 'closing-time', index: 0 });
  plan = readAloudPlan(s, i, 'closing-time');
  assert.deepEqual(plan.now, [2], 'between steps: only the paragraph no step reads');
  assert.deepEqual(plan.read, [0]);
  s = go(s, { type: 'beat', sceneId: 'closing-time', index: 1 });
  plan = readAloudPlan(s, i, 'closing-time');
  assert.deepEqual(plan.now, [1], 'the stranger’s step is up: their paragraph');
  assert.equal(plan.stepRead(p.scenes.find((x) => x.id === 'closing-time').beats[2]), false);
  s = go(s, { type: 'read-aloud', sceneId: 'closing-time', paras: [1, 2] });
  plan = readAloudPlan(s, i, 'closing-time');
  assert.equal(plan.stepRead(p.scenes.find((x) => x.id === 'closing-time').beats[2]), true, 'read already: the step can just be ticked');
  assert.equal(plan.again, true, 'all read: the button offers to read it all again');
  assert.deepEqual(plan.now, [0, 1, 2]);
});

test('read-aloud: only real paragraphs are noted, each once', () => {
  const { p, i } = splitPack();
  let s = createGame(p);
  assert.equal(reduce(s, i, { type: 'read-aloud', sceneId: 'closing-time', paras: [7] }, 1).error, 'no such paragraph');
  s = reduce(s, i, { type: 'read-aloud', sceneId: 'closing-time', paras: [1, 0] }, 1).state;
  s = reduce(s, i, { type: 'read-aloud', sceneId: 'closing-time', paras: [1] }, 1).state;
  assert.deepEqual(s.readAloud['closing-time'], [0, 1]);
});
