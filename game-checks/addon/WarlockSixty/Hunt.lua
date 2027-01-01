-- Hunt: see what to kill without selecting it (part of JB Warlock Sixty).
--
-- WoW's raid markers are the wrong tool for this on Forever: an addon can't place one, and there are
-- only eight. What an addon may do freely is draw its own art on a nameplate, for any number of mobs,
-- in combat too. So this file draws:
-- (all of it on every character, whatever its class or level)
--   * over every mob an open quest wants: an icon for why (sword: kill, bag: drops, paw: tame),
--     how many are left, and a beam of light standing on it;
--   * the same over an object on the ground an open quest wants (a herb like Serpentbloom, a crate):
--     WoW shows an addon an object only while it's your "soft interact" target, so that's one at a
--     time, close by and in front of you, mid-screen if it has no nameplate;
--   * for the body or chest in front of you, or your dead target, with loot for you: a pale bag;
--   * over every mob on your hunt list: a big skull, a pulsing glow, a taller beam and a
--     line from the middle of the screen to it, with an alarm, a banner and a flash the first time;
--   * over rare mobs (outdoors): their own colour and sound.
-- The border turns green while a mob is in range of your attacks; mobs another player tapped go grey.
-- "Nearby" is a small list on screen of what's around, for mobs behind you, and of who's still missing.
--
-- Mobs are spotted when their nameplate shows (Hunter.lua raises that range), or when you target, soft
-- target or mouse over them. What a quest wants comes from ns.hunter.map (Hunter.lua).
--
-- Cheap: nothing runs until a wanted mob is near, then one check five times a second, which only
-- touches what changed. Art is built once per nameplate frame and reused, as WoW reuses those frames.
--
-- Saved: the hunt list on the character (chars[name].hunt), settings in WarlockSixtyDB.opt (hunt*).

local _, ns = ...
ns = ns or {}

local M = ns.hunter and ns.hunter.map
if not M or not M.there then return end -- half an update loaded: JB.lua tells you to restart WoW
local N = {}
ns.hunt = N

local plain, guidOf, nameOf, is = M.plain, M.guidOf, M.nameOf, M.is
local isObject, there = M.isObject, M.there
local MAX_PINS = 8
local AGAIN_AFTER = 300 -- seconds before the same mob can alarm again
local TICK = 0.2

-- kind -> icon, colour, icon size, beam height
local LOOK = {
  pin = { "Interface\\TargetingFrame\\UI-RaidTargetingIcon_8", { 1, 0.25, 1 }, 46, 150 },
  rare = { "Interface\\Icons\\INV_Misc_Head_Dragon_01", { 0.3, 0.9, 1 }, 36, 110 },
  kill = { "Interface\\Icons\\INV_Sword_04", { 1, 0.35, 0.2 }, 28, 70 },
  loot = { "Interface\\Icons\\INV_Misc_Bag_08", { 1, 0.82, 0.1 }, 28, 70 },
  tame = { "Interface\\Icons\\Ability_Hunter_BeastTaming", { 0.4, 1, 0.5 }, 28, 70 },
  take = { "Interface\\Icons\\INV_Misc_Bag_10", { 0.75, 0.85, 1 }, 28, 70 }, -- a body or chest to loot
  other = { "Interface\\GossipFrame\\AvailableQuestIcon", { 1, 1, 0.5 }, 28, 70 },
}
local RANK = { pin = 1, rare = 2, tame = 3, kill = 4, loot = 5, other = 6, take = 7 }
local GREEN = { 0.2, 1, 0.3 }
local SIZES = { { "small", 0.75 }, { "medium", 1 }, { "large", 1.35 }, { "huge", 1.8 } }
-- The alarm for the hunt list; a rare mob plays the ready check, a quest mob a map ping (Hunter.lua).
local ALARMS = { { "Alarm clock", "ALARM_CLOCK_WARNING_3", 12889 }, { "Raid warning", "RAID_WARNING", 8959 }, { "Loud bell", "ALARM_CLOCK_WARNING_2", 12867 } }
local RARE_SOUND = { "Ready check", "READY_CHECK", 8960 }
-- Spells whose range says "you can hit it now": any one in range is enough (Raptor Strike covers the
-- Hunter's melee dead zone). One the character hasn't learned gives no answer; with none, no green border.
local SHOT = {
  HUNTER = { "Auto Shot", "Raptor Strike" }, WARLOCK = { "Shadow Bolt" }, MAGE = { "Fireball", "Frostbolt" },
  PRIEST = { "Smite" }, DRUID = { "Wrath" }, SHAMAN = { "Lightning Bolt" }, PALADIN = { "Judgement" },
  WARRIOR = { "Charge", "Heroic Strike" }, ROGUE = { "Throw", "Sinister Strike" },
}

local plates = {}  -- nameplate unit -> true while it shows
local near = {}    -- nameplate unit -> { unit, guid, name, kind, m, art, inRange, tapped }
local arts = {}    -- nameplate frame -> its art (never stored on Blizzard's frame)
local alerted = {} -- guid -> when it last alarmed or was last near
local stats = { drawn = 0, alarms = 0, items = 0, far = 0, lootYes = 0, lootNo = 0, lootHidden = 0, range = "not checked yet", last = "none yet" }
local itemNote
local softs, softN = {}, 0 -- what WoW said about the last object and the last body, for Diagnostics
local problem      -- the last thing WoW refused, for Diagnostics
local ticker, list, win, banner, flash
local drawList, drawWin, plateOf, lookAt
local bodies = {} -- bodies around you by guid (its fields: "Bodies around you" below)
local tookAt = {} -- herbs, ore, chests by guid -> when you looted it
local cleared = {} -- loot you clicked away in the Nearby list, by guid: no bag, arrow or row for it any more
local group = { refused = {}, seen = {} } -- loot while in a group: see "Whose loot is it?" below
local ITEM = "softinteract" -- the object (or NPC, or corpse) WoW's Interact would act on

local function opt()
  if type(WarlockSixtyDB) ~= "table" then return {} end
  if type(WarlockSixtyDB.opt) ~= "table" then WarlockSixtyDB.opt = {} end
  return WarlockSixtyDB.opt
end
local function say(m) if ns.say then ns.say(m) end end
local function now() return (GetTime and GetTime()) or 0 end
local function later(s, fn)
  local function run()
    local ok, err = pcall(fn)
    if not ok and ns.noteError then ns.noteError("Hunt", err) end
  end
  if C_Timer and C_Timer.After then C_Timer.After(s, run) else run() end
end

function N.iconsOn() return opt().huntIconOff ~= true end
function N.beamsOn() return opt().huntBeamOff ~= true end
function N.listOn() return opt().huntListOff ~= true end
function N.raresOn() return opt().huntRareOff ~= true end
function N.itemsOn() return opt().huntItemOff ~= true and N.iconsOn() end
--- Loot tracking (bags, beam and arrow for what you could loot): off until you switch it on. (Until 1.33.0 it was on, with "huntLootOff".)
function N.lootOn() return opt().huntLoot == true end
--- How solid the quest and loot markers are: 0.1 to 1. Hunted and rare mobs are always fully solid.
function N.opacity() return math.max(0.1, math.min(1, tonumber(opt().huntAlpha) or 1)) end

--- Anything to watch for: false only with every marker switched off and nobody hunted.
function N.on() return N.iconsOn() or N.raresOn() or N.lootOn() or N.hasPins() end

local function note()
  local diag = type(WarlockSixtyDB) == "table" and WarlockSixtyDB.diag
  if not diag or not N.on() then return end
  local t = type(WarlockSixtyDB.tipQuests) == "table" and WarlockSixtyDB.tipQuests or {}
  diag.hunt = ("%d icons drawn, %d alarms (last: %s); hunting %d; quest items and loot: %d, interact settings %s; mob tooltips list kills: %s, drops: %s%s"):format(
    stats.drawn, stats.alarms, stats.last, #N.pins(), stats.items, itemNote(), t.kill and "yes" or "not seen", t.loot and "yes" or "not seen",
    problem and ("; problem: " .. problem) or "")
  diag.interact = ("%d changes; last object: %s; last body: %s; bodies with loot found without facing them: %d by asking; the game's loot event: %d with loot, %d emptied, %d hidden; how far your last target was: %s; %s"):format(
    softN, softs.object or "none yet", softs.body or "none yet", stats.far, stats.lootYes, stats.lootNo, stats.lootHidden, stats.range, N.itemPlates())
  diag.groupLoot = group.text() or diag.groupLoot -- the last time you were in a group, until the next
end

-- ---------- the hunt list ----------
local pinSet, pinSetFor -- lower-case name -> true, for the list it was made from

--- The names this character is hunting.
function N.pins()
  local c = ns.live and ns.live()
  if type(c) ~= "table" then return {} end
  if type(c.hunt) ~= "table" then return {} end
  return c.hunt
end
local function set()
  local l = N.pins()
  if pinSetFor ~= l or not pinSet then
    pinSet, pinSetFor = {}, l
    for _, n in ipairs(l) do pinSet[n:lower()] = true end
  end
  return pinSet
end
function N.hasPins() return #N.pins() > 0 end
function N.isPinned(name) return type(name) == "string" and set()[name:lower()] == true end

--- The name if this unit is a living one on the hunt list. A friendly one counts too (an NPC you're
--- looking for); players and pets never do.
function N.pinOn(unit)
  if not next(set()) or not there(unit) or is(UnitIsPlayer, unit) or is(UnitIsDead, unit) then return nil end
  if is(UnitIsUnit, unit, "pet") or is(UnitPlayerControlled, unit) then return nil end
  local name = nameOf(unit)
  return name and N.isPinned(name) and name or nil
end

local refreshAll
local function changed()
  pinSet = nil
  refreshAll()
  if drawWin then drawWin() end
end

--- Adds a name to the hunt list. Returns ok, or nil and why not.
function N.add(name)
  -- it goes into a macro line, so nothing that means something there
  name = tostring(name or ""):gsub("[%c%[%];|/]", ""):gsub("^%s+", ""):gsub("%s+$", "")
  if #name < 2 or #name > 60 then return nil, "type the mob's full name" end
  if N.isPinned(name) then return nil, name .. " is already on the hunt list" end
  local c = ns.live and ns.live()
  if type(c) ~= "table" then return nil, "not logged in yet" end
  if #N.pins() >= MAX_PINS then return nil, ("the hunt list is full (%d): remove one first"):format(MAX_PINS) end
  if type(c.hunt) ~= "table" then c.hunt = {} end
  c.hunt[#c.hunt + 1] = name
  changed()
  return true
end

function N.remove(name)
  local l = N.pins()
  for i, n in ipairs(l) do
    if n:lower() == tostring(name):lower() then table.remove(l, i); changed(); return true end
  end
end

--- Adds or removes a name, and says so.
function N.toggle(name)
  if N.isPinned(name) then N.remove(name); say("No longer hunting " .. name .. "."); return end
  local ok, why = N.add(name)
  if ok then say(("Hunting |cffff66ff%s|r: you'll get an alarm, a skull and a line to it when it's near."):format(N.pins()[#N.pins()]))
  else say("Can't hunt that: " .. why .. ".") end
end

--- Your target (else the soft target, else the mouseover) goes on or off the hunt list.
function N.toggleTarget()
  for _, u in ipairs({ "target", "softenemy", "mouseover" }) do
    if is(UnitExists, u) and not is(UnitIsPlayer, u) and not is(UnitPlayerControlled, u) then
      local name = nameOf(u)
      if name then N.toggle(name); return end
    end
  end
  say("Target or point at a mob first, or type its name: /w60 hunt <name>.")
end

-- Hunted names in view: on a nameplate, or your target (it can be past nameplate range).
local function inView()
  local here = {}
  for _, t in pairs(near) do if t.kind == "pin" and t.name then here[t.name:lower()] = true end end
  local mine = N.pinOn("target")
  if mine then here[mine:lower()] = true end
  return here
end

-- ---------- what a unit is ----------
local function outdoors()
  local inside = IsInInstance and is(IsInInstance)
  return not inside
end

-- WoW's cursor for a unit, as a plain word ("gatherherbs", "mine", "pickup", ...), or nil. Forever answers
-- with an atlas like "Cursor Crosshair_Mine_64"; "unable" in front means too far away or no skill.
local probe
local function cursorOf(unit)
  if not SetUnitCursorTexture then return nil end
  if not probe then
    probe = UIParent:CreateTexture(nil, "BACKGROUND")
    probe:SetSize(1, 1)
    probe:SetAlpha(0)
  end
  local ok, has = pcall(SetUnitCursorTexture, probe, unit, nil, true)
  if not ok or not plain(has) then return nil end
  for _, get in ipairs({ "GetAtlas", "GetTexture" }) do
    local okG, v = pcall(function() return probe[get](probe) end)
    v = okG and plain(v)
    if type(v) == "string" and v ~= "" then
      v = v:lower():gsub("\\", "/"):match("([^/]+)$") or ""
      return (v:gsub("%.blp$", ""):gsub("^cursor[ _]", ""):gsub("^crosshair[ _]", ""):gsub("_%d+$", ""))
    elseif type(v) == "number" then return "file " .. v end
  end
end
local LOOT_CURSOR = { pickup = true, lootall = true, loot = true, gatherherbs = true, mine = true }

-- Loot for you. A body: the game knows. An object: WoW doesn't tell a chest from a mailbox, so it's one
-- with a gathering or loot cursor, one you've looted something from before (learned, all characters), or
-- one named like a container.
local CONTAINER = { "chest", "footlocker", "strongbox", "lockbox", "coffer", "cache", "crate", "barrel", "clam", "^box of", "^sack of" }
local function body(unit) return not isObject(unit) and is(UnitExists, unit) and is(UnitIsDead, unit) and not is(UnitIsPlayer, unit) end
local function pickable(unit) return isObject(unit) or body(unit) end
-- A yes/no question to the game: its (up to two) answers, or nil when it doesn't say.
local function ask(fn, arg)
  if not fn or arg == nil then return nil end
  local ok, a, b = pcall(fn, arg)
  if not ok then return nil end
  a, b = plain(a), plain(b)
  if type(a) ~= "boolean" then a = nil end
  if type(b) ~= "boolean" then b = nil end
  return a, b
end
-- UnitHasLootInteraction is what Blizzard's own gamepad Interact button goes by, for your interact target
-- and your target; CanLootUnit takes a GUID, so it can be asked about a body you're not facing.

-- Whose loot is it? In a group each body is one member's to open first (group loot), and WoW doesn't document
-- whether UNIT_LOOT and "has loot" mean loot for you or for anyone. 1.23.0 also wanted CanLootUnit's second
-- answer, "can loot", and so showed most bags only once you stood at the body: in a real dungeon 7 of the 12
-- bodies the player looted had said "has loot, can't loot" until then. So that one is about reach, not about
-- whose it is, and "has loot" is what counts, near or far. If the game then refuses ("You don't have permission
-- to loot that corpse"), that body's bag goes until the game says something new about it. What was said about
-- each body, and what came of it, is counted for Diagnostics (diag.groupLoot): bodies that empty without you
-- would mean that "has loot" is said of other members' loot too.
function group.on()
  if is(IsInGroup) then return true end
  local ok, n = pcall(GetNumGroupMembers or function() end)
  n = ok and plain(n)
  return type(n) == "number" and n > 1
end
function group.note(guid)
  local s = group.seen[guid]
  if not s then
    group.n = (group.n or 0) + 1
    if group.n > 200 then group.seen, group.n = {}, 1 end -- plenty to learn from
    s = {}
    group.seen[guid] = s
    local ok, how = pcall(C_PartyInfo and C_PartyInfo.GetLootMethod or GetLootMethod or function() end)
    how = ok and plain(how)
    if type(how) == "string" or type(how) == "number" then group.method = how end -- 3 or "group": group loot
  end
  return s
end
--- In a group: true if this body has loot for you, as far as the game says without facing it.
function group.yours(guid)
  local has, can = ask(CanLootUnit, guid)
  local s, b = group.note(guid), bodies[guid]
  if has ~= nil then
    local said = tostring(has) .. "/" .. tostring(can)
    if has or not s.asked then s.asked = said end -- what it said while there was loot, not after
  end
  local yes = has or (has == nil and b and (b.told or b.sure)) or false
  if not yes then group.refused[guid] = nil end -- it says no by itself now, so a later yes is news
  return yes and not group.refused[guid], has
end
--- What came of it: "looted" or "refused". The first refusal stays on record, also if you looted it later.
function group.result(guid, what)
  local s = group.note(guid)
  if what == "gone" then s.result = s.result or "emptied without you"; return end
  s.result = s.result and s.result ~= what and "refused, then looted" or what
end
function group.text()
  local by, order, none = {}, {}, 0
  for _, s in pairs(group.seen) do
    if s.event or s.faced or (s.asked and s.asked:find("^true")) then
      local k = ("event %s, asked %s, faced %s: %s"):format(s.event or "none", s.asked or "no answer", s.faced or "never", s.result or "not tried")
      if not by[k] then by[k] = 0; order[#order + 1] = k end
      by[k] = by[k] + 1
    else none = none + 1 end
  end
  if #order == 0 then return nil end
  table.sort(order, function(a, b) if by[a] ~= by[b] then return by[a] > by[b] end return a < b end)
  local out = {}
  for i = 1, math.min(#order, 12) do out[i] = by[order[i]] .. "x " .. order[i] end
  return ("loot method %s; %s; %dx fought, no loot for you"):format(tostring(group.method or "not said"), table.concat(out, "; "), none)
end

local function hasLoot(unit)
  if cleared[guidOf(unit) or 0] then return false end
  if isObject(unit) then
    local took = tookAt[guidOf(unit) or 0]
    if took and now() - took < 5 then return false end -- (WoW still offers it for a moment; a vein can have more in it)
    if ask(UnitHasLootInteraction, unit) then return true end
    local name = nameOf(unit)
    if LOOT_CURSOR[cursorOf(unit) or ""] then return true end
    if not name then return false end
    local known = type(WarlockSixtyDB) == "table" and WarlockSixtyDB.lootPlaces
    if type(known) == "table" and known[name] then return true end
    for _, w in ipairs(CONTAINER) do if name:lower():find(w) then return true end end
    return false
  end
  if not body(unit) then return false end
  local says = ask(UnitHasLootInteraction, unit)
  local guid = guidOf(unit)
  if guid and group.on() then
    if bodies[guid] and says ~= nil then bodies[guid].sure = says or nil end
    if says ~= nil then
      local s = group.note(guid)
      if says or not s.faced then s.faced = says and "yes" or "no" end
    end
    local yours = group.yours(guid)
    return (yours or says and not group.refused[guid]) and true or false
  end
  if says then return true end
  local has, can = ask(CanLootUnit, guid)
  if has ~= nil then return has and (says == nil or can ~= false) end
  if says ~= nil then return says end
  -- the game doesn't say: WoW's Interact only picks bodies there's something to do with
  return unit == ITEM or is(UnitIsUnit, unit, ITEM)
end

--- You opened loot: an object it came from is a place with loot from now on (not your fishing bobber).
function N.learnPlace()
  if not N.lootOn() or type(WarlockSixtyDB) ~= "table" or is(IsFishingLoot) then return end
  local ok, n = pcall(GetNumLootItems or function() end)
  for slot = 1, (ok and tonumber(n)) or 0 do
    local okS, guid = pcall(GetLootSourceInfo or function() end, slot)
    guid = okS and plain(guid)
    if type(guid) == "string" and guid:find("^GameObject%-") then
      local name = M.seenName(guid) or (guidOf(ITEM) == guid and nameOf(ITEM))
      if name then
        if type(WarlockSixtyDB.lootPlaces) ~= "table" then WarlockSixtyDB.lootPlaces = {} end
        WarlockSixtyDB.lootPlaces[name] = true
      end
    end
  end
end

--- Why this unit matters: "pin", a quest kind, "rare" or "take" (loot), with the quest match; or nil.
function N.classify(unit)
  if N.pinOn(unit) then return "pin", nil, nameOf(unit) end
  if not there(unit) then return nil end
  local object = isObject(unit)
  if (object and N.itemsOn()) or (not object and N.iconsOn()) then
    local m, name = M.wanted(unit)
    if m then return m.kind, m, name end
  end
  if N.lootOn() and hasLoot(unit) then return "take", nil, nameOf(unit) end
  if not object and N.raresOn() and outdoors() and UnitClassification then
    local ok, c = pcall(UnitClassification, unit)
    c = ok and plain(c)
    if (c == "rare" or c == "rareelite") and not is(UnitIsDead, unit) and not is(UnitIsPlayer, unit) and not M.notAMob(unit) then
      return "rare", nil, nameOf(unit)
    end
  end
end

--- True in range of your attacks (a thing to pick up: in reach), false out of it, nil when this character has no spell to tell.
local function inShot(unit)
  if pickable(unit) then return is(UnitIsInInteractRange, unit) or nil end -- in reach of your Interact button
  local _, class = UnitClass("player")
  local known
  for _, spell in ipairs(SHOT[class] or {}) do
    local fn = (C_Spell and C_Spell.IsSpellInRange) or IsSpellInRange
    local ok, v = pcall(fn or function() end, spell, unit)
    v = ok and plain(v)
    if v == true or v == 1 then return true end
    if v == false or v == 0 then known = false end
  end
  return known
end

-- ---------- art on a nameplate ----------
local BEAM_PARTS = 8

local function buildArt(plate)
  local f = CreateFrame("Frame", nil, plate)
  f:SetSize(10, 10)
  -- keep full size and brightness on far, hidden-behind-something or untargeted nameplates
  if f.SetIgnoreParentAlpha then f:SetIgnoreParentAlpha(true) end
  if f.SetIgnoreParentScale then f:SetIgnoreParentScale(true) end
  f:SetFrameStrata("LOW")

  f.beam = {}
  for i = 1, BEAM_PARTS do
    local t = f:CreateTexture(nil, "BACKGROUND")
    f.beam[i] = t
  end
  f.glow = f:CreateTexture(nil, "BORDER")
  f.glow:SetTexture("Interface\\Buttons\\UI-ActionButton-Border")
  f.glow:SetBlendMode("ADD")
  f.back = f:CreateTexture(nil, "ARTWORK") -- the coloured border, behind the icon
  f.icon = f:CreateTexture(nil, "OVERLAY")
  f.icon:SetPoint("BOTTOM", f, "BOTTOM", 0, 2)
  f.back:SetPoint("TOPLEFT", f.icon, "TOPLEFT", -2, 2)
  f.back:SetPoint("BOTTOMRIGHT", f.icon, "BOTTOMRIGHT", 2, -2)
  f.glow:SetPoint("CENTER", f.icon, "CENTER")
  f.count = f:CreateFontString(nil, "OVERLAY")
  f.count:SetPoint("LEFT", f.icon, "RIGHT", 5, 0)
  f.label = f:CreateFontString(nil, "OVERLAY")
  f.label:SetPoint("RIGHT", f.icon, "LEFT", -5, 0)

  if f.glow.CreateAnimationGroup then
    local g = f.glow:CreateAnimationGroup()
    g:SetLooping("BOUNCE")
    local a = g:CreateAnimation("Alpha")
    a:SetFromAlpha(0.25); a:SetToAlpha(1); a:SetDuration(0.5)
    f.pulse = g
  end
  return f
end

-- The line from the middle of the screen (about where you stand) to a hunted mob.
local function tether(f, on, c)
  if not on then if f.line then f.line:Hide() end return end
  if f.line == nil then
    f.line = false
    local ok, err = pcall(function()
      local l = f:CreateLine(nil, "BACKGROUND")
      l:SetThickness(3)
      l:SetStartPoint("CENTER", UIParent, 0, -60)
      l:SetEndPoint("BOTTOM", f, 0, 0)
      f.line = l
    end)
    if not ok then problem = "no line to a hunted mob (" .. tostring(err):sub(1, 80) .. ")"; f.line = false end
  end
  if f.line then f.line:SetColorTexture(c[1], c[2], c[3], 0.55); f.line:Show() end
end

local spot -- where the marker goes when WoW gives the interact target no nameplate: mid-screen, above you
local function left(m)
  local o = m and m.o
  return o and o.need and math.max(0, o.need - (o.have or 0)) or nil
end

local function style(t)
  local f = t.art
  if not f then return end
  local look = LOOK[t.kind] or LOOK.other
  local c, size, tall = look[2], look[3], look[4]
  local hunted = t.kind == "pin" or t.kind == "rare"
  local ui = (UIParent.GetEffectiveScale and tonumber(UIParent:GetEffectiveScale())) or 1
  f:SetScale(ui * SIZES[opt().huntSize or 2][2])
  f:ClearAllPoints()
  f:SetPoint("BOTTOM", f.plate, "TOP", 0, 6)
  f.spot = f.plate == spot or f.mid == true
  f:SetAlpha((hunted and 1 or N.opacity()) * (t.tapped and 0.35 or 1))

  f.icon:SetSize(size, size)
  f.icon:SetTexture(look[1])
  if look[1]:find("\\Icons\\", 1, true) then f.icon:SetTexCoord(0.08, 0.92, 0.08, 0.92) else f.icon:SetTexCoord(0, 1, 0, 1) end
  if f.icon.SetDesaturated then f.icon:SetDesaturated(t.tapped and true or false) end
  local edge = t.tapped and { 0.5, 0.5, 0.5 } or (t.inRange and GREEN) or c
  f.back:SetColorTexture(edge[1], edge[2], edge[3], t.kind == "pin" and 0.35 or 1)

  f.glow:SetSize(size * 2.1, size * 2.1)
  f.glow:SetVertexColor(edge[1], edge[2], edge[3])
  local glow = not t.tapped and (hunted or t.inRange) and true or false
  f.glow:SetShown(glow)
  if f.pulse then if glow and hunted then f.pulse:Play() else f.pulse:Stop() end end

  for i, b in ipairs(f.beam) do
    local h = tall / BEAM_PARTS
    b:ClearAllPoints()
    b:SetSize(hunted and 7 or 4, h)
    b:SetPoint("BOTTOM", f.icon, "TOP", 0, 3 + (i - 1) * h)
    b:SetColorTexture(edge[1], edge[2], edge[3], 0.8 * (1 - (i - 1) / BEAM_PARTS))
    b:SetShown(N.beamsOn() and not t.tapped and not f.spot)
  end

  f.count:SetFont("Fonts\\FRIZQT__.TTF", hunted and 18 or 16, "OUTLINE")
  f.count:SetTextColor(1, 1, 1)
  local n = left(t.m)
  local text = (n and tostring(n) or "") .. ((t.m and t.m.maybe) and "?" or "")
  if f.spot then text = (t.kind == "take" and t.name and "Loot: " or "") .. (t.name or "Loot") .. (text ~= "" and (" " .. text) or "") end -- it isn't over the thing, so say what it is
  f.count:SetText(text)
  f.label:SetFont("Fonts\\FRIZQT__.TTF", 14, "OUTLINE")
  f.label:SetTextColor(c[1], c[2], c[3])
  f.label:SetText(t.kind == "pin" and "WANTED" or (t.kind == "rare" and "RARE" or ""))
  tether(f, hunted and not t.tapped and not t.inRange and N.beamsOn(), c)
  f:Show()
end

local function plateFor(unit)
  if not (C_NamePlate and C_NamePlate.GetNamePlateForUnit) then problem = "no C_NamePlate"; return nil end
  local ok, plate = pcall(C_NamePlate.GetNamePlateForUnit, unit)
  if not ok or type(plate) ~= "table" then return nil end
  if plate.IsForbidden and plate:IsForbidden() == true then problem = "nameplates are locked by WoW here"; return nil end
  if (unit == ITEM or unit == "target") and plate.IsVisible and plate:IsVisible() == false then return nil end -- it's there, but not shown
  return plate
end
-- Where a marker is drawn: the nameplate, else (what you'd interact with, or your dead target; not while
-- fighting) mid-screen. With a gamepad on that's the normal case out in the world: Blizzard's Core.lua keeps
-- SoftTargetNameplateInteract at 0, so bodies and objects get no nameplate. (In dungeons: see "over" below.)
-- None for what Dots.lua has a beacon or the beam on: one marker is enough.
local function anchorFor(unit, kind)
  local D = ns.dots
  if (kind or near[unit] and near[unit].kind) == "take" and D and D.has and (D.onBody(guidOf(unit)) or isObject(unit) and D.has(guidOf(unit), true)) then return nil end
  local plate = plateFor(unit)
  if plate or (unit ~= ITEM and unit ~= "target") or (InCombatLockdown and InCombatLockdown()) then return plate end
  if not spot then
    spot = CreateFrame("Frame", nil, UIParent)
    spot:SetSize(1, 1)
    spot:SetPoint("CENTER", 0, 110)
  end
  return spot
end

local function hideArt(t)
  local f = t.art
  if not f then return end
  if f.pulse then f.pulse:Stop() end
  f:Hide()
end

local function drop(unit)
  local t = near[unit]
  if not t then return end
  near[unit] = nil
  if t.guid and alerted[t.guid] then alerted[t.guid] = now() end
  local other
  for _, o in pairs(near) do if o.art and o.art == t.art then other = true end end -- mid-screen is shared
  if not other then hideArt(t) end
  if drawList then drawList() end
end

-- ---------- the alarm ----------
local function play(s)
  if PlaySound then pcall(PlaySound, (SOUNDKIT and SOUNDKIT[s[2]]) or s[3], "Master") end
end
function N.alarmSound() return ALARMS[opt().huntSound or 1] or ALARMS[1] end

local bannerFor = 0
local function showBanner(text, sub, c)
  if not banner then
    banner = CreateFrame("Frame", nil, UIParent)
    banner:SetSize(700, 70)
    banner:SetPoint("TOP", 0, -150)
    banner:SetFrameStrata("HIGH")
    banner.text = banner:CreateFontString(nil, "OVERLAY")
    banner.text:SetPoint("TOP")
    banner.text:SetFont("Fonts\\FRIZQT__.TTF", 30, "THICKOUTLINE")
    banner.sub = banner:CreateFontString(nil, "OVERLAY")
    banner.sub:SetPoint("TOP", banner.text, "BOTTOM", 0, -4)
    banner.sub:SetFont("Fonts\\FRIZQT__.TTF", 16, "OUTLINE")
    flash = CreateFrame("Frame", nil, UIParent)
    flash:SetAllPoints(UIParent)
    flash:SetFrameStrata("BACKGROUND")
    flash.tex = flash:CreateTexture(nil, "BACKGROUND")
    flash.tex:SetAllPoints()
    flash.tex:SetTexture("Interface\\FullScreenTextures\\LowHealth")
    flash.tex:SetBlendMode("ADD")
    flash:Hide()
  end
  banner.text:SetText(text); banner.text:SetTextColor(c[1], c[2], c[3])
  banner.sub:SetText(sub); banner.sub:SetTextColor(1, 1, 1)
  banner:Show()
  flash.tex:SetVertexColor(c[1], c[2], c[3])
  flash:Show()
  later(0.4, function() flash:Hide() end)
  bannerFor = bannerFor + 1
  local mine = bannerFor
  later(5, function() if mine == bannerFor then banner:Hide() end end)
end

--- The alarm for a hunted or rare mob: once per mob, again only after five minutes away.
local function alarm(kind, guid, name, inRange)
  if kind ~= "pin" and kind ~= "rare" then return end
  local key = guid or name
  if not key then return end
  local at = alerted[key]
  alerted[key] = now()
  if at and now() - at < AGAIN_AFTER then return end
  stats.alarms, stats.last = stats.alarms + 1, tostring(name)
  local c = LOOK[kind][2]
  local where = inRange and "in range" or "near you"
  if kind == "pin" then
    local s = N.alarmSound()
    play(s)
    later(1.2, function() play(s) end)
    showBanner(tostring(name):upper(), "On your hunt list: " .. where, c)
  else
    play(RARE_SOUND)
    showBanner(tostring(name), "Rare mob " .. where, c)
  end
  if ns.tools then ns.tools.buzz(kind == "pin" and "hunt" or "rare") end
  if N.onAlarm then N.onAlarm(kind, tostring(name)) end
  say(("|cff%02x%02x%02x%s|r is %s."):format(c[1] * 255, c[2] * 255, c[3] * 255, tostring(name), where))
  note()
end

-- ---------- spotting ----------
-- WoW can hide who a mob is once you're fighting. A mob recognised before that keeps its art while its
-- nameplate stays up; only its count moves on, and it goes when its objective is finished.
local function keepHidden(t)
  if not t.m or not t.m.o.need then return true end
  for _, o in ipairs((M.open())) do
    if o.kind == t.m.o.kind and o.lower == t.m.o.lower then t.m = { kind = t.m.kind, maybe = t.m.maybe, o = o }; return true end
  end
  return false
end

-- The nameplate unit of an object or body (your interact target or target), if it has one.
function plateOf(unit)
  local g = guidOf(unit)
  for u in pairs(plates) do
    if pickable(u) and (is(UnitIsUnit, u, unit) or (g and guidOf(u) == g)) then return u end
  end
end

--- Looks at a nameplate's unit: draws, updates or removes its art.
function N.look(unit)
  if unit == ITEM then
    N.lookItem()
    return
  end
  lookAt(unit)
end

-- What WoW says about the interact target (or your dead target), for Diagnostics. A body you've just
-- emptied doesn't take the place of what was said while it had loot.
local function noteItem()
  local unit = pickable(ITEM) and ITEM or (body("target") and "target")
  if not unit then return end
  local object, guid, loot = isObject(unit), guidOf(unit), hasLoot(unit)
  if not object then
    if not loot and softs.guid == guid then return end
    softs.guid = guid
  end
  local u = near[unit] and unit or plateOf(unit)
  local t = u and near[u]
  local has, can = ask(CanLootUnit, guid)
  softs[object and "object" or "body"] = ("%s (%s), cursor %s, %s, game says %s/%s/%s, %s"):format(nameOf(unit) or "name hidden", unit == ITEM and "interact" or "target",
    tostring(cursorOf(unit) or "none"), object and (M.related(unit) and "quest says yes" or "quest says no") or (loot and "has loot" or "no loot"),
    tostring(ask(UnitHasLootInteraction, unit)), tostring(has), tostring(can),
    not t and "no marker wanted" or not t.art and "no marker drawn" or t.art.spot and "marker mid-screen (no nameplate)" or "marker on its nameplate")
end

-- The bag matters most: the arrow and the distance are extras. So each runs on its own, and one that fails is
-- switched off for the session (and noted for Diagnostics) while the bag still shows, as it did before them.
local broken = {}
local function extra(what, fn, ...)
  if broken[what] then return nil end
  local ok, a, b = pcall(fn, ...)
  if ok then return a, b end
  broken[what] = true
  problem = what .. ": " .. tostring(a)
  if ns.noteError then ns.noteError("Hunt " .. what, a) end
end
--- What you could pick up: the interact target (an object or a body), else your target once it's dead.
function N.lookItem()
  local u = pickable(ITEM) and plateOf(ITEM)
  if u then drop(ITEM); lookAt(u) elseif not pickable(ITEM) then drop(ITEM) else lookAt(ITEM) end
  if near[u or ITEM] or not N.lootOn() or not body("target") then drop("target")
  else
    u = plateOf("target")
    if u then drop("target"); lookAt(u) else lookAt("target") end
  end
  noteItem()
end

-- Bodies around you with loot, faced or not. The game's UNIT_LOOT event says which body (by GUID) has loot
-- for you, and when it's gone. In case it doesn't come, mobs you targeted, or whose nameplate went during a
-- fight, are also asked about once a second. The Nearby list names them, and the ones you
-- aren't facing get one bag mid-screen between them. An arrow and a distance go with it when they can.
-- Things you can loot that aren't bodies (a herb, ore, a chest) are kept here too once you've faced them: see
-- "What you turned away from" below.
-- bodies: guid -> { name, at, loot, told (by the event), asked (the game said yes when asked),
--   sure (in a group: the game said it's yours while you faced it), fell (its place was noted),
--   sx, sy, smap (where you stood when it got loot), x, y, map, seen, rough (about where it is, below),
--   object (not a body), reached (you've been within reach of it), missed (seconds it wasn't there) }
local BODY_TIME, MAX_BODIES = 180, 30
local LOOT_TIME, OBJECT_TIME = 600, 900 -- seconds: a body known to have loot, and a herb, ore or chest
local BACK_FROM, BACK_TO = 8, 300 -- yards: nearer it's in view anyway, further you've left it
local ASK_TO = 40 -- yards: from further off, WoW's "no loot" may only mean you're too far away
local watcher = CreateFrame("Frame")
watcher:Hide()

-- Where you stand: yards north, yards west, and the map. nil in a dungeon (WoW doesn't say).
local function here()
  if not UnitPosition then return nil end
  local ok, north, west, _, map = pcall(UnitPosition, "player")
  if not ok then return nil end
  north, west, map = plain(north), plain(west), plain(map)
  if type(north) ~= "number" or type(west) ~= "number" then return nil end
  return north, west, map
end

-- Where a mob is: WoW tells an addon only where you are and which way you face. So while you fight your
-- target it's worked out: that way, as far off as range checks say (does this item reach it?).
-- Items every client knows, by their range in yards; you needn't own them. A second in case one is gone.
local REACH = { { 5, 8149, 17117 }, { 10, 9606, 17626 }, { 15, 4559 }, { 20, 10645, 4388 }, { 25, 13289 }, { 30, 835, 7734 }, { 35, 18904 }, { 40, 4945 } }
if C_Item and C_Item.RequestLoadItemDataByID then -- (the game answers only for items it has loaded)
  for _, r in ipairs(REACH) do for i = 2, #r do pcall(C_Item.RequestLoadItemDataByID, r[i]) end end
end
local function reaches(fn, what, unit)
  if not fn then return nil end
  local ok, v = pcall(fn, what, unit)
  v = ok and plain(v)
  if v == true or v == 1 then return true elseif v == false or v == 0 then return false end
end
-- At least and at most how far a unit is, in yards. nil when WoW won't say.
local function howFar(unit)
  local lo, hi = nil, nil
  -- in combat WoW blocks these checks on anything you can't attack
  if InCombatLockdown and InCombatLockdown() and not is(UnitCanAttack, "player", unit) then return nil end
  local item = (C_Item and C_Item.IsItemInRange) or IsItemInRange
  for _, r in ipairs(REACH) do
    local v = reaches(item, r[2], unit)
    if v == nil and r[3] then v = reaches(item, r[3], unit) end
    if v then hi = r[1]; break elseif v == false then lo = r[1] end
  end
  if not hi then -- further than all of those, or none answered: your shot reaches from 8 to 35 yards
    local spell = (C_Spell and C_Spell.IsSpellInRange) or IsSpellInRange
    if select(2, UnitClass("player")) == "HUNTER" then
      if reaches(spell, "Raptor Strike", unit) then hi = 5
      elseif reaches(spell, "Auto Shot", unit) then lo, hi = math.max(lo or 0, 8), 35 end
    end
  end
  if not lo and not hi then return nil end
  return lo or 0, hi or lo + 5
end
local function faces()
  local ok, f = pcall(GetPlayerFacing or function() end)
  f = ok and plain(f)
  return type(f) == "number" and f or nil
end

-- Where a mob is: worked out while it's alive, from how far off it is and the way you face, and then left
-- alone. shot: you just hit it with something, so you do face it. Running without shooting you may well
-- face away, so that says nothing, unless it's right on you.
local OLD, ROUGH = 5, 12 -- seconds a reading is good for; yards between least and most that are too vague for a number
local function sight(shot)
  local guid = guidOf("target")
  local b = guid and bodies[guid]
  if not b or is(UnitIsDead, "target") then return end
  local lo, hi = howFar("target")
  stats.range = lo and ("%d to %d yd"):format(lo, hi) or "WoW doesn't say"
  local x, y, map = here()
  if not lo or not x then return end
  local okS, speed = pcall(GetUnitSpeed or function() end, "player")
  speed = okS and plain(speed)
  local f, d = faces(), (lo + hi) / 2
  if not f or (not shot and type(speed) == "number" and speed > 0) then
    if hi > 10 then return end
    f, d = 0, 0
  end
  b.from = d > 0 and { x, y, lo, hi, f } or nil -- what that was worked out from, for aim.fix
  b.x, b.y, b.map, b.seen, b.rough = x + math.cos(f) * d, y + math.sin(f) * d, map, now(), hi - lo > ROUGH
end
-- Mobs on you that aren't your target: where you stand is near enough. Others can't be told.
local function sightOthers()
  if not (InCombatLockdown and InCombatLockdown()) then return end
  local x, y, map = here()
  for unit, p in pairs(plates) do
    if type(p) == "table" and not is(UnitIsDead, unit) then
      local _, hi = howFar(unit)
      if x and hi and hi <= 10 then p.x, p.y, p.map = x, y, map else p.x = nil end
    end
  end
end
-- It just got loot, so it lies still from here on: keep a fresh reading, else forget it.
local function placeOf(b, guid)
  if b.x and now() - (b.seen or 0) <= OLD then return end
  b.x, b.y, b.map, b.rough, b.from = nil, nil, nil, nil, nil
  for _, p in pairs(plates) do
    if type(p) == "table" and p[1] == guid and p.x then b.x, b.y, b.map = p.x, p.y, p.map end
  end
end
-- How far you are now from a body that's your target (or what you'd interact with), as WoW says: at least
-- and at most, the last nil for "further". nil when it doesn't say, or in combat (it may not be asked then).
local function liveFar(guid)
  if InCombatLockdown and InCombatLockdown() then return nil end
  for _, unit in ipairs({ ITEM, "target" }) do
    if guidOf(unit) == guid then
      if is(UnitIsInInteractRange, unit) then return 0, 5 end
      local close, near28 = reaches(CheckInteractDistance, unit, 3), reaches(CheckInteractDistance, unit, 4) -- duel, follow
      if close then return 0, 10 elseif near28 then return close == false and 7 or 0, 28 elseif near28 == false then return 28, nil end
    end
  end
end

-- Aiming better. A body is first put straight ahead of where you faced, but you can shoot something well to
-- the side of you, and WoW tells nobody where a mob or the camera is. So that first spot can be off by the angle
-- you stood at. After the fight WoW does give two more clues: the moment it says your target is within 28
-- yards, and the moment its Interact picks the body (in front of you, and near). Each time, every spot that far
-- from you is weighed: does it fit the distance you shot from, is it on the side you faced, is it where you're
-- walking or facing now? The best one replaces the old spot. Without a clue the spot stays as it was.
local aim = { near28 = {}, picked = nil, log = {}, fixes = 0 }
local function apart(a, b) return math.abs((a - b + math.pi) % (2 * math.pi) - math.pi) end
--- Which way you've been walking (over the last 3 yards), or nil.
function aim.walk(x, y)
  local w = aim.at
  if not w then aim.at = { x, y }; return nil end
  local dx, dy = x - w[1], y - w[2]
  if dx * dx + dy * dy >= 9 then
    aim.way, aim.at, aim.when = math.atan2(dy, dx), { x, y }, now()
  end
  if aim.when and now() - aim.when < 1.5 then return aim.way end
end
--- The body is between near and far yards from you: find the likeliest spot. front: and WoW says it's ahead of you.
function aim.fix(b, x, y, nearest, furthest, front, way)
  local px, py, lo, hi, f = unpack(b.from)
  local facing = front and faces()
  -- how badly a spot fits: 0 is perfect
  local function cost(cx, cy, a)
    local far = math.sqrt((cx - px) ^ 2 + (cy - py) ^ 2)
    local c = (math.max(lo - far, far - hi, 0) / 2.5) ^ 2 + (apart(math.atan2(cy - py, cx - px), f) / math.rad(45)) ^ 2
    if b.ring then c = c + ((math.sqrt((cx - b.ring[1]) ^ 2 + (cy - b.ring[2]) ^ 2) - 28) / 2.5) ^ 2 end
    if way then c = c + math.min(4, (apart(a, way) / math.rad(20)) ^ 2) end -- you may be off to something else
    if facing then c = c + (apart(a, facing) / math.rad(35)) ^ 2 end
    return c
  end
  local best, bx, by
  for r = nearest, furthest, 2 do
    for i = 0, 119 do
      local a = i * math.pi / 60
      local cx, cy = x + math.cos(a) * r, y + math.sin(a) * r
      local c = cost(cx, cy, a)
      if not best or c < best then best, bx, by = c, cx, cy end
    end
  end
  if not best or best > 16 then return end -- nothing fits: leave it alone
  local d = math.sqrt((b.x - x) ^ 2 + (b.y - y) ^ 2)
  local still = cost(b.x, b.y, math.atan2(b.y - y, b.x - x)) + (math.max(nearest - d, d - furthest, 0) / 2.5) ^ 2
  if still < best + 0.35 then return end -- where it was fits about as well
  b.x0, b.y0 = b.x0 or b.x, b.y0 or b.y
  b.x, b.y, b.off, b.fixed = bx, by, nil, { x, y }
  aim.fixes = aim.fixes + 1
end
--- Five times a second while there's loot about: any new clue?
function aim.look()
  if opt().huntAimOff then return end
  if InCombatLockdown and InCombatLockdown() then aim.near28, aim.picked, aim.at, aim.when = {}, nil, nil, nil; return end
  local x, y, map = here()
  if not x then return end
  local way = aim.walk(x, y)
  local guid = guidOf("target")
  local b = guid and bodies[guid]
  if b and b.loot and is(UnitIsDead, "target") then
    local was, is28 = aim.near28[guid], reaches(CheckInteractDistance, "target", 4)
    aim.near28[guid] = is28
    if was == false and is28 and b.from and b.map == map then aim.fix(b, x, y, 28, 28, false, way); b.ring = { x, y } end
  end
  guid = body(ITEM) and guidOf(ITEM) or nil
  if guid ~= aim.picked then
    aim.picked = guid
    b = guid and bodies[guid]
    if b and b.loot and b.from and b.map == map then
      local most = math.min(tonumber(M.getCvar("SoftTargetInteractRange")) or 20, 40)
      -- it's as far as thought, if WoW's Interact reaches that far; at least it isn't nearer than a few yards
      local d = math.max(4, math.min(most, math.sqrt((b.x - x) ^ 2 + (b.y - y) ^ 2)))
      aim.fix(b, x, y, math.max(4, d - 6), math.min(most, d + 6), true, way)
    end
  end
end
--- /w60 aim: switches the correcting off or on. Returns whether it's on now.
function N.toggleAim()
  opt().huntAimOff = not opt().huntAimOff or nil
  return not opt().huntAimOff
end
--- You opened its loot, so you're standing at it: how good was the aim? Kept for Diagnostics, the last 12.
function aim.check(guid)
  local b = bodies[guid]
  local x, y, map = here()
  if not (b and b.from and x and b.map == map) then return end
  local function off(px, py, tx, ty)
    if (x - px) ^ 2 + (y - py) ^ 2 < 64 then return nil end -- it was right there: says nothing
    return math.floor(math.deg(apart(math.atan2(ty - py, tx - px), math.atan2(y - py, x - px))) + 0.5)
  end
  local first = off(b.from[1], b.from[2], b.x0 or b.x, b.y0 or b.y)
  if not first then return end
  local after = b.fixed and off(b.fixed[1], b.fixed[2], b.x, b.y)
  local s = ("%d-%d yd: off %d"):format(b.from[3], b.from[4], first) .. (b.fixed and (", then " .. (after or "close")) or "")
  if type(WarlockSixtyDB) ~= "table" then return end
  if type(WarlockSixtyDB.diag) ~= "table" then WarlockSixtyDB.diag = {} end
  local d = WarlockSixtyDB.diag
  if aim.log[1] == nil and type(d.aim) == "string" then -- go on from the last session's
    for old in d.aim:gmatch("[^;]+") do aim.log[#aim.log + 1] = old:match("^%s*(.-)%s*$") end
  end
  aim.log[#aim.log + 1] = s
  while #aim.log > 12 do table.remove(aim.log, 1) end
  d.aim = table.concat(aim.log, "; ")
end

local function keep(guid, name)
  if not guid or cleared[guid] or not N.lootOn() then return end
  if not bodies[guid] then
    local n, old = 0, nil
    for g, b in pairs(bodies) do n = n + 1; if not old or b.at < bodies[old].at then old = g end end
    if n >= MAX_BODIES then bodies[old] = nil end
    bodies[guid] = {}
  end
  local b = bodies[guid]
  b.name, b.at = name or b.name, now()
  watcher:Show()
  if ns.dots and ns.dots.wake then ns.dots.wake() end
  return b
end
local function watch(unit)
  if isObject(unit) or not is(UnitExists, unit) or is(UnitIsPlayer, unit) or M.notAMob(unit) or is(UnitIsTapDenied, unit) then return end
  keep(guidOf(unit), nameOf(unit))
end

-- The arrow to a body: solid, lying flat above the bag and seen from behind and above, like your
-- character. So pointing up the screen (small tip, far away) is ahead of you, and pointing down at you
-- (big tip, close by) is behind you. It's drawn from plain coloured quads whose corners are moved, not from
-- an image, so there's no extra file to install.
local buildWay, turnWay
do
  local SIZE, HIGH, AWAY = 84, math.rad(42), 3.2 -- pixels per unit, how far above it you look from, how far back
  local LOW, TOP, GROUND = 0, 0.26, -0.34 -- heights: its underside, its top, its shadow
  -- the outline (right, forward), counterclockwise from the tip: left barb, left side of the shaft, right side, right barb
  local SHAPE = { { 0, 1.05 }, { -0.68, 0.10 }, { -0.27, 0.10 }, { -0.27, -0.95 }, { 0.27, -0.95 }, { 0.27, 0.10 }, { 0.68, 0.10 } }
  local SIDES = #SHAPE
  local sinH, cosH = math.sin(HIGH), math.cos(HIGH)
  local LX, LY = -0.79, -0.61 -- where the light comes from: over your left shoulder
  local QUADS = 2 + SIDES + 2 -- shadow, sides, top
  local px, py, order = {}, {}, {}
  for i = 1, SIDES do px[i], py[i], order[i] = 0, 0, i end
  local sin, cos = math.sin, math.cos

  -- A point in the world -> pixels from the middle of the arrow's frame.
  local function see(x, y, z)
    local k = SIZE / (AWAY + y * cosH - z * sinH)
    return x * k, (y * sinH + z * cosH) * k
  end
  local function corner(t, i, x, y, z)
    local sx, sy = see(x, y, z)
    -- the texture is 1 by 1 in the middle, so its own corners are half a pixel out
    t:SetVertexOffset(i, sx + (i <= 2 and 0.5 or -0.5), sy + ((i == 1 or i == 3) and -0.5 or 0.5))
  end
  local function further(a, b) -- sides are drawn furthest first
    local da, db = py[a] + py[a % SIDES + 1], py[b] + py[b % SIDES + 1]
    if da ~= db then return da > db end
    return a < b
  end
  -- the whole shape lying flat at one height: the head (a triangle: two corners in one place) and the shaft
  local function flat(head, shaft, z)
    corner(head, 1, px[1], py[1], z)
    corner(head, 2, px[2], py[2], z)
    corner(head, 3, px[7], py[7], z)
    corner(head, 4, px[7], py[7], z)
    corner(shaft, 1, px[3], py[3], z)
    corner(shaft, 2, px[4], py[4], z)
    corner(shaft, 3, px[6], py[6], z)
    corner(shaft, 4, px[5], py[5], z)
  end

  function buildWay(parent)
    local f = CreateFrame("Frame", nil, parent)
    f:SetSize(60, 48)
    f.quads = {}
    for i = 1, QUADS do
      -- WoW has 16 sublevels, -8 to 7. (1.19.1 counted from 0 to 10, and then neither arrow nor bag showed.)
      local t = f:CreateTexture(nil, "OVERLAY", nil, i - 9)
      if not t.SetVertexOffset then f.flat = t; break end
      t:SetTexture("Interface\\Buttons\\WHITE8X8")
      t:SetSize(1, 1)
      t:SetPoint("CENTER")
      if t.SetSnapToPixelGrid then t:SetSnapToPixelGrid(false); t:SetTexelSnappingBias(0) end
      f.quads[i] = t
      if i <= 2 then t:SetVertexColor(0, 0, 0, 0.35) elseif i > QUADS - 2 then t:SetVertexColor(0.88, 0.93, 1, 1) end
    end
    if f.flat then -- a client that can't move corners: WoW's own flat arrow
      f.flat:SetTexture("Interface\\Minimap\\MinimapArrow")
      f.flat:SetSize(30, 30)
      f.flat:SetPoint("CENTER")
    end
    return f
  end

  --- Points it: 0 is straight ahead of you, growing to your left (a quarter turn is left, half is behind).
  function turnWay(f, angle)
    angle = (angle + math.pi) % (2 * math.pi) - math.pi
    if f.angle and math.abs(f.angle - angle) < 0.01 then return end
    f.angle = angle
    if f.flat then if f.flat.SetRotation then f.flat:SetRotation(angle) end return end
    local s, c = sin(angle), cos(angle)
    for i = 1, SIDES do
      local p = SHAPE[i]
      px[i], py[i] = p[1] * c - p[2] * s, p[1] * s + p[2] * c
    end
    local q = f.quads
    flat(q[1], q[2], GROUND)
    table.sort(order, further)
    for n = 1, SIDES do
      local i = order[n]
      local j, t = i % SIDES + 1, q[n + 2]
      local nx, ny = py[j] - py[i], px[i] - px[j] -- straight out of this side
      -- it shows only if it's turned towards you (you're behind the middle)
      if nx * -px[i] + ny * (-AWAY * cosH - py[i]) > 0 then
        corner(t, 1, px[i], py[i], TOP)
        corner(t, 2, px[i], py[i], LOW)
        corner(t, 3, px[j], py[j], TOP)
        corner(t, 4, px[j], py[j], LOW)
        local l = 0.34 + 0.16 * (nx * LX + ny * LY) / math.sqrt(nx * nx + ny * ny)
        t:SetVertexColor(l * 0.85, l * 0.95, l * 1.1, 1)
        t:Show()
      else t:Hide() end
    end
    flat(q[QUADS - 1], q[QUADS], TOP)
  end
end

-- The bag for the bodies you aren't facing. Same place as the one for what you face, which goes first.
-- Nothing about the arrow or the distance may decide whether it shows: it goes by where you stood.
local pile, pileSpot, pileAs
local guide, wayTo -- the arrow and distance above the bag mid-screen, in a frame of their own
-- Turns the arrow with you. false when WoW doesn't say which way you face.
local function aimWay()
  local facing = faces()
  if not facing then return false end
  turnWay(guide.arrow, wayTo - facing) -- both count from north, towards west
  return true
end
-- Shows the way to body b above the bag f. True when there's something to show.
local function lead(f, b, guid)
  wayTo = nil
  local x, y, map = here()
  if not (f and b and x) then return false end
  local bx, by, bmap, rough = b.x, b.y, b.map, b.rough
  if not bx then bx, by, bmap, rough = b.sx, b.sy, b.smap, true end -- not known: back to where you stood when it died, no number
  if not bx or bmap ~= map then return false end
  local dx, dy = bx - x, by - y
  local d = math.sqrt(dx * dx + dy * dy)
  local lo, hi = liveFar(guid)
  if hi and hi <= 10 then return false end -- you're there
  if lo then
    -- WoW measures from you to the body itself. If the spot can't be right, it's dropped for good.
    if d < lo - 4 or d > (hi or 1000) + 4 then b.off = true end
    d = math.max(lo, math.min(hi or 1000, d))
  end
  if not b.off and d <= BACK_FROM or b.off and not lo then return false end
  if not guide then
    guide = CreateFrame("Frame", nil, UIParent)
    guide:SetSize(60, 48)
    if guide.SetIgnoreParentScale then guide:SetIgnoreParentScale(true) end -- it takes the bag's scale, which does the same
    guide:SetFrameStrata("LOW")
    guide.text = guide:CreateFontString(nil, "OVERLAY")
    guide.text:SetFont("Fonts\\FRIZQT__.TTF", 14, "OUTLINE")
    guide.text:SetPoint("LEFT", guide, "RIGHT", 4, 0)
    guide.arrow = extra("arrow", buildWay, guide) or false
    if guide.arrow then guide.arrow:SetPoint("CENTER") end
  end
  if guide.on ~= f then
    guide.on = f
    guide:ClearAllPoints()
    guide:SetPoint("BOTTOM", f.icon, "TOP", 0, 8)
  end
  guide:SetScale((f.GetScale and tonumber(f:GetScale())) or 1)
  guide:SetAlpha(N.opacity())
  local text = b.off and (hi and ("within %d yd"):format(hi) or ("over %d yd"):format(lo)) or (not rough and ("~%d yd"):format(d + 0.5)) or ""
  if text ~= guide.said then guide.said = text; guide.text:SetText(text) end
  if not b.off then wayTo = math.atan2(dy, dx) end
  if guide.arrow then guide.arrow:SetShown(wayTo ~= nil and extra("arrow", aimWay) == true) end
  guide:Show()
  return true
end
local function drawGuide(f, b, guid)
  if extra("distance", lead, f, b, guid) ~= true then wayTo = nil; if guide then guide:Hide() end end
end

-- One marker at a time for what you can pick up (Dots.lua draws the beam and the herbs' arrow, this file the bag):
--   1. what WoW's Interact is on, or your dead target;
--   2. else the nearest loot you know of, if it's within 60 yards or nearer than the nearest herb or ore;
--   3. else the nearest herb or ore.
-- Everything else is in the Nearby list. A herb or ore with a beacon never gets a bag as well, and a body with the beam
-- on it has none mid-screen.
local function beaconed(b, guid) return b.object and ns.dots and ns.dots.has and ns.dots.has(guid) end
local wanted -- the loot the marker is on, which it keeps until another is clearly nearer
-- The loot you aren't facing: how much, the nearest, its guid, and how far (nil when WoW doesn't say).
local function otherLoot(leaving)
  local n, first, firstGuid, nearest, kept, keptD = 0, nil, nil, nil, nil, nil
  local x, y, map = here()
  for guid, b in pairs(bodies) do
    if b.loot then
      local d = x and b.sx and map == b.smap and math.sqrt((b.sx - x) ^ 2 + (b.sy - y) ^ 2) or nil
      -- 40 yards from where it died and from where you stood: you're leaving it behind. One soft shake.
      if leaving and d and d > 40 and not b.left then
        local off = b.x and b.map == map and math.sqrt((b.x - x) ^ 2 + (b.y - y) ^ 2) or d
        if off > 40 then b.left = true; if ns.tools then ns.tools.buzz("loot") end end
      end
      local skip = beaconed(b, guid)
      for _, t in pairs(near) do if t.guid == guid then skip = true end end
      if not skip and not (d and d > BACK_TO) and not (b.smap and b.smap ~= map and (map or b.object)) then
        n = n + 1
        if d and b.x and b.map == map then d = math.sqrt((b.x - x) ^ 2 + (b.y - y) ^ 2) end
        if not first or (d and (not nearest or d < nearest)) then first, firstGuid, nearest = b, guid, d end
        if guid == wanted then kept, keptD = b, d end
      end
    end
  end
  if kept and keptD and nearest and not (nearest < keptD * 0.7 and nearest < keptD - 10) then return n, kept, wanted, keptD end
  return n, first, firstGuid, nearest
end
-- What you face (or your dead target) with a marker of its own: its entry in near.
local function facedLoot()
  local best
  for unit, t in pairs(near) do
    if t.object and not (t.kind == "take" and ns.dots and ns.dots.has and ns.dots.has(t.guid, true)) and (not best or unit ~= "target") then best = t end
  end
  return best
end
--- For Dots.lua: does loot want the marker? nil if not, else how far off it is (0: you face it, or WoW doesn't say) and, if
--- the beam can stand on it (from so near to so far, place known), a mark for it.
function N.lootWants(from, to)
  local t = facedLoot()
  local n, b, guid, d
  if t then
    b, guid, d = t.kind == "take" and t.guid and not plateFor(t.unit) and bodies[t.guid], t.guid, 0
    if not N.lootOn() then b = nil end
    n = 1 + (otherLoot())
  else
    if not N.lootOn() then return nil end
    n, b, guid, d = otherLoot()
    if n == 0 then wanted = nil; return nil end
  end
  wanted = guid
  local x, y, map = here()
  if b and b.loot and x and b.x and b.map == map and not b.rough and not b.off and N.beamsOn() then
    local far = math.sqrt((b.x - x) ^ 2 + (b.y - y) ^ 2)
    if far >= from and far <= to then
      b.mark = b.mark or { body = guid, k = "loot" }
      b.mark.x, b.mark.y, b.mark.m, b.mark.name, b.mark.more = b.x, b.y, b.map, b.name, n - 1
      return d or 0, b.mark, far
    end
  end
  if InCombatLockdown and InCombatLockdown() and not (t and t.art) then return nil end -- (no bag mid-screen in a fight)
  return d or 0
end

local function drawPile()
  local n, first, firstGuid = 0, nil, nil
  local fighting = InCombatLockdown and InCombatLockdown()
  local own, ownGuid -- the bag already mid-screen, for what you face or your dead target
  for _, t in pairs(near) do if t.art and t.art.spot then own, ownGuid = t.art, t.guid end end
  local D = ns.dots
  if not fighting and N.lootOn() and not facedLoot() then
    n, first, firstGuid = otherLoot(true)
    if n > 0 and D and D.wake then D.wake() end
    if D and D.shows and D.shows() then n = 0 end -- the beam or a herb's arrow is the marker now
  end
  if n == 0 then
    if pile then hideArt(pile); pileAs = nil end
    local b = not fighting and ownGuid and bodies[ownGuid]
    if b and b.loot and not b.object then drawGuide(own, b, ownGuid) else drawGuide() end
    return
  end
  if not pile then
    pileSpot = CreateFrame("Frame", nil, UIParent)
    pileSpot:SetSize(1, 1)
    pileSpot:SetPoint("CENTER", 0, 110)
    local f = buildArt(pileSpot)
    f.plate, f.mid = pileSpot, true
    pile = { kind = "take", art = f }
  end
  pile.name = (first.name or "a body") .. (n > 1 and (" +%d"):format(n - 1) or "")
  local as = pile.name .. N.opacity() .. (opt().huntSize or 2)
  if as ~= pileAs then pileAs = as; style(pile) end -- redrawn only when it changes
  drawGuide(pile.art, first, firstGuid)
end

--- For Dots.lua: the Nearby list again.
function N.list() drawList() end
--- For Dots.lua: what it marks changed.
function N.redraw()
  if pickable(ITEM) or body("target") or near.target then N.lookItem() end
  drawList()
  drawPile()
end

-- It just died: note where you stood and where it lies (once: later you may be elsewhere).
local function fell(b, guid)
  if b.fell then return end
  b.fell = true
  b.sx, b.sy, b.smap = here()
  extra("distance", placeOf, b, guid)
end

--- UNIT_LOOT: this body has loot, or none (any more). On your own that's loot for you; in a group it's asked.
local function onUnitLoot(guid, has)
  guid, has = plain(guid), plain(has)
  if type(guid) ~= "string" or type(has) ~= "boolean" then stats.lootHidden = stats.lootHidden + 1; return end
  if guid:find("^GameObject%-") or guid:find("^Player%-") then return end
  local grouped = group.on()
  if grouped then
    local s = group.note(guid)
    if has or not s.event then s.event = has and "yes" or "no" end
    group.refused[guid] = nil -- something changed, so ask afresh
    if not has and s.event == "yes" then group.result(guid, "gone") end -- (after you looted it, that stands)
  end
  if not has then stats.lootNo = stats.lootNo + 1; bodies[guid], cleared[guid] = nil, nil
  else
    stats.lootYes = stats.lootYes + 1
    local b = keep(guid, M.seenName(guid) or (guidOf("target") == guid and nameOf("target")) or nil)
    if not b then return end
    fell(b, guid)
    b.told = true
    b.loot = not grouped or (group.yours(guid)) or nil
  end
  if body(ITEM) or body("target") then N.lookItem() end
  drawList()
  drawPile()
end

--- The game refused: "You don't have permission to loot that corpse." The body you tried isn't yours.
function group.onError(kind, msg)
  if not N.lootOn() or not group.on() then return end
  kind, msg = plain(kind), plain(msg)
  local no = ERR_LOOT_DIDNT_KILL
  if not ((type(msg) == "string" and msg == no) or (type(kind) == "number" and kind == LE_GAME_ERR_LOOT_DIDNT_KILL)) then return end
  local unit = body(ITEM) and ITEM or body("target") and "target" or body("mouseover") and "mouseover"
  local guid = unit and guidOf(unit)
  if not guid then return end
  group.result(guid, "refused")
  group.refused[guid] = true
  local b = bodies[guid]
  if b then b.loot, b.asked = nil, nil end
  N.lookItem()
  drawList()
  drawPile()
end
--- You opened loot: in a group, those bodies were yours. And how good was the arrow?
function group.onOpened()
  if not N.lootOn() or is(IsFishingLoot) then return end
  local ok, n = pcall(GetNumLootItems or function() end)
  local done, first, more = {}, nil, false
  for slot = 1, (ok and tonumber(plain(n))) or 0 do
    local okS, guid = pcall(GetLootSourceInfo or function() end, slot)
    guid = okS and plain(guid)
    if type(guid) == "string" and not guid:find("^GameObject%-") and not guid:find("^Item%-") and not done[guid] then
      done[guid] = true
      if first then more = true else first = guid end
      if group.on() then group.result(guid, "looted") end
    end
  end
  if first and not more then extra("aim", aim.check, first) end -- several at once: you're not standing at each
end

-- Do you look right at this spot from close by, while WoW's Interact finds nothing there? Only with a controller in use:
-- when you touch the mouse, Blizzard switches its Interact back to what it was, which finds nothing much.
function N.empty(bx, by)
  if isObject(ITEM) or is(UnitExists, ITEM) or (InCombatLockdown and InCombatLockdown()) then return false end
  local ok, style = pcall(C_InputInterfaceStyle and C_InputInterfaceStyle.GetCurrentStyle or function() end)
  style = ok and plain(style) or nil
  if style ~= nil and style ~= (Enum and Enum.InputDeviceInterfaceType and Enum.InputDeviceInterfaceType.Gamepad or 1) then return false end
  if not N.interactOn() or (tonumber(M.getCvar("SoftTargetInteractRange")) or 0) < 15 then return false end
  local x, y = here()
  local f = faces()
  if not x or not f then return false end
  local d = math.sqrt((bx - x) ^ 2 + (by - y) ^ 2)
  return d >= 2 and d <= 10 and apart(math.atan2(by - y, bx - x), f) < math.rad(45)
end
-- What you turned away from: a herb, ore, a chest. WoW tells an addon about one only while its Interact is on it, so
-- it's remembered from then: where it is (ahead of you; exactly how far isn't said until it's in reach), until you
-- loot it, face its place and it isn't there, click it away, or OBJECT_TIME has passed.
local things = {}
function things.see(unit, t)
  local guid = t.guid
  if not guid or not isObject(unit) or guidOf(ITEM) ~= guid or not hasLoot(ITEM) then return end
  local b = keep(guid, t.name)
  if not b then return end
  b.object, b.loot, b.fell, b.missed, b.left = true, true, true, nil, nil
  local x, y, map = here()
  local f = faces()
  local reach = is(UnitIsInInteractRange, ITEM)
  if not x or not f or b.reached or (b.x and not reach) then return end
  local okS, speed = pcall(GetUnitSpeed or function() end, "player")
  speed = okS and plain(speed)
  local d = reach and (b.x and 4.5 or 3) or (type(speed) == "number" and speed > 0) and 17 or 12 -- WoW offers it from 20 yards
  b.sx, b.sy, b.smap = x, y, map
  b.x, b.y, b.map, b.rough, b.reached = x + math.cos(f) * d, y + math.sin(f) * d, map, not reach, reach or nil
end
--- You opened loot, or closed it: what it came from is done with.
function things.looted()
  if is(IsFishingLoot) then return end
  local ok, n = pcall(GetNumLootItems or function() end)
  for slot = 1, (ok and tonumber(plain(n))) or 0 do
    local okS, guid = pcall(GetLootSourceInfo or function() end, slot)
    guid = okS and plain(guid)
    if type(guid) == "string" and guid:find("^GameObject%-") then tookAt[guid], things.open, bodies[guid] = now(), guid, nil end
  end
  drawList()
  drawPile()
end
--- What a spell of yours gathers: "herb", "ore", "open" (a chest and the like) or nil. By name, so any rank counts.
local GATHER = { [2366] = "herb", [2575] = "ore", [3365] = "open" }
function N.gathers(spell)
  spell = plain(spell)
  if type(spell) ~= "number" then return nil end
  if GATHER[spell] then return GATHER[spell] end
  local function called(id)
    local ok, i = pcall(C_Spell and C_Spell.GetSpellInfo or GetSpellInfo or function() end, id)
    i = ok and plain(i)
    if type(i) == "table" then i = plain(i.name) end
    return type(i) == "string" and i or nil
  end
  local name = called(spell)
  for id, what in pairs(GATHER) do if name and name == called(id) then return what end end
end
--- One of those is done: what WoW's Interact is on has been looted, whether the loot window says so or not.
function things.cast(spell)
  local guid = N.gathers(spell) and isObject(ITEM) and guidOf(ITEM)
  if not guid then return end
  tookAt[guid], bodies[guid] = now(), nil
  N.redraw()
end
function things.closed()
  if not things.open then return end
  tookAt[things.open], things.open = now(), nil
  N.redraw()
  later(5.1, function() N.look(ITEM) end)
end
-- Once a second: is it still to be shown?
function things.keeps(b)
  if not N.lootOn() or now() - b.at > (b.smap and OBJECT_TIME or BODY_TIME) then return false end -- (no place known in a dungeon)
  local _, _, map = here()
  b.missed = b.x and b.map == map and N.empty(b.x, b.y) and (b.missed or 0) + 1 or nil -- someone else took it?
  return (b.missed or 0) < 6
end
-- Too far from a body to believe "no loot"?
local function distant(b)
  local x, y, map = here()
  local bx, by, bmap = b.x or b.sx, b.y or b.sy, b.x and b.map or b.smap
  if not x or not bx then return false end
  return bmap ~= map or (bx - x) ^ 2 + (by - y) ^ 2 > ASK_TO ^ 2
end

local function checkBodies()
  extra("distance", sight)
  extra("distance", sightOthers)
  local grouped = group.on()
  for guid, b in pairs(bodies) do
    local yours, has
    if b.object then -- (not a body: WoW can't be asked about it)
    elseif not N.lootOn() then yours = false
    elseif grouped then yours, has = group.yours(guid)
    else yours = ask(CanLootUnit, guid) end
    if has and b.told ~= true then fell(b, guid) end -- someone's loot: it may become yours, so note where it lies
    local stays = b.loot and not yours and not has and distant(b)
    if b.object then if not things.keeps(b) then bodies[guid] = nil end
    elseif yours then
      if not b.loot and not b.told then stats.far = stats.far + 1 end
      fell(b, guid)
      b.loot, b.asked, b.at = true, true, now()
    elseif not N.lootOn() or now() - b.at > (b.loot and LOOT_TIME or BODY_TIME) or (b.asked and not has and not stays) then bodies[guid] = nil -- the last: looted
    elseif grouped and not stays then b.loot, b.asked = nil, nil -- not yours (yet)
    end
    -- told by the event but "no" when asked: asking may only work up close, so the event is believed
  end
  if pickable(ITEM) or body("target") or near.target then N.lookItem() end
  drawList()
  if not next(bodies) then watcher:Hide() end
end
local waited, turned, aimed = 0, 0, 0
watcher:SetScript("OnUpdate", function(_, dt)
  dt = tonumber(dt) or 0
  waited, turned = waited + dt, turned + dt
  if turned < TICK then -- in between, only the arrow, so it turns smoothly (at most 30 times a second)
    aimed = aimed + dt
    if wayTo and guide and guide.arrow and aimed >= 0.033 then aimed = 0; if extra("arrow", aimWay) ~= true then guide.arrow:Hide() end end
    return
  end
  turned = 0
  local ok, err = pcall(function() -- five times a second: which bodies, and where from here
    if waited >= 1 then waited = 0; checkBodies() end
    extra("aim", aim.look)
    drawPile()
  end)
  if not ok then watcher:Hide(); if guide then guide:Hide() end; if ns.noteError then ns.noteError("Hunt bodies", err) end end
end)

function lookAt(unit)
  local t = near[unit]
  if t and t.name and not t.object and is(UnitExists, unit) and not is(UnitIsDead, unit) and not nameOf(unit) then
    if keepHidden(t) then pcall(style, t); drawList() else drop(unit) end
    return
  end
  local kind, m, name = N.classify(unit)
  if not kind then drop(unit); return end
  local guid = guidOf(unit)
  if t and t.guid ~= guid then drop(unit); t = nil end
  if not t then
    t = { unit = unit, guid = guid }
    near[unit] = t
  end
  t.kind, t.m, t.name = kind, m, name
  t.inRange, t.tapped, t.object = inShot(unit), is(UnitIsTapDenied, unit), pickable(unit)
  local plate = anchorFor(unit, kind)
  if t.object and t.art and t.art.plate ~= plate then hideArt(t); t.art = nil end
  if plate then
    if not arts[plate] then
      local ok, f = pcall(buildArt, plate)
      if ok then arts[plate] = f; f.plate = plate else problem = "couldn't draw on a nameplate (" .. tostring(f):sub(1, 80) .. ")" end
    end
    if t.art ~= arts[plate] then t.art = arts[plate]; stats.drawn = stats.drawn + (t.art and 1 or 0); if t.object and t.art then stats.items = stats.items + 1 end end
    local ok, err = pcall(style, t)
    if not ok then problem = "couldn't draw on a nameplate (" .. tostring(err):sub(1, 80) .. ")" end
  end
  if t.object then extra("keeping", things.see, unit, t) end
  alarm(kind, guid, name, t.inRange)
  if ticker then ticker:Show() end
  drawList()
end

-- Every nameplate again: the quest log, the hunt list or a setting changed, or combat (which can hide names) ended.
function refreshAll()
  local all = {}
  for u in pairs(plates) do all[u] = true end
  for _, u in ipairs(M.plateTokens()) do all[u] = true end
  for u in pairs(all) do N.look(u) end
  N.look(ITEM)
  drawList()
  note()
end
N.refresh = refreshAll

--- Sets the quest markers' opacity (0.1 to 1); the ones showing change at once.
function N.setOpacity(v)
  opt().huntAlpha = math.floor(math.max(0.1, math.min(1, tonumber(v) or 1)) * 20 + 0.5) / 20
  for _, t in pairs(near) do pcall(style, t) end
end

local queued = false
local function refreshSoon()
  if queued or not (next(plates) or next(near) or next(bodies) or pickable(ITEM) or body("target")) then return end
  queued = true
  later(0.2, function() queued = false; refreshAll() end)
end

--- A target, soft target or mouseover: it may have no nameplate, but it can still alarm.
function N.glance(unit)
  local kind, _, name = N.classify(unit)
  if kind == "pin" or kind == "rare" then alarm(kind, guidOf(unit), name, inShot(unit)) end
  if unit ~= "target" then return end
  watch(unit)
  if body(unit) or near.target then N.lookItem() end
  if N.hasPins() then drawList() end
end

local function tick()
  local dirty, died
  for unit, t in pairs(near) do
    if t.object then extra("keeping", things.see, unit, t) end
    if not there(unit) then drop(unit)
    elseif t.kind == "take" then
      if not hasLoot(unit) then drop(unit) -- looted
      else
        local r = inShot(unit)
        if r ~= t.inRange then t.inRange = r; pcall(style, t); dirty = true end
      end
    elseif is(UnitIsDead, unit) then drop(unit); died = true
    elseif unit ~= ITEM then
      local r, tap = inShot(unit), is(UnitIsTapDenied, unit)
      if r ~= t.inRange or tap ~= t.tapped then
        -- a hunted mob walking into range gets a second, shorter cue
        if r and not t.inRange and t.kind == "pin" and not tap then
          play(RARE_SOUND)
          showBanner(tostring(t.name):upper(), "In range", GREEN)
        end
        t.inRange, t.tapped = r, tap
        pcall(style, t)
        dirty = true
      end
    end
  end
  -- the interact target moves from object to object, and its nameplate can come or go after it
  local t = near[ITEM]
  if died or t and (guidOf(ITEM) ~= t.guid or (t.art and t.art.plate) ~= anchorFor(ITEM))
    or near.target and (near.target.art and near.target.art.plate) ~= anchorFor("target") then N.look(ITEM) end
  if died then later(0.5, function() N.look(ITEM) end) end -- its loot can take a moment
  if dirty then drawList() end
  if not next(near) then ticker:Hide() end
end

-- ---------- quest items on the ground ----------
-- WoW shows an addon an object only while it's the soft interact target (what its Interact button would
-- act on). If WoW gives that a nameplate the marker goes on it, else it shows mid-screen with its name.
-- The addon only watches: 1.18.0 also raised WoW's own SoftTarget* settings, and on Forever's Gamepad
-- interface Blizzard's code runs on each such write and can then be blocked (errors at every turn, until
-- /reload). Don't write them, and don't touch Blizzard's nameplate frames. One exception, only in dungeons:

-- Over the body in a dungeon. WoW says no positions there, so the beam (Dots.lua) can't stand on a body, and the
-- bag was always mid-screen. What's left is WoW's own nameplate on what its Interact is on. Blizzard's gamepad code sets
-- that to 0 with SetTempCVar (a value that passes, never saved); this sets it to 1 the same way. None of Blizzard's
-- code goes by this setting (1.18.0 wrote others that it does go by, and saved them). Out of combat only, and if WoW
-- blocks anything after it was written, it's never written again (bodyPlatesOff).
local over = { cvar = "SoftTargetNameplateInteract", n = 0 }
local function gamepadNow()
  if M.getCvar("GamePadEnable") ~= 1 then return false end
  local ok, style = pcall(C_InputInterfaceStyle and C_InputInterfaceStyle.GetCurrentStyle or function() end)
  style = ok and plain(style) or nil
  return style == nil or style == (Enum and Enum.InputDeviceInterfaceType and Enum.InputDeviceInterfaceType.Gamepad or 1)
end
function over.set(v)
  if not (C_CVar and C_CVar.SetTempCVar) then return end
  over.n = over.n + 1 -- (before the write: WoW may block it on the spot)
  if not pcall(C_CVar.SetTempCVar, over.cvar, v) then over.refused = true end
end
--- Asks for it, or puts Blizzard's value back. Called when either may be due; it writes only when something changes.
function over.check()
  if InCombatLockdown and InCombatLockdown() or type(WarlockSixtyDB) ~= "table" then return end
  if over.refused or WarlockSixtyDB.bodyPlatesOff or not gamepadNow() then return end -- (with the mouse Blizzard uses your own setting)
  local want, is1 = not outdoors() and N.lootOn(), M.getCvar(over.cvar) == 1
  if want and not is1 then over.on = true; over.set("1")
  elseif not want and over.on then over.on = nil; if is1 then over.set("0") end end
end
--- WoW blocked something on this addon's account. After a write that may be why: stop for good.
function N.blocked()
  if over.n == 0 or type(WarlockSixtyDB) ~= "table" or WarlockSixtyDB.bodyPlatesOff then return end
  WarlockSixtyDB.bodyPlatesOff = true
  say("Loot bags over bodies in dungeons are off again: WoW may not allow them. If a button stops working, /reload fixes it.")
end
--- For Diagnostics.
function N.itemPlates()
  local off = type(WarlockSixtyDB) == "table" and WarlockSixtyDB.bodyPlatesOff
  return ("dungeon nameplates on bodies: %s, asked %dx"):format(off and "off, WoW blocked something after it" or over.refused and "refused" or over.on and "on" or "not now", over.n)
end

-- Puts back what 1.18.0 raised, as you log out or /reload: no Blizzard code is left running after it.
local function putBack()
  local c = ns.live and ns.live()
  if type(c) ~= "table" or type(c.itemCvars) ~= "table" then return end
  for name, w in pairs(c.itemCvars) do
    -- not one you've changed since (with a gamepad on, what's read can be Blizzard's own passing value)
    if type(w) == "table" and w[1] and (M.getCvar(name) == w[2] or w[1] == w[2]) then M.setCvar(name, w[1]) end
  end
  c.itemCvars = nil
end

--- False when WoW's Interact targeting is off, so nothing on the ground can be noticed.
function N.interactOn()
  if M.getCvar("GamePadEnable") == 1 then return true end -- Blizzard turns it on itself (and off while you fight)
  local v = M.getCvar("SoftTargetInteract") -- 0 off, 1 gamepad only, 2 mouse and keyboard only, 3 always
  return not (v == 0 or v == 1)
end

function itemNote()
  local out = {}
  for _, k in ipairs({ "SoftTargetInteract", "SoftTargetNameplateInteract", "SoftTargetIconGameObject", "SoftTargetInteractArc", "SoftTargetInteractRange" }) do
    out[#out + 1] = tostring(M.getCvar(k) or "none")
  end
  return table.concat(out, "/") .. (M.getCvar("GamePadEnable") == 1 and " (gamepad on)" or "")
end

-- ---------- the Nearby list ----------
local ROWS = 9
local function buildList()
  list = CreateFrame("Frame", "JBHuntList", UIParent)
  list:SetSize(210, 24)
  list:SetFrameStrata("LOW")
  list:SetClampedToScreen(true)
  list:SetMovable(true)
  local p = opt().huntPos
  if type(p) == "table" then list:SetPoint("CENTER", UIParent, "CENTER", p[1], p[2])
  else list:SetPoint("LEFT", UIParent, "LEFT", 70, 160) end
  local bg = list:CreateTexture(nil, "BACKGROUND")
  bg:SetAllPoints()
  bg:SetColorTexture(0.06, 0.04, 0.10, 0.6)
  local head = CreateFrame("Button", nil, list)
  head:SetPoint("TOPLEFT"); head:SetPoint("TOPRIGHT"); head:SetHeight(20)
  head.text = head:CreateFontString(nil, "ARTWORK", "GameFontNormalSmall")
  head.text:SetPoint("LEFT", 6, 0)
  head.text:SetText("|cff8788eeJB|r Nearby")
  head:RegisterForDrag("LeftButton")
  head:SetScript("OnDragStart", function() list:StartMoving() end)
  head:SetScript("OnDragStop", function()
    list:StopMovingOrSizing()
    local x, y = list:GetCenter()
    local ux, uy = UIParent:GetCenter()
    opt().huntPos = { math.floor(x - ux), math.floor(y - uy) }
  end)
  head:SetScript("OnClick", function() N.toggleWindow() end)
  head:SetScript("OnEnter", function(self)
    GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
    GameTooltip:SetText("Nearby")
    GameTooltip:AddLine("Mobs around you that count, also the ones behind you, the quest item in front of you, and loot you haven't picked up: bodies, chests, herbs, ore. Click a mob to hunt it (alarm, skull, line), or to stop. Click loot, a herb or ore to clear it, its beacon too. Click here for the hunt list; drag to move.", 1, 1, 1, true)
    GameTooltip:Show()
  end)
  head:SetScript("OnLeave", function() GameTooltip:Hide() end)
  list.head, list.rows = head, {}
  for i = 1, ROWS do
    local r = CreateFrame("Button", nil, list)
    r:SetSize(206, 18)
    r:SetPoint("TOPLEFT", 2, -20 - (i - 1) * 18)
    r.icon = r:CreateTexture(nil, "ARTWORK")
    r.icon:SetSize(15, 15)
    r.icon:SetPoint("LEFT", 3, 0)
    r.text = r:CreateFontString(nil, "ARTWORK", "GameFontHighlightSmall")
    r.text:SetPoint("LEFT", 22, 0)
    r.text:SetWidth(182)
    r.text:SetJustifyH("LEFT")
    if r.text.SetWordWrap then r.text:SetWordWrap(false) end
    r:SetScript("OnClick", function(self)
      if self.kind == "take" then N.clearLoot(self.name) elseif self.name then N.toggle(self.name) end
    end)
    r:Hide()
    list.rows[i] = r
  end
end

--- What the list shows: one entry per name near you, most important first, then who's still missing.
function N.rows()
  local by, out, here = {}, {}, inView()
  for _, t in pairs(near) do
    local key = t.kind .. ":" .. (t.name or "?")
    local e = by[key]
    if not e then
      e = { name = t.name, kind = t.kind, n = 0, object = t.object, left = left(t.m), maybe = t.m and t.m.maybe, tapped = true }
      by[key] = e
      out[#out + 1] = e
    end
    e.n = e.n + 1
    if t.inRange and not t.tapped then e.inRange = true end
    if not t.tapped then e.tapped = false end
  end
  local seen = {}
  for _, t in pairs(near) do if t.guid then seen[t.guid] = true end end
  local function loot(name, node)
    local key = "take:" .. (name or "?")
    if not by[key] then
      by[key] = { name = name, kind = "take", n = 0, node = node }
      out[#out + 1] = by[key]
    end
    by[key].n = by[key].n + 1
  end
  for guid, b in pairs(bodies) do
    if b.loot and not seen[guid] and N.lootOn() and not beaconed(b, guid) then loot(b.name) end
  end
  -- every herb and ore that could have the beacon, so each can be clicked away
  for _, e in ipairs(ns.dots and ns.dots.near and ns.dots.near() or {}) do
    if ns.tools.on("dots") and not seen[e[1].guid] then loot(ns.dots.word(e[1]), e[1].k) end
  end
  table.sort(out, function(a, b)
    if RANK[a.kind] ~= RANK[b.kind] then return RANK[a.kind] < RANK[b.kind] end
    return tostring(a.name) < tostring(b.name)
  end)
  for _, n in ipairs(N.pins()) do
    if not here[n:lower()] then out[#out + 1] = { name = n, kind = "pin", missing = true } end
  end
  return out
end

--- Click on a loot row: stop tracking everything it stands for ("Kolkar Drudge x3" is all three), until
--- /reload. name is nil for the ones the game gave no name for.
function N.clearLoot(name)
  for guid, b in pairs(bodies) do
    if b.loot and b.name == name then cleared[guid], bodies[guid] = true, nil end
  end
  if ns.dots and ns.dots.forget then ns.dots.forget(name) end
  local units = {}
  for unit, t in pairs(near) do
    if t.kind == "take" and t.name == name and t.guid then cleared[t.guid] = true; units[#units + 1] = unit end
  end
  for _, unit in ipairs(units) do drop(unit) end
  N.lookItem()
  drawList()
  drawPile()
end

local drawn
function drawList()
  local rows = N.listOn() and N.rows() or {}
  if #rows == 0 then
    if list then list:Hide() end
    drawn = nil
    return
  end
  local lines = {}
  for i = 1, math.min(#rows, ROWS) do
    local e = rows[i]
    local c = e.missing and "888888" or (e.tapped and "777777") or (e.inRange and "33ff4d") or "ffffff"
    lines[i] = ("|cff%s%s%s|r%s%s"):format(c, e.name or (e.kind == "take" and "Loot" or e.object and "Quest item" or "Quest mob"), (e.n or 0) > 1 and (" x" .. e.n) or "",
      e.left and (" |cffffd100%d left|r"):format(e.left) or "",
      (e.missing and " |cff888888· not seen|r") or (e.tapped and " |cff777777· tapped|r") or (e.kind == "take" and e.inRange and " |cff33ff4d· loot, in reach|r") or (e.inRange and " |cff33ff4d· in range|r")
        or (e.node and " |cff7fe07f· " .. e.node .. "|r") or (e.kind == "take" and " |cffbfd9ff· loot|r") or (e.maybe and " |cffaaaaaa· maybe|r") or "")
  end
  local sig = table.concat(lines, "\n")
  if sig == drawn then return end
  drawn = sig
  if not list then buildList() end
  for i, r in ipairs(list.rows) do
    local e = lines[i] and rows[i]
    if e then
      r.name, r.kind = e.name, e.kind
      r.icon:SetTexture(e.node and ns.dots.KIND[e.node][3] or LOOK[e.kind][1])
      if r.icon.SetDesaturated then r.icon:SetDesaturated(e.missing and true or false) end
      r.text:SetText(lines[i])
      r:Show()
    else
      r.name, r.kind = nil, nil
      r:Hide()
    end
  end
  list:SetHeight(24 + #lines * 18)
  list:Show()
end

-- ---------- the hunt list window ----------
-- The part for the zone you're in: its rare beasts a Hunter can tame (Rares.lua). Hunters only.
N.zone = { ROWS = 6, SPACE = 134 }
function N.zone.on() return ns.rares ~= nil and select(2, UnitClass("player")) == "HUNTER" end

--- Hunts every one in this zone you could tame now, or all of them if you can't tame any yet.
function N.zone.all()
  local level, mine, any = UnitLevel("player"), {}, ns.rares.here()
  for _, b in ipairs(any) do if ns.rares.canTame(b, level) then mine[#mine + 1] = b end end
  local added, full = {}, false
  for _, b in ipairs(#mine > 0 and mine or any) do
    if not N.isPinned(b.name) then
      if N.add(b.name) then added[#added + 1] = b.name else full = true end
    end
  end
  if #added > 0 then say("Hunting " .. table.concat(added, ", ") .. ".") end
  if full then say(("The hunt list holds %d: remove some to add the rest."):format(MAX_PINS))
  elseif #added == 0 then say("They're all on your hunt list already.") end
end

function N.zone.draw()
  local part = win.zone
  if not part then return end
  local zone, level = ns.rares.zone(), UnitLevel("player")
  local list = ns.rares.here(zone)
  part.drawn = zone
  part.title:SetText("Rare beasts to tame in " .. (zone or "this zone") .. (#list > 0 and " (click to hunt)" or ""))
  part.none:SetText(#list == 0 and "None that I know of here. This list changes with the zone you're in." or "")
  part.all:SetShown(#list > 1)
  for i, r in ipairs(part.rows) do
    local b = list[i]
    r.name, r.beast = b and b.name or nil, b
    if b then
      local on = N.isPinned(b.name)
      r.text:SetText(("%s |cff%s%d%s|r |cff999999%s|r"):format(on and ("|cffff66ff" .. b.name .. " (hunting)|r") or b.name,
        ns.rares.canTame(b, level) and "40ff40" or "ff6060", b.level, b.elite and "+" or "", on and "" or b.family or ""))
    end
    r:SetShown(b ~= nil)
  end
end

function N.zone.tip(self)
  local b = self.beast
  if not b then return end
  GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
  GameTooltip:SetText(b.name)
  GameTooltip:AddLine(("%sevel %d %s%s"):format(b.elite and "Rare elite, l" or "Rare, l", b.level, b.family or "beast", b.new and ", new in Forever" or ""), 1, 1, 1)
  if ns.rares.canTame(b, UnitLevel("player")) then GameTooltip:AddLine("You're high enough to tame it.", 0.25, 1, 0.25)
  else GameTooltip:AddLine(("You can tame it from level %d."):format(b.level), 1, 0.4, 0.4) end
  if b.one then GameTooltip:AddLine("Only one of the fan lists has this one, so it may not be tameable.", 1, 0.82, 0, true) end
  GameTooltip:AddLine(N.isPinned(b.name) and "Click to stop hunting it." or "Click to hunt it: an alarm, a skull and a line to it when it's near.", 0.7, 0.7, 0.7, true)
  GameTooltip:Show()
end

--- Names worth hunting that aren't on the list: open "kill" quests (a single named mob first), mobs
--- known to drop an open quest's item, then the mobs that last came near.
function N.suggest()
  local out, had = {}, {}
  local function add(name, why, rank)
    if type(name) == "string" and name ~= "" and not had[name:lower()] and not N.isPinned(name) then
      had[name:lower()] = true
      out[#out + 1] = { name = name, why = why, rank = rank, i = #out }
    end
  end
  local open, drops = M.open()
  for _, o in ipairs(open) do
    if o.kind == "kill" then add(o.name, o.quest or "quest", o.need == 1 and 1 or 2) end
  end
  for _, o in ipairs(open) do
    if o.kind == "loot" and type(drops[o.lower]) == "table" then
      local mobs = {}
      for mob in pairs(drops[o.lower]) do mobs[#mobs + 1] = mob end
      table.sort(mobs)
      for _, mob in ipairs(mobs) do if mob:lower() ~= o.lower then add(mob, "drops " .. o.name, 3) end end
    end
  end
  for _, n in ipairs(M.recent()) do add(n, "seen near you", 4) end
  table.sort(out, function(a, b) if a.rank ~= b.rank then return a.rank < b.rank end return a.i < b.i end)
  return out
end

local function buildWindow()
  win = CreateFrame("Frame", "JBHunt", UIParent)
  local down = N.zone.on() and N.zone.SPACE or 0 -- the zone's rare beasts push the rest down
  win:SetSize(400, 526 + down)
  win:SetPoint("CENTER")
  win:SetFrameStrata("FULLSCREEN_DIALOG")
  win:SetClampedToScreen(true)
  win:EnableMouse(true)
  win:SetMovable(true)
  win:RegisterForDrag("LeftButton")
  win:SetScript("OnDragStart", function(self) self:StartMoving() end)
  win:SetScript("OnDragStop", function(self) self:StopMovingOrSizing() end)
  if ns.makeClosable then ns.makeClosable(win) end
  local bg = win:CreateTexture(nil, "BACKGROUND")
  bg:SetAllPoints()
  bg:SetColorTexture(0.06, 0.04, 0.10, 0.96)
  local edge = win:CreateTexture(nil, "BORDER")
  edge:SetPoint("TOPLEFT"); edge:SetPoint("TOPRIGHT"); edge:SetHeight(3)
  edge:SetColorTexture(1, 0.25, 1, 1)
  local close = CreateFrame("Button", nil, win, "UIPanelCloseButton")
  close:SetPoint("TOPRIGHT", 2, 2)
  local function label(template, x, y, text, width)
    local l = win:CreateFontString(nil, "ARTWORK", template)
    l:SetPoint("TOPLEFT", x, y)
    l:SetJustifyH("LEFT")
    if width then l:SetWidth(width) end
    if text then l:SetText(text) end
    return l
  end
  local function button(text, w, fn)
    local b = CreateFrame("Button", nil, win, "UIPanelButtonTemplate")
    b:SetSize(w, 22)
    b:SetText(text)
    b:SetScript("OnClick", fn)
    return b
  end
  label("GameFontNormalLarge", 12, -12, "|cff8788eeJB|r Hunt list")
  win.help = label("GameFontHighlightSmall", 12, -36, nil, 376)

  local box = CreateFrame("EditBox", nil, win, "InputBoxTemplate")
  box:SetSize(190, 20)
  box:SetPoint("TOPLEFT", 18, -72)
  box:SetAutoFocus(false)
  local function addTyped()
    local ok, why = N.add(box:GetText())
    if ok then box:SetText("") else say("Can't hunt that: " .. why .. ".") end
    if box.ClearFocus then box:ClearFocus() end
  end
  box:SetScript("OnEnterPressed", addTyped)
  box:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)
  win.box = box
  win.add = button("Add", 50, addTyped)
  win.add:SetPoint("LEFT", box, "RIGHT", 6, 0)
  win.mine = button("Hunt my target", 116, function() N.toggleTarget() end)
  win.mine:SetPoint("LEFT", win.add, "RIGHT", 4, 0)

  local function rows(x, n, w, top)
    local out = {}
    for i = 1, n do
      local r = CreateFrame("Button", nil, win)
      r:SetSize(w, 26)
      r:SetPoint("TOPLEFT", x, (top or -122 - down) - (i - 1) * 27)
      r.back = r:CreateTexture(nil, "BACKGROUND")
      r.back:SetAllPoints()
      r.back:SetColorTexture(1, 1, 1, 0.06)
      r.text = r:CreateFontString(nil, "ARTWORK", "GameFontHighlightSmall")
      r.text:SetPoint("LEFT", 6, 0)
      r.text:SetWidth(w - 10)
      r.text:SetJustifyH("LEFT")
      if r.text.SetWordWrap then r.text:SetWordWrap(false) end
      r:SetScript("OnClick", function(self) if self.name then N.toggle(self.name) end end)
      out[i] = r
    end
    return out
  end
  if down > 0 then
    local part = { title = label("GameFontNormal", 12, -104, nil, 290), rows = {} }
    win.zone = part
    -- (looked at once a second while the window is open: nothing here listens to WoW's zone events)
    win:SetScript("OnUpdate", function(_, dt)
      part.wait = (part.wait or 0) + (tonumber(dt) or 0)
      if part.wait < 1 then return end
      part.wait = 0
      if ns.rares.zone() ~= part.drawn then N.zone.draw() end
    end)
    part.none = label("GameFontDisableSmall", 18, -128, nil, 360)
    part.all = button("Hunt them all", 100, N.zone.all)
    part.all:SetPoint("TOPRIGHT", -12, -98)
    local left, right = rows(12, 3, 184, -124), rows(206, 3, 184, -124)
    for i = 1, 3 do part.rows[i * 2 - 1], part.rows[i * 2] = left[i], right[i] end
    for _, r in ipairs(part.rows) do
      r:SetScript("OnEnter", N.zone.tip)
      r:SetScript("OnLeave", function() GameTooltip:Hide() end)
    end
  end
  label("GameFontNormal", 12, -102 - down, "Hunting (click to remove)")
  label("GameFontNormal", 206, -102 - down, down > 0 and "From quests and nearby" or "Click to hunt")
  win.pins, win.ideas = rows(12, MAX_PINS, 184), rows(206, MAX_PINS, 184)

  local function check(x, y, text, key, tip)
    local cb = CreateFrame("CheckButton", nil, win, "UICheckButtonTemplate")
    cb:SetSize(24, 24)
    cb:SetPoint("TOPLEFT", x, y - down)
    local l = win:CreateFontString(nil, "ARTWORK", "GameFontHighlightSmall")
    l:SetPoint("LEFT", cb, "RIGHT", 2, 0)
    l:SetText(text)
    cb:SetScript("OnClick", function(self)
      if key == "huntLoot" then N.setLoot(self:GetChecked()); return end
      opt()[key] = (not self:GetChecked()) and true or nil
      refreshAll()
    end)
    cb:SetScript("OnEnter", function(self)
      GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
      GameTooltip:SetText(text)
      GameTooltip:AddLine(tip, 1, 1, 1, true)
      GameTooltip:Show()
    end)
    cb:SetScript("OnLeave", function() GameTooltip:Hide() end)
    cb.key = key
    return cb
  end
  win.checks = {
    check(10, -346, "Icons over quest mobs", "huntIconOff", "A sword (kill), bag (drops) or paw (tame) over every mob your open quests want, with how many are left. Green border: in range of your attacks. Grey: another player has it."),
    check(204, -346, "Light beams and lines", "huntBeamOff", "A beam standing on each of them, and a line from the middle of the screen to a hunted or rare mob."),
    check(10, -372, "Nearby list on screen", "huntListOff", "What's around you, also behind you, and which hunted mobs haven't been seen."),
    check(204, -372, "Alarm for rare mobs", "huntRareOff", "Outdoors: a sound, a banner and a blue beam when a rare mob comes near."),
    check(10, -398, "Quest items on the ground", "huntItemOff", "The same icon over a herb, crate or other object your quests need. WoW only shows an addon the one its Interact feature would pick, so it's one at a time, close by and in front of you. Over it if WoW gives it a nameplate, else in the middle of the screen with its name."),
    check(204, -398, "Loot bags on bodies, chests", "huntLoot", "Off until you switch it on (also in the JB menu: Loot tracking). A pale loot bag for the body or chest in front of you, or your dead target, while it has loot for you (in a group: until WoW says it isn't yours). Green: in reach. Over it if WoW gives it a nameplate, else in the middle of the screen with its name (always so with a gamepad). What you turn or walk away from (bodies, chests, herbs, ore) shares one bag, with an arrow to the nearest and about how far it is. Outdoors the nearest body gets the bag and a beam over it, about where it lies."),
  }
  win.size = button("", 180, function()
    opt().huntSize = (opt().huntSize or 2) % #SIZES + 1
    refreshAll(); drawWin()
  end)
  win.size:SetPoint("TOPLEFT", 12, -432 - down)
  win.sound = button("", 180, function()
    opt().huntSound = (opt().huntSound or 1) % #ALARMS + 1
    play(N.alarmSound()); drawWin()
  end)
  win.sound:SetPoint("TOPLEFT", 206, -432 - down)
  win.foot = label("GameFontDisableSmall", 12, -464 - down, nil, 376)
  win:Hide()
end

function drawWin()
  if not win or not win:IsShown() then return end
  local pins, ideas = N.pins(), N.suggest()
  win.help:SetText("Named mobs to watch for on this character. When one comes near: an alarm, a banner, a big skull over it and a line to it.")
  for i, r in ipairs(win.pins) do
    r.name = pins[i]
    r.text:SetText(pins[i] and ("|cffff66ff" .. pins[i] .. "|r") or "")
    r:SetShown(pins[i] ~= nil)
  end
  for i, r in ipairs(win.ideas) do
    local e = ideas[i]
    r.name = e and e.name or nil
    r.text:SetText(e and ("%s |cff999999%s|r"):format(e.name, e.why) or "")
    r:SetShown(e ~= nil)
  end
  N.zone.draw()
  for _, cb in ipairs(win.checks) do cb:SetChecked((opt()[cb.key] == true) == (cb.key == "huntLoot")) end -- (the others are saved as "off")
  win.size:SetText("Icon size: " .. SIZES[opt().huntSize or 2][1])
  win.sound:SetText("Alarm: " .. N.alarmSound()[1])
  win.foot:SetText((M.platesOff() and "|cffff6060Enemy nameplates are off, so nothing can be spotted: press V.|r " or "")
    .. (((N.itemsOn() or N.lootOn()) and not N.interactOn()) and "|cffff6060WoW's Interact Key is off, so quest items and loot can't be noticed: turn it on in WoW's Options.|r" or ""))
end

--- Loot tracking on or off, for all your characters. What's showing changes at once.
function N.setLoot(on)
  opt().huntLoot = on and true or false
  refreshAll(); N.redraw(); drawWin()
end

function N.toggleWindow()
  if not win then buildWindow() end
  if win:IsShown() then win:Hide() else win:Show(); drawWin() end
end

--- /w60 hunt [name | target | clear]
function N.slash(rest)
  rest = tostring(rest or ""):gsub("^%s+", ""):gsub("%s+$", "")
  local l = rest:lower()
  if rest == "" then N.toggleWindow()
  elseif l == "target" then N.toggleTarget()
  elseif l == "clear" then
    local c = ns.live and ns.live()
    if type(c) == "table" then c.hunt = nil end
    changed()
    say("Hunt list cleared.")
  else N.toggle(rest) end
end

BINDING_NAME_JBHUNTTARGET = "Hunt my target (or stop)"
function JBHunt_Target() N.toggleTarget() end

-- ---------- events ----------
ticker = CreateFrame("Frame")
ticker:Hide()
local since = 0
ticker:SetScript("OnUpdate", function(_, dt)
  since = since + (tonumber(dt) or 0)
  if since < TICK then return end
  since = 0
  local ok, err = pcall(tick)
  if not ok then ticker:Hide(); if ns.noteError then ns.noteError("Hunt tick", err) end end
end)

local ev = CreateFrame("Frame")
for _, e in ipairs({ "NAME_PLATE_UNIT_ADDED", "NAME_PLATE_UNIT_REMOVED", "PLAYER_TARGET_CHANGED", "UPDATE_MOUSEOVER_UNIT",
  "PLAYER_SOFT_ENEMY_CHANGED", "PLAYER_SOFT_INTERACT_CHANGED", "LOOT_READY", "LOOT_OPENED", "LOOT_CLOSED", "UNIT_LOOT", "UI_ERROR_MESSAGE", "QUEST_LOG_UPDATE", "PLAYER_REGEN_ENABLED", "PLAYER_ENTERING_WORLD", "PLAYER_LOGOUT" }) do
  pcall(ev.RegisterEvent, ev, e)
end
if ev.RegisterUnitEvent then pcall(ev.RegisterUnitEvent, ev, "UNIT_SPELLCAST_SUCCEEDED", "player") end
local UNIT = { PLAYER_TARGET_CHANGED = "target", UPDATE_MOUSEOVER_UNIT = "mouseover", PLAYER_SOFT_ENEMY_CHANGED = "softenemy" }
ev:SetScript("OnEvent", function(_, e, unit, arg2, arg3)
  local ok, err = pcall(function()
    if e == "NAME_PLATE_UNIT_REMOVED" then
      if unit then
        local object = near[unit] and near[unit].object
        local was = plates[unit]
        plates[unit] = nil
        -- gone while you fight: it probably died (WoW may already have forgotten the unit, hence `was`)
        if type(was) == "table" and InCombatLockdown and InCombatLockdown() and not is(UnitIsTapDenied, unit) then
          local b = keep(was[1], was[2])
          if b and was.x and not b.x then b.x, b.y, b.map = was.x, was.y, was.map end
        end
        drop(unit)
        if object then later(0.1, function() N.look(ITEM) end) end -- once WoW has let go of the nameplate
      end
      return
    end
    if e == "NAME_PLATE_UNIT_ADDED" and unit then
      local mob = not isObject(unit) and not is(UnitIsPlayer, unit) and not M.notAMob(unit)
      plates[unit] = mob and { guidOf(unit), nameOf(unit) } or true
    end
    if not N.on() then return end
    if e == "NAME_PLATE_UNIT_ADDED" then
      if unit then
        N.look(unit)
        if near[ITEM] then N.look(ITEM) end -- it may be this one: don't show it twice
      end
    elseif e == "PLAYER_SOFT_INTERACT_CHANGED" then
      softN = softN + 1
      over.check()
      if isObject(ITEM) then M.remember(ITEM) end -- so what you loot from it can be learned
      N.look(ITEM)
      if body(ITEM) and not near[ITEM] then later(0.4, function() N.look(ITEM) end) end -- its loot can take a moment
    elseif e == "LOOT_OPENED" then N.learnPlace(); group.onOpened(); things.looted()
    elseif e == "LOOT_CLOSED" then things.closed()
    elseif e == "UI_ERROR_MESSAGE" then group.onError(unit, arg2)
    elseif e == "LOOT_READY" then things.looted()
    elseif e == "UNIT_SPELLCAST_SUCCEEDED" then extra("keeping", things.cast, arg3); if unit == "player" and next(bodies) then extra("distance", sight, true) end
    elseif e == "UNIT_LOOT" then if N.lootOn() then onUnitLoot(unit, arg2) end
    elseif UNIT[e] then N.glance(UNIT[e])
    elseif e == "PLAYER_LOGOUT" then note(); putBack()
    elseif e == "PLAYER_ENTERING_WORLD" then later(1.5, function()
        over.check()
        local c = ns.live and ns.live()
        if type(c) == "table" and type(c.itemCvars) == "table" then
          say("The last version changed WoW's Interact settings, which can cause errors. Type /reload once more and they're put back.")
        end
        refreshAll()
      end)
    else
      if e == "PLAYER_REGEN_ENABLED" then over.check() end
      refreshSoon()
    end
  end)
  if not ok and ns.noteError then ns.noteError("Hunt " .. tostring(e), err) end
end)

-- For Places.lua: where you stand (yards north, yards west, map), the way you face, and the arrow.
N.here, N.faces, N.buildArrow, N.turnArrow = here, faces, buildWay, turnWay

--- What it's showing right now, for the Flag this button (Tools.lua).
function N.snapshot()
  local out = {}
  for unit, t in pairs(near) do
    out[#out + 1] = ("%s %s on %s%s%s"):format(tostring(t.kind), tostring(t.name or "?"), unit, t.inRange and ", in range" or "", t.art and "" or ", not drawn")
  end
  table.sort(out)
  for i = #out, 9, -1 do out[i] = nil end
  local x, y, map = here()
  local n, l = 0, {}
  for guid, b in pairs(bodies) do
    if b.loot then
      n = n + 1
      if #l < 5 then
        local d = x and b.x and b.map == map and math.sqrt((b.x - x) ^ 2 + (b.y - y) ^ 2)
        local id = tostring(guid):match("%-(%x+)$") or "?"
        l[#l + 1] = ("%s (%s, %s%s%s)"):format(tostring(b.name or "?"), id:sub(-4), d and ("%d yd"):format(d) or "spot unknown", b.fixed and ", corrected" or "", b.off and ", spot dropped" or "")
      end
    end
  end
  if n > 0 then out[#out + 1] = ("%d with loot: %s"):format(n, table.concat(l, ", ")) end
  local f = faces()
  if guide and guide:IsShown() then
    out[#out + 1] = ("arrow %s%s"):format(wayTo and f and ("%d degrees left of ahead"):format(math.deg((wayTo - f + math.pi) % (2 * math.pi) - math.pi)) or "without a direction",
      guide.said and guide.said ~= "" and (", " .. guide.said) or "")
  end
  if #N.pins() > 0 then out[#out + 1] = "hunting " .. table.concat(N.pins(), ", ") end
  local g = group.on and group.on() and group.text()
  if g then out[#out + 1] = "group loot " .. g:sub(1, 200) end
  if problem then out[#out + 1] = "problem " .. problem end
  return table.concat(out, "; ")
end

--- For Dots.lua: the object WoW's Interact would act on: true, its guid, its name and WoW's cursor for it. nil for
--- none. (Not asked of UnitExists: that says no for objects.)
function N.object()
  if not isObject(ITEM) then return nil end
  return true, guidOf(ITEM), nameOf(ITEM), cursorOf(ITEM)
end
--- Is that object marked for a quest (with how many are left)? Then that's its marker, as long as you face it.
function N.questThing()
  for _, t in pairs(near) do if t.object and t.kind ~= "take" and t.guid == guidOf(ITEM) then return true end end
  return false
end
--- The nameplate of that object, when WoW shows one.
function N.objectPlate()
  local u = isObject(ITEM) and (plateOf(ITEM) or ITEM)
  return u and plateFor(u) or nil
end
-- For tools/addon-sim.lua only.
N.ui = function() return { near = near, list = list, win = win, banner = banner, ticker = ticker, watcher = watcher, stats = stats, pile = pile, guide = guide, way = guide and guide.arrow, bodies = bodies, group = group, aim = aim } end
