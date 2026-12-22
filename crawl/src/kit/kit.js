// What an item IS, and what can be done to it. Pure: no DOM.
//
// Every item is a base from parts.js ("shield", "handgun"), plus parts fixed to its mounts, an element, and
// perhaps another object strapped on. The base decides where it goes. That is settled here once, so nothing
// else in the game gets to guess, and a shield can't end up on a torso whatever a description says.

import { BASES, PARTS, ELEMENTS, WEAPON_FAMILIES, RANGED_FAMILIES, materialIn } from './parts.js';

const MATCHERS = Object.values(BASES).filter((b) => b.words).map((b) => [b.id, new RegExp(`\\b(?:${b.words})(?:e?s)?\\b`, 'g')]);
/** Only a name's own head counts: "Cloak of the Shield Bearer" is a cloak. */
const headOf = (name) => String(name || '').toLowerCase().split(/\s+(?:of|on|with|from|for|in)\s+|\(/)[0].trim();
const GEAR_KINDS = new Set(['weapon', 'armor', 'apparel']);

/** The base a name describes, or null. `strict`: the name has to END with it, so "Shield Polish" is no shield. */
function baseFromWords(text, strict) {
  const found = [];
  for (const [id, re] of MATCHERS) for (const m of text.matchAll(re)) found.push({ id, at: m.index, end: m.index + m[0].length });
  if (!found.length) return null;
  const garments = new Set(found.map((f) => BASES[f.id].slot).filter((s) => s === 'torso' || s === 'legs' || s === 'feet'));
  if (garments.size > 1 && /,|&|\band\b/.test(text)) return 'outfit'; // a whole outfit counts as legwear, so a jacket still goes over it
  const best = found.sort((a, b) => b.end - a.end || a.at - b.at)[0]; // last word wins, then the longer match
  return strict && !/^[\s\d.,!#ivx+-]*(?:mk\.?\s*\w+)?$/.test(text.slice(best.end)) ? null : best.id;
}

const known = new Map();
/** Which base an item is. An item made by the game carries it as `base`; anything else is read from its name. */
export function baseOf(it) {
  if (!it) return BASES.oddment;
  if (BASES[it.base]) return BASES[it.base];
  const key = `${it.kind}|${it.name}|${it.attack ? 1 : 0}|${it.equippable}`;
  if (!known.has(key)) {
    if (known.size > 4000) known.clear();
    known.set(key, findBase(it));
  }
  return BASES[known.get(key)];
}
function findBase(it) {
  if (it.kind === 'spell') return 'oddment';
  const weapon = it.kind === 'weapon' || !!it.attack;
  const gear = weapon || GEAR_KINDS.has(it.kind);
  const name = String(it.name || '').toLowerCase();
  const alias = /\(([^)]*)\)/.exec(name)?.[1] || '';
  if (it.kind === 'consumable') {
    // Things you use up are never gear, whatever they're shaped like: "Stick of Basic Dynamite".
    const words = name.split(/[^a-z]+/).filter(Boolean);
    for (let i = words.length; i > 0; i -= 1) { const id = baseFromWords(words.slice(0, i).join(' '), true); if (id && !BASES[id].slot) return id; }
    return 'oddment';
  }
  const fits = (id) => id && (!gear || (BASES[id].slot && !(it.kind === 'weapon' && BASES[id].family === 'jewel')));
  // Something said to be gear is gear: "Pretzel Rod" the weapon isn't food.
  const tries = [baseFromWords(headOf(name), !gear), baseFromWords(alias, true)];
  const hit = tries.find(fits);
  if (hit) return hit;
  if (gear) {
    // Any earlier word that does name gear, then a plain default for its kind.
    const words = headOf(name).split(/\s+/);
    for (let i = words.length - 1; i > 0; i -= 1) { const id = baseFromWords(words.slice(0, i).join(' '), false); if (fits(id)) return id; }
    if (weapon) return Number(it.attack?.range) >= 60 ? 'handgun' : /slash/i.test(it.attack?.type || '') ? 'sword' : /pierc/i.test(it.attack?.type || '') ? 'knife' : 'club';
    return 'vest';
  }
  return it.equippable === true ? 'trinket' : 'oddment';
}

export const isWeaponBase = (b) => WEAPON_FAMILIES.has(b.family);

/** The slot an item goes in, or null for things that are only carried. */
export function slotFor(it) {
  if (!it) return null;
  const b = baseOf(it);
  if (b.slot === 'hands') return 'hands'; // held is held, whoever says otherwise
  const said = String(it.slot || '').toLowerCase();
  if (it.kind === 'weapon' && b.id === 'gloves') return 'hands'; // a war gauntlet takes the hand
  if (b.slot && /\b(?:around|round|on) (?:the|your|its|their) neck\b/i.test(String(it.text || ''))) return 'accessories';
  // An author may say which part of the body something is worn on. They can't make clothing into a held thing.
  if (!it.custom && said && said !== 'hands' && ['head', 'torso', 'arms', 'legs', 'feet', 'accessories'].includes(said)) return said;
  return b.slot;
}

/** Can this be worn or held at all? */
export function canEquip(it) {
  if (!it || it.equippable === false || it.kind === 'consumable' || it.kind === 'spell' || it.kind === 'ammo') return false;
  if (GEAR_KINDS.has(it.kind) || it.attack) return true;
  return it.equippable === true ? !['bottle', 'food', 'ammo', 'bomb'].includes(baseOf(it).id) : false;
}

/** An item's build, for anything that draws it: base, parts, element, material, what's strapped on. */
export function buildOf(it) {
  const b = baseOf(it);
  const words = `${it?.name || ''}`;
  const element = ELEMENTS[it?.element] ? it.element
    : ELEMENTS[String(it?.attack?.type || '').toLowerCase()] ? String(it.attack.type).toLowerCase()
      : b.slot ? Object.keys(ELEMENTS).find((e) => new RegExp(`\\b(?:${ELEMENTS[e].words})\\b`, 'i').test(words)) || null : null;
  return { base: b.id, parts: partsOf(it), element, material: it?.material || materialIn(words) || materialIn(it?.text), color: it?.color || null, strapped: it?.strapped ? { ...it.strapped } : null, name: words };
}

const partsOf = (it) => (Array.isArray(it?.parts) ? it.parts.filter((p) => PARTS[p]) : []);

/** Which parts would go on this item. */
export function partsThatFit(it) {
  if (!canEquip(it)) return [];
  const b = baseOf(it);
  return Object.keys(PARTS).filter((p) => b.mounts.includes(PARTS[p].mount) && !(p === 'pole' && b.family === 'pole'));
}

const CAPS = { hit: 1, dmg: 1, dr: 1, evade: 1, open: 1, range: 20 };
/** Everything an item's parts add up to, held to one small bonus of each kind. */
export function partBonuses(it) {
  const out = { hit: 0, dmg: 0, dr: 0, evade: 0, open: 0, range: 0 };
  for (const p of partsOf(it)) for (const [k, v] of Object.entries(PARTS[p].gives)) out[k] = Math.min(CAPS[k], out[k] + v);
  if (it?.strapped?.dmg) out.dmg = Math.min(CAPS.dmg, out.dmg + 1);
  return out;
}

/** "Scope: +1 to hit", for item cards and the sheet. */
export function modLines(it) {
  const say = { hit: (n) => `+${n} to hit`, dmg: (n) => `+${n} damage`, dr: (n) => `DR ${n}`, evade: (n) => `+${n} Evade`, open: (n) => `+${n} to an Opening Shot`, range: (n) => `+${n} ft` };
  const lines = partsOf(it).map((p) => `${label(p)}${Object.entries(PARTS[p].gives).map(([k, n]) => `: ${say[k](n)}`).join('')}`);
  if (it?.strapped) lines.push(`${it.strapped.name} strapped on${it.strapped.dmg ? ': +1 damage' : ''}`);
  if (ELEMENTS[it?.element]) lines.push(`Deals ${it.element} damage`);
  return lines;
}
const LABELS = { griptape: 'Grip tape', longbarrel: 'Long barrel', bossspike: 'Shield spike', googlyeyes: 'Googly eyes' };
export const label = (p) => LABELS[p] || p[0].toUpperCase() + p.slice(1);
const an = (s) => `${/^[aeiou]/i.test(s) ? 'an' : 'a'} ${s}`;

/** A modified item's name, built from what it was: never "Scoped Scoped Handgun". */
function rename(it) {
  const adds = [it.element && ELEMENTS[it.element].adds, ...partsOf(it).map((p) => PARTS[p].adds)].filter(Boolean).slice(-2);
  return `${[...adds, it.plainName].join(' ')}${it.strapped ? ` with ${it.strapped.name}` : ''}`.slice(0, 60).trim();
}
const start = (it) => ({ ...it, base: baseOf(it).id, plainName: it.plainName || it.name, parts: partsOf(it), modded: true });

/** Fix a part to an item. One per mount: a new one replaces the old. Returns { ok, item, replaced } or { ok: false, error }. */
export function attach(it, part) {
  const p = PARTS[part];
  if (!p) return { ok: false, error: 'There is no such part.' };
  if (!partsThatFit(it).includes(part)) return { ok: false, error: `${an(label(part).toLowerCase())} won’t go on ${it?.name || 'that'}`.replace(/^./, (c) => c.toUpperCase()) };
  const out = start(it);
  if (out.parts.includes(part)) return { ok: false, error: `${it.name} already has that` };
  const replaced = out.parts.find((x) => PARTS[x].mount === p.mount) || null;
  out.parts = [...out.parts.filter((x) => x !== replaced), part];
  out.name = rename(out);
  return { ok: true, item: out, replaced };
}

/** Change what kind of damage a weapon does. */
export function imbue(it, element) {
  if (!ELEMENTS[element]) return { ok: false, error: 'There is no such element.' };
  if (!canEquip(it) || !isWeaponBase(baseOf(it))) return { ok: false, error: `${it?.name || 'That'} isn’t something you hit with` };
  if (it.element === element) return { ok: false, error: `${it.name} already does that` };
  const out = { ...start(it), element };
  out.name = rename(out);
  return { ok: true, item: out };
}

/** Strap one object to a held one. The second is used up. This is how "a toaster on a stick" works. */
export function strap(it, other) {
  if (!canEquip(it) || !baseOf(it).mounts.includes('lash')) return { ok: false, error: `Nothing can be strapped to ${it?.name || 'that'}` };
  if (it.strapped) return { ok: false, error: `${it.name} already has something strapped to it` };
  if (!other || other.kind === 'spell') return { ok: false, error: 'There’s nothing there to strap on' };
  const b = baseOf(other);
  if (b.hands === 2 && baseOf(it).hands !== 2) return { ok: false, error: `${other.name} is too big to strap to something held in one hand` };
  if (other.strapped) return { ok: false, error: `${other.name} is too unwieldy to strap on` };
  const out = { ...start(it), strapped: { base: b.id, name: String(other.plainName || other.name).slice(0, 28), dmg: isWeaponBase(b) } };
  out.name = rename(out);
  return { ok: true, item: out };
}

export const isRanged = (it) => RANGED_FAMILIES.has(baseOf(it).family);
