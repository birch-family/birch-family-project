# Working in `birch-family-project`

This repository (`birch-family/birch-family-project`) is the home for family web apps, scripts, and experiments—used across **Fire Tablet, iPhone, and MacBook**.

- **GitHub Pages (root of `main`):** `https://birch-family.github.io/birch-family-project/` (once Pages is enabled on `main`).
- **GitHub account:** `birch-family` (JB Birch).
- **Google account (Sheets + Apps Script / `clasp`):** `jaybeecpsu@gmail.com`.

> **Every agent (Claude, Gemini, Codex, Copilot, …) follows this whole file, sections 5–8 included.**
> Short version: **`node scripts/check.mjs` and `node scripts/smoke.mjs` must pass, bump the master version pill with `node scripts/bump-version.mjs` on every user-facing PR, stay inside the app you were asked about, keep frame loops lean, and never merge without the user's go-ahead and green CI.**

---

## 1. Git & Pull Request workflow

**`main` is the live site.** Do not develop directly on `main`.

1. Create a descriptive branch from `main` (e.g. `feat/family-calendar`, `fix/hub-layout`).
2. Make changes, then run `node scripts/check.mjs` and `node scripts/smoke.mjs` (see §5).
3. Push the branch and open a Pull Request with `gh pr create`.
4. Merge via Pull Request (`gh pr merge`) only when the user asks, and only with the `checks` CI job green.

---

## 2. Architecture & stack

### Frontend (GitHub Pages)
- Each app lives in its own top-level folder (for example, `calendar/`, `chores/`) and is linked from the root `index.html`.
- Prefer **plain HTML, CSS, and ES modules** with no required build step so every app runs straight from static hosting (`main` root, `.nojekyll` present).
- Design mobile-first for **iPhone Safari (~390px)**, **Fire Tablet** (including wall/kitchen display mode), and **MacBook desktop**, supporting both light and dark color schemes (`prefers-color-scheme`).
- Include a `manifest.webmanifest` and app icon when an app is ready to be pinned with **Add to Home Screen**.

### Backend option A (default for first apps): Google Sheets + Google Apps Script (`clasp`)
- Use **Google Sheets** as the lightweight database and **Google Apps Script** (managed via `clasp` in `<app>/apps-script/`) for server logic, Google Calendar integration, or email notifications.
- **Treat Sheets as app-managed databases:** Build UI controls/forms inside the app for edits rather than relying on fragile manual cell edits.
- **Google account quotas:** All scripts under `jaybeecpsu@gmail.com` share Google's daily Apps Script / Gmail / trigger quotas. Avoid tight polling loops; prefer event-driven triggers or user-triggered updates.
- **`/dev` vs `/exec` & Safari framing caveat:** Safari (iPhone) and private browsers block third-party cookies inside `<iframe>`s, which breaks Google-authenticated Apps Script pages embedded in GitHub Pages. Prefer either:
  - Serving the UI on GitHub Pages and calling a clean JSON endpoint (with explicit family passcode/token verification), or
  - Linking directly to the Apps Script `/exec` URL when Google account auth is required.
- **`clasp` deploys:** When `appsscript.json` changes, `clasp push` may skip manifest updates unless `--force` is used deliberately; always verify the pushed manifest and deployment version.

### Backend option B (when real-time sync is needed): Firebase Spark (free tier)
- For apps needing sub-second multi-device sync (e.g. live checklists or collaborative boards), use **Firebase Spark** (Realtime Database or Firestore + Google Sign-In allowlisting).
- Keep rules strict in `<app>/firebase-rules.json`, never embed secrets, and stay within Spark free-tier limits.

---

## 3. Data & privacy rules (public repository)

`birch-family/birch-family-project` is currently **public** so free GitHub Pages works cleanly. Follow these rules strictly:

- **Never commit secrets or tokens:** No `.clasprc.json`, `.env`, OAuth client secrets, service account keys, or API keys with write access.
- **Never commit private Google Sheet IDs or personal family data:** Store personal Sheet IDs, calendar IDs, and credentials in Apps Script `PropertiesService` (Script Properties) or untracked local config files—never hardcode real family schedules, emails, phone numbers, addresses, or kids' personal details in the repo.
- **Demo/sample mode:** Include safe synthetic sample data for local previews and tests so apps can be demonstrated and tested without touching real family data.

---

## 4. Local Windows tooling & verification

If an agent or terminal session starts before `PATH` refreshes after tool installs, prepend:

```powershell
$env:Path = "C:\Program Files\Git\cmd;C:\Program Files\GitHub CLI;C:\Program Files\nodejs;$env:APPDATA\npm;" + $env:Path
```

Before opening or merging a PR, do everything in **§5 Definition of done**.

---

## 5. Definition of done (every PR, every agent)

A change is not done until all of these are true. CI (`.github/workflows/checks.yml`) runs 1 and 2 on every PR; run them yourself first.

1. **`node scripts/check.mjs` passes.** It covers unit tests for every app, JS syntax, leftover merge-conflict markers, unbalanced CSS braces, broken local links, and committed secrets. It takes seconds.
2. **`node scripts/smoke.mjs` passes for any UI change.** It needs Playwright (`npm i --no-save playwright`). It loads every app at iPhone (390px) and laptop (1280px) sizes, in light and dark mode. It fails on console errors, 404s, per-frame layout reads while idle, gamepad polling with no controller, and broken controller navigation.
3. **Look at the screenshots** it writes to `scripts/.smoke/` for the app you changed. "No errors" does not mean "looks right".
4. **Logic gets tests.** New rules, scoring, parsing or date math goes in a pure module with a `node --test` file in `<app>/tests/`. Fix a bug with a test that fails before the fix.
5. **Bump the master repo version on every user-facing PR** with `node scripts/bump-version.mjs vX.Y.Z` so users can tell from the version pill (and busted caches) that they have the latest build:
   - **Patch (`vX.Y.(Z+1)`) — the default for most PRs:** bug fixes, quality-of-life tweaks, small buttons/helpers, artwork/styling polish, cache/refresh/performance fixes, or config/copy updates.
   - **Minor (`vX.(Y+1).0`) — hold for significant updates only:** brand-new apps, major new user-facing features, or substantial gameplay/UI overhauls. When in doubt, use a **patch**.
   - Skip the bump only for purely internal/CI/docs-only PRs that don't change anything served to users. If another PR merged to `main` first and claimed that version number, merge `main` in and re-run `bump-version.mjs` to the next number before merging.
6. **The PR description says:** what changed and why, every file touched outside the app's folder, how you verified it (commands and their results), and **anything you did not verify**. Never claim something works unless you ran it.
7. **Never** skip, delete or weaken a test or check to get green. If a check is wrong, say so in the PR and fix the check in its own commit.
8. **Merge only when the user says so**, and only with CI green.

---

## 6. Scope rules (where most regressions come from)

- **One feature per PR. Stay inside the app folder you were asked about.** "While I was there" changes to other apps are how unrelated things break.
- **Shared code has many users.** `shared/gamepad-nav.js`, `shared/gamepad-nav-core.js`, and `shared/version.js` are used by the hub (`hub.js`) and all apps. `shared/version.js` is the single master version for the entire repository—never add a separate per-app version; bump it with `node scripts/bump-version.mjs vX.Y.Z` on every user-facing PR (§5.5) so every pill and `?v=` cache-buster stays in sync. Version-pill and `?v=` updates written by `bump-version.mjs` are the expected exception to "stay inside the app folder" (and don't by themselves require re-smoking unrelated apps). If you change any *logic* in `shared/`, the root `index.html`, `style.css` or `hub.js`:
  - call it out in the PR;
  - add or extend tests in `shared/tests/`;
  - run the smoke test across **all** apps.
- **Don't reformat, rename or reorder code you aren't changing.** It hides the real change and causes merge conflicts for other agents.
- **Start from the latest `main`, and merge `main` in again right before opening the PR.** Resolve conflicts by keeping **both** sides' intent, then rerun §5.1–2. Hand-merged CSS has already shipped broken once.
- **Don't remove or rewrite another agent's feature to make yours fit.** Ask the user.
- **When the product intent is unclear, ask the user.** Don't guess at game rules, data shape or design.

---

## 7. Performance rules for games and animated pages

Targets:
- a steady **60 fps on the MacBook**;
- **playable on the Fire Tablet**;
- no visible hitch when tapping menus.

- **Keep the frame loop (`requestAnimationFrame`) lean.** Inside it, never:
  - query the DOM (`querySelector`, `getElementById` in hot paths);
  - read layout (`getComputedStyle`, `getBoundingClientRect`, `offsetWidth`/`offsetHeight`, `scrollTop`);
  - assign `innerHTML`;
  - allocate big objects or arrays.

  Cache elements once. Measure on resize or input, not every frame.
- **Controllers:** use `shared/gamepad-nav.js`, and don't write another poller. Poll only after a `gamepadconnected` event, and stop when the last controller disconnects. The Gamepad API has no button events, so polling is right, but only while a pad exists.
- **Never rebuild heavy things on a click or menu move:** 3D scenes, textures, big canvases, audio buffers, shader programs. Build once and cache, or warm up while idle (`requestIdleCallback`). Example: `pinball/src/main.js` `viewFor()` / `warmTables()`.
- **3D or effects-heavy games need a Graphics setting.** It offers Auto plus manual levels, with a fps readout. Auto must step **down** when frames drop and only step back **up** when the higher level holds (see pinball's Smooth / Balanced / Sharp).
- **If you touch a frame loop or rendering, measure before and after,** for example per-frame JS time or table-switch time in headless Chromium, and put the numbers in the PR.

---

## 8. Working habits that keep quality up

- **Read before you write.** Read the whole function you're changing and search for every caller (`grep -rn "functionName" --include=*.js .`) before changing what it does.
- **Make small, reviewable commits** with messages that say *why*.
- **Keep comments and docs accurate.** If you change behavior, update the comment, the in-game help/rules text and `README.md` in the same PR.
- **Don't add dependencies, build steps, frameworks or CDNs.** Plain HTML/CSS/ES modules (vendored files go in `<app>/vendor/`).
- **Accessibility basics:**
  - buttons are `<button type="button">`;
  - icon-only buttons have an `aria-label`;
  - touch targets are at least 32px;
  - text keeps readable contrast in **both** color schemes.
- **When you finish, report honestly:** what changed, how it was verified, and what's left or uncertain.
