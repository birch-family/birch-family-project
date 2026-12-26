# Boardwalk Skeeball

Skeeball on a pier at sunset. Pick a bowler, line them up, hold to wind up and let go to roll.
It borrows pinball's engine but none of its play: no flippers, one ball at a time, and every roll
is one decision.

## How to play

- **Aim, then wind up, then spin.** Left and right aim until you start the wind-up. While you hold, they put spin on the ball instead, a little more the longer you push. Aim starts from the centre again on every ball.
- **Power** runs up and back down while you hold. How far the arm is back is how hard the ball will go.
- **Rings** pay 10, 20, 30, 40, 50 and 100. The two 100s are small and in the corners.
- **Hot ring:** the ring with the 2× badge pays double. It moves after every ball.
- **On fire:** three balls in a row worth 30 or more and everything pays double until you drop one under 30.
- **Too soft?** A ball that doesn't make it over the hop rolls back and you get it again.
- Every 10 points is a ticket.

### Nine balls, getting harder

| Ball | Twist |
| --- | --- |
| 1 to 3 | none |
| 4 to 6 | a breeze pushes the ball while it's in the air, stronger each time; the streamers show which way |
| 7 and 8 | the rings slide slowly from side to side |
| 9 | a gate stands on the lane: only a ball with spin gets round it and into a 100 |
| 9, with **more than 400 points** | the bonus hole opens above the board: a flat 500, and the power and spin meters go further so it can be reached |

To practise one, add it to the address: `#ball2` to `#ball9`, or `#bonus`. Practice scores aren't kept.

| | Aim | Wind up and roll | Spin (while winding up) |
| --- | --- | --- | --- |
| Mouse | move left and right | hold the button, let go | move left and right |
| Touch | ◀ ▶ buttons | hold anywhere else, lift | slide, or ◀ ▶ with the other thumb |
| Keyboard | ← → or A D | hold Space, let go | ← → or A D |
| PS5 controller | left stick or D-pad | hold ✕ or R2, let go | left stick or D-pad |

`P` or Options pauses, `M` mutes. Graphics (Auto, Smooth, Balanced, Sharp, with the fps) is on the menu and the pause screen.

Scores and tickets are kept on the device only; nothing is sent anywhere.

## Where things are

- `src/engine/alley.js` – the shape of the lane, ramp, board and rings (mm).
- `src/engine/physics.js` – the ball: 120 steps a second, bounces, rails, rings, holes.
- `src/engine/game.js` – rules and scoring. No drawing or sound, so it is what the tests play.
- `src/characters.js` – the five bowlers. Copy one to add another, then run `node skeeball/tools/portraits.mjs` for its chooser picture in `cast/`.
- `src/render/` – `guy.js` (the bowler and their poses), `body.js` (heads, hair, hands, limbs, capes), `scene.js` (alley and pier), `camera.js`, `art.js` (painted textures).
- `src/audio.js` – boardwalk music and the extra sounds.
- `src/main.js` – input, menus, HUD and the frame loop.
- `tools/map.mjs` – prints what each aim and power scores; run it after moving a ring.

## Borrowed code

From `pinball/`: three.js, glow (`render/post.js`), sparks and reflections (`render/scene.js`), texture helpers, the dot-matrix display, the audio engine and the score list. From `crawl/`: the automatic graphics level (`src/gfxauto.js`). Changing those affects this game too, so `scripts/smoke-scope.mjs` smokes skeeball with them.

## Tests

`node --test skeeball/tests/*.test.js`. Add `?debug` to the address for `window.__skee`, which the smoke test and thumbnail script use.
