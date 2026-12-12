// The shapes of real dice, as plain numbers (no three.js, no DOM), so they can be tested:
// d4, d6, d8, d10, d12 and d20, each face with its number, its outward normal and the way its
// number reads ("up"). dice3d.js turns these into meshes and works out how a die has to land
// to show a given number. Opposite faces add up to sides + 1, like real dice (a d4 has none).
//
// A die with any other number of sides (d2, d3, d100…) borrows the nearest shape, with numbers
// that fit its range and the rolled value on the face that lands up (shapeFor / labelsFor).

const PHI = (1 + Math.sqrt(5)) / 2;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.sqrt(dot(a, a));
export const norm = (a) => mul(a, 1 / (len(a) || 1));

/** Every way of picking + or − for each of the given axes' values: [[1,1],[1,-1],…]. */
function signs(n) {
  const out = [];
  for (let m = 0; m < 1 << n; m += 1) out.push(Array.from({ length: n }, (_, i) => (m >> i) & 1 ? -1 : 1));
  return out;
}

/** The corners of a regular icosahedron and a dodecahedron (each one's corners point at the other's faces). */
const ICO = [];
for (const [a, b] of signs(2)) ICO.push([0, a, b * PHI], [a, b * PHI, 0], [b * PHI, 0, a]);
// the dodecahedron's corners are the middles of the icosahedron's faces (three corners 2 apart)
const DODECA = [];
for (let i = 0; i < 12; i += 1) for (let j = i + 1; j < 12; j += 1) for (let k = j + 1; k < 12; k += 1) {
  const near = (a, b) => Math.abs(len(sub(ICO[a], ICO[b])) - 2) < 1e-9;
  if (near(i, j) && near(j, k) && near(i, k)) DODECA.push(mul(add(add(ICO[i], ICO[j]), ICO[k]), 1 / 3));
}

/**
 * A convex solid's faces from its corners and the directions its faces point: each face is the
 * corners furthest along its normal, in order around it.
 */
function facesFromNormals(verts, normals) {
  return normals.map((n0) => {
    const n = norm(n0);
    const far = Math.max(...verts.map((v) => dot(v, n)));
    const on = verts.filter((v) => Math.abs(dot(v, n) - far) < 1e-6 * Math.max(1, far));
    return { n, poly: around(on, n) };
  });
}

/** Corners sorted anticlockwise when looking at the face from outside. */
function around(points, n) {
  const c = mul(points.reduce(add, [0, 0, 0]), 1 / points.length);
  const ref = norm(sub(points[0], c));
  const side = cross(n, ref);
  return points
    .map((p) => { const d = sub(p, c); return { p, a: Math.atan2(dot(d, side), dot(d, ref)) }; })
    .sort((x, y) => x.a - y.a)
    .map((x) => x.p);
}

/** A d10: a pentagonal trapezohedron (ten kites), the rings set so every kite is flat. */
function d10Faces() {
  const h = 1.05;
  const c = Math.cos(Math.PI / 5);
  const z = (h * (1 - c)) / (1 + c);
  const T = [0, 0, h];
  const B = [0, 0, -h];
  const U = Array.from({ length: 5 }, (_, k) => [Math.cos((2 * Math.PI * k) / 5), Math.sin((2 * Math.PI * k) / 5), z]);
  const L = Array.from({ length: 5 }, (_, k) => [Math.cos((2 * Math.PI * k) / 5 + Math.PI / 5), Math.sin((2 * Math.PI * k) / 5 + Math.PI / 5), -z]);
  const faces = [];
  for (let k = 0; k < 5; k += 1) {
    const up = [T, U[k], L[k], U[(k + 1) % 5]];
    const dn = [B, L[(k + 1) % 5], U[(k + 1) % 5], L[k]];
    for (const poly of [up, dn]) {
      const n = norm(cross(sub(poly[1], poly[0]), sub(poly[3], poly[0])));
      const c0 = centroid(poly);
      faces.push({ n: dot(n, c0) < 0 ? mul(n, -1) : n, poly: around(poly, dot(n, c0) < 0 ? mul(n, -1) : n), apex: poly[0] });
    }
  }
  return faces;
}

const centroid = (poly) => mul(poly.reduce(add, [0, 0, 0]), 1 / poly.length);

function build(sides) {
  let faces;
  if (sides === 4) {
    const v = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]];
    faces = facesFromNormals(v, v.map((x) => mul(x, -1)));
  } else if (sides === 6) {
    faces = facesFromNormals(signs(3), [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]);
  } else if (sides === 8) {
    faces = facesFromNormals([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], signs(3));
  } else if (sides === 10) {
    faces = d10Faces();
  } else if (sides === 12) {
    faces = facesFromNormals(DODECA, ICO);
  } else if (sides === 20) {
    faces = facesFromNormals(ICO, DODECA);
  } else throw new Error(`no d${sides} shape`);
  // every shape the same size: its furthest corner at radius 1
  const r = Math.max(...faces.flatMap((f) => f.poly.map(len)));
  const out = faces.map((f) => {
    const poly = f.poly.map((p) => mul(p, 1 / r));
    const c = centroid(poly);
    // which way the number reads: towards the kite's point on a d10, an edge's middle on a
    // square, else a corner
    const toward = f.apex ? mul(f.apex, 1 / r) : poly.length === 4 ? mul(add(poly[0], poly[1]), 0.5) : poly[0];
    let up = sub(toward, c);
    up = norm(sub(up, mul(f.n, dot(up, f.n))));
    return { n: f.n, poly, center: c, up, value: 0 };
  });
  number(out, sides);
  return out;
}

/** Numbers 1…sides, opposite faces adding up to sides + 1 where a face has an opposite. */
function number(faces, sides) {
  let low = 1;
  let high = sides;
  for (const f of faces) {
    if (f.value) continue;
    const opp = faces.find((g) => !g.value && g !== f && dot(g.n, f.n) < -0.999);
    if (opp) { f.value = low; opp.value = high; low += 1; high -= 1; } else { f.value = low; low += 1; }
  }
}

const cache = new Map();
export const SHAPES = [4, 6, 8, 10, 12, 20];

/** The faces of a d4/d6/d8/d10/d12/d20: [{ n, poly, center, up, value }] (corners at radius 1). */
export function dieFaces(sides) {
  if (!cache.has(sides)) cache.set(sides, build(sides));
  return cache.get(sides);
}

/** Which shape shows a die of this many sides: itself if it's a real die, else the nearest. */
export function shapeFor(sides) {
  if (SHAPES.includes(sides)) return sides;
  if (sides <= 3) return 6;
  return SHAPES.find((s) => s >= sides) || 20;
}

/**
 * The number on each face of the shape (in dieFaces order), for a die of `sides` that rolled
 * `value`. A real die has its own numbers; a borrowed shape (d3, d100…) gets numbers spread over
 * its range, with `value` on the face that lands up (the one with the lowest index showing it).
 * @returns {{ shape: number, labels: number[], face: number }} face: the index that shows value
 */
export function labelsFor(sides, value) {
  const shape = shapeFor(sides);
  const faces = dieFaces(shape);
  if (shape === sides) return { shape, labels: faces.map((f) => f.value), face: faces.findIndex((f) => f.value === value) };
  const labels = faces.map((_, i) => (sides <= 3 ? (i % sides) + 1 : Math.max(1, Math.round(((i + 1) * sides) / faces.length))));
  let face = labels.indexOf(value);
  if (face < 0) { face = 0; labels[0] = value; }
  return { shape, labels, face };
}

/**
 * How a die has to sit so one face looks along `view` (towards the camera) with its number
 * upright (its `up` along `upWorld`), turned a little by `twist` radians so dice don't all land
 * the same way. Returns a quaternion [x, y, z, w].
 */
export function landing(face, view = [0, 0, 1], upWorld = [0, 1, 0], twist = 0) {
  const V = norm(view);
  let W = sub(upWorld, mul(V, dot(upWorld, V)));
  W = norm(W);
  // turn the world's "up" about the view a little
  const s = Math.sin(twist);
  const c = Math.cos(twist);
  const X = cross(W, V);
  W = norm(add(mul(W, c), mul(X, s)));
  const n = face.n;
  const u = face.up;
  const lx = cross(u, n); // local frame: (lx, u, n) → world frame: (cross(W, V), W, V)
  const wx = cross(W, V);
  // R = Σ world_i ⊗ local_i
  const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const [w, l] of [[wx, lx], [W, u], [V, n]]) for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) m[i][j] += w[i] * l[j];
  return quatFromMatrix(m);
}

/** A rotation matrix (rows) as a unit quaternion [x, y, z, w]. */
export function quatFromMatrix(m) {
  const tr = m[0][0] + m[1][1] + m[2][2];
  let q;
  if (tr > 0) {
    const S = Math.sqrt(tr + 1) * 2;
    q = [(m[2][1] - m[1][2]) / S, (m[0][2] - m[2][0]) / S, (m[1][0] - m[0][1]) / S, 0.25 * S];
  } else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) {
    const S = Math.sqrt(1 + m[0][0] - m[1][1] - m[2][2]) * 2;
    q = [0.25 * S, (m[0][1] + m[1][0]) / S, (m[0][2] + m[2][0]) / S, (m[2][1] - m[1][2]) / S];
  } else if (m[1][1] > m[2][2]) {
    const S = Math.sqrt(1 + m[1][1] - m[0][0] - m[2][2]) * 2;
    q = [(m[0][1] + m[1][0]) / S, 0.25 * S, (m[1][2] + m[2][1]) / S, (m[0][2] - m[2][0]) / S];
  } else {
    const S = Math.sqrt(1 + m[2][2] - m[0][0] - m[1][1]) * 2;
    q = [(m[0][2] + m[2][0]) / S, (m[1][2] + m[2][1]) / S, 0.25 * S, (m[1][0] - m[0][1]) / S];
  }
  const l = Math.hypot(...q);
  return q.map((x) => x / l);
}

/** Turn a vector by a quaternion [x, y, z, w]. */
export function rotate(q, v) {
  const [x, y, z, w] = q;
  const u = [x, y, z];
  const t = mul(cross(u, v), 2);
  return add(add(v, mul(t, w)), cross(u, t));
}
