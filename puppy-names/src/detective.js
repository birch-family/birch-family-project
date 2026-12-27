// Pure Connection Detective & Show Script Engine for Golden Puppy Names.
// Discovers exact overlaps, shared/close nicknames, multi-hop wordplay links
// (e.g. Hazel -> Hazelnut -> Nut <- Butternut <- Buttercup), and shared themes
// across all 4 anonymous lists—while strictly keeping Act 1 clues spoiler-free!

import { LISTS, cleanName, normalizeKey } from './logic.js';

// Curated golden-retriever girl name knowledge table: nicknames, wordplay hops, and themes.
// Even names outside this dictionary are analyzed dynamically via stem/suffix/sound rules!
const NAME_TRAITS = {
  hazel: { nicknames: ['haze', 'hazie', 'hazelnut', 'nut'], hops: { nut: 'Hazelnut → Nut' }, themes: ['nutty', 'autumn', 'nature'] },
  buttercup: { nicknames: ['butter', 'butters', 'butternut', 'nut', 'cupcake'], hops: { nut: 'Butternut → Nut', butter: 'Butter' }, themes: ['nutty', 'flower', 'sweet', 'golden'] },
  peanut: { nicknames: ['pea', 'nut', 'nutty', 'nutter'], hops: { nut: 'Pea-nut → Nut' }, themes: ['nutty', 'sweet'] },
  chestnut: { nicknames: ['chessie', 'nut', 'nutty'], hops: { nut: 'Chest-nut → Nut' }, themes: ['nutty', 'autumn', 'nature'] },
  pecan: { nicknames: ['pea', 'nut', 'nutty'], hops: { nut: 'Sweet Nut' }, themes: ['nutty', 'sweet', 'autumn'] },
  almond: { nicknames: ['allie', 'nut', 'nutty'], hops: { nut: 'Toasted Nut' }, themes: ['nutty', 'sweet'] },
  walnut: { nicknames: ['wally', 'nut'], hops: { nut: 'Wal-nut → Nut' }, themes: ['nutty', 'nature'] },
  pistachio: { nicknames: ['stache', 'nut'], hops: { nut: 'Pistachio Nut' }, themes: ['nutty', 'sweet'] },
  coco: { nicknames: ['cocoa', 'coconut', 'nut'], hops: { nut: 'Coconut → Nut' }, themes: ['nutty', 'sweet'] },
  cocoa: { nicknames: ['coco', 'coconut', 'nut'], hops: { nut: 'Coconut → Nut' }, themes: ['nutty', 'sweet'] },

  sunny: { nicknames: ['sun', 'sunshine', 'sunbeam', 'sunbun'], themes: ['sunshine', 'golden'] },
  sunshine: { nicknames: ['sunny', 'sun', 'shine'], themes: ['sunshine', 'golden'] },
  goldie: { nicknames: ['gold', 'golden', 'gogo'], themes: ['sunshine', 'golden'] },
  marigold: { nicknames: ['mari', 'goldie', 'gold'], hops: { goldie: 'Mari-gold → Goldie' }, themes: ['flower', 'golden', 'sunshine'] },
  amber: { nicknames: ['amby', 'bee', 'glow'], themes: ['golden', 'autumn', 'gem'] },
  autumn: { nicknames: ['audie', 'tummy'], themes: ['autumn', 'golden', 'nature'] },
  summer: { nicknames: ['sum', 'sunny'], hops: { sunny: 'Summer → Sunny' }, themes: ['sunshine', 'nature'] },
  aurora: { nicknames: ['rory', 'dawn'], themes: ['sunshine', 'royal'] },
  stella: { nicknames: ['star', 'ellie', 'ella'], themes: ['sunshine', 'royal'] },
  luna: { nicknames: ['lu', 'lulu', 'moon'], themes: ['sunshine', 'nature'] },
  nova: { nicknames: ['novie', 'star'], themes: ['sunshine'] },
  skye: { nicknames: ['sky', 'blue'], themes: ['sunshine', 'nature'] },

  honey: { nicknames: ['hun', 'hunny', 'honeybun', 'bee'], hops: { bee: 'Honey → Honeybee' }, themes: ['sweet', 'golden'] },
  'honey bee': { nicknames: ['honey', 'bee', 'hunny'], hops: { bee: 'Honey Bee → Bee' }, themes: ['sweet', 'golden', 'nature'] },
  maple: { nicknames: ['mays', 'syrup', 'sweetie'], themes: ['sweet', 'autumn', 'nature', 'golden'] },
  waffles: { nicknames: ['waff', 'waffie', 'syrup'], themes: ['sweet', 'golden'] },
  biscuit: { nicknames: ['bizzy', 'bisk', 'cookie'], themes: ['sweet', 'golden'] },
  cookie: { nicknames: ['cook', 'kiki', 'crumb'], themes: ['sweet'] },
  mochi: { nicknames: ['mo', 'momo', 'squish'], themes: ['sweet'] },
  muffin: { nicknames: ['muff', 'finny'], themes: ['sweet'] },
  peaches: { nicknames: ['peach', 'peachy', 'pea'], themes: ['sweet', 'fruity', 'golden'] },
  clementine: { nicknames: ['clem', 'clemmie', 'tiny'], themes: ['fruity', 'sweet', 'golden'] },
  ginger: { nicknames: ['ginny', 'gigi', 'snap'], themes: ['sweet', 'autumn', 'golden'] },
  cinnamon: { nicknames: ['cinna', 'minnie', 'spice'], themes: ['sweet', 'autumn'] },
  pumpkin: { nicknames: ['pumps', 'kinny', 'pie'], themes: ['sweet', 'autumn', 'golden'] },
  nugget: { nicknames: ['nuggie', 'nugs', 'gold'], hops: { gold: 'Gold Nugget' }, themes: ['sweet', 'golden'] },
  olive: { nicknames: ['ollie', 'liv', 'livvy'], themes: ['fruity', 'nature'] },
  berry: { nicknames: ['bear', 'berrie'], themes: ['fruity', 'sweet'] },
  sugar: { nicknames: ['shug', 'sweetie'], themes: ['sweet'] },
  caramel: { nicknames: ['cara', 'mel', 'melly'], themes: ['sweet', 'golden'] },
  toffee: { nicknames: ['toff', 'fifi'], themes: ['sweet', 'golden'] },
  chai: { nicknames: ['chacha', 'spice'], themes: ['sweet', 'autumn'] },
  latte: { nicknames: ['lottie', 'bean'], themes: ['sweet'] },

  daisy: { nicknames: ['daze', 'dais', 'dee'], themes: ['flower', 'sunshine'] },
  poppy: { nicknames: ['pops', 'pip', 'pop'], themes: ['flower', 'spunky'] },
  lily: { nicknames: ['lil', 'lulu', 'lils'], themes: ['flower'] },
  rose: { nicknames: ['rosie', 'ro', 'rosey'], hops: { rosie: 'Rose → Rosie' }, themes: ['flower'] },
  rosie: { nicknames: ['rose', 'ro', 'rosey'], hops: { rosie: 'Rosie' }, themes: ['flower'] },
  clover: { nicknames: ['clo', 'clove', 'lucky'], themes: ['flower', 'nature'] },
  willow: { nicknames: ['willie', 'lo', 'lulu'], themes: ['nature'] },
  juniper: { nicknames: ['june', 'junie', 'pip'], themes: ['nature', 'fruity'] },
  ivy: { nicknames: ['ive', 'vee'], themes: ['nature', 'flower'] },
  violet: { nicknames: ['vi', 'lettie'], themes: ['flower'] },
  iris: { nicknames: ['iri', 'ri'], themes: ['flower'] },
  flora: { nicknames: ['flo', 'flossie'], themes: ['flower', 'nature'] },
  magnolia: { nicknames: ['maggie', 'nola', 'lia'], hops: { maggie: 'Magnolia → Maggie' }, themes: ['flower'] },
  maggie: { nicknames: ['mags', 'maggie'], themes: ['classic'] },
  meadow: { nicknames: ['mimi', 'doe'], themes: ['nature'] },
  aspen: { nicknames: ['penny', 'azzy'], hops: { penny: 'As-pen → Penny' }, themes: ['nature', 'autumn'] },
  penny: { nicknames: ['pen', 'penny', 'peppa'], themes: ['golden', 'classic'] },
  penelope: { nicknames: ['penny', 'nellie', 'poppy'], hops: { penny: 'Penelope → Penny', poppy: 'Penelope → Poppy' }, themes: ['classic', 'royal'] },

  bella: { nicknames: ['bell', 'belle', 'ellie'], hops: { bell: 'Bella → Bell', ellie: 'Bella → Ellie' }, themes: ['royal', 'classic'] },
  belle: { nicknames: ['bell', 'bella', 'ellie'], hops: { bell: 'Belle → Bell', ellie: 'Belle → Ellie' }, themes: ['royal', 'classic'] },
  ellie: { nicknames: ['el', 'elle', 'ellie'], themes: ['classic'] },
  eleanor: { nicknames: ['ellie', 'nora', 'elle'], hops: { ellie: 'Eleanor → Ellie' }, themes: ['royal', 'classic'] },
  pearl: { nicknames: ['pearlie', 'pea'], themes: ['gem', 'classic'] },
  ruby: { nicknames: ['ru', 'roo', 'rubes'], themes: ['gem', 'classic'] },
  opal: { nicknames: ['opie', 'pal'], themes: ['gem'] },
  sadie: { nicknames: ['sade', 'dee'], themes: ['classic', 'spunky'] },
  winnie: { nicknames: ['win', 'winn', 'pooh'], themes: ['classic', 'sweet'] },
  piper: { nicknames: ['pip', 'pipes', 'pippa'], hops: { pip: 'Piper → Pip' }, themes: ['spunky'] },
  scout: { nicknames: ['scoutie', 'scoot'], themes: ['spunky', 'nature'] },
  georgia: { nicknames: ['geo', 'gigi', 'peach'], hops: { peach: 'Georgia → Georgia Peach' }, themes: ['classic', 'fruity'] },
  charlie: { nicknames: ['char', 'lottie', 'chuck'], themes: ['spunky', 'classic'] },
  charlotte: { nicknames: ['charlie', 'lottie'], hops: { charlie: 'Charlotte → Charlie' }, themes: ['royal', 'classic'] },
  molly: { nicknames: ['moll', 'momo'], themes: ['classic'] },
  chloe: { nicknames: ['clo', 'coco'], themes: ['classic'] },
  lucy: { nicknames: ['lu', 'lulu', 'luce'], themes: ['classic', 'sunshine'] },
  lola: { nicknames: ['lo', 'lulu'], themes: ['spunky', 'classic'] },
  bailey: { nicknames: ['bails', 'bay', 'bee'], themes: ['classic', 'golden'] },
  zoey: { nicknames: ['zo', 'zuzu'], themes: ['spunky'] },
  zoe: { nicknames: ['zo', 'zuzu'], themes: ['spunky'] },
  millie: { nicknames: ['mills', 'mimi'], themes: ['classic'] },
  phoebe: { nicknames: ['bee', 'feebs'], hops: { bee: 'Phoe-be → Bee' }, themes: ['spunky', 'sunshine'] },
  beatrice: { nicknames: ['bea', 'bee', 'trixie'], hops: { bee: 'Beatrice → Bee' }, themes: ['royal', 'classic'] },
  pennylane: { nicknames: ['penny', 'laney'], themes: ['classic'] },
};

const THEME_META = {
  nutty: {
    label: 'The Nutty Nickname Club',
    emoji: '🥜',
    tease: 'More than one list secretly sneaks into the nutty-nickname corner — cozy, crunchy, and just right for a golden puppy.',
  },
  sweet: {
    label: 'Sweet Bakery & Kitchen Treats',
    emoji: '🍯',
    tease: 'Somebody was definitely hungry while writing their list. Several of these smell like a bakery.',
  },
  flower: {
    label: 'The Sunlit Flower Garden',
    emoji: '🌼',
    tease: 'Your family is clearly picturing a golden puppy frolicking through a blooming meadow — multiple lists planted flower names.',
  },
  golden: {
    label: 'Pure Golden Glow',
    emoji: '✨',
    tease: 'Multiple lists leaned right into the warm, glowing color of a retriever’s coat.',
  },
  sunshine: {
    label: 'Sunshine & Sky Vibes',
    emoji: '☀️',
    tease: 'Bright, cheerful sky-and-sunshine energy showed up across the family lists.',
  },
  nature: {
    label: 'Woodland & Outdoor Explorers',
    emoji: '🌿',
    tease: 'A bunch of picks sound ready for forest trails, backyard adventures, and crisp fresh air.',
  },
  autumn: {
    label: 'Cozy Autumn Sweater Weather',
    emoji: '🍁',
    tease: 'Several picks feel like crisp October leaves, cinnamon air, and cozy golden-hour walks.',
  },
  fruity: {
    label: 'Orchard & Sweet Fruit Picks',
    emoji: '🍑',
    tease: 'Sweet orchard-fresh fruit flavors popped up across more than one person’s list.',
  },
  gem: {
    label: 'Sparkling Treasures & Gems',
    emoji: '💎',
    tease: 'More than one family member picked a sparkling treasure worthy of a prized pup.',
  },
  royal: {
    label: 'Storybook Princess Energy',
    emoji: '👑',
    tease: 'This puppy may be treated like royalty. Storybook charm showed up across the lists.',
  },
  spunky: {
    label: 'Spunky Playful Sidekicks',
    emoji: '🐾',
    tease: 'Some of these names already sound like they are chasing a tennis ball.',
  },
  classic: {
    label: 'Timeless Beloved Classics',
    emoji: '💛',
    tease: 'Warm, timeless girl dog names that feel instantly like family appeared across the lists.',
  },
};

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function makeRng(seed) {
  let s = (Number(seed) || 1337) >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

/** Derive automatic nickname candidates even for uncommon names not in NAME_TRAITS. */
export function inferNicknames(rawName) {
  const key = normalizeKey(rawName);
  const out = new Set();
  if (!key) return [];
  const entry = NAME_TRAITS[key];
  if (entry?.nicknames) {
    for (const n of entry.nicknames) out.add(n);
  }
  const compact = key.replace(/\s+/g, '');
  if (compact.includes('nut')) out.add('nut');
  if (compact.includes('gold')) out.add('goldie');
  if (compact.includes('sun')) out.add('sunny');
  if (compact.includes('bell')) out.add('bell');
  if (compact.includes('rose')) out.add('rosie');
  if (compact.includes('bee')) out.add('bee');
  if (compact.includes('peach')) out.add('peach');
  if (compact.includes('berry')) out.add('berry');
  if (compact.includes('butter')) out.add('butter');
  if (compact.includes('honey')) out.add('honey');
  // Diminutive stem (e.g. Rosie -> rose, Penny -> pen, Pippa -> pip)
  if (compact.length >= 5 && (compact.endsWith('ie') || compact.endsWith('ey'))) {
    out.add(compact.slice(0, -2));
  } else if (compact.length >= 4 && compact.endsWith('y')) {
    out.add(compact.slice(0, -1));
  }
  if (compact.length >= 5) {
    const first3 = compact.slice(0, 3);
    if (!['the', 'and', 'for'].includes(first3)) out.add(first3);
  }
  // Remove exact self if it's the only thing, keep self if another name maps to it
  return [...out];
}

export function inferThemes(rawName) {
  const key = normalizeKey(rawName);
  const out = new Set();
  if (!key) return [];
  const entry = NAME_TRAITS[key];
  if (entry?.themes) {
    for (const t of entry.themes) out.add(t);
  }
  const compact = key.replace(/\s+/g, '');
  if (/nut|almond|pecan|cashew|acorn/.test(compact)) out.add('nutty');
  if (/sun|star|sky|moon|aurora|dawn|ray/.test(compact)) out.add('sunshine');
  if (/gold|amber|honey|butter|maple|ginger|saffron|marigold/.test(compact)) out.add('golden');
  if (/rose|daisy|lily|poppy|petal|bloom|blossom|clover|violet|iris|flora|tulip|peony|buttercup/.test(compact)) out.add('flower');
  if (/cookie|cake|muffin|waffle|biscuit|sugar|sweet|brownie|fudge|caramel|toffee|cupcake|donut|cinnamon|mochi|honey|syrup/.test(compact)) out.add('sweet');
  if (/peach|berry|apple|cherry|plum|mango|olive|clementine|lemon|kiwi/.test(compact)) out.add('fruity');
  if (/willow|birch|aspen|fern|meadow|river|brook|autumn|maple|juniper|cedar|clover|hazel/.test(compact)) out.add('nature');
  if (/pearl|ruby|opal|jade|amber|jewel|diamond|topaz/.test(compact)) out.add('gem');
  return [...out];
}

function hopLabelFor(rawName, nick) {
  const key = normalizeKey(rawName);
  const custom = NAME_TRAITS[key]?.hops?.[nick];
  if (custom) return custom;
  const capNick = nick.charAt(0).toUpperCase() + nick.slice(1);
  if (key === nick) return `"${capNick}"`;
  return `${cleanName(rawName)} → "${capNick}"`;
}

/** Reads a hop chain aloud: "Hazel → Hazelnut → Nut" becomes "Hazel… Hazelnut… Nut." */
function spokenHops(rawName, nick) {
  const steps = hopLabelFor(rawName, nick).split('→').map((s) => s.replace(/["()]/g, '').trim()).filter(Boolean);
  const name = cleanName(rawName);
  if (steps[0]?.toLowerCase() !== name.toLowerCase()) steps.unshift(name);
  return `${steps.join(', ')}.`;
}

const countWord = (n) => ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'][n] || String(n);

export const WELCOME_TITLE = 'Somewhere in Here Is Her Name';
/** The most names one connection shows; Act 1 counts must match what Act 3 reveals. */
export const MAX_NODES = 8;
const FINALE_NARRATION = 'Somewhere out there is a puppy who doesn’t know it yet, but one of these names is hers. Sleep on it. The right one will still be here in the morning.';

const KIND_LABEL = { nickname: 'A Shared Nickname', theme: 'A Shared Theme', wordplay: 'A Play on Words', exact: 'A Perfect Match' };
const KIND_QUESTION = {
  nickname: 'Which names could shrink down to that?',
  theme: 'Which of your own picks might belong here?',
  wordplay: 'Say a few of your favorites out loud. Do you hear it?',
  exact: 'Which name do you think more than one of you chose?',
};
const KIND_MOOD = { nickname: 'playful', theme: 'outdoors', wordplay: 'curious', exact: 'together' };

export const clueKicker = (kind, index, total) => `Clue ${index + 1} of ${total} · ${KIND_LABEL[kind] || KIND_LABEL.theme}`;
export const couchQuestionFor = (kind) => KIND_QUESTION[kind] || KIND_QUESTION.theme;
export const moodForKind = (kind) => KIND_MOOD[kind] || KIND_MOOD.theme;

/**
 * Strictly scrubs any actual entered name from an Act 1 spoiler-free clue string!
 * Ensures neither Gemini nor any offline template can accidentally leak a real name
 * before the family says they are ready for the reveal.
 */
export function sanitizeClueText(text, forbiddenNames) {
  let out = String(text || '').trim();
  if (!out || !Array.isArray(forbiddenNames) || !forbiddenNames.length) return out;
  // Sort longest first so multi-word names are masked before single words
  const sorted = [...new Set(forbiddenNames.map(cleanName).filter((n) => n.length >= 3))]
    .sort((a, b) => b.length - a.length);
  for (const name of sorted) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`\\b${escaped}s?\\b`, 'gi');
    out = out.replace(re, 'a mystery name');
  }
  return out;
}

function activeListEntries(listsMap) {
  const ordered = [];
  const seen = new Set();
  for (const m of LISTS) {
    if (listsMap && Array.isArray(listsMap[m.id])) {
      ordered.push([m.id, listsMap[m.id]]);
      seen.add(m.id);
    }
  }
  for (const [id, arr] of Object.entries(listsMap || {})) {
    if (!seen.has(id) && Array.isArray(arr)) {
      ordered.push([id, arr]);
      seen.add(id);
    }
  }
  return ordered;
}

/**
 * Collects all entered names from every family & special-guest list, strips owner
 * identities completely, and shuffles them into a single anonymous parade deck.
 */
export function shuffleAnonymousParade(listsMap, { seed = null } = {}) {
  const raw = [];
  for (const [, items] of activeListEntries(listsMap)) {
    for (const item of items) {
      const cleaned = cleanName(item);
      const key = normalizeKey(cleaned);
      if (cleaned && key) raw.push({ name: cleaned, key });
    }
  }
  const actualSeed = seed ?? hashString(raw.map((r) => r.key).join('|') || 'puppy');
  const rng = makeRng(actualSeed);
  // Fisher-Yates shuffle
  const shuffled = [...raw];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  // Count total occurrences and track 1st / 2nd / 3rd / 4th appearance in the parade
  const totals = new Map();
  for (const item of shuffled) totals.set(item.key, (totals.get(item.key) || 0) + 1);
  const seen = new Map();
  return shuffled.map((item, idx) => {
    const occ = (seen.get(item.key) || 0) + 1;
    seen.set(item.key, occ);
    return {
      index: idx,
      name: item.name,
      key: item.key,
      occurrence: occ,
      totalMatches: totals.get(item.key) || 1,
    };
  });
}

/**
 * Builds an anonymous representation of all non-empty lists ("List A", "List B", … in shuffled order)
 * safe to send to Gemini or copy into chat so no owner identities (Dad/Mom/Boy/Girl/Guests) leak.
 */
export function buildAnonymousBuckets(listsMap, { seed = null } = {}) {
  const nonEmpty = activeListEntries(listsMap)
    .map(([, arr]) => arr.map(cleanName).filter(Boolean))
    .filter((arr) => arr.length > 0);
  const actualSeed = seed ?? hashString(nonEmpty.flat().join('|') || 'buckets');
  const rng = makeRng(actualSeed);
  const copy = [...nonEmpty];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  return copy.map((names, i) => ({
    bucket: i < letters.length ? `List ${letters[i]}` : `List ${i + 1}`,
    names,
  }));
}

/**
 * Rich built-in Connection Detective (runs instantly offline or as a fallback/companion to Gemini).
 * Produces a complete 3-Act Couch Show Plan across any number of core + special-guest lists.
 */
export function buildLocalShowPlan(listsMap, { seed = null } = {}) {
  const allNames = [];
  const entriesByKey = new Map();
  const listEntries = activeListEntries(listsMap);
  const totalLists = Math.max(1, listEntries.filter(([, arr]) => arr.length > 0).length || listEntries.length);

  for (const [listId, arr] of listEntries) {
    for (const raw of arr) {
      const name = cleanName(raw);
      const key = normalizeKey(name);
      if (!name || !key) continue;
      allNames.push(name);
      let entry = entriesByKey.get(key);
      if (!entry) {
        entry = { key, name, listCount: 0, listIds: new Set() };
        entriesByKey.set(key, entry);
      }
      if (!entry.listIds.has(listId)) {
        entry.listIds.add(listId);
        entry.listCount += 1;
      }
    }
  }

  const entries = [...entriesByKey.values()];
  const totalEntries = allNames.length;
  const paradeDeck = shuffleAnonymousParade(listsMap, { seed });

  const exactOverlaps = entries
    .filter((e) => e.listCount >= 2)
    .sort((a, b) => b.listCount - a.listCount || a.name.localeCompare(b.name));

  // 1. Discover cross-list nickname bridges (only bridges connecting 2+ distinct names across 2+ lists!)
  const nickBuckets = new Map();
  for (const entry of entries) {
    for (const nick of inferNicknames(entry.name)) {
      let arr = nickBuckets.get(nick);
      if (!arr) { arr = []; nickBuckets.set(nick, arr); }
      arr.push(entry);
    }
  }

  const nicknameLinks = [];
  const usedNickPairs = new Set();
  const priorityNicks = ['nut', 'goldie', 'bee', 'rosie', 'bell', 'ellie', 'penny', 'peach', 'sunny', 'butter', 'poppy', 'pip', 'charlie', 'maggie', 'honey', 'berry'];
  const sortedNicks = [...nickBuckets.entries()].sort((a, b) => {
    const ia = priorityNicks.indexOf(a[0]);
    const ib = priorityNicks.indexOf(b[0]);
    const pa = ia === -1 ? 999 : ia;
    const pb = ib === -1 ? 999 : ib;
    if (pa !== pb) return pa - pb;
    return b[0].length - a[0].length;
  });

  for (const [nick, everyone] of sortedNicks) {
    if (everyone.length < 2) continue;
    const group = everyone.slice(0, MAX_NODES);
    // Must span at least 2 different family lists
    const allLists = new Set();
    for (const g of group) for (const id of g.listIds) allLists.add(id);
    if (allLists.size < 2) continue;
    // Avoid trivial 3-letter prefix collisions when a curated nickname exists
    if (nick.length <= 3 && !priorityNicks.includes(nick)) continue;
    const sig = group.map((g) => g.key).sort().join('|');
    if (usedNickPairs.has(sig)) continue;
    usedNickPairs.add(sig);

    const capNick = nick.charAt(0).toUpperCase() + nick.slice(1);
    const specialNut = nick === 'nut';
    nicknameLinks.push({
      id: `nick-${nick}`,
      kind: 'nickname',
      emoji: specialNut ? '🥜' : '🏷️',
      bridgeLabel: specialNut ? 'Little "Nut"' : `"${capNick}"`,
      clueTitle: specialNut ? 'The Secret Little Nut' : nicknameLinks.length % 2 ? `Somebody Answers to "${capNick}"` : `They’d Come Running to "${capNick}"`,
      clueNarration: specialNut
        ? `${countWord(group.length)} completely different names. One very silly nickname. Somehow they could ${group.length === 2 ? 'both' : 'all'} end up being called Little Nut.`
        : nicknameLinks.length % 2
          ? `Nicknames have a way of finding each other. ${countWord(group.length)} of your names could ${group.length === 2 ? 'both' : 'all'} become "${capNick}" on a sleepy morning.`
          : `Picture calling her in from the yard. ${countWord(group.length)} different names on your lists could turn into the same nickname: "${capNick}".`,
      walkthroughNarration: specialNut
        ? `Remember Little Nut? Here is how we got there. ${group.map((g) => spokenHops(g.name, nick)).join(' ')}`
        : `Here is how they come home to "${capNick}". ${group.map((g) => spokenHops(g.name, nick)).join(' ')}`,
      nodes: group.map((g) => ({
        name: g.name,
        hop: hopLabelFor(g.name, nick),
        count: g.listCount,
      })),
    });
    if (nicknameLinks.length >= 3) break;
  }

  // 2. Discover cross-list theme clusters
  const themeBuckets = new Map();
  for (const entry of entries) {
    for (const theme of inferThemes(entry.name)) {
      let arr = themeBuckets.get(theme);
      if (!arr) { arr = []; themeBuckets.set(theme, arr); }
      arr.push(entry);
    }
  }

  const themeLinks = [];
  const sortedThemes = [...themeBuckets.entries()]
    .map(([themeId, group]) => {
      const listsCovered = new Set();
      for (const g of group) for (const id of g.listIds) listsCovered.add(id);
      return { themeId, group, listsCount: listsCovered.size };
    })
    .filter((t) => t.group.length >= 2 && t.listsCount >= 2)
    .sort((a, b) => b.listsCount - a.listsCount || b.group.length - a.group.length);

  for (const t of sortedThemes.slice(0, 3)) {
    const meta = THEME_META[t.themeId] || {
      label: t.themeId,
      emoji: '✨',
      tease: 'A fun shared theme popped up across multiple lists.',
    };
    const picked = t.group.slice(0, MAX_NODES);
    themeLinks.push({
      id: `theme-${t.themeId}`,
      kind: 'theme',
      emoji: meta.emoji,
      bridgeLabel: meta.label,
      clueTitle: meta.label,
      clueNarration: `${meta.tease} ${countWord(picked.length)} names, from ${t.listsCount} different lists, belong together here.`,
      walkthroughNarration: `These are the names that share it. ${picked.map((g) => `${g.name}.`).join(' ')}`,
      nodes: picked.map((g) => ({
        name: g.name,
        hop: meta.label,
        count: g.listCount,
      })),
    });
  }

  // 3. Fun wordplay / sound pattern clue (e.g., sweet "-y/-ie" call-out endings or double letters)
  const wordplayLinks = [];
  const doubleLetter = entries.filter((e) => /([a-z])\1/i.test(e.name));
  const doubleLists = new Set();
  for (const e of doubleLetter) for (const id of e.listIds) doubleLists.add(id);
  if (doubleLetter.length >= 3 && doubleLists.size >= 2) {
    const picked = doubleLetter.slice(0, MAX_NODES);
    wordplayLinks.push({
      id: 'wordplay-double-letters',
      kind: 'wordplay',
      emoji: '✨',
      bridgeLabel: 'Double-Letter Charm',
      clueTitle: 'Something Hides in the Spelling',
      clueNarration: `Look closely at how they’re spelled. ${countWord(picked.length)} of your names have a double letter tucked inside, the kind that makes a name fun to say out loud.`,
      walkthroughNarration: `Say these ones slowly and you’ll hear it. ${picked.map((g) => `${g.name}.`).join(' ')}`,
      nodes: picked.map((g) => ({
        name: g.name,
        hop: 'Double letter',
        count: g.listCount,
      })),
    });
  } else {
    const endingY = entries.filter((e) => /(y|ie)$/i.test(e.name));
    if (endingY.length >= 3) {
      const picked = endingY.slice(0, MAX_NODES);
      wordplayLinks.push({
        id: 'wordplay-ie-ending',
        kind: 'wordplay',
        emoji: '🎵',
        bridgeLabel: 'Sweet "-ie / -y" Endings',
        clueTitle: 'Names You Can Call Across a Field',
        clueNarration: `Names that end in a bright "ee" carry a long way outdoors. Without comparing notes, you picked ${picked.length} of them.`,
        walkthroughNarration: `Imagine calling each of these across the grass. ${picked.map((g) => `${g.name}.`).join(' ')}`,
        nodes: picked.map((g) => ({
          name: g.name,
          hop: '"-ee" ending',
          count: g.listCount,
        })),
      });
    }
  }

  // 4. Exact overlap mystery tease (never spoils the names!)
  const exactConnections = exactOverlaps.length
    ? [{
        id: 'exact-overlaps',
        kind: 'exact',
        emoji: '🏆',
        bridgeLabel: 'Perfect Matches',
        clueTitle: exactOverlaps[0].listCount >= totalLists && totalLists >= 2
          ? 'One Name Is on Every List'
          : exactOverlaps.length === 1 ? 'Great Minds Sniff Alike' : `${exactOverlaps.length} Perfect Matches`,
        clueNarration: exactOverlaps[0].listCount >= totalLists && totalLists >= 2
          ? `This one is worth sitting up for. Out of all ${totalEntries} picks, there is a name that every single person chose. ${exactOverlaps.length > 1 ? `And ${exactOverlaps.length - 1} more turned up on at least two lists.` : ''}`.trim()
          : `Nobody compared notes. And still, ${exactOverlaps.length === 1 ? 'one name was' : `${exactOverlaps.length} names were`} written down by more than one person, letter for letter.`,
        walkthroughNarration: `Here are the names more than one of you chose. ${exactOverlaps.slice(0, MAX_NODES).map((e) => `${e.name}, on ${e.listCount} lists.`).join(' ')} Nobody peeked, and you found each other anyway.`,
        nodes: exactOverlaps.slice(0, MAX_NODES).map((e) => ({
          name: e.name,
          hop: e.listCount >= totalLists && totalLists >= 2 ? `All ${totalLists} lists! 🏆` : `${e.listCount} lists ⭐`,
          count: e.listCount,
          totalLists,
        })),
      }]
    : [{
        id: 'exact-none',
        kind: 'exact',
        emoji: '💫',
        bridgeLabel: 'All One of a Kind',
        clueTitle: 'Every Name Is One of a Kind',
        clueNarration: `Here is a quiet surprise. No two people wrote down the same name, so there are ${entries.length} completely different ideas in this room.`,
        walkthroughNarration: `No exact matches, and that is a good problem to have. The nicknames and themes you share are a lovely place to start a shortlist.`,
        nodes: entries.slice(0, 5).map((e) => ({
          name: e.name,
          hop: 'Unique contender',
          count: 1,
        })),
      }];

  // The exact matches are the biggest surprise, so they close each act.
  const connections = [
    ...nicknameLinks,
    ...themeLinks,
    ...wordplayLinks,
    ...exactConnections,
  ].map((conn) => ({ ...conn, photoMood: conn.photoMood || moodForKind(conn.kind) }));

  // Build Act 1 spoiler-free mystery slides
  const clueSlides = [
    {
      id: 'welcome',
      kind: 'welcome',
      emoji: '🐾',
      kicker: 'Act One · The Clues',
      title: WELCOME_TITLE,
      narration: `Get cozy, everyone. There are ${totalEntries} names tucked away here, and nobody has said a single one out loud. Before we do, let’s look at what they secretly have in common.`,
      mysteryCount: totalEntries,
      bridgeLabel: `${totalEntries} Secret Picks Locked`,
      connectionId: null,
    },
    ...connections.map((conn, idx) => ({
      id: `clue-${conn.id}`,
      kind: conn.kind,
      emoji: conn.emoji,
      kicker: clueKicker(conn.kind, idx, connections.length),
      title: sanitizeClueText(conn.clueTitle, allNames),
      narration: sanitizeClueText(conn.clueNarration, allNames),
      couchQuestion: couchQuestionFor(conn.kind),
      photoMood: conn.photoMood,
      mysteryCount: conn.nodes.length,
      bridgeLabel: sanitizeClueText(conn.bridgeLabel, allNames),
      connectionId: conn.id,
    })),
  ];

  return {
    source: 'local',
    totalLists,
    totalEntries,
    uniqueCount: entries.length,
    intermissionPrompt: `Those are all the clues. Stretch, top up your drinks, and settle back in. Are you ready to hear the names?`,
    paradeIntro: `All ${totalEntries} names, one at a time, in no particular order. Listen for the one that makes you smile.`,
    paradeOutro: `That’s every one of them. Now let’s go back to those clues, and see which names were hiding behind each.`,
    finaleNarration: FINALE_NARRATION,
    clueSlides,
    paradeDeck,
    connections,
  };
}
