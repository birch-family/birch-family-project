// Deciding things as a group. Pure: no DOM, no network.
//
// - Rests. Any player can propose one. Everyone with a phone has to say yes (one "no" ends it).
//   Then the GM approves or says "There's no time for that". Autopilot decides with
//   restDecision(). A rest plays out an hour at a time on the floor clock, so it can be cut
//   short by an ambush (the GM's, or one autopilot planned) or by a player getting up early.
//   A short rest gives the hourly rate for the hours slept.
// - Ready on cards. Each phone taps Ready. The card moves on when everyone is ready. Autopilot
//   moves it on when at least half are ready and READY_GRACE_MS has passed. The table or the
//   GM can always move it on.
// - Keeping the action moving. nudgeDue() spots a party that has gone quiet, keeps trying
//   things that aren't the story ("Other" actions), or wants to rest where it can't. It picks the
//   scene's own nudge (a System message or an NPC pushing them on), or a general one.
// - chores(): timed things the GM console does whoever is driving: rest hours ticking, votes
//   running out, a takeover request nobody answered.

import { REST_ORDER } from './rules.js';

export const REST_VOTE_MS = 90000; // a rest vote lapses if not everyone answers in time
export const REST_COOLDOWN_MS = 120000; // after the GM says no, wait before asking again
export const TAKEOVER_MS = 30000; // nobody answers on the other phone: the crawler is yours
export const READY_GRACE_MS = 20000; // half the table is ready: autopilot moves on after this
export const ANSWER_GRACE_MS = 8000; // time to fix a wrong answer before autopilot acts on it
export const NUDGE = { quietMs: 4 * 60000, againMs: 3 * 60000, max: 3, wander: 3 };
export const REST_DEFAULT = { allow: 'risky', chance: 0.25 };

/** Crawlers who get a say: here tonight, on a phone, and not stepped away. */
export function voters(state) {
  return Object.entries(state.crawlers).filter(([, c]) => !c.absent && c.claimedBy && !c.away).map(([cid]) => cid);
}

/** Real milliseconds per game hour while resting: a whole rest takes about half a minute. */
export function restPace(hours) {
  return Math.round(Math.min(4000, Math.max(1500, 30000 / Math.max(1, hours))));
}

/** What a rest does, in a few words: "+5 health slots, mana +half your INT, ends Minor Injuries". */
export function describeRest(rest, kind, effects = []) {
  const bits = [];
  if (rest.full) bits.push('full health and mana');
  else {
    if (rest.slots) bits.push(`+${rest.slots} health slot${rest.slots === 1 ? '' : 's'}`);
    if (rest.mana) bits.push(`+${rest.mana} mana`);
    else if (rest.manaHalfInt) bits.push('mana +half your INT');
  }
  const rank = REST_ORDER.indexOf(kind);
  if (rank >= 0) {
    const ends = effects.filter((e) => REST_ORDER.includes(e.endsOn) && REST_ORDER.indexOf(e.endsOn) <= rank).map((e) => e.name);
    if (ends.length) bits.push(`ends ${ends.join(', ')}`);
  }
  return bits.join(', ');
}

/** How a scene treats resting: { allow: 'safe'|'risky'|'no', chance, ambush, say, npc, line }. */
export function restPolicy(idx, sceneId) {
  const scene = idx.scenes.get(sceneId);
  const r = scene?.rest;
  if (!r) return { ...REST_DEFAULT };
  return { ...REST_DEFAULT, chance: r.allow === 'safe' ? 0 : r.chance ?? REST_DEFAULT.chance, ...r };
}

/** Would anyone here get something out of this rest? */
export function restHelps(state, idx, kind) {
  const rank = REST_ORDER.indexOf(kind);
  return Object.entries(state.crawlers).some(([cid, c]) => {
    if (c.absent) return false;
    const def = idx.crawlers.get(cid);
    if (!def) return false;
    if (c.hp < def.health.max || c.mana < (def.mana?.max ?? 0)) return true;
    return rank >= 0 && c.effects.some((e) => REST_ORDER.includes(e.endsOn) && REST_ORDER.indexOf(e.endsOn) <= rank);
  });
}

/**
 * Autopilot's answer to the party's rest request (and the GM's suggestion when a person drives):
 * { approve, why, say?, npcId?, line?, plan? }. plan = { at: hour it's cut short, encounterId|null }.
 */
export function restDecision(state, idx, kind, rng = Math.random) {
  const rest = idx.rules.rests?.[kind];
  if (!rest) return { approve: false, why: 'No such rest', say: 'That isn’t a rest the System knows about.' };
  const pol = restPolicy(idx, state.sceneId);
  // a "no" comes with the scene's own push if it has one: an NPC line, or its rest nudge
  const push = (idx.scenes.get(state.sceneId)?.nudges || []).find((x) => x.when === 'rest' || (Array.isArray(x.when) && x.when.includes('rest')));
  const no = (why, say) => ({ approve: false, why, say, npcId: pol.npc || push?.npc || null, line: pol.line || push?.line || '' });
  if (state.encounter) return { approve: false, why: 'A fight is on', say: 'Not in the middle of a fight!' };
  if (pol.allow === 'no') return no('This scene says there’s no time to rest', pol.say || push?.text || 'There’s no time for that. Keep moving.');
  const left = state.clock?.hoursLeft;
  if (left !== null && left !== undefined && rest.hours > left / 4) {
    return no(`Only ${left} h left on the floor`, `The floor collapses in ${left} hours. A ${rest.label || kind} would burn ${rest.hours} of them. There’s no time for that.`);
  }
  if (!restHelps(state, idx, kind)) return no('Nobody needs it', 'Everyone’s already fit to go. There’s no time for that: keep moving.');
  const hours = rest.hours || 1;
  if (pol.allow === 'risky' && rng() < (pol.chance ?? 0)) {
    const at = 1 + Math.floor(rng() * Math.max(1, hours - 1)); // never in the very last hour
    const scene = idx.scenes.get(state.sceneId);
    const encounterId = pol.ambush && scene?.encounters?.some((e) => e.id === pol.ambush) ? pol.ambush : null;
    return { approve: true, why: `Approved, but something finds them after ${at} h`, plan: { at, encounterId } };
  }
  return { approve: true, why: pol.allow === 'safe' ? 'A safe place to rest' : 'Approved' };
}

/** A card's Ready taps: { ready: [cid], waiting: [cid], all, quorum (at least half) }. */
export function readyState(state, p = state.prompt) {
  const vs = voters(state);
  const ready = vs.filter((cid) => p?.ready?.[cid]);
  return { ready, waiting: vs.filter((cid) => !p?.ready?.[cid]), all: vs.length > 0 && ready.length === vs.length, quorum: ready.length > 0 && ready.length * 2 >= vs.length };
}

/** The card can move on now (no question left open, no rolls or System steps outstanding). */
export function canMoveOn(state, p = state.prompt) {
  if (!p || p.continued) return false;
  if (p.question && !p.answer) return false;
  if (p.awaitRolls && !p.rolled) return false;
  if (p.awaitAfter && !p.after) return false;
  return !state.rolls.some((r) => r.promptId === p.id && (r.status === 'waiting' || !r.decided));
}

/** Timed jobs the GM console runs every second, whoever drives: [action…] due at `now`. */
export function chores(state, idx, now) {
  const out = [];
  const v = state.restVote;
  if (v?.status === 'voting' && now >= v.until) out.push({ type: 'rest-vote-expire' });
  const r = state.resting;
  if (r && now >= r.nextAt) out.push({ type: 'rest-hour' });
  for (const [cid, t] of Object.entries(state.takeovers || {})) if (now >= t.at + TAKEOVER_MS) out.push({ type: 'takeover-answer', crawlerId: cid, ok: true, timeout: true });
  return out;
}

/**
 * Does the party need a push? null, or { kind, why, nudge: { title, text, npcId, line } }.
 * kinds: 'quiet' (a card waiting, nobody touching anything), 'wander' (several "Other" actions
 * but no story progress), 'rest' (the GM just said no to a rest: use the scene's rest nudge).
 * At most NUDGE.max per scene, NUDGE.againMs apart.
 */
export function nudgeDue(state, idx, now, { narrating = false } = {}) {
  if (state.encounter || state.resting || narrating) return null;
  const sceneId = state.sceneId;
  const n = state.nudges?.sceneId === sceneId ? state.nudges : { n: 0, at: 0 };
  if (n.n >= NUDGE.max || (n.at && now - n.at < NUDGE.againMs)) return null;
  if (state.rolls.some((r) => r.status === 'waiting' || (r.status === 'done' && !r.decided))) return null;
  const w = state.wander?.sceneId === sceneId ? state.wander.n : 0;
  if (w >= NUDGE.wander) return { kind: 'wander', why: `${w} things tried here, but the story hasn’t moved`, nudge: pickNudge(idx, sceneId, 'wander', n.n) };
  const p = state.prompt;
  const quietFor = now - Math.max(state.lastPlayerAt || 0, state.changedAt || 0);
  if (p && p.index !== 'break' && !p.continued && voters(state).length && quietFor >= NUDGE.quietMs) {
    return { kind: 'quiet', why: `Nobody has touched a phone for ${Math.round(quietFor / 60000)} minutes`, nudge: pickNudge(idx, sceneId, 'quiet', n.n, p) };
  }
  return null;
}

/** The scene's nudge for this situation (the nth one there, escalating), or a general one. */
export function pickNudge(idx, sceneId, kind, nth = 0, prompt = null) {
  const scene = idx.scenes.get(sceneId);
  const list = (scene?.nudges || []).filter((x) => !x.when || x.when === kind || x.when === 'any' || (Array.isArray(x.when) && x.when.includes(kind)));
  if (list.length) {
    const x = list[Math.min(nth, list.length - 1)];
    return { title: x.title || '🧭 Keep moving', text: x.text || '', npcId: x.npc || null, line: x.line || '' };
  }
  if (kind === 'quiet' && prompt) {
    const what = prompt.question && !prompt.answer ? 'answer its question on any phone' : 'tap Ready on your phone when you’ve read it';
    return { title: '🧭 It’s obvious that…', text: `…the System is waiting on you. The card “${prompt.title}” is up: ${what}.`, npcId: null, line: '' };
  }
  if (kind === 'wander') return { title: '🧭 It’s obvious that…', text: '…the clock is ticking and the story is waiting. Check the card on the TV, or follow where the scene is pointing you.', npcId: null, line: '' };
  return { title: '🧭 There’s no time for that', text: 'Keep moving, crawlers. The floor won’t wait.', npcId: null, line: '' };
}

/** Floor-clock warnings to show when the hours left drop past these marks. */
export function clockWarnings(before, after, dayHours = 30) {
  const marks = [dayHours, 6].filter((h) => before > h && after <= h);
  return marks.map((h) => (h === 6 ? `Only ${after} hours left before this floor collapses. Get to the stairs!` : `Less than a day left before this floor collapses (${after} hours).`));
}
