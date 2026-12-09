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
  for (const s of pack?.scenes || []) (s.nudges || []).forEach((x, i) => { if (!x.npc && x.text) add(`nudge-${s.id}-${i}`, 'system', cast.system, x.text); });
  for (const [stem, [role, text]] of Object.entries(SYSTEM_LINES)) add(stem, role, cast[role], text);
  return out;
}
