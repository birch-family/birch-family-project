// The music. Planets 1 to 3 have tunes written for this game: each is 16 bars with its own chords,
// bass line, drums, melody and instruments. Planets 4 and 5 use pinball's synthwave player with
// their own keys and chords. Everything is synthesized; `intensity` (0 to 3) adds layers as it heats up.

import { Music } from '../../pinball/src/audio/music.js';
import { addNoise, addTone, addSaw, biquad, buf, fadeOut, fmBell, mix, mtof, normalize, saturate } from '../../pinball/src/audio/synth.js';

const STEPS = 16;

// Melodies are one string per bar: "step note length", in 16ths.
const line = (...bars) => bars.map((bar) => bar.split(',').filter((n) => n.trim()).map((n) => {
  const [step, name, len] = n.trim().split(/\s+/);
  return [Number(step), midi(name), Number(len)];
}));

/** "F#5" to a MIDI number (C4 is 60). */
export function midi(name) {
  const [, letter, sign, octave] = /^([A-G])([#b]?)(\d)$/.exec(name);
  return { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[letter] + (sign === '#' ? 1 : sign === 'b' ? -1 : 0) + 12 * (Number(octave) + 1);
}
const chord = (text) => text.split(' ').map(midi);
const twice = (list) => [...list, ...list];

export const TUNES = [
  // Moon Rocks: bouncy space disco in G major. Electric piano, octave bass, a whistled hook.
  {
    name: 'Moonwalk Disco', style: 'disco', bpm: 117, root: 55, scale: 'major', swing: 0,
    progression: [[5, 'M'], [4, 'm'], [9, 'm'], [7, 'M'], [5, 'M'], [4, 'm'], [2, 'm'], [7, 'M'], [9, 'm'], [5, 'M'], [0, 'M'], [7, 'M'], [9, 'm'], [5, 'M'], [0, 'M'], [7, 'M']],
    chords: [
      ...['E4 G4 B4 D5', 'D4 F#4 A4 B4', 'D4 G4 B4 F#5', 'D4 F#4 A4 E5', 'E4 G4 B4 D5', 'D4 F#4 A4 B4', 'E4 G4 A4 C5', 'D4 G4 A4 C5'],
      ...twice(['D4 G4 B4 E5', 'E4 G4 B4 C5', 'D4 G4 B4 D5', 'D4 F#4 A4 D5']),
    ].map(chord),
    bass: ['C2', 'B1', 'E2', 'D2', 'C2', 'B1', 'A1', 'D2', ...twice(['E2', 'C2', 'G1', 'D2'])].map(midi),
    melody: line(
      '0 B4 3, 3 D5 3, 6 G5 5, 12 F#5 2, 14 D5 2', '0 F#5 5, 6 D5 3, 10 B4 5', '0 G4 3, 3 B4 3, 6 D5 4, 10 E5 2, 12 F#5 4', '0 E5 3, 3 D5 3, 6 A4 8',
      '0 B4 3, 3 D5 3, 6 G5 5, 12 F#5 2, 14 D5 2', '0 F#5 3, 3 A5 3, 6 F#5 5, 12 D5 4', '0 E5 3, 3 G5 3, 6 E5 2, 8 C5 4, 12 B4 2, 14 C5 2', '0 D5 9, 12 A4 2, 14 B4 2',
      '0 B5 6, 6 A5 2, 8 G5 6, 14 F#5 2', '0 E5 10, 12 D5 2, 14 E5 2', '0 G5 6, 6 F#5 2, 8 D5 8', '0 A4 4, 4 D5 4, 8 F#5 8',
      '0 B5 6, 6 A5 2, 8 G5 6, 14 A5 2', '0 E5 4, 4 G5 4, 8 B5 8', '0 D6 6, 6 B5 2, 8 G5 8', '0 A5 8, 8 F#5 4, 12 D5 4',
    ),
  },
  // Slime Planet: squelchy swung funk in C dorian. Rubber bass, clav stabs, drips, a talking lead.
  {
    name: 'Slime Funk', style: 'funk', bpm: 102, root: 48, scale: 'dorian', swing: 0.3,
    progression: [[0, 'm'], [0, 'm'], [5, 'M'], [0, 'm'], [8, 'M'], [7, 'M'], [0, 'm'], [0, 'm'], [5, 'M'], [5, 'M'], [0, 'm'], [0, 'm'], [8, 'M'], [10, 'M'], [0, 'm'], [7, 'M']],
    chords: ['Eb4 G4 Bb4', 'Eb4 G4 Bb4', 'Eb4 A4 C5', 'Eb4 G4 Bb4', 'Eb4 Ab4 C5', 'F4 G4 B4', 'Eb4 G4 Bb4', 'Eb4 G4 C5',
      'Eb4 A4 C5', 'F4 A4 C5', 'Eb4 G4 Bb4', 'Eb4 G4 D5', 'Eb4 Ab4 C5', 'D4 F4 Bb4', 'Eb4 G4 C5', 'F4 G4 B4'].map(chord),
    bass: ['C2', 'C2', 'F1', 'C2', 'Ab1', 'G1', 'C2', 'C2', 'F1', 'F1', 'C2', 'C2', 'Ab1', 'Bb1', 'C2', 'G1'].map(midi),
    melody: line(
      '2 G4 2, 4 Bb4 2, 6 C5 5', '2 Eb5 2, 4 D5 2, 6 C5 2, 8 Bb4 2, 10 G4 4', '2 A4 2, 4 C5 2, 6 Eb5 5, 12 F5 3', '0 Eb5 2, 2 C5 2, 4 Bb4 2, 6 C5 6',
      '2 Eb5 2, 4 C5 2, 6 Ab4 4, 12 C5 2, 14 Eb5 2', '0 D5 4, 4 B4 2, 6 D5 2, 8 F5 6', '0 G5 2, 2 F5 2, 4 Eb5 2, 6 C5 6', '8 Bb4 2, 10 B4 2, 12 C5 3',
      '0 C5 6, 6 D5 2, 8 Eb5 7', '4 A4 4, 8 C5 4, 12 Eb5 4', '0 D5 4, 4 C5 9', '',
      '0 Eb5 6, 6 F5 2, 8 G5 7', '0 F5 4, 4 D5 4, 8 Bb4 7', '0 C5 4, 4 Eb5 4, 8 G5 7', '0 F5 4, 4 D5 4, 8 B4 7',
    ),
  },
  // Ice World: wide and glassy in D flat. Bells in threes against the beat, soft choir, slow melody.
  {
    name: 'Aurora', style: 'ice', bpm: 134, root: 49, scale: 'major', swing: 0,
    progression: [[0, 'M'], [0, 'M'], [9, 'm'], [9, 'm'], [5, 'M'], [5, 'M'], [7, 'M'], [7, 'M'], [2, 'm'], [2, 'm'], [7, 'M'], [7, 'M'], [4, 'm'], [4, 'm'], [5, 'M'], [5, 'M']],
    chords: ['F4 Ab4 C5 Eb5', 'F4 Ab4 C5 Eb5', 'F4 Ab4 Db5 C5', 'F4 Ab4 Db5 C5', 'F4 Bb4 Db5 Ab4', 'F4 Bb4 Db5 Ab4', 'Eb4 Ab4 C5 F5', 'Eb4 Ab4 C5 F5',
      'Gb4 Bb4 Db5 F5', 'Gb4 Bb4 Db5 F5', 'Eb4 Ab4 C5 Bb4', 'Eb4 Ab4 C5 Bb4', 'F4 Ab4 C5 Eb5', 'F4 Ab4 C5 Eb5', 'Gb4 Bb4 Db5 F5', 'Gb4 Bb4 Db5 F5'].map(chord),
    bass: ['Db2', 'Db2', 'Bb1', 'Bb1', 'Gb1', 'Gb1', 'Ab1', 'Ab1', 'Eb2', 'Eb2', 'Ab1', 'Ab1', 'F1', 'F1', 'Gb1', 'Gb1'].map(midi),
    melody: line(
      '0 Ab5 12, 12 F5 4', '0 Eb5 14', '0 Db5 8, 8 F5 8', '0 Ab5 14', '0 Bb5 12, 12 Ab5 4', '0 F5 14', '0 Eb5 8, 8 F5 4, 12 Ab5 4', '0 Eb5 14',
      '0 Gb5 8, 8 F5 8', '0 Db5 14', '0 C5 8, 8 Eb5 8', '0 Ab5 14', '0 C6 12, 12 Ab5 4', '0 F5 14', '0 Bb5 8, 8 Db6 8', '0 C6 14',
    ),
  },
  // Lava Land and Planet Zorp, played by pinball's Music
  { bpm: 122, root: 52, scale: 'minor', progression: [[0, 'm'], [8, 'M'], [10, 'M'], [7, 'M']], style: 'synthwave' },
  { bpm: 130, root: 50, scale: 'minor', progression: [[0, 'm'], [5, 'm'], [8, 'M'], [7, 'M']], style: 'synthwave' },
];

// ---- instruments ----

const env = (t, dur, attack, release) => Math.min(1, t / attack) * Math.min(1, Math.max(0, dur - t) / release);

/** A few harmonics with a little vibrato. `odd` skips the even ones (hollow, like a clarinet). */
function voice(sr, f, dur, { harmonics, odd = false, attack = 0.015, release = 0.09, vibrato = 0.004, delay = 0.18, amp = 0.5 }) {
  const o = buf(sr, dur + 0.03);
  let ph = 0;
  for (let i = 0; i < o.length; i++) {
    const t = i / sr;
    ph += (2 * Math.PI * f * (1 + vibrato * Math.min(1, Math.max(0, t - delay) * 5) * Math.sin(t * 34))) / sr;
    let v = 0;
    for (let k = 0; k < harmonics.length; k++) {
      const n = odd ? k * 2 + 1 : k + 1;
      if (f * n < sr * 0.42) v += Math.sin(ph * n) * harmonics[k];
    }
    o[i] = v * env(t, dur, attack, release) * amp;
  }
  return o;
}

/** Saw through a resonant filter that opens and shuts: the rubbery "squelch". */
function squelch(sr, f, dur, { from = 180, to = 2200, close = 0.12, q = 0.16, amp = 0.8 }) {
  const o = buf(sr, dur + 0.03);
  addSaw(o, sr, { f, dur, amp: 0.7, attack: 0.004, release: 0.04 });
  let low = 0;
  let band = 0;
  for (let i = 0; i < o.length; i++) {
    const t = i / sr;
    const cut = from + (to - from) * Math.min(1, t / 0.012) * Math.exp(-t / close);
    const g = 2 * Math.sin((Math.PI * Math.min(cut, sr * 0.2)) / sr);
    low += g * band;
    band += g * (o[i] - low - q * band);
    o[i] = low;
  }
  return fadeOut(saturate(normalize(o, amp), 1.4), sr, 0.02);
}

function noiseHit(sr, dur, decay, type, freq, q, amp, seed) {
  const o = buf(sr, dur);
  addNoise(o, sr, { dur, decay, amp: 1, seed });
  biquad(o, sr, type, freq, q);
  return fadeOut(normalize(o, amp), sr, 0.01);
}

export const INSTRUMENTS = {
  thump(sr) {
    const o = buf(sr, 0.32);
    addTone(o, sr, { f0: 118, f1: 49, dur: 0.32, decay: 0.11, amp: 0.95, sweep: 0.022 });
    addTone(o, sr, { f0: 900, f1: 200, dur: 0.02, decay: 0.005, amp: 0.3, sweep: 0.004 });
    return fadeOut(o, sr, 0.03);
  },
  clap(sr) {
    const o = buf(sr, 0.26);
    for (const [start, amp] of [[0, 0.5], [0.011, 0.6], [0.024, 1]]) addNoise(o, sr, { start, dur: 0.22, decay: amp === 1 ? 0.06 : 0.006, amp, seed: 61 + amp * 10 });
    biquad(o, sr, 'bandpass', 1500, 0.9);
    return fadeOut(normalize(o, 0.7), sr, 0.02);
  },
  snap(sr) {
    const o = noiseHit(sr, 0.3, 0.05, 'bandpass', 2100, 2.2, 0.6, 77);
    addTone(o, sr, { f0: 320, f1: 190, dur: 0.12, decay: 0.03, amp: 0.4 });
    return o;
  },
  tick: (sr) => noiseHit(sr, 0.05, 0.009, 'highpass', 8200, 0.8, 0.4, 81),
  open: (sr) => noiseHit(sr, 0.24, 0.075, 'highpass', 6800, 0.9, 0.4, 82),
  brush: (sr) => noiseHit(sr, 0.12, 0.03, 'bandpass', 6200, 1.1, 0.35, 83),
  wood(sr) {
    const o = buf(sr, 0.12);
    addTone(o, sr, { f0: 840, dur: 0.12, decay: 0.018, amp: 0.6 });
    addTone(o, sr, { f0: 1390, dur: 0.12, decay: 0.01, amp: 0.3 });
    return fadeOut(o, sr, 0.01);
  },
  drip(sr, f) {
    const o = buf(sr, 0.16);
    addTone(o, sr, { f0: f, f1: f * 2.3, dur: 0.14, decay: 0.035, amp: 0.6, sweep: 0.05, attack: 0.004 });
    return fadeOut(o, sr, 0.02);
  },
  keys(sr, f, dur) { // electric piano: a round note with a small tine on top
    const o = fmBell(sr, f, dur + 0.35, 1, 1.3, 0.55);
    mix(o, fmBell(sr, f, 0.3, 14, 0.5, 0.05), 0.22, 0, sr);
    return fadeOut(normalize(o, 0.6), sr, 0.12);
  },
  hop(sr, f, dur) { // disco bass
    const o = buf(sr, dur + 0.04);
    addSaw(o, sr, { f, dur, amp: 0.45, attack: 0.003, release: 0.05 });
    addTone(o, sr, { f0: f, dur, decay: 0.5, amp: 0.7 });
    biquad(o, sr, 'lowpass', 760, 1.1);
    return fadeOut(saturate(o, 1.3), sr, 0.02);
  },
  rubber: (sr, f, dur) => squelch(sr, f, dur, { from: 140, to: 1700, close: 0.1 }),
  talk: (sr, f, dur) => squelch(sr, f, dur, { from: 520, to: 3400, close: 0.16, q: 0.3, amp: 0.55 }),
  clav(sr, f) {
    const o = voice(sr, f, 0.13, { harmonics: [1, 0.7, 0.55, 0.45, 0.35, 0.28, 0.2], attack: 0.002, release: 0.1, vibrato: 0 });
    biquad(o, sr, 'bandpass', 1900, 0.7);
    return fadeOut(normalize(o, 0.5), sr, 0.01);
  },
  whistle: (sr, f, dur) => voice(sr, f, dur, { harmonics: [1, 0.18, 0.1, 0.04], attack: 0.03, release: 0.1, vibrato: 0.006, amp: 0.5 }),
  reed: (sr, f, dur) => voice(sr, f, dur, { harmonics: [1, 0.42, 0.24, 0.13, 0.07], odd: true, attack: 0.012, release: 0.07, amp: 0.42 }),
  glass: (sr, f) => fmBell(sr, f, 1.5, 5.01, 0.75, 0.42),
  deep(sr, f, dur) {
    const o = voice(sr, f, dur, { harmonics: [1, 0.22, 0.08], attack: 0.03, release: 0.25, vibrato: 0, amp: 0.85 });
    return saturate(o, 1.2);
  },
  choir(sr, f, dur) {
    const o = buf(sr, dur + 0.4);
    for (const detune of [-9, 4, 12]) addSaw(o, sr, { f, dur: dur + 0.35, amp: 0.16, attack: 0.5, release: 0.7, detune });
    const ah = Float32Array.from(o); // two vowel peaks over a dark body: "aah"
    biquad(ah, sr, 'bandpass', 760, 3);
    const air = Float32Array.from(o);
    biquad(air, sr, 'bandpass', 1180, 4);
    biquad(o, sr, 'lowpass', 620, 0.7);
    mix(o, ah, 0.9, 0, sr);
    mix(o, air, 0.5, 0, sr);
    return o;
  },
  swell(sr) { // a breath of noise into the next section
    const o = buf(sr, 1.6);
    addNoise(o, sr, { dur: 1.6, decay: 100, amp: 0.5, attack: 1.5, seed: 91 });
    biquad(o, sr, 'bandpass', 3200, 0.8);
    return fadeOut(normalize(o, 0.4), sr, 0.08);
  },
};

const LOW = 24; // a MIDI number is only a pitch for the instruments that have one

/** Plays the written tunes, with the timing, mixing and chimes of pinball's Music. */
export class SpaceMusic extends Music {
  constructor(ctx, out, spec) {
    super(ctx, out, spec);
    // the slow-to-make notes, each one once, for playTune() to make while the page is idle
    const slow = spec.melody.flat().map(([, n, len]) => [this.lead(), n, len * this.stepDur]);
    if (spec.style === 'ice') for (const n of spec.chords.flatMap((c) => c.slice(0, 3))) slow.push(['choir', n, this.barDur()]);
    if (spec.style === 'disco') for (const n of spec.chords.flat()) slow.push(['keys', n, this.stepDur * 3]);
    this.todo = [...new Map(slow.map((note) => [note.join(), note])).values()];
  }

  lead() { return { disco: 'whistle', funk: 'talk', ice: 'reed' }[this.spec.style]; }

  inst(kind, note, dur) {
    const make = INSTRUMENTS[kind];
    if (!make) return super.inst(kind, note, dur);
    return this.sample(`${kind}:${note}:${dur ? dur.toFixed(3) : ''}`, () => make(this.sr, mtof(note), dur));
  }

  start() {
    if (this.playing) return;
    const { spec } = this;
    this.spec = { ...spec, progression: [] }; // Music.start() would make a set of pads nobody plays
    super.start();
    this.spec = spec;
  }

  tick(step, t) {
    const { spec, stepDur: d } = this;
    const pos = step % STEPS;
    const bar = Math.floor(step / STEPS) % spec.chords.length;
    const round = Math.floor(step / STEPS / spec.chords.length);
    const at = pos % 2 ? t + d * spec.swing : t;
    this[spec.style](this.intensity, pos, bar, at, d, spec);
    // the melody sits out the first half of every second time round, so the groove gets some air
    if (this.intensity > 0 && !(round % 2 === 1 && bar < 8 && this.intensity < 3)) {
      for (const [when, note, len] of spec.melody[bar]) {
        if (when !== pos) continue;
        this.play(this.lead(), note, at, { disco: 0.34, funk: 0.44, ice: 0.3 }[spec.style], len * d);
        if (this.intensity >= 3) this.play('glass', note + 12, at, 0.1);
      }
    }
    if (pos === 0 && this.intensity > 0 && (bar === 7 || bar === 15)) this.play('swell', LOW, t + Math.max(0, this.barDur() - 1.6), 0.3);
  }

  disco(I, pos, bar, t, d, spec) {
    const notes = spec.chords[bar];
    if (pos === 0 || pos === 6 || (pos === 11 && I >= 1)) for (const n of notes) this.play('keys', n, t, I === 0 ? 0.13 : 0.16, d * 3, n % 2 ? 0.2 : -0.2);
    if (I === 0) { if (pos % 4 === 0) this.play('glass', notes[(pos / 4) % notes.length] + 12, t, 0.1); return; }
    if (pos % 4 === 0) this.play('thump', LOW, t, 0.72);
    if (pos === 4 || pos === 12) this.play('clap', LOW, t, 0.42);
    if (pos % 4 === 2) this.play('open', LOW, t, 0.3);
    else if (I >= 2 || pos % 2 === 0) this.play('tick', LOW, t, 0.2);
    const low = { 0: 0, 3: 0, 6: 12, 8: 0, 11: 0, 14: 12 }[pos];
    if (low !== undefined) this.play('hop', spec.bass[bar] + 12 + low, t, 0.46, d * 1.7);
    if (I >= 2 && pos % 2 === 1) this.play('glass', notes[(pos >> 1) % notes.length] + 12, t, 0.1, undefined, pos % 4 === 1 ? 0.4 : -0.4);
    if (I >= 3 && bar % 4 === 3 && pos >= 12) this.play('snap', LOW, t, 0.3);
  }

  funk(I, pos, bar, t, d, spec) {
    // semitones above the chord's bass note
    const riff = { 0: 0, 3: 12, 6: 3, 7: 5, 10: -2, 11: 0, 14: 7 };
    const major = spec.progression[bar][1] === 'M';
    if (pos in riff && (I > 0 || pos < 4)) this.play('rubber', spec.bass[bar] + 12 + (riff[pos] === 3 && major ? 4 : riff[pos]), t, 0.62, d * (pos === 0 ? 2.4 : 1.3));
    if (pos === 9 || (pos === 3 && bar % 2)) this.play('drip', 72 + ((bar * 5) % 12), t, 0.22, undefined, bar % 2 ? 0.5 : -0.5);
    if (I === 0) return;
    if (pos === 0 || pos === 7 || pos === 10) this.play('thump', LOW, t, pos ? 0.62 : 0.85);
    if (pos === 4 || pos === 12) { this.play('snap', LOW, t, 0.58); this.play('clap', LOW, t, 0.26); }
    if (pos % 2 === 0) this.play('tick', LOW, t, pos % 4 ? 0.26 : 0.16);
    if (pos === 2 || pos === 5 || pos === 13) for (const n of spec.chords[bar]) this.play('clav', n, t, 0.2, undefined, 0.3);
    if (I >= 2 && (pos === 6 || pos === 11 || pos === 15)) this.play('wood', LOW, t, 0.3, undefined, -0.45);
    if (I >= 2 && pos % 2 === 1) this.play('tick', LOW, t, 0.12);
    if (I >= 3 && (pos === 8 || pos === 15)) this.play('clav', spec.chords[bar][2] + 12, t, 0.26, undefined, -0.3);
    if (I >= 3 && pos === 14) this.play('open', LOW, t, 0.26);
  }

  ice(I, pos, bar, t, d, spec) {
    const notes = spec.chords[bar];
    if (pos === 0) for (const n of notes.slice(0, 3)) this.play('choir', n, t, I === 0 ? 0.42 : 0.34, this.barDur());
    // every third 16th, right across the bar lines, so it never lands the same way twice running
    const n = bar * STEPS + pos;
    if (n % 3 === 0) this.play('glass', notes[(n / 3) % notes.length] + 12, t, I === 0 ? 0.1 : 0.14, undefined, (n / 3) % 2 ? 0.45 : -0.45);
    if (I === 0) return;
    if (pos === 0) this.play('deep', spec.bass[bar] + 12, t, 0.5, d * (bar % 2 ? 9 : 14));
    if (pos === 10 && bar % 2) this.play('deep', spec.bass[bar] + 19, t, 0.4, d * 5);
    if (pos === 0 || (pos === 10 && bar % 2 === 0) || (pos === 6 && bar % 2)) this.play('thump', LOW, t, 0.62);
    if (pos === 8) this.play('snap', LOW, t, 0.46);
    if (pos % 2 === 0 || I >= 2) this.play('brush', LOW, t, pos % 4 === 2 ? 0.3 : 0.15, undefined, 0.2);
    if (I >= 2 && pos === 4) this.play('open', LOW, t, 0.18);
    if (I >= 3 && pos % 4 === 0) this.play('thump', LOW, t, 0.4);
  }
}

export const makeTune = (ctx, out, spec) => (spec.melody ? new SpaceMusic(ctx, out, spec) : new Music(ctx, out, spec));
