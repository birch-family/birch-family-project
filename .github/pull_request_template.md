## What and why
<!-- One feature per PR. What changed, and why. -->

## Files touched outside this app's folder
<!-- shared/, root index.html / style.css / hub.js, or another app. "None" is the best answer.
     If any: why, and which apps you re-tested. -->

## How I verified it
- [ ] Bumped master repo version with `node scripts/bump-version.mjs vX.Y.Z` (default to **patch** for fixes, tweaks & small additions; reserve **minor** for significant features/new apps; skip only for internal/CI-only PRs)
- [ ] `node scripts/check.mjs` passes (paste the last line)
- [ ] `node scripts/smoke.mjs` passes (UI changes)
- [ ] Looked at the `scripts/.smoke/` screenshots: phone + laptop, light + dark
- [ ] New logic has `node --test` tests (bug fixes include a test that failed before the fix)
- [ ] Frame-loop / rendering changes: before → after numbers below

## Not verified / known gaps
<!-- Be honest: what you couldn't test (real iPhone, Fire Tablet, a real controller, the live Sheet…). -->
