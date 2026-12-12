// An icon for every attack and skill, worked out from its name (and damage type), so the phones
// and the TV can tell a sword swing from a magic missile at a glance. Pure: no pack needs to list
// icons, though an attack or skill with its own `icon` keeps it.
//
// attackLook(attack) → { icon, kind }   kind drives the TV's hit animation: slash, smash, shot,
//                                       magic, blast, bite
// skillIcon(skill)   → an emoji

const ATTACKS = [
  [/magic|missile|spell|arcane|hex|curse/, '✨', 'magic'],
  [/lightning|shock|zap|thunder/, '⚡', 'magic'],
  [/fire|flame|torch|burn/, '🔥', 'magic'],
  [/frost|\bice\b|cold/, '❄️', 'magic'],
  [/dynamite|explosive|bomb|grenade|barrel|blast/, '💣', 'blast'],
  [/bow|arrow|crossbow/, '🏹', 'shot'],
  [/boomerang/, '🪃', 'shot'],
  [/shuriken|\bstar\b|\bdart|throw|sling|fling|salt/, '✴️', 'shot'],
  [/spear|trident|pike|lance/, '🔱', 'slash'],
  [/dagger|knife|shiv/, '🔪', 'slash'],
  [/sword|blade|saber|cutlass|slice|axe/, '🗡️', 'slash'],
  [/claw|scratch|talon/, '🐾', 'slash'],
  [/bite|chomp|fang|jaw/, '🦷', 'bite'],
  [/maul|hammer|club|mace|\bbat\b|iron|smash|crush|slam|stomp|\bram\b/, '🔨', 'smash'],
  [/unarmed|pugilism|punch|fist|soldier|brawl|kick/, '👊', 'smash'],
];
const TYPES = { fire: ['🔥', 'magic'], cold: ['❄️', 'magic'], lightning: ['⚡', 'magic'], poison: ['☠️', 'magic'], acid: ['🧪', 'magic'], piercing: ['🏹', 'shot'], slashing: ['🗡️', 'slash'], bludgeoning: ['🔨', 'smash'] };

export function attackLook(attack) {
  const name = String(attack?.name ?? attack ?? '').toLowerCase();
  if (attack?.icon) return { icon: attack.icon, kind: attack.kind || 'slash' };
  for (const [re, icon, kind] of ATTACKS) if (re.test(name)) return { icon, kind };
  const type = String(attack?.type || attack?.damageType || (/(fire|cold|lightning|poison|acid|piercing|slashing|bludgeoning)/.exec(String(attack?.effects || '').toLowerCase()) || [])[1] || '').toLowerCase();
  if (TYPES[type]) return { icon: TYPES[type][0], kind: TYPES[type][1] };
  return { icon: '⚔️', kind: 'slash' };
}

const SKILLS = [
  [/climb/, '🧗'], [/drive|driving/, '🚗'], [/pilot|chopper|fly/, '🚁'], [/intimidat|taunt/, '😠'],
  [/repair|engineer|fabricat|craft|tinker/, '🔧'], [/jump/, '🦘'], [/lockpick|lock/, '🔓'],
  [/value|apprais|barter|trade/, '💰'], [/explosive|dynamite|demolition/, '💣'], [/regenerat|heal|first aid|medic/, '🩹'],
  [/negotiat|persua|diplomac/, '🤝'], [/impression|charm|perform/, '😊'], [/decept|\blie|bluff|disguise/, '🎭'],
  [/detect lie|insight|sense motive/, '🕵️'], [/investigat|search/, '🔍'], [/percept|spot|notice|listen/, '👀'],
  [/run|sprint|athlet/, '🏃'], [/swim/, '🏊'], [/stealth|sneak|hide|shadow|ambush/, '🥷'],
  [/dodge|light on|acrobat|evade|tumble/, '💨'], [/second chance|luck/, '🍀'], [/endur|tough|resist/, '🛡️'],
  [/catch/, '🧤'], [/throw/, '🎯'], [/streetwise|city/, '🏙️'], [/bodyguard|protect|guard/, '🛡️'],
  [/strike|power|smash|crush|punch|pugil|unarmed|iron/, '👊'], [/torch|fire/, '🔥'], [/magic|missile|spell/, '✨'],
  [/bow|arrow/, '🏹'], [/dagger|knife/, '🔪'], [/sword|slice|blade/, '🗡️'], [/spear/, '🔱'], [/claw/, '🐾'],
  [/maul|hammer|club/, '🔨'], [/boomerang/, '🪃'], [/shuriken/, '✴️'], [/soldier|fight|combat/, '⚔️'],
];

export function skillIcon(skill) {
  if (skill?.icon) return skill.icon;
  const name = String(skill?.name ?? skill ?? '').toLowerCase();
  // the more specific names first: "detect lies" is not "lies", "first aid" is not "aid"
  if (/detect lie/.test(name)) return '🕵️';
  for (const [re, icon] of SKILLS) if (re.test(name)) return icon;
  return '🎲';
}

/** A stat's icon (for "Other" rolls that use a plain stat). */
export const STAT_ICON = { str: '💪', dex: '🤸', con: '❤️', int: '🧠', wis: '🦉', cha: '✨' };
