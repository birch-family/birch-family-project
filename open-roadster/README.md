# Open Roadster

Drive a jet-powered roadster around a city and the countryside. The lift jets let it fly, the booster makes it very fast, and almost everything breaks: buildings, trees, lamp posts, haystacks, crates and traffic.

## Playing

- **1 or 2 players.** Two players share the screen: side by side when it's wider than tall, stacked when it's taller. On one keyboard, player 1 (red) uses WASD, Space (jets), Shift or Q (boost), X (drift) and R (flip). Player 2 (blue) uses the arrow keys, `/` (jets), `.` (boost), `,` (drift) and Enter (flip). With controllers, the first is player 1 and the second is player 2. On a tablet, each player gets controls on their half of the screen.
- **Challenges.** Six glowing rings around the map each start a timed demolition challenge (smash things, topple towers, wreck cars, pop balloons). Finish with half the time left for gold, a quarter for silver, otherwise bronze. A ring won't restart until everyone has driven off it.
- **Gold stars.** About 45 are hidden on rooftops, in forests and suburbs, above ramps and high in the sky. Medals and stars are saved on the device.
- **Balloons** drift over the map. Fly into one to pop it.
- **Tune the physics** (Pause → Tune the physics): sliders over the main numbers in `tuning.js`. Changes apply at once, are saved on the device, and "Back to normal" resets them.

## Where things live

| File | What it does |
| --- | --- |
| `src/tuning.js` | **Every gameplay number**: speeds, grip, jet power, fuel, how hard each material is to break, how far wrecks fly. Start here when tuning the feel. |
| `src/world.js` | Builds the map from a seed: road grid, downtown towers, suburbs with pitched-roof houses, an industrial area (warehouses, containers, tanks), farms, forests, ramps, challenge rings, star and balloon spots. Pure data. |
| `src/sim.js` | Physics (pure JS, no DOM): one or two cars, block smashing, falling columns, building collapse, debris that piles up and goes to sleep, traffic AI and wrecks, balloons. Points go to the player who caused them. |
| `src/missions.js` | Challenges and gold stars: starting, timing, medals, saving. Pure JS, reports events for `main.js` to show. |
| `src/render.js` | three.js scene. Blocks and debris are drawn by style, one instanced mesh per style. Traffic, stars and balloons are instanced too, and a gradient sky dome follows the camera. Two players get a split screen (the scene is drawn once per view). The chase camera is pulled in when a building is between it and the car. |
| `src/styles.js` | Which look each block gets (glass curtain wall, brick, concrete, shopfront, house siding, corrugated metal, planks, or a plain box, cylinder, tree top or roof). Pure, tested. |
| `src/facades.js` | The facade textures, drawn on canvases at start-up (no image files). The texture's alpha says where the building's own colour shows, so windows stay glass on every building. |
| `src/vehicles.js` | Traffic models: sedan, hatchback, SUV, pickup, van and taxi, with wheel arches, glass, lights, bumpers and hubcaps. Body panels are coloured per car; everything else has fixed colours. |
| `src/main.js` | Input (keyboard, touch, controllers via `shared/gamepad-nav.js`), the fixed-step loop, menus, HUD, Graphics setting, tuning panel. |
| `src/quality.js` | The Graphics levels and the Auto rule (steps down fast, only steps up after holding 60 fps). |
| `src/audio.js` | Synthesized motor, thruster and crash sounds (no audio files). |
| `vendor/three.module.min.js` | three.js r170, the same file as `pinball/vendor/` (git stores it once). |

## How smashing works

- Everything breakable is a **block** (a box with a material). Buildings are stacks of 3.5 m blocks.
- When the car (two circles in plan view) hits a block, the impact speed straight into it is compared with the material's `strength` (in m/s, see `MATERIALS` in `tuning.js`). Faster breaks it, and the block flies off carrying some of the car's momentum. Slower bounces the car off.
- Blocks resting on a broken block fall. When a building's ground floor drops below `collapseRatio`, the whole building comes down floor by floor.
- Landing on a roof faster than `poundSpeed` crashes through it.
- Debris bounces, lands on roofs and on resting rubble, then goes to sleep (no cost). Driving into rubble wakes it up again.

## Tests

`node --test open-roadster/tests/*.test.js` covers acceleration and boost, jets and fuel, ramps, breaking versus bouncing, collapses, roof landings, traffic staying on the roads, wrecks, rebuilding the city, which look each building block gets, two players (separate controls, who gets the points, car-to-car bumps), balloons, and the challenges and stars (rings are clear ground, stars aren't buried, medals, time-outs, saving). `node scripts/check.mjs` runs them all.
