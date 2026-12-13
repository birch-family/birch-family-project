// Procedural geometry for things that shouldn't look like boxes: rubble clumps (stone, timber,
// crumpled metal), the small chips and shards that fly off a smash, and leafy tree tops. Built once
// at start-up from a fixed seed, so every device gets the same shapes. Each clump fills a unit cube
// (sitting on y = -0.5), so render.js can scale it to the broken block's size.

import * as THREE from '../vendor/three.module.min.js';
import { mulberry32 } from './world.js';

/** A rough rock: an icosahedron with its corners pushed in and out (flat faces, no seams). */
function rock(rnd, detail = 0) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  const bumps = new Map();
  for (let i = 0; i < p.count; i++) {
    // the same corner appears in several triangles: key by position so they move together
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!bumps.has(k)) bumps.set(k, 0.72 + rnd() * 0.42);
    const s = bumps.get(k);
    p.setXYZ(i, p.getX(i) * s, p.getY(i) * s, p.getZ(i) * s);
  }
  return g;
}

/** A thin board, plank or beam (non-indexed so it shades with flat faces). */
function board(w, h, d) {
  return new THREE.BoxGeometry(w, h, d).toNonIndexed();
}

/** A crumpled sheet: a bent, dented panel. */
function sheet(rnd) {
  const g = new THREE.PlaneGeometry(1, 0.75, 6, 4);
  const p = g.attributes.position;
  const fold = (rnd() - 0.5) * 1.6;
  const ph = rnd() * 6;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    const z = Math.abs(x) * fold * 0.5 + Math.sin(x * 9 + ph) * 0.05 + Math.sin(y * 11 + ph * 2) * 0.04 + (rnd() - 0.5) * 0.05;
    p.setZ(i, z);
  }
  return g.toNonIndexed();
}

// Move a part into place and tint it (vertex colour = brightness, so instance colours still apply).
function place(g, rnd, { x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0, shade = 1 }) {
  g.scale(sx, sy, sz);
  g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz);
  g.translate(x, y, z);
  const n = g.attributes.position.count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    // a little darker underneath: cheap contact shading
    const v = shade * (0.82 + 0.18 * Math.min(1, Math.max(0, (g.attributes.position.getY(i) + 0.5) * 1.6)));
    c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

/** Join non-indexed geometries, fit them into the unit cube (top at `top`) and give them box UVs. */
function merge(parts, top = 0.5, uvScale = 1.5) {
  let count = 0;
  for (const g of parts) count += g.attributes.position.count;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  let o = 0;
  for (const g of parts) {
    pos.set(g.attributes.position.array, o * 3);
    col.set(g.attributes.color.array, o * 3);
    o += g.attributes.position.count;
    g.dispose();
  }
  // fit: x and z span -0.5..0.5, y spans -0.5..top
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  }
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (pos[i * 3] - x0) / (x1 - x0) - 0.5;
    pos[i * 3 + 1] = -0.5 + ((pos[i * 3 + 1] - y0) / (y1 - y0)) * (top + 0.5);
    pos[i * 3 + 2] = (pos[i * 3 + 2] - z0) / (z1 - z0) - 0.5;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals(); // non-indexed: flat faces
  boxUV(geo, uvScale);
  return geo;
}

// Each triangle takes its texture from the plane it mostly faces (a cheap triplanar mapping).
function boxUV(geo, s) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let t = 0; t < p.count; t += 3) {
    const nx = Math.abs(n.getX(t)), ny = Math.abs(n.getY(t)), nz = Math.abs(n.getZ(t));
    for (let k = t; k < t + 3; k++) {
      const x = p.getX(k), y = p.getY(k), z = p.getZ(k);
      const [u, v] = ny >= nx && ny >= nz ? [x, z] : nx >= nz ? [z, y] : [x, y];
      uv[k * 2] = u * s;
      uv[k * 2 + 1] = v * s;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** A heap of broken masonry: chunks of many sizes, bigger at the bottom, a slab or two on top. */
export function stoneClump(seed = 11) {
  const rnd = mulberry32(seed);
  const parts = [];
  const r = (a, b) => a + rnd() * (b - a);
  // bottom layer: medium chunks spread over the whole footprint
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + r(-0.3, 0.3);
    const d = i === 0 ? 0 : r(0.2, 0.36);
    const s = r(0.11, 0.17);
    parts.push(place(rock(rnd), rnd, { x: Math.cos(a) * d, y: -0.34, z: Math.sin(a) * d, sx: s * r(0.9, 1.4), sy: s * r(0.55, 0.85), sz: s * r(0.9, 1.4), ry: r(0, 3), rx: r(-0.4, 0.4), shade: r(0.84, 1.04) }));
  }
  // the heap: smaller chunks piled towards the middle
  for (let i = 0; i < 7; i++) {
    const a = r(0, Math.PI * 2);
    const d = r(0, 0.2);
    const s = r(0.08, 0.13);
    parts.push(place(rock(rnd), rnd, { x: Math.cos(a) * d, y: r(-0.2, -0.02), z: Math.sin(a) * d, sx: s * r(1, 1.3), sy: s * r(0.6, 0.9), sz: s, ry: r(0, 3), rz: r(-0.5, 0.5), shade: r(0.88, 1.05) }));
  }
  // broken floor slabs, tilted against the heap
  for (let i = 0; i < 2; i++) {
    parts.push(place(rock(rnd), rnd, { x: r(-0.18, 0.18), y: r(-0.15, -0.02), z: r(-0.18, 0.18), sx: r(0.24, 0.32), sy: 0.035, sz: r(0.16, 0.24), ry: r(0, 3), rx: r(-0.5, 0.5), rz: r(-0.5, 0.5), shade: 1.06 }));
  }
  // grit round the edge
  for (let i = 0; i < 6; i++) {
    const a = r(0, Math.PI * 2);
    const s = r(0.035, 0.06);
    parts.push(place(rock(rnd), rnd, { x: Math.cos(a) * r(0.38, 0.47), y: -0.46, z: Math.sin(a) * r(0.38, 0.47), sx: s, sy: s * 0.7, sz: s, ry: r(0, 3), shade: r(0.85, 1) }));
  }
  return merge(parts, 0.15, 3);
}

/** A heap of boards and beams. */
export function woodClump(seed = 23) {
  const rnd = mulberry32(seed);
  const r = (a, b) => a + rnd() * (b - a);
  const parts = [];
  // boards and beams mostly lying the same way (as a wall or a crate falls), a few across them
  const lay = r(0, Math.PI);
  for (let i = 0; i < 11; i++) {
    const beam = i < 3;
    const across = i % 4 === 3;
    const len = r(0.6, 1);
    const g = beam ? board(len, 0.1, 0.1) : board(len, 0.035, r(0.1, 0.16));
    parts.push(place(g, rnd, { x: r(-0.25, 0.25), y: -0.42 + i * 0.035 + r(0, 0.04), z: r(-0.25, 0.25), ry: lay + (across ? Math.PI / 2 : 0) + r(-0.35, 0.35), rz: r(-0.25, 0.25), rx: r(-0.15, 0.15), shade: r(0.78, 1.05) }));
  }
  for (let i = 0; i < 5; i++) {
    const s = r(0.04, 0.07);
    parts.push(place(rock(rnd), rnd, { x: r(-0.4, 0.4), y: -0.46, z: r(-0.4, 0.4), sx: s * 2, sy: s, sz: s, ry: r(0, 3), shade: 0.9 }));
  }
  return merge(parts, -0.05, 1);
}

/** Crumpled sheet metal with a bent beam or two. */
export function metalClump(seed = 37) {
  const rnd = mulberry32(seed);
  const r = (a, b) => a + rnd() * (b - a);
  const parts = [];
  for (let i = 0; i < 5; i++) {
    parts.push(place(sheet(rnd), rnd, { x: r(-0.15, 0.15), y: -0.3 + i * 0.09, z: r(-0.15, 0.15), sx: r(0.8, 1), sz: 1, rx: -Math.PI / 2 + r(-0.7, 0.7), ry: r(0, Math.PI), rz: r(-0.4, 0.4), shade: r(0.85, 1.05) }));
  }
  for (let i = 0; i < 2; i++) {
    parts.push(place(board(1, 0.07, 0.07), rnd, { x: r(-0.2, 0.2), y: r(-0.2, 0), z: r(-0.2, 0.2), ry: r(0, Math.PI), rz: r(-0.5, 0.5), shade: 0.7 }));
  }
  return merge(parts, 0.15, 1);
}

/** A small flying chip of material (about 1 unit across). */
export function chipGeometry() {
  const rnd = mulberry32(5);
  return merge([place(rock(rnd), rnd, { sx: 0.5, sy: 0.38, sz: 0.45 })], 0.5, 1);
}

/** A thin flat shard: glass, sheet metal, a leaf or a wisp of straw, depending on its scale. */
export function shardGeometry() {
  const g = new THREE.BufferGeometry();
  const t = 0.04;
  // a flat triangle with a little thickness
  const a = [-0.5, 0, -0.4], b = [0.5, 0, -0.2], c = [-0.1, 0, 0.5];
  const up = (p) => [p[0], t, p[2]];
  const v = [a, b, c, up(a), up(c), up(b), a, up(a), up(b), a, up(b), b, b, up(b), up(c), b, up(c), c, c, up(c), up(a), c, up(a), a].flat();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

/** A tree top: a cluster of lumpy balls, darker underneath (fits the old 0.62-radius ball). */
export function canopyGeometry(seed = 3) {
  const rnd = mulberry32(seed);
  const r = (a, b) => a + rnd() * (b - a);
  const parts = [];
  // one rounder ball in the middle, smaller lumps round it (about as many triangles as the old ball)
  const spots = [[0, 0.05, 0, 0.5, 1], [0.32, -0.12, 0.1, 0.34, 0], [-0.3, -0.1, -0.12, 0.36, 0], [0.05, -0.15, -0.34, 0.32, 0], [-0.06, -0.12, 0.34, 0.33, 0]];
  for (const [x, y, z, s, detail] of spots) parts.push(place(rock(rnd, detail), rnd, { x, y, z, sx: s, sy: s * r(0.85, 1), sz: s, ry: r(0, 3), shade: r(0.9, 1.08) }));
  const geo = merge(parts, 0.5, 2);
  // the old ball was 1.24 across: keep the same size so trees still match their physics box
  geo.scale(1.24, 1.24, 1.24);
  return geo;
}

/**
 * A lump of broken concrete: a box with every corner sheared off at its own depth and angle, so
 * it has the uneven facets of a real break rather than the faces of a cube (convex, 44 triangles).
 */
function brokenChunk(r) {
  // each corner (sx, sy, sz) is cut by a plane through three points on its three edges
  const cut = [];
  const pt = (x, y, z) => [x * 0.5, y * 0.5, z * 0.5];
  const V = {}; // V[corner][axis] = point on the edge leaving that corner along axis
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const d = [r(0.18, 0.62), r(0.18, 0.62), r(0.18, 0.62)]; // how far along each edge (of 2) the cut starts
    V[`${sx}${sy}${sz}`] = [pt(sx - sx * d[0], sy, sz), pt(sx, sy - sy * d[1], sz), pt(sx, sy, sz - sz * d[2])];
    cut.push([sx, sy, sz]);
  }
  const tris = [];
  const tri = (a, b, c) => tris.push(...a, ...b, ...c);
  // the corner cuts: one triangle each, facing out
  for (const [sx, sy, sz] of cut) {
    const [a, b, c] = V[`${sx}${sy}${sz}`];
    if (sx * sy * sz > 0) tri(a, b, c); else tri(a, c, b);
  }
  // each face of the box becomes an octagon: the two cut points of each of its four corners
  const face = (axis, sgn) => {
    const o1 = (axis + 1) % 3, o2 = (axis + 2) % 3;
    const ring = [];
    for (const [s1, s2] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const c = [0, 0, 0];
      c[axis] = sgn; c[o1] = s1; c[o2] = s2;
      const pts = V[`${c[0]}${c[1]}${c[2]}`];
      // of that corner's three points, the two lying in this face (not the one along `axis`)
      ring.push(pts[s2 === s1 ? o1 : o2], pts[s2 === s1 ? o2 : o1]);
    }
    // order around the face, then fan-triangulate (the octagon is convex)
    const cen = [0, 0, 0];
    for (const q of ring) for (let k = 0; k < 3; k++) cen[k] += q[k] / ring.length;
    ring.sort((p, q) => Math.atan2(p[o2] - cen[o2], p[o1] - cen[o1]) - Math.atan2(q[o2] - cen[o2], q[o1] - cen[o1]));
    for (let i = 1; i < ring.length - 1; i++) {
      if (sgn > 0) tri(ring[0], ring[i], ring[i + 1]); else tri(ring[0], ring[i + 1], ring[i]);
    }
  };
  for (let axis = 0; axis < 3; axis++) { face(axis, 1); face(axis, -1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris, 3));
  // make sure every triangle faces outwards (the box is centred on the origin, and convex)
  const p = g.attributes.position;
  for (let t = 0; t < p.count; t += 3) {
    const ax = p.getX(t), ay = p.getY(t), az = p.getZ(t);
    const ux = p.getX(t + 1) - ax, uy = p.getY(t + 1) - ay, uz = p.getZ(t + 1) - az;
    const vx = p.getX(t + 2) - ax, vy = p.getY(t + 2) - ay, vz = p.getZ(t + 2) - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * ax + ny * ay + nz * az < 0) {
      const bx = p.getX(t + 1), by = p.getY(t + 1), bz = p.getZ(t + 1);
      p.setXYZ(t + 1, p.getX(t + 2), p.getY(t + 2), p.getZ(t + 2));
      p.setXYZ(t + 2, bx, by, bz);
    }
  }
  return g;
}

/**
 * One broken piece (fills the unit cube; render.js scales it to the piece's size):
 * 'stone' a chunk with uneven corners, 'wood' a plank with ragged ends, 'metal' a dented plate.
 * Kept to a few dozen triangles: a big collapse draws thousands of them.
 */
export function pieceGeometry(kind, seed = 41) {
  const rnd = mulberry32(seed);
  const r = (a, b) => a + rnd() * (b - a);
  let g;
  if (kind === 'metal') {
    g = new THREE.BoxGeometry(1, 1, 1, 3, 1, 3).toNonIndexed();
    const p = g.attributes.position;
    const dents = new Map();
    for (let i = 0; i < p.count; i++) {
      const k = `${p.getX(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
      if (!dents.has(k)) dents.set(k, Math.sin(p.getX(i) * 7 + 1) * 0.25 + Math.sin(p.getZ(i) * 9) * 0.2 + r(-0.15, 0.15));
      p.setY(i, p.getY(i) + dents.get(k));
    }
  } else if (kind === 'wood') {
    g = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
    const p = g.attributes.position;
    const corner = new Map();
    for (let i = 0; i < p.count; i++) {
      const k = `${Math.sign(p.getX(i))},${Math.sign(p.getY(i))},${Math.sign(p.getZ(i))}`;
      // ragged, slanted ends along x (the plank's length)
      if (!corner.has(k)) corner.set(k, r(-0.14, 0.04));
      p.setX(i, p.getX(i) * (1 + corner.get(k) * 2));
    }
  } else {
    g = brokenChunk(r);
  }
  return merge([place(g, rnd, { shade: 1 })], 0.5, kind === 'wood' ? 1 : 1.2);
}
