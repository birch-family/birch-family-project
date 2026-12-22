// Floor Three itself: an old city under a painted sky, in nine neighborhoods about who people decide to be.
// It has day and night (skyAt in map.js), and after dark the streets are worse and pay better.
// Data only, in the same form as floor1.js (which explains the grid). See FLOORS.md for what the floor is for.

const poi = (id, label, icon, text, more = {}) => ({ id, label, icon, check: null, text, ...more });
const mob = (id, name, hp, evade, damage, attackName, xp, more = {}) => ({ id, name, hp, maxHp: hp, evade, damage, attackName, xp, ...more });
const place = (id, at, title, subtitle, kind, more = {}) => ({ id, at, title, subtitle, kind, saferoom: false, pois: [], mobs: [], ...more });
const street = (id, at, title, tier, run, description) => ({ id, at, title, subtitle: 'Cobbled street', kind: 'street', tier, run, saferoom: false, description, pois: [], mobs: [] });

// ==================================================================== The Registry
const REGISTRY = [
  place('sky-door', [5, 1], 'The Door in the Sky', 'Where Floor Three lets you in', 'entry', {
    description: 'You step off the last stair and onto a balcony, and there’s a sky. It’s painted, and one of the clouds has a fire exit in it, but it’s a sky. Under it lies a whole ruined city: rooftops, a clock, a wall of lanterns. A sign points one way: IDENTITIES.',
    pois: [poi('sky-telescope', 'The Penny Telescope', '🔭', 'Nine neighborhoods, and lamps being lit in the middle one. While you watch, the painted sun slides down a rail and a painted moon comes up. Doors start to close. All of them, quite quickly.')],
  }),
  place('registry-hall', [3, 1, 2], 'The Hall of Identities', 'Safe room · Become somebody', 'guild', {
    saferoom: true, npcs: ['Bopca Bartender', 'Registrar Quill, who has a form for you'], theme: 'grand',
    description: 'Marble, brass lamps, and forty windows with one clerk. Registrar Quill looks at you over two pairs of glasses. “Down here you may be whatever you like,” Quill says, “provided it’s on the list.”',
    pois: [poi('city-plan', 'The Registry’s Plan', '🗺️', 'Every desk, shelf and paper cut in the building. Somebody has written DON’T ANNOY THE CLERK next to one door, and somebody else has written TOO LATE.', { charts: true })],
  }),
  place('take-a-number', [3, 3], 'Take a Number', 'Now serving: 3', 'danger', {
    description: 'A ticket machine, a rope maze and a great many skeletons, all still holding their place. You take a number. It’s 40,112. Two of the people ahead of you notice your ticket is newer than theirs.',
    pois: [poi('number-machine', 'The Ticket Machine', '🎟️', 'You hold the button down until it gives up. The last thing out is a Healing Potion with a number on it.', { check: { stat: 'dex', difficulty: 13, label: 'Trick the ticket machine' }, rewardItem: 'healing-potion' })],
    mobs: [
      mob('queue-jumper-a', 'Queue Jumper', 30, 13, '1d8+4', 'Elbow Slam', 46, { look: { body: 'humanoid', skin: '#c99a80', cloth: '#7a5233' } }),
      mob('queue-jumper-b', 'Other Queue Jumper', 30, 13, '1d8+4', 'Umbrella Spear', 46, { look: { body: 'humanoid', skin: '#8d6a52', cloth: '#26222b', extras: ['hat'] } }),
    ],
  }),
  place('photo-corner', [5, 3], 'The Photo Corner', 'Do not smile', 'loot', {
    description: 'A stool, a curtain and a flash that goes off whenever you’re not ready. The wall is covered in passport photos. In every one of them the person is just about to say something.',
    pois: [poi('reject-tray', 'The Reject Tray', '📸', 'Under nine hundred pictures of people blinking is a hat with a lamp on it, left by somebody who came to be a lamplighter.', { check: { skill: 'Perception', stat: 'int', difficulty: 13, label: 'Sort the reject tray' }, rewardItem: 'lamplighters-hat' })],
  }),
  place('lost-identities', [1, 3], 'Lost Identities', 'Is this you?', 'loot', {
    description: 'Shelf after shelf of small boxes, each with a name on the front and a faint humming inside. A few of them go quiet as you walk by.',
    pois: [poi('box-of-somebody', 'A Box With No Name', '📦', 'Inside is a warm feeling, half a joke, and a Mana Potion. You keep the potion and put the joke back for whoever it belongs to.', { check: { stat: 'cha', difficulty: 13, label: 'Coax the box open' }, rewardItem: 'mana-potion' })],
  }),
  place('form-storage', [1, 1], 'Form Storage', 'Form 27B is in a different building', 'danger', {
    theme: 'books',
    description: 'Paper to the ceiling, and a sound like somebody riffling a deck of cards. The forms fold themselves up as you come in. They fold themselves into wasps.',
    pois: [poi('carbon-copy', 'The Third Carbon Copy', '📑', 'Nobody has ever needed the third copy. That’s why somebody hid a Healing Potion in it.', { check: { stat: 'int', difficulty: 13, label: 'Find the right form' }, rewardItem: 'healing-potion' })],
    mobs: [
      mob('paper-wasp-a', 'Paper Wasp', 25, 15, '1d6+5', 'Paper Cut', 42, { look: { body: 'flyer', fur: '#f4efe6' } }),
      mob('paper-wasp-b', 'Paper Wasp, in Triplicate', 28, 14, '1d6+5', 'Paper Cut', 44, { look: { body: 'flyer', fur: '#f2c0d0' } }),
    ],
  }),
  place('stamp-room', [1, 0], 'The Stamp Room', 'Denied', 'danger', {
    boss: 'hood',
    description: 'One desk, one lamp, and one rubber stamp the size of a headstone. The Senior Clerk hasn’t looked up in thirty years. The Senior Clerk looks up.',
    pois: [poi('stamp-drawer', 'The Approved Drawer', '🗃️', 'It’s stuck, because it has never been opened. A Healing Potion has been approved in there since the city was built.', { rewardItem: 'healing-potion' })],
    mobs: [mob('senior-clerk', 'The Senior Clerk', 98, 13, '1d10+6', 'Rubber-Stamp Hammer', 230, { boss: true, size: 'large', look: { body: 'humanoid', skin: '#c4b8a8', cloth: '#3f4a3a', extras: ['visor', 'shirt'] } })],
  }),
];

// ==================================================================== Lantern Town
const LANTERN_TOWN = [
  place('lantern-gate', [5, 1], 'The Lantern Gate', 'Closed at dusk, mostly', 'corridor', {
    description: 'A wall patched with doors, cart wheels and one piano, and a gate in the middle with a lamp for everyone who lives here. A child on a ladder is lighting them, and counts you, and lights another.',
    pois: [poi('town-map', 'The Painted Town Map', '🗺️', 'Painted by somebody who loves the place and can’t draw horses. Every house has its family’s name on it. The well has been scratched out.', { charts: true })],
  }),
  place('lantern-square', [2, 1, 2], 'Lantern Square', 'People live here', 'hub', {
    npcs: ['Aunt Marigold, who runs the town and denies it', 'Children, selling lamp oil'],
    description: 'Washing lines, a fiddle, soup. After two floors of things that want to eat you, forty ordinary people look up and somebody moves over on the bench. It’s harder to walk into than a boss room.',
    pois: [poi('notice-post', 'The Notice Post', '📌', 'LOST: one cat, answers to “Your Worship”. WANTED: anybody brave. The second one is underlined, and under that somebody has added “or anybody cheap”.')],
  }),
  place('crooked-lantern', [2, 3], 'The Crooked Lantern', 'Safe room · Beds, mostly level', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender', 'Fitch, who is always wiping that same glass'], theme: 'kitchen',
    description: 'An inn that leans so far it’s holding up the shop next door. The fire is real, the pie is probably real, and nobody asks what you did to get here.',
    pois: [poi('house-pie', 'The House Pie', '🥧', '“It’s mostly a Healing Potion,” says Fitch. “With pastry.”', { rewardItem: 'healing-potion' })],
  }),
  place('watch-house', [5, 3], 'The Watch House', 'Keep your voice down', 'hub', {
    npcs: ['Captain Halloran of the Night Watch', 'Two guards who are always listening'],
    description: 'Halberds in a rack and a kettle on a brazier. The Watch are nine feet tall, made of old bells, and all think with the same mind. Captain Halloran is their one human, and does the talking.',
    pois: [poi('watch-log', 'The Watch Log', '📖', '“Dusk: gates shut. Dusk and a bit: the well started singing again. We do not look into the well.”', { leadsTo: 'the-old-well', leadText: 'The Watch log says the old well sings at night' })],
  }),
  place('mend-and-make', [0, 1], 'Mend & Make Do', 'We fix it or we keep it', 'loot', {
    npcs: ['Old Bettany, cobbler and part-time blacksmith'],
    description: 'A workbench with a boot on it, a sword on it, and a boot with a sword in it. Old Bettany says they were both orders.',
    pois: [poi('uncollected-shelf', 'The Uncollected Shelf', '👢', '“They’ll not be back for them,” says Bettany, about the softest pair of boots you’ve ever held. “They were climbing at the time.”', { check: { stat: 'cha', difficulty: 14, label: 'Talk Bettany round' }, rewardItem: 'cat-burglar-boots' })],
  }),
  place('second-chances', [3, 0], 'The House of Second Chances', 'All are welcome, once', 'danger', {
    theme: 'oldtown',
    description: 'A chapel with its roof off and candles in every window. The people kneeling at the front turn round together. They’ve had their second chance. They’d like yours as well.',
    pois: [poi('candle-box', 'The Candle Box', '🕯️', 'You light one for everybody who didn’t get this far. There’s a Mana Potion at the bottom of the box, and it feels like a thank-you.', { check: { stat: 'con', difficulty: 13, label: 'Hold the match till it burns down' }, rewardItem: 'mana-potion' })],
    mobs: [
      mob('hollow-pilgrim-a', 'Hollow Pilgrim', 34, 13, '1d8+5', 'Candlestick Mace', 52, { look: { body: 'humanoid', skin: '#a9a0a8', cloth: '#4a3a5a', extras: ['hat'] } }),
      mob('hollow-pilgrim-b', 'Hollow Pilgrim', 32, 13, '1d8+5', 'Bell Rope Lash', 50, { look: { body: 'humanoid', skin: '#a9a0a8', cloth: '#5a3a4a' } }),
    ],
  }),
  place('the-old-well', [0, 3], 'The Old Well', 'It knows some songs', 'danger', {
    boss: 'hood', theme: 'den',
    description: 'A ring of mossy stones behind the last house. The rope goes down, and something down there is humming, and it’s a tune your grandmother knew. A wet hand as wide as a door comes over the edge.',
    pois: [poi('wish-bucket', 'The Bucket', '💧', 'Four hundred coins, all wished on by people who didn’t mean this. And a Healing Potion, on somebody’s behalf.', { rewardItem: 'healing-potion' })],
    mobs: [mob('well-mother', 'Mother-of-the-Well', 115, 12, '1d10+7', 'Drowning Lullaby', 250, { boss: true, size: 'large', look: { body: 'blob', skin: '#3a7a78', eyes: '#c4fff0', extras: ['crown'] } })],
  }),
];

// ==================================================================== The Fitting Rooms
const FITTING_ROOMS = [
  place('front-window', [3, 0], 'The Front Window', 'Everything must go', 'corridor', {
    description: 'You climb in through a shop window, past a picnic of plaster people. Six floors of clothes go up into the dark. A voice says, “Can I help you find yourself?”',
    pois: [poi('store-guide', 'The Store Guide', '🗺️', 'GROUND: WHO YOU WERE. FIRST: WHO YOU SAY YOU ARE. Every department is marked, and so is the window display on the third side of the building, in red, twice.', { charts: true })],
  }),
  place('returns-counter', [0, 0], 'The Returns Counter', 'With a receipt', 'hub', {
    npcs: ['Osgood, Returns and Regrets'],
    description: 'A queue of coats, with nobody in them, waiting to be taken back. Osgood is very understanding. Osgood has never once given a refund.',
    pois: [poi('regret-pile', 'The Regret Pile', '🧾', '“That one’s barely been worn,” says Osgood, of a wedding. “Oh, and don’t mind the Window Dresser. If you’re not standing on a plinth by closing, you’re fine.”', { leadsTo: 'window-display', leadText: 'Osgood warns you about the Window Dresser' })],
  }),
  place('alterations', [0, 2], 'Alterations', 'Safe room · While you wait', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender', 'Tilde, a tailor with too many pins'],
    description: 'A warm back room that smells of steam and chalk. Tilde walks round you once, humming, and takes a measurement you didn’t know people had.',
    pois: [poi('tildes-chalk', 'Tilde’s Pincushion', '📍', '“You’ve lost weight. Mostly blood,” says Tilde, and pins a Healing Potion to your collar.', { rewardItem: 'healing-potion' })],
  }),
  place('mannequin-hall', [2, 2, 2], 'Mannequin Hall', 'They only move when you blink', 'danger', {
    description: 'Two hundred plaster people in this season’s armor, all facing away from you. You blink. All facing you.',
    pois: [poi('window-stock', 'The Display Rail', '🧥', 'A breastplate in sample size. It fits perfectly, and won’t stop telling you so.', { check: { stat: 'str', difficulty: 14, label: 'Pull it off the rail' }, rewardItem: 'sample-breastplate' })],
    mobs: [
      mob('mannequin-a', 'Spring Collection Mannequin', 37, 13, '1d8+5', 'Detached Arm Club', 54, { look: { body: 'humanoid', skin: '#efe4d4', cloth: '#8dc4a0' } }),
      mob('mannequin-b', 'Autumn Collection Mannequin', 37, 13, '1d8+5', 'Detached Arm Club', 54, { look: { body: 'humanoid', skin: '#efe4d4', cloth: '#b8642e', extras: ['hat'] } }),
    ],
  }),
  place('changing-room-seven', [5, 2], 'Changing Room Seven', 'Occupied', 'danger', {
    description: 'Six empty cubicles, and one with two feet showing under the curtain. They’re your feet. They’re wearing your boots. The curtain twitches.',
    pois: [poi('left-hanger', 'The Last Hanger', '👔', 'A coat that’s a different coat every time you look away. It’s a good one every time.', { check: { stat: 'dex', difficulty: 15, label: 'Grab it between changes' }, rewardItem: 'quick-change-coat' })],
    mobs: [mob('wrong-you', 'The Wrong You', 52, 14, '1d8+8', 'Your Own Left Hook Punch', 66, { look: { body: 'humanoid', skin: '#bd9070', cloth: '#d8362c' } })],
  }),
  place('wig-department', [5, 0], 'The Wig Department', 'It’s looking at you', 'loot', {
    description: 'Ninety wooden heads in ninety styles. One of them is a cat. It has decided you’re not worth getting up for.',
    pois: [poi('thinking-stand', 'The Clever Shelf', '🎩', 'Hats, for people who’d like to look as if they’re thinking. One of them does it for you.', { check: { skill: 'Perception', stat: 'int', difficulty: 14, label: 'Find the one that hums' }, rewardItem: 'thinking-cap' })],
  }),
  place('window-display', [3, 3], 'The Window Display', 'Hold that pose', 'danger', {
    boss: 'hood', theme: 'stage',
    description: 'A plinth, a spotlight and a scene of ordinary life, with a gap in it exactly your shape. The Window Dresser has pins in their mouth and a crawler under each arm. “Nearly finished,” they say.',
    pois: [poi('empty-plinth', 'The Empty Plinth', '🗿', 'The card already has your name on it. Behind the card is a Mana Potion.', { rewardItem: 'mana-potion' })],
    mobs: [mob('window-dresser', 'The Window Dresser', 110, 14, '1d10+6', 'Great Shears', 245, { boss: true, size: 'large', look: { body: 'humanoid', skin: '#e4c0a8', cloth: '#26222b', extras: ['medals', 'hat'] } })],
  }),
];

// ==================================================================== Muscle Row
const MUSCLE_ROW = [
  place('weigh-in', [4, 3], 'The Weigh-In', 'Shoes off', 'corridor', {
    description: 'A brass scale as big as a cartwheel, and a man in a bow tie shouting numbers. He shouts yours. The crowd says “hmm”.',
    pois: [poi('training-plan', 'The Training Plan', '🗺️', 'MONDAY: legs. TUESDAY: other legs. There’s a floor plan on the back so that you can’t pretend to be lost.', { charts: true })],
  }),
  place('juice-bar', [2, 3], 'The Juice Bar', 'Safe room · It’s mostly kale', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender', 'Moss, a retired champion'], theme: 'kitchen',
    description: 'High stools, a blender, and a row of old belts on the wall. Moss won every one of them and will tell you about it if you sit down, and you’ve just sat down.',
    pois: [poi('green-one', 'The Green One', '🥤', '“Tastes like a hedge,” says Moss. “Works, though.” It’s a Healing Potion. It’s also a hedge.', { rewardItem: 'healing-potion' })],
  }),
  place('free-weights', [4, 1], 'Free Weights', 'They’re free. They left.', 'danger', {
    description: 'Racks with nothing on them, and a rolling noise. The dumbbells went feral years ago and move in herds. Two big fellows in vests are riding the herd.',
    pois: [poi('chalk-bucket', 'The Chalk Bucket', '🏋️', 'A weightlifter’s belt with a dent in the buckle the shape of a train.', { check: { stat: 'str', difficulty: 15, label: 'Lift what’s on top of it' }, rewardItem: 'weighted-belt' })],
    mobs: [
      mob('spotter-a', 'Unhelpful Spotter', 49, 13, '1d10+7', 'Dumbbell Mace', 64, { look: { body: 'ape', fur: '#6a4a3a', skin: '#d8a48a', extras: ['shirt'] } }),
      mob('spotter-b', 'Even Less Helpful Spotter', 49, 13, '1d10+7', 'Barbell Hammer', 64, { look: { body: 'ape', fur: '#3a3448', skin: '#b98a72', extras: ['shirt'] } }),
    ],
  }),
  place('spin-class', [2, 1], 'Spin Class, Hour Nine', 'You’ve got one more in you!', 'danger', {
    description: 'Thirty bicycles going nowhere at forty miles an hour. The instructor has a headset, a whistle and no idea how to stop. “I SEE SOMEBODY RESTING,” says the instructor.',
    pois: [poi('towel-basket', 'The Towel Basket', '🧺', 'Damp. Damp. Damp. Mana Potion.', { check: { stat: 'con', difficulty: 14, label: 'Reach into the towels' }, rewardItem: 'mana-potion' })],
    mobs: [mob('spin-instructor', 'The Spin Instructor', 62, 15, '1d10+7', 'Whistle Blast', 76, { look: { body: 'humanoid', skin: '#c98a6a', cloth: '#ff5a9a', extras: ['medals'] } })],
  }),
  place('climbing-wall', [2, 0], 'The Climbing Wall', 'It’s a wall. It’s climbing.', 'loot', {
    description: 'Colored holds go up into the dark. If you watch one for long enough, it shuffles a little to the left.',
    pois: [poi('top-bell', 'The Bell at the Top', '🔔', 'You ring it. A scarf that somebody tied there for luck comes away in your hand.', { check: { stat: 'dex', difficulty: 14, label: 'Climb to the bell' }, rewardItem: 'chimney-scarf' })],
  }),
  place('cold-plunge', [0, 1], 'The Cold Plunge', 'Good for you, allegedly', 'danger', {
    theme: 'ice',
    description: 'A tiled pool of black water with ice on it. People get in here to feel alive. Something in the deep end has got in here to feel people.',
    pois: [poi('pool-ladder', 'The Bottom Step', '🏊', 'You go in up to the neck and come out with a Healing Potion and a completely new vocabulary.', { check: { stat: 'con', difficulty: 14, label: 'Get in, slowly' }, rewardItem: 'healing-potion' })],
    mobs: [mob('plunge-eel', 'The Lifeguard’s Mistake', 57, 14, '1d10+7', 'Icy Coil', 70, { size: 'large', look: { body: 'beast', skin: '#4a7a9a', fur: '#4a7a9a' }, description: 'Some kind of enormous eel-snake.' })],
  }),
  place('locker-row', [0, 3], 'The Locker Row', 'Bring your own padlock', 'loot', {
    description: 'Benches, steam, and a smell with a history. A shield leans on the wall with a note: BACK IN A MINUTE. The note is older than you are.',
    pois: [poi('locker-of-theseus', 'Locker 200', '🚪', 'It’s the door of a locker. Every hinge, panel and bolt of it has been replaced, by the same careful person, and nobody’s sure whose it is now. Yours.', { check: { stat: 'str', difficulty: 14, label: 'Take the door off' }, rewardItem: 'theseus-shield' })],
  }),
  place('mirror-gym', [4, 0], 'The Mirror Gym', 'Your only competition', 'danger', {
    boss: 'hood',
    description: 'Mirrors on every side, and in all of them you look terrific. One of you has better posture. That one puts down the towel, steps out over the frame, and cracks your knuckles.',
    pois: [poi('trophy-shelf', 'The Trophy Shelf', '🏆', 'BEST IMPROVED. MOST PUNCTUAL. And a Healing Potion, for second place.', { rewardItem: 'healing-potion' })],
    mobs: [mob('personal-best', 'Your Personal Best', 140, 15, '1d10+9', 'Perfect Form Punch', 275, { boss: true, size: 'large', look: { body: 'humanoid', skin: '#c99a72', cloth: '#ffd23c', extras: ['crown', 'medals'] } })],
  }),
];

// ==================================================================== The Museum of Almost
const MUSEUM = [
  place('museum-steps', [3, 3], 'The Museum Steps', 'Admission: a small secret', 'corridor', {
    description: 'Stone lions on either side of the door, one asleep. Banners announce the exhibition: EVERYTHING YOU NEARLY WERE. You’re in it. There’s a whole wing.',
    pois: [poi('gallery-plan', 'The Gallery Plan', '🗺️', 'Rooms in the shape of a question mark. The dot of it is colored red, and labeled PLEASE DO NOT TAUNT.', { charts: true })],
  }),
  place('watchmans-nook', [0, 3], 'The Night Watchman’s Nook', 'Safe room · Tea’s on', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender', 'Abel, the night watchman'], theme: 'books',
    description: 'A cupboard with an armchair, a gas ring and eleven clocks. Abel has watched the museum every night for forty years and knows which exhibits walk about and which only want you to think they do.',
    pois: [poi('abels-flask', 'Abel’s Other Flask', '☕', '“That’s the tea. This is the *other* tea.” It’s a Healing Potion, with two sugars.', { rewardItem: 'healing-potion' })],
  }),
  place('hall-of-ancestors', [2, 1, 2], 'The Hall of Ancestors', 'They’re disappointed', 'danger', {
    description: 'Wax cave people round a plastic fire. As you go by, the talk stops. An old one with a club looks you up and down and says a word that hasn’t been said for forty thousand years. It means “that’s it?”',
    pois: [poi('first-tool', 'The First Tool', '🔨', 'A rock on a stick. All of history follows from it, including this. It’s still the best hammer you’ve ever held.', { check: { stat: 'str', difficulty: 15, label: 'Lift it off its stand' }, rewardItem: 'fossil-maul' })],
    mobs: [
      mob('ancestor-a', 'Disappointed Ancestor', 55, 13, '1d10+7', 'Stone Club', 68, { look: { body: 'humanoid', skin: '#a8785a', cloth: '#7a5a3a' } }),
      mob('ancestor-b', 'Even Older Ancestor', 49, 13, '1d10+7', 'Mammoth-Bone Club', 66, { look: { body: 'ape', fur: '#5a3a28', skin: '#a8785a' } }),
    ],
  }),
  place('insect-room', [5, 1], 'The Insect Room', 'Pinned, but not for long', 'danger', {
    description: 'Glass cases, floor to ceiling, and a small label under each: NAME, PLACE, DATE. The last case is empty. The pin is on the floor, bent.',
    pois: [poi('display-pin', 'The Bent Pin', '📌', 'It’s four feet long and very sharp. The students in the next street would call it a rapier.', { check: { stat: 'dex', difficulty: 15, label: 'Work it out of the floorboards' }, rewardItem: 'duelists-rapier' })],
    mobs: [mob('unpinned-beetle', 'The Unpinned Beetle', 65, 14, '1d10+8', 'Mandible Snip', 78, { size: 'large', look: { body: 'beast', fur: '#2a4a3a', skin: '#2a4a3a' } })],
  }),
  place('restoration-lab', [5, 0], 'The Restoration Lab', 'Wet paint', 'loot', {
    description: 'Half a painting on an easel, and half a restorer’s lunch. The woman in the portrait has turned to look at the sandwich.',
    pois: [poi('varnish-cabinet', 'The Varnish Cabinet', '🖌️', 'Turpentine, linseed, egg, and a Mana Potion labeled BLUE (EXPENSIVE).', { check: { stat: 'int', difficulty: 13, label: 'Read the faded labels' }, rewardItem: 'mana-potion' })],
  }),
  place('museum-shop', [5, 3], 'The Museum Shop', 'Exit through here', 'hub', {
    npcs: ['Lorna, who sells postcards of things that didn’t happen'],
    description: 'Postcards of the wedding you didn’t have, the band you didn’t join, and a very good one of you with a boat. Lorna says that one’s popular.',
    pois: [poi('postcard-rack', 'The Postcard Rack', '🖼️', '“If you’re headed for the college, the stairs are behind the Dean,” says Lorna. “They always are. That’s how you know somebody’s important.”', { leadsTo: 'deans-study', leadText: 'Lorna says there’s a way down behind the Dean' })],
  }),
  place('room-of-other-yous', [0, 1], 'The Room of Other Yous', 'Please don’t wave', 'loot', {
    description: 'Forty glass cases with forty of you in them. A baker. A pilot. One with an eyepatch, and no explanation. They’re all looking at your shoes.',
    pois: [poi('pilot-you', 'The One With the Eyepatch', '🦜', 'You press your hand to the glass, and so do they, and something passes across: a locket, and a wink.', { check: { stat: 'cha', difficulty: 15, label: 'Win yourself over' }, rewardItem: 'fortune-locket' })],
  }),
  place('missing-link-exhibit', [2, 0], 'The Missing Link', 'Please do not taunt', 'danger', {
    boss: 'hood', theme: 'den',
    description: 'A rope barrier, a painted jungle, and a chain on the floor with one link gone. The sign says WE’VE NEVER FOUND IT. Behind you, something very big and very hurt clears its throat.',
    pois: [poi('exhibit-label', 'The Exhibit Label', '🏷️', 'You turn it over and write HERE. ALL ALONG. It seems only polite. There was a Healing Potion holding it up.', { rewardItem: 'healing-potion' })],
    mobs: [mob('missing-link', 'The Missing Link', 151, 13, '1d12+9', 'Forty-Thousand-Year Slam', 285, { boss: true, size: 'large', look: { body: 'ape', fur: '#8a5a3a', skin: '#d8a07a' } })],
  }),
];

// ==================================================================== The Night Market
const NIGHT_MARKET = [
  place('market-arch', [5, 0], 'The Market Arch', 'No refunds, no names', 'corridor', {
    description: 'Paper lanterns, frying garlic, and a hundred people talking out of the sides of their mouths. In the daytime it’s a car park with a mood. After dark, it’s the best shopping in the city.',
    pois: [poi('stall-map', 'A Napkin Map', '🗺️', 'Every stall, with prices, and little skulls. The van at the back has five skulls and a heart.', { charts: true })],
  }),
  place('noodle-counter', [2, 0], 'The Noodle Counter', 'Safe room · Slurping is polite', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender', 'Uncle Jun, who sees who eats with who'], theme: 'kitchen',
    description: 'Nine stools under a strip of steam. Nobody starts anything here, because Uncle Jun remembers it, and Uncle Jun’s noodles are the only good ones in the dungeon.',
    pois: [poi('special-broth', 'The Special Broth', '🍜', 'It has been simmering since before the city had a name. Drink it slowly: it’s two Healing Potions and a family secret.', { rewardItem: 'second-wind-broth' })],
  }),
  place('fortune-tent', [0, 0], 'Madame Perhaps', 'Fortunes, approximately', 'hub', {
    npcs: ['Madame Perhaps, who is fairly sure'],
    description: 'Beads, smoke, and a crystal ball with a crack in it. “I see a journey,” says Madame Perhaps. “Or a journal. Do you know anybody called Jeremy?”',
    pois: [poi('cracked-ball', 'The Cracked Ball', '🔮', '“I see somebody who sells other people’s things to other people, from a van. I see you owing him money. Whichever comes first.”', { leadsTo: 'the-back-of-the-van', leadText: 'Madame Perhaps sees the Middleman, and his van' })],
  }),
  place('counterfeit-row', [0, 2], 'Counterfeit Row', 'Genuine imitations', 'danger', {
    description: 'Watches that tell somebody else’s time. Handbags with teeth painted on, and one that isn’t painted. The stallholders are all the same man, at slightly different prices.',
    pois: [poi('genuine-article', 'The Genuine Article', '🏹', 'Under a stack of fakes is the one real crossbow on the street. The man looks heartbroken. “It’s not even *wrong*,” he says.', { check: { stat: 'int', difficulty: 15, label: 'Spot the real one' }, rewardItem: 'chimney-crossbow' })],
    mobs: [
      mob('knockoff-a', 'Knock-Off Salesman', 52, 14, '1d10+7', 'Suitcase Swing', 68, { look: { body: 'humanoid', skin: '#c9a08a', cloth: '#5a4a3a', extras: ['hat'] } }),
      mob('knockoff-b', 'Knock-Off Salesmam', 47, 14, '1d10+7', 'Suitcase Swing', 64, { look: { body: 'humanoid', skin: '#c9a08a', cloth: '#5a4a3f', extras: ['hat'] } }),
    ],
  }),
  place('alley-of-offers', [2, 2], 'The Alley of Offers', 'Psst', 'danger', {
    description: '“Psst.” It’s a doorway. “Psst.” It’s a drain. “Psst,” says a raccoon in a waistcoat, opening one side of it to show you your own wallet.',
    pois: [poi('fence-crate', 'The Fence’s Crate', '📦', 'It fell off the back of something. So did you, in a way. You take the Healing Potion.', { check: { stat: 'dex', difficulty: 14, label: 'Lift the lid quietly' }, rewardItem: 'healing-potion' })],
    mobs: [
      mob('waistcoat-raccoon-a', 'Raccoon in a Waistcoat', 44, 16, '1d8+8', 'Hidden Dagger', 64, { look: { body: 'beast', fur: '#6d7078' } }),
      mob('waistcoat-raccoon-b', 'Raccoon’s Lawyer', 44, 15, '1d8+8', 'Briefcase Swing', 64, { look: { body: 'beast', fur: '#4d4a52' } }),
    ],
  }),
  place('lantern-stalls', [4, 2, 2], 'The Lantern Stalls', 'Touch it, you bought it', 'danger', {
    description: 'Two rows of stalls under strings of light, selling things in jars. The jars are sold separately. A very large customer has touched something, and is now being asked to pay for it, and has decided you did it.',
    pois: [poi('jar-of-tuesday', 'A Jar of Tuesday', '🏺', 'You open it. It’s a quiet morning, with toast. You feel better for hours, and there’s a Mana Potion at the bottom.', { check: { stat: 'cha', difficulty: 14, label: 'Haggle for the jar' }, rewardItem: 'mana-potion' })],
    mobs: [mob('large-customer', 'A Very Large Customer', 73, 12, '1d12+7', 'Unpaid-For Vase Club', 82, { size: 'large', look: { body: 'ape', fur: '#4a6a7a', skin: '#a8c4c8' } })],
  }),
  place('the-pawnshop', [2, 3], 'The Three Brass Moons', 'Pawnshop · Cheaper after dark', 'hub', {
    npcs: ['Vesper, who never asks'],
    description: 'A bell, a cage and a ledger. Everything on the shelves belonged to somebody who was sure they’d be back. Vesper drops the prices when the sun goes down, “for atmosphere”.',
    pois: [poi('pawn-ledger', 'The Ledger', '📒', 'One wedding ring. One other wedding ring. One left leg (wooden). One soul, slightly used, *redeemed*. You feel a bit better about the place.')],
  }),
  place('the-back-of-the-van', [4, 3], 'The Back of the Van', 'Everything has a price', 'danger', {
    boss: 'hood',
    description: 'A van with its doors open and far more room inside than a van has. The Middleman sits on a pile of other people’s things with a calculator. “You’re worth more in parts,” he says, kindly, and shows you the sum.',
    pois: [poi('van-glovebox', 'The Glove Compartment', '🧤', 'Gloves! Nobody has ever found gloves in one before. They belonged to a champion.', { rewardItem: 'championship-gloves' })],
    mobs: [mob('the-middleman', 'The Middleman', 146, 14, '1d10+10', 'Ten Percent Cleaver', 285, { boss: true, size: 'large', look: { body: 'humanoid', skin: '#c8a48c', cloth: '#3a5a4a', extras: ['hat', 'medals', 'shirt'] } })],
  }),
];

// ==================================================================== The Old College
const OLD_COLLEGE = [
  place('college-gate', [5, 1], 'The College Gate', 'Est. Before', 'corridor', {
    description: 'Ivy, a crest and a motto in Latin that comes out as WE’RE NOT ANGRY. A stone face over the arch asks you a riddle, then answers it itself, then sulks.',
    pois: [poi('campus-map', 'The Freshers’ Map', '🗺️', 'Lectures, library, and a cartoon owl saying DON’T BE LATE FOR THE DEAN! The owl has been crossed out by somebody who was.', { charts: true })],
  }),
  place('porters-lodge', [5, 3], 'The Porter’s Lodge', 'Safe room · Sign in', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender', 'Mrs. Pellew, head porter since the ivy was short'],
    description: 'Pigeonholes, a sleeping dog, and a heater turned up to “cat”. Mrs. Pellew has never failed to stop anybody at this door, whatever they’d turned themselves into.',
    pois: [poi('pigeonhole-nine', 'Your Pigeonhole', '📬', 'You’ve been here nine minutes and you already have a pigeonhole, an overdue notice and a Healing Potion.', { rewardItem: 'healing-potion' })],
  }),
  place('the-quad', [3, 1], 'The Quad', 'Keep off the grass', 'hub', {
    npcs: ['Fennimore, a student for sixty years', 'The Grass'],
    description: 'A square of perfect lawn with a sign on it. Fennimore has been here sixty years without finishing anything, and says you get used to it. The Grass says nothing. The Grass has a reputation.',
    pois: [poi('exam-results', 'The Results Board', '📜', 'Your name is on it, under a subject you’ve never heard of. You got a B. “That’s about average for Dying,” says Fennimore. “Try not to do the practical.”')],
  }),
  place('potions-practical', [3, 0], 'The Potions Practical', 'Wash your hands', 'loot', {
    description: 'Rows of burners, all lit. A question paper says EXPLAIN WHAT YOU HAVE DONE. The last candidate’s answer is a hole in the ceiling.',
    pois: [poi('bench-four', 'Bench Four', '⚗️', 'You follow the recipe, except for the part in red. It turns out the part in red was there for a reason, but it’s still a Mana Potion.', { check: { stat: 'int', difficulty: 14, label: 'Finish somebody’s experiment' }, rewardItem: 'mana-potion' })],
  }),
  place('lecture-hall', [3, 3], 'Lecture Hall One', 'Please hold your questions', 'danger', {
    description: 'Steep wooden rows, and a lecture that began in the spring. The students were bored to death weeks ago. They’ve stayed for the marks.',
    pois: [poi('back-row', 'The Back Row', '🪑', 'Carved initials, chewing gum, and a Healing Potion that somebody was saving for after the exam.', { check: { stat: 'dex', difficulty: 14, label: 'Creep along the back row' }, rewardItem: 'healing-potion' })],
    mobs: [
      mob('undergraduate-a', 'Undead Undergraduate', 57, 14, '1d10+8', 'Textbook Slam', 74, { look: { body: 'humanoid', skin: '#a9b89a', cloth: '#3a3a6a' } }),
      mob('undergraduate-b', 'Undead Postgraduate', 62, 14, '1d10+8', 'Unfinished Thesis Hammer', 78, { look: { body: 'humanoid', skin: '#b7c2a4', cloth: '#6a2a3a', extras: ['hat'] } }),
    ],
  }),
  place('overdue-library', [1, 1], 'The Overdue Library', 'Silence, or else', 'danger', {
    theme: 'books',
    description: 'The books have been out of the sun too long. They hang from the ceiling with their covers folded, and when the door shuts behind you, one of them opens an index.',
    pois: [poi('restricted-shelf', 'The Restricted Shelf', '📕', 'It’s chained to the shelf, and four hundred years overdue. You unchain it. It’s so grateful that it bites somebody else.', { check: { stat: 'int', difficulty: 16, label: 'Talk to it quietly' }, rewardItem: 'overdue-grimoire' })],
    mobs: [
      mob('bat-book-a', 'Hardback Bat', 52, 16, '1d8+8', 'Index Bite', 72, { look: { body: 'flyer', fur: '#7a2a2a' } }),
      mob('bat-book-b', 'Paperback Bat', 47, 16, '1d8+8', 'Spine Slap', 70, { look: { body: 'flyer', fur: '#c9a05a' } }),
    ],
  }),
  place('bell-tower', [1, 3], 'The Bell Tower', 'It’s always noon', 'loot', {
    description: 'Two hundred steps, and a bell with a crack in it. From up here you can see over the roofs to the water tanks, and somebody’s washing, and something iron, turning slowly, though there isn’t any wind.',
    pois: [poi('bell-rope', 'The Bell Rope', '🔔', 'You ring it. All over the city, people who’ve been late for years sit up in bed. A Mana Potion falls out of the bell.', { check: { stat: 'str', difficulty: 14, label: 'Ring the big one' }, rewardItem: 'mana-potion', leadsTo: 'the-weathervane', leadText: 'From the bell tower you saw something iron turning on the rooftops' })],
  }),
  place('deans-study', [1, 0], 'The Dean’s Study', 'Come in. Sit. Stay.', 'danger', {
    boss: 'hood', theme: 'grand',
    description: 'A fire, a globe of somewhere else, and a very old man writing your report. He was here before the college. He may have eaten the first one. “Potential,” reads the Dean, and dips his pen in something red. “*Wasted* potential.”',
    pois: [poi('deans-decanter', 'The Dean’s Decanter', '🍷', 'It says SHERRY. It’s a Healing Potion. He’s been cheating for centuries.', { rewardItem: 'healing-potion' })],
    mobs: [mob('the-dean', 'The Dean', 173, 15, '1d12+10', 'Red-Ink Spear', 320, { boss: true, size: 'large', look: { body: 'humanoid', skin: '#d8ccc0', cloth: '#5a1a2a', wears: [['Robe', '#3a1420'], ['Boots', '#1a1418']], extras: ['visor', 'medals'] } })],
  }),
  place('ivory-stair', [0, 0], 'The Ivory Stair', 'Stairwell · Graduates only', 'stairwell', {
    saferoom: true, stairs: true, theme: 'grand',
    description: 'Behind the Dean’s bookcase a white stair winds down, each step carved with the name of somebody who finished. There’s a chisel, and a blank one.',
    pois: [poi('ivory-gate', 'The Descent Gate', '⬇️', 'SEALED UNTIL THE FLOOR CLOSES. Your crawler is logged as safe here. You have been awarded a degree in Being Alive.')],
  }),
];

// ==================================================================== The Rooftops
const ROOFTOPS = [
  place('last-ladder', [1, 0], 'The Last Ladder', 'Don’t look down', 'corridor', {
    description: 'You climb out of a skylight into cold air and a hundred thousand chimney pots. Up here there’s a whole other city, and its streets are planks.',
    pois: [poi('chalk-map', 'A Map in Chalk', '🗺️', 'Drawn on the slates by somebody with good knees: ladders, planks, and the word COCKEREL inside a very large circle.', { charts: true })],
  }),
  place('pigeon-loft', [3, 0], 'The Pigeon Loft', 'They’ve heard', 'hub', {
    npcs: ['Percival, postmaster to the pigeons'],
    description: 'Eight hundred pigeons in little cubbies, muttering. Percival sorts the mail. It’s all addressed to people who aren’t there any more, and he reads it out loud, so that somebody has.',
    pois: [poi('unsent-letters', 'The Unsent Letters', '✉️', '“That iron bird by the washing lines won’t let my lot past,” says Percival. “And it’s standing on the only quick way down.”', { leadsTo: 'the-weathervane', leadText: 'Percival says the iron cockerel guards a way down' })],
  }),
  place('warm-attic', [5, 0], 'The Warm Attic', 'Safe room · Mind the beam', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender', 'Hester, a retired cat burglar'], theme: 'books',
    description: 'A trunk, a skylight, a rocking horse and every stolen painting you’ve ever read about. Hester has been retired for years. The one by the window is still wet.',
    pois: [poi('hesters-trunk', 'Hester’s Trunk', '🧳', '“Second drawer, dear, the false bottom. No, the *other* false bottom.” It’s a Healing Potion.', { rewardItem: 'healing-potion' })],
  }),
  place('chimney-forest', [1, 2], 'The Chimney Forest', 'Something’s sweeping', 'danger', {
    description: 'Chimneys as thick as trees, and soot instead of leaves. Small black shapes drop out of the pots with brushes on long poles, singing a cheerful song about it.',
    pois: [poi('lamp-hook', 'The Lamplighter’s Hook', '🔥', 'Someone hung up a lamplighter’s pole at the end of a shift that didn’t end. The tip’s still burning.', { check: { stat: 'dex', difficulty: 15, label: 'Reach across the gap' }, rewardItem: 'lamplighters-pole' })],
    mobs: [
      mob('soot-sweep-a', 'Cheerful Sweep', 55, 15, '1d10+8', 'Chimney-Brush Spear', 74, { look: { body: 'goblin', skin: '#3a3440', cloth: '#1c1820', extras: ['hat'] } }),
      mob('soot-sweep-b', 'Extremely Cheerful Sweep', 55, 15, '1d10+8', 'Chimney-Brush Spear', 74, { look: { body: 'goblin', skin: '#3a3440', cloth: '#2a1c20', extras: ['hat'] } }),
    ],
  }),
  place('washing-lines', [3, 2], 'The Washing Lines', 'Four hundred shirts', 'danger', {
    description: 'Sheets, shirts and long johns, flapping from here to the edge of the city. There’s no wind. One pair of long johns takes itself off the line, pegs and all, and puts its fists up.',
    pois: [poi('peg-bag', 'The Peg Bag', '🧦', 'Pegs, a mouse who’d rather you didn’t, and a Healing Potion wrapped in a sock.', { check: { stat: 'dex', difficulty: 13, label: 'Duck through the sheets' }, rewardItem: 'healing-potion' })],
    mobs: [mob('long-johns', 'The Long Johns', 70, 15, '1d10+8', 'Empty-Sleeve Punch', 82, { look: { body: 'humanoid', skin: '#f4e6d8', cloth: '#d8483c' } })],
  }),
  place('water-tower', [5, 2], 'The Water Tower', 'Do not drink', 'loot', {
    description: 'A wooden tank on iron legs, with a ladder and a plank across to the market. Somebody lives in it. They’re out, and they’ve left a pie to cool.',
    pois: [poi('cooling-pie', 'The Cooling Pie', '🥧', 'You leave the pie. For being the sort of person who leaves the pie, you’re allowed to find the Mana Potion under it.', { check: { stat: 'con', difficulty: 13, label: 'Don’t eat the pie' }, rewardItem: 'mana-potion' })],
  }),
  place('the-weathervane', [3, 3], 'The Weathervane', 'Wind: from you', 'danger', {
    boss: 'hood',
    description: 'A copper dome with a spike on it, and on the spike an iron cockerel as big as a bus. It has pointed the wrong way for a century and it’s very sensitive about it. It turns, screaming with rust, until it’s pointing at you.',
    pois: [poi('dome-hatch', 'The Hatch in the Dome', '🔭', 'A Healing Potion, an oil can, and a note: PLEASE JUST OIL HIM.', { rewardItem: 'healing-potion' })],
    mobs: [mob('weathercock', 'The Weathercock', 178, 14, '1d12+10', 'Iron-Beak Gale', 325, { boss: true, size: 'large', look: { body: 'flyer', fur: '#5a6a72', eyes: '#ffb347', extras: ['crown'] }, description: 'An iron rooster the size of a bus.' })],
  }),
  place('long-drop', [1, 3], 'The Long Drop', 'Stairwell · Mind the last step', 'stairwell', {
    saferoom: true, stairs: true, theme: 'pipes',
    description: 'Inside the biggest chimney of all, somebody has fixed iron rungs. They go down past the streets, past the cellars, and on. Warm air comes up, and it smells of trains.',
    pois: [poi('drop-gate', 'The Iron Grate', '⬇️', 'SEALED UNTIL THE FLOOR CLOSES. Your crawler is logged as safe here. A sweep has chalked GOOD LUCK on the bricks, upside down.')],
  }),
];

// ==================================================================== The Mayor’s Mile
const MAYORS_MILE = [
  place('triumphal-arch', [5, 1], 'The Triumphal Arch', 'To commemorate the arch', 'corridor', {
    description: 'White marble, as clean as teeth. The carvings show the Mayor winning the war, ending the plague and inventing the wheel. In the last panel the Mayor is greeting you. You’re kneeling.',
    pois: [poi('civic-map', 'The Civic Map', '🗺️', 'Every building is called City Hall. A helpful pencil has written in what they really are.', { charts: true })],
  }),
  place('servants-kitchen', [5, 3], 'The Servants’ Kitchen', 'Safe room · Use the back door', 'saferoom', {
    saferoom: true, npcs: ['Bopca Bartender', 'Ottoline, who has cooked for nine Mayors'], theme: 'kitchen',
    description: 'Copper pans, a flour-white table and a back door the Mayor doesn’t know about. Ottoline has cooked for nine Mayors. She says they were all the same one.',
    pois: [poi('ottolines-stockpot', 'Ottoline’s Stockpot', '🍲', '“Get that down you.” It’s Healing Potion soup. “Once his office door shuts it stays shut. So have seconds.”', { rewardItem: 'healing-potion', leadsTo: 'mayors-office', leadText: 'Ottoline says the Mayor’s door locks behind you' })],
  }),
  place('statue-park', [3, 1], 'Statue Park', 'All of them are him', 'danger', {
    description: 'Two hundred statues of the Mayor, in every pose a person can be proud in. Two of them step down to shake your hand. They don’t let go.',
    pois: [poi('unfinished-statue', 'The Unfinished Statue', '🗿', 'It has no face yet. It has a very good pair of marble trousers, and it isn’t using them.', { check: { stat: 'str', difficulty: 15, label: 'Borrow the trousers' }, rewardItem: 'marble-trousers' })],
    mobs: [
      mob('statue-a', 'Statue of the Mayor, Waving', 75, 12, '1d12+8', 'Marble Handshake', 88, { look: { body: 'humanoid', skin: '#d8d4cc', cloth: '#c4c0b8' } }),
      mob('statue-b', 'Statue of the Mayor, Thinking', 75, 12, '1d12+8', 'Marble Fist Slam', 88, { look: { body: 'humanoid', skin: '#d8d4cc', cloth: '#b8b4ac', extras: ['hat'] } }),
    ],
  }),
  place('ministry-of-spin', [3, 3], 'The Ministry of Spin', 'Nothing is wrong', 'danger', {
    theme: 'office',
    description: 'Desks in a ring, and in the middle a very big revolving door. The spokespeople go round and round in it. Every time one comes out, whatever they’re saying is the opposite.',
    pois: [poi('official-record', 'The Official Record', '📰', 'Today’s front page says you’ve surrendered. You correct it. It pays you, for the correction, with a Mana Potion.', { check: { stat: 'cha', difficulty: 15, label: 'Issue a denial' }, rewardItem: 'mana-potion' })],
    mobs: [
      mob('spokesperson-a', 'Official Spokesperson', 68, 15, '1d10+9', 'Firm Denial Slam', 84, { look: { body: 'humanoid', skin: '#dcae8c', cloth: '#24407a', extras: ['medals'] } }),
      mob('spokesperson-b', 'Unofficial Spokesperson', 68, 15, '1d10+9', 'Leaked Memo Dagger', 84, { look: { body: 'humanoid', skin: '#8d6a52', cloth: '#3a3a44', extras: ['visor'] } }),
    ],
  }),
  place('campaign-trail', [1, 3], 'The Campaign Trail', 'Vote for him. Go on.', 'loot', {
    description: 'Bunting, balloons and a stack of ballot papers with one name on. The box to tick has already been ticked, to save you the trouble.',
    pois: [poi('ballot-box', 'The Ballot Box', '🗳️', 'You put your own name in. It rattles, thinks about it, and gives you a badge. HONORARY WATCH. It’s a start.', { check: { stat: 'cha', difficulty: 14, label: 'Stand for election' }, rewardItem: 'watch-badge' })],
  }),
  place('council-chamber', [1, 1], 'The Council Chamber', 'All in favor', 'danger', {
    theme: 'grand',
    description: 'A horseshoe of high seats. The council has been in session since the city fell. “All in favor?” says the Speaker, and twelve dry hands go up, and the gavel goes up with them.',
    pois: [poi('speakers-chair', 'Under the Speaker’s Chair', '💰', 'Eleven sandwiches, a treaty, and a Healing Potion that was tabled for later.', { check: { stat: 'dex', difficulty: 14, label: 'Reach under the chair' }, rewardItem: 'healing-potion' })],
    mobs: [
      mob('the-speaker', 'The Speaker', 81, 14, '1d12+8', 'Gavel Hammer', 92, { size: 'large', look: { body: 'humanoid', skin: '#b9b2a6', cloth: '#7a1c2c', extras: ['hat', 'medals'] } }),
      mob('council-member', 'Member for Somewhere Else', 62, 14, '1d10+8', 'Point-of-Order Dagger', 80, { look: { body: 'humanoid', skin: '#a9a096', cloth: '#5a1c2c' } }),
    ],
  }),
  place('ceremonial-stair', [0, 1], 'The Ceremonial Stair', 'Stairwell · Ribbon not included', 'stairwell', {
    saferoom: true, stairs: true, toll: 2, theme: 'grand',
    description: 'A stair built for the Mayor to make an entrance down. He never has. It turns out it doesn’t go to the ballroom.',
    pois: [poi('ceremonial-gate', 'The Golden Gate', '⬇️', 'SEALED UNTIL THE FLOOR CLOSES. Your crawler is logged as safe here. Please hold the banister in a statesmanlike way.')],
  }),
  place('mayors-office', [1, 0], 'The Mayor’s Office', 'Unopposed', 'danger', {
    boss: 'floor', sealed: true, theme: 'grand',
    description: 'A carpet it takes a while to cross. The door locks. Nine portraits, nine frames, one face. The Mayor gets up from behind the desk, takes off the smile, and hangs it on the hatstand. “I’ve been everyone in this city,” says the Mayor. “I don’t believe I’ve been *you*.”',
    pois: [poi('mayoral-wardrobe', 'The Mayoral Wardrobe', '⛓️', 'Every person he ever was, on hangers. At the end is the chain of office. It’s heavy, and it was never really his.', { rewardItem: 'mayoral-chain' })],
    mobs: [mob('the-mayor', 'The Mayor, Unopposed', 209, 16, '2d8+7', 'Ceremonial Mace', 600, { boss: true, size: 'large', look: { body: 'humanoid', skin: '#d8b49a', cloth: '#1c2a4a', wears: [['Robe', '#8a1c2c'], ['Boots', '#1a1418']], extras: ['crown', 'medals'] } })],
  }),
];

const STREETS = [
  street('hangmans-stairs', [18, 4], 'Heavy Lifting Lane', 2, 'v', 'The cobbles are cracked in the shape of dropped things. Somebody has painted a line on the wall and written YOU MUST BE THIS STRONG.'),
  street('stationers-row', [13, 6], 'Stationers’ Row', 1, 'h', 'Ink shops, with the ink out in bowls like milk for cats. Something has been drinking it. It has left footprints, and then left a note.'),
  street('bias-cut', [17, 9], 'The Bias Cut', 2, 'v', 'A lane that runs at a slant, between tailors’ dummies put out with the trash. You count them as you go in. You count them again.'),
  street('petitioners-walk', [13, 1], 'Petitioners’ Walk', 3, 'h', 'Glass-fronted cabinets on one side, wall bars on the other. The dust has footprints in it, going both ways, all bare.'),
  street('candle-lane', [10, 4], 'Candle Lane', 2, 'v', 'A candle on every step, for somebody. When you’ve gone by you hear them blown out behind you, one at a time.'),
  street('haggler-street', [12, 9], 'Hagglers’ Street', 2, 'v', 'Everything costs less the further you walk. By the end they’re paying you, and you ought to be asking why.'),
  street('hem-street', [13, 12], 'Hem Street', 3, 'h', 'Market lanterns at one end and shop windows at the other. In the middle it’s only the sound of scissors.'),
  street('proctors-way', [6, 6], 'Proctor’s Way', 3, 'h', 'Lantern light turns to lamplight, and laughter to a cough. You find that you’re walking faster, and rehearsing an excuse.'),
  street('portrait-row', [6, 1], 'Portrait Row', 4, 'h', 'The Mayor, in oils, every ten feet. In the first he looks past you. In the next he doesn’t.'),
  street('ivy-climb', [3, 4], 'The Ivy Climb', 4, 'v', 'Steps under the ivy. The leaves rustle just ahead of you, like somebody passing the news along.'),
  street('slate-steps', [1, 9], 'The Slate Steps', 4, 'v', 'Up through a skylight, along a gutter, over a gap that’s wider than it looked. The street’s down there somewhere. Things in it are looking up.'),
  street('plank-walk', [6, 12], 'The Plank Walk', 3, 'h', 'One plank wide, and forty feet up. It bounces. It carries on bouncing after you’ve stopped.'),
];

/** tier: how dangerous it is, 1 to 5, for this floor. The easiest part is about the middle of Floor Two. */
export const HOODS = [
  { id: 'the-registry', name: 'The Registry', icon: '🖋️', tier: 1, hue: 42, theme: 'registry', at: [14, 5], places: REGISTRY, blurb: 'Where you find out who you’re going to be. Bring a pen.' },
  { id: 'lantern-town', name: 'Lantern Town', icon: '🏮', tier: 2, hue: 28, theme: 'oldtown', at: [7, 5], places: LANTERN_TOWN, blurb: 'The last few people who still live here, and the lamps that keep it that way.' },
  { id: 'fitting-rooms', name: 'The Fitting Rooms', icon: '🧵', tier: 2, hue: 320, theme: 'atelier', at: [14, 10], places: FITTING_ROOMS, blurb: 'A department store that would like to try you on.' },
  { id: 'muscle-row', name: 'Muscle Row', icon: '🏋️', tier: 3, hue: 8, theme: 'gymhall', at: [14, 0], places: MUSCLE_ROW, blurb: 'A street of gyms where the weights are winning.' },
  { id: 'museum-of-almost', name: 'The Museum of Almost', icon: '🏺', tier: 3, hue: 178, theme: 'museum', at: [7, 0], places: MUSEUM, blurb: 'Everything you nearly were, behind glass. Mostly.' },
  { id: 'night-market', name: 'The Night Market', icon: '🌙', tier: 3, hue: 268, theme: 'bazaar', at: [7, 10], places: NIGHT_MARKET, blurb: 'Anything you want, if you don’t ask whose it was.' },
  { id: 'old-college', name: 'The Old College', icon: '🎓', tier: 4, hue: 128, theme: 'college', at: [0, 5], places: OLD_COLLEGE, blurb: 'Nobody has graduated in a century. Several have been eaten.' },
  { id: 'the-rooftops', name: 'The Rooftops', icon: '🐓', tier: 4, hue: 208, theme: 'rooftops', at: [0, 10], places: ROOFTOPS, blurb: 'A second city on top of the first, joined up with planks.' },
  { id: 'mayors-mile', name: 'The Mayor’s Mile', icon: '🏛️', tier: 5, hue: 350, theme: 'cityhall', at: [0, 0], places: MAYORS_MILE, blurb: 'Two hundred statues, one face, and no other candidates.' },
];
export { STREETS };

export const LINKS = [
  // The Registry
  ['sky-door', 'registry-hall'], ['registry-hall', 'take-a-number'], ['take-a-number', 'photo-corner'], ['take-a-number', 'lost-identities'], ['registry-hall', 'form-storage'],
  ['form-storage', 'lost-identities'], ['form-storage', 'stamp-room'],
  // Lantern Town
  ['lantern-gate', 'lantern-square'], ['lantern-gate', 'watch-house'], ['lantern-square', 'crooked-lantern'], ['lantern-square', 'mend-and-make'], ['lantern-square', 'second-chances'],
  ['mend-and-make', 'the-old-well'], ['crooked-lantern', 'watch-house'],
  // The Fitting Rooms
  ['front-window', 'mannequin-hall'], ['front-window', 'returns-counter'], ['front-window', 'wig-department'], ['returns-counter', 'alterations'], ['alterations', 'mannequin-hall'],
  ['mannequin-hall', 'changing-room-seven'], ['changing-room-seven', 'wig-department'], ['mannequin-hall', 'window-display'],
  // Muscle Row
  ['weigh-in', 'free-weights'], ['weigh-in', 'juice-bar'], ['free-weights', 'spin-class'], ['spin-class', 'juice-bar'], ['spin-class', 'climbing-wall'], ['spin-class', 'cold-plunge'],
  ['cold-plunge', 'locker-row'], ['locker-row', 'juice-bar'], ['free-weights', 'mirror-gym'],
  // The Museum of Almost
  ['museum-steps', 'hall-of-ancestors'], ['museum-steps', 'watchmans-nook'], ['museum-steps', 'museum-shop'], ['museum-shop', 'insect-room'], ['insect-room', 'hall-of-ancestors'],
  ['insect-room', 'restoration-lab'], ['watchmans-nook', 'room-of-other-yous'], ['room-of-other-yous', 'hall-of-ancestors'], ['hall-of-ancestors', 'missing-link-exhibit'],
  // The Night Market
  ['market-arch', 'noodle-counter'], ['market-arch', 'lantern-stalls'], ['noodle-counter', 'fortune-tent'], ['noodle-counter', 'alley-of-offers'], ['fortune-tent', 'counterfeit-row'],
  ['counterfeit-row', 'alley-of-offers'], ['alley-of-offers', 'lantern-stalls'], ['alley-of-offers', 'the-pawnshop'], ['lantern-stalls', 'the-back-of-the-van'],
  // The Old College
  ['college-gate', 'the-quad'], ['college-gate', 'porters-lodge'], ['the-quad', 'potions-practical'], ['the-quad', 'lecture-hall'], ['the-quad', 'overdue-library'],
  ['porters-lodge', 'lecture-hall'], ['lecture-hall', 'bell-tower'], ['overdue-library', 'bell-tower'], ['overdue-library', 'deans-study'], ['deans-study', 'ivory-stair'],
  // The Rooftops
  ['last-ladder', 'chimney-forest'], ['last-ladder', 'pigeon-loft'], ['pigeon-loft', 'warm-attic'], ['pigeon-loft', 'washing-lines'], ['chimney-forest', 'washing-lines'],
  ['washing-lines', 'water-tower'], ['warm-attic', 'water-tower'], ['washing-lines', 'the-weathervane'], ['the-weathervane', 'long-drop'],
  // The Mayor's Mile
  ['triumphal-arch', 'statue-park'], ['triumphal-arch', 'servants-kitchen'], ['statue-park', 'ministry-of-spin'], ['statue-park', 'council-chamber'], ['servants-kitchen', 'ministry-of-spin'],
  ['ministry-of-spin', 'campaign-trail'], ['campaign-trail', 'council-chamber'], ['council-chamber', 'ceremonial-stair'], ['council-chamber', 'mayors-office'],
  // The streets between
  ['registry-hall', 'hangmans-stairs'], ['hangmans-stairs', 'weigh-in'], ['form-storage', 'stationers-row'], ['stationers-row', 'lantern-gate'], ['take-a-number', 'bias-cut'], ['bias-cut', 'front-window'],
  ['cold-plunge', 'petitioners-walk'], ['petitioners-walk', 'insect-room'], ['second-chances', 'candle-lane'], ['candle-lane', 'museum-steps'], ['watch-house', 'haggler-street'], ['haggler-street', 'market-arch'],
  ['lantern-stalls', 'hem-street'], ['hem-street', 'alterations'], ['mend-and-make', 'proctors-way'], ['proctors-way', 'college-gate'], ['room-of-other-yous', 'portrait-row'], ['portrait-row', 'triumphal-arch'],
  ['potions-practical', 'ivy-climb'], ['ivy-climb', 'ministry-of-spin'], ['bell-tower', 'slate-steps'], ['slate-steps', 'last-ladder'], ['water-tower', 'plank-walk'], ['plank-walk', 'counterfeit-row'],
];

export const WANDERERS = {
  1: [
    mob('ink-imp', 'Ink Imp', 28, 14, '1d6+5', 'Blot Spit', 42, { look: { body: 'goblin', skin: '#2a2438', cloth: '#1c1828' } }),
    mob('lapsed-citizen', 'Lapsed Citizen', 30, 12, '1d8+4', 'Expired Passport Slap', 44, { look: { body: 'humanoid', skin: '#b9a08c', cloth: '#6a5a4a' } }),
  ],
  2: [
    mob('stray-dummy', 'Stray Tailor’s Dummy', 34, 13, '1d8+5', 'Pin Storm', 52, { look: { body: 'humanoid', skin: '#c9a87a', cloth: '#8a6a4a' } }),
    mob('gutter-cat', 'Gutter Cat', 32, 15, '1d8+5', 'Rusty Claw', 52, { look: { body: 'beast', fur: '#5a4a3a' }, description: 'A cat, technically.' }),
  ],
  3: [
    mob('footpad', 'Polite Footpad', 49, 15, '1d8+8', 'Apologetic Dagger', 64, { look: { body: 'humanoid', skin: '#c99a80', cloth: '#3a3448', extras: ['hat', 'visor'] } }),
    mob('escaped-exhibit', 'Escaped Exhibit', 55, 13, '1d10+7', 'Ancient Club', 68, { look: { body: 'ape', fur: '#8a6a4a', skin: '#b98a6a' } }),
    mob('loose-dumbbell', 'Feral Dumbbell Herd', 57, 12, '1d10+7', 'Rolling Slam', 68, { look: { body: 'beast', fur: '#4a505c', skin: '#4a505c' } }),
  ],
  4: [
    mob('roof-prowler', 'Roof Prowler', 60, 15, '1d10+8', 'Drainpipe Club', 78, { look: { body: 'humanoid', skin: '#8d6a52', cloth: '#26222b', extras: ['hat'] } }),
    mob('stone-gargoyle', 'Off-Duty Gargoyle', 70, 13, '1d10+8', 'Granite Swoop', 82, { look: { body: 'flyer', fur: '#7a7f88' } }),
  ],
};

/** After dark, what steps out in any street instead. Tougher, and worth it. */
export const NIGHT_WANDERERS = [
  mob('lamp-eater', 'Lamp-Eater', 57, 14, '1d10+7', 'Swallowed-Light Lash', 84, { look: { body: 'beast', fur: '#1c1828', skin: '#1c1828', eyes: '#ffd23c' }, size: 'large' }),
  mob('sleepwalker', 'Somebody Else’s Sleepwalker', 52, 13, '1d10+8', 'Candlestick Mace', 80, { look: { body: 'humanoid', skin: '#c4c8d8', cloth: '#e4e6f0', extras: ['hat'] } }),
  mob('moonlit-owl', 'The Hour Owl', 49, 16, '1d8+8', 'Midnight Swoop', 80, { look: { body: 'flyer', fur: '#8a92b0', eyes: '#fff4c8' } }),
];

/** How long the leading man stays in one place, in real time. */
export const ROAM_MS = 20 * 60 * 1000;

/**
 * The star of a drama that's been filming in this city for years. He can be beaten, but never written out:
 * each time he comes back it's as the next of his `guises`.
 */
export const ROAMERS = [{
  route: ['lantern-square', 'mend-and-make', 'proctors-way', 'college-gate', 'the-quad', 'potions-practical', 'ivy-climb', 'ministry-of-spin', 'statue-park', 'triumphal-arch', 'portrait-row', 'room-of-other-yous', 'hall-of-ancestors', 'museum-steps', 'candle-lane', 'second-chances'],
  sound: '🎻 Somewhere {dir}, violins swell. Nobody is playing them.',
  soundHere: '🎻 The violins are so loud now that you find yourself standing in profile.',
  down: 'staggers to a window, forgives everyone, and dies for four full minutes. The credits roll. He’ll be back: he’s signed for six more seasons.',
  guises: ['Lance Sterling, Leading Man', 'Lance Sterling’s Evil Twin', 'Lance Sterling, With Amnesia', 'Lance Sterling (Recast)', 'Lance Sterling’s Long-Lost Father, Also Lance', 'The Ghost of Lance Sterling'],
  mob: mob('lance-sterling', 'Lance Sterling, Leading Man', 122, 15, '1d10+7', 'Dramatic Rapier', 300, { boss: true, roams: true, size: 'large', look: { body: 'humanoid', skin: '#dcae8c', cloth: '#f4efe6', wears: [['Shirt', '#fff8ec'], ['Pants', '#26222b'], ['Boots', '#3a2218']], extras: ['shirt', 'medals'] }, description: 'He finds his light before he finds you.' }),
}];
