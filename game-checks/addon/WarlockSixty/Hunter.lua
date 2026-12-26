-- Hunter characters, and what every character shares: professions and quest mobs (part of JB Warlock
-- Sixty). On a Hunter the in-game checklist shows the leveling
-- route in Data.lua (ns.HUNTER, from src/hunter.js) instead of the level 60 Warlock list, and the
-- buffs bar shows Hunter boxes (RaidBuffs.lua). This file keeps the route's quest progress.
--
-- Progress lives on the character (WarlockSixtyDB.chars[name].qdone, and its own ticks in .checks),
-- so a Hunter's ticks never reach the Warlock's checklist or the page.
--
-- Cheap by design: the game's completed-quest flags are read for the route's quests only (about a
-- hundred IDs, never the whole history) at login, and one quest at a time as you turn them in.
--
-- The profession routes (H.prof) and everything about quest mobs (H.map: minimap lines, learned drops,
-- the nearby sound, what Hunt.lua marks) work on every class.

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

--- True on any character but a Warlock: its checklist ticks are its own, not the Warlock's and the page's.
function H.own()
  local c = me()
  return type(c) == "table" and type(c.class) == "string" and c.class ~= "WARLOCK"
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

--- The character's own checklist ticks (an alt's never mix with the Warlock's).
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
  if not d then return 0, 0, false end
  return P.rank(d.name)
end

--- The same for any profession, by its name.
function P.rank(name)
  local c = me()
  if type(c) ~= "table" or type(c.profs) ~= "table" then return 0, 0, false end
  local want = name:lower()
  for _, p in ipairs(c.profs) do
    if type(p.name) == "string" and p.name:lower() == want then
      return tonumber(p.rank) or 0, tonumber(p.max) or 0, true
    end
  end
  return 0, 0, false
end

--- True when this character's leather crafts are worth pricing as shards (Disenchant.lua).
function P.leather() return H.active() or select(3, P.skill("leatherworking")) end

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
--   paw: "Tame a ..." (the Hunter's pet quests);
--   quest mark: any other objective that names it.
-- Every class. The quest log is read again only after it changes, and only when a tooltip needs it.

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
-- An object in the world (a herb, a crate, a quest item on the ground), not a creature.
local function isObject(unit)
  return is(UnitIsGameObject, unit) or (guidOf(unit) or ""):find("^GameObject%-") ~= nil
end
-- On Forever UnitExists says no for an object, so being one is enough.
local function there(unit) return is(UnitExists, unit) or isObject(unit) end
M.plain, M.guidOf, M.nameOf, M.is, M.isObject, M.there = plain, guidOf, nameOf, is, isObject, there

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
local function someQuest(object)
  if object then -- something to pick up: with one collect objective open, it's most likely that one
    local one, n = nil, 0
    for _, o in ipairs(current()) do if o.kind == "loot" then one, n = o, n + 1 end end
    if n == 1 then return { kind = "loot", o = one, maybe = true } end
    return { kind = "loot", game = true, o = { quest = "quest", text = "Counts for an open quest", name = "quest item", lower = "quest item", kind = "loot" } }
  end
  return { kind = "other", game = true, o = { quest = "quest", text = "Counts for an open quest", name = "quest mob", lower = "quest mob", kind = "other" } }
end

-- The best match for a mob: sure by name or learned drop, else what its tooltip says, else the game's
-- yes/no, else a guess from a shared word (dropped once tooltips are known to list drops and this one doesn't).
-- Tooltips are only known to rule things out for mobs, so an object keeps its guess.
local function bestMatch(unit, name, object)
  if wants[name] ~= nil then return wants[name] or nil end
  local best, guess
  for _, m in ipairs(M.match(name)) do
    if not m.maybe then best = best or m else guess = guess or m end
  end
  local says = M.ask(unit)
  if not best and says then best = says end
  if not best and says == false and guess and trusted("loot") and not object then guess = nil end
  if not best and not guess and (object or not (says == false and trusted("kill"))) and M.related(unit) then best = someQuest(object) end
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
-- it isn't your target (gamepad soft targeting loots without targeting). Objects too (Hunt.lua).
local guidName, guidN = {}, 0
local recent = {} -- their names, newest first (a dozen), to suggest for the hunt list
local function remember(unit)
  local guid, name = guidOf(unit), nameOf(unit)
  if not guid or not name or guidName[guid] then return end
  if guidN > 500 then guidName, guidN = {}, 0 end
  guidName[guid], guidN = name, guidN + 1
  if is(UnitIsPlayer, unit) or isObject(unit) or notAMob(unit) then return end
  for i, n in ipairs(recent) do if n == name then table.remove(recent, i); break end end
  table.insert(recent, 1, name)
  recent[13] = nil
end
M.remember = remember
--- The name of a mob or object seen this session, by GUID.
function M.seenName(guid) return guidName[guid] end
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
    guid = plain(guid)
    if ok and guid and guidName[guid] then return guidName[guid], "loot source" end
    if not (ok and guid) then why = "loot source empty" end
  end
  for _, u in ipairs({ "target", "softinteract" }) do
    if is(UnitExists, u) and is(UnitIsDead, u) then
      local name = nameOf(u) -- (nil when WoW hides it, as in dungeons)
      if name then return name, "dead " .. u end
    end
  end
  return nil, why .. ", no dead target"
end

--- A quest item was looted: remember which mob it came from.
function M.onLoot()
  if not GetNumLootItems or not GetLootSlotInfo then return end
  local want = {}
  for _, o in ipairs(current()) do
    if o.kind == "loot" then want[o.lower] = true end
  end
  if not next(want) then return end
  local okN, n = pcall(GetNumLootItems)
  for slot = 1, (okN and tonumber(n)) or 0 do
    local ok, _, item = pcall(GetLootSlotInfo, slot)
    item = plain(item)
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

-- ---------- Nearby quest mobs: a sound ----------
-- When a mob an open quest wants comes near (its nameplate appears; or you mouse over, target or
-- soft-target it), play a short sound once for it: not in combat, at most every 3 seconds. Hunt.lua
-- draws the icon over it. Learned drops, kill/tame/other objectives and "probably drops" guesses all
-- count (most quests here are collect quests, and a drop is only learned once you loot one).
-- On/off in the checklist header (opt().qSoundOff).

local heard, seen, wantedSeen, seenN = {}, {}, {}, 0
local plateUnits = {} -- nameplate unit tokens showing now, from the game's added/removed events
local platesNote -- the nameplate range, once raised (see M.widenPlates)
local lastSound = 0
local stats = { seen = 0, wanted = 0, sounds = 0 }

local function off(key)
  local o = WarlockSixtyDB and WarlockSixtyDB.opt
  return type(o) == "table" and o[key] == true
end
function M.soundOn() return not off("qSoundOff") end
function M.set(key, on)
  if type(WarlockSixtyDB) ~= "table" then return end
  WarlockSixtyDB.opt = WarlockSixtyDB.opt or {}
  WarlockSixtyDB.opt[key] = (not on) and true or nil
end

local function hunt() return ns.hunt end
-- On the hunt list (Hunt.lua): a living unit whose name you pinned.
local function pinned(unit) return hunt() and hunt().pinOn(unit) or nil end
local function hasPins() return hunt() ~= nil and hunt().hasPins() end

-- What an open quest wants with this unit, or nil: a living mob you can attack (not a player or a
-- pet), or an object on the ground.
function M.wanted(unit)
  if not there(unit) then return nil end
  local object = isObject(unit)
  if not object and (is(UnitIsPlayer, unit) or is(UnitIsDead, unit) or notAMob(unit)) then return nil end
  local name = nameOf(unit)
  if not name then return M.related(unit) and someQuest(object) or nil end
  local m = bestMatch(unit, name, object)
  if m then return m, name end
end

local lastWhat
local function noteNearby(name, what)
  if what then lastWhat = what .. " " .. tostring(name) end
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  if diag then
    diag.nearby = ("%d mobs came near, %d quest mobs, %d sounds%s"):format(stats.seen,
      stats.wanted, stats.sounds, lastWhat and ("; last: " .. lastWhat) or "")
  end
  if M.onStatus then pcall(M.onStatus) end
end

--- A unit came near (a nameplate, the mouseover or the target).
function M.nearby(unit)
  if not unit then return end
  remember(unit)
  local guid = guidOf(unit)
  if not guid then return end
  if isObject(unit) then return end
  if not seen[guid] then
    seen[guid], stats.seen = true, stats.seen + 1
    if stats.seen % 1000 == 0 then seen = {} end
    if stats.seen == 1 or stats.seen % 20 == 0 then noteNearby() end
  end
  if heard[guid] or not M.soundOn() or pinned(unit) then return end -- Hunt.lua sounds its own alarm for a pinned one
  local m, name = M.wanted(unit)
  if not m then return end
  if not wantedSeen[guid] then
    wantedSeen[guid], stats.wanted = true, stats.wanted + 1
    noteNearby()
  end
  if seenN > 300 then heard, seen, wantedSeen, seenN = {}, {}, {}, 0 end
  seenN = seenN + 1
  local now = (GetTime and GetTime()) or 0
  -- the sound counts as heard only once it plays: a mob first seen in combat gets it on its next show
  if not (InCombatLockdown and InCombatLockdown()) and now - lastSound >= 3 and PlaySound then
    heard[guid] = true
    lastSound = now
    pcall(PlaySound, (SOUNDKIT and SOUNDKIT.MAP_PING) or 3175, "Master")
    stats.sounds = stats.sounds + 1
    noteNearby(name, "sound for")
  end
end

-- Every nameplate unit showing now.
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
        or "|cffaaaaaaobjects with its name, and mobs that share a word with it (learned for sure once you loot one)|r")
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
  if platesNote then lines[#lines + 1] = "Nameplate range: " .. platesNote end
  if M.platesOff() then
    lines[#lines + 1] = "|cffff6060Enemy nameplates are off,|r so quest mobs can't be spotted or get an icon. Press V to show them."
  end
  if stats.seen == 0 then
    lines[#lines + 1] = " "
    lines[#lines + 1] = "|cffffd100No mobs noticed yet.|r Mobs are noticed when their nameplate shows (turn enemy nameplates on), or when you target or soft-target them."
  end
  return text, lines
end

-- ---------- Nameplate range ----------
-- Quest mobs are noticed when their nameplate shows, so
-- the nameplate range is raised to the most the game allows: once per login, the first time you open the
-- checklist out of combat, and only if it's lower. Not by itself while you play: every setting an addon
-- writes runs Blizzard's own code on the addon's account, and WoW can then block that code with errors
-- until /reload. 1.19.0 to 1.19.1 only did it at logout, but WoW seems to put the range back at login. It's
-- still done at logout too (with the sound or icons on, or a hunt list), for a client that keeps it.
-- It's WoW's nameplateMaxDistance setting. Each client caps
-- it (Classic Era 20 yards, TBC/Wrath Classic 41, retail 60; Forever's cap isn't published, and
-- RareScanner tells its Forever players to ask for 80), refusing or lowering a bigger number, so it asks
-- for 80, then 60, then 41, and keeps what the game reports. It never lowers it.
-- With enemy nameplates off nothing can be noticed or drawn, so they're switched on (at logout), once ever:
-- turn them off again (V) and they stay off, and the header readout says so.
local PLATE_CVAR = "nameplateMaxDistance"

local function getCvar(name)
  local get = (C_CVar and C_CVar.GetCVar) or GetCVar
  local ok, v = pcall(get or function() end, name)
  return ok and tonumber(v) or nil
end
local function setCvar(name, v)
  local set = (C_CVar and C_CVar.SetCVar) or SetCVar
  if set then pcall(set, name, tostring(v)) end
end

M.getCvar, M.setCvar = getCvar, setCvar

--- True when the game's enemy nameplates are switched off.
function M.platesOff() return getCvar("nameplateShowEnemies") == 0 end

local atLogin, triedNow, saidCombat -- the range when you logged in; tried since; said why not since

--- The nameplate range now, in yards (nil if this client has no such setting), and whether it's the most
--- this client takes (nil when that isn't known yet).
function M.plateRange()
  local d = getCvar(PLATE_CVAR)
  local top = type(WarlockSixtyDB) == "table" and tonumber(WarlockSixtyDB.platesTop) or nil
  if not d then return nil end
  return d, top and d >= top
end

--- What last came of raising it, for the readout's tooltip.
function M.plateNote() return platesNote and ("Last: " .. platesNote) or nil end

--- Raises the nameplate range. playing: you opened the checklist (else you're logging out); then it always
--- says in chat what came of it, once per login. Returns the note it saved ("41 yd (raised from 20)").
function M.widenPlates(playing)
  if playing then
    if triedNow then return platesNote end
    if InCombatLockdown and InCombatLockdown() then
      local d, max = M.plateRange()
      if d and not max and not saidCombat then
        saidCombat = true
        if ns.say then ns.say(("Nameplate range is %d yards. It can't be changed in combat: open the checklist again after the fight."):format(d)) end
      end
      return platesNote
    end
    triedNow = true
  else
    local quest = M.soundOn() or (hunt() and hunt().iconsOn())
    if not (quest or hasPins()) then return platesNote end
    if getCvar("nameplateShowEnemies") == 0 and not off("platesAsked") then
      WarlockSixtyDB.opt = WarlockSixtyDB.opt or {}
      WarlockSixtyDB.opt.platesAsked = true
      setCvar("nameplateShowEnemies", 1)
    end
  end
  WarlockSixtyDB.platesMax = nil -- (up to 1.19.1: learned at logout, where the game may refuse any change)
  local was, told = getCvar(PLATE_CVAR), nil
  if not was then
    platesNote = "no " .. PLATE_CVAR .. " setting on this client"
    told = "This client has no nameplate range setting, so it can't be raised."
  else
    local now, top = was, tonumber(WarlockSixtyDB.platesTop) -- the most this client took while you played
    for _, want in ipairs(top and { top } or { 80, 60, 41 }) do
      if want <= now then break end
      setCvar(PLATE_CVAR, want)
      now = getCvar(PLATE_CVAR) or now
      if now > was then break end
    end
    -- 20 is WoW's own default, so a refusal there isn't taken as the most it can do: it's tried again next login
    if playing and (now > was or now > 20) then WarlockSixtyDB.platesTop = math.max(now, top or 0) end
    if now > was then
      platesNote = ("%d yd (raised from %d)"):format(now, was)
      told = ("Nameplate range set to the max: %d yards (it was %d)."):format(now, was)
    elseif now < (top or 21) then
      platesNote = ("%d yd (WoW refused %d)"):format(now, top or 41)
      told = ("WoW refused to raise the nameplate range: it's still %d yards."):format(now)
    else
      platesNote = ("%d yd (the most this client allows)"):format(now)
      told = ("Nameplate range is already at the max: %d yards."):format(now)
    end
    if atLogin then platesNote = platesNote .. (", %d at login"):format(atLogin) end
  end
  if playing and ns.say then ns.say(told .. (M.platesOff() and " Enemy nameplates are switched off, though: press V to show them." or "")) end
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  if diag then diag.plates = platesNote end
  if M.onStatus then pcall(M.onStatus) end
  return platesNote
end

-- Up to 1.17.0 a key placed WoW's raid markers. What that saved is dropped.
local function forgetMarkerKey()
  if type(WarlockSixtyDB) ~= "table" then return end
  WarlockSixtyDB.markBlockedBuild = nil
  if type(WarlockSixtyDB.opt) == "table" then WarlockSixtyDB.opt.qMarkOff = nil end
  if type(WarlockSixtyDB.diag) == "table" then WarlockSixtyDB.diag.markKey, WarlockSixtyDB.diag.raidIcon = nil, nil end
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
  ev:RegisterEvent("NAME_PLATE_UNIT_REMOVED")
  -- gamepad soft targeting (Steam Deck): newer clients only, so a client without it isn't an error
  pcall(ev.RegisterEvent, ev, "PLAYER_SOFT_ENEMY_CHANGED")
  -- An error that gets out opens WoW's error window on this addon's account. With a gamepad that window takes the
  -- controls, and WoW then blocks Blizzard's own buttons until /reload (seen on 2026-12-26). So none may get out.
  local function heard(e, a1)
    if e == "LOOT_OPENED" then M.onLoot()
    elseif e == "NAME_PLATE_UNIT_ADDED" then
      if a1 then plateUnits[a1] = true end
      M.nearby(a1)
    elseif e == "PLAYER_SOFT_ENEMY_CHANGED" then M.nearby("softenemy")
    elseif e == "PLAYER_ENTERING_WORLD" then
      forgetMarkerKey()
      local d = getCvar(PLATE_CVAR)
      atLogin = atLogin or d
      platesNote = platesNote or d and ("%d yd"):format(d) or nil
    elseif e == "NAME_PLATE_UNIT_REMOVED" then
      if a1 then plateUnits[a1] = nil end
    elseif e == "PLAYER_LOGOUT" then
      noteNearby()
      pcall(M.widenPlates)
    elseif e == "UPDATE_MOUSEOVER_UNIT" then M.nearby("mouseover")
    elseif e == "PLAYER_TARGET_CHANGED" then M.nearby("target")
    else M.questsChanged() end
  end
  ev:SetScript("OnEvent", function(_, e, a1)
    local ok, err = pcall(heard, e, a1)
    if not ok and ns.noteError then ns.noteError("Hunter " .. tostring(e), err) end
  end)
end
