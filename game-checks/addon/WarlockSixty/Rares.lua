-- The rare beasts a Hunter can tame, by zone, for the hunt window (Hunt.lua).
--
-- WoW gives addons no such list, so this one is put together from Forever fan databases read in
-- December 2026: foreverdb.net, almostgaming.com, warcraftmaps.com and forg.gg. A beast two of them
-- agree on stands as it is; one = true means only one of them lists it. Several levels and spawns
-- there are carried over from Classic and not seen in Forever yet. Beasts that need summoning are left out.
local _, ns = ...
local R = {}
ns.rares = R

-- { name, level (the highest, when it varies), family, e = rare elite, new = new in Forever, one = one source }
local function b(name, level, family, x)
  x = x or {}
  return { name = name, level = level, family = family, elite = x.e, new = x.new, one = x.one }
end
local E, NEW, ONE = { e = true }, { new = true }, { one = true }
local BY_ZONE = {
  ["Alterac Mountains"] = { b("Cranky Benj", 32, "Turtle"), b("Araga", 35, "Cat") },
  ["Ashenvale"] = { b("Mist Howler", 22, "Wolf"), b("Ursol'lok", 31, "Bear") },
  ["Badlands"] = { b("Broken Tooth", 37, "Cat"), b("Barnabus", 38, "Wolf"), b("Zaricotl", 56, "Carrion Bird", E) },
  ["The Barrens"] = { b("Dishu", 13, "Cat"), b("Snort the Heckler", 17, "Hyena"), b("Takk the Leaper", 19, "Raptor", E),
    b("Humar the Pridelord", 23, "Cat", E), b("Azzere the Skyblade", 25, "Wind Serpent") },
  ["Blasted Lands"] = { b("Grunter", 50, "Boar"), b("Ravage", 51, "Hyena"), b("Spiteflayer", 52, "Carrion Bird"), b("Clack the Reaver", 53, "Scorpid", ONE) },
  ["Burning Steppes"] = { b("Deathmaw", 53, "Wolf") },
  ["Darkshore"] = { b("Shadowclaw", 13, "Cat"), b("Strider Clutchmother", 20, "Tallstrider") },
  ["Desolace"] = { b("Giggler", 34, "Hyena") },
  ["Dun Morogh"] = { b("Jorul", 8, "Bear"), b("Ghostfang", 10, "Cat", NEW), b("Timber", 10, "Wolf"), b("Bjarn", 12, "Bear") },
  ["Durotar"] = { b("Raluk", 7, "Cat"), b("Shal'ma", 9, "Cat", NEW), b("Death Flayer", 11, "Scorpid") },
  ["Duskwood"] = { b("Lupos", 23, "Wolf"), b("Naraxis", 27, "Spider") },
  ["Dustwallow Marsh"] = { b("Dart", 38, "Raptor"), b("Ripscale", 39, "Crocolisk"), b("Darkmist Widow", 40, "Spider"), b("Hayoc", 41, "Wind Serpent") },
  ["Elwynn Forest"] = { b("Matriarch Bristlefur", 10, "Bear", NEW), b("Mother Fang", 10, "Spider", ONE) },
  ["Felwood"] = { b("Death Howl", 49, "Wolf"), b("Mongress", 50, "Bear"), b("Olm the Wise", 52, "Bird of Prey") },
  ["Feralas"] = { b("Snarler", 42, "Wolf"), b("Old Grizzlegut", 43, "Bear"), b("Arash-ethis", 49, "Wind Serpent") },
  ["Hillsbrad Foothills"] = { b("Creepthess", 24, "Spider"), b("Koartul", 25, "Turtle", E), b("Big Samras", 27, "Bear") },
  ["The Hinterlands"] = { b("Old Cliff Jumper", 42, "Wolf"), b("Ironback", 51, "Turtle") },
  ["Loch Modan"] = { b("Kackle", 16, "Crocolisk"), b("Lord Condar", 16, "Carrion Bird"), b("Shanda the Spinner", 19, "Spider"), b("Large Loch Crocolisk", 22, "Crocolisk") },
  ["Mount Hyjal"] = { b("Old Rusthowl", 58, "Wolf", { e = true, new = true }) },
  ["Mulgore"] = { b("Mokwa", 7, "Cat"), b("Mazzranache", 9, "Tallstrider"), b("The Rake", 10, "Cat") },
  ["Razorfen Kraul"] = { b("Blind Hunter", 32, "Bat", E) },
  ["Redridge Mountains"] = { b("Chatter", 23, "Spider") },
  ["Searing Gorge"] = { b("Rekk'tilac", 48, "Spider") },
  ["Silithus"] = { b("Krellack", 56, "Scorpid"), b("Gretheer", 57, "Spider") },
  ["Silverpine Forest"] = { b("Gorefang", 13, "Wolf"), b("Old Vicejaw", 14, "Bear"), b("Krethis Shadowspinner", 15, "Spider") },
  ["Stormwind City"] = { b("Sewer Beast", 50, "Crocolisk") },
  ["Stranglethorn Vale"] = { b("Kurmokk", 42, "Gorilla") },
  ["Tanaris"] = { b("Murderous Blisterpaw", 43, "Hyena"), b("Zopilote", 43, "Carrion Bird", E), b("Greater Firebird", 46, "Carrion Bird") },
  ["Teldrassil"] = { b("Mowgh", 8, nil, ONE), b("Duskstalker", 9, "Cat"), b("Nightscreech", 10, "Bird of Prey", NEW) },
  ["Thousand Needles"] = { b("Vile Sting", 35, "Scorpid", E) },
  ["Tirisfal Glades"] = { b("Coldrasp", 12, "Wolf", NEW), b("Ressan the Needler", 12, "Bat"), b("Sri'skulk", 13, "Spider") },
  ["Un'Goro Crater"] = { b("Uhk'loc", 53, "Gorilla") },
  ["Westfall"] = { b("Vultros", 26, "Carrion Bird") },
  ["Wetlands"] = { b("Leech Widow", 24, "Spider"), b("Carrodin", 25, "Bird of Prey"), b("Razormaw Matriarch", 31, "Raptor") },
  ["Winterspring"] = { b("Rak'shiri", 57, "Cat") },
  ["Zephras Isle"] = { b("Slydris", 6, "Fox", { e = true, new = true }), b("Fernfeather", 10, "Tallstrider", NEW), b("Mystmane", 13, "Bear", NEW) },
}
R.BY_ZONE = BY_ZONE

-- "The Barrens" and "Barrens" are the same place, and a curly apostrophe is an apostrophe.
local function key(zone) return (tostring(zone):lower():gsub("\226\128\153", "'"):gsub("^the%s+", "")) end
local BY_KEY = {}
for zone, list in pairs(BY_ZONE) do BY_KEY[key(zone)] = list end

--- The zone you're in, as the game names it, or nil.
function R.zone()
  if not GetRealZoneText then return nil end
  local ok, z = pcall(GetRealZoneText)
  if not ok or (ns.isSecret and ns.isSecret(z)) or type(z) ~= "string" or z == "" then return nil end
  return z
end

--- The rare beasts to tame in a zone (yours when left out), lowest level first: a list, empty when none are known.
function R.here(zone)
  zone = zone or R.zone()
  return zone and BY_KEY[key(zone)] or {}
end

--- Is it yours to tame at this level? WoW lets a Hunter tame beasts up to their own level.
function R.canTame(beast, level) return (level or 0) >= beast.level end
