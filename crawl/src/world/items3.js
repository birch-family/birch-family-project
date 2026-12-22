// What there is to find on Floor Three, and which boxes it comes in. Same form as items2.js.
import { arms, gear } from './items2.js';

export const FLOOR_THREE_ITEMS = [
  arms('duelists-rapier', 'The Bent-Pin Rapier', 'sword', 'rare', '🤺', 'Four feet long, and still very disappointed about the beetle.', '1d12 + DEX', 'dex', 'piercing'),
  arms('fossil-maul', 'The First Tool', 'maul', 'rare', '🔨', 'A rock on a stick. It has never needed an update.', '2d6 + STR', 'str', 'bludgeoning', { twoHanded: true }),
  arms('chimney-crossbow', 'The Genuine Article', 'crossbow', 'rare', '🏹', 'Certificate of authenticity included. The certificate is fake.', '1d12 + DEX', 'dex', 'piercing', { twoHanded: true, range: 100 }),
  arms('lamplighters-pole', 'Lamplighter’s Pole', 'spear', 'rare', '🔥', 'The end’s still lit.', '1d10 + STR', 'str', 'fire', { twoHanded: true, range: 10 }),
  arms('overdue-grimoire', 'The Overdue Grimoire', 'wand', 'rare', '📕', 'It reads itself out loud, crossly.', '1d12 + INT', 'int', 'necrotic', { range: 60 }),
  arms('championship-gloves', 'Championship Gloves', 'knuckles', 'rare', '🥊', 'Signed by somebody you’ve just beaten.', '1d12 + STR', 'str', 'bludgeoning'),
  arms('gavel-of-order', 'The Gavel of Order', 'hammer', 'uncommon', '🔨', 'Overruled.', '1d10 + STR', 'str', 'bludgeoning'),
  arms('cane-sword', 'A Gentleman’s Walking Stick', 'sword', 'uncommon', '🦯', 'It’s a sword. It was always a sword.', '1d10 + DEX', 'dex', 'slashing'),
  gear('sample-breastplate', 'Breastplate, Sample Size', 'vest', 'torso', 'rare', '🛡️', 'DR 3 · It fits perfectly, and it won’t stop telling you so.', { dr: 3 }),
  gear('quick-change-coat', 'The Quick-Change Coat', 'jacket', 'torso', 'rare', '🧥', 'DR 1 · +2 Evade · Nobody can describe you afterwards.', { dr: 1, evade: 2 }),
  gear('watch-coat', 'Night Watch Greatcoat', 'jacket', 'torso', 'uncommon', '🧥', 'DR 2 · +1 CON · Warm, heavy, and it smells of bells.', { dr: 2, statMods: { con: 1 } }),
  gear('theseus-shield', 'The Locker Door of Theseus', 'shield', 'hands', 'rare', '🚪', 'DR 2 · +1 Evade · Every part of it has been replaced, and it’s still the same door.', { dr: 2, evade: 1 }),
  gear('marble-trousers', 'Statuesque Trousers', 'greaves', 'legs', 'rare', '🗿', 'DR 2 · +1 CHA · You’ll want to sit down carefully.', { dr: 2, statMods: { cha: 1 } }),
  gear('cat-burglar-boots', 'Cat Burglar’s Boots', 'boots', 'feet', 'rare', '👢', '+2 Evade · +1 DEX · They were climbing at the time.', { evade: 2, statMods: { dex: 1 } }),
  gear('lamplighters-hat', 'Lamplighter’s Hat', 'hat', 'head', 'uncommon', '🎩', 'DR 1 · +1 INT · The lamp comes on by itself when you have an idea.', { dr: 1, statMods: { int: 1 } }),
  gear('thinking-cap', 'The Thinking Cap', 'hat', 'head', 'rare', '🧢', '+2 INT · It does the thinking. You take the credit.', { statMods: { int: 2 } }),
  gear('weighted-belt', 'Dented Lifting Belt', 'belt', 'accessories', 'rare', '🏋️', '+2 STR · The dent is shaped like a train.', { statMods: { str: 2 } }),
  gear('chimney-scarf', 'The Lucky Climbing Scarf', 'scarf', 'accessories', 'uncommon', '🧣', '+1 Evade · +1 DEX · Tied to the top for luck. It worked for the scarf.', { evade: 1, statMods: { dex: 1 } }),
  gear('fortune-locket', 'The Other You’s Locket', 'necklace', 'accessories', 'rare', '📿', '+1 CHA · +1 CON · Inside is a very small picture of you, winking.', { statMods: { cha: 1, con: 1 } }),
  gear('watch-badge', 'Honorary Watch Badge', 'badge', 'accessories', 'uncommon', '📛', 'DR 1 · +1 CON · You may now say “move along”.', { dr: 1, statMods: { con: 1 } }),
  gear('mayoral-chain', 'The Chain of Office', 'necklace', 'accessories', 'rare', '⛓️', 'DR 1 · +2 CHA · +1 STR · Heavy. It’s meant to be.', { dr: 1, statMods: { cha: 2, str: 1 } }),
  { id: 'second-wind-broth', name: 'Second-Wind Broth', kind: 'consumable', rarity: 'uncommon', icon: '🍜', usable: true, use: { healSlots: 7, manaFull: true }, text: 'Heals 70% Max HP and refills your Mana. It has been simmering since before the city had a name.' },
];

/** What Floor Three's boxes hold. */
export const FLOOR_THREE_POOLS = {
  bronze: ['healing-potion', 'mana-potion', 'second-wind-broth', 'chimney-scarf', 'watch-coat', 'cane-sword'],
  silver: ['gavel-of-order', 'watch-coat', 'cat-burglar-boots', 'lamplighters-hat', 'quick-change-coat', 'theseus-shield', 'second-wind-broth'],
  gold: ['fossil-maul', 'overdue-grimoire', 'duelists-rapier', 'sample-breastplate', 'thinking-cap', 'weighted-belt'],
};
