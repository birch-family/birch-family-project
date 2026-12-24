-- Reads one line of chat and says whether somebody needs a portal or is selling one, which cities it's
-- about, where they're standing and for how much. No WoW calls in here, so tests/ can run it by itself.
--
--   ns.parse("LF port to uc from org, paying 1g", { class = "WARRIOR" })
--     -> { kind = "need", dests = { uc = true }, from = "org", copper = 10000 }
--   nil when the line isn't about a portal between Orgrimmar, Undercity and Thunder Bluff.

local _, ns = ...
ns = ns or {}

ns.CITIES = { "org", "uc", "tb" }
ns.CITY = {
  org = { name = "Orgrimmar", short = "Org", spell = 11417 },
  uc = { name = "Undercity", short = "UC", spell = 11418 },
  tb = { name = "Thunder Bluff", short = "TB", spell = 11420 },
}

local function set(s)
  local t = {}
  for w in s:gmatch("%S+") do t[w] = true end
  return t
end

-- Spellings seen in chat. Two-word names are joined to one word before this is used.
local CITY_WORDS = {}
for id, words in pairs({
  org = "org orgrimmar orgrimar orgrimmer orgimmar orgrimma ogrimmar ogrimar orggrimmar orgri orgr og",
  uc = "uc undercity undercitty undercty undecity udercity",
  tb = "tb thunderbluff thunderbluffs thunderbuff thunderbluf tbluff tbuff",
}) do for w in pairs(set(words)) do CITY_WORDS[w] = id end end

-- Places these portals don't go. A line only about these isn't for us.
-- Misspellings nobody listed: "orgrimmmar", "undrecity". Letters added, dropped, changed or swapped, one
-- of them (two in a long word; "undercut" is a word of its own and stays one).
local function apart(a, b)
  local d = {}
  for i = 0, #a do d[i] = { [0] = i } end
  for j = 0, #b do d[0][j] = j end
  for i = 1, #a do
    for j = 1, #b do
      local x, y = a:byte(i), b:byte(j)
      local best = math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (x == y and 0 or 1))
      if i > 1 and j > 1 and x == b:byte(j - 1) and a:byte(i - 1) == y then best = math.min(best, d[i - 2][j - 2] + 1) end
      d[i][j] = best
    end
  end
  return d[#a][#b]
end
local FULL = { org = "orgrimmar", uc = "undercity", tb = "thunderbluff" }
local function cityOf(w)
  if CITY_WORDS[w] or #w < 7 or not w:match("^[out]%a+$") then return CITY_WORDS[w] end
  for id, full in pairs(FULL) do
    if math.abs(#w - #full) <= 2 and apart(w, full) <= (#w >= 9 and 2 or 1) then return id end
  end
end

-- "if" is Ironforge only where a city would be: see cities().
local ELSEWHERE = set("sw stormwind ironforge darn darnassus dal dala dalaran shatt shattrath silvermoon exodar theramore stonard")

local PORT = set("port ports portal portals portla portls protal protals potal potals teleport teleports tele teles porting ported")
-- Nothing else is meant by these. "port" alone can be ("port 1g?"), so it needs more to go on.
local FILLER = set("the a an my any me us to mage mages please pls plz city or and")
local ANYWHERE = set("anywhere any all every everywhere cities capitals major main big horde")
-- A ride by another name. Only with a city they want to go to.
local RIDE = set("lift taxi ride mage mages")
-- A line without a portal word in it isn't about one if it has any of these.
local OTHER = set("zep zepp zeppelin zeppelins zepps boat run runs running boost boosts flight fly how walk guild raid group summon summons food water enchant enchants")

-- "org bank": a city with one of these after it is where they're standing.
local SPOT = set("bank ah auction mailbox mail gate gates inn zep zepp zeppelin")

-- Words that settle it by themselves.
local STRONG = { wts = "sell", selling = "sell", sell = "sell", sells = "sell", offering = "sell", wtb = "need", buying = "need", buy = "need", lf = "need", iso = "need" }
local ASKING = set("anyone any1 anybody someone somebody who any")
-- "Don't need a port anymore", "got a port, ty": not looking (any longer).
local NOT = set("no not dont got had nvm nevermind cant wont")
-- Words that only lean one way. The sender's class breaks a tie (see decide).
local LEAN = {
  sell = set("pst available tips free cheap cheapest open opening donation donations services service sale customers fast instant wm"),
  need = set("need needs needed anyone any1 anybody someone somebody can could want wanna pls plz please help tipping paying"),
}

local function plain(text)
  text = text:gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|cn[^:]*:", ""):gsub("|r", "")
  text = text:gsub("|H.-|h(.-)|h", "%1"):gsub("|T.-|t", " "):gsub("|A.-|a", " "):gsub("{.-}", " ")
  return text:lower()
end

local function words(text)
  local s = " " .. text .. " "
  s = s:gsub("w/me", " pst "):gsub("/w", " pst "):gsub("[%-=]+>+", " > "):gsub(">+", " > ")
  s = s:gsub("p0rt", "port"):gsub("(wt[bs])port", "%1 port"):gsub("lfport", "lf port")
  -- "p o r t a l s"
  s = s:gsub("%f[%w]%a %a %a %a[%a ]*%f[%W]", function(run)
    local letters = run:match("^(%a %a %a %a[ %a]-)%s*$")
    if not letters then return nil end
    local joined, rest = "", nil
    for w in letters:gmatch("%a+") do
      if #w == 1 and not rest then joined = joined .. w else rest = (rest or "") .. " " .. w end
    end
    return joined .. (rest or "") .. " "
  end)
  s = s:gsub("(%a)%-(%a)", "%1 ~ %2") -- "org-uc": a route or a list, see cities()
  s = s:gsub("thunder%s+(b%a+)", "thunder%1"):gsub("under%s+city", "undercity")
  s = s:gsub("looking%s+for", "lf"):gsub("looking%s+to%s+buy", "wtb"):gsub("looking%s+to%s+sell", "wts")
  s = s:gsub("want%s+to%s+buy", "wtb"):gsub("want%s+to%s+sell", "wts"):gsub("whisper%s+me", "pst"):gsub("msg%s+me", "pst")
  s = s:gsub("n't", "nt")
  s = s:gsub("%?", " ? "):gsub("@", " at "):gsub("[^%w%?>~%s%.]", " "):gsub("%.%s", " "):gsub("%.$", " ")
  local out = {}
  for w in s:gmatch("%S+") do out[#out + 1] = w end
  return out
end

-- "2g", "1g50s", "1.5g", "50s", "2 gold". Nil when there's none, or it can't be a portal's price.
local function price(list, from, to)
  local copper
  for i = from, to do
    local w, after = list[i], list[i + 1] or ""
    local g, s = w:match("^(%d+)g(%d+)s?$")
    if not g then g = w:match("^(%d*%.?%d+)g$") or w:match("^(%d+)gold$") or ((after == "g" or after == "gold") and w:match("^%d*%.?%d+$")) end
    if g then
      copper = tonumber(g) * 10000 + (tonumber(s) or 0) * 100
      local more = i < to and after:match("^(%d+)s$")
      if more then copper = copper + tonumber(more) * 100 end
    else
      s = w:match("^(%d+)s$") or ((after == "silver") and w:match("^%d+$"))
      if s then copper = tonumber(s) * 100 end
    end
    if copper then break end
  end
  if copper and copper > 0 and copper <= 100 * 10000 then return math.floor(copper + 0.5) end
end

-- Where in the line the portal is, and how plainly it's said: 1 a portal word; 2 a ride ("LF mage to uc");
-- 3 only a route ("WTB org > uc 1g") or where they are and where to ("in org, need uc").
local function find(list)
  for i, w in ipairs(list) do
    local before, after = list[i - 1] or "", list[i + 1] or ""
    local thing = after:match("^stones?$") or before == "dark" or (before == "of" and (list[i - 2] or ""):match("^runes?$"))
    if PORT[w] and not thing then return i, 1 end
  end
  local ride, taxi, to, route, placed
  for i, w in ipairs(list) do
    if OTHER[w] or PORT[w] then return nil end
    if RIDE[w] then ride = ride or i end
    if w == "taxi" then taxi = true end
    if cityOf(w) then
      local before = list[i - 1]
      if before == "to" or before == ">" then
        to = true
        if cityOf(list[i - 2] or "") then route = route or i - 2 end
      elseif placed and (before == "need" or before == "wtb") then return i, 3 end
      to = to or taxi
      if SPOT[list[i + 1] or ""] or before == "in" or before == "at" or before == "from" then placed = true end
    end
  end
  if ride and to then return ride, 2 end
  if route then
    for i, w in ipairs(list) do
      if w == "?" or STRONG[w] or LEAN.need[w] or price(list, i, i) then return route, 3 end
    end
  end
end

-- The part of the line the portal is in, and the strong word it starts with: "WTB runecloth 5g WTS
-- port uc 1g" is somebody selling a portal for 1g.
local function clause(list)
  local at, tier = find(list)
  if not at then return nil end
  local first, last, strong = 1, #list, nil
  for i = 1, #list do
    local kind = STRONG[list[i]]
    if kind and i < at then first, strong = i, kind
    elseif kind and i > at then
      if strong then last = i - 1; break end
      strong = kind -- "Portals! WTS uc and tb": the word comes after
    end
  end
  -- "anyone selling a port?", "who is selling portals": somebody looking for a seller.
  if strong == "sell" then
    for i = math.max(1, first - 3), first - 1 do
      if ASKING[list[i]] then strong = "need" end
    end
  end
  -- "LF customers", "LF people who need a port": a mage touting.
  if strong == "need" then
    for i = first, math.min(first + 3, last) do
      if list[i]:match("^customers?$") or list[i]:match("^buyers?$") or list[i] == "people" or list[i] == "anyone" then strong = "sell" end
    end
  end
  return at, first, last, strong, tier
end

-- Which cities are where they're going and which is where they are.
local function cities(list, first, last, asking)
  local dests, order, from, away, role, bare = {}, {}, nil, false, nil, nil
  for i = first, last do
    local w = list[i]
    local id = cityOf(w)
    if w == "~" then w = asking and cityOf(list[i - 1] or "") and cityOf(list[i + 1] or "") and ">" or "~" end
    if w == "from" or w == "in" or w == "at" or w == "near" then role = "from"
    elseif w == "to" or w == ">" then
      -- "org to uc", "org > uc": the city just before is where they are.
      if bare and bare.at == i - 1 and not from then
        from, dests[bare.id] = bare.id, nil
      end
      role = "to"
    elseif id then
      if (role == "from" or SPOT[list[i + 1] or ""]) and not from then from, role = id, "from"
      elseif id ~= from then
        dests[id] = true
        bare = role ~= "to" and { id = id, at = i } or nil
      end
      if role == "from" then role = nil end
    elseif ELSEWHERE[w] or (w == "if" and (i == last or PORT[list[i - 1] or ""] or role == "to")) then away = true
      if role == "from" then role = nil end
    elseif role == "to" and not FILLER[w] and not ANYWHERE[w] and not LEAN.need[w] and w:match("^%a%a%a+$") and next(dests) == nil then
      away = true -- "port to winterspring"
      role = nil
    elseif not FILLER[w] and w ~= "~" then role = nil end
  end
  if from then dests[from] = nil end
  for _, id in ipairs(ns.CITIES) do if dests[id] then order[#order + 1] = id end end
  return dests, order, from, away
end

local function decide(list, first, last, at, class, order)
  local lean = 0
  for i = first, last do
    if LEAN.sell[list[i]] then lean = lean + 1 elseif LEAN.need[list[i]] then lean = lean - 1 end
  end
  -- "Need a port? pst", asked right away and followed by an offer, is an advert.
  for i = at, math.min(at + 3, last) do
    if list[i] == "?" then
      for j = i + 1, last do if list[j] == "pst" or list[j] == "mage" then return "sell" end end
    end
  end
  if class then return class == "MAGE" and "sell" or "need" end
  if lean ~= 0 then return lean > 0 and "sell" or "need" end
  return (#order > 1 or list[at]:match("s$")) and "sell" or "need"
end

local HINTS = { "port", "tele", "prot", "pota", "p0rt", "p o r t", "org", "ogr", "og", "uc", "und", "tb", "thund" }
--- A quick look, before the real reading: most lines in Trade are about something else.
function ns.mayMatter(low)
  for _, h in ipairs(HINTS) do if low:find(h, 1, true) then return true end end
  return false
end

--- "20s", "1g", "1.5g", "1g 50s", "50 silver": what's typed as a tip, in copper. 0 for nothing typed: no tip
--- named. Nil when it can't be read, or it's more than MAX_TIP (a slip of the finger). A bare "20" is nil too:
--- silver or gold is too big a difference to guess at.
ns.MAX_TIP = 50 * 10000
function ns.readTip(text)
  text = (text or ""):lower():gsub("%s+", ""):gsub("gold", "g"):gsub("silver", "s"):gsub(",", ".")
  if text == "" then return 0 end
  local copper
  local g, sv = text:match("^(%d+)g(%d+)s?$")
  if g then copper = tonumber(g) * 10000 + tonumber(sv) * 100
  elseif text:match("^%d*%.?%d+g$") then copper = tonumber((text:gsub("g", ""))) * 10000
  elseif text:match("^%d+s$") then copper = tonumber((text:gsub("s", ""))) * 100 end
  copper = copper and math.floor(copper / 100 + 0.5) * 100
  return copper and copper <= ns.MAX_TIP and copper or nil
end

--- A line this addon wrote (B.post): no guessing needed. Nil for anything else.
function ns.readPost(text)
  local kind, rest = text:match("^WT([BS]) Portal %- (.+)$")
  if not kind then return nil end
  local out = { kind = kind == "S" and "sell" or "need", dests = {}, sure = true, app = true }
  for part in (rest .. " - "):gmatch("(.-) %- ") do
    local key, value = part:match("^(%a+): (.+)$")
    if key == "From" or key == "To" then
      for city in value:gmatch("[^,]+") do
        local id
        for c, info in pairs(ns.CITY) do if city:match("^%s*(.-)%s*$") == info.name then id = c end end
        if not id then return nil end
        if key == "From" then out.from = id else out.dests[id] = true end
      end
    elseif key == "Tip" then out.copper = ns.readTip(value) end
  end
  return next(out.dests) and out or nil
end

--- text: the chat line. who.class: the sender's class ("MAGE"), when the game says it.
function ns.parse(text, who)
  if type(text) ~= "string" or #text > 600 then return nil end
  local exact = ns.readPost(text)
  if exact then return exact end
  local low = plain(text)
  if not ns.mayMatter(low) then return nil end
  local list = words(low)
  local at, first, last, strong, tier = clause(list)
  if not at then return nil end
  if strong ~= "sell" then
    for i = math.max(first, at - 3), at - 1 do if NOT[list[i]] then return nil end end
  end
  local asking = strong == "need"
  if not strong then for i = first, last do if list[i] == "?" or LEAN.need[list[i]] then asking = true end end end
  local dests, order, from, away = cities(list, first, last, asking)
  if from == nil and first > 1 then
    -- "Mage in org! WTS portals", "@ org bank, wtb port uc": where they are came before the clause.
    local _, _, f = cities(list, 1, first - 1)
    if f and not (dests[f] and #order == 1) then
      from, dests[f] = f, nil
      for i = #order, 1, -1 do if order[i] == f then table.remove(order, i) end end
    end
  end
  if #order == 0 and away then return nil end
  local class = who and who.class
  local kind = strong or decide(list, first, last, at, class, order)
  local copper = price(list, first, last)
  if #order == 0 and not strong then
    -- No city at all: "can anyone port me?" counts, "nice port" doesn't.
    local asks = false
    for i = first, last do if LEAN.need[list[i]] or LEAN.sell[list[i]] then asks = true end end
    if not asks and not from and not copper then return nil end
  end
  local out = { kind = kind, dests = dests, from = from, copper = copper, any = #order == 0 or nil,
    -- Plain enough to act on by itself, without you looking first.
    sure = strong ~= nil or (#order > 0 and (tier == 1 or class ~= nil)) or nil }
  -- A mage can't open a portal to the city they're in, so an advert for two of the three is from the third.
  if kind == "sell" and not from and #order == 2 then
    for _, id in ipairs(ns.CITIES) do if not dests[id] then out.guess = id end end
  end
  return out
end

return ns
