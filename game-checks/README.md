# Game checks: level 60 Warlock checklist

A Horde Warlock checklist for **World of Warcraft: Forever**, split into one-time, weekly and daily
items. A small addon on the Steam Deck ticks things off as you play, and any phone, tablet or laptop
with the family passcode shows the same list, live.

The page is **hidden**: it has no card on the hub, and search engines are asked not to index it.
Open it at `/game-checks/`. The repository is public, so the page itself isn't secret. The
**passcode** is what keeps the checklist private.

Preview without a passcode, using made-up data: `/game-checks/?demo`.

## How it fits together

```
WoW on the Deck ──(log out or /reload)──► SavedVariables/WarlockSixty.lua
   systemd path watcher ──► ~/.config/warlocksixty/sync.sh upload ──► Firebase  gamechecks/k/<key>/game
                                                                             │ (live stream)
   phone / laptop  /game-checks/  ◄──────────────────────────────────────────┘
       ticks you make by hand ──► gamechecks/k/<key>/checks, /custom
```

- **Key.** The passcode is lower-cased, then PBKDF2-SHA256 hashed (salt `birch-game-checks-v1`,
  150,000 rounds) into a 48-character key. The browser (`src/sync.js`) and the Deck installer
  (Python `hashlib`) work it out the same way, and a test checks they agree. The passcode itself is
  never stored or sent.
- **Rules.** `firebase-rules.json` lets anyone who knows a key read and write that key's checklist,
  and nothing else. Checklists can't be listed. Each one is created once, and only the shapes the
  app writes are accepted.
- **Ticks from the game.** The addon records a timestamp per event: writ quest turn-ins, Drakkisath
  kills, battlegrounds, full raid clears, attunement items, the Dreadsteed and Ritual of Doom spells.
  An item is ticked when every event it needs (`ev` in `src/items.js`) happened after the item's
  last reset (dailies 15:00 UTC, weeklies Tuesday 15:00 UTC).
- **You can always override.** Ticking or unticking by hand wins over the game until something
  newer happens in game.
- **When it updates.** WoW only writes addon data when you **log out or `/reload`**. The checklist
  updates a few seconds after that, not mid-dungeon.

## Setting it up

1. **Publish the database rules (once, and again whenever they change).** Run
   `node nerf-gun-fight/tools/firebase-rules.mjs firebase-database.rules.json`, then paste
   `firebase-database.rules.json` into Firebase console → Realtime Database → Rules → **Publish**.
   Or, on a computer with the Firebase CLI signed in, run `firebase deploy --only database` from the
   repo root (`firebase.json` points it at the `rpg-gamemaster` database). The checklist can't save
   anything until this is done.
2. **Start the checklist.** Open `/game-checks/` on your phone, type a family passcode and press
   **Start a new checklist**. Every other device just types the same passcode.
3. **Set up the Steam Deck.** Switch to Desktop Mode, open Konsole and paste the command from the
   page's **Steam Deck: update the addon** panel, under **First-time setup or a new passcode**:

   ```bash
   bash <(curl -fsSL https://birch-family.github.io/birch-family-project/game-checks/addon/install-steamdeck.sh)
   ```

   The installer:
   - finds the `_forever_` game folder, on the Deck or an SD card (`/run/media/…`). A re-run reuses the
     folder it found last time, and you can also give the folder as an argument;
   - asks for the passcode;
   - installs the addon and `~/.config/warlocksixty/sync.sh`;
   - turns on a systemd **user** watcher (`warlocksixty-sync.path` and `.timer`).

   It needs no sudo, and it is safe to run again.
   After that, updates need no passcode or folder. They install themselves within a few hours, or
   right away with the panel's main command:

   ```bash
   ~/.config/warlocksixty/sync.sh update; ~/.config/warlocksixty/sync.sh status
   ```

   Then restart WoW if it's running. An update that adds an addon file (1.2.0 added `Data.lua` and
   `Shopping.lua`) only loads when WoW starts; after a plain `/reload` the JB menu says to restart.
4. Go back to Game Mode and play. In game, a round **JB** button sits on the minimap edge, and
   `/w60` also shows the addon is running.

## Two version numbers

The page header shows two pills:
- **Hub vX.Y.Z** is the Birch hub's shared version (`shared/version.js`), the same on every app.
  It changes only when someone runs `node scripts/bump-version.mjs`, not on every merge.
- **Deck addon vX.Y.Z** is the newest addon published here (`addon/version.json`). It's the number
  the JB minimap button should show in game:
  - it gets a ✓ and turns green once the Deck reports that same version;
  - it turns gold while the Deck is still on an older one.

## The JB minimap button

Hover over it, or click it, to check the addon is the right, working version. The **JB** letters
show the status:
- **green:** built for this game version, no errors;
- **yellow:** WoW's interface number changed since the addon was built;
- **red:** the addon caught errors (see "When a WoW patch breaks something").

Clicking it opens the menu:
- **Record checklist progress** (on/off). While it's off, nothing new reaches the checklist, and the
  checklist page warns you about it.
- **Revive helper** (on/off) and your **revive picks**. Add up to 6 picks in any of these ways:
  - drag a spell from your spellbook, or an item from your bags, onto the drop box or the JB button;
  - use **Spellbook...** or **Bags...** to choose from icons. The picker opens to the left of
    the menu. Bags lists everything you carry: items with a *Use:* effect come first, and the rest are
    greyed out. A greyed item can still be picked; the revive button drops it after one press.
    Spellbook reads both the newer and older WoW spellbook APIs, and Diagnostics shows which one
    worked.

  **Try it now** shows the revive button without dying. Picks are saved per character.
- **Auctionator writ lists:** one button per writ run (**Gadgetzan**, **Deadwind Pass**, **Blasted
  Lands**). Each makes an Auctionator shopping list called `JB Writs: <place>` with one search per
  writ item. The search is the item's plain name, so it finds both the item and the writ named after
  it. Pressing it again rebuilds the list from the checklist, replacing any searches you added by
  hand. At the Auction House, open Auctionator's **Shopping** tab and pick the list. Hover a button
  to see its searches. The buttons are greyed out when Auctionator isn't turned on. They use
  Auctionator's public API (`Auctionator.API.v1.CreateShoppingList`), and if Auctionator refuses,
  the reason goes to **Diagnostics**.
- Other commands: `/w60 menu` opens or closes the menu, `/w60 revive` runs a test, `/w60 ah` makes
  all three Auctionator lists.
- The menu closes with its X or another click on JB, not with Esc or the gamepad's back button.
  Joining Blizzard's close-windows list lets an addon taint Blizzard's own code, so it stays out.

If WoW ever shows "WarlockSixty has been blocked from an action only available to the Blizzard UI",
press **Ignore**; nothing breaks. The addon saves which function was blocked, and what JB did just
before it, under the checklist's **Diagnostics** after your next `/reload`. Paste that to Claude to get
it fixed.

**Why it's a button and not fully automatic.** WoW doesn't let any addon cast a spell or use an
item by itself; those only work from a real click or key press. So when you come back to life
(spirit healer, corpse run, a res, a Soulstone), a glowing button pops up already loaded with your
picks:
- **One click or one key press fires all of them.** An item with no cooldown goes off in the same
  press as a spell.
- Each pick drops off the button once it goes off. If two picks share the global cooldown, press
  again for the rest.
- It hides itself when everything has fired, after 2 minutes, or with its close box. Right-drag
  moves it.
- If you're revived mid-combat, it waits for combat to end. The game blocks changes to these
  buttons during combat.
- Picks you no longer have (an item that's left your bags) are skipped, with a note in chat.

To fire it from a key or a Steam Deck button, bind one under **Esc → Key Bindings → AddOns → Cast
my revive picks**. Steam Input can map a Deck button to that key.

## Shipping a change to the addon

You never copy files to the Deck by hand. **Merging to `main` is the deploy.**

1. Edit the addon in `addon/WarlockSixty/`:
   - `WarlockSixty.lua` records checklist progress;
   - `JB.lua` is the minimap button, menu and revive helper;
   - `Shopping.lua` makes the Auctionator writ lists;
   - `Data.lua` is **generated**: don't edit it. Change `src/items.js` (a writ's `ah` names) and run
     `node game-checks/tools/addon-data.mjs`;
   - `.toc` and `Bindings.xml`.

   You can also edit `addon/sync.sh`. A new addon file goes in the `.toc` and in `DECK_FILES` in
   `tools/addon-manifest.mjs`.
2. Bump `local VERSION` in the `.lua` **and** `## Version` in the `.toc`, plus the **Deck addon**
   pill in `index.html` (and `SYNC_VERSION` if you changed `sync.sh`).
3. Run `node game-checks/tools/addon-manifest.mjs` to rewrite `addon/version.json` (file list and
   sha256s).
4. Run `lua5.1 tools/addon-sim.lua addon/WarlockSixty tests/fixtures/savedvariables.lua` from
   `game-checks/`. It plays the addon through a session against a fake WoW API: writs and kills, the
   JB menu, dying and coming back, revived in combat, switches off, Auctionator lists. It stops at the first check that
   fails.
5. Run `node --test game-checks/tests/*.test.js`. It fails if:
   - the versions disagree;
   - `version.json` or `Data.lua` is out of date;
   - the checklist expects an event the addon never records;
   - the simulator fails or the fixture is stale. This check is skipped where Lua 5.1 isn't
     installed.
6. Open a PR, then merge.

After Pages publishes, the Deck picks the update up by itself. It checks a few minutes after boot,
every 6 hours, and whenever the game saves, at most once every 5 hours.

How the Deck installs an update:
- It downloads only the files whose sha256 changed, and checks each one against `version.json`
  before moving it into place. If Pages is halfway through a deploy, it retries later.
- The addon reloads the next time you log in or `/reload`.
- If the checklist page shows "Addon X is published; the Deck has Y", the Deck hasn't picked the
  update up yet.
- To install it now, run `~/.config/warlocksixty/sync.sh update` in Desktop Mode.

## When a WoW patch breaks something

The page warns you on its own:
- **Interface mismatch:** "WoW is now on interface N, but the addon was built for M". Until it's
  fixed, tick *Load out of date AddOns* on the character screen.
- **Addon errors:** every addon event handler runs inside `pcall`. Failures are saved, with the game
  build, and shown in the warning.

To fix it:
1. Open **Diagnostics** on the page and press **Copy diagnostics**. Paste the text to Claude (or
   whoever is fixing it). It holds the game build, interface number, addon and sync versions, the
   last upload, the recorded errors, recent quest turn-ins and every recorded event key. Nothing in
   it is secret.
2. Fix it and test locally with the fake WoW API harness (step 4 above). Add whatever API the patch
   changed to the harness.
3. Ship it as in "Shipping a change to the addon" above, updating `## Interface` in the `.toc` and
   `TOC_INTERFACE` in the `.lua` together.

Other places to look:
- In game: `/w60 log` lists what the addon recorded.
- On the Deck: `~/.config/warlocksixty/sync.sh status` shows the game folder, the saved file and the
  last sync log lines. The full log is in `~/.config/warlocksixty/sync.log`.
- **Uploads failing** usually means the rules aren't published (see Setting it up, step 1) or the
  Deck is offline.

## Files

| Path | What |
| --- | --- |
| `index.html`, `style.css`, `src/app.js` | The page |
| `src/items.js` | The checklist itself: items, notes, writ routes, which game events tick each one |
| `src/model.js` | Reset times, game vs manual ticks, SavedVariables (Lua) parser, diagnostics |
| `src/sync.js` | Passcode → key, Firebase REST + live stream, demo store |
| `src/demo.js` | Made-up sample data for `?demo` and tests |
| `addon/` | What the Deck installs: `WarlockSixty/` (checklist recorder, `JB.lua` menu and revive helper, `Shopping.lua` Auctionator lists, generated `Data.lua`, key binding), `sync.sh`, `install-steamdeck.sh`, `version.json` |
| `tools/addon-manifest.mjs` | Rebuilds `addon/version.json` |
| `tools/addon-data.mjs` | Rebuilds `addon/WarlockSixty/Data.lua` from `src/items.js` |
| `tools/addon-sim.lua` | Plays the addon through a session against a fake WoW API, with checks |
| `firebase-rules.json` | This app's part of the family database rules |

## Privacy

No real character names, passcodes or keys are committed. The test fixtures use made-up
characters. The Deck keeps its key in `~/.config/warlocksixty/key` (readable only by you).
**Sign out on this device** at the bottom of the page forgets the passcode on that device.

## Not built (yet)

Discord raid sign-ups. A sign-up bot such as Raid-Helper would need an API key from the server
admin. A small Apps Script could then read the sign-ups and write a key such as `raid:signup`.
