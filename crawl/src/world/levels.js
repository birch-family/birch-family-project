// XP → level for Crawl World. Pure: no DOM, no clock.
// The book has no XP table (its levels come from time played and bosses), so this curve is ours:
// each level costs 100 XP more than the last. Clearing Floor One's rooms once is worth 87 XP and they
// refill every 30 minutes, which works out near the book's "one level per two hours of play".
// Levels don't change Health or stats here: Health is CON × 10 at any level, and the book doesn't
// let stat points be spent before the Third Floor.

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
