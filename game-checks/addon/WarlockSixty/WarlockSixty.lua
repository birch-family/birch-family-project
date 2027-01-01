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
local VERSION = "1.33.2"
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

-- Mooncloth (Tailoring 250+, 4-day cooldown = 345600s).
local MOONCLOTH_SPELL = 18560
local MOONCLOTH_CD = 4 * 86400
local PROFIT_PROFS = { Tailoring = "T", Engineering = "E" }
local PROF_LABELS = { T = "Tailoring", E = "Engineering" }
local MAX_CACHED_RECIPES = 250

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
  -- No name check for this one: the game finds a spell by name even when you don't know it.
  { 1515, false, "spell:tamebeast" },
}

local NAMES = {
  ["indemand"] = "In Demand weekly", ["fieldhonor"] = "Field of Honor weekly",
  ["kill:drakkisath"] = "General Drakkisath", ["dungeon"] = "a dungeon boss",
  ["bg"] = "a battleground", ["spell:tamebeast"] = "Tame Beast",
}

local function now() return GetServerTime() end

-- WoW (from game build 1.60.1) hands addons some values as "secret": type() still says number or
-- string, but comparing one (even with ==) or doing arithmetic on it throws an error. Cooldowns
-- and some system chat lines come this way. Check with these before comparing anything from the game.
local function isSecret(v)
  return issecretvalue ~= nil and issecretvalue(v) and true or false
end
-- A plain number from the game, or nil if it's missing, secret or not a number.
local function plainNum(v)
  if v == nil or isSecret(v) then return nil end
  local n = tonumber(v)
  if n == nil or isSecret(n) then return nil end
  return n
end
ns.isSecret, ns.plainNum = isSecret, plainNum

-- The last few lines said in chat are kept (this session only) for the Flag this button.
ns.said = {}
local function say(msg)
  if not isSecret(msg) then
    table.insert(ns.said, 1, tostring(msg):gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", ""):sub(1, 140))
    ns.said[7] = nil
  end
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
    if not known and GetSpellInfo and sp[2] then known = GetSpellInfo(sp[2]) ~= nil end
    if known then markOnce(sp[3]) end
  end
  checkSeal(atBank)
  if ns.changed then ns.changed() end
end

-- Weekly Rank Points cap. Forever keeps Rank Points as a currency with a weekly maximum: find it by
-- name in the currency list (then by its remembered ID, which still works if its header is folded),
-- save this week's earnings for the checklist window, and tick "rankcap" once they reach the cap.
-- (One table, not four locals: this file is near Lua 5.1's limit of 200 locals in one function.)
local rankPoints = {}
function rankPoints.info()
  local C = C_CurrencyInfo
  if not C then return nil, "no currency API" end
  local id = tonumber(me.rankPtsId)
  if id and C.GetCurrencyInfo then
    local ok, c = pcall(C.GetCurrencyInfo, id)
    if ok and type(c) == "table" and type(c.name) == "string" and not isSecret(c.name) then return c, nil, id end
  end
  if not C.GetCurrencyListSize or not C.GetCurrencyListInfo then return nil, "no currency list" end
  local okN, n = pcall(C.GetCurrencyListSize)
  if not okN or type(n) ~= "number" then return nil, "currency list unreadable" end
  local seen = {}
  for i = 1, n do
    local ok, c = pcall(C.GetCurrencyListInfo, i)
    local name = ok and type(c) == "table" and not c.isHeader and c.name
    if type(name) == "string" and not isSecret(name) then
      -- Every currency's name and weekly cap, so Diagnostics shows what the game calls Rank Points.
      local cap = plainNum(c.maxWeeklyQuantity) or 0
      seen[#seen + 1] = cap > 0 and ("%s (weekly %d/%d)"):format(name, plainNum(c.quantityEarnedThisWeek) or 0, cap) or name
    end
    if type(name) == "string" and not isSecret(name) and name:lower():find("rank point", 1, true) then
      local cid = tonumber(c.currencyID)
      if not cid and C.GetCurrencyListLink then
        local okL, link = pcall(C.GetCurrencyListLink, i)
        if okL and type(link) == "string" and not isSecret(link) then cid = tonumber(link:match("currency:(%d+)")) end
      end
      return c, nil, cid
    end
  end
  return nil, ("no Rank Points in the currency list (%d entries: %s)"):format(n,
    #seen > 0 and table.concat(seen, ", "):sub(1, 300) or "none readable; open the Currency tab once")
end

function rankPoints.check()
  if not me then return end
  local c, why, id = rankPoints.info()
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  if not c then
    if diag then diag.rankcap = why end
    return
  end
  if id then me.rankPtsId = id end
  local week = plainNum(c.quantityEarnedThisWeek) or 0
  local cap = plainNum(c.maxWeeklyQuantity) or 0
  local total = plainNum(c.quantity) or 0
  me.rankPts = { w = week, m = cap, q = total, at = now() }
  if diag then
    diag.rankcap = ("%s (id %s): %d/%d this week, %d total"):format(c.name, tostring(id or "?"), week, cap, total)
  end
  local weekStart = (ns.rules and ns.rules.lastWeekly) and ns.rules.lastWeekly(now()) or 0
  if cap > 0 and week >= cap and (tonumber(ev.rankcap) or 0) < weekStart then
    mark("rankcap", "the weekly Rank Points cap")
  end
  if ns.changed then ns.changed() end
end

-- Currency updates come in bursts (every kill in a battleground): check once, 2 seconds after the first.
function rankPoints.queue()
  if rankPoints.queued then return end
  if not (C_Timer and C_Timer.After) then rankPoints.check(); return end
  rankPoints.queued = true
  C_Timer.After(2, function()
    rankPoints.queued = false
    local ok, err = pcall(rankPoints.check)
    if not ok and ns.noteError then ns.noteError("checkRankPoints", err) end
  end)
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
  if #profs > 0 then
    local function names(l)
      local n = {}
      for i, p in ipairs(type(l) == "table" and l or {}) do n[i] = tostring(p.name) end
      return table.concat(n, "|")
    end
    local other = names(me.profs) ~= names(profs)
    me.profs = profs
    -- a profession learned (or dropped) can bring its own rows
    if other and ns.checklist and ns.checklist.reload then ns.checklist.reload() end
  end
  if ns.changed then ns.changed() end
end

local function checkMooncloth()
  if not me then return end
  local t = now()
  local found, rem = false, nil
  -- 1. Modern TradeSkill API (works anytime once Tailoring recipe data is loaded).
  if C_TradeSkillUI and C_TradeSkillUI.GetRecipeCooldown then
    local ok, cd = pcall(C_TradeSkillUI.GetRecipeCooldown, MOONCLOTH_SPELL)
    cd = ok and plainNum(cd)
    if cd and cd > 0 then
      found, rem = true, cd
    end
  end
  -- 2. Classic TradeSkill window API (exact cooldown whenever Tailoring is open).
  if not found and GetNumTradeSkills and GetTradeSkillInfo and GetTradeSkillCooldown then
    local okN, n = pcall(GetNumTradeSkills)
    n = okN and plainNum(n)
    if n and n > 0 then
      for i = 1, n do
        local okI, name, kind = pcall(GetTradeSkillInfo, i)
        if okI and not isSecret(name) and not isSecret(kind) and kind ~= "header"
          and type(name) == "string" and name:lower():find("mooncloth", 1, true) then
          local okC, cd = pcall(GetTradeSkillCooldown, i)
          if okC and not isSecret(cd) then
            cd = plainNum(cd)
            found = true
            rem = (cd and cd > 0) and cd or 0
          end
          break
        end
      end
    end
  end
  -- 3. Direct spell cooldown fallback (works without opening Tailoring if the client exposes spell 18560).
  --    If the game hides the cooldown (secret values), we can't tell ready from not ready, so keep
  --    what we last knew instead of guessing "ready".
  if not found then
    local s, d, hidden = 0, 0, false
    if C_Spell and C_Spell.GetSpellCooldown then
      local ok, info = pcall(C_Spell.GetSpellCooldown, MOONCLOTH_SPELL)
      if ok and type(info) == "table" then
        local okF, st, du = pcall(function() return info.startTime, info.duration end)
        if not okF or isSecret(st) or isSecret(du) then hidden = true end
        s, d = plainNum(okF and st) or 0, plainNum(okF and du) or 0
      end
    elseif GetSpellCooldown then
      local ok, st, du = pcall(GetSpellCooldown, MOONCLOTH_SPELL)
      if ok then
        if isSecret(st) or isSecret(du) then hidden = true end
        s, d = plainNum(st) or 0, plainNum(du) or 0
      end
    end
    if hidden then return end
    local gt = (GetTime and GetTime()) or 0
    if s > 0 and d > 60 and (s + d) > gt then
      found, rem = true, (s + d) - gt
    elseif (IsPlayerSpell and IsPlayerSpell(MOONCLOTH_SPELL)) or (IsSpellKnown and IsSpellKnown(MOONCLOTH_SPELL)) then
      found, rem = true, 0
    end
  end
  if found then
    local readyAt = (rem and rem > 0) and math.floor(t + rem + 0.5) or 0
    local old = me.mooncloth
    me.mooncloth = { known = true, readyAt = readyAt, checkedAt = t }
    -- Only redraw when the answer changed (not the second-by-second drift of a running cooldown).
    local same = type(old) == "table" and old.known
      and math.abs((tonumber(old.readyAt) or 0) - readyAt) <= 60
    if not same and ns.changed then ns.changed() end
  end
end

-- SPELL_UPDATE_COOLDOWN fires on every global cooldown. The Mooncloth timer is set exactly when it's
-- cast (UNIT_SPELLCAST_SUCCEEDED), so a recheck at most every 30 seconds is plenty.
local lastCooldownCheck = -math.huge
local function onSpellCooldownUpdate()
  local gt = (GetTime and GetTime()) or 0
  if gt - lastCooldownCheck < 30 then return end
  lastCooldownCheck = gt
  checkMooncloth()
end

-- ---------- Auctionator craft profit top-10 (Tailoring & Engineering) ----------
local function fmtCopper(c)
  c = math.floor((tonumber(c) or 0) + 0.5)
  local neg = c < 0
  c = math.abs(c)
  local g = math.floor(c / 10000)
  local s = math.floor((c % 10000) / 100)
  local b = c % 100
  local out
  if g > 0 then out = s > 0 and ("%dg %ds"):format(g, s) or (g .. "g")
  elseif s > 0 then out = s .. "s"
  else out = b .. "c" end
  return neg and ("-" .. out) or out
end

local function itemIdFromLink(link)
  if type(link) ~= "string" then return nil end
  return tonumber(link:match("item:(%d+)"))
end

local function itemNameById(id)
  if not id then return nil end
  if C_Item and C_Item.GetItemNameByID then
    local ok, name = pcall(C_Item.GetItemNameByID, id)
    if ok and type(name) == "string" and name ~= "" then return name end
  end
  local get = (C_Item and C_Item.GetItemInfo) or GetItemInfo
  if not get then return nil end
  local ok, name = pcall(get, id)
  if ok and type(name) == "string" and name ~= "" then return name end
  if C_Item and C_Item.RequestLoadItemDataByID then pcall(C_Item.RequestLoadItemDataByID, id) end
  return nil
end

-- Crafts to never suggest as daily AH flips (4-day CD already on Weekly, specialty teleporters, etc.).
local EXCLUDED_CRAFT_IDS = {
  [14342] = true, -- Mooncloth
  [18984] = true, -- Dimensional Ripper - Everlook
  [18986] = true, -- Ultrasafe Transporter: Gadgetzan
  [30542] = true, -- Dimensional Ripper - Area 52
  [30544] = true, -- Ultrasafe Transporter: Toshley's Station
}
local EXCLUDED_CRAFT_PATTERNS = { "mooncloth", "dimensional ripper", "transporter", "wormhole generator" }

local function isExcludedCraft(id, name)
  if id and EXCLUDED_CRAFT_IDS[id] then return true end
  if type(name) == "string" and name ~= "" then
    local low = name:lower()
    for _, pat in ipairs(EXCLUDED_CRAFT_PATTERNS) do
      if low:find(pat, 1, true) then return true end
    end
  end
  return false
end

local function itemMeta(id)
  local get = (C_Item and C_Item.GetItemInfo) or GetItemInfo
  if not get or not id then return nil, nil, nil end
  local ok, _, _, _, _, _, _, _, stackCount, _, _, _, classID, _, bindType = pcall(get, id)
  if not ok then return nil, nil, nil end
  return bindType, classID, tonumber(stackCount) or 1
end

local function itemBindType(id)
  local bindType = itemMeta(id)
  return bindType
end

-- Fast-mover velocity for selling 3-5 crafts within ~8 hours:
-- consumables/bombs (0), bags (1), ammo (6), trade goods (7), enhancements (8), or stackables beat 1-off armor/weapons.
local FAST_CLASSES = { [0] = true, [1] = true, [6] = true, [7] = true, [8] = true }
local SLOW_CLASSES = { [2] = true, [4] = true }

local function itemVelocity(classID, stackCount)
  if (stackCount and stackCount > 1) or (classID and FAST_CLASSES[classID]) then return 1.3, true end
  if classID and SLOW_CLASSES[classID] then return 0.3, false end
  return 0.75, false
end

-- Read Auctionator's historical scan data (days seen, average daily volume, mean min price, price/supply turnover)
-- plus optional TSM DBRegionSaleRate when TSM is installed. Never errors if internal fields change.
local function readMarketHistory(api, id)
  local age
  if type(api.GetAuctionAgeByItemID) == "function" then
    local okA, a = pcall(api.GetAuctionAgeByItemID, "WarlockSixty", id)
    if okA and type(a) == "number" then age = a end
  end
  local key = tostring(id)
  local daysSeen, sumAvail, sumMin, minLo, minHi, avLo, avHi = 0, 0, 0, nil, nil, nil, nil
  local meanPrice
  local db = Auctionator and Auctionator.Database
  if type(db) == "table" then
    if type(db.GetMeanPrice) == "function" then
      local okM, mp = pcall(db.GetMeanPrice, db, key, 14)
      if okM and type(mp) == "number" and mp > 0 then meanPrice = mp end
    end
    local rows
    if type(db.GetPriceHistory) == "function" then
      local okH, h = pcall(db.GetPriceHistory, db, key)
      if okH and type(h) == "table" then rows = h end
    end
    if rows and #rows > 0 then
      local startIdx = math.max(1, #rows - 13)
      for i = startIdx, #rows do
        local row = rows[i]
        if type(row) == "table" then
          local ms = tonumber(row.minSeen)
          local av = tonumber(row.available) or 0
          if ms and ms > 0 then
            daysSeen = daysSeen + 1
            sumMin = sumMin + ms
            sumAvail = sumAvail + av
            if not minLo or ms < minLo then minLo = ms end
            if not minHi or ms > minHi then minHi = ms end
            if av > 0 then
              if not avLo or av < avLo then avLo = av end
              if not avHi or av > avHi then avHi = av end
            end
          end
        end
      end
    elseif type(db.db) == "table" and type(db.db[key]) == "table" then
      local ent = db.db[key]
      if type(ent.l) == "table" then
        local dayKeys = {}
        for d in pairs(ent.l) do
          local dn = tonumber(d)
          if dn then dayKeys[#dayKeys + 1] = dn end
        end
        table.sort(dayKeys)
        local startIdx = math.max(1, #dayKeys - 13)
        for i = startIdx, #dayKeys do
          local d = dayKeys[i]
          local dk = ent.l[d] ~= nil and d or tostring(d)
          local ms = tonumber(ent.l[dk])
          local av = (type(ent.a) == "table" and tonumber(ent.a[dk])) or 0
          if ms and ms > 0 then
            daysSeen = daysSeen + 1
            sumMin = sumMin + ms
            sumAvail = sumAvail + av
            if not minLo or ms < minLo then minLo = ms end
            if not minHi or ms > minHi then minHi = ms end
            if av > 0 then
              if not avLo or av < avLo then avLo = av end
              if not avHi or av > avHi then avHi = av end
            end
          end
        end
      end
    end
  end
  if not meanPrice and daysSeen > 0 then meanPrice = math.floor(sumMin / daysSeen + 0.5) end
  local avgAvail = daysSeen > 0 and (sumAvail / daysSeen) or 0
  local moved = daysSeen >= 2 and ((minLo and minHi and minLo ~= minHi) or (avLo and avHi and avLo ~= avHi))
  local saleRate
  if type(TSM_API) == "table" and type(TSM_API.GetCustomPriceValue) == "function" then
    local okT, sr = pcall(TSM_API.GetCustomPriceValue, "DBRegionSaleRate", "i:" .. key)
    if okT and type(sr) == "number" then saleRate = sr > 1 and (sr / 100) or sr end
  end
  return {
    age = age,
    daysSeen = daysSeen,
    avgAvail = avgAvail,
    meanPrice = meanPrice,
    moved = moved,
    saleRate = saleRate,
  }
end

local function scoreLiquidity(hist, classID, stackCount)
  local vel, isFast = itemVelocity(classID, stackCount)
  local mult = vel
  if hist.age then
    if hist.age == 1 then mult = mult * 0.85
    elseif hist.age >= 2 then mult = mult * 0.6 end
  end
  if hist.daysSeen > 0 then
    if hist.daysSeen >= 5 then mult = mult * 1.25
    elseif hist.daysSeen >= 3 then mult = mult * 1.0
    elseif hist.daysSeen == 2 then mult = mult * 0.75
    else mult = mult * 0.45 end

    if hist.avgAvail >= 20 then mult = mult * 1.35
    elseif hist.avgAvail >= 8 then mult = mult * 1.15
    elseif hist.avgAvail >= 3 then mult = mult * 0.9
    else mult = mult * 0.4 end

    if hist.daysSeen >= 2 then
      if hist.moved then mult = mult * 1.15
      elseif hist.avgAvail <= 2 then mult = mult * 0.35 end
    end
  end
  if hist.saleRate then
    mult = mult * math.min(1.6, math.max(0.2, hist.saleRate * 3))
  end
  local demand
  if hist.saleRate then
    demand = ("Sale rate %d%%"):format(math.floor(hist.saleRate * 100 + 0.5))
  elseif hist.daysSeen > 0 then
    local av = math.floor(hist.avgAvail + 0.5)
    local tier = (hist.avgAvail >= 12 and hist.daysSeen >= 3) and "High demand"
      or (hist.avgAvail >= 4 and "Active") or "Thin"
    demand = av > 0 and ("%s (~%d/day, %dd)"):format(tier, av, hist.daysSeen)
      or ("%s (%dd)"):format(tier, hist.daysSeen)
  else
    demand = isFast and "Fast mover" or (SLOW_CLASSES[classID] and "Slow gear" or "Active")
  end
  return mult, demand
end

local function matchProfCode(name)
  if type(name) ~= "string" or name == "" then return nil end
  if PROFIT_PROFS[name] then return PROFIT_PROFS[name] end
  local low = name:lower()
  if low:find("tailoring", 1, true) then return "T" end
  if low:find("engineering", 1, true) then return "E" end
  if ns.de and low:find("leatherworking", 1, true) then return "L" end -- priced as disenchants (Disenchant.lua)
  return nil
end

local function noteProfitDiag(msg)
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  if diag then diag.profit = tostring(msg):sub(1, 200) end
end

local function aucApi()
  local a = Auctionator and Auctionator.API and Auctionator.API.v1
  if type(a) == "table" and type(a.GetAuctionPriceByItemID) == "function" then return a end
end

-- Compact recipe cache ("outId:yield:matId x qty,..." joined by ";") + persisted itemNames map
-- so craft & reagent names survive /reload and fresh logins without re-opening profession tabs.
local memNames = {}
local MAX_SAVED_NAMES = 400
local countedNames, namesCount = nil, 0 -- how many entries me.itemNames has (counted once, then kept up to date)
local function rememberName(id, name)
  id = tonumber(id)
  if not id or type(name) ~= "string" or name == "" then return end
  if name:match("^Item %d+$") then return end
  memNames[id] = name
  if me then
    me.itemNames = me.itemNames or {}
    local names = me.itemNames
    local k = tostring(id)
    if names[k] ~= name then
      if countedNames ~= names then
        namesCount = 0
        for _ in pairs(names) do namesCount = namesCount + 1 end
        countedNames = names
      end
      if names[k] ~= nil then
        names[k] = name
      elseif namesCount < MAX_SAVED_NAMES then
        names[k] = name
        namesCount = namesCount + 1
      end
    end
  end
end

local function resolveItemName(id)
  id = tonumber(id)
  if not id then return nil end
  if memNames[id] then return memNames[id] end
  if me and type(me.itemNames) == "table" then
    local saved = me.itemNames[tostring(id)]
    if type(saved) == "string" and saved ~= "" then
      memNames[id] = saved
      return saved
    end
  end
  local liveName = itemNameById(id)
  if liveName and liveName ~= "" then
    rememberName(id, liveName)
    return liveName
  end
  return nil
end

local function encodeRecipes(list)
  local parts = {}
  for _, rec in ipairs(list) do
    local ms = {}
    for _, m in ipairs(rec.m) do ms[#ms + 1] = m[1] .. "x" .. m[2] end
    if #ms > 0 then parts[#parts + 1] = rec.o .. ":" .. (rec.y or 1) .. ":" .. table.concat(ms, ",") end
  end
  return table.concat(parts, ";")
end

local function decodeRecipes(raw)
  if type(raw) == "table" then return raw end
  if type(raw) ~= "string" or raw == "" then return {} end
  local out = {}
  for entry in raw:gmatch("[^;]+") do
    local o, y, mstr = entry:match("^(%d+):(%d+):(.+)$")
    o, y = tonumber(o), tonumber(y)
    if o and y and mstr then
      local mats = {}
      for mid, qty in mstr:gmatch("(%d+)x(%d+)") do
        mats[#mats + 1] = { tonumber(mid), tonumber(qty) }
      end
      if #mats > 0 then out[#out + 1] = { o = o, y = y, m = mats } end
    end
  end
  return out
end

local function mergedCheckRec(id)
  local R = ns.rules
  if not R then return nil end
  local mine = WarlockSixtyDB and WarlockSixtyDB.checks and WarlockSixtyDB.checks[id]
  local fb = type(ns.board) == "table" and type(ns.board.checks) == "table" and ns.board.checks[id] or nil
  local sb = type(WarlockSixtyBoard) == "table" and type(WarlockSixtyBoard.checks) == "table" and WarlockSixtyBoard.checks[id] or nil
  local phone = R.newest(fb, sb)
  return R.newest(mine, phone)
end

local function isProfitCheckedToday(id, t)
  local rec
  if ns.hunter and ns.hunter.own() then rec = ns.hunter.checks()[id] else rec = mergedCheckRec(id) end
  if not rec or rec.d ~= true then return false end
  local R = ns.rules
  local dayStartMs = (R and R.lastDaily(t) or (t - 86400)) * 1000
  return (rec.a or 0) >= dayStartMs
end

local function todayKey(t)
  t = t or now()
  if ns.rules and ns.rules.dailyKey then return ns.rules.dailyKey(t) end
  return tostring(math.floor(t / 86400))
end

local MAX_AH_DAYS = 30
local MAX_CHECKED_PROFITS = 15
local TOP_UNCHECKED_PROFITS = 10 -- the checklist shows 1-5 under Daily and 6-10 in the right column
local MAX_DAY_ITEMS = 25

local function recomputeDayTop(d)
  if type(d) ~= "table" or type(d.by) ~= "table" then return end
  local bestName, bestProfit = nil, nil
  local entries = {}
  for nm, val in pairs(d.by) do
    local p = tonumber(val) or 0
    if type(nm) == "string" and nm ~= "" then
      entries[#entries + 1] = { nm = nm, p = p }
      if bestProfit == nil or p > bestProfit or (p == bestProfit and nm < bestName) then
        bestName, bestProfit = nm, p
      end
    end
  end
  if #entries > MAX_DAY_ITEMS then
    table.sort(entries, function(a, b)
      if a.p ~= b.p then return a.p > b.p end
      return a.nm < b.nm
    end)
    local kept = {}
    for i = 1, MAX_DAY_ITEMS do kept[entries[i].nm] = entries[i].p end
    d.by = kept
  end
  if bestName and (bestProfit > 0 or (tonumber(d.n) or 0) > 0) then
    d.tn = bestName
    d.tp = bestProfit
  else
    d.tn, d.tp = nil, nil
  end
end

local function pruneAhDays()
  if not me or type(me.ahDays) ~= "table" then return end
  local keys = {}
  for k in pairs(me.ahDays) do keys[#keys + 1] = k end
  table.sort(keys)
  -- Keep compact per-item breakdown (d.by) only on the 2 most recent days for mail reconciliation;
  -- older days retain their computed top contributor (d.tn / d.tp) to stay well under the 60 KB sync cap.
  for i = 1, #keys - 2 do
    local d = me.ahDays[keys[i]]
    if type(d) == "table" and type(d.by) == "table" then
      recomputeDayTop(d)
      d.by = nil
    end
  end
  if #keys <= MAX_AH_DAYS then return end
  for i = 1, #keys - MAX_AH_DAYS do me.ahDays[keys[i]] = nil end
end

local function dayEntry(dayKey)
  me.ahDays = me.ahDays or {}
  local d = me.ahDays[dayKey]
  if type(d) ~= "table" then
    d = { s = 0, m = 0, n = 0 }
    me.ahDays[dayKey] = d
    pruneAhDays()
  end
  d.s = tonumber(d.s) or 0
  d.m = tonumber(d.m) or 0
  d.n = tonumber(d.n) or 0
  return d
end

-- bookedAs: the name a sale was booked under, when taking it back out (an item's resolved name can
-- change after booking, e.g. "Gnomish Alarm-O-Bot" -> its recipe's "Alarm-O-Bot").
local function addDayItemProfit(dayKey, itemId, itemName, profitDelta, bookedAs)
  if not me or not dayKey then return end
  local delta = math.floor((tonumber(profitDelta) or 0) + 0.5)
  local nm = (itemId and resolveItemName(itemId)) or itemName
  local old = me.ahDays and me.ahDays[dayKey]
  if bookedAs and type(old) == "table" and type(old.by) == "table" and old.by[bookedAs] ~= nil then nm = bookedAs end
  if type(nm) ~= "string" or nm == "" or nm == "?" then return end
  if itemId and not nm:match("^Item %d+$") then rememberName(itemId, nm) end
  local d = dayEntry(dayKey)
  d.by = type(d.by) == "table" and d.by or {}
  d.by[nm] = (tonumber(d.by[nm]) or 0) + delta
  recomputeDayTop(d)
end

local function itemMetricEntry(itemId, dayKey, name)
  if not me or not itemId then return nil end
  me.ahItems = me.ahItems or {}
  local k = tostring(itemId)
  local e = me.ahItems[k]
  if type(e) ~= "table" then
    e = { a = 0, s = 0, r = 0, c = 0, p = 0, uq = 0, ub = 0, cl = 0, cq = 0, d = dayKey, n = name }
    me.ahItems[k] = e
  end
  if e.d ~= dayKey then
    -- Preserve current active listings, min price & undercut flags across daily reset; reset today's sold/rev/cost counters.
    e.s, e.r, e.c, e.d = 0, 0, 0, dayKey
  end
  e.a = tonumber(e.a) or 0
  e.s = tonumber(e.s) or 0
  e.r = tonumber(e.r) or 0
  e.c = tonumber(e.c) or 0
  e.p = tonumber(e.p) or 0
  e.uq = tonumber(e.uq) or 0
  e.ub = tonumber(e.ub) or 0
  e.cl = tonumber(e.cl) or 0
  e.cq = tonumber(e.cq) or 0
  if type(name) == "string" and name ~= "" and not name:match("^Item %d+$") then e.n = name end
  return e
end

-- Surgically re-evaluate a single item's undercut flag after a post, cancel, expire, or price change,
-- using the competitor floor (e.cl / e.cq) saved from the latest Full Scan — never touching other items.
local function recheckItemUndercut(e, oldP)
  if type(e) ~= "table" then return end
  local active = tonumber(e.a) or 0
  local myP = tonumber(e.p) or 0
  if active <= 0 or myP <= 0 then
    e.uq, e.ub, e.cl, e.cq = 0, 0, 0, 0
    return
  end
  local compLow = tonumber(e.cl) or 0
  if compLow <= 0 and oldP and oldP > 0 and (tonumber(e.ub) or 0) > 0 and oldP > e.ub then
    compLow = oldP - e.ub
  end
  if (tonumber(e.cq) or 0) <= 0 and (tonumber(e.uq) or 0) > 0 then
    e.cq = e.uq
  end
  if compLow > 0 then
    e.cl = compLow
    if myP <= compLow then
      -- We undercut or matched the competitor: clear active undercut flag, but retain e.cl/e.cq
      -- in case this cheaper listing is later cancelled/sold leaving a higher listing active.
      e.uq, e.ub = 0, 0
    else
      e.ub = myP - compLow
      if (tonumber(e.uq) or 0) <= 0 and (tonumber(e.cq) or 0) > 0 then
        e.uq = e.cq
      end
    end
  end
end

local function pruneAhItems(dayKey)
  if not me or type(me.ahItems) ~= "table" then return end
  local keep = {}
  if type(me.profits) == "table" then
    for _, p in ipairs(me.profits) do
      if type(p) == "table" and p.itemId then keep[tostring(p.itemId)] = true end
    end
  end
  for k, e in pairs(me.ahItems) do
    if type(e) ~= "table" then
      me.ahItems[k] = nil
    else
      local isToday = e.d == dayKey
      local hasActive = (tonumber(e.a) or 0) > 0
      local hasTodaySales = isToday and ((tonumber(e.s) or 0) > 0 or (tonumber(e.r) or 0) > 0)
      if not keep[k] and not hasActive and not hasTodaySales then
        me.ahItems[k] = nil
      end
    end
  end
end

local function getItemAhMetrics(itemId, t)
  local dk = todayKey(t)
  local e = me and type(me.ahItems) == "table" and itemId and me.ahItems[tostring(itemId)] or nil
  if type(e) ~= "table" then
    return { active = 0, sold = 0, rev = 0, cost = 0, profit = 0, myPrice = 0, undercutQty = 0, undercutBy = 0 }
  end
  local active = tonumber(e.a) or 0
  local myPrice = tonumber(e.p) or 0
  local undercutQty = active > 0 and (tonumber(e.uq) or 0) or 0
  local undercutBy = active > 0 and (tonumber(e.ub) or 0) or 0
  if e.d ~= dk then
    return { active = active, sold = 0, rev = 0, cost = 0, profit = 0, myPrice = myPrice, undercutQty = undercutQty, undercutBy = undercutBy }
  end
  local sold = tonumber(e.s) or 0
  local rev = tonumber(e.r) or 0
  local cost = tonumber(e.c) or 0
  return { active = active, sold = sold, rev = rev, cost = cost, profit = rev - cost, myPrice = myPrice, undercutQty = undercutQty, undercutBy = undercutBy }
end

local function getUndercutItems()
  local out = {}
  if not me or type(me.ahItems) ~= "table" then return out end
  for k, e in pairs(me.ahItems) do
    if type(e) == "table" and (tonumber(e.a) or 0) > 0 and (tonumber(e.ub) or 0) > 0 then
      local id = tonumber(k)
      out[#out + 1] = {
        itemId = id,
        name = (type(e.n) == "string" and e.n ~= "") and e.n or resolveItemName(id) or ("Item " .. tostring(k)),
        active = tonumber(e.a) or 0,
        myPrice = tonumber(e.p) or 0,
        undercutQty = tonumber(e.uq) or 0,
        undercutBy = tonumber(e.ub) or 0,
      }
    end
  end
  table.sort(out, function(a, b)
    local impA = a.undercutBy * math.max(1, a.undercutQty)
    local impB = b.undercutBy * math.max(1, b.undercutQty)
    if impA ~= impB then return impA > impB end
    return a.name < b.name
  end)
  return out
end

local function formatUndercutShort(qty, byCopper)
  if not byCopper or byCopper <= 0 then return "" end
  if qty and qty > 0 then
    return ("%d %s (-%s)"):format(qty, qty == 1 and "item" or "items", fmtCopper(byCopper))
  end
  return ("-%s"):format(fmtCopper(byCopper))
end

local pendingUndercuts = nil
local scanOwnedAuctions -- forward declaration (defined in Personal AH ledger section)

local function noteUndercutDiag(msg)
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  if diag then diag.undercut = tostring(msg):sub(1, 200) end
end

local function announceUndercuts()
  local uList = getUndercutItems()
  if #uList == 0 then return end
  local parts = {}
  for i = 1, math.min(6, #uList) do
    local u = uList[i]
    local detail = (u.undercutQty and u.undercutQty > 0)
      and ("%d %s, -%s"):format(u.undercutQty, u.undercutQty == 1 and "item" or "items", fmtCopper(u.undercutBy))
      or ("-%s"):format(fmtCopper(u.undercutBy))
    parts[#parts + 1] = ("%s (%s)"):format(u.name, detail)
  end
  if #uList > 6 then parts[#parts + 1] = ("+%d more"):format(#uList - 6) end
  say("|cffff9933Undercut on " .. #uList .. " active auction" .. (#uList > 1 and "s" or "") .. ":|r " .. table.concat(parts, ", ") .. ".")
end

local function finalizeUndercuts(aucPriceFn, fromFullScan)
  if not me or type(me.ahItems) ~= "table" then pendingUndercuts = nil; return end
  local exact = pendingUndercuts and pendingUndercuts.byId or nil
  if not exact and not fromFullScan then return end
  local checked, flagged = 0, 0
  for k, e in pairs(me.ahItems) do
    if type(e) == "table" then
      local active = tonumber(e.a) or 0
      local myP = tonumber(e.p) or 0
      if active <= 0 or myP <= 0 then
        e.uq, e.ub, e.cl, e.cq = 0, 0, 0, 0
      else
        checked = checked + 1
        local id = tonumber(k)
        local u = exact and id and exact[id] or nil
        if u and u.qty > 0 and u.minPrice and u.minPrice < myP then
          e.uq = u.qty
          e.ub = myP - u.minPrice
          e.cl = u.minPrice
          e.cq = u.qty
          flagged = flagged + 1
        elseif exact and pendingUndercuts.complete then
          -- Complete replicate/list scan saw no competitor below our price.
          e.uq, e.ub, e.cl, e.cq = 0, 0, 0, 0
        elseif aucPriceFn and id then
          local mMin = aucPriceFn(id)
          if mMin and mMin > 0 and mMin < myP then
            e.uq = (u and u.qty > 0) and u.qty or 0
            e.ub = myP - mMin
            e.cl = mMin
            e.cq = e.uq
            flagged = flagged + 1
          else
            e.uq, e.ub, e.cl, e.cq = 0, 0, 0, 0
          end
        end
      end
    end
  end
  pendingUndercuts = nil
  noteUndercutDiag(("checked=%d undercut=%d src=%s"):format(checked, flagged, exact and "scan" or "db"))
end

-- A leatherworker's version: leather crafts to disenchant (Disenchant.lua has the maths). Saves
-- me.dePicks (what the checklist shows) and me.deNote (the line above them).
function ns.recalcDisenchants(api, aucPrice, vendPrice, announce, tries)
  local cache = type(me.recipes) == "table" and me.recipes or {}
  local known, unknown = decodeRecipes(cache.L), decodeRecipes(cache.LN)
  if #known + #unknown == 0 then
    me.dePicks, me.deNote = nil, "Open Leatherworking once so your recipes can be read, then run an Auctionator Full Scan."
    noteProfitDiag("L=0 (open Leatherworking once)")
    if announce then say(me.deNote) end
    return false
  end
  local get = (C_Item and C_Item.GetItemInfo) or GetItemInfo
  local hists = {}
  local function hist(id) hists[id] = hists[id] or readMarketHistory(api, id); return hists[id] end
  local res = ns.de.rank(known, unknown, {
    name = function(id) return resolveItemName(id) end,
    info = function(id)
      local ok, _, _, quality, ilvl, _, _, _, _, _, _, _, class = pcall(get, id)
      if not ok or not quality then
        if C_Item and C_Item.RequestLoadItemDataByID then pcall(C_Item.RequestLoadItemDataByID, id) end
        return nil
      end
      return quality, ilvl, class
    end,
    price = function(id)
      local a, v = aucPrice(id), vendPrice(id)
      if a and (not v or a < v) then return a, false end
      return v, v ~= nil
    end,
    -- a price that spiked today counts for at most 115% of its recent average
    sell = function(id)
      local p = aucPrice(id)
      local h = p and hist(id)
      if h and h.age and h.age > 3 then return nil end
      return p and h.meanPrice and h.daysSeen >= 2 and math.min(p, math.floor(h.meanPrice * 1.15 + 0.5)) or p
    end,
    demand = function(id) return (select(2, scoreLiquidity(hist(id), 7, 20))) end,
  })
  local again = res.why.info > 0 and tries < 3 and C_Timer and C_Timer.After
  if again then -- the game is still fetching some items: once more in a moment, with the same prices
    C_Timer.After(3, function()
      pcall(ns.recalcDisenchants, api, aucPrice, vendPrice, announce, tries + 1)
      if ns.checklist and ns.checklist.reload then ns.checklist.reload() end
    end)
  end
  me.dePicks = {}
  for _, l in ipairs({ res.picks, res.learn }) do
    for _, p in ipairs(l) do
      me.dePicks[#me.dePicks + 1] = p
      memNames[p.main] = memNames[p.main] or ns.de.NAMES[p.main] -- so its sale is recognised by name
    end
  end
  me.profitsAt = now()
  local n, names = ns.de.BATCH, {}
  if #res.picks == 0 then
    me.deNote = res.priced == 0 and "None of your leather crafts could be priced: the last scan had no price for their materials or shards."
      or ("None of the %d crafts priced makes a profit right now. Closest: %s (%s for %d)."):format(res.priced, res.best.name, fmtCopper(res.best.profit), n)
  else
    local cost, profit = 0, 0
    for _, p in ipairs(res.mix) do cost, profit = cost + p.cost, profit + p.profit; names[#names + 1] = ("%s (+%s)"):format(p.name, fmtCopper(p.profit)) end
    me.deNote = ("|cffffd100Best mix|r, %d of each: %s. Spend %s, make |cff7ee35f+%s|r."):format(n, table.concat(names, ", "), fmtCopper(cost), fmtCopper(profit))
  end
  noteProfitDiag(("disenchants: L=%d LN=%d priced=%d profit=%d learn=%d; no price for mats=%d shards=%d, unknown items=%d, can't disenchant=%d"):format(
    #known, #unknown, res.priced, #res.picks, #res.learn, res.why.mats, res.why.shard, res.why.info, res.why.kind))
  if announce and not again then say("Craft and disenchant: " .. me.deNote) end
  return #me.dePicks > 0
end

local function recalcProfits(announce, fromFullScan)
  if not me then return false end
  local t = now()
  -- Only re-read Blizzard's owned auction buffer when AH is actually open and has loaded;
  -- outside the AH Blizzard returns 0, which must never wipe saved active/undercut data.
  if scanOwnedAuctions then pcall(scanOwnedAuctions, false) end
  local cache = me.recipes
  local listT = type(cache) == "table" and decodeRecipes(cache.T) or {}
  local listE = type(cache) == "table" and decodeRecipes(cache.E) or {}
  local tN, eN = #listT, #listE
  local api = aucApi()
  if not api then
    noteProfitDiag(("T=%d E=%d auc=missing"):format(tN, eN))
    if announce and ns.hunter and ns.hunter.prof.leather() then say("Craft prices come from Auctionator, which isn't loaded.") end
    return false
  end
  local function aucPrice(id)
    local ok, p = pcall(api.GetAuctionPriceByItemID, "WarlockSixty", id)
    return (ok and type(p) == "number" and p > 0) and p or nil
  end
  local function vendPrice(id)
    if type(api.GetVendorPriceByItemID) ~= "function" then return nil end
    local ok, p = pcall(api.GetVendorPriceByItemID, "WarlockSixty", id)
    return (ok and type(p) == "number" and p > 0) and p or nil
  end
  local leather, found = ns.hunter ~= nil and ns.hunter.prof.leather(), false
  if leather then
    if ns.de then found = ns.recalcDisenchants(api, aucPrice, vendPrice, announce, 0)
    else -- WoW only notices a new addon file when it starts, not on /reload
      me.deNote = "Quit WoW and start it again once: this update added a file that /reload doesn't load."
      if announce then say(me.deNote) end
    end
  end
  if leather and tN + eN == 0 then
    finalizeUndercuts(aucPrice, fromFullScan)
    if announce then announceUndercuts() end
    if ns.checklist and ns.checklist.reload then ns.checklist.reload() end
    if ns.changed then ns.changed() end
    return found
  end
  if tN + eN == 0 then
    noteProfitDiag("T=0 E=0 (open Tailoring & Engineering once)")
    finalizeUndercuts(aucPrice, fromFullScan)
    if announce then
      -- (an alt with neither profession has nothing to open)
      local own = ns.hunter and ns.hunter.own()
      if not own or select(3, ns.hunter.prof.rank("Tailoring")) or select(3, ns.hunter.prof.rank("Engineering")) then
        say("Full scan complete, but no Tailoring/Engineering recipes are cached yet — open Tailoring and Engineering once, then run /w60 profit.")
      end
      announceUndercuts()
    end
    if ns.changed then ns.changed() end
    return false
  end

  local ranked, sellHits, matMiss, skippedExcl, skippedStale = {}, 0, 0, 0, 0
  for _, pair in ipairs({ { "T", listT }, { "E", listE } }) do
    local profCode, list = pair[1], pair[2]
    for _, rec in ipairs(list) do
      local recName = type(rec) == "table" and (rec.n or resolveItemName(rec.o)) or nil
      local bindType, classID, stackCount
      if type(rec) == "table" and rec.o then bindType, classID, stackCount = itemMeta(rec.o) end
      if type(rec) == "table" and rec.o and type(rec.m) == "table" and #rec.m > 0 then
        if bindType == 1 or isExcludedCraft(rec.o, recName) then
          skippedExcl = skippedExcl + 1
        else
          local sellUnit = aucPrice(rec.o)
          if sellUnit then
            local hist = readMarketHistory(api, rec.o)
            if (hist.age and hist.age > 3) or (hist.saleRate and hist.saleRate < 0.05) then
              skippedStale = skippedStale + 1
            else
              sellHits = sellHits + 1
              -- Cap single-scan price spikes to 115% of recent mean so overpriced bait listings don't hijack the top 10.
              local effSell = (hist.meanPrice and hist.daysSeen >= 2)
                and math.min(sellUnit, math.floor(hist.meanPrice * 1.15 + 0.5))
                or sellUnit
              local yield = math.max(1, tonumber(rec.y) or 1)
              local revenue = math.floor(effSell * yield * 0.95) -- after 5% AH cut
              local cost, okMats = 0, true
              local ahNames, matLines, ahIdx, ahQty = {}, {}, {}, {}
              for _, mat in ipairs(rec.m) do
                local mid, qty = tonumber(mat[1]), math.max(1, tonumber(mat[2]) or 1)
                local ahP, vP = mid and aucPrice(mid) or nil, mid and vendPrice(mid) or nil
                local unit = (ahP and vP) and math.min(ahP, vP) or (ahP or vP)
                if not unit then okMats = false; matMiss = matMiss + 1; break end
                cost = cost + unit * qty
                local mName = mat[3] or resolveItemName(mid)
                if mName and mName ~= "" then
                  matLines[#matLines + 1] = mName .. " x" .. qty
                  -- Only add AH-sourced components to the AH shopping list (skip purely vendor mats when cheaper at vendor).
                  if not vP or (ahP and ahP <= vP) then
                    if not ahIdx[mName] then
                      ahIdx[mName] = #ahNames + 1
                      ahNames[ahIdx[mName]] = mName
                      ahQty[mName] = qty
                    else
                      ahQty[mName] = ahQty[mName] + qty
                    end
                  end
                end
              end
              local netProfit = revenue - cost
              if okMats and netProfit > 0 then
                if #ahNames == 0 then
                  for _, mat in ipairs(rec.m) do
                    local qty = math.max(1, tonumber(mat[2]) or 1)
                    local mName = mat[3] or resolveItemName(tonumber(mat[1]))
                    if mName and mName ~= "" then
                      if not ahIdx[mName] then
                        ahIdx[mName] = #ahNames + 1
                        ahNames[ahIdx[mName]] = mName
                        ahQty[mName] = qty
                      else
                        ahQty[mName] = ahQty[mName] + qty
                      end
                    end
                  end
                end
                -- The count to buy for each search (Shopping.lua makes them exact-name searches for
                -- that many, e.g. Mithril Casing x2).
                local ahQ = {}
                for idx, mName in ipairs(ahNames) do ahQ[idx] = ahQty[mName] or 1 end
                local liq, demand = scoreLiquidity(hist, classID, stackCount)
                ranked[#ranked + 1] = {
                  id = "profit-" .. tostring(rec.o),
                  itemId = rec.o,
                  yield = yield,
                  name = recName or ("Item " .. rec.o),
                  prof = PROF_LABELS[profCode] or profCode,
                  profit = netProfit,
                  sell = effSell * yield,
                  cost = cost,
                  score = math.floor(netProfit * liq + 0.5),
                  demand = demand,
                  ah = ahNames,
                  ahq = ahQ,
                  mats = matLines,
                }
              end
            end
          end
        end
      end
    end
  end

  table.sort(ranked, function(a, b)
    if a.score ~= b.score then return a.score > b.score end
    if a.profit ~= b.profit then return a.profit > b.profit end
    return a.name < b.name
  end)

  local rankedById, rankedByItem = {}, {}
  for _, r in ipairs(ranked) do
    rankedById[r.id] = r
    if r.itemId then rankedByItem[r.itemId] = r end
  end

  -- Preserve items manually checked today and exclude them from the unchecked slots on a new scan.
  local checkedList, excludedIds, excludedItems, excludedNames = {}, {}, {}, {}
  local function addChecked(entry)
    if #checkedList >= MAX_CHECKED_PROFITS then return end
    if entry.id and excludedIds[entry.id] then return end
    if entry.itemId and excludedItems[entry.itemId] then return end
    local fresh = (entry.itemId and rankedByItem[entry.itemId]) or (entry.id and rankedById[entry.id])
    local kept = {}
    local src = fresh or entry
    for k, v in pairs(src) do if k ~= "score" then kept[k] = v end end
    kept.id = entry.id or src.id
    checkedList[#checkedList + 1] = kept
    if kept.id then excludedIds[kept.id] = true end
    if kept.itemId then excludedItems[kept.itemId] = true end
    if type(kept.name) == "string" and kept.name ~= "" then excludedNames[kept.name] = true end
  end

  if type(me.profits) == "table" then
    for _, prev in ipairs(me.profits) do
      if type(prev) == "table" and prev.id and isProfitCheckedToday(prev.id, t) then
        addChecked(prev)
      end
    end
  end
  for _, r in ipairs(ranked) do
    if isProfitCheckedToday(r.id, t) then
      addChecked(r)
    end
  end

  -- Fill up to TOP_UNCHECKED_PROFITS unchecked items from the ranked pool, skipping every manually checked item today.
  local out, names = {}, {}
  local uncheckedCount = 0
  for _, r in ipairs(ranked) do
    if uncheckedCount >= TOP_UNCHECKED_PROFITS then break end
    if not excludedIds[r.id] and not (r.itemId and excludedItems[r.itemId]) and not (r.name and excludedNames[r.name]) then
      r.score = nil -- keep SavedVariables compact
      uncheckedCount = uncheckedCount + 1
      out[#out + 1] = r
      names[#names + 1] = r.name .. " (+" .. fmtCopper(r.profit) .. ")"
    end
  end
  for _, c in ipairs(checkedList) do
    out[#out + 1] = c
  end

  me.profits = out
  me.profitsAt = t
  finalizeUndercuts(aucPrice, fromFullScan)
  pruneAhItems(todayKey(t))
  noteProfitDiag(("T=%d E=%d sell=%d excl=%d stale=%d matMiss=%d prof=%d top=%d checked=%d"):format(
    tN, eN, sellHits, skippedExcl, skippedStale, matMiss, #ranked, uncheckedCount, #checkedList))
  if announce then
    if uncheckedCount > 0 then
      local extra = #checkedList > 0 and (" (" .. #checkedList .. " checked excluded)") or ""
      say("Full scan top " .. uncheckedCount .. " craft profits: " .. table.concat(names, ", ") .. "." .. extra)
    elseif #checkedList > 0 then
      say(("Full scan complete: all %d profitable craft(s) found are already checked today."):format(#checkedList))
    end
    announceUndercuts()
  end
  if ns.checklist and ns.checklist.reload then ns.checklist.reload() end
  if ns.changed then ns.changed() end
  return found or #out > 0
end

local function isBasicReagentSlot(slot)
  if type(slot) ~= "table" then return false end
  if slot.required == false then return false end
  if slot.reagentType ~= nil then
    local basic = Enum and Enum.CraftingReagentType and Enum.CraftingReagentType.Basic
    if basic ~= nil then
      if slot.reagentType ~= basic then return false end
    elseif slot.reagentType ~= 1 then
      return false
    end
  end
  return true
end

local function detectOpenProfCode()
  if C_TradeSkillUI then
    if C_TradeSkillUI.GetBaseProfessionInfo then
      local ok, info = pcall(C_TradeSkillUI.GetBaseProfessionInfo)
      if ok and type(info) == "table" then
        local c = matchProfCode(info.professionName) or matchProfCode(info.parentProfessionName)
        if c then return c, "C_TradeSkillUI" end
      end
    end
    if C_TradeSkillUI.GetChildProfessionInfo then
      local ok, info = pcall(C_TradeSkillUI.GetChildProfessionInfo)
      if ok and type(info) == "table" then
        local c = matchProfCode(info.parentProfessionName) or matchProfCode(info.professionName)
        if c then return c, "C_TradeSkillUI" end
      end
    end
    if C_TradeSkillUI.GetTradeSkillLine then
      local ok, _, name = pcall(C_TradeSkillUI.GetTradeSkillLine)
      if ok then
        local c = matchProfCode(name)
        if c then return c, "C_TradeSkillUI" end
      end
    end
  end
  if GetTradeSkillLine then
    local ok, name = pcall(GetTradeSkillLine)
    if ok then
      local c = matchProfCode(name)
      if c then return c, "Classic" end
    end
  end
  return nil, nil
end

-- Leatherworking keeps only armour and weapons (they can be disenchanted), soulbound ones too.
function ns.canDisenchant(id)
  local get = (C_Item and C_Item.GetItemInfoInstant) or GetItemInfoInstant
  if not get then return true end
  local ok, _, _, _, _, _, class = pcall(get, id)
  return not ok or class == nil or class == 2 or class == 4
end

-- The recipes to keep, and (Leatherworking) those on Disenchant.lua's list that aren't learned yet.
local function scanModernRecipes(code)
  if not (C_TradeSkillUI and C_TradeSkillUI.GetAllRecipeIDs) then return nil end
  local okIds, ids = pcall(C_TradeSkillUI.GetAllRecipeIDs)
  if not okIds or type(ids) ~= "table" or #ids == 0 then return nil end

  local list, unlearned = {}, {}
  for _, rid in ipairs(ids) do
    if #list >= MAX_CACHED_RECIPES then break end
    local info
    if C_TradeSkillUI.GetRecipeInfo then
      local okI, r = pcall(C_TradeSkillUI.GetRecipeInfo, rid)
      if okI and type(r) == "table" then info = r end
    end
    local learned = not info or info.learned == true
    if learned or (code == "L" and ns.de.shardOf(info.name)) then
      local outId, rName, yield, mats = nil, info and info.name or nil, 1, {}
      if C_TradeSkillUI.GetRecipeSchematic then
        local okS, schem = pcall(C_TradeSkillUI.GetRecipeSchematic, rid, false)
        if okS and type(schem) == "table" then
          outId = tonumber(schem.outputItemID) or nil
          if type(schem.name) == "string" and schem.name ~= "" then rName = schem.name end
          local lo = tonumber(schem.quantityMin) or 1
          local hi = tonumber(schem.quantityMax) or lo
          yield = math.max(1, math.floor((lo + hi) / 2))
          if type(schem.reagentSlotSchematics) == "table" then
            for _, slot in ipairs(schem.reagentSlotSchematics) do
              if isBasicReagentSlot(slot) and type(slot.reagents) == "table" then
                local mid
                for _, rg in ipairs(slot.reagents) do
                  if type(rg) == "table" and tonumber(rg.itemID) then mid = tonumber(rg.itemID); break end
                end
                local qty = tonumber(slot.quantityRequired) or 1
                if mid and qty > 0 then
                  local mn = itemNameById(mid)
                  rememberName(mid, mn)
                  mats[#mats + 1] = { mid, qty }
                end
              end
            end
          end
        end
      end
      if not outId and C_TradeSkillUI.GetRecipeOutputItemData then
        local okO, od = pcall(C_TradeSkillUI.GetRecipeOutputItemData, rid)
        if okO and type(od) == "table" then
          outId = tonumber(od.itemID) or itemIdFromLink(od.hyperlink)
        end
      end
      if not outId and C_TradeSkillUI.GetRecipeItemLink then
        local okLk, lk = pcall(C_TradeSkillUI.GetRecipeItemLink, rid)
        if okLk then outId = itemIdFromLink(lk) end
      end
      if #mats == 0 and C_TradeSkillUI.GetRecipeNumReagents and C_TradeSkillUI.GetRecipeReagentInfo then
        local okR, numR = pcall(C_TradeSkillUI.GetRecipeNumReagents, rid)
        if okR and type(numR) == "number" and numR > 0 then
          for r = 1, numR do
            local okRI, mName, _, mQty = pcall(C_TradeSkillUI.GetRecipeReagentInfo, rid, r)
            local mid
            if C_TradeSkillUI.GetRecipeReagentItemLink then
              local okRL, mLink = pcall(C_TradeSkillUI.GetRecipeReagentItemLink, rid, r)
              if okRL then mid = itemIdFromLink(mLink) end
            end
            if okRI and mid and tonumber(mQty) and tonumber(mQty) > 0 then
              rememberName(mid, mName)
              mats[#mats + 1] = { mid, tonumber(mQty) }
            end
          end
        end
      end
      local longCd = false
      if C_TradeSkillUI.GetRecipeCooldown then
        local okCd, cd = pcall(C_TradeSkillUI.GetRecipeCooldown, rid)
        cd = okCd and plainNum(cd)
        if cd and cd > 3600 then longCd = true end
      end
      local keep = outId and #mats > 0 and not longCd
      if code == "L" then keep = keep and ns.canDisenchant(outId)
      else keep = keep and itemBindType(outId) ~= 1 and not isExcludedCraft(outId, rName or itemNameById(outId)) end
      if keep then
        rememberName(outId, rName or itemNameById(outId))
        local into = learned and list or unlearned
        into[#into + 1] = { o = outId, y = yield, m = mats }
      end
    end
  end
  return list, unlearned
end

local function scanClassicRecipes(code)
  if not (GetNumTradeSkills and GetTradeSkillInfo) then return nil end
  local okN, n = pcall(GetNumTradeSkills)
  if not okN or type(n) ~= "number" or n <= 0 then return nil end

  local list = {}
  for i = 1, n do
    if #list >= MAX_CACHED_RECIPES then break end
    local okI, rName, kind = pcall(GetTradeSkillInfo, i)
    if okI and kind ~= "header" and type(rName) == "string" and rName ~= "" then
      local okLk, outLink = pcall(GetTradeSkillItemLink, i)
      local outId = okLk and itemIdFromLink(outLink) or nil
      -- Skip BoP crafts (bindType == 1) and excluded crafts (Mooncloth, Dimensional Transporters).
      if outId and (code == "L" and ns.canDisenchant(outId) or code ~= "L" and itemBindType(outId) ~= 1 and not isExcludedCraft(outId, rName)) then
        local yield = 1
        if GetTradeSkillNumMade then
          local okM, lo, hi = pcall(GetTradeSkillNumMade, i)
          if okM and tonumber(lo) then
            yield = math.max(1, math.floor(((tonumber(lo) or 1) + (tonumber(hi) or tonumber(lo) or 1)) / 2))
          end
        end
        local mats = {}
        local okR, numR = pcall(GetTradeSkillNumReagents, i)
        if okR and type(numR) == "number" and numR > 0 then
          for r = 1, numR do
            local okRI, mName, _, mQty = pcall(GetTradeSkillReagentInfo, i, r)
            local okRL, mLink = pcall(GetTradeSkillReagentItemLink, i, r)
            local mid = okRL and itemIdFromLink(mLink) or nil
            if okRI and mid and tonumber(mQty) and tonumber(mQty) > 0 then
              rememberName(mid, mName)
              mats[#mats + 1] = { mid, tonumber(mQty) }
            end
          end
        end
        if #mats > 0 then
          rememberName(outId, rName)
          list[#list + 1] = { o = outId, y = yield, m = mats }
        end
      end
    end
  end
  return list
end

local function scanTradeSkillRecipes()
  if not me then return end
  local code = detectOpenProfCode()
  if not code then return end
  local list, unlearned = scanModernRecipes(code)
  if not list or #list == 0 then list = scanClassicRecipes(code) end
  if code == "L" and unlearned then
    me.recipes = me.recipes or {}
    me.recipes.LN = encodeRecipes(unlearned)
  end
  if list and #list > 0 then
    me.recipes = me.recipes or {}
    me.recipes[code] = encodeRecipes(list)
  end
end

-- Opening a profession scans its recipes straight away; the update events that follow (they fire
-- repeatedly while the list loads and after every craft) share one rescan 0.2 seconds later.
local scanQueuedAt = nil -- GetTime() when the rescan was queued; forgotten after 2s just in case
local function onTradeSkillEvent(opened)
  if opened or not (C_Timer and C_Timer.After) then
    checkMooncloth()
    scanTradeSkillRecipes()
  end
  local gt = (GetTime and GetTime()) or 0
  if (not scanQueuedAt or gt - scanQueuedAt > 2) and C_Timer and C_Timer.After then
    scanQueuedAt = gt
    C_Timer.After(0.2, function()
      scanQueuedAt = nil
      pcall(checkMooncloth)
      pcall(scanTradeSkillRecipes)
    end)
  end
end

-- ---------- Full-Scan-only profit trigger (never recalculates on normal AH browsing/opening) ----------
local aucRegistered, aucBusHooked, aucReplicateHooked, aucLegacyHooked, aucMixinHooked, aucFrameRefHooked, aucProcessHooked = false, false, false, false, false, false, false
local fullScanArmed, fullScanArmedAt, fullScanSource = false, 0, ""
local fullScanToken, lastFullScanRun = 0, 0
local lastSeenAucScanTime = nil
local FULL_SCAN_TTL = 300 -- seconds max between Full Scan start and 100% completion
local FULL_SCAN_MIN_KEYS = 60 -- a real Full Scan processes 100s-1000s of items; browsing/shopping processes 1-25
local scanUndercutsFromPriceMap -- forward declaration

local function noteFullScanDiag(msg)
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  if diag then diag.fullScan = tostring(msg):sub(1, 200) end
end

local function armFullScan(source)
  fullScanArmed = true
  fullScanArmedAt = now()
  fullScanSource = source or "fullscan"
  noteFullScanDiag("armed:" .. fullScanSource)
end

local function disarmFullScan(reason)
  fullScanArmed = false
  if reason then noteFullScanDiag("disarmed:" .. reason) end
end

-- Coalesce multi-chunk Full Scan updates with a settling timer token so recalcProfits runs ONCE at 100%.
local function scheduleFullScanRecalc(trigger, delaySec)
  local t = now()
  if lastFullScanRun > 0 and (t - lastFullScanRun) < 5 then
    fullScanArmed = false
    return
  end
  fullScanToken = fullScanToken + 1
  local tok = fullScanToken
  local function run()
    if tok ~= fullScanToken then return end
    fullScanArmed = false
    lastFullScanRun = now()
    if type(AUCTIONATOR_LAST_SCAN_TIME) == "number" then lastSeenAucScanTime = AUCTIONATOR_LAST_SCAN_TIME end
    noteFullScanDiag(("ran via %s (%s)"):format(trigger or "?", fullScanSource ~= "" and fullScanSource or "direct"))
    pcall(recalcProfits, true, true)
  end
  if C_Timer and C_Timer.After then
    C_Timer.After(delaySec or 1.2, run)
  else
    run()
  end
end

local function hookAuctionator()
  if lastSeenAucScanTime == nil and type(AUCTIONATOR_LAST_SCAN_TIME) == "number" then
    lastSeenAucScanTime = AUCTIONATOR_LAST_SCAN_TIME
  end

  -- 1. Hook WoW's full-scan APIs & Auctionator's FullScan frame mixin so we know when Full Scan starts.
  if not aucReplicateHooked and hooksecurefunc and C_AuctionHouse and type(C_AuctionHouse.ReplicateItems) == "function" then
    aucReplicateHooked = true
    pcall(hooksecurefunc, C_AuctionHouse, "ReplicateItems", function() armFullScan("ReplicateItems") end)
  end
  if not aucLegacyHooked and hooksecurefunc and type(QueryAuctionItems) == "function" then
    aucLegacyHooked = true
    pcall(hooksecurefunc, "QueryAuctionItems", function(_, _, _, _, _, _, getAll)
      if getAll then armFullScan("QueryAuctionItems.getAll") end
    end)
  end
  if not aucMixinHooked and hooksecurefunc then
    if type(AuctionatorFullScanFrameMixin) == "table" and type(AuctionatorFullScanFrameMixin.InitiateScan) == "function" then
      aucMixinHooked = true
      pcall(hooksecurefunc, AuctionatorFullScanFrameMixin, "InitiateScan", function() armFullScan("FullScanFrameMixin") end)
    elseif type(AuctionatorFullScanMixin) == "table" and type(AuctionatorFullScanMixin.InitiateScan) == "function" then
      aucMixinHooked = true
      pcall(hooksecurefunc, AuctionatorFullScanMixin, "InitiateScan", function() armFullScan("FullScanMixin") end)
    end
  end
  if not aucFrameRefHooked and hooksecurefunc and type(Auctionator) == "table"
    and type(Auctionator.State) == "table" and type(Auctionator.State.FullScanFrameRef) == "table"
    and type(Auctionator.State.FullScanFrameRef.InitiateScan) == "function" then
    aucFrameRefHooked = true
    pcall(hooksecurefunc, Auctionator.State.FullScanFrameRef, "InitiateScan", function() armFullScan("FullScanFrameRef") end)
  end

  -- 2. Hook Auctionator.Database.ProcessScan(self, priceInfo):
  --    Catches EVERY Full Scan flavor (Replicate, Classic getAll, OR paginated 0%->100% Full Scan)
  --    while ignoring browsing/shopping/selling (which only pass 1-25 items), AND extracts exact undercut counts!
  if not aucProcessHooked and hooksecurefunc and type(Auctionator) == "table"
    and type(Auctionator.Database) == "table" and type(Auctionator.Database.ProcessScan) == "function" then
    aucProcessHooked = true
    pcall(hooksecurefunc, Auctionator.Database, "ProcessScan", function(_, priceInfo)
      if type(priceInfo) ~= "table" then return end
      local keyCount = 0
      for _ in pairs(priceInfo) do
        keyCount = keyCount + 1
        if keyCount >= FULL_SCAN_MIN_KEYS then break end
      end
      local isLargeScan = keyCount >= FULL_SCAN_MIN_KEYS
      local isArmed = fullScanArmed and (now() - fullScanArmedAt) <= FULL_SCAN_TTL
      if not isLargeScan and not isArmed then return end
      if isLargeScan then
        armFullScan("ProcessScan")
      end
      if scanUndercutsFromPriceMap then pcall(scanUndercutsFromPriceMap, priceInfo, isLargeScan) end
      scheduleFullScanRecalc("ProcessScan", 1.5)
    end)
  end

  -- 3. Listen to Auctionator's EventBus FullScan events when available.
  if not aucBusHooked and type(Auctionator) == "table"
    and type(Auctionator.EventBus) == "table" and type(Auctionator.EventBus.Register) == "function"
    and type(Auctionator.FullScan) == "table" and type(Auctionator.FullScan.Events) == "table" then
    local evs = Auctionator.FullScan.Events
    local listen = {}
    if evs.ScanStart then listen[#listen + 1] = evs.ScanStart end
    if evs.ScanComplete then listen[#listen + 1] = evs.ScanComplete end
    if evs.ScanFailed then listen[#listen + 1] = evs.ScanFailed end
    if evs.ScanAborted then listen[#listen + 1] = evs.ScanAborted end
    if #listen > 0 then
      local listener = {
        ReceiveEvent = function(_, eventName)
          if eventName == evs.ScanStart then
            armFullScan("EventBus.ScanStart")
          elseif eventName == evs.ScanComplete then
            scheduleFullScanRecalc("EventBus.ScanComplete", 0.6)
          elseif eventName == evs.ScanFailed or eventName == evs.ScanAborted then
            disarmFullScan("failed")
          end
        end,
      }
      local okB = pcall(Auctionator.EventBus.Register, Auctionator.EventBus, listener, listen)
      if okB then aucBusHooked = true end
    end
  end

  -- 4. Gate Auctionator's RegisterForDBUpdate so browsing/shopping/selling never triggers a recalc.
  if aucRegistered then return end
  local api = aucApi()
  if not api or type(api.RegisterForDBUpdate) ~= "function" then return end
  local ok = pcall(api.RegisterForDBUpdate, "WarlockSixty", function()
    -- AUCTIONATOR_LAST_SCAN_TIME only advances when a Full Scan completes (never on browsing/shopping).
    local scanTimeChanged = type(AUCTIONATOR_LAST_SCAN_TIME) == "number"
      and (lastSeenAucScanTime == nil or AUCTIONATOR_LAST_SCAN_TIME > lastSeenAucScanTime)
    if scanTimeChanged then
      lastSeenAucScanTime = AUCTIONATOR_LAST_SCAN_TIME
      armFullScan("LastScanTime")
    end
    if not fullScanArmed then return end
    if (now() - fullScanArmedAt) > FULL_SCAN_TTL then
      disarmFullScan("timeout")
      return
    end
    scheduleFullScanRecalc(scanTimeChanged and "DBUpdate+ScanTime" or "DBUpdate", 1.2)
  end)
  if ok then aucRegistered = true end
end

-- ---------- Personal AH ledger: active auctions, daily sales, spend, revenue & profit ----------
local atAH, atMerchant = false, false
local ownedLoadedThisVisit = false
local ownedByAuctionId = {}
local ownedMapLoaded = false
local lastMoney = nil
local lastOwnedQueryAt = 0
local postedBuyout = {}
local pendingPosts = {}
local pendingCancels = {}
local seenAuctionCreatedEvent = false
local seenAuctionCanceledEvent = false
local lastAhBuy = nil
local pendingVendorBuy = nil
local inboxCache = {}
local ledgerHooksDone = false

local function escapeLuaPattern(s)
  return tostring(s):gsub("([%^%$%(%)%%%.%[%]%*%+%-%?])", "%%%1")
end

local function buildSystemPattern(globalStr, fallback)
  local raw = (type(globalStr) == "string" and globalStr ~= "") and globalStr or fallback
  return "^" .. escapeLuaPattern(raw):gsub("%%%%s", "(.+)") .. "$"
end
local AUCTION_SOLD_PAT = buildSystemPattern(ERR_AUCTION_SOLD_S, "A buyer has been found for your auction of %s.")
local AUCTION_EXPIRED_PAT = buildSystemPattern(ERR_AUCTION_EXPIRED_S, "Your auction of %s has expired.")
local AUCTION_STARTED_STR = (type(ERR_AUCTION_STARTED) == "string" and ERR_AUCTION_STARTED ~= "") and ERR_AUCTION_STARTED or "Auction created."
local AUCTION_REMOVED_STR = (type(ERR_AUCTION_REMOVED) == "string" and ERR_AUCTION_REMOVED ~= "") and ERR_AUCTION_REMOVED or "Auction cancelled."

local function parseSystemItemName(raw)
  if type(raw) ~= "string" or raw == "" then return nil, 1 end
  local s = raw:match("^%s*(.-)%s*$")
  local qty = 1
  local base, n = s:match("^(.-)%s*%((%d+)%)$")
  if not base then base, n = s:match("^(.-)%s*[x×](%d+)$") end
  if base and tonumber(n) and tonumber(n) > 0 then
    s = base:match("^%s*(.-)%s*$")
    qty = tonumber(n)
  end
  local unbr = s:match("^%[(.-)%]$")
  if unbr and unbr ~= "" then s = unbr end
  return s, qty
end

local function isAhOpen()
  if not atAH then return false end
  if AuctionHouseFrame and AuctionHouseFrame.IsShown then
    return AuctionHouseFrame:IsShown() and true or false
  end
  if AuctionFrame and AuctionFrame.IsShown then
    return AuctionFrame:IsShown() and true or false
  end
  return true
end

local function isKnownReagent(itemId)
  if not itemId then return false end
  if me and type(me.recipes) == "table" then
    for _, code in ipairs({ "T", "E", "L" }) do
      for _, rec in ipairs(decodeRecipes(me.recipes[code])) do
        for _, m in ipairs(rec.m or {}) do
          if tonumber(m[1]) == itemId then return true end
        end
      end
    end
  end
  local _, classID = itemMeta(itemId)
  return classID == 7 -- Trade Goods (cloth, thread, bars, powder, vials, flux, etc.)
end

local function recordPaidMat(itemId, spentCopper, qty)
  if not me or not itemId or not spentCopper or spentCopper <= 0 then return end
  qty = math.max(1, tonumber(qty) or 1)
  me.ahPaid = me.ahPaid or {}
  local k = tostring(itemId)
  local unit = math.floor(spentCopper / qty + 0.5)
  local prev = tonumber(me.ahPaid[k])
  me.ahPaid[k] = prev and math.floor((prev + unit) / 2 + 0.5) or unit
end

local function resolveTrackedItemId(itemName)
  if type(itemName) ~= "string" or itemName == "" then return nil end
  local low = itemName:lower()
  if me and type(me.profits) == "table" then
    for _, p in ipairs(me.profits) do
      if type(p) == "table" and p.itemId and type(p.name) == "string" and (p.name == itemName or p.name:lower() == low) then
        return tonumber(p.itemId)
      end
    end
  end
  if me and type(me.ahItems) == "table" then
    for k, e in pairs(me.ahItems) do
      if type(e) == "table" and type(e.n) == "string" and (e.n == itemName or e.n:lower() == low) then
        return tonumber(k)
      end
    end
  end
  for id, nm in pairs(memNames) do
    if nm == itemName or (type(nm) == "string" and nm:lower() == low) then return tonumber(id) end
  end
  if me and type(me.itemNames) == "table" then
    for k, nm in pairs(me.itemNames) do
      if nm == itemName or (type(nm) == "string" and nm:lower() == low) then return tonumber(k) end
    end
  end
  local get = (C_Item and C_Item.GetItemInfo) or GetItemInfo
  if get then
    local ok, _, link = pcall(get, itemName)
    if ok and link then return itemIdFromLink(link) end
  end
  return nil
end

local function estimateCraftUnitCost(itemId)
  if not me or not itemId then return 0 end
  local api = aucApi()
  local paid = type(me.ahPaid) == "table" and me.ahPaid or nil
  local function matUnitPrice(mid)
    if paid and tonumber(paid[tostring(mid)]) and tonumber(paid[tostring(mid)]) > 0 then
      return tonumber(paid[tostring(mid)])
    end
    local ahP, vP
    if api then
      local okA, a = pcall(api.GetAuctionPriceByItemID, "WarlockSixty", mid)
      if okA and type(a) == "number" and a > 0 then ahP = a end
      if type(api.GetVendorPriceByItemID) == "function" then
        local okV, v = pcall(api.GetVendorPriceByItemID, "WarlockSixty", mid)
        if okV and type(v) == "number" and v > 0 then vP = v end
      end
    end
    if ahP and vP then return math.min(ahP, vP) end
    return ahP or vP
  end
  if type(me.recipes) == "table" then
    for _, code in ipairs({ "T", "E", "L" }) do
      for _, rec in ipairs(decodeRecipes(me.recipes[code])) do
        if rec.o == itemId and type(rec.m) == "table" and #rec.m > 0 then
          local total, okAll = 0, true
          for _, m in ipairs(rec.m) do
            local up = matUnitPrice(tonumber(m[1]))
            if not up then okAll = false; break end
            total = total + up * math.max(1, tonumber(m[2]) or 1)
          end
          if okAll and total > 0 then
            return math.floor(total / math.max(1, tonumber(rec.y) or 1) + 0.5)
          end
        end
      end
    end
  end
  if type(me.profits) == "table" then
    for _, p in ipairs(me.profits) do
      if type(p) == "table" and tonumber(p.itemId) == itemId and tonumber(p.cost) and tonumber(p.cost) > 0 then
        return math.floor(tonumber(p.cost) / math.max(1, tonumber(p.yield) or 1) + 0.5)
      end
    end
  end
  -- a shard from a blue you craft and disenchant: what the cheapest such craft costs
  local shard
  for _, p in ipairs(ns.de and type(me.dePicks) == "table" and me.dePicks or {}) do
    if p.main == itemId and p.sure and not p.learn and (not shard or p.cost < shard) then shard = p.cost end
  end
  return shard and math.floor(shard / ns.de.BATCH + 0.5) or 0
end

local function estimateSaleRevenue(itemId, qty)
  if not itemId then return 0 end
  qty = math.max(1, tonumber(qty) or 1)
  if postedBuyout[itemId] and postedBuyout[itemId] > 0 then
    return math.floor(postedBuyout[itemId] * qty * 0.95 + 0.5)
  end
  local saved = me and type(me.ahItems) == "table" and me.ahItems[tostring(itemId)]
  if type(saved) == "table" and (tonumber(saved.p) or 0) > 0 then
    return math.floor(tonumber(saved.p) * qty * 0.95 + 0.5)
  end
  if me and type(me.profits) == "table" then
    for _, p in ipairs(me.profits) do
      if type(p) == "table" and tonumber(p.itemId) == itemId and tonumber(p.sell) and tonumber(p.sell) > 0 then
        local unitSell = tonumber(p.sell) / math.max(1, tonumber(p.yield) or 1)
        return math.floor(unitSell * qty * 0.95 + 0.5)
      end
    end
  end
  local api = aucApi()
  if api then
    local ok, p = pcall(api.GetAuctionPriceByItemID, "WarlockSixty", itemId)
    if ok and type(p) == "number" and p > 0 then return math.floor(p * qty * 0.95 + 0.5) end
  end
  return 0
end

local function activeOwnerMinPrices()
  local myMin = {}
  if not me or type(me.ahItems) ~= "table" then return myMin end
  for k, e in pairs(me.ahItems) do
    if type(e) == "table" and (tonumber(e.a) or 0) > 0 and (tonumber(e.p) or 0) > 0 then
      local id = tonumber(k)
      if id then myMin[id] = tonumber(e.p) end
    end
  end
  return myMin
end

-- Inspect the local Full Scan dump already downloaded by WoW/Auctionator (zero extra server queries)
-- to count exactly how many competitor items are listed below our lowest active price for each item.
local function scanUndercutsFromReplicate()
  local myMin = activeOwnerMinPrices()
  if not next(myMin) then pendingUndercuts = nil; return end
  if not (C_AuctionHouse and C_AuctionHouse.GetNumReplicateItems and C_AuctionHouse.GetReplicateItemInfo) then return end
  local okN, num = pcall(C_AuctionHouse.GetNumReplicateItems)
  if not okN or type(num) ~= "number" or num <= 0 then return end
  local playerName = UnitName and UnitName("player") or nil
  local byId = {}
  -- C_AuctionHouse.GetReplicateItemInfo is 0-indexed (0 .. num - 1); check index 0 to stay safe with 1-indexed mocks.
  local ok0, n0 = pcall(C_AuctionHouse.GetReplicateItemInfo, 0)
  local startIdx = (ok0 and n0 ~= nil) and 0 or 1
  local endIdx = startIdx == 0 and (num - 1) or num
  for i = startIdx, endIdx do
    local okI, _, _, count, _, _, _, _, _, _, buyoutPrice, _, _, _, owner, _, saleStatus, itemId = pcall(C_AuctionHouse.GetReplicateItemInfo, i)
    if okI and itemId then
      local myP = myMin[tonumber(itemId)]
      if myP and saleStatus ~= 1 and tonumber(buyoutPrice) and tonumber(buyoutPrice) > 0 then
        local qty = math.max(1, tonumber(count) or 1)
        local unit = math.floor(tonumber(buyoutPrice) / qty + 0.5)
        if unit > 0 and unit < myP and (not playerName or owner ~= playerName) then
          local id = tonumber(itemId)
          local u = byId[id]
          if not u then u = { qty = 0, listings = 0, minPrice = unit }; byId[id] = u end
          u.qty = u.qty + qty
          u.listings = u.listings + 1
          if unit < u.minPrice then u.minPrice = unit end
        end
      end
    end
  end
  pendingUndercuts = { byId = byId, at = now(), complete = true }
end

-- Extract exact undercut counts & lowest competitor prices directly from Auctionator.Database:ProcessScan(priceInfo).
-- Works across every Full Scan mode (fast Replicate, Classic getAll, and modern paginated browse full scans).
scanUndercutsFromPriceMap = function(priceInfo, isCompleteBatch)
  if type(priceInfo) ~= "table" then return end
  local myMin = activeOwnerMinPrices()
  if not next(myMin) then return end
  local t = now()
  local byId = (pendingUndercuts and not isCompleteBatch and (t - (pendingUndercuts.at or 0)) < 60)
    and pendingUndercuts.byId or {}
  for dbKey, entries in pairs(priceInfo) do
    local id = tonumber(tostring(dbKey):match("(%d+)"))
    local myP = id and myMin[id]
    if myP and type(entries) == "table" then
      for k, v in pairs(entries) do
        local price, avail
        if type(v) == "table" then
          price = tonumber(v.price)
          avail = math.max(1, tonumber(v.available) or 1)
        elseif type(k) == "number" and type(v) == "number" then
          price = k
          avail = math.max(1, v)
        end
        if price and price > 0 and price < myP then
          local u = byId[id]
          if not u then u = { qty = 0, listings = 0, minPrice = price }; byId[id] = u end
          u.qty = u.qty + avail
          u.listings = u.listings + 1
          if price < u.minPrice then u.minPrice = price end
        end
      end
    end
  end
  pendingUndercuts = { byId = byId, at = t, complete = isCompleteBatch and true or false }
end

local function scanUndercutsFromClassicList()
  if not fullScanArmed then return end
  local myMin = activeOwnerMinPrices()
  if not next(myMin) then return end
  if not (GetNumAuctionItems and GetAuctionItemInfo) then return end
  local okN, numBatch = pcall(GetNumAuctionItems, "list")
  if not okN or type(numBatch) ~= "number" or numBatch <= 50 then return end
  local playerName = UnitName and UnitName("player") or nil
  local byId = {}
  for i = 1, numBatch do
    local okI, _, _, count, _, _, _, _, _, _, buyoutPrice, _, _, _, owner, _, saleStatus, itemId = pcall(GetAuctionItemInfo, "list", i)
    if okI then
      local id = tonumber(itemId)
      if not id and GetAuctionItemLink then
        local okL, link = pcall(GetAuctionItemLink, "list", i)
        if okL then id = itemIdFromLink(link) end
      end
      local myP = id and myMin[id]
      if myP and saleStatus ~= 1 and tonumber(buyoutPrice) and tonumber(buyoutPrice) > 0 then
        local qty = math.max(1, tonumber(count) or 1)
        local unit = math.floor(tonumber(buyoutPrice) / qty + 0.5)
        if unit > 0 and unit < myP and (not playerName or owner ~= playerName) then
          local u = byId[id]
          if not u then u = { qty = 0, listings = 0, minPrice = unit }; byId[id] = u end
          u.qty = u.qty + qty
          u.listings = u.listings + 1
          if unit < u.minPrice then u.minPrice = unit end
        end
      end
    end
  end
  pendingUndercuts = { byId = byId, at = now(), complete = true }
end

local function inferUnitPrice(itemId, rawBuyout, qty)
  rawBuyout = tonumber(rawBuyout) or 0
  if rawBuyout <= 0 then return 0 end
  qty = math.max(1, tonumber(qty) or 1)
  if qty == 1 then return math.floor(rawBuyout + 0.5) end
  local perUnit = math.floor(rawBuyout / qty + 0.5)
  -- Commodities on modern C_AuctionHouse report unit price directly; Classic stacks report total price.
  local api = aucApi()
  if api then
    local ok, mkt = pcall(api.GetAuctionPriceByItemID, "WarlockSixty", itemId)
    if ok and type(mkt) == "number" and mkt > 0 then
      if math.abs(rawBuyout - mkt) < math.abs(perUnit - mkt) then
        return math.floor(rawBuyout + 0.5)
      end
    end
  end
  return perUnit
end

local function noteOwnedDiag(msg)
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  if diag then diag.owned = tostring(msg):sub(1, 200) end
end

-- ---------- Sales ledger ----------
-- Every AH sale is one record in me.ahSales. Up to four signals describe the same sale, and they can
-- arrive in any order, some of them more than once:
--   chat   "A buyer has been found for your auction of X." (WoW may hide it as a secret value)
--   sold   the auction showing as Sold in the owned list (only seen while the AH is open)
--   temp   the 1-hour "seller_temp_invoice" mail (amount known, money not delivered yet)
--   mail   the delivered "seller" mail with the exact money
-- A signal joins the oldest record of the same item that hasn't had that kind of signal yet, so two
-- sales of the same item stay two sales. Each record keeps the best amount it has heard (mail > temp >
-- sold > chat estimate), and bookSale() adds only the difference from what it booked before to the
-- day and item totals. However often a signal is seen again, a sale is counted once.
local SALE_KEEP = 3 * 86400  -- a record waits this long for more signals (the mail comes ~1h after)
local SALE_KEEP_DONE = 86400 -- once its mail has been seen, a day is enough
local MAX_SALES = 80
local SALE_WINDOW = 3 * 3600 -- signals of one sale arrive within ~1 hour of each other; times worked
                             -- out from a mail's daysLeft are approximate, so match either side
local Q_CHAT, Q_SOLD, Q_TEMP, Q_MAIL = 1, 2, 3, 4

local function sameItem(rec, id, name)
  if id and rec.i then return rec.i == id end
  if type(name) == "string" and name ~= "" and type(rec.nm) == "string" then
    return rec.nm:lower() == name:lower()
  end
  return false
end

-- The oldest record of this item, within SALE_WINDOW of t, without a `slot` signal yet.
local function findSale(slot, id, name, t)
  local best
  for _, r in ipairs(me.ahSales) do
    if not r[slot] and sameItem(r, id, name) and math.abs(r.t - t) <= SALE_WINDOW then
      if not best or r.t < best.t then best = r end
    end
  end
  return best
end

local function pruneSales(t)
  local kept = {}
  for _, r in ipairs(me.ahSales) do
    local age = type(r) == "table" and (t - (tonumber(r.t) or 0)) or math.huge
    if age < SALE_KEEP and not (r.m and age >= SALE_KEEP_DONE) then
      r.t = tonumber(r.t) or t
      kept[#kept + 1] = r
    end
  end
  table.sort(kept, function(a, b) return a.t < b.t end)
  while #kept > MAX_SALES do table.remove(kept, 1) end
  me.ahSales = kept
end

-- Make the day and item totals match this record: add what changed since it was last booked.
-- With `drop`, take the record back out of them instead (a sale that was counted twice).
local function bookSale(rec, drop)
  local rev = drop and 0 or math.max(0, math.floor((tonumber(rec.rv) or 0) + 0.5))
  local cost = drop and 0 or math.floor((tonumber(rec.uc) or 0) * math.max(1, tonumber(rec.q) or 1) + 0.5)
  local booked = drop and 0 or 1
  local dr, dc, dn = rev - (rec.br or 0), cost - (rec.bc or 0), booked - (rec.bn or 0)
  if dr == 0 and dc == 0 and dn == 0 then return end
  local d = dayEntry(rec.d)
  d.m = math.max(0, d.m + dr)
  d.n = math.max(0, d.n + dn)
  if rec.i then
    -- Per-item counters are "today's" numbers: a late mail for yesterday's sale only fixes yesterday's
    -- day totals and must not reset today's item counters back to yesterday.
    local today = todayKey(now())
    local ie = me.ahItems and me.ahItems[tostring(rec.i)]
    if rec.d == today or (type(ie) == "table" and ie.d == rec.d) then
      ie = itemMetricEntry(rec.i, rec.d, rec.nm)
      if ie then
        ie.s = math.max(0, ie.s + dn)
        ie.r = math.max(0, ie.r + dr)
        ie.c = math.max(0, ie.c + dc)
      end
    end
  end
  addDayItemProfit(rec.d, rec.i, rec.nm, dr - dc, drop and rec.nm or nil)
  rec.br, rec.bc, rec.bn = rev, cost, booked
end

-- The item has one auction fewer: once per sale, and only if the owned-list scan didn't already see it go.
local function dropActive(rec)
  if rec.ad or not rec.i then return end
  rec.ad = true
  if rec.t < (tonumber(me.lastOwnedScanAt) or 0) - 120 then return end
  local ie = me.ahItems and me.ahItems[tostring(rec.i)]
  if type(ie) ~= "table" or (tonumber(ie.a) or 0) <= 0 then return end
  local oldP = tonumber(ie.p) or 0
  ie.a = ie.a - 1
  if ie.a == 0 then ie.p = 0; recheckItemUndercut(ie, oldP) end
end

-- One signal about a sale. obs: { slot = "c"|"a"|"tm"|"m", id, name, qty, t, rev, q (quality),
-- qtyQ (true when qty is exact), aid, fromScan (the owned-list scan recounts active itself) }.
-- Returns the record.
local function observeSale(obs)
  me.ahSales = type(me.ahSales) == "table" and me.ahSales or {}
  local t = tonumber(obs.t) or now()
  local id = tonumber(obs.id) or resolveTrackedItemId(obs.name)
  local name = obs.name or (id and resolveItemName(id)) or nil
  if id and name then rememberName(id, name) end
  local rec = findSale(obs.slot, id, name, t)
  if not rec then
    rec = { i = id, nm = name, q = math.max(1, tonumber(obs.qty) or 1), t = t, d = todayKey(t), rv = 0, rq = 0,
      uc = id and estimateCraftUnitCost(id) or 0 }
    me.ahSales[#me.ahSales + 1] = rec
  end
  rec[obs.slot] = obs.aid or true
  if not rec.i and id then rec.i = id; rec.uc = estimateCraftUnitCost(id) end
  if (not rec.nm or rec.nm == "") and name then rec.nm = name end
  if obs.qtyQ and tonumber(obs.qty) then rec.q = math.max(1, tonumber(obs.qty)) end
  local rev = tonumber(obs.rev)
  if rev and rev > 0 and (obs.q or 0) >= (rec.rq or 0) then rec.rv, rec.rq = rev, obs.q end
  if obs.fromScan then rec.ad = true else dropActive(rec) end
  bookSale(rec)
  pruneSales(now())
  return rec
end

local function saleWithAuction(aid)
  for _, r in ipairs(type(me.ahSales) == "table" and me.ahSales or {}) do
    if r.a == aid then return r end
  end
end

scanOwnedAuctions = function(fromEvent)
  if not me then return end
  -- Blizzard clears GetNumOwnedAuctions() to 0 as soon as the AH closes (and before the first
  -- OWNED_AUCTIONS_UPDATED reply arrives on open). Never overwrite saved active/undercut state
  -- unless the AH window is actually open and we have an authoritative server response.
  if not isAhOpen() then return end
  if fromEvent then ownedLoadedThisVisit = true end
  local counts, names, minPrices = {}, {}, {}
  local newOwnedMap = {}
  local gotData, apiUsed, activeTotal, soldTotal = false, "none", 0, 0
  local t = now()
  local dk = todayKey(t)
  if C_AuctionHouse and C_AuctionHouse.GetNumOwnedAuctions and C_AuctionHouse.GetOwnedAuctionInfo then
    local okN, num = pcall(C_AuctionHouse.GetNumOwnedAuctions)
    if okN and type(num) == "number" then
      if num == 0 and not ownedLoadedThisVisit then return end
      gotData, apiUsed = true, "C_AuctionHouse"
      local soldStatus = (Enum and Enum.AuctionStatus and Enum.AuctionStatus.Sold) or 1
      for i = 1, num do
        local okI, info = pcall(C_AuctionHouse.GetOwnedAuctionInfo, i)
        if okI and type(info) == "table" then
          local id = (info.itemKey and tonumber(info.itemKey.itemID)) or itemIdFromLink(info.itemLink)
          local nm = (type(info.itemLink) == "string" and info.itemLink:match("%[(.-)%]")) or (id and resolveItemName(id)) or nil
          if id and nm then rememberName(id, nm) end
          local qty = math.max(1, tonumber(info.quantity) or 1)
          local rawP = tonumber(info.buyoutAmount) or tonumber(info.bidAmount) or 0
          local unitP = id and inferUnitPrice(id, rawP, qty) or rawP
          if info.status == soldStatus then
            soldTotal = soldTotal + 1
            local aid = info.auctionID and tostring(info.auctionID) or nil
            if aid and not saleWithAuction(aid) then
              local gross = unitP > 0 and (unitP * qty) or rawP
              observeSale({ slot = "a", aid = aid, id = id, name = nm, qty = qty, qtyQ = true, t = t,
                rev = math.floor(gross * 0.95 + 0.5), q = Q_SOLD, fromScan = true })
            end
          elseif id then
            activeTotal = activeTotal + 1
            counts[id] = (counts[id] or 0) + 1
            names[id] = names[id] or nm
            if info.auctionID then
              newOwnedMap[info.auctionID] = { itemId = id, name = nm, unitPrice = unitP, qty = qty }
            end
            if unitP > 0 then
              postedBuyout[id] = unitP
              if not minPrices[id] or unitP < minPrices[id] then minPrices[id] = unitP end
            end
          end
        end
      end
    end
  elseif GetNumAuctionItems and GetAuctionItemInfo then
    local okN, num = pcall(GetNumAuctionItems, "owner")
    if okN and type(num) == "number" then
      if num == 0 and not ownedLoadedThisVisit then return end
      gotData, apiUsed = true, "Classic"
      local classicSoldSeq = {}
      for i = 1, num do
        local okI, name, _, count, _, _, _, _, minBid, _, buyoutPrice, _, _, _, _, _, saleStatus, itemId = pcall(GetAuctionItemInfo, "owner", i)
        if okI then
          local id = tonumber(itemId)
          if not id and GetAuctionItemLink then
            local okL, link = pcall(GetAuctionItemLink, "owner", i)
            if okL then id = itemIdFromLink(link) end
          end
          local qty = math.max(1, tonumber(count) or 1)
          local rawP = (tonumber(buyoutPrice) and tonumber(buyoutPrice) > 0) and tonumber(buyoutPrice) or tonumber(minBid) or 0
          local unitP = rawP > 0 and math.floor(rawP / qty + 0.5) or 0
          if saleStatus == 1 then
            soldTotal = soldTotal + 1
            if id then
              -- Classic has no auction IDs: identical sold stacks are told apart by their order.
              local base = ("cls:%s:%d:%d:%d"):format(dk, id, qty, rawP)
              classicSoldSeq[base] = (classicSoldSeq[base] or 0) + 1
              local aid = base .. ":" .. classicSoldSeq[base]
              if not saleWithAuction(aid) then
                local nm = (type(name) == "string" and name ~= "") and name or resolveItemName(id)
                observeSale({ slot = "a", aid = aid, id = id, name = nm, qty = qty, qtyQ = true, t = t,
                  rev = math.floor(rawP * 0.95 + 0.5), q = Q_SOLD, fromScan = true })
              end
            end
          elseif id then
            activeTotal = activeTotal + 1
            counts[id] = (counts[id] or 0) + 1
            if type(name) == "string" and name ~= "" then names[id] = name; rememberName(id, name) end
            if unitP > 0 then
              postedBuyout[id] = unitP
              if not minPrices[id] or unitP < minPrices[id] then minPrices[id] = unitP end
            end
          end
        end
      end
    end
  end
  if not gotData then return end
  if apiUsed == "C_AuctionHouse" then
    ownedByAuctionId = newOwnedMap
    ownedMapLoaded = true
  end
  me.lastOwnedScanAt = t
  noteOwnedDiag(("%s: %d active, %d sold"):format(apiUsed, activeTotal, soldTotal))

  me.ahItems = me.ahItems or {}
  for k, e in pairs(me.ahItems) do
    if type(e) == "table" then
      local id = tonumber(k)
      if not id or not counts[id] then
        e.a, e.p, e.uq, e.ub, e.cl, e.cq = 0, 0, 0, 0, 0, 0
      end
    end
  end
  for id, cnt in pairs(counts) do
    local e = itemMetricEntry(id, dk, names[id])
    if e then
      local oldP = tonumber(e.p) or 0
      e.a = cnt
      if minPrices[id] and minPrices[id] > 0 then
        e.p = minPrices[id]
        if e.p ~= oldP then recheckItemUndercut(e, oldP) end
      end
    end
  end
  pruneAhItems(dk)
  if ns.changed then ns.changed() end
end

-- Sale mails stay in the mailbox for up to 30 days and are read again on every visit, so each one
-- that has been counted is kept in me.ahMail: { k = kind|item|net|count, a = anchor, v = visits
-- it was missing from }. The anchor is when the mail expires (or, for a 1-hour temp invoice, when it
-- turns into a real mail): now + daysLeft, which stays put while daysLeft counts down, so it is matched
-- within MAIL_SLACK seconds rather than rounded into time buckets (whose edges used to recount a
-- mail now and then). An entry goes once its mail is past the anchor, or has been missing from two
-- mailbox visits in a row (looted or deleted).
local MAIL_SLACK = 600
local mailVisit = nil -- { loaded = bool, seen = { [entry] = true } } while the mailbox is open

local function mailAnchor(m, t)
  local left = tonumber(m.daysLeft) or 0
  if left <= 0 then left = (m.invoiceType == "seller_temp_invoice") and (1 / 24) or 30 end
  return math.floor(t + left * 86400 + 0.5)
end

-- No buyer in the key: WoW gives a mail's buyer as "" until its invoice has loaded, so up to 1.9.0
-- (which keyed on the buyer) every sale mail was counted twice, once before and once after. Two
-- sales of the same item at the same price are still told apart by their anchors.
local function mailKey(m, net)
  return table.concat({ tostring(m.invoiceType), tostring(m.itemName or "?"), tostring(net), tostring(m.count or 1) }, "|")
end

-- Find (and claim, for this pass) the index entry of a mail we've counted before.
local function knownMail(key, anchor, claimed)
  for _, e in ipairs(me.ahMail) do
    if e.k == key and not claimed[e] and math.abs((tonumber(e.a) or 0) - anchor) <= (tonumber(e.w) or MAIL_SLACK) then
      claimed[e] = true
      return e
    end
  end
end

local function pruneMailIndex(t)
  local kept = {}
  for _, e in ipairs(me.ahMail) do
    if type(e) == "table" and t <= (tonumber(e.a) or 0) + 3600 and (tonumber(e.v) or 0) < 2 then
      kept[#kept + 1] = e
    end
  end
  me.ahMail = kept
end

-- One seller or temp-invoice mail. Returns true if it was a sale we hadn't counted before.
local function observeSaleMail(m, claimed, t)
  if not me or not m.itemName then return false end
  local isTemp = m.invoiceType == "seller_temp_invoice"
  local net = m.money > 0 and m.money or math.max(0, (m.buyout > 0 and m.buyout or m.bid) - m.consignment + m.deposit)
  if net <= 0 then return false end
  me.ahMail = type(me.ahMail) == "table" and me.ahMail or {}
  local key, anchor = mailKey(m, net), mailAnchor(m, t)
  local entry = knownMail(key, anchor, claimed)
  if not entry then
    -- A delivered mail was sent about (30 - daysLeft) days ago; a temp invoice is from just now.
    local left = tonumber(m.daysLeft) or 30
    local soldAt = (not isTemp and left > 0 and left <= 30.1) and math.floor(t - (30 - left) * 86400 + 0.5) or t
    observeSale({ slot = isTemp and "tm" or "m", name = m.itemName, qty = m.count, qtyQ = true, t = soldAt,
      rev = net, q = isTemp and Q_TEMP or Q_MAIL })
    -- Remembered only once it's been counted: if counting failed, the next visit tries again.
    entry = { k = key, a = anchor, v = 0 }
    me.ahMail[#me.ahMail + 1] = entry
    claimed[entry] = true
    if mailVisit then mailVisit.seen[entry] = true end
    return true
  end
  entry.v = 0
  if mailVisit then mailVisit.seen[entry] = true end
  return false
end

local function refreshInboxCache(announceNew)
  inboxCache = {}
  if not GetInboxNumItems or not GetInboxHeaderInfo then return end
  local okN, num = pcall(GetInboxNumItems)
  if not okN or type(num) ~= "number" then return end
  local t = now()
  local claimed = {}
  local newSales, newCopper = 0, 0
  for i = 1, num do
    local okH, _, _, sender, subject, money, _, daysLeft = pcall(GetInboxHeaderInfo, i)
    local invType, itemName, playerName, bid, buyout, deposit, consignment, _, _, _, count
    if GetInboxInvoiceInfo then
      local okV
      okV, invType, itemName, playerName, bid, buyout, deposit, consignment, _, _, _, count = pcall(GetInboxInvoiceInfo, i)
      if not okV then invType = nil end
    end
    if okH then
      local m = {
        sender = sender,
        subject = subject,
        money = plainNum(money) or 0,
        daysLeft = plainNum(daysLeft) or 0,
        invoiceType = (not isSecret(invType)) and invType or nil,
        itemName = (not isSecret(itemName) and type(itemName) == "string") and itemName or nil,
        playerName = (not isSecret(playerName)) and playerName or nil,
        bid = plainNum(bid) or 0,
        buyout = plainNum(buyout) or 0,
        deposit = plainNum(deposit) or 0,
        consignment = plainNum(consignment) or 0,
        count = math.max(1, plainNum(count) or 1),
        looted = false,
      }
      if me and (m.invoiceType == "seller" or m.invoiceType == "seller_temp_invoice") then
        if observeSaleMail(m, claimed, t) then
          newSales = newSales + 1
          newCopper = newCopper + (m.money > 0 and m.money or 0)
        end
        m.counted = true
      end
      inboxCache[i] = m
    end
  end
  if me and mailVisit and num > 0 then mailVisit.loaded = true end
  if newSales > 0 then
    if announceNew then
      say(("Recorded %d AH sale%s from mailbox%s."):format(newSales, newSales == 1 and "" or "s",
        newCopper > 0 and (" (+" .. fmtCopper(newCopper) .. ")") or ""))
    end
    if ns.changed then ns.changed() end
  end
end

-- At the end of a mailbox visit, entries whose mail wasn't there have been looted or deleted.
local function endMailVisit()
  local visit = mailVisit
  mailVisit = nil
  inboxCache = {}
  if not me or type(me.ahMail) ~= "table" then return end
  if visit and visit.loaded then
    for _, e in ipairs(me.ahMail) do
      if type(e) == "table" then e.v = visit.seen[e] and 0 or ((tonumber(e.v) or 0) + 1) end
    end
  end
  pruneMailIndex(now())
end

local function onMailLooted(index)
  if not me or not index then return end
  local m = inboxCache[index]
  if not m and GetInboxHeaderInfo then
    refreshInboxCache(false)
    m = inboxCache[index]
  end
  if not m or m.looted then return end
  m.looted = true

  local t = now()
  local dk = todayKey(t)
  if m.invoiceType == "seller" and m.money > 0 then
    -- Normally counted when the mailbox opened; this catches one that arrived since.
    if not m.counted and observeSaleMail(m, {}, t) and ns.changed then ns.changed() end
  elseif m.invoiceType == "outbid" and m.money > 0 then
    local d = dayEntry(dk)
    d.s = math.max(0, d.s - m.money)
    if ns.changed then ns.changed() end
  elseif m.invoiceType == "buyer" and m.itemName then
    local bidCost = m.buyout > 0 and m.buyout or m.bid
    local bidId = resolveTrackedItemId(m.itemName)
    if bidId and bidCost > 0 then recordPaidMat(bidId, bidCost, m.count) end
  end
end

-- Saved data from addon 1.8.3 and older (before 1.9.0): ahPending (sales waiting for their mail) becomes sale
-- records that are already booked, and ahSeenMail fingerprints become mail-index entries, so
-- nothing is counted again after the update. ahSeenSold isn't needed any more.
-- Up to 1.9.0 a mail index key held the buyer (kind|item|buyer|net|count), and every sale mail was
-- counted twice: once while WoW still gave its buyer as "", once after. Rewrite the keys without the
-- buyer and, for each mail that has both an unnamed and a named entry, take the extra sale back out:
-- the record of that item nearest the mail's sale time, preferring one only that mail made. If the
-- record has already been pruned, take the mail's amount off its day directly.
local function undoBuyerDoubles()
  local unnamed, named, kept = {}, {}, {}
  for _, e in ipairs(me.ahMail) do
    local kind, item, buyer, net, count
    if type(e) == "table" then kind, item, buyer, net, count = tostring(e.k):match("^([^|]*)|(.*)|([^|]*)|(%d+)|(%d+)$") end
    if kind then
      e.k = table.concat({ kind, item, net, count }, "|")
      local list = (buyer == "" or buyer == "?") and unnamed or named
      list[#list + 1] = { e = e, kind = kind, item = item, net = tonumber(net), count = tonumber(count) }
    end
  end
  local used, dropped, gone = {}, {}, {}
  for _, u in ipairs(unnamed) do
    local twin
    for _, n in ipairs(named) do
      if not used[n] and n.e.k == u.e.k
        and math.abs((tonumber(n.e.a) or 0) - (tonumber(u.e.a) or 0)) <= math.max(tonumber(n.e.w) or MAIL_SLACK, tonumber(u.e.w) or MAIL_SLACK) then
        twin = n
        break
      end
    end
    if twin then
      used[twin], dropped[u.e] = true, true
      local temp = u.kind == "seller_temp_invoice"
      local soldAt = (tonumber(twin.e.a) or 0) - (temp and 3600 or 30 * 86400)
      local best, bestScore
      for _, r in ipairs(type(me.ahSales) == "table" and me.ahSales or {}) do
        if not gone[r] and (temp and r.tm or (not temp and r.m)) and sameItem(r, nil, u.item)
          and math.abs((tonumber(r.t) or 0) - soldAt) <= SALE_WINDOW then
          local score = math.abs((tonumber(r.t) or 0) - soldAt)
          if (tonumber(r.rv) or 0) ~= u.net then score = score + 1e6 end
          if r.c or r.a or (temp and r.m) or (not temp and r.tm) then score = score + 1e5 end
          if not bestScore or score < bestScore then best, bestScore = r, score end
        end
      end
      if best then
        bookSale(best, true)
        gone[best] = true
      elseif type(me.ahDays) == "table" and type(me.ahDays[todayKey(soldAt)]) == "table" then
        -- Its records are gone: revenue and count are exact (the mail's amount); for the item's profit
        -- use the unit cost booked on the nearest remaining sale of that item, else today's estimate.
        local id = resolveTrackedItemId(u.item)
        local unit, gap
        for _, r in ipairs(type(me.ahSales) == "table" and me.ahSales or {}) do
          if not gone[r] and sameItem(r, nil, u.item) and tonumber(r.uc) then
            local dt = math.abs((tonumber(r.t) or 0) - soldAt)
            if not gap or dt < gap then unit, gap = tonumber(r.uc), dt end
          end
        end
        unit = unit or (id and estimateCraftUnitCost(id)) or 0
        local cost = math.floor(unit * (u.count or 1) + 0.5)
        local dk = todayKey(soldAt)
        local d = dayEntry(dk)
        d.m = math.max(0, d.m - u.net)
        d.n = math.max(0, d.n - 1)
        addDayItemProfit(dk, id, u.item, -(u.net - cost), u.item)
      end
    end
  end
  for _, e in ipairs(me.ahMail) do
    if not dropped[e] then kept[#kept + 1] = e end
  end
  me.ahMail = kept
  if type(me.ahSales) == "table" and next(gone) then
    local sales = {}
    for _, r in ipairs(me.ahSales) do
      if not gone[r] then sales[#sales + 1] = r end
    end
    me.ahSales = sales
  end
end

local function migrateLedger()
  if not me then return end
  local t = now()
  if type(me.ahPending) == "table" then
    me.ahSales = type(me.ahSales) == "table" and me.ahSales or {}
    for _, p in ipairs(me.ahPending) do
      if type(p) == "table" then
        local rev, cost, q = tonumber(p.rev) or 0, tonumber(p.cost) or 0, math.max(1, tonumber(p.qty) or 1)
        me.ahSales[#me.ahSales + 1] = { i = tonumber(p.itemId), nm = p.name, q = q, t = tonumber(p.t) or t,
          d = p.day or todayKey(tonumber(p.t) or t), rv = rev, rq = Q_CHAT, uc = cost / q, c = true,
          a = p.auctionId, ad = true, br = rev, bc = math.floor(cost + 0.5), bn = 1 }
      end
    end
    me.ahPending = nil
  end
  if type(me.ahSeenMail) == "table" then
    me.ahMail = type(me.ahMail) == "table" and me.ahMail or {}
    for sig in pairs(me.ahSeenMail) do
      -- "sel:item:buyer:net:count:bucket:seq" (15-minute send-time bucket) or "tmp:...:hour:seq"
      local kind, item, buyer, net, count, bucket = tostring(sig):match("^(%a+):(.*):([^:]*):(%d+):(%d+):(%d+):%d+$")
      bucket = tonumber(bucket)
      if kind and bucket then
        local temp = kind == "tmp"
        me.ahMail[#me.ahMail + 1] = {
          k = table.concat({ temp and "seller_temp_invoice" or "seller", item, buyer, net, count }, "|"),
          a = temp and (bucket * 3600 + 3600) or (bucket * 900 + 30 * 86400),
          w = temp and 5400 or 900, v = 0,
        }
      end
    end
    me.ahSeenMail = nil
  end
  me.ahSeenSold = nil
  if type(me.ahMail) == "table" then undoBuyerDoubles() end
  if type(me.ahSales) == "table" then pruneSales(t) end
  if type(me.ahMail) == "table" then pruneMailIndex(t) end
end
ns.migrateLedger = migrateLedger -- for tools/addon-sim.lua

local function recordMoneyDelta()
  if not me or not GetMoney then return end
  local ok, cur = pcall(GetMoney)
  if not ok or type(cur) ~= "number" then return end
  if lastMoney == nil then lastMoney = cur; return end
  local delta = cur - lastMoney
  lastMoney = cur
  if delta >= 0 then return end
  local spent = -delta
  local t = now()
  local dk = todayKey(t)
  if atAH then
    local d = dayEntry(dk)
    d.s = d.s + spent
    if lastAhBuy and (t - lastAhBuy.at) <= 3 then
      if lastAhBuy.itemId then recordPaidMat(lastAhBuy.itemId, spent, lastAhBuy.qty) end
      lastAhBuy = nil
    end
    if ns.changed then ns.changed() end
  elseif atMerchant and pendingVendorBuy and (t - pendingVendorBuy.at) <= 2 then
    local d = dayEntry(dk)
    d.s = d.s + spent
    if pendingVendorBuy.itemId then recordPaidMat(pendingVendorBuy.itemId, spent, pendingVendorBuy.qty) end
    pendingVendorBuy = nil
    if ns.changed then ns.changed() end
  end
end

local function prunePendingQueue(q, t)
  local kept = {}
  for _, item in ipairs(q) do
    if (t - (tonumber(item.at) or 0)) <= 15 then kept[#kept + 1] = item end
  end
  return kept
end

local function itemInfoFromLocation(itemLoc)
  if type(itemLoc) ~= "table" then return nil, nil end
  local id, nm
  if C_Item then
    if type(C_Item.GetItemID) == "function" then
      local ok, v = pcall(C_Item.GetItemID, itemLoc)
      if ok and tonumber(v) then id = tonumber(v) end
    end
    if type(C_Item.GetItemName) == "function" then
      local ok, v = pcall(C_Item.GetItemName, itemLoc)
      if ok and type(v) == "string" and v ~= "" then nm = v end
    end
    if not id and type(C_Item.GetItemLink) == "function" then
      local ok, lk = pcall(C_Item.GetItemLink, itemLoc)
      if ok then id = itemIdFromLink(lk) end
    end
  end
  local bag, slot = itemLoc.bagID, itemLoc.slotIndex
  if not id and bag ~= nil and slot ~= nil then
    if C_Container and type(C_Container.GetContainerItemID) == "function" then
      local ok, v = pcall(C_Container.GetContainerItemID, bag, slot)
      if ok and tonumber(v) then id = tonumber(v) end
    elseif type(GetContainerItemID) == "function" then
      local ok, v = pcall(GetContainerItemID, bag, slot)
      if ok and tonumber(v) then id = tonumber(v) end
    end
  end
  if id and not nm then nm = resolveItemName(id) end
  if id and nm then rememberName(id, nm) end
  return id, nm
end

local function queuePendingPost(itemId, name, unitPrice, qty, remaining, expectEvent)
  if not itemId and (type(name) ~= "string" or name == "") then return end
  local t = now()
  pendingPosts = prunePendingQueue(pendingPosts, t)
  pendingPosts[#pendingPosts + 1] = {
    itemId = tonumber(itemId),
    name = name,
    unitPrice = math.floor((tonumber(unitPrice) or 0) + 0.5),
    qty = math.max(1, tonumber(qty) or 1),
    remaining = math.max(1, tonumber(remaining) or 1),
    expectEvent = expectEvent or "created",
    at = t,
  }
end

local function confirmPendingPost(source, auctionID)
  if not me or #pendingPosts == 0 then return false end
  local t = now()
  pendingPosts = prunePendingQueue(pendingPosts, t)
  local matchIdx
  for i, p in ipairs(pendingPosts) do
    if p.expectEvent == source then
      matchIdx = i
      break
    end
  end
  -- Fallback: if a server never fires AUCTION_HOUSE_AUCTION_CREATED, allow ERR_AUCTION_STARTED to confirm modern posts.
  if not matchIdx and source == "chat" and not seenAuctionCreatedEvent then
    for i, p in ipairs(pendingPosts) do
      if p.expectEvent == "created" then matchIdx = i; break end
    end
  end
  if not matchIdx then return false end
  local p = pendingPosts[matchIdx]
  p.remaining = (p.remaining or 1) - 1
  if p.remaining <= 0 then table.remove(pendingPosts, matchIdx) end

  local id = p.itemId or resolveTrackedItemId(p.name)
  if not id then return false end
  local nm = p.name or resolveItemName(id)
  if nm then rememberName(id, nm) end
  local dk = todayKey(t)
  local ie = itemMetricEntry(id, dk, nm)
  if ie then
    local oldP = tonumber(ie.p) or 0
    ie.a = ie.a + 1
    if p.unitPrice and p.unitPrice > 0 then
      postedBuyout[id] = p.unitPrice
      ie.p = (oldP > 0) and math.min(oldP, p.unitPrice) or p.unitPrice
    end
    if auctionID then
      ownedByAuctionId[auctionID] = { itemId = id, name = nm, unitPrice = p.unitPrice or 0, qty = p.qty or 1 }
    end
    if ie.p ~= oldP then recheckItemUndercut(ie, oldP) end
  end
  if ns.changed then ns.changed() end
  return true
end

local function lookupOwnedAuction(auctionID)
  if not auctionID then return nil end
  if ownedByAuctionId[auctionID] then return ownedByAuctionId[auctionID] end
  if C_AuctionHouse and C_AuctionHouse.GetNumOwnedAuctions and C_AuctionHouse.GetOwnedAuctionInfo then
    local okN, num = pcall(C_AuctionHouse.GetNumOwnedAuctions)
    if okN and type(num) == "number" then
      for i = 1, num do
        local okI, info = pcall(C_AuctionHouse.GetOwnedAuctionInfo, i)
        if okI and type(info) == "table" and info.auctionID == auctionID then
          local id = (info.itemKey and tonumber(info.itemKey.itemID)) or itemIdFromLink(info.itemLink)
          local nm = (type(info.itemLink) == "string" and info.itemLink:match("%[(.-)%]")) or (id and resolveItemName(id)) or nil
          local qty = math.max(1, tonumber(info.quantity) or 1)
          local rawP = tonumber(info.buyoutAmount) or tonumber(info.bidAmount) or 0
          local unitP = id and inferUnitPrice(id, rawP, qty) or rawP
          return { itemId = id, name = nm, unitPrice = unitP, qty = qty }
        end
      end
    end
  end
  return nil
end

local function queuePendingCancel(auctionID, itemId, name, unitPrice, expectEvent)
  if not itemId and not auctionID then return end
  local t = now()
  pendingCancels = prunePendingQueue(pendingCancels, t)
  pendingCancels[#pendingCancels + 1] = {
    auctionID = auctionID,
    itemId = tonumber(itemId),
    name = name,
    unitPrice = math.floor((tonumber(unitPrice) or 0) + 0.5),
    expectEvent = expectEvent or "canceled",
    at = t,
  }
end

local function confirmPendingCancel(source, auctionID)
  if not me then return false end
  local t = now()
  pendingCancels = prunePendingQueue(pendingCancels, t)
  local matchIdx
  if auctionID then
    for i, c in ipairs(pendingCancels) do
      if c.auctionID == auctionID then matchIdx = i; break end
    end
  end
  if not matchIdx then
    for i, c in ipairs(pendingCancels) do
      if c.expectEvent == source then matchIdx = i; break end
    end
  end
  if not matchIdx and source == "chat" and not seenAuctionCanceledEvent then
    for i, c in ipairs(pendingCancels) do
      if c.expectEvent == "canceled" then matchIdx = i; break end
    end
  end
  local c
  if matchIdx then
    c = table.remove(pendingCancels, matchIdx)
  elseif auctionID and ownedByAuctionId[auctionID] then
    -- Auction canceled directly without going through our CancelAuction hook (e.g. another addon's cancel call).
    local rec = ownedByAuctionId[auctionID]
    c = { auctionID = auctionID, itemId = rec.itemId, name = rec.name, unitPrice = rec.unitPrice }
  end
  if not c then return false end

  local aid = auctionID or c.auctionID
  if aid then ownedByAuctionId[aid] = nil end
  local id = c.itemId or resolveTrackedItemId(c.name)
  if not id then return false end
  local dk = todayKey(t)
  local ie = itemMetricEntry(id, dk, c.name)
  if ie then
    local oldP = tonumber(ie.p) or 0
    if aid and ownedMapLoaded then
      local remCount, remMinP = 0, 0
      for _, rec in pairs(ownedByAuctionId) do
        if rec.itemId == id then
          remCount = remCount + 1
          if (tonumber(rec.unitPrice) or 0) > 0 and (remMinP == 0 or rec.unitPrice < remMinP) then
            remMinP = rec.unitPrice
          end
        end
      end
      ie.a = remCount
      ie.p = remMinP
    else
      ie.a = math.max(0, ie.a - 1)
      if ie.a == 0 then ie.p = 0 end
    end
    recheckItemUndercut(ie, oldP)
  end
  if ns.changed then ns.changed() end
  return true
end

local function hookLedgerApis()
  if ledgerHooksDone or not hooksecurefunc then return end
  ledgerHooksDone = true
  if C_AuctionHouse then
    if type(C_AuctionHouse.PlaceBid) == "function" then
      pcall(hooksecurefunc, C_AuctionHouse, "PlaceBid", function(_, bidAmount)
        lastAhBuy = { at = now(), copper = tonumber(bidAmount) or 0 }
      end)
    end
    if type(C_AuctionHouse.ConfirmCommoditiesPurchase) == "function" then
      pcall(hooksecurefunc, C_AuctionHouse, "ConfirmCommoditiesPurchase", function(itemID, quantity)
        lastAhBuy = { at = now(), itemId = tonumber(itemID), qty = math.max(1, tonumber(quantity) or 1) }
      end)
    end
    if type(C_AuctionHouse.PostItem) == "function" then
      pcall(hooksecurefunc, C_AuctionHouse, "PostItem", function(itemLoc, _, quantity, bid, buyout)
        local id, nm = itemInfoFromLocation(itemLoc)
        local qty = math.max(1, tonumber(quantity) or 1)
        local rawP = (tonumber(buyout) and tonumber(buyout) > 0) and tonumber(buyout) or (tonumber(bid) or 0)
        local unitP = rawP > 0 and math.floor(rawP / qty + 0.5) or 0
        queuePendingPost(id, nm, unitP, qty, 1, "created")
      end)
    end
    if type(C_AuctionHouse.PostCommodity) == "function" then
      pcall(hooksecurefunc, C_AuctionHouse, "PostCommodity", function(itemLoc, _, quantity, unitPrice)
        local id, nm = itemInfoFromLocation(itemLoc)
        local qty = math.max(1, tonumber(quantity) or 1)
        queuePendingPost(id, nm, tonumber(unitPrice) or 0, qty, 1, "created")
      end)
    end
    if type(C_AuctionHouse.CancelAuction) == "function" then
      pcall(hooksecurefunc, C_AuctionHouse, "CancelAuction", function(auctionID)
        local rec = lookupOwnedAuction(auctionID)
        queuePendingCancel(auctionID, rec and rec.itemId, rec and rec.name, rec and rec.unitPrice, "canceled")
      end)
    end
  end
  local function onClassicPost(minBid, buyoutPrice, _, stackSize, numStacks)
    local nm, count, id
    if GetAuctionSellItemInfo then
      local okS, sName, _, sCount, _, _, _, _, _, _, sItemId = pcall(GetAuctionSellItemInfo)
      if okS then
        nm = type(sName) == "string" and sName ~= "" and sName or nil
        count = tonumber(sCount)
        id = tonumber(sItemId)
      end
    end
    if not id and nm then id = resolveTrackedItemId(nm) end
    local qty = math.max(1, tonumber(stackSize) or count or 1)
    local rawP = (tonumber(buyoutPrice) and tonumber(buyoutPrice) > 0) and tonumber(buyoutPrice) or (tonumber(minBid) or 0)
    local unitP = rawP > 0 and math.floor(rawP / qty + 0.5) or 0
    local stacks = math.max(1, tonumber(numStacks) or 1)
    queuePendingPost(id, nm, unitP, qty, stacks, "chat")
  end
  if type(PostAuction) == "function" then
    pcall(hooksecurefunc, "PostAuction", onClassicPost)
  elseif type(StartAuction) == "function" then
    pcall(hooksecurefunc, "StartAuction", onClassicPost)
  end
  if type(CancelAuction) == "function" then
    pcall(hooksecurefunc, "CancelAuction", function(index)
      local id, nm, unitP = nil, nil, 0
      if GetAuctionItemInfo then
        local okI, name, _, count, _, _, _, _, minBid, _, buyoutPrice, _, _, _, _, _, _, itemId = pcall(GetAuctionItemInfo, "owner", index)
        if okI then
          id = tonumber(itemId)
          nm = type(name) == "string" and name ~= "" and name or nil
          local qty = math.max(1, tonumber(count) or 1)
          local rawP = (tonumber(buyoutPrice) and tonumber(buyoutPrice) > 0) and tonumber(buyoutPrice) or (tonumber(minBid) or 0)
          unitP = rawP > 0 and math.floor(rawP / qty + 0.5) or 0
        end
      end
      if not id and GetAuctionItemLink then
        local okL, link = pcall(GetAuctionItemLink, "owner", index)
        if okL then id = itemIdFromLink(link) end
      end
      if not id and nm then id = resolveTrackedItemId(nm) end
      queuePendingCancel(nil, id, nm, unitP, "chat")
    end)
  end
  if type(PlaceAuctionBid) == "function" then
    pcall(hooksecurefunc, "PlaceAuctionBid", function(listType, index, bid)
      local id, qty = nil, 1
      if GetAuctionItemInfo then
        local okI, _, _, count, _, _, _, _, _, _, _, _, _, _, _, _, _, itemId = pcall(GetAuctionItemInfo, listType, index)
        if okI then id = tonumber(itemId); qty = math.max(1, tonumber(count) or 1) end
      end
      if not id and GetAuctionItemLink then
        local okL, link = pcall(GetAuctionItemLink, listType, index)
        if okL then id = itemIdFromLink(link) end
      end
      lastAhBuy = { at = now(), itemId = id, qty = qty, copper = tonumber(bid) or 0 }
    end)
  end
  if type(BuyMerchantItem) == "function" then
    pcall(hooksecurefunc, "BuyMerchantItem", function(index, qty)
      local id, stack = nil, 1
      if GetMerchantItemLink then
        local okL, link = pcall(GetMerchantItemLink, index)
        if okL then id = itemIdFromLink(link) end
      end
      if GetMerchantItemInfo then
        local okI, _, _, _, stackCount = pcall(GetMerchantItemInfo, index)
        if okI and tonumber(stackCount) and tonumber(stackCount) > 0 then stack = tonumber(stackCount) end
      end
      if id and isKnownReagent(id) then
        pendingVendorBuy = { at = now(), itemId = id, qty = math.max(1, tonumber(qty) or stack) }
      end
    end)
  end
  if type(TakeInboxMoney) == "function" then
    pcall(hooksecurefunc, "TakeInboxMoney", function(index) pcall(onMailLooted, index) end)
  end
  if type(AutoLootMailItem) == "function" then
    pcall(hooksecurefunc, "AutoLootMailItem", function(index) pcall(onMailLooted, index) end)
  end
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
-- The completed-quest history holds thousands of IDs: looking each title up is the most expensive
-- thing this addon does. It's only needed to learn which quest IDs the weekly quests have (they're
-- then kept in knownWeekly, and QUEST_TURNED_IN catches new turn-ins live), so walk it at most once
-- every 10 minutes, and never from QUEST_LOG_UPDATE (which fires on every bit of quest progress).
local lastHistoryScan = -math.huge
local HISTORY_SCAN_EVERY = 600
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
  if next(need) and force and (gt - lastHistoryScan) >= HISTORY_SCAN_EVERY
    and C_QuestLog and C_QuestLog.GetTitleForQuestID then
    lastHistoryScan = gt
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
      local unloaded = 0
      for _, qid in ipairs(ids) do
        if not next(need) then break end
        local ok, title = pcall(C_QuestLog.GetTitleForQuestID, qid)
        if ok and title == nil then unloaded = unloaded + 1 end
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
      -- Right after login some titles aren't loaded yet: let the next forced check (3 seconds
      -- later, or the JB menu) try again instead of waiting 10 minutes.
      if unloaded > 0 and next(need) then lastHistoryScan = -math.huge end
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
  hookAuctionator()
  hookLedgerApis()
  checkOwned(false)
  checkReps()
  rankPoints.check()
  checkProfs()
  checkMooncloth()
  checkWeeklyQuests(true)
  if RequestRaidInfo then RequestRaidInfo() end
  checkRaids()
  if ns.hunter then ns.hunter.scan() end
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
  if name == "Auctionator" then hookAuctionator(); return end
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
  -- The old list is kept until the next update: an update is often the answer to it.
  if diag.errsFor ~= VERSION then
    if diag.errsFor and ((diag.errs and next(diag.errs)) or diag.luaErrs or diag.redErrs) then
      diag.before = { v = diag.errsFor, errs = diag.errs, luaErrs = diag.luaErrs, redErrs = diag.redErrs, interact = diag.interact }
    end
    diag.errs, diag.luaErrs, diag.redErrs = {}, nil, nil
    diag.errsFor = VERSION
  end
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
  migrateLedger()
  f:UnregisterEvent("ADDON_LOADED")
end

local function warmRecipeItemNames()
  if not me or type(me.recipes) ~= "table" then return end
  for _, code in ipairs({ "T", "E", "L", "LN" }) do
    for _, rec in ipairs(decodeRecipes(me.recipes[code])) do
      if rec.o then resolveItemName(rec.o) end
      for _, m in ipairs(rec.m or {}) do
        if m[1] then resolveItemName(m[1]) end
      end
    end
  end
end

function handlers.PLAYER_ENTERING_WORLD()
  me.level = UnitLevel("player")
  if GetMoney then
    local ok, cur = pcall(GetMoney)
    if ok and type(cur) == "number" then lastMoney = cur end
  end
  warmRecipeItemNames()
  refreshLive()
  if C_Timer and C_Timer.After then
    C_Timer.After(3, function() pcall(checkWeeklyQuests, true) end)
  end
end

handlers.REPLICATE_ITEM_LIST_UPDATE = function()
  armFullScan("REPLICATE_ITEM_LIST_UPDATE")
  pcall(scanUndercutsFromReplicate)
end
handlers.AUCTION_ITEM_LIST_UPDATE = function()
  pcall(scanUndercutsFromClassicList)
end

function handlers.AUCTION_HOUSE_SHOW()
  atAH = true
  ownedLoadedThisVisit = false
  hookAuctionator()
  hookLedgerApis()
  if GetMoney then
    local ok, cur = pcall(GetMoney)
    if ok and type(cur) == "number" then lastMoney = cur end
  end
  -- Lightweight throttled query for our own active auctions (max once per 15s, never a market scan).
  -- Wait for OWNED_AUCTIONS_UPDATED / AUCTION_OWNED_LIST_UPDATE before replacing saved active counts.
  local t = now()
  if (t - lastOwnedQueryAt) >= 15 and not (InCombatLockdown and InCombatLockdown()) then
    lastOwnedQueryAt = t
    if C_AuctionHouse and C_AuctionHouse.QueryOwnedAuctions then
      local okQ = pcall(C_AuctionHouse.QueryOwnedAuctions, {})
      if not okQ then pcall(C_AuctionHouse.QueryOwnedAuctions) end
    elseif GetOwnerAuctionItems then
      pcall(GetOwnerAuctionItems)
    end
  end
end

function handlers.AUCTION_HOUSE_CLOSED()
  atAH = false
  ownedLoadedThisVisit = false
  ownedByAuctionId = {}
  ownedMapLoaded = false
  pendingPosts = {}
  pendingCancels = {}
  lastAhBuy = nil
end

handlers.OWNED_AUCTIONS_UPDATED = function() scanOwnedAuctions(true) end
handlers.AUCTION_OWNED_LIST_UPDATE = function() scanOwnedAuctions(true) end
handlers.AUCTION_HOUSE_AUCTION_CREATED = function(auctionID)
  seenAuctionCreatedEvent = true
  confirmPendingPost("created", auctionID)
end
handlers.AUCTION_CANCELED = function(auctionID)
  seenAuctionCanceledEvent = true
  confirmPendingCancel("canceled", auctionID)
end
handlers.MERCHANT_SHOW = function()
  atMerchant = true
  hookLedgerApis()
  if GetMoney then
    local ok, cur = pcall(GetMoney)
    if ok and type(cur) == "number" then lastMoney = cur end
  end
end
handlers.MERCHANT_CLOSED = function() atMerchant = false; pendingVendorBuy = nil end
handlers.PLAYER_MONEY = recordMoneyDelta
handlers.MAIL_SHOW = function()
  hookLedgerApis()
  mailVisit = { loaded = false, seen = {} }
  refreshInboxCache(true)
end
handlers.MAIL_INBOX_UPDATE = function()
  -- The server has answered: an empty inbox now really is empty.
  if mailVisit then mailVisit.loaded = true end
  refreshInboxCache(true)
end
handlers.MAIL_CLOSED = endMailVisit

function handlers.CHAT_MSG_SYSTEM(msg)
  -- Some system lines arrive as secret strings: we can't read those, so skip them.
  if not me or isSecret(msg) or type(msg) ~= "string" then return end
  if msg == AUCTION_STARTED_STR then
    confirmPendingPost("chat")
    return
  end
  if msg == AUCTION_REMOVED_STR then
    confirmPendingCancel("chat")
    return
  end
  local expiredRaw = msg:match(AUCTION_EXPIRED_PAT)
  if expiredRaw and expiredRaw ~= "" then
    local expName = parseSystemItemName(expiredRaw)
    local itemId = resolveTrackedItemId(expName)
    if itemId then
      local ie = itemMetricEntry(itemId, todayKey(now()), expName)
      if ie then
        local oldP = tonumber(ie.p) or 0
        ie.a = math.max(0, ie.a - 1)
        if ie.a == 0 then ie.p = 0; recheckItemUndercut(ie, oldP) end
      end
      if ns.changed then ns.changed() end
    end
    return
  end
  local soldRaw = msg:match(AUCTION_SOLD_PAT)
  if not soldRaw or soldRaw == "" then return end
  local soldName, qty = parseSystemItemName(soldRaw)
  if not soldName or soldName == "" then return end
  local itemId = resolveTrackedItemId(soldName)
  observeSale({ slot = "c", id = itemId, name = soldName, qty = qty, qtyQ = qty > 1, t = now(),
    rev = estimateSaleRevenue(itemId, qty), q = Q_CHAT })
  if ns.changed then ns.changed() end
end

handlers.UPDATE_INSTANCE_INFO = checkRaids
handlers.BAG_UPDATE_DELAYED = function() checkOwned(false) end
handlers.BANKFRAME_OPENED = function() checkOwned(true) end
handlers.PLAYERBANKSLOTS_CHANGED = function() checkOwned(true) end
handlers.SPELLS_CHANGED = function() checkOwned(false) end
handlers.UPDATE_FACTION = checkReps
handlers.CURRENCY_DISPLAY_UPDATE = rankPoints.queue
handlers.SKILL_LINES_CHANGED = function() checkProfs(); checkMooncloth() end
handlers.TRADE_SKILL_SHOW = function() onTradeSkillEvent(true) end
handlers.TRADE_SKILL_UPDATE = function() onTradeSkillEvent(false) end
handlers.TRADE_SKILL_DATA_SOURCE_READY = function() onTradeSkillEvent(true) end
handlers.TRADE_SKILL_DATA_SOURCE_CHANGED = function() onTradeSkillEvent(true) end
handlers.TRADE_SKILL_LIST_UPDATE = function() onTradeSkillEvent(false) end
handlers.SPELL_UPDATE_COOLDOWN = onSpellCooldownUpdate
handlers.QUEST_LOG_UPDATE = function() checkWeeklyQuests(false) end

function handlers.UNIT_SPELLCAST_SUCCEEDED(unit, _, spellID)
  if not me or isSecret(unit) or isSecret(spellID) or unit ~= "player" then return end
  local isMC = spellID == MOONCLOTH_SPELL
  if not isMC and spellID then
    local name
    if C_Spell and C_Spell.GetSpellInfo then
      local ok, info = pcall(C_Spell.GetSpellInfo, spellID)
      if ok and type(info) == "table" then name = info.name end
    elseif GetSpellInfo then
      local ok, n = pcall(GetSpellInfo, spellID)
      if ok then name = n end
    end
    if type(name) == "string" and name:lower() == "mooncloth" then isMC = true end
  end
  if isMC then
    local t = now()
    me.mooncloth = { known = true, readyAt = t + MOONCLOTH_CD, checkedAt = t }
    say("Mooncloth cooldown started (4 days).")
    if ns.changed then ns.changed() end
  end
end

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
  if ns.hunter then ns.hunter.onQuest(questID) end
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
-- key: what makes it the same error again (without it, its text), so one that repeats with changing
-- details counts up instead of filling the ten places.
local function noteError(event, err, key)
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  if not diag or not diag.errs then return end
  local msg = (event .. ": " .. tostring(err)):sub(1, 300)
  key = key or msg
  local e = diag.errs[key]
  if e then
    e.n = (e.n or 1) + 1
    e.t = now()
    return
  end
  local count = 0
  for _ in pairs(diag.errs) do count = count + 1 end
  if count >= 10 then return end
  diag.errs[key] = { msg = msg, n = 1, t = now() }
end
ns.say, ns.noteError = say, noteError
-- Let Escape or Steam Deck "B" (PAD2) close an addon window without touching UISpecialFrames
-- (avoiding Blizzard panel-manager taint). Other keys/buttons pass straight through.
function ns.makeClosable(frame, onClose)
  if not frame then return end
  local close = onClose or function(self) self:Hide() end
  local function setProp(self, val)
    if self.SetPropagateKeyboardInput and not (InCombatLockdown and InCombatLockdown()) then
      pcall(self.SetPropagateKeyboardInput, self, val)
    end
  end
  if frame.EnableKeyboard then pcall(frame.EnableKeyboard, frame, true) end
  if frame.EnableGamePadButton then pcall(frame.EnableGamePadButton, frame, true) end
  frame:HookScript("OnShow", function(self) setProp(self, true) end)
  frame:SetScript("OnKeyDown", function(self, key)
    if key == "ESCAPE" then
      setProp(self, false)
      close(self)
    else
      setProp(self, true)
    end
  end)
  frame:SetScript("OnGamePadButtonDown", function(self, btn)
    if btn == "PAD2" then
      setProp(self, false)
      close(self)
    else
      setProp(self, true)
    end
  end)
end

-- This character's recorded keys and live status (reps, profs, seal gems, raids, mooncloth, profits, AH ledger), for the checklist window.
ns.ev = function() return ev end
ns.live = function() return me end
ns.refreshLive = refreshLive
ns.fmtCopper = fmtCopper
ns.recalcProfits = recalcProfits
ns.resolveItemName = resolveItemName
ns.itemAhMetrics = getItemAhMetrics
ns.undercutItems = getUndercutItems
ns.formatUndercutShort = formatUndercutShort
ns.todayKey = todayKey
ns.ahDays = function() return me and me.ahDays or {} end
ns.isFullScanArmed = function() return fullScanArmed end

-- The game blocked one of this addon's calls: the "blocked from an action only available to the
-- Blizzard UI" popup. Record which function, and what JB did just before, for the checklist's
-- Diagnostics, so it can be fixed for certain.
local function blocked(kind)
  local toldBlocked = {}
  return function(addon, func)
    if addon ~= "WarlockSixty" then return end
    local ctx = ns.lastAction and ns.lastAction() or ""
    if ns.worth then ns.worth.blocked(tostring(func)) end
    local stones = ns.stones and ns.stones.blocked() -- (one of its own trade calls: nothing to do with the hunt's)
    if not stones and ns.hunt and ns.hunt.blocked then ns.hunt.blocked() end
    noteError(kind, tostring(func) .. (ctx ~= "" and (" (" .. ctx .. ")") or ""), kind .. ": " .. tostring(func))
    -- once per function: a repeating one would flood the chat
    if toldBlocked[func] then return end
    toldBlocked[func] = true
    say("WoW blocked " .. tostring(func) .. ". Saved: it reaches the checklist page's Diagnostics (on your phone) when you log out or /reload.")
  end
end
handlers.ADDON_ACTION_FORBIDDEN = blocked("blocked by WoW")
handlers.ADDON_ACTION_BLOCKED = blocked("blocked in combat")

-- Every error on screen while you play, whoever's it is: this addon can upset WoW's own code, and those
-- errors never pass through here otherwise. Lua errors and red
-- messages, the first few of each with how often. Kept until the addon updates; Diagnostics lists them.
do
local function noteSeen(list, max, text, stack)
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  if type(diag) ~= "table" then return end
  if ns.isSecret and ns.isSecret(text) then text = "(text hidden by WoW)" end
  text = tostring(text):sub(1, 260)
  if type(diag[list]) ~= "table" then diag[list] = {} end
  for _, e in ipairs(diag[list]) do if e.msg == text then e.n = e.n + 1; return end end
  if #diag[list] < max then
    if ns.isSecret and ns.isSecret(stack) then stack = nil end
    table.insert(diag[list], { msg = text, n = 1, s = type(stack) == "string" and stack:gsub("%s+", " "):sub(1, 300) or nil })
  end
end
-- Blizzard's error window hears of every Lua error, shown or not. It's only listened to: replacing the
-- game's error handler would make its window open on this addon's account, which the gamepad code forbids.
if hooksecurefunc and type(ScriptErrorsFrame) == "table" and ScriptErrorsFrame.DisplayMessageInternal then
  pcall(hooksecurefunc, ScriptErrorsFrame, "DisplayMessageInternal", function(_, msg, _, stack) pcall(noteSeen, "luaErrs", 8, msg, stack) end)
end
handlers.UI_ERROR_MESSAGE = function(_, msg) noteSeen("redErrs", 6, msg) end
end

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
  if msg == "profit" or msg == "profits" then
    scanTradeSkillRecipes()
    if not recalcProfits(true, true) then
      local diag = WarlockSixtyDB and WarlockSixtyDB.diag and WarlockSixtyDB.diag.profit or "no data"
      if ns.hunter and ns.hunter.prof.leather() then return end -- it has said why
      say("No profitable Tailoring/Engineering crafts found yet (" .. diag .. "). Open Tailoring & Engineering once, then run an Auctionator full scan.")
    end
    return
  end
  if msg == "ahdebug" or msg == "profit debug" then
    local d = WarlockSixtyDB and WarlockSixtyDB.diag or {}
    say(("AH debug: fullScan=%s | profit=%s | owned=%s | undercut=%s | hooks(proc=%s bus=%s rep=%s mix=%s ref=%s)"):format(
      tostring(d.fullScan or "none"), tostring(d.profit or "none"), tostring(d.owned or "none"), tostring(d.undercut or "none"),
      tostring(aucProcessHooked), tostring(aucBusHooked), tostring(aucReplicateHooked), tostring(aucMixinHooked), tostring(aucFrameRefHooked)))
    local uList = getUndercutItems()
    say(("Tracked active items: %d undercut"):format(#uList))
    return
  end
  if msg == "aim" then
    say(ns.hunt.toggleAim() and "The loot arrow corrects its direction as you walk up: on."
      or "The loot arrow keeps its first direction now. /w60 aim turns the correcting back on.")
    return
  end
  if msg == "pointer" then
    say(ns.togglePointer() and "Disenchant moves the controller pointer to the lowest level item: on."
      or "Disenchant leaves the controller pointer alone now. /w60 pointer turns it back on.")
    return
  end
  if msg == "chart" or msg == "tracker" then
    if ns.checklist and ns.checklist.toggleProfitChart then ns.checklist.toggleProfitChart() end
    return
  end
  local n = 0
  for _ in pairs(ev) do n = n + 1 end
  say("v" .. VERSION .. ": " .. n .. " things recorded on this character" .. (recording() and "" or " (recording is switched off in the JB menu)") .. ". Type /reload to save them for the checklist. /w60 log lists recent quest turn-ins, /w60 list opens the checklist, /w60 menu the JB menu, /w60 tools the tools window, /w60 flag saves what's going on for Claude, /w60 ah the Auctionator lists, /w60 buffs the raid buffs bar, /w60 hunt the hunt list, /w60 profit refreshes the craft profits, /w60 chart opens the daily profit tracker, /w60 pointer switches the Disenchant pointer off or on.")
end
