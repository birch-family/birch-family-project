import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dieFaces, SHAPES, shapeFor, labelsFor, landing, rotate } from '../src/dicegeo.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const close = (a, b, eps = 1e-6) => a.every((x, i) => Math.abs(x - b[i]) < eps);

test('every die has one face per side, numbered 1…N once each', () => {
  for (const n of SHAPES) {
    const faces = dieFaces(n);
    assert.equal(faces.length, n, `d${n}`);
    assert.deepEqual(faces.map((f) => f.value).sort((a, b) => a - b), Array.from({ length: n }, (_, i) => i + 1), `d${n} numbers`);
  }
});

test('faces are flat, point outward, and opposite faces add up to N + 1', () => {
  for (const n of SHAPES) {
    for (const f of dieFaces(n)) {
      assert.ok(dot(f.n, f.center) > 0, `d${n} face ${f.value} points out`);
      const d = dot(f.poly[0], f.n);
      for (const p of f.poly) assert.ok(Math.abs(dot(p, f.n) - d) < 1e-9, `d${n} face ${f.value} is flat`);
      assert.ok(Math.abs(dot(f.up, f.n)) < 1e-9, 'up lies in the face');
      const opp = dieFaces(n).find((g) => dot(g.n, f.n) < -0.999);
      if (n !== 4) assert.equal(f.value + opp.value, n + 1, `d${n}: ${f.value} is opposite ${opp.value}`);
    }
  }
});

test('the right polygons: triangles, squares, kites and pentagons', () => {
  const sizes = { 4: 3, 6: 4, 8: 3, 10: 4, 12: 5, 20: 3 };
  for (const n of SHAPES) for (const f of dieFaces(n)) assert.equal(f.poly.length, sizes[n], `d${n}`);
});

test('a die lands with the rolled face towards the camera and its number upright', () => {
  for (const n of SHAPES) {
    for (const f of dieFaces(n)) {
      for (const twist of [0, 0.3, -0.25]) {
        const q = landing(f, [0, 0.6, 0.8], [0, 1, 0], twist);
        const nn = rotate(q, f.n);
        assert.ok(close(nn, [0, 0.6, 0.8], 1e-6), `d${n} face ${f.value} faces the camera`);
        const up = rotate(q, f.up);
        assert.ok(up[1] > 0.5, `d${n} face ${f.value} reads upright (twist ${twist})`);
      }
    }
  }
});

test('odd dice borrow the nearest shape and still show what was rolled', () => {
  assert.equal(shapeFor(20), 20);
  assert.equal(shapeFor(3), 6);
  assert.equal(shapeFor(2), 6);
  assert.equal(shapeFor(100), 20);
  for (const [sides, value] of [[3, 2], [2, 1], [100, 73], [100, 100], [20, 17], [7, 7]]) {
    const { shape, labels, face } = labelsFor(sides, value);
    assert.equal(labels.length, shape);
    assert.equal(labels[face], value, `d${sides} shows ${value}`);
    assert.ok(labels.every((x) => x >= 1 && x <= sides), `d${sides} labels stay in range`);
  }
});
