# Space Trio

Three spaceships, pink, blue and yellow, on the same team. Everybody has a joystick. Ships shoot
straight up by themselves; the players steer, anywhere on the screen, and fly straight through each
other. Snaking worms (shoot a piece out and it becomes two
worms), rocks, saucers and darts fly around in front, and each of the five planets ends with a boss.

- **Bubbles:** a ship with no hearts left floats in a bubble. A friend touches it to set it free. Only when all three are in bubbles do you try the planet again.
- **Trio Blast:** stars fill the meter. When it's full, bring all three ships close together.
- **Bombs:** a bomb drifts down every ten seconds or so. Catching it gives that ship one charge (one at a time; a ship that has one leaves the next for a friend). Its bomb button shoots it straight up, and it blows up everything in a big circle.
- **Fewer than three players?** The computer flies the other ships, and hands one over as soon as somebody uses its joystick.

There is one game and one Play button; no modes to pick.

## Controls

| | Pink | Blue | Yellow |
| --- | --- | --- | --- |
| Touch | left joystick | middle joystick | right joystick |
| Keyboard | W A S D | I J K L | arrow keys |
| Bomb, touch | the button by the joystick | same | same |
| Bomb, keyboard | E (or Q) | O (or U) | Enter (or right Shift, /) |

Space also shoots the bomb of whoever steered last on the keyboard. On a controller it's A, B, X, Y or a right shoulder button. Controllers take the next free ship when first moved. `P` or Start pauses, `M` mutes. The Graphics setting (Auto, Smooth, Balanced, Sharp, with the fps) is on the pause screen.

## Different devices

**Play on different devices → Start a game** shows a code and a QR code. The others scan it or type the code, everyone taps a ship, and anyone can press Play. The device that started runs the game (20 snapshots a second go out, joysticks come back), so if it closes, the game ends for everyone. No names or other personal details are asked for or sent.

**Switching it on:** the family Firebase database's rules must include the `spacetrio` block. Paste all of `firebase-database.rules.json` (repo root) into Firebase console → Realtime Database → Rules → **Publish**. Until then, starting a game on several devices shows a message saying so. After changing `firebase-rules.json` here, regenerate the root file with `node nerf-gun-fight/tools/firebase-rules.mjs firebase-database.rules.json` (a test fails if it's out of date) and publish again.

To try it without Firebase, open `space-trio/?demo=1` in two tabs of the same browser.

## Borrowed from Birch Arcade Pinball

Imported straight from `pinball/`, so improvements there arrive here (and changes there need checking here; `scripts/smoke-scope.mjs` runs both):

- `src/audio/audio.js`, `music.js`, `synth.js`: the mixer, reverb, music player and the tools that make sounds from scratch. The tunes for planets 1 to 3 (`tunes.js`) and most sound effects (`sfx.js`) are this game's own; planets 4 and 5 use pinball's synthwave player with their own keys and chords.
- `src/render/post.js` and `vendor/three.module.min.js`: the glow pass and 3D.

Copied and adapted: sparks and studio lighting (`scene.js`), camera shake, freeze and flash (`feel.js`), the ball-to-ball bounce for rocks and saucers (`bounceAll` in `sim.js`), and the graphics levels with Auto (`quality.js`).

## Files

| File | What it does |
| --- | --- |
| `src/sim.js`, `rules.js` | All the rules. Fixed 60 steps a second, no DOM. |
| `src/pilot.js` | The computer pilot. |
| `src/scene.js`, `models.js`, `effects.js` | The 3D picture; `effects.js` is explosions, splinters and shock waves. Reads the game, never changes it. |
| `src/sound.js`, `tunes.js`, `sfx.js` | Sound: what plays when, the music, the sound effects. |
| `src/feel.js`, `quality.js`, `input.js` | Impact effects, graphics levels, joysticks/keys/controllers. |
| `src/room.js`, `snapshot.js`, `crew.js`, `net/` | Several devices: the room, what's sent, who has which ship, and the link (from Open Roadster). |
| `src/main.js` | The page: menus, score bar, frame loop. |

`node --test space-trio/tests/*.test.js` runs the tests. `tools/test-firebase-rules.mjs` tries the database rules against the Firebase emulator (how to start it is at the top of the file).
