// Skeeball's sound: the pinball audio engine (mixer, room, synth, music scheduler) with its own
// band, a few wooden and crowd sounds, and its own event → sound mapping.

import { AudioEngine } from '../../pinball/src/audio/audio.js';
import { Music } from '../../pinball/src/audio/music.js';
import {
  buf, addTone, addModes, addNoise, biquad, mix, fadeOut, normalize, saturate, pluck, mtof, rng,
} from '../../pinball/src/audio/synth.js';

/** A small boardwalk combo: walking bass, brushes, finger snaps and a theatre organ. */
export class BoardwalkMusic extends Music {
  inst(kind, midi, dur) {
    const sr = this.sr;
    const f = mtof(midi);
    switch (kind) {
      case 'organ': return this.sample(`organ:${midi}:${dur}`, () => {
        const o = buf(sr, dur + 0.08);
        const n = Math.floor(dur * sr);
        const bars = [[0.5, 0.28], [1, 0.5], [1.5, 0.22], [2, 0.3], [3, 0.12], [4, 0.1]];
        for (let i = 0; i < o.length; i += 1) {
          const t = i / sr;
          const env = Math.min(1, t / 0.006) * (i < n ? 1 : Math.max(0, 1 - (i - n) / (0.07 * sr)));
          const wob = 1 + 0.12 * Math.sin(2 * Math.PI * 6.4 * t);
          let s = 0;
          for (const [h, a] of bars) s += Math.sin(2 * Math.PI * f * h * t + 0.12 * Math.sin(2 * Math.PI * 6.4 * t)) * a;
          o[i] = s * env * wob * 0.5;
        }
        // key click
        addTone(o, sr, { f0: f * 3, dur: 0.05, decay: 0.012, amp: 0.18 });
        return o;
      });
      case 'upright': return this.sample(`upright:${midi}`, () => {
        const o = pluck(sr, f, 0.6, 0.25, midi + 11);
        addTone(o, sr, { f0: f, dur: 0.5, decay: 0.16, amp: 0.7, attack: 0.004 });
        biquad(o, sr, 'lowpass', 900, 0.8);
        return fadeOut(normalize(o, 0.85), sr, 0.06);
      });
      case 'snap': return this.sample('snap', () => {
        const o = buf(sr, 0.16);
        addNoise(o, sr, { dur: 0.16, decay: 0.022, amp: 0.9, seed: 61 });
        biquad(o, sr, 'bandpass', 2100, 2.4);
        addTone(o, sr, { f0: 1500, f1: 1150, dur: 0.05, decay: 0.012, amp: 0.25 });
        return fadeOut(normalize(o, 0.8), sr, 0.03);
      });
      case 'brush': return this.sample('brush', () => {
        const o = buf(sr, 0.2);
        addNoise(o, sr, { dur: 0.2, decay: 0.06, amp: 0.6, attack: 0.012, seed: 62 });
        biquad(o, sr, 'bandpass', 5200, 0.7);
        return fadeOut(normalize(o, 0.6), sr, 0.04);
      });
      case 'brass': return this.sample(`brass:${midi}`, () => {
        const o = buf(sr, 0.34);
        for (let h = 1; h <= 7; h += 1) addTone(o, sr, { f0: f * h, dur: 0.3, decay: 0.16 / Math.sqrt(h), amp: 0.34 / h, attack: 0.012 + h * 0.003 });
        return fadeOut(saturate(o, 1.4), sr, 0.06);
      });
      default: return super.inst(kind, midi, dur);
    }
  }

  start() {
    // the base class warms up pad chords this band never plays; warm the organ stabs instead
    if (this.playing) return;
    const spec = this.spec;
    this.spec = { ...spec, progression: [] };
    super.start();
    this.spec = spec;
    for (const [r, q] of spec.progression) for (const m of this.chordNotes(r, q)) this.inst('organ', m + 12, 0.16);
  }

  tick(step, t) {
    const I = this.intensity;
    const pos = step % this.meter;
    const bar = Math.floor(step / this.meter);
    const [root, q] = this.chord();
    const notes = this.chordNotes(root, q);
    const beat = pos >> 2;
    const onBeat = pos % 4 === 0;
    const off = pos % 4 === 2;
    const swung = t + (off ? this.stepDur * 0.62 : 0); // the "and" of each beat lands late

    if (onBeat) {
      const walk = [0, 4, 7, bar % 2 ? 10 : 9][beat];
      this.play('upright', notes[0] - 12 + walk - (notes[0] > 60 ? 12 : 0), t, I === 0 ? 0.36 : 0.5);
      if (beat % 2 === 1) this.play('snap', 0, t, I === 0 ? 0.22 : 0.34);
    }
    if (I === 0) {
      if (pos === 0) for (const m of notes) this.play('organ', m + 12, t, 0.07, 0.9);
      return;
    }
    if (onBeat) this.play('brush', 0, t, beat % 2 ? 0.26 : 0.14);
    if (off) this.play('brush', 0, swung, 0.12);
    if (pos === 0 || (I >= 2 && pos === 8)) this.play('kick', 0, t, 0.42);
    // organ comping on the off-beats, a different rhythm every other bar
    const comp = bar % 2 ? [2, 10] : [2, 6, 14];
    if (comp.includes(pos)) for (const m of notes) this.play('organ', m + 12, swung, 0.12, 0.16);
    // a wandering organ tune that always comes home to a chord note on the beat
    if (I >= 2 && (onBeat || (off && this.rand() < 0.55))) {
      if (onBeat && beat % 2 === 0) {
        const target = notes[Math.floor(this.rand() * 3)] + 24;
        this.lead = target;
      } else this.lead = (this.lead || notes[0] + 24) + [-3, -2, 2, 3, 5][Math.floor(this.rand() * 5)];
      this.lead = Math.max(notes[0] + 19, Math.min(notes[0] + 36, this.lead));
      this.play('organ', this.lead, swung, 0.13, onBeat ? 0.2 : 0.12);
    }
    if (I >= 3) {
      if (pos === 0 || pos === 6) for (const m of notes) this.play('brass', m + 12, pos === 6 ? swung : t, 0.15);
      if (pos === 12) this.play('snare', 0, t, 0.28);
      if (off) this.play('hat', 0, swung, 0.14);
    }
  }
}

const wood = (o, sr, k, amp, start = 0) => addModes(o, sr, [[142 * k, 0.05, 0.9], [331 * k, 0.035, 0.6], [612 * k, 0.02, 0.35], [1180 * k, 0.01, 0.2]], start, amp);

/** Sounds pinball doesn't have. name → [variants, recipe] */
const EXTRA = {
  thunk: [3, (sr, v) => { // hard ball on wood
    const o = buf(sr, 0.4);
    wood(o, sr, 0.94 + v * 0.06, 1);
    addTone(o, sr, { f0: 105, f1: 62, dur: 0.25, decay: 0.05, amp: 0.7 });
    addNoise(o, sr, { dur: 0.01, decay: 0.002, amp: 0.4, seed: 500 + v });
    return fadeOut(normalize(o, 0.85), sr, 0.05);
  }],
  ringHit: [3, (sr, v) => { // hollow plastic hoop
    const o = buf(sr, 0.3);
    addModes(o, sr, [[410 + v * 34, 0.045, 0.7], [905 + v * 40, 0.03, 0.45], [1730, 0.016, 0.25]]);
    addNoise(o, sr, { dur: 0.012, decay: 0.003, amp: 0.4, seed: 510 + v });
    return fadeOut(normalize(o, 0.75), sr, 0.04);
  }],
  chute: [2, (sr, v) => { // down the hole and rattling away under the machine
    const o = buf(sr, 1);
    let t = 0;
    for (let k = 0; k < 7; k += 1) {
      wood(o, sr, 0.8 - k * 0.03 + v * 0.05, 0.9 * Math.pow(0.68, k), t);
      t += 0.1 - k * 0.006;
    }
    biquad(o, sr, 'lowpass', 1500);
    return fadeOut(normalize(o, 0.85), sr, 0.15);
  }],
  bell: [1, (sr) => { // the brass bell on top of the machine
    const o = buf(sr, 1.6);
    for (const [t, a] of [[0, 1], [0.13, 0.85], [0.26, 0.95], [0.39, 0.7]]) addModes(o, sr, [[1244, 0.5, 0.6], [2510, 0.32, 0.35], [3720, 0.2, 0.25], [5230, 0.1, 0.14]], t, a);
    return fadeOut(normalize(o, 0.7), sr, 0.3);
  }],
  cheer: [2, (sr, v) => crowd(sr, 1.7, [720, 1250, 2400], 0.25, 520 + v * 9, true)],
  aww: [1, (sr) => crowd(sr, 1.1, [420, 680], 0.12, 540, false)],
  ticket: [3, (sr, v) => { // one ticket clicking out of the slot
    const o = buf(sr, 0.09);
    addNoise(o, sr, { dur: 0.07, decay: 0.012, amp: 0.7, seed: 560 + v });
    biquad(o, sr, 'bandpass', 2600 + v * 260, 1.4);
    addModes(o, sr, [[980 + v * 60, 0.012, 0.3]]);
    return fadeOut(normalize(o, 0.6), sr, 0.02);
  }],
};

// a handful of voices: noise through vowel-like bands that swell and die away, plus clapping
function crowd(sr, dur, bands, swell, seed, claps) {
  const o = buf(sr, dur);
  bands.forEach((f, k) => {
    const n = buf(sr, dur);
    addNoise(n, sr, { dur, decay: dur * 0.34, amp: 0.8 / (k + 1), attack: swell, seed: seed + k });
    biquad(n, sr, 'bandpass', f, 1.6);
    for (let i = 0; i < n.length; i += 1) n[i] *= 1 + 0.35 * Math.sin((i / sr) * (31 + k * 9) + k);
    mix(o, n, 1, 0, sr);
  });
  if (claps) {
    const r = rng(seed + 7);
    for (let k = 0; k < 26; k += 1) addNoise(o, sr, { dur: 0.03, decay: 0.007, amp: 0.1 + 0.08 * Math.abs(r()), start: 0.1 + (dur - 0.5) * Math.abs(r()), seed: seed + 20 + k });
  }
  return fadeOut(normalize(o, 0.6), sr, 0.25);
}

export class SkeeAudio extends AudioEngine {
  build() {
    super.build();
    const c = this.ctx;
    const todo = Object.entries(EXTRA);
    // one recipe per slice, so the first tap never freezes a slow tablet
    const next = () => {
      this.extraTimer = null;
      if (this.closed || !this.ctx || !todo.length) return;
      const [name, [variants, make]] = todo.shift();
      this.buffers[name] = Array.from({ length: variants }, (_, v) => {
        const data = make(c.sampleRate, v);
        const b = c.createBuffer(1, data.length, c.sampleRate);
        b.copyToChannel(data, 0);
        return b;
      });
      this.extraTimer = setTimeout(next, 12);
    };
    this.extraTimer = setTimeout(next, 10);
  }

  close() {
    clearTimeout(this.extraTimer);
    super.close();
  }

  setTheme(theme) {
    if (this.music && this.theme === theme) return;
    this.theme = theme;
    if (!this.ready || !this.roll) return;
    if (this.music) this.music.stop();
    this.music = new BoardwalkMusic(this.ctx, this.musicBus, theme.music);
    if (this.wantMusic) this.startMusic();
  }

  setMuted(m) {
    super.setMuted(m);
    // the engine doesn't start music while muted, so start it on the way back
    if (!m && this.wantMusic) this.startMusic();
  }

  chime(deg, gain) { if (this.music) this.music.chime(deg, gain); }

  onEvent(e) {
    if (!this.ready) return;
    const pan = e.x === undefined ? 0 : Math.max(-0.7, Math.min(0.7, e.x / 420));
    const k = Math.min(1, (e.impact || 0) / 1500);
    switch (e.type) {
      case 'gameStart': this.play('bell', { gain: 0.4, sting: true, jitter: 0 }); break;
      case 'pick': this.play('ticket', { gain: 0.4 }); this.play('bonusTick', { gain: 0.3, rate: 0.9, reverb: 0.3, jitter: 0 }); this.play('bonusTick', { gain: 0.3, rate: 1.35, when: 0.09, reverb: 0.3, jitter: 0 }); break;
      case 'ballReady': this.play('ticket', { gain: 0.5, reverb: 0.1 }); this.play('ball', { gain: 0.25, when: 0.06, rate: 0.6 });
        if (e.wind) this.play('whoosh', { gain: 0.22 + Math.abs(e.wind) * 0.2, rate: 0.45, when: 0.15, reverb: 0.4, pan: e.wind * 0.5 });
        if (e.gate) { this.play('gate', { gain: 0.5, rate: 0.55, when: 0.1 }); this.play('thunk', { gain: 0.4, rate: 0.7, when: 0.6 }); }
        if (e.bonus) { this.play('bell', { gain: 0.5, sting: true, when: 0.7, jitter: 0 }); this.play('ballSave', { gain: 0.5, sting: true, when: 0.9, reverb: 0.5 }); }
        break;
      case 'windup': this.play('gate', { gain: 0.22, rate: 0.7 }); break;
      case 'chargeTick': this.play('spin', { gain: 0.16 + e.power * 0.16, rate: 0.7 + e.power * 0.8, reverb: 0.04, jitter: 0 }); break;
      case 'swing': this.play('whoosh', { gain: 0.16 + e.power * 0.3, rate: 1 + e.power * 0.4, reverb: 0.1 }); break;
      case 'roll': this.play('thunk', { gain: 0.45, rate: 0.9 }); break;
      case 'hop': this.play('thunk', { gain: 0.35, rate: 1.35, pan, reverb: 0.3 }); break;
      case 'land': this.play('thunk', { gain: 0.35 + k * 0.4, rate: 1.1, pan, reverb: 0.3 }); break;
      case 'hit': {
        const name = { ring: 'ringHit', rail: 'thunk', wood: 'thunk', board: 'thunk', net: 'rubber', gate: 'rubber' }[e.mat];
        this.play(name, { gain: 0.1 + k * 0.6, rate: 0.92 + k * 0.2, pan, reverb: 0.25 });
        break;
      }
      case 'sunk': this.play('chute', { gain: 0.75, pan, reverb: 0.35 }); break;
      case 'gutter': this.play('chute', { gain: 0.5, rate: 0.75, pan }); this.play('aww', { gain: 0.35, when: 0.15, jitter: 0 }); break;
      case 'back': this.play('thunk', { gain: 0.3, rate: 0.7 }); break;
      case 'score': {
        const steps = { 10: 1, 20: 2, 30: 3, 40: 4, 50: 5, 100: 7, 500: 7 }[e.points] || 0;
        for (let i = 0; i < steps; i += 1) this.play('bonusTick', { gain: 0.3, sting: true, when: i * 0.07, rate: Math.pow(2, [0, 4, 7, 12, 16, 19, 24][i] / 12) * 0.5, reverb: 0.4, jitter: 0 });
        if (e.points >= 50) this.play('cheer', { gain: e.points >= 100 ? 0.6 : 0.36, sting: true, reverb: 0.4 });
        if (e.points >= 100) { this.play('bell', { gain: 0.6, sting: true, jitter: 0 }); this.play('knocker', { gain: 0.6, sting: true }); }
        if (e.points === 500) { this.play('impact', { gain: 0.6, sting: true, when: 0.2, reverb: 0.5, jitter: 0 }); this.play('cheer', { gain: 0.6, sting: true, when: 0.9, reverb: 0.5 }); this.play('bell', { gain: 0.5, sting: true, when: 1.1, jitter: 0 }); }
        if (e.hot) this.play('ballSave', { gain: 0.45, sting: true, when: 0.12, reverb: 0.4 });
        break;
      }
      case 'fireOn': this.play('impact', { gain: 0.5, sting: true, reverb: 0.5, jitter: 0, rate: 1.2 }); this.play('bell', { gain: 0.4, sting: true, when: 0.1, jitter: 0 }); break;
      case 'fireOff': this.play('splash', { gain: 0.25, rate: 1.5 }); break;
      case 'gameOver': this.play('cheer', { gain: 0.5, sting: true, when: 0.2, reverb: 0.4 }); this.play('bell', { gain: 0.4, sting: true, jitter: 0 }); break;
      case 'ticket': this.play('ticket', { gain: 0.4, sting: true, reverb: 0.05 }); break;
      default: break;
    }
  }
}
