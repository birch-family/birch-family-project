// What a monster looks like in the fight arena (pure, no DOM): the body it's drawn with and its
// colours. A pack can say it outright with `look` on the monster:
//
//   "look": { "body": "ape", "skin": "#c98f6b", "fur": "#5b4a3a", "cloth": "#2a6b3c", "eyes": "#ffd23f",
//             "extras": ["visor", "club"] }
//
// Anything it leaves out is worked out from the monster's name and description ("a hulking
// brown ape…" → an ape with brown fur), so a monster with no `look` still gets a figure.
//
// Bodies: humanoid, goblin, ape, beast, blob, flyer. Extras: hat, visor, horns, club, sword,
// staff, bow, tail, crown, shirt (clothes on a furry body, in `cloth`), medals.

export const BODIES = ['humanoid', 'goblin', 'ape', 'beast', 'blob', 'flyer'];
export const EXTRAS = ['hat', 'visor', 'horns', 'club', 'sword', 'staff', 'bow', 'tail', 'crown', 'shirt', 'medals'];

const BODY_WORDS = [
  ['ape', /\b(ape|apes|gorillas?|baboons?|mandrills?|monkeys?|primates?|chimp\w*|orangutans?|yeti)\b/i],
  ['goblin', /\b(goblins?|imps?|gremlins?|kobolds?|gnomes?|hobgoblins?)\b/i],
  ['blob', /\b(slimes?|oozes?|blobs?|jell(y|ies)|puddings?|goo)\b/i],
  ['flyer', /\b(bats?|birds?|wings?|winged|flying|moths?|drones?|wasps?|bees?|crows?|harp(y|ies))\b/i],
  ['beast', /\b(rats?|dogs?|wolf|wolves|hounds?|boars?|beasts?|cats?|bears?|lizards?|spiders?|crabs?)\b/i],
  ['humanoid', /\b(man|men|woman|women|human|person|people|guards?|thugs?|soldiers?|crawlers?|bandits?|cultists?|zombies?|skeletons?)\b/i],
];

const COLOR_WORDS = {
  red: '#c0392b', crimson: '#a01c2c', orange: '#e07b24', yellow: '#e8c547', gold: '#d4a017', golden: '#d4a017',
  green: '#3f8f3a', olive: '#6b7a32', teal: '#1f8a8a', blue: '#2f5fbf', purple: '#7b3fb0', violet: '#7b3fb0', pink: '#e07aa8',
  brown: '#7a5233', tan: '#c49a6c', black: '#26222b', grey: '#7d7f86', gray: '#7d7f86', silver: '#b9bec7', white: '#e9e6df',
  salty: '#d9b87a', pretzel: '#b5763a',
};

const EXTRA_WORDS = [
  ['hat', /\b(hats?|caps?|helmets?|hood)\b/i],
  ['visor', /\b(visors?|goggles|sunglasses|shades)\b/i],
  ['horns', /\b(horns?|horned|antlers?)\b/i],
  ['club', /\b(clubs?|bats?|cudgels?|maces?|hammers?)\b/i],
  ['sword', /\b(swords?|blades?|knives|knife|daggers?|shivs?|axes?)\b/i],
  ['staff', /\b(staffs?|wands?|spells?|magic)\b/i],
  ['bow', /\b(bows?|arrows?|crossbows?)\b/i],
  ['tail', /\b(tails?)\b/i],
  ['crown', /\b(crowns?|kings?|queens?|royal)\b/i],
  ['shirt', /\b(shirts?|polos?|jackets?|button-up|uniforms?|vests?)\b/i],
  ['medals', /\b(medals?|badges?|stars)\b/i],
];

const SKIN = { humanoid: '#e0ac85', goblin: '#6fae4a', ape: '#c98f6b', beast: '#8a6a4a', blob: '#62c46a', flyer: '#5a4a6a' };
const FUR = { ape: '#5b4a3a', beast: '#6e5238', flyer: '#3b3046' };
const CLOTH = { humanoid: '#3b5b8f', goblin: '#7a4a2a', ape: '#2f4f3a' };

/** The first colour word in a piece of text, if any. */
function colorIn(text) {
  const m = String(text || '').toLowerCase().match(new RegExp(`\\b(${Object.keys(COLOR_WORDS).join('|')})\\b`));
  return m ? COLOR_WORDS[m[1]] : null;
}

const hex = (v) => (typeof v === 'string' && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(v) ? v : null);

/** How tall a monster stands, in grid cells, from its size ("Large (5)", "huge", a number). */
export function figureHeight(size) {
  const s = String(size ?? '').toLowerCase();
  if (/tiny/.test(s)) return 0.7;
  if (/small/.test(s)) return 1.05;
  if (/large/.test(s)) return 2.1;
  if (/huge/.test(s)) return 3;
  if (/gargantuan|colossal/.test(s)) return 3.8;
  return 1.5;
}

/**
 * @param {{ name?: string, description?: string, look?: object, size?: any, boss?: boolean }} def
 * @returns {{ body: string, skin: string, fur: string, cloth: string, eyes: string, extras: string[], height: number, boss: boolean }}
 */
export function monsterLook(def = {}) {
  const look = def.look && typeof def.look === 'object' ? def.look : {};
  const text = `${def.name || ''}. ${def.description || ''}`;
  const body = BODIES.includes(look.body) ? look.body : (BODY_WORDS.find(([, re]) => re.test(text)) || ['humanoid'])[0];
  const said = colorIn(def.description) || colorIn(def.name);
  const furry = body === 'ape' || body === 'beast' || body === 'flyer';
  const extras = Array.isArray(look.extras) ? look.extras.filter((x) => EXTRAS.includes(x)) : EXTRA_WORDS.filter(([, re]) => re.test(text)).map(([x]) => x);
  if (!Array.isArray(look.extras) && def.boss && !extras.includes('crown') && body !== 'blob') extras.push('crown');
  return {
    body,
    skin: hex(look.skin) || (!furry && said && body !== 'humanoid' ? said : SKIN[body]),
    fur: hex(look.fur) || (furry && said ? said : FUR[body] || '#5b4a3a'),
    cloth: hex(look.cloth) || (body === 'humanoid' && said ? said : CLOTH[body] || '#444'),
    eyes: hex(look.eyes) || (def.boss ? '#ff3b2f' : body === 'blob' ? '#15121c' : '#ffd23f'),
    extras,
    height: Number.isFinite(look.height) ? look.height : figureHeight(def.size) * (def.boss ? 1.25 : 1),
    boss: !!def.boss,
  };
}
