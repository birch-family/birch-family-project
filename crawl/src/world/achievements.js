// The System's achievements: jokes that sometimes come with a box. Pure data and one check.
// `when(c, x)` looks at a crawler after something has happened to them. x: { found(floor), cleared, items, worn }.
// To add one, add a row. Ids are kept in saves, so don't change one that's out there.

const n = (v) => Number(v) || 0;
const atRank = (c, rank) => (c.skills || []).some((s) => n(s.rank) >= rank);
const roll = (c) => c.lastRollEvent || {};

export const ACHIEVEMENTS = [
  { id: 'first-kill', icon: '🩸', name: 'First Blood (Not Yours)', text: 'You won a fight. The other party has left a one-star review.', box: 'bronze', when: (c) => n(c.kills) >= 1 },
  { id: 'kills-25', icon: '🧹', name: 'Pest Control', text: 'Twenty-five down. You could put it on a van.', box: 'bronze', when: (c) => n(c.kills) >= 25 },
  { id: 'kills-100', icon: '💯', name: 'Triple Digits', text: 'A hundred monsters would like a word. They can’t have one.', box: 'silver', when: (c) => n(c.kills) >= 100 },
  { id: 'level-2', icon: '⬆️', name: 'You Leveled Up!', text: 'Three stat points, just for you. If you’ve not been to the Registry yet, they’ve been put somewhere safe, where you can’t have them.', when: (c) => n(c.level) >= 2 },
  { id: 'level-5', icon: '🖐️', name: 'High Five', text: 'Level five. Your mother would be proud and very, very worried.', box: 'bronze', when: (c) => n(c.level) >= 5 },
  { id: 'level-10', icon: '🔟', name: 'Two Whole Digits', text: 'Level ten. People have started stepping aside in corridors.', box: 'silver', when: (c) => n(c.level) >= 10 },
  { id: 'extracted', icon: '🚑', name: 'That Doesn’t Count', text: 'You nearly died and were carried out by the collar. We’ve all agreed not to mention it. We’ve all seen it.', when: (c) => !!c.lastHurt?.extracted || n(c.rescues) > 0 },
  { id: 'crit', icon: '🎯', name: 'Meant To Do That', text: 'A natural 20. Look surprised and you’ll ruin it.', when: (c) => !!roll(c).crit },
  { id: 'fumble', icon: '🍌', name: 'Slapstick', text: 'A natural 1. The slow-motion replay is excellent.', when: (c) => !!roll(c).fumble },
  { id: 'close-call', icon: '😬', name: 'One Hit From the Credits', text: 'You won a fight on your very last scraps of health. Eat something.', box: 'bronze', when: (c, x) => x.cleared && n(c.hp) > 0 && n(c.hp) <= n(c.maxHp) * 0.15 },
  { id: 'boss-1', icon: '👑', name: 'Under New Management', text: 'You beat a boss. The neighborhood is quieter, and a bit messier.', when: (c) => (c.bossLog || []).length >= 1 },
  { id: 'boss-5', icon: '🏰', name: 'Regime Change', text: 'Five different bosses. The rest have started a group chat.', box: 'silver', when: (c) => (c.bossLog || []).length >= 5 },
  { id: 'boss-10', icon: '⚜️', name: 'Nobody’s Boss', text: 'Ten different bosses. At this point it’s them who should be paying to see you.', box: 'gold', when: (c) => (c.bossLog || []).length >= 10 },
  { id: 'landlord', icon: '🔑', name: 'Security Deposit', text: 'You beat the Landlord, and you’re not getting it back.', when: (c) => (c.bossLog || []).includes('the-landlord') },
  { id: 'producer', icon: '🎬', name: 'Creative Differences', text: 'You beat the Executive Producer live on air. The ratings were incredible. He’d have loved it.', box: 'gold', when: (c) => (c.bossLog || []).includes('executive-producer') },
  { id: 'ice-cream', icon: '🍦', name: 'Brain Freeze', text: 'You beat the Ice Cream Man. The tune has stopped. You’ll hum it for the rest of your life.', box: 'gold', when: (c) => (c.bossLog || []).includes('ice-cream-man') },
  { id: 'places-20', icon: '🥾', name: 'Just Looking, Thanks', text: 'Twenty places explored. You’ve touched something in every one.', box: 'bronze', when: (c) => (c.discovered || []).length >= 20 },
  { id: 'places-60', icon: '🧭', name: 'Getting Your Steps In', text: 'Sixty places. Your boots have filed a complaint.', box: 'silver', when: (c) => (c.discovered || []).length >= 60 },
  { id: 'floor-one-all', icon: '🗺️', name: 'Every Last Corner', text: 'You’ve stood in every room on Floor One. Why? No, really. We have a bet on.', box: 'gold', when: (c, x) => x.found(1) },
  { id: 'gold-100', icon: '💰', name: 'Loose Change', text: 'A hundred gold. Enough for twenty bowls of soup, and you know it.', when: (c) => n(c.gold) >= 100 },
  { id: 'gold-500', icon: '🏦', name: 'Nouveau Riche', text: 'Five hundred gold. Please stop jingling.', box: 'bronze', when: (c) => n(c.gold) >= 500 },
  { id: 'skill-5', icon: '📈', name: 'Ten Thousand Swings', text: 'A skill at Rank 5. You’re not lucky any more. You’re good.', box: 'bronze', when: (c) => atRank(c, 5) },
  { id: 'workshop', icon: '🔧', name: 'Warranty Void', text: 'You changed something into something worse, for somebody else.', when: (c, x) => x.items.some((i) => i?.modded) },
  { id: 'dressed', icon: '🧥', name: 'Dressed for the Occasion', text: 'Something on your head, body and feet. Clothes! At last, a professional.', when: (c, x) => ['head', 'torso', 'feet'].every((s) => x.worn.has(s)) },
  { id: 'party', icon: '🤝', name: 'Friends, Apparently', text: 'You joined a party. Statistically, one of you is the funny one.', when: (c) => !!c.partyId },
  { id: 'downstairs', icon: '⬇️', name: 'Going Down', text: 'You took the stairs of your own free will. The cameras are on. Fix your hair.', box: 'silver', when: (c) => (c.descents || []).some((d) => !d.fell) },
  { id: 'fell', icon: '🕳️', name: 'The Other Way Down', text: 'The floor left before you did. You arrived on the next one at speed.', when: (c) => (c.descents || []).some((d) => d.fell) },
  { id: 'floor-three', icon: '🌆', name: 'Outside, Technically', text: 'You’ve reached Floor Three. That’s a sky. Please don’t look for the edges, it embarrasses it.', box: 'silver', when: (c) => (c.descents || []).some((d) => d.floor === 3) },
  { id: 'became', icon: '📝', name: 'Name, Race, Occupation', text: 'You filled in a form and came out somebody else. Most people need years, and a divorce.', box: 'silver', when: (c) => !!(c.raceId && c.classId) },
  { id: 'job-1', icon: '📋', name: 'Gainfully Employed', text: 'You did what you said you’d do, for somebody who asked nicely. There’s no category for that. We’ve had to make one.', when: (c) => Object.values(c.jobs || {}).some((j) => j?.done) },
  { id: 'job-talk', icon: '🕊️', name: 'Use Your Words', text: 'You finished a job by talking. Nobody was hit. The producers have asked if you’re feeling all right.', box: 'bronze', when: (c) => Object.values(c.jobs || {}).some((j) => j?.done && j.talked) },
  { id: 'job-8', icon: '🧾', name: 'References Available', text: 'Eight jobs done. People have started saying your name in kitchens, warmly.', box: 'gold', when: (c) => Object.values(c.jobs || {}).filter((j) => j?.done).length >= 8 },
  { id: 'duel-won', icon: '🤺', name: 'Nothing Personal', text: 'You beat another crawler in a fair duel. Now you have to go on being friends.', box: 'bronze', when: (c) => n(c.duels?.won) >= 1 },
  { id: 'duel-lost', icon: '🩹', name: 'A Learning Experience', text: 'You lost a duel. What you learned is that they’re better at it.', when: (c) => n(c.duels?.lost) >= 1 },
  { id: 'mayor', icon: '🎩', name: 'Ten Terms, Actually', text: 'You beat the Mayor. There’ll be a by-election. You’re not on the ballot, but people have been writing you in.', box: 'gold', when: (c) => (c.bossLog || []).includes('the-mayor') },
  { id: 'fans-1000', icon: '📣', name: 'A Following', text: 'A thousand people care what you do next. No pressure. Some pressure.', when: (c) => n(c.fame?.followers) >= 1000 },
  { id: 'fans-60000', icon: '🏟️', name: 'Sold Out', text: 'You’d fill a stadium. They’d all want to see you trip.', box: 'silver', when: (c) => n(c.fame?.followers) >= 60000 },
  { id: 'versatile', icon: '🎭', name: 'Range', text: 'You’ve won five completely different ways. The audience has stopped guessing, and started betting.', box: 'silver', when: (c) => Object.keys(c.fame?.kinds || {}).length >= 5 },
  { id: 'on-tv', icon: '🛋️', name: 'As Seen on TV', text: 'You gave an interview and nobody was hurt. The bar was low, and you cleared it.', when: (c) => (c.shows || []).length >= 1 },
  { id: 'biscuit', icon: '🍪', name: 'Good Boy (Any Gender, Any Species)', text: 'You ate something that was clearly meant for a dog. You feel… bigger?', when: (c) => !!c.growth },
];
export const ACHIEVEMENT_BY_ID = new Map(ACHIEVEMENTS.map((a) => [a.id, a]));

/** Achievements this crawler has just earned: the ones that hold and that they don't have yet. */
export function newlyEarned(c, x) {
  const have = new Set((c.achievements || []).map((a) => a.id));
  return ACHIEVEMENTS.filter((a) => !have.has(a.id) && a.when(c, x));
}
