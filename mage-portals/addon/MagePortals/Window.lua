-- The window, the alert box, the minimap button and the post button by the minimap. Big rows and buttons, for the Steam Deck.
-- One window, two screens: a small one to choose on, and the list once you've pressed Start.
-- Nothing is built until the window first opens; its timer (the ages) only runs while it's open, and the post
-- button's only while it's counting down.

local _, ns = ...
local B, S = ns.board, ns.S
local safe = ns.safe

local SW, SH = 500, 344 -- the first screen
local W, ROWS, ROW_H, TOP = 720, 8, 42, 104 -- the list
local H = TOP + ROWS * ROW_H + 44
local GOLD, WHITE, GREY, BLUE = { 1, 0.82, 0 }, { 1, 1, 1 }, { 0.62, 0.62, 0.68 }, { 0.41, 0.8, 0.94 }
local GREEN, AMBER = { 0.45, 0.9, 0.45 }, { 1, 0.7, 0.3 }

local win, setup, live
local rows, cityBtns, ui = {}, {}, {}
local offset, ticker = 0, nil
local box -- the alert box

-- ---------- pieces ----------
local function fill(parent, layer, r, g, b, a)
  local t = parent:CreateTexture(nil, layer or "BACKGROUND")
  t:SetColorTexture(r, g, b, a or 1)
  return t
end

local function label(parent, font, x, y, width, justify)
  local fs = parent:CreateFontString(nil, "ARTWORK", font)
  fs:SetPoint("TOPLEFT", x, y)
  if width then fs:SetWidth(width); fs:SetWordWrap(false) end
  fs:SetJustifyH(justify or "LEFT")
  return fs
end

-- A flat button: on (picked), off, or not pressable. `tip` returns the lines of its tooltip.
local function button(parent, w, h, text, where, fn, tip)
  local b = CreateFrame("Button", nil, parent)
  b:SetSize(w, h)
  b:RegisterForClicks("LeftButtonUp")
  b.bg = fill(b, "BACKGROUND", 0.2, 0.17, 0.32)
  b.bg:SetAllPoints()
  b:SetHighlightTexture("Interface\\Buttons\\UI-Common-MouseHilight", "ADD")
  b.label = b:CreateFontString(nil, "ARTWORK", "GameFontHighlight")
  b.label:SetPoint("CENTER")
  b.label:SetText(text)
  function b:Look(on, able, words)
    if on then self.bg:SetColorTexture(0.16, 0.42, 0.62, 1) else self.bg:SetColorTexture(0.2, 0.17, 0.32, 1) end
    self:SetEnabled(able ~= false)
    self:SetAlpha(able ~= false and 1 or 0.45)
    if words then self.label:SetText(words) end
  end
  b:SetScript("OnClick", safe(where, function() fn(b) end))
  if tip then
    b:SetScript("OnEnter", safe(where .. " tip", function(self)
      local lines = tip(self)
      if not lines then return end
      GameTooltip:SetOwner(self, "ANCHOR_TOP")
      GameTooltip:SetText(lines[1], 1, 0.82, 0, 1, true)
      for i = 2, #lines do GameTooltip:AddLine(lines[i], 1, 1, 1, true) end
      GameTooltip:Show()
    end))
    b:SetScript("OnLeave", function() GameTooltip:Hide() end)
  end
  return b
end

local function color(fs, c) fs:SetTextColor(c[1], c[2], c[3]) end

-- Esc, or B on the Steam Deck, closes it. Not through UISpecialFrames: that can taint Blizzard's own windows.
local function closable(f)
  local function pass(self, on)
    if self.SetPropagateKeyboardInput and not InCombatLockdown() then pcall(self.SetPropagateKeyboardInput, self, on) end
  end
  if f.EnableKeyboard then pcall(f.EnableKeyboard, f, true) end
  if f.EnableGamePadButton then pcall(f.EnableGamePadButton, f, true) end
  pass(f, true)
  f:HookScript("OnShow", function(self) pass(self, true) end)
  f:SetScript("OnKeyDown", function(self, key)
    pass(self, key ~= "ESCAPE")
    if key == "ESCAPE" then self:Hide() end
  end)
  f:SetScript("OnGamePadButtonDown", function(self, key)
    pass(self, key ~= "PAD2")
    if key == "PAD2" then self:Hide() end
  end)
end

-- ---------- what a listing says ----------
local function where(l)
  local id = l.from or l.guess
  local name = id and ns.CITY[id].short
  local place = B.place(l, ns.city())
  if l.from and place == "here" then return "In " .. name .. " with you", GREEN end
  if l.from then return "In " .. name, ns.city() and AMBER or WHITE end
  if l.guess then return "Probably " .. name, place == "here" and GREEN or GREY end
  return "Didn't say", GREY
end

local function dests(l)
  if l.any then return l.kind == "sell" and "Any city" or "Which city?" end
  local out = {}
  for _, id in ipairs(ns.CITIES) do if l.dests[id] then out[#out + 1] = ns.CITY[id].short end end
  return table.concat(out, ", ")
end

local function age(l)
  local s = math.max(0, ns.now() - l.t)
  return s < 60 and "now" or math.floor(s / 60) .. "m ago"
end

local function odd(l) -- a portal seller who isn't a mage
  return l.kind == "sell" and l.class and l.class ~= "MAGE"
end

-- ---------- the window ----------
local function row(i)
  local r = CreateFrame("Frame", nil, live)
  r:SetSize(W - 24, ROW_H - 3)
  r:SetPoint("TOPLEFT", 12, -(TOP + (i - 1) * ROW_H))
  r.bg = fill(r, "BACKGROUND", 1, 1, 1, i % 2 == 0 and 0.03 or 0.07)
  r.bg:SetAllPoints()
  r.to = label(r, "GameFontNormalLarge", 8, -11, 112)
  r.name = label(r, "GameFontHighlight", 126, -5, 250)
  r.said = label(r, "GameFontDisableSmall", 126, -22, 250)
  r.where = label(r, "GameFontHighlight", 386, -5, 118)
  r.age = label(r, "GameFontDisableSmall", 386, -22, 118)
  r.price = label(r, "GameFontNormal", 500, -12, 48, "RIGHT")
  r.invite = button(r, 62, 30, "Invite", "invite", function() ns.invite(r.l) end, function()
    return r.l and { "Invite " .. r.l.name .. " to your group" }
  end)
  r.invite:SetPoint("TOPRIGHT", -76, -4)
  r.whisper = button(r, 70, 30, "Whisper", "whisper", function() ns.whisper(r.l) end, function()
    return r.l and { "Send " .. r.l.name .. " this:", ns.text(r.l) }
  end)
  r.whisper:SetPoint("TOPRIGHT", -4, -4)
  r:EnableMouse(true)
  r:SetScript("OnEnter", safe("row tip", function(self)
    local l = self.l
    if not l then return end
    GameTooltip:SetOwner(self, "ANCHOR_BOTTOMRIGHT")
    GameTooltip:SetText(l.name, 1, 0.82, 0)
    GameTooltip:AddLine(l.text, 1, 1, 1, true)
    if l.app then GameTooltip:AddLine("They use Mage Portals too.", 0.41, 0.8, 0.94) end
    if l.guess then GameTooltip:AddLine("They named the other two cities, so they're probably in " .. ns.CITY[l.guess].name .. ".", 0.7, 0.7, 0.7, true) end
    if odd(l) then GameTooltip:AddLine("This isn't a mage. It may be a mage's other character, so don't pay before the portal is up.", 1, 0.7, 0.3, true) end
    GameTooltip:Show()
  end))
  r:SetScript("OnLeave", function() GameTooltip:Hide() end)
  return r
end

-- The first screen: which cities, the tip, Start.
local function buildSetup()
  setup = CreateFrame("Frame", nil, win)
  setup:SetAllPoints()
  ui.ask = label(setup, "GameFontNormalLarge", 20, -56, SW - 40)
  for i, id in ipairs(ns.CITIES) do
    local b = button(setup, 148, 46, ns.CITY[id].name, "city", function() ns.pick(id) end)
    b:SetPoint("TOPLEFT", 20 + (i - 1) * 156, -82)
    b.why = label(setup, "GameFontDisableSmall", 20 + (i - 1) * 156, -132, 148, "CENTER")
    cityBtns[id] = b
  end

  -- The traveller's tip. Typing it is a chore with a controller, so there's - and + too.
  ui.tipRow = CreateFrame("Frame", nil, setup)
  ui.tipRow:SetSize(SW - 40, 40)
  ui.tipRow:SetPoint("TOPLEFT", 20, -158)
  label(ui.tipRow, "GameFontNormalLarge", 0, -9, 90):SetText("Your tip")
  local tip = CreateFrame("EditBox", "MagePortalsTip", ui.tipRow)
  ui.tip = tip
  tip:SetSize(130, 34)
  tip:SetPoint("TOPLEFT", 100, 0)
  tip:SetAutoFocus(false)
  tip:SetMaxLetters(12)
  tip:SetFontObject(GameFontHighlightLarge)
  tip:SetTextInsets(10, 10, 0, 0)
  fill(tip, "BACKGROUND", 1, 1, 1, 0.12):SetAllPoints()
  tip:SetText(ns.opt.tip)
  tip:SetScript("OnTextChanged", safe("tip", function(self, typed) if typed then ns.setTip(self:GetText()) end end))
  tip:SetScript("OnEnterPressed", function(self) self:ClearFocus() end)
  tip:SetScript("OnEscapePressed", function(self) self:ClearFocus() end)
  for i, up in ipairs({ false, true }) do
    button(ui.tipRow, 34, 34, up and "+" or "-", "tip", function()
      tip:ClearFocus()
      ns.moreTip(up)
      tip:SetText(ns.opt.tip)
    end):SetPoint("TOPLEFT", 238 + (i - 1) * 40, 0)
  end
  ui.tipSays = label(ui.tipRow, "GameFontHighlightSmall", 324, -11, 136)

  ui.auto = button(setup, 126, 34, "", "auto switch", function() ns.opt.auto = not ns.opt.auto; ns.redraw() end)
  ui.auto:SetPoint("BOTTOMLEFT", 20, 23)
  ui.start = button(setup, 200, 44, "Start", "start", function() ui.tip:ClearFocus(); offset = 0; ns.start() end)
  ui.start:SetPoint("BOTTOMRIGHT", -20, 18)
  -- What Start will say, word for word: it goes out to the whole city.
  ui.postSays = label(setup, "GameFontHighlightSmall", 20, -206, SW - 40)
  ui.postSays:SetWordWrap(true)
  ui.autoSays = label(setup, "GameFontHighlightSmall", 20, -248, SW - 40)
end

-- The list, once started.
local function buildLive()
  live = CreateFrame("Frame", nil, win)
  live:SetAllPoints()
  ui.doing = label(live, "GameFontNormalLarge", 14, -48, 400)
  ui.says = label(live, "GameFontHighlightSmall", 14, -76, W - 28)
  local x = -12
  for _, b in ipairs({
    { "stop", 70, "Stop", function() ns.stop() end },
    { "change", 80, "Change", function() ns.stop() end },
    { "again", 130, "Post again", function() ns.post() end, function() return { "Post in Trade and Services, and yell:", ns.postText() } end },
  }) do
    ui[b[1]] = button(live, b[2], 32, b[3], b[1], b[4], b[5])
    ui[b[1]]:SetPoint("TOPRIGHT", x, -40)
    x = x - b[2] - 6
  end
  for i = 1, ROWS do rows[i] = row(i) end
  ui.empty = label(live, "GameFontHighlight", 60, -(TOP + 110), W - 120, "CENTER")
  ui.empty:SetWordWrap(true)
  ui.foot = label(live, "GameFontDisableSmall", 14, -(H - 27), 420)
  ui.sound = button(live, 100, 28, "", "sound", function() ns.opt.sound = not ns.opt.sound; ns.redraw() end)
  ui.sound:SetPoint("BOTTOMRIGHT", -12, 9)
  ui.down = button(live, 64, 28, "More", "scroll", function() offset = offset + ROWS; ns.redraw() end)
  ui.down:SetPoint("BOTTOMRIGHT", -120, 9)
  ui.up = button(live, 64, 28, "Back", "scroll", function() offset = math.max(0, offset - ROWS); ns.redraw() end)
  ui.up:SetPoint("BOTTOMRIGHT", -190, 9)
end

local function build()
  win = CreateFrame("Frame", "MagePortalsWindow", UIParent)
  win:Hide()
  win:SetPoint("CENTER")
  win:SetFrameStrata("DIALOG")
  win:SetClampedToScreen(true)
  win:EnableMouse(true)
  win:SetMovable(true)
  win:RegisterForDrag("LeftButton")
  win:SetScript("OnDragStart", function(self) self:StartMoving() end)
  win:SetScript("OnDragStop", function(self) self:StopMovingOrSizing() end)
  fill(win, "BACKGROUND", 0.05, 0.05, 0.11, 0.96):SetAllPoints()
  local edge = fill(win, "BORDER", 0.41, 0.8, 0.94)
  edge:SetPoint("TOPLEFT")
  edge:SetPoint("TOPRIGHT")
  edge:SetHeight(3)
  local close = CreateFrame("Button", nil, win, "UIPanelCloseButton")
  close:SetPoint("TOPRIGHT", 2, 2)
  closable(win)
  label(win, "GameFontNormalLarge", 14, -14):SetText("|cff69ccf0Mage Portals|r")
  ui.you = win:CreateFontString(nil, "ARTWORK", "GameFontHighlightSmall")
  ui.you:SetPoint("TOPRIGHT", -44, -18)
  buildSetup()
  buildLive()

  win:SetScript("OnShow", safe("show", function()
    offset = 0
    ns.opened()
    ns.redraw()
    if not ticker then ticker = C_Timer.NewTicker(10, safe("tick", ns.redraw)) end
  end))
  win:SetScript("OnHide", function()
    if ticker then ticker:Cancel(); ticker = nil end
    GameTooltip:Hide()
  end)
end

local function drawRow(r, l, mage)
  r.l = l
  r:SetShown(l ~= nil)
  if not l then return end
  r.to:SetText(dests(l))
  r.name:SetText(l.name .. (odd(l) and " |cffffb34d(not a mage)|r" or ""))
  color(r.name, l.class == "MAGE" and BLUE or WHITE)
  r.said:SetText(l.text)
  local text, c = where(l)
  r.where:SetText(text)
  color(r.where, c)
  r.age:SetText(age(l) .. (l.demo and " (demo)" or ""))
  r.price:SetText(ns.money(l.copper))
  r:SetAlpha(B.place(l, ns.city()) == "away" and ns.city() and 0.6 or 1)
  local wait = ns.wait(l)
  r.whisper:Look(not mage, not wait, wait and "Sent" or "Whisper")
  r.invite:SetShown(mage)
  if mage then r.invite:Look(true, true, l.invited and "Again" or "Invite") end
end

local function drawSetup(mage)
  ui.ask:SetText(mage and "Which portals are you offering?" or "Where do you need to go?")
  for id, b in pairs(cityBtns) do
    local can, why = ns.canPick(id)
    b:Look(S.picks[id], can)
    b.why:SetText(why or "")
  end
  ui.tipRow:SetShown(not mage)
  local tip = ns.tip()
  if not mage then
    ui.tipSays:SetText(tip == false and "Write 20s or 1g" or tip > 0 and (ns.money(tip) .. " to the mage") or "No tip named")
    color(ui.tipSays, tip == false and AMBER or GREY)
  end
  local msg = ns.postText()
  ui.auto:Look(ns.opt.auto, true, ns.opt.auto and "Auto: on" or "Auto: off")
  ui.autoSays:SetText(not ns.opt.auto and "Auto off: it tells you about a match, and you answer."
    or mage and "Auto: anybody who needs one of these gets an invite and a whisper."
    or "Auto: whispers a mage who offers it, one at a time.")
  ui.postSays:SetText(msg and ("Start posts this in Trade and Services, and yells it:\n" .. msg) or "")
  color(ui.autoSays, GREY)
  color(ui.postSays, GOLD)
  ui.start:Look(true, ns.ready())
end

local function drawAgain()
  local wait = ns.postWait()
  ui.again:Look(S.left ~= nil, ns.postText() ~= nil and (S.left ~= nil or not wait), S.left and S.left[1][4] or wait and ("Posted (" .. wait .. "s)") or "Post again")
end
local function drawLive(mage)
  local city = ns.city()
  local tip = ns.tip() or 0
  ui.doing:SetText(mage and ("Offering " .. ns.names(S.picks, " and ")) or ("Looking for a portal to " .. ns.names(S.picks, " or ")))
  local auto = ns.opt.auto and not S.noAuto
  if S.noAuto and ns.opt.auto then ui.says:SetText(S.noAuto)
  elseif mage then
    ui.says:SetText(city and (auto and "Inviting whoever needs one of these." or "You'll hear when somebody needs one of these.") .. " Close this any time, it keeps going."
      or "You're not in one of the three cities, so there's nobody to serve. Alerts start again when you are.")
  else
    ui.says:SetText((tip > 0 and ("Tipping " .. ns.money(tip) .. ". ") or "") .. (auto and "Asking mages who offer it, one at a time." or "You'll hear when a mage offers it.") .. " Close this any time, it keeps going.")
  end
  color(ui.says, ((mage and not city) or (S.noAuto and ns.opt.auto)) and AMBER or GREEN)
  drawAgain()
  ui.stop:Look(false)
  ui.change:Look(false)

  local list = B.view(ns.lists(), S.picks, city, ns.now())
  if offset >= #list then offset = math.max(0, math.floor((#list - 1) / ROWS) * ROWS) end
  for i, r in ipairs(rows) do drawRow(r, list[offset + i], mage) end
  ui.empty:SetShown(#list == 0)
  ui.empty:SetText(mage and "Nobody has asked for one of these in the last few minutes."
    or "No mage has offered that in the last few minutes.\nYour post is out there, so one may come to you.")
  local up, down = offset > 0, #list > offset + ROWS
  ui.up:SetShown(up or down)
  ui.down:SetShown(up or down)
  ui.up:Look(false, up)
  ui.down:Look(false, down)
  ui.foot:SetText(("Reading Trade, Services, General, LFG, say, yell and whispers. %d heard since you logged in."):format(S.heard))
  ui.sound:Look(ns.opt.sound, true, ns.opt.sound and "Sound: on" or "Sound: off")
end

-- ---------- the post button ----------
-- By the minimap from Start until you stop or arrive, so posting again doesn't need the window. It counts down to
-- when you can, and can't be pressed before. Under the minimap until you drag it somewhere else.
local repost, counting
local RW, RH = 176, 38
local function placeRepost()
  local at = ns.opt.repost
  repost:ClearAllPoints()
  if type(at) == "table" and at.x and at.y then repost:SetPoint("CENTER", UIParent, "BOTTOMLEFT", at.x, at.y)
  else repost:SetPoint("TOP", Minimap, "BOTTOM", 0, -14) end
end
local function buildRepost()
  repost = CreateFrame("Button", "MagePortalsRepost", UIParent)
  repost:Hide()
  repost:SetSize(RW, RH)
  repost:SetFrameStrata("MEDIUM")
  repost:SetClampedToScreen(true)
  repost:SetMovable(true)
  if repost.SetDontSavePosition then repost:SetDontSavePosition(true) end -- it's in our own settings
  -- Not disabled while it counts: a disabled button can't be dragged. ns.post() refuses to post too early.
  repost:RegisterForClicks("LeftButtonUp")
  repost:RegisterForDrag("LeftButton")
  repost:SetHighlightTexture("Interface\\Buttons\\UI-Common-MouseHilight", "ADD")
  fill(repost, "BACKGROUND", 0.05, 0.05, 0.11, 0.94):SetAllPoints()
  -- The bar empties while it counts. Ready: the whole button lights up.
  repost.bar = fill(repost, "BORDER", 0.2, 0.17, 0.32)
  repost.bar:SetPoint("TOPLEFT")
  repost.bar:SetPoint("BOTTOMLEFT")
  repost.lit = fill(repost, "BORDER", 0.16, 0.42, 0.62)
  repost.lit:SetAllPoints()
  repost.label = repost:CreateFontString(nil, "ARTWORK", "GameFontNormalLarge")
  repost.label:SetPoint("CENTER")
  repost:SetScript("OnClick", safe("post button", function() ns.post() end))
  repost:SetScript("OnDragStart", function(self) self:StartMoving() end)
  repost:SetScript("OnDragStop", safe("post button", function(self)
    self:StopMovingOrSizing()
    local x, y = self:GetCenter()
    ns.opt.repost = { x = x, y = y }
    placeRepost()
  end))
  repost:SetScript("OnEnter", safe("post button tip", function(self)
    GameTooltip:SetOwner(self, "ANCHOR_BOTTOMLEFT")
    GameTooltip:SetText("Post in Trade and Services, and yell:", 1, 0.82, 0)
    GameTooltip:AddLine(ns.postText() or "Nothing to post here.", 1, 1, 1, true)
    GameTooltip:AddLine("Drag to move.", 0.7, 0.7, 0.7, true)
    GameTooltip:Show()
  end))
  repost:SetScript("OnLeave", function() GameTooltip:Hide() end)
  placeRepost()
end
local function drawRepost()
  local wait = S.on and ns.postWait()
  if S.on then
    if not repost then buildRepost() end
    local ready = S.left ~= nil or not wait
    repost.bar:SetShown(not ready)
    if not ready then repost.bar:SetWidth(RW * wait / ns.POST_WAIT) end
    repost.lit:SetShown(ready)
    repost.label:SetText(S.left and S.left[1][4] or wait and ("Post again in " .. wait .. "s") or "Post again")
    color(repost.label, ready and WHITE or GOLD)
  end
  if repost then repost:SetShown(S.on) end
  if wait and not counting then
    counting = C_Timer.NewTicker(1, safe("countdown", function()
      drawRepost()
      if S.on and ns.isOpen() then drawAgain() end
    end))
  elseif not wait and counting then counting:Cancel(); counting = nil end
end

function ns.redraw()
  if ns.lightUp then ns.lightUp() end
  drawRepost()
  if not win or not win:IsShown() then return end
  local mage, city = ns.isMage(), ns.city()
  win:SetSize(S.on and W or SW, S.on and H or SH)
  setup:SetShown(not S.on)
  live:SetShown(S.on)
  ui.you:SetText(city and ("You're in " .. ns.CITY[city].name) or "You're not in one of the three cities")
  if S.on then drawLive(mage) else drawSetup(mage) end
  if ns.logLook then ns.logLook() end
end

--- For the log, once a session for each screen: how big everything is, and any text that didn't fit.
local looked = {}
local function look()
  local screen = S.on and "list" or "first screen"
  if looked[screen] then return end
  looked[screen] = true
  local cut = {}
  for name, t in pairs(ui) do
    local l = t.label or t
    if l.IsTruncated and l.IsVisible and ns.ask(l.IsVisible, l) and ns.ask(l.IsTruncated, l) then cut[#cut + 1] = name end
  end
  ns.log("%s: UI %dx%d, scale %.2f, cut short: %s", screen, UIParent:GetWidth(), UIParent:GetHeight(), win:GetEffectiveScale(), #cut > 0 and table.concat(cut, ", ") or "nothing")
end
function ns.logLook() ns.quietly(look) end

function ns.isOpen() return win ~= nil and win:IsShown() end
function ns.toggle()
  if ns.isOpen() then win:Hide(); return end
  -- Its Esc and gamepad handling can't be set up during a fight.
  if not win then
    if InCombatLockdown() then ns.say("Opens after the fight."); return end
    build()
  end
  if box then box:Hide() end
  win:Show()
end

-- ---------- the alert box ----------
local boxTurn
local act -- what answering the box does, while it's up
local function hideBox() act = nil; if box then box:Hide() end end
ns.hideAlert = hideBox

--- Answer the box on screen. With none, open the window.
function ns.answer()
  local go = act
  if not go then if not ns.isOpen() then ns.toggle() end return end
  hideBox()
  go()
end

--- The box: an icon, three lines, and what a click does. stay: until ns.hideAlert(), not 12 seconds.
function ns.box(icon, head, sub, tip, go, stay)
  act = go
  local mine = {}
  boxTurn = mine
  if not stay then C_Timer.After(12, function() if mine == boxTurn then hideBox() end end) end
  if not box then
    box = CreateFrame("Button", "MagePortalsAlert", UIParent)
    box:SetSize(420, 66)
    box:SetPoint("TOP", 0, -150)
    box:SetFrameStrata("HIGH")
    box:RegisterForClicks("LeftButtonUp", "RightButtonUp")
    fill(box, "BACKGROUND", 0.05, 0.05, 0.11, 0.94):SetAllPoints()
    local edge = fill(box, "BORDER", 0.41, 0.8, 0.94)
    edge:SetPoint("TOPLEFT")
    edge:SetPoint("BOTTOMLEFT")
    edge:SetWidth(4)
    local icon = box:CreateTexture(nil, "ARTWORK")
    icon:SetSize(42, 42)
    icon:SetPoint("LEFT", 14, 0)
    box.icon = icon
    box.head = label(box, "GameFontNormalLarge", 66, -10, 344)
    box.sub = label(box, "GameFontHighlight", 66, -30, 344)
    box.tip = label(box, "GameFontDisableSmall", 66, -47, 344)
    box:SetScript("OnClick", safe("alert", function(_, which) if which == "RightButton" then hideBox() else ns.answer() end end))
  end
  box.icon:SetTexture(icon)
  box.head:SetText(head)
  box.sub:SetText(sub)
  box.tip:SetText(tip)
  box:Show()
end

--- Somebody new to answer: whisper the mage, or invite the customer.
function ns.toast(l)
  if ns.isOpen() then return end -- it's in the list, right in front of you
  if ns.tipping.open then return end -- you're busy paying: that box stays
  local to, icon = {}, nil -- the cities you both mean
  for _, id in ipairs(ns.CITIES) do if S.picks[id] and (l.any or l.dests[id]) then to[id], icon = true, icon or id end end
  ns.box(ns.ICON[icon or "uc"], (l.kind == "sell" and "Portal to " or "Needs a portal to ") .. ns.names(to, " or "),
    l.name .. "  -  " .. ((l.from or l.guess) and where(l) or "Didn't say where") .. (l.copper and ("  -  " .. ns.money(l.copper)) or ""),
    l.invited and "Invited. Get ready to open it." or ns.wait(l) and "Whispered. Watch for an invite."
      or (l.kind == "sell" and "Click to whisper them." or "Click to invite them.") .. " Right-click to dismiss.",
    function() if l.kind == "sell" then ns.whisper(l) elseif not l.invited then ns.invite(l) end end)
end

ns.ICON = {
  org = "Interface\\Icons\\Spell_Arcane_PortalOrgrimmar",
  uc = "Interface\\Icons\\Spell_Arcane_PortalUnderCity",
  tb = "Interface\\Icons\\Spell_Arcane_PortalThunderBluff",
}

-- ---------- minimap button ----------
-- On UIParent, only anchored to the minimap: Blizzard's own code manages what's inside the minimap.
-- With Warlock Sixty on, that has a button for this, so one icon less. /mp minimap switches it either way.
function ns.iconShown()
  if ns.opt.icon ~= nil then return ns.opt.icon end
  return not ns.ask(C_AddOns and C_AddOns.IsAddOnLoaded or IsAddOnLoaded, "WarlockSixty")
end
function ns.showIcon() MagePortalsMinimapButton:SetShown(ns.iconShown()) end
function ns.startWindow()
  local mb = CreateFrame("Button", "MagePortalsMinimapButton", UIParent)
  mb:SetSize(31, 31)
  mb:SetFrameStrata("MEDIUM")
  mb:SetFrameLevel(8)
  mb:RegisterForClicks("LeftButtonUp")
  mb:RegisterForDrag("LeftButton")
  mb:SetHighlightTexture("Interface\\Minimap\\UI-Minimap-ZoomButton-Highlight")
  local icon = mb:CreateTexture(nil, "BACKGROUND")
  icon:SetTexture(ns.ICON.org)
  icon:SetSize(20, 20)
  icon:SetPoint("TOPLEFT", 7, -6)
  icon:SetTexCoord(0.08, 0.92, 0.08, 0.92)
  local ring = mb:CreateTexture(nil, "OVERLAY")
  ring:SetTexture("Interface\\Minimap\\MiniMap-TrackingBorder")
  ring:SetSize(53, 53)
  ring:SetPoint("TOPLEFT")
  -- Grey until you've started, in color while it's listening for you.
  function ns.lightUp() icon:SetDesaturated(not S.on) end
  ns.lightUp()
  local function place()
    local a = math.rad(ns.opt.mm or 160)
    local r = (Minimap:GetWidth() / 2 + 10) * Minimap:GetEffectiveScale() / mb:GetEffectiveScale()
    mb:ClearAllPoints()
    mb:SetPoint("CENTER", Minimap, "CENTER", math.cos(a) * r, math.sin(a) * r)
  end
  place()
  ns.showIcon()
  mb:SetScript("OnDragStart", function(self)
    self:SetScript("OnUpdate", safe("drag", function()
      local mx, my = Minimap:GetCenter()
      local px, py = GetCursorPosition()
      local s = Minimap:GetEffectiveScale()
      ns.opt.mm = math.deg(math.atan2(py / s - my, px / s - mx)) % 360
      place()
    end))
  end)
  mb:SetScript("OnDragStop", function(self) self:SetScript("OnUpdate", nil) end)
  mb:SetScript("OnClick", safe("minimap", function() ns.toggle() end))
  mb:SetScript("OnEnter", function(self)
    GameTooltip:SetOwner(self, "ANCHOR_LEFT")
    GameTooltip:SetText("Mage Portals", 0.41, 0.8, 0.94)
    GameTooltip:AddLine(not S.on and "Click to start." or (ns.isMage() and "Offering " or "Looking for a portal to ") .. ns.names(S.picks, " and ") .. ".", 1, 1, 1, true)
    GameTooltip:AddLine("Drag to move.", 0.7, 0.7, 0.7, true)
    GameTooltip:Show()
  end)
  mb:SetScript("OnLeave", function() GameTooltip:Hide() end)
end
