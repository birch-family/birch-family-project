// The narrator's pure helpers: cutting read-aloud text into speakable pieces, and picking the
// best deep male English voice from the ones this computer has. narrator.js does the speaking.
//
// Only voices installed on this computer are offered (localService), so the adventure's text is
// never sent to a speech service on the internet.

export const NARRATION_DEFAULTS = { voiceURI: '', rate: 0.9, pitch: 0.85, showOnTv: true };

/** Clamp saved settings to sensible ranges. */
export function cleanSettings(s) {
  const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);
  return {
    voiceURI: typeof s?.voiceURI === 'string' ? s.voiceURI : '',
    rate: num(s?.rate, 0.5, 1.5, NARRATION_DEFAULTS.rate),
    pitch: num(s?.pitch, 0.3, 1.5, NARRATION_DEFAULTS.pitch),
    showOnTv: s?.showOnTv !== false,
  };
}

/**
 * Split a paragraph into pieces of at most `max` characters, at sentence ends where possible,
 * then at commas, then between words. Browsers cut off or stall on very long utterances, and
 * short pieces let Stop act at once.
 */
export function splitForSpeech(text, max = 220) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  // sentences: end punctuation, maybe a closing quote or bracket, then a space
  const sentences = clean.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)\s*/g)?.map((s) => s.trim()).filter(Boolean) || [clean];
  const pieces = [];
  for (const s of sentences) {
    if (s.length <= max) { pieces.push(s); continue; }
    let rest = s;
    while (rest.length > max) {
      const window = rest.slice(0, max);
      let cut = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '), window.lastIndexOf(': '), window.lastIndexOf(' — '));
      cut = cut > max * 0.4 ? cut + 1 : window.lastIndexOf(' ');
      if (cut <= 0) cut = max;
      pieces.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) pieces.push(rest);
  }
  // join neighbours that fit together, so the voice doesn't pause after every short sentence
  const out = [];
  for (const p of pieces) {
    const last = out[out.length - 1];
    if (last && last.length + 1 + p.length <= max && !/[!?…]["'”’]?$/.test(last)) out[out.length - 1] = `${last} ${p}`;
    else out.push(p);
  }
  return out;
}

/**
 * A paragraph as the narrator says it: the text (whitespace tidied), its spoken pieces, and the
 * character where each piece starts. The TV gets the text and these positions to stay in step.
 */
export function speechPlan(paragraph, max = 220) {
  const pieces = splitForSpeech(paragraph, max);
  const starts = [];
  let pos = 0;
  for (const p of pieces) { starts.push(pos); pos += p.length + 1; }
  return { text: pieces.join(' '), pieces, starts };
}

/** The words of a text with their character positions, for the TV to fade in one at a time. */
export const wordRanges = (text) => [...String(text || '').matchAll(/\S+/g)].map((m) => ({ word: m[0], start: m.index, end: m.index + m[0].length }));

/** About how many characters a voice says per second at a given rate (1 = normal). */
export const charsPerSecond = (rate) => 15 * (Number(rate) || 1);

/**
 * Where the voice probably is: it was at character `from` `ms` milliseconds ago, speaking at
 * `rate`, and it can't be past `limit` (the end of the piece it's saying) until it says so.
 */
export function estimateChar(from, ms, rate, limit) {
  return Math.max(from, Math.min(limit, from + (Math.max(0, ms) / 1000) * charsPerSecond(rate)));
}

// Male English voices, best narrator first. macOS: Evan, Nathan, Tom (US, Enhanced/Premium versions
// can be downloaded), Alex, Arthur, Daniel, Oliver (UK), Aaron, Gordon, Lee, Ralph. Windows: Guy,
// Davis, Andrew, Christopher, Eric, Brian, Mark, David, George, Ryan, Richard, James, Sean.
const MALE = ['evan', 'nathan', 'tom', 'alex', 'arthur', 'daniel', 'oliver', 'aaron', 'gordon', 'lee', 'ralph', 'reed', 'rishi', 'guy', 'davis', 'andrew', 'christopher', 'eric', 'brian', 'mark', 'david', 'george', 'ryan', 'richard', 'james', 'sean', 'male'];
// Joke and effect voices on macOS: never a narrator.
const NOVELTY = ['albert', 'bad news', 'bahh', 'bells', 'boing', 'bubbles', 'cellos', 'good news', 'jester', 'organ', 'superstar', 'trinoids', 'whisper', 'wobble', 'zarvox', 'deranged', 'hysterical', 'princess', 'fred', 'junior', 'grandpa', 'grandma', 'rocko', 'eddy', 'flo', 'sandy', 'shelley'];

const words = (name) => String(name || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);

/** How good a narrator this voice would be (higher is better); -1 = don't offer it. */
export function voiceScore(v) {
  if (!v || !/^en([-_]|$)/i.test(v.lang || '')) return -1;
  if (v.localService === false) return -1; // an online voice would send the text away
  const name = String(v.name || '').toLowerCase();
  if (NOVELTY.some((n) => name === n || name.startsWith(`${n} `) || name.startsWith(`${n} (`))) return -1;
  const w = words(name);
  const male = MALE.findIndex((m) => w.includes(m));
  let score = male >= 0 ? 100 - male : 10;
  if (/premium/i.test(name)) score += 40;
  else if (/enhanced|natural|neural/i.test(name)) score += 30;
  if (/^en[-_](us|gb)/i.test(v.lang)) score += 3;
  return score;
}

/** The voices worth offering, best deep-male narrator first. */
export function rankVoices(voices) {
  return [...(voices || [])].map((v) => ({ v, s: voiceScore(v) })).filter((x) => x.s >= 0).sort((a, b) => b.s - a.s || String(a.v.name).localeCompare(String(b.v.name))).map((x) => x.v);
}

/** The voice to use: the saved one if it's still installed, else the best ranked. */
export function chooseVoice(voices, savedURI) {
  const ranked = rankVoices(voices);
  return ranked.find((v) => v.voiceURI === savedURI) || ranked[0] || null;
}

/** True if the best voice on offer is a male voice (to suggest downloading a better one if not). */
export const isMaleVoice = (v) => !!v && MALE.some((m) => words(v.name).includes(m));

const AUDIO_ORDER = ['.mp3', '.ogg', '.m4a', '.wav'];

/**
 * Relative path (`audio/…`) for a stem (e.g. `closing-time-0` or `npc-gary-0`) if a pre-recorded
 * clip exists in `availableAudio`, else null.
 */
export function matchAudioStem(stem, availableAudio = []) {
  if (!stem || !Array.isArray(availableAudio) || !availableAudio.length) return null;
  const byLower = new Map(availableAudio.map((f) => [String(f || '').toLowerCase(), String(f)]));
  for (const ext of AUDIO_ORDER) {
    const hit = byLower.get(`${stem}${ext}`.toLowerCase());
    if (hit) return `audio/${hit}`;
  }
  return null;
}

/**
 * Relative path (`audio/…`) for a scene read-aloud paragraph if a pre-recorded clip exists,
 * else null. Explicit paths in `explicitList` (e.g. `scene.readAloudAudio`) win; otherwise look
 * for `<sceneId>-<paraIndex>.(mp3|ogg|m4a|wav)` in the server's `availableAudio` list.
 */
export function audioFileFor(sceneId, paraIndex, availableAudio = [], explicitList = null) {
  const explicit = Array.isArray(explicitList) ? explicitList[paraIndex] : null;
  if (typeof explicit === 'string' && explicit.trim()) return explicit.trim();
  return sceneId ? matchAudioStem(`${sceneId}-${paraIndex}`, availableAudio) : null;
}

/** Relative path (`audio/…`) for an NPC's scripted line (`npc-<npcId>-<lineIndex>.wav`), else null. */
export function npcAudioFileFor(npcId, lineIndex, availableAudio = [], explicitList = null) {
  const explicit = Array.isArray(explicitList) ? explicitList[lineIndex] : null;
  if (typeof explicit === 'string' && explicit.trim()) return explicit.trim();
  return npcId ? matchAudioStem(`npc-${npcId}-${lineIndex}`, availableAudio) : null;
}

/**
 * Character position in `text` corresponding to playback progress `currentTime / duration`.
 * Falls back to `charsPerSecond(playbackRate)` if duration is unknown or Infinity.
 */
export function audioCharAt(text, currentTime, duration, playbackRate = 1) {
  const len = String(text || '').length;
  if (!len || !Number.isFinite(currentTime) || !(currentTime > 0)) return 0;
  if (Number.isFinite(duration) && duration > 0) {
    const frac = Math.min(1, Math.max(0, currentTime / duration));
    return Math.round(len * frac);
  }
  return Math.min(len, Math.round(currentTime * charsPerSecond(playbackRate)));
}

/**
 * Equivalent speech-rate multiplier (for the TV's `estimateChar`) so words fade in at the
 * recorded clip's actual speaking speed instead of a fixed 15 chars/sec guess.
 */
export function audioSyncRate(text, duration, playbackRate = 1) {
  const len = String(text || '').length;
  const pr = Number(playbackRate) > 0 ? Number(playbackRate) : 1;
  if (!len || !Number.isFinite(duration) || !(duration > 0)) return pr;
  return Math.max(0.25, Math.min(4, (len / duration) / 15 * pr));
}
