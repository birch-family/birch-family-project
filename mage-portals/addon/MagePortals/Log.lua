-- What happened, written down as it happens, so nobody has to describe it afterwards. Each Start is a run: what
-- was posted and whether it came through, who matched, what was sent and what WoW answered, what the arrows were
-- drawn from, and every step of the tip. Kept in MagePortalsDB.log; Warlock Sixty passes MagePortals_Report()
-- on to the checklist page's Diagnostics.
--
-- No names: other players are #1, #2 ... within a run. What somebody whispers is never written down.

local _, ns = ...
local RUNS, LINES, WIDE = 6, 70, 170 -- runs kept, lines in each, characters in a line
local REPORT = 8000 -- characters: it shares the upload with the whole checklist
local db, run
local labels, count = {}, 0

--- Somebody's label in this run. name: as chat gave it.
function ns.who(name)
  if type(name) ~= "string" then return "#?" end
  if not labels[name] then count = count + 1; labels[name] = "#" .. count end
  return labels[name]
end
-- Every known name out of a line, the longest first ("Zap Zapson" before "Zap").
local function clean(text)
  local names = {}
  for name in pairs(labels) do names[#names + 1] = name end
  table.sort(names, function(a, b) return #a > #b end)
  for _, name in ipairs(names) do
    local at, to = text:find(name, 1, true)
    while at do
      text = text:sub(1, at - 1) .. labels[name] .. text:sub(to + 1)
      at, to = text:find(name, at + #labels[name], true)
    end
  end
  return text
end
--- Is one of the people in this run named in it?
function ns.knownIn(text)
  for name in pairs(labels) do if text:find(name, 1, true) then return true end end
  return false
end

--- A new run. title: what it's about, on one line.
function ns.logRun(title)
  if not db then return end
  labels, count = {}, 0
  run = { t = ns.now(), v = ns.VERSION, title = title }
  table.insert(db.log, 1, run)
  while #db.log > RUNS do table.remove(db.log) end
end
-- One line, with the seconds since the run began. A line just like the last one is only counted.
local function write(fmt, ...)
  if not db then return end
  if not run then ns.logRun("before Start") end
  local ok, text = pcall(string.format, fmt, ...)
  text = clean(ok and text or fmt):gsub("[\r\n]+", " / "):sub(1, WIDE)
  if run.last == text then run.again = (run.again or 1) + 1; run[#run] = run.base .. " (x" .. run.again .. ")"; return end
  if #run >= LINES then run.more = (run.more or 0) + 1; return end
  run.last, run.again = text, nil
  run.base = ("+%d %s"):format(ns.now() - run.t, text)
  run[#run + 1] = run.base
end

-- Writing things down may never stop what's being written about.
function ns.log(...) pcall(write, ...) end
--- Runs something that's only there for the log.
function ns.quietly(fn, ...)
  local ok, err = pcall(fn, ...)
  if not ok then ns.log("the log itself: %s", tostring(err)) end
end

function ns.logStart(saved)
  db, run = saved, nil
  if type(db.log) ~= "table" then db.log = {} end
end

--- Everything worth knowing, as text, the newest run first. Older runs go when it gets too long.
function ns.report()
  if not db then return "not loaded" end
  local o = ns.opt
  local out = { ("v%s, auto %s, arrows %s, tip %s, %d lines heard"):format(ns.VERSION, o.auto and "on" or "off", o.arrows == false and "off" or "on", tostring(o.tip), ns.S.heard) }
  for where, e in pairs(db.errs) do out[#out + 1] = ("ERROR %s x%d (%s): %s"):format(where, e.n, e.v or "?", e.msg or "?") end
  for i = 1, math.min(12, #db.missed) do out[#out + 1] = "not counted: " .. db.missed[i] end
  local size = #table.concat(out, "\n")
  for _, r in ipairs(db.log) do
    local part = { ("RUN %s v%s: %s"):format(date and date("!%m-%d %H:%M", r.t) or r.t, r.v or "?", r.title or "") }
    for _, l in ipairs(r) do part[#part + 1] = "  " .. l end
    if r.more then part[#part + 1] = "  and " .. r.more .. " more" end
    local text = table.concat(part, "\n")
    if size + #text > REPORT then
      if size < REPORT - 500 then out[#out + 1] = text:sub(1, REPORT - size) .. " ..." end
      break
    end
    out[#out + 1], size = text, size + #text + 1
  end
  return table.concat(out, "\n"):sub(1, REPORT + 10)
end
--- For Warlock Sixty, as the game logs out or reloads.
function MagePortals_Report() local ok, text = pcall(ns.report); return ok and text or "no report: " .. tostring(text):sub(1, 200) end
