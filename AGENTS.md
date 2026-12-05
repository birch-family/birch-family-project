# Working in `birch-family-project`

This repository (`birch-family/birch-family-project`) is the home for family web apps, scripts, and experiments—used across **Fire Tablet, iPhone, and MacBook**.

- **GitHub Pages (root of `main`):** `https://birch-family.github.io/birch-family-project/` (once Pages is enabled on `main`).
- **GitHub account:** `birch-family` (JB Birch).
- **Google account (Sheets + Apps Script / `clasp`):** `jaybeecpsu@gmail.com`.

---

## 1. Git & Pull Request workflow

**`main` is the live site.** Do not develop directly on `main`.

1. Create a descriptive branch from `main` (e.g. `feat/family-calendar`, `fix/hub-layout`).
2. Make changes and run local checks (unit checks + local browser review).
3. Push the branch and open a Pull Request with `gh pr create`.
4. Merge via Pull Request (`gh pr merge`) once reviewed and passing checks.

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

Before opening or merging a PR:
1. Keep core logic (date math, formatting, parsing, validation) in pure ES modules testable directly with `node`.
2. Run any app unit/check scripts (e.g. `node --test` or `node <app>/check.js`).
3. Serve the repo locally (e.g. `npx serve` or a local Node/Python static server) and verify the changed UI at both phone width (~390px) and desktop/tablet width, checking for console errors.
