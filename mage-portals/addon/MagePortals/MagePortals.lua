-- Mage Portals: listens to chat, keeps the board up to date, tells you about a match, and sends what
-- you click. The window is in Window.lua.
--
-- You pick cities and press Start. A mage picks what to offer; anybody else, where to go and what to tip.
-- Until then it only remembers what it hears, so the list isn't empty when you start. The mage never names
-- a price: the traveller decides the tip.
--
-- With Auto on (it is, to begin with), Start also lets it act by itself: a mage's matches get an invite and a
-- whisper, and a traveller's best match gets a whisper, one mage at a time. See "by itself" for the limits.
-- With Auto off nothing is sent without your click.
--
-- Two rules it keeps:
--  - It posts in Trade when you press Start (or Post again), never on a timer. WoW wants a click for that.
--  - Nothing polls while you wait. It does something when a chat line may be about a portal, when your group
--    changes, or when you click. (Only the arrows in Arrows.lua run all the time, and only while one is up, and
--    the post button's countdown in Window.lua once a second, until it's done.)

local addon, ns = ...
local B = ns.board
local VERSION = "0.1.3"
ns.VERSION = VERSION

BINDING_HEADER_MAGEPORTALS = "Mage Portals"
BINDING_NAME_MAGEPORTALS_TOGGLE = "Open or close Mage Portals"
BINDING_NAME_MAGEPORTALS_ANSWER = "Answer the alert on screen"

local db, opt
-- trips: where each invited customer is going, by guid.
-- This session only: you wouldn't still want yesterday's portal, or be offering them in your sleep.
-- on: started. picks: the cities chosen. byHand: the mage changed the ones it suggested.
-- asked: when each person was last whispered. pending: invites not answered yet. waiting: the mage asked last.
local S = { on = false, picks = {}, byHand = false, heard = 0, asked = {}, auto = {}, pending = {}, waiting = nil, echo = {}, trips = {} }
ns.S = S

local function say(m) DEFAULT_CHAT_FRAME:AddMessage("|cff69ccf0Mage Portals:|r " .. m) end
ns.say = say

-- WoW: Forever hands addons some values as "secret" (chat inside dungeons and battlegrounds, for one):
-- comparing one throws an error, so anything from the game goes through here first.
local function plain(v)
  if v == nil or (issecretvalue and issecretvalue(v)) then return nil end
  return v
end
local function ask(fn, ...)
  if not fn then return nil end
  local ok, a, b = pcall(fn, ...)
  if ok then return plain(a), plain(b) end
end
ns.plain, ns.ask = plain, ask

-- An error in here is saved (/mp errors shows them) and never reaches the game's own code.
local function safe(where, fn)
  return function(...)
    local ok, err = pcall(fn, ...)
    if not ok and db then
      err = plain(err) and tostring(err):sub(1, 300) or "hidden"
      local e = db.errs[where] or { n = 0 }
      e.n, e.msg, e.v, e.t = e.n + 1, err, VERSION, GetServerTime()
      db.errs[where] = e
      ns.log("ERROR in %s: %s", where, err)
    end
  end
end
ns.safe = safe

local function now() return GetServerTime() end
ns.now = now

-- ---------- you ----------
local MAPS = { [85] = "org", [1454] = "org", [90] = "uc", [1458] = "uc", [88] = "tb", [1456] = "tb" }
function ns.city()
  local zone = ask(GetRealZoneText)
  for id, c in pairs(ns.CITY) do if zone == c.name then return id end end
  return MAPS[ask(C_Map and C_Map.GetBestMapForUnit, "player") or 0]
end

local function knows(spell)
  return ask(IsPlayerSpell, spell) == true or ask(IsSpellKnown, spell) == true
    or ask(C_SpellBook and C_SpellBook.IsSpellKnown, spell) == true
end
function ns.knows(id) return knows(ns.CITY[id].spell) end

--- Are you here to open portals? A mage too low to know one of these is a traveller like anybody else.
function ns.isMage()
  local _, class = ask(UnitClass, "player")
  if class ~= "MAGE" then return false end
  for _, id in ipairs(ns.CITIES) do if ns.knows(id) then return true end end
  return false
end

--- What a mage most likely offers: every portal they know, but to the city they're in.
local function suggest()
  S.byHand, S.picks = false, {}
  if not ns.isMage() then return end
  local city = ns.city()
  for _, id in ipairs(ns.CITIES) do if id ~= city and ns.knows(id) then S.picks[id] = true end end
end
--- The window opened: suggest, unless you've started or chosen already.
function ns.opened() if ns.isMage() and not S.on and not S.byHand then suggest() end end

--- Who gets listed: people who need a portal, for a mage, and else the mages.
function ns.lists() return ns.isMage() and "need" or "sell" end

function ns.canPick(id)
  if id == ns.city() then return false, "You're here" end
  if ns.isMage() and not ns.knows(id) then return false, "Not learned yet" end
  return true
end
function ns.pick(id)
  if not ns.canPick(id) then return end
  if ns.isMage() then S.picks[id], S.byHand = not S.picks[id] or nil, true
  else S.picks = { [id] = true } end
  ns.changed()
end

--- The tip, in copper. False when what's typed can't be read.
function ns.tip()
  if ns.isMage() then return 0 end
  return ns.readTip(opt.tip) or false
end
function ns.setTip(text) opt.tip = text; ns.changed() end
--- A step up or down: 10 silver at a time, 50 from 1 gold up.
function ns.moreTip(up)
  local tip = ns.tip() or 0
  local step = (tip > 10000 or up and tip == 10000) and 5000 or 1000
  tip = math.max(0, math.min(ns.MAX_TIP, tip + (up and step or -step)))
  ns.setTip(tip > 0 and ns.money(tip) or "")
end

function ns.ready() return next(S.picks) ~= nil and ns.tip() ~= false end
--- Start: say so in Trade and Services, and yell it (this is your click, so WoW allows it), and get to work.
function ns.start()
  if not ns.ready() then return end
  S.on = true
  local shape = ns.city() or "no city"
  ns.logRun(("%s in %s%s, to %s%s, auto %s%s"):format(ns.isMage() and "mage" or "traveller", shape, " (" .. tostring(ask(GetRealZoneText)) .. ", map " .. tostring(ask(C_Map and C_Map.GetBestMapForUnit, "player")) .. ")",
    ns.names(S.picks, " + "), ns.isMage() and "" or ", tip " .. ns.money(ns.tip()), opt.auto and "on" or "off", ask(IsInGroup) and ", already in a group" or ""))
  -- Already with friends? Then it doesn't bring strangers in, or ask on their behalf.
  S.noAuto = ask(IsInGroup) and "You're in a group, so I'll only tell you, not invite or whisper by myself." or nil
  S.pending, S.waiting = {}, nil
  ns.tipReset()
  if S.noAuto and opt.auto then say(S.noAuto) end
  ns.post()
  ns.pump()
  ns.changed()
end
function ns.stop()
  if S.on then ns.log("stopped") end
  S.on, S.waiting, S.left = false, nil, nil
  if ns.hideAlert then ns.hideAlert() end
  ns.changed()
end

-- ---------- sending: only ever from a click or a key ----------
local function chatLocked()
  return ask(C_ChatInfo and C_ChatInfo.InChatMessagingLockdown) == true
end
local function send(msg, kind, target)
  if chatLocked() then say("WoW doesn't let addons chat in here. Try again outside."); return false end
  local fn = C_ChatInfo and C_ChatInfo.SendChatMessage or SendChatMessage
  local ok, err = pcall(fn, msg, kind, nil, target)
  if not ok then ns.log("sending refused (%s): %s", kind, tostring(err)) end
  if not ok then say("WoW wouldn't send that. /mp errors has the reason."); safe("send", error)(err); return false end
  return true
end

--- Seconds until this person can be messaged again, or nil.
function ns.wait(l)
  local at = S.asked[l.name]
  local left = at and B.ASKED - (now() - at)
  return left and left > 0 and left or nil
end

function ns.text(l)
  return B.whisper(l, S.picks, ns.city(), ns.tip() or 0)
end

function ns.whisper(l, invited)
  if ns.wait(l) then return end
  local msg = B.whisper(l, S.picks, ns.city(), ns.tip() or 0, invited)
  -- A made-up name can be a real player's, so a demo row never sends anything.
  if l.demo then say("Demo, not sent: " .. ns.text(l)); S.asked[l.name] = now()
  elseif send(msg, "WHISPER", l.name) then S.asked[l.name] = now(); ns.log("whispered %s: %s", ns.who(l.name), msg) end
  ns.changed()
end

function ns.invite(l)
  if l.demo then say("Demo, not sent: an invite to " .. l.name .. "."); l.invited = now(); ns.changed(); return end
  if ask(IsInGroup) and ask(UnitIsGroupLeader, "player") == false then say("Only the group's leader can invite."); return end
  local fn = C_PartyInfo and C_PartyInfo.InviteUnit or InviteUnit
  local ok, err = pcall(fn, l.name)
  ns.log("invited %s%s", ns.who(l.name), ok and "" or ", refused: " .. tostring(err))
  if ok and l.guid then
    -- For the arrow to them: where they're going, and what they offered.
    local to = {}
    for _, id in ipairs(ns.CITIES) do if l.dests[id] then to[#to + 1] = ns.CITY[id].short end end
    S.trips[l.guid] = table.concat(to, "/") .. (l.copper and l.copper > 0 and (", " .. ns.money(l.copper)) or "")
  end
  if ok then l.invited = now(); S.pending[#S.pending + 1] = now() else say("WoW wouldn't send that invite. /mp errors has the reason."); safe("invite", error)(err) end
  ns.changed()
end

-- ---------- by itself ----------
-- Only after Start, with Auto on, and then only:
--  - for a line that plainly asks (or offers), from the last few minutes, by somebody not known to be elsewhere;
--  - once per person in 10 minutes;
--  - a mage: while the party has room (counting invites not answered yet), and you may invite;
--  - a traveller: one mage at a time, the next after 45 seconds without an invite, none once you're in a group;
--  - not in combat, a dungeon or a battleground.
local AGAIN, PATIENCE, UNANSWERED = 10 * 60, 45, 60
local FRESH = { need = 90, sell = 5 * 60 }

local function room()
  if ask(IsInRaid) then return 0 end
  for i = #S.pending, 1, -1 do if now() - S.pending[i] > UNANSWERED then table.remove(S.pending, i) end end
  return 5 - math.max(1, ask(GetNumGroupMembers) or 1) - #S.pending
end

local function actOn(l)
  return l.sure and not l.demo and now() - l.t <= FRESH[l.kind] and B.place(l, ns.city()) ~= "away"
    and not (S.auto[l.name] and now() - S.auto[l.name] < AGAIN) and not ns.wait(l)
end

--- Whoever's next. Called when something changed: a new line, a join, Start, a mage who didn't answer.
function ns.pump()
  if not S.on or not opt.auto or S.noAuto or not ns.city() then return end
  if ask(InCombatLockdown) or ask(IsInInstance) or chatLocked() then return end
  local mage, grouped = ns.isMage(), ask(IsInGroup)
  if mage and grouped and ask(UnitIsGroupLeader, "player") == false then return end
  if not mage and (grouped or (S.waiting and now() - S.waiting < PATIENCE)) then return end
  for _, l in ipairs(B.view(ns.lists(), S.picks, ns.city(), now())) do
    if actOn(l) then
      if mage then
        if room() <= 0 then return end
        S.auto[l.name] = now()
        ns.invite(l)
        if l.invited then ns.whisper(l, true) end
      elseif l.class == nil or l.class == "MAGE" then
        S.auto[l.name], S.waiting = now(), now()
        ns.whisper(l)
        if C_Timer then C_Timer.After(PATIENCE + 1, safe("next", ns.pump)) end
        return
      end
    end
  end
end

local members = 1
local function roster()
  local n = math.max(1, ask(GetNumGroupMembers) or 1)
  for _ = 1, n - members do table.remove(S.pending, 1) end -- they came in
  if n ~= members then ns.log("group: %d, %s leads", n, ask(UnitIsGroupLeader, "player") and "me" or "somebody else") end
  members = n
  ns.pump()
  ns.changed()
end

-- ---------- posting ----------
-- Where your line goes, as { key, name, kind, what the button says }: every city's Trade and Services, and a yell
-- in the city you're in. Not the city's own Trade (TradeLocal, 5): the yell is for the people around you.
local function places()
  local list, out = { GetChannelList() }, {}
  for i = 1, #list, 3 do
    local id, name, off = plain(list[i]), plain(list[i + 1]), plain(list[i + 2])
    local low = type(name) == "string" and name:lower() or ""
    if id and not off and not low:find("local", 1, true) and (low:find("trade", 1, true) or low:find("services", 1, true)) then
      out[#out + 1] = { id, name, "CHANNEL", "Post in " .. id .. " too" }
    end
  end
  if ns.city() then out[#out + 1] = { "yell", "yell", "YELL", "Yell it too" } end
  return out
end

function ns.postText() return B.post(ns.isMage(), S.picks, ns.city(), ns.tip() or 0) end

ns.POST_WAIT = 60
function ns.postWait()
  local left = S.posted and ns.POST_WAIT - (now() - S.posted)
  return left and left > 0 and left or nil
end

local function postIn(list, msg)
  S.posting = true -- so a "blocked" from WoW is known to be about this
  for _, c in ipairs(list) do S.echo[c[1]] = nil; send(msg, c[3], c[3] == "CHANNEL" and c[1] or nil) end
  S.posting = false
end

--- Post your line in all of them. WoW may let one click post only once: when a line came through in one place
--- and not in another, S.left has the ones to go, and the next press sends just those.
function ns.post()
  local msg = ns.postText()
  if not msg then return end
  if S.left then
    local left = S.left
    S.left = nil
    ns.log("posting the rest from a second click")
    postIn(left, msg)
    ns.changed()
    return
  end
  if ns.postWait() then return end
  local list = places()
  if #list == 0 then say("Not posted: Trade chat only works in a city. Go to one, or check that you've joined it."); return end
  S.posted = now()
  local where = {}
  for _, c in ipairs(list) do where[#where + 1] = c[3] == "YELL" and c[2] or c[1] .. " " .. c[2] end
  ns.log("posting in %s: %s", table.concat(where, ", "), msg)
  if list[1][3] == "YELL" then say("Only yelled: you're not in Trade or Services. /join Trade, then post again.") end
  postIn(list, msg)
  if C_Timer then
    C_Timer.After(3, safe("post", function()
      local came, left = false, {}
      for _, c in ipairs(list) do
        if S.echo[c[1]] then came = true else left[#left + 1] = c end
        ns.log("%s: %s", c[3] == "YELL" and "yell" or "channel " .. c[1], S.echo[c[1]] and "came through" or "not seen after 3s")
      end
      if came and #left > 0 and S.on and msg == ns.postText() then S.left = left; ns.changed() end
    end))
  end
  ns.changed()
end

-- ---------- alerts ----------
local lastSound = 0
--- Something new came in. Worth a sound and the box on screen? Only for what you asked to hear about.
function ns.wants(l)
  if not ns.isMage() and ask(IsInGroup) and not S.noAuto then return false end -- you've got your mage
  if not S.on or l.kind ~= ns.lists() or not B.fits(l, S.picks) or ns.wait(l) then return false end
  -- You meet in one of the three cities, so a mage out in the world has nobody to serve.
  local city = ns.city()
  if not city then return not ns.isMage() end
  return B.place(l, city) ~= "away"
end

local function alert(l)
  if ask(IsInInstance) then return end
  if ns.toast then ns.toast(l) end
  local t = now()
  if opt.sound and t - lastSound >= 3 then
    lastSound = t
    if PlaySound then pcall(PlaySound, (SOUNDKIT and SOUNDKIT.TELL_MESSAGE) or 3081, "Master") end
  end
end

-- ---------- listening ----------
local NEAR = { CHAT_MSG_SAY = true, CHAT_MSG_YELL = true }
local CHATS = { "CHAT_MSG_CHANNEL", "CHAT_MSG_SAY", "CHAT_MSG_YELL", "CHAT_MSG_WHISPER" }

-- Said where only your own city hears it? General, and the local Trade channel: its name has the city in it, or
-- it's number 5 (2 is every city's).
local function isLocal(channel, full, index)
  if not channel then return false end
  if channel:find("^General") then return true end
  if not channel:lower():find("trade", 1, true) then return false end
  local city = ns.city()
  return index == 5 or (city ~= nil and type(full) == "string" and full:find(ns.CITY[city].name, 1, true) ~= nil)
end

local function heard(event, text, name, _, full, _, _, _, index, channel, _, _, guid)
  text, name, channel, guid, full, index = plain(text), plain(name), plain(channel), plain(guid), plain(full), plain(index)
  if type(text) ~= "string" or type(name) ~= "string" or name == "" then return end
  if event == "CHAT_MSG_WHISPER" and (S.asked[name] or S.auto[name]) then ns.log("%s whispered back", ns.who(name)) end
  if guid and guid == ask(UnitGUID, "player") then
    local key = event == "CHAT_MSG_YELL" and "yell" or event == "CHAT_MSG_CHANNEL" and index
    if key then S.echo[key] = now() end -- your own post came through there
    return
  end
  local low = text:lower()
  if not ns.mayMatter(low) then return end
  local _, class = ask(GetPlayerInfoByGUID, guid)
  channel = type(channel) == "string" and channel ~= "" and channel or nil
  local near = NEAR[event] or isLocal(channel, full, index)
  local l, new = B.hear(text, { name = name, class = class, guid = guid, near = near, city = near and ns.city() or nil, channel = channel or event:sub(10):lower() }, now())
  if not l then
    -- Public channels only, and without who said it: kept to teach Parse.lua what it missed (/mp missed).
    if event == "CHAT_MSG_CHANNEL" and low:find("port", 1, true) then
      table.insert(db.missed, 1, text:sub(1, 200))
      db.missed[31] = nil
    end
    return
  end
  S.heard = S.heard + 1
  local tell = new and ns.wants(l)
  if tell then
    -- The shape of the name, for when a whisper or an invite doesn't arrive.
    ns.log("match %s in %s (%s%s, %s%s%s): %s", ns.who(name), tostring(l.channel), tostring(class), l.sure and "" or ", unsure", B.place(l, ns.city()),
      name:find("%-") and ", name has a realm" or "", name:find(" ", 1, true) and ", name has a space" or "", event == "CHAT_MSG_WHISPER" and "(a whisper)" or text)
  end
  if tell then ns.pump() end -- first, so the alert can say what was done
  if tell then alert(l) end
  ns.changed()
end
ns.heard = heard

--- Something changed: redraw, if there's a window to redraw.
function ns.changed()
  if ns.redraw then ns.redraw() end
  if ns.aim then ns.aim() end
end

-- ---------- start ----------
local function start()
  MagePortalsDB = type(MagePortalsDB) == "table" and MagePortalsDB or {}
  db = MagePortalsDB
  for _, k in ipairs({ "opt", "missed", "errs" }) do if type(db[k]) ~= "table" then db[k] = {} end end
  opt = db.opt
  if opt.sound == nil then opt.sound = true end
  if opt.auto == nil then opt.auto = true end
  if type(opt.tip) ~= "string" then opt.tip = "20s" end
  ns.opt = opt
  ns.logStart(db)
  S.city = ns.city()
  if ns.startWindow then ns.startWindow() end
end

local ev = CreateFrame("Frame")
ev:RegisterEvent("PLAYER_LOGIN")
ev:SetScript("OnEvent", function(_, event, ...)
  if event == "PLAYER_LOGIN" then
    start()
    for _, e in ipairs(CHATS) do ev:RegisterEvent(e) end
    for _, e in ipairs({ "GROUP_ROSTER_UPDATE", "PLAYER_REGEN_ENABLED", "PARTY_INVITE_REQUEST", "CHAT_MSG_SYSTEM", "UI_ERROR_MESSAGE", "TRADE_SHOW", "TRADE_CLOSED", "TRADE_MONEY_CHANGED", "PLAYER_TRADE_MONEY", "UI_INFO_MESSAGE", "ADDON_ACTION_BLOCKED", "ADDON_ACTION_FORBIDDEN", "PLAYER_LOGOUT" }) do pcall(ev.RegisterEvent, ev, e) end
    ev:RegisterEvent("ZONE_CHANGED_NEW_AREA")
  elseif event == "ZONE_CHANGED_NEW_AREA" then
    safe("zone", function()
      local city = ns.city()
      if not city or city == S.city then ns.changed(); return end
      ns.log("now in %s", city)
      S.city = city
      if ns.isMage() then
        -- Another city, other portals.
        suggest()
        if S.on then
          say("You're in " .. ns.CITY[city].name .. " now, so you're offering " .. ns.names(S.picks, " and ") .. ".")
          if not next(S.picks) then ns.stop() end
        end
      elseif S.picks[city] then
        if S.on then say("You made it to " .. ns.CITY[city].name .. ". Stopped looking.") end
        S.picks = {}
        ns.stop()
      end
      ns.changed()
    end)()
  elseif event == "GROUP_ROSTER_UPDATE" then safe("group", roster)()
  elseif event == "PLAYER_REGEN_ENABLED" then safe("next", ns.pump)()
  elseif event == "PARTY_INVITE_REQUEST" then
    ns.log("an invite came from %s", ns.who(plain((...))))
    -- Somebody's inviting you: give them a minute before asking another mage. Accepting is up to you.
    if S.on and not ns.isMage() then S.waiting = now() + 15 end
  elseif event == "CHAT_MSG_SYSTEM" then
    -- WoW's answer about somebody we contacted: not online, already in a group, declined, joined.
    local text = plain((...))
    if S.on and type(text) == "string" and ns.knownIn(text) then ns.log("WoW says: %s", text) end
  elseif event == "UI_ERROR_MESSAGE" then
    local _, text = ...
    text = plain(text)
    if S.on and type(text) == "string" and ns.trading() then ns.log("red message: %s", text) end
  elseif event == "TRADE_SHOW" then safe("trade", ns.tradeOpened)()
  elseif event == "TRADE_CLOSED" then safe("trade", ns.tradeClosed)()
  elseif event == "TRADE_MONEY_CHANGED" or event == "PLAYER_TRADE_MONEY" then safe("trade", ns.tradeMoney)()
  elseif event == "UI_INFO_MESSAGE" then
    local _, msg = ...
    msg = plain(msg)
    if S.on and type(msg) == "string" and ns.trading() then ns.log("WoW says: %s", msg) end
    if ERR_TRADE_COMPLETE and msg == ERR_TRADE_COMPLETE then safe("trade", ns.tradeDone)() end
  elseif event == "ADDON_ACTION_BLOCKED" or event == "ADDON_ACTION_FORBIDDEN" then
    local who, what = ...
    if plain(who) == addon then ns.log("WoW %s %s%s", event:sub(14), tostring(plain(what)), ns.doing and " while " .. ns.doing or "") end
    if plain(who) ~= addon or ns.tradeBlocked(plain(what)) then return end
    if not S.posting and not S.noAuto then
      S.noAuto = "WoW doesn't let an addon do that by itself, so I'll only tell you. Click to answer."
      say(S.noAuto)
      safe("blocked by WoW", error)(tostring(plain(what)))
    end
  elseif event == "PLAYER_LOGOUT" then
    -- Tells a search that ended by leaving the game from one that WoW crashed in: a crash saves nothing.
    if S.on then ns.log("logged out or reloaded") end
  else safe("chat", heard)(event, ...) end
end)

-- ---------- /mp ----------
local DEMO = {
  { "Zappie", "MAGE", "WTS portals UC / TB 1g, org bank" }, { "Frostina", "MAGE", "selling ports to Undercity and Thunder Bluff 80s each" },
  { "Blinkers", "MAGE", "portals org/tb, in UC by the bank" }, { "Wandalf", "MAGE", "WTS portals, tips welcome" },
  { "Grubnar", "WARRIOR", "LF port to uc from org, paying 1g" }, { "Mooshina", "DRUID", "wtb port org > tb 2g" },
  { "Stabbath", "ROGUE", "any mage port uc?" }, { "Hexxi", "SHAMAN", "in tb need port to org" },
}
local function slash(msg)
  local cmd, rest = (msg or ""):match("^%s*(%S*)%s*(.-)%s*$")
  cmd = cmd:lower()
  if cmd == "" then ns.toggle()
  elseif cmd == "demo" then
    for _, d in ipairs(DEMO) do
      local l = B.hear(d[3], { name = d[1], class = d[2], channel = "demo" }, now())
      if l then l.demo = true end
    end
    if not next(S.picks) then ns.pick(ns.city() == "uc" and "org" or "uc") end
    S.on = true
    ns.changed()
    if not ns.isOpen() then ns.toggle() end
    say("Eight made-up people added. They leave by themselves in a few minutes.")
  elseif cmd == "arrows" then
    rest = rest:lower()
    if rest == "off" or rest == "on" then opt.arrows = rest == "on"; ns.changed(); say("Arrows to your group are " .. rest .. ".")
    elseif rest == "up" or rest == "down" then ns.arrowsMove(rest == "up" and 20 or -20)
    else say(ns.arrowsDemo() and "Practice arrows to made-up people. /mp arrows up or down moves them, /mp arrows again puts them away." or "Practice arrows gone.") end
  elseif cmd == "minimap" then
    opt.icon = not ns.iconShown()
    ns.showIcon()
    say(opt.icon and "Minimap button shown." or "Minimap button hidden. /mp opens the window.")
  elseif cmd == "test" then
    local r = ns.parse(rest, {})
    if not r then say("Not about a portal between Org, UC and TB."); return end
    local to = {}
    for _, id in ipairs(ns.CITIES) do if r.dests[id] then to[#to + 1] = ns.CITY[id].name end end
    say((r.kind == "sell" and "Selling" or "Needs") .. " a portal to " .. (r.any and "any city" or table.concat(to, ", "))
      .. (r.from and (", from " .. ns.CITY[r.from].name) or "") .. (r.copper and (", " .. ns.money(r.copper)) or "") .. ".")
  elseif cmd == "channels" then
    local list = { GetChannelList() }
    for i = 1, #list, 3 do say(tostring(plain(list[i])) .. ": " .. tostring(plain(list[i + 1])) .. (plain(list[i + 2]) and " (off)" or "")) end
  elseif cmd == "missed" then
    say(#db.missed == 0 and "No lines missed." or "Lines with a portal word I didn't count:")
    for i = 1, math.min(10, #db.missed) do say(db.missed[i]) end
  elseif cmd == "errors" then
    if not next(db.errs) then say("No errors saved.") end
    for where, e in pairs(db.errs) do say(("%s x%d (%s): %s"):format(where, e.n, e.v or "?", e.msg or "?")) end
  else
    say("v" .. VERSION .. ". /mp opens the window. /mp demo adds made-up people, /mp arrows shows practice arrows (/mp arrows off for none), /mp test <chat line> shows how a line is read, /mp minimap shows or hides its button, /mp channels, /mp missed, /mp errors.")
  end
end
SLASH_MAGEPORTALS1, SLASH_MAGEPORTALS2 = "/mp", "/mageportals"
SlashCmdList.MAGEPORTALS = safe("slash", slash)

function MagePortals_Toggle() safe("toggle", function() ns.toggle() end)() end
--- For Warlock Sixty's button (game-checks/addon/WarlockSixty/JB.lua): is it looking for somebody?
function MagePortals_Busy() return S.on end
function MagePortals_Answer() safe("answer", function() ns.answer() end)() end
