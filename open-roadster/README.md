# Open Roadster

Drive a jet-powered roadster around a city and the countryside. The lift jets let it fly, the booster makes it very fast, and almost everything breaks: buildings, trees, lamp posts, haystacks, crates and traffic.

## Where things live

| File | What it does |
| --- | --- |
| `src/tuning.js` | **Every gameplay number**: speeds, grip, jet power, fuel, how hard each material is to break, how far wrecks fly. Start here when tuning the feel. |
| `src/world.js` | Builds the map from a seed: road grid, city blocks (height grows towards downtown), farms, forests, hay stacks and ramps. Pure data. |
| `src/sim.js` | Physics (pure JS, no DOM): the car, block smashing, falling columns, building collapse, debris that piles up and goes to sleep, traffic AI and wrecks. |
| `src/render.js` | three.js scene. All blocks and debris are **one** instanced mesh, traffic is two more. The car is built from extruded side profiles. |
| `src/main.js` | Input (keyboard, touch, controller via `shared/gamepad-nav.js`), the fixed-step loop, menus, HUD, Graphics setting. |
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

`node --test open-roadster/tests/*.test.js` covers acceleration and boost, jets and fuel, ramps, breaking versus bouncing, collapses, roof landings, traffic staying on the roads, wrecks, and rebuilding the city. `node scripts/check.mjs` runs them all.
