// Autopilot: plays the GM so a party can try the game with nobody at the console. Pure: it looks
// at the game and says what a GM would do next; the GM console (gm.js) does it when it's due.
//
// nextMove(state, idx, { now, narrating, voice, rng }) returns null when autopilot is off, else
//   { acts: [action…], at, why }      do these reducer actions at time `at` (ms)
//   { narrate: { sceneId, paras }, acts, at, why }   read a scene's read-aloud first (gm.js)
//   { stop: reason, why }             hand the game back to a person
//   { at: null, why, waitingOn }      nothing to do until a player does something
// `why` is a short sentence for the GM screen ("Waiting for Rosa to Evade or take the hit").
//
// What it does, in order: roll its own dice; roll for a player who doesn't (after `wait`, 30 s);
// apply damage; announce results (leaving time for AI Favor and Intervene); accept moves; settle
// queued actions; run the fight round by round; then work through the scene's checklist. Steps a
// GM would judge need the pack's `beat.auto` (see the README): a player-safe card, the rolls it
// asks for, and who earned a reward (tracked from the fight, or asked on the phones).
//
// Pacing: moves are timed from the last change (state.changedAt) so the table can follow along.

import { damagePreview, crawlerTarget, boardKey } from './state.js';
import { sceneGuide, fightGuide, nextSceneId, readAloudPlan } from './guide.js';
import { degreeOf, isSuccess, difficultyFor, phaseName } from './rules.js';
import { parseDice, rollDice, hasD20, withMod, secureRandomInt } from './dice.js';
import { gridOf, distance, neighbors } from './board.js';
import { attackRange, inRange, feetBetween, mobReachFt, sidesFor, reachable, approach } from './range.js';
import { STAT_NAMES } from './pack.js';
import { readyState, restDecision, nudgeDue, ANSWER_GRACE_MS } from './group.js';
import { roundRecap, fightRecap, momentCard } from './recap.js';
import { companionAction, companionEvades, followMoves } from './companions.js';
import { veteranMove } from './veteran.js';
import { exploreText } from './voices.js';
import { scoreOf, chaseMove, walkMoves, walkNeedsAnswer } from './chase.js';
import { roamDue, stationsOf, placeOnStations, stationResults } from './roam.js';

// How long autopilot waits on a player's move (Evade, a roll, their turn) before doing it for them.
// 0 = no limit, the default: the game waits while the table talks it over and explores. The GM can
// set a limit on the Setup tab (WAIT_CHOICES).
export const AUTOPILOT_WAIT = 0;
export const WAIT_CHOICES = [0, 60000, 120000, 300000];
// Slow on purpose: a table wants to watch each roll land and talk it over. Anything the players
// need to take in (a story card, a reward, a round's recap) also waits for every phone's Ready.
export const PACE = { walk: 900, quick: 1600, step: 2800, read: 3500, perChar: 50, announce: 5000, boss: 9000, decide: 3500, brisk: 1900, favor: 12000, help: 12000, land: 2200 };
const D20_PURPOSES = new Set(['check', 'to-hit', 'evade']);

const presentOf = (state) => Object.entries(state.crawlers).filter(([, c]) => !c.absent);
// a player who's here and hasn't stepped away: autopilot waits for them (up to `wait`)
const onPhone = (c) => !!c?.claimedBy && !c.away;

/**
 * The loop guard: how many times in a row autopilot has made this same move. The GM console hands
 * over to the GM once it's past REPEAT_LIMIT, because the same move again and again isn't getting
 * anywhere. A move that makes progress must differ each time (an NPC's walk step says how far
 * it has left to go).
 */
export const REPEAT_LIMIT = 4;
export function repeatCount(prev, m) {
  const sig = JSON.stringify([m.acts, m.narrate]);
  return sig === prev?.sig ? { sig, n: prev.n + 1 } : { sig, n: 1 };
}

/** Faces for a roll autopilot makes (its own, or for a player who didn't). */
export function facesFor(expr, rng = secureRandomInt) {
  return rollDice(parseDice(expr), rng).faces.map((f) => f.value);
}

export function nextMove(state, idx, { now = Date.now(), narrating = false, voice = true, rng = secureRandomInt, aiGm = false, aiHandledRolls = null } = {}) {
  if (!state?.autopilot?.on) return null;
  if (state.clock?.hoursLeft === 0) return { stop: 'The floor clock ran out. You decide what happens to anyone still on the floor.', why: 'The floor clock ran out' };
  const wait = state.autopilot.wait ?? AUTOPILOT_WAIT;
  const timed = wait > 0;
  const t0 = state.changedAt || now;
  const name = (cid) => idx.crawlers.get(cid)?.name ?? cid;
  // in a fight the TV plays every roll and blow in slow motion: nothing new until it's shown
  const shown = state.encounter ? state.showUntil || 0 : 0;
  const act = (acts, ms, why) => ({ acts: Array.isArray(acts) ? acts : [acts], at: Math.max(t0 + ms, shown), why });
  const hold = (why, waitingOn = []) => ({ at: null, why, waitingOn });
  const present = presentOf(state);
  // a live campaign Crossroads always waits for the table to vote (never resolved behind their back)
  if (state.campaign?.crossroads && !state.campaign.crossroads.result) {
    const voters = present.filter(([, c]) => onPhone(c)).map(([cid]) => cid);
    if (!voters.length) {
      const def = (idx.campaign?.crossroads || []).find((x) => x.id === state.campaign.crossroads.id);
      return act({ type: 'campaign/crossroads-decide', option: def?.options?.[0]?.id, close: true }, PACE.step, 'Crossroads (no phones)');
    }
    const missing = voters.filter((cid) => !state.campaign.crossroads.votes?.[cid]);
    return hold(missing.length ? `Crossroads: waiting for ${missing.map(name).join(', ')} to vote` : 'Crossroads: tied — waiting for GM ruling', missing);
  }
  if (aiGm) {
    const aiRoll = (state.rolls || []).find((r) => r.status === 'done' && r.decided && r.aiPlan && !aiHandledRolls?.has(r.id));
    if (aiRoll) return hold(`AI GM is narrating ${name(aiRoll.crawlerId)}’s roll`);
  }
  const enc = state.encounter;
  // Moves that wait on a player: done at their deadline unless something else comes first.
  const waits = [];
  const earliest = () => (waits.length ? waits.reduce((a, b) => (b.at < a.at ? b : a)) : null);
  const roll = (r) => ({ type: 'roll-result', rollId: r.id, values: facesFor(r.expr, rng), physical: false });

  // ---- dice
  const gmRoll = state.rolls.find((r) => r.status === 'waiting' && !r.crawlerId);
  if (gmRoll) return act(roll(gmRoll), PACE.quick, `Rolling ${gmRoll.label}`);
  for (const r of state.rolls.filter((x) => x.status === 'waiting' && x.crawlerId)) {
    if (!onPhone(state.crawlers[r.crawlerId])) return act(roll(r), PACE.quick, `Rolling for ${name(r.crawlerId)} (${state.crawlers[r.crawlerId]?.away ? 'stepped away' : '🤝 companion'})`);
    if (timed) waits.push({ acts: [roll(r)], at: Math.max(t0 + PACE.quick, (r.at || t0) + wait), why: `Waiting for ${name(r.crawlerId)} to roll: ${r.label}`, waitingOn: [r.crawlerId] });
  }

  // ---- results
  // a player's own roll, or a hit on them, gets time to sink in; the companions' and mobs' rolls
  // among themselves move briskly (in a playtest they were most of a round's waiting)
  const players = (r) => onPhone(state.crawlers[r.crawlerId]) || (String(r.targetId || '').startsWith('c:') && onPhone(state.crawlers[r.targetId.slice(2)]));
  // In a fight a blow plays out whole (hit, damage, applied) before the next roll is settled: a
  // playtest's TV showed one crawler's miss, then the monster falling to the damage another had
  // already rolled, as if the miss had killed it. So a damage roll goes first, and while one is
  // still on a player's phone the other results wait for it.
  const blows = enc ? state.rolls.filter((x) => x.purpose === 'damage' && !x.decided && (x.status === 'done' || x.status === 'waiting')) : [];
  const blowWaiting = blows.some((x) => x.status === 'waiting');
  const settle = state.rolls.filter((x) => x.status === 'done' && !x.decided && (!enc || !blows.length || x.purpose === 'damage'));
  for (const r of blows.length ? settle.sort((a, b) => (a.purpose === 'damage' ? 0 : 1) - (b.purpose === 'damage' ? 0 : 1)) : settle) {
    const decide = players(r) ? PACE.decide : PACE.brisk;
    if (r.purpose === 'intervene') continue;
    if (r.purpose === 'damage') {
      const p = damagePreview(state, idx, r);
      return act({ type: 'apply-damage', rollId: r.id, amount: p?.loss ?? r.total }, decide, `${r.label}: ${p?.loss ?? r.total}`);
    }
    if (D20_PURPOSES.has(r.purpose) && hasD20(r.expr)) {
      if (r.window) {
        if (r.intervening) continue;
        // a companion's miss closes straight away: holding every phone for an Intervene on it was
        // dead time in a playtest
        const helpers = onPhone(state.crawlers[r.crawlerId]) || !r.crawlerId ? present.filter(([cid, c]) => cid !== r.crawlerId && onPhone(c) && c.hp > 0 && (!enc || c.actions > 0)) : [];
        return act({ type: 'close-roll', rollId: r.id }, helpers.length ? PACE.help : PACE.quick, helpers.length ? 'Giving the others a moment to Intervene' : `Closing ${r.label}`);
      }
      if (!r.announced) {
        const degree = r.degree || degreeOf(r.total, Number.isFinite(r.difficulty) ? r.difficulty : difficultyFor('stat', state.clock.floor, 0, idx.rules.difficultyBase), r.result?.natural, idx.rules);
        const c = r.crawlerId && state.crawlers[r.crawlerId];
        const canFavor = onPhone(c) && !r.rerolled && r.result?.natural !== 'min' && c.favor > 0 && !isSuccess(degree);
        return act({ type: 'announce-roll', rollId: r.id, degree }, canFavor ? PACE.favor : decide, canFavor ? `${name(r.crawlerId)} can still spend AI Favor to reroll` : `Announcing ${r.label}`);
      }
      continue;
    }
    return act({ type: 'dismiss-roll', rollId: r.id }, decide, `Noting ${r.label}`);
  }

  // a blow's damage is still on a player's phone: nothing else starts until it lands
  if (blowWaiting) {
    const who = blows.find((x) => x.status === 'waiting');
    return earliest() || hold(`Waiting for ${name(who.crawlerId)} to roll damage`, who.crawlerId ? [who.crawlerId] : []);
  }

  // ---- moves and actions from the phones
  if (Object.keys(state.proposals || {}).length) return act({ type: 'accept-move' }, PACE.quick, 'Accepting moves');
  // In a fight's act step everyone picks first (the players, then the companions), and only then
  // do the picks play out, quickest (DEX) first: a companion never goes before a player has chosen.
  const pass = enc && (enc.phase === 'act' || enc.phase === 'surprise') ? actPass(state, idx, present) : null;
  const held = (q) => !!pass && !pass.ready && q.inFight;
  const pending = state.queue.filter((x) => x.status === 'pending' && !held(x));
  if (pass) pending.sort((a, b) => quickness(idx, b.crawlerId) - quickness(idx, a.crawlerId));
  for (const q of pending) {
    const a = q.action;
    if (a.kind === 'attack') {
      if (!enc || enc.phase === 'act' || enc.phase === 'surprise') return act({ type: 'resolve-queue', queueId: q.id }, PACE.quick, `${name(q.crawlerId)}: ${q.summary}`);
      continue;
    }
    if (a.kind === 'other' && aiGm) {
      return hold(`AI GM is judging ${name(q.crawlerId)}’s move`);
    }
    if (a.kind === 'other' && a.roll) {
      // the player said what they'd roll for it: ask for that roll; how it went settles the action
      const what = a.roll.skill || STAT_NAMES[a.roll.stat] || a.roll.stat;
      const rq = rollRequest(state, idx, q.crawlerId, { ...a.roll, label: `${what}: ${a.text}`.slice(0, 90), difficulty: a.roll.skill ? 'skill' : undefined }, null, rng);
      if (rq) return act({ ...rq, queueId: q.id }, PACE.quick, `${name(q.crawlerId)}: ${q.summary}`);
    }
    const item = a.kind === 'item' ? idx.items.get(a.itemId) : null;
    if (item?.use) return act({ type: 'use-item', queueId: q.id }, PACE.quick, `${name(q.crawlerId)}: ${q.summary}`);
    return act({ type: 'finish-queue', queueId: q.id, consume: item?.kind === 'consumable', note: 'autopilot: the table plays it out' }, PACE.step, `${name(q.crawlerId)}: ${q.summary} (the table plays it out)`);
  }
  const busy = state.rolls.some((r) => r.status === 'waiting' || (r.status === 'done' && !r.decided)) || state.queue.some((q) => q.status === 'rolling' || (q.status === 'pending' && !held(q)));

  // ---- the fight (and story steps marked to happen during it)
  if (enc) {
    if (!narrating && !busy) {
      const mid = duringFight(state, idx, { t0, now, act, hold, present, voice, rng });
      if (mid) return mid;
    }
    const move = fightMove(state, idx, { t0, now, wait, timed, rng, busy, act, hold, waits, present, pass });
    if (move) return move;
    return earliest() || hold('Waiting on the players');
  }
  if (waits.length) return earliest();
  if (busy) return hold('Waiting on the rolls');

  // ---- a chase: everyone runs its route on the map, leg by leg (chase.js)
  const g = gridOf(idx.scenes.get(state.sceneId));
  // a step that's about to start a fight ends the chase: whoever fell behind catches up first
  const guide = g && idx.scenes.get(state.sceneId)?.grid?.chase ? sceneGuide(state, idx, state.sceneId) : null;
  const beatNow = guide?.current ? idx.scenes.get(state.sceneId).beats[guide.current.index] : null;
  const fightNext = !!(beatNow && resolveBeat(state, idx, state.sceneId, beatNow).d?.fight);
  const run = g ? chaseMove(state, idx, g, { fightNext }) : null;
  if (run) return act(run.action, PACE.walk, run.why);

  // ---- companions keep up with the party on the battle map (not mid-chase: they run it too)
  const follow = state.chase ? null : followMove(state, idx);
  if (follow) return act(follow, PACE.quick, '🤝 The companions catch up');

  // ---- resting, and keeping the action moving
  const rest = restMove(state, idx, { act, hold, rng });
  if (rest) return rest;
  // (not while the veteran is already showing them where to go)
  const nd = !narrating && !state.veteran?.lead && nudgeDue(state, idx, now);
  if (nd && (nd.nudge.text || nd.nudge.npcId)) return act({ type: 'nudge', ...nd.nudge }, PACE.step, `Nudging the party: ${nd.why}`);

  // ---- the scene's checklist
  if (narrating && !state.prompt?.continued) return hold('The narrator is reading');
  return sceneMove(state, idx, { t0, now, act, hold, present, voice, rng, wait });
}

/** Companion tokens more than two cells from every player's token move up beside the nearest one. */
function followMove(state, idx) {
  const scene = idx.scenes.get(state.sceneId);
  const g = gridOf(scene);
  if (!g) return null;
  const board = state.board?.[boardKey(idx, state.sceneId)];
  if (!board) return null;
  // the story put a player somewhere (the rigger across the bridge): the companions stay where
  // they are until that player walks off on their own
  const staged = state.staging?.sceneId === state.sceneId ? state.staging.cells || {} : {};
  if (Object.entries(staged).some(([id, c]) => id.startsWith('c:') && onPhone(state.crawlers[id.slice(2)] || {}) && board[id]?.col === c.col && board[id]?.row === c.row)) return null;
  const moves = followMoves(state, board, { neighbors: (c) => neighbors(g, c), distance: (a, b) => distance(g, a, b) });
  return moves.length ? moves.map((m) => ({ type: 'move-token', sceneId: state.sceneId, tokenId: crawlerTarget(m.crawlerId), col: m.cell.col, row: m.cell.row })) : null;
}

/** A scene step with auto.duringFight { round, phase } plays while its scene's fight runs. */
function duringFight(state, idx, ctx) {
  const enc = state.encounter;
  const g = sceneGuide(state, idx, state.sceneId);
  const beat = g?.current && idx.scenes.get(state.sceneId).beats[g.current.index];
  const when = beat?.auto?.duringFight;
  if (!when || enc.sceneId !== state.sceneId) return null;
  const up = state.prompt && state.prompt.sceneId === state.sceneId && state.prompt.index === g.current.index;
  if (!up && (enc.round < (when.round || 1) || enc.phase !== (when.phase || 'act'))) return null;
  const move = sceneMove(state, idx, ctx);
  return move && (move.narrate || move.acts?.length) ? move : null;
}

// ------------------------------------------------------------------ fights
/**
 * Where the crawlers' step stands: `choosing` (players yet to pick this pass), `bots` (companions
 * yet to pick), `ready` (every pick is in: play them out) and `spent` (nobody has an action left).
 * A pick is a queued action (attack, item, anything else); a Move happens on the spot and doesn't
 * end a player's pick.
 */
export function actPass(state, idx, present = presentOf(state)) {
  const enc = state.encounter;
  const n = enc?.pass ?? 0;
  const can = present.filter(([, c]) => c.hp > 0 && c.actions > 0);
  const fresh = can.filter(([cid]) => (enc?.picked?.[cid] ?? -1) !== n);
  return {
    choosing: fresh.filter(([, c]) => onPhone(c)).map(([cid]) => cid),
    bots: fresh.filter(([, c]) => !onPhone(c)).map(([cid]) => cid),
    ready: !fresh.length,
    spent: !can.length,
  };
}

/** How quick a crawler is: their Dexterity (the party acts in any order, the book says; quickest first keeps it fair). */
export function quickness(idx, cid) {
  const d = idx.crawlers.get(cid)?.stats?.dex;
  return Number(d?.enhanced ?? d?.unenhanced ?? d) || 0;
}

function fightMove(state, idx, { t0, wait, timed, rng, busy, act, hold, waits, present, pass }) {
  const enc = state.encounter;
  const name = (cid) => idx.crawlers.get(cid)?.name ?? cid;
  const standing = present.filter(([, c]) => c.hp > 0);
  if (!standing.length) return { stop: 'Every crawler is down. The GM decides what happens next.', why: 'Every crawler is down' };
  const g = fightGuide(state, idx, t0);
  const mobs = Object.values(enc.monsters).filter((m) => !m.down && !m.hidden);

  // the adventure's own prompts that do something, and Regeneration
  const played = new Set((enc.ticked || []).map((k) => k.replace(/:r\d+$/, '')));
  for (const it of g.items) {
    if (!it.key || (!it.do && !it.say && !it.walk)) continue;
    // a "from round N" moment comes round every round for the GM; the players hear it once
    if (/:r\d+$/.test(it.key) && played.has(it.key.replace(/:r\d+$/, ''))) continue;
    // tick first: the prompt's own action may end the fight
    const acts = [{ type: 'fight-tick', key: it.key }];
    // what the adventure says mid-fight stays on a card until everyone has read it
    if (it.say) acts.push(anyPhone(present) ? { type: 'prompt', sceneId: enc.sceneId, index: `say:${it.key}`, title: it.sayTitle || 'The System', text: it.say, tone: 'system' } : { type: 'announce', title: it.sayTitle || '', text: it.say });
    // stage directions first (everyone falls back over the bridge), then what the moment does
    if (it.walk) acts.push(...walkActs(state, idx, enc.sceneId, it.walk));
    if (it.do) acts.push(...doActions(it.do, state, idx, { sceneId: enc.sceneId, ids: it.do.targetId?.startsWith('c:') ? [it.do.targetId.slice(2)] : null }));
    return act(acts, PACE.step, it.do?.endFight ? 'The fight is over' : 'Playing the adventure’s fight moment');
  }
  if (Object.keys(enc.monsters).length && !mobs.length && !busy) {
    // the fight's over: a card with how it went, for everyone to take in before the story moves on
    const r = fightRecap(state, idx);
    return act([{ type: 'encounter-end' }, ...(r && anyPhone(present) ? [{ type: 'prompt', sceneId: enc.sceneId, index: 'fight-over', title: r.title, text: r.text, tone: r.tone, clip: r.clip }] : [])], PACE.read, 'Every mob is down: ending the fight');
  }
  // a card from the fight (a round's recap, something the adventure says) stays until every
  // phone is ready; after a recap, the next round starts
  const p = state.prompt;
  if (p && typeof p.index === 'string' && p.index !== 'break') {
    if (!p.continued) return hold(`“${p.title}”: waiting for everyone to tap Ready`, readyState(state, p).waiting);
    return act([{ type: 'prompt-clear' }, ...(p.index.startsWith('recap:') ? [{ type: 'phase-next' }] : [])], PACE.quick, p.index.startsWith('recap:') ? `Round ${enc.round + 1}` : 'On with the fight');
  }

  switch (enc.phase) {
    case 'surprise':
    case 'act': {
      if (busy) return null;
      if (pass.spent) return act({ type: 'phase-next' }, PACE.step, 'Everyone has acted');
      // every pick has played out: whoever still has an action picks again
      if (pass.ready) return act({ type: 'next-pass' }, PACE.quick, 'Next pick for whoever has an action left');
      // the players pick first; a companion (no phone, or the player stepped away) picks once they all have
      const left = pass.choosing;
      if (!left.length) {
        const { action, why } = companionAction(state, idx, pass.bots[0], rng);
        return act(action, PACE.quick, `🤝 ${why}`);
      }
      if (!timed) return hold(`Waiting for ${list(left.map(name))} to pick (or tap ✓ Done this round)`, left);
      // out of time: they're done for the round, and the others go on
      waits.push({ acts: left.map((cid) => ({ type: 'pass', crawlerId: cid })), at: t0 + wait, why: `Waiting for ${list(left.map(name))} to pick (or the round moves on)`, waitingOn: left });
      return null;
    }
    case 'declare': {
      // mobs that only close in this round (nobody in reach yet) all step up together, in one beat:
      // a dozen of them one at a time kept the table waiting a minute before anything happened.
      // A mob that swings still gets its own beat (who ➜ whom), after the movers.
      const movers = [];
      let plan0 = state;
      for (const m of mobs) {
        const def = idx.monsters.get(m.monsterId) || {};
        // a mob swings once a round; a boss swings once and also uses each once-a-round special
        // (perRound), e.g. a barrel thrown every round on top of the punch
        const specials = (def.attacks || []).reduce((n, a) => n + (Number(a.perRound) || 0), 0);
        const want = def.boss ? 1 + specials : 1;
        // one declaration is one action, even when an area attack hits several crawlers
        const mine = [...new Map(enc.attacks.filter((a) => a.attackerId === m.id).map((a) => [a.group || a.id, a])).values()];
        if (mine.length >= want || !def.attacks?.length) continue;
        const used = (i) => mine.filter((x) => x.attackName === def.attacks[i].name).length;
        const regularUsed = mine.filter((x) => !def.attacks.find((a) => a.name === x.attackName)?.perRound).length;
        // an attack with perRound is used at most that often; a boss's plain attacks once in all
        const usable = def.attacks.map((a, i) => i).filter((i) => (def.attacks[i].perRound ? used(i) < def.attacks[i].perRound : !def.boss || regularUsed < 1));
        if (!usable.length) continue;
        const map = fightMap(plan0, idx);
        if (!map || !map.board[m.id]) {
          if (movers.length) break;
          // no battle map: no distances, every mob can swing
          const ai = usable[rng(usable.length) - 1];
          const atk = def.attacks[ai];
          const targets = chooseTargets(state, idx, m, mine.map((a) => a.targetId), rng);
          if (!targets.length) continue;
          const targetIds = atk.area ? targets.all : [targets[0]];
          return act({ type: 'declare', attackerId: m.id, attack: ai, targetIds, adv: null }, PACE.land, `${m.name}: ${atk.name} → ${targetIds.map((t) => name(t.slice(2))).join(', ')}`);
        }
        // On the map (the book's distances, range.js): it moves up (once a round) and swings only
        // if it ends up in range. An attack that can reach someone this round first.
        const plan = mobPlan(plan0, idx, map, m, def, usable, mine.map((a) => a.targetId), rng);
        if (!plan) continue;
        const acts = [];
        if (plan.move) acts.push({ type: 'mob-move', attackerId: m.id, col: plan.move.col, row: plan.move.row, toward: plan.targetId });
        if (plan.inRange) {
          if (movers.length) break; // the movers first, then this one's swing on its own
          const atk = def.attacks[plan.attack];
          const targetIds = atk.area ? plan.area : [plan.targetId];
          acts.push({ type: 'declare', attackerId: m.id, attack: plan.attack, targetIds, adv: null });
          return act(acts, PACE.land, `${m.name}: ${plan.move ? 'closes in, ' : ''}${atk.name} → ${targetIds.map((t) => name(t.slice(2))).join(', ')}`);
        }
        if (acts.length) {
          movers.push({ m, acts, plan });
          // the next mob plans around where this one ends up (no two on one cell)
          const key = boardKey(idx, enc.sceneId);
          plan0 = { ...plan0, board: { ...plan0.board, [key]: { ...plan0.board[key], [m.id]: plan.move } } };
        }
      }
      if (movers.length === 1) {
        const { m, acts, plan } = movers[0];
        return act(acts, PACE.land, `${m.name} closes in on ${name(plan.targetId.slice(2))} (${plan.left} ft to go)`);
      }
      if (movers.length) return act(movers.flatMap((x) => x.acts), PACE.land, `${list(movers.map((x) => x.m.name))} close in`);
      return act({ type: 'phase-next' }, PACE.step, 'Every mob has its attack');
    }
    case 'react': {
      const open = enc.attacks.filter((a) => a.status === 'declared');
      for (const a of open) {
        const cid = a.targetId.slice(2);
        const c = state.crawlers[cid];
        if (c && !onPhone(c)) {
          const atk = idx.monsters.get(enc.monsters[a.attackerId]?.monsterId)?.attacks?.[a.attack] || {};
          const evade = companionEvades(state, idx, cid, { free: a.free, damage: atk.damage });
          return act({ type: evade ? 'evade' : 'take-hit', incomingId: a.id }, PACE.quick, `🤝 ${name(cid)} ${evade ? 'tries to Evade' : 'takes the hit'}`);
        }
      }
      if (open.length) {
        const who = [...new Set(open.map((a) => a.targetId.slice(2)))];
        if (!timed) return hold(`Waiting for ${list(who.map(name))} to Evade or take the hit`, who);
        waits.push({ acts: open.map((a) => ({ type: 'take-hit', incomingId: a.id })), at: (enc.phaseAt || t0) + wait, why: `Waiting for ${list(who.map(name))} to Evade or take the hit`, waitingOn: who });
        return null;
      }
      if (busy || enc.attacks.some((a) => a.status === 'evading')) return null;
      return act({ type: 'phase-next' }, PACE.step, 'Everyone has answered');
    }
    case 'resolve': {
      const hit = enc.attacks.find((a) => a.status === 'hit');
      if (hit) return act({ type: 'mob-damage', incomingId: hit.id }, PACE.land, `${hit.attackName}: rolling damage`);
      if (busy || enc.attacks.some((a) => a.status === 'rolling')) return null;
      return act({ type: 'phase-next' }, PACE.step, 'All damage is in');
    }
    case 'cleanup': {
      const ticked = new Set(enc.ticked || []);
      const targets = [...present.map(([cid, c]) => [crawlerTarget(cid), c.effects]), ...mobs.map((m) => [m.id, m.effects])];
      for (const [tid, effects] of targets) {
        for (const e of effects) {
          const key = `dot:${tid.startsWith('c:') ? tid.slice(2) : tid}:${e.id}:${enc.round}`;
          if (e.roundDamage && !ticked.has(key)) return act([{ type: 'effect-damage', targetId: tid, effectId: e.id }, { type: 'fight-tick', key }], PACE.quick, `${e.name} deals damage`);
        }
      }
      if (busy) return null;
      // end of the round: what happened, on the TV and phones, until everyone's ready for the next
      const r = anyPhone(present) && roundRecap(state, idx, enc.round);
      if (r) return act({ type: 'prompt', sceneId: enc.sceneId, index: `recap:${enc.round}`, title: r.title, text: r.text, tone: r.tone, clip: r.clip }, PACE.land, 'Round recap');
      return act({ type: 'phase-next' }, PACE.step, `Round ${enc.round + 1}`);
    }
    default:
      return act({ type: 'phase-next' }, PACE.step, 'Next step');
  }
}

/**
 * Where a mob moves first so attack `ai` reaches `targetId` this round (the GM console's attack
 * buttons close in on their own), or null when it's already in reach, has moved, or isn't on a map.
 */
export function closeIn(state, idx, mobId, targetId, ai) {
  const enc = state.encounter;
  const m = enc?.monsters[mobId];
  const map = m && fightMap(state, idx);
  if (!map || !map.board[mobId] || !map.board[targetId] || enc.moved?.[mobId] === enc.round) return null;
  const def = idx.monsters.get(m.monsterId);
  const atk = def?.attacks?.[ai];
  if (!atk || (atk.area && !atk.blast)) return null;
  const reach = attackRange(atk);
  if (inRange(map.g, map.board[mobId], map.board[targetId], reach)) return null;
  const go = approach(map.g, map.board[mobId], map.board[targetId], reach, mobReachFt(def), sidesFor(map.board, mobId, map.gone));
  return go?.ft ? go.cell : null;
}

/** The fight's battle map, for distances: { g, board, gone } or null. */
function fightMap(state, idx) {
  const enc = state.encounter;
  const g = gridOf(idx.scenes.get(enc?.sceneId));
  if (!g) return null;
  const board = state.board?.[boardKey(idx, enc.sceneId)];
  if (!board) return null;
  return { g, board, gone: new Set(Object.values(enc.monsters).filter((m) => m.down).map((m) => m.id)) };
}

/**
 * A mob's turn on the map: which attack, at whom, and where it moves first. Prefers an attack that
 * reaches someone this round (after its move, if it hasn't moved yet); otherwise it closes in on
 * its target with its longest-reaching attack. Null when it has moved and still can't reach anyone.
 * Returns { attack, targetId, move: cell|null, inRange, left (ft still to go), area: [targetIds] }.
 */
export function mobPlan(state, idx, map, m, def, usable, already = [], rng = secureRandomInt) {
  const enc = state.encounter;
  const { g, board } = map;
  const from = board[m.id];
  const canMove = enc.moved?.[m.id] !== enc.round;
  const budget = canMove ? mobReachFt(def) : 0;
  const sides = sidesFor(board, m.id, map.gone);
  const spots = [...reachable(g, from, budget, sides).values()];
  const live = Object.entries(state.crawlers).filter(([, c]) => !c.absent && c.hp > 0).map(([cid]) => crawlerTarget(cid)).filter((t) => board[t]);
  // a target this attack reaches this round, and the least movement to do it
  const reachWith = (ai, tid) => {
    const atk = def.attacks[ai];
    if (atk.area && !atk.blast) return { cell: from, ft: 0 };
    const reach = attackRange(atk);
    let best = null;
    for (const x of spots) if (inRange(g, x.cell, board[tid], reach) && (!best || x.ft < best.ft)) best = x;
    return best;
  };
  const options = [];
  for (const ai of usable) for (const tid of live) { const at = reachWith(ai, tid); if (at) options.push({ ai, tid, at }); }
  if (options.length) {
    // who: chooseTargets' order (marked, spread out, closest) among those it can reach
    const picked = chooseTargets(state, idx, m, already, rng, new Set(options.map((o) => o.tid)));
    const tid = picked[0] || options[0].tid;
    const mineOpts = options.filter((o) => o.tid === tid);
    const o = mineOpts[rng(mineOpts.length) - 1] || mineOpts[0];
    const atk = def.attacks[o.ai];
    // a blast: the one it's aimed at first (the throw is measured to them), then whoever is near them
    const area = atk.area ? (atk.blast ? [tid, ...live.filter((t) => t !== tid && inRange(g, board[tid], board[t], Number(atk.blast)))] : live) : [tid];
    return { attack: o.ai, targetId: tid, move: o.at.ft ? o.at.cell : null, inRange: true, left: 0, area };
  }
  if (!canMove || !live.length) return null;
  // nobody in reach this round: close in on its target with its longest reach
  const ai = usable.reduce((a, b) => (attackRange(def.attacks[b]) > attackRange(def.attacks[a]) ? b : a));
  const tid = chooseTargets(state, idx, m, already, rng)[0];
  if (!tid || !board[tid]) return null;
  const go = approach(g, from, board[tid], attackRange(def.attacks[ai]), budget, sides);
  if (!go.ft) return null;
  return { attack: ai, targetId: tid, move: go.cell, inRange: false, left: Math.max(0, feetBetween(g, go.cell, board[tid]) - attackRange(def.attacks[ai])), area: [] };
}

/**
 * Who a mob goes after (players and companions alike): anyone carrying an effect with a
 * fightWarning first (the "every mob goes after them" kind), then someone no mob has picked yet
 * this round, then the closest crawler on the board, someone it hasn't targeted yet this
 * round if it acts more than once, at random among equals. `.all` is every crawler it could hit.
 */
export function chooseTargets(state, idx, m, already = [], rng = secureRandomInt, only = null) {
  const enc = state.encounter;
  // anyone in the fight, companions included: they're in it too (`only`: those it can reach)
  let pool = presentOf(state).filter(([cid, c]) => c.hp > 0 && (!only || only.has(crawlerTarget(cid))));
  const all = pool.map(([cid]) => crawlerTarget(cid));
  const marked = pool.filter(([, c]) => c.effects.some((e) => idx.effects.get(e.effectId)?.fightWarning));
  if (marked.length) pool = marked;
  // spread out: someone no mob has picked yet this round first ("one on each crawler")
  const picked = new Set((enc.attacks || []).map((a) => a.targetId));
  const untouched = pool.filter(([cid]) => !picked.has(crawlerTarget(cid)));
  if (untouched.length) pool = untouched;
  const fresh = pool.filter(([cid]) => !already.includes(crawlerTarget(cid)));
  if (fresh.length) pool = fresh;
  const grid = gridOf(idx.scenes.get(enc.sceneId));
  const board = state.board?.[boardKey(idx, enc.sceneId)] || {};
  if (grid && board[m.id]) {
    const d = (cid) => (board[crawlerTarget(cid)] ? distance(grid, board[m.id], board[crawlerTarget(cid)]) : Infinity);
    const best = Math.min(...pool.map(([cid]) => d(cid)));
    if (Number.isFinite(best)) pool = pool.filter(([cid]) => d(cid) === best);
  }
  if (!pool.length) return Object.assign([], { all });
  const pick = pool[rng(pool.length) - 1];
  return Object.assign([crawlerTarget(pick[0])], { all });
}

// ------------------------------------------------------------------ scenes
/** The scene after `sceneId` under autopilot: scenes marked auto.skip (optional ones) are passed over. */
export function autopilotNext(idx, sceneId) {
  const seen = new Set();
  let id = nextSceneId(idx, sceneId);
  while (id && idx.scenes.get(id)?.auto?.skip && !seen.has(id)) { seen.add(id); id = nextSceneId(idx, id); }
  return id ? { id, title: idx.scenes.get(id).title } : null;
}

/**
 * A step's autopilot version: beat.auto, with auto.do in place of the GM's `do` if it has one, and
 * the matching auto.cases entry merged in (cases are picked by auto.score, e.g. the chase's Ground).
 */
/**
 * Has a player walked through one of the scene's exits? The first crawler on a phone standing on
 * an exit cell: { to, label, name }. Companions follow the players about, so they don't count.
 */
export function exitReached(state, idx, scene, exits) {
  const board = state.board?.[boardKey(idx, scene.id)] || {};
  for (const [cid, c] of presentOf(state)) {
    if (!onPhone(c) || c.hp <= 0) continue;
    const at = board[crawlerTarget(cid)];
    if (!at) continue;
    const e = exits.find((x) => x.cells.some((k) => k.col === at.col && k.row === at.row));
    if (e) return { to: e.to, label: e.label, name: idx.crawlers.get(cid)?.name ?? cid };
  }
  return null;
}

/** An achievement that goes out with its own card: the TV and table play the fanfare but skip the
 *  big pop-up, which drew the same achievement twice, one on top of the other. */
const carded = (acts) => acts.map((a) => (a.type === 'award-achievement' ? { ...a, carded: true } : a));

/**
 * The box-giving steps straight after step `i` (each picks its own crawlers), to go out with it:
 * [{ index, d, ids }]. Stops at the first step that's anything else.
 */
export function lootRun(state, idx, scene, i) {
  const out = [];
  for (let j = i + 1; j < scene.beats.length; j += 1) {
    if (state.beats?.[scene.id]?.includes?.(j)) continue;
    const { auto, d } = resolveBeat(state, idx, scene.id, scene.beats[j]);
    if (!d?.loot || !d.pick || auto.skip || auto.text || auto.ask || auto.roll) break;
    const ids = whoEarned(auto.who, state, idx);
    if (!ids) break;
    out.push({ index: j, d, ids });
  }
  return out;
}

/** One card for several boxes: who gets which, and the voice line of the box most of them got. */
export function lootCard(all, state, idx, present) {
  const names = (ids) => list(ids.map((cid) => idx.crawlers.get(cid)?.name ?? cid));
  const given = all.filter((x) => x.ids.length && idx.lootBoxes.get(x.d.loot));
  const most = given.reduce((a, b) => (b.ids.length > a.ids.length ? b : a), given[0] || all[0]);
  const everyone = present.every(([cid]) => given.some((x) => x.ids.includes(cid)));
  return {
    title: everyone ? '🎁 Loot boxes for everyone' : '🎁 Loot boxes',
    text: [...given.map((x) => `${names(x.ids)}: ${idx.lootBoxes.get(x.d.loot).name}`), 'Open yours in 🎒 You ▸ Gear on your phone: see what’s inside together before you move on.'].join('\n'),
    clip: most ? `loot-${most.d.loot}` : undefined,
  };
}

export function resolveBeat(state, idx, sceneId, beat) {
  let auto = beat.auto || {};
  let d = auto.do !== undefined ? auto.do : beat.do || null;
  if (Array.isArray(auto.cases)) {
    const best = scoreOf(state, sceneId, auto.score).best;
    const c = auto.cases.find((x) => x.ground === undefined || best >= x.ground) || {};
    const { ground, ...rest } = c;
    if (rest.do !== undefined) d = rest.do;
    auto = { ...auto, ...rest, cases: undefined };
  }
  return { auto, d };
}

export { scoreOf };

/** The party asked to rest (autopilot decides), or is resting (and may be ambushed). */
function restMove(state, idx, { act, hold, rng }) {
  const v = state.restVote;
  if (v?.status === 'gm') {
    const d = restDecision(state, idx, v.kind, rng);
    const acts = [{ type: 'rest-decide', approve: d.approve, say: d.say, npcId: d.npcId, line: d.line, plan: d.plan }];
    return act(acts, PACE.step, `Rest: ${d.why}`);
  }
  if (v?.status === 'voting') return hold('The party is voting on a rest', Object.keys(state.crawlers).filter((cid) => !v.votes[cid] && onPhone(state.crawlers[cid]) && !state.crawlers[cid].absent));
  const r = state.resting;
  if (!r) return null;
  if (r.plan && r.done >= r.plan.at) {
    const a = r.plan.encounterId
      ? { type: 'encounter-start', sceneId: state.sceneId, encounterId: r.plan.encounterId, restReason: 'Ambush!' }
      : { type: 'rest-interrupt', reason: 'Something’s coming! You pack up and move on before it finds you.' };
    return act(a, PACE.quick, r.plan.encounterId ? 'Ambush! The rest is over' : 'Something’s coming: the rest is cut short');
  }
  return hold(`Resting: hour ${r.done} of ${r.hours}`);
}

function sceneMove(state, idx, { t0, act, hold, present, voice, rng, wait = 0 }) {
  const scene = idx.scenes.get(state.sceneId);
  if (!scene) return { stop: 'There is no scene to run.', why: 'No scene' };
  const g = sceneGuide(state, idx, scene.id);
  const next = autopilotNext(idx, scene.id);
  const p = state.prompt;
  const phones = present.filter(([, c]) => c.claimedBy).map(([cid]) => cid);
  const everyone = present.map(([cid]) => cid);
  const name = (cid) => idx.crawlers.get(cid)?.name ?? cid;
  // Every phone taps Ready before a card moves on: nobody gets left behind mid-conversation.
  const rs = p ? readyState(state, p) : null;
  const notReady = rs ? rs.waiting : phones;
  // a card that isn't one of this scene's steps (how a fight went, or one the GM put up): it stays
  // until everyone's ready, then clears
  if (p && p.index !== 'break' && (p.index === null || typeof p.index === 'string')) {
    if (!p.continued) return hold(`“${p.title}”: waiting for everyone to tap Ready`, notReady);
    return act({ type: 'prompt-clear' }, PACE.quick, 'On we go');
  }
  // after a phone answers a question, a few seconds for someone to fix a wrong answer
  const grace = p?.answeredBy && p.answeredBy !== 'gm' && phones.length > 1 ? ANSWER_GRACE_MS : PACE.quick;

  // A scene whose map has a way out (a door, a passage): once its story is done the party is free
  // to look around, rest or open their boxes, and walks out when they're ready. The game doesn't
  // move them on by itself. (Not with nobody on a phone: then there's nobody to walk.)
  const exits = anyPhone(present) ? gridOf(scene)?.exits || [] : [];
  const explore = () => [
    { type: 'explore', sceneId: scene.id },
    { type: 'tv', mode: 'map' },
    { type: 'prompt', sceneId: scene.id, index: 'explore', title: 'Explore', tone: 'system', text: exploreText(scene, (id) => idx.scenes.get(id)?.title) },
  ];

  // the brain break between scenes
  if (p && p.sceneId === scene.id && p.index === 'break') {
    const go = [{ type: 'prompt-clear' }, { type: 'timer', clear: true }, ...(exits.length ? explore() : next ? [{ type: 'set-scene', sceneId: next.id }, { type: 'tv', mode: 'scene' }] : [])];
    if (p.continued) return act(go, PACE.quick, exits.length ? `Break over: explore ${scene.title}` : next ? `On to ${next.title}` : 'Break over');
    // the timer is a guide: the break ends when everyone's back and taps Ready, not when it runs out
    return hold(state.timer?.endsAt > t0 ? 'Brain break (it ends when everyone taps Ready)' : 'Brain break is over: waiting for everyone to tap Ready', notReady);
  }
  // the veteran's lines and leads come before the step they're about (veteran.js)
  const vet = !p && veteranMove(state, idx, g?.current ? g.current.index : g?.count ?? 0, { now: t0, t0, onPhone, rollRequest, rng });
  if (vet) return vet.acts ? { acts: vet.acts, at: vet.at, why: vet.why, ...(vet.waitingOn ? { waitingOn: vet.waitingOn } : {}) } : hold(vet.why, vet.waitingOn || []);
  if (!g?.current) {
    if (exits.length && state.exploring === scene.id) {
      const out = exitReached(state, idx, scene, exits);
      if (out) return act([{ type: 'set-scene', sceneId: out.to }, { type: 'tv', mode: 'scene' }], PACE.step, `${out.name} goes through ${out.label}: on to ${idx.scenes.get(out.to)?.title ?? out.to}`);
      return hold(`Exploring ${scene.title}: walk through ${list(exits.map((e) => e.label))} to go on`);
    }
    // no brain break when the next scene opens with a break of its own (the intermission): one is enough
    const opens = next && idx.scenes.get(next.id)?.beats?.[0]?.do;
    const breakMinutes = opens?.timer && !opens.race ? 0 : g.breakMinutes;
    if (exits.length && !breakMinutes) return act(explore(), PACE.step, `${scene.title} is done: explore, then walk out when ready`);
    if (!next && !exits.length) return hold('The end of the adventure 🎉');
    if (breakMinutes) {
      return act([
        { type: 'timer', minutes: breakMinutes, label: 'Brain break' },
        { type: 'prompt', sceneId: scene.id, index: 'break', title: 'Brain break', text: `${breakMinutes} minutes. Stretch, grab a snack, heal up and check your gear. ${exits.length ? 'Then you’re free to look around before you move on.' : `Next: ${next.title}.`} Everyone taps ✓ I’m ready when they’re back.` },
      ], PACE.step, `${scene.title} is done: ${breakMinutes}-minute break`);
    }
    return act([{ type: 'set-scene', sceneId: next.id }, { type: 'tv', mode: 'scene' }], PACE.step, `On to ${next.title}`);
  }

  const i = g.current.index;
  const beat = scene.beats[i];
  const { auto, d } = resolveBeat(state, idx, scene.id, beat);
  const tick = { type: 'beat', sceneId: scene.id, index: i };
  const at = lingerAfter(state, idx, scene, i, t0, anyPhone(present));
  // everyone tapped Ready on the break's card: they're back, so its timer goes off the TV
  const prevDo = i > 0 ? scene.beats[i - 1].do : null;
  if (prevDo?.timer && !prevDo.race && state.timer && anyPhone(present) && !(p && p.sceneId === scene.id && p.index === i)) return act({ type: 'timer', clear: true }, PACE.quick, 'Everyone’s back: the break is over');
  const mine = p && p.sceneId === scene.id && p.index === i;
  const step = `Step ${i + 1} of ${g.count}`;
  const card = (extra = {}) => ({ type: 'prompt', sceneId: scene.id, index: i, title: auto.title || scene.title, text: auto.text || '', question: auto.ask || null, awaitRolls: !!auto.roll, awaitAfter: !!(auto.damage || auto.reveal || auto.showScore), ...extra });
  const timed = (acts, why) => ({ acts, at, why });
  const done = () => act([{ type: 'prompt-clear' }, tick], PACE.quick, `${step}: done`);

  if (auto.skip) return act(tick, PACE.quick, `${step}: GM housekeeping, skipped`);
  // stage directions (auto.walk): tokens go where the story puts them as the step comes up, or
  // once its question has picked who goes (the riggers cross the bridge)
  const walkLater = walkNeedsAnswer(auto.walk);
  const walkNow = auto.walk && !walkLater && !mine ? walkActs(state, idx, scene.id, auto.walk, null, i) : [];
  if (d?.crossroads && state.campaign) {
    const cr = state.campaign.crossroads;
    if (!cr || cr.id !== d.crossroads) {
      return act({ type: 'campaign/crossroads-open', crossroadsId: d.crossroads, sceneId: scene.id, beatIndex: i }, PACE.step, `${step}: Crossroads`);
    }
    const voters = present.filter(([, c]) => onPhone(c)).map(([cid]) => cid);
    const missing = voters.filter((cid) => !cr.votes?.[cid]);
    return hold(`Crossroads: waiting for ${missing.map(name).join(', ') || 'the GM'} to vote`, missing);
  }
  if (d?.roam) {
    // free roam (roam.js): the story stops waiting on Ready; everyone moves and searches on their
    // own until they all reach the gate, someone says "Let's move on" (and the time to finish up
    // runs out), or the window's time is up
    const r = state.roam;
    const players = present.filter(([, c]) => onPhone(c) && c.hp > 0).map(([cid]) => cid);
    if (!(r && r.sceneId === scene.id && r.index === i)) {
      if (!players.length) return act(tick, PACE.quick, `${step}: free roam, with nobody on a phone to roam (skipped)`);
      const roam = { type: 'roam', sceneId: scene.id, index: i, title: auto.title || d.roam.title || 'Free roam', text: auto.text || d.roam.text || '', gate: d.roam.gate || [], label: d.roam.label || '', minutes: Number(d.roam.minutes) || 0 };
      return timed([...walkNow, roam, { type: 'tv', mode: 'map' }], `${step}: free roam`);
    }
    const due = roamDue(state, gridOf(scene), state.board?.[boardKey(idx, scene.id)] || {}, players, t0);
    const why = { gate: `everyone made it to ${r.label || 'the gate'}`, leave: 'time to move on', time: 'free roam time is up', nobody: 'nobody left on a phone' }[due.end] || '';
    const end = { acts: [{ type: 'roam-end', why }], at: Math.max(t0 + PACE.quick, due.at || 0), why: `${step}: free roam over: ${why}` };
    if (due.end && due.at <= t0) return end;
    if (due.at) return { ...end, why: `Free roam: ${due.end === 'leave' ? 'moving on soon (someone’s ready)' : 'until the time runs out'}` };
    return hold(`Free roam: everyone explores${r.gate.length ? `, then meets at ${r.label || 'the gate'}` : ', then taps Let’s move on'}`);
  }
  if (d?.approach) {
    // an NPC walks up to the party on the map, a cell at a time (the TV shows it); the step is done
    // once they're side by side, whoever closed the gap (players can walk over to them too)
    const who = idx.npcs.get(d.approach)?.name ?? 'Someone';
    const gap = approachGap(state, idx, scene.id, d.approach);
    // `gap` is only for the loop guard: each step closer is a new move, a step that gets nowhere isn't
    if (gap > 1) return act({ type: 'npc-walk', sceneId: scene.id, npcId: d.approach, ...(gap === Infinity ? {} : { gap }) }, gap === Infinity ? PACE.step : PACE.walk, `${step}: ${who} ${gap === Infinity ? 'appears' : 'walks up to the party'}`);
    return act(tick, PACE.quick, `${step}: ${who} is with the party`);
  }
  if (d?.narrate) {
    const ids = (Array.isArray(d.narrate) ? d.narrate : (scene.readAloud || []).map((_, n) => n)).filter((n) => scene.readAloud?.[n]);
    const paras = ids.map((n) => scene.readAloud[n]);
    // already read (the GM narrated it earlier from the Read aloud box): nothing to read twice
    if (!mine && readAloudPlan(state, idx, scene.id).stepRead(beat)) return act(tick, PACE.quick, `${step}: already read aloud`);
    // the read-aloud goes on the card (with the narrator's voice, if there is one) for everyone to take in
    const readCard = card({ title: scene.title, text: paras.join('\n\n') || auto.text || '', question: null, awaitRolls: false, awaitAfter: false, tone: 'narrator' });
    const noted = ids.length ? [{ type: 'read-aloud', sceneId: scene.id, paras: ids }] : [];
    if (!mine && voice && paras.length) return { narrate: { sceneId: scene.id, paras: ids }, acts: [...walkNow, readCard, ...noted], at, why: `${step}: reading aloud` };
    if (!mine) return timed([...walkNow, readCard, ...noted], `${step}: read-aloud card`);
    return p.continued ? done() : hold('Waiting for the table to be ready', notReady);
  }
  if (d && (d.pick && (d.achievement || d.loot))) {
    const known = whoEarned(auto.who, state, idx);
    const reward = d.achievement ? idx.achievements.get(d.achievement)?.title : idx.lootBoxes.get(d.loot)?.name;
    if (known) {
      if (mine) return p.continued ? done() : hold('Waiting for everyone to tap Ready', notReady);
      // boxes handed out in steps back to back (the killers' box, then everyone else's) go out
      // together on one card with one voice line: two cards sounded like getting a box twice
      const more = d.loot ? lootRun(state, idx, scene, i) : [];
      if (more.length) {
        const all = [{ d, ids: known }, ...more];
        const acts = all.flatMap((x) => doActions({ ...x.d, pick: false }, state, idx, { sceneId: scene.id, ids: x.ids }));
        const ticks = more.map((x) => ({ type: 'beat', sceneId: scene.id, index: x.index }));
        const m = lootCard(all, state, idx, present);
        return timed(anyPhone(present) ? [...acts, ...ticks, card({ title: m.title, text: m.text, question: null, awaitRolls: false, awaitAfter: false, tone: 'reward', clip: m.clip })] : [...acts, ...ticks, tick], `${step}: ${all.map((x) => `${idx.lootBoxes.get(x.d.loot)?.name} → ${x.ids.map(name).join(', ') || 'nobody'}`).join('; ')}`);
      }
      const m = momentCard(d, state, idx, known);
      const acts = doActions({ ...d, pick: false }, state, idx, { sceneId: scene.id, ids: known });
      return timed(m && anyPhone(present) ? [...carded(acts), card({ title: m.title, text: m.text, question: null, awaitRolls: false, awaitAfter: false, tone: m.tone, clip: m.clip })] : [...acts, tick], `${step}: ${reward} → ${known.map(name).join(', ') || 'nobody'}`);
    }
    if (!mine) return timed([card({ title: reward || scene.title, question: auto.ask || `Who earned ${reward}?`, awaitRolls: false, awaitAfter: false })], `${step}: asking who earned ${reward}`);
    if (!p.answer) return hold(`Waiting for a phone to say who earned ${reward}`, phones);
    if (!p.after) {
      // the reward goes out, and the card says who got it; then everyone taps Ready
      const m = momentCard(d, state, idx, p.answer);
      return act([...carded(doActions({ ...d, pick: false }, state, idx, { sceneId: scene.id, ids: p.answer })), { type: 'prompt-set', after: true, reveal: m ? `${m.title}\n${m.text}` : '' }], grace, `${step}: ${reward}`);
    }
    return p.continued ? done() : hold('Waiting for everyone to tap Ready', notReady);
  }
  // a card that leads into a fight ("…and the horde is on you!"): the card first, read and Ready'd
  // by everyone, then the fight, with the step ticked so it never comes round again. (Starting both
  // at once left the card over the fight, and a fight picked by a case didn't tick the step, so it
  // ran again: the same card, the same fight.)
  const fightAfter = !!d?.fight && !!(auto.text || auto.roll || auto.ask);
  const pre = [...walkNow, ...(d && !fightAfter ? doActions(d, state, idx, { sceneId: scene.id, ids: null }) : [])];
  if (!auto.text && !auto.roll && !auto.ask && !auto.stations) {
    // something the table sees or hears (an NPC, a System message, a reward, the boss): it stays
    // on a card until everyone's ready, so nobody misses it
    if (mine) return p.continued ? done() : hold('Waiting for everyone to tap Ready', notReady);
    const m = d && anyPhone(present) ? momentCard(d, state, idx, d.achievement || d.loot ? present.map(([cid]) => cid) : null) : null;
    if (m) return timed([...carded(pre), card({ title: m.title, text: m.text, question: null, awaitRolls: false, awaitAfter: false, tone: m.tone, clip: m.clip })], `${step}: ${shortDo(d, idx)}`);
    if (d) return timed([...pre, tick], `${step}: ${shortDo(d, idx)}`);
    if (walkNow.length) return timed([...walkNow, tick], `${step}: on the move`);
    return act(tick, PACE.quick, `${step}: a GM-only step with no autopilot version, skipped`);
  }

  // A card on the TV and phones: what happens, maybe a question, maybe rolls; then Continue.
  // Who rolls: the ones a question picked, a list, or everyone standing (on a phone, if anyone is).
  const rollers = (answer) => {
    const here = new Set(everyone);
    if (auto.roll.who === 'ask') return (answer || []).filter((cid) => here.has(cid));
    if (Array.isArray(auto.roll.who)) return auto.roll.who.filter((cid) => here.has(cid));
    // a chase leg: whoever's already out of the chase (a Critical Fail) doesn't roll again
    const out = auto.score ? new Set(scoreOf(state, scene.id, { ground: auto.score.ground.filter((n) => n !== i) }).out) : new Set();
    const up = everyone.filter((cid) => state.crawlers[cid].hp > 0 && !out.has(cid));
    const onPhones = up.filter((cid) => state.crawlers[cid].claimedBy);
    return onPhones.length ? onPhones : up;
  };
  // The rolls go out with the card, so nobody can tap Continue before they're asked for.
  const asksFor = (answer, promptId) => [...rollers(answer).map((cid) => rollRequest(state, idx, cid, auto.roll, promptId, rng)).filter(Boolean), { type: 'prompt-set', rolled: true }];
  // A chase leg with roles (roam.js): the players pick their jobs on their phones, then the
  // companions take the rest, and everyone rolls their own role's check
  const stations = stationsOf(auto);
  if (stations) {
    const out = auto.score ? new Set(scoreOf(state, scene.id, { ground: auto.score.ground.filter((n) => n !== i) }).out) : new Set();
    const runners = everyone.filter((cid) => state.crawlers[cid].hp > 0 && !out.has(cid));
    if (!mine) {
      const pub = stations.map((x) => ({ id: x.id, label: x.label, text: x.text, check: x.roll.skill || STAT_NAMES[x.roll.stat] || '' }));
      return timed([...pre, card({ stations: pub, awaitRolls: true, awaitAfter: true })], `${step}: the leg's roles: pick on your phones`);
    }
    if (!p.rolled) {
      const picks = p.picks || {};
      const unpicked = runners.filter((cid) => onPhone(state.crawlers[cid]) && !picks[cid]);
      const add = placeOnStations(stations, picks, (cid) => idx.crawlers.get(cid), { must: unpicked, fill: runners.filter((cid) => !onPhone(state.crawlers[cid])) });
      const all = { ...picks, ...add };
      const asks = runners.filter((cid) => all[cid]).map((cid) => {
        const st = stations.find((x) => x.id === all[cid]);
        return rollRequest(state, idx, cid, { ...st.roll, label: `${st.label}: ${st.roll.skill || STAT_NAMES[st.roll.stat] || 'check'}` }, p.id, rng);
      }).filter(Boolean);
      const go = [{ type: 'station-assign', picks: add }, ...asks, { type: 'prompt-set', rolled: true }];
      const placed = Object.keys(add).filter((cid) => !unpicked.includes(cid)).map(name);
      if (unpicked.length) {
        const who = `Waiting for ${list(unpicked.map(name))} to pick a role`;
        if (!(wait > 0)) return hold(who, unpicked);
        return { acts: go, at: Math.max(t0 + PACE.quick, (p.at || t0) + wait), why: `${who} (then autopilot picks for them)`, waitingOn: unpicked };
      }
      return act(go, grace, `${step}: roles taken${placed.length ? ` (${list(placed)} fill the rest)` : ''}: rolling`);
    }
    if (!p.after) return act(afterRolls(state, idx, scene.id, auto, p), PACE.decide, `${step}: how the roles went`);
    if (p.continued && fightAfter) return act([{ type: 'prompt-clear' }, tick, ...doActions(d, state, idx, { sceneId: scene.id, ids: null })], PACE.quick, `${step}: ${shortDo(d, idx)}`);
    if (p.continued) return done();
    return hold('Waiting for the table to be ready', notReady);
  }
  if (!mine) return timed([...pre, card(), ...(auto.roll && auto.roll.who !== 'ask' ? asksFor(null, 'current') : [])], `${step}: card on the TV and phones`);
  if (auto.ask && !p.answer) return hold('Waiting for a phone to answer the question', phones);
  if (walkLater && p.answer && !p.walked) return act([...walkActs(state, idx, scene.id, auto.walk, p.answer, i), { type: 'prompt-set', walked: true }], PACE.walk, `${step}: on the move`);
  if (auto.roll && !p.rolled) return act(asksFor(p.answer, p.id), grace, `${step}: asking for ${auto.roll.label || auto.roll.skill || 'rolls'}`);
  if (p.awaitAfter && !p.after) return act(afterRolls(state, idx, scene.id, auto, p), PACE.decide, `${step}: how it went`);
  if (p.continued && fightAfter) return act([{ type: 'prompt-clear' }, tick, ...doActions(d, state, idx, { sceneId: scene.id, ids: null })], PACE.quick, `${step}: ${shortDo(d, idx)}`);
  if (p.continued) return done();
  return hold('Waiting for the table to be ready', notReady);
}

/** A `walk`'s moves as one reducer action (none when everyone's already there). */
function walkActs(state, idx, sceneId, walk, answer = null, index = null) {
  const g = gridOf(idx.scenes.get(sceneId));
  if (!g) return [];
  const w = walkMoves(state, idx, sceneId, g, walk, answer);
  // index: the step it's for (the TV keeps the map up while that step's card is on)
  return w.moves.length || w.fx ? [{ type: 'walk', sceneId, moves: w.moves, ...(w.fx ? { fx: w.fx } : {}), ...(index !== null ? { index } : {}) }] : [];
}

/**
 * How many cells between an NPC's token and the nearest crawler on a scene's map: Infinity if the
 * NPC isn't on it yet, 0 if there's no map or no crawler on it (nothing to walk to).
 */
export function approachGap(state, idx, sceneId, npcId) {
  const g = gridOf(idx.scenes.get(sceneId));
  if (!g) return 0;
  const board = state.board?.[boardKey(idx, sceneId)] || {};
  const at = board[`n:${npcId}`];
  const party = Object.entries(board).filter(([t]) => t.startsWith('c:') && state.crawlers[t.slice(2)] && !state.crawlers[t.slice(2)].absent).map(([, c]) => c);
  if (!party.length) return 0;
  if (!at) return Infinity;
  return Math.min(...party.map((c) => distance(g, at, c)));
}

/**
 * Once a card's rolls are in: the story they unlock (auto.reveal [{ min, text }], by the best
 * total), the Ground so far (auto.showScore), and damage (auto.damage { expr, type?, label?,
 * on: 'all'|'fail'|'major', half?: 'success' }).
 */
function afterRolls(state, idx, sceneId, auto, p) {
  const acts = [];
  const results = p.results || [];
  const lines = [];
  // a leg with roles: how each went, the Ground it wins or loses for everyone, what it costs
  const stations = stationsOf(auto);
  let adjust = 0;
  if (stations) {
    const nameOf = (cid) => idx.crawlers.get(cid)?.name ?? cid;
    const res = stationResults(stations, p.picks || {}, results, [...new Set(results.map((r) => r.crawlerId).filter(Boolean))], nameOf);
    adjust = res.adjust;
    lines.push(...res.lines);
    for (const dm of res.damage) for (const cid of dm.to) acts.push({ type: 'card-damage', targetId: crawlerTarget(cid), expr: dm.expr, damageType: dm.type, label: dm.label, promptId: p.id });
    acts.push({ type: 'prompt-set', outcome: res.outcome, adjust });
  }
  if (auto.reveal && results.length) {
    const best = Math.max(...results.map((r) => r.total));
    for (const t of auto.reveal) if (best >= (t.min ?? -Infinity)) lines.push(t.text);
  }
  if (auto.showScore && auto.score) {
    const sc = scoreOf(stations ? { ...state, prompt: { ...p, adjust } } : state, sceneId, auto.score);
    const parts = Object.entries(sc.by).sort((a, b) => b[1] - a[1]).map(([cid, n]) => `${idx.crawlers.get(cid)?.name ?? cid} ${n > 0 ? '+' : ''}${n}`);
    const outs = sc.out.map((cid) => `${idx.crawlers.get(cid)?.name ?? cid} is out of the chase`);
    if (parts.length || outs.length) lines.push(`👣 Ground: ${[parts.join(' · '), ...outs].filter(Boolean).join('. ')}`);
  }
  const dmg = auto.damage;
  if (dmg) {
    const hits = results.filter((r) => r.crawlerId && (dmg.on === 'fail' ? !r.success : dmg.on === 'major' ? r.degree === 'major' || r.degree === 'fumble' : true));
    for (const r of hits) acts.push({ type: 'card-damage', targetId: crawlerTarget(r.crawlerId), expr: dmg.expr, damageType: dmg.type || null, label: dmg.label || 'Ouch', half: dmg.half === 'success' && r.success, promptId: p.id });
  }
  acts.push({ type: 'prompt-set', after: true, reveal: lines.join('\n') });
  return acts;
}

/** How long the table needs with the last step before the next one starts. */
function lingerAfter(state, idx, scene, i, t0, carded = false) {
  const prev = i > 0 ? scene.beats[i - 1] : null;
  const d = prev?.do;
  if (!d) return t0 + PACE.step;
  // a break's timer is a guide: with phones, the card's Ready ("when you're back") ends it, like the
  // brain break; with nobody on a phone, the timer does
  if (d.timer && !d.race && state.timer?.endsAt && !carded) return Math.max(t0 + PACE.step, state.timer.endsAt);
  // with phones at the table, the last step sat on a card until everyone was ready: a breath, then on
  if (carded && !d.bossIntro) return t0 + PACE.step;
  if (d.npc) {
    const line = d.line !== undefined ? (typeof d.line === 'number' ? idx.npcs.get(d.npc)?.lines?.[d.line] : d.line) : '';
    return t0 + PACE.read + PACE.perChar * String(line || '').length;
  }
  if (d.announce) {
    const a = idx.announcements.get(d.announce);
    return t0 + Math.min(15000, PACE.announce + PACE.perChar * `${a?.title || ''} ${a?.text || ''}`.length);
  }
  if (d.bossIntro) return t0 + PACE.boss;
  return t0 + PACE.step;
}

const shortDo = (d, idx) => (d.crossroads ? 'a Crossroads vote' : d.approach ? `${idx.npcs.get(d.approach)?.name ?? 'someone'} walks up` : d.npc ? `${idx.npcs.get(d.npc)?.name ?? 'someone'} speaks` : d.announce ? 'a System message' : d.fight ? 'the fight starts' : d.achievement ? `achievement: ${idx.achievements.get(d.achievement)?.title}` : d.loot ? `loot: ${idx.lootBoxes.get(d.loot)?.name}` : d.tv ? 'the TV' : d.bossIntro ? 'the boss arrives' : d.timer ? 'a timer' : d.rest ? 'a rest' : 'done');

/** The reducer actions for a checklist step's or fight prompt's `do` (gm.js doNow, without dialogs). */
export function doActions(d, state, idx, { sceneId = state.sceneId, ids = null } = {}) {
  const present = presentOf(state);
  const who = ids || present.map(([cid]) => cid);
  if (d.tv) return [{ type: 'tv', mode: d.tv }];
  if (d.approach) return [{ type: 'npc-walk', sceneId, npcId: d.approach, arrive: true }];
  if (d.npc) {
    const line = typeof d.line === 'number' ? idx.npcs.get(d.npc)?.lines?.[d.line] ?? '' : d.line || '';
    return [{ type: 'table', mode: 'npc', npcId: d.npc, line }];
  }
  if (d.announce) { const a = idx.announcements.get(d.announce); return a ? [{ type: 'announce', title: a.title, text: a.text }] : []; }
  if (d.fight) return [{ type: 'encounter-start', sceneId, encounterId: d.fight, surprise: d.ambush ? 'crawlers' : null }];
  if (d.achievement) return who.length ? [{ type: 'award-achievement', achievementId: d.achievement, crawlerIds: who }] : [];
  if (d.loot) return who.map((cid) => ({ type: 'give-loot', crawlerId: cid, lootBoxId: d.loot }));
  if (d.bossIntro) return [{ type: 'boss-intro', monsterId: d.bossIntro }];
  // a race (the floor collapsing) runs while the story goes on; "off" takes it off the TV
  // the floor clock: a number of hours, or null to take it off the screens (the floor is gone)
  if (d.clock !== undefined) return [{ type: 'clock', hoursLeft: d.clock === null ? null : Number(d.clock) }];
  if (d.timer === 'off') return state.timer ? [{ type: 'timer', clear: true }] : [];
  if (d.timer) return [{ type: 'timer', minutes: Number(d.timer), label: d.label || (d.race ? 'Time left' : 'Brain break'), ...(d.race ? { race: true, done: d.done } : {}) }];
  if (d.rest) return [{ type: 'rest', kind: d.rest }];
  if (d.scene) return [{ type: 'set-scene', sceneId: d.scene }, { type: 'tv', mode: 'scene' }];
  // under autopilot nobody sits out: the crawlers no phone picked play themselves (companions.js)
  if (d.sitOut) return [];
  if (d.heal) return [{ type: 'hp', targetId: d.heal, delta: Number(d.amount) || 0 }];
  if (d.effect && d.on === 'all') return present.filter(([, c]) => c.hp > 0).map(([cid]) => ({ type: 'effect-add', targetId: crawlerTarget(cid), effectId: d.effect }));
  if (d.effect) return d.targetId ? [{ type: 'effect-add', targetId: d.targetId, effectId: d.effect }] : [];
  if (d.endFight) return state.encounter ? [{ type: 'encounter-end' }] : [];
  return [];
}

/**
 * Who earned a "pick who" reward, worked out from the fight (the one running, or the last one):
 *   { killed: monsterId | 'any', first? }   who brought one down
 *   { notKilled: monsterId | 'any' }        everyone at the table who didn't
 *   { hitBy: 'attack name', min?, first? }  who took damage from that attack (min: at least that much)
 *   { downedBy: 'attack name' }             who it dropped to 0
 *   { hurtOnCard: step }                    who took damage from that step's card (this scene)
 *   { bestOnCard: step }                    the best success on that step's rolls
 *   'everyone'
 * Returns crawler ids (maybe none), or null when it can't tell (ask the phones instead).
 */
export function whoEarned(who, state, idx) {
  if (!who || who === 'ask') return null;
  const here = presentOf(state).map(([cid]) => cid);
  if (who === 'everyone') return here;
  if (who.hurtOnCard !== undefined || who.bestOnCard !== undefined) {
    const n = who.hurtOnCard ?? who.bestOnCard;
    const card = (state.cards || []).find((c) => c.sceneId === state.sceneId && c.index === n);
    if (!card) return null;
    if (who.hurtOnCard !== undefined) return (card.hurt || []).filter((cid) => here.includes(cid));
    const ok = (card.results || []).filter((r) => r.success && here.includes(r.crawlerId));
    if (!ok.length) return [];
    const top = Math.max(...ok.map((r) => r.total));
    return [ok.find((r) => r.total === top).crawlerId];
  }
  const f = state.encounter || state.lastFight;
  if (!f) return null;
  const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
  const uniq = (xs) => [...new Set(xs)];
  if (who.killed || who.notKilled) {
    const m = who.killed || who.notKilled;
    const downs = (f.downs || []).filter((x) => m === 'any' || x.monsterId === m);
    if (downs.some((x) => !x.by)) return null; // someone typed damage in by hand: can't tell who
    let killers = uniq(downs.filter((x) => x.by?.startsWith('c:')).map((x) => x.by.slice(2)));
    if (who.first) killers = killers.slice(0, 1);
    return who.killed ? killers : here.filter((cid) => !killers.includes(cid));
  }
  if (who.hitBy || who.downedBy) {
    let hits = (f.hurt || []).filter((x) => same(x.attackName, who.hitBy || who.downedBy) && (!who.min || x.amount >= who.min) && (!who.downedBy || x.downed));
    if (who.first) hits = hits.slice(0, 1);
    return uniq(hits.map((x) => x.crawlerId));
  }
  return null;
}

/** A request-roll action for one crawler from a card's roll spec. */
export function rollRequest(state, idx, cid, spec, promptId, rng = secureRandomInt) {
  const def = idx.crawlers.get(cid);
  if (!def) return null;
  const floor = state.clock.floor;
  const base = idx.rules.difficultyBase;
  let expr = spec.expr || '1d20';
  let adv = spec.adv || null;
  let label = spec.label || '';
  let statCheck = false;
  const statMod = (k) => def.stats?.[k]?.mod ?? 0;
  if (!spec.expr) {
    const skill = spec.skill ? (def.skills || []).find((k) => k.name.toLowerCase() === String(spec.skill).toLowerCase()) : null;
    if (skill?.stat) expr = withMod('1d20', (skill.rank || 0) + statMod(skill.stat));
    else if (spec.stat) {
      expr = withMod('1d20', statMod(spec.stat));
      // untrained in the skill: the stat, at Disadvantage (unless the step says untrained is fine)
      if (spec.skill && spec.untrained !== 'ok') adv = adv || 'dis';
      if (!spec.skill) statCheck = true;
    }
    label ||= spec.skill ? `${spec.skill} check` : spec.stat ? `${STAT_NAMES[spec.stat] ?? spec.stat} check` : 'Roll';
  }
  // bonus: a number, or 'move' (the chase's Move modifier: +1 per 10 ft of Move)
  const bonus = spec.bonus === 'move' ? Math.floor((Number(def.move) || 0) / 10) : Number(spec.bonus) || 0;
  if (bonus) expr = withMod(expr, bonus);
  // help: { expr, label } someone at the scene Helps (an NPC's +1d6): rolled now, added to the total
  const help = spec.help?.expr ? { label: spec.help.label || 'Help', value: rollDice(parseDice(spec.help.expr), rng).total } : undefined;
  const d = spec.difficulty;
  const difficulty = Number.isFinite(Number(d)) && d !== null && d !== '' ? Number(d)
    : d === 'skill' ? difficultyFor('unopposed', floor, 0, base) : difficultyFor('stat', floor, 0, base);
  return { type: 'request-roll', crawlerId: cid, label, expr, difficulty, adv, statCheck, promptId, ...(help ? { bonus: help } : {}) };
}

/**
 * The deadlines a phone counts down to while autopilot waits on its player:
 * [{ crawlerId, until, what }].
 */
export function playerDeadlines(state) {
  if (!state?.autopilot?.on) return [];
  const wait = state.autopilot.wait ?? AUTOPILOT_WAIT;
  if (!(wait > 0)) return []; // no time limit: nothing to count down
  const out = [];
  const enc = state.encounter;
  for (const r of state.rolls) if (r.status === 'waiting' && r.crawlerId && onPhone(state.crawlers[r.crawlerId])) out.push({ crawlerId: r.crawlerId, until: (r.at || 0) + wait, what: 'roll' });
  if (enc?.phase === 'react') for (const a of enc.attacks) if (a.status === 'declared' && onPhone(state.crawlers[a.targetId.slice(2)])) out.push({ crawlerId: a.targetId.slice(2), until: (enc.phaseAt || 0) + wait, what: 'react' });
  if (enc && (enc.phase === 'act' || enc.phase === 'surprise')) {
    for (const [cid, c] of presentOf(state)) if (onPhone(c) && c.hp > 0 && c.actions > 0) out.push({ crawlerId: cid, until: (state.changedAt || 0) + wait, what: 'act' });
  }
  return out;
}

/** Where the game stands, for the GM taking over: shown until they tap "Got it". */
export function handoffNote(state, idx) {
  const scene = idx.scenes.get(state.sceneId);
  const g = scene ? sceneGuide(state, idx, scene.id) : null;
  const enc = state.encounter;
  const lines = [];
  if (scene) lines.push(`Scene: ${scene.title}${g?.count ? ` · step ${g.current ? g.current.index + 1 : g.count} of ${g.count}` : ''}`);
  const p = state.prompt;
  const midStep = g?.current && p && p.sceneId === scene.id && p.index === g.current.index;
  if (midStep) lines.push(`Autopilot was partway through step ${g.current.index + 1} (“${p.title}” is on the TV and phones; any fight it started is running). Don't redo it: tick ✓ Done when it's finished.`);
  else if (g?.current) lines.push(`Next step: ${g.current.text}`);
  else if (g?.complete) lines.push(g.next ? `This scene is done. Next: ${g.next.title}.` : 'The adventure is done.');
  if (enc) lines.push(`Fight: ${enc.label} · ${enc.round ? `round ${enc.round}` : 'surprise round'} · ${phaseName(enc.phase, idx.rules)}`);
  if (p) lines.push(`The TV and phones show a card: “${p.question || p.title}”${p.question && !p.answer ? ' (not answered yet)' : ''}. Clear it on the right when you're done with it.`);
  const waiting = state.rolls.filter((r) => r.status === 'waiting' && r.crawlerId).map((r) => `${idx.crawlers.get(r.crawlerId)?.name}: ${r.label}`);
  if (waiting.length) lines.push(`Waiting on rolls: ${waiting.join('; ')}`);
  const queued = state.queue.filter((q) => q.status === 'pending').length;
  if (queued) lines.push(`${queued} player action${queued === 1 ? '' : 's'} waiting on the right.`);
  return { lines, recent: state.log.slice(-6).map((l) => l.text) };
}

const anyPhone = (present) => present.some(([, c]) => onPhone(c));
const list = (names) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
