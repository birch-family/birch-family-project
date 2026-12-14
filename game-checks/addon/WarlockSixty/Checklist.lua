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

local W, H = 780, 640
local CW = W - 48 -- content width, leaving room for the scroll bar if ever needed
local COL_GAP = 20
local COL_W = math.floor((CW - COL_GAP) / 2)
local COL_X = { 0, COL_W + COL_GAP }
local COLORS = {
  head = { 1, 0.82, 0 }, group = { 0.53, 0.53, 0.93 }, done = { 0.55, 0.55, 0.55 }, todo = { 1, 1, 1 },
}
local TAG = {
  v = " |cffe6c34dverify|r", h = " |cff9d9dffhabit|r", g = " |cff7ee35ffrom game|r",
}
local STANDINGS = {
  [1] = "Hated", [2] = "Hostile", [3] = "Unfriendly", [4] = "Neutral",
  [5] = "Friendly", [6] = "Honored", [7] = "Revered", [8] = "Exalted",
}
local RAID_IDS = { barrow = true, hyjal = true, onyraid = true }
local MOONCLOTH_HEADSUP = 4 * 3600 -- pop up with a heads-up badge within 4 hours of ready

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

local function moonclothInfo(t)
  local live = ns.live and ns.live() or nil
  local mc = live and live.mooncloth
  if type(mc) ~= "table" or not mc.known then return nil end
  local readyAt = tonumber(mc.readyAt) or 0
  local rem = readyAt - t
  if rem > MOONCLOTH_HEADSUP then return { status = "on-cd", rem = rem, checkedAt = tonumber(mc.checkedAt) or 0 } end
  if rem > 0 then return { status = "soon", rem = rem, checkedAt = tonumber(mc.checkedAt) or 0 } end
  return { status = "ready", rem = 0, checkedAt = tonumber(mc.checkedAt) or 0 }
end

local function isDone(item, t)
  if item.id == "mooncloth" then
    local mc = moonclothInfo(t)
    if mc then
      local rec = recFor(item.id)
      local recSec = rec and (rec.a or 0) / 1000 or 0
      -- Once within 4h (or ready), pop up automatically unless manually ticked after that state began.
      if mc.status == "on-cd" then
        if rec and rec.d == false and recSec > mc.checkedAt then return false end
        return true
      end
      return false
    end
  end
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
  -- Dynamic top-3 most profitable Tailoring / Engineering crafts (from Auctionator scan) on Daily tab.
  local live = ns.live and ns.live() or nil
  local profits = live and type(live.profits) == "table" and live.profits or nil
  if profits then
    local fmt = ns.fmtCopper or function(c) return tostring(c) .. "c" end
    for idx = 1, math.min(3, #profits) do
      local p = profits[idx]
      if type(p) == "table" and type(p.name) == "string" and p.name ~= "" then
        local ah = listOf(p.ah)
        local mats = listOf(p.mats)
        local id = p.id or ("profit-" .. idx)
        local demand = type(p.demand) == "string" and p.demand ~= "" and (" · " .. p.demand) or ""
        items[#items + 1] = {
          id = id,
          s = "daily",
          profitItem = true,
          t = ("Craft: %s (+%s)"):format(p.name, fmt(p.profit)),
          n = ("%s%s · Sell %s · Mats %s%s"):format(
            p.prof or "Craft", demand, fmt(p.sell), fmt(p.cost),
            mats and (" · " .. table.concat(mats, ", ")) or ""),
          profitDetail = ("|cff7ee35f+%s profit|r%s  |cffaaaaaa(%s · Mats: %s)|r"):format(
            fmt(p.profit), demand ~= "" and ("  |cff9dd9ff" .. p.demand .. "|r") or "",
            p.prof or "Craft", mats and table.concat(mats, ", ") or "?"),
          ah = ah,
          ahn = ah and ("JB: Craft " .. p.name) or nil,
        }
      end
    end
  end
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
  local hw = sec.id == "once" and CW or COL_W
  local h = CreateFrame("Button", nil, content)
  h:SetSize(hw, 24)
  h.icon = h:CreateTexture(nil, "ARTWORK")
  h.icon:SetSize(14, 14)
  h.icon:SetPoint("LEFT", 2, 0)
  h.name = fs(h, "GameFontNormalLarge")
  h.name:SetPoint("LEFT", 22, 0)
  h.name:SetText(sec.name)
  h.count = fs(h, "GameFontHighlightSmall")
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
  r:SetWidth(COL_W)
  r:EnableMouse(true)
  r.cb = CreateFrame("CheckButton", nil, r, "UICheckButtonTemplate")
  r.cb:SetSize(22, 22)
  r.cb:SetPoint("TOPLEFT", -2, 2)
  r.title = fs(r, "GameFontHighlight", COL_W - 26)
  r.title:SetPoint("TOPLEFT", 24, -2)
  r.detail = fs(r, "GameFontHighlightSmall", COL_W - 26)
  r.detail:SetPoint("TOPLEFT", r.title, "BOTTOMLEFT", 0, -1)
  if hasList(item) then
    r.ah = CreateFrame("Button", nil, r, "UIPanelButtonTemplate")
    r.ah:SetSize(60, 20)
    r.ah:SetPoint("TOPRIGHT", 0, 0)
    r.ah:SetText("AH list")
    r.ah:SetScript("OnClick", function()
      if ns.shopping and r.item then ns.shopping.make(r.item) end
    end)
    r.ah:SetScript("OnEnter", function(self)
      local it = r.item or item
      local name = ns.shopping and ns.shopping.listName(it) or it.t
      local lines = { "Makes or refreshes the Auctionator shopping list \"" .. name .. "\": one search per item. A plain name search also finds a writ named after the item." }
      for _, n in ipairs(it.ah or {}) do lines[#lines + 1] = "  " .. n end
      tooltip(self, "Auctionator", lines)
    end)
    r.ah:SetScript("OnLeave", function() GameTooltip:Hide() end)
  end
  r.cb:SetScript("OnClick", function(self)
    local it = r.item or item
    WarlockSixtyDB.checks = WarlockSixtyDB.checks or {}
    WarlockSixtyDB.checks[it.id] = { d = self:GetChecked() and true or false, a = nowS() * 1000 }
    foot:SetText("Saved. It reaches the phone when you log out or /reload.")
    refresh()
  end)
  r:SetScript("OnEnter", function(self)
    local it = r.item or item
    local lines = { it.n }
    if it.mine then lines[#lines + 1] = "Added on the checklist page." end
    if it.profitItem then lines[#lines + 1] = "|cff7ee35fAuto-picked from your latest Auctionator scan.|r" end
    if it.v then lines[#lines + 1] = "|cffe6c34dNot yet confirmed for Forever.|r" end
    if it.h then lines[#lines + 1] = "|cff9d9dffA suggested habit, not a game daily.|r" end
    if it.ev then lines[#lines + 1] = "|cff7ee35fTicks itself from the game.|r" end
    tooltip(self, it.t, lines)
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
  -- Not in UISpecialFrames (avoids Blizzard panel-manager taint); Esc and Steam Deck B (PAD2) close it directly.
  if ns.makeClosable then ns.makeClosable(win) end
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
    groups[g] = fs(content, "GameFontNormalSmall", COL_W)
    groups[g]:SetText(name)
    groups[g]:SetTextColor(unpack(COLORS.group))
  end
  groups.mine = fs(content, "GameFontNormalSmall", COL_W)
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
local function liveDetail(item, done, t)
  local live = ns.live and ns.live() or nil
  if item.profitDetail then return item.profitDetail end
  -- Reputation standing & X/Y progress
  if live and live.reps and live.reps[item.id] then
    local rep = live.reps[item.id]
    local st = rep.standing or 4
    local label = STANDINGS[st] or "Neutral"
    local color = st >= 7 and "|cff7ee35f" or (st >= 5 and "|cff6cc4ff" or "|cffbbbbbb")
    if st >= 8 then return color .. "Exalted|r" end
    return ("%s%s %d/%d|r"):format(color, label, rep.cur or 0, rep.max or 0)
  end
  -- Primary professions skill levels (e.g. Engineering 300/300 (done) · Tailoring 265/300)
  if item.id == "profs" and live and type(live.profs) == "table" and #live.profs > 0 then
    local parts = {}
    for _, p in ipairs(live.profs) do
      local rank, max = tonumber(p.rank) or 0, tonumber(p.max) or 300
      if rank >= 300 then
        parts[#parts + 1] = ("|cff7ee35f%s %d/%d (done)|r"):format(p.name, rank, max)
      else
        parts[#parts + 1] = ("|cffe6c34d%s %d/%d|r"):format(p.name, rank, max)
      end
    end
    return table.concat(parts, "  ·  ")
  end
  -- Seal of Ascension gems 1/2/3 (bags + bank)
  if item.id == "ubrs" and not done and live and type(live.seal) == "table" then
    local s = live.seal
    local got = (s.gem1 and 1 or 0) + (s.gem2 and 1 or 0) + (s.gem3 and 1 or 0)
    local function badge(have, label)
      return (have and "|TInterface\\RaidFrame\\ReadyCheck-Ready:11|t |cff7ee35f"
        or "|TInterface\\RaidFrame\\ReadyCheck-NotReady:11|t |cffff6060") .. label .. "|r"
    end
    local line = ("Gems %d/3: %s  %s  %s"):format(
      got, badge(s.gem1, "1:Spirestone"), badge(s.gem2, "2:Smolderthorn"), badge(s.gem3, "3:Bloodaxe"))
    if s.unadorned then line = line .. "  |cff7ee35f(+Seal)|r" end
    return line
  end
  -- Weekly raid lockouts (red when locked with X/Y bosses, green when unlocked or full cleared)
  if RAID_IDS[item.id] then
    local lk = live and live.raids and live.raids[item.id]
    if lk and lk.locked and (not lk.resetAt or lk.resetAt > t) then
      local p, tot = tonumber(lk.progress) or 0, tonumber(lk.total) or 0
      if tot > 0 and p >= tot then
        return ("|cff7ee35fCleared (%d/%d bosses)|r"):format(p, tot)
      end
      return ("|cffff5555Locked (%d/%s bosses)|r"):format(p, tot > 0 and tostring(tot) or "?")
    end
    return "|cff7ee35fUnlocked / Available|r"
  end
  -- Weekly quests (In Demand / Field of Honor)
  if item.id == "indemand" or item.id == "fieldhonor" then
    if done then return "|cff7ee35fCompleted this week|r" end
    local q = live and live.activeWeekly and live.activeWeekly[item.id]
    if q then return "|cffe6c34dIn log: " .. q .. "|r" end
  end
  -- Mooncloth 4-day Tailoring cooldown (pops up within 4 hours with heads-up badge)
  if item.id == "mooncloth" then
    local mc = moonclothInfo(t)
    if not mc then return "|cffbbbbbbOpen Tailoring once to sync CD|r" end
    if mc.status == "ready" then return "|cff7ee35fReady to craft! (4d cooldown up)|r" end
    if mc.status == "soon" then return "|cffe6c34dHeads up: ready in " .. R.untilText(mc.rem) .. "!|r" end
    return "|cffaaaaaaOn CD: " .. R.untilText(mc.rem) .. " remaining|r"
  end
  return nil
end

local function rowText(r, item, done, t)
  local ev = ns.ev and ns.ev() or nil
  local mc = item.id == "mooncloth" and moonclothInfo(t) or nil
  local mcTag = (mc and mc.status == "soon" and " |cffe6c34d<4h|r")
    or (mc and mc.status == "ready" and " |cff7ee35fREADY|r") or ""
  local tags = (item.v and TAG.v or "") .. (item.h and TAG.h or "") .. (R.autoAt(item, ev, t) > 0 and TAG.g or "") .. mcTag
  -- Nothing left to buy once it's done, so the AH list button goes and the text takes its room.
  local textW = COL_W - 26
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
    local info = liveDetail(item, done, t)
    if info and info ~= "" then
      r.detail:SetText(info)
      r.detail:Show()
    else
      r.detail:SetText("")
      r.detail:Hide()
    end
  end
end

function refresh()
  if not win or not win:IsShown() then return end
  local t = nowS()
  local closed, hide = opt().clClosed or {}, opt().clHide
  hideDone:SetChecked(hide)
  local counts = {}
  local function placeAt(region, x, y)
    region:ClearAllPoints()
    region:SetPoint("TOPLEFT", content, "TOPLEFT", x, -y)
    region:Show()
  end
  for _, r in pairs(rows) do r:Hide() end
  for _, g in pairs(groups) do g:Hide() end

  local function renderSimpleSec(secId, col)
    local x, y = COL_X[col], 0
    local list, done = {}, 0
    for _, i in ipairs(items) do
      if i.s == secId then
        local d = isDone(i, t)
        list[#list + 1] = { i = i, d = d }
        if d then done = done + 1 end
      end
    end
    counts[secId] = done .. "/" .. #list
    local h = heads[secId]
    if h then
      local reset = secId == "daily" and R.nextDaily(t) or secId == "weekly" and R.nextWeekly(t)
      h.count:SetText(done .. "/" .. #list .. (reset and ("  |cffaaaaaa" .. R.untilText(reset - t) .. "|r") or ""))
      h.icon:SetTexture(closed[secId] and "Interface\\Buttons\\UI-PlusButton-Up" or "Interface\\Buttons\\UI-MinusButton-Up")
      placeAt(h, x, y)
      y = y + 26
    end
    if not closed[secId] then
      for _, e in ipairs(list) do
        if not (hide and e.d) then
          local r = rows[e.i.id]
          rowText(r, e.i, e.d, t)
          local height = math.max(22, r.title:GetStringHeight() + 6 + (r.detail:IsShown() and (r.detail:GetStringHeight() + 2) or 0))
          r:SetHeight(height)
          placeAt(r, x, y)
          y = y + height + 2
        end
      end
      y = y + 4
    end
    return y
  end

  -- Top row: Daily (left column) and Weekly (right column) side by side.
  local yDaily = renderSimpleSec("daily", 1)
  local yWeekly = renderSimpleSec("weekly", 2)
  local yOnce = math.max(yDaily, yWeekly) + 6

  -- Bottom section: One-time full-width header, then groups balanced across both columns.
  local onceDone, onceTotal = 0, 0
  local grouped = {}
  local groupOrder = {}
  for g = 1, #(ns.GROUPS or {}) do groupOrder[#groupOrder + 1] = g end
  groupOrder[#groupOrder + 1] = "mine"
  for _, g in ipairs(groupOrder) do grouped[g] = {} end
  for _, i in ipairs(items) do
    if i.s == "once" then
      local d = isDone(i, t)
      onceTotal = onceTotal + 1
      if d then onceDone = onceDone + 1 end
      local g = i.mine and "mine" or i.g
      if grouped[g] then grouped[g][#grouped[g] + 1] = { i = i, d = d } end
    end
  end
  counts.once = onceDone .. "/" .. onceTotal
  local hOnce = heads.once
  if hOnce then
    hOnce.count:SetText(counts.once)
    hOnce.icon:SetTexture(closed.once and "Interface\\Buttons\\UI-PlusButton-Up" or "Interface\\Buttons\\UI-MinusButton-Up")
    placeAt(hOnce, 0, yOnce)
    yOnce = yOnce + 26
  end
  local colY = { yOnce, yOnce }
  if not closed.once then
    for _, g in ipairs(groupOrder) do
      local visible = {}
      for _, e in ipairs(grouped[g]) do
        if not (hide and e.d) then visible[#visible + 1] = e end
      end
      if #visible > 0 then
        local col = colY[1] <= colY[2] and 1 or 2
        local x, y = COL_X[col], colY[col]
        if groups[g] then
          placeAt(groups[g], x, y)
          y = y + 16
        end
        for _, e in ipairs(visible) do
          local r = rows[e.i.id]
          rowText(r, e.i, e.d, t)
          local height = math.max(22, r.title:GetStringHeight() + 6 + (r.detail:IsShown() and (r.detail:GetStringHeight() + 2) or 0))
          r:SetHeight(height)
          placeAt(r, x, y)
          y = y + height + 2
        end
        colY[col] = y + 6
      end
    end
  end
  content:SetHeight(math.max(1, colY[1], colY[2]))
  summary:SetText(("%s  |  Today %s  ·  Week %s  ·  One-time %s"):format(
    (UnitName and UnitName("player")) or "?", counts.daily or "-", counts.weekly or "-", counts.once or "-"))
end

-- ---------- opening ----------
local function toggle()
  if not win then build() end
  if win:IsShown() then win:Hide(); return end
  if ns.refreshLive then ns.refreshLive() end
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

local function reloadItems()
  loadItems()
  if not win then return end
  for _, i in ipairs(items) do
    local r = rows[i.id]
    if not r then
      rows[i.id] = makeRow(i)
    else
      r.item = i
      if hasList(i) and not r.ah then
        -- Rebuild row if an AH button is newly needed.
        r:Hide()
        rows[i.id] = makeRow(i)
      end
    end
  end
  if win:IsShown() then refresh() end
end

ns.checklist = { toggle = toggle, refresh = refresh, reload = reloadItems, isDone = isDone, recFor = recFor,
  allItems = function() loadItems(); return items end,
  -- for tools/addon-sim.lua
  ui = function() return { win = win, rows = rows, heads = heads, hideDone = hideDone, foot = foot } end }
