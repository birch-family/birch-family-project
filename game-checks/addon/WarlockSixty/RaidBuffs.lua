-- Raid buffs bar (part of JB Warlock Sixty): a vertical column of clickable boxes on the left
-- side of the screen, tuned for an Affliction Warlock in World of Warcraft: Forever.
--   1. Flask of Supreme Power      (bag count, click to drink, countdown + glow if missing/<5m)
--   2. Elixir of Shadow Power      (bag count, click to drink, countdown + glow if missing/<5m)
--   3. Demonic Sacrifice           (click to cast, countdown + glow if missing/<5m)
--   4. Demon Armor                 (click to cast, countdown + glow if missing/<5m)
--   5. Major Spellstone            (bag count, click to apply or create, countdown + glow)
--   6. Wizard Oil                  (bag count, click to apply to main hand, countdown + glow)
--   7. Food (Well Fed)             (bag count, click to eat, countdown + glow)
--   8. Raid group buffs (X/Y)      (green/yellow/red summary; hover to see which buffs are missing)
--
-- Clickable boxes use Blizzard's SecureActionButtonTemplate so clicking never taints the UI.
-- Secure macro attributes only update out of combat; timers, counts and glows update anytime.
-- Right-drag anywhere on the bar to move it; toggle with /w60 buffs or the JB right-click menu.

local _, ns = ...
ns = ns or {}

local SIZE = 36
local GAP = 4
local PAD = 5
local HEAD = 14
local LOW_SECS = 300 -- glow when missing or under 5 minutes remaining

local SLOTS = {
  {
    id = "flask", label = "Flask of Supreme Power", kind = "item",
    items = { { 13512, "Flask of Supreme Power" }, { "Flask of Natural Aggression" } },
    auras = { "supreme power", "natural aggression" },
    raidOnlyGlow = true,
    icon = "Interface\\Icons\\INV_Potion_41",
  },
  {
    id = "elixir", label = "Elixir of Shadow Power", kind = "item",
    items = { { 9264, "Elixir of Shadow Power" } },
    auras = { "shadow power" },
    raidOnlyGlow = true,
    icon = "Interface\\Icons\\INV_Potion_46",
  },
  {
    id = "sacrifice", label = "Demonic Sacrifice", kind = "spell",
    spell = "Demonic Sacrifice", spellID = 18788,
    auras = { "touch of shadow", "burning wish", "fel stamina", "fel energy", "demonic sacrifice" },
    icon = "Interface\\Icons\\Spell_Shadow_PsychicScream",
  },
  {
    id = "armor", label = "Demon Armor", kind = "spell",
    spell = "Demon Armor", spellID = 11735,
    auras = { "demon armor", "demon skin", "fel armor" },
    icon = "Interface\\Icons\\Spell_Shadow_RagingScream",
  },
  {
    id = "spellstone", label = "Major Spellstone", kind = "spellstone",
    items = { { 13603, "Major Spellstone" }, { 13602, "Greater Spellstone" }, { 5522, "Spellstone" } },
    auras = { "spellstone" },
    weaponMatch = "spellstone",
    fallbackSpell = "Create Spellstone",
    icon = "Interface\\Icons\\INV_Misc_Gem_Sapphire_01",
  },
  {
    id = "oil", label = "Wizard Oil", kind = "oil",
    items = {
      { 20749, "Brilliant Wizard Oil" },
      { 23123, "Blessed Wizard Oil" },
      { 20750, "Wizard Oil" },
      { 20746, "Lesser Wizard Oil" },
      { 20744, "Minor Wizard Oil" },
    },
    weaponEnchant = true,
    countCharges = true,
    defaultDur = 1800,
    icon = "Interface\\Icons\\INV_Potion_105",
  },
  {
    id = "food", label = "Food (Well Fed)", kind = "item",
    items = {
      { "Baked Salmon" },
      { "Lobster Stew" },
      { "Runn Tum Tuber Surprise" },
      { "Nightfin Soup" },
      { "Sagefish Delight" },
      { "Smoked Sagefish" },
      { "Dirge's Kickin' Chimaerok Chops" },
      { "Tender Wolf Steak" },
      { "Grilled Squid" },
    },
    auras = { "well fed", "runn tum tuber", "mana regeneration", "increased intellect", "increased spell" },
    fixedIcon = true,
    icon = "Interface\\Icons\\Spell_Misc_Food",
  },
}

-- Universal Horde / Forever caster raid buffs, matching single-target, group-wide and variant names.
local RAID_BUFFS = {
  { name = "Arcane Intellect",    match = { "arcane intellect", "arcane brilliance", "dalaran intellect", "dalaran brilliance" } },
  { name = "Power Word: Fortitude", match = { "power word: fortitude", "prayer of fortitude", "fortitude" } },
  { name = "Mark of the Wild",    match = { "mark of the wild", "gift of the wild" } },
  { name = "Divine Spirit",       match = { "divine spirit", "prayer of spirit" } },
  { name = "Blessing of Kings",   match = { "blessing of kings", "greater blessing of kings" } },
  { name = "Blessing of Wisdom",  match = { "blessing of wisdom", "greater blessing of wisdom", "blessing of salvation", "greater blessing of salvation" } },
}

local bar, raidBtn
local buttons = {}
local state = {} -- per-slot live state: { active, exp, dur, matched, count, bestName, icon, macro, missing }
local raidState = { have = 0, total = #RAID_BUFFS, list = {} }
local dirtyAttrs = false
local scanTip

local function opt()
  WarlockSixtyDB = WarlockSixtyDB or {}
  WarlockSixtyDB.opt = WarlockSixtyDB.opt or {}
  if WarlockSixtyDB.opt.raidBuffs == nil then WarlockSixtyDB.opt.raidBuffs = true end
  return WarlockSixtyDB.opt
end

local function say(m)
  if ns.say then ns.say(m) else DEFAULT_CHAT_FRAME:AddMessage("|cff8788eeWarlock Sixty:|r " .. m) end
end

-- ---------- game API helpers (classic + newer clients) ----------
local function inRaid()
  return (IsInRaid and IsInRaid()) and true or false
end

local function itemCount(key, includeCharges)
  local get = (C_Item and C_Item.GetItemCount) or GetItemCount
  if not get then return 0 end
  local ok, n = pcall(get, key, false, includeCharges and true or false)
  return (ok and type(n) == "number") and n or 0
end

local function itemIcon(key)
  if C_Item and C_Item.GetItemIconByID and type(key) == "number" then
    local ok, ic = pcall(C_Item.GetItemIconByID, key)
    if ok and ic then return ic end
  end
  local get = (C_Item and C_Item.GetItemInfo) or GetItemInfo
  if get then
    local ok, _, _, _, _, _, _, _, _, _, ic = pcall(get, key)
    if ok and ic then return ic end
  end
  if GetItemIcon then
    local ok, ic = pcall(GetItemIcon, key)
    if ok and ic then return ic end
  end
end

local function spellIcon(id, name)
  if C_Spell and C_Spell.GetSpellInfo then
    local ok, info = pcall(C_Spell.GetSpellInfo, id or name)
    if ok and info and info.iconID then return info.iconID end
  end
  if GetSpellInfo then
    local ok, _, _, ic = pcall(GetSpellInfo, id or name)
    if ok and ic then return ic end
  end
end

-- Read all helpful player auras into an array of { name, lower, icon, dur, exp }.
local function readPlayerAuras()
  local out = {}
  if C_UnitAuras and C_UnitAuras.GetAuraDataByIndex then
    for i = 1, 40 do
      local ok, a = pcall(C_UnitAuras.GetAuraDataByIndex, "player", i, "HELPFUL")
      if not ok or not a or not a.name then break end
      out[#out + 1] = {
        name = a.name, lower = a.name:lower(), icon = a.icon,
        dur = tonumber(a.duration) or 0, exp = tonumber(a.expirationTime) or 0,
      }
    end
  elseif UnitBuff then
    for i = 1, 40 do
      local ok, name, icon, _, _, dur, exp = pcall(UnitBuff, "player", i)
      if not ok or not name then break end
      out[#out + 1] = {
        name = name, lower = name:lower(), icon = icon,
        dur = tonumber(dur) or 0, exp = tonumber(exp) or 0,
      }
    end
  end
  return out
end

local function findAura(auras, patterns)
  if not patterns then return nil end
  for _, a in ipairs(auras) do
    for _, pat in ipairs(patterns) do
      if a.lower:find(pat, 1, true) then return a end
    end
  end
  return nil
end

-- Hidden scanning tooltip to inspect main-hand weapon imbue text when needed (e.g. Wizard Oil vs Spellstone).
local function mainHandText()
  if not CreateFrame or not UIParent then return "" end
  if not scanTip then
    local ok, tip = pcall(CreateFrame, "GameTooltip", "JBRaidBuffsScanTip", nil, "GameTooltipTemplate")
    scanTip = ok and tip or false
    if scanTip and scanTip.SetOwner then scanTip:SetOwner(UIParent, "ANCHOR_NONE") end
  end
  if not scanTip or not scanTip.SetInventoryItem then return "" end
  scanTip:ClearLines()
  local ok = pcall(scanTip.SetInventoryItem, scanTip, "player", 16)
  if not ok then return "" end
  local lines = {}
  local n = (scanTip.NumLines and tonumber(scanTip:NumLines())) or 0
  for i = 1, n do
    local fs = _G["JBRaidBuffsScanTipTextLeft" .. i]
    local t = fs and fs.GetText and fs:GetText()
    if type(t) == "string" and t ~= "" then lines[#lines + 1] = t:lower() end
  end
  return table.concat(lines, "\n")
end

-- Count items (or total charges when includeCharges is true) from a priority list; returns total, best owned item name, icon, and item ID.
local function scanItems(list, includeCharges)
  local total, bestName, bestIcon, bestId = 0, nil, nil, nil
  for _, entry in ipairs(list or {}) do
    local id = type(entry[1]) == "number" and entry[1] or nil
    local name = id and entry[2] or entry[1]
    local n = id and itemCount(id, includeCharges) or 0
    if n == 0 and name then n = itemCount(name, includeCharges) end
    if n > 0 then
      total = total + n
      if not bestName then
        bestName = name
        bestId = id
        bestIcon = (id and itemIcon(id)) or (name and itemIcon(name))
      end
    elseif not bestIcon then
      bestIcon = (id and itemIcon(id)) or (name and itemIcon(name))
    end
  end
  return total, bestName, bestIcon, bestId
end

-- Format remaining seconds compactly to fit inside a 36px box (like WoW action button cooldowns).
local function fmtTime(secs)
  if not secs or secs <= 0 then return "" end
  if secs >= 3600 then
    local h = math.floor(secs / 3600)
    local m = math.floor((secs % 3600) / 60)
    return m > 0 and ("%dh%02d"):format(h, m) or (h .. "h")
  end
  if secs >= 60 then return math.ceil(secs / 60) .. "m" end
  return math.ceil(secs) .. "s"
end

-- ---------- secure attributes (deferred if in combat) ----------
local function applyMacros()
  if InCombatLockdown and InCombatLockdown() then dirtyAttrs = true; return end
  dirtyAttrs = false
  for i, slot in ipairs(SLOTS) do
    local b = buttons[i]
    local st = state[slot.id]
    if b and st and b.lastMacro ~= st.macro then
      b:SetAttribute("type", "macro")
      b:SetAttribute("macrotext", st.macro or "")
      b.lastMacro = st.macro
    end
  end
end

-- ---------- visual update ----------
local function setBorder(frame, r, g, b, a)
  if not frame.borders then return end
  for _, tex in ipairs(frame.borders) do tex:SetColorTexture(r, g, b, a or 1) end
end

local function updateTimers(now)
  if not bar or not bar:IsShown() then return end
  local raid = inRaid()
  for i, slot in ipairs(SLOTS) do
    local b = buttons[i]
    local st = state[slot.id]
    if b and st then
      local rem = (st.active and st.exp and st.exp > 0) and (st.exp - now) or 0
      local low = not st.active or (st.exp and st.exp > 0 and rem <= LOW_SECS)
      local shouldGlow = low and (not slot.raidOnlyGlow or raid)
      st.rem = rem
      st.low = low
      st.glow = shouldGlow
      if st.active and rem > 0 then
        b.timer:SetText(fmtTime(rem))
        if rem <= LOW_SECS then b.timer:SetTextColor(1, 0.82, 0.2) else b.timer:SetTextColor(1, 1, 1) end
      else
        b.timer:SetText("")
      end
      if shouldGlow then
        setBorder(b, 1, 0.78, 0.15, 1)
        b.glow:Show()
        if b.pulse and not b.pulsing then b.pulse:Play(); b.pulsing = true end
      elseif st.active then
        setBorder(b, 0.35, 0.90, 0.32, 0.95)
        b.glow:Hide()
        if b.pulse and b.pulsing then b.pulse:Stop(); b.pulsing = false end
      else
        setBorder(b, 0.35, 0.30, 0.48, 0.9)
        b.glow:Hide()
        if b.pulse and b.pulsing then b.pulse:Stop(); b.pulsing = false end
      end
      if b.icon and b.icon.SetDesaturated then
        b.icon:SetDesaturated((not st.active and st.count == 0 and slot.kind ~= "spell" and slot.kind ~= "spellstone") and true or false)
      end
    end
  end
end

local function refresh()
  if not bar then return end
  local now = (GetTime and GetTime()) or 0
  local auras = readPlayerAuras()
  local hasMH, mhExpMs, _, _, hasOH, ohExpMs = false, 0, nil, nil, false, 0
  if GetWeaponEnchantInfo then
    local ok, a, b, c, d, e, f = pcall(GetWeaponEnchantInfo)
    if ok then hasMH, mhExpMs, hasOH, ohExpMs = a, b or 0, e, f or 0 end
  end
  local mhText = (hasMH and mainHandText()) or ""

  for i, slot in ipairs(SLOTS) do
    local st = state[slot.id] or {}
    state[slot.id] = st
    st.active, st.exp, st.dur, st.matched = false, 0, 0, nil
    st.count, st.bestName, st.macro = nil, nil, ""

    -- Bag count & click macro
    if slot.kind == "item" then
      local n, best, ic = scanItems(slot.items, slot.countCharges)
      st.count, st.bestName = n, best
      st.icon = (not slot.fixedIcon and ic) or slot.icon
      if best then st.macro = "/use " .. best end
    elseif slot.kind == "oil" then
      local n, best, ic, bestId = scanItems(slot.items, slot.countCharges)
      st.count, st.bestName = n, best
      st.icon = (not slot.fixedIcon and ic) or slot.icon
      if best then
        local ref = bestId and ("item:" .. bestId) or best
        st.macro = "/use " .. ref .. "\n/use 16\n/click StaticPopup1Button1"
      end
    elseif slot.kind == "spellstone" then
      local n, best, ic, bestId = scanItems(slot.items, slot.countCharges)
      st.count, st.bestName = n, best
      st.icon = (not slot.fixedIcon and ic) or slot.icon
      if best then
        local ref = bestId and ("item:" .. bestId) or best
        st.macro = "/use " .. ref .. "\n/use 16\n/click StaticPopup1Button1"
      elseif slot.fallbackSpell then st.macro = "/cast " .. slot.fallbackSpell end
    elseif slot.kind == "spell" then
      st.icon = (not slot.fixedIcon and spellIcon(slot.spellID, slot.spell)) or slot.icon
      st.macro = "/cast " .. slot.spell
    end

    -- Active buff / weapon imbue detection
    local hit = findAura(auras, slot.auras)
    if hit then
      st.active = true
      st.exp = hit.exp
      st.dur = hit.dur
      st.matched = hit.name
      if hit.icon and not slot.fixedIcon then st.icon = hit.icon end
    elseif slot.weaponMatch and hasMH and mhText:find(slot.weaponMatch, 1, true) then
      local rem = (mhExpMs or 0) / 1000
      st.active = rem > 0
      st.exp = now + rem
      st.dur = math.max(rem, 1800)
      st.matched = slot.label
    elseif slot.weaponMatch and hasOH and (ohExpMs or 0) > 0 then
      local rem = (ohExpMs or 0) / 1000
      st.active = rem > 0
      st.exp = now + rem
      st.dur = math.max(rem, 1800)
      st.matched = slot.label
    elseif slot.weaponEnchant and hasMH and (mhExpMs or 0) > 0 then
      -- Active main-hand temporary enchant (Wizard Oil). Ignore only if tooltip exclusively names Spellstone.
      local onlyStone = mhText ~= "" and mhText:find("spellstone", 1, true) and not mhText:find("wizard oil", 1, true)
      if not onlyStone then
        local rem = (mhExpMs or 0) / 1000
        st.active = rem > 0
        st.exp = now + rem
        st.dur = math.max(rem, slot.defaultDur or 1800)
        st.matched = st.bestName or slot.label
      end
    end

    local b = buttons[i]
    if b then
      b.icon:SetTexture(st.icon or slot.icon)
      if st.count ~= nil then
        b.count:SetText(tostring(st.count))
        if st.count == 0 then b.count:SetTextColor(1, 0.35, 0.35) else b.count:SetTextColor(1, 1, 1) end
        b.count:Show()
      else
        b.count:Hide()
      end
      if b.cd and b.cd.SetCooldown then
        if st.active and st.dur and st.dur > 0 and st.exp and st.exp > now then
          local start = st.exp - st.dur
          if b.cdStart ~= start or b.cdDur ~= st.dur then
            b.cd:SetCooldown(start, st.dur)
            b.cdStart, b.cdDur = start, st.dur
          end
        elseif b.cdDur ~= 0 then
          if b.cd.Clear then b.cd:Clear() else b.cd:SetCooldown(0, 0) end
          b.cdStart, b.cdDur = 0, 0
        end
      end
    end
  end

  -- Raid group buffs summary (flexible alias matching)
  local have = 0
  local list = {}
  for i, rb in ipairs(RAID_BUFFS) do
    local hit = findAura(auras, rb.match)
    if hit then have = have + 1 end
    list[i] = {
      name = rb.name,
      have = hit ~= nil,
      matched = hit and hit.name or nil,
      exp = hit and hit.exp or 0,
    }
  end
  raidState.have = have
  raidState.total = #RAID_BUFFS
  raidState.list = list

  if raidBtn then
    local missing = raidState.total - have
    raidBtn.value:SetText(have .. "/" .. raidState.total)
    if missing == 0 then
      raidBtn.value:SetTextColor(0.35, 1, 0.45)
      raidBtn.bg:SetColorTexture(0.08, 0.24, 0.10, 0.92)
      setBorder(raidBtn, 0.35, 0.90, 0.32, 1)
    elseif missing <= 2 then
      raidBtn.value:SetTextColor(1, 0.86, 0.28)
      raidBtn.bg:SetColorTexture(0.26, 0.20, 0.05, 0.92)
      setBorder(raidBtn, 1, 0.80, 0.20, 1)
    else
      raidBtn.value:SetTextColor(1, 0.38, 0.38)
      raidBtn.bg:SetColorTexture(0.28, 0.07, 0.08, 0.92)
      setBorder(raidBtn, 0.95, 0.30, 0.30, 1)
    end
  end

  applyMacros()
  updateTimers(now)
end

-- ---------- building the vertical bar ----------
local function addBorder(frame, thickness)
  local t = thickness or 2
  local top = frame:CreateTexture(nil, "OVERLAY"); top:SetPoint("TOPLEFT"); top:SetPoint("TOPRIGHT"); top:SetHeight(t)
  local bot = frame:CreateTexture(nil, "OVERLAY"); bot:SetPoint("BOTTOMLEFT"); bot:SetPoint("BOTTOMRIGHT"); bot:SetHeight(t)
  local lft = frame:CreateTexture(nil, "OVERLAY"); lft:SetPoint("TOPLEFT"); lft:SetPoint("BOTTOMLEFT"); lft:SetWidth(t)
  local rgt = frame:CreateTexture(nil, "OVERLAY"); rgt:SetPoint("TOPRIGHT"); rgt:SetPoint("BOTTOMRIGHT"); rgt:SetWidth(t)
  frame.borders = { top, bot, lft, rgt }
end

local function savePos()
  local x, y = bar:GetCenter()
  local ux, uy = UIParent:GetCenter()
  if x and ux then
    opt().raidBuffsPos = { math.floor(x - ux + 0.5), math.floor(y - uy + 0.5) }
  end
end

local function placeBar()
  if not bar then return end
  bar:ClearAllPoints()
  local p = opt().raidBuffsPos
  if p and p[1] and p[2] then
    bar:SetPoint("CENTER", UIParent, "CENTER", p[1], p[2])
  else
    bar:SetPoint("LEFT", UIParent, "LEFT", 14, 40)
  end
end

local function attachDrag(frame)
  frame:RegisterForDrag("RightButton")
  frame:SetScript("OnDragStart", function()
    if not (InCombatLockdown and InCombatLockdown()) then bar:StartMoving() end
  end)
  frame:SetScript("OnDragStop", function()
    bar:StopMovingOrSizing()
    savePos()
  end)
end

local function showSlotTooltip(self, slot)
  local st = state[slot.id] or {}
  local now = (GetTime and GetTime()) or 0
  GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
  GameTooltip:SetText(slot.label, 1, 0.82, 0)
  if st.active then
    local rem = (st.exp and st.exp > now) and fmtTime(st.exp - now) or "active"
    local who = st.matched and st.matched ~= slot.label and (" (" .. st.matched .. ")") or ""
    GameTooltip:AddLine("Active" .. who .. ": " .. rem .. " remaining", 0.35, 1, 0.45)
  else
    GameTooltip:AddLine(slot.raidOnlyGlow and not inRaid() and "Not active (glows in raid)" or "Missing!", 1, 0.35, 0.35)
  end
  if st.count ~= nil then
    local what = slot.countCharges and "Charges in bags" or "In bags"
    if st.count > 0 then
      GameTooltip:AddLine(("%s: %d (%s)"):format(what, st.count, st.bestName or slot.label), 1, 1, 1)
    else
      GameTooltip:AddLine(what .. ": 0", 1, 0.45, 0.45)
    end
  end
  if st.macro and st.macro ~= "" then
    local action = slot.kind == "spell" and ("Click to cast " .. slot.spell)
      or (slot.kind == "spellstone" and (st.bestName and ("Click to apply " .. st.bestName) or "Click to create Spellstone"))
      or (slot.kind == "oil" and ("Click to apply " .. (st.bestName or "Wizard Oil") .. " to main hand"))
      or ("Click to use " .. (st.bestName or slot.label))
    GameTooltip:AddLine(action, 0.7, 0.9, 1)
  end
  GameTooltip:AddLine("Right-drag to move · /w60 buffs to hide", 0.65, 0.65, 0.65)
  GameTooltip:Show()
end

local function showRaidTooltip(self)
  local now = (GetTime and GetTime()) or 0
  GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
  GameTooltip:SetText(("Raid buffs (%d/%d)"):format(raidState.have, raidState.total), 1, 0.82, 0)
  for _, entry in ipairs(raidState.list) do
    if entry.have then
      local rem = (entry.exp and entry.exp > now) and (" (" .. fmtTime(entry.exp - now) .. ")") or ""
      local label = entry.matched or entry.name
      GameTooltip:AddLine("  + " .. label .. rem, 0.35, 1, 0.45)
    else
      GameTooltip:AddLine("  - " .. entry.name .. " (missing)", 1, 0.38, 0.38)
    end
  end
  GameTooltip:AddLine("Right-drag bar to move · /w60 buffs to hide", 0.65, 0.65, 0.65)
  GameTooltip:Show()
end

local function build()
  if bar then return end
  local totalSlots = #SLOTS + 1
  local w = SIZE + PAD * 2
  local h = PAD + HEAD + totalSlots * (SIZE + GAP) - GAP + PAD
  bar = CreateFrame("Frame", "JBRaidBuffsBar", UIParent)
  bar:SetSize(w, h)
  bar:SetFrameStrata("MEDIUM")
  bar:SetClampedToScreen(true)
  bar:SetMovable(true)
  bar:EnableMouse(true)
  attachDrag(bar)

  local bg = bar:CreateTexture(nil, "BACKGROUND")
  bg:SetAllPoints()
  bg:SetColorTexture(0.06, 0.04, 0.10, 0.88)
  local edge = bar:CreateTexture(nil, "BORDER")
  edge:SetPoint("TOPLEFT"); edge:SetPoint("TOPRIGHT"); edge:SetHeight(2)
  edge:SetColorTexture(0.53, 0.53, 0.93, 1)

  local head = bar:CreateFontString(nil, "ARTWORK", "GameFontDisableSmall")
  head:SetPoint("TOP", 0, -4)
  head:SetText("BUFFS")

  local keyDown = GetCVarBool and GetCVarBool("ActionButtonUseKeyDown")
  local clickEvent = keyDown and "LeftButtonDown" or "LeftButtonUp"

  for i, slot in ipairs(SLOTS) do
    local y = -(PAD + HEAD + (i - 1) * (SIZE + GAP))
    local b = CreateFrame("Button", "JBRaidBuffsBtn" .. i, bar, "SecureActionButtonTemplate")
    b:SetSize(SIZE, SIZE)
    b:SetPoint("TOPLEFT", PAD, y)
    b:RegisterForClicks(clickEvent)
    b:SetAttribute("type", "macro")
    b:SetAttribute("macrotext", "")
    attachDrag(b)
    if slot.kind == "oil" or slot.kind == "spellstone" then
      -- Fallback: if the weapon-imbue targeting cursor stays active after clicking, pop open the
      -- Character panel so the weapon can be clicked right away.
      b:HookScript("PostClick", function()
        if SpellIsTargeting and SpellIsTargeting() then
          if ToggleCharacter and not (CharacterFrame and CharacterFrame:IsShown()) then
            ToggleCharacter("PaperDollFrame")
          end
        end
      end)
    end

    b.icon = b:CreateTexture(nil, "ARTWORK")
    b.icon:SetAllPoints()
    b.icon:SetTexture(slot.icon)
    b:SetHighlightTexture("Interface\\Buttons\\ButtonHilight-Square")

    local okCd, cd = pcall(CreateFrame, "Cooldown", nil, b, "CooldownFrameTemplate")
    if okCd and cd then
      cd:SetAllPoints()
      if cd.SetDrawEdge then cd:SetDrawEdge(false) end
      if cd.SetHideCountdownNumbers then cd:SetHideCountdownNumbers(true) end
      b.cd = cd
    end

    -- Pulsing gold glow overlay when buff is missing or under 5 minutes.
    b.glow = b:CreateTexture(nil, "OVERLAY")
    b.glow:SetTexture("Interface\\Buttons\\UI-ActionButton-Border")
    b.glow:SetBlendMode("ADD")
    b.glow:SetSize(SIZE + 22, SIZE + 22)
    b.glow:SetPoint("CENTER")
    b.glow:SetVertexColor(1, 0.82, 0.15, 0.9)
    b.glow:Hide()
    if b.glow.CreateAnimationGroup then
      b.pulse = b.glow:CreateAnimationGroup()
      b.pulse:SetLooping("REPEAT")
      local a1 = b.pulse:CreateAnimation("Alpha"); a1:SetFromAlpha(0.3); a1:SetToAlpha(1); a1:SetDuration(0.65); a1:SetOrder(1)
      local a2 = b.pulse:CreateAnimation("Alpha"); a2:SetFromAlpha(1); a2:SetToAlpha(0.3); a2:SetDuration(0.65); a2:SetOrder(2)
    end
    addBorder(b, 2)

    b.timer = b:CreateFontString(nil, "OVERLAY")
    b.timer:SetFont("Fonts\\FRIZQT__.TTF", 11, "OUTLINE")
    b.timer:SetPoint("CENTER", 0, 2)

    b.count = b:CreateFontString(nil, "OVERLAY")
    b.count:SetFont("Fonts\\FRIZQT__.TTF", 11, "OUTLINE")
    b.count:SetPoint("BOTTOMRIGHT", -1, 1)

    b:SetScript("OnEnter", function(self) showSlotTooltip(self, slot) end)
    b:SetScript("OnLeave", function() GameTooltip:Hide() end)
    b.slot = slot
    buttons[i] = b
  end

  -- Final box: Raid group buffs summary (X/Y, green/yellow/red, hover to expand missing list).
  local ry = -(PAD + HEAD + #SLOTS * (SIZE + GAP))
  raidBtn = CreateFrame("Frame", "JBRaidBuffsGroupBox", bar)
  raidBtn:SetSize(SIZE, SIZE)
  raidBtn:SetPoint("TOPLEFT", PAD, ry)
  raidBtn:EnableMouse(true)
  attachDrag(raidBtn)

  raidBtn.bg = raidBtn:CreateTexture(nil, "BACKGROUND")
  raidBtn.bg:SetAllPoints()
  raidBtn.bg:SetColorTexture(0.28, 0.07, 0.08, 0.92)
  addBorder(raidBtn, 2)

  local rlbl = raidBtn:CreateFontString(nil, "ARTWORK")
  rlbl:SetFont("Fonts\\FRIZQT__.TTF", 8, "OUTLINE")
  rlbl:SetPoint("TOP", 0, -3)
  rlbl:SetText("RAID")
  rlbl:SetTextColor(0.85, 0.85, 0.95)

  raidBtn.value = raidBtn:CreateFontString(nil, "OVERLAY")
  raidBtn.value:SetFont("Fonts\\FRIZQT__.TTF", 13, "OUTLINE")
  raidBtn.value:SetPoint("CENTER", 0, -4)
  raidBtn.value:SetText("0/" .. #RAID_BUFFS)

  raidBtn:SetScript("OnEnter", showRaidTooltip)
  raidBtn:SetScript("OnLeave", function() GameTooltip:Hide() end)

  -- Lightweight 1-second timer tick only while visible (no per-frame allocations).
  local elapsed = 0
  bar:SetScript("OnUpdate", function(_, dt)
    elapsed = elapsed + (dt or 0)
    if elapsed >= 1 then
      elapsed = 0
      updateTimers((GetTime and GetTime()) or 0)
    end
  end)

  placeBar()
end

local function setVisible(on)
  if InCombatLockdown and InCombatLockdown() then
    say("Wait until combat ends to show or hide the raid buffs bar.")
    return false
  end
  opt().raidBuffs = on and true or false
  if not bar then build() end
  if on then
    refresh()
    bar:Show()
  else
    bar:Hide()
  end
  return true
end

local function toggle()
  local nextOn = not (opt().raidBuffs and bar and bar:IsShown())
  if setVisible(nextOn) then
    say("Raid buffs bar " .. (opt().raidBuffs and "shown. Right-drag to move it." or "hidden. Type /w60 buffs to show it again."))
  end
end

-- ---------- events ----------
local evFrame = CreateFrame("Frame")
evFrame:SetScript("OnEvent", function(_, event, unit)
  if event == "UNIT_AURA" and unit ~= "player" then return end
  if event == "UNIT_INVENTORY_CHANGED" and unit ~= "player" then return end
  local ok, err = pcall(function()
    if event == "PLAYER_LOGIN" then
      build()
      placeBar()
      if opt().raidBuffs then refresh(); bar:Show() else bar:Hide() end
      return
    end
    if event == "PLAYER_REGEN_ENABLED" then
      if dirtyAttrs then applyMacros() end
      if bar and bar:IsShown() then refresh() end
      return
    end
    if bar and bar:IsShown() then refresh() end
  end)
  if not ok and ns.noteError then ns.noteError("RaidBuffs " .. tostring(event), err) end
end)

for _, e in ipairs({
  "PLAYER_LOGIN", "PLAYER_ENTERING_WORLD", "UNIT_AURA", "BAG_UPDATE_DELAYED",
  "UNIT_INVENTORY_CHANGED", "SPELLS_CHANGED", "GROUP_ROSTER_UPDATE", "PLAYER_REGEN_ENABLED",
}) do
  pcall(evFrame.RegisterEvent, evFrame, e)
end

ns.raidBuffs = {
  toggle = toggle,
  setVisible = setVisible,
  refresh = refresh,
  SLOTS = SLOTS,
  RAID_BUFFS = RAID_BUFFS,
  -- for tools/addon-sim.lua
  ui = function() return { bar = bar, buttons = buttons, raidBtn = raidBtn, state = state, raidState = raidState } end,
}
