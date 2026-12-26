// The ships, enemies, bosses and pickups as small 3D models, built once when the page loads.
// Everything faces the camera, which looks straight at the screen's x/y plane (y is up).

import * as THREE from '../../pinball/vendor/three.module.min.js';

export const PAINT = { pink: 0xff3d9a, blue: 0x2f8cff, yellow: 0xffc814 };
const V2 = (x, y) => new THREE.Vector2(x, y);

/** A colour brighter than white, which the glow pass picks up (as pinball's neon trim does). */
export const hdr = (hex, k) => new THREE.Color(hex).multiplyScalar(k);

/** Join geometries into one, each in its own colour, so a whole model is a single draw call. */
function join(parts) {
  const list = parts.map(([geo, color]) => [geo.index ? geo.toNonIndexed() : geo, new THREE.Color(color)]);
  const count = list.reduce((n, [g]) => n + g.attributes.position.count, 0);
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  let at = 0;
  for (const [g, c] of list) {
    pos.set(g.attributes.position.array, at * 3);
    nor.set(g.attributes.normal.array, at * 3);
    for (let i = 0; i < g.attributes.position.count; i++) c.toArray(col, (at + i) * 3);
    at += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

const ball = (r, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, detail = 20) => new THREE.SphereGeometry(r, detail, Math.ceil(detail * 0.7)).scale(sx, sy, sz).translate(x, y, z);
const tube = (r, thick, x = 0, y = 0, z = 0, arc = Math.PI * 2, turn = 0) => new THREE.TorusGeometry(r, thick, 8, 28, arc).rotateZ(turn).translate(x, y, z);
const rod = (r, len, x, y, z, turn = 0) => new THREE.CapsuleGeometry(r, len, 4, 10).rotateZ(turn).translate(x, y, z);
function slab(points, depth, bevel = 2, z = 0) {
  return new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, y]) => V2(x, y))), { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 }).translate(0, 0, z - depth / 2);
}
const lathe = (points) => new THREE.LatheGeometry(points.map(([x, y]) => V2(x, y)), 28);

/** Eyes that look at the player: white ball, dark pupil. */
const eye = (r, x, y, z) => [[ball(r, x, y, z), 0xffffff], [ball(r * 0.56, x, y - r * 0.12, z + r * 0.62), 0x120a24]];

/** Lumpy ball: a rock, or a boss's body. */
function lump(g, r, rough, seed) {
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const k = 1 + rough * (Math.sin(v.x * 4.1 + seed) * Math.cos(v.y * 3.7 + seed * 2) + 0.5 * Math.sin(v.z * 8.3 + v.x * 6.1 + seed * 3));
    p.setXYZ(i, v.x * r * k, v.y * r * k, v.z * r * k);
  }
  g.computeVertexNormals();
  return g;
}

// ---- ships ----

function shipParts(i, main) {
  const hull = [[0, 44], [5, 36], [11, 20], [14.5, 2], [14, -16], [10, -27], [0, -28]];
  const dark = 0x232a44;
  const parts = [[lathe(hull).scale(1, 1, 0.8), main], [lathe([[0, -26], [9, -27], [11, -35], [6, -34], [0, -30]]).scale(1, 1, 0.8), 0xb8c1d6]];
  const glow = [[tube(12.6, 1.3).rotateX(Math.PI / 2).scale(1, 1, 0.8).translate(0, -19, 0), main]];
  if (i === 0) {
    // pink: four round petals
    for (const s of [-1, 1]) {
      parts.push([ball(15, 0, 0, 0, 0.72, 1.25, 0.35).rotateZ(s * 0.6).translate(s * 23, -9, -2), main]);
      parts.push([ball(9, 0, 0, 0, 0.7, 1.25, 0.4).rotateZ(s * 1.0).translate(s * 17, -25, -1), 0xffa6d2]);
      glow.push([ball(3, s * 31, 4, 3), main]);
    }
  } else if (i === 1) {
    // blue: sharp swept wings
    for (const s of [-1, 1]) {
      parts.push([slab([[s * 9, 10], [s * 41, -22], [s * 41, -31], [s * 26, -25], [s * 9, -22]], 3, 1.5), main]);
      parts.push([rod(2.6, 18, s * 41, -20, 0), dark]);
      glow.push([rod(1.2, 34, s * 27, -4, 3.4, s * 0.79), main]);
    }
  } else {
    // yellow: two chunky booster rockets
    parts.push([rod(5, 46, 0, -8, -2, Math.PI / 2), dark]);
    for (const s of [-1, 1]) {
      parts.push([lathe([[0, 24], [6, 16], [9, 4], [9, -16], [6, -24], [0, -24]]).translate(s * 29, -6, 0), main]);
      glow.push([tube(9.3, 1.2).rotateX(Math.PI / 2).translate(s * 29, -2, 0), main]);
    }
  }
  // the pilot's window
  parts.push([ball(10.5, 0, 3, 7, 1, 1.1, 0.75), 0x101a36]);
  for (const s of [-1, 1]) parts.push([ball(2.4, s * 3.9, 4, 14.4, 1, 1.2, 0.6, 12), 0xffffff]);
  return { body: join(parts), glow: join(glow.map(([g]) => [g, 0xffffff])) };
}

export function buildShips() {
  const flame = new THREE.ConeGeometry(8, 34, 16, 1, true).rotateX(Math.PI).translate(0, -50, 0);
  return Object.values(PAINT).map((color, i) => {
    const { body, glow } = shipParts(i, color);
    const group = new THREE.Group();
    const flames = new THREE.Group();
    const hot = new THREE.MeshBasicMaterial({ color: hdr(0xff8a2a, 2.6), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    for (const x of i === 2 ? [-29, 0, 29] : [0]) {
      const m = new THREE.Mesh(flame, hot);
      m.position.x = x;
      m.scale.set(x ? 0.7 : 1, x ? 0.75 : 1, 1);
      flames.add(m);
    }
    group.add(new THREE.Mesh(body, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.25, envMapIntensity: 1.1 })), new THREE.Mesh(glow, new THREE.MeshBasicMaterial({ color: hdr(color, 2.4) })), flames);
    group.userData.flames = flames;
    return group;
  });
}

// ---- enemies: tinted parts take a colour per enemy, plain parts keep their own ----

export function buildFoes() {
  const rim = [];
  for (let k = 0; k < 8; k++) rim.push([ball(3.2, Math.cos(k * 0.785) * 30, 0, Math.sin(k * 0.785) * 30, 1, 1, 1, 8), 0xffffff]);
  const fins = [-1, 1].map((s) => [slab([[s * 4, 6], [s * 27, 25], [s * 21, 2], [s * 7, -12]], 3, 1.5), 0xffffff]);
  return {
    rock: { tint: join([[lump(new THREE.IcosahedronGeometry(1, 3), 1, 0.13, 1), 0xffffff]]) },
    saucer: {
      tint: join([[ball(36, 0, 0, 0, 1, 0.34, 1, 28), 0xffffff], [tube(33, 3).rotateX(Math.PI / 2), 0x9aa3b8]]),
      glow: join(rim),
      plain: join([[ball(18, 0, 8, 0, 1, 0.95, 1), 0x9fe9f5], ...eye(9, 0, 14, 13)]),
    },
    dart: {
      tint: join([[lathe([[0, -32], [7, -20], [13, -2], [12, 12], [5, 24], [0, 26]]), 0xffffff], ...fins]),
      plain: join([...eye(5.6, -5.5, -3, 10), ...eye(5.6, 5.5, -3, 10), [rod(1.6, 8, -6, 6, 11, 1.05), 0x120a24], [rod(1.6, 8, 6, 6, 11, -1.05), 0x120a24]]),
    },
    worm: {
      tint: join([[ball(20.5), 0xffffff], [tube(18.5, 3.2, 0, 0, 4), 0xb9b9c9], [ball(6, -10, -17, 2), 0xb9b9c9], [ball(6, 10, -17, 2), 0xb9b9c9]]),
    },
    head: {
      tint: join([[ball(25), 0xffffff], [rod(2, 12, -12, 26, 0, 0.4), 0xb9b9c9], [rod(2, 12, 12, 26, 0, -0.4), 0xb9b9c9]]),
      glow: join([[ball(5, -16, 36, 0), 0xffffff], [ball(5, 16, 36, 0), 0xffffff]]),
      plain: join([...eye(9, -9.5, 6, 18), ...eye(9, 9.5, 6, 18), [tube(8.5, 1.8, 0, -6, 23, Math.PI - 0.5, Math.PI + 0.25), 0x120a24]]),
    },
  };
}

export const TINTS = {
  rock: [0x8d7f7a, 0x9a8a72, 0x7d7f92],
  saucer: [0x2fc466, 0x8b4dff, 0xff6b2a],
  dart: [0xff5426, 0x63d13a, 0xa04dff],
  worm: [0x6fd61f, 0x9d4dff, 0xff6a1f],
};

// ---- bosses ----

const BOSSES = [
  { body: 0x9c8b80, spot: 0x5f5150, eyes: 1, rough: 0.09, brow: true },
  { body: 0x46c32a, spot: 0x227a16, eyes: 3, rough: 0.05, brow: false },
  { body: 0xa9ecef, spot: 0x4aa9bd, eyes: 2, rough: 0.04, brow: true },
  { body: 0xe0371a, spot: 0xff9a2a, eyes: 2, rough: 0.11, brow: true },
  { body: 0x7a34e6, spot: 0x46159c, eyes: 3, rough: 0.05, brow: true },
];

export function buildBosses() {
  return BOSSES.map((b, i) => {
    const parts = [[lump(i ? new THREE.SphereGeometry(74, 56, 40) : new THREE.IcosahedronGeometry(74, 5), 74, b.rough, i + 1), b.body]];
    for (const [x, y, r] of [[-52, 22, 12], [55, 10, 13], [42, -44, 9], [-46, -38, 10], [18, 62, 9]]) {
      parts.push([ball(r, x, y, Math.sqrt(Math.max(0, 72 * 72 - x * x - y * y)) * 0.96, 1, 1, 0.45), b.spot]);
    }
    if (b.eyes === 1) parts.push(...eye(27, 0, 18, 58));
    else {
      parts.push(...eye(18, -25, 14, 61), ...eye(18, 25, 14, 61));
      if (b.eyes === 3) parts.push(...eye(13, 0, 45, 56));
    }
    if (b.brow) for (const s of [-1, 1]) parts.push([rod(4.5, 24, s * 27, b.eyes === 1 ? 50 : 38, 68, s * 1.95), 0x1a0c18]);
    parts.push([ball(26, 0, -30, 58, 1.2, 0.55, 0.5), 0x1a0614]);
    for (const x of [-20, -7, 7, 20]) parts.push([new THREE.ConeGeometry(5, 12, 8).rotateX(Math.PI).translate(x, -23, 70 - Math.abs(x) * 0.25), 0xffffff]);
    if (i === 4) {
      // King Zorp's crown
      parts.push([new THREE.CylinderGeometry(42, 38, 16, 24, 1, true).translate(0, 74, 8), 0xffb300]);
      for (let k = 0; k < 7; k++) parts.push([new THREE.ConeGeometry(8, 26, 8).translate(Math.sin((k - 3) * 0.45) * 41, 94, 8 + Math.cos((k - 3) * 0.45) * 41), 0xffb300]);
    }
    if (i === 3) for (const s of [-1, 1]) parts.push([new THREE.ConeGeometry(12, 44, 10).rotateZ(s * -0.55).translate(s * 48, 72, 10), 0x3a0d08]);
    const mesh = new THREE.Mesh(join(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: i === 1 || i === 2 ? 0.18 : 0.5, metalness: 0.1, emissive: 0xffffff, emissiveIntensity: 0 }));
    if (i === 4) mesh.geometry.translate(0, -16, 0); // make room for the crown
    mesh.material.side = THREE.DoubleSide; // the crown is open
    mesh.visible = false;
    return mesh;
  });
}

// ---- bomb ----

/** A round cartoon bomb, the burning end of its fuse, and a halo that says whose it is. */
export function buildBomb() {
  const fuse = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(6, 14, 0), new THREE.Vector3(9, 23, 0), new THREE.Vector3(17, 21, 0)), 8, 1.7, 6);
  return {
    body: join([
      [ball(15), 0x343c6b],
      [new THREE.CylinderGeometry(5.5, 6.5, 6, 14).translate(0, 15.5, 0).rotateZ(-0.4), 0x98a4c8],
      [fuse, 0xe8d3a4],
      [ball(3.4, -5.5, 5.5, 12.4, 1.3, 0.9, 0.4), 0xffffff],
    ]),
    spark: join([[ball(4.6, 18, 21, 0), 0xffffff]]),
    halo: join([[tube(26, 1.9), 0xffffff]]),
  };
}

// ---- pickups ----

export function buildPickups() {
  const star = [];
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i / 10) * Math.PI * 2;
    star.push([Math.cos(a) * (i % 2 ? 6.5 : 14), Math.sin(a) * (i % 2 ? 6.5 : 14)]);
  }
  const heart = [];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    heart.push([16 * Math.sin(a) ** 3 * 1.1, (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) * 1.1]);
  }
  const chevron = (y) => slab([[-10, y - 5], [0, y + 5], [10, y - 5], [10, y], [0, y + 10], [-10, y]], 5, 0.8);
  return {
    star: { geo: join([[slab(star, 4, 2), 0xffffff]]), color: hdr(0xd8ccff, 1.25) },
    heart: { geo: join([[slab(heart, 6, 2.5), 0xffffff]]), color: hdr(0xff2742, 1.7) },
    power: { geo: join([[tube(20, 3.2), 0xffffff], [chevron(-9), 0xffffff], [chevron(3), 0xffffff]]), color: hdr(0x18e07a, 1.7) },
  };
}
