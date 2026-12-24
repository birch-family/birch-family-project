# Mage Portals

A World of Warcraft: Forever addon for getting between **Orgrimmar, Undercity and Thunder Bluff**. The game says
whether you're a mage, so everybody gets their own screen:

- **Not a mage?** Pick where you're going and type your tip. The traveller decides the tip; mages never name a price.
- **A mage?** Pick what you offer. The two cities you're not in are already on.

While it's being tried out it opens from **Warlock Sixty**: the **Mage Portals** button in the checklist window (click JB) or
in the JB menu (right-click). Without that addon it has its own minimap button. It's meant for CurseForge later, so nothing
in here may need Warlock Sixty.

Then press **Start**. The other person needs nothing installed: it all works from ordinary chat.

## What Start does

1. **Posts one line in Trade**, in both channels (2, every city, and 5, your own). You see it before you press Start.
2. **Listens** to Trade, General, LFG, say, yell and whispers for a match, however it's written (`tests/lines.txt`).
3. **Brings you together** (with **Auto** on, as it is to begin with):
   - A mage's match gets an invite and a whisper, until the party is full.
   - A traveller's best match gets a whisper, one mage at a time, the next after 45 seconds without an invite.
4. **Points the way** once you're in a group. A traveller sees a mage-blue arrow to the mage. A mage sees an arrow in
   class color for every customer, with where they're going, their tip, how far off they are, and "getting closer" or
   "needs help finding you". Somebody who took the portal drops off.
5. **Gets the tip ready** when the traveller reaches the mage: opens the trade and fills the tip in. You press Trade.

It goes on with the window closed, until you press Stop, arrive, or log out.

**The post button:** from Start on there's a button under the minimap that counts down ("Post again in 42s") and lights up
when you can post again. It can't post before that, and never posts by itself. Hover to see the line, drag it anywhere.

Two actions can be bound under **Esc → Key Bindings → AddOns → Mage Portals** (and Steam Input can put them on a Deck
button): **open or close** the window, and **answer the box on screen**.

| Command | What it does |
| --- | --- |
| `/mp` | Opens the window |
| `/mp minimap` | Shows or hides its own minimap button (hidden when Warlock Sixty is on) |
| `/mp demo` | Adds made-up people to try it with. They never get anything sent |
| `/mp arrows` | Practice arrows to made-up people around you. Again to put them away |
| `/mp arrows up`, `down`, `off`, `on` | Moves the arrows on your screen, or does without |
| `/mp test <chat line>` | Says how a line is read |
| `/mp channels` | The chat channels you're in, with their numbers |
| `/mp missed` | The last public lines with a portal word that weren't counted (kept without names) |
| `/mp errors` | Errors the addon caught, to paste to Claude |

## The line it posts

```
WTB Portal - From: Orgrimmar - To: Undercity - Tip: 20s
WTS Portal - From: Orgrimmar - To: Undercity, Thunder Bluff - Tips welcome
```

Plain to people, and exact for another copy of the addon: `ns.readPost` takes it apart without guessing, and the row says
"They use Mage Portals too." New parts can be added at the end (` - Key: value`): older versions skip what they don't know.
Don't change or reorder the parts that are there.

## The log

It writes down what happens by itself (`Log.lua`), so nobody has to describe a problem afterwards. For each of the last
six Starts: which channels the post came through in, each match and how it was read, what was sent and what WoW answered,
anything WoW blocked, what every arrow was drawn from (both places, the way you face, where it pointed), each step of the
tip, and text that didn't fit on screen. Other players are `#1`, `#2`; what people whisper is never kept.

With Warlock Sixty on, it goes to the checklist page's **Diagnostics** at every log out or `/reload` (WoW saves nothing
before that). An agent with the `W60` passcode can read it there without asking anybody
([how](../game-checks/README.md)).

## Rules it keeps

Players are asking Blizzard to ban bots that invite everybody who types "port". So `tools/sim.lua` fails if it ever:

- does anything before Start, or by itself with Auto off;
- posts in a channel without your click (WoW wants one too), or on a timer;
- contacts the same person by itself twice in 10 minutes, or somebody in another city, or on a line that isn't plain;
- invites past a full party, into a raid or a group you were already in, in combat or in a dungeon;
- opens a second trade by itself, or puts money in a trade with anybody but your mage.

**It can't give your gold away**: WoW only lets you press Trade yourself. **It's light**: only the arrows run all the time,
and only while one is up.

## Not certain until tried in the game

If WoW refuses one of these it says so, falls back to a click, and `/mp errors` has the reason.

- Posting in every channel from one click worked on 2026-12-24. If it ever doesn't, the button turns into "Post in 5 too".
- Inviting without a click.
- Filling in the money: Blizzard marks that function as restricted. On its first real try (2026-12-24) WoW refused it and the
  trade closed at the same moment. So each Start tries it once; refused, the trade stays open the next time, and it's a click,
  or you type it. If a click is refused too, take the filling in out (`fill` in `Tip.lua`).
- Where group members stand, on Forever. Without it there's a name and no arrow.

## How it's built

| File | What |
| --- | --- |
| `addon/MagePortals/Parse.lua` | One chat line in, what it means out. No WoW calls |
| `addon/MagePortals/Board.lua` | The list, its order, how long lines stay, the messages. No WoW calls |
| `addon/MagePortals/MagePortals.lua` | Listening, Start, posting, acting by itself, `/mp` |
| `addon/MagePortals/Arrows.lua` | The arrows. Drawn like Warlock Sixty's loot arrow (`Hunt.lua`) |
| `addon/MagePortals/Log.lua` | The log. Never stops what it writes about |
| `addon/MagePortals/Tip.lua` | Opening the trade and filling in the tip |
| `addon/MagePortals/Window.lua` | Window, alert box, minimap button, post button |
| `tests/lines.txt` | Made-up chat lines and what each should be read as |
| `tools/try-parse.lua` | Checks the reader against `tests/lines.txt` |
| `tools/sim.lua` | Plays the addon through a strict fake WoW |
| `tools/preview.mjs` | Draws the window from its real sizes, to look at without the game |

**A line was read wrong?** Add it to `tests/lines.txt` with a made-up name and price, see it fail, then fix `Parse.lua`.

**Changing it:** bump the version in `MagePortals.lua` and the `.toc`, run `node game-checks/tools/addon-manifest.mjs`
(the Deck's updater installs this addon along with Warlock Sixty), then `node scripts/check.mjs`. A new file also goes
in the `.toc` and in `DECK_FILES` in that tool. Merging to `main` is the deploy; restart WoW after files are added.

## Ideas for later

The right portal lit up for the mage to press, directions whispered to a customer who's lost, favourite mages, what tips
usually are, a tally of tips earned, and addon-to-addon messages once enough people have it.
