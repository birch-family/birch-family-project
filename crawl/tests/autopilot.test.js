import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack, validatePack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';
import { nextMove, whoEarned, rollRequest, playerDeadlines, handoffNote, chooseTargets, scoreOf, resolveBeat, autopilotNext, AUTOPILOT_WAIT } from '../src/autopilot.js';
import { companionAction } from '../src/companions.js';
import { closeQuarters } from './close-quarters.js';

// most tests here play with a 30 s limit on players' moves, so the game moves on without them
const TIMED = 30000;

const pack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));
const idx = indexPack(pack);

// A seeded die so every run plays out the same way.
function seeded(seed = 7) {
  let x = seed;
  return (sides) => { x = (x * 1103515245 + 12345) % 2147483648; return 1 + (x % sides); };
}

function run(state, actions, now = 1000) {
  let s = state;
  for (const a of actions) {
    const r = reduce(s, idx, a, now);
    assert.equal(r.error, undefined, `${a.type}: ${r.error}`);
    s = r.state;
  }
  return s;
}

/** A game with Rosa and Theo on phones (p1, p2), the others sitting out, autopilot on. */
function party(now = 1000) {
  return run(createGame(pack), [
    { type: 'claim', crawlerId: 'rosa', by: 'p1' },
    { type: 'claim', crawlerId: 'theo', by: 'p2' },
    { type: 'absent', crawlerId: 'lou', absent: true },
    { type: 'absent', crawlerId: 'wren', absent: true },
    { type: 'autopilot', on: true, wait: TIMED },
  ], now);
}
const dev = { rosa: 'p1', theo: 'p2' };

/** Do whatever nextMove says (at its time), with no players answering. */
function step(s, now, opts = {}) {
  const m = nextMove(s, idx, { now, voice: false, rng: seeded(), ...opts });
  if (!m?.acts) return { s, m, now };
  const at = Math.max(now, m.at);
  return { s: run(s, m.acts, at), m, now: at };
}

test('autopilot is off by default and does nothing', () => {
  const s = createGame(pack);
  assert.equal(s.autopilot.on, false);
  assert.equal(nextMove(s, idx), null);
});

test('switching autopilot off leaves a handoff note for the GM until they acknowledge it', () => {
  let s = party();
  s = run(s, [{ type: 'autopilot', on: false, reason: 'the GM is back', handoff: handoffNote(s, idx) }], 5000);
  assert.equal(s.autopilot.on, false);
  assert.equal(s.autopilot.handoff.reason, 'the GM is back');
  assert.ok(s.autopilot.handoff.lines.some((l) => /Scene: Closing Time/.test(l)));
  assert.ok(s.autopilot.handoff.lines.some((l) => /Next step: Everyone’s in: start the game/.test(l)));
  s = run(s, [{ type: 'autopilot-ack' }]);
  assert.equal(s.autopilot.handoff, null);
  assert.equal(reduce(s, idx, { type: 'autopilot', on: false }).error, 'autopilot is already off');
});

test('a checklist step with a button: autopilot does it and ticks it, after a pause', () => {
  const s = party(1000);
  const m = nextMove(s, idx, { now: 1000, voice: false });
  assert.deepEqual(m.acts, [{ type: 'tv', mode: 'scene' }, { type: 'beat', sceneId: 'closing-time', index: 0 }]);
  assert.ok(m.at > 1000, 'it waits a moment so the table can follow');
});

test('read-aloud: the narrator reads it when there is a voice, else it goes on a card', () => {
  let s = run(party(), [{ type: 'beat', sceneId: 'closing-time', index: 0 }]);
  const spoken = nextMove(s, idx, { now: 2000, voice: true });
  assert.deepEqual(spoken.narrate, { sceneId: 'closing-time', paras: [0, 1] });
  assert.equal(spoken.acts[0].type, 'prompt', 'the read-aloud stays on a card while it plays');
  assert.deepEqual(spoken.acts[1], { type: 'read-aloud', sceneId: 'closing-time', paras: [0, 1] }, 'and the paragraphs are noted as read');
  assert.equal(spoken.acts[0].tone, 'narrator');
  assert.match(nextMove(s, idx, { now: 2000, narrating: true }).why, /narrator is reading/);
  const silent = nextMove(s, idx, { now: 2000, voice: false });
  assert.equal(silent.acts[0].type, 'prompt');
  assert.match(silent.acts[0].text, /\S/);
  s = run(s, silent.acts);
  assert.match(nextMove(s, idx, { now: 9000, voice: false }).why, /ready/);
});

test('a card for the players waits for Continue from a phone, then moves on', () => {
  let s = run(party(), [{ type: 'beat', sceneId: 'closing-time', index: 0 }, { type: 'beat', sceneId: 'closing-time', index: 1 }]);
  let m = nextMove(s, idx, { now: 5000 });
  assert.equal(m.acts[0].type, 'prompt');
  assert.equal(m.acts[0].title, 'Who are you?');
  s = run(s, m.acts);
  m = nextMove(s, idx, { now: 120000 });
  assert.equal(m.at, null, 'no timeout on a story card while nobody is ready');
  assert.deepEqual(m.waitingOn.sort(), ['rosa', 'theo']);
  s = run(s, [{ type: 'continue', promptId: s.prompt.id, by: 'p2' }]);
  assert.equal(s.prompt.continued, false, 'one phone ready is not the whole table');
  assert.deepEqual(nextMove(s, idx, { now: 120000 }).waitingOn, ['rosa']);
  s = run(s, [{ type: 'continue', promptId: s.prompt.id, by: 'p1' }]);
  assert.equal(s.prompt.continuedBy, 'rosa');
  m = nextMove(s, idx, { now: 120000 });
  assert.deepEqual(m.acts, [{ type: 'prompt-clear' }, { type: 'beat', sceneId: 'closing-time', index: 2 }]);
});

test('a card with a roll asks each crawler at the table, then waits for Continue', () => {
  let s = run(party(), [0, 1, 2, 3].map((index) => ({ type: 'beat', sceneId: 'closing-time', index })));
  const m = nextMove(s, idx, { now: 5000 });
  assert.equal(m.acts[0].type, 'prompt', 'the card and its rolls go out together');
  const asks = m.acts.filter((a) => a.type === 'request-roll');
  assert.deepEqual(asks.map((a) => a.crawlerId).sort(), ['rosa', 'theo'], 'the ones sitting out don’t roll');
  const theo = asks.find((a) => a.crawlerId === 'theo');
  assert.equal(theo.expr, '1d20+4', 'Theo has Perception: rank 2 + INT 2');
  assert.equal(theo.adv, null);
  const rosa = asks.find((a) => a.crawlerId === 'rosa');
  assert.equal(rosa.adv, 'dis', 'no Perception: INT at Disadvantage');
  assert.equal(rosa.difficulty, 12, 'unopposed skill: 10 + 2 × Floor 1');
  s = run(s, m.acts, 6000);
  assert.ok(s.rolls.every((r) => r.promptId === s.prompt.id));
  assert.equal(reduce(s, idx, { type: 'continue', by: 'p1' }).error, 'wait for the rolls to finish');
  // nobody rolls: after the wait autopilot rolls for them
  const later = nextMove(s, idx, { now: 7000 });
  assert.match(later.why, /Waiting for (Rosa|Theo)/);
  assert.equal(later.at, 6000 + TIMED);
});

test('crawlers with no phone get their rolls made at once', () => {
  let s = run(createGame(pack), [{ type: 'autopilot', on: true }, { type: 'request-roll', crawlerId: 'lou', label: 'Sneak', expr: '1d20+3', difficulty: 12 }], 1000);
  const m = nextMove(s, idx, { now: 1000, rng: seeded() });
  assert.equal(m.acts[0].type, 'roll-result');
  assert.match(m.why, /companion/);
  s = run(s, m.acts);
  const next = nextMove(s, idx, { now: 5000 });
  assert.equal(next.acts[0].type, 'announce-roll');
});

test('rewards: who killed what, who was hit by what, else ask', () => {
  let s = party();
  assert.equal(whoEarned({ killed: 'any' }, s, idx), null, 'no fight yet: ask');
  s.lastFight = { downs: [{ monsterId: 'pretzel-goblin', by: 'c:rosa' }, { monsterId: 'pretzel-goblin', by: 'c:theo' }, { monsterId: 'pretzel-goblin', by: 'c:rosa' }], hurt: [{ crawlerId: 'theo', attackName: 'Ram', amount: 12, downed: true }, { crawlerId: 'rosa', attackName: 'Ram', amount: 4, downed: false }] };
  assert.deepEqual(whoEarned({ killed: 'any' }, s, idx), ['rosa', 'theo']);
  assert.deepEqual(whoEarned({ killed: 'any', first: true }, s, idx), ['rosa']);
  assert.deepEqual(whoEarned({ killed: 'escalator-king' }, s, idx), []);
  assert.deepEqual(whoEarned({ notKilled: 'any' }, s, idx), []);
  assert.deepEqual(whoEarned({ hitBy: 'ram', min: 10 }, s, idx), ['theo']);
  assert.deepEqual(whoEarned({ downedBy: 'Ram' }, s, idx), ['theo']);
  assert.deepEqual(whoEarned('everyone', s, idx), ['rosa', 'theo']);
  s.lastFight.downs.push({ monsterId: 'pretzel-goblin', by: null });
  assert.equal(whoEarned({ killed: 'any' }, s, idx), null, 'damage typed in by hand: can’t tell, so ask');
});

test('a "who earned it" step asks the phones, and the first answer settles it', () => {
  let s = run(party(), [{ type: 'set-scene', sceneId: 'food-court' }, ...[0, 1, 2].map((index) => ({ type: 'beat', sceneId: 'food-court', index }))]);
  let m = nextMove(s, idx, { now: 5000 });
  assert.equal(m.acts[0].type, 'prompt');
  assert.match(m.acts[0].question, /off the food court floor/);
  s = run(s, m.acts);
  assert.equal(reduce(s, idx, { type: 'continue', by: 'p1' }).error, 'answer the question first');
  s = run(s, [{ type: 'answer', promptId: s.prompt.id, crawlerIds: ['theo', 'lou'], by: 'p1' }]);
  assert.deepEqual(s.prompt.answer, ['theo'], 'only crawlers at the table');
  assert.match(reduce(s, idx, { type: 'answer', crawlerIds: ['rosa'], by: 'p2' }).error, /already answered/);
  m = nextMove(s, idx, { now: 9000 });
  assert.deepEqual(m.acts[0], { type: 'award-achievement', achievementId: 'snack-attack', crawlerIds: ['theo'], carded: true }, 'the card says who got it, so the TV skips the pop-up');
  assert.equal(m.acts[1].type, 'prompt-set', 'the card now says who earned it');
  assert.match(m.acts[1].reveal, /Earned by Theo/);
  s = run(s, m.acts);
  assert.match(reduce(s, idx, { type: 'answer', crawlerIds: ['rosa'], by: 'p2', change: true }).error, /already answered/, 'too late to change once it is given');
  assert.equal(nextMove(s, idx, { now: 60000 }).at, null, 'everyone takes it in first');
  s = run(s, [readyTap(s, s.prompt)]);
  s = run(s, [readyTap(s, s.prompt)]);
  m = nextMove(s, idx, { now: 60000 });
  assert.deepEqual(m.acts, [{ type: 'prompt-clear' }, { type: 'beat', sceneId: 'food-court', index: 3 }]);
});

test('roll requests: skill, untrained stat at Disadvantage, plain stat check', () => {
  const s = createGame(pack);
  assert.deepEqual(rollRequest(s, idx, 'lou', { skill: 'Sneaking', stat: 'dex', difficulty: 14 }, 'p1'), { type: 'request-roll', crawlerId: 'lou', label: 'Sneaking check', expr: '1d20+4', difficulty: 14, adv: null, statCheck: false, promptId: 'p1' });
  assert.equal(rollRequest(s, idx, 'rosa', { skill: 'Sneaking', stat: 'dex' }, null).adv, 'dis');
  assert.equal(rollRequest(s, idx, 'rosa', { skill: 'Sneaking', stat: 'dex', untrained: 'ok' }, null).adv, null);
  const plain = rollRequest(s, idx, 'rosa', { stat: 'str' }, null);
  assert.equal(plain.statCheck, true);
  assert.equal(plain.difficulty, 11, 'stat check: 10 + Floor 1');
});

test('in a fight autopilot declares for every mob, waits for Evades, then takes the hit for them', () => {
  let s = closeQuarters(run(party(1000), [{ type: 'set-scene', sceneId: 'food-court' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }], 1000), idx);
  let now = 1000;
  for (let i = 0; i < 3; i += 1) {
    const m = nextMove(s, idx, { now, rng: seeded(i + 1) });
    assert.equal(m.acts[0].type, 'declare');
    assert.ok(['c:rosa', 'c:theo'].includes(m.acts[0].targetIds[0]), 'only crawlers on phones are targets');
    now = m.at; s = run(s, m.acts, now);
  }
  let m = nextMove(s, idx, { now });
  assert.deepEqual(m.acts, [{ type: 'phase-next' }]);
  now = m.at; s = run(s, m.acts, now);
  assert.equal(s.encounter.phase, 'react');
  m = nextMove(s, idx, { now });
  assert.equal(m.at, now + TIMED, 'players get the wait to Evade');
  assert.ok(m.acts.every((a) => a.type === 'take-hit'));
  const deadlines = playerDeadlines(s);
  assert.ok(deadlines.length >= 1 && deadlines.every((d) => d.what === 'react' && d.until === now + TIMED));
  s = run(s, m.acts, m.at);
  m = nextMove(s, idx, { now: m.at });
  assert.deepEqual(m.acts, [{ type: 'phase-next' }]);
  s = run(s, m.acts, m.at);
  m = nextMove(s, idx, { now: m.at, rng: seeded() });
  assert.equal(m.acts[0].type, 'mob-damage');
  s = run(s, m.acts, m.at);
  m = nextMove(s, idx, { now: m.at, rng: seeded() });
  assert.equal(m.acts[0].type, 'roll-result', 'autopilot rolls the mob’s damage');
  s = run(s, m.acts, m.at);
  m = nextMove(s, idx, { now: m.at });
  assert.equal(m.acts[0].type, 'apply-damage');
});

test('a mob goes after whoever carries a fightWarning effect', () => {
  const p = structuredClone(pack);
  p.effects.push({ id: 'marked', name: 'Marked', kind: 'debuff', fightWarning: 'Every mob goes after {who}.' });
  const ix = indexPack(p);
  let s = createGame(p);
  for (const a of [{ type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'claim', crawlerId: 'theo', by: 'p2' }, { type: 'set-scene', sceneId: 'food-court' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }, { type: 'effect-add', targetId: 'c:theo', effectId: 'marked' }]) s = reduce(s, ix, a, 1000).state;
  for (let seed = 1; seed < 8; seed += 1) {
    const m = Object.values(s.encounter.monsters)[0];
    assert.equal(chooseTargets(s, ix, m, [], seeded(seed))[0], 'c:theo');
  }
});

test('everyone down: autopilot stops and hands the game back', () => {
  let s = run(party(), [{ type: 'set-scene', sceneId: 'food-court' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }, { type: 'hp', targetId: 'c:rosa', set: 0 }, { type: 'hp', targetId: 'c:theo', set: 0 }]);
  assert.match(nextMove(s, idx, { now: 5000 }).stop, /Every crawler is down/);
});

test('a queued item with a "use" is applied; any other action is noted for the table', () => {
  let s = run(party(), [{ type: 'hp', targetId: 'c:rosa', delta: -10 }, { type: 'give-item', crawlerId: 'rosa', itemId: 'smoothie' }, { type: 'submit', crawlerId: 'rosa', action: { kind: 'item', itemId: 'smoothie' }, by: 'p1' }]);
  const before = s.crawlers.rosa.hp;
  const qty = () => s.crawlers.rosa.inventory.find((x) => x.itemId === 'smoothie')?.qty ?? 0;
  const had = qty();
  let m = nextMove(s, idx, { now: 5000 });
  assert.equal(m.acts[0].type, 'use-item');
  s = run(s, m.acts);
  assert.ok(s.crawlers.rosa.hp > before);
  assert.equal(qty(), had - 1, 'a consumable is used up');
  s = run(s, [{ type: 'submit', crawlerId: 'theo', action: { kind: 'other', text: 'I check the vending machine' }, by: 'p2' }]);
  m = nextMove(s, idx, { now: 9000 });
  assert.equal(m.acts[0].type, 'finish-queue');
  assert.match(m.why, /table plays it out/);
});

// ------------------------------------------------------------------ the whole adventure
/** Phones that answer straight away: roll fair-ish dice, attack the first mob, tap Continue. */
function phones(s) {
  const enc = s.encounter;
  const mine = (cid) => s.crawlers[cid];
  for (const r of s.rolls) {
    if (r.status === 'waiting' && dev[r.crawlerId]) {
      return { type: 'roll-result', rollId: r.id, values: rollValues(r.expr), by: dev[r.crawlerId] };
    }
  }
  const p = s.prompt;
  if (p?.question && !p.answer) return { type: 'answer', promptId: p.id, crawlerIds: ['rosa'], by: 'p1' };
  if (p && !p.continued && (!p.awaitRolls || p.rolled) && (!p.awaitAfter || p.after) && !s.rolls.some((r) => r.promptId === p.id && (r.status === 'waiting' || !r.decided))) return readyTap(s, p);
  if (enc && (enc.phase === 'act' || enc.phase === 'surprise')) {
    // players play by the map's distances too: attack what's in reach, else move up (or pass)
    for (const cid of Object.keys(dev)) {
      if (mine(cid).hp > 0 && mine(cid).actions > 0 && !s.queue.some((q) => q.crawlerId === cid)) {
        const { action } = companionAction(s, idx, cid, () => 1);
        return action.type === 'actions' ? { type: 'pass', crawlerId: cid, by: dev[cid] } : { ...action, by: dev[cid] };
      }
    }
  }
  return null;
}
/** The next phone to tap Ready on the card (every phone taps, as players do). */
function readyTap(s, p) {
  const cid = Object.keys(dev).find((c) => s.crawlers[c]?.claimedBy === dev[c] && !s.crawlers[c].absent && !p.ready?.[c]);
  return { type: 'continue', promptId: p.id, by: dev[cid ?? 'theo'] };
}
// three quarters of the way up every die: steady, not lucky
function rollValues(expr) {
  const out = [];
  for (const m of expr.matchAll(/(\d*)d(\d+)/g)) {
    const n = Number(m[1] || 1);
    const sides = Number(m[2]);
    for (let i = 0; i < n; i += 1) out.push(Math.max(1, Math.ceil(sides * 0.75)));
  }
  return out;
}

test('autopilot runs the whole demo adventure with two phones, start to finish', () => {
  assert.ok(validatePack(pack).ok);
  let s = party(1000);
  let now = 1000;
  const seen = new Set();
  let moves = 0;
  for (; moves < 3000; moves += 1) {
    const intent = phones(s);
    if (intent) { now += 500; s = run(s, [intent], now); continue; }
    const m = nextMove(s, idx, { now, voice: false, rng: seeded(3) });
    assert.ok(!m.stop, `autopilot stopped: ${m.stop}`);
    if (!m.acts) break;
    now = Math.max(now, m.at);
    s = run(s, m.acts, now);
    seen.add(s.sceneId);
  }
  assert.ok(moves < 3000, 'it finished');
  assert.match(nextMove(s, idx, { now }).why, /end of the adventure/);
  assert.deepEqual([...seen].sort(), ['boss', 'closing-time', 'food-court']);
  assert.equal(s.encounter, null);
  assert.ok(s.crawlers.rosa.achievements.some((a) => a.title === 'Snack Attack'), 'answered on a phone');
  assert.ok(s.crawlers.rosa.achievements.length + s.crawlers.theo.achievements.length >= 3);
  const slayer = ['rosa', 'theo'].filter((cid) => s.crawlers[cid].achievements.some((a) => a.title === 'Floor Boss Slayer'));
  assert.equal(slayer.length, 1, 'whoever killed the boss, worked out from the fight');
  assert.ok(s.crawlers.rosa.pendingLoot.length >= 2, 'snack box and gold box');
  // every scene's checklist is ticked off
  for (const sc of pack.scenes) assert.equal((s.beats[sc.id] || []).length, sc.beats.length, sc.id);
});

test('ask, then roll: the phones pick who, only they roll, and Continue waits for the rolls', () => {
  const p = structuredClone(pack);
  p.scenes[0].beats = [{ text: 'Who climbs?', auto: { title: 'The shelf', text: 'Someone has to climb.', ask: 'Who climbs the shelf?', roll: { skill: 'Climbing', stat: 'str', difficulty: 12, who: 'ask' } } }];
  assert.deepEqual(validatePack(p).errors, []);
  const ix = indexPack(p);
  const go = (s, as, now = 1000) => as.reduce((st, a) => { const r = reduce(st, ix, a, now); assert.equal(r.error, undefined, `${a.type}: ${r.error}`); return r.state; }, s);
  let s = go(createGame(p), [{ type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'claim', crawlerId: 'theo', by: 'p2' }, { type: 'autopilot', on: true }]);
  let m = nextMove(s, ix, { now: 2000 });
  assert.deepEqual(m.acts.map((a) => a.type), ['prompt'], 'no rolls until someone is picked');
  s = go(s, m.acts);
  s = go(s, [{ type: 'answer', promptId: s.prompt.id, crawlerIds: ['rosa'], by: 'p2' }]);
  assert.equal(reduce(s, ix, { type: 'continue', by: 'p1' }).error, 'wait for the rolls to finish');
  m = nextMove(s, ix, { now: 9000 });
  const asks = m.acts.filter((a) => a.type === 'request-roll');
  assert.deepEqual(asks.map((a) => [a.crawlerId, a.expr, a.adv]), [['rosa', '1d20+4', null]]);
});

// ---- packs with more of autopilot's tools: a chase, card damage, story mid-fight
function withScene(mutate) {
  const p = structuredClone(pack);
  mutate(p);
  const v = validatePack(p);
  assert.deepEqual(v.errors, []);
  return { p, ix: indexPack(p) };
}
const apply = (ix, s, as, now = 1000) => (Array.isArray(as) ? as : [as]).reduce((st, a) => { const r = reduce(st, ix, a, now); assert.equal(r.error, undefined, `${a.type}: ${r.error}`); return r.state; }, s);
function partyOf(ix, p) {
  return apply(ix, createGame(p), [
    { type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'claim', crawlerId: 'theo', by: 'p2' },
    { type: 'absent', crawlerId: 'lou', absent: true }, { type: 'absent', crawlerId: 'wren', absent: true },
    { type: 'autopilot', on: true },
  ]);
}
/** Play with phones that roll the given faces and tap Continue, until `until(s)` holds. */
function drive(ix, s, { now = 2000, faces, until, max = 400 }) {
  for (let k = 0; k < max; k += 1) {
    if (until(s)) return { s, now };
    const r = s.rolls.find((x) => x.status === 'waiting' && dev[x.crawlerId]);
    const p = s.prompt;
    let a = null;
    if (r) a = { type: 'roll-result', rollId: r.id, values: faces(r, s), by: dev[r.crawlerId] };
    else if (p?.question && !p.answer) a = { type: 'answer', promptId: p.id, crawlerIds: ['rosa'], by: 'p1' };
    else if (p && !p.continued && (!p.awaitRolls || p.rolled) && (!p.awaitAfter || p.after) && !s.rolls.some((x) => x.promptId === p.id && (x.status === 'waiting' || !x.decided))) a = readyTap(s, p);
    if (a) { now += 100; s = apply(ix, s, a, now); continue; }
    const m = nextMove(s, ix, { now, voice: false, rng: seeded() });
    assert.ok(m?.acts, `stuck: ${m?.why ?? m?.stop}`);
    now = Math.max(now, m.at);
    s = apply(ix, s, m.acts, now);
  }
  throw new Error('never got there');
}

const chase = (p) => {
  const legs = { ground: [0, 1] };
  p.scenes[1].beats = [
    { text: 'Leg 1', auto: { title: 'Leg 1', text: 'Jump the junk!', roll: { skill: 'Jumping', stat: 'str', difficulty: 17, bonus: 'move', untrained: 'ok' }, score: legs, showScore: true } },
    { text: 'Leg 2', auto: { title: 'Leg 2', text: 'Climb!', roll: { skill: 'Climbing', stat: 'str', difficulty: 17, bonus: 'move' }, score: legs, showScore: true, damage: { expr: '1d6+2', on: 'major', type: 'fire', label: 'Firecracker' } } },
    { text: 'Burned', do: { achievement: 'snack-attack', pick: true }, auto: { who: { hurtOnCard: 1 } } },
    { text: 'How it ends', do: { fight: 'goblins' }, auto: { score: legs, cases: [
      { ground: 4, title: 'Caught!', text: 'You grab it at the edge.' },
      { ground: 1, title: 'So close', text: 'It gets away, and the horde arrives.', do: { announce: 'welcome' } },
      { title: 'Gone', text: 'It vanishes. The horde swipes at the stragglers.', do: null, roll: { stat: 'con', difficulty: 12 }, damage: { expr: '2d6', on: 'all', half: 'success' } },
    ] } },
  ];
};

test('a chase: legs tally Ground on the card, a Major Fail is caught in the blast, and the outcome follows the best Ground', () => {
  const { p, ix } = withScene(chase);
  let s = apply(ix, partyOf(ix, p), [{ type: 'set-scene', sceneId: 'food-court' }]);
  // leg 1: both succeed (+1); leg 2: Rosa fails (−1), Theo (untrained: Disadvantage) Major Fails (−2)
  const faces = (r, st) => {
    const leg = st.prompt?.index;
    if (leg === 0) return [r.crawlerId === 'rosa' ? 15 : 19];
    if (leg === 1) return r.crawlerId === 'rosa' ? [3] : [2, 2];
    return r.expr.startsWith('2d20') ? [15, 15] : [r.crawlerId === 'rosa' ? 15 : 2];
  };
  let out = drive(ix, s, { faces, until: (st) => st.prompt?.index === 0 && st.prompt.after });
  assert.match(out.s.prompt.text, /👣 Ground: (Rosa Vega \+1 · Theo Park \+1|Theo Park \+1 · Rosa Vega \+1)/);
  const asked = out.s.rolls.filter((r) => r.label === 'Jumping check').map((r) => [r.crawlerId, r.expr]);
  assert.deepEqual(asked.sort(), [['rosa', '1d20+4'], ['theo', '1d20+4']], 'STR + Move modifier, untrained is fine here');
  out = drive(ix, out.s, { now: out.now, faces, until: (st) => st.prompt?.index === 1 && st.prompt.after && !st.rolls.some((r) => r.status !== 'done' || !r.decided) });
  assert.match(out.s.prompt.text, /Rosa Vega 0 · Theo Park -1/);
  assert.deepEqual(out.s.prompt.hurt, ['theo'], 'only the Major Fail is caught in the blast');
  assert.ok(out.s.log.some((l) => /Theo Park took \d+ damage/.test(l.text)));
  assert.equal(scoreOf(out.s, 'food-court', { ground: [0, 1] }).best, 0);
  // the outcome: best Ground 0, so it got away; everyone rolls CON, a success takes half
  out = drive(ix, out.s, { now: out.now, faces, until: (st) => st.prompt?.index === 3 && st.prompt.after && !st.rolls.some((r) => r.status !== 'done' || !r.decided) });
  assert.equal(out.s.prompt.title, 'Gone');
  assert.equal(out.s.encounter, null, 'no fight in this outcome');
  assert.ok(out.s.crawlers.theo.achievements.some((a) => a.title === 'Snack Attack'), 'the burned one earned it');
  assert.ok(!out.s.crawlers.rosa.achievements.some((a) => a.title === 'Snack Attack'));
  assert.ok(out.s.log.some((l) => /Rosa Vega took/.test(l.text)) && out.s.log.some((l) => /Theo Park took/.test(l.text)));
  assert.ok(out.s.rolls.some((r) => r.half && /Rosa/.test(r.label)), 'Rosa made her CON check: half');
  assert.ok(out.s.rolls.some((r) => !r.half && /Theo/.test(r.label) && r.purpose === 'damage' && /Ouch/.test(r.label)));
  assert.equal(reduce(apply(ix, out.s, { type: 'prompt-set', after: false }), ix, { type: 'continue', by: 'p1' }).error, 'one moment: the System is still working it out');
});

test('chase outcomes: 4+ Ground (even early) catches the quarry; a Critical Fail is out of the chase', () => {
  const { p, ix } = withScene(chase);
  let s = apply(ix, partyOf(ix, p), [{ type: 'set-scene', sceneId: 'food-court' }]);
  s = { ...s, cards: [
    { sceneId: 'food-court', index: 0, results: [{ crawlerId: 'rosa', degree: 'crit' }, { crawlerId: 'theo', degree: 'fumble' }] },
    { sceneId: 'food-court', index: 1, results: [{ crawlerId: 'rosa', degree: 'amazing' }, { crawlerId: 'theo', degree: 'amazing' }] },
  ] };
  const sc = scoreOf(s, 'food-court', { ground: [0, 1] });
  assert.deepEqual(sc, { by: { rosa: 4 }, out: ['theo'], best: 4 });
  const beat = p.scenes[1].beats[3];
  let r = resolveBeat(s, ix, 'food-court', beat);
  assert.equal(r.auto.title, 'Caught!');
  assert.deepEqual(r.d, { fight: 'goblins' }, 'the step’s own fight');
  s.cards[1].results = [{ crawlerId: 'rosa', degree: 'fail' }];
  s.cards[0].results = [{ crawlerId: 'rosa', degree: 'amazing' }];
  r = resolveBeat(s, ix, 'food-court', beat);
  assert.equal(r.auto.title, 'So close');
  assert.deepEqual(r.d, { announce: 'welcome' });
  // and the fight case: the card first (it used to start the fight under it), the fight once
  // everyone's Ready, and the step ticked
  s.cards[1].results = [{ crawlerId: 'rosa', degree: 'amazing' }];
  s = apply(ix, s, [0, 1, 2].map((index) => ({ type: 'beat', sceneId: 'food-court', index })));
  let m = nextMove(s, ix, { now: 9000, voice: false });
  assert.deepEqual(m.acts.map((a) => a.type), ['prompt'], 'the card goes up on its own');
  s = apply(ix, s, m.acts);
  assert.equal(s.encounter, null);
  s = apply(ix, s, { type: 'continue', by: 'p1' });
  s = apply(ix, s, { type: 'continue', by: 'p2' });
  m = nextMove(s, ix, { now: 20000, voice: false });
  assert.deepEqual(m.acts.map((a) => a.type), ['prompt-clear', 'beat', 'encounter-start']);
  s = apply(ix, s, m.acts);
  assert.ok(s.encounter && !s.prompt, 'the fight, with no card over it');
  assert.ok(s.beats['food-court'].includes(3), 'the step is done');
});

test('a fight picked by an outcome runs once: after it, the scene goes on (it used to replay the card and the fight)', () => {
  const { p, ix } = withScene((q) => {
    chase(q);
    // the outcome's fight differs from the step's own (the book's "horde" when the carrier gets away)
    q.scenes[1].beats[3].auto.cases[1].do = { fight: 'goblins' };
    q.scenes[1].beats[3].do = { fight: 'nobody-here' };
    q.scenes[1].encounters = [...(q.scenes[1].encounters || []), { id: 'nobody-here', label: 'Unused', monsters: [] }];
  });
  let s = apply(ix, partyOf(ix, p), [{ type: 'set-scene', sceneId: 'food-court' }]);
  s = { ...s, cards: [{ sceneId: 'food-court', index: 0, results: [{ crawlerId: 'rosa', degree: 'amazing' }] }, { sceneId: 'food-court', index: 1, results: [{ crawlerId: 'rosa', degree: 'fail' }] }] };
  s = apply(ix, s, [0, 1, 2].map((index) => ({ type: 'beat', sceneId: 'food-court', index })));
  let m = nextMove(s, ix, { now: 9000, voice: false });
  s = apply(ix, s, m.acts);
  assert.equal(s.prompt.title, 'So close');
  s = apply(ix, s, [{ type: 'continue', by: 'p1' }, { type: 'continue', by: 'p2' }]);
  s = apply(ix, s, nextMove(s, ix, { now: 20000, voice: false }).acts);
  assert.equal(s.encounter?.encounterId, 'goblins');
  // the mobs go down; autopilot ends the fight with its "Fight over" card, as in a real game
  s = structuredClone(s);
  for (const mob of Object.values(s.encounter.monsters)) { mob.hp = 0; mob.down = true; }
  const starts = [];
  for (let k = 0; k < 8; k += 1) {
    const n = nextMove(s, ix, { now: 30000 + k * 10000, voice: false });
    if (!n?.acts) break;
    if (n.acts.some((a) => a.type === 'encounter-start')) starts.push(k);
    if (n.acts.some((a) => a.type === 'prompt' && a.title === 'So close')) starts.push('card');
    s = apply(ix, s, n.acts);
    if (s.prompt) s = apply(ix, s, [{ type: 'continue', by: 'p1' }, { type: 'continue', by: 'p2' }]);
  }
  assert.deepEqual(starts, [], 'neither the card nor the fight comes round again');
});

test('a card can reveal more story by the best roll, and a Helper’s die adds to the total', () => {
  const { p, ix } = withScene((q) => {
    q.scenes[0].beats = [{ text: 'Look', auto: { text: 'You look around.', roll: { skill: 'Perception', stat: 'int', difficulty: 12, who: ['theo'], help: { expr: '1d6', label: 'Gary helps' } }, reveal: [{ min: 10, text: 'A trail of crumbs.' }, { min: 40, text: 'A secret door.' }] } }];
  });
  const req = rollRequest(createGame(p), ix, 'theo', p.scenes[0].beats[0].auto.roll, 'current', () => 4);
  assert.deepEqual(req.bonus, { label: 'Gary helps', value: 4 });
  let s = partyOf(ix, p);
  const out = drive(ix, s, { faces: () => [10], until: (st) => st.prompt?.after });
  const roll = out.s.rolls.find((r) => r.crawlerId === 'theo');
  assert.equal(roll.bonuses.length, 1);
  assert.equal(roll.total, 10 + 4 + roll.bonuses[0].value);
  assert.match(out.s.prompt.text, /You look around\.\n\nA trail of crumbs\.$/);
});

test('story steps marked duringFight play while the fight runs, from their round', () => {
  const { p, ix } = withScene((q) => {
    q.scenes[1].beats = [
      { text: 'Fight', do: { fight: 'goblins' } },
      { text: 'Gary shouts', do: { npc: 'gary' }, auto: { duringFight: { round: 2 } } },
      { text: 'They run', do: { endFight: true }, auto: { duringFight: { round: 2 } } },
    ];
  });
  let s = apply(ix, partyOf(ix, p), [{ type: 'set-scene', sceneId: 'food-court' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }, { type: 'beat', sceneId: 'food-court', index: 0 }]);
  const act = (round) => { const t = structuredClone(s); t.encounter.round = round; t.encounter.phase = 'act'; return t; };
  assert.ok(!nextMove(act(1), ix, { now: 9000, voice: false }).acts?.some((a) => a.type === 'table'), 'not in round 1');
  s = act(2);
  let m = nextMove(s, ix, { now: 9000, voice: false });
  assert.deepEqual(m.acts.map((a) => a.type), ['table', 'beat']);
  s = apply(ix, s, m.acts, m.at);
  m = nextMove(s, ix, { now: m.at, voice: false });
  assert.deepEqual(m.acts.map((a) => a.type), ['encounter-end', 'beat']);
});

test('autopilot passes over optional scenes (scene auto.skip)', () => {
  const { p, ix } = withScene((q) => { q.scenes[1].auto = { skip: true }; });
  assert.deepEqual(autopilotNext(ix, 'closing-time'), { id: 'boss', title: p.scenes[2].title });
  let s = partyOf(ix, p);
  s = apply(ix, s, p.scenes[0].beats.map((b, index) => ({ type: 'beat', sceneId: 'closing-time', index })));
  const m = nextMove(s, ix, { now: 9000, voice: false });
  assert.ok(m.acts.some((a) => a.type === 'set-scene' && a.sceneId === 'boss') || m.acts.some((a) => a.type === 'prompt' && /Next: /.test(a.text) && a.text.includes(p.scenes[2].title)));
});

test('an attack with perRound is used at most that often by a boss', () => {
  const { p, ix } = withScene((q) => { q.monsters.find((m) => m.id === 'escalator-king').attacks.find((a) => a.area).perRound = 1; });
  let s = apply(ix, partyOf(ix, p), [{ type: 'set-scene', sceneId: 'boss' }, { type: 'encounter-start', sceneId: 'boss', encounterId: 'king' }]);
  const king = Object.values(s.encounter.monsters).find((m) => m.monsterId === 'escalator-king');
  const names = [];
  for (let k = 0; k < 6 && s.encounter.phase === 'declare'; k += 1) {
    const m = nextMove(s, ix, { now: 9000 + k, voice: false, rng: (n) => n });
    const d = m.acts.find((a) => a.type === 'declare' && a.attackerId === king.id);
    if (d) names.push(ix.monsters.get('escalator-king').attacks[d.attack].name);
    s = apply(ix, s, m.acts, m.at);
  }
  assert.equal(names.length, 2, 'one attack per crawler');
  assert.equal(names.filter((n) => n === 'Step crush').length, 1);
});

test('the pack checker catches bad autopilot fields', () => {
  const p = structuredClone(pack);
  p.scenes[0].auto = { later: true };
  p.scenes[0].beats[2].auto = { text: 'x', damage: { expr: 'lots' }, reveal: [{ min: 'a' }], score: { ground: [99] }, duringFight: { phase: 'nap' }, who: { bestOnCard: 42 }, roll: { stat: 'str', bonus: 'fast', help: {} } };
  p.scenes[0].beats[4].auto = { cases: [{ ground: 4, text: 'a' }] };
  const v = validatePack(p);
  for (const re of [/scene auto can only be/, /auto.damage: /, /auto.reveal must be/, /auto.score must be/, /duringFight.phase/, /bestOnCard must be a step/, /bonus must be a number or "move"/, /help needs dice/, /auto.cases needs auto.score/]) {
    assert.ok(v.errors.some((e) => re.test(e)), `${re} in ${v.errors.join(' | ')}`);
  }
  assert.ok(v.warnings.some((w) => /nothing catches the rest/.test(w)));
});

test('a pack fight moment that repeats every round for the GM plays once under autopilot', () => {
  const { p, ix } = withScene((q) => { q.scenes[1].encounters.find((e) => e.id === 'goblins').guide = [{ when: { fromRound: 1, phase: 'act' }, text: 'Gary yells', do: { announce: 'welcome' } }]; });
  let s = apply(ix, partyOf(ix, p), [{ type: 'set-scene', sceneId: 'food-court' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }]);
  const at = (st, round) => { const t = structuredClone(st); t.encounter.round = round; t.encounter.phase = 'act'; return t; };
  s = at(s, 1);
  const m = nextMove(s, ix, { now: 9000, voice: false });
  assert.deepEqual(m.acts.map((a) => a.type), ['fight-tick', 'announce']);
  s = at(apply(ix, s, m.acts, m.at), 2);
  assert.ok(!nextMove(s, ix, { now: 99999, voice: false }).acts?.some((a) => a.type === 'announce'));
});

test('the handoff note says when autopilot was partway through a step, so the GM doesn’t redo it', () => {
  let s = party();
  s = run(s, [{ type: 'beat', sceneId: 'closing-time', index: 0 }, { type: 'beat', sceneId: 'closing-time', index: 1 }, { type: 'prompt', sceneId: 'closing-time', index: 2, title: 'Who are you?', text: 'Intros' }]);
  const note = handoffNote(s, idx);
  assert.ok(note.lines.some((l) => /partway through step 3 \(“Who are you\?”/.test(l)));
  assert.ok(!note.lines.some((l) => /^Next step:/.test(l)));
});

test('with no time limit (the default) autopilot waits as long as the players need', () => {
  assert.equal(AUTOPILOT_WAIT, 0);
  let s = run(party(), [{ type: 'autopilot-wait', wait: 0 }, { type: 'set-scene', sceneId: 'food-court' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }, { type: 'phase-set', phase: 'act' }]);
  let m = nextMove(s, idx, { now: 10 ** 9, voice: false });
  assert.equal(m.at, null, 'an hour later, still waiting');
  assert.match(m.why, /Rosa Vega and Theo Park to pick \(or tap ✓ Done this round\)/);
  assert.deepEqual(playerDeadlines(s), [], 'no countdown on the phones');
  s = run(s, [{ type: 'pass', crawlerId: 'rosa', by: 'p1' }, { type: 'pass', crawlerId: 'theo', by: 'p2' }]);
  m = nextMove(s, idx, { now: 10 ** 9, voice: false });
  assert.deepEqual(m.acts, [{ type: 'phase-next' }], 'everyone done: the round moves on');
  assert.match(reduce(s, idx, { type: 'pass', crawlerId: 'rosa', by: 'p2' }).error, /not your crawler/);
});

test('a game saved with the old 30 s limit loads with no limit, unless the GM chose one', () => {
  const old = { ...createGame(pack), autopilot: { on: false, wait: 30000, handoff: null } };
  assert.equal(run(old, [{ type: 'tv', mode: 'lobby' }]).autopilot.wait, 0);
  const chosen = run(createGame(pack), [{ type: 'autopilot-wait', wait: 30000 }, { type: 'tv', mode: 'lobby' }]);
  assert.equal(chosen.autopilot.wait, 30000);
});

test('read-aloud: a step whose paragraphs the GM already narrated is ticked, not read twice', () => {
  let s = run(party(), [{ type: 'beat', sceneId: 'closing-time', index: 0 }, { type: 'read-aloud', sceneId: 'closing-time', paras: [0, 1] }]);
  const m = nextMove(s, idx, { now: 2000, voice: true });
  assert.equal(m.narrate, undefined);
  assert.deepEqual(m.acts, [{ type: 'beat', sceneId: 'closing-time', index: 1 }]);
  assert.match(m.why, /already read aloud/);
  // one paragraph still unread: the step reads (only) what it owns, as before
  s = run(party(), [{ type: 'beat', sceneId: 'closing-time', index: 0 }, { type: 'read-aloud', sceneId: 'closing-time', paras: [0] }]);
  assert.deepEqual(nextMove(s, idx, { now: 2000, voice: true }).narrate, { sceneId: 'closing-time', paras: [0, 1] });
});

// A playtest: one player hit, then rolled damage on their phone; meanwhile autopilot announced a
// companion's Near Miss and closed it, and only then applied the player's damage. The TV showed a miss and then
// the monster falling, as if the miss had killed it. A blow plays out (hit, damage, applied)
// before the next roll is settled.
test('in a fight one blow finishes (hit, damage, applied) before the next roll is settled', () => {
  const base = closeQuarters(run(party(1000), [{ type: 'set-scene', sceneId: 'food-court' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }], 1000), idx);
  const mob = Object.keys(base.encounter.monsters)[0];
  const common = { bonuses: [], adv: null, rerolled: false, window: false, decided: false, at: 1000, targetId: mob, attackerId: 'c:x' };
  const miss = { ...common, id: 'rB', crawlerId: 'theo', purpose: 'to-hit', expr: '1d20+2', status: 'done', result: { natural: null }, total: 13, difficulty: 14, degree: null, announced: false, label: 'Theo: attack' };
  const dmg = (status) => ({ ...common, id: 'rA2', crawlerId: 'rosa', purpose: 'damage', expr: '1d6+2', status, result: status === 'done' ? { natural: null } : null, total: status === 'done' ? 6 : null, announced: false, label: 'Rosa: damage', queueId: 'qA' });
  // Rosa's damage roll still on her phone: Theo's miss waits for it
  let s = structuredClone(base);
  s.rolls = [miss, dmg('waiting')];
  let m = nextMove(s, idx, { now: 2000, rng: seeded() });
  assert.ok(!m?.acts?.some((a) => a.rollId === 'rB'), `Theo's roll waits for Rosa's damage, got ${JSON.stringify(m?.acts)}`);
  // rolled: her damage lands first, even though Theo's roll is first in the list
  s = structuredClone(base);
  s.rolls = [miss, dmg('done')];
  m = nextMove(s, idx, { now: 2000, rng: seeded() });
  assert.equal(m.acts[0].type, 'apply-damage');
  assert.equal(m.acts[0].rollId, 'rA2');
  // outside a fight nothing changes: rolls settle in the order they came
  s = structuredClone(base);
  s.encounter = null;
  s.rolls = [{ ...miss, purpose: 'check' }, dmg('waiting')];
  m = nextMove(s, idx, { now: 2000, rng: seeded() });
  assert.equal(m.acts[0].rollId, 'rB');
});

test('all players clicking Continue during read-aloud narration advances instead of waiting for the narrator', () => {
  const s0 = run(party(1000), [{ type: 'beat', sceneId: 'closing-time', index: 0 }], 1000);
  const spoken = nextMove(s0, idx, { now: 2000, voice: true });
  assert.deepEqual(spoken.narrate, { sceneId: 'closing-time', paras: [0, 1] });
  let s = run(s0, spoken.acts, 2000);
  // While only one player has clicked Continue, narrator still holds
  s = run(s, [{ type: 'continue', by: 'p1', promptId: s.prompt.id }], 2100);
  assert.match(nextMove(s, idx, { now: 2200, narrating: true }).why, /narrator is reading/);
  // Once all players click Continue, autopilot moves forward immediately even if narrating is true
  s = run(s, [{ type: 'continue', by: 'p2', promptId: s.prompt.id }], 2300);
  assert.equal(s.prompt.continued, true);
  const move = nextMove(s, idx, { now: 2400, narrating: true });
  assert.ok(move.acts.some((a) => a.type === 'prompt-clear'), 'clears the dialogue card and moves forward');
});
