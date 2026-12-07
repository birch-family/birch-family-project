// Builds the map: a road grid with a city in the middle and farms/forests around it.
// Pure data (no three.js), seeded, so tests and every device get the same world.
//
// Everything breakable is a "block": an axis-aligned box with a material. Buildings are stacks of
// blocks; a block's `above` points at the block resting on it, so knocking one out drops the column.

import { MATERIALS } from './tuning.js';

export const SPACING = 64; // road centre to road centre
export const ROAD_HALF = 6; // two lanes, 6 m each side of the centre line
export const LANE = 3; // lane centre offset from the road centre
export const ROADS = 7; // roads at -7..7 × SPACING on both axes
export const CITY = 3; // lots -3..2 on both axes are city, the rest is countryside
export const BOUNDS = ROADS * SPACING + 20;
export const CELL = 4; // spatial-hash cell size
const CHUNK = 3.5; // building block size
const LOT_HALF = SPACING / 2 - ROAD_HALF; // 26: lot edge = road edge

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PALETTE = {
  brick: [0xa0523d, 0x8e4a3a, 0xb5651d, 0x9c6b4e, 0xc27c5a],
  concrete: [0xb8b4aa, 0x9fa3a6, 0xcfc8b8, 0x8c8f94, 0xd8d2c4],
  glass: [0x4f7ea8, 0x3d6b8f, 0x5f8fb5, 0x6a8caf, 0x46698a],
  wood: [0xb03a2e, 0x9b2d24, 0xc0392b],
  shop: [0xe8b04b, 0x6aa84f, 0x3d85c6, 0xe06666, 0x8e7cc3],
};

const key = (ix, iz) => (ix + 2048) * 4096 + (iz + 2048);

export function createWorld(seed = 7) {
  const rnd = mulberry32(seed);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const range = (a, b) => a + rnd() * (b - a);
  const irange = (a, b) => a + Math.floor(rnd() * (b - a + 1));

  const blocks = [];
  const buildings = [];
  const ramps = [];
  const parks = [];

  function addBlock(x, y, z, hx, hy, hz, mat, color, building = -1, floor = 0) {
    const m = MATERIALS[mat];
    blocks.push({
      x, y, z, hx, hy, hz, mat, color,
      strength: m.strength, mass: m.mass,
      above: -1, building, floor, alive: true,
      // debris state (only used once broken)
      vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0,
      active: false, delay: 0, sleepT: 0, q: 0,
    });
    return blocks.length - 1;
  }

  // A box building made of CHUNK-sized blocks, columns linked bottom to top.
  function addBuilding(cx, cz, nx, nz, floors, mat, colorFn) {
    const id = buildings.length;
    const b = { id, blocks: [], groundTotal: nx * nz, groundAlive: nx * nz, collapsed: false, cx, cz, mat };
    buildings.push(b);
    const h = CHUNK / 2;
    for (let i = 0; i < nx; i++) {
      for (let k = 0; k < nz; k++) {
        let below = -1;
        for (let f = 0; f < floors; f++) {
          const x = cx + (i - (nx - 1) / 2) * CHUNK;
          const z = cz + (k - (nz - 1) / 2) * CHUNK;
          const idx = addBlock(x, h + f * CHUNK, z, h, h, h, mat, colorFn(f, i, k), id, f);
          if (below >= 0) blocks[below].above = idx;
          below = idx;
          b.blocks.push(idx);
        }
      }
    }
    return b;
  }

  function addTree(x, z, scale = 1) {
    const t = addBlock(x, 1.5 * scale, z, 0.3 * scale, 1.5 * scale, 0.3 * scale, 'trunk', 0x6b4a2b);
    const green = pick([0x2e7d32, 0x388e3c, 0x1b5e20, 0x43a047]);
    const l = addBlock(x, (3 + 1.4) * scale, z, 1.5 * scale, 1.4 * scale, 1.5 * scale, 'leaves', green);
    blocks[t].above = l;
  }

  // A pyramid of small boxes (hay bales or crates): great to fly into.
  function addStack(x, z, rows, mat, along = 'x') {
    const w = mat === 'hay' ? 1.6 : 1.4;
    const h = mat === 'hay' ? 1.1 : 1.4;
    const colors = mat === 'hay' ? [0xd9b44a, 0xcfa53e, 0xe2c15e] : [0xa9743f, 0x95652f, 0xb98447];
    for (let r = 0; r < rows; r++) {
      const n = rows - r;
      for (let i = 0; i < n; i++) {
        const off = (i - (n - 1) / 2) * w;
        const bx = along === 'x' ? x + off : x;
        const bz = along === 'x' ? z : z + off;
        addBlock(bx, h / 2 + r * h, bz, w / 2 - 0.02, h / 2, w / 2 - 0.02, mat, pick(colors));
      }
    }
  }

  // A ramp rising from 0 to h along `axis` ('x'|'z') in direction `sign`.
  function addRamp(x, z, axis, sign, halfLen = 11, halfWid = 5, h = 5) {
    ramps.push({ x, z, axis, sign, halfLen, halfWid, h });
  }

  function addFenceLine(x0, z0, x1, z1) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / 3.5));
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const x = x0 + (x1 - x0) * t;
      const z = z0 + (z1 - z0) * t;
      addBlock(x, 0.55, z, alongX ? len / n / 2 - 0.05 : 0.08, 0.55, alongX ? 0.08 : len / n / 2 - 0.05, 'fence', 0xf1ede4);
    }
  }

  // ---------------------------------------------------------------- lots
  // Stunt park next to the spawn road: ramps and stacks to learn the jets on.
  const spawn = { x: LANE * -1, z: -300, yaw: 0 }; // on road x = 0, heading +z (towards downtown)
  const STUNT = new Set([key(0, -4), key(-1, -4)]);

  for (let i = -ROADS; i < ROADS; i++) {
    for (let j = -ROADS; j < ROADS; j++) {
      const cx = (i + 0.5) * SPACING;
      const cz = (j + 0.5) * SPACING;
      const city = i >= -CITY && i < CITY && j >= -CITY && j < CITY;
      if (STUNT.has(key(i, j))) {
        // one ramp each side of the spawn road, rising the way the car starts out facing (+z),
        // with something to smash on the far side
        const sx = i === 0 ? 1 : -1;
        addRamp(sx * 13, cz - 14, 'z', 1, 11, 5, i === 0 ? 3.5 : 5);
        addStack(sx * 13, cz + 16, i === 0 ? 3 : 4, i === 0 ? 'hay' : 'crate', 'x');
        addTree(sx * 40, cz - 10);
        addTree(sx * 46, cz + 12);
        parks.push({ x: cx, z: cz, half: LOT_HALF, kind: 'stunt' });
        continue;
      }
      if (city) cityLot(cx, cz);
      else countryLot(cx, cz);
    }
  }

  function cityLot(cx, cz) {
    const d = Math.hypot(cx, cz);
    const maxFloors = Math.round(3 + 11 * Math.exp(-((d / 140) ** 2)));
    if (rnd() < 0.1) {
      // a small park: trees and a ramp
      parks.push({ x: cx, z: cz, half: LOT_HALF, kind: 'park' });
      for (let n = 0; n < 8; n++) addTree(cx + range(-20, 20), cz + range(-20, 20), range(0.8, 1.2));
      addRamp(cx, cz, rnd() < 0.5 ? 'x' : 'z', rnd() < 0.5 ? 1 : -1, 9, 4.5, 3.5);
    } else {
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          if (rnd() < 0.12) continue;
          const nx = irange(2, 4);
          const nz = irange(2, 4);
          const floors = irange(2, Math.max(2, maxFloors));
          const bx = cx + sx * 12.5 + range(-1, 1);
          const bz = cz + sz * 12.5 + range(-1, 1);
          let mat; let colorFn;
          if (floors >= 8) {
            mat = 'glass';
            const base = pick(PALETTE.glass);
            const trim = pick(PALETTE.concrete);
            colorFn = (f) => (f % 3 === 2 ? trim : base);
          } else if (floors <= 2 && rnd() < 0.5) {
            mat = 'wood';
            const c = pick(PALETTE.shop);
            colorFn = () => c;
          } else {
            mat = rnd() < 0.5 ? 'brick' : 'concrete';
            const c = pick(PALETTE[mat]);
            colorFn = (f, i, k) => ((f + i + k) % 4 === 0 ? shade(c, 0.88) : c);
          }
          addBuilding(bx, bz, nx, nz, floors, mat, colorFn);
        }
      }
    }
    // street lamps along the lot edges
    for (let s = -1; s <= 1; s += 2) {
      for (const t of [-16, 0, 16]) {
        addBlock(cx + t, 2.5, cz + s * (LOT_HALF - 1), 0.15, 2.5, 0.15, 'lamp', 0x5f6368);
        addBlock(cx + s * (LOT_HALF - 1), 2.5, cz + t + 8, 0.15, 2.5, 0.15, 'lamp', 0x5f6368);
      }
    }
  }

  function countryLot(cx, cz) {
    const r = rnd();
    if (r < 0.3) {
      // field with hay stacks
      const n = irange(1, 3);
      for (let k = 0; k < n; k++) addStack(cx + range(-15, 15), cz + range(-15, 15), irange(2, 4), 'hay', rnd() < 0.5 ? 'x' : 'z');
    } else if (r < 0.5) {
      // farm: barn, silo, fence
      const red = pick(PALETTE.wood);
      addBuilding(cx + range(-6, 6), cz + range(-6, 0), 4, 5, 2, 'wood', (f) => (f === 1 ? shade(red, 0.85) : red));
      addBuilding(cx + 14, cz + 14, 2, 2, 5, 'metal', (f) => (f % 2 ? 0xb0b7bd : 0xc9ced2));
      addFenceLine(cx - 22, cz + 22, cx + 6, cz + 22);
      addFenceLine(cx - 22, cz - 22, cx + 22, cz - 22);
      addStack(cx - 14, cz + 12, 3, 'hay');
    } else if (r < 0.82) {
      // forest
      const n = irange(10, 18);
      for (let k = 0; k < n; k++) addTree(cx + range(-23, 23), cz + range(-23, 23), range(0.8, 1.4));
    } else {
      // jump field: a ramp aimed at a crate stack
      const axis = rnd() < 0.5 ? 'x' : 'z';
      const sign = rnd() < 0.5 ? 1 : -1;
      const ax = axis === 'x' ? cx - sign * 8 : cx;
      const az = axis === 'z' ? cz - sign * 8 : cz;
      addRamp(ax, az, axis, sign, 11, 5, range(4, 6));
      const fx = axis === 'x' ? cx + sign * 18 : cx;
      const fz = axis === 'z' ? cz + sign * 18 : cz;
      addStack(fx, fz, 3, 'crate', axis === 'x' ? 'z' : 'x');
    }
  }

  return indexWorld({ seed, blocks, buildings, ramps, parks, spawn, bounds: BOUNDS });
}

/** Adds the lookup tables physics needs (block spatial hash, ramps by lot). Exported for tests. */
export function indexWorld(world) {
  const { blocks, ramps } = world;
  blocks.forEach((b, i) => { b.i = i; b.x0 = b.x; b.y0 = b.y; b.z0 = b.z; });
  const hash = new Map();
  blocks.forEach((b, idx) => {
    const x0 = Math.floor((b.x - b.hx) / CELL), x1 = Math.floor((b.x + b.hx) / CELL);
    const z0 = Math.floor((b.z - b.hz) / CELL), z1 = Math.floor((b.z + b.hz) / CELL);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const k = key(ix, iz);
        let list = hash.get(k);
        if (!list) hash.set(k, (list = []));
        list.push(idx);
      }
    }
  });

  // ramps by lot, so height lookups stay cheap
  const rampLots = new Map();
  for (const r of ramps) {
    const k = key(Math.floor(r.x / SPACING), Math.floor(r.z / SPACING));
    if (!rampLots.has(k)) rampLots.set(k, []);
    rampLots.get(k).push(r);
  }

  world.hash = hash;
  world.rampLots = rampLots;
  return world;
}

export function shade(hex, f) {
  const r = Math.min(255, Math.round(((hex >> 16) & 255) * f));
  const g = Math.min(255, Math.round(((hex >> 8) & 255) * f));
  const b = Math.min(255, Math.round((hex & 255) * f));
  return (r << 16) | (g << 8) | b;
}

export function cellKey(ix, iz) {
  return key(ix, iz);
}

/** Ground height at (x, z): 0 except on ramps. */
export function rampHeight(world, x, z) {
  const list = world.rampLots.get(key(Math.floor(x / SPACING), Math.floor(z / SPACING)));
  if (!list) return 0;
  let h = 0;
  for (const r of list) {
    const along = r.axis === 'x' ? (x - r.x) * r.sign : (z - r.z) * r.sign;
    const across = r.axis === 'x' ? z - r.z : x - r.x;
    if (along < -r.halfLen || along > r.halfLen || across < -r.halfWid || across > r.halfWid) continue;
    h = Math.max(h, (r.h * (along + r.halfLen)) / (2 * r.halfLen));
  }
  return h;
}

/** True if (x, z) is on the paved road grid (used by tests and traffic spawning). */
export function onRoad(x, z) {
  const near = (v) => Math.abs(v - Math.round(v / SPACING) * SPACING) <= ROAD_HALF;
  const inside = (v) => Math.abs(v) <= ROADS * SPACING + ROAD_HALF;
  return inside(x) && inside(z) && (near(x) || near(z));
}
