// Which of a crawler's skills are they using when they type to the Game Master? Pure.
//
// This used to be left to the AI: it had to ask for a roll, and spell the skill's name exactly, or the rank
// counted for nothing and no cooldown started. Now the engine reads the prompt itself. The page uses the
// same function to say so while the player is still typing.
import { skillBonus } from './ranks.js';
import { cooldownRuleForSkill, remainingCooldownMs, skillCooldownKey } from './cooldowns.js';

/**
 * Ways of saying a skill without naming it. The first pattern is as good as naming it; the second is a fair
 * guess, which the GM's own choice of skill outranks. Checked in this order, so the particular comes first.
 */
const SAID = [
  ['dumpster diving', /\bdumpster|\bdig(?:ging)? (?:around )?(?:in|through) (?:the |a |some )?(?:trash|garbage|rubbish|bins?|junk)\b/i, /\bscaveng\w*/i],
  ['detect lies', /\bdetect(?:ing)? (?:a |any |the )?lies?\b|\b(?:is|are|was|were|if) (?!you\b)(?:the )?\w+ (?:is |are |was |were )?(?:lying|telling (?:me )?the truth)\b/i, /\bread (?:his|her|their|its) (?:face|body language|motives)\b/i],
  ['first aid', /\bfirst aid\b/i, /\bbandag\w+|\bpatch (?:up|myself)\b/i],
  ['engineering', /\bengineer(?:s|ed|ing)?\b/i, /\b(?:re)?wir(?:e|ing) (?:up |the |my |a |it )|\bsolder|\btinker|\bjury.?rig|\brig (?:up |the |my |a |it )|\bassemble|\bweld|\bcraft(?:ing)? |\bbuild (?:a|an|the|my|some) |\bcircuit|\brepair|\bfix (?:the|my|up|this) /i],
  ['tactics', /\btactic(?:s|al|ally)?\b/i, /\bflank|\bstrateg|\btake cover\b|\bset (?:up )?an? ambush|\bplan (?:of|an|our|my) (?:attack|ambush|escape)|\bchoke ?point|\bfeint\b/i],
  ['investigation', /\binvestigat\w+/i, /\binspect|\bexamin|\bsearch (?!engine)|\brummag|\banaly[sz]|\bstudy (?:the|this|his|her|their|its)\b|\blook(?:ing)? (?:for|into|through|under|behind|inside)\b|\bclues?\b/i],
  ['perception', /\bperce(?:ption|ive)\b/i, /\blook(?:ing)? (?:around|closely|carefully)\b|\bscan (?:the|for|around)\b|\blisten(?:ing)?\b|\beavesdrop|\bpeer\b|\bsquint|\bkeep (?:an eye|watch|a lookout)\b|\bdo i (?:see|hear|smell|notice|spot)\b/i],
  ['persuasion', /\bpersua\w+/i, /\bconvince|\btalk (?:him|her|them|it) (?:into|out|round|down)\b|\breason with\b|\bplead\b/i],
  ['negotiation', /\bnegotiat\w+/i, /\bhaggl|\bbarter|\bstrike a deal\b/i],
  ['intimidate', /\bintimidat\w+/i, /\bthreaten|\bmenac|\bgrowl at\b|\broar at\b|\bstare (?:him|her|them|it) down\b/i],
  ['performance', /\bperform(?:s|ing|ance)?\b/i, /\bsing(?:ing)?\b|\bdanc(?:e|ing)\b|\bjuggl|\bput on a show\b|\bact out\b|\bbeatbox/i],
  ['good first impression', /\bfirst impression\b/i, /\bintroduce myself\b|\bgreet\b|\bsmile (?:at|warmly)\b/i],
  ['light on your feet', /\blight on (?:my|your) feet\b/i, /\btip.?toe|\bbalance (?:on|along|across)\b/i],
  ['stealth', /\bstealth\w*/i, /\bsneak|\bcreep (?:up|past|along)\b|\bhide (?:in|behind|under)\b/i],
  ['climbing', /\bclimb\w*/i, /\bscale (?:the|a)\b|\bclamber/i],
  ['endurance', /\bendur(?:e|ance|ing)\b/i, /\bhold my breath\b|\bpush through\b|\bbrace myself\b/i],
  ['athletics', /\bathletic\w*/i, /\bvault (?:over|the)\b|\bleap (?:over|across)\b/i],
];
const ALIASES = { intimidation: 'intimidate', investigate: 'investigation', engineer: 'engineering', persuade: 'persuasion', tactic: 'tactics', perceive: 'perception', sneak: 'stealth', climb: 'climbing', perform: 'performance' };
const clean = (s) => String(s || '').toLowerCase().replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Skills that do something when you choose to use them: not passives, and not spells, which have their own buttons. */
const usable = (s) => s?.name && !/passive|spell/i.test(`${s.type || ''} ${s.name}`);
/** A weapon skill helps, but swinging a thing never needs a rest. */
export const needsRest = (s) => !/attack|evade/i.test(String(s?.type || ''));

// "Are you saying…", "why did…": talking about a thing isn't doing it. "Can I search…?" is.
const TALKING = /^\s*(?:hey|so|wait|whoa|ok(?:ay)?|but|um|and|[,\s])*(?:are|is|was|were|why|did|does|do you|what|whats|what['’]s|how|when|where|who|you|which|isn['’]?t|check your)\b/i;
const TRYING = /\b(?:can|could|may|let) (?:i|me|we)\b|\bdo i (?:see|hear|smell|notice|spot|find)\b|\bi(?:['’]d| would)? (?:want|like|try|use)\b|\bi(?:['’]m going to|['’]ll)\b|\b(?:is|are|was|were) (?!you\b)(?:the )?\w+ (?:lying|telling (?:me )?the truth)\b/i;

/** The crawler's own skill that somebody means by a name: "Engineer", "intimidation" and "Dirt Clod" all find theirs. */
export function skillNamed(name, skills) {
  const want = clean(name); if (!want) return null;
  const mine = (skills || []).filter((s) => s?.name);
  return mine.find((s) => clean(s.name) === want) || mine.find((s) => clean(s.name) === ALIASES[want]) || null;
}

/**
 * The skill a prompt uses, out of the ones a crawler has: { skill, sure }, or null. `sure` when they as good
 * as named it. `owned` is the names of things they carry, so a "Miracle of Engineering" in a bag doesn't count.
 */
export function skillInText(text, skills, { owned = [] } = {}) {
  let t = String(text || '').replace(/["“][^"”]*["”]/g, ' '); // what they say out loud isn't what they do
  for (const name of owned) if (String(name).length > 3) t = t.replace(new RegExp(esc(String(name)), 'gi'), ' ');
  if (TALKING.test(t) && !TRYING.test(t)) return null;
  const mine = (skills || []).filter(usable);
  const named = mine.find((s) => clean(s.name).length > 3 && new RegExp(`\\b${esc(clean(s.name))}\\b`, 'i').test(t));
  if (named) return { skill: named, sure: true };
  for (const sure of [true, false]) for (const [key, exact, loose] of SAID) {
    if (!(sure ? exact : loose).test(t)) continue;
    const skill = mine.find((s) => clean(s.name) === key);
    if (skill) return { skill, sure };
  }
  return null;
}

/**
 * What using a skill does right now: the bonus it gives, or how long until it's ready again.
 * { name, rank, stat, bonus, restMs, waitMs }
 */
export function skillReady(c, skill, now) {
  const rests = needsRest(skill); const waitMs = rests ? remainingCooldownMs(c?.skillCooldowns, skillCooldownKey(skill.name), now) : 0;
  return { name: skill.name, rank: Number(skill.rank) || 1, stat: skill.stat || '', bonus: waitMs ? 0 : skillBonus(skill.rank), restMs: rests ? cooldownRuleForSkill(skill.name, skill.rank || 1).ms : 0, waitMs };
}
