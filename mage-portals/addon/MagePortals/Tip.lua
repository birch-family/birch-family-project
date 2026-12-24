-- The tip: when a traveller reaches the mage, open a trade with them, and put the tip in it from your click.
--
-- You always press Trade yourself: WoW never lets an addon give your gold away, and neither would we.
-- Opening the trade works by itself. Money only goes in straight from a click or a key: tried without one in the real
-- game (2026-12-24), WoW forbade it and the trade closed. So the box asks for that click while the trade is open.
-- If WoW refuses that too, the box says what to type.

local addon, ns = ...
local S, safe, ask, say = ns.S, ns.safe, ns.ask, ns.say
local TRADE = 2 -- CheckInteractDistance: near enough to trade (8 yards)
local COIN = "Interface\\Icons\\INV_Misc_Coin_01"
-- mage: { guid, unit, name }. near: how many looks in a row they were in range. tried: a trade was opened for you.
-- asked: when a trade was last asked for. open: when the trade window came up, with them. done: the tip is given.
-- refused: WoW wouldn't take the money from a click either, so until the next Start it only says what to type.
local tip = {}
ns.tipping = tip

--- Another search: another mage, another tip.
function ns.tipReset() for k in pairs(tip) do tip[k] = nil end end

-- What's being asked of WoW right now. When it refuses, it may not say what: "UNKNOWN()".
local function try(what, fn, ...)
  ns.doing = what
  local ok, err = pcall(fn, ...)
  ns.doing = nil
  return ok, err
end

local function amount()
  local copper = ns.tip()
  return copper and copper > 0 and copper or nil
end
local function inRange(unit, yards)
  local v = not ask(InCombatLockdown) and ask(CheckInteractDistance, unit, TRADE)
  if v == true or v == 1 then return true end
  return yards ~= nil and yards <= 7
end

local function offer(sub)
  ns.box(COIN, "Tip " .. tip.mage.name .. " " .. ns.money(amount()), sub or "You're close enough to trade.", "Click to open the trade. Right-click to dismiss.", function() ns.openTrade() end)
end

--- Ask the mage to trade. From here on WoW's own window takes over.
function ns.openTrade()
  if not tip.mage or tip.done or tip.open or not amount() then return end
  if ask(InCombatLockdown) then say("Opens after the fight."); return end
  if not inRange(tip.mage.unit, tip.yards) then offer("Come a little closer first."); return end
  tip.tried, tip.asked = true, ns.now()
  ns.log("asking to trade at %s yd (CheckInteractDistance: %s)", tip.yards and ("%.1f"):format(tip.yards) or "?", tostring(ask(CheckInteractDistance, tip.mage.unit, TRADE)))
  local mine = tip.asked
  local ok, err = try("opening the trade", InitiateTrade, tip.mage.unit)
  if not ok then safe("trade", error)(err) end
  -- They may be busy, or trading with somebody else.
  C_Timer.After(5, safe("trade", function()
    if tip.asked == mine and not tip.open and not tip.done then ns.log("no trade window after 5s") end
    if tip.asked == mine and tip.mage and not tip.open and not tip.done and amount() then offer("The trade didn't open. They may be busy.") end
  end))
end

--- Called while the arrow to the mage is up, 5 times a second. yards: how far off they are, if WoW says.
function ns.tipLook(p, yards)
  if not tip.mage or tip.mage.guid ~= p.guid then ns.tipReset(); tip.mage = p end
  tip.yards = yards
  if tip.done or tip.tried or tip.open or not amount() then return end
  if not inRange(p.unit, yards) then tip.near = 0; return end
  tip.near = (tip.near or 0) + 1
  if tip.near < 3 or ask(InCombatLockdown) then return end -- not just running past
  if (ask(GetMoney) or amount()) < amount() then
    tip.tried = true
    say("You don't have the " .. ns.money(amount()) .. " you wanted to tip.")
  elseif ns.opt.auto and not S.noAuto and not tip.blocked then ns.openTrade()
  else tip.tried = true; offer() end
end

local function inTrade() return ask(GetPlayerTradeMoney) or 0 end
-- Only ever from a click or a key: anything else closes the trade.
local function fill()
  if not tip.open or not amount() then return end
  local new = C_TradeInfo and C_TradeInfo.SetTradeMoney
  local put = new or SetTradeMoney
  if not put then return end
  ns.log("putting %s in the trade, from your click (%s)", ns.money(amount()), new and "C_TradeInfo" or "the old function")
  local ok, err = try("filling in the tip", put, amount())
  if not ok then tip.refused = true; safe("tip money", error)(err) end
  -- Did it land?
  C_Timer.After(0.5, safe("tip money", function()
    if not tip.open or not amount() then return end
    ns.log("tip %s, in the trade: %s", ns.money(amount()), ns.money(inTrade()))
    if inTrade() == amount() then say(ns.money(amount()) .. " is in the trade. Press Trade to give it to " .. tip.mage.name .. ".")
    elseif inTrade() == 0 then tip.refused = true; ns.askMoney() end
  end))
end
--- The box while the trade is open: your click puts the money in.
function ns.askMoney()
  local sum = ns.money(amount())
  if tip.refused then ns.box(COIN, "Type " .. sum .. " in the trade", "WoW won't let me put it in for you.", "Then press Trade.", function() end, true)
  else ns.box(COIN, "Put " .. sum .. " in the trade", "WoW wants your click for this. Then press Trade.", "Click here, or press your answer button.", fill, true) end
end
--- Money went in, whoever put it there: nothing left to ask.
function ns.tradeMoney() if tip.open and inTrade() > 0 then ns.hideAlert() end end

--- WoW's trade window opened, whoever asked for it. Only a trade with your mage gets the tip.
function ns.tradeOpened()
  if not S.on or not tip.mage or tip.done or not amount() then return end
  ns.log("trade opened, partner id %s", ask(UnitGUID, "NPC") == nil and "unknown" or ask(UnitGUID, "NPC") == tip.mage.guid and "is the mage" or "is somebody else")
  if ask(UnitGUID, "NPC") ~= tip.mage.guid then return end -- "NPC" is who you're trading with
  tip.open, tip.tried = ns.now(), true
  if inTrade() == 0 then ns.askMoney() else ns.hideAlert() end
end
function ns.tradeClosed()
  if not tip.open then return end
  ns.log("trade closed %ds after it opened", ns.now() - tip.open)
  tip.open, tip.asked, tip.closed = nil, nil, ns.now()
  ns.hideAlert()
  -- "Trade complete" comes at about the same moment, before or after.
  C_Timer.After(1, safe("trade", function()
    if tip.mage and not tip.done and not tip.open and S.on and amount() and inRange(tip.mage.unit, tip.yards) then offer("The trade was closed.") end
  end))
end
function ns.tradeDone()
  if not tip.mage or tip.done or not (tip.open or tip.closed and ns.now() - tip.closed <= 2) then return end
  tip.done = true
  ns.log("trade complete")
  ns.hideAlert()
  say("Tipped " .. tip.mage.name .. ". Enjoy the ride!")
end
--- Is a trade with your mage being asked for, up, or only just closed? (For the log.)
function ns.trading() return tip.asked ~= nil or tip.open ~= nil or tip.closed ~= nil and ns.now() - tip.closed <= 2 end
--- WoW refused something of ours. True when it was about trading.
function ns.tradeBlocked(what)
  what = type(what) == "string" and what or "?"
  if not ns.doing and not what:find("Trade", 1, true) then return false end
  tip.blocked = true
  if ns.doing == "filling in the tip" then tip.refused = true end
  safe("blocked by WoW", error)(what .. (ns.doing and " while " .. ns.doing or ""))
  if (ns.doing == "opening the trade" or what:find("Initiate", 1, true)) and tip.mage and amount() then tip.asked = nil; offer("WoW wants your click for this.") end
  return true
end
