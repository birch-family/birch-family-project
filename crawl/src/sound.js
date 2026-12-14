// Synthesized show sounds (no audio files). Browsers only allow sound after a tap, so every
// screen has a "Start" / "Sound on" button that calls unlock().

import { installSafeLinkNavigation, registerPageCleanup } from '../../shared/page-nav.js';

let ctx = null;
let enabled = true;

installSafeLinkNavigation();
registerPageCleanup(() => {
  const c = ctx;
  ctx = null;
  if (c && typeof c.close === 'function') {
    try { c.close().catch(() => {}); } catch { /* ignore */ }
  }
});

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
}

export function setSound(on) { enabled = on; }
export const soundOn = () => enabled && !!ctx;

function tone(freq, start, dur, { type = 'square', gain = 0.08, slide = 0 } = {}) {
  const t = ctx.currentTime + start;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function noise(start, dur, gain = 0.12) {
  const t = ctx.currentTime + start;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i += 1) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  const g = ctx.createGain();
  g.gain.value = gain;
  src.buffer = buf;
  src.connect(g).connect(ctx.destination);
  src.start(t);
}

const SOUNDS = {
  announce() { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.22, { type: 'triangle', gain: 0.1 })); },
  tick() { tone(1400, 0, 0.025, { type: 'square', gain: 0.02 }); },
  achievement() { [784, 988, 1175, 1568].forEach((f, i) => tone(f, i * 0.07, 0.3, { type: 'square', gain: 0.06 })); tone(1568, 0.3, 0.6, { type: 'triangle', gain: 0.08 }); },
  loot() { for (let i = 0; i < 6; i += 1) tone(300 + i * 120, i * 0.05, 0.08, { gain: 0.05 }); },
  reveal() { [523, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, i * 0.06, 0.5, { type: 'triangle', gain: 0.08 })); noise(0, 0.25, 0.05); },
  dice() { for (let i = 0; i < 5; i += 1) noise(i * 0.06, 0.04, 0.15); },
  hit() { tone(140, 0, 0.25, { type: 'sawtooth', gain: 0.12, slide: -90 }); noise(0, 0.12, 0.15); },
  miss() { tone(500, 0, 0.25, { type: 'sine', gain: 0.08, slide: -300 }); },
  down() { tone(220, 0, 0.6, { type: 'sawtooth', gain: 0.1, slide: -180 }); },
  boss() { tone(55, 0, 1.4, { type: 'sawtooth', gain: 0.14 }); tone(82, 0.2, 1.2, { type: 'sawtooth', gain: 0.1 }); noise(0, 0.6, 0.06); },
  turn() { tone(880, 0, 0.12, { type: 'triangle', gain: 0.07 }); tone(1175, 0.1, 0.16, { type: 'triangle', gain: 0.07 }); },
  ping() { tone(988, 0, 0.12, { type: 'sine', gain: 0.08 }); },
  nat20() { [523, 659, 784, 1047, 1319, 1568, 2093].forEach((f, i) => tone(f, i * 0.05, 0.4, { type: 'square', gain: 0.05 })); },
  // the fight show (fightshow.js): a die landing, a tally step counting up, a blow swinging in
  land() { noise(0, 0.07, 0.22); tone(95, 0, 0.14, { type: 'sine', gain: 0.14, slide: -40 }); },
  step() { tone(660, 0, 0.07, { type: 'triangle', gain: 0.06 }); tone(990, 0.04, 0.09, { type: 'triangle', gain: 0.045 }); },
  swoosh() { noise(0, 0.22, 0.07); tone(260, 0, 0.22, { type: 'sine', gain: 0.04, slide: 420 }); },
  nat1() { [392, 370, 349, 330].forEach((f, i) => tone(f, i * 0.22, 0.3, { type: 'sawtooth', gain: 0.06 })); },
};

export function play(name) {
  if (!enabled || !ctx || ctx.state !== 'running') return;
  try { SOUNDS[name]?.(); } catch { /* audio is a nice-to-have */ }
}
