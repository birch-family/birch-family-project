// Space Trio's sound is pinball's audio engine: the same synthesized hits, room reverb, mixer and
// layered music player, with a tune for each planet and this game's events mapped onto its sounds.

import { AudioEngine } from '../../pinball/src/audio/audio.js';
import { Music } from '../../pinball/src/audio/music.js';

// One tune per planet (pinball's music "spec"). The music gets fuller as things heat up.
export const TUNES = [
  { bpm: 112, root: 57, scale: 'minor', progression: [[0, 'm'], [8, 'M'], [3, 'M'], [10, 'M']], style: 'synthwave' },
  { bpm: 108, root: 52, scale: 'minor', progression: [[0, 'm'], [10, 'M'], [8, 'M'], [7, 'M']], style: 'shanty' },
  { bpm: 100, root: 59, scale: 'major', progression: [[0, 'M'], [9, 'm'], [5, 'M'], [7, 'M']], style: 'folk' },
  { bpm: 122, root: 52, scale: 'minor', progression: [[0, 'm'], [8, 'M'], [10, 'M'], [7, 'M']], style: 'synthwave' },
  { bpm: 130, root: 50, scale: 'minor', progression: [[0, 'm'], [5, 'm'], [8, 'M'], [7, 'M']], style: 'synthwave' },
];

const later = (fn) => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 400 }) : setTimeout(fn, 30));

export class SpaceAudio extends AudioEngine {
  constructor() {
    super();
    this.tunes = [];
    this.tune = -1;
    this.width = 1000; // of the field, to place sounds left and right
    this.starRun = 0;
  }

  /**
   * Switch to a planet's tune. Its long chords are rendered a note at a time while the page is
   * idle, so changing planets never makes the game stutter; the old tune plays until then.
   */
  playTune(i) {
    if (this.tune === i) return;
    this.tune = i;
    this.wantMusic = true;
    const go = () => {
      if (this.closed || !this.ctx || this.tune !== i) return;
      let m = this.tunes[i];
      if (!m) {
        m = this.tunes[i] = new Music(this.ctx, this.musicBus, TUNES[i]);
        m.todo = TUNES[i].progression.flatMap(([root, q]) => m.chordNotes(root, q)).map((n) => (TUNES[i].style === 'synthwave' ? n + 12 : n));
      }
      if (m.todo.length) {
        const n = m.todo.pop();
        if (TUNES[i].style === 'synthwave') m.inst('pad', n, m.barDur());
        else m.inst('pluck', n);
        later(go);
        return;
      }
      if (this.music && this.music !== m) this.music.stop();
      this.music = m;
      m.intensity = this.level ?? 1;
      if (!this.muted) startTune(m);
    };
    later(go);
  }

  mute(on) {
    this.setMuted(on);
    if (!this.music) return;
    if (on) this.music.stop();
    else if (this.wantMusic) startTune(this.music);
  }

  heat(n) {
    this.level = n;
    this.setIntensity(n);
  }

  pan(x) {
    return Math.max(-0.7, Math.min(0.7, (x / this.width - 0.5) * 1.4));
  }

  /** A game event (sim.js) to pinball's sounds. */
  onEvent(e) {
    if (!this.ready) return;
    const pan = this.pan(e.x);
    switch (e.type) {
      case 'fire': this.play('spin', { gain: 0.09, pan, rate: 0.62 + e.who * 0.06, reverb: 0.05, jitter: 0.06 }); break;
      case 'tick': this.play('plastic', { gain: 0.16, pan, reverb: 0.05 }); break;
      case 'bump': this.play('rubber', { gain: Math.min(0.5, 0.12 + e.size * 0.12), pan }); break;
      case 'pop':
        this.play('bumper', { gain: Math.min(0.85, 0.35 + e.size * 0.3), pan, rate: 1.25 - Math.min(0.4, e.size * 0.2), reverb: 0.35 });
        break;
      case 'star':
        // stars climb the scale of the tune that's playing
        this.starRun = (this.starRun + 1) % 8;
        if (this.music) this.music.chime(this.starRun, 0.3);
        this.play('rollover', { gain: 0.2, pan });
        break;
      case 'power': this.play('ballSave', { gain: 0.5, sting: true, rate: 1.2, reverb: 0.4 }); break;
      case 'heart': this.play('ballSave', { gain: 0.5, sting: true, rate: 0.9, reverb: 0.4 }); break;
      case 'join': this.play('bonusTick', { gain: 0.5, sting: true, reverb: 0.4 }); this.play('whoosh', { gain: 0.25, pan, rate: 1.4 }); break;
      case 'hurt': this.play('kickback', { gain: 0.75, pan }); this.play('metal', { gain: 0.4, pan, rate: 0.7 }); break;
      case 'down': this.play('drain', { gain: 0.8, reverb: 0.4 }); this.play('eject', { gain: 0.5, pan }); break;
      case 'rescue': this.play('ballSave', { gain: 0.6, sting: true, rate: 1.3, reverb: 0.5 }); this.play('whoosh', { gain: 0.4, pan, rate: 1.2 }); break;
      case 'trioReady': for (let k = 0; k < 4; k++) this.play('bonusTick', { gain: 0.5, sting: true, when: k * 0.09, rate: 1 + k * 0.12, reverb: 0.4 }); break;
      case 'trio':
        this.play('impact', { gain: 0.9, sting: true, reverb: 0.6, jitter: 0 });
        this.play('cannon', { gain: 0.8, sting: true, rate: 1.2, reverb: 0.5 });
        this.play('ballSave', { gain: 0.6, sting: true, rate: 1.5, when: 0.15, reverb: 0.5 });
        break;
      case 'bossShot': this.play('sling', { gain: 0.4, pan, rate: 0.8, reverb: 0.3 }); break;
      case 'warn': this.play('tilt', { gain: 0.6, sting: true, jitter: 0 }); this.play('rumble', { gain: 0.8, sting: true, reverb: 0.4 }); break;
      case 'boss': this.play('impact', { gain: 0.8, sting: true, reverb: 0.6, jitter: 0 }); break;
      case 'bossPop':
        this.play('cannon', { gain: 1, sting: true, rate: 0.75, reverb: 0.6 });
        this.play('impact', { gain: 0.8, sting: true, reverb: 0.6, when: 0.12 });
        for (let k = 0; k < 5; k++) this.play('bumper', { gain: 0.6, sting: true, when: 0.2 + k * 0.13, rate: 0.8 + k * 0.09, reverb: 0.4 });
        break;
      case 'clear': for (let k = 0; k < 3; k++) this.play('ballSave', { gain: 0.55, sting: true, when: 0.5 + k * 0.3, rate: 1 + k * 0.19, reverb: 0.5 }); this.play('whoosh', { gain: 0.7, sting: true, when: 1.6, rate: 0.7 }); break;
      case 'lost': this.play('drain', { gain: 0.9, sting: true, reverb: 0.4 }); break;
      case 'won': this.play('knocker', { gain: 0.9, sting: true }); for (let k = 0; k < 5; k++) this.play('ballSave', { gain: 0.6, sting: true, when: k * 0.35, rate: 0.8 + k * 0.14, reverb: 0.5 }); break;
      default: break;
    }
  }
}

// Like Music.start(), but without its up-front rendering: playTune has already done that.
function startTune(m) {
  if (m.playing) return;
  const progression = m.spec.progression;
  m.spec = { ...m.spec, progression: [] };
  m.start();
  m.spec = { ...m.spec, progression };
}
