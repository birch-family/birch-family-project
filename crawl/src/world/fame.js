// Popularity, from Floor Two on: who's watching, what they liked, and what it gets you.
// Pure: no DOM, no clock of its own, no dice.
//
// The books switch viewers on when Floor Two opens, and leave a game master to decide what they enjoy.
// Our answer is one idea: **the audience likes what it hasn't seen**. A win is worth `hype`. Hype turns into
// views, some of those viewers stay as followers, and followers are what open fan boxes and interviews.
// It never makes anyone hit harder.

export const FAME_FROM_FLOOR = 2;

/** Ways to win, as the audience sees them. Worked out from what the weapon is (kit/parts.js families) or did. */
export const STYLES = {
  blade: ['🗡️', 'Blades'], haft: ['🪓', 'Axes and hammers'], blunt: ['🏏', 'Blunt objects'], pole: ['🔱', 'Long weapons'], shot: ['🏹', 'From a distance'],
  magic: ['✨', 'Magic'], fists: ['👊', 'Bare hands'], element: ['🔥', 'Burning, freezing and the rest'], stunt: ['🎬', 'Wild ideas'], talk: ['🗣️', 'Talking'], gadget: ['🔧', 'Homemade gear'],
};
const FAMILY_STYLE = { blade: 'blade', haft: 'haft', blunt: 'blunt', shield: 'blunt', light: 'blunt', pole: 'pole', gun: 'shot', bow: 'shot', thrown: 'shot', wand: 'magic', lash: 'pole', fist: 'fists' };
export const styleOfFamily = (family) => FAMILY_STYLE[family] || 'fists';

/** Follower counts that open a fan box, and the box each one is. */
export const FAN_MILESTONES = [
  { at: 1000, tier: 'bronze', name: 'Bronze Fan Box' },
  { at: 5000, tier: 'silver', name: 'Silver Fan Box' },
  { at: 20000, tier: 'silver', name: 'Silver Fan Box' },
  { at: 60000, tier: 'gold', name: 'Gold Fan Box' },
  { at: 150000, tier: 'gold', name: 'Gold Fan Box' },
  { at: 400000, tier: 'gold', name: 'Gold Fan Box' },
];
/** How long the fans take to vote. The books say thirty hours; a family game can't wait that long. */
export const FAN_VOTE_MS = 3 * 3600 * 1000;

const RANKS = [[0, 'Unknown'], [1000, 'Somebody'], [5000, 'Rising star'], [20000, 'Fan favorite'], [60000, 'Famous'], [150000, 'Household name'], [400000, 'Legend']];

export const hasFame = (c) => !!c?.fame;
export const newFame = () => ({ views: 0, followers: 0, favorites: 0, acts: [], kinds: {}, felled: {}, boxes: 0, log: [], hotAt: 0, hot: 0 });
const num = (n) => Math.max(0, Math.round(Number(n) || 0));

/** Read a fame record that may have come out of an old save or lost its empty lists on the way through Firebase. */
export function fameOf(c) {
  const f = c?.fame || {};
  return { ...newFame(), ...f, acts: Array.isArray(f.acts) ? f.acts : [], log: Array.isArray(f.log) ? f.log : [], kinds: f.kinds && typeof f.kinds === 'object' ? f.kinds : {}, felled: f.felled && typeof f.felled === 'object' ? f.felled : {} };
}

/** 1234 → "1,234"; 45600 → "45.6K". */
export function crowd(n) {
  const v = num(n);
  if (v < 10000) return v.toLocaleString('en-US');
  const [k, s] = v < 1e6 ? [v / 1e3, 'K'] : [v / 1e6, 'M'];
  return `${k < 100 ? Math.floor(k * 10) / 10 : Math.floor(k)}${s}`;
}

/** What people call you, how many stars that is, and where the next step is. */
export function fameRank(followers) {
  const n = num(followers);
  const i = RANKS.findLastIndex(([at]) => n >= at);
  const next = RANKS[i + 1] || null;
  return { rank: i, name: RANKS[i][1], next: next ? { at: next[0], name: next[1], pct: Math.min(100, Math.floor(((n - RANKS[i][0]) / (next[0] - RANKS[i][0])) * 100)) } : null };
}

/** How many are watching this minute: a share of your followers, and a crowd that gathers after something good and drifts off. */
export function watchingNow(fame, now) {
  if (!fame) return 0;
  const cooled = num(fame.hot) * 0.5 ** (Math.max(0, now - num(fame.hotAt)) / (10 * 60 * 1000));
  return Math.round(num(fame.followers) * 0.04 + cooled);
}

/**
 * How exciting a win was, and why, in words for the player. `act` says what happened:
 * { style, boss: false|true|'floor', crit, stunt, hpLeft (0..1), tier (danger 1–5), roams }.
 */
export function hypeOf(c, act) {
  const f = fameOf(c); const why = []; let hype = 1;
  const add = (n, text) => { hype += n; why.push(text); };
  const recent = f.acts.slice(-6); const same = recent.filter((s) => s === act.style).length;
  if (act.style && !f.kinds[act.style]) add(2, 'a new way to win');
  else if (recent.length >= 2 && !same) add(1, 'a change of style');
  if (act.boss) add(act.boss === 'floor' ? 12 : act.roams ? 9 : 7, act.boss === 'floor' ? 'the floor boss!' : 'a boss');
  if (act.stunt) add(2, 'a wild idea');
  if (act.crit) add(1, 'a natural 20');
  if (act.hpLeft <= 0.25) add(2, 'by the skin of your teeth');
  if (act.tier >= 4) add(1, 'a dangerous place');
  // The same thing again: half as exciting each time it turns up in your last few wins, down to a fifth.
  let dull = act.boss || act.stunt ? 1 : Math.max(0.2, 0.5 ** Math.max(0, same - 1));
  if (dull < 1) why.push(same > 3 ? 'they’ve seen that a lot lately' : 'they’ve seen that before');
  const beaten = num(f.felled[act.foe]);
  if (act.foe && beaten) { const again = Math.max(0.1, 0.4 ** beaten); if (again < dull) { dull = again; why.length = 0; } why.push('you’ve beaten this one before'); }
  hype *= dull * (1 + 0.1 * Math.max(-3, Math.min(6, Number(act.cha) || 0)));
  return { hype: Math.max(0.1, Math.round(hype * 10) / 10), why };
}

/** Viewers for an amount of hype. More followers bring more, but each one brings less than the last. */
export const viewsFor = (hype, followers) => Math.round(hype * (900 + 55 * Math.sqrt(num(followers))));
export const followersFor = (hype, views) => Math.round(views * (0.05 + Math.min(0.07, hype * 0.007)));

/**
 * Put a moment in front of the audience: changes c.fame and returns what it was worth. `label` is what the
 * log calls it.
 */
export function perform(c, { hype, label = '', style = '', foe = '', why = [] }, now) {
  const f = c.fame = fameOf(c);
  const views = viewsFor(hype, f.followers); const followers = followersFor(hype, views); const favorites = Math.round(followers * Math.min(0.2, hype * 0.015));
  f.views += views; f.followers += followers; f.favorites += favorites;
  f.hot = Math.round(watchingNow({ ...f, followers: 0 }, now) + views * 0.3); f.hotAt = now;
  if (style) { f.acts = [...f.acts, style].slice(-6); f.kinds = { ...f.kinds, [style]: num(f.kinds[style]) + 1 }; }
  if (foe) { const kept = Object.entries(f.felled).filter(([k]) => k !== foe).slice(-59); f.felled = { ...Object.fromEntries(kept), [foe]: num(f.felled[foe]) + 1 }; }
  if (label) f.log = [...f.log, { at: now, label: String(label).slice(0, 90), views, followers, why: why.slice(0, 3).join(', ') }].slice(-12);
  return { views, followers, favorites };
}

/** The next fan box this crawler's followers have earned, or null. */
export function fanBoxDue(c) {
  const f = fameOf(c); const m = FAN_MILESTONES[f.boxes];
  return m && f.followers >= m.at ? m : null;
}

const hashOf = (s) => { let n = 2166136261; for (const ch of String(s)) n = Math.imul(n ^ ch.charCodeAt(0), 16777619); n ^= n >>> 15; n = Math.imul(n, 2246822507); return (n ^ (n >>> 13)) >>> 0; };

/** Three prizes for the fans to choose from: one that suits how this crawler wins, one to be seen in, one to survive on. */
export function fanChoices(c, tier, seed) {
  const f = fameOf(c); const best = Object.entries(f.kinds).sort((a, b) => b[1] - a[1])[0]?.[0] || 'blade';
  const weapon = {
    bronze: { blade: 'nine-cleaver', haft: 'sprinkler-mace', blunt: 'rock-candy-club', pole: 'harpoon', shot: 'shortbow', magic: 'mana-potion', fists: 'thorn-gloves' },
    silver: { blade: 'hedge-machete', haft: 'sprinkler-mace', blunt: 'hockey-stick', pole: 'harpoon', shot: 'harpoon', magic: 'forecast-wand', fists: 'thorn-gloves' },
    gold: { blade: 'ribbon-saber', haft: 'encore-axe', blunt: 'encore-axe', pole: 'boom-pole', shot: 'spotlight-bow', magic: 'forecast-wand', fists: 'lead-apron' },
  }[tier];
  const show = { bronze: ['party-sash', 'hi-vis-vest', 'celebrity-shades'], silver: ['vip-lanyard', 'celebrity-shades', 'sequin-jacket'], gold: ['winners-crown', 'golden-mic-pin', 'press-badge'] }[tier];
  const live = { bronze: ['green-room-tonic', 'oven-gloves', 'steel-clogs'], silver: ['varsity-jacket', 'lunch-tray-shield', 'race-ski-boots'], gold: ['lead-apron', 'race-ski-boots', 'conductor-cap'] }[tier];
  const own = new Set((c.inventory || []).map((s) => s.itemId));
  const from = (list, k) => { const fresh = list.filter((id) => !own.has(id)); const l = fresh.length ? fresh : list; return l[hashOf(`${seed}${k}`) % l.length]; };
  const out = [weapon[best] && !own.has(weapon[best]) ? weapon[best] : from(Object.values(weapon), 'w'), from(show, 's'), from(live, 'l')];
  return out.map((id, i) => (out.indexOf(id) === i ? id : 'green-room-tonic'));
}

/**
 * How the vote stands, as whole percentages that add up to 100. Campaigning for a prize moves it, more with
 * Charisma, so the one you want usually wins but never certainly. The count grows as the vote goes on.
 */
export function fanVote(box, now) {
  const n = box.options.length;
  const weight = box.options.map((id, i) => 20 + (hashOf(`${box.id}|${id}|${i}`) % 30) + (box.pick === i ? 34 + 5 * Math.max(-2, Math.min(6, Number(box.cha) || 0)) : 0));
  const total = weight.reduce((a, b) => a + b, 0);
  const pct = weight.map((w) => Math.round((w / total) * 100)); pct[n - 1] = 100 - pct.slice(0, -1).reduce((a, b) => a + b, 0);
  const done = now >= box.opensAt; const part = Math.max(0.03, Math.min(1, 1 - (box.opensAt - now) / FAN_VOTE_MS));
  return { done, pct, votes: Math.round((box.voters || 500) * part), winner: pct.indexOf(Math.max(...pct)) };
}
