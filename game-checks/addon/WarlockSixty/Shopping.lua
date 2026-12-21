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
--- 0.25 (can't be disenchanted), or nil for an empty slot.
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
  if GetItemInfoInstant then
    local ok, _, _, _, _, _, c = pcall(GetItemInfoInstant, id)
    if ok then classID = c end
  end
  quality = tonumber(quality) or 0
  if quality < 2 or quality > 4 or (classID ~= 2 and classID ~= 4) then return 0.25 end
  if skill and skill > 0 and quality <= 3 then
    local info = (C_Item and C_Item.GetItemInfo) or GetItemInfo
    local ok, _, _, _, ilvl = pcall(info, id)
    ilvl = ok and tonumber(ilvl)
    if ilvl then
      local need = 250
      for _, r in ipairs(DE_SKILL) do
        if ilvl <= r[1] then need = r[2]; break end
      end
      if need > skill then return 0.5 end
    end
  end
  return 1
end

-- Every shown item button of Blizzard's bags: fn(button, bag, slot).
local function eachBagButton(fn)
  local frames = {}
  for i = 1, (NUM_CONTAINER_FRAMES or 13) do frames[#frames + 1] = _G["ContainerFrame" .. i] end
  frames[#frames + 1] = ContainerFrameCombinedBags
  for _, f in ipairs(frames) do
    if type(f) == "table" and f.IsShown and f:IsShown() then
      local bagID = f.GetID and f:GetID()
      local function one(b)
        if type(b) == "table" and b.IsShown and b:IsShown() and b.GetID then
          fn(b, (b.GetBagID and b:GetBagID()) or bagID, b:GetID())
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

local function deRestore()
  for b in pairs(de.dimmed) do pcall(b.SetAlpha, b, 1) end
  de.dimmed = {}
end

local function deApply()
  local skill = 0
  if ns.hunter and ns.hunter.prof and ns.PROFS and ns.PROFS.enchanting then skill = ns.hunter.prof.skill("enchanting") end
  local n, faded = 0, 0
  eachBagButton(function(b, bag, slot)
    local a = deAlpha(bag, slot, skill) or 1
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
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  local seen = ("%d bag slots looked at, %d faded (Enchanting %d)"):format(n, faded, skill)
  if diag and diag.disenchant ~= seen then diag.disenchant = seen end
end

local function deTick()
  if not de.on then return end
  if not deWaiting() then de.on = false; deRestore(); return end
  pcall(deApply)
  if C_Timer and C_Timer.After then C_Timer.After(0.25, deTick) end
end

local function deCheck()
  if deWaiting() then
    if not de.on then de.on = true; deTick() end
  elseif de.on then
    de.on = false
    deRestore()
  end
end

-- ---------- Disenchant key: one press disenchants the item worth least ----------
-- An addon can't move WoW's gamepad cursor, so a key does the picking instead: the secure button
-- JBDisenchant casts Disenchant and, in the same press, applies it to the bag item worth least that
-- you can disenchant (what the fade above leaves bright: an uncommon, rare or epic weapon or armor
-- piece your skill allows). Worth is Auctionator's price when it has one, else the vendor price;
-- items with neither go last. Blizzard's button applies it only while Disenchant waits for an
-- item, so the press never equips or uses the item. The item is picked at the press, out of
-- combat; in combat the key does nothing (WoW freezes it, and the bags may have changed).
-- Any character that knows Disenchant. Bound from the checklist header (Checklist.lua).
local DE_BIND = "CLICK JBDisenchant:LeftButton"
_G["BINDING_NAME_" .. DE_BIND] = "Disenchant the item worth least"
local deKey = { presses = 0, done = 0, none = 0, waiting = 0, last = nil, btn = nil }

local function deKnown()
  local fn = IsPlayerSpell or IsSpellKnown
  if not fn then return true end
  local ok, known = pcall(fn, DISENCHANT)
  return not ok or known == true
end

-- The item's link and whether it's locked (being moved, traded or already being disenchanted).
local function deSlot(bag, slot)
  if C_Container and C_Container.GetContainerItemInfo then
    local ok, info = pcall(C_Container.GetContainerItemInfo, bag, slot)
    if ok and type(info) == "table" then return info.itemID, info.hyperlink, info.isLocked == true end
  elseif GetContainerItemInfo then
    local ok, _, _, locked, _, _, _, link, _, _, iid = pcall(GetContainerItemInfo, bag, slot)
    if ok then return iid, link, locked and true or false end
  end
end

local function money(c)
  c = math.floor(tonumber(c) or 0)
  local g, sv, cp = math.floor(c / 10000), math.floor(c / 100) % 100, c % 100
  if g > 0 then return ("%dg %ds"):format(g, sv) end
  if sv > 0 then return ("%ds %dc"):format(sv, cp) end
  return ("%dc"):format(cp)
end

-- What an item is worth: Auctionator's price (by link, so "of the Monkey" counts), else the vendor's.
local function deWorth(id, link)
  local a = Auctionator and Auctionator.API and Auctionator.API.v1
  if type(a) == "table" then
    local ok, p
    if link and type(a.GetAuctionPriceByItemLink) == "function" then ok, p = pcall(a.GetAuctionPriceByItemLink, "WarlockSixty", link) end
    if not (ok and tonumber(p)) and type(a.GetAuctionPriceByItemID) == "function" then ok, p = pcall(a.GetAuctionPriceByItemID, "WarlockSixty", id) end
    if ok and tonumber(p) then return tonumber(p), "AH" end
  end
  local info = (C_Item and C_Item.GetItemInfo) or GetItemInfo
  if info then
    local ok, _, _, _, _, _, _, _, _, _, _, sell = pcall(info, link or id)
    if ok and tonumber(sell) then return tonumber(sell), "vendor" end
  end
end

--- The bag item worth least that you can disenchant: { bag, slot, id, link, worth, from }, or nil.
function ns.disenchantPick()
  local skill = 0
  if ns.hunter and ns.hunter.prof and ns.PROFS and ns.PROFS.enchanting then skill = ns.hunter.prof.skill("enchanting") end
  local slots = (C_Container and C_Container.GetContainerNumSlots) or GetContainerNumSlots
  if not slots then return nil end
  local best
  for bag = 0, (NUM_BAG_SLOTS or 4) do
    local okN, n = pcall(slots, bag)
    for slot = 1, (okN and tonumber(n)) or 0 do
      if deAlpha(bag, slot, skill) == 1 then
        local id, link, locked = deSlot(bag, slot)
        if id and not locked then
          local worth, from = deWorth(id, link)
          local w = worth or math.huge
          if not best or w < best.w then
            best = { bag = bag, slot = slot, id = id, link = link, worth = worth, from = from, w = w }
          end
        end
      end
    end
  end
  return best
end

function ns.disenchantKey() return GetBindingKey and GetBindingKey(DE_BIND) or nil end

local function deNote()
  local diag = WarlockSixtyDB and WarlockSixtyDB.diag
  if not diag then return end
  diag.deKey = ("key %s: %d presses, %d disenchanted, %d with nothing to disenchant, %d left waiting for a pick%s"):format(
    tostring(ns.disenchantKey() or "none"), deKey.presses, deKey.done, deKey.none, deKey.waiting,
    deKey.last and ("; last: " .. deKey.last) or "")
end

local function deLocked() return InCombatLockdown and InCombatLockdown() end

-- Empty the key (a press then does nothing); out of combat only.
local function deClear(only)
  if deLocked() then return end
  for _, b in ipairs(only and { only } or deKey.buttons or { deKey.btn }) do
    if b then
      b:SetAttribute("type", nil)
      b:SetAttribute("spell", nil)
      b:SetAttribute("target-bag", nil)
      b:SetAttribute("target-slot", nil)
    end
  end
end

-- At the press, before Blizzard's action runs: pick the item and ready the button for it.
local function deReady()
  deKey.presses, deKey.pick = deKey.presses + 1, nil
  local b = deKey.btn
  if deLocked() then
    deKey.last = "in combat: the key does nothing until combat ends"
    deNote()
    return
  end
  deClear(b)
  if not deKnown() then
    deKey.last = "this character doesn't know Disenchant"
    say("This character doesn't know Disenchant.")
    deNote()
    return
  end
  local pick = ns.disenchantPick()
  if not pick then
    deKey.none = deKey.none + 1
    deKey.last = "nothing in your bags to disenchant"
    say("Nothing in your bags you can disenchant.")
    deNote()
    return
  end
  b:SetAttribute("type", "spell")
  b:SetAttribute("spell", DISENCHANT)
  b:SetAttribute("target-bag", pick.bag)
  b:SetAttribute("target-slot", pick.slot)
  deKey.pick = pick
  deKey.last = ("%s (%s), bag %d slot %d"):format(tostring(pick.link or pick.id),
    pick.worth and (pick.from .. " " .. money(pick.worth)) or "no price", pick.bag, pick.slot)
  deNote()
end

-- After the press: if Disenchant is still waiting, the item wasn't applied (pick it by hand; the
-- fade shows which can be).
local function deAfter()
  local pick = deKey.pick
  if not pick then return end
  local function check()
    if deWaiting() then
      deKey.waiting = deKey.waiting + 1
      say("Disenchant is waiting: pick the item (the key couldn't).")
    else
      deKey.done = deKey.done + 1
    end
    deNote()
  end
  if C_Timer and C_Timer.After then C_Timer.After(0.3, function() pcall(check) end) else check() end
end

-- Two secure buttons do the same: JBDisenchant for the key binding (one half of the press only,
-- the half WoW's "cast on key down" setting acts on), and JBDE for a macro: "/click JBDE".
-- A macro's /click presses once, as a release unless it says "down", so JBDE takes either half.
local function deButton(name, clicks)
  local ok, b = pcall(CreateFrame, "Button", name, UIParent, "SecureActionButtonTemplate")
  if not (ok and b) then return nil end
  b:SetSize(1, 1)
  if b.EnableMouse then b:EnableMouse(false) end
  b:RegisterForClicks(unpack(clicks))
  b:SetScript("PreClick", function(self) deKey.btn = self; pcall(deReady) end)
  b:SetScript("PostClick", function() pcall(deAfter) end)
  return b
end
if CreateFrame then
  local keyDown = GetCVarBool and GetCVarBool("ActionButtonUseKeyDown")
  deKey.btn = deButton("JBDisenchant", { keyDown and "LeftButtonDown" or "LeftButtonUp" })
  deKey.macroBtn = deButton("JBDE", { "AnyUp", "AnyDown" })
  deKey.buttons = { deKey.btn, deKey.macroBtn }
end

-- /jbde says how to make the macro: an addon's own slash command can't cast a spell.
SLASH_JBDE1 = "/jbde"
SlashCmdList = SlashCmdList or {}
SlashCmdList.JBDE = function()
  say("Make a macro with the line |cffffffff/click JBDE|r and put it on a bar or button: each press disenchants the item in your bags worth least.")
end

--- Binds the Disenchant key (its old key is unbound). Returns ok and the action the key had before,
--- or nil and why not.
function ns.bindDisenchantKey(key)
  local ok, was = ns.bindClick(key, "JBDisenchant")
  deNote()
  return ok, was
end
ns.disenchantKnown = deKnown

local ev = CreateFrame("Frame")
ev:SetScript("OnEvent", function(_, event)
  if event == "CURRENT_SPELL_CAST_CHANGED" then pcall(deCheck); return end
  if event == "PLAYER_REGEN_DISABLED" then pcall(deClear); return end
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
  "CURRENT_SPELL_CAST_CHANGED", "PLAYER_REGEN_DISABLED",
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
