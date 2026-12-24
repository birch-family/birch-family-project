-- The list of who needs a portal and who sells one, best first, and the messages sent to them.
-- No WoW calls in here either: the time and where you are get passed in.

local _, ns = ...
ns = ns or {}
local B = {}
ns.board = B

B.KEEP = { sell = 10 * 60, need = 5 * 60 } -- seconds a line stays: adverts repeat, needs get met
B.ASKED = 2 * 60 -- one message per person in this long
local MAX = 60 -- the most kept at once

B.list = {}

local function count(t)
  local n = 0
  for _ in pairs(t) do n = n + 1 end
  return n
end

function ns.money(copper)
  if not copper then return "" end
  local g, s = math.floor(copper / 10000), math.floor(copper % 10000 / 100)
  if g > 0 and s > 0 then return g .. "g " .. s .. "s" end
  return g > 0 and (g .. "g") or (s .. "s")
end

function B.expire(t)
  for i = #B.list, 1, -1 do
    local l = B.list[i]
    if t - l.t > B.KEEP[l.kind] then table.remove(B.list, i) end
  end
end

--- who: name (as the game gives it), class, near (said in your zone), channel, city (yours, when near).
--- Returns the listing, and whether it says something new (a repeated advert doesn't).
function B.hear(text, who, t)
  local p = ns.parse(text, who)
  if not p then return nil end
  -- "LF port to uc" in the General chat of the city you're both in: that's where they are.
  if who.near and not p.from and who.city and not p.dests[who.city] then p.from, p.guess = who.city, nil end
  B.expire(t)
  local l, same
  for i, o in ipairs(B.list) do
    if o.name == who.name then
      if o.kind == p.kind then l = o else table.remove(B.list, i) end
      break
    end
  end
  if l then
    same = count(l.dests) == count(p.dests)
    for id in pairs(p.dests) do if not l.dests[id] then same = false end end
  else
    l = { name = who.name, kind = p.kind }
    B.list[#B.list + 1] = l
  end
  -- A second line often leaves out what the first one said ("org bank"), so keep that.
  l.from, l.guess = p.from or (same and l.from) or nil, p.guess
  if l.from then l.guess = nil end
  l.copper = p.copper or (same and l.copper) or nil
  l.dests, l.any, l.text, l.t, l.sure, l.app = p.dests, p.any, text, t, p.sure, p.app
  l.class, l.guid, l.channel = who.class or l.class, who.guid or l.guid, who.channel
  if #B.list > MAX then
    local old = 1
    for i, o in ipairs(B.list) do if o.t < B.list[old].t then old = i end end
    table.remove(B.list, old)
  end
  return l, not same
end

function B.drop(l)
  for i, o in ipairs(B.list) do if o == l then table.remove(B.list, i); return end end
end

--- Can the two of you meet? "here" (1), "maybe" (2, worked out or not said), "away" (3).
function B.place(l, city)
  if not city then return l.from and "away" or "maybe" end
  if l.from then return l.from == city and "here" or "away" end
  if l.guess then return l.guess == city and "here" or "maybe" end
  return "maybe"
end
local RANK = { here = 1, maybe = 2, away = 3 }

--- Does it go to one of these cities? `to` is a set; nil means all.
function B.fits(l, to)
  if not to then return true end
  if l.any then
    -- No city named: any of them but the one they're in.
    for id in pairs(to) do if id ~= l.from then return true end end
    return false
  end
  for id in pairs(to) do if l.dests[id] then return true end end
  return false
end

--- What to show: one kind, going to one of `to`, the ones you can meet first, then the newest.
function B.view(kind, to, city, t)
  B.expire(t)
  local out = {}
  for _, l in ipairs(B.list) do if l.kind == kind and B.fits(l, to) then out[#out + 1] = l end end
  table.sort(out, function(a, b)
    local ra, rb = RANK[B.place(a, city)], RANK[B.place(b, city)]
    if ra ~= rb then return ra < rb end
    if a.t ~= b.t then return a.t > b.t end
    return a.name < b.name
  end)
  return out
end

-- ---------- messages ----------
local function name(id) return id and ns.CITY[id].name end
local function names(ids, sep)
  local out = {}
  for _, id in ipairs(ns.CITIES) do if ids[id] then out[#out + 1] = name(id) end end
  return table.concat(out, sep)
end

--- What a whisper says. picks: the cities you chose. tip: what you'll give (a mage names no price).
--- invited: a mage who has just sent an invite with it. The words are ones Parse.lua reads, so two people
--- with this addon understand each other (tools/sim.lua checks).
function B.whisper(l, picks, city, tip, invited)
  local at = city and (" I'm in " .. name(city) .. ".") or ""
  if l.kind == "sell" then
    return "Hi! Could I get a portal to " .. names(picks, " or ") .. ", please?" .. at
      .. ((tip or 0) > 0 and (" I'll tip " .. ns.money(tip) .. ".") or "")
  end
  if l.any then return "Hi! I'm a mage and can open a portal for you." .. at .. " Which city?" end
  local both = {}
  for id in pairs(l.dests) do both[id] = picks[id] end
  return "Hi! I can open a portal to " .. names(next(both) and both or l.dests, " or ") .. "." .. at .. (invited and " Invite sent!" or " Want an invite?")
end

--- The line for Trade chat, or nil when there's nowhere to go. Plain to people, and exact for another copy of
--- this addon: ns.readPost takes it apart again. Changing it? Older copies must still understand it.
---   WTB Portal - From: Orgrimmar - To: Undercity - Tip: 1g
---   WTS Portal - From: Orgrimmar - To: Undercity, Thunder Bluff - Tips welcome
function B.post(mage, picks, city, tip)
  local where = {}
  for id in pairs(picks) do if id ~= city then where[id] = true end end
  if not next(where) then return nil end
  return (mage and "WTS" or "WTB") .. " Portal" .. (city and (" - From: " .. name(city)) or "") .. " - To: " .. names(where, ", ")
    .. (mage and " - Tips welcome" or (tip or 0) > 0 and (" - Tip: " .. ns.money(tip)) or "")
end
ns.names = names

return ns
