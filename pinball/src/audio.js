export class PinballAudio {
  constructor() {
    this.ctx = null;
    this.masterIn = null;
    this.noiseBuffer = null;
    this.muted = false;
    this.bumperCombo = 0;
    this.lastBumperAt = 0;
  }

  unlock() {
    if (this.muted) return;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this._buildMasterChain();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _buildMasterChain() {
    const ctx = this.ctx;
    if (!ctx) return;

    // Master bus -> Studio Dynamics Compressor + subtle parallel cabinet room reverb
    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.92;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 12;
    compressor.ratio.value = 4.2;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.16;

    masterGain.connect(compressor);
    compressor.connect(ctx.destination);

    // Build a 0.16s synthetic stereo cabinet room impulse for cohesive spatial glue
    try {
      const irLen = Math.floor(ctx.sampleRate * 0.16);
      const irBuf = ctx.createBuffer(2, irLen, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch += 1) {
        const data = irBuf.getChannelData(ch);
        for (let i = 0; i < irLen; i += 1) {
          const t = i / irLen;
          const env = Math.pow(1 - t, 3.4);
          data[i] = (Math.random() * 2 - 1) * env * 0.55;
        }
      }
      const convolver = ctx.createConvolver();
      convolver.buffer = irBuf;
      const wetGain = ctx.createGain();
      wetGain.gain.value = 0.14;
      masterGain.connect(convolver);
      convolver.connect(wetGain);
      wetGain.connect(compressor);
    } catch {
      // Fallback cleanly to dry compressed bus if ConvolverNode fails
    }

    // Pre-generate 0.30s white noise buffer for crisp physical solenoid & rail percussion
    const noiseLen = Math.floor(ctx.sampleRate * 0.3);
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const nData = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i += 1) {
      nData[i] = Math.random() * 2 - 1;
    }

    this.noiseBuffer = noiseBuf;
    this.masterIn = masterGain;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    return this.muted;
  }

  _connectOut(node, pan = 0) {
    const dest = this.masterIn || this.ctx.destination;
    if (pan !== 0 && typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(panner);
      panner.connect(dest);
    } else {
      node.connect(dest);
    }
  }

  playTone(freq, duration, type = 'triangle', gainVal = 0.14, endFreq = null, delay = 0, pan = 0) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    const attack = Math.min(0.005, duration * 0.2);
    gain.gain.setValueAtTime(0.0008, now);
    gain.gain.linearRampToValueAtTime(gainVal, now + attack);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);

    osc.connect(gain);
    this._connectOut(gain, pan);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playNoise(duration, filterType = 'bandpass', freq = 1000, q = 1.8, gainVal = 0.12, delay = 0, pan = 0) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running' || !this.noiseBuffer) return;
    const now = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.setValueAtTime(q, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(gainVal, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);

    src.connect(filter);
    filter.connect(gain);
    this._connectOut(gain, pan);
    src.start(now);
    src.stop(now + duration + 0.015);
  }

  handleEvents(events) {
    if (!events || events.length === 0 || this.muted) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

    for (const ev of events) {
      switch (ev.type) {
        case 'flipper': {
          const pan = ev.side === 'left' ? -0.28 : 0.28;
          // Crisp mechanical solenoid coil thwack + stop-sleeve click
          this.playNoise(0.032, 'bandpass', 980, 2.2, 0.18, 0, pan);
          this.playTone(185, 0.052, 'triangle', 0.16, 54, 0, pan);
          this.playTone(2150, 0.014, 'sine', 0.05, 920, 0.004, pan);
          break;
        }
        case 'flipperRelease': {
          const pan = ev.side === 'left' ? -0.24 : 0.24;
          // Soft return-spring mechanical clunk
          this.playNoise(0.024, 'lowpass', 340, 1.1, 0.06, 0, pan);
          this.playTone(92, 0.038, 'sine', 0.06, 46, 0, pan);
          break;
        }
        case 'wallHit': {
          const velScale = Math.max(0.18, Math.min(1.0, (ev.impact || 350) / 950));
          // Steel ball-on-chrome-rail metallic clink
          this.playNoise(0.018, 'highpass', 2600, 1.4, 0.055 * velScale);
          this.playTone(1320, 0.032, 'sine', 0.045 * velScale, 980);
          this.playTone(2480, 0.02, 'triangle', 0.025 * velScale, 1960);
          break;
        }
        case 'bumper': {
          if (nowMs - this.lastBumperAt < 900) {
            this.bumperCombo = Math.min(8, this.bumperCombo + 1);
          } else {
            this.bumperCombo = 0;
          }
          this.lastBumperAt = nowMs;

          const baseNotes = [587.33, 698.46, 880];
          const semitoneBoost = Math.pow(2, this.bumperCombo / 18);
          const f = baseNotes[(ev.index || 0) % baseNotes.length] * semitoneBoost;
          // Pop-bumper solenoid punch + bright dual-harmonic arcade bell
          this.playNoise(0.028, 'bandpass', 1250, 2.0, 0.15);
          this.playTone(150, 0.055, 'triangle', 0.15, 58);
          this.playTone(f, 0.14, 'sine', 0.15, f * 1.16);
          this.playTone(f * 2.01, 0.095, 'triangle', 0.065, f * 2.12);
          break;
        }
        case 'slingshot': {
          const pan = ev.index === 0 ? -0.3 : 0.3;
          // Rubber snap + kicker solenoid
          this.playNoise(0.036, 'bandpass', 760, 2.4, 0.14, 0, pan);
          this.playTone(255, 0.085, 'sawtooth', 0.1, 98, 0, pan);
          this.playTone(520, 0.05, 'triangle', 0.07, 240, 0, pan);
          break;
        }
        case 'rollover': {
          const f = 698.46 + (ev.index || 0) * 110;
          this.playTone(f, 0.11, 'sine', 0.11, f * 1.04);
          this.playTone(f * 1.5, 0.08, 'triangle', 0.045, null, 0.02);
          break;
        }
        case 'spinner':
        case 'spinnerTick':
          this.playNoise(0.012, 'highpass', 3200, 1.5, 0.04);
          this.playTone(1380, 0.026, 'triangle', 0.05, 960);
          break;
        case 'meterTick':
          // Precision watch-tick as needle crosses green Perfect zone
          this.playTone(1560, 0.018, 'sine', 0.055, 1120);
          break;
        case 'dropTarget':
          this.playNoise(0.026, 'bandpass', 1400, 1.8, 0.12);
          this.playTone(460, 0.085, 'sawtooth', 0.095, 220);
          this.playTone(920, 0.05, 'triangle', 0.06, 640);
          break;
        case 'rightTarget':
          this.playNoise(0.02, 'bandpass', 1700, 2.0, 0.09);
          this.playTone(523.25, 0.09, 'triangle', 0.1, 784);
          break;
        case 'bankComplete':
        case 'ballSaverLit':
        case 'multiplierUp':
        case 'skillShot':
          [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
            this.playTone(f, 0.17, 'triangle', 0.12, null, idx * 0.052);
            this.playTone(f * 2, 0.11, 'sine', 0.04, null, idx * 0.052);
          });
          break;
        case 'scoop':
          this.playNoise(0.04, 'lowpass', 620, 1.5, 0.13);
          this.playTone(392, 0.14, 'sine', 0.13, 880);
          break;
        case 'scoopEject':
          this.playNoise(0.045, 'bandpass', 920, 1.8, 0.18);
          this.playTone(240, 0.13, 'triangle', 0.16, 660);
          break;
        case 'bashToyHit':
          // Heavy metallic vault/crate anvil clang
          this.playNoise(0.055, 'bandpass', 1150, 2.8, 0.2);
          this.playTone(155, 0.13, 'sawtooth', 0.16, 68);
          this.playTone(620, 0.09, 'square', 0.075, 480);
          this.playTone(1140, 0.07, 'sine', 0.06, 980);
          break;
        case 'bashToyBreak':
          this.playNoise(0.14, 'bandpass', 950, 1.4, 0.24);
          this.playTone(110, 0.32, 'sawtooth', 0.18, 42);
          [220, 330, 440, 659.25, 880, 1318.5].forEach((f, idx) => {
            this.playTone(f, 0.24, 'triangle', 0.12, f * 1.12, idx * 0.042);
          });
          break;
        case 'kickback':
          this.playNoise(0.045, 'bandpass', 1100, 2.0, 0.18, 0, -0.35);
          this.playTone(180, 0.16, 'sawtooth', 0.16, 780, 0, -0.35);
          break;
        case 'wizardMode':
          this.playNoise(0.16, 'bandpass', 1200, 1.2, 0.2);
          [440, 554.37, 659.25, 880, 1108.73, 1318.5, 1760].forEach((f, idx) => {
            this.playTone(f, 0.3, 'triangle', 0.13, null, idx * 0.052);
            this.playTone(f * 0.5, 0.26, 'sawtooth', 0.055, null, idx * 0.052);
          });
          break;
        case 'cinematic':
          // Smooth sub-bass time-dilation drop
          this.playTone(105, 0.42, 'sine', 0.17, 40);
          this.playNoise(0.18, 'lowpass', 420, 1.2, 0.09);
          break;
        case 'ramp':
          // Wireform rail whoosh + ascending harmonic chime
          this.playNoise(0.16, 'bandpass', 1650, 1.6, 0.08);
          this.playTone(392, 0.15, 'sine', 0.13, 880);
          this.playTone(587.33, 0.19, 'triangle', 0.1, 1174.66, 0.055);
          break;
        case 'modeStart':
          [440, 554.37, 659.25, 880].forEach((f, idx) => {
            this.playTone(f, 0.2, 'sawtooth', 0.095, null, idx * 0.055);
          });
          break;
        case 'modeComplete':
          [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98].forEach((f, idx) => {
            this.playTone(f, 0.25, 'triangle', 0.13, null, idx * 0.048);
          });
          break;
        case 'modeTimeout':
          this.playTone(330, 0.22, 'triangle', 0.09, 165);
          break;
        case 'multiball':
        case 'extraBall':
          [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, idx) => {
            this.playTone(f, 0.22, 'sawtooth', 0.095, null, idx * 0.058);
            this.playTone(f * 1.5, 0.16, 'triangle', 0.05, null, idx * 0.058);
          });
          break;
        case 'plungerLaunch':
          this.playNoise(0.055, 'bandpass', 860, 1.8, 0.16, 0, 0.35);
          this.playTone(135, 0.16, 'sawtooth', 0.12, 360, 0, 0.35);
          break;
        case 'launchPullStart':
          // Coiling plunger spring ratchet ticks
          this.playTone(185, 0.26, 'triangle', 0.1, 92, 0, 0.32);
          [0, 0.08, 0.16, 0.25, 0.35].forEach((d, idx) => {
            this.playTone(520 + idx * 95, 0.022, 'sine', 0.045, null, d, 0.32);
          });
          break;
        case 'perfectLaunch':
          this.playNoise(0.08, 'bandpass', 1350, 1.5, 0.18, 0, 0.25);
          [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98].forEach((f, idx) => {
            this.playTone(f, 0.24, 'triangle', 0.14, null, idx * 0.042);
          });
          this.playTone(145, 0.24, 'sawtooth', 0.15, 440);
          break;
        case 'greatLaunch':
          this.playTone(440, 0.14, 'triangle', 0.12, 660);
          this.playTone(659.25, 0.16, 'sine', 0.1, 880, 0.05);
          break;
        case 'wildLaunch':
          this.playTone(120, 0.18, 'sawtooth', 0.12, 230);
          break;
        case 'ballSaved':
          this.playTone(392, 0.12, 'sine', 0.13, 784);
          this.playTone(784, 0.18, 'sine', 0.13, 1046.5, 0.09);
          break;
        case 'nudge':
          this.playNoise(0.05, 'lowpass', 260, 1.2, 0.18);
          this.playTone(92, 0.075, 'sine', 0.15, 48);
          break;
        case 'nudgeWarn':
          this.playTone(220, 0.18, 'sawtooth', 0.11, 175);
          break;
        case 'tilt':
          this.playNoise(0.14, 'lowpass', 320, 1.4, 0.18);
          this.playTone(130, 0.45, 'sawtooth', 0.14, 58);
          break;
        case 'drain':
          this.playTone(330, 0.22, 'triangle', 0.12, 110);
          this.playTone(196, 0.32, 'triangle', 0.1, 78, 0.15);
          break;
        case 'gameOver':
          [392, 349.23, 329.63, 261.63].forEach((f, idx) => {
            this.playTone(f, 0.26, 'triangle', 0.11, f * 0.96, idx * 0.12);
          });
          break;
        default:
          break;
      }
    }
  }
}
