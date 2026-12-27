// How the Couch Show breathes. Every pause in the show lives here so the pace can be tuned in one
// place. A scene always plays in the same order: the photo arrives, then the title, then the host
// speaks, then everyone gets quiet time to look and talk before the next scene.

export const PACE = {
  photoFirstMs: 1700, // photo alone on screen before any words appear
  titleSettleMs: 1900, // title on screen before the host starts talking
  afterVoiceMs: 1300, // a breath after the host stops
  welcomeHoldMs: 4500,
  clueHoldMs: 13000, // family guesses together
  nameArrivesMs: 1300, // photo of a pup, then her name
  nameHoldMs: 3400, // one name to itself
  repeatHoldMs: 5200, // a name that came up before gets longer
  connectionHoldMs: 9000,
  sentenceGapMs: 420, // browser voice only; Gemini pauses by itself
};

/** Names per Gemini voice request in Act 2 (each clip is then cut into single names). */
export const NAMES_PER_CLIP = 5;

/** Splits narration into sentences so the browser voice can take a breath between them. */
export function splitSentences(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  return clean.match(/.+?(?:[.!?…]+["”’')]*(?=\s|$)|$)/g).map((s) => s.trim()).filter(Boolean);
}

/** Unhurried read-aloud time, used when no voice can play. */
export function readingMs(text) {
  const words = String(text || '').split(/\s+/).filter(Boolean).length;
  return words ? Math.max(1400, Math.round(words * 430)) : 0;
}

/**
 * When each connection should appear, as a fraction (0–1) of the narration: just before the host
 * says that name. Names the host never says are slotted in evenly after the ones before them.
 * Returned cues never go backwards, so nodes always appear in list order.
 */
export function nodeCues(narration, names) {
  const text = String(narration || '').toLowerCase();
  const list = Array.isArray(names) ? names : [];
  if (!list.length) return [];
  const spoken = list.map((name) => {
    const at = String(name || '').toLowerCase().split('/')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const safe = part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return text.search(new RegExp(`(?:^|[^\\p{L}])${safe}(?!\\p{L})`, 'u'));
      })
      .filter((i) => i >= 0);
    return at.length && text.length ? Math.max(0, Math.min(...at) / text.length - 0.02) : null;
  });
  let last = 0;
  return spoken.map((cue, i) => {
    const even = (i + 0.5) / (list.length + 0.5);
    last = Math.min(0.96, Math.max(last, cue === null ? Math.max(last, even) : cue));
    return last;
  });
}

/** The five or so names that share one voice clip, plus where this name sits in it. */
export function clipGroup(deck, index, size = NAMES_PER_CLIP) {
  const start = Math.floor(index / size) * size;
  return { names: deck.slice(start, start + size).map((item) => item.name), position: index - start };
}

/** What the host adds when a name comes around again (blank the first time). */
export function repeatRemark(occurrence) {
  if (occurrence === 2) return 'We’ve heard that one before.';
  if (occurrence === 3) return 'There she is again. That makes three.';
  if (occurrence >= 4) return `And again. That makes ${occurrence}.`;
  return '';
}

/**
 * Runs one scene's steps in order. Waits can be paused and resumed; `cancel()` drops the rest.
 * Steps after an await must check `alive()` before touching the page.
 */
export function createTimeline({ setTimer = setTimeout, clearTimer = clearTimeout, now = Date.now } = {}) {
  let cancelled = false;
  let paused = false;
  let waiting = null; // { left, startedAt, timer, done }

  const arm = () => {
    waiting.startedAt = now();
    waiting.timer = setTimer(() => {
      const { done } = waiting;
      waiting = null;
      done();
    }, waiting.left);
  };

  return {
    alive: () => !cancelled,
    wait(ms) {
      return new Promise((done) => {
        if (cancelled) return;
        waiting = { left: Math.max(0, ms), startedAt: 0, timer: null, done };
        if (!paused) arm();
      });
    },
    pause() {
      if (paused) return;
      paused = true;
      if (waiting) {
        clearTimer(waiting.timer);
        waiting.left = Math.max(0, waiting.left - (now() - waiting.startedAt));
      }
    },
    resume() {
      if (!paused) return;
      paused = false;
      if (waiting) arm();
    },
    cancel() {
      cancelled = true;
      if (waiting) clearTimer(waiting.timer);
      waiting = null;
    },
  };
}
