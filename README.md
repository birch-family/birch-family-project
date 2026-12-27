# birch-family-project

a place for our family to try out ai-built applications to help run our house and have fun

- **Live Hub (GitHub Pages):** `https://birch-family.github.io/birch-family-project/` *(enable GitHub Pages on `main` / root in repository Settings → Pages after merging the foundation PR)*
- **Workflow & Rules:** See [AGENTS.md](AGENTS.md)

---

## Apps

| App | Folder | Backend | Status |
| --- | --- | --- | --- |
| Family Hub | `/` ([`index.html`](index.html)) | Static (GitHub Pages) | Starter hub |
| Wizard Mutations | [`wizard-mutations/`](wizard-mutations/index.html) | Static (GitHub Pages) | Live game |
| FOAM BLITZ (Nerf Gun Fight) | [`nerf-gun-fight/`](nerf-gun-fight/index.html) | Static (GitHub Pages) | Live game (touch, mouse + keyboard, or controller) |
| Birch Arcade Pinball | [`pinball/`](pinball/index.html) | Static + family leaderboard in Firebase ([`pinball/README.md`](pinball/README.md)) | Live game |
| Boardwalk Skeeball | [`skeeball/`](skeeball/index.html) | Static; scores stay on the device ([`skeeball/README.md`](skeeball/README.md)) | New game (mouse, keyboard, touch or controller) |
| Open Roadster | [`open-roadster/`](open-roadster/index.html) | Static (GitHub Pages) | New game (keyboard, touch or controller); tune the feel in [`open-roadster/src/tuning.js`](open-roadster/src/tuning.js) |
| Space Trio | [`space-trio/`](space-trio/index.html) | Static + Firebase for playing on several devices ([`space-trio/README.md`](space-trio/README.md)) | New game: three players together (joysticks, keyboard or controllers) |
| Golden Puppy Names | [`puppy-names/`](puppy-names/index.html) | Static; lists stay on the device ([`puppy-names/README.md`](puppy-names/README.md)) | New family tool: secret 10-name lists for Dad, Mom, Boy &amp; Girl with blurred length hints and overlap reveal |
| Mage Portals (WoW: Forever addon) | [`mage-portals/`](mage-portals/README.md) | None; opens from the Warlock Sixty addon, and the Steam Deck updater installs it | First version, being tried in game |

*(New apps will live in their own subfolder—e.g. `calendar/`, `chores/`—and be linked from the Family Hub.)*

---

## How this project works

- **Frontend hosting:** Free **GitHub Pages** from `main` (root), using plain HTML, CSS, and ES modules with no build step—designed to run on **Fire Tablet, iPhone, and MacBook** (and pin to Home Screen as a web app).
- **Default backend (first apps):** **Google Sheets** + **Google Apps Script** managed with [`clasp`](https://github.com/google/clasp) under `jaybeecpsu@gmail.com`.
- **Real-time option (later apps):** **Firebase Spark** (free tier) when an app needs instant live syncing across devices.
- **Changes via Pull Requests:** Every feature is built on a branch, tested locally, opened with `gh pr create`, and merged into `main`.
- **Quality checks:** `node scripts/check.mjs` (seconds, no installs) and `node scripts/smoke.mjs` (headless browser, every app) run locally and in CI on every PR. Rules for AI agents are in [AGENTS.md](AGENTS.md); Gemini reads them through [GEMINI.md](GEMINI.md).
- **Hub thumbnails:** the pictures on the hub's app cards live in `thumbs/`. `node scripts/thumbnails.mjs` remakes them (headless browser); add an entry there when a new app joins the hub.

---

## Local setup status (Windows)

Configured tools on this machine:
- **Git** (`user.name = JB Birch`, `user.email = jb.birch@yahoo.com`)
- **GitHub CLI (`gh`)** authenticated as `birch-family` (`gh auth setup-git` configured)
- **Node.js & `@google/clasp`** authenticated as `jaybeecpsu@gmail.com` (Apps Script API enabled)
- **Antigravity Google Sheets plugin (`gsheets`)** connected as `jaybeecpsu@gmail.com`

### Preview locally

Serve the root folder with any static server, for example:

```powershell
npx --yes serve . -l 8080
```

Then open `http://localhost:8080`.
