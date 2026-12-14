-- The level 60 checklist in game (part of JB Warlock Sixty): the page's sections, collapsible,
-- with the same items, notes, tags and reset rules. Tick or untick anything; it saves in
-- WarlockSixtyDB.checks and reaches the page with the next upload (log out or /reload). Ticks from
-- the page arrive at the next login (WarlockSixtyBoard, written by the Deck while WoW is closed).
-- The newest tick wins, wherever it was made.
--
-- Cheap by design: nothing is built until the window first opens, nothing runs while it's closed,
-- and while it's open it only redraws on a tick, a game record, or once a minute for the reset
-- countdowns.

local _, ns = ...
ns = ns or {}
local R = ns.rules

local W, H = 380, 500
local CW = W - 50 -- content width, leaving room for the scroll bar
local COLORS = {
  head = { 1, 0.82, 0 }, group = { 0.53, 0.53, 0.93 }, done = { 0.55, 0.55, 0.55 }, todo = { 1, 1, 1 },
}
local TAG = {
  v = " |cffe6c34dverify|r", h = " |cff9d9dffhabit|r", g = " |cff7ee35ffrom game|r",
}

local win, scroll, content, summary, foot, hideDone
local heads, groups, rows = {}, {}, {}
local items = {}

local function say(m) if ns.say then ns.say(m) end end
local function nowS() return GetServerTime() end
local function opt() return (WarlockSixtyDB and WarlockSixtyDB.opt) or {} end

-- ---------- data: the items, and which tick counts ----------
-- Reads both ns.board (Board.lua, written live by sync.sh even while WoW is running) and
-- WarlockSixtyBoard (SavedVariables fallback written while WoW is closed).
local function fileBoard() return type(ns.board) == "table" and ns.board or nil end
local function svBoard() return type(WarlockSixtyBoard) == "table" and WarlockSixtyBoard or nil end

local function boardCheck(id)
  local fb, sb = fileBoard(), svBoard()
  local a = fb and type(fb.checks) == "table" and fb.checks[id] or nil
  local b = sb and type(sb.checks) == "table" and sb.checks[id] or nil
  return R.newest(a, b)
end

local function boardCustom()
  local fb, sb = fileBoard(), svBoard()
  if fb and type(fb.custom) == "table" then return fb.custom end
  if sb and type(sb.custom) == "table" then return sb.custom end
  return nil
end

local function recFor(id)
  local mine = WarlockSixtyDB and WarlockSixtyDB.checks and WarlockSixtyDB.checks[id]
  local phone = boardCheck(id)
  local r = R.newest(mine, phone)
  if not r and ns.DEFAULT_DONE and ns.DEFAULT_DONE[id] then r = { d = true, a = 1 } end
  return r
end

local function isDone(item, t)
  return R.isDone(item, recFor(item.id), ns.ev and ns.ev() or nil, t)
end

local function listOf(t)
  if type(t) ~= "table" then return nil end
  local out = {}
  for i = 1, #t do
    if type(t[i]) == "string" and t[i] ~= "" then out[#out + 1] = t[i] end
  end
  return #out > 0 and out or nil
end

local function ahListName(title)
  return "JB: " .. tostring(title):gsub("%s*%(%d+%)$", "")
end

-- The checklist's items plus the tasks added on the page ("My tasks"), as the Deck last saw them.
local function loadItems()
  items = {}
  for _, i in ipairs(ns.ITEMS or {}) do items[#items + 1] = i end
  local mine = {}
  local custom = boardCustom()
  if type(custom) == "table" then
    for id, c in pairs(custom) do
      if type(c) == "table" and type(c.t) == "string" and (c.s == "once" or c.s == "weekly" or c.s == "daily") then
        local item = { id = id, t = c.t, s = c.s, mine = true, a = tonumber(c.a) or 0 }
        if type(c.n) == "string" and c.n ~= "" then item.n = c.n end
        local ah = listOf(c.ah)
        if ah then item.ah = ah; item.ahn = ahListName(c.t) end
        local w = listOf(c.w)
        if w then item.w = w elseif ah then item.w = ah end
        local ev = listOf(c.ev)
        if ev then item.ev = ev end
        mine[#mine + 1] = item
      end
    end
  end
  table.sort(mine, function(a, b) return a.a < b.a end)
  for _, i in ipairs(mine) do items[#items + 1] = i end
end

-- Any item with Auctionator searches (ah) gets an AH list button while it isn't done.
local function hasList(item) return type(item.ah) == "table" and #item.ah > 0 end
local AH_W = 64 -- the button and its gap

-- ---------- building (once, on first open) ----------
local function fs(parent, font, width)
  local f = parent:CreateFontString(nil, "ARTWORK", font)
  f:SetJustifyH("LEFT")
  if width then f:SetWidth(width) end
  return f
end

local function tooltip(owner, title, lines)
  GameTooltip:SetOwner(owner, "ANCHOR_RIGHT")
  GameTooltip:SetText(title, 1, 0.82, 0, 1, true)
  for _, l in ipairs(lines) do if l and l ~= "" then GameTooltip:AddLine(l, 1, 1, 1, true) end end
  GameTooltip:Show()
end

local refresh

local function makeHead(sec)
  local h = CreateFrame("Button", nil, content)
  h:SetSize(CW, 26)
  h.icon = h:CreateTexture(nil, "ARTWORK")
  h.icon:SetSize(14, 14)
  h.icon:SetPoint("LEFT", 2, 0)
  h.name = fs(h, "GameFontNormalLarge")
  h.name:SetPoint("LEFT", 22, 0)
  h.name:SetText(sec.name)
  h.count = fs(h, "GameFontHighlight")
  h.count:SetPoint("RIGHT", -2, 0)
  h.count:SetJustifyH("RIGHT")
  h:SetScript("OnClick", function()
    local closed = opt().clClosed or {}
    closed[sec.id] = not closed[sec.id] or nil
    opt().clClosed = closed
    refresh()
  end)
  h:SetScript("OnEnter", function(self) tooltip(self, sec.name, { sec.sub }) end)
  h:SetScript("OnLeave", function() GameTooltip:Hide() end)
  return h
end

local function makeRow(item)
  local r = CreateFrame("Frame", nil, content)
  r:SetWidth(CW)
  r:EnableMouse(true)
  r.cb = CreateFrame("CheckButton", nil, r, "UICheckButtonTemplate")
  r.cb:SetSize(24, 24)
  r.cb:SetPoint("TOPLEFT", -2, 2)
  r.title = fs(r, "GameFontHighlight", CW - 28)
  r.title:SetPoint("TOPLEFT", 26, -3)
  r.detail = fs(r, "GameFontHighlightSmall", CW - 28)
  r.detail:SetPoint("TOPLEFT", r.title, "BOTTOMLEFT", 0, -2)
  if hasList(item) then
    r.ah = CreateFrame("Button", nil, r, "UIPanelButtonTemplate")
    r.ah:SetSize(60, 20)
    r.ah:SetPoint("TOPRIGHT", 0, 0)
    r.ah:SetText("AH list")
    r.ah:SetScript("OnClick", function()
      if ns.shopping then ns.shopping.make(item) end
    end)
    r.ah:SetScript("OnEnter", function(self)
      local name = ns.shopping and ns.shopping.listName(item) or item.t
      local lines = { "Makes or refreshes the Auctionator shopping list \"" .. name .. "\": one search per item. A plain name search also finds a writ named after the item." }
      for _, n in ipairs(item.ah) do lines[#lines + 1] = "  " .. n end
      tooltip(self, "Auctionator", lines)
    end)
    r.ah:SetScript("OnLeave", function() GameTooltip:Hide() end)
  end
  r.cb:SetScript("OnClick", function(self)
    WarlockSixtyDB.checks = WarlockSixtyDB.checks or {}
    WarlockSixtyDB.checks[item.id] = { d = self:GetChecked() and true or false, a = nowS() * 1000 }
    foot:SetText("Saved. It reaches the phone when you log out or /reload.")
    refresh()
  end)
  r:SetScript("OnEnter", function(self)
    local lines = { item.n }
    if item.mine then lines[#lines + 1] = "Added on the checklist page." end
    if item.v then lines[#lines + 1] = "|cffe6c34dNot yet confirmed for Forever.|r" end
    if item.h then lines[#lines + 1] = "|cff9d9dffA suggested habit, not a game daily.|r" end
    if item.ev then lines[#lines + 1] = "|cff7ee35fTicks itself from the game.|r" end
    tooltip(self, item.t, lines)
  end)
  r:SetScript("OnLeave", function() GameTooltip:Hide() end)
  r.item = item
  return r
end

local function build()
  win = CreateFrame("Frame", "JBChecklist", UIParent)
  win:SetSize(W, H)
  win:SetFrameStrata("DIALOG")
  win:SetClampedToScreen(true)
  win:EnableMouse(true)
  win:SetMovable(true)
  win:RegisterForDrag("LeftButton")
  win:SetScript("OnDragStart", function(self) self:StartMoving() end)
  win:SetScript("OnDragStop", function(self)
    self:StopMovingOrSizing()
    local x, y = self:GetCenter()
    local ux, uy = UIParent:GetCenter()
    opt().clPos = { math.floor(x - ux), math.floor(y - uy) }
  end)
  -- Not in UISpecialFrames (Esc / the gamepad's back button): see the note in JB.lua.
  local bg = win:CreateTexture(nil, "BACKGROUND")
  bg:SetAllPoints()
  bg:SetColorTexture(0.06, 0.04, 0.10, 0.95)
  local edge = win:CreateTexture(nil, "BORDER")
  edge:SetPoint("TOPLEFT")
  edge:SetPoint("TOPRIGHT")
  edge:SetHeight(3)
  edge:SetColorTexture(0.53, 0.53, 0.93, 1)
  local close = CreateFrame("Button", nil, win, "UIPanelCloseButton")
  close:SetPoint("TOPRIGHT", 2, 2)

  local title = fs(win, "GameFontNormalLarge")
  title:SetPoint("TOPLEFT", 12, -12)
  title:SetText("|cff8788eeJB|r Level 60 checklist")
  summary = fs(win, "GameFontHighlightSmall", W - 24)
  summary:SetPoint("TOPLEFT", 12, -34)

  hideDone = CreateFrame("CheckButton", nil, win, "UICheckButtonTemplate")
  hideDone:SetSize(22, 22)
  hideDone:SetPoint("TOPLEFT", 8, -50)
  local hdText = fs(win, "GameFontHighlightSmall")
  hdText:SetPoint("LEFT", hideDone, "RIGHT", 2, 0)
  hdText:SetText("Hide done")
  hideDone:SetScript("OnClick", function(self) opt().clHide = self:GetChecked() and true or nil; refresh() end)

  -- The scroll frame template draws a scroll bar with arrows the gamepad cursor can click. If a
  -- client lacks it, a plain scroll frame still scrolls with the mouse wheel.
  local ok, sf = pcall(CreateFrame, "ScrollFrame", "JBChecklistScroll", win, "UIPanelScrollFrameTemplate")
  scroll = ok and sf or CreateFrame("ScrollFrame", nil, win)
  scroll:SetPoint("TOPLEFT", 12, -76)
  scroll:SetPoint("BOTTOMRIGHT", -30, 34)
  content = CreateFrame("Frame", nil, scroll)
  content:SetSize(CW, 1)
  scroll:SetScrollChild(content)
  if not ok then
    scroll:EnableMouseWheel(true)
    scroll:SetScript("OnMouseWheel", function(self, d)
      local max = math.max(0, content:GetHeight() - self:GetHeight())
      self:SetVerticalScroll(math.min(max, math.max(0, self:GetVerticalScroll() - d * 40)))
    end)
  end

  foot = fs(win, "GameFontDisableSmall", W - 24)
  foot:SetPoint("BOTTOMLEFT", 12, 10)

  loadItems()
  for _, sec in ipairs(ns.SECS or {}) do heads[sec.id] = makeHead(sec) end
  for g, name in ipairs(ns.GROUPS or {}) do
    groups[g] = fs(content, "GameFontNormalSmall")
    groups[g]:SetText(name)
    groups[g]:SetTextColor(unpack(COLORS.group))
  end
  groups.mine = fs(content, "GameFontNormalSmall")
  groups.mine:SetText("My tasks")
  groups.mine:SetTextColor(unpack(COLORS.group))
  for _, i in ipairs(items) do rows[i.id] = makeRow(i) end

  -- Once a minute while open: reset countdowns, and a day or week rolling over.
  local wait = 0
  win:SetScript("OnUpdate", function(_, e)
    wait = wait + e
    if wait >= 60 then wait = 0; refresh() end
  end)
  local p = opt().clPos
  win:SetPoint("CENTER", UIParent, "CENTER", p and p[1] or 0, p and p[2] or 40)
  win:Hide()
end

-- ---------- drawing ----------
local function rowText(r, item, done, t)
  local ev = ns.ev and ns.ev() or nil
  local tags = (item.v and TAG.v or "") .. (item.h and TAG.h or "") .. (R.autoAt(item, ev, t) > 0 and TAG.g or "")
  -- Nothing left to buy once it's done, so the AH list button goes and the text takes its room.
  local textW = CW - 28
  if r.ah then
    if done then r.ah:Hide() else r.ah:Show(); textW = textW - AH_W end
  end
  r.title:SetWidth(textW)
  r.detail:SetWidth(textW)
  r.title:SetText(item.t .. tags)
  r.title:SetTextColor(unpack(done and COLORS.done or COLORS.todo))
  r.cb:SetChecked(done)
  if item.w then
    local from, lines = R.since(item, t), {}
    for k, line in ipairs(item.w) do
      local got = item.ev and R.evAt(ev, item.ev[k], from) > 0
      -- WoW's fonts have no tick mark, so use the ready-check icons.
      lines[#lines + 1] = (got and "|TInterface\\RaidFrame\\ReadyCheck-Ready:12|t |cff7ee35f"
        or "|TInterface\\RaidFrame\\ReadyCheck-Waiting:12|t |cffcccccc") .. line .. "|r"
    end
    r.detail:SetText(table.concat(lines, "\n"))
    r.detail:Show()
  else
    r.detail:SetText("")
    r.detail:Hide()
  end
end

function refresh()
  if not win or not win:IsShown() then return end
  local t = nowS()
  local closed, hide = opt().clClosed or {}, opt().clHide
  hideDone:SetChecked(hide)
  local y, counts = 0, {}
  local function place(region, height)
    region:ClearAllPoints()
    region:SetPoint("TOPLEFT", content, "TOPLEFT", 0, -y)
    region:Show()
    y = y + height
  end
  for _, r in pairs(rows) do r:Hide() end
  for _, g in pairs(groups) do g:Hide() end
  for _, sec in ipairs(ns.SECS or {}) do
    local list, done = {}, 0
    local function add(i)
      local d = isDone(i, t)
      list[#list + 1] = { i = i, d = d }
      if d then done = done + 1 end
    end
    if sec.id == "once" then
      -- One-time items are shown by group, in group order, then the page's own tasks.
      for g = 1, #(ns.GROUPS or {}) do
        for _, i in ipairs(items) do if i.s == "once" and not i.mine and i.g == g then add(i) end end
      end
      for _, i in ipairs(items) do if i.s == "once" and i.mine then add(i) end end
    else
      for _, i in ipairs(items) do if i.s == sec.id then add(i) end end
    end
    counts[sec.id] = done .. "/" .. #list
    local h = heads[sec.id]
    local reset = sec.id == "daily" and R.nextDaily(t) or sec.id == "weekly" and R.nextWeekly(t)
    h.count:SetText(done .. "/" .. #list .. (reset and ("  |cffaaaaaaresets in " .. R.untilText(reset - t) .. "|r") or ""))
    h.icon:SetTexture(closed[sec.id] and "Interface\\Buttons\\UI-PlusButton-Up" or "Interface\\Buttons\\UI-MinusButton-Up")
    place(h, 28)
    if not closed[sec.id] then
      local lastGroup
      for _, e in ipairs(list) do
        if not (hide and e.d) then
          local g = e.i.mine and "mine" or e.i.g
          if sec.id == "once" and g and g ~= lastGroup and groups[g] then
            lastGroup = g
            y = y + 4
            place(groups[g], 16)
          end
          local r = rows[e.i.id]
          rowText(r, e.i, e.d, t)
          local height = math.max(24, r.title:GetStringHeight() + 8 + (r.detail:IsShown() and (r.detail:GetStringHeight() + 2) or 0))
          r:SetHeight(height)
          place(r, height + 2)
        end
      end
      y = y + 6
    end
  end
  content:SetHeight(math.max(1, y))
  summary:SetText(("%s  |  Today %s  ·  Week %s  ·  One-time %s"):format(
    (UnitName and UnitName("player")) or "?", counts.daily or "-", counts.weekly or "-", counts.once or "-"))
end

-- ---------- opening ----------
local function toggle()
  if not win then build() end
  if win:IsShown() then win:Hide(); return end
  if not ns.boardLoaded then
    foot:SetText("Restart WoW once to load synced web tasks (Board.lua).")
  elseif (fileBoard() and fileBoard().checks) or (svBoard() and svBoard().checks) then
    foot:SetText("Ticks from the phone are in. Yours reach it when you log out or /reload.")
  else
    foot:SetText("Ticks here reach the phone when you log out or /reload.")
  end
  win:Show()
  refresh()
end

-- A game record (a writ, a kill) redraws the window if it's open.
ns.changed = function() if win and win:IsShown() then refresh() end end

-- The key binding (Bindings.xml) calls this.
function JBChecklist_Toggle() toggle() end

ns.checklist = { toggle = toggle, refresh = refresh, isDone = isDone, recFor = recFor,
  allItems = function() if #items == 0 then loadItems() end; return items end,
  -- for tools/addon-sim.lua
  ui = function() return { win = win, rows = rows, heads = heads, hideDone = hideDone, foot = foot } end }
