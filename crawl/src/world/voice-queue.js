// The AI GM's voice, one clip at a time. Rulings can land faster than they can be spoken, so clips wait
// their turn here instead of cutting each other off.
// Pure: no DOM and no audio. `play(clip)` does the sound and returns `{ done, stop }`, where `done`
// resolves to 'ended', or to 'blocked' when the browser won't play sound until the player taps.

/** Older than this and a clip is history, not news (the relay hands the last one to every new page). */
export const VOICE_MAX_AGE_MS = 3 * 60 * 1000;

export function createVoiceQueue({ play, onChange = () => {}, maxWaiting = 8 }) {
  let waiting = [];
  let current = null; // { clip, stop }
  let last = null;
  let blocked = false;
  const seen = [];

  function next() {
    if (current || blocked || !waiting.length) return;
    const clip = waiting.shift();
    const mine = { clip, stop: () => {} };
    current = mine;
    last = clip;
    onChange();
    Promise.resolve()
      .then(() => (current === mine ? play(clip) : null))
      .then((p) => {
        if (!p) return 'ended';
        if (current !== mine) { p.stop?.(); return 'ended'; } // stopped while it was being decoded
        mine.stop = p.stop || mine.stop;
        return p.done;
      })
      .catch(() => 'ended') // a broken clip must not silence the ones behind it
      .then((how) => {
        if (current !== mine) return;
        current = null;
        if (how === 'blocked') { blocked = true; waiting.unshift(clip); }
        onChange();
        next();
      });
  }

  return {
    /** Add a clip to the line. False if it was already heard or queued. */
    add(clip) {
      if (!clip?.id || seen.includes(clip.id)) return false;
      seen.push(clip.id);
      if (seen.length > 60) seen.shift();
      waiting.push(clip);
      if (waiting.length > maxWaiting) waiting = waiting.slice(-maxWaiting);
      next();
      return true;
    },
    /** The player tapped, so the browser allows sound now. */
    resume() {
      if (!blocked) return;
      blocked = false;
      onChange();
      next();
    },
    /** Hear the latest clip again, unless something is already playing or waiting. */
    replay() {
      if (!last || current || waiting.length) return;
      waiting.push(last);
      next();
    },
    /** Silence, now: drops everything waiting. */
    stop() {
      waiting = [];
      blocked = false;
      const was = current;
      current = null;
      was?.stop();
      onChange();
    },
    state: () => ({ playing: current?.clip || null, waiting: waiting.length, blocked }),
  };
}
