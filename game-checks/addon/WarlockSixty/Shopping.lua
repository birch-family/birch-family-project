-- Auctionator shopping lists for the writ runs (part of JB Warlock Sixty).
-- One list per run ("JB Writs: Gadgetzan" and so on), one search per writ item. A plain item-name
-- search isn't exact, so it finds the item and the writ named after it together. Making a list
-- again replaces it, so the buttons are safe to press whenever the checklist changes.
-- Uses Auctionator's public API (Auctionator.API.v1.CreateShoppingList), never its internals.
-- The run data comes from Data.lua, generated from the checklist's src/items.js.

local _, ns = ...
ns = ns or {}

local CALLER = "WarlockSixty"
local PREFIX = "JB Writs: "

local function say(m) if ns.say then ns.say(m) else print(m) end end

-- Auctionator's API, or nil when Auctionator isn't installed and enabled.
local function api()
  local a = Auctionator and Auctionator.API and Auctionator.API.v1
  if type(a) == "table" and type(a.CreateShoppingList) == "function" then return a end
end

local function listName(w) return PREFIX .. w.place end

local function create(a, w)
  local terms = {}
  for i, name in ipairs(w.items) do terms[i] = name end
  local ok, err = pcall(a.CreateShoppingList, CALLER, listName(w), terms)
  if not ok and ns.noteError then ns.noteError("Auctionator", err) end
  return ok, err
end

local NOT_LOADED = "Auctionator isn't loaded. Turn it on in the AddOns list (character select), then try again."
local WHERE = "At the Auction House, open Auctionator's Shopping tab and pick it."
local WHERE_ALL = "At the Auction House, open Auctionator's Shopping tab and pick one."

-- Make (or remake) one run's list. w is an entry of ns.WRITS.
local function make(w)
  local a = api()
  if not a then say(NOT_LOADED); return false end
  local ok, err = create(a, w)
  if not ok then say("Auctionator couldn't make the list: " .. tostring(err)); return false end
  say(('Auctionator list "%s" is ready: %d searches. %s'):format(listName(w), #w.items, WHERE))
  return true
end

-- Make every run's list (/w60 ah).
local function makeAll()
  local a = api()
  if not a then say(NOT_LOADED); return 0 end
  local made, names = 0, {}
  for _, w in ipairs(ns.WRITS or {}) do
    local ok, err = create(a, w)
    if ok then made = made + 1; names[#names + 1] = w.place
    else say("Auctionator couldn't make " .. listName(w) .. ": " .. tostring(err)) end
  end
  if made > 0 then say(("Auctionator lists ready: %s. %s"):format(table.concat(names, ", "), WHERE_ALL)) end
  return made
end

ns.shopping = { available = function() return api() ~= nil end, make = make, makeAll = makeAll, listName = listName }
