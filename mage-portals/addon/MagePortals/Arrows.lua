-- Finding each other, once you're in a group: arrows above your character's head.
-- A traveller gets one, in mage blue, to the mage. A mage gets one for each customer, in their class color, one
-- above the other, with how far off they are and whether they're getting closer or need help finding you.
--
-- WoW says where group members stand (outside dungeons) and which way you face. While arrows are up, places are
-- read 5 times a second and the arrows turn at most 30 times a second. With none up, nothing runs.

local _, ns = ...
local S, safe = ns.S, ns.safe
local HERE, AWAY = 12, 1500 -- yards: close enough for a portal; not in this city (Thunder Bluff is on Orgrimmar's map)
local HELP = 20 -- seconds of not getting closer before it says they need help
local BLUE, GREEN, AMBER, GREY = { 0.41, 0.80, 0.94 }, { 0.45, 0.90, 0.45 }, { 1, 0.70, 0.30 }, { 0.75, 0.75, 0.78 }

-- ---------- the arrow ----------
-- Warlock Sixty's loot arrow (Hunt.lua), in any color: solid, lying flat and seen from behind and above, like your
-- character. Pointing up the screen (small tip, far away) is ahead of you, pointing down at you is behind you.
-- It's made of plain quads whose corners are moved, so there's no picture to install.
local buildArrow, turnArrow
do
  local SIZE, HIGH, BACK = 84, math.rad(42), 3.2 -- pixels per unit, how far above it you look from, how far back
  local LOW, TOP, GROUND = 0, 0.26, -0.34 -- heights: its underside, its top, its shadow
  -- the outline (right, forward), counterclockwise from the tip
  local SHAPE = { { 0, 1.05 }, { -0.68, 0.10 }, { -0.27, 0.10 }, { -0.27, -0.95 }, { 0.27, -0.95 }, { 0.27, 0.10 }, { 0.68, 0.10 } }
  local SIDES = #SHAPE
  local QUADS = 2 + SIDES + 2 -- shadow, sides, top
  local sinH, cosH, sin, cos = math.sin(HIGH), math.cos(HIGH), math.sin, math.cos
  local LX, LY = -0.79, -0.61 -- where the light comes from: over your left shoulder
  local px, py, order = {}, {}, {}
  for i = 1, SIDES do px[i], py[i], order[i] = 0, 0, i end

  local function corner(t, i, x, y, z)
    local k = SIZE / (BACK + y * cosH - z * sinH)
    -- the texture is 1 by 1 in the middle, so its own corners are half a pixel out
    t:SetVertexOffset(i, x * k + (i <= 2 and 0.5 or -0.5), (y * sinH + z * cosH) * k + ((i == 1 or i == 3) and -0.5 or 0.5))
  end
  local function further(a, b) -- sides are drawn furthest first
    local da, db = py[a] + py[a % SIDES + 1], py[b] + py[b % SIDES + 1]
    if da ~= db then return da > db end
    return a < b
  end
  -- the whole shape lying flat at one height: the head (a triangle: two corners in one place) and the shaft
  local function flat(head, shaft, z)
    corner(head, 1, px[1], py[1], z)
    corner(head, 2, px[2], py[2], z)
    corner(head, 3, px[7], py[7], z)
    corner(head, 4, px[7], py[7], z)
    corner(shaft, 1, px[3], py[3], z)
    corner(shaft, 2, px[4], py[4], z)
    corner(shaft, 3, px[6], py[6], z)
    corner(shaft, 4, px[5], py[5], z)
  end

  function buildArrow(parent)
    local f = CreateFrame("Frame", nil, parent)
    f:SetSize(60, 48)
    f.quads = {}
    for i = 1, QUADS do
      local t = f:CreateTexture(nil, "OVERLAY", nil, i - 9) -- WoW has 16 sublevels, -8 to 7
      if not t.SetVertexOffset then f.flat = t; break end
      t:SetTexture("Interface\\Buttons\\WHITE8X8")
      t:SetSize(1, 1)
      t:SetPoint("CENTER")
      if t.SetSnapToPixelGrid then t:SetSnapToPixelGrid(false); t:SetTexelSnappingBias(0) end
      f.quads[i] = t
      if i <= 2 then t:SetVertexColor(0, 0, 0, 0.35) end
    end
    if f.flat then -- a client that can't move corners: WoW's own flat arrow
      f.flat:SetTexture("Interface\\Minimap\\MinimapArrow")
      f.flat:SetSize(30, 30)
      f.flat:SetPoint("CENTER")
    end
    return f
  end

  --- Points it: 0 is straight ahead of you, growing to your left (a quarter turn is left, half is behind).
  function turnArrow(f, angle, c)
    angle = (angle + math.pi) % (2 * math.pi) - math.pi
    if f.angle and f.color == c and math.abs(f.angle - angle) < 0.01 then return end
    f.angle, f.color = angle, c
    if f.flat then f.flat:SetVertexColor(c[1], c[2], c[3], 1); f.flat:SetRotation(angle); return end
    local s, k = sin(angle), cos(angle)
    for i = 1, SIDES do
      local p = SHAPE[i]
      px[i], py[i] = p[1] * k - p[2] * s, p[1] * s + p[2] * k
    end
    local q = f.quads
    flat(q[1], q[2], GROUND)
    table.sort(order, further)
    for n = 1, SIDES do
      local i = order[n]
      local j, t = i % SIDES + 1, q[n + 2]
      local nx, ny = py[j] - py[i], px[i] - px[j] -- straight out of this side
      -- it shows only if it's turned towards you (you're behind the middle)
      if nx * -px[i] + ny * (-BACK * cosH - py[i]) > 0 then
        corner(t, 1, px[i], py[i], TOP)
        corner(t, 2, px[i], py[i], LOW)
        corner(t, 3, px[j], py[j], TOP)
        corner(t, 4, px[j], py[j], LOW)
        local l = 0.45 + 0.17 * (nx * LX + ny * LY) / math.sqrt(nx * nx + ny * ny)
        t:SetVertexColor(l * c[1], l * c[2], l * c[3], 1)
        t:Show()
      else t:Hide() end
    end
    q[QUADS - 1]:SetVertexColor(c[1], c[2], c[3], 1)
    q[QUADS]:SetVertexColor(c[1], c[2], c[3], 1)
    flat(q[QUADS - 1], q[QUADS], TOP)
  end
end

-- ---------- where everybody is ----------
local ask = ns.ask

-- Yards north, yards west, and the map. Nil when WoW doesn't say.
local function byWorld(unit)
  if not UnitPosition then return nil end
  local ok, north, west, _, map = pcall(UnitPosition, unit)
  if not ok then return nil end
  north, west, map = ns.plain(north), ns.plain(west), ns.plain(map)
  if type(north) == "number" and type(west) == "number" then return north, west, map end
end
-- The same from the zone map's dots, in case the first only works for yourself.
local function byMap(unit)
  local map = ask(C_Map and C_Map.GetBestMapForUnit, "player")
  local pos = map and ask(C_Map.GetPlayerMapPosition, map, unit)
  if not pos then return nil end
  local land, at = ask(C_Map.GetWorldPosFromMapPos, map, pos)
  if not at then return nil end
  local ok, north, west = pcall(at.GetXY, at)
  north, west = ok and ns.plain(north), ok and ns.plain(west)
  if type(north) == "number" and type(west) == "number" then return north, west, land end
end
local function whereIs(unit)
  local x, y, map = byWorld(unit)
  local mx, my, mine = byWorld("player")
  local how = "world"
  if not x or not mx then
    how = "map"
    x, y, map = byMap(unit)
    mx, my, mine = byMap("player")
  end
  if not x or not mx then return nil end
  return x, y, map == mine, mx, my, how
end
local function facing()
  local f = ask(GetPlayerFacing)
  return type(f) == "number" and f or nil
end

--- How somebody's doing at reaching you. r: what's remembered about them. x, y: where they are; mx, my: you.
--- Judged by their own steps, so you walking about changes nothing. Returns the distance, and sets r.mood:
--- "here", "closer", "not" (for now), "help" (for a while).
function ns.track(r, x, y, mx, my, dt)
  local function far(ax, ay) return math.sqrt((ax - mx) ^ 2 + (ay - my) ^ 2) end
  local d = far(x, y)
  r.since = (r.since or 0) + dt
  if not r.x then r.x, r.y = x, y end
  if r.since >= 2 then
    local gain = far(r.x, r.y) - d
    r.lost = gain >= 4 and 0 or (r.lost or 0) + r.since
    r.x, r.y, r.since = x, y, 0
  end
  if d <= HERE then r.mood, r.been, r.lost = "here", true, 0
  elseif not r.lost then r.mood = nil -- too soon to say
  else r.mood = r.lost == 0 and "closer" or r.lost < HELP and "not" or "help" end
  return d
end

-- ---------- who ----------
local people = {} -- guid -> what's remembered (ns.track)
local demo -- /mp arrows: { { name, class, x, y, ... } }, or nil

local function classColor(class)
  if class == "MAGE" then return BLUE end
  local c = class and RAID_CLASS_COLORS and RAID_CLASS_COLORS[class]
  if not c then return GREY end
  return { c.r, c.g, c.b }
end
local function person(unit)
  local guid = ask(UnitGUID, unit)
  if not guid then return nil end
  local p = people[guid] or { guid = guid }
  people[guid] = p
  p.unit = unit
  p.name = ask(UnitName, unit) or p.name or "?"
  if not p.color then
    local _, class = ask(UnitClass, unit)
    p.class, p.color = class, class and classColor(class)
  end
  return p
end

--- Who to point at. For a mage, everybody else in the group. For a traveller, the mage: the one leading it
--- (they invited you), or else one who's in it.
local function targets()
  if demo then return demo end
  local out = {}
  if not S.on or not ask(IsInGroup) or ask(IsInRaid) or ask(IsInInstance) then return out end
  local mage, first = ns.isMage(), nil
  for i = 1, 4 do
    local unit = "party" .. i
    local p = ask(UnitExists, unit) and person(unit)
    if p and mage then out[#out + 1] = p
    elseif p and p.class == "MAGE" and (not first or ask(UnitIsGroupLeader, unit)) then first = p end
  end
  if first then out[1] = first end
  return out
end

-- ---------- on screen ----------
local stack -- the frame above your head
local lines, shown = {}, {}

local function text(parent, size, y)
  local t = parent:CreateFontString(nil, "OVERLAY")
  t:SetFont("Fonts\\FRIZQT__.TTF", size, "OUTLINE")
  t:SetPoint("LEFT", parent, "CENTER", 40, y)
  t:SetJustifyH("LEFT")
  return t
end
local function line(i)
  if lines[i] then return lines[i] end
  local f = CreateFrame("Frame", nil, stack)
  f:SetSize(60, 48)
  f.arrow = buildArrow(f)
  f.arrow:SetPoint("CENTER")
  f.name, f.how = text(f, 15, 9), text(f, 13, -9)
  lines[i] = f
  return f
end

local HOW = { here = { "Here", GREEN }, closer = { "getting closer", GREEN }, not_ = { "not getting closer", GREY }, help = { "needs help finding you", AMBER } }
-- For the log: what the arrow was drawn from, when what it says changes and every 10 seconds, 12 times at most.
-- Enough to work out afterwards whether it pointed the right way.
local function note(p, said, how, x, y, mx, my, way)
  local kind = said:gsub("%d+", "")
  p.noted, p.notes = p.noted or -99, p.notes or 0
  if p.notes >= 12 or (kind == p.kind and ns.now() - p.noted < 10) then return end
  p.kind, p.noted, p.notes = kind, ns.now(), p.notes + 1
  local f = facing()
  ns.log("arrow to %s (%s): %s; from %s; me %s; they're %s N, %s W; facing %s; arrow %s", ns.who(p.name), tostring(p.class), said, how or "nowhere",
    mx and ("%.0f, %.0f"):format(mx, my) or "?", x and ("%.0f"):format(x - mx) or "?", x and ("%.0f"):format(y - my) or "?",
    f and ("%.0f"):format(math.deg(f)) or "hidden", f and way and ("%.0f left"):format((math.deg(way - f) + 180) % 360 - 180) or "none")
end

-- What to say about them, its color, the way to point (counted from north, towards west) and the yards, if known.
local function read(p, mage, dt)
  local x, y, same, mx, my, from
  if p.demo then x, y, same, mx, my = p.demo(p, dt)
  else
    if ask(UnitIsConnected, p.unit) == false then return "offline", GREY end
    x, y, same, mx, my, from = whereIs(p.unit)
    p.at = { from, x, y, mx, my }
  end
  if not x then return "WoW doesn't say where", GREY end
  if not same or math.sqrt((x - mx) ^ 2 + (y - my) ^ 2) > AWAY then
    -- Was here, and is far off now: they took the portal. No need for an arrow any more.
    if mage and p.been then return nil end
    local map = ask(C_Map and C_Map.GetBestMapForUnit, p.unit)
    local info = map and ask(C_Map.GetMapInfo, map)
    return info and info.name and ("in " .. info.name) or "somewhere else", AMBER
  end
  local d = ns.track(p, x, y, mx, my, dt)
  local way = math.atan2(y - my, x - mx)
  if p.mood == "here" then return mage and "Here" or "Right here", GREEN, way, d end
  local yards = ("%d yd"):format(d + 0.5)
  -- In your group but on another layer: you could stand on the same spot and not see each other.
  if not p.demo and ask(UnitPhaseReason, p.unit) then return yards .. ", on another layer", AMBER, way, d end
  if not mage or not p.mood then return yards, GREY, way, d end
  local how = HOW[p.mood == "not" and "not_" or p.mood]
  return yards .. ", " .. how[1], how[2], way, d
end

local function turnAll()
  local f = facing()
  for i = 1, #shown do
    local l = lines[i]
    l.arrow:SetShown(f ~= nil and l.way ~= nil)
    if f and l.way then turnArrow(l.arrow, l.way - f, shown[i].color or GREY) end
  end
end

local function put(t, s, c) if t.said ~= s then t.said = s; t:SetText(s) end; t:SetTextColor(c[1], c[2], c[3]) end
local function draw(dt)
  local mage, n = ns.isMage(), 0
  for _, p in ipairs(targets()) do
    local how, color, way, yards = read(p, mage, dt)
    if not mage and not p.demo then ns.tipLook(p, yards) end
    if how and not p.demo and p.at then ns.quietly(note, p, how, p.at[1], p.at[2], p.at[3], p.at[4], p.at[5], way) end
    if how and (p.demo or ns.opt.arrows ~= false) then
      n = n + 1
      shown[n] = p
      local l, trip = line(n), mage and S.trips[p.guid]
      l:ClearAllPoints()
      l:SetPoint("BOTTOM", stack, "BOTTOM", 0, (n - 1) * 50)
      put(l.name, p.name .. (trip and ("  |cffffd100" .. trip .. "|r") or ""), p.color or GREY)
      put(l.how, how, color)
      l.way = way
      l:Show()
    end
  end
  for i = n + 1, #lines do lines[i]:Hide(); shown[i] = nil end
  -- One is worth a big arrow. Four have to leave you something to see of the game.
  stack:SetScale(n <= 1 and 1.25 or n == 2 and 1 or 0.85)
  turnAll()
  return n
end

local waited, turned = 0, 0
local function tick(_, dt)
  dt = tonumber(dt) or 0
  waited, turned = waited + dt, turned + dt
  if waited >= 0.2 then
    local gone = waited
    waited, turned = 0, 0
    draw(gone)
    if #targets() == 0 then stack:Hide() end
  elseif turned >= 0.033 then turned = 0; turnAll() end
end

local function place()
  stack:ClearAllPoints()
  stack:SetPoint("BOTTOM", UIParent, "CENTER", 0, ns.opt.arrowsAt or 110)
end
--- The group or the search changed: put the arrows up, or away.
function ns.aim()
  if #targets() == 0 then
    if stack then stack:Hide() end
    if not S.on then people = {} end
    return
  end
  if not stack then
    stack = CreateFrame("Frame", "MagePortalsArrows", UIParent)
    stack:Hide()
    stack:SetSize(60, 48)
    stack:SetFrameStrata("LOW")
    stack:SetScript("OnUpdate", function(self, dt)
      if self.broken then return end
      self.broken = true -- one error is enough: it stays put away until the next login
      safe("arrows", function() tick(self, dt); self.broken = nil end)()
      if self.broken then self:Hide() end
    end)
    place()
  end
  if stack.broken or stack:IsShown() then return end
  draw(0)
  stack:Show()
end

-- ---------- /mp arrows ----------
-- Made-up people around you, to see it without a group. They stay on their spot in the world (one walks to you),
-- so you can walk to them too.
local function stand(north, west, speed)
  local x, y
  return function(_, dt)
    local mx, my = byWorld("player")
    if not mx then return nil end
    if not x then x, y = mx + north, my + west end
    local d = math.sqrt((x - mx) ^ 2 + (y - my) ^ 2)
    if speed and d > 5 then
      local step = math.min(speed * dt, d - 5)
      x, y = x + (mx - x) / d * step, y + (my - y) / d * step
    end
    return x, y, true, mx, my
  end
end
function ns.arrowsDemo()
  if demo then demo = nil; ns.aim(); return false end
  if ns.isMage() then
    demo = {
      { name = "Grubnar", class = "WARRIOR", guid = "demo1", demo = stand(90, 60, 6) }, { name = "Mooshina", class = "DRUID", guid = "demo2", demo = stand(-70, 20) },
      { name = "Stabbath", class = "ROGUE", guid = "demo3", demo = stand(4, -5) }, { name = "Hexxi", class = "SHAMAN", guid = "demo4", demo = stand(20, -120) },
    }
    S.trips.demo1, S.trips.demo2, S.trips.demo3, S.trips.demo4 = "UC", "TB", "UC", "TB"
  else demo = { { name = "Zappie", class = "MAGE", guid = "demo1", demo = stand(60, 45) } } end
  for _, p in ipairs(demo) do p.color = classColor(p.class) end
  ns.aim()
  return true
end
--- Higher or lower on the screen, for your camera.
function ns.arrowsMove(by)
  ns.opt.arrowsAt = math.max(0, math.min(320, (ns.opt.arrowsAt or 110) + by))
  if stack then place() end
end
