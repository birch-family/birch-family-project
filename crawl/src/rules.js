// Game rules as plain functions: degrees of success, difficulties, the health bar's slot
// arithmetic, advantage. Numbers come from the pack's "rules" (merged over DEFAULT_RULES in
// pack.js), so a pack can patch the rules without code changes. Pure: no DOM.

/** Degree keys, best to worst. */
export const DEGREES = ['crit', 'amazing', 'success', 'near', 'fail', 'major', 'fumble'];

export const DEFAULT_DEGREE_NAMES = {
  crit: 'Critical Success',
  amazing: 'Amazing Success',
  success: 'Success',
  near: 'Near Miss',
  fail: 'Fail',
  major: 'Major Fail',
  fumble: 'Critical Fail',
};

/** Round steps in order. A fight that starts with the crawlers ambushing begins with 'surprise'. */
export const PHASES = ['declare', 'react', 'resolve', 'act', 'cleanup'];
export const DEFAULT_PHASE_NAMES = {
  surprise: 'Surprise!',
  declare: 'Mobs declare',
  react: 'Crawlers react',
  resolve: 'Mobs strike',
  act: 'Crawlers act',
  cleanup: 'Clean up',
};

/** Stat score → modifier, as [lowest score, modifier] steps. A pack can replace it. */
export const DEFAULT_STAT_MODS = [[1, 1], [3, 2], [6, 3], [10, 4], [20, 5], [50, 6], [100, 7], [150, 8], [200, 9], [300, 10]];

export const isSuccess = (degree) => degree === 'crit' || degree === 'amazing' || degree === 'success';

/**
 * How well a roll did against a Difficulty. A natural 20 / 1 on the d20 beats everything else.
 * Margins: success by `bigMargin`+ is amazing; failing by up to `nearMiss` is a near miss;
 * failing by `bigMargin`+ is a major fail.
 */
export function degreeOf(total, difficulty, natural = null, rules = {}) {
  if (natural === 'max') return 'crit';
  if (natural === 'min') return 'fumble';
  if (!Number.isFinite(difficulty)) return null;
  const big = rules.bigMargin ?? 10;
  const near = rules.nearMiss ?? 2;
  const m = total - difficulty;
  if (m >= big) return 'amazing';
  if (m >= 0) return 'success';
  if (m >= -near) return 'near';
  if (m > -big) return 'fail';
  return 'major';
}

export const degreeName = (degree, rules = {}) => (degree ? (rules.degreeNames?.[degree] ?? DEFAULT_DEGREE_NAMES[degree] ?? degree) : '');
export const phaseName = (phase, rules = {}) => rules.phaseNames?.[phase] ?? DEFAULT_PHASE_NAMES[phase] ?? phase;

/**
 * Standard Difficulties: a stat check is base + Floor, an unopposed skill check base + 2×Floor,
 * an opposed check base + the other side's modifier + Floor.
 */
export function difficultyFor(kind, floor = 1, mod = 0, base = 10) {
  const f = Number(floor) || 0;
  if (kind === 'unopposed') return base + 2 * f;
  if (kind === 'opposed') return base + (Number(mod) || 0) + f;
  return base + f;
}

/** Modifier for a stat score from a [[min, mod], …] table (null for a score below the table). */
export function statModFor(score, table = DEFAULT_STAT_MODS) {
  let mod = null;
  for (const [min, m] of table) if (score >= min) mod = m;
  return mod;
}

/** Advantage + Disadvantage cancel out; two of the same don't stack. */
// How many of one monster a fight starts with. A group can scale with the party, so a fight
// still fits when someone can't make it: { perCrawler: 2 } is two per crawler playing, and
// { perCrawler: 1, count: 2 } is one each plus two more. Plain { count } ignores party size.
export function encounterSize(group, players) {
  if (!group?.perCrawler) return Math.max(1, Math.round(group?.count ?? 1));
  return Math.max(1, Math.ceil(group.perCrawler * Math.max(1, players)) + Math.round(group.count ?? 0));
}

export function combineAdvantage(list) {
  const adv = list.includes('adv');
  const dis = list.includes('dis');
  if (adv && dis) return null;
  return adv ? 'adv' : dis ? 'dis' : null;
}

/** Health per slot of a health bar (max / slots). */
export const slotSize = (max, slots = 10) => Math.max(1, Math.round(max / Math.max(1, slots)));

/**
 * What a hit does to a health bar. Order: DR (unless it bypasses DR), then resistance (half,
 * rounded down), vulnerability (double), immunity (zero). Then the slots: damage is spent in
 * whole slots; whatever is left over that can't fill a slot is lost.
 * Returns { raw, afterDR, final, slots, loss, steps } where loss is the health actually removed.
 */
export function healthDamage({ amount, dr = 0, bypassDR = false, resist = false, vulnerable = false, immune = false, slot = 1, slotDamage = true }) {
  const raw = Math.max(0, Math.floor(Number(amount) || 0));
  const steps = [];
  let n = raw;
  if (!bypassDR && dr) { n = Math.max(0, n - dr); steps.push(`− DR ${dr} = ${n}`); }
  const afterDR = n;
  if (resist) { n = Math.floor(n / 2); steps.push(`resisted, halved = ${n}`); }
  if (vulnerable) { n *= 2; steps.push(`vulnerable, doubled = ${n}`); }
  if (immune) { n = 0; steps.push('immune = 0'); }
  const final = n;
  if (!slotDamage || slot <= 1) return { raw, afterDR, final, slots: final, loss: final, steps };
  const slots = Math.floor(final / slot);
  const loss = slots * slot;
  steps.push(slots ? `${slots} slot${slots === 1 ? '' : 's'} of ${slot}${final - loss ? ` (${final - loss} lost)` : ''}` : `under one slot (${slot}): no damage`);
  return { raw, afterDR, final, slots, loss, steps };
}

/** Area attacks: a successful Evade halves the damage; the splash zone takes half, a quarter if evaded. */
export function areaDamage(amount, { evaded = false, splash = false } = {}) {
  const n = Math.max(0, Math.floor(Number(amount) || 0));
  if (splash) return Math.floor(n / (evaded ? 4 : 2));
  return evaded ? Math.floor(n / 2) : n;
}

/** Effects that end with a rest, from shortest to longest. */
export const REST_ORDER = ['short', 'long', 'full'];
