-- Hunter characters (part of JB Warlock Sixty). On a Hunter the in-game checklist shows the leveling
-- route in Data.lua (ns.HUNTER, from src/hunter.js) instead of the level 60 Warlock list, and the
-- buffs bar shows Hunter boxes (RaidBuffs.lua). This file keeps the route's quest progress.
--
-- Progress lives on the character (WarlockSixtyDB.chars[name].qdone, and its own ticks in .checks),
-- so a Hunter's ticks never reach the Warlock's checklist or the page.
--
-- Cheap by design: the game's completed-quest flags are read for the route's quests only (about a
-- hundred IDs, never the whole history) at login, and one quest at a time as you turn them in.

local _, ns = ...
ns = ns or {}

local H = {}
ns.hunter = H

local function me() return ns.live and ns.live() or nil end

--- True on a Hunter: the checklist and buffs bar then use the Hunter route and boxes.
function H.active()
  local c = me()
  return type(c) == "table" and c.class == "HUNTER"
end

--- The checklist the in-game window shows on this character.
function H.data() return ns.HUNTER end

-- Every quest ID the route lists, so a turn-in of any other quest costs nothing.
local listed
local function routeQuests()
  if listed then return listed end
  listed = {}
  local d = ns.HUNTER
  for _, item in ipairs((d and d.ITEMS) or {}) do
    for _, q in ipairs(item.qs or {}) do listed[q.q] = true end
  end
  return listed
end

local function flaggedDone(q)
  local fn = (C_QuestLog and C_QuestLog.IsQuestFlaggedCompleted) or IsQuestFlaggedCompleted
  if not fn then return false end
  local ok, done = pcall(fn, q)
  return ok and done == true
end

local function store()
  local c = me()
  if not c then return nil end
  if type(c.qdone) ~= "table" then c.qdone = {} end
  return c.qdone
end

--- At login: every route quest the game already has as completed (also from before this addon).
function H.scan()
  if not H.active() then return end
  local done = store()
  if not done then return end
  for q in pairs(routeQuests()) do
    if not done[q] and flaggedDone(q) then done[q] = true end
  end
end

--- A quest was turned in: count it if the route lists it.
function H.onQuest(q)
  if not H.active() or type(q) ~= "number" or not routeQuests()[q] then return end
  local done = store()
  if done and not done[q] then
    done[q] = true
    if ns.changed then ns.changed() end
  end
end

function H.questDone(q)
  local c = me()
  return type(c) == "table" and type(c.qdone) == "table" and c.qdone[q] == true
end

--- A hub item's progress: quests to take done, quests to take, and the first one still open.
function H.progress(item)
  local done, total, nextQ = 0, 0, nil
  for _, q in ipairs((item and item.qs) or {}) do
    if q.take then
      total = total + 1
      if H.questDone(q.q) then done = done + 1 elseif not nextQ then nextQ = q end
    end
  end
  return done, total, nextQ
end

--- The character's own checklist ticks (a Hunter's never mix with the Warlock's).
function H.checks()
  local c = me()
  if not c then return {} end
  if type(c.checks) ~= "table" then c.checks = {} end
  return c.checks
end

-- ---------- Professions: Leatherworking and Enchanting 1-300 ----------
-- The routes are ns.PROFS (Data.lua, from src/professions.js: Wowhead's Forever planner, Easiest plan). A Hunter
-- checklist item with prof shows the skill, the step for it and the next ones, what they still
-- need against what's in the bags and bank, and makes an Auctionator list of the rest. Same rules
-- as nextSteps() in src/professions.js. Item counts are read only when the list is drawn.

local P = {}
H.prof = P

--- The character's skill in a profession (from the skill list read at login and on skill-ups):
--- rank, cap and whether it's learned.
function P.skill(key)
  local d = ns.PROFS and ns.PROFS[key]
  local c = me()
  if not d or type(c) ~= "table" or type(c.profs) ~= "table" then return 0, 0, false end
  local want = d.name:lower()
  for _, p in ipairs(c.profs) do
    if type(p.name) == "string" and p.name:lower() == want then
      return tonumber(p.rank) or 0, tonumber(p.max) or 0, true
    end
  end
  return 0, 0, false
end

--- The index of the step for this skill (the first that still raises it); past the end at 300.
function P.stepAt(key, skill)
  local steps = ns.PROFS[key].steps
  for i, s in ipairs(steps) do
    if s.to > skill then return i end
  end
  return #steps + 1
end

--- Crafts left in a step at this skill: the guide's count, scaled by the points still to gain.
function P.craftsLeft(s, skill)
  if not s.n or s.n == 0 then return 0 end
  if skill <= s.from then return s.n end
  return math.max(1, math.ceil(s.n * (s.to - skill) / (s.to - s.from)))
end

local function have(id)
  local fn = (C_Item and C_Item.GetItemCount) or GetItemCount
  if not fn then return 0 end
  local ok, n = pcall(fn, id, true) -- true: the bank too
  return ok and tonumber(n) or 0
end
P.have = have

--- The next steps from this skill (each with left: crafts still to make, and mats with need and
--- have), and the Auction House list: every material that isn't sold by a vendor, less what you have.
--- A step's rod (step.tool, enchanting) adds its materials once, flagged tool, until the rod is in
--- the bags or bank; rod is then true on the step's entry.
function P.next(key, skill, count)
  local d = ns.PROFS and ns.PROFS[key]
  if not d then return {}, {} end
  local vendor = ns.PROFS.VENDOR or {}
  local at = P.stepAt(key, skill)
  local out, order, need = {}, {}, {}
  for i = at, math.min(#d.steps, at + (count or ns.PROFS.SHOW or 5) - 1) do
    local s = d.steps[i]
    local left = (i == at) and P.craftsLeft(s, skill) or s.n
    local mats = {}
    local function add(m, n, tool)
      local e = { id = m.id, t = m.t, need = n, have = have(m.id), vendor = vendor[m.id] == true, tool = tool }
      mats[#mats + 1] = e
      if not e.vendor then
        if not need[m.id] then order[#order + 1] = m.id; need[m.id] = { id = m.id, t = m.t, need = 0, have = e.have } end
        need[m.id].need = need[m.id].need + n
      end
    end
    for _, m in ipairs(s.mats) do add(m, (s.n > 0) and math.ceil(m.n * left / s.n) or 0) end
    local rod = s.tool ~= nil and have(s.tool.id) <= 0
    if rod then
      for _, m in ipairs(s.tool.mats) do add(m, m.n, true) end
    end
    out[#out + 1] = { step = s, left = left, mats = mats, rod = rod }
  end
  local shop = {}
  for _, id in ipairs(order) do
    local e = need[id]
    e.buy = math.max(0, e.need - e.have)
    if e.buy > 0 then shop[#shop + 1] = e end
  end
  return out, shop
end

--- What to do about the skill cap: nil, or the trainer rank to learn next (when the skill has
--- reached its cap below 300).
function P.capNote(rank, cap)
  if cap <= 0 or cap >= 300 or rank < cap then return nil end
  for _, r in ipairs((ns.PROFS and ns.PROFS.RANKS) or {}) do
    if r.cap > cap then
      return ("Skill capped at %d: train %s at a trainer (needs level %d)."):format(cap, r.name, r.level)
    end
  end
end

--- The Auctionator list for a profession item: its next steps' materials to buy, with counts.
function P.list(item)
  local d = ns.PROFS and ns.PROFS[item.prof]
  if not d then return nil end
  local rank = P.skill(item.prof)
  local _, shop = P.next(item.prof, rank)
  local list = { t = d.name, ahn = "JB: " .. d.name .. " next " .. tostring(ns.PROFS.SHOW or 5), ah = {}, ahq = {} }
  for _, e in ipairs(shop) do
    list.ah[#list.ah + 1] = e.t
    list.ahq[#list.ahq + 1] = e.buy
  end
  return list, shop
end

--- The AH list button of a profession item.
function P.shop(item)
  local list = P.list(item)
  if not list then return end
  if #list.ah == 0 then
    if ns.say then ns.say("Nothing to buy for the next crafts: you have every Auction House material (vendor thread, dye and salt aside).") end
    return
  end
  if ns.shopping then ns.shopping.make(list) end
end

-- ---------- Minimap: which tracked dots count for a quest ----------
-- WoW draws the tracking dots itself (Track Beasts and the like), and an addon can't mark one dot or
-- read where an untargeted mob is. What it can do: when you hover dots, the game's tooltip lists
-- their names, and under each name that an open quest wants, this adds a line with an icon:
--   sword: kill it ("Kobold Vermin slain: 3/10");
--   bag: it drops (or is) a quest item: learned the first time you loot one from it, or a node
--     with the item's own name (herbs, ore); a shared word ("Plainstrider Beak") says "probably";
--   paw: "Tame a ..." (the Hunter pet quests);
--   quest mark: any other objective that names it.
-- Hunter only. The quest log is read again only after it changes, and only when a tooltip needs it.

local M = {}
H.map = M

local ICON = {
  kill = "Interface\\Icons\\INV_Sword_04",
  loot = "Interface\\Icons\\INV_Misc_Bag_08",
  tame = "Interface\\Icons\\Ability_Hunter_BeastTaming",
  other = "Interface\\GossipFrame\\AvailableQuestIcon",
}
local VERB = { kill = "Kill", loot = "Collect", tame = "Tame", other = "Quest" }
local STOP = { young = true, elder = true, greater = true, lesser = true, large = true, small = true, mottled = true,
  dire = true, giant = true, wild = true, rabid = true, ornery = true, adult = true, plains = true, mountain = true,
  forest = true, savage = true, venomous = true, raging = true, corrupted = true }

local objectives, dirty = {}, true

-- Forever (like retail since Midnight) can hide who a mob is from addons, in combat or a dungeon: the
-- value comes back "secret", and comparing it or using it as a table key is an error. These read a
-- unit safely: a hidden answer is nil (or false).
local function plain(v)
  if v ~= nil and ns.isSecret and ns.isSecret(v) then return nil end
  return v
end
local function text(fn, unit)
  if not fn or not unit then return nil end
  local ok, v = pcall(fn, unit)
  v = ok and plain(v) or nil
  return type(v) == "string" and v ~= "" and v or nil
end
local function guidOf(unit) return text(UnitGUID, unit) end
local function nameOf(unit) return text(UnitName, unit) end
local function is(fn, ...)
  if not fn then return false end
  local ok, v = pcall(fn, ...)
  return ok and plain(v) and true or false
end
local function markOf(unit)
  if not GetRaidTargetIndex then return nil end
  local ok, k = pcall(GetRaidTargetIndex, unit)
  return ok and tonumber((plain(k))) or nil
end
M.plain, M.guidOf, M.nameOf, M.is, M.markOf = plain, guidOf, nameOf, is, markOf

-- Your pet, anyone's pet or minion, or a unit you can't attack: never a quest mob. A tamed pet
-- keeps its creature's name ("Sunscale Scytheclaw") until renamed, so its name alone would match.
local function notAMob(unit)
  if is(UnitIsUnit, unit, "pet") or is(UnitPlayerControlled, unit) then return true end
  if UnitCanAttack then
    local ok, can = pcall(UnitCanAttack, "player", unit)
    -- hidden from addons: not known to be friendly, so it isn't ruled out
    if ok and not (ns.isSecret and ns.isSecret(can)) and not can then return true end
  end
  return false
end
M.notAMob = notAMob

--- "Kobold Vermin slain: 3/10" or "3/10 Kobold Vermin slain" -> "Kobold Vermin", 3, 10;
--- "Tame a Large Crag Boar" -> the text.
function M.parse(text)
  text = text:gsub("%s*%(Complete%)%s*$", "")
  local have, need, name = text:match("^(%d+)%s*/%s*(%d+)%s+(.-)%s*$")
  if not name then name, have, need = text:match("^(.-):%s*(%d+)%s*/%s*(%d+)%s*$") end
  name = (name or text):gsub("%s+slain$", ""):gsub("%s+killed$", "")
  return name, tonumber(have), tonumber(need)
end

local function kindOf(t, text)
  if t == "monster" then return "kill" end
  if t == "item" then return "loot" end
  if text:lower():find("%s+slain") then return "kill" end
  if text:lower():find("^tame ") or text:lower():find(" tamed") then return "tame" end
  return "other"
end

local function addObjective(out, title, text, t, finished, have, need)
  if type(text) ~= "string" or text == "" or finished then return end
  local name, h, n = M.parse(text)
  out[#out + 1] = { quest = title, text = text, name = name, lower = name:lower(), kind = kindOf(t, text),
    have = have or h, need = need or n }
end

--- Every unfinished objective in the quest log: { quest, text, name, lower, kind, have, need }.
function M.read()
  local out = {}
  M.api = "none"
  if C_QuestLog and C_QuestLog.GetNumQuestLogEntries and C_QuestLog.GetInfo and C_QuestLog.GetQuestObjectives then
    M.api = "C_QuestLog"
    local okN, n = pcall(C_QuestLog.GetNumQuestLogEntries)
    for i = 1, (okN and tonumber(n)) or 0 do
      local ok, info = pcall(C_QuestLog.GetInfo, i)
      if ok and type(info) == "table" and not info.isHeader and info.questID then
        local okO, objs = pcall(C_QuestLog.GetQuestObjectives, info.questID)
        for _, o in ipairs((okO and objs) or {}) do
          addObjective(out, info.title, o.text, o.type, o.finished, o.numFulfilled, o.numRequired)
        end
      end
    end
  elseif GetNumQuestLogEntries and GetQuestLogTitle and GetNumQuestLeaderBoards and GetQuestLogLeaderBoard then
    M.api = "GetQuestLogLeaderBoard"
    local okN, n = pcall(GetNumQuestLogEntries)
    for i = 1, (okN and tonumber(n)) or 0 do
      local ok, title, _, _, isHeader = pcall(GetQuestLogTitle, i)
      if ok and not isHeader and title then
        local okB, nb = pcall(GetNumQuestLeaderBoards, i)
        for j = 1, (okB and tonumber(nb)) or 0 do
          local okL, text, t, finished = pcall(GetQuestLogLeaderBoard, j, i)
          if okL then addObjective(out, title, text, t, finished) end
        end
      end
    end
  end
  return out
end

local function noteRead(list)
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  if not diag then return end
  local n = { kill = 0, loot = 0, tame = 0, other = 0 }
  for _, o in ipairs(list) do n[o.kind] = n[o.kind] + 1 end
  diag.questRead = ("%d open objectives via %s: %d kill, %d collect, %d tame, %d other%s"):format(#list,
    tostring(M.api), n.kill, n.loot, n.tame, n.other, list[1] and (' (first: "' .. list[1].text .. '")') or "")
end

local function current()
  if dirty then
    objectives, dirty = M.read(), false
    noteRead(objectives)
  end
  return objectives
end

-- Learned drops (all characters): quest item name (lower case) -> { mob name = true }.
local function drops()
  if type(WarlockSixtyDB) ~= "table" then return {} end
  if type(WarlockSixtyDB.questDrops) ~= "table" then WarlockSixtyDB.questDrops = {} end
  return WarlockSixtyDB.questDrops
end

local function words(s)
  local w = {}
  for word in s:lower():gmatch("[%a']+") do
    if #word >= 4 and not STOP[word] then w[word] = true end
  end
  return w
end

--- What an open quest wants with a unit of this name: a list of { kind, o (the objective), maybe }.
function M.match(unitName)
  local out = {}
  if type(unitName) ~= "string" or unitName == "" then return out end
  local lower = unitName:lower()
  local learned = drops()
  local mine
  for _, o in ipairs(current()) do
    if o.kind == "kill" then
      if o.lower == lower then out[#out + 1] = { kind = "kill", o = o } end
    elseif o.kind == "loot" then
      local from = learned[o.lower]
      if o.lower == lower or (type(from) == "table" and from[unitName]) then
        out[#out + 1] = { kind = "loot", o = o }
      else
        mine = mine or words(unitName)
        for w in pairs(words(o.name)) do
          if mine[w] or mine[(w:gsub("s$", ""))] then out[#out + 1] = { kind = "loot", o = o, maybe = true }; break end
        end
      end
    elseif o.text:lower():find(lower, 1, true) then
      out[#out + 1] = { kind = o.kind, o = o }
    end
  end
  return out
end

-- What the game itself says. A mob's own tooltip lists the open objectives it counts for (that covers
-- groups like "Centaur slain", and drops nobody has looted yet), so it's read once per mob name until
-- the quest log changes. Whether Forever's tooltips do this for kills, and for drops, isn't documented,
-- so each is trusted to rule a guess out only after it has been seen to work (WarlockSixtyDB.tipQuests).
local wants = {} -- mob name -> its match, or false
local function trusted(kind)
  local t = type(WarlockSixtyDB) == "table" and WarlockSixtyDB.tipQuests
  return type(t) == "table" and t[kind] == true
end

--- The open objective this mob's tooltip lists: a match, false (none listed) or nil (can't be read now).
function M.ask(unit)
  if not (C_TooltipInfo and C_TooltipInfo.GetUnit) then return nil end
  local ok, data = pcall(C_TooltipInfo.GetUnit, unit)
  local lines = ok and type(plain(data)) == "table" and plain(data.lines)
  if type(lines) ~= "table" or #lines == 0 then return nil end
  for _, l in ipairs(lines) do
    local t = type(l) == "table" and l.leftText
    if t ~= nil and plain(t) == nil then return nil end
    if type(t) == "string" then
      t = t:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", ""):gsub("^%s*%-?%s*", "")
      local name, _, need = M.parse(t)
      for _, o in ipairs(current()) do
        if (need and o.lower == name:lower()) or o.text:lower() == t:lower() then
          if type(WarlockSixtyDB) == "table" then
            if type(WarlockSixtyDB.tipQuests) ~= "table" then WarlockSixtyDB.tipQuests = {} end
            WarlockSixtyDB.tipQuests[o.kind] = true
          end
          return { kind = o.kind, o = o, game = true }
        end
      end
    end
  end
  return false
end

--- The game's yes/no "this mob counts for an open quest" (it works on a mob whose name is hidden).
function M.related(unit)
  return is(C_QuestLog and C_QuestLog.UnitIsRelatedToActiveQuest, unit)
end
local function someQuest()
  return { kind = "other", game = true, o = { quest = "quest", text = "Counts for an open quest", name = "quest mob", lower = "quest mob", kind = "other" } }
end

-- The best match for a mob: sure by name or learned drop, else what its tooltip says, else the game's
-- yes/no, else a guess from a shared word (dropped once tooltips are known to list drops and this one doesn't).
local function bestMatch(unit, name)
  if wants[name] ~= nil then return wants[name] or nil end
  local best, guess
  for _, m in ipairs(M.match(name)) do
    if not m.maybe then best = best or m else guess = guess or m end
  end
  local says = M.ask(unit)
  if not best and says then best = says end
  if not best and says == false and guess and trusted("loot") then guess = nil end
  if not best and not guess and not (says == false and trusted("kill")) and M.related(unit) then best = someQuest() end
  best = best or guess
  -- a tooltip that couldn't be read just now is asked again next time
  if says ~= nil or not (C_TooltipInfo and C_TooltipInfo.GetUnit) then wants[name] = best or false end
  return best
end

--- The tooltip line for one match.
function M.line(unitName, m, named)
  local o = m.o
  local count = o.need and (" %d/%d"):format(o.have or 0, o.need) or ""
  local what = (m.kind == "kill" or m.kind == "tame") and unitName or o.name
  if m.kind == "other" then what = o.text end
  return ("|T%s:14:14|t |cffffd100%s|r %s%s%s%s |cffaaaaaa· %s|r"):format(ICON[m.kind], VERB[m.kind], what,
    m.kind == "other" and "" or count, m.maybe and " |cffaaaaaa(probably drops)|r" or "",
    (named and m.kind == "loot") and (" |cffaaaaaafrom " .. unitName .. "|r") or "", tostring(o.quest or "quest"))
end

-- The names a minimap tooltip lists (one per line; the game may add icons or colours to them).
local function names(tip)
  local out = {}
  local n = (tip.NumLines and tonumber(tip:NumLines())) or 0
  local base = tip.GetName and tip:GetName() or "GameTooltip"
  for i = 1, n do
    local fs = _G[base .. "TextLeft" .. i]
    local t = fs and fs.GetText and fs:GetText()
    if type(t) == "string" then
      for part in t:gmatch("[^\n]+") do
        part = part:gsub("|T.-|t", ""):gsub("|A.-|a", ""):gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", "")
        part = part:gsub("^%s+", ""):gsub("%s+$", "")
        if part ~= "" then out[#out + 1] = part end
      end
    end
  end
  return out
end

local lastSeen
local function note(seen)
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  if diag and seen ~= lastSeen then
    lastSeen = seen
    diag.minimap = seen
  end
end

--- Adds the quest lines to a minimap tooltip. Returns how many it added.
function M.annotate(tip)
  if not tip or not tip.GetOwner then return 0 end
  local owner = tip:GetOwner()
  if owner ~= Minimap then
    local oname = owner and owner.GetName and owner:GetName()
    if not (type(oname) == "string" and oname:find("^Minimap")) then return 0 end
  end
  if not H.active() then return 0 end
  -- once per text the game sets: SetText can show the tooltip (OnShow) before its hook runs
  local base = tip.GetName and tip:GetName() or "GameTooltip"
  local first = _G[base .. "TextLeft1"]
  first = first and first.GetText and first:GetText()
  local n = (tip.NumLines and tonumber(tip:NumLines())) or 0
  if tip.jbMapFirst == first and tip.jbMapLines == n then return 0 end
  local list = names(tip)
  if #list == 0 then return 0 end
  local lines = {}
  for _, unitName in ipairs(list) do
    for _, m in ipairs(M.match(unitName)) do lines[#lines + 1] = M.line(unitName, m, #list > 1) end
  end
  note(("%d names (%s): %d quest lines"):format(#list, table.concat(list, ", "):sub(1, 120), #lines))
  for _, l in ipairs(lines) do tip:AddLine(l, 1, 1, 1) end
  tip.jbMapFirst, tip.jbMapLines = first, n + #lines
  if #lines > 0 and tip.Show then tip:Show() end
  return #lines
end

-- Names of mobs seen near you this session, by GUID, so a corpse you loot can be named even when
-- it isn't your target (gamepad soft targeting loots without targeting).
local guidName, guidN = {}, 0
local recent = {} -- their names, newest first (a dozen), to suggest for the hunt list
local function remember(unit)
  local guid, name = guidOf(unit), nameOf(unit)
  if not guid or not name or guidName[guid] then return end
  if guidN > 500 then guidName, guidN = {}, 0 end
  guidName[guid], guidN = name, guidN + 1
  if is(UnitIsPlayer, unit) or notAMob(unit) then return end
  for i, n in ipairs(recent) do if n == name then table.remove(recent, i); break end end
  table.insert(recent, 1, name)
  recent[13] = nil
end
M.remember = remember
--- Names of the mobs that last came near, newest first.
function M.recent() return recent end
--- The open objectives (read from the quest log only after it changed), and the learned drops.
function M.open() return current(), drops() end

-- The dead mob a loot slot came from: the game's loot source, else a dead target or soft-interact unit.
-- Returns the name and how it was found, or nil and why not (for Diagnostics).
local function lootMob(slot)
  local why = GetLootSourceInfo and "loot source unseen" or "no GetLootSourceInfo"
  if GetLootSourceInfo then
    local ok, guid = pcall(GetLootSourceInfo, slot)
    if ok and guid and guidName[guid] then return guidName[guid], "loot source" end
    if not (ok and guid) then why = "loot source empty" end
  end
  for _, u in ipairs({ "target", "softinteract" }) do
    local okE, e = pcall(UnitExists or function() end, u)
    if okE and e and UnitIsDead and UnitIsDead(u) then
      local name = UnitName and UnitName(u)
      if type(name) == "string" and name ~= "" then return name, "dead " .. u end
    end
  end
  return nil, why .. ", no dead target"
end

--- A quest item was looted: remember which mob it came from.
function M.onLoot()
  if not H.active() or not GetNumLootItems or not GetLootSlotInfo then return end
  local want = {}
  for _, o in ipairs(current()) do
    if o.kind == "loot" then want[o.lower] = true end
  end
  if not next(want) then return end
  local okN, n = pcall(GetNumLootItems)
  for slot = 1, (okN and tonumber(n)) or 0 do
    local ok, _, item = pcall(GetLootSlotInfo, slot)
    if ok and type(item) == "string" and want[item:lower()] then
      local mob, how = lootMob(slot)
      local diag = WarlockSixtyDB and WarlockSixtyDB.diag
      if diag then diag.questLoot = ("%s from %s (%s)"):format(item, tostring(mob or "?"), how) end
      if mob then
        local d = drops()
        d[item:lower()] = d[item:lower()] or {}
        if not d[item:lower()][mob] then
          d[item:lower()][mob] = true
          wants = {}
          if M.onStatus then pcall(M.onStatus) end
        end
      end
    end
  end
end

function M.questsChanged()
  dirty = true
  wants = {}
  if M.onStatus then pcall(M.onStatus) end
end

-- ---------- Nearby quest mobs: a sound and a raid marker ----------
-- When a mob an open quest wants comes near (its nameplate appears, about 40 yards; or you mouse
-- over, target or soft-target it), play a short sound once for it (not in combat, at most every 3
-- seconds) and arm the marker key for it with the first free raid marker: star, diamond, circle, ... skull.
-- WoW (Forever) doesn't let an addon place a marker by itself, only from a key you press: the
-- secure button JBQuestMark places it, from a key bound in the checklist header. On the Steam Deck
-- one button you press often (A) can also send that key. WoW freezes the button in combat, so it's
-- disarmed when combat starts and armed again when it ends.
-- Learned drops, kill/tame/other objectives and "probably drops" guesses all count (most quests here
-- are collect quests, and a drop is only learned once you loot one).
-- Both have an on/off in the checklist header (opt().qSoundOff, opt().qMarkOff).
-- The markers are the extra: Hunt.lua draws the addon's own icon over every quest mob with no key
-- press. The key puts the skull on a mob from the hunt list first (any character), and with nothing
-- to mark it looks for one farther off than nameplates reach (/targetexact).

local heard, marked, seen, wantedSeen, seenN = {}, {}, {}, {}, 0
local pending, order = {}, {} -- quest mobs waiting for the marker key: guid -> true, and oldest first
local lastToken = {} -- guid -> the unit token it was last seen with (a nameplate preferred)
local plateUnits = {} -- nameplate unit tokens showing now, from the game's added/removed events
local armed, markBtn -- what the marker key will mark ({ guid, unit, marker, name }), and its secure button
local platesNote -- the nameplate range, once raised (see M.widenPlates)
local lastSound, markBlocked = 0, false
local stats = { seen = 0, wanted = 0, sounds = 0, marks = 0, src = {} }

local function off(key)
  local o = WarlockSixtyDB and WarlockSixtyDB.opt
  return type(o) == "table" and o[key] == true
end
function M.soundOn() return not off("qSoundOff") end
function M.markOn() return not off("qMarkOff") end
function M.set(key, on)
  if type(WarlockSixtyDB) ~= "table" then return end
  WarlockSixtyDB.opt = WarlockSixtyDB.opt or {}
  WarlockSixtyDB.opt[key] = (not on) and true or nil
  if key == "qMarkOff" and M.arm then M.arm() end
end

local function hunt() return ns.hunt end
-- On the hunt list (Hunt.lua): a living unit whose name you pinned.
local function pinned(unit) return hunt() and hunt().pinOn(unit) or nil end
local function hasPins() return hunt() ~= nil and hunt().hasPins() end
local function watching() return H.active() or hasPins() end

-- What an open quest wants with this unit (a living mob you can attack, not a player or a pet), or nil.
function M.wanted(unit)
  if not H.active() or not is(UnitExists, unit) then return nil end
  if is(UnitIsPlayer, unit) or is(UnitIsDead, unit) or notAMob(unit) then return nil end
  local name = nameOf(unit)
  if not name then return M.related(unit) and someQuest() or nil end
  local m = bestMatch(unit, name)
  if m then return m, name end
end

-- The game build WoW refused addon raid markers on (kept, so it's tried once per build, not every login).
local function build()
  local _, b = GetBuildInfo and GetBuildInfo()
  return tostring(b or "?")
end
local markingAt, countedAt -- GetTime() of the last marker key press, and of the last one counted as placed

-- Markers are yours alone solo; in a party everyone sees them; in a raid only a leader or assist may set them.
local function canMark()
  if not markBlocked and type(WarlockSixtyDB) == "table" and WarlockSixtyDB.markBlockedBuild == build() then
    markBlocked = true
  end
  if markBlocked or not SetRaidTarget then return false end
  if IsInRaid and IsInRaid() then
    return (UnitIsGroupLeader and UnitIsGroupLeader("player")) or (UnitIsGroupAssistant and UnitIsGroupAssistant("player")) or false
  end
  return true
end

local lastWhat
local function noteNearby(name, what)
  if what then lastWhat = what .. " " .. tostring(name) end
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  if diag then
    diag.nearby = ("%d mobs came near, %d quest mobs, %d sounds, %d marks%s%s"):format(stats.seen,
      stats.wanted, stats.sounds, stats.marks, markBlocked and " (marking blocked by WoW)" or "",
      lastWhat and ("; last: " .. lastWhat) or "")
  end
  if M.onStatus then pcall(M.onStatus) end
end

--- A unit came near (a nameplate, the mouseover or the target).
function M.nearby(unit)
  if not unit or not watching() then return end
  remember(unit)
  local guid = guidOf(unit)
  if not guid then return end
  local src = unit:match("^nameplate") and "plate" or unit
  stats.src[src] = (stats.src[src] or 0) + 1
  if unit:match("^nameplate") then lastToken[guid] = unit
  elseif not (lastToken[guid] and lastToken[guid]:match("^nameplate")) then lastToken[guid] = unit end
  if not seen[guid] then
    seen[guid], stats.seen = true, stats.seen + 1
    if stats.seen % 1000 == 0 then seen, lastToken = {}, {} end
    if stats.seen == 1 or stats.seen % 20 == 0 then noteNearby() end
  end
  local pin = pinned(unit) -- Hunt.lua sounds its own alarm for these
  local sound, mark = M.soundOn() and not pin, M.markOn() and canMark()
  if not sound and not mark then return end
  if heard[guid] and (marked[guid] or pending[guid]) then return end
  local m, name = M.wanted(unit)
  if not m and not pin then return end
  if not wantedSeen[guid] then
    wantedSeen[guid], stats.wanted = true, stats.wanted + 1
    noteNearby()
  end
  if seenN > 300 then heard, marked, seen, wantedSeen, seenN = {}, {}, {}, {}, 0 end
  seenN = seenN + 1
  local now = (GetTime and GetTime()) or 0
  -- the sound counts as heard only once it plays: a mob first seen in combat gets it on its next show
  if sound and not heard[guid] and not (InCombatLockdown and InCombatLockdown()) and now - lastSound >= 3 and PlaySound then
    heard[guid] = true
    lastSound = now
    pcall(PlaySound, (SOUNDKIT and SOUNDKIT.MAP_PING) or 3175, "Master")
    stats.sounds = stats.sounds + 1
    noteNearby(name, "sound for")
  end
  if mark and not marked[guid] and not pending[guid] then
    pending[guid] = true
    order[#order + 1] = guid
    if #order > 30 then pending[table.remove(order, 1)] = nil end
    M.arm()
  end
end

-- ---------- The marker key ----------
local MARK_BIND = "CLICK JBQuestMark:LeftButton"
M.BIND = MARK_BIND
_G["BINDING_NAME_" .. MARK_BIND] = "Mark the quest mob that came near"
local MARKER_NAMES = { "star", "circle", "diamond", "triangle", "moon", "square", "cross", "skull" }

local function locked() return InCombatLockdown and InCombatLockdown() end

-- A unit token that is this mob right now: its nameplate first (steady while it shows), then
-- target, soft target or mouseover (those move to other mobs; see M.recheck).
local function plateTokens()
  local out, have = {}, {}
  for u in pairs(plateUnits) do out[#out + 1], have[u] = u, true end
  table.sort(out)
  if C_NamePlate and C_NamePlate.GetNamePlates then
    local ok, plates = pcall(C_NamePlate.GetNamePlates)
    for _, p in ipairs((ok and type(plates) == "table") and plates or {}) do
      local u = p.namePlateUnitToken or (p.UnitFrame and p.UnitFrame.unit)
      if type(u) == "string" and not have[u] then out[#out + 1], have[u] = u, true end
    end
  end
  return out
end
M.plateTokens = plateTokens
local function tokenFor(guid, skip)
  local t = lastToken[guid]
  if t and t ~= skip and guidOf(t) == guid then return t end
  for _, u in ipairs(plateTokens()) do
    if u ~= skip and guidOf(u) == guid then return u end
  end
  for i = 1, 40 do
    local u = "nameplate" .. i
    if u ~= skip and guidOf(u) == guid then return u end
  end
  for _, u in ipairs({ "target", "softenemy", "mouseover" }) do
    if u ~= skip and guidOf(u) == guid then return u end
  end
end

-- Two secure ways to place a marker; which one Forever honours isn't known, so the key starts
-- with the first and moves to the other if a press places nothing. "raidtarget" is the secure
-- button's own marker action; "macro" runs /tm [@unit] k.
local METHODS = { "raidtarget", "macro" }
local method = 1
local keyStats = { presses = 0, placed = 0, missed = 0, idle = 0, searches = 0 }
local searching -- true while the key is readied to look for the hunt list instead of to mark
local armWhy, lastPress = "nothing yet", "none yet"

local function noteKey()
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  if diag then
    local src = {}
    for k, n in pairs(stats.src) do src[#src + 1] = k .. " " .. n end
    table.sort(src)
    diag.markKey = ("key %s via %s: %d presses, %d placed, %d placed nothing, %d with nothing readied; readied: %s; last press: %s; mobs noticed by: %s%s"):format(
      tostring(M.key and M.key() or "none"), METHODS[method], keyStats.presses, keyStats.placed, keyStats.missed,
      keyStats.idle, armWhy, lastPress, #src > 0 and table.concat(src, ", ") or "nothing yet",
      keyStats.searches > 0 and ("; hunt list searches: " .. keyStats.searches) or "")
  end
  if M.onStatus then pcall(M.onStatus) end
end

local function setMethod(unit, marker)
  if METHODS[method] == "raidtarget" then
    markBtn:SetAttribute("type", "raidtarget")
    markBtn:SetAttribute("action", "set")
    markBtn:SetAttribute("unit", unit)
    markBtn:SetAttribute("marker", marker)
  else
    markBtn:SetAttribute("type", "macro")
    markBtn:SetAttribute("macrotext", ("/tm [@%s] %d"):format(unit, marker))
  end
end

-- The order markers are handed out in: star, diamond, then the rest in WoW's order. Each press takes
-- the first one no living mob in view wears, so a freed star (its mob died or left) is used again first.
-- The skull is the hunt list's: while something is on it, quest mobs get the other seven.
local MARKER_ORDER = { 1, 3, 2, 4, 5, 6, 7, 8 }
local SKULL = 8

--- The first marker in MARKER_ORDER that no living mob you can see has (star when all are taken).
function M.nextMarker(forPin)
  if forPin then return SKULL end
  local inUse = { [SKULL] = hasPins() or nil }
  local function look(u)
    local idx = markOf(u)
    -- a marker on your pet (or another friendly) is free to move onto a quest mob
    if idx and not is(UnitIsDead, u) and not notAMob(u) then inUse[idx] = true end
  end
  for _, u in ipairs({ "target", "softenemy", "mouseover" }) do look(u) end
  for _, u in ipairs(plateTokens()) do look(u) end
  for i = 1, 40 do look("nameplate" .. i) end
  for _, k in ipairs(MARKER_ORDER) do
    if not inUse[k] then return k end
  end
  return MARKER_ORDER[1]
end

--- Mobs to mark near you right now, unmarked and alive, best first: any on the hunt list, then quest
--- mobs: your target, your soft target,
--- the ones noticed most recently, then any nameplate (and the mouseover). Returns the list
--- ({ guid, unit }) and how many units were looked at. Looked up afresh on each key press.
function M.candidates(skip)
  local seenG, list, pins, scanned = {}, {}, {}, 0
  local function consider(u)
    if not u or u == skip then return end
    local g = guidOf(u)
    if not g or seenG[g] then return end
    seenG[g], scanned = true, scanned + 1
    if marked[g] or markOf(u) then return end
    if pinned(u) then pins[#pins + 1] = { guid = g, unit = u, pin = true }
    elseif M.wanted(u) then list[#list + 1] = { guid = g, unit = u } end
  end
  consider("target")
  consider("softenemy")
  for i = #order, 1, -1 do
    if pending[order[i]] then consider(tokenFor(order[i], skip)) end
  end
  for _, u in ipairs(plateTokens()) do consider(u) end
  for i = 1, 40 do consider("nameplate" .. i) end
  consider("mouseover")
  for i, c in ipairs(list) do pins[#pins + 1] = c end
  return pins, scanned
end

--- Points the marker key at the best mob near you and unmarked (see M.candidates), with the next marker.
--- With none, a press looks for the hunt list's mobs instead (/targetexact: it targets one as soon as the
--- game lets you, farther off than nameplates show); with no hunt list the key does nothing.
--- Out of combat only (WoW's rule for secure buttons).
function M.arm(skip)
  if not markBtn then return end
  if locked() then armWhy = "no (in combat)"; return end
  armed, searching = nil, nil
  if not M.markOn() then armWhy = "no (Mark quest mobs is off)"
  elseif not canMark() then armWhy = markBlocked and "no (WoW refused the marker)" or "no (in a raid, not leader or assist)"
  else
    local found, scanned = M.candidates(skip)
    local c = found[1]
    if c then
      local marker = M.nextMarker(c.pin)
      setMethod(c.unit, marker)
      armed = { guid = c.guid, unit = c.unit, marker = marker, name = nameOf(c.unit) }
      armWhy = ("%s for %s on %s"):format(MARKER_NAMES[marker], tostring(armed.name), c.unit)
      noteKey()
      return
    end
    local waiting = 0
    for _, g in ipairs(order) do if pending[g] then waiting = waiting + 1 end end
    armWhy = ("no (looked at %d mobs near you: none a quest wants unmarked; %d noticed earlier not found)"):format(scanned, waiting)
  end
  local macro, who
  if hunt() then macro, who = hunt().searchMacro() end
  if macro then
    markBtn:SetAttribute("type", "macro")
    markBtn:SetAttribute("macrotext", macro)
    searching, armWhy = true, "looking for " .. who
  else
    markBtn:SetAttribute("type", nil)
  end
  noteKey()
end

function M.armed() return armed end

--- The armed token may now be another mob (a new target or mouseover): arm again if so.
function M.recheck()
  if armed and guidOf(armed.unit) ~= armed.guid then M.arm() end
end

local function disarm()
  if not markBtn or locked() then return end
  armed, searching = nil, nil
  markBtn:SetAttribute("type", nil)
end

local function placedOn(a)
  return guidOf(a.unit) == a.guid and markOf(a.unit) == a.marker
end

-- The marker is on the mob: count it, move to the next marker and the next mob.
local function placed(a)
  marked[a.guid], pending[a.guid] = true, nil
  for i = #order, 1, -1 do if order[i] == a.guid then table.remove(order, i) end end
  stats.marks, keyStats.placed = stats.marks + 1, keyStats.placed + 1
  countedAt = markingAt
  lastPress = ("placed the %s on %s (%s)"):format(MARKER_NAMES[a.marker], tostring(a.name), METHODS[method])
  noteNearby(a.name, "marker " .. a.marker .. " on")
  M.arm()
end

-- The press placed nothing: try the other way to place a marker from the next press on.
local function missed(a)
  if markBlocked then return end
  keyStats.missed = keyStats.missed + 1
  local was = METHODS[method]
  method = method % #METHODS + 1
  lastPress = ("no marker appeared on %s (%s); next press tries %s"):format(tostring(a.name), was, METHODS[method])
  if ns.say then ns.say(("The marker key was pressed but no marker appeared (%s). Trying %s from the next press."):format(was, METHODS[method])) end
  M.arm()
end

-- After a press: was a marker placed? Raid icons can take a moment to show, so look again shortly.
local function afterPress()
  keyStats.presses = keyStats.presses + 1
  local a = armed
  if searching then
    keyStats.searches = keyStats.searches + 1
    lastPress = armWhy
    if hunt() then hunt().searched() end
    M.arm()
    return
  end
  if not a then
    keyStats.idle = keyStats.idle + 1
    lastPress = "nothing readied: " .. armWhy
    noteKey()
    return
  end
  if markBlocked then noteKey(); return end
  if placedOn(a) then placed(a); return end
  if guidOf(a.unit) ~= a.guid then -- it had moved: nothing to judge
    lastPress = "its mob had moved off " .. a.unit
    M.arm()
    return
  end
  if C_Timer and C_Timer.After then
    -- events may re-ready the key in this half second (a new table for the same mob), so judge by
    -- the mob: its marker showing counts, whatever the key is readied for now
    C_Timer.After(0.5, function()
      if marked[a.guid] then return end
      if placedOn(a) then pcall(placed, a)
      elseif not armed or armed.guid == a.guid then pcall(missed, a) end
    end)
  else
    missed(a)
  end
end

if CreateFrame then
  local ok, b = pcall(CreateFrame, "Button", "JBQuestMark", UIParent, "SecureActionButtonTemplate")
  if ok and b then
    markBtn = b
    b:SetSize(1, 1)
    if b.EnableMouse then b:EnableMouse(false) end
    -- one half of the press only: the half WoW's "cast on key down" setting acts on
    local keyDown = GetCVarBool and GetCVarBool("ActionButtonUseKeyDown")
    b:RegisterForClicks(keyDown and "LeftButtonDown" or "LeftButtonUp")
    -- the press itself picks the mob: out of combat a secure button's attributes may change in
    -- PreClick, before its action runs, so whatever is near right now is what gets marked
    b:SetScript("PreClick", function()
      markingAt = (GetTime and GetTime()) or 0
      if not locked() and watching() then pcall(M.arm) end
    end)
    b:SetScript("PostClick", function() pcall(afterPress) end)
  end
end

--- The key bound to the marker button, or nil.
function M.key()
  return GetBindingKey and GetBindingKey(MARK_BIND) or nil
end

--- Binds the marker button to this key (its old key is unbound). Returns ok, and the action the key
--- had before (that action loses it), or nil and why not.
function M.bindKey(key)
  if type(key) ~= "string" or key == "" or not SetBinding then return nil, "no key" end
  if locked() then return nil, "not in combat" end
  local was = GetBindingAction and GetBindingAction(key)
  for _, old in ipairs({ GetBindingKey and GetBindingKey(MARK_BIND) }) do SetBinding(old) end
  SetBinding(key, MARK_BIND)
  if SaveBindings then SaveBindings((GetCurrentBindingSet and GetCurrentBindingSet()) or 1) end
  if was == MARK_BIND or was == "" then was = nil end
  return true, was
end

--- WoW refused an action. If it was a raid marker (named, or "UNKNOWN()" right after one; Forever
--- names it that way), stop marking for this game build and return true.
function M.blocked(addon, fn)
  if addon ~= "WarlockSixty" then return false end
  local named = type(fn) == "string" and fn:find("SetRaidTarget", 1, true)
  local now = (GetTime and GetTime()) or 0
  if not named and not (markingAt and now - markingAt <= 1) then return false end
  -- a refusal arriving after the press was counted takes it back
  if not markBlocked and countedAt and countedAt == markingAt then stats.marks = math.max(0, stats.marks - 1) end
  markBlocked = true
  armed = nil
  if markBtn and not locked() then markBtn:SetAttribute("type", nil) end
  if type(WarlockSixtyDB) == "table" then WarlockSixtyDB.markBlockedBuild = build() end
  noteNearby("-", "blocked:")
  return true
end

--- The checklist header's status: one short line, plus tooltip lines saying what's watched and why.
function M.status()
  local list = current()
  local learned = drops()
  local lines, n = {}, 0
  for _, o in ipairs(list) do
    local count = o.need and (" %d/%d"):format(o.have or 0, o.need) or ""
    if o.kind == "kill" or o.kind == "tame" then
      n = n + 1
      lines[#lines + 1] = o.kind == "tame" and o.text or ("Kill %s%s"):format(o.name, count)
    elseif o.kind == "loot" then
      n = n + 1
      local from = {}
      for mob in pairs(type(learned[o.lower]) == "table" and learned[o.lower] or {}) do from[#from + 1] = mob end
      table.sort(from)
      lines[#lines + 1] = ("Collect %s%s: %s"):format(o.name, count, #from > 0 and ("from " .. table.concat(from, ", "))
        or "|cffaaaaaamobs whose name shares a word with it (learned for sure once you loot one)|r")
    else
      lines[#lines + 1] = "|cffaaaaaaQuest: " .. o.text .. " (only if a mob is named in it)|r"
    end
  end
  local text
  if #list == 0 then
    text = ("|cffff6060No open quest objectives read|r (%s)"):format(tostring(M.api))
  else
    text = ("Watching %d objective%s · %d mobs near, %d wanted"):format(n, n == 1 and "" or "s", stats.seen, stats.wanted)
  end
  canMark()
  if markBlocked and M.markOn() then text = text .. " · |cffff6060no markers|r"
  elseif M.markOn() and not M.key() then text = text .. " · |cffffd100set a marker key|r" end
  if platesNote then lines[#lines + 1] = "Nameplate range: " .. platesNote end
  if M.platesOff() then
    text = text .. " · |cffff6060nameplates are off (V)|r"
    lines[#lines + 1] = "|cffff6060Enemy nameplates are off,|r so quest mobs can't be spotted or get an icon. Press V to show them."
  end
  if stats.seen == 0 then
    lines[#lines + 1] = " "
    lines[#lines + 1] = "|cffffd100No mobs noticed yet.|r Mobs are noticed when their nameplate shows (turn enemy nameplates on), or when you target or soft-target them."
  end
  if markBlocked then
    lines[#lines + 1] = "|cffff6060WoW refused the marker key's raid marker on this client,|r so Mark quest mobs is off until the game changes. The sound still plays."
  elseif M.markOn() then
    lines[#lines + 1] = " "
    local key = M.key()
    lines[#lines + 1] = key and ("Marker key: |cffffd100%s|r. %s"):format(key, armed
      and ("Next press puts the %s on %s."):format(MARKER_NAMES[armed.marker], tostring(armed.name))
      or (searching and ("Next press is " .. armWhy .. ".")) or "Nothing to mark right now.") or "|cffffd100No marker key yet:|r click Marker key at the top right and press a key."
    if key then
      lines[#lines + 1] = ("Presses: %d (%d placed, %d placed nothing). Last: %s"):format(keyStats.presses,
        keyStats.placed, keyStats.missed, lastPress)
    end
  end
  return text, lines
end

-- ---------- Raid markers above the nameplate ----------
-- WoW draws a raid marker only on the mob's nameplate (and unit frames); Blizzard's nameplates put it
-- at the side. On the Hunter it's moved to sit centred above the nameplate, half as big again, so it
-- reads as over the mob's head. Blizzard's own nameplates only: a nameplate addon draws its own.
local lift = { moved = 0, why = nil }
function M.liftIcon(unit)
  if not H.active() then return end
  local why
  if not (C_NamePlate and C_NamePlate.GetNamePlateForUnit) then why = "no C_NamePlate"
  else
    local ok, plate = pcall(C_NamePlate.GetNamePlateForUnit, unit)
    local uf = ok and type(plate) == "table" and plate.UnitFrame
    local f = uf and (uf.RaidTargetFrame or uf.RaidTargetIcon or uf.raidTargetIcon)
    if not uf then why = "no Blizzard nameplate frame (a nameplate addon draws them)"
    elseif not f then why = "no raid icon on Blizzard's nameplate frame"
    elseif f.IsForbidden and f:IsForbidden() == true then why = "nameplate locked by WoW here"
    else
      local anchor = uf.name or uf.healthBar or uf
      local okP = pcall(function()
        f:ClearAllPoints()
        f:SetPoint("BOTTOM", anchor, "TOP", 0, 2)
        if f.SetScale then f:SetScale(1.5) end
      end)
      if okP and not f.jbLifted then f.jbLifted, lift.moved = true, lift.moved + 1 end
      if not okP then why = "WoW refused moving it" end
    end
  end
  lift.why = why -- describes the latest nameplate, so one that worked clears an older problem
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  if diag then
    diag.raidIcon = lift.why and ("%d nameplates lifted; last problem: %s"):format(lift.moved, lift.why)
      or ("%d nameplates lifted (marker above the nameplate)"):format(lift.moved)
  end
end

-- Blizzard re-anchors a nameplate as it sets it up, so this runs a moment after the game's own handler.
local function liftSoon(unit)
  if C_Timer and C_Timer.After then C_Timer.After(0, function() pcall(M.liftIcon, unit) end) else pcall(M.liftIcon, unit) end
end

-- ---------- Nameplate range ----------
-- Quest mobs are noticed when their nameplate shows, so on the Hunter (with the sound or markers on)
-- (any character with a hunt list) the nameplate range is raised to the most the game allows, once per
-- login, out of combat. It's WoW's nameplateMaxDistance setting (saved by the game). Each client caps
-- it (Classic Era 20 yards, TBC/Wrath Classic 41, retail 60; Forever's cap isn't published, and
-- RareScanner tells its Forever players to ask for 80), refusing or lowering a bigger number, so it asks
-- for 80, then 60, then 41, and keeps what the game reports. It never lowers it.
-- With enemy nameplates off nothing can be noticed or drawn, so they're switched on, once ever: turn
-- them off again (V) and they stay off, and the header status says so.
local PLATE_CVAR = "nameplateMaxDistance"
local platesDone, platesWanted = false, false

local function getCvar(name)
  local get = (C_CVar and C_CVar.GetCVar) or GetCVar
  local ok, v = pcall(get or function() end, name)
  return ok and tonumber(v) or nil
end
local function setCvar(name, v)
  local set = (C_CVar and C_CVar.SetCVar) or SetCVar
  if set then pcall(set, name, tostring(v)) end
end

--- True when the game's enemy nameplates are switched off.
function M.platesOff() return getCvar("nameplateShowEnemies") == 0 end

--- Raises the nameplate range. Returns the note it saved ("41 yd (raised from 20 …)").
function M.widenPlates()
  local quest = H.active() and (M.soundOn() or M.markOn() or (hunt() and hunt().iconsOn()))
  if platesDone or not (quest or hasPins()) then return platesNote end
  if locked() then platesWanted = true; return platesNote end
  platesDone, platesWanted = true, false
  if getCvar("nameplateShowEnemies") == 0 and not off("platesAsked") then
    WarlockSixtyDB.opt = WarlockSixtyDB.opt or {}
    WarlockSixtyDB.opt.platesAsked = true
    setCvar("nameplateShowEnemies", 1)
    if ns.say then ns.say("Switched enemy nameplates on: quest mobs are spotted by them. V turns them off again.") end
  end
  local was = getCvar(PLATE_CVAR)
  if not was then
    platesNote = "no " .. PLATE_CVAR .. " setting on this client"
  else
    local now = was
    for _, want in ipairs({ 80, 60, 41 }) do
      if want <= now then break end
      setCvar(PLATE_CVAR, want)
      now = getCvar(PLATE_CVAR) or now
      if now > was then break end
    end
    if now > was then
      platesNote = ("%d yd (raised from %d)"):format(now, was)
      if ns.say then ns.say(("Nameplates now show up to %d yards (were %d), so quest mobs are noticed sooner."):format(now, was)) end
    else
      platesNote = ("%d yd (the most this client allows)"):format(now)
    end
  end
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  if diag then diag.plates = platesNote end
  if M.onStatus then pcall(M.onStatus) end
  return platesNote
end

if GameTooltip and hooksecurefunc then
  -- pcall: a tooltip the game fills in an unexpected way must never become a Lua error on screen
  hooksecurefunc(GameTooltip, "SetText", function(self) pcall(M.annotate, self) end)
  if GameTooltip.HookScript then GameTooltip:HookScript("OnShow", function(self) pcall(M.annotate, self) end) end
end
if CreateFrame then
  local ev = CreateFrame("Frame")
  ev:RegisterEvent("QUEST_LOG_UPDATE")
  ev:RegisterEvent("LOOT_OPENED")
  ev:RegisterEvent("NAME_PLATE_UNIT_ADDED")
  ev:RegisterEvent("UPDATE_MOUSEOVER_UNIT")
  ev:RegisterEvent("PLAYER_TARGET_CHANGED")
  ev:RegisterEvent("PLAYER_LOGOUT")
  ev:RegisterEvent("PLAYER_ENTERING_WORLD")
  ev:RegisterEvent("PLAYER_REGEN_DISABLED")
  ev:RegisterEvent("PLAYER_REGEN_ENABLED")
  ev:RegisterEvent("NAME_PLATE_UNIT_REMOVED")
  ev:RegisterEvent("RAID_TARGET_UPDATE")
  -- gamepad soft targeting (Steam Deck): newer clients only, so a client without it isn't an error
  pcall(ev.RegisterEvent, ev, "PLAYER_SOFT_ENEMY_CHANGED")
  ev:SetScript("OnEvent", function(_, e, a1, a2)
    if e == "LOOT_OPENED" then M.onLoot()
    elseif e == "NAME_PLATE_UNIT_ADDED" then
      if a1 then plateUnits[a1] = true end
      M.nearby(a1)
      if H.active() then liftSoon(a1) end
    elseif e == "RAID_TARGET_UPDATE" then
      if H.active() then for u in pairs(plateUnits) do liftSoon(u) end end
    elseif e == "PLAYER_SOFT_ENEMY_CHANGED" then M.nearby("softenemy"); M.recheck()
    elseif e == "PLAYER_REGEN_DISABLED" then disarm()
    elseif e == "PLAYER_ENTERING_WORLD" then
      -- a moment later: which character this is is known once the main file has logged in
      if C_Timer and C_Timer.After then C_Timer.After(1, function() pcall(M.widenPlates) end) else pcall(M.widenPlates) end
    elseif e == "PLAYER_REGEN_ENABLED" then
      if watching() then M.arm() end
      if platesWanted then pcall(M.widenPlates) end
    elseif e == "NAME_PLATE_UNIT_REMOVED" then
      if a1 then plateUnits[a1] = nil end
      if armed and armed.unit == a1 then M.arm(a1) end
    elseif e == "PLAYER_LOGOUT" then if H.active() then noteNearby(); noteKey() end
    elseif e == "UPDATE_MOUSEOVER_UNIT" then M.nearby("mouseover"); M.recheck()
    elseif e == "PLAYER_TARGET_CHANGED" then M.nearby("target"); M.recheck()
    else M.questsChanged() end
  end)
end
