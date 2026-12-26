import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLANETS } from '../src/sim.js';
import { INSTRUMENTS, SpaceMusic, TUNES, midi } from '../src/tunes.js';
import { SFX } from '../src/sfx.js';

const written = TUNES.filter((t) => t.melody);
const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], dorian: [0, 2, 3, 5, 7, 9, 10] };

test('a tune for every planet, three of them written for this game', () => {
  assert.equal(TUNES.length, PLANETS.length);
  assert.equal(written.length, 3);
  assert.equal(midi('C4'), 60);
  assert.equal(midi('Bb3'), 58);
});

test('every tune is 16 full bars, and its melody fits the bars and the key', () => {
  for (const t of written) {
    for (const part of [t.chords, t.bass, t.melody, t.progression]) assert.equal(part.length, 16, t.name);
    t.melody.forEach((bar, b) => {
      let free = 0;
      for (const [step, note, len] of bar) {
        assert.ok(step >= free && step + len <= 16, `${t.name} bar ${b + 1}`);
        free = step + len;
        // a note from the key, from the chord playing under it, or a quick one passing between two
        const inKey = SCALES[t.scale].includes((((note - t.root) % 12) + 12) % 12);
        const inChord = t.chords[b].some((n) => (n - note) % 12 === 0) || (t.bass[b] - note) % 12 === 0;
        assert.ok(inKey || inChord || len <= 2, `${t.name} bar ${b + 1}: ${note}`);
      }
    });
    t.chords.forEach((c, b) => assert.ok([...c, t.bass[b]].every((n) => Number.isFinite(n))));
  }
});

test('every part a tune plays has an instrument, at every intensity, and hotter is busier', () => {
  const ctx = { sampleRate: 8000, createGain: () => ({ gain: {}, connect() {} }) };
  for (const spec of written) {
    const m = new SpaceMusic(ctx, null, spec);
    const counts = [];
    const used = new Set();
    m.play = (kind, note, when, gain) => {
      used.add(kind);
      counts[m.intensity] = (counts[m.intensity] || 0) + 1;
      assert.ok(Number.isFinite(note) && Number.isFinite(when) && gain > 0 && gain < 1);
    };
    for (m.intensity = 0; m.intensity < 4; m.intensity++) for (let i = 0; i < 512; i++) m.tick(i, i * 0.1);
    for (const kind of used) assert.ok(INSTRUMENTS[kind], kind);
    assert.deepEqual([...counts].sort((a, b) => a - b), counts);
  }
});

test('instruments and sound effects make clean sound: not silent, not clipping, no clicks at the end', () => {
  const sr = 16000;
  const made = [
    ...Object.entries(INSTRUMENTS).map(([name, make]) => [name, make(sr, 440, 0.4)]),
    ...Object.entries(SFX).map(([name, make]) => [name, make(sr, 0)]),
  ];
  for (const [name, data] of made) {
    let peak = 0;
    for (const v of data) { assert.ok(Number.isFinite(v), name); peak = Math.max(peak, Math.abs(v)); }
    assert.ok(peak > 0.05 && peak < 1.6, `${name} peaks at ${peak}`);
    assert.ok(Math.abs(data[data.length - 1]) < 0.05, `${name} ends at ${data[data.length - 1]}`);
  }
});
