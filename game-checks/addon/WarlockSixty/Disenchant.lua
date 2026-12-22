-- Craft, disenchant, sell: which leatherworking crafts are worth more as shards than they cost to make.
--
-- After an Auctionator Full Scan, every armour or weapon recipe the character knows is priced for BATCH
-- crafts: what the materials cost (Auction House or vendor, whichever is cheaper), what disenchanting them
-- gives on average, and what that sells for after the AH's 5% cut. The recipes and their materials come
-- from the game (WarlockSixty.lua reads them when the Leatherworking window opens), so nothing is typed in
-- here that a patch could change, except what an item disenchants into:
--   * SHARD_OF: the blue crafts JB picked from a Reddit guide, with the shard its author got.
--   * ARMOR / WEAPON / BLUE: every other green or blue, by item level: the Warcraft Wiki's disenchanting
--     tables (written for Classic, not Forever). Amounts are taken as evenly spread.
local _, ns = ...
local D = {}
ns.de = D

D.BATCH = 10
local MAX_PICKS, MAX_LEARN = 10, 5
local AH_KEEP = 0.95

local SMALL_GLIMMERING, LARGE_GLIMMERING, SMALL_GLOWING, LARGE_GLOWING = 10978, 11084, 11138, 11139
local SMALL_RADIANT, LARGE_RADIANT, SMALL_BRILLIANT, LARGE_BRILLIANT, NEXUS = 11177, 11178, 14343, 14344, 20725
D.NAMES = {
  [10978] = "Small Glimmering Shard", [11084] = "Large Glimmering Shard", [11138] = "Small Glowing Shard", [11139] = "Large Glowing Shard",
  [11177] = "Small Radiant Shard", [11178] = "Large Radiant Shard", [14343] = "Small Brilliant Shard", [14344] = "Large Brilliant Shard",
  [20725] = "Nexus Crystal", [10940] = "Strange Dust", [11083] = "Soul Dust", [11137] = "Vision Dust", [11176] = "Dream Dust", [16204] = "Illusion Dust",
  [10938] = "Lesser Magic Essence", [10939] = "Greater Magic Essence", [10998] = "Lesser Astral Essence", [11082] = "Greater Astral Essence",
  [11134] = "Lesser Mystic Essence", [11135] = "Greater Mystic Essence", [11174] = "Lesser Nether Essence", [11175] = "Greater Nether Essence",
  [16202] = "Lesser Eternal Essence", [16203] = "Greater Eternal Essence",
}

-- The guide's list. A final s doesn't count, so "Shoulder" also finds "Shoulders".
local function key(name) return (tostring(name):lower():gsub("\226\128\153", "'"):gsub("s$", "")) end
local LIST = {
  [SMALL_RADIANT] = { "Mender's Leather Shoes", "Mender's Mail Boots", "Prowler's Leather Shoes", "Skirmisher's Mail Boots", "Skulker's Leather Shoes",
    "Skycaller's Leather Shoes", "Skycaller's Mail Boots", "Stalker's Mail Boots", "Warden's Leather Shoes" },
  [LARGE_RADIANT] = { "Mender's Leather Shoulder", "Mender's Mail Shoulder", "Prowler's Leather Shoulder", "Skirmisher's Mail Shoulder", "Skulker's Leather Shoulder",
    "Skycaller's Leather Shoulder", "Skycaller's Mail Shoulder", "Stalker's Mail Shoulder", "Warden's Leather Shoulder" },
  [LARGE_GLIMMERING] = { "Brawler's Leather Helm", "Defender's Leather Helm", "Stormrider's Leather Helm", "Totemic Leather Helm", "Trapper's Leather Helm",
    "Wisdom's Leather Helm" },
}
local SHARD_OF, listed = {}, 0
for shard, names in pairs(LIST) do
  for _, n in ipairs(names) do SHARD_OF[key(n)] = shard; listed = listed + 1 end
end
D.LISTED = listed
--- The shard the guide's author gets from this craft, or nil when it isn't on that list.
function D.shardOf(name) return type(name) == "string" and SHARD_OF[key(name)] or nil end

-- Greens: { up to item level, dust, chance, from, to, essence, chance, from, to, shard, chance }
local ARMOR = {
  { 15, 10940, 0.80, 1, 2, 10938, 0.20, 1, 2 },
  { 20, 10940, 0.75, 2, 3, 10939, 0.20, 1, 2, SMALL_GLIMMERING, 0.05 },
  { 25, 10940, 0.75, 4, 6, 10998, 0.15, 1, 2, SMALL_GLIMMERING, 0.10 },
  { 30, 11083, 0.75, 1, 2, 11082, 0.20, 1, 2, LARGE_GLIMMERING, 0.05 },
  { 35, 11083, 0.75, 2, 5, 11134, 0.20, 1, 2, SMALL_GLOWING, 0.05 },
  { 40, 11137, 0.75, 1, 2, 11135, 0.20, 1, 2, LARGE_GLOWING, 0.05 },
  { 45, 11137, 0.75, 2, 5, 11174, 0.20, 1, 2, SMALL_RADIANT, 0.05 },
  { 50, 11176, 0.75, 1, 2, 11175, 0.20, 1, 2, LARGE_RADIANT, 0.05 },
  { 55, 11176, 0.75, 2, 5, 16202, 0.20, 1, 2, SMALL_BRILLIANT, 0.05 },
  { 60, 16204, 0.75, 1, 2, 16203, 0.20, 1, 2, LARGE_BRILLIANT, 0.05 },
  { 65, 16204, 0.75, 2, 5, 16203, 0.20, 2, 3, LARGE_BRILLIANT, 0.05 },
}
local WEAPON = {
  { 15, 10940, 0.20, 1, 2, 10938, 0.80, 1, 2 },
  { 20, 10940, 0.20, 2, 3, 10939, 0.75, 1, 2, SMALL_GLIMMERING, 0.05 },
  { 25, 10940, 0.15, 4, 6, 10998, 0.75, 1, 2, SMALL_GLIMMERING, 0.10 },
  { 30, 11083, 0.20, 1, 2, 11082, 0.75, 1, 2, LARGE_GLIMMERING, 0.05 },
  { 35, 11083, 0.20, 2, 5, 11134, 0.75, 1, 2, SMALL_GLOWING, 0.05 },
  { 40, 11137, 0.20, 1, 2, 11135, 0.75, 1, 2, LARGE_GLOWING, 0.05 },
  { 45, 11137, 0.20, 2, 5, 11174, 0.75, 1, 2, SMALL_RADIANT, 0.05 },
  { 50, 11176, 0.20, 1, 2, 11175, 0.75, 1, 2, LARGE_RADIANT, 0.05 },
  { 55, 11176, 0.22, 2, 5, 16202, 0.75, 1, 2, SMALL_BRILLIANT, 0.03 },
  { 60, 16204, 0.22, 1, 2, 16203, 0.75, 1, 2, LARGE_BRILLIANT, 0.03 },
  { 65, 16204, 0.22, 2, 5, 16203, 0.75, 2, 3, LARGE_BRILLIANT, 0.03 },
}
-- Blues: one shard, always (from item level 56 a Nexus Crystal instead, 1 in 200).
local BLUE = { { 25, SMALL_GLIMMERING }, { 30, LARGE_GLIMMERING }, { 35, SMALL_GLOWING }, { 40, LARGE_GLOWING }, { 45, SMALL_RADIANT },
  { 50, LARGE_RADIANT }, { 55, SMALL_BRILLIANT }, { 65, LARGE_BRILLIANT, NEXUS } }

--- What disenchanting one gives: a list of { id, p (chance), lo, hi (amount) }, or nil when it can't be told.
function D.outcomes(name, quality, ilvl, weapon)
  local shard = D.shardOf(name)
  if shard then return { { id = shard, p = 1, lo = 1, hi = 1 } } end
  if type(ilvl) ~= "number" or ilvl < 5 then return nil end
  if quality == 3 then
    for _, r in ipairs(BLUE) do
      if ilvl <= r[1] then
        if r[3] then return { { id = r[2], p = 0.995, lo = 1, hi = 1 }, { id = r[3], p = 0.005, lo = 1, hi = 1 } } end
        return { { id = r[2], p = 1, lo = 1, hi = 1 } }
      end
    end
  elseif quality == 2 then
    for _, r in ipairs(weapon and WEAPON or ARMOR) do
      if ilvl <= r[1] then
        local out = { { id = r[2], p = r[3], lo = r[4], hi = r[5] }, { id = r[6], p = r[7], lo = r[8], hi = r[9] } }
        if r[10] then out[3] = { id = r[10], p = r[11], lo = 1, hi = 1 } end
        return out
      end
    end
  end
end

--- What one disenchant is worth: the average and the spread (standard deviation), in copper before the
--- AH cut. nil when something that makes up a tenth or more of the results has no price; rarer ones
--- without a price count as nothing.
function D.value(outcomes, price)
  local mean, square = 0, 0
  for _, o in ipairs(outcomes) do
    local each = price(o.id)
    if not each and o.p >= 0.1 then return nil, nil, o.id end
    for n = o.lo, o.hi do
      local v, p = (each or 0) * n, o.p / (o.hi - o.lo + 1)
      mean, square = mean + p * v, square + p * v * v
    end
  end
  return mean, math.sqrt(math.max(0, square - mean * mean))
end

-- "~10 Large Radiant Shard" or "~26 Vision Dust, ~3 Lesser Nether Essence, ~0.5 Small Radiant Shard"
local function expected(outcomes, n)
  local parts = {}
  for _, o in ipairs(outcomes) do
    local c = o.p * (o.lo + o.hi) / 2 * n
    if c >= 0.1 then parts[#parts + 1] = (c >= 1 and "%d %s" or "%.1f %s"):format(c >= 1 and math.floor(c + 0.5) or c, D.NAMES[o.id]) end
  end
  local about = #outcomes > 1 and "~" or ""
  return about .. table.concat(parts, ", " .. about)
end

--- One recipe, priced for BATCH crafts. rec = { o = item, m = { { id, count }, ... } }. env: price(id) (the
--- cheapest way to buy one, and whether that's a vendor), sell(id), name(id), info(id) (quality, item
--- level, class), demand(id). Returns the pick, or nil and why: "info", "kind", "mats" or "shard".
function D.price(rec, env)
  local name = env.name(rec.o)
  local quality, ilvl, class = env.info(rec.o)
  if not name or (not quality and not D.shardOf(name)) then return nil, "info" end
  local out = D.outcomes(name, quality, ilvl, class == 2)
  if not out then return nil, "kind" end
  local each, spread = D.value(out, env.sell)
  if not each then return nil, "shard" end
  local n, cost, ah, ahq, mats = D.BATCH, 0, {}, {}, {}
  for _, m in ipairs(rec.m) do
    local unit, vendor = env.price(m[1])
    if not unit then return nil, "mats" end
    cost = cost + unit * m[2] * n
    local mat = env.name(m[1]) or ("Item " .. m[1])
    mats[#mats + 1] = mat .. " x" .. m[2] * n
    if not vendor then ah[#ah + 1], ahq[#ahq + 1] = mat, m[2] * n end
  end
  local rev = each * n * AH_KEEP
  -- a poor batch: about one in ten does worse than this
  local low = math.max(0, each * n - 1.28 * spread * math.sqrt(n)) * AH_KEEP
  local whole = env.sell(rec.o)
  local round = function(v) return math.floor(v + 0.5) end
  return {
    id = "de-" .. rec.o, itemId = rec.o, name = name, main = out[1].id, sure = out[1].p > 0.99, out = expected(out, n),
    cost = round(cost), rev = round(rev), profit = round(rev - cost), low = #out > 1 and round(low - cost) or nil,
    -- sold as it is, when that would bring more than its shards
    whole = whole and whole * AH_KEEP > each * AH_KEEP and round(whole * AH_KEEP) or nil,
    demand = env.demand and env.demand(out[1].id) or nil, ah = ah, ahq = ahq, mats = mats,
  }
end

--- Every recipe, best profit first. Returns { picks, learn (worth it, but not known yet), mix (the best
--- craft for each different shard, up to three, so one shard's price isn't flooded), priced, counts by reason }.
function D.rank(known, unknown, env)
  local res = { picks = {}, learn = {}, mix = {}, priced = 0, why = { info = 0, kind = 0, mats = 0, shard = 0 } }
  local function run(list, into, max, count)
    for _, rec in ipairs(list) do
      local p, why = D.price(rec, env)
      if p then
        if count then res.priced = res.priced + 1 end
        if p.profit > 0 then into[#into + 1] = p elseif count and (not res.best or p.profit > res.best.profit) then res.best = p end
      else res.why[why] = res.why[why] + 1 end
    end
    table.sort(into, function(a, b) if a.profit ~= b.profit then return a.profit > b.profit end return a.name < b.name end)
    while #into > max do into[#into] = nil end
  end
  run(known, res.picks, MAX_PICKS, true)
  run(unknown, res.learn, MAX_LEARN, false)
  local had = {}
  for _, p in ipairs(res.picks) do
    if not had[p.main] and #res.mix < 3 then had[p.main] = true; res.mix[#res.mix + 1] = p end
  end
  for _, p in ipairs(res.learn) do p.learn = true end
  return res
end
