-- What a play session brought: gold and experience an hour, the best drops, what killed you and which spots
-- paid best. Any character. It goes to the checklist page (your phone) with the next log out or /reload, as
-- diag.recap[character] = the last few sessions, newest first, and "This session" in the tools window says it in chat.
--
-- A spot is the part of a zone you're in (or a dungeon). Its worth is the coins and the items looted there, an
-- item counting as the vendor's price or, when Auctionator knows better, the Auction House's less 5%. Time
-- counts only while something happens: two minutes without a fight, loot or experience and it stops.
local _, ns = ...
local R = {}
ns.recap = R

local KEEP, DROPS, SPOTS, DEATHS = 5, 6, 5, 6
local IDLE, NEW_AFTER = 120, 900 -- seconds without anything happening; away this long is a new session
local STEP = 5
local ask = ns.tools and ns.tools.ask
local function num(v) return ns.plainNum(v) end
local function now() return GetServerTime() end

local s -- this session, saved as it goes
local spots = {} -- [name] = { n, s (seconds), g (copper), x (experience) }: all of them; the best go into s.spots
local money, xp, xpMax, active
local away = {} -- windows that move money without it being earned here: mail, auction, trade, bank

local function who()
  local name, realm = ask(UnitName, "player"), ask(GetRealmName)
  return type(name) == "string" and name .. " - " .. tostring(realm or "?") or nil
end
local function list()
  local d = ns.tools.diag()
  local me = who()
  if not d or not me then return nil end
  if type(d.recap) ~= "table" then d.recap = {} end
  if type(d.recap[me]) ~= "table" then d.recap[me] = {} end
  return d.recap[me]
end
local function spot()
  local inside = ask(IsInInstance)
  local zone = inside and ask(GetInstanceInfo) or ask(GetRealZoneText or function() end)
  local sub = not inside and ask(GetSubZoneText or function() end)
  local n = type(sub) == "string" and sub ~= "" and sub ~= zone and sub .. ", " .. tostring(zone) or zone
  n = type(n) == "string" and n ~= "" and n or "Somewhere"
  if not spots[n] then spots[n] = { n = n, s = 0, g = 0, x = 0 } end
  return spots[n]
end
-- The best few spots, by worth an hour (only those with five minutes in them), then by time.
local function best()
  local l = {}
  for _, p in pairs(spots) do if p.s >= 60 then l[#l + 1] = p end end
  local function rate(p) return p.s >= 300 and p.g / p.s or -1 end
  table.sort(l, function(a, b)
    if rate(a) ~= rate(b) then return rate(a) > rate(b) end
    if a.s ~= b.s then return a.s > b.s end
    return a.n < b.n
  end)
  local out = {}
  for i = 1, math.min(#l, SPOTS) do out[i] = { n = l[i].n, s = math.floor(l[i].s), g = l[i].g, x = l[i].x } end
  return out
end
local function save()
  if not s then return end
  s.e, s.l1, s.spots = now(), num(ask(UnitLevel, "player")) or s.l1, best()
end
R.save = save

--- Begins a session, or goes on with the last one after a /reload or a short break.
function R.begin()
  if s then return end
  local l = list()
  if not l then return end
  local last = l[1]
  if type(last) == "table" and now() - (last.e or 0) < NEW_AFTER then
    s = last
    for _, p in ipairs(s.spots or {}) do spots[p.n] = { n = p.n, s = p.s, g = p.g, x = p.x } end
  else
    -- one that held nothing isn't worth a place
    if type(last) == "table" and (last.a or 0) < 60 then table.remove(l, 1) end
    s = { b = now(), e = now(), a = 0, g = 0, v = 0, x = 0, l0 = num(ask(UnitLevel, "player")), drops = {}, dead = {}, spots = {} }
    table.insert(l, 1, s)
    while #l > KEEP do table.remove(l) end
  end
  money = num(ask(GetMoney))
  if money == 0 then money = nil end -- (not loaded yet, more likely than broke: wait for the next change)
  xp, xpMax = num(ask(UnitXP, "player")), num(ask(UnitXPMax, "player"))
end

local function onMoney()
  local m = num(ask(GetMoney))
  local was = money
  money = m
  if not s or not m or not was or m <= was or next(away) then return end
  local d = m - was
  if ns.worth and ns.worth.shop.open then s.v = s.v + d; return end -- sold to a vendor: counted when it was looted
  s.g, active = s.g + d, now()
  local p = spot()
  p.g = p.g + d
end
local function onXp()
  local x, most = num(ask(UnitXP, "player")), num(ask(UnitXPMax, "player"))
  local was, wasMost = xp, xpMax
  xp, xpMax = x, most
  if not s or not x or not was then return end
  local d = x - was
  if d < 0 or (wasMost and most and most ~= wasMost) then d = math.max(0, (wasMost or was) - was) + x end -- a new level
  if d <= 0 then return end
  s.x, active = s.x + d, now()
  local p = spot()
  p.x = p.x + d
end

-- "You receive loot: [Item]x3." in the client's own words. Two forms: one item, or several.
local MINE
local function patterns()
  if MINE then return MINE end
  MINE = {}
  for _, t in ipairs({ LOOT_ITEM_SELF_MULTIPLE or "You receive loot: %sx%d.", LOOT_ITEM_SELF or "You receive loot: %s." }) do
    MINE[#MINE + 1] = "^" .. t:gsub("([%(%)%.%[%]%*%+%-%?%^%$])", "%%%1"):gsub("%%s", "(.+)"):gsub("%%d", "(%%d+)") .. "$"
  end
  return MINE
end
function R.onLoot(msg)
  if type(msg) ~= "string" or (ns.isSecret and ns.isSecret(msg)) or not s then return end
  local link, n
  for _, p in ipairs(patterns()) do
    link, n = msg:match(p)
    if link then break end
  end
  local info = link and ns.worth and ns.worth.info(link:match("(|c.-|h|r)") or link)
  if not info then return end
  n = tonumber(n) or 1
  local ah = info.bind ~= 1 and ns.worth.ahPrice(link) or 0
  local each = math.max(info.vendor, math.floor(ah * 0.95))
  s.g, active = s.g + each * n, now()
  local p = spot()
  p.g = p.g + each * n
  if info.quality < 2 and each < 5000 then return end -- green, or worth 50 silver
  local found
  for _, d in ipairs(s.drops) do if d.n == info.name then d.c, d.g, found = (d.c or 1) + n, d.g + each * n, true end end
  if not found then s.drops[#s.drops + 1] = { n = info.name, q = info.quality, c = n, g = each * n } end
  table.sort(s.drops, function(a, b)
    if (a.q >= 3) ~= (b.q >= 3) then return a.q >= 3 end
    if a.g ~= b.g then return a.g > b.g end
    return a.n < b.n
  end)
  while #s.drops > DROPS do table.remove(s.drops) end
end
local function onDead()
  if not s then return end
  local foe = ask(UnitExists, "target") and ask(UnitCanAttack, "player", "target") and ask(UnitName, "target")
  s.deaths = (s.deaths or 0) + 1
  table.insert(s.dead, 1, { n = type(foe) == "string" and foe or "?", w = spot().n, t = now() })
  while #s.dead > DEATHS do table.remove(s.dead) end
end

local function time(sec)
  local m = math.floor(sec / 60 + 0.5)
  return m >= 60 and ("%dh %02dm"):format(math.floor(m / 60), m % 60) or m .. "m"
end
--- The session so far, as chat lines.
function R.lines()
  save()
  if not s or (s.a or 0) < 60 then return { "This session: not enough played yet to say anything." } end
  local h = s.a / 3600
  local out = { ("This session (%s played): %s earned, %s an hour"):format(time(s.a), ns.fmtCopper(s.g), ns.fmtCopper(s.g / h))
    .. (s.x > 0 and ("; %d experience, %d an hour"):format(s.x, s.x / h) or "") .. (s.deaths and ("; died %d time%s"):format(s.deaths, s.deaths == 1 and "" or "s") or "") .. "." }
  if s.drops[1] then
    local l = {}
    for i, d in ipairs(s.drops) do if i <= 3 then l[i] = d.n .. ((d.c or 1) > 1 and " x" .. d.c or "") end end
    out[#out + 1] = "Best drops: " .. table.concat(l, ", ") .. "."
  end
  local p = s.spots[1]
  if p and p.s >= 300 then out[#out + 1] = ("Best spot: %s, %s an hour."):format(p.n, ns.fmtCopper(p.g / p.s * 3600)) end
  out[#out + 1] = "The rest is on the checklist page after a /reload."
  return out
end
function R.say() for _, l in ipairs(R.lines()) do ns.say(l) end end
function R.session() return s end

--- Every few seconds: the time that counts, for the session and the spot you're in.
function R.tick(sec)
  if not s then return end
  if ask(InCombatLockdown) then active = now() end
  if not active or now() - active > IDLE then return end
  s.a = s.a + sec
  local p = spot()
  p.s = p.s + sec
end

local OPEN = { MAIL_SHOW = "mail", AUCTION_HOUSE_SHOW = "ah", TRADE_SHOW = "trade", BANKFRAME_OPENED = "bank" }
local SHUT = { MAIL_CLOSED = "mail", AUCTION_HOUSE_CLOSED = "ah", TRADE_CLOSED = "trade", BANKFRAME_CLOSED = "bank" }
local ev = CreateFrame("Frame")
for e in pairs(OPEN) do pcall(ev.RegisterEvent, ev, e) end
for e in pairs(SHUT) do pcall(ev.RegisterEvent, ev, e) end
for _, e in ipairs({ "PLAYER_ENTERING_WORLD", "PLAYER_MONEY", "PLAYER_XP_UPDATE", "CHAT_MSG_LOOT", "PLAYER_DEAD", "PLAYER_LOGOUT" }) do pcall(ev.RegisterEvent, ev, e) end
ev:SetScript("OnEvent", function(_, e, a)
  local ok, err = pcall(function()
    if OPEN[e] then away[OPEN[e]] = true
    elseif SHUT[e] then
      -- the money can come a moment after the window closes
      local k = SHUT[e]
      ns.tools.later(1, function() away[k] = nil; money = num(ask(GetMoney)) or money end)
    elseif e == "PLAYER_ENTERING_WORLD" then R.begin()
    elseif e == "PLAYER_MONEY" then onMoney()
    elseif e == "PLAYER_XP_UPDATE" then if a == nil or a == "player" then onXp() end
    elseif e == "CHAT_MSG_LOOT" then R.onLoot(a)
    elseif e == "PLAYER_DEAD" then onDead()
    elseif e == "PLAYER_LOGOUT" then save() end
  end)
  if not ok and ns.noteError then ns.noteError("Recap " .. tostring(e), err) end
end)
local since = 0
ev:SetScript("OnUpdate", function(_, dt)
  since = since + (tonumber(dt) or 0)
  if since < STEP then return end
  local sec = math.min(since, 60)
  since = 0
  local ok, err = pcall(R.tick, sec)
  if not ok then ev:SetScript("OnUpdate", nil); if ns.noteError then ns.noteError("Recap", err) end end
end)
