# Crawl Night

A game-master companion for tabletop RPG nights. The GM runs the game; the app runs the show.

| Screen | Page | Who |
| --- | --- | --- |
| **GM console** | `gm.html` | The GM's MacBook. Owns the game: scenes, read-aloud text, fights, rolls, loot, achievements. |
| **TV** | `tv.html` | The world: scene art or map, party health, turn order, the join QR code, and every big moment (System announcements, achievements, loot reveals, boss intros). |
| **Table tablet** | `table.html` | What the party is facing: monsters with health bars in a fight, or the NPC who's talking. |
| **Phones** | `play.html` | Each player's crawler: their turn, dice, character sheet, gear, loot boxes, achievements. |

## Two modes

**Demo mode** (GitHub Pages, or any static server): everything runs inside one browser. Open
`gm.html`, `tv.html`, `table.html` and a couple of `play.html` tabs side by side; they talk over a
`BroadcastChannel`. It uses the made-up adventure in `demo/`.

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

Options: `--content <folder>` (default `../rpg-gamemaster`), `--port <n>` (default 8080).

## Keeping the book content private

This repository is **public**. The adventure, rules text, stat blocks and art from the purchased
game are **never committed here**. They live only in the private `rpg-gamemaster` repo / folder on
the GM's Mac, and `server.mjs` serves them on the home network only:

- `pack.json` (everything, GM notes included) only to the GM: requests from the Mac itself, or a
  device that opened the GM link with the key the server prints.
- Images under `img/` to anyone on the Wi-Fi (the TV, tablet and phones need them).
- Every other screen only ever receives `publicView()` (`src/view.js`): no GM notes, no read-aloud
  text, no monster numbers (players see a monster's health bar, not its hit points).

## How a turn works

1. The GM starts a fight (Scene tab → **Start fight**). The TV shows turn order; the table shows the monsters.
2. A player picks **Attack → weapon → target** on their phone and sends it. It lands in the GM's
   **Player actions** list.
3. The GM taps **Roll to hit**. The player's phone pops up **Roll!** with two choices, every time:
   **🎲 Roll for me** (the phone rolls, with a fair crypto-random die) or **✋ I'll roll real dice**
   (tap the number each real die shows, check the total, send).
4. The roll appears on the TV and in the GM's **Decide** list with the target's Evade. The GM taps
   **Hit** or **Miss**. Hit asks the player for damage the same way.
5. The GM sees damage minus the target's DR, adjusts if needed, and taps **Apply**. The table card
   shakes, the health bar drops.

Monsters attack from the Fight tab: pick a target and an attack; the GM rolls with the same roll
pad (on screen or real dice). **The GM approves every result**: the app does the arithmetic,
the GM makes the call.

## Content pack format (`pack.json`, format `crawl-pack/1`)

`demo/pack.json` is a complete example. Image paths are relative to the pack (`img/goblin.png`).
`validatePack()` (`src/pack.js`) checks it when the GM console loads it and lists problems on the
Setup tab. Write `[?]` in any text that couldn't be read from a photo; the Setup tab counts them.

```jsonc
{
  "format": "crawl-pack/1", "id": "unique-id", "title": "Shown on the TV",
  "rules": { "attackDie": "1d20", "subtractDR": true, "notes": "…" },
  "tiers": { "bronze": { "label": "Bronze", "color": "#c98a4b" } },
  "crawlers": [{
    "id", "name", "race", "pronouns", "level", "crawlerNumber", "class", "floor", "portrait", "blurb",
    "stats": { "str": { "enhanced": 6, "unenhanced": 6, "mod": 3 }, "int": …, "con": …, "dex": …, "cha": … },
    "health": { "max": 20, "boxes": 10 }, "evade": 2, "armor": 0,
    "move": 20, "step": 10, "aiFavor": 1, "size": "Medium (4)", "mana": { "max": 2 },
    "attacks": [{ "name": "Maul", "rank": 3, "statMod": 3, "damage": "1d10+3", "effects": "Two-handed" }],
    "inventory": [{ "itemId": "maul", "qty": 1, "equipped": true }]
  }],
  "items": [{ "id", "name", "kind": "weapon|armor|consumable|misc", "icon": "🔨", "equippable": true, "usable": false, "rarity": "", "text" }],
  "monsters": [{ "id", "name", "portrait", "description", "gmNotes", "level", "health": { "max": 14 }, "evade": 1, "dr": 1,
    "attacks": [{ "name": "Ram", "toHit": 4, "damage": "1d6+2", "effects": "" }], "boss": { "title": "Floor Boss", "intro": "…" } }],
  "npcs": [{ "id", "name", "portrait", "description", "lines": ["…"], "gmNotes": "…" }],
  "scenes": [{ "id", "title", "subtitle", "image", "map", "readAloud": ["…"], "gmNotes": ["…"], "npcs": ["npc-id"],
    "encounters": [{ "id", "label", "monsters": [{ "monsterId": "…", "count": 3 }] }] }],
  "announcements": [{ "id", "title", "text" }],
  "achievements": [{ "id", "title", "text", "reward" }],
  "lootBoxes": [{ "id", "name", "tier": "bronze", "items": [{ "itemId": "…", "qty": 1 }] }]
}
```

To-hit for a crawler attack is `rules.attackDie + rank + statMod`; for a monster, `attackDie + toHit`.
Damage dice already include the stat modifier (as printed on the sheet).

## Code map

| File | What |
| --- | --- |
| `src/state.js` | The game state and every change to it (`reduce`). Pure, tested. Phones can only send `PLAYER_TYPES` and only for their own crawler. |
| `src/view.js` | `publicView()`: the only thing non-GM screens receive. |
| `src/pack.js` | Content-pack validation and look-ups. |
| `src/dice.js` | Dice expressions, fair rolling, scoring real dice. |
| `src/net.js` | Party mode (SSE + POST to `server.mjs`) or demo mode (`BroadcastChannel`). `src/mode.js` says `demo`; `server.mjs` serves `party` in its place. |
| `src/rollpad.js` | The roll screen: on screen or real dice, chosen every roll. |
| `src/stagefx.js` | TV/table show effects (timers only, no per-frame work). |
| `server.mjs`, `src/server-core.js` | The party-mode server. No dependencies. |
| `gm.js`, `tv.js`, `table.js`, `play.js`, `home.js` | One per screen. |
| `vendor/qrcode.mjs` | QR encoder (Kazuhiko Arase, MIT). |

Tests: `node --test crawl/tests/` (also run by `node scripts/check.mjs`).
