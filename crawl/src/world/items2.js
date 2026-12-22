// What there is to find on Floor Two, and which boxes it comes in. Same form as the items in state.js.
// `base` says what each thing is (kit/parts.js), which settles where it's worn and how it's drawn.

export const gear = (id, name, base, slot, rarity, icon, text, more = {}) => ({ id, name, base, kind: 'armor', slot, rarity, icon, equippable: true, text, ...more });
export const arms = (id, name, base, rarity, icon, text, damage, hitStat, type, more = {}) => ({ id, name, base, kind: 'weapon', slot: 'hands', rarity, icon, equippable: true, text: `${damage} ${type}${more.twoHanded ? ' · Two-handed' : ''}${more.range ? ` · Range ${more.range} ft` : ''} · ${text}`, ...(more.twoHanded ? { twoHanded: true } : {}), attack: { hitStat, damage, type, ...(more.range ? { range: more.range } : {}) } });

export const FLOOR_TWO_ITEMS = [
  arms('sprinkler-mace', 'Brass Sprinkler Mace', 'hammer', 'uncommon', '🔩', 'Still ticks.', '1d8 + STR', 'str', 'bludgeoning'),
  arms('harpoon', 'The Tuesday Harpoon', 'spear', 'rare', '🔱', 'The rope’s still on it.', '1d10 + STR', 'str', 'piercing', { twoHanded: true, range: 30 }),
  arms('hockey-stick', 'Penalty-Box Hockey Stick', 'club', 'uncommon', '🏒', 'Two minutes for everything.', '1d10 + STR', 'str', 'bludgeoning'),
  arms('rock-candy-club', 'Rock-Candy Club', 'club', 'uncommon', '🍭', 'Do not lick.', '1d8 + DEX', 'dex', 'bludgeoning'),
  arms('boom-pole', 'Boom-Mic Pole', 'spear', 'rare', '🎤', 'Everyone hears it land.', '1d12 + STR', 'str', 'piercing', { twoHanded: true, range: 10 }),
  arms('forecast-wand', 'The Forecaster’s Wand', 'wand', 'rare', '⚡', 'Outlook: unsettled.', '1d8 + INT', 'int', 'lightning', { range: 40 }),
  arms('ribbon-saber', 'Ribbon-Cutting Saber', 'sword', 'rare', '🎀', 'It has opened three supermarkets.', '1d10 + DEX', 'dex', 'slashing'),
  arms('spotlight-bow', 'The Spotlight Bow', 'bow', 'rare', '🏹', 'You always know where you’re aiming.', '1d10 + DEX', 'dex', 'piercing', { twoHanded: true, range: 80 }),
  arms('encore-axe', 'The Encore Axe', 'axe', 'rare', '🪓', 'Again! Again!', '1d10 + STR', 'str', 'slashing'),
  gear('hi-vis-vest', 'Hi-Vis Vest', 'vest', 'torso', 'uncommon', '🦺', 'DR 1 · +1 CHA · Nobody can say they didn’t see you.', { dr: 1, statMods: { cha: 1 } }),
  gear('waxed-coat', 'Waxed Country Coat', 'jacket', 'torso', 'uncommon', '🧥', 'DR 1 · +1 Evade · There’s a dog biscuit in every pocket.', { dr: 1, evade: 1 }),
  gear('varsity-jacket', 'Plated Varsity Jacket', 'jacket', 'torso', 'uncommon', '🧥', 'DR 2 · You made the team. You are the team.', { dr: 2 }),
  gear('lead-apron', 'Lead X-Ray Apron', 'robe', 'torso', 'rare', '🦺', 'DR 2 · +1 STR · You get used to it.', { dr: 2, statMods: { str: 1 } }),
  gear('sequin-jacket', 'The Sequinned Jacket', 'jacket', 'torso', 'rare', '✨', 'DR 1 · +2 CHA · You enter rooms differently now.', { dr: 1, statMods: { cha: 2 } }),
  gear('bin-lid-shield', '“Not a Shield” Bin Lid', 'shield', 'hands', 'uncommon', '🛡️', 'DR 1 · +1 Evade · The tag is very insistent.', { dr: 1, evade: 1 }),
  gear('lunch-tray-shield', 'Lunch Tray Shield', 'shield', 'hands', 'uncommon', '🍽️', '+2 Evade · Has a section for pudding.', { evade: 2 }),
  gear('celebrity-shades', 'Celebrity Sunglasses', 'mask', 'head', 'uncommon', '🕶️', '+1 Evade · +1 CHA · No photos. Well, some photos.', { evade: 1, statMods: { cha: 1 } }),
  gear('winners-crown', 'The Winner’s Crown', 'crown', 'head', 'rare', '👑', '+1 Evade · +2 CHA · It says CHAMPION on it, so it must be true.', { evade: 1, statMods: { cha: 2 } }),
  gear('oven-gloves', 'Quilted Oven Gloves', 'gloves', 'arms', 'common', '🧤', '+1 Evade · You can catch almost anything.', { evade: 1 }),
  gear('thorn-gloves', 'Thorn-Proof Gloves', 'gloves', 'arms', 'uncommon', '🧤', '+1 STR · A grip like a gate.', { statMods: { str: 1 } }),
  gear('editors-gloves', 'Editor’s Gloves', 'gloves', 'arms', 'uncommon', '🧤', '+1 DEX · White cotton, and very sure of themselves.', { statMods: { dex: 1 } }),
  gear('steel-clogs', 'Steel-Toed Garden Clogs', 'boots', 'feet', 'uncommon', '🥿', 'DR 1 · Loud, and worth it.', { dr: 1 }),
  gear('racing-flippers', 'Racing Flippers', 'boots', 'feet', 'uncommon', '🤿', '+2 Evade · Faster than they look. They look terrible.', { evade: 2 }),
  gear('race-ski-boots', 'Racing Ski Boots', 'boots', 'feet', 'rare', '🎿', 'DR 1 · +1 Evade · You walk like a robot, but a fast one.', { dr: 1, evade: 1 }),
  gear('party-sash', 'Birthday Sash', 'scarf', 'accessories', 'common', '🎗️', '+1 CHA · It’s always somebody’s birthday.', { statMods: { cha: 1 } }),
  gear('vip-lanyard', 'All-Areas Lanyard', 'badge', 'accessories', 'uncommon', '🎫', '+1 Evade · +1 CHA · People let you past.', { evade: 1, statMods: { cha: 1 } }),
  gear('mirror-goggles', 'Mirrored Ski Goggles', 'goggles', 'accessories', 'uncommon', '🥽', '+1 Evade · +1 INT · You can see behind you if you try.', { evade: 1, statMods: { int: 1 } }),
  gear('press-badge', 'Gold-Edged Press Badge', 'badge', 'accessories', 'rare', '📛', '+2 CHA · Everyone suddenly remembers their best stories.', { statMods: { cha: 2 } }),
  gear('golden-mic-pin', 'Golden Microphone Pin', 'badge', 'accessories', 'rare', '🎙️', 'DR 1 · +2 CHA · It hums when you’re being interesting.', { dr: 1, statMods: { cha: 2 } }),
  { id: 'green-room-tonic', name: 'Green Room Tonic', kind: 'consumable', rarity: 'uncommon', icon: '🍹', usable: true, use: { healSlots: 5, manaFull: true }, text: 'Heals 50% Max HP and refills your Mana. Tastes of cucumber and applause.' },
  { id: 'glow-up-biscuit', name: 'Glow-Up Biscuit', kind: 'consumable', rarity: 'rare', icon: '🍪', usable: true, use: { growth: true }, text: 'Eat it once. From then on, the points from every new level go straight into STR, INT and CHA, instead of being saved for the Third Floor.' },
];

/** What Floor Two's boxes hold. A box remembers which floor it was won on. */
export const FLOOR_TWO_POOLS = {
  bronze: ['healing-potion', 'mana-potion', 'green-room-tonic', 'oven-gloves', 'steel-clogs', 'waxed-coat', 'party-sash'],
  silver: ['lunch-tray-shield', 'varsity-jacket', 'hockey-stick', 'thorn-gloves', 'editors-gloves', 'racing-flippers', 'mirror-goggles', 'vip-lanyard'],
  gold: ['encore-axe', 'spotlight-bow', 'winners-crown', 'ribbon-saber', 'golden-mic-pin'],
};
