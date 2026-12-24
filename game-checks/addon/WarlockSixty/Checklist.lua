-- The level 60 checklist in game (part of JB Warlock Sixty): the page's sections, collapsible,
-- with the same items, notes, tags and reset rules. Tick or untick anything; it saves in
-- WarlockSixtyDB.checks and reaches the page with the next upload (log out or /reload). Ticks from
-- the page arrive at the next login (WarlockSixtyBoard, written by the Deck while WoW is closed).
-- The newest tick wins, wherever it was made.
--
-- On a Hunter it shows the Hunter leveling route instead (ns.HUNTER, see Hunter.lua): quest hubs
-- with "done/total" counts from the game's quest log. A Hunter's ticks stay on that character
-- (they never reach the Warlock's checklist or the page). Click a hub for its quests.
--
-- Any other class gets what isn't about one character: the crafts worth making for the professions it
-- has, and the routes of the ones ns.PROFS covers. Its ticks stay on it too. The header (quest mob
-- sound, what's watched, marker opacity, Hunt list) is the same on every class.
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

local titleText
local win, scroll, content, summary, foot, hideDone
local qSound, qStatus, plateText, opacity, huntBtn, portalsBtn -- nearby quest mob sound on/off, what it watches, the nameplate range now, the quest markers' opacity, the hunt list, Mage Portals
local profitBar, profitBarTitle, profitTrackerBtn, profitEmpty, profitMore, undercutStrip, undercutText
-- AH craft rows shown under Daily (left column); the rest (6-10) go in the right column under Weekly.
local PROFIT_LEFT = 5
local chartWin, chartSummary, chartTotals, chartEmpty, chartZero, chartMaxLbl, chartZeroLbl, chartMinLbl
local chartCols = {}
local heads, groups, rows = {}, {}, {}
local items = {}
-- The Hunter route's quest list for one hub, opened by clicking the hub's row.
local questWin, questTitle, questBody

-- On a Hunter: the leveling route instead of the level 60 list (decided when the window is built;
-- the class can't change without a new login, which reloads everything).
local function hunterMode() return ns.hunter ~= nil and ns.hunter.active() end
local hunter = false
local alt = false -- any class but the Warlock: its own ticks, none of the Warlock's items
local ALT_SECS = {
  { id = "daily", name = "Crafts worth making", sub = "From this character's Tailoring, Engineering or Leatherworking. Filled by an Auctionator Full Scan." },
  { id = "once", name = "Professions", sub = "Leatherworking and Enchanting 1-300, once learned. Click one for its next crafts." },
}
local function setMode()
  hunter = hunterMode()
  alt = ns.hunter ~= nil and ns.hunter.own()
end
local function secsList() return hunter and ns.HUNTER.SECS or alt and ALT_SECS or ns.SECS or {} end
local function groupsList() return hunter and ns.HUNTER.GROUPS or alt and {} or ns.GROUPS or {} end
local function leather() return ns.hunter ~= nil and ns.hunter.prof.leather() end
local function hasSec(id)
  for _, sec in ipairs(secsList()) do if sec.id == id then return true end end
  return false
end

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

-- Profession routes belong to one character, so their ticks do too, also on the Warlock.
local ownId = {}
for _, i in ipairs(ns.HUNTER and ns.HUNTER.ITEMS or {}) do if i.prof then ownId[i.id] = true end end

local function recFor(id)
  if alt or ownId[id] then return ns.hunter.checks()[id] end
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
  -- A Hunter hub is done when every quest to take there is turned in (or ticked by hand).
  if item.qs and ns.hunter then
    local done, total = ns.hunter.progress(item)
    if total > 0 and done >= total then return true end
  end
  -- A profession route is done at 300.
  if item.prof and ns.hunter and ns.hunter.prof.skill(item.prof) >= 300 then return true end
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

-- Leather crafts to disenchant (Disenchant.lua), from the last Full Scan.
local function addDisenchants()
  local c = ns.live and ns.live()
  local fmt = ns.fmtCopper or function(v) return tostring(v) .. "c" end
  for _, p in ipairs(ns.de and leather() and c and type(c.dePicks) == "table" and c.dePicks or {}) do
    local n = ns.de.BATCH
    local ah, ahq = listOf(p.ah), nil
    if ah and ns.shopping then ah, ahq = ns.shopping.splitCounts(ah, p.ahq) end
    items[#items + 1] = {
      id = p.id, itemId = p.itemId, s = "daily", profitItem = true, de = true,
      t = ("%dx %s (+%s)"):format(n, p.name, fmt(p.profit)),
      n = ("%s%d crafts, disenchanted: %s. Materials %s (%s). The shards sell for %s after the 5%% AH cut.%s%s Prices are the lowest listing in the last Full Scan, so buying a lot costs more."):format(
        p.learn and "You don't know this recipe yet. " or "", n, p.out, fmt(p.cost), table.concat(listOf(p.mats) or {}, ", "), fmt(p.rev),
        p.low and (" An unlucky batch (1 in 10) makes %s or less."):format(fmt(p.low)) or "",
        p.whole and (" Selling one as it is would bring %s, more than its shards, if it sells."):format(fmt(p.whole)) or ""),
      profitDetail = ("|cffe69d5cCost %s|r · |cff9dd9ffSell %s|r · %s%s%s"):format(fmt(p.cost), fmt(p.rev), p.out,
        p.demand and ("  |cffaaaaaa" .. p.demand .. "|r") or "",
        (p.learn and "\n|cffff9933Not learned yet: worth buying the pattern|r" or "") .. (p.whole and ("\n|cffe6c34dSells whole for %s each|r"):format(fmt(p.whole)) or "")),
      ah = ah, ahq = ahq, ahn = ah and ("JB: %dx %s"):format(n, p.name) or nil,
    }
  end
end

local addPageItems, addProfits

-- What this character's checklist lists. The Warlock: the page's items and the tasks added on it ("My
-- tasks"). A Hunter: its route. Then for every class: the professions it has learned, and its crafts.
local function loadItems()
  items = {}
  setMode()
  if hunter then
    for _, i in ipairs(ns.HUNTER.ITEMS or {}) do items[#items + 1] = i end
  else
    if not alt then addPageItems() end
    for _, i in ipairs(ns.HUNTER and ns.HUNTER.ITEMS or {}) do
      if i.prof and select(3, ns.hunter.prof.skill(i.prof)) then items[#items + 1] = i end
    end
  end
  addDisenchants()
  addProfits()
end

function addPageItems()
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

function addProfits()
  -- Dynamic profitable Tailoring / Engineering crafts (from Auctionator full scan) on Daily tab:
  -- up to 5 unchecked crafts plus any manually checked crafts from today.
  local live = ns.live and ns.live() or nil
  local profits = live and type(live.profits) == "table" and live.profits or nil
  if profits then
    local fmt = ns.fmtCopper or function(c) return tostring(c) .. "c" end
    for idx = 1, math.min(20, #profits) do
      local p = profits[idx]
      if type(p) == "table" and type(p.name) == "string" and p.name ~= "" then
        local itemId = tonumber(p.itemId) or nil
        local displayName = p.name
        if itemId and displayName:match("^Item %d+$") and ns.resolveItemName then
          local resolved = ns.resolveItemName(itemId)
          if resolved and resolved ~= "" then displayName = resolved; p.name = resolved end
        end
        local ah, ahq = listOf(p.ah), nil
        if ah and ns.shopping then ah, ahq = ns.shopping.splitCounts(ah, p.ahq) end
        local mats = listOf(p.mats)
        local id = p.id or (itemId and ("profit-" .. tostring(itemId))) or ("profit-" .. idx)
        local demand = type(p.demand) == "string" and p.demand ~= "" and p.demand or ""
        local cost = tonumber(p.cost) or 0
        local netRev = cost + (tonumber(p.profit) or 0)
        items[#items + 1] = {
          id = id,
          itemId = itemId,
          s = "daily",
          profitItem = true,
          t = ("Craft: %s (+%s)"):format(displayName, fmt(p.profit)),
          n = ("%s%s · Cost %s · Net rev %s (Sell %s -5%% AH)%s"):format(
            p.prof or "Craft", demand ~= "" and (" · " .. demand) or "",
            fmt(cost), fmt(netRev), fmt(p.sell),
            mats and (" · Mats: " .. table.concat(mats, ", ")) or ""),
          profitDetail = ("|cffe69d5cCost %s|r · |cff9dd9ffRev %s|r%s  |cffaaaaaa(%s)|r"):format(
            fmt(cost), fmt(netRev),
            demand ~= "" and ("  |cffcccccc" .. demand .. "|r") or "",
            p.prof or "Craft"),
          ah = ah,
          ahq = ahq,
          ahn = ah and ("JB: Craft " .. displayName) or nil,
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
local toggleProfitChart, refreshProfitChart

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
  if hasList(item) or item.prof then
    r.ah = CreateFrame("Button", nil, r, "UIPanelButtonTemplate")
    r.ah:SetSize(60, 20)
    r.ah:SetPoint("TOPRIGHT", 0, 0)
    r.ah:SetText("AH list")
    r.ah:SetScript("OnClick", function()
      local it = r.item or item
      if it.prof then ns.hunter.prof.shop(it)
      elseif ns.shopping then ns.shopping.make(it) end
    end)
    r.ah:SetScript("OnEnter", function(self)
      local it = r.item or item
      if it.prof then return ns.checklist.profAhTip(self, it) end
      local name = ns.shopping and ns.shopping.listName(it) or it.t
      local lines = { "Makes or refreshes the Auctionator shopping list \"" .. name .. "\": one search per item. A plain name search also finds a writ named after the item." }
      for _, n in ipairs(it.ah or {}) do lines[#lines + 1] = "  " .. n end
      tooltip(self, "Auctionator", lines)
    end)
    r.ah:SetScript("OnLeave", function() GameTooltip:Hide() end)
  end
  r.cb:SetScript("OnClick", function(self)
    local it = r.item or item
    local rec = { d = self:GetChecked() and true or false, a = nowS() * 1000 }
    if alt or ownId[it.id] then
      ns.hunter.checks()[it.id] = rec
      foot:SetText("Saved on this character.")
    else
      WarlockSixtyDB.checks = WarlockSixtyDB.checks or {}
      WarlockSixtyDB.checks[it.id] = rec
      foot:SetText("Saved. It reaches the phone when you log out or /reload.")
    end
    refresh()
  end)
  if item.qs or item.prof then
    -- Click a Hunter hub for its quests (which to take, which to skip and why), or a profession
    -- for its next crafts.
    r:SetScript("OnMouseUp", function() if ns.checklist.showQuests then ns.checklist.showQuests(r.item or item) end end)
  end
  r:SetScript("OnEnter", function(self)
    local it = r.item or item
    local lines = { it.n }
    if it.mine then lines[#lines + 1] = "Added on the checklist page." end
    if it.profitItem then
      lines[#lines + 1] = "|cff7ee35fAuto-picked from your latest Auctionator Full Scan.|r"
      if it.itemId and ns.itemAhMetrics then
        local fmt = ns.fmtCopper or function(c) return tostring(c) .. "c" end
        local m = ns.itemAhMetrics(it.itemId, nowS())
        local pSign = m.profit > 0 and "+" or ""
        lines[#lines + 1] = ("|cff9dd9ffMy AH today:|r %d active · %d sold · Made %s · Est. cost %s · Profit %s%s"):format(
          m.active, m.sold, fmt(m.rev), fmt(m.cost), pSign, fmt(m.profit))
        if m.undercutBy and m.undercutBy > 0 then
          local uShort = ns.formatUndercutShort and ns.formatUndercutShort(m.undercutQty, m.undercutBy) or ("-" .. fmt(m.undercutBy))
          local lowP = math.max(0, (m.myPrice or 0) - m.undercutBy)
          lines[#lines + 1] = ("|cffff9933Undercut:|r %s (Yours %s · Lowest %s)"):format(uShort, fmt(m.myPrice or 0), fmt(lowP))
        end
      end
    end
    if it.v then lines[#lines + 1] = "|cffe6c34dNot yet confirmed for Forever.|r" end
    if it.h then lines[#lines + 1] = "|cff9d9dffA suggested habit, not a game daily.|r" end
    if it.ev or it.qs then lines[#lines + 1] = "|cff7ee35fTicks itself from the game.|r" end
    if it.qs then lines[#lines + 1] = "|cff9dd9ffClick for the quests to take and skip.|r" end
    if it.prof then lines[#lines + 1] = "|cff9dd9ffClick for the next crafts and what to buy. Ticks itself at 300.|r" end
    tooltip(self, it.t, lines)
  end)
  r:SetScript("OnLeave", function() GameTooltip:Hide() end)
  r.item = item
  return r
end

local QW = 400 -- quest list width

local function buildQuestWin()
  questWin = CreateFrame("Frame", "JBChecklistQuests", UIParent)
  questWin:SetSize(QW, 200)
  questWin:SetFrameStrata("DIALOG")
  questWin:SetFrameLevel((win:GetFrameLevel() or 1) + 20)
  questWin:SetClampedToScreen(true)
  questWin:EnableMouse(true)
  questWin:SetPoint("TOPLEFT", win, "TOPRIGHT", 4, 0)
  local bg = questWin:CreateTexture(nil, "BACKGROUND")
  bg:SetAllPoints()
  bg:SetColorTexture(0.06, 0.04, 0.10, 0.97)
  local edge = questWin:CreateTexture(nil, "BORDER")
  edge:SetPoint("TOPLEFT")
  edge:SetPoint("TOPRIGHT")
  edge:SetHeight(3)
  edge:SetColorTexture(0.53, 0.53, 0.93, 1)
  local close = CreateFrame("Button", nil, questWin, "UIPanelCloseButton")
  close:SetPoint("TOPRIGHT", 2, 2)
  questTitle = fs(questWin, "GameFontNormal", QW - 40)
  questTitle:SetPoint("TOPLEFT", 12, -12)
  questBody = fs(questWin, "GameFontHighlightSmall", QW - 24)
  questBody:SetPoint("TOPLEFT", 12, -36)
  -- Professions: the Auctionator list of the next crafts' materials.
  questWin.ah = CreateFrame("Button", nil, questWin, "UIPanelButtonTemplate")
  questWin.ah:SetSize(120, 22)
  questWin.ah:SetPoint("BOTTOMRIGHT", -10, 10)
  questWin.ah:SetText("AH list")
  questWin.ah:SetScript("OnClick", function() if questWin.item and questWin.item.prof then ns.hunter.prof.shop(questWin.item) end end)
  questWin.ah:SetScript("OnEnter", function(self) if questWin.item and questWin.item.prof then ns.checklist.profAhTip(self, questWin.item) end end)
  questWin.ah:SetScript("OnLeave", function() GameTooltip:Hide() end)
  questWin.ah:Hide()
  questWin:Hide()
end

local DONE_ICON = "|TInterface\\RaidFrame\\ReadyCheck-Ready:12|t "
local OPEN_ICON = "|TInterface\\RaidFrame\\ReadyCheck-Waiting:12|t "
local SKIP_ICON = "|TInterface\\RaidFrame\\ReadyCheck-NotReady:12|t "

-- The lines of a Hunter hub's quest list: what to take (done ones ticked), then what to skip.
local function questLines(item)
  local lines, skips = {}, {}
  local done, total = ns.hunter.progress(item)
  lines[#lines + 1] = ("|cffffd100Take (%d/%d done)|r"):format(done, total)
  for _, q in ipairs(item.qs or {}) do
    local note = q.n and ("  |cffaaaaaa" .. q.n .. "|r") or ""
    if q.take then
      if ns.hunter.questDone(q.q) then
        lines[#lines + 1] = DONE_ICON .. "|cff7ee35f" .. q.t .. "|r" .. note
      else
        lines[#lines + 1] = OPEN_ICON .. "|cffffffff" .. q.t .. "|r" .. note .. (q.v and " |cffe6c34d(verify)|r" or "")
      end
    else
      skips[#skips + 1] = SKIP_ICON .. "|cffbbbbbb" .. q.t .. "|r  |cffaaaaaa" .. (q.n or "") .. "|r"
    end
  end
  if #skips > 0 then
    lines[#lines + 1] = " "
    lines[#lines + 1] = "|cffff9933Skip|r"
    for _, l in ipairs(skips) do lines[#lines + 1] = l end
  end
  return lines
end

-- A profession's skill, its step and the next ones with what each still needs (have/need, green
-- once you have it all), then what the AH list button buys.
local function profLines(item)
  local P = ns.hunter.prof
  local d = ns.PROFS and ns.PROFS[item.prof]
  if not d then return { "No route for this profession." } end
  local rank, cap, learned = P.skill(item.prof)
  local lines = {}
  if not learned then
    lines[#lines + 1] = "|cffe6c34dNot learned yet.|r Learn " .. d.name .. " at its trainer (Thunder Bluff or Orgrimmar), then come back here."
  else
    lines[#lines + 1] = ("|cffffd100%s %d/%d|r"):format(d.name, rank, cap > 0 and cap or 300)
    local capNote = P.capNote(rank, cap)
    if capNote then lines[#lines + 1] = "|cffff9933" .. capNote .. "|r" end
  end
  if rank >= 300 then
    lines[#lines + 1] = "|cff7ee35fDone: 300.|r"
    return lines
  end
  local steps, shop = P.next(item.prof, rank)
  for k, e in ipairs(steps) do
    local s = e.step
    lines[#lines + 1] = " "
    local count = ""
    if s.n > 0 then
      if k == 1 and e.left < s.n then count = (" x%d |cffaaaaaa(of %d)|r"):format(e.left, s.n)
      elseif (s.safe or 0) > s.n then count = (" x%d |cffaaaaaa(%d to be safe)|r"):format(e.left, s.safe)
      else count = (" x%d"):format(e.left) end
    end
    lines[#lines + 1] = (k == 1 and OPEN_ICON or "      ") .. ("|cffaaaaaa%d-%d|r  |cffffffff%s|r%s  |cffaaaaaa%s|r"):format(s.from, s.to, s.t, count, s.src)
    local parts, rodParts = {}, {}
    for _, m in ipairs(e.mats) do
      local got = m.have >= m.need
      local into = m.tool and rodParts or parts
      if m.vendor then
        into[#into + 1] = ("|cffbbbbbb%s %d (vendor%s)|r"):format(m.t, m.need, m.have > 0 and (", have " .. m.have) or "")
      else
        into[#into + 1] = ("|cff%s%s %d|r |cffaaaaaa(have %d)|r"):format(got and "7ee35f" or "ffffff", m.t, m.need, m.have)
      end
    end
    if #parts > 0 then lines[#lines + 1] = "      " .. table.concat(parts, "  ·  ") end
    if e.rod then
      lines[#lines + 1] = ("      |cffe6c34dMake a %s first|r (once, keep it in your bags): "):format(s.tool.t) .. table.concat(rodParts, "  ·  ")
    end
    if s.note then lines[#lines + 1] = "      |cffaaaaaa" .. s.note .. "|r" end
  end
  lines[#lines + 1] = " "
  if #shop == 0 then
    lines[#lines + 1] = "|cff7ee35fNothing to buy at the Auction House for these: you have it all.|r"
  else
    local parts = {}
    for _, e in ipairs(shop) do parts[#parts + 1] = ("%s %d"):format(e.t, e.buy) end
    lines[#lines + 1] = "|cffffd100To buy:|r " .. table.concat(parts, ", ")
  end
  return lines
end

local function panelLines(item)
  if item.prof then return profLines(item) end
  return questLines(item)
end

local function drawPanel(item)
  questTitle:SetText(item.prof and (item.t .. ": next crafts") or item.t)
  questBody:SetText(table.concat(panelLines(item), "\n"))
  questWin.ah:SetShown(item.prof ~= nil)
  questWin:SetHeight(questBody:GetStringHeight() + (item.prof and 84 or 52))
end

local function showQuests(item)
  if not win or not item or not (item.qs or item.prof) then return end
  if not questWin then buildQuestWin() end
  if questWin:IsShown() and questWin.item == item then questWin:Hide(); return end
  questWin.item = item
  drawPanel(item)
  questWin:Show()
end

-- The tooltip of a profession's AH list button: what the list will buy.
local function profAhTip(owner, item)
  local list, shop = ns.hunter.prof.list(item)
  local lines = {}
  if not list then return end
  lines[1] = ("Makes or refreshes the Auctionator shopping list \"%s\": the next crafts' materials you don't have yet, by exact name and count. Thread, dye and salt come from vendors, so they're left off."):format(list.ahn)
  for _, e in ipairs(shop) do lines[#lines + 1] = ("  %s: buy %d (need %d, have %d)"):format(e.t, e.buy, e.need, e.have) end
  if #shop == 0 then lines[#lines + 1] = "|cff7ee35fNothing to buy: you have it all.|r" end
  tooltip(owner, "Auctionator", lines)
end

local function build()
  setMode()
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
  -- Not in UISpecialFrames (avoids Blizzard panel-manager taint); Esc and Steam Deck B (PAD2) close chart first, then checklist.
  if ns.makeClosable then
    ns.makeClosable(win, function()
      if questWin and questWin:IsShown() then questWin:Hide()
      elseif chartWin and chartWin:IsShown() then chartWin:Hide() else win:Hide() end
    end)
  end
  win:HookScript("OnHide", function() if questWin then questWin:Hide() end end)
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
  titleText = title
  local class = UnitClass and UnitClass("player")
  title:SetText("|cff8788eeJB|r " .. (hunter and "Hunter leveling" or alt and tostring(class or "Alt") .. " checklist" or "Level 60 checklist"))
  summary = fs(win, "GameFontHighlightSmall", W - 24)
  summary:SetPoint("TOPLEFT", 12, -34)

  hideDone = CreateFrame("CheckButton", nil, win, "UICheckButtonTemplate")
  hideDone:SetSize(22, 22)
  hideDone:SetPoint("TOPLEFT", 8, -50)
  local hdText = fs(win, "GameFontHighlightSmall")
  hdText:SetPoint("LEFT", hideDone, "RIGHT", 2, 0)
  hdText:SetText("Hide done")
  hideDone:SetScript("OnClick", function(self) opt().clHide = self:GetChecked() and true or nil; refresh() end)

  -- Every class: on/off for the nearby quest mob sound (Hunter.lua)
  if ns.hunter and ns.hunter.map then
    local M = ns.hunter.map
    local function toggle(key, label, tip, x)
      local cb = CreateFrame("CheckButton", nil, win, "UICheckButtonTemplate")
      cb:SetSize(22, 22)
      cb:SetPoint("TOPLEFT", x, -50)
      local t = fs(win, "GameFontHighlightSmall")
      t:SetPoint("LEFT", cb, "RIGHT", 2, 0)
      t:SetText(label)
      cb:SetChecked(not (opt()[key] == true))
      cb:SetScript("OnClick", function(self) M.set(key, self:GetChecked() and true or false) end)
      cb:SetScript("OnEnter", function(self) tooltip(self, label, { tip }) end)
      cb:SetScript("OnLeave", function() if GameTooltip then GameTooltip:Hide() end end)
      return cb
    end
    qSound = toggle("qSoundOff", "Quest mob sound", "A short sound when a mob your open quests want comes near (its nameplate shows, or you mouse over or target it). Once per mob, not in combat.", 110)
    -- what they're watching, so a quiet session says why (hover for each objective)
    qStatus = CreateFrame("Button", nil, win)
    qStatus:SetPoint("TOPLEFT", 250, -50)
    qStatus:SetSize(W - 430, 22)
    local st = fs(qStatus, "GameFontHighlightSmall", W - 430)
    st:SetPoint("LEFT")
    st:SetJustifyH("LEFT")
    qStatus.text = st
    -- the nameplate range as the game has it now
    plateText = CreateFrame("Button", nil, win)
    plateText:SetPoint("TOPRIGHT", -12, -50)
    plateText:SetSize(160, 22)
    local pt = fs(plateText, "GameFontHighlightSmall", 160)
    pt:SetPoint("RIGHT")
    pt:SetJustifyH("RIGHT")
    plateText.text = pt
    local function plates()
      local d, max = M.plateRange()
      if M.platesOff() then return "|cffff6060Nameplates off (V)|r" .. (d and (" · %d yd"):format(d) or "") end
      if not d then return "|cffaaaaaaNameplates: no range setting|r" end
      return ("Nameplates: %s%d yd%s|r"):format(max == true and "|cff7ee35f" or max == false and "|cffff9933" or "|cffffffff", d, max == true and " (max)" or "")
    end
    plateText:SetScript("OnEnter", function(self)
      tooltip(self, "Nameplate range", { "How far away nameplates show, so how far off quest mobs are marked. The addon raises it to the most WoW takes the first time you open this window after logging in (not in combat), and says so in chat.", ns.hunter.map.plateNote() })
    end)
    plateText:SetScript("OnLeave", function() if GameTooltip then GameTooltip:Hide() end end)
    -- it can change while this is open (another addon, a console command)
    pcall(plateText.RegisterEvent, plateText, "CVAR_UPDATE")
    plateText:SetScript("OnEvent", function() if win:IsShown() then local okP, t = pcall(plates); if okP then pt:SetText(t) end end end)
    local function update()
      if not win:IsShown() then return end
      local okP, range = pcall(plates)
      pt:SetText(okP and range or "")
      local ok, text = pcall(M.status)
      st:SetText(ok and text or "|cffff6060Quest mob status failed|r")
    end
    qStatus:SetScript("OnEnter", function(self)
      local ok, _, lines = pcall(M.status)
      tooltip(self, "Quest mobs watched", ok and lines or {})
    end)
    qStatus:SetScript("OnLeave", function() if GameTooltip then GameTooltip:Hide() end end)
    M.onStatus = update
    win:HookScript("OnShow", update)

    -- how see-through the quest markers are (Hunt.lua). A plain slider: no template to be missing.
    if ns.hunt then
      opacity = CreateFrame("Slider", nil, win)
      opacity:SetSize(130, 16)
      opacity:SetPoint("TOPRIGHT", -36, -13)
      opacity:SetOrientation("HORIZONTAL")
      local groove = opacity:CreateTexture(nil, "BACKGROUND")
      groove:SetPoint("LEFT"); groove:SetPoint("RIGHT"); groove:SetHeight(4)
      groove:SetColorTexture(1, 1, 1, 0.25)
      opacity:SetThumbTexture("Interface\\Buttons\\UI-SliderBar-Button-Horizontal")
      opacity:SetMinMaxValues(10, 100)
      opacity:SetValueStep(5)
      if opacity.SetObeyStepOnDrag then opacity:SetObeyStepOnDrag(true) end
      opacity.label = fs(win, "GameFontHighlightSmall")
      opacity.label:SetPoint("RIGHT", opacity, "LEFT", -8, 0)
      opacity.icon = win:CreateTexture(nil, "ARTWORK") -- a sample, for when no quest mob is near
      opacity.icon:SetSize(18, 18)
      opacity.icon:SetPoint("RIGHT", opacity.label, "LEFT", -5, 0)
      opacity.icon:SetTexture("Interface\\Icons\\INV_Sword_04")
      local function show()
        local a = ns.hunt.opacity()
        opacity.label:SetText(("Marker opacity %d%%"):format(a * 100 + 0.5))
        opacity.icon:SetAlpha(a)
      end
      opacity:SetValue(ns.hunt.opacity() * 100)
      show()
      opacity:SetScript("OnValueChanged", function(_, v) ns.hunt.setOpacity(v / 100); show() end)
      opacity:EnableMouseWheel(true)
      opacity:SetScript("OnMouseWheel", function(self, d) self:SetValue(math.max(10, math.min(100, self:GetValue() + d * 5))) end)
      opacity:SetScript("OnEnter", function(self)
        tooltip(self, "Marker opacity", { "How solid the icons and beams over quest mobs, quest items and loot are. They change as you drag. Mobs on your hunt list and rare mobs stay fully solid. To turn the icons off, open the Hunt list." })
      end)
      opacity:SetScript("OnLeave", function() if GameTooltip then GameTooltip:Hide() end end)
    end
    if ns.hunt then
      local okH, hb = pcall(CreateFrame, "Button", nil, win, "UIPanelButtonTemplate")
      huntBtn = okH and hb or CreateFrame("Button", nil, win)
      huntBtn:SetSize(86, 20)
      huntBtn:SetPoint("RIGHT", opacity.icon, "LEFT", -12, 0)
      huntBtn:SetText("Hunt list")
      huntBtn:SetScript("OnClick", function() ns.hunt.toggleWindow() end)
      huntBtn:SetScript("OnEnter", function(self)
        tooltip(self, "Hunt list", { "Pick named mobs to watch for: an alarm, a big skull over them and a line to them when they come near. Also the settings for the icons over quest mobs and quest items." })
      end)
      huntBtn:SetScript("OnLeave", function() if GameTooltip then GameTooltip:Hide() end end)
      local okP, pb = pcall(CreateFrame, "Button", nil, win, "UIPanelButtonTemplate")
      portalsBtn = okP and pb or CreateFrame("Button", nil, win)
      portalsBtn:SetSize(118, 20)
      portalsBtn:SetPoint("RIGHT", huntBtn, "LEFT", -6, 0)
      portalsBtn:SetScript("OnClick", function() if ns.openPortals then ns.openPortals(win) end end)
      portalsBtn:SetScript("OnEnter", function(self)
        tooltip(self, "Mage Portals", { "Finds you a mage for a portal between Orgrimmar, Undercity and Thunder Bluff. On a mage: finds the people who need one." })
      end)
      portalsBtn:SetScript("OnLeave", function() if GameTooltip then GameTooltip:Hide() end end)
    end
  end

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
  for _, sec in ipairs(secsList()) do heads[sec.id] = makeHead(sec) end
  for g, name in ipairs(groupsList()) do
    groups[g] = fs(content, "GameFontNormalSmall", COL_W)
    groups[g]:SetText(name)
    groups[g]:SetTextColor(unpack(COLORS.group))
  end
  groups.mine = fs(content, "GameFontNormalSmall", COL_W)
  groups.mine:SetText("My tasks")
  groups.mine:SetTextColor(unpack(COLORS.group))
  groups.prof = fs(content, "GameFontNormalSmall", COL_W)
  groups.prof:SetText("Professions")
  groups.prof:SetTextColor(unpack(COLORS.group))

  profitBar = CreateFrame("Frame", nil, content)
  profitBar:SetSize(COL_W, 24)
  profitBarTitle = fs(profitBar, "GameFontNormalSmall", COL_W - 104)
  profitBarTitle:SetPoint("LEFT", 0, 0)
  profitBarTitle:SetText("AH Craft Profits")
  profitBarTitle:SetTextColor(unpack(COLORS.group))
  profitTrackerBtn = CreateFrame("Button", "JBProfitTrackerButton", profitBar, "UIPanelButtonTemplate")
  profitTrackerBtn:SetSize(98, 20)
  profitTrackerBtn:SetPoint("RIGHT", 0, 0)
  profitTrackerBtn:SetText("Profit tracker")
  profitTrackerBtn:SetScript("OnClick", function() toggleProfitChart() end)
  profitTrackerBtn:SetScript("OnEnter", function(self)
    tooltip(self, "Daily AH Profit Tracker", {
      "Opens a daily bar chart tracking how much gold you spent, made, and profited each day.",
      "Updated automatically from AH purchases, deposits, crafting vendor mats, and AH sales.",
    })
  end)
  profitTrackerBtn:SetScript("OnLeave", function() GameTooltip:Hide() end)
  profitEmpty = fs(content, "GameFontDisableSmall", COL_W)
  profitEmpty:SetText("Run an Auctionator Full Scan to populate the top 10 crafts.")
  profitEmpty:Hide()
  profitMore = fs(content, "GameFontNormalSmall", COL_W)
  profitMore:SetTextColor(unpack(COLORS.group))
  profitMore:Hide()

  undercutStrip = CreateFrame("Frame", nil, content)
  undercutStrip:SetWidth(COL_W)
  undercutStrip:EnableMouse(true)
  local uBg = undercutStrip:CreateTexture(nil, "BACKGROUND")
  uBg:SetAllPoints()
  uBg:SetColorTexture(0.32, 0.16, 0.04, 0.55)
  undercutText = fs(undercutStrip, "GameFontHighlightSmall", COL_W - 12)
  undercutText:SetPoint("TOPLEFT", 6, -4)
  undercutStrip:SetScript("OnEnter", function(self)
    local list = self.list or {}
    if #list == 0 then return end
    local fmt = ns.fmtCopper or function(c) return tostring(c) .. "c" end
    local lines = {}
    for _, u in ipairs(list) do
      local uShort = ns.formatUndercutShort and ns.formatUndercutShort(u.undercutQty, u.undercutBy) or ("-" .. fmt(u.undercutBy))
      local lowP = math.max(0, (u.myPrice or 0) - u.undercutBy)
      lines[#lines + 1] = ("|cffff9933%s|r (%d active): %s  |cffaaaaaa[Yours %s · Low %s]|r"):format(
        u.name, u.active, uShort, fmt(u.myPrice or 0), fmt(lowP))
    end
    tooltip(self, "Other Undercut Active Auctions (Latest Full Scan)", lines)
  end)
  undercutStrip:SetScript("OnLeave", function() GameTooltip:Hide() end)
  undercutStrip:Hide()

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
local function formatProfitMetric(m)
  local fmt = ns.fmtCopper or function(c) return tostring(c) .. "c" end
  local pColor, pText
  if m.profit > 0 then
    pColor, pText = "|cff7ee35f", "+" .. fmt(m.profit)
  elseif m.profit < 0 then
    pColor, pText = "|cffff6060", fmt(m.profit)
  else
    pColor, pText = "|cffaaaaaa", "0g"
  end
  local actColor = m.active > 0 and "|cff6cc4ff" or "|cffaaaaaa"
  local soldColor = m.sold > 0 and "|cffffffff" or "|cffaaaaaa"
  local line = ("My AH: %s%d active|r · %s%d sold|r · Profit %s%s|r"):format(
    actColor, m.active, soldColor, m.sold, pColor, pText)
  if m.undercutBy and m.undercutBy > 0 then
    local uShort = ns.formatUndercutShort and ns.formatUndercutShort(m.undercutQty, m.undercutBy) or ("-" .. fmt(m.undercutBy))
    line = line .. " · |cffff9933Undercut: " .. uShort .. "|r"
  end
  return line
end

local function liveDetail(item, done, t)
  local live = ns.live and ns.live() or nil
  if item.de then return item.profitDetail end
  if item.profitDetail then
    local m = (item.itemId and ns.itemAhMetrics) and ns.itemAhMetrics(item.itemId, t) or { active = 0, sold = 0, rev = 0, cost = 0, profit = 0 }
    return item.profitDetail .. "\n" .. formatProfitMetric(m)
  end
  -- Reputation standing & X/Y progress
  if live and live.reps and live.reps[item.id] then
    local rep = live.reps[item.id]
    local st = rep.standing or 4
    local label = STANDINGS[st] or "Neutral"
    local color = st >= 7 and "|cff7ee35f" or (st >= 5 and "|cff6cc4ff" or "|cffbbbbbb")
    if st >= 8 then return color .. "Exalted|r" end
    return ("%s%s %d/%d|r"):format(color, label, rep.cur or 0, rep.max or 0)
  end
  -- This week's Rank Points against the weekly cap (the item ticks itself at the cap)
  if item.id == "rankcap" and live and type(live.rankPts) == "table" and (tonumber(live.rankPts.m) or 0) > 0 then
    local w, m = tonumber(live.rankPts.w) or 0, tonumber(live.rankPts.m) or 0
    local color = w >= m and "|cff7ee35f" or "|cffe6c34d"
    return ("%sRank Points %d/%d this week|r"):format(color, w, m)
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
  local ucTag = ""
  if item.profitItem and item.itemId and ns.itemAhMetrics then
    local m = ns.itemAhMetrics(item.itemId, t)
    if m.undercutBy and m.undercutBy > 0 then ucTag = " |cffff9933!UNDERCUT|r" end
  end
  local tags = (item.v and TAG.v or "") .. (item.h and TAG.h or "") .. (R.autoAt(item, ev, t) > 0 and TAG.g or "") .. mcTag .. ucTag
  -- Nothing left to buy once it's done, so the AH list button goes and the text takes its room.
  local textW = COL_W - 26
  if r.ah then
    if done then r.ah:Hide() else r.ah:Show(); textW = textW - AH_W end
  end
  r.title:SetWidth(textW)
  r.detail:SetWidth(textW)
  local progress = ""
  if item.qs and ns.hunter then
    local d, tot = ns.hunter.progress(item)
    progress = (" |cff%s(%d/%d)|r"):format(d >= tot and "7ee35f" or "e6c34d", d, tot)
  elseif item.prof and ns.hunter then
    local rank, _, learned = ns.hunter.prof.skill(item.prof)
    progress = learned and (" |cff%s(%d/300)|r"):format(rank >= 300 and "7ee35f" or "e6c34d", rank) or " |cffaaaaaa(not learned)|r"
  end
  r.title:SetText(item.t .. progress .. tags)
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
  elseif item.qs and ns.hunter then
    local _, _, nextQ = ns.hunter.progress(item)
    r.detail:SetText(nextQ and ("Next: |cffffffff%s|r%s"):format(nextQ.t, nextQ.n and (" |cffaaaaaa(" .. nextQ.n .. ")|r") or "")
      or "|cff7ee35fAll the quests to take here are done.|r")
    r.detail:Show()
  elseif item.prof and ns.hunter then
    local P = ns.hunter.prof
    local rank, cap, learned = P.skill(item.prof)
    local steps = ns.PROFS[item.prof].steps
    local at = P.stepAt(item.prof, rank)
    local s, after = steps[at], steps[at + 1]
    local capNote = learned and P.capNote(rank, cap)
    local text
    if rank >= 300 then
      text = "|cff7ee35fDone: 300.|r"
    elseif capNote then
      text = "|cffff9933" .. capNote .. "|r"
    elseif s then
      local left = P.craftsLeft(s, rank)
      text = ("Now: |cffffffff%s%s|r |cffaaaaaa(%d-%d)|r"):format(s.t, left > 0 and (" x" .. left) or "", s.from, s.to)
        .. (after and (" · then " .. after.t) or "")
      if not learned then text = "Learn it at the trainer. First: " .. s.t end
    end
    r.detail:SetText(text or "")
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
  if portalsBtn then portalsBtn:SetText(ns.portalsLabel and ns.portalsLabel() or "Mage Portals") end
  local counts = {}
  local function placeAt(region, x, y)
    region:ClearAllPoints()
    region:SetPoint("TOPLEFT", content, "TOPLEFT", x, -y)
    region:Show()
  end
  for _, r in pairs(rows) do r:Hide() end
  for _, g in pairs(groups) do g:Hide() end
  if profitBar then profitBar:Hide() end
  if profitEmpty then profitEmpty:Hide() end
  if profitMore then profitMore:Hide() end
  local profitRight = {} -- craft rows 6+ (open first, then done), placed under Weekly
  if undercutStrip then undercutStrip:Hide() end

  local function renderRow(e, x, y)
    local r = rows[e.i.id]
    if not r then
      r = makeRow(e.i)
      rows[e.i.id] = r
    end
    rowText(r, e.i, e.d, t)
    local height = math.max(22, r.title:GetStringHeight() + 6 + (r.detail:IsShown() and (r.detail:GetStringHeight() + 2) or 0))
    r:SetHeight(height)
    placeAt(r, x, y)
    return y + height + 2
  end

  local leatherOnly = false -- the crafts listed are all leather to disenchant
  local function renderSimpleSec(secId, col)
    local x, y = COL_X[col], 0
    local list, regular, profitOpen, profitDone, done = {}, {}, {}, {}, 0
    for _, i in ipairs(items) do
      if i.s == secId then
        local d = isDone(i, t)
        local entry = { i = i, d = d }
        list[#list + 1] = entry
        if d then done = done + 1 end
        if secId == "daily" and i.profitItem then
          if d then profitDone[#profitDone + 1] = entry else profitOpen[#profitOpen + 1] = entry end
        else
          regular[#regular + 1] = entry
        end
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
      for _, e in ipairs(regular) do
        if not (hide and e.d) then y = renderRow(e, x, y) end
      end
      if secId == "daily" and profitBar then
        y = y + 6
        local pTotal = #profitOpen + #profitDone
        local sells = false -- any crafts to sell as they are (Tailoring, Engineering)
        for _, l in ipairs({ profitOpen, profitDone }) do for _, e in ipairs(l) do sells = sells or not e.i.de end end
        leatherOnly = leather() and not sells
        if leatherOnly then profitBarTitle:SetText("Craft 10, disenchant, sell")
        else profitBarTitle:SetText(pTotal > 0 and ("AH Craft Profits (%d open · %d done)"):format(#profitOpen, #profitDone) or "AH Craft Profits") end
        placeAt(profitBar, x, y)
        y = y + 26
        local profitIds = {}
        for _, e in ipairs(profitOpen) do if e.i.itemId then profitIds[e.i.itemId] = true end end
        for _, e in ipairs(profitDone) do if e.i.itemId then profitIds[e.i.itemId] = true end end
        local allUndercuts = ns.undercutItems and ns.undercutItems() or {}
        local uList = {}
        for _, u in ipairs(allUndercuts) do
          if not (u.itemId and profitIds[u.itemId]) then uList[#uList + 1] = u end
        end
        if undercutStrip and #uList > 0 then
          undercutStrip.list = uList
          local parts = {}
          for idx = 1, math.min(4, #uList) do
            local u = uList[idx]
            local uShort = ns.formatUndercutShort and ns.formatUndercutShort(u.undercutQty, u.undercutBy) or ""
            parts[#parts + 1] = u.name .. " " .. uShort
          end
          if #uList > 4 then parts[#parts + 1] = ("+%d more"):format(#uList - 4) end
          undercutText:SetText(("|cffff9933Other undercuts (%d):|r %s"):format(#uList, table.concat(parts, " · ")))
          local uh = math.max(20, undercutText:GetStringHeight() + 8)
          undercutStrip:SetHeight(uh)
          placeAt(undercutStrip, x, y)
          y = y + uh + 4
        elseif undercutStrip then
          undercutStrip.list = nil
        end
        if leather() then
          local c = ns.live and ns.live()
          profitEmpty:SetText(c and type(c.deNote) == "string" and c.deNote or "Open Leatherworking once, then run an Auctionator Full Scan: the crafts worth disenchanting show here.")
          placeAt(profitEmpty, x, y)
          y = y + profitEmpty:GetStringHeight() + 6
        elseif pTotal == 0 then
          local P = ns.hunter and ns.hunter.prof
          if alt and not select(3, P.rank("Tailoring")) and not select(3, P.rank("Engineering")) then
            profitEmpty:SetText("With Tailoring, Engineering or Leatherworking, crafts that sell for more than they cost show here after an Auctionator Full Scan.")
          else
            profitEmpty:SetText("Run an Auctionator Full Scan to populate the top 10 crafts.")
          end
          placeAt(profitEmpty, x, y)
          y = y + math.max(18, profitEmpty:GetStringHeight() + 6)
        end
        if pTotal > 0 then
          local shown = {}
          for _, e in ipairs(profitOpen) do shown[#shown + 1] = e end
          if not hide then
            for _, e in ipairs(profitDone) do shown[#shown + 1] = e end
          end
          for k, e in ipairs(shown) do
            if k <= PROFIT_LEFT then y = renderRow(e, x, y) else profitRight[#profitRight + 1] = e end
          end
        end
      end
      y = y + 4
    end
    return y
  end

  -- Top row: Daily (left column) and Weekly (right column) side by side (no Weekly on an alt).
  local yDaily = hasSec("daily") and renderSimpleSec("daily", 1) or 0
  local yWeekly = hasSec("weekly") and renderSimpleSec("weekly", 2) or 0
  if #profitRight > 0 and profitMore then
    local x = COL_X[2]
    yWeekly = yWeekly + 6
    profitMore:SetText((leatherOnly and "Craft and disenchant %d-%d" or "AH Craft Profits %d-%d"):format(PROFIT_LEFT + 1, PROFIT_LEFT + #profitRight))
    placeAt(profitMore, x, yWeekly)
    yWeekly = yWeekly + 18
    for _, e in ipairs(profitRight) do yWeekly = renderRow(e, x, yWeekly) end
  end
  local yOnce = math.max(yDaily, yWeekly) + ((yDaily > 0 or yWeekly > 0) and 6 or 0)

  -- Bottom section: One-time full-width header, then groups balanced across both columns.
  local onceDone, onceTotal = 0, 0
  local grouped = {}
  local groupOrder = {}
  for g = 1, #groupsList() do groupOrder[#groupOrder + 1] = g end
  if not hunter then groupOrder[#groupOrder + 1] = "prof" end
  if not alt then groupOrder[#groupOrder + 1] = "mine" end
  for _, g in ipairs(groupOrder) do grouped[g] = {} end
  for _, i in ipairs(items) do
    if i.s == "once" then
      local d = isDone(i, t)
      if alt or not i.prof then -- (the Warlock's count matches the page, which has no profession routes)
        onceTotal = onceTotal + 1
        if d then onceDone = onceDone + 1 end
      end
      local g = i.mine and "mine" or (i.prof and not hunter) and "prof" or i.g
      if grouped[g] then grouped[g][#grouped[g] + 1] = { i = i, d = d } end
    end
  end
  counts.once = onceDone .. "/" .. onceTotal
  local hOnce = heads.once
  if hOnce and (onceTotal > 0 or not alt) then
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
        if groups[g] and not (alt and g == "prof") then -- (there the heading says it)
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
  if alt then
    local lvl = UnitLevel and UnitLevel("player") or nil
    local skills = ""
    for _, it in ipairs(ns.HUNTER and ns.HUNTER.ITEMS or {}) do
      if it.prof then
        local rank, _, learned = ns.hunter.prof.skill(it.prof)
        if learned then skills = skills .. ("  ·  %s %d"):format(ns.PROFS[it.prof].name, rank) end
      end
    end
    summary:SetText(("%s  |  Level %s%s%s%s"):format((UnitName and UnitName("player")) or "?", tostring(lvl or "?"),
      onceTotal > 0 and "  ·  Done " .. counts.once or "", skills, onceTotal > 0 and "  ·  Click a row for its list" or ""))
  else
    summary:SetText(("%s  |  Today %s  ·  Week %s  ·  One-time %s"):format(
      (UnitName and UnitName("player")) or "?", counts.daily or "-", counts.weekly or "-", counts.once or "-"))
  end
  if questWin and questWin:IsShown() and questWin.item then
    drawPanel(questWin.item)
  end
end

-- ---------- Daily Profit Tracker chart window ----------
local CW_CHART, CH_CHART = 660, 456
local PLOT_X, PLOT_Y, PLOT_W, PLOT_H = 68, 82, 570, 264
local MAX_CHART_DAYS = 14

local function shortDayLabel(dayKey, today)
  if dayKey == today then return "Today" end
  local m, d = tostring(dayKey):match("^%d%d%d%d%-(%d%d)%-(%d%d)$")
  if m and d then return tonumber(m) .. "/" .. tonumber(d) end
  return tostring(dayKey):sub(-5)
end

local function shortCalloutName(name, maxLen)
  name = tostring(name or "")
  if #name <= maxLen then return name end
  return name:sub(1, maxLen - 1) .. "."
end

local function sortedAhDays()
  local raw = ns.ahDays and ns.ahDays() or {}
  local live = ns.live and ns.live() or nil
  local ahItems = live and type(live.ahItems) == "table" and live.ahItems or nil
  local keys = {}
  for k, v in pairs(raw) do
    if type(v) == "table" then keys[#keys + 1] = tostring(k) end
  end
  table.sort(keys)
  local out = {}
  local startIdx = math.max(1, #keys - MAX_CHART_DAYS + 1)
  for i = startIdx, #keys do
    local k = keys[i]
    local v = raw[k]
    local s, m, n = tonumber(v.s) or 0, tonumber(v.m) or 0, tonumber(v.n) or 0
    local topName = type(v.tn) == "string" and v.tn ~= "" and v.tn or nil
    local topProfit = tonumber(v.tp) or 0
    if not topName and ahItems then
      -- Seamless fallback for existing day data saved before per-day top tracking existed.
      local bestN, bestP
      for itemKey, e in pairs(ahItems) do
        if type(e) == "table" and e.d == k and (tonumber(e.s) or 0) > 0 then
          local ep = (tonumber(e.r) or 0) - (tonumber(e.c) or 0)
          local en = (type(e.n) == "string" and e.n ~= "") and e.n or (ns.resolveItemName and ns.resolveItemName(tonumber(itemKey))) or nil
          if en and (bestP == nil or ep > bestP or (ep == bestP and en < bestN)) then
            bestN, bestP = en, ep
          end
        end
      end
      if bestN then topName, topProfit = bestN, bestP end
    end
    out[#out + 1] = { day = k, spent = s, made = m, profit = m - s, sold = n, topName = topName, topProfit = topProfit }
  end
  return out
end

local function buildProfitChart()
  chartWin = CreateFrame("Frame", "JBProfitTracker", UIParent)
  chartWin:SetSize(CW_CHART, CH_CHART)
  chartWin:SetFrameStrata("DIALOG")
  chartWin:SetFrameLevel(20)
  chartWin:SetClampedToScreen(true)
  chartWin:EnableMouse(true)
  chartWin:SetMovable(true)
  chartWin:RegisterForDrag("LeftButton")
  chartWin:SetScript("OnDragStart", function(self) self:StartMoving() end)
  chartWin:SetScript("OnDragStop", function(self) self:StopMovingOrSizing() end)
  if ns.makeClosable then ns.makeClosable(chartWin) end

  local bg = chartWin:CreateTexture(nil, "BACKGROUND")
  bg:SetAllPoints()
  bg:SetColorTexture(0.06, 0.04, 0.10, 0.96)
  local edge = chartWin:CreateTexture(nil, "BORDER")
  edge:SetPoint("TOPLEFT")
  edge:SetPoint("TOPRIGHT")
  edge:SetHeight(3)
  edge:SetColorTexture(0.53, 0.53, 0.93, 1)
  local close = CreateFrame("Button", nil, chartWin, "UIPanelCloseButton")
  close:SetPoint("TOPRIGHT", 2, 2)

  local title = fs(chartWin, "GameFontNormalLarge")
  title:SetPoint("TOPLEFT", 14, -12)
  title:SetText("|cff8788eeJB|r Daily AH Profit Tracker")

  chartSummary = fs(chartWin, "GameFontHighlightSmall", CW_CHART - 28)
  chartSummary:SetPoint("TOPLEFT", 14, -36)
  chartTotals = fs(chartWin, "GameFontHighlightSmall", CW_CHART - 28)
  chartTotals:SetPoint("TOPLEFT", 14, -54)

  -- Plot area backdrop
  local plotBg = chartWin:CreateTexture(nil, "ARTWORK")
  plotBg:SetPoint("TOPLEFT", PLOT_X, -PLOT_Y)
  plotBg:SetSize(PLOT_W, PLOT_H)
  plotBg:SetColorTexture(0.11, 0.08, 0.18, 0.92)

  chartZero = chartWin:CreateTexture(nil, "OVERLAY")
  chartZero:SetHeight(1)
  chartZero:SetColorTexture(0.55, 0.50, 0.72, 0.85)

  chartMaxLbl = fs(chartWin, "GameFontDisableSmall", 58)
  chartMaxLbl:SetJustifyH("RIGHT")
  chartZeroLbl = fs(chartWin, "GameFontDisableSmall", 58)
  chartZeroLbl:SetJustifyH("RIGHT")
  chartMinLbl = fs(chartWin, "GameFontDisableSmall", 58)
  chartMinLbl:SetJustifyH("RIGHT")

  chartEmpty = fs(chartWin, "GameFontDisableSmall", PLOT_W - 40)
  chartEmpty:SetJustifyH("CENTER")
  chartEmpty:SetPoint("CENTER", plotBg, "CENTER", 0, 0)
  chartEmpty:SetText("No AH activity tracked yet.\nBuy mats, post auctions, or loot AH sales to start charting daily profit.")

  for i = 1, MAX_CHART_DAYS do
    local col = CreateFrame("Frame", nil, chartWin)
    col:EnableMouse(true)
    col.hl = col:CreateTexture(nil, "BACKGROUND")
    col.hl:SetAllPoints()
    col.hl:SetColorTexture(1, 1, 1, 0.08)
    col.hl:Hide()
    col.barMade = col:CreateTexture(nil, "ARTWORK")
    col.barMade:SetColorTexture(0.36, 0.72, 1.00, 0.92)
    col.barSpent = col:CreateTexture(nil, "ARTWORK")
    col.barSpent:SetColorTexture(0.90, 0.36, 0.34, 0.92)
    col.barProfit = col:CreateTexture(nil, "ARTWORK")
    col.barProfit:SetColorTexture(0.49, 0.89, 0.37, 0.95)
    col.barTop = col:CreateTexture(nil, "ARTWORK")
    col.barTop:SetColorTexture(0.96, 0.76, 0.22, 0.98)
    col.calloutLine = col:CreateTexture(nil, "OVERLAY")
    col.calloutLine:SetColorTexture(0.96, 0.76, 0.22, 0.90)
    col.calloutDot = col:CreateTexture(nil, "OVERLAY")
    col.calloutDot:SetSize(4, 4)
    col.calloutDot:SetColorTexture(0.96, 0.76, 0.22, 1)
    col.calloutLbl = fs(col, "GameFontHighlightSmall")
    col.calloutLbl:SetJustifyH("CENTER")
    col.label = fs(col, "GameFontDisableSmall")
    col.label:SetJustifyH("CENTER")
    col:SetScript("OnEnter", function(self)
      self.hl:Show()
      local d = self.dayData
      if not d then return end
      local fmt = ns.fmtCopper or function(c) return tostring(c) .. "c" end
      local pSign = d.profit > 0 and "+" or ""
      local pCol = d.profit >= 0 and "|cff7ee35f" or "|cffff6060"
      local lines = {
        "|cff5cb8ffRevenue (up):|r +" .. fmt(d.made),
        "|cffe65c57Cost (down):|r -" .. fmt(d.spent),
        pCol .. "Net Profit:|r " .. pSign .. fmt(d.profit),
        "Auctions sold: " .. tostring(d.sold),
      }
      if d.topName then
        local tSign = (d.topProfit or 0) > 0 and "+" or ""
        lines[#lines + 1] = ("|cfff5c238Top contributor:|r %s (%s%s)"):format(d.topName, tSign, fmt(d.topProfit or 0))
      end
      tooltip(self, d.day, lines)
    end)
    col:SetScript("OnLeave", function(self)
      self.hl:Hide()
      GameTooltip:Hide()
    end)
    col:Hide()
    chartCols[i] = col
  end

  -- Legend & explanatory footer
  local function swatch(x, r, g, b, label)
    local t = chartWin:CreateTexture(nil, "ARTWORK")
    t:SetSize(10, 10)
    t:SetPoint("TOPLEFT", x, -(PLOT_Y + PLOT_H + 30))
    t:SetColorTexture(r, g, b, 1)
    local l = fs(chartWin, "GameFontHighlightSmall")
    l:SetPoint("LEFT", t, "RIGHT", 5, 0)
    l:SetText(label)
  end
  swatch(PLOT_X, 0.36, 0.72, 1.00, "Revenue (up)")
  swatch(PLOT_X + 116, 0.90, 0.36, 0.34, "Cost (down)")
  swatch(PLOT_X + 224, 0.49, 0.89, 0.37, "Profit (other)")
  swatch(PLOT_X + 340, 0.96, 0.76, 0.22, "Top item chunk")

  local note = fs(chartWin, "GameFontDisableSmall", CW_CHART - 28)
  note:SetPoint("BOTTOMLEFT", 14, 14)
  note:SetText("Left bar: Revenue up, Cost down. Right bar: Net Profit stacked with top contributor. Hover any day for full details.")

  chartWin:SetPoint("CENTER", UIParent, "CENTER", 20, 20)
  chartWin:Hide()
end

function refreshProfitChart()
  if not chartWin or not chartWin:IsShown() then return end
  local fmt = ns.fmtCopper or function(c) return tostring(c) .. "c" end
  local today = ns.todayKey and ns.todayKey(nowS()) or ""
  local days = sortedAhDays()

  local todayData = { spent = 0, made = 0, profit = 0, sold = 0 }
  local totSpent, totMade, totSold = 0, 0, 0
  local maxPos, maxNeg = 0, 0
  for _, d in ipairs(days) do
    totSpent = totSpent + d.spent
    totMade = totMade + d.made
    totSold = totSold + d.sold
    if d.day == today then todayData = d end
    if d.made > maxPos then maxPos = d.made end
    if d.profit > maxPos then maxPos = d.profit end
    if d.spent > maxNeg then maxNeg = d.spent end
    if d.profit < 0 and (-d.profit) > maxNeg then maxNeg = -d.profit end
  end
  local totProfit = totMade - totSpent
  local function signedProfit(c)
    if c > 0 then return "|cff7ee35f+" .. fmt(c) .. "|r" end
    if c < 0 then return "|cffff6060" .. fmt(c) .. "|r" end
    return "|cffaaaaaa0g|r"
  end

  local topToday = (todayData.topName and (todayData.topProfit or 0) > 0)
    and ("  ·  |cfff5c238Top: %s (+%s)|r"):format(todayData.topName, fmt(todayData.topProfit))
    or ""
  chartSummary:SetText(("Today (%s):  |cff5cb8ffMade %s|r  ·  |cffe65c57Spent %s|r  ·  Profit %s (%d sold)%s"):format(
    today ~= "" and today or "today", fmt(todayData.made), fmt(todayData.spent), signedProfit(todayData.profit), todayData.sold, topToday))
  chartTotals:SetText(("Tracked (%dd):  |cff5cb8ffMade %s|r  ·  |cffe65c57Spent %s|r  ·  Profit %s (%d sold)"):format(
    #days, fmt(totMade), fmt(totSpent), signedProfit(totProfit), totSold))

  for i = 1, MAX_CHART_DAYS do chartCols[i]:Hide() end
  if #days == 0 or (maxPos == 0 and maxNeg == 0) then
    chartEmpty:Show()
    chartZero:Hide()
    chartMaxLbl:SetText("")
    chartZeroLbl:SetText("")
    chartMinLbl:SetText("")
    return
  end
  chartEmpty:Hide()

  local padTop, padBot = 66, 12
  local usableH = PLOT_H - padTop - padBot
  local span = math.max(10000, maxPos + maxNeg)
  local posH, negH
  if maxPos > 0 and maxNeg > 0 then
    posH = math.max(36, math.min(usableH - 36, math.floor(usableH * (maxPos / span) + 0.5)))
    negH = usableH - posH
  elseif maxPos > 0 then
    posH, negH = usableH, 0
  else
    posH, negH = 0, usableH
  end
  local zeroInCol = padTop + posH
  local zeroFromTop = PLOT_Y + zeroInCol

  chartZero:ClearAllPoints()
  chartZero:SetPoint("TOPLEFT", chartWin, "TOPLEFT", PLOT_X, -zeroFromTop)
  chartZero:SetWidth(PLOT_W)
  chartZero:Show()

  chartMaxLbl:ClearAllPoints()
  chartMaxLbl:SetPoint("TOPRIGHT", chartWin, "TOPLEFT", PLOT_X - 6, -(PLOT_Y + padTop))
  chartMaxLbl:SetText(maxPos > 0 and ("+" .. fmt(maxPos)) or "")
  chartZeroLbl:ClearAllPoints()
  chartZeroLbl:SetPoint("RIGHT", chartWin, "TOPLEFT", PLOT_X - 6, -zeroFromTop)
  chartZeroLbl:SetText("0g")
  chartMinLbl:ClearAllPoints()
  chartMinLbl:SetPoint("BOTTOMRIGHT", chartWin, "TOPLEFT", PLOT_X - 6, -(PLOT_Y + PLOT_H - padBot))
  chartMinLbl:SetText(maxNeg > 0 and ("-" .. fmt(maxNeg)) or "")

  local n = #days
  local slotW = math.floor(PLOT_W / math.max(1, n))
  local barW = math.max(6, math.min(20, math.floor((slotW - 12) / 2)))
  local barGap = 4
  local groupW = barW * 2 + barGap
  local nameMax = n <= 5 and 16 or (n <= 8 and 13 or 10)
  local tierTops = { 34, 8 } -- staggered callout Y offsets inside plot headroom (bottom of 2-line label)
  local tierRight = { -9999, -9999 }

  for i, d in ipairs(days) do
    local col = chartCols[i]
    col.dayData = d
    col:ClearAllPoints()
    col:SetSize(slotW, PLOT_H)
    col:SetPoint("TOPLEFT", chartWin, "TOPLEFT", PLOT_X + (i - 1) * slotW, -PLOT_Y)
    local leftOff = math.floor((slotW - groupW) / 2)
    local profOff = leftOff + barW + barGap

    -- Left column: Revenue UP (blue) and Cost DOWN (red) on the exact same vertical line
    if d.made > 0 and posH > 0 then
      local h = math.max(2, math.floor((d.made / math.max(1, maxPos)) * posH + 0.5))
      col.barMade:ClearAllPoints()
      col.barMade:SetSize(barW, h)
      col.barMade:SetPoint("TOPLEFT", col, "TOPLEFT", leftOff, -(zeroInCol - h))
      col.barMade:Show()
    else
      col.barMade:Hide()
    end

    if d.spent > 0 and negH > 0 then
      local h = math.max(2, math.floor((d.spent / math.max(1, maxNeg)) * negH + 0.5))
      col.barSpent:ClearAllPoints()
      col.barSpent:SetSize(barW, h)
      col.barSpent:SetPoint("TOPLEFT", col, "TOPLEFT", leftOff, -zeroInCol)
      col.barSpent:Show()
    else
      col.barSpent:Hide()
    end

    -- Right column: Net Profit stacked with top-contributor gold chunk + leader line + callout label
    col.barProfit:Hide()
    col.barTop:Hide()
    col.calloutLine:Hide()
    col.calloutDot:Hide()
    col.calloutLbl:Hide()

    if d.profit > 0 and posH > 0 then
      local totalH = math.max(3, math.floor((d.profit / math.max(1, maxPos)) * posH + 0.5))
      local hasTop = d.topName and (d.topProfit or 0) > 0
      local topVal = hasTop and math.min(d.profit, d.topProfit) or 0
      local topH = hasTop and math.max(3, math.min(totalH, math.floor((topVal / math.max(1, d.profit)) * totalH + 0.5))) or 0
      local otherH = math.max(0, totalH - topH)
      if otherH > 0 then
        col.barProfit:ClearAllPoints()
        col.barProfit:SetSize(barW, otherH)
        col.barProfit:SetPoint("TOPLEFT", col, "TOPLEFT", profOff, -(zeroInCol - otherH))
        col.barProfit:SetColorTexture(0.49, 0.89, 0.37, 0.95)
        col.barProfit:Show()
      end
      if topH > 0 then
        local barTopY = zeroInCol - totalH
        col.barTop:ClearAllPoints()
        col.barTop:SetSize(barW, topH)
        col.barTop:SetPoint("TOPLEFT", col, "TOPLEFT", profOff, -barTopY)
        col.barTop:Show()

        local cxInCol = profOff + math.floor(barW / 2)
        local cxAbs = (i - 1) * slotW + cxInCol
        local shortNm = shortCalloutName(d.topName, nameMax)
        local pStr = "(+" .. fmt(d.topProfit) .. ")"
        local lblW = math.max(58, math.max(#shortNm, #pStr) * 6 + 6)
        local lxAbs = math.max(lblW / 2, math.min(PLOT_W - lblW / 2, cxAbs))
        local tier = 1
        if (tierRight[1] + 4) > (lxAbs - lblW / 2) then
          tier = (tierRight[2] + 4) <= (lxAbs - lblW / 2) and 2 or (tierRight[1] <= tierRight[2] and 1 or 2)
        end
        tierRight[tier] = lxAbs + lblW / 2
        local lblTopY = tierTops[tier]
        local lblBotY = lblTopY + 24

        col.calloutDot:ClearAllPoints()
        col.calloutDot:SetPoint("CENTER", col, "TOPLEFT", cxInCol, -barTopY)
        col.calloutDot:Show()

        local lineH = math.max(4, barTopY - lblBotY)
        col.calloutLine:ClearAllPoints()
        col.calloutLine:SetSize(1, lineH)
        col.calloutLine:SetPoint("TOPLEFT", col, "TOPLEFT", cxInCol, -lblBotY)
        col.calloutLine:Show()

        col.calloutLbl:ClearAllPoints()
        col.calloutLbl:SetWidth(lblW)
        col.calloutLbl:SetPoint("TOP", col, "TOPLEFT", math.floor(lxAbs - (i - 1) * slotW), -lblTopY)
        col.calloutLbl:SetText(shortNm .. "\n|cfff5c238" .. pStr .. "|r")
        col.calloutLbl:Show()
      end
    elseif d.profit < 0 and negH > 0 then
      local h = math.max(2, math.floor(((-d.profit) / math.max(1, maxNeg)) * negH + 0.5))
      col.barProfit:ClearAllPoints()
      col.barProfit:SetSize(barW, h)
      col.barProfit:SetPoint("TOPLEFT", col, "TOPLEFT", profOff, -zeroInCol)
      col.barProfit:SetColorTexture(0.95, 0.28, 0.28, 0.95)
      col.barProfit:Show()
    end

    col.label:ClearAllPoints()
    col.label:SetWidth(slotW)
    col.label:SetPoint("TOP", col, "BOTTOM", 0, -4)
    col.label:SetText(shortDayLabel(d.day, today))
    col:Show()
  end
end

function toggleProfitChart()
  if not chartWin then buildProfitChart() end
  if chartWin:IsShown() then chartWin:Hide(); return end
  chartWin:Show()
  refreshProfitChart()
end

-- ---------- opening ----------
local function toggle()
  if not win then build() end
  if win:IsShown() then win:Hide(); return end
  if ns.refreshLive then ns.refreshLive() end
  if alt then
    foot:SetText("Ticks here stay on this character.")
  elseif not ns.boardLoaded then
    foot:SetText("Restart WoW once to load synced web tasks (Board.lua).")
  elseif (fileBoard() and fileBoard().checks) or (svBoard() and svBoard().checks) then
    foot:SetText("Ticks from the phone are in. Yours reach it when you log out or /reload.")
  else
    foot:SetText("Ticks here reach the phone when you log out or /reload.")
  end
  win:Show()
  refresh()
  if ns.hunter and ns.hunter.map then pcall(ns.hunter.map.widenPlates, true) end -- once per login
end

-- A game record (a writ, a kill, an AH sale/spend) redraws any open window. Many events can arrive
-- together (bags, reputation, cooldowns, auction updates), and a redraw lays out every row, so they
-- share one redraw a tenth of a second later instead of each doing their own.
local redrawQueuedAt = nil -- GetTime() when a redraw was queued; forgotten after 2s just in case
local function redrawNow()
  redrawQueuedAt = nil
  if win and win:IsShown() then refresh() end
  if chartWin and chartWin:IsShown() then refreshProfitChart() end
end
ns.changed = function()
  if not ((win and win:IsShown()) or (chartWin and chartWin:IsShown())) then return end
  if not (C_Timer and C_Timer.After) then redrawNow(); return end
  local gt = (GetTime and GetTime()) or 0
  if redrawQueuedAt and gt - redrawQueuedAt <= 2 then return end
  redrawQueuedAt = gt
  C_Timer.After(0.1, function()
    local ok, err = pcall(redrawNow)
    if not ok and ns.noteError then ns.noteError("Checklist redraw", err) end
  end)
end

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
  toggleProfitChart = toggleProfitChart, showQuests = showQuests, profAhTip = profAhTip, profLines = profLines,
  allItems = function() loadItems(); return items end,
  -- for tools/addon-sim.lua
  -- For Diagnostics: does the Mage Portals button fit between the title and the Hunt list button?
  portalsFit = function()
    local left, right = portalsBtn and portalsBtn:GetLeft(), titleText and titleText:GetRight()
    if type(left) ~= "number" or type(right) ~= "number" then return "not measured" end
    return ("%d px clear of the title, text %d of %d px"):format(left - right, portalsBtn:GetTextWidth(), portalsBtn:GetWidth())
  end,
  ui = function() return { win = win, rows = rows, heads = heads, hideDone = hideDone, foot = foot, profitBar = profitBar, profitTrackerBtn = profitTrackerBtn, undercutStrip = undercutStrip, undercutText = undercutText, questWin = questWin, questTitle = questTitle, questBody = questBody, questAh = questWin and questWin.ah, summary = summary, hunter = hunter, alt = alt, title = titleText, profitEmpty = profitEmpty, huntBtn = huntBtn, portalsBtn = portalsBtn, qSound = qSound, qStatus = qStatus, plateText = plateText, opacity = opacity } end,
  chartUi = function() return { win = chartWin, summary = chartSummary, totals = chartTotals, cols = chartCols, empty = chartEmpty } end }
