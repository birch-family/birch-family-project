// The in-game checklist for a Horde Hunter leveling 10 to 20 (WoW: Forever), shown instead of the
// level 60 Warlock checklist when the addon runs on a Hunter. The page doesn't show it: it's only
// in game, and its ticks stay with that character.
//
// Each hub item lists its quests (qs). The addon counts the ones marked take as you turn them in
// (or that the game already has as completed), shows "4/10" on the row, and ticks the item when
// all of them are done. Click a row in game for the whole list: what to take, what to skip and why.
//
// Quest IDs are Forever's, from the Forever quest database (outof.games), or Classic's where the
// chain is unchanged (marked v: unconfirmed). Take/skip is our pick for the fastest route: the
// guides list the quests but don't rank them.
//   q: quest ID  t: quest name  take: count it (false: listed only to say why to skip it)
//   n: where it is or why
//   ev: keys the addon records that tick the item too (spell:tamebeast when you know Tame Beast)
//   prof: a profession's 1-300 route in src/professions.js (ticks itself at 300)

export const HUNTER_SECS = [
  { id: 'daily', name: 'Craft and disenchant', sub: 'Leather crafts worth more as shards than they cost, for 10 of each. Filled by an Auctionator Full Scan.' },
  { id: 'once', name: 'Leveling 10-20', sub: 'Quest hubs in route order. Click a hub for the quests to take and skip.' },
];

export const HUNTER_GROUPS = ['Hunter', 'Mulgore (10-12)', 'The Barrens: Crossroads (12-16)', 'The Barrens: Ratchet (14-18)', 'The Barrens: Camp Taurajo (17-20)', 'Next (20+)', 'Professions'];

// v: a Classic quest ID this route needs but no Forever source listed yet.
const take = (q, t, n, v) => (v ? { q, t, take: true, n, v: 1 } : { q, t, take: true, n });
const skip = (q, t, n) => ({ q, t, take: false, n });

import { PROFESSIONS } from './professions.js';

export const HUNTER_ITEMS = [
  {
    id: 'h-tame', s: 'once', g: 0, t: 'Pet taming quests (Tame Beast)', ev: ['spell:tamebeast'], v: 1,
    n: 'Yaw Sharpmane, hunter trainer in Bloodhoof Village (Mulgore). Tame each beast with the Taming Rod, then learn Tame Beast from a hunter trainer in Thunder Bluff. Ticks itself when you know Tame Beast, even if Forever gives you a different chain.',
    qs: [
      take(6061, 'Taming the Beast', 'Adult Plainstrider, around Bloodhoof Village'),
      take(6087, 'Taming the Beast', 'Prairie Stalker, Mulgore plains'),
      take(6088, 'Taming the Beast', 'Swoop, Mulgore plains'),
      take(6089, 'Training the Beast', 'Hunter trainer in Thunder Bluff (Hunter Rise)'),
    ],
  },
  {
    id: 'h-pet', s: 'once', g: 0, t: 'Tame a leveling pet',
    n: 'A boar (Charge) holds threat best early. In the Barrens, a Savannah Prowler (cat, Claw) hits harder. Tame a beast at your level, keep your pet Happy (Feed Pet) for full damage, and train Growl and Bite or Claw at the pet trainer in Thunder Bluff.',
  },
  {
    id: 'h-mulgore', s: 'once', g: 1, t: 'Mulgore: finish the zone',
    n: 'Bloodhoof Village, Red Rocks and the Venture Co. mine. Wrap these up before you leave, then take The Hunter\'s Way to the Barrens.',
    qs: [
      take(749, 'The Ravaged Caravan', 'Morin Cloudstalker, north of Bloodhoof'),
      take(751, 'The Ravaged Caravan', 'after the first part'),
      take(764, 'The Venture Co.', 'Venture Co. mine, northwest Mulgore'),
      take(765, 'Supervisor Fizsprocket', 'same mine, end of the chain'),
      take(99079, 'Longwalker Malah', 'new in Forever'),
      take(99081, 'Grim Tidings', 'new in Forever'),
      take(99101, 'Our Ancient Enemy', 'new in Forever'),
      take(99080, 'Drive Them Out', 'new in Forever'),
      take(99082, 'The High Chieftain', 'new in Forever, end of the Longwalker chain'),
      take(98430, 'The Longwalkers', 'new in Forever'),
      take(745, 'Sharing the Land', 'Palemane gnolls, west Mulgore'),
      take(746, 'Dwarven Digging', 'Red Rocks, east Mulgore'),
      take(833, 'A Sacred Burial', 'Red Rocks: do it with Dwarven Digging'),
      take(743, 'Dangers of the Windfury', 'Windfury harpies, northeast Mulgore'),
      take(744, 'Preparation for Ceremony', 'Thunder Bluff; same harpies'),
      take(770, 'The Demon Scarred Cloak', 'from the Ghost Howl drop'),
      take(773, 'Rite of Wisdom', 'after the Rite of Vision quests'),
      take(775, 'Journey into Thunder Bluff', 'after Rite of Wisdom'),
      take(776, 'Rites of the Earthmother', 'Arra\'chea, east Mulgore'),
      take(769, 'Kodo Hide Bag', 'Thunder Bluff: a free bag'),
      take(861, 'The Hunter\'s Way', 'Skorn Whitecloud: your road to the Barrens'),
      skip(766, 'Mazzranache', 'a roaming rare: only if you run into it'),
      skip(98424, 'Fizsprocket\'s Notes', 'leads to an elite quest'),
      skip(98427, 'Ceasing Operations', 'elite: only with a group'),
      skip(97485, 'Traditions of the Bluff', 'new in Forever, not checked: take it if you\'re in Thunder Bluff anyway'),
      skip(758, 'Thunderhorn Cleansing', 'Tauren only'),
      skip(759, 'Wildmane Totem', 'Tauren only'),
      skip(760, 'Wildmane Cleansing', 'Tauren only'),
      skip(768, 'Gathering Leather', 'Leatherworking only'),
    ],
  },
  {
    id: 'h-crossroads', s: 'once', g: 2, t: 'Crossroads: first round',
    n: 'Set your hearthstone at the Crossroads and grab the flight path. Run these in loops around the Crossroads, the Forgotten Pools and the Gold Road.',
    qs: [
      take(98024, 'Journey to the Crossroads', 'Skyborne arrival quest (Tauren get #854 instead)'),
      take(860, 'Sergra Darkthorn', 'after The Hunter\'s Way'),
      take(844, 'Plainstrider Menace', 'plainstriders all around'),
      take(845, 'The Zhevra', 'zhevra all around'),
      take(871, 'Disrupt the Attacks', 'Razormane quilboar west of the Crossroads'),
      take(5041, 'Supplies for the Crossroads', 'crates at the same Razormane camp'),
      take(869, 'Raptor Thieves', 'raptors near the Crossroads'),
      take(886, 'The Barrens Oases', 'Tonga Runetotem'),
      take(870, 'The Forgotten Pools', 'north of the Crossroads'),
      take(848, 'Fungal Spores', 'the Forgotten Pools, same trip'),
      take(867, 'Harpy Raiders', 'Witchwing harpies, west'),
      take(850, 'Kolkar Leaders', 'Kolkar centaur camps'),
      take(855, 'Centaur Bracers', 'drops from the same centaurs'),
      take(1492, 'Wharfmaster Dizzywig', 'your road to Ratchet'),
      take(97253, 'Parts and Pieces', 'new in Forever'),
      skip(819, 'Chen\'s Empty Keg', 'starts from a rare drop: only if it drops'),
      skip(853, 'Apothecary Zamah', 'a trip to Thunder Bluff: only if you\'re going'),
      skip(6361, 'A Bundle of Hides', 'flight path errand: skip unless you\'re in Thunder Bluff'),
      skip(6365, 'Meats to Orgrimmar', 'flight path errand'),
      skip(6384, 'Ride to Orgrimmar', 'flight path errand'),
      skip(6385, 'Doras the Wind Rider Master', 'flight path errand'),
      skip(6386, 'Return to the Crossroads', 'flight path errand'),
    ],
  },
  {
    id: 'h-crossroads2', s: 'once', g: 2, t: 'Crossroads: second round',
    n: 'Back at the Crossroads around 15-16, after Ratchet. These finish the northern Barrens.',
    qs: [
      take(903, 'Prowlers of the Barrens', 'after The Zhevra', 1),
      take(877, 'The Stagnant Oasis', 'after The Forgotten Pools', 1),
      take(875, 'Harpy Lieutenants', 'after Harpy Raiders'),
      take(95494, 'Bruised Pride and Lion Hides', 'new in Forever'),
      take(95507, 'Vrang\'s Game', 'new in Forever'),
      take(4921, 'Lost in Battle', 'Mankrik\'s wife, south of the Crossroads'),
      take(899, 'Consumed by Hatred', 'Mankrik, kill Kolkar'),
    ],
  },
  {
    id: 'h-ratchet', s: 'once', g: 3, t: 'Ratchet: the coast',
    n: 'Get the Ratchet flight path. The Samophlange chain sends you back and forth: carry it with the coast quests.',
    qs: [
      take(887, 'Southsea Freebooters', 'pirates on the coast south of Ratchet'),
      take(890, 'The Missing Shipment', 'after Southsea Freebooters'),
      take(892, 'The Missing Shipment', 'Wharfmaster Dizzywig'),
      take(895, 'WANTED: Baron Longshore', 'the pirate camp south of Ratchet'),
      take(894, 'Samophlange', 'Sputtervalve, Ratchet'),
      take(900, 'Samophlange', 'part 2'),
      take(901, 'Samophlange', 'part 3'),
      take(865, 'Raptor Horns', 'Sunscale raptors'),
      take(858, 'Ignition', 'the Sludge Fen, northeast'),
      take(1483, 'Ziz Fizziks', 'take it on the way out, around 18'),
      skip(896, 'Miner\'s Fortune', 'starts from a drop: only if it drops'),
      skip(891, 'The Guns of Northwatch', 'Northwatch Hold is tough at 18: leave it for later or a group'),
      skip(898, 'Free From the Hold', 'escort out of Northwatch: with a group'),
      skip(1069, 'Deepmoss Spider Eggs', 'Stonetalon: not on this route'),
    ],
  },
  {
    id: 'h-taurajo', s: 'once', g: 4, t: 'Camp Taurajo: southern Barrens',
    n: 'Grab the Camp Taurajo flight path. Finish here around 20, then head on.',
    qs: [
      take(881, 'Echeyakee', 'after Prowlers of the Barrens'),
      take(905, 'The Angry Scytheclaws', 'after Echeyakee'),
      take(880, 'Altered Beings', 'the Stagnant Oasis'),
      take(878, 'Tribes at War', 'Kolkar and Razormane'),
      take(868, 'Egg Hunt', 'Silithid eggs'),
      take(882, 'Ishamuhale', 'Jorn Skyseer, Camp Taurajo', 1),
      take(907, 'Enraged Thunder Lizards', 'after Ishamuhale'),
      take(98093, 'Field to Clear', 'new in Forever'),
      skip(883, 'Lakota\'mani', 'starts from a drop off a roaming rare'),
      skip(92706, 'WANTED: Bruuz', 'elite: only with a group'),
      skip(97003, 'Chol\'aruk the Ravener', 'elite: only with a group'),
      skip(843, 'Gann\'s Reclamation', 'Bael Modan is level 22+: come back later'),
    ],
  },
  {
    id: 'h-wc', s: 'once', g: 4, t: 'Optional: Wailing Caverns (17-24)',
    n: 'A dungeon run with a group: the quests come from the Barrens (Crossroads and the cave entrance). Big XP with a group, skip it if you\'re soloing.', h: 1,
  },
  {
    id: 'h-next', s: 'once', g: 5, t: 'Move on at 20: Stonetalon and Ashenvale',
    n: 'From Camp Taurajo, take Report to Kadrak at the Mor\'shan Rampart and head into Ashenvale, or go to Stonetalon Mountains (Sun Rock Retreat). Ask me to add the 20-30 route.',
    qs: [
      take(6541, 'Report to Kadrak', 'Barrens, toward Ashenvale'),
      take(1061, 'The Spirits of Stonetalon', 'Stonetalon Mountains'),
      take(6548, 'Avenge My Village', 'Stonetalon Mountains'),
      take(6629, 'Kill Grundig Darkcloud', 'after Avenge My Village'),
      take(6442, 'Naga at the Zoram Strand', 'Ashenvale'),
      skip(6383, 'The Ashenvale Hunt', 'only one of the three Ashenvale Hunt quests counts; any is fine'),
    ],
  },
  // Leatherworking and Enchanting 1-300: skill, the next five crafts and an Auction House list.
  ...PROFESSIONS.map((p) => ({ id: `h-${p.key}`, s: 'once', g: 6, t: p.title, prof: p.key, n: p.n })),
];
