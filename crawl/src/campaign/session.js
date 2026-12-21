// Session Zero: the start of a campaign, from the lobby to the first door. Players join on their
// phones and either pick a ready-made crawler or build their own (builder.js); the TV reveals the
// party; the System's announcement plays; an 18-second countdown runs; the party walks down the
// staircase to the door, and the campaign asks its first question. Pure: no DOM.
//
// It lives in state.campaign, beside the game state Par already uses: built and picked crawlers
// go into state.campaign.roster (the same crawler format as pack.crawlers) and into
// state.crawlers (their live health, gear and who holds them), so everything after Session Zero
// (fights, rolls, the map) works on them unchanged. A Par game has no state.campaign, and none of
// this runs.
//
// Phases, in order:
//   gather    players join, choose ready-made or build, and finish their crawler
//   reveal    the TV shows the party, one crawler at a time
//   announce  the System's announcement (a scene's read-aloud, so the narrator and clips work)
//   countdown the doors open in N seconds
//   stairs    the staircase down (another scene's read-aloud)
//   door      the first Crossroads: everyone votes; for now this is where the build stops
//   play      (later) the floor itself

import { createRng } from './rng.js';
import { buildCrawler, rollCrawlerNumber, rollStats, stagesFor, STEPS, BUILDER_DEFAULTS } from './builder.js';
import { createClock, spend, elapsed, dayOf, formatHours } from './clock.js';
import { createWorld, applyEffects, passTime, attitudeOf } from './world.js';
import { resolveOption } from './storylet.js';
import { tally, decide, record } from './crossroads.js';
import { liveCrawler, reduce } from '../state.js';

export const PHASES = ['gather', 'reveal', 'announce', 'countdown', 'stairs', 'door', 'play'];
export const PHASE_TITLES = {
  gather: 'Making crawlers',
  reveal: 'Meet the party',
  announce: 'The Announcement',
  countdown: 'The doors open',
  stairs: 'The staircase',
  door: 'The door',
  play: 'The floor',
};
/** The phases where every phone taps Continue before autopilot moves on. */
const SEEN_PHASES = new Set(['reveal', 'announce', 'stairs']);
/** Requests a phone may send in Session Zero (everything else is the GM's). */
export const PLAYER_SESSION_TYPES = new Set(['campaign/join', 'campaign/choose', 'campaign/pick-pregen', 'campaign/progress', 'campaign/roll', 'campaign/submit', 'campaign/unready', 'campaign/leave', 'campaign/seen', 'campaign/vote', 'campaign/veil']);
const MAX_NAME = 40;
const MAX_TEXT = 400;

const clean = (v, max = MAX_TEXT) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const builderOf = (idx) => idx.campaign?.builder || {};
const rulesOf = (idx) => ({ ...BUILDER_DEFAULTS, ...(builderOf(idx).rules || {}) });
const tablesOf = (idx) => builderOf(idx).tables || {};

/** A fresh Session Zero for a campaign pack's game state. */
export function createCampaign(pack, { seed = Date.now() } = {}) {
  const c = pack.campaign || {};
  const floor = c.floor ?? 1;
  const hours = c.collapseHours ?? pack.rules?.floorHours?.[floor] ?? 150;
  const dayHours = pack.rules?.dayHours ?? 30;
  const quests = {};
  for (const q of c.quests || []) quests[q.id] = { done: false, doneAt: 0 };
  return {
    v: 1,
    floor,
    phase: 'gather',
    rng: createRng(seed).state(),
    roster: [],
    items: [],
    players: {},
    allowAnimals: !!c.builder?.rules?.allowAnimals,
    veils: [],
    countdownUntil: 0,
    door: { votes: {}, result: null },
    clock: createClock({ hours, dayHours, marks: c.clockMarks || [] }),
    world: createWorld(c),
    crossroads: null,
    lastDecision: null,
    decisions: [],
    quests,
    hudUnlocked: !c.hudLock,
    guide: null,
    changedAt: 0,
  };
}

/** The pack the rest of the game sees: the campaign's crawlers and made-up items added in. */
export function withRoster(pack, campaign) {
  if (!campaign) return pack;
  return { ...pack, startFloor: campaign.floor ?? pack.startFloor ?? 1, crawlers: campaign.roster, items: [...(pack.items || []), ...(campaign.items || [])] };
}

/** The phones that have joined, in join order: [{ dev, ...player }]. */
export const playersOf = (campaign) => Object.entries(campaign?.players || {}).map(([dev, p]) => ({ dev, ...p })).sort((a, b) => a.at - b.at);

/** Everyone who joined has a finished crawler (and someone has). */
export function everyoneReady(campaign) {
  const list = playersOf(campaign);
  return list.length > 0 && list.every((p) => p.ready && p.crawlerId);
}

/** Who still has to tap Continue in a phase: device ids. */
export const notSeen = (campaign, phase = campaign.phase) => playersOf(campaign).filter((p) => p.crawlerId && !p.seen?.[phase]).map((p) => p.dev);

/** The opening's scenes and question from the pack. */
export const openingOf = (idx) => idx.campaign?.opening || {};

/** Voters at the door: crawlers held by a phone. */
const doorVoters = (campaign) => playersOf(campaign).filter((p) => p.crawlerId).map((p) => p.crawlerId);

/** Voters during live play: present crawlers held by an active phone (or all present if none on phone). */
function playVoters(state) {
  const present = Object.entries(state.crawlers || {}).filter(([, c]) => !c.absent);
  const phones = present.filter(([, c]) => c.claimedBy && !c.away).map(([cid]) => cid);
  return phones.length ? phones : present.map(([cid]) => cid);
}

/** Find a Crossroads definition in the campaign pack. */
const crossroadsDef = (idx, id) => (idx.campaign?.crossroads || []).find((x) => x.id === id) || null;

/** Ensure older saved campaign states have the play-mode fields initialized. */
function ensurePlayState(s, idx) {
  const cp = s.campaign;
  const c = idx.campaign || {};
  if (!cp.clock) cp.clock = createClock({ hours: c.collapseHours ?? idx.rules?.floorHours?.[cp.floor ?? 1] ?? 150, dayHours: idx.rules?.dayHours ?? 30, marks: c.clockMarks || [] });
  if (!cp.world) cp.world = createWorld(c);
  if (!cp.decisions) cp.decisions = [];
  if (!cp.quests) {
    cp.quests = {};
    for (const q of c.quests || []) cp.quests[q.id] = { done: false, doneAt: 0 };
  }
  if (typeof cp.hudUnlocked !== 'boolean') cp.hudUnlocked = !c.hudLock;
}

/** Run a standard reduce() action onto mutable state `s` and collect its fx. */
function stepGame(s, idx, action, fx, now) {
  const r = reduce(s, idx, action, now);
  if (r.error) return r;
  Object.assign(s, r.state);
  fx.push(...r.fx);
  return r;
}

/** Spend hours on the campaign clock, tick timed world clocks, and keep state.clock in sync. */
function spendCampaignHours(s, idx, hours, why, fx, now) {
  ensurePlayState(s, idx);
  const cp = s.campaign;
  if (!(hours > 0)) return;
  const from = elapsed(cp.clock);
  const res = spend(cp.clock, hours, why);
  cp.clock = res.clock;
  const to = elapsed(cp.clock);
  s.clock = { ...(s.clock || { floor: cp.floor }), floor: cp.floor, hoursLeft: cp.clock.left };
  const ticked = passTime(cp.world, from, to);
  cp.world = ticked.world;
  for (const ev of res.events) {
    if (ev.type === 'day') fx.push({ id: `fx${(s.seq += 1)}`, at: now, kind: 'announce', title: `Day ${ev.day}`, text: `${formatHours(cp.clock.left)} left before the floor collapses.` });
    if (ev.type === 'mark') fx.push({ id: `fx${(s.seq += 1)}`, at: now, kind: 'announce', title: ev.label, text: `${formatHours(cp.clock.left)} left on Floor ${cp.floor}.` });
  }
}

/** Complete a tutorial quest if it hasn't been completed yet, awarding its achievement/loot. */
function completeQuest(s, idx, questId, fx, now) {
  ensurePlayState(s, idx);
  const cp = s.campaign;
  const def = (idx.campaign?.quests || []).find((q) => q.id === questId);
  if (!def) return false;
  cp.quests[questId] ??= { done: false, doneAt: 0 };
  if (cp.quests[questId].done) return false;
  cp.quests[questId] = { done: true, doneAt: now };
  const ids = Object.entries(s.crawlers || {}).filter(([, c]) => !c.absent).map(([cid]) => cid);
  if (def.achievement && idx.achievements.has(def.achievement) && ids.length) {
    stepGame(s, idx, { type: 'award-achievement', achievementId: def.achievement, crawlerIds: ids }, fx, now);
  } else if (def.lootBoxId && idx.lootBoxes.has(def.lootBoxId)) {
    for (const cid of ids) stepGame(s, idx, { type: 'give-loot', crawlerId: cid, lootBoxId: def.lootBoxId }, fx, now);
  } else {
    stepGame(s, idx, { type: 'announce', title: `Quest complete: ${def.title}`, text: def.doneText || def.hint || '' }, fx, now);
  }
  return true;
}

/** Apply campaign world + concrete game effects (from a Crossroads option or door choice). */
function applyCampaignEffects(s, idx, effects, why, fx, now) {
  ensurePlayState(s, idx);
  const cp = s.campaign;
  const out = applyEffects(cp.world, effects || []);
  cp.world = out.world;
  const presentIds = () => Object.entries(s.crawlers || {}).filter(([, c]) => !c.absent).map(([cid]) => cid);
  for (const ev of out.events) {
    if (ev.type !== 'effect') continue;
    const e = ev.effect;
    if (e.hours) spendCampaignHours(s, idx, e.hours, why, fx, now);
    if (e.unlockHud && !cp.hudUnlocked) {
      cp.hudUnlocked = true;
      stepGame(s, idx, { type: 'announce', title: 'Crawler Interface Unlocked', text: 'Your full Health Bar, Mana, Heal spell, minimap and loot boxes are now online.' }, fx, now);
    }
    if (e.guide && idx.npcs.has(e.guide)) {
      cp.guide = e.guide;
      const npc = idx.npcs.get(e.guide);
      stepGame(s, idx, { type: 'table', mode: 'npc', npcId: e.guide, line: npc.lines?.[0] || '' }, fx, now);
      if (e.guideFavor) {
        for (const cid of presentIds()) if ((s.crawlers[cid]?.favor ?? 0) === 0) stepGame(s, idx, { type: 'favor', crawlerId: cid, delta: 1 }, fx, now);
      }
    }
    if (e.give) {
      for (const it of Array.isArray(e.give) ? e.give : [e.give]) {
        if (!it?.itemId || !idx.items.has(it.itemId)) continue;
        for (const cid of presentIds()) stepGame(s, idx, { type: 'give-item', crawlerId: cid, itemId: it.itemId, qty: it.qty ?? 1 }, fx, now);
      }
    }
    if (e.favor) {
      for (const cid of presentIds()) stepGame(s, idx, { type: 'favor', crawlerId: cid, delta: e.favor }, fx, now);
    }
    if (e.achievement && idx.achievements.has(e.achievement) && presentIds().length) {
      stepGame(s, idx, { type: 'award-achievement', achievementId: e.achievement, crawlerIds: presentIds() }, fx, now);
    }
    if (e.loot && idx.lootBoxes.has(e.loot)) {
      for (const cid of presentIds()) stepGame(s, idx, { type: 'give-loot', crawlerId: cid, lootBoxId: e.loot }, fx, now);
    }
    if (e.announce) {
      stepGame(s, idx, { type: 'announce', title: e.announce.title || 'The System', text: e.announce.text || '' }, fx, now);
    }
    if (e.rest) {
      stepGame(s, idx, { type: 'rest', kind: e.rest }, fx, now);
    }
    if (e.scene && idx.scenes.has(e.scene)) {
      stepGame(s, idx, { type: 'set-scene', sceneId: e.scene }, fx, now);
      if (idx.campaign?.guildScene && e.scene === idx.campaign.guildScene) {
        if (!cp.hudUnlocked) {
          cp.hudUnlocked = true;
          stepGame(s, idx, { type: 'announce', title: 'Crawler Interface Unlocked', text: 'Your full Health Bar, Mana, Heal spell, minimap and loot boxes are now online.' }, fx, now);
        }
        completeQuest(s, idx, 'find-guild', fx, now);
      }
    }
    if (e.encounter) {
      const targetScene = e.scene || s.sceneId;
      stepGame(s, idx, { type: 'encounter-start', sceneId: targetScene, encounterId: e.encounter, surprise: e.surprise || null }, fx, now);
    }
  }
}

/** Commit a settled Crossroads vote: log it, mark its beat done, spend hours, apply option effects. */
function commitCrossroads(s, idx, cr, decision, fx, now) {
  const cp = s.campaign;
  const opt = (cr.options || []).find((o) => o.id === decision.choice);
  const rec = record(cr, decision, elapsed(cp.clock));
  cp.decisions = [...(cp.decisions || []), rec];
  cp.lastDecision = { id: cr.id, title: cr.title || cr.question, optionId: opt?.id, label: opt?.label || decision.choice, how: decision.how, at: now };
  const beatScene = cp.crossroads?.sceneId || s.sceneId;
  const beatIndex = cp.crossroads?.beatIndex;
  cp.crossroads = null;
  if (Number.isInteger(beatIndex) && beatScene) {
    stepGame(s, idx, { type: 'beat', sceneId: beatScene, index: beatIndex, done: true }, fx, now);
  }
  fx.push({ id: `fx${(s.seq += 1)}`, at: now, kind: 'crossroads-done', idRef: cr.id, title: cr.title || cr.question, choice: opt?.label || decision.choice, how: decision.how });
  s.log.push({ t: now, text: `Crossroads (${cr.title || cr.id}): ${opt?.label || decision.choice}` });
  if (s.log.length > 60) s.log.splice(0, s.log.length - 60);
  if (opt) applyCampaignEffects(s, idx, resolveOption(opt), opt.label, fx, now);
}

/** Sync campaign clock, HUD unlock, and tutorial quests after any normal game action during play. */
function postPlayHooks(prev, s, fx, idx, action, now) {
  ensurePlayState(s, idx);
  const cp = s.campaign;
  // keep campaign clock synced if rest or GM clock action spent hours
  if (Number.isFinite(prev.clock?.hoursLeft) && Number.isFinite(s.clock?.hoursLeft) && s.clock.hoursLeft < prev.clock.hoursLeft) {
    spendCampaignHours(s, idx, prev.clock.hoursLeft - s.clock.hoursLeft, action.type, fx, now);
  }
  // entering the Tutorial Guild unlocks the HUD and completes Find a Tutorial Guild
  if (idx.campaign?.guildScene && s.sceneId === idx.campaign.guildScene && prev.sceneId !== s.sceneId) {
    if (!cp.hudUnlocked) {
      cp.hudUnlocked = true;
      stepGame(s, idx, { type: 'announce', title: 'Crawler Interface Unlocked', text: 'Your full Health Bar, Mana, Heal spell, minimap and loot boxes are now online.' }, fx, now);
    }
    completeQuest(s, idx, 'find-guild', fx, now);
  }
  // automatic tutorial quests from combat/actions
  if (fx.some((f) => f.kind === 'damage' && f.amount > 0 && !String(f.targetId || '').startsWith('c:'))) {
    completeQuest(s, idx, 'use-weapon', fx, now);
  }
  if (fx.some((f) => f.kind === 'down' && f.monster)) {
    completeQuest(s, idx, 'kill-mob', fx, now);
  }
  if ((action.type === 'use-item' && idx.items.get(action.itemId)?.use?.manaCost) || (action.type === 'submit' && action.action?.kind === 'attack' && action.action?.mana)) {
    completeQuest(s, idx, 'cast-spell', fx, now);
  }
}

/**
 * Handle a campaign/* action. Anything else goes to the game's own reduce(). Returns
 * { state, fx, error } like reduce().
 */
export function reduceCampaign(prev, idx, action, now = Date.now()) {
  if (!String(action?.type || '').startsWith('campaign/')) {
    const r = reduce(prev, idx, action, now);
    if (!r.error && r.state?.campaign?.phase === 'play') {
      const s = structuredClone(r.state);
      const fx = [...r.fx];
      postPlayHooks(prev, s, fx, idx, action, now);
      return { state: s, fx, error: null };
    }
    return r;
  }
  const by = action.by ?? 'gm';
  if (!prev.campaign) return { state: prev, fx: [], error: 'this game isn’t a campaign' };
  if (by !== 'gm' && !PLAYER_SESSION_TYPES.has(action.type)) return { state: prev, fx: [], error: `${action.type} is GM-only` };
  const s = structuredClone(prev);
  const cp = s.campaign;
  const fx = [];
  const fail = (error) => ({ state: prev, fx: [], error });
  const emit = (e) => fx.push({ id: `fx${(s.seq += 1)}`, at: now, ...e });
  const log = (text) => { s.log.push({ t: now, text }); if (s.log.length > 60) s.log.splice(0, s.log.length - 60); };
  const rng = createRng(cp.rng);
  const save = () => { cp.rng = rng.state(); };
  const me = () => cp.players[by];
  const gathering = () => cp.phase === 'gather';
  const tables = tablesOf(idx);
  const rules = rulesOf(idx);
  const pregens = idx.campaign?.pregens || [];
  const who = (p) => p?.summary?.name || p?.name || 'A new crawler';

  // take a crawler off the roster (and out of the live game)
  const drop = (crawlerId) => {
    if (!crawlerId) return;
    cp.roster = cp.roster.filter((c) => c.id !== crawlerId);
    cp.items = cp.items.filter((it) => !it.id.startsWith(`${crawlerId}-`));
    delete s.crawlers[crawlerId];
    for (const p of Object.values(cp.players)) if (p.crawlerId === crawlerId) { p.crawlerId = null; p.ready = false; }
  };
  const add = (def, dev) => {
    cp.roster.push(def);
    const live = liveCrawler(def, idx);
    live.claimedBy = dev;
    s.crawlers[def.id] = live;
  };
  const uniqueId = (base) => {
    const taken = new Set([...cp.roster.map((c) => c.id), ...pregens.map((c) => c.id)]);
    if (!taken.has(base)) return base;
    for (let i = 2; ; i += 1) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
  };
  const rollFx = (p, label, sides, value, extra = {}) => emit({ kind: 'roll', purpose: 'build', name: who(p), label, faces: [{ sides, value }], total: value, mod: 0, ...extra });

  switch (action.type) {
    // ---------------------------------------------------------------- phones
    case 'campaign/join': {
      if (!gathering() && !me()) return fail('the party has already set off: ask the GM to let you in');
      const p = cp.players[by] ??= { at: now, name: '', mode: null, step: STEPS[0], ready: false, crawlerId: null, summary: null, rolls: {}, seen: {} };
      if (action.name !== undefined) p.name = clean(action.name, MAX_NAME);
      emit({ kind: 'session-joined', dev: by, name: p.name });
      break;
    }
    case 'campaign/choose': {
      const p = me();
      if (!p) return fail('join first');
      if (!gathering()) return fail('the party has already set off');
      const mode = action.mode ?? null; // null: back to the choice
      if (![null, 'pregen', 'build'].includes(mode)) return fail('choose ready-made or build');
      if (p.crawlerId) drop(p.crawlerId);
      p.mode = mode;
      p.ready = false;
      break;
    }
    case 'campaign/pick-pregen': {
      const p = me();
      if (!p) return fail('join first');
      if (!gathering()) return fail('the party has already set off');
      const def = pregens.find((c) => c.id === action.pregenId);
      if (!def) return fail('no such crawler');
      const holder = cp.roster.find((c) => c.id === def.id) && s.crawlers[def.id]?.claimedBy;
      if (holder && holder !== by) return fail(`${def.name} is already taken`);
      if (p.crawlerId && p.crawlerId !== def.id) drop(p.crawlerId);
      if (!cp.roster.some((c) => c.id === def.id)) add(structuredClone(def), by);
      else s.crawlers[def.id].claimedBy = by;
      p.mode = 'pregen';
      p.crawlerId = def.id;
      p.ready = true;
      p.summary = { name: def.name };
      emit({ kind: 'session-ready', dev: by, crawlerId: def.id, name: def.name, how: 'pregen' });
      log(`${def.name} (ready-made) is in`);
      break;
    }
    case 'campaign/progress': {
      const p = me();
      if (!p) return fail('join first');
      if (STEPS.includes(action.step) || action.step === 'review') p.step = action.step;
      const sm = action.summary || {};
      p.summary = {
        name: clean(sm.name, MAX_NAME),
        kind: sm.kind === 'animal' ? 'animal' : 'human',
        species: clean(sm.species, MAX_NAME),
        crawlerNumber: clean(sm.crawlerNumber, 12),
        stats: sm.stats && typeof sm.stats === 'object' ? Object.fromEntries(Object.entries(sm.stats).filter(([k, v]) => /^(str|int|con|dex|cha)$/.test(k) && Number.isInteger(v)).map(([k, v]) => [k, v])) : null,
        picks: (Array.isArray(sm.picks) ? sm.picks : []).slice(0, 12).map((x) => clean(x, 60)),
        skills: (Array.isArray(sm.skills) ? sm.skills : []).slice(0, 16).map((x) => clean(x, 40)),
      };
      break;
    }
    case 'campaign/roll': {
      const p = me();
      if (!p) return fail('join first');
      if (!gathering()) return fail('the party has already set off');
      const what = String(action.what || '');
      p.rolls ??= {};
      if (what === 'number') {
        const n = rollCrawlerNumber(rng, rules);
        p.rolls.number = n;
        emit({ kind: 'session-number', dev: by, name: who(p), number: n });
      } else if (what === 'stats') {
        if (p.rolls.stats) return fail('your stats are already rolled (the GM can allow a reroll)');
        const values = rollStats(rng, rules);
        p.rolls.stats = values;
        for (const [k, v] of Object.entries(values)) rollFx(p, `${k.toUpperCase()}${rules.rerollBelow === 2 ? ' (1s roll again)' : rules.rerollBelow > 2 ? ` (under ${rules.rerollBelow} rolls again)` : ''}`, rules.rollSides, v, { stat: k });
        log(`${who(p)} rolled stats: ${Object.values(values).join(' ')}`);
      } else if (what.startsWith('bg:')) {
        const stage = stagesFor({ kind: action.kind }, tables).find((st) => st.id === what.slice(3));
        if (!stage) return fail('no such background table');
        if (p.rolls[what] !== undefined) return fail(`you already rolled for your ${stage.label || stage.id}`);
        const sides = stage.die ?? stage.options.length;
        const v = rng(sides);
        p.rolls[what] = v;
        rollFx(p, `${stage.label || stage.id}: ${stage.options[v - 1]?.name ?? '?'}`, sides, v);
      } else if (what.startsWith('personal:')) {
        const key = what.slice(9);
        const list = tables.personal?.[key];
        if (!list?.length) return fail('no such table');
        if (p.rolls[what] !== undefined) return fail('you already rolled that one');
        const v = rng(list.length);
        p.rolls[what] = v;
        rollFx(p, { trauma: 'Past trauma', looseEnd: 'Loose end', regret: 'Regret' }[key] || key, list.length, v);
      } else return fail('nothing to roll there');
      save();
      break;
    }
    case 'campaign/submit': {
      const p = me();
      if (!p) return fail('join first');
      if (!gathering()) return fail('the party has already set off');
      const draft = action.draft || {};
      if (JSON.stringify(draft).length > 20000) return fail('that crawler is too long to send');
      if (draft.kind === 'animal') {
        if (!cp.allowAnimals) return fail('animal crawlers need the GM’s OK');
        if (cp.roster.some((c) => c.race !== 'Human' && c.id !== p.crawlerId && c.built)) return fail('only one animal crawler per party');
      }
      if (p.rolls?.stats && draft.stats?.method !== 'roll') return fail('you rolled your stats, so those are the ones you use (the GM can allow a reroll)');
      if (draft.stats?.method === 'roll') {
        const rolled = p.rolls?.stats;
        if (!rolled || Object.entries(rolled).some(([k, v]) => draft.stats.values?.[k] !== v)) return fail('rolled stats have to be the ones you rolled');
      }
      const old = p.crawlerId;
      if (old) drop(old);
      let def;
      try {
        def = buildCrawler(draft, tables, rules, { id: uniqueId(`c-${(draft.name || 'crawler').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'crawler'}`) });
      } catch (e) { return fail(e.message); }
      const { newItems = [], startLoot = [], ...sheet } = def;
      cp.items.push(...newItems);
      add(sheet, by);
      for (const boxId of startLoot) if (idx.lootBoxes.has(boxId)) s.crawlers[sheet.id].pendingLoot.push({ id: `l${(s.seq += 1)}`, lootBoxId: boxId });
      p.mode = 'build';
      p.crawlerId = sheet.id;
      p.ready = true;
      p.step = 'review';
      p.summary = { ...(p.summary || {}), name: sheet.name };
      emit({ kind: 'session-ready', dev: by, crawlerId: sheet.id, name: sheet.name, how: 'built' });
      log(`${sheet.name} (built) is in`);
      break;
    }
    case 'campaign/unready': {
      const p = me();
      if (!p) return fail('join first');
      if (!gathering()) return fail('the party has already set off');
      if (p.crawlerId) drop(p.crawlerId);
      p.ready = false;
      break;
    }
    case 'campaign/leave': {
      const p = me();
      if (!p) break;
      if (!gathering()) return fail('the party has already set off');
      if (p.crawlerId) drop(p.crawlerId);
      delete cp.players[by];
      break;
    }
    case 'campaign/veil': {
      const p = me();
      if (!p) return fail('join first');
      const ids = new Set((idx.campaign?.safety?.veils || []).map((v) => v.id));
      p.veils = (Array.isArray(action.veils) ? action.veils : []).filter((v) => ids.has(v));
      // the table's veils: anything anyone asked for (nobody sees who asked)
      cp.veils = [...new Set(Object.values(cp.players).flatMap((x) => x.veils || []))].sort();
      break;
    }
    case 'campaign/seen': {
      const p = me();
      if (!p) return fail('join first');
      if (action.phase !== cp.phase) break; // a late tap from the phase before: nothing to do
      p.seen = { ...(p.seen || {}), [cp.phase]: now };
      break;
    }
    case 'campaign/vote': {
      const p = me();
      const cid = p?.crawlerId || Object.entries(s.crawlers || {}).find(([, c]) => c.claimedBy === by)?.[0];
      if (!cid) return fail('you need a crawler to vote');
      if (cp.phase === 'door') {
        if (cp.door.result) return fail('the party has already decided');
        const q = openingOf(idx).door;
        if (!q?.options?.some((o) => o.id === action.option)) return fail('that isn’t one of the choices');
        cp.door.votes[cid] = action.option;
        const t = tally(q, cp.door.votes, doorVoters(cp));
        if (!t.missing.length) {
          cp.door.result = { at: now, counts: t.counts, votes: { ...cp.door.votes } };
          emit({ kind: 'session-door', counts: t.counts });
          log(`At the door: ${Object.entries(t.counts).map(([k, n]) => `${n} ${k}`).join(', ')}`);
        }
        break;
      }
      if (cp.phase === 'play' && cp.crossroads && !cp.crossroads.result) {
        const cr = crossroadsDef(idx, cp.crossroads.id);
        if (!cr?.options?.some((o) => o.id === action.option)) return fail('that isn’t one of the choices');
        cp.crossroads.votes[cid] = action.option;
        const voters = playVoters(s);
        const decision = decide(cr, cp.crossroads.votes, voters, { rng: s.autopilot?.on ? rng : null });
        if (decision) {
          commitCrossroads(s, idx, cr, decision, fx, now);
          save();
        }
        break;
      }
      return fail('nothing to vote on yet');
    }
    case 'campaign/crossroads-open': {
      if (cp.phase !== 'play') return fail('the campaign hasn’t entered the floor yet');
      const cr = crossroadsDef(idx, action.crossroadsId);
      if (!cr) return fail(`unknown crossroads "${action.crossroadsId}"`);
      cp.crossroads = { id: cr.id, sceneId: action.sceneId || s.sceneId, beatIndex: Number.isInteger(action.beatIndex) ? action.beatIndex : null, votes: {}, result: null, startedAt: now };
      emit({ kind: 'crossroads', id: cr.id, title: cr.title || cr.question, question: cr.question });
      log(`Crossroads: ${cr.title || cr.question}`);
      break;
    }
    case 'campaign/crossroads-decide': {
      if (!cp.crossroads) return fail('no Crossroads is open');
      const cr = crossroadsDef(idx, cp.crossroads.id);
      if (!cr) return fail('Crossroads definition missing');
      const voters = playVoters(s);
      const votes = { ...cp.crossroads.votes };
      if (!Object.keys(votes).length && action.option && cr.options.some((o) => o.id === action.option)) {
        const decision = { choice: action.option, how: 'ruling', rolls: null, dissent: [], canSplit: false };
        commitCrossroads(s, idx, cr, decision, fx, now);
        save();
        break;
      }
      const decision = decide(cr, votes, voters, { close: true, ruling: action.option, rng });
      if (!decision) return fail('pick an option to decide the Crossroads');
      commitCrossroads(s, idx, cr, decision, fx, now);
      save();
      break;
    }
    case 'campaign/unlock-hud':
      ensurePlayState(s, idx);
      cp.hudUnlocked = action.on !== false;
      if (cp.hudUnlocked) stepGame(s, idx, { type: 'announce', title: 'Crawler Interface Unlocked', text: 'Your full Health Bar, Mana, Heal spell, minimap and loot boxes are now online.' }, fx, now);
      break;
    case 'campaign/spend-hours': {
      const h = Number(action.hours);
      if (!(h > 0)) return fail('hours must be positive');
      spendCampaignHours(s, idx, h, clean(action.why || action.reason || 'time passes', 80), fx, now);
      break;
    }
    case 'campaign/set-flag': {
      ensurePlayState(s, idx);
      const key = clean(action.flag, 60).replace(/[^a-zA-Z0-9._-]/g, '');
      if (!key) return fail('flag needs a name');
      cp.world = { ...cp.world, flags: { ...(cp.world?.flags || {}), [key]: action.value ?? true } };
      log(`Flag set: ${key}`);
      break;
    }

    // ---------------------------------------------------------------- the GM
    case 'campaign/allow-animals':
      cp.allowAnimals = !!action.on;
      break;
    case 'campaign/reroll-ok': {
      const p = cp.players[action.dev];
      if (!p) return fail('no such player');
      if (action.what) delete p.rolls?.[action.what]; else p.rolls = {};
      log(`The GM allowed ${who(p)} a reroll`);
      break;
    }
    case 'campaign/kick': {
      const p = cp.players[action.dev];
      if (!p) return fail('no such player');
      if (p.crawlerId && gathering()) drop(p.crawlerId);
      else if (p.crawlerId && s.crawlers[p.crawlerId]) s.crawlers[p.crawlerId].claimedBy = null;
      delete cp.players[action.dev];
      break;
    }
    case 'campaign/next':
    case 'campaign/phase': {
      const to = action.type === 'campaign/phase' ? action.phase : PHASES[PHASES.indexOf(cp.phase) + 1];
      if (!PHASES.includes(to)) return fail('no such step');
      const op = openingOf(idx);
      if (to === 'play' && !(op.firstScene && idx.scenes.has(op.firstScene))) return fail('the floor itself isn’t built yet: this is where Session Zero ends for now');
      const from = cp.phase;
      if (from === 'gather' && PHASES.indexOf(to) > 0) {
        if (!cp.roster.length) return fail('nobody has a crawler yet');
        const waiting = playersOf(cp).filter((p) => !p.ready);
        if (waiting.length && !action.force) return fail(`still making crawlers: ${waiting.map(who).join(', ')}`);
        // anyone still building sits this part out; their phone can join later
        for (const p of waiting) delete cp.players[p.dev];
      }
      cp.phase = to;
      if (to === 'announce' && op.announceScene && idx.scenes.has(op.announceScene)) s.sceneId = op.announceScene;
      if (to === 'stairs' && op.stairsScene && idx.scenes.has(op.stairsScene)) s.sceneId = op.stairsScene;
      if (to === 'countdown') cp.countdownUntil = now + (op.countdown ?? 18) * 1000;
      if (to === 'door') cp.door = { votes: {}, result: null };
      if (to === 'gather') { cp.countdownUntil = 0; for (const p of Object.values(cp.players)) p.seen = {}; }
      if (to === 'play') {
        ensurePlayState(s, idx);
        // carry the door vote's flags and time cost into Floor One
        if (op.door && cp.door?.votes && Object.keys(cp.door.votes).length) {
          const d = decide(op.door, cp.door.votes, doorVoters(cp), { close: true, rng });
          const opt = d && (op.door.options || []).find((o) => o.id === d.choice);
          if (opt) {
            cp.decisions = [...(cp.decisions || []), record(op.door, d, elapsed(cp.clock))];
            applyCampaignEffects(s, idx, resolveOption(opt), opt.label, fx, now);
          }
        }
        s.clock = { floor: cp.floor, hoursLeft: cp.clock.left };
        stepGame(s, idx, { type: 'set-scene', sceneId: op.firstScene }, fx, now);
        completeQuest(s, idx, 'party-time', fx, now);
        save();
      }
      s.tv = { mode: to === 'gather' ? 'lobby' : 'scene' };
      emit({ kind: 'session-phase', phase: to, from });
      log(`Session Zero: ${PHASE_TITLES[to]}`);
      break;
    }
    default:
      return fail(`unknown campaign action ${action.type}`);
  }
  cp.changedAt = now;
  s.rev += 1;
  return { state: s, fx, error: null };
}

/**
 * What runs Session Zero next, the same shape as autopilot.js nextMove: { at, acts, why,
 * narrate? }. The countdown ends on its own (even with nobody at the console); with autopilot
 * on, it also moves on once everyone's ready, and reads the announcement and the stairs.
 * opts: { now, auto (autopilot is on), narrating, read: { sceneId: true } (already read) }.
 */
export function sessionMove(state, idx, { now = Date.now(), auto = false, narrating = false, read = {} } = {}) {
  const cp = state.campaign;
  const idle = { at: null, acts: [], why: 'waiting' };
  if (!cp) return idle;
  const next = (why, extra = {}) => ({ at: now, acts: [{ type: 'campaign/next', ...extra }], why });
  if (cp.phase === 'countdown') {
    if (now >= cp.countdownUntil) return next('the doors are open');
    return { at: cp.countdownUntil, acts: [], why: 'the countdown' };
  }
  // If every player clicked Continue during a Session Zero dialogue (reveal/announce/stairs),
  // immediately skip the rest of the narration and move forward (whether autopilot is on or off).
  if (SEEN_PHASES.has(cp.phase) && playersOf(cp).length > 0 && notSeen(cp).length === 0) {
    return { at: now, acts: [{ type: 'campaign/next' }], why: 'everyone clicked Continue', skipNarration: true };
  }
  if (!auto) return idle;
  if (cp.phase === 'gather') {
    if (!everyoneReady(cp)) return { ...idle, why: 'players are making crawlers' };
    // a moment for the last one in to see their name on the TV
    const settle = (cp.changedAt || 0) + 4000;
    return settle > now ? { at: settle, acts: [], why: 'everyone’s ready' } : next('everyone’s ready');
  }
  const op = openingOf(idx);
  const sceneOf = { announce: op.announceScene, stairs: op.stairsScene }[cp.phase];
  if (sceneOf && idx.scenes.has(sceneOf) && !read[sceneOf] && !narrating) {
    const paras = (idx.scenes.get(sceneOf).readAloud || []).map((_, i) => i);
    if (paras.length) return { at: now, acts: [], why: 'reading it out', narrate: { sceneId: sceneOf, paras } };
  }
  if (SEEN_PHASES.has(cp.phase)) {
    if (narrating) return { ...idle, why: 'the voice is reading' };
    return notSeen(cp).length ? { ...idle, why: 'waiting for everyone to tap Continue' } : next('everyone’s seen it');
  }
  if (cp.phase === 'door' && cp.door?.result && op.firstScene && idx.scenes.has(op.firstScene)) {
    const settle = (cp.door.result.at || cp.changedAt || 0) + 3000;
    return settle > now ? { at: settle, acts: [], why: 'stepping through the door' } : next('through the door');
  }
  return idle;
}

/**
 * What the phones and the TV may see of Session Zero. Read-aloud text appears only once its
 * phase has come; builder tables only while crawlers are being made.
 */
export function publicCampaign(state, idx, pack) {
  const cp = state.campaign;
  if (!cp) return null;
  const c = idx.campaign || {};
  const op = c.opening || {};
  const at = PHASES.indexOf(cp.phase);
  const reached = (phase) => at >= PHASES.indexOf(phase);
  const scene = (id) => (id && idx.scenes.get(id)) || null;
  const announce = scene(op.announceScene);
  const stairs = scene(op.stairsScene);
  const holderOf = (id) => (cp.roster.some((x) => x.id === id) ? state.crawlers[id]?.claimedBy || null : null);
  const door = op.door && reached('door') ? (() => {
    const t = tally(op.door, cp.door.votes, doorVoters(cp));
    return {
      question: op.door.question || '',
      text: op.door.text || '',
      options: op.door.options.map((o) => ({ id: o.id, label: o.label, hint: o.hint || '' })),
      counts: t.counts,
      voted: Object.keys(cp.door.votes),
      missing: t.missing,
      result: cp.door.result ? { counts: cp.door.result.counts, votes: cp.door.result.votes } : null,
      teaser: cp.door.result && !op.firstScene ? (op.door.teaser || null) : null,
      hasPlay: !!(op.firstScene && idx.scenes.has(op.firstScene)),
    };
  })() : null;
  const activeCr = cp.phase === 'play' && cp.crossroads ? (() => {
    const cr = crossroadsDef(idx, cp.crossroads.id);
    if (!cr) return null;
    const voters = playVoters(state);
    const t = tally(cr, cp.crossroads.votes, voters);
    return {
      id: cr.id,
      kind: cr.kind || null,
      title: cr.title || cr.question,
      question: cr.question,
      text: cr.text || '',
      options: (cr.options || []).map((o) => ({
        id: o.id,
        label: o.label,
        hint: o.hint || '',
        hours: o.cost?.hours || 0,
        costText: o.cost?.hours ? formatHours(o.cost.hours) : '',
      })),
      counts: t.counts,
      votes: { ...(cp.crossroads.votes || {}) },
      voted: Object.keys(cp.crossroads.votes || {}),
      missing: t.missing,
      leaders: t.leaders,
      tie: t.tie,
    };
  })() : null;
  const clockView = cp.clock ? {
    total: cp.clock.total,
    left: cp.clock.left,
    elapsed: elapsed(cp.clock),
    day: dayOf(cp.clock),
    dayHours: cp.clock.dayHours,
    text: formatHours(cp.clock.left),
  } : null;
  const quests = (c.quests || []).map((q) => ({ id: q.id, title: q.title, hint: q.hint || '', done: !!cp.quests?.[q.id]?.done }));
  const worldClocks = Object.entries(cp.world?.clocks || {}).filter(([, x]) => x.visible).map(([id, x]) => ({ id, label: x.label, filled: x.filled, segments: x.segments, done: !!x.done }));
  const factions = Object.keys(cp.world?.factions || {}).map((id) => ({ id, label: (c.factions || []).find((f) => f.id === id)?.label || id, attitude: attitudeOf(cp.world, id) }));
  return {
    phase: cp.phase,
    phases: PHASES.filter((p) => p !== 'play').map((p) => ({ id: p, title: PHASE_TITLES[p] })),
    title: pack.title,
    blurb: c.blurb || pack.about || '',
    floor: cp.floor,
    players: playersOf(cp).map((p) => ({ dev: p.dev, name: p.name, mode: p.mode, step: p.step, ready: !!p.ready, crawlerId: p.crawlerId, summary: p.summary, rolls: p.rolls || {}, seen: Object.keys(p.seen || {}), veils: p.veils || [] })),
    allowAnimals: !!cp.allowAnimals,
    safety: c.safety ? { warning: c.safety.warning || '', veils: c.safety.veils || [] } : null,
    veils: cp.veils,
    pregens: cp.phase === 'gather' ? (c.pregens || []).map((d) => ({
      id: d.id, name: d.name, race: d.race || '', pronouns: d.pronouns || '', portrait: d.portrait || '', blurb: d.blurb || '', level: d.level ?? 1,
      stats: Object.fromEntries(Object.entries(d.stats || {}).map(([k, v]) => [k, v.enhanced])),
      hp: d.health?.max ?? 0, evade: d.evade ?? 0,
      attacks: (d.attacks || []).map((a) => `${a.name} ${a.damage}`),
      skills: (d.skills || []).slice(0, 12).map((x) => `${x.name} ${x.rank}`),
      takenBy: holderOf(d.id),
    })) : [],
    builder: cp.phase === 'gather' ? { rules: c.builder?.rules || {}, tables: c.builder?.tables || {} } : null,
    announcement: announce && reached('announce') ? { title: announce.title || '', lines: announce.readAloud || [], terminal: announce.terminal || null, sceneId: announce.id } : null,
    countdown: { seconds: op.countdown ?? 18, until: cp.phase === 'countdown' ? cp.countdownUntil : 0 },
    stairs: stairs && reached('stairs') ? { title: stairs.title || '', lines: stairs.readAloud || [], image: stairs.image || '', sceneId: stairs.id } : null,
    door,
    notSeen: SEEN_PHASES.has(cp.phase) ? notSeen(cp) : [],
    clock: clockView,
    hudLocked: cp.phase === 'play' && !cp.hudUnlocked,
    guide: cp.guide ? { id: cp.guide, name: idx.npcs.get(cp.guide)?.name || cp.guide } : null,
    crossroads: activeCr,
    lastDecision: cp.lastDecision || null,
    quests,
    clocks: worldClocks,
    factions,
    flags: Object.keys(cp.world?.flags || {}),
  };
}
