-- JB Warlock Sixty (part of the Birch hub's game-checks app)
-- Saves what you finish in game to WarlockSixtyDB. WoW writes that file to disk
-- when you log out or type /reload; the Steam Deck sync script then uploads it,
-- and the checklist at /game-checks/ ticks the matching items.
-- Every value is a server timestamp (seconds). The checklist decides what counts
-- as "today" or "this week", so nothing here needs to know reset times.
-- VERSION and TOC_INTERFACE must match WarlockSixty.toc and ../version.json
-- (game-checks/tests/addon.test.js checks this). Also in the addon: Data.lua (the checklist,
-- generated from src/items.js), Rules.lua (reset times, what counts as done), Shopping.lua
-- (Auctionator lists for checklist items), Checklist.lua (the in-game checklist window) and JB.lua (minimap button,
-- menu, revive helper).
--
-- Ticks made in the in-game window are kept in WarlockSixtyDB.checks (account-wide, like the page's
-- board) and reach the page with the next upload. WarlockSixtyBoard is written into the saved file
-- by the Deck's sync script while WoW is closed: the page's ticks and tasks, read at login.

local _, ns = ...
ns = ns or {}
local VERSION = "1.6.1"
local TOC_INTERFACE = 16001
ns.VERSION, ns.TOC_INTERFACE = VERSION, TOC_INTERFACE

local f = CreateFrame("Frame")
local me, ev, log
local pendingTitle

-- Quest titles (lowercase substrings) that tick a checklist item.
local TITLES = {
  { "in demand", "indemand" },
  { "field of honor", "fieldhonor" },
}

-- Raids: saved-instance name -> event key. Recorded on a full clear.
local RAIDS = {
  ["Onyxia's Lair"] = "raid:onyxia",
  ["Hyjal Summit"] = "raid:hyjal",
  ["Barrow Deeps"] = "raid:barrow",
}

-- Things you own: item ID or name -> event key (one-time goals).
local ITEMS = {
  { 16309, "has:drakefire" },               -- Drakefire Amulet
  { 12344, "has:seal" },                    -- Seal of Ascension
  { 18249, "has:crescent" },                -- Crescent Key
  { "Brooch of the Wardens", "has:brooch" },
}

-- Spells you know: spell ID, name -> event key (one-time goals).
local SPELLS = {
  { 23161, "Summon Dreadsteed", "spell:dreadsteed" },
  { 18540, "Ritual of Doom", "spell:doom" },
}

local NAMES = {
  ["indemand"] = "In Demand weekly", ["fieldhonor"] = "Field of Honor weekly",
  ["kill:drakkisath"] = "General Drakkisath", ["dungeon"] = "a dungeon boss",
  ["bg"] = "a battleground",
}

local function now() return GetServerTime() end

local function say(msg)
  DEFAULT_CHAT_FRAME:AddMessage("|cff8788eeWarlock Sixty:|r " .. msg)
end

-- "Record checklist progress" can be switched off in the JB minimap menu.
local function recording()
  local opt = WarlockSixtyDB and WarlockSixtyDB.opt
  return not (opt and opt.checklist == false)
end

local function mark(key, label, quiet)
  if not recording() then return end
  ev[key] = now()
  me.updated = ev[key]
  if ns.changed then ns.changed() end
  if not quiet then
    say("recorded " .. (label or NAMES[key] or key) .. ". Log out or /reload to sync.")
  end
end

-- One-time goals keep the first time they were seen.
local function markOnce(key)
  if not ev[key] then mark(key, nil, true) end
end

local function addLog(entry)
  if not recording() then return end
  entry.t = now()
  table.insert(log, 1, entry)
  while #log > 40 do table.remove(log) end
end

local function checkOwned()
  for _, it in ipairs(ITEMS) do
    local ok, n = pcall(GetItemCount, it[1], true)
    if ok and n and n > 0 then markOnce(it[2]) end
  end
  for _, sp in ipairs(SPELLS) do
    local known = (IsPlayerSpell and IsPlayerSpell(sp[1])) or (IsSpellKnown and IsSpellKnown(sp[1]))
    if not known and GetSpellInfo then known = GetSpellInfo(sp[2]) ~= nil end
    if known then markOnce(sp[3]) end
  end
end

local function checkRaids()
  if not GetNumSavedInstances then return end
  local t = now()
  for i = 1, GetNumSavedInstances() do
    local name, _, reset, _, locked, _, _, _, _, _, numEnc, progress = GetSavedInstanceInfo(i)
    local key = name and RAIDS[name]
    if key and locked and numEnc and numEnc > 0 and progress and progress >= numEnc then
      -- Keep the first time this lockout was seen fully cleared.
      local lockStart = t + (reset or 0) - 7 * 86400
      if not ev[key] or ev[key] < lockStart then mark(key, name .. " full clear") end
    end
  end
end

local function bossKilled(name)
  if name == "General Drakkisath" then mark("kill:drakkisath") end
  local _, instanceType = GetInstanceInfo()
  if instanceType == "party" then mark("dungeon", nil, name == "General Drakkisath") end
  if instanceType == "raid" and RequestRaidInfo then RequestRaidInfo() end
end

-- No combat log: newer WoW clients restrict COMBAT_LOG_EVENT_UNFILTERED for addons, and
-- switching it on and off on zone changes (as 1.0-1.2 did, as a fallback for Drakkisath) caused the
-- "blocked from an action only available to the Blizzard UI" popup: 1.2.0's Diagnostics showed WoW
-- blocking Frame:UnregisterEvent() on every login and zone change.
-- ENCOUNTER_END and BOSS_KILL report the kill.

local lastKill = 0
local handlers = {}

function handlers.ADDON_LOADED(name)
  if name ~= "WarlockSixty" then return end
  WarlockSixtyDB = WarlockSixtyDB or {}
  WarlockSixtyDB.v = 1
  WarlockSixtyDB.chars = WarlockSixtyDB.chars or {}
  if type(WarlockSixtyDB.checks) ~= "table" then WarlockSixtyDB.checks = {} end
  if type(WarlockSixtyBoard) ~= "table" then WarlockSixtyBoard = nil end
  local diag = WarlockSixtyDB.diag or {}
  WarlockSixtyDB.diag = diag
  local gameVersion, gameBuild, _, iface = GetBuildInfo()
  diag.addon = VERSION
  diag.toc = TOC_INTERFACE
  diag.build = tostring(gameVersion) .. "." .. tostring(gameBuild)
  diag.iface = iface
  -- Context for diagnostics: whether Blizzard's gamepad mode is on.
  local okPad, pad = pcall(GetCVar, "GamePadEnable")
  diag.gamepad = okPad and pad or nil
  -- Errors are kept per addon version, so an update starts with a clean list.
  if diag.errsFor ~= VERSION then diag.errs = {}; diag.errsFor = VERSION end
  diag.errs = diag.errs or {}
  local key = UnitName("player") .. " - " .. (GetRealmName() or "?")
  local c = WarlockSixtyDB.chars[key] or {}
  WarlockSixtyDB.chars[key] = c
  c.ev = c.ev or {}
  c.log = c.log or {}
  local _, class = UnitClass("player")
  c.class = class
  me, ev, log = c, c.ev, c.log
  ns.charKey = key
  f:UnregisterEvent("ADDON_LOADED")
end

function handlers.PLAYER_ENTERING_WORLD()
  me.level = UnitLevel("player")
  checkOwned()
  if RequestRaidInfo then RequestRaidInfo() end
end

handlers.UPDATE_INSTANCE_INFO = checkRaids
handlers.BAG_UPDATE_DELAYED = checkOwned
handlers.SPELLS_CHANGED = checkOwned

function handlers.QUEST_COMPLETE()
  pendingTitle = GetTitleText and GetTitleText() or nil
end

function handlers.QUEST_TURNED_IN(questID)
  local title
  if C_QuestLog and C_QuestLog.GetTitleForQuestID then
    title = C_QuestLog.GetTitleForQuestID(questID)
  end
  title = title or pendingTitle or ""
  pendingTitle = nil
  addLog({ q = questID, title = title, npc = UnitName("npc") })
  -- Craftsman's Writ quests are numbered 94000-94499.
  if questID >= 94000 and questID < 94500 then
    mark("q" .. questID, title ~= "" and title or ("writ " .. questID))
  end
  local lower = title:lower()
  for _, m in ipairs(TITLES) do
    if lower:find(m[1], 1, true) then mark(m[2]) end
  end
end

function handlers.ENCOUNTER_END(_, name, _, _, success)
  if (success == 1 or success == true) and GetTime() - lastKill > 5 then
    lastKill = GetTime()
    bossKilled(name)
  end
end

function handlers.BOSS_KILL(_, name)
  if GetTime() - lastKill > 5 then lastKill = GetTime(); bossKilled(name) end
end

function handlers.UPDATE_BATTLEFIELD_STATUS()
  if not GetBattlefieldWinner or not GetBattlefieldWinner() then return end
  if not ev.bg or now() - ev.bg > 600 then mark("bg") end
end

-- Remember the last few distinct errors (shown on the checklist's Diagnostics panel) instead of
-- letting one broken handler stop everything else from recording.
local function noteError(event, err)
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  if not diag or not diag.errs then return end
  local msg = (event .. ": " .. tostring(err)):sub(1, 300)
  local e = diag.errs[msg]
  if e then
    e.n = (e.n or 1) + 1
    e.t = now()
    return
  end
  local count = 0
  for _ in pairs(diag.errs) do count = count + 1 end
  if count >= 10 then return end
  diag.errs[msg] = { msg = msg, n = 1, t = now() }
end
ns.say, ns.noteError = say, noteError
-- This character's recorded keys, for the checklist window.
ns.ev = function() return ev end

-- The game blocked one of this addon's calls: the "blocked from an action only available to the
-- Blizzard UI" popup. Record which function, and what JB did just before, for the checklist's
-- Diagnostics, so it can be fixed for certain.
local function blocked(kind)
  return function(addon, func)
    if addon ~= "WarlockSixty" then return end
    local ctx = ns.lastAction and ns.lastAction() or ""
    noteError(kind, tostring(func) .. (ctx ~= "" and (" (" .. ctx .. ")") or ""))
    say("WoW blocked " .. tostring(func) .. ". Saved: it reaches the checklist page's Diagnostics (on your phone) when you log out or /reload.")
  end
end
handlers.ADDON_ACTION_FORBIDDEN = blocked("blocked by WoW")
handlers.ADDON_ACTION_BLOCKED = blocked("blocked in combat")

f:SetScript("OnEvent", function(_, event, ...)
  if event ~= "ADDON_LOADED" and not me then return end
  local h = handlers[event]
  if not h then return end
  local ok, err = pcall(h, ...)
  if not ok then noteError(event, err) end
end)
for event in pairs(handlers) do pcall(f.RegisterEvent, f, event) end

SLASH_WARLOCKSIXTY1 = "/w60"
SlashCmdList.WARLOCKSIXTY = function(msg)
  if msg == "log" then
    for i = 1, math.min(10, #log) do
      local e = log[i]
      say(("quest %s: %s"):format(tostring(e.q), tostring(e.title)))
    end
    return
  end
  local n = 0
  for _ in pairs(ev) do n = n + 1 end
  say("v" .. VERSION .. ": " .. n .. " things recorded on this character" .. (recording() and "" or " (recording is switched off in the JB menu)") .. ". Type /reload to save them for the checklist. /w60 log lists recent quest turn-ins, /w60 list opens the checklist, /w60 menu the JB menu, /w60 ah the Auctionator lists, /w60 buffs the raid buffs bar.")
end
