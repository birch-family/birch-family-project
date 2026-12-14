# Handoff: writs one-time + data-driven AH lists (addon 1.4.0)

Branch `feat/game-checks-writs-once-ah-lists`. **Work in progress: tests not yet run green. Delete this file before merging.**

## Done (in this commit)
- `src/items.js`: the three writ runs are **one-time** (group "Gear and quests"). Gadgetzan moved from daily; Deadwind Pass and Blasted Lands restored from PR #56 (PR #57 had removed them). The user has finished all three.
- `tools/addon-data.mjs`: dropped the writs-only `ns.WRITS` / `writLists` / `placeOf`. Every item with `ah` now carries `ahn` (its list name, `ahListName()`: "JB: " + title without the "(n)"). `Data.lua` regenerated.
- `Shopping.lua`: works from any item with `ah`; `makeAll(isDone)` skips finished items.
- `Checklist.lua`: an **AH list** button on every item with `ah` (no hardcoded list), **hidden once the item is done**, and the text width grows back.
- `JB.lua`: `/w60 ah` passes the checklist's `isDone`.
- Version bumped to **1.4.0** (`WarlockSixty.lua`, `.toc`, `index.html` pill, `src/demo.js`); `addon/version.json` regenerated.
- Tests: `tests/addon.test.js` (writs are one-time, any item with `ah` gets a list, `ahListName`); `tools/addon-sim.lua` (button on every `ah` item only, hides when done, `/w60 ah` skips done items; `SetWidth` added to the fake API). README updated.

## Still to do
1. **Run the tests.** `node --test game-checks/tests/` hung on Windows: the `python3` here is the Microsoft Store stub, so the `sync.sh` tests don't skip. Run on Linux/WSL, or with real python3 and bash.
2. **Run the simulator with Lua 5.1**, which isn't on this PC and isn't in CI: `cd game-checks && lua5.1 tools/addon-sim.lua addon/WarlockSixty tests/fixtures/savedvariables.lua`. Fix any failing check. This **regenerates the fixture**: the addon version in it becomes 1.4.0. Then update `tests/model.test.js`, which asserts `Addon on Steam Deck: 1.3.0`, and rerun the tests.
3. `node scripts/check.mjs` and `node scripts/smoke.mjs game-checks`, then look at the screenshots.
4. `node game-checks/tools/addon-manifest.mjs` again if any addon file changed.
5. Delete this file, then open the PR (AGENTS.md §5: list what was and wasn't verified). Merge only with the user's OK and green CI.
6. **No Firebase rules change** in this branch. The live rules already match `main` after PR #57.

## Separate follow-ups (own PRs)
- **Update button shows "no answer yet":** the Deck only starts listening after it installs PR #57's `sync.sh` v2. Run the Konsole update command once on the Deck, then retry from the phone. Idea: register a URL scheme handler (`.desktop` + `x-scheme-handler`) in `install-steamdeck.sh`, so a button on the Deck can launch the update directly.
- **Pull-to-refresh on the checklist page**, plus cache-busting (`?v=`) on `src/app.js` and `style.css`. The page is a standalone home-screen app with no cache-busters, and the phone shows an old addon version. "0.1.1" isn't anywhere in the repo history, so check whether the phone is seeing the Deck's *reported* version (the Deck is out of date) or a cached page.
