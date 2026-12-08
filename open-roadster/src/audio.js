// Synthesized sound: an electric-motor whine, thruster roar and crash noises. No audio files.
// Nothing is created until the first tap/key (browsers block audio before that).

export function createAudio() {
  let ctx = null;
  let master, motor, motorGain, jetGain, jetFilter, noiseBuf;
  let muted = false;
  let lastCrash = 0;

  function unlock() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);

    // motor: two detuned oscillators through a low-pass
    motorGain = ctx.createGain();
    motorGain.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1800;
    motor = [ctx.createOscillator(), ctx.createOscillator()];
    motor[0].type = 'sawtooth';
    motor[1].type = 'triangle';
    for (const o of motor) { o.frequency.value = 60; o.connect(lp); o.start(); }
    lp.connect(motorGain);
    motorGain.connect(master);

    // noise (thrusters + crashes)
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const jet = ctx.createBufferSource();
    jet.buffer = noiseBuf;
    jet.loop = true;
    jetFilter = ctx.createBiquadFilter();
    jetFilter.type = 'bandpass';
    jetFilter.frequency.value = 600;
    jetFilter.Q.value = 0.7;
    jetGain = ctx.createGain();
    jetGain.gain.value = 0;
    jet.connect(jetFilter);
    jetFilter.connect(jetGain);
    jetGain.connect(master);
    jet.start();
  }

  /** Called every frame with the car state; only sets a few audio params. */
  function update(car, active) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const s = car.speed;
    const f = 70 + s * 9;
    motor[0].frequency.setTargetAtTime(f, t, 0.05);
    motor[1].frequency.setTargetAtTime(f * 1.51, t, 0.05);
    motorGain.gain.setTargetAtTime(active ? 0.05 + Math.min(0.1, s * 0.002) : 0, t, 0.1);
    const thrust = Math.max(car.jet, car.boost);
    jetGain.gain.setTargetAtTime(active ? thrust * 0.5 : 0, t, 0.05);
    jetFilter.frequency.setTargetAtTime(400 + car.boost * 900 + car.jet * 300, t, 0.1);
  }

  /** A crash: louder and lower for bigger hits. */
  function crash(power, heavy = false) {
    if (!ctx || muted) return;
    const now = ctx.currentTime;
    if (now - lastCrash < 0.05) return;
    lastCrash = now;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.playbackRate.value = heavy ? 0.5 : 0.8 + Math.random() * 0.4;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = heavy ? 500 : 900 + Math.min(2500, power * 80);
    const g = ctx.createGain();
    const vol = Math.min(0.9, 0.15 + power * 0.02) * (heavy ? 1.3 : 1);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 1.4 : 0.35));
    src.connect(filt);
    filt.connect(g);
    g.connect(master);
    src.start(now, Math.random() * 0.5);
    src.stop(now + (heavy ? 1.5 : 0.4));
  }

  /** A short bright arpeggio for pickups and medals (`notes` in Hz). */
  function chime(notes = [880, 1320]) {
    if (!ctx || muted) return;
    const now = ctx.currentTime;
    notes.forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      const g = ctx.createGain();
      const t0 = now + i * 0.08;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.setValueAtTime(0.25, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.35);
      o.connect(g);
      g.connect(master);
      o.start(t0);
      o.stop(t0 + 0.4);
    });
  }

  function setMuted(m) {
    muted = m;
    if (master) master.gain.value = m ? 0 : 0.5;
  }

  return { unlock, update, crash, chime, setMuted, get muted() { return muted; } };
}
