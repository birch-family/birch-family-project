-- Healthstones for your group (part of JB Warlock Sixty, Warlock only): who still needs one from you.
--
-- The box in the buffs bar (RaidBuffs.lua) is always there: 1 or 0 for your own, and a click makes one.
-- In a party or raid of any size (not a battleground; until 1.33.0 raids of more than 20 were left out), everyone is owed a Healthstone, you too. The box
-- shows how many have one, "3/10", in red, yellow and green, and glows until it's everyone. You count as having one while
-- there's one in your bags. The others count once a trade with a Healthstone from you went through.
--   Click with none in your bags: casts Create Healthstone.
--   Click with one: targets the nearest player you owe, opens the trade and puts the stone in. You press Trade.
-- Hovering over the box lists who has one and who needs one. Right-click: puts your target back on (or takes them off).
-- Click a name in that list: they're skipped (another warlock looks after them), not counted and never traded. A whisper
-- tells them, and a reply like "Healthstone please" puts them back, or another click on the name. They hear that too.
-- After a fight everyone who used one of yours gets a whisper, once per group: what it healed, and that you'll bring a new one.
-- The first trade click in a group posts an intro: how many players are tracked, and your soul shards. The list has a line
-- that posts the environmental message, and one for a ready check. The
-- list also switches all of these messages off, and its last line says goodbye with the totals and stops for this group. WoW hides chat from addons where InChatMessagingLockdown is on:
-- in a dungeon only during a boss fight (seen in 1.31.0's log). A reply can't be read then, so it takes the click.
-- The goodbye asks for a review: stars and feedback that come back are kept (M.review) and shown on the checklist page.
-- WarlockSixtyDB.opt.hs keeps what your Healthstones healed, and who has seen the intro.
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

local TRADE = 2     -- CheckInteractDistance: near enough to trade
local KEEP = 4 * 3600 -- an old group's list is dropped after this many seconds unseen
-- Best first. Forever can use other IDs, so anything named "...Healthstone" counts too.
local STONES = { 19013, 19012, 9421, 19011, 19010, 5510, 19009, 19008, 5509, 19007, 19006, 5511, 19005, 19004, 5512 }
local USES = { 11732, 23476, 23477, 5723, 23474, 23475, 5720, 23472, 23473, 6263, 23470, 23471, 6262, 23468, 23469 }
local SHARD = 6265
local CREATE = { 11730, 11729, 5699, 6202, 6201 }
local isStone, isUse = {}, {}
for _, id in ipairs(STONES) do isStone[id] = true end
for _, id in ipairs(USES) do isUse[id] = true end

local members = {}   -- the group now: { unit, guid, name, class, online, me, has }
local bag = { n = 0 } -- your own: how many, the first one's bag, slot, name, id and icon
local trade, last    -- the open trade { guid, name, offered, both, bag }, and the one that just closed
local tip            -- the list you get while hovering over the box
local giving         -- the click that asked for a trade: { guid, unit, name, at }
local tried = {}     -- guid -> when a trade was last asked for
local SENT = 30 -- how many reviews go to the page with their words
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
-- Kept for good: { n, sum, best, bestName = what your Healthstones healed, people = { [guid] = { t = last met, seen = has
-- seen the intro, n, sum } }, heals = "fight guid" -> what was counted already, top = the newest fight then, mine and saves: see close(), quiet = no chat, lead = the leader of the group the intro was posted in }
local PEOPLE = 600
local function book()
  local o = type(WarlockSixtyDB) == "table" and WarlockSixtyDB.opt
  local h = type(o) == "table" and o.hs
  if type(h) ~= "table" then
    h = {}
    if type(o) == "table" then o.hs = h end
  end
  h.n, h.sum, h.people = tonumber(h.n) or 0, tonumber(h.sum) or 0, type(h.people) == "table" and h.people or {}
  return h
end
local function person(guid)
  local all = book().people
  local r = all[guid]
  if not r then
    local ids = {}
    for g in pairs(all) do ids[#ids + 1] = g end
    if #ids >= PEOPLE then -- the ones not met for longest go
      table.sort(ids, function(a, b) return (all[a].t or 0) < (all[b].t or 0) end)
      for i = 1, #ids - PEOPLE + 50 do all[ids[i]] = nil end
    end
    r = {}
    all[guid] = r
  end
  r.t = clock()
  return r
end
local function commas(n)
  local s = ("%d"):format(n)
  repeat local k; s, k = s:gsub("^(%d+)(%d%d%d)", "%1,%2") until k == 0
  return s
end
local function healed(p, amount)
  local h, s, r = book(), store(), person(p.guid)
  h.n, h.sum = h.n + 1, h.sum + amount
  r.n, r.sum = (r.n or 0) + 1, (r.sum or 0) + amount
  s.n, s.sum = (s.n or 0) + 1, (s.sum or 0) + amount
  if not p.me then -- (for the goodbye: this group's top user)
    s.by = type(s.by) == "table" and s.by or {}
    local u = s.by[p.guid] or { n = 0, sum = 0 }
    u.n, u.sum, u.name = u.n + 1, u.sum + amount, p.name
    s.by[p.guid] = u
  end
  if amount > (h.best or 0) then h.best, h.bestName = amount, p.name end
end
local function forget()
  local o = type(WarlockSixtyDB) == "table" and WarlockSixtyDB.opt
  if type(o) == "table" then o.stones = nil end
  tried, giving = {}, nil
end

-- A group this can keep track of?
-- If not, the second result says why, for Diagnostics.
local function group()
  if not (IsInGroup and IsInGroup()) then return false, "not in a group" end
  local n = ask(GetNumGroupMembers) or 0
  if n < 2 then return false, "a group of " .. n end
  local _, kind = ask(IsInInstance)
  if kind == "pvp" or kind == "arena" then return false, "in a battleground or arena" end
  return true
end
--- ...and does: not switched off with the list's goodbye line.
function M.on() return group() and not store().off end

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
  local s, out = store(), {}
  local has, skip = s.has, type(s.skip) == "table" and s.skip or {}
  local me, raid = ask(UnitGUID, "player"), IsInRaid and IsInRaid()
  for i = 1, ask(GetNumGroupMembers) or 0 do
    local u = raid and "raid" .. i or i == 1 and "player" or "party" .. (i - 1)
    local guid, name, realm = ask(UnitGUID, u), nil, nil
    name, realm = ask(UnitName, u)
    if guid then
      local _, class = ask(UnitClass, u)
      local mine = guid == me
      out[#out + 1] = { unit = u, guid = guid, name = name or "?", class = class, me = mine, skip = not mine and skip[guid] ~= nil,
        full = name and type(realm) == "string" and realm ~= "" and name .. "-" .. realm or name, online = ask(UnitIsConnected, u) ~= false,
        has = mine and bag.n > 0 or not mine and has[guid] == true }
    end
  end
  members = out
end

local function find(guid) for _, p in ipairs(members) do if p.guid == guid then return p end end end
local function tally()
  local n, of = 0, 0
  for _, p in ipairs(members) do
    if not p.skip then
      of = of + 1
      if p.has then n = n + 1 end
    end
  end
  return n, of
end

local function set(guid, on)
  if on then scan(guid) end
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
    if not p.has and not p.me and not p.skip and ask(UnitIsConnected, p.unit) ~= false and not ask(UnitIsDeadOrGhost, p.unit) then
      local yards, close = far(p.unit)
      -- somebody whose trade just failed waits while another one is as near
      local at = yards + (tried[p.guid] and now() - tried[p.guid] < 60 and 15 or 0)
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
  local line = ("%s; %d in bags%s; casts %s; last trade: %s; WoW's meter: %s, %d fights, read %d players, %d Healthstones in them, %d hidden, other heals: %s; uses noticed %d; yours healed %s in %d uses, best %s; fights with %d or more using one: %d; chat: %s, %s, group and whispers read %d, hidden %d"):format(
    M.on() and ("%d/%d have one"):format(n, of) or "not counting: " .. (select(2, group()) or "off for this group"), bag.n, bag.name and (" (" .. bag.name .. ", item " .. bag.id .. ")") or "",
    createSpell(), note.trade or "none yet", not C_DamageMeter and "none" or on == "1" and "on" or "setting " .. tostring(on), meter.fights, meter.players, meter.stones, meter.hidden,
    meter.names and #meter.names > 0 and table.concat(meter.names, ", ") or "none", meter.used,
    commas(book().sum), book().n, commas(book().best or 0), M.CLOSE, type(book().saves) == "table" and book().saves.n or 0, book().quiet and "off" or M.locked() and "WoW hides it here" or "open", note.chat or "nothing posted yet", note.read or 0, note.hid or 0)
  if d.stones ~= line then d.stones = line end
  -- the last boss fights and deaths with an unused one, for the numbers
  local function newest(from, n)
    local out = {}
    for i = math.max(1, #from - n + 1), #from do
      local e = {}
      for k, v in pairs(from[i]) do if k ~= "guid" and k ~= "top" and k ~= "fight" then e[k] = v end end
      out[#out + 1] = e
    end
    return out
  end
  local bs, ds, cs = book().bosses, book().deaths, book().saves
  d.bosses = type(bs) == "table" and { won = bs.won, lost = bs.lost, log = newest(bs.log, 20) } or nil
  d.deaths = type(ds) == "table" and { n = ds.n, all = ds.all, hidden = ds.hidden, log = newest(ds.log, 20) } or nil
  d.saves = type(cs) == "table" and { n = cs.n, log = newest(cs.log, 10) } or nil
  local a = book().asked
  d.asked = type(a) == "table" and { t = a.at, zone = a.zone, heard = a.heard or 0, kept = a.kept or 0 } or nil -- (whispers after the goodbye)
  -- the reviews, for the page: all counted, the newest with their words (player IDs stay here)
  local v = book().reviews
  if type(v) ~= "table" or type(v.list) ~= "table" then d.reviews = nil; return end
  local out = { n = v.n, sum = v.sum, list = {} }
  for i = math.max(1, #v.list - SENT + 1), #v.list do
    local r = v.list[i]
    out.list[#out.list + 1] = { t = r.t, name = r.name, stars = r.stars, text = r.text, zone = r.zone }
  end
  d.reviews = out
end

-- Which group is this? The one its leader leads: people joining, a party made a raid or built up again is still the one you
-- started handing out in, for KEEP after you were last in it. Lead passed on within the group moves the mark along. With you
-- as the leader that would be every group of yours, so then only what comes within minutes is the same one.
local MINE = 600
local function lead()
  local leader
  for _, p in ipairs(members) do if ask(UnitIsGroupLeader, p.unit) == true then leader = p end end
  if not leader then return end -- (not known yet)
  local s, h = store(), book()
  local function same(guid, at) return guid == leader.guid and clock() - (tonumber(at) or 0) < (leader.me and MINE or KEEP) end
  if s.joined then -- WoW calls it another group
    if not same(s.leader, s.at) then
      local party = s.joined
      forget()
      s = store()
      s.party = party
      readGroup()
    end
    s.joined = nil
  end
  s.leader = leader.guid
  if not s.intro and type(h.lead) == "table" and h.lead.me == s.me and same(h.lead.guid, h.lead.at) then
    s.intro, s.n, s.sum = true, (s.n or 0) + (h.lead.n or 0), (s.sum or 0) + (h.lead.sum or 0) -- (what was used before you left counts)
    s.by, s.thanked = s.by or h.lead.by, s.thanked or h.lead.thanked
  end
  if s.intro then h.lead = { guid = leader.guid, at = clock(), me = s.me, n = s.n, sum = s.sum, by = s.by, thanked = s.thanked } end
end

--- What the box shows, for RaidBuffs' refresh.
function M.read(st)
  readBag()
  st.count, st.bestName = bag.n, bag.name
  st.off = nil
  if group() then
    readGroup()
    lead()
    local s = store()
    if not s.joined then s.at = clock() end
    st.off = s.off
  else members = {} end
  if not M.on() then
    st.active = bag.n > 0
    st.macro = "/cast " .. createSpell()
  else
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
  if not ok then note[what:find("^posting") and "chat" or "trade"] = what .. ": " .. tostring(err) end
  return ok and not (M.refused and M.refused[what])
end
--- WoW blocked something: true when it was one of the calls here (not tried again until /reload).
function M.blocked()
  if not M.doing then return false end
  M.refused = M.refused or {}
  M.refused[M.doing] = true
  note[M.doing:find("^posting") and "chat" or "trade"] = "WoW blocked " .. M.doing
  return true
end

-- A request the other player's game doesn't answer hangs: no window comes, and WoW refuses every other trade, whoever it's
-- with, as "You are already trading" (1.33.1, in a raid of 35). So it's taken back before the next one.
local hanging -- the GUID of who was asked, until the window opens or it's taken back
-- For Diagnostics (diag.trades, the last 20 clicks): what was tried and what WoW said, with the seconds since the click.
local attempt
local function step(what)
  if attempt and now() - attempt.at < 60 and #attempt.e.steps < 300 then attempt.e.steps = ("%s; %.1f %s"):format(attempt.e.steps, now() - attempt.at, what) end
end
local function takeBack()
  if not hanging then return end
  hanging = nil
  step("taken back")
  try("taking back the request", CloseTrade)
  try("taking back the request", CancelTrade)
end

local function pickUp()
  if ask(CursorHasItem) then ask(ClearCursor) end
  return bag.n > 0 and try("taking the stone from the bag", C_Container and C_Container.PickupContainerItem, bag.bag, bag.slot)
end

-- ---------- chat ----------
--- WoW hides chat from addons here?
function M.locked() return ask(C_ChatInfo and C_ChatInfo.InChatMessagingLockdown) == true end

-- For working out what WoW lets through here (diag.chat): how many messages were readable, hidden or sent, by the kind of
-- place, whether chat is locked there, and in or out of a fight. Counts only, never the words or who wrote them.
local function logChat(what, bad, err)
  local d = type(WarlockSixtyDB) == "table" and WarlockSixtyDB.diag
  if type(d) ~= "table" then return end
  if type(d.chat) ~= "table" then d.chat = {} end
  local _, kind = ask(IsInInstance)
  local key = ("%s / %s, %s%s"):format(what, type(kind) == "string" and kind or "none", M.locked() and "locked" or "open", fighting() and ", fight" or "")
  local c = d.chat[key] or { n = 0, bad = 0 }
  c.n, c.bad, c.t, c.err = c.n + 1, c.bad + (bad and 1 or 0), clock(), err and tostring(err):sub(1, 160) or c.err
  d.chat[key] = c
end

-- One message holds 255 characters: a longer text is cut between sentences.
local function cut(text)
  local out = {}
  for sentence in (text .. " "):gmatch("(.-[%.!%?])%s+") do
    local at = #out
    if at > 0 and #out[at] + 1 + #sentence <= 255 then out[at] = out[at] .. " " .. sentence else out[at + 1] = sentence end
  end
  return out
end

--- kind: nil for the group's own chat. alone: not from a click. False when WoW refuses (then it isn't tried again there).
local function post(text, kind, to, alone)
  if book().quiet then return false end
  local what = alone and "posting by itself" or "posting"
  if M.refused and not M.locked() then M.refused[what] = nil end
  kind = kind or ns.groupChat and ns.groupChat() or "PARTY"
  for _, line in ipairs(cut(text)) do
    if not try(what, C_ChatInfo and C_ChatInfo.SendChatMessage or SendChatMessage, line, kind, nil, to) then logChat("send " .. kind, true, note.chat); return false end
    logChat("send " .. kind)
  end
  return true
end

-- "12 soul shards": what's in your bags.
local function shards()
  local count = C_Item and C_Item.GetItemCount or GetItemCount
  local n = tonumber(ask(count, SHARD)) or 0
  if n == 0 then n = tonumber(ask(count, "Soul Shard")) or 0 end
  return n .. (n == 1 and " soul shard" or " soul shards")
end

local INTRO = "JB activated his HS Assistant. Tracking %d players for cookies - he has %s available."
-- (posted only from the list)
local PLANET = "Environmental Sustainability Message: The hours spent making this addon pale in comparison to running WoW servers for the extra time you'd need without these stones. So chomp them down guilt-free!"
local SKIPPED = "JB's HS Helper Assistant here! Another warlock has you covered, so JB won't trade you a healthstone. Want one anyway? Whisper back \"Healthstone please\"."

local BACK = "You're back on the list! JB will keep you stocked with healthstones."

--- Once per group (see lead()), on the first trade click. Whoever joins later doesn't set it off again.
function M.intro()
  local s, h = store(), book()
  if s.intro or h.quiet then return end
  local _, of = tally()
  if not post(INTRO:format(of, shards())) then
    if not s.introNo then s.introNo = true; say("WoW didn't let the intro message through here.") end
    return
  end
  s.intro = true
  note.chat = "intro posted"
  for _, p in ipairs(members) do if not p.me and p.online then person(p.guid).seen = true end end
end

--- The list's line for the environmental message.
function M.planet()
  if M.greened and now() - M.greened < 3 then return end -- (a double click)
  M.greened = now()
  if post(PLANET) then note.chat = "environmental message posted" else say("WoW didn't let the message through here.") end
end

-- After the fight, to each one who used theirs, once per person in a group. WoW lets no addon write during a boss fight, and you
-- can be out of the fight before the others (dead, say): then it waits for the boss to be done.
local function thanks(p, amount, tries)
  if not M.on() or store().off then return end
  if M.locked() then
    if (tries or 0) < 60 then later(10, "thanks", function() thanks(p, amount, (tries or 0) + 1) end) end
    return
  end
  local s = store()
  s.thanked = type(s.thanked) == "table" and s.thanked or {}
  if s.thanked[p.guid] then return end
  local text = ("Thank you for using JB's Healthstone! It restored %s health. He'll find you for a refill before the next fight."):format(commas(amount))
  if not post(text, "WHISPER", p.full, true) then return end
  s.thanked[p.guid] = true
  note.thanks = (note.thanks or 0) + 1
  note.chat = note.thanks .. " thanked"
end

-- Back on the list, by their reply (alone) or your click: they hear it if they were told they're skipped.
local function welcome(p, alone)
  local s = store()
  if type(s.told) ~= "table" or not s.told[p.guid] then return end
  s.told[p.guid] = nil
  if p.online and p.full and post(BACK, "WHISPER", p.full, alone) then note.chat = "told someone they're back" end
end

--- A click on a name in the list: skip them, or take them back.
function M.skip(guid)
  local p, s = find(guid), store()
  if not p or p.me then return end
  s.skip = type(s.skip) == "table" and s.skip or {}
  if s.skip[guid] ~= nil then
    s.skip[guid] = nil
    welcome(p)
    say(p.name .. " is back on your Healthstone list.")
  else
    s.skip[guid] = true
    if giving and giving.guid == guid then giving = nil end
    s.told = type(s.told) == "table" and s.told or {}
    local sent
    if p.online and p.full and post(SKIPPED, "WHISPER", p.full) then
      s.told[guid], sent = true, true
      note.chat = "told someone they're skipped"
    end
    say(p.name .. " is skipped: no Healthstone from you." .. (sent and M.locked() and " WoW hides replies from addons in here, so if they ask for one, click their name again." or ""))
  end
  readGroup()
  redraw()
end

--- "Healthstone please", or something like it? It has to name the stone, also in a whisper: up to 1.32.0 a short "yes", "can you
-- summon" or "need summon" was enough. "hs" is a hearthstone too ("need to hs"), and a "stone" one to summon with.
function M.wants(text, whisper)
  local t = " " .. text:lower():gsub("[^%w']+", " ") .. " "
  local function has(...) for _, w in ipairs({ ... }) do if t:find(" " .. w .. " ", 1, true) then return true end end return false end
  if has("no", "not", "nope", "don't", "dont", "already", "got", "gave", "nah") then return false end
  local please = has("please", "pls", "plz", "want", "need", "can", "could", "may", "give", "gimme", "yes", "yeah", "yep")
  local _, words = t:gsub("%S+", "")
  if has("healthstone", "healthstones", "health stone", "health stones", "cookie", "cookies") then return please or whisper and words <= 2 or false end
  return has("hs please", "hs pls", "hs plz", "please hs", "pls hs", "plz hs", "an hs", "a hs", "need hs", "want hs", "give hs", "gimme hs", "yes hs") and please
    or whisper and words == 1 and has("hs") or false
end

--- The stars out of 5 in a message, or nil: "5 stars", "4.5-star", "five stars", "*****"; in a whisper also "4/5", "9/10", "5".
local NUMBERS = { zero = 0, one = 1, two = 2, three = 3, four = 4, five = 5 }
function M.stars(text, whisper)
  local t = text:lower()
  local n = tonumber(t:match("(%d+%.?%d*)[%s%-]*stars?%f[%W]"))
  if not n then
    local word = t:match("(%a+)[%s%-]+stars?%f[%W]")
    n = word and NUMBERS[word]
  end
  local row = t:match("^%s*(%*+)%s*$")
  if not n and row then n = #row end
  if not n and whisper then
    local a, of = t:match("%f[%d](%d+%.?%d*)%s*/%s*(%d+)%f[%D]")
    if not a then a, of = t:match("%f[%d](%d+%.?%d*)%s+out%s+of%s+(%d+)%f[%D]") end
    if of == "5" then n = tonumber(a) elseif of == "10" then n = tonumber(a) / 2 end
    n = n or tonumber(t:match("^%s*([0-5])[%s!%.%*]*$"))
  end
  return n and math.min(5, n) or nil
end

-- Reviews: what those in the group say in the hours after the goodbye asked for one. Stars count from a whisper or the
-- group's chat. Words without stars only from a whisper that's about this, or right after fewer than 5 stars: their other
-- whispers are none of this addon's business. One review per person and goodbye; saying more adds to it.
local ASKED, REVIEWS = 2 * 3600, 300
local ABOUT = { "feedback", "review", "suggestion", "suggest", "improve", "improvement", "addon", "healthstone", "healthstones" }
local function answering()
  local a = book().asked
  return type(a) == "table" and type(a.who) == "table" and clock() - (tonumber(a.at) or 0) < ASKED and a or nil
end
function M.review(text, guid, whisper)
  local a = answering()
  if not a or not a.who[guid] then return end
  local h = book()
  local v = type(h.reviews) == "table" and h.reviews or { n = 0, sum = 0, list = {} }
  local r
  for _, x in ipairs(v.list) do if x.guid == guid and x.ask == a.at then r = x end end
  local stars = M.stars(text, whisper)
  if whisper then a.heard = (a.heard or 0) + 1 end
  if not stars then
    if not whisper then return end
    local more = r and r.stars and r.stars < 5 and clock() - r.t < 600
    local t, about = " " .. text:lower():gsub("[^%w']+", " ") .. " ", false
    for _, w in ipairs(ABOUT) do about = about or t:find(" " .. w .. " ", 1, true) ~= nil end
    if not more and (not about or M.wants(text, whisper)) then return end
  end
  if not r then
    r = { guid = guid, name = a.who[guid], ask = a.at, zone = a.zone }
    v.list[#v.list + 1] = r
    while #v.list > REVIEWS do table.remove(v.list, 1) end
  end
  r.t = clock()
  if stars then
    v.n, v.sum = v.n + (r.stars and 0 or 1), v.sum + stars - (r.stars or 0)
    r.stars = stars
  end
  if #(r.text or "") < 250 then r.text = (r.text and r.text .. " / " or "") .. text:gsub("|", "") end
  h.reviews = v
  if whisper then a.kept = (a.kept or 0) + 1 end
  say(("%s left %s.%s"):format(r.name, stars and ("a %s-star review"):format(stars) or "feedback",
    v.n > 0 and (" Your average: %.1f out of 5, from %d."):format(v.sum / v.n, v.n) or ""))
  redraw()
end

-- A review, or someone skipped asks for one after all: they're back, and need one.
local function heard(whisper)
  return function(text, _, _, _, _, _, _, _, _, _, _, guid)
    local s = store()
    if M.on() or answering() then logChat(whisper and "read WHISPER" or "read group", secret(text) or secret(guid)) end
    local skips = M.on() and type(s.skip) == "table" and next(s.skip) ~= nil
    if not skips and not answering() then return end
    if secret(text) or secret(guid) then note.hid = (note.hid or 0) + 1; return end
    note.read = (note.read or 0) + 1
    if type(text) == "string" and guid then M.review(text, guid, whisper) end
    if not skips then return end
    if type(text) ~= "string" or not guid or not s.skip[guid] or not M.wants(text, whisper) then return end
    s.skip[guid], s.has[guid] = nil, nil
    readGroup()
    local p = find(guid)
    if p then welcome(p, true) end
    if ns.tools and ns.tools.buzz then ns.tools.buzz("care") end
    say((p and p.name or "Someone") .. " asked for a Healthstone after all: back on your list.")
    redraw()
  end
end

--- The list's ready-check line: how far you are with handing them out, or that everyone has one.
function M.hold()
  if M.held and now() - M.held < 3 then return end -- (a double click)
  readBag()
  readGroup()
  local n, of = tally()
  M.held = now()
  local left, text = of - n, nil
  if left > 0 then
    text = ("Not ready yet! JB is still handing out healthstones: %d of %d people have one, %d still %s one. He has %s available."):format(n, of, left, left == 1 and "needs" or "need", shards())
  else
    text = ("%d / %d people have been supplied JB's Healthstones - he has %s Available."):format(n, of, (shards():gsub("soul shard", "Soul Shard")))
  end
  if post(text) then note.chat = left > 0 and "not ready posted" or "all supplied posted"
  else say("WoW didn't let the message through here.") end
end

-- Who used the most in this group (as many: who got more health out of them). Not you.
local function top()
  local best
  for _, u in pairs(type(store().by) == "table" and store().by or {}) do
    if not best or u.n > best.n or u.n == best.n and (u.sum > best.sum or u.sum == best.sum and u.name < best.name) then best = u end
  end
  return best
end

--- The list's goodbye line: a thank-you with this group's totals, and the tracker is off for this group.
function M.bye()
  if fighting() then say("After the fight, so the totals are right."); return end
  scan(true) -- (the last fight counts too)
  local s = store()
  local n, star = s.n or 0, top()
  local text = "JB has turned off his Healthstone tracker. Thank you for grouping! "
    .. (n > 0 and ("His healthstones were used %s and restored %s health. "):format(n == 1 and "once" or n .. " times", commas(s.sum or 0)) or "")
    .. (star and ("Congratulations to %s, our top healthstone user with %d! "):format(star.name, star.n) or "")
    .. "We hope you were pleased with this service! Feel free to drop a tip on your way out: gold and gratitude both accepted. Or at least leave a 5-star review! Under 5 stars? Whisper JB your feedback and he'll work it into the next patch."
  local quiet = book().quiet
  local ok = not quiet and post(text)
  if ok then
    note.chat = "goodbye posted"
    readGroup()
    local a = { at = clock(), zone = ask(GetRealZoneText), who = {} }
    for _, p in ipairs(members) do if not p.me then a.who[p.guid] = p.name end end
    book().asked = a -- (their answers: M.review)
  end
  s.off = true
  say("Healthstone tracker off for this group." .. (not ok and not quiet and " WoW didn't let the goodbye message through here." or ""))
  redraw()
end
--- ...and on again. Fights since then are only taken note of.
function M.back()
  store().off = nil
  scan(true)
  say("Healthstone tracker on again.")
  redraw()
end

--- Just after the click: open the trade with the one it targeted, the stone on the cursor.
function M.after()
  if tip then tip:Hide() end -- (it would cover the trade window; hovering again brings it back)
  if GameTooltip then GameTooltip:Hide() end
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
  takeBack() -- (the last one you clicked for never answered)
  tried[g.guid] = now()
  note.trade = "asked " .. g.name
  local d = type(WarlockSixtyDB) == "table" and WarlockSixtyDB.diag
  attempt = { at = now(), e = { t = clock(), name = g.name, size = #members, steps = "0.0 click" } }
  if type(d) == "table" then
    if type(d.trades) ~= "table" then d.trades = {} end
    d.trades[#d.trades + 1] = attempt.e
    while #d.trades > 20 do table.remove(d.trades, 1) end
  end
  hanging = g.guid
  local drop = C_Item and C_Item.DropItemOnUnit or DropItemOnUnit
  if not (pickUp() and try("dropping it on them", drop, g.unit)) then
    ask(ClearCursor)
    step("asked")
    try("opening the trade", InitiateTrade, g.unit)
  else step("dropped") end
  M.intro()
  later(1.5, "trade", function()
    if giving ~= g or trade or g.again then return end
    if ask(CursorHasItem) then ask(ClearCursor) end
    takeBack()
    hanging = g.guid
    step("asked again")
    try("opening the trade", InitiateTrade, g.unit)
  end)
  later(4, "trade", function()
    if giving ~= g or trade then return end
    giving = nil
    takeBack()
    note.trade = "no trade window with " .. g.name
    say(("%s's game didn't answer the trade. Click again for the next one."):format(g.name))
  end)
end

-- ---------- trades ----------
local function done(t)
  if t.done then return end
  t.done = true
  step("done")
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
  hanging = nil
  step("open")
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
  step("closed")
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
  local list, ids, info = ask(C_DamageMeter and C_DamageMeter.GetAvailableCombatSessions), {}, {}
  for _, f in ipairs(type(list) == "table" and list or {}) do
    if type(f) == "table" and not secret(f.sessionID) and type(f.sessionID) == "number" then
      ids[#ids + 1] = f.sessionID
      info[f.sessionID] = { secs = not secret(f.durationSeconds) and tonumber(f.durationSeconds) or nil, name = not secret(f.name) and f.name or nil }
    end
  end
  table.sort(ids, function(a, b) return a > b end)
  meter.fights = #ids
  for i = #ids, FIGHTS + 1, -1 do ids[i] = nil end
  return ids, info
end

-- The meter was emptied: its fights count from 1 again.
local function emptied(h)
  h.heals, h.top = {}, nil
  for _, e in ipairs(type(h.saves) == "table" and h.saves.log or {}) do e.fight = nil end
  for _, e in ipairs(type(h.bosses) == "table" and h.bosses.log or {}) do if e.fight then e.fight = false end; e.top = 0 end
  h.dead = {}
end

-- Who of the group used one in that fight: how many, what it healed, and how many of them had yours.
local function used(id, heals, mine)
  local people, sum, yours = 0, 0, 0
  for _, p in ipairs(members) do
    local key = id .. " " .. p.guid
    if heals[key] then
      people, sum = people + 1, sum + heals[key]
      if mine[key] then yours = yours + 1 end
    end
  end
  return people, sum, yours
end

-- Fights where at least CLOSE people used a Healthstone, whoever made it: probably lost without them. Only kept, for
-- numbers later on. book().saves = { n = how many ever, log = the last KEPT: { at, people, mine = of those, with one of
-- yours, sum = what the stones healed, secs = how long the fight was, size = of the group, zone, name = the fight's, fight = the meter's ID } }
local CLOSE, KEPT = 5, 300
M.CLOSE = CLOSE
local function close(h, id, info, heals, mine)
  local people, sum, yours = used(id, heals, mine)
  if people < CLOSE then return end
  h.saves = type(h.saves) == "table" and h.saves or { n = 0, log = {} }
  local log, e = h.saves.log, nil
  for i = #log, math.max(1, #log - 2 * FIGHTS), -1 do if log[i].fight == id then e = log[i] end end
  if not e then
    e = { fight = id, at = clock(), people = 0, mine = 0, sum = 0 }
    log[#log + 1] = e
    h.saves.n = h.saves.n + 1
    if #log > KEPT then table.remove(log, 1) end
  end
  -- (the same fight again: more of them used one, or somebody has left the group since)
  e.people, e.mine, e.sum = math.max(e.people, people), math.max(e.mine, yours), math.max(e.sum, sum)
  e.secs, e.name = info and info.secs or e.secs, info and info.name or e.name
  e.size, e.zone = e.size or #members, e.zone or ask(GetInstanceInfo) or ask(GetRealZoneText)
end

-- Those who died with a Healthstone from you they hadn't used (you too, with one in your bags). The meter has each death and
-- when in the fight it was. book().deaths = { n = how many ever, all = every death in your groups, log = the last KEPT: { t, guid,
-- name, secs = into the fight, fight = the meter's ID, what = the fight's name, zone } }, book().dead = the deaths counted already.
local function deaths(h, s, ids, info, heals)
  local first, was, seen = type(h.dead) ~= "table", type(h.dead) == "table" and h.dead or {}, {}
  local kind = Enum and Enum.DamageMeterType and Enum.DamageMeterType.Deaths or 9
  h.deaths = type(h.deaths) == "table" and h.deaths or { n = 0, all = 0, log = {} }
  for _, id in ipairs(ids) do
    for _, p in ipairs(members) do local key = id .. " " .. p.guid; seen[key] = was[key] end
    local fight = ask(C_DamageMeter.GetCombatSessionFromID, id, kind)
    local list = type(fight) == "table" and fight.combatSources
    if secret(list) or type(list) ~= "table" then list = {} end
    for _, d in ipairs(list) do
      local guid = not secret(d) and type(d) == "table" and d.sourceGUID
      if secret(guid) then h.deaths.hidden = (h.deaths.hidden or 0) + 1; guid = nil end
      local p = guid and find(guid)
      local key = p and id .. " " .. guid
      if p and not seen[key] then
        seen[key] = true
        if not first then -- (the first look ever: who had one back then isn't known)
          h.deaths.all = h.deaths.all + 1
          local had
          if p.me then had = bag.n > 0 else had = s.has[guid] and not p.skip end
          if had and not heals[key] then
            local at = not secret(d.deathTimeSeconds) and tonumber(d.deathTimeSeconds) or nil
            h.deaths.n = h.deaths.n + 1
            h.deaths.log[#h.deaths.log + 1] = { t = clock(), guid = guid, name = p.name, me = p.me or nil, secs = at and at >= 0 and math.floor(at) or nil,
              fight = id, what = info[id] and info[id].name, zone = ask(GetInstanceInfo) or ask(GetRealZoneText) }
            if #h.deaths.log > KEPT then table.remove(h.deaths.log, 1) end
          end
        end
      end
    end
  end
  h.dead = seen
end

-- Boss fights: won or lost, says WoW, and how many used a Healthstone in it, once the meter can be read. book().bosses = { won, lost,
-- log = the last KEPT: { t, id, name, win, secs, size, zone, people, mine, sum = see close(), died, unused = died with one of
-- yours, fight = the meter's ID (nil: not found yet, false: emptied since), top = the meter's newest fight as it ended } }
local boss
local function bossStarts(id, name)
  boss = M.on() and not secret(id) and { id = id, name = not secret(name) and name or nil, at = now() } or nil
end
local function bossEnds(id, name, _, _, success)
  local b = boss
  boss = nil
  if not M.on() or secret(id) or secret(success) then return end
  local h, win, ids = book(), success == 1 or success == true, fights()
  h.bosses = type(h.bosses) == "table" and h.bosses or { won = 0, lost = 0, log = {} }
  local v = h.bosses
  if win then v.won = v.won + 1 else v.lost = v.lost + 1 end
  v.log[#v.log + 1] = { t = clock(), id = id, name = not secret(name) and name or nil, win = win, secs = b and b.id == id and math.floor(now() - b.at) or nil,
    size = #members, zone = ask(GetInstanceInfo) or ask(GetRealZoneText), top = ids[1] or 0 }
  if #v.log > KEPT then table.remove(v.log, 1) end
end
-- Which of the meter's fights was it? The one with its name, else the one about as long.
local function bossFight(e, ids, info)
  local best, off
  for i = #ids, 1, -1 do
    local f = info[ids[i]] or {}
    if ids[i] >= (e.top or 0) then
      if e.name and f.name == e.name then return ids[i] end
      local d = e.secs and f.secs and math.abs(f.secs - e.secs)
      if d and d <= math.max(15, e.secs * 0.3) and (not off or d < off) then best, off = ids[i], d end
    end
  end
  return best
end
local function bosses(h, ids, info, heals)
  local log = type(h.bosses) == "table" and h.bosses.log or {}
  for i = #log, math.max(1, #log - FIGHTS), -1 do
    local e = log[i]
    if e.fight == nil and clock() - e.t < 900 then e.fight = bossFight(e, ids, info) end
    for _, id in ipairs(ids) do
      if e.fight == id then
        local people, sum, yours = used(id, heals, h.mine)
        e.people, e.mine, e.sum = math.max(e.people or 0, people), math.max(e.mine or 0, yours), math.max(e.sum or 0, sum)
        local died, unused = 0, 0
        for _, p in ipairs(members) do if h.dead[id .. " " .. p.guid] then died = died + 1 end end
        for _, d in ipairs(h.deaths.log) do if d.fight == id and d.t >= e.t - 1800 then unused = unused + 1 end end
        e.died, e.unused = math.max(e.died or 0, died), math.max(e.unused or 0, unused)
        for _, c in ipairs(type(h.saves) == "table" and h.saves.log or {}) do if c.fight == id then c.win, c.boss = e.win, e.name end end
      end
    end
  end
end

--- Reads who healed with a Healthstone in the last fights. What's new since the last look (s.heals) and by somebody who
--- had one is a use, and what it healed is added up. fresh: someone given a stone just now, so an earlier use of theirs
--- doesn't count against it. true: nobody is told or thanked. Your own uses only add to what's healed (your bags say whether you have one).
function scan(fresh)
  if fighting() or #members == 0 or not (C_DamageMeter and C_DamageMeter.GetCombatSessionSourceFromID) then return end
  local ids, info = fights()
  if #ids == 0 then return end
  local s, h, kind = store(), book(), Enum and Enum.DamageMeterType and Enum.DamageMeterType.HealingDone or 2
  if h.top and ids[1] < h.top then emptied(h) end
  local was, heals, out = type(h.heals) == "table" and h.heals or type(s.heals) == "table" and s.heals or {}, {}, {}
  local mine = type(h.mine) == "table" and h.mine or {} -- "fight guid" -> with one of yours
  local names = {}
  meter.hidden, meter.players, meter.stones, meter.names = 0, 0, 0, names
  for _, id in ipairs(ids) do
    for _, p in ipairs(members) do
      local src = ask(C_DamageMeter.GetCombatSessionSourceFromID, id, kind, p.guid)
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
      if heals[key] and heals[key] ~= was[key] then
        local more = heals[key] - (was[key] or 0)
        local at = out[p.guid] and out[p.guid].at or {}
        at[#at + 1] = key
        out[p.guid] = { p = p, at = at, n = (out[p.guid] and out[p.guid].n or 0) + (more > 0 and more or heals[key]) }
      elseif not heals[key] then heals[key] = was[key] end
    end
  end
  if meter.hidden > 0 and meter.players == 0 then return end -- nothing to read yet: what was seen stays
  h.heals, h.top, s.heals = heals, ids[1], nil
  local who = {}
  for guid, u in pairs(out) do
    local p = u.p
    if p.me or s.has[guid] and not p.skip then for _, key in ipairs(u.at) do mine[key] = true end end
    if p.me then healed(p, u.n)
    elseif s.has[guid] then
      s.has[guid] = nil
      if not p.skip then
        healed(p, u.n)
        if fresh ~= true and guid ~= fresh then
          who[#who + 1] = p.name
          if p.online and p.full then
            later(0.4 * #who, "thanks", function() thanks(p, u.n) end)
          end
        end
      end
    end
  end
  h.mine = {}
  for key in pairs(heals) do h.mine[key] = mine[key] end
  for i = #ids, 1, -1 do close(h, ids[i], info[ids[i]], heals, h.mine) end
  deaths(h, s, ids, info, heals)
  bosses(h, ids, info, heals)
  if #who > 0 then
    table.sort(who)
    meter.used = meter.used + #who
    if ns.tools and ns.tools.buzz then ns.tools.buzz("care") end
    say(table.concat(who, ", ") .. (#who == 1 and " used their Healthstone and needs a new one." or " used their Healthstones and need new ones."))
  end
  redraw()
end

-- When in a fight was it used? For others that can't be known: the meter has only totals, and during a fight it's hidden (1.31.0
-- looked every 3 seconds through 12 fights: never readable). Your own is timed by your own cast (diag.timing, the last fights).
local fightNow
local TIMED = 12
local function fightStarts()
  fightNow = M.on() and { t = clock(), at = now(), zone = ask(GetRealZoneText), size = #members } or nil
end
local function fightEnds()
  local f, d = fightNow, type(WarlockSixtyDB) == "table" and WarlockSixtyDB.diag
  fightNow = nil
  if not f or type(d) ~= "table" then return end
  f.secs = math.floor(now() - f.at)
  if not f.own and not f.castHidden then return end
  f.at = nil
  if type(d.timing) ~= "table" then d.timing = {} end
  d.timing[#d.timing + 1] = f
  while #d.timing > TIMED do table.remove(d.timing, 1) end
end
local function castByYou(unit, _, spell)
  local f = fightNow
  if not f or secret(unit) or unit ~= "player" then return end
  if secret(spell) then f.castHidden = (f.castHidden or 0) + 1
  elseif spell and isStoneSpell(spell) then f.own = math.floor(now() - f.at) end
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

-- ---------- the list while you hover over the box ----------
-- Like a tooltip, but WoW's own can't be clicked and goes when you leave the box. This one stays while the cursor is on it.
local tipBox
local ROW, WIDE = 16, 270
local function inside(f) return f and f:IsShown() and f:IsMouseOver() and true or false end
local function lineAt(i)
  local r = tip.rows[i]
  if r then return r end
  r = CreateFrame("Button", nil, tip)
  r:SetSize(WIDE - 12, ROW)
  r.hl = r:CreateTexture(nil, "HIGHLIGHT")
  r.hl:SetAllPoints()
  r.hl:SetColorTexture(1, 1, 1, 0.16)
  r.text = r:CreateFontString(nil, "OVERLAY", "GameFontHighlightSmall")
  r.text:SetPoint("LEFT", 4, 0)
  r.text:SetWidth(WIDE - 20)
  r.text:SetJustifyH("LEFT")
  r:SetScript("OnClick", safe("list click", function(self) if self.act then self.act() end end))
  tip.rows[i] = r
  return r
end

--- box: what it belongs to; st: from M.read.
function M.show(box, st)
  if not tip then
    tip = CreateFrame("Frame", "JBHealthstoneTip", UIParent)
    tip:SetFrameStrata("TOOLTIP")
    tip:SetClampedToScreen(true)
    tip:EnableMouse(true)
    tip.bg = tip:CreateTexture(nil, "BACKGROUND")
    tip.bg:SetAllPoints()
    tip.bg:SetColorTexture(0.05, 0.05, 0.11, 0.95)
    tip.rows = {}
    tip:SetScript("OnUpdate", function(self, dt)
      if inside(tipBox) or inside(self) then self.away = 0; return end
      self.away = (self.away or 0) + (dt or 0)
      if self.away > 0.35 then self:Hide() end
    end)
  end
  local i, y = 0, 6
  local wide = not st.off and #(st.members or {}) > 20 and 2 or 1 -- (a big raid's names go in two columns, to fit the screen)
  local function add(text, r, g, b, act, high, col)
    i = i + 1
    local l = lineAt(i)
    l.text:SetText(text)
    l.text:SetTextColor(r, g, b)
    l.act = act
    l:EnableMouse(act ~= nil)
    l:SetHeight(high or ROW)
    l:ClearAllPoints()
    l:SetPoint("TOPLEFT", 6 + ((col or 1) - 1) * WIDE, -y)
    l:Show()
    if not col or col == wide then y = y + (high or ROW) end
  end
  local h, s = book(), store()
  if st.off then
    add("Healthstone tracker: off for this group", 1, 0.82, 0)
    if (s.n or 0) > 0 then add(("Here: %s healed in %d use%s"):format(commas(s.sum or 0), s.n, s.n == 1 and "" or "s"), 1, 1, 1) end
    add("Click here to turn it back on", 0.35, 1, 0.45, M.back)
  else
    add(("Healthstones (%d/%d)"):format(st.have or 0, st.total or 0), 1, 0.82, 0)
    for k, p in ipairs(st.members or {}) do
      local col = wide > 1 and (k - 1) % wide + 1 or nil
      local who = p.name .. (p.me and " (you)" or "") .. (p.online and "" or " (offline)")
      local act = not p.me and function() M.skip(p.guid) end or nil
      if p.skip then add("  x " .. who .. " skipped", 0.6, 0.6, 0.6, act, nil, col)
      elseif p.has then add("  + " .. who, 0.35, 1, 0.45, act, nil, col)
      else add("  - " .. who .. " needs one", 1, 0.38, 0.38, act, nil, col) end
    end
    if wide > 1 and #st.members % wide > 0 then y = y + ROW end -- (the last line was only half full)
    local left = (st.total or 0) - (st.have or 0)
    if not h.quiet then
      y = y + 4
      add(left > 0 and ("Ready check? Tell the group %d still need%s one"):format(left, left == 1 and "s" or "") or "Ready check? Tell the group everyone has one", 1, 0.62, 0.2, M.hold)
      add("Post the environmental message", 1, 0.62, 0.2, M.planet)
      y = y + 4
    end
    if h.n > 0 then add(("Yours have healed %s in %d use%s"):format(commas(h.sum), h.n, h.n == 1 and "" or "s"), 1, 1, 1) end
    if st.meterOff then add("To notice when someone uses theirs, turn on WoW's Damage Meter: Settings, Advanced Options.", 1, 0.82, 0.2, nil, ROW * 2) end
    add("In your bags: " .. (st.count or 0), 1, 1, 1)
    add((st.count or 0) == 0 and "Click the box to create one" or "Click the box to trade the nearest one you owe", 0.7, 0.9, 1)
    add("Right-click the box: your target used theirs (or has one)", 0.7, 0.9, 1)
    add("Click a name: skip them, or take them back", 0.7, 0.9, 1)
    add("Chat messages: " .. (h.quiet and "off" or "on") .. " (click to switch)", h.quiet and 0.6 or 0.35, h.quiet and 0.6 or 1, h.quiet and 0.6 or 0.45, function()
      h.quiet = not h.quiet or nil
      M.show(box, st)
    end)
    y = y + 6 -- (apart from the rest: it posts)
    add(h.quiet and "Done here: tracker off" or "Done here: say thanks with the totals, tracker off", 1, 0.62, 0.2, M.bye)
  end
  for k = i + 1, #tip.rows do tip.rows[k]:Hide() end
  tip:SetSize(WIDE * wide, y + 6)
  if tipBox ~= box or not tip:IsShown() then
    tipBox = box
    local x, mid = ask(box.GetCenter, box), ask(UIParent.GetCenter, UIParent)
    tip:ClearAllPoints() -- (touching the box, so the cursor can cross over)
    if type(x) == "number" and type(mid) == "number" and x > mid then tip:SetPoint("TOPRIGHT", box, "TOPLEFT", 0, 0)
    else tip:SetPoint("TOPLEFT", box, "TOPRIGHT", 0, 0) end
  end
  tip.away = 0
  tip:Show()
end
--- Still showing: with what's new.
function M.follow(box, st)
  if not tip or not tip:IsShown() then return end
  if st.total or st.off then M.show(box, st) else tip:Hide() end
end

-- ---------- events ----------
local ev = CreateFrame("Frame")
local function checkLeft()
  later(8, "group", function() if not (IsInGroup and IsInGroup()) then forget(); redraw() end end)
end
local handle = {
  GROUP_ROSTER_UPDATE = checkLeft, PLAYER_ENTERING_WORLD = checkLeft,
  GROUP_JOINED = function(_, party) -- another group, perhaps
    if secret(party) or type(party) ~= "string" then return end
    local s = store()
    if s.party and s.party ~= party then s.joined = party end -- (lead() sees whether it really is)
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
    if (giving or trade) and not secret(msg) and msg ~= nil then
      step("WoW: " .. tostring(msg):sub(1, 60))
      -- a request still hangs, perhaps one you made by hand: take it back and ask once more
      local g = giving
      if g and not trade and not g.again and (msg == ERR_ALREADY_TRADING or tostring(msg):lower():find("you are already trading", 1, true)) then
        g.again = true
        hanging = hanging or g.guid
        takeBack()
        later(0.5, "trade", function()
          if giving ~= g or trade then return end
          hanging = g.guid
          step("asked again")
          try("opening the trade", InitiateTrade, g.unit)
        end)
      end
    end
    if secret(msg) or msg == nil or msg ~= ERR_TRADE_TARGET_MAX_COUNT_EXCEEDED or not t or (t.closed and now() - t.closed > 3) then return end
    if t.offered or offered() then
      note.trade = t.name .. " already had one"
      if t.guid and find(t.guid) then set(t.guid, true); say(t.name .. " already has a Healthstone.") end
    end
  end,
  -- The meter can be read once you're out of the fight; it's updated a moment later, and while others still fight.
  PLAYER_REGEN_DISABLED = fightStarts,
  PLAYER_REGEN_ENABLED = function() fightEnds(); lookSoon(2) end,
  DAMAGE_METER_RESET = function() if #fights() == 0 then emptied(book()) end end,
  CHAT_MSG_WHISPER = heard(true), CHAT_MSG_PARTY = heard(), CHAT_MSG_PARTY_LEADER = heard(), CHAT_MSG_RAID = heard(),
  CHAT_MSG_RAID_LEADER = heard(), CHAT_MSG_INSTANCE_CHAT = heard(), CHAT_MSG_INSTANCE_CHAT_LEADER = heard(),
  ENCOUNTER_START = bossStarts,
  ENCOUNTER_END = function(...) bossEnds(...); lookSoon(4) end, -- (you may be out of the fight already)
  CHAT_MSG_WHISPER_INFORM = function(text) if M.on() or answering() then logChat("sent WHISPER arrived", secret(text)) end end,
  -- which of WoW's restrictions went on or off, and where (type 5 is chat, 1 a boss fight, 4 the map)
  ADDON_RESTRICTION_STATE_CHANGED = function(kind, state)
    local d = type(WarlockSixtyDB) == "table" and WarlockSixtyDB.diag
    if type(d) ~= "table" or secret(kind) or secret(state) or kind == 0 then return end
    if type(d.locks) ~= "table" then d.locks = {} end
    d.locks[#d.locks + 1] = { t = clock(), kind = kind, state = state, zone = ask(GetRealZoneText) }
    while #d.locks > 30 do table.remove(d.locks, 1) end
  end,
  DAMAGE_METER_COMBAT_SESSION_UPDATED = function() if not fighting() then lookSoon(3) end end,
}
ev:RegisterEvent("PLAYER_LOGIN")
ev:SetScript("OnEvent", function(_, e, ...)
  if e == "PLAYER_LOGIN" then
    local _, class = UnitClass("player")
    if class == "WARLOCK" then for name in pairs(handle) do pcall(ev.RegisterEvent, ev, name) end end
    if class == "WARLOCK" and ev.RegisterUnitEvent then pcall(ev.RegisterUnitEvent, ev, "UNIT_SPELLCAST_SUCCEEDED", "player") end
    return
  end
  safe(e, e == "UNIT_SPELLCAST_SUCCEEDED" and castByYou or handle[e])(...)
end)

-- for tools/addon-sim.lua
function M.ui() return { members = members, meter = meter, trade = trade, giving = giving, tip = tip, cut = cut } end
