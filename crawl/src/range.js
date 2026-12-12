// Distances in a fight, by the book's rules (Rules for Survival pp. 18–24, and each attack's entry):
//  - an attack reaches as far as its range: melee 5 ft (the space next to you) unless it says more
//    (a spear's 10 ft reach, a bow's 100 ft, a spell's line of sight);
//  - a Move Action covers your Move plus a 10 ft Step, and every other Action allows a 10 ft Step
//    too (step in, then swing);
//  - you move through allies, never through enemies, and stop in a free space;
//  - a mob gets one Move and one other Action a round (its Move, the Move's Step, and the Step
//    that comes with its attack).
// The map's cells are `g.feet` across (5 ft). Pure, so the reducer, autopilot, companions and the
// phone all measure the same way.

import { distance, neighbors, cellKey } from './board.js';

export const MELEE_FT = 5;
export const STEP_FT = 10;
export const MOVE_FT = 20;

/** How far an attack reaches, in feet: its `range` (a number, or "sight"), else melee. */
export function attackRange(atk) {
  const r = atk?.range;
  if (r === 'sight') return Infinity;
  const n = Number(r);
  return Number.isFinite(n) && n > 0 ? n : MELEE_FT;
}
export const rangeText = (ft) => (ft === Infinity ? 'line of sight' : `${ft} ft`);

/** Feet between two cells. */
export const feetBetween = (g, a, b) => distance(g, a, b) * g.feet;
export const inRange = (g, a, b, ft) => feetBetween(g, a, b) <= ft;

/** A crawler's Move Action: Move + Step. */
export const moveActionFt = (def) => (Number(def?.move) || MOVE_FT) + stepFt(def);
export const stepFt = (def) => (def?.step === 0 ? 0 : Number(def?.step) || STEP_FT);
/** How far a mob can get before it swings: its Move, the Move's Step and its attack's Step. */
export const mobReachFt = (def) => (Number(def?.move) || MOVE_FT) + 2 * stepFt(def);

/**
 * Who's in whose way on a board, for the token `tokenId`: `blocked` are enemies (can't pass),
 * `occupied` is everyone else standing somewhere (can pass an ally, can't stop on them).
 * `gone` are tokens that don't count (a downed mob's body).
 */
export function sidesFor(board, tokenId, gone = new Set()) {
  const mob = !tokenId.startsWith('c:');
  const blocked = new Set();
  const occupied = new Set();
  for (const [t, c] of Object.entries(board || {})) {
    if (t === tokenId || gone.has(t) || !c) continue;
    const k = cellKey(c);
    occupied.add(k);
    const crawler = t.startsWith('c:');
    const npc = t.startsWith('n:');
    if (mob ? crawler : !crawler && !npc) blocked.add(k);
  }
  return { blocked, occupied };
}

/**
 * Every cell a token at `from` can reach with `budgetFt` of movement: Map cellKey → { cell, ft }.
 * Through allies, never through enemies; never ending on someone else's space.
 */
export function reachable(g, from, budgetFt, { blocked = new Set(), occupied = new Set() } = {}) {
  const max = Math.floor(budgetFt / g.feet);
  const start = cellKey(from);
  const out = new Map([[start, { cell: from, ft: 0 }]]);
  let frontier = [from];
  for (let n = 1; n <= max && frontier.length; n += 1) {
    const next = [];
    for (const c of frontier) {
      for (const nb of neighbors(g, c)) {
        const k = cellKey(nb);
        if (out.has(k) || blocked.has(k)) continue;
        out.set(k, { cell: nb, ft: n * g.feet });
        next.push(nb);
      }
    }
    frontier = next;
  }
  for (const k of out.keys()) if (k !== start && occupied.has(k)) out.delete(k);
  return out;
}

/**
 * Where to go to hit `target` from `reachFt` away, moving at most `budgetFt`: the spot that needs
 * the least movement (then the one nearest the target). If nothing in range can be reached, the
 * reachable spot nearest the target (closing in). Returns { cell, ft, inRange }.
 */
export function approach(g, from, target, reachFt, budgetFt, sides) {
  if (inRange(g, from, target, reachFt)) return { cell: from, ft: 0, inRange: true };
  const spots = [...reachable(g, from, budgetFt, sides).values()];
  const ok = spots.filter((x) => inRange(g, x.cell, target, reachFt));
  if (ok.length) {
    ok.sort((a, b) => a.ft - b.ft || distance(g, a.cell, target) - distance(g, b.cell, target));
    return { ...ok[0], inRange: true };
  }
  spots.sort((a, b) => distance(g, a.cell, target) - distance(g, b.cell, target) || a.ft - b.ft);
  return { ...spots[0], inRange: false };
}

/**
 * What it takes for `tokenId` to hit `targetId` on a board ({ tokenId: cell }), for the phone's
 * target list and for autopilot:
 *   { how: 'reach', ft }                       in range now
 *   { how: 'step', ft }                        the Step that comes with the attack gets there
 *   { how: 'move', ft, moveTo, then }          a Move Action first (to `moveTo`); `then`: in range after it
 *   null                                       one of them isn't on the board
 * reachFt: the attack's reach; stepFeet / moveFeet: the crawler's Step and Move Action.
 */
export function howToReach(g, board, tokenId, targetId, { reachFt = MELEE_FT, stepFeet = STEP_FT, moveFeet = MOVE_FT + STEP_FT, gone } = {}) {
  const me = board?.[tokenId];
  const them = board?.[targetId];
  if (!g || !me || !them) return null;
  const ft = feetBetween(g, me, them);
  if (ft <= reachFt) return { how: 'reach', ft };
  const sides = sidesFor(board, tokenId, gone);
  if (approach(g, me, them, reachFt, stepFeet, sides).inRange) return { how: 'step', ft };
  const go = approach(g, me, them, reachFt, moveFeet, sides);
  // after the Move, the attack's own Step may still close the last bit
  const after = go.inRange || approach(g, go.cell, them, reachFt, stepFeet, sidesFor({ ...board, [tokenId]: go.cell }, tokenId, gone)).inRange;
  return { how: 'move', ft, moveTo: go.cell, then: after };
}
