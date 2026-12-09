// The veteran: one companion crawler the GM marks 🎓 who plays like someone with hundreds of
// tabletop games behind them. It knows the adventure's secrets the way an old hand does, by the
// pattern ("a parrot on a sign? Talk to the parrot"), and it leads by example: it goes first,
// beckons the others over, hints, and only does the thing itself when the table is stuck.
// Pure: autopilot.js asks it for the next move. It runs only under autopilot and outside fights.
//
// What it does comes from the pack (see the README), per scene:
//   beat.vet = { say, lead }   say: a line in chat when the step comes up (an example to follow:
//                              its own intro, its favorite band); lead: the step waits for a crawler
//                              to do it (Talk to the hot dog), and the step's own content is
//                              the payoff
//   scene.secrets = [{ id, before, ...lead, roll?, find?, miss?, give?, loot? }]
//                              extras off the main path, found before step `before` runs: someone
//                              searches (a roll, maybe), and a card says what they found
// A lead: { say (the beckon), hint (plainer, once nobody bites), line (what the veteran says when it
// does it itself), act ("checks the cart": how a player doing it reads in chat), button (the
// phone's button), spot [col,row] or near: npcId (where it walks first), wait (ms per stage) }.
// A secret also has: roll (like a card's), find / miss (the card's text), give [{ itemId, qty }]
// (qty may be dice, "2d6"), loot (a loot box id), refill: 'mana'.
// Any line can be one string or { crawlerId: "…", "*": "…" } so it fits whoever the veteran is;
// "{name}" becomes the veteran's name.

import { gridOf, distance, stepToward, cellKey } from './board.js';
import { boardKey, crawlerTarget } from './state.js';
import { isSuccess } from './rules.js';
import { parseDice, rollDice, secureRandomInt } from './dice.js';

/** How long the veteran waits on the table before each nudge: the hint, then doing it itself. */
export const VET_PATIENCE = 45000;
const WALK = 900;
const BRISK = 1600;

/** How the veteran introduces itself when the GM picks it (the pack's veteran.hello replaces it). */
export const VET_HELLO = 'Alright, crawlers, stick with me. I’ve played more of these than I can count, and they all have tells. I’ll point; you poke.';

/** Praise when a player takes a lead (the pack's veteran.praise replaces these). */
export const PRAISE = [
  'Now you’re playing!',
  'Ha! That’s the instinct. Always poke the weird thing.',
  'See? The good stuff is never on the main path.',
  'That’s how it’s done. The dungeon rewards the curious.',
];

/** A line for this veteran: a string, or { [crawlerId]: text, '*': fallback }; "{name}" filled in. */
export function vetLine(x, cid, name = '') {
  const t = typeof x === 'string' ? x : x && typeof x === 'object' ? (x[cid] ?? x['*'] ?? '') : '';
  return String(t || '').replaceAll('{name}', name);
}

/**
 * What the veteran has to do before step `i` of a scene runs (i = the step count: after the last
 * one), in order: the scene's secrets found before it, the step's own line, then the step's lead.
 * [{ key, kind: 'say'|'lead', ...spec }]
 */
export function vetQueue(scene, i) {
  const out = [];
  for (const s of scene?.secrets || []) if (s.before === i) out.push({ ...s, key: `s:${s.id}`, kind: 'lead', secret: true });
  const v = scene?.beats?.[i]?.vet;
  if (v?.say) out.push({ key: `say:${i}`, kind: 'say', say: v.say });
  if (v?.lead) out.push({ ...v.lead, key: `b:${i}`, kind: 'lead', beat: i });
  return out;
}

/** The pack's spec for a lead key ("s:<id>" or "b:<step>") in a scene, or null. */
export function leadSpec(scene, key) {
  if (!scene || !key) return null;
  if (key.startsWith('s:')) return (scene.secrets || []).find((x) => x.id === key.slice(2)) || null;
  if (key.startsWith('b:')) return scene.beats?.[Number(key.slice(2))]?.vet?.lead || null;
  return null;
}

/** What the phones and TV see of the veteran: who it is and what it's beckoning at (never what's there). */
export function publicVeteran(state, idx) {
  const v = state.veteran;
  const def = v && idx.crawlers.get(v.crawlerId);
  if (!def) return null;
  const L = v.lead;
  const spec = L && leadSpec(idx.scenes.get(L.sceneId), L.key);
  return {
    crawlerId: v.crawlerId, name: def.name, portrait: def.portrait || '',
    lead: L && L.sceneId === state.sceneId ? {
      key: L.key, text: L.text, button: L.button, title: L.title, stage: L.stage,
      by: L.by ? idx.crawlers.get(L.by)?.name ?? '' : null, byId: L.by || null,
      spot: spec ? leadSpot(state, idx, L.sceneId, spec) : null,
    } : null,
  };
}

const doneKey = (sceneId, key) => `${sceneId}/${key}`;
/** Has the veteran finished this item (said it, or someone took the lead)? */
export function vetDone(state, sceneId, key) {
  return !!state.veteran?.done?.includes(doneKey(sceneId, key));
}

/** Where a lead happens on the map ({col,row}), or null: its spot, or the NPC it's about. */
export function leadSpot(state, idx, sceneId, lead) {
  if (Array.isArray(lead.spot)) return { col: lead.spot[0], row: lead.spot[1] };
  if (lead.near) {
    const at = state.board?.[boardKey(idx, sceneId)]?.[`n:${lead.near}`];
    const spot = idx.scenes.get(sceneId)?.grid?.npcs?.[lead.near];
    return at || (spot ? { col: spot[0], row: spot[1] } : null);
  }
  return null;
}

/**
 * The veteran's next move before step `i` of the current scene, or null (nothing to do: the
 * step runs). Returns { acts, at, why } like autopilot's moves (`at` in ms, absolute), or
 * { at: null, why, waitingOn } while it waits for a roll.
 *   ctx: { now, t0, onPhone(c), rollRequest(state, idx, cid, spec, promptId, rng), rng }
 */
export function veteranMove(state, idx, i, ctx) {
  const v = state.veteran;
  if (!v || !state.autopilot?.on || state.encounter) return null;
  const vid = v.crawlerId;
  const me = state.crawlers[vid];
  const def = idx.crawlers.get(vid);
  if (!me || !def || me.absent || me.claimedBy) return null;
  const sceneId = state.sceneId;
  const scene = idx.scenes.get(sceneId);
  const { now, t0 = now, onPhone } = ctx;
  const name = def.name;
  const line = (x) => vetLine(x, vid, name);
  const players = Object.entries(state.crawlers).filter(([, c]) => !c.absent && onPhone(c));
  const at = (ms) => t0 + ms;

  for (const item of vetQueue(scene, i)) {
    if (vetDone(state, sceneId, item.key)) continue;
    if (item.kind === 'say') {
      const text = line(item.say);
      return { acts: [{ type: 'vet-say', sceneId, key: item.key, text }], at: at(BRISK), why: `🎓 ${name}: “${text.slice(0, 60)}”` };
    }
    const lead = v.lead?.sceneId === sceneId && v.lead.key === item.key ? v.lead : null;
    if (!lead) {
      // the beckon: it says what caught its eye, then heads over
      const text = line(item.say) || line(item.hint) || `${name} has a hunch about something here.`;
      // the NPC it's about steps onto the map at their spot, if they aren't there yet
      const board0 = state.board?.[boardKey(idx, sceneId)] || {};
      const show = item.near && gridOf(scene) && !board0[`n:${item.near}`] && scene.grid?.npcs?.[item.near] ? [{ type: 'npc-walk', sceneId, npcId: item.near }] : [];
      return { acts: [...show, { type: 'vet-lead', sceneId, key: item.key, text, button: line(item.button) || 'Do it', act: line(item.act) || '', line: line(item.line) || '', title: line(item.title) || '' }], at: at(BRISK), why: `🎓 ${name} spots something` };
    }
    if (lead.by) return settle(state, idx, item, lead, { ...ctx, sceneId, name, line, at });

    // it walks to the spot while it waits (the TV shows it), unless a player got there first
    const g = gridOf(scene);
    const spot = g && leadSpot(state, idx, sceneId, item);
    const board = state.board?.[boardKey(idx, sceneId)] || {};
    // a player who walks over to it takes the lead
    if (spot) {
      const there = players.find(([cid]) => board[crawlerTarget(cid)] && distance(g, board[crawlerTarget(cid)], spot) <= 1);
      if (there) return { acts: [{ type: 'vet-follow', key: item.key, crawlerId: there[0] }], at: at(BRISK), why: `${idx.crawlers.get(there[0])?.name} goes to look` };
    }
    const mine = board[crawlerTarget(vid)];
    if (spot && mine && distance(g, mine, spot) > 1) {
      const taken = new Set(Object.entries(board).filter(([t]) => t !== crawlerTarget(vid)).map(([, c]) => cellKey(c)));
      const step = stepToward(g, mine, [spot], taken);
      if (step) return { acts: [{ type: 'move-token', sceneId, tokenId: crawlerTarget(vid), col: step.col, row: step.row }], at: at(WALK), why: `🎓 ${name} heads over` };
    }
    // nobody at the table to lead: it just does it
    const wait = Number(item.wait) > 0 ? Number(item.wait) : VET_PATIENCE;
    if (!players.length) return { acts: [{ type: 'vet-follow', key: item.key, crawlerId: vid }], at: at(BRISK * 2), why: `🎓 ${name} does it` };
    if (lead.stage === 'open' && item.hint) return { acts: [{ type: 'vet-hint', text: line(item.hint) }], at: lead.at + wait, why: `🎓 Waiting for someone to follow ${name}’s lead (a hint comes next)`, waitingOn: players.map(([cid]) => cid) };
    return { acts: [{ type: 'vet-follow', key: item.key, crawlerId: vid }], at: lead.at + wait, why: `🎓 Waiting for someone to follow ${name}’s lead (then ${name} does it)`, waitingOn: players.map(([cid]) => cid) };
  }
  return null;
}

/** Someone took the lead: roll if it asks for one, then the find (a card for everyone) or, for a
 *  step's lead, straight on to the step. */
function settle(state, idx, item, lead, ctx) {
  const { sceneId, name, line, at, rng } = ctx;
  const by = lead.by;
  const byName = idx.crawlers.get(by)?.name ?? 'Someone';
  let ok = true;
  if (item.roll) {
    const r = state.rolls.find((x) => x.lead === lead.id);
    if (!r) {
      const rq = ctx.rollRequest(state, idx, by, { ...item.roll, label: item.roll.label || line(item.title) || 'Search' }, null, rng);
      if (rq) return { acts: [{ ...rq, lead: lead.id }], at: at(BRISK), why: `${byName} rolls: ${rq.label}` };
    } else {
      if (!r.decided) return { at: null, why: `Waiting on ${byName}’s roll`, waitingOn: [by] };
      ok = isSuccess(r.degree);
    }
  }
  const praise = by !== state.veteran.crawlerId && ok ? line(item.praise) || pick(state, idx) : '';
  const done = { type: 'vet-done', sceneId, key: item.key, say: praise };
  if (!item.secret) return { acts: [done], at: at(BRISK), why: `${byName} took the lead` };
  // what they found: items (qty can be dice: "2d6"), a loot box, a full mana bar (a magic snack)
  const qty = (q) => (typeof q === 'string' ? Math.max(1, rollDice(parseDice(q), ctx.rng || secureRandomInt).total) : q ?? 1);
  const gives = ok ? [
    ...(item.give || []).map((g) => ({ type: 'give-item', crawlerId: by, itemId: g.itemId, qty: qty(g.qty) })),
    ...(item.loot ? [{ type: 'give-loot', crawlerId: by, lootBoxId: item.loot }] : []),
    ...(item.refill === 'mana' ? [{ type: 'mana', crawlerId: by, delta: 999 }] : []),
  ] : [];
  const text = line(ok ? item.find : item.miss);
  const card = text ? [{ type: 'prompt', sceneId, index: `vet:${item.key}`, title: line(item.title) || (ok ? '🔍 Found something' : '🔍 Nothing… this time'), text: `${byName}: ${text}`, tone: 'system' }] : [];
  return { acts: [done, ...gives, ...card], at: at(BRISK), why: `${byName} ${ok ? 'found it' : 'came up empty'}` };
}

/** The next line of praise, taking turns through the list. */
function pick(state, idx) {
  const list = idx.veteran?.praise?.length ? idx.veteran.praise : PRAISE;
  const n = state.veteran?.done?.length || 0;
  return list[n % list.length];
}
