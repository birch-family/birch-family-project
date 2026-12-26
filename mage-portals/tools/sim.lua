-- Plays Mage Portals through a session against a small, strict fake of WoW, and checks what it does.
-- Needs Lua 5.1. From the mage-portals folder:
--   lua5.1 tools/sim.lua                 run the checks
--   lua5.1 tools/sim.lua layout <view>   print the window as JSON for tools/preview.mjs (buyer-setup, mage-setup, buyer, mage, alert, tip, buyer-arrow, mage-arrows, repost, repost-ready)
-- Every name in here is made up. What the fake can't tell you is whether the real game agrees with it.
local mode, view = arg[1], arg[2]

local function fail(m) io.stderr:write("SIM FAILED: " .. m .. "\n"); os.exit(1) end
local checks = 0
local function check(ok, what) checks = checks + 1; if not ok then fail(what .. "\n" .. debug.traceback()) end end

-- ---------- widgets ----------
-- Strict: only methods WoW's frames, buttons, textures and font strings really have. A typo is an error.
local all = {}
local M = {}
local meta = { __index = function(_, k)
  local m = M[k]
  if m == nil and type(k) == "string" and k:match("^%u") and k ~= "Look" then error("no such widget method: " .. k, 2) end
  return m
end }
local function widget(kind, name, parent)
  local w = setmetatable({ kind = kind, name = name, parent = parent, scripts = {}, points = {}, shown = true, enabled = true, alpha = 1, order = #all }, meta)
  all[#all + 1] = w
  if name then _G[name] = w end
  return w
end
for _, k in ipairs({ "SetFrameStrata", "SetFrameLevel", "SetClampedToScreen", "SetAutoFocus", "SetMaxLetters", "SetFontObject", "SetTextInsets", "ClearFocus", "EnableMouse", "SetMovable", "RegisterForDrag", "StartMoving", "StopMovingOrSizing", "EnableKeyboard", "EnableGamePadButton", "SetTexCoord", "SetSnapToPixelGrid", "SetTexelSnappingBias", "SetDontSavePosition" }) do M[k] = function() end end
function M:SetPropagateKeyboardInput(v) if inCombat then error("protected in combat") end; self.propagate = v end
function M:SetSize(w, h) self.w, self.h = w, h end
function M:SetWidth(w) self.w = w end
function M:SetHeight(h) self.h = h end
function M:GetWidth() return self.w or 140 end
function M:GetCenter() return 0, 0 end
function M:GetEffectiveScale() return 1 end
function M:SetPoint(p, a, b, c, d)
  if type(a) == "table" then self.points[#self.points + 1] = { p, c or 0, d or 0, rel = a, relp = b } else self.points[#self.points + 1] = { p, a or 0, b or 0 } end
end
function M:ClearAllPoints() self.points = {} end
function M:SetAllPoints() self.all = true end
function M:SetScript(s, f) self.scripts[s] = f end
function M:HookScript(s, f)
  local old = self.scripts[s]
  self.scripts[s] = function(...) if old then old(...) end; f(...) end
end
function M:RegisterEvent(e) self.events = self.events or {}; self.events[e] = true end
function M:RegisterForClicks(...) for _, c in ipairs({ ... }) do assert(c:match("^%a+Up$") or c:match("^%a+Down$"), c) end end
function M:Show() if not self.shown then self.shown = true; if self.scripts.OnShow then self.scripts.OnShow(self) end end end
function M:Hide() if self.shown then self.shown = false; if self.scripts.OnHide then self.scripts.OnHide(self) end end end
function M:SetShown(v) if v then self:Show() else self:Hide() end end
function M:IsShown() return self.shown end
function M:SetEnabled(v) self.enabled = v and true or false end
function M:SetAlpha(a) self.alpha = a end
function M:SetText(t) assert(t == nil or type(t) == "string" or type(t) == "number"); self.text = t end
function M:IsTruncated() return false end
function M:IsVisible() local p = self; while p do if not p.shown then return false end; p = p.parent end; return true end
function M:GetHeight() return self.h or 140 end
function M:GetText() return self.text end
function M:SetVertexOffset(i, x, y) assert(i >= 1 and i <= 4 and x == x and y == y); self.off = self.off or {}; self.off[i] = { x, y } end
function M:SetVertexColor(r, g, b, a) assert(r and g and b); self.tint = { r, g, b, a or 1 } end
function M:SetScale(v) assert(v > 0); self.scale = v end
function M:SetFont(file, size, flags) assert(file:match("%.TTF$") and size > 0); self.size = size end
function M:SetDesaturated(v) self.grey = v and true or false end
function M:SetTextColor(r, g, b) assert(r and g and b); self.color = { r, g, b } end
function M:SetColorTexture(r, g, b, a) assert(r and g and b); self.fill = { r, g, b, a or 1 } end
function M:SetTexture(t) assert(t); self.texture = t end
function M:SetHighlightTexture(t) assert(t) end
function M:SetJustifyH(j) self.justify = j end
function M:SetWordWrap(v) self.wrap = v end
function M:CreateTexture(_, layer, _, sub) assert(not sub or (sub >= -8 and sub <= 7), "WoW has no such sublevel"); local w = widget("texture", nil, self); w.layer = layer; return w end
function M:CreateFontString(_, layer, font) local w = widget("text", nil, self); w.layer, w.font = layer, font or "own"; return w end
function CreateFrame(kind, name, parent, template)
  assert(kind == "Frame" or kind == "Button" or kind == "EditBox")
  local w = widget(kind, name, parent)
  w.template = template
  return w
end
GameFontHighlightLarge = {}
UIParent, Minimap = widget("Frame", "UIParent"), widget("Frame", "Minimap")
UIParent.w, UIParent.h = 1280, 800
GameTooltip = { lines = {}, SetOwner = function(s) s.lines = {} end, Show = function() end, Hide = function() end,
  SetText = function(s, t) s.lines = { assert(t) } end, AddLine = function(s, t) s.lines[#s.lines + 1] = assert(t) end }

-- ---------- the game ----------
local T, zone, class, level60, inInst, grouped, leader = 1798000000, "Orgrimmar", "WARLOCK", {}, false, false, false
inCombat = false
local secret = {} -- WoW's hidden values: anything but handing it on is an error
setmetatable(secret, { __index = function() error("used a secret value") end })
function issecretvalue(v) return v == secret end
function GetServerTime() return T end
function GetRealZoneText() return zone end
local party, me, face, deal = {}, { x = 1000, y = -4000, map = 1 }, 0, nil -- party: name, class, guid, x, y, map
local function member(u) if u == "NPC" then return deal and deal.with end; local i = u:match("^party(%d)$"); return i and party[tonumber(i)] end
function UnitGUID(u) if u == "player" then return "Player-me" end; local p = member(u); return p and p.guid end
function UnitClass(u) if u == "player" then return "x", class end; return "x", member(u).class end
function UnitExists(u) return member(u) ~= nil end
function UnitName(u) return member(u).name end
function UnitIsConnected(u) return not member(u).offline end
function UnitPhaseReason(u) return member(u).layer end
function UnitPosition(u) local p = u == "player" and me or member(u); if p.x then return p.x, p.y, 0, p.map or 1 end end
function GetPlayerFacing() return face end
RAID_CLASS_COLORS = { WARRIOR = { r = 0.78, g = 0.61, b = 0.43 }, DRUID = { r = 1, g = 0.49, b = 0.04 }, ROGUE = { r = 1, g = 0.96, b = 0.41 }, SHAMAN = { r = 0, g = 0.44, b = 0.87 }, HUNTER = { r = 0.67, g = 0.83, b = 0.45 } }
ERR_TRADE_COMPLETE = "Trade complete."
function IsPlayerSpell(id) return level60[id] == true end
function InCombatLockdown() return inCombat end
function IsInInstance() return inInst end
function IsInGroup() return grouped end
function UnitIsGroupLeader(u) if u == "player" then return leader end; return member(u).leads == true end
local classes = {}
function GetPlayerInfoByGUID(g) if not g then error("Usage") end; local c = classes[g]; if c then return c:lower(), c end end
-- 2, 4 and 5 are named as in the real game's log (2026-12-24).
local CITY_CHANNELS = { 1, "General", false, 2, "Trade", false, 4, "Services", false, 5, "TradeLocal", false, 6, "LookingForGroup", false }
local channels, members, raid = CITY_CHANNELS, 1, false
function GetNumGroupMembers() return members end
function IsInRaid() return raid end
function GetChannelList() return unpack(channels) end
local clicking, sent, invites, sounds, said = false, {}, {}, 0, {}
local perClick, echo = 99, nil -- how many posts and yells WoW takes from one click; set below: your line coming back
local ns -- the addon
local function byItself(what) -- allowed without a click only after Start, with Auto on
  if not clicking and not (ns.S.on and ns.opt.auto) then fail(what .. " without a click, and not started") end
end
C_ChatInfo = {
  InChatMessagingLockdown = function() return inInst end,
  SendChatMessage = function(msg, kind, _, target)
    assert(type(msg) == "string" and #msg > 0 and #msg <= 255, "bad message")
    assert((target ~= nil) == (kind ~= "YELL"), "target")
    if kind == "CHANNEL" or kind == "YELL" then
      if target == 5 then fail("posted in the city's own Trade") end
      if not clicking then fail("posted or yelled without a click: " .. msg) end
      if clicking == true then clicking = 0 end
      clicking = clicking + 1
      if clicking > perClick then return end -- dropped, without a word
    else byItself("whispered") end
    sent[#sent + 1] = { msg = msg, kind = kind, to = target }
    if kind ~= "WHISPER" then echo(msg, target) end
  end,
}
C_PartyInfo = { InviteUnit = function(n) byItself("invited"); invites[#invites + 1] = n end }
function PlaySound() sounds = sounds + 1 end
DEFAULT_CHAT_FRAME = { AddMessage = function(_, m) said[#said + 1] = m end }
SlashCmdList = {}
local timers, tickers = {}, {}
C_Timer = {
  After = function(s, f) timers[#timers + 1] = { T + s, f } end,
  NewTicker = function(_, f) local t = { f = f, Cancel = function(self) tickers[self] = nil end }; tickers[t] = true; return t end,
}
local function pass(s)
  T = T + s
  for i = #timers, 1, -1 do if timers[i][1] <= T then table.remove(timers, i)[2]() end end
  for t in pairs(tickers) do t.f() end
end
math.atan2 = math.atan2 or math.atan

-- ---------- load it ----------
local evf, fire
local function load()
  ns, timers, tickers = {}, {}, {} -- a login starts from nothing
  local from = #all
  for line in io.lines("addon/MagePortals/MagePortals.toc") do
    local f = line:match("^([%w]+%.lua)%s*$")
    if f then assert(loadfile("addon/MagePortals/" .. f))("MagePortals", ns) end
  end
  for i = from + 1, #all do if all[i].events then evf = all[i] end end
end
function fire(e, ...) if evf.events[e] then evf.scripts.OnEvent(evf, e, ...) end end
-- Trading. opening: "free", or "click" when WoW wants one to open it. Money: the real game refuses it from an addon,
-- clicked or not (2026-12-24), and shows an error, so trying is a failure here.
local gold, opening, opened = 500000, "free", 0
function GetMoney() return gold end
function CheckInteractDistance(u, i) assert(not inCombat and i == 2); local p = member(u); return p.x ~= nil and (p.map or 1) == me.map and math.sqrt((p.x - me.x) ^ 2 + (p.y - me.y) ^ 2) <= 8 end
function GetPlayerTradeMoney() return deal and deal.money or 0 end
function InitiateTrade(u)
  opened = opened + 1
  if opening == "click" and not clicking then fire("ADDON_ACTION_FORBIDDEN", "MagePortals", "UNKNOWN()"); return end
  if member(u).busy then return end
  deal = { with = member(u), money = 0 }; fire("TRADE_SHOW")
end
C_TradeInfo = { SetTradeMoney = function() fail("tried to put money in a trade") end }
SetTradeMoney = C_TradeInfo.SetTradeMoney
local function typed(c) deal.money = c; fire("PLAYER_TRADE_MONEY") end
local function endTrade(paid) deal = nil; fire("TRADE_CLOSED"); if paid then fire("UI_INFO_MESSAGE", 1, ERR_TRADE_COMPLETE) end end
local function frames(s) local f = MagePortalsArrows; for _ = 1, s * 5 do if f and f.shown then f.scripts.OnUpdate(f, 0.2) end end end
local guid = 0
local function chat(event, name, cls, text, channel, index)
  guid = guid + 1
  local g = "Player-" .. guid
  classes[g] = cls
  fire("CHAT_MSG_" .. event, text, name, "", index and (index .. ". " .. channel) or "", "", "", 0, index or 0, channel or "", 0, 0, g)
end
echo = function(msg, index) fire(index and "CHAT_MSG_CHANNEL" or "CHAT_MSG_YELL", msg, "Me", "", "", "", "", 0, index or 0, index and "Trade" or "", 0, 0, "Player-me") end
local function trade(name, cls, text) chat("CHANNEL", name, cls, text, "Trade - City", 2) end
local function townTrade(name, cls, text) chat("CHANNEL", name, cls, text, "Trade (Local) - City", 5) end
local function click(b, which)
  assert(b.shown, "clicked a hidden button"); assert(b.enabled, "clicked a disabled button")
  clicking = true; b.scripts.OnClick(b, which or "LeftButton"); clicking = false
end
local function find(text) -- the visible button with this label
  for i = #all, 1, -1 do
    local w = all[i]
    if w.kind == "Button" and w.label and w.label.text == text then
      local p, seen = w, true
      while p do if not p.shown then seen = false end; p = p.parent end
      if seen then return w end
    end
  end
end
local function rowsShown()
  local out = {}
  for _, w in ipairs(all) do if w.kind == "Frame" and w.said and w.shown and w.l then out[#out + 1] = w end end
  return out
end
local function rowOf(name) for _, r in ipairs(rowsShown()) do if r.l.name == name then return r end end end
local function slash(m) SlashCmdList.MAGEPORTALS(m) end
local function errors() local n = 0; for k, e in pairs(MagePortalsDB.errs) do n = n + 1; print("  error in " .. k .. ": " .. e.msg) end; return n end

-- ---------- layout, for looking at it ----------
local function json(v)
  if type(v) == "table" then
    local o = {}
    if #v > 0 or next(v) == nil then for _, x in ipairs(v) do o[#o + 1] = json(x) end; return "[" .. table.concat(o, ",") .. "]" end
    for k, x in pairs(v) do o[#o + 1] = ("%q:"):format(k) .. json(x) end
    return "{" .. table.concat(o, ",") .. "}"
  elseif type(v) == "string" then return '"' .. v:gsub('[\\"]', "\\%0"):gsub("\n", "\\n") .. '"' end
  return tostring(v)
end
if mode == "layout" then
  local mage = view:find("mage") ~= nil
  class = mage and "MAGE" or "WARLOCK"
  if mage then level60 = { [11418] = true, [11420] = true, [11417] = true } end
  load(); fire("PLAYER_LOGIN")
  clicking = true
  if view:find("arrow") then
    slash("arrows"); face = 0.35; for _ = 1, 30 do MagePortalsArrows.scripts.OnUpdate(MagePortalsArrows, 0.2) end
    if mage then for _ = 1, 90 do MagePortalsArrows.scripts.OnUpdate(MagePortalsArrows, 0.03) end end
  elseif view:find("repost") then ns.pick("uc"); ns.start(); pass(view == "repost-ready" and 60 or 18)
  elseif view == "tip" then ns.box("Interface\\Icons\\INV_Misc_Coin_01", "Type 20s in the trade", "WoW doesn't let an addon put money in.", "Then press Trade. This goes away when it's in.", function() end)
  elseif view == "alert" then ns.pick("uc"); ns.start(); trade("Zappie", "MAGE", "WTS portals UC / TB 1g, org bank")
  else
    slash("")
    if not mage then ns.pick("uc") end
    if not view:find("setup") then
      ns.start(); slash("demo"); T = T + 130
      trade("Pyrelle", "MAGE", "WTS ports to undercity and thunder bluff from orgrimmar 1g50s each, by the mailbox next to the auction house")
      trade("Bankalt", "ROGUE", "WTS port uc 75s"); trade("Longnamington Ironbeard", "PALADIN", "need port to uc pls, will tip")
      trade("Jorgen", "HUNTER", "WTB Portal - From: Orgrimmar - To: Thunder Bluff - Tip: 2g")
      for _, l in ipairs(ns.board.list) do l.demo = nil end
    end
    ns.redraw()
  end
  local ids, out = {}, {}
  for i, w in ipairs(all) do ids[w] = i end
  for i, w in ipairs(all) do
    local p, seen = w, w ~= Minimap and w.name ~= "MagePortalsMinimapButton"
    while p do if not p.shown then seen = false end; p = p.parent end
    if seen then
      local pts = {}
      for _, q in ipairs(w.points) do pts[#pts + 1] = { q[1], q[2], q[3], q.relp or "" } end
      out[#out + 1] = { id = i, parent = w.parent and ids[w.parent] or 0, kind = w.kind, w = w.w or 0, h = w.h or 0, points = pts, all = w.all or false,
        text = w.text and tostring(w.text) or "", font = w.font or "", color = w.color or {}, fill = w.fill or {}, texture = w.texture or "",
        justify = w.justify or "", wrap = w.wrap ~= false, alpha = w.alpha, template = w.template or "", layer = w.layer or "", off = w.off or {}, tint = w.tint or {}, scale = w.scale or 1, size = w.size or 0 }
    end
  end
  print(json(out))
  os.exit(0)
end

-- ---------- a Warlock looking for a portal ----------
load()
fire("CHAT_MSG_CHANNEL", "WTS port uc", "Early") -- nothing listens before login
fire("PLAYER_LOGIN")
check(not ns.isOpen() and MagePortalsWindow == nil, "nothing is built at login")
trade("Oldie", "MAGE", "WTS portals UC / TB 1g")
check(ns.opt.tip == "20s", "20 silver unless you say otherwise")
check(#ns.board.list == 1 and sounds == 0 and #sent == 0, "before Start it remembers, and does nothing else")
slash("")
local ui = MagePortalsTip
check(ns.isOpen() and find("Start") and not find("Start").enabled, "nothing to start until a city is picked")
check(find("Orgrimmar") and not find("Orgrimmar").enabled and find("Undercity").enabled, "you can't pick the city you're in")
click(find("Thunder Bluff")); click(find("Undercity"))
check(ns.S.picks.uc and not ns.S.picks.tb, "a traveller goes to one city")

-- the tip
local function type_(t) ui = MagePortalsTip; ui.text = t; ui.scripts.OnTextChanged(ui, true) end
for text, copper in pairs({ ["2g"] = 20000, ["1.5g"] = 15000, ["20s"] = 2000, ["1g 50s"] = 15000, ["1g50"] = 15000, ["75s"] = 7500, ["2 gold"] = 20000, [""] = 0, [".5g"] = 5000 }) do
  type_(text); check(ns.tip() == copper, "tip " .. text .. " read as " .. tostring(ns.tip()))
end
for _, text in ipairs({ "abc", "20", "500g", "1g2g", "-1s" }) do type_(text); check(ns.tip() == false and not find("Start").enabled, "a tip of " .. text .. " can't start") end
type_("1g"); click(find("+")); check(ui.text == "1g 50s", "+ adds 50 silver"); click(find("-")); check(ns.opt.tip == "1g", "- takes it off")
click(find("-")); check(ui.text == "90s", "under a gold it goes by 10 silver")
for _ = 1, 12 do click(find("-")) end
check(ns.tip() == 0, "never below nothing"); type_("1g")

-- Start: posts in Trade and Services, yells, and asks the mage it already heard
click(find("Start"))
local line = "WTB Portal - From: Orgrimmar - To: Undercity - Tip: 1g"
check(sent[1].msg == line and sent[1].to == 2 and sent[2].msg == line and sent[2].to == 4 and sent[3].msg == line and sent[3].kind == "YELL", "the same line in 2 and 4, and yelled: " .. sent[1].msg)
table.remove(sent, 1) -- (the counts below: two posts, then the whispers)
check(#sent == 3 and sent[3].to == "Oldie" and sent[3].msg == "Hi! Could I get a portal to Undercity, please? I'm in Orgrimmar. I'll tip 1g.", sent[3] and sent[3].msg or "asked nobody")
check(find("Posted (60s)") and not find("Posted (60s)").enabled, "then posting rests a minute")
pass(4); check(find("Post again") == nil and not ns.S.left, "all came through: nothing left to post")
check(rowOf("Oldie").where.text == "Probably Org" and rowOf("Oldie").whisper.label.text == "Sent", "it says where they are, and that they were asked")

-- one mage at a time
trade("Second", "MAGE", "WTS port uc 2g"); trade("Third", "MAGE", "selling ports uc")
check(#sent == 3 and sounds == 1, "a second mage is an alert, not a second whisper")
pass(46); check(#sent == 4, "no answer in 45 seconds: the next one")
local asked = sent[4].to
pass(47); check(#sent == 5 and sent[5].to ~= asked and sent[5].to ~= "Oldie", "and the next, never the same one")
pass(200); check(#sent == 5, "then it stops: nobody is asked twice in 10 minutes")
pass(61); trade("Alt", "ROGUE", "WTS port uc"); check(#sent == 5 and rowOf("Alt").name.text:find("not a mage", 1, true), "a seller who isn't a mage is listed with a warning, never asked by itself")
click(rowOf("Alt").whisper); check(sent[6].to == "Alt", "but you can")
trade("Inuc", "MAGE", "portals org/tb, in UC by the bank"); check(rowOf("Inuc") == nil, "a mage in UC can't take you to UC")
trade("Inthunder", "MAGE", "WTS port to UC from thunder bluff"); check(#sent == 6 and rowOf("Inthunder").alpha < 1, "a mage in another city: faded, not asked")
trade("Buyer", "WARRIOR", "wtb port uc 5g"); check(rowOf("Buyer") == nil, "other people looking aren't mages")
grouped, members = true, 2; fire("GROUP_ROSTER_UPDATE"); trade("Late", "MAGE", "WTS port uc"); check(#sent == 6, "in a group: no more asking")
grouped, members = false, 1; fire("GROUP_ROSTER_UPDATE"); check(#sent == 7 and sent[7].to == "Late", "left it without a portal: goes on")

-- the box, with the window closed
click(find("Stop")); click(find("Start")); slash(""); T = T + 5
check(MagePortalsAlert == nil, "no box was ever needed while the window was open")
ns.S.waiting = ns.now(); trade("Boxed", "MAGE", "WTS ports UC / TB")
check(MagePortalsAlert.shown and MagePortalsAlert.head.text == "Portal to Undercity", "window closed: a box")
clicking = true; MagePortals_Answer(); clicking = false
check(sent[#sent].to == "Boxed" and not MagePortalsAlert.shown, "the answer key whispers them, and the box goes")
pass(5); trade("Quick", "MAGE", "WTS port uc"); T = T + 6; trade("Later", "MAGE", "WTS port uc")
pass(7); check(MagePortalsAlert.shown, "a newer alert keeps its own 12 seconds"); pass(6); check(not MagePortalsAlert.shown, "then goes")

-- arriving
zone = "Undercity"; fire("ZONE_CHANGED_NEW_AREA")
check(not ns.S.on and next(ns.S.picks) == nil and said[#said]:find("You made it", 1, true), "arriving stops it")
zone = "Tanaris"; channels = { 1, "General - Tanaris", false }; fire("ZONE_CHANGED_NEW_AREA"); pass(61)
local n = #sent
slash(""); click(find("Orgrimmar")); click(find("Start"))
check(#sent == n and ns.S.on and said[#said]:find("only works in a city", 1, true), "no Trade out in the world: it says so")
click(find("Change")); check(find("Start"), "Change goes back to the first screen")
zone, channels = "Orgrimmar", CITY_CHANNELS; fire("ZONE_CHANGED_NEW_AREA")

-- WoW taking only one post from a click
perClick = 1; pass(11 * 60); n = #sent
click(find("Undercity")); click(find("Start")); check(#sent == n + 1 and sent[#sent].to == 2, "only the first went out")
perClick = 2; pass(4); check(find("Post in 4 too"), "it noticed"); click(find("Post in 4 too"))
check(#sent == n + 3 and sent[#sent - 1].to == 4 and sent[#sent].kind == "YELL" and sent[#sent].msg == line, "and the next press sends just the others")
pass(4); check(not ns.S.left and find("Posted (52s)"), "done"); perClick = 99

-- hidden values, dungeons, combat, junk
fire("CHAT_MSG_CHANNEL", secret, secret, "", secret, "", "", 0, secret, secret, 0, 0, secret)
fire("CHAT_MSG_CHANNEL", "WTS port uc", "Noguid", "", "", "", "", 0, 0, "Trade - City", 0, 0, nil)
check(rowOf("Noguid"), "a line without a sender id still counts")
for _, l in ipairs(ns.board.list) do check(l.name ~= "Me", "your own lines don't count") end
pass(50); local was = sounds; n = #sent
inInst = true; trade("Dungeoneer", "MAGE", "WTS port uc"); check(sounds == was and #sent == n, "nothing in a dungeon")
clicking = true; ns.whisper(rowOf("Dungeoneer").l); clicking = false
check(#sent == n and said[#said]:find("doesn't let addons chat", 1, true), "and it says why it can't whisper there")
inInst = false; inCombat = true; trade("Fighter", "MAGE", "WTS port uc"); check(#sent == n, "nothing by itself in combat")
inCombat = false; fire("PLAYER_REGEN_ENABLED"); check(#sent == n + 1, "it goes on after")
trade("Someone", "WARRIOR", "LF port to stormwind"); check(MagePortalsDB.missed[1] == "LF port to stormwind", "a line it couldn't use is kept to learn from")
chat("WHISPER", "Friend", "ROGUE", "the server port is weird"); check(MagePortalsDB.missed[1] == "LF port to stormwind", "but never a whisper")
townTrade("Local", "MAGE", "WTS port uc"); check(rowOf("Local").where.text == "In Org with you", "said in 5: they're in your city")

-- Auto off
click(find("Stop")); click(find("Auto: on")); click(find("Start")); pass(120); n, was = #sent, sounds
trade("Quiet", "MAGE", "WTS port uc"); fire("GROUP_ROSTER_UPDATE"); check(#sent == n and sounds == was + 1, "Auto off: it only tells you")
click(find("Stop")); click(find("Auto: off"))

-- a demo never talks to anybody
slash("demo"); n = #sent; pass(1)
clicking = true
for _, l in ipairs(ns.board.list) do if l.demo then ns.whisper(l); ns.invite(l) end end
clicking = false
check(#sent == n and #invites == 0, "demo rows send nothing when clicked")
pass(121); slash("demo"); for _ = 1, 5 do pass(50); ns.pump() end -- the clicks have worn off, everybody else has been asked
for i = n + 1, #sent do check(not ({ Zappie = 1, Frostina = 1, Blinkers = 1, Wandalf = 1 })[sent[i].to], "or by itself: " .. sent[i].to) end

-- lots of people: pages
for i = 1, 30 do trade("Mage" .. i, "MAGE", "WTS port uc 1g") end
check(#rowsShown() == 8 and find("More").enabled and not find("Back").enabled, "eight a page")
click(find("More")); check(#rowsShown() == 8 and find("Back").enabled, "and more behind them")
for i = 1, 200 do trade("Crowd" .. i, "MAGE", "WTS port uc 1g") end
check(#ns.board.list <= 60, "it never keeps more than 60")
MagePortalsWindow.scripts.OnKeyDown(MagePortalsWindow, "W"); check(ns.isOpen() and MagePortalsWindow.propagate == true, "walking keys still work")
MagePortalsWindow.scripts.OnGamePadButtonDown(MagePortalsWindow, "PAD2"); check(not ns.isOpen() and next(tickers) == nil, "B closes it, and its timer stops")
slash("test LF port to uc from org, paying 1g"); check(said[#said]:find("Needs a portal to Undercity, from Orgrimmar, 1g", 1, true), said[#said])
slash("channels"); check(said[#said - 1]:find("5: TradeLocal", 1, true), said[#said])
slash("missed"); slash("errors"); slash("help")
check(errors() == 0, "no errors for the Warlock")
local saved = MagePortalsDB

-- ---------- a mage ----------
class, level60 = "MAGE", {}
load(); fire("PLAYER_LOGIN")
check(MagePortalsDB == saved and not ns.S.on and not ns.isMage(), "settings stay, the search doesn't. A mage who knows no portals is a traveller")
level60 = { [11417] = true, [11418] = true } -- too low for Thunder Bluff
inCombat = true; slash(""); check(not ns.isOpen() and said[#said]:find("after the fight", 1, true), "waits for combat to end")
inCombat = false; sounds, sent, invites = 0, {}, {}
slash("")
check(ns.S.picks.uc and not ns.S.picks.org and not ns.S.picks.tb and not find("Thunder Bluff").enabled, "suggests what they know, less the city they're in")
check(MagePortalsTip.parent.shown == false, "and there's no tip to fill in")
level60[11420] = true; slash(""); slash("")
check(ns.S.picks.uc and ns.S.picks.tb, "in Org: UC and TB")
trade("Early", "WARRIOR", "LF port to uc from org, paying 1g")
check(#invites == 0 and #sent == 0, "nobody is invited before Start")
fire("GROUP_ROSTER_UPDATE"); fire("PLAYER_REGEN_ENABLED"); ns.pump()
check(#invites == 0 and #sent == 0, "whatever else happens")
click(find("Start"))
local ad = "WTS Portal - From: Orgrimmar - To: Undercity, Thunder Bluff - Tips welcome"
check(sent[1].msg == ad and sent[1].to == 2 and sent[2].msg == ad and sent[2].to == 4 and sent[3].msg == ad and sent[3].kind == "YELL", sent[1].msg)
table.remove(sent, 1)
check(invites[1] == "Early" and sent[3].to == "Early" and sent[3].msg == "Hi! I can open a portal to Undercity. I'm in Orgrimmar. Invite sent!", sent[3] and sent[3].msg or "no whisper")
townTrade("Two", "DRUID", "wtb port tb"); trade("Three", "ROGUE", "any mage port uc?"); trade("Four", "HUNTER", "WTB org > uc")
check(#invites == 4, "invites until the party is full, counting unanswered ones")
trade("Five", "PRIEST", "wtb port uc"); check(#invites == 4 and rowOf("Five"), "then it only lists them")
trade("Two", "DRUID", "wtb port uc"); check(#invites == 4, "one invite each")
grouped, leader, members = true, true, 3; fire("GROUP_ROSTER_UPDATE"); check(#invites == 4, "two came in, two still to answer")
pass(61); fire("GROUP_ROSTER_UPDATE"); check(#invites == 5 and invites[5] == "Five", "those two never answered: room again")
trade("Away", "ROGUE", "in uc need port to tb"); trade("Vague", "ROGUE", "can someone port me"); trade("Toorg", "ROGUE", "wtb port org")
check(#invites == 5, "not somebody in another city, or going elsewhere, or unclear")
leader = false; trade("Six", "ROGUE", "wtb port uc"); check(#invites == 5, "not when somebody else leads")
click(rowOf("Six").invite); check(#invites == 5 and said[#said]:find("Only the group's leader", 1, true), "and a click says why")
leader, raid = true, true; trade("Seven", "ROGUE", "wtb port uc"); check(#invites == 5, "never into a raid"); raid = false
pass(5); trade("Offer", "MAGE", "WTS port uc"); check(rowOf("Offer") == nil, "other mages aren't customers")

-- moving to another city
pass(200); grouped, members = false, 1; fire("GROUP_ROSTER_UPDATE")
zone = "Undercity"; fire("ZONE_CHANGED_NEW_AREA")
check(ns.S.on and ns.S.picks.org and ns.S.picks.tb and not ns.S.picks.uc and said[#said]:find("offering Orgrimmar and Thunder Bluff", 1, true), "in UC now: offers Org and TB")
zone = "Tirisfal Glades"; fire("ZONE_CHANGED_NEW_AREA"); n = #invites
trade("Far", "ROGUE", "wtb port org"); check(#invites == n, "out of town: nobody to serve")
zone = "Orgrimmar"; fire("ZONE_CHANGED_NEW_AREA")
click(find("Stop")); click(find("Thunder Bluff")); slash(""); slash("")
check(not ns.S.picks.tb and ns.S.picks.uc, "a choice made by hand stays")

-- already in a group when starting: friends shouldn't get strangers
grouped, members = true, 3; n = #invites; pass(61); click(find("Start"))
trade("Stranger", "ROGUE", "wtb port uc"); check(#invites == n and said[#said]:find("in a group", 1, true), "in a group already: it only tells you")
grouped, members = false, 1; click(find("Stop")); pass(61); click(find("Start"))

-- WoW refusing
fire("ADDON_ACTION_BLOCKED", "MagePortals", "InviteUnit()"); n = #invites; trade("Refused", "ROGUE", "wtb port uc")
check(#invites == n and said[#said]:find("only tell you", 1, true), "if WoW blocks it, it stops trying and says so")
check(MagePortalsDB.errs["blocked by WoW"], "and keeps the reason"); MagePortalsDB.errs["blocked by WoW"] = nil
MagePortalsMinimapButton.scripts.OnClick(MagePortalsMinimapButton); check(not ns.isOpen(), "the minimap button closes it")
MagePortalsMinimapButton.scripts.OnEnter(MagePortalsMinimapButton)
check(errors() == 0, "no errors for the mage")

-- ---------- finding each other ----------
zone, class, level60 = "Orgrimmar", "WARLOCK", {}
load(); fire("PLAYER_LOGIN"); pass(3600)
local function arrows() local out = {}; for _, w in ipairs(all) do if w.arrow and w.shown and MagePortalsArrows.shown and w.parent == MagePortalsArrows then out[#out + 1] = w end end; return out end
local function angle(i) return math.floor(math.deg(arrows()[i].arrow.angle) + 0.5) end
slash(""); click(find("Undercity")); type_("20s"); ns.opt.auto = true; click(find("Start"))
check(MagePortalsArrows == nil or not MagePortalsArrows.shown, "no arrow without a group")
local zap = { name = "Zappie", class = "MAGE", guid = "m1", x = 1100, y = -4000, leads = true }
party = { { name = "Other", class = "ROGUE", guid = "r1", x = 1000, y = -4000 }, { name = "Lowbie", class = "MAGE", guid = "m2", x = 900, y = -4000 }, zap }
grouped, leader, members = true, false, 4; fire("GROUP_ROSTER_UPDATE"); frames(1)
check(#arrows() == 1 and arrows()[1].name.text == "Zappie" and arrows()[1].how.text == "100 yd", "a traveller: one arrow, to the mage who leads")
check(arrows()[1].arrow.color[3] > 0.9 and angle(1) == 0, "mage blue, straight ahead")
face = math.pi / 2; frames(0.2); check(angle(1) == -90, "you turn left: it's on your right"); face = 0
zap.x, zap.y = 1000, -3950; frames(0.2); check(angle(1) == 90 and arrows()[1].how.text == "50 yd", "they're west of you: left")
zap.layer = 1; frames(0.2); check(arrows()[1].how.text:find("another layer", 1, true), "on another layer: it says so"); zap.layer = nil
zap.map, zap.x = 0, 1500; frames(0.2); check(arrows()[1].how.text == "somewhere else", "in another part of the world"); zap.map = 1
zap.x = nil; frames(0.2); check(not arrows()[1].arrow.shown and arrows()[1].how.text:find("doesn't say", 1, true), "place unknown: no arrow, and it says so")
zap.x = secret; frames(0.2); check(errors() == 0, "nor when WoW hides it")
deal = nil; check(opened == 0, "no trade from afar")

-- ---------- the tip ----------
pass(5); zap.x, zap.y = 1004, -4000; frames(0.4); check(opened == 0, "not while running past")
frames(0.6); check(opened == 1 and deal, "there: the trade opens")
check(MagePortalsAlert.shown and MagePortalsAlert.head.text == "Type 20s in the trade", "and it says what to type: " .. tostring(MagePortalsAlert.head.text))
pass(30); check(MagePortalsAlert.shown, "for as long as the trade is open"); typed(200); check(MagePortalsAlert.shown, "also halfway through typing")
typed(2000); check(not MagePortalsAlert.shown, "it's in: the box goes")
check(arrows()[1].how.text == "Right here", "and you're there")
pass(1); check(said[#said]:find("20s is in the trade. Press Trade", 1, true), said[#said])
endTrade(true); pass(2); frames(2); check(opened == 1 and said[#said]:find("Tipped Zappie", 1, true), "paid once, and that's it")
pass(10); check(not (MagePortalsAlert and MagePortalsAlert.shown), "no more boxes about it")
local function again() click(find("Stop")); pass(61); click(find("Start")); ns.S.noAuto = nil; opened, deal = 0, nil; fire("GROUP_ROSTER_UPDATE") end
again(); zap.busy = true; frames(1); check(opened == 1 and not deal, "the mage is busy")
pass(6); check(MagePortalsAlert.shown and MagePortalsAlert.head.text == "Tip Zappie 20s", "a box to try again"); frames(5); check(opened == 1, "never again by itself")
zap.busy = nil; clicking = true; MagePortals_Answer(); clicking = false; check(opened == 2 and deal, "the answer key does")
endTrade(false); pass(2); check(MagePortalsAlert.shown and MagePortalsAlert.sub.text == "The trade was closed.", "called off: a box, not another trade")
again(); frames(1); click(MagePortalsAlert); check(deal and not MagePortalsAlert.shown, "a click only puts the box away"); endTrade(true)
again(); frames(1); endTrade(false); check(not MagePortalsAlert.shown, "the trade closed: nothing to type")
again(); frames(1); typed(3000); check(not MagePortalsAlert.shown, "more than you said is fine too"); endTrade(true)
again(); opening = "click"; frames(1); check(not deal and MagePortalsAlert.shown, "WoW wants a click to open it"); click(MagePortalsAlert); check(deal, "one click opens it"); endTrade(true); opening = "free"
check(not ns.S.noAuto, "and that doesn't stop the rest")
again(); deal = { with = party[1], money = 0 }; fire("TRADE_SHOW"); check(deal.money == 0, "a trade with anybody else gets nothing"); endTrade(false)
deal = { with = zap, money = 5000 }; frames(0.2); fire("TRADE_SHOW"); check(deal.money == 5000, "what you typed yourself stays"); endTrade(true)
again(); gold = 500; frames(1); check(opened == 0 and said[#said]:find("don't have", 1, true), "not enough money: it says so"); gold = 500000
again(); type_("20s"); ns.setTip(""); frames(2); check(opened == 0, "no tip, no trade"); ns.setTip("20s")
again(); ns.opt.auto = false; frames(1); check(opened == 0 and MagePortalsAlert.shown, "Auto off: a box to click"); ns.opt.auto = true
again(); inCombat = true; frames(2); check(opened == 0, "not in combat"); inCombat = false; frames(1); check(opened == 1, "after it"); endTrade(true)
again(); slash("arrows off"); frames(1); check(#arrows() == 0 and opened == 1, "arrows off: the tip still works"); endTrade(true); slash("arrows on")
MagePortalsDB.errs["blocked by WoW"] = nil
check(errors() == 0, "no errors")
zone = "Undercity"; fire("ZONE_CHANGED_NEW_AREA"); check(not MagePortalsArrows.shown, "through the portal: the arrow goes"); zone = "Orgrimmar"; fire("ZONE_CHANGED_NEW_AREA")

-- a mage's customers
grouped, members, party = false, 1, {}; class, level60 = "MAGE", { [11417] = true, [11418] = true, [11420] = true }
load(); fire("PLAYER_LOGIN"); pass(3600); slash(""); click(find("Start")); opened = 0
deal = nil
townTrade("Grub", "WARRIOR", "wtb port uc 1g"); local g1 = "Player-" .. guid
party = { { name = "Grub", class = "WARRIOR", guid = g1, x = 1100, y = -4000 }, { name = "Moo", class = "DRUID", guid = "c2", x = 1000, y = -4060 },
  { name = "Stab", class = "ROGUE", guid = "c3", x = 1003, y = -4000 }, { name = "Hex", class = "SHAMAN", guid = "c4", x = 960, y = -4000 } }
grouped, leader, members = true, true, 5; fire("GROUP_ROSTER_UPDATE"); frames(1)
check(#arrows() == 4, "a mage: one arrow each")
local at = {}; for i, a in ipairs(arrows()) do at[i] = a.points[1][3] end
check(at[1] == 0 and at[2] == 50 and at[4] == 150, "stacked above each other")
check(arrows()[1].name.text == "Grub  |cffffd100UC, 1g|r", "with where they're going and the tip: " .. arrows()[1].name.text)
check(arrows()[1].arrow.color[1] == 0.78 and arrows()[2].arrow.color[2] == 0.49, "in their class colors")
check(angle(1) == 0 and angle(2) == -90 and math.abs(angle(4)) == 180 and arrows()[3].how.text == "Here", "each its own way")
for _ = 1, 15 do party[1].x = party[1].x - 1.4 * 1; frames(0.2) end
check(arrows()[1].how.text:find("yd, getting closer", 1, true), arrows()[1].how.text)
frames(6); check(arrows()[2].how.text == "60 yd, not getting closer", arrows()[2].how.text)
frames(15); check(arrows()[2].how.text == "60 yd, needs help finding you", arrows()[2].how.text)
for _ = 1, 20 do party[2].y = party[2].y + 1.4; frames(0.2) end; check(arrows()[2].how.text:find("getting closer", 1, true) and not arrows()[2].how.text:find("not", 1, true), "found the way after all")
for _ = 1, 20 do me.x = me.x + 1.4; frames(0.2) end; frames(2); check(arrows()[4].how.text:find("not getting closer", 1, true) or arrows()[4].how.text:find("needs help", 1, true), "you walking isn't them walking"); me.x = 1000
party[3].x, party[3].y = 1003, -4000; frames(0.2); party[3].map = 0; frames(0.2); check(#arrows() == 3 and arrows()[3].name.text == "Hex", "took the portal: off the list, the rest move down")
party[4].x = 9000; frames(0.2); check(#arrows() == 3 and arrows()[3].how.text == "somewhere else", "never got here: still listed")
party[2].offline = true; frames(0.2); check(arrows()[2].how.text == "offline", "offline")
check(opened == 0, "a mage never opens a trade")
grouped, members, party = false, 1, {}; fire("GROUP_ROSTER_UPDATE"); check(not MagePortalsArrows.shown, "group gone: arrows gone, and nothing runs")
slash("arrows"); frames(1); check(#arrows() == 4, "practice arrows"); frames(30); check(arrows()[1].how.text == "Here", "one walks up to you"); slash("arrows up"); slash("arrows"); check(not MagePortalsArrows.shown, "and away")
check(errors() == 0, "no errors from the arrows")

-- ---------- the log ----------
do
  zone, class, level60, grouped, members, party = "Orgrimmar", "WARLOCK", {}, false, 1, {}
  MagePortalsDB.log, MagePortalsDB.missed = nil, {}
  load(); fire("PLAYER_LOGIN"); pass(3600); slash(""); click(find("Undercity")); type_("20s"); perClick = 1; click(find("Start")); pass(4); perClick = 99
  trade("Zapzap Zapson", "MAGE", "WTS portals UC / TB, whisper Zapzap Zapson"); local z = "Player-" .. guid
  chat("WHISPER", "Zapzap Zapson", "MAGE", "sure my secret spot is the port tower")
  fire("CHAT_MSG_SYSTEM", "Zapzap Zapson is already in a group."); fire("CHAT_MSG_SYSTEM", "Somebody Else has come online.")
  fire("PARTY_INVITE_REQUEST", "Zapzap Zapson")
  party = { { name = "Zapzap Zapson", class = "MAGE", guid = z, x = 1100, y = -3950, leads = true } }; grouped, leader, members = true, false, 2; fire("GROUP_ROSTER_UPDATE"); frames(1)
  party[1].x, party[1].y = 1004, -4000; frames(2); pass(1); typed(2000); pass(1); endTrade(true); pass(2)
  zone = "Undercity"; fire("ZONE_CHANGED_NEW_AREA")
  local r = MagePortals_Report()
  if os.getenv("SHOWLOG") then print(r) end
  for _, want in ipairs({ "traveller in org", "tip 20s", "posting in 2 Trade, 4 Services, yell: WTB", "channel 2: came through", "yell: not seen after 3s", "match #1 in Trade - City (MAGE, here",
    "name has a space): WTS portals UC / TB, whisper #1", "whispered #1: Hi! Could I get", "#1 whispered back", "WoW says: #1 is already in a group.", "an invite came from #1", "group: 2, somebody else leads",
    "arrow to #1 (MAGE): 112 yd; from world; me 1000, -4000; they're 100 N, 50 W; facing 0; arrow 27 left", "asking to trade at 4.0 yd (CheckInteractDistance: true)", "partner id is the mage",
    "tip 20s, in the trade: 20s", "trade complete", "now in uc", "cut short: nothing" }) do check(r:find(want, 1, true), "the log is missing: " .. want .. "\n" .. r) end
  for _, never in ipairs({ "Zapzap", "Zapson", "secret spot", "Somebody Else" }) do check(not r:find(never, 1, true), "the log gave away: " .. never) end
  grouped, members, party, zone = false, 1, {}, "Orgrimmar"; fire("GROUP_ROSTER_UPDATE"); fire("ZONE_CHANGED_NEW_AREA")
  for i = 1, 9 do click(find("Undercity")); click(find("Start")); for k = 1, 90 do trade("P" .. i .. "x" .. k, "MAGE", "WTS port uc 1g " .. ("x"):rep(150)) end; pass(700); click(find("Stop")) end
  r = MagePortals_Report()
  check(#r <= 8010 and #MagePortalsDB.log <= 6 and #MagePortalsDB.log[1] <= 70, "it stays small: " .. #r)
  local kept = string.format; string.format = function() error("broken") end; ns.log("x %d", 1); trade("Still", "MAGE", "WTS port uc"); string.format = kept
  check(rowOf("Still") or #ns.board.list > 0, "a broken log breaks nothing else")
  MagePortalsDB.errs = {}
  class, level60 = "MAGE", { [11417] = true, [11418] = true, [11420] = true }
end

-- ---------- the log says exactly what WoW refused ----------
do
  zone, class, level60 = "Orgrimmar", "WARLOCK", {}
  MagePortalsDB.log = nil; load(); fire("PLAYER_LOGIN"); pass(3600); if not ns.isOpen() then slash("") end
  click(find("Undercity")); type_("20s"); click(find("Start"))
  party = { { name = "Zapzap", class = "MAGE", guid = "m9", x = 1004, y = -4000, leads = true } }; grouped, leader, members = true, false, 2
  opening, deal = "click", nil; fire("GROUP_ROSTER_UPDATE"); frames(1); check(not ns.S.noAuto, "refused about the trade: whispering goes on"); click(MagePortalsAlert); endTrade(false); fire("UI_INFO_MESSAGE", 2, "Trade cancelled."); pass(2)
  fire("PLAYER_LOGOUT")
  local r = MagePortals_Report()
  if os.getenv("SHOWLOG") then print(r) end
  for _, want in ipairs({ "WoW FORBIDDEN UNKNOWN() while opening the trade", "trade closed 0s after it opened", "WoW says: Trade cancelled.", "logged out or reloaded" }) do
    check(r:find(want, 1, true), "the log is missing: " .. want .. "\n" .. r)
  end
  click(find("Stop")); slash(""); MagePortalsDB.errs = {}; opening, deal = "free", nil
  grouped, members, party = false, 1, {}; fire("GROUP_ROSTER_UPDATE")
end

-- ---------- yelling ----------
do
  load(); fire("PLAYER_LOGIN"); pass(3600); slash(""); click(find("Undercity")); type_("20s"); perClick = 2
  local n = #sent
  click(find("Start")); check(#sent == n + 2, "only the yell dropped"); pass(4); check(find("Yell it too"), "it says so"); click(find("Yell it too"))
  check(#sent == n + 3 and sent[#sent].kind == "YELL", "and yells it"); pass(4); check(not ns.S.left, "done"); perClick = 99
  pass(60); channels, n = { 1, "General", false, 5, "TradeLocal", false }, #sent; click(find("Post again"))
  check(#sent == n + 1 and sent[#sent].kind == "YELL" and said[#said]:find("Only yelled", 1, true), "not in Trade or Services: only yelled, and it says so"); channels = CITY_CHANNELS
  chat("YELL", "Yeller", "MAGE", "WTS port UC!!"); check(rowOf("Yeller").where.text == "In Org with you" and sent[#sent].to == "Yeller", "a mage who yells is heard, near you, and asked")
  chat("CHANNEL", "Yeller", "MAGE", "WTS port UC!!", "Services", 4); check(#ns.board.list == 1 and rowOf("Yeller").where.text == "In Org with you", "the same line in Services: still one row, still near you")
  click(find("Stop")); slash("")
end

-- ---------- the button by the minimap ----------
do
  MagePortalsRepost = nil; load(); fire("PLAYER_LOGIN"); pass(3600)
  check(MagePortalsRepost == nil, "no post button before Start")
  slash(""); click(find("Undercity")); type_("20s"); click(find("Start")); slash("")
  local b = MagePortalsRepost
  check(b and b.shown and b.points[1].rel == Minimap, "Start puts it by the minimap, and it stays with the window closed")
  check(b.label.text == "Post again in 60s" and b.bar.w == b.w, "it counts down: " .. tostring(b.label.text))
  local n = #sent
  click(b); check(#sent == n, "a press while it counts does nothing")
  pass(1); check(b.label.text == "Post again in 59s" and b.bar.w < b.w, "every second")
  pass(58); check(b.label.text == "Post again in 1s", b.label.text); click(b); check(#sent == n, "right up to the end")
  pass(1); check(b.label.text == "Post again" and not b.bar.shown and next(tickers) == nil, "then it's ready, and nothing runs")
  check(#sent == n, "it never posts by itself")
  b.scripts.OnEnter(b); check(GameTooltip.lines[2]:find("WTB Portal - From: Orgrimmar", 1, true), "hovering shows what it posts")
  click(b); check(#sent == n + 3 and sent[#sent].kind == "YELL" and b.label.text == "Post again in 60s", "a press posts, yells and counts again")
  slash(""); check(find("Posted (60s)"), "the window counts too"); pass(1); check(find("Posted (59s)"), "together with it"); slash("")
  perClick = 2; pass(60); click(b); pass(4); check(b.label.text == "Yell it too", "one was dropped: it asks for it"); click(b); perClick = 99
  check(sent[#sent].kind == "YELL" and b.label.text:find("Post again in", 1, true), "and goes on counting")
  b.scripts.OnDragStart(b); b.scripts.OnDragStop(b); check(MagePortalsDB.opt.repost and b.points[1].rel == UIParent, "drag it: it stays there")
  slash(""); click(find("Stop")); check(not b.shown, "Stop takes it away"); slash(""); check(next(tickers) == nil, "and its timer")
  load(); fire("PLAYER_LOGIN"); pass(61); slash(""); click(find("Undercity")); click(find("Start")); check(MagePortalsRepost.points[1].rel == UIParent, "where you put it, after a login too")
  zone = "Undercity"; fire("ZONE_CHANGED_NEW_AREA"); check(not MagePortalsRepost.shown, "there: it goes"); pass(1); slash(""); check(next(tickers) == nil, "and nothing runs")
  zone = "Orgrimmar"; fire("ZONE_CHANGED_NEW_AREA"); MagePortalsDB.opt.repost = nil
  check(errors() == 0, "no errors from it")
  class, level60 = "MAGE", { [11417] = true, [11418] = true, [11420] = true }
end

-- ---------- together with Warlock Sixty ----------
local mbShown = function() return MagePortalsMinimapButton.shown end
check(mbShown(), "on its own it has a minimap button")
C_AddOns = { IsAddOnLoaded = function(n) return n == "WarlockSixty" end }
load(); fire("PLAYER_LOGIN"); check(not mbShown(), "with Warlock Sixty, that has the button")
slash("minimap"); check(mbShown(), "unless you want it"); load(); fire("PLAYER_LOGIN"); check(mbShown(), "and it's remembered")
slash("minimap"); check(not mbShown(), "off again"); MagePortalsDB.opt.icon = nil; C_AddOns = nil
check(not MagePortals_Busy(), "it says when it's idle"); MagePortals_Toggle(); click(find("Start")); check(MagePortals_Busy(), "and when it's looking"); click(find("Stop")); MagePortals_Toggle()

-- ---------- two people with this addon ----------
-- What one writes, the other reads exactly: both posts and both whispers, for every trip.
for from = 1, 3 do for to = 1, 3 do if from ~= to then
  local f, t = ns.CITIES[from], ns.CITIES[to]
  for _, x in ipairs({
    { ns.board.post(false, { [t] = true }, f, 15000), "need", "WARRIOR", 15000 }, { ns.board.post(true, { [t] = true }, f), "sell", "MAGE" },
    { ns.board.whisper({ kind = "sell", dests = {} }, { [t] = true }, f, 15000), "need", "WARRIOR", 15000 },
    { ns.board.whisper({ kind = "need", dests = { [t] = true } }, { [t] = true }, f, 0, true), "sell", "MAGE" },
  }) do
    local r = ns.parse(x[1], { class = x[3] })
    check(r and r.kind == x[2] and r.from == f and r.dests[t] and not r.dests[f] and r.copper == x[4] and r.sure, "read back wrong: " .. x[1])
  end
end end end
check(ns.parse(ad, {}).app and ns.parse(ad, {}).dests.tb and ns.parse(ad, {}).dests.uc, "two cities in one post")
check(ns.readPost("WTB Portal - From: Orgrimmar - To: Stormwind") == nil and ns.readPost("WTS Portal - whatever") == nil, "near misses aren't exact")
check(ns.readPost("WTS Portal - From: Orgrimmar - To: Undercity - New: thing").dests.uc, "a newer version's extra part doesn't confuse it")
print(("SIM OK: %d checks"):format(checks))
