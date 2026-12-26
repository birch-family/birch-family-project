-- Beacons on the herbs and ore the minimap shows (part of JB Warlock Sixty). Any character with Find Herbs or
-- Find Minerals on.
--
-- WoW draws the yellow dots itself and tells no addon where they are. But Forever's minimap can be asked what a
-- point on it would say under the mouse (Minimap:UpdateMouseoverAtPoint, then C_TooltipInfo.GetMinimapMouseover).
-- So this file asks at points all over the minimap, and where something answers, there's a dot. What it is comes
-- from which tracking is on: herbs with Find Herbs, ore with Find Minerals. The dot's name may be hidden from
-- addons, which doesn't matter: only that something answers.
--
-- WoW documents neither what that point is measured in, nor whether the answer is there at once. So every way in
-- WAYS is tried until one is proven: a herb stands still, so the right way puts a dot on the same spot in the
-- world after you've walked on, north-south and east-west. The way that works is saved for that build of WoW.
--
-- In the real game (1.28.1) no point has given a name yet: about half the answers were an empty tooltip, the rest
-- nothing at all. So a point that answers differently from most of the others counts as a possible dot too, and
-- has to prove itself the same way.
--
-- Whatever comes of that, a herb or ore you come near is marked without the minimap: with a gamepad WoW picks what
-- Interact would act on, up to 20 yards ahead, and tells addons (the loot icon in Hunt.lua goes by the same).
--
-- From then on each dot becomes a mark in the world. Marks stay when you switch tracking, for 45 minutes. One goes
-- when you gather there, when its own tracking is on, you're near, and three looks in a row don't find it, or when
-- you came near it before and now stand there for a while without WoW offering it.
--   * The nearest mark gets a beam of light: WoW's own map pin, the one thing it lets stand in the world for an
--     addon, one at a time. If you've set a map pin yourself, or WoW shows none (it may drop it once you're close),
--     an arrow points there instead.
--   * Marks of the tracking that's off get a small pin on the minimap (WoW draws no dots for those).
-- WoW doesn't tell the up and down arrows on a dot to addons.
--
-- Blizzard's 1.60.2 test version no longer has UpdateMouseoverAtPoint. Without it nothing new is found; it says so.
--
-- Cheap: at most about a millisecond a frame while looking, no looking in a fight, on a flight path, or while the
-- mouse is over the minimap; nothing runs with neither tracking on nor marks here.
local _, ns = ...
local D = {}
ns.dots = D

local tools = ns.tools
if not tools then return end -- half an update loaded: JB.lua tells you to restart WoW
local ask, opt, diag = tools.ask, tools.opt, tools.diag
local WHITE = "Interface\\Buttons\\WHITE8X8"
local KEEP, MAX = 45 * 60, 60 -- seconds a mark stays, and how many
local EDGE = 0.92 -- how far out on the minimap to look (1 is its rim, where WoW parks arrows to far things)
local MS = 1.0 -- milliseconds a frame
local KIND = {
  herb = { "Herb", { 0.35, 1, 0.35 }, "Interface\\Icons\\INV_Misc_Flower_02", "find herbs", { [2383] = true, [8387] = true } },
  ore = { "Ore", { 1, 0.62, 0.2 }, "Interface\\Icons\\INV_Ore_Copper_01", "find minerals", { [2580] = true, [8388] = true } },
}
D.KIND = KIND

local function hidden(v) return ns.isSecret ~= nil and ns.isSecret(v) and true or false end
local function clock() return GetServerTime() end
local function here() if ns.hunt and ns.hunt.here then return ns.hunt.here() end end
local function far(ax, ay, bx, by) return math.sqrt((ax - bx) ^ 2 + (ay - by) ^ 2) end
local function store()
  if type(WarlockSixtyDB) ~= "table" then return { marks = {} } end
  if type(WarlockSixtyDB.dots) ~= "table" then WarlockSixtyDB.dots = {} end
  local s = WarlockSixtyDB.dots
  if type(s.marks) ~= "table" then s.marks = {} end
  return s
end

local function readTracking()
  local M = C_Minimap
  if not (M and M.GetTrackingInfo) then return nil end
  for i = 1, tonumber(ask(M.GetNumTrackingTypes)) or 0 do
    local info = ask(M.GetTrackingInfo, i)
    if type(info) == "table" and not hidden(info.active) and info.active == true then
      local name, id = info.name, info.spellID
      for k, v in pairs(KIND) do
        if (not hidden(name) and type(name) == "string" and name:lower() == v[4]) or (not hidden(id) and id and v[5][id]) then return k end
      end
    end
  end
end

local trackIs, trackAt
--- Which gathering tracking is on: "herb", "ore" or nil. Read once a second, and when WoW says it changed.
function D.tracking()
  local t = GetTime()
  if not trackAt or t - trackAt >= 1 or t < trackAt then trackIs, trackAt = readTracking(), t end
  return trackIs
end

-- ---------- asking the minimap ----------
-- What a point (u right, v up, from -1 to 1) could be measured in. R: half the minimap's width, cx, cy: its middle, s
-- and us: the minimap's and UIParent's scale, w and h: the screen in units (h is 768), px: real pixels a unit,
-- view: yards from the middle to the rim, ix and iy: what WoW's engine calls the screen's width and height (its
-- diagonal is 1). 1.28.0 had the first eleven, 1.28.1 those up to "world"; none answered in the real game.
local MEASURE = {
  { "screen", function(g, u, v) return (g.cx + u * g.R) * g.s, (g.cy + v * g.R) * g.s end },
  { "ui", function(g, u, v) return (g.cx + u * g.R) * g.s / g.us, (g.cy + v * g.R) * g.s / g.us end },
  { "frame", function(g, u, v) return g.cx + u * g.R, g.cy + v * g.R end },
  { "middle", function(g, u, v) return u * g.R, v * g.R end },
  { "middle down", function(g, u, v) return u * g.R, -v * g.R end },
  { "corner", function(g, u, v) return (u + 1) * g.R, (v + 1) * g.R end },
  { "corner down", function(g, u, v) return (u + 1) * g.R, (1 - v) * g.R end },
  { "part", function(_, u, v) return (u + 1) / 2, (v + 1) / 2 end },
  { "part down", function(_, u, v) return (u + 1) / 2, (1 - v) / 2 end },
  { "unit", function(_, u, v) return u, v end },
  { "unit down", function(_, u, v) return u, -v end },
  { "pixel", function(g, u, v) return (g.cx + u * g.R) * g.s * g.px, (g.cy + v * g.R) * g.s * g.px end },
  { "pixel down", function(g, u, v) return (g.cx + u * g.R) * g.s * g.px, (g.h - (g.cy + v * g.R) * g.s) * g.px end },
  { "screen down", function(g, u, v) return (g.cx + u * g.R) * g.s, g.h - (g.cy + v * g.R) * g.s end },
  { "ui down", function(g, u, v) return (g.cx + u * g.R) * g.s / g.us, (g.h - (g.cy + v * g.R) * g.s) / g.us end },
  { "screen part", function(g, u, v) return (g.cx + u * g.R) * g.s / g.w, (g.cy + v * g.R) * g.s / g.h end },
  { "screen part down", function(g, u, v) return (g.cx + u * g.R) * g.s / g.w, 1 - (g.cy + v * g.R) * g.s / g.h end },
  { "middle scaled", function(g, u, v) return u * g.R * g.s, v * g.R * g.s end },
  { "middle scaled down", function(g, u, v) return u * g.R * g.s, -v * g.R * g.s end },
  { "middle pixel", function(g, u, v) return u * g.R * g.s * g.px, v * g.R * g.s * g.px end },
  { "middle pixel down", function(g, u, v) return u * g.R * g.s * g.px, -v * g.R * g.s * g.px end },
  { "corner scaled", function(g, u, v) return (u + 1) * g.R * g.s, (v + 1) * g.R * g.s end },
  { "corner scaled down", function(g, u, v) return (u + 1) * g.R * g.s, (1 - v) * g.R * g.s end },
  { "corner pixel", function(g, u, v) return (u + 1) * g.R * g.s * g.px, (v + 1) * g.R * g.s * g.px end },
  { "corner pixel down", function(g, u, v) return (u + 1) * g.R * g.s * g.px, (1 - v) * g.R * g.s * g.px end },
  { "yards", function(g, u, v) return u * g.view, v * g.view end },
  { "yards down", function(g, u, v) return u * g.view, -v * g.view end },
  { "world", function(g, u, v) local x, y = here(); return (x or 0) + v * g.view, (y or 0) - u * g.view end },
  { "world turned", function(g, u, v) local x, y = here(); return (y or 0) - u * g.view, (x or 0) + v * g.view end },
  { "engine", function(g, u, v) return (g.cx + u * g.R) * g.s / g.w * g.ix, (g.cy + v * g.R) * g.s / g.h * g.iy end },
  { "engine down", function(g, u, v) return (g.cx + u * g.R) * g.s / g.w * g.ix, (1 - (g.cy + v * g.R) * g.s / g.h) * g.iy end },
  { "middle engine", function(g, u, v) return u * g.R * g.s / g.w * g.ix, v * g.R * g.s / g.h * g.iy end },
  { "middle engine down", function(g, u, v) return u * g.R * g.s / g.w * g.ix, -v * g.R * g.s / g.h * g.iy end },
  { "corner engine", function(g, u, v) return (u + 1) * g.R * g.s / g.w * g.ix, (v + 1) * g.R * g.s / g.h * g.iy end },
  { "corner engine down", function(g, u, v) return (u + 1) * g.R * g.s / g.w * g.ix, (1 - v) * g.R * g.s / g.h * g.iy end },
  { "middle part", function(g, u, v) return u * g.R * g.s / g.w, v * g.R * g.s / g.h end },
  { "middle part down", function(g, u, v) return u * g.R * g.s / g.w, -v * g.R * g.s / g.h end },
}
-- GetViewRadius says "yards", not whether that's really the radius.
local SIZES = { 1, 0.5, 2 }
local WAYS = {} -- { measure, soft: tell WoW it isn't the mouse, wait: read a frame later }
for _, wait in ipairs({ false, true }) do
  for _, soft in ipairs({ true, false }) do
    for m in ipairs(MEASURE) do
      WAYS[#WAYS + 1] = { m = m, soft = soft, wait = wait, name = MEASURE[m][1] .. (soft and ", soft" or "") .. (wait and ", next frame" or "") }
    end
  end
end
D.WAYS = WAYS

local calls = {} -- what the game's functions did, for Diagnostics
local function able()
  return Minimap and Minimap.UpdateMouseoverAtPoint and C_TooltipInfo and C_TooltipInfo.GetMinimapMouseover and true or false
end
local function soften(on)
  if not Minimap.SetUsingSoftCursor then calls.soft = "missing"; return end
  local ok, err = pcall(Minimap.SetUsingSoftCursor, Minimap, on)
  if not ok then calls.soft = tostring(err):sub(1, 80) end
end
local function point(way, g, u, v)
  local x, y = MEASURE[way.m][2](g, u, v)
  local ok, err = pcall(Minimap.UpdateMouseoverAtPoint, Minimap, x, y)
  if not ok then calls.point = tostring(err):sub(1, 80) end
end
-- Does something answer? Then its name, when WoW lets an addon read it, and what kind of answer it was.
local function hear()
  local ok, data = pcall(C_TooltipInfo.GetMinimapMouseover)
  if not ok then calls.read = tostring(data):sub(1, 80); return false, nil, "error" end
  if data == nil then return false, nil, "nothing" end
  if hidden(data) then return true, nil, "all hidden" end
  if type(data) ~= "table" then return false, nil, "a " .. type(data) end
  local lines = data.lines
  if hidden(lines) then return true, nil, "lines hidden" end
  if type(lines) ~= "table" then return false, nil, "no lines" end
  if hidden(lines[1]) then return true, nil, "line hidden" end
  if type(lines[1]) ~= "table" then
    local more = ""
    for k in pairs(data) do if k ~= "lines" and k ~= "type" and k ~= "dataInstanceID" then more = more .. " +" .. tostring(k) end end
    return false, nil, "empty lines" .. more
  end
  local text = lines[1].leftText
  if hidden(text) then return true, nil, "name hidden" end
  if type(text) ~= "string" or text == "" then return false, nil, "no text" end
  return true, text, "a name"
end
local heard, moused = {}, {} -- kind of answer -> how often: to the points asked, and under the real mouse
local HOW = { [true] = { [true] = "soft late ", [false] = "soft " }, [false] = { [true] = "late ", [false] = "" } } -- [soft][wait]
local function answer(way)
  local yes, name, what = hear()
  local t = heard[HOW[way.soft][way.wait]]
  if not t then t = {}; heard[HOW[way.soft][way.wait]] = t end
  t[what] = (t[what] or 0) + 1
  return yes, name, what
end
-- What Blizzard's own tooltip shows for what's under the real mouse.
local function shownTip()
  if not GameTooltip or ask(GameTooltip.IsShown, GameTooltip) ~= true then return "no tooltip" end
  local line = GameTooltipTextLeft1
  local ok, text = pcall(function() return line:GetText() end)
  if not ok then return "tooltip unreadable" end
  return hidden(text) and "tooltip hidden" or type(text) == "string" and text ~= "" and "tooltip " .. text:sub(1, 30) or "tooltip empty"
end
local function tally(t)
  local l = {}
  for k, n in pairs(t) do l[#l + 1] = k .. " x" .. n end
  table.sort(l)
  while #l > 10 do table.remove(l) end
  return #l > 0 and table.concat(l, ", ") or "not yet"
end
local function tallyHeard()
  local t = {}
  for how, l in pairs(heard) do for k, n in pairs(l) do t[how .. k] = n end end
  return tally(t)
end

-- A readable name that's no herb or ore: a mailbox, a flight master, someone in your group.
local HERBS = { "peacebloom", "silverleaf", "earthroot", "mageroyal", "briarthorn", "stranglekelp", "bruiseweed", "wild steelbloom", "grave moss",
  "kingsblood", "liferoot", "fadeleaf", "goldthorn", "khadgar's whisker", "wintersbite", "firebloom", "purple lotus", "arthas' tears", "sungrass",
  "blindweed", "ghost mushroom", "gromsblood", "golden sansam", "dreamfoil", "mountain silversage", "plaguebloom", "icecap", "black lotus" }
local function fits(kind, name)
  if not name then return true end
  name = name:lower()
  if kind == "ore" then return (name:find("vein", 1, true) or name:find("deposit", 1, true) or name:find("ore", 1, true)) ~= nil end
  for _, h in ipairs(HERBS) do if name:find(h, 1, true) then return true end end
  return false
end

-- With the real mouse on a dot there's an answer (1.28.2, in the real game). So then each way can be put to the test on
-- the spot: does it move what's asked about off the dot, and back on? What came of that goes into Diagnostics.
local proof = { n = 0, away = {}, back = {} }
local measures
local function prove()
  local g, ok, mx, my = measures(), pcall(GetCursorPosition or function() end)
  if not g or not ok or not tonumber(mx) or not tonumber(my) then return end
  local u, v = (mx / g.s - g.cx) / g.R, (my / g.s - g.cy) / g.R
  if u * u + v * v > 1 then return end
  proof.n = proof.n + 1
  local ou, ov = u > 0 and u - 0.7 or u + 0.7, v > 0 and v - 0.5 or v + 0.5
  for i = 1, #WAYS / 2 do -- (those that answer at once)
    local way = WAYS[i]
    if way.soft then soften(true) end
    point(way, g, ou, ov)
    local still = hear()
    point(way, g, u, v)
    local again = hear()
    if way.soft then soften(false) end
    if not still then proof.away[way.name] = (proof.away[way.name] or 0) + 1 end
    if again and not still then proof.back[way.name] = (proof.back[way.name] or 0) + 1 end
  end
end

-- The points to look at, from the middle out in rows. Every other look is shifted half a step.
local grids = {}
local function grid(step, shift)
  local key = step .. (shift and "s" or "")
  if not grids[key] then
    local t, o = {}, shift and step / 2 or 0
    for v = -1 + o, 1, step do
      for u = -1 + o, 1, step do if u * u + v * v <= EDGE * EDGE then t[#t + 1] = { u, v } end end
    end
    grids[key] = t
  end
  return grids[key]
end

local COARSE, SLOW = 0.085, 0.09 -- steps: when the answer is there at once, and when each point takes a frame
local look -- the look over the minimap going on now
local looks = 0
-- The minimap's measures on screen, or nil.
function measures()
  local R, s, us = tonumber(ask(Minimap.GetWidth, Minimap)), tonumber(ask(Minimap.GetEffectiveScale, Minimap)), tonumber(ask(UIParent.GetEffectiveScale, UIParent))
  local okC, cx, cy = pcall(Minimap.GetCenter, Minimap)
  local view = tonumber(ask(C_Minimap and C_Minimap.GetViewRadius))
  if not (R and R > 0 and s and us and okC and tonumber(cx) and tonumber(cy) and view and view > 0) then return nil end
  local pw, ph = 0, 0
  if GetPhysicalScreenSize then
    local ok, a, b = pcall(GetPhysicalScreenSize)
    if ok then pw, ph = tonumber(a) or 0, tonumber(b) or 0 end
  end
  if pw <= 0 or ph <= 0 then pw, ph = 1280, 768 end
  local a = pw / ph
  return { R = R / 2, s = s, us = us, cx = cx, cy = cy, h = 768, w = 768 * a, px = ph / 768, view = view,
    ix = a / math.sqrt(a * a + 1), iy = 1 / math.sqrt(a * a + 1) }
end
local function begin(way, kind)
  local g = measures()
  local x, y, map = here()
  if not g or not x then return false end
  local turns = tostring(ask(GetCVar, "rotateMinimap")) == "1"
  if turns and not ns.hunt.faces() then return false end
  looks = looks + 1
  local step = way.wait and SLOW or COARSE
  look = { way = way, kind = kind, g = g, view = g.view, map = map, x = x, y = y,
    turns = turns, step = step, pts = grid(step, looks % 2 == 0), i = 0, hits = {}, count = {} }
  if way.soft and way.wait then soften(true) end -- (else only while asking: see tick)
  return true
end
local function stop()
  if look and look.way.soft and look.way.wait then soften(false) end
  look = nil
end

-- A hit, with where in the world it is for each of SIZES (you may be moving, so from where you are now).
local function hit(p, name)
  local x, y = here()
  if not x then return end
  local h = { u = p[1], v = p[2], name = name }
  local fn, fw = 1, 0 -- up on the minimap, as north and west
  if look.turns then local f = ns.hunt.faces() or 0; fn, fw = math.cos(f), math.sin(f) end
  for i, size in ipairs(SIZES) do
    local r = look.view * size
    h[i] = { x + (p[2] * fn + p[1] * fw) * r, y + (p[2] * fw - p[1] * fn) * r }
  end
  look.hits[#look.hits + 1] = h
end
-- What came back for a point. A tooltip is a dot; so may be an answer unlike the usual one for this way of asking.
local known -- { way =, size =, odd = proven by unusual answers } once proven
local function take(l, p)
  local yes, name, what = answer(l.way)
  if yes then hit(p, name); l.yes = (l.yes or 0) + 1; return end
  l.count[what] = (l.count[what] or 0) + 1
  if what ~= (l.way.usual or "nothing") and not l.yes and not (known and not known.odd) then hit(p); l.hits[#l.hits].odd = true end
end
-- Were they really the unusual ones? If not, this look says nothing yet, and the next one knows better.
local function sift(l)
  if l.yes then
    for i = #l.hits, 1, -1 do if l.hits[i].odd then table.remove(l.hits, i) end end
    return true
  end
  local most, n = nil, 0
  for what, c in pairs(l.count) do if c > n then most, n = what, c end end
  if most and most ~= (l.way.usual or "nothing") then l.way.usual = most; return false end
  return true
end
-- Hits next to each other are one dot.
local function group(hits, reach)
  local out, left = {}, {}
  for i = 1, #hits do left[i] = true end
  for i = 1, #hits do
    if left[i] then
      left[i] = false
      local todo, g = { hits[i] }, {}
      while #todo > 0 do
        local h = table.remove(todo)
        g[#g + 1] = h
        for j = 1, #hits do
          if left[j] and far(h.u, h.v, hits[j].u, hits[j].v) <= reach then left[j] = false; todo[#todo + 1] = hits[j] end
        end
      end
      out[#out + 1] = g
    end
  end
  return out
end
local function middle(g)
  local m = { u = 0, v = 0 }
  for i in ipairs(SIZES) do m[i] = { 0, 0 } end
  for _, h in ipairs(g) do
    m.u, m.v, m.name = m.u + h.u / #g, m.v + h.v / #g, m.name or h.name
    for i in ipairs(SIZES) do m[i][1], m[i][2] = m[i][1] + h[i][1] / #g, m[i][2] + h[i][2] / #g end
  end
  return m
end

-- One frame's worth. Returns the dots when the look is done, nil while it isn't, false when it's no use.
local function step()
  local l, way = look, look.way
  local timer = debugprofilestop
  local t0 = timer and timer() or 0
  local n = 0
  while true do
    if way.wait and l.asked then -- what the last frame's point says
      l.asked = nil
      take(l, l.pts[l.i])
    end
    l.i = l.i + 1
    local p = l.pts[l.i]
    if not p then break end
    point(way, l.g, p[1], p[2])
    if way.wait then l.asked = true; return nil end
    take(l, p)
    n = n + 1
    if timer then if n % 4 == 0 and timer() - t0 > MS then return nil end elseif n >= 40 then return nil end
  end
  if not l.fine then
    if not sift(l) then return false end
    l.tried, l.found = #l.pts, #l.hits
    -- something answering nearly everywhere isn't about the point asked for
    if #l.hits > #l.pts * 0.4 then l.everywhere = true; return false end
    local groups = group(l.hits, l.step * 1.6)
    if #groups == 0 then return {} end
    if not l.yes and #groups > 15 then return false end -- unusual answers all over the place: noise
    if way.wait then -- that took seconds and you may have moved on: no second pass, the next looks make up for it
      local dots = {}
      for i, g in ipairs(groups) do dots[i] = middle(g) end
      return dots
    end
    -- again round each, closer together, for where its middle is
    l.fine, l.pts, l.i, l.hits = true, {}, 0, {}
    for i = 1, math.min(#groups, 12) do
      local m = middle(groups[i])
      for a = -3, 3 do for b = -3, 3 do l.pts[#l.pts + 1] = { m.u + a * l.step * 0.4, m.v + b * l.step * 0.4 } end end
    end
    return nil
  end
  local dots = {}
  for _, g in ipairs(group(l.hits, l.step * 0.65)) do dots[#dots + 1] = middle(g) end
  return dots
end

-- ---------- which way is right ----------
local tests = {} -- WAYS index -> { dots (seen in all), looks, hits, everywhere, base, sizes = { { n, w, ok, no } } }
local queue, rounds, ripe = {}, 0, nil -- ripe: the round something was first proven in
local function near(view) return math.max(5, math.min(14, view * 0.05)) end -- yards two sightings of one dot may differ

function D.forget() store().how, known, tests, queue, rounds, heard, ripe = nil, nil, {}, {}, 0, {}, nil end
local function build() local _, b = GetBuildInfo(); return tostring(b) end
local function recall()
  local h = store().how
  known = nil
  if type(h) == "table" and h.build == build() then
    for _, w in ipairs(WAYS) do if w.name == h.way and SIZES[h.size] then known = { way = w, size = h.size, odd = h.odd } end end
  end
end
local function judge(at, dots, view, x, y)
  local t = tests[at]
  t.dots = t.dots + #dots
  if #dots == 0 then return end
  local base = t.base
  if not base or base.view ~= view then t.base = { x = x, y = y, dots = dots, view = view }; return end
  local dn, dw = math.abs(x - base.x), math.abs(y - base.y)
  local again = false
  for i, size in ipairs(SIZES) do
    local s, close = t.sizes[i], near(view * size)
    if dn >= 3 * close or dw >= 3 * close then
      local due, same, drift = 0, 0, 0
      for _, b in ipairs(base.dots) do
        if far(b[i][1], b[i][2], x, y) < view * size * 0.75 then
          due = due + 1
          local nearest = close + 1
          for _, d in ipairs(dots) do nearest = math.min(nearest, far(b[i][1], b[i][2], d[i][1], d[i][2])) end
          if nearest <= close then same, drift = same + 1, drift + nearest end
        end
      end
      if due > 0 then
        if same >= due * 0.6 then
          s.ok = s.ok + 1
          s.moved, s.drift = (s.moved or 0) + math.sqrt(dn * dn + dw * dw) * same, (s.drift or 0) + drift
          s.n, s.w = s.n or dn >= 3 * close, s.w or dw >= 3 * close
        else s.no, s.n, s.w = s.no + 1, nil, nil end
      end
      if s.n and s.w or due == 0 or same < due * 0.6 then again = true end
    end
  end
  if again and math.max(dn, dw) >= 3 * near(view * 2) then t.base = { x = x, y = y, dots = dots, view = view } end
end
-- Did it see anything that isn't just noise? A tooltip, or unusual answers that were in the same place again.
local function real(t)
  if t.dots == 0 then return false end
  if t.yes then return true end
  for _, s in ipairs(t.sizes) do if s.ok >= 2 and s.ok > s.no then return true end end
  return false
end
-- Its dots were never where they'd been: no need to look at that one every round.
local function hopeless(t)
  local no = 0
  for _, s in ipairs(t.sizes) do if s.ok > s.no then return false end no = math.max(no, s.no) end
  return no >= 2
end
local STILL = 0.06 -- yards a dot may creep for each yard you move (the slow ways look less closely: three times that)
-- The proven way that sees the most (one that's off by half a minimap also holds still, but misses dots), and of
-- those the one whose dots hold stillest: with a size a little off they creep along as you move.
local function decide()
  local best, quick, most = nil, false, 0
  for at, t in pairs(tests) do quick = quick or (real(t) and not WAYS[at].wait) end
  local fit = {}
  for at, t in pairs(tests) do
    for i, s in ipairs(t.sizes) do
      if s.n and s.w and s.ok >= 2 and s.ok > s.no * 2 and not (quick and WAYS[at].wait) then
        local sees = t.dots / t.looks
        most = math.max(most, sees)
        fit[#fit + 1] = { at = at, size = i, sees = sees, creep = s.drift / s.moved }
      end
    end
  end
  for _, f in ipairs(fit) do
    if f.sees >= most * 0.55 and (not best or f.creep < best.creep) then best = f end
  end
  if not best then ripe = nil; return end
  -- two more rounds first: the ways take turns, and a better one may not have had the distance yet. And up to
  -- twenty more when its dots creep along: that's a size a little off, and the right way is still to come.
  ripe = ripe or rounds
  if rounds < ripe + 2 or (best.creep > (WAYS[best.at].wait and STILL * 3 or STILL) and rounds < ripe + 22) then return end
  known = { way = WAYS[best.at], size = best.size, odd = not tests[best.at].yes or nil }
  store().how = { build = build(), way = known.way.name, size = best.size, odd = known.odd }
  if ns.say then ns.say("Dot beacons: found out how to read the minimap. Herbs and ore it shows now get a beacon.") end
end
-- The ways for the next round: those that ever saw anything, else all that answer at once, and every other round
-- (after the fourth: every round, and the quick ones only every fifth) the next ten slow ones (each of those takes about five seconds).
local slowAt = 0
local function refill()
  if rounds > 0 then decide(); if known then return end end
  rounds = rounds + 1
  local any, quick = false, false
  for at, t in pairs(tests) do if real(t) then any = true; quick = quick or not WAYS[at].wait end end
  -- (quick: WoW answers at once, so the slow ways have nothing to add)
  for at, w in ipairs(WAYS) do
    tests[at] = tests[at] or { dots = 0, hits = 0, looks = 0, sizes = { { ok = 0, no = 0 }, { ok = 0, no = 0 }, { ok = 0, no = 0 } } }
    local use
    if any and rounds % 6 ~= 0 then use = tests[at].dots > 0 and not hopeless(tests[at]) else use = (not w.wait and (any or rounds <= 4 or rounds % 5 == 0)) or (any and tests[at].dots > 0) end
    if quick and w.wait then use = false end
    if use then queue[#queue + 1] = at end
  end
  if not quick and rounds % (any and 6 or rounds <= 4 and 2 or 1) == 0 then
    local half = #WAYS / 2 -- (the second half of WAYS waits a frame)
    for _ = 1, 10 do
      slowAt = slowAt % half + 1
      if tests[half + slowAt].dots == 0 then queue[#queue + 1] = half + slowAt end
    end
  end
end

-- ---------- marks ----------
-- { k = kind, x, y, m = map, t = last seen, n = times seen, miss, name, no = not a herb or ore after all,
--   guid and err (how many yards it may be off) when you've been near it }
local function drop(list, i) table.remove(list, i) end
local function tidy()
  local list, t = store().marks, clock()
  for i = #list, 1, -1 do if type(list[i]) ~= "table" or t - (list[i].t or 0) > KEEP then drop(list, i) end end
  while #list > MAX do
    local old = 1
    for i, m in ipairs(list) do if m.t < list[old].t then old = i end end
    drop(list, old)
  end
end
local ignored, lookedAt
local function learn(dots, l)
  local list, close = store().marks, near(l.view * SIZES[known.size])
  local r = l.view * SIZES[known.size]
  local x, y = here()
  if not x then return end
  for _, d in ipairs(dots) do
    if not fits(l.kind, d.name) then ignored = d.name
    else
      local p, best, bestD, other = d[known.size], nil, close * 1.5, nil
      for _, m in ipairs(list) do
        local e = m.m == l.map and far(m.x, m.y, p[1], p[2])
        if e and (m.k == l.kind or m.no) and e <= bestD then best, bestD = m, e
        elseif e and m.k ~= l.kind and e <= close * 0.6 then other = m end
      end
      if best and best.no then best.t = clock()
      elseif not best and other and not d.name then
        -- there with the other tracking too, look after look: so it's neither. A quest giver, a mailbox.
        other.both = (other.both or 0) + 1
        if other.both >= 3 then other.no, other.t = true, clock() end
      elseif best then
        local w = 1 / math.min(best.n + 1, 6)
        best.x, best.y = best.x + (p[1] - best.x) * w, best.y + (p[2] - best.y) * w
        best.n, best.t, best.miss, best.name, best.seen = best.n + 1, clock(), 0, d.name or best.name, true
      else
        list[#list + 1] = { k = l.kind, x = p[1], y = p[2], m = l.map, t = clock(), n = 1, miss = 0, name = d.name, seen = true }
      end
    end
  end
  for i = #list, 1, -1 do
    local m = list[i]
    if m.m == l.map and m.k == l.kind and not m.seen and not m.no and far(m.x, m.y, x, y) < r * 0.75 then
      m.miss = (m.miss or 0) + 1
      if m.miss >= (m.n < 2 and 1 or 3) then drop(list, i) end
    end
    m.seen = nil
  end
  lookedAt = GetTime()
  tidy()
end
--- The marks to show on this map, nearest first: { mark, yards }.
function D.near()
  local x, y, map = here()
  local out = {}
  if not x then return out end
  for _, m in ipairs(store().marks) do
    if m.m == map and m.n >= 2 and not m.no then out[#out + 1] = { m, far(m.x, m.y, x, y) } end
  end
  table.sort(out, function(a, b) return a[2] < b[2] end)
  return out
end
local lastGather, off = nil, 0

-- ---------- what you're near ----------
-- Where it is: straight ahead of you. How far off isn't said, only whether you can reach it, so the place gets
-- better as you walk up to it.
local taken, metAt, stood = {}, setmetatable({}, { __mode = "k" }), setmetatable({}, { __mode = "k" })
local lastMet, met = nil, 0
local function sortOf(name, cursor)
  -- ("unable" in front: too far off yet, or not enough skill)
  if type(cursor) == "string" then
    if cursor:find("herb", 1, true) then return "herb" elseif cursor == "mine" or cursor == "unablemine" then return "ore" end
  end
  name = type(name) == "string" and name:lower()
  if not name then return nil end
  if name:find(" vein$") or name:find(" deposit$") then return "ore" end
  for _, h in ipairs(HERBS) do if name == h then return "herb" end end
end
local function byGuid(guid)
  if not guid then return nil end
  for i, m in ipairs(store().marks) do if m.guid == guid then return m, i end end
end
--- Marks the herb or ore WoW's Interact is on, if it's one.
function D.meet()
  if not tools.on("dots") or not D.tracking() or not ns.hunt.object then return end
  local there, guid, name, cursor = ns.hunt.object()
  if not there or taken[guid or 0] or (not guid and GetTime() - (taken.at or -99) < 6) then return end
  local kind = sortOf(name, cursor)
  local x, y, map = here()
  local f = ns.hunt.faces()
  if not kind or not x or not f then return end
  local reach = ask(UnitIsInInteractRange, "softinteract") == true
  local moving = (tonumber(ask(GetUnitSpeed, "player")) or 0) > 0
  local d, err = reach and 3 or moving and 17 or 12, reach and 3 or 8
  local px, py = x + math.cos(f) * d, y + math.sin(f) * d
  local list, m = store().marks, byGuid(guid)
  if not m then
    local bestD = 15
    for _, o in ipairs(list) do
      local e = o.m == map and o.k == kind and (not o.guid or o.guid == "?" or not guid) and far(o.x, o.y, px, py)
      if e and e < bestD then m, bestD = o, e end
    end
    if m then m.err = m.err or 4 else m = { k = kind, x = px, y = py, m = map, n = 2, miss = 0, err = err }; list[#list + 1] = m end
    if not m.guid then met = met + 1 end
    m.guid = guid or "?" -- ("?": WoW hides which one it is)
    lastMet = ("%s (%s, cursor %s)"):format(tostring(name or "name hidden"), kind, tostring(cursor or "none"))
  end
  if err < (m.err or 99) then m.x, m.y, m.err = px, py, err end
  m.t, m.n, m.no, m.name = clock(), math.max(m.n or 0, 2), nil, name or m.name
  metAt[m], stood[m] = GetTime(), nil
  tidy()
  return m
end
-- One you've been near before, and now you stand there and WoW doesn't offer it: someone else took it.
local STAND, GONE = 8, 6 -- yards, seconds
local function missed(dt)
  local x, y, map = here()
  if not x or (InCombatLockdown and InCombatLockdown()) then return end
  local list, t = store().marks, GetTime()
  for i = #list, 1, -1 do
    local m = list[i]
    if m.guid and m.m == map and far(m.x, m.y, x, y) <= STAND and t - (metAt[m] or 0) > GONE then
      stood[m] = (stood[m] or 0) + dt
      if stood[m] >= GONE then drop(list, i) end
    end
  end
end

--- You just gathered something: the mark there is done. kind: "herb" or "ore", when known. It's also the one
--- check on the way itself: three in a row with nothing marked where you stand, and it's worked out anew.
function D.gathered(kind, guid)
  local x, y, map = here()
  if not x then return end
  if guid then taken[guid] = true end
  taken.at = GetTime()
  local list, best, bestD = store().marks, nil, 15
  local own, at = byGuid(guid)
  if own then
    lastGather = ("mark was %d yd off"):format(far(own.x, own.y, x, y) + 0.5)
    drop(list, at); off = 0
    return
  end
  if not kind then return end
  for i, m in ipairs(list) do
    local d = m.m == map and not m.no and far(m.x, m.y, x, y)
    if d and d < bestD then best, bestD = i, d end
  end
  lastGather = best and ("mark was %d yd off"):format(bestD + 0.5) or "no mark within 15 yd"
  if best then drop(list, best); off = 0
  elseif known and kind and kind == D.tracking() and lookedAt and GetTime() - lookedAt < 20 then
    off = off + 1
    if off >= 3 then off = 0; D.forget(); store().marks = {}; lastGather = lastGather .. ", three times: starting over" end
  end
end
function D.clear() store().marks = {}; D.show() end

-- ---------- the beacon ----------
local ARRIVE, AGAIN = 10, 25 -- yards: this near WoW's pin isn't put up a second time, this far it may be
local tried = setmetatable({}, { __mode = "k" }) -- marks WoW's pin was put on since you came near
local shown = {} -- what was on screen -> how often, for Diagnostics
local target, pinned, pinAt, beam, arrow, state = nil, nil, 0, nil, nil, "nothing to show"
local quest -- what WoW was leading you to before
local function mine()
  local p = pinned or store().pin
  if not p then return false end
  local w = ask(C_Map and C_Map.GetUserWaypoint)
  local pos = type(w) == "table" and w.position
  return type(pos) == "table" and w.uiMapID == p[1] and math.abs(pos.x - p[2]) < 0.0005 and math.abs(pos.y - p[3]) < 0.0005
end
local function release()
  if (pinned or store().pin) and mine() then
    pcall(C_Map.ClearUserWaypoint)
    if quest and C_SuperTrack and C_SuperTrack.SetSuperTrackedQuestID then pcall(C_SuperTrack.SetSuperTrackedQuestID, quest) end
  end
  pinned, store().pin, quest = nil, nil, nil
end
-- Puts WoW's map pin on a mark. Returns true, or why not.
local function pin(m)
  if not (C_Map and C_Map.SetUserWaypoint and C_Map.GetMapPosFromWorldPos and UiMapPoint and CreateVector2D and C_SuperTrack) then return "this WoW has no map pins" end
  if ask(C_Map.HasUserWaypoint) and not mine() then return "you have a map pin of your own" end
  if ask(C_SuperTrack.IsSuperTrackingCorpse) then return "WoW leads to your body" end
  local zone = ask(C_Map.GetBestMapForUnit, "player")
  local ok, id, pos = pcall(C_Map.GetMapPosFromWorldPos, m.m, CreateVector2D(m.x, m.y), zone)
  if not ok or hidden(id) or type(pos) ~= "table" then return "no place on the map" end
  if pos.x < 0 or pos.x > 1 or pos.y < 0 or pos.y > 1 then return "outside this zone's map" end
  if ask(C_Map.CanSetUserWaypointOnMap, id) ~= true then return "no pins on this map" end
  if not pinned then
    local q = ask(C_SuperTrack.GetSuperTrackedQuestID)
    quest = type(q) == "number" and q > 0 and q or nil
  end
  local set, err = pcall(function()
    C_Map.SetUserWaypoint(UiMapPoint.CreateFromCoordinates(id, pos.x, pos.y))
    C_SuperTrack.SetSuperTrackedUserWaypoint(true)
  end)
  if not set then return "error: " .. tostring(err):sub(1, 80) end
  pinned = { id, pos.x, pos.y, m.x, m.y }
  store().pin = { id, pos.x, pos.y } -- (so it's known as ours after a /reload)
  pinAt = GetTime()
  return true
end

local function buildBeam()
  beam = CreateFrame("Frame", "JBDotBeacon", UIParent)
  beam:SetSize(40, 330)
  beam:SetFrameStrata("BACKGROUND")
  beam.glow = beam:CreateTexture(nil, "BACKGROUND")
  beam.glow:SetTexture(WHITE); beam.glow:SetSize(22, 320); beam.glow:SetPoint("BOTTOM")
  beam.core = beam:CreateTexture(nil, "ARTWORK")
  beam.core:SetTexture(WHITE); beam.core:SetSize(5, 320); beam.core:SetPoint("BOTTOM")
  for _, t in ipairs({ beam.glow, beam.core }) do if t.SetBlendMode then t:SetBlendMode("ADD") end end
  beam.icon = beam:CreateTexture(nil, "OVERLAY")
  beam.icon:SetSize(30, 30); beam.icon:SetPoint("BOTTOM", 0, 40)
  beam.text = beam:CreateFontString(nil, "OVERLAY")
  beam.text:SetFont("Fonts\\FRIZQT__.TTF", 14, "OUTLINE")
  beam.text:SetPoint("BOTTOM", beam.icon, "TOP", 0, 3)
  beam:Hide()
end
local function buildArrow()
  arrow = CreateFrame("Frame", "JBDotArrow", UIParent)
  arrow:SetSize(220, 90)
  arrow:SetPoint("TOP", 0, -40)
  arrow:SetFrameStrata("LOW")
  local ok, a = pcall(ns.hunt.buildArrow, arrow)
  arrow.arrow = ok and a or nil
  if arrow.arrow then arrow.arrow:SetPoint("TOP") end
  arrow.text = arrow:CreateFontString(nil, "OVERLAY")
  arrow.text:SetFont("Fonts\\FRIZQT__.TTF", 14, "OUTLINE")
  arrow.text:SetPoint("BOTTOM", 0, 4)
  arrow:Hide()
end
local function hideAll()
  if beam then beam:Hide(); beam.on = nil end
  if arrow then arrow:Hide() end
end
local function word(m) return m.name or KIND[m.k][1] end

-- Our beam on plate (the thing's own nameplate), else on the frame WoW keeps over its pin. True when it shows, or
-- WoW's own arrow at the screen's edge does.
local function light(m, plate)
  local N = C_Navigation
  local frame = plate or N and ask(N.GetFrame)
  if not frame then return false end
  if not beam then buildBeam() end
  if beam.on ~= frame then
    beam:ClearAllPoints()
    local ok = pcall(beam.SetPoint, beam, "BOTTOM", frame, "CENTER", 0, 0)
    if not ok then return false end
    beam.on = frame
  end
  if beam.kind ~= m.k then
    beam.kind = m.k
    local c = KIND[m.k][2]
    beam.glow:SetVertexColor(c[1], c[2], c[3], 0.22)
    beam.core:SetVertexColor(c[1], c[2], c[3], 0.75)
    beam.icon:SetTexture(KIND[m.k][3])
    beam.text:SetTextColor(c[1], c[2], c[3])
  end
  if beam.said ~= word(m) then beam.said = word(m); beam.text:SetText(word(m)) end
  beam:SetAlpha(ns.hunt.opacity())
  beam:SetShown(plate ~= nil or ask(N.HasValidScreenPosition) ~= false and ask(N.WasClampedToScreen) ~= true)
  return true
end
local function lead(m, d, x, y)
  if ns.places and ns.places.target() then if arrow then arrow:Hide() end return end -- (that arrow stands there)
  if not arrow then buildArrow() end
  local said = d < 5 and word(m) .. "\nright here" or ("%s\n~%d yd"):format(word(m), d + 0.5)
  if arrow.said ~= said then arrow.said = said; arrow.text:SetText(said) end
  local f = ns.hunt.faces()
  if arrow.arrow then
    arrow.arrow:SetShown(f ~= nil and d >= 4)
    if f then ns.hunt.turnArrow(arrow.arrow, math.atan2(m.y - y, m.x - x) - f) end
  end
  arrow:Show()
end

-- Pins on the minimap for the tracking that's off. (On a frame of ours: Blizzard manages the minimap's own.)
local over
local function pins(list, kind, x, y)
  local view = tonumber(ask(C_Minimap and C_Minimap.GetViewRadius))
  if not view then if over then over:Hide() end return end
  if not over then
    over = CreateFrame("Frame", "JBDotPins", UIParent)
    over:SetPoint("CENTER", Minimap, "CENTER")
    over:SetSize(1, 1)
    over:SetFrameStrata("MEDIUM")
    over.pins = {}
  end
  local n, r = 0, view * (known and SIZES[known.size] or 1)
  local R = (tonumber(ask(Minimap.GetWidth, Minimap)) or 0) / 2 * (Minimap:GetEffectiveScale() or 1) / (over:GetEffectiveScale() or 1)
  local f = tostring(ask(GetCVar, "rotateMinimap")) == "1" and ns.hunt.faces() or 0
  local c, s = math.cos(f), math.sin(f)
  for _, e in ipairs(list) do
    local m = e[1]
    if m.k ~= kind and e[2] < r * 0.95 and n < 20 then
      n = n + 1
      local p = over.pins[n]
      if not p then p = over:CreateTexture(nil, "OVERLAY"); p:SetSize(11, 11); over.pins[n] = p end
      local dn, dw = (m.x - x) / r, (m.y - y) / r
      p:SetTexture(KIND[m.k][3])
      p:ClearAllPoints()
      p:SetPoint("CENTER", over, "CENTER", (dn * s - dw * c) * R, (dn * c + dw * s) * R)
      p:Show()
    end
  end
  for i = n + 1, #over.pins do over.pins[i]:Hide() end
  over:SetShown(n > 0)
end

-- Draws what there is to show. Returns whether there's anything.
local function draw()
  local list = tools.on("dots") and D.near() or {}
  local x, y = here()
  if #list == 0 or not x or ask(UnitIsDeadOrGhost, "player") then
    release(); hideAll(); target = nil
    if over then over:Hide() end
    state = #list == 0 and "nothing to show" or "not now"
    return #list > 0
  end
  pins(list, D.tracking(), x, y)
  local best, bestD, now, nowD
  for _, e in ipairs(list) do
    local m, d = e[1], e[2]
    if d > AGAIN then tried[m] = nil end
    if m == target then now, nowD = m, d end
    if not best then best, bestD = m, d end
  end
  -- it stays on one until another is clearly nearer
  if now and not (bestD < nowD * 0.7 and bestD < nowD - 10) then best, bestD = now, nowD end
  target = best
  -- WoW's Interact is on it right now and it has a nameplate: that's exactly where it is
  local plate = metAt[best] and GetTime() - metAt[best] < 0.5 and ns.hunt.objectPlate and ns.hunt.objectPlate()
  if plate and light(best, plate) then
    release(); state = "beam on it"
    if arrow then arrow:Hide() end
    return true
  end
  local why = true
  if pinned and bestD > AGAIN and GetTime() - pinAt > 5 and ask(C_SuperTrack.IsSuperTrackingAnything) == false then pinned = nil end -- (WoW drops it on arrival)
  if not pinned or not mine() or far(pinned[4], pinned[5], best.x, best.y) > 4 then
    if bestD <= ARRIVE and tried[best] then why = "close by" else why = pin(best); tried[best] = true end
  end
  if why == true then
    if light(best) then state = "beam"; if arrow then arrow:Hide() end; return true end
    -- WoW needs a moment to put its frame there
    if GetTime() - pinAt < 1.5 then state = "waiting for WoW's pin"; return true end
    why = "WoW's pin has no place on screen"
  end
  if beam then beam:Hide() end
  state = "arrow: " .. why
  lead(best, bestD, x, y)
  return true
end
--- The same, five times a second, and counts what was on screen.
function D.show()
  local any = draw()
  if any then shown[state] = (shown[state] or 0) + 1 end
  return any
end

-- ---------- running ----------
local run = CreateFrame("Frame")
run:Hide()
local nextLook, sinceShow, sinceNote, busy, told = 0, 0, 0, nil, nil
local sinceMouse = 0
local function note(kind)
  local d = diag()
  if not d then return end
  local out = { able() and "WoW can be asked" or "this WoW can't be asked (no UpdateMouseoverAtPoint)" }
  for k, v in pairs(calls) do out[#out + 1] = k .. ": " .. v end
  out[#out + 1] = "tracking " .. (kind or "neither")
  if known then out[#out + 1] = "way: " .. known.way.name .. ", size " .. SIZES[known.size] .. (known.odd and ", by unusual answers" or "")
  else
    local l = {}
    for at, t in pairs(tests) do
      if t.hits > 0 then
        local s = {}
        for i, z in ipairs(t.sizes) do s[i] = ("%s %d/%d%s%s"):format(SIZES[i], z.ok, z.no, z.n and "n" or "", z.w and "w" or "") end
        l[#l + 1] = ("%s: %s, %d dots, %s"):format(WAYS[at].name, t.everywhere and "answers everywhere" or t.hits .. " hits", t.dots, table.concat(s, " "))
      end
    end
    table.sort(l)
    while #l > 8 do table.remove(l) end
    out[#out + 1] = ("still trying, round %d, %d looks: %s"):format(rounds, looks, #l > 0 and table.concat(l, " | ") or "nothing answered")
  end
  if not known then out[#out + 1] = "answers to points: " .. tallyHeard() .. "; under the real mouse: " .. tally(moused) end
  if proof.n > 0 then out[#out + 1] = ("tried on a dot under the mouse x%d: moved off: %s; and back: %s"):format(proof.n, tally(proof.away), tally(proof.back)) end
  if D.named then out[#out + 1] = "names " .. D.named end
  if ignored then out[#out + 1] = "ignored " .. ignored end
  local c = { herb = 0, ore = 0, no = 0 }
  for _, m in ipairs(store().marks) do local k = m.no and "no" or m.k; if c[k] then c[k] = c[k] + 1 end end
  out[#out + 1] = ("%d herb and %d ore marks, %d neither"):format(c.herb, c.ore, c.no)
  out[#out + 1] = met .. " met on the way" .. (lastMet and ", last " .. lastMet or "")
  out[#out + 1] = "showing: " .. state .. " (so far: " .. tally(shown) .. ")"
  if lastGather then out[#out + 1] = "last gathered: " .. lastGather end
  local s = table.concat(out, "; "):sub(1, 1500)
  if d.dots ~= s then d.dots = s end
end
D.note = note

-- Why not to look now, or nil.
local function hold()
  if InCombatLockdown and InCombatLockdown() then return "fight" end
  if ask(UnitOnTaxi, "player") or ask(UnitIsDeadOrGhost, "player") then return "away" end
  if ask(Minimap.IsVisible, Minimap) == false or ask(Minimap.IsMouseOver, Minimap) == true then return "minimap" end
end

local function done(dots)
  local l = look
  for _, h in ipairs(l.hits) do D.named = h.name and "readable" or "hidden" end
  local x, y = here()
  local view = tonumber(ask(C_Minimap.GetViewRadius))
  stop()
  nextLook = known and 1 or 0
  if not x or view ~= l.view or D.tracking() ~= l.kind then return end -- zoomed or switched meanwhile
  if known then if dots then learn(dots, l) end return end
  local t = tests[l.at]
  if not t then return end
  t.yes = t.yes or l.yes and true or nil
  t.looks, t.hits, t.everywhere = t.looks + 1, t.hits + (l.found or 0), l.everywhere
  if dots then
    judge(l.at, dots, l.view, x, y)
    -- a slow round takes a minute or two, so one that saw something is looked at again in between
    if #dots > 0 and l.way.wait and #queue > 2 and (t.again or 0) < 4 then t.again = (t.again or 0) + 1; table.insert(queue, 3, l.at) end
  end
end

local function tick(dt)
  sinceShow = sinceShow + dt
  if sinceShow >= 0.2 then
    sinceShow = 0
    busy = D.tracking()
    D.meet(); missed(0.2)
    local any = D.show()
    sinceNote = sinceNote + 1
    if sinceNote >= 10 then sinceNote = 0; note(busy) end
    if not tools.on("dots") or (not any and (not busy or not able())) then note(busy); stop(); run:Hide(); return end
  end
  local why = busy and able() and hold()
  if why == "minimap" and not known then
    -- what does WoW say under the real mouse? If that's nothing either, no point asked for will ever do better.
    sinceMouse = sinceMouse + dt
    if sinceMouse >= 0.25 then
      sinceMouse = 0
      if ask(Minimap.IsMouseOver, Minimap) == true then 
        local yes, _, what = hear()
        if yes and proof.n < 12 then prove() end
        what = what .. "/" .. shownTip()
        moused[what] = (moused[what] or 0) + 1
      end
    end
  end
  if not busy or not able() or why then if look then stop() end return end
  if look then
    if look.kind ~= busy then stop(); nextLook = 1; return end -- (WoW needs a moment to change its dots)
    local brief = look.way.soft and not look.way.wait
    if brief then soften(true) end
    local ok, dots = pcall(step)
    if brief then soften(false) end
    if not ok then error(dots, 0) end
    if dots ~= nil then done(dots) end
    return
  end
  nextLook = nextLook - dt
  if nextLook > 0 then return end
  if known then if not begin(known.way, busy) then nextLook = 2 end return end
  if #queue == 0 then
    refill()
    if known then return end
    if rounds == 9 and not told then
      told = true
      local any
      for _, t in pairs(tests) do any = any or t.dots > 0 end
      if not any and ns.say then ns.say("Dot beacons: nothing on the minimap has answered yet. If there are yellow dots on it now, WoW isn't letting the addon see them; /reload sends Claude the details.") end
    end
    nextLook = rounds > 12 and 3 or 0.3
    return
  end
  local at = table.remove(queue, 1)
  if begin(WAYS[at], busy) then look.at = at else nextLook = 2 end
end
run:SetScript("OnUpdate", function(_, dt)
  local ok, err = pcall(tick, tonumber(dt) or 0)
  if ok then return end
  pcall(stop)
  D.fails = (D.fails or 0) + 1
  if ns.noteError then ns.noteError("Dots", err) end
  if D.fails >= 5 then pcall(hideAll); run:Hide() end -- it keeps going wrong: leave it until /reload
end)

--- Starts it, if there's a reason to. It stops by itself.
function D.wake()
  if (D.fails or 0) >= 5 or not (ns.hunt and ns.hunt.faces) then return end
  sinceShow = 1
  run:Show()
end
--- One line for chat: how it's going.
function D.status()
  if not tools.on("dots") then return "Dot beacons are off." end
  if not able() then return "Dot beacons: this version of WoW can't be asked what's on the minimap." end
  local kind = D.tracking()
  if known then return ("Dot beacons: reading the minimap works (%s). Showing: %s."):format(known.way.name, state) end
  local n = 0
  for _, t in pairs(tests) do if t.dots > 0 then n = n + 1 end end
  return ("Dot beacons: still trying, round %d, %d of %d ways saw something. Tracking %s. Answers: %s. Under your mouse: %s."):format(rounds, n, #WAYS,
    kind and KIND[kind][1]:lower() or "nothing: switch Find Herbs or Find Minerals on", tallyHeard(), tally(moused))
end
--- /w60 dots [clear|retry|status]
function D.slash(rest)
  if rest == "clear" then D.clear(); return "Dot beacons: all marks are gone." end
  if rest == "status" then return D.status() end
  if rest == "retry" then
    D.forget()
    told, D.fails = nil, nil
    D.wake()
    return "Dot beacons: finding out again how to read the minimap. Walk about with yellow dots on it."
  end
  opt().dotsOff = tools.on("dots") and true or nil
  D.wake()
  return "Dot beacons are " .. (tools.on("dots") and "on. Switch Find Herbs or Find Minerals on." or "off.")
end

local changed = tools.changed
tools.changed = function(key, ...) if key == "dots" then D.wake() end; if changed then return changed(key, ...) end end

local ev = CreateFrame("Frame")
for _, e in ipairs({ "PLAYER_ENTERING_WORLD", "MINIMAP_UPDATE_TRACKING", "PLAYER_SOFT_INTERACT_CHANGED", "LOOT_OPENED", "PLAYER_LOGOUT" }) do pcall(ev.RegisterEvent, ev, e) end
ev:SetScript("OnEvent", function(_, e)
  local ok, err = pcall(function()
    if e == "PLAYER_SOFT_INTERACT_CHANGED" then if D.meet() then D.wake() end return end
    if e == "PLAYER_LOGOUT" then note(D.tracking()); release(); return end
    if e == "LOOT_OPENED" then
      if ask(IsFishingLoot) then return end
      local guid = ask(GetLootSourceInfo, 1)
      if type(guid) ~= "string" or not guid:find("^GameObject%-") then return end
      local kind
      for i = 1, tonumber(ask(GetNumLootItems)) or 0 do
        local link = ask(GetLootSlotLink, i)
        local info = type(link) == "string" and ns.worth and ns.worth.info(link)
        if info and info.class == 7 then kind = kind or (info.sub == 9 and "herb") or (info.sub == 7 and "ore") or nil end
      end
      D.gathered(kind, guid)
      return
    end
    if e == "PLAYER_ENTERING_WORLD" then recall(); tidy() end
    trackAt = nil
    D.wake()
  end)
  if not ok and ns.noteError then ns.noteError("Dots " .. tostring(e), err) end
end)

-- For tools/addon-sim.lua only.
D.ui = function() return { run = run, beam = beam, arrow = arrow, over = over, known = known, tests = tests, state = state, target = target, marks = store().marks, look = look } end
