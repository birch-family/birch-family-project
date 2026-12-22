// Jobs: the locals of each neighborhood want something done, and there's always more than one way to do it.
// Each way pays differently and leaves a different mark on the place. Pure: the engine hands in its dice.
//
// A way is one of:
//   fell   { mobs: [ids], n }        beat that many of these (a boss they've already beaten counts)
//   talk   { at, stat, skill, dc }   go there and win a check; `calms` means whatever lives there stands down
//   search { poi }                   find a thing (one they've already found counts)
//   bring  { item, qty }             hand it over
// To add a job, add a row. Ids are kept in saves.
import { getRoom, hoodOf } from './map.js';
import { nextId, pushFeed, pushTicker } from './journal.js';

const fell = (id, label, mobs, k, reward, done, mark) => ({ id, kind: 'fell', icon: '⚔️', label, mobs, n: k, reward, done, mark });
const talk = (id, label, at, stat, skill, dc, reward, done, mark, fail) => ({ id, kind: 'talk', icon: '💬', label, at, stat, skill, dc, calms: true, reward, done, mark, fail });
const search = (id, label, poi, at, reward, done, mark) => ({ id, kind: 'search', icon: '🔍', label, poi, at, reward, done, mark });
const bring = (id, label, item, qty, reward, done, mark) => ({ id, kind: 'bring', icon: '🎁', label, item, qty, reward, done, mark });
const job = (id, room, who, icon, title, ask, ways) => ({ id, room, who, icon, title, ask, ways });

export const JOBS = [
  // ---------------------------------------------------------------- Floor One
  job('lunch-money', 'tutorial-guild', 'Mordecai', '🥪', 'Somebody’s Eating My Lunch', '“The baboons have worked out what time I eat,” says Mordecai. “Every day. A *sandwich*, crawler. I’m two hundred years old, and I have one sandwich.”', [
    fell('fight', 'Beat the Screaming Baboon in the Commons', ['dungeon-baboon'], 1, { gold: 20, box: 'bronze' }, 'Mordecai eats the whole sandwich in front of you, slowly, with his eyes shut.', 'A sandwich sits here in perfect safety, under a little sign: PROTECTED.'),
    bring('bribe', 'Give Mordecai a Mana Potion to bribe them with', 'mana-potion', 1, { gold: 15, favor: 1 }, 'The baboons like the blue one. They like it a lot. They now guard the sandwich.', 'A baboon in a paper hat is guarding a sandwich.'),
    talk('shout', 'Out-scream the baboons, in the Commons', 'baboon-den', 'str', 'Intimidate', 13, { xp: 45, gold: 10 }, 'You came back hoarse, and in charge of some baboons. Mordecai offers you half.', 'The baboons salute when anybody says “sandwich”.', 'They scream back. It’s a good one. You lose that round.'),
  ]),
  job('fresh-samples', 'free-samples', 'Maureen', '🧀', 'Free Samples, While They Last', '“The butcher keeps taking my trays,” says Maureen. “He says I’m giving it away.” She thinks about it. “I *am* giving it away. That’s the job.”', [
    fell('fight', 'Beat the Night Butcher in the Walk-In Freezer', ['night-butcher'], 1, { gold: 30, box: 'silver' }, 'Maureen puts out a new tray. She doesn’t say what’s on it, and you don’t ask.', 'A new tray of samples: “LOCAL. VERY LOCAL.”'),
    talk('hire', 'Offer the Night Butcher a job on the deli counter', 'night-freezer', 'cha', 'Persuasion', 16, { gold: 45, xp: 60 }, 'Nobody had ever asked him before. He starts Monday. He’s bringing his own apron.', 'The Night Butcher works here now. He’s slicing ham very gently.', 'He tells you his salary expectations, with a cleaver.'),
    bring('restock', 'Give Maureen two Healing Potions to serve', 'healing-potion', 2, { gold: 20, favor: 1 }, 'She pours them into little paper cups. A queue forms at once. You’re near the front of it.', 'Little paper cups of Healing Potion. ONE PER CRAWLER.'),
  ]),
  job('the-other-sock', 'folding-tables', 'Dot', '🧦', 'The Other One', 'Dot holds up a sock. Red, with a duck on it. “I’ve folded nine million of these,” says Dot. “This one’s been on its own the whole time.”', [
    fell('fight', 'Beat two Sock Rats at the Washer Wall', ['sock-rat'], 2, { gold: 25, box: 'bronze' }, 'It was in the nest, being used as a pillow. Dot folds the pair, and looks at it for a long time.', 'A pair of red duck socks, folded, in a frame.'),
    search('washer', 'Look inside Washer Forty, at the Washer Wall', 'washer-forty', 'washer-wall', { gold: 15, xp: 30 }, 'Third time round the drum, there it was. Dot says nothing, and then says “well”, which is a lot for Dot.', 'A pair of red duck socks, folded, in a frame.'),
    talk('clog', 'Ask the Clog, politely, at the Floor Drain', 'floor-drain', 'cha', 'Good First Impression', 13, { xp: 40, gold: 15 }, 'Nobody ever asks the Clog anything. It had the sock. It had been *looking after* it.', 'The Clog has its own basket here now. It’s labeled FRIEND.', 'The Clog gurgles. You feel you’ve said the wrong thing.'),
  ]),
  job('any-other-business', 'endless-meeting', 'Priya', '📝', 'Any Other Business', '“Item nine thousand and four,” reads Priya, without looking up. Under the table she passes you a note: *PLEASE MAKE IT STOP.*', [
    fell('fight', 'Beat the Regional Manager in the Corner Office', ['regional-manager'], 1, { gold: 45, box: 'silver' }, '“Then I declare the meeting closed,” says Priya, and all five of them cry, and nobody knows how to leave.', 'The whiteboard says MEETING CLOSED. Somebody has kissed it.'),
    talk('resign', 'Hand in everybody’s resignation, at the Corner Office', 'corner-office', 'int', 'Tactics', 16, { gold: 60, xp: 70 }, 'He read all five letters, asked if they’d considered a lateral move, and burst into tears.', 'Five resignation letters, framed.', '“Let’s circle back to that,” says the Regional Manager, and swings.'),
    search('form', 'Find the form that ends it, in the Copy Room', 'paper-tray', 'copy-room', { gold: 25, xp: 45 }, 'Form 1: End of Meeting. It was under the toner the whole time. It only needed one signature.', 'Form 1 is pinned to the door. Everyone who passes touches it for luck.'),
  ]),
  job('bee-business', 'apiary', 'Hollis', '🐝', 'The Bees Have Notes', '“They’ve had a meeting about you,” says Hollis. “They like you. They’d like you to do something. It’s not a threat. *Yet*, they say. Sorry. That’s the bees.”', [
    fell('fight', 'Beat the Hedge Boar in the Maze', ['hedge-boar'], 1, { gold: 35, box: 'bronze' }, 'It had been using the hives as a back-scratcher. The bees have voted you a small pension.', 'A tiny plaque, made of wax: TO THE ONE WHO DEALT WITH THE PIG.'),
    talk('water', 'Ask the Pond Turtle to share the water, at the Koi Pond', 'koi-pond', 'cha', 'Persuasion', 14, { gold: 20, xp: 55 }, 'It took the turtle eleven minutes to say yes. The bees say that’s quick, for a turtle.', 'A line of bees goes back and forth to the pond, very politely, in single file.', 'The turtle shuts its eyes until you stop. Then it bites you.'),
    bring('sugar', 'Bring a Mana Potion: they like the sugar', 'mana-potion', 1, { gold: 20, favor: 1 }, 'They finish it in nine seconds, and spell out THANKS. The K’s backwards. Nobody mentions it.', 'The bees are glowing slightly blue, and humming a tune.'),
  ]),
  job('tomorrows-news', 'newsstand', 'Otis', '📰', 'Tomorrow’s Paper', 'Otis slides you tomorrow’s front page. LOCAL CRAWLER DIES IN QUIET CAR. There’s a photo. It’s not even a good photo. “I can hold the page,” says Otis, “if you can give me something better.”', [
    fell('fight', 'Beat the Shusher, in the Quiet Car', ['the-shusher'], 1, { gold: 60, box: 'silver' }, 'LOCAL CRAWLER MAKES NOISE. Otis runs it across six columns, with a much better photo.', 'Tomorrow’s front page is taped up: LOCAL CRAWLER MAKES NOISE.'),
    talk('perform', 'Give the Quiet Car something worth hearing', 'quiet-car', 'cha', 'Performance', 17, { gold: 70, xp: 90, favor: 1 }, 'You got to the second verse. The Shusher took off his glasses, wiped them, and asked if you did weddings.', 'A new sign on the platform: THE FAIRLY QUIET CAR.', '“Shhhhh,” says the Shusher, and you go eleven feet backwards.'),
    search('points', 'Send tomorrow down a different track, at the Signal Box', 'lever-frame', 'signal-box', { gold: 35, xp: 60 }, 'You pulled the lever marked TOMORROW. The headline’s about a duck now. It’s a nice duck.', 'Tomorrow’s front page is taped up. It’s about a duck.'),
  ]),
  job('goose-union', 'fried-everything', 'Big Lou', '🦢', 'Geese, Organized', '“They’ve formed a *union*,” says Big Lou, waving a drumstick at Rigged Games Row. “They want bread, dental, and for me to stop looking at them like that.”', [
    fell('fight', 'Beat two Prize Geese on Rigged Games Row', ['prize-goose'], 2, { gold: 50, box: 'bronze' }, 'Big Lou says it’s a sad day for labor relations. Big Lou is already heating the oil.', 'TODAY’S SPECIAL: don’t ask.'),
    talk('negotiate', 'Negotiate for the geese, on Rigged Games Row', 'rigged-row', 'cha', 'Negotiation', 15, { gold: 45, xp: 70 }, 'They get bread, a pond on Thursdays, and one seat on the board. Big Lou shook a foot on it.', 'A framed agreement, signed by Big Lou and, in mud, by eleven geese.', 'Their lawyer hisses at you. All of them are their lawyer.'),
    bring('knife', 'Bring Big Lou a Crawler Bowie Knife to fry instead', 'f1-knife', 1, { gold: 30, favor: 1 }, 'He batters it. He fries it. He eats it. “Needs salt,” says Big Lou.', 'A photo of Big Lou, holding a very small plate and a very big smile.'),
  ]),
  job('the-show-must', 'box-office', 'Winifred', '🎟️', 'The Show Must', '“We’ve sold every seat for tonight,” says Winifred, “and I haven’t a cast, a script or a ceiling.” She looks you up and down, and gets a tape measure out.', [
    fell('fight', 'Beat the Critic on Centre Stage', ['the-critic'], 1, { gold: 65, box: 'silver' }, 'With nobody left to hate it, it’s the best show Winifred has ever put on. It’s forty minutes of her sweeping.', 'The poster has one review on it: “…” — The Critic'),
    talk('perform', 'Go on, and give the performance of your life, on Centre Stage', 'centre-stage', 'cha', 'Performance', 17, { gold: 80, xp: 100, favor: 1 }, 'The Critic stood up. He didn’t clap. He *nodded*. Winifred had to be helped to a chair.', 'A star with your name on it, on a door that doesn’t open.', '“Derivative,” says the Critic, and throws something.'),
    search('costume', 'Find a costume so good nobody notices, in the Wings', 'costume-rail', 'the-wings', { gold: 40, xp: 60 }, 'You stood there for an hour in a cape. They wept. They threw flowers. One of the flowers was a spider.', 'The poster says: A CAPE. ONE NIGHT ONLY. SOLD OUT.'),
  ]),
  job('small-print', 'rent-day-plaza', 'The notary', '📜', 'The Small Print', '“I’ve read the lease,” whispers the notary. “*All* of it. We don’t owe him anything. We never have. Somebody just has to say so, somewhere he can hear.”', [
    fell('fight', 'Beat two Rent Collectors in the Mail Room', ['rent-collector'], 2, { gold: 90, box: 'silver' }, 'The notary stamps the notice PAID IN FULL, and then stamps it eight more times, for the feeling.', 'A notice, stamped nine times: PAID IN FULL.'),
    talk('argue', 'Argue clause nineteen, in the Mail Room', 'mail-room', 'int', 'Investigation', 16, { gold: 110, xp: 110 }, 'Clause nineteen says the collectors have to collect from *him*. They left at once. You could hear them on the stairs.', 'Clause nineteen, blown up to six feet tall.', '“Clause twenty,” says the Collector, and there’s a fist in it.'),
    search('deeds', 'Get the real deeds out of the Landlord’s safe', 'landlords-safe', 'penthouse', { gold: 140, box: 'gold' }, 'The notary reads the name on the deeds, and goes white, and then pink. “It’s *everyone*,” says the notary. “It belongs to everyone.”', 'The deeds to the building, on the wall, where everyone can read them.'),
  ]),

  // ---------------------------------------------------------------- Floor Three
  job('form-27b', 'registry-hall', 'Registrar Quill', '🖋️', 'Form 27B', '“The Senior Clerk hasn’t approved a form in thirty years,” says Quill. “There are nine hundred people in this city who don’t legally have a *name*. I’m one of them. ‘Quill’ is what I was holding.”', [
    fell('fight', 'Beat the Senior Clerk in the Stamp Room', ['senior-clerk'], 1, { gold: 90, box: 'silver' }, 'Quill picks up the stamp in both arms, and starts at the top of the pile, and doesn’t stop.', 'APPROVED is stamped on the floor, the walls, and a passing cat.'),
    talk('fill', 'Fill the form in *perfectly*, in the Stamp Room', 'stamp-room', 'int', 'Investigation', 17, { gold: 110, xp: 150 }, 'The Clerk read it through twice, and couldn’t find anything. The noise he made was nearly human. “…*Approved*.”', 'One perfect form, in a glass case. School groups come to see it.', '“You’ve used blue ink,” says the Clerk. The stamp comes down.'),
    search('name', 'Find a name nobody’s using, in Lost Identities', 'box-of-somebody', 'lost-identities', { gold: 60, xp: 110, favor: 1 }, 'You gave Quill the box. Quill opened it, and laughed at half a joke, and told you the other half.', 'Quill’s desk has a nameplate at last. It says QUILL. They liked it after all.'),
  ]),
  job('the-singing-well', 'lantern-square', 'Aunt Marigold', '💧', 'The Singing Well', '“It sings at night,” says Aunt Marigold, “and the little ones get up and walk. We’ve tied bells to them. Last night we heard the bells.” She doesn’t ask. She just goes on looking at you.', [
    fell('fight', 'Beat Mother-of-the-Well', ['well-mother'], 1, { gold: 130, box: 'gold' }, 'That night, nobody walks. Marigold unties the bells one at a time, and puts them in a drawer, and locks it.', 'A drawerful of small bells, locked.'),
    talk('lullaby', 'Sing *her* to sleep, at the Old Well', 'the-old-well', 'cha', 'Performance', 18, { gold: 120, xp: 220, favor: 1 }, 'You sang until she joined in, and then until she stopped. All she’d wanted was for somebody to do it back.', 'Somebody sits by the well each evening and sings. It’s a rota. People swap to get on it.', 'She sings the next line, louder, and the cobbles come up to meet you.'),
    bring('supper', 'Bring some Second-Wind Broth to lower down to her', 'second-wind-broth', 1, { gold: 100, xp: 160 }, 'The bucket came back up empty, and clean, with a pearl in it the size of an egg. “*Lonely*,” says Marigold. “Oh, the poor dear.”', 'A bowl goes down the well every evening. It comes back washed.'),
  ]),
  job('lights-out', 'watch-house', 'Captain Halloran', '🏮', 'Lights Out', '“Something’s eating the lamps,” says Captain Halloran. “We lose a street a night. When it gets to the square, that’s that.” Behind her, two nine-foot guards say “that’s that”, at the same moment.', [
    fell('fight', 'Beat three things that come out after dark, in any street', ['lamp-eater', 'sleepwalker', 'moonlit-owl'], 3, { gold: 140, box: 'silver' }, 'The captain moves three pins on the map from one side to the other. She’s never got to do that before.', 'Three pins have been moved on the big map. Somebody has drawn a smile by them.'),
    search('hook', 'Light the lamps again with the hook from the Chimney Forest', 'lamp-hook', 'chimney-forest', { gold: 100, xp: 170 }, 'You go along the wall, lamp by lamp, with half the town walking behind you, not saying anything.', 'Every lamp on the wall is lit, and each has a crawler’s name on it. One’s yours.'),
  ]),
  job('no-refunds', 'returns-counter', 'Osgood', '🧾', 'An Unusual Return', '“A customer’s brought back *themselves*,” says Osgood, shocked. “Hardly worn. I put it in changing room seven. It’s put your boots on.”', [
    fell('fight', 'Beat the Wrong You in Changing Room Seven', ['wrong-you'], 1, { gold: 90, box: 'silver' }, 'Osgood fills out the slip. REASON FOR RETURN: *there was already one*.', 'A returns slip: ONE (1) CUSTOMER. REASON: THERE WAS ALREADY ONE.'),
    talk('share', 'Tell it that it can keep the hat, and be somebody else', 'changing-room-seven', 'cha', 'Good First Impression', 16, { gold: 80, xp: 150, favor: 1 }, 'It cried, a bit. It’s going to be called Tuesday, and open a café. You’re invited.', 'A postcard from Tuesday. The café’s doing well.', '“You would say that,” it says, in your voice, and hits you with your arm.'),
  ]),
  job('one-more-round', 'juice-bar', 'Moss', '🥊', 'One More Round', '“Sixty-one bouts, and I lost one,” says Moss. “To him in the mirror. He still sends a card.” They push the card across the bar. It says *SAME TIME NEXT YEAR?*', [
    fell('fight', 'Beat Your Personal Best in the Mirror Gym', ['personal-best'], 1, { gold: 160, box: 'gold' }, 'Moss watches the replay nine times, and then takes one of the belts down off the wall, and it’s for you.', 'There’s a gap on the wall where a belt used to be. Moss won’t have it filled.'),
    talk('stare', 'Out-last him: don’t blink, in the Mirror Gym', 'mirror-gym', 'con', 'Endurance', 17, { gold: 130, xp: 210 }, 'Forty minutes. He blinked. He shook your hand through the glass, and asked how Moss was.', 'A card on the bar: YOUR TURN TO BUY. — M.', 'You blink. He doesn’t. He’s already swinging.'),
    bring('recover', 'Bring Moss three Healing Potions, and send Moss in', 'healing-potion', 3, { gold: 110, xp: 150, favor: 1 }, 'You held the bucket. Moss went four rounds, at eighty-one years old, and came back out with the card torn in half.', 'Sixty-*two* bouts, says the new sign. Lost: none that count.'),
  ]),
  job('the-link', 'museum-shop', 'Lorna', '🦴', 'Found', '“It isn’t *missing*,” says Lorna. “It’s in room nine. It’s been stood in room nine for ninety years, under a sign that says it’s missing. How would *you* feel?”', [
    fell('fight', 'Beat the Missing Link', ['missing-link'], 1, { gold: 150, box: 'gold' }, 'Lorna takes the sign down herself. She doesn’t put another one up.', 'An empty hook on the wall, where a sign used to be.'),
    talk('meet', 'Tell it that it’s been found, at the exhibit', 'missing-link-exhibit', 'cha', 'Persuasion', 17, { gold: 130, xp: 220, favor: 1 }, 'You walked it down the hall to the plastic fire. The ancestors shuffled up. There’d always been a gap in the ring.', 'A new postcard on the rack: THE WHOLE FAMILY.', 'It’s been taunted before. It thinks this is that.'),
    search('other', 'Ask one of the other yous what they’d do', 'pilot-you', 'room-of-other-yous', { gold: 90, xp: 150 }, 'The one with the eyepatch had a plan. It involved a hang-glider. The Link sends its love, from the roof.', 'A postcard of an ape in a hang-glider. It’s selling very fast.'),
  ]),
  job('the-ledger', 'the-pawnshop', 'Vesper', '📒', 'Somebody Else’s Debts', '“The Middleman bought my ledger,” says Vesper. “Every ring, every soul, every wooden leg in it. He’s calling them all in at once. I never called one in in my life.”', [
    fell('fight', 'Beat the Middleman, in his van', ['the-middleman'], 1, { gold: 200, box: 'gold' }, 'Vesper opens the ledger, tears every page out, and hands you a match.', 'A brass bowl of ash on the counter. PAID, says the card.'),
    talk('sums', 'Check his sums, at the back of the van', 'the-back-of-the-van', 'int', 'Investigation', 17, { gold: 220, xp: 180 }, 'Ten percent of ten percent of *nothing*. You showed him. He went over it four times, and then very quietly shut the van doors.', 'His calculator, on a hook. Unredeemed.', '“You forgot to carry the one,” says the Middleman. The cleaver doesn’t.'),
    search('fake', 'Swap it for a fake, from Counterfeit Row', 'genuine-article', 'counterfeit-row', { gold: 150, xp: 140 }, 'He’s still trying to collect from a Mr. I. P. Freely. He’s sure he’s close.', 'The real ledger is under the counter. If anybody asks, it’s a cookbook.'),
  ]),
  job('graduation', 'the-quad', 'Fennimore', '🎓', 'Sixty Years Late', '“I only had the one exam left,” says Fennimore. “The Dean’s marking it.” A look up at the lit window. “He started in the autumn. *An* autumn.”', [
    fell('fight', 'Beat the Dean in his study', ['the-dean'], 1, { gold: 220, box: 'gold' }, 'You brought down a scroll. Fennimore read it, sat down on the grass, and the Grass let them.', 'Fennimore’s degree, in the porter’s window. B+.'),
    talk('defend', 'Defend Fennimore’s thesis, in the Dean’s study', 'deans-study', 'int', 'Tactics', 18, { gold: 200, xp: 280, favor: 1 }, 'You hadn’t read it. You defended it for two hours. The Dean put down his pen and said a word he hadn’t used in centuries: “Convincing.”', 'A bench with a plaque: F. ALWAYS SAID IT WOULD BE FINE.', '“Citation needed,” says the Dean, and lowers the pen like a lance.'),
    search('library', 'Find the thesis itself, in the Overdue Library', 'restricted-shelf', 'overdue-library', { gold: 140, xp: 180 }, 'It had been shelved under FICTION. Fennimore marked it personally. It’s a first.', 'A thesis, bound in red: “On Finishing Things”.'),
  ]),
  job('rusty-manners', 'pigeon-loft', 'Percival', '🐓', 'Return to Sender', '“Four hundred letters I’ve got for the other side of that iron bird,” says Percival, “and he won’t let my lot past. One of them’s for *him*. It’s been here since they put him up.”', [
    fell('fight', 'Beat the Weathercock', ['weathercock'], 1, { gold: 220, box: 'gold' }, 'Eight hundred pigeons go up at once, and the whole sky over the city turns into mail.', 'Every cubby is empty. Percival is having a sit down.'),
    talk('oil', 'Climb up there and oil him, at the Weathervane', 'the-weathervane', 'dex', 'Climbing', 17, { gold: 180, xp: 280, favor: 1 }, 'You oiled his neck, and read him the letter. It’s from the blacksmith who made him. He’s pointed the right way ever since.', 'The iron cockerel turns with the wind now, and only screams on birthdays.', 'You put a foot on the wrong slate. He was looking right at you.'),
    search('bell', 'Ring the great bell, and send them round by noon', 'bell-rope', 'bell-tower', { gold: 140, xp: 170 }, 'At the first stroke the bird looked round. By the twelfth, they were past him. He’s still looking.', 'A new sorting rule, in chalk: GO AT NOON.'),
  ]),
  job('the-other-candidate', 'servants-kitchen', 'Ottoline', '🗳️', 'The Other Candidate', '“Nine terms,” says Ottoline, chopping. “Nine different faces, and every one of them takes his egg the same way. Nobody’s ever stood against him. There’s only the one box on the paper, see.” *Chop.*', [
    fell('fight', 'Beat the Mayor, in his office', ['the-mayor'], 1, { gold: 400, box: 'gold' }, 'Ottoline takes the smile off the hatstand, washes it, and gives it to somebody who needs one.', 'An egg, done exactly right, going cold. Nobody will ever eat it.'),
    talk('vote', 'Call for a vote, in the Council Chamber', 'council-chamber', 'cha', 'Persuasion', 18, { gold: 260, xp: 320, favor: 1 }, '“All in favor?” said the Speaker, out of habit. And for the first time since the city fell, twelve hands stayed down.', 'The minutes of the council, framed. The last line says: *Against: everybody*.', '“Out of order!” The gavel comes round like a wrecking ball.'),
    search('ballot', 'Get a second name into the ballot box', 'ballot-box', 'campaign-trail', { gold: 180, xp: 220 }, 'They counted it three times. *Two* candidates. The Mayor’s had to print a poster. He doesn’t know how.', 'A poster in the pantry, in Ottoline’s writing: YOUR NAME HERE.'),
  ]),
];
export const JOB_BY_ID = new Map(JOBS.map((j) => [j.id, j]));
/** How long before the same talk can be tried again. */
export const TALK_AGAIN_MS = 10 * 60 * 1000;

const entry = (c, id) => c?.jobs?.[id] || null;
export const jobsAt = (roomId) => JOBS.filter((j) => j.room === roomId);
export const wayOf = (job, id) => job.ways.find((w) => w.id === id) || null;
const has = (c, item) => (c.inventory || []).filter((s) => s.itemId === item).reduce((n, s) => n + (Number(s.qty) || 1), 0);

/** How far a crawler is along one way of doing a job: { have, need, met }. */
export function progress(c, job, way) {
  const e = entry(c, job.id);
  if (way.kind === 'fell') { const old = way.n === 1 && way.mobs.some((m) => (c.bossLog || []).includes(m)) ? 1 : 0; const have = Math.min(way.n, Math.max(old, Number(e?.n?.[way.id]) || 0)); return { have, need: way.n, met: have >= way.n }; }
  if (way.kind === 'search') { const met = (c.searchedPois || []).includes(way.poi); return { have: met ? 1 : 0, need: 1, met }; }
  if (way.kind === 'bring') { const have = Math.min(way.qty, has(c, way.item)); return { have, need: way.qty, met: have >= way.qty }; }
  return { have: e?.talked === way.id ? 1 : 0, need: 1, met: e?.talked === way.id };
}
/** 'new' | 'on' | 'ready' (go back and say so) | 'done'. `way` is the one that settled it. */
export function jobState(c, job) {
  const e = entry(c, job.id);
  if (!e) return { state: 'new', way: null };
  if (e.done) return { state: 'done', way: wayOf(job, e.way) };
  const way = job.ways.find((w) => w.kind !== 'bring' && progress(c, job, w).met);
  return { state: way ? 'ready' : 'on', way: way || null };
}
/** Jobs a crawler has taken and not finished. */
export const activeJobs = (c) => JOBS.filter((j) => { const e = entry(c, j.id); return e && !e.done; });

/** Something went down: count it for every job that was waiting for it. `sort` is what a wandering monster is, whatever its id. */
export function countKill(c, mob) {
  const what = String(mob.sort || mob.id);
  for (const job of activeJobs(c)) for (const w of job.ways) {
    if (w.kind !== 'fell' || !w.mobs.some((m) => what === m || what.startsWith(`${m}-`))) continue;
    const e = c.jobs[job.id]; const was = Number(e.n?.[w.id]) || 0;
    if (was < w.n) c.jobs[job.id] = { ...e, n: { ...(e.n || {}), [w.id]: was + 1 } };
  }
}

const words = (r) => [r.gold && { k: 'gold', text: `+${r.gold} Gold` }, r.xp && { k: 'xp', text: `+${r.xp} XP` }, r.favor && { k: 'favor', text: `+${r.favor} AI Favor` }, r.box && { k: 'loot', text: `${r.box[0].toUpperCase()}${r.box.slice(1)} Box` }].filter(Boolean);
export const rewardWords = (r) => words(r).map((x) => x.text).join(', ');

/**
 * world/job: { jobId, do: 'take' | 'talk' | 'bring' | 'report' | 'drop', way }. Changes the world it's given.
 * tools: { now, nobody(way), check(way) → a rolled check, calm(way) stands a room down, hit() lets it act, take(itemId, n), leaveMark(roomId, text) }
 */
export function reduceJob(world, me, act, tools) {
  const { now } = tools; const no = (error) => ({ ok: false, error });
  const job = JOB_BY_ID.get(String(act.jobId || '')); if (!job) return no('Nobody has a job like that.');
  const { state } = jobState(me, job); const e = entry(me, job.id); const act_ = String(act.do || '');
  const there = me.roomId === job.room; const at = getRoom(job.room);

  if (act_ === 'take') {
    if (state !== 'new') return no(`${job.who} has already asked you.`);
    if (!there) return no(`Talk to ${job.who} at ${at.title}.`);
    me.jobs = { ...(me.jobs || {}), [job.id]: { at: now } };
    pushFeed(me, { id: nextId(world, 'f'), at: now, kind: 'job', text: `${job.icon} New job from ${job.who}: ${job.title}. ${job.ask} There are ${job.ways.length} ways to do it, and they don’t all end the same.` });
    return { ok: true };
  }
  if (!e) return no(`You haven’t taken that job. Talk to ${job.who} at ${at.title}.`);
  if (state === 'done') return no('That one’s already done.');
  if (act_ === 'drop') { const jobs = { ...me.jobs }; delete jobs[job.id]; me.jobs = jobs; return { ok: true }; }

  const finish = (way) => {
    me.jobs = { ...me.jobs, [job.id]: { at: e.at, done: now, way: way.id, ...(way.kind === 'talk' ? { talked: way.id } : {}) } };
    const r = way.reward;
    me.gold = (Number(me.gold) || 0) + (r.gold || 0); me.xp = (Number(me.xp) || 0) + (r.xp || 0); me.favor = (Number(me.favor) || 0) + (r.favor || 0);
    if (r.box) me.loot = [...(me.loot || []), { id: nextId(world, 'box'), tier: r.box, label: `${r.box[0].toUpperCase()}${r.box.slice(1)} Box from ${job.who}`, ...(at.floor > 1 ? { floor: at.floor } : {}) }];
    tools.leaveMark(job.room, way.mark);
    pushFeed(me, { id: nextId(world, 'f'), at: now, kind: 'job', text: `✅ ${job.title}: done. ${way.done}`, gains: words(r) });
    pushTicker(world, { id: nextId(world, 't'), at: now, kind: 'milestone', text: `✅ ${me.name} finished “${job.title}” for ${job.who} in ${hoodOf(at)?.name || at.title}.` });
    return { ok: true, finished: way };
  };

  if (act_ === 'report') {
    if (!there) return no(`Go back to ${job.who} at ${at.title}.`);
    const ready = job.ways.filter((w) => w.kind !== 'bring' && progress(me, job, w).met);
    if (!ready.length) return no('It isn’t done yet.');
    return finish(ready.find((w) => w.id === act.way) || ready[0]);
  }
  const way = wayOf(job, String(act.way || ''));
  if (act_ === 'bring') {
    if (way?.kind !== 'bring' || !there) return no(`Take it to ${job.who} at ${at.title}.`);
    if (!progress(me, job, way).met) return no('You haven’t got enough of them.');
    tools.take(way.item, way.qty);
    return finish(way);
  }
  if (act_ === 'talk') {
    if (way?.kind !== 'talk') return no('That’s not something you can talk your way through.');
    if (progress(me, job, way).met) return no(`You’ve done that. Tell ${job.who}.`);
    if (me.roomId !== way.at) return no(`You have to be at ${getRoom(way.at).title}.`);
    const wait = (Number(e.nextTalkAt) || 0) - now;
    if (wait > 0) return no(`They’re not listening. Try again in ${Math.ceil(wait / 60000)} min.`);
    if (tools.nobody(way)) return no('There’s nobody here to talk to just now. They’ll be back.');
    const roll = tools.check(way);
    const said = `💬 ${way.label}: rolled ${roll.total} vs DC ${way.dc}.`;
    if (roll.success) {
      me.jobs = { ...me.jobs, [job.id]: { ...e, talked: way.id } };
      const calmed = way.calms ? tools.calm(way) : [];
      pushFeed(me, { id: nextId(world, 'f'), at: now, kind: 'job', text: `${said} It works.${calmed.length ? ` ${calmed.join(' and ')} ${calmed.length === 1 ? 'stands' : 'stand'} down, and nobody had to get hurt.` : ''} Go and tell ${job.who}, at ${at.title}.` });
    } else {
      me.jobs = { ...me.jobs, [job.id]: { ...e, nextTalkAt: now + TALK_AGAIN_MS } };
      const hurt = tools.hit();
      pushFeed(me, { id: nextId(world, 'f'), at: now, kind: 'job', text: `${said} ${way.fail}${hurt ? ` ${hurt}.` : ''} You can try again in ${Math.round(TALK_AGAIN_MS / 60000)} minutes, or do it another way.` });
    }
    return { ok: true, talked: roll.success };
  }
  return no('You can’t do that with a job.');
}

/** For the Game Master: what this crawler has promised, and how the finished ones went. */
export function jobsForGm(c) {
  return Object.keys(c?.jobs || {}).map((id) => JOB_BY_ID.get(id)).filter(Boolean).map((job) => {
    const { state, way } = jobState(c, job);
    return state === 'done' ? `Done for ${job.who}: ${job.title}. ${way?.done || ''}` : `Promised ${job.who}: ${job.title}. Ways: ${job.ways.map((w) => w.label).join('; ')}.${state === 'ready' ? ' It’s done, and they only have to go back and say so.' : ''}`;
  }).slice(-8);
}
