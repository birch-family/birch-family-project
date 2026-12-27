-- Healthstones for your group (part of JB Warlock Sixty, Warlock only): who still needs one from you.
--
-- The box in the buffs bar (RaidBuffs.lua) is always there: 1 or 0 for your own, and a click makes one.
-- In a party, or a raid group of up to 20 (not a battleground), everyone is owed a Healthstone, you too. The box
-- shows how many have one, "3/10", in red, yellow and green, and glows until it's everyone. You count as having one while
-- there's one in your bags. The others count once a trade with a Healthstone from you went through.
--   Click with none in your bags: casts Create Healthstone.
--   Click with one: targets the nearest player you owe, opens the trade and puts the stone in. You press Trade.
-- The list next to the bar names everyone you owe. Click a name to tick it off or put it back; click its header to
-- see everybody.
--
-- Someone using theirs: WoW doesn't let addons listen to the combat log (COMBAT_LOG_EVENT_UNFILTERED is restricted), so
-- this goes by the cast event of each group member. For other players WoW hides which spell it was, unless Blizzard marked
-- that spell as never hidden (C_Secrets.GetSpellCastSecrecy). Diagnostics' "Healthstones" line says which it is.
-- When it's hidden nothing can be noticed, and a click on the name is the way to put someone back.

local _, ns = ...
ns = ns or {}
local M = {}
ns.stones = M

local MAX = 20      -- bigger raids aren't tracked
local TRADE = 2     -- CheckInteractDistance: near enough to trade
local KEEP = 4 * 3600 -- an old group's list is dropped after this many seconds unseen
-- Best first. Forever can use other IDs, so anything named "...Healthstone" counts too.
local STONES = { 19013, 19012, 9421, 19011, 19010, 5510, 19009, 19008, 5509, 19007, 19006, 5511, 19005, 19004, 5512 }
local USES = { 11732, 23476, 23477, 5723, 23474, 23475, 5720, 23472, 23473, 6263, 23470, 23471, 6262, 23468, 23469 }
local CREATE = { 11730, 11729, 5699, 6202, 6201 }
local isStone, isUse = {}, {}
for _, id in ipairs(STONES) do isStone[id] = true end
for _, id in ipairs(USES) do isUse[id] = true end

local members = {}   -- the group now: { unit, guid, name, class, online, me, has }
local bag = { n = 0 } -- your own: how many, the first one's bag, slot, name, id and icon
local trade, last    -- the open trade { guid, name, offered, both, bag }, and the one that just closed
local giving         -- the click that asked for a trade: { guid, unit, name, at }
local tried = {}     -- guid -> when a trade was last asked for
local seen = { shown = 0, hidden = 0, used = 0 } -- other players' casts: readable or not, and Healthstones among them
local note = {}      -- for Diagnostics: how the last trade went
local all = false    -- the list shows everybody, not only those you owe
local list

local function secret(v) return issecretvalue ~= nil and issecretvalue(v) and true or false end
local function ask(fn, ...)
  if not fn then return nil end
  local ok, a, b = pcall(fn, ...)
  if not ok or secret(a) then return nil end
  return a, (not secret(b)) and b or nil
end
local function now() return GetTime and GetTime() or 0 end
local function clock() return GetServerTime and GetServerTime() or 0 end
local function say(m) if ns.say then ns.say(m) end end
local function fighting() return InCombatLockdown and InCombatLockdown() and true or false end
local function safe(where, fn)
  return function(...)
    local ok, err = pcall(fn, ...)
    if not ok and ns.noteError then ns.noteError("Stones " .. where, err) end
  end
end
local function later(s, where, fn) if C_Timer and C_Timer.After then C_Timer.After(s, safe(where, fn)) end end
local function redraw() if ns.raidBuffs and ns.raidBuffs.update then ns.raidBuffs.update() end end
local function isName(v) return type(v) == "string" and v:lower():find("healthstone", 1, true) ~= nil end

-- ---------- who is owed ----------
-- { me = your GUID, party = the group's ID, at = last seen, has = { [guid] = true } }: kept over a /reload.
local function store()
  local o = type(WarlockSixtyDB) == "table" and WarlockSixtyDB.opt
  if type(o) ~= "table" then return { has = {} } end
  local me = ask(UnitGUID, "player")
  local s = o.stones
  if type(s) ~= "table" or type(s.has) ~= "table" or s.me ~= me or clock() - (tonumber(s.at) or 0) > KEEP then
    s = { me = me, has = {}, at = clock() }
    o.stones = s
  end
  return s
end
local function forget()
  local o = type(WarlockSixtyDB) == "table" and WarlockSixtyDB.opt
  if type(o) == "table" then o.stones = nil end
  tried, giving, all = {}, nil, false
end

--- In a group this keeps track of?
function M.on()
  if not (IsInGroup and IsInGroup()) then return false end
  local n = ask(GetNumGroupMembers) or 0
  if n < 2 or n > MAX then return false end
  local _, kind = ask(IsInInstance)
  return kind ~= "pvp" and kind ~= "arena"
end

local function readBag()
  local C = C_Container
  local found = { n = 0 }
  if C and C.GetContainerNumSlots and C.GetContainerItemID then
    for b = 0, 4 do
      for slot = 1, tonumber(ask(C.GetContainerNumSlots, b)) or 0 do
        local id = ask(C.GetContainerItemID, b, slot)
        if id then
          local link = not isStone[id] and ask(C.GetContainerItemLink, b, slot)
          local name = type(link) == "string" and link:match("%[(.-)%]")
          if isStone[id] or isName(name) then
            found.n = found.n + 1
            if not found.id then found.bag, found.slot, found.id, found.name = b, slot, id, name or ask(GetItemInfo or (C_Item and C_Item.GetItemInfo), id) end
          end
        end
      end
    end
  end
  bag = found
end

local function readGroup()
  local has, out = store().has, {}
  local me, raid = ask(UnitGUID, "player"), IsInRaid and IsInRaid()
  for i = 1, ask(GetNumGroupMembers) or 0 do
    local u = raid and "raid" .. i or i == 1 and "player" or "party" .. (i - 1)
    local guid, name = ask(UnitGUID, u), ask(UnitName, u)
    if guid then
      local _, class = ask(UnitClass, u)
      local mine = guid == me
      out[#out + 1] = { unit = u, guid = guid, name = name or "?", class = class, me = mine, online = ask(UnitIsConnected, u) ~= false,
        has = mine and bag.n > 0 or not mine and has[guid] == true }
    end
  end
  members = out
end

local function find(guid) for _, p in ipairs(members) do if p.guid == guid then return p end end end
local function tally()
  local n = 0
  for _, p in ipairs(members) do if p.has then n = n + 1 end end
  return n, #members
end

local function set(guid, on)
  store().has[guid] = on and true or nil
  redraw()
end

-- ---------- the nearest one you owe ----------
-- Yards, as well as WoW says: exact outdoors, in steps in a raid (no positions there). Second result: near enough to trade.
local function far(u)
  local close = not fighting() and ask(CheckInteractDistance, u, TRADE)
  close = close == true or close == 1
  local d2, checked = ask(UnitDistanceSquared, u)
  if type(d2) == "number" and checked then return math.sqrt(d2), close end
  if close then return 8, true end
  if not fighting() then
    local v = ask(CheckInteractDistance, u, 1)
    if v == true or v == 1 then return 28, false end
  end
  if ask(UnitInRange, u) == true then return 40, false end
  return ask(UnitIsVisible, u) and 60 or 200, false
end

local function nearest()
  local best, bestAt
  for _, p in ipairs(members) do
    if not p.has and not p.me and ask(UnitIsConnected, p.unit) ~= false and not ask(UnitIsDeadOrGhost, p.unit) then
      local yards, close = far(p.unit)
      -- somebody whose trade just failed waits while another one is as near
      local at = yards + (tried[p.guid] and now() - tried[p.guid] < 20 and 15 or 0)
      if not best or at < bestAt then best, bestAt = p, at; p.close, p.yards = close, yards end
    end
  end
  return best
end

-- ---------- casting ----------
local function createSpell()
  for _, id in ipairs(CREATE) do
    if ask(IsPlayerSpell, id) or ask(C_SpellBook and C_SpellBook.IsSpellKnown, id) then
      local info = ask(C_Spell and C_Spell.GetSpellInfo, id)
      local name = type(info) == "table" and info.name or ask(GetSpellInfo, id)
      if isName(name) then return name:find("%(") and name .. "()" or name end -- ("Create Healthstone (Major)" would read as a rank)
    end
  end
  return "Create Healthstone"
end

-- ---------- the box ----------
local function diag()
  local d = type(WarlockSixtyDB) == "table" and WarlockSixtyDB.diag
  if type(d) ~= "table" then return end
  local levels, had = {}, {}
  for _, id in ipairs({ bag.id and select(2, ask(GetItemSpell or (C_Item and C_Item.GetItemSpell), bag.id)) or 0, USES[1], USES[4], USES[7] }) do
    local v = id ~= 0 and not had[id] and ask(C_Secrets and C_Secrets.GetSpellCastSecrecy, id)
    if v then had[id] = true; levels[#levels + 1] = id .. " " .. (({ [0] = "never", [1] = "always", [2] = "sometimes" })[v] or tostring(v)) end
  end
  local n, of = tally()
  local line = ("%s; %d in bags%s; casts %s; hidden by WoW: %s; others' casts read %d, hidden %d, Healthstones used %d; last trade: %s"):format(
    M.on() and ("%d/%d have one"):format(n, of) or "not in a group of up to 20", bag.n, bag.name and (" (" .. bag.name .. ", item " .. bag.id .. ")") or "",
    createSpell(), #levels > 0 and table.concat(levels, ", ") or "not said", seen.shown, seen.hidden, seen.used, note.trade or "none yet")
  if d.stones ~= line then d.stones = line end
end

--- What the box shows, for RaidBuffs' refresh.
function M.read(st)
  readBag()
  st.count, st.bestName = bag.n, bag.name
  if not M.on() then
    members = {}
    st.active = bag.n > 0
    st.macro = "/cast " .. createSpell()
  else
    store().at = clock()
    readGroup()
    local n, of = tally()
    st.have, st.total = n, of
    st.active = of > 0 and n == of
    st.owe = {}
    for _, p in ipairs(members) do if not p.has then st.owe[#st.owe + 1] = p end end
    if bag.n == 0 then st.macro = "/cast " .. createSpell()
    else
      local p = nearest()
      st.macro = p and "/target [@" .. p.unit .. "]" or ""
    end
  end
  diag()
  M.draw()
end

--- Just before the click acts: with a stone in the bags, aim it at whoever is nearest now.
function M.before(button)
  giving = nil
  if fighting() or bag.n == 0 or (IsShiftKeyDown and IsShiftKeyDown()) or not M.on() then return end
  local p = nearest()
  local macro = p and "/target [@" .. p.unit .. "]" or ""
  button:SetAttribute("macrotext", macro)
  button.lastMacro = macro
  if p then giving = { guid = p.guid, unit = p.unit, name = p.name, close = p.close, at = now(), bag = bag.bag, slot = bag.slot } end
end

local function offered()
  for i = 1, 6 do
    local ok, name, _, _, _, _, _, _, id = pcall(GetTradePlayerItemInfo or function() end, i)
    if ok and ((not secret(id) and id and isStone[id]) or (not secret(name) and isName(name))) then return true end
  end
  return false
end

-- A call WoW may refuse. It says so with an event while the call runs, so M.blocked() knows it's this one.
local function try(what, fn, ...)
  if not fn or M.refused and M.refused[what] then return false end
  M.doing = what
  local ok, err = pcall(fn, ...)
  M.doing = nil
  if not ok then note.trade = what .. ": " .. tostring(err) end
  return ok and not (M.refused and M.refused[what])
end
--- WoW blocked something: true when it was one of the calls here (not tried again until /reload).
function M.blocked()
  if not M.doing then return false end
  M.refused = M.refused or {}
  M.refused[M.doing] = true
  note.trade = "WoW blocked: " .. M.doing
  return true
end

local function pickUp()
  if ask(CursorHasItem) then ask(ClearCursor) end
  return bag.n > 0 and try("taking the stone from the bag", C_Container and C_Container.PickupContainerItem, bag.bag, bag.slot)
end

--- Just after the click: open the trade with the one it targeted, the stone on the cursor.
function M.after()
  local g = giving
  if not g then
    if bag.n > 0 and not fighting() and M.on() and not (IsShiftKeyDown and IsShiftKeyDown()) then
      local n, of = tally()
      say(n >= of and "Everyone has a Healthstone." or "Nobody you owe a Healthstone can be reached now.")
    end
    return
  end
  if trade then giving = nil; return end
  if not g.close then
    giving = nil
    say(("%s is the nearest you owe a Healthstone, but too far away to trade. Step closer and click again."):format(g.name))
    return
  end
  tried[g.guid] = now()
  note.trade = "asked " .. g.name
  local drop = C_Item and C_Item.DropItemOnUnit or DropItemOnUnit
  if not (pickUp() and try("dropping it on them", drop, g.unit)) then
    ask(ClearCursor)
    try("opening the trade", InitiateTrade, g.unit)
    return
  end
  later(1.5, "trade", function()
    if giving ~= g or trade then return end
    if ask(CursorHasItem) then ask(ClearCursor) end
    try("opening the trade", InitiateTrade, g.unit)
  end)
  later(6, "trade", function()
    if giving ~= g or trade then return end
    giving = nil
    note.trade = "no trade window with " .. g.name
    say(("The trade with %s didn't open. They may be busy. Click again for the next one."):format(g.name))
  end)
end

-- ---------- trades ----------
local function done(t)
  if t.done then return end
  t.done = true
  note.trade = "done with " .. t.name
  local p = find(t.guid)
  if not p or p.me or not M.on() then return end
  set(t.guid, true)
  readGroup()
  local n, of = tally()
  say(("Healthstone to %s: %d/%d%s"):format(t.name, n, of, n == of and ". Everyone has one!" or "."))
end

local function opened()
  local guid = ask(UnitGUID, "NPC")
  local name = ask(UnitName, "NPC")
  if not guid then for _, p in ipairs(members) do if p.name == name then guid = p.guid end end end
  trade = { guid = guid, name = name or "?", bag = bag.n }
  local g = giving
  giving = nil
  if not g or g.guid ~= guid then return end
  note.trade = "open with " .. trade.name
  local t = trade
  later(0.4, "placing", function()
    if trade ~= t or offered() then return end
    if not ask(CursorHasItem) then readBag(); pickUp() end
    try("putting it in the trade", ClickTradeButton, 1)
    ask(ClearCursor)
    later(0.6, "placing", function()
      if trade == t and not offered() then
        note.trade = "open with " .. t.name .. ", the stone had to be put in by hand"
        say("Click your Healthstone to put it in the trade.")
      end
    end)
  end)
end

local function closed()
  if not trade then return end
  local t = trade
  trade, last = nil, t
  t.closed = now()
  -- WoW normally says "Trade complete". If that didn't come: both had accepted, and a stone left the bags.
  later(1.5, "trade", function()
    if t.done then return end
    readBag()
    if t.both and t.offered and bag.n < t.bag then done(t) else redraw() end
  end)
end

-- ---------- someone uses theirs ----------
local function used(unit, spell)
  if secret(spell) then seen.hidden = seen.hidden + 1; return end
  seen.shown = seen.shown + 1
  if isUse[spell] == nil then -- each spell's name is looked up once
    local info = ask(C_Spell and C_Spell.GetSpellInfo, spell)
    local name = type(info) == "table" and info.name or ask(GetSpellInfo, spell)
    isUse[spell] = isName(name) and not name:lower():find("create", 1, true) or false
  end
  if not isUse[spell] then return end
  local p = find(ask(UnitGUID, unit))
  if not p or p.me then return end -- (your own: the bags say)
  seen.used = seen.used + 1
  if not p.has then return end
  if ns.tools and ns.tools.buzz then ns.tools.buzz("care") end
  say(p.name .. " used their Healthstone and needs a new one.")
  set(p.guid, false)
end

-- ---------- the list ----------
local ROW = 15
local function color(class)
  local c = RAID_CLASS_COLORS and class and RAID_CLASS_COLORS[class]
  return c and c.r or 1, c and c.g or 1, c and c.b or 1
end

local function buildList()
  local anchor = ns.raidBuffs.ui().bar
  if not anchor then return end
  list = CreateFrame("Frame", "JBStonesList", UIParent)
  list:SetFrameStrata("MEDIUM")
  list:SetClampedToScreen(true)
  list:EnableMouse(true)
  local bg = list:CreateTexture(nil, "BACKGROUND")
  bg:SetAllPoints()
  bg:SetColorTexture(0.06, 0.04, 0.10, 0.82)
  local function row(y)
    local r = CreateFrame("Button", nil, list)
    r:SetSize(136, ROW)
    r:SetPoint("TOPLEFT", list, "TOPLEFT", 2, y)
    r:RegisterForClicks("LeftButtonUp", "RightButtonUp")
    r:SetHighlightTexture("Interface\\Buttons\\UI-Listbox-Highlight")
    r.text = r:CreateFontString(nil, "OVERLAY")
    r.text:SetFont("Fonts\\FRIZQT__.TTF", 11, "OUTLINE")
    r.text:SetPoint("LEFT", 3, 0)
    r:SetScript("OnLeave", function() GameTooltip:Hide() end)
    return r
  end
  list.head = row(-3)
  list.head:SetScript("OnClick", safe("list", function() all = not all; M.draw() end))
  list.head:SetScript("OnEnter", safe("list", function(self)
    GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
    GameTooltip:SetText("Healthstones", 1, 0.82, 0)
    GameTooltip:AddLine(all and "Click to list only those you owe." or "Click to list everybody, to put someone back who used theirs.", 0.7, 0.9, 1, true)
    if seen.used == 0 and seen.hidden > 0 then
      GameTooltip:AddLine("WoW hides from addons what other players cast, so someone using theirs may not show here by itself.", 1, 0.82, 0.2, true)
    end
    GameTooltip:Show()
  end))
  list.rows = {}
  for i = 1, MAX do
    local r = row(-3 - i * (ROW + 1))
    r:SetScript("OnClick", safe("list", function(self)
      if self.guid then set(self.guid, not self.has) end
    end))
    r:SetScript("OnEnter", safe("list", function(self)
      GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
      GameTooltip:SetText(self.who or "", 1, 1, 1)
      GameTooltip:AddLine(self.me and "You: counts while there's one in your bags." or self.has and "Has one. Click when they need a new one." or "Click if they have one already.", 0.7, 0.9, 1, true)
      GameTooltip:Show()
    end))
    list.rows[i] = r
  end
  -- Who is nearest changes as people move: looked at once a second while the list is up.
  local since = 0
  list:SetScript("OnUpdate", safe("list", function(_, dt)
    since = since + (tonumber(dt) or 0)
    if since < 1 then return end
    since = 0
    M.draw()
  end))
end

--- Draws the list. Away in a fight, so it's not in the way (the box still glows, and chat says who).
function M.draw()
  local on = #members > 0 and not fighting() and ns.raidBuffs and ns.raidBuffs.ui().bar and ns.raidBuffs.ui().bar:IsShown()
  if not on then if list then list:Hide() end return end
  if not list then buildList() end
  if not list then return end
  local n, of = tally()
  list.head.text:SetText(("Healthstones %d/%d"):format(n, of))
  if n == of then list.head.text:SetTextColor(0.35, 1, 0.45) else list.head.text:SetTextColor(1, 0.82, 0.2) end
  local near = bag.n > 0 and nearest()
  local shown = 0
  for _, p in ipairs(members) do
    if (all or not p.has) and shown < MAX then
      shown = shown + 1
      local r = list.rows[shown]
      r.guid, r.has, r.me, r.who = not p.me and p.guid or nil, p.has, p.me, p.name
      r.text:SetText((near == p and "> " or p.has and "+ " or "") .. p.name .. (p.me and " (you)" or "") .. (p.online and "" or " (offline)"))
      r.text:SetTextColor(color(p.class))
      r:SetAlpha(p.has and 0.55 or 1)
      r:Show()
    end
  end
  for i = shown + 1, MAX do list.rows[i]:Hide() end
  list:SetSize(140, 6 + (shown + 1) * (ROW + 1))
  local bar = ns.raidBuffs.ui().bar
  local x, mid = bar:GetCenter(), UIParent:GetCenter()
  local side = x and mid and x > mid and "RIGHT" or "LEFT"
  if list.side ~= side then
    list.side = side
    list:ClearAllPoints()
    if side == "LEFT" then list:SetPoint("LEFT", bar, "RIGHT", 4, 0) else list:SetPoint("RIGHT", bar, "LEFT", -4, 0) end
  end
  list:Show()
end

-- ---------- events ----------
local ev = CreateFrame("Frame")
local function checkLeft()
  later(8, "group", function() if not (IsInGroup and IsInGroup()) then forget(); redraw() end end)
end
local handle = {
  UNIT_SPELLCAST_SUCCEEDED = function(unit, _, spell)
    if #members > 0 and not secret(unit) and type(unit) == "string" and unit:find(IsInRaid and IsInRaid() and "^raid%d+$" or "^party%d$") then used(unit, spell) end
  end,
  GROUP_ROSTER_UPDATE = checkLeft, PLAYER_ENTERING_WORLD = checkLeft,
  GROUP_JOINED = function(_, party) -- another group: nobody in it has one from you yet
    if secret(party) or type(party) ~= "string" then return end
    local s = store()
    if s.party and s.party ~= party then forget(); s = store() end
    s.party = party
    redraw()
  end,
  TRADE_SHOW = opened,
  TRADE_ACCEPT_UPDATE = function(mine, theirs)
    if not trade or secret(mine) or secret(theirs) then return end
    if mine == 1 or theirs == 1 then trade.offered = offered() end
    if mine == 1 and theirs == 1 then trade.both = true end -- (WoW may set both back to 0 as it goes through)
  end,
  TRADE_CLOSED = closed,
  UI_INFO_MESSAGE = function(_, msg)
    local t = trade or last
    if secret(msg) or msg == nil or msg ~= ERR_TRADE_COMPLETE or not t or (t.closed and now() - t.closed > 3) then return end
    if t.offered then done(t) end
  end,
  UI_ERROR_MESSAGE = function(_, msg) -- they can't take it because they have one
    local t = trade or last
    if secret(msg) or msg == nil or msg ~= ERR_TRADE_TARGET_MAX_COUNT_EXCEEDED or not t or (t.closed and now() - t.closed > 3) then return end
    if t.offered or offered() then
      note.trade = t.name .. " already had one"
      if t.guid and find(t.guid) then set(t.guid, true); say(t.name .. " already has a Healthstone.") end
    end
  end,
  PLAYER_REGEN_DISABLED = function() if list then list:Hide() end end,
}
ev:RegisterEvent("PLAYER_LOGIN")
ev:SetScript("OnEvent", function(_, e, ...)
  if e == "PLAYER_LOGIN" then
    local _, class = UnitClass("player")
    if class == "WARLOCK" then for name in pairs(handle) do pcall(ev.RegisterEvent, ev, name) end end
    return
  end
  safe(e, handle[e])(...)
end)

-- for tools/addon-sim.lua
function M.ui() return { list = list, members = members, seen = seen, trade = trade, giving = giving } end
