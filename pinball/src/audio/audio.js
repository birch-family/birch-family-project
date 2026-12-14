// Audio engine: mixing, room reverb, bus compression, ball-roll loops, event → sound mapping,
// slow-motion treatment and music. All SFX are synthesized once (see sounds.js) on first unlock.

import { RECIPES, VARIANTS } from './sounds.js';
import { impulseResponse, buf, addNoise, biquad, rng } from './synth.js';
import { Music } from './music.js';

const PAN_W = 600;

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.muted = false;
    this.buffers = {};
    this.voices = 0;
    this.last = {};
    this.music = null;
    this.theme = null;
    this.slow = 1;
    this.pumpTimer = null;
    this.closed = false;
  }

  /** Must be called from a user gesture (iOS/Safari). Safe to call repeatedly. */
  unlock() {
    if (this.closed) return;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        if (navigator.audioSession) navigator.audioSession.type = 'playback';
      } catch { /* not supported */ }
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.build();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    // iOS needs a sound started inside the gesture
    const s = this.ctx.createBufferSource();
    s.buffer = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
    s.connect(this.ctx.destination);
    s.start();
  }

  build() {
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 3.5; comp.attack.value = 0.004; comp.release.value = 0.18;
    const limit = c.createDynamicsCompressor();
    limit.threshold.value = -3; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.001; limit.release.value = 0.08;
    // slow-mo "underwater" filter on everything except UI stings
    this.slowFilter = c.createBiquadFilter();
    this.slowFilter.type = 'lowpass';
    this.slowFilter.frequency.value = 20000;
    this.slowFilter.Q.value = 0.9;
    this.slowFilter.connect(comp);
    comp.connect(limit);
    limit.connect(this.master);
    this.master.connect(c.destination);

    this.sfx = c.createGain();
    this.sfx.gain.value = 0.85;
    this.sfx.connect(this.slowFilter);
    this.reverb = c.createConvolver();
    this.reverb.buffer = impulseResponse(c, 1.6, 2.8);
    this.revSend = c.createGain();
    this.revSend.gain.value = 0.22;
    this.revSend.connect(this.reverb);
    const revOut = c.createGain();
    revOut.gain.value = 0.55;
    this.reverb.connect(revOut);
    revOut.connect(this.slowFilter);
    this.stingBus = c.createGain();
    this.stingBus.gain.value = 0.9;
    this.stingBus.connect(comp);
    this.musicBus = c.createGain();
    this.musicBus.gain.value = 0.75;
    this.musicBus.connect(this.slowFilter);

    // Render SFX in small slices so the first tap never freezes a slow tablet. The sounds you
    // hear first (flippers, hits) are rendered immediately.
    const sr = c.sampleRate;
    const renderOne = (name) => {
      const fn = RECIPES[name];
      const n = VARIANTS[name] || 1;
      const list = [];
      for (let v = 0; v < n; v += 1) {
        const data = fn(sr, v);
        const b = c.createBuffer(1, data.length, sr);
        b.copyToChannel(data, 0);
        list.push(b);
      }
      this.buffers[name] = list;
    };
    const first = ['flipperUp', 'flipperDown', 'metal', 'rubber', 'plastic', 'plungerPull', 'plungerRelease'];
    first.forEach(renderOne);
    const rest = Object.keys(RECIPES).filter((k) => !first.includes(k));
    const pump = () => {
      this.pumpTimer = null;
      if (this.closed || !this.ctx) return;
      const t0 = performance.now();
      while (rest.length && performance.now() - t0 < 12) renderOne(rest.shift());
      if (rest.length) this.pumpTimer = setTimeout(pump, 16);
      else {
        this.buildRoll();
        if (this.theme) this.setTheme(this.theme);
        if (this.wantMusic) this.startMusic();
      }
    };
    this.ready = true;
    this.pumpTimer = setTimeout(pump, 30);
  }

  buildRoll() {
    const c = this.ctx, sr = c.sampleRate;
    const mk = (seed, f1, f2, q) => {
      const d = buf(sr, 2);
      addNoise(d, sr, { dur: 2, decay: 1e9, amp: 0.6, seed });
      // gentle grain modulation so the loop reads as a ball rolling, not hiss
      const r = rng(seed + 1);
      let m = 0;
      for (let i = 0; i < d.length; i += 1) {
        if (i % 400 === 0) m = 0.6 + 0.4 * Math.abs(r());
        d[i] *= m;
      }
      biquad(d, sr, 'bandpass', f1, q);
      if (f2) { const e = Float32Array.from(d); biquad(e, sr, 'bandpass', f2, q * 1.5); for (let i = 0; i < d.length; i += 1) d[i] += e[i] * 0.6; }
      // crossfade the loop seam
      const n = Math.floor(sr * 0.05);
      for (let i = 0; i < n; i += 1) {
        const k = i / n;
        d[i] = d[i] * k + d[d.length - n + i] * (1 - k);
      }
      const b = c.createBuffer(1, d.length - n, sr);
      b.copyToChannel(d.subarray(0, d.length - n), 0);
      return b;
    };
    const loop = (b) => {
      const s = c.createBufferSource();
      s.buffer = b;
      s.loop = true;
      const g = c.createGain();
      g.gain.value = 0;
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 2000;
      s.connect(f); f.connect(g); g.connect(this.sfx);
      s.start();
      return { s, g, f };
    };
    this.roll = loop(mk(301, 420, 0, 0.8));
    this.rail = loop(mk(401, 1100, 2600, 2.2));
  }

  setTheme(theme) {
    if (this.music && this.theme === theme) return;
    this.theme = theme;
    if (!this.ready || !this.roll) return;
    const was = this.music && this.music.playing;
    if (this.music) this.music.stop();
    this.music = new Music(this.ctx, this.musicBus, theme.music);
    if (was || this.wantMusic) this.startMusic();
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.05);
  }

  startMusic() {
    this.wantMusic = true;
    if (this.music && !this.muted) this.music.start();
  }

  stopMusic() {
    this.wantMusic = false;
    if (this.music) this.music.stop();
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  /** Fully stop music timer, looping sources, and close the AudioContext before page navigation. */
  close() {
    this.closed = true;
    this.ready = false;
    if (this.pumpTimer) { clearTimeout(this.pumpTimer); this.pumpTimer = null; }
    this.stopMusic();
    for (const loop of [this.roll, this.rail]) {
      try { if (loop && loop.s) loop.s.stop(); } catch { /* already stopped */ }
    }
    this.roll = null;
    this.rail = null;
    const c = this.ctx;
    this.ctx = null;
    if (c && typeof c.close === 'function') {
      try { c.close().catch(() => {}); } catch { /* ignore */ }
    }
  }

  play(name, { gain = 1, rate = 1, pan = 0, reverb = 0.2, sting = false, when = 0, jitter = 0.03 } = {}) {
    if (!this.ready || this.muted) return;
    const list = this.buffers[name];
    if (!list) return;
    const now = this.ctx.currentTime;
    // voice limiting: cap density of the same sound
    const key = name;
    if (now - (this.last[key] || 0) < 0.018 && !sting) return;
    this.last[key] = now;
    if (this.voices > 28) return;
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = list[Math.floor(Math.random() * list.length)];
    src.playbackRate.value = rate * (1 + (Math.random() - 0.5) * 2 * jitter) * (sting ? 1 : this.slowRate());
    const g = c.createGain();
    g.gain.value = gain;
    src.connect(g);
    let node = g;
    if (pan && c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p);
      node = p;
    }
    node.connect(sting ? this.stingBus : this.sfx);
    if (reverb > 0) {
      const s = c.createGain();
      s.gain.value = reverb;
      node.connect(s);
      s.connect(this.revSend);
    }
    this.voices += 1;
    src.onended = () => { this.voices -= 1; };
    src.start(now + when);
  }

  slowRate() {
    // pitch drops with time dilation, but never below a musical-ish floor
    return 0.55 + 0.45 * Math.min(1, this.slow);
  }

  /** Per-frame: rolling loops follow the balls; slow-motion filtering follows the time scale. */
  update(balls, timeScale) {
    if (!this.ready || !this.roll) return;
    const c = this.ctx, now = c.currentTime;
    this.slow += (timeScale - this.slow) * 0.15;
    const cutoff = 600 + 19400 * Math.pow(Math.min(1, this.slow), 2.2);
    this.slowFilter.frequency.setTargetAtTime(cutoff, now, 0.05);
    let roll = 0, rail = 0, rollPan = 0;
    for (const b of balls) {
      const sp = Math.hypot(b.vx, b.vy);
      if (b.mode === 'free') {
        const k = Math.min(1, sp / 1800);
        roll += k;
        rollPan += (b.x - 265) / PAN_W * k;
      } else if (b.mode === 'rail') rail += Math.min(1, sp / 1400);
    }
    const ts = Math.max(0.05, timeScale);
    const rg = Math.min(0.5, roll * 0.32) * (timeScale > 0.02 ? 1 : 0);
    this.roll.g.gain.setTargetAtTime(rg, now, 0.06);
    this.roll.s.playbackRate.setTargetAtTime((0.75 + 0.5 * Math.min(1, roll)) * (0.5 + 0.5 * ts), now, 0.08);
    this.roll.f.frequency.setTargetAtTime(500 + 2400 * Math.min(1, roll), now, 0.08);
    this.rail.g.gain.setTargetAtTime(Math.min(0.42, rail * 0.4) * (timeScale > 0.02 ? 1 : 0), now, 0.05);
    this.rail.s.playbackRate.setTargetAtTime((0.7 + 0.6 * Math.min(1, rail)) * (0.5 + 0.5 * ts), now, 0.08);
    void rollPan;
  }

  pan(x) {
    return x === undefined ? 0 : Math.max(-0.8, Math.min(0.8, (x - 265) / PAN_W));
  }

  setIntensity(n) {
    if (this.music) this.music.setIntensity(n);
  }

  /** Map a game event to sound. */
  onEvent(e) {
    if (!this.ready) return;
    const P = this.pan(e.x);
    switch (e.type) {
      case 'flip':
        if (e.up) this.play('flipperUp', { gain: 0.75, pan: e.side === 'left' ? -0.35 : 0.35, reverb: 0.08 });
        else this.play('flipperDown', { gain: 0.35, pan: e.side === 'left' ? -0.35 : 0.35, reverb: 0 });
        break;
      case 'hit': {
        const k = Math.min(1, e.impact / 1400);
        const g = 0.12 + k * 0.75;
        const name = e.mat === 'flipper' ? 'plastic' : e.mat === 'ball' ? 'ball' : e.mat;
        this.play(name, { gain: g, pan: P, rate: 0.92 + k * 0.16, reverb: 0.15 });
        break;
      }
      case 'bumper': this.play('bumper', { gain: 0.8, pan: P, reverb: 0.3 }); break;
      case 'sling': this.play('sling', { gain: 0.7, pan: P }); break;
      case 'drop': this.play('drop', { gain: 0.65, pan: P }); break;
      case 'dropReset': this.play('dropReset', { gain: 0.5, pan: P, jitter: 0 }); break;
      case 'standup': this.play('standup', { gain: 0.55, pan: P }); if (this.music) this.music.chime(2, 0.25); break;
      case 'mover': this.play('standup', { gain: 0.6, pan: P, rate: 0.8 }); break;
      case 'rollover':
        this.play('rollover', { gain: 0.45, pan: P });
        if (this.music) this.music.chime(Number(String(e.id).split('-')[1] || 0) * 2, 0.35);
        break;
      case 'spin': this.play('spin', { gain: 0.3, pan: -0.6, reverb: 0.05, jitter: 0.08 }); break;
      case 'gate': this.play('gate', { gain: 0.3, pan: P }); break;
      case 'plungerPull': this.play('plungerPull', { gain: 0.5, pan: 0.6, jitter: 0 }); break;
      case 'plungerRelease': this.play('plungerRelease', { gain: e.launched ? 0.7 : 0.35, pan: 0.6, rate: 0.9 + (e.power || 0) * 0.2 }); break;
      case 'kickback': this.play('kickback', { gain: 0.9, pan: -0.6 }); break;
      case 'capture': this.play('capture', { gain: 0.8, pan: P, reverb: 0.3 }); break;
      case 'eject': this.play('eject', { gain: 0.75, reverb: 0.25 }); break;
      case 'rampEnter': this.play('gate', { gain: 0.35, pan: P, rate: 0.7 }); break;
      case 'rampMade': this.play('bonusTick', { gain: 0.3, rate: 1, reverb: 0.4, sting: true }); break;
      case 'railExit': this.play('metal', { gain: 0.45, pan: P, rate: 0.8 }); break;
      case 'drainLost': if (e.remaining === 0) this.play('drain', { gain: 0.85, reverb: 0.4, jitter: 0 }); break;
      case 'ballSaved': this.play('ballSave', { gain: e.quiet ? 0.25 : 0.55, sting: true, reverb: 0.4 }); break;
      case 'tilt': this.play('tilt', { gain: 0.8, sting: true }); break;
      case 'tiltWarn': this.play('tilt', { gain: 0.35, rate: 1.4, sting: true }); break;
      case 'extraBall': this.play('knocker', { gain: 1, sting: true, reverb: 0.4 }); break;
      case 'skillShot':
      case 'jackpot':
        this.play('impact', { gain: 0.55, sting: true, reverb: 0.5, jitter: 0 });
        this.play('ballSave', { gain: 0.5, sting: true, rate: 1.5, reverb: 0.5 });
        break;
      case 'superJackpot':
      case 'missionComplete':
        this.play('impact', { gain: 0.8, sting: true, reverb: 0.6, jitter: 0 });
        this.play('knocker', { gain: 0.8, sting: true, when: 0.05 });
        break;
      case 'combo': this.play('ballSave', { gain: 0.35 + Math.min(0.3, e.n * 0.05), rate: 1 + Math.min(0.5, e.n * 0.08), sting: true }); break;
      case 'lanesComplete': this.play('ballSave', { gain: 0.4, rate: 1.25, sting: true }); break;
      case 'vault':
        if (e.kind !== 'vault') this.play('impact', { gain: e.kind === 'lock' ? 0.45 : 0.7, sting: true, reverb: 0.5, jitter: 0 });
        break;
      case 'vaultOpen': this.play('mech', { gain: 0.5, pan: P, rate: 1.3 }); break;
      case 'bonusStep': this.play('bonusTick', { gain: 0.4, sting: true, rate: 1 + e.idx * 0.06 }); break;
      case 'bonusTotal': this.play('knocker', { gain: 0.7, sting: true }); break;
      case 'showIn': this.play('whoosh', { gain: 0.45, sting: true, rate: 1.1 }); break;
      case 'levelUp':
        if (e.phase === 'build') {
          this.play('impact', { gain: 0.9, sting: true, reverb: 0.6, jitter: 0 });
          this.play('riser', { gain: 0.6, sting: true, reverb: 0.3, jitter: 0, when: 0.1 });
          const D = e.dur;
          if (e.style === 'broadside') {
            // backboard drops away, the hull groans up out of the sea, breaks the surface, rails
            // and cargo crash onto the deck, and she fires a salute as she sails in
            this.play('servo', { gain: 0.4, sting: true, when: D * 0.02, rate: 0.7 });
            this.play('creak', { gain: 0.8, sting: true, when: D * 0.1, reverb: 0.4 });
            this.play('creak', { gain: 0.6, sting: true, when: D * 0.22, rate: 0.85, reverb: 0.4 });
            this.play('splash', { gain: 1, sting: true, when: D * 0.29, reverb: 0.5 });
            this.play('impact', { gain: 0.5, sting: true, when: D * 0.3, rate: 1.3 });
            this.play('mech', { gain: 0.8, sting: true, when: D * 0.55 });
            for (let k = 0; k < 6; k += 1) this.play('dropReset', { gain: 0.45, sting: true, when: D * (0.63 + k * 0.03), rate: 0.85 + k * 0.05 });
            this.play('cannon', { gain: 0.8, sting: true, when: D * 0.8, reverb: 0.6 });
            this.play('flipperUp', { gain: 0.9, sting: true, when: D * 0.88 });
            this.play('flipperUp', { gain: 0.9, sting: true, when: D * 0.9 });
          } else if (e.style === 'summit') {
            // the table sinks into the ground, then three tiers of mountain punch up out of it
            this.play('rumble', { gain: 0.9, sting: true, when: D * 0.02, reverb: 0.4 });
            this.play('servo', { gain: 0.4, sting: true, when: D * 0.04, rate: 0.6 });
            this.play('rumble', { gain: 0.8, sting: true, when: D * 0.3, rate: 0.8, reverb: 0.4 });
            [0.46, 0.57, 0.68].forEach((u, k) => {
              this.play('impact', { gain: 0.55, sting: true, when: D * u, rate: 1.1 + k * 0.12 });
              this.play('mech', { gain: 0.9, sting: true, when: D * u + 0.02, rate: 0.9 + k * 0.1 });
            });
            for (let k = 0; k < 8; k += 1) this.play('dropReset', { gain: 0.4, sting: true, when: D * (0.7 + k * 0.025), rate: 0.9 + k * 0.04 });
            for (let k = 0; k < 3; k += 1) this.play('flipperUp', { gain: 0.8, sting: true, when: D * (0.86 + k * 0.03) });
          } else {
            // the wings rise, slam open, the walls rack up, toys drop in, flippers lock
            this.play('servo', { gain: 0.45, sting: true, when: D * 0.02, rate: 0.8 });
            this.play('mech', { gain: 0.9, sting: true, when: D * 0.2 });
            this.play('servo', { gain: 0.5, sting: true, when: D * 0.22 });
            this.play('impact', { gain: 0.6, sting: true, when: D * 0.46, rate: 1.2 });
            this.play('mech', { gain: 1, sting: true, when: D * 0.47 });
            for (let k = 0; k < 4; k += 1) this.play('mech', { gain: 0.6, sting: true, when: D * (0.5 + k * 0.04), rate: 1.2 + k * 0.08 });
            for (let k = 0; k < 6; k += 1) this.play('dropReset', { gain: 0.45, sting: true, when: D * (0.6 + k * 0.035), rate: 0.9 + k * 0.05 });
            this.play('flipperUp', { gain: 0.9, sting: true, when: D * 0.86 });
            this.play('flipperUp', { gain: 0.9, sting: true, when: D * 0.89 });
          }
          this.setIntensity(3);
        } else if (e.phase === 'bonus') {
          this.play('impact', { gain: 0.7, sting: true, reverb: 0.5, jitter: 0, rate: 1.1 });
          this.play('knocker', { gain: 0.9, sting: true });
        } else if (e.phase === 'collapse') {
          this.play('whoosh', { gain: 0.6, sting: true, rate: 0.8 });
          if (e.style === 'broadside') this.play('splash', { gain: 0.8, sting: true, when: 1.0, rate: 0.8, reverb: 0.5 });
          if (e.style === 'summit') this.play('rumble', { gain: 0.8, sting: true, when: 0.2, reverb: 0.4 });
          this.play('servo', { gain: 0.5, sting: true, when: 0.3, rate: 1.1 });
          this.play('mech', { gain: 0.9, sting: true, when: 1.4 });
          this.play('mech', { gain: 0.8, sting: true, when: 1.6, rate: 1.2 });
        } else if (e.phase === 'done') {
          this.play('impact', { gain: 0.7, sting: true, reverb: 0.5, jitter: 0, rate: 1.25 });
          for (let k = 0; k < Math.min(6, e.n); k += 1) this.play('kickback', { gain: 0.6, sting: true, when: k * 0.05, rate: 1 + k * 0.05 });
        }
        break;
      case 'wingDrop': this.play('eject', { gain: 0.4, pan: P, rate: 1.3 }); break;
      case 'wingBank': this.play('ballSave', { gain: 0.5, sting: true, rate: 1.4 }); this.play('dropReset', { gain: 0.5, pan: P }); break;
      case 'wingWave': this.play('knocker', { gain: 0.8, sting: true }); break;
      // BROADSIDE
      case 'cannon': this.play('cannon', { gain: 0.75, sting: true, reverb: 0.4 }); break;
      case 'cannonLand': this.play('eject', { gain: 0.5, rate: 0.8 }); this.play('mech', { gain: 0.4, rate: 1.3 }); break;
      case 'enemyCannon': this.play('cannon', { gain: 0.6, sting: true, rate: 0.8, reverb: 0.6 }); break;
      case 'shipSunk':
        this.play('cannon', { gain: 0.9, sting: true, rate: 0.7, reverb: 0.6 });
        this.play('splash', { gain: 0.9, sting: true, when: 0.25, rate: 0.75, reverb: 0.5 });
        this.play('ballSave', { gain: 0.5, sting: true, when: 0.1, rate: 0.9 });
        break;
      case 'shipArrive': this.play('creak', { gain: 0.6, sting: true, reverb: 0.4 }); break;
      // THE SUMMIT
      case 'lift':
        this.play('servo', { gain: 0.35, sting: true, rate: 1.4 });
        this.play('bonusTick', { gain: 0.5, sting: true, rate: 0.8 + e.tier * 0.12, reverb: 0.4 });
        break;
      case 'summit':
        this.play('knocker', { gain: 0.9, sting: true });
        this.play('ballSave', { gain: 0.6, sting: true, rate: 1.2, reverb: 0.5 });
        this.play('impact', { gain: 0.4, sting: true, rate: 1.4 });
        break;
      case 'flightLand': if (e.style === 'summit') this.play('eject', { gain: 0.3, rate: 1.2 }); break;
      case 'countdown': this.play('bonusTick', { gain: 0.6, sting: true, rate: 0.7 + (5 - e.n) * 0.05, reverb: 0.3 }); break;
      default: break;
    }
  }
}
