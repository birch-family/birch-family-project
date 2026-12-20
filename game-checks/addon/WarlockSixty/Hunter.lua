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
