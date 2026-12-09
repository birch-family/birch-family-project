import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack, validatePack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';
import { nextMove } from '../src/autopilot.js';
import { publicView } from '../src/view.js';
import { chores, restDecision, restPace, describeRest, nudgeDue, pickNudge, readyState, clockWarnings, voters, REST_VOTE_MS, TAKEOVER_MS, NUDGE } from '../src/group.js';

const pack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));
const idx = indexPack(pack);

function run(s, actions, now = 1000) {
  for (const a of actions) {
    const r = reduce(s, idx, a, now);
    assert.equal(r.error, undefined, `${a.type}: ${r.error}`);
    s = r.state;
  }
  return s;
}
const refuse = (s, a, now = 1000) => reduce(s, idx, a, now).error;
/** Rosa (p1) and Theo (p2) on phones, Lou and Wren sitting out; the party in `sceneId`, Rosa hurt. */
function party(sceneId = 'food-court', extra = []) {
  return run(createGame(pack), [
    { type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'claim', crawlerId: 'theo', by: 'p2' },
    { type: 'absent', crawlerId: 'lou', absent: true }, { type: 'absent', crawlerId: 'wren', absent: true },
    { type: 'set-scene', sceneId }, { type: 'hp', targetId: 'c:rosa', set: 9 }, ...extra,
  ]);
}

// ------------------------------------------------------------------ resting
test('a rest needs every phone to say yes, then the GM: it plays out an hour at a time', () => {
  let s = party();
  s = run(s, [{ type: 'rest-propose', crawlerId: 'rosa', kind: 'short', by: 'p1' }]);
  assert.equal(s.restVote.status, 'voting', 'Theo has not said yes yet');
  assert.equal(refuse(s, { type: 'rest-propose', crawlerId: 'theo', kind: 'long', by: 'p2' }), 'There’s already a rest vote going');
  assert.equal(refuse(s, { type: 'rest-decide', approve: true }), 'nobody is asking to rest', 'the GM only decides once everyone agrees');
  s = run(s, [{ type: 'rest-vote', crawlerId: 'theo', yes: true, by: 'p2' }]);
  assert.equal(s.restVote.status, 'gm');
  const left = s.clock.hoursLeft;
  s = run(s, [{ type: 'rest-decide', approve: true }], 2000);
  assert.equal(s.restVote, null);
  assert.equal(s.resting.hours, 2);
  assert.equal(s.crawlers.rosa.hp, 9, 'no healing until the hours pass');
  // the GM console's chores tick the hours by
  assert.deepEqual(chores(s, idx, 2001), []);
  const due = s.resting.nextAt;
  assert.deepEqual(chores(s, idx, due), [{ type: 'rest-hour' }]);
  s = run(s, [{ type: 'rest-hour' }], due);
  assert.equal(s.clock.hoursLeft, left - 1);
  s = run(s, [{ type: 'rest-hour' }], s.resting.nextAt);
  assert.equal(s.resting, null);
  assert.equal(s.clock.hoursLeft, left - 2);
  assert.equal(s.crawlers.rosa.hp, 9 + 5 * 3, 'a short rest: five health slots');
});

test('one "no" ends the vote; a vote nobody finishes runs out; after the GM says no, a cooldown', () => {
  let s = run(party(), [{ type: 'rest-propose', crawlerId: 'rosa', kind: 'short', by: 'p1' }]);
  const r = reduce(s, idx, { type: 'rest-vote', crawlerId: 'theo', yes: false, by: 'p2' }, 1000);
  assert.equal(r.state.restVote, null);
  assert.equal(r.fx[0].kind, 'rest-vote-failed');
  assert.equal(refuse(s, { type: 'rest-vote', crawlerId: 'lou', yes: true, by: 'p3' }), 'not your crawler');
  // runs out
  assert.deepEqual(chores(s, idx, 1000 + REST_VOTE_MS), [{ type: 'rest-vote-expire' }]);
  assert.equal(run(s, [{ type: 'rest-vote-expire' }], 1000 + REST_VOTE_MS).restVote, null);
  // the GM says no: "There's no time for that", and no asking again straight away
  s = run(s, [{ type: 'rest-vote', crawlerId: 'theo', yes: true, by: 'p2' }, { type: 'rest-decide', approve: false, say: 'There’s no time for that.' }]);
  assert.equal(s.restVote, null);
  assert.match(refuse(s, { type: 'rest-propose', crawlerId: 'rosa', kind: 'short', by: 'p1' }, 2000), /The GM just said no/);
  assert.equal(refuse(s, { type: 'rest-propose', crawlerId: 'rosa', kind: 'short', by: 'p1' }, 1000 + 121000), undefined);
});

test('a stepped-away player has no vote; nobody rests in a fight', () => {
  let s = run(party(), [{ type: 'away', crawlerId: 'theo', away: true, by: 'p2' }]);
  assert.deepEqual(voters(s), ['rosa']);
  s = run(s, [{ type: 'rest-propose', crawlerId: 'rosa', kind: 'short', by: 'p1' }]);
  assert.equal(s.restVote.status, 'gm', 'the only voter here said yes');
  const f = run(party(), [{ type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }]);
  assert.equal(refuse(f, { type: 'rest-propose', crawlerId: 'rosa', kind: 'short', by: 'p1' }), 'Not in the middle of a fight!');
});

test('an ambush cuts a rest short: the hours slept count at the hourly rate, and the fight starts', () => {
  let s = run(party(), [{ type: 'rest-start', kind: 'long' }], 1000);
  for (let i = 0; i < 3; i += 1) s = run(s, [{ type: 'rest-hour' }], s.resting.nextAt);
  const r = reduce(s, idx, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'pigeons', restReason: 'Ambush!' }, 50000);
  assert.equal(r.error, undefined);
  assert.equal(r.state.resting, null);
  assert.ok(r.state.encounter);
  assert.equal(r.state.crawlers.rosa.hp, 9 + 3 * 3, 'three hours: one slot each, not a full long rest');
  assert.deepEqual(r.fx.map((f) => f.kind).slice(0, 2), ['rest-interrupted', 'encounter']);
  // or a player gets everyone up early
  let w = run(party(), [{ type: 'rest-start', kind: 'short' }]);
  w = run(w, [{ type: 'rest-wake', crawlerId: 'theo', by: 'p2' }]);
  assert.equal(w.resting, null);
  assert.equal(w.crawlers.rosa.hp, 9, 'no hours slept, no healing');
});

test('autopilot decides a rest request: safe, risky (maybe an ambush), no time, nobody hurt, not enough clock', () => {
  const asked = (sceneId, extra = []) => run(party(sceneId, extra), [{ type: 'rest-propose', crawlerId: 'rosa', kind: 'short', by: 'p1' }, { type: 'rest-vote', crawlerId: 'theo', yes: true, by: 'p2' }]);
  // the opening scene says there's no time
  const no = restDecision(asked('closing-time'), idx, 'short');
  assert.equal(no.approve, false);
  assert.match(no.say, /no time for a nap/);
  // the food court is risky: an ambush by the pigeons, partway through
  const yes = restDecision(asked('food-court'), idx, 'short', () => 0.1);
  assert.equal(yes.approve, true);
  assert.deepEqual(yes.plan, { at: 1, encounterId: 'pigeons' });
  assert.equal(restDecision(asked('food-court'), idx, 'short', () => 0.9).plan, undefined, 'or nothing finds them');
  // nobody needs it
  const fit = run(asked('food-court'), [{ type: 'hp', targetId: 'c:rosa', set: 30 }]);
  const n = restDecision(fit, idx, 'short');
  assert.equal(n.approve, false);
  assert.match(n.say, /already fit/);
  assert.equal(n.npcId, 'gary', 'with the scene’s own push: Gary');
  // the clock is too short for a long rest
  const late = run(asked('food-court'), [{ type: 'clock', hoursLeft: 20 }]);
  assert.match(restDecision(late, idx, 'long').say, /collapses in 20 hours/);
});

test('autopilot runs the whole thing: decides, sleeps, and springs its planned ambush', () => {
  let s = run(party('food-court'), [{ type: 'autopilot', on: true }, { type: 'rest-propose', crawlerId: 'rosa', kind: 'short', by: 'p1' }]);
  let m = nextMove(s, idx, { now: 5000 });
  assert.equal(m.why, 'The party is voting on a rest');
  assert.deepEqual(m.waitingOn, ['theo']);
  s = run(s, [{ type: 'rest-vote', crawlerId: 'theo', yes: true, by: 'p2' }]);
  m = nextMove(s, idx, { now: 9000, rng: () => 0.1 });
  assert.equal(m.acts[0].type, 'rest-decide');
  assert.deepEqual(m.acts[0].plan, { at: 1, encounterId: 'pigeons' });
  s = run(s, m.acts, 9000);
  assert.equal(nextMove(s, idx, { now: 9500 }).why, 'Resting: hour 0 of 2');
  s = run(s, [{ type: 'rest-hour' }], s.resting.nextAt);
  m = nextMove(s, idx, { now: s.changedAt + 5000 });
  assert.deepEqual(m.acts, [{ type: 'encounter-start', sceneId: 'food-court', encounterId: 'pigeons', restReason: 'Ambush!' }]);
  s = run(s, m.acts, s.changedAt + 5000);
  assert.equal(s.resting, null);
  assert.ok(s.encounter);
});

test('rest words and pace', () => {
  assert.equal(describeRest(idx.rules.rests.short, 'short', [...idx.effects.values()]), '+5 health slots, mana +half your INT, ends Minor Injury');
  assert.equal(describeRest(idx.rules.rests.long, 'long', [...idx.effects.values()]), 'full health and mana, ends Minor Injury, Long-Term Minor Injury, Major Injury, Tired');
  assert.equal(restPace(2), 4000);
  assert.equal(restPace(30), 1500);
  const v = publicView(run(party(), [{ type: 'rest-start', kind: 'short', plan: { at: 1, encounterId: 'pigeons' } }]), idx, pack);
  assert.equal(v.rest.resting.label, 'Short rest');
  assert.equal(v.rest.resting.plan, undefined, 'the phones never see the GM’s ambush plan');
});

test('the floor clock warns as it runs low', () => {
  assert.deepEqual(clockWarnings(31, 29, 30), ['Less than a day left before this floor collapses (29 hours).']);
  assert.deepEqual(clockWarnings(7, 6, 30), ['Only 6 hours left before this floor collapses. Get to the stairs!']);
  assert.deepEqual(clockWarnings(40, 35, 30), []);
  const r = reduce(party(), idx, { type: 'clock', advance: 1 }, 1000);
  assert.equal(r.fx.length, 0);
  const s = run(party(), [{ type: 'clock', hoursLeft: 1 }]);
  const end = reduce(s, idx, { type: 'clock', advance: 1 }, 1000);
  assert.match(end.fx.at(-1).text, /run out/);
  assert.equal(nextMove(run(end.state, [{ type: 'autopilot', on: true }]), idx, { now: 2000 }).stop.includes('floor clock ran out'), true);
});

// ------------------------------------------------------------------ the card: Ready, and fixing an answer
test('Ready: the card waits for every phone while the table talks it over', () => {
  let s = run(party('closing-time'), [{ type: 'prompt', title: 'A door', text: 'It creaks.' }]);
  s = run(s, [{ type: 'continue', by: 'p1' }], 5000);
  assert.equal(s.prompt.continued, false);
  assert.deepEqual(readyState(s), { ready: ['rosa'], waiting: ['theo'], all: false, quorum: true });
  const ap = run(s, [{ type: 'autopilot', on: true }], 5000);
  const m = nextMove(ap, idx, { now: 5000 + NUDGE.quietMs - 1 });
  assert.equal(m.at, null, 'autopilot never moves a card on for the players');
  assert.deepEqual(m.waitingOn, ['theo']);
  assert.match(m.why, /A door.*Ready/);
  // the table (a device with no crawler) or the GM moves it on for everyone
  assert.equal(run(s, [{ type: 'continue', by: 'table-device' }]).prompt.continuedBy, 'table');
  s = run(s, [{ type: 'continue', by: 'p2' }]);
  assert.equal(s.prompt.continuedBy, 'theo');
});

test('a wrong answer can be fixed until the System acts on it', () => {
  let s = run(party('closing-time'), [{ type: 'prompt', title: 'Who?', text: 'x', question: 'Who grabbed it?', awaitRolls: true }]);
  s = run(s, [{ type: 'answer', crawlerIds: ['rosa'], by: 'p1' }]);
  assert.match(refuse(s, { type: 'answer', crawlerIds: ['theo'], by: 'p2' }), /already answered/, 'not by accident');
  s = run(s, [{ type: 'answer', crawlerIds: ['theo'], by: 'p2', change: true }]);
  assert.deepEqual(s.prompt.answer, ['theo']);
  assert.equal(publicView(s, idx, pack).prompt.changeable, true);
  s = run(s, [{ type: 'request-roll', crawlerId: 'theo', expr: '1d20', promptId: 'current' }]);
  assert.match(refuse(s, { type: 'answer', crawlerIds: ['rosa'], by: 'p1', change: true }), /already answered/);
});

// ------------------------------------------------------------------ phones
test('taking over someone’s crawler asks their phone first, and is granted if nobody answers', () => {
  let s = party();
  s = run(s, [{ type: 'claim', crawlerId: 'rosa', by: 'p9' }], 1000);
  assert.equal(s.crawlers.rosa.claimedBy, 'p1', 'still Rosa’s player');
  assert.equal(s.takeovers.rosa.by, 'p9');
  assert.equal(refuse(s, { type: 'takeover-answer', crawlerId: 'rosa', ok: true, by: 'p9' }), 'not your crawler', 'the asker can’t answer for them');
  const no = run(s, [{ type: 'takeover-answer', crawlerId: 'rosa', ok: false, by: 'p1' }]);
  assert.equal(no.crawlers.rosa.claimedBy, 'p1');
  assert.deepEqual(chores(s, idx, 1000 + TAKEOVER_MS), [{ type: 'takeover-answer', crawlerId: 'rosa', ok: true, timeout: true }]);
  const yes = run(s, [{ type: 'takeover-answer', crawlerId: 'rosa', ok: true, timeout: true }]);
  assert.equal(yes.crawlers.rosa.claimedBy, 'p9');
  // letting go hands them straight to whoever asked
  assert.equal(run(s, [{ type: 'release', crawlerId: 'rosa', by: 'p1' }]).crawlers.rosa.claimedBy, 'p9');
});

test('a phone that asked to take over someone, then picked a free crawler, drops the ask', () => {
  let s = party();
  s = run(s, [{ type: 'claim', crawlerId: 'rosa', by: 'p9' }], 1000);
  assert.equal(s.takeovers.rosa.by, 'p9');
  s = run(s, [{ type: 'claim', crawlerId: 'wren', by: 'p9' }], 2000);
  assert.equal(s.takeovers.rosa, undefined);
  assert.deepEqual(chores(s, idx, 1000 + TAKEOVER_MS).filter((a) => a.type === 'takeover-answer'), []);
  assert.equal(s.crawlers.rosa.claimedBy, 'p1');
  assert.equal(s.crawlers.wren.claimedBy, 'p9');
});

test('stepping away: autopilot stops waiting on you, and doing anything brings you back', () => {
  let s = run(party(), [{ type: 'autopilot', on: true }, { type: 'away', crawlerId: 'theo', away: true, by: 'p2' }]);
  s = run(s, [{ type: 'request-roll', crawlerId: 'theo', expr: '1d20', label: 'Look around' }]);
  const m = nextMove(s, idx, { now: 2000 });
  assert.equal(m.acts[0].type, 'roll-result', 'rolled for them straight away');
  assert.match(m.why, /stepped away/);
  s = run(s, [{ type: 'submit', crawlerId: 'theo', action: { kind: 'other', text: 'I stretch' }, by: 'p2' }]);
  assert.equal(s.crawlers.theo.away, false);
});

test('giving an item to a friend (an action in a fight)', () => {
  let s = party();
  const item = s.crawlers.rosa.inventory[0].itemId;
  s = run(s, [{ type: 'give', crawlerId: 'rosa', itemId: item, toId: 'theo', by: 'p1' }]);
  assert.ok(s.crawlers.theo.inventory.some((x) => x.itemId === item));
  assert.equal(refuse(s, { type: 'give', crawlerId: 'theo', itemId: item, toId: 'theo', by: 'p2' }), 'give it to who?');
  const f = run(party(), [{ type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }, { type: 'phase-set', phase: 'act' }, { type: 'give', crawlerId: 'rosa', itemId: item, toId: 'theo', by: 'p1' }]);
  assert.equal(f.crawlers.rosa.actions, idx.rules.actionsPerRound - 1);
});

test('"Other" with a roll: autopilot asks for that roll, and how it goes settles the action', () => {
  let s = run(party(), [{ type: 'autopilot', on: true }, { type: 'submit', crawlerId: 'rosa', action: { kind: 'other', text: 'I climb the menu board', roll: { skill: 'climbing' } }, by: 'p1' }]);
  assert.deepEqual(s.queue[0].action.roll, { skill: 'Climbing' }, 'matched to the skill on her sheet');
  assert.match(s.queue[0].summary, /🎲 Climbing/);
  const m = nextMove(s, idx, { now: 5000 });
  assert.equal(m.acts[0].type, 'request-roll');
  assert.equal(m.acts[0].queueId, s.queue[0].id);
  s = run(s, m.acts);
  assert.equal(s.queue[0].status, 'rolling');
  const roll = s.rolls.at(-1);
  s = run(s, [{ type: 'roll-result', rollId: roll.id, values: [20], by: 'p1' }, { type: 'announce-roll', rollId: roll.id }]);
  assert.equal(s.queue.length, 0, 'done, with the result in the log');
  assert.match(s.log.at(-1).text, /Climbing\) →/);
  // a made-up skill is just dropped: the GM decides
  const odd = run(party(), [{ type: 'submit', crawlerId: 'rosa', action: { kind: 'other', text: 'I juggle', roll: { skill: 'Juggling' } }, by: 'p1' }]);
  assert.equal(odd.queue[0].action.roll, undefined);
});

// ------------------------------------------------------------------ keeping the action moving
test('nudges: a quiet table, a party wandering off, the scene’s own pushes, and a limit', () => {
  let s = run(party('food-court'), [{ type: 'prompt', title: 'The kitchen', text: 'x' }], 1000);
  assert.equal(nudgeDue(s, idx, 1000 + NUDGE.quietMs - 1), null);
  const q = nudgeDue(s, idx, 1000 + NUDGE.quietMs);
  assert.equal(q.kind, 'quiet');
  assert.equal(q.nudge.npcId, 'gary', 'the food court’s nudge is Gary pointing at the kitchen');
  // three things tried with no story progress
  let w = run(party('food-court'), ['a', 'b', 'c'].map((t) => ({ type: 'submit', crawlerId: 'rosa', action: { kind: 'other', text: t }, by: 'p1' })));
  w = run(w, w.queue.map((x) => ({ type: 'finish-queue', queueId: x.id })));
  assert.equal(nudgeDue(w, idx, 2000).kind, 'wander');
  // the nudge resets the count; ticking a story step does too
  const after = run(w, [{ type: 'nudge', text: 'This way!' }], 2000);
  assert.equal(after.wander, null);
  assert.equal(nudgeDue(after, idx, 2000 + NUDGE.againMs - 1), null, 'not again straight away');
  // escalating: the scene's nudges in order, then the last one; at most NUDGE.max a scene
  assert.equal(pickNudge(idx, 'closing-time', 'quiet', 0).title, '🧭 It’s obvious that…');
  assert.equal(pickNudge(idx, 'closing-time', 'quiet', 1).title, '📢 Mall announcement');
  let many = s;
  for (let i = 0; i < NUDGE.max; i += 1) many = run(many, [{ type: 'nudge', text: 'go' }]);
  assert.equal(nudgeDue(many, idx, 10 ** 9), null);
  // autopilot sends it
  const ap = run(s, [{ type: 'autopilot', on: true }]);
  const m = nextMove(ap, idx, { now: 1000 + NUDGE.quietMs + 1 });
  assert.equal(m.acts[0].type, 'nudge');
  assert.equal(m.acts[0].npcId, 'gary');
});

test('pack checks for rest and nudges', () => {
  const bad = structuredClone(pack);
  bad.scenes[0].rest = { allow: 'maybe', chance: 3 };
  bad.scenes[0].nudges = [{ when: 'later' }, { npc: 'nobody', line: 'hi' }];
  const { errors } = validatePack(bad);
  for (const want of [/rest.allow/, /rest.chance/, /needs text/, /when "later"/, /"nobody" isn't an NPC/]) assert.ok(errors.some((e) => want.test(e)), `${want}: ${errors.join(' | ')}`);
  assert.deepEqual(validatePack(pack).errors, []);
});
