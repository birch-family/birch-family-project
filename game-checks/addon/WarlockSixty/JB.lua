-- JB: the minimap button, its menu (version check, feature switches) and the revive helper.
--
-- Revive helper: pick spells or bag items (for example Sense Demons) to use every time you come
-- back to life. WoW never lets an addon cast a spell or use an item on its own: those calls only
-- work from a real click or key press. So when you're alive again, a glowing button shows up already
-- loaded with your picks. One click, or one press of its key binding, fires them all in one go.
-- After that it goes away by itself. If something needed a second press (two spells that share
-- the global cooldown), it stays up for the rest.
--
-- Settings live in WarlockSixtyDB.opt (every character) and WarlockSixtyDB.revive["Name - Realm"].
local _, ns = ...
ns = ns or {}

local MAX_PICKS = 6
local BIND = "CLICK JBReviveButton:LeftButton"
local HIDE_AFTER = 120 -- seconds the revive button waits before tidying itself away
BINDING_HEADER_JBWARLOCKSIXTY = "JB Warlock Sixty"
_G["BINDING_NAME_" .. BIND] = "Cast my revive picks"
BINDING_NAME_JBCHECKLIST = "Open or close the checklist"

local opt, picks         -- WarlockSixtyDB.opt, this character's revive picks
local pending            -- picks still to fire since the last revive, or nil
local wasDead = false
local afterCombat = {}   -- secure-frame changes that must wait until combat ends
local hideToken = 0
local ui = {}

local function say(m)
  if ns.say then ns.say(m) else DEFAULT_CHAT_FRAME:AddMessage("|cff8788eeJB:|r " .. m) end
end

-- The last thing JB did, so a "blocked from an action" report can say what led up to it.
local lastDone, lastAt = "nothing yet", 0
ns.lastAction = function()
  return ("last JB action: %s, %ds earlier"):format(lastDone, math.floor((GetTime() - lastAt) + 0.5))
end

local function safe(where, fn)
  return function(...)
    lastDone, lastAt = where, GetTime()
    local ok, err = pcall(fn, ...)
    if not ok then
      if ns.noteError then ns.noteError("JB " .. where, err) end
      say("|cffff6060error in " .. where .. ":|r " .. tostring(err))
    end
  end
end

-- ---------- game API, with fallbacks for older and newer clients ----------
local function spellInfo(id)
  if not id then return nil end
  if C_Spell and C_Spell.GetSpellInfo then
    local i = C_Spell.GetSpellInfo(id)
    if i then return i.name, i.iconID end
  end
  if GetSpellInfo then
    local n, _, icon = GetSpellInfo(id)
    return n, icon
  end
end

local function itemInfo(id)
  local get = (C_Item and C_Item.GetItemInfo) or GetItemInfo
  local name, _, _, _, _, _, _, _, _, icon = get(id)
  if not icon and GetItemIcon then icon = GetItemIcon(id) end
  return name, icon
end

-- The spell an item casts when used (its "Use:" effect), or nil.
local function itemUseSpell(id)
  local get = (C_Item and C_Item.GetItemSpell) or GetItemSpell
  if not get then return nil end
  local _, sid = get(id)
  return sid
end

local function itemCount(id)
  local get = (C_Item and C_Item.GetItemCount) or GetItemCount
  return get(id) or 0
end

local function knowsSpell(id)
  if IsPlayerSpell then return IsPlayerSpell(id) end
  if IsSpellKnown then return IsSpellKnown(id) end
  return true
end

local function bagSlots(bag)
  if C_Container and C_Container.GetContainerNumSlots then return C_Container.GetContainerNumSlots(bag) end
  return GetContainerNumSlots and GetContainerNumSlots(bag) or 0
end

local function bagItem(bag, slot)
  if C_Container and C_Container.GetContainerItemID then return C_Container.GetContainerItemID(bag, slot) end
  return GetContainerItemID and GetContainerItemID(bag, slot)
end

-- ---------- picks ----------
local function spellPick(id)
  local name, icon = spellInfo(id)
  if not name then return nil, "couldn't read that spell" end
  return { k = "spell", id = id, name = name, icon = icon }
end

local function itemPick(id)
  local name, icon = itemInfo(id)
  if not name then return nil, "the game hasn't loaded that item yet, try again in a second" end
  -- Items WoW lists no Use: effect for are still allowed (the game data can be incomplete); the
  -- button drops them after a press, since there's no cast to watch for.
  local use = itemUseSpell(id)
  if not use then say(name .. ": WoW lists no Use: effect for it. Added anyway; remove it if it does nothing.") end
  return { k = "item", id = id, name = name, icon = icon, use = use }
end

local function names(list)
  local out = {}
  for i, p in ipairs(list) do out[i] = p.name end
  return table.concat(out, " + ")
end

-- One line per pick. A single press runs every line, so an item with no cooldown fires together
-- with a spell.
local function macroFor(list)
  local lines = {}
  for i, p in ipairs(list) do lines[i] = (p.k == "spell" and "/cast " or "/use ") .. p.name end
  return table.concat(lines, "\n")
end

local function saveFeatures()
  local diag = WarlockSixtyDB.diag or {}
  WarlockSixtyDB.diag = diag
  diag.features = ("checklist %s, revive %s (%d picks), loot tracking %s"):format(
    opt.checklist and "on" or "off", opt.revive and "on" or "off", #picks, opt.huntLoot and "on" or "off")
end

local refresh -- defined with the menu

local function addPick(p, why)
  if not p then say("couldn't add that: " .. (why or "unknown")); return end
  for _, q in ipairs(picks) do
    if q.k == p.k and q.id == p.id then say(p.name .. " is already a revive pick."); return end
  end
  if #picks >= MAX_PICKS then say("You can have up to " .. MAX_PICKS .. " revive picks."); return end
  picks[#picks + 1] = p
  say("When you come back to life: " .. names(picks) .. ".")
  saveFeatures()
  refresh()
end

local function removePick(i)
  table.remove(picks, i)
  saveFeatures()
  refresh()
end

-- A spell or item held on the cursor (dragged from the spellbook, bags or an action bar).
local function takeCursor()
  if not GetCursorInfo then return false end
  local kind, a, b, c = GetCursorInfo()
  if kind == "spell" then
    local id = c
    if not id and GetSpellBookItemInfo then
      local _, sid = GetSpellBookItemInfo(a, b)
      id = sid
    end
    ClearCursor()
    addPick(spellPick(id))
    return true
  elseif kind == "item" then
    ClearCursor()
    addPick(itemPick(a))
    return true
  elseif kind then
    ClearCursor()
    say("drag a spell from your spellbook or an item from your bags (not a " .. tostring(kind) .. ").")
    return true
  end
  return false
end

-- ---------- the revive button (a secure button: only a real click or key press fires it) ----------
local rb = CreateFrame("Button", "JBReviveButton", UIParent, "SecureActionButtonTemplate")
rb:SetSize(56, 56)
rb:SetFrameStrata("HIGH")
rb:SetClampedToScreen(true)
rb:SetMovable(true)
rb:Hide()
rb:SetAttribute("type", "macro")
-- Fire on key down when the game is set to (the default), so the key binding works.
local keyDown = GetCVarBool and GetCVarBool("ActionButtonUseKeyDown")
rb:RegisterForClicks(keyDown and "LeftButtonDown" or "LeftButtonUp")
rb:RegisterForDrag("RightButton")

rb.icon = rb:CreateTexture(nil, "ARTWORK")
rb.icon:SetAllPoints()
rb.glow = rb:CreateTexture(nil, "OVERLAY")
rb.glow:SetTexture("Interface\\Buttons\\UI-ActionButton-Border")
rb.glow:SetBlendMode("ADD")
rb.glow:SetVertexColor(0.5, 1, 0.3)
rb.glow:SetPoint("CENTER")
rb.glow:SetSize(104, 104)
rb.pulse = rb.glow:CreateAnimationGroup()
rb.pulse:SetLooping("BOUNCE")
local fade = rb.pulse:CreateAnimation("Alpha")
fade:SetFromAlpha(1)
fade:SetToAlpha(0.25)
fade:SetDuration(0.6)
rb.count = rb:CreateFontString(nil, "OVERLAY", "NumberFontNormal")
rb.count:SetPoint("BOTTOMRIGHT", -3, 3)
rb.label = rb:CreateFontString(nil, "OVERLAY", "GameFontHighlight")
rb.label:SetPoint("TOP", rb, "BOTTOM", 0, -6)
rb.hint = rb:CreateFontString(nil, "OVERLAY", "GameFontNormalSmall")
rb.hint:SetPoint("TOP", rb.label, "BOTTOM", 0, -2)
rb.close = CreateFrame("Button", nil, rb, "UIPanelCloseButton")
rb.close:SetSize(24, 24)
rb.close:SetPoint("TOPRIGHT", rb, "TOPRIGHT", 14, 14)

local function placeRevive()
  rb:ClearAllPoints()
  local p = opt.rb
  rb:SetPoint("CENTER", UIParent, "CENTER", p and p[1] or 0, p and p[2] or -140)
end

local function bindingText()
  local key = GetBindingKey and GetBindingKey(BIND)
  if key then return "Click or press " .. key end
  return "Click it (or bind a key: Key Bindings > AddOns)"
end

local function showPending()
  rb:SetAttribute("macrotext", macroFor(pending))
  rb.icon:SetTexture(pending[1].icon or "Interface\\Icons\\INV_Misc_QuestionMark")
  rb.count:SetText(#pending > 1 and #pending or "")
  rb.label:SetText(names(pending))
  rb.hint:SetText(bindingText())
end

local function stopWatchingCasts()
  ui.events:UnregisterEvent("UNIT_SPELLCAST_SUCCEEDED")
end

local function hideRevive()
  if InCombatLockdown() then afterCombat.hide = true; return end
  pending = nil
  rb.pulse:Stop()
  rb:Hide()
  stopWatchingCasts()
end

local function usable(p)
  if p.k == "spell" then return knowsSpell(p.id) end
  return itemCount(p.id) > 0
end

-- Load the button with every pick you can use right now and show it.
local function arm(why)
  if not opt.revive or #picks == 0 then return end
  if InCombatLockdown() then afterCombat.arm = why; return end
  pending = {}
  local missing = {}
  for _, p in ipairs(picks) do
    if usable(p) then pending[#pending + 1] = p else missing[#missing + 1] = p.name end
  end
  if #missing > 0 then say("skipping " .. table.concat(missing, ", ") .. ": not in your spellbook or bags.") end
  if #pending == 0 then pending = nil; return end
  showPending()
  rb:Show()
  rb.pulse:Play()
  if ui.events.RegisterUnitEvent then
    ui.events:RegisterUnitEvent("UNIT_SPELLCAST_SUCCEEDED", "player")
  else
    ui.events:RegisterEvent("UNIT_SPELLCAST_SUCCEEDED")
  end
  if PlaySound and SOUNDKIT and SOUNDKIT.READY_CHECK then pcall(PlaySound, SOUNDKIT.READY_CHECK) end
  hideToken = hideToken + 1
  local token = hideToken
  if C_Timer and C_Timer.After then
    C_Timer.After(HIDE_AFTER, function() if token == hideToken and pending then hideRevive() end end)
  end
end

-- A pick went off (whether from the button or cast by hand): drop it from the button.
local function castDone(unit, _, spellID)
  if not pending or (ns.isSecret and (ns.isSecret(unit) or ns.isSecret(spellID))) or unit ~= "player" then return end
  local name = spellInfo(spellID)
  for i, p in ipairs(pending) do
    if (p.k == "spell" and (p.id == spellID or p.name == name)) or (p.k == "item" and p.use == spellID) then
      table.remove(pending, i)
      if #pending == 0 then
        hideRevive()
      elseif InCombatLockdown() then
        afterCombat.update = true
      else
        showPending()
      end
      return
    end
  end
end

rb.close:SetScript("OnClick", safe("close", hideRevive))
rb:HookScript("PostClick", safe("revive press", function()
  if not pending then return end
  local kept = {}
  for _, p in ipairs(pending) do
    if not (p.k == "item" and not p.use) then kept[#kept + 1] = p end
  end
  if #kept == #pending then return end
  pending = kept
  if #pending == 0 then hideRevive()
  elseif InCombatLockdown() then afterCombat.update = true
  else showPending() end
end))
rb:SetScript("OnDragStart", function(self)
  if not InCombatLockdown() then self:StartMoving() end
end)
rb:SetScript("OnDragStop", safe("move", function(self)
  self:StopMovingOrSizing()
  local x, y = self:GetCenter()
  local ux, uy = UIParent:GetCenter()
  opt.rb = { math.floor(x - ux + 0.5), math.floor(y - uy + 0.5) }
end))
rb:SetScript("OnEnter", function(self)
  GameTooltip:SetOwner(self, "ANCHOR_TOP")
  GameTooltip:AddLine("JB revive picks")
  GameTooltip:AddLine(names(pending or picks), 1, 1, 1, true)
  GameTooltip:AddLine(bindingText(), 0.6, 0.9, 0.6)
  GameTooltip:AddLine("Right-drag to move it.", 0.7, 0.7, 0.7)
  GameTooltip:Show()
end)
rb:SetScript("OnLeave", function() GameTooltip:Hide() end)

-- ---------- status: is this the right, working version? ----------
local function status()
  local _, _, _, iface = GetBuildInfo()
  local diag = WarlockSixtyDB.diag or {}
  local errs = 0
  for _ in pairs(diag.errs or {}) do errs = errs + 1 end
  local version = ns.VERSION or "?"
  if errs > 0 then
    return 1, 0.38, 0.38, ("v%s has %d error%s. They go to the checklist page when you log out or /reload: on your phone, open Diagnostics and tap Copy for Claude.")
      :format(version, errs, errs > 1 and "s" or "")
  end
  if ns.TOC_INTERFACE and iface and tonumber(iface) ~= ns.TOC_INTERFACE then
    return 1, 0.82, 0.2, ("v%s was built for interface %d; the game is on %s. It may need an update.")
      :format(version, ns.TOC_INTERFACE, tostring(iface))
  end
  return 0.35, 1, 0.45, ("v%s, built for this game version (%s). No errors."):format(version, tostring(iface))
end

-- ---------- minimap button ----------
-- Parented to UIParent, not Minimap: in the modern UI Blizzard's own code manages the minimap and
-- its children (Edit Mode, gamepad mode), and an addon frame in there can taint that code. It is
-- only anchored to the minimap, so it still sits on the minimap's edge.
local mb = CreateFrame("Button", "JBMinimapButton", UIParent)
mb:SetSize(31, 31)
mb:SetFrameStrata("MEDIUM")
mb:SetFrameLevel(8)
mb:RegisterForClicks("LeftButtonUp", "RightButtonUp")
mb:RegisterForDrag("LeftButton")
mb:SetHighlightTexture("Interface\\Minimap\\UI-Minimap-ZoomButton-Highlight")
local mbBg = mb:CreateTexture(nil, "BACKGROUND")
mbBg:SetTexture("Interface\\Minimap\\UI-Minimap-Background")
mbBg:SetSize(20, 20)
mbBg:SetPoint("TOPLEFT", 7, -5)
local mbText = mb:CreateFontString(nil, "ARTWORK")
mbText:SetFont("Fonts\\FRIZQT__.TTF", 10, "OUTLINE")
mbText:SetPoint("CENTER", mb, "TOPLEFT", 17, -15)
mbText:SetText("JB")
local mbBorder = mb:CreateTexture(nil, "OVERLAY")
mbBorder:SetTexture("Interface\\Minimap\\MiniMap-TrackingBorder")
mbBorder:SetSize(53, 53)
mbBorder:SetPoint("TOPLEFT")

local function placeMinimap()
  local a = math.rad(opt.mm or 200)
  local r = (Minimap:GetWidth() / 2 + 10) * Minimap:GetEffectiveScale() / mb:GetEffectiveScale()
  mb:ClearAllPoints()
  mb:SetPoint("CENTER", Minimap, "CENTER", math.cos(a) * r, math.sin(a) * r)
end

local function dragMinimap()
  local mx, my = Minimap:GetCenter()
  local px, py = GetCursorPosition()
  local s = Minimap:GetEffectiveScale()
  if not Minimap:IsShown() then return end
  opt.mm = math.deg(math.atan2(py / s - my, px / s - mx)) % 360
  placeMinimap()
end

mb:SetScript("OnDragStart", function(self) self:SetScript("OnUpdate", safe("drag", dragMinimap)) end)
mb:SetScript("OnDragStop", function(self) self:SetScript("OnUpdate", nil) end)
mb:SetScript("OnReceiveDrag", safe("drop", takeCursor))
mb:SetScript("OnEnter", function(self)
  local r, g, b, text = status()
  GameTooltip:SetOwner(self, "ANCHOR_LEFT")
  GameTooltip:AddLine("JB Warlock Sixty")
  GameTooltip:AddLine(text, r, g, b, true)
  GameTooltip:AddLine("Checklist recording: " .. (opt.checklist and "on" or "off"), 1, 1, 1)
  GameTooltip:AddLine("Revive helper: " .. (opt.revive and (#picks .. " picks") or "off"), 1, 1, 1)
  GameTooltip:AddLine("Click: the checklist. Right-click: this menu. Drag to move. Drop a spell or item here to add it as a revive pick.", 0.7, 0.7, 0.7, true)
  GameTooltip:Show()
end)
mb:SetScript("OnLeave", function() GameTooltip:Hide() end)

-- ---------- menu ----------
local panel = CreateFrame("Frame", "JBPanel", UIParent)
panel:SetSize(300, 400)
panel:SetFrameStrata("DIALOG")
panel:SetClampedToScreen(true)
panel:EnableMouse(true)
panel:Hide()
-- Not added to UISpecialFrames (avoids Blizzard panel-manager taint); Esc and Steam Deck B (PAD2)
-- close picker first, then this menu, via ns.makeClosable.
local pbg = panel:CreateTexture(nil, "BACKGROUND")
pbg:SetAllPoints()
pbg:SetColorTexture(0.06, 0.04, 0.10, 0.95)
local pedge = panel:CreateTexture(nil, "BORDER")
pedge:SetPoint("TOPLEFT")
pedge:SetPoint("TOPRIGHT")
pedge:SetHeight(3)
pedge:SetColorTexture(0.53, 0.53, 0.93, 1)
local pclose = CreateFrame("Button", nil, panel, "UIPanelCloseButton")
pclose:SetPoint("TOPRIGHT", 2, 2)

local function text(parent, template, x, y, width)
  local fs = parent:CreateFontString(nil, "ARTWORK", template)
  fs:SetPoint("TOPLEFT", x, y)
  if width then fs:SetWidth(width) end
  fs:SetJustifyH("LEFT")
  return fs
end

local title = text(panel, "GameFontNormalLarge", 12, -12)
title:SetText("|cff8788eeJB|r Warlock Sixty")
local statusText = text(panel, "GameFontHighlightSmall", 12, -36, 276)

local function checkbox(y, label, sub, key)
  local cb = CreateFrame("CheckButton", nil, panel, "UICheckButtonTemplate")
  cb:SetSize(26, 26)
  cb:SetPoint("TOPLEFT", 8, y)
  local l = text(panel, "GameFontHighlight", 38, y - 3, 250)
  l:SetText(label)
  local s = text(panel, "GameFontDisableSmall", 38, y - 18, 250)
  s:SetText(sub)
  cb:SetScript("OnClick", safe("switch", function(self)
    opt[key] = self:GetChecked() and true or false
    saveFeatures()
    if key == "revive" and not opt.revive and pending then hideRevive() end
    if key == "raidBuffs" and ns.raidBuffs then ns.raidBuffs.setVisible(opt.raidBuffs) end
    if key == "huntLoot" and ns.hunt then ns.hunt.setLoot(opt.huntLoot) end
    refresh()
  end))
  return cb
end

local cbChecklist = checkbox(-66, "Record checklist progress", "Writs, kills, raids. Syncs on log out or /reload.", "checklist")
local cbRevive = checkbox(-104, "Revive helper", "When you come back to life, pop up a button that casts your picks.", "revive")
local cbRaidBuffs = checkbox(-142, "Raid buffs bar", "Your class's buffs and consumables in a column (/w60 buffs).", "raidBuffs")
local cbLoot = checkbox(-180, "Loot tracking", "Bags and arrows for bodies and chests you could loot.", "huntLoot")

local picksTitle = text(panel, "GameFontNormal", 12, -214)
picksTitle:SetText("Revive picks")

local rows = {}
for i = 1, MAX_PICKS do
  local row = CreateFrame("Frame", nil, panel)
  row:SetSize(276, 24)
  row:SetPoint("TOPLEFT", 12, -232 - (i - 1) * 26)
  row.icon = row:CreateTexture(nil, "ARTWORK")
  row.icon:SetSize(22, 22)
  row.icon:SetPoint("LEFT")
  row.name = row:CreateFontString(nil, "ARTWORK", "GameFontHighlight")
  row.name:SetPoint("LEFT", 28, 0)
  row.name:SetWidth(210)
  row.name:SetJustifyH("LEFT")
  row.del = CreateFrame("Button", nil, row, "UIPanelCloseButton")
  row.del:SetSize(24, 24)
  row.del:SetPoint("RIGHT")
  row.del:SetScript("OnClick", safe("remove", function() removePick(i) end))
  rows[i] = row
end

local drop = CreateFrame("Button", nil, panel)
drop:SetSize(276, 32)
local dropBg = drop:CreateTexture(nil, "BACKGROUND")
dropBg:SetAllPoints()
dropBg:SetColorTexture(0.53, 0.53, 0.93, 0.15)
local dropText = drop:CreateFontString(nil, "ARTWORK", "GameFontNormalSmall")
dropText:SetPoint("CENTER")
dropText:SetText("Drop a spell or bag item here")
drop:SetScript("OnReceiveDrag", safe("drop", takeCursor))
drop:SetScript("OnClick", safe("drop", takeCursor))

local function button(label, width, onClick)
  local b = CreateFrame("Button", nil, panel, "UIPanelButtonTemplate")
  b:SetSize(width, 24)
  b:SetText(label)
  b:SetScript("OnClick", safe(label, onClick))
  return b
end

-- Picker: a page of icons from your spellbook or bags. Click one to add it.
local picker = CreateFrame("Frame", "JBPicker", panel)
picker:SetSize(8 * 34 + 16, 5 * 34 + 58)
-- To the left of the menu: the menu hangs under the minimap, at the right edge of the screen.
picker:SetPoint("TOPRIGHT", panel, "TOPLEFT", -4, 0)
picker:SetClampedToScreen(true)
picker:EnableMouse(true)
picker:Hide()
if ns.makeClosable then
  ns.makeClosable(picker)
  ns.makeClosable(panel, function()
    if picker:IsShown() then picker:Hide() else panel:Hide() end
  end)
end
local kbg = picker:CreateTexture(nil, "BACKGROUND")
kbg:SetAllPoints()
kbg:SetColorTexture(0.06, 0.04, 0.10, 0.95)
local pickerTitle = text(picker, "GameFontNormal", 10, -10)
local pickerPage = picker:CreateFontString(nil, "ARTWORK", "GameFontHighlightSmall")
pickerPage:SetPoint("BOTTOM", 0, 12)
local pickerList, pickerAt = {}, 1
local cells = {}
local drawPicker

for i = 1, 40 do
  local c = CreateFrame("Button", nil, picker)
  c:SetSize(32, 32)
  c:SetPoint("TOPLEFT", 8 + ((i - 1) % 8) * 34, -30 - math.floor((i - 1) / 8) * 34)
  c.icon = c:CreateTexture(nil, "ARTWORK")
  c.icon:SetAllPoints()
  c:SetHighlightTexture("Interface\\Buttons\\ButtonHilight-Square")
  c:SetScript("OnClick", safe("pick", function(self)
    local e = self.entry
    if not e then return end
    if e.k == "spell" then addPick(spellPick(e.id)) else addPick(itemPick(e.id)) end
  end))
  c:SetScript("OnEnter", function(self)
    if not self.entry then return end
    GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
    local ok = pcall(GameTooltip.SetHyperlink, GameTooltip, (self.entry.k == "spell" and "spell:" or "item:") .. self.entry.id)
    if not ok then GameTooltip:SetText(self.entry.name or "?") end
    GameTooltip:Show()
  end)
  c:SetScript("OnLeave", function() GameTooltip:Hide() end)
  cells[i] = c
end

local prev = CreateFrame("Button", nil, picker, "UIPanelButtonTemplate")
prev:SetSize(28, 22)
prev:SetPoint("BOTTOMLEFT", 8, 8)
prev:SetText("<")
prev:SetScript("OnClick", function() pickerAt = math.max(1, pickerAt - 40); drawPicker() end)
local nextB = CreateFrame("Button", nil, picker, "UIPanelButtonTemplate")
nextB:SetSize(28, 22)
nextB:SetPoint("BOTTOMRIGHT", -8, 8)
nextB:SetText(">")
nextB:SetScript("OnClick", function() if pickerAt + 40 <= #pickerList then pickerAt = pickerAt + 40; drawPicker() end end)

function drawPicker()
  for i, c in ipairs(cells) do
    local e = pickerList[pickerAt + i - 1]
    c.entry = e
    if e then
      c.icon:SetTexture(e.icon)
      c.icon:SetDesaturated(e.dim and true or false)
      c:Show()
    else
      c:Hide()
    end
  end
  local pages = math.max(1, math.ceil(#pickerList / 40))
  local empty = picker.kind == "spell" and "Couldn't read your spellbook. Open it (P) and drag a spell onto the drop box."
    or "No items in your bags"
  pickerPage:SetText(#pickerList == 0 and empty or ("Page %d of %d"):format(math.floor((pickerAt - 1) / 40) + 1, pages))
end

-- Castable spellbook spells, one entry per spell (highest rank). Newer clients read the spellbook
-- through C_SpellBook, older ones through GetSpellTabInfo/GetSpellBookItemInfo; both are tried,
-- and which one worked is saved for the checklist's Diagnostics.
local function spellbookList()
  local out, at = {}, {}
  local function add(id)
    local name, icon = spellInfo(id)
    if not name then return end
    if at[name] then out[at[name]].id = id
    else out[#out + 1] = { k = "spell", id = id, name = name, icon = icon }; at[name] = #out end
  end
  local api = "none"
  local SB = C_SpellBook
  if SB and SB.GetNumSpellBookSkillLines and SB.GetSpellBookSkillLineInfo and SB.GetSpellBookItemInfo then
    api = "C_SpellBook"
    local bank = (Enum and Enum.SpellBookSpellBank and Enum.SpellBookSpellBank.Player) or 0
    local SPELL = Enum and Enum.SpellBookItemType and Enum.SpellBookItemType.Spell
    for line = 1, SB.GetNumSpellBookSkillLines() do
      local info = SB.GetSpellBookSkillLineInfo(line)
      if info and info.itemIndexOffset and info.numSpellBookItems then
        for i = info.itemIndexOffset + 1, info.itemIndexOffset + info.numSpellBookItems do
          local item = SB.GetSpellBookItemInfo(i, bank)
          if item and (SPELL == nil or item.itemType == SPELL) and not item.isPassive then add(item.spellID or item.actionID) end
        end
      end
    end
  end
  if #out == 0 and GetNumSpellTabs and GetSpellTabInfo then
    api = "GetSpellTabInfo"
    for t = 1, GetNumSpellTabs() do
      local _, _, offset, num = GetSpellTabInfo(t)
      for i = (offset or 0) + 1, (offset or 0) + (num or 0) do
        local id
        if GetSpellBookItemInfo then
          local kind, sid = GetSpellBookItemInfo(i, "spell")
          if type(kind) == "table" then
            if not kind.isPassive then id = kind.spellID or kind.actionID end
          elseif kind == "SPELL" then
            id = sid
          end
        end
        if not id and GetSpellLink then
          local link = GetSpellLink(i, "spell")
          id = link and tonumber(link:match("spell:(%d+)"))
        end
        local okP, passive = pcall(IsPassiveSpell, i, "spell")
        if id and not (okP and passive) then add(id) end
      end
    end
  end
  local diag = WarlockSixtyDB.diag or {}
  WarlockSixtyDB.diag = diag
  diag.spellbook = ("%s: %d spells"):format(api, #out)
  return out
end

-- Everything in your bags, once each: items with a Use: effect first, the rest dimmed after them.
local function bagList()
  local usable, other, seen = {}, {}, {}
  for bag = 0, 4 do
    for slot = 1, bagSlots(bag) do
      local id = bagItem(bag, slot)
      if id and not seen[id] then
        seen[id] = true
        local name, icon = itemInfo(id)
        local use = itemUseSpell(id)
        local list = use and usable or other
        list[#list + 1] = { k = "item", id = id, name = name, icon = icon, dim = not use }
      end
    end
  end
  for _, e in ipairs(other) do usable[#usable + 1] = e end
  return usable
end

local function openPicker(kind)
  if picker:IsShown() and picker.kind == kind then picker:Hide(); return end
  picker.kind = kind
  pickerList = kind == "spell" and spellbookList() or bagList()
  pickerAt = 1
  pickerTitle:SetText(kind == "spell" and "Click a spell to add it" or "Click an item to add it (grey: no Use: effect)")
  drawPicker()
  picker:Show()
end

local bSpells = button("Spellbook...", 92, function() openPicker("spell") end)
local bBags = button("Bags...", 80, function() openPicker("item") end)
local bTry = button("Try it now", 92, function()
  if #picks == 0 then say("Add a pick first."); return end
  if not opt.revive then say("Switch the revive helper on first."); return end
  arm("test")
end)
local bindHelp = text(panel, "GameFontDisableSmall", 12, 0, 276)

-- WoW only reads a new .toc file list when the game starts, so right after an update that added
-- files (1.2.0: Data.lua, Shopping.lua; 1.3.0: Rules.lua, Checklist.lua), a /reload runs this file
-- without them: say to restart instead of failing.
local RESTART = "Restart WoW to finish this addon update: /reload doesn't load newly added addon files."
local function need(mod)
  if ns[mod] then return ns[mod] end
  say(RESTART)
end
local function openChecklist() local c = need("checklist"); if c then c.toggle() end end

local bList = button("Checklist", 84, function() openChecklist() end)
bList:SetPoint("TOPRIGHT", -28, -10)
local bHunt = button("Hunt list...", 92, function() local h = need("hunt"); if h then h.toggleWindow() end end)
bHunt:SetPoint("TOPRIGHT", -12, -208)
local bTools = button("Tools...", 76, function() local t = need("tools"); if t then t.toggle() end end)
bTools:SetPoint("RIGHT", bHunt, "LEFT", -6, 0)

-- Mage Portals is an addon of its own (mage-portals/ in the repo), installed along with this one and opened from
-- here while it's being tried out. from: the window the button is in, which makes room for it.
function ns.openPortals(from)
  if not MagePortals_Toggle then say(RESTART); return end
  local d = WarlockSixtyDB and WarlockSixtyDB.diag
  if d and from ~= panel and ns.checklist and ns.checklist.portalsFit then
    local ok, fit = pcall(ns.checklist.portalsFit)
    d.portalsFit = ok and fit or nil
  end
  MagePortals_Toggle()
  if from and MagePortalsWindow and MagePortalsWindow:IsShown() then from:Hide() end
end
--- What its buttons say: with Mage Portals looking for somebody, that too.
function ns.portalsLabel() return MagePortals_Busy and MagePortals_Busy() and "Mage Portals: on" or "Mage Portals" end
local bPortals = button("Mage Portals", 276, function() ns.openPortals(panel) end)
bPortals:SetPoint("TOPLEFT", 12, -178)

-- The flag beside the minimap button: one press saves what's going on for Claude (Tools.lua).
local fb = CreateFrame("Button", "JBFlagButton", UIParent)
fb:SetSize(20, 20)
fb:SetFrameStrata("MEDIUM")
fb:SetPoint("RIGHT", mb, "LEFT", 2, 0)
fb:RegisterForClicks("LeftButtonUp", "RightButtonUp")
fb.icon = fb:CreateTexture(nil, "ARTWORK")
fb.icon:SetAllPoints()
fb.icon:SetTexture("Interface\\Icons\\INV_BannerPVP_02")
fb:SetHighlightTexture("Interface\\Buttons\\ButtonHilight-Square")
fb:SetScript("OnClick", safe("flag", function(_, which)
  local t = need("tools")
  if t then if which == "RightButton" then t.toggle() else t.flag() end end
end))
fb:SetScript("OnEnter", function(self)
  GameTooltip:SetOwner(self, "ANCHOR_LEFT")
  GameTooltip:AddLine("Flag this for Claude")
  GameTooltip:AddLine("Something odd on screen? Press this while it's happening. After your next /reload Claude can read what was going on.", 1, 1, 1, true)
  GameTooltip:AddLine("Right-click: the tools window.", 0.7, 0.7, 0.7)
  GameTooltip:Show()
end)
fb:SetScript("OnLeave", function() GameTooltip:Hide() end)

function refresh()
  if not opt then return end
  local r, g, b, s = status()
  statusText:SetText(s)
  statusText:SetTextColor(r, g, b)
  mbText:SetTextColor(r, g, b)
  bPortals:SetText(ns.portalsLabel())
  cbChecklist:SetChecked(opt.checklist)
  cbRevive:SetChecked(opt.revive)
  cbRaidBuffs:SetChecked(opt.raidBuffs ~= false)
  cbLoot:SetChecked(opt.huntLoot == true)
  for i, row in ipairs(rows) do
    local p = picks[i]
    if p then
      row.icon:SetTexture(p.icon or "Interface\\Icons\\INV_Misc_QuestionMark")
      row.name:SetText(p.name .. (p.k == "item" and " |cff9d9d9d(item)|r" or ""))
      row:Show()
    else
      row:Hide()
    end
  end
  -- The drop box and buttons sit right under the last pick.
  local y = -232 - #picks * 26 - 4
  drop:SetPoint("TOPLEFT", 12, y)
  drop:SetShown(#picks < MAX_PICKS)
  bSpells:SetPoint("TOPLEFT", 12, y - 40)
  bBags:SetPoint("LEFT", bSpells, "RIGHT", 6, 0)
  bTry:SetPoint("LEFT", bBags, "RIGHT", 6, 0)
  local key = GetBindingKey and GetBindingKey(BIND)
  bindHelp:SetPoint("TOPLEFT", 12, y - 72)
  bindHelp:SetText(key and ("Key binding: " .. key .. ". Change it in Key Bindings > AddOns.")
    or "Tip: bind a key (or a Deck button) in Key Bindings > AddOns > Cast my revive picks.")
  panel:SetHeight(-(y - 72) + 34)
end

local function togglePanel()
  if panel:IsShown() then panel:Hide(); return end
  panel:ClearAllPoints()
  panel:SetPoint("TOPRIGHT", Minimap, "BOTTOMLEFT", 0, -8)
  refresh()
  panel:Show()
end

-- Left-click: the checklist. Right-click: this menu.
mb:SetScript("OnClick", safe("menu", function(_, mouse)
  if takeCursor() then return end
  if mouse == "RightButton" then togglePanel() else openChecklist() end
end))

-- ---------- events ----------
ui.events = CreateFrame("Frame")
local handlers = {}

function handlers.PLAYER_LOGIN()
  WarlockSixtyDB = WarlockSixtyDB or {}
  local o = WarlockSixtyDB.opt or {}
  if o.checklist == nil then o.checklist = true end
  if o.revive == nil then o.revive = true end
  if o.raidBuffs == nil then o.raidBuffs = true end
  o.mm = o.mm or 200
  WarlockSixtyDB.opt = o
  opt = o
  local all = WarlockSixtyDB.revive or {}
  WarlockSixtyDB.revive = all
  local key = UnitName("player") .. " - " .. (GetRealmName() or "?")
  all[key] = all[key] or {}
  picks = all[key]
  saveFeatures()
  placeMinimap()
  placeRevive()
  refresh()
end

-- Mage Portals' own log goes along to the checklist page's Diagnostics. (Logging out and /reload both come here,
-- just before WoW saves.)
function handlers.PLAYER_LOGOUT()
  if MagePortals_Report and WarlockSixtyDB.diag then WarlockSixtyDB.diag.portals = MagePortals_Report() end
end

function handlers.PLAYER_ENTERING_WORLD()
  if UnitIsDeadOrGhost("player") then wasDead = true end
end

function handlers.PLAYER_DEAD()
  wasDead = true
  if pending then hideRevive() end
end

-- PLAYER_ALIVE also fires when you release (you're a ghost then), so check you're really alive.
local function backToLife()
  if wasDead and not UnitIsDeadOrGhost("player") then
    wasDead = false
    arm("revive")
  end
end
handlers.PLAYER_ALIVE = backToLife
handlers.PLAYER_UNGHOST = backToLife

function handlers.PLAYER_REGEN_ENABLED()
  if afterCombat.hide then afterCombat.hide = nil; hideRevive() end
  if afterCombat.arm then local why = afterCombat.arm; afterCombat.arm = nil; arm(why) end
  if afterCombat.update then afterCombat.update = nil; if pending then showPending() end end
end

handlers.UNIT_SPELLCAST_SUCCEEDED = castDone
handlers.UPDATE_BINDINGS = function() if pending then rb.hint:SetText(bindingText()) end; refresh() end

local wrapped = {}
for event, fn in pairs(handlers) do
  wrapped[event] = safe(event, fn)
  if event ~= "UNIT_SPELLCAST_SUCCEEDED" then ui.events:RegisterEvent(event) end
end
ui.events:SetScript("OnEvent", function(_, event, ...)
  if event ~= "PLAYER_LOGIN" and not opt then return end
  wrapped[event](...)
end)

-- /w60 list (checklist), /w60 menu, /w60 tools, /w60 flag, /w60 keep, /w60 places, /w60 dots, /w60 portals (Mage Portals), /w60 session, /w60 revive (a test run), /w60 ah (Auctionator lists), /w60 buffs (raid buffs bar), /w60 hunt [name|target|clear] (hunt list), everything else goes to the checklist's /w60.
local checklistSlash = SlashCmdList.WARLOCKSIXTY
SlashCmdList.WARLOCKSIXTY = function(msg)
  local hunted = (msg or ""):match("^%s*[Hh][Uu][Nn][Tt]%f[%W]%s*(.*)$") -- before lower(): it can carry a mob's name
  msg = (msg or ""):lower()
  if hunted then
    local h = need("hunt")
    if h then h.slash(hunted) end
  elseif msg == "menu" then togglePanel()
  elseif msg == "tools" then local t = need("tools"); if t then t.toggle() end
  elseif msg == "flag" then local t = need("tools"); if t then t.flag() end
  elseif msg == "keep" then local w = need("worth"); if w then w.keepPointed() end
  elseif msg:match("^dots") then local d = need("dots"); if d then say(d.slash(msg:match("^dots%s+(%S+)"))) end
  elseif msg == "places" then local p = need("places"); if p then p.toggle() end
  elseif msg == "portals" then ns.openPortals()
  elseif msg == "session" or msg == "recap" then local r = need("recap"); if r then r.say() end
  elseif msg == "revive" then arm("test")
  elseif msg == "list" then openChecklist()
  elseif msg == "buffs debug" or msg == "raid-buffs debug" then
    local rb = need("raidBuffs")
    if rb and rb.debugAuras then rb.debugAuras() end
  elseif msg == "buffs" or msg == "raid-buffs" or msg == "raidbuffs" then
    local rb = need("raidBuffs")
    if rb then rb.toggle(); refresh() end
  elseif msg == "ah" then
    local s = need("shopping")
    local cl = ns.checklist
    if s then s.makeAll(cl and function(item) return cl.isDone(item, GetServerTime()) end) end
  elseif checklistSlash then checklistSlash(msg)
  end
end

-- For tools/addon-sim.lua only.
ns.jb = { arm = arm, addPick = addPick, removePick = removePick, spellPick = spellPick, itemPick = itemPick, macroFor = macroFor,
  button = rb, panel = panel, listButton = bList, huntButton = bHunt, toolsButton = bTools, portalsButton = bPortals, flagButton = fb, picker = picker, openPicker = openPicker, loot = cbLoot, minimap = mb, status = status,
  pending = function() return pending end }
