-- Reads tests/lines.txt (what the line should mean | class | the line) and checks Parse.lua against it.
--   lua5.1 tools/try-parse.lua            from the mage-portals folder
local ns = {}
assert(loadfile("addon/MagePortals/Parse.lua"))("MagePortals", ns)
local function show(r)
  if not r then return "-" end
  local d = {}
  for _, id in ipairs(ns.CITIES) do if r.dests[id] then d[#d + 1] = id end end
  local s = r.kind .. " " .. (r.any and "any" or table.concat(d, "+"))
  if r.from then s = s .. " from " .. r.from end
  if r.guess then s = s .. " guess " .. r.guess end
  if r.copper then s = s .. " " .. (r.copper / 100) .. "s" end
  return s
end
local n, bad = 0, 0
for line in io.lines("tests/lines.txt") do
  if line ~= "" and not line:match("^#") then
    local want, class, text = line:match("^%s*(.-)%s*|%s*(.-)%s*|%s?(.*)$")
    local got = show(ns.parse(text, { class = class ~= "" and class or nil }))
    n = n + 1
    if got ~= want then bad = bad + 1; print(("WRONG  %s\n  want: %s\n  got:  %s"):format(text, want, got)) end
  end
end
print(("%d lines, %d wrong"):format(n, bad))
os.exit(bad == 0 and 0 or 1)
