// Browser speech-to-text helper (Web Speech API) for player prompt bar & GM Table Mic,
// plus pure helper for attributing spoken living-room prompts to the right crawler.

export function speechRecognitionCtor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export const voiceSupported = () => !!speechRecognitionCtor();

/**
 * Pure: detect which crawler is acting from a spoken living-room prompt (e.g.
 * "Prepotente checks the bookcase" or "Hey AI, Carl kicks the door").
 * Falls back to the first claimed/present crawler if no name is mentioned.
 */
export function matchCrawlerFromSpeech(transcript, crawlers = []) {
  const clean = String(transcript || '').trim();
  if (!clean || !Array.isArray(crawlers) || !crawlers.length) return null;
  const active = crawlers.filter((c) => c && !c.absent);
  if (!active.length) return null;

  const lower = clean.toLowerCase();
  // Prefer longest full-name or first-name match occurring earliest in the sentence
  let best = null;
  let bestPos = Infinity;
  for (const c of active) {
    const full = String(c.name || '').trim().toLowerCase();
    const parts = full.split(/\s+/).filter((w) => w.length >= 3);
    for (const token of [full, ...parts]) {
      if (!token || token.length < 2) continue;
      const re = new RegExp(`\\b${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:['’]s)?\\b`, 'i');
      const m = re.exec(lower);
      if (m && m.index < bestPos) {
        bestPos = m.index;
        best = c;
      }
    }
  }
  return best || active.find((c) => c.claimed || c.claimedBy) || active[0];
}

/**
 * Lightweight browser voice-dictation controller.
 * Never polls; activates only when the user clicks the microphone button.
 */
export function createVoiceListener({ onInterim = () => {}, onFinal = () => {}, onError = () => {}, onState = () => {} } = {}) {
  const Ctor = speechRecognitionCtor();
  let rec = null;
  let listening = false;
  let lastTranscript = '';

  function stop() {
    if (!rec) return;
    const r = rec;
    rec = null;
    listening = false;
    onState(false);
    try { r.stop(); } catch { /* ignore */ }
  }

  function start() {
    if (!Ctor) { onError('Voice dictation isn’t supported in this browser — type or use your keyboard mic.'); return false; }
    if (listening) return true;
    lastTranscript = '';
    const r = new Ctor();
    r.lang = 'en-US';
    r.continuous = false;
    r.interimResults = true;
    r.maxAlternatives = 1;
    r.onstart = () => { listening = true; onState(true); };
    r.onresult = (ev) => {
      let interim = '';
      let finalText = '';
      for (let i = 0; i < ev.results.length; i += 1) {
        const chunk = ev.results[i][0]?.transcript || '';
        if (ev.results[i].isFinal) finalText += chunk;
        else interim += chunk;
      }
      const combined = `${finalText}${interim}`.trim();
      lastTranscript = combined;
      if (finalText.trim()) onFinal(finalText.trim());
      else if (combined) onInterim(combined);
    };
    r.onerror = (ev) => {
      const code = ev?.error || 'unknown';
      if (code !== 'no-speech' && code !== 'aborted') {
        onError(code === 'not-allowed' ? 'Microphone permission was denied.' : `Mic error: ${code}`);
      }
      stop();
    };
    r.onend = () => {
      const wasListening = listening;
      rec = null;
      listening = false;
      onState(false);
      if (wasListening && lastTranscript) onInterim(lastTranscript);
    };
    rec = r;
    try {
      r.start();
      return true;
    } catch (e) {
      rec = null;
      listening = false;
      onState(false);
      onError(e?.message || 'Could not start microphone.');
      return false;
    }
  }

  return {
    supported: !!Ctor,
    get listening() { return listening; },
    start,
    stop,
    toggle: () => (listening ? stop() : start()),
  };
}
