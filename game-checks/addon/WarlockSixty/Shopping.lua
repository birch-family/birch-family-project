-- Auctionator shopping lists for checklist items (part of JB Warlock Sixty).
-- Any checklist item with Auctionator searches (ah in src/items.js) gets one list, named by its
-- ahn ("JB: Expert writs: Gadgetzan" and so on), one search per name. A plain item-name search
-- isn't exact, so it also finds a writ named after the item. Making a list again replaces it, so
-- the buttons are safe to press whenever the checklist changes.
-- Uses Auctionator's public API (Auctionator.API.v1.CreateShoppingList), never its internals.
-- The item data comes from Data.lua, generated from the checklist's src/items.js.

local _, ns = ...
ns = ns or {}

local CALLER = "WarlockSixty"

local function say(m) if ns.say then ns.say(m) else print(m) end end

-- Auctionator's API, or nil when Auctionator isn't installed and enabled.
local function api()
  local a = Auctionator and Auctionator.API and Auctionator.API.v1
  if type(a) == "table" and type(a.CreateShoppingList) == "function" then return a end
end

local function hasList(item) return type(item.ah) == "table" and #item.ah > 0 end
local function listName(item) return item.ahn or ("JB: " .. tostring(item.t):gsub("%s*%(%d+%)$", "")) end

-- One search. With a count to buy (item.ahq: the craft and profession lists), an exact-name search
-- for that many, through Auctionator's own converter; a plain name search where it hasn't one.
local function term(a, name, qty)
  if qty and qty > 0 and type(a.ConvertToSearchString) == "function" then
    local ok, s = pcall(a.ConvertToSearchString, CALLER, { searchString = name, isExact = true, quantity = qty })
    if ok and type(s) == "string" and s ~= "" then return s end
  end
  return name
end

local function create(a, item)
  local terms = {}
  for i, name in ipairs(item.ah) do terms[i] = term(a, name, item.ahq and item.ahq[i]) end
  local ok, err = pcall(a.CreateShoppingList, CALLER, listName(item), terms)
  if not ok and ns.noteError then ns.noteError("Auctionator", err) end
  return ok, err
end

local NOT_LOADED = "Auctionator isn't loaded. Turn it on in the AddOns list (character select), then try again."
local WHERE = "At the Auction House, open Auctionator's Shopping tab and pick it."
local WHERE_ALL = "At the Auction House, open Auctionator's Shopping tab and pick one."

-- Make (or remake) one item's list. item is an entry of ns.ITEMS with ah.
local function make(item)
  local a = api()
  if not a then say(NOT_LOADED); return false end
  local ok, err = create(a, item)
  if not ok then say("Auctionator couldn't make the list: " .. tostring(err)); return false end
  say(('Auctionator list "%s" is ready: %d searches. %s'):format(listName(item), #item.ah, WHERE))
  return true
end

-- Make the list of every checklist item that has one and isn't done yet (/w60 ah).
-- isDone(item) is the checklist's; without it every list is made.
local function makeAll(isDone)
  local a = api()
  if not a then say(NOT_LOADED); return 0 end
  local made, names = 0, {}
  local all = (ns.checklist and ns.checklist.allItems and ns.checklist.allItems()) or ns.ITEMS or {}
  for _, item in ipairs(all) do
    if hasList(item) and not (isDone and isDone(item)) then
      local ok, err = create(a, item)
      if ok then made = made + 1; names[#names + 1] = listName(item)
      else say("Auctionator couldn't make " .. listName(item) .. ": " .. tostring(err)) end
    end
  end
  if made > 0 then say(("Auctionator lists ready: %s. %s"):format(table.concat(names, ", "), WHERE_ALL))
  else say("Nothing left to shop for: every checklist item with an AH list is done.") end
  return made
end

-- ---------- embedded "AH list" button inside the profession window (below Auctionator's Profit: line) ----------
local tsBtn, craftBtn, profBtn
local hookedTS, hookedCraft, hookedProf = false, false, false
local pendingTS, pendingCraft, pendingProf = false, false, false

-- Find Auctionator's "Profit: ..." FontString (or CraftingInfo container) inside a profession frame.
local function findProfitAnchor(root, depth)
  if not root or (depth or 0) > 4 then return nil end
  if root.GetRegions then
    local ok, regions = pcall(function() return { root:GetRegions() } end)
    if ok and regions then
      for _, reg in ipairs(regions) do
        if reg and reg.GetText and (not reg.IsShown or reg:IsShown()) then
          local okT, txt = pcall(reg.GetText, reg)
          if okT and type(txt) == "string" and txt:lower():find("profit", 1, true) then
            return reg
          end
        end
      end
    end
  end
  if root.GetChildren then
    local ok, children = pcall(function() return { root:GetChildren() } end)
    if ok and children then
      for _, child in ipairs(children) do
        if child and child ~= tsBtn and child ~= craftBtn and child ~= profBtn and (not child.IsShown or child:IsShown()) then
          local hit = findProfitAnchor(child, (depth or 0) + 1)
          if hit then return hit end
          if child.GetName then
            local okN, nm = pcall(child.GetName, child)
            if okN and type(nm) == "string" then
              local low = nm:lower()
              if low:find("auctionator", 1, true) and (low:find("craft", 1, true) or low:find("profit", 1, true)) then
                return child
              end
            end
          end
        end
      end
    end
  end
  return nil
end

local function isDescendantOf(obj, ancestor)
  if not obj or not ancestor then return false end
  local cur = obj
  for _ = 1, 6 do
    if cur == ancestor then return true end
    if not cur.GetParent then break end
    local ok, p = pcall(cur.GetParent, cur)
    if not ok or not p or p == cur then break end
    cur = p
  end
  return false
end

local function itemName(id)
  if not id then return nil end
  if C_Item and C_Item.GetItemNameByID then
    local ok, n = pcall(C_Item.GetItemNameByID, id)
    if ok and type(n) == "string" and n ~= "" then return n end
  end
  local get = (C_Item and C_Item.GetItemInfo) or GetItemInfo
  if get then
    local ok, n = pcall(get, id)
    if ok and type(n) == "string" and n ~= "" then return n end
  end
  if C_Item and C_Item.RequestLoadItemDataByID then pcall(C_Item.RequestLoadItemDataByID, id) end
  return nil
end

local function isBasicSlot(slot)
  if type(slot) ~= "table" then return false end
  if slot.required == false then return false end
  if slot.reagentType ~= nil then
    local basic = Enum and Enum.CraftingReagentType and Enum.CraftingReagentType.Basic
    if basic ~= nil then
      if slot.reagentType ~= basic then return false end
    elseif slot.reagentType ~= 1 then
      return false
    end
  end
  return true
end

-- Collect deduplicated craft components, summing quantities if repeated: one search per component
-- (ah) with its purchase count (ahq), made into exact-name searches for that many.
local function newMatCollector()
  local order, qtys, lines = {}, {}, {}
  return {
    add = function(mName, qty)
      if type(mName) ~= "string" or mName == "" then return end
      local q = math.max(1, tonumber(qty) or 1)
      lines[#lines + 1] = mName .. " x" .. q
      if not qtys[mName] then
        order[#order + 1] = mName
        qtys[mName] = q
      else
        qtys[mName] = qtys[mName] + q
      end
    end,
    build = function(rName)
      if #order == 0 then return nil end
      local terms, counts = {}, {}
      for i, mName in ipairs(order) do
        terms[i], counts[i] = mName, qtys[mName]
      end
      return { t = rName, ah = terms, ahq = counts, ahn = "JB: Craft " .. rName, lines = lines }
    end,
    count = function() return #order end,
  }
end

local function readModernRecipeById(recipeID, fallbackName)
  if not recipeID or not C_TradeSkillUI then return nil end
  local rName = fallbackName
  local mats = newMatCollector()
  if C_TradeSkillUI.GetRecipeSchematic then
    local okS, schem = pcall(C_TradeSkillUI.GetRecipeSchematic, recipeID, false)
    if okS and type(schem) == "table" then
      if type(schem.name) == "string" and schem.name ~= "" then rName = schem.name end
      if type(schem.reagentSlotSchematics) == "table" then
        for _, slot in ipairs(schem.reagentSlotSchematics) do
          if isBasicSlot(slot) and type(slot.reagents) == "table" then
            local mid
            for _, rg in ipairs(slot.reagents) do
              if type(rg) == "table" and tonumber(rg.itemID) then mid = tonumber(rg.itemID); break end
            end
            local mName = (mid and itemName(mid)) or (slot.slotInfo and slot.slotInfo.slotText)
            mats.add(mName, slot.quantityRequired)
          end
        end
      end
    end
  end
  if mats.count() == 0 and C_TradeSkillUI.GetRecipeNumReagents and C_TradeSkillUI.GetRecipeReagentInfo then
    local okN, num = pcall(C_TradeSkillUI.GetRecipeNumReagents, recipeID)
    if okN and type(num) == "number" and num > 0 then
      for r = 1, num do
        local okR, mName, _, mQty = pcall(C_TradeSkillUI.GetRecipeReagentInfo, recipeID, r)
        if okR then mats.add(mName, mQty) end
      end
    end
  end
  if mats.count() == 0 then return nil end
  if (not rName or rName == "") and C_TradeSkillUI.GetRecipeInfo then
    local okI, info = pcall(C_TradeSkillUI.GetRecipeInfo, recipeID)
    if okI and type(info) == "table" then rName = info.name end
  end
  rName = (type(rName) == "string" and rName ~= "") and rName or ("Recipe " .. tostring(recipeID))
  return mats.build(rName)
end

local function readProfessionsRecipe()
  local page = type(ProfessionsFrame) == "table" and type(ProfessionsFrame.CraftingPage) == "table" and ProfessionsFrame.CraftingPage or nil
  local form = page and type(page.SchematicForm) == "table" and page.SchematicForm or nil
  if not form then return nil end
  local info
  if form.GetRecipeInfo then
    local ok, r = pcall(form.GetRecipeInfo, form)
    if ok and type(r) == "table" then info = r end
  end
  if not info and type(form.currentRecipeInfo) == "table" then info = form.currentRecipeInfo end
  local rid = info and tonumber(info.recipeID)
  if not rid then return nil end
  return readModernRecipeById(rid, info.name)
end

local function lastVisibleReagent(prefix)
  local last
  for i = 1, 8 do
    local f = _G[prefix .. i]
    if f and (not f.IsShown or f:IsShown()) then last = f end
  end
  return last
end

local function makeProfButton(name, parent)
  local b = CreateFrame("Button", name, parent, "UIPanelButtonTemplate")
  b:SetSize(72, 22)
  b:SetText("AH list")
  b:SetScript("OnClick", function(self)
    if self.recipe then make(self.recipe) end
  end)
  b:SetScript("OnEnter", function(self)
    local r = self.recipe
    if not r then return end
    GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
    GameTooltip:SetText("Auctionator", 1, 0.82, 0)
    GameTooltip:AddLine('Makes or refreshes the Auctionator shopping list "' .. listName(r) .. '" for all components:', 1, 1, 1, true)
    for _, line in ipairs(r.lines or r.ah or {}) do
      GameTooltip:AddLine("  " .. line, 0.8, 0.95, 1)
    end
    GameTooltip:Show()
  end)
  b:SetScript("OnLeave", function() GameTooltip:Hide() end)
  b:Hide()
  return b
end

local function readTradeSkillRecipe()
  local det = type(TradeSkillFrame) == "table" and type(TradeSkillFrame.DetailsFrame) == "table" and TradeSkillFrame.DetailsFrame or nil
  if det and tonumber(det.selectedRecipeID) then
    local rec = readModernRecipeById(tonumber(det.selectedRecipeID))
    if rec then return rec end
  end
  if not GetTradeSkillSelectionIndex or not GetTradeSkillInfo or not GetTradeSkillNumReagents or not GetTradeSkillReagentInfo then
    return nil
  end
  local okIdx, idx = pcall(GetTradeSkillSelectionIndex)
  if not okIdx or type(idx) ~= "number" or idx <= 0 then return nil end
  local okI, rName, kind = pcall(GetTradeSkillInfo, idx)
  if not okI or not rName or rName == "" or kind == "header" then return nil end
  local okN, num = pcall(GetTradeSkillNumReagents, idx)
  if not okN or type(num) ~= "number" or num <= 0 then return nil end
  local mats = newMatCollector()
  for r = 1, num do
    local okR, mName, _, mQty = pcall(GetTradeSkillReagentInfo, idx, r)
    if okR then mats.add(mName, mQty) end
  end
  return mats.build(rName)
end

local function readCraftRecipe()
  if not GetCraftSelectionIndex or not GetCraftInfo or not GetCraftNumReagents or not GetCraftReagentInfo then
    return nil
  end
  local okIdx, idx = pcall(GetCraftSelectionIndex)
  if not okIdx or type(idx) ~= "number" or idx <= 0 then return nil end
  local okI, rName, _, kind = pcall(GetCraftInfo, idx)
  if not okI or not rName or rName == "" or kind == "header" then return nil end
  local okN, num = pcall(GetCraftNumReagents, idx)
  if not okN or type(num) ~= "number" or num <= 0 then return nil end
  local mats = newMatCollector()
  for r = 1, num do
    local okR, mName, _, mQty = pcall(GetCraftReagentInfo, idx, r)
    if okR then mats.add(mName, mQty) end
  end
  return mats.build(rName)
end

local function attachProfButton(btn, anchor, scrollChild, mainFrame)
  -- Match the anchor's clipping container (scroll child vs outer frame) so it never gets clipped.
  local parent = (anchor and scrollChild and isDescendantOf(anchor, scrollChild)) and scrollChild
    or (anchor and mainFrame and isDescendantOf(anchor, mainFrame) and mainFrame)
    or scrollChild or mainFrame
  if parent and btn.SetParent and (not btn.GetParent or btn:GetParent() ~= parent) then
    pcall(btn.SetParent, btn, parent)
  end
  if parent and btn.SetFrameLevel and parent.GetFrameLevel then
    local okL, lvl = pcall(parent.GetFrameLevel, parent)
    if okL and type(lvl) == "number" then pcall(btn.SetFrameLevel, btn, lvl + 5) end
  end
  btn:ClearAllPoints()
  btn.anchor = anchor
  if anchor then
    btn:SetPoint("TOPLEFT", anchor, "BOTTOMLEFT", 0, -4)
  elseif parent then
    btn:SetPoint("BOTTOMLEFT", parent, "BOTTOMLEFT", 8, 8)
  end
  btn:Show()
end

local function noteProfDiag(msg)
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  if diag then diag.profUI = tostring(msg):sub(1, 200) end
end

local function updateProfessionsBtn()
  local page = type(ProfessionsFrame) == "table" and type(ProfessionsFrame.CraftingPage) == "table" and ProfessionsFrame.CraftingPage or nil
  local form = page and type(page.SchematicForm) == "table" and page.SchematicForm or nil
  if not form then return end
  if not profBtn then profBtn = makeProfButton("JBProfessionsAHListButton", form) end
  local recipe = readProfessionsRecipe()
  profBtn.recipe = recipe
  if not recipe then
    profBtn:Hide()
    noteProfDiag("ProfessionsFrame: no recipe selected")
    return
  end
  local anchor = findProfitAnchor(form)
    or findProfitAnchor(page)
    or (type(form.Reagents) == "table" and form.Reagents)
    or (type(form.OutputIcon) == "table" and form.OutputIcon)
  attachProfButton(profBtn, anchor, form, page)
  noteProfDiag(("ProfessionsFrame: %s (%d mats, anchor=%s)"):format(
    recipe.t, #recipe.ah, anchor and (anchor.GetName and anchor:GetName() or "region") or "fallback"))
end

local function updateTradeSkillBtn()
  local det = type(TradeSkillFrame) == "table" and type(TradeSkillFrame.DetailsFrame) == "table" and TradeSkillFrame.DetailsFrame or nil
  local parent = TradeSkillDetailScrollChildFrame or det or TradeSkillFrame
  if not parent then return end
  if not tsBtn then tsBtn = makeProfButton("JBTradeSkillAHListButton", parent) end
  local recipe = readTradeSkillRecipe()
  tsBtn.recipe = recipe
  if not recipe then tsBtn:Hide(); return end
  local anchor = findProfitAnchor(TradeSkillDetailScrollChildFrame)
    or findProfitAnchor(det)
    or findProfitAnchor(TradeSkillFrame)
    or lastVisibleReagent("TradeSkillReagent")
    or TradeSkillReagentLabel
    or TradeSkillDescription
  attachProfButton(tsBtn, anchor, TradeSkillDetailScrollChildFrame or det, TradeSkillFrame)
  noteProfDiag(("TradeSkillFrame: %s (%d mats)"):format(recipe.t, #recipe.ah))
end

local function updateCraftBtn()
  local parent = CraftDetailScrollChildFrame or CraftFrame
  if not parent then return end
  if not craftBtn then craftBtn = makeProfButton("JBCraftAHListButton", parent) end
  local recipe = readCraftRecipe()
  craftBtn.recipe = recipe
  if not recipe then craftBtn:Hide(); return end
  local anchor = findProfitAnchor(CraftDetailScrollChildFrame)
    or findProfitAnchor(CraftFrame)
    or lastVisibleReagent("CraftReagent")
    or CraftReagentLabel
  attachProfButton(craftBtn, anchor, CraftDetailScrollChildFrame, CraftFrame)
end

local function scheduleProf()
  updateProfessionsBtn()
  if not pendingProf and C_Timer and C_Timer.After then
    pendingProf = true
    C_Timer.After(0, function()
      pcall(updateProfessionsBtn)
      C_Timer.After(0.15, function()
        pendingProf = false
        pcall(updateProfessionsBtn)
      end)
    end)
  end
end

local function scheduleTS()
  updateTradeSkillBtn()
  -- Re-anchor on the next frame after Auctionator finishes laying out its "Profit:" text.
  if not pendingTS and C_Timer and C_Timer.After then
    pendingTS = true
    C_Timer.After(0, function()
      pendingTS = false
      pcall(updateTradeSkillBtn)
    end)
  end
end

local function scheduleCraft()
  updateCraftBtn()
  if not pendingCraft and C_Timer and C_Timer.After then
    pendingCraft = true
    C_Timer.After(0, function()
      pendingCraft = false
      pcall(updateCraftBtn)
    end)
  end
end

local function ensureHooks()
  local page = type(ProfessionsFrame) == "table" and type(ProfessionsFrame.CraftingPage) == "table" and ProfessionsFrame.CraftingPage or nil
  local form = page and type(page.SchematicForm) == "table" and page.SchematicForm or nil
  if not hookedProf and form then
    if hooksecurefunc and type(form.Init) == "function" then
      hooksecurefunc(form, "Init", scheduleProf)
      hookedProf = true
    end
    if ProfessionsFrame.HookScript then pcall(ProfessionsFrame.HookScript, ProfessionsFrame, "OnShow", scheduleProf) end
    if form.HookScript then pcall(form.HookScript, form, "OnShow", scheduleProf) end
  end
  local det = type(TradeSkillFrame) == "table" and type(TradeSkillFrame.DetailsFrame) == "table" and TradeSkillFrame.DetailsFrame or nil
  if not hookedTS then
    if hooksecurefunc and type(TradeSkillFrame_SetSelection) == "function" then
      hooksecurefunc("TradeSkillFrame_SetSelection", scheduleTS)
      hookedTS = true
    elseif hooksecurefunc and det and type(det.RefreshDisplay) == "function" then
      hooksecurefunc(det, "RefreshDisplay", scheduleTS)
      hookedTS = true
    end
    if hookedTS and TradeSkillFrame and TradeSkillFrame.HookScript then
      pcall(TradeSkillFrame.HookScript, TradeSkillFrame, "OnShow", scheduleTS)
    end
  end
  if not hookedCraft and hooksecurefunc and type(CraftFrame_SetSelection) == "function" then
    hooksecurefunc("CraftFrame_SetSelection", scheduleCraft)
    hookedCraft = true
  end
end

-- ---------- Disenchant: fade what can't be disenchanted ----------
-- While Disenchant waits for you to pick an item, every bag slot you can't disenchant is faded:
-- strongly when it can't be disenchanted at all (not an uncommon, rare or epic weapon or armor
-- piece), half when it's an uncommon or rare above your Enchanting skill (Classic's table: item
-- level 20 needs 1, 25 needs 25, ... 60 needs 200, 65 needs 225). Back to normal as soon as the
-- spell is cast or cancelled. Only while it waits, the bags are looked at four times a second, so
-- bags opened then fade too. Blizzard's bags (separate or combined); a bag addon's own frames
-- aren't touched. Any character.
local DISENCHANT = 13262
local DE_SKILL = { { 20, 1 }, { 25, 25 }, { 30, 50 }, { 35, 75 }, { 40, 100 }, { 45, 125 }, { 50, 150 }, { 55, 175 }, { 60, 200 }, { 65, 225 } }
local de = { on = false, dimmed = {} }

local function deWaiting()
  if not (SpellIsTargeting and SpellIsTargeting()) then return false end
  local fn = (C_Spell and C_Spell.IsCurrentSpell) or IsCurrentSpell
  if not fn then return false end
  local ok, cur = pcall(fn, DISENCHANT)
  return ok and cur == true
end

--- How visible a bag slot should be while Disenchant waits: 1, 0.5 (your skill is too low yet),
--- 0.25 (can't be disenchanted), or nil for an empty slot. Then the item's level, when known.
local function deAlpha(bag, slot, skill)
  local id, quality
  if C_Container and C_Container.GetContainerItemInfo then
    local ok, info = pcall(C_Container.GetContainerItemInfo, bag, slot)
    if ok and type(info) == "table" then id, quality = info.itemID, info.quality end
  elseif GetContainerItemInfo then
    local ok, _, _, _, q, _, _, _, _, _, iid = pcall(GetContainerItemInfo, bag, slot)
    if ok then id, quality = iid, q end
  end
  if not id then return nil end
  local classID
  -- (Forever has it only in C_Item. With the old name alone nothing had a class, so every item faded.)
  local instant = (C_Item and C_Item.GetItemInfoInstant) or GetItemInfoInstant
  if instant then
    local ok, _, _, _, _, _, c = pcall(instant, id)
    if ok then classID = c end
  end
  quality = tonumber(quality) or 0
  if quality < 2 or quality > 4 or (classID ~= 2 and classID ~= 4) then return 0.25 end
  local info = (C_Item and C_Item.GetItemInfo) or GetItemInfo
  local ok, _, _, _, ilvl = pcall(info, id)
  ilvl = ok and tonumber(ilvl) or nil
  if skill and skill > 0 and quality <= 3 then
    if ilvl then
      local need = 250
      for _, r in ipairs(DE_SKILL) do
        if ilvl <= r[1] then need = r[2]; break end
      end
      if need > skill then return 0.5, ilvl end
    end
  end
  return 1, ilvl
end

-- Every shown item button of Blizzard's bags: fn(button, bag, slot, bag frame).
local function eachBagButton(fn)
  local frames = {}
  for i = 1, (NUM_CONTAINER_FRAMES or 13) do frames[#frames + 1] = _G["ContainerFrame" .. i] end
  frames[#frames + 1] = ContainerFrameCombinedBags
  for _, f in ipairs(frames) do
    if type(f) == "table" and f.IsShown and f:IsShown() then
      local bagID = f.GetID and f:GetID()
      local function one(b)
        if type(b) == "table" and b.IsShown and b:IsShown() and b.GetID then
          fn(b, (b.GetBagID and b:GetBagID()) or bagID, b:GetID(), f)
        end
      end
      if f.EnumerateValidItems then
        local ok, iter, st, k = pcall(f.EnumerateValidItems, f)
        if ok and type(iter) == "function" then
          for _, b in iter, st, k do one(b) end
        end
      else
        local name = f.GetName and f:GetName()
        for j = 1, 40 do
          local b = name and _G[name .. "Item" .. j]
          if not b then break end
          one(b)
        end
      end
    end
  end
end

-- With Blizzard's gamepad interface on, its pointer (SmartNavigation) also starts on the lowest level
-- item you can disenchant, and the D-pad steps only between those: everything else in the bags is
-- marked "skip" while Disenchant waits. That mark is all this sets. Blizzard made it for addons to set
-- (SmartNavigation_MarkFrameIgnored: a plain yes/no, out of combat only), and its own code still
-- picks, moves to and presses the buttons: no key or button is bound, and none of the addon's frames
-- or buttons is handed to it, as that could get the press on an item blocked. To start on the one
-- wanted, all the others are marked too for the moment Blizzard picks its first button. That includes the
-- bag icons above the items: the backpack's is Blizzard's own first choice each time the bags open.
-- The D-pad steps through a grid Blizzard keeps, which leaves marked buttons out only when it's made
-- again (RefreshButtonGroups), so that's asked for each time the marks change. (Read in
-- Blizzard_GamepadSmartNavigation/SmartNavigation.lua, 1.60.1.71619.)
local nav = { marked = {}, tries = 0 }

local function navLocked()
  if InCombatLockdown and InCombatLockdown() then return true end
  local r, t = C_RestrictedActions, Enum and Enum.AddOnRestrictionType
  if not (r and r.IsAddOnRestrictionActive and t and t.Combat) then return false end
  local ok, on = pcall(r.IsAddOnRestrictionActive, t.Combat)
  return not ok or on == true
end

local function navCurrent()
  local ok, b = pcall(SmartNavigation.GetCurrentButton, SmartNavigation)
  return ok and b or nil
end

-- Usable now? The marks are tried once on a button of the addon's own: if one couldn't be taken off
-- again, a bag slot would stay out of the D-pad's reach, so then nothing is marked at all.
local navReady
function navReady()
  local opt = WarlockSixtyDB and WarlockSixtyDB.opt
  if opt and opt.dePointerOff then nav.note = "pointer switched off (/w60 pointer)"; return false end
  if nav.works == false then nav.note = "WoW doesn't take the skip marks"; return false end
  if type(SmartNavigation) ~= "table" or type(SmartNavigation.GetCurrentButton) ~= "function"
    or type(SmartNavigation.SelectFirstButton) ~= "function" or type(SmartNavigation.RefreshButtonGroups) ~= "function"
    or not SmartNavigation_MarkFrameIgnored
    or not SmartNavigation_ClearIgnoreStatus or not SmartNavigation_IsFrameIgnored then
    nav.note = "no gamepad pointer in this client"
    return false
  end
  if InputUtil and InputUtil.IsGamepadUIEnabled then
    local ok, on = pcall(InputUtil.IsGamepadUIEnabled)
    if ok and not on then nav.note = "gamepad interface off"; return false end
  end
  if navLocked() then nav.note = "not in combat"; return false end
  if nav.works == nil then
    local ok = pcall(function()
      local b = CreateFrame("Button", nil, UIParent)
      b:Hide()
      SmartNavigation_MarkFrameIgnored(b)
      local on = SmartNavigation_IsFrameIgnored(b)
      SmartNavigation_ClearIgnoreStatus(b)
      nav.works = on == true and not SmartNavigation_IsFrameIgnored(b)
    end)
    if not ok or not nav.works then nav.works = false; return navReady() end
  end
  return true
end

-- Marks or unmarks one button; true when that changed it.
local function navSkip(b, skip)
  if skip and not nav.marked[b] then
    -- (one Blizzard skips anyway stays its business)
    local ok, already = pcall(SmartNavigation_IsFrameIgnored, b)
    if ok and not already and pcall(SmartNavigation_MarkFrameIgnored, b) then nav.marked[b] = true; return true end
  elseif not skip and nav.marked[b] then
    if pcall(SmartNavigation_ClearIgnoreStatus, b) then nav.marked[b] = nil; return true end
  end
  return false
end

-- The window the pointer is in, when that's one of these bags.
local function navBag(frames)
  local info = SmartNavigation.activeInfo
  local f = type(info) == "table" and info.frame
  return f and frames[f] and f or nil
end

-- Has Blizzard list the buttons and make the D-pad's grid again, for the window the pointer is in. If the
-- bags are open but the pointer is elsewhere by now, they're named.
local function navRefresh(f)
  if navBag({ [f] = true }) then pcall(SmartNavigation.RefreshButtonGroups, SmartNavigation)
  elseif f.IsShown and f:IsShown() then pcall(SmartNavigation.RefreshButtonGroups, SmartNavigation, f) end
end

-- Takes every mark off: right away, or after the fight if one has started.
local function navRestore()
  nav.aimed, nav.tries = nil, 0
  if not next(nav.marked) or navLocked() then return end
  local all = {}
  for b in pairs(nav.marked) do all[#all + 1] = b end
  for _, b in ipairs(all) do navSkip(b, false) end
  local f = nav.frame
  nav.frame = nil
  if f then navRefresh(f) end
end

--- /w60 pointer: switches this part off or on (the fade stays). Returns whether it's on now.
function ns.togglePointer()
  WarlockSixtyDB.opt = WarlockSixtyDB.opt or {}
  local off = not WarlockSixtyDB.opt.dePointerOff
  WarlockSixtyDB.opt.dePointerOff = off or nil
  if off then navRestore() end
  return not off
end

-- Every button Blizzard's pointer can go to in that window, from its own list: { [button] = true }.
local function navButtons()
  local all, info = {}, SmartNavigation.activeInfo
  local groups = type(info) == "table" and info.buttonGroups
  local g = type(groups) == "table" and (groups.focusedGroup or groups.mainGroup)
  if type(g) ~= "table" then return all end
  for _, b in ipairs(g.buttons or {}) do all[b] = true end
  for _, sf in ipairs(g.scrollFrames or {}) do
    for _, b in ipairs(sf.buttons or {}) do all[b] = true end
  end
  return all
end

-- Can the pointer go to it? Not when its bag is folded shut: the button then has no place on screen.
local function navOnScreen(b)
  local function no(k)
    if type(b[k]) ~= "function" then return false end
    local ok, v = pcall(b[k], b)
    return ok and not v
  end
  return not no("IsVisible") and not no("IsRectValid")
end

-- found: the ones to disenchant, lowest level first, frames: { [bag frame] = true }
local function navApply(found, frames)
  if #found == 0 then nav.note = "nothing to disenchant in the open bags"; navRestore(); return end
  if not navReady() then return end
  local f = navBag(frames)
  if not f then nav.note = "the pointer isn't in the bags"; return end
  local picks, isPick = {}, {}
  for _, p in ipairs(found) do
    if navOnScreen(p.b) then picks[#picks + 1] = p; isPick[p.b] = true end
  end
  if #picks == 0 then nav.note = "they're all in a folded bag"; navRestore(); return end
  nav.frame = f
  local aim = not nav.aimed and nav.tries < 3
  if aim then navRefresh(f) end -- (the list may be from before the items were in the window)
  local all, changed = navButtons(), false
  local ready = all[picks[1].b]
  for b in pairs(all) do changed = navSkip(b, not isPick[b]) or changed end
  if aim and ready then
    nav.tries = nav.tries + 1
    for i = 2, #picks do navSkip(picks[i].b, true) end
    pcall(SmartNavigation.SelectFirstButton, SmartNavigation)
    for i = 2, #picks do navSkip(picks[i].b, false) end
    nav.aimed = navCurrent() == picks[1].b
  end
  if changed then navRefresh(f) end
  if nav.aimed then
    if aim then nav.note = ("pointer on the lowest of %d items, level %s"):format(#picks, tostring(picks[1].level or "?")) end
  elseif not ready then nav.note = "Blizzard's list doesn't have the item yet"
  else
    local at = navCurrent()
    nav.note = ("the pointer didn't move (%d items, it's on %s)"):format(#picks, at and tostring(at.GetName and at:GetName() or "a button with no name") or "nothing")
  end
end

local function deRestore()
  for b in pairs(de.dimmed) do pcall(b.SetAlpha, b, 1) end
  de.dimmed = {}
  pcall(navRestore)
end

local function deApply()
  local skill = 0
  if ns.hunter and ns.hunter.prof and ns.PROFS and ns.PROFS.enchanting then skill = ns.hunter.prof.skill("enchanting") end
  local n, faded = 0, 0
  local picks, frames = {}, {}
  eachBagButton(function(b, bag, slot, f)
    local a, level = deAlpha(bag, slot, skill)
    frames[f] = true
    if a == 1 then picks[#picks + 1] = { b = b, level = level, at = n } end
    a = a or 1
    n = n + 1
    if a < 1 then
      faded = faded + 1
      de.dimmed[b] = true
      b:SetAlpha(a)
    elseif de.dimmed[b] then
      de.dimmed[b] = nil
      b:SetAlpha(1)
    end
  end)
  table.sort(picks, function(x, y)
    local lx, ly = x.level or 999, y.level or 999
    if lx ~= ly then return lx < ly end
    return x.at < y.at
  end)
  nav.note = nav.aimed and nav.note or nil
  local ok, err = pcall(navApply, picks, frames)
  if not ok then nav.note = "error: " .. tostring(err):sub(1, 120) end
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  local seen = ("%d bag slots looked at, %d faded (Enchanting %d); %s"):format(n, faded, skill, nav.note or "pointer left alone")
  if diag and diag.disenchant ~= seen then diag.disenchant = seen end
  de.last = nav.note or de.last
end

-- How the last five waits ended, newest first: one line in Diagnostics.
local function deNote()
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  if not diag or not de.last then return end
  local list = { (date and date("%H:%M") or "?") .. " " .. de.last }
  for one in tostring(diag.pointer or ""):gmatch("[^|]+") do
    if #list < 5 then list[#list + 1] = one:match("^%s*(.-)%s*$") end
  end
  diag.pointer, de.last = table.concat(list, " | "), nil
end

local function deTick()
  if not de.on then return end
  if not deWaiting() then de.on = false; deRestore(); deNote(); return end
  pcall(deApply)
  -- (sooner at first: WoW opens the bags for Disenchant in the same moment)
  de.ticks = (de.ticks or 0) + 1
  if C_Timer and C_Timer.After then C_Timer.After(de.ticks <= 4 and 0.05 or 0.25, deTick) end
end

local function deCheck()
  if deWaiting() then
    if not de.on then de.on, de.ticks = true, 0; deTick() end
  elseif de.on then
    de.on = false
    deRestore()
    deNote()
  end
end

-- The same stepping for Worth.lua: at a vendor, only between the bag items tagged SELL.
ns.eachBagButton = eachBagButton
ns.steps = {
  go = function(items, picks, frames)
    if de.on or type(SmartNavigation) ~= "table" then return end -- (Disenchant goes first)
    local at, isPick = navCurrent(), false
    for _, p in ipairs(picks) do if p.b == at then isPick = true end end
    if nav.aimed and at and items[at] and not isPick then nav.aimed, nav.tries = nil, 0 end -- that one's sold: on to the next
    navApply(picks, frames)
    local diag = WarlockSixtyDB and WarlockSixtyDB.diag
    local seen = nav.note and nav.note:gsub("the lowest of (%d+) items.*", "one of %1 to sell")
    if diag and seen and diag.step ~= seen then diag.step = seen end
  end,
  stop = function() if not de.on then navRestore() end end,
}

local ev = CreateFrame("Frame")
ev:SetScript("OnEvent", function(_, event)
  if event == "CURRENT_SPELL_CAST_CHANGED" then pcall(deCheck); return end
  -- a fight: the marks come off as it starts (WoW still lets them), or else as it ends
  if event == "PLAYER_REGEN_DISABLED" or event == "PLAYER_REGEN_ENABLED" then pcall(navRestore); return end
  ensureHooks()
  if event == "TRADE_SKILL_SHOW" or event == "TRADE_SKILL_UPDATE"
    or event == "TRADE_SKILL_DATA_SOURCE_READY" or event == "TRADE_SKILL_DATA_SOURCE_CHANGED"
    or event == "TRADE_SKILL_LIST_UPDATE" then
    pcall(scheduleProf)
    pcall(scheduleTS)
  elseif event == "CRAFT_SHOW" or event == "CRAFT_UPDATE" then
    pcall(scheduleCraft)
  end
end)
for _, e in ipairs({
  "ADDON_LOADED",
  "TRADE_SKILL_SHOW", "TRADE_SKILL_UPDATE",
  "TRADE_SKILL_DATA_SOURCE_READY", "TRADE_SKILL_DATA_SOURCE_CHANGED", "TRADE_SKILL_LIST_UPDATE",
  "CRAFT_SHOW", "CRAFT_UPDATE",
  "CURRENT_SPELL_CAST_CHANGED", "PLAYER_REGEN_DISABLED", "PLAYER_REGEN_ENABLED",
}) do
  pcall(ev.RegisterEvent, ev, e)
end

-- A craft list's searches and their counts. Lists saved before counts were kept apart have the
-- count on the end of the name ("Runecloth 20"): split it off, so they search exactly too.
local function splitCounts(names, counts)
  if not names then return nil, nil end
  if type(counts) == "table" and #counts == #names then return names, counts end
  local plain, qty = {}, {}
  for i, n in ipairs(names) do
    local name, q = n:match("^(.-) (%d+)$")
    plain[i], qty[i] = name or n, tonumber(q) or 0
  end
  return plain, qty
end

ns.shopping = {
  splitCounts = splitCounts,
  available = function() return api() ~= nil end,
  hasList = hasList,
  make = make,
  makeAll = makeAll,
  listName = listName,
  -- for tools/addon-sim.lua
  tsButton = function() return tsBtn end,
  profButton = function() return profBtn end,
  updateTradeSkill = updateTradeSkillBtn,
  updateProfessions = updateProfessionsBtn,
}
