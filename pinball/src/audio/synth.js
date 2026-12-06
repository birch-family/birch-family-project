// Offline sound synthesis into Float32Arrays. Physically-inspired: modal resonators for metal,
// damped bodies for rubber/plastic, pitched-down sine "solenoid" thumps, Karplus-Strong strings,
// FM bells. Rendered once at load, then played as AudioBuffers (cheap and consistent).

export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return (s / 4294967296) * 2 - 1;
  };
}

export const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

export function buf(sr, dur) {
  return new Float32Array(Math.max(1, Math.ceil(sr * dur)));
}

/** Add an exponentially decaying sine (optionally pitch-swept) into out. */
export function addTone(out, sr, { f0, f1 = f0, dur = 0.1, decay = 0.05, amp = 0.5, attack = 0.001, start = 0, phase = 0, sweep = 0.03 }) {
  const n = Math.min(out.length, Math.ceil((start + dur) * sr));
  let ph = phase;
  for (let i = Math.floor(start * sr); i < n; i += 1) {
    const t = i / sr - start;
    const f = f1 + (f0 - f1) * Math.exp(-t / sweep);
    ph += (2 * Math.PI * f) / sr;
    const a = t < attack ? t / attack : Math.exp(-(t - attack) / decay);
    out[i] += Math.sin(ph) * a * amp;
  }
}

/** Modal resonator bank: sum of damped partials (metal / wood / plastic bodies). */
export function addModes(out, sr, modes, start = 0, amp = 1) {
  for (const [f, decay, a] of modes) addTone(out, sr, { f0: f, dur: Math.min(decay * 7, out.length / sr - start), decay, amp: a * amp, start, attack: 0.0004 });
}

export function addNoise(out, sr, { dur = 0.02, decay = 0.01, amp = 0.5, start = 0, attack = 0.0005, seed = 7 }) {
  const r = rng(seed);
  const n = Math.min(out.length, Math.ceil((start + dur) * sr));
  for (let i = Math.floor(start * sr); i < n; i += 1) {
    const t = i / sr - start;
    const a = t < attack ? t / attack : Math.exp(-(t - attack) / decay);
    out[i] += r() * a * amp;
  }
}

// RBJ biquad, applied in place to a region (or whole buffer)
export function biquad(x, sr, type, freq, q = 0.707, gainDb = 0) {
  const w0 = (2 * Math.PI * Math.min(freq, sr * 0.45)) / sr;
  const cos = Math.cos(w0), sin = Math.sin(w0);
  const alpha = sin / (2 * q);
  const A = Math.pow(10, gainDb / 40);
  let b0, b1, b2, a0, a1, a2;
  switch (type) {
    case 'lowpass': b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = (1 - cos) / 2; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha; break;
    case 'highpass': b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha; break;
    case 'bandpass': b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha; break;
    case 'peak': b0 = 1 + alpha * A; b1 = -2 * cos; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cos; a2 = 1 - alpha / A; break;
    default: return x;
  }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i += 1) {
    const xi = x[i];
    const y = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = xi; y2 = y1; y1 = y;
    x[i] = y;
  }
  return x;
}

export function filtered(sr, dur, fn, type, freq, q) {
  const b = buf(sr, dur);
  fn(b);
  return biquad(b, sr, type, freq, q);
}

export function mix(out, src, gain = 1, start = 0, sr = 44100) {
  const o = Math.floor(start * sr);
  for (let i = 0; i < src.length && i + o < out.length; i += 1) out[i + o] += src[i] * gain;
  return out;
}

export function saturate(x, drive = 1.5) {
  const k = Math.tanh(drive);
  for (let i = 0; i < x.length; i += 1) x[i] = Math.tanh(x[i] * drive) / k;
  return x;
}

export function fadeOut(x, sr, dur = 0.01) {
  const n = Math.min(x.length, Math.floor(dur * sr));
  for (let i = 0; i < n; i += 1) x[x.length - 1 - i] *= i / n;
  return x;
}

export function normalize(x, peak = 0.9) {
  let m = 0;
  for (let i = 0; i < x.length; i += 1) m = Math.max(m, Math.abs(x[i]));
  if (m > 0) for (let i = 0; i < x.length; i += 1) x[i] *= peak / m;
  return x;
}

/** Karplus–Strong plucked string. */
export function pluck(sr, freq, dur = 1.2, bright = 0.5, seed = 3) {
  const out = buf(sr, dur);
  const N = Math.max(2, Math.round(sr / freq));
  const line = new Float32Array(N);
  const r = rng(seed);
  // pluck excitation: filtered noise burst
  let lp = 0;
  for (let i = 0; i < N; i += 1) { lp += (r() - lp) * (0.3 + bright * 0.7); line[i] = lp; }
  let idx = 0;
  const damp = 0.996 - (1 - bright) * 0.004;
  for (let i = 0; i < out.length; i += 1) {
    const a = line[idx];
    const b = line[(idx + 1) % N];
    const y = damp * (0.5 + bright * 0.0) * (a + b);
    line[idx] = y;
    out[i] = a;
    idx = (idx + 1) % N;
  }
  // body resonance
  biquad(out, sr, 'peak', 220, 1.2, 4);
  biquad(out, sr, 'highpass', 70, 0.7);
  return fadeOut(normalize(out, 0.8), sr, 0.05);
}

/** Two-operator FM bell / chime. */
export function fmBell(sr, freq, dur = 1.4, ratio = 3.5, index = 2.6, decay = 0.45) {
  const out = buf(sr, dur);
  let pc = 0, pm = 0;
  for (let i = 0; i < out.length; i += 1) {
    const t = i / sr;
    const env = (t < 0.002 ? t / 0.002 : 1) * Math.exp(-t / decay);
    const idx = index * Math.exp(-t / (decay * 0.5));
    pm += (2 * Math.PI * freq * ratio) / sr;
    pc += (2 * Math.PI * freq) / sr;
    out[i] = Math.sin(pc + idx * Math.sin(pm)) * env;
  }
  // a second partial for shimmer
  addTone(out, sr, { f0: freq * 2.01, dur, decay: decay * 0.6, amp: 0.18 });
  return fadeOut(normalize(out, 0.7), sr, 0.03);
}

/** Band-limited-ish sawtooth via polyBLEP. */
export function addSaw(out, sr, { f, start = 0, dur = 1, amp = 0.3, attack = 0.01, release = 0.1, detune = 0 }) {
  const ff = f * Math.pow(2, detune / 1200);
  const inc = ff / sr;
  let ph = Math.random();
  const s0 = Math.floor(start * sr), n = Math.min(out.length, Math.ceil((start + dur) * sr));
  for (let i = s0; i < n; i += 1) {
    const t = i / sr - start;
    let v = 2 * ph - 1;
    if (ph < inc) { const x = ph / inc; v -= x + x - x * x - 1; } else if (ph > 1 - inc) { const x = (ph - 1) / inc; v -= x * x + x + x + 1; }
    const env = Math.min(1, t / attack) * Math.min(1, (dur - t) / release);
    out[i] += v * amp * env;
    ph += inc;
    if (ph >= 1) ph -= 1;
  }
}

/** Exponential-decay stereo impulse response for the room reverb. */
export function impulseResponse(ctx, dur = 1.8, decay = 2.6) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * dur);
  const ir = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch += 1) {
    const d = ir.getChannelData(ch);
    const r = rng(11 + ch * 7);
    let lp = 0;
    for (let i = 0; i < len; i += 1) {
      const t = i / len;
      const cutoff = 0.65 - t * 0.55; // darker tail
      lp += (r() - lp) * cutoff;
      d[i] = lp * Math.pow(1 - t, decay) * (i < sr * 0.012 ? i / (sr * 0.012) : 1);
    }
  }
  return ir;
}
