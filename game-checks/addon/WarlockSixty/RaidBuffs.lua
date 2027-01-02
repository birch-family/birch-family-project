-- Raid buffs bar (part of JB Warlock Sixty): a vertical column of clickable boxes on the left
-- side of the screen, tuned for an Affliction Warlock in World of Warcraft: Forever.
--   1. Flask of Supreme Power      (bag count, click to drink, countdown + glow if missing/<5m)
--   2. Elixirs                     ("2/4" on you: Shadow Power, Greater Arcane, the Phalanx, any +2% crit one; hover for a box each)
--   3. Demonic Sacrifice           (click to cast, countdown + glow if missing/<5m)
--   4. Demon Armor                 (click to cast, countdown + glow if missing/<5m)
--   5. Major Spellstone            (bag count, click to apply or create, countdown + glow)
--   6. Wizard Oil                  (bag count, click to apply to main hand, countdown + glow)
--   7. Food (Well Fed)             (the bag food with the most Spell Damage, else Intellect, Stamina or
--                                   Spirit, read from its tooltip; count, click to eat, countdown + glow)
--   8. Soulstone                   (tracks cast/target + 30m cooldown; click to use or create)
--   9. Healthstones                (1 or 0 in your bags; in a party or raid, "3/5": who still needs one; Stones.lua)
--  10. Raid group buffs (X/Y)      (green/yellow/red summary; hover for missing list, click to post to party or raid chat)
--
-- On a Hunter the bar shows Hunter boxes instead (HUNTER_SLOTS below), which follow what the
-- character knows as it levels: Aspect (Hawk, or Monkey before 10), Pet (call, revive or
-- mend), Pet happiness (its happiness face, and a click feeds it the best food it eats), Ammo
-- (count, click to equip the best), Agility (elixir or scroll) and Food (the bag food
-- with the most Agility, else Attack Power, else Stamina, read from its tooltip).
--
-- On a Mage it shows Mage boxes (MAGE_SLOTS below). Arcane Intellect has a box of its own, so it isn't in
-- the raid buffs summary. Boxes with `appear` stay out of the bar until they're of use: the spell or
-- talent is learned, a profession's tracking is there, or the elixir is in the bags.
--
-- Any other class gets what suits everyone: the Food box, for the stats that class wants (OTHER_FOOD),
-- and the raid buffs summary with the buffs it can use.
--
-- Clickable boxes use Blizzard's SecureActionButtonTemplate so clicking never taints the UI.
-- Secure macro attributes only update out of combat; timers, counts and glows update anytime.
-- Shift-drag a box, or drag the bar's edge or header, to move it; toggle with /w60 buffs or the JB right-click menu.

local _, ns = ...
ns = ns or {}

local SIZE = 36
local GAP = 4
local PAD = 5
local HEAD = 14
local LOW_SECS = 300 -- glow when missing or under 5 minutes remaining

local SLOTS = {
  {
    id = "flask", label = "Flask of Supreme Power", kind = "item",
    items = { { 13512, "Flask of Supreme Power" }, { "Flask of Natural Aggression" } },
    auras = { "supreme power", "natural aggression" },
    spellIDs = { 17628 },
    raidOnlyGlow = true,
    icon = "Interface\\Icons\\INV_Potion_41",
  },
  {
    -- "2/4": how many of these are on you. Hovering opens a row with a box for each (buildElixirs).
    id = "elixir", label = "Elixirs", kind = "elixirs",
    elixirs = {
      { label = "Elixir of Shadow Power", items = { { 9264, "Elixir of Shadow Power" } }, auras = { "shadow power" }, spellIDs = { 11474 },
        icon = "Interface\\Icons\\INV_Potion_46" },
      { label = "Greater Arcane Elixir", items = { { 13454, "Greater Arcane Elixir" } }, auras = { "greater arcane elixir" }, spellIDs = { 17539 },
        icon = "Interface\\Icons\\INV_Potion_25" },
      { label = "Elixir of the Phalanx", items = { { 250329, "Elixir of the Phalanx" } }, auras = { "phalanx" }, spellIDs = {},
        icon = "Interface\\Icons\\INV_Potion_43" },
      -- Any of the five with +2% crit, as only one's crit counts. The stat on it stands in for a raid buff that isn't on
      -- you (raid = its camp kind in RAID_BUFFS); those that can come first. "Elixir of the Sages" (13447) has no crit.
      { label = "Crit elixir (+2%)", icon = "Interface\\Icons\\INV_Potion_32",
        items = { { 250337, "Elixir of the Owl" }, { 250338, "Elixir of Sages" }, { 250348, "Elixir of the Whale" },
          { 13452, "Elixir of the Mongoose" }, { 250351, "Elixir of the Grizzly" } },
        any = {
          { raid = "int", auras = { "elixir of the owl" }, spellIDs = {} },
          { raid = "spirit", auras = { "elixir of sages" }, spellIDs = {} },
          { raid = "spirit", auras = { "elixir of the whale" }, spellIDs = {} },
          { auras = { "elixir of the mongoose" }, spellIDs = { 17538 } },
          { auras = { "elixir of the grizzly" }, spellIDs = {} },
        } },
    },
    raidOnlyGlow = true,
    icon = "Interface\\Icons\\INV_Potion_46",
  },
  {
    id = "sacrifice", label = "Demonic Sacrifice", kind = "spell",
    spell = "Demonic Sacrifice", spellID = 18788,
    auras = { "touch of shadow", "burning wish", "fel stamina", "fel energy", "demonic sacrifice", "sacrifice", "demonic pact" },
    spellIDs = { 18791, 18789, 18790, 18792, 18788 },
    icon = "Interface\\Icons\\Spell_Shadow_PsychicScream",
  },
  {
    id = "armor", label = "Demon Armor", kind = "spell",
    spell = "Demon Armor", spellID = 11735,
    auras = { "demon armor", "demon skin", "fel armor" },
    ranks = { 11735, 11734, 11733, 1086, 706 }, -- best first: cast by number (in 1.32.1 a click on "/cast Demon Armor" did nothing)
    spellIDs = { 11735, 11734, 11733, 706, 696, 687 },
    icon = "Interface\\Icons\\Spell_Shadow_RagingScream",
  },
  {
    id = "spellstone", label = "Major Spellstone", kind = "spellstone",
    items = { { 13603, "Major Spellstone" }, { 13602, "Greater Spellstone" }, { 5522, "Spellstone" } },
    auras = { "spellstone" },
    weaponMatch = "spellstone",
    -- Forever can give a stone an ID that isn't in the list above: any bag item whose name contains
    -- this is used instead, by its own item ID, so the click applies it like Wizard Oil.
    bagMatch = "spellstone",
    fallbackSpell = "Create Spellstone",
    icon = "Interface\\Icons\\INV_Misc_Gem_Sapphire_01",
  },
  {
    id = "oil", label = "Wizard Oil", kind = "oil",
    items = {
      { 20749, "Brilliant Wizard Oil" },
      { 23123, "Blessed Wizard Oil" },
      { 20750, "Wizard Oil" },
      { 20746, "Lesser Wizard Oil" },
      { 20744, "Minor Wizard Oil" },
    },
    weaponEnchant = true,
    countCharges = true,
    defaultDur = 1800,
    icon = "Interface\\Icons\\INV_Potion_105",
  },
  {
    id = "food", label = "Food (Well Fed)", kind = "food",
    stats = { "spell damage", "intellect", "stamina", "spirit" }, -- best first
    auras = { "well fed", "runn tum tuber", "mana regeneration", "increased intellect", "increased spell" },
    fixedIcon = true,
    icon = "Interface\\Icons\\Spell_Misc_Food",
  },
  {
    id = "soulstone", label = "Soulstone", kind = "soulstone",
    items = {
      { 16896, "Major Soulstone" },
      { 16895, "Greater Soulstone" },
      { 16893, "Soulstone" },
      { 16892, "Lesser Soulstone" },
      { 5232,  "Minor Soulstone" },
    },
    fallbackSpell = "Create Soulstone",
    fixedIcon = true,
    noLowGlow = true,
    icon = "Interface\\Icons\\Spell_Shadow_SoulGem",
  },
  {
    id = "stones", label = "Healthstones", kind = "stones", -- (Stones.lua)
    fixedIcon = true,
    icon = "Interface\\Icons\\INV_Stone_04",
  },
}

-- Hunter boxes. spells: candidates, best first, each with every rank's spell ID (the first one the
-- character knows is cast). learn: what the tooltip says before any is known.
local HUNTER_SLOTS = {
  {
    id = "aspect", label = "Aspect", kind = "spell",
    spells = {
      { name = "Aspect of the Hawk", ids = { 13165, 14318, 14319, 14320, 14321, 14322, 25296 } },
      { name = "Aspect of the Monkey", ids = { 13163 } },
    },
    learn = "Aspect of the Monkey at level 4, Aspect of the Hawk at 10",
    auras = { "aspect of the hawk", "aspect of the monkey" },
    icon = "Interface\\Icons\\Spell_Nature_RavenForm",
  },
  {
    id = "pet", label = "Pet", kind = "pet",
    learn = "Tame Beast and Call Pet from the hunter pet quests at level 10",
    fixedIcon = true,
    icon = "Interface\\Icons\\Ability_Hunter_BeastCall",
  },
  {
    id = "feed", label = "Pet happiness (Feed Pet)", kind = "feed",
    learn = "Feed Pet, with your first pet from the hunter pet quests at level 10",
    fixedIcon = true,
    icon = "Interface\\Icons\\Ability_Hunter_BeastTraining",
  },
  {
    id = "ammo", label = "Ammo", kind = "ammo",
    lowAmmo = 200,
    icon = "Interface\\Icons\\INV_Ammo_Arrow_01",
  },
  {
    id = "agility", label = "Agility (elixir or scroll)", kind = "item",
    items = {
      { 13452, "Elixir of the Mongoose" }, { 9187, "Elixir of Greater Agility" }, { 8949, "Elixir of Agility" },
      { 3390, "Elixir of Lesser Agility" }, { 2457, "Elixir of Minor Agility" },
      { 10309, "Scroll of Agility IV" }, { 4425, "Scroll of Agility III" }, { 1477, "Scroll of Agility II" },
      { 3012, "Scroll of Agility" },
    },
    auras = { "mongoose", "agility" },
    raidOnlyGlow = true,
    icon = "Interface\\Icons\\INV_Potion_32",
  },
  {
    id = "food", label = "Food (Well Fed)", kind = "food",
    stats = { "agility", "attack power", "stamina" }, -- best first
    restWhenNone = true, -- no glow with no stat food in the bags
    auras = { "well fed" },
    fixedIcon = true,
    icon = "Interface\\Icons\\Spell_Misc_Food",
  },
}

-- Mage boxes. appear: not in the bar until it's of use (see `wanted`). Spell levels are Forever's (trainer).
local MAGE_SLOTS = {
  {
    id = "intellect", label = "Arcane Intellect", kind = "spell",
    spells = { { name = "Arcane Intellect", ids = { 1459, 1460, 1461, 10156, 10157 } } },
    onSelf = true, -- (with a friend targeted it would go to them)
    learn = "Arcane Intellect, from a mage trainer",
    camp = "int", -- a camp's Intellect doesn't stack with it, so that fills this box
    auras = { "arcane intellect", "arcane brilliance", "dalaran intellect", "dalaran brilliance" },
    spellIDs = { 1459, 1460, 1461, 10156, 10157, 23028 },
    icon = "Interface\\Icons\\Spell_Holy_MagicalSentry",
  },
  {
    -- Best first for Arcane: Frost Armor, Ice Armor from 30, then Mage Armor from 34 (half of your mana
    -- regeneration goes on while casting). Any of them up counts; the click casts the first one known.
    id = "armor", label = "Armor", kind = "spell",
    spells = {
      { name = "Mage Armor", ids = { 6117, 22782, 22783 } },
      { name = "Ice Armor", ids = { 7302, 7320, 10219, 10220 } },
      { name = "Frost Armor", ids = { 168, 7300, 7301 } },
    },
    learn = "Frost Armor, from a mage trainer",
    auras = { "mage armor", "ice armor", "frost armor" },
    icon = "Interface\\Icons\\Spell_Frost_FrostArmor02",
  },
  {
    id = "tracking", label = "Herb and ore tracking", kind = "tracking", appear = true,
    -- Only one of these can be on at a time, and dying switches it off.
    tracks = { { name = "Find Herbs", ids = { 2383, 8387 } }, { name = "Find Minerals", ids = { 2580, 8388 } } },
    icon = "Interface\\Icons\\INV_Misc_Flower_02",
  },
  {
    id = "gem", label = "Mana gem", kind = "gem", appear = true,
    gems = { -- best first: the spell that makes it, and the gem
      { name = "Conjure Mana Ruby", ids = { 10054 }, item = 8008, gem = "Mana Ruby" },
      { name = "Conjure Mana Citrine", ids = { 10053 }, item = 8007, gem = "Mana Citrine" },
      { name = "Conjure Mana Jade", ids = { 3552 }, item = 5513, gem = "Mana Jade" },
      { name = "Conjure Mana Agate", ids = { 759 }, item = 5514, gem = "Mana Agate" },
    },
    icon = "Interface\\Icons\\INV_Misc_Gem_Emerald_01",
  },
  {
    id = "pom", label = "Presence of Mind", kind = "spell", appear = true, cooldown = true,
    spells = { { name = "Presence of Mind", ids = { 12043 } } },
    auras = { "presence of mind" }, spellIDs = { 12043 },
    icon = "Interface\\Icons\\Spell_Nature_EnchantArmor",
  },
  {
    id = "power", label = "Arcane Power", kind = "spell", appear = true, cooldown = true,
    spells = { { name = "Arcane Power", ids = { 12042 } } },
    auras = { "arcane power" }, spellIDs = { 12042 },
    icon = "Interface\\Icons\\Spell_Nature_Lightning",
  },
  {
    id = "elixir", label = "Arcane elixir", kind = "item", appear = true,
    items = { { 13454, "Greater Arcane Elixir" }, { 9155, "Arcane Elixir" }, { "Lesser Arcane Elixir" }, { "Minor Arcane Elixir" } },
    auras = { "arcane elixir" },
    raidOnlyGlow = true,
    icon = "Interface\\Icons\\INV_Potion_30",
  },
  SLOTS[1], -- the flask
  SLOTS[6], -- Wizard Oil
  {
    id = "food", label = "Food (Well Fed)", kind = "food",
    stats = { "spell damage", "intellect", "stamina", "spirit" }, -- best first
    restWhenNone = true, -- no glow with no stat food in the bags
    auras = { "well fed" },
    fixedIcon = true,
    icon = "Interface\\Icons\\Spell_Misc_Food",
  },
}
local MAGE_APPEAR = { flask = true, oil = true } -- (shared with the Warlock's bar, where they always show)

-- Every other class: food only, with the stats it wants, best first.
local OTHER_FOOD = {
  PRIEST = { "spell damage", "intellect", "spirit", "stamina" },
  WARRIOR = { "strength", "attack power", "agility", "stamina" },
  ROGUE = { "agility", "attack power", "strength", "stamina" },
}
-- Paladin, Shaman and Druid can be anything, so whichever stat food is carried counts.
local ANY_FOOD = { "strength", "agility", "attack power", "spell damage", "intellect", "stamina", "spirit" }
local function otherSlots(class)
  return { {
    id = "food", label = "Food (Well Fed)", kind = "food",
    stats = OTHER_FOOD[class] or ANY_FOOD,
    restWhenNone = true, -- no glow with no stat food in the bags
    auras = { "well fed" },
    fixedIcon = true,
    icon = "Interface\\Icons\\Spell_Misc_Food",
  } }
end

local PET_SPELLS = {
  call = { 883 }, revive = { 982 }, feed = { 6991 },
  mend = { 136, 3111, 3661, 3662, 13542, 13543, 13544 },
}

-- Foods a pet eats, by diet (what GetPetFoodTypes says it eats): vendor food and raw meat and
-- fish from leveling. The Feed Pet box feeds the highest-level one in the bags the pet still eats
-- (a pet refuses food 30 or more levels below it) and keeps Well Fed food for the Hunter.
local PET_FOOD = {}
for diet, ids in pairs({
  meat = { 117, 2287, 3770, 3771, 4599, 8952, 769, 2672, 2673, 2674, 2677, 729, 731, 1015, 3173, 3712, 3730, 3731,
    4739, 5469, 12037, 12184, 12203, 12204, 12205, 12208, 5467, 2924, 1081, 5465, 3404 },
  fish = { 787, 4592, 4593, 4594, 8957, 21552, 6290, 6291, 6303, 6289, 6308, 6317, 8365, 13754, 13758, 13760 },
  bread = { 4540, 4541, 4542, 4544, 4601, 8950 },
  cheese = { 2070, 414, 422, 1707, 3927, 8932 },
  fruit = { 4536, 4537, 4538, 4539, 4602, 8953 },
  fungus = { 4604, 4605, 4606, 4607, 4608, 8948 },
}) do
  for _, id in ipairs(ids) do PET_FOOD[id] = diet end
end

local SOULSTONE_SPELLS = {
  [20765] = true, [20764] = true, [20763] = true, [20762] = true, [20707] = true,
}
local SOULSTONE_CD = 1800 -- 30-minute Soulstone cooldown

-- Universal Horde / Forever caster raid buffs, matching single-target, group-wide and variant names + spell IDs.
local RAID_BUFFS = {
  {
    name = "Arcane Intellect",
    camp = "int",
    match = { "arcane intellect", "arcane brilliance", "dalaran intellect", "dalaran brilliance" },
    spellIDs = { 1459, 1460, 1461, 10156, 10157, 23028, 27126, 27127, 42995, 43002, 61024, 61316 },
  },
  {
    name = "Power Word: Fortitude",
    camp = "fort",
    match = { "power word: fortitude", "prayer of fortitude", "fortitude" },
    spellIDs = { 1243, 1244, 1245, 2791, 10937, 10938, 21562, 21564, 25389, 25392, 48161, 48162 },
  },
  {
    name = "Mark of the Wild",
    camp = "wild",
    match = { "mark of the wild", "gift of the wild" },
    spellIDs = { 1126, 5232, 6756, 5234, 8907, 9884, 9885, 21849, 21850, 26990, 26991, 48469, 48470 },
  },
  {
    name = "Divine Spirit",
    camp = "spirit",
    match = { "divine spirit", "prayer of spirit" },
    spellIDs = { 14752, 14818, 14819, 27841, 27681, 25312, 32999, 48073, 48074 },
  },
  {
    name = "Blessing of Kings",
    camp = "kings",
    match = { "blessing of kings", "greater blessing of kings" },
    spellIDs = { 20217, 25898 },
  },
  {
    name = "Blessing of Wisdom",
    camp = "wisdom",
    match = { "blessing of wisdom", "greater blessing of wisdom", "blessing of salvation", "greater blessing of salvation" },
    spellIDs = { 19742, 19850, 19852, 19853, 19854, 25290, 25894, 25918, 1038, 25895, 27142, 27143, 48936, 48938 },
  },
}

-- Hunters swap Divine Spirit (Spirit) for Blessing of Might.
local HUNTER_RAID_BUFFS = { RAID_BUFFS[1], RAID_BUFFS[2], RAID_BUFFS[3], RAID_BUFFS[5],
  {
    name = "Blessing of Might",
    camp = "might",
    match = { "blessing of might", "greater blessing of might" },
    spellIDs = { 19740, 19834, 19835, 19836, 19837, 19838, 25291, 25782, 25916 },
  },
  RAID_BUFFS[6],
}

-- The raid buffs another class can use: no mana buffs for Warriors and Rogues, no Might for casters.
local function otherRaidBuffs(class)
  if class == "PRIEST" then return RAID_BUFFS end
  -- (Arcane Intellect has its own box)
  if class == "MAGE" then return { RAID_BUFFS[2], RAID_BUFFS[3], RAID_BUFFS[4], RAID_BUFFS[5], RAID_BUFFS[6] } end
  if class == "WARRIOR" or class == "ROGUE" then
    return { RAID_BUFFS[2], RAID_BUFFS[3], RAID_BUFFS[5], HUNTER_RAID_BUFFS[5] }
  end
  return HUNTER_RAID_BUFFS
end

-- Camp buffs (WoW: Forever camping): an hour-long buff from a profession's camp object next to a
-- campfire. Each one doesn't stack with a class buff, so it fills that buff's place in the raid list
-- (First Aid Kit: Stamina, for Power Word: Fortitude). Camp buffs that stand in for none of the
-- list's buffs (Sharpening Wheel's Strength, Camp Chair's crit; Might on a Warlock) are listed
-- under it with a gold star and what they do.
-- Guides give the objects, their stats and a few spell IDs, but not the buffs' names in game, so a
-- camp buff is recognised by those IDs or by name, and what it covers is read from its own tooltip
-- text (the stat it raises). What was seen goes to the diagnostics (diag.camp).
local CAMP_IDS = {
  [1229741] = true, -- Camp Benefits
  [1229513] = true, -- Boosted Intellect (Herbalism)
  [1230164] = true, -- Mining: attack power
  [1229519] = true, -- Skinning: crit
  [1229718] = true, -- Tailoring: Spirit
  [1307229] = true, [1307234] = true, [1307239] = true, [1307240] = true, [1307244] = true, [1307245] = true,
  [1307251] = true, [1307254] = true, [1307259] = true, [1307392] = true, [1307247] = true,
}
local CAMP_NOT = { [1229739] = true, [1229451] = true } -- Welcoming Campfire (the sit timer), Boosted Rest
local CAMP_NAMES = {
  "camp", "boosted", "first aid kit", "toxin study", "plague doctor", "mana well", "fermenter",
  "alchemy laboratory", "sharpening wheel", "master forge", "enchanted lute", "arcane salvager", "arcane forge",
  "incense", "greenhouse", "seed hybridizer", "lodestone", "rock garden", "molten foundry", "field guide",
  "trapper's workbench", "faction banner", "spinning wheel", "fish bowl", "fishing rack", "fishing hut",
}
local CAMP_EXACT = { anvil = true, loom = true }
local STAR = "|TInterface\\TargetingFrame\\UI-RaidTargetingIcon_1:14:14|t"

local bar, raidBtn
local buttons = {}
local state = {} -- per-slot live state: { active, exp, dur, matched, count, bestName, icon, macro, missing }
local raidState = { have = 0, total = #RAID_BUFFS, list = {} }
local dirtyAttrs = false
local scanTip

-- refresh() reads every aura, the bags, the main-hand tooltip and (for the Soulstone box) every
-- raid member's auras. Events that trigger it (UNIT_AURA, SPELL_UPDATE_COOLDOWN, bag updates) can
-- fire many times a second in a raid, so the expensive reads are cached until what they depend on
-- changes, and refreshes are throttled (see requestRefresh).
local bagCache = {}                      -- scanItems results per item list, until bags change
local mhTextCache, mhTextAt = nil, 0     -- main-hand tooltip text, until gear changes (max 30s)
local ssHolder, ssHolderAt = nil, -math.huge -- who holds Soulstone Resurrection, for 5s
local SS_HOLDER_TTL = 5
local function forgetBags() bagCache = {} end
local function forgetGear() mhTextCache = nil; bagCache = {} end
local function forgetSoulstoneHolder() ssHolderAt = -math.huge end

local function opt()
  WarlockSixtyDB = WarlockSixtyDB or {}
  WarlockSixtyDB.opt = WarlockSixtyDB.opt or {}
  if WarlockSixtyDB.opt.raidBuffs == nil then WarlockSixtyDB.opt.raidBuffs = true end
  return WarlockSixtyDB.opt
end

local function say(m)
  if ns.say then ns.say(m) else DEFAULT_CHAT_FRAME:AddMessage("|cff8788eeWarlock Sixty:|r " .. m) end
end

-- ---------- game API helpers (classic + newer clients) ----------
local function inRaid()
  return (IsInRaid and IsInRaid()) and true or false
end

local function inGroup()
  if IsInGroup and IsInGroup() then return true end
  if GetNumGroupMembers and (GetNumGroupMembers() or 0) > 1 then return true end
  if GetNumPartyMembers and (GetNumPartyMembers() or 0) > 0 then return true end
  return false
end

--- Your group's own chat: the raid's, the party's, or that of a group WoW put together. Nil without a group.
function ns.groupChat()
  if IsInGroup and LE_PARTY_CATEGORY_INSTANCE and IsInGroup(LE_PARTY_CATEGORY_INSTANCE) then return "INSTANCE_CHAT" end
  return inRaid() and "RAID" or inGroup() and "PARTY" or nil
end

local function sendChat(msg, channel)
  local fn = (C_ChatInfo and C_ChatInfo.SendChatMessage) or SendChatMessage
  if not fn then return false end
  local ok = pcall(fn, msg, channel)
  return ok
end

local function itemCount(key, includeCharges)
  local get = (C_Item and C_Item.GetItemCount) or GetItemCount
  if not get then return 0 end
  local ok, n = pcall(get, key, false, includeCharges and true or false)
  return (ok and type(n) == "number") and n or 0
end

local function itemIcon(key)
  if C_Item and C_Item.GetItemIconByID and type(key) == "number" then
    local ok, ic = pcall(C_Item.GetItemIconByID, key)
    if ok and ic then return ic end
  end
  local get = (C_Item and C_Item.GetItemInfo) or GetItemInfo
  if get then
    local ok, _, _, _, _, _, _, _, _, _, ic = pcall(get, key)
    if ok and ic then return ic end
  end
  if GetItemIcon then
    local ok, ic = pcall(GetItemIcon, key)
    if ok and ic then return ic end
  end
end

local function spellIcon(id, name)
  if C_Spell and C_Spell.GetSpellInfo then
    local ok, info = pcall(C_Spell.GetSpellInfo, id or name)
    if ok and info and info.iconID then return info.iconID end
  end
  if GetSpellInfo then
    local ok, _, _, ic = pcall(GetSpellInfo, id or name)
    if ok and ic then return ic end
  end
end

local function isSecret(v)
  return issecretvalue ~= nil and issecretvalue(v) and true or false
end

local function safeStr(v)
  if v == nil or isSecret(v) or type(v) ~= "string" then return nil end
  local ok, low = pcall(string.lower, v)
  return ok and v or nil, ok and low or nil
end

local function safeNum(v)
  if v == nil or isSecret(v) then return 0 end
  local ok, n = pcall(tonumber, v)
  return (ok and type(n) == "number") and n or 0
end

local function itemCooldown(id)
  local bestS, bestD = 0, 0
  local function tryFn(fn)
    if not fn then return end
    local ok, start, dur = pcall(fn, id)
    if not ok then return end
    local s, d = safeNum(start), safeNum(dur)
    if s > 0 and d > 1.5 and (s + d) > (bestS + bestD) then
      bestS, bestD = s, d
    end
  end
  tryFn(C_Item and C_Item.GetItemCooldown)
  tryFn(C_Container and C_Container.GetItemCooldown)
  tryFn(GetItemCooldown)
  return bestS, bestD
end

-- Scan actual bag slots for a Soulstone cooldown (matches Blizzard's bag tooltip directly).
local function bagItemCooldown(entries)
  local numSlots = (C_Container and C_Container.GetContainerNumSlots) or GetContainerNumSlots
  local getId = (C_Container and C_Container.GetContainerItemID) or GetContainerItemID
  local getCd = (C_Container and C_Container.GetContainerItemCooldown) or GetContainerItemCooldown
  if not numSlots or not getId or not getCd then return 0, 0 end
  local want = {}
  for _, e in ipairs(entries or {}) do
    if type(e[1]) == "number" then want[e[1]] = true end
  end
  local bestS, bestD = 0, 0
  for bag = 0, 4 do
    local okN, n = pcall(numSlots, bag)
    if okN and type(n) == "number" then
      for slot = 1, n do
        local okI, id = pcall(getId, bag, slot)
        if okI and id and want[id] then
          local okC, start, dur = pcall(getCd, bag, slot)
          if okC then
            local s, d = safeNum(start), safeNum(dur)
            if s > 0 and d > 1.5 and (s + d) > (bestS + bestD) then
              bestS, bestD = s, d
            end
          end
        end
      end
    end
  end
  return bestS, bestD
end

-- Read all helpful auras on a unit into { name, lower, icon, dur, exp, spellId }, plus whether any
-- aura had a restricted/secret value in combat (so we never drop buffs on a partial combat scan).
local function readUnitAuras(unit)
  local out, hadSecret = {}, false
  if C_UnitAuras and C_UnitAuras.GetAuraDataByIndex then
    for i = 1, 60 do
      local ok, a = pcall(C_UnitAuras.GetAuraDataByIndex, unit, i, "HELPFUL")
      if not ok then hadSecret = true; break end
      if not a then break end
      local name, lower = safeStr(a.name)
      local sid = safeNum(a.spellId)
      if name or sid > 0 then
        out[#out + 1] = {
          name = name or "", lower = lower or "",
          icon = (not isSecret(a.icon)) and a.icon or nil,
          dur = safeNum(a.duration),
          exp = safeNum(a.expirationTime),
          spellId = sid,
          index = i,
          aura = safeNum(a.auraInstanceID),
        }
      end
      if not name then hadSecret = true end
    end
  elseif UnitBuff then
    for i = 1, 60 do
      local ok, rawName, rawIcon, _, _, rawDur, rawExp, _, _, _, rawSpellId = pcall(UnitBuff, unit, i)
      if not ok then hadSecret = true; break end
      if rawName == nil then break end
      local name, lower = safeStr(rawName)
      local sid = safeNum(rawSpellId)
      if name or sid > 0 then
        out[#out + 1] = {
          name = name or "", lower = lower or "",
          icon = (not isSecret(rawIcon)) and rawIcon or nil,
          dur = safeNum(rawDur),
          exp = safeNum(rawExp),
          spellId = sid,
          index = i,
        }
      end
      if not name then hadSecret = true end
    end
  end
  return out, hadSecret
end

local function readPlayerAuras()
  return readUnitAuras("player")
end

local function findAura(auras, patterns, spellIDs)
  if spellIDs then
    for _, a in ipairs(auras) do
      if a.spellId and a.spellId > 0 then
        for _, sid in ipairs(spellIDs) do
          if a.spellId == sid then return a end
        end
      end
    end
  end
  if patterns then
    for _, a in ipairs(auras) do
      for _, pat in ipairs(patterns) do
        if a.lower:find(pat, 1, true) then return a end
      end
    end
  end
  -- Direct spell-ID fallback (works even if an earlier combat aura was restricted).
  if spellIDs and C_UnitAuras and C_UnitAuras.GetPlayerAuraBySpellID then
    for _, sid in ipairs(spellIDs) do
      local ok, a = pcall(C_UnitAuras.GetPlayerAuraBySpellID, sid)
      if ok and a then
        local name, lower = safeStr(a.name)
        return {
          name = name or "", lower = lower or "",
          icon = (not isSecret(a.icon)) and a.icon or nil,
          dur = safeNum(a.duration),
          exp = safeNum(a.expirationTime),
          spellId = sid,
        }
      end
    end
  end
  return nil
end

-- Find anyone in the player's party/raid (or self) who currently has Soulstone Resurrection.
local function scanSoulstoneHolder(withGroup)
  local units = {}
  if not withGroup then
    units[1] = "player"
  else
    local n = (GetNumGroupMembers and GetNumGroupMembers()) or 0
    if inRaid() then
      for i = 1, math.min(n, 40) do units[#units + 1] = "raid" .. i end
    elseif n > 1 then
      for i = 1, math.min(n - 1, 4) do units[#units + 1] = "party" .. i end
    end
  end
  for _, u in ipairs(units) do
    if not UnitExists or UnitExists(u) then
      local uAuras = readUnitAuras(u)
      for _, a in ipairs(uAuras) do
        if a.lower:find("soulstone resurrection", 1, true) then
          local who = (UnitName and UnitName(u)) or u
          return who, a.exp, a.dur
        end
      end
    end
  end
  return nil, 0, 0
end

-- The player's own buff is read every time (one unit); the rest of the group at most every 5s.
local function findSoulstoneHolder()
  local who, exp, dur = scanSoulstoneHolder(false)
  if who then return who, exp, dur end
  local gt = (GetTime and GetTime()) or 0
  if gt - ssHolderAt >= SS_HOLDER_TTL then
    ssHolder = { scanSoulstoneHolder(true) }
    ssHolderAt = gt
  end
  return ssHolder[1], ssHolder[2], ssHolder[3]
end

-- Hidden scanning tooltip to inspect main-hand weapon imbue text when needed (e.g. Wizard Oil vs Spellstone).
local function ensureScanTip()
  if scanTip == nil and CreateFrame and UIParent then
    local ok, tip = pcall(CreateFrame, "GameTooltip", "JBRaidBuffsScanTip", nil, "GameTooltipTemplate")
    scanTip = ok and tip or false
    if scanTip and scanTip.SetOwner then scanTip:SetOwner(UIParent, "ANCHOR_NONE") end
  end
  return scanTip or nil
end

-- The scanning tooltip's lines, in lower case, after `set` filled it.
local function scanTipText(set, ...)
  local tip = ensureScanTip()
  if not tip or not tip[set] then return "" end
  if tip.SetOwner then pcall(tip.SetOwner, tip, UIParent, "ANCHOR_NONE") end
  tip:ClearLines()
  local ok = pcall(tip[set], tip, ...)
  if not ok then return "" end
  local lines = {}
  local n = (tip.NumLines and tonumber(tip:NumLines())) or 0
  for i = 1, n do
    local fs = _G["JBRaidBuffsScanTipTextLeft" .. i]
    local t = fs and fs.GetText and fs:GetText()
    if type(t) == "string" and t ~= "" and not isSecret(t) then lines[#lines + 1] = t:lower() end
  end
  return table.concat(lines, "\n")
end

-- ---------- camp buffs ----------
local campDesc, campDescN = {}, 0 -- what each camp buff does, read once per buff applied

local function isCamp(a)
  if a.spellId and CAMP_NOT[a.spellId] then return false end
  if a.lower == "welcoming campfire" or a.lower == "boosted rest" then return false end
  if a.spellId and CAMP_IDS[a.spellId] then return true end
  if a.lower == "" then return false end
  if CAMP_EXACT[a.lower] then return true end
  for _, pat in ipairs(CAMP_NAMES) do
    if a.lower:find(pat, 1, true) then return true end
  end
  return false
end

-- A camp buff's own tooltip text past its name (the game's words, so the amount fits the level), or
-- else its spell's description.
local function campText(a)
  local key = tostring(a.spellId or 0) .. a.lower .. "@" .. tostring(a.exp or 0)
  if campDesc[key] then return campDesc[key] end
  local parts = {}
  -- 1. the game's tooltip data (as for food): reliable on Forever's client
  if C_TooltipInfo and a.index then
    local tries = {}
    if a.aura and a.aura > 0 and C_TooltipInfo.GetUnitBuffByAuraInstanceID then
      tries[#tries + 1] = { C_TooltipInfo.GetUnitBuffByAuraInstanceID, "player", a.aura }
    end
    if C_TooltipInfo.GetUnitAura then tries[#tries + 1] = { C_TooltipInfo.GetUnitAura, "player", a.index, "HELPFUL" } end
    if C_TooltipInfo.GetUnitBuff then tries[#tries + 1] = { C_TooltipInfo.GetUnitBuff, "player", a.index } end
    for _, t in ipairs(tries) do
      if #parts == 0 then
        local ok, data = pcall(t[1], t[2], t[3], t[4])
        if ok and type(data) == "table" and type(data.lines) == "table" then
          for i = 2, #data.lines do
            local line = data.lines[i] and safeStr(data.lines[i].leftText)
            if line and line ~= "" and not line:lower():find("remaining", 1, true) then parts[#parts + 1] = line end
          end
        end
      end
    end
  end
  -- 2. a hidden tooltip (it needs an owner each time: a hidden tooltip loses it)
  local tip = #parts == 0 and a.index and ensureScanTip()
  if tip then
    for _, set in ipairs({ { "SetUnitAura", "player", a.index, "HELPFUL" }, { "SetUnitBuff", "player", a.index } }) do
      if #parts == 0 and tip[set[1]] then
        if tip.SetOwner then pcall(tip.SetOwner, tip, UIParent, "ANCHOR_NONE") end
        tip:ClearLines()
        if pcall(tip[set[1]], tip, set[2], set[3], set[4]) then
          local n = (tip.NumLines and tonumber(tip:NumLines())) or 0
          for i = 2, n do
            local fs = _G["JBRaidBuffsScanTipTextLeft" .. i]
            local t = fs and fs.GetText and fs:GetText()
            if type(t) == "string" and t ~= "" and not isSecret(t) and not t:lower():find("remaining", 1, true) then
              parts[#parts + 1] = t
            end
          end
        end
      end
    end
  end
  local text = table.concat(parts, "\n")
  if text == "" and a.spellId and a.spellId > 0 then
    local fn = (C_Spell and C_Spell.GetSpellDescription) or GetSpellDescription
    if fn then
      local ok, d = pcall(fn, a.spellId)
      if ok and type(d) == "string" and not isSecret(d) then text = d end
    end
  end
  if text ~= "" then
    if campDescN > 50 then campDesc, campDescN = {}, 0 end
    campDesc[key], campDescN = text, campDescN + 1
  end
  return text
end

--- Which raid buffs a camp buff stands in for, from its name and what it does: a set of the
--- RAID_BUFFS camp kinds (fort, int, spirit, wild, kings, wisdom, might). Strength and crit
--- stand in for none of them.
local function campKinds(text)
  local t = text:lower()
  local k = {}
  if t:find("attack power", 1, true) then k.might = true end
  if t:find("mana", 1, true) and (t:find("every 5", 1, true) or t:find("per 5", 1, true) or t:find("5 sec", 1, true)) then k.wisdom = true end
  if t:find("armor", 1, true) then k.wild = true end
  if not k.wild and t:find("%d+%%") and (t:find("stat", 1, true) or t:find("attribute", 1, true)) then k.kings = true end
  if t:find("stamina", 1, true) then k.fort = true end
  if t:find("intellect", 1, true) then k.int = true end
  if t:find("spirit", 1, true) then k.spirit = true end
  return k
end

-- Forever's "Camp Benefits" is one buff holding several: "Gained the following camp benefits:" then
-- a line each, "First Aid Kit: Stamina increased by 8." Returns { { name, text } } (none when the
-- text isn't a list like that).
local function campBenefits(text)
  local out = {}
  for line in (text or ""):gsub("\r", ""):gmatch("[^\n]+") do
    line = line:gsub("^%s+", ""):gsub("%s+$", "")
    local name, what = line:match("^([^:]+):%s*(.+)$")
    local lower = name and name:lower() or ""
    if name and #name <= 40 and not lower:find("camp benefit", 1, true) and not lower:find("following", 1, true) then
      out[#out + 1] = { name = name, text = what }
    end
  end
  return out
end

local function tidy(text)
  return ((text or ""):gsub("\r", ""):gsub("\n+", " "):gsub("^%s+", ""):gsub("%s+$", ""))
end

--- The camp buffs among the player's auras, one per benefit (a Camp Benefits buff splits into the
--- benefits it lists): { name, text (what it does), exp, kinds, spellId, from (the buff it's in) }.
local function readCampBuffs(auras)
  local out = {}
  for _, a in ipairs(auras) do
    if isCamp(a) then
      local text = campText(a)
      local name = a.name ~= "" and a.name or ("Camp buff " .. tostring(a.spellId))
      local list = campBenefits(text)
      if #list > 0 then
        for _, b in ipairs(list) do
          out[#out + 1] = { name = b.name, text = b.text, exp = a.exp or 0, spellId = a.spellId, from = name,
            kinds = campKinds(b.name:lower() .. " " .. b.text) }
        end
      else
        out[#out + 1] = { name = name, text = tidy(text), exp = a.exp or 0, spellId = a.spellId,
          kinds = campKinds(a.lower .. " " .. text) }
      end
    end
  end
  return out
end

local function readMainHandText()
  if not CreateFrame or not UIParent then return "" end
  if not ensureScanTip() or not scanTip.SetInventoryItem then return "" end
  if scanTip.SetOwner then pcall(scanTip.SetOwner, scanTip, UIParent, "ANCHOR_NONE") end
  scanTip:ClearLines()
  local ok = pcall(scanTip.SetInventoryItem, scanTip, "player", 16)
  if not ok then return "" end
  local lines = {}
  local n = (scanTip.NumLines and tonumber(scanTip:NumLines())) or 0
  for i = 1, n do
    local fs = _G["JBRaidBuffsScanTipTextLeft" .. i]
    local t = fs and fs.GetText and fs:GetText()
    if type(t) == "string" and t ~= "" then lines[#lines + 1] = t:lower() end
  end
  return table.concat(lines, "\n")
end

local function mainHandText()
  local gt = (GetTime and GetTime()) or 0
  if mhTextCache == nil or gt - mhTextAt > 30 then
    mhTextCache = readMainHandText()
    mhTextAt = gt
  end
  return mhTextCache
end

-- Wizard Oil and a spellstone both go on the main hand. On Forever a weapon holds both at once (an "imbue" and a
-- "temporary" enchant), so each box shows its own. Which enchant is whose is worked out when one changes: the
-- tooltip naming it (with two on, the one whose time fits that line), else which of the two boxes was clicked just
-- before it appeared, else what that enchant ID was the last time, else the classic oil enchant IDs, else its type.
local OIL_ENCHANTS = { [2623] = true, [2626] = true, [2627] = true, [2628] = true, [2685] = true }
local MH_KIND_LABEL = { oil = "Wizard Oil box", spellstone = "Spellstone box" }
local ENCHANT_PERMANENT, ENCHANT_IMBUE = 1, 3 -- Enum.ItemEnchantType
local ENCHANT_TYPE = { [2] = " (temporary)", [3] = " (imbue)" }
local mhSeen = {}            -- the main-hand enchants last seen: enchant ID (or "?") -> { exp, kind, sure }
local applying               -- { kind, at }: the oil or spellstone box was just clicked to apply

local function enchantKinds()
  local o = opt()
  o.mhKinds = nil -- (until 1.29.4: learned while only one of two enchants could be seen, so it may be wrong)
  if type(o.mhIds) ~= "table" then o.mhIds = {} end
  return o.mhIds
end

-- The tooltip's lines with a timer such as "(25 min)": { text without it, minutes }.
local function timedLines(text)
  local out = {}
  for line in (text or ""):gmatch("[^\n]+") do
    local h, m, sec = line:match("%((%d+) hours?%)"), line:match("%((%d+) min%)"), line:match("%((%d+) sec%)")
    if h or m or sec then
      out[#out + 1] = { (line:gsub("%s*%(.-%)", "")), h and h * 60 or m and tonumber(m) or sec / 60 }
    end
  end
  return out
end

-- The enchants with a timer on the main hand: { id, left (seconds), type }. The old GetWeaponEnchantInfo() says only
-- one, the imbue, so with a spellstone on it never mentions the oil.
local function mainHandEnchants(oldHas, oldMs, oldId)
  local get = C_Item and C_Item.GetWeaponEnchantInfo
  local ok, list = pcall(get or error, (Enum and Enum.WeaponSlot and Enum.WeaponSlot.MainHand) or 0)
  if ok and type(list) == "table" and not isSecret(list) then
    local out = {}
    for _, e in pairs(list) do
      local left, id, kind = safeNum(e.timeLeft) / 1000, safeNum(e.enchantID), safeNum(e.enchantType)
      if left > 0 and kind ~= ENCHANT_PERMANENT then out[#out + 1] = { id = id ~= 0 and id or nil, left = left, type = kind } end
    end
    if #out > 0 or not oldHas then return out end
  end
  return oldHas and (oldMs or 0) > 0 and { { id = oldId, left = oldMs / 1000 } } or {}
end

-- With two on: which one the tooltip's line with this name is, by its time (nil when their times are too close).
local function byTime(list, lines, name)
  for _, l in ipairs(lines) do
    if l[1]:find(name, 1, true) then
      local a, b = math.abs(list[1].left / 60 - l[2]), math.abs(list[2].left / 60 - l[2])
      if math.abs(a - b) >= 2 then return a < b and 1 or 2 end
    end
  end
end

--- Seconds left on the main hand's oil and spellstone: { oil = n, spellstone = n }, either nil when it isn't on.
local function mainHandKinds(list, now)
  local seen, fresh = {}, false
  for _, e in ipairs(list) do
    local was = mhSeen[e.id or "?"]
    e.new = not was or now + e.left > was.exp + 5
    e.kind, e.sure = was and was.kind, was and was.sure
    fresh = fresh or e.new
    seen[e.id or "?"] = { exp = now + e.left, kind = e.kind, sure = e.sure }
  end
  for id in pairs(mhSeen) do if not seen[id] then fresh = true end end
  mhSeen = seen
  if fresh and #list > 0 then
    mhTextCache = nil
    local text = mainHandText()
    local lines, kinds, notes = timedLines(text), enchantKinds(), {}
    local clicked = applying and now - applying.at <= 20 and applying.kind or nil
    applying = nil
    local named = {} -- index in the list -> kind, from the tooltip
    if #list == 1 then
      named[1] = text:find("spellstone", 1, true) and "spellstone" or text:find("wizard oil", 1, true) and "oil" or nil
      -- (the tooltip can lag a moment: a line about the one that just went isn't about the one that's left)
      for _, l in ipairs(lines) do
        if named[1] and l[1]:find(named[1] == "oil" and "wizard oil" or "spellstone", 1, true) and math.abs(l[2] - list[1].left / 60) > 2 then named[1] = nil end
      end
      if not list[1].new and list[1].sure then named[1] = list[1].kind end
    elseif #list == 2 then
      local stone, oil = byTime(list, lines, "spellstone"), byTime(list, lines, "wizard oil")
      if stone then named[stone] = "spellstone"; named[3 - stone] = "oil"
      elseif oil then named[oil] = "oil" end
    end
    for i, e in ipairs(list) do
      local how
      if named[i] then e.kind, how = named[i], "tooltip"
      elseif clicked and e.new then e.kind, how = clicked, "box clicked"
      elseif e.id and kinds[e.id] then e.kind, how = kinds[e.id], "remembered"
      elseif e.id and OIL_ENCHANTS[e.id] then e.kind, how = "oil", "classic oil ID"
      elseif e.type == ENCHANT_IMBUE and (#list > 1 or #lines == 0) then e.kind, how = "spellstone", "an imbue, assumed spellstone"
      else e.kind, how = "oil", "unknown, assumed oil" end
      local sure = not how:find("assumed", 1, true)
      if e.id and sure then kinds[e.id] = e.kind end
      seen[e.id or "?"].kind, seen[e.id or "?"].sure = e.kind, sure
      local line
      for _, l in ipairs(lines) do if #list == 1 or math.abs(l[2] - e.left / 60) < 2 then line = line or l[1] end end
      notes[i] = ("enchant %s%s%s: %s (%s)"):format(tostring(e.id or "?"), ENCHANT_TYPE[e.type or 0] or "",
        line and (" \"" .. line .. "\"") or "", MH_KIND_LABEL[e.kind], how)
    end
    local diag = WarlockSixtyDB and WarlockSixtyDB.diag
    if diag then diag.mainhand = table.concat(notes, " + ") end
  end
  local out = {}
  for _, e in ipairs(list) do out[e.kind] = math.max(out[e.kind] or 0, e.left) end
  return out
end

-- The oil and spellstone boxes call this just before their click applies an item.
local function noteApplying(kind)
  local st = state[kind]
  if st and st.bestName then applying = { kind = kind, at = (GetTime and GetTime()) or 0 } end
end

-- Count items (or total charges when includeCharges is true) from a priority list; returns total, best owned item name, icon, and item ID.
local function scanItemsNow(list, includeCharges)
  local total, bestName, bestIcon, bestId = 0, nil, nil, nil
  for _, entry in ipairs(list or {}) do
    local id = type(entry[1]) == "number" and entry[1] or nil
    local name = id and entry[2] or entry[1]
    local n = id and itemCount(id, includeCharges) or 0
    if n == 0 and name then n = itemCount(name, includeCharges) end
    if n > 0 then
      total = total + n
      if not bestName then
        bestName = name
        bestId = id
        bestIcon = (id and itemIcon(id)) or (name and itemIcon(name))
      end
    elseif not bestIcon then
      bestIcon = (id and itemIcon(id)) or (name and itemIcon(name))
    end
  end
  return total, bestName, bestIcon, bestId
end

-- Bag items whose name contains `match` (lower case): total count, then the first one's name, icon
-- and item ID. Only runs when none of a slot's listed items is in the bags, and is cached like them.
local function scanBagsByName(match)
  local numSlots = (C_Container and C_Container.GetContainerNumSlots) or GetContainerNumSlots
  local getLink = (C_Container and C_Container.GetContainerItemLink) or GetContainerItemLink
  local getId = (C_Container and C_Container.GetContainerItemID) or GetContainerItemID
  local getInfo = C_Container and C_Container.GetContainerItemInfo
  if not numSlots or not getLink then return 0, nil, nil, nil end
  local total, bestName, bestIcon, bestId = 0, nil, nil, nil
  for bag = 0, 4 do
    local okN, n = pcall(numSlots, bag)
    if okN and type(n) == "number" then
      for slot = 1, n do
        local okL, link = pcall(getLink, bag, slot)
        link = okL and safeStr(link) or nil
        local name = link and link:match("%[(.-)%]")
        if name and name:lower():find(match, 1, true) then
          local count = 1
          if getInfo then
            local okI, info = pcall(getInfo, bag, slot)
            if okI and type(info) == "table" and safeNum(info.stackCount) > 0 then count = safeNum(info.stackCount) end
          end
          total = total + count
          if not bestName then
            local okId, id = false, nil
            if getId then okId, id = pcall(getId, bag, slot) end
            bestId = (okId and safeNum(id) > 0) and safeNum(id) or tonumber(link:match("item:(%d+)"))
            bestName = name
            bestIcon = bestId and itemIcon(bestId) or nil
          end
        end
      end
    end
  end
  return total, bestName, bestIcon, bestId
end

local function scanItems(list, includeCharges, bagMatch)
  if not list then return 0, nil, nil, nil end
  local key = includeCharges and "c" or "n"
  local byList = bagCache[list]
  if not byList then byList = {}; bagCache[list] = byList end
  local hit = byList[key]
  if not hit then
    hit = { scanItemsNow(list, includeCharges) }
    local scannedBags = false
    if hit[1] == 0 and bagMatch then
      local n, name, icon, id = scanBagsByName(bagMatch)
      if n > 0 then hit = { n, name, icon or hit[3], id } end
      scannedBags = true
    end
    -- An icon can be missing until the item's data loads: don't cache that answer, unless the bags
    -- were walked (that answer only changes with the bags, and BAG_UPDATE_DELAYED clears the cache).
    if hit[3] or hit[1] > 0 or scannedBags then byList[key] = hit end
  end
  return hit[1], hit[2], hit[3], hit[4]
end

local lockBar = true -- the Warlock's boxes (build() picks by class)

-- ---------- Hunter and Mage boxes ----------
-- (IsPlayerSpell and IsSpellKnown are old names WoW can leave out; C_SpellBook is what they ask.)
-- Forever can also give a spell another ID than Classic's, so its name in the spellbook counts too.
local bookNames -- { [lower-case name] = true }, until the spells change
local function forgetSpells() bookNames = nil end
local function inBook(name)
  if not bookNames then
    local names, SB = {}, C_SpellBook
    if not (SB and SB.GetNumSpellBookSkillLines and SB.GetSpellBookSkillLineInfo and SB.GetSpellBookItemInfo) then return false end
    local bank = (Enum and Enum.SpellBookSpellBank and Enum.SpellBookSpellBank.Player) or 0
    local SPELL = Enum and Enum.SpellBookItemType and Enum.SpellBookItemType.Spell -- (not one you'll learn later)
    local ok = pcall(function()
      for line = 1, SB.GetNumSpellBookSkillLines() do
        local info = SB.GetSpellBookSkillLineInfo(line)
        if info and info.itemIndexOffset and info.numSpellBookItems and not info.offSpecID then
          for i = info.itemIndexOffset + 1, info.itemIndexOffset + info.numSpellBookItems do
            local item = SB.GetSpellBookItemInfo(i, bank)
            local _, lower = safeStr(item and item.name)
            if lower and (SPELL == nil or item.itemType == SPELL) then names[lower] = true end
          end
        end
      end
    end)
    if not ok or not next(names) then return false end -- (not loaded yet: asked again next time)
    bookNames = names
  end
  return bookNames[name:lower()] == true
end

local function knownSpell(ids, name)
  local ask = C_SpellBook and C_SpellBook.IsSpellKnown
  for _, id in ipairs(ids or {}) do
    if (IsPlayerSpell and IsPlayerSpell(id)) or (IsSpellKnown and IsSpellKnown(id)) then return true end
    if ask then
      local ok, yes = pcall(ask, id)
      if ok and not isSecret(yes) and yes then return true end
    end
  end
  return name ~= nil and inBook(name)
end

-- The first spell of a box's candidates the character knows (spells are listed best first).
local function bestKnownSpell(slot)
  for _, sp in ipairs(slot.spells or {}) do
    if knownSpell(sp.ids, sp.name) then return sp end
  end
end

-- Which of a box's trackings the minimap offers, and which is on: { name, index, on, icon } each.
local function readTracks(slot)
  local out = {}
  local M = C_Minimap
  if not (M and M.GetNumTrackingTypes and M.GetTrackingInfo) then return out end
  local okN, n = pcall(M.GetNumTrackingTypes)
  for i = 1, okN and safeNum(n) or 0 do
    local ok, info = pcall(M.GetTrackingInfo, i)
    if ok and type(info) == "table" then
      local name, id = safeStr(info.name), safeNum(info.spellID)
      for at, t in ipairs(slot.tracks) do
        local mine = name == t.name
        for _, tid in ipairs(t.ids) do if tid == id then mine = true end end
        if mine and not out[at] then
          out[at] = { name = t.name, index = i, icon = (not isSecret(info.texture)) and info.texture or nil,
            on = not isSecret(info.active) and info.active == true }
        end
      end
    end
  end
  local list = {}
  for at = 1, #slot.tracks do if out[at] then list[#list + 1] = out[at] end end
  return list
end

-- The one a click switches on: the other of the two, or the first when neither is on.
local function nextTrack(list)
  for i, t in ipairs(list) do if t.on then return list[i % #list + 1], t end end
  return list[1], nil
end

local function switchTracking(slot)
  if InCombatLockdown and InCombatLockdown() then say("Tracking can be switched after the fight."); return end
  if IsShiftKeyDown and IsShiftKeyDown() then return end -- (that moves the bar)
  local to, from = nextTrack(readTracks(slot))
  if not to or to == from or not C_Minimap.SetTracking then return end
  local ok, err = pcall(C_Minimap.SetTracking, to.index, true)
  if not ok and ns.noteError then ns.noteError("RaidBuffs tracking", err) end
end

-- Should a box that comes and goes be in the bar now?
local function wanted(slot, st)
  if not (slot.appear or (SLOTS == MAGE_SLOTS and MAGE_APPEAR[slot.id])) then return true end
  if slot.kind == "item" or slot.kind == "oil" then return st.active or (st.count or 0) > 0 end
  return not st.unknown
end

-- Every item in the bags once: item ID -> stack total (cached until the bags change).
local function bagContents()
  if bagCache.contents then return bagCache.contents end
  local numSlots = (C_Container and C_Container.GetContainerNumSlots) or GetContainerNumSlots
  local getId = (C_Container and C_Container.GetContainerItemID) or GetContainerItemID
  local getInfo = C_Container and C_Container.GetContainerItemInfo
  local out = {}
  if numSlots and getId then
    for bag = 0, 4 do
      local okN, n = pcall(numSlots, bag)
      if okN and type(n) == "number" then
        for slot = 1, n do
          local okId, id = pcall(getId, bag, slot)
          id = okId and safeNum(id) or 0
          if id > 0 then
            local count = 1
            if getInfo then
              local okI, info = pcall(getInfo, bag, slot)
              if okI and type(info) == "table" and safeNum(info.stackCount) > 0 then count = safeNum(info.stackCount) end
            end
            out[id] = (out[id] or 0) + count
          end
        end
      end
    end
  end
  bagCache.contents = out
  return out
end

-- itemID, type, subType, equipLoc, icon, classID, subclassID (the instant, always-cached item info).
local function itemClass(id)
  if not (C_Item and C_Item.GetItemInfoInstant) and not GetItemInfoInstant then return nil end
  local ok, _, _, _, _, icon, classID, subclassID = pcall((C_Item and C_Item.GetItemInfoInstant) or GetItemInfoInstant, id)
  if not ok then return nil end
  return safeNum(classID), safeNum(subclassID), icon
end

local function itemLevelAndReq(id)
  local get = (C_Item and C_Item.GetItemInfo) or GetItemInfo
  if not get then return 0, 0, nil end
  local ok, name, _, _, ilvl, req = pcall(get, id)
  if not ok then return 0, 0, nil end
  return safeNum(ilvl), safeNum(req), safeStr(name)
end

-- Ammo for the ranged weapon: whether it uses any, the best usable ammo in the bags (highest item
-- level) and how many of that kind are left. Bows and crossbows take arrows, guns take bullets.
local AMMO_FOR = { [2] = 2, [18] = 2, [3] = 3 } -- weapon subclass (bow, crossbow, gun) -> projectile subclass
local function ammoInfo()
  if bagCache.ammo then return bagCache.ammo end
  local info = { uses = false, count = 0 }
  local okW, ranged = pcall(GetInventoryItemID or function() end, "player", 18)
  ranged = okW and safeNum(ranged) or 0
  local wClass, wSub = itemClass(ranged)
  local want = ranged > 0 and wClass == 2 and AMMO_FOR[wSub] or nil
  if want then
    info.uses = true
    local lvl = (UnitLevel and safeNum(UnitLevel("player"))) or 0
    local bestLvl = -1
    for id, n in pairs(bagContents()) do
      local c, sub, icon = itemClass(id)
      if c == 6 and sub == want then
        local ilvl, req, name = itemLevelAndReq(id)
        if not name then info.incomplete = true end
        if req <= lvl or lvl == 0 then
          info.count = info.count + n
          if ilvl > bestLvl or (ilvl == bestLvl and info.bestId and id > info.bestId) then
            bestLvl, info.bestId, info.bestName, info.icon = ilvl, id, name, icon
          end
        end
      end
    end
    local okA, eq = pcall(GetInventoryItemID or function() end, "player", 0)
    info.equipped = okA and safeNum(eq) > 0 and safeNum(eq) or nil
  end
  if not info.incomplete then bagCache.ammo = info end
  return info
end

-- A food's Well Fed stats from its tooltip, e.g. "...become well fed and gain 10 Agility" or
-- "...increases your Stamina and Spirit by 4". Item tooltips don't change, so each is read once.
-- The second result is true when the tooltip has no "Use:" line, which for a food means the game is
-- still loading it: that answer isn't kept.
local foodStats = {}
local FOOD_STATS = { "strength", "agility", "attack power", "spell damage", "intellect", "stamina", "spirit" }
local function readFoodStats(id)
  if foodStats[id] then return foodStats[id] end
  local text = ""
  if C_TooltipInfo and C_TooltipInfo.GetItemByID then
    local ok, data = pcall(C_TooltipInfo.GetItemByID, id)
    if ok and type(data) == "table" and type(data.lines) == "table" then
      local parts = {}
      for _, l in ipairs(data.lines) do
        local t = l and safeStr(l.leftText)
        if t then parts[#parts + 1] = t:lower() end
      end
      text = table.concat(parts, "\n")
    end
  end
  if text == "" then text = scanTipText("SetItemByID", id) end
  if text == "" then return nil end -- not loaded yet: try again on the next bag update
  text = text:gsub("spell power", "spell damage")
  local stats = {}
  for line in text:gmatch("[^\n]+") do
    if line:find("well fed", 1, true) or line:find("if you spend at least", 1, true) then
      for _, stat in ipairs(FOOD_STATS) do
        if line:find(stat, 1, true) then
          local n = line:match("(%d+) " .. stat) or line:match(stat .. "[%a%s]-by (%d+)")
          if n then stats[stat] = math.max(stats[stat] or 0, tonumber(n)) end
        end
      end
    end
  end
  if not next(stats) and not text:find("use:", 1, true) then return stats, true end
  foodStats[id] = stats
  return stats
end

-- The food to eat: the most of the first stat in `order` any bag food gives, else of the next one.
-- other: names of the foods in the bags that give none of them (for Diagnostics).
local function bestFood(order)
  if bagCache.food then return bagCache.food end
  local best = { count = 0 }
  local other = {}
  local bestRank, bestAmount = 0, 0
  local lvl = (UnitLevel and safeNum(UnitLevel("player"))) or 0
  for id, n in pairs(bagContents()) do
    local c, sub, icon = itemClass(id)
    local _, req, name = itemLevelAndReq(id)
    if c == 0 and sub == 5 and (lvl == 0 or req <= lvl) then -- Consumable: Food & Drink you can eat
      local stats, partial = readFoodStats(id)
      if not stats or partial then best.incomplete = true end
      if stats then
        local useful = false
        for rank, stat in ipairs(order) do
          local amount = stats[stat]
          local score = amount and (#order - rank + 1) or 0
          if amount then useful = true end
          -- Equal foods: the lower item ID, so the pick doesn't change between bag updates.
          if amount and (score > bestRank or (score == bestRank and (amount > bestAmount
            or (amount == bestAmount and id < best.id)))) then
            bestRank, bestAmount = score, amount
            best = { id = id, count = n, icon = icon, stat = stat, amount = amount, name = name or ("item " .. id),
              incomplete = best.incomplete }
          end
          if amount then break end -- a food's best stat in this order is the one that ranks it
        end
        if not useful then other[#other + 1] = (name or ("item " .. id)) .. (partial and " (loading)" or "") end
      end
    end
  end
  table.sort(other)
  best.other = other
  -- An item whose tooltip hasn't loaded yet is read again on the next refresh.
  if not best.incomplete then bagCache.food = best end
  return best
end

-- What each pet family eats (Classic's diets, as the Forever guides list them), for when the game
-- doesn't say: GetPetFoodTypes returns nothing on Forever.
local FAMILY_DIET = {}
for family, foods in pairs({
  bat = "fruit fungus", bear = "bread cheese fish fruit fungus meat", ["bird of prey"] = "meat", owl = "meat",
  boar = "bread cheese fish fruit fungus meat", ["carrion bird"] = "fish meat", cat = "fish meat",
  crab = "bread fish fruit fungus", crocolisk = "fish meat", fox = "meat", gorilla = "fruit fungus",
  hyena = "fruit meat", raptor = "meat", scorpid = "meat", spider = "meat", tallstrider = "cheese fruit fungus",
  turtle = "fish fruit fungus", ["wind serpent"] = "bread cheese fish", wolf = "meat",
}) do
  FAMILY_DIET[family] = {}
  for f in foods:gmatch("%a+") do FAMILY_DIET[family][f] = true end
end

-- The pet's diet (lowercase, e.g. { meat = true, fish = true }) and where it came from ("game" or
-- "family Wolf"), or nil when neither the game nor the family table says.
local function petDiet()
  if GetPetFoodTypes then
    local got = { pcall(GetPetFoodTypes) }
    if got[1] then
      local diet
      for i = 2, #got do
        local t = safeStr(got[i])
        if t then diet = diet or {}; diet[t:lower()] = true end
      end
      if diet then return diet, "game" end
    end
  end
  local family = UnitCreatureFamily and safeStr(UnitCreatureFamily("pet"))
  local diet = family and FAMILY_DIET[family:lower()]
  if diet then return diet, "family " .. family end
  return nil, family and ("family " .. family .. " not in the table") or "no family"
end

-- What the Feed Pet box feeds: the highest-level food in the bags the pet eats and will still eat
-- at its level, by bag and slot (the canonical "/cast Feed Pet" then "/use bag slot" macro), and
-- how many edible ones there are. Well Fed food is kept for the Hunter.
local function petFood(petLevel)
  local diet, dietFrom = petDiet()
  local key = tostring(petLevel)
  if diet then
    local d = {}
    for k in pairs(diet) do d[#d + 1] = k end
    table.sort(d)
    key = key .. ":" .. table.concat(d, ",")
  end
  local cached = bagCache.petFood -- until the bags change, or a pet of another level or diet
  if cached and cached.key == key then return cached end
  local best = { key = key, count = 0, ilvl = -1, diet = diet, dietFrom = dietFrom }
  local numSlots = (C_Container and C_Container.GetContainerNumSlots) or GetContainerNumSlots
  local getId = (C_Container and C_Container.GetContainerItemID) or GetContainerItemID
  local getInfo = C_Container and C_Container.GetContainerItemInfo
  if best.diet and numSlots and getId then
    for bag = 0, 4 do
      local okN, n = pcall(numSlots, bag)
      for slot = 1, (okN and safeNum(n) or 0) do
        local okId, id = pcall(getId, bag, slot)
        id = okId and safeNum(id) or 0
        local diet = PET_FOOD[id]
        if diet and best.diet[diet] then
          local ilvl, _, name = itemLevelAndReq(id)
          local stats = readFoodStats(id)
          if not stats or not name then best.incomplete = true end
          if stats and not next(stats) and (not petLevel or ilvl > petLevel - 30) then
            local count = 1
            if getInfo then
              local okI, info = pcall(getInfo, bag, slot)
              if okI and type(info) == "table" and safeNum(info.stackCount) > 0 then count = safeNum(info.stackCount) end
            end
            best.count = best.count + count
            if ilvl > best.ilvl then
              best.ilvl, best.id, best.bag, best.slot, best.name = ilvl, id, bag, slot, name or ("item " .. id)
            end
          end
        end
      end
    end
  end
  if not best.incomplete then bagCache.petFood = best end
  return best
end

-- The pet's happiness faces, from the game's own pet frame.
local HAPPY_FACE = "Interface\\PetPaperDollFrame\\UI-PetHappiness"
local HAPPY_COORDS = { { 0.375, 0.5625, 0, 0.359375 }, { 0.1875, 0.375, 0, 0.359375 }, { 0, 0.1875, 0, 0.359375 } }
local HAPPY_WORD = { "Unhappy", "Content", "Happy" }

-- Pet state for the Pet box. A pet that died stays dead through a relog, when the game no longer
-- shows it at all: remember that on the character so the click revives instead of calling.
local function petState()
  local exists = UnitExists and UnitExists("pet") and true or false
  local dead = exists and UnitIsDead and UnitIsDead("pet") and true or false
  local c = ns.live and ns.live() or nil
  if c then
    if dead then c.petDead = true elseif exists then c.petDead = nil end
  end
  local happy, from
  local probe = {}
  if exists and not dead then
    -- 1. the game's own answer
    if GetPetHappiness then
      local got = { pcall(GetPetHappiness) }
      local h = got[1] and safeNum(got[2]) or 0
      if h >= 1 and h <= 3 then happy, from = h, "GetPetHappiness" end
      local raw = {}
      for i = 2, math.max(2, #got) do raw[#raw + 1] = tostring(got[i]) end
      probe[#probe + 1] = "GetPetHappiness=" .. table.concat(raw, ",")
    else
      probe[#probe + 1] = "no GetPetHappiness"
    end
    -- 2. the pet frame's happiness face (its texture coordinates say which face)
    local face = PetFrameHappiness
    local tex = PetFrameHappinessTexture or (type(face) == "table" and face.texture)
    if type(face) == "table" and face.IsShown and face:IsShown() and type(tex) == "table" and tex.GetTexCoord then
      local ok, l = pcall(tex.GetTexCoord, tex)
      l = ok and safeNum(l)
      probe[#probe + 1] = "pet frame face at " .. tostring(l)
      if not happy and l then happy, from = (l < 0.09 and 3) or (l < 0.28 and 2) or 1, "pet frame" end
    else
      probe[#probe + 1] = "no pet frame face"
    end
    -- 3. an aura on the pet named for it
    local names = {}
    for _, a in ipairs(readUnitAuras("pet")) do
      names[#names + 1] = a.name
      if not happy then
        if a.lower:find("unhappy", 1, true) then happy, from = 1, "aura " .. a.name
        elseif a.lower:find("content", 1, true) then happy, from = 2, "aura " .. a.name
        elseif a.lower:find("happy", 1, true) then happy, from = 3, "aura " .. a.name end
      end
    end
    probe[#probe + 1] = "pet auras: " .. (#names > 0 and table.concat(names, ", ") or "none")
    local fam = UnitCreatureFamily and safeStr(UnitCreatureFamily("pet"))
    probe[#probe + 1] = "family " .. tostring(fam)
    if GetPetFoodTypes then
      local got = { pcall(GetPetFoodTypes) }
      local raw = {}
      for i = 2, #got do raw[#raw + 1] = tostring(got[i]) end
      probe[#probe + 1] = "GetPetFoodTypes=" .. (#raw > 0 and table.concat(raw, ",") or "nothing")
    end
    local diag = WarlockSixtyDB and WarlockSixtyDB.diag
    local line = table.concat(probe, "; "):sub(1, 400)
    if diag and diag.petProbe ~= line then diag.petProbe = line end
  end
  local hp, hpMax = 0, 0
  if exists and UnitHealth then hp, hpMax = safeNum(UnitHealth("pet")), safeNum(UnitHealthMax and UnitHealthMax("pet")) end
  return { exists = exists, dead = dead or (not exists and c ~= nil and c.petDead == true),
    happy = happy, happyFrom = from, hp = hpMax > 0 and hp / hpMax or nil, name = exists and safeStr(UnitName and UnitName("pet")) or nil }
end

-- Format remaining seconds compactly to fit inside a 36px box (like WoW action button cooldowns).
local function fmtTime(secs)
  if not secs or secs <= 0 then return "" end
  if secs >= 3600 then
    local h = math.floor(secs / 3600)
    local m = math.floor((secs % 3600) / 60)
    return m > 0 and ("%dh%02d"):format(h, m) or (h .. "h")
  end
  if secs >= 60 then return math.ceil(secs / 60) .. "m" end
  return math.ceil(secs) .. "s"
end

-- ---------- secure attributes (deferred if in combat) ----------
local elixirRow -- the row beside the Elixirs box: { fly = its frame, boxes = {} }
local function applyMacros()
  if InCombatLockdown and InCombatLockdown() then dirtyAttrs = true; return end
  dirtyAttrs = false
  for i, slot in ipairs(SLOTS) do
    local b = buttons[i]
    local st = state[slot.id]
    if b and st and (b.lastMacro ~= st.macro or b.lastCast ~= st.castId) then
      b:SetAttribute("type", st.castId and "spell" or "macro")
      b:SetAttribute("spell", st.castId)
      b:SetAttribute("macrotext", st.macro or "")
      b.lastMacro, b.lastCast = st.macro, st.castId
    end
    if slot.kind == "elixirs" and elixirRow and st and st.parts then -- (the crit one drinks whichever is in your bags)
      for k, p in ipairs(st.parts) do
        local box = elixirRow.boxes[k]
        if box and box.item ~= p.id then box.item = p.id; box:SetAttribute("macrotext", "/use item:" .. p.id) end
      end
    end
  end
end

-- ---------- visual update ----------
local function setBorder(frame, r, g, b, a)
  if not frame.borders then return end
  for _, tex in ipairs(frame.borders) do tex:SetColorTexture(r, g, b, a or 1) end
end

--- The Healthstones box in a group: "3/10" in the raid-buffs box's red, yellow (two, or a quarter, still missing)
--- and green. Solo it's a plain box like the soulstone's, with the 0 or 1 of your bags in its corner.
local function drawStones(b, st)
  local v, missing = b.timer, st.total and st.total - st.have
  v:SetText(st.restart and "!" or missing and (st.have .. "/" .. st.total) or "")
  b.icon:SetAlpha((st.restart or missing) and 0.45 or 1) -- (dimmed, so the number on it and the colour behind it read)
  if not missing and not st.restart then return end
  if st.active then
    v:SetTextColor(0.35, 1, 0.45)
    b.bg:SetColorTexture(0.08, 0.24, 0.10, 0.92)
    setBorder(b, 0.35, 0.90, 0.32, 1)
  elseif st.restart or st.have > 0 and missing <= math.max(2, st.total / 4) then
    v:SetTextColor(1, 0.86, 0.28)
    b.bg:SetColorTexture(0.26, 0.20, 0.05, 0.92)
    setBorder(b, 1, 0.80, 0.20, 1)
  else
    v:SetTextColor(1, 0.38, 0.38)
    b.bg:SetColorTexture(0.28, 0.07, 0.08, 0.92)
    setBorder(b, 0.95, 0.30, 0.30, 1)
  end
end

--- The Elixirs box: "2/4" on you, coloured like the raid-buffs box, with the shortest time left in its corner; and the
--- row that opens beside it: each one's bag count, time left, and green (on you), yellow (under 5 minutes) or red.
local function drawElixirs(b, st, now)
  local parts, n, least = st.parts or {}, 0, nil
  for i, p in ipairs(parts) do
    local rem = p.active and p.exp > 0 and p.exp - now or 0
    if p.active then
      n = n + 1
      if rem > 0 and (not least or rem < least) then least = rem end
    end
    local box = elixirRow and elixirRow.boxes[i]
    if box then
      local low = rem > 0 and rem <= LOW_SECS
      box.icon:SetTexture(p.icon)
      if box.icon.SetDesaturated then box.icon:SetDesaturated(not p.active and p.count == 0) end
      box.count:SetText(tostring(p.count))
      if p.count == 0 then box.count:SetTextColor(1, 0.35, 0.35) else box.count:SetTextColor(1, 1, 1) end
      box.timer:SetText(rem > 0 and fmtTime(rem) or "")
      if low then box.timer:SetTextColor(1, 0.82, 0.2) else box.timer:SetTextColor(1, 1, 1) end
      if low then setBorder(box, 1, 0.80, 0.20, 1) elseif p.active then setBorder(box, 0.35, 0.90, 0.32, 1) else setBorder(box, 0.95, 0.30, 0.30, 1) end
    end
  end
  local missing = #parts - n
  b.icon:SetAlpha(0.45) -- (dimmed, so the number on it reads)
  b.timer:SetText(n .. "/" .. #parts)
  b.count:SetText(least and fmtTime(least) or "")
  if least and least <= LOW_SECS then b.count:SetTextColor(1, 0.82, 0.2) else b.count:SetTextColor(1, 1, 1) end
  b.count:Show()
  if missing == 0 then
    b.timer:SetTextColor(0.35, 1, 0.45); b.bg:SetColorTexture(0.08, 0.24, 0.10, 0.92); setBorder(b, 0.35, 0.90, 0.32, 1)
  elseif missing <= 2 then
    b.timer:SetTextColor(1, 0.86, 0.28); b.bg:SetColorTexture(0.26, 0.20, 0.05, 0.92); setBorder(b, 1, 0.80, 0.20, 1)
  else
    b.timer:SetTextColor(1, 0.38, 0.38); b.bg:SetColorTexture(0.28, 0.07, 0.08, 0.92); setBorder(b, 0.95, 0.30, 0.30, 1)
  end
end

--- What's on you and in your bags, per elixir. unsure: WoW hides buffs now, so one that was on stays on until its time is up.
--- on = { [n] = { name, exp, raid } }: which of its kinds are on you (only the crit one has more than one).
local function readElixirs(slot, auras, now, unsure, was)
  local parts, seen = {}, {}
  for i, e in ipairs(slot.elixirs) do
    local n, _, ic, id = scanItems(e.items)
    local p = { count = n, id = id or e.items[1][1], icon = ic or e.icon, active = false, exp = 0, on = {} }
    local old, names, spells = was and was[i], {}, {}
    for k, v in ipairs(e.any or { e }) do
      -- the buff usually has the number of the spell drinking it casts: asked from WoW, as Forever's own aren't known here
      if not v.use then
        local item = e.items[k][1]
        if not v.asked and C_Item and C_Item.RequestLoadItemDataByID then v.asked = true; pcall(C_Item.RequestLoadItemDataByID, item) end
        local ask = (C_Item and C_Item.GetItemSpell) or GetItemSpell
        if ask then
          local ok, _, spell = pcall(ask, item)
          spell = ok and safeNum(spell) or 0
          if spell > 0 then v.use = spell; v.spellIDs[#v.spellIDs + 1] = spell end
        end
      end
      local hit, prev = findAura(auras, v.auras, v.spellIDs), old and old.on[k]
      if prev and prev.exp > 0 and prev.exp <= now then prev = nil end
      local on
      if hit then on = { name = hit.name ~= "" and hit.name or e.items[k][2], exp = hit.exp and hit.exp > 0 and hit.exp or (prev and prev.exp or 0), raid = v.raid }
      elseif unsure then on = prev end
      if on then
        p.on[k], p.active, p.exp = on, true, math.max(p.exp, on.exp)
        names[#names + 1] = on.name
        if n == 0 then p.icon = itemIcon(e.items[k][1]) or p.icon end
      end
      spells[k] = tostring(v.use or "?")
    end
    p.name = table.concat(names, ", ")
    parts[i] = p
    seen[i] = ("%s: %s, spell %s"):format(e.label, p.active and "on (" .. p.name .. ")" or "off", table.concat(spells, "/"))
  end
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  local line = table.concat(seen, "; ")
  if type(diag) == "table" and diag.elixirs ~= line then diag.elixirs = line end
  return parts
end
--- The elixir whose stat stands in for this raid buff ("int" or "spirit"), if one is on you.
local function elixirFor(kind)
  for _, p in ipairs(state.elixir and state.elixir.parts or {}) do
    for _, on in pairs(p.on) do if kind and on.raid == kind then return on end end
  end
end

local function updateTimers(now)
  if not bar or not bar:IsShown() then return end
  local raid = inRaid()
  for i, slot in ipairs(SLOTS) do
    local b = buttons[i]
    local st = state[slot.id]
    if b and st then
      local rem = (st.active and st.exp and st.exp > 0) and (st.exp - now) or 0
      local low = not st.active or (not slot.noLowGlow and st.exp and st.exp > 0 and rem <= LOW_SECS)
      -- Nothing to do about a box you can't use yet, or Well Fed with no stat food in the bags.
      if st.unknown or (slot.restWhenNone and (st.count or 0) == 0) then low = false end
      if slot.kind == "feed" and (st.noPet or not st.happy) then low = false end
      if slot.kind == "stones" and not st.total then low = false end -- (nothing to flag solo)
      if slot.cooldown then low = false end -- (one to use in a fight, not to keep up)
      local shouldGlow = low and (not slot.raidOnlyGlow or raid)
      st.rem = rem
      st.low = low
      st.glow = shouldGlow
      if st.active and rem > 0 then
        b.timer:SetText(fmtTime(rem))
        if rem <= LOW_SECS then b.timer:SetTextColor(1, 0.82, 0.2) else b.timer:SetTextColor(1, 1, 1) end
      else
        -- a cooldown still running, for the boxes that have one
        local left = st.cdExp and st.cdExp - now or 0
        b.timer:SetText(left > 0 and fmtTime(left) or "")
        if left > 0 then b.timer:SetTextColor(0.7, 0.7, 0.7) end
      end
      if shouldGlow then
        setBorder(b, 1, 0.78, 0.15, 1)
        b.glow:Show()
        if b.pulse and not b.pulsing then b.pulse:Play(); b.pulsing = true end
      elseif st.active then
        if b.pulse and b.pulsing then b.pulse:Stop(); b.pulsing = false end
        b.glow:Hide()
        setBorder(b, 0.35, 0.90, 0.32, 0.95)
      else
        if b.pulse and b.pulsing then b.pulse:Stop(); b.pulsing = false end
        b.glow:Hide()
        setBorder(b, 0.35, 0.30, 0.48, 0.9)
      end
      if slot.kind == "stones" then drawStones(b, st) end
      if slot.kind == "elixirs" then drawElixirs(b, st, now) end
      if b.icon and b.icon.SetDesaturated then
        b.icon:SetDesaturated((st.unknown or (slot.kind == "gem" and st.count == 0) or (slot.kind == "tracking" and not st.active)
          or (not st.active and st.cdExp and st.cdExp > now) or (not st.active and st.count == 0 and slot.kind ~= "spell" and slot.kind ~= "spellstone" and slot.kind ~= "soulstone" and slot.kind ~= "gem" and slot.kind ~= "stones")) and true or false)
      end
    end
  end
end

-- Lines the boxes up, leaving out those that aren't wanted now. WoW only lets these buttons be shown,
-- hidden or moved out of combat, so a change in a fight waits for its end (PLAYER_REGEN_ENABLED refreshes).
local laidOut
local function layout()
  if not bar or not raidBtn then return end
  local key = {}
  for i, slot in ipairs(SLOTS) do key[i] = wanted(slot, state[slot.id] or {}) and "1" or "0" end
  key = table.concat(key)
  if key == laidOut or (InCombatLockdown and InCombatLockdown()) then return end
  laidOut = key
  local n = 0
  local function put(b)
    b:ClearAllPoints()
    b:SetPoint("TOPLEFT", PAD, -(PAD + HEAD + n * (SIZE + GAP)))
    n = n + 1
  end
  for i in ipairs(SLOTS) do
    if key:sub(i, i) == "1" then put(buttons[i]); buttons[i]:Show() else buttons[i]:Hide() end
  end
  put(raidBtn)
  bar:SetSize(SIZE + PAD * 2, PAD + HEAD + n * (SIZE + GAP) - GAP + PAD)
end

local showSlotTooltip, noteClick, placeElixirs -- (below)
local function refresh()
  if not bar then return end
  local now = (GetTime and GetTime()) or 0
  local auras, hadSecret = readPlayerAuras()
  local inCombat = (InCombatLockdown and InCombatLockdown()) and true or false
  local hasMH, mhExpMs, mhId, hasOH, ohExpMs = false, 0, nil, false, 0
  if GetWeaponEnchantInfo then
    local ok, a, b, c, d, e, f = pcall(GetWeaponEnchantInfo)
    if ok then hasMH, mhExpMs, mhId, hasOH, ohExpMs = a, safeNum(b), safeNum(d), e, safeNum(f) end
    if mhId == 0 then mhId = nil end
  end
  if isSecret(hasMH) then hasMH = false end
  local onMainHand = mainHandKinds(mainHandEnchants(hasMH, mhExpMs, mhId), now)

  local camps = readCampBuffs(auras)
  if #camps == 0 and (inCombat or hadSecret) then
    for _, c in ipairs(raidState.camps or {}) do
      if c.exp == 0 or c.exp > now then camps[#camps + 1] = c end
    end
  end
  local campUsed = {}

  for i, slot in ipairs(SLOTS) do
    local prev = state[slot.id]
    local st = prev or {}
    state[slot.id] = st
    local wasActive, prevExp, prevDur, prevMatched = st.active, st.exp or 0, st.dur or 0, st.matched
    st.active, st.exp, st.dur, st.matched, st.target = false, 0, 0, nil, nil
    st.count, st.bestName, st.macro = nil, nil, ""
    st.unknown, st.spell, st.pet, st.food = nil, nil, nil, nil

    -- Bag count & click macro
    if slot.kind == "item" then
      local n, best, ic, bestId = scanItems(slot.items, slot.countCharges)
      st.count, st.bestName = n, best
      st.icon = (not slot.fixedIcon and ic) or slot.icon
      if best then st.macro = "/use " .. (bestId and ("item:" .. bestId) or best) end
    elseif slot.kind == "elixirs" then
      st.parts = readElixirs(slot, auras, now, inCombat or hadSecret, st.parts)
      -- On when all are. A click on the box itself drinks the first one missing that's in your bags, else the one running out.
      local all, first, last = true, nil, nil
      for _, p in ipairs(st.parts) do
        if not p.active then
          all = false
          if not first and p.count > 0 then first = p end
        elseif p.exp > 0 and (not st.least or p.exp < st.least) then
          st.least = p.exp
          last = p.count > 0 and p.exp - now <= LOW_SECS and p or nil
        end
      end
      st.active, st.exp, st.least = all, all and st.least or 0, nil
      first = first or last
      if first then st.macro = "/use item:" .. first.id end
    elseif slot.kind == "oil" then
      local n, best, ic, bestId = scanItems(slot.items, slot.countCharges)
      st.count, st.bestName = n, best
      st.icon = (not slot.fixedIcon and ic) or slot.icon
      if best then
        local ref = bestId and ("item:" .. bestId) or best
        st.macro = "/use " .. ref .. "\n/use 16\n/click StaticPopup1Button1"
      end
    elseif slot.kind == "spellstone" then
      local n, best, ic, bestId = scanItems(slot.items, slot.countCharges, slot.bagMatch)
      st.count, st.bestName = n, best
      st.icon = (not slot.fixedIcon and ic) or slot.icon
      if best then
        local ref = bestId and ("item:" .. bestId) or best
        st.macro = "/use " .. ref .. "\n/use 16\n/click StaticPopup1Button1"
      elseif slot.fallbackSpell then st.macro = "/cast " .. slot.fallbackSpell end
      -- What the button found, for the checklist page's Diagnostics (written only when it changes).
      local seen = best and ("%s (item %s) x%d: click applies it"):format(best, tostring(bestId or "?"), n)
        or ("none in bags: click casts " .. tostring(slot.fallbackSpell))
      local diag = WarlockSixtyDB and WarlockSixtyDB.diag
      if diag and diag.spellstone ~= seen then diag.spellstone = seen end
    elseif slot.kind == "soulstone" then
      local n, best, ic, bestId = scanItems(slot.items, false)
      st.count, st.bestName = n, best
      st.icon = slot.icon
      if best then
        local ref = bestId and ("item:" .. bestId) or best
        st.macro = "/use " .. ref
      elseif slot.fallbackSpell then st.macro = "/cast " .. slot.fallbackSpell end
    elseif slot.kind == "spell" then
      local name, id = slot.spell, slot.spellID
      if slot.spells then
        local sp = bestKnownSpell(slot)
        name, id = sp and sp.name, sp and sp.ids[1]
      end
      st.spell, st.castId = name, nil
      for _, rank in ipairs(slot.ranks or {}) do
        if knownSpell({ rank }) then st.castId = rank; break end -- (none of them: by name, as the other boxes)
      end
      if name then
        st.icon = (not slot.fixedIcon and spellIcon(id, name)) or slot.icon
        st.macro = "/cast " .. (slot.onSelf and "[@player] " or "") .. name
        if slot.cooldown then
          -- (in a fight WoW may keep the numbers to itself: then the last ones read still hold)
          local start, dur = 0, 0
          if C_Spell and C_Spell.GetSpellCooldown then
            local ok, c = pcall(C_Spell.GetSpellCooldown, id)
            if ok and type(c) == "table" then start, dur = safeNum(c.startTime), safeNum(c.duration) end
          elseif GetSpellCooldown then
            local ok, a, b = pcall(GetSpellCooldown, id)
            if ok then start, dur = safeNum(a), safeNum(b) end
          end
          if start > 0 and dur > 2 then st.cdExp = start + dur elseif not inCombat then st.cdExp = nil end
        end
      else
        st.unknown = true -- not learned yet: no click, no glow
        st.icon = slot.icon
      end
    elseif slot.kind == "tracking" then
      st.tracks = readTracks(slot)
      local to, on = nextTrack(st.tracks)
      st.unknown = #st.tracks == 0 or nil
      st.trackTo = to and to ~= on and to.name or nil
      st.active, st.matched = on ~= nil, on and on.name or nil
      st.icon = (on and on.icon) or (to and to.icon) or slot.icon
    elseif slot.kind == "gem" then
      -- The best gem you can make: missing from the bags is what the box says, and the click makes it. With
      -- that one there, the click makes the next one down (you can carry one of each).
      st.icon, st.unknown, st.count = slot.icon, true, 0
      for _, g in ipairs(slot.gems) do
        if knownSpell(g.ids, g.name) then
          local n = itemCount(g.item)
          if n == 0 then n = itemCount(g.gem) end
          if st.unknown then
            st.unknown, st.active = nil, n > 0
            st.matched, st.icon = g.gem, itemIcon(g.item) or slot.icon
          end
          st.count = st.count + n
          if n == 0 and st.macro == "" then st.macro, st.spell = "/cast " .. g.name, g.name end
        end
      end
    elseif slot.kind == "pet" then
      st.icon = slot.icon
      if not knownSpell(PET_SPELLS.call) then
        st.unknown = true
      else
        local p = petState()
        st.pet = p
        if p.dead then
          st.macro = "/cast Revive Pet"
        else
          -- Still right if the pet dies or is dismissed in combat, when the click can't change.
          st.macro = "/cast [@pet,dead] Revive Pet; [nopet] Call Pet"
            .. (knownSpell(PET_SPELLS.mend) and "; Mend Pet" or "")
        end
        st.active = p.exists and not p.dead
        st.matched = p.name
      end
    elseif slot.kind == "feed" then
      st.icon = slot.icon
      st.happy, st.noPet = nil, nil
      if not knownSpell(PET_SPELLS.feed) then
        st.unknown = true
      else
        local p = petState()
        st.pet = p
        local out = p.exists and not p.dead
        local lvl = out and UnitLevel and safeNum(UnitLevel("pet")) or 0
        local f = petFood(lvl > 0 and lvl or nil)
        st.food = f
        st.count, st.bestName = f.count, f.name
        -- With no food it knows to give, the click starts Feed Pet: then click a food.
        st.macro = f.bag and ("/cast Feed Pet\n/use %d %d"):format(f.bag, f.slot) or "/cast Feed Pet"
        st.noPet = not out
        st.happy = out and p.happy or nil
        st.active = st.happy == 3
        st.matched = p.name
        -- A nudge in chat when the pet gets less happy (not on every refresh).
        local was = st.lastHappy
        st.lastHappy = st.happy
        if was and st.happy and st.happy < was and ns.tools then ns.tools.buzz("care") end
        if was and st.happy and st.happy < was and ns.say then
          ns.say(("%s is %s: click the Pet happiness box to feed it%s."):format(p.name or "Your pet",
            HAPPY_WORD[st.happy]:lower(), f.name and (" (" .. f.name .. ")") or ""))
        end
      end
    elseif slot.kind == "stones" then
      st.icon, st.have, st.total, st.members = slot.icon, nil, nil, nil
      -- WoW only finds an addon's new files when it starts, not on /reload: until then Stones.lua isn't there.
      st.restart = not ns.stones or nil
      if ns.stones then ns.stones.read(st) end
    elseif slot.kind == "ammo" then
      local a = ammoInfo()
      st.icon = a.icon or slot.icon
      if not a.uses then
        st.unknown = true
      else
        st.count, st.bestName = a.count, a.bestName
        if a.bestId then st.macro = "/use item:" .. a.bestId end -- using ammo equips it
        st.active = a.count >= (slot.lowAmmo or 200)
        -- Said once as it runs low, not on every shot after.
        if st.hadAmmo and not st.active and not a.incomplete then
          if ns.tools then ns.tools.buzz("care") end
          if ns.say then ns.say(("Ammo is low: %d left."):format(a.count)) end
        end
        if not a.incomplete then st.hadAmmo = st.active end
      end
    elseif slot.kind == "food" then
      local f = bestFood(slot.stats)
      st.food = f
      st.count, st.bestName = f.count, f.name
      st.icon = slot.icon
      if f.id then st.macro = "/use item:" .. f.id end
      if SLOTS ~= HUNTER_SLOTS then -- (a Hunter's food is in diag.hunterBar)
        -- What the box found, for the page's Diagnostics (written only when it changes).
        local seen = f.id and ("%s (item %d) +%d %s x%d"):format(f.name, f.id, f.amount, f.stat, f.count)
          or (lockBar and "no caster Well Fed food in bags" or "no Well Fed food in bags")
        if #f.other > 0 then seen = seen .. "; other food: " .. table.concat(f.other, ", ") end
        local diag = WarlockSixtyDB and WarlockSixtyDB.diag
        if diag and diag.food ~= seen then diag.food = seen end
      end
    end

    -- Active buff / weapon imbue / Soulstone cooldown detection
    if slot.kind == "soulstone" then
      -- 1. Check live bag-slot cooldown (matches bag tooltip) + item-ID cooldown across Soulstone tiers.
      local liveExp, liveDur = 0, 0
      local bs, bd = bagItemCooldown(slot.items)
      if bs > 0 and bd > 1.5 and (bs + bd) > now then
        liveExp, liveDur = bs + bd, bd
      end
      for _, entry in ipairs(slot.items) do
        local s, d = itemCooldown(entry[1])
        if s > 0 and d > 1.5 and (s + d) > now and (s + d) > liveExp then
          liveExp, liveDur = s + d, d
        end
      end
      -- 2. Sync or fall back to saved cast timestamp (works with 0 Soulstones in bags or across /reload/zoning).
      local cdExp, cdDur = liveExp, liveDur
      local cast = opt().ssCast
      if liveExp > now and GetServerTime then
        -- Keep opt().ssCast synced to the real WoW cooldown so zoning never causes a timer jump.
        local rem = liveExp - now
        local wantAt = math.floor(GetServerTime() - math.max(0, liveDur - rem) + 0.5)
        if type(cast) ~= "table" or math.abs((tonumber(cast.at) or 0) - wantAt) > 15 or tonumber(cast.dur) ~= liveDur then
          opt().ssCast = { at = wantAt, dur = liveDur, target = type(cast) == "table" and cast.target or nil }
          cast = opt().ssCast
        end
      elseif cdExp == 0 and type(cast) == "table" and tonumber(cast.at) and GetServerTime then
        local elapsed = GetServerTime() - tonumber(cast.at)
        local d = tonumber(cast.dur) or SOULSTONE_CD
        if elapsed >= 0 and elapsed < d then
          cdExp, cdDur = now + (d - elapsed), d
        end
      end
      -- 3. Check live who in party/raid currently holds Soulstone Resurrection.
      -- Never let an older saved ssCast mask a fresher 30m Soulstone Resurrection buff.
      local holder, hExp, hDur = findSoulstoneHolder()
      if holder then st.target = holder
      elseif type(cast) == "table" and cast.target and cdExp > now then st.target = cast.target end
      if holder and hExp and hExp > now and hExp > cdExp + 5 then
        cdExp = hExp
        cdDur = (hDur and hDur > 0) and hDur or SOULSTONE_CD
      end
      if cdExp > now then
        st.active = true
        st.exp = cdExp
        st.dur = cdDur
        st.matched = st.target and ("On " .. st.target) or "On cooldown"
      elseif holder then
        st.active = true
        st.exp = hExp
        st.dur = hDur
        st.matched = "On " .. holder
      end
    else
      local hit = findAura(auras, slot.auras, slot.spellIDs)
      local camp
      for k, c in ipairs(camps) do
        if slot.camp and c.kinds[slot.camp] then campUsed[k] = true; camp = camp or c end
      end
      if not hit and camp then
        st.active, st.exp, st.matched = true, camp.exp or 0, camp.name .. " (camp)"
      elseif hit then
        st.active = true
        st.exp = (hit.exp and hit.exp > 0) and hit.exp or (prevExp > now and prevExp or 0)
        st.dur = (hit.dur and hit.dur > 0) and hit.dur or (prevExp > now and prevDur or 0)
        st.matched = hit.name ~= "" and hit.name or prevMatched or slot.label
        if hit.icon and not slot.fixedIcon then st.icon = hit.icon end
      elseif (inCombat or hadSecret) and wasActive and (prevExp == 0 or prevExp > now) and slot.auras then
        -- Prevent combat secret/partial aura scans from flickering an active long buff to missing.
        st.active = true
        st.exp = prevExp
        st.dur = prevDur
        st.matched = prevMatched
      elseif slot.weaponMatch and onMainHand.spellstone then
        local rem = onMainHand.spellstone
        st.active = rem > 0
        st.exp = now + rem
        st.dur = math.max(rem, 1800)
        st.matched = slot.label
      elseif slot.weaponMatch and hasOH and (ohExpMs or 0) > 0 then
        local rem = (ohExpMs or 0) / 1000
        st.active = rem > 0
        st.exp = now + rem
        st.dur = math.max(rem, 1800)
        st.matched = slot.label
      elseif slot.weaponEnchant and onMainHand.oil then
        -- Active main-hand temporary enchant that is Wizard Oil (see mainHandKinds).
        local rem = onMainHand.oil
        st.active = rem > 0
        st.exp = now + rem
        st.dur = math.max(rem, slot.defaultDur or 1800)
        st.matched = st.bestName or slot.label
      end
    end

    local b = buttons[i]
    if b then
      b.icon:SetTexture(st.icon or slot.icon)
      if b.face then
        local c = st.happy and HAPPY_COORDS[st.happy]
        if c then
          b.face:SetTexture(HAPPY_FACE)
          b.face:SetTexCoord(c[1], c[2], c[3], c[4])
          b.face:Show()
        else
          b.face:Hide()
        end
      end
      if st.count ~= nil then
        b.count:SetText(tostring(st.count))
        if st.count == 0 then b.count:SetTextColor(1, 0.35, 0.35) elseif slot.kind == "stones" then b.count:SetTextColor(0.35, 1, 0.45) else b.count:SetTextColor(1, 1, 1) end
        b.count:Show()
      else
        b.count:Hide()
      end
      if b.cd and b.cd.SetCooldown then
        if st.active and st.dur and st.dur > 0 and st.exp and st.exp > now then
          local start = st.exp - st.dur
          if b.cdStart ~= start or b.cdDur ~= st.dur then
            b.cd:SetCooldown(start, st.dur)
            b.cdStart, b.cdDur = start, st.dur
          end
        elseif b.cdDur ~= 0 then
          if b.cd.Clear then b.cd:Clear() else b.cd:SetCooldown(0, 0) end
          b.cdStart, b.cdDur = 0, 0
        end
      end
    end
  end

  -- The Healthstones list follows while the cursor stays on it (you click it again and again to hand them out).
  for i, slot in ipairs(SLOTS) do
    local st, b = state[slot.id], buttons[i]
    if slot.kind == "stones" and b and st then
      if ns.stones then ns.stones.follow(b, st) end
    end
  end

  -- Raid group buffs summary (flexible alias + spell ID matching, combat/secret-aura protected)
  local have = 0
  local list = {}
  for i, rb in ipairs(RAID_BUFFS) do
    local prev = raidState.list[i]
    local hit = findAura(auras, rb.match, rb.spellIDs)
    local camp
    for k, c in ipairs(camps) do
      if rb.camp and c.kinds[rb.camp] then
        campUsed[k] = true
        if not camp then camp = c end
      end
    end
    if not hit and camp then
      have = have + 1
      list[i] = { name = rb.name, have = true, matched = camp.name .. " (camp)", exp = camp.exp or 0, camp = true,
        campText = camp.text }
    elseif hit then
      have = have + 1
      list[i] = {
        name = rb.name,
        have = true,
        matched = (hit.name ~= "" and hit.name) or (prev and prev.matched) or rb.name,
        exp = (hit.exp and hit.exp > 0) and hit.exp or (prev and prev.exp or 0),
      }
    elseif (inCombat or hadSecret) and prev and prev.have and (prev.exp == 0 or prev.exp > now) then
      -- Prevent combat secret/partial aura scans from flickering X/6 raid buffs down to 0/6.
      have = have + 1
      list[i] = {
        name = rb.name,
        have = true,
        matched = prev.matched,
        exp = prev.exp,
        camp = prev.camp,
        campText = prev.campText,
      }
    elseif elixirFor(rb.camp) then -- (no raid buff, but the stat of a crit elixir)
      local e = elixirFor(rb.camp)
      have = have + 1
      list[i] = { name = rb.name, have = true, matched = e.name, exp = e.exp }
    else
      list[i] = {
        name = rb.name,
        have = false,
        matched = nil,
        exp = 0,
      }
    end
  end
  raidState.have = have
  raidState.total = #RAID_BUFFS
  raidState.list = list
  raidState.camps = camps
  local extra = {}
  for k, c in ipairs(camps) do
    if not campUsed[k] then extra[#extra + 1] = c end
  end
  raidState.campExtra = extra
  do
    local seen = {}
    for k, c in ipairs(camps) do
      local kinds = {}
      for kind in pairs(c.kinds) do kinds[#kinds + 1] = kind end
      table.sort(kinds)
      seen[#seen + 1] = ("%s [%s] %s: %s"):format(c.name, tostring(c.spellId or 0),
        campUsed[k] and ("covers " .. table.concat(kinds, "+")) or "extra", (c.text or ""):sub(1, 80))
    end
    local line = #seen > 0 and table.concat(seen, "; "):sub(1, 400) or nil
    local diag = WarlockSixtyDB and WarlockSixtyDB.diag
    if diag and line and diag.camp ~= line then diag.camp = line end
  end

  if raidBtn then
    local missing = raidState.total - have
    raidBtn.value:SetText(have .. "/" .. raidState.total)
    if missing == 0 then
      raidBtn.value:SetTextColor(0.35, 1, 0.45)
      raidBtn.bg:SetColorTexture(0.08, 0.24, 0.10, 0.92)
      setBorder(raidBtn, 0.35, 0.90, 0.32, 1)
    elseif missing <= 2 then
      raidBtn.value:SetTextColor(1, 0.86, 0.28)
      raidBtn.bg:SetColorTexture(0.26, 0.20, 0.05, 0.92)
      setBorder(raidBtn, 1, 0.80, 0.20, 1)
    else
      raidBtn.value:SetTextColor(1, 0.38, 0.38)
      raidBtn.bg:SetColorTexture(0.28, 0.07, 0.08, 0.92)
      setBorder(raidBtn, 0.95, 0.30, 0.30, 1)
    end
  end

  if SLOTS == MAGE_SLOTS then
    -- What the Mage boxes found, for the page's Diagnostics (written only when it changes).
    local seen = {}
    for _, slot in ipairs(SLOTS) do
      local st = state[slot.id]
      if wanted(slot, st) then
        seen[#seen + 1] = slot.id .. " " .. (st.unknown and "not learned" or st.active and (st.matched or "on") or "off")
      end
    end
    local tr = {}
    for _, t in ipairs(state.tracking.tracks or {}) do tr[#tr + 1] = t.name .. (t.on and " on" or " off") end
    local line = table.concat(seen, ", ") .. "; minimap offers " .. (#tr > 0 and table.concat(tr, ", ") or "no herb or ore tracking")
    local diag = WarlockSixtyDB and WarlockSixtyDB.diag
    if diag and diag.mageBar ~= line then diag.mageBar = line end
  end
  if SLOTS == HUNTER_SLOTS then
    -- What the Hunter boxes found, for the page's Diagnostics (written only when it changes).
    local a, f, p = state.ammo or {}, (state.food and state.food.food) or {}, (state.pet and state.pet.pet) or {}
    local pf = (state.feed and state.feed.food) or {}
    local seen = ("ammo %s; food %s; pet %s; pet food %s"):format(
      a.unknown and "not used by this weapon" or ("%d (%s)"):format(a.count or 0, tostring(a.bestName or "none")),
      f.id and ("%s +%d %s"):format(f.name, f.amount, f.stat) or "no Well Fed food",
      state.pet and state.pet.unknown and "not learned" or (p.dead and "dead") or (p.exists and ("out, happiness " .. tostring(p.happy or "?") .. (p.happyFrom and (" from " .. p.happyFrom) or ""))) or "none out",
      state.feed and state.feed.unknown and "not learned"
        or (pf.diet == nil and ("diet unknown (" .. tostring(pf.dietFrom) .. ")"))
        or ((pf.id and ("%s x%d"):format(tostring(pf.name), pf.count or 0)) or "none it eats") .. " (diet from " .. tostring(pf.dietFrom) .. ")")
    local diag = WarlockSixtyDB and WarlockSixtyDB.diag
    if diag and diag.hunterBar ~= seen then diag.hunterBar = seen end
  end
  layout()
  placeElixirs()
  applyMacros()
  updateTimers(now)
end

-- ---------- building the vertical bar ----------
local function addBorder(frame, thickness)
  local t = thickness or 2
  local top = frame:CreateTexture(nil, "OVERLAY"); top:SetPoint("TOPLEFT"); top:SetPoint("TOPRIGHT"); top:SetHeight(t)
  local bot = frame:CreateTexture(nil, "OVERLAY"); bot:SetPoint("BOTTOMLEFT"); bot:SetPoint("BOTTOMRIGHT"); bot:SetHeight(t)
  local lft = frame:CreateTexture(nil, "OVERLAY"); lft:SetPoint("TOPLEFT"); lft:SetPoint("BOTTOMLEFT"); lft:SetWidth(t)
  local rgt = frame:CreateTexture(nil, "OVERLAY"); rgt:SetPoint("TOPRIGHT"); rgt:SetPoint("BOTTOMRIGHT"); rgt:SetWidth(t)
  frame.borders = { top, bot, lft, rgt }
end

local function savePos()
  local x, y = bar:GetCenter()
  local ux, uy = UIParent:GetCenter()
  if x and ux then
    opt().raidBuffsPos = { math.floor(x - ux + 0.5), math.floor(y - uy + 0.5) }
  end
end

local function placeBar()
  if not bar then return end
  bar:ClearAllPoints()
  local p = opt().raidBuffsPos
  if p and p[1] and p[2] then
    bar:SetPoint("CENTER", UIParent, "CENTER", p[1], p[2])
  else
    bar:SetPoint("LEFT", UIParent, "LEFT", 14, 40)
  end
end

-- The bar moves by dragging its edge or header, or Shift+drag on a box (a box acts on press with
-- "cast on key down", so a plain drag would also use it; Shift+click does nothing on a box).
local function attachDrag(frame, needShift)
  frame:RegisterForDrag("LeftButton", "RightButton")
  frame:SetScript("OnDragStart", function()
    if needShift and not (IsShiftKeyDown and IsShiftKeyDown()) then return end
    if not (InCombatLockdown and InCombatLockdown()) then bar:StartMoving() end
  end)
  frame:SetScript("OnDragStop", function()
    bar:StopMovingOrSizing()
    savePos()
  end)
end

-- The row that opens to the right of the Elixirs box (to the left where the screen ends): a box to click for each elixir.
-- WoW's own hover code opens and closes it, as an addon may not show or hide buttons that use items in a fight.
local OPEN = [[
  local fly = self:GetFrameRef("fly")
  if fly then
    fly:Show()
    fly:RegisterAutoHide(0.35)
    fly:AddToAutoHide(self)
  end
]]
function placeElixirs()
  if not elixirRow or elixirRow.fly:IsShown() or (InCombatLockdown and InCombatLockdown()) then return end
  local b, fly = elixirRow.owner, elixirRow.fly
  local right, edge = b:GetRight(), UIParent:GetRight()
  local left = type(right) == "number" and type(edge) == "number" and right + fly.wide > edge
  if elixirRow.left == left then return end
  elixirRow.left = left
  fly:ClearAllPoints()
  if left then fly:SetPoint("RIGHT", b, "LEFT", 0, 0) else fly:SetPoint("LEFT", b, "RIGHT", 0, 0) end
end
local function buildElixirs(b, slot, half)
  local fly = CreateFrame("Frame", "JBElixirRow", b, "SecureFrameTemplate")
  local n = #slot.elixirs
  fly.wide = PAD * 2 + n * (SIZE + GAP) - GAP + 4
  fly:SetSize(fly.wide, SIZE + PAD * 2)
  fly:SetFrameStrata("HIGH")
  local bg = fly:CreateTexture(nil, "BACKGROUND")
  bg:SetAllPoints()
  bg:SetColorTexture(0.06, 0.04, 0.10, 0.92)
  elixirRow = { fly = fly, owner = b, boxes = {} }
  for i, e in ipairs(slot.elixirs) do
    local x = CreateFrame("Button", "JBElixirBtn" .. i, fly, "SecureActionButtonTemplate")
    x:SetSize(SIZE, SIZE)
    x:SetPoint("LEFT", fly, "LEFT", PAD + 2 + (i - 1) * (SIZE + GAP), 0)
    x:RegisterForClicks("LeftButton" .. half, "RightButton" .. half)
    x:SetAttribute("type", "macro")
    x.item = e.items[1][1]
    x:SetAttribute("macrotext", "/use item:" .. x.item)
    x.icon = x:CreateTexture(nil, "ARTWORK")
    x.icon:SetAllPoints()
    x.icon:SetTexture(e.icon)
    x:SetHighlightTexture("Interface\\Buttons\\ButtonHilight-Square")
    addBorder(x, 2)
    x.timer = x:CreateFontString(nil, "OVERLAY")
    x.timer:SetFont("Fonts\\FRIZQT__.TTF", 11, "OUTLINE")
    x.timer:SetPoint("CENTER", 0, 2)
    x.count = x:CreateFontString(nil, "OVERLAY")
    x.count:SetFont("Fonts\\FRIZQT__.TTF", 11, "OUTLINE")
    x.count:SetPoint("BOTTOMRIGHT", -1, 1)
    x:SetScript("OnEnter", function(self)
      local p = state[slot.id] and state[slot.id].parts and state[slot.id].parts[i]
      if not p then return end
      GameTooltip:SetOwner(self, "ANCHOR_NONE") -- (above the row: beside the box it would cover the next one)
      GameTooltip:ClearAllPoints()
      GameTooltip:SetPoint("BOTTOMLEFT", fly, "TOPLEFT", 0, 4)
      GameTooltip:SetText(e.label, 1, 0.82, 0)
      local rem = p.active and p.exp > 0 and p.exp - ((GetTime and GetTime()) or 0) or 0
      if p.active then GameTooltip:AddLine((e.any and p.name or "Active") .. (rem > 0 and ", " .. fmtTime(rem) .. " left" or ""), 0.35, 1, 0.45)
      else GameTooltip:AddLine("Not active", 1, 0.38, 0.38) end
      if e.any and p.count == 0 then
        GameTooltip:AddLine("None in your bags. Any of these will do:", 1, 1, 1)
        for _, it in ipairs(e.items) do GameTooltip:AddLine("  " .. it[2], 0.75, 0.75, 0.75) end
      else
        GameTooltip:AddLine("In your bags: " .. p.count, 1, 1, 1)
      end
      if p.count > 0 then
        local name = ""
        for _, it in ipairs(e.any and e.items or {}) do if it[1] == self.item then name = " " .. it[2] end end
        GameTooltip:AddLine("Click to drink" .. name, 0.7, 0.9, 1)
      end
      GameTooltip:Show()
    end)
    x:SetScript("OnLeave", function() GameTooltip:Hide() end)
    elixirRow.boxes[i] = x
  end
  fly:Hide()
  b:SetAttribute("_onenter", OPEN)
  if SecureHandlerSetFrameRef then SecureHandlerSetFrameRef(b, "fly", fly) end
  placeElixirs()
end
--- Crossing the box too fast for WoW's hover code would leave the row open: out of a fight it's closed here.
local function tidyElixirs()
  local r = elixirRow
  if not r or not r.fly:IsShown() or (InCombatLockdown and InCombatLockdown()) then if r then r.out = nil end return end
  if r.fly:IsMouseOver() or r.owner:IsMouseOver() then r.out = nil; return end
  r.out = (r.out or 0) + 1
  if r.out >= 3 then r.out = nil; r.fly:Hide() end
end

function showSlotTooltip(self, slot)
  if slot.kind == "elixirs" then GameTooltip:Hide(); return end -- (the row that opens says it all)
  local hs = slot.kind == "stones" and state[slot.id]
  if hs and (hs.total or hs.off) and not hs.restart then -- in a group: a list with names to click (Stones.lua)
    GameTooltip:Hide()
    ns.stones.show(self, hs)
    return
  end
  local st = state[slot.id] or {}
  local now = (GetTime and GetTime()) or 0
  GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
  GameTooltip:SetText(slot.label, 1, 0.82, 0)
  if st.unknown then
    GameTooltip:AddLine(slot.kind == "ammo" and "Your ranged weapon doesn't use ammo."
      or ("Not learned yet: " .. tostring(slot.learn or slot.label)), 0.75, 0.75, 0.75, true)
    GameTooltip:AddLine("Shift-drag to move · /w60 buffs to hide", 0.65, 0.65, 0.65)
    GameTooltip:Show()
    return
  end
  local HAPPY = { "Unhappy (75% damage): feed it", "Content: feed it to make it Happy", "Happy (125% damage)" }
  if slot.kind == "pet" then
    local p = st.pet or {}
    if p.dead then
      GameTooltip:AddLine("Your pet is dead.", 1, 0.35, 0.35)
    elseif not p.exists then
      GameTooltip:AddLine("No pet out.", 1, 0.35, 0.35)
    else
      GameTooltip:AddLine(tostring(p.name or "Pet") .. (p.hp and (" · %d%% health"):format(math.floor(p.hp * 100 + 0.5)) or ""), 1, 1, 1)
      if p.happy then
        local good = p.happy >= 3
        GameTooltip:AddLine(HAPPY[p.happy] or "", good and 0.35 or 1, good and 1 or 0.82, good and 0.45 or 0.2)
      end
    end
  elseif slot.kind == "tracking" then
    if st.active then GameTooltip:AddLine(tostring(st.matched) .. " is on.", 0.35, 1, 0.45)
    else GameTooltip:AddLine("Nothing tracked. Dying switches it off.", 1, 0.35, 0.35) end
    if st.trackTo then
      GameTooltip:AddLine("Click for " .. st.trackTo .. (st.active and " (only one can be on)" or ""), 0.7, 0.9, 1)
    end
  elseif slot.kind == "gem" then
    if st.active then GameTooltip:AddLine(tostring(st.matched) .. " ready.", 0.35, 1, 0.45)
    else GameTooltip:AddLine("No " .. tostring(st.matched) .. " in your bags.", 1, 0.35, 0.35) end
  elseif slot.cooldown and not st.active then
    local left = st.cdExp and st.cdExp - now or 0
    if left > 0 then GameTooltip:AddLine("On cooldown: " .. fmtTime(left), 0.75, 0.75, 0.75)
    else GameTooltip:AddLine("Ready", 0.35, 1, 0.45) end
  elseif slot.kind == "feed" then
    local p, f = st.pet or {}, st.food or {}
    if p.dead then
      GameTooltip:AddLine("Your pet is dead: revive it first (Pet box).", 1, 0.35, 0.35)
    elseif not p.exists then
      GameTooltip:AddLine("No pet out.", 1, 0.35, 0.35)
    elseif p.happy then
      local good = p.happy >= 3
      GameTooltip:AddLine(tostring(p.name or "Pet") .. ": " .. (HAPPY[p.happy] or ""), good and 0.35 or 1, good and 1 or 0.82, good and 0.45 or 0.2, true)
    else
      GameTooltip:AddLine("The game doesn't say how happy your pet is.", 0.75, 0.75, 0.75, true)
    end
    if f.diet then
      local eats = {}
      for d in pairs(f.diet) do eats[#eats + 1] = d:sub(1, 1):upper() .. d:sub(2) end
      table.sort(eats)
      GameTooltip:AddLine("Eats: " .. table.concat(eats, ", "), 1, 1, 1)
    end
    if f.id then
      GameTooltip:AddLine(("Feeds %s · %d it eats in your bags"):format(f.name, f.count or 0), 1, 1, 1, true)
    elseif p.exists and not p.dead then
      GameTooltip:AddLine("No food in your bags that it eats (Well Fed food is kept for you).", 1, 0.45, 0.45, true)
    end
  elseif slot.kind == "stones" then
    if st.restart then GameTooltip:AddLine("Quit WoW and start it again to finish the addon's update. A reload isn't enough this time.", 1, 0.82, 0.2, true)
    elseif not st.total then
      GameTooltip:AddLine(st.active and "You have one." or "You have none.", 1, 1, 1)
      GameTooltip:AddLine("In a party or raid this shows who still needs one from you.", 0.75, 0.75, 0.75, true)
    end
  elseif slot.kind == "ammo" then
    local good = st.active
    GameTooltip:AddLine(("%d in bags%s"):format(st.count or 0, st.bestName and (" · best: " .. st.bestName) or ""),
      good and 1 or 1, good and 1 or 0.45, good and 1 or 0.45)
    if not good then GameTooltip:AddLine(("Under %d: buy more at a general goods or gun vendor."):format(slot.lowAmmo or 200), 1, 0.82, 0.2, true) end
  elseif st.active then
    local rem = (st.exp and st.exp > now) and fmtTime(st.exp - now) or "active"
    if slot.kind == "soulstone" then
      local onWho = st.target and (" on " .. st.target) or ""
      GameTooltip:AddLine("Soulstone cast" .. onWho .. " · CD: " .. rem, 0.35, 1, 0.45)
    else
      local who = st.matched and st.matched ~= slot.label and (" (" .. st.matched .. ")") or ""
      GameTooltip:AddLine("Active" .. who .. ": " .. rem .. " remaining", 0.35, 1, 0.45)
    end
  else
    local missText = slot.kind == "soulstone" and "Ready (not cast yet!)"
      or (slot.raidOnlyGlow and not inRaid() and "Not active (glows in raid)" or "Missing!")
    GameTooltip:AddLine(missText, 1, 0.35, 0.35)
  end
  if slot.kind == "food" then
    local f = st.food or {}
    if f.id then
      GameTooltip:AddLine(("Best food: %s (+%d %s)"):format(f.name, f.amount, f.stat), 1, 1, 1)
      GameTooltip:AddLine(("In bags: %d"):format(f.count or 0), 1, 1, 1)
    else
      local order = {}
      for i, stat in ipairs(slot.stats) do order[i] = stat:gsub("(%a)(%a*)", function(a, b) return a:upper() .. b end) end
      GameTooltip:AddLine("No Well Fed food in bags. It picks the most " .. table.concat(order, ", then ") .. ".", 1, 0.45, 0.45, true)
    end
  elseif st.count ~= nil and slot.kind ~= "ammo" and slot.kind ~= "feed" then
    local what = slot.countCharges and "Charges in bags" or "In bags"
    if st.count > 0 then
      GameTooltip:AddLine(("%s: %d (%s)"):format(what, st.count, st.bestName or slot.label), 1, 1, 1)
    else
      GameTooltip:AddLine(what .. ": 0", 1, 0.45, 0.45)
    end
  end
  if st.macro and st.macro ~= "" then
    local action = (slot.kind == "spell" or slot.kind == "gem") and ("Click to cast " .. tostring(st.spell or slot.spell))
      or (slot.kind == "pet" and ((st.macro == "/cast Revive Pet" and "Click to revive your pet")
        or "Click to call your pet (or revive it, or Mend Pet when it's out)"))
      or (slot.kind == "feed" and ((st.food and st.food.id) and ("Click to feed it " .. tostring(st.food.name))
        or "Click for Feed Pet, then click a food your pet eats"))
      or (slot.kind == "ammo" and ("Click to equip " .. tostring(st.bestName or "your best ammo")))
      or (slot.kind == "food" and ("Click to eat " .. tostring(st.bestName)))
      or (slot.kind == "spellstone" and (st.bestName and ("Click to apply " .. st.bestName) or "Click to create Spellstone"))
      or (slot.kind == "soulstone" and (st.bestName and ("Click to cast " .. st.bestName .. " on target") or "Click to create Soulstone"))
      or (slot.kind == "stones" and ((st.restart and " ") or ((st.count or 0) == 0 or not st.total) and "Click to create a Healthstone" or "Click to target the nearest one you owe and open the trade"))
      or (slot.kind == "oil" and ("Click to apply " .. (st.bestName or "Wizard Oil") .. " to main hand"))
      or ("Click to use " .. (st.bestName or slot.label))
    GameTooltip:AddLine(action, 0.7, 0.9, 1)
  end
  GameTooltip:AddLine("Shift-drag to move · /w60 buffs to hide", 0.65, 0.65, 0.65)
  GameTooltip:Show()
end

local lastAnnounce = 0
local function announceMissingRaidBuffs()
  local missing = {}
  for _, entry in ipairs(raidState.list) do
    if not entry.have then missing[#missing + 1] = entry.name end
  end
  local channel = ns.groupChat()
  if #missing == 0 and not channel then
    say(("All %d/%d raid buffs are active!"):format(raidState.have, raidState.total))
    return
  end
  local now = (GetTime and GetTime()) or 0
  if lastAnnounce > 0 and (now - lastAnnounce) < 3 then return end
  lastAnnounce = now
  local msg = #missing > 0 and "Missing buffs: " .. table.concat(missing, ", ")
    or ("JB has all %d required raid buffs - Thank you!"):format(raidState.total)
  if channel then
    sendChat(msg, channel)
  else
    say(msg .. " (not in a party or raid)")
  end
end

local function showRaidTooltip(self)
  local now = (GetTime and GetTime()) or 0
  GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
  GameTooltip:SetText(("Raid buffs (%d/%d)"):format(raidState.have, raidState.total), 1, 0.82, 0)
  for _, entry in ipairs(raidState.list) do
    if entry.have then
      local rem = (entry.exp and entry.exp > now) and (" (" .. fmtTime(entry.exp - now) .. ")") or ""
      -- which buff fills this line: the raid buff's own name, or what stands in for it
      local label = entry.name
      local matched = entry.matched
      if entry.camp then
        label = entry.name .. " · " .. tostring(matched)
      elseif matched and matched:lower() ~= entry.name:lower() then
        label = ("%s (%s)"):format(entry.name, matched)
      end
      GameTooltip:AddLine("  + " .. label .. rem, 0.35, 1, 0.45)
      if entry.camp and entry.campText and entry.campText ~= "" then
        GameTooltip:AddLine("      " .. entry.campText, 0.9, 0.78, 0.45, true)
      end
    else
      GameTooltip:AddLine("  - " .. entry.name .. " (missing)", 1, 0.38, 0.38)
    end
  end
  for _, c in ipairs(raidState.campExtra or {}) do
    local rem = (c.exp and c.exp > now) and (" (" .. fmtTime(c.exp - now) .. ")") or ""
    GameTooltip:AddLine("  " .. STAR .. " " .. c.name .. " (camp)" .. rem, 1, 0.82, 0)
    if c.text and c.text ~= "" then GameTooltip:AddLine("      " .. c.text, 0.9, 0.78, 0.45, true) end
  end
  if raidState.have < raidState.total then
    GameTooltip:AddLine("Click to post missing buffs to " .. (inRaid() and "raid" or "party") .. " chat", 0.7, 0.9, 1)
  else
    GameTooltip:AddLine("All raid buffs active!", 0.35, 1, 0.45)
    if inGroup() then GameTooltip:AddLine("Click to thank the " .. (inRaid() and "raid" or "party"), 0.7, 0.9, 1) end
  end
  GameTooltip:AddLine("Shift-drag to move · /w60 buffs to hide", 0.65, 0.65, 0.65)
  GameTooltip:Show()
end

local function build()
  if bar then return end
  local _, class = UnitClass("player")
  if class == "HUNTER" then
    SLOTS, RAID_BUFFS = HUNTER_SLOTS, HUNTER_RAID_BUFFS
  elseif class and class ~= "WARLOCK" then
    lockBar = false
    SLOTS, RAID_BUFFS = class == "MAGE" and MAGE_SLOTS or otherSlots(class), otherRaidBuffs(class)
  end
  raidState.total = #RAID_BUFFS
  ns.raidBuffs.SLOTS, ns.raidBuffs.RAID_BUFFS = SLOTS, RAID_BUFFS
  local totalSlots = #SLOTS + 1
  local w = SIZE + PAD * 2
  local h = PAD + HEAD + totalSlots * (SIZE + GAP) - GAP + PAD
  bar = CreateFrame("Frame", "JBRaidBuffsBar", UIParent)
  bar:SetSize(w, h)
  bar:SetFrameStrata("MEDIUM")
  bar:SetClampedToScreen(true)
  bar:SetMovable(true)
  bar:EnableMouse(true)
  attachDrag(bar)

  local bg = bar:CreateTexture(nil, "BACKGROUND")
  bg:SetAllPoints()
  bg:SetColorTexture(0.06, 0.04, 0.10, 0.88)
  local edge = bar:CreateTexture(nil, "BORDER")
  edge:SetPoint("TOPLEFT"); edge:SetPoint("TOPRIGHT"); edge:SetHeight(2)
  edge:SetColorTexture(0.53, 0.53, 0.93, 1)

  local head = bar:CreateFontString(nil, "ARTWORK", "GameFontDisableSmall")
  head:SetPoint("TOP", 0, -4)
  head:SetText("BUFFS")

  -- Left and right click do the same thing (the secure "type"/"macrotext" attributes have no
  -- button suffix, so they apply to both), on the same half of the click: on press with WoW's
  -- "cast on key down" (ActionButtonUseKeyDown), else on release. The secure template only acts on
  -- that half, so a right click registered for release did nothing with key-down casting on.
  local keyDown = GetCVarBool and GetCVarBool("ActionButtonUseKeyDown")
  local half = keyDown and "Down" or "Up"

  for i, slot in ipairs(SLOTS) do
    local y = -(PAD + HEAD + (i - 1) * (SIZE + GAP))
    local b = CreateFrame("Button", "JBRaidBuffsBtn" .. i, bar,
      slot.kind == "elixirs" and "SecureActionButtonTemplate,SecureHandlerEnterLeaveTemplate" or "SecureActionButtonTemplate")
    b:SetSize(SIZE, SIZE)
    b:SetPoint("TOPLEFT", PAD, y)
    b:RegisterForClicks("LeftButton" .. half, "RightButton" .. half)
    b:SetAttribute("type", "macro")
    b:SetAttribute("macrotext", "")
    b:SetAttribute("shift-type1", "none") -- Shift+click does nothing, so Shift+drag only moves the bar
    b:SetAttribute("shift-type2", "none")
    attachDrag(b, true)
    if slot.kind == "oil" or slot.kind == "spellstone" then
      -- Fallback: if the weapon-imbue targeting cursor stays active after clicking, pop open the
      -- Character panel so the weapon can be clicked right away.
      b:HookScript("PreClick", function() noteApplying(slot.kind) end)
      b:HookScript("PostClick", function()
        if SpellIsTargeting and SpellIsTargeting() then
          if ToggleCharacter and not (CharacterFrame and CharacterFrame:IsShown()) then
            ToggleCharacter("PaperDollFrame")
          end
        end
      end)
    end

    b.icon = b:CreateTexture(nil, "ARTWORK")
    b.icon:SetAllPoints()
    b.icon:SetTexture(slot.icon)
    b:SetHighlightTexture("Interface\\Buttons\\ButtonHilight-Square")

    local okCd, cd = pcall(CreateFrame, "Cooldown", nil, b, "CooldownFrameTemplate")
    if okCd and cd then
      cd:SetAllPoints()
      if cd.SetDrawEdge then cd:SetDrawEdge(false) end
      if cd.SetHideCountdownNumbers then cd:SetHideCountdownNumbers(true) end
      b.cd = cd
    end

    -- Pulsing gold glow overlay when buff is missing or under 5 minutes.
    b.glow = b:CreateTexture(nil, "OVERLAY")
    b.glow:SetTexture("Interface\\Buttons\\UI-ActionButton-Border")
    b.glow:SetBlendMode("ADD")
    b.glow:SetSize(SIZE + 22, SIZE + 22)
    b.glow:SetPoint("CENTER")
    b.glow:SetVertexColor(1, 0.82, 0.15, 0.9)
    b.glow:Hide()
    if b.glow.CreateAnimationGroup then
      b.pulse = b.glow:CreateAnimationGroup()
      b.pulse:SetLooping("REPEAT")
      local a1 = b.pulse:CreateAnimation("Alpha"); a1:SetFromAlpha(0.3); a1:SetToAlpha(1); a1:SetDuration(0.65); a1:SetOrder(1)
      local a2 = b.pulse:CreateAnimation("Alpha"); a2:SetFromAlpha(1); a2:SetToAlpha(0.3); a2:SetDuration(0.65); a2:SetOrder(2)
    end
    addBorder(b, 2)

    b.timer = b:CreateFontString(nil, "OVERLAY")
    b.timer:SetFont("Fonts\\FRIZQT__.TTF", 11, "OUTLINE")
    b.timer:SetPoint("CENTER", 0, 2)
    if slot.kind == "stones" or slot.kind == "elixirs" then -- (a colour behind the picture, like the raid-buffs box)
      b.bg = b:CreateTexture(nil, "BACKGROUND")
      b.bg:SetAllPoints()
      b.timer:SetFont("Fonts\\FRIZQT__.TTF", 13, "OUTLINE")
    end

    b.count = b:CreateFontString(nil, "OVERLAY")
    b.count:SetFont("Fonts\\FRIZQT__.TTF", 11, "OUTLINE")
    b.count:SetPoint("BOTTOMRIGHT", -1, 1)

    if slot.kind == "stones" and ns.stones then
      b:HookScript("PreClick", function(self, click) local ok, err = pcall(ns.stones.before, self, click); if not ok and ns.noteError then ns.noteError("Stones click", err) end end)
      b:HookScript("PostClick", function() local ok, err = pcall(ns.stones.after); if not ok and ns.noteError then ns.noteError("Stones click", err) end end)
    end

    -- Tracking is a minimap setting, not a spell to cast, so this box has no macro.
    if slot.kind == "tracking" then b:HookScript("PostClick", function() switchTracking(slot) end) end

    if slot.kind == "feed" then
      -- The pet's happiness face, as on the game's pet frame.
      b.face = b:CreateTexture(nil, "OVERLAY")
      b.face:SetSize(18, 18)
      b.face:SetPoint("TOPLEFT", -2, 2)
      b.face:Hide()
    end

    if slot.kind == "spell" then
      b:HookScript("PreClick", function(self, click) local ok, err = pcall(noteClick, slot, self, click); if not ok and ns.noteError then ns.noteError("Buff click", err) end end)
    end

    if slot.kind == "elixirs" then
      buildElixirs(b, slot, half)
      b:HookScript("OnEnter", function(self) showSlotTooltip(self, slot) end) -- (WoW's own OnEnter opens the row: it has to stay)
    else
      b:SetScript("OnEnter", function(self) showSlotTooltip(self, slot) end)
      b:SetScript("OnLeave", function() GameTooltip:Hide() end)
    end
    b.slot = slot
    buttons[i] = b
  end

  -- Final box: Raid group buffs summary (X/Y, green/yellow/red, hover to expand missing list, click to post to party or raid chat).
  local ry = -(PAD + HEAD + #SLOTS * (SIZE + GAP))
  raidBtn = CreateFrame("Button", "JBRaidBuffsGroupBox", bar)
  raidBtn:SetSize(SIZE, SIZE)
  raidBtn:SetPoint("TOPLEFT", PAD, ry)
  raidBtn:EnableMouse(true)
  raidBtn:RegisterForClicks("LeftButtonUp", "RightButtonUp")
  raidBtn:SetHighlightTexture("Interface\\Buttons\\ButtonHilight-Square")
  attachDrag(raidBtn, true)

  raidBtn.bg = raidBtn:CreateTexture(nil, "BACKGROUND")
  raidBtn.bg:SetAllPoints()
  raidBtn.bg:SetColorTexture(0.28, 0.07, 0.08, 0.92)
  addBorder(raidBtn, 2)

  local rlbl = raidBtn:CreateFontString(nil, "ARTWORK")
  rlbl:SetFont("Fonts\\FRIZQT__.TTF", 8, "OUTLINE")
  rlbl:SetPoint("TOP", 0, -3)
  rlbl:SetText("RAID")
  rlbl:SetTextColor(0.85, 0.85, 0.95)

  raidBtn.value = raidBtn:CreateFontString(nil, "OVERLAY")
  raidBtn.value:SetFont("Fonts\\FRIZQT__.TTF", 13, "OUTLINE")
  raidBtn.value:SetPoint("CENTER", 0, -4)
  raidBtn.value:SetText("0/" .. #RAID_BUFFS)

  raidBtn:SetScript("OnClick", announceMissingRaidBuffs)
  raidBtn:SetScript("OnEnter", showRaidTooltip)
  raidBtn:SetScript("OnLeave", function() GameTooltip:Hide() end)

  -- Lightweight 1-second timer tick only while visible (no per-frame allocations).
  local elapsed = 0
  bar:SetScript("OnUpdate", function(_, dt)
    elapsed = elapsed + (dt or 0)
    if elapsed >= 1 then
      elapsed = 0
      updateTimers((GetTime and GetTime()) or 0)
      tidyElixirs()
    end
  end)

  placeBar()
end

local function setVisible(on)
  if InCombatLockdown and InCombatLockdown() then
    say("Wait until combat ends to show or hide the raid buffs bar.")
    return false
  end
  opt().raidBuffs = on and true or false
  if not bar then build() end
  if on then
    refresh()
    bar:Show()
  else
    bar:Hide()
  end
  return true
end

local function toggle()
  local nextOn = not (opt().raidBuffs and bar and bar:IsShown())
  if setVisible(nextOn) then
    say("Raid buffs bar " .. (opt().raidBuffs and "shown. Shift-drag a box (or drag its edge) to move it." or "hidden. Type /w60 buffs to show it again."))
  end
end

local function debugAuras()
  local auras, hadSecret = readPlayerAuras()
  local now = (GetTime and GetTime()) or 0
  local lines = {}
  for i, a in ipairs(auras) do
    local rem = a.exp > now and fmtTime(a.exp - now) or "perm"
    lines[#lines + 1] = ("%d: %s [%d] (%s)"):format(i, a.name, a.spellId or 0, rem)
  end
  local ssSlot
  for _, s in ipairs(SLOTS) do if s.kind == "soulstone" then ssSlot = s end end
  local ssS, ssD = itemCooldown(16896)
  local bs, bd = bagItemCooldown(ssSlot and ssSlot.items or {})
  local cast = opt().ssCast
  local ssInfo = (" | SS itemCD=%s/%s bagCD=%s/%s cast=%s"):format(
    ssS > 0 and fmtTime(math.max(0, ssS + ssD - now)) or "0", tostring(ssD),
    bs > 0 and fmtTime(math.max(0, bs + bd - now)) or "0", tostring(bd),
    type(cast) == "table" and tonumber(cast.at) and GetServerTime and fmtTime(math.max(0, (tonumber(cast.dur) or SOULSTONE_CD) - (GetServerTime() - tonumber(cast.at)))) or "none"
  )
  local summary = (#lines > 0 and table.concat(lines, ", ") or "none") .. (hadSecret and " (+secret)" or "") .. ssInfo
  WarlockSixtyDB = WarlockSixtyDB or {}
  WarlockSixtyDB.diag = WarlockSixtyDB.diag or {}
  WarlockSixtyDB.diag.buffs = summary:sub(1, 500)
  say("Active buffs (" .. #lines .. "): " .. summary)
end

local function onSpellCast(unit, _, spellID)
  if unit ~= "player" then return end
  local isSS = spellID and SOULSTONE_SPELLS[spellID]
  if not isSS and spellID then
    local name
    if C_Spell and C_Spell.GetSpellInfo then
      local ok, info = pcall(C_Spell.GetSpellInfo, spellID)
      if ok and info then name = info.name end
    elseif GetSpellInfo then
      local ok, n = pcall(GetSpellInfo, spellID)
      if ok then name = n end
    end
    local _, lower = safeStr(name)
    if lower and lower:find("soulstone resurrection", 1, true) then isSS = true end
  end
  if isSS then
    local target = (UnitExists and UnitExists("target") and UnitName and UnitName("target"))
      or (UnitName and UnitName("player")) or "target"
    opt().ssCast = { at = (GetServerTime and GetServerTime()) or 0, dur = SOULSTONE_CD, target = target }
    forgetSoulstoneHolder()
    if bar and bar:IsShown() then refresh() end
  end
end

-- At most one refresh every REFRESH_GAP seconds: the first event refreshes straight away, and any
-- that arrive within the gap share one more refresh at its end, so the bar is never left stale.
local REFRESH_GAP = 0.2
local lastRefreshAt, refreshQueuedAt = -math.huge, nil
local function requestRefresh()
  if not bar or not bar:IsShown() then return end
  local gt = (GetTime and GetTime()) or 0
  if refreshQueuedAt and gt - refreshQueuedAt <= 2 then return end -- (forgotten after 2s just in case)
  if gt - lastRefreshAt >= REFRESH_GAP or not (C_Timer and C_Timer.After) then
    lastRefreshAt = gt
    refresh()
    return
  end
  refreshQueuedAt = gt
  C_Timer.After(math.max(0.05, REFRESH_GAP - (gt - lastRefreshAt)), function()
    refreshQueuedAt = nil
    if not bar or not bar:IsShown() then return end
    lastRefreshAt = (GetTime and GetTime()) or 0
    local ok, err = pcall(refresh)
    if not ok and ns.noteError then ns.noteError("RaidBuffs refresh", err) end
  end)
end

-- What came of a click on a spell's box, for finding out why one does nothing (diag.buffClicks, the last 12): what the box
-- was set to cast, whether WoW said you could, and what WoW answered in the second after.
local clicks = CreateFrame("Frame")
clicks:Hide()
local CLICK_EVENTS = { "UNIT_SPELLCAST_SENT", "UNIT_SPELLCAST_SUCCEEDED", "UNIT_SPELLCAST_FAILED", "UNIT_SPELLCAST_FAILED_QUIET", "UNIT_SPELLCAST_INTERRUPTED", "UI_ERROR_MESSAGE" }
function noteClick(slot, by, button)
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  local st = state[slot.id]
  if type(diag) ~= "table" or not st then return end
  if type(diag.buffClicks) ~= "table" then diag.buffClicks = {} end
  local cast = st.castId or st.spell
  local can, poor
  if C_Spell and C_Spell.IsSpellUsable and cast then
    local ok, a, b = pcall(C_Spell.IsSpellUsable, cast)
    if ok and not isSecret(a) and not isSecret(b) then can, poor = a, b end
  end
  local e = { at = date and date("%m-%dT%H:%M:%S") or nil, box = slot.id, cast = tostring(cast), set = tostring(by:GetAttribute("type")),
    button = tostring(button), can = tostring(can), poor = poor and true or nil, fight = InCombatLockdown and InCombatLockdown() and true or nil, said = {} }
  table.insert(diag.buffClicks, e)
  while #diag.buffClicks > 12 do table.remove(diag.buffClicks, 1) end
  clicks.entry, clicks.left = e, 1
  for _, ev in ipairs(CLICK_EVENTS) do pcall(clicks.RegisterEvent, clicks, ev) end
  clicks:Show()
end
clicks:SetScript("OnEvent", function(self, event, unit, arg2, arg3, arg4)
  local e = self.entry
  if not e or #e.said >= 6 then return end
  local what
  if event == "UI_ERROR_MESSAGE" then what = arg2
  else
    if isSecret(unit) or unit ~= "player" then return end
    what = event == "UNIT_SPELLCAST_SENT" and arg4 or arg3
  end
  e.said[#e.said + 1] = event:gsub("^UNIT_SPELLCAST_", "") .. " " .. (isSecret(what) and "(hidden)" or tostring(what):sub(1, 80))
end)
clicks:SetScript("OnUpdate", function(self, dt)
  self.left = (self.left or 0) - (tonumber(dt) or 0)
  if self.left > 0 then return end
  for _, ev in ipairs(CLICK_EVENTS) do pcall(self.UnregisterEvent, self, ev) end
  self.entry = nil
  self:Hide()
end)

-- ---------- events ----------
local evFrame = CreateFrame("Frame")
evFrame:SetScript("OnEvent", function(_, event, arg1, arg2, arg3)
  if isSecret(arg1) then return end
  if event == "UNIT_AURA" and arg1 ~= "player" then return end
  if event == "UNIT_INVENTORY_CHANGED" and arg1 ~= "player" then return end
  if event == "UNIT_SPELLCAST_SUCCEEDED" and arg1 ~= "player" then return end
  if (event == "UNIT_HEALTH" or event == "UNIT_HAPPINESS") and arg1 ~= "pet" then return end
  if event == "UNIT_PET" and arg1 ~= "player" then return end
  local ok, err = pcall(function()
    if event == "PLAYER_LOGIN" then
      build()
      if SLOTS == HUNTER_SLOTS then
        -- Only a Hunter watches its pet (pet health changes often: only the pet's own events).
        for _, e in ipairs({ "UNIT_HEALTH", "UNIT_HAPPINESS" }) do
          if not pcall(evFrame.RegisterUnitEvent, evFrame, e, "pet") then pcall(evFrame.RegisterEvent, evFrame, e) end
        end
        pcall(evFrame.RegisterEvent, evFrame, "UNIT_PET")
      elseif SLOTS == MAGE_SLOTS then
        for _, e in ipairs({ "MINIMAP_UPDATE_TRACKING", "PLAYER_ALIVE", "PLAYER_UNGHOST" }) do pcall(evFrame.RegisterEvent, evFrame, e) end
      end
      placeBar()
      if opt().raidBuffs then refresh(); bar:Show() else bar:Hide() end
      return
    end
    if event == "UNIT_SPELLCAST_SUCCEEDED" then
      if isSecret(arg3) then return end
      onSpellCast(arg1, arg2, arg3)
      return
    end
    if event == "PLAYER_REGEN_ENABLED" then
      if dirtyAttrs then applyMacros() end
      if bar and bar:IsShown() then refresh() end
      return
    end
    if event == "SPELLS_CHANGED" then forgetSpells() end
    if event == "BAG_UPDATE_DELAYED" then forgetBags()
    elseif event == "UNIT_INVENTORY_CHANGED" or event == "WEAPON_ENCHANT_CHANGED" or event == "PLAYER_ENTERING_WORLD" or event == "SPELLS_CHANGED" then forgetGear()
    elseif event == "GROUP_ROSTER_UPDATE" then forgetSoulstoneHolder() end
    requestRefresh()
  end)
  if not ok and ns.noteError then ns.noteError("RaidBuffs " .. tostring(event), err) end
end)

for _, e in ipairs({
  "PLAYER_LOGIN", "PLAYER_ENTERING_WORLD", "UNIT_AURA", "BAG_UPDATE_DELAYED",
  "UNIT_INVENTORY_CHANGED", "SPELLS_CHANGED", "GROUP_ROSTER_UPDATE", "PLAYER_REGEN_ENABLED",
  "SPELL_UPDATE_COOLDOWN", "UNIT_SPELLCAST_SUCCEEDED", "WEAPON_ENCHANT_CHANGED",
}) do
  pcall(evFrame.RegisterEvent, evFrame, e)
end

ns.raidBuffs = {
  toggle = toggle,
  setVisible = setVisible,
  refresh = refresh,
  update = function() requestRefresh() end, -- (at most one every REFRESH_GAP seconds)
  debugAuras = debugAuras,
  SLOTS = SLOTS,
  RAID_BUFFS = RAID_BUFFS,
  -- for tools/addon-sim.lua
  ui = function() return { bar = bar, buttons = buttons, raidBtn = raidBtn, elixirs = elixirRow, state = state, raidState = raidState } end,
}
