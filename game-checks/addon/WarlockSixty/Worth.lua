-- What an item is worth to you: advice beside a Need/Greed popup, SELL / AH / DE tags on the items in your
-- bags, and greys and SELL items sold by themselves at a vendor. Any character; switches in the tools window.
--
-- Prices are Auctionator's last scan (less the AH's 5%), WoW's vendor price, and for disenchanting the
-- average from Disenchant.lua. "Better than yours" adds up an item's stats with the weights below: a rule of
-- thumb, so the stats it's based on are shown too. When in doubt an item gets no tag, which means keep it.
-- At a vendor the addon sells the greys (through the game's own "sell all junk") and then what's tagged SELL,
-- up to ten a visit and nothing blue or better, so all of it can still be bought back. Rolling and
-- disenchanting stay your own presses.
local _, ns = ...
local W = {}
ns.worth = W

local AH_KEEP = 0.95
local AH_MARGIN, AH_LEAST = 1.3, 500 -- the AH must beat the vendor by this much, and by 5 silver, to be worth the trip
local function opt() return ns.tools.opt() end
local function on(key) return ns.tools.on(key) end
local later, ask = ns.tools and ns.tools.later, ns.tools and ns.tools.ask
local function say(m) if ns.say then ns.say(m) end end
local function num(v) return ns.plainNum(v) end
local function plain(v) if ns.isSecret and ns.isSecret(v) then return nil end return v end
local function note(key, text)
  local d = ns.tools.diag()
  if d and d[key] ~= text then d[key] = text end
end

-- ---------- reading an item ----------
--- What the game says about an item (id or link), or nil while it hasn't loaded it.
function W.info(item)
  local get = (C_Item and C_Item.GetItemInfo) or GetItemInfo
  if not get or not item then return nil end
  local r = { pcall(get, item) }
  if not r[1] or not plain(r[2]) then return nil end
  return { name = r[2], link = plain(r[3]), quality = num(r[4]) or 1, ilvl = num(r[5]) or 0, req = num(r[6]) or 0,
    slot = plain(r[10]) or "", vendor = num(r[12]) or 0, class = num(r[13]), sub = num(r[14]), bind = num(r[15]) }
end
local function idOf(item)
  return type(item) == "number" and item or tonumber(tostring(item):match("item:(%d+)"))
end
--- What one brings at the Auction House, or nil. A link counts its random suffix ("of the Monkey").
function W.ahPrice(item)
  local a = Auctionator and Auctionator.API and Auctionator.API.v1
  if type(a) ~= "table" then return nil end
  local function get(fn, v)
    if type(fn) ~= "function" or not v then return nil end
    local ok, p = pcall(fn, "WarlockSixty", v)
    return ok and num(p) and num(p) > 0 and num(p) or nil
  end
  return type(item) == "string" and get(a.GetAuctionPriceByItemLink, item) or get(a.GetAuctionPriceByItemID, idOf(item))
end

-- ---------- is it better than what you wear? ----------
local SLOTS = { INVTYPE_HEAD = { 1 }, INVTYPE_NECK = { 2 }, INVTYPE_SHOULDER = { 3 }, INVTYPE_CHEST = { 5 }, INVTYPE_ROBE = { 5 }, INVTYPE_WAIST = { 6 },
  INVTYPE_LEGS = { 7 }, INVTYPE_FEET = { 8 }, INVTYPE_WRIST = { 9 }, INVTYPE_HAND = { 10 }, INVTYPE_FINGER = { 11, 12 }, INVTYPE_CLOAK = { 15 },
  INVTYPE_WEAPON = { 16 }, INVTYPE_2HWEAPON = { 16 }, INVTYPE_WEAPONMAINHAND = { 16 }, INVTYPE_WEAPONOFFHAND = { 17 }, INVTYPE_HOLDABLE = { 17 },
  INVTYPE_SHIELD = { 17 }, INVTYPE_RANGED = { 18 }, INVTYPE_RANGEDRIGHT = { 18 }, INVTYPE_THROWN = { 18 } } -- (trinkets: nobody can weigh those)
-- Armour a class wears best (1 cloth, 2 leather, 3 mail, 4 plate), and from level 40.
local ARMOR = { WARLOCK = { 1, 1 }, MAGE = { 1, 1 }, PRIEST = { 1, 1 }, ROGUE = { 2, 2 }, DRUID = { 2, 2 }, HUNTER = { 2, 3 }, SHAMAN = { 2, 3 }, WARRIOR = { 3, 4 }, PALADIN = { 3, 4 } }
-- Weapon kinds: 0/1 axes, 2 bow, 3 gun, 4/5 maces, 6 polearm, 7/8 swords, 10 staff, 13 fist, 15 dagger, 16 thrown, 18 crossbow, 19 wand.
local function kinds(...) local t = {}; for _, k in ipairs({ ... }) do t[k] = true end return t end
local WEAPON = { WARLOCK = kinds(7, 10, 15, 19), MAGE = kinds(7, 10, 15, 19), PRIEST = kinds(4, 10, 15, 19), ROGUE = kinds(2, 3, 4, 7, 13, 15, 16, 18),
  DRUID = kinds(4, 5, 10, 13, 15), HUNTER = kinds(0, 1, 2, 3, 6, 7, 8, 10, 13, 15, 16, 18), SHAMAN = kinds(0, 1, 4, 5, 10, 13, 15),
  WARRIOR = kinds(0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 13, 15, 16, 18), PALADIN = kinds(0, 1, 4, 5, 6, 7, 8) }
local CASTER = { INTELLECT = 0.6, STAMINA = 0.6, SPIRIT = 0.3, SPELL = 1, SHADOW = 0.9, HOLY = 0.9, FIRE = 0.6, FROST = 0.6 }
local WEIGHTS = { WARLOCK = { INTELLECT = 0.5, STAMINA = 0.8, SPIRIT = 0.2, SPELL = 1, SHADOW = 1, FIRE = 0.7 }, MAGE = CASTER, PRIEST = CASTER,
  HUNTER = { AGILITY = 1, STAMINA = 0.6, INTELLECT = 0.3, STRENGTH = 0.1, SPIRIT = 0.1, ATTACK = 0.5 },
  ROGUE = { AGILITY = 1, STRENGTH = 0.6, STAMINA = 0.5, ATTACK = 0.5 },
  WARRIOR = { STRENGTH = 1, STAMINA = 0.8, AGILITY = 0.6, ATTACK = 0.5 }, PALADIN = { STRENGTH = 0.8, STAMINA = 0.8, INTELLECT = 0.4, AGILITY = 0.4, SPELL = 0.4 },
  SHAMAN = { STRENGTH = 0.6, AGILITY = 0.6, INTELLECT = 0.6, STAMINA = 0.7, SPELL = 0.6 }, DRUID = { AGILITY = 0.7, STRENGTH = 0.7, INTELLECT = 0.6, STAMINA = 0.7, SPELL = 0.5 } }
local WORDS = { "SPELL", "ATTACK", "AGILITY", "STAMINA", "INTELLECT", "STRENGTH", "SPIRIT", "SHADOW", "HOLY", "FIRE", "FROST" }

-- An item's stats from the game, or nil. Keys are the names of WoW's own texts, like ITEM_MOD_AGILITY_SHORT.
local function statsOf(link)
  local get = (C_Item and C_Item.GetItemStats) or GetItemStats
  if not get or type(link) ~= "string" then return nil end
  local ok, t = pcall(get, link)
  if not ok or type(t) ~= "table" then return nil end
  local out = {}
  for k, v in pairs(t) do if type(k) == "string" and num(v) then out[k] = num(v) end end
  return out
end
local function score(stats, class, slot)
  local w, total = WEIGHTS[class] or {}, 0
  for k, v in pairs(stats) do
    if k:find("DAMAGE_PER_SECOND", 1, true) then
      -- how hard the weapon hits matters for the one you fight with
      local caster = class == "WARLOCK" or class == "MAGE" or class == "PRIEST"
      total = total + v * (class == "HUNTER" and (slot == 18 and 3 or 0.3) or caster and 0.1 or 2)
    elseif k:find("RESISTANCE0", 1, true) then total = total + v * 0.02 -- armour
    elseif not k:find("RESISTANCE", 1, true) then
      for _, word in ipairs(WORDS) do if k:find(word, 1, true) then total = total + v * (w[word] or 0); break end end
    end
  end
  return total
end
local function statName(key)
  local n = _G[key]
  return type(n) == "string" and n or key:gsub("ITEM_MOD_", ""):gsub("_SHORT", ""):gsub("_NAME", ""):gsub("_", " "):lower()
end

--- Compares a piece of gear with what you wear. { usable, why, better, empty, worn (name), diff ("+5 Agility, ...") },
--- or nil for something that isn't gear or can't be weighed.
function W.compare(link, info)
  info = info or W.info(link)
  local slots = info and SLOTS[info.slot]
  if not slots or (info.class ~= 2 and info.class ~= 4) then return nil end
  local _, class = UnitClass("player")
  local level = num(ask(UnitLevel, "player")) or 0
  local res = { usable = true }
  if info.class == 2 then
    if WEAPON[class] and not WEAPON[class][info.sub] and info.sub ~= 20 and info.sub ~= 14 then res.usable, res.why = false, "your class can't use it" end
  elseif info.sub == 6 then
    if class ~= "WARRIOR" and class ~= "PALADIN" and class ~= "SHAMAN" then res.usable, res.why = false, "your class can't use it" end
  elseif info.sub and info.sub >= 1 and info.sub <= 4 and ARMOR[class] and info.slot ~= "INVTYPE_CLOAK" then
    if info.sub > ARMOR[class][level >= 40 and 2 or 1] then res.usable, res.why = false, level < 40 and info.sub == ARMOR[class][2] and "you can wear it from level 40" or "your class can't wear it" end
  end
  if not res.usable then return res end
  if info.req > level then res.later = info.req end
  local mine = statsOf(link)
  if not mine then return res end
  -- with two rings, against the worse one
  local worst, worstStats
  for _, s in ipairs(slots) do
    local worn = ask(GetInventoryItemLink, "player", s)
    if not worn then
      -- an off hand is empty because you hold a two-hander: that's no free slot
      if s == 17 then
        local main = W.info(ask(GetInventoryItemLink, "player", 16))
        if main and main.slot == "INVTYPE_2HWEAPON" then res.unsure = "you wield a two-hander"; return res end
      end
      res.better, res.empty = score(mine, class, s) > 0, true
      return res
    end
    local st = statsOf(worn)
    if not st then return res end
    local sc = score(st, class, s)
    if not worst or sc < worst then worst, worstStats, res.worn, res.slot = sc, st, (W.info(worn) or {}).name or worn:match("%[(.-)%]"), s end
  end
  res.better = score(mine, class, res.slot) > worst * 1.03 + 0.5
  -- a one-hander against a two-hander (or the other way round) leaves the off hand out
  local parts, seen = {}, {}
  local function each(t) for k in pairs(t) do if not seen[k] then
    seen[k] = true
    local d = (mine[k] or 0) - (worstStats[k] or 0)
    if math.abs(d) >= 0.5 then parts[#parts + 1] = { k = statName(k), d = d } end
  end end end
  each(mine); each(worstStats)
  table.sort(parts, function(a, b) if math.abs(a.d) ~= math.abs(b.d) then return math.abs(a.d) > math.abs(b.d) end return a.k < b.k end)
  local out = {}
  for i = 1, math.min(#parts, 4) do out[i] = ("%s%d %s"):format(parts[i].d > 0 and "+" or "", parts[i].d >= 0 and math.floor(parts[i].d + 0.5) or math.ceil(parts[i].d - 0.5), parts[i].k) end
  res.diff = table.concat(out, ", ")
  return res
end

-- ---------- what it's worth ----------
local DE_SKILL = { { 20, 1 }, { 25, 25 }, { 30, 50 }, { 35, 75 }, { 40, 100 }, { 45, 125 }, { 50, 150 }, { 55, 175 }, { 60, 200 }, { 65, 225 } }
--- What disenchanting it brings on average (after the AH's cut), its main result, and whether you can. nil when it can't be told.
function W.disenchant(info)
  if not ns.de or (info.class ~= 2 and info.class ~= 4) or info.quality < 2 or info.quality > 3 then return nil end
  local out = ns.de.outcomes(info.name, info.quality, info.ilvl, info.class == 2)
  if not out then return nil end
  local worth = ns.de.value(out, W.ahPrice)
  if not worth then return nil end
  local skill = ns.hunter and ns.hunter.prof and ns.PROFS and ns.PROFS.enchanting and ns.hunter.prof.skill("enchanting") or 0
  local need = 250
  for _, r in ipairs(DE_SKILL) do if info.ilvl <= r[1] then need = r[2]; break end end
  return math.floor(worth * AH_KEEP + 0.5), ns.de.NAMES[out[1].id], skill >= need
end

-- Tools you'd miss: mining pick, skinning knife, blacksmith's hammer, gyromatic micro-adjuster.
local TOOLS = { [2901] = true, [7005] = true, [5956] = true, [10498] = true }
-- Materials your recipes or profession routes use.
local mats
local function isMat(id)
  if not mats then
    mats = {}
    local me = ns.live and ns.live()
    if me and type(me.recipes) == "table" then
      for _, raw in pairs(me.recipes) do for m in tostring(raw):gmatch("(%d+)x%d+") do mats[tonumber(m)] = true end end
    end
    for name, p in pairs(ns.PROFS or {}) do
      if type(p) == "table" and p.steps and ns.hunter and ns.hunter.prof and (ns.hunter.prof.skill(name) or 0) > 0 then
        for _, st in ipairs(p.steps) do
          for _, m in ipairs(st.mats or {}) do mats[m.id] = true end
          for _, m in ipairs(st.tool and st.tool.mats or {}) do mats[m.id] = true end
        end
      end
    end
  end
  return mats[id] == true
end
W.isMat = isMat
local function kept()
  local me = ns.live and ns.live()
  return type(me) == "table" and type(me.keep) == "table" and me.keep or {}
end

--- The tag for an item in your bags: "SELL", "AH", "DE" or nil (keep it), then why, and what the pile brings.
function W.verdict(link, count, bound)
  local id, info = idOf(link), W.info(link)
  if not info or not id then return nil, "loading" end
  count = count or 1
  if kept()[id] then return nil, "you said to keep it" end
  if info.quality == 0 then return nil, "grey" end
  local c = info.class
  local gear = c == 2 or c == 4
  if not (gear or c == 7 or c == 9 or c == 5) or info.quality > 4 then return nil, "keep" end
  if TOOLS[id] or (c == 2 and (info.sub == 20 or info.sub == 14)) or info.slot == "INVTYPE_TRINKET" or info.slot == "INVTYPE_TABARD" or info.slot == "INVTYPE_BODY" then return nil, "keep" end
  if not gear and isMat(id) then return nil, "your crafts use it" end
  if bound == nil then bound = info.bind == 1 or info.bind == 4 end
  if gear then
    if bound and info.quality == 4 then return nil, "keep" end
    local cmp = W.compare(link, info)
    if cmp and not cmp.usable and cmp.why == "you can wear it from level 40" and info.quality >= 2 then return nil, cmp.why end
    if cmp and cmp.better then return nil, cmp.empty and "nothing in that slot yet" or "looks better than your " .. tostring(cmp.worn) end
    if cmp and cmp.usable and cmp.better == nil then return nil, "can't compare it" end
  end
  local ah = not bound and W.ahPrice(link) or nil
  ah = ah and math.floor(ah * AH_KEEP) or nil
  local de, into, can = W.disenchant(info)
  local vendor = info.vendor
  if not can then de = nil end
  local function pays(v) return v and v >= vendor * AH_MARGIN and (v - vendor) * count >= AH_LEAST end
  if gear then
    if pays(de) and de >= (ah or 0) then return "DE", "disenchants into about " .. ns.fmtCopper(de) .. " (" .. tostring(into) .. ")", de * count end
    if pays(ah) then return "AH", "about " .. ns.fmtCopper(ah) .. " at the Auction House", ah * count end
    -- without an auction price a green or better might sell for more than the vendor gives
    if not bound and not ah and info.quality >= 2 then return nil, "no auction price yet: scan first" end
    if vendor > 0 then return "SELL", ns.fmtCopper(vendor) .. " at a vendor", vendor * count end
    return nil, "keep"
  end
  if pays(ah) then return "AH", "about " .. ns.fmtCopper(ah * count) .. " at the Auction House", ah * count end
  return nil, "keep"
end

-- ---------- tags on the bags ----------
local COLOR = { SELL = { 1, 0.82, 0.2 }, AH = { 0.35, 0.8, 1 }, DE = { 0.85, 0.5, 1 } }
local tags, cache = {}, {}
W.tags = tags
local function forget() cache, mats = {}, nil end
W.forget = forget
local function slotItem(bag, slot)
  if not (C_Container and C_Container.GetContainerItemInfo) then return nil end
  local ok, i = pcall(C_Container.GetContainerItemInfo, bag, slot)
  if not ok or type(i) ~= "table" then return nil end
  return plain(i.hyperlink) or num(i.itemID), num(i.stackCount) or 1, plain(i.isBound) == true, num(i.quality)
end
local function judged(link, count, bound)
  local key = tostring(link) .. ":" .. count .. (bound and "b" or "")
  local v = cache[key]
  if not v then
    v = { W.verdict(link, count, bound) }
    if v[2] == "loading" then return nil end
    cache[key] = v
  end
  return v[1], v[2], v[3]
end
local function setTag(b, tag)
  local t = tags[b]
  if not tag then if t then t:Hide() end return end
  if not t then
    -- a plain frame that takes no clicks: the button stays Blizzard's own
    t = CreateFrame("Frame", nil, b)
    t:SetSize(30, 12)
    t:SetPoint("TOPLEFT", b, "TOPLEFT", 1, -1)
    if t.EnableMouse then t:EnableMouse(false) end
    t.back = t:CreateTexture(nil, "BACKGROUND")
    t.back:SetAllPoints()
    t.back:SetColorTexture(0, 0, 0, 0.75)
    t.text = t:CreateFontString(nil, "OVERLAY")
    t.text:SetFont("Fonts\\FRIZQT__.TTF", 10, "OUTLINE")
    t.text:SetPoint("CENTER")
    tags[b] = t
  end
  if t.tag ~= tag then
    t.tag = tag
    t.text:SetText(tag)
    t.text:SetTextColor(unpack(COLOR[tag]))
    t:SetSize(tag == "SELL" and 28 or 18, 12)
  end
  t:Show()
end

local shop = { open = false, stepping = false }
W.shop = shop
--- Looks at the open bags once: the tags, and at a vendor where the controller pointer may go.
function W.look()
  if not ns.eachBagButton then return end
  local want = on("tags")
  local items, picks, frames, n, seen = {}, {}, {}, 0, {}
  ns.eachBagButton(function(b, bag, slot, f)
    n = n + 1
    items[b], frames[f], seen[b] = true, true, true
    local link, count, bound = slotItem(bag, slot)
    local tag
    if link then tag = judged(link, count, bound) end
    setTag(b, want and tag or nil)
    if tag == "SELL" then picks[#picks + 1] = { b = b, at = n } end
  end)
  for b, t in pairs(tags) do if not seen[b] then t:Hide() end end
  local step = shop.open and want and on("step") and #picks > 0 and ns.steps ~= nil
  if step then shop.stepping = true; ns.steps.go(items, picks, frames)
  elseif shop.stepping then shop.stepping = false; ns.steps.stop() end
end

-- ---------- grey items at a vendor ----------
local function greys()
  local n, worth, keeps = 0, 0, false
  if not (C_Container and C_Container.GetContainerNumSlots) then return 0, 0, false end
  for bag = 0, 5 do
    for slot = 1, num(ask(C_Container.GetContainerNumSlots, bag)) or 0 do
      local link, count, _, quality = slotItem(bag, slot)
      if link and quality == 0 then
        local i = W.info(link)
        if kept()[idOf(link)] then keeps = true
        elseif i and i.vendor > 0 then n = n + 1; worth = worth + i.vendor * count end
      end
    end
  end
  return n, worth, keeps -- keeps: there's a grey you said to keep, which sell-all-junk would take too
end
W.greys = greys
--- WoW refused a call of ours (WarlockSixty.lua hears of it): if it was one of these, never try it again.
function W.blocked(func)
  if func:find("SellAllJunk", 1, true) then opt().junkBlocked = ns.VERSION; note("junk", "WoW blocked selling greys")
  elseif func:find("PickupMerchantItem", 1, true) or func:find("PickupContainerItem", 1, true) then
    opt().sellBlocked = ns.VERSION
    shop.queue = nil
    note("sold", "WoW blocked selling items")
  end
end

-- One at a time: the item goes onto the cursor and is dropped on the vendor, as you would with a mouse
-- (PickupMerchantItem(0) sells what the cursor holds). Each one is looked at again right before, and has to
-- be gone after, else it stops: nothing is ever left on the cursor.
local MOST = 10 -- tagged items a visit: the vendor's buyback holds 12
local function canDrop()
  return opt().sellBlocked ~= ns.VERSION and C_Container and C_Container.PickupContainerItem and PickupMerchantItem and CursorHasItem and ClearCursor and true or false
end
local function isQuest(bag, slot)
  local q = ask(C_Container.GetContainerItemQuestInfo, bag, slot)
  return type(q) == "table" and (plain(q.isQuestItem) == true or plain(q.questID) ~= nil)
end
-- A tag may be wrong, a sale shouldn't be: gear that has a use the stats don't show stays in your bags.
-- The stats WoW hands out may leave out effects ("Equip:", "Chance on hit:"), so the tooltip is read as well. One
-- that can't be read counts as special: when in doubt, nothing is sold.
local MARKS = { { "ITEM_SPELL_TRIGGER_ONUSE", "Use:" }, { "ITEM_SPELL_TRIGGER_ONEQUIP", "Equip:" }, { "ITEM_SPELL_TRIGGER_ONPROC", "Chance on hit:" },
  { "ITEM_STARTS_QUEST", "This Item Begins a Quest" }, { "ITEM_BIND_QUEST", "Quest Item" }, { "ITEM_UNIQUE", "Unique" } }
local function tooltipSays(bag, slot)
  local tip = C_TooltipInfo and C_TooltipInfo.GetBagItem and ask(C_TooltipInfo.GetBagItem, bag, slot)
  if type(tip) ~= "table" or type(tip.lines) ~= "table" or #tip.lines < 2 then return true end
  for _, l in ipairs(tip.lines) do
    local kind, text = num(l.type), plain(l.leftText)
    if l.leftText ~= nil and type(text) ~= "string" then return true end
    if kind and kind >= 44 and kind <= 46 then return true end -- ItemSpellTriggerOnUse, OnEquip, OnProc
    for _, m in ipairs(MARKS) do
      local word = type(_G[m[1]]) == "string" and _G[m[1]] or m[2]
      if text and (text:find(word, 1, true) or text:find(m[2], 1, true)) then return true end
    end
    if text and text:find("%(%d+/%d+%)") then return true end -- part of an armour set: "Name (1/5)"
  end
  return false
end
local function special(bag, slot, link)
  if (tonumber(link:match("item:%d+:(%d+)")) or 0) > 0 then return true end -- enchanted
  if tooltipSays(bag, slot) then return true end
  if C_Container.GetContainerItemEquipmentSetInfo and ask(C_Container.GetContainerItemEquipmentSetInfo, bag, slot) then return true end -- in a saved set
  local spell = (C_Item and C_Item.GetItemSpell) or GetItemSpell
  if spell and ask(spell, link) then return true end -- "Use: ..."
  for k in pairs(statsOf(link) or {}) do if k:find("RESISTANCE[1-6]") then return true end end -- (0 is armour)
  return false
end
W.special = special
-- What would be sold: greys (when WoW's own way is out) and the SELL ones. Blue or better is left to you.
local function toSell(greysToo)
  local list, tagged = {}, 0
  for bag = 0, 5 do
    for slot = 1, num(ask(C_Container.GetContainerNumSlots, bag)) or 0 do
      local link, count, bound, quality = slotItem(bag, slot)
      if type(link) == "string" and quality and quality <= 2 and not isQuest(bag, slot) then
        local i = W.info(link)
        local grey = quality == 0
        local yes = i and i.vendor > 0 and (grey and greysToo and not kept()[idOf(link)] or not grey and on("sell") and tagged < MOST and judged(link, count, bound) == "SELL" and not W.special(bag, slot, link))
        if yes then
          if not grey then tagged = tagged + 1 end
          list[#list + 1] = { bag = bag, slot = slot, link = link, name = i.name, worth = i.vendor * count, grey = grey }
        end
      end
    end
  end
  -- greys first: the vendor's buyback drops the oldest
  local sorted = {}
  for _, e in ipairs(list) do if e.grey then sorted[#sorted + 1] = e end end
  for _, e in ipairs(list) do if not e.grey then sorted[#sorted + 1] = e end end
  return sorted
end
W.toSell = toSell
local function finish(q, why)
  shop.queue = nil
  if q.sold > 0 then shop.fails = 0 elseif q.stuck then shop.fails = (shop.fails or 0) + 1 end
  if q.sold > 0 then
    local names = {}
    for i, n in ipairs(q.names) do if i <= 6 then names[i] = n end end
    local more = #q.names - #names
    local what = table.concat(names, ", ") .. (more > 0 and " and " .. more .. " more" or "")
    if q.greys > 0 then what = q.greys .. " grey item" .. (q.greys == 1 and "" or "s") .. (what ~= "" and ", " .. what or "") end
    say(("Sold %s for %s."):format(what, ns.fmtCopper(q.worth)) .. (#q.names > 0 and " Changed your mind? Buy it back here, then point at it and use /w60 keep." or ""))
  end
  note("sold", ("%d of %d, %s%s"):format(q.sold, #q.list, ns.fmtCopper(q.worth), why and "; stopped: " .. why or "") .. (q.stuck and "; didn't sell: " .. q.stuck or ""))
end
local function sellNext()
  local q = shop.queue
  if not q then return end
  q.at = q.at + 1
  local e = q.list[q.at]
  if not e then return finish(q) end
  if not shop.open then return finish(q, "the vendor's window closed") end
  if ask(InCombatLockdown) then return finish(q, "a fight started") end
  if ask(CursorHasItem) or (GetCursorInfo and ask(GetCursorInfo)) then return finish(q, "you were holding something") end
  if slotItem(e.bag, e.slot) ~= e.link then return sellNext() end -- moved or sold already
  local ok, err = pcall(C_Container.PickupContainerItem, e.bag, e.slot)
  if ok and ask(CursorHasItem) then ok, err = pcall(PickupMerchantItem, 0) end
  if ok and SellCursorItem and ask(CursorHasItem) then ok, err = pcall(SellCursorItem) end
  if ask(CursorHasItem) then pcall(ClearCursor) end
  if not ok then return finish(q, "error: " .. tostring(err):sub(1, 100)) end
  local function gone(tries)
    if shop.queue ~= q then return end
    if slotItem(e.bag, e.slot) ~= e.link then
      q.sold, q.worth = q.sold + 1, q.worth + e.worth
      if e.grey then q.greys = q.greys + 1 else q.names[#q.names + 1] = e.name end
      return sellNext()
    end
    if tries < 6 then return later(0.25, function() gone(tries + 1) end) end
    q.stuck, q.missed = e.name, (q.missed or 0) + 1
    if q.missed >= 2 then return finish(q, "two didn't go") end
    sellNext()
  end
  later(0.2, function() gone(1) end)
end
--- Sells what's tagged SELL (and greys, when greysToo). Two failed visits and it stops trying until you log in again.
function W.sellTagged(greysToo)
  if shop.queue or not shop.open or not canDrop() or (shop.fails or 0) >= 2 then return end
  local list = toSell(greysToo)
  if #list == 0 then return end
  shop.queue = { list = list, at = 0, sold = 0, worth = 0, greys = 0, names = {} }
  sellNext()
end

--- At a vendor: greys through WoW's own sell-all-junk, then the tagged ones.
function W.sellGreys()
  local M = C_MerchantFrame
  local n, worth, keeps = greys()
  local own = not keeps and M and M.SellAllJunkItems and opt().junkBlocked ~= ns.VERSION and shop.tries ~= 2
    and not (M.IsSellAllJunkEnabled and ask(M.IsSellAllJunkEnabled) == false)
  if not on("junk") or n == 0 then return W.sellTagged(false) end
  if not own then
    if not shop.tries and opt().junkBlocked ~= ns.VERSION then note("junk", keeps and "one by one, as you keep a grey" or "this WoW has no sell-all-junk: one by one") end
    return W.sellTagged(true)
  end
  local ok, err = pcall(M.SellAllJunkItems)
  if not ok then note("junk", "error: " .. tostring(err):sub(1, 120)); shop.tries = 2; return W.sellTagged(true) end
  local function check(again)
    local left, rest = greys()
    if left == 0 then
      shop.tries = 0
      say(("Sold %d grey item%s for %s."):format(n, n == 1 and "" or "s", ns.fmtCopper(worth)))
      note("junk", ("sold %d for %s"):format(n, ns.fmtCopper(worth)))
      W.sellTagged(false)
    elseif not shop.open then return
    elseif not again then later(2.5, function() check(true) end)
    else
      shop.tries = (shop.tries or 0) + 1
      note("junk", ("tried %d, %d left (worth %s)"):format(n, left, ns.fmtCopper(rest)))
      W.sellTagged(true)
    end
  end
  later(1, check)
end

-- ---------- Need or Greed ----------
local rolls = {}
W.rolls = rolls
--- The advice for a roll: { word ("NEED", "GREED" or "PASS"), first line, second line }.
function W.advice(link, canNeed, canGreed, canDE, bop)
  local info = W.info(link)
  if not info then return nil end
  local cmp = W.compare(link, info)
  local a, first = "GREED", nil
  if cmp and not cmp.usable then first = cmp.why:gsub("^%l", string.upper)
  elseif cmp and cmp.better then
    a = canNeed and "NEED" or "GREED"
    first = (cmp.empty and "You have nothing in that slot" or "Looks better than your " .. tostring(cmp.worn)) .. (cmp.later and (" (from level " .. cmp.later .. ")") or "")
  elseif cmp and cmp.better == false then first = "Not better than your " .. tostring(cmp.worn)
  elseif cmp and cmp.unsure then first = "Can't compare it: " .. cmp.unsure
  elseif info.slot == "INVTYPE_TRINKET" then first = "A trinket: read what it does"
  elseif isMat(idOf(link)) then first = "Your crafts use it"
  else first = "Not something you'd wear" end
  if cmp and cmp.diff and cmp.diff ~= "" then first = first .. ": " .. cmp.diff end
  local parts = {}
  local ah = not bop and W.ahPrice(link)
  if ah then parts[#parts + 1] = "AH " .. ns.fmtCopper(math.floor(ah * AH_KEEP)) end
  local de, into, can = W.disenchant(info)
  if de and (can or canDE) then parts[#parts + 1] = ("disenchants into ~%s (%s)"):format(ns.fmtCopper(de), into) end
  if info.vendor > 0 then parts[#parts + 1] = "vendor " .. ns.fmtCopper(info.vendor) end
  if a == "GREED" and not canGreed then a = "PASS" end
  return { word = a, first = first, second = #parts > 0 and table.concat(parts, " · ") or "No price known", name = info.name }
end

-- The popup for this roll: Blizzard's, when it can be found.
local function popup(rollID)
  for i = 1, 8 do
    local f = _G["GroupLootFrame" .. i]
    if type(f) == "table" and plain(f.rollID) == rollID and f.IsShown and f:IsShown() then return f, i end
  end
end
local pool = {}
local function card()
  for _, c in ipairs(pool) do if not c.roll then return c end end
  local c = CreateFrame("Frame", nil, UIParent)
  c:SetSize(300, 52)
  c:SetFrameStrata("HIGH")
  if c.EnableMouse then c:EnableMouse(false) end
  c.back = c:CreateTexture(nil, "BACKGROUND")
  c.back:SetAllPoints()
  c.back:SetColorTexture(0.06, 0.04, 0.10, 0.9)
  c.word = c:CreateFontString(nil, "ARTWORK", "GameFontNormalLarge")
  c.word:SetPoint("TOPLEFT", 8, -6)
  c.first = c:CreateFontString(nil, "ARTWORK", "GameFontHighlightSmall")
  c.first:SetPoint("TOPLEFT", 74, -6)
  c.first:SetWidth(220)
  c.first:SetJustifyH("LEFT")
  c.second = c:CreateFontString(nil, "ARTWORK", "GameFontDisableSmall")
  c.second:SetPoint("BOTTOMLEFT", 8, 5)
  c.second:SetWidth(286)
  c.second:SetJustifyH("LEFT")
  pool[#pool + 1] = c
  return c
end
local WORD = { NEED = { 0.3, 1, 0.3 }, GREED = { 1, 0.82, 0.2 }, PASS = { 0.7, 0.7, 0.7 } }
function W.endRoll(rollID)
  local c = rolls[rollID]
  if not c then return end
  rolls[rollID], c.roll = nil, nil
  c:Hide()
end
function W.startRoll(rollID, ms, tries)
  rollID = num(rollID)
  if not rollID or rolls[rollID] or not on("roll") then return end
  local link = ask(GetLootRollItemLink, rollID)
  local r = { pcall(GetLootRollItemInfo or error, rollID) }
  local function yes(v) v = plain(v); return v == true or v == 1 end
  local a = link and r[1] and W.advice(link, yes(r[7]), yes(r[8]), yes(r[9]), yes(r[6]))
  if not a then -- the item's data can take a moment
    if (tries or 0) < 5 then later(0.4, function() W.startRoll(rollID, ms, (tries or 0) + 1) end)
    else note("roll", link and "the item never loaded" or "WoW doesn't say what's being rolled for") end
    return
  end
  local c = card()
  rolls[rollID], c.roll = c, rollID
  c.word:SetText(a.word)
  c.word:SetTextColor(unpack(WORD[a.word]))
  c.first:SetText(a.first)
  c.second:SetText(a.second)
  local f, i = popup(rollID)
  c:ClearAllPoints()
  if f then c:SetPoint("LEFT", f, "RIGHT", 8, 0)
  else
    local n = 0
    for _ in pairs(rolls) do n = n + 1 end
    c:SetPoint("RIGHT", UIParent, "RIGHT", -40, 120 - (n - 1) * 58)
  end
  c:Show()
  note("roll", ("%s: %s (%s; %s) %s"):format(a.name, a.word, a.first, a.second, f and "beside GroupLootFrame" .. i or "popup not found"))
  local left = num(ms) or 60000
  later((left > 1000 and left / 1000 or left) + 1, function() if rolls[rollID] == c then W.endRoll(rollID) end end)
end

-- ---------- keep this one ----------
--- The item whose tooltip is up is never tagged again on this character, or is again.
function W.keepPointed()
  local link
  if TooltipUtil and TooltipUtil.GetDisplayedItem then
    local ok, _, l = pcall(TooltipUtil.GetDisplayedItem, GameTooltip)
    link = ok and plain(l) or nil
  end
  if not link and GameTooltip and GameTooltip.GetItem then
    local ok, _, l = pcall(GameTooltip.GetItem, GameTooltip)
    link = ok and plain(l) or nil
  end
  local id, me = type(link) == "string" and idOf(link), ns.live and ns.live()
  if not id or type(me) ~= "table" then say("Point at an item in your bags first, so its tooltip shows."); return end
  if type(me.keep) ~= "table" then me.keep = {} end
  me.keep[id] = not me.keep[id] or nil
  say((me.keep[id] and "Keeping %s: no tag on it any more." or "%s can be tagged again."):format((W.info(link) or {}).name or "that item"))
  forget()
end
function JBKeep_This() W.keepPointed() end
BINDING_NAME_JBKEEP = "Keep the item I'm pointing at (or stop)"

-- ---------- events ----------
local ev = CreateFrame("Frame")
for _, e in ipairs({ "START_LOOT_ROLL", "CANCEL_LOOT_ROLL", "MERCHANT_SHOW", "MERCHANT_CLOSED", "BAG_UPDATE_DELAYED", "PLAYER_EQUIPMENT_CHANGED", "PLAYER_LEVEL_UP", "PLAYER_REGEN_DISABLED" }) do
  pcall(ev.RegisterEvent, ev, e)
end
ev:SetScript("OnEvent", function(_, e, a, b)
  local ok, err = pcall(function()
    if e == "START_LOOT_ROLL" then later(0.1, function() W.startRoll(a, b) end)
    elseif e == "CANCEL_LOOT_ROLL" then W.endRoll(num(a))
    elseif e == "MERCHANT_SHOW" then shop.open = true; later(0.3, W.sellGreys)
    elseif e == "MERCHANT_CLOSED" then
      shop.open = false
      if shop.stepping then shop.stepping = false; ns.steps.stop() end
    elseif e == "PLAYER_REGEN_DISABLED" then shop.stepping = false -- (Shopping.lua takes the marks off as a fight starts)
    else forget() end
  end)
  if not ok and ns.noteError then ns.noteError("Worth " .. tostring(e), err) end
end)
-- The bags are looked at twice a second; with none open that's a glance at a few frames.
local since, dead = 0, false
ev:SetScript("OnUpdate", function(_, dt)
  since = since + (num(dt) or 0)
  if since < 0.5 or dead then return end
  since = 0
  local ok, err = pcall(W.look)
  if not ok then dead = true; if ns.noteError then ns.noteError("Bag tags", err) end end
end)
W.frame = ev
