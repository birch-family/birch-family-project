# Game checks: level 60 Warlock checklist

A Horde Warlock checklist for **World of Warcraft: Forever**, split into one-time, weekly and daily
items. A small addon on the Steam Deck ticks things off as you play and shows the same checklist in
game (click the round **JB** minimap button). Any phone, tablet or laptop with the family passcode
shows it live.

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
                                         │ (read by sync.sh once WoW has closed)
   SavedVariables/WarlockSixty.lua ◄─────┘  WarlockSixtyBoard, read by the addon at the next login

   "Update the Deck now" ──► gamechecks/k/<key>/cmd ──(one idle stream)──► sync.sh listen
                                                     ◄── gamechecks/k/<key>/deck (its answer)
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
- **Ticks go both ways, and the newest wins.** A tick in the in-game window is saved in
  `WarlockSixtyDB.checks` and reaches the page with the next upload. A tick on the page reaches the
  game at the next login: once WoW has closed, `sync.sh` writes the page's ticks and tasks into the
  saved file as `WarlockSixtyBoard`, which the addon reads when it loads. (WoW rewrites that file
  whenever it saves, so it is never written while WoW runs.) Each tick has a time, and wherever it
  was made, the latest one counts (`pickRec` in `src/model.js`, `R.newest` in `Rules.lua`).
- **Saved logs.** The page's **Saved logs** panel keeps up to 10 pasted logs (`logs` in the database: text,
  time, an optional note; the last 20,000 characters of a long one). A paste is kept on the device first
  and sent when the database takes it, so nothing is lost offline. The panel also has the Konsole
  command for the Deck's own log after a freeze; it copies the lines that matter to the clipboard.
- **WoW's crash reports arrive there by themselves** (sync script 9, `crashes()` in `sync.sh`): new `.txt` files in the game's
  `Errors` folder, up to two weeks old, go along with the next upload or "Update the Deck now". They're cut to what
  tells about the crash, with account, realm, character and computer names, emails and addresses left out. The newest 4
  are kept, so there's room for pasted ones; one you delete doesn't come back.
- **When it updates.** WoW only writes addon data when you **log out or `/reload`**. The checklist
  updates a few seconds after that, not mid-dungeon.

## Setting it up

1. **Publish the database rules (once, and again whenever they change).** Run
   `node nerf-gun-fight/tools/firebase-rules.mjs firebase-database.rules.json`, then paste
   `firebase-database.rules.json` into Firebase console → Realtime Database → Rules → **Publish**.
   Or, on a computer with the Firebase CLI signed in, run `firebase deploy --only database` from the
   repo root (`firebase.json` points it at the `rpg-gamemaster` database). The checklist can't save
   anything until this is done. **1.3.0 changed them** (the `cmd` and `deck` nodes for "Update the
  Deck now"); until they're republished, that button says so and everything else keeps working.
  **v0.25.4 changed them too** (the `logs` node): until then a pasted log stays on that device, and says so.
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
   - turns on a systemd **user** watcher (`warlocksixty-sync.path` and `.timer`) and the
     "Update the Deck now" listener (`warlocksixty-listen.service`).

   It needs no sudo, and it is safe to run again.
   After that, updates need no passcode or folder. They install themselves within a few hours, or
   right away with the panel's **Update the Deck now** button (the Deck must be on and online; WoW
   needn't be running). The Deck says "Got it" within a second or two, so the button reads
   **Updating the Deck…**, then the panel shows its answer, for example "Installed addon 1.3.0 (6
   files)". Right after the Deck wakes from sleep, give it a few seconds to get back online. From
   Konsole instead:

   ```bash
   ~/.config/warlocksixty/sync.sh update; ~/.config/warlocksixty/sync.sh status
   ```

   A Deck set up before the button existed starts listening after its next update; running that
   command once does it straight away.

   Then restart WoW if it's running. An update that adds an addon file (1.2.0 added `Data.lua` and
   `Shopping.lua`, 1.3.0 `Rules.lua` and `Checklist.lua`) only loads when WoW starts; after a plain
   `/reload` the JB button says to restart.
4. Go back to Game Mode and play. In game, a round **JB** button sits on the minimap edge: click it
   for the checklist.

## Opening the checklist fullscreen in Gaming Mode

A standard KDE webpage link (`Type=Link`, `URL=…`) opens in Firefox from Desktop Mode, but fails
to launch when added as a Non-Steam Game because Steam needs a `Type=Application` launcher with an
`Exec=` command.

Open **Steam Deck: Gaming Mode shortcut** on the checklist page and tap **Save SteamOS shortcut** to
download `Game Checks.desktop` (built by `src/shortcut.js`), or copy the optional Konsole one-liner
to write it straight to `~/Desktop` with the checklist's own icon. It runs SteamOS's Flatpak Firefox
in `--kiosk` mode through X11 with gamepad access enabled (`/usr/bin/env -u LD_PRELOAD -u
LD_LIBRARY_PATH -u WAYLAND_DISPLAY /usr/bin/flatpak run --nosocket=wayland --socket=x11
--env=MOZ_ENABLE_WAYLAND=0 --device=all --filesystem=/run/udev:ro org.mozilla.firefox --kiosk …`), keeping
your saved passcode. Right-click `Game Checks.desktop` → **Add to Steam**, ensure its Steam
controller layout is **Gamepad with Mouse Trackpad** (not Web Browser), and launch it from Gaming
Mode (use the **STEAM** button → **Exit Game** to close; `Alt+F4` in Desktop Mode). While another window
(WoW) is in front, the page doesn't read the controller, so presses meant for the game do nothing here, and
after a minute without input it reads it 20 times a second instead of every frame. The same panel
also offers Birch-styled **Steam launcher artwork** (`game-checks/art/`: Tall `600×900`, Wide
`920×430`, Hero `1920×620`, and transparent Logo `1280×340`) for Big Picture / Gaming Mode.

**If the page freezes in Gaming Mode when it changes** (a link, Back, a reload): shortcuts saved before
v0.25.0 asked Firefox to use Wayland, which Gaming Mode's gamescope doesn't fully support. That's the best
lead, not a proven cause. **Page freezes in Gaming Mode?** in the same panel has the new launch options to
paste into Steam, which keeps its own copy.

## What runs on the Deck (and what doesn't)

Nothing polls. The addon and the sync script only do work when something happens:
- **In game**, the addon reacts to game events (a quest turned in, a boss killed, your bags
  changing) with a few cheap lookups each. It has no timers or per-frame code, except while you
  drag the JB button, and once a minute for the reset countdowns while the checklist window is open.
  The window isn't even built until you first open it.
- **On the Deck**, `sync.sh` runs when WoW saves (a file watcher, not a loop), a few minutes after
  boot and every 6 hours (a cheap update check). After WoW saves, it checks every 10 seconds, for at
  most 3 minutes, whether WoW has closed, to write the page's ticks.
- **"Update the Deck now"** is one idle connection to the family database. The listener sleeps,
  using no CPU, until the button is pressed. Firebase sends a few bytes of keep-alive every 30
  seconds. If the connection drops it reconnects within a second or two, backing off to every 30
  seconds while the Deck is offline. When the Deck wakes from sleep, the listener notices within
  2 seconds (the boot clock jumps ahead of the monotonic clock) and drops the dead connection
  instead of waiting out its 75-second read timeout. A press made while it was disconnected is acted
  on as soon as it reconnects.

## Two version numbers

The page header shows two pills:
- **Hub vX.Y.Z** is the Birch hub's shared version (`shared/version.js`), the same on every app.
  It bumps on every user-facing merge via `node scripts/bump-version.mjs` (defaulting to patch
  `+0.0.1`, reserving minor `+0.1.0` for significant new features) so you can tell from the pill
  when the browser has the latest build. Tap **↻ Refresh** (or pull to refresh on touch screens)
  to get the latest progress. It stays on the page, and reloads past the browser cache only when a newer
  version is live (the button then says **Update to vX.Y.Z**).
- **Deck addon vX.Y.Z** is the newest addon published here (`addon/version.json`). The page checks
  both the Deck's on-disk version (reported by `sync.sh` when installing or checking updates) and the
  last WoW save (`WarlockSixtyDB.diag.addon`):
  - it gets a ✓ and turns green once the Deck has that version installed;
  - it turns gold and shows an **Update the Deck now** banner right at the top whenever a newer
    addon is ready for the Deck.

## The JB minimap button

**Click it for the checklist; right-click it for its menu.** Hover over it to check the addon is the
right, working version. The **JB** letters show the status:
- **green:** built for this game version, no errors;
- **yellow:** WoW's interface number changed since the addon was built;
- **red:** the addon caught errors (see "When a WoW patch breaks something").

### The checklist in game

The page's checklist, in WoW's own fonts in a wide 2-column window so everything fits on the Steam
Deck without scrolling: the same items, notes and tags, **Daily** and **Weekly** side by side at the
top, and **One-time** groups balanced across both columns below (click any heading to fold it; it
stays folded), with done counts, reset countdowns, and live in-game status badges (reputation
standing `X/Y`, Engineering/Tailoring profession skill levels, Mooncloth 4-day cooldown with `<4h`
heads-up badge, **AH Craft Profits** on the Daily tab — strictly recalculated **only** when you run
an Auctionator **Full Scan** (never on opening/browsing the AH, keeping CPU and server load zero),
picking up to **10 unchecked** profitable Tailoring/Engineering crafts (1-5 under Daily, 6-10 in the
right column under Weekly; excluding Mooncloth,
dimensional transporters, BoP/long-CD, stale listings, and any profit items you manually checked
today so a new Full Scan refills you back to 10 unchecked crafts while keeping checked items out of
the unchecked pool), displaying **live personal AH metrics** next to every checked or unchecked
profit item (active auctions, # sold today, today's gold profit from tracked AH/vendor mat spend and
reconciled sale mail revenue), flagging **any active auctions undercut** after a Full Scan with the
exact competitor item count and copper amount (e.g. `1 item (-1c)` vs `20 items (-1g)`), and a
**Profit tracker** button right above the profit list that opens a **Daily AH Profit Tracker** chart
(Spent, Made, and Net Profit by day, in game via `/w60 chart` and on the web app), Seal of Ascension
gems 1–3 from bags and bank, raid lockout progress in red/green, already-completed weekly
quests, and this week's **Rank Points** `X/Y` toward the weekly cap). **Hit the Rank Points cap**
ticks itself: the addon reads the game's Rank Points currency (on login, `/reload` and currency
changes, at most once every 2 seconds) and ticks the weekly when this week's points reach the cap;
Diagnostics shows the currency it found, or lists every currency the game has if none is called Rank Points. The daily Soul Shards and mail/AH reminders were removed. Tasks you added on the page sync live via `Board.lua` and show under **My tasks**. Press
**B** on the Steam Deck controller (or **Esc**) to close any addon window.
- **Tick or untick anything.** It's saved straight away and reaches the page when you log out or
  `/reload`. Ticks made on the page show up at your next login. Wherever a tick was made, the newest
  one wins, and a newer game record (a writ turned in, a boss killed) wins over an older tick.
- **Hover a row** for its notes. Writ rows list each writ with a ready-check tick once it's turned in.
- **Hide done** hides what's finished. Drag the window by its edges or title to move it.
- **AH list** shows on every unfinished item that has Auctionator searches (`ah` in `src/items.js`,
  or a custom task added on the checklist page with **Optional: AH shopping list & notes**): it
  makes a shopping list named after the item, for example `JB: Expert writs: Gadgetzan`, with one
  search per name. Each search is the item's plain name, so for a writ it finds both the item and
  the writ named after it. Once the item is done (ticked, or every writ turned in) its button goes.
  Pressing it again rebuilds the list from the checklist, replacing any searches you added by hand.
  At the Auction House, open Auctionator's **Shopping** tab and pick the list. It uses Auctionator's
  public API (`Auctionator.API.v1.CreateShoppingList`); if Auctionator isn't on, or refuses, it says
  why in chat and saves the reason for **Diagnostics**. The same **AH list** button is also embedded
  directly inside your profession window (`ProfessionsFrame` via `C_TradeSkillUI` on `1.60.1`, or
  Classic `TradeSkillFrame` / `CraftFrame`) right below Auctionator's
  `Profit:` line so you can build a component shopping list for any craft in one click. Craft lists
  (this button and the profit tracker's) search each component by its exact name with the count to
  buy already filled in, through Auctionator's `ConvertToSearchString` (plain names with an older
  Auctionator). Lists saved before 1.11.1 had the count on the end of the name (`Mithril Casing 2`):
  it's split off, so they search exactly too. (1.5.0 added
  custom-task AH shopping lists and optional route notes/writ keys in `firebase-rules.json`, `sync.sh`,
  and the addon.)
- Open it from the JB button, the menu's **Checklist** button, `/w60 list`, or a key (or Deck
  button) bound under **Key Bindings → AddOns → Open or close the checklist**.

### On any other character

Most of the addon works on every character you log in with, whatever its class, level or professions:
- **Quest and loot markers:** icons over quest mobs, quest items on the ground, loot bags and their arrow,
  rare mob alerts, the hunt list, the quest mob sound and the minimap quest lines (all described under "On a
  Hunter alt", where they started). Their controls are in every character's checklist header: the sound
  switch, what's being watched, the opacity slider and **Hunt list**. The settings are shared by all your characters.
- **Crafts worth making:** AH Craft Profits for Tailoring and Engineering, and craft-and-disenchant for
  Leatherworking, for whichever of them the character has.
- **Profession routes** (Leatherworking and Enchanting 1-300) show once the character has learned one,
  also on the Warlock (under **Professions**, and not counted in its totals).
- The JB menu, revive picks, AH list buttons, disenchant bag fade and profit tracker.

What a class gets that's its own:
- **Warlock:** the level 60 checklist and page tasks, and the Affliction buff boxes.
- **Hunter:** the 10-20 route and the Hunter buff boxes (next section).
- **Mage:** a checklist with just its crafts and profession routes, and the Mage buff boxes ("On a Mage
  alt" below).
- **Any other class:** the same checklist, and a buffs bar with a Food
  box for the stats that class wants (Strength and Agility for a Warrior or Rogue, spell damage for a
  Priest, any stat food for a Paladin, Shaman or Druid) and the raid buffs it can use.

Only the Warlock's ticks reach the page; every other character keeps its own.

### On a Hunter alt

Log into a Hunter and the addon adapts. The page keeps showing the Warlock.

- **The checklist is a 10-20 leveling route** (`src/hunter.js`, generated into `Data.lua`): the pet
  taming quests, then quest hubs in route order: Mulgore, the Crossroads (two rounds), Ratchet and
  Camp Taurajo, and the move to Stonetalon or Ashenvale at 20.
  - **Counts:** each hub shows how many of its quests to take are done (`Crossroads: first round
    (4/15)`) and the next one. Turn-ins are counted as you make them (`QUEST_TURNED_IN`), and at
    login the game's completed-quest flags are read for the route's quests only.
  - **Ticks:** a hub ticks itself when every quest to take there is done. The pet item ticks when
    you know Tame Beast.
  - **Click a hub** for its quest list: what to take (done ones ticked), where each one is, and what
    to skip and why (elite, a rare drop, Tauren only, not on the route).
  - **Sources:** quest IDs are Forever's, from the Forever quest database (outof.games). A few
    Classic IDs that no Forever source listed are marked *verify*. The take/skip calls are ours: the
    guides list quests without ranking them.
  - **Ticks stay on the Hunter** (`chars[...].checks` and `.qdone`). They never reach the Warlock's
    checklist or the page.
- **Leatherworking and Enchanting 1-300** (`src/professions.js`, generated into `Data.lua`): the
  routes are the "Easiest" plan of Wowhead's Forever leveling planner (its default view at the top
  of each guide, read December 2026 for a Horde character), with its craft counts, "to be safe"
  counts, material totals and IDs. Not the guide's "Tried & Tested in Forever" table further down,
  which is a different, longer route.
  - **Row:** your skill (`Leatherworking (100/300)`, from the skill list read at login and on every
    skill-up), the craft for it with the crafts left (`Gray Leather Boots x5 (98-105)`), and the
    next one (`Nimble Leather Gloves`). At a skill cap below 300 it says which trainer rank to learn next and its level
    (Journeyman 10, Expert 20, Artisan 35). It ticks itself at 300.
  - **Click it** for the next five steps (the one for your skill and four ahead): each with what it
    still needs, what you have in your bags and bank, where the recipe comes from, and the
    planner's "to be safe" count for steps ahead. Enchanting says which rod to make before the
    step that needs it (Copper, Silver, Golden, Truesilver) and counts its materials until the rod
    is in your bags or bank. Then "To buy": the Auction House materials for all five, less what
    you have. Vendor items (thread, dye, salt, copper rods, Motes of Magic) are left off.
  - **AH list** (on the row or the list) makes the Auctionator list `JB: Leatherworking next 5`:
    exact names with the count to buy, through Auctionator's `ConvertToSearchString` (plain names
    with an older Auctionator). Press it again after crafting or buying to remake it.
  - Item counts are read only when the list is drawn, never on a timer.
- **The buffs bar shows Hunter boxes**, following what you know as you level:
  - **Aspect:** casts Aspect of the Hawk, or Monkey before 10. It glows while no combat aspect is
    on, including Cheetah after travel.
  - **Pet:** calls the pet, revives it (also after a relog), and casts Mend Pet once learned. The
    tooltip shows happiness and health.
  - **Pet happiness:** the pet's happiness face (Happy, Content or Unhappy, as on the game's pet
    frame) sits on the box, and the box glows whenever the pet is out and less than Happy. Chat
    says so once when it drops. Forever's `GetPetHappiness` answers nothing, so the happiness also
    comes from the game's pet frame face, or a pet aura named for it. The click casts Feed Pet on
    the best food in your bags it eats: its diet (`GetPetFoodTypes`, which Forever also leaves
    empty, so else the pet family's Classic diet: a Wolf eats meat, a Cat fish and meat, …) against
    a list of vendor and raw leveling foods, highest level first, skipping food 30+ levels below
    the pet. Diagnostics shows what each source answered ("Pet happiness sources: …"). Well Fed food is kept for you. With nothing it
    knows to give, the click starts Feed Pet so you can pick a food. The count is how many foods it
    eats are in your bags.
  - **Ammo:** counts arrows (bow, crossbow) or bullets (gun) you can use, glows under 200, and
    the click equips the best (highest item level).
  - **Agility:** the best Agility elixir or scroll in your bags. It glows only in a raid.
  - **Food:** reads each bag food's Well Fed bonus from its tooltip and eats the one with the most
    Agility, else Attack Power, else Stamina. It skips food above your level and plain food, and
    doesn't glow when you have no stat food.
  - **Raid buffs:** the summary counts Blessing of Might instead of Divine Spirit.
- Diagnostics gets a "Hunter buffs bar" line saying what those boxes found.

### On a Mage alt
**The buffs bar shows Mage boxes** (`MAGE_SLOTS` in `RaidBuffs.lua`), chosen for Arcane. Three are always there:
- **Arcane Intellect:** a box of its own, so it isn't in the raid buffs summary, which counts the other
  five. The click casts it on you. Someone's Arcane Brilliance or a camp's Intellect buff fills it too.
- **Armor:** Frost Armor, then Ice Armor (30), then Mage Armor (34) as you learn them. Any of the three
  that's on counts, so another one you cast yourself doesn't make it glow.
- **Food:** the most spell damage, else Intellect, Stamina or Spirit.

The others join by themselves when they're of use, and go when they aren't:
- **Herb and ore tracking:** once Find Herbs or Find Minerals is on the minimap's tracking menu. Only one
  can be on, so the click switches to the other. It glows with neither on, as after dying.
- **Mana gem:** once you know a Conjure Mana spell. It glows with none of the best gem in your bags; the
  click makes it, then the next one down.
- **Presence of Mind** and **Arcane Power:** once talented. They show their cooldown and never glow.
- **Arcane elixir, Flask of Supreme Power, Wizard Oil:** while one is in your bags or on you.

A spell is found by its Classic ID or by its name in the spellbook. WoW doesn't let these buttons change in
a fight, so a box joins or goes right after it. Diagnostics gets a "Mage buffs bar" line saying what the
boxes found.
- **Minimap quest lines** (any character). WoW draws the tracking dots (Track Beasts and the like)
  itself, so an addon can't put an icon on one dot or know where an untargeted mob is. Instead,
  when you hover dots, under the names the game lists it adds what your open quests want with them:
  - a sword for a kill objective (`Kill Ornery Plainstrider 3/10 · Plainstrider Menace`);
  - a bag for a quest item it drops. The addon learns this the first time you loot one from it (kept
    for every character in `questDrops`). It knows which corpse you looted from the game's loot
    source, so this works without targeting the corpse (gamepad soft targeting); a dead target
    works too. Diagnostics shows the last quest item looted and how its mob was found
    ("Last quest item looted: Kodo Horn from Barrens Kodo (loot source)"). Until then, a word shared by the item and the mob
    (Plainstrider Beak, Ornery Plainstrider) shows the line with "probably drops". A herb or ore node
    with the item's own name also gets a bag;
  - a paw for a "Tame a …" pet quest;
  - a quest mark for any other objective that names it.

  Finished objectives are left out. Objectives written either way round count ("Kolkar Stormer
  slain: 0/6" or "0/6 Kolkar Stormer slain"). The quest log is read again only after it changes,
  and only when something needs it. Diagnostics shows what the last read found ("Quest log read: 5
  open objectives via C_QuestLog: 2 kill, 2 collect, …", with the first objective's exact text). Diagnostics shows the last minimap tooltip read ("Minimap quest
  tooltip: 2 names (…): 1 quest lines").
- **Disenchant fades your bags** (any character). While Disenchant waits for you to pick an
  item, bag slots you can't disenchant fade:
  - **Strongly** when the item can't be disenchanted at all: not an uncommon, rare or epic weapon
    or armor piece.
  - **Half** when it's an uncommon or rare above your Enchanting skill. This uses Classic's table:
    item level 20 needs 1, 25 needs 25, 30 needs 50, … 60 needs 200, 65 needs 225.

  Everything goes back to normal once the spell is cast or cancelled. While it waits, the bags are
  re-checked four times a second, so bags you open then fade too. This works on Blizzard's own bags
  (separate or combined); a bag addon's own frames aren't touched. Diagnostics shows the last
  check ("Disenchant bag fade: 30 bag slots looked at, 22 faded (Enchanting 75); pointer on the lowest of
  8 items, level 24").

  **On a controller** (Blizzard's gamepad interface), its pointer starts on the lowest level item you can
  disenchant, and the D-pad steps only between those: faded slots, empty slots and the bag's own buttons
  are skipped until the spell is cast or cancelled. The D-pad steps by column and row through what's left,
  not in level order. Items in a bag that's folded shut are passed over.
  - It works by marking buttons "skip" with the function Blizzard made for it
    (`SmartNavigation_MarkFrameIgnored`), only out of combat. Blizzard's own code still moves and
    presses, and nothing is bound: the 1.16 Disenchant key did bind one, and WoW blamed the addon for
    blocked gamepad actions. For the same reason, don't hand that code any of the addon's own frames or a
    button to go to (`SetTargetButtonForFrame`, `AddJumpNavigationOverride`).
  - Blizzard's first choice when the bags open is the backpack's icon, so the bag icons are marked too.
    The bags' D-pad grid leaves marked buttons out only when it's made again, so the addon asks for that
    (`RefreshButtonGroups`) each time the marks change and when they come off. Until 1.26.3 it did neither.
  - `/w60 pointer` switches this part off or on; the fade stays.
  - Diagnostics says why when it doesn't move: switched off, gamepad interface off, pointer not in the bags, or
    the marks not taken by this client. "Disenchant pointer, last tries" keeps how the last five went.
- **Icons over quest mobs** (any character, `Hunt.lua`). WoW: Forever won't let an addon place raid
  markers, and there are only eight. An addon may draw its own art on a nameplate, though, so every mob
  your open quests want gets one by itself: no key, no targeting, any number of mobs, in combat too.
  (Up to 1.17.0 a "Marker key" also placed WoW's raid markers; 1.18.0 removed it.)
  - **What it shows:** a sword (kill it), a bag (it drops your item), a paw (tame it) or a quest mark,
    with how many are left (`4`, or `4?` for a guess), and a beam of light standing on it so it can be
    picked out of a crowd. It keeps its size and brightness however far or hidden the nameplate is.
  - **Green** border and glow: in range of your attacks (a Hunter's Auto Shot, or Raptor Strike up close; a
    Warlock's Shadow Bolt; one or two basic attacks for each other class, once learned).
    **Grey**, no beam: another player tapped it.
  - **Which mobs:** names in kill objectives and learned drops first, then what the mob's own tooltip
    lists (`C_TooltipInfo.GetUnit`: this covers "Centaur slain" and drops nobody has looted yet), then the
    game's yes/no (`C_QuestLog.UnitIsRelatedToActiveQuest`), then a guess from a shared word. Once
    tooltips have been seen to list drops (`tipQuests`), a guess the tooltip doesn't back is dropped.
  - **Hidden names:** Forever can hide who a mob is from addons in combat and in dungeons. A mob
    recognised before that keeps its icon and its count; one that appears after waits until combat ends.
  - **Nearby list:** a small list on screen of what's around you, also behind you: `Kolkar Stormer x3
    4 left · in range`. Click a name to hunt it, the title for the hunt list; drag the title to move it.
  - **Marker opacity:** a slider at the top right of the checklist, 10% to 100% in steps of 5 (drag
    it, or use the mouse wheel), with a sample icon beside it. It changes the icons and beams over quest
    mobs, quest items and loot as you drag; hunted and rare mobs stay fully solid.
  - **Rare mobs** outdoors get a blue "RARE" beam, a sound and a banner.
- **Tools window** (any character: **Tools...** in the JB menu, `/w60 tools`, or a right-click on the flag
  beside the minimap button). Every tool has a switch there and starts on.
  - **Flag this:** the little flag beside the minimap button (also a key, "Flag this for Claude", or
    `/w60 flag`). One press saves where you are, your target, your group, what the addon was showing, its last
    chat lines and the errors so far. The last eight go to the page's Diagnostics with the next `/reload`.
  - **Rumble alerts:** three long shakes for a hunted mob, two for a rare, one soft one when you're over 40
    yards from loot you haven't taken (outdoors), a quick patter when your pet gets less happy or ammo drops
    under 200 (while the buffs bar is shown). WoW can't say whether anything shook, so the window has test
    buttons and "Felt it" / "Nothing".
  - **Loot roll advice:** beside a Need/Greed popup: NEED when it looks better than what you wear, with the stats
    it goes by; else GREED; and what it sells for (Auctionator, vendor, disenchanting). "Better" is a rule of
    thumb: stats added up with weights per class. Trinkets aren't judged.
  - **Tags on bag items:** SELL, AH or DE, whichever pays best. No tag means keep it: upgrades, tools,
    trinkets, consumables, materials your recipes or profession routes use, and greens without an auction price.
    The AH has to beat the vendor by 30% and 5 silver. DE needs enough Enchanting on that character. "Keep the
    item I'm pointing at" (a key, or `/w60 keep`) takes the tag off an item for good.
  - **At a vendor:** grey items are sold through WoW's own "sell all junk" (chat says how many), then
    what's tagged SELL is dropped on the vendor one at a time (chat names each). SELL is only ever gear. At most ten
    a visit, so all can be bought back. Never sold by itself: anything blue or better, quest items, gear in a saved
    set, resistance gear, anything enchanted, unique, of an armour set or with a "Use:", "Equip:" or
    "Chance on hit:" line, anything whose tooltip can't be read, mail you can wear from level 40, what you keep. It stops when the window
    closes, a fight starts or you're holding something. The gamepad pointer steps only through SELL items still there.
    If another addon also sells junk (Easy Controller does, under Home > Automation), switch one of the two off.
  - **Places** (`/w60 places`): where rares, chests, herbs, ore, blue or valuable drops and quest givers
    were, and where you died. Click one and an arrow at the top of the screen leads back. "Mark this spot" adds
    your own. A place is where you stood, as WoW gives addons no other position, and none in dungeons. Up to 300, shared
    by your characters; they stay on the Deck.
  - **Beacons on herbs and ore** (`/w60 dots` switches it, any character with Find Herbs or Find Minerals on): a beam
    of light on the nearest one you've come near, up to 200 yards off (further away it's only remembered).
    - **How it finds them:** with a gamepad WoW picks what Interact would act on, up to 20 yards ahead, and tells addons. If
      that's a herb or ore, it's marked at once. How far off it is isn't said. The step that brings it into reach is the best
      clue (about 5 yards), so expect the mark to be a yard or two off.
    - **Picked:** it goes when your Herb Gathering or Mining cast finishes, or when the loot window says where the loot is from.
    - **They stay** for 45 minutes, also when you walk off or switch tracking (those get small pins on the minimap too). One goes
      when you look right at its place from close by for six seconds and WoW finds nothing there. That's
      only counted with the controller in use: with the mouse, Blizzard switches its Interact back and it finds little.
    - **One beam at a time:** on the thing's nameplate while it has one, else on WoW's own map pin, with WoW's distance under it.
      Whenever that beam isn't really on the screen (a map pin of your own, WoW's pin without a place yet, behind you, or so near
      that WoW thinks you've arrived) an arrow with the distance shows the way. In 1.28.3 there could be neither, which looked
      like the beacon flickering off or vanishing.
    - To clear one, click it in the Nearby list. (`/w60 dots clear` drops all marks.) Diagnostics has a "Dot beacons" line. Nothing in dungeons: WoW gives no position there.
    - **Not from the minimap's yellow dots:** 1.28 asked the minimap what they are (`Minimap:UpdateMouseoverAtPoint`), 148 ways
      and hundreds of looks a session. In the real game only the real mouse gets an answer, never an addon, so 1.29.0 took it out.
  - **This session** (`/w60 session`): gold and experience an hour, best drops and best spot. The page shows the
    last five sessions per character under **Last session**, with the spots that paid best and what killed you.
- **Mage Portals** (any character: the **Mage Portals** button in the checklist window and the JB menu, or `/w60 portals`).
  Finds a mage for a portal between Orgrimmar, Undercity and Thunder Bluff, or a mage's customers. It's an addon of its own,
  in [`mage-portals/`](../mage-portals/README.md), opened from here while it's being tried out. The button says "on" while it's looking.
  Its log (`diag.portals`) goes to Diagnostics under "Mage Portals:" at every log out or `/reload`, last six searches first.
- **Hunt list** (any character, kept per character; up to eight names). For a named mob you're after:
  - **Rare beasts to tame** (Hunters): the window lists the ones in the zone you're in, green when you're high enough to
    tame them. Click to hunt, or **Hunt them all** for those you can tame now. WoW has no such list for addons, so
    `Rares.lua` holds one put together from four Forever fan databases (December 2026); it can be wrong in places.
  - **Add one:** `/w60 hunt <name>`; "Hunt my target" (in the window, `/w60 hunt target`, or a key under
    JB Warlock Sixty in Key Bindings; it takes your target, soft target or mouseover); a click in the
    Nearby list; or a click on a suggestion in the window (quest kills, a single named mob first, then
    known droppers, then mobs seen lately). `/w60 hunt`, **Hunt list...** in the JB menu and **Hunt list**
    in the checklist open the window; `/w60 hunt clear` empties the list. A friendly NPC works too.
  - **When it's near:** an alarm of its own (twice; choose from three), a purple flash and banner, a big
    pulsing skull with "WANTED", a taller beam, and a line from the middle of your screen to it. In
    combat too. When it comes into range: a second sound, the banner again, and it turns green.
    Once per mob, again only after five minutes away.
  - **Past nameplate range** a hunted mob is only noticed if you target it or point at it.
  - The window has the settings: icons, beams and lines, Nearby list, rare alarm, quest items on the ground, loot bags, icon size, alarm sound.

- **Quest items on the ground** (any character): the same bag icon, count and beam over a herb, crate or
  other object an open quest wants, such as Serpentbloom.
  - **One at a time, close by, in front of you.** WoW gives an addon no list of objects around you. It
    names only the one its Interact feature would pick (the "soft interact" target), and shows a nameplate
    to draw on only for that one. So the marker sits on the nearest one you're facing, and moves on to the
    next as you do.
  - **Which objects:** one with the quest item's own name; one you've looted the item from before (learned
    like mob drops); one whose tooltip lists the objective or that the game says counts for a quest; or a
    shared word (`7?`). In a dungeon, where WoW can hide its name, the game's yes is enough: with one
    collect objective open it's taken for that one.
  - **It never shows an exclamation mark:** a quest object it can't match to an item still gets the bag.
- **Loot bags on bodies and chests** (every character): a pale bag for whatever you could loot. **Off until you
  switch it on:** tick **Loot tracking** in the JB menu (right-click the minimap button), or the same switch in
  the hunt list window. Your choice is saved for all your characters. Quest item, herb and ore markers don't depend on it.
  - **Which body:** the one your Interact button would pick, else your target once it's dead (so also one
    you shot from a distance). The game says whether it has loot for you, with the same check Blizzard's
    own gamepad Interact button uses (`UnitHasLootInteraction`, else `CanLootUnit`). The bag turns green once the body is
    in reach, and goes when it's empty.
  - **Where the marker goes** (quest items and loot): on the thing's nameplate if WoW gives it one, else in
    the middle of the screen, above your character, with its name and no beam ("Loot: Kolkar Drudge",
    "Serpentbloom 7"). With a gamepad WoW gives none out in the world: Blizzard's gamepad code keeps
    `SoftTargetNameplateInteract` at 0. Not mid-screen while you're fighting.
  - **Over the body in a dungeon** (1.29.3): WoW says no positions there, so the beam can't stand on a body. Instead the addon
    sets `SoftTargetNameplateInteract` to 1 while you're in one, so what your Interact button would pick (in front of you,
    up to 20 yards) gets a nameplate with the bag on it. Bodies you aren't facing still share the bag mid-screen. It's
    set with `SetTempCVar`, as Blizzard's gamepad code does (never saved), out of combat only, and put back outside. If WoW blocks
    anything afterwards it's never set again (`bodyPlatesOff`) and the bag is mid-screen as before.
  - **Bodies you aren't facing** share one bag mid-screen, out of combat ("Loot: Kolkar Drudge +2"), and are
    counted in the Nearby list ("Kolkar Drudge x2 · loot"). The game's `UNIT_LOOT` event says which bodies
    have loot for you, wherever you look or stand. As a fallback, mobs you targeted, or whose nameplate went
    during a fight, are asked about once a second. One with loot is kept for ten minutes after WoW last said so (from
    over 40 yards off its "no loot" isn't believed: it may only mean you're too far away), others for three.
  - **One marker at a time** (1.29.0) for everything you can pick up, beacons on herbs and ore included. First what you face or your dead
    target, else the nearest loot within 60 yards (or nearer than the nearest herb), else the nearest herb or ore. It's a
    bag, a beam or an arrow, never two of them, and "+2" on it counts the other loot. The Nearby list has them all, herbs and ore
    as "Silverleaf · herb"; click a row to clear it, its beacon and waypoint included. The simulator counts the markers on every frame of the beacon tests.
  - **Over the body itself** (1.29.0): the nearest one from 8 to 150 yards off whose place is known gets the bag and a beam standing
    where it lies, on WoW's own map pin, also while you fight. Whenever that pin isn't on screen it's
    the bag mid-screen again, with its arrow. It's as exact as the place is (below). Not in dungeons. "Light beams and lines" switches it off.
  - **Chests, herbs and ore you turn away from** (1.29.0) stay too, for fifteen minutes (three in a dungeon): in the Nearby list, and on
    the same bag and arrow, unless they have a beacon. WoW tells an addon about one only while its Interact is on it, so
    you have to have faced it once, near enough for WoW to say it can be looted. It goes when you loot it, click its
    row, or look right at its place for six seconds and WoW finds nothing there.
  - **In a group** a body with loot isn't always yours (group loot gives each body to one member first), and WoW
    doesn't document whether `UNIT_LOOT` and `CanLootUnit`'s "has loot" mean loot for you or for anyone. A bag
    goes by "has loot", near or far. (1.23.0 also wanted its second answer, "can loot", but in a real dungeon
    that said no for 7 of the 12 bodies the player then looted: it's about being close enough.) A body
    that gets loot for you later gets its bag then. If WoW refuses ("You don't have permission to loot that
    corpse"), that bag goes until the game says something new about the body. On your own nothing changes.
    Diagnostics' "Loot in a group" line counts what WoW answered for each body and whether you looted it or were
    refused, or it was emptied without you (which would mean "has loot" covers other members' loot too), to
    check these rules against real groups. It keeps your last group session.
  - **The arrow** is a solid one lying flat, seen from behind and above like your character: pointing up the
    screen (small tip) is ahead of you, pointing down (big tip) is behind you. It turns as you do, up to 30
    times a second (0.03 ms each in the simulator), and is drawn from plain quads (`SetVertexOffset`), no image.
  - **Where the body is, about:** WoW doesn't tell an addon where a mob or body lies, only where you are and
    which way you face. So once a second while you fight your target, and at each spell, the addon notes the way
    you face and how far range checks say it is (in steps of 5 yards, up to 40). The last good note before it
    dies is the spot, and it isn't moved after that. The arrow points there, with "~25 yd" beside it. Expect it to
    be some yards off. Under 8 yards there's no arrow; over 300 yards from where you stood, there's no bag.
  - **Correcting the direction** (1.24.0): the first spot is straight ahead of where you faced, but you can shoot
    something well to your side, and then it's off by that angle. After the fight WoW gives two more clues: the
    moment your dead target is within 28 yards, and the moment its Interact picks the body in front of you. Each
    time every spot at that distance is weighed (the distance you shot from, the side you faced, the way you walk
    or face now) and the best one replaces the first, unless the first fits about as well. In a simulation of
    kills from 30 yards at up to 45 degrees off, walking to the body, the average error went from 37 to 12
    degrees; walking somewhere else it stays about the same. The arrow counts from the way your *character*
    faces: WoW doesn't tell an addon where the camera looks.
  - `/w60 aim` switches the correcting off or on. Diagnostics' "Loot arrow" line keeps the last 12 bodies you
    looted from further off: how many degrees the first spot was off, and after correcting.
  - **Click a loot row in the Nearby list** to stop tracking it: every body or chest that row stands for loses its
    bag and arrow, until `/reload`. (Clicking a mob still hunts it.)
  - **If WoW can say how far the body is now** (it's still your target), that wins. When the two can't both be
    right the arrow goes, and only what WoW says stays: "within 28 yd" or "over 28 yd".
  - **Not known where it lies** (your pet killed it, say): once you've walked off, the arrow leads back to where
    you stood when it died, as in 1.19.0, with no number.
  - **No arrow, just the bag:** in dungeons (WoW doesn't say where you are). Diagnostics' "Interact target" line
    ends with the last target's distance, or that WoW doesn't say.
  - **The bag comes first.** The arrow and the distance are extras: if WoW refuses either, that one is switched
    off until `/reload`, the reason goes to Diagnostics, and the bag still shows. (In 1.19.1 the arrow used
    drawing sublevels WoW doesn't have, and a failure there took the bag with it.) Which bags show never
    depends on them.
  - **Chests and other objects:** WoW doesn't tell an addon a chest from a mailbox, so it goes by the game's
    loot check, a loot, herb or ore cursor, and names like chest, footlocker, crate, barrel or clam. It
    learns the name of anything else you loot for every character (`lootPlaces`). Fishing doesn't count.
  - **It only watches.** 1.18.0 also raised WoW's `SoftTarget*` settings. Each such write runs Blizzard's own code on the
    addon's account, and WoW can then block that code, with errors until `/reload` (other addons' authors
    report the same). So 1.18.1 writes none of them (since 1.29.3 one, only in dungeons: above), doesn't touch Blizzard's nameplate frames, and puts
    back what 1.18.0 raised (`itemCvars`) at the first logout or `/reload`.
  - **No error may get out** of an event handler: WoW's error window then opens on the addon's account, and with a gamepad
    that window takes the controls, after which WoW blocks Blizzard's own buttons until `/reload`. That's the likely cause of the
    blocked buttons in the log of 2026-12-26: looting in a dungeon compared a name WoW hides (fixed in 1.29.3).

  Diagnostics' "Hunt" line says how many icons were drawn, how many were on ground items and loot, WoW's five interact settings, the last alarm, whether tooltips list kills
  and drops on this client, and anything WoW refused. The "Interact target" line says what WoW reported
  about the last object and the last body, and where its marker went. Nothing runs until a wanted mob is near; then one
  check five times a second (0.06 ms with 40 of them in the simulator).
- **Quest mob sound** (any character, on/off in the checklist header): a short ping when a mob your open
  quests want comes near: its nameplate appears (turn on enemy nameplates), or you mouse over, target or
  soft-target it (the Steam Deck's gamepad targeting). Kill, tame and other objectives count, and so do
  quest drops, learned or "probably" (most Barrens quests are collect quests, and a drop is only learned
  once you loot one). Once per mob, none in combat, at most one every 3 seconds. Never for your pet,
  another player's pet or a unit you can't attack (a tamed pet keeps its creature's name, "Sunscale
  Scytheclaw", until you rename it).

  **Nameplate range:** mobs are noticed by their nameplates, so the first time you open the in-game
  checklist after logging in (or `/reload`), out of combat, the addon raises WoW's `nameplateMaxDistance` to
  the most the game takes. It asks for 80 yards, then 60, then 41, keeps what the game reports, and never
  lowers it (Classic Era caps it at 20, TBC/Wrath Classic at 41, retail at 60; Forever's cap shows once it's
  tried). It's one change per login, and none if the range is already there.
  - **Chat always says what came of it**, once per login: set to the max (and what it was), already at the
    max, refused by WoW, or not possible in combat (then open the checklist again after the fight).
  - **The readout** at the right of the checklist header shows the range as the game has it now, and follows
    changes while the window is open: "Nameplates: 41 yd (max)" in green, or orange when it's below the most
    this client is known to take. Hover it for what last came of raising it. Diagnostics also shows the
    range you logged in with.
  - **Enemy nameplates off:** the readout says "Nameplates off (V)" in red. The addon switches them on once,
    ever, at logout; turn them off again (V) and they stay off.
  - It isn't done by itself at login because a setting an addon writes runs Blizzard's own code on the
    addon's account, which can cause errors until `/reload`. 1.19.0 and 1.19.1 only did it at logout, and WoW
    seems to put the range back at login.

  Next to the on/off, the header says what's being watched ("Watching 5 objectives · 9 mobs
  near, 7 wanted"), or in red that the quest log read nothing. Hover it for each objective and which
  mobs drop its item, and a hint when no mob has come near yet (enemy nameplates off).
  Diagnostics shows the same counts ("Nearby quest mobs: 9 mobs came near, 7
  quest mobs, 5 sounds; last: …"); it's saved when you log out, too.

### Craft and disenchant (Leatherworking)

A leatherworker's version of AH Craft Profits, at the top of its checklist, on any class: leather crafts that are worth more as
shards than their materials cost, for **10 of each** (`Disenchant.lua`).

1. Open **Leatherworking** once, and again after learning a recipe. The addon reads your armour and weapon
   recipes and their materials from the game (soulbound ones too).
2. Run an Auctionator **Full Scan**. That's the only time prices are worked out (`/w60 profit` does it by hand).

- **Each row:** what 10 cost (each material from the AH or a vendor, whichever is cheaper), what the shards
  sell for after the 5% cut, the profit, and how the shard sells. **AH list** makes the shopping list for 10.
- **Best mix** names the best craft for each different shard (up to three), so one shard isn't flooded.
- **What an item gives:** the 24 crafts from the Reddit guide JB picked use the shard its author got (Small
  Radiant, Large Radiant or Large Glimmering). Anything else goes by item level: blues always one shard, greens by the
  Warcraft Wiki's chances for dust, essence and shard. For greens the row's notes say what an unlucky batch makes.
  Those tables were written for Classic; nobody has published measured ones for Forever.
- **Not learned yet:** a craft from the guide that would pay is listed too, marked as such.
- **Sells whole for...** shows when the item itself would bring more than its shards.
- **Prices** are the lowest listing in the last scan (a price that spiked counts for at most 115% of its
  recent average), so buying 200 leather can cost more, and selling 10 shards can bring less.
- The **Profit tracker** books a sold shard at what its cheapest craft cost.

### The menu (right-click)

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
- **Checklist** opens the checklist window.
- **Loot tracking** (on/off, off to start with): see "Loot bags on bodies and chests".
- **Raid buffs bar** (on/off, `/w60 buffs`). A vertical column of clickable boxes on the left edge of
  the screen tuned for an Affliction Warlock in Forever: **Flask of Supreme Power**, **Elixirs** (Elixir of Shadow
  Power, Greater Arcane Elixir, Elixir of the Phalanx and any one of the five with +2% crit: Owl, Sages, Whale, Mongoose or
  Grizzly. "2/4" are on you, red with none or one, yellow with two or three, green with all, and the shortest time left in the
  corner. Without the raid buff itself, Owl also counts as Arcane Intellect in the raid buffs box, and Sages or Whale as Divine
  Spirit. Hover over it and a row opens to the right, in a fight too, with a box to
  click for each: bag count, time left, green on you, yellow under 5 minutes, red missing. A click on the box itself drinks
  the first one missing that's in your bags; in a fight WoW keeps that choice as it was when the fight began),
  **Demonic Sacrifice**, **Demon Armor** (the best rank you know; what WoW answers to a click on
  either of these two is kept in the log, the last 12), **Major Spellstone** (with none in your
  bags it casts Create Spellstone; with one, it applies it to your main hand like Wizard Oil. Any
  bag item named "…Spellstone…" counts, whatever its item ID, and Diagnostics shows which stone it
  found), **Wizard Oil**
  (applied straight to main hand. A weapon can hold the oil and a spellstone at once on Forever, so each
  box shows its own timer. The addon tells them apart by the weapon tooltip, else by the enchant's ID,
  which it learns from the box you clicked just before it appeared, else by its type (imbue or
  temporary); Diagnostics shows "Main-hand enchant: …"), **Food (Well Fed)**
  (reads each bag food's Well Fed bonus from its tooltip and eats the one with the most Spell Damage,
  such as Baked Salmon or Nightfin Soup, else Intellect, else Stamina, else Spirit. Hover to see
  which food; Diagnostics shows "Food box: …"), **Soulstone**
  (tracks target + 30-minute cooldown), **Healthstones** (below), and a color-coded **Raid group buffs**
  summary (`X/6`, green/yellow/red; hover to see which raid buffs—including variants like Arcane
  Brilliance, Prayer of Fortitude, Gift of the Wild, and Greater Blessings—are present or missing,
  and click to post any missing buffs to raid chat in a raid, party chat in a party, or a thank-you there when you have them all). A line filled by another spell names it:
  `+ Arcane Intellect (Arcane Brilliance)`.
  **Healthstones** (1.33.2, `Stones.lua`, Warlock only), between the soulstone and the raid buffs. Solo: a green 1 in the corner
  with one in your bags, a red 0 without, and a click makes one. In a party or raid of any size, not in a battleground,
  it shows how many have a Healthstone ("3/5") and glows until everyone does: red, yellow with two (or a quarter of a big
  raid) still missing, then green.
  Everyone is owed one from the start; you count while
  one is in your bags, the others once a trade with your stone went through (or WoW says they have one already).
  - **Click** with none in your bags: Create Healthstone. With one: it targets the nearest player you owe, opens the trade
    and puts the stone in; you press Trade. In a raid WoW gives no positions, so "nearest" goes by steps: trading range,
    28, 40 yards, further. Too far to trade: it targets them and says so.
    When somebody's game doesn't answer, WoW keeps the request open and refuses every other trade ("You are already trading"),
    so it's taken back: asked once more after 1.5 seconds, given up after 4, and the next click goes to someone else first.
    The log keeps the last 20 clicks, step by step (`diag.trades`).
  - **Hover over it** for a list of everyone: `+` has one, `-` needs one, `x` skipped (two columns with more than 20). It stays while the cursor is on it. The
    count is kept over a `/reload`, and cleared when you leave the group.
  - **Click a name** to skip them (another warlock looks after them): not counted, not traded, their uses ignored. A whisper
    tells them. "Healthstone please", or something like it that names the stone, whispered or in group chat puts them back, and so does
    clicking the name again; another whisper says they're back on the list. Where WoW hides chat from addons (`InChatMessagingLockdown`: dungeons and raids, says
    Blizzard's documentation) a reply can't be read, so there it takes the click.
  - **Right-click** with someone in the group targeted: they need a new one (or have one after all).
  - **Someone uses theirs:** after a fight the box glows again and chat names them. Addons can't read the combat log on Forever, and
    WoW hides what other players cast (1.30.2 tried: 74 of 74 hidden). What they may read out of combat is WoW's own
    **Damage Meter** (Settings, Advanced Options; the tooltip says so when it's off): this looks for a Healthstone among
    each member's heals in its newest four fights. During a fight it's hidden, and a use outside a fight probably isn't in it.
    Each of them gets a whisper, once per group: what it healed, and that you'll bring a new one. WoW blocks messages from
    addons during a boss fight, so if you're out of it early (dead, say) the whisper waits until the boss is done.
    When in the fight it was used can't be known: the meter has only totals and is hidden during a fight (1.31.0 looked, in 12
    fights). `diag.timing` has when you used your own, in the last 12 fights with one.
    Diagnostics' "Healthstones" line has what the meter gave and how the chat went.
  - **Intro:** the first trade click in a group posts one line to party or raid chat: how many players are tracked and how many
    soul shards you have. The environmental message is only posted by its own line in the list. Texts: `INTRO`, `PLANET`,
    `SKIPPED`, `BACK` and `thanks` in
    `Stones.lua`. A line in the list switches all these messages off and on.
  - **Clicking the box** closes the list, so it doesn't cover the trade window. Hovering over the box again brings it back.
  - **Ready check:** a line in the list tells the group you're still handing them out: how many have one, how many still need
    one, and your soul shards. Once everyone has one it says that instead.
  - **Goodbye:** the list's last line posts a thank-you with this group's totals (uses and health restored), congratulates
    whoever used the most (not you; as many: who got more health out of them), and switches the tracker off for this group: the box is like solo, and nobody is thanked or counted. The list then has a line to switch it back on;
    another group starts with it on.
    It also asks for a review. For two hours, what those players answer is kept in `opt.hs.reviews` (the last 300, with the total
    for the average): stars from a whisper or the group's chat ("5 stars", "five stars", `*****`; in a whisper also "4/5",
    "9/10" or just "5"), and words from a whisper that's about it ("feedback", "suggestion", "addon"...) or follows
    fewer than 5 stars. Other whispers aren't kept. One review per person and goodbye. The page's **Healthstone reviews** panel
    shows the average and the newest 30 (`diag.reviews`). WoW hides chat from addons only during boss fights, says 1.31.0's log; a review can't be read then:
    `diag.chat` counts messages read, hidden and sent by kind of place (never their words), `diag.locks` has when WoW's restrictions
    went on and off, and `diag.asked` how many whispers came after the last goodbye and how many were kept.
    A group is known by its leader: people joining, a party turned into a raid or the group built up again doesn't bring the
    intro back, for four hours after you were last in it, and passing lead on doesn't either. In groups you lead yourself
    it's ten minutes, as they'd all count as the same one.
  - `opt.hs` in the saved data keeps, for good, what your Healthstones healed (uses, total, best, per player ID) and which
    player IDs have seen the intro (the last 600 met).
  - `opt.hs.saves` logs the fights where at least five people used a Healthstone, whoever made it: probably lost without them. Each
    has the time, how many used one and how many of those were yours, what they healed, how long the fight was, the group's size,
    the zone and the fight's name (the last 300, and a total). Only kept, for the sustainability numbers later on: no message
    uses it yet. Diagnostics has the total.
  - `opt.hs.bosses` logs each boss fight in a tracked group: won or lost (WoW says so), how long, how many used a Healthstone (and yours),
    what they healed, how many died. A close call that was a boss fight knows how it ended too.
  - `opt.hs.deaths` counts deaths, and logs those with an unused Healthstone from you (or your own in your bags): who, how far into
    the fight, which fight. Once per person and fight. The newest of these go to the upload (`diag.bosses`, `diag.deaths`,
    `diag.saves`) without player IDs.

  **Camp buffs** (on every character): a Forever camp object's buff doesn't stack with one class
  buff, so it fills that buff's line, naming the benefit with its stat under it
  (`+ Power Word: Fortitude · First Aid Kit (camp)`, then `Stamina increased by 8.`), and counts
  toward `X/6`: First Aid Kit
  for Power Word: Fortitude, Incense Candle for Arcane Intellect, Faction Banner for Divine Spirit,
  Enchanted Lute for Mark of the Wild, Fish Bowl for Blessing of Kings, Mana Well for Blessing of
  Wisdom, Lodestone for Blessing of Might (on a Hunter). A camp buff that fills none of the six
  (Sharpening Wheel's Strength, Camp Chair's crit, Lodestone on a Warlock) is listed under them with
  a gold star and what it does. Guides don't give the buffs' names in game, so a camp buff is
  recognised by its known spell IDs or by name, and what it covers is read from its own tooltip
  (the stat it raises). Forever's **Camp Benefits** buff holds several benefits, one a line in its
  description ("First Aid Kit: Stamina increased by 8."), so it's split into those benefits, each
  covering its own raid buff or listed with a gold star. Diagnostics shows the camp benefits seen
  and what each covered.
  Consumables show bag counts (total charges across bottles for Wizard Oil), active buffs show
  radial cooldown sweeps + remaining duration, and missing or <5m buffs pulse gold (Flask & Elixir
  glow only while in a raid group). Left and right click do the same thing on every box, both on the press with WoW's "cast on key down" setting (else both on release; the game's secure buttons only act on that half of a click). Shift-drag a box, or drag the bar's edge or header, to reposition it (Shift+click does nothing on a box); `/w60 buffs debug` lists active buff
  names and spell IDs.
- Other commands: `/w60 list` (checklist), `/w60 menu`, `/w60 tools`, `/w60 flag`, `/w60 keep`, `/w60 places`, `/w60 dots`, `/w60 session`, `/w60 hunt` (hunt list), `/w60 revive` (a test run), `/w60 ah`
  (the Auctionator lists of every unfinished item that has one), `/w60 buffs` (toggle the raid buffs
  bar).
- Pressing **B** on the Steam Deck (`PAD2`) or **Esc** closes the checklist, JB menu, and picker
  directly without adding them to Blizzard's `UISpecialFrames` list (keeping zero Blizzard UI taint).

If WoW ever shows "WarlockSixty has been blocked from an action only available to the Blizzard UI",
press **Ignore**; nothing breaks. The addon saves which function was blocked, and what JB did just
before it, under the checklist's **Diagnostics** after your next `/reload`, and says it in chat. Paste
that to Claude to get it fixed.

Up to 1.2.0 it popped up every few minutes for JB. JB's Diagnostics confirmed the cause: WoW blocked
`Frame:UnregisterEvent()` on every login and zone change, where the addon switched WoW's combat log
feed off outside Blackrock Spire (a fallback for spotting Drakkisath's death); newer WoW clients
restrict the combat log for addons. 1.3.0 doesn't use the combat log at all; boss kills come from
`ENCOUNTER_END` and `BOSS_KILL`. The simulator checks nothing registers for it, and that logging in
or changing zone in and out of a dungeon unregisters nothing (it fails on 1.2.0's code).
If the popup comes back, Diagnostics names the function.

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
   - `Rules.lua` is the page's reset and tick rules in Lua (a test runs both and compares);
   - `Checklist.lua` is the in-game checklist window;
   - `RaidBuffs.lua` is the vertical Affliction Warlock raid buffs bar (`/w60 buffs`);
   - `JB.lua` is the minimap button, menu and revive helper;
   - `Disenchant.lua` works out which leather crafts to disenchant;
   - `Hunt.lua` draws the icons over quest mobs and runs the hunt list; `Rares.lua` has the rare beasts by zone;
   - `Tools.lua` is the tools window, Flag this and rumble; `Worth.lua` roll advice, bag tags and selling greys;
     `Places.lua` the remembered places; `Dots.lua` the beacons on herbs and ore; `Recap.lua` the session recap; `Stones.lua` the group's Healthstones;
   - `Shopping.lua` makes the Auctionator lists for items with `ah`;
   - `Data.lua` is **generated**: don't edit it. Change `src/items.js` and run
     `node game-checks/tools/addon-data.mjs`;
   - `.toc` and `Bindings.xml`.

   You can also edit `addon/sync.sh`. A new addon file goes in the `.toc` and in `DECK_FILES` in
   `tools/addon-manifest.mjs`.
2. Bump `local VERSION` in the `.lua` **and** `## Version` in the `.toc`, plus the **Deck addon**
   pill in `index.html` (and `SYNC_VERSION` if you changed `sync.sh`).
3. Run `node game-checks/tools/addon-manifest.mjs` to rewrite `addon/version.json` (file list and
   sha256s).
4. Run `lua5.1 tools/addon-sim.lua addon/WarlockSixty tests/fixtures/savedvariables.lua` from
   `game-checks/` **after** bumping the version (the fixture records it). On Windows, run it in WSL.
   It plays the addon through a session against a fake WoW API: writs and kills, the
   JB menu, dying and coming back, revived in combat, switches off, the checklist window (ticks from
   both sides, folding, Hide done), the Auctionator list, AH sales arriving in every order (see
   "How AH sales are counted"), WoW's secret values, and bursts of events (a raid frame's worth of
   aura and cooldown updates must refresh the buffs bar once, not 40 times). It stops at the first
   check that fails.
5. Run `node --test game-checks/tests/*.test.js`. It fails if:
   - the versions disagree;
   - `version.json` or `Data.lua` is out of date;
   - the checklist expects an event the addon never records;
   - the simulator fails or the fixture is stale, or `Rules.lua` disagrees with `model.js`. These
     are skipped where Lua 5.1 isn't installed (CI installs it, so they always run there);
   - `sync.sh`, run in a scratch home, doesn't write the page's ticks correctly, or the update-now
     listener misbehaves (skipped without python3).
6. Open a PR, then merge.

After Pages publishes, the Deck picks the update up by itself. It checks a few minutes after boot,
every 6 hours, and whenever the game saves, at most once every 5 hours.

The same update also installs [Mage Portals](../mage-portals/README.md), listed last in `DECK_FILES`. It has its own version, so
"addon X" in the messages is always Warlock Sixty's.

How the Deck installs an update:
- It downloads only the files whose sha256 changed, and checks each one against `version.json`
  before moving it into place. If Pages is halfway through a deploy, it retries later.
- The addon reloads the next time you log in or `/reload`.
- If the checklist page shows "Addon X is published; the Deck has Y", the Deck hasn't picked the
  update up yet.
- To install it now, run `~/.config/warlocksixty/sync.sh update` in Desktop Mode.

## How AH sales are counted

A sale can be heard about four ways, in any order and some of them repeatedly: the "A buyer has been
found" chat line (WoW sometimes hides it as a secret value), the auction showing as Sold while the AH
is open, the 1-hour temporary invoice in the mailbox, and the delivered sale mail with the exact
money. The addon keeps one record per sale (`ahSales`, kept for up to 3 days):

- a signal joins the oldest record of the same item that hasn't had that kind of signal yet, so two
  identical sales stay two sales;
- each record keeps its best amount (mail > temp invoice > Sold listing > chat estimate) and books
  only the change into the day (`ahDays`) and today's item totals (`ahItems`), so seeing a signal
  again never counts a sale twice, and a late mail for yesterday's sale only fixes yesterday;
- sale mails already counted are remembered in `ahMail` by item, amount, count and expiry time, and
  forgotten once they expire or have been missing from two mailbox visits. Not by buyer: WoW gives a
  mail's buyer as "" until its invoice loads, so up to 1.9.0 (which keyed on the buyer) every sale
  mail was counted twice. 1.9.1 takes those extra sales back out of the saved days once, at login,
  for every doubled mail still in the mail index (until it's been gone from two mailbox visits):
  each day's Made and sale count exactly, and each item's profit under the name it was booked
  under. Where both copies' records were already pruned, the item's profit uses the cost booked on
  its nearest remaining sale (or today's estimate), so it can be off by a little; the day's totals
  can't. The simulator checks all of this.

Money spent at the AH (and on craft reagents at vendors) is the day's **Spent**; the page's profit is
Made − Spent. It is AH trading profit, not your gold: it doesn't include the gold you started with,
repairs, training, or anything bought away from the AH that isn't a tracked craft reagent.

## When a WoW patch breaks something

The page warns you on its own:
- **Interface mismatch:** "WoW is now on interface N, but the addon was built for M". Until it's
  fixed, tick *Load out of date AddOns* on the character screen.
- **Addon errors:** every addon event handler runs inside `pcall`. Failures are saved, with the game
  build, and shown in the warning.
- **"attempt to compare … (a secret … value)":** WoW handed the addon a hidden value. Check it with
  `isSecret()` / `plainNum()` (in `WarlockSixty.lua`) before comparing, and add the case to the
  simulator's secret-values section.

To fix it:
1. Open **Diagnostics** on the page and press **Copy diagnostics**. Paste the text to Claude (or
   whoever is fixing it). It holds the game build, interface number, addon and sync versions, the
   last upload, the recorded errors (the addon's own, plus every Lua error and red message seen on
   screen, whoever caused it, and those of the version before the last update), recent quest turn-ins and every recorded event key. Nothing in
   it is secret.
2. Fix it and test locally with the fake WoW API harness (step 4 above). Add whatever API the patch
   changed to the harness.
3. Ship it as in "Shipping a change to the addon" above, updating `## Interface` in the `.toc` and
   `TOC_INTERFACE` in the `.lua` together.

Other places to look:
- In game: `/w60 log` lists what the addon recorded.
- Agents: when the environment variable `W60` is set, it's the owner's passcode, given so an agent can read the
  checklist (`checklistKey` in `src/sync.js` makes the key): the uploaded save, its diagnostics, saved logs. Read only,
  unless the owner asks for a change, and never write the passcode or the key in this public repository.
- On the Deck: `~/.config/warlocksixty/sync.sh status` shows the game folder, the saved file, whether
  the "Update the Deck now" listener is running, and the last sync log lines. The full log is in `~/.config/warlocksixty/sync.log`.
- **"Couldn't read the game data the Deck uploaded"**: the database takes 60,000 characters, and WoW's
  file grows past that. Sync script 8 and later send only what the page reads (the lists at the top of
  `upload()` in `sync.sh`: add to them when `readGame` reads something new, a test compares the two).
  Older ones cut the file short. If it's still too long, whole parts are left out and `sync.log` says which.
- **Uploads failing** usually means the rules aren't published (see Setting it up, step 1) or the
  Deck is offline.

## Files

| Path | What |
| --- | --- |
| `index.html`, `style.css`, `src/app.js` | The page |
| `src/items.js` | The checklist itself: items, notes, writ routes, which game events tick each one |
| `src/professions.js` | Leatherworking and Enchanting 1-300 routes (Wowhead's Forever planner, Easiest plan) and the next-steps / shopping math the addon mirrors |
| `src/hunter.js` | The Hunter alt's 10-20 leveling route (in game only): hubs, quests to take and skip |
| `src/model.js` | Reset times, game vs manual ticks, newest tick wins, SavedVariables (Lua) parser, diagnostics |
| `src/sync.js` | Passcode → key, Firebase REST + live stream, "Update the Deck now", demo store |
| `src/demo.js` | Made-up sample data for `?demo` and tests |
| `addon/` | What the Deck installs: `WarlockSixty/` (checklist recorder, `Checklist.lua` window, `Rules.lua`, `JB.lua` menu and revive helper, `Shopping.lua` Auctionator list, `Stones.lua` the group's Healthstones, `Hunter.lua` Hunter route progress and quest mob matching, `Hunt.lua` icons over quest mobs and the hunt list, `Rares.lua` rare beasts by zone, `Tools.lua` tools window, flags and rumble, `Worth.lua` item advice, `Places.lua` remembered places, `Recap.lua` session recap, `Disenchant.lua` crafts worth disenchanting, generated `Data.lua`, key bindings), `sync.sh` (upload, page ticks into the game, updates, the update-now listener), `install-steamdeck.sh`, `version.json` |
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
