# Boardwalk Skeeball

Skeeball on a pier at sunset. Your bowler stands at the lane; you line him up, hold to wind up and
let go to roll. It borrows pinball's engine but none of its play: no flippers, one ball at a time,
and every roll is one decision.

## How to play

- **Aim, wind up, let go.** The power meter runs up and back down while you hold. How far his arm is back is how hard the ball will go.
- **Nine balls.** Rings pay 10, 20, 30, 40, 50 and 100. The two 100s are small and in the corners: about 4° of aim and three quarters power.
- **Hot ring:** the ring with the 2× badge pays double. It moves after every ball.
- **On fire:** three balls in a row worth 30 or more and everything pays double until you drop one under 30.
- **Too soft?** A ball that doesn't make it over the hop rolls back and you get it again.
- Every 10 points is a ticket.

| | Aim | Wind up and roll |
| --- | --- | --- |
| Mouse | move left and right | hold the button, let go |
| Touch | slide while holding | press and hold, lift |
| Keyboard | ← → or A D | hold Space, let go |
| PS5 controller | left stick or D-pad | hold ✕ or R2, let go |

`P` or Options pauses, `M` mutes. Graphics (Auto, Smooth, Balanced, Sharp, with the fps) is on the menu and the pause screen.

Scores and tickets are kept on the device only; nothing is sent anywhere.

## Where things are

- `src/engine/alley.js` – the shape of the lane, ramp, board and rings (mm).
- `src/engine/physics.js` – the ball: 120 steps a second, bounces, rails, rings, holes.
- `src/engine/game.js` – rules and scoring. No drawing or sound, so it is what the tests play.
- `src/render/` – `guy.js` (the bowler and his poses), `scene.js` (alley and pier), `camera.js`, `art.js` (painted textures).
- `src/audio.js` – boardwalk music and the extra sounds.
- `src/main.js` – input, menus, HUD and the frame loop.
- `tools/map.mjs` – prints what each aim and power scores; run it after moving a ring.

## Borrowed code

From `pinball/`: three.js, glow (`render/post.js`), sparks and reflections (`render/scene.js`), texture helpers, the dot-matrix display, the audio engine and the score list. From `crawl/`: the automatic graphics level (`src/gfxauto.js`). Changing those affects this game too, so `scripts/smoke-scope.mjs` smokes skeeball with them.

## Tests

`node --test skeeball/tests/engine.test.js`. Add `?debug` to the address for `window.__skee`, which the smoke test and thumbnail script use.
