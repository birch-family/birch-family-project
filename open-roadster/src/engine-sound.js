// The Roadster's sound as numbers: what each layer of the synthesized motor, wind, tyres and
// thrusters should be doing at a given speed and throttle. Pure (no Web Audio) so it is tested;
// audio.js turns these targets into oscillator pitches, filter cut-offs and gains.
//
// The idea (like the "sport sound" of a modern electric car):
//  - the motor is a deep, warm note (two slightly detuned saws through a low-pass) whose pitch
//    rises quickly off the line and then flattens out, so top speed is ~130 Hz, never a whine;
//  - pressing the throttle opens the filter and adds an octave, so accelerating growls and
//    coasting goes mellow;
//  - the sense of speed comes from wind and tyre roar, which grow with speed, while the motor
//    note backs off a little: flat out is a rush of air with a hum under it, not a buzz.

export const SOUND = {
  cruiseSpeed: 50, // m/s: top speed without the booster (TUNING.topSpeed)
  boostSpeed: 105, // m/s: flat out on the booster (TUNING.boostTopSpeed)
  pitchIdle: 46, // Hz: the motor note when barely rolling
  pitchCruise: 128, // Hz: … at cruise top speed
  pitchBoost: 158, // Hz: … flat out on the booster
  pitchCurve: 0.6, // < 1: the pitch rises fast at low speed and flattens near the top
  loadPitch: 0.04, // the note sits this much higher while the throttle is down
  whineRatio: 6, // a faint gear whine at this multiple of the motor note (an exact harmonic, so it never beats)
};

const clamp01 = (v) => (v > 0 ? (v < 1 ? v : 1) : 0); // NaN → 0
const num = (v) => (Number.isFinite(v) ? v : 0);

/**
 * Targets for the motor, wind and road layers.
 * speed: m/s (≥ 0). load: 0..1 (throttle, or the booster). grounded: tyres on the road.
 * Writes into `out` (reused every frame so nothing is allocated) and returns it.
 */
export function engineTargets(speed, load, grounded, out = {}) {
  const S = SOUND;
  const s = Math.max(0, num(speed));
  const l = clamp01(load);
  const x = clamp01(s / S.cruiseSpeed); // 0..1 through the normal speed range
  const over = clamp01((s - S.cruiseSpeed) / (S.boostSpeed - S.cruiseSpeed)); // 0..1 on the booster
  const w = clamp01(s / S.boostSpeed); // 0..1 across every speed, for wind

  out.pitch = (S.pitchIdle + (S.pitchCruise - S.pitchIdle) * Math.pow(x, S.pitchCurve) + (S.pitchBoost - S.pitchCruise) * over)
    * (1 + S.loadPitch * l);

  // almost silent standing still, as an electric car is; wakes up as it rolls or the pedal goes down
  const wake = Math.min(1, 0.3 + s / 6 + l);
  // the motor backs off a little at speed so the wind carries the sense of speed
  const ease = 1 - 0.3 * x - 0.15 * over;
  out.bodyGain = (0.055 + 0.1 * l) * ease * wake; // two detuned saws
  out.bodyCutoff = 300 + 600 * l + 450 * x + 250 * over; // Hz: brighter under load, mellow coasting
  out.subGain = 0.07 * (0.6 + 0.4 * l) * wake; // sine at the note: body on headphones and laptops
  out.octaveGain = 0.022 * l * (0.4 + 0.6 * x) * ease; // triangle an octave up: the growl when accelerating
  out.whineGain = 0.011 * (0.3 + 0.7 * l) * 4 * x * (1 - x); // gear whine: peaks mid-range, gone at the top

  out.windGain = 0.3 * Math.pow(w, 1.4) * (grounded ? 1 : 1.15);
  out.windCutoff = 350 + 2100 * w; // Hz: the rush gets brighter as it gets faster
  out.roadGain = grounded ? 0.09 * clamp01(s / 25) : 0; // tyre roar (low rumble)
  out.roadCutoff = 140 + 220 * x;
  return out;
}

/** Targets for the lift jets and the booster (each 0..1): a deep roar with a little hiss on top. */
export function thrusterTargets(jet, boost, out = {}) {
  const j = clamp01(jet);
  const b = clamp01(boost);
  const thrust = Math.max(j, b);
  out.roarGain = 0.5 * thrust;
  out.roarCutoff = 380 + 420 * j + 700 * b; // Hz: the booster roars brighter than the lift jets
  out.hissGain = 0.045 * thrust;
  return out;
}
