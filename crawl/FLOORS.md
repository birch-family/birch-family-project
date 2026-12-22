# Crawl World: the five-floor plan

What each floor is for, how one leads into the next, and what is built. Read this before adding a system
to Crawl World: if it belongs to a later floor, build it there.

**Built: Floors One, Two and Three. Planned: Four and Five.**

## The idea

Each floor adds **one** big thing and changes how you see what came before it.

| Floor | In a word | The new thing | What it changes |
| --- | --- | --- | --- |
| One | **Learn** | The basics: gear, skills, maps, bosses, the way down | Nobody is watching. What you do is being filmed. |
| Two | **Be seen** | Popularity: viewers, followers, fan boxes, interviews | *How* you win starts to matter as much as winning. |
| Three | **Become** | Race and class | Saved stat points unlock. Classes are offered to suit how you've played. |
| Four | **Be owned** | Your first sponsor, the leaderboard | Your popularity is worth money to somebody, and they want something for it. |
| Five | **Conquer** | A sealed world with four castles | Everything at once, and it takes a party. |

## The threads that run through all five

**Levels.** Every level banks three stat points. They can't be spent before the Third Floor, as in the
books, so a level on Floors One and Two is an investment you can see growing. Only an item can move a stat
before then. Skills rise with use on every floor, and that is what makes a crawler stronger day to day.

**Deeds.** From the first kill the game keeps count of *how* each crawler wins: blades, blunt force, fire,
tricks, talking. On Floor Two the audience gets bored of a repeat. On Floor Three the counts decide which
classes are offered. On Floor Four they decide which sponsors bid.

**The clock.** Each floor closes a set time after the one above it. Going down early is allowed and means more
time on the next floor. When every crawler is at a stairwell the floor closes a minute later, and everyone
starts the next one together with its full time. Nobody can go back up.

**The way down.** Every stairwell is past at least two neighborhoods and at least one boss, so nobody stumbles
on one. Taking a staircase heals you completely. Anybody still on a floor when it collapses
falls to the next one, hurt and poorer, and arrives without a highlight reel. (In the books they'd be dead.
This is a family game that goes on while people are asleep.)

**The System.** Its achievements are jokes that sometimes come with a box, on every floor.

## Floor One: learn

Nine neighborhoods, 88 places. Closed to viewers, as in the books. Each neighborhood has somebody with a job for
you, and on the last day the streets get rougher and richer.

## Floor Two: be seen

Nine new neighborhoods around the idea of *places people wait to be looked at*: an airport carousel, a
cul-de-sac, a school, a studio. Danger starts about where the middle of Floor One left off.

- **The highlight reel.** The best of your Floor One plays as you arrive, and it decides how many people
  are watching you on day one.
- **Hype.** Wins earn viewers. A new trick earns more than the last one repeated; so does a boss, a narrow
  escape, a natural 20 or something the AI GM set up with you. Clearing the same room again earns very
  little. Charisma helps with all of it. Viewers become followers, and followers are what lasts.
- **Fan boxes.** At follower milestones the fans vote on one of three prizes. You can campaign for the one
  you want.
- **Interviews.** Shows write to you at safe rooms once enough people know your name. Three questions, and
  each answer is a roll with a stat of your choosing.
- **Gold.** Monsters start to carry it.
- **Something that moves.** One boss doesn't stay in his room.

Popularity gives you prizes on this floor, never fighting strength directly.

## Floor Three: become

A ruined city under an open sky: nine new neighborhoods, 82 places.

- **A race and a class.** The offers come from your deeds, so two crawlers get different lists. Staying as you
  are is always on it, and is a good choice.
- **Spend the points** you've saved, in a safe room.
- **Jobs** with more than one way to finish them. Each way pays differently and changes the place.
- **Day and night.** An hour or so of each. After dark the streets are worse and the pawnshop is cheaper.
- **Something that moves**, in a new disguise every time.

Still wanted here: early **sponsor interest** (hints about who's watching, and what they like), and jobs that lead
into one another.

## Floor Four: be owned (planned)

- **Your first sponsor.** Bids depend on your popularity and deeds. A sponsor sends gifts and has a taste;
  playing against it costs you.
- **The leaderboard**, and a price on the heads of those near the top.
- A transit network as the map: lines and changes rather than streets. The stairs open only in the last
  six hours, so the puzzle is being in the right place at the end.

## Floor Five: conquer (planned)

- A closed world in four parts, each ruled by a castle, each fought in a different way.
- Made for **parties**: no one crawler can hold a castle while another is taken.
- The second sponsor slot, which the first sponsor may have opinions about.

## What this is based on

Floors One and Two follow the published tabletop material we own for those floors, and what's widely known
of the books. **We don't have the core rulebook that covers Floors Three to Five.** Floor Three as built, and the
plans for Four and Five, are our own design around the broad shape of the story. Check them against the book when
we have it: the numbers for races, classes and stat points are the likeliest to change.

Every neighborhood, monster, show and line of text here is invented for this game. This repository is
public: don't copy names or text from the books or the adventure packs into it.

## Adding a floor

1. Write `src/world/floorN.js` in the same form as `floor2.js`: neighborhoods, streets, links, wanderers.
2. Add it to `FLOORS` in `src/world/map.js`. `tests/world-floor.test.js` then checks that everything can be
   reached, nothing overlaps and every reward is real.
3. Raise `LAST_FLOOR` and give it a closing time in `CLOCKS`, its own scenery (see `src/arena/scene-three.js`), its own
   items and box pools (see `src/world/items3.js`), and a line for the AI GM in `FLOOR_BRIEF` (`state.js`).
