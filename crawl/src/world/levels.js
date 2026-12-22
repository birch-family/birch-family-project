// XP → level for Crawl World. Pure: no DOM, no clock.
// The book has no XP table (its levels come from time played and bosses), so this curve is ours:
// each level costs 100 XP more than the last. Clearing Floor One's rooms once is worth 87 XP and they
// refill every 30 minutes, which works out near the book's "one level per two hours of play".
// A level doesn't make you stronger on the spot: Health is CON × 10 at any level. What it does is bank stat
// points. The books give three a level and don't let them be spent before the Third Floor, when a crawler
// chooses a race and class. The one way round that is an item that grows you as you level (`growth`).

export const POINTS_PER_LEVEL = 3;
/** What a level adds to, for a crawler whose levels go straight into their stats. */
export const GROWTH_STATS = ['str', 'int', 'cha'];
/** Stat points a crawler is holding for the Third Floor. Worked out from their level, so nobody has missed any. */
export const savedPoints = (c) => Math.max(0, (Number(c?.level) || 1) - 1 - (Number(c?.growth?.levels) || 0)) * POINTS_PER_LEVEL;

const STEP = 100;

/** Total XP needed to reach a level: 0, 100, 300, 600, 1000… */
export const xpForLevel = (level) => (STEP / 2) * level * (level - 1);

const cleanXp = (xp) => (Number.isFinite(Number(xp)) ? Math.max(0, Math.floor(Number(xp))) : 0);

export function levelForXp(xp) {
  return Math.floor((1 + Math.sqrt(1 + (8 * cleanXp(xp)) / STEP)) / 2);
}

/** Where a crawler stands: XP into this level, XP this level takes, XP still to go, and percent done. */
export function xpProgress(xp) {
  const total = cleanXp(xp);
  const level = levelForXp(total);
  const into = total - xpForLevel(level);
  const need = xpForLevel(level + 1) - xpForLevel(level);
  return { level, xp: total, into, need, left: need - into, pct: Math.floor((into / need) * 100) };
}
