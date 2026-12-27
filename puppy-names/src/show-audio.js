// Cute Web Audio cozy background music + chimes + Gemini Live TTS voice player
// (with instant per-session audio caching, next-slide prefetch, smooth music ducking,
// and automatic browser speechSynthesis fallback when offline or without an API key).

import { synthesizeGeminiVoice, voiceSpecFor } from './gemini-host.js';

// Gentle sunlit major-pentatonic puppy waltz (frequencies in Hz)
const MELODY = [
  523.25, 659.25, 783.99, 659.25, 880.0, 783.99, 659.25, 587.33,
  523.25, 587.33, 659.25, 783.99, 659.25, 0, 587.33, 0,
  440.0, 523.25, 659.25, 783.99, 698.46, 659.25, 587.33, 523.25,
  587.33, 659.25, 783.99, 587.33, 523.25, 0, 0, 0,
];
const BASS = [
  261.63, 0, 0, 0, 220.0, 0, 0, 0,
  174.61, 0, 0, 0, 196.0, 0, 0, 0,
  220.0, 0, 0, 0, 174.61, 0, 0, 0,
  196.0, 0, 0, 0, 261.63, 0, 0, 0,
];

export function createShowAudio({ getConfig }) {
  let ctx = null;
  let musicGain = null;
  let sfxGain = null;
  let musicTimer = null;
  let stepIdx = 0;
  let musicEnabled = true;
  let musicPlaying = false;
  let ducked = false;

  // Voice playback state
  const cache = new Map(); // cacheKey -> blobUrl
  const inflight = new Map(); // cacheKey -> Promise<blobUrl | null>
  let activeAudio = null;
  let speakRun = 0;
  let synthWatchdog = null;

  function ensureContext() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      ctx = new AudioCtx();
      musicGain = ctx.createGain();
      musicGain.gain.value = 0.0001;
      musicGain.connect(ctx.destination);

      sfxGain = ctx.createGain();
      sfxGain.gain.value = 0.14;
      sfxGain.connect(ctx.destination);
      return ctx;
    } catch {
      return null;
    }
  }

  function updateMusicVolume() {
    if (!ctx || !musicGain) return;
    const target = !musicEnabled || !musicPlaying ? 0.0001 : ducked ? 0.038 : 0.11;
    try {
      musicGain.gain.setTargetAtTime(target, ctx.currentTime, 0.18);
    } catch { /* ignore */ }
  }

  function pluckNote(freq, duration, vol, type = 'triangle', dest = musicGain) {
    if (!ctx || !dest || !freq) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(vol, now + 0.025);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(env);
    env.connect(dest);
    osc.start(now);
    osc.stop(now + duration + 0.04);
  }

  function startMusic() {
    musicPlaying = true;
    const c = ensureContext();
    if (!c) return;
    updateMusicVolume();
    if (musicTimer !== null) return;
    stepIdx = 0;
    const beatMs = 350;
    musicTimer = window.setInterval(() => {
      if (!musicPlaying || !musicEnabled || !ctx || ctx.state !== 'running') return;
      const m = MELODY[stepIdx % MELODY.length];
      const b = BASS[stepIdx % BASS.length];
      if (m) pluckNote(m, 0.42, 0.24, 'triangle', musicGain);
      if (b) pluckNote(b, 1.15, 0.18, 'sine', musicGain);
      stepIdx = (stepIdx + 1) % MELODY.length;
    }, beatMs);
  }

  function stopMusic() {
    musicPlaying = false;
    if (musicTimer !== null) {
      clearInterval(musicTimer);
      musicTimer = null;
    }
    updateMusicVolume();
  }

  function setMusicEnabled(enabled) {
    musicEnabled = Boolean(enabled);
    if (musicEnabled && musicPlaying) startMusic();
    updateMusicVolume();
  }

  function playChime(kind = 'clue') {
    if (!musicEnabled) return;
    const c = ensureContext();
    if (!c) return;
    const notes = kind === 'fanfare'
      ? [523.25, 659.25, 783.99, 1046.5]
      : kind === 'reveal'
        ? [587.33, 739.99, 880.0]
        : [523.25, 659.25];
    notes.forEach((freq, i) => {
      setTimeout(() => {
        if (ctx && sfxGain) pluckNote(freq, 0.36, 0.22, 'sine', sfxGain);
      }, i * 90);
    });
  }

  function cleanupActiveVoice() {
    if (synthWatchdog !== null) {
      clearInterval(synthWatchdog);
      synthWatchdog = null;
    }
    if (activeAudio) {
      const a = activeAudio;
      activeAudio = null;
      a.onended = null;
      a.onerror = null;
      try {
        a.pause();
        a.removeAttribute('src');
        a.load();
      } catch { /* ignore */ }
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
    }
    ducked = false;
    updateMusicVolume();
  }

  async function fetchGeminiClip(text) {
    const cfg = getConfig();
    const apiKey = String(cfg?.apiKey || '').trim();
    const cloudClient = cfg?.cloudHasGemini ? cfg.cloudClient : null;
    const clean = String(text || '').trim();
    if ((!apiKey && !cloudClient) || !clean) return null;
    const spec = voiceSpecFor(cfg?.voice);
    const cacheKey = `${spec.id}::${clean}`;
    if (cache.has(cacheKey)) return cache.get(cacheKey);
    if (inflight.has(cacheKey)) return inflight.get(cacheKey);

    const p = (async () => {
      const res = await synthesizeGeminiVoice({
        apiKey,
        cloudClient,
        text: clean,
        voice: spec.id,
        style: spec.style,
      });
      inflight.delete(cacheKey);
      if (!res.ok || !res.bytes) return null;
      const url = URL.createObjectURL(new Blob([res.bytes], { type: 'audio/wav' }));
      cache.set(cacheKey, url);
      return url;
    })();
    inflight.set(cacheKey, p);
    return p;
  }

  function prefetch(text) {
    const cfg = getConfig();
    if ((!cfg?.apiKey && !cfg?.cloudHasGemini) || !String(text || '').trim()) return;
    fetchGeminiClip(text).catch(() => {});
  }

  function speakWithBrowserSynth(text, myRun, { onStart, onEnd }) {
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') {
      onStart?.('silent');
      setTimeout(() => {
        if (myRun === speakRun) onEnd?.('done');
      }, Math.min(4500, Math.max(1600, text.length * 32)));
      return;
    }
    try {
      const u = new SpeechSynthesisUtterance(text);
      const voices = synth.getVoices?.() || [];
      const warm = voices.find((v) => /en[-_](US|GB)/i.test(v.lang) && /samantha|ava|allison|google us|aria|jenny|natural/i.test(v.name))
        || voices.find((v) => /^en/i.test(v.lang));
      if (warm) { u.voice = warm; u.lang = warm.lang; }
      u.rate = 1.02;
      u.pitch = 1.05;
      u.onstart = () => {
        if (myRun !== speakRun) return;
        ducked = true;
        updateMusicVolume();
        onStart?.('browser');
      };
      u.onend = () => {
        if (myRun !== speakRun) return;
        cleanupActiveVoice();
        onEnd?.('done');
      };
      u.onerror = () => {
        if (myRun !== speakRun) return;
        cleanupActiveVoice();
        onEnd?.('error');
      };
      synth.speak(u);
      synthWatchdog = setInterval(() => {
        if (myRun !== speakRun) { clearInterval(synthWatchdog); synthWatchdog = null; return; }
        if (!synth.speaking && !synth.pending) {
          cleanupActiveVoice();
          onEnd?.('done');
        }
      }, 1400);
    } catch {
      onEnd?.('error');
    }
  }

  async function speak(text, { onLoading, onStart, onEnd } = {}) {
    stopVoice();
    const myRun = ++speakRun;
    const clean = String(text || '').trim();
    if (!clean) {
      onEnd?.('done');
      return;
    }

    const cfg = getConfig();
    if (cfg?.apiKey || cfg?.cloudHasGemini) {
      onLoading?.(true);
      const blobUrl = await fetchGeminiClip(clean);
      if (myRun !== speakRun) return;
      onLoading?.(false);

      if (blobUrl) {
        const audio = new Audio(blobUrl);
        activeAudio = audio;
        audio.onplaying = () => {
          if (myRun !== speakRun) return;
          ducked = true;
          updateMusicVolume();
          onStart?.('gemini');
        };
        audio.onended = () => {
          if (myRun !== speakRun) return;
          cleanupActiveVoice();
          onEnd?.('done');
        };
        audio.onerror = () => {
          if (myRun !== speakRun) return;
          cleanupActiveVoice();
          speakWithBrowserSynth(clean, myRun, { onStart, onEnd });
        };
        try {
          await audio.play();
          return;
        } catch {
          if (myRun !== speakRun) return;
          cleanupActiveVoice();
        }
      }
    }

    if (myRun !== speakRun) return;
    speakWithBrowserSynth(clean, myRun, { onStart, onEnd });
  }

  function stopVoice() {
    speakRun += 1;
    cleanupActiveVoice();
  }

  function destroy() {
    stopVoice();
    stopMusic();
    for (const url of cache.values()) {
      try { URL.revokeObjectURL(url); } catch { /* ignore */ }
    }
    cache.clear();
    inflight.clear();
    if (ctx) {
      try { ctx.close(); } catch { /* ignore */ }
      ctx = null;
    }
  }

  return {
    startMusic,
    stopMusic,
    setMusicEnabled,
    isMusicEnabled: () => musicEnabled,
    playChime,
    speak,
    prefetch,
    stopVoice,
    destroy,
  };
}
