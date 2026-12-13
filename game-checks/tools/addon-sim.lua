-- Runs the JB Warlock Sixty addon against a small fake WoW API, checks how it behaves, and writes
-- what WoW would save, in the same format WoW writes SavedVariables. Used to make
-- tests/fixtures/savedvariables.lua and to try addon changes without the game. Needs Lua 5.1.
-- From the game-checks folder:
--   lua5.1 tools/addon-sim.lua addon/WarlockSixty tests/fixtures/savedvariables.lua
-- It stops with an error if any check fails. Every name and number here is made up.
local dir, out = arg[1], arg[2]

-- ---------- fake UI widgets: remember what matters, accept everything else ----------
local frames = {}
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
function W:UnregisterEvent(e) self.events[e] = nil end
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
function W:SetTexture(t) self.texture = t end
function W:GetWidth() return 140 end
function W:GetCenter() return 0, 0 end
function W:GetEffectiveScale() return 1 end
function W:Click() if self.scripts.OnClick then self.scripts.OnClick(self, "LeftButton") end end
function CreateFrame(_, name) return widget(name) end
UIParent, Minimap, GameTooltip = widget("UIParent"), widget("Minimap"), widget("GameTooltip")
UISpecialFrames = {}

-- ---------- fake game ----------
local T = 1797300000
function GetServerTime() return T end
function GetTime() return T end
function GetBuildInfo() return "1.60.1", "71346", "Dec 1 2026", 16001 end
DEFAULT_CHAT_FRAME = { AddMessage = function(_, m) print("CHAT", m) end }
function UnitName(u) return u == "npc" and "Alchemist Pestlezugg" or "Testlock" end
function GetRealmName() return "Forever" end
function UnitClass() return "Warlock", "WARLOCK" end
function UnitLevel() return 60 end
local inst = { "Blackrock Spire", "party" }
function GetInstanceInfo() return inst[1], inst[2] end
local bags = { [16309] = 1, [99001] = 1, [2589] = 20 }
function GetItemCount(id) return bags[id] or 0 end
local SPELLS = { [23161] = "Summon Dreadsteed", [5500] = "Sense Demons", [687] = "Demon Skin" }
function IsPlayerSpell(id) return id == 23161 or id == 5500 or id == 687 end
function GetSpellInfo(id) if type(id) == "number" and SPELLS[id] then return SPELLS[id], nil, 136000 + id end end
local ITEMS = { [99001] = { "Mote Gatherer", 99002 }, [2589] = { "Linen Cloth" } }
function GetItemInfo(id) local i = ITEMS[id]; if i then return i[1], nil, 1, 1, 1, "", "", 1, "", 134000 + id end end
function GetItemSpell(id) local i = ITEMS[id]; if i and i[2] then return "Gather", i[2] end end
C_Container = {
  GetContainerNumSlots = function(bag) return bag == 0 and 2 or 0 end,
  GetContainerItemID = function(_, slot) return ({ 99001, 2589 })[slot] end,
}
function GetNumSpellTabs() return 1 end
function GetSpellTabInfo() return "Demonology", nil, 0, 2 end
function GetSpellBookItemInfo(i) return "SPELL", ({ 5500, 687 })[i] end
function IsPassiveSpell() return false end
function RequestRaidInfo() end
function GetNumSavedInstances() return 1 end
function GetSavedInstanceInfo() return "Onyxia's Lair", 1, 400000, 9, true, false, 0, true, 40, "Normal", 1, 1 end
local title = "Craftsman's Writ - Goblin Rocket Fuel"
function GetTitleText() return title end
C_QuestLog = {}
function CombatLogGetCurrentEventInfo() return 0, "UNIT_DIED", 0, 0, 0, 0, 0, 0, "General Drakkisath" end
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
SOUNDKIT = { READY_CHECK = 8960 }
function PlaySound() end
SlashCmdList = {}

-- ---------- load the addon the way WoW does: every file in the .toc, sharing one table ----------
local ns = {}
for line in io.lines(dir .. "/WarlockSixty.toc") do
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
T = T + 60; fire("COMBAT_LOG_EVENT_UNFILTERED")
T = T + 1; fire("ENCOUNTER_END", 1, "General Drakkisath", 1, 5, 1)
-- a broken game API must be recorded in diag.errs, not stop the addon
C_QuestLog.GetTitleForQuestID = function() error("simulated API change", 0) end
fire("QUEST_TURNED_IN", 94319)
C_QuestLog.GetTitleForQuestID = nil
SlashCmdList.WARLOCKSIXTY("")
local me = WarlockSixtyDB.chars["Testlock - Forever"]
check(me.ev.q94265 and me.ev["kill:drakkisath"] and me.ev.dungeon, "writs and kills are recorded")
check(WarlockSixtyDB.opt.checklist == true and WarlockSixtyDB.opt.revive == true, "both features start switched on")

-- switching recording off in the JB menu stops it
WarlockSixtyDB.opt.checklist = false
title = "Craftsman's Writ - Gyromatic Micro-Adjuster"; fire("QUEST_TURNED_IN", 94289)
check(me.ev.q94289 == nil, "nothing is recorded while checklist recording is off")
WarlockSixtyDB.opt.checklist = true

-- ---------- staying out of Blizzard's UI code ----------
check(#UISpecialFrames == 0, "the JB menu isn't in Blizzard's close-windows list (gamepad back button / Esc)")
check(WarlockSixtyDB.diag.gamepad == "1", "diagnostics note that gamepad mode is on")
fire("ADDON_ACTION_FORBIDDEN", "SomeOtherAddon", "CastSpellByName")
local before = 0
for _ in pairs(WarlockSixtyDB.diag.errs) do before = before + 1 end
fire("ADDON_ACTION_FORBIDDEN", "WarlockSixty", "SimulatedProtectedCall()")
local found
for k in pairs(WarlockSixtyDB.diag.errs) do if k:find("SimulatedProtectedCall", 1, true) then found = k end end
check(found and found:find("last JB action", 1, true), "a call WoW blocks is saved with the function name and what JB did last")
local after = 0
for _ in pairs(WarlockSixtyDB.diag.errs) do after = after + 1 end
check(after == before + 1, "other addons' blocked calls are ignored")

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
check(WarlockSixtyDB.diag.features == "checklist on, revive on (2 picks)", "the features are saved for the checklist's diagnostics")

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

-- ---------- Auctionator writ lists ----------
local chat = {}
local realChat = DEFAULT_CHAT_FRAME.AddMessage
DEFAULT_CHAT_FRAME.AddMessage = function(self, m) chat[#chat + 1] = m; realChat(self, m) end
local function openMenu() if jb.panel.shown then SlashCmdList.WARLOCKSIXTY("menu") end; SlashCmdList.WARLOCKSIXTY("menu") end
openMenu()
local ab = jb.ahButtons
check(#ab == 3 and ab[1].text == "Gadgetzan" and ab[2].text == "Deadwind Pass" and ab[3].text == "Blasted Lands",
  "the JB menu has an Auctionator button for each writ run")
check(not ab[1]:IsEnabled() and not ab[3]:IsEnabled(), "they're greyed out while Auctionator isn't loaded")
SlashCmdList.WARLOCKSIXTY("ah")
check(chat[#chat]:find("Auctionator isn't loaded", 1, true), "/w60 ah without Auctionator explains instead of failing")

-- right after an update adds Shopping.lua, a /reload runs the new JB.lua without it (WoW reads a
-- new .toc file list only at start-up): the menu must still open and say to restart
local shoppingModule = ns.shopping
ns.shopping = nil
openMenu()
check(jb.ahHelp.text:find("Restart WoW", 1, true) and not ab[1]:IsEnabled(), "after a /reload that missed the new files, the menu says to restart WoW")
SlashCmdList.WARLOCKSIXTY("ah")
check(chat[#chat]:find("Restart WoW", 1, true), "and so does /w60 ah")
ns.shopping = shoppingModule

local lists, callers = {}, {}
Auctionator = { API = { v1 = { CreateShoppingList = function(caller, name, terms)
  assert(type(caller) == "string" and caller ~= "" and type(name) == "string" and type(terms) == "table")
  callers[caller] = true
  lists[name] = terms -- Auctionator replaces a list that has the same name
end } } }
openMenu()
check(ab[1]:IsEnabled() and ab[2]:IsEnabled() and ab[3]:IsEnabled(), "with Auctionator loaded the buttons work")
lists["JB Writs: Gadgetzan"] = { "an old search" }
ab[1]:Click()
local gz = lists["JB Writs: Gadgetzan"]
check(gz and #gz == 4 and gz[1] == "Goblin Rocket Fuel" and gz[2] == "Gyromatic Micro-Adjustor" and gz[4] == "Truesilver Rod",
  "Gadgetzan's list is remade with one plain name search per writ item")
check(callers.WarlockSixty and chat[#chat]:find('"JB Writs: Gadgetzan" is ready: 4 searches', 1, true), "and the chat says where to find it")
SlashCmdList.WARLOCKSIXTY("ah")
local dw, bl = lists["JB Writs: Deadwind Pass"], lists["JB Writs: Blasted Lands"]
check(dw and #dw == 5 and dw[5] == "Mithril Spurs" and bl and #bl == 4 and bl[4] == "Green Lens", "/w60 ah makes all three lists")

-- an Auctionator error is reported and saved for Diagnostics, without breaking the menu
Auctionator.API.v1.CreateShoppingList = function() error("simulated Auctionator change", 0) end
ab[3]:Click()
local ahErr
for k in pairs(WarlockSixtyDB.diag.errs) do if k:find("simulated Auctionator change", 1, true) then ahErr = k end end
check(ahErr and chat[#chat]:find("couldn't make the list", 1, true), "an Auctionator error is shown and saved for Diagnostics")
WarlockSixtyDB.diag.errs[ahErr] = nil -- keep the fixture's error list to the ones the page tests expect
Auctionator = nil
SlashCmdList.WARLOCKSIXTY("menu")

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
local fh = io.open(out, "w")
fh:write("\nWarlockSixtyDB = " .. ser(WarlockSixtyDB, "") .. "\n")
fh:close()
print("SIM OK")
