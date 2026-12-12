// Advice for the phones: whether an incoming attack is worth an Evade, and when to drink a potion.
// Pure, so it's tested. The phone gets words ("good odds", "this could drop you"), never the
// attack's Difficulty or the monster's damage dice: those stay with the GM.
//
// Why Evade isn't always right: it costs one of your two actions, and a bad miss makes things
// worse. Missing by 10+ (a Major Fail) adds the floor number to the damage and an injury; a
// natural 1 doubles the damage and gives a worse injury. Taking it never does either. Evading
// doesn't draw attacks either: the mobs picked their targets before you reacted.

import { avgDice } from './companions.js';

const DIE = 20;

/** Chances for d20 + mod against `difficulty`: { dodge, major, fumble } (0–1). */
export function evadeOdds(mod, difficulty, bigMargin = 10) {
  let dodge = 0; let major = 0; let fumble = 0;
  for (let roll = 1; roll <= DIE; roll += 1) {
    const total = roll + mod;
    if (roll === 1) fumble += 1;
    else if (roll === DIE || total >= difficulty) dodge += 1;
    else if (total - difficulty <= -bigMargin) major += 1;
  }
  return { dodge: dodge / DIE, major: major / DIE, fumble: fumble / DIE };
}

const oddsWords = (p) => (p >= 0.6 ? 'good odds' : p >= 0.35 ? 'about even odds' : 'a long shot');

/**
 * Should this crawler Evade an incoming attack? Returns { pick: 'evade'|'take', text }.
 * `evadeMod` is their Evade bonus (penalties included), `damage` the attack's damage dice, `area`
 * true for a blast (a good Evade halves it), `free` for a Disadvantaged attack (Evading costs
 * nothing), `hp` their health now, `floor` the floor number (a Major Fail's extra damage).
 */
export function evadeAdvice({ evadeMod = 0, difficulty, damage, area = false, free = false, hp, floor = 1, bigMargin = 10 }) {
  if (free) return { pick: 'evade', text: 'Free Evade: it costs no action, so always take it.' };
  if (!Number.isFinite(difficulty)) return { pick: 'take', text: '' };
  const { dodge, major, fumble } = evadeOdds(evadeMod, difficulty, bigMargin);
  const dmg = avgDice(damage || '') || 0;
  const words = oddsWords(dodge);
  if (dmg >= hp) return { pick: 'evade', text: `This could drop you. Evade: ${words}${area ? ', and a good one halves it' : ''}.` };
  // what an Evade saves on average, less what a bad miss adds
  const saved = dodge * (area ? dmg / 2 : dmg) - major * floor - fumble * dmg;
  if (saved >= 4 || saved >= hp * 0.15) return { pick: 'evade', text: `A big hit. Evading is worth your action (${words}${area ? '; a good one halves it' : ''}).` };
  return { pick: 'take', text: `A small hit for you. Taking it keeps your action for something better${dodge < 0.35 ? ', and dodging is a long shot' : ''}.` };
}

const HURT = 0.5;

/**
 * A heal worth suggesting on the phone's Play screen: when the crawler is at half health or less and carries
 * something that heals (a spell they have the mana for, or a potion). `inventory` items carry
 * { itemId, name, qty, heal: { manaCost } | null }. Returns { itemId, name } or null.
 */
export function healHint({ hp, maxHp, mana = 0, inventory = [] }) {
  if (!(maxHp > 0) || hp <= 0 || hp / maxHp > HURT) return null;
  const healers = inventory.filter((it) => it.heal && (it.qty ?? 1) > 0);
  const pick = healers.find((it) => it.heal.manaCost && it.heal.manaCost <= mana) || healers.find((it) => !it.heal.manaCost);
  return pick ? { itemId: pick.itemId, name: pick.name } : null;
}
