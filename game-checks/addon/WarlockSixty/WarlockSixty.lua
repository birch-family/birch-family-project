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
local VERSION = "1.7.4"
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

local function checkMooncloth()
  if not me then return end
  local t = now()
  local found, rem = false, nil
  -- 1. Modern TradeSkill API (works anytime once Tailoring recipe data is loaded).
  if C_TradeSkillUI and C_TradeSkillUI.GetRecipeCooldown then
    local ok, cd = pcall(C_TradeSkillUI.GetRecipeCooldown, MOONCLOTH_SPELL)
    if ok and type(cd) == "number" and cd > 0 then
      found, rem = true, cd
    end
  end
  -- 2. Classic TradeSkill window API (exact cooldown whenever Tailoring is open).
  if not found and GetNumTradeSkills and GetTradeSkillInfo and GetTradeSkillCooldown then
    local okN, n = pcall(GetNumTradeSkills)
    if okN and type(n) == "number" and n > 0 then
      for i = 1, n do
        local okI, name, kind = pcall(GetTradeSkillInfo, i)
        if okI and kind ~= "header" and type(name) == "string" and name:lower():find("mooncloth", 1, true) then
          local okC, cd = pcall(GetTradeSkillCooldown, i)
          if okC then
            found = true
            rem = (type(cd) == "number" and cd > 0) and cd or 0
          end
          break
        end
      end
    end
  end
  -- 3. Direct spell cooldown fallback (works without opening Tailoring if the client exposes spell 18560).
  if not found then
    local s, d = 0, 0
    if C_Spell and C_Spell.GetSpellCooldown then
      local ok, info = pcall(C_Spell.GetSpellCooldown, MOONCLOTH_SPELL)
      if ok and type(info) == "table" then
        s, d = tonumber(info.startTime) or 0, tonumber(info.duration) or 0
      end
    elseif GetSpellCooldown then
      local ok, st, du = pcall(GetSpellCooldown, MOONCLOTH_SPELL)
      if ok then s, d = tonumber(st) or 0, tonumber(du) or 0 end
    end
    local gt = (GetTime and GetTime()) or 0
    if s > 0 and d > 60 and (s + d) > gt then
      found, rem = true, (s + d) - gt
    elseif (IsPlayerSpell and IsPlayerSpell(MOONCLOTH_SPELL)) or (IsSpellKnown and IsSpellKnown(MOONCLOTH_SPELL)) then
      found, rem = true, 0
    end
  end
  if found then
    local readyAt = (rem and rem > 0) and math.floor(t + rem + 0.5) or 0
    me.mooncloth = { known = true, readyAt = readyAt, checkedAt = t }
    if ns.changed then ns.changed() end
  end
end

-- ---------- Auctionator craft profit top-3 (Tailoring & Engineering) ----------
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

-- Compact recipe cache ("outId:yield:matId x qty,..." joined by ";") keeps SavedVariables tiny (<15 KB).
local memNames = {}
local function rememberName(id, name)
  if id and type(name) == "string" and name ~= "" then memNames[id] = name end
end

local function resolveItemName(id)
  return (id and memNames[id]) or itemNameById(id)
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

local function recalcProfits(announce)
  if not me then return false end
  local cache = me.recipes
  local listT = type(cache) == "table" and decodeRecipes(cache.T) or {}
  local listE = type(cache) == "table" and decodeRecipes(cache.E) or {}
  local tN, eN = #listT, #listE
  local api = aucApi()
  if not api then
    noteProfitDiag(("T=%d E=%d auc=missing"):format(tN, eN))
    return false
  end
  if tN + eN == 0 then
    noteProfitDiag("T=0 E=0 (open Tailoring & Engineering once)")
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
              -- Cap single-scan price spikes to 115% of recent mean so overpriced bait listings don't hijack top 3.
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
                -- Append required purchase count to each AH search term (e.g. "Mithril Casing 2").
                for idx, mName in ipairs(ahNames) do
                  ahNames[idx] = mName .. " " .. (ahQty[mName] or 1)
                end
                local liq, demand = scoreLiquidity(hist, classID, stackCount)
                ranked[#ranked + 1] = {
                  itemId = rec.o,
                  name = recName or ("Item " .. rec.o),
                  prof = PROF_LABELS[profCode] or profCode,
                  profit = netProfit,
                  sell = effSell * yield,
                  cost = cost,
                  score = math.floor(netProfit * liq + 0.5),
                  demand = demand,
                  ah = ahNames,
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

  local top, names = {}, {}
  for i = 1, math.min(3, #ranked) do
    local r = ranked[i]
    r.id = "profit-" .. i
    r.score = nil -- keep SavedVariables compact
    top[i] = r
    names[i] = r.name .. " (+" .. fmtCopper(r.profit) .. ")"
  end
  me.profits = top
  me.profitsAt = now()
  noteProfitDiag(("T=%d E=%d sell=%d excl=%d stale=%d matMiss=%d prof=%d top=%d"):format(
    tN, eN, sellHits, skippedExcl, skippedStale, matMiss, #ranked, #top))
  if announce and #top > 0 then
    say("Top craft profits updated: " .. table.concat(names, ", ") .. ".")
  end
  if ns.checklist and ns.checklist.reload then ns.checklist.reload() end
  if ns.changed then ns.changed() end
  return #top > 0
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

local function scanModernRecipes()
  if not (C_TradeSkillUI and C_TradeSkillUI.GetAllRecipeIDs) then return nil end
  local okIds, ids = pcall(C_TradeSkillUI.GetAllRecipeIDs)
  if not okIds or type(ids) ~= "table" or #ids == 0 then return nil end

  local list = {}
  for _, rid in ipairs(ids) do
    if #list >= MAX_CACHED_RECIPES then break end
    local info
    if C_TradeSkillUI.GetRecipeInfo then
      local okI, r = pcall(C_TradeSkillUI.GetRecipeInfo, rid)
      if okI and type(r) == "table" then info = r end
    end
    if not info or info.learned == true then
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
        if okCd and type(cd) == "number" and cd > 3600 then longCd = true end
      end
      if outId and #mats > 0 and not longCd and itemBindType(outId) ~= 1 and not isExcludedCraft(outId, rName or itemNameById(outId)) then
        rememberName(outId, rName or itemNameById(outId))
        list[#list + 1] = { o = outId, y = yield, m = mats }
      end
    end
  end
  return list
end

local function scanClassicRecipes()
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
      if outId and itemBindType(outId) ~= 1 and not isExcludedCraft(outId, rName) then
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
  local list = scanModernRecipes()
  if not list or #list == 0 then list = scanClassicRecipes() end
  if list and #list > 0 then
    me.recipes = me.recipes or {}
    me.recipes[code] = encodeRecipes(list)
    recalcProfits(false)
  end
end

local scanPending = false
local function onTradeSkillEvent()
  checkMooncloth()
  scanTradeSkillRecipes()
  if not scanPending and C_Timer and C_Timer.After then
    scanPending = true
    C_Timer.After(0.2, function()
      scanPending = false
      pcall(checkMooncloth)
      pcall(scanTradeSkillRecipes)
    end)
  end
end

local aucRegistered, aucPending = false, false
local function hookAuctionator()
  if aucRegistered then return end
  local api = aucApi()
  if not api or type(api.RegisterForDBUpdate) ~= "function" then return end
  local ok = pcall(api.RegisterForDBUpdate, "WarlockSixty", function()
    -- Coalesce rapid updates during a full AH scan into a single profit recalculation.
    if C_Timer and C_Timer.After then
      if aucPending then return end
      aucPending = true
      C_Timer.After(1, function()
        aucPending = false
        pcall(recalcProfits, true)
      end)
    else
      pcall(recalcProfits, true)
    end
  end)
  if ok then aucRegistered = true end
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
  hookAuctionator()
  checkOwned(false)
  checkReps()
  checkProfs()
  checkMooncloth()
  recalcProfits(false)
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
  if name == "Auctionator" then hookAuctionator(); if me then recalcProfits(false) end; return end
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
handlers.SKILL_LINES_CHANGED = function() checkProfs(); checkMooncloth() end
handlers.TRADE_SKILL_SHOW = onTradeSkillEvent
handlers.TRADE_SKILL_UPDATE = onTradeSkillEvent
handlers.TRADE_SKILL_DATA_SOURCE_READY = onTradeSkillEvent
handlers.TRADE_SKILL_DATA_SOURCE_CHANGED = onTradeSkillEvent
handlers.TRADE_SKILL_LIST_UPDATE = onTradeSkillEvent
handlers.SPELL_UPDATE_COOLDOWN = checkMooncloth
handlers.QUEST_LOG_UPDATE = function() checkWeeklyQuests(false) end

function handlers.UNIT_SPELLCAST_SUCCEEDED(unit, _, spellID)
  if unit ~= "player" or not me then return end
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

-- This character's recorded keys and live status (reps, profs, seal gems, raids, mooncloth, profits), for the checklist window.
ns.ev = function() return ev end
ns.live = function() return me end
ns.refreshLive = refreshLive
ns.fmtCopper = fmtCopper
ns.recalcProfits = recalcProfits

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
  if msg == "profit" or msg == "profits" then
    scanTradeSkillRecipes()
    if not recalcProfits(true) then
      local diag = WarlockSixtyDB and WarlockSixtyDB.diag and WarlockSixtyDB.diag.profit or "no data"
      say("No profitable Tailoring/Engineering crafts found yet (" .. diag .. "). Open Tailoring & Engineering once, then run an Auctionator full scan.")
    end
    return
  end
  local n = 0
  for _ in pairs(ev) do n = n + 1 end
  say("v" .. VERSION .. ": " .. n .. " things recorded on this character" .. (recording() and "" or " (recording is switched off in the JB menu)") .. ". Type /reload to save them for the checklist. /w60 log lists recent quest turn-ins, /w60 list opens the checklist, /w60 menu the JB menu, /w60 ah the Auctionator lists, /w60 buffs the raid buffs bar, /w60 profit refreshes top 3 craft profits.")
end
