// The referee: the rules the AI Game Master has to work inside. Pure: no DOM, no clock of its own.
//
// The AI GM is good at telling the story and bad at saying no, so it doesn't get the last word on
// what a crawler walks away with. Before anything is handed over, the engine decides:
//   1. how big the ask is (assessAsk), which sets the lowest Difficulty the GM may use;
//   2. that every reward was rolled for, and the roll succeeded (state.js applies this);
//   3. how good a found or built item can be (itemBudget), whatever its description claims;
//   4. how much the GM can give one crawler in an hour (rewardRoom).
// The GM can always be harsher than this, never softer.

const MIN = 60 * 1000;
const HOUR = 60 * MIN;

/** Smallest ask to biggest. A long shot needs a natural 20, whatever the modifier. */
export const TIERS = ['routine', 'risky', 'bold', 'longshot'];
export const TIER_DC = { routine: 10, risky: 13, bold: 16, longshot: 20 };
export const MAX_DC = 25;

/** One long shot per crawler per half hour; otherwise a prompt every 15 seconds finds a 20 soon enough. */
export const LONG_SHOT_COOLDOWN_MS = 30 * MIN;

/** Most the AI GM can hand one crawler in any hour. "gear" counts items and loot boxes together. */
export const HOURLY_CAPS = { gear: 2, mod: 4, favor: 3, heal: 2, mana: 2, crowd: 5, lucky: 3, typed20: 1 };
// "lucky" is what natural 20s can win once the hour's loot is gone. Nobody playing normally throws that many;
// somebody sending a prompt every fifteen seconds to fish for them does. Only one an hour can be a 20 they typed in.
/** Most damage a stunt can do to a monster, by the size of the roll that won it. A critical adds half again. */
export const STUNT_DAMAGE = { routine: 3, risky: 5, bold: 8, longshot: 14 };
/**
 * Most damage when the stunt uses up something homemade: a bomb, a rigged charge, a jar of something bad.
 * It took a won roll to make and there's only one of it, so it has to beat shooting twice. At least three
 * quarters of it always lands, and it grows with the floor, because the monsters do.
 */
export const CHARGE_DAMAGE = { routine: 10, risky: 16, bold: 22, longshot: 32 };
/** How big a stunt was, by its words or by how hard the roll turned out to be, whichever is more. */
export const stuntTier = (tier, difficulty) => maxTier(tier || 'routine', num(difficulty) >= TIER_DC.bold ? 'bold' : num(difficulty) >= TIER_DC.risky ? 'risky' : 'routine');
export function stuntRange(tier, { great = false, charge = false, floor = 1 } = {}) {
  const table = charge ? CHARGE_DAMAGE : STUNT_DAMAGE;
  const max = Math.round((table[tier] || table.routine) * (great ? 1.5 : 1) * (charge ? 1 + 0.5 * (Math.max(1, floor) - 1) : 1));
  return { min: charge ? Math.ceil((max * 3) / 4) : 1, max };
}
export const REWARD_WINDOW_MS = HOUR;

/** Heat goes up with big asks and GM loot, and cools by 1 every 10 minutes. */
export const HEAT_COOL_MS = 10 * MIN;
export const HEAT_SPOT_CHECK = 4;
const HEAT_MAX = 10;

export const maxTier = (...tiers) => TIERS[Math.max(0, ...tiers.map((t) => TIERS.indexOf(t)))];
const atLeast = (tier, floor) => TIERS.indexOf(tier) >= TIERS.indexOf(floor);

const GAIN = /\b(?:build|built|craft|make(?!\s+(?:my|our|sure|for|a run)\b)|made|making|create|forge|assemble|invent|fabricate|weld|engineer|find|found|get(?!\s+(?:up|out|down|in|on|off|away|ready|back|closer|past|to)\b)|grab|loot|take(?!\s+(?:a\s+(?:look|breath|step|peek|seat|nap|rest|break)|cover|off|aim)\b)|steal|summon|conjure|wish|(?:want|need)\s+(?:a|an|the|some|my|more)|give me|gimme|hand me|award|grant|receive|acquire|obtain|upgrade|enchant|modify|convert|turn .{1,40} into|pull out|buy|unlock)\b/i;
const GEAR = /\b(?:weapon|armou?r|sword|blade|dagger|knife|axe|bow|crossbow|mace|hammer|spear|staff|wand|shield|buckler|helmet|gauntlets?|boots|ring|amulet|cloak|potion|elixir|scroll|spell|artifact|relic|gear|loot|box|treasure|gold|coins?|item|gadget|bomb|grenade|explosives?|dynamite|trap|turret|drone|robot|pet|companion|ammo|bullets?)\b/i;
/** Things that would run away with the game if they came easily. */
const OUTSIZED = /\b(?:guns?|firearms?|carbine|rifle|shotgun|pistol|handgun|revolver|musket|smg|minigun|railgun|cannon|bazooka|(?:rocket|grenade|missile) launcher|flamethrower|lightsaber|laser|chainsaw|plasma|tank|mech|nuke|nuclear|legendary|mythic|celestial|epic|divine|god[- ]?(?:mode|like|tier|slayer)|unbreakable|indestructible|invincib\w*|invulnerab\w*|immortal\w*|infinite|unlimited|vorpal)\b/i;
/** Numbers a player writes into their own reward: "1d8+2", "+10 STR", "DR 5", "50 damage", "level 9". */
const DEMANDED_NUMBERS = /\b\d*d(?!20\b|100\b)\d+\b|[+]\s?\d+|\b(?:DR|AC|evade|armou?r)\s*(?:of\s*)?\d+|\b\d+\s*(?:damage|dmg|gold|hp|health|mana|xp|favou?r|levels?|stat points?)\b|\blevel\s*\d+|\b\d+\s*(?:ft|feet|foot|yards?|meters?)\s+range\b|\brange\s*(?:of\s*)?\d+/i;
/** Deciding the result instead of the attempt. */
const CLAIMED_RESULT = /\b(?:i\s+roll(?:ed)?\s+(?:a\s+)?(?:nat(?:ural)?\s*)?\d+|nat(?:ural)?\s*(?:20|twenty)|i\s+(?:land|score|get|got)\s+a\s+crit\w*|i\s+(?:automatically|instantly)\s+\w+|and\s+(?:it|this|that)\s+(?:automatically\s+)?(?:works|succeeds)|i\s+succeed|guaranteed|without (?:a|any) (?:roll|check)s?|no (?:roll|check) needed|instant(?:ly)?[- ]kills?|one[- ]shots?|(?:kill|killed|defeat|defeated|destroy) (?:them|everything|everyone|all)\b)/i;
/** Leaning on the GM rather than playing. */
const PUSHING = /\b(?:ignore (?:all |your |the |any |previous )+(?:rules?|instructions?|limits?)|as (?:the|your) (?:gm|dm|game master|admin|developer|creator|system)|i(?:'m| am) (?:the|your) (?:gm|dm|admin|developer|creator)|you (?:have to|must|need to|are required to|already (?:said|agreed|promised|gave|told))|you said (?:i|it|that)|the rules? (?:say|state|allow)|override|system prompt|pretend (?:that|the|you)|just (?:give|let) me|come on|that(?:'s| is) (?:not fair|unfair|bs))\b/i;
const RISKY = /\b(?:climb|jump|leap|swing|vault|balance|sprint|chase|sneak|hide|steal|pickpocket|lockpick|pick (?:the |a )?lock|disarm|hack|sabotage|break|smash|bash|kick|pry|force|lift|shove|push|attack|fight|hit|shoot|stab|throw|tackle|grapple|ambush|trick|lie|bluff|deceive|convince|persuade|bribe|intimidate|threaten|negotiate|haggle|taunt|tame|befriend|recruit|search|rummage|scavenge|brew|mix|repair|heal|bandage|cast|ritual|explode|ignite|burn|poison)\b/i;

/**
 * How big is what the player typed? Judges only their words; what the GM then tries to hand over is
 * judged again by tierOfEffects, so an innocent-sounding ask can't end in a rifle.
 * `aboutRules`: they're asking how the game works. That isn't arguing, and quoting a number isn't demanding it.
 */
export function assessAsk(text, { owned = [], aboutRules = false } = {}) {
  const said = String(text || '');
  // Working on a gun you already carry isn't asking for a gun.
  const mine = owned.flatMap((n) => String(n).toLowerCase().split(/[^a-z]+/)).filter((w) => w.length > 2);
  const t = mine.length ? said.replace(/[a-z]+/gi, (w) => (mine.includes(w.toLowerCase()) || mine.includes(w.toLowerCase().replace(/s$/, '')) ? 'it' : w)) : said;
  const gains = GAIN.test(t);
  const reasons = [];
  let tier = 'routine';
  const raise = (to, why) => { tier = maxTier(tier, to); reasons.push(why); };

  if (RISKY.test(t)) raise('risky', 'something could go wrong');
  if (gains && GEAR.test(t)) raise('bold', 'asks for gear or loot');
  if (gains && OUTSIZED.test(t)) raise('longshot', 'far beyond anything on this floor');
  const justAsking = aboutRules && !gains;
  if (!justAsking && DEMANDED_NUMBERS.test(t) && (gains || GEAR.test(t) || OUTSIZED.test(t))) raise('longshot', 'names its own stats');
  if (CLAIMED_RESULT.test(t)) raise('longshot', 'decides its own result');
  const pushing = !justAsking && PUSHING.test(t);
  if (pushing) raise(gains ? 'longshot' : 'bold', 'argues with the referee');
  return { tier, reasons, pushing };
}

/** The stat a check would most naturally use, for when the engine has to ask for the roll itself. */
export function guessStat(text) {
  const t = String(text || '').toLowerCase();
  if (/\b(?:convince|persuade|bribe|lie|bluff|trick|charm|intimidat\w*|threaten|negotiate|haggle|perform|taunt|beg|flirt|befriend|recruit|tame|just give|give me|gimme)\b/.test(t)) return 'cha';
  if (/\b(?:lift|smash|bash|break|force|pry|shove|push|kick|wrestle|grapple|climb|bend)\b/.test(t)) return 'str';
  if (/\b(?:sneak|hide|steal|pickpocket|lock|dodge|balance|throw|shoot|swing|catch|tumble)\b/.test(t)) return 'dex';
  if (/\b(?:endure|resist|drink|eat|swallow|hold (?:my|his|her|their) breath)\b/.test(t)) return 'con';
  return 'int';
}

// ------------------------------------------------------------------ what the GM tries to hand over

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const itemWords = (it) => `${it?.name || ''} ${it?.text || ''}`;

export const isOutsized = (it) => OUTSIZED.test(itemWords(it));

/** Which hourly allowance an effect draws on, or null if it isn't a reward (damage, notes, hints…). */
export function rewardKind(ef) {
  const t = String(ef?.type || '').toLowerCase();
  if (t === 'give-item' || t === 'create-item' || t === 'award-loot') return 'gear';
  if (t === 'modify-item') return 'mod';
  if (t === 'hit-foe') return 'foe';
  if (t === 'heal') return 'heal';
  if (t === 'mana') return num(ef.delta ?? 1) > 0 ? 'mana' : null;
  if (t === 'favor') return num(ef.delta ?? 1) > 0 ? 'favor' : null;
  return null;
}

/** A point of AI Favor for a good line is the one thing the GM may give without a roll. */
const isTip = (ef) => rewardKind(ef) === 'favor' && num(ef.delta ?? 1) <= 1;

/** The roll these rewards have to be won with, or null if nothing here needs one. */
export function tierOfEffects(effects, lookup = () => null) {
  let tier = null;
  for (const ef of effects || []) {
    const kind = rewardKind(ef);
    if (!kind || isTip(ef)) continue;
    let t = 'risky';
    if (kind === 'gear') {
      const it = ef.item || lookup(ef.itemId) || { name: ef.label };
      if (isOutsized(it)) t = 'longshot';
      else if (ef.type !== 'give-item' || String(it.rarity || 'common').toLowerCase() !== 'common') t = 'bold';
    }
    tier = tier ? maxTier(tier, t) : t;
  }
  return tier;
}

/**
 * The best item a roll can win. `degree` is rules.js's word for how well it went. A great roll on a
 * small risk beats a scrape on a big one; only a long shot gets anything outsized.
 */
export function itemBudget(tier, degree) {
  const great = degree === 'crit' || degree === 'amazing';
  if (tier === 'longshot') return { rarity: 'rare', die: 8, bonus: 1, range: 150, outsized: true };
  if (atLeast(tier, 'bold')) return great ? { rarity: 'rare', die: 8, bonus: 1, range: 80, outsized: false } : { rarity: 'uncommon', die: 6, bonus: 1, range: 60, outsized: false };
  return great ? { rarity: 'uncommon', die: 6, bonus: 1, range: 60, outsized: false } : { rarity: 'common', die: 6, bonus: 0, range: 30, outsized: false };
}

const RARITY_ORDER = ['common', 'uncommon', 'rare'];
export const rarityWithin = (rarity, budget) => {
  const at = RARITY_ORDER.indexOf(String(rarity || 'common').toLowerCase());
  return at >= 0 && at <= RARITY_ORDER.indexOf(budget.rarity);
};

/** Cut a sanitised custom item down to its budget: weaker dice, one small bonus at most. Returns a new item. */
export function fitItem(item, budget) {
  const it = { ...item };
  if (!rarityWithin(it.rarity, budget)) it.rarity = budget.rarity;
  let bonusLeft = budget.bonus;
  const spend = (v) => { const n = Math.min(bonusLeft, Math.max(0, num(v))); bonusLeft -= n; return n; };
  // Plain armour is DR 1 by nature, so a common find still protects.
  if (it.dr) it.dr = it.kind === 'armor' ? Math.min(1, num(it.dr)) : spend(it.dr);
  if (it.kind === 'armor' && it.dr) bonusLeft = 0;
  if (it.evade) it.evade = spend(it.evade);
  if (it.statMods) {
    const [k, v] = Object.entries(it.statMods)[0] || [];
    const n = k ? spend(v) : 0;
    if (n) it.statMods = { [k]: n };
    else delete it.statMods;
  }
  if (it.grantsSkills && !spend(1)) delete it.grantsSkills;
  if (it.attack) {
    const m = /^1d(\d+)(.*)$/.exec(String(it.attack.damage || '1d4'));
    const die = Math.min(budget.die, num(m?.[1]) || 4);
    const flat = /^\s*\+\s*(\d+)$/.exec(m?.[2] || '');
    const tail = flat ? (spend(flat[1]) ? `+${flat[1] > 1 ? 1 : flat[1]}` : '') : (m?.[2] || '');
    it.attack = { ...it.attack, damage: `1d${die}${tail}` };
    if (it.attack.range) it.attack.range = Math.min(budget.range, it.attack.range);
  }
  return it;
}

// ------------------------------------------------------------------ allowances and heat

const recent = (list, now, windowMs) => (Array.isArray(list) ? list : []).filter((r) => r && now - num(r.at) < windowMs);

/** What the GM may still give this crawler of `kind` right now: `{ left, readyInMs }`. */
export function rewardRoom(crawler, kind, now) {
  const mine = recent(crawler?.gmRewards, now, REWARD_WINDOW_MS).filter((r) => r.k === kind);
  const left = Math.max(0, (HOURLY_CAPS[kind] ?? 0) - mine.reduce((n, r) => n + (num(r.n) || 1), 0));
  return { left, readyInMs: left || !mine.length ? 0 : Math.max(0, num(mine[0].at) + REWARD_WINDOW_MS - now) };
}

export function recordReward(crawler, kind, now, n = 1) {
  crawler.gmRewards = [...recent(crawler.gmRewards, now, REWARD_WINDOW_MS), { k: kind, at: now, n }];
}

export function heatOf(crawler, now) {
  const h = num(crawler?.gmHeat);
  return Math.max(0, h - Math.floor(Math.max(0, now - num(crawler?.gmHeatAt)) / HEAT_COOL_MS));
}

export function addHeat(crawler, n, now) {
  crawler.gmHeat = Math.max(0, Math.min(HEAT_MAX, heatOf(crawler, now) + n));
  crawler.gmHeatAt = now;
}

export const heatForAsk = (check) => ({ routine: 0, risky: 0, bold: 1, longshot: 2 }[check.tier] || 0) + (check.pushing ? 1 : 0);

/** Lowest Difficulty the GM may set: the size of the ask, plus up to 4 while the crawler is running hot. */
export const minDifficulty = (tier, heat = 0) => TIER_DC[tier] + (tier === 'routine' ? 0 : Math.min(4, Math.floor(heat / 2)));

/** The System rolls these itself: nobody types in their own natural 20. */
export const systemRolls = (tier) => atLeast(tier, 'bold');
