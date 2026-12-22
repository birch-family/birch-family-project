# Crawl Night

A game-master companion for tabletop RPG nights. The GM runs the game; the app runs the show.

| Screen | Page | Who |
| --- | --- | --- |
| **GM console** | `gm.html` | The GM's computer. Owns the game: scenes, read-aloud text, the battle-map board, fights, rolls, loot, achievements, and optional Gemini AI Game Master. |
| **TV** | `tv.html` | The world, picked by itself from the game (see [The TV](#the-tv)): the scene's art with the party standing in it, speaking NPC spotlights, or the battle map / 3D Fight Arena with everyone's token, party health, foe health & effects, and the floor clock; the join QR code; and every big moment (System announcements, achievements, loot reveals, boss intros). |
| **Phones & Computers** | `play.html` | Each player's crawler: compact mobile HUD on phones (`?view=phone`) or full 6-page clickable official Paper Character Sheet on computers/tablets (`?view=sheet`). |

**Screens stay on.** Every page (phones/computers, TV, GM console) keeps its screen from dimming
and locking while it's open (`src/awake.js`): the browser's Screen Wake Lock where it has one
(the website is https, so that's most phones and tablets), asked for again whenever the page
comes back to the front; otherwise a tiny silent looping video, as video players do, which starts on
the first tap (party mode on plain `http://`, older phones). Switching apps or pressing the side
button still locks a phone as usual.

## Three ways to run

**Not public on the website.** On GitHub Pages a page only opens with a key: the GM console with
the GM link, everything else with tonight's QR code (see
[Game night from the website](#game-night-from-the-website)). Without one, every page just shows a
short note (`src/mode.js`), and the Family Hub doesn't list the game.

**Sample mode** (a local static server, for trying screens and for the tests): everything runs
inside one browser with the made-up adventure in `demo/`. From the repo root run
`python3 -m http.server 8000`, then open `localhost:8000/crawl/gm.html`, `tv.html`, and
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
`--logs <folder>` (where the debug log goes), `--no-logs`, `--tunnel` (below).

### Local or web tunnel: choose when you start

**Local (the default, `node crawl/server.mjs`)** is the setup above: every device on the Mac's
Wi-Fi. Use it whenever it works; it needs no internet.

**Web tunnel (`node crawl/server.mjs --tunnel`)** is for when the devices can't reach the Mac
directly: a guest or hotel network that keeps devices apart, a firewall, someone on cellular.
Install `cloudflared` once (`brew install cloudflared`; no account needed). The server then:

- starts a Cloudflare quick tunnel and puts its address, plus **tonight's join key**, in the TV's
  QR code (a new random address and key every start, so a restart locks out the old link);
- lets a phone in only through that link: the first visit swaps the key for a cookie and takes it
  out of the address bar; anything else gets "not found" (pages, pictures, audio and messages
  alike);
- never treats a tunnel visitor as the GM (on the Mac itself the GM console works as usual; the
  GM link with `#key=` works from another device);
- shuts the normal port to the local network: only the Mac and the link reach the game;
- has the screens on the tunnel ask for news (long polling), because quick tunnels don't pass the
  live connection the local setup uses. Over the tunnel, a move reaches the other screens in
  about the time a web page takes to load.

Things to know: anyone holding the link can join, so share it only with the players. The
content never leaves the Mac except to the screens that ask for it, but the traffic passes
through Cloudflare on the way (encrypted between each phone and Cloudflare, and between
Cloudflare and the Mac). Quick tunnels have no uptime guarantee and allow 200 requests in flight
(a party of phones uses a handful). Join in the browser, not from a home-screen icon: on an
iPhone the icon keeps its own cookies and would need the link again. For the same address every
night, run your own Cloudflare tunnel pointing at `http://127.0.0.1:<port+1>` and start with
`--tunnel-url https://your.address` (`--tunnel-port` moves that port).

### Game night from the website

For when the Mac can't host (a work VPN blocks the local network and tunnels): the app runs from
GitHub Pages, and the screens talk through a **blind relay**, a free Firebase Realtime Database
that only ever carries sealed messages.

- **The adventure is sealed.** `node crawl/seal.mjs --content ../rpg-gamemaster` encrypts
  `pack.json`, the pictures and the clips (AES-256-GCM) into `crawl/sealed/`, under names that are
  keyed hashes, so the public repo holds only unreadable `.bin` files. Re-run it after changing the
  content (only what changed is added), then commit `crawl/sealed/` and merge to `main`. The keys
  live in the private content folder (`crawl-keys.json`, next to what they lock), never here: the
  GM key opens everything, the players' key only the pictures. `--new-keys` replaces both, and every
  old GM link stops working.
- **The GM link** (`seal.mjs` prints it; `--link` prints it again) is
  `…/crawl/gm.html#gm=<GM key>`. Open it once on the Mac: the browser keeps the key, and the key
  never leaves the browser (the part after `#` is never sent to any server).
- **Start game night** (GM console → Setup) opens a room for **one hour**. Its QR code carries a
  new random secret after the `#`: the secret names the room and seals every message, so the relay
  only sees noise, and the rules (`firebase-rules.json`) lock the room for everyone when the hour is
  up. **➕ One more hour** extends it (up to six hours ahead); **⏹ End game night** deletes it (and saves the night’s log), and
  every screen says the night is over. After that, the old QR code opens nothing. A night that was
  never ended is deleted from the relay the next time the GM console starts a night or reloads (it
  remembers the rooms it opened), so the free database's storage doesn't fill up.
- Phones get the players' key inside the sealed game state and decrypt the pictures in memory.
  Clips are decrypted only on the GM's Mac. On the website the debug log collects on the GM console
  and is left on the relay, sealed (see **Logs and bug reports**).

**Setting up the relay (once).** In the Firebase console of a Spark (free) project: turn on
Authentication → Anonymous; create a Realtime Database (locked mode); add a Web app for its
`apiKey`. The database is shared with Foam Blitz (`nerf-gun-fight/`) and holds one rules document
for both, so don't paste this folder's `firebase-rules.json` on its own (that would drop Foam
Blitz's rules): run `node nerf-gun-fight/tools/firebase-rules.mjs` and paste everything it prints
into the Rules tab. Put the database address in
`src/cloud-config.js`, and seal the web key in with `node crawl/seal.mjs --content … --firebase-key
<apiKey>`. The first **Start game night** shows this browser's id: add it in the database as
`gms/<id> = true`. Only browsers listed there can open rooms. Players need no account.

**Testing it** (needs Java, `firebase-tools` and Playwright): run Firebase's database and auth
emulators with these rules, then `node crawl/tools/test-firebase-rules.mjs http://127.0.0.1:9411`
(who may read and write what) and `node crawl/tools/test-cloud.mjs` (the whole night: seal, start,
join, claim, check the relay holds nothing readable, end). Locally, `?cloud=emu` on any page runs it
against the emulators.

## Crawl World (the persistent dungeon)

`world.html` is the player page and `world-host.html` the always-on host for a shared dungeon. Floor One runs
for six real days, and each floor after it closes six days after the one above. What each floor is for, and what
is planned for Four and Five, is in [FLOORS.md](FLOORS.md). It has its own rules module, `src/world/state.js`; players only send
requests, and the host's copy of that module decides what happens.

**The floors** (`src/world/floor1.js`, `floor2.js` and `floor3.js`, data only). They have 88, 81 and 82 places. Each
is nine neighborhoods joined by twelve streets. Each
neighborhood has its own monsters, scenery and danger from 1 to 5, a safe room, a boss, and (past the first)
something to search that maps the whole neighborhood for you and your party. Each floor has a few ways
down, and every one is behind a boss and at least two neighborhoods from where you start. Floor One's
original ten rooms are the first neighborhood and keep their ids, so old saves open where they left off.
`src/world/map.js` turns the data into rooms, hallways and routes; `tests/world-floor.test.js` fails if a new
room overlaps another, can't be reached, or gives an item that doesn't exist.

**Getting around.** Tap any place you know, however far, and your crawler walks the whole way. The walk only stops
early when something alive is in the way, or steps out at you in a street (about one walk in five; sometimes
it's a bit of gold instead). Routes go around monsters and bosses when there's another way. You can walk to a
place you've been, one a map showed you, or the door next to one of those. Leaving a fight gives them a free
hit unless you're bracing, and the map asks first. The penthouse locks behind you. If you go down, you wake in
the nearest safe room you've found. Bosses stay down for six hours, drop better boxes and carry the map.
None of this comes from the book, which has no rule for moving between rooms.

**The map** (`src/world/map-view.js`). One drawing that is made once and then only changed, never rebuilt, so
nothing jumps out from under a finger. Taps count for the place under the finger, or the nearest within a
finger's width. Drag to look around, pinch or Ctrl and the wheel to zoom; zoomed out, tapping a neighborhood
goes to it. The bar always says what's happening or why not. There are buttons for the nearest safe room,
unexplored place and way down, and a list of everywhere you know. All of it works from the keyboard.

**What you can have equipped.** One item each on head, torso, arms, legs and feet, up to ten
accessories, and whatever fits in two hands. Shields are held, not worn. Cloaks, belts, quivers, pins
and kneepads are accessories, as on the book's sheet. Equipping something that doesn't fit puts the
old item back in your inventory and says so. Slots come from the pack's `slot` when an item has one;
otherwise, and always for items the AI GM invents, from the item's name (`slotOfItem` and
`isTwoHanded` in `src/gear.js`). A save that breaks these rules is put right when the host loads it.
A starting weapon's attack is only available while you hold the weapon.

**XP and levels.** Defeating a monster earns XP, and the header shows your level and how far the next one
is. Each level takes 100 XP more than the last: 100 for Level 2, then 200, 300, 400 (`src/world/levels.js`).
The book has no XP table, so this curve is ours, set to land near its pace of a level every two hours.
Levels don't raise Health or stats on the first two floors: Health is CON × 10 at any level. Each level banks
three stat points, which the book doesn't let anyone spend before the Third Floor. The header shows how many
are saved. One rare item on Floor Two, the Glow-Up Biscuit, makes later levels count straight away.

**Going down** (`src/world/descent.js`). Any stairwell on Floor One takes you to Floor Two, after asking. You arrive
with full Health and Mana and can't go back. When a floor closes, anyone standing at a way down goes down safely,
and anyone else falls: half their Health and gold, and no followers. Floor Four isn't built, so Floor Three's ways
down stay shut until it closes. When every crawler in the world is at a stairwell, any stairwell, the floor closes
a minute later and the next one starts for all of them, with its full time. Stepping away stops that, and the
host page can stop waiting for somebody who has left.

**Being watched** (`src/world/fame.js`, `showbiz.js`, `shows.js`). It starts on Floor Two, as in the books. The
books leave the numbers open, so these are ours. Wins and wild ideas earn views, and views leave followers behind.
A new way of winning, a boss or a close call earns more, and the same trick again earns less. Follower milestones
bring Fan Boxes, whose contents the fans vote on over three hours, and invitations to interviews, which are three
rolls with answers you choose. None of it makes a crawler hit harder. The Show tab has all of it, with the
achievements (`achievements.js`), which count on every floor.

**Also on Floor Two.** Monsters carry gold, a shop changes its stock every eight hours, and one boss walks a route
and moves every 25 minutes.

**Floor Three: becoming somebody** (`src/world/becoming.js`). A ruined city under a sky, with day and night
(`skyAt` in `map.js`): worse things walk the streets after dark, and the pawnshop is cheaper. In the Hall of Identities you choose one
race and one class, once. What's offered depends on what you've done, and each is a real difference in play, not
only a bonus. Then you can spend your saved stat points in any safe room. All of the races and classes are ours.

**Jobs** (`src/world/jobs.js`). Locals on Floors One and Three want things done, marked ❗ on the map. Every job has
two or more ways through it (fight, talk, search, bring something), and each pays differently and leaves its own
mark on the place. Talking a boss down counts as beating it.

**Duels** (`src/world/duel.js`). Two crawlers in the same quiet room can fight if both say yes, for a stake or for
fun. They take turns with a full bar of borrowed Health and Mana, so nobody is hurt and the stake is all that can
be lost. Somebody who stops answering can be called on it after 75 seconds.

**Skills in prompts** (`src/world/skill-use.js`). The engine reads each prompt for a skill the crawler has, named or
described, instead of leaving it to the AI to notice. Using one always gets a roll with its rank added, then the
skill rests. The page says so while you type.

**Skill ranks** (`src/world/ranks.js`). Every use of a skill, whether it works or not, has a chance to teach a
point, and a natural 20 always does. The Skills page has a bar for each skill. Attacking trains the skill
behind the weapon, and a weapon you've never been taught is learned after a few goes.

| Rank | Chance of a point | Uses to go up | What it's worth |
| --- | --- | --- | --- |
| 1 to 4 | 60% | 7 to 23 each | the rank, added to the roll |
| 5 to 9 | 35% | 71 to 214 each | +1 more on checks, or 1 more damage die |
| 10 to 14 | 12% | 1,250 to 5,417 each | from +3 and 3 dice at Rank 10 |
| 15 | | the cap | +15 and 10 dice |

The book gives no numbers for this, so the curve is ours. It is tuned so that crawlers on the first two floors stay
well under 10, and so that 10 to 15 is worth far more than everything before it. Ranks lent by an item don't train.

**Gear is built from parts** (`src/kit/`). An item is a base (shotgun, shield, cape), the parts fixed to it
(scope, bayonet, spikes), one element, what it's made of, and at most one other thing strapped on. The base
decides the slot and the hands, so a shield can't end up on a torso whatever the AI calls it. The AI GM
changes gear only by naming parts from that list, and the rules check that they fit.

**Fights in 3D** (`src/arena/`). A fight opens a small arena that shows everyone in the room with the gear
they have equipped. It only acts out rolls the host has settled; it never decides anything. `plan.js` (pure,
tested) turns the world into who stands where and what they do; `models.js` and `wear.js` have a model for every
base and part; `people.js`, `scene.js` and `arena.js` do the bodies, the rooms and the acting. Everything is
sculpted in code. It lowers its own quality on slow devices, and without WebGL the fight card works as before.
"How you look" on the sheet sets skin, hair, build or fur.

**The referee** (`src/world/referee.js`). The AI GM proposes and the rules decide, so talking the model
into something doesn't get you it. Every prompt is sized by what it is after, and so is every reward:

| Size | For example | What it takes |
| --- | --- | --- |
| Routine | look, listen, ask | nothing, or an easy roll |
| Risky | sneak, climb, persuade | DC 13 or more |
| Bold | craft, steal, find an item | DC 16 or more, rolled by the System |
| Long shot | guns, stats you name yourself, "I rolled a 20" | a natural 20, one try every 30 minutes |

- No item, loot box, healing, Mana or more than 1 Favor without a won roll. If the model hands one over
  anyway, the player is asked to roll for it. A lost roll wins nothing, whatever the model says.
- Items are cut to fit the roll (at most 1d8, one +1). Numbers in an AI-made item's description do nothing.
- Per hour, the GM can give at most 2 items or boxes, 3 Favor, 2 heals and 2 lots of Mana. A natural 20 goes past
  the limit on items, up to three times an hour (once, if it was typed in from a real die). If the GM forgets the
  prize, the System pays with a silver box. When there's no loot left to win, the player hears it before the roll.
- Something homemade that's used once (a bomb, a rigged charge) hits far harder than an ordinary stunt: up to 16 on
  a risky roll and 22 on a bold one, half again on a great one, and more on Floor Two. It's used up when it works or
  on a natural 1. Weapons, worn gear and potions are never used up this way.
- How hard a stunt can hit follows its Difficulty, not only the words the player used.
- Pushing the GM builds "heat", which raises DCs and brings on a System audit: a Charisma roll, or a fine.
- Walking into a danger room with something alive in it is a roll to spot the ambush. Searching beside a
  living monster gives it a swing, and changing gear once a fight has started takes an action.
- You can't walk away from a roll you owe. The human GM's own replies on the host page skip all of this.

**What the GM knows** (`src/world/rulebook.js`, `memory.js`). Every prompt carries the game's own rules, written from
the numbers the code uses, and the GM is told to check them before it answers. When a player asks about one, the true
rule is printed under the reply too, so a wrong answer can't stand. It also gets the last six exchanges whole, the
headlines of the twenty before, up to twenty things it chose to remember about this crawler (running jokes, feuds,
plans), their natural 20s and 1s, and who did what in the room. A mark nobody signed is never blamed on anyone.

**Story so far** (`src/world/story.js`, `story-store.js`, `story-ui.js`). Every exchange with the GM is kept whole, with
its roll and what came of it. The world only holds the newest ones, because all of it is sent to every player on
every change, so the host copies each finished exchange into its own browser database (IndexedDB). Players read
theirs on the Story tab and fetch older pages from the host, sealed like everything else on the relay. The host page
can read anyone's. Download Backup includes them, and Restore Backup puts them back.

**The play page.** The map and your notes are on one side, the room and the AI GM on the other. A fight takes
the big side, above the map, so the chat doesn't move. On a phone the order is map, fight, room, chat, notes.
Tap the map to walk; there are no separate walking buttons.

**Notes** (`src/world/notes-ui.js`). *My notes* are yours: write one, or press 📌 on any line in the feed. Each has
buttons to walk to where you wrote it, ask the GM about it, or unpin it. The GM reads them, and nobody else sees
them. *Left in this room* is what someone changed there for good. Everyone who visits sees those, and the GM
remembers them. Open one to see who left it, do something with it, keep it in your notes, or hide it for yourself.

**What the player sees.** Health and Mana bars stay pinned to the top; a hit drains the bar and says who
did it. In the feed, item names open a card with what the item really does, and rewards, damage and
directions stand out; when something points one way, that exit is marked until you take it. Tapping a skill
on the sheet uses it, and shows its countdown. AI voice lines queue up instead of cutting each other off.
If the GM doesn't answer within 30 seconds the player can take the prompt back.

**Redraws and presses** (`src/world/press-guard.js`). Both World pages redraw when the world changes. A redraw
waits while a button is held down, or the click would be lost with the old button. Messages float over
the page so they never move what's being pressed.

## Goblin Tunnel (`lab/`): Floor One if it were built from scratch

One playable 3D room, linked from the Crawl menu. It shares no saves, network or AI with Crawl World.
Three ideas, each held up by `tests/lab-rules.test.js`:

1. **Weapons gamble, the room is certain.** The wrench needs a d20. A shove into the pit, a kicked barrel,
   steam, the shelf and live water always do what the button says, because the button's text comes from
   running the same rules.
2. **Monsters show their next move.** Red tiles are hit next, whoever stands there. The hatched hearts are
   what ending the turn costs. The monsters' turn has no dice, so that forecast is exact.
3. **The crowd pays for variety.** A repeated trick earns half, so there is nothing to farm.

The text box only picks from the moves the room allows (`interpret`, a word matcher standing where an AI
would), so it can't be talked into a rifle.

| File | What |
| --- | --- |
| `lab/rules.js` | The whole game. Pure, tested, and played by bots in the tests. |
| `lab/main.js` | Taps, labels, choices and commentary. |
| `lab/stage.js` | Camera, floor markers, graphics levels, and acting out what the rules decided. |
| `lab/room.js`, `lab/sfx.js` | The set, and sounds made in code. |
| `src/arena/figures.js`, `clay.js`, `fx.js`, `post.js` | The cast, the sculpting material, the particles and the glow (copied from `pinball/src/render/post.js`), shared with Crawl World's fights. No image or model files. |

## The phone

Each player's phone is their crawler, built around their own spot on the map (`src/play.js`).
Three buttons along the bottom:

- **🗺️ Play** (home).
  - **The map is on top**, centred on your token. 🗺️ in its corner shows the whole map.
  - Tap a space to move there. While the story is running, the GM OKs it first; exploring or in
    free roam, you just go. In a chase your token runs with your rolls.
  - In a fight, tap an enemy to attack it.
  - 🔍 marks something worth a look, and green marks where to go.
  - **Under the map is one panel** with whatever is on you now, most urgent first:
    - an attack coming at you;
    - a card to read (or a question, or a role to pick);
    - something to search;
    - what you found;
    - the veteran's lead, or free roam.
  - When none of that needs you, the panel shows your choices: ⚔️ Attack, 🧪 Use item, 💬 Other.
  - While a card or a choice is waiting on you, the panel slides up and the map shrinks.
  - Once you tap ✓ I'm ready, the card folds to one line (tap it to read it again) and the map
    gets the room back.
- **🎒 You**: three pages.
  - **Sheet**: stats, attacks, skills, rules, auto-roll, step away, switch crawler.
  - **Gear**: inventory, equip, give; loot boxes open here (in a saferoom).
  - **Journal**: everything you found, and your achievements.
- **💬 Chat**: everything said tonight.

Rolls pop up over everything. The line under the health bar always says what's happening and
whether it's on you; tap it to jump there. The ❓ tour walks a new player through all of it
(`src/tutorial.js`).

## The TV

Nobody picks what the TV shows. After the lobby it follows the game (`src/tvstage.js`):

| The game | The TV |
| --- | --- |
| The lobby (the GM's **📺 Lobby** button, or a scene step that asks for it) | The join QR code over the pack's `cover`, and who has joined. |
| A story card, the narrator, an NPC talking, a rest | **The story stage:** the scene's `image` (or the `cover`) drifting slowly, the party standing in front of it (each crawler's `art`, breathing; whoever is rolling steps forward, anyone down slumps), the card or the narrator's bubble on top, and the battle map as a **minimap** in the rail. |
| Nothing to read, and the party is on the battle map | **The map,** big, with every token. A map nobody is on yet stays a minimap. |
| A chase (a scene whose `grid.chase` is running) | **The map,** big, even with the leg's card up: the tokens run the route leg by leg, with the leg's hazard and each runner's Ground over their token. The card moves to the bottom when the party is in the top half. |
| A fight | **The fight arena** (below): the map tilted into a 3D stage, monsters standing on it, the crawlers as coins, every move played out in slow motion. The rail keeps the round, its five steps and every foe's health (and who it's swinging at). |

**Every roll looks the same on the TV.** A fight's rolls play in the arena (below). Every other
roll, like a story card's check, a chase leg, a save or a trap's damage, gets the same 3D dice and
slow tally over whatever the TV is showing (`src/rollshow.js`). The rest of the screen dims, the
dice tumble and land, then the sum is written out line by line with what the roll is for
(for "Leg 2: …"), and the verdict follows (STANDARD SUCCESS, came up short…). One roll at a time,
each played through to its verdict: a chase leg's rolls play at their own pace, and only a long
backlog (a reconnect) plays the whole roll faster. The story card steps out of the way while the dice roll and comes back
with the result on it, so the tally never lands on top of the card's words.

The rail on the right always has the scene's title, the floor clock, and one line on what the table
is waiting for. The party's health runs along the bottom. Without `art`, `image` or `cover` the TV
still works: the story stage is a dark backdrop with the cards.

### The fight arena

When a fight starts, the TV swaps the flat map for a **3D arena** (`src/arena3d.js`, three.js in
`vendor/`): the scene's battle map becomes the floor, with the same hex or square grid, and the
scene's art becomes a blurred backdrop. The camera swoops in, "FIGHT!" (or the boss's title and
intro) stamps across the screen, then it frames whoever is acting.

- **Monsters** are cartoon puppets built from the pack (`src/look.js`, `src/puppet.js`): a body
  (humanoid, goblin, ape, beast, blob or flyer), colours and props come from the monster's `look`,
  or are guessed from its name and description. They breathe, lunge, flinch and fall. A boss is
  bigger and glows. A boss intro with no `portrait` in the pack shows the same puppet, standing
  still, in the intro's circle.
- **Crawlers and NPCs** are 3D coins with their portrait on the face and their colour on the rim,
  lying flat and floating just above the same cells as on the phones' maps. Moving a token on a
  phone (or the GM's console) glides the coin there. Hexes are drawn only on the map's floor, and
  everyone walks the way the rules let them go: along the floor, round walls and rock.
- **Health on the arena:** a coin wears its health as a ring around its rim (green to red,
  draining as it's hurt), so it can't drift off or pile up over a crowd. A coin's name shows only in
  the spotlight; the cards along the bottom name everyone. A monster has a small label over its
  head: its name, then a bar with its health in numbers (`7 / 12`). Labels are narrower than a
  space, so a row of monsters side by side keeps every label; the row behind lifts one line clear.
  A label that would still overlap hides until its monster is in the spotlight, and the rail lists
  every monster's health either way.
- **The spotlight:** each moment is about one pair, and the TV makes that pair unmistakable even
  when everyone is bunched together. The camera closes in (not so close that a crowd fills the
  screen). Everyone else dims and turns see-through, and their names and health hide. A bright arc
  runs from the one acting to the one it's aimed at. A gold marker and ring mark the actor, and a
  red marker and ring mark the target. The caption at the top reads "Pretzel Goblin 3 ➜ Theo", and the
  tally says what's at stake ("How hard it hits Theo: armor soaks some").
- **"Anyone want to 🤝 Intervene?"** shows on a miss only when someone can: another player is on a
  phone, and (with autopilot) it's a player's own roll. Autopilot closes a companion's miss at once.
- **Mobs that only close in move together.** On the mobs' turn, every mob that can't reach anyone
  yet steps up in one beat ("Pretzel Goblin 1, Pretzel Goblin 2 and 3 more close in"). A mob that
  can swing gets its own beat afterwards, spotlit. A dozen mobs walking up one by one used to keep
  the table waiting a minute before the first die.
- **Every step is a moment** (`src/fightshow.js`): who's attacking whom (an aim line), each roll as
  real 3D dice (d4, d6, d8, d10, d12 or d20, as many as were thrown) tumbling and settling, then
  the sum written out line by line (the tally bottom left, the dice bottom right): the die, each bonus, the total, then the number it
  needed and whether it got there ("Needs 14 · 17 ≥ 14 ✓"; a natural 20 or 1 says it beat the numbers), so
  the table can check the verdict for itself. Then the verdict (HIT!, DODGED!, MISSED), the damage number flying off the target and
  its health draining. A natural 1 or 20 glows.
- **Fight pace** (Setup tab, **🎬 Fight pace on the TV**): Slow-mo (the default), Normal or Quick.
  In Slow-mo the players' own rolls get the full slow motion; rolls nobody at the table made (a
  companion's, a monster's damage) play at Normal speed. The game waits for each moment to finish
  before autopilot takes its next step (never more than about 18 seconds behind; a backlog plays
  faster), and the phones show results at the same time as the TV. A fight on a scene without a
  battle map has no arena, so nothing waits for it.
- One blow at a time: once an attack hits, its damage is rolled and lands before autopilot settles
  anyone else's roll (it waits for a player to roll their damage), so the TV never shows a miss
  and then the monster falling to someone else's hit.
- A crawler who comes up short on a to-hit or Evade roll gets "anyone want to 🤝 Intervene?" on
  the TV, in its turn. A blow armor soaks completely says so ("armor soaked it all").
- **Fight graphics** (the TV's start screen, or `tv.html?gfx=`): **Auto**, Low, Medium, High, or
  **Flat** (the old 2D map). Auto starts at Medium, drops a level when the TV can't hold 48 fps
  for two seconds, and only climbs back after holding 57 fps. The fps shows in the arena's
  corner. The choice is saved on the TV.
- The arena only draws while a fight is on; the rest of the night costs nothing. If the browser
  can't do WebGL, the TV keeps the flat map.

The phones' roll screen throws the same 3D dice: tap **🎲 Roll for me** and the dice tumble on the
phone, then the sum is written out the same way.

The GM's one TV control is **📺 Lobby** at the top of the console: on, the TV shows the join code;
tap it again and the TV follows the game. The table tablet follows the game too: a fight while one
is on, else the story card, else the NPC the GM put there (**👤 Show on table**, tap again to clear;
moving to another scene clears it).

## The narrator

The GM console can read the **Read aloud** boxes out loud: **🎙️ Narrate** above a box reads what's
due now (the paragraphs the current step is about, or the ones no step covers), **▶** beside a
paragraph reads just that one, and **⏹ Stop** stops. A paragraph is **read once**: it's marked
"✓ read", the step that would read it again just shows **✓ Already read aloud**, and autopilot ticks
it off instead of reading it twice. When everything has been read, the button says **🎙️ Read it all
again**. The paragraph being read is
highlighted. Pick the voice, speed and pitch on the **Setup** tab (**▶ Test the voice** to hear it);
the choice is saved in that browser.

While it reads, the **TV shows the words in a Game Master chat bubble**, fading in as the voice says
them; the bubble fades away a few seconds after the paragraph ends (at once on Stop). Turn this off
with **Show the words on the TV** on the Narrator card. The TV keeps pace from where the voice
says it is (each sentence, and each word where the voice reports it), so it never runs ahead.
While the bubble is up, the card steps aside on the TV (they share the top of the stage) and comes
back when the voice is done. Under autopilot, **once every phone has
tapped ✓ I'm ready the voice stops** and the game moves on: a table that reads faster than the
voice doesn't sit through it (tap Ready after the voice if you want to hear it all).

- **Pre-recorded clips (optional):** Drop `.wav`, `.mp3`, `.ogg`, or `.m4a` files named
  `<sceneId>-<paragraphIndex>.wav` (e.g. `prologue-0.wav`) for scene Read aloud paragraphs, or
  `npc-<npcId>-<lineIndex>.wav` (e.g. `npc-gary-0.wav`) for NPC lines, into the private content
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

## Voices (recorded clips)

Recorded clips make the game sound like more than one person. Each kind of line has its own voice:

| Role | Default voice | Reads |
|---|---|---|
| 📖 Narrator | Algenib | scene Read aloud paragraphs |
| 📣 System host | Laomedeia | announcements, achievements, loot, autopilot's story cards (their question, and the story the rolls unlock), mid-fight messages, 🧭 nudges, answers to a rest |
| ⚔️ Fight caller | Fenrir | short stingers: fight on, ambush, round over, fight over, crawler down |
| 👑 Boss | Alnilam | the boss intro |
| 💬 NPCs | one voice each from a pool | NPC lines (`npc-<id>-<n>`), and an NPC's nudge or rest line |

`node crawl/voices.mjs plan --content ../rpg-gamemaster` lists every clip and who reads it.
`node crawl/voices.mjs record --content ../rpg-gamemaster` records the missing ones with Gemini
text-to-speech (`--only narrator|system|fight|boss|npc|npc:<id>`, `--limit N`, `--force` to redo).
It reads the API key from `~/.config/gemini-api/api-key.txt` or `GEMINI_API_KEY`; never put the key in
either repo. The free tier allows only a few requests a day, so it records many lines in one request
(up to 20) and splits the audio. A batch that doesn't split cleanly is read again in two halves, and
only a clip that came out wrong is re-recorded on its own.

**Listening to the clips (optional, recommended).** With `pip install faster-whisper`, the recorder
listens to each batch on this computer (`crawl/tools/hear.py`, a speech-to-text model; the first run
downloads it, about 0.5 GB, and no audio leaves the computer). It cuts after each line's last spoken
word rather than at the longest pause, and keeps a clip only if it says its line (at most one word in
five missing, wrong or extra). Without it, cuts go at the pauses and a clip only has to be about the
right length for its text. `node crawl/voices.mjs check --content ../rpg-gamemaster` listens to every
recorded clip and lists any that don't say their line; `--delete` removes them so `record` redoes
them. A misheard name can be a false alarm, so listen to the list before deleting. What it heard is
kept in the content folder's `.heard.json` (git-ignored there), so the next check only listens to
new or re-recorded clips.

Clips are named `<scene>-<n>`, `npc-<id>-<n>`, `announce-<id>`, `ach-<id>`, `loot-<id>`, `boss-<id>`
and `sys-*`. Everything else a card or nudge says is `line-<who>-<hash>`: named from who says it
(`system` or an NPC id) and its words, so the same words anywhere share one clip, the GM console
finds the clip from the text on screen, and a line edited in the pack shows up as not recorded yet
in `plan`. Lines with a `{placeholder}` (a name filled in at play time) can't be recorded. Clips
live in the private content repo's `audio/` folder. They hold
adventure text, so the script refuses to write them inside this public repo. Override the cast in the
pack's `voices`. A clip plays only when nothing else is being read; lines without a clip show on
screen silently (or in the Mac voice for Read aloud).

## Autopilot (playing without a GM)

**🤖 Autopilot** at the top of the GM console lets the party play with nobody at the console. Leave
the GM window open (it does the work), switch autopilot on, and the table takes it from there:

- **It goes at the table's pace.** Everything the players need to take in stays on a card on the TV,
  the table tablet and every phone until **every phone taps ✓ I'm ready**: the read-aloud (also
  spoken by the narrator when there's a recorded clip or a Mac voice), an NPC's line (with their face),
  a System message, who earned an achievement or a loot box, the boss arriving, and how each fight went.
  Autopilot never moves a card on by itself, so talk as long as you like. The GM, or **Move on for
  everyone** on the table tablet, can still push it along. Cards are coloured by who's talking:
  📖 the story, 💬 an NPC, 📣 the System, 🏆 a reward, ⚔️ a recap, 👑 a boss.
- **Story steps** that need rolls send them to the phones with the card; the card shows everyone's
  results. Some cards ask a question ("Who crosses the bridge?"), answered on any phone (and fixable
  until the System acts on it).
- **What's happening now** is one line on every screen: on the TV in the rail on the right, on the table
  tablet at the top, and under each phone's header (in red when it's on you: "Your move: 2
  actions", "You're being attacked! Evade or take it.", "Read the card, then tap Ready"). Tap it on a
  phone to jump to the right tab.
- **💬 Chat** (a phone tab, with or without autopilot) keeps everything said tonight, newest at the bottom like a messaging
  app: what the NPCs say, the veteran and the players following it, the story cards (and the
  story a roll unlocks), System and GM messages. Two people talking at once, or a card that went by
  while you rolled: scroll back up and read it. It follows new lines while you're at the bottom;
  scrolled up, it stays put and offers **↓ New messages**. A dot on the tab means something new was
  said. The phone keeps its own copy (300 lines; a reload keeps it), and your 🏆 achievements are
  at the top of the tab (`src/transcript.js`).
- **Rewards** that go to "whoever did it" are worked out from the fight (the killing blow, who was hit
  by what) or from an earlier card (who got hurt, the best roll). When it can't tell, it asks the phones.
- **Fights:** it declares the mobs' attacks (one each a round; a Boss swings once and also uses each
  once-a-round special, like a barrel), at players and companions alike, rolls their damage, announces
  results (leaving a few seconds for AI Favor and Intervene on a player's roll; a companion's miss
  closes straight away, and companion and mob-on-companion rolls move briskly), and plays the encounter's own moments
  (on a card, like the story). Every blow plays on the TV and table: the attacker, their weapon's
  icon flying or swinging, and the target taking the damage (or a MISS / DODGED). **Each round ends
  on a recap card**: who hit whom for how much, everyone's health (monsters by how they look, never
  their numbers), and "Talk it over, then tap Ready" before the next round starts. When the last
  monster drops, a "Fight over" card says who did the most damage and who took the hits.
  A hit's card shows what got through and, when armor or health slots soaked some, what was rolled
  ("rolled 14 · armor soaked 2"); a mob going down is called out after the blow that did it, and
  the phone of whoever landed it says so. The phone's target list says who each mob went for.
- **Icons:** every attack and skill gets one from its name (🗡️ swords, 🔨 clubs and fists, 🏹 bows,
  ✨⚡🔥 magic, 💣 explosives, 🥷 stealth, 🔍 searching…), on the phone's attack list, sheet and
  roll screen. An attack or skill with its own `"icon"` in the pack keeps it.
- **Players pick first.** A fight's crawler step goes in passes of one action each: every player
  picks (or taps ✓ I'm done this round) and their phone says "🔒 Your pick is locked in" until the
  rest have picked; then the companions pick, and everything plays out quickest first (highest
  DEX). The book lets the party act in any order, so DEX is the tiebreak. Then the next pass, for
  whoever has an action left.
- **Rewards come once.** Loot boxes given at the same moment (the killer's box and everyone else's)
  go on one "🎁 Loot boxes for everyone" card that lists who got which, and an achievement shows on
  its card only (the TV's pop-up just plays the sound).
- **Exploring between scenes:** when a scene's map marks a way out (`grid.exits`), the end of the
  scene (or its break) doesn't jump to the next one. An "Explore" card says where the door is, it
  glows green on the TV and the phones' maps, and the party is free to look around, heal, open loot and
  propose a rest. The next scene starts when a player walks their token onto the door. This needs
  someone on a phone; with nobody on one, autopilot goes straight on.
- **Waiting:** by default there's **no time limit**: autopilot waits while the table talks it over
  and explores. A player taps **✓ I'm done this round** when they have actions left they don't want.
  The GM can set a limit on the **Setup** tab (1, 2 or 5 minutes); then the phone counts down and
  autopilot rolls for them, takes the hit for them, or moves the round on. Cards never time out.
- **🤝 Companions:** every crawler nobody picked comes along and plays itself (`src/companions.js`).
  On its turn it pours a potion into a friend who's dying, heals itself when it's down to 40%
  (the Heal spell if it has the mana, else a potion), and otherwise attacks the weakest mob still up
  with its best attack. It Evades when it can spare the action or the hit would hurt, and keeps one
  action to attack with. Out of a fight its token follows the nearest player's on the battle map.
  Fights are sized for the whole party (everyone not 💤 sitting out), as the adventure expects.
  That's **solo mode**: open the GM console, turn on 🤖 Autopilot, pick one crawler on your phone,
  and the rest of the party plays itself. A player who steps away is played the same way.
- **🎓 The veteran:** on the **Setup** tab the GM can make one companion the veteran: it plays
  like someone with hundreds of tabletop games behind them, who spots this adventure's secrets by
  the pattern ("a counter with the lights still on in a dead mall? Check behind it") and loves to roleplay (`src/veteran.js`). Under
  autopilot, outside fights, it **leads by example**: before a step the pack marks, it says why
  something's worth a look in the party chat (a bubble on the TV, a message on the phones), walks
  over on the map (the spot glows), and waits. A player takes the lead with the phone's button
  ("💬 Talk to Gary", "🔍 Search the counter") or by walking their token over; they roll
  if it calls for a roll, and the veteran cheers them on. If nobody bites in 45 seconds it says it
  plainer; 45 seconds after that it does it itself, in character. It also models the table talk:
  it gives its own intro first and answers an NPC's question before the others. With nobody on a
  phone it just does everything. A player can pick the veteran up at any time; it's then theirs.
- **What it doesn't do:** judgement calls. A step with no player version in the pack is skipped
  (the GM console log says so), anything a player does that isn't an attack or a usable item is
  noted for the table to play out, and nothing improvised happens. Optional scenes marked
  `"auto": { "skip": true }` are passed over.

**Taking over.** Switching autopilot off (or autopilot stopping itself: the whole party is down, it
got stuck, or a step was refused) puts a **"🧑 You're the GM now"** banner at the top of the GM
console: why it stopped, where things stand (scene, step, fight round, the card on screen, rolls
still out, queued player actions) and the last few things that happened, with **▶ Open the scene**
and **✓ Got it**. The phones and TV only see "Autopilot off"; the banner is GM-only.

For testing, `gm.html?autopilotWait=4` shortens the 30-second wait to 4.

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
node crawl/logs.mjs send     # push the logs to the PRIVATE content repo now (the server does it by itself too)
```

**The logs send themselves.** The server pushes them to the private content repo's `crawl-logs`
branch a minute after it starts (so a night that never got sent goes then), every 10 minutes while
anything new was logged, and when you stop it (Ctrl+C, or closing the Terminal window). The GM
console's **Setup** tab shows when it last sent, with **📤 Send the log now**. It's a separate branch
built without touching the content repo's checkout, so it never commits to `main`, never stages your
own edits and never conflicts. If a push fails (no internet, GitHub wants a login), the server says
so and tries again later. `--no-send` (or `CRAWL_SEND_LOGS=0`) keeps the logs on the Mac only.

**On the website** there's no server, so the GM console keeps the night's log instead. The phones,
TV and table send their entries up through the room (sealed like every other message). The console
gathers them with its own and leaves them on the relay at `logs/<box>`, every 5 minutes, when
you press **📤 Save the log now** (Setup tab), and when you press **⏹ End game night**. Each piece is
sealed with a key made from the GM key, under a box name made from it too, so Firebase only ever
holds noise, and nobody without the GM key can find it. To bring them home:

```sh
node crawl/logs.mjs fetch    # open them with the GM key in <content>/crawl-keys.json, write them to
                             # <content>/logs/crawl-<date>_<time>-web.jsonl, clear them off the relay,
                             # and push them to crawl-logs like `send` (--no-send: just fetch)
```

A Claude session that has the private content repo can run the same command, so "check the logs"
works right after you end the night. The relay's rules (`firebase-rules.json`) let only a listed GM
leave a piece, and anyone holding the box name read or clear one. Paste the rules into the Firebase
console again after updating (the combined ones: `node nerf-gun-fight/tools/firebase-rules.mjs`),
or every save says the relay said no. Pieces nobody fetched are cleared off the relay after 30 days
(`LOG_KEEP_DAYS` in `src/relaylog.js`; the GM console does it once per session), so fetch a night's
log within a month if you want it.

What's logged, on purpose:

| Where | What |
| --- | --- |
| Server | Start (which version of the app and content, Node, the Wi-Fi address), every screen connecting and dropping, every message relayed (who asked for what), refused or bad messages, crashes, stats every 5 minutes. |
| GM console | The pack loaded (and its problems); **every game action** with who sent it, whether it was refused, and what it changed (the game's own log line, health, mana, effects, monsters, token moves, move requests, scene, fight round and phase); a **full game snapshot** on load, scene changes, fight start/end, rests, every 40 actions, any crash, and every 🐞. A bug in the rules code no longer breaks the console: the action is refused and logged. |
| Every screen | Page loads (screen size, browser), connection drops and reconnects, requests that failed or were refused, the screen going to sleep, and any uncaught error with where it happened. |
| TV and table | What they show, each time it changes. |

Logs hold names and details from the adventure, so they stay on the Mac or go to the private repo
only; sending refuses to push from (or to) this public repo. Logging never runs per frame:
entries are sent in small batches every couple of seconds (errors and 🐞 at once), and a flood guard
caps any one screen at 150 entries per 10 seconds. In sample mode (no server) a screen's recent
entries are only kept in memory, as `window.crawlLog` in the browser's dev tools.

## Keeping the book content private

This repository is **public**. The adventure, rules text, stat blocks and art from the purchased
game are **never committed here**. They live only in the private `rpg-gamemaster` repo / folder on
the GM's Mac, and `server.mjs` serves them on the home network only (or, with `--tunnel`, only to
holders of the night's join link):

- `pack.json` (everything, GM notes included) and any recorded clips under `audio/` only to the GM:
  requests from the Mac itself, or a device that opened the GM link with the key the server prints.
- Images under `img/` to anyone on the Wi-Fi (the TV, tablet and phones need them).
- **The one exception: `crawl/sealed/`**, the encrypted copy for game night from the website. It is
  unreadable without the keys, which stay in the private folder; its file names give nothing away.
  Never put unsealed content or `crawl-keys.json` in this repo.
- Every other screen only ever receives `publicView()` (`src/view.js`): no GM notes, no read-aloud
  text. A monster's health (`12 / 20`) and its Evade (the number to hit it) are on show, and so is
  the number each roll needs, so the table can check every hit and miss. The one
  exception is the narrator: a read-aloud paragraph goes to the screens while it is being read out
  loud, for the TV's chat bubble.

## How a fight works

A round has five steps. The GM moves through them with the stepper on the Fight tab; the TV, the
table and every phone show the current step.

1. **Mobs declare.** The GM picks what each monster does and who it targets (one crawler, or
   **Everyone** for an area attack), with Advantage or Disadvantage if the situation calls for it.
   The table tablet shows each monster's aim; the targeted phone shows ⚔️ Incoming! at the top of its panel. On a
   battle map a mob out of reach uses its Move to close in first when the GM taps its attack
   (once a round); if it still can't reach, the console says so.
2. **Crawlers react.** A targeted player chooses **Evade (1 action)** or **Take it**. An Evade is a
   d20 check against the attack's Difficulty, which the card shows ("🎯 Evade needs 13 or more").
   A Disadvantaged attack gives a free Evade. The card also says in words whether this one is worth an Evade ("a big hit,
   about even odds" or "a small hit for you, keep your action"): an Evade costs an action, and
   missing it by 10+ or rolling a 1 adds damage and an injury, so small hits are better taken.
   Evading never draws attacks; the mobs already picked their targets.
3. **Mobs strike.** Every attack that wasn't evaded hits. The GM rolls damage; the console shows the
   damage after DR, resistance and health slots, and the GM taps **Apply**.
4. **Crawlers act.** Players send actions from their phones. Each costs one of their 2 actions a
   round. For an attack, the GM taps **Roll**, and the phone asks the player how they want to roll:
   **🎲 Roll for me** (a fair crypto-random die) or **✋ I'll roll real dice** (tap the faces).
   **☐ Always roll for me** turns on auto-roll for that phone: each roll shows what's being rolled
   for a moment, then rolls itself. Every auto roll shows **Auto-roll is on · Turn off** (plus
   **✋ Let me roll this one** before it rolls); the Play screen shows the same while it's on, and
   You ▸ Sheet has the switch.
   A crawler at half health or less who carries a heal (a potion, or a spell they have the mana
   for) gets a one-tap **Use … on me** button above the phone's choices. **💬 Other** can't be
   sent empty.
   The GM then announces the degree: Critical, Amazing, Success, Near Miss, Fail, Major Fail or
   Critical Fail.
5. **Clean up.** Dying crawlers tick down, damage-over-time effects are flagged for the GM, and
   actions reset.

**Distances** follow the book (Rules for Survival, and each attack's own entry), measured on the
battle map (5 ft a cell):

- An attack reaches as far as its `range`: melee is the next space (5 ft) unless it says more (a
  spear's 10 ft reach, a bow's 100 ft, a spell's line of sight). A punch can't land from 45 ft.
- Every action comes with a 10 ft **Step**, so a crawler 10 ft from a mob steps in and swings for
  one action. Farther than that, they **🏃 Move** first: a Move Action (1 action) covers their Move
  plus a Step (20 + 10 ft).
- Nobody walks through enemies. Allies can be passed but not stood on.
- A mob gets one Move and one other action a round, so it closes up to 40 ft (its Move, the Move's
  Step and the Step with its attack) and only swings at someone in reach. Autopilot walks mobs in
  this way; the GM's declare is refused when the target is too far ("Move it first").
- On the phone, each attack says how far it reaches, and each target says how far away it is: "in
  reach", "you'll step in to swing", or "too far" with a **🏃 Move toward it (1 action)** button.
  Tapping a mob on the phone's map picks it, with the best weapon that reaches it, and the panel
  is then one card: the mob, the weapons as chips, and **⚔️ Attack**. The map shades how far one
  Move goes. AI companions walk up to a mob before they swing.
- An attack queued at a mob that's already down when it comes up doesn't happen: the player
  gets the action back and their phone says why.
- Not modelled yet: the range of thrown items and potions on allies, and reach being blocked by
  someone standing in between.

**Ambush** (Scene tab, 🗡️) starts with a surprise step: each crawler gets one action before the
mobs declare.

Before the GM announces a result, a player can spend **AI Favor** to reroll their d20 (not on a
natural 1, once per check). After a failed check is announced, any other player can
**Intervene** (+1d6, costs an action) before the GM closes it. Advantage rolls 2d20 and keeps the
higher one; Disadvantage keeps the lower one. The roll pad shows both dice and dims the one it dropped.

Health is a bar of slots. Damage is spent in whole slots, and whatever is left over is lost. Every
screen draws it as one filled bar (red to green) with the numbers on it, `23 / 40`, for crawlers
and monsters alike. A
crawler at 0 is Dying, with a few rounds for someone to heal them. Injuries from bad Evades land
when the fight ends and clear with rest (Show tab: short, long and full-day rests, plus the floor
clock).

**The GM approves every result.** The app does the arithmetic and the GM makes the call; every
number can be overridden.

## The GM coach

The console is built for a first-time GM. It always says what to do next.

- **Scene tab, "What to do now":** the scene's goal, then one step at a time (the pack's `beats`).
  Each step has the button that does it (show an NPC line, start the fight, open a loot box, award an
  achievement, start a timer…) and **✓ Done**. The whole checklist folds out below. When every step
  is done it offers the break the book suggests and **▶ Go to next**.
- **GM tips:** the pack's `tips` show as brown boxes under the steps, like the tip boxes in a printed
  adventure.
- **Live panel (right):** the current step and its button, so the GM can run a scene from there.
- **In a fight:** the Fight tab and the live panel list what this step needs: who hasn't declared,
  who still has to Evade, hits to roll, actions left, Dying crawlers, and every mob down ("End the
  fight"). The encounter's own prompts (`guide`) appear on the round, the first kill or a big hit.
  It warns when some crawlers have no phone, because fights are sized by crawlers on phones.

**Crawler sheets (Setup tab):** a pack can carry other versions of the crawlers (`sheetSets`), for
example Level 1 sheets. The adventure's own sheets are the default. Switching starts the game over.

## Campaigns and Session Zero

The landing page (`index.html`) has a big **I'm a player** button for phones, and two campaign
cards for the host:

- **The original one-shot**: the adventure as it has always run (`pack.json`, `crawl-pack/1`).
- **Floor One, from Level 1**: a longer campaign that starts before anyone has a crawler
  (`gm.html?campaign=floor-one`). The GM console remembers the last one picked; the Setup tab can
  switch (that starts a new game).

A campaign starts with **Session Zero** (`src/campaign/session.js`, pure, with tests), in phases
the GM steps through (or the autopilot does):

1. **Gather.** Players join on their phones (name, then the content warning with anything to keep
   off-screen, which nobody else sees), then **take a ready-made crawler** or **build their own**.
   The builder (`src/campaign/builder.js` + `src/sessionphone.js`) walks through who you are,
   four background tables (roll or pick, two skills each, no double-dipping), stats (the array or
   1d6 each, rolled on the TV, once), how you fight (a weapon, a hand-to-hand style, or a spell if
   your INT allows), what haunts you, the night it happened, and what you had on you. Drafts save on
   the phone. The TV shows the QR code and everyone's progress; the GM can allow a re-roll, allow an
   animal crawler, or remove a player.
2. **Reveal.** Each crawler flips up on the TV with who's playing it.
3. **The Announcement**, on a green System terminal; then a **countdown**.
4. **The stairs**, read aloud.
5. **The door**: everyone votes on their phone. For now this ends on a "to be continued" teaser:
   the floor itself is the next build.

Each phone waits for its player's **Continue** before the next part, like the rest of the game.

The campaign's content is its own pack (`crawl-pack/2`, `kind: "campaign"`): the builder tables,
ready-made crawlers, items, the opening scenes, the door question and the safety list. The real one
is `floor-one.json` in the private content folder (sealed into `sealed/` like `pack.json`, served
to the GM only in party mode). `demo/floor-one.json` is a made-up stand-in with invented tables
and text, for sample mode and the tests.

## Content pack format (`pack.json`, format `crawl-pack/1`)

`demo/pack.json` is a complete example. Image paths are relative to the pack (`img/goblin.png`).
`validatePack()` (`src/pack.js`) checks it when the GM console loads it and lists problems on the
Setup tab. Write `[?]` in any text that couldn't be read from a photo; the Setup tab counts them.

```jsonc
{
  "format": "crawl-pack/1", "id": "unique-id", "title": "Shown on the TV", "cover": "img/cover.jpg",
  "sheetsLabel": "Name of the default crawler sheets", "sheetsNote": "…", "startFloor": 2,
  "sheetSets": [{ "id": "level-1", "label": "Level 1 sheets", "note": "…", "crawlers": [ /* same shape as crawlers, same ids */ ] }],
  "rules": { "statMods": true, "healthSlotIsConMod": true, "degreeNames": { "crit": "…", "amazing": "…" },
             "difficultyBase": 10, "bigMargin": 10, "nearMiss": 2, "mobAdvantage": 5, "actionsPerRound": 2,
             "surpriseActions": 1, "intervene": "1d6", "dayHours": 30, "floorHours": { "1": 150 },
             "rests": { "short": { "hours": 2, "slots": 5 } }, "notes": "…" },   // all optional; defaults in DEFAULT_RULES
  "tiers": { "bronze": { "label": "Bronze", "color": "#c98a4b" } },
  "crawlers": [{
    "id", "name", "race", "pronouns", "level", "crawlerNumber", "class", "floor", "portrait", "art", "blurb",
    "stats": { "str": { "enhanced": 6, "unenhanced": 6, "mod": 3 }, "int": …, "con": …, "dex": …, "cha": … },
    "health": { "max": 20, "boxes": 10 }, "evade": 2, "armor": 0,
    "move": 20, "step": 10, "aiFavor": 1, "size": "Medium (4)", "mana": { "max": 2 },
    "attacks": [{ "name": "Maul", "rank": 3, "statMod": 3, "damage": "1d10+3", "effects": "Two-handed" },
                { "name": "Bow", "range": 100, "rank": 2, "statMod": 2, "damage": "1d8+2" }],   // range: feet, or "sight"; melee (5 ft) if left out
    "inventory": [{ "itemId": "maul", "qty": 1, "equipped": true }],
    "skills": [{ "name": "Climbing", "rank": 2, "stat": "str", "type": "Unopposed", "notes": "" }],   // no stat = passive
    "notes": [{ "title": "Loose end", "text": "…" }]
  }],
  "items": [{ "id", "name", "kind": "weapon|armor|consumable|misc", "icon": "🔨", "equippable": true, "usable": false, "rarity": "", "text", "use": { "healSlots": 2 } }],
  "monsters": [{ "id", "name", "short", "portrait", "description", "gmNotes", "level", "health": { "max": 16, "boxes": 4 }, "evade": 12, "dr": 1,
    "resist": ["fire"], "immune": [], "vulnerable": [],
    "move": 20, "step": 10,   // feet; default 20 and 10
    "attacks": [{ "name": "Ram", "difficulty": 12, "damage": "1d6+2", "type": "blunt", "area": false, "effects": "" },
                { "name": "Barrel", "difficulty": 14, "damage": "2d8", "range": 60, "blast": 20, "area": true }],   // blast: feet around the first target
    "boss": { "title": "Floor Boss", "intro": "…" },
    // how the TV's fight arena draws it (all optional; guessed from name and description if missing):
    "size": "medium",   // small|medium|large|huge
    "look": { "body": "humanoid|goblin|ape|beast|blob|flyer", "skin": "#c9a27a", "fur": "#6b4a2b", "cloth": "#3a5fbf", "eyes": "#ff3b2f",
              "extras": ["hat", "visor", "horns", "club", "sword", "staff", "bow", "tail", "crown", "shirt", "medals"] } }],
  "npcs": [{ "id", "name", "portrait", "description", "lines": ["…"], "gmNotes": "…" }],
  "scenes": [{ "id", "title", "subtitle", "image", "map", "readAloud": ["…"], "gmNotes": ["…"], "npcs": ["npc-id"],
    "grid": { "type": "hex|square", "cols": 30, "width": 1920, "height": 1080, "feet": 5, "board": "shared-name",
      "party": [[3, 15], [4, 15]], "foes": [[18, 4]], "npcs": { "npc-id": [20, 9] },
      "mask": ["##....##", "#......#"],   // optional: the floor, one string per row, '#' = rock/wall/drop-off
      "exits": [{ "to": "scene-id", "label": "the saferoom door", "cells": [[23, 7], [23, 8]] }] },   // optional: walk out to move on (autopilot)
    "encounters": [{ "id", "label", "monsters": [{ "monsterId": "…", "count": 3 }, { "monsterId": "…", "perCrawler": 2 }],
      "guide": [{ "when": { "firstDown": true }, "text": "{killer} gets an achievement", "do": { "achievement": "id", "on": "killer" } }] }],
    "goal": "What this scene is for", "breakMinutes": 10, "next": "scene-id",   // next: null = the last scene
    "beats": [{ "text": "Show the NPC", "tip": "…", "do": { "npc": "npc-id", "line": 0 }, "auto": { "text": "…" } }],   // do: { "approach": "npc-id" } walks them up on the map first
    "auto": { "skip": true },   // optional scene: autopilot passes over it
    // the veteran (src/veteran.js): a beat's vet line and/or lead (the step waits for someone to do it)
    //   beats[n].vet: { "say": "…", "lead": { "say": "beckon", "hint": "plainer", "line": "what it says doing it itself",
    //                   "act": "checks the cart", "button": "🔍 Search", "near": "npc-id" | "spot": [col, row], "wait": 45000 } }
    // and extras off the main path, found before step `before` (0-based; the step count = after the last):
    "secrets": [{ "id": "…", "before": 2, "spot": [5, 5], "title": "🔍 …", "say": "…", "hint": "…", "line": "…", "act": "…", "button": "…",
      "roll": { "skill": "Perception", "stat": "int", "difficulty": 12 }, "find": "what they found", "miss": "…",
      "give": [{ "itemId": "…", "qty": "2d6" }], "loot": "loot-box-id", "refill": "mana" }],
    // any veteran line can be { "crawler-id": "…", "*": "…" } to suit whoever the veteran is; "{name}" is its name
    "saferoom": true,
    "rest": { "allow": "safe|risky|no", "chance": 0.5, "ambush": "encounter-id", "say": "…", "npc": "npc-id", "line": "…" },
    "nudges": [{ "when": "quiet|wander|rest|any", "title": "🧭 It’s obvious that…", "text": "…", "npc": "npc-id", "line": "…" }],
    "tips": [{ "title": "GM Tip: …", "text": "…" }] }],
  "veteran": { "hello": "how it introduces itself", "praise": ["when a player takes its lead", "…"] },
  "voices": { "narrator": { "voice": "algenib", "style": "how to say it" }, "system": {…}, "fight": {…}, "boss": {…},
    "npcs": { "npc-id": { "voice": "…", "style": "…" } } },
  "announcements": [{ "id", "title", "text" }],
  "achievements": [{ "id", "title", "text", "reward", "favor": 1, "lootBoxId": "box-id" }],   // favor and lootBoxId are given when awarded
  "lootBoxes": [{ "id", "name", "tier": "bronze", "items": [{ "itemId": "…", "qty": 1 }] }],
  "effects": [{ "id", "name", "kind": "debuff|buff", "text", "penalty": -1, "adv": "adv|dis", "on": "attack",
    "once": true, "rounds": 2, "roundDamage": "1d6+F", "stackable": false, "endsOn": "combat|short|long|full",
    "worse": "effect-id", "fightWarning": "Every mob goes after {who} this round." }],
  "reference": [{ "id", "title", "audience": "all|gm", "body": ["…"] }]
}
```

- `rounds` on an effect: it lasts through the round after the one it was given in, then wears off at
  clean up; any left when the fight ends go with it. (Dying has its own clock.)
- `short` on a monster: the name its numbered copies get in a fight ("Goblin 3" instead of a long
  name repeated six times).
- `saferoom`: `true` marks a scene that takes place in a saferoom. Loot boxes only open there: on
  a phone, a box waits locked (🔒) everywhere else, and the GM console's button becomes "Open
  anyway" (with a confirm). A pack that marks no scene as a saferoom doesn't use the rule, so its
  boxes open anywhere.
- `rest`: what happens when the players ask to rest in this scene. `safe` rests go through after
  the vote (and the GM's OK if there is a GM); `risky` ones roll `chance` for the `ambush` fight;
  `no` refuses with `say` (or the NPC's `line`). Leave it out and a rest is `risky` with a 25%
  chance. Any rest is also refused mid-fight, when nobody needs it, or when it would burn more than
  a quarter of the floor's remaining hours.
- `nudges`: what the table hears when the players stall. `quiet` fires when a card has waited
  8 minutes with nobody touching anything, `wander` after three "Other" actions that don't move the
  story, `rest` when a rest is refused, `any` for all three. At most three per scene, five minutes apart. Each is a 🧭 card
  (`title`, `text`) or an NPC push (`npc` with a `line`).
- `voices`: who reads which clip in `voices.mjs` (see **Voices**). Missing roles use the defaults.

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

A beat's or guide prompt's `do` is one of: `narrate` (`true` or read-aloud indexes), `npc` + `line`, `announce`,
`fight` (+ `ambush`), `achievement` or `loot` (+ `pick` to choose crawlers), `bossIntro`, `timer` (minutes) +
`label`, `tv` (`lobby|scene|map`), `rest`, `scene`, or `sitOut: "unclaimed"`. A `timer` with
`"race": true` is a countdown the story runs against (the floor collapsing): the game goes on while
it ticks, the TV shows it in red in place of the floor clock, and once it runs out the TV shows its
`done` text ("The floor is collapsing!"); `"timer": "off"` takes it off the TV. `clock` sets the floor
clock's hours, or `null` takes it off the screens (the floor is gone). Encounter
`guide` prompts take `when` keys `round`, `fromRound`, `downs`, `firstDown`, `bigHitOn` (a monster
id: a Critical or Amazing hit on it), `timeUp` (a race's countdown has run out) and `phase`; text
can use `{killer}`, `{by}` and `{round}`, and `do` can also be `effect` + `on` (`killer`, `by`, or
`all`: everyone still standing), or `endFight`. The full list is at the top of `src/guide.js`.

A step's `auto` is what autopilot does with it (`src/autopilot.js`). Without one, a step with a `do`
just does it; a step without either is skipped. `auto` can have:

- `title`, `text`: the player-safe card (no GM-only secrets: everyone sees it). A card waits for Continue.
- `ask`: a question answered on the phones by ticking crawlers. On a `pick` step (`achievement` or
  `loot` with `pick`), the answer is who gets it.
- `roll`: `{ skill, stat, expr?, difficulty, who?, adv?, bonus?, help?, untrained?, label? }`. A crawler
  with the skill rolls `d20 + rank + stat`; without it, the stat at Disadvantage (unless
  `untrained: "ok"`). `difficulty` is a number, `"skill"` (unopposed: 10 + 2 × Floor) or left out (a stat
  check: 10 + Floor). `who`: everyone (default), `"ask"` (the answer to `ask`) or a list of crawler
  ids. `bonus`: a number or `"move"` (+1 per 10 ft of Move, for chases). `help: { expr, label }`: an
  NPC's Help die, rolled and added.
- `reveal: [{ min, text }]`: more text on the card once the rolls are in, for each `min` the best total reached.
- `damage: { expr, type?, label?, on: "all"|"fail"|"major", half?: "success" }`: after the rolls, damage
  to the crawlers whose roll matched (`half: "success"`: a success takes half).
- `score: { ground: [step indexes] }` + `showScore`: a chase's Ground from those steps' rolls
  (Amazing or better +2, Success +1, Near Miss 0, Fail −1, Major Fail −2, Critical Fail out; 4 at any
  point catches the quarry). `cases: [{ ground: 4, …auto fields, do? }, …, { … }]`: the first case
  whose `ground` the best crawler reached (the last case catches the rest) replaces the step's fields.
  A step whose fields (or picked case) have a card **and** a `do.fight` shows the card first, and the
  fight starts once everyone taps Ready, exactly once.
- A chase's map: the grid's `chase` (`src/chase.js`) runs the tokens along a route while the chase's
  cards play. `route` is a list of waypoints, start to finish, and the run keeps to the floor
  between them. `spacing` is cells between runners per point of Ground (default 2). `legs` are
  `[{ step, to, hazard? }]`: the leg's card (a step index), where the quarry finishes the leg, and a
  hazard on the map, `{ fx: junk|blast|fire|torch|dust, cells, at: start|run, on?: major|fail }`.
  `quarry` is `[{ from, npc | monster }]`, who's being chased from which step. `pursuers` is
  `{ from, monster, count }`, something chasing the party. `until` is the step where the chase
  ends (default: after the last leg). Each runner ends a leg (4 − Ground) × spacing cells behind
  the quarry. A Critical Fail stops where they are, and falls out of the chase. Phones can't move
  their token during a chase: it runs with them. A fight that starts at the end puts its mobs where
  the pursuers stand.
- `stations: [{ id, label, text?, skill?, stat?, difficulty?, untrained?, bonus?, adv?, success?, fail?, empty? }]`
  (two or more): a leg where everyone has a different job, the way the book runs a run like this
  (one crawler steers while the others keep the road clear). `src/roam.js`.
  - The card lists the roles, and each player picks one on their phone (tap again to change it).
  - Once every player has picked, the companions (crawlers nobody's playing) fill the empty roles,
    best at it first. Any companion left over joins the role they're best at, so everyone has a job.
  - Everyone rolls their role's check (`difficulty` defaults to the step's `roll`). Without the
    skill, it's the stat at Disadvantage, as usual.
  - A role goes as well as its crew's best roll, and it **counts for everyone**: `success`/`fail`
    effects (`{ ground?, text?, damage? }`) add Ground to the whole party's chase score and say what
    happened. `empty` is what a role nobody took costs.
  - `damage` hits that role's crew by default (`to: "crew"`), or `"all"`. When nobody has picked, a
    time limit (if the GM set one) lets autopilot pick for the stragglers.
- `who`: who earned a `pick` reward: `"everyone"`, `{ killed: monsterId|"any", first? }`,
  `{ notKilled }`, `{ hitBy: "attack name", min?, first? }`, `{ downedBy }`, `{ hurtOnCard: step }`,
  `{ bestOnCard: step }`. Worked out from the last fight or that step's card; if it can't tell, it asks.
- `do`: an action for autopilot in place of the step's own (`null` for none).
- `duringFight: { round, phase }`: play this step while the scene's fight runs, from that round
  (step `act` by default). `skip: true`: GM housekeeping autopilot passes over.
- `walk: [{ who, to, fx? }]`: stage directions on the battle map (`src/chase.js`). The tokens go where
  the story puts them, and the TV (or the fight arena) walks them there along the floor. `who` is
  `"answer"` (whoever the step's question picked), `"others"` (the rest of the party), `"party"`,
  `"npc:<id>"` or `"c:<crawler id>"`. `to` is a list of `[col, row]` cells to share out. `fx`
  (`{ fx: blast|junk|fire|torch|dust, cells }`) goes off on the map as they get there. A walk that
  needs the answer waits for it, and every walk happens once, with its step's card. While that
  step's card is up, the TV stays on the map (not the scene art), so everyone sees who went where.
- A step with `do.timer` and `race: true` starts the countdown and goes straight on: nothing waits
  for a race to run out. What happens when it does is up to the fight's `timeUp` prompts.
- A step with `do.timer` and a card is a break: with phones at the table, everyone's ✓ Ready ends
  it (the card says "when you're back") and the timer leaves the TV. With nobody on a phone, the
  timer runs out first.
- A scene's `breakMinutes` brain break is skipped when the next scene opens with a break step of its
  own (the intermission): one break, not two in a row.
- Between autopilot's steps the TV's "what now" line says the next thing is coming, not "Your
  call": nothing waits on the players then.

Encounter `guide` prompts can carry `say` and `sayTitle`: what autopilot tells the players (a
System message) when the prompt comes up, and a `walk` (above) for that moment of the fight
("fall back over the bridge"). A monster attack with `perRound: 1` is used at most once a
round by autopilot. An item with `use` is applied when a phone uses it: `{ healSlots, mana,
manaFull, manaCost, damage, type, selfOnly }`.

Pictures for the TV (all optional; paths are relative to the pack, like `portrait`):

- `cover`: behind the lobby, and behind any scene without its own `image`.
- `scene.image`: the scene's backdrop on the story stage. 16:9 (1920×1080) fits best; it is cropped
  to fill and drifts a little, so keep faces away from the very edges.
- `crawler.art`: the crawler's full-body picture with a transparent background (PNG or WebP, about
  1000px tall). It stands on the story stage, and its top part is the crawler's face in a fight's
  clash card. Wider-than-tall pictures (a cat) stand smaller. Without `art` the crawler is only in
  the party strip.
- `scene.map`: the battle map (see below). It fills the TV's stage in a fight, letterboxed to fit;
  16:9 fills it best.

## The battle map (tokens)

When a scene's map has a `grid`, it becomes a board: every crawler, monster and NPC on it is a token,
and the TV shows them all where they stand, like a board game everyone is looking at.

- **GM (Board tab, and folded into the Fight tab):** drag any token, or tap it and then a hex or square.
  "Party to the start" puts the crawlers on the scene's `party` cells. "Not on the map" lists the
  crawlers, the fight's mobs and the scene's NPCs that aren't placed yet: tap one, then tap the map.
  A selected crawler shows how far one Move reaches (its `move` in feet ÷ the grid's feet per cell).
- **The game starting** (the TV leaving the lobby) and **every new scene** put the party on the
  scene's map, on its `party` cells, so the TV shows where everyone stands from the first moment.
- **An NPC walking up** (a step with `"do": { "approach": "npc-id" }`): they appear at the scene's
  `grid.npcs` spot (`{ "npc-id": [col, row] }`; default: the far side of the map) and walk to the
  party a cell at a time on the TV. Autopilot moves on once they're beside a crawler (or a player
  walked over to them), so a conversation never starts out of nowhere. The GM's button does the
  same walk.
- **Starting a fight** puts the party (if they aren't on the map) on the `party` cells and the mobs on
  the `foes` cells (spreading to the nearest free cells), and the TV shows the board. Mob tokens
  leave when the fight ends; the crawlers stay. Monster `size` ("Huge (6)") sets how big a token is drawn.
- **Phones (the top of 🗺️ Play):** the map zoomed around your own token. Tap a cell (or drag your token) to move.
  - **Exploring** (no fight running), a move is a *request*: the TV and the GM's board show a faded
    token with a dotted line to where you want to go, and the GM taps ✓ OK (or "OK all") or ✗ No.
  - **In a fight**, a move is a Move Action: it happens straight away in the crawlers' step, costs 1
    action, and goes as far as Move + Step (shaded), around enemies. The GM can still move anyone.
  - The GM's "Approve every move" switch makes phones ask in fights too.
- **Walls and rock:** a grid's optional `mask` (one string per row, one character per cell, `#` for
  a cell nobody can stand on or cross) keeps every move on the floor: phones' Moves and their
  shaded reach, the GM's drags, mobs closing in, companions, NPC walks, start cells, and the TV
  arena's walks. Without a mask every cell is floor. Difficult terrain is still the GM's call.
- **Ways out:** a grid's optional `exits` (`{ to, label, cells }`) mark doors. Under autopilot, once
  the scene is over the party explores until a player's token stands on one of the `cells`, then
  scene `to` starts. The cells glow green on the TV and the phones' maps while exploring.
- **Points of interest:** a scene's optional `pois` are spots worth a look (`src/roam.js`):
  `[{ id, spot: [col, row], label, icon?, button?, act?, hidden?, once?, from?, until?, roll?, find, miss?, title?, give?, loot?, refill? }]`.
  - A marker shows on the TV and the phones' maps. A `hidden` one shows only on the phone of a
    crawler within 3 cells, until somebody searches it.
  - A crawler searches by walking next to it; their phone then offers **🔍 Search**. A `roll`
    (`{ skill, stat, difficulty? }`) decides it, and `find`/`miss` is what they learn.
  - `give` (`[{ itemId, qty? }]`), `loot` (a loot box) and `refill` (mana) go to the finder.
  - What they found shows **only on their phone**. Everyone else reads that they searched the cart,
    not what was in it, until the finder taps **📣 Tell the party**.
  - `once` (default true): the first search is the only one. With `once: false`, each crawler can try once.
  - `from`/`until` (step indexes) set when in the scene it's there. Nobody can search during a
    fight, a rest or a chase.
- **Free roam** (a step with `"do": { "roam": { gate?, label?, minutes?, title?, text? } }`): the
  story stops waiting on everyone's Ready, and each player goes their own way.
  - Phones move without asking, and the TV stays on the map.
  - It ends when every player's token is on a `gate` cell (the meeting point, shown in green), or
    when the `minutes` run out.
  - It also ends once a player taps **✓ Let's move on**: the others get 30 seconds to finish up,
    or less if they all tap it too.
  - The GM's Scene tab has **End free roam**. Ending it ticks the step off. With nobody on a phone,
    autopilot skips the step.
- Scenes whose grids share a `board` name share token positions (e.g. Scene 5's field becomes Scene
  6's boss arena with everyone where they were). Positions are saved with the game.
- `grid` must match how the map image was drawn: `cols` cells across `width` pixels (default
  1920×1080, 5 ft a cell). Hex grids are pointy-top with odd rows shifted half a hex right; cell
  `[0, 0]` is the top-left one. The number of rows follows from the height. `party` and `foes` are
  `[col, row]` start cells; validation rejects any off the board.

## Play-testing

Before you call a change done, play it the way the family will: read **`TESTING.md`** (who to be,
and the checklist for every scene), then run the watchdog. It plays under autopilot with bot
phones, screenshots the TV on every change, and flags what a family spots at once: a roll shown
as the old corner card, a card or Ready coming back, a card over the party, a fight roll with no
"A ➜ B", a stall, and console errors.

```
node crawl/server.mjs --port 8768 --no-logs            # add --content <dir> for the real adventure
NODE_PATH=$(npm root -g) node crawl/tools/playtest.mjs --port 8768 --out /tmp/pt --minutes 30
```

No flags doesn't mean it passed. Look at the screenshots. Keep `--out` outside the repository:
with the real adventure loaded, the screenshots show it.

## Code map

| File | What |
| --- | --- |
| `src/state.js` | The game state and every change to it (`reduce`). Pure, tested. Phones can only send `PLAYER_TYPES` and only for their own crawler. |
| `src/view.js` | `publicView()`: the only thing non-GM screens receive. |
| `src/pack.js` | Content-pack validation, look-ups and crawler sheet sets. Tested. |
| `src/guide.js` | The GM coach: a scene's next step and checklist, and what the current fight step needs. Pure, tested. |
| `src/chase.js` | A chase on the map (`grid.chase`): the route, each runner's place from their Ground, and the next token moves, hazards and Ground marks for autopilot. Pure, tested. |
| `src/autopilot.js` | Autopilot: what a GM would do next (`nextMove`), who earned a reward, roll requests, the handoff note. Pure, tested. The GM console's loop does the moves. |
| `src/advice.js` | The phone's hints: is this attack worth an Evade (the odds in words), and which heal to suggest when hurt. Pure; tested. |
| `src/companions.js` | Companions: what a crawler nobody picked does on its turn (heal, attack, Evade) and following the players on the map. Pure; tested. |
| `src/roam.js` | Your own spot on the map: points of interest (who can search what, from where), free roam (when it ends), and roles on a chase leg (players pick, companions fill the rest, how each role counts). Pure, tested. |
| `src/veteran.js` | The 🎓 veteran companion: the lines it says and the leads it beckons the party to before a scene's steps, and the secrets it finds if nobody does. Pure; tested. |
| `src/transcript.js` | What's been said at the table, for the phones' 💬 Chat tab: worked out after every change by comparing the game before and after, plus the phone's own longer copy. Pure; tested. |
| `src/ui.js` | Small DOM helpers and the shared health bar. |
| `src/awake.js` | Keeps every screen on while the game is open (Screen Wake Lock, or a silent looping video where there's none). |
| `src/board.js` | Battle-map grid maths: hex/square cells, pixel ↔ cell, distance, free cells. Pure, tested. |
| `src/boardview.js` | Draws a board with its tokens as one SVG (TV, GM, phones); drag and tap become cells. |
| `src/dice.js` | Dice expressions, fair rolling, scoring real dice. |
| `src/net.js` | Party mode (SSE + POST to `server.mjs`; long polling through the web tunnel), website mode (`src/cloud.js`) or sample mode (`BroadcastChannel`). `src/mode.js` says `cloud` on GitHub Pages (and holds pages without a key) or `demo`; `server.mjs` serves `party` in its place. |
| `seal.mjs`, `src/seal.js`, `src/vault.js` | Sealing the adventure for the website (AES-GCM, HKDF; tested), and opening it in the browser. |
| `src/relay.js`, `src/cloud.js`, `src/cloud-config.js`, `firebase-rules.json` | Website game night: the Firebase relay over plain REST (tested), the hour-long sealed room, where keys are kept, and the relay's rules (`tools/test-firebase-rules.mjs`, `tools/test-cloud.mjs`). |
| `src/rollpad.js` | The roll screen: on screen or real dice, chosen every roll, or auto-roll. |
| `src/tvstage.js` | What the TV shows (lobby, story stage, map, fight), worked out from the game. Pure, tested. |
| `src/stagefx.js` | TV/table show effects (timers only, no per-frame work). |
| `src/arena3d.js` | The TV's 3D fight arena: floor, backdrop, monster puppets, crawler coins, health bars, camera, and the per-frame loop (only while a fight is on). |
| `src/fightshow.js` | Plays each fight moment on the arena in order: intro, aims, moves, dice with the sum written out, verdicts, damage, falls. Each moment spotlights its pair (the one acting, the one it's aimed at). |
| `src/rollshow.js` | Every roll outside a fight on the TV: the same 3D dice, tally and verdict as the arena, and what the roll is for. |
| `src/showtime.js` | How long each fight moment takes at each Fight pace, and the roll sum's lines. Shared by the game state (so autopilot waits), the TV and the phones. Pure, tested. |
| `src/dice3d.js`, `src/dicegeo.js` | 3D dice: the shapes, which face shows which number and how a die lands on it (pure, tested), and the tumbling dice for the TV and the phone. |
| `src/look.js`, `src/puppet.js` | A monster's look from the pack or its description (pure, tested), and the cartoon puppet drawn from it. |
| `src/arenalayout.js`, `src/gfxauto.js` | Arena maths (cells to floor, camera framing) and the Graphics Auto governor. Pure, tested. |
| `server.mjs`, `src/server-core.js` | The party-mode server. No dependencies. Writes the debug log and sends it. With `--tunnel`, the join-link door, the tunnel and the polled message log. |
| `src/narrator.js`, `src/narration.js` | The narrator: speaking (browser) and the pure parts (sentence pieces, choosing a voice; tested). |
| `src/range.js` | Distances in a fight by the book: reach, Step, Move, who blocks whom, and what it takes to hit a target (pure, tested). |
| `src/campaign/` | The Floor One campaign layer (not wired into the game yet; Par is untouched): a seeded random-number generator (`rng.js`), character creation into a normal crawler sheet (`builder.js`), the hours-until-collapse Clock (`clock.js`), world flags, clocks, faction attitudes and the play-style ledger (`world.js`), storylets that come up when their conditions match (`storylet.js`), and party-vote Crossroads (`crossroads.js`). All content comes from a campaign pack. Pure, tested (`tests/campaign-*.test.js`). |
| `src/relaylog.js`, `src/nightlog.js`, `src/logfetch.js` | The website's debug log: sealed pieces and their keys (pure, tested), the GM console's collector, and `logs.mjs fetch`. |
| `src/log.js`, `src/logcore.js`, `src/logship.js`, `logs.mjs` | The debug log: each screen's logger, the pure helpers (trimming, flood guard, "what changed" summaries; tested), sending to the private repo's `crawl-logs` branch (tested), and the reader. |
| `gm.js`, `tv.js`, `table.js`, `play.js`, `home.js` | One per screen. |
| `vendor/qrcode.mjs` | QR encoder (Kazuhiko Arase, MIT). |
| `vendor/three.module.min.js` | three.js r170 (MIT), the same copy as `pinball/vendor/`. |

Tests: `node --test crawl/tests/` (also run by `node scripts/check.mjs`).
