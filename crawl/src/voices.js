// The cast: which recorded voice says what. Pure, so the recording tool (crawl/voices.mjs) and the
// GM console agree on every clip's file name. Clips live in the private content folder's audio/,
// never in this repo.
//
//   📖 narrator  the read-aloud                       audio/<sceneId>-<n>.wav
//   💬 NPCs      each NPC's lines, one voice each      audio/npc-<npcId>-<n>.wav
//   📣 system    the System AI: messages, achievements, loot, nudges
//                                                     audio/announce-<id>.wav, ach-<id>, loot-<id>, nudge-<sceneId>-<n>
//   👑 boss      a boss arriving                       audio/boss-<monsterId>.wav
//   ⚔️ fight     the fight caller: short stingers      audio/sys-<what>.wav (SYSTEM_LINES)
//   🗨️ lines     everything else a card or a nudge says: autopilot's step cards (and the story
//                their rolls unlock), the System mid-fight, the answer to a rest, the scene's
//                nudges (the System's, or an NPC's line)  audio/line-<who>-<hash>.wav
//
// A line's file is named from who says it and its words (lineStem), not where it sits: the same
// words anywhere share one clip, the game finds the clip from the text it is about to show, and a
// line edited in the pack simply shows up as not recorded yet.
//
// A pack can recast any part: "voices": { "narrator": { "voice": "algenib", "style": "…" },
// "system": {…}, "fight": {…}, "boss": {…}, "npcs": { "<npcId>": { "voice": "…", "style": "…" } } }.
// Voices are Gemini TTS voice ids (GET /v1beta/voices); `style` is how to say it.

export const DEFAULT_CAST = {
  narrator: { voice: 'algenib', style: 'The narrator of a darkly funny dungeon-crawl game show, reading to friends around a table: gravelly, warm and theatrical, unhurried, with a deadpan beat before each punchline.' },
  system: { voice: 'laomedeia', style: 'The dungeon’s AI host: a gleeful, over-caffeinated game-show announcer who loves the ratings and finds the contestants’ suffering delightful. Bright, punchy, a little unhinged.' },
  fight: { voice: 'fenrir', style: 'A ringside fight announcer: excitable, high energy, short and punchy.' },
  boss: { voice: 'alnilam', style: 'A booming arena announcer introducing a monster: slow, commanding, menacing.' },
};

/** Voices handed out to NPCs the pack doesn't cast, in order (none of them the main cast). */
export const NPC_POOL = ['puck', 'en-us-zali', 'sadachbia', 'kore', 'en-us-knox', 'achernar', 'umbriel', 'gacrux', 'en-us-zeno', 'callirrhoe', 'en-us-storyteller-2', 'achird'];

/** Short stingers the System or the fight caller says over the cards (generic: no adventure text). */
export const SYSTEM_LINES = {
  'sys-fight': ['fight', 'Fight! Fight! Fight!'],
  'sys-ambush': ['fight', 'Ambush! You got the jump on them!'],
  'sys-round-over': ['fight', 'And that’s the round! Here’s the damage.'],
  'sys-fight-over': ['fight', 'And it’s over! Catch your breath, crawlers.'],
  'sys-boss-down': ['fight', 'The boss is down! The crowd goes wild!'],
  'sys-crawler-down': ['fight', 'Oh no! A crawler is down! Somebody help them!'],
  'sys-rest-denied': ['system', 'Rest? Now? Absolutely not. The audience would riot.'],
  'sys-reward': ['system', 'Ooh, presents! The sponsors love you!'],
};

/** Words as the game compares them: trimmed, whitespace collapsed. */
const norm = (t) => String(t || '').replace(/\s+/g, ' ').trim();
/** Text with a {placeholder} is filled in at play time (a name, a round): it can't be pre-recorded. */
export const isTemplate = (t) => /\{\w+\}/.test(String(t || ''));

/**
 * The clip name for a line, from who says it ('system', 'narrator' or an NPC id) and its words:
 * line-<who>-<8 hex digits> (FNV-1a of the words). Stable, file-name safe, the same on every screen.
 */
export function lineStem(who, text) {
  let x = 0x811c9dc5;
  for (const ch of norm(text)) { x ^= ch.codePointAt(0); x = Math.imul(x, 0x01000193) >>> 0; }
  return `line-${String(who || 'system').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${x.toString(16).padStart(8, '0')}`;
}

/** The app's own System lines (rest answers, the GM's stock nudge), recorded like the pack's lines.
 *  Each is copied from where the game says it; a test checks they still match. */
export const STOCK_LINES = [
  'Keep moving, crawlers. The floor won’t wait.',
  'Not in the middle of a fight!',
  'There’s no time for that. Keep moving.',
  'Everyone’s already fit to go. There’s no time for that: keep moving.',
];

export function castFor(pack) {
  const v = pack?.voices || {};
  const cast = {};
  for (const role of Object.keys(DEFAULT_CAST)) cast[role] = { ...DEFAULT_CAST[role], ...(v[role] || {}) };
  const taken = new Set(Object.values(cast).map((c) => c.voice));
  const pool = NPC_POOL.filter((x) => !taken.has(x));
  cast.npcs = {};
  let n = 0;
  for (const npc of pack?.npcs || []) {
    const own = v.npcs?.[npc.id] || {};
    const voice = own.voice || pool[n++ % pool.length];
    cast.npcs[npc.id] = { voice, style: own.style || `${npc.name}${npc.description ? `, ${npc.description}` : ''}. Speak in character, natural and expressive.` };
  }
  return cast;
}

/**
 * Every clip the pack could use: [{ stem, role, voice, style, text }]. `role` is narrator, system,
 * fight, boss or npc:<id>. Recording skips stems that already have a file.
 */
/**
 * The card when a scene's story is done and its map has a way out (autopilot): look around, then
 * walk out. One wording per scene, so it can be recorded like the pack's own lines.
 * @param {object} scene the pack's scene (with grid.exits)
 * @param {(id: string) => string | undefined} titleOf a scene's title
 */
export function exploreText(scene, titleOf) {
  const exits = (scene?.grid?.exits || []).filter((e) => e && typeof e.to === 'string');
  const labels = exits.map((e) => String(e.label || 'the way out'));
  const where = labels.length <= 1 ? labels.join('') : `${labels.slice(0, -1).join(', ')} or ${labels.at(-1)}`;
  const on = exits.length === 1 && titleOf(exits[0].to) ? ` to ${titleOf(exits[0].to)}` : '';
  return `Take a look around, heal up and sort your gear${scene?.saferoom ? ', and rest if you like' : ''}. When you’re ready, walk through ${where} (move your token there on your Map tab) and everyone goes on${on}.`;
}

export function clipPlan(pack) {
  const cast = castFor(pack);
  const out = [];
  const add = (stem, role, part, text) => { const t = String(text || '').trim(); if (t) out.push({ stem, role, voice: part.voice, style: part.style, text: t }); };
  for (const s of pack?.scenes || []) (s.readAloud || []).forEach((p, i) => add(`${s.id}-${i}`, 'narrator', cast.narrator, p));
  for (const npc of pack?.npcs || []) (npc.lines || []).forEach((l, i) => add(`npc-${npc.id}-${i}`, `npc:${npc.id}`, cast.npcs[npc.id], l));
  for (const a of pack?.announcements || []) add(`announce-${a.id}`, 'system', cast.system, [a.title, a.text].filter(Boolean).join('. '));
  for (const a of pack?.achievements || []) add(`ach-${a.id}`, 'system', cast.system, `New achievement! ${a.title}. ${a.text || ''}`);
  for (const b of pack?.lootBoxes || []) add(`loot-${b.id}`, 'system', cast.system, `You got a ${b.name}!`);
  for (const m of pack?.monsters || []) if (m.boss) add(`boss-${m.id}`, 'boss', cast.boss, `${m.boss.title || 'Boss'}: ${m.name}! ${m.boss.intro || ''}`);
  for (const [stem, [role, text]] of Object.entries(SYSTEM_LINES)) add(stem, role, cast[role], text);
  // lines named by their words (see lineStem): one clip per voice and wording
  const seen = new Set(out.map((c) => c.stem));
  const line = (who, text) => {
    const t = norm(text);
    const npc = who !== 'system' && who !== 'narrator' ? cast.npcs[who] : null;
    if (!t || isTemplate(t) || (who !== 'system' && who !== 'narrator' && !npc)) return;
    const stem = lineStem(who, t);
    if (seen.has(stem)) return;
    seen.add(stem);
    add(stem, npc ? `npc:${who}` : who, npc || cast[who], t);
  };
  for (const s of pack?.scenes || []) {
    for (const b of s.beats || []) {
      const a = b.auto;
      if (!a || (a.do ?? b.do)?.narrate) continue; // read-aloud steps are the narrator's paragraphs
      for (const x of [a, ...(a.cases || [])]) { line('system', x.text); line('system', x.ask); }
      for (const t of a.reveal || []) line('system', t.text);
    }
    for (const e of s.encounters || []) for (const g of e.guide || []) line('system', g.say);
    for (const x of s.nudges || []) x.npc ? line(x.npc, x.line) : line('system', x.text);
    if (s.rest) { line('system', s.rest.say); if (s.rest.npc) line(s.rest.npc, s.rest.line); }
    if (s.grid?.exits?.length) line('system', exploreText(s, (id) => pack.scenes.find((x) => x.id === id)?.title));
  }
  for (const t of STOCK_LINES) line('system', t);
  return out;
}
