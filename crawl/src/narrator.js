// The narrator: reads the GM's read-aloud text in a voice installed on this computer (the
// browser's speech synthesis). It plays from the GM console's computer, so on game night the Mac's
// sound output (the TV over HDMI) is where it's heard. Settings are kept in this browser.
// Only local voices are used: the adventure's text never goes to an online speech service.

import { speechPlan, chooseVoice, rankVoices, cleanSettings } from './narration.js';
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
  let settings = cleanSettings(readSaved());
  let run = 0;             // bumps on every speak/stop, so a cancelled run's late events are ignored
  let current = null;      // { key, para } while speaking
  let watchdog = null;
  let showing = false;     // sending cues for this run
  let lastBoundary = 0;

  if (synth) synth.addEventListener?.('voiceschanged', () => onChange());

  function readSaved() {
    try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
  }

  const voices = () => (synth ? rankVoices(synth.getVoices()) : []);
  const voice = () => (synth ? chooseVoice(synth.getVoices(), settings.voiceURI) : null);

  const cue = (c) => { if (showing) onCue(c); };

  function finish(myRun, why) {
    if (myRun !== run) return;
    clearInterval(watchdog);
    const was = current;
    current = null;
    if (was) log('narrate-end', { key: was.key, why });
    cue({ op: 'end', why });
    showing = false;
    onChange();
  }

  /**
   * Read `paragraphs` aloud from paragraph `from`. `key` names what's being read (so the console
   * can show which block and paragraph is playing).
   */
  function speak(key, paragraphs, from = 0, { show = false } = {}) {
    if (!synth) return false;
    stop(true);
    const myRun = ++run;
    const v = voice();
    const parts = [];
    const plans = [];
    paragraphs.slice(from).forEach((p, i) => {
      const plan = speechPlan(p);
      plans[from + i] = plan;
      plan.pieces.forEach((text, j) => parts.push({ para: from + i, text, start: plan.starts[j], first: j === 0 }));
    });
    if (!parts.length) return false;
    showing = show && settings.showOnTv;
    current = { key, para: from };
    log('narrate', { key, from, paragraphs: paragraphs.length - from, chars: parts.reduce((n, p) => n + p.text.length, 0), voice: v?.name || '(browser default)', rate: settings.rate, pitch: settings.pitch });
    parts.forEach((part, i) => {
      const u = new SpeechSynthesisUtterance(part.text);
      if (v) { u.voice = v; u.lang = v.lang; }
      u.rate = settings.rate;
      u.pitch = settings.pitch;
      u.onstart = () => {
        if (myRun !== run || !current) return;
        if (part.first) cue({ op: 'para', key, para: part.para, text: plans[part.para].text, rate: settings.rate });
        cue({ op: 'at', char: part.start, until: part.start + part.text.length });
        if (current.para !== part.para) { current = { key, para: part.para }; onChange(); }
      };
      // word by word where the voice reports it (most Mac voices do), a few times a second at most
      u.onboundary = (e) => {
        if (myRun !== run || (e.name && e.name !== 'word')) return;
        const now = Date.now();
        if (now - lastBoundary < 250) return;
        lastBoundary = now;
        cue({ op: 'at', char: part.start + (e.charIndex || 0), until: part.start + part.text.length });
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
    if (was) cue({ op: 'end', why: 'stopped' });
    showing = false;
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
