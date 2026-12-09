// The narrator: reads the GM's read-aloud text in a voice installed on this computer (the
// browser's speech synthesis). It plays from the GM console's computer, so on game night the Mac's
// sound output (the TV over HDMI) is where it's heard. Settings are kept in this browser.
// Only local voices are used: the adventure's text never goes to an online speech service.

import { splitForSpeech, chooseVoice, rankVoices, cleanSettings } from './narration.js';
import { log, logWarn } from './log.js';

const KEY = 'crawl-narrator';

/**
 * onChange() is called when speaking starts, moves to the next paragraph, or stops, and when
 * the list of voices arrives (browsers load it a moment after the page).
 */
export function createNarrator({ onChange = () => {} } = {}) {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
  let settings = cleanSettings(readSaved());
  let run = 0;             // bumps on every speak/stop, so a cancelled run's late events are ignored
  let current = null;      // { key, para } while speaking
  let watchdog = null;

  if (synth) synth.addEventListener?.('voiceschanged', () => onChange());

  function readSaved() {
    try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
  }

  const voices = () => (synth ? rankVoices(synth.getVoices()) : []);
  const voice = () => (synth ? chooseVoice(synth.getVoices(), settings.voiceURI) : null);

  function finish(myRun, why) {
    if (myRun !== run) return;
    clearInterval(watchdog);
    const was = current;
    current = null;
    if (was) log('narrate-end', { key: was.key, why });
    onChange();
  }

  /**
   * Read `paragraphs` aloud from paragraph `from`. `key` names what's being read (so the console
   * can show which block and paragraph is playing).
   */
  function speak(key, paragraphs, from = 0) {
    if (!synth) return false;
    stop(true);
    const myRun = ++run;
    const v = voice();
    const parts = [];
    paragraphs.slice(from).forEach((p, i) => splitForSpeech(p).forEach((text) => parts.push({ para: from + i, text })));
    if (!parts.length) return false;
    current = { key, para: from };
    log('narrate', { key, from, paragraphs: paragraphs.length - from, chars: parts.reduce((n, p) => n + p.text.length, 0), voice: v?.name || '(browser default)', rate: settings.rate, pitch: settings.pitch });
    parts.forEach((part, i) => {
      const u = new SpeechSynthesisUtterance(part.text);
      if (v) { u.voice = v; u.lang = v.lang; }
      u.rate = settings.rate;
      u.pitch = settings.pitch;
      u.onstart = () => {
        if (myRun !== run || !current) return;
        if (current.para !== part.para) { current = { key, para: part.para }; onChange(); }
      };
      u.onerror = (e) => {
        if (myRun !== run) return;
        if (e.error !== 'interrupted' && e.error !== 'canceled') logWarn('narrate-error', { key, error: e.error, voice: v?.name });
        finish(myRun, e.error || 'error');
      };
      if (i === parts.length - 1) u.onend = () => finish(myRun, 'done');
      synth.speak(u);
    });
    // Some browsers drop the last "end" event; stop showing "speaking" once the queue is empty.
    watchdog = setInterval(() => { if (!synth.speaking && !synth.pending) finish(myRun, 'quiet'); }, 1500);
    onChange();
    return true;
  }

  function stop(quiet = false) {
    run += 1;
    clearInterval(watchdog);
    const was = current;
    current = null;
    if (synth && (synth.speaking || synth.pending)) synth.cancel();
    if (was && !quiet) { log('narrate-end', { key: was.key, why: 'stopped' }); onChange(); }
  }

  function setSettings(next) {
    settings = cleanSettings({ ...settings, ...next });
    try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* private mode */ }
    log('narrator-settings', { voice: voice()?.name, rate: settings.rate, pitch: settings.pitch });
    onChange();
  }

  return {
    available: !!synth,
    voices,
    voice,
    speak,
    stop,
    setSettings,
    get settings() { return settings; },
    /** { key, para } while speaking, else null. */
    get current() { return current; },
  };
}
