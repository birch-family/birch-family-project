// "Story so far": every exchange with the AI Game Master, kept whole, with the big moments in between.
// Pure: no DOM, no storage (that's story-store.js, on the host's computer).
//
// The world itself can't hold this. It is sent to every player on every change, so it only keeps the newest
// lines. The host copies each finished exchange out of it into the story before it's pushed off the end.

const BIG = new Set(['level', 'achievement', 'milestone']);
const isBig = (f) => BIG.has(f.kind) || /^👑|EMERGENCY EXTRACTION/u.test(String(f.text || ''));

/** A finished exchange with the GM, or null if it isn't one. */
function fromExchange(q) {
  const r = q?.status === 'done' ? q.resolution : null;
  if (!r?.narration) return null;
  return {
    id: q.id, at: Number(r.at) || Number(q.createdAt) || 0, room: q.roomId || '',
    ...(q.kind === 'outcome'
      ? { roll: { label: q.label || 'Roll', total: q.total, dc: q.difficulty, ok: !!q.success, ...(q.natural === 'max' ? { nat: 20 } : q.natural === 'min' ? { nat: 1 } : {}), ...(q.tier === 'longshot' ? { longshot: true } : {}) } }
      : { said: String(q.text || '') }),
    title: String(r.title || ''), reply: r.narration,
    ...(r.effectsSummary?.length ? { got: r.effectsSummary } : {}),
    ...(r.decision === 'ask-roll' ? { asks: true } : {}), ...(r.source === 'gm' ? { human: true } : {}),
  };
}

/** Everything the world still remembers of a crawler's story, oldest first. */
export function collectStory(world, crawlerId) {
  const talks = (world?.aiQueue || []).filter((q) => q.crawlerId === crawlerId).map(fromExchange).filter(Boolean);
  const big = (world?.crawlers?.[crawlerId]?.feed || []).filter(isBig).map((f) => ({ id: f.id, at: Number(f.at) || 0, big: String(f.text || '') }));
  return sortStory([...talks, ...big]);
}

/** Two entries are the same if they have the same number and the same moment: an old backup reuses numbers. */
export const storyKey = (e) => `${e.id}@${e.at}`;
const num = (e) => Number(/(\d+)$/.exec(e.id)?.[1]) || 0;
export const sortStory = (list) => [...list].sort((a, b) => a.at - b.at || num(a) - num(b));
export function mergeStory(...lists) {
  const by = new Map();
  for (const e of lists.flat()) if (e?.id) by.set(storyKey(e), e);
  return sortStory([...by.values()]);
}

export const STORY_PAGE = 30;
/** The `limit` entries just before the one with key `before` (or the newest), oldest first, and whether there are more. */
export function storyPage(entries, { before = '', limit = STORY_PAGE } = {}) {
  const at = before ? entries.findIndex((e) => storyKey(e) === before) : entries.length;
  const end = at < 0 ? entries.length : at;
  const start = Math.max(0, end - limit);
  return { entries: entries.slice(start, end), more: start > 0 };
}

/** Worth finding again: luck at either end, long shots that came off, and the big moments. */
export const isHighlight = (e) => !!e.big || !!e.roll?.nat || !!(e.roll?.longshot && e.roll.ok);

/** The whole thing as plain text, to keep or share. */
export function storyText(name, entries, { roomName = (id) => id } = {}) {
  const out = [`${name}: the story so far`, ''];
  let day = ''; let room = '';
  for (const e of entries) {
    const d = new Date(e.at); const today = d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
    if (today !== day) { day = today; room = ''; out.push(`== ${day} ==`, ''); }
    if (e.room && e.room !== room) { room = e.room; out.push(`-- ${roomName(room)} --`, ''); }
    if (e.big) { out.push(e.big, ''); continue; }
    if (e.said) out.push(`${name}: ${e.said}`);
    if (e.roll) out.push(`[${e.roll.label}: rolled ${e.roll.total}${e.roll.longshot ? ', needed a natural 20' : ` against ${e.roll.dc}`}${e.roll.nat ? `, NATURAL ${e.roll.nat}` : ''}: ${e.roll.ok ? 'success' : 'failure'}]`);
    out.push(`${e.title}: ${e.reply}`);
    if (e.got) out.push(`(${e.got.join(', ')})`);
    out.push('');
  }
  return out.join('\n');
}
