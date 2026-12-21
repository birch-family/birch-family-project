// The game state and every change to it. The GM console owns the state and runs reduce();
// phones only send requests ("intents"), which reduce() checks before accepting.
// Pure: no DOM, no network. Every change returns { state, fx } where fx are show effects
// (announcements, loot reveals, roll results…) for the TV, table and phones to play.
//
// A fight runs in rounds of five steps (rules.js PHASES): the GM declares what the mobs do,
// the crawlers react (Evade checks against the attacks aimed at them), the mobs' attacks land,
// the crawlers act (two actions each), then clean-up. The GM never rolls a d20 for a mob:
// crawlers roll Evade against a mob's attack and Attack against a mob's Evade score.

import { indexPack, STAT_KEYS, STAT_NAMES } from './pack.js';
import { parseDice, scoreFaces, withMod, withAdvantage, doubleDice, hasD20 } from './dice.js';
import { gridOf, inBounds, isOpen, cellKey, placeMany, tokenScale, nearestFree, stepToward, besideNearest, distance, center } from './board.js';
import { PHASES, degreeOf, degreeName, phaseName, isSuccess, difficultyFor, combineAdvantage, slotSize, healthDamage, areaDamage, REST_ORDER, encounterSize } from './rules.js';
import { voters, readyState, restPace, clockWarnings, REST_VOTE_MS, REST_COOLDOWN_MS } from './group.js';
import { STORY_KINDS } from './recap.js';
import { attackRange, rangeText, feetBetween, inRange, moveActionFt, stepFt, mobReachFt, sidesFor, reachable, approach } from './range.js';
import { newLines, appendSaid } from './transcript.js';
import { showMs, DEFAULT_PACE, FIGHT_PACES, showCapMs } from './showtime.js';
import { poisOf, cantSearch, ROAM_LEAVE_MS } from './roam.js';
import { getItemDef, applyEquipSlotRules, effectiveCrawler, sanitizeCustomItem } from './gear.js';

/** Requests a player's phone may send. Everything else is GM-only. */
export const PLAYER_TYPES = new Set(['claim', 'release', 'submit', 'cancel-submit', 'pass', 'roll-result', 'equip', 'open-loot', 'evade', 'take-hit', 'reroll', 'intervene', 'move-token', 'cancel-move', 'continue', 'answer',
  'rest-propose', 'rest-vote', 'rest-cancel', 'rest-wake', 'away', 'give', 'takeover-answer', 'vet-follow', 'fight-move',
  'poi-search', 'poi-share', 'roam-leave', 'station-pick']);

export const SAVE_VERSION = 2;
const MAX_LOG = 60;
const MAX_DONE_ROLLS = 12;
const D20_PURPOSES = new Set(['check', 'to-hit', 'evade']);

/** A crawler's live state at the start of a game (or when a campaign adds them to the roster). */
export function liveCrawler(c, idx) {
  return {
    hp: c.health.max,
    mana: c.mana?.max ?? 0,
    effects: [],
    inventory: (c.inventory || []).map((s) => ({ itemId: s.itemId, qty: s.qty ?? 1, equipped: !!s.equipped })),
    achievements: [],
    kills: [],
    pendingLoot: [],
    pendingInjuries: [],
    claimedBy: null,
    absent: false,
    actions: idx.rules.actionsPerRound,
    favor: Number(c.aiFavor) || 0,
  };
}

/** A new game. `sheets` records which sheet set's crawlers it was made with (pack.js applySheetSet). */
export function createGame(pack, { sheets = 'default' } = {}) {
  const idx = indexPack(pack);
  const crawlers = {};
  for (const c of pack.crawlers) crawlers[c.id] = liveCrawler(c, idx);
  const floor = Number(pack.startFloor ?? pack.crawlers[0]?.floor ?? 1) || 1;
  return {
    v: SAVE_VERSION,
    packId: pack.id,
    sheets,
    rev: 0,
    seq: 0,
    crawlers,
    customItems: {},
    sceneId: pack.scenes?.[0]?.id ?? null,
    tv: { mode: 'lobby' },
    table: { mode: 'idle', npcId: null, line: '' },
    clock: { floor, hoursLeft: idx.rules.floorHours?.[floor] ?? null },
    encounter: null,
    queue: [],
    rolls: [],
    feed: [],
    // what's been said, in order, for the phones' Chat tab (transcript.js)
    said: [],
    timer: null,
    log: [],
    // Battle-map tokens per scene: board[sceneId][tokenId] = { col, row }. Token ids: "c:<crawler>",
    // a fight's monster ids ("m4") and "n:<npc>".
    board: {},
    // Moves a phone has asked for and the GM hasn't settled: proposals[crawlerId] = { col, row, sceneId }.
    proposals: {},
    // the scene the party is free to explore (its story done) until someone walks out a door
    exploring: null,
    // a chase running on the map (chase.js): { sceneId, at: { tokenId: route index }, played: [hazard keys] }
    chase: null,
    // free roam (roam.js): the party spreads out over the map until a gate.
    // { sceneId, index, at, title, text, gate: [{col,row}], label, until, leave: { crawlerId: at }, leaveAt }
    roam: null,
    // points of interest searched (roam.js): what each crawler found is theirs to share or keep.
    // [{ id, sceneId, poiId, crawlerId, at, status: 'rolling'|'done', ok, rollId, shared }]
    searches: [],
    // the story step whose stage directions just played (autopilot's auto.walk): { sceneId, index,
    // cells: { tokenId: cell } }. The TV keeps the map up while that step's card is on, so everyone
    // sees who went where, and companions don't trail after someone the story put somewhere.
    staging: null,
    // 'auto': phones ask the GM outside a fight and move straight away in one; 'always': phones always ask.
    moveApproval: 'auto',
    // The GM's checklist for each scene (guide.js): beats[sceneId] = indexes of the steps ticked off.
    beats: {},
    // Read-aloud paragraphs already narrated: readAloud[sceneId] = paragraph indexes. A step that
    // would read one again skips it (guide.js readAloudPlan).
    readAloud: {},
    // Autopilot (autopilot.js) runs the game when no GM is at the console. When it's switched off,
    // `handoff` says where it left off until the GM taps "Got it".
    autopilot: { on: false, wait: 0, handoff: null }, // wait 0: no time limit on players' moves
    // A card on the TV and phones (autopilot's story steps): text, a "who did it?" question,
    // the rolls it asked for, and whether someone tapped Continue.
    prompt: null,
    cards: [], // finished cards: { sceneId, index, answer, results, hurt } (autopilot's memory)
    // The last finished fight, for rewards like "whoever landed the killing blow".
    lastFight: null,
    // Group decisions (group.js): a rest the party is voting on, a rest under way, a phone asking
    // to take over a crawler someone else holds, and the GM's nudges to keep the action moving.
    restVote: null, // { id, kind, by, at, until, votes: { crawlerId: true }, status: 'voting'|'gm' }
    resting: null, // { id, kind, label, hours, done, at, nextAt, plan: { at, encounterId } | null }
    restCooldownUntil: 0,
    takeovers: {}, // crawlerId → { by, at }
    nudges: null, // { sceneId, n, at }
    wander: null, // { sceneId, n }: "Other" actions since the story last moved
    // The veteran (veteran.js): a companion the GM marked 🎓 that leads by example. lead: what it
    // is beckoning the party to right now; done: "sceneId/key" of every line said and lead taken.
    veteran: null, // { crawlerId, lead: { id, sceneId, key, at, stage: 'open'|'hint', by, text, button, act, line, title } | null, done: [] }
    // Party chat: the veteran's lines and what the crawlers did about them (newest last).
    chat: [], // { id, t, from: crawlerId | null, text, tone: 'vet'|'act'|'find' }
    // How slowly the TV plays a fight (showtime.js), and when it will have shown everything so
    // far: autopilot waits until then before its next fight move.
    fightPace: DEFAULT_PACE,
    showUntil: 0,
    lastPlayerAt: 0,
    changedAt: 0,
  };
}

/** The key a scene's tokens are kept under: its grid's "board" name, or the scene id. */
/**
 * Can a loot box be opened in this scene? Only in a saferoom (a scene marked `saferoom: true`).
 * A pack that marks no saferoom at all doesn't use the rule: boxes open anywhere.
 */
export function lootOpensHere(idx, sceneId) {
  const scenes = [...idx.scenes.values()];
  if (!scenes.some((x) => x.saferoom === true)) return true;
  return idx.scenes.get(sceneId)?.saferoom === true;
}

export function boardKey(idx, sceneId) {
  return idx.scenes.get(sceneId)?.grid?.board || sceneId;
}

/** Crawler ids look like "c:rosa" inside a fight; monsters get "m<number>". */
export const crawlerTarget = (crawlerId) => `c:${crawlerId}`;

/** Name, health and defenses of any target id ("c:rosa", "m4"), or null. */
export function describeTarget(state, idx, targetId) {
  if (!targetId) return null;
  if (targetId.startsWith('c:')) {
    const id = targetId.slice(2);
    const def = idx.crawlers.get(id);
    const live = state.crawlers[id];
    if (!def || !live) return null;
    const eff = effectiveCrawler(def, live, state, idx);
    return {
      kind: 'crawler', id: targetId, crawlerId: id, name: def.name, hp: live.hp, maxHp: def.health.max,
      slot: slotSize(def.health.max, def.health.boxes ?? 10), evade: eff.evade ?? 0, dr: eff.armor ?? 0,
      resist: def.resist || [], immune: def.immune || [], vulnerable: def.vulnerable || [], down: live.hp <= 0,
    };
  }
  const m = state.encounter?.monsters[targetId];
  if (!m) return null;
  const def = idx.monsters.get(m.monsterId) || {};
  return {
    kind: 'monster', id: targetId, monsterId: m.monsterId, name: m.name, hp: m.hp, maxHp: m.maxHp,
    slot: slotSize(m.maxHp, def.health?.boxes ?? 10), evade: def.evade ?? null, dr: def.dr ?? 0,
    resist: def.resist || [], immune: def.immune || [], vulnerable: def.vulnerable || [], down: m.down,
  };
}

/** Sum of check penalties (injuries etc.) on a crawler or monster. */
export function effectPenalty(effects = []) {
  return effects.reduce((n, e) => n + (Number(e.penalty) || 0), 0);
}

/** Advantage/Disadvantage coming from effects, for a roll of kind `on` ('attack', 'evade', 'check') against `vsId`. */
export function effectAdvantage(effects = [], on, vsId) {
  return effects.filter((e) => e.adv && (!e.on || e.on === on) && (!e.vsId || e.vsId === vsId)).map((e) => e.adv);
}

/** The to-hit expression shown on a crawler's sheet: attack die + rank + stat mod (+ penalties). */
export function toHitExpr(idx, attack, penalty = 0) {
  return withMod(idx.rules.attackDie, (attack.rank || 0) + (attack.statMod || 0) + penalty);
}

/** The Evade expression shown on a sheet: d20 + Evade (+ penalties). */
export function evadeExpr(idx, def, penalty = 0) {
  return withMod(idx.rules.attackDie, (def.evade ?? 0) + penalty);
}

/**
 * What a finished damage roll would do: raw total, extras from the degree, area halving, then
 * DR / resistances / slots. { raw, loss, lines } where loss is the health the target loses.
 */
export function damagePreview(state, idx, roll) {
  if (!roll?.result) return null;
  const t = describeTarget(state, idx, roll.targetId);
  if (!t) return null;
  const lines = [`rolled ${roll.result.total}`];
  let amount = roll.result.total;
  const inc = roll.incomingId ? state.encounter?.attacks.find((a) => a.id === roll.incomingId) : null;
  if (inc?.extra) { amount += inc.extra; lines.push(`+${inc.extra} (${degreeName('major', idx.rules)}) = ${amount}`); }
  if (inc?.double) { amount *= 2; lines.push(`doubled (${degreeName('fumble', idx.rules)}) = ${amount}`); }
  if (inc?.area) { const n = areaDamage(amount, { evaded: inc.result === 'evaded' }); if (n !== amount) { amount = n; lines.push(`area, evaded: halved = ${amount}`); } }
  if (roll.half) { amount = Math.floor(amount / 2); lines.push(`halved = ${amount}`); }
  const type = roll.attack?.type;
  const res = healthDamage({
    amount,
    dr: idx.rules.subtractDR ? t.dr : 0,
    bypassDR: !!roll.bypassDR,
    resist: !!type && t.resist.includes(type),
    vulnerable: !!type && t.vulnerable.includes(type),
    immune: !!type && t.immune.includes(type),
    slot: t.slot,
    slotDamage: idx.rules.slotDamage,
  });
  return { raw: roll.result.total, loss: res.loss, lines: [...lines, ...res.steps], target: t };
}

/** Next round step after `phase`. */
export function nextPhase(phase) {
  if (phase === 'surprise') return 'declare';
  return PHASES[(PHASES.indexOf(phase) + 1) % PHASES.length];
}

/**
 * Apply one change. `action.by` is 'gm' or a phone's device id. `idx` comes from indexPack(pack).
 * Returns { state, fx, error }; on error the state is returned unchanged.
 */
export function reduce(prev, idx, action, now = Date.now()) {
  const by = action.by ?? 'gm';
  if (by !== 'gm' && !PLAYER_TYPES.has(action.type)) return { state: prev, fx: [], error: `${action.type} is GM-only` };
  const s = structuredClone(prev);
  s.board ??= {};
  s.customItems ??= {};
  s.proposals ??= {};
  s.moveApproval ??= 'auto';
  s.autopilot ??= { on: false, wait: 0, handoff: null };
  // games saved before the GM could choose had a 30 s limit nobody picked: now no limit
  if (!s.autopilot.waitChosen && s.autopilot.wait === 30000) s.autopilot.wait = 0;
  s.prompt ??= null;
  s.cards ??= [];
  s.restVote ??= null;
  s.resting ??= null;
  s.takeovers ??= {};
  s.veteran ??= null;
  s.chat ??= [];
  s.said ??= [];
  s.fightPace ??= DEFAULT_PACE;
  s.showUntil ??= 0;
  s.roam ??= null;
  s.searches ??= [];
  if (by !== 'gm') {
    s.lastPlayerAt = now;
    // doing anything from a phone means you're back
    if (action.type !== 'away') for (const c of Object.values(s.crawlers)) if (c.claimedBy === by && c.away) c.away = false;
  }
  const fx = [];
  const rules = idx.rules;
  const fail = (error) => ({ state: prev, fx: [], error });
  const id = (prefix) => `${prefix}${(s.seq += 1)}`;
  const log = (text) => { s.log.push({ t: now, text }); if (s.log.length > MAX_LOG) s.log.splice(0, s.log.length - MAX_LOG); };
  const emit = (e) => {
    fx.push({ id: id('fx'), at: now, ...e });
    // what happened in the fight, round by round, for the recap cards (recap.js)
    if (s.encounter && STORY_KINDS.has(e.kind)) s.encounter.story = [...(s.encounter.story || []), { round: s.encounter.round, ...e }].slice(-80);
  };
  const crawlerDef = (cid) => idx.crawlers.get(cid);
  const live = (cid) => s.crawlers[cid];
  // A phone may only act for the crawler it has claimed.
  const owns = (cid) => by === 'gm' || (live(cid) && live(cid).claimedBy === by);
  const itemName = (itemId) => getItemDef(s, idx, itemId)?.name ?? itemId;
  const targetName = (tid) => describeTarget(s, idx, tid)?.name ?? 'someone';
  const floor = () => s.clock.floor;
  const enc = () => s.encounter;
  const findRoll = (rid) => s.rolls.find((x) => x.id === rid);
  const findAttack = (iid) => s.encounter?.attacks.find((x) => x.id === iid);
  const effectsOf = (tid) => (tid?.startsWith('c:') ? live(tid.slice(2))?.effects : s.encounter?.monsters[tid]?.effects) ?? null;

  function addItem(cid, itemId, qty = 1) {
    const inv = live(cid).inventory;
    const slot = inv.find((x) => x.itemId === itemId);
    if (slot) slot.qty += qty;
    else inv.push({ itemId, qty, equipped: false });
  }
  function removeItem(cid, itemId, qty = 1) {
    const inv = live(cid).inventory;
    const i = inv.findIndex((x) => x.itemId === itemId);
    if (i < 0) return false;
    inv[i].qty -= qty;
    if (inv[i].qty <= 0) inv.splice(i, 1);
    return true;
  }
  function makeEffect(base, extra = {}) {
    const e = { id: id('e'), effectId: base.id || null, name: base.name, kind: base.kind === 'buff' ? 'buff' : 'debuff', text: base.text || '' };
    for (const k of ['penalty', 'adv', 'on', 'vsId', 'once', 'roundDamage', 'endsOn', 'rounds', 'worse', 'stackable']) if (base[k] !== undefined) e[k] = base[k];
    return Object.assign(e, extra);
  }
  function giveEffect(tid, base, extra) {
    const list = effectsOf(tid);
    if (!list) return null;
    // the same debuff twice only counts once, unless it's stackable
    if (base.id && !base.stackable && list.some((e) => e.effectId === base.id)) return null;
    const e = makeEffect(base, extra);
    // a round-limited effect counts from the round it was given (it lasts through the next one)
    if (e.rounds && e.effectId !== 'dying' && s.encounter) e.fromRound = s.encounter.round;
    list.push(e);
    return e;
  }
  /** Clean up: round-limited effects (not Dying, which has its own clock) count down and wear off. */
  function tickRounds(round) {
    const tick = (name, list) => list.filter((x) => {
      if (!x.rounds || x.effectId === 'dying' || x.fromRound === round) return true;
      x.rounds -= 1;
      if (x.rounds > 0) return true;
      log(`${name}: ${x.name} wore off`);
      return false;
    });
    for (const [cid, c] of Object.entries(s.crawlers)) c.effects = tick(crawlerDef(cid)?.name ?? cid, c.effects);
    for (const m of Object.values(s.encounter?.monsters || {})) m.effects = tick(m.name, m.effects);
  }
  function giveInjury(cid, effectId) {
    const list = live(cid).effects;
    const base = idx.effects.get(effectId);
    if (!base) return;
    const had = list.findIndex((e) => e.effectId === effectId);
    if (had >= 0 && base.worse && idx.effects.get(base.worse)) {
      list.splice(had, 1);
      giveEffect(crawlerTarget(cid), idx.effects.get(base.worse));
      log(`${crawlerDef(cid).name}: ${idx.effects.get(base.worse).name}`);
    } else if (had < 0) {
      giveEffect(crawlerTarget(cid), base);
      log(`${crawlerDef(cid).name}: ${base.name}`);
    }
  }
  /** Use up a crawler action in a fight (none are counted outside one). */
  function spendAction(cid, what = 'that') {
    if (!s.encounter) return;
    const c = live(cid);
    if (c.actions < 1) throw new Error(`No actions left this round for ${what}`);
    c.actions -= 1;
  }
  function refundAction(cid) {
    if (s.encounter) live(cid).actions = Math.min(rules.actionsPerRound, live(cid).actions + 1);
  }
  // The fight's battle map, for distances (range.js): null when the fight's scene has no map.
  function fightBoard() {
    const e = s.encounter;
    const g = e && sceneGrid(e.sceneId);
    if (!g) return null;
    const gone = new Set(Object.values(e.monsters).filter((m) => m.down).map((m) => m.id));
    return { g, board: boardOf(e.sceneId), gone };
  }
  /** A crawler's Move Action in a fight (Move + Step, through allies, not enemies): an error, or null. */
  function fightMoveTo(cid, cell) {
    const e = s.encounter;
    const fb = fightBoard();
    const tok = crawlerTarget(cid);
    if (!fb || !fb.board[tok]) { if (fb) fb.board[tok] = cell; return null; } // not on the map yet: put them there
    if (e.phase !== 'act' && e.phase !== 'surprise') return `Moving happens in “${phaseName('act', rules)}”`;
    if (live(cid).hp <= 0) return 'You’re at 0 health: no actions until someone heals you';
    if (live(cid).actions < 1) return 'No actions left this round for a Move';
    const budget = moveActionFt(crawlerDef(cid));
    const spot = reachable(fb.g, fb.board[tok], budget, sidesFor(fb.board, tok, fb.gone)).get(cellKey(cell));
    if (!spot) return `Too far for one Move (${budget} ft), or the way is blocked (you can pass allies, not enemies)`;
    if (!spot.ft) return null;
    spendAction(cid, 'a Move');
    fb.board[tok] = spot.cell;
    emit({ kind: 'moved', targetId: tok, name: crawlerDef(cid).name, ft: spot.ft });
    log(`${crawlerDef(cid).name} moves ${spot.ft} ft`);
    return null;
  }
  function setHp(tid, hp, by = null) {
    const t = describeTarget(s, idx, tid);
    if (!t) return null;
    const next = Math.max(0, Math.min(t.maxHp, Math.round(hp)));
    if (t.kind === 'crawler') {
      const c = live(t.crawlerId);
      c.hp = next;
      const dying = c.effects.find((e) => e.effectId === 'dying');
      if (next <= 0 && !t.down) {
        const rounds = Math.max(1, crawlerDef(t.crawlerId).stats?.con?.mod ?? 1);
        giveEffect(tid, idx.effects.get('dying'), { rounds });
        emit({ kind: 'down', targetId: tid, name: t.name, rounds });
        log(`${t.name} is down! Dying: ${rounds} round${rounds === 1 ? '' : 's'} to heal them.`);
      } else if (next <= 0 && t.down && hp < t.hp && dying) {
        tickDying(t.crawlerId, dying);
      } else if (next > 0 && dying) {
        c.effects = c.effects.filter((e) => e !== dying);
        log(`${t.name} is back up`);
      }
    } else {
      const m = s.encounter.monsters[tid];
      m.hp = next;
      m.down = next <= 0;
      if (next <= 0 && !t.down) {
        // remembered for the GM's prompts: "whoever kills the first mob gets marked"
        s.encounter.downs = [...(s.encounter.downs || []), { id: tid, monsterId: m.monsterId, by, round: s.encounter.round }];
        if (String(by || '').startsWith('c:') && live(by.slice(2))) {
          const killer = live(by.slice(2));
          killer.kills = [...(killer.kills || []), { name: t.name, monsterId: m.monsterId, scene: idx.scenes.get(s.sceneId)?.title || '', t: now }].slice(-40);
        }
        emit({ kind: 'down', targetId: tid, name: t.name, monster: true, byId: by });
        log(`${t.name} is down!`);
      }
    }
    return { ...t, hp: next, change: next - t.hp };
  }
  function tickDying(cid, dying) {
    dying.rounds = Math.max(0, (dying.rounds ?? 1) - 1);
    const name = crawlerDef(cid).name;
    if (dying.rounds === 0) { emit({ kind: 'dead', targetId: crawlerTarget(cid), name }); log(`${name} has died. (Undo with + health if the table disagrees.)`); }
    else log(`${name}: dying, ${dying.rounds} round${dying.rounds === 1 ? '' : 's'} left`);
  }
  /**
   * Ask for a roll. With `rollerCid` set (a crawler's own check), their penalties are added and
   * their advantage effects for this kind of roll are applied (one-shot effects are used up).
   */
  function requestRoll(r, { rollerCid = null, on = 'check', vsId = null, adv = null } = {}) {
    let expr = r.expr;
    parseDice(expr); // throws on a bad expression before it reaches a phone
    let finalAdv = adv;
    if (rollerCid && hasD20(expr)) {
      const c = live(rollerCid);
      const pen = effectPenalty(c.effects);
      if (pen) expr = withMod(expr, pen);
      const used = c.effects.filter((e) => e.adv && (!e.on || e.on === on) && (!e.vsId || e.vsId === vsId));
      finalAdv = combineAdvantage([adv, ...used.map((e) => e.adv)].filter(Boolean));
      c.effects = c.effects.filter((e) => !(e.once && used.includes(e)));
      expr = withAdvantage(expr, finalAdv);
    } else if (adv) expr = withAdvantage(expr, adv);
    const roll = { id: id('r'), crawlerId: null, purpose: 'check', status: 'waiting', result: null, total: null, degree: null, difficulty: null, bonuses: [], announced: false, window: false, rerolled: false, decided: false, at: now, ...r, expr, adv: finalAdv };
    s.rolls.push(roll);
    if (roll.crawlerId) emit({ kind: 'roll-request', crawlerId: roll.crawlerId, name: crawlerDef(roll.crawlerId).name, label: roll.label });
    return roll;
  }
  function scoreRoll(r) {
    r.total = r.result.total + r.bonuses.reduce((n, b) => n + b.value, 0);
    r.degree = D20_PURPOSES.has(r.purpose) && hasD20(r.expr) ? degreeOf(r.total, r.difficulty, r.result.natural, rules) : null;
  }
  function pruneRolls() {
    const done = s.rolls.filter((r) => r.status === 'done' && r.decided);
    if (done.length > MAX_DONE_ROLLS) {
      const drop = new Set(done.slice(0, done.length - MAX_DONE_ROLLS).map((r) => r.id));
      s.rolls = s.rolls.filter((r) => !drop.has(r.id));
    }
  }
  /** A line in the party chat (the phones list it; the TV shows it in a bubble). */
  function chat(from, text, tone) {
    const m = { id: id('m'), t: now, from: from || null, text: String(text).slice(0, 400), tone };
    s.chat = [...s.chat, m].slice(-20);
    emit({ kind: 'chat', from: m.from, name: from ? crawlerDef(from)?.name : '', text: m.text, tone });
  }
  // a search is done: what they found goes to them (and their phone alone shows what it was)
  function settleSearch(x, ok) {
    const poi = poisOf(idx.scenes.get(x.sceneId)).find((p) => p.id === x.poiId);
    x.status = 'done';
    x.ok = !!ok;
    if (ok && poi) {
      for (const g of poi.give) if (idx.items.has(g.itemId)) addItem(x.crawlerId, g.itemId, g.qty);
      if (poi.loot && idx.lootBoxes.has(poi.loot)) live(x.crawlerId).pendingLoot.push({ id: id('l'), lootBoxId: poi.loot });
      if (poi.refill === 'mana') live(x.crawlerId).mana = crawlerDef(x.crawlerId).mana?.max ?? live(x.crawlerId).mana;
    }
    emit({ kind: 'find', crawlerId: x.crawlerId, searchId: x.id, ok: !!ok });
    log(`${crawlerDef(x.crawlerId).name} searched ${poi?.label ?? x.poiId}: ${ok ? 'found something' : 'nothing'} (private to them)`);
  }
  function vetMark(sceneId, key) {
    if (!key) return;
    const k = `${sceneId}/${key}`;
    if (!s.veteran.done.includes(k)) s.veteran.done = [...s.veteran.done, k].slice(-300);
  }
  /** The number a roll needed (for the recap lines), or null. */
  const needFor = (roll) => (Number.isFinite(roll.difficulty) ? roll.difficulty : null);
  const rollerName = (roll) => (roll.crawlerId ? crawlerDef(roll.crawlerId)?.name : roll.rollerName) || 'GM';

  /** What an announced d20 roll does. Called when the GM announces it (or closes its Intervene window). */
  function applyOutcome(r) {
    r.decided = true;
    r.window = false;
    const ok = isSuccess(r.degree);
    if (r.purpose === 'check' && r.search) {
      // a point of interest's search roll: how it went decides what they find
      const x = s.searches.find((y) => y.id === r.search);
      if (x) settleSearch(x, ok);
      return;
    }
    if (r.purpose === 'check' && r.queueId) {
      // a player's "Other" action that needed a roll: done, with how it went
      const q = s.queue.find((x) => x.id === r.queueId);
      if (q) { s.queue = s.queue.filter((x) => x !== q); log(`${crawlerDef(q.crawlerId).name}: ${q.summary} → ${degreeName(r.degree, rules)}`); }
      return;
    }
    if (r.purpose === 'evade') {
      const inc = findAttack(r.incomingId);
      if (!inc) return;
      inc.rollId = null;
      const attacker = describeTarget(s, idx, inc.attackerId);
      // the Evade roll, for the round's recap ("Rosa's Evade 9 ✗ · Shiv 6")
      inc.evade = { total: r.total, natural: r.result?.natural ?? null, ok, need: needFor(r) };
      if (ok) {
        inc.result = 'evaded';
        inc.status = inc.area ? 'hit' : 'evaded';
        if (r.degree === 'crit' || r.degree === 'amazing') {
          giveEffect(inc.targetId, { name: `Advantage vs ${attacker?.name ?? 'that foe'}`, kind: 'buff', text: 'On your next attack against them.' }, { adv: 'adv', on: 'attack', vsId: inc.attackerId, once: true, endsOn: 'combat' });
        }
        emit({ kind: 'evaded', targetId: inc.targetId, name: rollerName(r), attacker: attacker?.name ?? 'the attack', half: inc.area, attackerId: inc.attackerId, attack: { name: inc.attackName }, roll: inc.evade });
      } else {
        inc.result = 'hit';
        inc.status = 'hit';
        if (r.degree === 'major') { inc.extra = floor(); inc.injury = 'minor-injury'; }
        if (r.degree === 'fumble') { inc.double = true; inc.injury = 'major-injury'; }
        inc.freeFailed = inc.free && inc.tries === 1;
        emit({ kind: 'hit', attacker: attacker?.name ?? 'Someone', target: rollerName(r), targetId: inc.targetId, attackerId: inc.attackerId, attack: { name: inc.attackName } });
      }
      return;
    }
    if (r.purpose === 'to-hit') {
      const attacker = describeTarget(s, idx, r.attackerId);
      const target = describeTarget(s, idx, r.targetId);
      if (ok) {
        emit({ kind: 'hit', attacker: attacker?.name ?? 'Someone', target: target?.name ?? 'someone', targetId: r.targetId, degree: r.degree, attackerId: r.attackerId ?? null, attack: r.attack ? { name: r.attack.name, type: r.attack.type || null } : null });
        // big hits on a monster are remembered for the GM's prompts (a boss reacting to the first one)
        const m = s.encounter?.monsters[r.targetId];
        if (m && (r.degree === 'crit' || r.degree === 'amazing')) s.encounter.bigHits = [...(s.encounter.bigHits || []), { id: r.targetId, monsterId: m.monsterId, by: r.attackerId, round: s.encounter.round }];
        let expr = r.attack.damage;
        let note = '';
        if (r.degree === 'crit') { expr = doubleDice(expr); note = ' (double dice!)'; }
        if (r.degree === 'amazing') { expr = withMod(expr, floor()); note = ` (+${floor()})`; }
        requestRoll({ crawlerId: r.crawlerId, rollerName: r.rollerName, label: `${r.attack.name}: damage to ${target?.name ?? 'target'}${note}`, expr, purpose: 'damage', queueId: r.queueId, attackerId: r.attackerId, targetId: r.targetId, attack: r.attack, hitRoll: { total: r.total, natural: r.result?.natural ?? null, need: needFor(r) } });
      } else {
        emit({ kind: 'miss', attacker: attacker?.name ?? 'Someone', target: target?.name ?? 'someone', targetId: r.targetId, degree: r.degree, attackerId: r.attackerId ?? null, attack: r.attack ? { name: r.attack.name, type: r.attack.type || null, effects: r.attack.effects || '' } : null, roll: { total: r.total, natural: r.result?.natural ?? null, need: needFor(r) } });
        log(`${attacker?.name} missed ${target?.name} (${degreeName(r.degree, rules)})`);
        if (r.queueId) s.queue = s.queue.filter((x) => x.id !== r.queueId);
      }
    }
  }

  try {
    switch (action.type) {
      // ------------------------------------------------------------------ players joining
      case 'claim': {
        const c = live(action.crawlerId);
        if (!c) return fail('no such crawler');
        if (by === 'gm') return fail('claim comes from a phone');
        if (c.claimedBy && c.claimedBy !== by) {
          // someone else is playing them: ask their phone first (it's granted if nobody answers)
          s.takeovers[action.crawlerId] = { by, at: now };
          emit({ kind: 'takeover-asked', crawlerId: action.crawlerId, name: crawlerDef(action.crawlerId).name });
          log(`Another phone asks to play ${crawlerDef(action.crawlerId).name}`);
          break;
        }
        delete s.takeovers[action.crawlerId];
        // this phone picked someone: any other crawler it asked to take over stays where it is
        for (const [k, t] of Object.entries(s.takeovers)) if (t.by === by) delete s.takeovers[k];
        for (const other of Object.values(s.crawlers)) if (other.claimedBy === by) other.claimedBy = null;
        c.claimedBy = by;
        c.absent = false;
        // a player picked the veteran up: it's theirs now, an ordinary crawler
        if (s.veteran?.crawlerId === action.crawlerId) { s.veteran = null; log(`${crawlerDef(action.crawlerId).name} is a player's crawler now: no veteran`); }
        emit({ kind: 'joined', crawlerId: action.crawlerId, name: crawlerDef(action.crawlerId).name });
        log(`${crawlerDef(action.crawlerId).name} joined from a phone`);
        break;
      }
      case 'release': {
        const c = live(action.crawlerId);
        if (!c || !owns(action.crawlerId)) return fail('not your crawler');
        c.claimedBy = null;
        c.away = false;
        // someone was waiting to take them over: they're theirs now
        const t = s.takeovers[action.crawlerId];
        if (t) {
          delete s.takeovers[action.crawlerId];
          for (const other of Object.values(s.crawlers)) if (other.claimedBy === t.by) other.claimedBy = null;
          c.claimedBy = t.by;
          emit({ kind: 'takeover-done', crawlerId: action.crawlerId, name: crawlerDef(action.crawlerId).name, to: t.by });
        }
        break;
      }
      case 'takeover-answer': {
        const cid = action.crawlerId;
        const t = s.takeovers[cid];
        if (!t) return fail('nobody is asking for that crawler');
        if (!owns(cid)) return fail('not your crawler');
        delete s.takeovers[cid];
        const name = crawlerDef(cid).name;
        if (action.ok) {
          for (const other of Object.values(s.crawlers)) if (other.claimedBy === t.by) other.claimedBy = null;
          live(cid).claimedBy = t.by;
          live(cid).away = false;
          emit({ kind: 'takeover-done', crawlerId: cid, name, to: t.by, timeout: !!action.timeout });
          log(`${name} moved to another phone${action.timeout ? ' (nobody answered on the old one)' : ''}`);
        } else {
          emit({ kind: 'takeover-refused', crawlerId: cid, name, to: t.by });
          log(`${name}'s player said no to handing them over`);
        }
        break;
      }
      case 'away': {
        const cid = action.crawlerId;
        if (!live(cid) || !owns(cid)) return fail('not your crawler');
        live(cid).away = !!action.away;
        emit({ kind: 'away', crawlerId: cid, name: crawlerDef(cid).name, away: !!action.away });
        log(`${crawlerDef(cid).name} ${action.away ? 'stepped away' : 'is back'}`);
        settleVote();
        break;
      }
      case 'absent': {
        const c = live(action.crawlerId);
        if (!c) return fail('no such crawler');
        c.absent = !!action.absent;
        log(`${crawlerDef(action.crawlerId).name} is ${c.absent ? 'sitting out' : 'back in'}`);
        break;
      }

      // ------------------------------------------------------------------ scene, screens, timer, clock
      case 'beat': {
        // the GM ticks (or unticks) a step of a scene's checklist
        const scene = idx.scenes.get(action.sceneId);
        const i = Number(action.index);
        if (!scene || !Number.isInteger(i) || i < 0 || i >= (scene.beats || []).length) return fail('no such step');
        s.beats = { ...(s.beats || {}) };
        const done = new Set(s.beats[action.sceneId] || []);
        if (action.done === false) done.delete(i); else { done.add(i); s.wander = null; }
        s.beats[action.sceneId] = [...done].sort((a, b) => a - b);
        break;
      }
      case 'read-aloud': {
        // the narrator read these paragraphs of a scene's Read aloud box
        const scene = idx.scenes.get(action.sceneId);
        const n = scene?.readAloud?.length || 0;
        const paras = (Array.isArray(action.paras) ? action.paras : []).map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i < n);
        if (!paras.length) return fail('no such paragraph');
        s.readAloud = { ...(s.readAloud || {}) };
        s.readAloud[action.sceneId] = [...new Set([...(s.readAloud[action.sceneId] || []), ...paras])].sort((a, b) => a - b);
        break;
      }
      case 'fight-tick': {
        // the GM has dealt with one of the fight prompts (guide.js), so it stops showing
        const e = enc();
        if (!e) return fail('no fight running');
        if (!action.key || typeof action.key !== 'string') return fail('nothing to tick');
        if (!(e.ticked || []).includes(action.key)) e.ticked = [...(e.ticked || []), action.key];
        break;
      }
      case 'set-scene':
        if (!idx.scenes.has(action.sceneId)) return fail('no such scene');
        s.sceneId = action.sceneId;
        s.proposals = {};
        s.wander = null;
        s.exploring = null;
        s.chase = null;
        s.staging = null;
        s.roam = null;
        // a scene with a battle map: the party walks onto it (the TV shows where everyone is)
        if (s.tv.mode !== 'lobby') placeTokens(s.sceneId, partyTokens(), (g) => g.party);
        // the last scene's NPC doesn't follow the party onto the table
        if (s.table.mode === 'npc') s.table = { mode: 'idle', npcId: null, line: '' };
        // nor does whatever the veteran was beckoning at
        if (s.veteran) s.veteran.lead = null;
        log(`Scene: ${idx.scenes.get(action.sceneId).title}`);
        break;
      case 'chase-move': {
        // the chase's runners move along its route (autopilot works out where: chase.js), and the TV
        // plays the leg's hazard and how each runner did
        const sceneId = action.sceneId || s.sceneId;
        const g = sceneGrid(sceneId);
        if (!g) return fail('this scene has no battle map');
        const board = boardOf(sceneId);
        const run = s.chase?.sceneId === sceneId ? s.chase : { sceneId, at: {}, played: [] };
        for (const m of action.moves || []) {
          const id = String(m.tokenId || '');
          const ok = id.startsWith('q:') ? idx.monsters.has(id.slice(2).split(':')[0]) : tokenExists(id);
          if (!ok) return fail(`no such token: ${id}`);
          const cell = { col: m.col, row: m.row };
          if (!isOpen(g, cell)) return fail('nobody can stand there: it’s not floor on this map');
          board[id] = cell;
          run.at[id] = Number(m.at) || 0;
        }
        for (const id of action.remove || []) { delete board[id]; delete run.at[id]; }
        if (action.played && !run.played.includes(action.played)) run.played.push(action.played);
        s.chase = action.end ? null : run;
        if (action.end) for (const id of Object.keys(board)) if (id.startsWith('q:')) delete board[id];
        const at = (c) => ({ col: c.col, row: c.row, ...center(g, c) });
        if (action.hazard || action.marks?.length) {
          emit({ kind: 'chase', sceneId,
            hazard: action.hazard ? { fx: action.hazard.fx, cells: (action.hazard.cells || []).filter((c) => inBounds(g, c)).map(at) } : null,
            marks: (action.marks || []).filter((k) => board[k.tokenId]).map((k) => ({ tokenId: k.tokenId, text: String(k.text), tone: k.tone || 'even', ...at(board[k.tokenId]) })) });
        }
        break;
      }
      case 'walk': {
        // stage directions: tokens walk to where the story puts them (the riggers cross the bridge,
        // an NPC charges the doors), maybe with something going off on the map (chase.js works out
        // the cells). The TV and the arena walk them there along the floor.
        const sceneId = action.sceneId || s.sceneId;
        const g = sceneGrid(sceneId);
        if (!g) return fail('this scene has no battle map');
        const board = boardOf(sceneId);
        for (const m of action.moves || []) {
          const id = String(m.tokenId || '');
          if (!tokenExists(id)) return fail(`no such token: ${id}`);
          const cell = { col: m.col, row: m.row };
          if (!isOpen(g, cell)) return fail('nobody can stand there: it’s not floor on this map');
          board[id] = cell;
        }
        if (Number.isInteger(action.index)) s.staging = { sceneId, index: action.index, cells: Object.fromEntries((action.moves || []).map((m) => [String(m.tokenId), { col: m.col, row: m.row }])) };
        if (action.fx?.fx) emit({ kind: 'stage', sceneId, hazard: { fx: action.fx.fx, cells: (action.fx.cells || []).filter((c) => inBounds(g, c)).map((c) => ({ col: c.col, row: c.row, ...center(g, c) })) }, marks: [] });
        break;
      }
      case 'explore': {
        // the scene's story is done: the party looks around until they walk out one of its doors
        const g = sceneGrid(action.sceneId || s.sceneId);
        if (!g?.exits?.length) return fail('this scene’s map has no way out marked');
        s.exploring = action.sceneId || s.sceneId;
        emit({ kind: 'explore', sceneId: s.exploring, exits: g.exits.map((e) => e.label) });
        break;
      }
      case 'tv':
        s.tv = { mode: action.mode };
        // off the lobby: the game starts, and the party stands on the scene's map (if it has one)
        if (action.mode !== 'lobby') placeTokens(s.sceneId, partyTokens(), (g) => g.party);
        break;
      case 'table':
        s.table = { mode: action.mode, npcId: action.npcId ?? null, line: action.line ?? '' };
        break;
      case 'timer':
        // race: a countdown the story runs against (the floor collapsing): the game goes on while it
        // ticks, and `done` is what the TV says once it has run out
        s.timer = action.clear ? null : {
          endsAt: now + Math.round(action.minutes * 60000), label: action.label || 'Time left',
          ...(action.race ? { race: true, done: String(action.done || 'Time’s up!') } : {}),
        };
        break;
      case 'clock': {
        if (action.floor !== undefined) {
          const f = Math.max(1, Math.round(Number(action.floor) || 1));
          if (f !== s.clock.floor) { s.clock.floor = f; s.clock.hoursLeft = rules.floorHours?.[f] ?? s.clock.hoursLeft; log(`Floor ${f}`); }
        }
        if (action.hoursLeft !== undefined) s.clock.hoursLeft = action.hoursLeft === null ? null : Math.max(0, Number(action.hoursLeft) || 0);
        if (action.advance) spendHours(Number(action.advance) || 0);
        break;
      }
      case 'rest': {
        const rest = rules.rests?.[action.kind];
        if (!rest) return fail('no such rest');
        restHeal(action.kind, rest, action.crawlerIds);
        spendHours(rest.hours || 0);
        emit({ kind: 'rest', label: rest.label || action.kind, hours: rest.hours || 0 });
        log(`${rest.label || action.kind} (${rest.hours || 0} h)`);
        break;
      }

      // ---- resting as a group: every player votes yes, then the GM (or autopilot) approves
      case 'rest-propose': {
        const cid = action.crawlerId;
        if (!live(cid) || !owns(cid)) return fail('not your crawler');
        const rest = rules.rests?.[action.kind];
        if (!rest) return fail('no such rest');
        if (s.encounter) return fail('Not in the middle of a fight!');
        if (s.resting) return fail('You’re already resting');
        if (s.restVote) return fail('There’s already a rest vote going');
        if (now < (s.restCooldownUntil || 0)) return fail(`The GM just said no. Ask again in ${Math.ceil((s.restCooldownUntil - now) / 60000)} min.`);
        s.restVote = { id: id('v'), kind: action.kind, by: cid, at: now, until: now + REST_VOTE_MS, votes: { [cid]: true }, status: 'voting' };
        emit({ kind: 'rest-vote', crawlerId: cid, name: crawlerDef(cid).name, label: rest.label || action.kind, hours: rest.hours || 0 });
        log(`${crawlerDef(cid).name} wants a ${rest.label || action.kind}: voting`);
        settleVote();
        break;
      }
      case 'rest-vote': {
        const v = s.restVote;
        if (!v || v.status !== 'voting' || (action.voteId && action.voteId !== v.id)) return fail('that vote is over');
        const cid = action.crawlerId;
        if (!live(cid) || !owns(cid)) return fail('not your crawler');
        if (!voters(s).includes(cid)) return fail('you don’t have a vote right now');
        if (action.yes) { v.votes[cid] = true; settleVote(); break; }
        s.restVote = null;
        emit({ kind: 'rest-vote-failed', name: crawlerDef(cid).name, reason: `${crawlerDef(cid).name} wants to keep going` });
        log(`Rest vote: ${crawlerDef(cid).name} said no`);
        break;
      }
      case 'rest-cancel': {
        const v = s.restVote;
        if (!v) return fail('no rest vote going');
        if (by !== 'gm' && !owns(v.by)) return fail('only the one who asked can call it off');
        s.restVote = null;
        emit({ kind: 'rest-vote-failed', reason: 'The rest was called off' });
        break;
      }
      case 'rest-vote-expire': {
        const v = s.restVote;
        if (!v || v.status !== 'voting' || now < v.until) return fail('the vote is still open');
        s.restVote = null;
        emit({ kind: 'rest-vote-failed', reason: 'Not everyone answered in time' });
        log('Rest vote ran out of time');
        break;
      }
      case 'rest-decide': {
        const v = s.restVote;
        if (!v || v.status !== 'gm') return fail('nobody is asking to rest');
        if (action.approve) { startRest(v.kind, action.plan); break; }
        s.restVote = null;
        s.restCooldownUntil = now + REST_COOLDOWN_MS;
        const text = String(action.say || 'There’s no time for that. Keep moving.').slice(0, 400);
        emit({ kind: 'rest-denied', text, npcId: action.npcId && idx.npcs.has(action.npcId) ? action.npcId : null });
        s.feed.push({ t: now, kind: 'announce', title: '😴 No rest', text });
        if (s.feed.length > 30) s.feed.shift();
        if (action.npcId && idx.npcs.has(action.npcId)) s.table = { mode: 'npc', npcId: action.npcId, line: String(action.line || '') };
        bumpNudge();
        log(`Rest: no. ${text}`);
        break;
      }
      case 'rest-start':
        startRest(action.kind, action.plan);
        break;
      case 'rest-hour': {
        const r = s.resting;
        if (!r) return fail('nobody is resting');
        if (now < r.nextAt && !action.force) return fail('not an hour yet');
        r.done += 1;
        spendHours(1);
        if (r.done >= r.hours) {
          s.resting = null;
          restHeal(r.kind, rules.rests[r.kind]);
          emit({ kind: 'rest', label: r.label, hours: r.hours });
          log(`${r.label} (${r.hours} h): done`);
        } else r.nextAt = now + restPace(r.hours);
        break;
      }
      case 'rest-interrupt':
        interruptRest(String(action.reason || 'Something’s coming!').slice(0, 200));
        break;
      case 'rest-wake': {
        if (!s.resting) return fail('nobody is resting');
        if (!live(action.crawlerId) || !owns(action.crawlerId)) return fail('not your crawler');
        interruptRest(`${crawlerDef(action.crawlerId).name} got everyone up early`);
        break;
      }
      case 'nudge': {
        // keep the action moving (p. 9 of the adventure): a System message, maybe an NPC pushing them on
        const text = String(action.text || '').trim().slice(0, 600);
        const title = String(action.title || '🧭 Keep moving').slice(0, 80);
        if (!text && !action.npcId) return fail('say something');
        bumpNudge();
        if (text) {
          emit({ kind: 'announce', title, text, nudge: true });
          s.feed.push({ t: now, kind: 'announce', title, text });
          if (s.feed.length > 30) s.feed.shift();
        }
        if (action.npcId && idx.npcs.has(action.npcId)) s.table = { mode: 'npc', npcId: action.npcId, line: String(action.line || '') };
        s.wander = null;
        log(`Nudge: ${title}${text ? ` (${text.slice(0, 60)})` : ''}`);
        break;
      }
      // ------------------------------------------------------------------ the veteran (veteran.js)
      case 'veteran-set': {
        const cid = action.crawlerId || null;
        if (!cid) { if (s.veteran) log(`${crawlerDef(s.veteran.crawlerId)?.name} is an ordinary companion again`); s.veteran = null; break; }
        if (!live(cid)) return fail('no such crawler');
        if (live(cid).claimedBy) return fail('a player has that crawler: pick a companion');
        s.veteran = { crawlerId: cid, lead: null, done: s.veteran?.done || [] };
        log(`🎓 ${crawlerDef(cid).name} is the veteran`);
        const hello = String(action.text || '').trim();
        if (hello) chat(cid, hello, 'vet');
        break;
      }
      case 'vet-say': {
        if (!s.veteran) return fail('no veteran');
        const text = String(action.text || '').trim();
        if (text) chat(s.veteran.crawlerId, text, 'vet');
        if (action.key) vetMark(action.sceneId || s.sceneId, action.key);
        break;
      }
      case 'vet-lead': {
        if (!s.veteran) return fail('no veteran');
        const str = (x, n) => String(x || '').trim().slice(0, n);
        s.veteran.lead = { id: id('L'), sceneId: action.sceneId || s.sceneId, key: str(action.key, 80), at: now, stage: 'open', by: null, text: str(action.text, 400), button: str(action.button, 60) || 'Do it', act: str(action.act, 120), line: str(action.line, 400), title: str(action.title, 80) };
        if (s.veteran.lead.text) chat(s.veteran.crawlerId, s.veteran.lead.text, 'vet');
        break;
      }
      case 'vet-hint': {
        const L = s.veteran?.lead;
        if (!L || L.by) return fail('nothing to hint at');
        L.stage = 'hint';
        L.at = now;
        const text = String(action.text || '').trim().slice(0, 400);
        if (text) { L.text = text; chat(s.veteran.crawlerId, text, 'vet'); }
        break;
      }
      case 'vet-follow': {
        // a crawler takes the veteran's lead (a phone's button, walking over), or the veteran does it
        const L = s.veteran?.lead;
        if (!L || (action.key && action.key !== L.key)) return fail('that lead has gone');
        if (L.by) return fail(`${crawlerDef(L.by)?.name ?? 'Someone'} is already on it`);
        const cid = action.crawlerId;
        if (!live(cid) || live(cid).absent || !owns(cid)) return fail('not your crawler');
        if (live(cid).hp <= 0) return fail('You’re at 0 health');
        L.by = cid;
        L.at = now;
        const vet = cid === s.veteran.crawlerId;
        if (vet && L.line) chat(cid, L.line, 'vet');
        else chat(cid, `${crawlerDef(cid).name} ${L.act || `goes for it: ${L.button}`}`, 'act');
        log(`${crawlerDef(cid).name} takes the lead: ${L.button}`);
        break;
      }
      // ------------------------------------------------------------------ your own spot on the map (roam.js)
      case 'poi-search': {
        // a crawler searches a point of interest they're standing next to
        const sceneId = s.sceneId;
        const poi = poisOf(idx.scenes.get(sceneId)).find((p) => p.id === action.poiId);
        if (!poi) return fail('nothing like that here');
        const cid = action.crawlerId;
        if (!live(cid) || live(cid).absent || !owns(cid)) return fail('not your crawler');
        if (live(cid).hp <= 0) return fail('You’re at 0 health');
        const cell = boardOf(sceneId)[crawlerTarget(cid)] || null;
        const why = cantSearch(s, sceneId, poi, cid, sceneGrid(sceneId), by === 'gm' ? poi : cell);
        if (why) return fail(why);
        const x = { id: id('sr'), sceneId, poiId: poi.id, crawlerId: cid, at: now, status: 'rolling', ok: null, rollId: null, shared: false };
        s.searches = [...s.searches, x].slice(-80);
        // everyone sees that they searched it, not what they found
        chat(cid, `${crawlerDef(cid).name} ${poi.act}`, 'act');
        if (poi.roll) {
          const spec = poi.roll;
          const def = crawlerDef(cid);
          const skill = spec.skill ? (def.skills || []).find((k) => k.name.toLowerCase() === String(spec.skill).toLowerCase()) : null;
          const statMod = (k) => def.stats?.[k]?.mod ?? 0;
          const expr = skill?.stat ? withMod('1d20', (skill.rank || 0) + statMod(skill.stat)) : withMod('1d20', statMod(spec.stat));
          const untrained = spec.skill && !skill?.stat && spec.untrained !== 'ok';
          const d = Number(spec.difficulty);
          const difficulty = Number.isFinite(d) && spec.difficulty !== '' && spec.difficulty !== null ? d : difficultyFor(spec.difficulty === 'skill' ? 'unopposed' : 'stat', floor(), 0, rules.difficultyBase);
          const r = requestRoll({ crawlerId: cid, label: `${spec.skill || STAT_NAMES[spec.stat] || 'Search'}: ${poi.label}`, expr, purpose: 'check', difficulty, statCheck: !spec.skill, search: x.id }, { rollerCid: cid, on: 'check', adv: untrained ? 'dis' : spec.adv || null });
          x.rollId = r.id;
        } else settleSearch(x, true);
        break;
      }
      case 'poi-share': {
        // the finder tells the party what they found: it goes to everyone's chat and the TV
        const x = s.searches.find((y) => y.id === action.searchId);
        if (!x || x.status !== 'done') return fail('nothing to share yet');
        if (!owns(x.crawlerId)) return fail('that’s not your find');
        if (x.shared) break;
        x.shared = true;
        const poi = poisOf(idx.scenes.get(x.sceneId)).find((p) => p.id === x.poiId);
        const what = x.ok ? poi?.find : poi?.miss || 'Nothing there.';
        chat(x.crawlerId, `${crawlerDef(x.crawlerId).name} (${poi?.label ?? 'a find'}): ${what || 'found something.'}`, 'find');
        break;
      }
      case 'roam': {
        // free roam: everyone moves on their own until the gate (roam.js)
        const sceneId = action.sceneId || s.sceneId;
        if (!idx.scenes.has(sceneId)) return fail('no such scene');
        const g = sceneGrid(sceneId);
        if (!g) return fail('free roam needs a battle map');
        const gate = (action.gate || []).map((c) => (Array.isArray(c) ? { col: c[0], row: c[1] } : c)).filter((c) => c && inBounds(g, c));
        const minutes = Number(action.minutes) || 0;
        s.roam = {
          sceneId, index: Number.isInteger(action.index) && action.index >= 0 ? action.index : null, at: now,
          title: String(action.title || 'Free roam').slice(0, 80), text: String(action.text || '').slice(0, 600),
          gate, label: String(action.label || '').slice(0, 60), until: minutes > 0 ? now + Math.round(minutes * 60000) : null, leave: {}, leaveAt: null,
        };
        s.proposals = {};
        emit({ kind: 'roam', sceneId, title: s.roam.title });
        log(`🧭 Free roam${gate.length ? ` (gather at ${s.roam.label || 'the gate'})` : ''}`);
        break;
      }
      case 'roam-leave': {
        // "Let's move on": the others get ROAM_LEAVE_MS to finish up (sooner once they all agree)
        const r = s.roam;
        if (!r) return fail('nobody’s roaming');
        const cid = action.crawlerId;
        if (!live(cid) || !owns(cid)) return fail('not your crawler');
        if (action.cancel) {
          delete r.leave[cid];
          if (!Object.keys(r.leave).length) r.leaveAt = null;
          break;
        }
        if (r.leave[cid]) break;
        r.leave[cid] = now;
        const players = Object.entries(s.crawlers).filter(([, c]) => c.claimedBy && !c.away && !c.absent && c.hp > 0).map(([k]) => k);
        r.leaveAt = players.every((k) => r.leave[k]) ? now : r.leaveAt || now + ROAM_LEAVE_MS;
        chat(cid, `${crawlerDef(cid).name} is ready to move on.`, 'act');
        break;
      }
      case 'roam-end': {
        const r = s.roam;
        if (!r) return fail('nobody’s roaming');
        s.roam = null;
        // the roam was a step of the scene: it's done
        if (Number.isInteger(r.index)) {
          s.beats = { ...(s.beats || {}) };
          s.beats[r.sceneId] = [...new Set([...(s.beats[r.sceneId] || []), r.index])].sort((a, b) => a - b);
        }
        emit({ kind: 'roam-end', sceneId: r.sceneId, why: String(action.why || '') });
        log('🧭 Free roam is over');
        break;
      }
      case 'station-pick': {
        // a chase leg: a player picks their job (roam.js); the companions take what's left
        const p = s.prompt;
        if (!p?.stations || (action.promptId && action.promptId !== p.id)) return fail('no roles to pick right now');
        if (p.rolled) return fail('too late: the rolls are under way');
        const cid = action.crawlerId;
        if (!live(cid) || live(cid).absent || !owns(cid)) return fail('not your crawler');
        const st = action.stationId ? p.stations.find((x) => x.id === action.stationId) : null;
        if (action.stationId && !st) return fail('no such role');
        p.picks = { ...(p.picks || {}) };
        if (st) p.picks[cid] = st.id; else delete p.picks[cid];
        break;
      }
      case 'station-assign': {
        // autopilot (or the GM) puts the crawlers nobody placed on a station
        const p = s.prompt;
        if (!p?.stations) return fail('no roles on this card');
        p.picks = { ...(p.picks || {}) };
        for (const [cid, sid] of Object.entries(action.picks || {})) if (live(cid) && p.stations.some((x) => x.id === sid)) p.picks[cid] = sid;
        break;
      }
      case 'vet-done': {
        if (!s.veteran) return fail('no veteran');
        vetMark(action.sceneId || s.veteran.lead?.sceneId || s.sceneId, action.key || s.veteran.lead?.key);
        s.veteran.lead = null;
        const say = String(action.say || '').trim();
        if (say) chat(s.veteran.crawlerId, say, 'vet');
        break;
      }

      case 'give': {
        const cid = action.crawlerId;
        const to = action.toId;
        if (!live(cid) || !owns(cid)) return fail('not your crawler');
        if (!live(to) || live(to).absent || to === cid) return fail('give it to who?');
        const slot = live(cid).inventory.find((x) => x.itemId === action.itemId);
        if (!slot) return fail('item not in inventory');
        if (s.encounter && live(cid).hp <= 0) return fail('You’re at 0 health: no actions until someone heals you');
        spendAction(cid, 'handing something over');
        const qty = Math.max(1, Math.min(slot.qty, Math.round(Number(action.qty) || 1)));
        removeItem(cid, action.itemId, qty);
        addItem(to, action.itemId, qty);
        emit({ kind: 'gave', crawlerId: cid, toId: to, from: crawlerDef(cid).name, to: crawlerDef(to).name, item: itemName(action.itemId), qty });
        log(`${crawlerDef(cid).name} gave ${qty > 1 ? `${qty}× ` : ''}${itemName(action.itemId)} to ${crawlerDef(to).name}`);
        break;
      }

      // ------------------------------------------------------------------ show moments
      case 'announce': {
        const title = action.title || 'Attention, crawlers';
        emit({ kind: 'announce', title, text: action.text || '' });
        s.feed.push({ t: now, kind: 'announce', title, text: action.text || '' });
        if (s.feed.length > 30) s.feed.shift();
        log(`Announcement: ${title}`);
        break;
      }
      case 'award-achievement': {
        const base = action.achievementId ? idx.achievements.get(action.achievementId) : action;
        if (!base?.title) return fail('achievement needs a title');
        const names = [];
        for (const cid of action.crawlerIds || []) {
          if (!live(cid)) continue;
          live(cid).achievements.push({ id: id('a'), title: base.title, text: base.text || '', reward: base.reward || '', t: now });
          names.push(crawlerDef(cid).name);
          // the reward itself, when the pack spells it out: AI Favor, and/or a loot box waiting on their phone
          if (Number(base.favor) > 0) live(cid).favor += Math.round(Number(base.favor));
          const box = base.lootBoxId && idx.lootBoxes.get(base.lootBoxId);
          if (box) live(cid).pendingLoot.push({ id: id('l'), lootBoxId: box.id });
        }
        if (!names.length) return fail('pick at least one crawler');
        emit({ kind: 'achievement', crawlerIds: action.crawlerIds, names, title: base.title, text: base.text || '', reward: base.reward || '', ...(action.carded ? { carded: true } : {}) });
        log(`Achievement "${base.title}" → ${names.join(', ')}${Number(base.favor) > 0 ? ` (+${base.favor} AI Favor)` : ''}${base.lootBoxId ? ` (+ ${idx.lootBoxes.get(base.lootBoxId)?.name ?? 'a box'})` : ''}`);
        break;
      }
      case 'give-loot': {
        const box = idx.lootBoxes.get(action.lootBoxId);
        if (!box || !live(action.crawlerId)) return fail('no such loot box or crawler');
        live(action.crawlerId).pendingLoot.push({ id: id('l'), lootBoxId: box.id });
        emit({ kind: 'loot-given', crawlerId: action.crawlerId, name: crawlerDef(action.crawlerId).name, box: box.name, tier: box.tier });
        log(`${crawlerDef(action.crawlerId).name} received a ${box.name}`);
        break;
      }
      case 'open-loot': {
        if (!owns(action.crawlerId)) return fail('not your crawler');
        const c = live(action.crawlerId);
        const i = c.pendingLoot.findIndex((x) => x.id === action.pendingId);
        if (i < 0) return fail('that box is already open');
        // the rules: a loot box only opens in a saferoom. The GM can still open one anywhere.
        if (by !== 'gm' && !lootOpensHere(idx, s.sceneId)) return fail('Loot boxes only open in a saferoom. Hang on to it until you reach one.');
        const box = idx.lootBoxes.get(c.pendingLoot[i].lootBoxId);
        c.pendingLoot.splice(i, 1);
        const items = (box?.items || []).map((x) => ({ itemId: x.itemId, qty: x.qty ?? 1, name: itemName(x.itemId), rarity: idx.items.get(x.itemId)?.rarity || '' }));
        for (const x of items) addItem(action.crawlerId, x.itemId, x.qty);
        emit({ kind: 'loot-open', crawlerId: action.crawlerId, name: crawlerDef(action.crawlerId).name, box: box?.name ?? 'Loot box', tier: box?.tier, items });
        log(`${crawlerDef(action.crawlerId).name} opened ${box?.name}: ${items.map((x) => `${x.qty}× ${x.name}`).join(', ') || 'nothing!'}`);
        break;
      }
      case 'boss-intro': {
        const m = idx.monsters.get(action.monsterId);
        if (!m) return fail('no such monster');
        emit({ kind: 'boss', monsterId: m.id, name: m.name, portrait: m.portrait || '', title: m.boss?.title || 'Boss', intro: m.boss?.intro || m.description || '', look: m.look || null, size: m.size ?? '', description: m.description || '' });
        break;
      }

      // ------------------------------------------------------------------ gear
      case 'give-item':
        if (!live(action.crawlerId) || !getItemDef(s, idx, action.itemId)) return fail('no such crawler or item');
        addItem(action.crawlerId, action.itemId, action.qty || 1);
        log(`${crawlerDef(action.crawlerId).name} got ${itemName(action.itemId)}`);
        break;
      case 'create-item': {
        if (!live(action.crawlerId)) return fail('no such crawler');
        const clean = sanitizeCustomItem(action.item, { floor: floor(), idPrefix: `ai${s.seq + 1}` });
        if (!clean) return fail('invalid item');
        s.customItems[clean.id] = clean;
        addItem(action.crawlerId, clean.id, Math.max(1, Math.min(5, Math.round(Number(action.qty) || 1))));
        log(`${crawlerDef(action.crawlerId).name} acquired ${clean.name} (${clean.rarity})`);
        break;
      }
      case 'remove-item':
        if (!live(action.crawlerId) || !removeItem(action.crawlerId, action.itemId, action.qty || 1)) return fail('item not in inventory');
        break;
      case 'equip': {
        if (!owns(action.crawlerId)) return fail('not your crawler');
        const eq = applyEquipSlotRules(live(action.crawlerId).inventory, action.itemId, !!action.equipped, (itemId) => getItemDef(s, idx, itemId));
        if (!eq.ok) return fail(eq.error);
        break;
      }

      // ------------------------------------------------------------------ health, mana, effects, actions, favor
      case 'hp': {
        const t = describeTarget(s, idx, action.targetId);
        if (!t) return fail('no such target');
        const r = setHp(action.targetId, action.set ?? t.hp + action.delta);
        if (r.change < 0) emit({ kind: 'damage', targetId: r.id, name: r.name, amount: -r.change });
        if (r.change > 0) emit({ kind: 'heal', targetId: r.id, name: r.name, amount: r.change });
        break;
      }
      case 'mana': {
        const c = live(action.crawlerId);
        const def = crawlerDef(action.crawlerId);
        if (!c) return fail('no such crawler');
        c.mana = Math.max(0, Math.min(def.mana?.max ?? 0, c.mana + action.delta));
        break;
      }
      case 'actions': {
        const c = live(action.crawlerId);
        if (!c) return fail('no such crawler');
        c.actions = Math.max(0, Math.min(9, c.actions + (Number(action.delta) || 0)));
        break;
      }
      case 'favor': {
        const c = live(action.crawlerId);
        if (!c) return fail('no such crawler');
        c.favor = action.set !== undefined ? Math.max(0, Number(action.set) || 0) : Math.max(0, c.favor + (Number(action.delta) || 0));
        break;
      }
      case 'effect-add': {
        const list = effectsOf(action.targetId);
        if (!list) return fail('no such target');
        const base = action.effectId ? idx.effects.get(action.effectId) : { name: String(action.name || '').trim().slice(0, 60), kind: action.kind, text: String(action.text || '').trim().slice(0, 200) };
        if (!base?.name) return fail('the effect needs a name');
        const extra = {};
        if (Number.isFinite(action.penalty)) extra.penalty = action.penalty;
        if (action.adv === 'adv' || action.adv === 'dis') extra.adv = action.adv;
        if (action.rounds) extra.rounds = Number(action.rounds);
        const e = giveEffect(action.targetId, base, extra);
        if (!e) return fail(`${targetName(action.targetId)} already has ${base.name} (it doesn't stack)`);
        emit({ kind: 'effect', targetId: action.targetId, name: targetName(action.targetId), effect: e.name, effectKind: e.kind });
        log(`${targetName(action.targetId)}: ${e.kind === 'buff' ? '▲' : '▼'} ${e.name}`);
        break;
      }
      case 'effect-remove': {
        const list = effectsOf(action.targetId);
        if (!list) return fail('no such target');
        const i = list.findIndex((e) => e.id === action.effectId);
        if (i < 0) return fail('no such effect');
        list.splice(i, 1);
        break;
      }

      // ------------------------------------------------------------------ battle map
      case 'move-token': {
        const sceneId = by === 'gm' && action.sceneId ? action.sceneId : s.sceneId;
        const g = sceneGrid(sceneId);
        if (!g) return fail('this scene has no battle map');
        const tokenId = String(action.tokenId || '');
        if (by !== 'gm' && !(tokenId.startsWith('c:') && owns(tokenId.slice(2)))) return fail('you can only move your own crawler');
        if (by !== 'gm' && s.chase?.sceneId === sceneId) return fail('You’re in a chase: roll to keep up, and your token runs with you');
        if (!tokenExists(tokenId)) return fail('no such token');
        const cell = { col: action.col, row: action.row };
        if (!inBounds(g, cell)) return fail('that spot is off the map');
        if (!isOpen(g, cell)) return fail('nobody can stand there: it’s not floor on this map');
        const cid = tokenId.startsWith('c:') ? tokenId.slice(2) : null;
        // Out of a fight, a phone's move is a request the GM accepts, except in free roam and while
        // exploring after the story (then it's yours to wander); in a fight it happens on the spot,
        // as a Move Action (it costs an action and goes as far as the crawler's Move + Step).
        const free = !s.encounter && ((s.roam && s.roam.sceneId === sceneId) || s.exploring === sceneId || !!s.autopilot?.on);
        if (by !== 'gm' && (s.moveApproval === 'always' || (!s.encounter && !free))) {
          s.proposals[cid] = { ...cell, sceneId };
          emit({ kind: 'move-proposed', crawlerId: cid, name: crawlerDef(cid).name });
          break;
        }
        if (by !== 'gm' && cid && s.encounter?.sceneId === sceneId) {
          const err = fightMoveTo(cid, cell);
          if (err) return fail(err);
          delete s.proposals[cid];
          break;
        }
        boardOf(sceneId)[tokenId] = cell;
        if (cid) delete s.proposals[cid];
        break;
      }
      case 'fight-move': {
        // a Move Action in a fight: a phone's, or a companion's under autopilot
        const cid = action.crawlerId;
        if (!live(cid)) return fail('no such crawler');
        if (!owns(cid)) return fail('not your crawler');
        if (!s.encounter) return fail('no fight running');
        const g = sceneGrid(s.encounter.sceneId);
        const cell = { col: action.col, row: action.row };
        if (!g || !inBounds(g, cell)) return fail('that spot is off the map');
        if (!isOpen(g, cell)) return fail('nobody can stand there: it’s not floor on this map');
        const err = fightMoveTo(cid, cell);
        if (err) return fail(err);
        break;
      }
      case 'mob-move': {
        // a mob's Move (its Move, the Move's Step and the Step that comes with its attack), once a round
        const e = enc();
        if (!e) return fail('no fight running');
        const m = e.monsters[action.attackerId];
        if (!m || m.down) return fail('no such mob standing');
        const fb = fightBoard();
        if (!fb || !fb.board[m.id]) return fail('that mob isn’t on the map');
        e.moved ??= {};
        if (e.moved[m.id] === e.round) return fail(`${m.name} has already moved this round`);
        const def = idx.monsters.get(m.monsterId);
        const spot = reachable(fb.g, fb.board[m.id], mobReachFt(def), sidesFor(fb.board, m.id, fb.gone)).get(cellKey({ col: action.col, row: action.row }));
        if (!spot) return fail(`${m.name} can’t get there this round (${mobReachFt(def)} ft, and not through crawlers)`);
        e.moved[m.id] = e.round;
        fb.board[m.id] = spot.cell;
        const toward = action.toward ? targetName(action.toward) : '';
        emit({ kind: 'moved', targetId: m.id, name: m.name, ft: spot.ft, toward });
        log(`${m.name} moves ${spot.ft} ft${toward ? ` toward ${toward}` : ''}`);
        break;
      }
      case 'cancel-move': {
        if (!owns(action.crawlerId)) return fail('not your crawler');
        delete s.proposals[action.crawlerId];
        break;
      }
      case 'accept-move': {
        const ids = action.crawlerId ? [action.crawlerId] : Object.keys(s.proposals);
        for (const cid of ids) {
          const p = s.proposals[cid];
          if (!p) continue;
          delete s.proposals[cid];
          if (!live(cid) || !isOpen(sceneGrid(p.sceneId) || { cols: 0, rows: 0 }, p)) continue;
          boardOf(p.sceneId)[crawlerTarget(cid)] = { col: p.col, row: p.row };
          emit({ kind: 'move-accepted', crawlerId: cid });
        }
        break;
      }
      case 'decline-move':
        if (s.proposals[action.crawlerId]) emit({ kind: 'move-declined', crawlerId: action.crawlerId });
        delete s.proposals[action.crawlerId];
        break;
      case 'move-approval':
        s.moveApproval = action.value === 'always' ? 'always' : 'auto';
        break;
      case 'remove-token':
        delete boardOf(action.sceneId || s.sceneId)[action.tokenId];
        break;
      case 'place-party': {
        const sceneId = action.sceneId || s.sceneId;
        if (!sceneGrid(sceneId)) return fail('this scene has no battle map');
        placeTokens(sceneId, partyTokens(), (g) => g.party);
        break;
      }
      case 'npc-walk': {
        // an NPC comes up to the party on the map: appears at its grid.npcs spot (or the far side),
        // then one cell nearer each time; arrive: straight to the nearest cell beside the party
        const sceneId = action.sceneId || s.sceneId;
        const g = sceneGrid(sceneId);
        if (!g) return fail('this scene has no battle map');
        if (!idx.npcs.has(action.npcId)) return fail('no such NPC');
        const board = boardOf(sceneId);
        const key = `n:${action.npcId}`;
        const party = Object.entries(board).filter(([t]) => t.startsWith('c:') && live(t.slice(2)) && !live(t.slice(2)).absent).map(([, c]) => c);
        const taken = new Set(Object.entries(board).filter(([t]) => t !== key).map(([, c]) => cellKey(c)));
        if (!board[key]) {
          const spot = idx.scenes.get(sceneId)?.grid?.npcs?.[action.npcId];
          const far = party.length ? { col: party[0].col < g.cols / 2 ? g.cols - 1 : 0, row: party[0].row } : { col: g.cols - 1, row: Math.floor(g.rows / 2) };
          const at = nearestFree(g, spot ? { col: spot[0], row: spot[1] } : far, taken);
          if (!at) return fail('the board is full');
          board[key] = at;
          taken.add(cellKey(at));
          if (!action.arrive) break;
        }
        if (!party.length) break;
        const here = board[key];
        const next = action.arrive ? besideNearest(g, here, party, taken) : stepToward(g, here, party, taken) || besideNearest(g, here, party, taken);
        if (next && Math.min(...party.map((c) => distance(g, next, c))) < Math.min(...party.map((c) => distance(g, here, c)))) board[key] = next;
        break;
      }
      case 'clear-board':
        s.board[boardKey(idx, action.sceneId || s.sceneId)] = {};
        for (const [cid, p] of Object.entries(s.proposals)) if (p.sceneId === (action.sceneId || s.sceneId)) delete s.proposals[cid];
        break;

      // ------------------------------------------------------------------ fights
      case 'encounter-start': {
        const scene = idx.scenes.get(action.sceneId);
        const def = scene?.encounters?.find((e) => e.id === action.encounterId);
        const groups = def ? def.monsters : action.monsters;
        if (!groups) return fail('no such encounter');
        const surprise = action.surprise === 'crawlers';
        if (s.resting) interruptRest(action.restReason || 'Ambush!');
        s.restVote = null;
        const fightScene = action.sceneId && idx.scenes.has(action.sceneId) ? action.sceneId : s.sceneId;
        // a fight started from the Scene tab's list is the scene's "fight" step done, so autopilot
        // (or the coach) doesn't start it again afterwards
        if (def) {
          const beats = idx.scenes.get(fightScene)?.beats || [];
          const done = new Set(s.beats?.[fightScene] || []);
          const step = beats.findIndex((b, i) => b?.do?.fight === def.id && !done.has(i));
          if (step >= 0) s.beats = { ...(s.beats || {}), [fightScene]: [...done, step].sort((a, b) => a - b) };
        }
        // downs / bigHits / ticked feed the GM's prompts (guide.js)
        s.encounter = { label: def?.label || action.label || 'Fight!', encounterId: def?.id ?? null, round: surprise ? 0 : 1, phase: surprise ? 'surprise' : 'declare', phaseAt: now, monsters: {}, attacks: [], sceneId: fightScene, downs: [], bigHits: [], hurt: [], ticked: [] };
        placeTokens(fightScene, partyTokens(), (g) => g.party);
        for (const c of Object.values(s.crawlers)) c.actions = surprise ? rules.surpriseActions : rules.actionsPerRound;
        const players = playingCount();
        for (const g of groups) addMonsters(g.monsterId, encounterSize(g, players), false);
        // biggest first, so a boss gets the first start cell and its minions spread around it
        const mobs = Object.values(s.encounter.monsters).map((m) => ({ id: m.id, size: tokenScale(idx.monsters.get(m.monsterId)?.size), boss: idx.monsters.get(m.monsterId)?.boss ? 1 : 0 }));
        mobs.sort((a, b) => b.boss - a.boss || b.size - a.size);
        // a chase ending in a fight: each mob starts where the chase left one of its kind (the jar
        // carrier at the bridge, the horde on the party's heels); the chase's own tokens go
        const fb = boardOf(fightScene);
        const left = Object.keys(fb).filter((t) => t.startsWith('q:'));
        for (const m of mobs) {
          const kind = s.encounter.monsters[m.id].monsterId;
          const was = left.find((t) => t.slice(2).split(':')[0] === kind && fb[t]);
          if (was) { fb[m.id] = fb[was]; delete fb[was]; }
        }
        for (const t of left) delete fb[t];
        if (s.chase?.sceneId === fightScene) s.chase = null;
        placeTokens(fightScene, mobs.map((m) => m.id), (gr) => gr.foes);
        s.table = { mode: 'encounter', npcId: null, line: '' };
        // On a scene with a battle map the TV shows the board, so everyone sees where they stand.
        s.tv = { mode: fightScene === s.sceneId && sceneGrid(fightScene) ? 'map' : 'scene' };
        emit({ kind: 'encounter', label: s.encounter.label, surprise });
        emit({ kind: 'phase', phase: s.encounter.phase, name: phaseName(s.encounter.phase, rules), round: s.encounter.round });
        log(`Fight: ${s.encounter.label}${surprise ? ' (the crawlers get the drop on them)' : ''}`);
        break;
      }
      case 'encounter-add':
        if (!enc()) return fail('no fight running');
        if (!idx.monsters.has(action.monsterId)) return fail('no such monster');
        addMonsters(action.monsterId, action.count ?? 1);
        break;
      case 'encounter-remove':
        if (!enc()) return fail('no fight running');
        delete s.encounter.monsters[action.targetId];
        dropTokens((t) => t === action.targetId);
        s.encounter.attacks = s.encounter.attacks.filter((a) => a.attackerId !== action.targetId);
        break;
      case 'encounter-end': {
        if (!enc()) return fail('no fight running');
        log(`Fight over after ${Math.max(1, s.encounter.round)} round(s)`);
        for (const [cid, c] of Object.entries(s.crawlers)) {
          for (const inj of c.pendingInjuries) giveInjury(cid, inj);
          c.pendingInjuries = [];
          // fight-only effects end with the fight, round-limited ones included (Dying has its own rules)
          c.effects = c.effects.filter((e) => e.endsOn !== 'combat' && !(e.vsId && !e.vsId.startsWith('c:')) && !(e.rounds && e.effectId !== 'dying'));
          c.actions = rules.actionsPerRound;
        }
        dropTokens((t) => !!s.encounter.monsters[t]);
        const ended = s.encounter;
        s.lastFight = { encounterId: ended.encounterId ?? null, sceneId: ended.sceneId, downs: ended.downs || [], bigHits: ended.bigHits || [], hurt: ended.hurt || [], rounds: Math.max(1, ended.round), label: ended.label, story: ended.story || [] };
        s.encounter = null;
        s.table = { mode: 'idle', npcId: null, line: '' };
        s.queue = s.queue.filter((q) => q.status === 'pending' && q.action.kind === 'other');
        s.rolls = s.rolls.filter((r) => r.status === 'waiting' && r.purpose === 'check');
        emit({ kind: 'encounter-end' });
        break;
      }
      case 'phase-next':
      case 'phase-set': {
        const e = enc();
        if (!e) return fail('no fight running');
        const to = action.type === 'phase-next' ? nextPhase(e.phase) : action.phase;
        if (!PHASES.includes(to) && to !== 'surprise') return fail('no such step');
        enterPhase(to);
        break;
      }
      case 'phase-prev': {
        const e = enc();
        if (!e) return fail('no fight running');
        const i = PHASES.indexOf(e.phase);
        if (i > 0) e.phase = PHASES[i - 1];
        emit({ kind: 'phase', phase: e.phase, name: phaseName(e.phase, rules), round: e.round, quiet: true });
        break;
      }

      // ------------------------------------------------------------------ mob attacks (Evade checks)
      case 'declare': {
        const e = enc();
        if (!e) return fail('no fight running');
        const m = e.monsters[action.attackerId];
        const atk = m && idx.monsters.get(m.monsterId)?.attacks?.[action.attack];
        if (!atk) return fail('no such monster attack');
        if (m.down) return fail(`${m.name} is down`);
        const targets = Array.isArray(action.targetIds) ? action.targetIds : [action.targetId];
        if (!targets.length || targets.some((tid) => !tid?.startsWith('c:') || !describeTarget(s, idx, tid))) return fail('pick a crawler to attack');
        // in range (by the map): the first target within the attack's reach; an area's others
        // within its blast of them. An area attack with no blast size covers everyone.
        const fb = fightBoard();
        const from = fb?.board[m.id];
        if (from && !(atk.area && !atk.blast)) {
          const reach = attackRange(atk);
          const first = fb.board[targets[0]];
          if (first && !inRange(fb.g, from, first, reach)) return fail(`${m.name} is ${feetBetween(fb.g, from, first)} ft from ${targetName(targets[0])}: ${atk.name} reaches ${rangeText(reach)}. ${e.moved?.[m.id] === e.round ? 'It has already used its Move this round.' : 'It has to move closer first.'}`);
          for (const tid of targets.slice(1)) {
            const at = fb.board[tid];
            if (first && at && !inRange(fb.g, first, at, Number(atk.blast) || 0)) return fail(`${targetName(tid)} is outside the ${atk.blast} ft blast`);
          }
        }
        const adv = action.adv === 'adv' || action.adv === 'dis' ? action.adv : null;
        const difficulty = atk.difficulty + (adv === 'adv' ? rules.mobAdvantage : adv === 'dis' ? -rules.mobAdvantage : 0);
        const group = id('g'); // one declaration, maybe several targets (an area attack): one action
        for (const tid of targets) {
          e.attacks.push({ id: id('i'), group, attackerId: action.attackerId, attack: action.attack, attackName: atk.name, targetId: tid, adv, difficulty, area: !!atk.area, status: 'declared', result: null, free: adv === 'dis', tries: 0, rollId: null });
          emit({ kind: 'declare', attacker: m.name, attackerId: action.attackerId, attack: atk.name, targetId: tid, target: targetName(tid) });
          log(`${m.name} → ${targetName(tid)}: ${atk.name}${adv ? ` (${adv === 'adv' ? 'Advantage' : 'Disadvantage'})` : ''}`);
        }
        break;
      }
      case 'undeclare': {
        const e = enc();
        if (!e) return fail('no fight running');
        const a = findAttack(action.incomingId);
        if (!a) return fail('no such attack');
        if (a.rollId) s.rolls = s.rolls.filter((r) => r.id !== a.rollId);
        e.attacks = e.attacks.filter((x) => x !== a);
        break;
      }
      case 'evade': {
        const a = findAttack(action.incomingId);
        if (!a) return fail('no such attack');
        if (by !== 'gm' && s.autopilot?.on && enc()?.phase === 'declare') return fail('Wait for all mobs to finish declaring first');
        const cid = a.targetId.slice(2);
        if (!owns(cid)) return fail('not your crawler');
        if (live(cid).hp <= 0) return fail('You’re at 0 health: no actions until someone heals you');
        const canRetry = a.status === 'hit' && a.freeFailed && a.tries === 1;
        if (a.status !== 'declared' && !canRetry) return fail('too late to evade that one');
        if (!(a.free && a.tries === 0)) spendAction(cid, 'an Evade');
        a.tries += 1;
        const def = crawlerDef(cid);
        const eff = effectiveCrawler(def, live(cid), s, idx);
        const attacker = describeTarget(s, idx, a.attackerId);
        const r = requestRoll({ crawlerId: cid, label: `Evade ${attacker?.name ?? 'the attack'} · ${a.attackName}`, expr: withMod(rules.attackDie, eff.evade ?? 0), purpose: 'evade', difficulty: a.difficulty, incomingId: a.id, attackerId: a.attackerId, targetId: a.targetId }, { rollerCid: cid, on: 'evade', vsId: a.attackerId });
        a.status = 'evading';
        a.rollId = r.id;
        emit({ kind: 'evading', targetId: a.targetId, name: def.name, attacker: attacker?.name });
        break;
      }
      case 'take-hit': {
        const a = findAttack(action.incomingId);
        if (!a) return fail('no such attack');
        if (by !== 'gm' && s.autopilot?.on && enc()?.phase === 'declare') return fail('Wait for all mobs to finish declaring first');
        if (!owns(a.targetId.slice(2))) return fail('not your crawler');
        if (a.status !== 'declared') return fail('that attack is already settled');
        a.status = 'hit';
        a.result = 'hit';
        log(`${targetName(a.targetId)} takes the ${a.attackName}`);
        break;
      }
      case 'mob-damage': {
        const a = findAttack(action.incomingId);
        if (!a) return fail('no such attack');
        if (a.status !== 'hit' && a.status !== 'declared') return fail(a.status === 'evaded' ? 'they evaded it' : 'not ready for damage');
        const m = enc().monsters[a.attackerId];
        const atk = idx.monsters.get(m.monsterId)?.attacks?.[a.attack];
        a.status = 'rolling';
        a.result = a.result || 'hit';
        requestRoll({ crawlerId: null, rollerName: m.name, label: `${m.name} · ${a.attackName}: damage to ${targetName(a.targetId)}`, expr: atk.damage, purpose: 'damage', incomingId: a.id, attackerId: a.attackerId, targetId: a.targetId, attack: { name: atk.name, damage: atk.damage, type: atk.type } });
        break;
      }

      // ------------------------------------------------------------------ actions from phones
      case 'submit': {
        const cid = action.crawlerId;
        if (!owns(cid)) return fail('not your crawler');
        const a = action.action || {};
        const def = crawlerDef(cid);
        const eff = effectiveCrawler(def, live(cid), s, idx);
        const e = enc();
        if (e && live(cid).hp <= 0) return fail('You’re at 0 health: no actions until someone heals you');
        let summary;
        let manaSpent = 0;
        if (a.kind === 'attack') {
          const atk = eff.attacks?.[a.attack];
          if (!atk) return fail('no such attack');
          if (!describeTarget(s, idx, a.targetId)) return fail('pick a target');
          if (e && e.phase !== 'act' && e.phase !== 'surprise') return fail(`Attacks happen in “${phaseName('act', rules)}”`);
          const manaCost = Math.max(0, Math.round(Number(atk.mana) || 0));
          if (manaCost > 0 && live(cid).mana < manaCost) return fail(`Not enough Mana for ${atk.name} (needs ${manaCost}, you have ${live(cid).mana})`);
          // in range by the map: within the attack's reach, or a Step (part of the attack) away from it
          const fb = e && fightBoard();
          const tok = crawlerTarget(cid);
          const me = fb?.board[tok];
          const them = fb?.board[a.targetId];
          if (me && them && live(cid).actions >= 1) {
            const reach = attackRange(atk);
            if (!inRange(fb.g, me, them, reach)) {
              const step = approach(fb.g, me, them, reach, stepFt(def), sidesFor(fb.board, tok, fb.gone));
              if (!step.inRange) return fail(`${targetName(a.targetId)} is ${feetBetween(fb.g, me, them)} ft away; ${atk.name} reaches ${rangeText(reach)}. Move closer first (🏃 Move, 1 action).`);
              fb.board[tok] = step.cell;
              emit({ kind: 'moved', targetId: tok, name: def.name, ft: step.ft, step: true, toward: targetName(a.targetId) });
            }
          }
          if (manaCost > 0) {
            live(cid).mana = Math.max(0, live(cid).mana - manaCost);
            manaSpent = manaCost;
          }
          summary = `${atk.name} → ${targetName(a.targetId)}`;
        } else if (a.kind === 'item') {
          if (!live(cid).inventory.some((x) => x.itemId === a.itemId)) return fail('item not in inventory');
          summary = `Use ${itemName(a.itemId)}${a.targetId ? ` → ${targetName(a.targetId)}` : ''}`;
        } else if (a.kind === 'other') {
          const text = String(a.text || '').trim().slice(0, 280);
          if (!text) return fail('say what you do');
          a.text = text;
          summary = text;
          // what they'd roll for it, if they picked something: a skill on their sheet (including gear-granted), or a stat
          const sk = a.roll?.skill ? (eff.skills || []).find((k) => k.name.toLowerCase() === String(a.roll.skill).toLowerCase()) : null;
          if (sk) a.roll = { skill: sk.name };
          else if (a.roll?.stat && STAT_KEYS.includes(a.roll.stat)) a.roll = { stat: a.roll.stat };
          else delete a.roll;
          if (a.roll) summary = `${text} (🎲 ${a.roll.skill || a.roll.stat.toUpperCase()})`;
          if (!e) s.wander = { sceneId: s.sceneId, n: (s.wander?.sceneId === s.sceneId ? s.wander.n : 0) + 1 };
        } else return fail('unknown action');
        spendAction(cid, 'that');
        // in a fight, this is their pick for the current pass (autopilot waits for every pick,
        // then plays them out quickest first)
        if (e) { e.picked ??= {}; e.picked[cid] = e.pass ?? 0; }
        s.queue.push({ id: id('q'), crawlerId: cid, action: a, summary, status: 'pending', at: now, inFight: !!e, ...(manaSpent ? { manaSpent } : {}) });
        emit({ kind: 'submitted', crawlerId: cid, name: def.name, summary });
        break;
      }
      case 'cancel-submit': {
        if (!owns(action.crawlerId)) return fail('not your crawler');
        const mine = s.queue.filter((q) => q.crawlerId === action.crawlerId && q.status === 'pending' && (!action.queueId || q.id === action.queueId));
        const q = mine.at(-1);
        if (!q) return fail('nothing to take back');
        s.queue = s.queue.filter((x) => x !== q);
        if (q.inFight) refundAction(action.crawlerId);
        if (q.manaSpent) {
          const maxM = crawlerDef(action.crawlerId)?.mana?.max ?? live(action.crawlerId).mana + q.manaSpent;
          live(action.crawlerId).mana = Math.min(maxM, live(action.crawlerId).mana + q.manaSpent);
        }
        break;
      }
      case 'resolve-queue': {
        const q = s.queue.find((x) => x.id === action.queueId);
        if (!q) return fail('no such action');
        if (q.action.kind !== 'attack') return fail('only attacks roll automatically');
        const effQ = effectiveCrawler(crawlerDef(q.crawlerId), live(q.crawlerId), s, idx);
        const atk = effQ.attacks[q.action.attack];
        if (!atk) return fail('no such attack');
        const target = describeTarget(s, idx, q.action.targetId);
        if (!target) return fail('the target is gone');
        if (target.down) {
          // someone got there first: the swing never happens and the action comes back
          s.queue = s.queue.filter((x) => x !== q);
          if (q.inFight) refundAction(q.crawlerId);
          if (q.manaSpent) {
            const maxM = crawlerDef(q.crawlerId)?.mana?.max ?? live(q.crawlerId).mana + q.manaSpent;
            live(q.crawlerId).mana = Math.min(maxM, live(q.crawlerId).mana + q.manaSpent);
          }
          log(`${crawlerDef(q.crawlerId).name}: ${target.name} was already down, action back`);
          emit({ kind: 'target-gone', crawlerId: q.crawlerId, name: crawlerDef(q.crawlerId).name, target: target.name });
          break;
        }
        q.status = 'rolling';
        requestRoll({
          crawlerId: q.crawlerId,
          label: `${atk.name}: attack ${target.name}`,
          expr: toHitExpr(idx, atk),
          purpose: 'to-hit',
          difficulty: target.kind === 'monster' ? target.evade : null,
          queueId: q.id,
          attackerId: crawlerTarget(q.crawlerId),
          targetId: q.action.targetId,
          attack: { name: atk.name, damage: atk.damage, type: atk.type },
        }, { rollerCid: q.crawlerId, on: 'attack', vsId: q.action.targetId, adv: action.adv });
        break;
      }
      case 'finish-queue': {
        const q = s.queue.find((x) => x.id === action.queueId);
        if (!q) return fail('no such action');
        if (action.consume && q.action.kind === 'item') removeItem(q.crawlerId, q.action.itemId, 1);
        s.queue = s.queue.filter((x) => x.id !== q.id);
        if (action.refund && q.inFight) refundAction(q.crawlerId);
        log(`${crawlerDef(q.crawlerId).name}: ${q.summary}${action.note ? ` (${action.note})` : ''}`);
        break;
      }

      // ------------------------------------------------------------------ rolls
      case 'request-roll': {
        if (action.crawlerId && !live(action.crawlerId)) return fail('no such crawler');
        const d = action.difficulty;
        const difficulty = d === '' || d === null || d === undefined || !Number.isFinite(Number(d)) ? null : Number(d);
        const bonus = action.bonus && Number.isFinite(Number(action.bonus.value)) ? [{ by: 'gm', label: String(action.bonus.label || 'Help').slice(0, 60), value: Math.round(Number(action.bonus.value)) }] : [];
        const q = action.queueId ? s.queue.find((x) => x.id === action.queueId) : null;
        if (q) q.status = 'rolling';
        const aiPlan = action.aiPlan && typeof action.aiPlan === 'object'
          ? { promptText: String(action.aiPlan.promptText || '').slice(0, 240), onSuccess: String(action.aiPlan.onSuccess || '').slice(0, 180), onFail: String(action.aiPlan.onFail || '').slice(0, 180) }
          : null;
        requestRoll({ crawlerId: action.crawlerId || null, label: action.label || 'Roll', expr: action.expr, purpose: 'check', difficulty, queueId: q?.id ?? null, statCheck: !!action.statCheck, bonuses: bonus, promptId: s.prompt && (action.promptId === s.prompt.id || action.promptId === 'current') ? s.prompt.id : null, lead: action.lead ? String(action.lead) : null, ...(aiPlan ? { aiPlan } : {}) }, { rollerCid: action.crawlerId && action.applyEffects !== false ? action.crawlerId : null, on: 'check', adv: action.adv });
        break;
      }
      case 'roll-result': {
        const r = findRoll(action.rollId);
        if (!r || r.status !== 'waiting') return fail('that roll is already done');
        if (by !== 'gm' && (!r.crawlerId || !owns(r.crawlerId))) return fail('not your roll');
        const result = scoreFaces(parseDice(r.expr), action.values);
        r.result = { ...result, physical: !!action.physical };
        r.status = 'done';
        scoreRoll(r);
        // a fight roll (or a check against a Difficulty) says the number it needed and whether it got
        // there, so the TV can count it up to the verdict and the table can check it
        const fightRoll = r.purpose === 'to-hit' || r.purpose === 'evade';
        const need = r.purpose !== 'damage' && r.purpose !== 'intervene' && Number.isFinite(r.difficulty) ? r.difficulty : null;
        emit({ kind: 'roll', rollId: r.id, crawlerId: r.crawlerId, name: rollerName(r), label: r.label, purpose: r.purpose, expr: r.expr, faces: result.faces, kept: result.kept, mod: result.mod, total: r.total, natural: result.natural, physical: !!action.physical, rerolled: r.rerolled, byPlayer: by !== 'gm',
          bonuses: r.bonuses.map((b) => ({ label: b.label, value: b.value })), need, made: need !== null && Number.isFinite(r.total) ? (r.degree ? isSuccess(r.degree) : r.total >= need) : null,
          vs: fightRoll ? describeTarget(s, idx, r.purpose === 'evade' ? r.attackerId : r.targetId)?.name ?? null : null, attackerId: r.attackerId ?? null, targetId: r.targetId ?? null });
        log(`${rollerName(r)} rolled ${r.total} (${r.label})${action.physical ? ' with real dice' : ''}`);
        if (r.purpose === 'intervene') {
          r.decided = true;
          const parent = findRoll(r.parentId);
          if (parent && parent.status === 'done' && !parent.decided) {
            parent.bonuses.push({ by: r.crawlerId, label: `${rollerName(r)} intervenes`, value: r.total });
            parent.intervening = false;
            scoreRoll(parent);
            parent.announced = false;
            parent.window = false;
            emit({ kind: 'intervened', name: rollerName(r), value: r.total, for: rollerName(parent), total: parent.total });
          }
        } else if (r.purpose === 'check' && !hasD20(r.expr)) r.decided = action.decided ?? false;
        break;
      }
      case 'reroll': {
        const r = findRoll(action.rollId);
        if (!r || r.status !== 'done' || r.decided || r.announced) return fail('too late to reroll that one');
        if (!r.crawlerId || !owns(r.crawlerId)) return fail('not your roll');
        if (!hasD20(r.expr)) return fail('only d20 rolls can be rerolled');
        if (r.result.natural === 'min') return fail('A natural 1 can’t be saved');
        if (r.rerolled) return fail('one reroll per check');
        const c = live(r.crawlerId);
        if (c.favor < 1) return fail('no AI Favor left');
        c.favor -= 1;
        Object.assign(r, { status: 'waiting', result: null, total: null, degree: null, bonuses: [], rerolled: true });
        emit({ kind: 'favor', crawlerId: r.crawlerId, name: rollerName(r), label: r.label });
        log(`${rollerName(r)} spends AI Favor to reroll`);
        break;
      }
      case 'announce-roll': {
        const r = findRoll(action.rollId);
        if (!r || r.status !== 'done' || r.decided) return fail('nothing to announce');
        const degree = action.degree || r.degree;
        if (!degree) return fail('pick how it went');
        r.degree = degree;
        r.announced = true;
        const ok = isSuccess(degree);
        // can anyone step in? (the TV asks "anyone want to Intervene?" only then): it stays open,
        // another player is on a phone, and with autopilot it's a player's own roll (autopilot
        // closes a companion's miss straight away)
        const opens = !ok && degree !== 'fumble' && !!r.crawlerId && !r.statCheck && !action.final;
        const onPhone = (c) => !!c?.claimedBy && !c.away && !c.absent;
        const help = opens && Object.entries(s.crawlers).some(([cid, c]) => cid !== r.crawlerId && onPhone(c) && c.hp > 0) && (!s.autopilot?.on || onPhone(s.crawlers[r.crawlerId]));
        emit({ kind: 'degree', rollId: r.id, degree, name: degreeName(degree, rules), success: ok, who: rollerName(r), crawlerId: r.crawlerId, label: r.label, purpose: r.purpose, help });
        log(`${rollerName(r)}: ${degreeName(degree, rules)} (${r.label})`);
        if (r.promptId && s.prompt?.id === r.promptId) {
          s.prompt.results = [...(s.prompt.results || []).filter((x) => x.rollId !== r.id), { rollId: r.id, crawlerId: r.crawlerId, total: r.total, degree, success: ok }];
        }
        // A failed crawler check (not a natural 1, not a plain stat check) stays open so others can Intervene.
        if (!ok && degree !== 'fumble' && r.crawlerId && !r.statCheck && !action.final) r.window = true;
        else applyOutcome(r);
        break;
      }
      case 'close-roll': {
        const r = findRoll(action.rollId);
        if (!r || r.decided) return fail('nothing to close');
        if (!r.degree) return fail('announce it first');
        s.rolls = s.rolls.filter((x) => !(x.parentId === r.id && x.status === 'waiting'));
        applyOutcome(r);
        break;
      }
      case 'intervene': {
        const r = findRoll(action.rollId);
        if (!r || !r.window) return fail('too late to intervene');
        const cid = action.crawlerId;
        if (!live(cid) || !owns(cid)) return fail('not your crawler');
        if (cid === r.crawlerId) return fail('you can’t intervene on your own roll');
        if (r.intervening) return fail('someone is already intervening');
        if (live(cid).hp <= 0) return fail('You’re at 0 health: no actions until someone heals you');
        spendAction(cid, 'Intervene');
        r.intervening = true;
        requestRoll({ crawlerId: cid, label: `Intervene for ${rollerName(r)}`, expr: rules.intervene, purpose: 'intervene', parentId: r.id });
        emit({ kind: 'intervening', name: crawlerDef(cid).name, for: rollerName(r) });
        break;
      }
      case 'roll-adjust': {
        const r = findRoll(action.rollId);
        if (!r || r.status !== 'done' || r.decided) return fail('nothing to adjust');
        const value = Math.round(Number(action.value) || 0);
        if (!value) return fail('adjust by how much?');
        r.bonuses.push({ by: 'gm', label: action.label || 'GM', value });
        scoreRoll(r);
        r.announced = false;
        r.window = false;
        break;
      }
      case 'cancel-roll': {
        const r = findRoll(action.rollId);
        s.rolls = s.rolls.filter((x) => x.id !== action.rollId);
        const q = r?.queueId && s.queue.find((x) => x.id === r.queueId);
        if (q) q.status = 'pending';
        const a = r?.incomingId && findAttack(r.incomingId);
        if (a) { a.status = r.purpose === 'evade' ? 'declared' : 'hit'; a.rollId = null; }
        const parent = r?.parentId && findRoll(r.parentId);
        if (parent) parent.intervening = false;
        break;
      }
      case 'dismiss-roll': {
        const r = findRoll(action.rollId);
        if (r) r.decided = true;
        const a = r?.incomingId && findAttack(r.incomingId);
        if (a && r.purpose === 'damage') a.status = 'done';
        break;
      }
      case 'apply-damage': {
        const r = action.rollId && findRoll(action.rollId);
        const targetId = action.targetId ?? r?.targetId;
        const amount = Math.max(0, Math.round(Number(action.amount) || 0));
        const t = describeTarget(s, idx, targetId);
        if (!t) return fail('no such target');
        const res = setHp(targetId, t.hp - amount, r?.attackerId ?? null);
        // the dice behind it, for the round's recap: the attacker's to-hit roll, or the target's
        // Evade (or that they took it), and the damage roll
        const inc = r?.incomingId ? findAttack(r.incomingId) : null;
        const dice = r ? { hit: r.hitRoll ?? null, evade: inc ? inc.evade ?? null : null, tookIt: !!inc && !inc.evade && !inc.area, damage: r.result?.total ?? amount } : null;
        emit({ kind: 'damage', targetId, name: t.name, amount, rolled: r?.result?.total ?? amount, attacker: r ? describeTarget(s, idx, r.attackerId)?.name : undefined, attackerId: r?.attackerId ?? null, attack: r?.attack ? { name: r.attack.name, type: r.attack.type || null, effects: r.attack.effects || '' } : null, dice });
        log(`${t.name} took ${amount} damage (${res.hp}/${t.maxHp})`);
        if (r) {
          r.decided = true;
          if (r.promptId && s.prompt?.id === r.promptId && t.kind === 'crawler' && amount > 0) s.prompt.hurt = [...new Set([...(s.prompt.hurt || []), t.crawlerId])];
          if (r.queueId) s.queue = s.queue.filter((x) => x.id !== r.queueId);
          const a = r.incomingId && findAttack(r.incomingId);
          if (a) {
            a.status = 'done';
            if (a.injury && t.kind === 'crawler') live(t.crawlerId).pendingInjuries.push(a.injury);
            // who got hit by what, for rewards like "anyone dropped to 0 by a barrel"
            if (t.kind === 'crawler') s.encounter.hurt = [...(s.encounter.hurt || []), { crawlerId: t.crawlerId, monsterId: describeTarget(s, idx, a.attackerId)?.monsterId ?? null, attackName: a.attackName, amount, downed: res.hp <= 0 && !t.down, round: s.encounter.round }];
          }
        }
        break;
      }
      case 'effect-damage': {
        const list = effectsOf(action.targetId);
        const e = list?.find((x) => x.id === action.effectId);
        if (!e?.roundDamage) return fail('that effect does no damage');
        const expr = String(e.roundDamage).replace(/F/g, String(floor()));
        requestRoll({ crawlerId: null, rollerName: e.name, label: `${e.name}: damage to ${targetName(action.targetId)}`, expr, purpose: 'damage', targetId: action.targetId, bypassDR: true });
        break;
      }

      // ------------------------------------------------------------------ autopilot and its cards
      case 'autopilot-wait': {
        // how long autopilot waits on a player's move: 0 = no limit
        const w = Number(action.wait);
        if (!(w >= 0) || w > 3600000) return fail('wait is 0 (no limit) up to an hour, in ms');
        s.autopilot.wait = Math.round(w);
        s.autopilot.waitChosen = true;
        log(w ? `⏱ Autopilot waits ${Math.round(w / 60000) || 1} min for a player’s move` : '⏱ Autopilot waits as long as the players need');
        break;
      }
      case 'next-pass': {
        // autopilot: every pick of this pass has played out; whoever has an action left picks again
        const e = enc();
        if (!e) return fail('no fight running');
        e.pass = (e.pass ?? 0) + 1;
        emit({ kind: 'next-pass', round: e.round, pass: e.pass });
        break;
      }
      case 'pass': {
        // a player is done for this round, with actions to spare
        if (!owns(action.crawlerId)) return fail('not your crawler');
        const c = live(action.crawlerId);
        const e = enc();
        if (!e || (e.phase !== 'act' && e.phase !== 'surprise')) return fail('nothing to pass on right now');
        c.actions = 0;
        log(`${crawlerDef(action.crawlerId).name} is done for the round`);
        break;
      }
      case 'fight-pace': {
        if (!FIGHT_PACES.some((p) => p.id === action.pace)) return fail('pick Slow-mo, Normal or Quick');
        s.fightPace = action.pace;
        log(`Fight pace: ${FIGHT_PACES.find((p) => p.id === action.pace).label}`);
        break;
      }
      case 'autopilot': {
        const on = !!action.on;
        const wait = action.wait !== undefined && Number(action.wait) >= 0 ? Math.round(Number(action.wait)) : s.autopilot.wait ?? 0;
        if (on) {
          s.autopilot = { on: true, wait, waitChosen: s.autopilot.waitChosen || action.wait !== undefined, since: now, handoff: null };
          log('🤖 Autopilot is running the game');
        } else {
          if (!s.autopilot.on) return fail('autopilot is already off');
          s.autopilot = { on: false, wait, waitChosen: s.autopilot.waitChosen, since: null, handoff: { at: now, reason: String(action.reason || '').slice(0, 300), ...(action.handoff || {}) } };
          log(`🧑 Autopilot off${action.reason ? `: ${String(action.reason).replace(/[.\s]+$/, '')}` : ''}. The GM has the game.`);
        }
        emit({ kind: 'autopilot', on, reason: on ? '' : String(action.reason || '') });
        break;
      }
      case 'autopilot-ack':
        s.autopilot = { ...s.autopilot, handoff: null };
        break;
      case 'prompt': {
        const text = String(action.text || '').trim();
        if (!text && !action.question) return fail('a card needs some text');
        s.prompt = {
          id: id('p'), at: now, sceneId: action.sceneId ?? s.sceneId, index: action.index ?? null,
          title: String(action.title || 'The System').slice(0, 80), text: text.slice(0, 1200),
          question: action.question ? String(action.question).slice(0, 200) : null, multi: action.multi !== false,
          answer: null, answeredBy: null, rolled: false, awaitRolls: !!action.awaitRolls, results: [], continued: false, continuedBy: null,
          awaitAfter: !!action.awaitAfter, after: false, hurt: [], tone: action.tone ? String(action.tone).slice(0, 20) : null,
          // a chase leg's roles (roam.js): [{ id, label, text, check }], and who took which
          ...(Array.isArray(action.stations) && action.stations.length ? { stations: action.stations.map((x) => ({ id: String(x.id), label: String(x.label || x.id).slice(0, 60), text: String(x.text || '').slice(0, 160), check: String(x.check || '').slice(0, 40) })), picks: {} } : {}),
        };
        break;
      }
      case 'prompt-set': {
        if (!s.prompt) return fail('no card showing');
        if (action.rolled !== undefined) s.prompt.rolled = !!action.rolled;
        if (action.after !== undefined) s.prompt.after = !!action.after;
        if (action.walked !== undefined) s.prompt.walked = !!action.walked;
        // how each role went, and the Ground they won or lost for everyone (roam.js stationResults)
        if (action.outcome) s.prompt.outcome = action.outcome;
        if (action.adjust !== undefined) s.prompt.adjust = Math.round(Number(action.adjust) || 0);
        // more of the story, unlocked by how well the card's rolls went
        if (action.reveal && String(action.reveal).trim()) s.prompt.text = `${s.prompt.text}${s.prompt.text ? '\n\n' : ''}${String(action.reveal).trim()}`.slice(0, 2000);
        break;
      }
      case 'prompt-clear': {
        // remember how the card went: later steps ask "who rigged it best?" or "who got hurt?"
        const p = s.prompt;
        if (p && typeof p.index === 'number') {
          s.cards = [...s.cards.filter((c) => !(c.sceneId === p.sceneId && c.index === p.index)), { sceneId: p.sceneId, index: p.index, answer: p.answer, results: p.results, hurt: p.hurt || [], ...(p.picks ? { picks: p.picks, outcome: p.outcome || null, adjust: p.adjust || 0 } : {}) }].slice(-60);
        }
        s.prompt = null;
        break;
      }
      case 'card-damage': {
        // a card's consequence: "anyone caught in the blast takes 1d6+2 Fire"
        const t = describeTarget(s, idx, action.targetId);
        if (!t) return fail('no such target');
        const expr = String(action.expr || '');
        const label = String(action.label || 'Damage').slice(0, 60);
        requestRoll({ crawlerId: null, rollerName: 'The System', label: `${label}: damage to ${t.name}${action.half ? ' (half)' : ''}`, expr, purpose: 'damage', targetId: action.targetId, half: !!action.half, promptId: s.prompt && (action.promptId === s.prompt.id || action.promptId === 'current') ? s.prompt.id : null, attack: { name: label, damage: expr, type: action.damageType || null } });
        break;
      }
      case 'continue': {
        // any phone (or the table) taps Continue on the card
        const p = s.prompt;
        if (!p || (action.promptId && action.promptId !== p.id)) return fail('that card has gone');
        if (p.question && !p.answer) return fail('answer the question first');
        if (p.awaitRolls && !p.rolled) return fail('wait for the rolls to finish');
        if (p.awaitAfter && !p.after) return fail('one moment: the System is still working it out');
        if (s.rolls.some((r) => r.promptId === p.id && (r.status === 'waiting' || !r.decided))) return fail('wait for the rolls to finish');
        if (p.continued) break;
        // a phone says "I'm ready"; the card moves on when every phone is (the GM or the table can move it on any time)
        const cid = by === 'gm' ? null : Object.entries(s.crawlers).find(([, c]) => c.claimedBy === by)?.[0] ?? null;
        if (cid) {
          p.ready = { ...(p.ready || {}), [cid]: p.ready?.[cid] || now };
          if (!readyState(s, p).all) break;
        }
        p.continued = true;
        p.continuedBy = by === 'gm' ? 'gm' : cid ?? 'table';
        break;
      }
      case 'answer': {
        const p = s.prompt;
        if (!p?.question || (action.promptId && action.promptId !== p.id)) return fail('that question has gone');
        // a wrong answer can be fixed until the System acts on it (rolls asked for, or the card moved on)
        const acted = p.rolled || p.after || p.continued || s.rolls.some((r) => r.promptId === p.id);
        if (p.answer && (!action.change || acted)) return fail(`${p.answeredBy && crawlerDef(p.answeredBy) ? crawlerDef(p.answeredBy).name : 'Someone'} already answered`);
        const changed = !!p.answer;
        const ids = (Array.isArray(action.crawlerIds) ? action.crawlerIds : []).filter((cid) => live(cid) && !live(cid).absent);
        p.answer = p.multi ? [...new Set(ids)] : ids.slice(0, 1);
        p.answeredBy = by === 'gm' ? 'gm' : Object.entries(s.crawlers).find(([, c]) => c.claimedBy === by)?.[0] ?? 'table';
        p.answeredAt = now;
        if (changed) emit({ kind: 'answer-changed', by: p.answeredBy });
        log(`${changed ? '(changed) ' : ''}${p.question} → ${p.answer.map((cid) => crawlerDef(cid).name).join(', ') || 'nobody'}`);
        break;
      }
      case 'use-item': {
        // What a queued item does, when the pack spells it out: { healSlots, mana, manaFull, manaCost, damage }
        const q = s.queue.find((x) => x.id === action.queueId);
        if (!q || q.action.kind !== 'item') return fail('no such item use');
        const item = idx.items.get(q.action.itemId);
        const use = item?.use;
        if (!use) return fail(`${item?.name ?? 'That item'} has no automatic effect`);
        const cid = q.crawlerId;
        const c = live(cid);
        const cost = Number(use.manaCost) || 0;
        if (cost > c.mana) { s.queue = s.queue.filter((x) => x !== q); if (q.inFight) refundAction(cid); log(`${crawlerDef(cid).name}: not enough mana for ${item.name}`); emit({ kind: 'refused-use', crawlerId: cid, name: crawlerDef(cid).name, item: item.name }); break; }
        c.mana -= cost;
        const tid = q.action.targetId && !use.selfOnly ? q.action.targetId : crawlerTarget(cid);
        const t = describeTarget(s, idx, tid);
        if (use.healSlots && t) {
          const r = setHp(tid, t.hp + use.healSlots * t.slot);
          if (r.change > 0) emit({ kind: 'heal', targetId: tid, name: t.name, amount: r.change });
        }
        if (use.manaFull || use.mana) {
          const max = crawlerDef(cid).mana?.max ?? 0;
          c.mana = use.manaFull ? max : Math.min(max, c.mana + Number(use.mana));
        }
        if (use.damage && t) requestRoll({ crawlerId: cid, label: `${item.name}: damage to ${t.name}`, expr: use.damage, purpose: 'damage', attackerId: crawlerTarget(cid), targetId: tid, attack: { name: item.name, damage: use.damage, type: use.type } });
        if (item.kind === 'consumable') removeItem(cid, item.id, 1);
        s.queue = s.queue.filter((x) => x !== q);
        log(`${crawlerDef(cid).name}: ${item.name}${t && tid !== crawlerTarget(cid) ? ` → ${t.name}` : ''}`);
        break;
      }
      default:
        return fail(`unknown change "${action.type}"`);
    }
  } catch (e) {
    return fail(e.message);
  }

  pruneRolls();
  // the TV plays a fight's moments one after another (fightshow.js): note when it'll be done. Only
  // a fight on a battle map has the arena; a long backlog plays faster there, so it's capped.
  const shown = s.encounter || prev.encounter;
  if (shown && gridOf(idx.scenes.get(shown.sceneId))) {
    const ms = showMs(fx, s.fightPace);
    if (ms) s.showUntil = Math.min(Math.max(s.showUntil || 0, now) + ms, now + showCapMs(s.fightPace));
  }
  s.rev += 1;
  s.changedAt = now;
  s.said = appendSaid(s.said, newLines(prev, s), s.rev, now);
  return { state: s, fx };

  // -- helpers that need the working copy
  // crawlers in tonight's game: claimed and not marked absent (or, before anyone has joined, everyone not absent)
  // fights are sized for everyone in the party: crawlers nobody picked fight too (as companions
  // under autopilot, or played by the GM); only those marked sitting out don't count
  function playingCount() {
    return Object.values(s.crawlers).filter((c) => !c.absent).length;
  }
  // ---- group decisions
  function settleVote() {
    const v = s.restVote;
    if (!v || v.status !== 'voting') return;
    const vs = voters(s);
    if (vs.length && vs.every((cid) => v.votes[cid])) {
      v.status = 'gm';
      emit({ kind: 'rest-asks-gm', label: rules.rests[v.kind]?.label || v.kind });
      log(`Everyone wants a ${rules.rests[v.kind]?.label || v.kind}. Over to the GM.`);
    }
  }
  function startRest(kind, plan) {
    const rest = rules.rests?.[kind];
    if (!rest) throw new Error('no such rest');
    if (s.encounter) throw new Error('Not in the middle of a fight!');
    if (s.resting) throw new Error('already resting');
    const hours = Math.max(1, Math.round(rest.hours || 1));
    const at = Math.round(Number(plan?.at));
    s.restVote = null;
    s.resting = { id: id('z'), kind, label: rest.label || kind, hours, done: 0, at: now, nextAt: now + restPace(hours), plan: at >= 1 && at < hours ? { at, encounterId: plan.encounterId || null } : null };
    emit({ kind: 'rest-start', label: s.resting.label, hours });
    log(`${s.resting.label} (${hours} h): resting`);
  }
  /** A rest cut short: the hourly rate for each full hour slept, and nothing else. */
  function interruptRest(reason) {
    const r = s.resting;
    if (!r) throw new Error('nobody is resting');
    s.resting = null;
    const hourly = rules.rests.hour;
    if (hourly && r.done) restHeal('hour', hourly, null, r.done);
    emit({ kind: 'rest-interrupted', reason, label: r.label, done: r.done, hours: r.hours });
    log(`${r.label} cut short after ${r.done} h: ${reason}`);
  }
  /** Health, mana and injuries from a rest (`times` hours at the hourly rate). The clock is separate. */
  function restHeal(kind, rest, crawlerIds = null, times = 1) {
    const ids = crawlerIds || Object.keys(s.crawlers).filter((cid) => !live(cid).absent);
    const rank = REST_ORDER.indexOf(kind);
    for (const cid of ids) {
      const c = live(cid);
      const def = crawlerDef(cid);
      if (!c) continue;
      const maxMana = def.mana?.max ?? 0;
      if (rest.full) { c.hp = def.health.max; c.mana = maxMana; }
      else {
        const slot = slotSize(def.health.max, def.health.boxes ?? 10);
        c.hp = Math.min(def.health.max, c.hp + (rest.slots || 0) * slot * times);
        const gain = rest.mana ?? (rest.manaHalfInt ? Math.floor((def.stats?.int?.enhanced ?? 0) / 2) : 0);
        c.mana = Math.min(maxMana, c.mana + gain * times);
      }
      if (rank >= 0) c.effects = c.effects.filter((e) => !(REST_ORDER.includes(e.endsOn) && REST_ORDER.indexOf(e.endsOn) <= rank));
      if (c.hp > 0) c.effects = c.effects.filter((e) => e.effectId !== 'dying');
    }
  }
  /** Time passes on the floor clock, with a warning on the TV as it runs low. */
  function spendHours(n) {
    if (s.clock.hoursLeft === null || s.clock.hoursLeft === undefined || !n) return;
    const before = s.clock.hoursLeft;
    s.clock.hoursLeft = Math.max(0, before - n);
    const warn = clockWarnings(before, s.clock.hoursLeft, rules.dayHours);
    if (s.clock.hoursLeft === 0 && before > 0) warn.push('The floor clock has run out. The floor is collapsing!');
    for (const text of warn) {
      emit({ kind: 'announce', title: '⏳ The floor clock', text });
      s.feed.push({ t: now, kind: 'announce', title: '⏳ The floor clock', text });
      if (s.feed.length > 30) s.feed.shift();
    }
  }
  function bumpNudge() {
    const same = s.nudges?.sceneId === s.sceneId;
    s.nudges = { sceneId: s.sceneId, n: (same ? s.nudges.n : 0) + 1, at: now };
  }
  // ---- battle-map tokens
  function sceneGrid(sceneId) { return gridOf(idx.scenes.get(sceneId)); }
  // Scenes whose grid names the same "board" share token positions (e.g. one battlefield, two scenes).
  function boardOf(sceneId) { return (s.board[boardKey(idx, sceneId)] ??= {}); }
  function takenOn(sceneId) { return new Set(Object.values(boardOf(sceneId)).map(cellKey)); }
  function tokenExists(tokenId) {
    if (tokenId.startsWith('c:')) return !!live(tokenId.slice(2));
    if (tokenId.startsWith('n:')) return idx.npcs.has(tokenId.slice(2));
    return !!s.encounter?.monsters[tokenId];
  }
  /** Put tokens that aren't on the scene's board yet onto its start cells (or wherever is free). */
  function placeTokens(sceneId, tokenIds, wanted) {
    const g = sceneGrid(sceneId);
    if (!g) return;
    const board = boardOf(sceneId);
    const todo = tokenIds.filter((t) => !board[t]);
    const spots = placeMany(g, wanted(g), todo.length, takenOn(sceneId));
    todo.forEach((t, i) => { if (spots[i]) board[t] = spots[i]; });
  }
  // The crawlers someone is playing tonight (claimed by a phone), or everyone present if no phone has joined.
  // everyone in the party gets a token, companions too: they follow the players and fight
  function partyTokens() {
    return Object.entries(s.crawlers).filter(([, c]) => !c.absent).map(([cid]) => crawlerTarget(cid));
  }
  function dropTokens(test) {
    for (const board of Object.values(s.board)) for (const t of Object.keys(board)) if (test(t)) delete board[t];
  }

  function addMonsters(monsterId, count, place = true) {
    const def = idx.monsters.get(monsterId);
    if (!def) throw new Error(`unknown monster "${monsterId}"`);
    const existing = Object.values(s.encounter.monsters).filter((m) => m.monsterId === monsterId).length;
    const added = [];
    for (let i = 0; i < count; i += 1) {
      const mid = id('m');
      const n = existing + i + 1;
      const numbered = count > 1 || existing > 0;
      // numbered copies use the short name when there is one: "Goblin 3", not a long name six times
      s.encounter.monsters[mid] = { id: mid, monsterId, name: numbered ? `${def.short || def.name} ${n}` : def.name, hp: def.health.max, maxHp: def.health.max, effects: [], down: false, hidden: false };
      added.push(mid);
    }
    if (place && s.encounter.sceneId) placeTokens(s.encounter.sceneId, added, (g) => g.foes);
  }
  function enterPhase(to) {
    const e = s.encounter;
    const from = e.phase;
    if (to === 'declare' && (from === 'cleanup' || from === 'surprise')) {
      e.round += 1;
      e.attacks = [];
      for (const c of Object.values(s.crawlers)) c.actions = rules.actionsPerRound;
    }
    if (to === 'resolve') {
      for (const a of e.attacks) if (a.status === 'declared') { a.status = 'hit'; a.result = 'hit'; }
    }
    if (to === 'cleanup') {
      const reminders = [];
      for (const [cid, c] of Object.entries(s.crawlers)) {
        if (c.absent) continue;
        const dying = c.effects.find((x) => x.effectId === 'dying');
        if (dying && c.hp <= 0 && dying.rounds > 0) tickDying(cid, dying);
        for (const x of c.effects) if (x.roundDamage) reminders.push(`${crawlerDef(cid).name}: ${x.name} (${x.roundDamage})`);
      }
      for (const m of Object.values(e.monsters)) for (const x of m.effects) if (x.roundDamage && !m.down) reminders.push(`${m.name}: ${x.name} (${x.roundDamage})`);
      for (const r of reminders) log(`Clean up: ${r}`);
      tickRounds(e.round);
    }
    e.phase = to;
    e.phaseAt = now;
    emit({ kind: 'phase', phase: to, name: phaseName(to, rules), round: e.round });
  }
}

export { indexPack };
