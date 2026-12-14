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

ns.shopping = { available = function() return api() ~= nil end, hasList = hasList, make = make, makeAll = makeAll, listName = listName }
