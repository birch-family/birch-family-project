// Leatherworking and Enchanting 1-300 for the Hunter alt (WoW: Forever), shown in the in-game
// checklist on a Hunter. The addon reads the character's skill, shows the step for it plus the next
// four, counts the materials still needed against what's in the bags and bank, and makes an
// Auctionator shopping list for them.
//
// Route: Wowhead's Forever profession leveling guides ("Tried & Tested in Forever"), read
// 2026-12-21: https://www.wowhead.com/forever/profession-leveling-guides/leatherworking (updated
// November 23, 2026) and .../enchanting (updated November 3, 2026). Craft counts and material totals
// are the guide's; IDs are from its links. Vendor locations in the notes are ours.
//
// step(from, to, crafts, recipe, spell ID, where the recipe comes from, mats, note)
//   mats: [item ID, name, total for the whole step]. Items sold by vendors (VENDOR) stay off the
//   Auction House list. crafts 0: a step with nothing to craft (disenchanting).

const step = (from, to, n, t, sp, src, mats, note) => ({ from, to, n, t, sp, src, mats: mats.map(([id, name, total]) => ({ id, t: name, n: total })), ...(note ? { note } : {}) });

// Thread, dye, salt, wood, vials, copper rods and motes: bought from trade and profession vendors.
export const VENDOR = new Set([4289, 2320, 2321, 4291, 14341, 4340, 2325, 4470, 8925, 6217, 247786]);

export const PROFESSIONS = [
  {
    key: 'leatherworking',
    name: 'Leatherworking',
    title: 'Leatherworking 1-300',
    n: 'Wowhead\'s Forever route. Train at a leatherworking trainer (Thunder Bluff or Orgrimmar). Skinning on the same character pays for most of it. Click for the next five crafts and what to buy.',
    steps: [
      step(1, 30, 32, 'Light Leather', 2881, 'Known', [[2934, 'Ruined Leather Scraps', 96]]),
      step(30, 45, 20, 'Light Armor Kit', 2152, 'Known', [[2318, 'Light Leather', 20]]),
      step(45, 55, 10, 'Cured Light Hide', 3816, 'Trainer', [[783, 'Light Hide', 10], [4289, 'Salt', 10]]),
      step(55, 85, 35, 'Embossed Leather Gloves', 3756, 'Trainer', [[2318, 'Light Leather', 105], [2320, 'Coarse Thread', 70]]),
      step(85, 100, 20, 'Fine Leather Belt', 3763, 'Trainer', [[2318, 'Light Leather', 120], [2320, 'Coarse Thread', 40]], 'Keep 25 belts: the Dark Leather Belts at 118 and 135 use them.'),
      step(100, 115, 15, 'Dark Leather Pants', 7135, 'Trainer', [[2319, 'Medium Leather', 180], [4340, 'Gray Dye', 15], [2321, 'Fine Thread', 15]]),
      step(115, 118, 7, 'Gray Leather Boots', 2167, 'Trainer', [[2319, 'Medium Leather', 28], [2321, 'Fine Thread', 14], [4340, 'Gray Dye', 7]]),
      step(118, 125, 7, 'Dark Leather Belt', 3766, 'Trainer', [[4246, 'Fine Leather Belt', 7], [4233, 'Cured Medium Hide', 7], [2321, 'Fine Thread', 14], [4340, 'Gray Dye', 7]]),
      step(125, 135, 10, 'Cured Heavy Hide', 3818, 'Trainer', [[4235, 'Heavy Hide', 10], [4289, 'Salt', 30]]),
      step(135, 143, 18, 'Dark Leather Belt', 3766, 'Trainer', [[4246, 'Fine Leather Belt', 18], [4233, 'Cured Medium Hide', 18], [2321, 'Fine Thread', 36], [4340, 'Gray Dye', 18]]),
      step(143, 145, 12, 'Cured Heavy Hide', 3818, 'Trainer', [[4235, 'Heavy Hide', 12], [4289, 'Salt', 36]]),
      step(145, 155, 25, 'Toughened Leather Gloves', 3770, 'Trainer', [[2319, 'Medium Leather', 100], [4233, 'Cured Medium Hide', 50], [3389, 'Elixir of Lesser Defense', 50], [3182, "Spider's Silk", 50], [2321, 'Fine Thread', 50]]),
      step(155, 160, 5, 'Barbaric Shoulders', 7151, 'Trainer', [[4234, 'Heavy Leather', 40], [4236, 'Cured Heavy Hide', 5], [2321, 'Fine Thread', 10]]),
      step(160, 180, 20, 'Gem-studded Leather Belt', 3778, 'Pattern: world drop (Auction House)', [[4236, 'Cured Heavy Hide', 80], [5500, 'Iridescent Pearl', 40], [1529, 'Jade', 40], [3864, 'Citrine', 20], [2321, 'Fine Thread', 20]]),
      step(180, 185, 12, 'Barbaric Shoulders', 7151, 'Trainer', [[4234, 'Heavy Leather', 96], [4236, 'Cured Heavy Hide', 12], [2321, 'Fine Thread', 24]]),
      step(185, 190, 7, 'Gem-studded Leather Belt', 3778, 'Pattern: world drop (Auction House)', [[4236, 'Cured Heavy Hide', 28], [5500, 'Iridescent Pearl', 14], [1529, 'Jade', 14], [3864, 'Citrine', 7], [2321, 'Fine Thread', 7]]),
      step(190, 200, 20, 'Guardian Gloves', 7156, 'Trainer', [[4234, 'Heavy Leather', 80], [4236, 'Cured Heavy Hide', 20], [4291, 'Silken Thread', 20]]),
      step(200, 210, 20, 'Thick Armor Kit', 10487, 'Trainer', [[4304, 'Thick Leather', 100], [4291, 'Silken Thread', 20]]),
      step(210, 225, 15, 'Nightscape Pants', 10548, 'Trainer', [[4304, 'Thick Leather', 210], [4291, 'Silken Thread', 60]]),
      step(225, 230, 5, 'Rugged Armor Kit', 19058, 'Trainer', [[8170, 'Rugged Leather', 25]]),
      step(230, 240, 20, 'Nightscape Pants', 10548, 'Trainer', [[4304, 'Thick Leather', 280], [4291, 'Silken Thread', 80]]),
      step(240, 255, 15, 'Wicked Leather Gauntlets', 19049, 'Pattern: Werg Thickblade (Tirisfal Glades, The Bulwark)', [[8170, 'Rugged Leather', 120], [2325, 'Black Dye', 15], [14341, 'Rune Thread', 15]]),
      step(255, 260, 6, 'Heavy Scorpid Bracers', 19048, 'Pattern: Zannok Hidepiercer (Silithus, Cenarion Hold)', [[8170, 'Rugged Leather', 24], [15408, 'Heavy Scorpid Scale', 24], [14341, 'Rune Thread', 6]]),
      step(260, 270, 20, 'Wicked Leather Gauntlets', 19049, 'Pattern: Werg Thickblade (Tirisfal Glades, The Bulwark)', [[8170, 'Rugged Leather', 160], [2325, 'Black Dye', 20], [14341, 'Rune Thread', 20]]),
      step(270, 300, 33, 'Heavy Scorpid Helm', 19088, 'Pattern: Zannok Hidepiercer (Silithus, Cenarion Hold)', [[8170, 'Rugged Leather', 264], [15408, 'Heavy Scorpid Scale', 396], [15407, 'Cured Rugged Hide', 33], [14341, 'Rune Thread', 33]]),
    ],
  },
  {
    key: 'enchanting',
    name: 'Enchanting',
    title: 'Enchanting 1-300',
    n: 'Wowhead\'s Forever route. Train at an enchanting trainer (Thunder Bluff or Orgrimmar). Disenchant the green items you loot while leveling: that\'s where the dust and essences come from. Click for the next five crafts and what to buy.',
    steps: [
      step(1, 2, 1, 'Runed Copper Rod', 7421, 'Known', [[6217, 'Copper Rod', 1], [247786, 'Mote of Magic', 1]], 'Mote of Magic: enchanting supply vendors.'),
      step(2, 20, 0, 'Disenchant green (or better) items', 0, 'Disenchant', [], 'Each disenchant is a skill point up to 20 (less often after, none after 60).'),
      step(20, 79, 59, 'Lesser Magic Wand', 14293, 'Trainer', [[4470, 'Simple Wood', 59], [10938, 'Lesser Magic Essence', 59]]),
      step(79, 90, 11, 'Enchant Chest - Minor Absorption', 7426, 'Trainer', [[10938, 'Lesser Magic Essence', 11]]),
      step(90, 100, 10, 'Enchant Bracer - Minor Stamina', 7457, 'Trainer', [[10940, 'Strange Dust', 20]]),
      step(100, 101, 1, 'Runed Silver Rod', 7795, 'Trainer', [[6338, 'Silver Rod', 1], [10940, 'Strange Dust', 3], [10938, 'Lesser Magic Essence', 4], [1210, 'Shadowgem', 1]]),
      step(101, 110, 9, 'Greater Magic Wand', 14807, 'Trainer', [[4470, 'Simple Wood', 9], [10938, 'Lesser Magic Essence', 18]]),
      step(110, 135, 25, 'Enchant Cloak - Minor Agility', 13419, 'Formula: Kulwia (Stonetalon Mountains, Sun Rock Retreat)', [[10998, 'Lesser Astral Essence', 25]]),
      step(135, 155, 20, 'Enchant Bracer - Lesser Stamina', 13501, 'Trainer', [[11083, 'Soul Dust', 20]]),
      step(155, 156, 1, 'Runed Golden Rod', 13628, 'Trainer', [[11128, 'Golden Rod', 1], [5500, 'Iridescent Pearl', 1], [11082, 'Greater Astral Essence', 1], [11083, 'Soul Dust', 1]]),
      step(156, 185, 36, 'Enchant Bracer - Lesser Strength', 13536, 'Formula: Kulwia (Stonetalon Mountains, Sun Rock Retreat)', [[11083, 'Soul Dust', 36]]),
      step(185, 200, 15, 'Enchant Bracer - Strength', 13661, 'Trainer', [[11137, 'Vision Dust', 15]]),
      step(200, 201, 1, 'Runed Truesilver Rod', 13702, 'Trainer', [[11144, 'Truesilver Rod', 1], [7971, 'Black Pearl', 1], [11135, 'Greater Mystic Essence', 1], [11137, 'Vision Dust', 1]]),
      step(201, 220, 26, 'Enchant Bracer - Strength', 13661, 'Trainer', [[11137, 'Vision Dust', 26]]),
      step(220, 225, 5, 'Enchant Cloak - Greater Defense', 13746, 'Trainer', [[11137, 'Vision Dust', 5]]),
      step(225, 230, 5, 'Enchant Gloves - Agility', 13815, 'Trainer', [[11137, 'Vision Dust', 5]]),
      step(230, 235, 5, 'Enchant Boots - Stamina', 13836, 'Trainer', [[11137, 'Vision Dust', 10]]),
      step(235, 250, 16, 'Enchant Chest - Superior Stamina', 13858, 'Trainer', [[11137, 'Vision Dust', 48]]),
      step(250, 265, 15, 'Lesser Mana Oil', 25127, 'Formula: Kania (Silithus, Cenarion Hold)', [[11176, 'Dream Dust', 15], [8831, 'Purple Lotus', 15], [8925, 'Crystal Vial', 15]]),
      step(265, 294, 30, 'Enchant Shield - Greater Stamina', 20017, 'Formula: Daniel Bartlett (Undercity)', [[11176, 'Dream Dust', 180]]),
      step(294, 295, 1, 'Runed Arcanite Rod', 20051, 'Formula: Lorelae Wintersong (Moonglade)', [[16206, 'Arcanite Rod', 1], [13926, 'Golden Pearl', 1], [16204, 'Illusion Dust', 10], [16203, 'Greater Eternal Essence', 4], [14343, 'Small Brilliant Shard', 4], [14344, 'Large Brilliant Shard', 2]]),
      step(295, 300, 5, 'Enchant Cloak - Superior Defense', 20015, 'Formula: drop (Auction House)', [[16204, 'Illusion Dust', 40]]),
    ],
  },
];

// The trainer ranks (Classic's): each raises the skill cap, from the level shown.
export const PROF_RANKS = [
  { cap: 75, name: 'Apprentice', level: 5 },
  { cap: 150, name: 'Journeyman', level: 10, skill: 50 },
  { cap: 225, name: 'Expert', level: 20, skill: 125 },
  { cap: 300, name: 'Artisan', level: 35, skill: 200 },
];

/** How many steps the in-game list shows: the one for your skill and the next four. */
export const SHOW_STEPS = 5;

/** The index of the step for this skill (the first that still raises it). */
export function stepAt(prof, skill) {
  const k = prof.steps.findIndex((s) => s.to > skill);
  return k < 0 ? prof.steps.length : k;
}

/** Crafts left in a step at this skill: the guide's count, scaled by the points still to gain. */
export function craftsLeft(s, skill) {
  if (!s.n) return 0;
  if (skill <= s.from) return s.n;
  return Math.max(1, Math.ceil((s.n * (s.to - skill)) / (s.to - s.from)));
}

/**
 * The next steps from this skill, with what each still needs (the step's materials scaled like
 * its crafts), and the Auction House list for all of them: every non-vendor material, less what
 * you already have (have: item ID → count in bags and bank).
 */
export function nextSteps(prof, skill, have = {}, count = SHOW_STEPS) {
  const at = stepAt(prof, skill);
  const steps = prof.steps.slice(at, at + count).map((s, i) => {
    const left = i === 0 ? craftsLeft(s, skill) : s.n;
    const mats = s.mats.map((m) => ({ ...m, need: s.n ? Math.ceil((m.n * left) / s.n) : 0, vendor: VENDOR.has(m.id) }));
    return { ...s, left, mats };
  });
  const need = new Map();
  for (const s of steps) {
    for (const m of s.mats) {
      if (m.vendor) continue;
      const e = need.get(m.id) || { id: m.id, t: m.t, need: 0 };
      e.need += m.need;
      need.set(m.id, e);
    }
  }
  const shop = [...need.values()]
    .map((e) => ({ ...e, have: have[e.id] || 0, buy: Math.max(0, e.need - (have[e.id] || 0)) }))
    .filter((e) => e.buy > 0);
  return { steps, shop };
}
