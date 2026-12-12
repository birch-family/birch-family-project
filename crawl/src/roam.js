// Your own spot on the map. Three things that let the party split up and each player matter:
//
//   Points of interest (scene.pois): spots on the map worth a look. Walk your token next to one
//   and search it from your phone. What you find (a clue, an item) shows on your phone only, with
//   a button to tell the party; everyone else just sees that you searched it.
//   Free roam (a step's do.roam): the story stops waiting for everyone's Ready. Players move on
//   their own, no GM approval, until a gate: everyone reaches the gate's spot, a player taps
//   "Let's move on" (the others get ROAM_LEAVE_MS to finish up), or the time runs out.
//   Chase stations (a chase step's auto.stations): instead of everyone rolling the same check,
//   each player picks a job on the leg (drive, clear the path, watch the rear) and rolls its
//   check. Every station's result counts for the whole party, and a station nobody took costs.
//
// Pure: no DOM, no network. state.js (the rules), autopilot.js and view.js use it.

import { distance } from './board.js';
import { isSuccess } from './rules.js';

/** How long the others get after a player taps "Let's move on" in free roam. */
export const ROAM_LEAVE_MS = 30000;
/** How close (in cells) a player's token must be to see a hidden point of interest on their phone. */
export const POI_SIGHT = 3;

const pt = (p) => (Array.isArray(p) && p.length === 2 && p.every(Number.isInteger) ? { col: p[0], row: p[1] } : null);

/**
 * A scene's points of interest, tidied up. Pack format, per point:
 *   { id, spot: [col, row], label: "Wrecked cart", icon?: "🔍", button?: "🔍 Search the cart",
 *     act?: "rummages through the cart" (what the others read in chat),
 *     roll?: { skill, stat, difficulty, untrained } (as a card's roll), find: "…", miss?: "…",
 *     give?: [{ itemId, qty }], loot?: lootBoxId, refill?: "mana",
 *     hidden?: true (on a phone only within POI_SIGHT cells of its token; the TV shows it once searched),
 *     once?: false (everyone may search it once; the default: the first search takes it),
 *     from?: step, until?: step (when it's there: from that step coming up, until that step is done) }
 */
export function poisOf(scene) {
  const out = [];
  for (const p of scene?.pois || []) {
    const at = pt(p?.spot);
    if (!p?.id || !at) continue;
    const label = String(p.label || 'Something').slice(0, 60);
    out.push({
      id: String(p.id), ...at, label, icon: p.icon ? String(p.icon).slice(0, 4) : '🔍',
      button: String(p.button || `🔍 Search the ${label.toLowerCase()}`).slice(0, 60),
      act: String(p.act || `searches the ${label.toLowerCase()}`).slice(0, 120),
      hidden: p.hidden === true, once: p.once !== false,
      from: Number.isInteger(p.from) ? p.from : undefined, until: Number.isInteger(p.until) ? p.until : undefined,
      roll: p.roll && typeof p.roll === 'object' ? p.roll : null,
      find: String(p.find || ''), miss: String(p.miss || ''), title: String(p.title || label),
      give: Array.isArray(p.give) ? p.give.filter((g) => g?.itemId).map((g) => ({ itemId: g.itemId, qty: Math.max(1, Math.round(Number(g.qty) || 1)) })) : [],
      loot: p.loot || null, refill: p.refill === 'mana' ? 'mana' : null,
    });
  }
  return out;
}

/** Has step `i` of a scene come up: ticked off, on a card, or its free roam open? */
export function stepStarted(state, sceneId, i) {
  if ((state.beats?.[sceneId] || []).includes(i)) return true;
  if (state.prompt?.sceneId === sceneId && state.prompt.index === i) return true;
  return state.roam?.sceneId === sceneId && state.roam.index === i;
}

/** Is a point of interest there to search now (for anyone)? Not in a fight, a chase or a rest. */
export function poiOpen(state, sceneId, poi) {
  if (state.sceneId !== sceneId || state.encounter || state.resting) return false;
  if (state.chase && state.chase.sceneId === sceneId) return false;
  if (poi.from !== undefined && !stepStarted(state, sceneId, poi.from)) return false;
  if (poi.until !== undefined && (state.beats?.[sceneId] || []).includes(poi.until)) return false;
  return true;
}

/** The searches made of one point of interest. */
export const searchesOf = (state, sceneId, poiId) => (state.searches || []).filter((x) => x.sceneId === sceneId && x.poiId === poiId);

/** Is it used up (searched by someone, for a one-search point)? */
export const poiTaken = (state, sceneId, poi) => poi.once && searchesOf(state, sceneId, poi.id).length > 0;

/**
 * Why this crawler can't search it right now, or '' when they can. `cell` is where their token
 * stands (null when it isn't on the map); `g` the scene's grid.
 */
export function cantSearch(state, sceneId, poi, cid, g, cell) {
  if (!poiOpen(state, sceneId, poi)) return 'Not now';
  const done = searchesOf(state, sceneId, poi.id);
  if (poi.once && done.length) return 'Someone already searched it';
  if (done.some((x) => x.crawlerId === cid)) return 'You already searched it';
  if (!g || !cell) return 'Walk over to it first';
  if (distance(g, cell, poi) > 1) return 'Walk over to it first';
  return '';
}

/**
 * Is free roam over? `players`: the crawlers on phones who are up. Returns { end, at }:
 * end 'gate' (everyone made it to the gate: now), else the time it ends at ('leave': someone
 * wants to move on; 'time': the window's limit), or { end: null, at: null } (keep roaming).
 * Nobody on a phone: it's over at once (there's nobody to roam).
 */
export function roamDue(state, g, board, players, now) {
  const r = state.roam;
  if (!r) return { end: null, at: null };
  if (!players.length) return { end: 'nobody', at: now };
  const gate = (r.gate || []);
  if (gate.length && g && players.every((cid) => { const c = board[`c:${cid}`]; return c && gate.some((x) => distance(g, c, x) <= 1); })) return { end: 'gate', at: now };
  const times = [r.leaveAt ? ['leave', r.leaveAt] : null, r.until ? ['time', r.until] : null].filter(Boolean).sort((a, b) => a[1] - b[1]);
  return times.length ? { end: times[0][0], at: times[0][1] } : { end: null, at: null };
}

/**
 * A chase step's stations, tidied up, or null. Pack format (auto.stations), per station:
 *   { id, label: "🚗 Drive the cart", text?: "Keep it on the path", skill?, stat?, difficulty?,
 *     untrained?, bonus?, (as a card's roll; difficulty defaults to the step's auto.roll)
 *     success?: { ground?, text? }, fail?: { ground?, text?, damage? }, empty?: { ground?, text?, damage? } }
 *   damage: { expr, type?, label?, to?: "crew"|"all" } (fail: the crew by default; empty: everyone)
 */
export function stationsOf(auto) {
  const list = Array.isArray(auto?.stations) ? auto.stations.filter((x) => x?.id && (x.skill || x.stat || x.expr)) : [];
  if (list.length < 2) return null;
  const base = auto.roll || {};
  return list.map((x) => ({
    id: String(x.id), label: String(x.label || x.id).slice(0, 60), text: String(x.text || '').slice(0, 160),
    roll: { skill: x.skill, stat: x.stat, expr: x.expr, difficulty: x.difficulty ?? base.difficulty, untrained: x.untrained ?? base.untrained, bonus: x.bonus ?? base.bonus, adv: x.adv, label: x.label || x.id },
    success: x.success || {}, fail: x.fail || {}, empty: x.empty || {},
  }));
}

/** What the phones and TV see of the stations: who's on each, and how each went once it's in. */
export function publicStations(stations, picks = {}, outcome = null, nameOf = (x) => x) {
  return stations.map((s) => ({
    id: s.id, label: s.label, text: s.text, check: s.roll.skill || s.roll.stat || '',
    crew: Object.entries(picks).filter(([, id]) => id === s.id).map(([cid]) => ({ id: cid, name: nameOf(cid) })),
    result: outcome?.[s.id]?.result || null,
  }));
}

/** How good a crawler is at a station's check: skill rank + its stat's modifier, or the stat alone. */
export function stationMod(def, roll) {
  const mod = (k) => def?.stats?.[k]?.mod ?? 0;
  const skill = roll.skill ? (def?.skills || []).find((k) => k.name.toLowerCase() === String(roll.skill).toLowerCase()) : null;
  if (skill?.stat) return (skill.rank || 0) + mod(skill.stat);
  // untrained: the stat at Disadvantage, worth about −5
  return mod(roll.stat) - (roll.skill && roll.untrained !== 'ok' ? 5 : 0);
}

/**
 * Stations for the crawlers the players didn't place: the players pick first, then the companions
 * take the rest, so every crawler in the chase has a job, as in the book (one steers,
 * the others keep the road clear). `must`: players who never picked before the time ran out (their
 * best fit, an empty station first). `fill`: the companions: each station still empty gets the
 * companion best at it, then any companion left over joins the station it's best at.
 * Returns { crawlerId: stationId } for the new picks only.
 */
export function placeOnStations(stations, picks, defs, { fill = [], must = [] } = {}) {
  const taken = { ...picks };
  const out = {};
  const empty = () => stations.filter((s) => !Object.values(taken).includes(s.id));
  for (const cid of must) {
    const pool = empty().length ? empty() : stations;
    const best = [...pool].sort((a, b) => stationMod(defs(cid), b.roll) - stationMod(defs(cid), a.roll))[0];
    if (best) { taken[cid] = best.id; out[cid] = best.id; }
  }
  // each empty station gets the free crawler best at it (the station that's hardest to fill first)
  const free = new Set(fill.filter((cid) => !taken[cid]));
  for (const s of empty()) {
    if (!free.size) break;
    const cid = [...free].sort((a, b) => stationMod(defs(b), s.roll) - stationMod(defs(a), s.roll))[0];
    taken[cid] = s.id;
    out[cid] = s.id;
    free.delete(cid);
  }
  for (const cid of free) {
    const best = [...stations].sort((a, b) => stationMod(defs(cid), b.roll) - stationMod(defs(cid), a.roll))[0];
    out[cid] = best.id;
  }
  return out;
}

/**
 * How each station went, from the rolls on the card: its crew's best roll. Returns
 * { outcome: { stationId: { result: 'success'|'fail'|'empty', by: crawlerId|null } }, adjust,
 *   damage: [{ to: [crawlerIds], expr, type, label }], lines: [text] }.
 * `adjust` is the Ground every runner gains or loses from the stations together; `everyone` the
 * crawlers in the chase (who an empty station's damage hits).
 */
export function stationResults(stations, picks, results, everyone, nameOf = (x) => x) {
  const outcome = {};
  const damage = [];
  const lines = [];
  let adjust = 0;
  for (const s of stations) {
    const crew = Object.entries(picks).filter(([, id]) => id === s.id).map(([cid]) => cid);
    const rolls = results.filter((r) => crew.includes(r.crawlerId));
    const best = rolls.sort((a, b) => b.total - a.total)[0] || null;
    const result = !crew.length ? 'empty' : best && isSuccess(best.degree) ? 'success' : 'fail';
    const eff = s[result] || {};
    outcome[s.id] = { result, by: best?.crawlerId ?? null };
    const g = Math.round(Number(eff.ground) || 0);
    adjust += g;
    const who = crew.length ? crew.map(nameOf).join(' & ') : 'Nobody took it';
    const mark = result === 'success' ? '✓' : result === 'fail' ? '✗' : '∅';
    // a role with nothing to say (the leg's own check, say) is just who was on it and how it went
    lines.push(`${mark} ${s.label}: ${who}${eff.text ? `. ${eff.text}` : ''}${g ? ` (${g > 0 ? '+' : '−'}${Math.abs(g)} Ground for everyone)` : ''}`);
    if (eff.damage?.expr) {
      const to = (eff.damage.to || (result === 'empty' ? 'all' : 'crew')) === 'all' ? everyone : crew;
      if (to.length) damage.push({ to, expr: String(eff.damage.expr), type: eff.damage.type || null, label: eff.damage.label || s.label });
    }
  }
  return { outcome, adjust, damage, lines };
}
