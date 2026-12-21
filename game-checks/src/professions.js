// Leatherworking and Enchanting 1-300 for the Hunter alt (WoW: Forever), shown in the in-game
// checklist on a Hunter. The addon reads the character's skill, shows the step for it plus the next
// four, counts the materials still needed against what's in the bags and bank, and makes an
// Auctionator shopping list for them.
//
// Route: the "Easiest" plan of Wowhead's Forever profession leveling planner (its default view, the
// one at the top of each guide), read 2026-12-21 from 1 to 300 for a Horde character:
// https://www.wowhead.com/forever/profession-leveling-guides/leatherworking and .../enchanting.
// Craft counts, "to be safe" counts and material totals are the planner's; IDs are from its links.
// Vendor locations in the sources are ours.
//
// step(from, to, crafts, to be safe, recipe, spell ID, where the recipe comes from, mats, note, tool)
//   mats: [item ID, name, total for the whole step]. Items sold by vendors (VENDOR) stay off the
//   Auction House list. crafts 0: a step with nothing to craft (disenchanting).
//   tool: an enchanting rod the step needs, made once ({ id: the rod's item ID, t, sp, mats }): its
//   materials count until the rod is in your bags or bank.

const pairs = (mats) => mats.map(([id, name, total]) => ({ id, t: name, n: total }));
const step = (from, to, n, safe, t, sp, src, mats, note, tool) => ({
  from, to, n, safe, t, sp, src, mats: pairs(mats),
  ...(note ? { note } : {}),
  ...(tool ? { tool: { ...tool, mats: pairs(tool.mats) } } : {}),
});

// Salt, thread, dye, copper rods and motes: bought from trade and profession vendors.
export const VENDOR = new Set([4289, 2320, 2321, 4291, 8343, 14341, 4340, 2325, 6217, 247786]);

export const PROFESSIONS = [
  {
    key: 'leatherworking',
    name: 'Leatherworking',
    title: 'Leatherworking 1-300',
    n: 'Wowhead\'s Forever planner, Easiest route. Train at a leatherworking trainer (Thunder Bluff or Orgrimmar). Skinning on the same character pays for most of it. Click for the next five crafts and what to buy.',
    steps: [
      step(1, 40, 41, 43, 'Light Armor Kit', 2152, 'Trainer', [[2318, 'Light Leather', 41]]),
      step(40, 59, 21, 24, 'Cured Light Hide', 3816, 'Trainer', [[783, 'Light Hide', 21], [4289, 'Salt', 21]]),
      step(59, 75, 16, 17, 'Embossed Leather Gloves', 3756, 'Trainer', [[2318, 'Light Leather', 48], [2320, 'Coarse Thread', 32]]),
      step(75, 98, 26, 29, 'Cured Medium Hide', 3817, 'Trainer', [[4232, 'Medium Hide', 26], [4289, 'Salt', 26]]),
      step(98, 105, 7, 8, 'Gray Leather Boots', 2167, 'Trainer', [[2319, 'Medium Leather', 28], [2321, 'Fine Thread', 14], [4340, 'Gray Dye', 7]]),
      step(105, 125, 20, 21, 'Nimble Leather Gloves', 9074, 'Trainer', [[2457, 'Elixir of Minor Agility', 20], [2319, 'Medium Leather', 120], [2321, 'Fine Thread', 20]]),
      step(125, 139, 14, 16, 'Cured Heavy Hide', 3818, 'Trainer', [[4235, 'Heavy Hide', 14], [4289, 'Salt', 42]]),
      step(139, 155, 19, 22, 'Heavy Armor Kit', 3780, 'Trainer', [[4234, 'Heavy Leather', 95], [2321, 'Fine Thread', 19]]),
      step(155, 175, 20, 20, 'Frost Leather Cloak', 9198, 'Trainer', [[4234, 'Heavy Leather', 120], [7067, 'Elemental Earth', 40], [7070, 'Elemental Water', 40], [2321, 'Fine Thread', 40]]),
      step(175, 200, 25, 27, 'Thick Armor Kit', 10487, 'Trainer', [[4304, 'Thick Leather', 125], [4291, 'Silken Thread', 25]]),
      step(200, 211, 15, 19, 'Nightscape Headband', 10507, 'Trainer', [[4304, 'Thick Leather', 75], [4291, 'Silken Thread', 30]]),
      step(211, 225, 14, 14, 'Nightscape Boots', 10558, 'Trainer', [[4304, 'Thick Leather', 224], [8343, 'Heavy Silken Thread', 28]]),
      step(225, 235, 13, 16, 'Rugged Armor Kit', 19058, 'Trainer', [[8170, 'Rugged Leather', 65]]),
      step(235, 265, 33, 36, 'Wicked Leather Gauntlets', 19049, 'Pattern: Werg Thickblade (Tirisfal Glades, The Bulwark)', [[8170, 'Rugged Leather', 264], [2325, 'Black Dye', 33], [14341, 'Rune Thread', 33]]),
      step(265, 290, 25, 27, 'Heavy Timbermaw Belt', 23628, 'Pattern: Meilosh (Felwood, Timbermaw Hold; Honored)', [[8170, 'Rugged Leather', 300], [7076, 'Essence of Earth', 75], [12803, 'Living Essence', 75], [14341, 'Rune Thread', 25]], 'Needs Honored with Timbermaw Hold for the pattern.'),
      step(290, 299, 11, 15, 'Scalegut Belt', 1297133, 'Pattern: Aendel Windspear (Silithus, Cenarion Hold; Honored)', [[15408, 'Heavy Scorpid Scale', 77], [12810, 'Enchanted Leather', 33], [7078, 'Essence of Fire', 33], [14341, 'Rune Thread', 66]], 'Needs a Sewing Machine in your bags. Needs Honored with Cenarion Circle for the pattern.'),
      step(299, 300, 3, 7, 'Heavy Timbermaw Belt', 23628, 'Pattern: Meilosh (Felwood, Timbermaw Hold; Honored)', [[8170, 'Rugged Leather', 36], [7076, 'Essence of Earth', 9], [12803, 'Living Essence', 9], [14341, 'Rune Thread', 3]], 'Needs Honored with Timbermaw Hold for the pattern. Low odds: about 3.3 crafts per point.'),
    ],
  },
  {
    key: 'enchanting',
    name: 'Enchanting',
    title: 'Enchanting 1-300',
    n: 'Wowhead\'s Forever planner, Easiest route. Train at an enchanting trainer (Thunder Bluff or Orgrimmar). Disenchant the green items you loot while leveling: that\'s where the dust and essences come from. Click for the next five crafts and what to buy.',
    steps: [
      step(1, 2, 1, 1, 'Enchant Bracer - Minor Deflect', 7428, 'Trainer', [[10938, 'Lesser Magic Essence', 1]], null, { id: 6218, t: 'Runed Copper Rod', sp: 7421, mats: [[6217, 'Copper Rod', 1], [247786, 'Mote of Magic', 1]] }),
      step(2, 20, 0, 0, 'Disenchant green (or better) items', 0, 'Disenchant', [], 'Each disenchant is a skill point up to 20 (less often after, none after 60).'),
      step(20, 89, 70, 72, 'Enchant Bracer - Minor Deflect', 7428, 'Trainer', [[10938, 'Lesser Magic Essence', 70]]),
      step(89, 103, 16, 19, 'Enchant Chest - Minor Absorption', 7426, 'Trainer', [[10938, 'Lesser Magic Essence', 16]]),
      step(103, 132, 29, 29, 'Enchant 2H Weapon - Minor Impact', 7745, 'Trainer', [[10940, 'Strange Dust', 29], [10978, 'Small Glimmering Shard', 29]]),
      step(132, 164, 33, 34, 'Enchant Bracer - Lesser Stamina', 13501, 'Trainer', [[11083, 'Soul Dust', 33]], null, { id: 6339, t: 'Runed Silver Rod', sp: 7795, mats: [[6338, 'Silver Rod', 1], [10940, 'Strange Dust', 3], [10938, 'Lesser Magic Essence', 4], [1210, 'Shadowgem', 1]] }),
      step(164, 189, 26, 27, 'Enchant Boots - Lesser Agility', 13637, 'Trainer', [[11083, 'Soul Dust', 26]], null, { id: 11130, t: 'Runed Golden Rod', sp: 13628, mats: [[11128, 'Golden Rod', 1], [5500, 'Iridescent Pearl', 1], [11082, 'Greater Astral Essence', 1], [11083, 'Soul Dust', 1]] }),
      step(189, 214, 26, 28, 'Enchant Chest - Greater Intellect', 13663, 'Trainer', [[11134, 'Lesser Mystic Essence', 26]]),
      step(214, 239, 26, 27, 'Enchant Gloves - Agility', 13815, 'Trainer', [[11137, 'Vision Dust', 26]], null, { id: 11145, t: 'Runed Truesilver Rod', sp: 13702, mats: [[11144, 'Truesilver Rod', 1], [7971, 'Black Pearl', 1], [11135, 'Greater Mystic Essence', 1], [11137, 'Vision Dust', 1]] }),
      step(239, 268, 31, 34, 'Enchant Boots - Agility', 13935, 'Trainer', [[11175, 'Greater Nether Essence', 31]]),
      step(268, 300, 56, 67, 'Enchant Gloves - Minor Haste', 13948, 'Trainer', [[11178, 'Large Radiant Shard', 56], [8153, 'Wildvine', 56]]),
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
 * its crafts, plus its rod's materials while you don't have the rod: those are flagged tool), and
 * the Auction House list for all of them: every non-vendor material, less what you already have
 * (have: item ID → count in bags and bank).
 */
export function nextSteps(prof, skill, have = {}, count = SHOW_STEPS) {
  const at = stepAt(prof, skill);
  const steps = prof.steps.slice(at, at + count).map((s, i) => {
    const left = i === 0 ? craftsLeft(s, skill) : s.n;
    const mats = s.mats.map((m) => ({ ...m, need: s.n ? Math.ceil((m.n * left) / s.n) : 0, vendor: VENDOR.has(m.id) }));
    const rod = s.tool && !(have[s.tool.id] > 0);
    if (rod) for (const m of s.tool.mats) mats.push({ ...m, need: m.n, vendor: VENDOR.has(m.id), tool: true });
    return { ...s, left, mats, rod };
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
