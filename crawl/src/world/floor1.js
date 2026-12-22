// Floor One itself: nine neighborhoods, the streets that join them, and what's waiting in each place.
// Data only. map.js turns it into rooms with coordinates and works out routes and fog.
//
// The floor is drawn on a grid, 20 squares across and 14 down. A neighborhood is a block of 6 × 4 with a
// gap around it for the streets. A place sits `at: [column, row, wide, tall]` inside its block (1 × 1 if
// left out). LINKS says which places have a way through between them; a way that isn't straight turns one
// corner, going across first ('h') or up and down first ('v').
//
// The first ten rooms are the original floor. Saved crawlers know them by these ids, so the ids, the
// things to search and the monsters in them must stay as they are.
//
// Every way down is behind a neighborhood's boss, and at least two whole neighborhoods from the start.
// tests/world-floor.test.js holds every floor to that.

/** One of anything to search. Leave `check` out if it needs no roll. `charts` fills in the neighborhood's map. */
const poi = (id, label, icon, text, more = {}) => ({ id, label, icon, check: null, text, ...more });
const mob = (id, name, hp, evade, damage, attackName, xp, more = {}) => ({ id, name, hp, maxHp: hp, evade, damage, attackName, xp, ...more });
const place = (id, at, title, subtitle, kind, more = {}) => ({ id, at, title, subtitle, kind, saferoom: false, pois: [], mobs: [], ...more });
// `toll`: its barrier only lifts for a crawler who has beaten that many bosses (barred in map.js).
const street = (id, at, title, tier, run, description, more = {}) => ({ id, at, title, subtitle: 'Lichen-lit street', kind: 'street', tier, run, saferoom: false, description, pois: [], mobs: [], ...more });

// ==================================================================== The Arrivals Quarter
const ARRIVALS = [
  {
    id: 'staircase',
    at: [0, 2],
    title: 'The Entry Stairwell',
    subtitle: 'Where the world above ended',
    kind: 'entry',
    saferoom: false,
    description: 'Concrete steps descend from a glowing doorway into damp dungeon air. The System’s welcome chimes echo off the stone.',
    pois: [
      { id: 'entry-sign', label: 'Flickering System Kiosk', icon: '📺', check: null, text: '“FLOOR ONE ACTIVE. Reach a Stairwell before collapse or be recycled. Entertainment value is mandatory.”' },
    ],
    mobs: [],
  },
  {
    id: 'hallway',
    at: [1, 2],
    title: 'The Lichen-Lit Hallway',
    subtitle: 'Pale green glow & distant shouting',
    kind: 'corridor',
    saferoom: false,
    description: 'A long brick indoor street lit by eerie greenish lichen. Neon arrows blink toward a Tutorial Guild while side doors vanish into rubble.',
    pois: [
      { id: 'dropped-pack', label: 'Dropped Crawler Backpack', icon: '🎒', check: { stat: 'int', difficulty: 11, label: 'Rummage through the backpack' }, rewardItem: 'healing-potion', text: 'Someone bolted in a hurry—tucked beneath a torn hoodie is a fresh Healing Potion!' },
    ],
    mobs: [
      { id: 'goblin-scout', name: 'Goblin Scavenger', hp: 8, maxHp: 8, evade: 11, damage: '1d4+1', attackName: 'Rusty Shiv', xp: 15 },
    ],
  },
  {
    id: 'tutorial-guild',
    at: [1, 0, 2],
    title: 'The Tutorial Guild',
    subtitle: 'Safe refuge · Unlocks Crawler Interface',
    kind: 'guild',
    saferoom: true,
    unlocksHud: true,
    description: 'A warm, brightly lit reception room buzzing with glowing terminals. Stepping inside brings your full Crawler Interface online and offers safe rest.',
    npcs: ['Mordecai', 'Madame Tousant', 'Shaellian'],
    pois: [
      { id: 'guild-locker', label: 'Starter Supply Locker', icon: '🧰', check: null, rewardItem: 'f1-knife', text: 'The Guild attendant slides a standard-issue Knife (Dagger) across the counter. “Try not to poke your own eye out.”' },
    ],
    mobs: [],
  },
  {
    id: 'bookstore',
    at: [2, 2, 2],
    title: 'The Ruined Bookstore',
    subtitle: 'Collapsed shelves & hollow tomes',
    kind: 'loot',
    saferoom: false,
    description: 'An earth bookstore punched straight into the dungeon crust—tilted mahogany bookcases, scattered paperbacks, and dust motes dancing in green light.',
    pois: [
      { id: 'hollow-bookcase', label: 'Suspicious Mahogany Bookcase', icon: '📚', check: { skill: 'Perception', stat: 'int', difficulty: 12, label: 'Search the bookcase' }, rewardItem: 'f1-knife', text: 'A hollow cookbook clicks open on brass hinges—revealing a balanced dagger stashed inside!' },
    ],
    mobs: [
      { id: 'book-rat', name: 'Blighted Sewer Rat', hp: 6, maxHp: 6, evade: 10, damage: '1d4', attackName: 'Gnawing Bite', xp: 12 },
    ],
  },
  {
    id: 'food-stall',
    at: [1, 3],
    title: 'Collapsed Food Stall',
    subtitle: 'Warm pretzel smell & cracked glass',
    kind: 'loot',
    saferoom: false,
    description: 'A half-crushed mall pretzel counter wedged into dungeon masonry. The warmer still hums mysteriously.',
    pois: [
      { id: 'pretzel-warmer', label: 'Humming Warmer Cabinet', icon: '🥨', check: { stat: 'dex', difficulty: 11, label: 'Reach past the sparking door' }, rewardItem: 'mana-potion', text: 'Behind stale pretzels sits an untouched shimmering blue Mana Potion!' },
    ],
    mobs: [],
  },
  {
    id: 'bounty-alcove',
    at: [2, 1],
    title: 'Syndicate Bounty Alcove',
    subtitle: 'Rumors, sponsor drops & trade post',
    kind: 'hub',
    saferoom: true,
    description: 'Holographic viewer-ratings boards flicker above a bronze trading kiosk. Crawlers leave chalk notes here for whoever comes next.',
    pois: [
      { id: 'bounty-board', label: 'Glowing Bounty Board', icon: '📋', check: null, text: 'BOUNTY ACTIVE: Clear the Screaming Baboons in the Commons! And find a way down before Day 6. There are three, and none of them are near here.', leadsTo: 'baboon-den', leadText: 'The bounty is on the baboons in the Commons.' },
    ],
    mobs: [],
  },
  {
    id: 'maintenance',
    at: [3, 0],
    title: 'Goblin Maintenance Tunnel',
    subtitle: 'Clanging pipes & ambush shadows',
    kind: 'danger',
    saferoom: false,
    description: 'Low steam pipes hiss overhead while crude goblin warning totems rattle in the draft. A heavy iron hatch leads east toward deeper stonework.',
    pois: [
      { id: 'pipe-stash', label: 'Grease-Stained Tool Chest', icon: '🔧', check: { stat: 'dex', difficulty: 13, label: 'Pick the rusted latch' }, rewardItem: 'leather-jacket', text: 'Inside the tool chest is a reinforced Leather Jacket (DR 1)!' },
    ],
    mobs: [
      { id: 'goblin-bruiser', name: 'Goblin Chopper', hp: 12, maxHp: 12, evade: 12, damage: '1d6+1', attackName: 'Cleaver Swing', xp: 25 },
    ],
  },
  {
    id: 'saferoom-14',
    at: [3, 1],
    title: 'Safe Room #14',
    subtitle: 'Blast door · Passive HP/Mana recovery',
    kind: 'saferoom',
    saferoom: true,
    description: 'A sturdy steel Safe Room with cots, a glowing water dispenser, and a loot-box scanner. Logging off here heals HP and Mana over real-world minutes.',
    pois: [
      { id: 'saferoom-cot', label: 'Recovery Cots & Scanner', icon: '🛏️', check: null, text: 'Safe Room active: Loot boxes can be opened here, and resting recovers HP & Mana automatically over real time.' },
    ],
    mobs: [],
  },
  {
    id: 'baboon-den',
    at: [4, 2],
    title: 'The Baboon Commons',
    subtitle: 'Screaming dungeon baboons & guarded loot',
    kind: 'danger',
    saferoom: false,
    description: 'Broken fountain tile and snarling silhouettes—red-eyed Dungeon Baboons prowl around a gleaming bronze crate.',
    pois: [
      { id: 'baboon-crate', label: 'Dented Bronze Supply Crate', icon: '🎁', check: { stat: 'str', difficulty: 13, label: 'Pry open the bronze crate' }, rewardItem: 'longsword', text: 'The lid snaps off with a metallic screech, revealing a keen Longsword!' },
    ],
    mobs: [
      { id: 'dungeon-baboon', name: 'Dungeon Baboon', hp: 14, maxHp: 14, evade: 12, damage: '1d6+2', attackName: 'Frenzied Mauling', xp: 35 },
    ],
  },
  // This was a way down until v0.24. Saved crawlers know the id, so the place stays and the stairs don't.
  place('floor1-stairs', [5, 1], 'The Sealed Stairwell', 'Closed for being too convenient', 'corridor', {
    description: 'An obsidian archway ringed with countdown runes, bricked up from side to side. The mortar is still wet. A brass plaque says THIS STAIRWELL HAS BEEN RELOCATED FOR YOUR ENTERTAINMENT. The Toll Road leads on to the east.',
    pois: [poi('stairwell-gate', 'The Relocation Notice', '🧱', '“Every way down is now at the far side of somebody else’s neighborhood, with that somebody standing in front of it. Try the offices, the funfair or the theater. We regret nothing. — The System”')],
  }),
  // ---------------------------------------------------------------- behind the pretzel counter
  place('grease-trap', [0, 3], 'The Grease Trap', 'Something is bubbling', 'danger', {
    boss: 'hood', theme: 'kitchen',
    description: 'The kitchen behind the pretzel stall never stopped frying. Forty years of old oil has pooled, thickened, and developed opinions about visitors.',
    pois: [poi('grease-till', 'Overflowing Tip Jar', '🍯', 'The jar is stuck to the counter, the counter is stuck to the floor, but the potion inside comes loose.', { rewardItem: 'healing-potion', check: { stat: 'str', difficulty: 12, label: 'Wrench the tip jar loose' } })],
    mobs: [mob('grease-baron', 'The Grease Baron', 26, 10, '1d6+2', 'Boiling Splash', 75, { boss: true, size: 'large', look: { body: 'blob', skin: '#c98a2a', extras: ['crown'] } })],
  }),
];

// ==================================================================== The Cold Aisle
const COLD_AISLE = [
  place('cart-corral', [3, 3], 'The Cart Corral', 'Four hundred carts, one good wheel', 'corridor', {
    description: 'Abandoned shopping carts have been welded into a barricade. Someone left a gap just wide enough for a crawler and a bad decision.',
    pois: [poi('store-directory', 'Store Directory', '🗺️', 'YOU ARE HERE, it says, and also YOU SHOULD NOT BE. Every aisle is marked, including the one circled in red.', { charts: true })],
  }),
  place('express-lane', [3, 2], 'Express Lane', 'Twelve items or fewer. They count.', 'danger', {
    description: 'Every register is lit and every belt is running. Small green cashiers in paper hats watch your hands to see what you’re carrying.',
    pois: [poi('impulse-rack', 'Impulse-Buy Rack', '🍬', 'Between the gum and the horoscopes hangs a blister-packed Mana Potion. You feel no guilt.', { rewardItem: 'mana-potion', check: { stat: 'dex', difficulty: 12, label: 'Palm something off the rack' } })],
    mobs: [
      mob('coupon-goblin-a', 'Coupon Goblin', 9, 11, '1d4+2', 'Expired Box Cutter', 14, { look: { body: 'goblin', cloth: '#d8362c', extras: ['hat'] } }),
      mob('coupon-goblin-b', 'Senior Coupon Goblin', 11, 12, '1d4+2', 'Price Gun', 16, { look: { body: 'goblin', cloth: '#2f5fbf', extras: ['hat', 'medals'] } }),
    ],
  }),
  place('staff-break-room', [1, 2], 'Staff Break Room', 'Safe room · Somebody’s lunch', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender'], theme: 'grand',
    description: 'A steel door, a humming fridge, and a poster of a kitten that says HANG IN THERE. The System has decided nothing may harm you here, except the coffee.',
    pois: [poi('break-fridge', 'Labelled Lunches', '🥪', 'Every box says DO NOT EAT, GREG. Behind them is a Healing Potion that isn’t Greg’s either.', { rewardItem: 'healing-potion' })],
  }),
  place('aisle-nine', [3, 0], 'Aisle Nine, Frozen', 'Clean-up overdue', 'danger', {
    description: 'Glass doors stand open on both sides, breathing fog. Shapes in winter coats push empty carts back and forth, forever looking for something on special.',
    pois: [poi('freezer-case', 'Iced-Over Freezer Case', '🧊', 'You chip free a heavy cleaver, frozen mid-swing beside the peas.', { rewardItem: 'nine-cleaver', check: { stat: 'str', difficulty: 13, label: 'Break the ice off the case' } })],
    mobs: [mob('frostbitten-shopper', 'Frostbitten Shopper', 16, 11, '1d6+2', 'Frozen Baguette Club', 28, { look: { body: 'humanoid', skin: '#9cc4d8', cloth: '#3f6d8f', extras: ['hat'] } })],
  }),
  place('dairy-wall', [1, 0], 'The Dairy Wall', 'Best before: no longer relevant', 'loot', {
    description: 'Forty feet of cartons, all of them breathing slightly. A trail of drag marks curves around the end of the wall and stops at a heavy steel door.',
    pois: [poi('milk-crates', 'Stacked Milk Crates', '🥛', 'A quilted parka is stuffed behind the crates. It’s warm, it’s thick, and the name tag has been scratched out.', { rewardItem: 'freezer-parka', check: { skill: 'Perception', stat: 'int', difficulty: 13, label: 'Search behind the crates' } })],
  }),
  place('night-freezer', [0, 1], 'The Walk-In Freezer', 'The door opens from outside only', 'danger', {
    boss: 'hood',
    description: 'Hooks sway from the ceiling although there is no wind. At the far end a very large figure in a very clean apron is sharpening something, and humming.',
    pois: [poi('butcher-block', 'The Butcher’s Block', '🥩', 'Under the wax paper is a Healing Potion, priced by the pound.', { rewardItem: 'healing-potion' })],
    mobs: [mob('night-butcher', 'The Night Butcher', 34, 12, '1d8+2', 'Cleaver Chop', 100, { boss: true, size: 'large', look: { body: 'humanoid', skin: '#b9cbd6', cloth: '#e9e6df', extras: ['hat'] } })],
  }),
  place('free-samples', [5, 1], 'Free Sample Station', 'One per customer', 'hub', {
    npcs: ['Maureen, who runs the sample table'],
    description: 'Maureen has been handing out cubes of cheese since before the collapse and sees no reason to stop. She hears everything. She also counts the toothpicks.',
    pois: [poi('sample-tray', 'Toothpick Tray', '🧀', '“You look like you’re heading for the offices,” says Maureen. “The wellness room is quiet. The cubicles aren’t. Take a napkin.”', { leadsTo: 'wellness-room', leadText: 'Maureen says the offices have a quiet wellness room' })],
  }),
  place('pharmacy-counter', [5, 3], 'Pharmacy Counter', 'Now serving number 4', 'loot', {
    description: 'You are holding ticket 9,811. The shutters are half down and the shelves behind them glow in colours medicine shouldn’t be.',
    pois: [poi('will-call', 'Will-Call Drawer', '💊', 'A bag marked for someone called “CRAWLER, ANY” holds a fresh Healing Potion.', { rewardItem: 'healing-potion', check: { stat: 'cha', difficulty: 12, label: 'Talk your way past the shutter' } })],
  }),
];

// ==================================================================== Overtime
const OVERTIME = [
  place('revolving-lobby', [0, 1], 'The Revolving Lobby', 'Please sign in', 'corridor', {
    description: 'The revolving door has not stopped in weeks. A guest book lies open at the desk; every signature is in the same handwriting, and it gets shakier.',
    pois: [poi('office-floorplan', 'Fire Safety Floor Plan', '🗺️', 'IN CASE OF EMERGENCY, it says, and shows every room on the floor. Somebody has drawn a crown over the corner office.', { charts: true })],
  }),
  place('cubicle-farm', [2, 1, 2], 'The Cubicle Farm', 'Quarter-end, permanently', 'danger', {
    description: 'Grey partitions run to a vanishing point. Keyboards clatter in a rhythm like rain. The staff haven’t left their desks, and their lanyards have grown in.',
    pois: [poi('top-drawer', 'Locked Top Drawer', '🗄️', 'Inside is a very sharp letter opener and a resignation letter dated nine years ago.', { rewardItem: 'letter-opener', check: { stat: 'dex', difficulty: 13, label: 'Jimmy the drawer' } })],
    mobs: [
      mob('overtime-ghoul-a', 'Overtime Ghoul', 13, 12, '1d6+2', 'Stapler Jab', 22, { look: { body: 'humanoid', skin: '#a9b89a', cloth: '#3b4a6b', extras: ['visor'] } }),
      mob('overtime-ghoul-b', 'Overtime Ghoul (Temp)', 11, 12, '1d6+1', 'Letter Opener', 20, { look: { body: 'humanoid', skin: '#b7c2a4', cloth: '#7a5233' } }),
    ],
  }),
  place('copy-room', [2, 0], 'The Copy Room', 'PC LOAD LETTER', 'danger', {
    description: 'The big copier is still warm. Something black and glossy has leaked out of the toner drawer, pulled itself into a heap, and started making copies of itself.',
    pois: [poi('paper-tray', 'Tray Four', '📠', 'Nobody has ever opened tray four. That’s where they kept the Mana Potion.', { rewardItem: 'mana-potion', check: { stat: 'int', difficulty: 13, label: 'Clear the paper jam' } })],
    mobs: [mob('toner-ooze', 'Toner Ooze', 18, 10, '1d6+3', 'Magenta Spray', 30, { look: { body: 'blob', skin: '#2a2438', eyes: '#4ad8ff' } })],
  }),
  place('endless-meeting', [4, 0], 'The Endless Meeting', 'This could have been an email', 'hub', {
    npcs: ['Priya, still taking minutes', 'Four attendees who won’t make eye contact'],
    description: 'Five survivors sit around a long table, too polite to leave first. Priya has kept minutes since the collapse and can tell you who went where, and who came back.',
    pois: [poi('meeting-minutes', 'The Minutes', '📝', '“Item 40: Dev went to the corner office to complain,” Priya reads. “Item 41: we no longer have a Dev.”', { leadsTo: 'corner-office', leadText: 'Priya says whatever is in the corner office took Dev' })],
  }),
  place('supply-closet', [5, 0], 'The Supply Closet', 'Sign for what you take', 'loot', {
    description: 'Shelves of binders, a mop, and one green eyeshade hanging on a nail with a little light on it, like a relic.',
    pois: [poi('green-eyeshade', 'The Accountant’s Shelf', '🧢', 'You put on the green eyeshade. Everything looks slower, and more expensive.', { rewardItem: 'accountant-visor', check: { skill: 'Perception', stat: 'int', difficulty: 13, label: 'Find what’s worth taking' } })],
  }),
  place('wellness-room', [0, 3], 'The Wellness Room', 'Safe room · Breathe in', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender'], theme: 'grand',
    description: 'A beanbag, a dim lamp, and a speaker playing waves. The door locks from the inside. It is the kindest room in the building and nobody was ever given time to use it.',
    pois: [poi('mindful-basket', 'Mindfulness Basket', '🧘', 'Under the stress balls is a Healing Potion with a sticky note: YOU MATTER (LIMIT ONE).', { rewardItem: 'healing-potion' })],
  }),
  place('visitors-desk', [2, 3], 'The Visitors’ Desk', 'Badges must be worn', 'corridor', {
    description: 'A curved desk, a dead fern and a tray of sticky badges that all say HELLO MY NAME IS TEMP. Broad marble steps lead down to the south. There’s a fire exit sign, and it points straight at the corner office.',
    pois: [poi('exit-sign', 'The Fire Exit Sign', '🚸', 'You follow the arrow with your finger. The stairs are through the corner office. Of course they are. Somebody measured this building for spite.', { leadsTo: 'fire-stairs', leadText: 'The fire stairs are behind the corner office' })],
  }),
  place('fire-stairs', [3, 3], 'The Fire Stairs', 'Stairwell · Do not prop open', 'stairwell', {
    saferoom: true, stairs: true,
    description: 'Behind the big desk, a push-bar door opens on concrete steps going down much further than the building did. Countdown runes glow on every landing. This counts: reach any stairwell before the collapse and you live.',
    pois: [poi('fire-door', 'Descent Gate', '⬇️', 'Your crawler is logged as safe here. An alarm will sound if you smile.')],
  }),
  place('smoking-balcony', [5, 2], 'The Smoking Balcony', 'A view of the abyss', 'loot', {
    description: 'Plastic chairs, a full ashtray, and a railing over nothing. Far below, green lichen marks out streets you haven’t walked yet. A walkway leads east.',
    pois: [poi('ashtray-stash', 'Suspicious Planter', '🌿', 'Somebody hid their emergency Healing Potion from the auditors. Not well enough.', { rewardItem: 'healing-potion', check: { stat: 'int', difficulty: 12, label: 'Dig through the planter' } })],
  }),
  place('corner-office', [4, 3], 'The Corner Office', 'My door is always open', 'danger', {
    boss: 'hood', theme: 'books',
    description: 'Deep carpet, two windows, and a desk the size of a car. The chair turns around slowly. The smile arrives before the rest of the face does.',
    pois: [poi('bonus-pool', 'The Bonus Pool', '💼', 'It was in the bottom drawer the whole time: one Mana Potion, to be shared by the department.', { rewardItem: 'mana-potion' })],
    mobs: [mob('regional-manager', 'The Regional Manager', 44, 13, '1d8+3', 'Performance Review', 125, { boss: true, size: 'large', look: { body: 'humanoid', skin: '#d8b49a', cloth: '#26222b', extras: ['shirt', 'horns'] } })],
  }),
];

// ==================================================================== The Last Stop
const LAST_STOP = [
  place('turnstiles', [0, 2], 'The Turnstiles', 'Please have your fare ready', 'danger', {
    description: 'A row of chrome gates blocks the hall. Sleek grey shapes hop over, under and through them without paying, and they don’t care for witnesses.',
    pois: [poi('station-map', 'Station Map', '🗺️', 'Under the scratches and gum the whole station is there: platforms, tunnels, and a train that never left.', { charts: true })],
    mobs: [
      mob('fare-rat-a', 'Fare-Dodging Rat', 11, 13, '1d6+2', 'Ankle Bite', 18, { look: { body: 'beast', fur: '#6d7078' } }),
      mob('fare-rat-b', 'Fare-Dodging Rat', 11, 13, '1d6+2', 'Ankle Bite', 18, { look: { body: 'beast', fur: '#4d4a52' } }),
    ],
  }),
  place('platform-zero', [2, 2, 3], 'Platform Zero', 'The next train is: delayed', 'danger', {
    description: 'A long curved platform under dead strip lights. The board says 2 MIN. It has said 2 MIN for days, and the people waiting have stopped being people about it.',
    pois: [poi('vending-coil', 'Jammed Vending Machine', '🥤', 'You hit it exactly where everyone has always hit it. Two years of snacks and a Mana Potion fall out.', { rewardItem: 'mana-potion', check: { stat: 'str', difficulty: 13, label: 'Hit the vending machine' } })],
    mobs: [
      mob('commuter-a', 'Delayed Commuter', 18, 12, '1d6+3', 'Umbrella Spear', 28, { look: { body: 'humanoid', skin: '#b9b2a6', cloth: '#26222b', extras: ['hat'] } }),
      mob('commuter-b', 'Delayed Commuter', 16, 12, '1d6+2', 'Briefcase Swing', 26, { look: { body: 'humanoid', skin: '#c9b8a8', cloth: '#6b4a2a' } }),
    ],
  }),
  place('newsstand', [0, 0], 'The Newsstand', 'All the news that bites', 'hub', {
    npcs: ['Otis, who sells tomorrow’s paper'],
    description: 'Otis sells tomorrow’s paper and won’t say how. The headlines are mostly about you, and mostly unflattering. He’s happy to chat if you’re happy to be quoted.',
    pois: [poi('tomorrows-paper', 'Tomorrow’s Paper', '📰', '“Page six,” says Otis. The article is about a crawler who made far too much noise on the stalled train.', { leadsTo: 'quiet-car', leadText: 'Otis’s paper has a story about the stalled train' })],
  }),
  place('ticket-office', [2, 0], 'The Ticket Office', 'Safe room · Window closed', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender'], theme: 'grand',
    description: 'Bulletproof glass, a kettle, and a two-bar heater. The sign says CLOSED FOR LUNCH and nothing on this floor has the authority to argue.',
    pois: [poi('refund-drawer', 'Refund Drawer', '🎟️', 'One refund, long overdue: a Healing Potion.', { rewardItem: 'healing-potion' })],
  }),
  place('lost-property', [4, 0], 'Lost Property', 'Umbrellas, mostly', 'loot', {
    description: 'Ten thousand umbrellas, one tuba, and a glass eye that follows you. Everything here was missed by somebody.',
    pois: [poi('cap-shelf', 'Uniform Shelf', '🧢', 'You find a conductor’s cap with a steel plate sewn into the crown. Somebody expected complaints.', { rewardItem: 'conductor-cap', check: { skill: 'Perception', stat: 'int', difficulty: 14, label: 'Search the shelves' } })],
  }),
  place('signal-box', [5, 1], 'The Signal Box', 'Do not touch the red one', 'loot', {
    description: 'Rows of brass levers under a cracked window. Every one of them is labelled in a different language except the red one, which has a skull.',
    pois: [poi('lever-frame', 'The Red Lever', '🚦', 'You pull it. Somewhere far away something large says OW. A turnstile arm drops out of the ceiling, just the right weight for swinging.', { rewardItem: 'turnstile-club', check: { stat: 'dex', difficulty: 14, label: 'Work out the levers' } })],
  }),
  place('tunnel-mouth', [3, 3], 'The Tunnel Mouth', 'Mind the gap', 'danger', {
    description: 'The platform ends and the dark begins. The third rail hums, and leathery things hang from the cable above it, fat with current.',
    pois: [poi('track-kit', 'Track Worker’s Kit', '🦺', 'A hi-vis bag holds a Healing Potion and a sandwich. You leave the sandwich.', { rewardItem: 'healing-potion', check: { stat: 'dex', difficulty: 13, label: 'Reach across the live rail' } })],
    mobs: [mob('third-rail-bat', 'Third-Rail Bat', 22, 14, '1d8+2', 'Live-Wire Swoop', 38, { look: { body: 'flyer', fur: '#33405e', eyes: '#8fd8ff' } })],
  }),
  place('quiet-car', [5, 3], 'The Quiet Car', 'Shhh.', 'danger', {
    boss: 'hood',
    description: 'One carriage of a train that never left. Every seat is taken by someone sitting perfectly still. A tall woman in grey walks the aisle with one finger to her lips.',
    pois: [poi('luggage-rack', 'Overhead Luggage', '🧳', 'A small case with a Mana Potion inside. The clasps make no sound at all.', { rewardItem: 'mana-potion' })],
    mobs: [mob('the-shusher', 'The Shusher', 54, 14, '1d8+4', 'Violent Shush', 150, { boss: true, size: 'large', look: { body: 'humanoid', skin: '#c9c4cc', cloth: '#5b5f6e', wears: [['Robe', '#6d7284'], ['Boots', '#2b2a33']], eyes: '#ffffff', extras: ['hat'] } })],
  }),
];

// ==================================================================== The Midway
const MIDWAY = [
  place('midway-gate', [0, 1], 'The Midway Gate', 'Admit one. Only one.', 'corridor', {
    description: 'A clown’s mouth ten feet high, with coloured bulbs for teeth. The ticket roll has run out, so the gate has started asking for other things.',
    pois: [poi('fair-map', 'Souvenir Fair Map', '🗺️', 'FUN FOR ALL, it says, in letters that drip. Every ride is marked. The Big Top is marked twice.', { charts: true })],
  }),
  place('rigged-row', [2, 1, 2], 'Rigged Games Row', 'Everyone’s a winner', 'danger', {
    description: 'Ring toss, milk bottles, a duck pond with no bottom. The prizes hang from the ceiling, and the ones that got tired of hanging have come down.',
    pois: [poi('high-striker', 'High Striker', '🔔', 'You ring the bell. The barker, who is a coat on a stick, awards you the mallet.', { rewardItem: 'carnival-mallet', check: { stat: 'str', difficulty: 14, label: 'Ring the bell' } })],
    mobs: [
      mob('prize-goose-a', 'Prize Goose', 14, 13, '1d6+3', 'Honk and Bite', 24, { look: { body: 'flyer', fur: '#e9e6df' } }),
      mob('prize-goose-b', 'Second-Prize Goose', 13, 13, '1d6+2', 'Bitter Peck', 22, { look: { body: 'flyer', fur: '#c9b99a' } }),
    ],
  }),
  place('mirror-house', [3, 0], 'The House of Mirrors', 'There are four of you in here', 'danger', {
    description: 'Every corridor ends in you: tall you, wide you, and one that is a half-second late. The late one is holding a knife, and is not you.',
    pois: [poi('true-mirror', 'The Honest Mirror', '🖼️', 'It shows you exactly as you are, plus the Mana Potion on the shelf behind you.', { rewardItem: 'mana-potion', check: { stat: 'int', difficulty: 14, label: 'Pick out the real reflection' } })],
    mobs: [mob('mirror-clown', 'Mirror Clown', 24, 13, '1d8+2', 'Juggling Knife', 38, { look: { body: 'humanoid', skin: '#efe9e4', cloth: '#7b3fb0', extras: ['hat'] } })],
  }),
  place('carousel', [5, 1], 'The Carousel', 'It has started without you', 'danger', {
    description: 'The organ plays at half speed. Gilded horses rise and fall on their poles, and one of the poles is empty, and there is a clatter of hooves behind you.',
    pois: [poi('brass-ring', 'The Brass Ring', '⭕', 'You lean out and catch it on the third turn. A hatch opens in the centre post: one Healing Potion.', { rewardItem: 'healing-potion', check: { stat: 'dex', difficulty: 14, label: 'Grab the brass ring' } })],
    mobs: [mob('carousel-horse', 'Gilded Carousel Horse', 28, 11, '1d8+3', 'Gilded Kick', 42, { look: { body: 'beast', fur: '#d4a017' } })],
  }),
  place('love-tunnel', [5, 0], 'Tunnel of Regret', 'Formerly Love', 'loot', {
    description: 'Swan boats bump along a shallow canal past dioramas of your least favourite memories. The gift shop at the end is, somehow, worse.',
    pois: [poi('swan-boat', 'Beached Swan Boat', '🦢', 'Wedged under the seat: a pair of enormous red shoes. You are annoyed at how well they fit.', { rewardItem: 'clown-shoes', check: { skill: 'Perception', stat: 'int', difficulty: 14, label: 'Search the swan boat' } })],
  }),
  place('fried-everything', [2, 3], 'Fried Everything', 'We’ll batter it', 'hub', {
    npcs: ['Big Lou, who will fry anything'],
    description: 'Big Lou will fry anything you put on the counter and has stopped asking what it is. The regulars talk with their mouths full, mostly about who went into the Big Top.',
    pois: [poi('lous-special', 'Today’s Special', '🍤', '“Fried potion,” says Lou, proudly. The bottle survived. Lou’s eyebrows didn’t.', { rewardItem: 'healing-potion' })],
  }),
  place('first-aid-tent', [0, 3], 'The First Aid Tent', 'Safe room · Take a number', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender'], theme: 'grand',
    description: 'White canvas, folding cots, and a jar of lollipops. The music can’t get in. A sign lists today’s injuries by ride.',
    pois: [poi('lolly-jar', 'Lollipop Jar', '🍭', 'You were very brave. You get a lollipop, and a Mana Potion that was being used as a paperweight.', { rewardItem: 'mana-potion' })],
  }),
  place('prize-depot', [1, 3], 'The Prize Depot', 'Ten thousand tickets for a comb', 'loot', {
    description: 'Shelves of plastic rings, whistles and bears with too many teeth. The good prizes are on the top shelf, where the ladder isn’t.',
    pois: [poi('top-shelf', 'The Top Shelf', '🧸', 'You climb a pile of bears and come down with a Healing Potion. The bears close the gap behind you.', { rewardItem: 'healing-potion', check: { stat: 'dex', difficulty: 13, label: 'Climb to the top shelf' } })],
  }),
  place('big-top', [5, 3], 'The Big Top', 'One night only', 'danger', {
    boss: 'hood',
    description: 'Sawdust, a single spotlight, and a crowd you can hear but not see. A drumroll starts. Something enormous and white waddles into the light and lowers its neck.',
    pois: [poi('ringmasters-trunk', 'The Ringmaster’s Trunk', '🎪', 'Whips, whistles, and one Healing Potion marked FOR THE ANIMALS.', { rewardItem: 'healing-potion' })],
    mobs: [mob('honkus-maximus', 'Honkus Maximus', 56, 13, '1d8+4', 'Colosseum Honk', 150, { boss: true, size: 'large', look: { body: 'flyer', fur: '#f4efe6', extras: ['crown'] }, description: 'A goose the size of a van.' })],
  }),
  place('performers-ramp', [5, 2], 'The Performers’ Ramp', 'Stairwell · Exit through the goose', 'stairwell', {
    saferoom: true, stairs: true,
    description: 'Behind the ring a sawdust ramp winds down past posters of acts that never came back up. The last one is blank, and roughly your height. This counts: reach any stairwell before the collapse and you live.',
    pois: [poi('ramp-gate', 'Descent Gate', '⬇️', 'Your crawler is logged as safe here. Thank you for visiting the Midway. Please take your feathers with you.')],
  }),
];

// ==================================================================== The Spin Cycle
const SPIN_CYCLE = [
  place('coin-laundry', [1, 0], 'The Coin Laundry', 'Exact change only', 'corridor', {
    description: 'Yellow tiles, a dead vending machine, and a bench worn into the shape of waiting. Water is running somewhere, and it’s getting closer.',
    pois: [poi('laundry-plan', 'Laminated Machine Plan', '🗺️', 'Every washer, dryer and drain is numbered. Number 40 has been crossed out so hard the pen went through.', { charts: true })],
  }),
  place('washer-wall', [1, 2, 2], 'The Washer Wall', 'Forty machines, all running', 'danger', {
    description: 'Forty round windows, forty loads turning. In most of them it’s laundry. The rats have built their nests in the ones that aren’t.',
    pois: [poi('washer-forty', 'Machine Number 40', '🌀', 'It stops as you touch it. Folded inside, clean and still warm: a Healing Potion.', { rewardItem: 'healing-potion', check: { stat: 'int', difficulty: 12, label: 'Work out the dial' } })],
    mobs: [
      mob('sock-rat-a', 'Sock-Nest Rat', 9, 12, '1d4+2', 'Static Bite', 13, { look: { body: 'beast', fur: '#8a7f92' } }),
      mob('sock-rat-b', 'Sock-Nest Rat', 9, 12, '1d4+2', 'Static Bite', 13, { look: { body: 'beast', fur: '#b08a6a' } }),
    ],
  }),
  place('folding-tables', [3, 0], 'The Folding Tables', 'No sitting', 'hub', {
    npcs: ['Dot, who folds'],
    description: 'Dot folds. She was folding when the ceiling came down and she’ll be folding when the next one does. Bring her something with a hole in it and she’ll have advice as well as thread.',
    pois: [poi('dots-basket', 'Dot’s Basket', '🧺', '“Don’t you go near the boiler,” says Dot, not looking up. “He irons things that are still being worn.”', { leadsTo: 'boiler-room', leadText: 'Dot says something in the boiler room irons people' })],
  }),
  place('sock-museum', [5, 0], 'Museum of Lost Socks', 'Admission: one sock', 'loot', {
    description: 'Every single sock the world ever lost, pinned under glass with a date and a name. Yours are here. All of them. You recognise the one with the ducks.',
    pois: [poi('ironing-exhibit', 'The Board Exhibit', '🧦', 'An ironing board with a strap on the back, dented by something with a lot of teeth. It makes a fine shield.', { rewardItem: 'ironing-shield', check: { stat: 'str', difficulty: 13, label: 'Lift the exhibit off the wall' } })],
  }),
  place('dryer-row', [5, 2], 'Dryer Row', 'Tumble, high heat', 'danger', {
    description: 'The air is hot and full of drifting grey fluff. It settles on the floor, then on itself, then stands up and takes a swing at you.',
    pois: [poi('lint-trap', 'The Great Lint Trap', '🧶', 'You drag out a grey felt the size of a horse. Behind it, a Mana Potion, perfectly preserved.', { rewardItem: 'mana-potion', check: { stat: 'str', difficulty: 12, label: 'Clear the lint trap' } })],
    mobs: [mob('lint-golem', 'Lint Golem', 18, 9, '1d6+2', 'Fluffy Haymaker', 28, { look: { body: 'ape', fur: '#a9a6b4', skin: '#8c8998', eyes: '#ff7a3c' } })],
  }),
  place('dry-cleaner', [1, 3], 'The Dry Cleaner’s', 'Safe room · Ready Thursday', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender'], theme: 'grand',
    description: 'Rows of plastic-wrapped coats turn slowly on a rail, and nothing with teeth can get past the counter bell. It’s always Wednesday here.',
    pois: [poi('coat-pockets', 'Unclaimed Coat Pockets', '🧥', 'Three buttons, a bus ticket, and a Healing Potion that somebody forgot they were saving.', { rewardItem: 'healing-potion' })],
  }),
  place('floor-drain', [4, 3], 'The Floor Drain', 'It all ends up here', 'danger', {
    description: 'The tiles slope down to a grate the size of a manhole. Hair, buttons and lost rings have knotted together around it into something that breathes.',
    pois: [poi('drain-grate', 'Under the Grate', '🕳️', 'You reach in up to the shoulder and come out with a Healing Potion and a wedding ring. You put the ring back.', { rewardItem: 'healing-potion', check: { stat: 'dex', difficulty: 13, label: 'Reach into the drain' } })],
    mobs: [mob('drain-clog', 'The Clog', 15, 11, '1d6+1', 'Hair-Knot Lash', 24, { look: { body: 'blob', skin: '#4a6f62', eyes: '#ffd23c' } })],
  }),
  place('boiler-room', [3, 3], 'The Boiler Room', 'Steam in every seam', 'danger', {
    boss: 'hood', theme: 'pipes',
    description: 'Pipes sweat and a pressure needle trembles in the red. A huge man in a perfectly pressed uniform turns around, an iron in each hand, and frowns at your creases.',
    pois: [poi('pressure-valve', 'Pressure Valve', '♨️', 'You bleed off the steam. A Mana Potion had been keeping the valve open.', { rewardItem: 'mana-potion' })],
    mobs: [mob('permanent-press', 'Old Permanent Press', 34, 10, '1d8+2', 'Steam Iron Slam', 100, { boss: true, size: 'large', look: { body: 'humanoid', skin: '#d99a86', cloth: '#4f7fc4', extras: ['shirt'] } })],
  }),
];

// ==================================================================== The Overgrowth
const OVERGROWTH = [
  place('potting-shed', [0, 2], 'The Potting Shed', 'Mind the rake', 'corridor', {
    description: 'Clay pots, twine, and a row of tools with one missing. The far wall has gone entirely to roots. They lean toward you when you talk.',
    pois: [poi('seed-chart', 'Planting Chart', '🗺️', 'A neat hand has drawn every bed and path. In the corner: DON’T FEED THE COMPOST. Underlined four times.', { charts: true })],
  }),
  place('seedling-nursery', [2, 2, 2], 'The Seedling Nursery', 'They grow up so fast', 'danger', {
    description: 'Warm lamps, long trays, and ten thousand tiny leaves all turned to face you. The sprinklers come on. Two of them have legs.',
    pois: [poi('grow-lamp', 'Grow-Lamp Rig', '💡', 'Clipped inside the hood, soaking up light: a Mana Potion.', { rewardItem: 'mana-potion', check: { stat: 'dex', difficulty: 13, label: 'Unclip the lamp without breaking it' } })],
    mobs: [
      mob('sprinkler-lizard-a', 'Sprinkler Lizard', 13, 12, '1d6+2', 'High-Pressure Spit', 22, { look: { body: 'beast', skin: '#3f8f3a', fur: '#3f8f3a' } }),
      mob('sprinkler-lizard-b', 'Sprinkler Lizard', 11, 12, '1d6+1', 'High-Pressure Spit', 20, { look: { body: 'beast', skin: '#1f8a8a', fur: '#1f8a8a' } }),
    ],
  }),
  place('garden-cafe', [2, 0], 'The Garden Café', 'Safe room · Scones', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender'], theme: 'grand',
    description: 'Wrought-iron chairs, a tea urn, and laminated menus. The vines have grown around the doorway in the shape of a polite but firm NO, and it isn’t aimed at you.',
    pois: [poi('cake-stand', 'Three-Tier Cake Stand', '🍰', 'Top tier: scone. Middle tier: scone. Bottom tier: Healing Potion, with jam.', { rewardItem: 'healing-potion' })],
  }),
  place('koi-pond', [4, 0], 'The Koi Pond', 'Please don’t feed them', 'danger', {
    description: 'Somebody fed them. The surface bulges, a head like a paving slab comes up between the lilies, and it looks at your ankles.',
    pois: [poi('wishing-coins', 'Wishing Coins', '💰', 'You wade in for the coins and find a Healing Potion somebody wished for and got.', { rewardItem: 'healing-potion', check: { stat: 'dex', difficulty: 13, label: 'Wade in quietly' } })],
    mobs: [mob('pond-turtle', 'Snapping Pond Turtle', 24, 11, '1d8+2', 'Slab-Jaw Snap', 36, { look: { body: 'beast', skin: '#5f7a4a', fur: '#5f7a4a' }, size: 'large' })],
  }),
  place('hedge-maze', [5, 2], 'The Hedge Maze', 'You have been left here before', 'danger', {
    description: 'The hedges are eight feet high and freshly clipped. By what, you find out: a boar made entirely of box hedge comes round the corner, trimming as it runs.',
    pois: [poi('gardeners-hook', 'Forgotten Tool Hook', '🔧', 'A long hedge-trimming machete, still sharp. This is the tool that was missing from the shed.', { rewardItem: 'hedge-machete', check: { skill: 'Perception', stat: 'int', difficulty: 14, label: 'Find the centre of the maze' } })],
    mobs: [mob('hedge-boar', 'Topiary Boar', 22, 11, '1d8+2', 'Clipped Tusks', 34, { look: { body: 'beast', fur: '#3f8f3a', skin: '#2c6a34' } })],
  }),
  place('apiary', [0, 0], 'The Apiary', 'They know your name', 'hub', {
    npcs: ['Hollis, who speaks for the bees'],
    description: 'Hollis speaks for the bees, or the other way round. The hives have been on this floor longer than the System has, and they’ve watched every way in and out.',
    pois: [poi('hive-gossip', 'The Oldest Hive', '🐝', 'The bees draw it for you in the air: a heap, a hole beneath it, and something down there that used to be a gardener.', { leadsTo: 'root-cellar', leadText: 'The bees say something lives under the compost' })],
  }),
  place('compost-heap', [3, 3], 'The Compost Heap', 'It’s warm. Why is it warm?', 'danger', {
    description: 'A steaming hill of peelings, petals and at least one bicycle. It shifts. Shiny black shapes the size of dogs are turning it over from inside.',
    pois: [poi('heap-core', 'The Warm Middle', '♻️', 'It turns out potions compost very slowly. This one is a Mana Potion, slightly fizzy.', { rewardItem: 'mana-potion', check: { stat: 'str', difficulty: 13, label: 'Dig to the middle' } })],
    mobs: [mob('compost-beetle', 'Compost Beetle', 18, 13, '1d6+3', 'Mandible Snip', 30, { look: { body: 'beast', fur: '#26222b', skin: '#26222b' } })],
  }),
  place('root-cellar', [5, 3], 'The Root Cellar', 'It heard you coming', 'danger', {
    boss: 'hood', theme: 'den',
    description: 'Steps lead down into black earth that rises and falls like a chest. There’s a straw hat on top of it. The hat tilts up, and the whole cellar starts to stand.',
    pois: [poi('preserve-jars', 'Shelf of Preserves', '🍯', 'Pickles, pickles, something with a face, and a Healing Potion.', { rewardItem: 'healing-potion' })],
    mobs: [mob('old-mulch', 'Old Mulch', 46, 10, '1d8+3', 'Rotting Embrace', 125, { boss: true, size: 'large', look: { body: 'blob', skin: '#6a4a2a', eyes: '#8dff3c', extras: ['hat'] } })],
  }),
];

// ==================================================================== Curtain Call
const CURTAIN_CALL = [
  place('stage-door', [0, 2], 'The Stage Door', 'Authorised cast only', 'corridor', {
    description: 'A single bulb, a cork board, and a smell of dust and greasepaint. Tonight’s call sheet has your name on it, spelled correctly, which is worse.',
    pois: [poi('call-board', 'The Call Board', '🗺️', 'A plan of the whole theatre, front to back. Under YOUR ROLE it just says: “dies, act two?”', { charts: true })],
  }),
  place('grand-foyer', [1, 0], 'The Grand Foyer', 'Doors close at eight sharp', 'danger', {
    description: 'Red carpet, gold plaster, and a staircase that goes up to nothing. The usher unhooks a velvet rope, wraps it twice around one fist, and asks for your ticket.',
    pois: [poi('chandelier', 'Fallen Chandelier', '✨', 'Among the crystal drops there’s one that sloshes: a Mana Potion.', { rewardItem: 'mana-potion', check: { skill: 'Perception', stat: 'int', difficulty: 14, label: 'Sort through the crystal' } })],
    mobs: [mob('velvet-usher', 'Velvet-Rope Usher', 26, 12, '1d8+3', 'Brass Torch Club', 40, { look: { body: 'humanoid', skin: '#b98a72', cloth: '#a01c2c', extras: ['hat', 'medals'] } })],
  }),
  place('box-office', [3, 0], 'The Box Office', 'House full', 'hub', {
    npcs: ['Winifred, sole surviving stagehand'],
    description: 'Winifred has worked every show in the building and survived all of them. She knows where every trapdoor goes, and she’ll tell you, for a story she hasn’t heard.',
    pois: [poi('seating-plan', 'The Seating Plan', '💺', '“There’s a way down under the stage,” says Winifred. “Trouble is who’s sitting in front of it. He’s given everything one star.”', { leadsTo: 'centre-stage', leadText: 'Winifred says there’s a stairwell past the stage, and a critic in the way' })],
  }),
  place('the-stalls', [2, 2, 2], 'The Stalls', 'Please unwrap your sweets now', 'danger', {
    description: 'Rows of red seats face a curtain that keeps twitching. Two of the audience stand up and start your lines before you can. They’ve waited years for you to miss a cue.',
    pois: [poi('row-m', 'Under Row M', '🎭', 'Gum, a glove, opera glasses, and a Healing Potion that’s seen every show since the opening.', { rewardItem: 'healing-potion', check: { stat: 'dex', difficulty: 13, label: 'Crawl along row M' } })],
    mobs: [
      mob('understudy-a', 'Bitter Understudy', 18, 13, '1d6+3', 'Prop Sword', 30, { look: { body: 'humanoid', skin: '#dcae8c', cloth: '#7b3fb0' } }),
      mob('understudy-b', 'Bitter Understudy', 16, 13, '1d6+2', 'Prop Dagger', 28, { look: { body: 'humanoid', skin: '#8d6a52', cloth: '#1f8a8a' } }),
    ],
  }),
  place('green-room', [2, 3], 'The Green Room', 'Safe room · It’s beige', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender'], theme: 'grand',
    description: 'A sagging sofa, a mirror ringed with bulbs, and a fruit basket addressed to somebody more famous. Nothing gets past the door until you’re called.',
    pois: [poi('fruit-basket', 'Someone Else’s Fruit Basket', '🧺', 'Grapes, a pear, a Healing Potion, and a card: BREAK A LEG. You choose to read it kindly.', { rewardItem: 'healing-potion' })],
  }),
  place('prop-store', [5, 0], 'The Prop Store', 'Everything is fake but one thing', 'loot', {
    description: 'Rubber daggers, foam boulders, a papier-mâché horse. Somewhere in here is the real sword that caused the inquest.',
    pois: [poi('sword-rack', 'The Sword Rack', '⚔️', 'You bend them one by one until one refuses. It’s light, wickedly sharp, and has a small brown stain.', { rewardItem: 'stage-sword', check: { stat: 'int', difficulty: 15, label: 'Tell the real sword from the props' } })],
  }),
  place('the-wings', [5, 2], 'The Wings', 'Quiet backstage', 'danger', {
    description: 'Ropes, sandbags, and painted skies stacked ten deep. Up in the fly loft something with too many legs is lowering itself on a backcloth thread, counting you in.',
    pois: [poi('costume-rail', 'Costume Rail', '🧣', 'You take a cape cut from the old house curtain. It moves half a second before you do.', { rewardItem: 'velvet-cape', check: { stat: 'dex', difficulty: 14, label: 'Slip along the costume rail' } })],
    mobs: [mob('backdrop-spider', 'Backdrop Spider', 24, 14, '1d8+2', 'Sandbag Drop', 42, { look: { body: 'beast', fur: '#5a3f6a', skin: '#5a3f6a' }, size: 'large' })],
  }),
  place('centre-stage', [4, 3], 'Centre Stage', 'He has already written the review', 'danger', {
    boss: 'hood',
    description: 'The spotlight finds you. One man sits in a wingback chair in the middle of the stage, legs crossed, uncapping a pen as long as a sword. “Predictable,” he says.',
    pois: [poi('critics-chair', 'The Wingback Chair', '🪑', 'Down the side of the cushion: a Mana Potion, half a biscuit, and a list of names with yours at the bottom.', { rewardItem: 'mana-potion' })],
    mobs: [mob('the-critic', 'The Critic', 56, 14, '1d8+4', 'Scathing Pen Spear', 150, { boss: true, size: 'large', look: { body: 'humanoid', skin: '#d8c4b4', cloth: '#26222b', extras: ['visor', 'medals'] } })],
  }),
  place('trapdoor-stairs', [3, 3], 'The Trapdoor Stairs', 'Stairwell · Exit, pursued', 'stairwell', {
    saferoom: true, stairs: true,
    description: 'Under the stage a trapdoor opens on a spiral stair, lit from below by countdown runes. This counts: reach any stairwell before the collapse and you live.',
    pois: [poi('trapdoor-gate', 'Descent Gate', '⬇️', 'Your crawler is logged as safe here. Take a bow.')],
  }),
];

// ==================================================================== The Management
const MANAGEMENT = [
  place('rent-day-plaza', [2, 1, 2, 2], 'Rent Day Plaza', 'The middle of everything', 'hub', {
    npcs: ['Crawlers from every neighborhood', 'A nervous notary'],
    description: 'All the streets on the floor end up in this square, under a clock with one hand. Crawlers trade gear on blankets and don’t look up at the lit windows on the top floor.',
    pois: [poi('floor-directory', 'The Great Directory', '🗺️', 'A brass map of the whole building, screwed to the wall. The squares in the middle are easy to read. The top floor just says NO.', { charts: true })],
  }),
  place('supers-flat', [0, 2], 'The Super’s Flat', 'Safe room · Knock loudly', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender', 'Gus, the building superintendent'], theme: 'grand',
    description: 'Gus has kept this building standing with tape and spite. The flat smells of soup. The door has eleven locks, and he does every one of them up behind you.',
    pois: [poi('gus-toolbox', 'Gus’s Toolbox', '🧰', '“Top floor? Once you’re in there the door locks,” says Gus. “Nobody’s come back down to complain about it.” He presses a Healing Potion on you.', { rewardItem: 'healing-potion', leadsTo: 'penthouse', leadText: 'Gus says the penthouse door locks behind you' })],
  }),
  place('mail-room', [5, 2], 'The Mail Room', 'Final notice', 'danger', {
    description: 'Pigeonholes climb out of sight, every one stuffed with red envelopes. The collectors look up from their ledgers, find your name, and frown at the total.',
    pois: [poi('dead-letters', 'Dead Letter Bin', '📮', 'Ten thousand excuses, and one parcel nobody signed for: a Mana Potion.', { rewardItem: 'mana-potion', check: { stat: 'int', difficulty: 14, label: 'Sort the dead letters' } })],
    mobs: [
      mob('rent-collector-a', 'Rent Collector', 20, 13, '1d6+3', 'Ledger Slam', 32, { look: { body: 'humanoid', skin: '#c9b0a0', cloth: '#6b2a34', extras: ['hat'] } }),
      mob('rent-collector-b', 'Rent Collector', 20, 13, '1d6+3', 'Rubber-Stamp Hammer', 32, { look: { body: 'humanoid', skin: '#9a7a66', cloth: '#2f3a5b', extras: ['visor'] } }),
    ],
  }),
  place('penthouse', [5, 3], 'The Penthouse', 'No way out once you’re in', 'danger', {
    boss: 'floor', sealed: true, theme: 'grand',
    description: 'Marble, chandeliers, and a window onto every neighborhood at once. The door locks itself behind you. The Landlord puts down his glass, stands up, and goes on standing up.',
    pois: [poi('landlords-safe', 'The Landlord’s Safe', '🔐', 'Every deposit nobody ever got back. Right at the front, a ring with one key on it that fits everything.', { rewardItem: 'landlord-ring' })],
    mobs: [mob('the-landlord', 'The Landlord', 84, 14, '1d10+4', 'Eviction Notice', 300, { boss: true, size: 'large', look: { body: 'humanoid', skin: '#c8a48c', cloth: '#5a2a6a', wears: [['Robe', '#6a2f86'], ['Boots', '#2b2a33']], extras: ['crown', 'medals'] } })],
  }),
];

// ==================================================================== The streets between
// `at` is on the whole floor's grid here. Something may be waiting in any of them: see roadEvent in map.js.
const STREETS = [
  street('drip-alley', [3, 4], 'Drip Alley', 1, 'v', 'Green lichen and a slow leak. Half the drips land on stone. The other half land on something softer.'),
  street('lint-lane', [1, 9], 'Lint Lane', 1, 'v', 'The brick gives way to yellow tile and the air turns warm and soapy. Grey fluff drifts along at ankle height.'),
  street('toll-road', [6, 6], 'The Toll Road', 2, 'h', 'A wide indoor street under strings of lichen lamps. There’s a toll booth. Nobody is in it. The barrier is chewed, but it knows who’s who.', { toll: 2 }),
  street('escalator-row', [6, 1], 'Escalator Row', 2, 'h', 'Six escalators side by side, all going down, wherever you’re trying to get to.'),
  street('skybridge', [13, 2], 'The Skybridge', 3, 'h', 'Glass on both sides and nothing underneath. Someone has breathed on the outside and drawn a smile.'),
  street('service-ramp', [17, 4], 'The Service Ramp', 3, 'v', 'Oil stains, a flickering arrow, and organ music coming up the ramp at slightly the wrong speed.'),
  street('popcorn-path', [15, 9], 'Popcorn Path', 3, 'v', 'It crunches. Most of it is popcorn. The fairground lights fade behind you and the footlights begin ahead.'),
  street('gravel-walk', [13, 12], 'The Gravel Walk', 3, 'h', 'White gravel between dead hedges, raked into perfect lines. Yours are the only footprints. There were others; they’ve been raked.'),
  street('gutter-street', [6, 12], 'Gutter Street', 2, 'h', 'Suds run down one side and roots creep up the other, and they’ve met in the middle and are not getting on.'),
  street('atrium-steps', [9, 4], 'The Atrium Steps', 3, 'v', 'Broad marble steps under a cracked glass dome. Every step has a name on it, and a sum of money.'),
  street('dead-letter-street', [9, 9], 'Dead Letter Street', 3, 'v', 'Red envelopes blow down this one like leaves. The letterboxes on both sides open and close as you go by.'),
  street('boardwalk', [13, 6], 'The Boardwalk', 3, 'h', 'Planks, sea air and gulls. There is no sea. You can’t find the gulls, either.'),
];

/**
 * tier: how dangerous it is, 1 to 5. at: where its block starts on the grid. theme: the scenery its fights
 * happen in (arena/scene.js). hue: its colour on the map.
 */
export const HOODS = [
  { id: 'arrivals', name: 'The Arrivals Quarter', icon: '🚪', tier: 1, hue: 152, at: [0, 5], places: ARRIVALS, blurb: 'Where everyone lands. Goblins, rats and pretzels.' },
  { id: 'cold-aisle', name: 'The Cold Aisle', icon: '🧊', tier: 2, hue: 198, theme: 'ice', at: [0, 0], places: COLD_AISLE, blurb: 'A supermarket that froze over with the shoppers inside.' },
  { id: 'spin-cycle', name: 'The Spin Cycle', icon: '🧺', tier: 2, hue: 224, theme: 'laundry', at: [0, 10], places: SPIN_CYCLE, blurb: 'A flooded laundromat with forty machines, all running.' },
  { id: 'overtime', name: 'Overtime', icon: '🗄️', tier: 3, hue: 262, theme: 'office', at: [7, 0], places: OVERTIME, blurb: 'An office where nobody was ever allowed to go home.' },
  { id: 'overgrowth', name: 'The Overgrowth', icon: '🌿', tier: 3, hue: 104, theme: 'garden', at: [7, 10], places: OVERGROWTH, blurb: 'A garden centre that has stopped needing gardeners.' },
  { id: 'last-stop', name: 'The Last Stop', icon: '🚉', tier: 4, hue: 212, theme: 'station', at: [14, 0], places: LAST_STOP, blurb: 'A station where the next train is always two minutes away.' },
  { id: 'midway', name: 'The Midway', icon: '🎪', tier: 4, hue: 338, theme: 'fair', at: [14, 5], places: MIDWAY, blurb: 'A funfair with rigged games and geese for prizes.' },
  { id: 'curtain-call', name: 'Curtain Call', icon: '🎭', tier: 4, hue: 6, theme: 'stage', at: [14, 10], places: CURTAIN_CALL, blurb: 'A theatre where the understudies have waited long enough.' },
  { id: 'management', name: 'The Management', icon: '🏛️', tier: 5, hue: 44, theme: 'grand', at: [7, 5], places: MANAGEMENT, blurb: 'The middle of the floor. The rent is due.' },
];
export { STREETS };

/** Every way through on the floor, once each. Third value: which way a bent one goes first. */
export const LINKS = [
  ['staircase', 'hallway'], ['hallway', 'tutorial-guild'], ['hallway', 'bookstore'], ['hallway', 'food-stall'],
  ['tutorial-guild', 'bounty-alcove'], ['tutorial-guild', 'maintenance'], ['bookstore', 'saferoom-14'], ['bookstore', 'baboon-den'],
  ['food-stall', 'baboon-den', 'h'], ['bounty-alcove', 'saferoom-14'], ['maintenance', 'saferoom-14'], ['maintenance', 'floor1-stairs', 'h'],
  ['baboon-den', 'saferoom-14', 'v'], ['baboon-den', 'floor1-stairs', 'h'], ['food-stall', 'grease-trap'],
  // The Cold Aisle
  ['cart-corral', 'express-lane'], ['cart-corral', 'pharmacy-counter'], ['express-lane', 'staff-break-room'], ['express-lane', 'free-samples', 'h'],
  ['express-lane', 'aisle-nine'], ['aisle-nine', 'free-samples', 'h'], ['aisle-nine', 'dairy-wall'], ['dairy-wall', 'staff-break-room'], ['dairy-wall', 'night-freezer', 'h'],
  // Overtime
  ['revolving-lobby', 'cubicle-farm'], ['revolving-lobby', 'wellness-room'], ['cubicle-farm', 'copy-room'], ['cubicle-farm', 'visitors-desk'], ['cubicle-farm', 'smoking-balcony', 'h'],
  ['copy-room', 'endless-meeting'], ['endless-meeting', 'supply-closet'], ['smoking-balcony', 'corner-office', 'v'], ['corner-office', 'fire-stairs'],
  // The Last Stop
  ['turnstiles', 'platform-zero'], ['turnstiles', 'newsstand'], ['newsstand', 'ticket-office'], ['ticket-office', 'platform-zero'], ['platform-zero', 'lost-property'],
  ['platform-zero', 'tunnel-mouth'], ['platform-zero', 'signal-box', 'h'], ['tunnel-mouth', 'quiet-car'],
  // The Midway
  ['midway-gate', 'rigged-row'], ['midway-gate', 'first-aid-tent'], ['rigged-row', 'mirror-house'], ['rigged-row', 'carousel'], ['rigged-row', 'fried-everything'],
  ['carousel', 'love-tunnel'], ['first-aid-tent', 'prize-depot'], ['prize-depot', 'fried-everything'], ['fried-everything', 'big-top'], ['big-top', 'performers-ramp'],
  // The Spin Cycle
  ['coin-laundry', 'washer-wall'], ['coin-laundry', 'folding-tables'], ['folding-tables', 'sock-museum'], ['sock-museum', 'dryer-row'], ['washer-wall', 'dryer-row'],
  ['washer-wall', 'dry-cleaner'], ['dryer-row', 'floor-drain', 'v'], ['floor-drain', 'boiler-room'],
  // The Overgrowth
  ['potting-shed', 'seedling-nursery'], ['potting-shed', 'apiary'], ['apiary', 'garden-cafe'], ['garden-cafe', 'seedling-nursery'], ['garden-cafe', 'koi-pond'],
  ['koi-pond', 'hedge-maze', 'h'], ['seedling-nursery', 'hedge-maze'], ['seedling-nursery', 'compost-heap'], ['compost-heap', 'root-cellar'],
  // Curtain Call
  ['stage-door', 'the-stalls'], ['stage-door', 'grand-foyer', 'v'], ['grand-foyer', 'box-office'], ['box-office', 'the-stalls'], ['box-office', 'prop-store'],
  ['the-stalls', 'green-room'], ['the-stalls', 'the-wings'], ['prop-store', 'the-wings'], ['the-wings', 'centre-stage', 'v'], ['centre-stage', 'trapdoor-stairs'],
  // The Management
  ['rent-day-plaza', 'supers-flat'], ['rent-day-plaza', 'mail-room'], ['mail-room', 'penthouse'],
  // The streets between
  ['maintenance', 'drip-alley'], ['drip-alley', 'cart-corral'], ['food-stall', 'lint-lane'], ['lint-lane', 'coin-laundry'], ['floor1-stairs', 'toll-road'], ['toll-road', 'rent-day-plaza'],
  ['free-samples', 'escalator-row'], ['escalator-row', 'revolving-lobby'], ['smoking-balcony', 'skybridge'], ['skybridge', 'turnstiles'], ['tunnel-mouth', 'service-ramp'], ['service-ramp', 'mirror-house'],
  ['prize-depot', 'popcorn-path'], ['popcorn-path', 'grand-foyer'], ['hedge-maze', 'gravel-walk'], ['gravel-walk', 'stage-door'], ['dryer-row', 'gutter-street'], ['gutter-street', 'potting-shed'],
  ['visitors-desk', 'atrium-steps'], ['atrium-steps', 'rent-day-plaza'], ['garden-cafe', 'dead-letter-street'], ['dead-letter-street', 'rent-day-plaza'], ['rent-day-plaza', 'boardwalk'], ['boardwalk', 'midway-gate'],
];

/** What can step out at you in a street, by the street's tier. */
export const WANDERERS = {
  1: [
    mob('lost-goblin', 'Lost Goblin', 8, 11, '1d4+1', 'Bent Fork', 12, { look: { body: 'goblin' } }),
    mob('street-rat', 'Big Street Rat', 9, 11, '1d4+1', 'Gnawing Bite', 12, { look: { body: 'beast', fur: '#6e5238' } }),
  ],
  2: [
    mob('goblin-tollkeeper', 'Goblin Tollkeeper', 14, 12, '1d6+1', 'Barrier Pole Club', 22, { look: { body: 'goblin', extras: ['hat'] } }),
    mob('runaway-mop', 'Mop-Headed Prowler', 15, 11, '1d6+1', 'Wet Slap', 22, { look: { body: 'ape', fur: '#9aa4ae', skin: '#b9bec7' } }),
    mob('alley-ooze', 'Alley Ooze', 16, 9, '1d6+2', 'Corrosive Hug', 24, { look: { body: 'blob', skin: '#4aa86a' } }),
  ],
  3: [
    mob('door-to-door', 'Door-to-Door Ghoul', 20, 12, '1d6+3', 'Sample Case Swing', 32, { look: { body: 'humanoid', skin: '#a9b89a', cloth: '#7a5233', extras: ['hat'] } }),
    mob('street-lynx', 'Lichen Lynx Cat', 20, 14, '1d8+1', 'Pouncing Claw', 34, { look: { body: 'beast', fur: '#4f9f6a' } }),
    mob('dome-bat', 'Dome Bat', 18, 14, '1d6+3', 'Swooping Bite', 32, { look: { body: 'flyer', fur: '#3b3046' } }),
  ],
};
