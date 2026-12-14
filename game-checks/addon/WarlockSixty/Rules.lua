-- Checklist rules for the in-game window, the same as the page's src/model.js: reset times, what
-- counts as done, and which tick wins. Pure Lua with no WoW calls (tests run it next to model.js).
-- Times: t and ev values are server seconds; tick records { d = done, a = when } are in
-- milliseconds, like the page's.

local _, ns = ...
ns = ns or {}

local DAY = 86400
local R = {}

-- US realms reset at 15:00 UTC.
function R.lastDaily(t)
  return t - ((t - 15 * 3600) % DAY)
end

-- Weekly reset: Tuesday 15:00 UTC. Day 0 of Unix time (1 Jan 1970) was a Thursday.
function R.lastWeekly(t)
  local d = R.lastDaily(t)
  while (math.floor(d / DAY) + 4) % 7 ~= 2 do d = d - DAY end
  return d
end

function R.nextDaily(t) return R.lastDaily(t) + DAY end
function R.nextWeekly(t) return R.lastWeekly(t) + 7 * DAY end

-- YYYY-MM-DD key for the WoW server day (starting at 15:00 UTC daily reset). Pure integer math
-- so it works identically in WoW Lua (no os.date) and standalone Lua 5.1.
function R.dailyKey(t)
  local z = math.floor(R.lastDaily(t) / DAY) + 719468
  local era = math.floor(z / 146097)
  local doe = z - era * 146097
  local yoe = math.floor((doe - math.floor(doe / 1460) + math.floor(doe / 36524) - math.floor(doe / 146096)) / 365)
  local y = yoe + era * 400
  local doy = doe - (365 * yoe + math.floor(yoe / 4) - math.floor(yoe / 100))
  local mp = math.floor((5 * doy + 2) / 153)
  local d = doy - math.floor((153 * mp + 2) / 5) + 1
  local m = mp + (mp < 10 and 3 or -9)
  if m <= 2 then y = y + 1 end
  return ("%04d-%02d-%02d"):format(y, m, d)
end

-- Start of the item's period (seconds): today, this week, or forever (0).
function R.since(item, t)
  if item.s == "daily" then return R.lastDaily(t) end
  if item.s == "weekly" then return R.lastWeekly(t) end
  return 0
end

-- When the game recorded key, if inside the period starting from; else 0.
function R.evAt(ev, key, from)
  local v = ev and tonumber(ev[key]) or 0
  if v > 0 and v >= from then return v end
  return 0
end

-- When the game says the item was finished this period (seconds), or 0. Every key must be done.
function R.autoAt(item, ev, t)
  if not item.ev or not ev then return 0 end
  local from, latest = R.since(item, t), 0
  for _, k in ipairs(item.ev) do
    local v = R.evAt(ev, k, from)
    if v == 0 then return 0 end
    if v > latest then latest = v end
  end
  return latest
end

-- A tick or untick made after the game's record wins; otherwise the game's record counts.
function R.isDone(item, rec, ev, t)
  local auto = R.autoAt(item, ev, t) * 1000
  if rec and (rec.a or 0) >= auto then
    return rec.d == true and (rec.a or 0) >= R.since(item, t) * 1000
  end
  return auto > 0
end

-- A well-formed tick record, or nil.
function R.valid(rec)
  if type(rec) == "table" and type(rec.d) == "boolean" and type(rec.a) == "number" and rec.a > 0 then return rec end
end

-- Of two tick records (in game, from the phone), the newer one.
function R.newest(a, b)
  a, b = R.valid(a), R.valid(b)
  if a and b then return (b.a > a.a) and b or a end
  return a or b
end

-- "15h 28m", "2d 3h", "40m".
function R.untilText(secs)
  local m = math.max(0, math.floor(secs / 60 + 0.5))
  local d, h = math.floor(m / 1440), math.floor((m % 1440) / 60)
  if d > 0 then return d .. "d " .. h .. "h" end
  if h > 0 then return h .. "h " .. (m % 60) .. "m" end
  return (m % 60) .. "m"
end

ns.rules = R
