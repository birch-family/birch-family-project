// Space Trio's own sound effects, made with pinball's synthesis tools (pinball/src/audio/synth.js).
// Each returns samples; sound.js renders them once. `v` picks a slightly different take.

import { addModes, addNoise, addTone, biquad, buf, fadeOut, fmBell, mix, normalize, rng, saturate } from '../../pinball/src/audio/synth.js';

/** Noise through a low-pass filter that slides from one pitch to another over the sound. */
function sweep(sr, dur, from, to, { seed = 5, shape = (u) => 1 - u, q = 0.5 } = {}) {
  const o = buf(sr, dur);
  const r = rng(seed);
  let low = 0;
  let band = 0;
  for (let i = 0; i < o.length; i++) {
    const u = i / o.length;
    const g = 2 * Math.sin((Math.PI * Math.min(from * (to / from) ** u, sr * 0.2)) / sr);
    low += g * band;
    band += g * (r() - low - q * band);
    o[i] = low * shape(u);
  }
  return o;
}

export const SFX = {
  laser(sr, v) {
    const o = buf(sr, 0.16);
    addTone(o, sr, { f0: 1900 + v * 140, f1: 420, dur: 0.15, decay: 0.045, amp: 0.7, sweep: 0.035 });
    addTone(o, sr, { f0: 960 + v * 70, f1: 210, dur: 0.12, decay: 0.03, amp: 0.45, sweep: 0.03 });
    addNoise(o, sr, { dur: 0.012, decay: 0.003, amp: 0.2, seed: 11 + v });
    return fadeOut(normalize(o, 0.6), sr, 0.02);
  },
  // a worm's piece: wet, bouncy, silly
  squish(sr, v) {
    const o = buf(sr, 0.3);
    addTone(o, sr, { f0: 210 + v * 40, f1: 720 + v * 90, dur: 0.16, decay: 0.05, amp: 0.8, sweep: 0.06, attack: 0.004 });
    addTone(o, sr, { f0: 540 + v * 60, f1: 130, start: 0.06, dur: 0.22, decay: 0.06, amp: 0.6, sweep: 0.05, attack: 0.004 });
    mix(o, sweep(sr, 0.2, 900, 2600, { seed: 21 + v }), 0.45, 0.01, sr);
    return fadeOut(normalize(o, 0.8), sr, 0.04);
  },
  // a rock: a crack, then rubble
  crack(sr, v) {
    const o = buf(sr, 0.55);
    addTone(o, sr, { f0: 150 - v * 12, f1: 48, dur: 0.3, decay: 0.07, amp: 0.9, sweep: 0.03 });
    mix(o, sweep(sr, 0.4, 3800, 260, { seed: 31 + v, shape: (u) => (1 - u) ** 2.4 }), 0.9, 0, sr);
    const r = rng(41 + v);
    for (let k = 0; k < 9; k++) addModes(o, sr, [[700 + Math.abs(r()) * 1500, 0.012, 0.3]], 0.05 + Math.abs(r()) * 0.32, 1 - k * 0.08);
    return fadeOut(saturate(normalize(o, 0.9), 1.4), sr, 0.06);
  },
  // a saucer or dart: electric, falling
  zap(sr, v) {
    const o = buf(sr, 0.5);
    let ph = 0;
    let mod = 0;
    for (let i = 0; i < o.length; i++) {
      const t = i / sr;
      const f = 150 + (980 + v * 120) * Math.exp(-t / 0.1);
      mod += (2 * Math.PI * f * 1.51) / sr;
      ph += (2 * Math.PI * f) / sr;
      o[i] = Math.sin(ph + 3.2 * Math.exp(-t / 0.14) * Math.sin(mod)) * Math.exp(-t / 0.13) * 0.7;
    }
    mix(o, sweep(sr, 0.35, 5200, 500, { seed: 51 + v, shape: (u) => (1 - u) ** 3 }), 0.6, 0, sr);
    addTone(o, sr, { f0: 120, f1: 44, dur: 0.3, decay: 0.07, amp: 0.6 });
    return fadeOut(saturate(normalize(o, 0.85), 1.2), sr, 0.05);
  },
  bombLaunch(sr) {
    const o = buf(sr, 0.8);
    addTone(o, sr, { f0: 190, f1: 62, dur: 0.25, decay: 0.07, amp: 1, sweep: 0.03 });
    mix(o, sweep(sr, 0.7, 500, 3600, { seed: 61, shape: (u) => Math.min(1, u * 8) * (1 - u) }), 0.5, 0, sr);
    addTone(o, sr, { f0: 330, f1: 1250, start: 0.03, dur: 0.7, decay: 0.4, amp: 0.2, sweep: 0.35, attack: 0.05 });
    return fadeOut(normalize(o, 0.8), sr, 0.12);
  },
  // the big one: a bright front, a deep drop, a long crumbling tail
  bombBoom(sr) {
    const o = buf(sr, 2);
    addTone(o, sr, { f0: 135, f1: 30, dur: 1.5, decay: 0.42, amp: 1, sweep: 0.12 });
    addTone(o, sr, { f0: 68, f1: 25, dur: 1.7, decay: 0.55, amp: 0.7, sweep: 0.3 });
    mix(o, sweep(sr, 1.9, 6500, 90, { seed: 71, shape: (u) => (1 - u) ** 2.2 }), 1.1, 0, sr);
    const crackle = buf(sr, 1.5);
    const r = rng(81);
    for (let k = 0; k < 26; k++) addNoise(crackle, sr, { start: 0.12 + Math.abs(r()) * 1.1, dur: 0.05, decay: 0.008, amp: 0.4 * (1 - k / 40), seed: 90 + k });
    biquad(crackle, sr, 'bandpass', 1700, 0.8);
    mix(o, crackle, 0.7, 0, sr);
    return fadeOut(saturate(normalize(o, 0.95), 1.9), sr, 0.4);
  },
  bombGet(sr) {
    const o = buf(sr, 0.75);
    addTone(o, sr, { f0: 120, f1: 480, dur: 0.3, decay: 0.3, amp: 0.45, sweep: 0.14, attack: 0.02 });
    [0, 5, 12].forEach((n, k) => mix(o, fmBell(sr, 392 * 2 ** (n / 12), 0.45, 1.5, 2.4, 0.13), 0.55, 0.05 + k * 0.075, sr));
    return fadeOut(normalize(o, 0.7), sr, 0.06);
  },
  sparkle: (sr, v) => fmBell(sr, [2093, 2349, 2637][v % 3], 0.28, 2.76, 0.6, 0.06),
  // a shield taking a hit
  hit(sr) {
    const o = buf(sr, 0.6);
    addModes(o, sr, [[523, 0.09, 0.5], [784, 0.07, 0.4], [1411, 0.05, 0.3], [2637, 0.03, 0.2]]);
    addTone(o, sr, { f0: 260, f1: 70, dur: 0.35, decay: 0.09, amp: 0.9, sweep: 0.05 });
    mix(o, sweep(sr, 0.3, 4200, 700, { seed: 101, shape: (u) => (1 - u) ** 2 }), 0.6, 0, sr);
    return fadeOut(saturate(normalize(o, 0.9), 1.3), sr, 0.08);
  },
  bubble(sr) { // caught in a bubble: three wobbling drops
    const o = buf(sr, 0.9);
    [0, 0.17, 0.34].forEach((start, k) => addTone(o, sr, { f0: 640 - k * 130, f1: 230 - k * 40, start, dur: 0.28, decay: 0.11, amp: 0.7, sweep: 0.09, attack: 0.01 }));
    return fadeOut(normalize(o, 0.75), sr, 0.1);
  },
  free(sr) { // and out again
    const o = buf(sr, 0.9);
    addTone(o, sr, { f0: 300, f1: 1100, dur: 0.12, decay: 0.05, amp: 0.7, sweep: 0.05, attack: 0.004 });
    [0, 4, 7, 11, 14].forEach((n, k) => mix(o, fmBell(sr, 587 * 2 ** (n / 12), 0.5, 3.01, 0.8, 0.16), 0.4, 0.05 + k * 0.05, sr));
    return fadeOut(normalize(o, 0.7), sr, 0.08);
  },
  warp(sr) {
    const o = sweep(sr, 2.4, 180, 5200, { seed: 111, shape: (u) => u * u * Math.min(1, (1 - u) * 6), q: 0.35 });
    addTone(o, sr, { f0: 55, f1: 660, dur: 2.2, decay: 4, amp: 0.12, sweep: 1.6, attack: 1.2 });
    return fadeOut(normalize(o, 0.75), sr, 0.2);
  },
  roar(sr) { // the boss turns up
    const o = buf(sr, 1.8);
    let ph = 0;
    const r = rng(121);
    let rough = 0;
    for (let i = 0; i < o.length; i++) {
      const t = i / sr;
      if (i % 160 === 0) rough = r();
      ph += (74 + 34 * Math.sin(Math.min(1, t / 1.1) * Math.PI) + rough * 7) / sr;
      o[i] = (((ph % 1) * 2 - 1) * 0.8 + r() * 0.25) * Math.min(1, t / 0.12) * Math.min(1, (1.8 - t) / 0.7) * (0.75 + 0.25 * Math.sin(t * 150));
    }
    const mouth = Float32Array.from(o);
    biquad(mouth, sr, 'bandpass', 540, 2.4);
    biquad(o, sr, 'lowpass', 260, 0.9);
    mix(o, mouth, 1.3, 0, sr);
    return fadeOut(saturate(normalize(o, 0.9), 1.8), sr, 0.2);
  },
};

export const TAKES = { laser: 3, squish: 3, crack: 3, zap: 2, sparkle: 3 };
