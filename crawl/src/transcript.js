// What's been said at the table, in order, so a player can scroll back on their phone ("💬 Chat"
// tab): an NPC's lines, the veteran's chat and the others following it, story cards (and the story
// their rolls unlock), System and GM messages. Things happen fast (two people talking at once, a
// card going by while you rolled): nothing said should be gone for good.
//
// One place works it out: after every change, compare the game before and after (state.js calls
// newLines). Only what the players were already shown goes in: never the GM's notes.

export const SAID_MAX = 60;   // lines the game keeps (phones keep their own longer copy)
const TEXT_MAX = 1200;

const clip = (t) => String(t || '').trim().slice(0, TEXT_MAX);

/** Where `before`'s last entry is in `after` (a list that only grows at the end and drops from the front). */
function newTail(before = [], after = []) {
  if (!before.length) return after;
  const last = JSON.stringify(before[before.length - 1]);
  for (let i = after.length - 1; i >= 0; i -= 1) if (JSON.stringify(after[i]) === last) return after.slice(i + 1);
  return after; // the whole list rolled over: all of it is new
}

/**
 * The lines one change added: [{ kind, who?, title?, text, tone? }].
 * kind: 'npc' (who = NPC id), 'vet' / 'act' (who = crawler id), 'card', 'system'.
 */
export function newLines(prev, next) {
  const out = [];
  // the veteran and the crawlers following it (party chat has ids)
  const seen = new Set((prev.chat || []).map((m) => m.id));
  for (const m of next.chat || []) {
    if (seen.has(m.id) || !clip(m.text)) continue;
    out.push({ kind: m.tone === 'vet' ? 'vet' : 'act', who: m.from || null, text: clip(m.text) });
  }
  // an NPC speaking at the table
  const t = next.table;
  if (t?.mode === 'npc' && t.npcId && clip(t.line) && (prev.table?.mode !== 'npc' || prev.table.npcId !== t.npcId || prev.table.line !== t.line)) {
    out.push({ kind: 'npc', who: t.npcId, text: clip(t.line) });
  }
  // a story card, and more of its story once the rolls are in
  const p = next.prompt;
  const was = prev.prompt;
  if (p && (!was || was.id !== p.id)) {
    const text = [p.text, p.question ? `❓ ${p.question}` : ''].filter(Boolean).join('\n\n');
    if (clip(text)) out.push({ kind: 'card', title: p.title || '', text: clip(text), tone: p.tone || null });
  } else if (p && was && p.text !== was.text && p.text.startsWith(was.text)) {
    const more = clip(p.text.slice(was.text.length));
    if (more) out.push({ kind: 'card', title: p.title || '', text: more, tone: p.tone || null });
  }
  // System messages, the GM's announcements, the floor clock
  for (const f of newTail(prev.feed, next.feed)) {
    if (clip(f.text) || f.title) out.push({ kind: 'system', title: String(f.title || '').slice(0, 80), text: clip(f.text) });
  }
  return out;
}

/** The game's transcript after a change: the new lines added (ids from the change's rev), capped. */
export function appendSaid(said, lines, rev, now) {
  if (!lines.length) return said;
  const last = said[said.length - 1];
  const fresh = lines
    .filter((l, i) => !(i === 0 && last && last.kind === l.kind && last.who === l.who && last.text === l.text))
    .map((l, i) => ({ id: `w${rev}.${i}`, t: now, ...l }));
  return fresh.length ? [...said, ...fresh].slice(-SAID_MAX) : said;
}

export const HEARD_MAX = 300; // lines a phone keeps for scrolling back (the game itself keeps SAID_MAX)
const heardKey = (e) => `${e.id}@${e.t}`; // ids restart with a new game; the time doesn't

/**
 * A phone's own copy of the transcript: what it had, plus anything new in the latest view, oldest
 * first. Lines the game has since dropped stay here, so nothing scrolls away while you read.
 */
export function mergeHeard(heard, incoming, max = HEARD_MAX) {
  const known = new Set(heard.map(heardKey));
  const fresh = (incoming || []).filter((e) => e && !known.has(heardKey(e)));
  if (!fresh.length) return heard;
  return [...heard, ...fresh].sort((a, b) => a.t - b.t).slice(-max);
}
