(() => {
  window.NERF = window.NERF || {};

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
    }

    ensureContext() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    toggleMute() {
      this.muted = !this.muted;
      return this.muted;
    }

    close() {
      const c = this.ctx;
      this.ctx = null;
      if (c && typeof c.close === 'function') {
        try { c.close().catch(() => {}); } catch { /* ignore */ }
      }
    }

    playShoot(kind, volumeScale = 1) {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const vol = 0.16 * volumeScale;

      if (kind === 'pistol') {
        this._tone(ctx, now, 'triangle', 340, 95, 0.085, vol);
        this._noise(ctx, now, 0.04, vol * 0.5, 1600);
      } else if (kind === 'minigun') {
        this._tone(ctx, now, 'sawtooth', 320, 115, 0.042, vol * 0.65);
        this._noise(ctx, now, 0.022, vol * 0.35, 1900);
      } else if (kind === 'rapid') {
        this._tone(ctx, now, 'sawtooth', 420, 140, 0.055, vol * 0.75);
        this._noise(ctx, now, 0.025, vol * 0.4, 2100);
      } else if (kind === 'scatter') {
        this._tone(ctx, now, 'square', 220, 62, 0.14, vol * 1.1);
        this._noise(ctx, now, 0.1, vol * 0.9, 950);
      } else if (kind === 'mega') {
        this._tone(ctx, now, 'sawtooth', 260, 52, 0.22, vol * 1.25);
        this._tone(ctx, now, 'sine', 640, 220, 0.18, vol * 0.65);
        this._noise(ctx, now, 0.12, vol * 0.7, 700);
      }
    }

    playHit(isShield = false, volumeScale = 1) {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      if (isShield) {
        this._tone(ctx, now, 'sine', 520, 740, 0.07, 0.12 * volumeScale);
      } else {
        this._tone(ctx, now, 'triangle', 190, 75, 0.065, 0.16 * volumeScale);
      }
    }

    playPickup() {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      this._tone(ctx, now, 'sine', 520, 760, 0.07, 0.12);
      this._tone(ctx, now + 0.06, 'sine', 760, 980, 0.09, 0.12);
    }

    playReload() {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      this._tone(ctx, now, 'square', 240, 180, 0.04, 0.08);
      this._tone(ctx, now + 0.09, 'square', 320, 440, 0.05, 0.08);
    }

    playDash() {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      this._noise(ctx, ctx.currentTime, 0.14, 0.12, 1200);
    }

    playBomb() {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      this._tone(ctx, now, 'sawtooth', 180, 45, 0.25, 0.24);
      this._noise(ctx, now, 0.22, 0.22, 650);
    }

    playTag(isPlayer = false) {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      if (isPlayer) {
        this._tone(ctx, now, 'triangle', 440, 660, 0.08, 0.14);
        this._tone(ctx, now + 0.07, 'triangle', 660, 880, 0.12, 0.14);
      } else {
        this._tone(ctx, now, 'sawtooth', 260, 120, 0.18, 0.14);
      }
    }

    playVictory(won) {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const notes = won ? [523, 659, 784, 1046] : [392, 349, 311, 261];
      notes.forEach((freq, idx) => {
        this._tone(ctx, now + idx * 0.11, 'triangle', freq, freq, 0.16, 0.16);
      });
    }

    playReplaySting() {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      this._tone(ctx, now, 'sawtooth', 260, 620, 0.14, 0.12);
      this._tone(ctx, now + 0.09, 'triangle', 520, 780, 0.18, 0.14);
      this._noise(ctx, now, 0.1, 0.08, 1800);
    }

    playKeyPlay() {
      if (this.muted) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      [440, 554, 659, 880].forEach((freq, idx) => {
        this._tone(ctx, now + idx * 0.06, 'triangle', freq, freq * 1.02, 0.12, 0.13);
      });
    }

    _tone(ctx, start, type, freqStart, freqEnd, duration, gainVal) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, start);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), start + duration);
      gain.gain.setValueAtTime(gainVal, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.01);
    }

    _noise(ctx, start, duration, gainVal, filterFreq) {
      const sampleRate = ctx.sampleRate;
      const frameCount = Math.floor(sampleRate * duration);
      const buffer = ctx.createBuffer(1, frameCount, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < frameCount; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / frameCount);
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(filterFreq, start);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(gainVal, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(start);
      src.stop(start + duration + 0.01);
    }
  }

  window.NERF.Sound = new SoundEngine();
})();
