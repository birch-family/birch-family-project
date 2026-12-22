// How skills go up in Crawl World. Pure: no DOM, no clock.
//
// Every use of a skill, hit or miss, has a chance to teach a point. Points fill a bar, and a full bar is a
// rank. Early ranks come in an evening; from 5 it takes days; past 10 it is meant to be a career, as it is
// in the books, and the power is meant to match. Fifteen is as high as anyone goes on these floors.

export const RANK_CAP = 15;
export const LEARN_AT = 3; // points in something you've never been taught before it counts as Rank 1

//              to rank: 2  3  4  5   6   7   8   9  10   11   12   13   14   15
const NEED = [LEARN_AT, 4, 6, 9, 14, 25, 34, 45, 58, 75, 150, 220, 320, 460, 650];
const EXTRA_DICE = [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 3, 4, 5, 6, 8, 10];
const EDGE = [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 3, 5, 7, 9, 12, 15];

const clean = (r) => Math.max(0, Math.min(RANK_CAP, Math.floor(Number(r) || 0)));
/** Points it takes to go up from this rank. Infinity at the cap. */
export const pointsNeeded = (rank) => (clean(rank) >= RANK_CAP ? Infinity : NEED[clean(rank)]);
/** Percent chance that one use teaches a point. */
export const learnChance = (rank) => (clean(rank) >= RANK_CAP ? 0 : clean(rank) >= 10 ? 12 : clean(rank) >= 5 ? 35 : 60);
/** About how many uses it takes to go up from this rank. */
export const usesNeeded = (rank) => Math.round(pointsNeeded(rank) / (learnChance(rank) / 100));

/** Extra damage dice an attack rolls at this rank: one at 5, three at 10, then more at every rank to ten at 15. */
export const extraDice = (rank) => EXTRA_DICE[clean(rank)];
/** What a rank is worth on a check: the rank itself, and more from the upgrades. */
export const skillBonus = (rank) => (Number(rank) || 0) + EDGE[clean(rank)];
/** "1d8+2" with two extra dice is "3d8+2". */
export const boostDice = (expr, extra) => (extra > 0 ? String(expr).replace(/^(\s*)(\d*)d(\d+)/i, (_, s, n, d) => `${s}${(Number(n) || 1) + extra}d${d}`) : expr);

/**
 * One use of a skill. `die` is a d100. A natural 20 always teaches something.
 * @returns {{ rank: number, pts: number, gained: boolean, up: boolean }}
 */
export function useOnce({ rank = 0, pts = 0 }, { die, crit = false }) {
  const r = clean(rank); const have = Math.max(0, Math.floor(Number(pts) || 0));
  if (r >= RANK_CAP) return { rank: r, pts: 0, gained: false, up: false };
  if (!crit && !(die <= learnChance(r))) return { rank: r, pts: have, gained: false, up: false };
  if (have + 1 < pointsNeeded(r)) return { rank: r, pts: have + 1, gained: true, up: false };
  return { rank: r + 1, pts: 0, gained: true, up: true };
}

/** The bar under a skill: how full, how far, and what's coming. */
export function rankProgress({ rank = 0, pts = 0 }) {
  const r = clean(rank);
  if (r >= RANK_CAP) return { rank: r, pts: 0, need: 0, pct: 100, text: 'As high as it goes on this floor' };
  const need = pointsNeeded(r); const have = Math.min(need - 1, Math.max(0, Math.floor(Number(pts) || 0)));
  return { rank: r, pts: have, need, pct: Math.floor((have / need) * 100), text: `${have} / ${need} to Rank ${r + 1}` };
}

/** What the next upgrade brings, for the skill's notes. */
export function nextUpgrade(rank, attack) {
  const r = clean(rank); const at = r < 5 ? 5 : r < 10 ? 10 : r < RANK_CAP ? r + 1 : null;
  if (!at) return '';
  const d = extraDice(at); const e = skillBonus(at) - at;
  return attack ? `Rank ${at}: +${d} damage ${d === 1 ? 'die' : 'dice'}` : `Rank ${at}: +${e} on every roll`;
}

/** The skill a kind of weapon trains, for someone who has never been taught one that covers it. */
const TRAINS = {
  Dagger: ['knife'], Longsword: ['sword', 'greatsword', 'machete'], Axe: ['axe', 'greataxe'], Club: ['hammer', 'maul', 'bat', 'club', 'pipe', 'golfclub', 'pan', 'handle', 'lantern'], Polearm: ['spear', 'staff', 'javelin'],
  Magic: ['wand'], Firearms: ['handgun', 'rifle', 'shotgun'], Bow: ['crossbow', 'handcrossbow', 'bow', 'slingshot'], Throwing: ['shuriken'], Whip: ['whip'], Unarmed: ['knuckles', 'gloves'], 'Power Tools': ['chainsaw'], 'Shield Bash': ['shield'],
};
export const skillForBase = (base) => Object.keys(TRAINS).find((k) => TRAINS[k].includes(base)) || 'Improvised Weapons';
