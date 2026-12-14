-- Synced checklist ticks and custom tasks from the web app (part of JB Warlock Sixty).
-- Overwritten on the Steam Deck by sync.sh even while WoW is running, so custom tasks and phone
-- ticks show up after a plain /reload without waiting for WoW to close.
local _, ns = ...
ns = ns or {}
ns.boardLoaded = true
ns.board = ns.board or nil
