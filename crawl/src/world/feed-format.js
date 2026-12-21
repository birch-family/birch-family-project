// Turns a line of the Dungeon Feed into pieces the page can style: items, places, directions, damage,
// healing, rewards and rolls each stand out from the story around them.
// Pure: no DOM.

const DEGREE_WORDS = {
  crit: 'critical success', amazing: 'great success', success: 'success', near: 'just missed', fail: 'failed', major: 'failed badly', fumble: 'critical failure',
};
/** How a roll went, in words ("major" is the rules' name for a bad failure, which reads like a good thing). */
export const degreeWord = (deg) => DEGREE_WORDS[deg] || String(deg || '');

const PATTERNS = [
  ['roll', /\brolled \d+(?: vs (?:DC|Evade) \d+)?(?: \((?:critical success|great success|success|just missed|failed badly|failed|critical failure|crit|amazing|near|fail|major|fumble)\))?/gi],
  ['damage', /[−-]\s?\d+ HP\b|\b\d+ (?:dmg|damage)\b|\bCRITICAL MISS\b|\bEMERGENCY EXTRACTION\b/g],
  ['heal', /\+\s?\d+ HP\b/g],
  ['mana', /[+−-]\s?\d+ Mana\b/g],
  ['xp', /\+?\d+ XP\b|\bLevel \d+!/g],
  ['gold', /(?:[+−-]\s?)?\b\d+ Gold\b/g],
  ['favor', /(?:[+−-]\s?)?\b\d+ (?:AI )?Favor\b/g],
  ['dir', /\b(?:to|toward|towards|from|on|in|heading|going|go|head) (?:the |your )?(?:north|south)?(?:east|west|north|south)\b|\b(?:to|on) (?:the|your) (?:left|right)\b|\b(?:go|going|turn|head) (?:left|right)\b|\b(?:left|right)(?:-hand)? (?:fork|path|tunnel|passage|corridor|door|side)\b/gi],
];

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Names to look for, longest first so "Keen Longsword" beats "Longsword".
 * `named` is [{ type: 'item'|'place', id, name }].
 */
export function buildNameIndex(named) {
  const byName = new Map();
  for (const n of named) {
    const name = String(n?.name || '').trim();
    if (name.length >= 4 && !byName.has(name)) byName.set(name, n);
  }
  const names = [...byName.keys()].sort((a, b) => b.length - a.length);
  // A name has to stand alone: "Torch" isn't in "Torches".
  const re = names.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.map(esc).join('|')})(?![\\p{L}\\p{N}])`, 'gu') : null;
  return { byName, re };
}

/** `[{ t: 'text'|'item'|'place'|'roll'|…, text, id? }]`, which joined together is exactly the original text. */
export function segmentFeedText(text, index = null) {
  const s = String(text || '');
  const found = [];
  if (index?.re) for (const m of s.matchAll(index.re)) {
    const n = index.byName.get(m[0]);
    found.push({ at: m.index, text: m[0], t: n.type, id: n.id, rank: 0 });
  }
  PATTERNS.forEach(([t, re], i) => { for (const m of s.matchAll(re)) found.push({ at: m.index, text: m[0], t, rank: i + 1 }); });
  found.sort((a, b) => a.at - b.at || a.rank - b.rank);
  const out = [];
  let pos = 0;
  for (const f of found) {
    if (f.at < pos) continue; // already part of something
    if (f.at > pos) out.push({ t: 'text', text: s.slice(pos, f.at) });
    out.push({ t: f.t, text: f.text, ...(f.id ? { id: f.id } : {}) });
    pos = f.at + f.text.length;
  }
  if (pos < s.length) out.push({ t: 'text', text: s.slice(pos) });
  return out;
}

/** "Goblin Chopper hit you with Cleaver" for the message under the health bar. */
export function hurtText(hurt) {
  const by = Array.isArray(hurt?.by) ? hurt.by : [];
  const who = by.map((b) => (b.attack ? `${b.name} hit you with ${b.attack}` : `${b.name} hurt you`)).join(', then ');
  return `${who || 'You took damage'}${hurt?.extracted ? '. You went down and were dragged to a Safe Room' : ''}`;
}
