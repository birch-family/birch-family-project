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
local VERSION = "1.7.0"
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

-- Raids: lowercase substring match -> checklist item id & full-clear event key.
local RAID_MATCH = {
  { id = "onyraid", ev = "raid:onyxia", match = "onyxia" },
  { id = "hyjal",   ev = "raid:hyjal",  match = "hyjal" },
  { id = "barrow",  ev = "raid:barrow", match = "barrow deeps" },
}

-- Reputation checklist items -> lowercase faction name substring.
local REP_ITEMS = {
  { id = "watchers",  match = "watchers" },
  { id = "guardians", match = "guardians of hyjal" },
  { id = "durotar",   match = "durotar supply" },
  { id = "frostwolf", match = "frostwolf clan" },
}

-- Seal of Ascension progress items (checked in both bags and bank via GetItemCount(id, true)).
local SEAL_PARTS = {
  { key = "gem1",      id = 12336, label = "Gem 1 (Spirestone)" },
  { key = "gem2",      id = 12335, label = "Gem 2 (Smolderthorn)" },
  { key = "gem3",      id = 12337, label = "Gem 3 (Bloodaxe)" },
  { key = "unadorned", id = 12219, label = "Unadorned Seal" },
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

local function itemCountWithBank(key)
  local get = (C_Item and C_Item.GetItemCount) or GetItemCount
  if not get then return 0 end
  local ok, n = pcall(get, key, true)
  return (ok and type(n) == "number") and n or 0
end

local function checkSeal(atBank)
  if not me then return end
  me.seal = me.seal or {}
  for _, p in ipairs(SEAL_PARTS) do
    local n = itemCountWithBank(p.id)
    if n > 0 then
      me.seal[p.key] = true
    elseif atBank or me.seal[p.key] == nil then
      me.seal[p.key] = false
    end
  end
end

local function checkOwned(atBank)
  for _, it in ipairs(ITEMS) do
    if itemCountWithBank(it[1]) > 0 then markOnce(it[2]) end
  end
  for _, sp in ipairs(SPELLS) do
    local known = (IsPlayerSpell and IsPlayerSpell(sp[1])) or (IsSpellKnown and IsSpellKnown(sp[1]))
    if not known and GetSpellInfo then known = GetSpellInfo(sp[2]) ~= nil end
    if known then markOnce(sp[3]) end
  end
  checkSeal(atBank)
  if ns.changed then ns.changed() end
end

local function checkReps()
  if not me then return end
  local reps = {}
  local function record(name, reaction, barMin, barMax, barVal)
    if type(name) ~= "string" or name == "" then return end
    local lower = name:lower()
    for _, r in ipairs(REP_ITEMS) do
      if lower:find(r.match, 1, true) then
        local st = tonumber(reaction) or 4
        local mn = tonumber(barMin) or 0
        local mx = tonumber(barMax) or 0
        local vl = tonumber(barVal) or 0
        local cur = math.max(0, vl - mn)
        local max = math.max(0, mx - mn)
        if st >= 8 and max == 0 then max = 999 end
        reps[r.id] = { name = name, standing = st, cur = cur, max = max }
      end
    end
  end
  if C_Reputation and C_Reputation.GetNumFactions and C_Reputation.GetFactionDataByIndex then
    local okN, n = pcall(C_Reputation.GetNumFactions)
    if okN and type(n) == "number" then
      for i = 1, n do
        local ok, d = pcall(C_Reputation.GetFactionDataByIndex, i)
        if ok and type(d) == "table" and (not d.isHeader or d.isHeaderWithRep) then
          record(d.name, d.reaction, d.currentReactionThreshold, d.nextReactionThreshold, d.currentStanding)
        end
      end
    end
  elseif GetNumFactions and GetFactionInfo then
    local okN, n = pcall(GetNumFactions)
    if okN and type(n) == "number" then
      for i = 1, n do
        local ok, name, _, standing, barMin, barMax, barVal, _, _, isHeader, _, hasRep = pcall(GetFactionInfo, i)
        if ok and name and (not isHeader or hasRep) then
          record(name, standing, barMin, barMax, barVal)
        end
      end
    end
  end
  if next(reps) then me.reps = reps end
  if ns.changed then ns.changed() end
end

local function checkProfs()
  if not me then return end
  local profs = {}
  if GetProfessions and GetProfessionInfo then
    local ok, p1, p2 = pcall(GetProfessions)
    if ok then
      for _, idx in ipairs({ p1, p2 }) do
        if idx then
          local okI, name, _, rank, maxRank = pcall(GetProfessionInfo, idx)
          if okI and type(name) == "string" and name ~= "" then
            profs[#profs + 1] = { name = name, rank = tonumber(rank) or 0, max = tonumber(maxRank) or 300 }
          end
        end
      end
    end
  end
  if #profs == 0 and GetNumSkillLines and GetSkillLineInfo then
    local okN, n = pcall(GetNumSkillLines)
    if okN and type(n) == "number" then
      local inPrimary = false
      for i = 1, n do
        local ok, name, isHeader, _, rank, _, _, maxRank = pcall(GetSkillLineInfo, i)
        if ok and type(name) == "string" then
          if isHeader then
            local lower = name:lower()
            inPrimary = lower:find("profession", 1, true) ~= nil and not lower:find("secondary", 1, true)
          elseif inPrimary then
            profs[#profs + 1] = { name = name, rank = tonumber(rank) or 0, max = tonumber(maxRank) or 300 }
            if #profs >= 2 then break end
          end
        end
      end
    end
  end
  if #profs > 0 then me.profs = profs end
  if ns.changed then ns.changed() end
end

local function questCompleted(qid)
  if C_QuestLog and C_QuestLog.IsQuestFlaggedCompleted then
    local ok, done = pcall(C_QuestLog.IsQuestFlaggedCompleted, qid)
    if ok then return done and true or false end
  elseif IsQuestFlaggedCompleted then
    local ok, done = pcall(IsQuestFlaggedCompleted, qid)
    if ok then return done and true or false end
  end
  return false
end

local lastWeeklyScan = 0
local function checkWeeklyQuests(force)
  if not me then return end
  local gt = (GetTime and GetTime()) or 0
  if not force and lastWeeklyScan > 0 and (gt - lastWeeklyScan) < 3 then return end
  lastWeeklyScan = gt

  -- 1. Check active quest log so we can show "In log: ..." when picked up.
  local active = {}
  if C_QuestLog and C_QuestLog.GetNumQuestLogEntries and C_QuestLog.GetInfo then
    local okN, n = pcall(C_QuestLog.GetNumQuestLogEntries)
    if okN and type(n) == "number" then
      for i = 1, n do
        local ok, info = pcall(C_QuestLog.GetInfo, i)
        if ok and type(info) == "table" and not info.isHeader and type(info.title) == "string" then
          local lower = info.title:lower()
          for _, m in ipairs(TITLES) do
            if lower:find(m[1], 1, true) then active[m[2]] = info.title end
          end
        end
      end
    end
  elseif GetNumQuestLogEntries and GetQuestLogTitle then
    local okN, n = pcall(GetNumQuestLogEntries)
    if okN and type(n) == "number" then
      for i = 1, n do
        local ok, title, _, _, isHeader = pcall(GetQuestLogTitle, i)
        if ok and not isHeader and type(title) == "string" then
          local lower = title:lower()
          for _, m in ipairs(TITLES) do
            if lower:find(m[1], 1, true) then active[m[2]] = title end
          end
        end
      end
    end
  end
  me.activeWeekly = active

  -- 2. Detect weekly quests already completed this week (even before this addon version was installed).
  local t = now()
  local weekStart = (ns.rules and ns.rules.lastWeekly) and ns.rules.lastWeekly(t) or (t - 7 * 86400)
  local need = {}
  for _, m in ipairs(TITLES) do
    if not ev[m[2]] or ev[m[2]] < weekStart then need[m[2]] = m[1] end
  end
  if next(need) then
    WarlockSixtyDB.knownWeekly = WarlockSixtyDB.knownWeekly or {}
    for qid, key in pairs(WarlockSixtyDB.knownWeekly) do
      if need[key] and questCompleted(tonumber(qid)) then
        mark(key, nil, true)
        need[key] = nil
      end
    end
  end
  if next(need) and C_QuestLog and C_QuestLog.GetTitleForQuestID then
    local ids
    if C_QuestLog.GetAllCompletedQuestIDs then
      local ok, list = pcall(C_QuestLog.GetAllCompletedQuestIDs)
      if ok and type(list) == "table" then ids = list end
    elseif GetQuestsCompleted then
      local ok, map = pcall(GetQuestsCompleted)
      if ok and type(map) == "table" then
        ids = {}
        for qid, done in pairs(map) do if done then ids[#ids + 1] = qid end end
      end
    end
    if ids then
      for _, qid in ipairs(ids) do
        if not next(need) then break end
        local ok, title = pcall(C_QuestLog.GetTitleForQuestID, qid)
        if ok and type(title) == "string" and title ~= "" then
          local lower = title:lower()
          for key, pat in pairs(need) do
            if lower:find(pat, 1, true) then
              WarlockSixtyDB.knownWeekly[qid] = key
              mark(key, title, true)
              need[key] = nil
              break
            end
          end
        end
      end
    end
  end
  if ns.changed then ns.changed() end
end

local function checkRaids()
  if not GetNumSavedInstances or not me then return end
  local t = now()
  local locks = {}
  for i = 1, GetNumSavedInstances() do
    local name, _, reset, _, locked, _, _, _, _, _, numEnc, progress = GetSavedInstanceInfo(i)
    if type(name) == "string" then
      local lower = name:lower()
      for _, r in ipairs(RAID_MATCH) do
        if lower:find(r.match, 1, true) then
          if locked and (reset or 0) > 0 then
            local p = tonumber(progress) or 0
            local tot = tonumber(numEnc) or 0
            locks[r.id] = { locked = true, progress = p, total = tot, resetAt = t + reset }
            if tot > 0 and p >= tot then
              -- Keep the first time this lockout was seen fully cleared.
              local lockStart = t + reset - 7 * 86400
              if not ev[r.ev] or ev[r.ev] < lockStart then mark(r.ev, name .. " full clear") end
            end
          end
          break
        end
      end
    end
  end
  me.raids = locks
  if ns.changed then ns.changed() end
end

local function refreshLive()
  if not me then return end
  checkOwned(false)
  checkReps()
  checkProfs()
  checkWeeklyQuests(true)
  if RequestRaidInfo then RequestRaidInfo() end
  checkRaids()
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
  refreshLive()
  if C_Timer and C_Timer.After then
    C_Timer.After(3, function() pcall(checkWeeklyQuests, true) end)
  end
end

handlers.UPDATE_INSTANCE_INFO = checkRaids
handlers.BAG_UPDATE_DELAYED = function() checkOwned(false) end
handlers.BANKFRAME_OPENED = function() checkOwned(true) end
handlers.PLAYERBANKSLOTS_CHANGED = function() checkOwned(true) end
handlers.SPELLS_CHANGED = function() checkOwned(false) end
handlers.UPDATE_FACTION = checkReps
handlers.SKILL_LINES_CHANGED = checkProfs
handlers.QUEST_LOG_UPDATE = function() checkWeeklyQuests(false) end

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
    if lower:find(m[1], 1, true) then
      WarlockSixtyDB.knownWeekly = WarlockSixtyDB.knownWeekly or {}
      WarlockSixtyDB.knownWeekly[questID] = m[2]
      mark(m[2])
    end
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
-- This character's recorded keys and live status (reps, profs, seal gems, raids), for the checklist window.
ns.ev = function() return ev end
ns.live = function() return me end
ns.refreshLive = refreshLive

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
