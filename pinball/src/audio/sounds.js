// Sound effect recipes. Each recipe renders a Float32Array at the context's sample rate.
// Pinball is mostly *mechanics*: solenoids, steel ball on steel, rubber, plastic. Each recipe
// layers a body (modal resonators / pitched thump) with a transient (filtered noise click),
// and most have 3 variants so repeated hits never sound like a machine gun of one sample.

import { buf, addTone, addModes, addNoise, biquad, saturate, fadeOut, normalize, pluck, fmBell, addSaw, mix } from './synth.js';

// a solenoid coil firing: sub thump with a fast pitch drop + metallic plunger clack
function solenoid(out, sr, { f0 = 140, f1 = 46, amp = 0.9, clack = 0.35, seed = 1, start = 0 } = {}) {
  addTone(out, sr, { f0, f1, dur: 0.2, decay: 0.045, amp, sweep: 0.018, start });
  addModes(out, sr, [[612, 0.03, 0.22 * clack], [1490, 0.02, 0.3 * clack], [2780, 0.012, 0.25 * clack]], start);
  const n = buf(sr, 0.03);
  addNoise(n, sr, { dur: 0.03, decay: 0.004, amp: clack, seed });
  biquad(n, sr, 'bandpass', 2400, 0.8);
  mix(out, n, 1, start, sr);
}

const metalModes = (k) => [
  [1720 * k, 0.07, 0.55], [2861 * k, 0.05, 0.4], [4093 * k, 0.035, 0.28], [5530 * k, 0.022, 0.18], [7980 * k, 0.012, 0.1],
];

export const RECIPES = {
  flipperUp: (sr, v) => {
    const o = buf(sr, 0.22);
    solenoid(o, sr, { f0: 120 + v * 8, f1: 42, amp: 0.85, clack: 0.5, seed: 3 + v });
    // bat hitting its stop: dense plastic/metal knock
    addModes(o, sr, [[910 + v * 30, 0.025, 0.35], [2140, 0.015, 0.25], [3300, 0.01, 0.16]], 0.008);
    biquad(o, sr, 'highpass', 30);
    return fadeOut(saturate(normalize(o, 0.9), 1.3), sr, 0.02);
  },
  flipperDown: (sr, v) => {
    const o = buf(sr, 0.12);
    addModes(o, sr, [[760 + v * 25, 0.02, 0.35], [1810, 0.012, 0.2]]);
    addTone(o, sr, { f0: 95, f1: 60, dur: 0.08, decay: 0.02, amp: 0.3 });
    addNoise(o, sr, { dur: 0.02, decay: 0.003, amp: 0.15, seed: 9 + v });
    return fadeOut(o, sr, 0.01);
  },
  metal: (sr, v) => {
    const o = buf(sr, 0.35);
    addModes(o, sr, metalModes(1 + (v - 1) * 0.045));
    addNoise(o, sr, { dur: 0.01, decay: 0.0015, amp: 0.6, seed: 20 + v });
    biquad(o, sr, 'highpass', 400);
    return fadeOut(normalize(o, 0.8), sr, 0.05);
  },
  rubber: (sr, v) => {
    const o = buf(sr, 0.12);
    addTone(o, sr, { f0: 260 + v * 20, f1: 150, dur: 0.1, decay: 0.022, amp: 0.7, sweep: 0.01 });
    const n = buf(sr, 0.05);
    addNoise(n, sr, { dur: 0.05, decay: 0.008, amp: 0.6, seed: 30 + v });
    biquad(n, sr, 'bandpass', 900, 1.2);
    mix(o, n, 1, 0, sr);
    return fadeOut(normalize(o, 0.75), sr, 0.02);
  },
  plastic: (sr, v) => {
    const o = buf(sr, 0.12);
    addModes(o, sr, [[1150 + v * 60, 0.02, 0.5], [2390, 0.014, 0.32], [3720, 0.009, 0.2]]);
    addNoise(o, sr, { dur: 0.012, decay: 0.002, amp: 0.4, seed: 40 + v });
    return fadeOut(normalize(o, 0.7), sr, 0.02);
  },
  ball: (sr, v) => {
    const o = buf(sr, 0.15);
    addModes(o, sr, [[3150 + v * 90, 0.03, 0.5], [5040, 0.02, 0.35], [7300, 0.012, 0.2]]);
    addNoise(o, sr, { dur: 0.006, decay: 0.001, amp: 0.5, seed: 50 + v });
    return fadeOut(normalize(o, 0.7), sr, 0.02);
  },
  bumper: (sr, v) => {
    const o = buf(sr, 0.4);
    solenoid(o, sr, { f0: 170, f1: 50, amp: 1, clack: 0.45, seed: 60 + v });
    // the skirt ring + a short bright "pop"
    addModes(o, sr, [[2210 + v * 40, 0.09, 0.18], [3480, 0.06, 0.12]], 0.004);
    addTone(o, sr, { f0: 880 + v * 30, f1: 620, dur: 0.06, decay: 0.012, amp: 0.25, sweep: 0.01 });
    biquad(o, sr, 'peak', 90, 1, 3);
    return fadeOut(saturate(normalize(o, 0.95), 1.6), sr, 0.05);
  },
  sling: (sr, v) => {
    const o = buf(sr, 0.25);
    solenoid(o, sr, { f0: 150, f1: 55, amp: 0.8, clack: 0.4, seed: 70 + v });
    const n = buf(sr, 0.06);
    addNoise(n, sr, { dur: 0.06, decay: 0.01, amp: 0.8, seed: 71 + v });
    biquad(n, sr, 'bandpass', 1600, 0.7);
    mix(o, n, 0.8, 0, sr);
    addTone(o, sr, { f0: 340, f1: 170, dur: 0.08, decay: 0.02, amp: 0.4 });
    return fadeOut(saturate(normalize(o, 0.9), 1.4), sr, 0.03);
  },
  drop: (sr, v) => {
    const o = buf(sr, 0.25);
    addModes(o, sr, [[980 + v * 50, 0.03, 0.5], [2200, 0.02, 0.3]]);
    addTone(o, sr, { f0: 200, f1: 70, dur: 0.15, decay: 0.04, amp: 0.6, start: 0.012 });
    addNoise(o, sr, { dur: 0.02, decay: 0.003, amp: 0.4, seed: 80 + v });
    return fadeOut(normalize(o, 0.8), sr, 0.03);
  },
  dropReset: (sr) => {
    const o = buf(sr, 0.4);
    for (let k = 0; k < 3; k += 1) solenoid(o, sr, { f0: 130, f1: 50, amp: 0.6, clack: 0.5, seed: 90 + k, start: k * 0.045 });
    return fadeOut(normalize(o, 0.85), sr, 0.05);
  },
  standup: (sr, v) => {
    const o = buf(sr, 0.22);
    addModes(o, sr, [[1320 + v * 50, 0.02, 0.45], [2650, 0.015, 0.25]]);
    // the target's leaf spring
    addTone(o, sr, { f0: 520 + v * 30, dur: 0.18, decay: 0.05, amp: 0.25 });
    addNoise(o, sr, { dur: 0.01, decay: 0.002, amp: 0.4, seed: 100 + v });
    return fadeOut(normalize(o, 0.7), sr, 0.03);
  },
  rollover: (sr, v) => {
    const o = buf(sr, 0.08);
    addModes(o, sr, [[2600 + v * 120, 0.012, 0.4], [4100, 0.008, 0.2]]);
    addTone(o, sr, { f0: 140, dur: 0.04, decay: 0.01, amp: 0.2 });
    return fadeOut(normalize(o, 0.5), sr, 0.01);
  },
  spin: (sr, v) => {
    const o = buf(sr, 0.05);
    addModes(o, sr, [[4300 + v * 200, 0.008, 0.4], [6100, 0.005, 0.2]]);
    addNoise(o, sr, { dur: 0.004, decay: 0.0008, amp: 0.3, seed: 110 + v });
    return fadeOut(normalize(o, 0.45), sr, 0.005);
  },
  gate: (sr, v) => {
    const o = buf(sr, 0.1);
    addModes(o, sr, [[3300 + v * 100, 0.02, 0.35], [5200, 0.012, 0.2]]);
    return fadeOut(normalize(o, 0.4), sr, 0.01);
  },
  plungerPull: (sr) => {
    // spring compressing: a creaky, rising, filtered rasp
    const o = buf(sr, 0.9);
    addNoise(o, sr, { dur: 0.9, decay: 10, amp: 0.25, attack: 0.25, seed: 120 });
    for (let i = 0; i < o.length; i += 1) o[i] *= 0.6 + 0.4 * Math.sin((i / sr) * 2 * Math.PI * (18 + (i / sr) * 22));
    biquad(o, sr, 'bandpass', 1400, 2.5);
    biquad(o, sr, 'bandpass', 1400, 2.5);
    return fadeOut(normalize(o, 0.3), sr, 0.1);
  },
  plungerRelease: (sr) => {
    const o = buf(sr, 0.6);
    solenoid(o, sr, { f0: 110, f1: 40, amp: 0.7, clack: 0.6, seed: 130 });
    mix(o, pluck(sr, 98, 0.55, 0.85, 4), 0.35, 0.005, sr);
    addModes(o, sr, [[1860, 0.12, 0.2], [3120, 0.08, 0.12]], 0.01);
    return fadeOut(normalize(o, 0.9), sr, 0.05);
  },
  kickback: (sr) => {
    const o = buf(sr, 0.5);
    solenoid(o, sr, { f0: 190, f1: 38, amp: 1, clack: 0.8, seed: 140 });
    addModes(o, sr, metalModes(0.8), 0.006, 0.4);
    return fadeOut(saturate(normalize(o, 0.95), 2), sr, 0.06);
  },
  capture: (sr) => {
    // ball dropping into the scoop: rattle down a metal throat
    const o = buf(sr, 0.7);
    addTone(o, sr, { f0: 90, f1: 55, dur: 0.3, decay: 0.08, amp: 0.8 });
    for (let k = 0; k < 6; k += 1) {
      const t = 0.03 + k * 0.05 * Math.pow(0.82, k);
      addModes(o, sr, metalModes(0.62 - k * 0.02).slice(0, 3), t, 0.55 * Math.pow(0.7, k));
    }
    biquad(o, sr, 'lowpass', 5200);
    return fadeOut(normalize(o, 0.9), sr, 0.08);
  },
  eject: (sr) => {
    const o = buf(sr, 0.5);
    solenoid(o, sr, { f0: 160, f1: 45, amp: 0.95, clack: 0.7, seed: 150 });
    addModes(o, sr, metalModes(0.9).slice(0, 3), 0.01, 0.35);
    return fadeOut(saturate(normalize(o, 0.95), 1.5), sr, 0.05);
  },
  knocker: (sr) => {
    // the replay knocker: a loud, woody cabinet knock
    const o = buf(sr, 0.6);
    addTone(o, sr, { f0: 120, f1: 62, dur: 0.4, decay: 0.09, amp: 1, sweep: 0.02 });
    addModes(o, sr, [[218, 0.08, 0.6], [507, 0.05, 0.4], [866, 0.03, 0.3], [1410, 0.02, 0.2]]);
    addNoise(o, sr, { dur: 0.02, decay: 0.004, amp: 0.7, seed: 160 });
    return fadeOut(saturate(normalize(o, 0.95), 2.2), sr, 0.08);
  },
  drain: (sr) => {
    const o = buf(sr, 1.3);
    addTone(o, sr, { f0: 70, f1: 38, dur: 1.2, decay: 0.35, amp: 0.9, sweep: 0.4 });
    const n = buf(sr, 1.3);
    addNoise(n, sr, { dur: 1.2, decay: 0.3, amp: 0.5, seed: 170 });
    biquad(n, sr, 'lowpass', 500);
    mix(o, n, 1, 0, sr);
    return fadeOut(normalize(o, 0.8), sr, 0.2);
  },
  tilt: (sr) => {
    const o = buf(sr, 0.9);
    addSaw(o, sr, { f: 55, dur: 0.85, amp: 0.4, release: 0.2 });
    addSaw(o, sr, { f: 58.3, dur: 0.85, amp: 0.4, release: 0.2 });
    biquad(o, sr, 'lowpass', 900);
    return fadeOut(saturate(o, 3), sr, 0.1);
  },
  whoosh: (sr) => {
    const o = buf(sr, 0.9);
    addNoise(o, sr, { dur: 0.9, decay: 10, amp: 0.8, attack: 0.001, seed: 180 });
    // sweep a resonant bandpass up then down
    let lp1 = 0, lp2 = 0;
    for (let i = 0; i < o.length; i += 1) {
      const t = i / o.length;
      const env = Math.sin(Math.PI * Math.pow(t, 0.7));
      const f = 300 + 3200 * env;
      const k = Math.min(0.9, (2 * Math.PI * f) / sr);
      lp1 += (o[i] - lp1) * k;
      lp2 += (lp1 - lp2) * k;
      o[i] = (lp1 - lp2) * env * env;
    }
    return fadeOut(normalize(o, 0.5), sr, 0.05);
  },
  impact: (sr) => {
    // cinematic "braam" hit
    const o = buf(sr, 2.2);
    addTone(o, sr, { f0: 90, f1: 38, dur: 2, decay: 0.6, amp: 1, sweep: 0.08 });
    const b = buf(sr, 2.2);
    for (const [f, d] of [[55, 0], [82.4, 7], [110, -6], [55, 11]]) addSaw(b, sr, { f, dur: 2.1, amp: 0.22, attack: 0.005, release: 1.4, detune: d });
    biquad(b, sr, 'lowpass', 700, 1.1);
    mix(o, saturate(b, 2.5), 0.7, 0, sr);
    const n = buf(sr, 0.4);
    addNoise(n, sr, { dur: 0.4, decay: 0.06, amp: 0.8, seed: 190 });
    biquad(n, sr, 'highpass', 1500);
    mix(o, n, 0.6, 0, sr);
    return fadeOut(normalize(o, 0.95), sr, 0.4);
  },
  riser: (sr) => {
    // 4.5 s build: rising filtered noise + saw cluster into the drop
    const D = 4.4;
    const o = buf(sr, D);
    addNoise(o, sr, { dur: D, decay: 100, amp: 0.5, attack: D * 0.9, seed: 200 });
    let lp = 0;
    for (let i = 0; i < o.length; i += 1) {
      const t = i / o.length;
      const k = Math.min(0.95, (2 * Math.PI * (200 + 7000 * t * t)) / sr);
      lp += (o[i] - lp) * k;
      o[i] = lp;
    }
    const s = buf(sr, D);
    for (const d of [-12, 0, 9]) {
      let ph = 0;
      for (let i = 0; i < s.length; i += 1) {
        const t = i / sr;
        const f = 110 * Math.pow(2, (t / D) * 2) * Math.pow(2, d / 1200);
        ph += f / sr;
        s[i] += ((ph % 1) * 2 - 1) * 0.12 * Math.pow(t / D, 1.6);
      }
    }
    biquad(s, sr, 'lowpass', 2400);
    mix(o, s, 1, 0, sr);
    return fadeOut(normalize(o, 0.75), sr, 0.02);
  },
  mech: (sr, v) => {
    // heavy transforming-machinery clunk
    const o = buf(sr, 0.7);
    solenoid(o, sr, { f0: 95 + v * 10, f1: 32, amp: 1, clack: 0.9, seed: 210 + v });
    addModes(o, sr, [[318 + v * 20, 0.12, 0.4], [771, 0.08, 0.3], [1290, 0.05, 0.25], [2350, 0.03, 0.2]], 0.004);
    const n = buf(sr, 0.15);
    addNoise(n, sr, { dur: 0.15, decay: 0.03, amp: 0.6, seed: 220 + v });
    biquad(n, sr, 'bandpass', 3000, 0.6);
    mix(o, n, 0.7, 0.01, sr);
    return fadeOut(saturate(normalize(o, 0.95), 1.8), sr, 0.08);
  },
  servo: (sr) => {
    // servo whine as wings unfold
    const o = buf(sr, 1.2);
    let ph = 0;
    for (let i = 0; i < o.length; i += 1) {
      const t = i / sr;
      const f = 380 + 520 * Math.sin(Math.min(1, t / 1.1) * Math.PI * 0.5);
      ph += f / sr;
      const env = Math.min(1, t / 0.05) * Math.min(1, (1.2 - t) / 0.2);
      o[i] = (Math.sin(ph * 2 * Math.PI) * 0.5 + Math.sin(ph * 4 * Math.PI) * 0.2 + ((ph * 3) % 1 - 0.5) * 0.15) * env;
    }
    biquad(o, sr, 'bandpass', 1200, 0.9);
    return fadeOut(normalize(o, 0.35), sr, 0.05);
  },
  cannon: (sr) => {
    // ship's cannon: sharp crack, chest-thump body, long rolling smoke tail
    const o = buf(sr, 1.8);
    addTone(o, sr, { f0: 72, f1: 28, dur: 1.4, decay: 0.32, amp: 1, sweep: 0.06 });
    const n = buf(sr, 1.8);
    addNoise(n, sr, { dur: 1.7, decay: 0.45, amp: 0.9, seed: 230 });
    biquad(n, sr, 'lowpass', 650);
    mix(o, n, 0.9, 0, sr);
    const c = buf(sr, 0.12);
    addNoise(c, sr, { dur: 0.12, decay: 0.012, amp: 1, seed: 231 });
    biquad(c, sr, 'highpass', 1800);
    mix(o, c, 0.8, 0, sr);
    return fadeOut(saturate(normalize(o, 0.95), 2.4), sr, 0.3);
  },
  splash: (sr) => {
    // something big breaking the surface: hiss of spray plus a few bubbly gulps
    const o = buf(sr, 1.4);
    addNoise(o, sr, { dur: 1.3, decay: 0.28, amp: 0.8, attack: 0.02, seed: 240 });
    biquad(o, sr, 'bandpass', 1700, 0.5);
    for (let k = 0; k < 7; k += 1) addTone(o, sr, { f0: 300 + k * 90, f1: 700 + k * 140, dur: 0.08, decay: 0.03, amp: 0.25, start: 0.05 + k * 0.09 });
    addTone(o, sr, { f0: 80, f1: 40, dur: 0.6, decay: 0.15, amp: 0.7 });
    return fadeOut(normalize(o, 0.8), sr, 0.2);
  },
  creak: (sr) => {
    // a wooden hull groaning under load
    const D = 1.4;
    const o = buf(sr, D);
    let ph = 0;
    for (let i = 0; i < o.length; i += 1) {
      const t = i / sr;
      const f = 62 + 18 * Math.sin(t * 2.3) + 6 * Math.sin(t * 17);
      ph += f / sr;
      const env = Math.min(1, t / 0.25) * Math.min(1, (D - t) / 0.4);
      // stick-slip: a sawtooth whose amplitude chatters
      o[i] = ((ph % 1) * 2 - 1) * env * (0.6 + 0.4 * Math.sin(t * 90));
    }
    biquad(o, sr, 'bandpass', 420, 1.6);
    return fadeOut(normalize(o, 0.7), sr, 0.1);
  },
  rumble: (sr) => {
    // earth moving: sub rumble with slow swells and a gravel layer
    const D = 2.6;
    const o = buf(sr, D);
    addNoise(o, sr, { dur: D, decay: 100, amp: 1, attack: 0.3, seed: 250 });
    biquad(o, sr, 'lowpass', 140, 0.9);
    const g = buf(sr, D);
    addNoise(g, sr, { dur: D, decay: 100, amp: 0.4, attack: 0.3, seed: 251 });
    biquad(g, sr, 'bandpass', 900, 0.7);
    mix(o, g, 0.5, 0, sr);
    for (let i = 0; i < o.length; i += 1) {
      const t = i / sr;
      o[i] *= (0.6 + 0.4 * Math.sin(t * 5.1) * Math.sin(t * 2.3)) * Math.min(1, (D - t) / 0.8);
    }
    return fadeOut(saturate(normalize(o, 0.9), 1.6), sr, 0.2);
  },
  bonusTick: (sr, v) => fmBell(sr, 1568 * Math.pow(2, v / 12), 0.25, 2, 1.2, 0.07),
  ballSave: (sr) => {
    const o = buf(sr, 0.7);
    [0, 4, 7, 12].forEach((s, k) => mix(o, fmBell(sr, 784 * Math.pow(2, s / 12), 0.5, 2, 1.6, 0.16), 0.4, k * 0.06, sr));
    return fadeOut(normalize(o, 0.6), sr, 0.05);
  },
};

export const VARIANTS = { flipperUp: 3, flipperDown: 2, metal: 3, rubber: 3, plastic: 3, ball: 3, bumper: 3, sling: 3, drop: 2, standup: 2, rollover: 2, spin: 3, gate: 2, mech: 3, bonusTick: 5 };
