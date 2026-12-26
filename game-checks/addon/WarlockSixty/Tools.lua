-- The JB tools window, the "Flag this" button and the rumble alerts. Any character.
--
-- Flag this: one press saves what was going on (where you are, your target, your group, what the addon was
-- showing, its last chat lines and the errors so far) in diag.flags, which goes to the checklist page with the
-- next /reload. There Claude can read it, so "that arrow was wrong just now" needs no describing.
--
-- Rumble: C_GamePad.SetVibration(type, strength), about a second each unless stopped. WoW can't tell an addon
-- whether anything shook, so the tools window has a test and asks.
local _, ns = ...
local T = {}
ns.tools = T

local MAX_FLAGS, FLAG_CHARS = 8, 1600
local function opt()
  if type(WarlockSixtyDB) ~= "table" then return {} end
  if type(WarlockSixtyDB.opt) ~= "table" then WarlockSixtyDB.opt = {} end
  return WarlockSixtyDB.opt
end
local function diag()
  if type(WarlockSixtyDB) ~= "table" then return nil end
  if type(WarlockSixtyDB.diag) ~= "table" then WarlockSixtyDB.diag = {} end
  return WarlockSixtyDB.diag
end
local function say(m) if ns.say then ns.say(m) end end
local function later(s, fn)
  local function run()
    local ok, err = pcall(fn)
    if not ok and ns.noteError then ns.noteError("Tools", err) end
  end
  if C_Timer and C_Timer.After then C_Timer.After(s, run) else run() end
end
-- What a game function answers, or nil when it's missing, fails or is hidden from addons.
local function ask(fn, ...)
  if not fn then return nil end
  local ok, v = pcall(fn, ...)
  if not ok or (ns.isSecret and ns.isSecret(v)) then return nil end
  return v
end
T.ask, T.later, T.opt, T.diag = ask, later, opt, diag

--- Is a tool on? They all start on; the switch saves only "off".
function T.on(key) return opt()[key .. "Off"] ~= true end

-- ---------- rumble ----------
-- { start (seconds), length, motor, strength }: told apart by feel.
local FEEL = {
  hunt = { { 0, 0.45, "High", 1 }, { 0.6, 0.45, "High", 1 }, { 1.2, 0.7, "High", 1 } }, -- three long, strong
  rare = { { 0, 0.45, "High", 1 }, { 0.6, 0.45, "High", 1 } }, -- two
  loot = { { 0, 0.25, "Low", 0.6 } }, -- one short, soft
  care = { { 0, 0.15, "Low", 0.8 }, { 0.3, 0.15, "Low", 0.8 }, { 0.6, 0.15, "Low", 0.8 }, { 0.9, 0.15, "Low", 0.8 } }, -- a quick patter
}
T.FEEL = FEEL
local buzz = { n = 0, turn = 0 }
local function noteBuzz()
  local d = diag()
  if not d then return end
  d.rumble = ("%s; %d sent, last %s; controller %s; felt: %s"):format(T.on("rumble") and "on" or "off", buzz.n, buzz.last or "none",
    tostring(ask(C_GamePad and C_GamePad.GetActiveDeviceID) or "none"), opt().rumbleFelt or "not answered") .. (buzz.err and ("; error: " .. buzz.err) or "")
end

--- Shakes the controller: "hunt", "rare", "loot" or "care" (your pet or ammo). test: also when switched off.
function T.buzz(kind, test)
  local feel = FEEL[kind]
  if not feel or not (test or T.on("rumble")) then return false end
  if not (C_GamePad and C_GamePad.SetVibration) then buzz.err = "this WoW has no rumble"; noteBuzz(); return false end
  -- a new one takes over from one still going, unless it matters less
  local t = GetTime and GetTime() or 0
  if not test and buzz.till and t < buzz.till and (kind == "loot" or kind == "care") then return false end
  buzz.turn = buzz.turn + 1
  local mine = buzz.turn
  for _, p in ipairs(feel) do
    local function go()
      if buzz.turn ~= mine then return end
      local ok, err = pcall(C_GamePad.SetVibration, p[3], p[4])
      if not ok then buzz.err = tostring(err):sub(1, 120) end
    end
    if p[1] == 0 then go() else later(p[1], go) end
    if C_GamePad.StopVibration then later(p[1] + p[2], function() if buzz.turn == mine then pcall(C_GamePad.StopVibration) end end) end
  end
  buzz.till = t + feel[#feel][1] + feel[#feel][2]
  buzz.n, buzz.last = buzz.n + 1, kind
  noteBuzz()
  return true
end

-- ---------- flag this ----------
local function unitText(unit)
  if not ask(UnitExists, unit) then return nil end
  local name = ask(UnitName, unit)
  local out = { type(name) == "string" and name or "(name hidden)" }
  local level, class = ask(UnitLevel, unit), ask(UnitClassification, unit)
  if level then out[#out + 1] = "level " .. tostring(level) end
  if class and class ~= "normal" then out[#out + 1] = tostring(class) end
  if ask(UnitIsPlayer, unit) then out[#out + 1] = "player" end
  if ask(UnitIsDead, unit) then out[#out + 1] = "dead" end
  if ask(UnitIsTapDenied, unit) then out[#out + 1] = "someone else's" end
  local guid = ask(UnitGUID, unit)
  local id = type(guid) == "string" and guid:match("%-(%d+)%-%x+$")
  if id then out[#out + 1] = "id " .. id end
  return table.concat(out, ", ")
end

--- What's going on right now, as labelled lines.
function T.snapshot()
  local out = {}
  local function add(label, v) if v ~= nil and v ~= "" then out[#out + 1] = label .. ": " .. tostring(v) end end
  local function part(label, fn) -- one part failing mustn't lose the rest
    local ok, v = pcall(fn)
    if ok then add(label, v) else add(label, "couldn't read it: " .. tostring(v):sub(1, 100)) end
  end
  part("Me", function()
    local _, class = UnitClass("player")
    return ("%s, level %s %s%s"):format(tostring(ask(UnitName, "player")), tostring(ask(UnitLevel, "player")), tostring(class),
      ask(InCombatLockdown) and ", in combat" or "")
  end)
  part("Where", function()
    local w = {}
    for _, fn in ipairs({ GetSubZoneText or false, GetRealZoneText or false }) do
      local z = fn and ask(fn)
      if z and z ~= "" then w[#w + 1] = z end
    end
    local map = ask(C_Map and C_Map.GetBestMapForUnit, "player")
    local pos = map and C_Map.GetPlayerMapPosition and ask(C_Map.GetPlayerMapPosition, map, "player")
    if pos and pos.GetXY then
      local ok, x, y = pcall(pos.GetXY, pos)
      if ok and ns.plainNum(x) and ns.plainNum(y) then w[#w + 1] = ("%.1f, %.1f"):format(x * 100, y * 100) end
    end
    local inside = ask(IsInInstance)
    if inside then w[#w + 1] = "inside " .. tostring(ask(GetInstanceInfo)) end
    return table.concat(w, ", ")
  end)
  part("Group", function()
    local n = ns.plainNum(ask(GetNumGroupMembers)) or 0
    if n < 2 then return nil end
    return n .. " players"
  end)
  part("Target", function() return unitText("target") end)
  part("Interact", function() return unitText("softinteract") end)
  part("Mouseover", function() return unitText("mouseover") end)
  part("Showing", function() return ns.hunt and ns.hunt.snapshot and ns.hunt.snapshot() end)
  part("Window", function()
    local tip = GameTooltip and GameTooltip.IsShown and GameTooltip:IsShown() and _G.GameTooltipTextLeft1
    return tip and ask(tip.GetText, tip) and "tooltip " .. ask(tip.GetText, tip) or nil
  end)
  part("Chat", function() return ns.said and #ns.said > 0 and table.concat(ns.said, " | ") or nil end)
  part("Errors", function()
    local d, l = diag() or {}, {}
    for _, e in pairs(d.errs or {}) do l[#l + 1] = tostring(e.msg) end
    for _, e in ipairs(d.luaErrs or {}) do l[#l + 1] = tostring(e.msg) end
    for i = #l, 4, -1 do l[i] = nil end
    return #l > 0 and table.concat(l, " | ") or nil
  end)
  return out
end

--- Saves a flag. Returns it.
function T.flag()
  local d = diag()
  if not d then return nil end
  local text = table.concat(T.snapshot(), "\n")
  if #text > FLAG_CHARS then text = text:sub(1, FLAG_CHARS) .. "..." end
  if type(d.flags) ~= "table" then d.flags = {} end
  local f = { t = GetServerTime(), v = ns.VERSION, s = text }
  table.insert(d.flags, 1, f)
  while #d.flags > MAX_FLAGS do table.remove(d.flags) end
  if PlaySound then pcall(PlaySound, (SOUNDKIT and SOUNDKIT.IG_QUEST_LOG_OPEN) or 844, "Master") end
  say(("Flagged (%d saved). When you have a moment type /reload, then tell Claude \"look at my flag\"."):format(#d.flags))
  T.draw()
  return f
end
function JBFlag_This() T.flag() end
BINDING_NAME_JBFLAG = "Flag this for Claude"

-- ---------- the window ----------
local win
-- { key, label, what it does }: key .. "Off" is what's saved.
local SWITCHES = {
  { "rumble", "Rumble alerts", "The controller shakes: three long for a hunted mob, two for a rare one, one soft for loot you're walking away from, a quick patter for an unhappy pet or low ammo." },
  { "roll", "Loot roll advice", "Beside a Need/Greed popup: whether it's better than what you wear, and what it sells for." },
  { "tags", "Tags on bag items", "SELL (to a vendor), AH (Auction House) or DE (disenchant), whichever pays best. No tag: keep it. Greys have none." },
  { "junk", "Sell grey items at a vendor", "All grey items, as the vendor's window opens. Buy one back there if you want it." },
  { "sell", "Sell what's tagged SELL at a vendor too", "Up to ten a visit, so the vendor's buyback still has them all. Never a quest item, anything enchanted, with a special effect, or blue or better. Chat says what went. /w60 keep on an item stops it." },
  { "step", "At a vendor, step through SELL items", "With the gamepad interface on, the pointer goes only to bag items still tagged SELL while a vendor is open." },
  { "places", "Remember places", "Rares, chests, herbs, ore, good drops, quest hubs and where you died. Outdoors only." },
  { "dots", "Beacons on herbs and ore", "A beam of light on the nearest herb or ore you've come near with Find Herbs or Find Minerals on. It stays when you walk off or switch tracking. Outdoors only." },
}
T.SWITCHES = SWITCHES

local function build()
  win = CreateFrame("Frame", "JBTools", UIParent)
  win:SetSize(380, 439)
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
  edge:SetColorTexture(0.53, 0.53, 0.93, 1)
  local close = CreateFrame("Button", nil, win, "UIPanelCloseButton")
  close:SetPoint("TOPRIGHT", 2, 2)
  local function label(template, x, y, text, width)
    local l = win:CreateFontString(nil, "ARTWORK", template)
    l:SetPoint("TOPLEFT", x, y)
    l:SetJustifyH("LEFT")
    if width then l:SetWidth(width) end
    if text then l:SetText(text) end
    return l
  end
  local function button(text, x, y, w, h, fn)
    local b = CreateFrame("Button", nil, win, "UIPanelButtonTemplate")
    b:SetSize(w, h)
    b:SetPoint("TOPLEFT", x, y)
    b:SetText(text)
    b:SetScript("OnClick", fn)
    return b
  end
  label("GameFontNormalLarge", 12, -12, "|cff8788eeJB|r Tools")
  win.flag = button("Flag this", 12, -40, 150, 34, function() T.flag() end)
  win.flags = label("GameFontHighlightSmall", 172, -40, nil, 196)
  win.places = button("Places...", 12, -84, 110, 26, function() if ns.places then ns.places.toggle() end end)
  win.recap = button("This session", 128, -84, 110, 26, function() if ns.recap then ns.recap.say() end end)
  win.hunt = button("Hunt list...", 244, -84, 124, 26, function() if ns.hunt then ns.hunt.toggleWindow() end end)
  win.checks = {}
  for i, s in ipairs(SWITCHES) do
    local cb = CreateFrame("CheckButton", nil, win, "UICheckButtonTemplate")
    cb:SetSize(26, 26)
    cb:SetPoint("TOPLEFT", 8, -116 - (i - 1) * 27)
    local l = win:CreateFontString(nil, "ARTWORK", "GameFontHighlight")
    l:SetPoint("LEFT", cb, "RIGHT", 4, 0)
    l:SetText(s[2])
    cb:SetScript("OnClick", function(self)
      opt()[s[1] .. "Off"] = (not self:GetChecked()) and true or nil
      if s[1] == "rumble" then noteBuzz() end
      if T.changed then T.changed(s[1]) end
    end)
    cb:SetScript("OnEnter", function(self)
      GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
      GameTooltip:SetText(s[2])
      GameTooltip:AddLine(s[3], 1, 1, 1, true)
      GameTooltip:Show()
    end)
    cb:SetScript("OnLeave", function() GameTooltip:Hide() end)
    win.checks[i] = cb
  end
  label("GameFontNormal", 12, -335, "Try the rumble")
  win.tests = {}
  for i, t in ipairs({ { "hunt", "Hunted" }, { "rare", "Rare" }, { "loot", "Loot" }, { "care", "Pet, ammo" } }) do
    win.tests[i] = button(t[2], 12 + (i - 1) * 90, -353, 86, 24, function()
      win.asked = true
      if not T.buzz(t[1], true) then say("This version of WoW has no controller rumble.") end
      T.draw()
    end)
  end
  win.felt = label("GameFontHighlightSmall", 12, -387, nil, 200)
  local function felt(v) return function() opt().rumbleFelt = v; noteBuzz(); T.draw() end end
  win.yes = button("Felt it", 214, -381, 72, 24, felt("yes"))
  win.no = button("Nothing", 290, -381, 78, 24, felt("no"))
  win.foot = label("GameFontDisableSmall", 12, -413, "Flag this has a key too: Key Bindings, JB Warlock Sixty.", 356)
  win:Hide()
end

function T.draw()
  if not win or not win:IsShown() then return end
  local d = diag() or {}
  local n = type(d.flags) == "table" and #d.flags or 0
  win.flags:SetText(n == 0 and "Something odd on screen? Press this while it's happening. It saves what's going on for Claude."
    or ("%d saved. /reload sends them, then tell Claude \"look at my flag\"."):format(n))
  for i, s in ipairs(SWITCHES) do win.checks[i]:SetChecked(T.on(s[1])) end
  local felt = opt().rumbleFelt
  win.felt:SetText(felt == "yes" and "You felt it: rumble works." or felt == "no" and "You felt nothing. Claude sees that after /reload."
    or win.asked and "Did the Deck shake?" or "Press one: does the Deck shake?")
end
function T.toggle()
  if not win then build() end
  if win:IsShown() then win:Hide() else win:Show(); T.draw() end
end

-- For tools/addon-sim.lua only.
T.ui = function() return { win = win, buzz = buzz } end
