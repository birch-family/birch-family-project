// What the AI Game Master remembers. Pure: no DOM, no clock of its own.
//
// It used to see the last eight lines of a crawler's feed and nothing else, so a running joke lasted about
// four prompts, and it could see what had happened to a room but not who did it. It gets four things now:
//   1. the last few exchanges with this crawler, word for word;
//   2. the headlines of the ones before that;
//   3. a short list of things worth keeping, which it writes itself (the "remember" effect), plus the
//      natural 20s and 1s, which the engine writes down for it;
//   4. what was done in this room, and by whom.

const clean = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
export const MEMORY_MAX = 20;
export const MOMENTS_MAX = 14;

/** Keep something about this crawler. The same subject again replaces what was there, so a story can move on. */
export function remember(c, { about, text, at, roomId = '' }) {
  const said = clean(text, 160);
  if (!said) return null;
  const key = clean(about, 40).toLowerCase() || said.slice(0, 40).toLowerCase();
  const kept = { about: key, text: said, at, roomId };
  c.memory = [...(c.memory || []).filter((m) => m.about !== key), kept].slice(-MEMORY_MAX);
  return kept;
}

/** The best and worst luck a crawler has had with the GM. */
export function noteMoment(c, q, title) {
  if (q?.natural !== 'max' && q?.natural !== 'min') return;
  c.moments = [...(c.moments || []), { at: q.resolution?.at || q.createdAt, roomId: q.roomId, text: clean(`Natural ${q.natural === 'max' ? '20' : '1'}: ${title}. They tried: ${q.aiPlan?.promptText || q.label || 'something'}`, 200) }].slice(-MOMENTS_MAX);
}

const settled = (world) => (world.aiQueue || []).filter((q) => q.status === 'done' && q.resolution?.narration);
const rolled = (q) => (q.kind === 'outcome' ? { roll: q.label, total: q.total, needed: q.difficulty, ...(q.natural === 'max' ? { natural: 20 } : q.natural === 'min' ? { natural: 1 } : {}), worked: !!q.success } : {});

/** This crawler's talks with the GM: the latest in full, and the headlines of those before. */
export function talksWith(world, crawlerId, { full = 6, headlines = 20 } = {}) {
  const mine = settled(world).filter((q) => q.crawlerId === crawlerId);
  const at = Math.max(0, mine.length - full);
  return {
    latest: mine.slice(at).map((q) => ({ ...(q.kind === 'outcome' ? rolled(q) : { playerSaid: clean(q.text, 300) }), youSaid: `${q.resolution.title}: ${clean(q.resolution.narration, 340)}` })),
    earlier: mine.slice(Math.max(0, at - headlines), at).filter((q) => q.resolution.decision !== 'ask-roll').map((q) => `${q.resolution.title}: ${clean(q.resolution.narration, 90)}`),
  };
}

/** What crawlers have done in a room, newest last, each with the name of whoever did it. */
export function deedsIn(world, roomId, { max = 6, mine = '' } = {}) {
  return settled(world).filter((q) => q.roomId === roomId && q.resolution.decision !== 'ask-roll').slice(-max)
    .map((q) => ({ who: q.crawlerId === mine ? `${q.crawlerName} (this crawler)` : q.crawlerName, what: `${q.resolution.title}: ${clean(q.resolution.narration, 130)}` }));
}

const ago = (ms) => (ms < 5_400_000 ? `${Math.max(1, Math.round(ms / 60_000))} min ago` : ms < 129_600_000 ? `${Math.round(ms / 3_600_000)} h ago` : `${Math.round(ms / 86_400_000)} days ago`);
/** The marks left in a room, saying who left each one. */
export function marksIn(rt, myName, now) {
  return (rt?.storyNotes || []).map((text) => {
    const info = (rt.storyInfo || []).find((x) => x.text === text);
    return `${text} [${info?.by ? `done by ${info.by === myName ? `${myName}, this crawler` : `${info.by}, NOT this crawler`}, ${ago(now - info.at)}` : 'nobody knows who did it, so don’t blame this crawler'}]`;
  });
}

/**
 * For saves from before this was kept: work out who left the unsigned marks, where only one crawler could
 * have, and pick the lucky and unlucky moments out of what the save still remembers. Changes the world.
 */
export function backfillMemory(world) {
  const past = settled(world);
  for (const [roomId, rt] of Object.entries(world.rooms || {})) {
    const known = new Set((rt?.storyInfo || []).map((x) => x.text));
    const unsigned = (rt?.storyNotes || []).filter((t) => !known.has(t));
    if (!unsigned.length) continue;
    const by = past.filter((q) => q.roomId === roomId && (q.resolution.effectsSummary || []).some((e) => /Room Note/.test(e)));
    if (by.length < unsigned.length || new Set(by.map((q) => q.crawlerId)).size !== 1) continue;
    rt.storyInfo = [...(rt.storyInfo || []), ...unsigned.map((text) => ({ text, by: by[0].crawlerName, at: by.at(-1).resolution.at }))].slice(-6);
  }
  for (const c of Object.values(world.crawlers || {})) {
    if (!c || Array.isArray(c.moments)) continue;
    c.moments = [];
    for (const q of past) if (q.crawlerId === c.id && q.kind === 'outcome') noteMoment(c, q, q.resolution.title);
  }
  return world;
}
