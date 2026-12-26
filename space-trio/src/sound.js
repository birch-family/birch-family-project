// Space Trio's sound: pinball's audio engine (mixer, room reverb, slow motion) and some of its
// synthesized hits, with this game's own music (tunes.js) and space sounds (sfx.js).

import { AudioEngine } from '../../pinball/src/audio/audio.js';
import { SFX, TAKES } from './sfx.js';
import { TUNES, makeTune } from './tunes.js';

const later = (fn) => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 120 }) : setTimeout(fn, 30));

export class SpaceAudio extends AudioEngine {
  constructor() {
    super();
    this.tunes = [];
    this.tune = -1;
    this.width = 1000; // of the field, to place sounds left and right
    this.starRun = 0;
  }

  build() {
    super.build();
    // ours, one sound at a time so the first tap doesn't stutter; the most used ones first
    const todo = Object.keys(SFX);
    const next = () => {
      if (this.closed || !this.ctx) return;
      const name = todo.shift();
      this.buffers[name] = Array.from({ length: TAKES[name] || 1 }, (_, v) => {
        const data = SFX[name](this.ctx.sampleRate, v);
        const b = this.ctx.createBuffer(1, data.length, this.ctx.sampleRate);
        b.copyToChannel(data, 0);
        return b;
      });
      if (todo.length) setTimeout(next, 12);
    };
    next();
  }

  /** Pull the music down for a moment, so a big explosion has room. */
  duck(depth, seconds) {
    if (!this.ctx) return;
    const g = this.musicBus.gain;
    const now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(0.75 * (1 - depth), now, 0.02);
    g.setTargetAtTime(0.75, now + seconds * 0.4, seconds * 0.35);
  }

  /**
   * Switch to a planet's tune. Its longer notes are rendered a few at a time while the page is
   * idle, so changing planets never makes the game stutter; the old tune plays until then.
   */
  playTune(i) {
    if (this.tune === i) return;
    this.tune = i;
    this.wantMusic = true;
    const go = (idle) => {
      if (this.closed || !this.ctx || this.tune !== i) return;
      let m = this.tunes[i];
      if (!m) {
        m = this.tunes[i] = makeTune(this.ctx, this.musicBus, TUNES[i]);
        m.todo ||= TUNES[i].progression.flatMap(([root, q]) => m.chordNotes(root, q)).map((n) => ['pad', n + 12, m.barDur()]);
      }
      if (m.todo.length) {
        do m.inst(...m.todo.pop()); while (m.todo.length && idle?.timeRemaining?.() > 6);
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

  /** What each game event (sim.js) sounds like. */
  onEvent(e) {
    if (!this.ready) return;
    const pan = this.pan(e.x);
    switch (e.type) {
      case 'fire': this.play('laser', { gain: 0.13, pan, rate: 0.86 + e.who * 0.12, reverb: 0.06, jitter: 0.05 }); break;
      case 'tick': this.play('plastic', { gain: 0.14, pan, reverb: 0.05 }); break;
      case 'bump': this.play('rubber', { gain: Math.min(0.45, 0.1 + e.size * 0.1), pan }); break;
      case 'pop':
        if (e.kind === 'worm') this.play('squish', { gain: 0.55, pan, reverb: 0.2, jitter: 0.12 });
        else if (e.kind === 'saucer' || e.kind === 'dart') this.play('zap', { gain: 0.5, pan, reverb: 0.35, jitter: 0.08 });
        else this.play('crack', { gain: e.size > 1 ? 0.7 : 0.42, pan, rate: e.size > 1 ? 0.9 : 1.35, reverb: 0.3, jitter: 0.08 });
        break;
      case 'star':
        // stars climb the scale of the tune that's playing
        this.starRun = (this.starRun + 1) % 8;
        if (this.music) this.music.chime(this.starRun, 0.26);
        this.play('sparkle', { gain: 0.16, pan, reverb: 0.4 });
        break;
      case 'power': this.play('ballSave', { gain: 0.5, sting: true, rate: 1.2, reverb: 0.4 }); break;
      case 'heart': this.play('ballSave', { gain: 0.5, sting: true, rate: 0.9, reverb: 0.4 }); break;
      case 'gotBomb': this.play('bombGet', { gain: 0.65, sting: true, reverb: 0.4, jitter: 0 }); break;
      case 'bomb': this.play('bombLaunch', { gain: 0.75, pan, reverb: 0.3 }); break;
      case 'boom': this.play('bombBoom', { gain: 1, sting: true, reverb: 0.5 }); this.duck(0.65, 1.1); break;
      case 'join': this.play('bonusTick', { gain: 0.5, sting: true, reverb: 0.4 }); this.play('whoosh', { gain: 0.25, pan, rate: 1.4 }); break;
      case 'hurt': this.play('hit', { gain: 0.75, pan, reverb: 0.3 }); break;
      case 'down': this.play('hit', { gain: 0.7, pan, rate: 0.75, reverb: 0.4 }); this.play('bubble', { gain: 0.7, pan, when: 0.12, reverb: 0.5 }); break;
      case 'rescue': this.play('free', { gain: 0.7, sting: true, reverb: 0.5 }); break;
      case 'trioReady': for (let k = 0; k < 4; k++) this.play('bonusTick', { gain: 0.5, sting: true, when: k * 0.09, rate: 1 + k * 0.12, reverb: 0.4 }); break;
      case 'trio':
        this.play('impact', { gain: 0.8, sting: true, reverb: 0.6, jitter: 0 });
        this.play('bombBoom', { gain: 0.8, sting: true, rate: 1.25, reverb: 0.5 });
        this.play('free', { gain: 0.7, sting: true, rate: 1.2, when: 0.15, reverb: 0.5 });
        this.duck(0.6, 1.4);
        break;
      case 'bossShot': this.play('zap', { gain: 0.3, pan, rate: 0.6, reverb: 0.3 }); break;
      case 'warn': this.play('tilt', { gain: 0.45, sting: true, jitter: 0 }); this.play('rumble', { gain: 0.8, sting: true, reverb: 0.4 }); break;
      case 'boss': this.play('roar', { gain: 0.9, sting: true, reverb: 0.6, jitter: 0 }); break;
      case 'bossPop':
        this.play('bombBoom', { gain: 1, sting: true, rate: 0.8, reverb: 0.6, jitter: 0 });
        for (let k = 0; k < 5; k++) this.play('crack', { gain: 0.6, sting: true, when: 0.25 + k * 0.15, rate: 0.75 + k * 0.1, reverb: 0.4 });
        this.duck(0.8, 2);
        break;
      case 'clear': for (let k = 0; k < 3; k++) this.play('ballSave', { gain: 0.5, sting: true, when: 0.6 + k * 0.3, rate: 1 + k * 0.19, reverb: 0.5 }); this.play('warp', { gain: 0.8, sting: true, when: 1.1, reverb: 0.4, jitter: 0 }); break;
      case 'lost': this.play('bubble', { gain: 0.8, sting: true, rate: 0.7, reverb: 0.5 }); break;
      case 'won': for (let k = 0; k < 5; k++) this.play('free', { gain: 0.6, sting: true, when: k * 0.4, rate: 0.8 + k * 0.12, reverb: 0.5 }); break;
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
