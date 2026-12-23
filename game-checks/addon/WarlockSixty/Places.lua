-- The places you found things, and an arrow back to them. Any character; shared by all of them.
--
-- WoW tells an addon only where you yourself are, and only outdoors. So a place is where you stood when it
-- happened: a rare came near, you opened a chest, picked a herb or mined ore, looted something good, took or
-- handed in a quest, or died. That's exact to a few yards, except for rares (within nameplate range).
-- Saved in WarlockSixtyDB.places, which stays on the Deck: only the page's own parts are uploaded.
local _, ns = ...
local P = {}
ns.places = P

local MAX = 300
-- kind -> { word in the list, colour, yards within which the same thing is the same place }
local KIND = {
  rare = { "Rare", "4da6ff", 80 }, chest = { "Chest", "ffd100", 15 }, node = { "Herb or ore", "66dd66", 15 }, drop = { "Good drop", "c080ff", 60 },
  hub = { "Quest hub", "ffff66", 150 }, death = { "You died", "ff6060", 40 }, mark = { "My mark", "ffffff", 10 },
}
P.KIND = KIND
local FILTERS = { { "all", "All" }, { "rare", "Rares" }, { "chest", "Chests" }, { "node", "Herbs, ore" }, { "drop", "Drops" }, { "hub", "Quests" }, { "death", "Deaths" }, { "mark", "Marks" } }

local ask, later = ns.tools and ns.tools.ask, ns.tools and ns.tools.later
local function say(m) if ns.say then ns.say(m) end end
local function text(fn, ...) local v = fn and ask(fn, ...); return type(v) == "string" and v ~= "" and v or nil end
local function now() return GetServerTime() end
local function all()
  if type(WarlockSixtyDB) ~= "table" then return {} end
  if type(WarlockSixtyDB.places) ~= "table" then WarlockSixtyDB.places = {} end
  return WarlockSixtyDB.places
end
P.all = all
local function here() if ns.hunt and ns.hunt.here then return ns.hunt.here() end end
local function far(p, x, y) return math.sqrt((p.x - x) ^ 2 + (p.y - y) ^ 2) end

local to -- the place the arrow goes to
local draw

--- Remembers something where you stand. Returns the place, or nil (indoors, or switched off).
function P.add(kind, name)
  if kind ~= "mark" and not ns.tools.on("places") then return nil end
  local x, y, map = here()
  if not x or not KIND[kind] then return nil end
  name = tostring(name or KIND[kind][1]):sub(1, 60)
  local list = all()
  for _, p in ipairs(list) do
    if p.k == kind and p.m == map and (p.n == name or kind == "death") and far(p, x, y) <= KIND[kind][3] then
      p.c, p.t = (p.c or 1) + 1, now()
      if kind == "death" then p.n, p.x, p.y = name, x, y end
      return p
    end
  end
  local p = { k = kind, n = name, x = math.floor(x + 0.5), y = math.floor(y + 0.5), m = map, z = ns.rares and ns.rares.zone() or nil, s = text(GetSubZoneText), t = now() }
  if #list >= MAX then -- the oldest herb or ore goes first, then the oldest of all but your own marks
    local old
    for i, q in ipairs(list) do
      if q.k ~= "mark" then
        local a, b = q.k == "node", old and list[old].k == "node"
        if not old or (a and not b) or (a == b and q.t < list[old].t) then old = i end
      end
    end
    table.remove(list, old or 1)
  end
  list[#list + 1] = p
  if draw then draw() end
  return p
end

--- The places of a kind ("all" for every kind), nearest first. zoneOnly: just the zone you're in.
function P.near(kind, zoneOnly)
  local x, y, map = here()
  local zone = ns.rares and ns.rares.zone()
  local out = {}
  for _, p in ipairs(all()) do
    if (kind == "all" or p.k == kind) and (not zoneOnly or p.z == zone) then
      out[#out + 1] = { p = p, d = x and p.m == map and far(p, x, y) or nil }
    end
  end
  table.sort(out, function(a, b)
    if (a.d ~= nil) ~= (b.d ~= nil) then return a.d ~= nil end
    if a.d and a.d ~= b.d then return a.d < b.d end
    return a.p.t > b.p.t
  end)
  return out
end

-- ---------- the arrow ----------
local lead
local function buildLead()
  lead = CreateFrame("Frame", "JBPlaceArrow", UIParent)
  lead:SetSize(220, 90)
  lead:SetPoint("TOP", 0, -40)
  lead:SetFrameStrata("LOW")
  local ok, arrow = pcall(ns.hunt.buildArrow, lead)
  lead.arrow = ok and arrow or nil
  if lead.arrow then lead.arrow:SetPoint("TOP") end
  lead.text = lead:CreateFontString(nil, "OVERLAY")
  lead.text:SetFont("Fonts\\FRIZQT__.TTF", 14, "OUTLINE")
  lead.text:SetPoint("BOTTOM", 0, 4)
  lead:Hide()
  local since = 0
  lead:SetScript("OnUpdate", function(_, dt)
    since = since + (tonumber(dt) or 0)
    if since < 0.05 then return end
    since = 0
    local fine, err = pcall(P.turn)
    if not fine then lead:Hide(); to = nil; if ns.noteError then ns.noteError("Place arrow", err) end end
  end)
end
local function put(s) if lead.said ~= s then lead.said = s; lead.text:SetText(s) end end
--- Points the arrow from where you are now.
function P.turn()
  if not to then return end
  local x, y, map = here()
  local f = ns.hunt.faces()
  if not x then if lead.arrow then lead.arrow:Hide() end; put(to.n .. "\nWoW gives no position in here"); return end
  if map ~= to.m then if lead.arrow then lead.arrow:Hide() end; put(to.n .. "\non another continent: " .. tostring(to.z or "?")); return end
  local d = far(to, x, y)
  if d < 8 then
    if lead.arrow then lead.arrow:Hide() end
    put("|cff40ff40" .. to.n .. ": you're there|r")
    if not lead.done then
      lead.done = true
      local was = to
      later(4, function() if to == was then P.go(nil) end end)
    end
    return
  end
  lead.done = nil
  put(("%s\n~%d yd"):format(to.n, d + 0.5))
  if lead.arrow then
    lead.arrow:SetShown(f ~= nil)
    if f then ns.hunt.turnArrow(lead.arrow, math.atan2(to.y - y, to.x - x) - f) end
  end
end
--- Sends the arrow to a place; nil stops it.
function P.go(p)
  to = p
  if not p then if lead then lead:Hide() end; if draw then draw() end; return end
  if not lead then buildLead() end
  lead.done = nil
  lead:Show()
  P.turn()
  if draw then draw() end
end
function P.target() return to end
function P.remove(p)
  for i, q in ipairs(all()) do if q == p then table.remove(all(), i); break end end
  if to == p then P.go(nil) elseif draw then draw() end
end

-- ---------- the window ----------
local win
local ROWS = 11
local kind, zoneOnly, at = "all", true, 0
local function ago(t)
  local s = math.max(0, now() - (t or 0))
  if s < 3600 then return math.floor(s / 60) .. " min ago" elseif s < 86400 then return math.floor(s / 3600) .. " h ago" end
  local d = math.floor(s / 86400)
  return d == 1 and "yesterday" or d .. " days ago"
end
local function build()
  win = CreateFrame("Frame", "JBPlaces", UIParent)
  win:SetSize(430, 458)
  win:SetPoint("CENTER")
  win:SetFrameStrata("FULLSCREEN_DIALOG")
  win:SetClampedToScreen(true)
  win:EnableMouse(true)
  win:SetMovable(true)
  win:RegisterForDrag("LeftButton")
  win:SetScript("OnDragStart", function(self) self:StartMoving() end)
  win:SetScript("OnDragStop", function(self) self:StopMovingOrSizing() end)
  if ns.makeClosable then ns.makeClosable(win) end
  local bg = win:CreateTexture(nil, "BACKGROUND")
  bg:SetAllPoints()
  bg:SetColorTexture(0.06, 0.04, 0.10, 0.96)
  local edge = win:CreateTexture(nil, "BORDER")
  edge:SetPoint("TOPLEFT"); edge:SetPoint("TOPRIGHT"); edge:SetHeight(3)
  edge:SetColorTexture(0.35, 0.8, 1, 1)
  local close = CreateFrame("Button", nil, win, "UIPanelCloseButton")
  close:SetPoint("TOPRIGHT", 2, 2)
  local function button(label, x, y, w, fn)
    local b = CreateFrame("Button", nil, win, "UIPanelButtonTemplate")
    b:SetSize(w, 22)
    b:SetPoint("TOPLEFT", x, y)
    b:SetText(label)
    b:SetScript("OnClick", fn)
    return b
  end
  win.title = win:CreateFontString(nil, "ARTWORK", "GameFontNormalLarge")
  win.title:SetPoint("TOPLEFT", 12, -12)
  win.kinds = {}
  for i, f in ipairs(FILTERS) do
    win.kinds[i] = button(f[2], 12 + ((i - 1) % 4) * 102, -38 - math.floor((i - 1) / 4) * 25, 98, function() kind, at = f[1], 0; draw() end)
  end
  win.rows = {}
  for i = 1, ROWS do
    local r = CreateFrame("Button", nil, win)
    r:SetSize(378, 26)
    r:SetPoint("TOPLEFT", 12, -94 - (i - 1) * 27)
    r.back = r:CreateTexture(nil, "BACKGROUND")
    r.back:SetAllPoints()
    r.text = r:CreateFontString(nil, "ARTWORK", "GameFontHighlightSmall")
    r.text:SetPoint("LEFT", 6, 0)
    r.text:SetWidth(368)
    r.text:SetJustifyH("LEFT")
    if r.text.SetWordWrap then r.text:SetWordWrap(false) end
    r:SetScript("OnClick", function(self) if self.place then P.go(to ~= self.place and self.place or nil) end end)
    r.del = CreateFrame("Button", nil, r, "UIPanelCloseButton")
    r.del:SetSize(24, 24)
    r.del:SetPoint("LEFT", r, "RIGHT", 2, 0)
    r.del:SetScript("OnClick", function() if r.place then P.remove(r.place) end end)
    win.rows[i] = r
  end
  win.empty = win:CreateFontString(nil, "ARTWORK", "GameFontDisable")
  win.empty:SetPoint("TOPLEFT", 16, -100)
  win.empty:SetWidth(390)
  win.empty:SetJustifyH("LEFT")
  win.where = button("", 12, -396, 130, function() zoneOnly, at = not zoneOnly, 0; draw() end)
  win.mark = button("Mark this spot", 146, -396, 110, function()
    local p = P.add("mark", text(GetSubZoneText) or (ns.rares and ns.rares.zone()) or "My mark")
    if not p then say("WoW gives no position in here, so there's nothing to mark.") else say("Marked: " .. p.n .. "."); draw() end
  end)
  win.stop = button("Stop the arrow", 260, -396, 110, function() P.go(nil) end)
  win.prev = button("<", 374, -396, 22, function() at = math.max(0, at - ROWS); draw() end)
  win.next = button(">", 398, -396, 22, function() at = at + ROWS; draw() end)
  win.foot = win:CreateFontString(nil, "ARTWORK", "GameFontDisableSmall")
  win.foot:SetPoint("TOPLEFT", 12, -426)
  win.foot:SetWidth(406)
  win.foot:SetJustifyH("LEFT")
  win:Hide()
end
function draw()
  if not win or not win:IsShown() then return end
  local list = P.near(kind, zoneOnly)
  if at >= #list then at = math.max(0, #list - 1); at = at - at % ROWS end
  local zone = ns.rares and ns.rares.zone()
  win.title:SetText("|cff8788eeJB|r Places" .. (zoneOnly and zone and (" in " .. zone) or ""))
  for i, f in ipairs(FILTERS) do win.kinds[i]:SetEnabled(f[1] ~= kind) end
  for i, r in ipairs(win.rows) do
    local e = list[at + i]
    r.place = e and e.p or nil
    if e then
      local p = e.p
      local sub = p.s and p.s ~= p.n and p.s or not zoneOnly and p.z or nil
      r.text:SetText(("|cff%s%s|r%s |cff999999%s%s · %s%s|r"):format(KIND[p.k] and KIND[p.k][2] or "ffffff", p.n, (p.c or 1) > 1 and (" x" .. p.c) or "",
        KIND[p.k] and KIND[p.k][1]:lower() or p.k, e.d and (" · %d yd"):format(e.d) or "", ago(p.t), sub and (" · " .. sub) or ""))
      r.back:SetColorTexture(1, 1, 1, p == to and 0.22 or 0.06)
    end
    r:SetShown(e ~= nil)
  end
  win.empty:SetText(#list == 0 and (ns.tools.on("places") and "Nothing here yet. It fills itself as you play outdoors: rares, chests, herbs and ore, blue or valuable drops, quest givers, and where you died."
    or "Remember places is switched off in the tools window.") or "")
  win.where:SetText(zoneOnly and "This zone only" or "Everywhere")
  win.stop:SetEnabled(to ~= nil)
  win.prev:SetEnabled(at > 0)
  win.next:SetEnabled(at + ROWS < #list)
  win.foot:SetText(#list > 0 and ("Click one: the arrow at the top of the screen leads you there. %d in all."):format(#list) or "")
end
function P.toggle()
  if not win then build() end
  if win:IsShown() then win:Hide() else at = 0; win:Show(); draw() end
end

-- ---------- noticing ----------
if ns.hunt then
  ns.hunt.onAlarm = function(k, name)
    -- (a hunted NPC in a town is a place worth knowing too)
    if k == "rare" or k == "pin" then P.add("rare", name) end
  end
end
local HERB, METAL = 9, 7 -- subclasses of Trade Goods
local GOOD = 10000 -- a drop worth a gold or more is a good one, whatever its colour
local function onLoot()
  if not here() then return end -- (indoors there's nothing to remember)
  local object, node, other = false, nil, false
  for slot = 1, ns.plainNum(ask(GetNumLootItems)) or 0 do
    local link = ask(GetLootSlotLink, slot)
    local guid = ask(GetLootSourceInfo, slot)
    if type(guid) == "string" and guid:find("^GameObject%-") then object = true end
    local info = type(link) == "string" and ns.worth and ns.worth.info(link)
    if info then
      if info.class == 7 and (info.sub == HERB or info.sub == METAL) then node = node or info.name
      elseif info.class ~= 12 then other = true end
      if info.quality >= 3 or (ns.worth.ahPrice(link) or 0) >= GOOD then P.add("drop", info.name) end
    end
  end
  if not object then return end
  if node then P.add("node", node)
  elseif other then
    local name = ask(UnitName, "softinteract")
    P.add("chest", type(name) == "string" and name or "Chest")
  end
end
P.onLoot = onLoot

local ev = CreateFrame("Frame")
for _, e in ipairs({ "LOOT_OPENED", "PLAYER_DEAD", "QUEST_ACCEPTED", "QUEST_TURNED_IN" }) do pcall(ev.RegisterEvent, ev, e) end
ev:SetScript("OnEvent", function(_, e)
  local ok, err = pcall(function()
    if e == "LOOT_OPENED" then onLoot()
    elseif e == "PLAYER_DEAD" then
      local foe = ask(UnitExists, "target") and ask(UnitCanAttack, "player", "target") and ask(UnitName, "target")
      P.add("death", type(foe) == "string" and "Died to " .. foe or "Died")
    elseif ask(UnitExists, "npc") or ask(UnitExists, "questnpc") then
      P.add("hub", text(GetSubZoneText) or ns.rares and ns.rares.zone())
    end
  end)
  if not ok and ns.noteError then ns.noteError("Places " .. tostring(e), err) end
end)

-- For tools/addon-sim.lua only.
P.ui = function() return { win = win, lead = lead } end
