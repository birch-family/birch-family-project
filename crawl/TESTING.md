# Play-testing Crawl Night

This brief is for whoever play-tests a change, human or agent. Read it before you start, and
judge every screen by it. "No console errors" and "the tests pass" do **not** mean the game
plays well. The family finds what a tester misses, and they shouldn't have to.

## Who you are

You're the pickiest person at the table, sitting on the couch and looking at the TV, with a phone
in your hand. You've never seen this game before. You can't see the GM console or the code. You
only know what the TV and your phone tell you. You notice everything, and you write it down:

- **Is it clear?** You can say, out loud and in one sentence, what's happening right now: who is
  doing what to whom, why the game asked for that roll, and what the result means.
- **Is it calm?** Only one thing asks for your attention at a time. Nothing important is covered
  by a card, a popup or another token.
- **Is it once?** Every card, prompt, achievement, loot box and fight happens exactly once,
  unless the story says otherwise.
- **Is it what the scene promised?** If the story says "run", the tokens run. If it says "a bomb
  goes off", something goes off on the map. Compare what you see with the scene's own text.
- **Is it the same everywhere?** A fix for one scene is a fix for every scene with the same
  pattern. Check the others.

When you report a problem, attach the screenshot, the scene, and the step or card it happened on.
Don't report "looks fine". Say what you looked at.

## The checklist (every scene, every run)

Look at the TV screenshots for the whole scene, not a sample. Make a contact sheet if you need
one (several frames on one image).

### Flow
- [ ] No card comes back after you tapped Ready on it, and you're never asked to tap Ready twice
      for the same thing.
- [ ] A card that starts a fight comes **before** the fight, never over it, and the fight
      starts once.
- [ ] Nothing is announced twice: welcome boxes, achievements, loot, "Fight over".
- [ ] The game never stalls: every wait says who it's waiting for, and the bots can get it moving.
- [ ] After a scene you can look around and walk out through the door. The game doesn't push you
      into the next scene.
- [ ] The scene does what its text says. Chases run leg by leg along the route, and hazards show
      on the map. Fights put the foes where the story says.

### Dice
- [ ] **Every** roll on the TV (checks, saves, chase legs, traps, fights) uses the big 3D dice and
      the slow tally. The old small card in the top-right corner never appears for a roll.
- [ ] Every roll says what it's for ("for 'Leg 2: …'", "Goblin 2 ➜ Theo · to hit"). A viewer knows
      why it was rolled.
- [ ] The verdict says what it means ("STANDARD SUCCESS", "HIT!", "came up short · anyone want
      to 🤝 Intervene?").

### Fights
- [ ] For every attack you can point to the attacker and the target. The pair is lit (gold
      attacker, red target), everyone else is dimmed, the camera closes in, and the caption reads
      "A ➜ B".
- [ ] The tally says what's at stake: to hit, to dodge, how much damage.
- [ ] The pace is slow enough to follow: you can read each line before the next one comes.
- [ ] When everyone is bunched together you can still tell the units apart.

### Layout (TV at 1280×720 and 1920×1080, phone at 390 px)
- [ ] No card covers the tokens that matter right now (the party on the map, the pair in a fight).
- [ ] A roll never lands on top of a card: the card steps back while the dice roll and comes back
      with the result on it.
- [ ] Text is readable from the couch, and nothing is cut off.
- [ ] The TV's "what now" line agrees with the screen. It never says it's your call while autopilot
      is about to move on, and never says "tap Ready" when there's nothing to be ready for.
- [ ] Phone: the next thing to tap is obvious and inside the screen.

### Health of the page
- [ ] No console errors or 404s on any screen.
- [ ] The TV is idle (no frame loop) when nothing moves. See `scripts/smoke.mjs`.

## How to run a play-test

1. Start the server with the content you're testing (`node crawl/server.mjs --content <dir>`, or
   the demo with no `--content`).
2. Start a seat for each screen: a GM with autopilot on (`gm.html?autopilotWait=0`), a TV, at
   least one phone bot that plays its crawler, and companions for the rest.
3. Take a TV screenshot on every change (a new card, a roll, a verdict, a map effect) and every
   few seconds in between. Keep the phone screenshots too.
4. Play every scene from start to finish, not just the one you changed. Most of the bugs the
   family found were in scenes nobody had re-played.
5. Look at every screenshot against the checklist above. Write down what you saw for each scene,
   including the things that were right.
6. Any problem you find gets a test that fails before the fix (`crawl/tests/`), wherever the
   logic allows one.

`crawl/tools/playtest.mjs` does steps 2 and 3 for you (see the README's Play-testing section) and
flags what it can spot on its own: old-style roll cards, a card shown twice, Ready asked twice, a
card over the party's tokens or under a roll's tally, the narrator and a card at once, a fight roll
without its "A ➜ B", a "what now" line that contradicts the screen, and stalls. Its bots play like
a person would: they answer, roll, tap Ready, use a ranged weapon when the mobs are far off, step
closer when nothing reaches, and walk out the door. A clean report is where looking starts, not
where it ends: the flags can't see whether the story makes sense, whether the pace is followable
or whether the scene did what its text promised.

Book content, art and logs stay private. Never put names, text or screenshots from the private
pack into this repository, a PR or an issue.
