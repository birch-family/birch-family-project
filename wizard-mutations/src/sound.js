import { registerPageCleanup } from '../../shared/page-nav.js';

let audioCtx = null;
let muted = false;

export function closeSound() {
  const c = audioCtx;
  audioCtx = null;
  if (c && typeof c.close === 'function') {
    try { c.close().catch(() => {}); } catch { /* ignore */ }
  }
}

registerPageCleanup(closeSound);

function getAudioContext() {
  if (muted || typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!audioCtx) {
    audioCtx = new AudioCtx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq, duration, type = 'sine', gainValue = 0.08, delay = 0) {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(gainValue, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration);
  } catch {
    // Ignore audio context errors on restricted devices
  }
}

export function isMuted() {
  return muted;
}

export function toggleMute() {
  muted = !muted;
  return muted;
}

export function playSound(kind) {
  if (muted) return;
  switch (kind) {
    case 'mutate':
      playTone(320, 0.09, 'triangle', 0.09, 0);
      playTone(480, 0.09, 'triangle', 0.09, 0.08);
      playTone(660, 0.14, 'sine', 0.1, 0.16);
      break;
    case 'hit':
      playTone(220, 0.08, 'square', 0.06, 0);
      playTone(150, 0.1, 'sawtooth', 0.05, 0.06);
      break;
    case 'defend':
      playTone(420, 0.12, 'sine', 0.08, 0);
      playTone(540, 0.12, 'sine', 0.07, 0.07);
      break;
    case 'heal':
      playTone(523, 0.1, 'sine', 0.08, 0);
      playTone(659, 0.1, 'sine', 0.08, 0.09);
      playTone(784, 0.16, 'sine', 0.09, 0.18);
      break;
    case 'victory':
      playTone(523, 0.12, 'triangle', 0.09, 0);
      playTone(659, 0.12, 'triangle', 0.09, 0.1);
      playTone(784, 0.12, 'triangle', 0.09, 0.2);
      playTone(1046, 0.25, 'triangle', 0.1, 0.3);
      break;
    case 'defeat':
      playTone(300, 0.14, 'sawtooth', 0.06, 0);
      playTone(230, 0.18, 'sawtooth', 0.06, 0.14);
      break;
    default:
      playTone(440, 0.06, 'sine', 0.05, 0);
  }
}
