// Synthesized sound, no audio files: the Roadster's electric motor, wind and tyre roar, the
// thrusters, crashes and chimes. What each engine layer does at a given speed and throttle is
// in engine-sound.js (pure, tested); this file wires it up with Web Audio.
// Nothing is created until the first tap/key (browsers block audio before that).

import { engineTargets, thrusterTargets, SOUND } from './engine-sound.js';

const MASTER = 0.5;
const UPDATE_EVERY = 1 / 30; // s: engine params are smoothed anyway, no need to set them 60× a second

/** Noise buffers, made once. Pink is soft and full (wind, thruster roar); brown is a deep rumble. */
function makeNoise(ctx, seconds) {
  const n = Math.floor(ctx.sampleRate * seconds);
  const white = ctx.createBuffer(1, n, ctx.sampleRate);
  const pink = ctx.createBuffer(1, n, ctx.sampleRate);
  const brown = ctx.createBuffer(1, n, ctx.sampleRate);
  const W = white.getChannelData(0), P = pink.getChannelData(0), B = brown.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    W[i] = w;
    // Paul Kellet's pink filter
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    P[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
    br = (br + 0.02 * w) / 1.02;
    B[i] = br * 3.5;
  }
  return { white, pink, brown };
}

/** A short, dark stereo room for crashes and chimes to ring in (decaying noise, made once). */
function makeRoom(ctx, seconds = 0.9) {
  const n = Math.floor(ctx.sampleRate * seconds);
  const ir = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      lp += 0.35 * ((Math.random() * 2 - 1) - lp); // takes the fizz off the tail
      d[i] = lp * Math.pow(1 - t, 3);
    }
  }
  return ir;
}

/**
 * Build every sound on `ctx` (an AudioContext, or an OfflineAudioContext for listening tests),
 * playing into `out`. Returns the per-frame update and the one-shot effects; each takes the
 * audio-clock time to act at.
 */
export function buildSound(ctx, out) {
  const noise = makeNoise(ctx, 2);

  // master bus: a gentle compressor so a crash on top of the motor doesn't clip or blast
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.knee.value = 12;
  comp.ratio.value = 4;
  comp.attack.value = 0.004;
  comp.release.value = 0.25;
  comp.connect(out);
  const bus = ctx.createGain();
  bus.connect(comp);

  // a little room for one-shots (the engine stays dry and close)
  const room = ctx.createConvolver();
  room.buffer = makeRoom(ctx);
  const roomIn = ctx.createGain();
  roomIn.gain.value = 0.3;
  roomIn.connect(room);
  room.connect(bus);

  const gain = (v = 0, to = bus) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
  const filter = (type, f, q, to) => {
    const b = ctx.createBiquadFilter();
    b.type = type; b.frequency.value = f; b.Q.value = q;
    b.connect(to);
    return b;
  };
  const osc = (type, to, detuneCents = 0) => {
    const o = ctx.createOscillator();
    o.type = type; o.frequency.value = SOUND.pitchIdle; o.detune.value = detuneCents;
    o.connect(to); o.start();
    return o;
  };
  const loop = (buffer, offset = 0) => {
    const s = ctx.createBufferSource();
    s.buffer = buffer; s.loop = true;
    s.start(0, offset);
    return s;
  };

  // ---- motor: two detuned saws (warm, slow chorus) through a low-pass, a sine for weight,
  // a triangle an octave up when accelerating, and a faint gear whine
  const bodyGain = gain();
  const bodyLp = filter('lowpass', 300, 2, bodyGain);
  const bodyHp = filter('highpass', 35, 0.7, bodyLp); // no DC thump below the note
  const saws = [osc('sawtooth', bodyHp, -6), osc('sawtooth', bodyHp, 6)];
  const subGain = gain();
  const sub = osc('sine', subGain);
  const octaveGain = gain();
  const octave = osc('triangle', octaveGain);
  const whineGain = gain();
  const whine = osc('sine', whineGain);

  // ---- wind (pink noise, low-pass rising with speed) and tyre roar (brown noise)
  // (noise has rumble below anything a speaker can play; high-passing it keeps that out of the mix)
  const windGain = gain();
  const windLp = filter('lowpass', 400, 0.5, windGain);
  loop(noise.pink).connect(filter('highpass', 80, 0.7, windLp));
  const roadGain = gain();
  const roadLp = filter('lowpass', 160, 0.7, roadGain);
  loop(noise.brown).connect(filter('highpass', 45, 0.7, roadLp));

  // ---- thrusters: a roar (pink noise, low-passed, from another point in the loop so it isn't
  // the wind's twin) and a little hiss on top
  const jetLoop = loop(noise.pink, 0.9);
  const roarGain = gain();
  const roarLp = filter('lowpass', 500, 0.8, roarGain);
  jetLoop.connect(filter('highpass', 60, 0.7, roarLp));
  const hissGain = gain();
  jetLoop.connect(filter('highpass', 2800, 0.5, hissGain));

  const eng = {};
  const jet = {};
  let lastUpdate = -1;
  let wasActive = false;

  /** Every frame, with the loudest car's state; sets a few params at most 30× a second. */
  function update(car, active, t) {
    if (active === wasActive && t - lastUpdate < UPDATE_EVERY) return;
    lastUpdate = t;
    wasActive = active;
    const load = Math.max(car.throttle || 0, car.boost || 0);
    engineTargets(car.speed, load, car.grounded !== false, eng);
    thrusterTargets(car.jet, car.boost, jet);
    const on = active ? 1 : 0;

    const f = eng.pitch;
    for (const o of saws) o.frequency.setTargetAtTime(f, t, 0.08);
    sub.frequency.setTargetAtTime(f, t, 0.08);
    octave.frequency.setTargetAtTime(f * 2, t, 0.08);
    whine.frequency.setTargetAtTime(f * SOUND.whineRatio, t, 0.08);
    bodyLp.frequency.setTargetAtTime(eng.bodyCutoff, t, 0.1);
    bodyGain.gain.setTargetAtTime(eng.bodyGain * on, t, 0.1);
    subGain.gain.setTargetAtTime(eng.subGain * on, t, 0.1);
    octaveGain.gain.setTargetAtTime(eng.octaveGain * on, t, 0.12);
    whineGain.gain.setTargetAtTime(eng.whineGain * on, t, 0.15);

    windLp.frequency.setTargetAtTime(eng.windCutoff, t, 0.2);
    windGain.gain.setTargetAtTime(eng.windGain * on, t, 0.2);
    roadLp.frequency.setTargetAtTime(eng.roadCutoff, t, 0.15);
    roadGain.gain.setTargetAtTime(eng.roadGain * on, t, 0.15);

    roarLp.frequency.setTargetAtTime(jet.roarCutoff, t, 0.08);
    roarGain.gain.setTargetAtTime(jet.roarGain * on, t, 0.05);
    hissGain.gain.setTargetAtTime(jet.hissGain * on, t, 0.05);
  }

  /** A crash: a body thump, a crunch of debris, and for heavy ones a long rumble. */
  function crash(power, heavy, now) {
    const vol = Math.min(0.9, 0.15 + power * 0.02) * (heavy ? 1.3 : 1);
    const tail = heavy ? 1.4 : 0.35;
    const env = (g, peak, start, decay) => {
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(peak, start + 0.004); // a few ms attack: no click
      g.gain.exponentialRampToValueAtTime(0.0005, start + decay);
    };

    // thump: a low triangle dropping in pitch (the weight of the hit)
    const thump = ctx.createOscillator();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(heavy ? 110 : 150, now);
    thump.frequency.exponentialRampToValueAtTime(heavy ? 38 : 55, now + (heavy ? 0.35 : 0.15));
    const tg = gain(0, bus);
    env(tg, vol * 0.8, now, heavy ? 0.5 : 0.2);
    thump.connect(tg);
    thump.start(now);
    thump.stop(now + (heavy ? 0.55 : 0.25));

    // crunch: noise through a band that's lower and duller for bigger, heavier things
    const src = ctx.createBufferSource();
    src.buffer = noise.white;
    src.loop = true; // a random start point can be near the end of the buffer
    src.playbackRate.value = heavy ? 0.55 : 0.8 + Math.random() * 0.4;
    const crunch = gain(0, bus);
    crunch.connect(roomIn);
    src.connect(filter('lowpass', heavy ? 700 : 1000 + Math.min(2500, power * 80), 1, crunch));
    env(crunch, vol * 0.75, now, tail);
    src.start(now, Math.random() * 1.5);
    src.stop(now + tail + 0.05);

    // heavy: the deep rumble of something big coming down
    if (heavy) {
      const rum = ctx.createBufferSource();
      rum.buffer = noise.brown;
      rum.loop = true;
      const rg = gain(0, bus);
      const rlp = filter('lowpass', 260, 0.7, rg);
      rum.connect(rlp);
      rg.gain.setValueAtTime(0.0001, now);
      rg.gain.linearRampToValueAtTime(vol * 0.9, now + 0.06);
      rg.gain.exponentialRampToValueAtTime(0.0005, now + 1.8);
      rum.start(now, Math.random());
      rum.stop(now + 1.85);
    }
  }

  /** A short bright arpeggio for pickups and medals (`notes` in Hz): soft attack, a bell overtone, a little room. */
  function chime(notes, now) {
    notes.forEach((f, i) => {
      const t0 = now + i * 0.08;
      const g = gain(0, bus);
      g.connect(roomIn);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.2, t0 + 0.006);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.45);
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      o.connect(g);
      const bell = ctx.createOscillator(); // a quiet sine two octaves up: a touch of bell
      bell.type = 'sine';
      bell.frequency.value = f * 4;
      const bg = ctx.createGain();
      bg.gain.value = 0.12;
      bell.connect(bg);
      bg.connect(g);
      for (const x of [o, bell]) { x.start(t0); x.stop(t0 + 0.5); }
    });
  }

  return { update, crash, chime };
}

export function createAudio() {
  let ctx = null;
  let master = null;
  let sound = null;
  let muted = false;
  let lastCrash = 0;

  function unlock() {
    if (ctx) { if (ctx.state === 'suspended' && !muted) ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : MASTER;
    master.connect(ctx.destination);
    sound = buildSound(ctx, master);
    if (muted) ctx.suspend(); // muted: no audio processing at all (saves battery on tablets)
  }

  /** Called every frame with the loudest car's state ({ speed, throttle, jet, boost, grounded }). */
  function update(car, active) {
    if (!ctx || muted) return;
    sound.update(car, active, ctx.currentTime);
  }

  /** A crash: louder and lower for bigger hits. */
  function crash(power, heavy = false) {
    if (!ctx || muted) return;
    const now = ctx.currentTime;
    if (now - lastCrash < 0.05) return;
    lastCrash = now;
    sound.crash(power, heavy, now);
  }

  /** A short bright arpeggio for pickups and medals (`notes` in Hz). */
  function chime(notes = [880, 1320]) {
    if (!ctx || muted) return;
    sound.chime(notes, ctx.currentTime);
  }

  function setMuted(m) {
    muted = m;
    if (!ctx) return;
    master.gain.value = m ? 0 : MASTER;
    if (m) ctx.suspend().catch(() => {});
    else ctx.resume().catch(() => {});
  }

  function close() {
    const c = ctx;
    ctx = null;
    sound = null;
    master = null;
    if (c && typeof c.close === 'function') {
      try { c.close().catch(() => {}); } catch { /* ignore */ }
    }
  }

  return { unlock, update, crash, chime, setMuted, close, get muted() { return muted; } };
}
