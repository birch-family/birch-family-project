# Open Roadster

Drive a jet-powered roadster around a city and the countryside. The lift jets let it fly, the booster makes it very fast, and almost everything breaks: buildings, trees, lamp posts, haystacks, crates and traffic.

## Playing

- **1 or 2 players.** Two players share the screen: side by side when it's wider than tall, stacked when it's taller. On one keyboard, player 1 (red) uses WASD, Space (jets), Shift or Q (boost), X (drift) and R (flip). Player 2 (blue) uses the arrow keys, `/` (jets), `.` (boost), `,` (drift) and Enter (flip). With controllers, the first is player 1 and the second is player 2. On a tablet, each player gets controls on their half of the screen.
- **Challenges.** Six glowing rings around the map each start a timed demolition challenge (smash things, topple towers, wreck cars, pop balloons). Finish with half the time left for gold, a quarter for silver, otherwise bronze. A ring won't restart until everyone has driven off it.
- **Gold stars.** About 45 are hidden on rooftops, in forests and suburbs, above ramps and high in the sky. Medals and stars are saved on the device.
- **Balloons** drift over the map. Fly into one to pop it.
- **Online party (2–6 players, each on their own device).** Tap **Host an online party** on the title screen. The lobby shows a 4-letter code and a QR code; the others scan it (or tap **Join with a code**) and land in the same lobby. Everyone picks a name and a Roadster colour (a colour someone already has is greyed out) and taps **I'm ready**; once everyone is, the host taps **Start the party!** and every driver drops into the city. Scores sit at the top left and a row flashes when that player brings a building down, wins a medal, finds a star, pops a balloon or makes a big jump in points. Someone who opens the link once the party is going drops straight in. Pause → **Leave the party** to go; when the host leaves, the party ends. The city is shared: what one driver smashes falls on everyone's screen. Stars, balloons and challenges are each player's own.
- **Full screen.** The ⛶ button (or F) where the browser allows it. iPhone Safari doesn't; there, Add to Home Screen gives the same.
- **Tune the physics** (Pause → Tune the physics): sliders over the main numbers in `tuning.js`. Changes apply at once, are saved on the device, and "Back to normal" resets them.

## Where things live

| File | What it does |
| --- | --- |
| `src/tuning.js` | **Every gameplay number**: speeds, grip, jet power, fuel, how hard each material is to break, how far wrecks fly. Start here when tuning the feel. |
| `src/world.js` | Builds the map from a seed: road grid, downtown towers, suburbs with pitched-roof houses, an industrial area (warehouses, containers, tanks), farms, forests, ramps, challenge rings, star and balloon spots. Pure data. |
| `src/sim.js` | Physics (pure JS, no DOM): one or two cars, block smashing, falling columns, building collapse, debris that piles up and goes to sleep, traffic AI and wrecks, balloons. Broken walls and floors are handed to `fracture.js`. Points go to the player who caused them. |
| `src/missions.js` | Challenges and gold stars: starting, timing, medals, saving. Pure JS, reports events for `main.js` to show. |
| `src/render.js` | three.js scene. Blocks are drawn by style, one instanced mesh per style; once a chunky block breaks it is drawn as rubble instead (one instanced mesh per rubble kind). Traffic, stars and balloons are instanced too, and a gradient sky dome follows the camera. The sun casts shadows in a square around each player, and windows, paint and shards reflect a blurred copy of the sky. Two players get a split screen (the scene is drawn once per view). The chase camera is pulled in when a building is between it and the car. |
| `src/fracture.js` | Breaking into pieces, pure and tested: a broken wall, floor, crate or container splits into irregular stone chunks, planks or bent sheets that tumble, bounce off each other and the buildings, pile up, go to sleep, and get shoved by cars. Pieces are only on this screen: they never break blocks or give points, so online parties don't send them. |
| `src/rubble.js` | What a block turns into when it breaks (stone, timber or crumpled-metal rubble, or its own shape for lamp posts, hay, trees and fence boards), its rubble colour, and what flies off it (chips, glass shards, dust, leaves, straw, sparks). Pure, tested. |
| `src/shapes.js` | Procedural geometry: the broken-chunk, plank and bent-sheet pieces, the rubble heaps, flying chips and shards, and the lumpy tree tops. Built once from a fixed seed. |
| `src/fx.js` | On-screen-only effects (physics never sees them): pools of chips and shards that fly, bounce and shrink away, and soft dust clouds and sparks drawn as sprites. |
| `src/textures.js` | Tiling grass, asphalt, pavement and plaza textures, the rubble surface and the dust puff, drawn on canvases at start-up (no image files). |
| `src/styles.js` | Which look each block gets (glass curtain wall, brick, concrete, shopfront, house siding, corrugated metal, planks, or a plain box, cylinder, tree top or roof). Pure, tested. |
| `src/facades.js` | The facade textures, drawn on canvases at start-up (no image files). The texture's alpha says where the building's own colour shows, so windows stay glass on every building, and a gloss map says which parts are glass and reflect the sky. |
| `src/vehicles.js` | Traffic models: sedan, hatchback, SUV, pickup, van and taxi, with wheel arches, glass, lights, bumpers and hubcaps. Body panels are coloured per car; everything else has fixed colours. |
| `src/main.js` | Input (keyboard, touch, controllers via `shared/gamepad-nav.js`), the fixed-step loop, menus, HUD, Graphics setting, tuning panel. |
| `src/quality.js` | The Graphics levels and the Auto rule (steps down fast, only steps up after holding 60 fps). Smooth has no shadows, fewer chips and dust clouds and up to 1500 pieces; Balanced adds 1024 px shadows, a sharper picture and 3000 pieces; Sharp has 2048 px shadows over a bigger area, every effect, 4000 pieces and the sharpest ground textures. Auto starts on Balanced everywhere except Fire tablets and old Android phones, which start on Smooth. |
| `src/audio.js` | Synthesized sound (no audio files), built on the first tap: the motor (two detuned saws through a low-pass, a sine for weight, an octave and a faint gear whine), wind and tyre roar, the thruster roar and hiss, crashes (a thump, a crunch and, for big ones, a long rumble) and chimes, through a gentle compressor, with a little room on the crashes and chimes. Muting suspends audio altogether. |
| `src/engine-sound.js` | What each engine layer does at a given speed and throttle, pure and tested. The motor note rises fast off the line and flattens near the top (about 130 Hz flat out, 160 Hz on the booster) and the sense of speed comes from the wind, so top speed is a rush of air with a hum under it, not a buzz. Throttle opens the filter (a growl); coasting is mellow. Tune the sound here. |
| `src/party.js` | Online party rules, pure and tested: room codes, the lobby list, colours, car poses, breaks numbered and acked both ways, scoreboard feats. |
| `src/party-session.js` | The party lobby screen, the scoreboard, and keeping the other cars and the city in step while you drive. |
| `src/net/` | The network link, copied from Foam Blitz: Firebase Realtime Database (REST + streaming) to meet, then direct WebRTC between devices where the network allows, Firebase as the fallback. `config.js` says which database (`?demo=1` uses tabs of one browser instead, no internet needed). |
| `firebase-rules.json` | This game's block of the database rules (`roadster/rooms`). |
| `vendor/three.module.min.js` | three.js r170, the same file as `pinball/vendor/` (git stores it once). |

## How smashing works

- Everything breakable is a **block** (a box with a material). Buildings are stacks of 3.5 m blocks.
- When the car (two circles in plan view) hits a block, the impact speed straight into it is compared with the material's `strength` (in m/s, see `MATERIALS` in `tuning.js`). Faster breaks it, and the block flies off carrying some of the car's momentum. Slower bounces the car off.
- Blocks resting on a broken block fall. When a building's ground floor drops below `collapseRatio`, the whole building comes down floor by floor.
- Landing on a roof faster than `poundSpeed` crashes through it.
- **Breaking into pieces:** a wall, floor, crate or container that breaks splits into 2–22 pieces (more on higher Graphics levels): rough stone chunks for brick, concrete, glass towers and roofs, planks and beams for timber, bent sheets for metal. They fly off with the hit, bounce off each other, the ground and the buildings, pile up, and go to sleep when still (no cost). Driving into a pile ploughs through it and slows the car a little. When a building collapses, each storey crumbles as it starts to fall.
- Lamp posts, hay bales, trees and fence boards fall whole, as themselves. A chunky block that finds no room for more pieces (the screen already has as many moving as the Graphics level allows) falls whole too and is drawn as a heap of its rubble.
- Chips, glass shards and dust (`rubble.js` says how many of each) are only on screen and fade after a few seconds; a whole tower coming down has a per-frame budget so it can't flood them.

## How an online party works

Every device runs its own copy of the city and simulates only its own car; the others' cars are drawn where their devices say they are (about 20 times a second, smoothed). The host relays: each player sends it their position, score, big moments, and the blocks their car knocked out itself (block number + how fast it flew). The host passes everyone's to everyone. What falls because of those blocks (whole columns and buildings) then follows on each device by itself, so the cities stay the same without sending every brick. Breaks are numbered and confirmed both ways, so a lost message costs nothing. Points are only counted on the device that earned them.

**Checking the rules:** `open-roadster/tools/test-firebase-rules.mjs` runs the party's real writes against the Firebase emulator (how to start it is at the top of the file).

**Switching it on:** the database rules must include the `roadster` block. `firebase-database.rules.json` at the repo root is the complete rule set for the family database (Crawl Night, Foam Blitz, Open Roadster and Space Trio). Paste all of it into Firebase console → Realtime Database → Rules → **Publish**. Regenerate it with `node nerf-gun-fight/tools/firebase-rules.mjs firebase-database.rules.json` after changing any app's rules (a test fails if it's out of date). Until the rules are published, hosting shows a message saying so; `?demo=1` works without them.

## Tests

`node --test open-roadster/tests/*.test.js` covers breaking into pieces (counts per level, flying with the hit, settling, piling into a heap, walls and roofs stopping them, a car ploughing through, limits and recycling, planks and sheets), what each block breaks into and throws (no storey, container, crate or roof is ever drawn as a flying box), the Graphics levels, acceleration and boost, jets and fuel, ramps, breaking versus bouncing, collapses, roof landings, traffic staying on the roads, wrecks, rebuilding the city, which look each building block gets, two players (separate controls, who gets the points, car-to-car bumps), balloons, the challenges and stars (rings are clear ground, stars aren't buried, medals, time-outs, saving), the engine sound (pitch rising but staying low, throttle brightening it, wind taking over at speed, no NaNs), and the online party (codes, the lobby and colours, poses, breaks sent once and confirmed, another player's break falling the same with no points here, remote cars never simulated, the rules' size caps fitting the biggest update, and the committed rule set being current). `node scripts/check.mjs` runs them all.
