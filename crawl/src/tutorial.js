// The phone tour for new players: what each screen is for, how to do things, where to look and
// when. Pure: the steps come from what this game has (a map, the rests, autopilot) so the tour
// tells the truth about tonight's game. src/tour.js puts it on screen.
//
// A step: { id, title, body: [paragraph…], tab?, spot?, look?, demo?, list? }
//   tab   the phone screen to open for it: 'play' (the map and what's on you), 'sheet', 'gear' or
//         'journal' (pages of 🎒 You), 'feed' (💬 Chat)
//   spot  a CSS selector to light up on the page (skipped if it isn't there)
//   look  where to look: 'tv', 'phone', 'table' (shown as a badge)
//   demo  a small picture of something that isn't on screen yet ('screens', 'card', 'roll',
//         'incoming', 'rest')
//   list  [[icon, text]…] for the cheat sheet

export const TOUR_PREF_KEY = 'crawl-tour'; // localStorage: 'no' once a player asks not to be asked
export const TOUR_ASKED_KEY = 'crawl-tour-asked'; // sessionStorage: asked already on this visit
export const TABS = ['play', 'sheet', 'gear', 'journal', 'feed'];

/** Ask "want a tour?" now? Not if they said "no, remember that", were asked this visit, or a roll is up. */
export function shouldOfferTour({ remembered = null, askedThisVisit = false, hasCrawler = false, busy = false } = {}) {
  return hasCrawler && remembered !== 'no' && !askedThisVisit && !busy;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "5d 12h" for a number of hours, with days of `dayHours`. */
export function clockText(hours, dayHours = 30) {
  if (hours === null || hours === undefined) return '';
  const d = Math.floor(hours / dayHours);
  const h = hours % dayHours;
  return d ? `${d}d ${h}h` : `${h}h`;
}

/**
 * The tour's steps for this game.
 * ctx: { name, hasMap, actions, favor, autopilot, waitSecs, rests: [{ label, hours, what }],
 *        hoursLeft, dayHours, floor }
 */
export function tourSteps(ctx = {}) {
  const name = ctx.name || 'crawler';
  const actions = ctx.actions || 2;
  const ap = !!ctx.autopilot;
  const wait = ctx.waitSecs || 30;
  const rests = ctx.rests || [];
  const clock = ctx.hoursLeft !== null && ctx.hoursLeft !== undefined
    ? `Right now the TV says the floor collapses in ${clockText(ctx.hoursLeft, ctx.dayHours)}.`
    : 'The TV shows how long is left before the floor collapses.';

  const steps = [
    {
      id: 'welcome', title: `👋 Welcome, ${name}!`, look: 'phone',
      body: [
        'This phone is your character: their health, their gear, and a button for everything they can do.',
        'You don’t need to know any rules. The phone shows your choices, and the GM (the Game Master, who runs the story) does the math.',
        ap ? 'Tonight the GM is 🤖 autopilot: the game runs itself, so everyone can play.' : 'Your GM is at the console tonight. Ask them anything, any time.',
        'This tour takes about 3 minutes. Tap Next to go on, or Skip to jump in. The ❓ at the top brings it back.',
      ],
    },
    {
      id: 'screens', title: '👀 Three places to look', demo: 'screens',
      body: [
        '📺 The TV is the stage: the story, the map, the monsters and everyone’s health. When something big happens, look up.',
        '📱 Your phone is your controller: your choices, your dice, your loot.',
        '🗣️ The table is the most important part. Talk to each other! Make plans, crack jokes, argue about the bad idea. That’s the game.',
      ],
    },
    {
      id: 'top', title: '❤️ The bar at the top', spot: '#top', look: 'phone',
      body: [
        'Your health bar: green is good, red is trouble. The numbers are the health you have left, out of your most.',
        '💧 Mana dots: spells use them up.',
        `⚡ In a fight, action dots show how many of your ${actions} actions you have left this round.`,
        'The little dot on the right is green while your phone is connected.',
        '👉 The line just under it always says what’s happening now. When it turns red, it’s on you (“Your move”, “Roll!”, “Tap Ready”, “You can search the cart”). Tap it to jump there.',
      ],
    },
    {
      id: 'tabs', title: '📑 Three buttons along the bottom', spot: '#tabs', look: 'phone',
      body: [
        '🗺️ Play is home: ' + (ctx.hasMap ? 'your own spot on the map, and under it whatever is on you right now.' : 'whatever is on you right now.'),
        '🎒 You: your sheet, your gear (loot boxes open there) and your journal (what you found, your achievements).',
        '💬 Chat: everything said tonight.',
        'A red dot means something there needs you. On most phones it buzzes too.',
      ],
    },
    {
      id: 'play', title: '🗺️ Play: what’s on you now', tab: 'play', spot: '.onyou', look: 'phone',
      body: [
        'Under ' + (ctx.hasMap ? 'the map' : 'your health bar') + ' is one panel with whatever the game needs from you, most urgent first: a card to read, a role to pick, something to search, an attack coming at you.',
        'When a card is waiting on you, the panel slides up. Once you tap ✓ I’m ready it folds away' + (ctx.hasMap ? ' and the map comes back.' : '.'),
        'When nothing is waiting, your choices are there: ⚔️ Attack, 🧪 Use item, and 💬 Other.',
        '💬 Other: type anything your character tries. “I search behind the counter.” “I tell the guard we’re inspectors.” There are no wrong answers. If you know which skill fits, pick it and you’ll roll for it. Not sure? Leave it, and the GM decides.',
        'Then tap Send. You can take it back until it’s dealt with.',
      ],
    },
    {
      id: 'cards', title: '📣 Story cards', demo: 'card', look: 'tv',
      body: [
        'The story arrives as cards on the TV and on your phone, often read out loud.',
        'Read or listen, answer the question if there is one, then tap ✓ I’m ready.',
        'The card moves on when everyone is ready, so nobody gets left behind. Picked the wrong answer? You can fix it until the game acts on it.',
      ],
    },
    {
      id: 'dice', title: '🎲 Rolling dice', demo: 'roll', look: 'phone',
      body: [
        'When the game needs a roll from you, a big Roll! screen pops up.',
        'Tap 🎲 Roll for me, or ✋ roll real dice and tap the numbers they show. Either is fine.',
        'Tired of tapping? Tick ☐ Always roll for me and your dice roll themselves. Turn it off on any roll, under the map, or in 🎒 You ▸ Sheet.',
        'Higher is better. A natural 20 (the die shows 20) is amazing. A natural 1 is a disaster. Your sheet’s bonuses are already added in.',
        ap ? `If you don’t roll within ${wait} seconds, autopilot rolls for you.` : 'The GM tells everyone how it went.',
      ],
    },
    {
      id: 'fights', title: '⚔️ Fights', demo: 'incoming', look: 'tv',
      body: [
        'Fights go in rounds, and everyone acts at the same time. No waiting for your turn!',
        '1. The monsters pick their targets: watch the TV.',
        '2. If one is coming at you, your phone says ⚔️ Incoming! Tap 🛡️ Evade to try to dodge (it costs 1 action), or 💪 Take it.',
        '3. The monsters’ hits land.',
        `4. Your move: spend what’s left of your ${actions} actions. Attack, use an item, move, or try something.${ctx.hasMap ? ' On the map, tap an enemy to attack it (your best weapon for it is picked), or a space to move.' : ''}`,
        '5. Clean up, and the next round starts.',
        ap ? `Autopilot waits ${wait} seconds for you at each step, with a countdown on your phone.` : 'The GM moves the round along.',
      ],
    },
    {
      id: 'teamwork', title: '🤝 Help each other',
      body: [
        'When a friend just misses a roll, 🤝 Intervene shows up on your phone. It adds a d6 to their roll and costs you an action.',
        `✨ AI Favor rerolls one of your own d20s, before the result is announced. You have ${plural(ctx.favor ?? 0, 'Favor')}. Spend them!`,
        'Talking counts too: “I’ll distract it, you hit it” is a real plan.',
      ],
    },
    {
      id: 'health', title: '💔 Getting hurt',
      body: [
        'Damage comes off your health bar.',
        'At 0 you’re Dying: you can’t act, and a countdown starts. A friend has to heal you before it runs out, with a potion, a spell or first aid.',
        'A really bad dodge can leave an injury: −2 or −5 on your rolls until you rest.',
      ],
    },
    {
      id: 'rest', title: '😴 Resting, and why you can’t always', demo: 'rest', look: 'tv',
      body: [
        `Resting heals you, but the dungeon doesn’t wait. Every hour you rest comes off the floor clock. ${clock} When it runs out, the floor collapses with anyone still on it.`,
        'To rest, tap 😴 Ask the party to rest (under the map, when nothing else is going on) and pick how long. Everyone has to say yes, then the GM decides.',
        'The GM might say “There’s no time for that.” A rest outside a safe room can be cut short by an ambush, and then you only get the hours you slept.',
      ],
      list: rests.map((r) => ['😴', `${r.label} (${plural(r.hours, 'hour')}): ${r.what || 'heals you'}`]),
    },
  ];
  if (ctx.hasMap) {
    // right after Play: the map is the top half of it
    steps.splice(steps.findIndex((x) => x.id === 'play') + 1, 0, {
      id: 'map', title: '🗺️ Your spot on the map', tab: 'play', spot: '.play-board', look: 'phone',
      body: [
        'The top of Play is the battle map, the same one on the TV, centred on you: you’re the token with your initials. 🗺️ in the corner shows the whole map.',
        'Tap a space to move there. Shaded spaces are one Move. When the story is running, the GM OKs your move first. When you’re exploring or in free roam, you just go.',
        '🔍 marks something worth a look. Walk next to it and a Search button shows up. What you find shows only on your phone, until you tell the party.',
        'A green glow is where to go: the way out, or where everyone meets.',
        'In a fight, tap an enemy to attack it, or a space to move (1 action).',
      ],
    });
  }
  steps.push(
    {
      id: 'sheet', title: '📋 Sheet', tab: 'sheet', spot: '.stat-grid', look: 'phone',
      body: [
        'Your stats, attacks and skills. The number beside each skill is what gets added to your d20.',
        '📖 Rules near the bottom explains everything in plain words.',
        '🚶 Need a break? Step away, and the game won’t wait on you. Tap I’m back when you return.',
        '🐞 Something looks wrong? Mark it, and it goes in the log for fixing.',
      ],
    },
    {
      id: 'gear', title: '🎒 Gear', tab: 'gear', look: 'phone',
      body: [
        '🎁 Loot boxes land here. Tap one to open it, and everyone sees what you got on the TV.',
        'Equip gear to get its bonuses. Use items from Play → 🧪 Use item.',
        '🤝 Give hands an item to a friend. In a fight it costs an action.',
      ],
    },
    {
      id: 'journal', title: '📓 Journal', tab: 'journal', look: 'phone',
      body: ['What you found when you searched: it’s yours alone until you tap 📣 Tell the party.', 'And your 🏆 achievements.'],
    },
    {
      id: 'feed', title: '💬 Chat', tab: 'feed', look: 'phone',
      body: ['Everything said tonight, newest at the bottom: the characters, the System, the story cards and your party. Missed something? Scroll back up.'],
    },
    {
      id: 'cheat', title: '🧭 Where to look, when',
      list: [
        ['📺', 'The story is being told: look at the TV and listen.'],
        ['📱', 'Your phone buzzes or says Incoming!: look under the map on 🗺️ Play.'],
        ['🎲', 'Roll! pops up: roll on screen or with real dice, or tick Always roll for me.'],
        ['📣', 'A card is up: read it, then tap ✓ I’m ready.'],
        ['🔍', 'Something glows on your map: walk over and search it.'],
        ['🎁', 'A dot on 🎒 You: open your loot (in a saferoom).'],
        ['👉', 'Not sure what to do? Read the line under your health bar (and over the party on the TV).'],
        ['🗣️', ap ? 'Stuck? Ask the table. Nothing moves on until everyone’s ready, so take your time.' : 'Stuck? Ask the table, or the GM.'],
      ],
      body: ['That’s it! You’re ready to crawl. Tap ❓ at the top any time to see this again.'],
    },
  );
  return steps;
}
