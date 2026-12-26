# Space Trio

Three spaceships, pink, blue and yellow, on the same team. Everybody has a joystick. Ships shoot
straight up by themselves; the players steer. Snaking worms (shoot a piece out and it becomes two
worms), rocks, saucers and darts fly around in front, and each of the five planets ends with a boss.

- **Bubbles:** a ship with no hearts left floats in a bubble. A friend touches it to set it free. Only when all three are in bubbles do you try the planet again.
- **Trio Blast:** stars fill the meter. When it's full, bring all three ships close together.
- **Fewer than three players?** The computer flies the other ships, and hands one over as soon as somebody uses its joystick.

There is one game and one Play button; no modes to pick.

## Controls

| | Pink | Blue | Yellow |
| --- | --- | --- | --- |
| Touch | left joystick | middle joystick | right joystick |
| Keyboard | W A S D | I J K L | arrow keys |

Controllers take the next free ship when first moved. `P` or Start pauses, `M` mutes. The Graphics setting (Auto, Smooth, Balanced, Sharp, with the fps) is on the pause screen.

## Different devices

**Play on different devices → Start a game** shows a code and a QR code. The others scan it or type the code, everyone taps a ship, and anyone can press Play. The device that started runs the game (20 snapshots a second go out, joysticks come back), so if it closes, the game ends for everyone. No names or other personal details are asked for or sent.

**Switching it on:** the family Firebase database's rules must include the `spacetrio` block. Paste all of `firebase-database.rules.json` (repo root) into Firebase console → Realtime Database → Rules → **Publish**. Until then, starting a game on several devices shows a message saying so. After changing `firebase-rules.json` here, regenerate the root file with `node nerf-gun-fight/tools/firebase-rules.mjs firebase-database.rules.json` (a test fails if it's out of date) and publish again.

To try it without Firebase, open `space-trio/?demo=1` in two tabs of the same browser.

## Borrowed from Birch Arcade Pinball

Imported straight from `pinball/`, so improvements there arrive here (and changes there need checking here; `scripts/smoke-scope.mjs` runs both):

- `src/audio/audio.js`, `music.js`: the synthesized sounds, reverb, mixer and layered music. `sound.js` adds a tune per planet and maps this game's events to pinball's sounds.
- `src/render/post.js` and `vendor/three.module.min.js`: the glow pass and 3D.

Copied and adapted: sparks and studio lighting (`scene.js`), camera shake, freeze and flash (`feel.js`), the ball-to-ball bounce (`bounceAll` in `sim.js`), and the graphics levels with Auto (`quality.js`).

## Files

| File | What it does |
| --- | --- |
| `src/sim.js`, `rules.js` | All the rules. Fixed 60 steps a second, no DOM. |
| `src/pilot.js` | The computer pilot. |
| `src/scene.js`, `models.js` | The 3D picture. Reads the game, never changes it. |
| `src/feel.js`, `quality.js`, `sound.js`, `input.js` | Impact effects, graphics levels, sound, joysticks/keys/controllers. |
| `src/room.js`, `snapshot.js`, `crew.js`, `net/` | Several devices: the room, what's sent, who has which ship, and the link (from Open Roadster). |
| `src/main.js` | The page: menus, score bar, frame loop. |

`node --test space-trio/tests/*.test.js` runs the tests. `tools/test-firebase-rules.mjs` tries the database rules against the Firebase emulator (how to start it is at the top of the file).
