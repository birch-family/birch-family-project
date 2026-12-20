// Pronunciation lexicon for spoken TTS (Gemini Live TTS, pre-recorded clips, and fallback synth).
// Keeps visual UI/TV/chat text spelled properly ("Prepotente") while ensuring spoken voices say
// tricky Dungeon Crawler Carl names cleanly ("PREH-PO-TEN-TAY"). Pure: no DOM.

export const DEFAULT_PRONUNCIATIONS = {
  Prepotente: 'Prep-oh-ten-tay',
};

const PRONUNCIATION_NOTES = {
  prepotente: 'Pronounce "Prep-oh-ten-tay" smoothly as four natural Italian syllables: PREH-poh-TEN-tay (short "eh" like "prep", never "pree").',
};

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Merge built-in DCC pronunciations with any per-pack `pack.pronunciations` overrides. */
export function mergedPronunciations(extra = null) {
  const out = { ...DEFAULT_PRONUNCIATIONS };
  if (extra && typeof extra === 'object') {
    for (const [k, v] of Object.entries(extra)) {
      const term = String(k || '').trim();
      const spoken = String(v || '').trim();
      if (term && spoken) out[term] = spoken;
    }
  }
  return out;
}

/**
 * Rewrite known character/lore names into phonetic spellings for TTS only.
 * Preserves possessives ("Prepotente's" -> "Preh-po-ten-tay's") and never alters display text.
 */
export function applyPronunciations(text, extra = null) {
  let out = String(text ?? '');
  if (!out) return out;
  const map = mergedPronunciations(extra);
  const entries = Object.entries(map).sort((a, b) => b[0].length - a[0].length);
  for (const [term, spoken] of entries) {
    const re = new RegExp(`\\b${escapeRegex(term)}(?=[’']s\\b|\\b)`, 'gi');
    out = out.replace(re, spoken);
  }
  return out;
}

/**
 * Optional Gemini TTS `speech_metadata.style` addendum for any lexicon names present in `text`,
 * guiding smooth syllable stress without reading instructions aloud.
 */
export function pronunciationStyleHint(text, extra = null) {
  const raw = String(text ?? '');
  if (!raw) return '';
  const map = mergedPronunciations(extra);
  const hints = [];
  for (const [term, spoken] of Object.entries(map)) {
    const re = new RegExp(`\\b${escapeRegex(term)}(?=[’']s\\b|\\b)`, 'i');
    if (!re.test(raw)) continue;
    const note = PRONUNCIATION_NOTES[term.toLowerCase()];
    hints.push(note || `Pronounce "${spoken}" smoothly and naturally as one name.`);
  }
  return hints.join(' ');
}
