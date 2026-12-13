import test from 'node:test';
import assert from 'node:assert/strict';
import { engineTargets, thrusterTargets, SOUND } from '../src/engine-sound.js';
import { TUNING } from '../src/tuning.js';

const at = (speed, load = 1, grounded = true) => engineTargets(speed, load, grounded, {});
const speeds = Array.from({ length: 121 }, (_, i) => i); // 0..120 m/s

test('the sound speeds match the car (cruise and booster top speeds from tuning.js)', () => {
  assert.equal(SOUND.cruiseSpeed, TUNING.topSpeed);
  assert.equal(SOUND.boostSpeed, TUNING.boostTopSpeed);
});

test('motor pitch rises with speed, and is never a high whine, even flat out on the booster', () => {
  for (const load of [0, 0.5, 1]) {
    let prev = -1;
    for (const s of speeds) {
      const { pitch } = at(s, load);
      assert.ok(pitch >= prev, `pitch fell at ${s} m/s`);
      prev = pitch;
    }
  }
  assert.ok(at(0, 0).pitch >= 40, 'idle note is a low hum, not silence');
  assert.ok(at(TUNING.topSpeed).pitch < 140, `cruise top speed note ${at(TUNING.topSpeed).pitch} Hz`);
  assert.ok(at(200).pitch < 170, 'pitch is capped past the booster top speed');
});

test('pitch climbs quickly off the line, then flattens near the top (not a straight line)', () => {
  const p0 = at(0).pitch, pMid = at(25).pitch, pTop = at(50).pitch;
  assert.ok(pMid - p0 > pTop - pMid, 'the first half of the speed range covers more pitch than the second');
});

test('the filtered motor never gets bright enough to buzz', () => {
  for (const s of speeds) for (const load of [0, 1]) assert.ok(at(s, load).bodyCutoff <= 1600, `${s} m/s`);
});

test('throttle makes the motor louder and brighter; coasting is mellow', () => {
  for (const s of [5, 25, 50, 90]) {
    const on = at(s, 1), off = at(s, 0);
    assert.ok(on.bodyGain > off.bodyGain);
    assert.ok(on.bodyCutoff > off.bodyCutoff);
    assert.ok(on.octaveGain > off.octaveGain);
    assert.equal(off.octaveGain, 0);
  }
});

test('the motor backs off at speed while the wind takes over', () => {
  assert.ok(at(50).bodyGain < at(20).bodyGain, 'motor quieter at top speed than mid-range');
  let prev = -1;
  for (const s of speeds) {
    assert.ok(at(s).windGain >= prev, `wind fell at ${s} m/s`);
    prev = at(s).windGain;
  }
  assert.equal(at(0).windGain, 0);
  assert.ok(at(105).windGain > at(50).windGain * 2, 'the booster is a real rush of air');
});

test('the gear whine is quiet, peaks mid-range and is gone at a standstill and at top speed', () => {
  assert.equal(at(0).whineGain, 0);
  assert.equal(at(50).whineGain, 0);
  assert.ok(at(25).whineGain > at(10).whineGain);
  for (const s of speeds) assert.ok(at(s).whineGain <= 0.012);
  assert.ok(Number.isInteger(SOUND.whineRatio), 'an exact harmonic, so it cannot beat against the motor');
});

test('nearly silent standing still with no throttle, as an electric car is', () => {
  const still = at(0, 0);
  const rolling = at(15, 0);
  assert.ok(still.bodyGain < rolling.bodyGain * 0.5);
  assert.equal(still.roadGain, 0);
});

test('tyre roar only on the road', () => {
  assert.ok(at(30, 1, true).roadGain > 0);
  assert.equal(at(30, 1, false).roadGain, 0);
});

test('bad input gives silence-safe numbers, never NaN', () => {
  for (const args of [[NaN, NaN, true], [-20, -1, false], [Infinity, 5, true], [undefined, undefined, undefined]]) {
    const t = engineTargets(...args, {});
    for (const [k, v] of Object.entries(t)) assert.ok(Number.isFinite(v), `${k} = ${v} for ${args}`);
  }
  const j = thrusterTargets(NaN, undefined, {});
  for (const [k, v] of Object.entries(j)) assert.ok(Number.isFinite(v), k);
});

test('the out object is reused, so the frame loop allocates nothing', () => {
  const out = {};
  assert.equal(engineTargets(10, 1, true, out), out);
  assert.equal(thrusterTargets(1, 0, out), out);
});

test('thrusters: silent when off, roar scales with thrust, the booster is brighter than the jets', () => {
  const off = thrusterTargets(0, 0, {});
  assert.equal(off.roarGain, 0);
  assert.equal(off.hissGain, 0);
  assert.ok(thrusterTargets(1, 0, {}).roarGain > thrusterTargets(0.3, 0, {}).roarGain);
  assert.ok(thrusterTargets(0, 1, {}).roarCutoff > thrusterTargets(1, 0, {}).roarCutoff);
  assert.ok(thrusterTargets(1, 1, {}).roarCutoff <= 1600);
});
