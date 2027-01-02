-- Runs the JB Warlock Sixty addon against a small fake WoW API, checks how it behaves, and writes
-- what WoW would save, in the same format WoW writes SavedVariables. Used to make
-- tests/fixtures/savedvariables.lua and to try addon changes without the game. Needs Lua 5.1.
-- From the game-checks folder:
--   lua5.1 tools/addon-sim.lua addon/WarlockSixty tests/fixtures/savedvariables.lua
-- It stops with an error if any check fails. Every name and number here is made up.
local dir, out = arg[1], arg[2]

-- ---------- fake UI widgets: remember what matters, accept everything else ----------
local frames = {}
gameErrs = 0
ScriptErrorsFrame = { DisplayMessageInternal = function() gameErrs = gameErrs + 1 end }
theHandler = function() end
function geterrorhandler() return theHandler end
function seterrorhandler() error("the addon must not replace the game's error handler") end
local W = {}
local function widget(name)
  local w = setmetatable({ scripts = {}, attrs = {}, events = {}, shown = true, name = name }, W)
  if name then _G[name] = w end
  frames[#frames + 1] = w
  return w
end
-- Unknown methods (Capitalized, like WoW's) do nothing and return a widget; plain fields are nil.
W.__index = function(_, k)
  local m = rawget(W, k)
  if m or type(k) ~= "string" or not k:match("^%u") then return m end
  return function() return widget() end
end
function W:SetScript(s, fn) self.scripts[s] = fn end
function W:GetScript(s) return self.scripts[s] end
function W:HookScript(s, fn)
  local old = self.scripts[s]
  self.scripts[s] = old and function(...) old(...); fn(...) end or fn
end
function W:RegisterEvent(e) self.events[e] = true end
function W:RegisterUnitEvent(e) self.events[e] = true end
unregs = {} -- every UnregisterEvent call, in order
function W:UnregisterEvent(e) unregs[#unregs + 1] = e; self.events[e] = nil end
function W:SetAttribute(k, v) self.attrs[k] = v end
function W:GetAttribute(k) return self.attrs[k] end
function W:Show() self.shown = true end
function W:Hide() self.shown = false end
function W:SetShown(v) self.shown = not not v end
function W:IsShown() return self.shown end
function W:SetEnabled(v) self.enabled = not not v end
function W:IsEnabled() return self.enabled ~= false end
function W:SetChecked(v) self.checked = not not v end
function W:GetChecked() return self.checked end
function W:SetText(t) self.text = t end
function W:GetText() return self.text end
function W:SetTextColor(r, g, b) self.textColor = { r, g, b } end
function W:SetColorTexture(r, g, b, a) self.color = { r, g, b, a } end
function W:SetAlpha(a) self.alpha = a end
function W:SetMinMaxValues(lo, hi) self.lo, self.hi = lo, hi end
function W:GetValue() return self.value end
function W:SetValue(v)
  v = math.max(self.lo or v, math.min(self.hi or v, v))
  local was = self.value
  self.value = v
  if v ~= was and self.scripts.OnValueChanged then self.scripts.OnValueChanged(self, v) end
end
function W:SetCooldown(start, dur) self.cdStart, self.cdDur = start, dur end
function W:Clear() self.cdStart, self.cdDur = 0, 0 end
function W:SetTexture(t) self.texture = t end
function W:SetTexCoord(...) self.coords = { ... } end
function W:SetRotation(r) self.rotation = r end
-- Drawing layers have 16 sublevels, -8 to 7 (warcraft.wiki.gg, Frame:CreateTexture). What the game does with
-- another number isn't documented, so here it's an error: nothing may count on it.
local function sublevel(n) if n ~= nil and (type(n) ~= "number" or n < -8 or n > 7) then error("sublevel " .. tostring(n) .. " is not between -8 and 7", 3) end end
function W:CreateTexture(_, _, _, n) sublevel(n); return widget() end
function W:SetDrawLayer(_, n) sublevel(n) end
function W:SetVertexOffset(i, x, y) self.corner = self.corner or {}; self.corner[i] = { x + (i <= 2 and -0.5 or 0.5), y + ((i == 1 or i == 3) and 0.5 or -0.5) } end
function W:GetWidth() return 140 end
function W:GetHeight() return 100 end
function W:GetStringHeight() return 14 end
function W:SetHeight(h) self.height = h end
function W:SetWidth(w) self.width = w end
function W:SetSize(w, h) self.width, self.height = w, h end
function W:SetPoint(p, a, b, x, y) self.at = { p, a, b, x, y }; if type(x) == "number" then self.px, self.py = x, y end end
function W:GetCenter() return 0, 0 end
function W:GetEffectiveScale() return 1 end
function W:GetName() return self.name end
function W:GetParent() return self.parent end
function W:SetParent(p) self.parent = p end
function W:GetRegions() return unpack(self.regions or {}) end
function W:GetChildren() return unpack(self.children or {}) end
function W:GetFrameLevel() return self.frameLevel or 1 end
function W:SetFrameLevel(l) self.frameLevel = l end
function W:RegisterForClicks(...) self.clicks = { ... } end
function W:Click() if self.scripts.OnClick then self.scripts.OnClick(self, "LeftButton") end end
refs = {} -- frames handed to WoW's secure code: [frame] = { label = frame }
function SecureHandlerSetFrameRef(f, label, ref) refs[f] = refs[f] or {}; refs[f][label] = ref end
function CreateFrame(_, name, parent)
  local w = widget(name)
  w.parent = parent
  return w
end
function hooksecurefunc(a, b, c)
  if type(a) == "table" and type(b) == "string" and type(c) == "function" then
    local orig = a[b]
    if type(orig) == "function" then
      a[b] = function(...) orig(...); c(...) end
    end
  elseif type(a) == "string" and type(b) == "function" then
    local orig = _G[a]
    if type(orig) == "function" then
      _G[a] = function(...) orig(...); b(...) end
    end
  end
end
UIParent, Minimap, GameTooltip = widget("UIParent"), widget("Minimap"), widget("GameTooltip")
GameTooltip.lines = {}
function GameTooltip:SetOwner() self.lines = {} end
function GameTooltip:SetText(t) self.lines = { t } end
function GameTooltip:AddLine(t) self.lines[#self.lines + 1] = t end
UISpecialFrames = {}

-- ---------- fake game ----------
local T = 1797300000
function GetServerTime() return T end
function GetTime() return T end
function GetBuildInfo() return "1.60.1", "71346", "Dec 1 2026", 16001 end
DEFAULT_CHAT_FRAME = { AddMessage = function(_, m) print("CHAT", m) end }
function UnitName(u)
  if u == "npc" then return "Alchemist Pestlezugg" end
  if u == "target" then return "Healer" end
  return "Testlock"
end
function UnitExists(u) return u == "player" or u == "target" end
function GetRealmName() return "Forever" end
function UnitClass() return "Warlock", "WARLOCK" end
function UnitLevel() return 60 end
local inst = { "Blackrock Spire", "party" }
function GetInstanceInfo() return inst[1], inst[2] end
local bags = {
  [16309] = 1, [99001] = 1, [2589] = 20,
  [13512] = 2, [9264] = 3, [13603] = 1, [20749] = 2, [6887] = 5, [16896] = 1,
}
local bank = { [12336] = 1, [12337] = 1 } -- Seal of Ascension Gems 1 (Spirestone) & 3 (Bloodaxe) in bank; missing Gem 2
local bagCharges = { [20749] = 10 } -- 2 bottles of Brilliant Wizard Oil = 10 total charges
function GetItemCount(id, includeBank, includeCharges)
  if includeCharges and bagCharges[id] then return bagCharges[id] end
  local n = bags[id] or 0
  if includeBank and bank[id] then n = n + bank[id] end
  return n
end
local itemCds = {}
function GetItemCooldown(id)
  local cd = itemCds[id]
  if cd then return cd[1], cd[2], 1 end
  return 0, 0, 1
end
local inRaidFlag = false
local inGroupFlag = false
function IsInRaid() return inRaidFlag end
function IsInGroup() return inRaidFlag or inGroupFlag end
function GetNumGroupMembers() return inRaidFlag and 40 or (inGroupFlag and 5 or 0) end
local sentChat = {}
function SendChatMessage(msg, channel) sentChat[#sentChat + 1] = { msg = msg, channel = channel } end
local targetingFlag = false
function SpellIsTargeting() return targetingFlag end
CharacterFrame = widget("CharacterFrame")
CharacterFrame:Hide()
local charOpened = nil
function ToggleCharacter(tab) charOpened = tab; CharacterFrame:Show() end
local auras = {}
function UnitBuff(unit, i)
  if unit ~= "player" then return nil end
  local a = auras[i]
  if not a then return nil end
  return a.name, a.icon or "Interface\\Icons\\INV_Misc_QuestionMark", 0, nil, a.dur or 0, a.exp or 0, nil, nil, nil, a.spellId or 0
end
local weaponEnchant = { false, 0, 0, 0, false, 0, 0, 0 }
function GetWeaponEnchantInfo() return unpack(weaponEnchant) end
local SPELLS = { [23161] = "Summon Dreadsteed", [5500] = "Sense Demons", [687] = "Demon Skin" }
function IsPlayerSpell(id) return id == 23161 or id == 5500 or id == 687 end
function GetSpellInfo(id) if type(id) == "number" and SPELLS[id] then return SPELLS[id], nil, 136000 + id end end
local ITEMS = {
  [99001] = { "Mote Gatherer", 99002 },
  [2589]  = { "Linen Cloth", nil, 0, 7, 20 },
  [14342] = { "Mooncloth", nil, 0, 7, 20 }, -- excluded (4-day CD tracked on Weekly)
  [18984] = { "Dimensional Ripper - Everlook", nil, 0, 15, 1 }, -- excluded (transporter)
  [18986] = { "Ultrasafe Transporter: Gadgetzan", nil, 0, 15, 1 }, -- excluded (transporter)
  [14156] = { "Runecloth Bag", nil, 0, 1, 1 }, -- Container (fast mover)
  [14152] = { "Robe of the Void", nil, 1, 4, 1 }, -- BoP: must be skipped by craft profit scanner
  [13867] = { "Runecloth Gloves", nil, 2, 4, 1 }, -- Slow armor (non-stackable)
  [15993] = { "Thorium Grenade", nil, 0, 0, 20 }, -- Consumable stackable (fast mover)
  [16040] = { "Arcane Bomb", nil, 0, 0, 20 }, -- Consumable stackable (fast mover)
  [10559] = { "Mithril Tube", nil, 0, 7, 20 }, -- Trade good stackable (fast mover)
  [10561] = { "Mithril Casing", nil, 0, 7, 20 }, -- Trade good stackable (fast mover)
  [18641] = { "Dense Dynamite", nil, 0, 0, 20 }, -- Consumable stackable (6th profitable craft for refill test)
  [15994] = { "Thorium Widget", nil, 0, 7, 20 }, -- profitable craft #7 (top-10 list)
  [16000] = { "Thorium Tube", nil, 0, 7, 20 }, -- profitable craft #8 (top-10 list)
  [10562] = { "Hi-Explosive Bomb", nil, 0, 7, 20 }, -- profitable craft #9 (top-10 list)
  [10513] = { "Mithril Gyro-Shot", nil, 0, 7, 20 }, -- profitable craft #10 (top-10 list)
  [15997] = { "Thorium Shells", nil, 0, 7, 20 }, -- profitable craft #11 (top-10 list)
  [10558] = { "Gold Power Core", nil, 0, 7, 20 }, -- profitable craft #12 (top-10 list)
  [18645] = { "Gnomish Alarm-o-Bot", nil, 0, 0, 10 }, -- Active auction outside top-5 for undercut flag test
  [14047] = { "Runecloth", nil, 0, 7, 20 },
  [8170]  = { "Rugged Leather", nil, 0, 7, 20 },
  [14341] = { "Rune Thread", nil, 0, 7, 20 },
  [12359] = { "Thorium Bar", nil, 0, 7, 20 },
  [15992] = { "Dense Blasting Powder", nil, 0, 7, 20 },
  [12360] = { "Arcanite Bar", nil, 0, 7, 20 },
  [159]   = { "Refreshing Spring Water", nil, 0, 0, 20 }, -- non-reagent vendor item (ignored by AH spend)
}
function GetItemInfo(id)
  if type(id) == "string" then
    for k, v in pairs(ITEMS) do
      if v[1] == id then
        return v[1], "|cffffffff|Hitem:" .. k .. ":0:0:0|h[" .. v[1] .. "]|h|r", 1, 1, 1, "", "", v[5] or 1, "", 134000 + k, 0, v[4] or 0, 0, v[3] or 0
      end
    end
    return nil
  end
  local i = ITEMS[id]
  if i then return i[1], "|cffffffff|Hitem:" .. id .. ":0:0:0|h[" .. i[1] .. "]|h|r", 1, 1, 1, "", "", i[5] or 1, "", 134000 + id, 0, i[4] or 0, 0, i[3] or 0 end
end
function GetItemSpell(id) local i = ITEMS[id]; if i and i[2] then return "Gather", i[2] end end
-- Forever's Rank Points: a currency with a weekly cap, under a header in the currency list.
local rankPts = { name = "Rank Points", quantityEarnedThisWeek = 3000, maxWeeklyQuantity = 5000, quantity = 12000 }
local currencyList = { { name = "Player vs. Player", isHeader = true }, rankPts }
C_CurrencyInfo = {
  GetCurrencyListSize = function() return #currencyList end,
  GetCurrencyListInfo = function(i) return currencyList[i] end,
  GetCurrencyListLink = function(i) if currencyList[i] == rankPts then return "|cffffffff|Hcurrency:1901:0|h[Rank Points]|h|r" end end,
  GetCurrencyInfo = function(id) if id == 1901 then return rankPts end end,
}
local bagSlots = { 99001, 2589 } -- backpack contents, by slot
local bagSlotNames = {} -- [itemID] = name, for items the ITEMS table doesn't know (e.g. a new Forever ID)
C_Container = {
  GetContainerNumSlots = function(bag) return bag == 0 and #bagSlots or 0 end,
  GetContainerItemID = function(bag, slot) return bag == 0 and bagSlots[slot] or nil end,
  GetContainerItemLink = function(bag, slot)
    local id = bag == 0 and bagSlots[slot]
    local name = id and (bagSlotNames[id] or (ITEMS[id] and ITEMS[id][1]))
    if name then return "|cffffffff|Hitem:" .. id .. ":0:0:0|h[" .. name .. "]|h|r" end
  end,
  GetContainerItemInfo = function(bag, slot)
    local id = bag == 0 and bagSlots[slot]
    if id then return { itemID = id, stackCount = bags[id] or 1 } end
  end,
}
function GetNumSpellTabs() return 1 end
function GetSpellTabInfo() return "Demonology", nil, 0, 2 end
function GetSpellBookItemInfo(i) return "SPELL", ({ 5500, 687 })[i] end
function IsPassiveSpell() return false end
function RequestRaidInfo() end
local savedInstances = {
  { "Onyxia's Lair", 1, 400000, 9, true, false, 0, true, 40, "Normal", 1, 1 },
  { "Barrow Deeps",  2, 400000, 9, true, false, 0, true, 10, "Normal", 5, 2 },
}
function GetNumSavedInstances() return #savedInstances end
function GetSavedInstanceInfo(i)
  local s = savedInstances[i]
  if s then return unpack(s) end
end
C_Reputation = {
  GetNumFactions = function() return 3 end,
  GetFactionDataByIndex = function(i)
    return ({
      { name = "The Watchers", reaction = 6, currentReactionThreshold = 9000, nextReactionThreshold = 21000, currentStanding = 13200, isHeader = false },
      { name = "Guardians of Hyjal", reaction = 5, currentReactionThreshold = 3000, nextReactionThreshold = 9000, currentStanding = 4500, isHeader = false },
      { name = "Frostwolf Clan", reaction = 7, currentReactionThreshold = 21000, nextReactionThreshold = 42000, currentStanding = 29000, isHeader = false },
    })[i]
  end,
}
function GetProfessions() return 1, 2 end
function GetProfessionInfo(i)
  if i == 1 then return "Engineering", 136243, 300, 300 end
  if i == 2 then return "Tailoring", 136249, 265, 300 end
end
local moonclothRem = 2 * 3600 + 30 * 60 -- 2h 30m left (inside 4-hour heads-up window)
local tradeProf = "Tailoring"
local tradeRecipes = {
  Tailoring = {
    { name = "Mooncloth", kind = "optimal", outId = 14342, yield = 1, cd = function() return moonclothRem end, mats = { { 14047, 2, "Runecloth" } } },
    { name = "Runecloth Bag", kind = "optimal", outId = 14156, yield = 1, mats = { { 14047, 20, "Runecloth" }, { 8170, 2, "Rugged Leather" }, { 14341, 1, "Rune Thread" } } },
    { name = "Robe of the Void", kind = "optimal", outId = 14152, yield = 1, mats = { { 14047, 10, "Runecloth" } } }, -- BoP: skipped
    { name = "Runecloth Gloves", kind = "optimal", outId = 13867, yield = 1, mats = { { 14047, 8, "Runecloth" }, { 14341, 1, "Rune Thread" } } },
  },
  Engineering = {
    { name = "Thorium Grenade", kind = "optimal", outId = 15993, yield = 1, mats = { { 12359, 3, "Thorium Bar" }, { 15992, 3, "Dense Blasting Powder" } } },
    { name = "Arcane Bomb", kind = "optimal", outId = 16040, yield = 3, mats = { { 12360, 1, "Arcanite Bar" }, { 12359, 3, "Thorium Bar" } } },
    { name = "Mithril Tube", kind = "optimal", outId = 10559, yield = 1, mats = { { 12359, 1, "Thorium Bar" } } },
    { name = "Mithril Casing", kind = "optimal", outId = 10561, yield = 1, mats = { { 12359, 1, "Thorium Bar" } } },
    { name = "Dense Dynamite", kind = "optimal", outId = 18641, yield = 2, mats = { { 15992, 2, "Dense Blasting Powder" }, { 14047, 3, "Runecloth" } } },
    { name = "Thorium Widget", kind = "optimal", outId = 15994, yield = 1, mats = { { 15992, 1, "Dense Blasting Powder" } } },
    { name = "Thorium Tube", kind = "optimal", outId = 16000, yield = 1, mats = { { 15992, 1, "Dense Blasting Powder" } } },
    { name = "Hi-Explosive Bomb", kind = "optimal", outId = 10562, yield = 1, mats = { { 15992, 1, "Dense Blasting Powder" } } },
    { name = "Mithril Gyro-Shot", kind = "optimal", outId = 10513, yield = 1, mats = { { 15992, 1, "Dense Blasting Powder" } } },
    { name = "Thorium Shells", kind = "optimal", outId = 15997, yield = 1, mats = { { 15992, 1, "Dense Blasting Powder" } } },
    { name = "Gold Power Core", kind = "optimal", outId = 10558, yield = 1, mats = { { 15992, 1, "Dense Blasting Powder" } } },
    { name = "Dimensional Ripper - Everlook", kind = "optimal", outId = 18984, yield = 1, mats = { { 12359, 2, "Thorium Bar" } } },
    { name = "Ultrasafe Transporter: Gadgetzan", kind = "optimal", outId = 18986, yield = 1, mats = { { 12359, 2, "Thorium Bar" } } },
  },
}
local tradeSelected = 2
function GetTradeSkillSelectionIndex() return tradeSelected end
function TradeSkillFrame_SetSelection(i) tradeSelected = i end
function GetTradeSkillLine() return tradeProf, 300, 300 end
function GetNumTradeSkills() return #(tradeRecipes[tradeProf] or {}) end
function GetTradeSkillInfo(i)
  local r = (tradeRecipes[tradeProf] or {})[i]
  if r then return r.name, r.kind end
end
function GetTradeSkillCooldown(i)
  local r = (tradeRecipes[tradeProf] or {})[i]
  if r and r.cd then return r.cd() end
end
function GetTradeSkillItemLink(i)
  local r = (tradeRecipes[tradeProf] or {})[i]
  if r and r.outId then return "|cff1eff00|Hitem:" .. r.outId .. ":0:0:0|h[" .. r.name .. "]|h|r" end
end
function GetTradeSkillNumMade(i)
  local r = (tradeRecipes[tradeProf] or {})[i]
  if r then return r.yield or 1, r.yield or 1 end
end
function GetTradeSkillNumReagents(i)
  local r = (tradeRecipes[tradeProf] or {})[i]
  return r and #r.mats or 0
end
function GetTradeSkillReagentInfo(i, j)
  local r = (tradeRecipes[tradeProf] or {})[i]
  local m = r and r.mats[j]
  if m then return m[3], 134000, m[2], 0 end
end
function GetTradeSkillReagentItemLink(i, j)
  local r = (tradeRecipes[tradeProf] or {})[i]
  local m = r and r.mats[j]
  if m then return "|cffffffff|Hitem:" .. m[1] .. ":0:0:0|h[" .. m[3] .. "]|h|r" end
end
local title = "Craftsman's Writ - Goblin Rocket Fuel"
function GetTitleText() return title end
C_QuestLog = {
  GetAllCompletedQuestIDs = function() return { 95002 } end,
  GetTitleForQuestID = function(qid) if qid == 95002 then return "In Demand - Ancient Elven Curiosities" end end,
}
local state = { dead = false, combat = false, cursor = nil }
function UnitIsDeadOrGhost() return state.dead end
function InCombatLockdown() return state.combat end
function GetCursorInfo() if state.cursor then return unpack(state.cursor) end end
function ClearCursor() state.cursor = nil end
function GetCursorPosition() return 0, 0 end
function GetCVarBool() return true end
function GetCVar(k) if k == "GamePadEnable" then return "1" end end
function GetBindingKey() return nil end
local timers = {}
C_Timer = { After = function(_, fn) timers[#timers + 1] = fn end }
-- Run whatever C_Timer.After queued (what the game does a moment later); timers queued while running wait for the next call.
local function settle() local q = timers; timers = {}; for _, fn in ipairs(q) do fn() end end
SOUNDKIT = { READY_CHECK = 8960 }
function PlaySound() end
local playerMoney = 5000000 -- 500g
function GetMoney() return playerMoney end
local ownedAuctions = {}
local replicateItems = {}
C_Item = {
  GetItemID = function(loc) return loc and loc.itemID end,
  GetItemName = function(loc) return loc and ITEMS[loc.itemID] and ITEMS[loc.itemID][1] end,
}
C_AuctionHouse = {
  ReplicateItems = function() end,
  GetNumReplicateItems = function() return #replicateItems end,
  GetReplicateItemInfo = function(i)
    local r = replicateItems[i + 1] -- 0-indexed like WoW C_AuctionHouse.GetReplicateItemInfo
    if r then
      return r.name, 134000, r.count or 1, 1, true, 1, 0, r.buyout or 0, 1, r.buyout or 0, 0, nil, nil, r.owner, nil, r.saleStatus or 0, r.itemId, true
    end
  end,
  QueryOwnedAuctions = function() end,
  GetNumOwnedAuctions = function() return #ownedAuctions end,
  GetOwnedAuctionInfo = function(i) return ownedAuctions[i] end,
  PlaceBid = function() end,
  ConfirmCommoditiesPurchase = function() end,
  PostItem = function() end,
  PostCommodity = function() end,
  CancelAuction = function() end,
}
local merchantItems = {
  [1] = { id = 14341, name = "Rune Thread", price = 5000, stack = 1 },
  [2] = { id = 159, name = "Refreshing Spring Water", price = 500, stack = 5 },
}
function GetMerchantItemInfo(i)
  local m = merchantItems[i]
  if m then return m.name, 134000, m.price, m.stack end
end
function GetMerchantItemLink(i)
  local m = merchantItems[i]
  if m then return "|cffffffff|Hitem:" .. m.id .. ":0:0:0|h[" .. m.name .. "]|h|r" end
end
function BuyMerchantItem() end
local inboxMails = {}
function GetInboxNumItems() return #inboxMails end
function GetInboxHeaderInfo(i)
  local m = inboxMails[i]
  if m then return nil, nil, m.sender or "Auction House", m.subject or "", m.money or 0, 0, m.daysLeft or 29.9 end
end
function GetInboxInvoiceInfo(i)
  local m = inboxMails[i]
  if m then return m.invoiceType, m.itemName, m.playerName or "Buyer", m.bid or 0, m.buyout or 0, m.deposit or 0, m.consignment or 0, 0, 0, 0, m.count or 1 end
end
function TakeInboxMoney(i)
  if inboxMails[i] then inboxMails[i].money = 0 end
end
function AutoLootMailItem(i)
  if inboxMails[i] then inboxMails[i].money = 0 end
end
ERR_AUCTION_SOLD_S = "A buyer has been found for your auction of %s."
ERR_AUCTION_EXPIRED_S = "Your auction of %s has expired."
ERR_AUCTION_STARTED = "Auction created."
ERR_AUCTION_REMOVED = "Auction cancelled."
SlashCmdList = {}

-- What the Deck's sync script writes into the saved file while WoW is closed: the page's ticks
-- and tasks. Made up, like everything here.
WarlockSixtyBoard = {
  checks = {
    bg = { d = true, a = (T - 600) * 1000 },           -- ticked on the phone ten minutes ago
    legacy = { d = false, a = (T - 2 * 86400) * 1000 }, -- unticked on the phone (it starts ticked)
    rankcap = "not a record",                           -- junk is ignored
  },
  custom = {
    m0sim00001 = { t = "Farm Major Healing Potions", s = "weekly", a = 5 },
    m0sim00002 = {
      t = "Custom AH writs (2)",
      s = "once",
      a = 6,
      n = "Added directly on the checklist page.",
      ah = { "Wicked Leather Bracers", "Gift of Arthas" },
      w = { "Wicked Leather Bracers: Miranda (EPL)", "Gift of Arthas: Adon (EPL)" },
      ev = { "q94347", "q94320" },
    },
  },
}

-- ---------- load the addon the way WoW does: every file in the .toc, sharing one table ----------
local ns = {}
for line in io.lines(dir .. "/WarlockSixty.toc") do
  line = line:gsub("\r$", "") -- a Windows checkout has CRLF line endings
  if line:match("%.lua$") then assert(loadfile(dir .. "/" .. line))("WarlockSixty", ns) end
end
local function fire(e, ...)
  for _, f in ipairs(frames) do
    if f.events[e] and f.scripts.OnEvent then f.scripts.OnEvent(f, e, ...) end
  end
end
local function check(ok, what) if not ok then error("sim check failed: " .. what, 2) end; print("ok   " .. what) end

-- ---------- checklist recording ----------
fire("ADDON_LOADED", "WarlockSixty")
fire("PLAYER_LOGIN")
fire("PLAYER_ENTERING_WORLD")
fire("UPDATE_INSTANCE_INFO")
fire("QUEST_COMPLETE"); fire("QUEST_TURNED_IN", 94265)
title = "In Demand - Blackrock Legal Records"; fire("QUEST_COMPLETE"); fire("QUEST_TURNED_IN", 95001)
T = T + 61; fire("ENCOUNTER_END", 1, "General Drakkisath", 1, 5, 1)
-- errors on screen that never pass through the addon are listed too, and still reach the game's handler
check(gameErrs == 0, "no Lua errors so far")
for _ = 1, 3 do ScriptErrorsFrame:DisplayMessageInternal("Blizzard_X.lua:1: oops", 1) end
fire("UI_ERROR_MESSAGE", 50, "You are too far away.")
check(gameErrs == 3 and WarlockSixtyDB.diag.luaErrs[1].n == 3 and WarlockSixtyDB.diag.luaErrs[1].msg == "Blizzard_X.lua:1: oops"
  and WarlockSixtyDB.diag.redErrs[1].msg == "You are too far away.", "Lua errors and red messages on screen are counted for Diagnostics, and Blizzard's error window still gets them")
-- a broken game API must be recorded in diag.errs, not stop the addon
local savedTitleFn = C_QuestLog.GetTitleForQuestID
C_QuestLog.GetTitleForQuestID = function() error("simulated API change", 0) end
fire("QUEST_TURNED_IN", 94319)
C_QuestLog.GetTitleForQuestID = savedTitleFn
SlashCmdList.WARLOCKSIXTY("")
local me = WarlockSixtyDB.chars["Testlock - Forever"]
check(me.ev.q94265 and me.ev["kill:drakkisath"] and me.ev.dungeon, "writs and kills are recorded")
check(WarlockSixtyDB.opt.checklist == true and WarlockSixtyDB.opt.revive == true, "both features start switched on")
check(WarlockSixtyDB.opt.huntLoot == nil and not ns.hunt.lootOn(), "loot tracking starts switched off")

-- switching recording off in the JB menu stops it
WarlockSixtyDB.opt.checklist = false
title = "Craftsman's Writ - Gyromatic Micro-Adjuster"; fire("QUEST_TURNED_IN", 94289)
check(me.ev.q94289 == nil, "nothing is recorded while checklist recording is off")
WarlockSixtyDB.opt.checklist = true

-- ---------- staying out of Blizzard's UI code ----------
local cleu = false
for _, f in ipairs(frames) do if f.events.COMBAT_LOG_EVENT_UNFILTERED or f.events.ZONE_CHANGED_NEW_AREA then cleu = true end end
check(not cleu, "nothing listens to the combat log or zone changes (the cause of the blocked-action popup)")
-- Addon 1.2.0's Diagnostics showed WoW blocking Frame:UnregisterEvent() on every login and zone
-- change: it was switching the combat log off. Logging in, reloading and changing zone must not
-- unregister anything (only the one-off ADDON_LOADED at load).
local wasIn = { inst[1], inst[2] }
for _, where in ipairs({ { "Kalimdor", "none" }, { "Blackrock Spire", "party" }, { "Kalimdor", "none" } }) do
  inst[1], inst[2] = where[1], where[2]
  fire("PLAYER_ENTERING_WORLD", false, true); fire("ZONE_CHANGED_NEW_AREA"); fire("ZONE_CHANGED")
end
inst[1], inst[2] = wasIn[1], wasIn[2]
local stray = {}
for _, e in ipairs(unregs) do if e ~= "ADDON_LOADED" then stray[#stray + 1] = e end end
check(#stray == 0, "no event is unregistered by logging in or changing zone (1.2.0's blocked UnregisterEvent): " .. table.concat(stray, ", "))
check(#UISpecialFrames == 0, "the JB menu isn't in Blizzard's close-windows list (gamepad back button / Esc)")
check(WarlockSixtyDB.diag.gamepad == "1", "diagnostics note that gamepad mode is on")
fire("ADDON_ACTION_FORBIDDEN", "SomeOtherAddon", "CastSpellByName")
local before = 0
for _ in pairs(WarlockSixtyDB.diag.errs) do before = before + 1 end
fire("ADDON_ACTION_FORBIDDEN", "WarlockSixty", "SimulatedProtectedCall()")
local found
for _, e in pairs(WarlockSixtyDB.diag.errs) do if e.msg:find("SimulatedProtectedCall", 1, true) then found = e.msg end end
check(found and found:find("last JB action", 1, true), "a call WoW blocks is saved with the function name and what JB did last")
local after = 0
for _ in pairs(WarlockSixtyDB.diag.errs) do after = after + 1 end
check(after == before + 1, "other addons' blocked calls are ignored")
do -- the same call blocked again and again counts up, instead of filling the list with near-copies
  local sa = ns.lastAction
  for i = 1, 12 do
    ns.lastAction = function() return "last JB action: test, " .. i .. "s earlier" end
    fire("ADDON_ACTION_FORBIDDEN", "WarlockSixty", "SpammyCall()")
  end
  ns.lastAction = sa
  local n, e = 0, WarlockSixtyDB.diag.errs["blocked by WoW: SpammyCall()"]
  for _ in pairs(WarlockSixtyDB.diag.errs) do n = n + 1 end
  check(n == after + 1 and e and e.n == 12, "a call blocked over and over is one entry, counted")
  WarlockSixtyDB.diag.errs["blocked by WoW: SpammyCall()"] = nil
end

-- ---------- JB menu and status ----------
local jb = ns.jb
local r, g = jb.status()
check(r == 1 and g < 0.5, "the JB status shows red while the addon has errors")
local errs = WarlockSixtyDB.diag.errs
WarlockSixtyDB.diag.errs = {}
r, g = jb.status()
check(g == 1, "and green when it's the right version with no errors")
WarlockSixtyDB.diag.errs = errs

-- add Sense Demons by dropping it on the minimap button
state.cursor = { "spell", 1, "spell", 5500 }
jb.minimap.scripts.OnReceiveDrag(jb.minimap)
check(state.cursor == nil, "a dropped spell is taken off the cursor")
-- add an item from the Bags picker: it only lists items with a Use: effect
jb.openPicker("item")
local cells = {}
for _, f in ipairs(frames) do if f.entry then cells[#cells + 1] = f end end
table.sort(cells, function(a, b) return a.entry.dim == b.entry.dim and a.entry.id < b.entry.id or not a.entry.dim end)
check(#cells == 2 and cells[1].entry.id == 99001 and not cells[1].entry.dim and cells[2].entry.id == 2589 and cells[2].entry.dim,
  "the bag picker lists every bag item: usable ones first, the rest dimmed")
cells[1]:Click()
local picks = WarlockSixtyDB.revive["Testlock - Forever"]
check(#picks == 2 and picks[1].name == "Sense Demons" and picks[2].name == "Mote Gatherer" and picks[2].use == 99002,
  "picks are saved per character")
state.cursor = { "spell", 1, "spell", 5500 }
jb.minimap.scripts.OnReceiveDrag(jb.minimap)
check(#picks == 2, "the same pick isn't added twice")
check(WarlockSixtyDB.diag.features == "checklist on, revive on (2 picks), loot tracking off", "the features are saved for the checklist's diagnostics")

-- the spellbook picker reads both the newer C_SpellBook API and the older one
jb.picker:Hide()
local legacy = { GetNumSpellTabs, GetSpellTabInfo, GetSpellBookItemInfo }
GetNumSpellTabs, GetSpellTabInfo, GetSpellBookItemInfo = nil, nil, nil
Enum = { SpellBookSpellBank = { Player = 0 }, SpellBookItemType = { Spell = 1, Flyout = 4 } }
C_SpellBook = {
  GetNumSpellBookSkillLines = function() return 1 end,
  GetSpellBookSkillLineInfo = function() return { itemIndexOffset = 0, numSpellBookItems = 3 } end,
  GetSpellBookItemInfo = function(i)
    return ({ { itemType = 1, spellID = 5500 }, { itemType = 1, spellID = 687 }, { itemType = 1, spellID = 687, isPassive = true } })[i]
  end,
}
jb.openPicker("spell")
local spells = {}
for _, f in ipairs(frames) do if f.entry and f.entry.k == "spell" and f.shown then spells[#spells + 1] = f.entry.id end end
table.sort(spells)
check(#spells == 2 and spells[1] == 687 and spells[2] == 5500 and WarlockSixtyDB.diag.spellbook == "C_SpellBook: 2 spells",
  "the spellbook picker works with the newer C_SpellBook API")
jb.picker:Hide()
C_SpellBook, Enum = nil, nil
GetNumSpellTabs, GetSpellTabInfo, GetSpellBookItemInfo = legacy[1], legacy[2], legacy[3]
jb.openPicker("spell")
check(WarlockSixtyDB.diag.spellbook == "GetSpellTabInfo: 2 spells", "and with the older spellbook API")
jb.picker:Hide()

-- ---------- revive helper ----------
local rb = jb.button
check(rb.attrs.type == "macro" and not rb.shown, "the revive button starts hidden")
state.dead = true; fire("PLAYER_DEAD")
fire("PLAYER_ALIVE") -- released: a ghost now
check(not rb.shown, "nothing shows while you're a ghost")
state.dead = false; fire("PLAYER_UNGHOST")
check(rb.shown and rb.attrs.macrotext == "/cast Sense Demons\n/use Mote Gatherer", "back to life: one press casts both picks")
fire("UNIT_SPELLCAST_SUCCEEDED", "player", "guid", 5500)
check(rb.shown and rb.attrs.macrotext == "/use Mote Gatherer", "after Sense Demons goes off, only the item is left")
fire("UNIT_SPELLCAST_SUCCEEDED", "player", "guid", 99002)
check(not rb.shown, "the button goes away once everything fired")

-- resurrected while in combat: secure buttons can't change in combat, so it waits
state.dead = true; fire("PLAYER_DEAD")
state.combat = true; state.dead = false; fire("PLAYER_ALIVE")
check(not rb.shown, "revived in combat: waits")
state.combat = false; fire("PLAYER_REGEN_ENABLED")
check(rb.shown, "and shows when combat ends")
for _, fn in ipairs(timers) do fn() end
check(not rb.shown, "it tidies itself away after a while")

-- an item that's no longer in your bags is skipped
bags[99001] = nil
state.dead = true; fire("PLAYER_DEAD"); state.dead = false; fire("PLAYER_ALIVE")
check(rb.shown and rb.attrs.macrotext == "/cast Sense Demons", "picks you don't have are skipped")
bags[99001] = 1
jb.button.close:Click()
check(not rb.shown, "the button's close box hides it")

-- an item WoW lists no Use: effect for can still be picked; a press drops it
jb.openPicker("item")
for _, f in ipairs(frames) do if f.entry and f.entry.id == 2589 and f.shown then f:Click() end end
jb.picker:Hide()
check(#picks == 3 and picks[3].name == "Linen Cloth" and picks[3].use == nil, "an item with no listed Use: effect can still be picked")
state.dead = true; fire("PLAYER_DEAD"); state.dead = false; fire("PLAYER_UNGHOST")
check(rb.attrs.macrotext == "/cast Sense Demons\n/use Mote Gatherer\n/use Linen Cloth", "it's on the button with the others")
fire("UNIT_SPELLCAST_SUCCEEDED", "player", "guid", 5500)
fire("UNIT_SPELLCAST_SUCCEEDED", "player", "guid", 99002)
check(rb.shown and rb.attrs.macrotext == "/use Linen Cloth", "it can't be seen casting, so it waits for a press")
rb.scripts.PostClick(rb, "LeftButton", true)
check(not rb.shown, "and goes once the button is pressed")
jb.removePick(3)

-- revive helper switched off
WarlockSixtyDB.opt.revive = false
state.dead = true; fire("PLAYER_DEAD"); state.dead = false; fire("PLAYER_UNGHOST")
check(not rb.shown, "nothing shows when the revive helper is off")
WarlockSixtyDB.opt.revive = true
SlashCmdList.WARLOCKSIXTY("revive")
check(rb.shown, "/w60 revive shows a test run")
jb.button.close:Click()

-- ---------- the checklist window ----------
local chat = {}
local realChat = DEFAULT_CHAT_FRAME.AddMessage
DEFAULT_CHAT_FRAME.AddMessage = function(self, m) chat[#chat + 1] = m; realChat(self, m) end
local cl = ns.checklist
check(ns.boardLoaded == true, "Board.lua loads from the .toc so live-synced tasks work on /reload")
check(cl.ui().win == nil, "the checklist window isn't built until it's first opened")
-- Also verify Board.lua (ns.board) wins even when SavedVariables WarlockSixtyBoard is empty.
local savedBoardVar = WarlockSixtyBoard
WarlockSixtyBoard = { checks = {}, custom = {} }
ns.board = savedBoardVar
jb.minimap:Click() -- a left-click
local ui = cl.ui()
WarlockSixtyBoard = savedBoardVar
ns.board = nil
check(ui.win and ui.win.shown and not jb.panel.shown, "clicking JB opens the checklist")
local rows = ui.rows
local n = 0
for _ in pairs(rows) do n = n + 1 end
check(n == #ns.ITEMS + 2 and rows.m0sim00001 and rows.m0sim00001.item.t == "Farm Major Healing Potions" and rows.m0sim00002 and rows.m0sim00002.item.ah,
  "it lists every checklist item plus the tasks added on the page")
local t = GetServerTime()
local function done(id) return cl.isDone(rows[id].item, t) end
check(done("dreadsteed") and done("ony"), "items the game recorded, or that start ticked, are done")
check(not done("legacy"), "a phone untick newer than the default wins")
check(done("bg") and rows.bg.cb.checked, "a phone tick from today shows as done")
check(not done("writ-gz") and rows["writ-gz"].detail.text:find("ReadyCheck%-Ready") and rows["writ-gz"].detail.text:find("ReadyCheck%-Waiting"),
  "a writ run with one of four turned in isn't done, and its list shows which one")
check(not done("rankcap") and done("dungeon"), "a junk phone record is ignored; today's dungeon kill counts")
-- live status badges: reputations, professions, Seal of Ascension gems (bank), weekly quests & raid lockouts, plus 2-column layout
check(ui.win.width == 780 and ui.heads.daily.px == 0 and ui.heads.weekly.px > 300,
  "the in-game checklist opens in a wide 2-column window with Daily and Weekly side by side")
check(rows.watchers.detail.text:find("Honored 4200/12000", 1, true) and rows.guardians.detail.text:find("Friendly 1500/6000", 1, true) and rows.frostwolf.detail.text:find("Revered 8000/21000", 1, true),
  "reputation rows show live standing name and X/Y progress")
check(rows.profs.detail.text:find("Engineering 300/300 (done)", 1, true) and rows.profs.detail.text:find("Tailoring 265/300", 1, true),
  "Professions row shows actual skill levels for both primary professions (marking 300/300 done)")
check(rows.ubrs.detail.text:find("Gems 2/3", 1, true) and rows.ubrs.detail.text:find("ReadyCheck%-Ready.-1:Spirestone") and rows.ubrs.detail.text:find("ReadyCheck%-NotReady.-2:Smolderthorn") and rows.ubrs.detail.text:find("ReadyCheck%-Ready.-3:Bloodaxe"),
  "Seal of Ascension shows Gems 1 & 3 owned in bank and Gem 2 missing")
check(rows.barrow.detail.text:find("|cffff5555Locked (2/5 bosses)", 1, true) and rows.hyjal.detail.text:find("|cff7ee35fUnlocked / Available", 1, true),
  "Barrow Deeps shows red Locked (2/5 bosses) while Hyjal Summit shows green Unlocked / Available")
check(done("indemand") and rows.indemand.detail.text:find("Completed this week", 1, true),
  "already-completed In Demand weekly quest is detected via completed quest IDs")
-- Mooncloth 4-day cooldown: <=4h pops up undone with gold heads-up; >4h counts as done; 0s pops up READY
check(not done("mooncloth") and rows.mooncloth.title.text:find("<4h", 1, true) and rows.mooncloth.detail.text:find("Heads up: ready in 2h 30m", 1, true),
  "Mooncloth within 4 hours pops up undone with a <4h heads-up indicator")
moonclothRem = 0
fire("TRADE_SKILL_SHOW")
cl.refresh()
check(not done("mooncloth") and rows.mooncloth.title.text:find("READY", 1, true) and rows.mooncloth.detail.text:find("Ready to craft!", 1, true),
  "Mooncloth at 0s cooldown pops up READY")
fire("UNIT_SPELLCAST_SUCCEEDED", "player", "guid", 18560)
cl.refresh()
check(done("mooncloth") and rows.mooncloth.detail.text:find("On CD: 4d 0h", 1, true),
  "crafting Mooncloth starts a 4-day cooldown and marks it done until within 4 hours")
-- Reset Mooncloth mock back to 2h30m so fixture stays realistic
moonclothRem = 2 * 3600 + 30 * 60
fire("TRADE_SKILL_SHOW")
cl.refresh()

-- tick and untick in game
check(not done("fieldhonor"), "the Field of Honor weekly starts undone")
rows.fieldhonor.cb:SetChecked(true); rows.fieldhonor.cb:Click()
check(WarlockSixtyDB.checks.fieldhonor and WarlockSixtyDB.checks.fieldhonor.d == true and WarlockSixtyDB.checks.fieldhonor.a == t * 1000 and done("fieldhonor"),
  "a tick in game is saved, in milliseconds like the page's")
check(ui.foot.text:find("log out or /reload", 1, true), "and the window says when it reaches the phone")
T = T + 30; t = GetServerTime()
rows.dungeon.cb:SetChecked(false); rows.dungeon.cb:Click()
check(not done("dungeon"), "unticking something the game recorded wins over the record")
T = T + 30; t = GetServerTime()
fire("ENCOUNTER_END", 1, "Some Boss", 1, 5, 1)
check(done("dungeon"), "and a newer game record wins over the untick")
T = T + 30; t = GetServerTime()
rows.bg.cb:SetChecked(false); rows.bg.cb:Click()
check(not done("bg"), "an in-game untick newer than the phone's tick wins")

-- sections fold, done items hide
ui.heads.daily:Click()
check(WarlockSixtyDB.opt.clClosed.daily and not rows.dungeon.shown and not rows.bg.shown and rows.legacy.shown and rows["writ-gz"].shown,
  "a section folds away and stays folded (the writs are one-time now, so they stay)")
ui.heads.daily:Click()
check(rows.dungeon.shown, "and opens again")
ui.hideDone:SetChecked(true); ui.hideDone:Click()
check(not rows.fieldhonor.shown and rows.legacy.shown and WarlockSixtyDB.opt.clHide, "Hide done hides what's done")
ui.hideDone:SetChecked(false); ui.hideDone:Click()

-- the weekly Rank Points cap ticks itself from the game's currency, and the row shows the progress
check(rows.shards == nil and rows.ah == nil, "the Soul Shards and mail/AH daily reminders are gone")
check(not done("rankcap") and rows.rankcap.detail.text:find("Rank Points 3000/5000 this week", 1, true)
  and WarlockSixtyDB.diag.rankcap == "Rank Points (id 1901): 3000/5000 this week, 12000 total",
  "below the weekly cap, Rank Points shows this week's progress and stays undone")
rankPts.quantityEarnedThisWeek = 5000
timers = {}
for _ = 1, 8 do fire("CURRENCY_DISPLAY_UPDATE") end
local rankTimers = #timers
for _, fn in ipairs(timers) do fn() end; timers = {}
cl.refresh()
check(rankTimers == 1 and done("rankcap") and me.ev.rankcap == T and rows.rankcap.detail.text:find("5000/5000", 1, true),
  "reaching the cap ticks the weekly item, once for a burst of currency updates")
currencyList = { { name = "Player vs. Player", isHeader = true, isHeaderExpanded = false } } -- header folded
local tickedAt = me.ev.rankcap
T = T + 60; fire("CURRENCY_DISPLAY_UPDATE"); for _, fn in ipairs(timers) do fn() end; timers = {}
check(me.ev.rankcap == tickedAt and me.rankPts.w == 5000, "with its header folded it's still read by its remembered ID, and isn't ticked twice")
check(not cl.isDone(rows.rankcap.item, ns.rules.nextWeekly(T) + 60), "and it's undone again after the weekly reset")
-- When nothing is called Rank Points, Diagnostics lists what the currency list does hold
local savedRankId = me.rankPtsId
me.rankPtsId = nil
currencyList = { { name = "Player vs. Player", isHeader = true }, { name = "Honor Points", quantity = 900 },
  { name = "Conquest", quantityEarnedThisWeek = 250, maxWeeklyQuantity = 1000 } }
T = T + 60; fire("CURRENCY_DISPLAY_UPDATE"); for _, fn in ipairs(timers) do fn() end; timers = {}
check(WarlockSixtyDB.diag.rankcap == "no Rank Points in the currency list (3 entries: Honor Points, Conquest (weekly 250/1000))",
  "without a Rank Points currency, Diagnostics names every currency and its weekly cap")
me.rankPtsId = savedRankId
currencyList = { { name = "Player vs. Player", isHeader = true }, rankPts }
rankPts.quantityEarnedThisWeek = 3000

-- every item with Auctionator searches gets an AH list button, from the item data
local withAh, buttonsOk = 0, true
for id, r in pairs(rows) do
  local has = type(r.item.ah) == "table" and #r.item.ah > 0
  if has then withAh = withAh + 1 end
  if has ~= (r.ah ~= nil) then buttonsOk = false end
end
check(buttonsOk and withAh == 4 and rows["writ-dw"].ah and rows["writ-bl"].ah and rows.m0sim00002.ah and not rows.m0sim00001.ah and not rows.legacy.ah,
  "an AH list button on every item with searches (built-in writ runs and custom AH tasks), and on nothing else")
check(rows["writ-gz"].ah.shown and rows["writ-gz"].title.width < rows.legacy.title.width,
  "an unfinished item shows it, and its text leaves room for it")
local ahb = rows["writ-gz"].ah
ahb:Click()
check(chat[#chat]:find("Auctionator isn't loaded", 1, true), "without Auctionator it explains instead of failing")
local lists = {}
Auctionator = { API = { v1 = { CreateShoppingList = function(caller, name, terms)
  assert(type(caller) == "string" and caller ~= "" and type(name) == "string" and type(terms) == "table")
  lists[name] = terms -- Auctionator replaces a list that has the same name
end } } }
lists["JB: Expert writs: Gadgetzan"] = { "an old search" }
ahb:Click()
local gz = lists["JB: Expert writs: Gadgetzan"]
check(gz and #gz == 4 and gz[1] == "Goblin Rocket Fuel" and gz[4] == "Truesilver Rod" and chat[#chat]:find("ready: 4 searches", 1, true),
  "with Auctionator it remakes the Gadgetzan list: one plain name search per writ item")
rows["writ-dw"].ah:Click()
local dw = lists["JB: Artisan writs: Deadwind Pass"]
check(dw and #dw == 5 and dw[5] == "Mithril Spurs", "the Deadwind Pass row makes its own list from its own searches")
rows.m0sim00002.ah:Click()
local customList = lists["JB: Custom AH writs"]
check(customList and #customList == 2 and customList[1] == "Wicked Leather Bracers" and customList[2] == "Gift of Arthas",
  "a custom task with ah makes its own Auctionator list")
lists = {}
SlashCmdList.WARLOCKSIXTY("ah")
check(lists["JB: Expert writs: Gadgetzan"] and lists["JB: Artisan writs: Deadwind Pass"] and lists["JB: Artisan writs: Blasted Lands"] and lists["JB: Custom AH writs"],
  "/w60 ah makes every unfinished item's list, including custom AH tasks")

-- once an item is done, its button goes and /w60 ah skips it
T = T + 30; t = GetServerTime()
rows["writ-bl"].cb:SetChecked(true); rows["writ-bl"].cb:Click()
check(done("writ-bl") and not rows["writ-bl"].ah.shown and rows["writ-bl"].title.width == rows.legacy.title.width and rows["writ-gz"].ah.shown,
  "ticking the Blasted Lands writs hides their AH list button, and only theirs")
lists = {}
SlashCmdList.WARLOCKSIXTY("ah")
check(lists["JB: Expert writs: Gadgetzan"] and not lists["JB: Artisan writs: Blasted Lands"], "and /w60 ah leaves their list out")
T = T + 30; t = GetServerTime()
rows["writ-bl"].cb:SetChecked(false); rows["writ-bl"].cb:Click()
check(not done("writ-bl") and rows["writ-bl"].ah.shown, "unticking brings the button back")
WarlockSixtyDB.checks["writ-bl"] = nil -- keep the fixture's in-game ticks to the ones the page tests expect
cl.refresh()
Auctionator.API.v1.CreateShoppingList = function() error("simulated Auctionator change", 0) end
ahb:Click()
local ahErr
for k in pairs(WarlockSixtyDB.diag.errs) do if k:find("simulated Auctionator change", 1, true) then ahErr = k end end
check(ahErr and chat[#chat]:find("couldn't make the list", 1, true), "an Auctionator error is shown and saved for Diagnostics")
WarlockSixtyDB.diag.errs[ahErr] = nil -- keep the fixture's error list to the ones the page tests expect

-- ---------- Auctionator top-10 craft profit tracker (Full-Scan-only, checked exclusions, AH ledger & chart) ----------
local aucPrices = {
  [14342] = 500000, -- Mooncloth 50g: huge paper profit, but MUST be excluded (4-day CD)
  [18984] = 600000, -- Dimensional Ripper - Everlook 60g: MUST be excluded
  [18986] = 600000, -- Ultrasafe Transporter: Gadgetzan 60g: MUST be excluded
  [14156] = 100000, -- Runecloth Bag sells 10g -> 9g50s after 5% cut; mats 20*15s + 2*50s + 50s vendor = 4g50s -> +5g profit
  [14152] = 999999, -- Robe of the Void (BoP: must be ignored)
  [13867] = 250000, -- Runecloth Gloves spiked to 25g today, but mean is 3g & stagnant 1/day slow armor -> capped + deprioritized!
  [15993] = 80000,  -- Thorium Grenade sells 8g -> 7g60s; mats 3*1g + 3*20s = 3g60s -> +4g profit
  [16040] = 60000,  -- Arcane Bomb (yield 3) sells 18g -> 17g10s; mats 1*10g + 3*1g = 13g -> +4g10s profit
  [10559] = 35000,  -- Mithril Tube sells 3g50s -> 3g32s; mats 1g -> +2g32s profit
  [10561] = 30000,  -- Mithril Casing sells 3g -> 2g85s; mats 1g -> +1g85s profit
  [18641] = 11000,  -- Dense Dynamite (yield 2) sells 2g20s -> 2g09s; mats 2*20s + 3*15s = 85s -> +1g24s profit (#6 backup)
  [15994] = 14000, -- Thorium Widget: one 20s powder -> profit below Dense Dynamite's (#7)
  [16000] = 13000, -- Thorium Tube: one 20s powder -> profit below Dense Dynamite's (#8)
  [10562] = 12000, -- Hi-Explosive Bomb: one 20s powder -> profit below Dense Dynamite's (#9)
  [10513] = 11000, -- Mithril Gyro-Shot: one 20s powder -> profit below Dense Dynamite's (#10)
  [15997] = 10000, -- Thorium Shells: one 20s powder -> profit below Dense Dynamite's (#11)
  [10558] = 9000, -- Gold Power Core: one 20s powder -> profit below Dense Dynamite's (#12)
  [14047] = 1500,   -- Runecloth 15s
  [8170]  = 5000,   -- Rugged Leather 50s
  [14341] = 8000,   -- Rune Thread 80s on AH (vendor is 50s -> should use vendor price & exclude from AH list)
  [12359] = 10000,  -- Thorium Bar 1g
  [15992] = 2000,   -- Dense Blasting Powder 20s
  [12360] = 100000, -- Arcanite Bar 10g
}
local aucAges = { [14156] = 0, [13867] = 0, [15993] = 0, [16040] = 0 }
local aucHistory = {
  ["14156"] = {
    { rawDay = 1, minSeen = 98000,  available = 22 },
    { rawDay = 2, minSeen = 101000, available = 18 },
    { rawDay = 3, minSeen = 99000,  available = 25 },
    { rawDay = 4, minSeen = 100000, available = 21 },
    { rawDay = 5, minSeen = 102000, available = 19 },
  },
  ["15993"] = {
    { rawDay = 1, minSeen = 79000, available = 30 },
    { rawDay = 2, minSeen = 81000, available = 26 },
    { rawDay = 3, minSeen = 80000, available = 35 },
    { rawDay = 4, minSeen = 78000, available = 28 },
    { rawDay = 5, minSeen = 82000, available = 32 },
  },
  ["16040"] = {
    { rawDay = 1, minSeen = 59000, available = 14 },
    { rawDay = 2, minSeen = 60000, available = 16 },
    { rawDay = 3, minSeen = 61000, available = 12 },
    { rawDay = 4, minSeen = 60000, available = 15 },
    { rawDay = 5, minSeen = 59500, available = 13 },
  },
  -- Stagnant 1-listing overpriced slow armor bait (mean 3g, identical 1 unit relisted every day)
  ["13867"] = {
    { rawDay = 1, minSeen = 30000, available = 1 },
    { rawDay = 2, minSeen = 30000, available = 1 },
    { rawDay = 3, minSeen = 30000, available = 1 },
    { rawDay = 4, minSeen = 30000, available = 1 },
    { rawDay = 5, minSeen = 30000, available = 1 },
  },
  ["10559"] = {
    { rawDay = 1, minSeen = 34000, available = 15 },
    { rawDay = 2, minSeen = 35000, available = 18 },
    { rawDay = 3, minSeen = 36000, available = 14 },
    { rawDay = 4, minSeen = 35000, available = 16 },
    { rawDay = 5, minSeen = 35500, available = 17 },
  },
  ["10561"] = {
    { rawDay = 1, minSeen = 29500, available = 12 },
    { rawDay = 2, minSeen = 30000, available = 15 },
    { rawDay = 3, minSeen = 30500, available = 11 },
    { rawDay = 4, minSeen = 30000, available = 14 },
    { rawDay = 5, minSeen = 29800, available = 13 },
  },
  ["18641"] = {
    { rawDay = 1, minSeen = 10800, available = 14 },
    { rawDay = 2, minSeen = 11000, available = 16 },
    { rawDay = 3, minSeen = 11200, available = 13 },
    { rawDay = 4, minSeen = 11000, available = 15 },
    { rawDay = 5, minSeen = 10900, available = 14 },
  },
  ["15994"] = {
    { rawDay = 1, minSeen = 14000, available = 10 }, { rawDay = 2, minSeen = 14000, available = 10 },
    { rawDay = 3, minSeen = 14000, available = 10 }, { rawDay = 4, minSeen = 14000, available = 10 },
    { rawDay = 5, minSeen = 14000, available = 10 },
  },
  ["16000"] = {
    { rawDay = 1, minSeen = 13000, available = 10 }, { rawDay = 2, minSeen = 13000, available = 10 },
    { rawDay = 3, minSeen = 13000, available = 10 }, { rawDay = 4, minSeen = 13000, available = 10 },
    { rawDay = 5, minSeen = 13000, available = 10 },
  },
  ["10562"] = {
    { rawDay = 1, minSeen = 12000, available = 10 }, { rawDay = 2, minSeen = 12000, available = 10 },
    { rawDay = 3, minSeen = 12000, available = 10 }, { rawDay = 4, minSeen = 12000, available = 10 },
    { rawDay = 5, minSeen = 12000, available = 10 },
  },
  ["10513"] = {
    { rawDay = 1, minSeen = 11000, available = 10 }, { rawDay = 2, minSeen = 11000, available = 10 },
    { rawDay = 3, minSeen = 11000, available = 10 }, { rawDay = 4, minSeen = 11000, available = 10 },
    { rawDay = 5, minSeen = 11000, available = 10 },
  },
  ["15997"] = {
    { rawDay = 1, minSeen = 10000, available = 10 }, { rawDay = 2, minSeen = 10000, available = 10 },
    { rawDay = 3, minSeen = 10000, available = 10 }, { rawDay = 4, minSeen = 10000, available = 10 },
    { rawDay = 5, minSeen = 10000, available = 10 },
  },
  ["10558"] = {
    { rawDay = 1, minSeen = 9000, available = 10 }, { rawDay = 2, minSeen = 9000, available = 10 },
    { rawDay = 3, minSeen = 9000, available = 10 }, { rawDay = 4, minSeen = 9000, available = 10 },
    { rawDay = 5, minSeen = 9000, available = 10 },
  },
}
local vendorPrices = { [14341] = 5000 } -- Rune Thread 50s from vendor
local aucDbCbs = {}
lists = {}
-- Auctionator's search string for an exact name and a count (its own format, simplified).
local function exact(name, n) return ('"%s";;;;;;;;;;;;;%d'):format(name, n) end
Auctionator = {
  API = { v1 = {
    CreateShoppingList = function(_, name, terms) lists[name] = terms end,
    ConvertToSearchString = function(_, term)
      return term.isExact and exact(term.searchString, term.quantity or 0) or term.searchString
    end,
    GetAuctionPriceByItemID = function(_, id) return aucPrices[id] end,
    GetAuctionAgeByItemID = function(_, id) return aucAges[id] or 0 end,
    GetVendorPriceByItemID = function(_, id) return vendorPrices[id] end,
    RegisterForDBUpdate = function(_, cb) aucDbCbs[#aucDbCbs + 1] = cb end,
  } },
  Database = {
    GetPriceHistory = function(_, key) return aucHistory[tostring(key)] end,
    ProcessScan = function() end,
  },
}
-- Open Tailoring and Engineering once to cache known sellable recipes (must NOT run profit recalc yet!)
tradeProf = "Tailoring"; fire("TRADE_SKILL_SHOW")
tradeProf = "Engineering"; fire("TRADE_SKILL_SHOW")
ns.refreshLive()
check(me.profits == nil, "opening professions or checklist does NOT trigger craft profit calculation")
-- Normal AH browsing fires RegisterForDBUpdate or small ProcessScan without arming Full Scan: must be ignored!
check(#aucDbCbs == 1 and not ns.isFullScanArmed(), "addon registered for Auctionator DB updates and starts disarmed")
timers = {}
Auctionator.Database:ProcessScan({ ["15993"] = { { price = 80000, available = 5 } } })
aucDbCbs[1]()
for _, fn in ipairs(timers) do fn() end
check(me.profits == nil, "browsing the AH (small ProcessScan / DBUpdate without Full Scan) does NOT trigger craft profit calculation")

-- Trigger a real Auctionator Full Scan (REPLICATE_ITEM_LIST_UPDATE -> 100% DBUpdate)
fire("REPLICATE_ITEM_LIST_UPDATE")
check(ns.isFullScanArmed(), "REPLICATE_ITEM_LIST_UPDATE arms the full-scan profit gate")
timers = {}
aucDbCbs[1]()
for _, fn in ipairs(timers) do fn() end
check(not ns.isFullScanArmed(), "full-scan gate immediately disarms after running once")
check(rows["profit-14156"] and rows["profit-15993"] and rows["profit-16040"] and rows["profit-10559"] and rows["profit-10561"],
  "the top profitable Tailoring/Engineering crafts are added as Daily checklist rows with stable item-ID keys")
check(rows["profit-14156"].item.t:find("Runecloth Bag (+5g)", 1, true)
  and rows["profit-15993"].item.t:find("Thorium Grenade (+4g)", 1, true)
  and rows["profit-16040"].item.t:find("Arcane Bomb (+4g 10s)", 1, true)
  and rows["profit-10559"].item.t:find("Mithril Tube", 1, true)
  and rows["profit-10561"].item.t:find("Mithril Casing", 1, true),
  "top crafts prioritize high-volume active crafts (skipping Mooncloth, Dimensional Transporters, BoP, and stagnant armor bait)")
check(me.profits[1].demand and me.profits[1].demand:find("High demand", 1, true) and rows["profit-14156"].detail.text:find("High demand", 1, true),
  "craft profit rows show AH demand & history summary")
do
  local top = {}
  for k, p in ipairs(me.profits) do top[k] = p.itemId end
  check(#me.profits == 10 and top[6] == 18641 and top[7] == 15994 and top[10] == 10513,
    "a Full Scan keeps the top 10 unchecked crafts (#11 and #12 wait their turn)")
  local leftX, rightX = rows["profit-14156"].px, rows.indemand.px
  local function at(id, x) return rows[id].shown and rows[id].px == x end
  check(at("profit-10561", leftX) and at("profit-18641", rightX) and at("profit-10513", rightX) and leftX ~= rightX
    and rows["profit-18641"].py < rows.indemand.py and rows["profit-10513"].py < rows["profit-18641"].py,
    "crafts 1-5 sit under Daily, and 6-10 fill the right column under Weekly, in order")
end
check(not done("profit-14156"), "craft profit items stay unchecked until manually ticked")
rows["profit-14156"].ah:Click()
local bagMats = lists["JB: Craft Runecloth Bag"]
check(bagMats and #bagMats == 2 and bagMats[1] == exact("Runecloth", 20) and bagMats[2] == exact("Rugged Leather", 2),
  "clicking AH list on a profitable craft makes exact-name searches with the count to buy (skipping cheaper vendor mats)")
local oldNames, oldCounts = ns.shopping.splitCounts({ "Runecloth 20", "Rugged Leather 2", "Arcane Crystal" })
check(oldNames[1] == "Runecloth" and oldCounts[1] == 20 and oldNames[2] == "Rugged Leather" and oldCounts[2] == 2
  and oldNames[3] == "Arcane Crystal" and oldCounts[3] == 0,
  "a craft list saved the old way (count on the end of the name) is split into name and count")

-- Check off Runecloth Bag, raise Thorium Grenade price, verify browsing does NOT recalc, then run a NEW Full Scan:
-- Runecloth Bag stays excluded/checked, and unchecked crafts refill back to 10 (pulling in Thorium Shells #11)!
T = T + 10; t = GetServerTime()
rows["profit-14156"].cb:SetChecked(true); rows["profit-14156"].cb:Click()
check(done("profit-14156"), "checking off a profit item marks it done today")
aucPrices[15993] = 200000 -- Thorium Grenade jumps to 20g (+15g 40s profit)
aucHistory["15993"] = {
  { rawDay = 1, minSeen = 195000, available = 25 },
  { rawDay = 2, minSeen = 200000, available = 30 },
  { rawDay = 3, minSeen = 198000, available = 28 },
  { rawDay = 4, minSeen = 202000, available = 32 },
  { rawDay = 5, minSeen = 200000, available = 29 },
}
timers = {}
aucDbCbs[1]() -- browsing while disarmed
for _, fn in ipairs(timers) do fn() end
check(me.profits[1].itemId == 14156, "browsing after a Full Scan never overwrites profits")

-- Now run a real second Full Scan: must bring unchecked back to 10 while excluding checked Runecloth Bag!
C_AuctionHouse.ReplicateItems()
timers = {}
aucDbCbs[1]()
for _, fn in ipairs(timers) do fn() end
local uncheckedIds, checkedIds = {}, {}
for _, p in ipairs(me.profits) do
  if cl.isDone({ id = p.id, s = "daily" }, GetServerTime()) then
    checkedIds[#checkedIds + 1] = p.itemId
  else
    uncheckedIds[#uncheckedIds + 1] = p.itemId
  end
end
check(#uncheckedIds == 10 and #checkedIds == 1 and checkedIds[1] == 14156,
  "new Full Scan brings unchecked AH crafts back to 10 while leaving checked items excluded")
check(uncheckedIds[1] == 15993 and uncheckedIds[10] == 15997 and rows["profit-15997"] and rows["profit-15997"].shown,
  "new Full Scan ranks refreshed #1 (Thorium Grenade) and pulls in #11 (Thorium Shells) to restore 10 unchecked items")
local checkedInUnchecked = false
for _, id in ipairs(uncheckedIds) do if id == 14156 then checkedInUnchecked = true end end
check(not checkedInUnchecked, "manually checked Runecloth Bag cannot appear among the 10 unchecked items")

-- ---------- Personal AH ledger: active auctions, spend, sales, reconciliation & Daily Profit Chart ----------
ownedAuctions = {
  { auctionID = 77701, itemKey = { itemID = 15993 }, buyoutAmount = 200000, quantity = 1, status = 0 },
  { auctionID = 77702, itemKey = { itemID = 15993 }, buyoutAmount = 200000, quantity = 1, status = 0 },
  { auctionID = 77703, itemKey = { itemID = 15993 }, buyoutAmount = 200000, quantity = 1, status = 0 },
  { auctionID = 77704, itemKey = { itemID = 14156 }, buyoutAmount = 100000, quantity = 1, status = 0 },
  { auctionID = 77705, itemKey = { itemID = 18645 }, buyoutAmount = 50000, quantity = 1, status = 0 }, -- Gnomish Alarm-o-Bot at 5g (not in top-5)
}
AuctionHouseFrame = widget("AuctionHouseFrame")
AuctionHouseFrame:Show()
fire("AUCTION_HOUSE_SHOW")
fire("OWNED_AUCTIONS_UPDATED")
check(ns.itemAhMetrics(15993, T).active == 3 and ns.itemAhMetrics(14156, T).active == 1 and ns.itemAhMetrics(18645, T).myPrice == 50000,
  "owned auctions update tracks current active listings and lowest active unit price per item")

-- Full scan detects undercuts on ANY active auction:
--  1) Thorium Grenade undercut by 1 item at -1c (19g 99s 99c vs our 20g)
--  2) Gnomish Alarm-o-Bot undercut by 20 items at -1g (4g vs our 5g; 2 stacks of 10)
--  3) Runecloth Bag NOT undercut (only our own listing + a more expensive competitor)
T = T + 10; t = GetServerTime()
replicateItems = {
  { itemId = 15993, name = "Thorium Grenade", count = 1, buyout = 199999, owner = "RivalGoblin" }, -- 1 item, -1c
  { itemId = 15993, name = "Thorium Grenade", count = 1, buyout = 200000, owner = "Testlock" },    -- our own
  { itemId = 18645, name = "Gnomish Alarm-o-Bot", count = 10, buyout = 400000, owner = "MegaSeller" }, -- 10 at 4g each (-1g)
  { itemId = 18645, name = "Gnomish Alarm-o-Bot", count = 10, buyout = 450000, owner = "OtherSeller" }, -- 10 at 4g50s each (also < 5g!)
  { itemId = 14156, name = "Runecloth Bag", count = 1, buyout = 105000, owner = "ExpensiveGuy" }, -- higher than our 10g -> NOT undercut
}
fire("REPLICATE_ITEM_LIST_UPDATE")
timers = {}
aucDbCbs[1]()
for _, fn in ipairs(timers) do fn() end
local uList = ns.undercutItems()
check(#uList == 2 and uList[1].itemId == 18645 and uList[1].undercutQty == 20 and uList[1].undercutBy == 10000
  and uList[2].itemId == 15993 and uList[2].undercutQty == 1 and uList[2].undercutBy == 1,
  "Full Scan detects exact undercut item count and copper amount (20 Alarm-o-Bots by -1g, 1 Thorium Grenade by -1c, Runecloth Bag clear)")
check(chat[#chat]:find("Undercut on 2 active auctions", 1, true)
  and chat[#chat]:find("Gnomish Alarm-o-Bot (20 items, -1g)", 1, true)
  and chat[#chat]:find("Thorium Grenade (1 item, -1c)", 1, true),
  "Full Scan announces undercut active auctions in chat with counts and amounts")
cl.refresh()
check(rows["profit-15993"].title.text:find("!UNDERCUT", 1, true)
  and rows["profit-15993"].detail.text:find("Cost 3g 60s", 1, true)
  and rows["profit-15993"].detail.text:find("Rev 19g", 1, true)
  and not rows["profit-15993"].detail.text:find("Mats:", 1, true)
  and not rows["profit-15993"].detail.text:find("est", 1, true)
  and rows["profit-15993"].detail.text:find("Undercut: 1 item (-1c)", 1, true)
  and not rows["profit-14156"].title.text:find("!UNDERCUT", 1, true),
  "profit rows show Cost/Rev (no mats clutter or redundant est), !UNDERCUT tag, and per-item undercut metric")
check(ui.undercutStrip and ui.undercutStrip.shown
  and ui.undercutText.text:find("Other undercuts (1):", 1, true)
  and ui.undercutText.text:find("Gnomish Alarm-o-Bot 20 items (-1g)", 1, true)
  and not ui.undercutText.text:find("Thorium Grenade", 1, true),
  "undercut alert strip above profit list ONLY flags other active auctions (no redundant repeat of profit-list items)")
ui.undercutStrip.scripts.OnEnter(ui.undercutStrip)
check(table.concat(GameTooltip.lines, "\n"):find("Yours 5g", 1, true) and table.concat(GameTooltip.lines, "\n"):find("Low 4g", 1, true),
  "hovering undercut strip shows your price vs lowest competitor price")

-- Persistent item names: craft & reagent names are saved in me.itemNames so /reload never shows "Item 15993"
check(type(me.itemNames) == "table" and me.itemNames["15993"] == "Thorium Grenade" and me.itemNames["14156"] == "Runecloth Bag" and me.itemNames["12359"] == "Thorium Bar",
  "craft and reagent names are persisted in SavedVariables so names stay intact across /reload without re-opening professions")

-- Also verify Auctionator.Database:ProcessScan (paginated Full Scan without ReplicateItems!) detects undercuts from priceInfo
T = T + 10; t = GetServerTime()
local bigScan = {
  ["15993"] = { { price = 199999, available = 1 }, { price = 200000, available = 3 } },
  ["g:18645"] = { { price = 40000, available = 10 }, { price = 45000, available = 10 } },
  ["14156"] = { { price = 105000, available = 2 } },
}
for k = 1, 65 do bigScan[tostring(50000 + k)] = { { price = 1000, available = 1 } } end
timers = {}
Auctionator.Database:ProcessScan(bigScan)
for _, fn in ipairs(timers) do fn() end
local uList2 = ns.undercutItems()
check(#uList2 == 2 and uList2[1].itemId == 18645 and uList2[1].undercutQty == 20 and uList2[1].undercutBy == 10000
  and uList2[2].itemId == 15993 and uList2[2].undercutQty == 1 and uList2[2].undercutBy == 1,
  "paginated Full Scan via Auctionator.Database:ProcessScan triggers recalc and extracts exact undercut counts from priceInfo")

-- Surgical live Post & Cancel WITHOUT a Full Scan (and without clobbering other items!):
-- 1) Post a new Gnomish Alarm-o-Bot at 3g 90s (beating the 4g competitor): active 1->2, undercut clears, Thorium Grenade untouched!
C_AuctionHouse.PostItem({ itemID = 18645 }, 2, 1, nil, 39000)
fire("AUCTION_HOUSE_AUCTION_CREATED", 88001)
fire("CHAT_MSG_SYSTEM", "Auction created.") -- dual confirmation event must NOT double-increment!
local mBot = ns.itemAhMetrics(18645, T)
check(mBot.active == 2 and mBot.myPrice == 39000 and mBot.undercutBy == 0 and ns.itemAhMetrics(15993, T).undercutBy == 1,
  "posting a new auction below competitor floor immediately increments active (+1 once), updates min price, and clears only that item's undercut")
-- 2) Cancel that 3g 90s listing without a Full Scan: active 2->1, price returns to 5g (restoring -1g undercut vs 4g floor)
C_AuctionHouse.CancelAuction(88001)
fire("AUCTION_CANCELED", 88001)
fire("CHAT_MSG_SYSTEM", "Auction cancelled.") -- dual confirmation event must NOT double-decrement!
mBot = ns.itemAhMetrics(18645, T)
check(mBot.active == 1 and mBot.myPrice == 50000 and mBot.undercutBy == 10000 and mBot.undercutQty == 20,
  "cancelling an auction without a Full Scan immediately updates active (-1 once) and re-evaluates min price & undercut")
-- 3) Post and then expire a separate item (Arcane Bomb): expire decrements active without recording a sale
C_AuctionHouse.PostCommodity({ itemID = 16040 }, 2, 1, 60000)
fire("AUCTION_HOUSE_AUCTION_CREATED", 88002)
check(ns.itemAhMetrics(16040, T).active == 1, "posting a commodity immediately increments active count")
fire("CHAT_MSG_SYSTEM", "Your auction of Arcane Bomb has expired.")
check(ns.itemAhMetrics(16040, T).active == 0 and ns.itemAhMetrics(16040, T).sold == 0,
  "auction expiration chat message decrements active count without recording a sale")

-- Buy 3 Thorium Bars on AH for 3g (30000c) and 1 Rune Thread from vendor for 50s (5000c); non-reagent vendor buy ignored
C_AuctionHouse.ConfirmCommoditiesPurchase(12359, 3)
playerMoney = playerMoney - 30000
fire("PLAYER_MONEY")
-- Regression: even if OWNED_AUCTIONS_UPDATED fires with 0 while AuctionHouseFrame is already hidden (right before AUCTION_HOUSE_CLOSED),
-- it must NEVER wipe active/undercut data!
local savedOwned = ownedAuctions
AuctionHouseFrame:Hide()
ownedAuctions = {}
fire("OWNED_AUCTIONS_UPDATED")
fire("AUCTION_HOUSE_CLOSED")
-- Walking away from the AH and opening/closing the checklist or receiving a stray OWNED_AUCTIONS_UPDATED must NEVER wipe active/undercut data!
fire("OWNED_AUCTIONS_UPDATED")
cl.toggle() -- close
cl.toggle() -- re-open
check(#ns.undercutItems() == 2 and ns.itemAhMetrics(18645, T).undercutQty == 20 and ns.itemAhMetrics(15993, T).active == 3,
  "walking away from the AH and opening/closing the checklist never wipes active auctions or undercut flags")
-- Even re-opening the AH before the server replies with OWNED_AUCTIONS_UPDATED must NOT wipe saved data
AuctionHouseFrame:Show()
fire("AUCTION_HOUSE_SHOW")
check(#ns.undercutItems() == 2 and ns.itemAhMetrics(18645, T).undercutBy == 10000,
  "opening the AH before OWNED_AUCTIONS_UPDATED arrives preserves existing active & undercut data")
AuctionHouseFrame:Hide()
fire("AUCTION_HOUSE_CLOSED")
AuctionHouseFrame = nil
ownedAuctions = savedOwned
fire("MERCHANT_SHOW")
BuyMerchantItem(1, 1) -- Rune Thread (reagent)
playerMoney = playerMoney - 5000
fire("PLAYER_MONEY")
BuyMerchantItem(2, 5) -- Refreshing Spring Water (not a craft reagent -> ignored!)
playerMoney = playerMoney - 500
fire("PLAYER_MONEY")
fire("MERCHANT_CLOSED")
local dk = ns.todayKey(T)
check(me.ahDays[dk] and me.ahDays[dk].s == 35000,
  "daily spend tracks AH purchases + craft vendor reagents (3g 50s) while ignoring non-reagent vendor buys")

-- Instant AH sale notification for Thorium Grenade -> active drops 3->2, sold 0->1, estimated revenue recorded
ownedAuctions[1].status = 1
ownedAuctions[1].auctionID = 77701
fire("CHAT_MSG_SYSTEM", "A buyer has been found for your auction of Thorium Grenade.")
fire("OWNED_AUCTIONS_UPDATED") -- Blizzard updates owned list with status=Sold; must NOT double-count!
local mGren = ns.itemAhMetrics(15993, T)
check(mGren.active == 2 and mGren.sold == 1 and mGren.rev == 190000 and mGren.profit == 154000,
  "sale chat message + Owned status=Sold immediately decrements active auctions and tracks sold count once")

-- Opening mailbox IMMEDIATELY records unlooted successful sales (including 1-hour pending seller_temp_invoice with daysLeft ~0.04!)
-- AND reconciles Thorium Grenade to exact invoice copper (192000c) WITHOUT waiting for TakeInboxMoney or double-counting!
-- First test a 1-hour pending seller_temp_invoice for Runecloth Bag (daysLeft = 0.04 MUST land on TODAY, not 30 days ago!):
inboxMails = {
  { invoiceType = "seller", itemName = "Thorium Grenade", money = 192000, count = 1, daysLeft = 29.99 },
  { invoiceType = "seller_temp_invoice", itemName = "Runecloth Bag", money = 0, buyout = 100000, consignment = 5000, deposit = 0, count = 1, daysLeft = 0.04 },
}
fire("MAIL_SHOW")
mGren = ns.itemAhMetrics(15993, T)
local mBag = ns.itemAhMetrics(14156, T)
check(mGren.sold == 1 and mGren.rev == 192000 and mBag.sold == 1 and mBag.rev == 95000 and mBag.active == 0,
  "opening mailbox records pending 1h seller_temp_invoice on TODAY, decrements offline active count, and reconciles live chat sale")
-- 1 hour later, the temp invoice becomes a real "seller" mail: must reconcile without double-counting!
inboxMails[2] = { invoiceType = "seller", itemName = "Runecloth Bag", money = 95000, count = 1, daysLeft = 29.99 }
fire("MAIL_INBOX_UPDATE")
TakeInboxMoney(1)
TakeInboxMoney(1) -- double-click guard
TakeInboxMoney(2)
fire("MAIL_CLOSED")
mGren = ns.itemAhMetrics(15993, T)
mBag = ns.itemAhMetrics(14156, T)
check(mGren.sold == 1 and mGren.rev == 192000 and mGren.profit == 156000,
  "looting sale mail afterwards does not double-count already-seen mailbox sales")
check(mBag.sold == 1 and mBag.rev == 95000 and mBag.profit == 50000,
  "temp invoice turning into delivered seller mail and being looted counts exact sold/rev/profit once")
check(me.ahDays[dk].m == 287000 and me.ahDays[dk].n == 2 and (me.ahDays[dk].m - me.ahDays[dk].s) == 252000
  and me.ahDays[dk].tn == "Thorium Grenade" and me.ahDays[dk].tp == 156000,
  "overall daily ledger tracks exact spent (3g 50s), made (28g 70s), net profit (+25g 20s), and top contributor (Thorium Grenade +15g 60s)")

-- Both checked and unchecked profit rows display per-item AH metrics; Profit tracker button opens diverging + stacked callout chart!
cl.refresh()
check(rows["profit-15993"].detail.text:find("2 active", 1, true)
  and rows["profit-15993"].detail.text:find("1 sold", 1, true)
  and rows["profit-15993"].detail.text:find("+15g 60s", 1, true),
  "unchecked profit item displays today's active auctions, sold count, and gold profit")
check(rows["profit-14156"].detail.text:find("0 active", 1, true)
  and rows["profit-14156"].detail.text:find("1 sold", 1, true)
  and rows["profit-14156"].detail.text:find("+5g", 1, true),
  "checked profit item reflects offline sale active decrement (0 active, 1 sold, +5g profit)")
check(ui.profitTrackerBtn and ui.profitTrackerBtn.shown,
  "Profit tracker button sits above the profit checklist items")
ui.profitTrackerBtn:Click()
local cui = cl.chartUi()
check(cui.win and cui.win.shown and not cui.empty.shown
  and cui.summary.text:find("25g 20s", 1, true)
  and cui.summary.text:find("Top: Thorium Grenade (+15g 60s)", 1, true)
  and cui.cols[1].shown
  and cui.cols[1].barMade.shown and cui.cols[1].barSpent.shown
  and cui.cols[1].barProfit.shown and cui.cols[1].barTop.shown
  and cui.cols[1].calloutLine.shown and cui.cols[1].calloutLbl.shown
  and cui.cols[1].calloutLbl.text:find("Thorium Grenade", 1, true)
  and cui.cols[1].calloutLbl.text:find("+15g 60s", 1, true),
  "clicking Profit tracker opens diverging Revenue-up/Cost-down + stacked Top-item Profit chart with leader line callout")
cui.cols[1].scripts.OnEnter(cui.cols[1])
check(table.concat(GameTooltip.lines, "\n"):find("Net Profit:", 1, true)
  and table.concat(GameTooltip.lines, "\n"):find("25g 20s", 1, true)
  and table.concat(GameTooltip.lines, "\n"):find("Top contributor:|r Thorium Grenade (+15g 60s)", 1, true),
  "hovering a day column on the chart shows Revenue, Cost, Net Profit, and Top contributor breakdown")
ui.win.scripts.OnGamePadButtonDown(ui.win, "PAD2")
check(not cui.win.shown and ui.win.shown, "pressing B closes the profit chart first while keeping the checklist open")

-- Stale items (age > 3 days) are skipped automatically
aucAges[16040] = 5
ns.recalcProfits(false)
local hasArcane = false
for _, p in ipairs(me.profits or {}) do if p.itemId == 16040 then hasArcane = true end end
check(not hasArcane, "stale items not seen on the AH in >3 days are skipped")
aucAges[16040] = 0
WarlockSixtyDB.checks["profit-14156"] = nil -- keep fixture checks clean (3 core checks)
ns.recalcProfits(false)
rows["profit-15993"].ah:Click()
local grenMats = lists["JB: Craft Thorium Grenade"]
check(grenMats and #grenMats == 2 and grenMats[1] == exact("Thorium Bar", 3) and grenMats[2] == exact("Dense Blasting Powder", 3),
  "the refreshed #1 craft's AH list button immediately targets its new components with quantities")

-- ---------- embedded AH list button inside the profession window (below Auctionator's Profit: line) ----------
TradeSkillFrame = widget("TradeSkillFrame")
TradeSkillDetailScrollChildFrame = widget("TradeSkillDetailScrollChildFrame")
TradeSkillDetailScrollChildFrame.parent = TradeSkillFrame
local aucCraftBox = widget("AuctionatorCraftingInfoProfessionsFrame")
aucCraftBox.parent = TradeSkillDetailScrollChildFrame
local profitFS = widget()
profitFS.parent = aucCraftBox
profitFS:SetText("Craft cost: 4g 50s\nProfit: +5g 00s")
aucCraftBox.regions = { profitFS }
TradeSkillDetailScrollChildFrame.children = { aucCraftBox }
TradeSkillFrame.children = { TradeSkillDetailScrollChildFrame }
tradeProf = "Tailoring"
tradeSelected = 2 -- Runecloth Bag (3 components: Runecloth, Rugged Leather, Rune Thread)
lists = {}
timers = {}
fire("ADDON_LOADED", "Blizzard_TradeSkillUI")
fire("TRADE_SKILL_SHOW")
for _, fn in ipairs(timers) do fn() end
local tsBtn = ns.shopping.tsButton()
check(tsBtn and tsBtn.shown and tsBtn.anchor == profitFS and tsBtn:GetParent() == TradeSkillDetailScrollChildFrame,
  "profession window embeds AH list button anchored right below Auctionator's Profit: text")
tsBtn:Click()
local tsBag = lists["JB: Craft Runecloth Bag"]
check(tsBag and #tsBag == 3 and tsBag[1] == exact("Runecloth", 20) and tsBag[2] == exact("Rugged Leather", 2) and tsBag[3] == exact("Rune Thread", 1),
  "clicking profession AH list adds ALL components with required quantities to Auctionator")
tsBtn.scripts.OnEnter(tsBtn)
check(table.concat(GameTooltip.lines, "\n"):find("Runecloth x20", 1, true) and table.concat(GameTooltip.lines, "\n"):find("Rune Thread x1", 1, true),
  "profession AH list tooltip lists all components with quantities")
-- Switching recipe via TradeSkillFrame_SetSelection updates the button to the new craft
tradeProf = "Engineering"
timers = {}
TradeSkillFrame_SetSelection(1) -- Thorium Grenade
for _, fn in ipairs(timers) do fn() end
tsBtn:Click()
local tsGren = lists["JB: Craft Thorium Grenade"]
check(tsBtn.shown and tsGren and #tsGren == 2 and tsGren[1] == exact("Thorium Bar", 3) and tsGren[2] == exact("Dense Blasting Powder", 3),
  "switching recipe in the profession window updates the embedded AH list button automatically")
-- Selecting no recipe / a header hides the button
tradeProf = "Tailoring"
TradeSkillFrame_SetSelection(0)
check(not tsBtn.shown, "embedded AH list button hides when a recipe has no reagents or a header is selected")
TradeSkillFrame, TradeSkillDetailScrollChildFrame = nil, nil

-- ---------- modern WoW 1.60.1 C_TradeSkillUI + ProfessionsFrame (with Classic GetTradeSkill* absent!) ----------
local savedClassicTS = { GetTradeSkillLine, GetNumTradeSkills, GetTradeSkillInfo, GetTradeSkillItemLink, GetTradeSkillNumMade, GetTradeSkillNumReagents, GetTradeSkillReagentInfo, GetTradeSkillReagentItemLink, GetTradeSkillSelectionIndex }
GetTradeSkillLine, GetNumTradeSkills, GetTradeSkillInfo, GetTradeSkillItemLink, GetTradeSkillNumMade, GetTradeSkillNumReagents, GetTradeSkillReagentInfo, GetTradeSkillReagentItemLink, GetTradeSkillSelectionIndex = nil, nil, nil, nil, nil, nil, nil, nil, nil
me.recipes, me.profits = nil, nil
local modernProfName = "Classic Tailoring"
local modernRecipes = {
  ["Classic Tailoring"] = {
    { id = 18445, name = "Runecloth Bag", learned = true, outId = 14156, min = 1, max = 1,
      slots = {
        { required = true, reagentType = 1, quantityRequired = 20, reagents = { { itemID = 14047 } } },
        { required = true, reagentType = 1, quantityRequired = 2,  reagents = { { itemID = 8170 } } },
        { required = true, reagentType = 1, quantityRequired = 1,  reagents = { { itemID = 14341 } } },
        { required = false, reagentType = 0, quantityRequired = 1, reagents = { { itemID = 2589 } } }, -- optional: skipped
      } },
    { id = 18449, name = "Unlearned Pattern", learned = false, outId = 13867, min = 1, max = 1,
      slots = { { required = true, reagentType = 1, quantityRequired = 1, reagents = { { itemID = 14047 } } } } },
  },
  ["Classic Engineering"] = {
    { id = 19790, name = "Thorium Grenade", learned = true, outId = 15993, min = 1, max = 1,
      slots = {
        { required = true, reagentType = 1, quantityRequired = 3, reagents = { { itemID = 12359 } } },
        { required = true, reagentType = 1, quantityRequired = 3, reagents = { { itemID = 15992 } } },
      } },
    { id = 19825, name = "Arcane Bomb", learned = true, outId = 16040, min = 3, max = 3,
      slots = {
        { required = true, reagentType = 1, quantityRequired = 1, reagents = { { itemID = 12360 } } },
        { required = true, reagentType = 1, quantityRequired = 3, reagents = { { itemID = 12359 } } },
      } },
  },
}
local function modernById(rid)
  for _, arr in pairs(modernRecipes) do
    for _, r in ipairs(arr) do if r.id == rid then return r end end
  end
end
C_TradeSkillUI = {
  GetBaseProfessionInfo = function() return { professionName = modernProfName } end,
  GetAllRecipeIDs = function()
    local ids = {}
    for _, r in ipairs(modernRecipes[modernProfName] or {}) do ids[#ids + 1] = r.id end
    return ids
  end,
  GetRecipeInfo = function(rid)
    local r = modernById(rid)
    if r then return { recipeID = r.id, name = r.name, learned = r.learned } end
  end,
  GetRecipeSchematic = function(rid)
    local r = modernById(rid)
    if r then return { recipeID = r.id, name = r.name, outputItemID = r.outId, quantityMin = r.min, quantityMax = r.max, reagentSlotSchematics = r.slots } end
  end,
}
ProfessionsFrame = widget("ProfessionsFrame")
ProfessionsFrame.CraftingPage = widget("ProfessionsCraftingPage")
ProfessionsFrame.CraftingPage.parent = ProfessionsFrame
local schemForm = widget("ProfessionsSchematicForm")
schemForm.parent = ProfessionsFrame.CraftingPage
ProfessionsFrame.CraftingPage.SchematicForm = schemForm
local profAucBox = widget("AuctionatorCraftingInfoProfessionsFrame")
profAucBox.parent = schemForm
local profProfitFS = widget()
profProfitFS.parent = profAucBox
profProfitFS:SetText("Craft: 4g 50s\nProfit: +5g 00s")
profAucBox.regions = { profProfitFS }
schemForm.children = { profAucBox }
ProfessionsFrame.CraftingPage.children = { schemForm }
local activeModernRecipe = { recipeID = 18445, name = "Runecloth Bag" }
function schemForm:GetRecipeInfo() return activeModernRecipe end
function schemForm:Init(info) activeModernRecipe = info end

fire("ADDON_LOADED", "Blizzard_Professions")
modernProfName = "Classic Tailoring"
fire("TRADE_SKILL_DATA_SOURCE_READY")
modernProfName = "Classic Engineering"
fire("TRADE_SKILL_DATA_SOURCE_CHANGED")
check(type(me.recipes) == "table" and type(me.recipes.T) == "string" and type(me.recipes.E) == "string" and #me.recipes.T < 100,
  "modern C_TradeSkillUI caches learned Tailoring & Engineering recipes in compact string form (staying well under 60KB)")
check(me.profits == nil, "modern profession window does not trigger craft profit scan before a Full Scan")
ns.recalcProfits(false)
check(me.profits and #me.profits == 3 and me.profits[1].name == "Thorium Grenade" and me.profits[2].name == "Runecloth Bag" and me.profits[3].name == "Arcane Bomb",
  "modern C_TradeSkillUI computes top-3 profitable crafts without Classic GetTradeSkill* globals")
lists = {}
timers = {}
schemForm:Init({ recipeID = 18445, name = "Runecloth Bag" })
for _, fn in ipairs(timers) do fn() end
local pBtn = ns.shopping.profButton()
check(pBtn and pBtn.shown and pBtn.anchor == profProfitFS and pBtn:GetParent() == schemForm,
  "modern ProfessionsFrame embeds AH list button directly below Auctionator's Profit: line")
pBtn:Click()
local modBag = lists["JB: Craft Runecloth Bag"]
check(modBag and #modBag == 3 and modBag[1] == exact("Runecloth", 20) and modBag[2] == exact("Rugged Leather", 2) and modBag[3] == exact("Rune Thread", 1),
  "clicking ProfessionsFrame AH list adds all required craft components with quantities (skipping optional slots)")
schemForm:Init({ recipeID = 19790, name = "Thorium Grenade" })
pBtn:Click()
local modGren = lists["JB: Craft Thorium Grenade"]
check(modGren and #modGren == 2 and modGren[1] == exact("Thorium Bar", 3) and modGren[2] == exact("Dense Blasting Powder", 3),
  "switching recipe in ProfessionsFrame updates the embedded AH list button automatically")

C_TradeSkillUI, ProfessionsFrame = nil, nil
GetTradeSkillLine, GetNumTradeSkills, GetTradeSkillInfo, GetTradeSkillItemLink, GetTradeSkillNumMade, GetTradeSkillNumReagents, GetTradeSkillReagentInfo, GetTradeSkillReagentItemLink, GetTradeSkillSelectionIndex = unpack(savedClassicTS)

-- Keep fixture clean of temporary test recipes/profits if needed (leave profits so web model tests can inspect it too!)
me.recipes = nil
Auctionator = nil

-- ---------- raid buffs bar ----------
local rbMod = ns.raidBuffs
local rbUi = rbMod.ui()
check(rbUi.bar and rbUi.bar.shown and #rbUi.buttons == 9 and rbUi.raidBtn, "the raid buffs bar shows on login with all 8 buff boxes, the Healthstones box and the raid-buffs summary")
do
  local b = rbUi.buttons[9]
  local function top(f) return f.at[3] end
  local y, above, below = top(b), top(rbUi.buttons[8]), top(rbUi.raidBtn)
  check(b.shown and b.slot.id == "stones" and rbUi.buttons[8].slot.id == "soulstone" and above > y and y > below, "the Healthstones box is there outside a raid, between the soulstone and the raid buffs")
end
do -- left and right click do the same thing on every box, on the same half of the click (here "cast on key down" is on)
  local both = true
  for _, b in ipairs(rbUi.buttons) do
    local c = table.concat(b.clicks or {}, ",")
    if c ~= "LeftButtonDown,RightButtonDown" or b.attrs["shift-type1"] ~= "none" or b.attrs["shift-type2"] ~= "none"
      or b.attrs.type ~= "macro" or b.attrs.type1 or b.attrs.type2 or b.attrs.macrotext1 or b.attrs.macrotext2 then both = false end
  end
  local r = table.concat(rbUi.raidBtn.clicks or {}, ",")
  check(both and r:find("LeftButtonUp", 1, true) and r:find("RightButtonUp", 1, true),
    "every buff box and the raid-buffs summary answer right click the same as left click")
end
local byId = {}
for _, b in ipairs(rbUi.buttons) do byId[b.slot.id] = b end
check(byId.flask.count.text == "2" and byId.flask.attrs.macrotext == "/use item:13512" and not byId.flask.glow.shown,
  "Flask of Supreme Power shows bag count, clicks to drink, and does not glow solo/party")
do -- three elixirs and a wild card in one box, with a row of their own
  local b, row = byId.elixir, rbMod.ui().elixirs
  local function red(f) return f.borders[1].color[1] > 0.9 and f.borders[1].color[2] < 0.4 end
  local function yellow(f) return f.borders[1].color[1] > 0.9 and f.borders[1].color[2] > 0.7 end
  local function green(f) return f.borders[1].color[2] > 0.8 and f.borders[1].color[1] < 0.4 end
  local function on(...) auras = { ... }; rbMod.refresh() end
  local was = auras
  check(b.timer.text == "0/4" and red(b) and not b.glow.shown and b.attrs.macrotext == "/use item:9264", "none of the elixirs: 0/4, red, no glow solo, and a click drinks the one in your bags: " .. b.timer.text)
  check(#row.boxes == 4 and row.boxes[1].attrs.macrotext == "/use item:9264" and row.boxes[2].attrs.macrotext == "/use item:13454" and row.boxes[3].attrs.macrotext == "/use item:250329", "the row has a box to drink each")
  check(row.boxes[1].count.text == "3" and row.boxes[2].count.text == "0" and red(row.boxes[1]), "...with how many are in your bags, red while it's missing")
  check(not row.fly.shown and b.attrs._onenter:find("fly:Show()", 1, true) and refs[b] and refs[b].fly == row.fly, "the row is closed until you hover: WoW's own hover code opens it")
  check(row.fly.at[1] == "LEFT" and row.fly.at[2] == b and row.fly.at[3] == "RIGHT", "...to the right of the box")
  on({ name = "Shadow Power", dur = 1800, exp = T + 1500 })
  check(b.timer.text == "1/4" and red(b) and b.count.text == "25m" and green(row.boxes[1]) and row.boxes[1].timer.text == "25m" and b.attrs.macrotext == "", "one on: 1/4, still red (three missing, as on the raid-buffs box), its time in the corner; nothing else in the bags, so a click does nothing: " .. b.timer.text .. " " .. b.count.text)
  bags[13454], bags[250329] = 2, 1; fire("BAG_UPDATE_DELAYED"); settle(); rbMod.refresh()
  check(b.attrs.macrotext == "/use item:13454" and row.boxes[2].count.text == "2" and row.boxes[3].count.text == "1", "a click drinks the first one missing: " .. b.attrs.macrotext)
  on({ name = "Shadow Power", dur = 1800, exp = T + 1500 }, { name = "Greater Arcane Elixir", dur = 3600, exp = T + 3000 })
  check(b.timer.text == "2/4" and yellow(b) and b.attrs.macrotext == "/use item:250329", "two on: 2/4, yellow")
  on({ name = "Shadow Power", dur = 1800, exp = T + 1500 }, { name = "Arcane Elixir", dur = 1800, exp = T + 3000 })
  check(b.timer.text == "1/4", "a plain Arcane Elixir isn't the Greater one")
  local three = { { name = "Shadow Power", dur = 1800, exp = T + 1500 }, { name = "Greater Arcane Elixir", dur = 3600, exp = T + 3000 }, { name = "Elixir of the Phalanx", dur = 1800, exp = T + 1700 }, { name = "Elixir of the Mongoose", dur = 3600, exp = T + 3400 } }
  on(unpack(three))
  check(b.timer.text == "4/4" and green(b) and b.count.text == "25m" and b.attrs.macrotext == "", "all four: 4/4, green, and a click wastes none")
  three[1].exp = T + 200; on(unpack(three))
  check(green(b) and yellow(row.boxes[1]) and b.attrs.macrotext == "/use item:9264", "one running out: a click drinks it again")
  -- a fight hides buffs: what was on stays on, until its time is up
  three[1].exp = T + 1500; on(unpack(three))
  local combat = InCombatLockdown; InCombatLockdown = function() return true end
  on(); check(b.timer.text == "4/4", "in a fight, with the buffs hidden, they stay counted")
  T = T + 1600; rbMod.refresh(); check(b.timer.text == "3/4", "...until their time is up: " .. b.timer.text); T = T - 1600
  InCombatLockdown = combat; on(); check(b.timer.text == "0/4", "out of the fight it's looked at again")
  -- the spell an elixir casts is asked from WoW, so a buff by another name is known by its number
  local item = GetItemSpell
  GetItemSpell = function(id) if id == 250329 then return "Drink", 1300001 end return item(id) end
  on({ name = "Bulwark", spellId = 1300001, dur = 1800, exp = T + 900 })
  check(b.timer.text == "1/4" and green(row.boxes[3]) and WarlockSixtyDB.diag.elixirs:find("Phalanx: on (Bulwark), spell 1300001", 1, true), "a buff by another name counts by its number: " .. WarlockSixtyDB.diag.elixirs)
  GetItemSpell = item
  -- the row left open by a quick pass of the cursor closes, and stays while you're on it
  local function over(f, v) f.IsMouseOver = function() return v end end
  row.fly:Show(); over(row.fly, true); over(b, false)
  for _ = 1, 5 do rbMod.ui().bar.scripts.OnUpdate(rbMod.ui().bar, 1) end; check(row.fly.shown, "the row stays while you're on it")
  over(row.fly, false); for _ = 1, 3 do rbMod.ui().bar.scripts.OnUpdate(rbMod.ui().bar, 1) end; check(not row.fly.shown, "...and doesn't stay open without the cursor")
  -- at the right edge of the screen it opens to the left
  b.GetRight, UIParent.GetRight = function() return 1200 end, function() return 1229 end; rbMod.refresh()
  check(row.fly.at[1] == "RIGHT" and row.fly.at[3] == "LEFT", "at the right edge of the screen the row opens to the left")
  b.GetRight, UIParent.GetRight = nil, nil; rbMod.refresh(); check(row.fly.at[1] == "LEFT", "...and back")
  row.boxes[2].scripts.OnEnter(row.boxes[2])
  bags[13454], bags[250329] = nil, nil; fire("BAG_UPDATE_DELAYED"); settle()
  auras = was; rbMod.refresh()
  check(b.timer.text == "0/4" and b.attrs.macrotext == "/use item:9264", "back to none")

  -- the wild card: any of the five with +2% crit
  local raid, W4 = rbUi.raidBtn, row.boxes[4]
  local function raidLine(name)
    for _, e in ipairs(rbMod.ui().raidState.list) do if e.name == name then return e end end
  end
  for name, gives in pairs({ ["Elixir of the Owl"] = "Arcane Intellect", ["Elixir of Sages"] = "Divine Spirit", ["Elixir of the Whale"] = "Divine Spirit",
    ["Elixir of the Mongoose"] = false, ["Elixir of the Grizzly"] = false }) do
    on({ name = name, dur = 3600, exp = T + 3000 })
    check(b.timer.text == "1/4" and green(W4) and W4.timer.text == "50m", name .. " fills the crit place")
    check(raid.value.text == (gives and "1/6" or "0/6"), "..." .. (gives and "and counts as " .. gives or "and as no raid buff") .. ": " .. raid.value.text)
    if gives then check(raidLine(gives).have and raidLine(gives).matched == name and raidLine(gives).exp == T + 3000, "...by its own name and time") end
  end
  on({ name = "Elixir of the Sages", dur = 3600, exp = T + 3000 })
  check(b.timer.text == "0/4" and raid.value.text == "0/6", "the old Elixir of the Sages has no crit: it doesn't count")
  on({ name = "Elixir of the Owl", dur = 3600, exp = T + 3000 }, { name = "Arcane Brilliance", dur = 3600, exp = T + 2000 })
  check(raid.value.text == "1/6" and raidLine("Arcane Intellect").matched == "Arcane Brilliance", "with the raid buff itself on, that's the one shown, counted once")
  on({ name = "Elixir of the Owl", dur = 3600, exp = T + 3000 }, { name = "Elixir of the Whale", dur = 3600, exp = T + 2000 })
  check(b.timer.text == "1/4" and raid.value.text == "2/6", "two crit elixirs: one place, but both stats count: " .. b.timer.text .. " " .. raid.value.text)
  InCombatLockdown = function() return true end
  on(); check(b.timer.text == "1/4" and raid.value.text == "2/6", "hidden in a fight, they stay")
  T = T + 2500; rbMod.refresh(); check(b.timer.text == "1/4" and raid.value.text == "1/6", "...each until its own time is up: " .. raid.value.text); T = T - 2500
  InCombatLockdown = combat; on(); check(b.timer.text == "0/4" and raid.value.text == "0/6", "and go when they're gone")
  -- its box drinks whichever you have, changed only out of a fight
  bags[13452] = 2; fire("BAG_UPDATE_DELAYED"); settle(); rbMod.refresh()
  check(W4.attrs.macrotext == "/use item:13452" and W4.count.text == "2", "its box drinks the one in your bags: " .. W4.attrs.macrotext)
  InCombatLockdown = function() return true end
  bags[250338] = 1; fire("BAG_UPDATE_DELAYED"); settle(); rbMod.refresh()
  check(W4.attrs.macrotext == "/use item:13452" and W4.count.text == "3", "in a fight the click stays as it was")
  InCombatLockdown = combat; fire("PLAYER_REGEN_ENABLED"); settle()
  check(W4.attrs.macrotext == "/use item:250338", "...and after it changes to one that can stand in for a raid buff: " .. W4.attrs.macrotext)
  W4.scripts.OnEnter(W4); bags[13452], bags[250338] = nil, nil; fire("BAG_UPDATE_DELAYED"); settle(); rbMod.refresh(); W4.scripts.OnEnter(W4)
  auras = was; rbMod.refresh()
end
check(byId.sacrifice.attrs.macrotext == "/cast Demonic Sacrifice" and byId.sacrifice.glow.shown,
  "Demonic Sacrifice clicks to cast and glows while missing even solo")
check(byId.armor.attrs.macrotext == "/cast Demon Armor" and byId.armor.glow.shown,
  "Demon Armor clicks to cast and glows while missing even solo")
do -- the rank you know is cast by its number, and what WoW answers to a click is kept
  check(byId.armor.attrs.type == "macro", "knowing none of its ranks by number, Demon Armor is cast by name")
  local real, b, red = IsPlayerSpell, byId.armor, {}
  for i, e in ipairs(WarlockSixtyDB.diag.redErrs or {}) do red[i] = e end
  IsPlayerSpell = function(id) return id == 11734 or id == 11733 or id == 706 end
  rbMod.refresh()
  check(b.attrs.type == "spell" and b.attrs.spell == 11734 and byId.sacrifice.attrs.type == "macro", "Demon Armor casts the best rank you know, by its number")
  b.scripts.PreClick(b, "LeftButton", true)
  fire("UNIT_SPELLCAST_SENT", "player", "", "Cast-1", 11734); fire("UNIT_SPELLCAST_FAILED", "player", "Cast-1", 11734); fire("UI_ERROR_MESSAGE", 50, "Not enough mana")
  local l = WarlockSixtyDB.diag.buffClicks; local e = l[#l]
  check(e.box == "armor" and e.cast == "11734" and e.set == "spell" and table.concat(e.said, "|") == "SENT 11734|FAILED 11734|UI_ERROR_MESSAGE Not enough mana", "a click on it is kept with WoW's answer: " .. table.concat(e.said, "|"))
  for _, f in ipairs(frames) do if f.events.UNIT_SPELLCAST_FAILED_QUIET and f.scripts.OnUpdate then f.scripts.OnUpdate(f, 2) end end
  fire("UI_ERROR_MESSAGE", 50, "Later"); check(#e.said == 3, "...for a second, no longer")
  for _ = 1, 15 do byId.sacrifice.scripts.PreClick(byId.sacrifice, "LeftButton", true) end
  check(#l == 12, "the last 12 clicks are kept")
  for _, f in ipairs(frames) do if f.events.UNIT_SPELLCAST_FAILED_QUIET and f.scripts.OnUpdate then f.scripts.OnUpdate(f, 2) end end
  IsPlayerSpell, WarlockSixtyDB.diag.buffClicks, WarlockSixtyDB.diag.redErrs = real, nil, red
  rbMod.refresh(); check(b.attrs.type == "macro" and b.attrs.spell == nil, "...and back to the name")
end
check(byId.spellstone.count.text == "1" and byId.spellstone.attrs.macrotext == "/use item:13603\n/use 16\n/click StaticPopup1Button1" and byId.spellstone.glow.shown,
  "Major Spellstone uses item ID, applies to main hand with replace-confirm, and glows while missing")
-- Forever can give the stone an item ID that isn't in the list: found by name in the bags, it is
-- applied like Wizard Oil (by its own ID); with none in the bags the click creates one.
do
  local had = bags[13603]
  bags[13603] = nil
  bagSlotNames[260013] = "Major Spellstone"
  bagSlots[#bagSlots + 1] = 260013
  bags[260013] = 1
  T = T + 5; fire("BAG_UPDATE_DELAYED"); for _, fn in ipairs(timers) do fn() end; timers = {}
  check(byId.spellstone.count.text == "1"
    and byId.spellstone.attrs.macrotext == "/use item:260013\n/use 16\n/click StaticPopup1Button1",
    "a spellstone with an unlisted item ID is found by name in the bags and applied to the main hand like Wizard Oil")
  check(WarlockSixtyDB.diag.spellstone == "Major Spellstone (item 260013) x1: click applies it",
    "...and Diagnostics notes which stone the button found")
  table.remove(bagSlots); bags[260013] = nil
  T = T + 5; fire("BAG_UPDATE_DELAYED"); for _, fn in ipairs(timers) do fn() end; timers = {}
  check(byId.spellstone.attrs.macrotext == "/cast Create Spellstone" and byId.spellstone.count.text == "0"
    and WarlockSixtyDB.diag.spellstone == "none in bags: click casts Create Spellstone",
    "with no spellstone in the bags, the click creates one")
  bags[13603] = had
  T = T + 5; fire("BAG_UPDATE_DELAYED"); for _, fn in ipairs(timers) do fn() end; timers = {}
  check(byId.spellstone.attrs.macrotext == "/use item:13603\n/use 16\n/click StaticPopup1Button1", "...and a listed stone is used by its ID again")
end
check(byId.oil.count.text == "10" and byId.oil.attrs.macrotext == "/use item:20749\n/use 16\n/click StaticPopup1Button1" and byId.oil.glow.shown,
  "Wizard Oil shows total charges across bottles (10) and uses item ID + /use 16 + StaticPopup1Button1")
-- If targeting cursor stays active after clicking Wizard Oil, Character panel opens as fallback
targetingFlag = false
charOpened = nil
byId.oil.scripts.PostClick(byId.oil, "LeftButton", true)
check(charOpened == nil, "when Wizard Oil applies directly, Character panel stays closed")
targetingFlag = true
byId.oil.scripts.PostClick(byId.oil, "LeftButton", true)
check(charOpened == "PaperDollFrame" and CharacterFrame.shown,
  "if Wizard Oil leaves a targeting cursor, Character panel opens so the weapon can be clicked right away")
targetingFlag = false
CharacterFrame:Hide()
-- Food: any bag food whose tooltip gives a caster Well Fed stat (Forever's wording), best first
do
  local function fed(gain) return "Use: Restores 290 health over 30 sec. Must remain seated while eating. If you spend at least 10 sec eating, you will become well fed and gain " .. gain .. " for 15 min. Additionally, experience gained from kills is increased by 5%." end
  local foods = { -- [id] = { name, required level, tooltip line }
    [6887] = { "Spotted Yellowtail", 35, fed("22 Spell Damage") },
    [13931] = { "Nightfin Soup", 35, fed("22 Spell Damage") },
    [13933] = { "Lobster Stew", 45, fed("28 Spell Damage") },
    [13935] = { "Baked Salmon", 45, fed("28 Spell Damage") },
    [18254] = { "Runn Tum Tuber Surprise", 35, fed("15 Intellect") },
    [900011] = { "Test Turtle Stew", 45, fed("20 Stamina") },
    [900012] = { "Test Strength Steak", 45, fed("20 Strength") },
    [900013] = { "Test Feast", 61, fed("99 Spell Damage") },
    [8952] = { "Roasted Quail", 45, "Use: Restores 448 health over 30 sec. Must remain seated while eating." },
  }
  local loading = {}
  local realInfo, realSlots, realCounts = GetItemInfo, {}, {}
  for k, v in pairs(bagSlots) do realSlots[k] = v end
  GetItemInfoInstant = function(id) if foods[id] then return id, "", "", "", 1, 0, 5 end end
  GetItemInfo = function(id) local f = foods[id]; if f then return f[1], "", 1, 45, f[2] end return realInfo(id) end
  C_TooltipInfo = { GetItemByID = function(id)
    local f = foods[id]
    if f then return { lines = { { leftText = f[1] }, { leftText = not loading[id] and f[3] or "" } } } end
  end }
  for id in pairs(foods) do realCounts[id] = bags[id] or false end
  local function carry(list) -- { { id, count }, ... } on top of what the backpack had
    for id in pairs(foods) do bags[id] = nil end
    for k in pairs(bagSlots) do bagSlots[k] = realSlots[k] end
    for _, f in ipairs(list) do bagSlots[#bagSlots + 1] = f[1]; bags[f[1]] = f[2] end
    fire("BAG_UPDATE_DELAYED"); settle()
  end
  local function eats(id, n) return byId.food.attrs.macrotext == "/use item:" .. id and byId.food.count.text == tostring(n) end

  carry({ { 6887, 5 } })
  check(eats(6887, 5) and byId.food.icon.texture == "Interface\\Icons\\Spell_Misc_Food" and byId.food.glow.shown,
    "Food uses the Swiss cheese Well Fed icon, counts Spotted Yellowtail (5), and clicks to eat it")
  carry({ { 13931, 7 } })
  check(eats(13931, 7) and byId.food.glow.shown, "Food finds Nightfin Soup in the bags with no Spotted Yellowtail")
  carry({ { 6887, 5 }, { 18254, 9 }, { 13935, 3 }, { 900011, 4 }, { 900013, 1 }, { 8952, 20 } })
  check(eats(13935, 3), "the most Spell Damage wins (Baked Salmon), skipping food above your level")
  byId.food.scripts.OnEnter(byId.food)
  check(table.concat(GameTooltip.lines, "\n"):find("Best food: Baked Salmon (+28 spell damage)", 1, true), "the Food tooltip says which food and why")
  check(WarlockSixtyDB.diag.food == "Baked Salmon (item 13935) +28 spell damage x3; other food: Roasted Quail",
    "Diagnostics name the food picked and the food that doesn't count")
  carry({ { 13935, 3 }, { 13933, 2 } })
  check(eats(13933, 2), "equal foods: always the same one")
  carry({ { 900011, 4 }, { 18254, 9 } })
  check(eats(18254, 9), "with no Spell Damage food it picks Intellect")
  carry({ { 900011, 4 }, { 900012, 6 } })
  check(eats(900011, 4), "then Stamina, never Strength")
  carry({ { 900012, 6 }, { 8952, 20 } })
  check(byId.food.attrs.macrotext == "" and byId.food.count.text == "0" and byId.food.glow.shown, "plain and Strength food don't count: 0, still glowing as missing")
  byId.food.scripts.OnEnter(byId.food)
  check(table.concat(GameTooltip.lines, "\n"):find("It picks the most Spell Damage, then Intellect, then Stamina, then Spirit.", 1, true),
    "...and its tooltip says what it looks for")
  -- a tooltip the game is still loading isn't remembered as "no stats"
  foods[900014] = { "Test Late Salmon", 45, fed("28 Spell Damage") }
  loading[900014] = true
  carry({ { 900014, 2 } })
  check(byId.food.count.text == "0", "a food whose tooltip hasn't loaded isn't picked yet")
  loading[900014] = nil
  fire("UNIT_AURA", "player"); settle()
  check(eats(900014, 2), "...and is found on the next refresh, with no bag change or /reload")
  carry({ { 6887, 5 } })
  for k in pairs(bagSlots) do bagSlots[k] = realSlots[k] end
  bags[900014] = nil
  for id, n in pairs(realCounts) do bags[id] = n or nil end
  GetItemInfo, GetItemInfoInstant, C_TooltipInfo = realInfo, nil, nil
end
check(byId.soulstone.count.text == "1" and byId.soulstone.attrs.macrotext == "/use item:16896" and byId.soulstone.glow.shown,
  "Soulstone shows bag count, clicks to cast on target, and glows while ready")
-- Casting Soulstone records target + 30m cooldown and stops glowing
fire("UNIT_SPELLCAST_SUCCEEDED", "player", "guid", 20765)
check(not byId.soulstone.glow.shown and byId.soulstone.timer.text == "30m",
  "casting Soulstone starts 30m cooldown countdown and clears glow")
-- A fresher 30m Soulstone Resurrection buff beats an older 20m-remaining saved ssCast
WarlockSixtyDB.opt.ssCast = { at = GetServerTime() - 600, dur = 1800, target = "Healer" }
auras = { { name = "Soulstone Resurrection", dur = 1800, exp = T + 1800 } }
fire("UNIT_AURA", "player"); settle()
check(byId.soulstone.timer.text == "30m",
  "a fresher 30m Soulstone buff is not masked down to 20m by an older saved ssCast")
auras = {}
WarlockSixtyDB.opt.ssCast = { at = GetServerTime(), dur = 1800, target = "Healer" }
fire("UNIT_AURA", "player"); settle()
byId.soulstone.scripts.OnEnter(byId.soulstone)
check(table.concat(GameTooltip.lines, "\n"):find("Soulstone cast on Healer", 1, true),
  "Soulstone tooltip shows who it was cast on and remaining cooldown")
WarlockSixtyDB.opt.ssCast = nil -- keep fixture clean
-- Joining a raid makes missing Flask and Elixir start glowing
inRaidFlag = true
fire("GROUP_ROSTER_UPDATE"); settle()
check(byId.flask.glow.shown and byId.elixir.glow.shown,
  "Flask and Elixir start glowing once in a raid group")
-- 0/6 raid buffs -> red
check(rbUi.raidBtn.value.text == "0/6" and rbUi.raidBtn.value.textColor[1] > 0.8 and rbUi.raidBtn.value.textColor[2] < 0.5,
  "raid group buffs box shows 0/6 in red when all are missing")

-- activate personal buffs + 4/6 raid group buffs (using variant names like Arcane Brilliance & Gift of the Wild)
auras = {
  { name = "Flask of Supreme Power", dur = 7200, exp = T + 6300 },
  { name = "Touch of Shadow", dur = 1800, exp = T + 1500 },
  { name = "Demon Armor", dur = 1800, exp = T + 1200 },
  { name = "Well Fed", dur = 1800, exp = T + 900 },
  { name = "Arcane Brilliance", dur = 3600, exp = T + 2800 },
  { name = "Prayer of Fortitude", dur = 3600, exp = T + 2800 },
  { name = "Gift of the Wild", dur = 3600, exp = T + 2800 },
  { name = "Greater Blessing of Kings", dur = 1800, exp = T + 1400 },
}
weaponEnchant = { true, 1500000, 1, 2628, false, 0, 0, 0 } -- 25m Brilliant Wizard Oil on main hand
fire("UNIT_AURA", "player"); settle()
check(not byId.flask.glow.shown and byId.flask.timer.text == "1h45" and byId.flask.cd.cdDur == 7200,
  "active Flask stops glowing and shows countdown + radial cooldown sweep")
check(not byId.sacrifice.glow.shown and byId.sacrifice.timer.text == "25m",
  "Touch of Shadow satisfies Demonic Sacrifice and shows countdown")
check(not byId.armor.glow.shown and byId.armor.timer.text == "20m",
  "active Demon Armor stops glowing and shows countdown")
check(not byId.oil.glow.shown and byId.oil.timer.text == "25m",
  "active main-hand Wizard Oil stops glowing and shows countdown")

-- Wizard Oil and a spellstone share the main hand. With one enchant on it exactly one box shows the
-- main-hand timer, also when the game's tooltip doesn't name the enchant.
do
  local tip = {} -- the main-hand tooltip's lines
  W.SetInventoryItem = function(self)
    self.nlines = #tip
    for i, t in ipairs(tip) do widget(self.name .. "TextLeft" .. i).text = t end
  end
  W.NumLines = function(self) return self.nlines or 0 end
  local rbs = rbUi.state
  local function mh(id, mins, lines)
    weaponEnchant = { id ~= nil, (mins or 0) * 60000, 0, id or 0, false, 0, 0, 0 }
    tip = lines or {}
  end
  local function owner() return (rbs.oil.active and "oil" or "") .. (rbs.spellstone.active and "spellstone" or "") end
  check(owner() == "oil" and WarlockSixtyDB.diag.mainhand == "enchant 2628: Wizard Oil box (classic oil ID)",
    "a classic Wizard Oil enchant belongs to the Wizard Oil box only")

  -- Applying the spellstone over the oil: the tooltip doesn't name it, but the Spellstone box was clicked
  byId.spellstone.scripts.PreClick(byId.spellstone, "LeftButton")
  mh(9001, 60)
  fire("UNIT_INVENTORY_CHANGED", "player"); settle()
  check(owner() == "spellstone" and byId.oil.timer.text ~= "1h00" and byId.spellstone.cd.cdDur == 3600
    and WarlockSixtyDB.diag.mainhand == "enchant 9001: Spellstone box (box clicked)"
    and WarlockSixtyDB.opt.mhIds[9001] == "spellstone",
    "a spellstone applied over Wizard Oil moves the timer to the Spellstone box, not both")

  byId.oil.scripts.PreClick(byId.oil, "LeftButton")
  mh(2628, 30)
  fire("UNIT_INVENTORY_CHANGED", "player"); settle()
  check(owner() == "oil", "Wizard Oil applied over the spellstone moves the timer back to the oil box")

  mh(9001, 60)
  fire("UNIT_INVENTORY_CHANGED", "player"); settle()
  check(owner() == "spellstone" and WarlockSixtyDB.diag.mainhand == "enchant 9001: Spellstone box (remembered)",
    "a spellstone applied from the bags (no box click) is recognized by its remembered enchant ID")

  -- The tooltip names it: that wins, and a refresh without an inventory event still reads it fresh
  mh(7777, 25, { "Brilliant Wizard Oil (25 min)" })
  fire("UNIT_AURA", "player"); settle()
  check(owner() == "oil", "an oil the tooltip names belongs to the oil box")
  mh(7778, 60, { "Arcanite Reaper", "Spellstone (60 min)" })
  fire("UNIT_AURA", "player"); settle()
  check(owner() == "spellstone" and WarlockSixtyDB.diag.mainhand == 'enchant 7778 "spellstone": Spellstone box (tooltip)',
    "a new enchant re-reads the tooltip at once instead of using the cached text")

  mh(nil)
  fire("UNIT_INVENTORY_CHANGED", "player"); settle()
  check(owner() == "", "with no main-hand enchant neither box shows a timer")

  -- Forever's weapons hold both at once: an imbue (the spellstone) and a temporary enchant (the oil). The old call
  -- says only the imbue, so the oil box said "missing" with the oil on (the owner's report of 2026-12-27).
  ;(function()
  local both, keepItem = {}, C_Item
  local oilText = function() return "Brilliant Wizard Oil (28 min)" end
  C_Item = setmetatable({ GetWeaponEnchantInfo = function(slot) return slot == 0 and both or {} end }, { __index = keepItem })
  local function on(list, lines) -- { id, minutes, type }
    both = {}
    for _, e in ipairs(list) do both[#both + 1] = { hasEnchant = true, enchantType = e[3], timeLeft = e[2] * 60000, charges = 0, enchantID = e[1], enchantIconID = 1 } end
    local top = list[1] or {}
    mh(top[1], top[2], lines)
    fire("WEAPON_ENCHANT_CHANGED"); settle()
  end
  on({ { 8061, 58, 3 }, { 8100, 28, 2 } }, { "Staff", "Spellstone 3 (58 min)", oilText() })
  check(rbs.oil.active and rbs.spellstone.active and not byId.oil.glow.shown and byId.oil.timer.text == "28m" and byId.spellstone.timer.text == "58m",
    "a spellstone and wizard oil on one weapon: both boxes show their own time (oil " .. tostring(byId.oil.timer.text) .. ", stone " .. tostring(byId.spellstone.timer.text) .. ")")
  check(WarlockSixtyDB.diag.mainhand:find("8061", 1, true) and WarlockSixtyDB.diag.mainhand:find("8100", 1, true), "Diagnostics names both: " .. WarlockSixtyDB.diag.mainhand)
  on({ { 8100, 28, 2 }, { 8061, 58, 3 } }, { "Staff", "Spellstone 3 (58 min)", "+36 spell damage (28 min)" })
  check(byId.oil.timer.text == "28m" and byId.spellstone.timer.text == "58m", "...in either order, and when the tooltip doesn't say it's an oil")
  on({ { 8300, 20, 3 }, { 8301, 50, 2 } }, { "Staff", "Spellstone 3 (50 min)", "Wizard Oil (20 min)" })
  check(byId.oil.timer.text == "20m" and byId.spellstone.timer.text == "50m", "...the tooltip's own times decide, whatever kind WoW calls each")
  on({ { 8061, 40, 3 }, { 8100, 28, 2 } }, {})
  check(rbs.oil.active and rbs.spellstone.active and byId.oil.timer.text == "28m", "...and with no tooltip at all")
  on({ { 8061, 40, 3 } }, { "Staff", "Spellstone 3 (40 min)" })
  check(rbs.spellstone.active and not rbs.oil.active, "the oil runs out: only its box says so")
  on({ { 8061, 28, 3 }, { 8100, 28, 2 } }, { "Staff", "Spellstone 3 (28 min)", oilText() })
  check(rbs.spellstone.active and rbs.oil.active, "both put on in the same minute")
  on({ { 8100, 28, 2 } }, { "Staff", "Spellstone 3 (28 min)" })
  check(rbs.oil.active and not rbs.spellstone.active, "the spellstone goes, and a tooltip that lags doesn't turn the oil into one")
  on({ { 8100, 30, 2 } }, { "Staff", oilText() })
  check(rbs.oil.active and not rbs.spellstone.active, "oil alone")
  on({ { 1900, 0, 1 } }, { "Staff", "Enchanted: Spirit +9" })
  check(not rbs.oil.active and not rbs.spellstone.active, "an enchanter's own enchant is neither")
  C_Item = keepItem
  end)()

  W.SetInventoryItem, W.NumLines = nil, nil
  mh(2628, 25)
  fire("UNIT_INVENTORY_CHANGED", "player"); settle()
end
-- Healthstones for the raid (Stones.lua): who is owed one, the trade, and someone using theirs
;(function()
  local startT, settleOnce = T, settle
  local function copy(t) if type(t) ~= "table" then return t end local o = {}; for k, v in pairs(t) do o[k] = copy(v) end return o end
  local diagWas = { copy(WarlockSixtyDB.diag.errs), copy(WarlockSixtyDB.diag.redErrs), WarlockSixtyDB.diag.rumble }
  local function settle() for _ = 1, 3 do T = T + 1; settleOnce() end end -- (a second for each round of timers)
  local names = { "GetNumGroupMembers", "UnitGUID", "UnitName", "UnitClass", "UnitIsConnected", "UnitIsDeadOrGhost", "CheckInteractDistance", "UnitDistanceSquared", "UnitInRange", "UnitIsVisible",
    "IsInInstance", "C_Item", "InitiateTrade", "ClickTradeButton", "GetTradePlayerItemInfo", "CursorHasItem", "ClearCursor", "issecretvalue", "ERR_TRADE_COMPLETE", "ERR_TRADE_TARGET_MAX_COUNT_EXCEEDED", "C_DamageMeter", "GetCVar", "C_ChatInfo", "SendChatMessage", "UnitIsGroupLeader", "GetServerTime", "GetItemCount", "GetSpellInfo", "IsPlayerSpell" }
  local keep = {}
  for _, k in ipairs(names) do keep[k] = _G[k] end
  local SECRET = setmetatable({}, { __eq = function() error("a hidden value was used") end })
  issecretvalue = function(v) return rawequal(v, SECRET) end
  ERR_TRADE_COMPLETE, ERR_TRADE_TARGET_MAX_COUNT_EXCEEDED = "Trade complete.", "Too many."
  local raid, party = {}, "Party-0-1"
  for i = 1, 10 do raid[i] = { name = i == 1 and "Testlock" or "Raider" .. i, guid = "Player-1-" .. i, yards = i * 6, online = true } end
  local tgt -- your target
  local boss, hours = "Player-1-2", 0 -- the group's leader; hours gone by
  UnitIsGroupLeader = function(u) local p = raid[1] and u ~= "target" and (u == "player" and raid[1] or u:match("^party%d$") and raid[u:match("%d") + 1] or raid[tonumber(u:match("^raid(%d+)$") or 0)]); return p and p.guid == boss or false end
  GetServerTime = function() return (keep.GetServerTime and keep.GetServerTime() or 1700000000) + hours * 3600 end
  local function who(u) if u == "player" then return raid[1] end if not inRaidFlag and u:match("^party%d$") then return raid[u:match("%d") + 1] end if u == "NPC" then return ns.simDeal end if u == "target" then return tgt end return raid[tonumber(tostring(u):match("^raid(%d+)$"))] end
  GetNumGroupMembers = function() return (inRaidFlag or inGroupFlag) and #raid or 0 end
  UnitGUID = function(u) local p = who(u); return p and p.guid end
  UnitName = function(u) local p = who(u); if p then return p.name end return keep.UnitName(u) end
  UnitClass = function(u) return "Warlock", "WARLOCK" end
  UnitIsConnected = function(u) local p = who(u); return p and p.online end
  UnitIsDeadOrGhost = function(u) local p = who(u); return p and p.dead or false end
  UnitDistanceSquared = function() return 0, false end -- (in a raid WoW doesn't say)
  CheckInteractDistance = function(u, i) check(not state.combat, "distance isn't asked in a fight"); return who(u).yards <= (i == 2 and 11 or 28) end
  UnitInRange = function() return SECRET end
  UnitIsVisible = function() return true end
  local place = "raid"
  IsInInstance = function() return true, place end
  GetSpellInfo = function(id) return ({ [11732] = "Major Healthstone", [11730] = "Create Healthstone", [686] = "Shadow Bolt" })[id] end
  IsPlayerSpell = function(id) return id == 11730 end
  -- WoW's damage meter: fight -> player -> what they healed with. Hidden while you fight, like the real one.
  local fought, asks, meterOn = {}, 0, "1"
  local died, called = {}, {} -- fight -> { { who, when } }, fight -> its name
  C_DamageMeter = {
    GetAvailableCombatSessions = function() local out = {}; for id in pairs(fought) do out[#out + 1] = { sessionID = id, name = called[id] or "Boss " .. id, durationSeconds = 100 + id } end return out end,
    GetCombatSessionFromID = function(id, kind)
      check(kind == 9, "(deaths)"); if state.combat then return SECRET end
      local out = {}; for _, d in ipairs(died[id] or {}) do out[#out + 1] = { sourceGUID = d[1], name = "?", totalAmount = 1, deathTimeSeconds = d[2] } end
      return { combatSources = out, maxAmount = 0, totalAmount = 0 }
    end,
    GetCombatSessionSourceFromID = function(id, kind, guid)
      check(kind == 2, "(healing)"); asks = asks + 1
      if state.combat then return SECRET end
      return { combatSpells = fought[id][guid] or {}, maxAmount = 0, totalAmount = 0 }
    end,
  }
  GetCVar = function(n) if n == "damageMeterEnabled" then return meterOn end return keep.GetCVar and keep.GetCVar(n) end
  -- a small trade window: what's on the cursor, dropped on somebody, opens it with the item in
  local cursor, slot1, asked, refuse, slow, busy = nil, nil, {}, nil, false, nil
  local oldPickup = C_Container.PickupContainerItem
  C_Container.PickupContainerItem = function(b, s) cursor = bagSlots[s] end
  CursorHasItem = function() return cursor ~= nil end
  ClearCursor = function() cursor = nil end
  -- somebody whose game doesn't answer (mute player): no window, and WoW refuses the next trade until it's taken back
  local dead, hung
  function busy(u)
    if hung then fire("UI_ERROR_MESSAGE", 1, "You are already trading"); return true end
    if who(u) == dead then hung = true; return true end
  end
  function CloseTrade() if hung then asked[#asked + 1] = "back" end hung = nil end
  function CancelTrade() end
  local function open(u, item) ns.simDeal = who(u); slot1 = item; fire("TRADE_SHOW") end
  local oldCount = keep.C_Item and keep.C_Item.GetItemCount or GetItemCount
  C_Item = setmetatable({ GetItemCount = function(id, ...) if id == 6265 then return 7 end return oldCount and oldCount(id, ...) or 0 end, DropItemOnUnit = function(u)
    if refuse then fire("ADDON_ACTION_FORBIDDEN", "WarlockSixty", "DropItemOnUnit()"); return end
    asked[#asked + 1] = "drop " .. u; if busy(u) then return end
    if not slow then local c = cursor; cursor = nil; open(u, c) end
  end }, { __index = keep.C_Item })
  InitiateTrade = function(u) asked[#asked + 1] = "ask " .. u; if busy(u) then return end
    if not slow then open(u, nil) end end
  ClickTradeButton = function(i) if i == 1 and cursor then slot1, cursor = cursor, nil end end
  GetTradePlayerItemInfo = function(i) if i == 1 and slot1 then return "Major Healthstone", 1, 1, 1, nil, false, false, slot1 end end
  local function stone(on)
    for i = #bagSlots, 1, -1 do if bagSlots[i] == 9421 then table.remove(bagSlots, i) end end
    if on then bagSlots[#bagSlots + 1] = 9421 end
    bagSlotNames[9421] = "Major Healthstone"
    fire("BAG_UPDATE_DELAYED"); settle()
  end
  local function accept(silent) -- both press Trade
    fire("TRADE_ACCEPT_UPDATE", 1, 0); fire("TRADE_ACCEPT_UPDATE", 1, 1)
    slot1, ns.simDeal = nil, nil
    fire("TRADE_ACCEPT_UPDATE", 0, 0)
    if not silent then fire("UI_INFO_MESSAGE", 1, "Trade complete.") end
    fire("TRADE_CLOSED"); fire("TRADE_CLOSED")
    stone(false)
  end
  local b = byId.stones
  local function click() b.scripts.PreClick(b, "LeftButton"); local m = b.attrs.macrotext; b.scripts.PostClick(b, "LeftButton"); return m end
  -- the list you get while hovering: its lines, and a click on one
  local function rows() local f, out = ns.stones.ui().tip, {}; if f and f.shown then for _, l in ipairs(f.rows) do if l.shown then out[#out + 1] = l end end end return out end
  local function tip() b.scripts.OnEnter(b); local out = {}; for _, l in ipairs(rows()) do out[#out + 1] = l.text.text end return table.concat(out, "|") end
  local function press(what) tip(); for _, l in ipairs(rows()) do if l.text.text:find(what, 1, true) then T = T + 1; l.scripts.OnClick(l); settle(); return true end end return false end
  -- the chat: what was sent, whether WoW hides it from addons here, and whether it refuses to send
  local sent, locked, mute = {}, false, false
  local function send(msg, kind, _, to)
    if mute then fire("ADDON_ACTION_FORBIDDEN", "WarlockSixty", "SendChatMessage()"); return end
    check(#msg <= 255, "(a message fits: " .. #msg .. ")"); sent[#sent + 1] = kind .. (to and " " .. to or "") .. ": " .. msg
  end
  C_ChatInfo = { SendChatMessage = send, InChatMessagingLockdown = function() return locked end }
  SendChatMessage = send
  local function hear(event, p, text) fire(event, locked and SECRET or text, p.name, "", "", "", "", 0, 0, "", 0, 1, locked and SECRET or p.guid); settle() end
  local function owed() local out = {}; for w in tip():gmatch("  %- ([^|]-) needs one") do out[#out + 1] = w end return table.concat(out, ",") end
  local function mark(p) tgt = p; T = T + 1; b.scripts.PreClick(b, "RightButton"); local kind = b.attrs.type2; b.scripts.PostClick(b, "RightButton"); tgt = nil; settle(); return kind end
  local function fight(id, heals) -- a fight, and what the meter has after it
    state.combat = true; fire("PLAYER_REGEN_DISABLED"); fought[id] = heals; fire("DAMAGE_METER_COMBAT_SESSION_UPDATED", 2, id); settle()
    state.combat = false; fire("PLAYER_REGEN_ENABLED"); settle()
  end
  local wasRaid = inRaidFlag
  local hs = function() return WarlockSixtyDB.opt.hs end
  WarlockSixtyDB.opt.hs = nil

  -- outside a raid: your own, nothing flagged, a click makes one
  local function hue() local c = b.timer.textColor; return c[1] == 1 and (c[2] > 0.8 and "yellow" or "red") or "green" end
  local function small() local c = b.count.textColor; return c[1] == 1 and (c[2] == 1 and "white" or "red") or "green" end
  inRaidFlag = false; stone(false)
  check(b.shown and b.timer.text == "" and b.count.shown and b.count.text == "0" and small() == "red" and b.icon.alpha == 1 and not b.glow.shown and b.attrs.macrotext == "/cast Create Healthstone", "solo with none: a red 0 in the corner like the soulstone's, no glow, a click makes one")
  stone(true)
  check(b.timer.text == "" and b.count.text == "1" and small() == "green" and not b.glow.shown and b.attrs.macrotext == "/cast Create Healthstone", "...with one: a green 1")
  local said = #chat; click(); check(#asked == 0 and #chat == said and b.attrs.macrotext == "/cast Create Healthstone", "...and a click there opens no trade")
  stone(false)
  -- after an update by /reload WoW hasn't found the new file yet
  local was = ns.stones; ns.stones = nil; ns.raidBuffs.refresh()
  check(b.shown and b.timer.text == "!", "without Stones.lua the box shows !")
  b.scripts.OnEnter(b); check(table.concat(GameTooltip.lines, "|"):find("Quit WoW and start it again", 1, true), "...and says WoW needs a restart"); ns.stones = was

  inRaidFlag = true; fire("GROUP_JOINED", 1, party); fire("GROUP_ROSTER_UPDATE"); settle()
  check(b.shown and b.timer.text == "0/10" and hue() == "red" and b.glow.shown and b.count.shown and b.count.text == "0", "in a raid of 10 the Healthstones box is there, 0/10, and glows: " .. tostring(b.timer.text))
  check(b.attrs.macrotext == "/cast Create Healthstone", "with none in your bags a click makes one")
  check(tip():find("Healthstones (0/10)|", 1, true) == 1 and owed():find("Testlock (you),Raider2,", 1, true) == 1 and owed():find("Raider10", 1, true), "the tooltip names everyone you owe, you too: " .. owed())
  stone(true)
  check(b.timer.text == "1/10" and not owed():find("Testlock", 1, true) and tip():find("  + Testlock (you)|", 1, true), "one in your bags counts for you: 1/10")
  raid[2].yards, raid[5].yards = 20, 5
  T = T + 1
  local m = click()
  check(m == "/target [@raid5]" and asked[1] == "drop raid5" and ns.simDeal == raid[5] and slot1 == 9421, "a click targets the nearest one you owe and opens the trade with the stone in it: " .. m .. " " .. tostring(asked[1]))
  check(b.timer.text == "1/10", "not counted before the trade is done")
  check(#sent == 1 and sent[1] == "RAID: JB activated his HS Assistant. Tracking 10 players for cookies - he has 7 soul shards available.", "the first trade click in a new group posts the intro: " .. table.concat(sent, "|"))
  check(not ns.stones.ui().tip or not ns.stones.ui().tip.shown, "no list yet"); tip(); check(ns.stones.ui().tip.shown, "hovering shows the list")
  T = T + 1; click(); check(not ns.stones.ui().tip.shown, "a click on the box closes it"); ns.raidBuffs.refresh(); check(not ns.stones.ui().tip.shown, "...and it stays closed until you hover again")
  accept()
  check(b.timer.text == "1/10" and not owed():find("Raider5", 1, true) and owed():find("Testlock", 1, true), "traded: Raider5 has one, and you need one again")
  check(b.attrs.macrotext == "/cast Create Healthstone", "...so the next click makes one")
  local intros = #sent
  -- a trade that's cancelled counts for nothing, and the next click goes to another one as near
  raid[3].yards, raid[4].yards = 9, 10
  stone(true); click(); local first = ns.simDeal
  slot1 = nil; ns.simDeal = nil; fire("TRADE_CLOSED"); settle()
  check(b.timer.text == "2/10", "a cancelled trade doesn't count")
  m = click(); check(ns.simDeal ~= first and (ns.simDeal == raid[3] or ns.simDeal == raid[4]), "the next click tries the other one in reach"); accept(true)
  check(b.timer.text == "2/10", "WoW doesn't say the trade is complete: both accepted and the stone is gone, so it counts: " .. b.timer.text)
  -- they had one already
  stone(true); click(); fire("TRADE_ACCEPT_UPDATE", 1, 0); fire("UI_ERROR_MESSAGE", 1, "Too many."); slot1, ns.simDeal = nil, nil; fire("TRADE_CLOSED"); settle()
  check(b.timer.text == "4/10", "someone who can't take it because they have one is ticked off: " .. b.timer.text)
  -- somebody's game doesn't answer: the request is taken back, so the next click isn't refused as "already trading"
  do
    local free = {}
    for i = 2, 10 do free[i] = raid[i].yards; raid[i].yards = 25 end
    local owing = {}
    for i = 2, 10 do if owed():find("Raider" .. i .. ",", 1, true) or owed():find("Raider" .. i .. "$") then owing[#owing + 1] = raid[i] end end
    local one, two = owing[1], owing[2]
    one.yards, two.yards = 5, 6
    dead = one; T = T + 100; stone(true); local from = #asked
    click(); settle()
    local did = table.concat(asked, "|", from + 1)
    check(not hung and not did:find("already", 1, true) and select(2, did:gsub("back", "")) == 2 and ns.simDeal == nil, "no answer: taken back, asked once more, taken back again: " .. did)
    check(chat[#chat]:find("didn't answer the trade", 1, true), "...and you're told: " .. chat[#chat])
    T = T + 5; click(); check(ns.simDeal == two and slot1 == 9421, "the next click opens the trade with the next one")
    slot1, ns.simDeal = nil, nil; fire("TRADE_CLOSED"); settle()
    dead, hung = nil, true; T = T + 100; from = #asked; click(); settle()
    check(not hung and ns.simDeal ~= nil and slot1 == 9421, "a request that hangs from before is taken back when WoW says so, and the trade opens: " .. table.concat(asked, "|", from + 1))
    slot1, ns.simDeal = nil, nil; fire("TRADE_CLOSED"); settle()
    local l = WarlockSixtyDB.diag.trades
    check(l[#l].steps:find("WoW: You are already trading", 1, true) and l[#l].steps:find("open", 1, true), "each click's steps are kept: " .. l[#l].steps)
    for i = 2, 10 do raid[i].yards = free[i] end
    T = T + 100; WarlockSixtyDB.diag.trades = nil
  end
  -- nobody in reach
  local far = {}; for i = 2, 10 do far[i] = raid[i].yards; raid[i].yards = 25 end
  T = T + 30; local before = #asked
  m = click(); settle(); check(m:find("/target [@raid", 1, true) == 1 and #asked == before and chat[#chat]:find("too far away", 1, true), "out of trading range it targets them and says to step closer")
  for i = 2, 10 do raid[i].yards = far[i] end
  -- somebody else puts a stone in WoW's own way: right-clicking it in a trade you opened yourself
  open("raid8", 9421); accept(); stone(true); check(not owed():find("Raider8", 1, true), "a stone you trade by hand counts too")
  check(#sent == intros, "the intro comes once in a group")
  local n0
  -- by hand: a right-click with them targeted
  for i = 2, 10 do if owed():find("Raider" .. i, 1, true) then check(mark(raid[i]) == "none", "a right-click casts nothing") end end
  n0 = #sent; press("Ready check? Tell the group everyone has one")
  check(#sent == n0 + 1 and sent[#sent] == "RAID: 10 / 10 people have been supplied JB's Healthstones - he has 7 Soul Shards Available.", "everyone has one: the group hears that: " .. sent[#sent])
  intros = #sent
  check(hue() == "green" and b.timer.text == "10/10" and b.attrs.macrotext == "" and not b.glow.shown and owed() == "", "right-clicking with each targeted ticks them off: 10/10, no glow")
  mark(nil); check(b.timer.text == "10/10" and chat[#chat]:find("Target someone in your group", 1, true), "with nobody targeted it says how")
  T = T + 1; click(); check(chat[#chat]:find("Everyone has a Healthstone", 1, true), "...and a click says so")
  -- somebody uses theirs: WoW's meter has it after the fight
  fight(1, { [raid[7].guid] = { { spellID = 686, totalAmount = 900 } } }); check(b.timer.text == "10/10", "another spell that heals is nothing")
  state.combat = true; fire("PLAYER_REGEN_DISABLED"); fought[2] = { [raid[7].guid] = { { spellID = 686, totalAmount = 5 }, { spellID = 11732, totalAmount = 1200 } } }
  local n0 = asks; fire("DAMAGE_METER_COMBAT_SESSION_UPDATED", 2, 2); settle(); check(asks == n0 and b.timer.text == "10/10", "during the fight the meter is hidden, so it isn't asked")
  state.combat = false; fire("PLAYER_REGEN_ENABLED"); settle()
  check(b.timer.text == "9/10" and b.glow.shown and chat[#chat]:find("Raider7 used their Healthstone and needs a new one", 1, true) and owed() == "Raider7", "after it the box glows, and chat and the tooltip name who used theirs: " .. owed())
  check(#sent == intros + 1 and sent[#sent] == "WHISPER Raider7: Thank you for using JB's Healthstone! It restored 1,200 health. He'll find you for a refill before the next fight.", "they get a thank-you with what it healed: " .. sent[#sent])
  local said2 = #chat; mark(raid[7]); fire("DAMAGE_METER_COMBAT_SESSION_UPDATED", 2, 2); settle(); check(b.timer.text == "10/10" and #chat == said2 + 1, "with a new one, that use doesn't count again")
  locked = true -- (a boss the others are still fighting)
  fight(3, { [raid[7].guid] = { { spellID = 11732, totalAmount = 1200 } }, [raid[3].guid] = { { spellID = 11732, totalAmount = 0 } }, [raid[1].guid] = { { spellID = 11732, totalAmount = 9 } } })
  check(b.timer.text == "8/10" and hue() == "yellow" and owed() == "Raider3,Raider7" and chat[#chat]:find("Raider3, Raider7 used their Healthstones", 1, true), "two in one fight, one of them at full health: " .. chat[#chat])
  check(#sent == intros + 1, "while a boss fight locks chat, the thank-you waits"); locked = false; settle()
  check(#sent == intros + 2 and table.concat(sent, "|"):find("WHISPER Raider3: Thank you for using JB's Healthstone! It restored 0 health", 1, true), "each of them is thanked, you aren't")
  check(table.concat(sent, "|"):find("WHISPER Raider3: Thank you for using JB's Healthstone! It restored 0 health. He'll find you", 1, true) and select(2, table.concat(sent, "|"):gsub("WHISPER Raider7: Thank you", "")) == 1, "once per person: a second use isn't thanked again")
  check(hs().n == 4 and hs().sum == 2409 and hs().best == 1200 and hs().bestName == "Raider7" and tip():find("Yours have healed 2,409 in 4 uses", 1, true), "what they healed is added up, your own use too: " .. hs().sum)
  for id = 4, 12 do fought[id] = {} end; asks = 0; fire("DAMAGE_METER_COMBAT_SESSION_UPDATED", 2, 12); settle(); check(asks == 40 and b.timer.text == "8/10", "only the newest four fights are looked at: " .. asks)
  C_DamageMeter.GetCombatSessionSourceFromID = function() return { combatSpells = { { spellID = SECRET, totalAmount = SECRET } } } end
  fire("DAMAGE_METER_COMBAT_SESSION_UPDATED", 2, 12); settle(); check(b.timer.text == "8/10" and ns.stones.ui().meter.hidden > 0, "a meter that's still hidden is no error")
  C_DamageMeter.GetCombatSessionSourceFromID = function() return { combatSpells = {} } end
  meterOn = "0"; T = T + 1; ns.raidBuffs.refresh(); check(tip():find("turn on WoW's Damage Meter", 1, true), "with the meter off the tooltip says to turn it on"); meterOn = "1"
  T = T + 1; ns.raidBuffs.refresh(); check(tip():find("Healthstones (8/10)|  + Testlock (you)|  + Raider2|  - Raider3 needs one|", 1, true) == 1 and not tip():find("Damage Meter", 1, true), "the tooltip lists everybody: " .. tip())
  -- a ready check while two still need one
  n0 = #sent; press("Ready check? Tell the group 2 still need one")
  check(#sent == n0 + 1 and sent[#sent] == "RAID: Not ready yet! JB is still handing out healthstones: 8 of 10 people have one, 2 still need one. He has 7 soul shards available.", "the group hears how far you are: " .. sent[#sent])
  -- a name in the list: another warlock has them
  C_DamageMeter.GetCombatSessionSourceFromID = function(id, _, guid) return { combatSpells = fought[id][guid] or {} } end
  local n1 = #sent; check(press("Raider7 needs one") and b.timer.text == "8/9" and tip():find("  x Raider7 skipped", 1, true) and #sent == n1 + 1 and sent[#sent]:find("WHISPER Raider7: JB's HS Helper Assistant here!", 1, true) == 1, "a click on a name skips them, and tells them: " .. sent[#sent])
  raid[7].yards = 1; T = T + 1; m = click(); check(ns.simDeal ~= raid[7] and m ~= "/target [@raid7]", "they aren't traded, though the nearest"); slot1, ns.simDeal, raid[7].yards = nil, nil, 42; fire("TRADE_CLOSED"); settle()
  local n2, sum = #sent, hs().sum
  fight(13, { [raid[7].guid] = { { spellID = 11732, totalAmount = 500 } } }); check(#sent == n2 and hs().sum == sum and b.timer.text == "8/9", "their use is nothing")
  hear("CHAT_MSG_WHISPER", raid[7], "no thanks, already got a healthstone"); check(b.timer.text == "8/9", "a no is a no")
  hear("CHAT_MSG_WHISPER", raid[8], "healthstone please"); check(b.timer.text == "8/9", "it's about whoever asks")
  hear("CHAT_MSG_WHISPER", raid[7], "can you summon"); check(b.timer.text == "8/9" and #sent == n2, "a whisper about something else leaves them skipped")
  hear("CHAT_MSG_WHISPER", raid[7], "Healthstone please!"); check(b.timer.text == "8/10" and owed():find("Raider7", 1, true) and chat[#chat]:find("Raider7 asked for a Healthstone after all", 1, true), "\"Healthstone please\" puts them back")
  check(#sent == n2 + 1 and sent[#sent] == "WHISPER Raider7: You're back on the list! JB will keep you stocked with healthstones.", "...and a whisper says so: " .. sent[#sent])
  n2 = #sent; press("Raider7 needs one"); check(b.timer.text == "8/9" and #sent == n2 + 1 and sent[#sent]:find("WHISPER Raider7: JB's HS", 1, true), "skipped again: told again"); hear("CHAT_MSG_RAID", raid[7], "can I get an HS pls"); check(b.timer.text == "8/10", "asking in raid chat works too"); n2 = #sent
  locked = true; press("Raider3 needs one"); check(b.timer.text == "8/9" and #sent == n2 + 1 and chat[#chat]:find("WoW hides replies", 1, true), "where WoW hides chat it says to click the name again")
  hear("CHAT_MSG_WHISPER", raid[3], "healthstone please"); check(b.timer.text == "8/9", "...a hidden reply is no error"); press("Raider3 skipped"); check(b.timer.text == "8/10" and #sent == n2 + 2 and sent[#sent]:find("WHISPER Raider3: You're back on the list!", 1, true), "...and the click takes them back, and tells them"); locked = false
  check(not press("Testlock (you)") or b.timer.text == "8/10", "you can't skip yourself")
  for text, yes in pairs({ ["Healthstone please"] = true, ["hs pls"] = true, ["can I get an HS"] = true, ["yes please"] = false, ["yes"] = false, ["can you summon"] = false, ["need summon"] = false, ["want to quest?"] = false,
    ["can you summon me to the stone"] = false, ["need to hs real quick"] = false, ["healthstone"] = true, ["hs?"] = true, ["could I have a health stone"] = true, ["ok"] = false, ["I don't need a healthstone"] = false,
    ["the other lock gave me a healthstone"] = false, ["can you please move out of the fire"] = false, ["nice healthstone by the way"] = false }) do check(ns.stones.wants(text, true) == yes, "a whisper \"" .. text .. "\": " .. tostring(yes)) end
  check(not ns.stones.wants("yes please") and ns.stones.wants("healthstone please"), "in group chat it has to name the stone")
  -- the list stays while the cursor is on it, and its last line switches the messages off
  local f = ns.stones.ui().tip; tip(); b.IsMouseOver, f.IsMouseOver = function() return false end, function() return true end
  f.scripts.OnUpdate(f, 1); check(f.shown, "the list stays while you're on it"); f.IsMouseOver = function() return false end
  f.scripts.OnUpdate(f, 0.2); check(f.shown, "...and a moment after"); f.scripts.OnUpdate(f, 0.2); check(not f.shown, "...then goes")
  n2 = #sent; press("Chat messages: on"); check(hs().quiet and tip():find("Chat messages: off", 1, true) and not tip():find("Ready check", 1, true), "messages off"); press("Raider3 needs one"); press("Raider3 skipped"); check(#sent == n2, "...then nothing is sent"); press("Raider3 needs one"); press("Chat messages: off"); check(not hs().quiet, "...and on again"); press("Raider3 skipped"); check(#sent == n2, "somebody never told they were skipped isn't told they're back")
  -- a fight that five people needed one for is kept
  check(hs().saves == nil, "four are no close call")
  local function uses(list) local out = {}; for k, i in ipairs(list) do out[raid[i].guid] = { { spellID = 11732, totalAmount = 100 * k } } end return out end
  mark(raid[7]); for i = 8, 9 do if owed():find("Raider" .. i, 1, true) then mark(raid[i]) end end; press("Raider9"); press("Raider3 needs one")
  fight(30, uses({ 3, 7, 8, 9 })); check(hs().saves == nil, "(still four)")
  if owed():find("Raider7", 1, true) then mark(raid[7]) end; if owed():find("Raider8", 1, true) then mark(raid[8]) end
  fight(31, uses({ 3, 7, 8, 9, 1 }))
  local e = hs().saves and hs().saves.log[1] or {}
  check(hs().saves.n == 1 and e.people == 5 and e.mine == 3 and e.sum == 1500 and e.secs == 131 and e.name == "Boss 31" and e.size == 10 and e.zone, ("five used one: kept, with three of yours: %s people, %s yours, %s health, %s s"):format(tostring(e.people), tostring(e.mine), tostring(e.sum), tostring(e.secs)))
  fought[31] = uses({ 3, 7, 8, 9, 1, 2 }); fire("DAMAGE_METER_COMBAT_SESSION_UPDATED", 2, 31); settle(); check(hs().saves.n == 1 and #hs().saves.log == 1 and e.people == 6 and e.sum == 2100, "one more in the same fight: the same entry")
  press("Raider9"); press("Raider3 skipped")
  for i = 2, 10 do if (("," .. owed() .. ","):find(",Raider" .. i .. ",", 1, true) ~= nil) ~= (i == 3 or i == 7) then mark(raid[i]) end end
  check(owed() == "Raider3,Raider7" and b.timer.text == "8/10", "(as before those fights: " .. owed() .. ")")
  -- bosses won and lost, and deaths with an unused one
  local function pull(id, name, secs, win, heals, dead) -- the meter calls it by the boss's name, or not (name = nil)
    died[id], called[id] = dead, name
    fire("ENCOUNTER_START", 700 + id, "Boss of " .. id, 1, 10); T = T + secs
    state.combat = true; fire("PLAYER_REGEN_DISABLED"); fought[id] = heals; fire("ENCOUNTER_END", 700 + id, "Boss of " .. id, 1, 10, win); state.combat = false; fire("PLAYER_REGEN_ENABLED"); settle(); settle()
    return hs().bosses.log[#hs().bosses.log]
  end
  check(hs().bosses == nil and hs().deaths.n == 0, "no boss yet, no unused one")
  local all = hs().deaths.all
  local w = pull(32, "Boss of 32", 90, 1, uses({ 2, 4 }), { { raid[4].guid, 40 }, { raid[5].guid, 61.7 }, { raid[3].guid, 80 }, { "Player-9-9", 5 } })
  check(w.win and w.secs == 90 and w.people == 2 and w.mine == 2 and w.sum == 300 and w.fight == 32 and w.size == 10, "a boss won, with who used one: " .. tostring(w.people) .. " in " .. tostring(w.secs) .. " s")
  local d = hs().deaths; check(d.all == all + 3 and d.n == 1 and d.log[1].name == "Raider5" and d.log[1].secs == 61 and d.log[1].what == "Boss of 32", "died with an unused one: only Raider5 (4 used theirs, 3 had none)")
  check(w.died == 3 and w.unused == 1, "...and the boss fight has both")
  fire("DAMAGE_METER_COMBAT_SESSION_UPDATED", 2, 32); settle(); check(hs().deaths.n == 1 and hs().deaths.all == all + 3 and hs().bosses.won == 1, "looking again counts nothing twice")
  died[33] = { { raid[1].guid, -1 }, { raid[6].guid, 3 } }; stone(true); press("Raider6"); fight(33, {}); press("Raider6 skipped")
  check(hs().deaths.n == 2 and hs().deaths.log[2].me and hs().deaths.log[2].secs == nil, "yours counts while it's in your bags; someone skipped doesn't")
  w = pull(34, nil, 134, 0, uses({ 5, 6, 8, 9, 10 }), {}); check(w.win == false and hs().bosses.lost == 1 and w.fight == 34 and w.people == 5, "a wipe; without its name it's found by its length")
  local c = hs().saves.log[#hs().saves.log]; check(c.win == false and c.boss == "Boss of 34", "five used one there: the close call knows how it ended")
  w = pull(35, nil, 500, 1, uses({ 5 }), {}); check(w.win and w.fight == nil and w.people == nil, "a fight that isn't it isn't guessed at")
  C_DamageMeter.GetCombatSessionFromID = function() return { combatSources = { { sourceGUID = SECRET, deathTimeSeconds = SECRET } } } end
  local n9 = hs().deaths.all; fight(36, {}); check(hs().deaths.all == n9 and hs().deaths.hidden > 0, "hidden deaths are no error")
  C_DamageMeter.GetCombatSessionFromID = function() return { combatSources = {} } end
  local up = WarlockSixtyDB.diag; check(up.bosses.won == 2 and up.bosses.lost == 1 and #up.bosses.log == 3 and up.deaths.n == 2 and up.deaths.log[1].guid == nil and up.deaths.log[1].name == "Raider5" and up.saves.n == 2, "it all goes to the upload, without player IDs")
  stone(true); for i = 2, 10 do if ((",".. owed() .. ","):find(",Raider" .. i .. ",", 1, true) ~= nil) ~= (i == 3 or i == 7) then mark(raid[i]) end end
  -- the meter emptied: its fights count from 1 again
  for id in pairs(fought) do fought[id] = nil end; fire("DAMAGE_METER_RESET"); if owed():find("Raider7", 1, true) then mark(raid[7]) end; sum = hs().sum; local kept = #hs().saves.log
  check(e.fight == nil and not owed():find("Raider7", 1, true), "(the kept fight lets go of the meter's number)")
  fight(1, { [raid[7].guid] = { { spellID = 11732, totalAmount = 1000 } } }); check(hs().sum == sum + 1000 and owed():find("Raider7", 1, true) and #hs().saves.log == kept, "after a reset of the meter a use counts in full: " .. hs().sum - sum)
  check(_G.JBStonesList == nil, "there's no second window")
  -- your own
  stone(false); check(b.timer.text == "7/10" and hue() == "red", "you use yours: you're owed one")
  -- offline and dead people aren't picked
  stone(true); raid[3].online, raid[7].dead = false, true; T = T + 1; before = #asked; m = click()
  check(m == "" and #asked == before and chat[#chat]:find("can be reached", 1, true), "nobody offline or dead is targeted"); raid[3].online, raid[7].dead = true, false
  -- WoW refuses the drop: it's not tried again, and the trade opens the plain way with the stone put in after
  refuse = true; raid[3].yards = 5; ns.hunt.plates = nil; T = T + 1; before = #asked; click(); settle()
  check(asked[#asked] == "ask raid3" and slot1 == 9421 and WarlockSixtyDB.bodyPlatesOff == nil, "WoW refuses one way: the other opens the trade and puts the stone in"); accept(); refuse = false
  check(not owed():find("Raider3", 1, true), "...and it counts")
  -- a /reload keeps the list; another raid starts over
  check(WarlockSixtyDB.opt.stones.has["Player-1-5"] == true and WarlockSixtyDB.opt.stones.party == party, "it's saved for a /reload")
  boss = "Player-1-3"; T = T + 1; fire("GROUP_JOINED", 1, "Party-0-2"); settle(); check(b.timer.text == "0/10", "another raid starts at 0: " .. b.timer.text)
  n2 = #sent; stone(true); raid[4].yards = 3; T = T + 30; mute = true; click(); check(#sent == n2 and chat[#chat]:find("didn't let the intro", 1, true), "WoW refuses the intro: it says so"); accept(); mute = false
  stone(true); T = T + 30; click(); check(#sent == n2 + 1 and sent[#sent]:find("RAID: JB activated his HS Assistant. Tracking %d+ players for cookies %- he has 7 soul shards available%.$") == 1, "another group: the same intro: " .. sent[#sent]); accept()
  -- some have met it, one hasn't
  hs().people["Player-1-9"].seen = nil; T = T + 1; boss = "Player-1-4"; fire("GROUP_JOINED", 1, "Party-0-4"); settle(); n2 = #sent
  stone(true); raid[4].yards = 3; T = T + 30; click()
  check(#sent == n2 + 1 and sent[n2 + 1]:find("RAID: JB activated his HS Assistant.", 1, true) == 1, "a mixed group: the same one line: " .. sent[n2 + 1]); accept()
  n2 = #sent; press("Post the environmental message"); check(#sent == n2 + 1 and sent[#sent]:find("RAID: Environmental Sustainability Message: ", 1, true) == 1 and sent[#sent]:find("guilt-free!", 1, true), "the environmental message is posted by its own line")
  local green = sent[#sent]; T = T + 10; for _, l in ipairs(rows()) do if l.text.text:find("environmental", 1, true) then l.scripts.OnClick(l); T = T + 1; l.scripts.OnClick(l) end end; check(#sent == n2 + 2 and green == sent[#sent], "...once for a double click")
  -- the same leader is the same group: nothing is posted twice
  local function hand() n2 = #sent; stone(true); raid[4].yards, raid[5].yards = 3, 4; T = T + 30; click(); accept(); return #sent - n2 end
  local function again() inRaidFlag = false; T = T + 1; fire("GROUP_ROSTER_UPDATE"); settle(); for _ = 1, 4 do settle() end; check(WarlockSixtyDB.opt.stones == nil, "(left)"); inRaidFlag = true; fire("GROUP_JOINED", 1, "Party-0-" .. T); fire("GROUP_ROSTER_UPDATE"); settle() end
  local had = b.timer.text; T = T + 1; fire("GROUP_JOINED", 1, "Party-0-5"); settle(); check(b.timer.text == had and hand() == 0, "WoW calls it another group, the leader is the same: the list stays and no intro: " .. b.timer.text)
  raid[11] = { name = "Late11", guid = "Player-1-11", yards = 80, online = true }; T = T + 1; fire("GROUP_ROSTER_UPDATE"); settle(); check(b.timer.text:find("/11", 1, true) and hand() == 0, "somebody new joins: no intro"); raid[11] = nil
  boss = "Player-1-6"; T = T + 1; fire("GROUP_ROSTER_UPDATE"); settle(); check(hand() == 0, "lead passed on: no intro")
  again(); check(b.timer.text == "0/10" and hand() == 0, "left and back with that leader: the list is new, the intro isn't repeated")
  hours = 5; again(); check(hand() == 1, "five hours later it's another evening: the intro again")
  boss = "Player-1-7"; again(); check(hand() == 1, "another leader is another group")
  boss = "Player-1-1"; T = T + 1; fire("GROUP_ROSTER_UPDATE"); settle(); again(); check(hand() == 0, "you lead, back within minutes: the same group")
  hours = 6; again(); check(hand() == 1, "...and an hour later another one")
  boss = "Player-1-3"; T = T + 1; fire("GROUP_JOINED", 1, "Party-0-2"); settle()
  place = "pvp"; T = T + 1; fire("GROUP_ROSTER_UPDATE"); settle(); check(b.shown and b.timer.text == "" and b.count.text == "0" and not b.glow.shown, "a battleground is like solo: " .. b.timer.text); place = "raid"
  for i = 11, 21 do raid[i] = { name = "Extra" .. i, guid = "Player-1-" .. i, yards = 90, online = true } end
  T = T + 1; fire("GROUP_ROSTER_UPDATE"); settle(); check(b.timer.text == "0/21" and b.glow.shown, "a raid of more than 20 counts too: " .. b.timer.text)
  for i = 22, 40 do raid[i] = { name = "Extra" .. i, guid = "Player-1-" .. i, yards = 90, online = true } end
  T = T + 1; fire("GROUP_ROSTER_UPDATE"); settle(); check(b.timer.text == "0/40", "a raid of 40: " .. b.timer.text)
  do
    local function high() tip(); return JBHealthstoneTip.height, JBHealthstoneTip.width end
    local all, w = high(); local text = tip()
    check(text:find("Raider2", 1, true) and text:find("Extra40", 1, true) and w == 540 and all < 560, ("its list has everybody, in two columns that fit the screen: %s x %s"):format(tostring(w), tostring(all)))
    raid[40] = nil; T = T + 1; fire("GROUP_ROSTER_UPDATE"); settle(); check(high() == all, "39: the half line counts")
  end
  for i = 21, 40 do raid[i] = nil end
  T = T + 1; fire("GROUP_ROSTER_UPDATE"); settle(); check(b.shown and b.timer.text == "0/20", "a raid of 20: 0/20")
  tip(); check(JBHealthstoneTip.width == 270, "...in one column")
  check(WarlockSixtyDB.diag.stones:find("casts Create Healthstone; last trade: ", 1, true), "Diagnostics: " .. WarlockSixtyDB.diag.stones)
  inRaidFlag = false; T = T + 1; fire("GROUP_ROSTER_UPDATE"); settle()
  check(not b.timer.text:find("/", 1, true) and not b.glow.shown and WarlockSixtyDB.opt.stones == nil, "leaving the raid clears it")
  -- a party
  while #raid > 5 do raid[#raid] = nil end
  local wasGroup = inGroupFlag
  boss = "Player-1-2"; inGroupFlag = true; T = T + 1; fire("GROUP_JOINED", 1, "Party-0-3"); fire("GROUP_ROSTER_UPDATE"); settle()
  check(b.timer.text == "0/5" and hue() == "red" and b.glow.shown, "a party of 5: 0/5, red: " .. b.timer.text)
  for i = 2, 5 do
    stone(true); raid[i].yards = 4; T = T + 30; m = click(); settle()
    check(ns.simDeal and m == "/target [@party" .. ns.simDeal.guid:match("%d+$") - 1 .. "]", "a click in a party targets someone owed: " .. m); accept()
  end
  check(b.timer.text == "4/5" and hue() == "yellow" and owed() == "Testlock (you)", "all four have theirs: 4/5, yellow, only you left: " .. owed())
  stone(true); check(b.timer.text == "5/5" and hue() == "green" and not b.glow.shown, "one for yourself: 5/5, green, no glow")
  C_DamageMeter.GetCombatSessionSourceFromID = function(id, _, guid) return { combatSpells = fought[id][guid] or {} } end
  fight(20, { [raid[3].guid] = { { spellID = 11732, totalAmount = 700 } } })
  check(b.timer.text == "4/5" and owed():find("Raider3", 1, true) and chat[#chat]:find("Raider3 used their Healthstone", 1, true), "someone in the party uses theirs")
  inRaidFlag = true; T = T + 1; fire("GROUP_ROSTER_UPDATE"); settle(); check(b.timer.text == "4/5", "the party made a raid keeps the list"); inRaidFlag = false
  -- the end of the run: a thank-you with this group's totals, and it's off
  T = T + 1; fire("GROUP_ROSTER_UPDATE"); settle(); n2 = #sent
  state.combat = true; press("Done here"); check(#sent == n2 and not WarlockSixtyDB.opt.stones.off, "not in a fight"); state.combat = false
  mark(raid[4]); if owed():find("Raider4", 1, true) then mark(raid[4]) end
  fought[21] = { [raid[4].guid] = { { spellID = 11732, totalAmount = 1300 } } }
  local n, all = WarlockSixtyDB.opt.stones.n, WarlockSixtyDB.opt.stones.sum
  local bye0 = #sent; press("Done here"); local bye = sent[n2 + 1] .. (sent[n2 + 2] and sent[n2 + 2]:gsub("^PARTY:", "") or ""); n2 = #sent - 1
  check(bye == "PARTY: JB has turned off his Healthstone tracker. Thank you for grouping! His healthstones were used " .. n + 1 .. " times and restored " .. ("%d,%03d"):format(math.floor((all + 1300) / 1000), (all + 1300) % 1000) .. " health. Congratulations to Raider4, our top healthstone user with 1! We hope you were pleased with this service! Feel free to drop a tip on your way out: gold and gratitude both accepted. Or at least leave a 5-star review! Under 5 stars? Whisper JB your feedback and he'll work it into the next patch." and n2 == #sent - 1 and #sent - bye0 == 2, "the goodbye in two messages, the last fight counted, and the top user (as many uses, more health): " .. bye)
  check(b.timer.text == "" and not b.glow.shown and tip():find("off for this group", 1, true) and not tip():find("Raider3", 1, true), "off: the box is like solo: " .. tip())
  fight(22, { [raid[5].guid] = { { spellID = 11732, totalAmount = 900 } } }); check(#sent == n2 + 1, "nobody is thanked while it's off")
  WarlockSixtyDB.opt.stones.by = { a = { n = 2, sum = 9, name = "Raider3" }, b = { n = 1, sum = 5000, name = "Raider4" } }
  press("turn it back on"); check(b.timer.text:find("/5", 1, true) and #sent == n2 + 1, "back on, without a word: " .. b.timer.text)
  n2 = #sent; press("Done here"); check(table.concat(sent, "|", n2 + 1):find("Congratulations to Raider3, our top healthstone user with 2!", 1, true), "more uses count before more health"); press("turn it back on")
  -- reviews: what the group answers
  for text, n in pairs({ ["5 stars"] = 5, ["4.5-star run"] = 4.5, ["Five stars!"] = 5, ["*****"] = 5, ["100 stars"] = 5, ["0 stars"] = 0 }) do check(ns.stones.stars(text) == n and ns.stones.stars(text, true) == n, "stars in \"" .. text .. "\"") end
  for text, n in pairs({ ["4/5"] = 4, ["9/10 would eat again"] = 4.5, ["4 out of 5"] = 4, ["5"] = 5, ["3!"] = 3 }) do check(ns.stones.stars(text, true) == n and ns.stones.stars(text) == nil, "stars only in a whisper: \"" .. text .. "\"") end
  for _, text in ipairs({ "thanks for the run", "15/50", "inv 5 more", "7", "start", "nice stars", "" }) do check(ns.stones.stars(text, true) == nil, "no stars in \"" .. text .. "\"") end
  press("Done here"); local function rv() return hs().reviews or { n = 0, sum = 0, list = {} } end
  hear("CHAT_MSG_WHISPER", raid[3], "hey, dinner tonight?"); hear("CHAT_MSG_PARTY", raid[3], "3/5 ready"); hear("CHAT_MSG_WHISPER", { name = "Stranger", guid = "Player-9-9" }, "5 stars")
  check(rv().n == 0 and #rv().list == 0, "other whispers, other numbers and other players aren't reviews")
  hear("CHAT_MSG_PARTY", raid[3], "5 stars!"); check(rv().n == 1 and rv().sum == 5 and chat[#chat]:find("Raider3 left a 5-star review. Your average: 5.0 out of 5, from 1.", 1, true), "stars in party chat: " .. chat[#chat])
  hear("CHAT_MSG_WHISPER", raid[3], "movie after?"); check(rv().list[1].text == "5 stars!", "after 5 stars, other whispers stay private")
  hear("CHAT_MSG_WHISPER", raid[4], "3/5"); hear("CHAT_MSG_WHISPER", raid[4], "too much chat"); check(rv().n == 2 and rv().sum == 8 and rv().list[2].stars == 3 and rv().list[2].text == "3/5 / too much chat", "under 5: the next words are the feedback")
  hear("CHAT_MSG_WHISPER", raid[4], "ok make it 4 stars"); check(rv().n == 2 and rv().sum == 9 and #rv().list == 2, "a changed mind isn't a second review")
  hear("CHAT_MSG_WHISPER", raid[5], "Suggestion: a bigger cookie"); check(rv().n == 2 and #rv().list == 3 and rv().list[3].stars == nil, "feedback without stars is kept, not averaged")
  locked = true; hear("CHAT_MSG_WHISPER", raid[2], "5 stars"); locked = false; check(rv().n == 2, "a hidden one is no error")
  local d = WarlockSixtyDB.diag.reviews; check(d and d.n == 2 and d.sum == 9 and #d.list == 3 and d.list[2].name == "Raider4" and d.list[2].guid == nil, "the page gets them, without player IDs")
  hours = hours + 3; hear("CHAT_MSG_WHISPER", raid[2], "5 stars"); check(rv().n == 2, "hours later it's no answer"); press("turn it back on")
  -- the logs for what WoW lets through
  local dg = WarlockSixtyDB.diag; dg.chat, dg.timing, dg.locks = nil, nil, nil
  hear("CHAT_MSG_WHISPER", raid[4], "secret plans"); locked = true; hear("CHAT_MSG_WHISPER", raid[4], "secret plans"); locked = false
  fire("CHAT_MSG_WHISPER_INFORM", "secret plans", "Raider4")
  local function sum(what) local n, bad = 0, 0; for k, c in pairs(dg.chat or {}) do if k:find(what, 1, true) then n, bad = n + c.n, bad + c.bad end; check(not (c.err or ""):find("plans", 1, true) and not k:find("Raider", 1, true), "counts only: " .. k) end; return n .. " " .. bad end
  check(sum("read WHISPER") == "2 1" and sum("open") == "2 0" and sum(", locked") == "1 1" and sum("sent WHISPER arrived") == "1 0", "chat read and hidden is counted by place")
  press("Ready check?"); check(sum("send PARTY") == "1 0", "...and what was sent")
  local sendWas = SendChatMessage; local chatWas = C_ChatInfo.SendChatMessage
  T = T + 5; local function no() error("not here") end; SendChatMessage = no; if chatWas then C_ChatInfo.SendChatMessage = no end
  press("Ready check?"); check(sum("send PARTY") == "2 1", "...and what couldn't be"); SendChatMessage, C_ChatInfo.SendChatMessage = sendWas, chatWas
  fire("ADDON_RESTRICTION_STATE_CHANGED", 0, 2); fire("ADDON_RESTRICTION_STATE_CHANGED", 5, 2); fire("ADDON_RESTRICTION_STATE_CHANGED", 5, 0)
  check(#dg.locks == 2 and dg.locks[1].kind == 5 and dg.locks[2].state == 0, "chat locked and open again is logged, fights aren't")
  local function during(secs, own)
    state.combat = true; fire("PLAYER_REGEN_DISABLED"); T = T + secs
    if own then fire("UNIT_SPELLCAST_SUCCEEDED", "player", "", own) end
    T = T + 20; state.combat = false; fire("PLAYER_REGEN_ENABLED"); settle()
    return dg.timing and dg.timing[#dg.timing]
  end
  check(during(30) == nil, "a fight without one of yours isn't logged")
  local f = during(40, 11732); check(f.secs == 60 and f.own == 40, "your own use is timed: " .. tostring(f.own))
  f = during(40, SECRET); check(f.own == nil and f.castHidden == 1, "...a hidden cast is only noted")
  for _ = 1, 15 do during(5, 11732) end; check(#dg.timing == 12, "the last 12")
  WarlockSixtyDB.opt.stones.by = nil; n2 = #sent; press("Done here"); check(not table.concat(sent, "|", n2 + 1):find("Congratulations", 1, true), "nobody used one: nobody is congratulated"); press("turn it back on")
  raid[5], raid[4], raid[3], raid[2] = nil, nil, nil, nil
  T = T + 1; fire("GROUP_ROSTER_UPDATE"); settle(); check(b.timer.text == "" and b.count.text == "1", "alone in a party is solo")
  inGroupFlag = false; T = T + 1; fire("GROUP_ROSTER_UPDATE"); settle(); check(WarlockSixtyDB.opt.stones == nil and not b.glow.shown, "leaving the party clears it"); stone(false)
  WarlockSixtyDB.opt.hs = nil
  inGroupFlag = wasGroup
  inRaidFlag, ns.simDeal = wasRaid, nil
  C_Container.PickupContainerItem = oldPickup
  for _, k in ipairs(names) do _G[k] = keep[k] end
  WarlockSixtyDB.diag.errs, WarlockSixtyDB.diag.redErrs, WarlockSixtyDB.diag.rumble = unpack(diagWas, 1, 3)
  T = T + 1; fire("GROUP_ROSTER_UPDATE"); settle()
  T = startT; fire("GROUP_ROSTER_UPDATE"); settleOnce(); settleOnce()
  WarlockSixtyDB.diag.stones, WarlockSixtyDB.opt.stones = nil, nil
end)()
check(not byId.food.glow.shown and byId.food.timer.text == "15m" and byId.food.icon.texture == "Interface\\Icons\\Spell_Misc_Food",
  "Well Fed stops glowing, keeps the Swiss cheese icon, and shows countdown")
check(byId.elixir.glow.shown, "still-missing Elixir of Shadow Power keeps glowing in raid")
inRaidFlag = false
fire("GROUP_ROSTER_UPDATE"); settle()
check(not byId.elixir.glow.shown, "leaving the raid stops missing Elixir from glowing")
check(rbUi.raidBtn.value.text == "4/6" and rbUi.raidBtn.value.textColor[1] > 0.8 and rbUi.raidBtn.value.textColor[2] > 0.7,
  "4/6 raid buffs (matching Arcane Brilliance, Prayer of Fortitude, Gift of the Wild, Greater Kings) shows yellow")
rbUi.raidBtn.scripts.OnEnter(rbUi.raidBtn)
local tipText = table.concat(GameTooltip.lines, "\n")
check(tipText:find("Arcane Brilliance", 1, true) and tipText:find("Divine Spirit (missing)", 1, true) and tipText:find("Blessing of Wisdom (missing)", 1, true),
  "hovering the raid buffs box expands present variant names and missing buffs")

-- camp buffs stand in for the class buff they don't stack with; the others are listed under the six
-- with a gold star and what they do (read from the buff's own tooltip)
do
  local before = auras
  W.SetUnitAura = function(self, unit, i)
    local au = unit == "player" and auras[i]
    local lines = { au and au.name or "" }
    for _, t in ipairs((au and au.tip) or {}) do lines[#lines + 1] = t end
    self.nlines = #lines
    for k, t in ipairs(lines) do widget(self.name .. "TextLeft" .. k).text = t end
  end
  W.NumLines = function(self) return self.nlines or 0 end
  -- Forever's client answers through C_TooltipInfo (as for food); the hidden tooltip is the fallback
  local tipCalls = 0
  C_TooltipInfo = { GetUnitAura = function(unit, i, filter)
    local au = unit == "player" and filter == "HELPFUL" and auras[i]
    if not au then return nil end
    tipCalls = tipCalls + 1
    local lines = { { leftText = au.name } }
    for _, t in ipairs(au.tip or {}) do lines[#lines + 1] = { leftText = t } end
    return { lines = lines }
  end }
  auras = {}
  for i, au in ipairs(before) do auras[i] = au end
  -- Forever's Camp Benefits holds several benefits, listed one a line in its description
  auras[#auras + 1] = { name = "Camp Benefits", spellId = 1229741, dur = 3600, exp = T + 3000, tip = {
    "Gained the following camp benefits:\r\n\r\nLoom: Spirit increased by 32.\r\nCamp Chair: Critical strike chance increased by 1%.\r\n\r",
    "50 minutes remaining" } }
  auras[#auras + 1] = { name = "Sharpening Wheel", dur = 3600, exp = T + 2400, tip = { "Strength increased by 34." } }
  auras[#auras + 1] = { name = "First Aid Kit", dur = 3600, exp = T + 2400, tip = { "Stamina increased by 56." } }
  auras[#auras + 1] = { name = "Welcoming Campfire", spellId = 1229739, dur = 60, exp = T + 30, tip = { "Stay seated to gain Camp Benefits." } }
  fire("UNIT_AURA", "player"); settle()
  check(rbUi.raidBtn.value.text == "5/6" and tipCalls > 0, "a camp Spirit buff counts for the missing Divine Spirit (read through C_TooltipInfo)")
  rbUi.raidBtn.scripts.OnEnter(rbUi.raidBtn)
  local campTip = table.concat(GameTooltip.lines, "\n")
  check(campTip:find("  + Divine Spirit · Loom (camp) (50m)\n      Spirit increased by 32.", 1, true)
    and campTip:find("Blessing of Wisdom (missing)", 1, true)
    and campTip:find("UI-RaidTargetingIcon_1:14:14|t Camp Chair (camp) (50m)\n      Critical strike chance increased by 1%.", 1, true)
    and campTip:find("UI-RaidTargetingIcon_1:14:14|t Sharpening Wheel (camp) (40m)\n      Strength increased by 34.", 1, true)
    and not campTip:find("Camp Benefits", 1, true) and not campTip:find("following", 1, true)
    and not campTip:find("First Aid Kit", 1, true) and not campTip:find("Welcoming", 1, true),
    "Camp Benefits splits into its benefits: one fills its raid buff's line naming the benefit and its stat, Fortitude's camp twin stays quiet, and the rest get a gold star and their stat")
  check(campTip:find("Arcane Intellect (Arcane Brilliance)", 1, true), "a raid buff line filled by another spell names both")
  check(WarlockSixtyDB.diag.camp and WarlockSixtyDB.diag.camp:find("Loom [1229741] covers spirit: Spirit increased by 32.", 1, true)
    and WarlockSixtyDB.diag.camp:find("Camp Chair [1229741] extra", 1, true)
    and WarlockSixtyDB.diag.camp:find("Sharpening Wheel [0] extra", 1, true),
    "what the camp buffs were and what they covered goes to the diagnostics")
  auras = before
  W.SetUnitAura, W.NumLines, C_TooltipInfo = nil, nil, nil
  fire("UNIT_AURA", "player"); settle()
  check(rbUi.raidBtn.value.text == "4/6", "without the camp buffs it's back to 4/6")
end

-- clicking raid X/6 box posts missing buffs: /p in a party, /ra in a raid, debounced
sentChat = {}
inGroupFlag = true
rbUi.raidBtn:Click()
check(#sentChat == 1 and sentChat[1].channel == "PARTY" and sentChat[1].msg == "Missing buffs: Divine Spirit, Blessing of Wisdom",
  "clicking the raid buffs box in a party posts missing buffs to /p")
rbUi.raidBtn:Click()
check(#sentChat == 1, "rapid double-click on the raid buffs box is debounced")
T = T + 4
inRaidFlag = true
rbUi.raidBtn:Click()
check(#sentChat == 2 and sentChat[2].channel == "RAID" and sentChat[2].msg == "Missing buffs: Divine Spirit, Blessing of Wisdom",
  "clicking the raid buffs box in a raid posts missing buffs to /ra only")
inRaidFlag = false
inGroupFlag = false

-- combat partial/empty aura scan AND out-of-combat secret-aura scan must NOT flash 4/6 yellow down to 0/6 red
state.combat = true
inRaidFlag = true
local savedAuras4 = auras
auras = {}
fire("UNIT_AURA", "player"); settle()
check(rbUi.raidBtn.value.text == "4/6" and rbUi.raidBtn.value.textColor[1] > 0.8 and rbUi.raidBtn.value.textColor[2] > 0.7,
  "4/6 raid buffs stays yellow (does not flash to 0/6 red) when a combat aura scan drops auras")
state.combat = false
issecretvalue = function(v) return v == "__secret__" end
auras = { { name = "__secret__", dur = 0, exp = 0, spellId = 0 } }
fire("UNIT_AURA", "player"); settle()
check(rbUi.raidBtn.value.text == "4/6" and rbUi.raidBtn.value.textColor[1] > 0.8 and rbUi.raidBtn.value.textColor[2] > 0.7,
  "4/6 raid buffs stays yellow even out of combat when WoW returns secret aura values")
issecretvalue = nil
auras = savedAuras4
inRaidFlag = false
fire("UNIT_AURA", "player"); settle()

-- 6/6 raid buffs -> green, clicking does not spam chat
auras[#auras + 1] = { name = "Prayer of Spirit", dur = 3600, exp = T + 2500 }
auras[#auras + 1] = { name = "Greater Blessing of Wisdom", dur = 1800, exp = T + 1500 }
fire("UNIT_AURA", "player"); settle()
check(rbUi.raidBtn.value.text == "6/6" and rbUi.raidBtn.value.textColor[2] > 0.8 and rbUi.raidBtn.value.textColor[1] < 0.5,
  "6/6 raid buffs turns green")
T = T + 4
sentChat = {}
inRaidFlag = true
rbUi.raidBtn:Click()
check(#sentChat == 1 and sentChat[1].channel == "RAID" and sentChat[1].msg == "JB has all 6 required raid buffs - Thank you!",
  "clicking the raid buffs box at 6/6 thanks the raid")
rbUi.raidBtn:Click(); check(#sentChat == 1, "...once for a double click")
inRaidFlag = false; inGroupFlag = true; T = T + 4; rbUi.raidBtn:Click()
check(#sentChat == 2 and sentChat[2].channel == "PARTY", "...and the party in a party")
inGroupFlag = false; T = T + 4; rbUi.raidBtn:Click()
check(#sentChat == 2 and chat[#chat]:find("All 6/6 raid buffs are active", 1, true), "...and solo it only tells you")

-- combat safety + partial/secret combat aura stability + /w60 buffs toggle
state.combat = true
inRaidFlag = true
local savedAuras = auras
auras = {} -- simulate partial/restricted combat aura read
fire("UNIT_AURA", "player"); settle()
check(not byId.flask.glow.shown and byId.flask.timer.text == "1h44" and rbUi.raidBtn.value.text == "6/6",
  "active Flask and 6/6 raid summary do not flicker if a combat aura scan drops them")
auras = savedAuras
inRaidFlag = false
SlashCmdList.WARLOCKSIXTY("buffs")
check(rbUi.bar.shown, "/w60 buffs waits until combat ends before hiding secure buttons")
state.combat = false
SlashCmdList.WARLOCKSIXTY("buffs debug")
check(WarlockSixtyDB.diag.buffs and WarlockSixtyDB.diag.buffs:find("Flask of Supreme Power", 1, true),
  "/w60 buffs debug prints active buff names and saves them to Diagnostics")
WarlockSixtyDB.diag.buffs = nil
SlashCmdList.WARLOCKSIXTY("buffs")
check(not rbUi.bar.shown and WarlockSixtyDB.opt.raidBuffs == false, "/w60 buffs hides the bar out of combat")
SlashCmdList.WARLOCKSIXTY("buffs")
check(rbUi.bar.shown and WarlockSixtyDB.opt.raidBuffs == true, "/w60 buffs shows it again")

-- close, right-click for the menu, /w60 list, and Steam Deck B (PAD2) / Esc window closing
ui.win.scripts.OnGamePadButtonDown(ui.win, "PAD1")
check(ui.win.shown, "pressing A (PAD1) does not close the checklist")
ui.win.scripts.OnGamePadButtonDown(ui.win, "PAD2")
check(not ui.win.shown, "pressing B (PAD2) closes the checklist window")
jb.minimap:Click()
check(ui.win.shown, "re-opening checklist works after B close")
ui.win.scripts.OnKeyDown(ui.win, "ESCAPE")
check(not ui.win.shown, "pressing Escape also closes the checklist window")
jb.minimap.scripts.OnClick(jb.minimap, "RightButton")
check(jb.panel.shown, "right-clicking JB opens the menu")
jb.openPicker("item")
check(jb.picker.shown, "opening bag picker shows it beside the menu")
jb.panel.scripts.OnGamePadButtonDown(jb.panel, "PAD2")
check(not jb.picker.shown and jb.panel.shown, "pressing B closes the picker first while keeping the JB menu open")
jb.panel.scripts.OnGamePadButtonDown(jb.panel, "PAD2")
check(not jb.panel.shown, "pressing B a second time closes the JB menu")
jb.minimap.scripts.OnClick(jb.minimap, "RightButton")
jb.listButton:Click()
check(ui.win.shown, "the menu's Checklist button opens the checklist")
SlashCmdList.WARLOCKSIXTY("list")
check(not ui.win.shown, "/w60 list toggles it")
SlashCmdList.WARLOCKSIXTY("menu")

-- Mage Portals, an addon of its own, opened from both windows
do
  local bp, cp = jb.portalsButton, ui.portalsBtn
  jb.minimap:Click()
  check(ui.win.shown and cp, "the checklist window has a Mage Portals button")
  cp:Click()
  check(chat[#chat]:find("Restart WoW", 1, true) and ui.win.shown, "not loaded yet: it says to restart WoW, and the window stays")
  local busy = false
  MagePortalsWindow = { shown = false, IsShown = function(self) return self.shown end }
  function MagePortals_Toggle() MagePortalsWindow.shown = not MagePortalsWindow.shown end
  function MagePortals_Busy() return busy end
  cp:Click()
  check(MagePortalsWindow.shown and not ui.win.shown, "it opens Mage Portals, and the checklist makes room")
  MagePortals_Toggle(); busy = true
  jb.minimap.scripts.OnClick(jb.minimap, "RightButton")
  check(jb.panel.shown and bp.text == "Mage Portals: on", "the menu says it's looking")
  bp:Click()
  check(MagePortalsWindow.shown and not jb.panel.shown, "the menu's button opens it too")
  SlashCmdList.WARLOCKSIXTY("portals")
  check(not MagePortalsWindow.shown, "/w60 portals toggles it")
  jb.minimap:Click(); check(cp.text == "Mage Portals: on", "and the checklist says it's looking"); jb.minimap:Click()
  function MagePortals_Report() return "v9 log\nRUN: a \"quoted\" line" end
  local jbEvents
  for _, f in ipairs(frames) do if f.events.PLAYER_LOGOUT and f.events.UPDATE_BINDINGS then jbEvents = f end end
  jbEvents.scripts.OnEvent(jbEvents, "PLAYER_LOGOUT")
  check(WarlockSixtyDB.diag.portals == MagePortals_Report(), "logging out takes the Mage Portals log along")
  check(WarlockSixtyDB.diag.portalsFit ~= nil, "and whether its button fits")
  WarlockSixtyDB.diag.portals, WarlockSixtyDB.diag.portalsFit = nil, nil
  MagePortalsWindow, MagePortals_Toggle, MagePortals_Busy, MagePortals_Report = nil, nil, nil, nil
end

-- right after an update adds files, a /reload runs the new JB.lua without them (WoW reads a new
-- .toc file list only at start-up): JB must say to restart, not fail
ns.checklist = nil
jb.minimap:Click()
check(chat[#chat]:find("Restart WoW", 1, true), "after a /reload that missed new files, JB says to restart WoW")
ns.checklist = cl

-- ---------- sales ledger: every sale counted exactly once, whatever order its signals arrive in ----------
do
  local function copy(v)
    if type(v) ~= "table" then return v end
    local o = {}
    for k, x in pairs(v) do o[k] = copy(x) end
    return o
  end
  local saved = { T = T, days = copy(me.ahDays), items = copy(me.ahItems), sales = copy(me.ahSales), mail = copy(me.ahMail) }
  local R = ns.rules
  local function fresh()
    me.ahDays, me.ahItems, me.ahSales, me.ahMail = {}, {}, {}, {}
    inboxMails = {}
  end
  local function day(t) return me.ahDays[ns.todayKey(t)] or { m = 0, n = 0 } end
  local function visit() fire("MAIL_SHOW"); fire("MAIL_INBOX_UPDATE"); fire("MAIL_CLOSED") end
  local function sold(name) fire("CHAT_MSG_SYSTEM", "A buyer has been found for your auction of " .. name .. ".") end

  -- 1. Two identical sales of the same item: two temp invoices, then two delivered mails.
  fresh()
  T = R.lastDaily(T) + 3 * 3600
  inboxMails = {
    { invoiceType = "seller_temp_invoice", itemName = "Thorium Grenade", buyout = 200000, consignment = 10000, count = 1, daysLeft = 0.03 },
    { invoiceType = "seller_temp_invoice", itemName = "Thorium Grenade", buyout = 200000, consignment = 10000, count = 1, daysLeft = 0.035 },
  }
  visit(); T = T + 60; visit()
  check(day(T).n == 2 and day(T).m == 380000, "two identical temp invoices are two sales, counted once each across visits")
  T = T + 3600
  inboxMails = {
    { invoiceType = "seller", itemName = "Thorium Grenade", money = 190000, count = 1, daysLeft = 29.999 },
    { invoiceType = "seller", itemName = "Thorium Grenade", money = 190000, count = 1, daysLeft = 29.998 },
  }
  visit(); T = T + 60; visit()
  check(day(T).n == 2 and day(T).m == 380000 and #me.ahSales == 2 and me.ahSales[1].m and me.ahSales[2].m,
    "...and when both turn into delivered mails they settle the same two sales, not four")

  -- 2. A mail read on many visits while its daysLeft ticks down never counts twice (no time-bucket edges).
  fresh()
  T = R.lastDaily(T) + 5 * 3600
  local base = T
  inboxMails = { { invoiceType = "seller", itemName = "Arcane Bomb", money = 57000, count = 3, daysLeft = 29.9 } }
  for k = 0, 24 do
    T = base + k * 97 -- reopening about every 1.5 minutes for 40 minutes
    inboxMails[1].daysLeft = 29.9 - (k * 97) / 86400
    visit()
  end
  check(day(T).n == 1 and day(T).m == 57000 and #me.ahMail == 1, "a mail seen on 25 visits as its timer counts down is counted once")
  TakeInboxMoney(1); table.remove(inboxMails, 1)
  visit(); visit()
  check(#me.ahMail == 0 and day(T).n == 1, "once looted, its index entry goes after two visits without it; the sale stays counted")

  -- 3. The chat line can be hidden (secret): the mail alone still records the sale, once.
  fresh()
  T = R.lastDaily(T) + 7 * 3600
  inboxMails = { { invoiceType = "seller_temp_invoice", itemName = "Mithril Tube", buyout = 30000, consignment = 1500, count = 1, daysLeft = 0.04 } }
  visit()
  T = T + 3600
  inboxMails = { { invoiceType = "seller", itemName = "Mithril Tube", money = 28500, count = 1, daysLeft = 29.99 } }
  visit()
  check(day(T).n == 1 and day(T).m == 28500, "with no chat line, the temp invoice and then the mail record one sale at the exact amount")

  -- 4. A mail for yesterday's sale, read after the daily reset, fixes yesterday only.
  fresh()
  local reset = R.nextDaily(T)
  T = reset - 300
  sold("Thorium Grenade") -- 5 minutes before reset
  local yKey = ns.todayKey(T)
  T = reset + 600
  sold("Thorium Grenade") -- today
  local mToday = ns.itemAhMetrics(15993, T)
  T = reset + 3300
  inboxMails = { { invoiceType = "seller", itemName = "Thorium Grenade", money = 195000, count = 1, daysLeft = 29.99 } }
  visit()
  local mAfter = ns.itemAhMetrics(15993, T)
  check(mToday.sold == 1 and mAfter.sold == 1 and mAfter.rev == mToday.rev,
    "a late mail for yesterday's sale leaves today's per-item counters alone (was: reset them to yesterday)")
  check(me.ahDays[yKey].n == 1 and me.ahDays[yKey].m == 195000 and day(T).n == 1,
    "...and settles yesterday's sale at the exact amount on yesterday's row")

  -- 5. Saved data from addon 1.8.3: pending sales and mail fingerprints carry over, nothing is recounted.
  fresh()
  T = R.lastDaily(T) + 9 * 3600
  local dk = ns.todayKey(T)
  me.ahDays[dk] = { s = 0, m = 95000, n = 1 }
  me.ahPending = { { name = "Runecloth Bag", itemId = 14156, qty = 1, rev = 95000, cost = 45000, day = dk, t = T - 600, qtyAdjusted = true } }
  local sentAt = T - 864
  me.ahSeenMail = { [("tmp:Runecloth Bag:Buyer:95000:1:%d:1"):format(math.floor((T - 600) / 3600))] = T - 600 }
  me.ahSales, me.ahMail = nil, nil
  ns.migrateLedger()
  check(me.ahPending == nil and me.ahSeenMail == nil and #me.ahSales == 1 and #me.ahMail == 1,
    "1.8.3's ahPending/ahSeenMail are converted to sale records and mail-index entries")
  inboxMails = { { invoiceType = "seller_temp_invoice", itemName = "Runecloth Bag", buyout = 100000, consignment = 5000, count = 1, daysLeft = 0.03 } }
  visit()
  check(day(T).n == 1 and day(T).m == 95000, "after the update, the temp invoice an old version already counted isn't counted again")
  inboxMails = { { invoiceType = "seller", itemName = "Runecloth Bag", money = 95000, count = 1, daysLeft = 30 - (T - sentAt) / 86400 } }
  T = T + 3600
  visit()
  check(day(T).n == 1 and day(T).m == 95000, "...and its delivered mail settles that same sale")

  -- 6. WoW gives a mail's buyer as "" until its invoice loads. Up to 1.9.0 the buyer was part of the
  --    mail's key, so the same mail read before and after counted as two sales (JB's ledger doubled).
  fresh()
  T = R.lastDaily(T) + 11 * 3600
  inboxMails = {
    { invoiceType = "seller", itemName = "Thorium Grenade", money = 190000, count = 1, daysLeft = 29.99, playerName = "" },
    { invoiceType = "seller_temp_invoice", itemName = "Arcane Bomb", buyout = 60000, consignment = 3000, count = 3, daysLeft = 0.03, playerName = "" },
  }
  fire("MAIL_SHOW"); fire("MAIL_INBOX_UPDATE")
  inboxMails[1].playerName, inboxMails[2].playerName = "Buyer One", "Buyer Two"
  T = T + 2; fire("MAIL_INBOX_UPDATE"); fire("MAIL_CLOSED")
  T = T + 60; visit()
  check(day(T).n == 2 and day(T).m == 190000 + 57000 and #me.ahSales == 2 and #me.ahMail == 2,
    "a mail read before and after its buyer loads is one sale, not two")

  -- 7. Saved data from 1.9.0 with those doubles: each mail has an unnamed and a named index entry and
  --    two booked records (or, once pruned, only the doubled day total). The update takes one back out.
  fresh()
  T = R.lastDaily(T) + 13 * 3600
  dk = ns.todayKey(T)
  local function rec(name, t, rv, uc, extra)
    local r = { nm = name, q = 1, t = t, d = dk, rv = rv, rq = 4, uc = uc, m = true, ad = true, br = rv, bc = uc, bn = 1 }
    for k, v in pairs(extra or {}) do r[k] = v end
    return r
  end
  local s1, s2, s3 = T - 7200, T - 6000, T - 3000 -- three grenade sales; the first also seen as Sold
  me.ahSales = {
    rec("Thorium Grenade", s1 - 400, 190000, 50000, { a = "111" }), rec("Thorium Grenade", s1, 190000, 50000),
    rec("Thorium Grenade", s2, 190000, 50000), rec("Thorium Grenade", s2, 190000, 50000),
    rec("Thorium Grenade", s3, 190000, 50000), rec("Thorium Grenade", s3 + 1, 190000, 50000),
    rec("Mithril Tube", T - 100, 28500, 10000), -- counted once (its buyer had loaded): stays
    rec("Arcane Bomb", T - 23400, 60000, 10000), -- an earlier, single Arcane Bomb sale: stays
    -- doubled, and the item's saved name has since changed to its recipe's name
    rec("Gnomish Alarm-O-Bot", T - 4000, 81050, 54998, { i = 99001 }), rec("Gnomish Alarm-O-Bot", T - 4000, 81050, 54998, { i = 99001 }),
  }
  me.itemNames = me.itemNames or {}
  me.itemNames["99001"] = "Alarm-O-Bot"
  me.ahDays[dk] = { s = 20000, m = 6 * 190000 + 2 * 57000 + 28500 + 60000 + 2 * 81050, n = 12,
    by = { ["Thorium Grenade"] = 6 * 140000, ["Arcane Bomb"] = 2 * 27000 + 50000, ["Mithril Tube"] = 18500,
      ["Gnomish Alarm-O-Bot"] = 2 * 26052 } }
  local A = 30 * 86400
  me.ahMail = {
    { k = "seller|Thorium Grenade||190000|1", a = s1 + A, v = 0 }, { k = "seller|Thorium Grenade|Buyer A|190000|1", a = s1 + A + 3, v = 0 },
    { k = "seller|Thorium Grenade||190000|1", a = s2 + A, v = 0 }, { k = "seller|Thorium Grenade|Buyer B|190000|1", a = s2 + A, v = 0 },
    { k = "seller|Thorium Grenade||190000|1", a = s3 + A, v = 0 }, { k = "seller|Thorium Grenade|Buyer C|190000|1", a = s3 + A + 1, v = 0 },
    { k = "seller|Arcane Bomb||57000|3", a = T - 9000 + A, v = 0 }, { k = "seller|Arcane Bomb|Buyer D|57000|3", a = T - 9000 + A, v = 0 },
    { k = "seller|Mithril Tube|Buyer E|28500|1", a = T - 100 + A, v = 0 },
    { k = "seller|Arcane Bomb|Buyer F|60000|1", a = T - 23400 + A, v = 0 },
    { k = "seller|Gnomish Alarm-O-Bot||81050|1", a = T - 4000 + A, v = 0 }, { k = "seller|Gnomish Alarm-O-Bot|Buyer G|81050|1", a = T - 4000 + A, v = 0 },
  }
  ns.migrateLedger()
  local d7 = me.ahDays[dk]
  local grenades, keepsSold = 0, false
  for _, r in ipairs(me.ahSales) do
    if r.nm == "Thorium Grenade" then grenades = grenades + 1; keepsSold = keepsSold or r.a == "111" end
  end
  local m7 = 3 * 190000 + 57000 + 28500 + 60000 + 81050
  check(d7.n == 7 and d7.m == m7 and d7.s == 20000,
    "1.9.0's doubled sales are taken back out of the day: 7 sales, not 12; spending untouched")
  check(grenades == 3 and keepsSold and #me.ahSales == 6 and d7.by["Thorium Grenade"] == 3 * 140000 and d7.by["Mithril Tube"] == 18500,
    "...one record per sale is left (the one also seen as Sold is kept), and per-item profit follows")
  check(d7.by["Gnomish Alarm-O-Bot"] == 26052 and d7.by["Alarm-O-Bot"] == nil,
    "...taken off the name the sale was booked under, even after the item's saved name changed")
  check(d7.by["Arcane Bomb"] == 50000 + 27000,
    "...and a double whose records were pruned uses the cost booked on the item's remaining sale")
  check(#me.ahMail == 7 and not me.ahMail[1].k:find("Buyer"), "...and the mail index keeps one buyer-free entry per mail")
  inboxMails = {
    { invoiceType = "seller", itemName = "Thorium Grenade", money = 190000, count = 1, daysLeft = 30 - (T - s1) / 86400, playerName = "Buyer A" },
    { invoiceType = "seller", itemName = "Thorium Grenade", money = 190000, count = 1, daysLeft = 30 - (T - s2) / 86400, playerName = "" },
    { invoiceType = "seller", itemName = "Arcane Bomb", money = 57000, count = 3, daysLeft = 30 - 9000 / 86400 },
  }
  visit(); ns.migrateLedger()
  check(me.ahDays[dk].n == 7 and me.ahDays[dk].m == m7,
    "...after which those mails, named or not, aren't counted again, and the repair doesn't run twice")

  T = saved.T
  me.ahDays, me.ahItems, me.ahSales, me.ahMail = saved.days, saved.items, saved.sales, saved.mail
  inboxMails = {}
end

-- ---------- frame-time budget: bursts of events must not each redo the expensive work ----------
do
  local rb = ns.raidBuffs.ui()
  check(rb.bar.shown, "raid buffs bar is shown for the event-burst checks")
  local realWE, realExists = GetWeaponEnchantInfo, UnitExists
  local refreshes, groupReads = 0, 0
  GetWeaponEnchantInfo = function() refreshes = refreshes + 1; return realWE() end
  UnitExists = function(u) if tostring(u):find("^raid") then groupReads = groupReads + 1 end; return realExists(u) end
  inRaidFlag = true
  fire("GROUP_ROSTER_UPDATE"); settle()
  refreshes, groupReads = 0, 0
  T = T + 1
  -- One frame of a raid fight: 30 aura changes and 10 global cooldowns at the same moment.
  for _ = 1, 30 do fire("UNIT_AURA", "player") end
  for _ = 1, 10 do fire("SPELL_UPDATE_COOLDOWN") end
  check(refreshes == 1, "a burst of 40 aura/cooldown events refreshes the raid buffs bar once straight away (got " .. refreshes .. ")")
  settle()
  check(refreshes == 2, "...and once more just after, so the bar ends up current (got " .. refreshes .. ")")
  check(groupReads <= 40, "the 40-person Soulstone scan runs at most once for the whole burst (read " .. groupReads .. " raid units)")
  groupReads = 0
  T = T + 1
  fire("UNIT_AURA", "player"); settle()
  check(groupReads == 0, "a second later the raid's auras aren't read again (cached for 5 seconds)")
  T = T + 5
  fire("UNIT_AURA", "player"); settle()
  check(groupReads == 40, "after 5 seconds the Soulstone scan reads the raid again")
  inRaidFlag = false
  fire("GROUP_ROSTER_UPDATE"); settle()
  GetWeaponEnchantInfo, UnitExists = realWE, realExists

  -- QUEST_LOG_UPDATE fires on every bit of quest progress: it must not walk the completed-quest history.
  local realAll = C_QuestLog.GetAllCompletedQuestIDs
  local historyWalks = 0
  C_QuestLog.GetAllCompletedQuestIDs = function() historyWalks = historyWalks + 1; return realAll() end
  local savedFH = me.ev.fieldhonor
  me.ev.fieldhonor = nil -- a weekly not done yet this week, so its quest ID is still being looked for
  for _ = 1, 20 do T = T + 4; fire("QUEST_LOG_UPDATE") end
  check(historyWalks == 0, "20 quest-log updates never walk the whole completed-quest history (walked " .. historyWalks .. ")")
  C_QuestLog.GetAllCompletedQuestIDs = realAll
  me.ev.fieldhonor = savedFH

  -- Crafting fires TRADE_SKILL_UPDATE / LIST_UPDATE over and over: they share one recipe rescan.
  local realCount = GetNumTradeSkills
  local rescans = 0
  GetNumTradeSkills = function() rescans = rescans + 1; return realCount() end
  settle(); rescans = 0
  for _ = 1, 10 do fire("TRADE_SKILL_UPDATE"); fire("TRADE_SKILL_LIST_UPDATE") end
  local beforeSettle = rescans
  settle()
  check(beforeSettle == 0 and rescans >= 1 and rescans <= 3,
    "20 trade-skill update events share one recipe rescan (" .. rescans .. " list reads)")
  GetNumTradeSkills = realCount

  -- The checklist window redraws once for a burst of game changes, not once per change.
  local cw = cl.ui().win
  if not cw.shown then cl.toggle() end
  settle()
  local footer = cl.ui().foot.text
  for _ = 1, 10 do fire("BAG_UPDATE_DELAYED") end
  for _ = 1, 5 do fire("UPDATE_FACTION") end
  local queued = #timers
  settle()
  check(queued >= 1 and queued <= 3, "15 bag/reputation updates with the checklist open queue one redraw, not 15 (queued " .. queued .. " timers)")
  check(cl.ui().foot.text == footer, "the checklist still shows the same footer after the batched redraw")
  cl.toggle()
end

-- ---------- secret values (game build 1.60.1) ----------
-- WoW hands some cooldowns and system chat lines to addons as "secret" values: type() says number
-- or string, but comparing, indexing or doing arithmetic on one throws. Model that with tables whose
-- every operation errors, and a type() that lies the way the game's does.
do
  local kinds = setmetatable({}, { __mode = "k" })
  local function boom() error("attempt to use a secret value (simulated)", 2) end
  local SECRET = { __index = boom, __newindex = boom, __lt = boom, __le = boom, __concat = boom, __len = boom,
    __add = boom, __sub = boom, __mul = boom, __div = boom, __unm = boom, __call = boom }
  local function secret(kind) local s = setmetatable({}, SECRET); kinds[s] = kind; return s end
  local realType = type
  type = function(v) return kinds[v] or realType(v) end
  issecretvalue = function(v) return kinds[v] ~= nil end

  local errs = WarlockSixtyDB.diag.errs
  WarlockSixtyDB.diag.errs = {}
  local mc = me.mooncloth
  local savedProf, savedCd, savedT = tradeProf, GetSpellCooldown, T
  tradeProf = "Engineering" -- Tailoring window closed: the spell-cooldown fallback is used
  local cdCalls = 0
  GetSpellCooldown = function() cdCalls = cdCalls + 1; return secret("number"), secret("number"), 1 end
  T = T + 60
  fire("SPELL_UPDATE_COOLDOWN")
  fire("SPELL_UPDATE_COOLDOWN")
  fire("SPELL_UPDATE_COOLDOWN")
  local burstCalls = cdCalls
  fire("CHAT_MSG_SYSTEM", secret("string"))
  fire("UNIT_SPELLCAST_SUCCEEDED", "player", secret("string"), secret("number"))
  check(me.mooncloth == mc and me.mooncloth.readyAt == mc.readyAt,
    "a hidden Mooncloth cooldown keeps the last known timer (no false READY)")
  check(burstCalls == 1, "a burst of SPELL_UPDATE_COOLDOWN rechecks Mooncloth once, not every global cooldown")
  local before = cdCalls
  T = T + 31
  fire("SPELL_UPDATE_COOLDOWN")
  check(cdCalls == before + 1, "Mooncloth is rechecked again 30 seconds later")
  T = savedT -- keep the fixture's timestamps stable
  jb.minimap:Click(); jb.minimap:Click() -- the JB menu rechecks Mooncloth too
  local n = 0
  for k in pairs(WarlockSixtyDB.diag.errs) do n = n + 1; print("     unexpected error: " .. k) end
  check(n == 0, "secret cooldowns, chat lines and spell IDs are skipped without errors")

  tradeProf, GetSpellCooldown = savedProf, savedCd
  type, issecretvalue = realType, nil
  WarlockSixtyDB.diag.errs = errs
end

-- ---------- log out, and into a level 11 Hunter alt (WoW loads every addon file again) ----------
do
  local warlockChecks = WarlockSixtyDB.checks
  local errsBefore = {}
  -- Diagnostics are the last character's: logging back onto the Warlock writes them again, so the
  -- fixture keeps the Warlock's after this session.
  local warlockDiag = {}
  for k, v in pairs(WarlockSixtyDB.diag) do warlockDiag[k] = v end
  for k in pairs(WarlockSixtyDB.diag.errs) do errsBefore[k] = true end
  local warlockBefore = {}
  for k, v in pairs(warlockChecks or {}) do warlockBefore[k] = v end
  for k in pairs(frames) do frames[k] = nil end
  UnitName = function(u) if u == "pet" then return "Snort" end return "Testhunt" end
  UnitClass = function() return "Hunter", "HUNTER" end
  UnitLevel = function() return 11 end
  local known = { [13163] = true, [13165] = true, [883] = true, [982] = true, [6991] = true, [1515] = true }
  IsPlayerSpell = function(id) return known[id] == true end
  local doneQ = { [749] = true, [99079] = true, [99081] = true, [99101] = true, [770] = true, [769] = true }
  C_QuestLog.IsQuestFlaggedCompleted = function(q) return doneQ[q] == true end
  -- the pet
  local pet = { out = false, dead = false, happy = 3, hp = 100 }
  UnitExists = function(u) return u == "player" or (u == "pet" and pet.out) end
  UnitIsDead = function(u) return u == "pet" and pet.out and pet.dead end
  GetPetHappiness = function() if pet.out then return pet.happy end end
  UnitHealth = function(u) return u == "pet" and pet.hp or 100 end
  UnitHealthMax = function() return 100 end
  -- the bow, arrows and food: [id] = { name, classID, subclassID, itemLevel, reqLevel, tooltip line }
  local items = {
    [2504] = { "Worn Shortbow", 2, 2, 5, 1 },
    [2508] = { "Old Blunderbuss", 2, 3, 5, 1 },
    [2512] = { "Rough Arrow", 6, 2, 5, 1 },
    [2515] = { "Sharp Arrow", 6, 2, 15, 10 },
    [2516] = { "Light Shot", 6, 3, 5, 1 },
    [4592] = { "Longjaw Mud Snapper", 0, 5, 5, 1, "Use: Restores 243 health over 21 sec." },
    [2680] = { "Spiced Wolf Meat", 0, 5, 5, 1, "Use: Restores 61 health over 15 sec. If you spend at least 10 seconds eating you will become well fed and gain 2 Stamina and Spirit for 15 min." },
    [900001] = { "Test Attack Power Ribs", 0, 5, 10, 5, "Use: Restores 243 health over 21 sec. If you spend at least 10 seconds eating you will become well fed and gain 8 Attack Power for 15 min." },
    [900002] = { "Test Agility Jerky", 0, 5, 10, 5, "Use: Restores 243 health over 21 sec. If you spend at least 10 seconds eating you will become well fed and gain 4 Agility for 15 min." },
    [13928] = { "Grilled Squid", 0, 5, 45, 35, "Use: Restores 874 health over 27 sec. If you spend at least 10 seconds eating you will become well fed and gain 10 Agility for 10 min." },
    [117] = { "Tough Jerky", 0, 5, 5, 1, "Use: Restores 61 health over 18 sec." },
    [2287] = { "Haunch of Meat", 0, 5, 15, 5, "Use: Restores 243 health over 21 sec." },
    [4540] = { "Tough Hunk of Bread", 0, 5, 5, 1, "Use: Restores 61 health over 18 sec." },
  }
  local gear = { [18] = 2504, [0] = 2512 }
  GetInventoryItemID = function(_, slot) return gear[slot] end
  GetItemInfoInstant = function(id) local i = items[id]; if i then return id, "", "", "", 130000 + id, i[2], i[3] end end
  local realItemInfo = GetItemInfo
  GetItemInfo = function(id) local i = items[id]; if i then return i[1], "", 1, i[4], i[5] end return realItemInfo(id) end
  C_TooltipInfo = { GetItemByID = function(id)
    local i = items[id]
    if i then return { lines = { { leftText = i[1] }, { leftText = i[6] or "" } } } end
  end }
  local hunterBags = { 2512, 2515, 4592, 2680, 900001, 900002, 13928, 117, 2287, 4540 }
  for k in pairs(bagSlots) do bagSlots[k] = nil end
  for k, id in ipairs(hunterBags) do bagSlots[k] = id end
  bags[2512], bags[2515], bags[4592], bags[2680], bags[900001], bags[900002], bags[13928] = 100, 150, 5, 4, 3, 2, 6
  bags[117], bags[2287], bags[4540] = 10, 4, 7
  -- the pet eats meat and fish (not bread); it's level 11
  GetPetFoodTypes = function() if pet.out then return "Meat", "Fish" end end
  local realUnitLevel = UnitLevel
  UnitLevel = function(u) if u == "pet" then return pet.out and 11 or 0 end return realUnitLevel(u) end
  auras = {}
  -- professions: Leatherworking 100 (cap 150), Enchanting 75 at its Apprentice cap
  local hprofs = { { "Leatherworking", 133611, 100, 150 }, { "Enchanting", 136244, 75, 75 } }
  GetProfessionInfo = function(i) local p = hprofs[i]; if p then return p[1], p[2], p[3], p[4] end end
  bags[2318], bank[2319] = 30, 50 -- Light Leather in the bags, Medium Leather in the bank

  local hns = {}
  for line in io.lines(dir .. "/WarlockSixty.toc") do
    line = line:gsub("\r$", "")
    if line:match("%.lua$") then assert(loadfile(dir .. "/" .. line))("WarlockSixty", hns) end
  end
  -- nameplate range: this client refuses more than 41 yards; the Hunter logs in mid-fight
  local cvars, gcv = { nameplateMaxDistance = "20" }, GetCVar, 0
  GetCVar = function(k) if cvars[k] then return cvars[k] end return gcv(k) end
  SetCVar = function(k, v) if k == "nameplateMaxDistance" and tonumber(v) > 41 then return end cvars[k] = v end
  -- an update: what went wrong in the last version is kept for Diagnostics
  WarlockSixtyDB.diag = { errsFor = "1.0.0", errs = { old = { n = 2, msg = "old addon error" } }, luaErrs = { { n = 3, msg = "old lua error" } } }
  local writes = 0
  local set = SetCVar
  SetCVar = function(k, v) writes = writes + 1; return set(k, v) end
  fire("ADDON_LOADED", "WarlockSixty")
  fire("PLAYER_LOGIN")
  fire("PLAYER_ENTERING_WORLD")
  settle()
  do
    local d = WarlockSixtyDB.diag
    check(next(d.errs) == nil and d.luaErrs == nil and d.errsFor ~= "1.0.0" and d.before.v == "1.0.0" and d.before.errs.old.n == 2 and d.before.luaErrs[1].n == 3,
      "an update starts a clean error list but keeps the last version's")
    ScriptErrorsFrame:DisplayMessageInternal("Blizzard_Y.lua:2: blocked", 1, "stack line one\n  stack line two")
    check(d.luaErrs[1].s == "stack line one stack line two", "a new Lua error is saved with where it came from")
    d.luaErrs = nil
  end
  check(cvars.nameplateMaxDistance == "20" and writes == 0, "the addon changes no game settings while you play")
  WarlockSixtyDB.platesMax = 20 -- (1.19.1 could save this at a logout where the game refused the change)
  local function saidPlates() local n, last = 0, nil; for _, m in ipairs(chat) do if m:lower():find("nameplate range", 1, true) then n = n + 1; last = m end end return n, last end
  local function readout() return hns.checklist.ui().plateText.text.text end
  local base = saidPlates()
  state.combat = true; for _ = 1, 4 do hns.checklist.toggle() end; state.combat = false
  local said, last = saidPlates()
  check(cvars.nameplateMaxDistance == "20" and writes == 0 and said == base + 1 and last:find("20 yards. It can't be changed in combat", 1, true),
    "opening the checklist in combat doesn't either, and says once why")
  hns.checklist.toggle()
  check(readout() == "Nameplates: |cff7ee35f41 yd (max)|r", "the checklist header shows the nameplate range")
  check(cvars.nameplateMaxDistance == "41" and WarlockSixtyDB.diag.plates:find("^41 yd %(raised from 20%)") and WarlockSixtyDB.platesTop == 41
    and WarlockSixtyDB.platesMax == nil and chat[#chat]:find("Nameplate range set to the max: 41 yards (it was 20)", 1, true),
    "opening the checklist raises the nameplate range to the most the game takes (60 refused, 41 kept), and says so")
  cvars.nameplateMaxDistance, writes = "20", 0
  fire("CVAR_UPDATE", "nameplateMaxDistance", "20")
  check(readout() == "Nameplates: |cffff993320 yd|r", "...as it is now, also when something lowers it while it's open")
  said = saidPlates()
  hns.checklist.toggle(); hns.checklist.toggle(); hns.checklist.toggle()
  check(writes == 0 and saidPlates() == said, "...only the first time you open it, so it's one change and one message per login")
  hns.hunter.map.widenPlates() -- (what PLAYER_LOGOUT runs; the event itself is fired at the end)
  check(cvars.nameplateMaxDistance == "41" and writes == 1, "logging out raises it too, straight to the number the game took")
  writes = 0
  hns.hunter.map.widenPlates()
  check(writes == 0, "...and not when it's already there")
  -- the next logins: each loads the addon's file afresh
  do
    local db, orig = WarlockSixtyDB, SetCVar
    local function login(range, top)
      cvars.nameplateMaxDistance, db.platesTop, writes = range, top, 0
      local t = setmetatable({ hunt = false, hunter = false }, { __index = hns })
      local before = {}
      for k in pairs(frames) do before[k] = true end
      assert(loadfile(dir .. "/Hunter.lua"))("WarlockSixty", t)
      for k in pairs(frames) do if not before[k] then frames[k] = nil end end -- (its events aren't wanted here)
      t.hunter.map.widenPlates(true)
      return select(2, saidPlates())
    end
    check(login("41", 41):find("already at the max: 41 yards", 1, true) and writes == 0, "already at the max, it says so and changes nothing")
    check(login("20", 41):find("set to the max: 41 yards (it was 20)", 1, true) and writes == 1, "put back by WoW, one change sets it again")
    SetCVar = function() writes = writes + 1 end
    check(login("20", 41):find("WoW refused", 1, true), "refused, it says that")
    check(login("20", nil):find("still 20 yards", 1, true) and db.platesTop == nil, "...and a refusal isn't remembered as the most WoW can do")
    cvars.nameplateShowEnemies = "0"
    check(login("41", 41):find("press V", 1, true), "with enemy nameplates off it adds that")
    cvars.nameplateShowEnemies = nil
    SetCVar, db.platesTop, cvars.nameplateMaxDistance = orig, 41, "41"
  end
  GetCVar, SetCVar = gcv, nil
  local hunt = WarlockSixtyDB.chars["Testhunt - Forever"]
  check(hunt and hunt.class == "HUNTER" and hunt.ev["spell:tamebeast"] and not hunt.ev["spell:dreadsteed"],
    "the Hunter alt gets its own record, and knowing Tame Beast is recorded (no Warlock spells)")
  check(hunt.qdone[749] and hunt.qdone[99101] and hunt.qdone[769] and not hunt.qdone[751],
    "at login the route's quests the game already has as completed are counted")

  -- craft and disenchant: Leatherworking recipes priced as shards after a Full Scan
  local function deTest()
    local de = hns.de
    check(de.LISTED == 24 and de.shardOf("Mender's Leather Shoes") == 11177 and de.shardOf("Mender\226\128\153s leather shoulders") == 11178
      and de.shardOf("Totemic Leather Helm") == 11084 and de.shardOf("Runecloth Bag") == nil, "the 24 crafts from the guide each have their shard")
    for _, w in ipairs({ false, true }) do
      for q = 2, 3 do
        for ilvl = 5, 65 do
          local sum = 0
          for _, o in ipairs(de.outcomes("x", q, ilvl, w)) do sum = sum + o.p; assert(de.NAMES[o.id] and o.lo <= o.hi) end
          if math.abs(sum - 1) > 0.0001 then error("chances don't add up to 1 at item level " .. ilvl) end
        end
      end
    end
    check(de.outcomes("x", 1, 30) == nil and de.outcomes("x", 3, 3) == nil and de.outcomes("x", 3, 70) == nil, "whites and unknown levels can't be told")
    -- { Dream Dust 75% x2-5, Lesser Eternal 20% x1-2, Small Brilliant 5% } at 1s, 10s and 1g
    local pr = { [11176] = 100, [16202] = 1000, [14343] = 10000 }
    local mean, spread = de.value(de.outcomes("x", 2, 52), function(id) return pr[id] end)
    check(math.abs(mean - (0.75 * 350 + 0.20 * 1500 + 0.05 * 10000)) < 0.01 and spread > 2000, "a green's worth is the average over its chances")
    check(de.value(de.outcomes("x", 2, 52), function(id) return id ~= 11176 and pr[id] or nil end) == nil, "no price for the likely result: not priced")

    local function g(n) return n * 10000 end
    local L = { -- [id] = { name, quality, ilvl, class, bind }
      [990001] = { "Mender's Leather Shoulder", 3, 48, 4, 1 }, [990002] = { "Totemic Leather Helm", 3, 28, 4, 1 },
      [990003] = { "Skulker's Leather Shoes", 3, 44, 4, 2 }, [990004] = { "Test Leather Gloves", 2, 52, 4, 2 },
      [990005] = { "Test Armor Kit", 1, 40, 0, 0 }, [990006] = { "Warden's Leather Shoulder", 3, 48, 4, 1 },
      [4304] = { "Thick Leather", 1, 40, 7, 0 }, [8343] = { "Heavy Silken Thread", 1, 40, 7, 0 },
      [11178] = { "Large Radiant Shard", 3, 50, 7, 0 },
    }
    local gi, gii, price, vend, prof, mats, hist = GetItemInfo, GetItemInfoInstant, aucPrices, vendorPrices, tradeProf, tradeRecipes, aucHistory
    GetItemInfo = function(id) local i = L[id]; if i then return i[1], "", i[2], i[3], 1, "", "", 1, "", 1, 0, i[4], 0, i[5] end return gi(id) end
    GetItemInfoInstant = function(id) local i = L[id]; if i then return id, "", "", "", 1, i[4], 0 end return gii(id) end
    local auc = Auctionator
    Auctionator = { API = { v1 = {
      GetAuctionPriceByItemID = function(_, id) return aucPrices[id] end, GetVendorPriceByItemID = function(_, id) return vendorPrices[id] end,
      GetAuctionAgeByItemID = function() return 0 end,
      ConvertToSearchString = function(_, term) return term.searchString end, CreateShoppingList = function() end,
    } } }
    aucPrices = { [4304] = 1000, [8343] = 9000, [11178] = g(8), [11177] = g(3), [11084] = 5000, [11176] = 100, [16202] = 1000, [14343] = g(10), [990003] = g(5) }
    vendorPrices, aucHistory = { [8343] = 2000 }, {}
    local function rec(id, n) return { name = L[id][1], kind = "optimal", outId = id, yield = 1, mats = { { 4304, n, "Thick Leather" }, { 8343, 1, "Heavy Silken Thread" } } } end
    tradeRecipes = { Leatherworking = { rec(990001, 20), rec(990002, 10), rec(990003, 8), rec(990004, 1), rec(990005, 1) } }
    tradeProf = "Leatherworking"
    fire("TRADE_SKILL_SHOW"); settle()
    check(hunt.recipes.L and hunt.recipes.L:find("990001", 1, true) and not hunt.recipes.L:find("990005", 1, true),
      "opening Leatherworking saves the armour recipes with the game's own materials, soulbound ones too, and no armor kits")
    hunt.recipes.LN = "990006:1:4304x20,8343x1"
    SlashCmdList.WARLOCKSIXTY("profit"); settle()
    local picks = hunt.dePicks
    -- 10 shoulders: leather 10 x 20 x 10s + thread 10 x 20s (vendor) = 22g; 10 Large Radiant at 8g less 5% = 76g
    check(picks[1].name == "Mender's Leather Shoulder" and picks[1].cost == g(22) and picks[1].rev == g(76) and picks[1].profit == g(54)
      and picks[1].out == "10 Large Radiant Shard" and picks[1].low == nil, "10 crafts cost their materials and sell as 10 shards, less the AH cut")
    check(#picks[1].ah == 1 and picks[1].ah[1] == "Thick Leather" and picks[1].ahq[1] == 200, "the vendor's thread isn't on the AH list")
    check(picks[2].name == "Skulker's Leather Shoes" and picks[2].whole == math.floor(g(5) * 0.95), "it says when the item sells for more than its shards")
    local green, learn, helm
    for _, p in ipairs(picks) do
      if p.name == "Test Leather Gloves" then green = p elseif p.learn then learn = p elseif p.name == "Totemic Leather Helm" then helm = p end
    end
    check(green and green.low and green.low < green.profit and green.out:find("~26 Dream Dust, ~3 Lesser Eternal Essence, ~0.5 Small Brilliant Shard", 1, true),
      "a green says what 10 give on average, and what an unlucky batch makes")
    check(learn and learn.name == "Warden's Leather Shoulder" and not helm, "a recipe worth learning is listed apart, and one that loses money isn't")
    check(hunt.deNote:find("Best mix", 1, true) and hunt.deNote:find("Mender's Leather Shoulder", 1, true) and hunt.deNote:find("Skulker's", 1, true),
      "the best mix takes one craft per shard")
    -- sold: a Large Radiant Shard cost a tenth of 10 shoulders (2g 20s), so it isn't booked as pure profit
    fire("CHAT_MSG_SYSTEM", "A buyer has been found for your auction of Large Radiant Shard."); settle()
    local m = hunt.ahItems and hunt.ahItems["11178"]
    check(m and hns.itemAhMetrics(11178).sold == 1 and hns.itemAhMetrics(11178).cost == 22000, "a sold shard is booked at what its craft cost")
    hunt.ahItems, hunt.ahDays, hunt.ahMail, hunt.ahSales = nil, nil, nil, nil
    hns.checklist.toggle()
    local r = hns.checklist.ui().rows["de-990001"]
    check(r and r.title.text:find("10x Mender's Leather Shoulder (+54g)", 1, true) and r.detail.text:find("10 Large Radiant Shard", 1, true), "the checklist shows it")
    hns.checklist.toggle()
    -- updated with WoW running: /reload doesn't load a new file, so Disenchant.lua isn't there yet
    do
      local keepDe, before = hns.de, 0
      for _ in pairs(WarlockSixtyDB.diag.errs) do before = before + 1 end
      hns.de = nil
      fire("TRADE_SKILL_SHOW"); SlashCmdList.WARLOCKSIXTY("profit"); hns.checklist.toggle(); hns.checklist.toggle(); settle()
      local after = 0
      for _ in pairs(WarlockSixtyDB.diag.errs) do after = after + 1 end
      check(after == before and hunt.deNote:find("Quit WoW", 1, true), "without the new file it asks for a restart instead of erroring")
      hns.de = keepDe
    end
    aucPrices[11178], aucPrices[11177], aucPrices[14343], aucPrices[16202] = 100, 100, 1, 1
    SlashCmdList.WARLOCKSIXTY("profit"); settle()
    check(#hunt.dePicks == 0 and hunt.deNote:find("None of the 4 crafts priced makes a profit", 1, true), "when nothing pays, it says so and what came closest")
    -- the modern recipe API: a listed craft you haven't learned is saved apart, any other unlearned one isn't
    hunt.recipes = nil
    local modern = { [1] = { 990001, true }, [2] = { 990006, false }, [3] = { 990004, false } }
    local keepUI, classic = C_TradeSkillUI, GetNumTradeSkills
    C_TradeSkillUI = {
      GetBaseProfessionInfo = function() return { professionName = "Classic Leatherworking" } end,
      GetAllRecipeIDs = function() return { 1, 2, 3 } end,
      GetRecipeInfo = function(r) return { recipeID = r, name = L[modern[r][1]][1], learned = modern[r][2] } end,
      GetRecipeSchematic = function(r) return { recipeID = r, name = L[modern[r][1]][1], outputItemID = modern[r][1], quantityMin = 1, quantityMax = 1,
        reagentSlotSchematics = { { reagents = { { itemID = 4304 } }, quantityRequired = 20, reagentType = 1, required = true } } } end,
    }
    GetNumTradeSkills = nil
    fire("TRADE_SKILL_SHOW"); settle()
    check(hunt.recipes.L == "990001:1:4304x20" and hunt.recipes.LN == "990006:1:4304x20", "listed crafts you haven't learned are saved apart from the ones you know")
    C_TradeSkillUI, GetNumTradeSkills = keepUI, classic
    hunt.recipes, hunt.dePicks, hunt.deNote, hunt.profitsAt, hunt.itemNames = nil, nil, nil, nil, nil
    Auctionator = auc
    GetItemInfo, GetItemInfoInstant, aucPrices, vendorPrices, tradeProf, tradeRecipes, aucHistory = gi, gii, price, vend, prof, mats, hist
  end
  deTest()

  -- the checklist shows the Hunter route instead of the level 60 list
  hns.checklist.toggle()
  local hui = hns.checklist.ui()
  local hrows = hui.rows
  check(hui.hunter and hrows["h-mulgore"] and hrows["h-tame"] and not hrows.dreadsteed and not hrows.bg and not hrows.m0sim00001
    and hui.heads.daily and not hui.heads.weekly and hui.heads.once,
    "on a Hunter the checklist is the leveling route and craft-and-disenchant: no Warlock items, no page tasks, no weekly")
  local mulgore = hrows["h-mulgore"]
  local _, takeTotal = hns.hunter.progress(mulgore.item)
  check(mulgore.title.text:find("(6/" .. takeTotal .. ")", 1, true) and mulgore.detail.text:find("Next: |cffffffffThe Ravaged Caravan", 1, true),
    "a hub shows how many of its quests to take are done, and the next one")
  check(hrows["h-tame"].cb.checked, "the pet quests item is done once you know Tame Beast")
  fire("QUEST_TURNED_IN", 751); settle()
  hns.checklist.refresh()
  check(hunt.qdone[751] and mulgore.title.text:find("(7/" .. takeTotal .. ")", 1, true)
    and mulgore.detail.text:find("Next: |cffffffffThe Venture Co.", 1, true),
    "turning in a route quest counts it and moves on to the next")
  fire("QUEST_TURNED_IN", 424242); settle()
  check(not hunt.qdone[424242], "a quest the route doesn't list isn't stored")

  mulgore.scripts.OnMouseUp(mulgore)
  local qbody = hui.questBody and hui.questBody.text or hns.checklist.ui().questBody.text
  local qwin = hns.checklist.ui().questWin
  check(qwin and qwin.shown and qbody:find("Take (7/" .. takeTotal .. " done)", 1, true)
    and qbody:find("Supervisor Fizsprocket", 1, true) and qbody:find("Skip", 1, true)
    and qbody:find("Mazzranache|r  |cffaaaaaaa roaming rare", 1, true),
    "clicking a hub lists its quests: what to take (done ones ticked) and what to skip, with why")
  mulgore.scripts.OnMouseUp(mulgore)
  check(not qwin.shown, "clicking the hub again closes the list")

  local ratchet = hrows["h-ratchet"]
  check(not ratchet.cb.checked, "an unfinished hub isn't ticked")
  for _, q in ipairs(ratchet.item.qs) do if q.take then fire("QUEST_TURNED_IN", q.q) end end
  settle(); hns.checklist.refresh()
  check(ratchet.cb.checked and ratchet.detail.text:find("All the quests to take here are done", 1, true),
    "a hub ticks itself when every quest to take there is turned in")

  local petRow = hrows["h-pet"]
  petRow.cb:SetChecked(true); petRow.cb.scripts.OnClick(petRow.cb)
  check(hunt.checks["h-pet"] and hunt.checks["h-pet"].d == true and WarlockSixtyDB.checks["h-pet"] == nil,
    "a tick on the Hunter stays on the Hunter, never on the Warlock's checklist or the page")
  local same = true
  for k, v in pairs(warlockBefore) do if WarlockSixtyDB.checks[k] ~= v then same = false end end
  check(same, "the Warlock's ticks are untouched")

  -- professions: skill, the step for it and the next ones, what to buy, and the AH list
  local lw, ench = hrows["h-leatherworking"], hrows["h-enchanting"]
  check(lw and ench and lw.title.text:find("(100/300)", 1, true)
    and lw.detail.text:find("Now: |cffffffffGray Leather Boots x5|r |cffaaaaaa(98-105)|r · then Nimble Leather Gloves", 1, true)
    and not lw.cb.checked,
    "a profession row shows the skill, the craft for it (crafts left scaled to the skill) and the next one")
  check(ench.detail.text:find("Skill capped at 75: train Journeyman at a trainer (needs level 10).", 1, true),
    "at its cap the row says which trainer rank to learn next")
  check(hui.summary.text:find("Leatherworking 100", 1, true) and hui.summary.text:find("Enchanting 75", 1, true),
    "the summary line shows both skills")
  lw.scripts.OnMouseUp(lw)
  local pbody = hns.checklist.ui().questBody.text
  local qwin2 = hns.checklist.ui().questWin
  local function count(text, pat) local n = 0; for _ in text:gmatch(pat) do n = n + 1 end; return n end
  check(qwin2.shown and qwin2.ah.shown and pbody:find("Leatherworking 100/150", 1, true)
    and pbody:find("98-105|r  |cffffffffGray Leather Boots|r x5 |cffaaaaaa(of 7)|r", 1, true)
    and pbody:find("105-125|r  |cffffffffNimble Leather Gloves|r x20 |cffaaaaaa(21 to be safe)|r", 1, true)
    and pbody:find("Medium Leather 20|r |cffaaaaaa(have 50)", 1, true)
    and pbody:find("Fine Thread 10 (vendor)", 1, true)
    and pbody:find("Elixir of Minor Agility 20|r |cffaaaaaa(have 0)", 1, true)
    and pbody:find("155-175", 1, true) and not pbody:find("175-200", 1, true)
    and count(pbody, "%d+%-%d+|r  |cffffffff") == 5,
    "clicking a profession lists five steps (now and four ahead) with what each needs and what you have")
  check(pbody:find("To buy:|r Medium Leather 90, Elixir of Minor Agility 20, Heavy Hide 14, Heavy Leather 215, Elemental Earth 40, Elemental Water 40", 1, true),
    "the list to buy adds the steps up, less what's in the bags and bank, and leaves vendor items off")
  local made = {}
  Auctionator = { API = { v1 = {
    CreateShoppingList = function(_, name, terms) made[name] = terms end,
    ConvertToSearchString = function(_, term)
      return ('"%s"%s;;;;;;;;;;;;;%d'):format(term.searchString, term.isExact and "" or "?", term.quantity or 0)
    end,
  } } }
  qwin2.ah.scripts.OnClick(qwin2.ah)
  local terms = made["JB: Leatherworking next 5"]
  check(terms and #terms == 6 and terms[1] == '"Medium Leather";;;;;;;;;;;;;90' and terms[6] == '"Elemental Water";;;;;;;;;;;;;40',
    "the AH list button makes an Auctionator list of exact names with the count to buy")
  Auctionator.API.v1.ConvertToSearchString = nil
  lw.ah.scripts.OnClick(lw.ah)
  terms = made["JB: Leatherworking next 5"]
  check(terms and terms[1] == "Medium Leather", "without Auctionator's converter the list uses plain names")
  Auctionator = nil
  lw.scripts.OnMouseUp(lw)
  check(not qwin2.shown, "clicking the profession again closes its list")
  ench.scripts.OnMouseUp(ench)
  pbody = hns.checklist.ui().questBody.text
  check(pbody:find("20-89|r  |cffffffffEnchant Bracer - Minor Deflect|r x15 |cffaaaaaa(of 70)|r", 1, true)
    and pbody:find("Make a Runed Silver Rod first|r (once, keep it in your bags): |cffffffffSilver Rod 1|r", 1, true)
    and pbody:find("Make a Runed Golden Rod first", 1, true)
    and pbody:find("To buy:|r Lesser Magic Essence 35, Strange Dust 32, Small Glimmering Shard 29, Soul Dust 60, Silver Rod 1, Shadowgem 1, Golden Rod 1,", 1, true),
    "Enchanting's list says which rod to make before the step that needs it, and buys its materials")
  ench.scripts.OnMouseUp(ench)
  -- Disenchant: while it waits for an item, bag slots that can't be disenchanted fade
  do
    local slots = { -- backpack: item ID, quality
      { 9001, 2 }, { 9002, 1 }, { 9003, 3 }, { 9004, 2 }, { 9005, 2 }, { 9006, 4 },
    }
    local iteminfo = { -- class ID, item level
      [9001] = { 4, 18 }, [9002] = { 4, 18 }, [9003] = { 2, 37 }, [9004] = { 15, 20 }, [9005] = { 2, 41 }, [9006] = { 4, 62 },
    }
    local function button(slot)
      return { slot = slot, alpha = 1, IsShown = function() return true end, GetID = function(self) return self.slot end,
        SetAlpha = function(self, a) self.alpha = a end }
    end
    local btns = {}
    for i = 1, #slots do btns[i] = button(i) end
    btns[#btns + 1] = button(7) -- an empty slot
    ContainerFrame1 = { IsShown = function() return true end, GetID = function() return 0 end,
      EnumerateValidItems = function() return ipairs(btns) end }
    local cii, gii, gi = C_Container.GetContainerItemInfo, GetItemInfoInstant, GetItemInfo
    C_Container.GetContainerItemInfo = function(bag, slot)
      local e = bag == 0 and slots[slot]
      if e then return { itemID = e[1], quality = e[2], stackCount = 1 } end
    end
    -- Forever (1.60.1.71619) has these only in C_Item: its own code never defines or calls the old names
    local cinst, cinfo = C_Item.GetItemInfoInstant, C_Item.GetItemInfo
    C_Item.GetItemInfoInstant = function(id) local i = iteminfo[id]; if i then return id, "", "", "", 1, i[1], 0 end return (cinst or gii)(id) end
    C_Item.GetItemInfo = function(id) local i = iteminfo[id]; if i then return "Item " .. id, "", 2, i[2] end return (cinfo or gi)(id) end
    GetItemInfoInstant, GetItemInfo = nil, nil
    local current = false
    IsCurrentSpell = function(id) return current and id == 13262 end
    local function alphas() local t = {}; for i, b in ipairs(btns) do t[i] = b.alpha end; return table.concat(t, " ") end
    fire("CURRENT_SPELL_CAST_CHANGED"); settle()
    check(alphas() == "1 1 1 1 1 1 1", "the bags look normal while Disenchant isn't waiting for an item")
    current, targetingFlag = true, true
    fire("CURRENT_SPELL_CAST_CHANGED"); settle()
    check(alphas() == "1 0.25 0.5 0.25 0.5 1 1",
      "Disenchant waiting: a white item and a non-weapon/armor green fade strongly, greens and blues above Enchanting 75 fade half, an epic and empty slots stay")
    check(WarlockSixtyDB.diag.disenchant == "7 bag slots looked at, 4 faded (Enchanting 75); no gamepad pointer in this client", "what it faded goes to the diagnostics")
    slots[1] = { 9002, 1 }
    settle()
    check(alphas() == "0.25 0.25 0.5 0.25 0.5 1 1", "while it waits, the bags are looked at again (a slot that changed fades too)")
    current, targetingFlag = false, false
    fire("CURRENT_SPELL_CAST_CHANGED"); settle()
    check(alphas() == "1 1 1 1 1 1 1", "cast or cancelled: every slot is back to normal")
    do -- gamepad: Blizzard's pointer (rules as read in Blizzard_GamepadSmartNavigation) starts on the lowest level item
      slots[1], slots[3], slots[5] = { 9001, 2 }, { 9007, 3 }, { 9008, 2 }
      iteminfo[9001], iteminfo[9007], iteminfo[9008] = { 4, 24 }, { 2, 19 }, { 4, 22 } -- levels 24, 19, 22; the epic is 62
      local blocked, given, padOn = 0, 0, true
      local function gate() if state.combat then blocked = blocked + 1; return false end return true end
      function SmartNavigation_MarkFrameIgnored(f) if gate() then f.smartNavigationIgnored = true end end
      function SmartNavigation_ClearIgnoreStatus(f) if gate() then f.smartNavigationIgnored = nil end end
      function SmartNavigation_IsFrameIgnored(f)
        if f == nil or f.smartNavigationIgnored then return true end
        local p = f.GetParent and f:GetParent()
        return p ~= nil and SmartNavigation_IsFrameIgnored(p)
      end
      InputUtil = { IsGamepadUIEnabled = function() return padOn end }
      local bag, order = ContainerFrame1, {}
      local close, own = button(0), button(0)
      local icon = button(0) -- the backpack's icon, in the same grid as the items: Blizzard's own first choice
      close.kind, own.kind = "Button", "Button"
      own.smartNavigationIgnored = true -- one Blizzard skips itself
      for _, b in ipairs({ close, icon, own, unpack(btns) }) do
        order[#order + 1] = b
        b.GetParent = function() return bag end
        b.GetObjectType = function(self) return self.kind or "ItemButton" end
        b.IsObjectType = function(self, t) return t == "Button" or t == self:GetObjectType() end
        b.IsVisible, b.IsRectValid = function() return true end, function(self) return not self.folded end
      end
      bag.GetChildren = function() return unpack(order) end
      local other = { GetParent = function() end }
      -- As in Blizzard's SmartNavigation.lua (1.60.1.71619): the first button is the last one used, else the
      -- window's own first choice, else the top left one. The D-pad in the bags steps through a grid that is
      -- only made again by RefreshButtonGroups, and doesn't look at the skip marks itself.
      local function valid(b) return b and not SmartNavigation_IsFrameIgnored(b) and b:IsVisible() and b:IsRectValid() end
      local function opened() return { frame = bag, targetButton = icon, useGrid = true, buttonGroups = { mainGroup = { buttons = order, scrollFrames = {} } } } end
      SmartNavigation = { activeInfo = opened(), currentButton = icon,
        GetCurrentButton = function(self) return self.currentButton end,
        RefreshButtonGroups = function(self, ...)
          given = given + select("#", ...)
          local info = self.activeInfo
          if not gate() or not info then return end
          info.buttonGroups = { mainGroup = { buttons = info.frame == bag and order or {}, scrollFrames = {} } }
          info.grid = {}
          for _, b in ipairs(info.buttonGroups.mainGroup.buttons) do if valid(b) then info.grid[#info.grid + 1] = b end end
        end,
        SelectFirstButton = function(self, ...)
          given = given + select("#", ...)
          if not gate() then return end
          local info = self.activeInfo
          if valid(info.lastButton) then self.currentButton = info.lastButton; return end
          if valid(info.targetButton) then self.currentButton = info.targetButton; return end
          self.currentButton = nil
          for _, b in ipairs(info.buttonGroups.mainGroup.buttons) do if valid(b) then self.currentButton = b; return end end
        end }
      SmartNavigation:RefreshButtonGroups()
      -- what the D-pad steps through in the bags: item slots by number, then how many other buttons
      local function reach()
        local t, others, at = {}, 0, {}
        for i, b in ipairs(btns) do at[b] = i end
        for _, b in ipairs(SmartNavigation.activeInfo.grid) do if at[b] then t[#t + 1] = at[b] else others = others + 1 end end
        return table.concat(t, " ") .. (others > 0 and " +" .. others or "")
      end
      local ALL = "1 2 3 4 5 6 7 +2"
      local function wait(on) current, targetingFlag = on, on; fire("CURRENT_SPELL_CAST_CHANGED"); settle() end
      check(reach() == ALL, "nothing is skipped while Disenchant isn't waiting")
      wait(true)
      check(SmartNavigation.currentButton == btns[3], "Disenchant waiting: the pointer starts on the lowest level item (19), not on the backpack's icon or the first in the bag (24)")
      check(reach() == "1 3 5 6" and SmartNavigation_IsFrameIgnored(close) and SmartNavigation_IsFrameIgnored(icon), "...and the D-pad reaches only what can be disenchanted, not the bag's own buttons")
      check(WarlockSixtyDB.diag.disenchant:find("pointer on the lowest of 4 items, level 19", 1, true) and given == 0, "...and Diagnostics says so; Blizzard's code is handed none of the addon's frames")
      SmartNavigation.currentButton = btns[5]; settle()
      check(SmartNavigation.currentButton == btns[5], "moving on isn't undone")
      wait(false)
      check(reach() == ALL and not SmartNavigation_IsFrameIgnored(close) and own.smartNavigationIgnored, "cast or cancelled: every slot is back in reach, and Blizzard's own marks are left alone")
      slots[3] = { 9002, 1 }; wait(true)
      check(SmartNavigation.currentButton == btns[5], "the next Disenchant starts on the next lowest")
      -- a fight starts while it waits
      fire("PLAYER_REGEN_DISABLED"); state.combat = true; settle()
      check(reach() == ALL and blocked == 0, "a fight starts: the marks are off before WoW locks them")
      wait(false); wait(true); wait(false)
      check(reach() == ALL and blocked == 0, "in combat nothing is marked, and nothing is blocked")
      state.combat = false; wait(true); state.combat = true; wait(false)
      check(reach() ~= ALL and blocked == 0, "(locked before they came off)")
      state.combat = false; fire("PLAYER_REGEN_ENABLED")
      check(reach() == ALL, "...they come off after the fight")
      -- the pointer is in another window, or the gamepad interface is off
      local away = { frame = other, buttonGroups = { mainGroup = { buttons = {}, scrollFrames = {} } }, grid = {} }
      SmartNavigation.activeInfo, SmartNavigation.currentButton = away, other; wait(true)
      check(SmartNavigation.currentButton == other and WarlockSixtyDB.diag.disenchant:find("isn't in the bags", 1, true), "the pointer in another window is left there")
      SmartNavigation.activeInfo, SmartNavigation.currentButton = opened(), icon; SmartNavigation:RefreshButtonGroups(); settle()
      check(SmartNavigation.currentButton == btns[5], "...until the bags have it")
      SlashCmdList.WARLOCKSIXTY("pointer")
      check(reach() == ALL, "/w60 pointer switches it off at once"); settle()
      check(reach() == ALL and alphas() ~= "1 1 1 1 1 1 1" and WarlockSixtyDB.diag.disenchant:find("switched off", 1, true), "...and the bags still fade")
      SlashCmdList.WARLOCKSIXTY("pointer")
      wait(false); padOn = false; wait(true)
      check(reach() == ALL, "with mouse and keyboard nothing is marked"); wait(false)
      padOn = true
      -- a folded bag's items can't be pointed at: the next one that can is taken
      SmartNavigation.activeInfo, SmartNavigation.currentButton = opened(), icon; SmartNavigation:RefreshButtonGroups()
      slots[3] = { 9007, 3 }; btns[3].folded = true; wait(true)
      check(SmartNavigation.currentButton == btns[5] and reach() == "1 5 6", "an item in a folded bag is passed over"); wait(false)
      slots[3] = { 9002, 1 }; btns[3].folded = nil
      check(WarlockSixtyDB.diag.pointer and WarlockSixtyDB.diag.pointer:find("pointer on the lowest of 3 items, level 22", 1, true), "Diagnostics keeps the last tries, also after the spell is over")
      SmartNavigation:RefreshButtonGroups()
      -- the same stepping at a vendor (Worth.lua picks the items)
      do
        local all, frame = {}, { [bag] = true }
        for _, b in ipairs(btns) do all[b] = true end
        SmartNavigation.activeInfo, SmartNavigation.currentButton = opened(), close
        SmartNavigation.activeInfo.lastButton = close
        SmartNavigation:RefreshButtonGroups()
        hns.steps.go(all, { { b = btns[2] }, { b = btns[6] } }, frame)
        check(SmartNavigation.currentButton == btns[2] and reach() == "2 6" and WarlockSixtyDB.diag.step == "pointer on one of 2 to sell", "at a vendor the pointer goes to the first item to sell and steps only between those")
        hns.steps.go(all, { { b = btns[6] } }, frame)
        check(SmartNavigation.currentButton == btns[6] and reach() == "6", "that one sold, it moves on to the next")
        local bags = SmartNavigation.activeInfo
        SmartNavigation.currentButton, SmartNavigation.activeInfo = other, away
        hns.steps.go(all, { { b = btns[6] } }, frame)
        check(SmartNavigation.currentButton == other, "in the vendor's own window it's left alone")
        SmartNavigation.activeInfo = bags
        hns.steps.stop()
        check(reach() == ALL, "and afterwards every slot is back in reach")
        SmartNavigation.currentButton = close
      end
      SmartNavigation, SmartNavigation_MarkFrameIgnored, SmartNavigation_ClearIgnoreStatus, SmartNavigation_IsFrameIgnored, InputUtil = nil, nil, nil, nil, nil
    end
    C_Container.GetContainerItemInfo, GetItemInfoInstant, GetItemInfo, IsCurrentSpell, ContainerFrame1 = cii, gii, gi, nil, nil
    C_Item.GetItemInfoInstant, C_Item.GetItemInfo = cinst, cinfo
  end
  hprofs[2] = { "Enchanting", 136244, 300, 300 }
  fire("SKILL_LINES_CHANGED"); settle(); hns.checklist.refresh()
  check(ench.cb.checked and ench.detail.text:find("Done: 300", 1, true), "a profession ticks itself at 300")

  -- the minimap: hovering tracked dots adds what an open quest wants with each of them
  do
    local quests = {
      { questID = 801, title = "Plainstrider Menace", objs = {
        { text = "Ornery Plainstrider slain: 3/10", type = "monster", finished = false, numFulfilled = 3, numRequired = 10 },
        { text = "Plainstrider Beak: 2/8", type = "item", finished = false, numFulfilled = 2, numRequired = 8 } } },
      { questID = 802, title = "Taming the Beast", objs = { { text = "Tame an Adult Plainstrider", type = "event", finished = false } } },
      { questID = 803, title = "The Ravage", objs = {
        { text = "Bristleback Quilboar slain: 10/10", type = "monster", finished = true, numFulfilled = 10, numRequired = 10 },
        { text = "Kodo Horn: 0/5", type = "item", finished = false, numFulfilled = 0, numRequired = 5 } } },
    }
    C_QuestLog.GetNumQuestLogEntries = function() return #quests end
    C_QuestLog.GetInfo = function(i) local q = quests[i]; return q and { questID = q.questID, title = q.title, isHeader = false } end
    C_QuestLog.GetQuestObjectives = function(id) for _, q in ipairs(quests) do if q.questID == id then return q.objs end end end
    for i = 1, 8 do _G["GameTooltipTextLeft" .. i] = { GetText = function() return GameTooltip.lines[i] end } end
    local setOwner = GameTooltip.SetOwner
    GameTooltip.SetOwner = function(self, owner) self.owner = owner; self.lines = {} end
    GameTooltip.GetOwner = function(self) return self.owner end
    GameTooltip.NumLines = function(self) return #self.lines end
    fire("QUEST_LOG_UPDATE")
    local function hover(text)
      GameTooltip:SetOwner(Minimap, "ANCHOR_CURSOR")
      GameTooltip:SetText(text)
      return table.concat(GameTooltip.lines, "\n")
    end
    local tip = hover("Ornery Plainstrider")
    check(tip:find("INV_Sword_04:14:14|t |cffffd100Kill|r Ornery Plainstrider 3/10 |cffaaaaaa· Plainstrider Menace|r", 1, true)
      and tip:find("INV_Misc_Bag_08:14:14|t |cffffd100Collect|r Plainstrider Beak 2/8 |cffaaaaaa(probably drops)|r", 1, true)
      and #GameTooltip.lines == 3,
      "a tracked kill target gets a sword line, and the quest item its name suggests a bag line marked probably")
    tip = hover("|cffffffffAdult Plainstrider|r\nBristleback Quilboar\nBarrens Kodo")
    check(tip:find("Ability_Hunter_BeastTaming:14:14|t |cffffd100Tame|r Adult Plainstrider", 1, true)
      and not tip:find("Kill|r Bristleback", 1, true)
      and tip:find("Collect|r Kodo Horn 0/5 |cffaaaaaa(probably drops)|r |cffaaaaaafrom Barrens Kodo|r |cffaaaaaa· The Ravage|r", 1, true),
      "several dots at once: a paw for the taming quest, nothing for a finished objective, and which dot each line is about")
    check(hns.hunter.map.annotate(GameTooltip) == 0 and #GameTooltip.lines == 4, "the same tooltip is never added to twice")
    -- looting a Plainstrider Beak from a dead Ornery Plainstrider teaches the bag line for sure
    local un, ud, ue = UnitName, UnitIsDead, UnitExists
    UnitName = function(u) if u == "target" then return "Ornery Plainstrider" end return un(u) end
    UnitIsDead = function(u) return u == "target" end
    UnitExists = function(u) return u == "target" or ue(u) end
    GetNumLootItems = function() return 1 end
    GetLootSlotInfo = function() return "Interface\\Icons\\INV_Misc_Bone_01", "Plainstrider Beak", 1 end
    fire("LOOT_OPENED")
    UnitName, UnitIsDead, UnitExists, GetNumLootItems, GetLootSlotInfo = un, ud, ue, nil, nil
    tip = hover("Ornery Plainstrider")
    check(WarlockSixtyDB.questDrops["plainstrider beak"]["Ornery Plainstrider"]
      and tip:find("Collect|r Plainstrider Beak 2/8 |cffaaaaaa· Plainstrider Menace|r", 1, true),
      "after looting one, the drop is learned and the line no longer says probably")
    tip = hover("Kolkar Drudge")
    check(#GameTooltip.lines == 1, "a dot no quest wants gets nothing")
    GameTooltip:SetOwner(UIParent)
    GameTooltip:SetText("Ornery Plainstrider")
    check(#GameTooltip.lines == 1, "only the minimap's tooltip is added to")
    check(WarlockSixtyDB.diag.minimap and WarlockSixtyDB.diag.minimap:find("^1 names %(Kolkar Drudge%): 0 quest lines"),
      "the last minimap tooltip read goes to the diagnostics")
    -- nearby quest mobs: a sound once per mob, with on/off in the header
    local plates = { nameplate1 = { "Ornery Plainstrider", "G-1" }, nameplate2 = { "Kolkar Drudge", "G-2" } }
    local played = {}
    local un2, ue2, ps = UnitName, UnitExists, PlaySound
    UnitName = function(u) if plates[u] then return plates[u][1] end return un2(u) end
    UnitExists = function(u) return plates[u] ~= nil or ue2(u) end
    UnitGUID = function(u) return plates[u] and plates[u][2] end
    UnitIsPlayer = function() return false end
    PlaySound = function(id) played[#played + 1] = id end
    WarlockSixtyDB.markBlockedBuild, WarlockSixtyDB.opt.qMarkOff, WarlockSixtyDB.diag.markKey = "1", true, "key F12"
    fire("PLAYER_ENTERING_WORLD"); settle()
    check(_G.JBQuestMark == nil and WarlockSixtyDB.markBlockedBuild == nil and WarlockSixtyDB.opt.qMarkOff == nil and WarlockSixtyDB.diag.markKey == nil,
      "the raid marker key is gone, with what it had saved")
    check(hui.qSound and hui.qSound:GetChecked() and hui.opacity and hui.opacity:GetValue() == 100 and hui.opacity.label.text == "Marker opacity 100%",
      "the Hunter checklist header has Quest mob sound, on, and a Marker opacity slider, full")
    fire("NAME_PLATE_UNIT_ADDED", "nameplate1")
    fire("NAME_PLATE_UNIT_ADDED", "nameplate2")
    fire("NAME_PLATE_UNIT_ADDED", "nameplate1")
    check(#played == 1 and played[1] == 3175, "a quest mob coming near plays one sound; a mob no quest wants gets none, and nothing repeats")
    T = T + 1
    plates.nameplate3 = { "Adult Plainstrider", "G-3" }
    fire("NAME_PLATE_UNIT_ADDED", "nameplate3")
    check(#played == 1, "sounds are at most one every 3 seconds")
    T = T + 5
    state.combat = true
    plates.mouseover = { "Ornery Plainstrider", "G-4" }
    fire("UPDATE_MOUSEOVER_UNIT")
    check(#played == 1, "in combat: no sound")
    state.combat = false
    hui.qSound:SetChecked(false); hui.qSound:Click()
    plates.nameplate1[2] = "G-5"
    T = T + 5
    fire("NAME_PLATE_UNIT_ADDED", "nameplate1")
    check(#played == 1 and WarlockSixtyDB.opt.qSoundOff, "switched off in the header, a new quest mob is silent")
    hui.qSound:SetChecked(true); hui.qSound:Click()
    plates.nameplate1[2] = "G-6"
    fire("NAME_PLATE_UNIT_ADDED", "nameplate1")
    check(#played == 2 and not WarlockSixtyDB.opt.qSoundOff, "switched back on, it sounds again")
    check(WarlockSixtyDB.diag.nearby == "6 mobs came near, 4 quest mobs, 2 sounds; last: sound for Ornery Plainstrider",
      "what it did goes to the diagnostics, with how many mobs came near and how many a quest wanted")
    -- counts first ("0/6 Kolkar Stormer slain", with no objective type) is still a kill objective,
    -- and a mob whose name only suggests the quest item (Barrens Kodo, Kodo Horn) counts too
    table.insert(quests[3].objs, { text = "0/6 Kolkar Stormer slain", finished = false })
    fire("QUEST_LOG_UPDATE")
    plates.nameplate4 = { "Kolkar Stormer", "G-8" }
    plates.nameplate5 = { "Barrens Kodo", "G-9" }
    T = T + 5
    fire("NAME_PLATE_UNIT_ADDED", "nameplate4")
    T = T + 5
    fire("NAME_PLATE_UNIT_ADDED", "nameplate5")
    check(#played == 4, "a kill objective written counts-first and a probable drop both get the sound")
    -- gamepad soft targeting notices a mob too
    plates.softenemy = { "Kolkar Stormer", "G-10" }
    T = T + 5
    fire("PLAYER_SOFT_ENEMY_CHANGED")
    check(#played == 5, "a soft-targeted quest mob (Steam Deck gamepad) gets it too")
    plates.softenemy = nil
    -- looting a corpse that isn't your target: the game's loot source names it (a mob seen near you)
    GetNumLootItems = function() return 1 end
    GetLootSlotInfo = function() return "Interface\\Icons\\INV_Misc_Horn_01", "Kodo Horn", 1 end
    GetLootSourceInfo = function() return "G-9", 1 end
    fire("LOOT_OPENED")
    GetNumLootItems, GetLootSlotInfo, GetLootSourceInfo = nil, nil, nil
    check(WarlockSixtyDB.questDrops["kodo horn"] and WarlockSixtyDB.questDrops["kodo horn"]["Barrens Kodo"],
      "a quest item looted with no target is learned from the loot source")
    check(WarlockSixtyDB.diag.questLoot == "Kodo Horn from Barrens Kodo (loot source)", "Diagnostics says the last quest item looted and how its mob was found")
    -- the checklist header says what's watched, and Diagnostics says what the quest log read
    local text, lines = hns.hunter.map.status()
    local all = table.concat(lines, "\n")
    check(text == "Watching 5 objectives · 9 mobs near, 7 wanted"
      and all:find("Kill Kolkar Stormer 0/6", 1, true) and all:find("Collect Kodo Horn 0/5: from Barrens Kodo", 1, true)
      and all:find("\nTame an Adult Plainstrider\n", 1, true) and all:find("Collect Plainstrider Beak 2/8: from Ornery Plainstrider", 1, true),
      "the header status counts the objectives and mobs, and its tooltip lists each with where it drops")
    check(hui.qStatus and (not hui.win:IsShown() or hui.qStatus.text:GetText() == text), "the status sits in the Hunter checklist header")
    check(WarlockSixtyDB.diag.questRead == '5 open objectives via C_QuestLog: 2 kill, 2 collect, 1 tame, 0 other (first: "Ornery Plainstrider slain: 3/10")',
      "what the quest log read goes to the diagnostics, with the first objective's exact text")
    local saved = quests
    quests = {}
    fire("QUEST_LOG_UPDATE")
    text, lines = hns.hunter.map.status()
    check(text:find("No open quest objectives read", 1, true) and table.concat(lines, " "):find("No mobs", 1, true) == nil,
      "an empty quest log says so in red instead of looking fine")
    quests = saved
    fire("QUEST_LOG_UPDATE")
    -- your pet keeps its creature's name, so by name it looks like a quest mob; a friendly NPC may share one
    ;(function()
    local uiu, upc, uca, n = UnitIsUnit, UnitPlayerControlled, UnitCanAttack, #played
    UnitIsUnit = function(a, b) return a == b or (b == "pet" and a == "nameplate17") end
    UnitPlayerControlled = function(u) return u == "pet" or u == "nameplate17" end
    UnitCanAttack = function(_, u) return u ~= "nameplate19" end
    plates.nameplate17 = { "Kolkar Stormer", "G-PET" }
    plates.nameplate19 = { "Kolkar Stormer", "G-21" }
    T = T + 5
    fire("NAME_PLATE_UNIT_ADDED", "nameplate17"); fire("NAME_PLATE_UNIT_ADDED", "nameplate19"); settle()
    check(#played == n, "your pet (or a friendly unit) with a quest mob's name is never taken for one")
    for _, u in ipairs({ "nameplate17", "nameplate19" }) do fire("NAME_PLATE_UNIT_REMOVED", u); plates[u] = nil end
    UnitIsUnit, UnitPlayerControlled, UnitCanAttack = uiu, upc, uca
    end)()
    UnitName, UnitExists, PlaySound = un2, ue2, ps
    UnitGUID, UnitIsPlayer = nil, nil
    GameTooltip.SetOwner, GameTooltip.GetOwner, GameTooltip.NumLines = setOwner, nil, nil
    C_QuestLog.GetNumQuestLogEntries, C_QuestLog.GetInfo, C_QuestLog.GetQuestObjectives = nil, nil, nil
    for i = 1, 8 do _G["GameTooltipTextLeft" .. i] = nil end
  end

  ;(function() -- the hunt: the addon's own art over quest mobs, and named mobs you pick
    local keep = {}
    for _, k in ipairs({ "UnitName", "UnitExists", "UnitGUID", "UnitIsPlayer", "UnitIsDead", "UnitCanAttack", "UnitIsUnit", "UnitPlayerControlled",
      "UnitClassification", "UnitIsTapDenied", "IsSpellInRange", "UnitIsGameObject", "PlaySound", "C_NamePlate", "C_TooltipInfo",
      "issecretvalue", "IsInInstance", "GetCVar", "SetCVar" }) do keep[k] = _G[k] end
    local keepLog = {}
    for _, k in ipairs({ "GetNumQuestLogEntries", "GetInfo", "GetQuestObjectives", "UnitIsRelatedToActiveQuest" }) do keepLog[k] = C_QuestLog[k] end

    local SECRET = "\1hidden" -- what Forever hands an addon when it hides a value: it still says it's a string
    issecretvalue = function(v) return v == SECRET end
    local u, frames_, hidden, played, dead, tapped, range = {}, {}, false, {}, {}, {}, {}
    local tips, related = {}, {}
    UnitExists = function(x) return u[x] ~= nil or x == "player" end
    UnitName = function(x) if not u[x] then return keep.UnitName(x) end return hidden and SECRET or u[x][1] end
    UnitGUID = function(x) return u[x] and (hidden and SECRET or u[x][2]) end
    UnitIsPlayer = function(x) return x == "player" end
    UnitIsDead = function(x) return u[x] ~= nil and dead[u[x][2]] == true end
    UnitCanAttack = function(_, x) return not (u[x] and u[x].friendly) end
    UnitIsUnit = function(a, b) return a == b end
    UnitPlayerControlled = function(x) return u[x] and u[x].pet or false end
    UnitClassification = function(x) return u[x] and u[x].class or "normal" end
    UnitIsTapDenied = function(x) return u[x] and tapped[u[x][2]] or false end
    IsSpellInRange = function(spell, x) if spell == "Auto Shot" or spell == "Shadow Bolt" then return range[u[x][2]] and 1 or 0 end end
    PlaySound = function(id) played[#played + 1] = id end
    IsInInstance = function() return false end
    C_NamePlate = { GetNamePlates = function() return {} end, GetNamePlateForUnit = function(x) return frames_[x] end }
    C_TooltipInfo = { GetUnit = function(x)
      local lines = { { leftText = u[x][1] } }
      for _, t in ipairs(tips[u[x][1]] or {}) do lines[#lines + 1] = { leftText = t } end
      return { lines = lines }
    end }
    C_QuestLog.UnitIsRelatedToActiveQuest = function(x) return related[u[x] and u[x][2]] == true end
    local objs = {
      { text = "Kolkar Stormer slain: 2/6", type = "monster" },
      { text = "Centaur Bracers: 1/8", type = "item" },
      { text = "Zhevra Hooves: 0/4", type = "item" },
      { text = "Barak Kodobane slain: 0/1", type = "monster" },
    }
    C_QuestLog.GetNumQuestLogEntries = function() return 1 end
    C_QuestLog.GetInfo = function() return { questID = 9, title = "Sim quest" } end
    C_QuestLog.GetQuestObjectives = function() return objs end
    WarlockSixtyDB.tipQuests = nil
    fire("QUEST_LOG_UPDATE"); settle()

    local hh = hns.hunt
    local near = hh.ui().near
    do -- loot tracking: off until its box in the JB menu is ticked, and that's remembered
      local cb = hns.jb.loot
      WarlockSixtyDB.opt.huntLootOff = nil
      fire("UNIT_LOOT", "Creature-0-900", true); settle()
      check(not hh.lootOn() and not next(hh.ui().bodies) and hh.lootWants(8, 150) == nil, "with loot tracking off a body with loot isn't tracked")
      cb:SetChecked(true); cb:Click()
      check(hh.lootOn() and WarlockSixtyDB.opt.huntLoot == true and WarlockSixtyDB.diag.features:find("loot tracking on", 1, true), "ticking Loot tracking in the JB menu switches it on, and that's saved")
      fire("UNIT_LOOT", "Creature-0-900", true); settle(); check(next(hh.ui().bodies) ~= nil, "...and a body with loot is tracked")
      cb:SetChecked(false); cb:Click(); hh.toggleWindow()
      check(not hh.lootOn() and WarlockSixtyDB.opt.huntLoot == false and hh.ui().win.checks[6].checked == false and hh.ui().win.checks[1].checked, "unticking it switches it off, in the hunt list window too")
      hh.ui().win.checks[6]:SetChecked(true); hh.ui().win.checks[6]:Click()
      check(hh.lootOn(), "the hunt list window's box is the same switch"); hh.toggleWindow()
      fire("UNIT_LOOT", "Creature-0-900", false); settle()
      local st = hh.ui().stats; st.lootYes, st.lootNo = 0, 0 -- (counted from here by the tests below)
    end
    local function show(x, name, guid, more)
      u[x] = more or {}
      u[x][1], u[x][2] = name, guid
      frames_[x] = frames_[x] or widget()
      fire("NAME_PLATE_UNIT_ADDED", x)
    end
    local function hide(x) u[x] = nil; fire("NAME_PLATE_UNIT_REMOVED", x) end
    local function ticks() hh.ui().ticker.scripts.OnUpdate(hh.ui().ticker, 1) end
    local function rowText()
      local l, out = hh.ui().list, {}
      if not l or not l.shown then return "" end
      for _, r in ipairs(l.rows) do if r.shown then out[#out + 1] = (r.text.text:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", "")) end end
      return table.concat(out, "\n")
    end

    -- art with no key press, for more mobs than there are raid markers, also in combat
    state.combat = true
    for i = 1, 10 do show("nameplate" .. i, "Kolkar Stormer", "H-" .. i) end
    local all = true
    for i = 1, 10 do
      local t = near["nameplate" .. i]
      if not (t and t.kind == "kill" and t.art and t.art.shown and t.art.count.text == "4") then all = false end
    end
    check(all, "ten quest mobs at once each get the addon's own icon with how many are left (4), in combat, with no key press")
    check(rowText() == "Kolkar Stormer x10 4 left", "the Nearby list groups them: name, how many, how many left")
    state.combat = false
    for i = 3, 10 do hide("nameplate" .. i) end
    check(near.nameplate3 == nil and not hh.ui().near.nameplate10, "art goes with its nameplate")

    -- in shooting range, tapped, dead
    range["H-1"] = true
    ticks()
    local a1 = near.nameplate1.art
    check(near.nameplate1.inRange and a1.back.color[2] == 1 and a1.back.color[1] < 0.5 and a1.glow.shown and rowText():find("in range", 1, true),
      "a quest mob in Auto Shot range turns green and glows")
    tapped["H-2"] = true
    ticks()
    check(near.nameplate2.tapped and near.nameplate2.art.beam[1].shown == false, "one another player tapped goes grey and loses its beam")
    dead["H-1"] = true
    ticks()
    check(near.nameplate1 == nil and not a1.shown, "a dead one loses its icon")

    -- what the game's own tooltip says beats guessing from names
    show("nameplate3", "Dustwind Harpy", "H-20")
    check(near.nameplate3 == nil, "a mob no quest wants gets nothing")
    show("nameplate4", "Bael'dun Digger", "H-21")
    tips["Bristleback Hunter"] = { "Sim quest", " - Centaur Bracers: 1/8" }
    show("nameplate5", "Bristleback Hunter", "H-22")
    check(near.nameplate5 and near.nameplate5.kind == "loot" and near.nameplate5.art.count.text == "7" and WarlockSixtyDB.tipQuests.loot,
      "a mob whose name shares nothing with the quest item is recognised from its own tooltip")
    show("nameplate6", "Zhevra Runner", "H-23")
    check(near.nameplate6 == nil, "once tooltips are known to list drops, a shared word alone (Zhevra Runner, Zhevra Hooves) no longer counts when the tooltip lists none")
    related["H-24"] = true
    show("nameplate7", "Nameless Thing", "H-24")
    check(near.nameplate7 and near.nameplate7.kind == "other" and near.nameplate7.art.count.text == "",
      "a mob the game says counts for a quest, without saying how, still gets a quest mark")
    for i = 1, 7 do hide("nameplate" .. i) end

    -- WoW hides names in combat: a mob recognised before keeps its icon and its count moves on
    show("nameplate1", "Kolkar Stormer", "H-30")
    state.combat, hidden = true, true
    objs[1] = { text = "Kolkar Stormer slain: 3/6", type = "monster" }
    fire("QUEST_LOG_UPDATE"); settle()
    check(near.nameplate1 and near.nameplate1.art.shown and near.nameplate1.art.count.text == "3",
      "with names hidden in combat a recognised quest mob keeps its icon, and the count follows the quest log")
    show("nameplate2", "Kolkar Stormer", "H-31")
    check(near.nameplate2 == nil, "a mob whose name is hidden isn't guessed at (and hidden values cause no error)")
    objs[1] = { text = "Kolkar Stormer slain: 6/6", type = "monster", finished = true }
    fire("QUEST_LOG_UPDATE"); settle()
    check(near.nameplate1 == nil, "when the objective is finished its icons go, even in combat")
    objs[1] = { text = "Kolkar Stormer slain: 3/6", type = "monster" }
    state.combat, hidden = false, false
    fire("QUEST_LOG_UPDATE"); fire("PLAYER_REGEN_ENABLED"); settle()
    check(near.nameplate1 and near.nameplate2, "after combat everything in view is looked at again")
    hide("nameplate1"); hide("nameplate2")

    -- the hunt list: suggestions, adding, the alarm
    T = T + 1000
    SlashCmdList.WARLOCKSIXTY("hunt")
    local w = hh.ui().win
    check(w.shown and w.ideas[1].name == "Barak Kodobane" and w.ideas[2].name == "Kolkar Stormer",
      "the hunt window suggests what your quests want killed, a single named mob first")
    w.ideas[1]:Click()
    check(hh.isPinned("barak kodobane") and w.pins[1].name == "Barak Kodobane" and hunt.hunt[1] == "Barak Kodobane" and rowText():find("Barak Kodobane · not seen", 1, true),
      "clicking one puts it on this character's hunt list, and the Nearby list says it hasn't been seen")
    -- the rare beasts of the zone you're in
    local z, wasLevel = w.zone, UnitLevel
    check(z.title.text:find("in this zone", 1, true) and not z.rows[1].shown and z.none.text ~= "", "with no zone name there's nothing to pick, and the window says so")
    function GetRealZoneText() return "The Barrens" end
    function UnitLevel() return 19 end
    w.scripts.OnUpdate(w, 1.1)
    check(z.title.text:find("Rare beasts to tame in The Barrens", 1, true) and z.none.text == "" and z.rows[1].name == "Dishu" and z.rows[5].name == "Azzere the Skyblade" and not z.rows[6].shown,
      "changing zone while the window is open lists that zone's rare beasts, lowest level first")
    check(z.rows[3].text.text:find("|cff40ff4019+", 1, true) and z.rows[4].text.text:find("|cffff606023+", 1, true), "a level you can tame is green, a higher one red, a rare elite has a +")
    z.rows[4]:Click()
    check(hh.isPinned("Humar the Pridelord") and z.rows[4].text.text:find("(hunting)", 1, true), "clicking one hunts it, and it stays in the list, marked")
    z.rows[4]:Click()
    check(not hh.isPinned("Humar the Pridelord"), "clicking it again stops")
    z.all:Click()
    check(hh.isPinned("Dishu") and hh.isPinned("Snort the Heckler") and hh.isPinned("Takk the Leaper") and not hh.isPinned("Humar the Pridelord"), "Hunt them all takes those you can tame now")
    for _, name in ipairs({ "Dishu", "Snort the Heckler", "Takk the Leaper" }) do hh.remove(name) end
    z.rows[4].scripts.OnEnter(z.rows[4])
    check(table.concat(GameTooltip.lines, " "):find("Rare elite, level 23 Cat You can tame it from level 23", 1, true), "pointing at one says what it is and when you can tame it")
    function GetRealZoneText() return "Barrens" end
    check(#hns.rares.here() == 5 and #hns.rares.here("Orgrimmar") == 0, "a zone is found with or without its The, and an unknown one is just empty")
    for zone, list in pairs(hns.rares.BY_ZONE) do
      if #list > hh.zone.ROWS then error(zone .. " has more beasts than the window has rows") end
      for i = 2, #list do if list[i].level < list[i - 1].level then error(zone .. " isn't in level order") end end
    end
    GetRealZoneText, UnitLevel = nil, wasLevel
    w.box:SetText("  Mazz[ra];nache ")
    w.add:Click()
    check(hh.isPinned("Mazzranache"), "a typed name is cleaned of brackets, slashes and the like")
    local n = #played
    show("nameplate1", "Barak Kodobane", "H-40")
    local p = near.nameplate1
    check(p.kind == "pin" and p.art.label.text == "WANTED" and p.art.icon.texture:find("RaidTargetingIcon_8", 1, true) and p.art.line and p.art.line.shown
      and played[n + 1] == 12889 and #played == n + 1 and hh.ui().banner.shown and hh.ui().banner.text.text == "BARAK KODOBANE",
      "a hunted mob coming near: its own alarm (not the quest ping), a banner, a big skull and a line to it")
    settle()
    fire("NAME_PLATE_UNIT_REMOVED", "nameplate1"); fire("NAME_PLATE_UNIT_ADDED", "nameplate1"); settle()
    check(#played == n + 2, "the alarm sounds twice, once per mob, not again when its nameplate flickers")
    range["H-40"] = true
    ticks()
    check(played[n + 3] == 8960 and not near.nameplate1.art.line.shown and hh.ui().banner.sub.text == "In range",
      "walking into range gives a second, different cue, and the line goes")
    settle()

    -- targeted beyond nameplate range
    u.target = { "Mazzranache", "H-42" }
    n = #played
    fire("PLAYER_TARGET_CHANGED")
    check(played[n + 1] == 12889 and not rowText():find("not seen", 1, true),
      "a hunted mob past nameplate range alarms as it's targeted")
    u.target = nil
    settle()
    for i = 1, 6 do hh.add("A Rather Long Mob Name Number " .. i) end
    check(#hh.pins() == 8 and hh.add("One Too Many") == nil, "the hunt list holds eight")
    hide("nameplate1"); hide("nameplate2")

    -- a pet or a player with the name isn't it; a friendly NPC is
    show("nameplate1", "Mazzranache", "H-50", { pet = true })
    check(near.nameplate1 == nil, "somebody's pet with a hunted name is ignored")
    show("nameplate2", "Mazzranache", "H-51", { friendly = true })
    check(near.nameplate2 and near.nameplate2.kind == "pin", "a friendly NPC can be hunted too")
    settle()
    hide("nameplate1"); hide("nameplate2")
    hh.slash("clear")
    check(#hh.pins() == 0 and rowText() == "", "clearing the hunt list empties the Nearby list")

    -- rares
    n = #played
    show("nameplate1", "Sister Rathtalon", "H-60", { class = "rare" })
    check(near.nameplate1.kind == "rare" and played[n + 1] == 8960 and near.nameplate1.art.label.text == "RARE", "a rare mob gets its own colour and sound")
    WarlockSixtyDB.opt.huntRareOff = true
    hh.refresh()
    check(near.nameplate1 == nil, "with rare alarms off it gets nothing")
    WarlockSixtyDB.opt.huntRareOff = nil
    show("nameplate2", "Kolkar Stormer", "H-61")
    WarlockSixtyDB.opt.huntIconOff = true
    hh.refresh()
    check(near.nameplate2 == nil, "with quest icons off quest mobs get none")
    WarlockSixtyDB.opt.huntIconOff = nil
    hide("nameplate1"); hide("nameplate2"); settle()

    -- the binding, on whatever you point at; the settings buttons
    u.mouseover = { "Swiftmane", "H-70" }
    hh.toggleTarget()
    check(hh.isPinned("Swiftmane"), "Hunt my target takes the mouseover with nothing targeted")
    u.mouseover = nil
    w.size:Click(); w.sound:Click()
    check(w.size.text == "Icon size: large" and w.sound.text == "Alarm: Raid warning" and played[#played] == 8959, "icon size and alarm sound can be changed, and the sound previews")
    hh.toggleWindow()
    hh.slash("clear")
    WarlockSixtyDB.opt.huntSize, WarlockSixtyDB.opt.huntSound = nil, nil

    -- the opacity slider in the checklist header
    show("nameplate1", "Kolkar Stormer", "H-90"); show("nameplate2", "Sister Rathtalon", "H-91", { class = "rare" })
    local slider = hns.checklist.ui().opacity
    slider:SetValue(42)
    check(near.nameplate1.art.alpha == 0.4 and near.nameplate2.art.alpha == 1 and WarlockSixtyDB.opt.huntAlpha == 0.4
      and slider.label.text == "Marker opacity 40%" and slider.icon.alpha == 0.4,
      "sliding Marker opacity changes the quest markers showing right away (in 5% steps), not a rare mob's")
    tapped["H-90"] = true; ticks()
    check(math.abs(near.nameplate1.art.alpha - 0.14) < 1e-9, "a tapped mob is fainter still")
    slider.scripts.OnMouseWheel(slider, -20)
    check(hh.opacity() == 0.1, "it stops at 10%, so the markers can't get lost")
    slider:SetValue(100)
    hide("nameplate1"); hide("nameplate2"); settle()

    -- quest items on the ground: the object WoW's Interact would pick gets the same marker
    ;(function()
    local cv = { SoftTargetInteract = 1, SoftTargetNameplateInteract = 0, SoftTargetInteractArc = 0, SoftTargetInteractRange = 10, SoftTargetIconGameObject = 0 }
    local tried = 0
    GetCVar = function(k) if cv[k] then return tostring(cv[k]) end return keep.GetCVar(k) end
    SetCVar = function(k, v)
      if cv[k] then
        tried = tried + 1
        if state.combat then error("blocked in combat") end
        cv[k] = math.min(tonumber(v), k == "SoftTargetInteractRange" and 20 or 99)
      elseif keep.SetCVar then keep.SetCVar(k, v) end
    end
    -- what 1.18.0 raised is put back as you log out (or /reload), and nothing is written before
    hunt.itemCvars = { SoftTargetNameplateInteract = { 0, 1 }, SoftTargetInteractRange = { 10, 20 }, SoftTargetInteractArc = { 0, 1 } }
    cv.SoftTargetNameplateInteract, cv.SoftTargetInteractRange, cv.SoftTargetInteractArc = 1, 20, 2
    fire("PLAYER_ENTERING_WORLD"); settle()
    check(tried == 0, "WoW's interact settings aren't written while you play")
    fire("PLAYER_LOGOUT")
    check(cv.SoftTargetNameplateInteract == 0 and cv.SoftTargetInteractRange == 10 and cv.SoftTargetInteractArc == 2 and hunt.itemCvars == nil,
      "logging out puts back what 1.18.0 raised, except one you've changed since")
    cv.SoftTargetInteractArc, tried = 0, 0

    UnitIsGameObject = function(x) return u[x] ~= nil and u[x].object == true end
    UnitExists = function(x) return (u[x] ~= nil and not u[x].object) or x == "player" end -- in case WoW says no for objects
    UnitIsUnit = function(a, b) return a == b or (u[a] ~= nil and u[b] ~= nil and u[a][2] == u[b][2]) end
    objs[#objs + 1] = { text = "Serpentbloom: 3/10", type = "item" }
    fire("QUEST_LOG_UPDATE"); settle()
    local function face(name, guid, plateUnit)
      u.softinteract = name and { name, guid, object = true, friendly = true } or nil
      if plateUnit then u[plateUnit] = { name, guid, object = true, friendly = true }; frames_[plateUnit] = frames_[plateUnit] or widget() end
      fire("PLAYER_SOFT_INTERACT_CHANGED")
      if plateUnit then fire("NAME_PLATE_UNIT_ADDED", plateUnit) end
    end
    local function count() local n = 0; for _ in pairs(near) do n = n + 1 end return n end
    local sounds = #played
    state.combat = true
    face("Serpentbloom", "GameObject-0-1", "nameplate5")
    local b = near.nameplate5
    check(b and b.kind == "loot" and b.art.shown and b.art.count.text == "7" and b.art.icon.texture:find("Bag_08", 1, true) and b.art.beam[1].shown
      and count() == 1 and rowText() == "Serpentbloom 7 left" and #played == sounds,
      "a Serpentbloom in front of you gets the bag, the count left and the beam, once, in combat too")
    state.combat = false
    local art = b.art
    u.softinteract = nil; fire("PLAYER_SOFT_INTERACT_CHANGED"); hide("nameplate5"); settle()
    check(count() == 0 and not art.shown and rowText() == "", "turning away takes it off")

    -- a client that never announces an object's nameplate, only answers for softinteract
    frames_.softinteract = widget()
    face("Serpentbloom", "GameObject-0-2")
    check(near.softinteract and near.softinteract.art.shown and near.softinteract.art.plate == frames_.softinteract, "it's drawn on the interact target's nameplate when WoW announces none")
    local first = near.softinteract.art
    frames_.softinteract = widget()
    u.softinteract[2] = "GameObject-0-3"
    ticks()
    check(near.softinteract.art ~= first and not first.shown and near.softinteract.art.shown, "moving on to the next plant moves the marker, leaving none behind")
    objs[#objs] = { text = "Serpentbloom: 4/10", type = "item" }
    fire("QUEST_LOG_UPDATE"); settle()
    check(near.softinteract.art.count.text == "6", "picking one counts down")
    frames_.softinteract = nil
    ticks()
    local mid = near.softinteract.art
    check(mid.spot and mid.shown and mid.count.text == "Serpentbloom 6" and not mid.beam[1].shown and rowText() == "Serpentbloom 6 left",
      "with no nameplate at all the bag shows mid-screen, with its name and no beam")
    state.combat = true; ticks()
    check(near.softinteract.art == nil and not mid.shown and rowText() == "Serpentbloom 6 left", "not mid-screen while you're fighting (the Nearby list still has it)")
    state.combat = false; ticks()
    check(near.softinteract.art == mid and mid.shown, "it's back after")
    local covered = widget(); covered.IsVisible = function() return false end
    frames_.softinteract = covered; ticks()
    check(near.softinteract.art == mid, "a nameplate that isn't showing doesn't count")
    frames_.softinteract = nil
    hh.refresh()
    check(WarlockSixtyDB.diag.hunt:find("quest items and loot: 5, interact settings 1/0/0/0/10", 1, true)
, "Diagnostics says so, with the items drawn and WoW's settings")
    check(WarlockSixtyDB.diag.interact:find("last object: Serpentbloom (interact), cursor none, quest says no, game says nil/nil/nil, marker mid-screen (no nameplate)", 1, true), "...and what WoW said about it")

    face("Mailbox", "GameObject-0-4")
    check(count() == 0, "an object no quest wants gets nothing")
    u.softinteract = { "Serpentbloom", "Creature-0-9", friendly = true }; fire("PLAYER_SOFT_INTERACT_CHANGED")
    check(count() == 0, "a friendly NPC or a corpse you could interact with isn't an object")

    -- a quest taken while already facing its plant (and no nameplates about)
    for x in pairs(u) do if x:find("^nameplate") then hide(x) end end
    face("Peacebloom", "GameObject-0-10")
    objs[#objs + 1] = { text = "Peacebloom: 0/2", type = "item" }
    fire("QUEST_LOG_UPDATE"); settle()
    check(near.softinteract and near.softinteract.name == "Peacebloom", "a quest accepted while facing its plant marks it at once")
    table.remove(objs)

    -- what comes out of an object is learned, whatever it's called
    objs[#objs + 1] = { text = "Stolen Silver: 0/1", type = "item" }
    fire("QUEST_LOG_UPDATE"); settle()
    face("Raptor Nest Pile", "GameObject-0-5")
    check(count() == 0, "an object whose name says nothing isn't known yet")
    GetNumLootItems = function() return 1 end
    GetLootSlotInfo = function() return "Interface\\Icons\\INV_Misc_Coin_01", "Stolen Silver", 1 end
    GetLootSourceInfo = function() return "GameObject-0-5", 1 end
    fire("LOOT_OPENED")
    GetNumLootItems, GetLootSlotInfo, GetLootSourceInfo = nil, nil, nil
    face("Raptor Nest Pile", "GameObject-0-6")
    check(near.softinteract and near.softinteract.kind == "loot" and WarlockSixtyDB.questDrops["stolen silver"]["Raptor Nest Pile"], "...until you loot the quest item from one")
    WarlockSixtyDB.questDrops["stolen silver"] = nil

    u.softinteract = nil; fire("PLAYER_SOFT_INTERACT_CHANGED"); settle()
    check(count() == 0 and rowText():find("Raptor Nest Pile · loot", 1, true), "turned away from, something you've looted before stays in the Nearby list")
    hh.clearLoot("Raptor Nest Pile"); check(not rowText():find("Raptor Nest", 1, true), "...until you click it away")

    -- in a dungeon WoW may hide its name: the game's own yes still marks it
    for i = #objs, 1, -1 do if objs[i].type == "item" and not objs[i].text:find("Serpentbloom") then table.remove(objs, i) end end
    fire("QUEST_LOG_UPDATE"); settle()
    hidden = true
    C_QuestLog.UnitIsRelatedToActiveQuest = function(x) return x == "softinteract" end
    face("Serpentbloom", "GameObject-0-7")
    check(near.softinteract and near.softinteract.kind == "loot" and near.softinteract.m.maybe and rowText():find("Quest item 6 left", 1, true),
      "with its name hidden, an object the game says a quest wants is taken for the only item you're collecting (marked maybe)")
    hidden = false
    C_QuestLog.UnitIsRelatedToActiveQuest = function() return false end

    -- the option in the hunt list window, which puts WoW's settings back
    face("Serpentbloom", "GameObject-0-8")
    if not hh.ui().win.shown then hh.toggleWindow() end
    local cb = hh.ui().win.checks[5]
    check(cb.key == "huntItemOff" and cb:GetChecked() and near.softinteract, "the hunt list window has Quest items on the ground, on")
    cb:SetChecked(false); cb:Click()
    check(near.softinteract == nil, "unticking it stops the markers")
    cb:SetChecked(true); cb:Click()
    check(near.softinteract and tried == 0, "ticking it brings them back, and neither writes a WoW setting")
    cv.SoftTargetInteract, cv.GamePadEnable = 0, 0; hh.toggleWindow(); hh.toggleWindow()
    check(hh.ui().win.foot.text:find("Interact Key is off", 1, true), "the window says when WoW's Interact Key is off")
    cv.GamePadEnable = 1; hh.toggleWindow(); hh.toggleWindow() -- Blizzard turns it off itself while you fight
    check(not hh.ui().win.foot.text:find("Interact Key", 1, true), "...but not with a gamepad, where Blizzard switches it")

    -- loot: a bag over a body or a chest
    local loot, reads = { ["Creature-0-20"] = true }, 0
    CanLootUnit = function(g) reads = reads + 1; return loot[g] == true, true end
    local soft = widget()
    local function bodyAt(name, guid, plateUnit)
      dead[guid] = true
      u.softinteract = { name, guid }
      frames_[plateUnit] = frames_[plateUnit] or widget()
      frames_[plateUnit].UnitFrame = { SoftTargetFrame = soft }
      fire("PLAYER_SOFT_INTERACT_CHANGED")
      u[plateUnit] = { name, guid }
      fire("NAME_PLATE_UNIT_ADDED", plateUnit); settle()
    end
    sounds = #played
    bodyAt("Kolkar Drudge", "Creature-0-20", "nameplate6")
    b = near.nameplate6
    check(count() == 1 and b.kind == "take" and b.art.shown and b.art.icon.texture:find("Bag_10", 1, true) and b.art.count.text == "" and b.art.beam[1].shown
      and rowText() == "Kolkar Drudge · loot" and #played == sounds and soft.alpha == nil,
      "a body with loot for you gets a loot bag and a beam, and Blizzard's own frames aren't touched")
    WarlockSixtyDB.opt.huntAlpha = 0.5; hh.refresh()
    check(b.art.alpha == 0.5, "Marker opacity applies to it")
    WarlockSixtyDB.opt.huntAlpha = nil
    loot["Creature-0-20"] = nil
    ticks()
    check(count() == 0 and not b.art.shown, "once it's looted the bag goes")
    hide("nameplate6")
    bodyAt("Kolkar Drudge", "Creature-0-21", "nameplate6")
    check(count() == 0, "a body with nothing for you gets none")
    loot["Creature-0-21"] = true
    fire("PLAYER_SOFT_INTERACT_CHANGED")
    check(count() == 1, "...until it has")
    u.softinteract = nil; hide("nameplate6"); settle()
    -- a quest mob dying in front of you turns from a sword into a bag
    show("nameplate7", "Kolkar Stormer", "Creature-0-22")
    check(near.nameplate7.kind == "kill", "a living quest mob has its sword")
    dead["Creature-0-22"] = true
    u.softinteract = u.nameplate7
    ticks()
    loot["Creature-0-22"] = true -- a moment after it dies
    settle()
    check(near.nameplate7 and near.nameplate7.kind == "take" and count() == 1, "killed, it gets the loot bag instead")
    u.softinteract = nil; hide("nameplate7"); fire("PLAYER_SOFT_INTERACT_CHANGED"); settle()
    CanLootUnit = nil
    -- the gamepad: no nameplate for a body (Blizzard keeps them off). What Blizzard's own Interact button
    -- goes by says whether there's loot, for the interact target and for your target.
    local take, reach = { ["Creature-0-23"] = true }, false
    UnitHasLootInteraction = function(x) return u[x] ~= nil and take[u[x][2]] == true end
    UnitIsInInteractRange = function() return reach end
    dead["Creature-0-23"] = true
    u.softinteract = { "Kolkar Drudge", "Creature-0-23" }
    fire("PLAYER_SOFT_INTERACT_CHANGED")
    local e = near.softinteract
    check(e and e.kind == "take" and e.art.spot and e.art.shown and e.art.count.text == "Loot: Kolkar Drudge" and not e.inRange and rowText() == "Kolkar Drudge · loot",
      "with a gamepad, a body with loot gets a loot bag mid-screen, with its name")
    reach = true; ticks()
    check(e.inRange and e.art.back.color[2] > e.art.back.color[1] and rowText() == "Kolkar Drudge · loot, in reach", "it turns green once it's in reach")
    take["Creature-0-23"] = nil; ticks()
    check(count() == 0 and not e.art.shown and rowText() == "", "looted, it goes")
    u.softinteract = nil; fire("PLAYER_SOFT_INTERACT_CHANGED"); settle()
    reach = false
    -- your target, killed from a distance: it isn't the interact target yet
    CanLootUnit = function(g) return take[g] == true, false end
    u.target = { "Kolkar Drudge", "Creature-0-24" }
    state.combat = true; fire("PLAYER_TARGET_CHANGED")
    check(count() == 0, "a living target gets no bag")
    local w = hh.ui().watcher
    local function second() w.scripts.OnUpdate(w, 1.1) end
    check(w.shown, "...but it's watched")
    dead["Creature-0-24"], take["Creature-0-24"] = true, true
    second()
    check(near.target and near.target.art == nil and rowText() == "Kolkar Drudge · loot", "killed while others still fight, it's in the Nearby list only")
    state.combat = false; ticks()
    check(near.target.art and near.target.art.spot and near.target.art.shown and near.target.art.count.text == "Loot: Kolkar Drudge", "after the fight it gets the bag, with no event to say so")
    u.softinteract = u.target; fire("PLAYER_SOFT_INTERACT_CHANGED")
    check(count() == 1 and near.softinteract.art.shown and rowText() == "Kolkar Drudge · loot", "walked up to, it's still one bag")
    u.softinteract = nil; fire("PLAYER_SOFT_INTERACT_CHANGED")
    check(near.target and near.target.art.shown, "turned away from, it's your target's again")
    -- a second one, and one that dies on its nameplate: listed without facing them
    show("nameplate8", "Kolkar Drudge", "Creature-0-25")
    dead["Creature-0-25"], take["Creature-0-25"] = true, true
    state.combat = true; hide("nameplate8"); state.combat = false; second()
    u.target = nil; fire("PLAYER_TARGET_CHANGED"); second()
    check(count() == 0 and rowText() == "Kolkar Drudge x2 · loot", "bodies you aren't facing are counted in the Nearby list")
    check(WarlockSixtyDB.diag ~= nil and hh.ui().stats.far == 2, "...and in Diagnostics")
    WarlockSixtyDB.opt.huntLoot = false; second()
    check(rowText() == "", "not with loot bags off")
    WarlockSixtyDB.opt.huntLoot = true
    check(not w.shown, "with nothing left to watch, it stops")
    u.target = { "Kolkar Drudge", "Creature-0-25" }; dead["Creature-0-25"] = nil; fire("PLAYER_TARGET_CHANGED"); dead["Creature-0-25"] = true
    second(); check(near.target ~= nil, "watched again")
    take = {}; second()
    check(count() == 0 and rowText() == "" and not w.shown, "looted, they leave the list and it stops")
    u.target = nil; fire("PLAYER_TARGET_CHANGED"); settle()
    -- the game's own loot event: bodies behind you, no target, no nameplate, nothing asked
    do
      CanLootUnit = nil
      local north, west, facing, speed = 100, 50, 0, 0
      local world = {} -- [guid] = where the mob is: only the range checks below know, the addon can't ask
      UnitPosition = function() return north, west, 0, 1 end
      GetPlayerFacing = function() return facing end
      GetUnitSpeed = function() return speed end
      local reach = { [8149] = 5, [9606] = 10, [4559] = 15, [10645] = 20, [13289] = 25, [835] = 30, [18904] = 35, [4945] = 40 }
      local canAttack, asked = UnitCanAttack, 0
      UnitCanAttack = function() return true end
      IsItemInRange = function(id, x)
        asked = asked + 1
        local at = u[x] and not dead[u[x][2]] and world[u[x][2]]
        if at and reach[id] then return math.sqrt((at[1] - north) ^ 2 + (at[2] - west) ^ 2) <= reach[id] end
      end
      local function guide() return hh.ui().guide end
      local function yards() local g = guide(); return g and g.shown and tonumber(tostring(g.text.text):match("~(%d+) yd")) or nil end
      -- shot from 28 yards north of you; it dies there
      world["Creature-0-40"] = { 128, 50 }
      u.target = { "Kolkar Drudge", "Creature-0-40" }; fire("PLAYER_TARGET_CHANGED")
      state.combat = true; second()
      dead["Creature-0-40"] = true; fire("UNIT_LOOT", "Creature-0-40", true)
      state.combat = false; second()
      local p, way = hh.ui().pile, hh.ui().way
      check(p and p.art.shown and p.art.count.text:find("Loot: Kolkar Drudge", 1, true) and not p.art.beam[1].shown and count() == 0
        and rowText() == "Kolkar Drudge · loot", "the game says a body has loot: a bag mid-screen, without facing it")
      check(guide().shown and way.shown and math.abs(way.angle) < 0.02 and math.abs(yards() - 28) <= 2, "the arrow points to where the body is, with about how far")
      take["Creature-0-40"] = true; second()
      check(near.target and near.target.art.shown and not p.art.shown and guide().shown and way.shown and guide().on == near.target.art,
        "still your target it keeps a bag of its own, as in 1.19.0, and the arrow goes with that one")
      local last, fell = yards(), true
      for _ = 1, 4 do north = north + 4; second(); fell = fell and yards() < last; last = yards() end
      check(fell and math.abs(last - 12) <= 3, "walking up to it, the distance only goes down")
      north = 125; second(); second()
      check(near.target and near.target.art.shown and not guide().shown, "a few yards off there's just its bag")
      take["Creature-0-40"] = nil
      u.target = nil; fire("PLAYER_TARGET_CHANGED")
      north = 158; second()
      check(p.art.shown and way.shown and math.abs(math.abs(way.angle) - math.pi) < 0.05 and math.abs(yards() - 30) <= 3, "walked past, it points behind you")
      facing = math.pi / 2; second()
      check(math.abs(way.angle - math.pi / 2) < 0.05, "...and turns as you do")
      facing = facing + 0.4; hh.ui().watcher.scripts.OnUpdate(hh.ui().watcher, 0.05)
      check(math.abs(way.angle - math.pi / 2 + 0.4) < 0.05, "...smoothly, between the checks")
      do -- leaving it behind: one soft shake, once
        local pad, shakes = C_GamePad, 0
        C_GamePad = { SetVibration = function() shakes = shakes + 1 end }
        second(); check(shakes == 0, "no shake while the loot is still near")
        north = 175; second(); second(); north = 180; second()
        check(shakes == 1 and hns.tools.ui().buzz.last == "loot", "40 yards past loot you haven't taken, the controller shakes once")
        check(hh.snapshot():find("1 with loot: Kolkar Drudge (", 1, true) and hh.snapshot():find("arrow %-?%d+ degrees"), "a flag would say what loot is about and where the arrow points: " .. hh.snapshot())
        C_GamePad, north = pad, 158; second()
      end
      -- the drawing: solid, and near things are bigger
      do
        local function span(a, b, i) return math.abs(a.corner[i][1] - b.corner[i][1]) end
        local q = way.quads
        local function head() local t = q[10].corner; return t[1][2], math.abs(t[2][1] - t[3][1]) end
        facing = math.pi; second(); local aheadY, aheadW = head()
        facing = 0; second(); local behindY, behindW = head()
        check(aheadY > 15 and behindY < -15 and behindW > aheadW * 1.05, "pointing ahead the tip is up and small, pointing behind it's down and big")
        local sides = 0
        for i = 3, 9 do if q[i].shown then sides = sides + 1 end end
        check(sides >= 2 and sides <= 5, "only the sides turned towards you are drawn")
      end
      -- running away from it: that says nothing about where it is, so the last good reading stays
      north, facing = 100, 0
      world["Creature-0-41"] = { 118, 50 }
      u.target = { "Kolkar Drudge", "Creature-0-41" }; fire("PLAYER_TARGET_CHANGED"); state.combat = true; second()
      speed, facing, north = 7, math.pi, 95; second()
      local b41 = hh.ui().bodies["Creature-0-41"]
      check(math.abs(b41.x - 117.5) < 3 and math.abs(b41.y - 50) < 0.1, "running from it doesn't turn it round")
      speed, facing = 0, 0
      fire("UNIT_SPELLCAST_SUCCEEDED", "player"); fire("UNIT_SPELLCAST_SUCCEEDED", "party1")
      dead["Creature-0-41"] = true; fire("UNIT_LOOT", "Creature-0-41", true)
      check(not p.art.shown, "not while you fight")
      state.combat = false; u.target = nil; fire("PLAYER_TARGET_CHANGED"); second()
      check(p.art.shown and p.art.count.text:find("+1", 1, true), "but after, and a second body is counted on the same bag")
      -- one whose place isn't known (your pet's, say): the arrow back to where you stood, as in 1.19.0, but no made-up number
      fire("UNIT_LOOT", "Creature-0-41", false); fire("UNIT_LOOT", "Creature-0-40", false)
      fire("UNIT_LOOT", "Creature-0-43", true); second()
      check(p.art.shown and not guide().shown, "a body it couldn't place has a bag, and nothing more while you stand there")
      north = north + 20; second()
      check(p.art.shown and way.shown and math.abs(math.abs(way.angle) - math.pi) < 0.05 and not yards() and guide().text.text == "", "walk off, and the arrow leads back, with no number")
      north = north - 20
      -- WoW can say how far your target is now, and it can't be where it was thought to be
      do
        local rec = hh.ui().bodies["Creature-0-43"]
        rec.x, rec.y, rec.map = north + 60, 50, 1
        dead["Creature-0-43"], take["Creature-0-43"] = true, true
        u.target = { "Kolkar Drudge", "Creature-0-43" }; fire("PLAYER_TARGET_CHANGED"); second()
        check(yards() == 60 and way.shown, "with nothing to say otherwise, the spot counts")
        CheckInteractDistance = function(_, i) return i == 4 end
        second()
        check(near.target.art.shown and guide().shown and not way.shown and guide().text.text == "within 28 yd", "when WoW's own check disagrees, the arrow goes and only what WoW says is shown")
        CheckInteractDistance = function() return true end
        second()
        check(near.target.art.shown and not guide().shown, "...and nothing once you're there")
        CheckInteractDistance = nil
        take["Creature-0-43"] = nil; u.target = nil; fire("PLAYER_TARGET_CHANGED")
      end
      fire("UNIT_LOOT", "Creature-0-43", false)
      -- the range checks don't answer: the Hunter's own shot still tells roughly
      IsItemInRange = function() end
      local shot = IsSpellInRange
      IsSpellInRange = function(sp) return sp == "Auto Shot" and 1 or 0 end
      u.target = { "Kolkar Drudge", "Creature-0-44" }; fire("PLAYER_TARGET_CHANGED"); second()
      check(hh.ui().stats.range == "8 to 35 yd", "without item checks, Auto Shot says 8 to 35 yards")
      IsSpellInRange = shot
      u.target = nil; fire("PLAYER_TARGET_CHANGED")
      fire("UNIT_LOOT", "Creature-0-44", false)
      -- two known bodies for what follows
      for _, g in ipairs({ "Creature-0-40", "Creature-0-41" }) do
        fire("UNIT_LOOT", g, true)
        local rec = hh.ui().bodies[g]
        rec.name, rec.x, rec.y, rec.map = "Kolkar Drudge", 130, 50, 1
      end
      second()
      -- facing one of them: its own bag goes first
      take["Creature-0-40"], dead["Creature-0-40"] = true, true
      u.softinteract = { "Kolkar Drudge", "Creature-0-40" }; fire("PLAYER_SOFT_INTERACT_CHANGED"); second()
      check(near.softinteract.art.shown and not p.art.shown, "the body you face has the only bag mid-screen")
      take["Creature-0-40"] = nil; u.softinteract = nil; fire("PLAYER_SOFT_INTERACT_CHANGED")
      fire("UNIT_LOOT", "Creature-0-40", false); second()
      check(p.art.shown and not p.art.count.text:find("+1", 1, true), "looted, it's no longer counted")
      north = 500; second()
      check(not p.art.shown, "far away, it's left behind")
      UnitPosition = function() return nil end; second()
      check(p.art.shown and not guide().shown, "in a dungeon, where WoW doesn't say where you are, there's a bag but no arrow")
      fire("UNIT_LOOT", "GameObject-0-1", true)
      check(not p.art.count.text:find("+1", 1, true), "a chest isn't a body")
      WarlockSixtyDB.opt.huntLoot = false; second()
      check(not p.art.shown and not w.shown, "with loot bags off, none")
      WarlockSixtyDB.opt.huntLoot = true
      fire("UNIT_LOOT", "Creature-0-42", true)
      check(p.art.shown and p.art.count.text == "Loot: a body", "a body it can't name still gets a bag")
      T = T + 400; second(); check(p.art.shown, "it's kept for a good while")
      T = T + 201; second()
      check(not p.art.shown and not w.shown, "after ten minutes it's dropped")
      local st = hh.ui().stats
      check(st.lootYes == 6 and st.lootNo == 5, "Diagnostics count the game's loot events")
      -- a body you leave behind: from far off WoW says "no loot" of any body, which doesn't count
      do
        UnitPosition = function() return north, west, 0, 1 end
        north, west, facing, speed = 100, 50, 0, 0
        CanLootUnit = function() local close = north < 200; return close and take["Creature-0-60"] == true, false end
        take["Creature-0-60"] = true; fire("UNIT_LOOT", "Creature-0-60", true); second()
        check(p.art.shown and hh.ui().bodies["Creature-0-60"].asked, "a body WoW says has loot when asked")
        north = 260; second(); second()
        check(p.art.shown and way.shown and math.abs(math.abs(way.angle) - math.pi) < 0.05, "160 yards on, WoW says it has none: the bag stays, with the arrow back")
        north = 110; take["Creature-0-60"] = nil; second()
        check(not p.art.shown and not hh.ui().bodies["Creature-0-60"], "back near it, no means no")
        CanLootUnit = nil
      end
      -- a herb you turn away from
      do
        local cursorWas, close, ids = SetUnitCursorTexture, false, 0
        SetUnitCursorTexture = function(tex, x) if not u[x] or not u[x].object then return false end tex.GetAtlas = function() return "Cursor Crosshair_GatherHerbs_64" end return true end
        UnitIsInInteractRange = function() return close end
        local function herb(name) ids = ids + 1; u.softinteract = { name, "GameObject-0-9" .. ids, object = true, friendly = true }; fire("PLAYER_SOFT_INTERACT_CHANGED"); return u.softinteract[2] end
        local function away() u.softinteract = nil; fire("PLAYER_SOFT_INTERACT_CHANGED"); ticks(); second() end
        local function pick(guid) GetNumLootItems, GetLootSourceInfo = function() return 1 end, function() return guid, 1 end; fire("LOOT_OPENED"); GetNumLootItems, GetLootSourceInfo = nil, nil; fire("LOOT_CLOSED") end
        north, west, facing, speed = 100, 50, 0, 7
        local guid = herb("Earthroot"); second()
        local own = near.softinteract
        check(own and own.kind == "take" and own.art.shown and own.art.count.text == "Loot: Earthroot" and not p.art.shown and not guide().shown, "a herb you face has its bag as before, and no arrow")
        close, speed, north = true, 0, 113; ticks()
        facing = math.pi; away()
        check(near.softinteract == nil and p.art.shown and p.art.count.text == "Loot: Earthroot" and rowText() == "Earthroot · loot", "turned away from, its bag and its row stay")
        north = 73; second()
        check(way.shown and math.abs(math.abs(way.angle) - math.pi) < 0.05 and math.abs(yards() - 44) <= 1, "walk off, and an arrow leads back, with the distance")
        T = T + 700; second(); check(p.art.shown, "twelve minutes on it's still there")
        state.combat = true; second(); check(not p.art.shown, "not mid-screen while you fight")
        state.combat = false; second(); check(p.art.shown, "...back after")
        -- a second one, seen from further off
        close, speed, west, facing = false, 7, 150, 0; herb("Peacebloom"); away()
        check(p.art.count.text == "Loot: Peacebloom +1", "the nearest is named, the other counted")
        hh.clearLoot("Peacebloom"); check(p.art.count.text == "Loot: Earthroot", "clicked away in the Nearby list, it's gone")
        -- back to the first, and pick it
        north, west, close, speed = 113, 50, true, 0
        u.softinteract = { "Earthroot", guid, object = true, friendly = true }; fire("PLAYER_SOFT_INTERACT_CHANGED"); ticks()
        pick(guid); ticks(); away()
        check(not p.art.shown and rowText() == "", "picked, it's gone, though WoW offered it a moment longer")
        -- a vein with more in it
        u.softinteract = { "Copper Vein", "GameObject-0-990", object = true, friendly = true }; fire("PLAYER_SOFT_INTERACT_CHANGED"); pick("GameObject-0-990")
        T = T + 6; settle(); second(); away()
        check(p.art.shown and p.art.count.text == "Loot: Copper Vein", "still offered seconds later there's more in it, so it stays")
        -- somebody else takes it: you come back, look at its place, and WoW offers nothing
        north, facing = 109, math.pi; for _ = 1, 8 do second() end
        check(p.art.shown, "standing by it with your back to it doesn't remove it")
        facing = 0; second(); check(p.art.shown, "a glance doesn't either")
        cv.SoftTargetInteractRange = 10; for _ = 1, 9 do second() end
        check(p.art.shown, "nor does the mouse, with which WoW finds nothing"); cv.SoftTargetInteractRange = 20
        for _ = 1, 6 do second() end
        check(not p.art.shown and not w.shown, "looking right at its place for a few seconds with nothing there does")
        herb("Silverleaf"); away(); UnitPosition = function() return 0, 0, 0, 530 end; second()
        check(not p.art.shown, "on another continent it isn't shown")
        T = T + 901; second(); check(not next(hh.ui().bodies) and not w.shown, "after fifteen minutes it's forgotten")
        SetUnitCursorTexture, UnitIsInInteractRange = cursorWas, function() return false end
      end
      -- shot while standing at an angle to it: the spot is off by that angle, until WoW says more
      do
        local A, cid, was = hh.ui().aim, CheckInteractDistance, WarlockSixtyDB.diag.aim
        UnitPosition = function() return north, west, 0, 1 end
        WarlockSixtyDB.diag.aim = nil
        local body = "Creature-0-70"
        local bx, by = 100 + 32 * math.cos(0.7), 50 + 32 * math.sin(0.7) -- 40 degrees to your left
        local function real() return math.atan2(by - west, bx - north) end
        local function dist() return math.sqrt((bx - north) ^ 2 + (by - west) ^ 2) end
        local function off() local rec = hh.ui().bodies[body]; return math.deg(math.abs(math.atan2(rec.y - west, rec.x - north) - real())) end
        CheckInteractDistance = function(_, i) return dist() <= (i == 4 and 28 or 10) end
        local items = IsItemInRange
        IsItemInRange = function(id) if reach[id] and not dead[body] then return dist() <= reach[id] end end
        local function shoot()
          north, west, facing = 100, 50, 0
          dead[body], world[body] = nil, { bx, by }
          u.target = { "Kolkar Drudge", body }; fire("PLAYER_TARGET_CHANGED"); state.combat = true; second()
          dead[body], take[body] = true, true; fire("UNIT_LOOT", body, true); state.combat = false; second()
        end
        local function walk(yards, way)
          for _ = 1, yards do
            facing = way or real()
            north, west = north + math.cos(facing), west + math.sin(facing)
            T = T + 0.2; hh.ui().watcher.scripts.OnUpdate(hh.ui().watcher, 0.21)
          end
        end
        shoot()
        check(near.target and way.shown and math.abs(off() - 40) < 3, "shot at an angle, the first spot is off by it")
        walk(2)
        check(off() > 35 and A.fixes == 0, "without a clue it isn't touched")
        walk(6)
        check(A.fixes == 1 and off() < 15 and way.shown and math.abs(way.angle) < 0.27, "once WoW says it's within 28 yards the arrow turns to where it really is")
        walk(20)
        local count, source = GetNumLootItems, GetLootSourceInfo
        GetNumLootItems, GetLootSourceInfo = function() return 1 end, function() return body end
        fire("LOOT_OPENED")
        GetNumLootItems, GetLootSourceInfo = count, source
        check(tostring(WarlockSixtyDB.diag.aim):find("^30%-35 yd: off 4%d, then %d+$"), "when you loot it, Diagnostics note how far off the arrow was, before and after")
        fire("UNIT_LOOT", body, false); take[body] = nil; second()
        -- faced squarely: it was right, and stays put
        bx, by = 132, 50
        shoot(); walk(12)
        check(A.fixes == 1 and off() < 1, "shot straight ahead, the arrow was right and isn't moved")
        fire("UNIT_LOOT", body, false); take[body] = nil; second()
        -- switched off
        bx, by = 100 + 32 * math.cos(0.7), 50 + 32 * math.sin(0.7)
        SlashCmdList.WARLOCKSIXTY("aim"); shoot(); walk(10)
        check(A.fixes == 1 and off() > 30, "/w60 aim turns that off")
        SlashCmdList.WARLOCKSIXTY("aim")
        check(not WarlockSixtyDB.opt.huntAimOff, "...and on again")
        fire("UNIT_LOOT", body, false); take[body] = nil
        u.target = nil; fire("PLAYER_TARGET_CHANGED"); second()
        CheckInteractDistance, IsItemInRange, WarlockSixtyDB.diag.aim = cid, items, was
        north, west, facing = 100, 50, 0
      end
      -- the game refuses the arrow's drawing: the bag must still show, and it isn't tried again
      do
        local errs, had = WarlockSixtyDB.diag.errs, {}
        for k in pairs(errs) do had[k] = true end
        north, facing = 100, 0
        UnitPosition = function() return north, west, 0, 1 end
        fire("UNIT_LOOT", "Creature-0-45", true)
        local rec = hh.ui().bodies["Creature-0-45"]
        rec.name, rec.x, rec.y, rec.map = "Kolkar Drudge", 130, 50, 1
        second()
        check(p.art.shown and way.shown, "a body 30 yards off: bag and arrow")
        local tries = 0
        for _, q in ipairs(way.quads) do q.SetVertexOffset = function() tries = tries + 1; error("refused") end end
        facing = 1; second(); second()
        check(p.art.shown and p.art.count.text:find("Kolkar Drudge", 1, true) and yards() == 30 and not way.shown and hh.ui().watcher.shown and tries == 1,
          "if the game refuses the arrow, the bag and the distance stay, and it isn't tried again")
        guide().SetAlpha = function() error("refused") end
        second(); second()
        check(p.art.shown and not guide().shown and hh.ui().watcher.shown, "if it refuses the distance too, there's still the bag")
        for k in pairs(errs) do if not had[k] then errs[k] = nil end end
        fire("UNIT_LOOT", "Creature-0-45", false)
      end
      -- clicking a loot row: no longer tracked
      do
        local one, two, other = "Creature-0-80", "Creature-0-81", "Creature-0-82"
        for _, g in ipairs({ one, two, other }) do
          dead[g], take[g] = true, true; fire("UNIT_LOOT", g, true)
          hh.ui().bodies[g].name = g == other and "Plainstrider" or "Kolkar Drudge"
        end
        u.softinteract = { "Kolkar Drudge", one }; fire("PLAYER_SOFT_INTERACT_CHANGED"); settle(); second()
        check(rowText() == "Kolkar Drudge x2 · loot" or rowText():find("Kolkar Drudge", 1, true), "three bodies: a row for each name")
        local function row(name) for _, r in ipairs(hh.ui().list.rows) do if r.shown and r.name == name then return r end end end
        local pins = #hh.pins()
        row("Kolkar Drudge").scripts.OnClick(row("Kolkar Drudge"))
        check(not row("Kolkar Drudge") and near.softinteract == nil and row("Plainstrider") and #hh.pins() == pins,
          "clicking a loot row clears all it stands for, with the bag, and hunts nothing")
        fire("PLAYER_SOFT_INTERACT_CHANGED"); settle(); fire("UNIT_LOOT", two, true); second()
        check(not row("Kolkar Drudge") and near.softinteract == nil, "...for good, also when you face it or the game mentions it again")
        row("Plainstrider").scripts.OnClick(row("Plainstrider")); second()
        check(rowText() == "" and not p.art.shown and not w.shown, "with every row cleared, bag, arrow and list go")
        u.softinteract = nil; fire("PLAYER_SOFT_INTERACT_CHANGED")
        for _, g in ipairs({ one, two, other }) do take[g] = nil; fire("UNIT_LOOT", g, false) end
      end
      -- in a group: only what the game says you can loot, not every body with loot
      do
        local G, had = hh.ui().group, inGroupFlag
        inGroupFlag = true
        WarlockSixtyDB.diag.groupLoot = nil
        C_PartyInfo = C_PartyInfo or {}
        local method = C_PartyInfo.GetLootMethod
        C_PartyInfo.GetLootMethod = function() return 3 end
        UnitPosition = function() return north, west, 0, 1 end
        north = 100
        local can = {} -- has loot for you: true within reach, false further off (as WoW said in a real dungeon)
        CanLootUnit = function(g) if can[g] ~= nil then return true, can[g] end return false, false end
        local mine, theirs = "Creature-0-60", "Creature-0-61"
        can[mine], dead[mine], dead[theirs] = false, true, true
        fire("UNIT_LOOT", theirs, true); second()
        check(not p.art.shown and rowText() == "", "in a group, a body WoW says has no loot for you gets no bag")
        fire("UNIT_LOOT", mine, true); second()
        check(p.art.shown and not p.art.count.text:find("+1", 1, true) and rowText() == "Loot · loot",
          "...and yours does, also from afar, where WoW says you can't loot it yet")
        -- facing it: still not yours, whatever WoW's Interact picks
        u.softinteract = { "Kolkar Drudge", theirs }; fire("PLAYER_SOFT_INTERACT_CHANGED"); settle(); second()
        check(near.softinteract == nil, "facing someone else's body doesn't give it one")
        -- it becomes yours: whoever it was for has looted
        u.softinteract = nil; fire("PLAYER_SOFT_INTERACT_CHANGED")
        can[theirs] = true; second()
        check(p.art.count.text:find("+1", 1, true), "when it opens up to you, it gets its bag")
        can[theirs] = nil; second()
        check(p.art.shown and not p.art.count.text:find("+1", 1, true), "...and loses it when it's not yours after all")
        -- the game says yes but refuses: the bag goes at once, and stays away until there's news
        local wrong = "Creature-0-62"
        can[wrong], dead[wrong], take[wrong] = true, true, true
        fire("UNIT_LOOT", wrong, true)
        u.softinteract = { "Kolkar Drudge", wrong }; fire("PLAYER_SOFT_INTERACT_CHANGED"); settle()
        check(near.softinteract and near.softinteract.kind == "take", "the game says yes: a bag")
        fire("UI_ERROR_MESSAGE", 1, "Inventory is full.")
        check(near.softinteract ~= nil, "another red message changes nothing")
        ERR_LOOT_DIDNT_KILL = "You don't have permission to loot that corpse."
        fire("UI_ERROR_MESSAGE", 1, ERR_LOOT_DIDNT_KILL); second()
        check(near.softinteract == nil, "refused: its bag goes")
        u.softinteract = nil; fire("PLAYER_SOFT_INTERACT_CHANGED"); second()
        check(p.art.shown and not p.art.count.text:find("+1", 1, true), "...and it isn't counted when you turn away")
        fire("UNIT_LOOT", wrong, true); second()
        check(p.art.count.text:find("+1", 1, true), "news about it from the game counts again")
        -- only the check for the body you face says it's yours: remembered when you turn away
        local close = "Creature-0-63"
        CanLootUnit = nil
        dead[close], take[close] = true, true
        fire("UNIT_LOOT", mine, false); fire("UNIT_LOOT", wrong, false); fire("UNIT_LOOT", theirs, false)
        fire("UNIT_LOOT", close, true); second()
        check(p.art.shown, "a client that only has the event: the event counts")
        u.softinteract = { "Kolkar Drudge", close }; fire("PLAYER_SOFT_INTERACT_CHANGED"); settle()
        check(near.softinteract ~= nil, "...also when you face it")
        u.softinteract = nil; fire("PLAYER_SOFT_INTERACT_CHANGED"); second()
        check(p.art.shown, "...which stays when you turn away")
        local items, source = GetNumLootItems, GetLootSourceInfo
        GetNumLootItems, GetLootSourceInfo = function() return 2 end, function() return close end
        fire("LOOT_OPENED")
        GetNumLootItems, GetLootSourceInfo = items, source
        fire("UNIT_LOOT", close, false); second()
        check(not p.art.shown and not w.shown, "looted, it goes")
        local text = G.text()
        check(text:find("^loot method 3; ") and text:find("1x event yes, asked no answer, faced yes: looted", 1, true)
          and text:find("1x event yes, asked true/true, faced yes: refused", 1, true) and text:find("1x event yes, asked true/false, faced never: emptied without you", 1, true) and text:find("fought, no loot for you", 1, true),
          "what the game said about each body, and what came of it, is there for Diagnostics")
        -- on your own again: any loot is yours, and nothing is asked twice
        inGroupFlag = false
        fire("UNIT_LOOT", theirs, true); second()
        check(p.art.shown, "out of the group, a body with loot gets a bag as before")
        fire("UNIT_LOOT", theirs, false)
        inGroupFlag, C_PartyInfo.GetLootMethod, ERR_LOOT_DIDNT_KILL = had, method, nil
      end
      UnitPosition, GetPlayerFacing, GetUnitSpeed, IsItemInRange, UnitCanAttack = nil, nil, nil, nil, canAttack
    end
    CanLootUnit, UnitHasLootInteraction, UnitIsInInteractRange = nil, nil, nil
    -- places
    WarlockSixtyDB.lootPlaces = nil
    face("Battered Chest", "GameObject-0-30")
    check(near.softinteract.kind == "take", "a chest gets a loot bag")
    -- WoW's cursor knows a herb it can gather, whatever its name
    SetUnitCursorTexture = function(tex, x) tex.GetAtlas = function() return u[x][1] == "Silverleaf" and "Cursor Crosshair_GatherHerbs_64" or "Cursor_Mail_32" end return true end
    face("Silverleaf", "GameObject-0-36")
    check(near.softinteract and near.softinteract.kind == "take", "a herb you can gather gets one by its cursor")
    face("Mailbox", "GameObject-0-37")
    check(count() == 0, "a mailbox doesn't")
    SetUnitCursorTexture = nil
    face("Peacebloom", "GameObject-0-31")
    check(count() == 0, "a herb no quest wants gets none at first")
    GetNumLootItems, GetLootSourceInfo = function() return 1 end, function() return "GameObject-0-31", 1 end
    IsFishingLoot = function() return true end
    fire("LOOT_OPENED")
    check(WarlockSixtyDB.lootPlaces == nil, "fishing teaches it nothing")
    IsFishingLoot = nil
    fire("LOOT_OPENED")
    GetNumLootItems, GetLootSourceInfo = nil, nil
    face("Peacebloom", "GameObject-0-32")
    check(near.softinteract and near.softinteract.kind == "take" and WarlockSixtyDB.lootPlaces.Peacebloom, "once you've gathered one, it does")
    face("Serpentbloom", "GameObject-0-33")
    check(near.softinteract.kind == "loot", "a quest item keeps its quest bag and count")
    objs[#objs + 1] = { text = "Odd Thing: 0/2", type = "item" }
    fire("QUEST_LOG_UPDATE"); settle()
    C_QuestLog.UnitIsRelatedToActiveQuest = function(x) return x == "softinteract" end
    face("Strange Lump", "GameObject-0-34")
    check(near.softinteract.kind == "loot", "an object the game says a quest wants shows a bag, not an exclamation mark, even when it isn't clear which item")
    C_QuestLog.UnitIsRelatedToActiveQuest = function() return false end
    table.remove(objs); fire("QUEST_LOG_UPDATE"); settle()
    face("Battered Chest", "GameObject-0-35")
    WarlockSixtyDB.opt.huntLoot = false; hh.refresh()
    check(count() == 0, "with loot bags off, none")
    WarlockSixtyDB.opt.huntLoot, WarlockSixtyDB.lootPlaces = true, nil
    hh.toggleWindow()
    u.softinteract = nil; fire("PLAYER_SOFT_INTERACT_CHANGED"); settle()
    hunt.itemCvars = nil
    GetCVar, SetCVar = keep.GetCVar, keep.SetCVar
    UnitExists = function(x) return u[x] ~= nil or x == "player" end
    UnitIsUnit = function(a, b) return a == b end
    end)()

    -- The checks from here on run in the Hunter's fake world, so what they save isn't true of the Warlock:
    -- it's put back at the end, for the fixture the page's tests read.
    local function copyOf(v)
      if type(v) ~= "table" then return v end
      local c = {}
      for k, x in pairs(v) do c[k] = copyOf(x) end
      return c
    end
    local saved = copyOf(WarlockSixtyDB)
    saved.tipQuests = nil -- (cleared below, with the rest of the Hunter session)
    function putBackSaved()
      local function into(t, from)
        for k in pairs(t) do if from[k] == nil then t[k] = nil end end
        for k, v in pairs(from) do if type(v) == "table" and type(t[k]) == "table" then into(t[k], v) else t[k] = v end end
      end
      into(WarlockSixtyDB, saved)
    end

    -- everything works on the Warlock too (the simulator sends events to the Hunter's addon only here)
    local wm = ns.hunter.map
    check(not ns.hunter.active() and not ns.hunter.own(), "the Warlock isn't a Hunter, and its ticks are the page's")
    wm.questsChanged()
    ns.hunt.add("Mazzranache")
    show("nameplate1", "Mazzranache", "H-80")
    show("nameplate2", "Kolkar Stormer", "H-81")
    show("nameplate3", "Sister Rathtalon", "H-83", { class = "rare" })
    for i = 1, 3 do ns.hunt.look("nameplate" .. i) end
    local wn = ns.hunt.ui().near
    check(wn.nameplate1 and wn.nameplate1.kind == "pin" and not hh.hasPins() and me.hunt[1] == "Mazzranache",
      "a hunt list works on the Warlock too, and is kept per character")
    check(wn.nameplate2 and wn.nameplate2.kind == "kill" and wn.nameplate2.art.shown and wn.nameplate3 and wn.nameplate3.kind == "rare",
      "quest mobs and rare mobs get their icons on the Warlock")
    do
      local before = #played
      T = T + 10; wm.nearby("nameplate2")
      check(#played == before + 1, "...and a quest mob its sound")
      ns.checklist.toggle()
      wm.onStatus()
      local cu = ns.checklist.ui()
      check(cu.win.shown and not cu.hunter and not cu.alt and cu.title.text:find("Level 60 checklist", 1, true) and cu.qSound and cu.opacity and cu.huntBtn
        and cu.qStatus.text.text:find("Watching", 1, true), "the Warlock's checklist header has the sound switch, what's watched, the opacity slider and the Hunt list")
      ns.checklist.toggle()
      local names = {}
      for _, e in ipairs(ns.hunt.suggest()) do names[e.name] = e.why end
      check(names["Barak Kodobane"] or names["Kolkar Stormer"], "the hunt window suggests the Warlock's quest mobs")
    end
    do -- a Warlock that learns Leatherworking gets its route too, with its own ticks and outside the page's counts
      local profs, dep = me.profs, me.deNote
      ns.checklist.toggle(); local was = ns.checklist.ui().heads.once.count.text
      me.profs = { { name = "Leatherworking", rank = 40, max = 75 } }
      ns.checklist.reload()
      local cu = ns.checklist.ui()
      check(cu.rows["h-leatherworking"].shown and cu.rows.bg and cu.heads.once.count.text == was, "the Warlock gets the route of a profession it learns, and its counts stay the page's")
      cu.rows["h-leatherworking"].cb.checked = true; cu.rows["h-leatherworking"].cb.scripts.OnClick(cu.rows["h-leatherworking"].cb)
      check(WarlockSixtyDB.checks["h-leatherworking"] == nil and me.checks["h-leatherworking"].d, "...and its tick isn't sent to the page")
      me.profs, me.deNote, me.checks = profs, dep, nil
      ns.checklist.reload(); ns.checklist.toggle()
    end
    hide("nameplate3")
    do -- the Warlock's nameplate range goes to the most the game takes too (at logout, and the first time its checklist opens)
      local get, set, range, was, max = GetCVar, SetCVar, "20", me.hunt, WarlockSixtyDB.platesTop
      me.hunt, WarlockSixtyDB.platesTop = nil, nil
      GetCVar = function(k) if k == "nameplateMaxDistance" then return range end return get(k) end
      SetCVar = function(k, v) if k ~= "nameplateMaxDistance" then set(k, v) elseif tonumber(v) <= 41 then range = v end end
      wm.widenPlates()
      check(range == "41", "logging out on the Warlock raises the nameplate range to the most the game takes, with no hunt list")
      range = "20"; wm.widenPlates()
      check(range == "41", "...and again if something lowered it")
      GetCVar, SetCVar, me.hunt, WarlockSixtyDB.platesTop = get, set, was, max
    end
    hide("nameplate1"); hide("nameplate2"); settle()
    ns.hunt.slash("clear")
    dead["H-82"] = true
    UnitHasLootInteraction = function(x) return x == "target" end
    u.target = { "Kolkar Stormer", "H-82" }
    ns.hunt.lookItem()
    check(wn.target and wn.target.kind == "take" and wn.target.art.shown, "loot bags work on the Warlock too")
    UnitHasLootInteraction, u.target = nil, nil
    ns.hunt.lookItem()
    check(wn.target == nil, "...and go with the target")

    -- nameplates switched off: the header says so
    check(hns.hunter.map.platesOff() == false, "no nameplate warning when the game doesn't say they're off")
    GetCVar = function(k) if k == "nameplateShowEnemies" then return "0" end return keep.GetCVar(k) end
    hns.hunter.map.onStatus()
    check(table.concat(select(2, hns.hunter.map.status()), "\n"):find("Enemy nameplates are off", 1, true)
      and (not hns.checklist.ui().win.shown or hns.checklist.ui().plateText.text.text:find("Nameplates off (V)", 1, true)), "the header says when enemy nameplates are off")

    settle()
    for k in pairs(keepLog) do C_QuestLog[k] = nil end
    for _, k in ipairs({ "GetNumQuestLogEntries", "GetInfo", "GetQuestObjectives", "UnitIsRelatedToActiveQuest" }) do C_QuestLog[k] = keepLog[k] end
    for _, k in ipairs({ "UnitName", "UnitExists", "UnitGUID", "UnitIsPlayer", "UnitIsDead", "UnitCanAttack", "UnitIsUnit", "UnitPlayerControlled",
      "UnitClassification", "UnitIsTapDenied", "IsSpellInRange", "UnitIsGameObject", "PlaySound", "C_NamePlate", "C_TooltipInfo",
      "issecretvalue", "IsInInstance", "GetCVar", "SetCVar" }) do _G[k] = keep[k] end
    WarlockSixtyDB.tipQuests, hunt.hunt = nil, nil
  end)()

  -- the buffs bar shows Hunter boxes
  local hrb = hns.raidBuffs.ui()
  local hb = {}
  for _, b in ipairs(hrb.buttons) do hb[b.slot.id] = b end
  check(#hrb.buttons == 6 and hb.aspect and hb.pet and hb.feed and hb.ammo and hb.agility and hb.food and not hb.soulstone,
    "on a Hunter the bar has Aspect, Pet, Pet happiness, Ammo, Agility and Food boxes")
  local mightIn = false
  for _, rb in ipairs(hns.raidBuffs.RAID_BUFFS) do if rb.name == "Blessing of Might" then mightIn = true end end
  check(mightIn and hrb.raidState.total == 6, "a Hunter's raid buffs count Blessing of Might instead of Divine Spirit")
  check(table.concat(hb.food.clicks or {}, ",") == "LeftButtonDown,RightButtonDown", "right click works on the Hunter boxes too")

  check(hb.aspect.attrs.macrotext == "/cast Aspect of the Hawk" and hb.aspect.glow.shown,
    "Aspect casts the best one you know (Hawk) and glows while no aspect is on")
  auras = { { name = "Aspect of the Hawk", dur = 0, exp = 0 } }
  fire("UNIT_AURA", "player"); settle()
  check(not hb.aspect.glow.shown, "with Aspect of the Hawk on, the box stops glowing")
  auras = { { name = "Aspect of the Cheetah", dur = 0, exp = 0 } }
  fire("UNIT_AURA", "player"); settle()
  check(hb.aspect.glow.shown, "Aspect of the Cheetah (travel) doesn't count: it glows to switch back")
  known[13165] = nil
  fire("SPELLS_CHANGED"); settle()
  check(hb.aspect.attrs.macrotext == "/cast Aspect of the Monkey", "before Hawk is learned it casts Aspect of the Monkey")
  known[13163] = nil
  fire("SPELLS_CHANGED"); settle()
  check(hb.aspect.attrs.macrotext == "" and not hb.aspect.glow.shown, "with no aspect learned yet the box does nothing and doesn't glow")
  known[13163], known[13165] = true, true
  auras = {}

  fire("SPELLS_CHANGED"); settle()
  check(hb.pet.attrs.macrotext == "/cast [@pet,dead] Revive Pet; [nopet] Call Pet" and hb.pet.glow.shown,
    "with no pet out the Pet box calls it (or revives it) and glows")
  pet.out, pet.happy = true, 3
  fire("UNIT_PET", "player"); settle()
  check(not hb.pet.glow.shown, "a happy pet out: no glow")
  known[136] = true
  fire("SPELLS_CHANGED"); settle()
  check(hb.pet.attrs.macrotext == "/cast [@pet,dead] Revive Pet; [nopet] Call Pet; Mend Pet", "once Mend Pet is learned the click mends a pet that's out")
  -- the Pet happiness box: the happiness face, and a click feeds the best food the pet eats
  local feed = hb.feed
  check(feed.face.shown and feed.face.coords[1] == 0 and not feed.glow.shown and feed.count.text == "19"
    and feed.attrs.macrotext == "/cast Feed Pet\n/use 0 9",
    "a happy pet: a happy face, no glow, 19 foods it eats (meat and fish, not bread or Well Fed food), and the click feeds the best (Haunch of Meat, bag 0 slot 9)")
  local chatBefore = #chat
  pet.happy = 2
  fire("UNIT_HAPPINESS", "pet"); settle()
  check(feed.face.coords[1] == 0.1875 and feed.glow.shown and hb.pet.attrs.macrotext:find("Call Pet", 1, true)
    and chat[#chat]:find("Snort is content: click the Pet happiness box to feed it (Haunch of Meat).", 1, true) and #chat == chatBefore + 1,
    "less happy: a content face, the box glows, one nudge in chat, and the Pet box still calls or mends")
  pet.happy = 1
  fire("UNIT_HAPPINESS", "pet"); settle()
  check(feed.face.coords[1] == 0.375 and feed.glow.shown and chat[#chat]:find("Snort is unhappy", 1, true),
    "unhappy: an unhappy face and the box glows")
  fire("UNIT_HAPPINESS", "pet"); settle()
  check(#chat == chatBefore + 2, "no repeat nudge while it stays unhappy")
  hb.feed.scripts.OnEnter(hb.feed)
  local tip = table.concat(GameTooltip.lines, "\n")
  check(tip:find("Snort: Unhappy (75% damage): feed it", 1, true) and tip:find("Eats: Fish, Meat", 1, true)
    and tip:find("Feeds Haunch of Meat · 19 it eats in your bags", 1, true) and tip:find("Click to feed it Haunch of Meat", 1, true),
    "its tooltip says how happy the pet is, what it eats and what the click feeds")
  bags[2287] = nil; table.remove(hunterBags, 9); bagSlots[9], bagSlots[10] = 4540, nil
  fire("BAG_UPDATE_DELAYED"); settle()
  check(feed.attrs.macrotext == "/cast Feed Pet\n/use 0 3" and feed.count.text == "15",
    "out of Haunch of Meat it feeds the next best (Longjaw Mud Snapper over Tough Jerky: same level, found first)")
  pet.happy = 3
  fire("UNIT_HAPPINESS", "pet"); settle()
  check(not feed.glow.shown and feed.face.coords[1] == 0, "fed back to Happy: no glow")
  -- Forever: GetPetHappiness and GetPetFoodTypes answer nothing. The pet frame's face and the
  -- pet family's diet stand in.
  local gph, gpft = GetPetHappiness, GetPetFoodTypes
  GetPetHappiness = function() return nil end
  GetPetFoodTypes = function() return nil end
  UnitCreatureFamily = function(u) if u == "pet" and pet.out then return "Cat" end end
  local faceAt = 0.1875
  PetFrameHappiness = { IsShown = function() return true end }
  PetFrameHappinessTexture = { GetTexCoord = function() return faceAt, faceAt + 0.1875, 0, 0.359375 end }
  fire("UNIT_HAPPINESS", "pet"); fire("BAG_UPDATE_DELAYED"); settle()
  check(feed.face.coords[1] == 0.1875 and feed.glow.shown and feed.attrs.macrotext == "/cast Feed Pet\n/use 0 3" and feed.count.text == "15",
    "with no answer from the game: happiness from the pet frame's face (content: glows), and the diet from the pet's family (a Cat eats fish and meat)")
  check(WarlockSixtyDB.diag.petProbe == "GetPetHappiness=nil; pet frame face at 0.1875; pet auras: none; family Cat; GetPetFoodTypes=nothing"
    and WarlockSixtyDB.diag.hunterBar:find("happiness 2 from pet frame; pet food Longjaw Mud Snapper x15 (diet from family Cat)", 1, true),
    "Diagnostics record what each source answered")
  UnitCreatureFamily = function(u) if u == "pet" and pet.out then return "Wolf" end end
  fire("BAG_UPDATE_DELAYED"); settle()
  check(feed.attrs.macrotext == "/cast Feed Pet\n/use 0 8" and feed.count.text == "10", "a Wolf eats only meat (Tough Jerky, bag 0 slot 8), so the fish is left out")
  faceAt = 0
  fire("UNIT_HAPPINESS", "pet"); settle()
  check(feed.face.coords[1] == 0 and not feed.glow.shown, "the pet frame's happy face: no glow")
  GetPetHappiness, GetPetFoodTypes, UnitCreatureFamily, PetFrameHappiness, PetFrameHappinessTexture = gph, gpft, nil, nil, nil
  fire("UNIT_HAPPINESS", "pet"); fire("BAG_UPDATE_DELAYED"); settle()
  pet.happy, pet.dead = 3, true
  fire("UNIT_HEALTH", "pet"); settle()
  check(hb.pet.attrs.macrotext == "/cast Revive Pet" and hunt.petDead, "a dead pet: the click revives it")
  check(not feed.face.shown and not feed.glow.shown, "a dead pet: no face and no glow on the Pet happiness box")
  pet.out, pet.dead = false, false
  fire("UNIT_PET", "player"); settle()
  check(hb.pet.attrs.macrotext == "/cast Revive Pet", "...also after its body is gone (a relog), instead of a Call Pet that fails")
  pet.out = true
  fire("UNIT_PET", "player"); settle()
  check(not hunt.petDead and not hb.pet.glow.shown, "once it's back the Pet box is happy again")

  check(hb.ammo.count.text == "250" and hb.ammo.attrs.macrotext == "/use item:2515" and not hb.ammo.glow.shown,
    "Ammo counts usable arrows (250) and the click equips the best (Sharp Arrow)")
  bags[2515] = 50; fire("BAG_UPDATE_DELAYED"); settle()
  check(hb.ammo.count.text == "150" and hb.ammo.glow.shown, "under 200 arrows the Ammo box glows")
  local lowSaid = 0
  for _, m in ipairs(chat) do if tostring(m):find("Ammo is low: 150 left", 1, true) then lowSaid = lowSaid + 1 end end
  check(lowSaid == 1, "...and chat says so, once")
  gear[18] = 2508; fire("UNIT_INVENTORY_CHANGED", "player"); settle()
  check(hb.ammo.count.text == "0" and hb.ammo.attrs.macrotext == "" and hb.ammo.glow.shown,
    "with a gun it counts bullets instead (none in bags)")
  gear[18] = nil; fire("UNIT_INVENTORY_CHANGED", "player"); settle()
  check(not hb.ammo.glow.shown and hb.ammo.attrs.macrotext == "", "with no bow or gun the Ammo box rests")
  gear[18], bags[2515] = 2504, 150; fire("UNIT_INVENTORY_CHANGED", "player"); settle()

  check(hb.food.attrs.macrotext == "/use item:900002" and hb.food.count.text == "2" and hb.food.glow.shown,
    "Food picks the Agility food you can eat (not Grilled Squid at level 11), and glows while not Well Fed")
  hb.food.scripts.OnEnter(hb.food)
  check(table.concat(GameTooltip.lines, "\n"):find("Best food: Test Agility Jerky (+4 agility)", 1, true), "its tooltip says which food and why")
  table.remove(bagSlots, 6); fire("BAG_UPDATE_DELAYED"); settle()
  check(hb.food.attrs.macrotext == "/use item:900001", "with no Agility food it picks Attack Power")
  table.remove(bagSlots, 5); fire("BAG_UPDATE_DELAYED"); settle()
  check(hb.food.attrs.macrotext == "/use item:2680", "then Stamina")
  table.remove(bagSlots, 4); fire("BAG_UPDATE_DELAYED"); settle()
  check(hb.food.attrs.macrotext == "" and not hb.food.glow.shown, "plain food doesn't count, and no stat food means no glow")
  auras = { { name = "Well Fed", dur = 900, exp = T + 600 } }
  fire("UNIT_AURA", "player"); settle()
  check(not hb.food.glow.shown and hb.food.timer.text == "10m", "Well Fed shows its countdown")

  local n = 0
  for k in pairs(WarlockSixtyDB.diag.errs) do
    if not errsBefore[k] then n = n + 1; print("     unexpected error: " .. k) end
  end
  check(WarlockSixtyDB.diag.hunterBar == "ammo 250 (Sharp Arrow); food no Well Fed food; pet out, happiness 3 from GetPetHappiness; pet food Longjaw Mud Snapper x15 (diet from game)",
    "Diagnostics say what the Hunter boxes found")
  check(n == 0, "the Hunter session runs without errors")
  auras = {}

  -- any other class: a Rogue with Leatherworking, then a Priest with nothing, on the same account
  local function alt(name, class, token, profs, level)
    for k in pairs(frames) do frames[k] = nil end
    UnitName = function() return name end
    UnitClass = function() return class, token end
    UnitLevel = function() return level end
    GetProfessionInfo = function(i) local p = profs[i]; if p then return p[1], p[2], p[3], p[4] end end
    local a = {}
    for line in io.lines(dir .. "/WarlockSixty.toc") do
      line = line:gsub("\r$", "")
      if line:match("%.lua$") then assert(loadfile(dir .. "/" .. line))("WarlockSixty", a) end
    end
    fire("ADDON_LOADED", "WarlockSixty"); fire("PLAYER_LOGIN"); fire("PLAYER_ENTERING_WORLD"); settle()
    return a, WarlockSixtyDB.chars[name .. " - Forever"]
  end
  local function count(t) local c = 0; for _ in pairs(t) do c = c + 1 end return c end
  local accountTicks = count(WarlockSixtyDB.checks)
  local as, rec = alt("Testrogue", "Rogue", "ROGUE", { { "Leatherworking", 133611, 60, 75 }, { "Skinning", 134366, 60, 75 } }, 14)
  as.checklist.toggle()
  local au = as.checklist.ui()
  check(au.alt and not au.hunter and au.title.text:find("Rogue checklist", 1, true) and au.rows["h-leatherworking"] and not au.rows["h-enchanting"]
    and not au.rows["h-tame"] and not au.rows.dreadsteed and not au.rows.bg and not au.rows.m0sim00001 and au.heads.daily and not au.heads.weekly,
    "another class gets its own checklist: its crafts and its Leatherworking route, nothing of the Warlock's or the Hunter's")
  check(au.qSound and au.opacity and au.huntBtn and au.summary.text:find("Level 14", 1, true) and au.summary.text:find("Leatherworking 60", 1, true)
    and au.profitEmpty.text:find("Open Leatherworking once", 1, true), "...with the same header, its level and skill, and what to do to see its crafts")
  local row = au.rows["h-leatherworking"]
  row.cb.checked = true; row.cb.scripts.OnClick(row.cb)
  check(rec.checks["h-leatherworking"].d and count(WarlockSixtyDB.checks) == accountTicks and au.foot.text:find("this character", 1, true),
    "a tick there stays on that character, never on the Warlock's list or the page")
  as.checklist.toggle()
  local rb = as.raidBuffs.ui()
  check(#rb.buttons == 1 and rb.buttons[1].slot.id == "food" and rb.buttons[1].slot.stats[1] == "agility" and rb.raidState.total == 4,
    "its buffs bar has the Food box for its stats, and only the raid buffs it can use")
  bags[900002] = 2; bagSlots[#bagSlots + 1] = 900002; fire("BAG_UPDATE_DELAYED"); settle()
  check(rb.buttons[1].attrs.macrotext == "/use item:900002", "the Food box picks its Agility food")
  bagSlots[#bagSlots] = nil; bags[900002] = nil
  -- a profession learned while playing brings its row without a /reload
  GetProfessionInfo = function(i) if i == 1 then return "Enchanting", 136244, 5, 75 end end
  fire("SKILL_LINES_CHANGED"); settle(); as.checklist.toggle()
  check(as.checklist.ui().rows["h-enchanting"] and as.checklist.ui().rows["h-enchanting"].shown and not as.checklist.ui().rows["h-leatherworking"].shown,
    "learning another profession swaps the routes shown")
  as.checklist.toggle()

  local ps = alt("Testpriest", "Priest", "PRIEST", {}, 60)
  ps.checklist.toggle()
  local pu = ps.checklist.ui()
  check(pu.alt and next(pu.rows) == nil and pu.profitEmpty.text:find("With Tailoring, Engineering or Leatherworking", 1, true),
    "with no profession it says what would show there")
  check(ps.raidBuffs.ui().raidState.total == 6 and ps.raidBuffs.ui().buttons[1].slot.stats[1] == "spell damage", "a Priest gets caster food and buffs")
  ps.checklist.toggle()

  function mageSim() -- (a function: Lua allows 200 locals in one)
    local realKnown, realCount, realItem, realSB, realMap, realEnum = IsPlayerSpell, GetItemCount, C_Item.GetItemCount, C_SpellBook, C_Minimap, Enum
    local realEnch = GetWeaponEnchantInfo
    GetWeaponEnchantInfo = function() return false, 0, 0, 0, false, 0, 0, 0 end
    local known, have, cds = {}, {}, {}
    IsPlayerSpell = function(id) return known[id] == true end
    C_Item.GetItemCount = function(key) return have[key] or 0 end
    local tracks, switched = {}, {}
    C_Minimap = { GetNumTrackingTypes = function() return #tracks end, GetTrackingInfo = function(i) return tracks[i] end,
      SetTracking = function(i, on)
        switched[#switched + 1] = i
        for k, t in ipairs(tracks) do if t.spellID then t.active = on and k == i end end -- only one herb or ore tracking at a time
        fire("MINIMAP_UPDATE_TRACKING")
      end }
    local mg = alt("Testmage", "Mage", "MAGE", { { "Herbalism", 1, 1, 75 }, { "Mining", 2, 1, 75 } }, 1)
    local ui, clock, realGet = mg.raidBuffs.ui(), T, GetTime
    GetTime = function() return clock end
    local box = {}
    for _, b in ipairs(ui.buttons) do box[b.slot.id] = b end
    local function look(e) clock = clock + 1; fire(e or "SPELLS_CHANGED"); settle() end
    local function shown() local t = {}; for _, b in ipairs(ui.buttons) do if b.shown then t[#t + 1] = b.slot.id end end return table.concat(t, " ") end
    look()
    check(shown() == "intellect armor food" and ui.state.intellect.unknown and not box.intellect.glow.shown,
      "a new Mage: Arcane Intellect, Armor and Food, and no glow for a spell that isn't learned")
    local names = {}
    for _, rb in ipairs(mg.raidBuffs.RAID_BUFFS) do names[#names + 1] = rb.name end
    check(ui.raidState.total == 5 and not table.concat(names, ","):find("Arcane Intellect", 1, true), "Arcane Intellect isn't one of the Mage's raid buffs")
    known[1459], known[168] = true, true; look()
    check(box.intellect.attrs.macrotext == "/cast [@player] Arcane Intellect" and box.intellect.glow.shown, "learned and missing: it glows, and the click casts it on you")
    check(box.armor.attrs.macrotext == "/cast Frost Armor" and box.armor.glow.shown, "the Armor box casts Frost Armor")
    auras = { { name = "Arcane Brilliance", dur = 3600, exp = clock + 3000 }, { name = "Frost Armor", dur = 1800, exp = clock + 1700 } }; look("UNIT_AURA")
    fire("UNIT_AURA", "player"); settle()
    check(ui.state.intellect.active and ui.state.armor.active and not box.intellect.glow.shown and not box.armor.glow.shown and ui.raidBtn.value.text == "0/5",
      "someone's Arcane Brilliance fills it, Frost Armor fills the other, and neither counts as a raid buff")
    known[7302] = true; look(); local ice = box.armor.attrs.macrotext
    known[6117] = true; look()
    check(ice == "/cast Ice Armor" and box.armor.attrs.macrotext == "/cast Mage Armor" and ui.state.armor.active, "it moves on to Ice Armor, then Mage Armor, and the armor that's up still counts")
    auras = { { name = "Incense Candle", dur = 3600, exp = clock + 3000, spellId = 1229513 } }
    GetSpellDescription = function() return "Intellect increased by 8." end
    clock = clock + 1; fire("UNIT_AURA", "player"); settle()
    check(ui.state.intellect.active and ui.state.intellect.matched == "Incense Candle (camp)" and #ui.raidState.campExtra == 0, "a camp's Intellect buff fills the Arcane Intellect box, and isn't listed as an extra")
    GetSpellDescription = nil
    auras = {}
    -- herbalism and mining
    tracks = { { name = "Mailbox", active = false }, { name = "Find Minerals", spellID = 2580, active = false }, { name = "Find Herbs", spellID = 2383, active = false } }
    look("MINIMAP_UPDATE_TRACKING")
    check(shown() == "intellect armor tracking food" and box.tracking.glow.shown, "with a gathering profession the tracking box joins the bar, and glows with nothing tracked")
    box.tracking.scripts.PostClick(box.tracking); clock = clock + 1; settle(); look("MINIMAP_UPDATE_TRACKING")
    check(tracks[3].active and ui.state.tracking.matched == "Find Herbs" and not box.tracking.glow.shown and box.tracking.attrs.macrotext == "", "a click switches Find Herbs on")
    box.tracking.scripts.PostClick(box.tracking); clock = clock + 1; settle(); look("MINIMAP_UPDATE_TRACKING")
    check(tracks[2].active and not tracks[3].active and ui.state.tracking.matched == "Find Minerals", "and the next one Find Minerals")
    state.combat = true
    local n0 = #switched; box.tracking.scripts.PostClick(box.tracking)
    check(#switched == n0, "not in a fight")
    -- what's learned or picked up in a fight waits for its end
    known[759], have[9155] = true, 2; look(); look("BAG_UPDATE_DELAYED")
    check(shown() == "intellect armor tracking food", "in a fight no box comes or goes")
    state.combat = false; look("PLAYER_REGEN_ENABLED")
    check(shown() == "intellect armor tracking gem elixir food", "...they join after it: the mana gem's spell and the Arcane Elixir in the bags")
    check(box.gem.attrs.macrotext == "/cast Conjure Mana Agate" and box.gem.glow.shown and not box.elixir.glow.shown, "no mana gem: it glows, and the click makes one; the elixir only glows in a raid")
    have[5514] = 1; look("BAG_UPDATE_DELAYED")
    check(ui.state.gem.active and not box.gem.glow.shown and box.gem.attrs.macrotext == "", "with the gem there, nothing is left to make")
    have[9155] = nil; look("BAG_UPDATE_DELAYED")
    check(shown() == "intellect armor tracking gem food", "the last elixir gone, its box goes")
    -- the talents, known only by name in the spellbook
    Enum = setmetatable({ SpellBookSpellBank = { Player = 0 }, SpellBookItemType = { Spell = 1, FutureSpell = 2 } }, { __index = realEnum })
    C_SpellBook = { GetNumSpellBookSkillLines = function() return 1 end, GetSpellBookSkillLineInfo = function() return { itemIndexOffset = 0, numSpellBookItems = 2 } end,
      GetSpellBookItemInfo = function(i) return ({ { name = "Presence of Mind", itemType = 1 }, { name = "Arcane Power", itemType = 2 } })[i] end }
    local realCD = GetSpellCooldown
    local cs = C_Spell; C_Spell = { GetSpellCooldown = function() return { startTime = cds[1] or 0, duration = cds[2] or 0 } end }
    look()
    check(shown() == "intellect armor tracking gem pom food" and box.pom.attrs.macrotext == "/cast Presence of Mind" and not box.pom.glow.shown,
      "Presence of Mind joins when it's learned (Arcane Power, not yet, doesn't), and never glows")
    cds = { clock, 180 }; look("SPELL_UPDATE_COOLDOWN")
    check(box.pom.timer.text == "3m" and not ui.state.pom.active, "its cooldown counts down in the box")
    local tip, addLine = {}, GameTooltip.AddLine
    GameTooltip.AddLine = function(_, t) tip[#tip + 1] = t end
    for _, b in ipairs(ui.buttons) do if b.shown then b.scripts.OnEnter(b) end end
    GameTooltip.AddLine = addLine
    tip = table.concat(tip, "\n")
    check(tip:find("Find Minerals is on.", 1, true) and tip:find("Click for Find Herbs", 1, true) and tip:find("Mana Agate ready.", 1, true) and tip:find("On cooldown: ", 1, true), "their tooltips say it in words")
    check(WarlockSixtyDB.diag.mageBar:find("tracking Find Minerals", 1, true) and WarlockSixtyDB.diag.mageBar:find("minimap offers Find Herbs off, Find Minerals on", 1, true), "Diagnostics say what the Mage boxes found")
    IsPlayerSpell, GetItemCount, C_Item.GetItemCount, C_SpellBook, C_Minimap, Enum, GetSpellCooldown, C_Spell, GetTime = realKnown, realCount, realItem, realSB, realMap, realEnum, realCD, cs, realGet
    GetWeaponEnchantInfo = realEnch
    WarlockSixtyDB.diag.mageBar = nil
    WarlockSixtyDB.chars["Testmage - Forever"] = nil
  end
  mageSim()

  local before = #chat
  SlashCmdList.WARLOCKSIXTY("profit"); SlashCmdList.WARLOCKSIXTY("ah")
  check(#chat > before, "the slash commands answer there too")
  -- ---------- the tools window: Flag this and rumble (Tools.lua) ----------
  function toolsSim() -- (a function: Lua allows 200 locals in one)
    WarlockSixtyDB.diag.flags = nil
    local ts, me2 = alt("Testranger", "Hunter", "HUNTER", {}, 21)
    local tools, realGet = ts.tools, GetTime
    local clock, shakes, stops = 5000, {}, 0
    GetTime = function() return clock end
    -- no rumble in this client
    C_GamePad = nil
    check(tools.buzz("rare") == false and WarlockSixtyDB.diag.rumble:find("no rumble", 1, true), "a WoW without controller rumble: nothing breaks, and Diagnostics say so")
    C_GamePad = { SetVibration = function(kind, how) shakes[#shakes + 1] = { kind, how } end, StopVibration = function() stops = stops + 1 end, GetActiveDeviceID = function() return 0 end }
    tools.buzz("rare")
    settle()
    check(#shakes == 2 and stops == 2 and shakes[1][1] == "High", "a rare mob: two strong shakes, each stopped")
    tools.buzz("loot")
    check(#shakes == 2, "a loot reminder doesn't cut off a shake that's still going")
    clock = clock + 5
    tools.buzz("loot"); settle()
    check(#shakes == 3 and shakes[3][1] == "Low", "...and comes through once it's over, softer")
    WarlockSixtyDB.opt.rumbleOff = true; clock = clock + 5
    check(tools.buzz("hunt") == false and #shakes == 3, "switched off, nothing shakes")
    SlashCmdList.WARLOCKSIXTY("tools")
    local tw = tools.ui().win
    check(tw.shown and tw.checks[1].checked == false and tw.checks[2].checked == true, "the tools window shows which are on")
    tw.tests[1]:Click(); settle()
    check(#shakes == 6 and tw.felt.text == "Did the Deck shake?", "a test shakes anyway, and asks whether you felt it")
    tw.no:Click()
    check(WarlockSixtyDB.diag.rumble:find("felt: no", 1, true), "the answer goes to Diagnostics")
    tw.checks[1].checked = true; tw.checks[1].scripts.OnClick(tw.checks[1])
    check(tools.on("rumble") and WarlockSixtyDB.opt.rumbleOff == nil, "the checkbox switches it back on")
    C_GamePad.SetVibration = function() error("not allowed", 0) end
    clock = clock + 5
    check(tools.buzz("rare") == true and WarlockSixtyDB.diag.rumble:find("error: not allowed", 1, true), "a refused shake is only noted, in Diagnostics")
    C_GamePad = nil

    -- Flag this
    GetSubZoneText, GetRealZoneText = function() return "The Crossroads" end, function() return "The Barrens" end
    for i = 1, 9 do T = T + 1; ts.jb.flagButton.scripts.OnClick(ts.jb.flagButton, "LeftButton") end
    local flags = WarlockSixtyDB.diag.flags
    check(#flags == 8 and flags[1].t == T and flags[1].v == ts.VERSION, "Flag this keeps the last eight, newest first")
    check(flags[1].s:find("Me: Testranger, level 21 HUNTER", 1, true) and flags[1].s:find("Where: The Crossroads, The Barrens", 1, true) and flags[1].s:find("Chat: Flagged", 1, true),
      "with who and where you are and what the addon last said: " .. flags[1].s:sub(1, 60))
    check(not flags[1].s:find("|c", 1, true) and tw.flags.text:find("8 saved", 1, true), "without colour codes, and the window counts them")
    local realShot = ts.hunt.snapshot
    ts.hunt.snapshot = function() error("broken", 0) end
    check(tools.flag().s:find("Showing: couldn't read it: broken", 1, true) and WarlockSixtyDB.diag.flags[1].s:find("Me: ", 1, true), "one part failing doesn't lose the rest")
    ts.hunt.snapshot = realShot
    ts.jb.flagButton.scripts.OnClick(ts.jb.flagButton, "RightButton")
    check(not tw.shown, "right-clicking the flag opens and closes the tools window")
    GetTime, GetSubZoneText, GetRealZoneText = realGet, nil, nil

    -- ---------- what items are worth (Worth.lua) ----------
    -- { name, quality, item level, class, subclass, slot, vendor, bind, stats }
    local gear = {
      [70001] = { "Cracked Tusk", 0, 1, 15, 0, "", 25 },
      [70002] = { "Trail Boots", 2, 22, 4, 2, "INVTYPE_FEET", 400, 2, { ITEM_MOD_AGILITY_SHORT = 6, ITEM_MOD_STAMINA_SHORT = 5 } },
      [70003] = { "Worn Boots", 1, 12, 4, 2, "INVTYPE_FEET", 90, 0, { ITEM_MOD_STAMINA_SHORT = 2, ITEM_MOD_SPIRIT_SHORT = 3 } },
      [70004] = { "Cloth Hood", 2, 24, 4, 1, "INVTYPE_HEAD", 300, 2, { ITEM_MOD_INTELLECT_SHORT = 9 } },
      [70005] = { "Plate Belt", 2, 40, 4, 4, "INVTYPE_WAIST", 900, 1, { ITEM_MOD_STRENGTH_SHORT = 9 } },
      [70006] = { "Fishing Pole", 1, 1, 2, 20, "INVTYPE_2HWEAPON", 20, 0, {} },
      [70007] = { "Fine Cap", 1, 20, 4, 2, "INVTYPE_HEAD", 500, 0, { ITEM_MOD_STAMINA_SHORT = 1 } },
      [70008] = { "Good Cap", 2, 24, 4, 2, "INVTYPE_HEAD", 500, 2, { ITEM_MOD_AGILITY_SHORT = 8 } },
      [70009] = { "Silver Ore", 1, 20, 7, 7, "", 75, 0 },
      [70010] = { "Odd Charm", 3, 24, 4, 0, "INVTYPE_TRINKET", 500, 2, {} },
      [70011] = { "Unscanned Belt", 2, 24, 4, 1, "INVTYPE_WAIST", 100, 2, { ITEM_MOD_INTELLECT_SHORT = 3 } },
      [10998] = { "Lesser Astral Essence", 2, 25, 7, 12, "", 0, 0 }, [10940] = { "Strange Dust", 1, 10, 7, 12, "", 0, 0 },
    }
    local function L(id) return "|cffffffff|Hitem:" .. id .. "::::|h[" .. gear[id][1] .. "]|h|r" end
    local function idIn(x) return type(x) == "number" and x or tonumber(tostring(x):match("item:(%d+)")) end
    local gi, prices, cii, slots, auc = GetItemInfo, {}, C_Container.GetContainerItemInfo, C_Container.GetContainerNumSlots, Auctionator
    GetItemInfo = function(x)
      local i = gear[idIn(x) or 0]
      if not i then return gi(x) end
      return i[1], L(idIn(x)), i[2], i[3], 1, "", "", 1, i[6], 1, i[7], i[4], i[5], i[8]
    end
    GetItemStats = function(l) local i = gear[idIn(l)]; return i and i[9] end
    local worn = { [8] = 70003, [1] = 70008 }
    GetInventoryItemLink = function(_, s) return worn[s] and L(worn[s]) end
    Auctionator = { API = { v1 = { GetAuctionPriceByItemID = function(_, id) return prices[id] end } } }
    local worth = ts.worth
    local c = worth.compare(L(70002))
    check(c.usable and c.better and c.worn == "Worn Boots" and c.diff == "+6 agility, -3 spirit, +3 stamina", "gear is compared stat by stat with what you wear: " .. c.diff)
    check(worth.compare(L(70005)).usable == false and worth.compare(L(70006)).usable == true and worth.compare(L(70009)) == nil, "what your class can't wear counts as unusable, a material isn't gear")
    local function tag(id, n, bound) worth.forget(); return (worth.verdict(L(id), n, bound)) end
    check(tag(70001) == nil and tag(70002) == nil and tag(70006) == nil and tag(70010) == nil, "greys, upgrades, tools and trinkets get no tag")
    check(tag(70003) == "SELL" and tag(70007) == "SELL", "a plain worse piece: SELL")
    check(tag(70004) == nil, "a green without an auction price is left alone")
    prices[70004] = 4000
    check(tag(70004) == "AH" and tag(70004, 1, true) == "SELL", "worth more at the Auction House: AH, unless it's soulbound")
    prices[70004] = 350
    check(tag(70004) == "SELL", "not when the vendor pays nearly as much")
    prices[70009] = 900
    check(tag(70009, 20) == "AH" and tag(70009, 1) == "AH", "materials you don't use: AH")
    me2.recipes = { L = "1234:1:70009x2" }
    check(tag(70009, 20) == nil, "materials your recipes use: keep")
    me2.recipes = nil
    prices[70004], prices[10940], prices[10998], prices[10978] = 350, 900, 6000, 2000
    local skill = ts.hunter.prof.skill
    check(tag(70004) == "SELL", "without Enchanting nothing is tagged DE")
    ts.hunter.prof.skill = function(k) return k == "enchanting" and 30 or 0 end
    check(tag(70004) == "DE" and tag(70011) == nil, "an enchanter's: DE when the dust sells for more, but not what would fill an empty slot")
    -- a roll
    GetLootRollItemLink = function(id) return L(id) end
    GetLootRollItemInfo = function(id) return 1, gear[id][1], 1, gear[id][2], id == 70005, true, true, nil end
    GroupLootFrame1 = CreateFrame("Frame"); GroupLootFrame1.rollID = 70002
    fire("START_LOOT_ROLL", 70002, 60000); settle()
    local r = worth.rolls[70002]
    check(r and r.shown and r.word.text == "NEED" and r.first.text:find("Looks better than your Worn Boots: +6", 1, true) and r.second.text:find("disenchants into ~", 1, true) and WarlockSixtyDB.diag.roll:find("beside GroupLootFrame1", 1, true),
      "a roll on an upgrade: NEED, why, and what it's worth, beside the popup")
    fire("START_LOOT_ROLL", 70005, 60000)
    fire("CANCEL_LOOT_ROLL", 70002); settle()
    check(not worth.rolls[70002] and worth.rolls[70005].word.text == "GREED" and worth.rolls[70005].first.text == "Your class can't wear it", "it goes when you've rolled; something you can't wear: GREED")
    fire("CANCEL_LOOT_ROLL", 70005); check(next(worth.rolls) == nil, "all gone")
    WarlockSixtyDB.opt.rollOff = true; fire("START_LOOT_ROLL", 70002, 60000); settle()
    check(next(worth.rolls) == nil, "no advice with it switched off"); WarlockSixtyDB.opt.rollOff = nil
    -- the bags
    local inBag = { { 70003, 1 }, { 70001, 3 }, { 70004, 1 }, { 70002, 1 } }
    C_Container.GetContainerNumSlots = function(b) return b == 0 and 4 or 0 end
    C_Container.GetContainerItemInfo = function(b, s) local i = b == 0 and inBag[s]; return i and { itemID = i[1], hyperlink = L(i[1]), stackCount = i[2], isBound = false, quality = gear[i[1]][2] } or nil end
    local btn = {}
    for s = 1, 4 do btn[s] = CreateFrame("Button"); btn[s].GetID = function() return s end; btn[s].GetBagID = function() return 0 end end
    ContainerFrame1 = { IsShown = function() return true end, GetID = function() return 0 end, EnumerateValidItems = function() return ipairs(btn) end }
    worth.look()
    local tg = worth.tags
    check(tg[btn[1]].shown and tg[btn[1]].text.text == "SELL" and tg[btn[3]].text.text == "DE" and not tg[btn[2]] and not tg[btn[4]], "open bags show the tags, none on greys and upgrades")
    -- at a vendor: greys go, and the pointer steps through SELL
    local stepped, stopped = 0, 0
    local go, stop = ts.steps.go, ts.steps.stop
    ts.steps.go = function(_, picks) stepped = #picks end; ts.steps.stop = function() stopped = stopped + 1 end
    local sold = 0
    C_MerchantFrame = { SellAllJunkItems = function() sold = sold + 1; inBag[2] = nil end }
    fire("MERCHANT_SHOW"); worth.look(); settle(); settle()
    check(sold == 1 and WarlockSixtyDB.diag.junk == "sold 1 for 75c" and stepped == 1, "at a vendor greys are sold through the game's own button, and the pointer gets the SELL items")
    inBag[1] = nil; fire("BAG_UPDATE_DELAYED"); worth.look()
    check(stopped == 1 and not tg[btn[1]].shown, "with none left the pointer is free again")
    ts.steps.go, ts.steps.stop = go, stop
    fire("MERCHANT_CLOSED")
    inBag[2] = { 70001, 3 }; C_MerchantFrame.SellAllJunkItems = function() sold = sold + 1 end
    for _ = 1, 4 do fire("MERCHANT_SHOW"); settle(); settle(); settle(); settle() end
    check(sold == 3 and WarlockSixtyDB.diag.junk:find("tried 1, 1 left", 1, true), "if they don't go, it gives up after two tries")
    fire("ADDON_ACTION_BLOCKED", "WarlockSixty", "SellAllJunkItems()")
    check(WarlockSixtyDB.opt.junkBlocked == ts.VERSION, "and if WoW blocks it, it isn't tried again")
    WarlockSixtyDB.opt.junkBlocked = nil; WarlockSixtyDB.diag.errs["blocked in combat"] = nil
    for k in pairs(WarlockSixtyDB.diag.errs) do if not errsBefore[k] then WarlockSixtyDB.diag.errs[k] = nil end end
    -- ...and what's tagged SELL, dropped on the vendor one at a time
    do
      local cursor, drops, works, quest = nil, {}, true, nil
      CursorHasItem = function() return cursor ~= nil end
      ClearCursor = function() cursor = nil end
      C_Container.PickupContainerItem = function(_, slot) cursor = inBag[slot] and slot or nil end
      C_Container.GetContainerItemQuestInfo = function(_, slot) return { isQuestItem = slot == quest } end
      PickupMerchantItem = function(i) if i == 0 and cursor and works then drops[#drops + 1] = inBag[cursor][1]; inBag[cursor] = nil; cursor = nil end end
      local function visit() fire("BAG_UPDATE_DELAYED"); fire("MERCHANT_SHOW"); for _ = 1, 20 do settle() end; fire("MERCHANT_CLOSED") end
      gear[70012] = { "Weak Blue Cap", 3, 10, 4, 2, "INVTYPE_HEAD", 5000, 1, { ITEM_MOD_AGILITY_SHORT = 1 } }; prices[70012] = 100
      inBag = { { 70003, 1 }, { 70007, 1 }, { 70002, 1 }, { 70012, 1 } }
check(select(1, worth.verdict(L(70012), 1, true)) == "SELL", "(a worse blue is tagged SELL)")
      local lines = { { leftText = "Worn Boots" }, { leftText = "Feet" } }
      C_TooltipInfo = { GetBagItem = function() return lines and { lines = lines } end }
      for _, l in ipairs({ { leftText = "Chance on hit: Steals 30 life." }, { leftText = "Equip: Improves your chance to hit." }, { leftText = "x", type = 46 },
        { leftText = "This Item Begins a Quest" }, { leftText = "Unique" }, { leftText = "Defias Leather (0/5)" } }) do
        lines[3] = l; visit(); check(#drops == 0, "not sold: " .. l.leftText)
      end
      local plainLines = { lines[1], lines[2] }
      lines = nil; visit(); check(#drops == 0, "nothing is sold when the tooltip can't be read"); lines = plainLines
      check(worth.special(0, 1, "|Hitem:70003:2564::|h[x]|h") and not worth.special(0, 1, L(70003)), "enchanted gear stays, plain gear doesn't")
      check(#worth.toSell() == 2, "(two would go: the boots and the cap)"); quest = 2
      gear[70003][9].RESISTANCE2_NAME = 5; visit(); check(#drops == 0 and inBag[1], "resistance gear stays"); gear[70003][9].RESISTANCE2_NAME = nil
      gear[70013] = { "Mail Cap", 2, 20, 4, 3, "INVTYPE_HEAD", 5000, 1, { ITEM_MOD_AGILITY_SHORT = 1 } }; prices[70013] = 100
      local tag, why = worth.verdict(L(70013), 1, true)
      check(tag == nil and why == "you can wear it from level 40", "mail a Hunter can wear from level 40 stays")
      quest = 2; visit()
      check(#drops == 1 and drops[1] == 70003 and inBag[2] and inBag[3] and inBag[4] and cursor == nil, "a vendor gets what's tagged SELL, not a quest item, an upgrade or a blue")
      local told = false
      for _, m in ipairs(chat) do if tostring(m):find("Sold Worn Boots for 90c", 1, true) then told = true end end
      check(told and WarlockSixtyDB.diag.sold == "1 of 1, 90c", "chat says what went")
      quest = nil; me2.keep = { [70007] = true }; visit()
      check(#drops == 1, "an item you keep isn't sold"); me2.keep = nil
      WarlockSixtyDB.opt.sellOff = true; visit(); check(#drops == 1, "nor anything with it switched off"); WarlockSixtyDB.opt.sellOff = nil
      C_Container.GetContainerItemEquipmentSetInfo = function(_, slot) return slot == 2 end; visit()
      check(#drops == 1, "nor a saved set's item"); C_Container.GetContainerItemEquipmentSetInfo = nil
      GetItemSpell = function() return "Slow Fall" end; visit(); check(#drops == 1, "nor one with a use"); GetItemSpell = nil
      cursor = 3; visit(); check(#drops == 1 and cursor == 3, "nor while you're holding something"); cursor = nil
      inBag[1] = { 70001, 3 }; me2.keep = { [70001] = true, [70007] = true }; C_MerchantFrame.SellAllJunkItems = function() inBag[1] = nil end; visit()
      check(inBag[1] ~= nil and #drops == 1, "a grey you keep stops WoW's sell-all-junk too"); me2.keep = nil
      -- greys the same way when WoW's own button is out
      inBag[1] = { 70001, 3 }; WarlockSixtyDB.opt.junkBlocked = ts.VERSION; visit()
      check(#drops == 3 and not inBag[1] and not inBag[2] and inBag[3] and inBag[4], "with WoW's sell-all-junk out, greys go this way too")
      for s2 = 1, 4 do inBag[s2] = { 70003, 1 } end
      C_Container.GetContainerNumSlots = function(b) return b == 0 and 14 or 0 end
      for s2 = 5, 14 do inBag[s2] = { 70003, 1 } end
      visit(); check(#drops == 13, "ten a visit, so all can be bought back")
      works = false; visit(); visit(); visit()
      check(#drops == 13 and cursor == nil and WarlockSixtyDB.diag.sold:find("didn't sell: Worn Boots", 1, true) and worth.shop.fails == 2, "if the vendor doesn't take it, it's put back, and after two tries it stops")
      works, worth.shop.fails = true, 0
      fire("MERCHANT_SHOW"); fire("MERCHANT_CLOSED"); for _ = 1, 5 do settle() end
      check(#drops == 13, "nothing is sold once the window has closed")
      fire("ADDON_ACTION_BLOCKED", "WarlockSixty", "PickupMerchantItem()"); visit()
      check(#drops == 13, "and if WoW blocks it, it isn't tried again")
      WarlockSixtyDB.opt.sellBlocked, WarlockSixtyDB.opt.junkBlocked = nil, nil
      for k in pairs(WarlockSixtyDB.diag.errs) do if not errsBefore[k] then WarlockSixtyDB.diag.errs[k] = nil end end
      C_Container.PickupContainerItem, C_Container.GetContainerItemQuestInfo, CursorHasItem, ClearCursor, PickupMerchantItem, C_TooltipInfo = nil, nil, nil, nil, nil, nil
      C_Container.GetContainerNumSlots = function(b) return b == 0 and 4 or 0 end
      inBag = { [2] = { 70001, 3 }, [3] = { 70004, 1 }, [4] = { 70002, 1 } }; fire("BAG_UPDATE_DELAYED"); worth.look()
    end
    -- keep this one
    GameTooltip.GetItem = function() return "Cloth Hood", L(70004) end
    ts.worth.keepPointed(); worth.look()
    check(me2.keep[70004] and not tg[btn[3]].shown, "an item you keep loses its tag")
    ts.worth.keepPointed(); GameTooltip.GetItem = nil
    check(me2.keep[70004] == nil, "...until you say so again")
    fire("MERCHANT_CLOSED")
    ContainerFrame1 = nil

    -- ---------- places and the arrow back (Places.lua) ----------
    local pl, north, west, facing, sub, zone = ts.places, 100, 50, 0, "The Crossroads", "The Barrens"
    WarlockSixtyDB.places = nil
    GetSubZoneText, GetRealZoneText = function() return sub end, function() return zone end
    check(pl.add("rare", "Dishu") == nil and #pl.all() == 0, "with no position (indoors) nothing is remembered")
    UnitPosition, GetPlayerFacing = function() return north, west, 0, 1 end, function() return facing end
    ts.hunt.onAlarm("rare", "Dishu"); north = 120; ts.hunt.onAlarm("rare", "Dishu")
    check(#pl.all() == 1 and pl.all()[1].c == 2, "the same rare in the same place is one place, counted twice")
    local lootSlots = {}
    GetNumLootItems = function() return #lootSlots end
    GetLootSlotLink = function(i) return L(lootSlots[i][1]) end
    GetLootSourceInfo = function(i) return lootSlots[i][2] end
    gear[70020] = { "Peacebloom", 1, 5, 7, 9, "", 10, 0 }
    gear[70021] = { "Fine Sword", 3, 30, 2, 7, "INVTYPE_WEAPON", 3000, 2, {} }
    lootSlots = { { 70020, "GameObject-0-1-1-1-1618-1" } }; north = 200; fire("LOOT_OPENED")
    lootSlots = { { 70021, "Creature-0-1" } }; north = 300; fire("LOOT_OPENED")
    lootSlots = { { 70003, "GameObject-0-2" } }; north = 400; fire("LOOT_OPENED")
    fire("PLAYER_DEAD")
    check(#pl.all() == 5 and pl.all()[2].k == "node" and pl.all()[2].n == "Peacebloom" and pl.all()[3].k == "drop" and pl.all()[4].k == "chest" and pl.all()[5].k == "death",
      "a herb, a blue drop, a chest and a death are remembered, each as what it is")
    SlashCmdList.WARLOCKSIXTY("places")
    local pw = pl.ui().win
    check(pw.shown and pw.title.text:find("Places in The Barrens", 1, true) and pw.rows[5].place.n == "Dishu" and pw.rows[5].text.text:find("300 yd", 1, true) and not pw.rows[6].shown, "the window lists this zone's, nearest first, with how far")
    pw.kinds[2]:Click(); check(pw.rows[1].place.n == "Dishu" and not pw.rows[2].shown, "or just the rares"); pw.kinds[1]:Click()
    pw.rows[5]:Click()
    local lead = pl.ui().lead
    check(lead.shown and pl.target().n == "Dishu" and lead.text.text == "Dishu\n~300 yd" and math.abs(math.abs(lead.arrow.angle) - math.pi) < 0.01, "clicking one: the arrow points back to it (behind you now)")
    facing = math.pi / 2; lead.scripts.OnUpdate(lead, 0.1)
    check(math.abs(lead.arrow.angle - math.pi / 2) < 0.01, "and turns as you do")
    north = 103; lead.scripts.OnUpdate(lead, 0.1)
    check(lead.text.text:find("you're there", 1, true) and not lead.arrow.shown, "there: it says so")
    settle(); check(pl.target() == nil and not lead.shown, "...and goes a moment later")
    pl.go(pl.all()[2]); UnitPosition = function() return nil end; lead.scripts.OnUpdate(lead, 0.1)
    check(lead.text.text:find("no position", 1, true), "in a dungeon it says why it can't point")
    UnitPosition = function() return north, west, 0, 1 end
    zone = "Mulgore"; pw.where:Click(); pw.where:Click()
    check(pw.empty.text ~= "" and not pw.rows[1].shown, "another zone, another list")
    pw.where:Click(); check(pw.rows[1].shown, "or everything everywhere")
    pw.mark:Click(); check(pl.all()[6].k == "mark" and pl.all()[6].n == "The Crossroads", "you can mark a spot yourself")
    pw.rows[1].del:Click(); check(#pl.all() == 5, "and take any off the list")
    WarlockSixtyDB.opt.placesOff = true; check(pl.add("rare", "X") == nil, "switched off, nothing new is remembered"); WarlockSixtyDB.opt.placesOff = nil
    for i = 1, 310 do north = i * 100; pl.add(i % 2 == 0 and "node" or "rare", "Thing") end
    local herbs = 0
    for _, p in ipairs(pl.all()) do if p.k == "node" then herbs = herbs + 1 end end
    check(#pl.all() == 300 and herbs == 141, "at most 300 are kept, herbs and ore going first (" .. herbs .. " of 156 left)")
    SlashCmdList.WARLOCKSIXTY("places"); pl.go(nil)
    WarlockSixtyDB.places = nil

    -- ---------- the session (Recap.lua) ----------
    local rc, xpNow, xpTop = ts.recap, 100, 1000
    sub, zone = "The Forgotten Pools", "The Barrens"
    UnitXP, UnitXPMax = function() return xpNow end, function() return xpTop end
    local ses = rc.session()
    check(ses and WarlockSixtyDB.diag.recap["Testranger - Forever"][1] == ses, "a session began at login")
    check(rc.lines()[1]:find("not enough played", 1, true), "with nothing played it says so")
    fire("PLAYER_XP_UPDATE", "player")
    xpNow = 400; fire("PLAYER_XP_UPDATE", "player")
    xpNow, xpTop = 50, 1200; fire("PLAYER_XP_UPDATE", "player")
    check(ses.x == 950, "experience counts up, also across a new level")
    local gold = ses.g
    playerMoney = playerMoney + 700; fire("PLAYER_MONEY")
    fire("MAIL_SHOW"); playerMoney = playerMoney + 90000; fire("PLAYER_MONEY"); fire("MAIL_CLOSED"); settle()
    playerMoney = playerMoney - 500; fire("PLAYER_MONEY")
    fire("CHAT_MSG_LOOT", "You receive loot: " .. L(70020) .. "x3.")
    fire("CHAT_MSG_LOOT", "You receive loot: " .. L(70021) .. ".")
    fire("CHAT_MSG_LOOT", "Friend receives loot: " .. L(70021) .. ".")
    check(ses.g - gold == 700 + 30 + 3000 and #ses.drops == 1 and ses.drops[1].n == "Fine Sword", "coins and looted items count, mail, spending and other people's loot don't")
    for _ = 1, 120 do rc.tick(5) end
    fire("PLAYER_DEAD")
    check(ses.a == 600 and ses.dead[1].w == "The Forgotten Pools, The Barrens" and ses.deaths >= 1, "time counts while something happens, and deaths say where")
    T = T + 200; rc.tick(5); check(ses.a == 600, "standing about doesn't count")
    rc.save()
    check(ses.spots[1].n == "The Forgotten Pools, The Barrens" and ses.spots[1].s == 600 and ses.spots[1].x == 950, "the spot has its share")
    SlashCmdList.WARLOCKSIXTY("session")
    check(rc.lines()[1]:find("10m played", 1, true) and rc.lines()[3]:find("Best spot: The Forgotten Pools", 1, true), "This session in chat: " .. rc.lines()[1])
    fire("PLAYER_LOGOUT")
    -- a /reload goes on with it; a long break starts another
    local again = alt("Testranger", "Hunter", "HUNTER", {}, 22)
    check(again.recap.session() == ses, "a /reload carries on with the same session")
    T = T + 5000; again = alt("Testranger", "Hunter", "HUNTER", {}, 22)
    check(again.recap.session() ~= ses and #WarlockSixtyDB.diag.recap["Testranger - Forever"] == 2, "after a long break it's a new one")
    WarlockSixtyDB.diag.recap["Testranger - Forever"] = nil
    UnitPosition, GetPlayerFacing, GetSubZoneText, GetRealZoneText, UnitXP, UnitXPMax, GetNumLootItems, GetLootSlotLink, GetLootSourceInfo = nil, nil, nil, nil, nil, nil, nil, nil, nil

    ts.hunter.prof.skill = skill
    GetItemInfo, Auctionator, C_Container.GetContainerItemInfo, C_Container.GetContainerNumSlots = gi, auc, cii, slots
    GetItemStats, GetInventoryItemLink, GetLootRollItemInfo, GetLootRollItemLink, GroupLootFrame1, ContainerFrame1, C_MerchantFrame = nil, nil, nil, nil, nil, nil, nil
  end
  toolsSim()

  -- ---------- beacons on herbs, ore and loot (Dots.lua) ----------
  function dotsSim()
    local names = { "UnitPosition", "GetPlayerFacing", "C_Minimap", "C_Map", "C_SuperTrack", "C_Navigation", "UiMapPoint", "CreateVector2D", "GetTime", "GetNumLootItems", "GetLootSlotLink", "GetLootSourceInfo", "GetItemInfo",
      "issecretvalue", "GetCVar", "UnitExists", "UnitName", "UnitGUID", "UnitIsGameObject", "SetUnitCursorTexture", "UnitIsInInteractRange", "GetUnitSpeed", "C_NamePlate", "CanLootUnit", "UnitHasLootInteraction", "C_InputInterfaceStyle" }
    local keep = {}
    for _, k in ipairs(names) do keep[k] = _G[k] end
    local north, west, facing, clockNow, cv = 0, 0, 0, 9000, { SoftTargetInteract = "1", SoftTargetInteractRange = "20", GamePadEnable = "1" }
    GetTime = function() return clockNow end
    UnitPosition, GetPlayerFacing = function() return north, west, 0, 1 end, function() return facing end
    GetCVar = function(k) if cv[k] then return cv[k] end return keep.GetCVar and keep.GetCVar(k) end
    CanLootUnit, UnitHasLootInteraction, C_NamePlate = nil, nil, nil
    local on = "herb"
    local SECRET = setmetatable({}, { __tostring = function() error("a hidden value was used") end })
    issecretvalue = function(v) return v == SECRET end
    C_Minimap = { GetViewRadius = function() return 200 end, GetNumTrackingTypes = function() return 2 end,
      GetTrackingInfo = function(i) return ({ { name = "Find Herbs", spellID = 2383, active = on == "herb" }, { name = "Find Minerals", spellID = 2580, active = on == "ore" } })[i] end }
    Minimap.GetWidth, Minimap.GetEffectiveScale = function() return 200 end, function() return 0.8 end
    UIParent.GetEffectiveScale = function() return 1 end
    -- the world map and WoW's own beacon: its frame is there at once, its place on the screen comes later (valid), or never
    local pinIs, tracked, corpse, questWas, valid, edge, pins = nil, false, false, 55, true, false, 0
    local navFrame = widget("NavFrame")
    CreateVector2D = function(x, y) return { x = x, y = y } end
    UiMapPoint = { CreateFromCoordinates = function(id, x, y) return { uiMapID = id, position = { x = x, y = y } } end }
    C_Map = { GetBestMapForUnit = function() return 1411 end, CanSetUserWaypointOnMap = function() return true end,
      GetMapPosFromWorldPos = function(_, v) return 1411, { x = 0.5 - v.y / 2000, y = 0.5 - v.x / 2000 } end,
      HasUserWaypoint = function() return pinIs ~= nil end, GetUserWaypoint = function() return pinIs end,
      SetUserWaypoint = function(p) pinIs = p; pins = pins + 1; return true end, ClearUserWaypoint = function() pinIs, tracked = nil, false end }
    C_SuperTrack = { IsSuperTrackingCorpse = function() return corpse end, GetSuperTrackedQuestID = function() return questWas end,
      SetSuperTrackedQuestID = function(q) questWas = q end, SetSuperTrackedUserWaypoint = function(v) tracked = v; if v then questWas = nil end end,
      IsSuperTrackingAnything = function() return tracked or questWas ~= nil end }
    C_Navigation = { GetFrame = function() return tracked and navFrame or nil end, HasValidScreenPosition = function() return valid end, WasClampedToScreen = function() return edge end }
    local obj, inReach, speed = nil, false, 0
    UnitExists = function(x) if x == "softinteract" then return false end return keep.UnitExists(x) end -- (as in the real game: an object doesn't "exist")
    local function login() -- (alt() sets UnitName and UnitGUID)
      local n = alt("Testherb", "Mage", "MAGE", {}, 9)
      local name, guid = UnitName, UnitGUID
      UnitName = function(x) if x == "softinteract" then return obj and obj[1] end return name(x) end
      UnitGUID = function(x) if x == "softinteract" then return obj and obj[2] end return guid(x) end
      return n
    end
    UnitIsGameObject = function(x) return x == "softinteract" and obj ~= nil end
    SetUnitCursorTexture = function(tex, x) if x ~= "softinteract" or not obj then return false end tex.GetAtlas = function() return obj[3] end return true end
    UnitIsInInteractRange = function(x) return x == "softinteract" and inReach end
    GetUnitSpeed = function() return speed end

    WarlockSixtyDB.dots = { how = { way = "middle" }, marks = { { k = "herb", x = 1, y = 1, m = 1, t = GetServerTime(), n = 5 } } }
    local dsn = login()
    local D, H = dsn.dots, dsn.hunt
    local function ui() return D.ui() end
    -- the owner's rule: never two markers at once for things to pick up. Counted on every frame of these tests.
    local most, crowd = 0, ""
    local function markers()
      local h, l = H.ui(), {}
      if ui().beam and ui().beam.shown then l[#l + 1] = "beam " .. ui().beam.text.text end
      if ui().arrow and ui().arrow.shown then l[#l + 1] = "arrow " .. ui().arrow.text.text end
      if h.pile and h.pile.art.shown then l[#l + 1] = "bag " .. h.pile.art.count.text end
      for x, t in pairs(h.near) do if t.object and t.art and t.art.shown then l[#l + 1] = "marker on " .. x .. " " .. tostring(t.name) end end
      return l
    end
    local function frames60(seconds)
      for _ = 1, seconds * 60 do
        clockNow = clockNow + 1 / 60
        local r, w = ui().run, H.ui().watcher
        if r.shown then r.scripts.OnUpdate(r, 1 / 60) end
        if w.shown then w.scripts.OnUpdate(w, 1 / 60) end
        local t = H.ui().ticker
        if t.shown then t.scripts.OnUpdate(t, 1 / 60) end
        local l = markers()
        if #l > most then most, crowd = #l, table.concat(l, " and ") end
      end
    end
    local function rowText(h)
      local l = h.ui().list
      return l and l.shown and l.rows[1].shown and (l.rows[1].text.text:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", "")) or ""
    end
    local function beamOn() return ui().beam ~= nil and ui().beam.shown == true end
    local function arrowOn() return ui().arrow ~= nil and ui().arrow.shown == true end
    local function soft(o) obj = o; fire("PLAYER_SOFT_INTERACT_CHANGED"); frames60(1) end
    local function pinSpot() return pinIs and (0.5 - pinIs.position.y) * 2000, pinIs and (0.5 - pinIs.position.x) * 2000 end
    frames60(1)
    check(#ui().marks == 0 and WarlockSixtyDB.dots.how == nil, "what 1.28 kept about the minimap's dots is cleared")
    local FLOWER = { "Peacebloom", "GameObject-0-1-1-1-1618-A", "Cursor Crosshair_unableGatherHerbs_64" }
    local VEIN = { "Copper Vein", "GameObject-0-1-1-1-1731-B", "Cursor Crosshair_Mine_64" }
    speed = 7
    soft({ "Mailbox", "GameObject-0-1-1-1-1-M", "Cursor_Mail_32" })
    check(#ui().marks == 0 and not beamOn(), "a mailbox gets no beacon")
    soft(FLOWER)
    check(#ui().marks == 1 and ui().state == "beam" and beamOn() and ui().beam.text.text == "Peacebloom" and math.abs(pinSpot() - 17) < 0.1, "a herb WoW's Interact finds ahead of you gets a beacon at once")
    -- it stands 20 yards north; the step that brings it into reach says it's 5 yards off
    north = 15.5; inReach, speed = true, 0; frames60(1)
    check(#ui().marks == 1 and math.abs(ui().marks[1].x - 20) < 0.1, "you walk up to it: its place gets better")
    -- as in the owner's photos: WoW's frame is there, but has no place on the screen
    obj, inReach = nil, false; fire("PLAYER_SOFT_INTERACT_CHANGED")
    local blank = 0
    local function walk(from, to) -- 5 yards a second, looking away
      facing = math.pi
      for n = from, to, -1 do north = n; frames60(0.2); if not beamOn() and not arrowOn() then blank = blank + 1 end end
    end
    valid = false; walk(15, 0)
    check(blank == 0 and arrowOn() and not beamOn() and ui().arrow.text.text == "Peacebloom\n~20 yd" and ui().state:find("isn't on screen", 1, true), "you walk away and WoW's pin has no place yet: the arrow stays, never nothing")
    valid = true; frames60(1); check(beamOn() and not arrowOn(), "once it has, the beam takes over")
    edge = true; frames60(1); check(arrowOn() and not beamOn(), "it's behind you: the arrow"); edge = false; frames60(1)
    check(beamOn(), "...and back"); walk(0, -60); check(blank == 0 and beamOn(), "it stays on from far off")
    north = -160; frames60(1); check(beamOn() and rowText(H) == "Peacebloom · herb", "...as far as 200 yards, and so long it can be clicked in the Nearby list")
    north = -2779; frames60(1); check(#ui().marks == 1 and #markers() == 0 and pinIs == nil and #H.rows() == 0, "2,799 yards off (as in the real game after a flight): no beacon, no waypoint, no row")
    on = nil; fire("MINIMAP_UPDATE_TRACKING"); frames60(3); north = -60; frames60(1); check(beamOn(), "back near it, it's there again, also with no tracking on"); on = "herb"; fire("MINIMAP_UPDATE_TRACKING")
    -- WoW drops its pin as you arrive
    facing, north = 0, 12; frames60(1); local n0 = pins; pinIs, tracked = nil, false; frames60(4)
    check(arrowOn() and ui().state == "arrow: close by" and pins == n0, "WoW drops its pin when you're there: an arrow, and the pin isn't put up again and again")
    walk(12, 0); check(beamOn() and pinIs, "walk off and the beam is back")
    -- the mouse: Blizzard switches its Interact, and nothing is found any more
    facing, north = 0, 14
    C_InputInterfaceStyle = { GetCurrentStyle = function() return 0 end }; frames60(20)
    check(#ui().marks == 1, "with the mouse in use WoW finds nothing, and the mark stays")
    C_InputInterfaceStyle = nil; cv.SoftTargetInteractRange = "10"; frames60(20); check(#ui().marks == 1, "...also told by its shorter reach alone")
    cv.SoftTargetInteractRange = "20"; facing = math.pi; frames60(20); check(#ui().marks == 1, "with your back to it, too")
    obj = { "Mailbox", "GameObject-0-1-1-1-1-M", "Cursor_Mail_32" }; facing = 0; frames60(20); check(#ui().marks == 1, "or with something else in front of you")
    obj = nil; frames60(3); check(#ui().marks == 1, "a short look isn't enough either")
    -- switch tracking, see ore
    north = 60; on = "ore"; fire("MINIMAP_UPDATE_TRACKING"); frames60(1)
    check(beamOn() and ui().beam.text.text == "Peacebloom" and ui().over.shown and ui().over.pins[1].shown, "switched to minerals the herb keeps its beacon, and gets a pin on the minimap")
    north, west, facing = 100, 57, math.pi / 2; inReach = true; soft(VEIN)
    check(#ui().marks == 2 and ui().target.k == "ore", "ore gets its own, and the herb keeps its mark")
    GetNumLootItems, GetLootSourceInfo = function() return 1 end, function() return VEIN[2] end; fire("LOOT_OPENED"); frames60(1)
    check(#ui().marks == 1 and ui().target.k == "herb", "gathered: it's gone, also while WoW still offers it")
    fire("LOOT_CLOSED")
    -- a herb picked, as in the owner's third photo: the loot window names nothing, only the cast says so
    local flower2 = { "Silverleaf", "GameObject-0-1-1-1-1617-E", "Cursor Crosshair_GatherHerbs_64" }
    GetNumLootItems = function() return 0 end
    north, west, facing = 200, 0, 0; soft(flower2); check(#ui().marks == 2 and ui().target.name == "Silverleaf" and beamOn(), "another herb")
    fire("UNIT_SPELLCAST_SUCCEEDED", "player", "Cast-1", 168); check(#ui().marks == 2, "casting something else beside it changes nothing")
    fire("UNIT_SPELLCAST_SUCCEEDED", "player", "Cast-2", 2366); fire("LOOT_READY", true); fire("LOOT_OPENED", true); fire("LOOT_CLOSED"); frames60(4)
    check(#ui().marks == 1 and ui().target.name == "Peacebloom" and math.abs(pinSpot() - 20) < 0.1, "you gather it and the loot window says nothing: its beacon and its map pin are gone, only that one's")
    obj = nil; fire("PLAYER_SOFT_INTERACT_CHANGED"); frames60(1)
    check(H.rows()[1] == nil or H.rows()[1].name ~= "Silverleaf", "...and it's off the Nearby list")
    GetNumLootItems, GetLootSourceInfo = function() return 1 end, function() return VEIN[2] end
    inReach, facing, west, north = true, math.pi / 2, 57, 100; clockNow = clockNow + 20; soft(VEIN)
    check(#ui().marks == 2, "a vein with more in it is marked again"); fire("LOOT_READY", true); frames60(1); check(#ui().marks == 1, "...until that's gathered too")
    fire("LOOT_CLOSED")
    -- the off switch, your own pin
    obj, inReach = nil, false; fire("PLAYER_SOFT_INTERACT_CHANGED")
    pinIs = { uiMapID = 1411, position = { x = 0.1, y = 0.1 } }; frames60(1)
    check(pinIs.position.x == 0.1 and arrowOn(), "your own map pin is left alone, and an arrow shows the way")
    pinIs = nil; frames60(1); D.slash(""); frames60(1)
    check(not beamOn() and not arrowOn() and pinIs == nil and questWas == 55, "switched off: all gone, and WoW leads to your quest again")
    D.slash(""); on = nil; fire("MINIMAP_UPDATE_TRACKING"); frames60(1); check(beamOn(), "on again it's back, also with no tracking on")
    local left = pinIs; fire("PLAYER_LOGOUT"); check(pinIs == nil and WarlockSixtyDB.diag.dots:find("4 met on the way, last Copper Vein", 1, true) and WarlockSixtyDB.diag.dots:find("0 dropped", 1, true), "at logout the pin goes, and Diagnostics say how it went")
    dsn = login(); D, H = dsn.dots, dsn.hunt; frames60(1)
    check(#ui().marks == 1 and beamOn(), "after a /reload it's still there")
    -- WoW kept the pin at logout, and the herb's mark is gone since: a stale waypoint
    fire("PLAYER_LOGOUT"); pinIs = left; local m = table.remove(ui().marks)
    dsn = login(); D, H = dsn.dots, dsn.hunt; frames60(1); check(pinIs == nil, "a waypoint of ours that WoW kept over a logout is cleared")
    ui().marks[1] = m; D.wake(); frames60(1); check(beamOn(), "(the herb again)")
    -- somebody else took it
    north, west, facing = 14, 0, 0; frames60(8)
    check(#ui().marks == 0 and not beamOn() and not arrowOn(), "you look right at its place for six seconds and WoW finds nothing: it's gone")
    -- a nameplate (as they have in the real game), and an id WoW hides
    local thePlate = widget("HerbPlate"); thePlate.IsVisible = function() return true end
    C_NamePlate = { GetNamePlateForUnit = function(x) return x == "softinteract" and obj and thePlate or nil end }
    on = "herb"; fire("MINIMAP_UPDATE_TRACKING"); north, speed = 0, 7
    soft(FLOWER); check(ui().state == "beam on it" and ui().beam.on == thePlate and ui().beam.icon.shown and pinIs == nil, "it has a nameplate: the beam stands right on it")
    inReach, FLOWER[3] = true, "Cursor Crosshair_GatherHerbs_64"; soft(FLOWER); frames60(1)
    check(#markers() == 1 and beamOn() and H.rows()[1].name == "Peacebloom", "in reach it could have a loot bag too: only the beacon shows, and one row in the Nearby list")
    C_NamePlate.GetNamePlateForUnit = function() end; frames60(1)
    check(#markers() == 1 and not (H.ui().near.softinteract or {}).art, "...also with no nameplate, where the bag would be mid-screen")
    C_NamePlate.GetNamePlateForUnit = function(x) return x == "softinteract" and obj and thePlate or nil end; frames60(1)
    valid = false; obj, inReach = nil, false; fire("PLAYER_SOFT_INTERACT_CHANGED"); frames60(1)
    check(not (H.ui().pile and H.ui().pile.art.shown) and arrowOn(), "turned away from: one arrow, not a second one with a bag")
    valid = true; north = -20; frames60(1); check(ui().beam.on == navFrame and ui().beam.icon.shown and beamOn(), "...then the beam, with its icon")
    D.clear(); north = 0; inReach = false; soft({ "Earthroot", SECRET, "Cursor Crosshair_GatherHerbs_64" })
    check(#ui().marks == 1 and beamOn(), "a herb whose id is hidden is marked too, once")
    GetLootSlotLink, GetLootSourceInfo = function() return "|cffffffff|Hitem:70020::::|h[Earthroot]|h|r" end, function() return "GameObject-0-1-1-1-1619-D" end
    GetItemInfo = function() return "Earthroot", "|cffffffff|Hitem:70020::::|h[Earthroot]|h|r", 1, 5, 1, "", "", 1, "", 1, 10, 7, 9, 0 end
    north = 12; fire("LOOT_OPENED"); frames60(1); check(#ui().marks == 0, "...and goes when gathered, though WoW still offers it")
    fire("LOOT_CLOSED")
    obj = nil; fire("PLAYER_SOFT_INTERACT_CHANGED"); C_NamePlate = nil
    on = nil; fire("MINIMAP_UPDATE_TRACKING"); soft(FLOWER)
    check(#ui().marks == 0, "with neither tracking on, no herb is marked")
    H.clearLoot("Peacebloom"); obj = nil; fire("PLAYER_SOFT_INTERACT_CHANGED"); frames60(1)

    -- a body with loot, seen from afar: the bag stands over it (any character, no tracking)
    local function dies(guid, name, x, y)
      fire("UNIT_LOOT", guid, true)
      local b = H.ui().bodies[guid]
      b.name, b.x, b.y, b.map, b.rough = name, x, y, 1, nil
      frames60(1)
      return b
    end
    local function bag() local p = H.ui().pile; return p ~= nil and p.art.shown == true end
    north, west, facing = 0, 0, 0
    dies("Creature-0-900", "Zhevra Runner", 28, 5)
    local a, b = pinSpot()
    check(beamOn() and ui().beam.text.text == "Loot: Zhevra Runner" and ui().beam.icon.texture:find("Bag_10", 1, true) and ui().state == "beam on loot" and math.abs(a - 28) < 0.1 and math.abs(b - 5) < 0.1, "a body with loot you aren't at: the bag and a beam stand over it")
    check(not bag() and H.rows()[1].name == "Zhevra Runner", "...so it isn't mid-screen as well, and the Nearby list has it")
    state.combat = true; frames60(1); check(beamOn(), "also while you fight on"); state.combat = false
    dies("Creature-0-901", "Kolkar Drudge", 60, 0)
    check(ui().beam.text.text == "Loot: Zhevra Runner +1" and not bag(), "a second one is counted on the same beam")
    valid = false; frames60(1); check(not beamOn() and bag() and H.ui().pile.art.count.text == "Loot: Zhevra Runner +1", "no beam on screen: the bag mid-screen with its arrow, as before")
    valid = true; frames60(1); check(beamOn() and not bag(), "...and back")
    -- you face it: WoW's Interact is on it from 20 yards, and it's your dead target
    CanLootUnit = function(g) return g == "Creature-0-900", true end
    local exists, name, guidIs, isDead = UnitExists, UnitName, UnitGUID, UnitIsDead
    local corpse = "Creature-0-900"
    UnitExists = function(x) if x == "softinteract" or x == "target" then return corpse ~= nil end return exists(x) end
    UnitName = function(x) if x == "softinteract" or x == "target" then return corpse and "Zhevra Runner" end return name(x) end
    UnitGUID = function(x) if x == "softinteract" or x == "target" then return corpse end return guidIs(x) end
    UnitIsDead = function(x) if x == "softinteract" or x == "target" then return corpse ~= nil end return isDead(x) end
    fire("PLAYER_TARGET_CHANGED"); fire("PLAYER_SOFT_INTERACT_CHANGED"); frames60(1)
    check(#markers() == 1 and beamOn() and ui().beam.text.text == "Loot: Zhevra Runner +1", "you face it, 28 yards off: the beam over it, no second bag mid-screen")
    north, inReach = 25, true; frames60(1)
    check(#markers() == 1 and not beamOn() and pinIs == nil and H.ui().near.softinteract.art.shown, "at your feet: just its bag, and no waypoint on the map")
    corpse, inReach = nil, false; fire("PLAYER_TARGET_CHANGED"); fire("PLAYER_SOFT_INTERACT_CHANGED")
    UnitExists, UnitName, UnitGUID, UnitIsDead, CanLootUnit = exists, name, guidIs, isDead, nil
    fire("UNIT_LOOT", "Creature-0-900", false); frames60(1)
    check(beamOn() and ui().beam.text.text == "Loot: Kolkar Drudge" and not bag(), "looted: the beam goes to the next")
    -- with a herb about too
    on = "herb"; fire("MINIMAP_UPDATE_TRACKING"); speed = 7; facing = math.pi; soft(FLOWER)
    check(ui().beam.text.text == "Peacebloom" and #markers() == 1, "you face a herb: that's what is marked")
    obj = nil; fire("PLAYER_SOFT_INTERACT_CHANGED"); frames60(1)
    check(ui().beam.text.text == "Loot: Kolkar Drudge" and #markers() == 1 and #ui().marks == 1, "you turn away: loot within 60 yards comes first, the herb waits")
    north = -40; frames60(1); check(ui().beam.text.text == "Peacebloom" and #markers() == 1, "far from the loot the nearer herb has it")
    valid = false; frames60(1); check(arrowOn() and #markers() == 1, "...as an arrow too"); valid = true
    north = 45; frames60(1); check(ui().beam.text.text == "Loot: Kolkar Drudge", "near the loot again, the loot")
    check(#H.rows() == 2, "the Nearby list has both all along")
    H.clearLoot("Kolkar Drudge"); frames60(1)
    check(#H.rows() == 1 and ui().beam.text.text == "Peacebloom" and #markers() == 1, "loot clicked away in the list is gone, and the herb's turn comes")
    for _, r in ipairs(H.ui().list.rows) do if r.shown and r.name == "Peacebloom" then r:Click() break end end
    frames60(1)
    check(#H.rows() == 0 and #markers() == 0 and pinIs == nil, "a herb clicked away takes its beacon and waypoint with it")
    FLOWER = { "Silverleaf", "GameObject-0-1-1-1-1617-F", "Cursor Crosshair_GatherHerbs_64" }; soft(FLOWER)
    dies("Creature-0-902", "Kolkar Drudge", 60, 0)
    -- a herb a quest wants as well: its quest marker while you face it, the beacon after
    local qn, qo = H.questThing, nil
    fire("UNIT_LOOT", "Creature-0-902", false); H.questThing = function() return true end
    obj = FLOWER; frames60(1); check(#markers() <= 1, "a quest's marker isn't doubled by a beacon"); H.questThing = qn
    obj = nil; fire("PLAYER_SOFT_INTERACT_CHANGED"); frames60(1); dies("Creature-0-902", "Kolkar Drudge", 60, 0)
    WarlockSixtyDB.opt.huntLoot = false; frames60(1); check(ui().beam.text.text == "Silverleaf", "not with loot bags off"); WarlockSixtyDB.opt.huntLoot = true
    D.clear(); on = nil; fire("MINIMAP_UPDATE_TRACKING"); frames60(2)
    check(not beamOn() and pinIs == nil and not ui().run.shown, "with nothing left it stops, and takes its pin down")

    -- a dungeon: WoW hides names and ids, and says no positions. A body gets its bag over it by WoW's own nameplate.
    ;(function()
    local had = {}
    for _, k in ipairs({ "IsInInstance", "UnitIsDead", "UnitIsUnit", "C_CVar", "UnitHasLootInteraction", "GetNumLootItems", "GetLootSlotInfo", "GetLootSourceInfo", "UnitIsTapDenied" }) do had[k] = _G[k] end
    local exists, unitName, unitGuid, position, face = UnitExists, UnitName, UnitGUID, UnitPosition, GetPlayerFacing
    local corpseThere, plateOn, writes = false, nil, {}
    local plateFrame = widget("NamePlate9")
    local bodyUnit = function(x) return corpseThere and (x == "softinteract" or x == "nameplate9" and plateOn) end
    local function plates() -- what WoW itself does with that setting: a nameplate on what Interact is on
      local want = corpseThere and cv.SoftTargetNameplateInteract == "1"
      if want and not plateOn then plateOn = plateFrame; fire("NAME_PLATE_UNIT_ADDED", "nameplate9")
      elseif not want and plateOn then plateOn = nil; fire("NAME_PLATE_UNIT_REMOVED", "nameplate9") end
    end
    cv.SoftTargetNameplateInteract = "0"
    C_InputInterfaceStyle = { GetCurrentStyle = function() return 1 end }
    C_CVar = { GetCVar = function(k) return GetCVar(k) end, SetCVar = function() error("only the passing value may be set") end,
      SetTempCVar = function(k, v) check(not state.combat, "never in a fight"); writes[#writes + 1] = k .. " " .. v; cv[k] = v; fire("CVAR_UPDATE", k, v) end }
    UnitExists = function(x) if bodyUnit(x) then return true end if x == "nameplate9" then return false end return exists(x) end
    UnitIsDead = function(x) return bodyUnit(x) and true or false end
    UnitName = function(x) if bodyUnit(x) then return SECRET end return unitName(x) end
    UnitGUID = function(x) if bodyUnit(x) then return SECRET end return unitGuid(x) end
    UnitIsUnit = function(a, b) return a == b or (bodyUnit(a) and bodyUnit(b)) and true or false end
    UnitHasLootInteraction = function(x) return bodyUnit(x) and true or false end
    UnitIsTapDenied = function() return false end
    C_NamePlate = { GetNamePlateForUnit = function(x) return x == "nameplate9" and plateOn or nil end, GetNamePlates = function() return {} end }
    fire("PLAYER_ENTERING_WORLD"); settle(); check(#writes == 0, "out in the world that setting is left alone")
    local function face_(v) corpseThere = v; fire("PLAYER_SOFT_INTERACT_CHANGED"); plates(); settle(); frames60(1); plates(); settle(); frames60(1) end
    face_(true); check(#writes == 0 and #markers() == 1, "...also with a body in front of you"); face_(false)
    IsInInstance, UnitPosition, GetPlayerFacing = function() return true, "party" end, function() return nil end, function() return nil end
    state.combat = true; fire("PLAYER_ENTERING_WORLD"); settle(); check(#writes == 0, "nor during a fight")
    state.combat = false; fire("PLAYER_REGEN_ENABLED"); settle()
    check(#writes == 1 and writes[1] == "SoftTargetNameplateInteract 1", "in a dungeon, after the fight, WoW is asked for a nameplate on what you face: " .. #writes)
    face_(true)
    local t = H.ui().near.nameplate9
    check(t and t.art and t.art.shown and t.art.plate == plateFrame and #markers() == 1, "the bag is over the body, and none mid-screen: " .. table.concat(markers(), " and "))
    check(#writes == 1, "written once, not every time")
    cv.SoftTargetNameplateInteract = "0"; plates(); settle(); fire("PLAYER_SOFT_INTERACT_CHANGED"); plates(); settle(); frames60(1)
    check(#writes == 2 and #markers() == 1 and H.ui().near.nameplate9 ~= nil, "Blizzard's code put it back (you touched the mouse): asked again")
    -- looting it with everything hidden: the error this gave opened WoW's error window, and with a gamepad that
    -- got Blizzard's own buttons blocked (the owner's log of 2026-12-26)
    GetNumLootItems, GetLootSlotInfo, GetLootSourceInfo = function() return 1 end, function() return 1, "Hidden Loot Thing" end, function() return SECRET end
    local log, secretWas = {}, issecretvalue
    for _, k in ipairs({ "GetNumQuestLogEntries", "GetInfo", "GetQuestObjectives" }) do log[k] = C_QuestLog[k] end
    issecretvalue = function(v) return v == SECRET or v == "\1hidden" end -- (a hidden name does say it's a string)
    UnitName = function(x) if bodyUnit(x) then return "\1hidden" end return unitName(x) end
    C_QuestLog.GetNumQuestLogEntries, C_QuestLog.GetInfo = function() return 1 end, function() return { questID = 9, title = "Sim quest" } end
    C_QuestLog.GetQuestObjectives = function() return { { text = "Hidden Loot Thing: 0/4", type = "item" } } end
    fire("QUEST_LOG_UPDATE"); settle()
    check(#dsn.hunter.map.open() > 0, "(a quest wants what's in it)")
    fire("LOOT_OPENED"); settle()
    check(WarlockSixtyDB.diag.questLoot == "Hidden Loot Thing from ? (loot source empty, no dead target)", "looting a body WoW hides is no error: " .. tostring(WarlockSixtyDB.diag.questLoot))
    for k, v in pairs(log) do C_QuestLog[k] = v end
    issecretvalue = secretWas; fire("QUEST_LOG_UPDATE")
    -- and an error in there stays inside
    local loot = dsn.hunter.map.onLoot
    dsn.hunter.map.onLoot = function() error("simulated") end
    local quiet, noted = pcall(fire, "LOOT_OPENED"), false
    for k in pairs(WarlockSixtyDB.diag.errs) do if k:find("^Hunter LOOT_OPENED: .*simulated") then noted = true end end
    check(quiet and noted, "an error while looting is written down, and never reaches WoW's error window")
    dsn.hunter.map.onLoot = loot
    face_(false)
    -- outside again
    IsInInstance = function() return false, "none" end; fire("PLAYER_ENTERING_WORLD"); settle()
    check(writes[#writes] == "SoftTargetNameplateInteract 0" and #writes == 3, "leaving it puts Blizzard's own value back")
    -- WoW blocks something: never again
    IsInInstance = function() return true, "party" end; fire("PLAYER_ENTERING_WORLD"); settle(); check(#writes == 4, "the next dungeon")
    fire("ADDON_ACTION_FORBIDDEN", "WarlockSixty", "SomeAction()"); cv.SoftTargetNameplateInteract = "0"
    fire("PLAYER_ENTERING_WORLD"); face_(true); check(#writes == 4 and #markers() == 1, "WoW blocked something: it isn't touched again, and the bag is mid-screen as before"); face_(false)
    check(H.itemPlates():find("off", 1, true), H.itemPlates())
    WarlockSixtyDB.bodyPlatesOff = nil
    WarlockSixtyDB.diag.errs = {}
    UnitExists, UnitName, UnitGUID, UnitPosition, GetPlayerFacing = exists, unitName, unitGuid, position, face
    for k, v in pairs(had) do _G[k] = v end
    for _, k in ipairs({ "IsInInstance", "UnitIsDead", "UnitIsUnit", "C_CVar", "UnitHasLootInteraction", "GetNumLootItems", "GetLootSlotInfo", "GetLootSourceInfo", "UnitIsTapDenied" }) do _G[k] = had[k] end
    end)()

    check(most == 1, "in all of that there was never more than one marker at a time: " .. most .. " " .. crowd)
    Minimap.GetWidth, Minimap.GetEffectiveScale, UIParent.GetEffectiveScale = nil, nil, nil
    for _, k in ipairs(names) do _G[k] = keep[k] end
    WarlockSixtyDB.dots, WarlockSixtyDB.diag.dots = nil, nil
    WarlockSixtyDB.chars["Testherb - Forever"] = nil
  end
  dotsSim()
  n = 0
  for k in pairs(WarlockSixtyDB.diag.errs) do if not errsBefore[k] then n = n + 1; print("     unexpected error: " .. k) end end
  check(n == 0, "neither session has an error")
  putBackSaved()
  WarlockSixtyDB.diag = warlockDiag
end

-- ---------- write SavedVariables like WoW ----------
local function ser(v, ind)
  if type(v) == "table" then
    local o = { "{\n" }
    local keys = {}
    for k in pairs(v) do keys[#keys + 1] = k end
    table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
    for _, k in ipairs(keys) do
      local ks = type(k) == "number" and ("[" .. k .. "]") or ("[\"" .. k .. "\"]")
      o[#o + 1] = ind .. "\t" .. ks .. " = " .. ser(v[k], ind .. "\t") .. ",\n"
    end
    o[#o + 1] = ind .. "}"
    return table.concat(o)
  elseif type(v) == "string" then return string.format("%q", v)
  else return tostring(v) end
end
WarlockSixtyDB.opt.huntLoot = nil -- (as it starts)
local fh = io.open(out, "w")
fh:write("\nWarlockSixtyDB = " .. ser(WarlockSixtyDB, "") .. "\n")
fh:write("WarlockSixtyBoard = " .. ser(WarlockSixtyBoard, "") .. "\n")
fh:close()
print("SIM OK")
