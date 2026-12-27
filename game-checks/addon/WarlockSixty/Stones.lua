-- Healthstones for your group (part of JB Warlock Sixty, Warlock only): who still needs one from you.
--
-- The box in the buffs bar (RaidBuffs.lua) is always there: 1 or 0 for your own, and a click makes one.
-- In a party, or a raid group of up to 20 (not a battleground), everyone is owed a Healthstone, you too. The box
-- shows how many have one, "3/10", in red, yellow and green, and glows until it's everyone. You count as having one while
-- there's one in your bags. The others count once a trade with a Healthstone from you went through.
--   Click with none in your bags: casts Create Healthstone.
--   Click with one: targets the nearest player you owe, opens the trade and puts the stone in. You press Trade.
-- The box's tooltip names who has one and who needs one. Right-click: puts your target back on (or takes them off).
--
-- Someone using theirs: WoW hides from addons what other players cast (1.30.2 listened: 74 of 74 casts hidden), and the
-- combat log is closed to addons. What an addon may read, out of combat, is WoW's own damage meter: the spells each
-- player healed with, fight by fight. A Healthstone is one of them, so this looks there after each fight. A use
-- outside a fight probably isn't in it. The meter has to be on (Settings, Advanced: damageMeterEnabled); Diagnostics' "Healthstones"
-- line says what it gave.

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
local FIGHTS = 4 -- how many of the meter's fights are looked at
local meter = { fights = 0, players = 0, stones = 0, hidden = 0, used = 0 } -- the last look at WoW's meter
local scan, toggleTarget -- (below)
local note = {}      -- for Diagnostics: how the last trade went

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
  tried, giving = {}, nil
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
  if on then scan(true) end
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
  local n, of = tally()
  local on = ask(C_CVar and C_CVar.GetCVar or GetCVar, "damageMeterEnabled")
  local line = ("%s; %d in bags%s; casts %s; last trade: %s; WoW's meter: %s, %d fights, read %d players, %d Healthstones in them, %d hidden, other heals: %s; uses noticed %d"):format(
    M.on() and ("%d/%d have one"):format(n, of) or "not in a group of up to 20", bag.n, bag.name and (" (" .. bag.name .. ", item " .. bag.id .. ")") or "",
    createSpell(), note.trade or "none yet", not C_DamageMeter and "none" or on == "1" and "on" or "setting " .. tostring(on), meter.fights, meter.players, meter.stones, meter.hidden,
    meter.names and #meter.names > 0 and table.concat(meter.names, ", ") or "none", meter.used)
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
    st.members = members
    st.meterOff = ask(C_CVar and C_CVar.GetCVar or GetCVar, "damageMeterEnabled") == "0"
    if bag.n == 0 then st.macro = "/cast " .. createSpell()
    else
      local p = nearest()
      st.macro = p and "/target [@" .. p.unit .. "]" or ""
    end
  end
  diag()
end

--- Just before the click acts: with a stone in the bags, aim it at whoever is nearest now.
function M.before(button, click)
  giving = nil
  M.right = click == "RightButton" and M.on()
  if not fighting() then button:SetAttribute("type2", M.on() and "none" or "macro") end
  if M.right then return end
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
  if M.right then M.right = nil; toggleTarget(); return end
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

-- ---------- someone used theirs ----------
local function isStoneSpell(id)
  if isUse[id] == nil then -- each spell's name is looked up once
    local info = ask(C_Spell and C_Spell.GetSpellInfo, id)
    local name = type(info) == "table" and info.name or ask(GetSpellInfo, id)
    isUse[id] = isName(name) and not name:lower():find("create", 1, true) or false
  end
  return isUse[id]
end

-- The newest few fights the meter has.
local function fights()
  local list, ids = ask(C_DamageMeter and C_DamageMeter.GetAvailableCombatSessions), {}
  for _, f in ipairs(type(list) == "table" and list or {}) do
    if type(f) == "table" and not secret(f.sessionID) and type(f.sessionID) == "number" then ids[#ids + 1] = f.sessionID end
  end
  table.sort(ids, function(a, b) return a > b end)
  meter.fights = #ids
  for i = #ids, FIGHTS + 1, -1 do ids[i] = nil end
  return ids
end

--- Reads who healed with a Healthstone in the last fights. What's new since the last look (s.heals) and by somebody who
--- had one is a use. quiet: only takes note, so an earlier use doesn't count against a stone given now.
function scan(quiet)
  if fighting() or #members == 0 or not (C_DamageMeter and C_DamageMeter.GetCombatSessionSourceFromID) then return end
  local s, kind = store(), Enum and Enum.DamageMeterType and Enum.DamageMeterType.HealingDone or 2
  local was, heals, out = type(s.heals) == "table" and s.heals or {}, {}, {}
  local names = {}
  meter.hidden, meter.players, meter.stones, meter.names = 0, 0, 0, names
  for _, id in ipairs(fights()) do
    for _, p in ipairs(members) do
      local src = not p.me and ask(C_DamageMeter.GetCombatSessionSourceFromID, id, kind, p.guid)
      local spells = type(src) == "table" and src.combatSpells
      if secret(spells) then meter.hidden = meter.hidden + 1
      elseif type(spells) == "table" and #spells > 0 then
        meter.players = meter.players + 1
        for _, sp in ipairs(spells) do
          if secret(sp) or type(sp) ~= "table" or secret(sp.spellID) or secret(sp.totalAmount) then meter.hidden = meter.hidden + 1
          elseif sp.spellID and not isStoneSpell(sp.spellID) then
            if #names < 6 and not names[sp.spellID] then -- (for Diagnostics: what it's called, should a Healthstone be missed)
              names[sp.spellID] = true
              names[#names + 1] = tostring(ask(C_Spell and C_Spell.GetSpellName, sp.spellID) or ask(GetSpellInfo, sp.spellID) or "?") .. " " .. sp.spellID
            end
          elseif sp.spellID then
            meter.stones = meter.stones + 1
            local key, n = id .. " " .. p.guid, tonumber(sp.totalAmount) or 0
            heals[key] = (heals[key] or 0) + n
          end
        end
      end
      local key = id .. " " .. p.guid
      if heals[key] and heals[key] ~= was[key] then out[p.guid] = p end
    end
  end
  if meter.hidden > 0 and meter.players == 0 then return end -- nothing to read yet: what was seen stays
  s.heals = heals
  if quiet then return end
  local who = {}
  for guid, p in pairs(out) do
    if s.has[guid] then s.has[guid] = nil; who[#who + 1] = p.name end
  end
  if #who > 0 then
    table.sort(who)
    meter.used = meter.used + #who
    if ns.tools and ns.tools.buzz then ns.tools.buzz("care") end
    say(table.concat(who, ", ") .. (#who == 1 and " used their Healthstone and needs a new one." or " used their Healthstones and need new ones."))
  end
  redraw()
end

local waiting
local function lookSoon(s)
  if waiting or not M.on() then return end
  waiting = true
  later(s, "meter", function() waiting = nil; scan() end)
end

--- Right-click: your target used theirs (or has one after all).
function toggleTarget()
  local p = find(ask(UnitGUID, "target"))
  if not p or p.me then say("Target someone in your group, then right-click to mark whether they need a Healthstone."); return end
  set(p.guid, not p.has)
  say(p.name .. (p.has and " needs a new Healthstone." or " has a Healthstone."))
end

-- ---------- events ----------
local ev = CreateFrame("Frame")
local function checkLeft()
  later(8, "group", function() if not (IsInGroup and IsInGroup()) then forget(); redraw() end end)
end
local handle = {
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
  -- The meter can be read once you're out of the fight; it's updated a moment later, and while others still fight.
  PLAYER_REGEN_ENABLED = function() lookSoon(2) end,
  DAMAGE_METER_COMBAT_SESSION_UPDATED = function() if not fighting() then lookSoon(3) end end,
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
function M.ui() return { members = members, meter = meter, trade = trade, giving = giving } end
