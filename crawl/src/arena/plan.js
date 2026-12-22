// What the arena should show, worked out from the world: who stands where, wearing and holding what, and
// what each roll looks like when it's acted out. Pure: no three.js, no DOM. The arena draws exactly this
// and decides nothing, so what you see is always what the rules did.
import { BASES, ELEMENTS } from '../kit/parts.js';
import { baseOf, buildOf, canEquip, slotFor, isWeaponBase } from '../kit/kit.js';
import { statusesOf } from '../world/foes.js';
import { monsterLook } from '../look.js';

export const hash = (s) => { let n = 2166136261; for (const c of String(s)) n = Math.imul(n ^ c.charCodeAt(0), 16777619); return n >>> 0; };

// ------------------------------------------------------------------ bodies
const ANIMALS = [
  ['goose', /\b(goose|geese|duck|swan|gull|pelican)\b/i],
  ['horse', /\b(horse|pony|donkey|mule|zebra)\b/i],
  ['turtle', /\b(turtle|tortoise|terrapin)\b/i],
  ['goat', /\b(goat|caprid|sheep|ram|llama|alpaca|deer|elk|cow|bull)\b/i],
  ['cat', /\b(cat|feline|kitten|tiger|lion|panther|lynx|tortoiseshell|persian)\b/i],
  ['dog', /\b(dog|canine|puppy|hound|wolf|wolves|fox|terrier|retriever|corgi|poodle|chihuahua)\b/i],
  ['bear', /\b(bear|panda|badger|boar|pig|hog)\b/i],
  ['rat', /\b(rat|mouse|mice|rodent|squirrel|ferret|weasel|hamster|rabbit|raccoon|possum|opossum)\b/i],
  ['bird', /\b(bird|parrot|chicken|rooster|crow|raven|owl|cockatiel|cockatoo|avian)\b/i],
  ['lizard', /\b(lizard|gecko|iguana|reptil\w*|snake|kobold|dragon|croc\w*|alligator)\b/i],
  ['bug', /\b(spiders?|bugs?|roach(es)?|cockroach(es)?|ants?|beetles?|crabs?|scorpions?|mantis|grubs?|insects?|centipedes?|scatterers?)\b/i],
];
const plural = (re) => new RegExp(re.source.replace(/\)\\b$/, ')(?:e?s)?\\b'), 'i');
const animalIn = (text) => ANIMALS.find(([, re]) => plural(re).test(text))?.[0] || null;
const UPRIGHT = /\b(enhanced|upright|bipedal|anthro\w*|\w*folk|\w*kin|\w*taur|were\w+|man|woman|primal)\b/i;

/** The body a crawler has, from their race: a "Feline" is a cat, an "Enhanced Goat" walks upright. */
export function crawlerBody(race) {
  const text = String(race || '');
  const a = animalIn(text);
  if (a) return UPRIGHT.test(text) && a !== 'bug' ? `${a}-folk` : a;
  if (/\bgoblin|gremlin|gnome\b/i.test(text)) return 'goblin';
  if (/\b(ape|gorilla|monkey|chimp\w*|orangutan)\b/i.test(text)) return 'ape';
  return 'human';
}
export function foeBody(mob) {
  const look = monsterLook(mob); const text = `${mob.name || ''}. ${mob.description || ''}`;
  if (look.body === 'goblin' || look.body === 'ape' || look.body === 'blob') return look.body;
  const a = animalIn(text);
  if (look.body === 'flyer') return a === 'bird' || a === 'goose' ? a : 'flyer';
  if (a) return UPRIGHT.test(text) && a !== 'bug' ? `${a}-folk` : a;
  return look.body === 'beast' ? 'rat' : 'human';
}

/** Choices a player makes about how their crawler looks. Everything else comes from what they wear. */
export const LOOKS = {
  skin: { Porcelain: '#efcbb0', Peach: '#dcae8c', Tan: '#bd9070', Brown: '#8d6a52', Dark: '#6e5344', Deep: '#574439' },
  hair: { Black: '#17131c', 'Dark brown': '#3a2216', Brown: '#7d4a24', Blonde: '#d9a344', Red: '#9c3318', Grey: '#a9a4a0', White: '#ece6da', Purple: '#7a3fb8', Teal: '#1f9a94', Pink: '#e4609f' },
  style: { Short: 'short', Long: 'long', Curly: 'curly', Bun: 'bun', Mohawk: 'mohawk', Bald: 'bald' },
  build: { Slim: 0.92, Average: 1, Broad: 1.12 },
  beard: { None: '', Stubble: 'stubble', Full: 'full' },
  fur: { Orange: '#d98a3c', Brown: '#8a5a30', Black: '#34303c', Grey: '#86848c', White: '#ece6da', Tan: '#c9a06a', Russet: '#9c4a24' },
  light: { Cream: '#f3d3a0', White: '#f4efe6', Black: '#34303c', Orange: '#d98a3c', Brown: '#7a4a26' },
};
/** Keep only real choices. Returns null when there's nothing left. */
export function cleanLook(raw) {
  const out = {};
  for (const [k, opts] of Object.entries(LOOKS)) if (raw && Object.hasOwn(opts, String(raw[k]))) out[k] = raw[k];
  return Object.keys(out).length ? out : null;
}
const pick = (k, saved, seed) => LOOKS[k][saved?.[k]] ?? Object.values(LOOKS[k])[seed % Object.keys(LOOKS[k]).length];
/** Races that change what somebody is made of. */
const HIDES = [[/^gravelback/i, '#8d8a86'], [/clockwork/i, '#b98f45'], [/^not quite dead/i, '#c3ccd6'], [/^lamplit/i, '#f0c27a']];
export function crawlerLook(c) {
  const s = hash(c.id || c.name); const l = c.look || {}; const animal = crawlerBody(c.race) !== 'human';
  const out = { skin: pick('skin', l, s), hair: pick('hair', l, (s >>> 4) % 6), style: pick('style', l, (s >>> 8) % 4), broad: LOOKS.build[l.build] ?? 1, beard: LOOKS.beard[l.beard] ?? '', shirt: /^#[0-9a-f]{6}$/i.test(c.avatarColor || '') ? c.avatarColor : null };
  const hide = HIDES.find(([re]) => re.test(c.race || ''))?.[1]; if (hide) out.skin = hide;
  if (animal) for (const k of ['fur', 'light']) { const v = LOOKS[k][l[k]]; if (v) out[k] = v; }
  return out;
}

// ------------------------------------------------------------------ gear
/**
 * Where each piece of equipped gear is drawn. The base decides, the same as in the rules: held things go in
 * a hand, a shield always on the off arm, everything else is worn on its own part of the body.
 */
export function gearOf(items) {
  const out = []; let main = false; let off = false;
  const held = items.filter((it) => it && canEquip(it) && slotFor(it) === 'hands').sort((a, b) => (baseOf(a).id === 'shield') - (baseOf(b).id === 'shield'));
  for (const it of held) {
    const b = baseOf(it); const build = buildOf(it);
    if (b.id === 'gloves') { out.push({ joint: 'worn', slot: 'hands', build }); continue; }
    if (b.id === 'shield') { if (!off) { off = true; out.push({ joint: 'hold2', slot: 'hands', build }); } continue; }
    if (!main) { main = true; const both = b.hands === 2; if (both) off = true; out.push({ joint: 'hold', slot: 'hands', both, build }); } else if (!off) { off = true; out.push({ joint: 'hold2', slot: 'hands', build }); }
  }
  for (const it of items) if (it && canEquip(it)) { const slot = slotFor(it); if (slot && slot !== 'hands') out.push({ joint: 'worn', slot, build: buildOf(it) }); }
  return out;
}
const shade = (hex) => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.5).toString(16).padStart(2, '0')).join('')}`;
const EXTRA_WEAR = { hat: 'Hat', crown: 'Crown', visor: 'Goggles', medals: 'Badge' };
/** What a monster wears: what its `look.wears` lists as [name, colour], or clothes in its own colour, plus its hat or crown. */
export function foeOutfit(mob, look, body) {
  const people = body === 'human' && !/\b(skeletons?|bones?)\b/i.test(mob.name || '');
  const given = Array.isArray(mob.look?.wears) ? mob.look.wears : people ? [['Shirt', look.cloth], ['Pants', shade(look.cloth)], ['Boots', '#3a2a22']] : [];
  const extras = body === 'human' || Array.isArray(mob.look?.extras) ? look.extras.filter((x) => EXTRA_WEAR[x]).map((x) => [EXTRA_WEAR[x], x === 'hat' ? shade(look.cloth) : null]) : [];
  return [...given, ...extras].map(([name, color]) => ({ name, kind: 'armor', equippable: true, ...(color ? { color } : {}) }));
}
/** The weapon a monster's attack is made with, if its name says one: "Rusty Shiv" is a knife, "Gnawing Bite" is teeth. */
export function foeWeapon(attackName) {
  const name = String(attackName || '');
  if (/\b(bite|biting|gnaw\w*|claws?|maul(ing|s)|slam|fists?|punch|kick|charge|spit|breath|gaze|sting|headbutt|stomp|tail)\b/i.test(name)) return null;
  // Attacks add a verb: "Cleaver Swing". Read up to the last word that names a weapon.
  const words = name.split(/\s+/);
  for (let i = words.length; i > 0; i -= 1) { const it = { name: words.slice(0, i).join(' '), kind: 'misc' }; const b = baseOf({ ...it, equippable: false }); if (isWeaponBase(b) && b.slot === 'hands') return { ...it, kind: 'weapon', equippable: true, base: b.id }; }
  return null;
}

// ------------------------------------------------------------------ acting it out
const ACT = { blade: 'swing', haft: 'swing', blunt: 'swing', pole: 'thrust', gun: 'shoot', bow: 'bow', thrown: 'throw', wand: 'cast', lash: 'swing', fist: 'punch', shield: 'swing', light: 'swing' };
/** How a weapon is used: swing, thrust, shoot, bow, throw, cast or punch. */
export function actFor(it, name = '', mana = 0) {
  if (it && it.kind !== 'spell' && !mana) { const b = baseOf(it); if (b.id === 'staff' || b.id === 'handle') return 'swing'; return ACT[b.family] || (b.slot === 'hands' ? 'swing' : 'punch'); }
  if (mana || it?.kind === 'spell' || /\b(missile|bolt|spell|magic|blast|ray|beam)\b/i.test(name)) return 'cast';
  return 'punch';
}
const elementOf = (t) => (ELEMENTS[String(t || '').toLowerCase()] ? String(t).toLowerCase() : null);
/** The things to act out for a roll, in order. `phase`: 'verdict' (what you did) or 'retaliation' (what they did back). */
export function beatsFor(ev, meId, { phase = 'verdict', item = null } = {}) {
  if (!ev) return [];
  if (phase === 'retaliation') {
    return (ev.retaliation || []).map((r) => {
      if (r.skipped) return { act: 'dazed', from: r.mobId, to: meId, dot: r.dot || 0 };
      if (r.felled) return { act: 'dot', to: r.mobId, dealt: r.dot || 0, kill: true };
      const w = foeWeapon(r.attackName);
      return { act: ev.duel ? actFor(item, r.attackName, r.mana) : w ? actFor(w) : 'lunge', from: r.mobId, to: meId, hit: !!r.hit, dealt: r.dealt || 0, blocked: r.dr || 0, dot: r.dot || 0, down: !!r.extracted, element: ev.duel ? elementOf(r.damageType) : null };
    });
  }
  if (ev.kind === 'attack') return [{ act: actFor(item, ev.weaponName, ev.mana), from: meId, to: ev.mobId, hit: !!ev.hit, crit: !!ev.crit, fumble: !!ev.fumble, dealt: ev.dealt || 0, kill: !!ev.killed, after: ev.mobHpAfter, element: elementOf(ev.damageType), status: ev.status || null }];
  if (ev.kind === 'stunt') return [{ act: 'stunt', from: meId, to: ev.mobId || null, hit: !!ev.hit, dealt: ev.dealt || 0, kill: !!ev.killed, after: ev.mobHpAfter, element: elementOf(ev.damageType), status: ev.status || null }];
  if (ev.kind === 'check') return [{ act: 'check', from: meId, hit: !!ev.hit }];
  if (ev.kind === 'guard') return [{ act: 'guard', from: meId }];
  if (ev.kind === 'flee') return [{ act: 'flee', from: meId }];
  return [];
}

// ------------------------------------------------------------------ the scene
const THEMES = [
  ['kitchen', /\b(food|kitchen|stall|cafe|diner|restaurant|bakery|bar|tavern)\b/i], ['books', /\b(book\w*|library|archive|office|school|study)\b/i],
  ['pipes', /\b(maintenance|pipes?|boiler|sewer|shaft|engine|factory|workshop|plant)\b/i], ['den', /\b(den|lair|nest|cave|cavern|burrow|warren|pit|baboons?)\b/i],
  ['grand', /\b(boss|arena|throne|temple|court|ballroom|theat\w+|casino|guild|saferoom|safe room|lounge)\b/i],
];
export const themeOf = (room) => room?.theme || THEMES.find(([, re]) => re.test(`${room?.title || ''} ${room?.kind || ''}`))?.[0] || THEMES.find(([, re]) => re.test(room?.subtitle || ''))?.[0] || 'hall';
const HERO_SPOTS = [[-0.95, 0.3], [-1.7, -0.6], [-1.85, 0.95], [-2.5, 0.0]];
const FOE_SPOTS = [[1.0, 0.2], [1.75, -0.65], [1.95, 0.9], [2.65, 0]];

/** Everyone and everything in the fight in this room, from the point of view of `me`. */
export function planFight({ me, crawlers = [], mobs = [], room = null, props = [], resolve }) {
  const person = (c, i, spots) => ({
    id: c.id, side: spots === FOE_SPOTS ? 'foe' : 'hero', name: c.name, me: c.id === me.id, body: crawlerBody(c.race), look: crawlerLook(c), seed: hash(c.id),
    gear: gearOf((c.inventory || []).filter((s) => s.equipped && (s.qty ?? 1) > 0).map((s) => resolve(s.itemId))),
    hp: c.hp, maxHp: c.maxHp, status: [], scale: 1, spot: spots[i], guard: !!c.combatGuard,
  });
  const heroes = [me, ...crawlers.filter((c) => c && c.id !== me.id)].slice(0, HERO_SPOTS.length).map((c, i) => person(c, i, HERO_SPOTS));
  const foes = mobs.filter((m) => !m.down && m.hp > 0).slice(0, FOE_SPOTS.length).map((m, i) => {
    if (m.crawler) return { ...person({ ...m.crawler, combatGuard: m.onGuard }, i, FOE_SPOTS), hp: m.hp, maxHp: m.maxHp }; // a duel: they look like themselves
    const look = monsterLook(m); const w = foeWeapon(m.attackName); const body = foeBody(m);
    return { id: m.id, side: 'foe', name: m.name, body, seed: hash(m.id || m.name),
      look: { ...look, foe: true, dyed: !!m.look?.fur, big: /\b(chopper|brute|boss|chief|captain|hulking|elite|giant|big)\b/i.test(m.name || ''), hair: '#2a1a14', style: 'short', bones: /\b(skeletons?|bones?|undead|zombies?|ghouls?)\b/i.test(m.name || '') },
      gear: gearOf([...(w ? [w] : []), ...foeOutfit(m, look, body)]), hp: m.hp, maxHp: m.maxHp, status: statusesOf(m), scale: Math.max(0.8, Math.min(body === 'human' ? 1.5 : 1.7, look.height / 1.5)), spot: FOE_SPOTS[i], guard: false };
  });
  return { theme: themeOf(room), title: room?.title || '', props: props.map((p) => p.prop), fighters: [...heroes, ...foes] };
}
/** What has to change for a figure to be sculpted again. */
export const figureKey = (f) => JSON.stringify([f.body, f.look, f.gear, f.scale]);
export { BASES };
