// The parts list: every kind of thing a crawler can hold or wear, and everything that can be done to it.
// Pure data. The rules (gear.js), the AI Game Master's choices (world/state.js) and the 3D models
// (arena/models.js) all read this one list, so they can't disagree about what an item is.
//
// To add a kind of item: add a row to BASES and a model with the same name in arena/models.js. The tests
// fail until both are there.

/** Where things go. "hands" is held; the rest is worn. No slot: carried, never equipped. */
export const SLOTS = ['head', 'torso', 'arms', 'hands', 'legs', 'feet', 'accessories'];

// id: [slot, hands, family, words that name it, mounts]
// Families share mounts and an attack animation. `words` are regex alternatives, whole words, plurals allowed.
const HELD = {
  // blades
  knife: [1, 'blade', 'knife|knives|dagger|shiv|dirk|stiletto|scalpel|razor|letter opener|box ?cutter|switchblade|kunai|sai'],
  sword: [1, 'blade', 'sword|longsword|shortsword|broadsword|katana|rapier|sab(?:er|re)|scimitar|cutlass|blade|falchion|gladius'],
  greatsword: [2, 'blade', 'great ?sword|claymore|zweihander'],
  machete: [1, 'blade', 'machete|cleaver|chopper|kukri|sickle'],
  // heads on handles
  axe: [1, 'haft', 'axe|ax|hatchet|tomahawk|pickaxe|pick'],
  greataxe: [2, 'haft', 'great ?axe|battle ?axe'],
  hammer: [1, 'haft', 'hammer|mallet|gavel|mace|flail|morningstar|meat tenderi[sz]er|tamper'],
  maul: [2, 'haft', 'maul|sledge ?hammer|war ?hammer|great ?hammer|great ?club'],
  // blunt things
  bat: [1, 'blunt', 'bat|baseball bat|cricket bat|paddle|foam finger'],
  club: [1, 'blunt', 'club|cudgel|baton|nightstick|truncheon|bludgeon|blackjack|rolling pin|table leg|chair leg|branch|bone|femur'],
  pipe: [1, 'blunt', 'pipe|tire iron|tyre iron|crowbar|wrench|spanner|rebar|poker|pry ?bar|lug wrench'],
  golfclub: [1, 'blunt', 'putter|golf club|driver|nine iron|cane|umbrella|walking stick'],
  pan: [1, 'blunt', 'pan|skillet|frying pan|wok|mug|toaster|brick|rock|bottle opener|stapler|trophy'],
  // long things
  spear: [2, 'pole', 'spear|pike|halberd|glaive|polearm|trident|lance|pitchfork|harpoon'],
  staff: [2, 'pole', 'staff|quarterstaff|bo|broom(?:stick)?|mop|rake|shovel|spade|oar|pool cue|stick'],
  javelin: [1, 'pole', 'javelin|dart'],
  handle: [1, 'blunt', 'handle|rod|dowel'],
  wand: [1, 'wand', 'wand|scepter|sceptre'],
  // shooting
  handgun: [1, 'gun', 'handgun|pistol|revolver|sidearm|gun|blaster|nail gun|flare gun|smg'],
  rifle: [2, 'gun', 'rifle|carbine|musket|(?:sub)?machine ?gun|minigun|launcher|bazooka|railgun|flamethrower|super soaker'],
  shotgun: [2, 'gun', 'shotgun|blunderbuss|sawn[- ]off|sawed[- ]off'],
  crossbow: [2, 'gun', 'crossbow'],
  handcrossbow: [1, 'gun', 'hand crossbow'],
  bow: [2, 'bow', 'bow|longbow|shortbow'],
  slingshot: [2, 'bow', 'slingshot|sling|catapult'],
  // throwing, swinging, wearing on a fist
  shuriken: [1, 'thrown', 'shuriken|throwing star|playing cards?|cards|boomerang|chakram|frisbee|discus'],
  whip: [1, 'lash', 'whip|chain|lash|nunchuck|nunchaku|yo-?yo|lasso'],
  knuckles: [1, 'fist', 'knuckles?|knuckle ?dusters?|claws?|war gauntlets?|power fists?|katar'],
  chainsaw: [2, 'blade', 'chainsaw|circular saw|saw'],
  // held, not swung
  shield: [1, 'shield', 'shield|buckler|targe|aegis|trash can lid|bin lid|pot lid|riot shield|manhole cover'],
  lantern: [1, 'light', 'lantern|torch|flashlight|glow ?stick|candelabra'],
};
const WORN = {
  helmet: ['head', 'plate', 'helmet|helm|skullcap|hard ?hat|bucket|visor'],
  hat: ['head', 'cloth', 'hat|cap|beanie|hood|fedora|sombrero|beret|wig'],
  crown: ['head', 'jewel', 'crown|circlet|tiara|halo|headband|laurel'],
  mask: ['head', 'cloth', 'mask|glasses|sunglasses|snorkel|balaclava'],
  bandana: ['head', 'cloth', 'bandana'],
  shirt: ['torso', 'cloth', 'shirt|t-shirt|tee|sweater|scrubs|pajamas|pyjamas|fatigues|clothes|clothing|jersey|blouse|tank top'],
  jacket: ['torso', 'cloth', 'jacket|coat|hoodie|tracksuit|track suit|suit|overalls|blazer|parka|jumpsuit'],
  vest: ['torso', 'plate', 'vest|armou?r|breastplate|chestplate|mail|chainmail|hauberk|cuirass|plate mail'],
  robe: ['torso', 'cloth', 'robe|tunic|dress|gown|apron|poncho|kimono|toga|bathrobe'],
  gloves: ['arms', 'plate', 'glove|gauntlet|bracer|vambrace|mitten|sleeve|handwrap|oven mitt'],
  pants: ['legs', 'cloth', 'pants|jeans|trousers|shorts|leggings|sweatpants|slacks'],
  boxers: ['legs', 'cloth', 'boxers|boxer shorts|briefs|underwear|swim trunks'],
  skirt: ['legs', 'cloth', 'skirt|kilt|loincloth'],
  greaves: ['legs', 'plate', 'greaves|leg plates?'],
  outfit: ['legs', 'cloth', 'outfit'],
  boots: ['feet', 'plate', 'boot|shoe|sneaker|clog|heels'],
  sandals: ['feet', 'cloth', 'sandal|slipper|croc|sock|flip[- ]?flop'],
  cape: ['accessories', 'cloth', 'cape|cloak|mantle|shawl'],
  scarf: ['accessories', 'cloth', 'scarf|sash|tie|lei|feather boa'],
  belt: ['accessories', 'cloth', 'belt|bandolier|utility belt|fanny pack'],
  ring: ['accessories', 'jewel', 'ring|toe ring|earring|nose ring'],
  necklace: ['accessories', 'jewel', 'necklace|amulet|talisman|pendant|locket|medal|medallion|dog tag|nametag|name tag|charm|choker'],
  collar: ['accessories', 'cloth', 'collar|harness|crupper|bell|ribbon|leash'],
  bracelet: ['accessories', 'jewel', 'bracelet|bangle|watch|wristband'],
  badge: ['accessories', 'jewel', 'pin|brooch|badge|patch|button|tattoo|sticker'],
  goggles: ['accessories', 'plate', 'goggles|monocle|eyepatch'],
  kneepads: ['accessories', 'plate', 'kneepad|knee pad|elbow pad|shoulder pad|pauldron|spaulder|shin ?guard'],
  quiver: ['accessories', 'cloth', 'quiver'],
  pack: ['accessories', 'cloth', 'backpack|pouch|satchel|messenger bag|purse'],
};
/** Carried, never worn or wielded. These words also stop a name being mistaken for gear: a bottle-cap STASH. */
const CARRIED = {
  bottle: ['potion|elixir|vial|flask|bottle|soda|smoothie|brew|tonic|drink|polish|oil|glue|paint|perfume|acid flask'],
  food: ['food|sandwich|biscuits?|bar|treats?|pretzel|rations?|jerky|peanut butter|snack|meal|salt'],
  ammo: ['ammo|ammunition|arrows?|bolts?|bullets?|shells?|pebbles?|rounds?|magazine|clip'],
  bomb: ['bomb|grenade|dynamite|explosives?|firecracker|molotov|lure'],
  paper: ['scroll|book|tome|map|note|letter|coupon|card|libretto|poster|page|manual|gift card|contract'],
  pile: ['stash|pile|coins?|gold|junk|scrap|parts|pack|bag|baggie|box|kit|crate|bandages?|tape|bundle|collection|set|cigarettes|condoms'],
  gadget: ['phone|charger|player|headphones|radio|lighter|magnifying glass|brush|whistle|duck call|toy|minifigure|key|lock|compass|camera|rope|lead|glass|motorcycle'],
};

const MOUNTS = {
  blade: ['edge', 'grip'], haft: ['head', 'grip'], blunt: ['head', 'grip'], pole: ['head', 'grip'], wand: ['head', 'grip'],
  gun: ['sight', 'muzzle', 'grip'], bow: ['sight', 'grip'], thrown: ['edge'], lash: ['head', 'grip'], fist: ['edge', 'plate'],
  shield: ['face', 'grip'], light: ['grip'], plate: ['plate'], cloth: ['lining'], jewel: [],
};
const row = (id, slot, hands, family, words) => [id, { id, slot, hands, family, words, mounts: [...(MOUNTS[family] || []), 'charm', ...(slot === 'hands' ? ['lash'] : [])] }];

export const BASES = Object.fromEntries([
  ...Object.entries(HELD).map(([id, [hands, family, words]]) => row(id, 'hands', hands, family, words)),
  ...Object.entries(WORN).map(([id, [slot, family, words]]) => row(id, slot, 0, family, words)),
  ...Object.entries(CARRIED).map(([id, [words]]) => [id, { id, slot: null, hands: 0, family: 'carried', words, mounts: [] }]),
  ['trinket', { id: 'trinket', slot: 'accessories', hands: 0, family: 'jewel', words: '', mounts: ['charm'] }],
  ['oddment', { id: 'oddment', slot: null, hands: 0, family: 'carried', words: '', mounts: [] }],
]);
/** What the AI GM may call a new item. */
export const GEAR_BASES = Object.values(BASES).filter((b) => b.slot).map((b) => b.id);
/** Families you hit or shoot with. */
export const WEAPON_FAMILIES = new Set(['blade', 'haft', 'blunt', 'pole', 'wand', 'gun', 'bow', 'thrown', 'lash', 'fist']);
export const RANGED_FAMILIES = new Set(['gun', 'bow']);

/**
 * Things that can be fixed to an item: the mount each one needs, what it does, and the word it adds to the
 * name. One part per mount. `gives` is the whole benefit; nothing in a description can add to it.
 */
export const PARTS = {
  scope: { mount: 'sight', gives: { hit: 1 }, adds: 'Scoped' },
  laser: { mount: 'sight', gives: { hit: 1 }, adds: 'Laser-Sighted' },
  lamp: { mount: 'sight', gives: {}, adds: 'Lamp-Lit' },
  bayonet: { mount: 'muzzle', gives: { dmg: 1 }, adds: 'Bayoneted' },
  suppressor: { mount: 'muzzle', gives: { open: 1 }, adds: 'Silenced' },
  longbarrel: { mount: 'muzzle', gives: { range: 20 }, adds: 'Long-Barreled' },
  spikes: { mount: 'head', gives: { dmg: 1 }, adds: 'Spiked' },
  nails: { mount: 'head', gives: { dmg: 1 }, adds: 'Nail-Studded' },
  blades: { mount: 'head', gives: { dmg: 1 }, adds: 'Bladed' },
  weight: { mount: 'head', gives: { dmg: 1 }, adds: 'Weighted' },
  serration: { mount: 'edge', gives: { dmg: 1 }, adds: 'Serrated' },
  barbs: { mount: 'edge', gives: { dmg: 1 }, adds: 'Barbed' },
  griptape: { mount: 'grip', gives: { hit: 1 }, adds: 'Taped' },
  chain: { mount: 'grip', gives: { range: 15 }, adds: 'Chained' },
  pole: { mount: 'grip', gives: { range: 10 }, adds: 'Pole-Mounted' },
  bossspike: { mount: 'face', gives: { dr: 1 }, adds: 'Spike-Faced' },
  mirror: { mount: 'face', gives: { evade: 1 }, adds: 'Mirrored' },
  plating: { mount: 'plate', gives: { dr: 1 }, adds: 'Plated' },
  studs: { mount: 'plate', gives: { dr: 1 }, adds: 'Studded' },
  padding: { mount: 'lining', gives: { dr: 1 }, adds: 'Padded' },
  camo: { mount: 'lining', gives: { evade: 1 }, adds: 'Camouflaged' },
  googlyeyes: { mount: 'charm', gives: {}, adds: 'Googly-Eyed' },
  ribbon: { mount: 'charm', gives: {}, adds: 'Beribboned' },
  skull: { mount: 'charm', gives: {}, adds: 'Skull-Crowned' },
  feathers: { mount: 'charm', gives: {}, adds: 'Feathered' },
  bells: { mount: 'charm', gives: {}, adds: 'Jingling' },
};

/**
 * What a hit can leave a monster with. `turns` counts the monster's own turns. `hit` and `evade` change its
 * numbers, `dot` is damage at the start of its turn, `skip` loses the turn.
 */
export const STATUSES = {
  burning: { icon: '🔥', label: 'Burning', turns: 3, dot: 1 },
  poisoned: { icon: '☠️', label: 'Poisoned', turns: 4, dot: 1 },
  corroded: { icon: '🧪', label: 'Corroded', turns: 2, dot: 1, evade: -1 },
  chilled: { icon: '❄️', label: 'Chilled', turns: 2, hit: -2 },
  stunned: { icon: '💫', label: 'Stunned', turns: 1, skip: true },
  prone: { icon: '⤵️', label: 'Knocked down', turns: 1, evade: -2, hit: -2 },
  blinded: { icon: '🙈', label: 'Blinded', turns: 2, hit: -4 },
  stuck: { icon: '🕸️', label: 'Stuck', turns: 2, evade: -2 },
};

/** Damage a weapon can be changed to. A strong hit with one leaves its status behind. */
export const ELEMENTS = {
  fire: { adds: 'Burning', status: 'burning', color: '#ff7a1a', words: 'fire|flam(?:e|ing)|fiery|burning|blazing|molten|ember' },
  cold: { adds: 'Frozen', status: 'chilled', color: '#7fe3ff', words: 'ice|icy|frost|frozen|cold|chill(?:ed|ing)?|glacial' },
  lightning: { adds: 'Electrified', status: 'stunned', critOnly: true, color: '#c9b6ff', words: 'lightning|shock(?:ing)?|electric|electrified|thunder|taser|storm' },
  acid: { adds: 'Acid-Dipped', status: 'corroded', color: '#b6f03c', words: 'acid|acidic|corrosive|caustic' },
  poison: { adds: 'Poisoned', status: 'poisoned', color: '#5fd35a', words: 'poison(?:ed|ous)?|venom(?:ous)?|toxic' },
  psychic: { adds: 'Whispering', status: 'blinded', color: '#ff6ad5', words: 'psychic|mind|whispering|haunted' },
  force: { adds: 'Humming', status: 'prone', color: '#a36bff', words: 'force|arcane|humming|kinetic' },
};

/** Scenery the AI GM can put in a room. It is only ever something to look at. */
export const PROPS = ['fire', 'smoke', 'ice', 'goo', 'water', 'rubble', 'hole', 'barrel', 'crates', 'net', 'chain', 'sparks', 'vines', 'bones', 'table', 'cart', 'sign', 'candles', 'statue', 'confetti'];

const MATERIAL_WORDS = {
  rust: 'rusty|rusted|corroded|old', wood: 'wood|wooden|oak|bamboo|broom|rolling pin', bone: 'bone|skull|ivory|tooth|femur', gold: 'gold|golden|brass|bronze|jeweled',
  silver: 'silver|chrome|aluminum|aluminium|steel', leather: 'leather|hide|scale', crystal: 'crystal|glass|gem|ice', cloth: 'cloth|cotton|wool|flannel|velvet|silk', plastic: 'plastic|foam|rubber|toy',
};
export const MATERIALS = Object.keys(MATERIAL_WORDS);
export const materialIn = (text) => MATERIALS.find((m) => new RegExp(`\\b(?:${MATERIAL_WORDS[m]})\\b`, 'i').test(String(text || ''))) || null;
