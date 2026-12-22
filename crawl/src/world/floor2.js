// Floor Two itself: nine neighborhoods built from places people wait to be looked at, the streets that
// join them, what's waiting in each, and one boss who won't stay in his room.
// Data only, in the same form as floor1.js (which explains the grid). See FLOORS.md for what the floor is for.

const poi = (id, label, icon, text, more = {}) => ({ id, label, icon, check: null, text, ...more });
const mob = (id, name, hp, evade, damage, attackName, xp, more = {}) => ({ id, name, hp, maxHp: hp, evade, damage, attackName, xp, ...more });
const place = (id, at, title, subtitle, kind, more = {}) => ({ id, at, title, subtitle, kind, saferoom: false, pois: [], mobs: [], ...more });
const street = (id, at, title, tier, run, description) => ({ id, at, title, subtitle: 'Amber-lit street', kind: 'street', tier, run, saferoom: false, description, pois: [], mobs: [] });

// ==================================================================== Baggage Claim
const BAGGAGE_CLAIM = [
  place('arrivals-hall', [2, 3], 'The Arrivals Hall', 'Where Floor Two meets you', 'entry', {
    description: 'You come down the last step into an airport with no planes. Amber lichen runs along the cinder-block walls, and a row of drivers hold up cards. Every card has your name on it. Little red lights blink on, one by one, near the ceiling.',
    pois: [poi('camera-cluster', 'The Little Red Lights', '🎥', 'Cameras. Floor One was closed to the public. This one isn’t. From here on, people are watching, and they’d like a show.')],
  }),
  place('information-desk', [3, 3], 'The Information Desk', 'Safe room · Ask nicely', 'guild', {
    saferoom: true, npcs: ['Bopca Bartender', 'Ines, who has answered every question once'],
    description: 'A ring of warm light around a round counter. Ines has a map for everything and patience for almost nothing. There are pigeonholes behind them for crawlers’ mail.',
    pois: [
      poi('terminal-map', 'You Are Here Board', '🗺️', 'A backlit map of the terminal. The arrow saying YOU ARE HERE moves when you do.', { charts: true }),
      poi('ines-advice', 'Ines’s Advice', '💁', '“They get bored,” says Ines, without looking up. “Win the same way twice and half of them change channel. Win a new way and they tell their friends.” A Healing Potion slides across the counter.', { rewardItem: 'healing-potion' }),
    ],
  }),
  place('carousel-one', [2, 2, 2], 'Baggage Carousel One', 'It never stops', 'danger', {
    description: 'A rubber belt as wide as a road goes round and round under a sign that says YOUR LUGGAGE IS NOT HERE. Some of the cases have grown legs. Some of them have grown teeth.',
    pois: [poi('unclaimed-case', 'A Case With Your Name On It', '🧳', 'You never packed this. Inside, folded very neatly, is a bright yellow vest, and a note: “You’ll want to be seen.”', { check: { stat: 'dex', difficulty: 12, label: 'Snatch it off the belt' }, rewardItem: 'hi-vis-vest' })],
    mobs: [
      mob('snapping-case-a', 'Snapping Suitcase', 15, 12, '1d6+2', 'Clasp Bite', 28, { look: { body: 'beast', fur: '#8a4b2c', skin: '#8a4b2c' } }),
      mob('snapping-case-b', 'Snapping Carry-On', 11, 13, '1d6+1', 'Zipper Bite', 24, { look: { body: 'beast', fur: '#2f5fbf', skin: '#2f5fbf' } }),
    ],
  }),
  place('customs', [0, 1], 'Customs', 'Anything to declare?', 'loot', {
    description: 'Two lanes, one green and one red, and a long steel table between them covered in things people weren’t allowed to keep.',
    pois: [poi('seized-goods', 'The Seized Goods Table', '🛃', 'Snow globes, a sword-shaped umbrella, forty jars of honey. And one perfectly good steel bin lid, tagged NOT A SHIELD. It’s a shield.', { check: { stat: 'cha', difficulty: 12, label: 'Say it’s yours' }, rewardItem: 'bin-lid-shield' })],
  }),
  place('security-line', [0, 3], 'The Security Line', 'Shoes off, please', 'danger', {
    description: 'Rope barriers fold back and forth across an enormous hall. It would take a minute to duck under them. Nobody in the line has ever thought of that.',
    pois: [poi('tray-stack', 'The Tray Stack', '🧺', 'Trays of other people’s pockets. Among the keys and coins is a sealed Mana Potion, 100 ml, allowed.', { check: { skill: 'Perception', stat: 'int', difficulty: 12, label: 'Go through the trays' }, rewardItem: 'mana-potion' })],
    mobs: [mob('pat-down-ghoul', 'Pat-Down Ghoul', 18, 12, '1d6+2', 'Wand Club', 32, { look: { body: 'humanoid', skin: '#a9b89a', cloth: '#1f3a5b', extras: ['hat'] } })],
  }),
  place('duty-free', [5, 2], 'Duty Free', 'Everything is a gift', 'loot', {
    description: 'Glass shelves of perfume the size of fire extinguishers. The till drawer is open and a tester bottle hisses at you when you get close.',
    pois: [poi('perfume-wall', 'The Tester Wall', '🧴', 'Behind the giant bottles someone has hidden the good sunglasses. You look like somebody already.', { check: { stat: 'dex', difficulty: 13, label: 'Reach past the bottles' }, rewardItem: 'celebrity-shades' })],
    mobs: [mob('perfume-imp', 'Perfume Imp', 14, 13, '1d6+2', 'Eye-Watering Spray', 26, { look: { body: 'goblin', cloth: '#c77dff', extras: ['visor'] } })],
  }),
  place('departures-lounge', [2, 0], 'The Departures Lounge', 'All flights delayed', 'hub', {
    npcs: ['Crawlers asleep on their bags'],
    description: 'Rows of bolted-down seats face a window with a painted runway outside. The board says every flight is boarding, to nowhere, forever.',
    pois: [poi('departures-board', 'The Departures Board', '🛫', 'The letters flip over. NOW SERVING: ALL NEIGHBORHOODS. Then, smaller: LISTEN FOR THE JINGLE. IF YOU CAN HEAR IT CLEARLY, WALK THE OTHER WAY.')],
  }),
  place('lost-luggage', [4, 0], 'Lost Luggage', 'Please take a number', 'danger', {
    description: 'Shelves up to the roof, stuffed with bags nobody came back for. The aisles rearrange themselves when you’re not looking at them.',
    pois: [poi('lost-tag', 'A Tagged Trunk', '🏷️', 'The tag reads OVERSIZE, with an arrow pointing east and three exclamation marks.', { leadsTo: 'oversize-items', leadText: 'The tag points at Oversize Items' })],
    mobs: [
      mob('trunk-mimic', 'Steamer Trunk', 22, 11, '1d8+1', 'Lid Slam', 36, { size: 'large', look: { body: 'beast', fur: '#4a3324', skin: '#4a3324' } }),
    ],
  }),
  place('oversize-items', [5, 0], 'Oversize Items', 'Mind your fingers', 'danger', {
    boss: true, theme: 'pipes',
    description: 'A loading bay at the end of the line. A cello case, a canoe and a stuffed giraffe have been thrown in a heap, hard. Whoever threw them is still here, and still throwing.',
    mobs: [mob('the-handler', 'The Baggage Handler', 44, 12, '1d8+3', 'Overarm Suitcase Throw', 150, { boss: true, size: 'large', look: { body: 'humanoid', skin: '#c8a48c', cloth: '#ff9d2e', extras: ['visor'] } })],
    pois: [poi('canoe-stash', 'The Canoe', '🛶', 'Someone packed for a long trip. There’s a Healing Potion under the seat.', { check: { stat: 'str', difficulty: 13, label: 'Turn the canoe over' }, rewardItem: 'healing-potion' })],
  }),
];

// ==================================================================== The Cul-de-Sac
const CUL_DE_SAC = [
  place('welcome-sign', [3, 0], 'The Welcome Sign', 'Please drive slowly', 'corridor', {
    description: 'A painted board says WELCOME! in cheerful letters, over a list of ninety-one rules. The sky past it is a painted ceiling with one light bulb for a sun.',
    pois: [poi('street-plan', 'The Street Plan', '🗺️', 'Every house is marked with its owner’s name and what they’ve done wrong. Useful, if petty.', { charts: true })],
  }),
  place('turning-circle', [2, 1, 2], 'The Turning Circle', 'Children at play', 'danger', {
    description: 'Eight identical houses stand round a circle of perfect asphalt. All the curtains move at once. A ball rolls out into the road and stops at your feet.',
    pois: [poi('storm-drain', 'The Storm Drain', '🕳️', 'You lie down and reach in. Lost balls, a skateboard wheel, and a decent sprinkler pipe with the brass still on.', { check: { stat: 'str', difficulty: 13, label: 'Lift the drain cover' }, rewardItem: 'sprinkler-mace' })],
    mobs: [
      mob('curtain-twitcher-a', 'Curtain Twitcher', 18, 12, '1d6+3', 'Binocular Club', 34, { look: { body: 'humanoid', skin: '#e0b8a0', cloth: '#8fb0c8' } }),
      mob('curtain-twitcher-b', 'Curtain Twitcher', 18, 12, '1d6+3', 'Rolled-Up Newsletter Club', 34, { look: { body: 'humanoid', skin: '#c99a80', cloth: '#d9a0b8', extras: ['hat'] } }),
    ],
  }),
  place('dots-kitchen', [0, 1], 'Dot and Arthur’s Kitchen', 'Safe room · Wipe your feet', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender', 'Dot', 'Arthur'], theme: 'kitchen',
    description: 'Two retired people from before all this have kept one kitchen going out of pure stubbornness. There’s toast. There’s a crocheted cover on the mailbox.',
    pois: [poi('dots-tin', 'Dot’s Tin', '🍪', '“Take one for the road,” says Dot, and gives you a Mana Potion with a ribbon on it. “Mind the president. She’ll measure you.”', { rewardItem: 'mana-potion', leadsTo: 'show-home', leadText: 'Dot says the president holds court in the Show Home' })],
  }),
  place('gnome-garden', [0, 3], 'The Gnome Garden', 'They were facing the other way', 'danger', {
    theme: 'garden',
    description: 'Forty garden gnomes stand on a clipped lawn. You count them. You blink. You count them again, and there are thirty-eight.',
    pois: [poi('gnome-hoard', 'The Wishing Well', '⛲', 'It’s knee-deep and full of small change. The bucket rope has a sturdy pair of garden clogs tied to it.', { check: { stat: 'int', difficulty: 12, label: 'Work out the pulley' }, rewardItem: 'steel-clogs' })],
    mobs: [
      mob('gnome-a', 'Garden Gnome', 14, 13, '1d6+3', 'Fishing Rod Spear', 30, { look: { body: 'goblin', skin: '#e0b8a0', cloth: '#d8362c', extras: ['hat'] } }),
      mob('gnome-b', 'Garden Gnome', 14, 13, '1d6+3', 'Tiny Spade', 30, { look: { body: 'goblin', skin: '#d8a88c', cloth: '#2f7fd0', extras: ['hat'] } }),
      mob('gnome-c', 'Garden Gnome (Rude)', 16, 12, '1d6+3', 'Wheelbarrow Charge', 32, { look: { body: 'goblin', skin: '#e0b8a0', cloth: '#3f8f3a', extras: ['hat'] } }),
    ],
  }),
  place('number-nine', [2, 3], 'Number Nine', 'Nobody lives here', 'loot', {
    description: 'The one house with the lights off. Inside there’s a sofa in plastic, a bowl of glass fruit, and a hallway with a coat still swinging on its hook.',
    pois: [
      poi('swinging-coat', 'The Swinging Coat', '🧥', 'Heavy waxed cotton, one careful owner. It’s still warm.', { check: { skill: 'Perception', stat: 'int', difficulty: 13, label: 'Check the pockets first' }, rewardItem: 'waxed-coat' }),
      poi('answering-machine', 'The Answering Machine', '☎️', '“You have. Nine. New messages.” Every one is ice-cream van music, each a little louder than the last.'),
    ],
  }),
  place('garage-sale', [5, 1], 'The Garage Sale', 'Everything must go', 'hub', {
    npcs: ['Marge, who’ll take two for it', 'Crawlers haggling'],
    description: 'Folding tables all the way down the drive. A lamp shaped like a goose. A box marked FREE that nobody will go near.',
    pois: [poi('free-box', 'The Box Marked FREE', '📦', 'It’s a perfectly nice pair of oven gloves. Everyone looks a bit ashamed of themselves.', { rewardItem: 'oven-gloves' })],
  }),
  place('eternal-barbecue', [5, 3], 'The Eternal Barbecue', 'Lit in 1987', 'danger', {
    theme: 'kitchen',
    description: 'A back yard full of smoke. The sausages are black. The men round the grill have been saying “nearly ready” for a very long time.',
    pois: [poi('cooler', 'The Cooler', '🧊', 'Ice water, one floating plum, and a Healing Potion with a bottle opener tied to it.', { check: { stat: 'con', difficulty: 12, label: 'Hold your breath and reach in' }, rewardItem: 'healing-potion' })],
    mobs: [
      mob('grill-dad', 'Grill Dad', 26, 12, '1d8+2', 'Tongs Mace', 42, { look: { body: 'humanoid', skin: '#d99a86', cloth: '#d8362c', extras: ['hat', 'shirt'] } }),
      mob('charred-sausage', 'Something From the Grill', 15, 11, '1d6+3', 'Sizzling Slap', 30, { look: { body: 'blob', skin: '#3a2018', eyes: '#ff7a3c' } }),
    ],
  }),
  place('show-home', [0, 0], 'The Show Home', 'By appointment', 'danger', {
    boss: true,
    description: 'Every surface is white and nothing is allowed to be touched. A clipboard hangs in the air at the height of your eyes. Then you see who’s holding it.',
    mobs: [mob('the-president', 'The Association President', 54, 13, '1d8+3', 'Clipboard Axe', 170, { boss: true, size: 'large', look: { body: 'humanoid', skin: '#e4c0a8', cloth: '#f0c0d8', wears: [['Robe', '#e88ab0'], ['Boots', '#ffffff']], extras: ['medals'] } })],
    pois: [poi('rule-ninety-two', 'The Rulebook', '📕', 'Someone has written in a ninety-second rule, in pencil: “Be kind.” A Mana Potion is tucked in at the page.', { check: { skill: 'Perception', stat: 'int', difficulty: 13, label: 'Read to the end' }, rewardItem: 'mana-potion' })],
  }),
];

// ==================================================================== Low Tide
const LOW_TIDE = [
  place('pier-gates', [5, 1], 'The Pier Gates', 'Closed for the season', 'corridor', {
    description: 'Iron turnstiles rusted into the shape of waves. Past them the sea has gone out, all the way out, and left its things behind.',
    pois: [poi('tide-table', 'The Tide Table', '🗺️', 'High water: LATER. On the back, somebody has drawn the whole beach, with an X on the shipwreck and the word NO.', { charts: true })],
  }),
  place('under-the-pier', [2, 1, 2], 'Under the Pier', 'Dripping', 'danger', {
    description: 'Black timbers crusted with barnacles hold up a boardwalk you can hear footsteps on. There isn’t anybody up there.',
    pois: [poi('pier-net', 'A Tangled Net', '🕸️', 'You cut it free. Six floats, a rubber boot, and a harpoon with plenty of life left in it.', { check: { stat: 'dex', difficulty: 13, label: 'Cut the net without waking anything' }, rewardItem: 'harpoon' })],
    mobs: [
      mob('hermit-crab-a', 'Barnacle Crab', 20, 13, '1d6+3', 'Pincer Snap', 34, { look: { body: 'beast', skin: '#c9552c', fur: '#c9552c' } }),
      mob('hermit-crab-b', 'Crab in a Bucket', 17, 14, '1d6+3', 'Pincer Snap', 32, { look: { body: 'beast', skin: '#3f7fa8', fur: '#3f7fa8' } }),
    ],
  }),
  place('beach-huts', [2, 0], 'The Beach Huts', 'Changing rooms', 'loot', {
    description: 'A row of striped huts, each with a different summer inside. One has rain in it. One has a birthday.',
    pois: [poi('birthday-hut', 'The Birthday Hut', '🎂', 'Bunting, a cake with one slice gone, and a present with no name on the label. You decide it’s yours.', { check: { stat: 'cha', difficulty: 12, label: 'Sing convincingly' }, rewardItem: 'party-sash' })],
  }),
  place('lifeguard-station', [5, 3], 'The Lifeguard Station', 'Safe room · Swim between the flags', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender', 'Tomasz, on duty'], theme: 'pier',
    description: 'A cabin on stilts with a stove, a radio and a rack of dry towels. Tomasz scans the empty sand with binoculars. “Any minute now,” they say, about the sea.',
    pois: [poi('tomasz-kit', 'Tomasz’s First-Aid Kit', '⛑️', 'Tomasz presses a Healing Potion on you. “The captain’s boat is in the mud west of the chip shop. He doesn’t like being told he’s run aground.”', { rewardItem: 'healing-potion', leadsTo: 'wreck-of-the-tuesday', leadText: 'Tomasz says the captain is still aboard the wreck' })],
  }),
  place('rock-pools', [0, 1], 'The Rock Pools', 'Look, don’t touch', 'danger', {
    description: 'Round pools as clear as glass, each with its own tiny city at the bottom. In the biggest one the lights go off when your shadow falls on it.',
    pois: [poi('pool-city', 'The Drowned City', '🐚', 'The tiny mayor holds up a tiny key. It fits a tiny chest. Inside is a full-sized pair of flippers. You have questions.', { check: { stat: 'int', difficulty: 13, label: 'Negotiate in bubbles' }, rewardItem: 'racing-flippers' })],
    mobs: [mob('pool-anemone', 'Unfriendly Anemone', 26, 10, '1d8+2', 'Stinging Hug', 40, { look: { body: 'blob', skin: '#d8508a', eyes: '#ffe14a' } })],
  }),
  place('chip-shop', [2, 3], 'The Chip Shop', 'Salt and vinegar', 'hub', {
    npcs: ['The Fryer', 'A long, patient line'],
    description: 'Steam on the windows and newspaper on the counter. The headline is about you, and the photo isn’t flattering.',
    pois: [poi('chip-wrapper', 'Tomorrow’s Newspaper', '📰', '“LOCAL CRAWLER SURVIVES LUNCH.” Under the fold, an advert: INTERVIEWS WANTED. APPLY BY BEING INTERESTING.')],
    mobs: [mob('chip-gull', 'Chip-Thief Gull', 16, 14, '1d6+3', 'Swooping Snatch', 32, { look: { body: 'flyer', fur: '#e9e6df' } })],
  }),
  place('wreck-of-the-tuesday', [0, 3], 'The Wreck of the Tuesday', 'All hands, regrettably', 'danger', {
    boss: true,
    description: 'A trawler lies on its side in the mud with every light still burning. On the bridge a figure in oilskins spins the wheel hard to port, and the whole beach leans.',
    mobs: [mob('captain-bycatch', 'Captain Bycatch', 58, 13, '1d8+3', 'Boat Hook Spear', 175, { boss: true, size: 'large', look: { body: 'humanoid', skin: '#8fa8a0', cloth: '#ffd23c', extras: ['hat', 'medals'] } })],
    pois: [poi('captains-log', 'The Captain’s Log', '📓', '“Day 1: Sea has gone. Pretended not to notice.” It’s Day 1 all the way through. Twenty years of it. A Mana Potion marks the page.', { check: { stat: 'int', difficulty: 13, label: 'Read the captain’s handwriting' }, rewardItem: 'mana-potion' })],
  }),
  place('the-lighthouse', [0, 0], 'The Lighthouse', 'Stairwell · Follow the light', 'stairwell', {
    saferoom: true, stairs: true, toll: 2, theme: 'pier',
    description: 'The stairs in this lighthouse go down. The beam turns under your feet, sweeping across something huge and dark that must be Floor Three.',
    pois: [poi('lighthouse-gate', 'The Lamp Room Hatch', '⬇️', 'SEALED UNTIL THE FLOOR CLOSES. Your crawler is logged as safe here. Below, the light passes over rooftops. A lot of them.')],
  }),
];

// ==================================================================== The Slopes
const SLOPES = [
  place('ski-rental', [3, 3], 'Ski Rental', 'One size fits nobody', 'loot', {
    description: 'Racks of boots go up into the dark. Every pair is a left and a left. The counter has a bell and a sign: RING FOR SERVICE. RUN AFTER RINGING.',
    pois: [
      poi('piste-map', 'The Piste Map', '🗺️', 'Green runs, blue runs, a black run. The black run has been crossed out and drawn in again, deeper.', { charts: true }),
      poi('boot-rack', 'The Boot Rack', '🎿', 'One real pair, at the very back. They weigh as much as you’d hope.', { check: { stat: 'str', difficulty: 13, label: 'Pull the rack out from the wall' }, rewardItem: 'race-ski-boots' }),
    ],
  }),
  place('nursery-slope', [2, 1, 2], 'The Nursery Slope', 'Beginners welcome', 'danger', {
    description: 'A gentle hill of fake snow under stadium lights. A line of very small figures snowplows toward you in perfect order. None of them is slowing down.',
    pois: [poi('snow-angel', 'A Snow Angel', '👼', 'You brush the snow off it. Somebody made this by falling, and dropped a Healing Potion when they got up.', { check: { skill: 'Perception', stat: 'int', difficulty: 13, label: 'Search under the snow' }, rewardItem: 'healing-potion' })],
    mobs: [
      mob('snowplow-tot-a', 'Ski School Imp', 20, 14, '1d6+3', 'Ski Pole Spear', 38, { look: { body: 'goblin', skin: '#9cc4d8', cloth: '#ff7a3c', extras: ['hat', 'visor'] } }),
      mob('snowplow-tot-b', 'Ski School Imp', 20, 14, '1d6+3', 'Ski Pole Spear', 38, { look: { body: 'goblin', skin: '#9cc4d8', cloth: '#8d6aff', extras: ['hat', 'visor'] } }),
    ],
  }),
  place('chairlift', [5, 2], 'The Chairlift', 'Please raise the bar', 'danger', {
    description: 'Chairs swing out of the dark, round a great iron wheel, and off again. One in every ten has somebody in it. They wave. They don’t blink.',
    pois: [poi('lift-pass', 'A Season Pass', '🎫', 'On a lanyard, laminated, valid for a year that hasn’t happened. It opens gates, and doors, and conversations.', { check: { stat: 'dex', difficulty: 14, label: 'Grab it off a moving chair' }, rewardItem: 'vip-lanyard' })],
    mobs: [mob('lift-operator', 'Lift Operator', 30, 12, '1d8+3', 'Safety Bar Club', 50, { look: { body: 'humanoid', skin: '#b9cbd6', cloth: '#2f6aa8', extras: ['hat', 'visor'] } })],
  }),
  place('apres-lodge', [0, 3], 'The Après-Ski Lodge', 'Safe room · Boots by the door', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender', 'A choir of retired ski patrollers'], theme: 'grand',
    description: 'Log walls, a roaring fire, and a fondue older than the building. The choir knows one song and it’s about avalanches.',
    pois: [poi('patrol-story', 'The Patroller’s Story', '🔥', '“Big fella. White fur. Used to win medals.” The patroller hands you a Healing Potion. “He’s at the top of the black run, and he still thinks it’s a race.”', { rewardItem: 'healing-potion', leadsTo: 'black-run', leadText: 'The patroller says he’s at the top of the black run' })],
  }),
  place('the-rink', [0, 1], 'The Rink', 'Skate at your own risk', 'danger', {
    description: 'An oval of black ice with an organ playing somewhere under it. The other skaters all turn at the same time, and you’re going the wrong way round.',
    pois: [poi('penalty-box', 'The Penalty Box', '🏒', 'There’s a stick wedged in the door. It’s been used on worse things than a puck.', { check: { stat: 'str', difficulty: 14, label: 'Wrench it free' }, rewardItem: 'hockey-stick' })],
    mobs: [
      mob('rink-guard', 'Rink Enforcer', 28, 13, '1d8+3', 'Hockey Stick Club', 46, { look: { body: 'humanoid', skin: '#c9b0a0', cloth: '#a01c2c', extras: ['visor'] } }),
      mob('rink-penguin', 'Skating-Aid Penguin', 18, 13, '1d6+3', 'Headbutt', 34, { look: { body: 'flyer', fur: '#23222b' } }),
    ],
  }),
  place('igloo', [0, 0], 'The Lost Skiers’ Igloo', 'They made the best of it', 'loot', {
    description: 'Three sleeping bags, a deck of cards and a very long letter home. The last line says: “We’re fine, really. The snow is lovely. Don’t feed the big one.”',
    pois: [poi('igloo-letter', 'The Letter Home', '✉️', 'You fold it up to post it. A pair of mirrored goggles falls out of the envelope, with a note: “For whoever finds this.”', { rewardItem: 'mirror-goggles' })],
  }),
  place('snow-cannons', [5, 0], 'The Snow Cannons', 'Do not look into the barrel', 'danger', {
    description: 'Six great machines point at the ceiling and roar. What they’re firing isn’t snow any more. It’s packed, and it’s round, and it’s aimed.',
    pois: [poi('cannon-tank', 'The Cannon’s Tank', '💧', 'Not water: Mana, by the smell. You fill one bottle and leave before the whole thing goes off.', { check: { stat: 'dex', difficulty: 14, label: 'Work the valve between shots' }, rewardItem: 'mana-potion' })],
    mobs: [mob('snow-golem', 'Packed-Snow Brute', 36, 11, '1d8+3', 'Snowball Haymaker', 54, { size: 'large', look: { body: 'ape', fur: '#e4f2fa', skin: '#a8d4e8', eyes: '#3c9cff' } })],
  }),
  place('black-run', [2, 0], 'The Black Run', 'Experts only', 'danger', {
    boss: true,
    description: 'It isn’t a slope, it’s a wall. Halfway up, a gate with two flags. At the gate, a very big shape in a racing bib stamps its feet and waits for the beep.',
    mobs: [mob('downhill-gunther', 'Downhill Gunther', 68, 13, '1d8+4', 'Finish-Line Shoulder Charge', 200, { boss: true, size: 'large', look: { body: 'ape', fur: '#f4f8fc', skin: '#8fb8d0', eyes: '#ff4a3a', extras: ['visor', 'medals'] } })],
    pois: [poi('podium', 'The Podium', '🥇', 'Third place, second place, first. He’s carved his own name on all three. A Healing Potion stands on the top step like a trophy.', { check: { stat: 'con', difficulty: 13, label: 'Climb up in this wind' }, rewardItem: 'healing-potion' })],
  }),
];

// ==================================================================== The Cake District
const CAKE_DISTRICT = [
  place('proving-room', [2, 3], 'The Proving Room', 'Do not open the door', 'danger', {
    description: 'Racks of dough under damp cloths, rising. All of them breathe out when you open the door. One of them sits up.',
    pois: [poi('baker-notes', 'The Baker’s Floor Plan', '🗺️', 'Drawn in icing on greaseproof paper: every room, and the thing in the top tier with a circle round it.', { charts: true })],
    mobs: [
      mob('sourdough-a', 'Overproofed Sourdough', 30, 9, '1d8+3', 'Smothering Flop', 48, { size: 'large', look: { body: 'blob', skin: '#e8cfa0', eyes: '#5a3620' } }),
      mob('starter', 'The Starter', 18, 11, '1d6+3', 'Sour Burp', 34, { look: { body: 'blob', skin: '#c9d8a0', eyes: '#3a2a22' } }),
    ],
  }),
  place('sugar-works', [0, 1], 'The Sugar Works', 'Caution: hot', 'danger', {
    description: 'Copper pans the size of swimming pools bubble at a hundred and sixty degrees. Spun sugar hangs from the beams like cobwebs. Some of it is cobwebs.',
    pois: [poi('sugar-mould', 'The Cooling Mold', '🍭', 'A boiled-sugar club, meant as decoration, that has set as hard as marble.', { check: { stat: 'con', difficulty: 14, label: 'Grab it before it’s cool' }, rewardItem: 'rock-candy-club' })],
    mobs: [
      mob('sugar-spider', 'Spun-Sugar Spider', 28, 14, '1d8+3', 'Sticky Bite', 48, { size: 'large', look: { body: 'beast', fur: '#ffb0d0', skin: '#ffb0d0' } }),
    ],
  }),
  place('the-reception', [2, 1, 2], 'The Reception', 'The bride will be down shortly', 'hub', {
    npcs: ['Two hundred guests who have been waiting since spring', 'The Best Man, on page nine of the speech'],
    description: 'Round tables, dusty flowers, a band playing the same slow dance. Everyone turns to look at you with terrible hope. “Is it time?” says somebody’s aunt. “Is there cake?”',
    pois: [
      poi('wedding-seating', 'The Wedding Seating Plan', '💐', 'You’re on it. Table 14, next to someone called “The Ice Cream Man (evening only)”.'),
      poi('wedding-favor', 'A Tiny Ribboned Box', '🎀', 'One iced biscuit, piped with the words GOOD GIRL. The label says: “From my kennel to yours. Whoever eats this will GROW.” It’s written for a dog. It doesn’t say it won’t work on you.', { check: { stat: 'cha', difficulty: 14, label: 'Talk your way past the aunt' }, rewardItem: 'glow-up-biscuit' }),
    ],
  }),
  place('photo-booth', [3, 0], 'The Photo Booth', 'Look natural', 'loot', {
    description: 'A curtain, a stool and a dressing-up box. The strip of photos from the last visitor shows four people. The booth seats one.',
    pois: [poi('dressing-up-box', 'The Dressing-Up Box', '🎭', 'Feather boas, a foam finger, and one real sequinned jacket that puts light on the walls when you turn.', { check: { stat: 'cha', difficulty: 14, label: 'Strike a pose' }, rewardItem: 'sequin-jacket' })],
    mobs: [mob('plus-one', 'The Plus-One', 26, 13, '1d8+3', 'Champagne Bottle Club', 44, { look: { body: 'humanoid', skin: '#dcae8c', cloth: '#26222b', extras: ['shirt'] } })],
  }),
  place('the-florist', [5, 2], 'The Florist', 'Say it with something else', 'danger', {
    theme: 'garden',
    description: 'Buckets of roses, and wreaths with other people’s names on. The arrangements lean toward you. They’re reading you for a color scheme.',
    pois: [poi('florist-shears', 'The Cutting Bench', '✂️', 'A pair of thorn-proof gloves, hardly used. The last florist left in a hurry, by the look of the window.', { check: { stat: 'dex', difficulty: 13, label: 'Reach between the thorns' }, rewardItem: 'thorn-gloves' })],
    mobs: [
      mob('bouquet-a', 'Aggressive Bouquet', 24, 13, '1d8+3', 'Thorn Lash', 42, { look: { body: 'blob', skin: '#4a8a4a', eyes: '#ff5a9a' } }),
    ],
  }),
  place('the-cloakroom', [0, 3], 'The Cloakroom', 'Safe room · Keep your ticket', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender', 'Philippa, coats and secrets'], theme: 'grand',
    description: 'Warm, dim and quiet, between rows of heavy coats. Philippa hears everything that’s said on the other side of the hatch, and sells most of it.',
    pois: [poi('philippa-gossip', 'Philippa’s Gossip', '🤫', '“She’s not late. She’s been up there the whole time. She’s *stacked*.” A Healing Potion changes hands. “Fire. She can’t stand candles.”', { rewardItem: 'healing-potion', leadsTo: 'top-tier', leadText: 'Philippa says the bride is in the Top Tier, and hates fire' })],
  }),
  place('top-tier', [5, 0], 'The Top Tier', 'Do not cut', 'danger', {
    boss: true, theme: 'grand',
    description: 'A white room, a white carpet, and a wedding cake nine feet tall with a veil on. It turns round. It has been waiting for somebody to tell it that it looks beautiful.',
    mobs: [mob('tiered-bride', 'The Tiered Bride', 72, 10, '1d8+4', 'Bouquet Mace', 210, { boss: true, size: 'large', look: { body: 'blob', skin: '#fff4f0', eyes: '#d8508a', extras: ['crown'] } })],
    pois: [poi('guest-book', 'The Guest Book', '📖', 'Hundreds of names, all in the same handwriting. There’s a Mana Potion where the pen should be.', { check: { stat: 'cha', difficulty: 13, label: 'Sign something nice' }, rewardItem: 'mana-potion' })],
  }),
];

// ==================================================================== The Waiting Room
const WAITING_ROOM = [
  place('triage', [0, 2], 'Triage', 'Where does it hurt?', 'danger', {
    description: 'Swing doors, a squeaking trolley and a chart with a smiley face for every level of pain. The last face has been scribbled out.',
    pois: [poi('fire-plan', 'The Fire Exit Plan', '🗺️', 'IN CASE OF FIRE, TAKE A NUMBER. Under the notice, a clear plan of the whole wing.', { charts: true })],
    mobs: [
      mob('triage-nurse', 'Brisk Night Nurse', 32, 14, '1d8+3', 'Thermometer Spear', 56, { look: { body: 'humanoid', skin: '#c9b0a0', cloth: '#6ad0c0', extras: ['hat'] } }),
      mob('loose-trolley', 'Runaway Trolley', 22, 12, '1d8+3', 'Ankle Charge', 40, { look: { body: 'beast', fur: '#b9bec7', skin: '#b9bec7' } }),
    ],
  }),
  place('waiting-area', [2, 2, 2], 'The Waiting Room', 'Now serving: 4', 'hub', {
    npcs: ['Number 5', 'Number 6,214'],
    description: 'Orange chairs, one magazine and a fish tank with a plastic diver. Number 5 has been here for eleven years. They’re sure it’s nearly their turn.',
    pois: [
      poi('ticket-machine', 'The Ticket Machine', '🎟️', 'It gives you number 6,215, and a long look.'),
      poi('old-magazine', 'The One Magazine', '📖', 'A quiz: WHICH CASTLE ARE YOU? You get “the one that falls over”. Somebody has been using a gold-edged card as a bookmark.', { check: { skill: 'Perception', stat: 'int', difficulty: 14, label: 'Read between the lines' }, rewardItem: 'press-badge' }),
    ],
  }),
  place('x-ray', [3, 3], 'X-Ray', 'Hold still', 'danger', {
    description: 'A dark room with a bright wall. Your own bones are up there on the screen, a half second behind you. Then they wave, and you didn’t.',
    pois: [poi('lead-apron', 'The Lead Apron', '🦺', 'Heavy as a door and nearly as good at being one.', { check: { stat: 'str', difficulty: 14, label: 'Haul it off its hook' }, rewardItem: 'lead-apron' })],
    mobs: [
      mob('bones-a', 'Somebody’s Skeleton', 28, 14, '1d8+3', 'Femur Club', 52, { look: { body: 'humanoid', skin: '#e2d9bd', cloth: '#e2d9bd', wears: [] } }),
      mob('bones-b', 'Somebody Else’s Skeleton', 28, 14, '1d8+3', 'Rib Dagger', 52, { look: { body: 'humanoid', skin: '#d2c9ad', cloth: '#d2c9ad', wears: [] } }),
    ],
  }),
  place('linen-storage', [2, 0], 'Linen Storage', 'Freshly pressed', 'loot', {
    description: 'White sheets, floor to ceiling, stacked with frightening care. A few of them are standing up on their own.',
    pois: [poi('laundry-chute', 'The Laundry Chute', '🧺', 'You put an arm in up to the shoulder. Somewhere down there a Healing Potion has been sent for cleaning.', { check: { stat: 'dex', difficulty: 14, label: 'Reach down the chute' }, rewardItem: 'healing-potion' })],
    mobs: [mob('fitted-sheet', 'Fitted Sheet', 26, 15, '1d8+3', 'Smothering Fold', 48, { look: { body: 'flyer', fur: '#f4f4fa', eyes: '#23222b' } })],
  }),
  place('vending-corner', [5, 2], 'The Vending Corner', 'Safe room · Exact change only', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender', 'Dr. Osei, on a break since March'], theme: 'ward',
    description: 'Two machines hum in a pool of kind yellow light. Dr. Osei hasn’t slept, and won’t be told to. The soup is numbered. The soup is good.',
    pois: [poi('osei-notes', 'Dr. Osei’s Notes', '🩺', '“He isn’t a doctor. He’s only got the *voice*.” Dr. Osei hands you a Healing Potion. “Theatre Two. Whatever he says you’ve got, you haven’t.”', { rewardItem: 'healing-potion', leadsTo: 'theatre-two', leadText: 'Dr. Osei says the Consultant is in Theatre Two' })],
  }),
  place('gift-shop', [0, 0], 'The Gift Shop', 'Get well soon', 'danger', {
    theme: 'fair',
    description: 'Shiny balloons press against the ceiling, all with the same printed smile. The teddy bears on the bottom shelf have been arranged so that they can see the door.',
    pois: [poi('card-rack', 'The Card Rack', '💌', '“Sorry you’re in a dungeon.” Inside, instead of money, is a Mana Potion.', { check: { skill: 'Perception', stat: 'int', difficulty: 13, label: 'Find the right card' }, rewardItem: 'mana-potion' })],
    mobs: [
      mob('get-well-bear', 'Get-Well Bear', 34, 12, '1d8+4', 'Crushing Cuddle', 56, { size: 'large', look: { body: 'ape', fur: '#c98a5a', skin: '#e8c8a0' } }),
      mob('grinning-balloon', 'Grinning Balloon', 14, 15, '1d6+4', 'Static Bump', 36, { look: { body: 'flyer', fur: '#ff5a7a' } }),
    ],
  }),
  place('theatre-two', [5, 0], 'Operating Theatre Two', 'He’ll see you now', 'danger', {
    boss: true,
    description: 'Seats rise in rings around a bright table. They’re full. A tall man in a white coat snaps on one glove, very slowly, and the audience leans in.',
    mobs: [mob('the-consultant', 'The Consultant', 80, 14, '1d10+4', 'Second Opinion Axe', 240, { boss: true, size: 'large', look: { body: 'humanoid', skin: '#d8c4b4', cloth: '#f4f4f4', wears: [['Robe', '#f4f8fa'], ['Boots', '#2b2a33']], extras: ['visor'] } })],
    pois: [poi('diploma', 'The Framed Diploma', '📜', 'It’s a menu. A very good one. There’s a Healing Potion behind the frame.', { check: { stat: 'int', difficulty: 14, label: 'Read the small print' }, rewardItem: 'healing-potion' })],
  }),
  place('discharge-stairs', [5, 3], 'The Discharge Stairs', 'Stairwell · Mind how you go', 'stairwell', {
    saferoom: true, stairs: true, toll: 2, theme: 'ward',
    description: 'A door marked YOU’RE FINE, and behind it a long, clean staircase going down. A wheelchair waits at the top with a balloon tied to it.',
    pois: [poi('discharge-gate', 'The Discharge Desk', '⬇️', 'SEALED UNTIL THE FLOOR CLOSES. Your crawler is logged as safe here. Please keep your wristband on.')],
  }),
];

// ==================================================================== Detention
const DETENTION = [
  place('school-gates', [0, 2], 'The School Gates', 'You’re late', 'corridor', {
    description: 'A bell rings as you step through. It goes on ringing. Everything smells of floor polish and other people’s lunch, and you feel eleven years old.',
    pois: [poi('timetable', 'The Timetable', '🗺️', 'Double Combat, then Lunch, then Detention, Detention, Detention. There’s a map of the building on the back.', { charts: true })],
  }),
  place('long-corridor', [2, 2, 2], 'The Long Corridor', 'No running', 'danger', {
    description: 'Lockers on both sides, all breathing. A sign says NO RUNNING. Something at the far end has seen you, and it isn’t running. It’s walking very, very fast.',
    pois: [poi('locker-113', 'Locker 113', '🔒', 'The combination is written on the door, by somebody who thought that was clever. Inside: a varsity jacket with real plates in the shoulders.', { check: { stat: 'int', difficulty: 13, label: 'Try it backwards' }, rewardItem: 'varsity-jacket' })],
    mobs: [
      mob('hall-monitor-a', 'Hall Monitor', 26, 13, '1d8+3', 'Hall Pass Paddle Club', 46, { look: { body: 'humanoid', skin: '#c99a80', cloth: '#24407a', extras: ['medals', 'hat'] } }),
      mob('hall-monitor-b', 'Deputy Hall Monitor', 22, 13, '1d6+3', 'Whistle Blast', 40, { look: { body: 'humanoid', skin: '#8d6a52', cloth: '#24407a', extras: ['medals'] } }),
    ],
  }),
  place('gymnasium', [3, 0], 'The Gymnasium', 'Pick teams', 'danger', {
    description: 'Ropes, wall bars, and the squeak of shoes with nobody in them. Two captains are choosing sides. You’re going to be picked last.',
    pois: [poi('vaulting-horse', 'The Vaulting Block', '🤸', 'Hollow, as it always is. There’s a Healing Potion inside and the words TUNNEL → scratched on the wood.', { check: { stat: 'str', difficulty: 13, label: 'Lift the top off' }, rewardItem: 'healing-potion' })],
    mobs: [
      mob('dodgeball-swarm', 'Dodgeball Ape', 32, 13, '1d8+3', 'Point-Blank Throw', 50, { look: { body: 'ape', fur: '#d8362c', skin: '#e8b8a0' } }),
    ],
  }),
  place('the-canteen', [5, 0], 'The Canteen', 'It’s Tuesday, so it’s stew', 'danger', {
    theme: 'kitchen',
    description: 'Long tables, a steel hatch, and a pot that has been topped up but never emptied. A ladle rises out of it, by itself, and points at you.',
    pois: [poi('lunch-tray', 'The Tray Rack', '🍽️', 'Molded steel with a handle on the back. Pudding goes in the round part. So, it turns out, do arrows.', { check: { stat: 'dex', difficulty: 13, label: 'Pull one from the bottom' }, rewardItem: 'lunch-tray-shield' })],
    mobs: [
      mob('tuesday-stew', 'Tuesday’s Stew', 34, 10, '1d8+3', 'Scalding Slop', 50, { size: 'large', look: { body: 'blob', skin: '#7a4a2a', eyes: '#c9e07a' } }),
    ],
  }),
  place('science-lab', [5, 2], 'The Science Lab', 'Goggles must be worn', 'loot', {
    description: 'Taps drip upward. In every jar on the shelf something has turned round to see who came in. Today’s experiment is written on the board: YOU.',
    pois: [poi('fume-cupboard', 'The Fume Cupboard', '⚗️', 'Behind the glass a flask of pure Mana has been left on a low heat, with a note: “Back in 5 mins — Mr. B.”', { check: { stat: 'int', difficulty: 13, label: 'Turn everything off in the right order' }, rewardItem: 'mana-potion' })],
    mobs: [mob('class-frog', 'The Frog, Avenged', 28, 14, '1d8+3', 'Tongue Lash', 46, { look: { body: 'beast', skin: '#6cc04a', fur: '#6cc04a' } })],
  }),
  place('caretakers-cupboard', [0, 0], 'The Caretaker’s Cupboard', 'Safe room · Knock twice', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender', 'Mr. Adeyemi, the caretaker'], theme: 'pipes',
    description: 'Mops, a kettle, a radio playing cricket from a world that’s gone. Mr. Adeyemi has the keys to every door in the school and a chair with your name on the back in chalk.',
    pois: [poi('caretaker-keys', 'Mr. Adeyemi’s Warning', '🗝️', '“That one’s not on the staff list,” says Mr. Adeyemi, and hands you a Healing Potion. “Once the detention room door shuts, I can’t open it from outside. Nobody can.”', { rewardItem: 'healing-potion', leadsTo: 'detention-room', leadText: 'Mr. Adeyemi says the detention room locks behind you' })],
  }),
  place('detention-room', [2, 3], 'The Detention Room', 'Sit down', 'danger', {
    boss: true, sealed: true,
    description: 'One desk. One clock, going backward. On the board, a hundred times over, in a neat hand: I WILL NOT ESCAPE. The door clicks shut, and the chalk stops.',
    mobs: [mob('the-substitute', 'The Substitute', 66, 13, '1d8+4', 'Yardstick Sword', 205, { boss: true, size: 'large', look: { body: 'humanoid', skin: '#c4b8c0', cloth: '#5a4a3a', wears: [['Robe', '#3a3448'], ['Boots', '#23222b']], extras: ['visor'] } })],
    pois: [poi('desk-drawer', 'The Confiscated Drawer', '🗄️', 'Yo-yos, gum, a whoopee cushion from 1974, and a Mana Potion with a detention slip on it.', { check: { stat: 'dex', difficulty: 13, label: 'Pick the drawer lock' }, rewardItem: 'mana-potion' })],
  }),
];

// ==================================================================== Dead Air
const DEAD_AIR = [
  place('loading-dock', [2, 3], 'The Loading Dock', 'Deliveries only', 'loot', {
    description: 'A roller door, a stack of flight cases and a sign lit up in red: ON AIR. The station lost its last viewer nine years ago. Nobody has told the presenters.',
    pois: [
      poi('call-sheet', 'Today’s Call Sheet', '🗺️', 'Rooms, times and who’s being fired. It has a plan of the building and a phone number for a florist.', { charts: true }),
      poi('flight-case', 'A Flight Case', '🧰', 'Foam cut to the exact shape of a microphone pole. It’s still in there. It’s eight feet long and steel.', { check: { stat: 'str', difficulty: 14, label: 'Force the catches' }, rewardItem: 'boom-pole' }),
    ],
  }),
  place('newsroom', [0, 1], 'The Newsroom', 'Breaking', 'danger', {
    description: 'Twenty phones ring at twenty desks. Two anchors with very good hair turn to camera and smile. “Our top story tonight,” they say together, looking at you.',
    pois: [poi('teleprompter', 'The Teleprompter', '📺', 'It’s your next sentence. You don’t say it. The words scroll back, thinking, and a Mana Potion drops out of the slot.', { check: { stat: 'cha', difficulty: 14, label: 'Go off script' }, rewardItem: 'mana-potion' })],
    mobs: [
      mob('anchor-a', 'Evening Anchor', 34, 14, '1d8+4', 'Desk Mic Mace', 58, { look: { body: 'humanoid', skin: '#dcae8c', cloth: '#24407a', extras: ['shirt'] } }),
      mob('anchor-b', 'Other Evening Anchor', 34, 14, '1d8+4', 'Sharpened Script Dagger', 58, { look: { body: 'humanoid', skin: '#8d6a52', cloth: '#a01c2c', extras: ['shirt'] } }),
    ],
  }),
  place('weather-wall', [2, 1, 2], 'The Weather Wall', 'Scattered everything', 'danger', {
    description: 'A blank green wall, and in front of it, real weather. It’s snowing on the left, there’s a small hurricane on the right, and a cloud with a face in the middle.',
    pois: [poi('storm-jar', 'A Jar of Lightning', '⚡', 'It’s a wand, really, if you hold it by the other end.', { check: { stat: 'dex', difficulty: 15, label: 'Get the lid on in time' }, rewardItem: 'forecast-wand' })],
    mobs: [
      mob('sulky-cloud-a', 'Sulky Cloud', 28, 15, '1d8+4', 'Forked Lightning', 54, { look: { body: 'flyer', fur: '#6d7890', eyes: '#8fd8ff' } }),
      mob('sulky-cloud-b', 'Scattered Shower', 24, 15, '1d8+3', 'Hail Spit', 50, { look: { body: 'flyer', fur: '#9ab0c8', eyes: '#ffffff' } }),
    ],
  }),
  place('hair-and-makeup', [0, 3], 'Hair and Makeup', 'Safe room · You look tired', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender', 'Lucienne, who has seen everyone without it'], theme: 'studio',
    description: 'Mirrors ringed with bulbs, a chair that tips back, and a kettle. Lucienne turns your face to the light with one finger and sighs like somebody about to do a lot of work.',
    pois: [poi('lucienne-chair', 'Lucienne’s Chair', '💄', 'Twenty minutes later you look like the poster of yourself. She tucks a Healing Potion into your pocket. “He’s up the mast. Every storm on this floor starts with him.”', { rewardItem: 'healing-potion', leadsTo: 'transmitter-mast', leadText: 'Lucienne says the Forecaster is up the mast' })],
  }),
  place('tape-archive', [5, 1], 'The Tape Archive', 'Please rewind', 'loot', {
    theme: 'books',
    description: 'Shelf after shelf of black boxes with dates on the spines. The dates go right up to today. The last tape is still warm.',
    pois: [poi('your-tape', 'Today’s Tape', '📼', 'It’s you, this morning, from above. You look better than you felt. Taped to the back is a pair of editor’s gloves.', { check: { skill: 'Perception', stat: 'int', difficulty: 14, label: 'Find the right shelf' }, rewardItem: 'editors-gloves' })],
    mobs: [mob('tape-spool', 'Unspooled Archivist', 30, 14, '1d8+4', 'Tape Lash', 54, { look: { body: 'humanoid', skin: '#4a3a34', cloth: '#23181a' } })],
  }),
  place('childrens-hour', [2, 0], 'The Children’s Hour', 'Sing along', 'danger', {
    theme: 'stage',
    description: 'A plywood castle, a painted rainbow and a song that’s been going since before you arrived. The puppets don’t have anybody’s hands in them.',
    pois: [poi('toy-chest', 'The Toy Chest', '🧸', 'It takes a verse and a chorus to open. The Healing Potion inside is grape flavored.', { check: { stat: 'cha', difficulty: 13, label: 'Join in with the song' }, rewardItem: 'healing-potion' })],
    mobs: [
      mob('puppet-a', 'Unattended Puppet', 26, 14, '1d8+3', 'Felt Fist', 48, { look: { body: 'goblin', skin: '#8d6aff', cloth: '#ffd23c' } }),
      mob('puppet-b', 'Unattended Puppet', 26, 14, '1d8+3', 'Felt Fist', 48, { look: { body: 'goblin', skin: '#ff7a3c', cloth: '#4ad8ff' } }),
    ],
  }),
  place('transmitter-mast', [5, 3], 'The Transmitter Mast', 'High voltage', 'danger', {
    boss: true, theme: 'pipes',
    description: 'A ladder, then a platform, then nothing but red lights and wind. A man in a bright check suit leans on the storm as if it were a wall. “And now,” he says, “the outlook for *you*.”',
    mobs: [mob('the-forecaster', 'The Forecaster', 82, 14, '1d10+4', 'Forked Lightning Spear', 245, { boss: true, size: 'large', look: { body: 'humanoid', skin: '#dcb08c', cloth: '#e0a21c', extras: ['shirt', 'hat'] } })],
    pois: [poi('mast-box', 'The Junction Box', '🔌', 'A Mana Potion has been wired in as a fuse. It’s worked for years. You swap it for a spoon.', { check: { stat: 'int', difficulty: 14, label: 'Pull it without the spark' }, rewardItem: 'mana-potion' })],
  }),
];

// ==================================================================== Prime Time
const PRIME_TIME = [
  place('the-queue', [3, 3], 'The Queue', 'Doors open soon', 'hub', {
    npcs: ['Fans in homemade T-shirts', 'A steward with a clicker'],
    description: 'A velvet rope, a red carpet and a crowd that has camped here all week. Some of the T-shirts have your face on. Somebody screams, and it’s the good kind.',
    pois: [poi('studio-plan', 'The Studio Tour Leaflet', '🗺️', 'STOP 1: THE GREAT APPLAUSE MACHINE. STOP 2: THE QUIZ FLOOR. STOP 3 has been cut off with scissors.', { charts: true })],
  }),
  place('hospitality-suite', [0, 2], 'The Hospitality Suite', 'Safe room · Guests only', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender', 'Bettina, a runner with a headset'], theme: 'grand',
    description: 'Good sofas, bad art, and a fruit basket the size of a bathtub. Bettina is talking to four people at once and you’re two of them.',
    pois: [poi('bettina-brief', 'Bettina’s Briefing', '🎧', '“He decides who gets watched. When the studio doors close, they stay closed till the show’s over.” She gives you a Healing Potion and a look. “Break something. He hates that.”', { rewardItem: 'healing-potion', leadsTo: 'studio-one', leadText: 'Bettina says the doors of Studio One lock once the show starts' })],
  }),
  place('quiz-floor', [5, 1], 'The Quiz Floor', 'Fingers on buzzers', 'danger', {
    description: 'Three glowing desks, a wheel, and a trapdoor under the wrong answers. The scoreboard has you on minus four, and you haven’t said anything yet.',
    pois: [poi('mystery-prize', 'Tonight’s Mystery Prize', '🎁', 'You guess right. It was never going to be a car. It’s a very good knife that used to cut a ribbon.', { check: { stat: 'int', difficulty: 15, label: 'Answer the final question' }, rewardItem: 'ribbon-saber' })],
    mobs: [
      mob('quiz-champion', 'Reigning Champion', 40, 14, '1d10+3', 'Buzzer Mace', 68, { look: { body: 'humanoid', skin: '#c99a80', cloth: '#ffd23c', extras: ['crown', 'medals'] } }),
      mob('lovely-assistant', 'The Assistant, Finally', 34, 15, '1d8+4', 'Giant Check Axe', 62, { look: { body: 'humanoid', skin: '#e4c0a8', cloth: '#d8508a' } }),
    ],
  }),
  place('applause-machine', [5, 3], 'The Applause Machine', 'Clap when lit', 'danger', {
    theme: 'pipes',
    description: 'Four hundred wooden hands on iron arms, all bolted to one enormous crank. The sign lights up. The noise is like being hit.',
    pois: [poi('laugh-tank', 'The Canned Laughter', '🥫', 'You open one. It laughs at you. The next one down is a Healing Potion.', { check: { stat: 'con', difficulty: 14, label: 'Keep a straight face' }, rewardItem: 'healing-potion' })],
    mobs: [
      mob('clapper-brute', 'The Warm-Up Act', 44, 13, '1d10+3', 'Thunderous Clap', 70, { size: 'large', look: { body: 'ape', fur: '#7b3fb0', skin: '#e0a8c0', extras: ['hat'] } }),
    ],
  }),
  place('control-room', [0, 0], 'The Control Room', 'Do not touch anything', 'danger', {
    description: 'A wall of screens, and you’re on all of them. In one you’ve already lost. In one you’ve got a hat. The people at the desk turn round, and they’ve got lenses where their eyes should be.',
    pois: [poi('fader-desk', 'The Mixing Desk', '🎚️', 'You push one slider all the way up. Somewhere, a very large number of people say “ooh”. A small gold thing rolls out from under the desk.', { check: { stat: 'dex', difficulty: 15, label: 'Work the desk while they’re busy' }, rewardItem: 'golden-mic-pin' })],
    mobs: [
      mob('camera-op-a', 'Camera Operator', 36, 15, '1d8+4', 'Tripod Spear', 62, { look: { body: 'humanoid', skin: '#a9a0a8', cloth: '#23222b', extras: ['visor', 'hat'] } }),
      mob('camera-op-b', 'Second Camera Operator', 36, 15, '1d8+4', 'Cable Lash', 62, { look: { body: 'humanoid', skin: '#a9a0a8', cloth: '#23222b', extras: ['visor'] } }),
    ],
  }),
  place('studio-one', [2, 1, 2], 'Studio One', 'We’re live', 'danger', {
    boss: 'floor', sealed: true, theme: 'showtime',
    description: 'The lights come up and you can’t see the audience, only hear it breathing. A desk. A throne. A man in a perfect suit puts down his cue cards, one by one. “Let’s give them,” he says, “an *ending*.”',
    mobs: [mob('executive-producer', 'The Executive Producer', 118, 15, '1d10+5', 'Final Cut Axe', 450, { boss: true, size: 'large', look: { body: 'humanoid', skin: '#c8a48c', cloth: '#1a1a24', wears: [['Robe', '#23182e'], ['Boots', '#0f0f14']], extras: ['crown', 'visor'] } })],
    pois: [poi('cue-cards', 'The Cue Cards', '🃏', 'Every line you’ve said since you got here. The last card is blank. There’s a Healing Potion holding the stack down.', { check: { stat: 'cha', difficulty: 14, label: 'Read them out loud' }, rewardItem: 'healing-potion' })],
  }),
  place('fire-exit', [5, 0], 'The Fire Exit', 'Stairwell · Alarm will sound', 'stairwell', {
    saferoom: true, stairs: true, toll: 2, theme: 'studio',
    description: 'A push-bar door behind the set. The stairs go down and down past old posters for shows that got canceled. Nobody claps. It’s the nicest room on the floor.',
    pois: [poi('fire-exit-gate', 'The Push Bar', '⬇️', 'SEALED UNTIL THE FLOOR CLOSES. Your crawler is logged as safe here. The alarm says “thank you for being with us tonight”.')],
  }),
];

const STREETS = [
  street('taxi-rank', [6, 11], 'The Taxi Rank', 1, 'h', 'Forty cabs, engines running, no drivers. Each one’s meter is counting, and each one is looking at you.'),
  street('travelator', [13, 12], 'The Moving Walkway', 2, 'h', 'It moves the way you’re going, just a bit faster than you’d like. A voice says to stand on the right.'),
  street('confetti-lane', [9, 9], 'Confetti Lane', 2, 'v', 'Paper petals an inch deep. You can’t hear your own feet, or anybody else’s.'),
  street('sprinkler-walk', [2, 9], 'Sprinkler Walk', 2, 'v', 'Green lawn on one side and wet sand on the other, and a sprinkler that turns its head to follow you.'),
  street('gritting-road', [3, 4], 'The Gritted Road', 3, 'v', 'Asphalt, then slush, then snow. The road sign shows a car sliding, and under it, a much bigger shape sliding after it.'),
  street('picket-lane', [6, 6], 'Picket Lane', 2, 'h', 'White fences, getting closer together. The smell of cut grass turns slowly into the smell of icing.'),
  street('get-well-row', [13, 7], 'Get Well Row', 3, 'h', 'Flower stalls and pharmacies, all with their shutters halfway down. Halfway up. They’re moving.'),
  street('bus-shelter', [17, 9], 'The School Run', 3, 'v', 'A bus lane with no buses. Lunch boxes are lined up along the curb, neat as teeth.'),
  street('outside-broadcast', [16, 4], 'Outside Broadcast', 4, 'v', 'White vans with dishes on the roof. Cables as thick as your leg run up the hill, and they’re warm.'),
  street('red-carpet', [10, 4], 'The Red Carpet', 4, 'v', 'Flashbulbs pop on both sides, and nobody’s holding them. Every pop leaves something new standing in the dark.'),
  street('cable-car', [6, 2], 'The Cable Car', 4, 'h', 'A glass box on a wire between the snow and the spotlights. It stops halfway. It always stops halfway.'),
  street('service-corridor', [13, 1], 'The Service Corridor', 4, 'h', 'Gray paint, strip lights, and the backs of a hundred sets. From behind, everything is held up with tape.'),
];

/** tier: how dangerous it is, 1 to 5, for this floor. The easiest part of Floor Two is about the middle of Floor One. */
export const HOODS = [
  { id: 'baggage-claim', name: 'Baggage Claim', icon: '🧳', tier: 1, hue: 28, theme: 'terminal', at: [7, 10], places: BAGGAGE_CLAIM, blurb: 'An airport with no planes. The luggage bites.' },
  { id: 'cul-de-sac', name: 'The Cul-de-Sac', icon: '🏡', tier: 2, hue: 92, theme: 'suburb', at: [0, 5], places: CUL_DE_SAC, blurb: 'A perfect street with ninety-one rules.' },
  { id: 'low-tide', name: 'Low Tide', icon: '🦀', tier: 2, hue: 188, theme: 'pier', at: [0, 10], places: LOW_TIDE, blurb: 'A seaside where the sea went out and didn’t come back.' },
  { id: 'the-slopes', name: 'The Slopes', icon: '⛷️', tier: 3, hue: 206, theme: 'slopes', at: [0, 0], places: SLOPES, blurb: 'An indoor ski resort. Somebody very large lives at the top.' },
  { id: 'cake-district', name: 'The Cake District', icon: '🎂', tier: 3, hue: 330, theme: 'bakery', at: [7, 5], places: CAKE_DISTRICT, blurb: 'A wedding that has been about to start for months.' },
  { id: 'detention', name: 'Detention', icon: '🏫', tier: 3, hue: 48, theme: 'school', at: [14, 10], places: DETENTION, blurb: 'A school with no pupils, only staff.' },
  { id: 'waiting-room', name: 'The Waiting Rooms', icon: '🩺', tier: 4, hue: 168, theme: 'ward', at: [14, 5], places: WAITING_ROOM, blurb: 'A hospital where nobody’s number comes up.' },
  { id: 'dead-air', name: 'Dead Air', icon: '📡', tier: 4, hue: 262, theme: 'studio', at: [14, 0], places: DEAD_AIR, blurb: 'A TV station that lost its last viewer years ago.' },
  { id: 'prime-time', name: 'Prime Time', icon: '🎬', tier: 5, hue: 352, theme: 'showtime', at: [7, 0], places: PRIME_TIME, blurb: 'Where it’s decided who gets watched.' },
];
export { STREETS };

export const LINKS = [
  // Baggage Claim
  ['arrivals-hall', 'information-desk'], ['arrivals-hall', 'carousel-one'], ['information-desk', 'carousel-one'], ['carousel-one', 'duty-free'], ['customs', 'security-line'],
  ['security-line', 'arrivals-hall'], ['customs', 'departures-lounge', 'v'], ['departures-lounge', 'carousel-one'], ['departures-lounge', 'lost-luggage'], ['lost-luggage', 'oversize-items'],
  // The Cul-de-Sac
  ['welcome-sign', 'turning-circle'], ['turning-circle', 'garage-sale'], ['turning-circle', 'dots-kitchen'], ['turning-circle', 'number-nine'], ['number-nine', 'gnome-garden'],
  ['number-nine', 'eternal-barbecue'], ['eternal-barbecue', 'garage-sale'], ['dots-kitchen', 'gnome-garden'], ['show-home', 'welcome-sign'],
  // Low Tide
  ['pier-gates', 'under-the-pier'], ['beach-huts', 'under-the-pier'], ['pier-gates', 'lifeguard-station'], ['lifeguard-station', 'chip-shop'], ['chip-shop', 'under-the-pier'],
  ['under-the-pier', 'rock-pools'], ['chip-shop', 'wreck-of-the-tuesday'], ['rock-pools', 'the-lighthouse'],
  // The Slopes
  ['ski-rental', 'nursery-slope'], ['ski-rental', 'apres-lodge'], ['apres-lodge', 'the-rink'], ['the-rink', 'nursery-slope'], ['nursery-slope', 'snow-cannons', 'h'],
  ['chairlift', 'ski-rental', 'v'], ['snow-cannons', 'black-run'], ['the-rink', 'igloo'],
  // The Cake District
  ['sugar-works', 'the-reception'], ['the-reception', 'photo-booth'], ['the-reception', 'proving-room'], ['the-cloakroom', 'proving-room'], ['the-cloakroom', 'sugar-works'],
  ['the-reception', 'the-florist', 'h'], ['the-florist', 'proving-room', 'v'], ['photo-booth', 'top-tier'],
  // The Waiting Rooms
  ['triage', 'waiting-area'], ['waiting-area', 'x-ray'], ['waiting-area', 'linen-storage'], ['waiting-area', 'vending-corner'], ['gift-shop', 'linen-storage'], ['gift-shop', 'triage'],
  ['linen-storage', 'theatre-two'], ['vending-corner', 'discharge-stairs'],
  // Detention
  ['school-gates', 'long-corridor'], ['long-corridor', 'gymnasium'], ['long-corridor', 'science-lab'], ['school-gates', 'caretakers-cupboard'], ['caretakers-cupboard', 'gymnasium'],
  ['gymnasium', 'the-canteen'], ['the-canteen', 'science-lab'], ['long-corridor', 'detention-room'],
  // Dead Air
  ['newsroom', 'weather-wall'], ['weather-wall', 'loading-dock'], ['loading-dock', 'hair-and-makeup'], ['hair-and-makeup', 'newsroom'], ['weather-wall', 'tape-archive'],
  ['tape-archive', 'transmitter-mast'], ['childrens-hour', 'weather-wall'],
  // Prime Time
  ['the-queue', 'hospitality-suite', 'h'], ['the-queue', 'studio-one'], ['the-queue', 'applause-machine'], ['applause-machine', 'quiz-floor'], ['quiz-floor', 'fire-exit'],
  ['hospitality-suite', 'control-room'], ['control-room', 'fire-exit'],
  // The streets between
  ['pier-gates', 'taxi-rank'], ['taxi-rank', 'customs'], ['duty-free', 'travelator'], ['travelator', 'school-gates'], ['proving-room', 'confetti-lane'], ['confetti-lane', 'departures-lounge'],
  ['number-nine', 'sprinkler-walk'], ['sprinkler-walk', 'beach-huts'], ['ski-rental', 'gritting-road'], ['gritting-road', 'welcome-sign'], ['garage-sale', 'picket-lane'], ['picket-lane', 'sugar-works'],
  ['the-florist', 'get-well-row'], ['get-well-row', 'triage'], ['x-ray', 'bus-shelter'], ['bus-shelter', 'gymnasium'], ['loading-dock', 'outside-broadcast'], ['outside-broadcast', 'linen-storage'],
  ['the-queue', 'red-carpet'], ['red-carpet', 'photo-booth'], ['chairlift', 'cable-car'], ['cable-car', 'hospitality-suite'], ['quiz-floor', 'service-corridor'], ['service-corridor', 'newsroom'],
];

export const WANDERERS = {
  1: [
    mob('stray-holdall', 'Stray Duffel Bag', 13, 12, '1d6+1', 'Buckle Bite', 24, { look: { body: 'beast', fur: '#4a6a4a', skin: '#4a6a4a' } }),
    mob('lost-tourist', 'Lost Tourist', 16, 11, '1d6+2', 'Selfie Stick Spear', 28, { look: { body: 'humanoid', skin: '#e09a80', cloth: '#4ad8ff', extras: ['hat', 'visor'] } }),
  ],
  2: [
    mob('lawn-flamingo', 'Lawn Flamingo', 18, 14, '1d6+3', 'Plastic Beak', 34, { look: { body: 'flyer', fur: '#ff7ab0' } }),
    mob('gate-crasher', 'Wedding Crasher', 22, 12, '1d6+3', 'Buffet Ladle Club', 38, { look: { body: 'humanoid', skin: '#c99a80', cloth: '#7a7f9a', extras: ['shirt'] } }),
    mob('sand-ooze', 'Wet Sand', 24, 9, '1d6+3', 'Gritty Hug', 38, { look: { body: 'blob', skin: '#d0b07a' } }),
  ],
  3: [
    mob('snow-fox', 'Slush Fox', 24, 14, '1d8+2', 'Cold Bite', 44, { look: { body: 'beast', fur: '#dfeaf2' } }),
    mob('truant', 'Eternal Truant', 26, 13, '1d8+3', 'Slingshot', 46, { look: { body: 'goblin', cloth: '#24407a', extras: ['hat'] } }),
    mob('walking-wreath', 'Walking Wreath', 26, 12, '1d8+3', 'Thorn Lash', 46, { look: { body: 'ape', fur: '#3f8f3a', skin: '#a01c2c' } }),
  ],
  4: [
    mob('paparazzo', 'Paparazzo', 32, 14, '1d8+4', 'Flashgun Club', 56, { look: { body: 'humanoid', skin: '#b9a08c', cloth: '#5a4a3a', extras: ['hat', 'visor'] } }),
    mob('autograph-hound', 'Autograph Hound', 32, 14, '1d8+4', 'Pen Bite', 56, { look: { body: 'beast', fur: '#c98a5a' } }),
    mob('stunt-double', 'Your Stunt Double', 34, 14, '1d8+4', 'Breakaway Chair Club', 60, { look: { body: 'humanoid', skin: '#dcae8c', cloth: '#d8362c' } }),
  ],
};

/** How long the Ice Cream Man stays in one place, in real time. */
export const ROAM_MS = 25 * 60 * 1000;

/**
 * Bosses who don't stay put. Each walks his `route`, one stop every ROAM_MS, and round again. Nobody can
 * lock you in with him, and he can't be in a safe room, so there's always a way out.
 */
export const ROAMERS = [{
  route: ['confetti-lane', 'proving-room', 'the-reception', 'sugar-works', 'picket-lane', 'garage-sale', 'turning-circle', 'number-nine', 'sprinkler-walk', 'beach-huts', 'under-the-pier', 'pier-gates', 'taxi-rank', 'customs', 'departures-lounge'],
  sound: '🎵 Somewhere {dir}, an ice-cream van is playing a tune, slightly too slowly.',
  soundHere: '🎵 The tune is very loud now.',
  mob: mob('ice-cream-man', 'The Ice Cream Man', 70, 13, '1d8+4', 'Frozen Scoop Mace', 260, { boss: true, roams: true, size: 'large', look: { body: 'humanoid', skin: '#f0d8d0', cloth: '#ffffff', wears: [['Shirt', '#fff4f8'], ['Pants', '#ff9ac0'], ['Boots', '#ffffff']], extras: ['hat', 'medals'] }, description: 'He used to have a route. He still does.' }),
}];
