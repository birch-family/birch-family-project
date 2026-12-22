// Every sound is made on the spot from noise and tones: no audio files.
export function createSfx() {
  let ctx = null; let bus = null; let noise = null; let on = true;
  const start = () => {
    if (ctx) { ctx.resume?.(); return; }
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext; if (!AC) return;
    ctx = new AC(); bus = ctx.createDynamicsCompressor(); const g = ctx.createGain(); g.gain.value = 0.5; bus.connect(g).connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i += 1) d[i] = Math.random() * 2 - 1;
    const hum = ctx.createBufferSource(); hum.buffer = noise; hum.loop = true; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 130; const hg = ctx.createGain(); hg.gain.value = 0.16; hum.connect(f).connect(hg).connect(bus); hum.start();
  };
  const hiss = (len, vol, type, f0, f1 = f0, q = 1, at = 0) => { const t = ctx.currentTime + at; const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true; const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + len); const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); s.connect(f).connect(g).connect(bus); s.start(t, Math.random()); s.stop(t + len); };
  const tone = (len, vol, type, f0, f1 = f0, at = 0) => { const t = ctx.currentTime + at; const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len); const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); o.connect(g).connect(bus); o.start(t); o.stop(t + len); };
  const S = {
    step() { hiss(0.07, 0.16, 'lowpass', 500, 200); }, splash() { hiss(0.22, 0.25, 'bandpass', 900, 2200, 0.8); }, whoosh() { hiss(0.18, 0.28, 'bandpass', 500, 1800, 1.4); }, miss() { hiss(0.22, 0.18, 'bandpass', 1500, 500, 1.4); },
    clang() { for (const f of [523, 1187, 1893, 2741]) tone(0.42, 0.11, 'triangle', f, f * 0.985); hiss(0.05, 0.4, 'highpass', 2000); }, hit() { tone(0.14, 0.45, 'sine', 190, 60); hiss(0.08, 0.35, 'lowpass', 1400, 300); }, thud() { tone(0.2, 0.6, 'sine', 120, 42); hiss(0.12, 0.3, 'lowpass', 600, 150); }, shove() { hiss(0.12, 0.35, 'lowpass', 900, 250); tone(0.12, 0.3, 'sine', 160, 80); }, ouch() { tone(0.18, 0.4, 'sawtooth', 210, 90); tone(0.24, 0.5, 'sine', 100, 45); },
    boom(k = 1) { tone(0.9, k, 'sine', 110, 28); hiss(0.9, 0.9 * k, 'lowpass', 2400, 90); hiss(0.12, 0.5 * k, 'highpass', 1200); }, steam() { hiss(1.2, 0.5, 'highpass', 2600, 5200); hiss(0.6, 0.25, 'bandpass', 900, 1800); }, squeak() { tone(0.26, 0.1, 'sawtooth', 620, 910); }, crash() { hiss(0.6, 0.8, 'lowpass', 3000, 200); for (let i = 0; i < 5; i += 1) tone(0.2, 0.12, 'triangle', 300 + Math.random() * 1500, 200, i * 0.05); tone(0.3, 0.7, 'sine', 90, 35); },
    zap() { for (let i = 0; i < 7; i += 1) { tone(0.06, 0.2, 'sawtooth', 900 + Math.random() * 1600, 110, i * 0.055); hiss(0.05, 0.3, 'highpass', 3000, 3000, 1, i * 0.055); } }, roll() { hiss(0.5, 0.3, 'lowpass', 340, 200); }, fall() { tone(0.8, 0.22, 'triangle', 760, 120); }, roar() { tone(0.7, 0.5, 'sawtooth', 130, 62); tone(0.6, 0.3, 'square', 88, 55); hiss(0.6, 0.35, 'bandpass', 700, 300, 1.2); }, die() { for (let i = 0; i < 4; i += 1) hiss(0.03, 0.3, 'bandpass', 2300, 1800, 3, i * 0.085); },
    crowd() { hiss(1.1, 0.2, 'bandpass', 700, 1300, 0.7); hiss(0.8, 0.12, 'bandpass', 1500, 2100, 0.8, 0.1); }, tick() { tone(0.05, 0.12, 'triangle', 880, 700); }, win() { [392, 494, 587, 784].forEach((f, i) => tone(0.5, 0.22, 'triangle', f, f, i * 0.12)); }, lose() { [330, 262, 196].forEach((f, i) => tone(0.5, 0.22, 'triangle', f, f * 0.96, i * 0.2)); },
  };
  const play = (name, k) => { if (ctx && on && S[name]) S[name](k); };
  play.start = start; play.stop = () => ctx?.close(); play.toggle = () => { on = !on; if (ctx) (on ? ctx.resume() : ctx.suspend()); return on; };
  return play;
}
