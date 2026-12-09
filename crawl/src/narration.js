// The narrator's pure helpers: cutting read-aloud text into speakable pieces, and picking the
// best deep male English voice from the ones this computer has. narrator.js does the speaking.
//
// Only voices installed on this computer are offered (localService), so the adventure's text is
// never sent to a speech service on the internet.

export const NARRATION_DEFAULTS = { voiceURI: '', rate: 0.9, pitch: 0.85 };

/** Clamp saved settings to sensible ranges. */
export function cleanSettings(s) {
  const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);
  return {
    voiceURI: typeof s?.voiceURI === 'string' ? s.voiceURI : '',
    rate: num(s?.rate, 0.5, 1.5, NARRATION_DEFAULTS.rate),
    pitch: num(s?.pitch, 0.3, 1.5, NARRATION_DEFAULTS.pitch),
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
