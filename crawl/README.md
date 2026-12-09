# Crawl Night

A game-master companion for tabletop RPG nights. The GM runs the game; the app runs the show.

| Screen | Page | Who |
| --- | --- | --- |
| **GM console** | `gm.html` | The GM's MacBook. Owns the game: scenes, read-aloud text, the battle-map board, fights, rolls, loot, achievements. |
| **TV** | `tv.html` | The world: scene art, or the battle map with everyone's token on it like a board game, party health, the round steps and floor clock, the join QR code, and every big moment (System announcements, achievements, loot reveals, boss intros). |
| **Table tablet** | `table.html` | What the party is facing: monsters with health bars in a fight, or the NPC who's talking. |
| **Phones** | `play.html` | Each player's crawler: their turn, their spot on the map, dice, character sheet, gear, loot boxes, achievements. |

## Two modes

**Not on the website.** Crawl Night isn't offered to the public: on GitHub Pages every page just
says it runs from the GM's Mac (`src/mode.js`), and the Family Hub doesn't list it.

**Sample mode** (a local static server, for trying screens and for the tests): everything runs
inside one browser with the made-up adventure in `demo/`. From the repo root run
`python3 -m http.server 8000`, then open `localhost:8000/crawl/gm.html`, `tv.html`, `table.html` and
a couple of `play.html` tabs side by side; they talk over a `BroadcastChannel`. `scripts/smoke.mjs`
loads the pages this way.

**Party mode** (game night): the GM's Mac runs a tiny server and everyone joins over home Wi-Fi.

```sh
# once: put the private content repo next to this one
cd ~/Code            # wherever birch-family-project lives
git clone https://github.com/birch-family/rpg-gamemaster.git

# game night
cd birch-family-project
node crawl/server.mjs
```

It prints the links. On the Mac, open the **GM console** and the **TV** page (drag that window onto
the TV and click **Start the show**). The TV's lobby shows a QR code; phones and the table tablet
scan it. Everyone must be on the same Wi-Fi as the Mac. The first time, macOS asks whether `node`
may accept incoming connections: choose **Allow**.

Options: `--content <folder>` (default `../rpg-gamemaster`), `--port <n>` (default 8080),
`--logs <folder>` (where the debug log goes), `--no-logs`.

## The narrator

The GM console can read the **Read aloud** boxes out loud: **🎙️ Narrate** above a box reads all of
it, **▶** beside a paragraph starts from there, and **⏹ Stop** stops. The paragraph being read is
highlighted. Pick the voice, speed and pitch on the **Setup** tab (**▶ Test the voice** to hear it);
the choice is saved in that browser.

While it reads, the **TV shows the words in a Game Master chat bubble**, fading in as the voice says
them; the bubble fades away a few seconds after the paragraph ends (at once on Stop). Turn this off
with **Show the words on the TV** on the Narrator card. The TV keeps pace from where the voice
says it is (each sentence, and each word where the voice reports it), so it never runs ahead.

- **Pre-recorded clips (optional):** Drop `.wav`, `.mp3`, `.ogg`, or `.m4a` files named
  `<sceneId>-<paragraphIndex>.wav` (e.g. `prologue-0.wav`) for scene Read aloud paragraphs, or
  `npc-<npcId>-<lineIndex>.wav` (e.g. `npc-rosie-0.wav`) for NPC lines, into the private content
  folder's `audio/` directory (or list explicit paths in `scene.readAloudAudio` / `npc.lineAudio`).
  Matching lines play automatically (with the TV caption bubble synced to playback and **Speed**
  adjusting playback rate); any paragraph without a clip falls back to the browser voice.
- It uses the voices installed on the Mac (the browser's speech synthesis), best deep male
  English voice first. Online voices are never offered, so the adventure text stays in the house.
- It plays from the GM console's computer. To hear it on the TV, make the TV the Mac's sound
  output (Control Center → Sound).
- For a richer voice, download one on the Mac: System Settings → Accessibility → Spoken Content →
  System voice → Manage Voices… → English, a male voice marked Enhanced or Premium (for example
  Evan or Nathan). Reload the GM console and pick it.

## Logs and bug reports

Every game night writes a debug log on the Mac, so when something goes wrong it can be looked at
afterwards instead of remembered. One file per server run (`crawl-<date>_<time>.jsonl`, one JSON
entry per line) in the **private** content folder's `logs/` (or `--logs <folder>`). With no private
folder it goes to `crawl/logs/`, which `.gitignore` keeps out of this public repo and the server
never serves.

**When something goes wrong, tap 🐞**: on the GM console's top bar, or at the bottom of a phone's
**Sheet** tab. Type a few words. That marks the moment in the log with your note, and the GM
console adds a full snapshot of the game next to it.

```sh
node crawl/logs.mjs          # list the nights, with how many 🐞 marks and errors each has
node crawl/logs.mjs show     # the latest night as a readable timeline
node crawl/logs.mjs bugs     # just the 🐞 marks and errors, each with the 2 minutes before it
node crawl/logs.mjs send     # commit + push the logs to the PRIVATE content repo, to be read later
```

What's logged, on purpose:

| Where | What |
| --- | --- |
| Server | Start (which version of the app and content, Node, the Wi-Fi address), every screen connecting and dropping, every message relayed (who asked for what), refused or bad messages, crashes, stats every 5 minutes. |
| GM console | The pack loaded (and its problems); **every game action** with who sent it, whether it was refused, and what it changed (the game's own log line, health, mana, effects, monsters, token moves, move requests, scene, fight round and phase); a **full game snapshot** on load, scene changes, fight start/end, rests, every 40 actions, any crash, and every 🐞. A bug in the rules code no longer breaks the console: the action is refused and logged. |
| Every screen | Page loads (screen size, browser), connection drops and reconnects, requests that failed or were refused, the screen going to sleep, and any uncaught error with where it happened. |
| TV and table | What they show, each time it changes. |

Logs hold names and details from the adventure, so they stay on the Mac or go to the private repo
only; `logs.mjs send` refuses to push from inside this public repo. Logging never runs per frame:
entries are sent in small batches every couple of seconds (errors and 🐞 at once), and a flood guard
caps any one screen at 150 entries per 10 seconds. In sample mode (no server) a screen's recent
entries are only kept in memory, as `window.crawlLog` in the browser's dev tools.

## Keeping the book content private

This repository is **public**. The adventure, rules text, stat blocks and art from the purchased
game are **never committed here**. They live only in the private `rpg-gamemaster` repo / folder on
the GM's Mac, and `server.mjs` serves them on the home network only:

- `pack.json` (everything, GM notes included) and any recorded clips under `audio/` only to the GM:
  requests from the Mac itself, or a device that opened the GM link with the key the server prints.
- Images under `img/` to anyone on the Wi-Fi (the TV, tablet and phones need them).
- Every other screen only ever receives `publicView()` (`src/view.js`): no GM notes, no read-aloud
  text, no monster numbers (players see a monster's health bar, not its hit points). The one
  exception is the narrator: a read-aloud paragraph goes to the screens while it is being read out
  loud, for the TV's chat bubble.

## How a fight works

A round has five steps. The GM moves through them with the stepper on the Fight tab; the TV, the
table and every phone show the current step.

1. **Mobs declare.** The GM picks what each monster does and who it targets (one crawler, or
   **Everyone** for an area attack), with Advantage or Disadvantage if the situation calls for it.
   The table tablet shows each monster's aim; the targeted phone jumps to its Turn tab.
2. **Crawlers react.** A targeted player chooses **Evade (1 action)** or **Take it**. An Evade is a
   d20 check against the attack's Difficulty, which players never see. A Disadvantaged attack
   gives a free Evade.
3. **Mobs strike.** Every attack that wasn't evaded hits. The GM rolls damage; the console shows the
   damage after DR, resistance and health slots, and the GM taps **Apply**.
4. **Crawlers act.** Players send actions from their phones. Each costs one of their 2 actions a
   round. For an attack, the GM taps **Roll**, and the phone asks the player how they want to roll:
   **🎲 Roll for me** (a fair crypto-random die) or **✋ I'll roll real dice** (tap the faces).
   The GM then announces the degree: Critical, Amazing, Success, Near Miss, Fail, Major Fail or
   Critical Fail.
5. **Clean up.** Dying crawlers tick down, damage-over-time effects are flagged for the GM, and
   actions reset.

**Ambush** (Scene tab, 🗡️) starts with a surprise step: each crawler gets one action before the
mobs declare.

Before the GM announces a result, a player can spend **AI Favor** to reroll their d20 (not on a
natural 1, once per check). After a failed check is announced, any other player can
**Intervene** (+1d6, costs an action) before the GM closes it. Advantage rolls 2d20 and keeps the
higher one; Disadvantage keeps the lower one. The roll pad shows both dice and dims the one it dropped.

Health is a bar of slots. Damage is spent in whole slots, and whatever is left over is lost. A
crawler at 0 is Dying, with a few rounds for someone to heal them. Injuries from bad Evades land
when the fight ends and clear with rest (Show tab: short, long and full-day rests, plus the floor
clock).

**The GM approves every result.** The app does the arithmetic and the GM makes the call; every
number can be overridden.

## Content pack format (`pack.json`, format `crawl-pack/1`)

`demo/pack.json` is a complete example. Image paths are relative to the pack (`img/goblin.png`).
`validatePack()` (`src/pack.js`) checks it when the GM console loads it and lists problems on the
Setup tab. Write `[?]` in any text that couldn't be read from a photo; the Setup tab counts them.

```jsonc
{
  "format": "crawl-pack/1", "id": "unique-id", "title": "Shown on the TV",
  "rules": { "statMods": true, "healthSlotIsConMod": true, "degreeNames": { "crit": "…", "amazing": "…" },
             "difficultyBase": 10, "bigMargin": 10, "nearMiss": 2, "mobAdvantage": 5, "actionsPerRound": 2,
             "surpriseActions": 1, "intervene": "1d6", "dayHours": 30, "floorHours": { "1": 150 },
             "rests": { "short": { "hours": 2, "slots": 5 } }, "notes": "…" },   // all optional; defaults in DEFAULT_RULES
  "tiers": { "bronze": { "label": "Bronze", "color": "#c98a4b" } },
  "crawlers": [{
    "id", "name", "race", "pronouns", "level", "crawlerNumber", "class", "floor", "portrait", "blurb",
    "stats": { "str": { "enhanced": 6, "unenhanced": 6, "mod": 3 }, "int": …, "con": …, "dex": …, "cha": … },
    "health": { "max": 20, "boxes": 10 }, "evade": 2, "armor": 0,
    "move": 20, "step": 10, "aiFavor": 1, "size": "Medium (4)", "mana": { "max": 2 },
    "attacks": [{ "name": "Maul", "rank": 3, "statMod": 3, "damage": "1d10+3", "effects": "Two-handed" }],
    "inventory": [{ "itemId": "maul", "qty": 1, "equipped": true }],
    "skills": [{ "name": "Climbing", "rank": 2, "stat": "str", "type": "Unopposed", "notes": "" }],   // no stat = passive
    "notes": [{ "title": "Loose end", "text": "…" }]
  }],
  "items": [{ "id", "name", "kind": "weapon|armor|consumable|misc", "icon": "🔨", "equippable": true, "usable": false, "rarity": "", "text" }],
  "monsters": [{ "id", "name", "portrait", "description", "gmNotes", "level", "health": { "max": 16, "boxes": 4 }, "evade": 12, "dr": 1,
    "resist": ["fire"], "immune": [], "vulnerable": [],
    "attacks": [{ "name": "Ram", "difficulty": 12, "damage": "1d6+2", "type": "blunt", "area": false, "effects": "" }], "boss": { "title": "Floor Boss", "intro": "…" } }],
  "npcs": [{ "id", "name", "portrait", "description", "lines": ["…"], "gmNotes": "…" }],
  "scenes": [{ "id", "title", "subtitle", "image", "map", "readAloud": ["…"], "gmNotes": ["…"], "npcs": ["npc-id"],
    "grid": { "type": "hex|square", "cols": 30, "width": 1920, "height": 1080, "feet": 5, "board": "shared-name",
      "party": [[3, 15], [4, 15]], "foes": [[18, 4]] },
    "encounters": [{ "id", "label", "monsters": [{ "monsterId": "…", "count": 3 }, { "monsterId": "…", "perCrawler": 2 }] }] }],
  "announcements": [{ "id", "title", "text" }],
  "achievements": [{ "id", "title", "text", "reward" }],
  "lootBoxes": [{ "id", "name", "tier": "bronze", "items": [{ "itemId": "…", "qty": 1 }] }],
  "effects": [{ "id", "name", "kind": "debuff|buff", "text", "penalty": -1, "adv": "adv|dis", "on": "attack",
    "once": true, "rounds": 2, "roundDamage": "1d6+F", "stackable": false, "endsOn": "combat|short|long|full",
    "worse": "effect-id" }],
  "reference": [{ "id", "title", "audience": "all|gm", "body": ["…"] }]
}
```

A crawler's check is `d20 + statMod + rank` against a Difficulty: a monster's `evade` number for an
attack, or 10 + Floor for a stat check (the GM picks Stat / Skill / Opposed when asking for a roll).
A crawler's Evade check is `d20 + evade` against the monster attack's `difficulty`. Monsters never
roll a d20. Damage dice already include the stat modifier (as printed on the sheet). In
`roundDamage`, `F` is the current floor. `reference` sections show on the GM's Rules tab, and
`"all"` sections also show in each phone's sheet.

`perCrawler` sizes a fight to tonight's table: it counts crawlers that are claimed by a phone and not
marked absent (or every non-absent crawler if nobody has joined yet), multiplies, rounds up, then
adds `count` if both are given. Each crawler's `skills` show on their phone's sheet with the total to
add to a d20; the GM's "Ask for a roll" has a Skill picker that fills in the same roll. `notes` show
as fold-out cards on the sheet. A mana pool bigger than 10 shows as a number, not pips.

A scene's `map` shows on the TV when the GM presses "Map on TV". In map mode the title shrinks and the
map is fitted into the band between it and the party, so no square or hex at the map's edge is hidden
behind the health cards. A 16:9 image (for example 1920×1080) fills that band best.

## The battle map (tokens)

When a scene's map has a `grid`, it becomes a board: every crawler, monster and NPC on it is a token,
and the TV shows them all where they stand, like a board game everyone is looking at.

- **GM (Board tab, and folded into the Fight tab):** drag any token, or tap it and then a hex or square.
  "Party to the start" puts the crawlers on the scene's `party` cells. "Not on the map" lists the
  crawlers, the fight's mobs and the scene's NPCs that aren't placed yet: tap one, then tap the map.
  A selected crawler shows how far one Move reaches (its `move` in feet ÷ the grid's feet per cell).
- **Starting a fight** puts the party (if they aren't on the map) on the `party` cells and the mobs on
  the `foes` cells (spreading to the nearest free cells), and switches the TV to the board. Mob tokens
  leave when the fight ends; the crawlers stay. Monster `size` ("Huge (6)") sets how big a token is drawn.
- **Phones (Map tab):** the map zoomed around your own token. Tap a cell (or drag your token) to move.
  - **Exploring** (no fight running), a move is a *request*: the TV and the GM's board show a faded
    token with a dotted line to where you want to go, and the GM taps ✓ OK (or "OK all") or ✗ No.
  - **In a fight**, you move straight away; the GM can still move anyone back.
  - The GM's "Approve every move" switch makes phones ask in fights too.
- Moves are straight-line steps; walls and difficult terrain are the GM's call.
- Scenes whose grids share a `board` name share token positions (e.g. Scene 5's field becomes Scene
  6's boss arena with everyone where they were). Positions are saved with the game.
- `grid` must match how the map image was drawn: `cols` cells across `width` pixels (default
  1920×1080, 5 ft a cell). Hex grids are pointy-top with odd rows shifted half a hex right; cell
  `[0, 0]` is the top-left one. The number of rows follows from the height. `party` and `foes` are
  `[col, row]` start cells; validation rejects any off the board.

## Code map

| File | What |
| --- | --- |
| `src/state.js` | The game state and every change to it (`reduce`). Pure, tested. Phones can only send `PLAYER_TYPES` and only for their own crawler. |
| `src/view.js` | `publicView()`: the only thing non-GM screens receive. |
| `src/pack.js` | Content-pack validation and look-ups. |
| `src/board.js` | Battle-map grid maths: hex/square cells, pixel ↔ cell, distance, free cells. Pure, tested. |
| `src/boardview.js` | Draws a board with its tokens as one SVG (TV, GM, phones); drag and tap become cells. |
| `src/dice.js` | Dice expressions, fair rolling, scoring real dice. |
| `src/net.js` | Party mode (SSE + POST to `server.mjs`) or sample mode (`BroadcastChannel`). `src/mode.js` says `demo` (and stops the app on GitHub Pages); `server.mjs` serves `party` in its place. |
| `src/rollpad.js` | The roll screen: on screen or real dice, chosen every roll. |
| `src/stagefx.js` | TV/table show effects (timers only, no per-frame work). |
| `server.mjs`, `src/server-core.js` | The party-mode server. No dependencies. Writes the debug log. |
| `src/narrator.js`, `src/narration.js` | The narrator: speaking (browser) and the pure parts (sentence pieces, choosing a voice; tested). |
| `src/log.js`, `src/logcore.js`, `logs.mjs` | The debug log: each screen's logger, the pure helpers (trimming, flood guard, "what changed" summaries; tested), and the reader / sender. |
| `gm.js`, `tv.js`, `table.js`, `play.js`, `home.js` | One per screen. |
| `vendor/qrcode.mjs` | QR encoder (Kazuhiko Arase, MIT). |

Tests: `node --test crawl/tests/` (also run by `node scripts/check.mjs`).
