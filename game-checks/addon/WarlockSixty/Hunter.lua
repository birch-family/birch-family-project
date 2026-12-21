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
