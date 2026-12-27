// Sound for the Couch Show: a recorded acoustic-guitar track that drops back whenever the host
// talks, plus the host's voice (Gemini TTS when connected, otherwise the browser's own voice).
// Everything can be paused mid-word and picked up again.

import { synthesizeGeminiVoice, voiceSpecFor } from './gemini-host.js';
import { createTimeline, readingMs, splitSentences, PACE } from './pacing.js';
import { splitSpokenList } from './voice-split.js';

const MUSIC_URL = new URL('../music/couch-guitar.mp3', import.meta.url).href;
const MUSIC_LEVEL = { open: 0.6, names: 0.32, talking: 0.17 };
const MUSIC_FADE_SEC = 0.9; // slow enough that the guitar breathes instead of jumping

const UNHURRIED = 'Speak slowly and gently, like telling a story on the couch. Leave a real pause after every sentence. Never rush and never shout.';
const NAME_LIST_STYLE = 'Read this list of puppy names slowly and tenderly, one at a time, with the same calm tone for each. Leave two full seconds of silence after every name.';

const DECODED_KEEP = 4; // decoded clips are large, so only the latest few stay decoded
const VOICE_RETRY_MS = 60000; // after a failed Gemini clip, use the browser voice for a while

const spokenName = (name) => String(name || '').replace(/\s*\/\s*/g, ' or ');

export function createShowAudio({ getConfig }) {
  let ctx = null;
  let musicGain = null;
  let musicEl = null;
  let musicStopTimer = null;
  let musicEnabled = true;
  let musicPlaying = false;
  let duringNames = false;
  let talking = false;

  const clips = new Map(); // key -> WAV bytes
  const inflight = new Map(); // key -> Promise<bytes | null>
  const decoded = new Map(); // key -> AudioBuffer (most recent last)
  let voiceDownUntil = 0;

  let speakRun = 0;
  let voice = null; // what is speaking now: { pause, resume, stop, progress }
  let voicePaused = false;

  function ensureContext() {
    if (ctx) {
      if (ctx.state !== 'running') ctx.resume().catch(() => {}); // iOS also has "interrupted"
      return ctx;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      // Without this, an iPhone with its ring switch on silent plays nothing.
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
      ctx = new AudioCtx();
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    } catch {
      return null;
    }
  }

  // ---- Guitar
  function updateMusicVolume() {
    if (!musicEl) return;
    const level = !musicEnabled || !musicPlaying ? 0
      : talking && !duringNames ? MUSIC_LEVEL.talking
        : duringNames ? MUSIC_LEVEL.names
          : MUSIC_LEVEL.open;
    if (ctx && musicGain) musicGain.gain.setTargetAtTime(level, ctx.currentTime, MUSIC_FADE_SEC / 2);
    else musicEl.volume = level;
  }

  function playMusicElement() {
    if (musicStopTimer !== null) { clearTimeout(musicStopTimer); musicStopTimer = null; }
    musicEl.play().catch(() => { /* the browser may refuse until the next tap */ });
  }

  function startMusic() {
    musicPlaying = true;
    const c = ensureContext();
    if (!musicEnabled) return;
    if (!musicEl) {
      musicEl = new Audio(MUSIC_URL);
      musicEl.loop = true;
      if (c) {
        musicGain = c.createGain();
        musicGain.gain.value = 0;
        c.createMediaElementSource(musicEl).connect(musicGain).connect(c.destination);
      }
    }
    playMusicElement();
    updateMusicVolume();
  }

  function fadeMusicAway() {
    updateMusicVolume();
    if (!musicEl || musicStopTimer !== null) return;
    musicStopTimer = setTimeout(() => {
      musicStopTimer = null;
      musicEl.pause();
    }, 2200);
  }

  function stopMusic() {
    musicPlaying = false;
    fadeMusicAway();
  }

  function setMusicEnabled(enabled) {
    musicEnabled = Boolean(enabled);
    if (musicEnabled && musicPlaying) startMusic();
    else fadeMusicAway();
  }

  /** Act 2 keeps the guitar at one steady level instead of dipping for every single name. */
  function setDuringNames(on) {
    duringNames = Boolean(on);
    updateMusicVolume();
  }

  /** With the voice off, words stay up for as long as they take to read and only the guitar plays. */
  const narrating = () => getConfig()?.narrate !== false;

  // ---- Gemini voice clips
  const usesGemini = () => {
    const cfg = getConfig();
    return narrating() && Boolean(cfg?.apiKey || cfg?.cloudHasGemini);
  };

  function fetchClip(text, pacing = UNHURRIED) {
    const cfg = getConfig();
    const clean = String(text || '').trim();
    if (!clean || !usesGemini() || Date.now() < voiceDownUntil) return Promise.resolve(null);
    const spec = voiceSpecFor(cfg.voice);
    const key = `${spec.id}::${pacing === UNHURRIED ? 'talk' : 'list'}::${clean}`;
    if (clips.has(key)) return Promise.resolve({ key, bytes: clips.get(key) });
    if (inflight.has(key)) return inflight.get(key);
    const job = synthesizeGeminiVoice({
      apiKey: String(cfg.apiKey || '').trim(),
      cloudClient: cfg.cloudHasGemini ? cfg.cloudClient : null,
      text: clean,
      voice: spec.id,
      style: `${spec.style} ${pacing}`,
    }).catch(() => ({ ok: false })).then((res) => {
      inflight.delete(key);
      if (!res.ok || !res.bytes) {
        voiceDownUntil = Date.now() + VOICE_RETRY_MS;
        return null;
      }
      clips.set(key, res.bytes);
      return { key, bytes: res.bytes };
    });
    inflight.set(key, job);
    return job;
  }

  async function decodeClip(clip) {
    if (!clip || !ensureContext()) return null;
    let buffer = decoded.get(clip.key);
    if (!buffer) {
      try {
        buffer = await ctx.decodeAudioData(new Uint8Array(clip.bytes).buffer);
      } catch {
        return null;
      }
    }
    decoded.delete(clip.key);
    decoded.set(clip.key, buffer);
    if (decoded.size > DECODED_KEEP) decoded.delete(decoded.keys().next().value);
    return buffer;
  }

  const listText = (names) => names.map((n) => `${spokenName(n)}.`).join('\n\n');

  function prefetch(text) {
    fetchClip(text);
  }

  function prefetchNames(names) {
    if (names?.length) fetchClip(listText(names), NAME_LIST_STYLE);
  }

  // ---- Speakers. Each returns { done, pause, resume, stop, progress }
  function bufferSpeaker(buffer, from = 0, to = buffer.duration) {
    let finish;
    const done = new Promise((r) => { finish = r; });
    let at = from;
    let startedAt = 0;
    let node = null;
    const halt = () => {
      if (!node) return;
      at += ctx.currentTime - startedAt;
      node.onended = null;
      try { node.stop(); } catch { /* already ended */ }
      node.disconnect();
      node = null;
    };
    const resume = () => {
      if (node) return;
      node = ctx.createBufferSource();
      node.buffer = buffer;
      node.connect(ctx.destination);
      node.onended = () => { node = null; at = to; finish(); };
      startedAt = ctx.currentTime;
      node.start(0, at, Math.max(0.01, to - at));
    };
    return {
      done,
      resume,
      pause: halt,
      stop: () => { halt(); finish(); },
      progress: () => Math.min(1, (at + (node ? ctx.currentTime - startedAt : 0) - from) / Math.max(0.01, to - from)),
    };
  }

  function pickBrowserVoice(synth) {
    const voices = synth.getVoices?.() || [];
    return voices.find((v) => /en[-_](US|GB)/i.test(v.lang) && /samantha|ava|allison|google us|aria|jenny|natural/i.test(v.name))
      || voices.find((v) => /^en/i.test(v.lang))
      || null;
  }

  // Reads one sentence at a time with a breath between them. If the voice is off, or the browser has
  // no working one, each sentence simply stays up for as long as it takes to read.
  function browserSpeaker(text) {
    const synth = window.speechSynthesis;
    const canSpeak = Boolean(narrating() && synth && typeof SpeechSynthesisUtterance !== 'undefined');
    const sentences = splitSentences(text);
    const total = Math.max(1, sentences.join('').length);
    let finish;
    const done = new Promise((r) => { finish = r; });
    let index = 0;
    let spokenChars = 0;
    let inSentence = 0;
    let turn = 0; // bumping this drops callbacks from an utterance that was paused or stopped
    let clock = null;

    async function readSilently(sentence, mine) {
      const ms = readingMs(sentence);
      for (let i = 1; i <= 10; i += 1) {
        await clock.wait(ms / 10);
        if (mine !== turn) return;
        inSentence = (sentence.length * i) / 10;
      }
    }

    function sayAloud(sentence, mine) {
      return new Promise((r) => {
        let heard = false;
        let check = null;
        const end = (ok) => { clearInterval(check); r(ok); };
        const u = new SpeechSynthesisUtterance(spokenName(sentence));
        const v = pickBrowserVoice(synth);
        if (v) { u.voice = v; u.lang = v.lang; }
        u.rate = 0.88;
        u.pitch = 1;
        u.onstart = () => { heard = true; };
        u.onboundary = (e) => { if (mine === turn) inSentence = Math.min(sentence.length, e.charIndex || 0); };
        u.onend = () => end(heard);
        u.onerror = () => end(heard);
        synth.speak(u);
        // Some browsers never fire onstart/onend; don't let the show hang on them.
        check = setInterval(() => {
          if (mine !== turn) end(true);
          else if (!synth.speaking && !synth.pending) end(heard);
        }, 1500);
      });
    }

    async function run() {
      const mine = turn;
      clock = createTimeline();
      while (index < sentences.length) {
        const sentence = sentences[index];
        inSentence = 0;
        const spoken = canSpeak && await sayAloud(sentence, mine);
        if (mine !== turn) return;
        if (!spoken) await readSilently(sentence, mine);
        if (mine !== turn) return;
        spokenChars += sentence.length;
        inSentence = 0;
        index += 1;
        if (index < sentences.length) await clock.wait(PACE.sentenceGapMs);
        if (mine !== turn) return;
      }
      finish();
    }

    const halt = () => {
      turn += 1;
      clock?.cancel();
      if (canSpeak) synth.cancel();
    };
    return {
      done,
      resume: run, // starts the interrupted sentence over
      pause: halt,
      stop: () => { halt(); finish(); },
      progress: () => Math.min(1, (spokenChars + inSentence) / total),
    };
  }

  // ---- Speaking
  function stopVoice() {
    speakRun += 1;
    voicePaused = false;
    voice?.stop();
    voice = null;
    talking = false;
    updateMusicVolume();
  }

  async function play(makeSpeaker, { onStart }) {
    stopVoice();
    const run = speakRun;
    const speaker = await makeSpeaker();
    if (run !== speakRun) return false;
    voice = speaker;
    talking = narrating();
    updateMusicVolume();
    onStart?.();
    if (!voicePaused) speaker.resume();
    await speaker.done;
    if (run !== speakRun) return false;
    voice = null;
    talking = false;
    updateMusicVolume();
    return true;
  }

  const canPlayClips = () => narrating() && ensureContext()?.state === 'running';

  /** Speaks a narration line. Resolves true when it was heard to the end, false if stopped. */
  function speak(text, callbacks = {}) {
    return play(async () => {
      const buffer = canPlayClips() ? await decodeClip(await fetchClip(text)) : null;
      return buffer
        ? bufferSpeaker(buffer)
        : browserSpeaker(text);
    }, callbacks);
  }

  /** Speaks one name out of a group that shares a voice clip. */
  function speakName({ names, position }, callbacks = {}) {
    return play(async () => {
      const name = names[position];
      if (canPlayClips()) {
        const group = await decodeClip(await fetchClip(listText(names), NAME_LIST_STYLE));
        const pieces = group && splitSpokenList(group.getChannelData(0), group.sampleRate, names.length);
        if (pieces) {
          const { start, end } = pieces[position];
          return bufferSpeaker(group, start, end);
        }
        // The clip could not be cut cleanly: ask for this name alone.
        const single = group && await decodeClip(await fetchClip(`${spokenName(name)}.`, NAME_LIST_STYLE));
        if (single) return bufferSpeaker(single);
      }
      return browserSpeaker(name);
    }, callbacks);
  }

  function pauseVoice() {
    voicePaused = true;
    voice?.pause();
    talking = false;
    updateMusicVolume();
  }

  function resumeVoice() {
    if (!voicePaused) return;
    voicePaused = false;
    voice?.resume();
    talking = Boolean(voice) && narrating();
    updateMusicVolume();
  }

  function destroy() {
    stopVoice();
    musicPlaying = false;
    if (musicStopTimer !== null) clearTimeout(musicStopTimer);
    musicEl?.pause();
    clips.clear();
    decoded.clear();
    if (ctx) ctx.close().catch(() => {});
    ctx = null;
    musicEl = null;
    musicGain = null;
  }

  return {
    startMusic,
    stopMusic,
    setMusicEnabled,
    isMusicEnabled: () => musicEnabled,
    setDuringNames,
    speak,
    speakName,
    prefetch,
    prefetchNames,
    stopVoice,
    pauseVoice,
    resumeVoice,
    /** How far through the current line the host is, 0–1. */
    voiceProgress: () => voice?.progress() ?? 0,
    destroy,
  };
}
