// Traffic vehicles: sedan, hatchback, SUV, pickup, van and taxi. Each is built once as two
// geometries: `paint` (body panels, coloured per car by the instanced mesh) and `trim` (glass,
// lights, bumpers, tyres and hubcaps, with their own vertex colours). render.js draws every vehicle
// of a type with one instanced mesh for each, so all the traffic costs about a dozen draw calls.
// Shapes are side profiles (x = along the car, nose towards +x; y = up) extruded across the width,
// with wheel arches cut into the bottom edge.

import * as THREE from '../vendor/three.module.min.js';

// Realistic paint, weighted towards the common colours. Taxis are always yellow.
export const PAINT = [0xf2f2f0, 0x1c1d21, 0xa7abb0, 0x5f646b, 0xf2f2f0, 0x23395b, 0x9b1b1e, 0xc9c0ad, 0x2f4a3a, 0xa7abb0, 0x1c1d21, 0x3f6fae];
export const TAXI_YELLOW = 0xf3c118;
// The mix on the road, repeated: mostly sedans, then SUVs and hatchbacks.
export const TYPE_SEQUENCE = ['sedan', 'suv', 'hatch', 'sedan', 'pickup', 'sedan', 'van', 'suv', 'taxi', 'hatch', 'sedan', 'suv'];

const GLASS = 0x1e2a36;
const LIGHT = 0xf6f1dc;
const TAIL = 0xb3121b;
const BUMPER = 0x2a2c30;
const TYRE = 0x151515;
const HUB = 0xb9bec5;
const DARK_HUB = 0x55595f;

// Per type: length L, width W, glass width cw, wheel radius r, front/rear axle x, sill height,
// top profile (rear bottom → over the top → front bottom), cabin glass profile, roof [x0, x1, y],
// door pillars, light heights, and extras.
const SPECS = {
  sedan: {
    L: 4.6, W: 1.8, cw: 1.46, r: 0.33, wf: 1.4, wr: -1.38, sill: 0.3,
    top: [[-2.3, 0.36], [-2.32, 0.66], [-2.22, 0.88], [-1.5, 0.93], [1.0, 0.93], [1.6, 0.87], [2.15, 0.77], [2.32, 0.6], [2.3, 0.36]],
    cabin: [[-1.32, 0.92], [-0.8, 1.38], [0.35, 1.4], [1.05, 0.92]],
    roof: [-0.78, 0.33, 1.4], pillars: [-0.22], head: 0.66, tail: 0.74,
  },
  hatch: {
    L: 3.95, W: 1.74, cw: 1.42, r: 0.31, wf: 1.2, wr: -1.2, sill: 0.3,
    top: [[-1.96, 0.36], [-1.98, 0.9], [-1.86, 0.95], [0.75, 0.95], [1.35, 0.86], [1.88, 0.72], [1.98, 0.55], [1.96, 0.36]],
    cabin: [[-1.92, 0.94], [-1.74, 1.43], [0.05, 1.46], [0.86, 0.94]],
    roof: [-1.72, 0.03, 1.46], pillars: [-0.6], head: 0.68, tail: 0.86,
  },
  suv: {
    L: 4.7, W: 1.9, cw: 1.6, r: 0.38, wf: 1.45, wr: -1.45, sill: 0.4,
    top: [[-2.35, 0.46], [-2.38, 1.08], [-2.3, 1.13], [1.1, 1.13], [1.85, 1.06], [2.3, 0.93], [2.37, 0.62], [2.34, 0.46]],
    cabin: [[-2.26, 1.12], [-2.16, 1.78], [0.55, 1.8], [1.2, 1.12]],
    roof: [-2.16, 0.52, 1.8], pillars: [-1.4, -0.35], head: 0.86, tail: 1.0, darkHubs: true, rails: true,
  },
  pickup: {
    L: 5.3, W: 1.95, cw: 1.62, r: 0.39, wf: 1.75, wr: -1.6, sill: 0.44,
    top: [[-2.65, 0.5], [-2.66, 1.18], [-0.55, 1.18], [1.3, 1.18], [2.3, 1.09], [2.64, 0.96], [2.66, 0.5]],
    cabin: [[-0.56, 1.17], [-0.5, 1.9], [0.62, 1.9], [1.32, 1.17]],
    roof: [-0.5, 0.58, 1.9], pillars: [0.02], head: 0.92, tail: 0.98, darkHubs: true, bed: [-2.55, -0.65],
  },
  van: {
    L: 4.95, W: 1.95, cw: 1.97, r: 0.36, wf: 1.62, wr: -1.55, sill: 0.4,
    top: [[-2.47, 0.44], [-2.47, 2.0], [-2.38, 2.08], [0.9, 2.08], [1.6, 1.55], [2.36, 1.06], [2.47, 0.8], [2.46, 0.44]],
    // windscreen and front side windows only: the back is a panel van
    cabin: [[0.55, 1.2], [0.55, 1.98], [0.9, 2.1], [1.63, 1.57], [1.66, 1.2]],
    roof: null, pillars: [], head: 0.82, tail: 1.2,
  },
};
SPECS.taxi = { ...SPECS.sedan, sign: true };

/** { paint, trim } geometries for one vehicle type (built once and shared). */
export function buildVehicle(type) {
  const s = SPECS[type];
  const paint = [];
  const trim = [];
  const halfW = s.W / 2;

  // body: the side profile with wheel arches, extruded across the width
  const shape = new THREE.Shape();
  const archR = s.r + 0.09;
  const front = s.top[s.top.length - 1];
  shape.moveTo(front[0] - 0.25, s.sill);
  for (const ax of [s.wf, s.wr]) {
    const dy = s.sill - s.r;
    const a = Math.asin(Math.max(-1, Math.min(1, dy / archR)));
    shape.lineTo(ax + Math.cos(a) * archR, s.sill);
    shape.absarc(ax, s.r, archR, a, Math.PI - a, false);
  }
  shape.lineTo(s.top[0][0] + 0.25, s.sill);
  for (const [x, y] of s.top) shape.lineTo(x, y);
  shape.closePath();
  paint.push(sideExtrudeGeometry(shape, s.W, 0.06));

  // greenhouse: tinted glass, with a painted roof and door pillars on top
  const cab = new THREE.Shape();
  s.cabin.forEach(([x, y], i) => (i ? cab.lineTo(x, y) : cab.moveTo(x, y)));
  cab.closePath();
  trim.push([sideExtrudeGeometry(cab, s.cw, 0.04), GLASS]);
  const cabTop = Math.max(...s.cabin.map((p) => p[1]));
  if (s.roof) {
    const [x0, x1, y] = s.roof;
    paint.push(box(s.cw + 0.04, 0.07, x1 - x0, 0, y + 0.01, (x0 + x1) / 2));
    for (const px of s.pillars) paint.push(box(s.cw + 0.03, y - s.cabin[0][1] - 0.02, 0.1, 0, (y + s.cabin[0][1]) / 2, px));
    if (s.rails) for (const sx of [-1, 1]) trim.push([box(0.05, 0.05, x1 - x0 - 0.2, sx * (s.cw / 2 - 0.08), y + 0.07, (x0 + x1) / 2), BUMPER]);
  }
  // door mirrors at the base of the windscreen
  const ws = s.cabin[s.cabin.length - 1];
  for (const sx of [-1, 1]) paint.push(box(0.16, 0.11, 0.1, sx * (halfW + 0.07), ws[1] + 0.12, ws[0] - 0.25));

  // lights, bumpers, grille, number plates
  const fz = front[0];
  const rz = s.top[0][0];
  for (const sx of [-1, 1]) {
    trim.push([box(0.36, 0.13, 0.08, sx * (halfW - 0.32), s.head, fz - 0.02), LIGHT]);
    trim.push([box(0.32, 0.14, 0.08, sx * (halfW - 0.26), s.tail, rz + 0.01), TAIL]);
  }
  const bumperY = s.sill + 0.1;
  trim.push([box(s.W * 0.98, 0.17, 0.16, 0, bumperY, fz - 0.02), BUMPER]);
  trim.push([box(s.W * 0.98, 0.17, 0.16, 0, bumperY, rz + 0.02), BUMPER]);
  trim.push([box(s.W * 0.42, 0.14, 0.06, 0, s.head - 0.02, fz + 0.01), BUMPER]);
  trim.push([box(0.42, 0.1, 0.02, 0, bumperY, fz + 0.07), 0xf4f4f0]);
  trim.push([box(0.42, 0.1, 0.02, 0, bumperY + 0.18, rz - 0.01), 0xf4f4f0]);

  // wheels: tyres flush with the body side, hubcaps just proud of them
  const tyre = new THREE.CylinderGeometry(s.r, s.r, 0.24, 18).rotateZ(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(s.r * 0.6, s.r * 0.6, 0.03, 14).rotateZ(Math.PI / 2);
  for (const az of [s.wf, s.wr]) {
    for (const sx of [-1, 1]) {
      trim.push([tyre.clone().translate(sx * (halfW - 0.14), s.r, az), TYRE]);
      trim.push([hub.clone().translate(sx * (halfW - 0.01), s.r, az), s.darkHubs ? DARK_HUB : HUB]);
    }
  }

  if (s.bed) {
    // the open load bed of the pickup, seen from above
    const [b0, b1] = s.bed;
    trim.push([box(s.W - 0.22, 0.02, b1 - b0, 0, 1.19, (b0 + b1) / 2), 0x2b2b2b]);
  }
  if (s.sign) trim.push([box(0.62, 0.2, 0.24, 0, cabTop + 0.17, -0.25), 0xfff6cf]);

  return { paint: merge(paint.map((g) => [g, null])), trim: merge(trim) };
}

/** An axis-aligned box: size (w across, h up, d along) centred at (x, y, z). */
function box(w, h, d, x, y, z) {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

// Extrude a side profile (x = length, y = height) across the car's width, centred, nose to +z.
export function sideExtrudeGeometry(shape, width, bevel) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 8 });
  geo.translate(0, 0, -(width - bevel * 2) / 2);
  geo.rotateY(-Math.PI / 2); // length (x) → z
  return geo;
}

// One geometry from many: positions and normals, plus a colour per part when given.
function merge(parts) {
  const geos = parts.map(([g, c]) => [g.index ? g.toNonIndexed() : g, c]);
  const total = geos.reduce((n, [g]) => n + g.attributes.position.count, 0);
  const withColor = geos.some(([, c]) => c != null);
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const colr = withColor ? new Float32Array(total * 3) : null;
  const c = new THREE.Color();
  let o = 0;
  for (const [g, hex] of geos) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    if (colr) {
      c.setHex(hex == null ? 0xffffff : hex);
      for (let i = 0; i < n; i++) { colr[(o + i) * 3] = c.r; colr[(o + i) * 3 + 1] = c.g; colr[(o + i) * 3 + 2] = c.b; }
    }
    o += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (colr) out.setAttribute('color', new THREE.BufferAttribute(colr, 3));
  return out;
}
