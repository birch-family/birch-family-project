// Procedural, in-key background music per table with intensity layers.
// A lookahead scheduler queues short pre-rendered instrument samples on the audio clock, so
// timing is sample-accurate even when the main thread hiccups. Intensity:
//   0 attract (sparse)   1 normal play   2 multiball / mission / bonus   3 wizard / LEVEL UP

import { buf, addTone, addNoise, biquad, addSaw, pluck, fmBell, fadeOut, normalize, saturate, mtof, mix } from './synth.js';

const SCALES = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
};

export class Music {
  constructor(ctx, out, spec) {
    this.ctx = ctx;
    this.out = out;
    this.spec = spec;
    this.sr = ctx.sampleRate;
    this.scale = SCALES[spec.scale] || SCALES.minor;
    this.cache = new Map();
    this.intensity = 1;
    this.playing = false;
    this.step = 0;
    this.seed = 1;
    this.melodyDeg = 4;
    const style = spec.style;
    this.meter = style === 'shanty' ? 12 : 16; // 16th steps per bar (6/8 → 12 eighth-triplet-ish steps)
    this.stepDur = style === 'shanty' ? 60 / spec.bpm / 4 * (4 / 3) : 60 / spec.bpm / 4;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0.0001;
    this.bus.connect(out);
  }

  rand() {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  // ---------------------------------------------------------------- sample cache
  sample(key, make) {
    let b = this.cache.get(key);
    if (!b) {
      const data = make();
      b = this.ctx.createBuffer(1, data.length, this.sr);
      b.copyToChannel(data, 0);
      this.cache.set(key, b);
    }
    return b;
  }

  note(deg, oct = 0) {
    const s = this.scale;
    const o = Math.floor(deg / s.length);
    const i = ((deg % s.length) + s.length) % s.length;
    return this.spec.root + s[i] + 12 * (o + oct);
  }

  chord() {
    const prog = this.spec.progression;
    const bar = Math.floor(this.step / this.meter);
    return prog[bar % prog.length];
  }

  chordNotes(root, q) {
    const r = this.spec.root + root;
    return q === 'M' ? [r, r + 4, r + 7] : [r, r + 3, r + 7];
  }

  inst(kind, midi, dur) {
    const sr = this.sr;
    return this.sample(`${kind}:${midi}:${dur || ''}`, () => {
      const f = mtof(midi);
      switch (kind) {
        case 'kick': {
          const o = buf(sr, 0.45);
          addTone(o, sr, { f0: 150, f1: 44, dur: 0.45, decay: 0.16, amp: 1, sweep: 0.03 });
          addNoise(o, sr, { dur: 0.01, decay: 0.002, amp: 0.25 });
          return fadeOut(saturate(o, 1.6), sr, 0.03);
        }
        case 'snare': {
          const o = buf(sr, 0.35);
          addNoise(o, sr, { dur: 0.35, decay: 0.07, amp: 0.7, seed: 5 });
          biquad(o, sr, 'highpass', 900);
          addTone(o, sr, { f0: 230, f1: 180, dur: 0.12, decay: 0.04, amp: 0.5 });
          return fadeOut(normalize(o, 0.8), sr, 0.03);
        }
        case 'hat': {
          const o = buf(sr, 0.08);
          addNoise(o, sr, { dur: 0.08, decay: 0.015, amp: 0.6, seed: 8 });
          biquad(o, sr, 'highpass', 7000);
          return fadeOut(o, sr, 0.01);
        }
        case 'shaker': {
          const o = buf(sr, 0.1);
          addNoise(o, sr, { dur: 0.1, decay: 0.025, amp: 0.5, attack: 0.02, seed: 9 });
          biquad(o, sr, 'bandpass', 5000, 1.5);
          return fadeOut(o, sr, 0.01);
        }
        case 'bass': {
          const d = dur || 0.2;
          const o = buf(sr, d + 0.05);
          addSaw(o, sr, { f, dur: d, amp: 0.5, attack: 0.004, release: 0.04 });
          addSaw(o, sr, { f, dur: d, amp: 0.4, attack: 0.004, release: 0.04, detune: 9 });
          addTone(o, sr, { f0: f / 2, dur: d, decay: d, amp: 0.5 });
          biquad(o, sr, 'lowpass', 520, 1.6);
          return fadeOut(saturate(o, 1.2), sr, 0.02);
        }
        case 'pad': {
          const d = dur || 2;
          const o = buf(sr, d + 0.3);
          for (const det of [-10, 0, 11]) addSaw(o, sr, { f, dur: d + 0.25, amp: 0.12, attack: 0.35, release: 0.6, detune: det });
          biquad(o, sr, 'lowpass', 1500, 0.8);
          return o;
        }
        case 'arp': {
          const o = buf(sr, 0.3);
          addSaw(o, sr, { f, dur: 0.25, amp: 0.3, attack: 0.002, release: 0.2 });
          addSaw(o, sr, { f: f * 2, dur: 0.25, amp: 0.1, attack: 0.002, release: 0.2, detune: 6 });
          biquad(o, sr, 'lowpass', 3200, 2);
          return fadeOut(o, sr, 0.02);
        }
        case 'pluck': return pluck(sr, f, 1.4, 0.55, midi);
        case 'bright': return pluck(sr, f, 0.9, 0.85, midi + 3);
        case 'bell': return fmBell(sr, f, 1.6, 3.5, 2.2, 0.5);
        case 'chime': return fmBell(sr, f, 1.2, 2, 1.4, 0.35);
        default: return buf(sr, 0.01);
      }
    });
  }

  play(kind, midi, when, gain = 1, dur, pan = 0) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.inst(kind, midi, dur);
    const g = this.ctx.createGain();
    g.gain.value = gain;
    src.connect(g);
    if (pan && this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p);
      p.connect(this.bus);
    } else g.connect(this.bus);
    src.start(when);
  }

  // ---------------------------------------------------------------- transport
  start() {
    if (this.playing) return;
    this.playing = true;
    this.nextTime = this.ctx.currentTime + 0.1;
    this.bus.gain.cancelScheduledValues(this.ctx.currentTime);
    this.bus.gain.setTargetAtTime(this.level(), this.ctx.currentTime, 0.4);
    // warm the cache off the beat so the first bar never stutters
    for (const [r, q] of this.spec.progression) for (const m of this.chordNotes(r, q)) this.inst('pad', m, this.barDur());
    this.timer = setInterval(() => this.schedule(), 25);
  }

  stop() {
    this.playing = false;
    clearInterval(this.timer);
    this.bus.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.3);
  }

  barDur() {
    return this.stepDur * this.meter;
  }

  level() {
    return [0.32, 0.42, 0.5, 0.56][this.intensity];
  }

  setIntensity(n) {
    if (n === this.intensity) return;
    this.intensity = n;
    if (this.playing) this.bus.gain.setTargetAtTime(this.level(), this.ctx.currentTime, 0.5);
  }

  /** A melodic in-key chime for game moments (lanes, targets): quantized to the next 16th. */
  chime(degreeOffset = 0, gain = 0.5) {
    if (!this.playing) return;
    const [root] = this.chord();
    const base = this.scale.indexOf(root % 12);
    const deg = (base >= 0 ? base : 0) + degreeOffset;
    const t = Math.max(this.ctx.currentTime + 0.01, this.nextTime - this.stepDur);
    this.play('chime', this.note(deg, 2), t, gain);
  }

  schedule() {
    const ahead = this.ctx.currentTime + 0.14;
    while (this.nextTime < ahead) {
      this.tick(this.step, this.nextTime);
      this.step += 1;
      this.nextTime += this.stepDur;
    }
  }

  tick(step, t) {
    const I = this.intensity;
    const pos = step % this.meter;
    const [root, q] = this.chord();
    const notes = this.chordNotes(root, q);
    const style = this.spec.style;
    const swing = style === 'folk' && pos % 2 === 1 ? this.stepDur * 0.18 : 0;
    const tt = t + swing;

    if (style === 'synthwave') {
      if (pos === 0) for (const m of notes) this.play('pad', m + 12, t, I === 0 ? 0.5 : 0.35, this.barDur());
      if (I >= 1) {
        if (pos % 4 === 0) this.play('kick', 0, t, I >= 2 ? 0.9 : 0.7);
        if (pos === 4 || pos === 12) this.play('snare', 0, t, 0.45);
        if (pos % 2 === 0) this.play('hat', 0, t, pos % 4 === 2 ? 0.28 : 0.14);
        // driving 8th bass with octave pops
        if (pos % 2 === 0) this.play('bass', notes[0] - 12 + (pos % 8 === 6 ? 12 : 0), t, 0.55, this.stepDur * 1.8);
      }
      if (I >= 2) {
        const arp = [0, 1, 2, 1, 2, 0, 2, 1];
        this.play('arp', notes[arp[pos % 8]] + 24, t, 0.16 + (I >= 3 ? 0.06 : 0), undefined, pos % 2 ? 0.35 : -0.35);
        if (I >= 3 && pos % 2 === 1) this.play('hat', 0, t, 0.12);
      }
      if (I >= 3 && pos === 14) this.play('snare', 0, t, 0.3);
    } else if (style === 'shanty') {
      // 6/8 feel: 12 steps per bar, strong beats on 0 and 6
      if (pos === 0 || pos === 6) this.play('bass', notes[0] - 12 + (pos === 6 ? 7 : 0), t, 0.5, this.stepDur * 2.5);
      if (I >= 1 && (pos % 2 === 0) && pos !== 0 && pos !== 6) {
        for (const m of notes) this.play('pluck', m, t + (m - notes[0]) * 0.004, 0.18);
      }
      if (I >= 1 && (pos === 0 || pos === 6)) this.play('kick', 0, t, 0.5);
      if (I >= 1 && (pos === 3 || pos === 9)) this.play('shaker', 0, t, 0.3);
      if (I === 0 && pos === 0) for (const m of notes) this.play('pluck', m + 12, t, 0.15);
      if (I >= 2 && pos % 2 === 0) {
        this.melodyDeg += Math.round((this.rand() - 0.5) * 3);
        this.melodyDeg = Math.max(2, Math.min(10, this.melodyDeg));
        this.play('bright', this.note(this.melodyDeg, 1), t, 0.2);
      }
      if (I >= 3 && pos % 3 === 0) this.play('snare', 0, t, 0.2);
    } else {
      // folk: fingerpicked arpeggios, soft heartbeat kick, bells when it heats up
      const pick = [0, 2, 1, 2, 0, 2, 1, 2];
      if (pos % 2 === 0) this.play('pluck', notes[pick[(pos / 2) % 8]] + (pos % 8 === 4 ? 12 : 0), tt, 0.24, undefined, pos % 4 ? 0.25 : -0.25);
      if (pos === 0) this.play('bass', notes[0] - 12, t, 0.35, this.barDur() * 0.45);
      if (pos === 8) this.play('bass', notes[0] - 5, t, 0.3, this.barDur() * 0.4);
      if (I >= 1 && (pos === 0 || pos === 8)) this.play('kick', 0, t, 0.35);
      if (I >= 1 && pos % 4 === 2) this.play('shaker', 0, tt, 0.18);
      if (I >= 2 && pos % 4 === 0) {
        this.melodyDeg += Math.round((this.rand() - 0.5) * 4);
        this.melodyDeg = Math.max(3, Math.min(11, this.melodyDeg));
        this.play('bell', this.note(this.melodyDeg, 1), t, 0.14);
      }
      if (I >= 3 && pos % 2 === 1) this.play('hat', 0, tt, 0.08);
    }
    void mix;
  }
}
