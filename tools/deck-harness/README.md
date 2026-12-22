# Deck Firefox harness

Checks the pages the way the Steam Deck opens them, without a Deck, so Deck-only regressions are
caught on the PR instead of by the family.

**What it runs.**
- The same **Flathub Firefox** that SteamOS uses.
- Launched with the **exact `Exec=` flags** from `game-checks/src/shortcut.js`, which it reads from
  that file, so a flag change gets tested too. It adds `--marionette` so it can drive Firefox.
- In **`--kiosk`** mode, on a **1280×800 X11-only display**. In Gaming Mode, gamescope shows apps
  through Xwayland.

**How it drives it.**
- Clicks a link, like a tap or a mouse click; **or**
- uses a **virtual Xbox controller** (Linux uinput, the same kind of device Steam Input creates). It
  steers the green highlight to the link with the D-pad and presses A.

**Journeys (`run.py`).**

| Journey | From | Press |
| --- | --- | --- |
| `checks-to-hub` | `game-checks/?demo` | "← Family Hub" |
| `checks-refresh` | `game-checks/?demo` | "↻ Refresh" (must stay on the page) |
| `checks-there-and-back` | `game-checks/?demo` | hub link, browser Back and reload, 10 rounds, with the controller awake in the pad run |
| `hub-to-roadster` | the hub | the Open Roadster card |
| `roadster-to-hub` | Open Roadster's title screen | "‹ Hub" |
| `hub-to-pinball` | the hub | the Pinball card |
| `pinball-to-hub` | Pinball's title screen | "‹ Hub" |

**A run fails if:**
- Firefox exits or writes a crash dump;
- the expected page doesn't load;
- the page stops responding;
- the link can't be clicked, for example because another element covers it.

Screenshots and logs go to `tools/deck-harness/.out/`.

## Where it runs

- **CI:** `.github/workflows/deck-firefox.yml` runs only on PRs/pushes that touch Steam Deck
  navigation, gamepad/kiosk behavior, or this harness (`hub.js`, `shared/page-nav.js`,
  `shared/gamepad-nav*.js`, `shared/pull-refresh-core.js`, `game-checks/src/shortcut.js`,
  `game-checks/src/refresh.js`, `tools/deck-harness/**`, or the workflow file itself), plus manual
  `workflow_dispatch` runs. Version bumps (`shared/version.js`, HTML `?v=` updates) and WoW addon
  edits intentionally skip it. The screenshots are uploaded as the `deck-firefox-harness` artifact.
- **Locally (Ubuntu or WSL2):**

  ```bash
  bash tools/deck-harness/setup.sh              # once
  bash tools/deck-harness/run-all.sh            # all journeys
  bash tools/deck-harness/run-all.sh checks-to-hub
  ```

## What it can't cover

- **gamescope itself and the Deck's GPU.** gamescope needs a real DRM GPU, which CI runners and WSL
  don't have. Pages render in software, so 3D pages run at a few frames per second here. Controller
  presses are held for three frames so the page still sees them.
- **The Deck's own controller and Steam Input layouts.** The virtual pad looks like an Xbox 360 pad.
- **Signed-in checklist data.** The journeys use `?demo` so they don't touch the family database.

## Adding a journey

Add an entry to `JOURNEYS` in `run.py`:
- `start` is a page path;
- `ready` and `arrived` are JavaScript checks that return true when the page is ready;
- `target` is the CSS selector of the link to press;
- `via` (optional) is a selector the controller steers to first, when the D-pad can't reach the target
  by simply heading toward it.

Then add the journey's name to the default list in `run-all.sh`.
