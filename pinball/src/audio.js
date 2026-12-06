export class PinballAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  unlock() {
    if (this.muted) return;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    return this.muted;
  }

  playTone(freq, duration, type = 'triangle', gainVal = 0.14, endFreq = null, delay = 0) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(gainVal, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  handleEvents(events) {
    if (!events || events.length === 0 || this.muted) return;
    for (const ev of events) {
      switch (ev.type) {
        case 'flipper':
          this.playTone(155, 0.055, 'triangle', 0.12, 80);
          break;
        case 'bumper': {
          const notes = [587.33, 739.99, 880];
          const f = notes[(ev.index || 0) % notes.length];
          this.playTone(f, 0.14, 'sine', 0.16, f * 1.18);
          this.playTone(f * 2, 0.09, 'triangle', 0.06, f * 2.1);
          break;
        }
        case 'slingshot':
          this.playTone(230, 0.09, 'square', 0.09, 110);
          break;
        case 'rollover':
          this.playTone(660 + (ev.index || 0) * 90, 0.11, 'sine', 0.11);
          break;
        case 'spinnerTick':
          this.playTone(1180, 0.03, 'triangle', 0.05, 880);
          break;
        case 'dropTarget':
          this.playTone(440, 0.09, 'sawtooth', 0.09, 260);
          break;
        case 'rightTarget':
          this.playTone(523.25, 0.09, 'triangle', 0.1, 784);
          break;
        case 'bankComplete':
        case 'multiplierUp':
        case 'skillShot':
          [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
            this.playTone(f, 0.16, 'triangle', 0.12, null, idx * 0.055);
          });
          break;
        case 'scoop':
          this.playTone(440, 0.14, 'sine', 0.14, 880);
          break;
        case 'scoopEject':
          this.playTone(260, 0.12, 'triangle', 0.14, 620);
          break;
        case 'bashToyHit':
          this.playTone(145, 0.12, 'sawtooth', 0.16, 72);
          this.playTone(320, 0.08, 'square', 0.08, 180);
          break;
        case 'bashToyBreak':
          [110, 220, 440, 660, 880].forEach((f, idx) => {
            this.playTone(f, 0.24, 'sawtooth', 0.12, f * 1.15, idx * 0.045);
          });
          break;
        case 'kickback':
          this.playTone(180, 0.16, 'sawtooth', 0.16, 720);
          break;
        case 'wizardMode':
          [440, 554.37, 659.25, 880, 1108.73, 1318.5, 1760].forEach((f, idx) => {
            this.playTone(f, 0.28, 'triangle', 0.13, null, idx * 0.055);
          });
          break;
        case 'cinematic':
          // Deep slow-mo bass drop
          this.playTone(110, 0.45, 'sine', 0.18, 42);
          break;
        case 'ramp':
          this.playTone(392, 0.14, 'sine', 0.14, 880);
          this.playTone(587.33, 0.18, 'triangle', 0.1, 1174, 0.06);
          break;
        case 'modeStart':
          [440, 554.37, 659.25, 880].forEach((f, idx) => {
            this.playTone(f, 0.2, 'sawtooth', 0.1, null, idx * 0.055);
          });
          break;
        case 'modeComplete':
          [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98].forEach((f, idx) => {
            this.playTone(f, 0.24, 'triangle', 0.13, null, idx * 0.05);
          });
          break;
        case 'modeTimeout':
          this.playTone(330, 0.2, 'triangle', 0.09, 165);
          break;
        case 'multiball':
        case 'extraBall':
          [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, idx) => {
            this.playTone(f, 0.22, 'sawtooth', 0.09, null, idx * 0.06);
          });
          break;
        case 'plungerLaunch':
          this.playTone(130, 0.16, 'sawtooth', 0.12, 340);
          break;
        case 'launchPullStart':
          this.playTone(180, 0.24, 'triangle', 0.1, 95);
          break;
        case 'perfectLaunch':
          [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, idx) => {
            this.playTone(f, 0.22, 'triangle', 0.14, null, idx * 0.045);
          });
          this.playTone(150, 0.22, 'sawtooth', 0.15, 420);
          break;
        case 'greatLaunch':
          this.playTone(440, 0.14, 'triangle', 0.12, 660);
          this.playTone(140, 0.16, 'sawtooth', 0.12, 340);
          break;
        case 'wildLaunch':
          this.playTone(115, 0.18, 'sawtooth', 0.12, 220);
          break;
        case 'ballSaved':
          this.playTone(392, 0.12, 'sine', 0.13, 784);
          this.playTone(784, 0.18, 'sine', 0.13, 1046, 0.1);
          break;
        case 'nudge':
          this.playTone(95, 0.07, 'sine', 0.14, 55);
          break;
        case 'nudgeWarn':
          this.playTone(220, 0.18, 'sawtooth', 0.11, 180);
          break;
        case 'tilt':
          this.playTone(130, 0.45, 'sawtooth', 0.14, 65);
          break;
        case 'drain':
          this.playTone(330, 0.22, 'triangle', 0.12, 110);
          this.playTone(196, 0.3, 'triangle', 0.1, 82, 0.16);
          break;
        default:
          break;
      }
    }
  }
}
