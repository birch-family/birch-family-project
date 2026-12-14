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

local function create(a, item)
  local terms = {}
  for i, name in ipairs(item.ah) do terms[i] = name end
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
local tsBtn, craftBtn
local hookedTS, hookedCraft = false, false
local pendingTS, pendingCraft = false, false

-- Find Auctionator's "Profit: ..." FontString (or CraftingInfo container) inside a profession frame.
local function findProfitAnchor(root, depth)
  if not root or (depth or 0) > 3 then return nil end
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
        if child and child ~= tsBtn and child ~= craftBtn and (not child.IsShown or child:IsShown()) then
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
  if not GetTradeSkillSelectionIndex or not GetTradeSkillInfo or not GetTradeSkillNumReagents or not GetTradeSkillReagentInfo then
    return nil
  end
  local okIdx, idx = pcall(GetTradeSkillSelectionIndex)
  if not okIdx or type(idx) ~= "number" or idx <= 0 then return nil end
  local okI, rName, kind = pcall(GetTradeSkillInfo, idx)
  if not okI or not rName or rName == "" or kind == "header" then return nil end
  local okN, num = pcall(GetTradeSkillNumReagents, idx)
  if not okN or type(num) ~= "number" or num <= 0 then return nil end
  local terms, lines, seen = {}, {}, {}
  for r = 1, num do
    local okR, mName, _, mQty = pcall(GetTradeSkillReagentInfo, idx, r)
    if okR and type(mName) == "string" and mName ~= "" then
      local q = tonumber(mQty) or 1
      lines[#lines + 1] = mName .. " x" .. q
      if not seen[mName] then
        seen[mName] = true
        terms[#terms + 1] = mName
      end
    end
  end
  if #terms == 0 then return nil end
  return { t = rName, ah = terms, ahn = "JB: Craft " .. rName, lines = lines }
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
  local terms, lines, seen = {}, {}, {}
  for r = 1, num do
    local okR, mName, _, mQty = pcall(GetCraftReagentInfo, idx, r)
    if okR and type(mName) == "string" and mName ~= "" then
      local q = tonumber(mQty) or 1
      lines[#lines + 1] = mName .. " x" .. q
      if not seen[mName] then
        seen[mName] = true
        terms[#terms + 1] = mName
      end
    end
  end
  if #terms == 0 then return nil end
  return { t = rName, ah = terms, ahn = "JB: Craft " .. rName, lines = lines }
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

local function updateTradeSkillBtn()
  local parent = TradeSkillDetailScrollChildFrame or TradeSkillFrame
  if not parent then return end
  if not tsBtn then tsBtn = makeProfButton("JBTradeSkillAHListButton", parent) end
  local recipe = readTradeSkillRecipe()
  tsBtn.recipe = recipe
  if not recipe then tsBtn:Hide(); return end
  local anchor = findProfitAnchor(TradeSkillDetailScrollChildFrame)
    or findProfitAnchor(TradeSkillFrame)
    or lastVisibleReagent("TradeSkillReagent")
    or TradeSkillReagentLabel
    or TradeSkillDescription
  attachProfButton(tsBtn, anchor, TradeSkillDetailScrollChildFrame, TradeSkillFrame)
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
  if not hookedTS and hooksecurefunc and type(TradeSkillFrame_SetSelection) == "function" then
    hooksecurefunc("TradeSkillFrame_SetSelection", scheduleTS)
    hookedTS = true
  end
  if not hookedCraft and hooksecurefunc and type(CraftFrame_SetSelection) == "function" then
    hooksecurefunc("CraftFrame_SetSelection", scheduleCraft)
    hookedCraft = true
  end
end

local ev = CreateFrame("Frame")
ev:SetScript("OnEvent", function(_, event)
  ensureHooks()
  if event == "TRADE_SKILL_SHOW" or event == "TRADE_SKILL_UPDATE" then
    pcall(scheduleTS)
  elseif event == "CRAFT_SHOW" or event == "CRAFT_UPDATE" then
    pcall(scheduleCraft)
  end
end)
for _, e in ipairs({ "ADDON_LOADED", "TRADE_SKILL_SHOW", "TRADE_SKILL_UPDATE", "CRAFT_SHOW", "CRAFT_UPDATE" }) do
  pcall(ev.RegisterEvent, ev, e)
end

ns.shopping = {
  available = function() return api() ~= nil end,
  hasList = hasList,
  make = make,
  makeAll = makeAll,
  listName = listName,
  -- for tools/addon-sim.lua
  tsButton = function() return tsBtn end,
  updateTradeSkill = updateTradeSkillBtn,
}
