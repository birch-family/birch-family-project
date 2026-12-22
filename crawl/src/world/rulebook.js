// The game's own rules, in plain words, for the AI Game Master and for players who ask.
//
// The GM used to have to guess. It once mocked a player for believing in ten accessory slots and real dice,
// and the game has both. Now it is given these with every prompt, and when a player asks about one, the
// true answer is also printed under whatever the GM says. Pure: numbers come from the code that enforces them.

import { HANDS, MAX_ACCESSORIES } from '../gear.js';
import { CHARGE_DAMAGE, HOURLY_CAPS, LONG_SHOT_COOLDOWN_MS } from './referee.js';
import { AI_PROMPT_COOLDOWN_MS, POI_RETRY_COOLDOWN_MS, formatCooldown } from './cooldowns.js';
import { POINTS_PER_LEVEL } from './levels.js';
import { FLOORS, LAST_FLOOR, SAFEROOM_HP_INTERVAL_MS, SAFEROOM_MANA_INTERVAL_MS } from './map.js';

const mins = (ms) => `${Math.round(ms / 60_000)} minutes`;

/**
 * Each rule: `about` finds it in what a player typed, and `say(facts)` states it.
 * facts: { accessories, maps: [names], loot: { left, readyInMs }, longShotMs, savedPoints, respawnMs, bossRespawnMs }
 */
const RULES = [
  { id: 'gear', about: /\baccessor(?:y|ies)\b|\b(?:gear|equipment|item|armou?r) slots?\b|\bhow many (?:\w+ ){0,3}(?:wear|equip|equipped)\b/i,
    say: (f) => `You can wear up to ${MAX_ACCESSORIES} accessories at once (you’re wearing ${f.accessories || 0}). Head, torso, arms, legs and feet take one thing each, and you have ${HANDS} hands.` },
  { id: 'dice', about: /\b(?:physical|real|actual|own|irl) (?:\w+ )?(?:d ?20|dice|die)\b|\b(?:roll|use|throw) (?:my|a|our) (?:\w+ )?(?:d ?20|dice|die)\b/i,
    say: () => 'You can roll a real d20 and type in the number, for ordinary checks and for attacks. The System throws the dice itself for bold asks, long shots and audits.' },
  { id: 'loot', about: /\bloot (?:cap|limit)\b|\b(?:cap|limit) on (?:loot|items)\b|\bhow (?:much|many) (?:loot|items|boxes)\b/i,
    say: (f) => `The GM can hand you ${HOURLY_CAPS.gear} items or boxes an hour${f.loot ? (f.loot.left > 0 ? ` (${f.loot.left} left right now)` : ` (more in ${formatCooldown(f.loot.readyInMs)})`) : ''}. A natural 20 pays out even past that, up to ${HOURLY_CAPS.lucky} times an hour. Boxes from monsters and things you find by searching never count.` },
  { id: 'boxes', about: /\bopen (?:\w+ ){0,3}box(?:es)?\b|\bbox(?:es)? open\b/i,
    say: () => 'Loot boxes open in any safe room, once your HUD is on.' },
  { id: 'map', about: /\b(?:get|have|got|need|give|want|where|drops?|earn|find|buy|supposed)\b.{0,40}\bmaps?\b|\bmaps?\b.{0,25}\b(?:from|for beating|drop)\b/i,
    say: (f) => `Beating a neighborhood’s boss gives you the map of that whole neighborhood. ${f.maps?.length ? `You have the map of ${f.maps.join(', ')}.` : 'You don’t have one yet.'}` },
  { id: 'longshot', about: /\blong ?shots?\b/i,
    say: (f) => `A long shot needs a natural 20, and you get one every ${mins(LONG_SHOT_COOLDOWN_MS)}${f.longShotMs > 0 ? ` (next in ${formatCooldown(f.longShotMs)})` : ''}.` },
  { id: 'actions', about: /\bactions?\b.{0,25}\b(?:round|turn|fight)\b|\bhow many (?:actions|attacks|turns)\b|\bbonus actions?\b/i,
    say: () => 'You get 2 actions a round in a fight, and then the monsters act. The first potion each round is free. 1 AI Favor buys one more action, once a round.' },
  { id: 'charges', about: /\b(?:bombs?|charges?|explosives?|one[- ]use|traps?)\b.{0,40}\b(?:do|damage|work|hurt|worth|hit)\b/i,
    say: () => `A homemade one-use item hits much harder than an ordinary stunt when you use it up in a fight: up to ${CHARGE_DAMAGE.risky} on a risky idea and ${CHARGE_DAMAGE.bold} on a bold one, and half again on a great roll.` },
  { id: 'respawn', about: /\brespawn|\b(?:come|coming|came) back\b|\b(?:reset|refill)s?\b/i,
    say: (f) => `Monsters come back after ${mins(f.respawnMs)}, and bosses after ${Math.round(f.bossRespawnMs / 3_600_000)} hours.` },
  { id: 'healing', about: /\b(?:how|when|where)\b.{0,40}\b(?:heal|healing|regain|recover|regenerate)\b/i,
    say: () => `In a safe room you get back about a tenth of your Health every ${mins(SAFEROOM_HP_INTERVAL_MS)} and 1 Mana every ${mins(SAFEROOM_MANA_INTERVAL_MS)}.` },
  { id: 'levels', about: /\bstat points?\b|\blevel(?:s|ing|led)? up\b|\blevels? (?:do|does|give|mean|make)\b/i,
    say: (f) => (f.became ? `Each level gives you ${POINTS_PER_LEVEL} stat points to spend in a safe room. You have ${f.savedPoints || 0}.` : `Levels don’t raise your stats on the first two floors. Each one saves ${POINTS_PER_LEVEL} stat points for the Third Floor, where you choose a race and class and spend them. You have ${f.savedPoints || 0} saved.`) },
  { id: 'search', about: /\bsearch(?:ed|ing)? (?:\w+ ){0,3}(?:again|twice)\b|\bretry\b/i,
    say: () => `After a failed search you can try again in ${mins(POI_RETRY_COOLDOWN_MS)}, or straight away for 1 AI Favor.` },
  { id: 'skills', about: /\bskills?\b.{0,40}\b(?:cool ?downs?|bonus|rank|rest|work|use|trigger|level|improve|go up)\b|\bcool ?downs?\b/i,
    say: () => 'Say what you’re doing and the skill that fits is used: its rank is added to the roll, and then it rests for a while. You can still try things while a skill is resting, without its bonus. Skills rank up by being used.' },
  { id: 'duels', about: /\bduels?\b|\bpvp\b|\b(?:fight|attack|rob|kill) (?:another|other|a) (?:crawlers?|players?)\b/i,
    say: () => 'Two crawlers in the same quiet room can duel, if both say yes. Each fights with a full bar of borrowed Health and Mana, so nobody is really hurt, and the winner takes the stake you both agreed.' },
  { id: 'jobs', about: /\b(?:jobs?|quests?)\b/i,
    say: () => 'Some of the locals have jobs, marked ❗ on the map. Each can be done in more than one way, and each way pays differently and changes the place. The buttons in their room take a job and finish it.' },
  { id: 'become', about: /\b(?:races?|class(?:es)?)\b/i,
    say: () => 'You choose a race and a class once, on Floor Three, with Registrar Quill in the Hall of Identities. What’s on offer depends on how you’ve played.' },
  { id: 'stairs', about: /\bnext floor\b|\bfloor (?:two|2|three|3|four|4)\b|\bfloor collapses?\b|\b(?:way down|stairs?|stairwells?)\b/i,
    say: () => `Each floor has a few stairwells, all of them a good way in and past somebody unpleasant, and there’s no coming back up. When every crawler in the dungeon is at a stairwell the floor closes a minute later and the next one starts for everybody. If time runs out and you’re not at one, you fall, and it costs you half your Health and gold. ${FLOORS[LAST_FLOOR].name} is as deep as it goes for now.` },
];
const BY_ID = new Map(RULES.map((r) => [r.id, r]));

/** Is this a question about how things work, or a claim about it, rather than something they do? */
const ASKING = /\?|^\s*(?:hey|so|wait|ok(?:ay)?|but|um|and)?[,\s]*(?:how|what|whats|what's|when|where|why|which|can|could|do|does|did|is|are|am|should|may|will|isn't|don't|doesn't|aren't|shouldn't)\b|\b(?:rules?|allowed|limits?|supposed to|slots?|max(?:imum)?|explain|tell me (?:how|about|why)|you can|i can|we can|i(?:'m| am) able|i have (?:ten|\d+)|there (?:are|is)|(?:my|a|own) (?:own |real |physical |actual )+(?:d ?20|dice|die))\b/i;

/** Which rules a player is asking about, most specific first; none if they're just playing. Two at most. */
export function rulesAsked(text) {
  const t = String(text || '');
  return ASKING.test(t) ? RULES.filter((r) => r.about.test(t)).map((r) => r.id).slice(0, 2) : [];
}

/** The rules behind these ids, in words. */
export const sayRules = (ids, facts = {}) => (ids || []).map((id) => BY_ID.get(id)?.say(facts)).filter(Boolean);

/** All of them, for the GM. */
export const allRules = (facts = {}) => [
  ...RULES.map((r) => r.say(facts)),
  `A crawler can send the GM one prompt every ${Math.round(AI_PROMPT_COOLDOWN_MS / 1000)} seconds.`,
];
