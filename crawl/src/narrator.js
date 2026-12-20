// The narrator: plays pre-recorded audio clips from the private content folder when present, and
// falls back to a voice installed on this computer (the browser's speech synthesis). It plays from
// the GM console's computer, so on game night the Mac's sound output (the TV over HDMI) is where
// it's heard. Settings are kept in this browser.
// Only local voices and private local recordings are used at game time.

import { speechPlan, chooseVoice, rankVoices, cleanSettings, audioCharAt, audioSyncRate } from './narration.js';
import { applyPronunciations } from './pronounce.js';
import { log, logWarn } from './log.js';

const KEY = 'crawl-narrator';

/**
 * onChange() is called when speaking starts, moves to the next paragraph, or stops, and when
 * the list of voices arrives (browsers load it a moment after the page).
 * onCue(cue) follows the voice, for showing the words on the TV as they're said:
 *   { op: 'para', key, para, text, rate }  a paragraph starts (text exactly as spoken)
 *   { op: 'at', char, until }              the voice is at `char`, saying up to `until`
 *   { op: 'end', why }                     done ('done') or stopped
 * Cues are only sent for speak(…, { show: true }).
 */
export function createNarrator({ onChange = () => {}, onCue = () => {} } = {}) {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
  const hasAudioPlayer = typeof Audio !== 'undefined';
  let settings = cleanSettings(readSaved());
  let run = 0;             // bumps on every speak/stop, so a cancelled run's late events are ignored
  let current = null;      // { key, para, mode } while speaking
  let watchdog = null;
  let activeAudio = null;
  let showing = false;     // sending cues for this run
  let lastBoundary = 0;

  if (synth) synth.addEventListener?.('voiceschanged', () => onChange());

  function readSaved() {
    try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
  }

  const voices = () => (synth ? rankVoices(synth.getVoices()) : []);
  const voice = () => (synth ? chooseVoice(synth.getVoices(), settings.voiceURI) : null);

  const cue = (c) => { if (showing) onCue(c); };

  function cleanupAudio() {
    if (!activeAudio) return;
    const a = activeAudio;
    activeAudio = null;
    a.onloadedmetadata = null;
    a.onplaying = null;
    a.ontimeupdate = null;
    a.onended = null;
    a.onerror = null;
    try { a.pause(); a.removeAttribute('src'); a.load(); } catch { /* ignore */ }
  }

  function finish(myRun, why) {
    if (myRun !== run) return;
    clearInterval(watchdog);
    cleanupAudio();
    const was = current;
    current = null;
    if (was) log('narrate-end', { key: was.key, why, mode: was.mode });
    cue({ op: 'end', why });
    showing = false;
    onChange();
  }

  /**
   * Read `paragraphs` aloud from paragraph `from`. `key` names what's being read (so the console
   * can show which block and paragraph is playing). `audio` is an optional array parallel to
   * `paragraphs` of pre-recorded audio URLs (null/empty entries fall back to speech synthesis).
   */
  function speak(key, paragraphs, from = 0, { show = false, audio = null, who = null, pronunciations = null } = {}) {
    const hasClips = hasAudioPlayer && Array.isArray(audio) && audio.slice(from).some(Boolean);
    if (!synth && !hasClips) return false;
    stop(true);
    const myRun = ++run;
    const plans = [];
    let totalChars = 0;
    for (let i = from; i < paragraphs.length; i += 1) {
      const plan = speechPlan(paragraphs[i]);
      plans[i] = plan;
      totalChars += plan.text.length;
    }
    if (!totalChars) return false;
    showing = show && settings.showOnTv;
    const v = voice();
    log('narrate', {
      key,
      from,
      paragraphs: paragraphs.length - from,
      chars: totalChars,
      mode: hasClips ? 'audio' : 'synth',
      voice: hasClips ? 'recorded' : (v?.name || '(browser default)'),
      rate: settings.rate,
      pitch: settings.pitch,
    });

    function playSynthParagraph(i) {
      if (myRun !== run) return;
      if (!synth) { playParagraph(i + 1); return; }
      clearInterval(watchdog);
      const plan = plans[i];
      current = { key, para: i, mode: 'synth' };
      onChange();
      const sv = voice();
      plan.pieces.forEach((text, j) => {
        const u = new SpeechSynthesisUtterance(applyPronunciations(text, pronunciations));
        if (sv) { u.voice = sv; u.lang = sv.lang; }
        u.rate = settings.rate;
        u.pitch = settings.pitch;
        const start = plan.starts[j];
        u.onstart = () => {
          if (myRun !== run || !current) return;
          if (j === 0) cue({ op: 'para', key, para: i, text: plan.text, rate: settings.rate, who });
          cue({ op: 'at', char: start, until: start + text.length });
        };
        // word by word where the voice reports it (most Mac voices do), a few times a second at most
        u.onboundary = (e) => {
          if (myRun !== run || (e.name && e.name !== 'word')) return;
          const now = Date.now();
          if (now - lastBoundary < 250) return;
          lastBoundary = now;
          cue({ op: 'at', char: start + (e.charIndex || 0), until: start + text.length });
        };
        u.onerror = (e) => {
          if (myRun !== run) return;
          if (e.error !== 'interrupted' && e.error !== 'canceled') logWarn('narrate-error', { key, error: e.error, voice: sv?.name });
          finish(myRun, e.error || 'error');
        };
        if (j === plan.pieces.length - 1) {
          u.onend = () => {
            if (myRun !== run) return;
            clearInterval(watchdog);
            playParagraph(i + 1);
          };
        }
        synth.speak(u);
      });
      // Some browsers drop the last "end" event; move on once the queue is empty.
      watchdog = setInterval(() => {
        if (myRun !== run) { clearInterval(watchdog); return; }
        if (!synth.speaking && !synth.pending) { clearInterval(watchdog); playParagraph(i + 1); }
      }, 1500);
    }

    function playAudioParagraph(i, url) {
      if (myRun !== run) return;
      clearInterval(watchdog);
      cleanupAudio();
      const plan = plans[i];
      current = { key, para: i, mode: 'audio' };
      onChange();
      const a = new Audio(url);
      // Recorded and live Gemini TTS clips are already naturally paced — play at native 1.0x
      // so browser time-stretching doesn't add robotic pitch/warble artifacts.
      a.playbackRate = 1;
      activeAudio = a;
      let paraSent = false;
      let lastCueAt = 0;
      let lastSentChar = -1;

      const sendPara = () => {
        if (paraSent || myRun !== run) return;
        paraSent = true;
        const rate = audioSyncRate(plan.text, a.duration, a.playbackRate);
        cue({ op: 'para', key, para: i, text: plan.text, rate, who, until: Math.min(plan.text.length, 40) });
      };

      const fallback = (why) => {
        if (myRun !== run) return;
        logWarn('narrate-audio-error', { key, para: i, url, why });
        cleanupAudio();
        if (synth) playSynthParagraph(i);
        else finish(myRun, 'audio-error');
      };

      a.onloadedmetadata = sendPara;
      a.onplaying = sendPara;
      a.ontimeupdate = () => {
        if (myRun !== run) return;
        sendPara();
        const now = Date.now();
        if (now - lastCueAt < 250) return;
        const char = audioCharAt(plan.text, a.currentTime, a.duration, a.playbackRate);
        if (char <= lastSentChar) return;
        lastCueAt = now;
        lastSentChar = char;
        cue({ op: 'at', char, until: Math.min(plan.text.length, char + 40) });
      };
      a.onended = () => {
        if (myRun !== run) return;
        cue({ op: 'at', char: plan.text.length, until: plan.text.length });
        cleanupAudio();
        playParagraph(i + 1);
      };
      a.onerror = () => fallback('load-failed');
      a.play().catch((err) => fallback(err?.message || 'play-failed'));
    }

    function playParagraph(i) {
      while (i < paragraphs.length && !plans[i]?.pieces?.length) i += 1;
      if (myRun !== run) return;
      if (i >= paragraphs.length) { finish(myRun, 'done'); return; }
      const url = hasAudioPlayer && Array.isArray(audio) ? audio[i] : null;
      if (url) playAudioParagraph(i, url);
      else playSynthParagraph(i);
    }

    playParagraph(from);
    return true;
  }

  function stop(quiet = false) {
    run += 1;
    clearInterval(watchdog);
    cleanupAudio();
    const was = current;
    current = null;
    if (synth && (synth.speaking || synth.pending)) synth.cancel();
    if (was) cue({ op: 'end', why: 'stopped' });
    showing = false;
    if (was && !quiet) { log('narrate-end', { key: was.key, why: 'stopped', mode: was.mode }); onChange(); }
  }

  function setSettings(next) {
    settings = cleanSettings({ ...settings, ...next });
    try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* private mode */ }
    log('narrator-settings', { voice: voice()?.name, rate: settings.rate, pitch: settings.pitch });
    onChange();
  }

  return {
    available: !!synth || hasAudioPlayer,
    synthAvailable: !!synth,
    voices,
    voice,
    speak,
    stop,
    setSettings,
    get settings() { return settings; },
    /** { key, para, mode } while speaking, else null. */
    get current() { return current; },
  };
}
