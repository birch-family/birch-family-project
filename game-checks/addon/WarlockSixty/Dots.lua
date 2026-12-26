-- Beacons in the world (part of JB Warlock Sixty): on the herbs and ore you've come near, and on a body with
-- loot you aren't at (Hunt.lua knows those).
--
-- A herb or ore is marked when WoW's Interact is on it: with a gamepad that's what's ahead of you, up to 20 yards
-- off. How far exactly isn't said, so its place is a yard or two off until you've been in reach, and can stay so.
-- Marks stay for 45 minutes, also when you switch Find Herbs and Find Minerals. One goes when you gather it, or when
-- you look right at its place from close by, controller in hand, and for six seconds WoW finds nothing there.
--   * The nearest of all gets a beam of light: on the thing's own nameplate while it has one, else on WoW's own map
--     pin, the one thing it lets stand in the world for an addon, one at a time.
--   * Whenever that beam isn't really on the screen (you've set a map pin yourself, WoW's pin has no place yet, it's
--     behind you, or you're so near that WoW considers you there) an arrow points to a herb or ore instead. For a
--     body the bag and arrow of Hunt.lua do that.
--   * Marks of the tracking that's off get a small pin on the minimap (WoW draws no dots for those).
--
-- 1.28 also asked the minimap what its yellow dots are. In the real game it never answered an addon, only the mouse, so
-- that's gone. Don't try it again: 148 ways, thousands of looks (see the git history).
local _, ns = ...
local D = {}
ns.dots = D

local tools = ns.tools
if not tools then return end -- half an update loaded: JB.lua tells you to restart WoW
local ask, opt, diag = tools.ask, tools.opt, tools.diag
local WHITE = "Interface\\Buttons\\WHITE8X8"
local KEEP, MAX = 45 * 60, 60 -- seconds a mark stays, and how many
local RANGE = 200 -- yards: further off a mark is only remembered (1.29.0 led to one 2,799 yards away)
local KIND = {
  herb = { "Herb", { 0.35, 1, 0.35 }, "Interface\\Icons\\INV_Misc_Flower_02", "find herbs", { [2383] = true, [8387] = true } },
  ore = { "Ore", { 1, 0.62, 0.2 }, "Interface\\Icons\\INV_Ore_Copper_01", "find minerals", { [2580] = true, [8388] = true } },
}
local LOOT = { "Loot", { 0.75, 0.85, 1 }, "Interface\\Icons\\INV_Misc_Bag_10" }
local HERBS = { "peacebloom", "silverleaf", "earthroot", "mageroyal", "briarthorn", "stranglekelp", "bruiseweed", "wild steelbloom", "grave moss",
  "kingsblood", "liferoot", "fadeleaf", "goldthorn", "khadgar's whisker", "wintersbite", "firebloom", "purple lotus", "arthas' tears", "sungrass",
  "blindweed", "ghost mushroom", "gromsblood", "golden sansam", "dreamfoil", "mountain silversage", "plaguebloom", "icecap", "black lotus" }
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

local function tally(t)
  local l = {}
  for k, n in pairs(t) do l[#l + 1] = k .. " x" .. n end
  table.sort(l)
  while #l > 10 do table.remove(l) end
  return #l > 0 and table.concat(l, ", ") or "not yet"
end

-- ---------- the marks ----------
-- { k: herb or ore, x, y (yards north and west), m: map, t: when last seen, err: how far off it may be, guid, name }
local function drop(list, i) table.remove(list, i) end
local function tidy()
  local list, t = store().marks, clock()
  for i = #list, 1, -1 do if type(list[i]) ~= "table" or not list[i].guid or t - (list[i].t or 0) > KEEP then drop(list, i) end end
  while #list > MAX do
    local old = 1
    for i, m in ipairs(list) do if m.t < list[old].t then old = i end end
    drop(list, old)
  end
end
local target -- the one the beam or arrow is on
--- The marks near enough to show, nearest first: { mark, yards }.
function D.near()
  local x, y, map = here()
  local out = {}
  if not x then return out end
  for _, m in ipairs(store().marks) do
    local d = m.m == map and far(m.x, m.y, x, y)
    if d and d <= RANGE + (m == target and 20 or 0) then out[#out + 1] = { m, d } end -- (a little more, so it doesn't flicker at the edge)
  end
  table.sort(out, function(a, b) return a[2] < b[2] end)
  return out
end
local lastGather

-- ---------- what you're near ----------
-- Where it is: straight ahead of you. How far off isn't said, only whether you can reach it, so the place gets
-- better as you walk up to it.
local taken, metAt, stood = {}, setmetatable({}, { __mode = "k" }), setmetatable({}, { __mode = "k" })
local lastMet, met, dropped = nil, 0, 0
local afar = {} -- the one WoW offered while it was still out of reach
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
  local t = GetTime()
  if not there or t < (taken.open or 0) or t < (taken[guid or "?"] or 0) or (not guid and t - (taken.at or -99) < 8) then return end -- (WoW offers it a moment longer)
  local kind = sortOf(name, cursor)
  local x, y, map = here()
  local f = ns.hunt.faces()
  if not kind or not x or not f then return end
  local reach = ask(UnitIsInInteractRange, "softinteract") == true
  local moving = (tonumber(ask(GetUnitSpeed, "player")) or 0) > 0
  local d, err = moving and 17 or 12, 8
  -- the step that brings it into reach is the best clue there is: 5 yards
  if reach then d, err = 3, 3; if guid and afar.guid == guid then d, err = 4.5, 1.5 end end
  if reach then afar.guid = nil else afar.guid = guid end
  local px, py = x + math.cos(f) * d, y + math.sin(f) * d
  local list, m = store().marks, byGuid(guid)
  if not m then
    local bestD = 15
    for _, o in ipairs(list) do
      local e = o.m == map and o.k == kind and (not o.guid or o.guid == "?" or not guid) and far(o.x, o.y, px, py)
      if e and e < bestD then m, bestD = o, e end
    end
    if m then m.err = m.err or 4 else m = { k = kind, x = px, y = py, m = map, err = err }; list[#list + 1] = m end
    if not m.guid then met = met + 1 end
    m.guid = guid or "?" -- ("?": WoW hides which one it is)
    lastMet = ("%s (%s, cursor %s)"):format(tostring(name or "name hidden"), kind, tostring(cursor or "none"))
    metAt[m] = t
    ns.hunt.redraw() -- (its loot bag goes, if it had one)
  end
  if err < (m.err or 99) then m.x, m.y, m.err = px, py, err end
  m.t, m.name = clock(), name or m.name
  metAt[m], stood[m] = GetTime(), nil
  tidy()
  return m
end
--- Is there a mark on what has this guid? Then Hunt.lua leaves it to us. facing: it's what WoW's Interact is on, so it's
--- known even if WoW hides the guid.
function D.has(guid, facing)
  if not tools.on("dots") then return false end
  if guid or not facing then return byGuid(guid) ~= nil end
  for _, m in ipairs(store().marks) do if m.guid == "?" and metAt[m] and GetTime() - metAt[m] < 0.5 then return true end end
  return false
end
-- You look right at its place and WoW doesn't offer it: someone else took it.
local GONE = 6 -- seconds
local function missed(dt)
  local x, _, map = here()
  if not x then return end
  local list, t = store().marks, GetTime()
  for i = #list, 1, -1 do
    local m = list[i]
    if m.m == map and t - (metAt[m] or 0) > 2 and ns.hunt.empty(m.x, m.y) then
      stood[m] = (stood[m] or 0) + dt
      if stood[m] >= GONE then drop(list, i); dropped = dropped + 1 end
    else stood[m] = nil end
  end
end

--- You just gathered something: the mark there is done. kind: "herb" or "ore", guid: which one, as far as known. how:
--- "cast" (your Herb Gathering or Mining finished) or "loot" (the loot window says what it's from). Either alone will do.
function D.gathered(kind, guid, how)
  local x, y, map = here()
  if not x then return end
  local t = GetTime()
  local again = how == "loot" and taken.how == "cast" and t - (taken.at or -99) < 10 -- (the cast did it already)
  local list = store().marks
  local own, at = byGuid(guid)
  if not own and kind and not again then
    -- the one WoW's Interact was on last, else the nearest
    local bestD, bestAt = 15, nil
    for i, m in ipairs(list) do
      local d = m.m == map and m.k == kind and far(m.x, m.y, x, y)
      local seen = metAt[m] and t - metAt[m] < 12 and metAt[m] or nil
      if d and d < 15 and (seen or d <= 8) and ((seen or 0) > (bestAt or 0) or (seen == bestAt and d < bestD)) then own, at, bestD, bestAt = m, i, d, seen end
    end
  end
  taken.at, taken.how = t, how
  local wait = (own and own.k or kind) == "ore" and 8 or 60 -- seconds it isn't marked again: a vein can have more in it
  if guid then taken[guid] = t + wait end
  if own then
    if own.guid then taken[own.guid] = t + wait end
    lastGather = ("mark was %d yd off, by %s"):format(far(own.x, own.y, x, y) + 0.5, how)
    drop(list, at)
    D.show()
  elseif not again then lastGather = "no mark there, by " .. how end
end
--- What it's called in the Nearby list.
function D.word(m) return m.name or KIND[m.k][1] end
--- Clicked away in the Nearby list: the ones listed under this name aren't marked again until /reload.
function D.forget(name)
  local gone, list = {}, store().marks
  for _, e in ipairs(D.near()) do if D.word(e[1]) == name then gone[e[1]] = true; if e[1].guid ~= "?" then taken[e[1].guid] = math.huge end end end
  for i = #list, 1, -1 do if gone[list[i]] then drop(list, i) end end
  D.show()
end
function D.clear() store().marks = {}; D.show() end

-- ---------- the beacon ----------
local ARRIVE, AGAIN = 10, 25 -- yards: this near WoW's pin isn't put up a second time, this far it may be
local LOOT_FROM, LOOT_TO = 8, 150 -- yards: a body nearer than this has its bag mid-screen
local tried = setmetatable({}, { __mode = "k" }) -- marks WoW's pin was put on since you came near
local shown = {} -- what was on screen -> how often, for Diagnostics
local pinned, pinAt, beam, arrow, state = nil, 0, nil, nil, "nothing to show"
local quest -- what WoW was leading you to before
local function mine()
  local p = pinned or store().pin
  if not p then return false end
  local w = ask(C_Map and C_Map.GetUserWaypoint)
  local pos = type(w) == "table" and w.position
  return type(pos) == "table" and w.uiMapID == p[1] and math.abs(pos.x - p[2]) < 0.0005 and math.abs(pos.y - p[3]) < 0.0005
end
local function release(leaving)
  if (pinned or store().pin) and mine() then
    pcall(C_Map.ClearUserWaypoint)
    if quest and C_SuperTrack and C_SuperTrack.SetSuperTrackedQuestID then pcall(C_SuperTrack.SetSuperTrackedQuestID, quest) end
  end
  if leaving then return end -- (as you log out WoW may keep the pin: then it's known as ours, and goes, next time)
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
local function look(m) return m.body and LOOT or KIND[m.k] end
local function word(m) return (m.body and "Loot: " or "") .. (m.name or (m.body and "a body") or look(m)[1]) .. ((m.more or 0) > 0 and (" +%d"):format(m.more) or "") end

-- Our beam on plate (the thing's own nameplate), else on the frame WoW keeps over its pin. True only when it's really
-- to be seen: WoW's frame is there at once, but without a place at first, and at the screen's edge when the spot is
-- out of view. (1.28 took the frame for the beacon, so at times there was neither beam nor arrow.)
local function light(m, plate)
  local N = C_Navigation
  local frame = plate or N and ask(N.GetFrame)
  if not frame then return false end
  if not plate and (ask(N.HasValidScreenPosition) ~= true or ask(N.WasClampedToScreen) == true
    or (frame.IsVisible and ask(frame.IsVisible, frame) == false)) then return false end
  if not beam then buildBeam() end
  if beam.on ~= frame then
    beam:ClearAllPoints()
    local ok = pcall(beam.SetPoint, beam, "BOTTOM", frame, "CENTER", 0, 0)
    if not ok then return false end
    beam.on = frame
  end
  if beam.kind ~= m.k then
    beam.kind = m.k
    local c = look(m)[2]
    beam.glow:SetVertexColor(c[1], c[2], c[3], 0.22)
    beam.core:SetVertexColor(c[1], c[2], c[3], 0.75)
    beam.icon:SetTexture(look(m)[3])
    beam.text:SetTextColor(c[1], c[2], c[3])
  end
  if beam.said ~= word(m) then beam.said = word(m); beam.text:SetText(word(m)) end
  beam:SetAlpha(ns.hunt.opacity())
  beam:Show()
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
  local n, r = 0, view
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

-- Draws what there is to show. Returns whether there's anything. Only ever one marker for things to pick up: the order is
-- in Hunt.lua, at "One marker at a time".
local onBody, showing
local function nothing(why)
  release(); hideAll(); target = nil
  state = why
end
local function draw()
  local x, y = here()
  local list = x and tools.on("dots") and D.near() or {}
  onBody, showing = nil, false
  if not x or ask(UnitIsDeadOrGhost, "player") then
    nothing(#list == 0 and "nothing to show" or "not now")
    if over then over:Hide() end
    return #list > 0
  end
  pins(list, D.tracking(), x, y)
  local plant, plantD, now, nowD, faced
  for _, e in ipairs(list) do
    local m, d = e[1], e[2]
    if d > AGAIN then tried[m] = nil end
    if m == target then now, nowD = m, d end
    if not plant then plant, plantD = m, d end
    if metAt[m] and GetTime() - metAt[m] < 0.5 and not (faced and metAt[faced] > metAt[m]) then faced = m end
  end
  -- it stays on one until another is clearly nearer
  if now and not (plantD < nowD * 0.7 and plantD < nowD - 10) then plant, plantD = now, nowD end
  local lootD, corpse, corpseD = ns.hunt.lootWants(LOOT_FROM, LOOT_TO)
  local best, bestD = plant, plantD
  if faced and not ns.hunt.questThing() then best, bestD = faced, far(faced.x, faced.y, x, y)
  elseif lootD and (not plant or lootD <= (target and target.body and 70 or 60) or lootD < plantD) then
    if not corpse then nothing("loot bag"); return true end
    best, bestD = corpse, corpseD
    if corpseD > AGAIN then tried[corpse] = nil end
  end
  if not best then nothing("nothing to show"); return false end
  target = best
  -- WoW's Interact is on it right now and it has a nameplate: that's exactly where it is
  local plate = best == faced and ns.hunt.objectPlate()
  if plate and light(best, plate) then
    release(); state, showing = "beam on it", true
    if arrow then arrow:Hide() end
    return true
  end
  local why = true
  if pinned and bestD > ARRIVE + 4 and GetTime() - pinAt > 5 and ask(C_SuperTrack.IsSuperTrackingAnything) == false then pinned = nil end -- (WoW drops it on arrival)
  if not pinned or not mine() or far(pinned[4], pinned[5], best.x, best.y) > 4 then
    if bestD <= ARRIVE and tried[best] then why = "close by" else why = pin(best); tried[best] = true end
  end
  if why == true then
    if bestD <= AGAIN then tried[best] = true end
    if light(best) then
      state, showing, onBody = best.body and "beam on loot" or "beam", true, best.body
      if arrow then arrow:Hide() end
      return true
    end
    why = "WoW's pin isn't on screen"
  end
  if beam then beam:Hide() end
  state = (best.body and "loot bag: " or "arrow: ") .. why
  if best.body then if arrow then arrow:Hide() end else lead(best, bestD, x, y); showing = arrow ~= nil and arrow:IsShown() == true end
  return true
end
--- Is the beam on the body with this guid?
function D.onBody(guid) return guid ~= nil and guid == onBody end
--- Is the one marker ours just now (the beam, or the arrow to a herb or ore)? Then Hunt.lua has no bag mid-screen.
function D.shows() return showing == true end
--- The same, five times a second, and counts what was on screen.
function D.show()
  local was, wasBody = showing, onBody
  local any = draw()
  if was ~= showing or wasBody ~= onBody then ns.hunt.redraw() end
  if any then shown[state] = (shown[state] or 0) + 1 end
  return any
end

-- ---------- running ----------
local run = CreateFrame("Frame")
run:Hide()
local sinceShow, sinceNote = 0, 0
local function note()
  local d = diag()
  if not d then return end
  local c = { herb = 0, ore = 0 }
  for _, m in ipairs(store().marks) do if c[m.k] then c[m.k] = c[m.k] + 1 end end
  local out = { "tracking " .. (D.tracking() or "neither"), ("%d herb and %d ore marks"):format(c.herb, c.ore),
    met .. " met on the way" .. (lastMet and ", last " .. lastMet or ""), dropped .. " dropped as taken by someone else",
    "showing: " .. state .. " (so far: " .. tally(shown) .. ")" }
  if lastGather then out[#out + 1] = "last gathered: " .. lastGather end
  local s = table.concat(out, "; "):sub(1, 1500)
  if d.dots ~= s then d.dots = s end
end

local function tick(dt)
  sinceShow = sinceShow + dt
  if sinceShow < 0.2 then return end
  dt, sinceShow = sinceShow, 0
  D.meet(); missed(dt)
  local any = D.show()
  sinceNote = sinceNote + 1
  if sinceNote % 5 == 0 then ns.hunt.list() end -- (once a second: some come near, some you leave)
  if not any or sinceNote >= 10 then sinceNote = 0; note() end
  if not any and not (tools.on("dots") and (D.tracking() or #store().marks > 0)) then run:Hide() end -- (you may come back to one)
end
run:SetScript("OnUpdate", function(_, dt)
  local ok, err = pcall(tick, tonumber(dt) or 0)
  if ok then return end
  D.fails = (D.fails or 0) + 1
  if ns.noteError then ns.noteError("Dots", err) end
  if D.fails >= 5 then pcall(hideAll); run:Hide() end -- it keeps going wrong: leave it until /reload
end)

--- Starts it, if there's a reason to. It stops by itself.
function D.wake()
  if (D.fails or 0) >= 5 or not (ns.hunt and ns.hunt.faces) then return end
  if run:IsShown() then return end
  sinceShow = 1
  run:Show()
end
--- One line for chat: how it's going.
function D.status()
  if not tools.on("dots") then return "Beacons on herbs and ore are off." end
  local kind = D.tracking()
  return ("Beacons: %d marked. Tracking %s. Showing: %s."):format(#store().marks, kind and KIND[kind][1]:lower() or "nothing: switch Find Herbs or Find Minerals on", state)
end
--- /w60 dots [clear|status]
function D.slash(rest)
  if rest == "clear" then D.clear(); return "Beacons: all marks are gone." end
  if rest == "status" then return D.status() end
  opt().dotsOff = tools.on("dots") and true or nil
  D.wake()
  return "Beacons on herbs and ore are " .. (tools.on("dots") and "on. Come near one with Find Herbs or Find Minerals on." or "off.")
end

local changed = tools.changed
tools.changed = function(key, ...) if key == "dots" then D.wake() end; if changed then return changed(key, ...) end end

local ev = CreateFrame("Frame")
for _, e in ipairs({ "PLAYER_ENTERING_WORLD", "MINIMAP_UPDATE_TRACKING", "PLAYER_SOFT_INTERACT_CHANGED", "LOOT_READY", "LOOT_OPENED", "LOOT_CLOSED", "PLAYER_LOGOUT" }) do pcall(ev.RegisterEvent, ev, e) end
if ev.RegisterUnitEvent then pcall(ev.RegisterUnitEvent, ev, "UNIT_SPELLCAST_SUCCEEDED", "player") end
ev:SetScript("OnEvent", function(_, e, unit, _, spell)
  local ok, err = pcall(function()
    if e == "PLAYER_SOFT_INTERACT_CHANGED" then if D.meet() then D.wake() end return end
    if e == "PLAYER_LOGOUT" then note(); release(true); return end
    if e == "UNIT_SPELLCAST_SUCCEEDED" then
      local kind = unit == "player" and ns.hunt.gathers and ns.hunt.gathers(spell)
      if kind == "herb" or kind == "ore" then
        local there, guid = ns.hunt.object()
        D.gathered(kind, there and guid or nil, "cast")
      end
      return
    end
    if e == "LOOT_CLOSED" then taken.open = nil; return end
    if e == "LOOT_READY" or e == "LOOT_OPENED" then
      if ask(IsFishingLoot) then return end
      local guid, kind
      for i = 1, tonumber(ask(GetNumLootItems)) or 0 do
        local from = ask(GetLootSourceInfo, i)
        if type(from) == "string" and not guid then guid = from end
        local link = ask(GetLootSlotLink, i)
        local info = type(link) == "string" and ns.worth and ns.worth.info(link)
        if info and info.class == 7 then kind = kind or (info.sub == 9 and "herb") or (info.sub == 7 and "ore") or nil end
      end
      if guid and not guid:find("^GameObject%-") then return end
      if not guid and (not kind or not ns.hunt.object()) then return end -- (skinning, or herbs off a body)
      taken.open = GetTime() + 30
      D.gathered(kind, guid, "loot")
      return
    end
    if e == "PLAYER_ENTERING_WORLD" then local s = store(); s.how = nil; tidy() end
    trackAt = nil
    D.wake()
  end)
  if not ok and ns.noteError then ns.noteError("Dots " .. tostring(e), err) end
end)

-- For tools/addon-sim.lua only.
D.ui = function() return { run = run, beam = beam, arrow = arrow, over = over, state = state, target = target, marks = store().marks } end
