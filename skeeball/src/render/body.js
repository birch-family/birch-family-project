// Smooth body parts for the bowler. A Tube is a skin stretched over rings that can be moved every
// frame, so an elbow or a back bends like cloth instead of two solid shapes sliding past each other.
// A Bag bakes parts that never bend (head, hands, shoes) into one coloured mesh.

import * as THREE from '../../../pinball/vendor/three.module.min.js';
import { clamp, smoothstep } from '../../../pinball/src/engine/geometry.js';

const X = new THREE.Vector3(1, 0, 0);

/** `rings` around a path, `segs` points each. Everything is allocated here, nothing per frame. */
export class Tube {
  constructor(rings, segs, { round = 2 } = {}) {
    this.rings = rings;
    this.segs = segs;
    const n = rings * (segs + 1);
    this.pos = new Float32Array(n * 3);
    this.nor = new Float32Array(n * 3);
    this.mid = new Float32Array(rings * 3);
    this.cos = new Float32Array(segs + 1);
    this.sin = new Float32Array(segs + 1);
    const box = (v) => Math.sign(v) * Math.pow(Math.abs(v), 2 / round); // round > 2 squares the section off
    const uv = new Float32Array(n * 2), idx = [];
    for (let j = 0; j <= segs; j += 1) {
      const a = (j % segs) * ((Math.PI * 2) / segs);
      this.cos[j] = box(Math.cos(a));
      this.sin[j] = box(Math.sin(a));
      for (let i = 0; i < rings; i += 1) {
        const k = i * (segs + 1) + j;
        uv[k * 2] = j / segs;
        uv[k * 2 + 1] = i / (rings - 1);
        if (i < rings - 1 && j < segs) idx.push(k, k + 1, k + segs + 1, k + 1, k + segs + 2, k + segs + 1);
      }
    }
    const g = (this.geo = new THREE.BufferGeometry());
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aNor = new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos);
    g.setAttribute('normal', this.aNor);
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
  }

  /** Place ring i: centre c, half-widths ra along A and rb along B. Going up the path, A × B points along it. */
  ring(i, c, A, B, ra, rb) {
    const { pos, cos, sin, segs } = this;
    let k = i * (segs + 1) * 3;
    this.mid[i * 3] = c.x; this.mid[i * 3 + 1] = c.y; this.mid[i * 3 + 2] = c.z;
    for (let j = 0; j <= segs; j += 1, k += 3) {
      const a = cos[j] * ra, b = sin[j] * rb;
      pos[k] = c.x + A.x * a + B.x * b;
      pos[k + 1] = c.y + A.y * a + B.y * b;
      pos[k + 2] = c.z + A.z * a + B.z * b;
    }
  }

  /** Work out the surface directions once all rings are placed. */
  finish() {
    const { pos, nor, mid, rings, segs } = this;
    const row = (segs + 1) * 3;
    for (let i = 0; i < rings; i += 1) {
      const up = i < rings - 1 ? row : 0, dn = i > 0 ? row : 0;
      for (let j = 0; j <= segs; j += 1) {
        const k = i * row + j * 3;
        const r = j < segs ? k + 3 : i * row + 3, l = j > 0 ? k - 3 : i * row + (segs - 1) * 3;
        const ax = pos[r] - pos[l], ay = pos[r + 1] - pos[l + 1], az = pos[r + 2] - pos[l + 2];
        const bx = pos[k + up] - pos[k - dn], by = pos[k + up + 1] - pos[k - dn + 1], bz = pos[k + up + 2] - pos[k - dn + 2];
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        let d = Math.hypot(nx, ny, nz);
        if (d < 1e-4) { // an end drawn in to a point faces straight out along the path
          const o = i ? (i - 1) * 3 : 3;
          nx = mid[i * 3] - mid[o]; ny = mid[i * 3 + 1] - mid[o + 1]; nz = mid[i * 3 + 2] - mid[o + 2];
          d = Math.hypot(nx, ny, nz) || 1;
        }
        nor[k] = nx / d; nor[k + 1] = ny / d; nor[k + 2] = nz / d;
      }
    }
    this.aPos.needsUpdate = this.aNor.needsUpdate = true;
    return this;
  }
}

const D0 = new THREE.Vector3(), D1 = new THREE.Vector3(), Q0 = new THREE.Vector3(), Q2 = new THREE.Vector3();
/** Point and direction `s` mm along the line P[0], P[1]… with corner k rounded off over R[k] mm either side. */
function along(P, R, s, at, dir) {
  let start = 0;
  for (let k = 0; ; k += 1) {
    D0.subVectors(P[k + 1], P[k]);
    const len = D0.length();
    D0.divideScalar(len || 1);
    const last = k === P.length - 2;
    if (!last && s > start + len - R[k + 1]) {
      if (s < start + len + R[k + 1]) {
        const r = R[k + 1], u = (s - (start + len - r)) / (2 * r), c = P[k + 1];
        D1.subVectors(P[k + 2], c).normalize();
        Q0.copy(c).addScaledVector(D0, -r);
        Q2.copy(c).addScaledVector(D1, r);
        at.set(0, 0, 0).addScaledVector(Q0, (1 - u) * (1 - u)).addScaledVector(c, 2 * u * (1 - u)).addScaledVector(Q2, u * u);
        dir.copy(D0).multiplyScalar(1 - u).addScaledVector(D1, u).normalize();
        return;
      }
      start += len;
      continue;
    }
    at.copy(P[k]).addScaledVector(D0, s - start);
    dir.copy(D0);
    return;
  }
}

const AT = new THREE.Vector3(), DIR = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3();
/** Skin a limb: `shape` is a list of [mm along, half-width, half-depth]. `side` is a direction to start the rings from. */
export function skinLimb(tube, P, R, shape, side) {
  A.copy(side);
  for (let i = 0; i < shape.length; i += 1) {
    const s = shape[i];
    along(P, R, s[0], AT, DIR);
    A.addScaledVector(DIR, -A.dot(DIR)).normalize(); // carried along from ring to ring, so it never twists
    tube.ring(i, AT, A, B.crossVectors(DIR, A), s[1], s[2] ?? s[1]);
  }
  tube.finish();
}

/** A tube that never moves again. rings: [x, y, z, half-width, half-depth] along the way. */
export function fixedTube(rings, segs = 12, round = 2, side = X) {
  const t = new Tube(rings.length, segs, { round });
  const at = rings.map((r) => new THREE.Vector3(r[0], r[1], r[2]));
  const a = side.clone(), b = new THREE.Vector3(), d = new THREE.Vector3();
  rings.forEach((r, i) => {
    d.subVectors(at[Math.min(i + 1, at.length - 1)], at[Math.max(i - 1, 0)]).normalize();
    a.addScaledVector(d, -a.dot(d)).normalize();
    t.ring(i, at[i], a, b.crossVectors(d, a), r[3], r[4] ?? r[3]);
  });
  return t.finish().geo;
}

/** Collects geometry and paints each piece, then makes a single mesh of the lot. */
export class Bag {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.idx = []; this.c = new THREE.Color(); }

  /** color: a hex, or (x, y, z, colour) => void to paint point by point. */
  add(geo, color, { at = [0, 0, 0], turn = [0, 0, 0], scale = [1, 1, 1] } = {}) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...scale));
    const nm = new THREE.Matrix3().getNormalMatrix(m), v = new THREE.Vector3();
    const p = geo.attributes.position, n = geo.attributes.normal, base = this.pos.length / 3;
    for (let i = 0; i < p.count; i += 1) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      this.pos.push(v.x, v.y, v.z);
      if (typeof color === 'function') color(v.x, v.y, v.z, this.c); else this.c.set(color);
      this.col.push(this.c.r, this.c.g, this.c.b);
      v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize();
      this.nor.push(v.x, v.y, v.z);
    }
    for (let i = 0; i < geo.index.count; i += 1) this.idx.push(base + geo.index.getX(i));
    geo.dispose();
    return this;
  }

  mesh(material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    return new THREE.Mesh(g, material);
  }
}

// ---------------------------------------------------------------- head
// Heads are drawn at one size and scaled per character: big, round and boyish, with large eyes.
const HX = 98, HY = 104, HZ = 98;
const bell = (v, w) => Math.exp(-(v * v) / (w * w));
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UPV = V(0, 1, 0);
const shade = (hex, k) => new THREE.Color(hex).multiplyScalar(k);

/** The shape of the head: a unit direction (face toward -z) → a point on the skin, in mm. */
export function skull(x, y, z, out) {
  const ax = Math.abs(x), front = clamp(-z * 1.6, 0, 1), low = smoothstep((-y - 0.05) / 0.95);
  out.x = HX * x * (1 - 0.24 * low);
  out.y = HY * y * (1 - 0.05 * low);
  out.z = HZ * z * (z > 0 ? 1.04 - 0.4 * smoothstep(-y / 0.8) : 1);
  out.z -= front * (9 * bell(y + 0.82, 0.22) * bell(x, 0.35) + 6 * bell(ax - 0.5, 0.24) * bell(y + 0.32, 0.22));
  out.z += front * 7 * bell(ax - 0.38, 0.2) * bell(y - 0.03, 0.18); // eye sockets
  return out;
}
/** Reshape a sphere with fn(x, y, z, out), seam hidden at the back. */
function sculpt(fn, w = 44, h = 34, theta = Math.PI) {
  const g = new THREE.SphereGeometry(1, w, h, 0, Math.PI * 2, 0, theta).rotateY(Math.PI / 2);
  const p = g.attributes.position, v = V(0, 0, 0);
  for (let i = 0; i < p.count; i += 1) { fn(p.getX(i), p.getY(i), p.getZ(i), v); p.setXYZ(i, v.x, v.y, v.z); }
  g.computeVertexNormals();
  return g;
}
/** How far forward the face is at (x, y) mm. */
function faceZ(x, y) {
  const o = {};
  let u = x / HX, v = y / HY;
  for (let i = 0; i < 14; i += 1) {
    skull(u, v, -Math.sqrt(Math.max(0, 1 - u * u - v * v)), o);
    u += (x - o.x) / HX;
    v += (y - o.y) / HY;
  }
  return o.z;
}
/** Compass direction round the head: az 0 is the face, 90 his right, 180 the back; el 90 is the crown. */
const toward = (az, el) => {
  const a = az * Math.PI / 180, e = el * Math.PI / 180;
  return V(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
};

/** One clump of hair: lies along the skull from one direction to another, lifting off into a point. */
function lock(bag, color, from, to, w, { lift = 0.1, tip = [0, 0, 0], thick = 0.5, base = 0.7 } = {}) {
  const a = toward(...from), b = toward(...to), d = V(0, 0, 0), o = {}, N = 9, pts = [];
  for (let i = 0; i <= N; i += 1) {
    const u = i / N;
    d.copy(a).lerp(b, u).normalize();
    skull(d.x, d.y, d.z, o);
    const k = 1.0 + lift * Math.sin(Math.PI * 0.62 * u), t = u * u;
    const r = i === N ? 0 : w * (base + (1 - base) * Math.sin(Math.PI * Math.min(0.5, u * 1.6))) * Math.pow(1 - u, 0.55);
    pts.push([o.x * k + tip[0] * t, o.y * k + tip[1] * t, o.z * k + tip[2] * t, r, r * thick]);
  }
  const path = V(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]);
  bag.add(fixedTube(pts, 10, 2, path.cross(a).normalize()), color);
}

/** The scalp: hair-coloured skull above the hairline, tucked under the skin below it. */
function scalp(bag, color, { k = 1.05, front = 0.02, nape = 0.5 } = {}) {
  bag.add(sculpt((x, y, z, o) => {
    const line = smoothstep((y * 1.15 + z * 0.95 + front) / 0.2) * smoothstep((y + nape) / 0.16);
    skull(x, y, z, o);
    const s = 0.93 + (k - 0.93) * line;
    o.x *= s; o.y *= s; o.z *= s;
  }), color);
}

const HAIR = {
  short(bag, c) { scalp(bag, c, { k: 1.04 }); },
  hooded(bag, c, r, who) {
    scalp(bag, shade(c, 0.8), { k: 1.03 });
    // a messy fringe, all that shows with the hood up
    for (const [a0, a1, e1, w] of [[-46, -52, 16, 22], [-38, -40, 24, 26], [-26, -12, 27, 27], [-10, 14, 30, 27], [6, 38, 25, 27], [28, 52, 16, 22]]) {
      lock(bag, shade(c, 0.9 + r() * 0.3), [a0, 60], [a1, e1], w, { lift: 0.19, tip: [a1 * 0.1, -4, -11] });
    }
    // the hood: a soft shell from the rim round his face to a slouchy point behind
    bag.add(fixedTube([
      [0, 3, -70, 100, 109], [0, 4, -58, 110, 118], [0, 5, -40, 116, 123], [0, 7, 2, 119, 126], [0, 9, 44, 115, 124],
      [0, 13, 84, 97, 110], [0, 26, 116, 70, 80], [0, 42, 143, 42, 48], [0, 54, 163, 20, 23], [0, 60, 174, 0, 0],
    ], 40, 2.15), who.main);
    const rim = [];
    for (let i = 0; i <= 40; i += 1) { const a = (i / 40) * Math.PI * 2; rim.push([Math.sin(a) * 98, 3 + Math.cos(a) * 107, -66, 15, 12]); }
    bag.add(fixedTube(rim, 12, 2, new THREE.Vector3(0, 0, 1)), shade(who.main, 0.9));
    // the seam over the top
    const seam = [];
    for (const [y, z] of [[117, -60], [128, -40], [133.5, 2], [133.5, 44], [123.5, 84], [107, 116], [91, 143], [78, 163], [61, 175], [33, 165], [-4, 146], [-52, 119], [-97, 85]]) seam.push([0, y, z, 3.4]);
    bag.add(fixedTube(seam, 6), shade(who.main, 0.66));
  },
  spikes(bag, c, r) {
    scalp(bag, shade(c, 0.78), { front: -0.04, nape: 0.42 });
    // big points sweeping up and back, tallest along the middle
    const row = (list, len, w) => list.forEach(([az, el]) => {
      const d = toward(az, el), k = len * (0.86 + r() * 0.28);
      lock(bag, shade(c, 0.86 + r() * 0.26), [az, el - 6], [az + (r() - 0.5) * 12, el + 10], w, { lift: 0.16, base: 1, thick: 0.72, tip: [d.x * k * 0.8, Math.max(0, d.y) * k * 0.7 + k * 0.4, d.z * k * 0.5 + k * 0.75] });
    });
    row([[180, 74], [180, 50]], 74, 40);
    row([[-26, 62], [26, 62], [-90, 72], [90, 72], [-140, 58], [140, 58]], 74, 38);
    row([[-62, 46], [62, 46], [-104, 42], [104, 42], [-150, 32], [150, 32], [180, 24]], 62, 34);
    row([[-86, 20], [86, 20], [-116, 14], [116, 14], [-146, 6], [146, 6], [180, 0]], 44, 28);
    row([[-108, -8], [108, -8], [-138, -14], [138, -14], [-165, -14], [165, -14]], 28, 22);
    for (const [a0, a1, e] of [[-30, -44, 26], [-10, -20, 22], [14, 8, 25], [36, 44, 25]]) lock(bag, shade(c, 1.04), [a0 * 0.6, 74], [a1, e], 25, { lift: 0.3, tip: [a1 * 0.4, 6, -24] });
  },
  ponytail(bag, c, r) {
    scalp(bag, c, { k: 1.055, front: 0.0, nape: 0.4 });
    // combed up tight to the tie at the back of the crown
    for (let i = 0; i < 20; i += 1) {
      const az = 46 + (268 * i) / 19;
      lock(bag, shade(c, 0.84 + r() * 0.34), [az, Math.abs(az - 180) > 110 ? 28 : -14 + Math.abs(az - 180) * 0.12], [180, 66], 17, { lift: 0.075, base: 0.5, thick: 0.34 });
    }
    // loose strands framing the face
    for (const s of [-1, 1]) {
      lock(bag, c, [s * 46, 44], [s * 74, -30], 17, { lift: 0.13, tip: [s * 12, -22, -10] });
      lock(bag, shade(c, 1.15), [s * 34, 50], [s * 62, 2], 13, { lift: 0.15, tip: [s * 10, -8, -8] });
    }
    lock(bag, c, [-6, 66], [-30, 31], 19, { lift: 0.2, tip: [-8, 2, -10] });
    lock(bag, shade(c, 1.12), [8, 66], [20, 34], 17, { lift: 0.2, tip: [8, 2, -10] });
  },
  swoop(bag, c, r) {
    scalp(bag, shade(c, 1.1), { nape: 0.4 });
    for (const [n, e0, e1, w, lift] of [[10, 28, -16, 27, 0.09], [9, 62, 12, 32, 0.13]]) {
      for (let i = 0; i < n; i += 1) {
        const az = 72 + (216 * i) / (n - 1), d = toward(az, 0);
        lock(bag, shade(c, 1.05 + r() * 0.75), [az - 14, e0], [az + 4, e1 + (r() - 0.5) * 8], w, { lift, tip: [d.x * 9, 0, d.z * 9] });
      }
    }
    // the big fringe, swept across from a side parting
    for (const [a0, e0, a1, e1, w, l] of [[-46, 56, -78, 4, 24, 0.14], [-40, 62, -30, 33, 25, 0.22], [-36, 68, 6, 33, 31, 0.3], [-30, 74, 40, 32, 35, 0.34], [-20, 82, 70, 26, 36, 0.32], [40, 86, 98, 24, 34, 0.24]]) {
      lock(bag, shade(c, 1.2 + r() * 0.7), [a0, e0], [a1, e1], w, { lift: l, tip: [a1 > 0 ? 24 : -8, -3, -10] });
    }
    lock(bag, shade(c, 1.4), [170, 80], [200, 62], 15, { lift: 0.3, tip: [-6, 40, 26] });
  },
};

/** A band round the head at direction-height y, tipped by `tilt`. */
function headband(bag, color, y, tilt, k, high, thick) {
  const o = {}, pts = [];
  for (let i = 0; i <= 44; i += 1) {
    const a = (i / 44) * Math.PI * 2, yy = y + tilt * Math.cos(a), c = Math.sqrt(1 - yy * yy);
    skull(Math.sin(a) * c, yy, -Math.cos(a) * c, o);
    pts.push([o.x * k, o.y * k, o.z * k, high, thick]);
  }
  bag.add(fixedTube(pts, 10, 3.2, UPV), color);
}

/** Everything on the shoulders. `who` is an entry from characters.js. Returns { bag, lids }: lids is what a blink shows. */
export function buildHead(who) {
  const bag = new Bag(), lids = new Bag();
  const skin = new THREE.Color(who.skin), warm = new THREE.Color(who.skin).lerp(new THREE.Color('#d9483b'), 0.42), beard = shade(who.hair, 1.1);
  const lip = new THREE.Color(who.skin).lerp(new THREE.Color('#a03038'), 0.5), mark = new THREE.Color(who.marks || 0);
  const sphere = (a = 18, b = 14) => new THREE.SphereGeometry(1, a, b);
  let seed = 7;
  const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  bag.add(sculpt(skull, who.marks ? 96 : 48, who.marks ? 72 : 36), (x, y, z, out) => {
    const ax = Math.abs(x), f = smoothstep((-z - 5) / 40);
    out.copy(skin).lerp(warm, 0.42 * f * bell(ax - 58, 20) * bell(y + 30, 20));
    if (who.stubble) out.lerp(beard, who.stubble * smoothstep((-z + 25) / 45) * smoothstep((-y - 36) / 20) * (1 - 0.8 * bell(x, 24) * bell(y + 56, 9)));
    // war-paint zigzags on the cheeks
    if (who.marks && f > 0.5 && ax > 40 && ax < 76 && Math.abs(y + 34 - ((ax - 40) % 18 < 9 ? 1 : -1) * (((ax - 40) % 9) - 4.5) * 1.5) < 5.5) out.copy(mark);
  });
  HAIR[who.style](bag, who.hair, r, who);

  const tilt = who.brow;
  for (const s of [-1, 1]) {
    // ears, unless they are under a hood
    bag.add(sphere(), who.skin, { at: [s * 97, -10, 8], turn: [0.1, s * 0.5, 0], scale: [9, 25, 18] });
    bag.add(new THREE.TorusGeometry(18, 4.4, 8, 20, Math.PI * 1.45), warm, { at: [s * 103, -8, 8], turn: [0, Math.PI / 2 + s * 0.5, 0.2], scale: [0.78, 1.18, 1] });
    // eyes: large and bright, looking very slightly in
    const ex = s * 38, ey = 1, ez = faceZ(ex, ey) + 5;
    const face = -s * 0.3; // turned out a little with the curve of the face
    const put = (x, y, z) => { const v = V(x, y, z).applyAxisAngle(UPV, face); return [ex + v.x, ey + v.y, ez + v.z]; };
    bag.add(sphere(22, 16), 0xfbf7f0, { at: [ex, ey, ez], turn: [0, face, 0], scale: [21, 24.5, 12] });
    const iris = new THREE.Color(who.iris);
    bag.add(sphere(22, 14), (x, y, z, out) => out.copy(iris).multiplyScalar(1.25 - 0.5 * smoothstep((y - ey + 6) / 18)), { at: put(-s * 2, 0, -9.2), turn: [0, face, 0], scale: [13.6, 15.2, 5] });
    bag.add(sphere(16, 12), 0x0d0708, { at: put(-s * 2, 0, -12.4), turn: [0, face, 0], scale: [7.4, 8.6, 3] });
    bag.add(sphere(10, 8), 0xffffff, { at: put(-s * 2 + 4.6, 6.4, -14.2), scale: [3.4, 3.9, 1.6] });
    bag.add(sphere(8, 6), 0xffffff, { at: put(-s * 2 - 4, -5.6, -13.8), scale: [1.7, 1.9, 1.2] });
    // dark line along the top lid, flicked out at the corner for lashes
    const lash = [];
    for (let i = 0; i <= 10; i += 1) {
      const u = i / 10, a = Math.PI * (0.08 + 0.84 * u), out = who.lashes && u > 0.7 ? (u - 0.7) * 30 : 0;
      lash.push([...put(s * (-Math.cos(a) * 21.5 + out), Math.sin(a) * 25 + out * 0.35 - 0.5, -4.5 * Math.sin(a) - 3), 3.2 * Math.sin(Math.PI * (0.12 + 0.76 * u)), 2.4]);
    }
    bag.add(fixedTube(lash, 6, 2, UPV), shade(who.hair, 0.35));
    lids.add(sphere(22, 16), who.skin, { at: put(0, 0, -2), turn: [0, face, 0], scale: [22.5, 26, 15] });
    lids.add(fixedTube([-1, -0.5, 0, 0.5, 1].map((u) => [...put(u * 19, -7 + 5 * u * u, -15.6 + 9 * u * u), 1.8]), 6, 2, UPV), shade(who.hair, 0.35));
    // brows: thick, and tipped in for the fierce ones
    const brow = [];
    for (let i = 0; i <= 8; i += 1) {
      const u = i / 8, x = s * (17 + 44 * u), y = 38 + 7 * Math.sin(u * 2.4) - 3 * u + tilt * 32 * (u - 0.45);
      brow.push([x, y, faceZ(x, y) - 2, i === 8 ? 0 : 7.4 * Math.sin(Math.PI * (0.26 + 0.7 * u)), i === 8 ? 0 : 4.6]);
    }
    bag.add(fixedTube(brow, 10, 2, UPV), shade(who.hair, who.style === 'spikes' ? 0.82 : 0.9));
    if (who.freckles) for (const [x, y] of [[46, -22], [56, -27], [64, -19], [54, -16]]) bag.add(sphere(8, 6), warm, { at: [s * x, y, faceZ(s * x, y)], scale: [2, 2, 1] });
  }
  // button nose
  const nz = faceZ(0, -22);
  bag.add(sphere(20, 16), (x, y, z, out) => out.copy(skin).lerp(warm, 0.35 * smoothstep((-z + nz - 2) / 12)), { at: [0, -23, nz - 3], scale: [11.5, 9.5, 13] });
  bag.add(fixedTube([[0, 6, faceZ(0, 6) + 6, 3, 3], [0, -6, faceZ(0, -6) - 0, 6, 5], [0, -18, nz - 4, 8, 7], [0, -24, nz - 2, 0, 0]], 12), who.skin);
  // an easy smile, up at the corners
  const line = (dy, grow, rr, out) => Array.from({ length: 11 }, (_, i) => {
    const u = i / 5 - 1, x = u * 25 * grow, y = -52 + dy + 8 * u * u;
    return [x, y, faceZ(x, y) - out, Math.max(0.3, rr * (1 - u * u * u * u)), 2.2];
  });
  bag.add(fixedTube(line(0, 1, 2.3, 0.4), 8, 2, UPV), shade(who.skin, 0.36));
  bag.add(fixedTube(line(-5.5, 0.55, 2.6, -0.2), 8, 2, UPV), lip);

  if (who.band) {
    headband(bag, who.band, 0.36, 0.05, 1.085, 14, 4);
    const f = {}; skull(0, 0.41, -0.912, f);
    bag.add(sphere(), who.trim, { at: [0, f.y * 1.08, f.z * 1.1 - 2], scale: [12, 12, 3] });
  }
  if (who.goggles) {
    headband(bag, 0x3a2418, 0.5, 0.06, 1.19, 9, 4);
    for (const s of [-1, 1]) {
      const at = [s * 34, 66, -98], turn = [-0.62, -s * 0.34, 0];
      bag.add(new THREE.TorusGeometry(27, 6.5, 10, 30), who.goggles, { at, turn });
      bag.add(sphere(20, 12), 0x8fe6ea, { at, turn, scale: [25, 25, 8] });
      bag.add(sphere(8, 6), 0xffffff, { at: [at[0] - 8, at[1] + 11, at[2] - 7], turn, scale: [6, 3.4, 2] });
    }
    bag.add(fixedTube([[-8, 68, -108, 4.5], [0, 69, -109, 4.5], [8, 68, -108, 4.5]], 8, 2, UPV), who.goggles);
  }
  return { bag, lids };
}

/** A proper ball cap, peak to the front. */
export function buildCap(color) {
  const bag = new Bag(), dark = shade(color, 0.72);
  const TH = 1.26;
  const crown = (x, y, z, o) => {
    skull(x, Math.max(0, y), z, o);
    o.x *= 1.11; o.z *= 1.1;
    o.y = HY * y * 1.08 + 10;
    return o;
  };
  bag.add(sculpt(crown, 44, 14, TH), color);
  const o = {};
  const at = (a, th) => crown(Math.sin(a) * Math.sin(th), Math.cos(th), -Math.cos(a) * Math.sin(th), o);
  for (let k = 0; k < 6; k += 1) { // stitched seams between the panels
    const a = (k * Math.PI) / 3, pts = [];
    for (let i = 0; i <= 10; i += 1) { at(a, 0.06 + (TH - 0.06) * (i / 10)); pts.push([o.x * 1.004, o.y + 0.6, o.z * 1.004, 1.7]); }
    bag.add(fixedTube(pts, 6), dark);
  }
  const band = [];
  for (let i = 0; i <= 40; i += 1) { at((i / 40) * Math.PI * 2, TH); band.push([o.x, o.y, o.z, 4.5, 2.8]); }
  bag.add(fixedTube(band, 8, 2, UPV), dark);
  bag.add(new THREE.SphereGeometry(8, 12, 8), dark, { at: [0, HY * 1.08 + 10, 0], scale: [1, 0.6, 1] });
  // the peak: a curved plate, a little thickness between its two faces
  const W = 20, L = 7, pos = [], idx = [];
  for (const under of [0, 1]) for (let i = 0; i <= W; i += 1) for (let j = 0; j <= L; j += 1) {
    const u = (i / W) * 2 - 1, v = j / L;
    at(u * 1.1, TH);
    const reach = 80 * Math.pow(1 - Math.pow(Math.abs(u), 2.6), 0.55);
    pos.push(o.x * (1 - 0.08 * v), o.y - 1 + v * 3 - 16 * u * u * v - under * 4 * (1 - 0.6 * v), o.z - reach * v);
  }
  const n = (W + 1) * (L + 1);
  for (const under of [0, 1]) for (let i = 0; i < W; i += 1) for (let j = 0; j < L; j += 1) {
    const a = under * n + i * (L + 1) + j, b = a + 1, d = a + L + 1, e = d + 1;
    if (under) idx.push(a, b, d, b, e, d); else idx.push(a, d, b, b, d, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  bag.add(g, dark);
  // a round patch on the front
  at(0, 0.86);
  bag.add(new THREE.SphereGeometry(1, 20, 12), 0xf3e6cb, { at: [0, o.y - 2, o.z + 1], turn: [-0.7, 0, 0], scale: [22, 22, 5] });
  bag.add(new THREE.SphereGeometry(1, 16, 10), dark, { at: [0, o.y - 1, o.z - 2], turn: [-0.7, 0, 0], scale: [13, 13, 5] });
  return bag;
}

// ---------------------------------------------------------------- things that hang and swing
/** A strip that hangs from a point and trails behind: ponytail, cape. Swings by itself, and in the breeze. */
export class Trail {
  /** shape: [half-width, half-depth] per ring, from the fixed end. */
  constructor(shape, length, { stiff = 0.1, round = 2, segs = 14 } = {}) {
    this.shape = shape;
    this.n = shape.length;
    this.seg = length / (this.n - 1);
    this.stiff = stiff;
    this.tube = new Tube(this.n, segs, { round });
    this.now = Array.from({ length: this.n }, () => V(0, 0, 0));
    this.was = Array.from({ length: this.n }, () => V(0, 0, 0));
    this.fresh = true;
    this.t = 0;
  }

  /** root: where it is tied. out: the way it leaves there. side: across it. keepOff(point): push a point out of the body. */
  update(dt, root, out, side, wind, keepOff) {
    const { now, was, seg, n } = this;
    if (this.fresh) {
      for (let i = 0; i < n; i += 1) { now[i].copy(root).addScaledVector(out, i * seg); was[i].copy(now[i]); }
      this.fresh = false;
    }
    this.t += dt;
    // a few small, even steps, so it moves the same at any frame rate
    const steps = Math.max(1, Math.min(8, Math.round(dt * 240))), h = dt / steps;
    for (let s = 0; s < steps && dt > 0; s += 1) {
      const drag = Math.exp(-3.4 * h);
      now[0].copy(root);
      for (let i = 1; i < n; i += 1) {
        const p = now[i], q = was[i], u = i / (n - 1);
        const vx = (p.x - q.x) * drag, vy = (p.y - q.y) * drag, vz = (p.z - q.z) * drag;
        q.copy(p);
        const sway = Math.sin(this.t * 2.1 - u * 2.4);
        p.x += vx + (wind * 3600 * (0.8 + 0.3 * Math.sin(this.t * 7 - u * 4)) + sway * 260) * u * h * h;
        p.y += vy - 4300 * h * h;
        p.z += vz + (260 + sway * 200) * u * h * h;
        // near the root it holds its own shape
        const k = this.stiff * Math.pow(1 - u, 2);
        p.x += (root.x + out.x * seg * i - p.x) * k;
        p.y += (root.y + out.y * seg * i - p.y) * k;
        p.z += (root.z + out.z * seg * i - p.z) * k;
      }
      for (let pass = 0; pass < 3; pass += 1) {
        for (let i = 1; i < n; i += 1) {
          D0.subVectors(now[i], now[i - 1]);
          now[i].copy(now[i - 1]).addScaledVector(D0, seg / (D0.length() || 1));
          if (i > 1) { // hair and cloth curve; they don't fold flat
            D0.subVectors(now[i], now[i - 2]);
            const d = D0.length(), least = seg * 1.72;
            if (d < least) now[i].addScaledVector(D0, (least - d) / (d || 1));
          }
          keepOff(now[i]);
        }
      }
    }
    A.copy(side);
    for (let i = 0; i < n; i += 1) {
      DIR.subVectors(now[Math.min(n - 1, i + 1)], now[Math.max(0, i - 1)]).normalize();
      A.addScaledVector(DIR, -A.dot(DIR)).normalize();
      this.tube.ring(i, now[i], A, B.crossVectors(DIR, A), this.shape[i][0], this.shape[i][1]);
    }
    this.tube.finish();
  }
}

// ---------------------------------------------------------------- hands and shoes
/** side: 1 right, -1 left. +y runs out along the fingers and +z is the palm. curl: how far the fingers close. */
export function buildHand(side, skin, curl, palm = skin) {
  const bag = new Bag();
  bag.add(fixedTube([[0, -26, 0, 25, 24], [0, -8, 0, 28, 20], [0, 14, 1, 38, 18], [0, 40, 1, 42, 17], [0, 64, 0, 41, 14], [0, 78, 0, 32, 9], [0, 82, 0, 0, 0]], 18, 2.5), palm);
  const fingers = [[-31, 66, 60, 8.6], [-11, 74, 74, 9.6], [10.5, 75, 78, 9.8], [31, 68, 70, 9.4]]; // little finger → first finger
  for (const [x, y, len, r] of fingers) {
    const pts = [];
    let py = y - 14, pz = 0, a = 0;
    for (let i = 0; i <= 8; i += 1) {
      const u = i / 8;
      pts.push([side * x * (1 + 0.1 * u), py, pz, i === 8 ? 0 : r * (1 - 0.2 * u - (i === 7 ? 0.25 : 0)), i === 8 ? 0 : r * (0.96 - 0.2 * u - (i === 7 ? 0.25 : 0))]);
      const step = (len + 14) / 8;
      a += (i === 0 ? 0 : curl / 7) * (i === 2 || i === 5 ? 1.7 : 0.72); // most of the bend is at the knuckles
      py += Math.cos(a) * step;
      pz += Math.sin(a) * step;
    }
    bag.add(fixedTube(pts, 10), skin);
  }
  const t = side;
  bag.add(fixedTube([[t * 18, 2, 5, 13, 13], [t * 34, 18, 11, 14.5, 13], [t * 47, 36, 18, 12, 11.5], [t * 53, 54, 27, 11, 10.5], [t * 53, 68, 36, 9.5, 9], [t * 51, 76, 41, 6, 6], [t * 50, 79, 43, 0, 0]], 12), skin);
  return bag;
}

/** A shoe, toe toward -z, its sole `drop` below the origin. c: [toe and heel, middle, sole]. */
export function buildShoe(c, drop) {
  const bag = new Bag();
  const cut = [[62, 0, 40], [60, 20, 44], [52, 32, 66], [34, 39, 84], [8, 41, 86], [-22, 42, 78], [-52, 45, 66], [-84, 49, 60], [-116, 50, 50], [-144, 44, 44], [-164, 31, 36], [-175, 14, 28], [-178, 0, 22]];
  const [toe, body, sole] = c.map((k) => new THREE.Color(k));
  bag.add(fixedTube(cut.map(([z, w, h]) => [0, 6 + h / 2 - drop, z, w, w ? h / 2 : 0]), 20, 2.5), (x, y, z, out) => out.copy(z < -96 || z > 30 ? toe : body));
  bag.add(fixedTube(cut.map(([z, w]) => [0, 8 - drop, z * 1.02, w ? w + 3 : 0, w ? 8 : 0]), 20, 4), sole);
  for (let i = 0; i < 4; i += 1) { // laces
    const z = -34 - i * 15, y = 6 + 74 - i * 5.5 - drop;
    bag.add(fixedTube([[-19, y - 6, z, 2.4], [-9, y, z, 3], [9, y, z, 3], [19, y - 6, z, 2.4]], 6, 2, new THREE.Vector3(0, 1, 0)), 0xf7f2ea);
  }
  return bag;
}
