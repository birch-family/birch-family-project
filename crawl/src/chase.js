// A chase on the map: the route a scene's chase runs (`grid.chase`), leg by leg, and where every
// runner stands after each leg's rolls. Pure: autopilot asks it what to move next, the reducer
// moves the tokens (`chase-move`), the TV slides them and plays the leg's hazard.
//
// "chase": {
//   "route": [[1, 15], [25, 15], [26, 3], [2, 2]],   // waypoints, start → finish; the run keeps to the floor between them
//   "spacing": 2,                                      // cells between runners per point of Ground (default 2)
//   "legs": [{ "step": 2, "to": [25, 16],              // the leg's card (a step index) and where the quarry finishes it
//              "hazard": { "fx": "junk|blast|fire|torch|dust", "cells": [[9, 15]], "at": "start|run", "on": "major|fail" } }],
//   "quarry": [{ "from": 0, "npc": "npc-id" }, { "from": 3, "monster": "monster-id" }],   // who's being chased, from which step
//   "pursuers": { "from": 3, "monster": "monster-id", "count": 3 },                     // optional: something chasing the party
//   "until": 10                                        // the step where the chase is over (default: the step after the last leg)
// }
//
// Ground (the book's chase score) sets the gap: a runner stands (4 − Ground) × spacing cells behind
// the quarry, beside it at 4. A quarry NPC that's replaced (they drop what everyone is after, and something else runs off with it) keeps running,
// just behind the new one. A Critical Fail leaves a runner where they are: out of the chase.

import { pathBetween, nearestFree, cellKey, distance, isOpen, inBounds } from './board.js';
import { boardKey } from './state.js';

const GROUND = { crit: 2, amazing: 2, success: 1, near: 0, fail: -1, major: -2 };
const FX = new Set(['junk', 'blast', 'fire', 'torch', 'dust']);
const HOP = 3; // cells a runner covers per move, so the TV shows them running the route, round its corners

/**
 * A chase's Ground from the cards of its legs (score: { ground: [beat indexes] }): per crawler a
 * running total, +2 / +1 / 0 / −1 / −2 by degree; reaching 4 catches the quarry (it stays 4+);
 * a Critical Fail is out of the chase. A leg with roles (auto.stations) adds its `adjust` to everyone
 * who ran it. { by: { crawlerId: n }, out: [ids], best }
 */
export function scoreOf(state, sceneId, score) {
  const by = {};
  const out = new Set();
  const caught = new Set();
  for (const index of score?.ground || []) {
    const card = cardOf(state, sceneId, index);
    for (const r of card?.results || []) {
      if (!r.crawlerId || out.has(r.crawlerId)) continue;
      if (r.degree === 'fumble') { out.add(r.crawlerId); continue; }
      // a leg with roles (roam.js stations): how the roles went moves everyone's Ground too
      by[r.crawlerId] = (by[r.crawlerId] || 0) + (GROUND[r.degree] ?? 0) + (Number(card.adjust) || 0);
      if (by[r.crawlerId] >= 4) caught.add(r.crawlerId);
    }
  }
  for (const cid of caught) by[cid] = Math.max(4, by[cid]);
  for (const cid of out) delete by[cid];
  const vals = Object.values(by);
  return { by, out: [...out], best: vals.length ? Math.max(...vals) : -Infinity };
}

function cardOf(state, sceneId, index) {
  const p = state.prompt;
  return p && p.sceneId === sceneId && p.index === index ? p : (state.cards || []).find((c) => c.sceneId === sceneId && c.index === index);
}

const pt = (p) => (Array.isArray(p) && p.length === 2 ? { col: p[0], row: p[1] } : null);

/** A scene's chase with its route worked out cell by cell over the floor, or null. */
export function chaseOf(scene, g) {
  const c = scene?.grid?.chase;
  if (!c || !g) return null;
  const way = (c.route || []).map(pt).filter((p) => p && isOpen(g, p));
  if (way.length < 2) return null;
  const path = [way[0]];
  for (let i = 1; i < way.length; i += 1) path.push(...pathBetween(g, way[i - 1], way[i]).slice(1));
  const indexOf = (cell) => nearestIndex(g, path, cell);
  const legs = (c.legs || []).filter((l) => Number.isInteger(l?.step)).map((l) => ({
    step: l.step,
    end: pt(l.to) ? indexOf(pt(l.to)) : path.length - 1,
    hazard: l.hazard && FX.has(l.hazard.fx) ? { fx: l.hazard.fx, cells: (l.hazard.cells || []).map(pt).filter(Boolean), at: l.hazard.at === 'start' ? 'start' : 'run', on: l.hazard.on || null } : null,
  })).sort((a, b) => a.step - b.step);
  if (!legs.length) return null;
  const quarry = (c.quarry || []).filter((q) => Number.isInteger(q?.from) && (q.npc || q.monster)).sort((a, b) => a.from - b.from);
  const pursuers = c.pursuers?.monster ? { from: Number(c.pursuers.from) || 0, monster: c.pursuers.monster, count: Math.max(1, Math.min(6, Number(c.pursuers.count) || 1)) } : null;
  const start = Math.min(legs[0].step, ...quarry.map((q) => q.from), ...(pursuers ? [pursuers.from] : []));
  return { path, legs, quarry, pursuers, start, until: Number.isInteger(c.until) ? c.until : legs[legs.length - 1].step + 1, spacing: Math.max(1, Number(c.spacing) || 2) };
}

/** The route cell nearest a board cell (the furthest along on a tie). */
export function nearestIndex(g, path, cell) {
  let best = 0;
  let bestD = Infinity;
  path.forEach((p, i) => {
    const d = distance(g, p, cell);
    if (d <= bestD) { best = i; bestD = d; }
  });
  return best;
}

/** Where a step stands: 'done' (ticked), 'after' (its rolls are in), 'up' (on the card), or 'not yet'. */
function stepIs(state, sceneId, step) {
  if (state.beats?.[sceneId]?.includes?.(step)) return 'done';
  const p = state.prompt;
  if (p && p.sceneId === sceneId && p.index === step) return p.after ? 'after' : 'up';
  return 'not yet';
}

/**
 * Where everyone should be on the route now: { on, step, legsRun, targets: { tokenId: index },
 * remove: [tokenId], appear: { tokenId: index } } — or null when the scene has no chase.
 * `on` is false before it starts and once it's over (then `remove` is every chase-only token).
 */
export function chasePlan(state, idx, sceneId, g) {
  const scene = idx.scenes.get(sceneId);
  const ch = chaseOf(scene, g);
  if (!ch) return null;
  const seen = (step) => stepIs(state, sceneId, step) !== 'not yet';
  let step = -1;
  for (let i = 0; i < (scene.beats || []).length; i += 1) if (seen(i)) step = i;
  const board = state.board?.[boardKey(idx, sceneId)] || {};
  const chaseOnly = Object.keys(board).filter((t) => t.startsWith('q:'));
  if (state.encounter || step < ch.start) return { ch, on: false, step, legsRun: 0, targets: {}, remove: [], appear: {} };
  if (seen(ch.until)) return { ch, on: false, step, legsRun: ch.legs.length, targets: {}, remove: chaseOnly, appear: {} };

  const legsRun = ch.legs.filter((l) => ['after', 'done'].includes(stepIs(state, sceneId, l.step))).length;
  const last = ch.path.length - 1;
  const clampI = (i) => Math.max(0, Math.min(last, Math.round(i)));
  const Q = legsRun ? ch.legs[legsRun - 1].end : Math.min(4 * ch.spacing, ch.legs[0].end);
  const targets = {};
  const appear = {};
  const remove = [];

  // the quarry (the latest one by this step), and any quarry NPC it replaced running just behind
  const now = ch.quarry.filter((q) => q.from <= step);
  now.forEach((q, i) => {
    const id = q.npc ? `n:${q.npc}` : `q:${q.monster}`;
    const current = i === now.length - 1;
    if (!current && !q.npc) { if (board[id]) remove.push(id); return; }
    targets[id] = clampI(current ? Q : Q - 2);
    if (!board[id]) appear[id] = current && i === 0 ? Math.min(2, targets[id]) : targets[id];
  });

  // the runners: behind the quarry by their Ground; without a roll (a companion, when the players
  // roll), with the party's average Ground
  const score = scoreOf(state, sceneId, { ground: ch.legs.slice(0, legsRun).map((l) => l.step) });
  const vals = Object.values(score.by);
  const avg = vals.length ? Math.floor(vals.reduce((a, b) => a + b, 0) / vals.length) : 0;
  const runners = Object.entries(state.crawlers).filter(([, c]) => !c.absent).map(([cid]) => cid);
  let rear = Infinity;
  for (const cid of runners) {
    const id = `c:${cid}`;
    if (score.out.includes(cid)) continue; // out of the chase: stays where they fell
    if (!legsRun) { if (!board[id]) appear[id] = 0; rear = Math.min(rear, board[id] ? nearestIndex(g, ch.path, board[id]) : 0); continue; }
    const ground = score.by[cid] ?? avg;
    targets[id] = clampI(Q - Math.max(1, (4 - ground) * ch.spacing));
    if (!board[id]) appear[id] = targets[id];
    rear = Math.min(rear, targets[id]);
  }

  // whatever's chasing the party stays a little behind the last runner
  const pu = ch.pursuers;
  if (pu && step >= pu.from) {
    for (let n = 0; n < pu.count; n += 1) {
      const id = `q:${pu.monster}:${n + 1}`;
      targets[id] = clampI((Number.isFinite(rear) ? rear : 0) - 2 * ch.spacing - n);
      if (!board[id]) appear[id] = 0;
    }
  }
  return { ch, on: true, step, legsRun, targets, remove, appear };
}

/**
 * The next move of the chase: a `chase-move` action bringing every token up to HOP cells nearer
 * its place on the route (cells spread so nobody shares one), with a leg's hazard and Ground
 * call-outs the first time they're due; or null when everyone's where they should be.
 */
export function chaseMove(state, idx, g, { fightNext = false } = {}) {
  const sceneId = state.sceneId;
  const plan = chasePlan(state, idx, sceneId, g);
  if (!plan) return null;
  const { ch } = plan;
  const board = state.board?.[boardKey(idx, sceneId)] || {};
  const run = state.chase?.sceneId === sceneId ? state.chase : null;
  if (!plan.on) {
    if (!plan.remove.length && !run) return null;
    // whoever dropped out of the race catches up with the party now it's over
    return { action: { type: 'chase-move', sceneId, moves: catchUp(), remove: plan.remove, end: true }, why: 'The chase is over' };
  }
  const at = (id) => run?.at?.[id] ?? (board[id] ? nearestIndex(g, ch.path, board[id]) : null);
  /** Crawlers far behind the front runner (out of the race), moved up just behind it. */
  function catchUp() {
    const moves = [];
    const runners = Object.keys(board).filter((id) => id.startsWith('c:'));
    const where = Object.fromEntries(runners.map((id) => [id, run?.at?.[id] ?? nearestIndex(g, ch.path, board[id])]));
    const front = Math.max(0, ...Object.values(where));
    const taken = new Set(Object.values(board).map(cellKey));
    for (const id of runners) {
      if (where[id] >= front - 6 * ch.spacing) continue;
      const i = Math.max(0, front - 2 * ch.spacing);
      const cell = nearestFree(g, ch.path[i], taken);
      if (!cell) continue;
      taken.add(cellKey(cell));
      moves.push({ tokenId: id, col: cell.col, row: cell.row, at: i });
    }
    return moves;
  }
  // a fight is about to start: before it does, the stragglers catch up (the run's done its legs)
  const beforeFight = () => {
    const moves = fightNext ? catchUp() : [];
    return moves.length ? { action: { type: 'chase-move', sceneId, moves, remove: [] }, why: 'The chase: everyone catches up before the fight' } : null;
  };

  // a leg's hazard and how each runner did: once each, with the first move after it's due
  const played = new Set(run?.played || []);
  let hazard = null;
  let marks = [];
  let key = null;
  for (const [i, leg] of ch.legs.entries()) {
    const st = stepIs(state, sceneId, leg.step);
    if (leg.hazard?.at === 'start' && st !== 'not yet' && !played.has(`${leg.step}:start`)) { hazard = hazardOf(leg, state, sceneId, board, g); key = `${leg.step}:start`; break; }
    if (i < plan.legsRun && !played.has(`${leg.step}:run`)) {
      key = `${leg.step}:run`;
      if (leg.hazard?.at === 'run') hazard = hazardOf(leg, state, sceneId, board, g);
      marks = groundMarks(state, idx, sceneId, leg.step);
      break;
    }
  }

  const ids = Object.keys(plan.targets).sort((a, b) => plan.targets[b] - plan.targets[a]);
  const moving = ids.filter((id) => at(id) === null ? true : at(id) !== plan.targets[id]);
  if (!moving.length && !key && !plan.remove.length && run) return beforeFight();
  // spread out: the leaders take the cells first, nobody shares one, and nobody stands on a token
  // that isn't part of the chase
  const taken = new Set(Object.entries(board).filter(([t]) => !(t in plan.targets) && !plan.remove.includes(t)).map(([, c]) => cellKey(c)));
  const moves = [];
  for (const id of ids) {
    const from = at(id) ?? plan.appear[id] ?? plan.targets[id];
    const to = plan.targets[id];
    const i = at(id) === null ? from : from + Math.sign(to - from) * Math.min(HOP, Math.abs(to - from));
    const keep = at(id) === i && board[id] && !taken.has(cellKey(board[id]));
    const cell = keep ? board[id] : nearestFree(g, ch.path[i], taken);
    if (!cell) continue;
    taken.add(cellKey(cell));
    if (!keep || at(id) === null || run?.at?.[id] !== i) moves.push({ tokenId: id, col: cell.col, row: cell.row, at: i });
  }
  if (!moves.length && !key && !plan.remove.length && run) return beforeFight();
  const leg = ch.legs[Math.max(0, plan.legsRun - 1)];
  return {
    action: { type: 'chase-move', sceneId, moves, remove: plan.remove, ...(key ? { played: key } : {}), ...(hazard ? { hazard } : {}), ...(marks.length ? { marks } : {}) },
    why: hazard ? `The chase: ${hazard.fx}` : plan.legsRun ? `The chase: running leg ${plan.legsRun} (to step ${leg.step + 1})` : 'The chase is on',
  };
}

function hazardOf(leg, state, sceneId, board, g) {
  const cells = [...leg.hazard.cells];
  if (leg.hazard.on) {
    const card = cardOf(state, sceneId, leg.step);
    const bad = leg.hazard.on === 'fail' ? (r) => !['crit', 'amazing', 'success'].includes(r.degree) : (r) => r.degree === 'major' || r.degree === 'fumble';
    for (const r of card?.results || []) if (r.crawlerId && bad(r) && board[`c:${r.crawlerId}`]) cells.push(board[`c:${r.crawlerId}`]);
  }
  return { fx: leg.hazard.fx, cells: cells.filter((c) => inBounds(g, c)).map((c) => ({ col: c.col, row: c.row })) };
}

/** "+2", "−1", "OUT" over each runner who rolled for a leg. */
function groundMarks(state, idx, sceneId, step) {
  const card = cardOf(state, sceneId, step);
  return (card?.results || []).filter((r) => r.crawlerId).map((r) => {
    const n = GROUND[r.degree] ?? 0;
    return { tokenId: `c:${r.crawlerId}`, text: r.degree === 'fumble' ? 'OUT' : n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0', tone: r.degree === 'fumble' || n < 0 ? 'bad' : n > 0 ? 'good' : 'even' };
  });
}

// ------------------------------------------------------------------ stage directions
// A step's (or a fight moment's) `walk`: tokens go where the story puts them.
//   "walk": [{ "who": "answer" | "others" | "party" | "npc:<id>" | "c:<crawlerId>",
//              "to": [[col, row], …],                       // the cells they head for, shared out
//              "fx": { "fx": "blast|junk|fire|torch|dust", "cells": [[col, row]] } }]   // optional
// "answer" is whoever the step's question picked, "others" everyone else in the party.

/** Does this walk need the card's answer first? */
export const walkNeedsAnswer = (walk) => (walk || []).some((w) => w.who === 'answer' || w.who === 'others');

/**
 * The moves (and any effect) that put everyone where `walk` says: { moves: [{ tokenId, col, row }],
 * fx } — moves only for tokens not there yet. `answer`: the crawler ids a question picked.
 */
export function walkMoves(state, idx, sceneId, g, walk, answer = null) {
  const board = state.board?.[boardKey(idx, sceneId)] || {};
  const party = Object.entries(state.crawlers).filter(([cid, c]) => !c.absent && board[`c:${cid}`]).map(([cid]) => cid);
  const picked = new Set(answer || []);
  const whoOf = (who) => {
    if (who === 'party') return party.map((cid) => `c:${cid}`);
    if (who === 'answer') return party.filter((cid) => picked.has(cid)).map((cid) => `c:${cid}`);
    if (who === 'others') return party.filter((cid) => !picked.has(cid)).map((cid) => `c:${cid}`);
    if (typeof who === 'string' && who.startsWith('npc:')) return idx.npcs.has(who.slice(4)) ? [`n:${who.slice(4)}`] : [];
    if (typeof who === 'string' && who.startsWith('c:')) return board[who] ? [who] : [];
    return [];
  };
  const groups = (walk || []).map((w) => ({ ids: whoOf(w.who), to: (w.to || []).map(pt).filter((c) => c && isOpen(g, c)) })).filter((w) => w.ids.length && w.to.length);
  const walking = new Set(groups.flatMap((w) => w.ids));
  const taken = new Set(Object.entries(board).filter(([t]) => !walking.has(t)).map(([, c]) => cellKey(c)));
  const moves = [];
  for (const w of groups) {
    const near = (a) => w.to.some((c) => distance(g, a, c) <= 1);
    w.ids.forEach((id, k) => {
      // already standing at (or right beside) the spot: no need to shuffle
      if (board[id] && near(board[id]) && !taken.has(cellKey(board[id]))) { taken.add(cellKey(board[id])); return; }
      const cell = nearestFree(g, w.to[k % w.to.length], taken);
      if (!cell) return;
      taken.add(cellKey(cell));
      moves.push({ tokenId: id, col: cell.col, row: cell.row });
    });
  }
  const f = (walk || []).find((w) => w.fx?.fx)?.fx;
  const fx = f ? { fx: f.fx, cells: (f.cells || []).map(pt).filter((c) => c && inBounds(g, c)) } : null;
  return { moves, fx };
}
