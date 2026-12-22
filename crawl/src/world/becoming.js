// Becoming somebody: the races and classes a crawler can choose from on Floor Three, and the stat points
// they've been saving. Pure: no DOM, no clock, no dice.
//
// What's on offer depends on what they've done. Each choice has `why(c)`, which looks at a crawler and says
// how strongly their story points at it and in what words, and `needs(c)` for the few that have to be earned.
// What a choice does is all in `fx`, and becomingOf() adds the two together for the engine to use (attacks and skills are handed over once, when they choose):
//   stats {str…}, hp, mana, evade, dr            added on
//   style { fists: { hit, dmg } }                better with one way of winning (fame.js STYLES), '*' for all
//   crit                                         the lowest face that counts as a natural 20
//   open                                         added to the Opening Shot
//   mend                                         health back whenever something goes down
//   bossDmg, pack { hit, evade }                 against bosses; with a party member in the room
//   gold, crowd, stunt, charge, heal, cut        multipliers and a discount
//   talk                                         added to the talking in a neighborhood's jobs
//   notToday                                     once an hour, 0 Health becomes 1 instead of a rescue
//   charts                                       walking into a neighborhood shows you all of it
//   attacks, skills                              given outright
import { statModFor } from '../rules.js';
import { STAT_KEYS } from '../pack.js';
import { crawlerBody } from '../arena/plan.js';
import { STYLES } from './fame.js';
import { savedPoints } from './levels.js';

const n = (v) => Number(v) || 0;
const deeds = (c, ...keys) => keys.reduce((sum, k) => sum + n(c.deeds?.[k]), 0);
const score = (c, k) => n(c.stats?.[k]?.enhanced ?? 4);
const ranks = (c, re) => (c.skills || []).filter((s) => re.test(s.name)).reduce((sum, s) => sum + n(s.rank), 0);
const known = (c, re) => (c.skills || []).filter((s) => re.test(s.name)).sort((a, b) => n(b.rank) - n(a.rank))[0]?.name;
/** The first of [strength, words] pairs that holds; the strongest wins. */
const best = (...pairs) => pairs.filter(([s]) => s > 0).sort((a, b) => b[0] - a[0])[0] || [0, ''];
const wins = (c, styles, what) => { const k = deeds(c, ...styles); return [Math.min(12, k), `You’ve won ${k} ${k === 1 ? 'fight' : 'fights'} ${what}.`]; };
const strongIn = (c, k, word) => [Math.max(0, score(c, k) - 4), `You’re ${word}.`];
const goodAt = (c, re) => { const r = ranks(c, re); return [r * 0.9, `You’ve put real work into ${known(c, re) || 'it'}.`]; };

const BEAST = { goat: 'Goat', cat: 'Cat', dog: 'Dog', rat: 'Rat', bird: 'Bird', goose: 'Goose', lizard: 'Lizard', bug: 'Bug' };
const beastOf = (c) => { const b = crawlerBody(c.wasRace || c.race); return BEAST[b] ? b : null; };
const plain = (c) => String(c.wasRace || c.race || 'Human').replace(/\s*[—–(].*$/, '').trim() || 'Human';

export const RACES = [
  { id: 'as-you-are', icon: '🙂', name: (c) => plain(c), tag: 'Exactly as you are', text: 'Quill looks for the form. There isn’t one. “Nobody ever picks it,” Quill says, and has to sit down for a minute.', always: true,
    perks: ['+6 stat points to spend however you like', 'The crowd has a soft spot for you: 15% more views'], fx: { points: 6, crowd: 1.15 }, why: () => [100, 'It’s got you this far.'] },
  { id: 'more-so', icon: '✨', name: (c) => `${plain(c)}, But More So`, tag: 'The same animal, turned up', text: 'You stay on all your own feet. There’s simply more of you, and better lighting.', needs: (c) => !!beastOf(c),
    perks: ['+3 CHA, +2 CON, +1 DEX', 'Small and hard to hit: +1 Evade', 'Biting, butting and scratching: +2 damage'], fx: { stats: { cha: 3, con: 2, dex: 1 }, evade: 1, style: { fists: { hit: 0, dmg: 2 } } }, why: () => [99, 'You were a very good one to begin with.'] },
  { id: 'upright', icon: '🎩', name: (c) => `${BEAST[beastOf(c)] || 'Beast'}-folk`, tag: 'You, on two legs', text: 'You stand up. It’s higher than you expected. You have opinions about shelves now.', needs: (c) => !!beastOf(c) && beastOf(c) !== 'bug',
    perks: ['+3 STR, +2 INT, +1 CON', 'Hands! +1 to hit with anything you hold'], fx: { stats: { str: 3, int: 2, con: 1 }, style: { blade: { hit: 1 }, haft: { hit: 1 }, blunt: { hit: 1 }, pole: { hit: 1 }, shot: { hit: 1 } } }, why: () => [98, 'You’ve been eyeing up door handles.'] },
  { id: 'gutter-catfolk', icon: '🐈', name: 'Gutter Cat-folk', tag: 'Quick, quiet, judging you', text: 'The city’s cats have been watching you since the balcony. They held a meeting. You’re in.',
    perks: ['+3 DEX, +1 CHA, −1 CON', 'You land on your feet: +1 Evade', 'Blades and bows: +1 to hit'], fx: { stats: { dex: 3, cha: 1, con: -1 }, evade: 1, style: { blade: { hit: 1 }, shot: { hit: 1 } } },
    why: (c) => best(wins(c, ['blade', 'shot'], 'with something sharp'), strongIn(c, 'dex', 'quick on your feet'), goodAt(c, /light on|stealth|acrobat|sneak|climb/i)) },
  { id: 'drain-lizardkin', icon: '🦎', name: 'Drain Lizard-kin', tag: 'It grows back', text: 'They live under the streets, and they’ve all lost something at some point, and they’ve all got it back.',
    perks: ['+3 CON, +1 STR, −1 CHA', 'Whenever something you’re fighting goes down, you get 4 Health back'], fx: { stats: { con: 3, str: 1, cha: -1 }, mend: 4 },
    why: (c) => best([n(c.rescues) * 2, `You’ve been carried out ${n(c.rescues) === 1 ? 'once' : `${n(c.rescues)} times`}, and you keep coming back.`], strongIn(c, 'con', 'hard to put down'), goodAt(c, /endurance|swim|drain/i)) },
  { id: 'bellringer', icon: '🦍', name: 'Bellringer Ape', tag: 'Large hands, larger heart', text: 'They ring the great bell at the college by punching it. It’s considered good manners to be impressed.',
    perks: ['+4 STR, +1 CON, −2 INT', 'Fists and blunt things: +2 damage'], fx: { stats: { str: 4, con: 1, int: -2 }, style: { fists: { dmg: 2 }, blunt: { dmg: 2 } } },
    why: (c) => best(wins(c, ['fists', 'blunt'], 'by hitting things until they stopped'), strongIn(c, 'str', 'stronger than the furniture'), goodAt(c, /unarmed|brawl|grapple|intimidat/i)) },
  { id: 'ink-gremlin', icon: '🖋️', name: 'Ink Gremlin', tag: 'Small, clever, stained', text: 'They live in the Registry’s inkwells, and correct things. You’ve been corrected. You’re three feet tall and everything’s suddenly very interesting.',
    perks: ['+4 INT, +1 DEX, −2 STR', '+3 Mana', 'Magic: +1 damage'], fx: { stats: { int: 4, dex: 1, str: -2 }, mana: 3, style: { magic: { dmg: 1 } } },
    why: (c) => best(wins(c, ['magic', 'gadget'], 'with magic and clever ideas'), strongIn(c, 'int', 'the smart one'), goodAt(c, /engineer|investigat|arcan|collector|magic|spell/i)) },
  { id: 'hour-owlkin', icon: '🦉', name: 'Hour Owl-kin', tag: 'Awake when it matters', text: 'You can turn your head all the way round. People will ask you to stop.',
    perks: ['+2 INT, +2 DEX', 'You see it coming: +2 to your Opening Shot', 'You know a place as soon as you walk into it: entering a neighborhood gives you its map'], fx: { stats: { int: 2, dex: 2 }, open: 2, charts: true },
    why: (c) => best([Math.max(0, (c.discovered || []).length - 12) / 6, `You’ve looked into ${(c.discovered || []).length} different places, and behind most of the furniture.`], goodAt(c, /perception|investigat|detect|lore/i)) },
  { id: 'gravelback', icon: '🗿', name: 'Gravelback', tag: 'Mostly weather-proof', text: 'Your skin goes grey and then goes quiet. You’re not made of stone. You’re made of something stone looks up to.',
    perks: ['+3 CON, −1 DEX', 'DR 2, all the time'], fx: { stats: { con: 3, dex: -1 }, dr: 2 },
    why: (c) => best(strongIn(c, 'con', 'very hard to hurt'), wins(c, ['haft', 'blunt'], 'the slow, certain way'), [(c.inventory || []).filter((s) => s.equipped).length >= 6 ? 4 : 0, 'You wear everything you own at once. This would save time.']) },
  { id: 'lamplit', icon: '🏮', name: 'Lamplit', tag: 'There’s a light on inside', text: 'Somebody lights you, very gently, somewhere behind the ribs. From now on, rooms are pleased when you come in.',
    perks: ['+3 CHA, +1 INT', 'People can’t look away: 25% more views', '+2 whenever a job comes down to talking'], fx: { stats: { cha: 3, int: 1 }, crowd: 1.25, talk: 2 },
    why: (c) => best(strongIn(c, 'cha', 'the one people look at'), wins(c, ['talk'], 'by talking'), goodAt(c, /persua|perform|impression|sing|charm/i), [n(c.fame?.followers) / 4000, 'A lot of people are already watching you.']) },
  { id: 'market-ratfolk', icon: '🐀', name: 'Market Rat-folk', tag: 'Everything has a price', text: 'Clever fingers, a coat with thirty pockets, and a cousin on every corner. Several of the cousins are real.',
    perks: ['+2 DEX, +2 CHA', 'Monsters drop half as much gold again', 'Shops charge you 10% less'], fx: { stats: { dex: 2, cha: 2 }, gold: 1.5, cut: 0.1 },
    why: (c) => best([n(c.gold) / 60, `You’re carrying ${n(c.gold)} Gold, and you know exactly how much it is.`], goodAt(c, /dumpster|scaveng|haggl|pick|sleight/i), [(c.searchedPois || []).length / 5, 'You’ve never walked past a drawer.']) },
  { id: 'loyal-houndfolk', icon: '🐕', name: 'Loyal Dog-folk', tag: 'Better together', text: 'You can smell which of your friends is lying about being fine.', needs: (c) => !!c.partyId,
    perks: ['+2 STR, +2 CON', 'With a party member in the room: +2 to hit and +2 Evade'], fx: { stats: { str: 2, con: 2 }, pack: { hit: 2, evade: 2 } }, why: () => [7, 'You didn’t come here alone, and you’re not leaving alone.'] },
  { id: 'secondhand-clockwork', icon: '⚙️', name: 'Secondhand Clockwork', tag: 'One careful owner', text: 'Brass, mostly. The key’s in your back. You can reach it yourself, if nobody’s looking.', needs: (c) => deeds(c, 'gadget') >= 1 || !!c.tinkered,
    perks: ['+2 INT, +2 CON', 'DR 1', 'Homemade gear: +1 to hit and +2 damage'], fx: { stats: { int: 2, con: 2 }, dr: 1, style: { gadget: { hit: 1, dmg: 2 } } }, why: () => [9, 'You’ve already started improving everything else you own.'] },
  { id: 'not-quite-dead', icon: '👻', name: 'Not Quite Dead', tag: 'Administrative error', text: 'According to the Registry, you died weeks ago. Quill offers to leave it like that. “There are advantages.”', needs: (c) => n(c.rescues) >= 3,
    perks: ['+2 INT, +2 CHA', 'Once an hour, a blow that should finish you leaves you on 1 Health, still standing'], fx: { stats: { int: 2, cha: 2 }, notToday: true }, why: (c) => [11, `You’ve nearly died ${n(c.rescues)} times. It’s starting to look like a hobby.`] },
];

const strike = (name, damage, stat, type, more = {}) => ({ name, rank: 3, hitStat: stat, dmgStat: stat, damage, baseDamage: damage, type, ...more });
export const CLASSES = [
  { id: 'understudy', icon: '🎭', name: 'Professional Understudy', tag: 'Ready to be anybody', text: 'You know everyone’s lines. You’re not the star, yet. You’ve been standing very close to the star, though, holding their sword.', always: true,
    perks: ['+1 to every stat', '+1 to hit with everything'], fx: { stats: { str: 1, int: 1, con: 1, dex: 1, cha: 1 }, style: { '*': { hit: 1 } } }, why: () => [1.5, 'You’ve tried a bit of everything.'] },
  { id: 'bouncer', icon: '🚪', name: 'Bouncer', tag: 'You’re not on the list', text: 'You decide who comes in. It’s nobody.',
    perks: ['+2 CON', 'Bare hands: +1 to hit, +4 damage', 'You learn Intimidate, Rank 3'], fx: { stats: { con: 2 }, style: { fists: { hit: 1, dmg: 4 } }, skills: [{ name: 'Intimidate', rank: 3, stat: 'str', type: 'CHA-Opposed' }] },
    why: (c) => best(wins(c, ['fists'], 'with your bare hands, or whatever you have instead'), goodAt(c, /unarmed|slice|stomp|bite|claw|intimidat/i)) },
  { id: 'percussionist', icon: '🥁', name: 'Percussionist', tag: 'Four-four time, on their head', text: 'You’ve always heard a rhythm in it. Now so do they.',
    perks: ['+1 STR, +1 CON', 'Blunt objects: +1 to hit, +3 damage', 'New attack: Drum Solo (thunder, 2 Mana)'], fx: { stats: { str: 1, con: 1 }, style: { blunt: { hit: 1, dmg: 3 } }, attacks: [strike('Drum Solo', '1d10', 'str', 'thunder', { mana: 2, range: 15 })] },
    why: (c) => best(wins(c, ['blunt'], 'with a blunt object'), goodAt(c, /club|blunt|bat|improvis/i)) },
  { id: 'duelist', icon: '🤺', name: 'Duelist of No Fixed Address', tag: 'En garde, wherever this is', text: 'You bow first. It’s not required. It’s just upsetting for them.',
    perks: ['+2 DEX', 'Blades: +2 damage', 'You land a critical hit on a 19 as well as a 20'], fx: { stats: { dex: 2 }, crit: 19, style: { blade: { dmg: 2 } } },
    why: (c) => best(wins(c, ['blade'], 'with a blade'), goodAt(c, /sword|blade|knife|dagger|slash/i), [n(c.duels?.won) * 3, 'You’ve beaten another crawler, fair and square.']) },
  { id: 'urban-lumberjack', icon: '🪓', name: 'Urban Lumberjack', tag: 'Everything’s a tree', text: 'There are no trees here. You’ve decided not to let that stop you.',
    perks: ['+2 STR', 'Axes and hammers: +4 damage'], fx: { stats: { str: 2 }, style: { haft: { dmg: 4 } } }, why: (c) => best(wins(c, ['haft'], 'with an axe or a hammer'), goodAt(c, /axe|hammer|maul/i)) },
  { id: 'crowd-controller', icon: '🔱', name: 'Crowd Controller', tag: 'Everyone stay back', text: 'Hi-vis on the inside. You’ve got a long stick, and a calm voice, and they can have either.',
    perks: ['+1 STR, +1 DEX', 'Long weapons: +1 to hit, +2 damage', 'They can’t get near you: +1 Evade'], fx: { stats: { str: 1, dex: 1 }, evade: 1, style: { pole: { hit: 1, dmg: 2 } } }, why: (c) => best(wins(c, ['pole'], 'from the far end of a stick'), goodAt(c, /spear|pole|staff|javelin/i)) },
  { id: 'chimney-sniper', icon: '🎯', name: 'Chimney Sniper', tag: 'They never look up', text: 'You find the highest thing in the room and stand on it, and wait, and hum.',
    perks: ['+2 DEX', 'From a distance: +1 to hit, +2 damage', '+2 to your Opening Shot'], fx: { stats: { dex: 2 }, open: 2, style: { shot: { hit: 1, dmg: 2 } } }, why: (c) => best(wins(c, ['shot'], 'from the far side of the room'), goodAt(c, /firearm|bow|sling|throw|shoot|dirt clod/i)) },
  { id: 'unlicensed-wizard', icon: '🧙', name: 'Unlicensed Wizard', tag: 'The hat is optional', text: 'The college has sent you a stern letter. It turned into a bird when you opened it. You didn’t do that. You’re *fairly* sure you didn’t do that.',
    perks: ['+2 INT, +4 Mana', 'Magic: +1 to hit, +2 damage', 'New spell: Unsettled Weather (lightning, 2 Mana)'], fx: { stats: { int: 2 }, mana: 4, style: { magic: { hit: 1, dmg: 2 } }, attacks: [strike('Unsettled Weather', '1d12', 'int', 'lightning', { mana: 2, range: 60 })] },
    why: (c) => best(wins(c, ['magic'], 'with magic'), goodAt(c, /soul|spell|magic|arcan|heal/i), [score(c, 'int') >= 6 ? 4 : 0, 'You read the instructions. All of them. On purpose.']) },
  { id: 'fire-inspector', icon: '🧯', name: 'Fire Inspector', tag: 'This building would burn beautifully', text: 'You carry a clipboard. The clipboard is on fire.',
    perks: ['+1 INT, +1 CON', 'Burning, freezing and the rest: +1 to hit, +3 damage', 'New attack: Controlled Burn (fire, 2 Mana)'], fx: { stats: { int: 1, con: 1 }, style: { element: { hit: 1, dmg: 3 } }, attacks: [strike('Controlled Burn', '1d10', 'int', 'fire', { mana: 2, range: 20 })] },
    why: (c) => wins(c, ['element'], 'by setting something off') },
  { id: 'stunt-performer', icon: '🎬', name: 'Stunt Performer', tag: 'Do try this at home', text: 'The chandelier is not a light. The chandelier is an *opportunity*.',
    perks: ['+1 DEX, +2 CHA', 'Wild ideas that hurt a monster hurt it half as much again', '15% more views'], fx: { stats: { dex: 1, cha: 2 }, stunt: 1.5, crowd: 1.15 },
    why: (c) => best(wins(c, ['stunt'], 'with an idea nobody should have had'), [(c.moments || []).length * 1.2, 'The Dungeon AI keeps telling people about the things you’ve tried.']) },
  { id: 'shop-steward', icon: '📣', name: 'Shop Steward', tag: 'Let’s sit down and talk about this', text: 'You represent the workers. Which workers? They’re not sure either. But they feel represented.',
    perks: ['+3 CHA', '+3 whenever a job comes down to talking', 'Shops charge you 15% less', 'You learn Persuasion, Rank 3'], fx: { stats: { cha: 3 }, talk: 3, cut: 0.15, skills: [{ name: 'Persuasion', rank: 3, stat: 'cha', type: 'INT-Opposed' }] },
    why: (c) => best([Math.min(12, deeds(c, 'talk')), `You’ve settled ${deeds(c, 'talk')} ${deeds(c, 'talk') === 1 ? 'argument' : 'arguments'} without hitting anybody.`], goodAt(c, /persua|impression|negoti|detect lies|tactic/i), [Object.values(c.jobs || {}).filter((j) => j?.way && j.talked).length * 3, 'You’ve talked your way out of more than one job.']) },
  { id: 'heckler', icon: '🎤', name: 'Heckler', tag: 'Oh, *that’s* what you’re wearing', text: 'You can’t help it. It’s a gift. Nobody asked for it, and you brought enough for everyone.',
    perks: ['+2 CHA', 'New attack: Cutting Remark (psychic, no Mana). It uses CHA and works from 60 ft away', '10% more views'], fx: { stats: { cha: 2 }, crowd: 1.1, attacks: [strike('Cutting Remark', '1d10', 'cha', 'psychic', { range: 60 })] },
    why: (c) => best(strongIn(c, 'cha', 'impossible to ignore'), goodAt(c, /perform|sing|impression|insult|joke/i), [(c.memory || []).length * 0.6, 'The Dungeon AI has a list of the things you’ve said.']) },
  { id: 'backyard-engineer', icon: '🔧', name: 'Backyard Engineer', tag: 'It’s supposed to make that noise', text: 'You’ve got a shed. You don’t know where the shed is. It follows you.',
    perks: ['+2 INT', 'Homemade gear: +1 to hit, +3 damage', 'Bombs and other one-use inventions hit half as hard again'], fx: { stats: { int: 2 }, charge: 1.5, style: { gadget: { hit: 1, dmg: 3 } } },
    why: (c) => best(wins(c, ['gadget'], 'with something you made yourself'), goodAt(c, /engineer|craft|tinker|repair|mechanic/i), [c.tinkered ? 6 : 0, 'You can’t leave a thing alone until it’s two things.']) },
  { id: 'field-medic', icon: '⛑️', name: 'Field Medic', tag: 'Hold still', text: 'You learned from a poster in a waiting room. It was a very good poster.',
    perks: ['+2 CON, +3 Mana', 'Potions and healing magic give you half as much again', 'Whenever something you’re fighting goes down, you get 3 Health back'], fx: { stats: { con: 2 }, mana: 3, heal: 1.5, mend: 3 },
    why: (c) => best(goodAt(c, /heal|medic|first aid|endurance/i), [n(c.rescues) * 1.5, 'You’ve seen the inside of a rescue often enough to have notes.']) },
  { id: 'regicide', icon: '👑', name: 'Regicide (Hobbyist)', tag: 'Nothing personal', text: 'It isn’t a career. It’s more that you keep meeting kings.', needs: (c) => (c.bossLog || []).length >= 5,
    perks: ['+1 STR, +1 DEX, +1 INT', 'Against any boss: +2 to hit, +5 damage'], fx: { stats: { str: 1, dex: 1, int: 1 }, bossDmg: 5, bossHit: 2 }, why: (c) => [10, `You’ve beaten ${(c.bossLog || []).length} bosses. They talk about you.`] },
];
const RACE_BY_ID = new Map(RACES.map((r) => [r.id, r])); const CLASS_BY_ID = new Map(CLASSES.map((r) => [r.id, r]));
export const BECOME_FROM_FLOOR = 3;
/** Where the forms are. */
export const REGISTRY_ROOM = 'registry-hall';

const shown = (x, c) => ({ id: x.id, icon: x.icon, name: typeof x.name === 'function' ? x.name(c) : x.name, tag: x.tag, text: x.text, perks: x.perks, why: x.why(c)[1], earned: !!x.needs && !x.always });
/** The choices for one crawler, best fit first: { races, classes }. Always the same for the same story. */
export function offersFor(c, { races = 6, classes = 5 } = {}) {
  const pick = (list, k) => {
    const open = list.filter((x) => !x.needs || x.needs(c)); const fit = new Map(open.map((x) => [x.id, x.why(c)[0]]));
    const sorted = [...open].sort((a, b) => fit.get(b.id) - fit.get(a.id) || list.indexOf(a) - list.indexOf(b));
    const must = sorted.filter((x) => x.always); const rest = sorted.filter((x) => !x.always).slice(0, k - must.length);
    return sorted.filter((x) => must.includes(x) || rest.includes(x)).map((x) => shown(x, c));
  };
  return { races: pick(RACES, races), classes: pick(CLASSES, classes) };
}
export const hasBecome = (c) => !!(c?.raceId && c?.classId);

const MERGE_ADD = ['hp', 'mana', 'evade', 'dr', 'open', 'mend', 'bossDmg', 'bossHit', 'talk', 'cut', 'points'];
const MERGE_TIMES = ['gold', 'crowd', 'stunt', 'charge', 'heal'];
/** Everything a crawler's race, class and spent points do for them, added up. */
export function becomingOf(c) {
  const out = { stats: Object.fromEntries(STAT_KEYS.map((k) => [k, n(c?.spent?.[k])])), style: {}, attacks: [], skills: [], pack: null, crit: 20, notToday: false, charts: false };
  for (const k of MERGE_ADD) out[k] = 0;
  for (const k of MERGE_TIMES) out[k] = 1;
  for (const x of [RACE_BY_ID.get(c?.raceId), CLASS_BY_ID.get(c?.classId)]) {
    const fx = x?.fx; if (!fx) continue;
    for (const k of STAT_KEYS) out.stats[k] += n(fx.stats?.[k]);
    for (const k of MERGE_ADD) out[k] += n(fx[k]);
    for (const k of MERGE_TIMES) if (fx[k]) out[k] *= fx[k];
    for (const [s, v] of Object.entries(fx.style || {})) { const was = out.style[s] || { hit: 0, dmg: 0 }; out.style[s] = { hit: was.hit + n(v.hit), dmg: was.dmg + n(v.dmg) }; }
    out.attacks.push(...(fx.attacks || [])); out.skills.push(...(fx.skills || []));
    if (fx.pack) out.pack = fx.pack;
    if (fx.crit) out.crit = Math.min(out.crit, fx.crit);
    out.notToday ||= !!fx.notToday; out.charts ||= !!fx.charts;
  }
  return out;
}
/** What being this good at a style adds to an attack: { hit, dmg }. */
export const edgeWith = (fx, style) => ({ hit: n(fx.style[style]?.hit) + n(fx.style['*']?.hit), dmg: n(fx.style[style]?.dmg) + n(fx.style['*']?.dmg) });

/** Each point of Constitution is worth this much Health, on top of what the modifier gives. */
export const HP_PER_CON = 2;
const MOD_TABLE_FLOOR = 0;
export const modOf = (value) => statModFor(value) ?? MOD_TABLE_FLOOR;

/** Points a crawler has to spend, once they've chosen who to be. */
const spentSoFar = (c) => STAT_KEYS.reduce((sum, k) => sum + n(c?.spent?.[k]), 0);
export const pointsLeft = (c) => (hasBecome(c) ? Math.max(0, savedPoints(c) + becomingOf(c).points - spentSoFar(c)) : savedPoints(c));

/** For the player: what one more point in a stat gets them. `value` is the stat now. */
export function nextStep(value, stat) {
  const now = modOf(value); let at = value + 1; while (modOf(at) === now && at < value + 60) at += 1;
  return { mod: now, nextAt: at, away: at - value, gives: { str: 'hit and hurt more up close', int: '+1 Mana a point; magic hits harder', con: `+${HP_PER_CON} Health a point, and +10 at the next step`, dex: 'dodge more, and hit more with quick weapons', cha: 'win people over; the crowd grows' }[stat] };
}
export const styleWord = (k) => STYLES[k]?.[1] || k;
