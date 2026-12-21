// Book-grounded real-world skill, ability, POI retry, and AI prompt cooldowns for Crawl World.
// Pure: no DOM, no network. Shared by state.js (server enforcement), player.js (live 1s timers),
// and sheet.js (Paper Character Sheet cooldown badges).

const SEC = 1000;
const MIN = 60 * SEC;
const HR = 60 * MIN;

/** Cooldown after a failed room POI check (prevents infinite bookcase/pack re-roll spam). */
export const POI_RETRY_COOLDOWN_MS = 30 * MIN;

/** Minimum spacing between freeform AI GM prompts per crawler (prevents queue/API flooding). */
export const AI_PROMPT_COOLDOWN_MS = 15 * SEC;

/** Default cooldown for active/checkable skills not explicitly listed below. */
export const DEFAULT_SKILL_COOLDOWN_MS = 5 * MIN;

/** Default cooldown for raw Stat checks clicked from Page 1 of the Paper Sheet. */
export const STAT_CHECK_COOLDOWN_MS = 5 * MIN;

/**
 * Book-aligned real-world cooldowns (Crawlers & Customization skill/style rules).
 * Keys are lowercased skill/ability names.
 */
export const SKILL_COOLDOWN_RULES = {
  // Hand-to-Hand Damage Effects
  'powerful strike': { ms: 30 * HR, rank5Ms: 10 * HR, reason: 'Book rule: 30h cooldown (10h at Rank 5+)' },

  // Major crafting / scavenging / recovery skills
  repair: { ms: 2 * HR, reason: 'Book rule: basic repairs take 2 hours' },
  'dumpster diving': { ms: 60 * MIN, reason: 'Book rule: 1 hour per 50 ft search area' },
  salvage: { ms: 60 * MIN, rank5Ms: 30 * MIN, reason: 'Book rule: 1 hour (30 min at Rank 5+)' },
  'first aid': { ms: 15 * MIN, reason: 'Book rule: once per rest cycle (15 min)' },
  tracking: { ms: 15 * MIN, reason: 'Book rule: recheck every 15 minutes' },

  // Investigation, Perception & Social checks (anti-spam: prevents rolling until a nat 20)
  perception: { ms: 10 * MIN, reason: 'Cannot spam room search — wait 10 min or move rooms' },
  investigation: { ms: 10 * MIN, reason: 'Book rule: thorough clue search takes 10 minutes' },
  persuasion: { ms: 10 * MIN, reason: 'Book rule: takes ~10 minutes to make a pitch' },
  streetwise: { ms: 10 * MIN, reason: 'Gathering rumors takes time (10 min)' },
  deception: { ms: 10 * MIN, reason: 'Wait 10 min before trying another bluff' },
  'detect lies': { ms: 10 * MIN, reason: 'Reading motives takes focus (10 min)' },
  intimidate: { ms: 10 * MIN, reason: 'Wait 10 min before attempting to intimidate again' },
  'animal handling': { ms: 10 * MIN, reason: 'Calming creatures takes patience (10 min)' },
  stealth: { ms: 10 * MIN, reason: 'Repositioning out of sight takes time (10 min)' },
  'hide in shadows': { ms: 10 * MIN, reason: 'Resetting an ambush takes time (10 min)' },
  ambush: { ms: 10 * MIN, reason: 'Setting up a fresh ambush takes 10 min' },

  // Tactical / physical / quick utility skills
  negotiation: { ms: 5 * MIN, reason: 'Book rule: haggling takes 5 minutes' },
  tactics: { ms: 5 * MIN, reason: 'Once per skirmish (5 min cooldown)' },
  alchemy: { ms: 15 * MIN, reason: 'Mixing concoctions takes time (15 min)' },
  fabricate: { ms: 30 * MIN, reason: 'Improvising gear takes time (30 min)' },
  athletics: { ms: 5 * MIN, reason: 'Short breather between stunts (5 min)' },
  climbing: { ms: 5 * MIN, reason: 'Short breather between climbs (5 min)' },
  running: { ms: 5 * MIN, reason: 'Short breather after a sprint (5 min)' },
  swimming: { ms: 5 * MIN, reason: 'Short breather after swimming (5 min)' },
  endurance: { ms: 5 * MIN, reason: 'Short recovery window (5 min)' },
  'escape artist': { ms: 5 * MIN, reason: 'Short recovery window (5 min)' },
  'sleight of hand': { ms: 5 * MIN, reason: 'Wait 5 min before another slight-of-hand try' },
  performance: { ms: 5 * MIN, reason: 'Wait 5 min before your next showstopper' },
  driving: { ms: 5 * MIN, reason: 'Short maneuver cooldown (5 min)' },
  taunt: { ms: 3 * MIN, reason: 'Short tactical cooldown (3 min)' },
};

/** Normalize a skill name into a stable cooldown key (e.g. "First Aid" -> "skill:first aid"). */
export function skillCooldownKey(name) {
  return `skill:${String(name || '').trim().toLowerCase()}`;
}

/** Normalize a stat key into a stable cooldown key (e.g. "int" -> "stat:int"). */
export function statCooldownKey(statKey) {
  return `stat:${String(statKey || '').trim().toLowerCase()}`;
}

/** Look up the cooldown rule & duration (ms) for a skill name & rank. */
export function cooldownRuleForSkill(skillName, rank = 1) {
  const clean = String(skillName || '').trim().toLowerCase();
  const rule = SKILL_COOLDOWN_RULES[clean];
  if (!rule) {
    return {
      ms: DEFAULT_SKILL_COOLDOWN_MS,
      label: formatCooldown(DEFAULT_SKILL_COOLDOWN_MS),
      reason: 'Short cooldown prevents repeating the same check nonstop',
    };
  }
  const ms = Number(rank) >= 5 && rule.rank5Ms ? rule.rank5Ms : rule.ms;
  return {
    ms,
    label: formatCooldown(ms),
    reason: rule.reason || '',
  };
}

/** Remaining cooldown milliseconds for `key` inside a `cooldowns` map (`{ [key]: readyAtTs }`). */
export function remainingCooldownMs(cooldownMap, key, now = Date.now()) {
  if (!cooldownMap || typeof cooldownMap !== 'object' || !key) return 0;
  const readyAt = Number(cooldownMap[key]) || 0;
  return readyAt > now ? readyAt - now : 0;
}

/** Compact human-readable countdown for timers & pills (e.g. "29h 12m", "9m 45s", "14s"). */
export function formatCooldown(ms) {
  const rem = Math.max(0, Math.ceil(Number(ms) / 1000));
  if (rem <= 0) return 'Ready';
  const hrs = Math.floor(rem / 3600);
  const mins = Math.floor((rem % 3600) / 60);
  const secs = rem % 60;
  if (hrs > 0) return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  if (mins > 0) return `${mins}m ${String(secs).padStart(2, '0')}s`;
  return `${secs}s`;
}

/**
 * Collect every currently active cooldown on a crawler (skills, stats, failed POIs, AI prompt)
 * sorted soonest-ready first for the live Dungeon HUD Cooldown Strip.
 */
export function activeCooldownList(crawler, now = Date.now(), { roomPois = [] } = {}) {
  if (!crawler || typeof crawler !== 'object') return [];
  const out = [];
  const skillMap = crawler.skillCooldowns || {};
  for (const [key, readyAt] of Object.entries(skillMap)) {
    const rem = Number(readyAt) - now;
    if (rem <= 0) continue;
    let label = key;
    let kind = 'skill';
    if (key.startsWith('skill:')) {
      const raw = key.slice(6);
      label = raw.replace(/\b\w/g, (m) => m.toUpperCase());
      kind = 'skill';
    } else if (key.startsWith('stat:')) {
      label = `${key.slice(5).toUpperCase()} Check`;
      kind = 'stat';
    }
    out.push({ key, kind, label, readyAt: Number(readyAt), remainingMs: rem, text: formatCooldown(rem) });
  }

  const poiMap = crawler.poiCooldowns || {};
  const poiLabelById = new Map((roomPois || []).map((p) => [p.id, p.label]));
  for (const [poiId, readyAt] of Object.entries(poiMap)) {
    const rem = Number(readyAt) - now;
    if (rem <= 0) continue;
    const label = poiLabelById.get(poiId) || poiId.replace(/-/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
    out.push({ key: `poi:${poiId}`, kind: 'poi', poiId, label, readyAt: Number(readyAt), remainingMs: rem, text: formatCooldown(rem) });
  }

  if (crawler.lastPromptAt) {
    const promptReadyAt = Number(crawler.lastPromptAt) + AI_PROMPT_COOLDOWN_MS;
    const rem = promptReadyAt - now;
    if (rem > 0) {
      out.push({ key: 'ai:prompt', kind: 'prompt', label: 'AI GM Prompt', readyAt: promptReadyAt, remainingMs: rem, text: formatCooldown(rem) });
    }
  }

  out.sort((a, b) => a.readyAt - b.readyAt);
  return out;
}
