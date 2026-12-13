// Shattering: a broken block becomes a handful of real pieces that tumble, bounce off the ground,
// walls and each other, pile up, settle on a flat face, and get shoved around by any car that
// drives into them. Pure JS (no DOM, no three.js), tested by node.
//
// Pieces live in fixed-size typed arrays (one slot per piece), so a big collapse allocates nothing.
// Which slots are moving is kept in a list; resting ones are in a spatial hash so moving pieces can
// land on them. The newest pieces push the oldest resting ones out when the pool is full.
// Pieces are only for show and feel on this device: they never break blocks or score points, so
// players in an online party don't need to agree on them.

export const KINDS = ['stone', 'wood', 'metal'];
const KIND_INDEX = { stone: 0, wood: 1, metal: 2 };
const DENSITY = [1600, 600, 900]; // kg per m³ of piece (they're rough chunks, not solid stone)
// a building storey is mostly air: the pieces together hold this share of the block's volume
const FILL = [0.2, 0.2, 0.1];

const HASH = 8192; // buckets
const MASK = HASH - 1;
const CELL = 1.25; // m
const SLEEP_AFTER = 0.25; // s between stillness checks
const BOUNCE = 0.22;

/** Pool of pieces. `max` is the most the arrays can hold; setFragmentLevel picks how many are used. */
export function createFragments(max = 4000, seed = 1) {
  const f32 = () => new Float32Array(max);
  const F = {
    max,
    cap: max, // slots in use at this quality level
    maxAwake: 600, // moving at once; past this the oldest movers settle where they are
    perBlock: 10, // most pieces one block breaks into
    x: f32(), y: f32(), z: f32(), vx: f32(), vy: f32(), vz: f32(),
    qx: f32(), qy: f32(), qz: f32(), qw: f32(), wx: f32(), wy: f32(), wz: f32(),
    hx: f32(), hy: f32(), hz: f32(), r: f32(), m: f32(), sleepT: f32(),
    ey: f32(), // vertical half-extent at the current tilt (kept from the last step)
    px: f32(), py: f32(), pz: f32(), // where it was at the last stillness check
    kind: new Uint8Array(max),
    group: new Int32Array(max), // pieces of one block share a group (they start touching)
    groupT: new Int32Array(max), // the step they were made on
    groups: 0,
    tick: 0,
    color: new Uint32Array(max),
    state: new Uint8Array(max), // 0 free, 1 moving, 2 resting
    born: new Float64Array(max), // spawn order (oldest are recycled first)
    contact: new Uint8Array(max),
    awake: new Int32Array(max),
    awakeAt: new Int32Array(max).fill(-1), // each moving piece's place in `awake`
    nAwake: 0,
    used: 0, // highest slot ever used + 1
    serial: 0,
    next: 0, // where the search for a slot starts (round robin = oldest first)
    headA: new Int32Array(HASH).fill(-1), nextA: new Int32Array(max).fill(-1), // moving pieces
    headS: new Int32Array(HASH).fill(-1), nextS: new Int32Array(max).fill(-1), // resting pieces
    sleepDirty: false,
    settleMiss: false,
    // for the renderer (only filled when track is on): slots that appeared, and slots that came
    // to rest (their final pose has to be drawn once)
    track: false,
    spawned: [],
    settled: [],
    rnd: mulberry32(seed),
    tmp: new Float64Array(64 * 6), // splitting scratch: boxes as [cx, cy, cz, hx, hy, hz]
  };
  return F;
}

/** Graphics level: how many pieces may exist, move at once, and come from one block. */
export function setFragmentLevel(F, { cap = F.max, awake = 600, perBlock = 10 } = {}) {
  F.cap = Math.max(16, Math.min(F.max, cap));
  F.maxAwake = Math.max(8, Math.min(F.cap, awake));
  F.perBlock = Math.max(2, Math.min(64, perBlock));
}

export function clearFragments(F) {
  F.state.fill(0);
  F.nAwake = 0;
  F.used = 0;
  F.next = 0;
  F.headA.fill(-1);
  F.headS.fill(-1);
  F.sleepDirty = false;
  F.spawned.length = 0;
  F.settled.length = 0;
}

export const kindIndex = (k) => KIND_INDEX[k] ?? 0;

/**
 * Break box `b` (x, y, z, hx, hy, hz, optional rx/ry/rz) into pieces of `kind` ('stone', 'wood',
 * 'metal'), flying with the block's velocity plus a burst outwards that grows with `impact` (m/s).
 * Returns how many pieces were made (0 when nothing could be: the caller keeps the block whole).
 */
export function shatter(F, b, kind, color, vx, vy, vz, impact = 0) {
  const k = kindIndex(kind);
  let want = piecesFor(F, b, k);
  // room to move: fewer pieces first; then the oldest movers that are already lying on something
  // stop (never one in mid-air); if there's still no room, the block stays whole for now
  let room = F.maxAwake - F.nAwake;
  if (room < 3) room += settleOldest(F, 3 - room);
  if (room < 2) return 0;
  want = Math.min(want, room);
  const n = split(F, b, k, want);
  if (n < 2) return 0;
  // the block's own tilt (a falling storey may be turning)
  const q = eulerToQuat(b.rx || 0, b.ry || 0, b.rz || 0);
  const spread = 1.2 + impact * 0.12;
  const spin = 2 + impact * 0.25;
  const fill = Math.cbrt(FILL[k]); // per-axis shrink so the pieces hold FILL of the volume
  let made = 0;
  F.groups += 1;
  for (let p = 0; p < n; p++) {
    const s = slot(F);
    if (s < 0) break;
    const o = p * 6;
    const lx = F.tmp[o], ly = F.tmp[o + 1], lz = F.tmp[o + 2];
    // local offset -> world (rotate by q)
    const [wx, wy, wz] = rotate(q, lx, ly, lz);
    F.x[s] = b.x + wx; F.y[s] = b.y + wy; F.z[s] = b.z + wz;
    // each side its own size, so no two pieces are the same shape
    let hx = F.tmp[o + 3] * fill * (0.7 + F.rnd() * 0.45);
    let hy = F.tmp[o + 4] * fill * (0.7 + F.rnd() * 0.45);
    let hz = F.tmp[o + 5] * fill * (0.7 + F.rnd() * 0.45);
    if (k === 0 && F.rnd() < 0.4) {
      // a broken-off slab: thinner one way, wider the other two
      if (hy <= hx && hy <= hz) { hy *= 0.5; hx *= 1.2; hz *= 1.2; }
      else if (hx <= hz) { hx *= 0.5; hy *= 1.2; hz *= 1.2; }
      else { hz *= 0.5; hx *= 1.2; hy *= 1.2; }
    }
    if (k === 2) {
      // metal: crumpled sheets, thin one way
      const t = Math.max(0.05, Math.min(hx, hy, hz) * 0.25);
      if (hy <= hx && hy <= hz) { hy = t; hx = Math.max(hx, 0.25); hz = Math.max(hz, 0.25); }
      else if (hx <= hz) { hx = t; hy = Math.max(hy, 0.25); hz = Math.max(hz, 0.25); }
      else { hz = t; hx = Math.max(hx, 0.25); hy = Math.max(hy, 0.25); }
    }
    hx = Math.max(0.08, hx); hy = Math.max(0.06, hy); hz = Math.max(0.08, hz);
    F.hx[s] = hx; F.hy[s] = hy; F.hz[s] = hz;
    F.r[s] = Math.cbrt(hx * hy * hz) * 1.05;
    F.m[s] = 8 * hx * hy * hz * DENSITY[k];
    const d = Math.hypot(wx, wy, wz) || 1;
    F.vx[s] = vx + (wx / d) * spread * (0.4 + F.rnd()) + (F.rnd() - 0.5) * spread;
    F.vy[s] = vy + Math.max(0, wy / d) * spread * 0.6 + F.rnd() * spread * 0.5;
    F.vz[s] = vz + (wz / d) * spread * (0.4 + F.rnd()) + (F.rnd() - 0.5) * spread;
    // start with the block's tilt plus a random turn, spinning
    const r = randomQuat(F.rnd);
    const qq = mul(q, r);
    // pieces keep the block's look only loosely: a random turn (they're rubble now)
    F.qx[s] = qq[0]; F.qy[s] = qq[1]; F.qz[s] = qq[2]; F.qw[s] = qq[3];
    F.wx[s] = (F.rnd() - 0.5) * spin * 2; F.wy[s] = (F.rnd() - 0.5) * spin * 2; F.wz[s] = (F.rnd() - 0.5) * spin * 2;
    F.kind[s] = k;
    F.group[s] = F.groups;
    F.groupT[s] = F.tick;
    F.color[s] = shade(color, 0.8 + F.rnd() * 0.3);
    F.sleepT[s] = 0;
    F.px[s] = 1e9;
    F.contact[s] = 0;
    F.ey[s] = hy;
    F.state[s] = 1;
    F.born[s] = ++F.serial;
    addAwake(F, s);
    if (F.track) F.spawned.push(s);
    made += 1;
  }
  return made;
}

// How many pieces a block of this size breaks into (big storeys more, small crates fewer).
function piecesFor(F, b, k) {
  const vol = 8 * b.hx * b.hy * b.hz;
  const piece = k === 1 ? 0.18 : 0.35; // m³ per piece before the cap
  return Math.max(2, Math.min(F.perBlock, Math.round(vol / piece)));
}

/**
 * Cut the block into `n` boxes: split the biggest one at a random point across its longest side
 * (for wood, across a short side, so it ends up as planks). Results in F.tmp, as local offsets.
 */
function split(F, b, k, n) {
  n = Math.min(n, 64);
  const t = F.tmp;
  t[0] = 0; t[1] = 0; t[2] = 0; t[3] = b.hx; t[4] = b.hy; t[5] = b.hz;
  let count = 1;
  while (count < n) {
    // biggest box
    let big = 0, bigV = -1;
    for (let i = 0; i < count; i++) {
      const v = t[i * 6 + 3] * t[i * 6 + 4] * t[i * 6 + 5];
      if (v > bigV) { bigV = v; big = i; }
    }
    const o = big * 6;
    const h = [t[o + 3], t[o + 4], t[o + 5]];
    let axis;
    if (k === 1) {
      // planks: cut along the length, so keep the longest side whole
      const long = h[0] >= h[1] && h[0] >= h[2] ? 0 : h[1] >= h[2] ? 1 : 2;
      const a = (long + 1) % 3, c = (long + 2) % 3;
      axis = h[a] >= h[c] ? a : c;
    } else {
      axis = h[0] >= h[1] && h[0] >= h[2] ? 0 : h[1] >= h[2] ? 1 : 2;
    }
    const cut = 0.16 + F.rnd() * 0.68; // share of the box on the low side (some big chunks, some small)
    const full = h[axis] * 2;
    const lowH = (full * cut) / 2, highH = (full * (1 - cut)) / 2;
    const c0 = t[o + axis] - h[axis];
    const n6 = count * 6;
    for (let j = 0; j < 6; j++) t[n6 + j] = t[o + j];
    t[o + 3 + axis] = lowH;
    t[o + axis] = c0 + lowH;
    t[n6 + 3 + axis] = highH;
    t[n6 + axis] = c0 + full * cut + highH;
    count += 1;
  }
  return count;
}

// A slot for a new piece: a free one, or else the oldest resting one (round robin).
function slot(F) {
  for (let tries = 0; tries < F.cap; tries++) {
    const s = F.next;
    F.next = (F.next + 1) % F.cap;
    if (F.state[s] === 0) { if (s >= F.used) F.used = s + 1; return s; }
    if (F.state[s] === 2) {
      F.state[s] = 0;
      F.sleepDirty = true;
      return s;
    }
  }
  return -1;
}

function addAwake(F, s) { F.awakeAt[s] = F.nAwake; F.awake[F.nAwake++] = s; }
function removeAwakeAt(F, i) {
  const s = F.awake[i];
  const last = F.awake[--F.nAwake];
  F.awake[i] = last;
  F.awakeAt[last] = i;
  F.awakeAt[s] = -1;
  return s;
}

// Too many pieces moving: the oldest ones that are lying on something stop where they are.
// Slots are handed out in turn, so the oldest movers sit just after the next free one.
// Returns how many were stopped.
function settleOldest(F, count) {
  if (F.settleMiss) return 0; // already looked this step and found none
  let p = F.next;
  let done = 0;
  for (let tries = 0; tries < F.cap && done < count; tries++, p = (p + 1) % F.cap) {
    if (F.state[p] !== 1 || !F.contact[p]) continue;
    removeAwakeAt(F, F.awakeAt[p]);
    toRest(F, p);
    done += 1;
  }
  if (done < count) F.settleMiss = true;
  return done;
}

/**
 * Advance every moving piece. env: { gravity, groundAt(x, z), forBlocksNear(x, z, r, fn(b)),
 * kickers: [{ x, z, vx, vz, y, h, r, mass, onKick(share) }] (cars that shove pieces aside) }.
 */
export function stepFragments(F, dt, env) {
  F.settleMiss = false;
  F.tick += 1;
  if (F.nAwake === 0 && !env.kickers.length) return;
  if (F.sleepDirty) rebuildRest(F);
  // moving pieces into their hash
  const headA = F.headA;
  for (let i = 0; i < F.nAwake; i++) {
    const s = F.awake[i];
    const h = bucket(F.x[s], F.z[s]);
    F.nextA[s] = headA[h];
    headA[h] = s;
  }
  // cars shove pieces (moving and resting) out of the way
  for (const c of env.kickers) kick(F, c);

  const g = env.gravity;
  for (let i = 0; i < F.nAwake; i++) {
    const s = F.awake[i];
    F.vy[s] -= g * dt;
    F.x[s] += F.vx[s] * dt;
    F.y[s] += F.vy[s] * dt;
    F.z[s] += F.vz[s] * dt;
    spinStep(F, s, dt);
    F.contact[s] = 0;
    // how far the tilted box reaches down
    const qx = F.qx[s], qy = F.qy[s], qz = F.qz[s], qw = F.qw[s];
    const r10 = 2 * (qx * qy + qz * qw), r11 = 1 - 2 * (qx * qx + qz * qz), r12 = 2 * (qy * qz - qx * qw);
    const ey = Math.abs(r10) * F.hx[s] + Math.abs(r11) * F.hy[s] + Math.abs(r12) * F.hz[s];
    F.ey[s] = ey;
    // ground
    const gy = env.groundAt(F.x[s], F.z[s]);
    if (F.y[s] - ey < gy + 0.03) {
      if (F.y[s] - ey < gy) F.y[s] = gy + ey;
      hitFloor(F, s, dt);
    }
    // unbroken blocks: land on roofs, bounce off walls
    collideBlocks(F, s, env, ey);
  }
  // pieces against pieces
  for (let i = 0; i < F.nAwake; i++) collidePieces(F, F.awake[i]);
  headA.fill(-1); // rebuilt next step

  // settle the slow ones
  for (let i = F.nAwake - 1; i >= 0; i--) {
    const s = F.awake[i];
    const v2 = F.vx[s] * F.vx[s] + F.vy[s] * F.vy[s] + F.vz[s] * F.vz[s];
    const w2 = F.wx[s] * F.wx[s] + F.wy[s] * F.wy[s] + F.wz[s] * F.wz[s];
    // tip over onto the nearest flat face as it slows
    if (F.contact[s] && v2 < 2 && w2 < 9) {
      level(F, s, Math.min(1, dt * (F.contact[s] === 1 ? 8 : 3)));
      // rolling friction: a slow piece on the ground stops turning
      F.wx[s] *= 0.85; F.wy[s] *= 0.85; F.wz[s] *= 0.85;
    }
    // asleep once it has hardly moved for a moment (wedged pieces jiggle, but go nowhere)
    F.sleepT[s] += dt;
    if (F.sleepT[s] >= SLEEP_AFTER) {
      const dx = F.x[s] - F.px[s], dy = F.y[s] - F.py[s], dz = F.z[s] - F.pz[s];
      if (dx * dx + dy * dy + dz * dz < 0.0025 && w2 < 9) {
        removeAwakeAt(F, i);
        toRest(F, s);
        continue;
      }
      F.sleepT[s] = 0;
      F.px[s] = F.x[s]; F.py[s] = F.y[s]; F.pz[s] = F.z[s];
    }
    if (F.y[s] < -50) { removeAwakeAt(F, i); F.state[s] = 0; if (F.track) F.settled.push(s); }
  }
}

function hitFloor(F, s, dt) {
  F.contact[s] = 1;
  if (F.vy[s] < 0) F.vy[s] = -F.vy[s] * BOUNCE;
  if (F.vy[s] < 0.7) F.vy[s] = 0;
  // scrape: friction slows it and turns sliding into rolling
  const fr = Math.exp(-dt * 7);
  F.vx[s] *= fr; F.vz[s] *= fr;
  const wd = Math.exp(-dt * 5);
  F.wx[s] = F.wx[s] * wd + F.vz[s] * dt * 6 / Math.max(0.2, F.r[s]);
  F.wz[s] = F.wz[s] * wd - F.vx[s] * dt * 6 / Math.max(0.2, F.r[s]);
  F.wy[s] *= wd;
}

function collideBlocks(F, s, env, ey) {
  const qx = F.qx[s], qy = F.qy[s], qz = F.qz[s], qw = F.qw[s];
  const r00 = 1 - 2 * (qy * qy + qz * qz), r01 = 2 * (qx * qy - qz * qw), r02 = 2 * (qx * qz + qy * qw);
  const r20 = 2 * (qx * qz - qy * qw), r21 = 2 * (qy * qz + qx * qw), r22 = 1 - 2 * (qx * qx + qy * qy);
  const ex = Math.abs(r00) * F.hx[s] + Math.abs(r01) * F.hy[s] + Math.abs(r02) * F.hz[s];
  const ez = Math.abs(r20) * F.hx[s] + Math.abs(r21) * F.hy[s] + Math.abs(r22) * F.hz[s];
  env.forBlocksNear(F.x[s], F.z[s], Math.max(ex, ez), (b) => {
    const ox = ex + b.hx - Math.abs(F.x[s] - b.x);
    const oy = ey + b.hy - Math.abs(F.y[s] - b.y);
    const oz = ez + b.hz - Math.abs(F.z[s] - b.z);
    if (ox <= 0 || oy <= 0 || oz <= 0) return;
    if (oy <= ox && oy <= oz) {
      const sg = Math.sign(F.y[s] - b.y) || 1;
      F.y[s] += sg * oy;
      if (sg > 0) { F.contact[s] = 1; if (F.vy[s] < 0) { F.vy[s] = -F.vy[s] * BOUNCE; if (F.vy[s] < 0.7) F.vy[s] = 0; } F.vx[s] *= 0.96; F.vz[s] *= 0.96; }
      else if (F.vy[s] > 0) F.vy[s] = -F.vy[s] * BOUNCE;
    } else if (ox <= oz) {
      const sg = Math.sign(F.x[s] - b.x) || 1;
      F.x[s] += sg * ox;
      if (F.vx[s] * sg < 0) F.vx[s] = -F.vx[s] * 0.3;
    } else {
      const sg = Math.sign(F.z[s] - b.z) || 1;
      F.z[s] += sg * oz;
      if (F.vz[s] * sg < 0) F.vz[s] = -F.vz[s] * 0.3;
    }
  });
}

// Piece s (moving) against other moving pieces (each pair once) and resting ones.
function collidePieces(F, s) {
  const cx = Math.floor(F.x[s] / CELL), cz = Math.floor(F.z[s] / CELL);
  for (let ix = cx - 1; ix <= cx + 1; ix++) {
    for (let iz = cz - 1; iz <= cz + 1; iz++) {
      const h = hashCell(ix, iz);
      for (let o = F.headA[h]; o >= 0; o = F.nextA[o]) if (o > s) contact(F, s, o, false);
      for (let o = F.headS[h]; o >= 0; o = F.nextS[o]) if (F.state[o] === 2) contact(F, s, o, true);
    }
  }
}

function contact(F, a, b, bResting) {
  // pieces of the same block start packed together: let them fly apart before they collide
  if (F.group[a] === F.group[b] && F.tick - F.groupT[a] < 12) return;
  const dx = F.x[a] - F.x[b], dy = F.y[a] - F.y[b], dz = F.z[a] - F.z[b];
  const rr = F.r[a] + F.r[b];
  const d2 = dx * dx + dy * dy + dz * dz;
  const skin = rr + 0.04;
  if (d2 >= skin * skin || d2 < 1e-10) return;
  const d = Math.sqrt(d2);
  const nx = dx / d, ny = dy / d, nz = dz / d;
  if (d >= rr) {
    // just touching: sitting on the other one (counts as support, no push)
    if (ny > 0.45 && F.vy[a] <= 0 && F.vy[a] > -1.5) { F.contact[a] ||= 2; F.vy[a] = 0; }
    else if (ny < -0.45 && F.vy[b] <= 0 && F.vy[b] > -1.5 && !bResting) { F.contact[b] ||= 2; F.vy[b] = 0; }
    return;
  }
  const pen = Math.min(rr - d, 0.25); // deep overlaps come apart over a few steps, not in one jump
  const vn = (F.vx[a] - F.vx[b]) * nx + (F.vy[a] - F.vy[b]) * ny + (F.vz[a] - F.vz[b]) * nz;
  if (bResting) {
    if (vn < -4) {
      // a hard hit knocks the resting piece loose
      wakeUp(F, b);
      bResting = false;
    } else if (ny > 0.5) {
      // landing on a pile: rubble is rough and catches, so it sits where it lands (pushed up,
      // not sideways) and heaps build up instead of rolling flat like marbles
      F.y[a] += Math.min(pen / ny, 0.25);
      if (F.vy[a] < 0) { F.vy[a] = -F.vy[a] * BOUNCE; if (F.vy[a] < 0.7) F.vy[a] = 0; }
      F.contact[a] ||= 2;
      F.vx[a] *= 0.6; F.vz[a] *= 0.6;
      F.wx[a] *= 0.7; F.wz[a] *= 0.7;
      return;
    } else {
      F.x[a] += nx * pen; F.y[a] += ny * pen; F.z[a] += nz * pen;
      if (vn < 0) {
        F.vx[a] -= (1 + BOUNCE) * vn * nx; F.vy[a] -= (1 + BOUNCE) * vn * ny; F.vz[a] -= (1 + BOUNCE) * vn * nz;
        F.vx[a] *= 0.92; F.vz[a] *= 0.92;
      }
      if (ny > 0.3) {
        // resting on rubble: rough, so heaps hold their shape instead of sliding flat
        F.contact[a] ||= 2;
        if (Math.abs(F.vy[a]) < 0.7) F.vy[a] = 0;
        F.vx[a] *= 0.6; F.vz[a] *= 0.6;
        F.wx[a] *= 0.7; F.wz[a] *= 0.7;
      }
      return;
    }
  }
  const ma = F.m[a], mb = F.m[b], tot = ma + mb;
  const sa = mb / tot, sb = ma / tot;
  F.x[a] += nx * pen * sa; F.y[a] += ny * pen * sa; F.z[a] += nz * pen * sa;
  F.x[b] -= nx * pen * sb; F.y[b] -= ny * pen * sb; F.z[b] -= nz * pen * sb;
  if (vn < 0) {
    const j = -(1 + BOUNCE) * vn;
    F.vx[a] += j * nx * sa; F.vy[a] += j * ny * sa; F.vz[a] += j * nz * sa;
    F.vx[b] -= j * nx * sb; F.vy[b] -= j * ny * sb; F.vz[b] -= j * nz * sb;
  }
  if (ny > 0.45 || ny < -0.45) {
    // one on top of the other: friction between them
    const top = ny > 0 ? a : b;
    F.contact[top] ||= 2;
    const rvx = F.vx[a] - F.vx[b], rvz = F.vz[a] - F.vz[b];
    F.vx[a] -= rvx * 0.25 * sa; F.vz[a] -= rvz * 0.25 * sa;
    F.vx[b] += rvx * 0.25 * sb; F.vz[b] += rvz * 0.25 * sb;
  }
}

function wakeUp(F, s) {
  if (F.state[s] !== 2) return;
  F.state[s] = 1;
  F.sleepT[s] = 0;
  addAwake(F, s);
  F.sleepDirty = true;
  if (F.nAwake > F.maxAwake) settleOldest(F, F.nAwake - F.maxAwake);
}

// A car (or a traffic car) drives into pieces: they fly off ahead and to the side of it.
function kick(F, c) {
  const reach = c.r + 1.2;
  const x0 = Math.floor((c.x - reach) / CELL), x1 = Math.floor((c.x + reach) / CELL);
  const z0 = Math.floor((c.z - reach) / CELL), z1 = Math.floor((c.z + reach) / CELL);
  const speed = Math.hypot(c.vx, c.vz);
  let slow = 0;
  for (let ix = x0; ix <= x1; ix++) {
    for (let iz = z0; iz <= z1; iz++) {
      const h = hashCell(ix, iz);
      for (let pass = 0; pass < 2; pass++) {
        for (let s = pass ? F.headS[h] : F.headA[h]; s >= 0; s = pass ? F.nextS[s] : F.nextA[s]) {
          if (F.state[s] === 0 || (pass === 1 && F.state[s] !== 2)) continue;
          const dx = F.x[s] - c.x, dz = F.z[s] - c.z;
          const rr = c.r + F.r[s];
          if (dx * dx + dz * dz > rr * rr) continue;
          if (F.y[s] - F.ey[s] > c.y + c.h || F.y[s] + F.ey[s] < c.y) continue;
          const dist = Math.hypot(dx, dz) || 1;
          const nx = dx / dist, nz = dz / dist;
          const rel = (c.vx - F.vx[s]) * nx + (c.vz - F.vz[s]) * nz;
          // push it out of the car either way
          const pen = rr - dist;
          F.x[s] += nx * pen; F.z[s] += nz * pen;
          if (rel <= 0.5) continue;
          if (F.state[s] === 2) wakeUp(F, s);
          const k = 0.75 + F.rnd() * 0.45;
          F.vx[s] = c.vx * k + nx * (1.5 + rel * 0.25);
          F.vz[s] = c.vz * k + nz * (1.5 + rel * 0.25);
          F.vy[s] = Math.max(F.vy[s], 1 + speed * (0.08 + F.rnd() * 0.12));
          F.wx[s] += (F.rnd() - 0.5) * (4 + speed * 0.4);
          F.wz[s] += (F.rnd() - 0.5) * (4 + speed * 0.4);
          F.sleepT[s] = 0;
          slow += (F.m[s] / (c.mass + F.m[s])) * 0.08;
        }
      }
    }
  }
  if (slow > 0 && c.onKick) c.onKick(Math.min(0.03, slow));
}

function toRest(F, s) {
  // flat on the ground; on a pile it keeps some of its tilt, so heaps look heaped, not stacked
  level(F, s, F.contact[s] === 2 ? 0.4 : 1);
  const qx = F.qx[s], qy = F.qy[s], qz = F.qz[s], qw = F.qw[s];
  F.ey[s] = Math.abs(2 * (qx * qy + qz * qw)) * F.hx[s] + Math.abs(1 - 2 * (qx * qx + qz * qz)) * F.hy[s] + Math.abs(2 * (qy * qz - qx * qw)) * F.hz[s];
  F.vx[s] = F.vy[s] = F.vz[s] = 0;
  F.wx[s] = F.wy[s] = F.wz[s] = 0;
  F.state[s] = 2;
  F.sleepT[s] = 0;
  F.sleepDirty = true;
  if (F.track) F.settled.push(s);
}

function rebuildRest(F) {
  F.headS.fill(-1);
  for (let s = 0; s < F.used; s++) {
    if (F.state[s] !== 2) continue;
    const h = bucket(F.x[s], F.z[s]);
    F.nextS[s] = F.headS[h];
    F.headS[h] = s;
  }
  F.sleepDirty = false;
}

// Turn piece s by `amount` (0..1) of the way towards lying flat on its nearest face.
function level(F, s, amount) {
  const qx = F.qx[s], qy = F.qy[s], qz = F.qz[s], qw = F.qw[s];
  // world-up component of each local axis (row 1 of the rotation matrix)
  const u = [2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw)];
  let j = 0;
  if (Math.abs(u[1]) > Math.abs(u[j])) j = 1;
  if (Math.abs(u[2]) > Math.abs(u[j])) j = 2;
  // standing on a small end (a plank or slab on edge): it topples the way it leans instead
  const h0 = F.hx[s], h1 = F.hy[s], h2 = F.hz[s];
  const hj = j === 0 ? h0 : j === 1 ? h1 : h2;
  const a = (j + 1) % 3, c = (j + 2) % 3;
  const ha = a === 0 ? h0 : a === 1 ? h1 : h2, hc = c === 0 ? h0 : c === 1 ? h1 : h2;
  const okA = ha * 1.4 < hj, okC = hc * 1.4 < hj;
  if (okA && (!okC || Math.abs(u[a]) >= Math.abs(u[c]))) j = a;
  else if (okC) j = c;
  // that local axis in world space (column j)
  let vx, vy, vz;
  if (j === 0) { vx = 1 - 2 * (qy * qy + qz * qz); vy = u[0]; vz = 2 * (qx * qz - qy * qw); }
  else if (j === 1) { vx = 2 * (qx * qy - qz * qw); vy = u[1]; vz = 2 * (qy * qz + qx * qw); }
  else { vx = 2 * (qx * qz + qy * qw); vy = u[2]; vz = 1 - 2 * (qx * qx + qy * qy); }
  if (vy < 0) { vx = -vx; vy = -vy; vz = -vz; }
  // shortest turn taking v to straight up: axis v × up = (-vz, 0, vx), w = 1 + v·up
  let cx = -vz * amount, cz = vx * amount, cw = 1 + vy;
  cw = 1 - amount + amount * cw;
  const len = Math.hypot(cx, cz, cw) || 1;
  cx /= len; cz /= len; cw /= len;
  // q' = c * q
  const nx = cw * qx + cx * qw + 0 * qz - cz * qy;
  const ny = cw * qy - cx * qz + 0 * qw + cz * qx;
  const nz = cw * qz + cx * qy - 0 * qx + cz * qw;
  const nw = cw * qw - cx * qx - 0 * qy - cz * qz;
  const l2 = Math.hypot(nx, ny, nz, nw) || 1;
  F.qx[s] = nx / l2; F.qy[s] = ny / l2; F.qz[s] = nz / l2; F.qw[s] = nw / l2;
}

function spinStep(F, s, dt) {
  const wx = F.wx[s], wy = F.wy[s], wz = F.wz[s];
  const qx = F.qx[s], qy = F.qy[s], qz = F.qz[s], qw = F.qw[s];
  const h = dt * 0.5;
  const nx = qx + h * (wx * qw + wy * qz - wz * qy);
  const ny = qy + h * (wy * qw + wz * qx - wx * qz);
  const nz = qz + h * (wz * qw + wx * qy - wy * qx);
  const nw = qw - h * (wx * qx + wy * qy + wz * qz);
  const l = Math.hypot(nx, ny, nz, nw) || 1;
  F.qx[s] = nx / l; F.qy[s] = ny / l; F.qz[s] = nz / l; F.qw[s] = nw / l;
  // a little air drag on the spin
  const d = 1 - dt * 0.3;
  F.wx[s] *= d; F.wy[s] *= d; F.wz[s] *= d;
}

/** Top of the highest resting piece within `r` of (x, z), or -Infinity. */
export function restTop(F, x, z, r) {
  if (F.used === 0) return -Infinity;
  if (F.sleepDirty) rebuildRest(F);
  let top = -Infinity;
  const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r) / CELL);
  const z0 = Math.floor((z - r) / CELL), z1 = Math.floor((z + r) / CELL);
  for (let ix = x0; ix <= x1; ix++) {
    for (let iz = z0; iz <= z1; iz++) {
      for (let s = F.headS[hashCell(ix, iz)]; s >= 0; s = F.nextS[s]) {
        if (F.state[s] !== 2) continue;
        const dx = F.x[s] - x, dz = F.z[s] - z;
        if (dx * dx + dz * dz > (r + F.r[s]) * (r + F.r[s])) continue;
        const t = F.y[s] + F.ey[s];
        if (t > top) top = t;
      }
    }
  }
  return top;
}

/** Moving + resting pieces right now (for tests and the debug readout). */
export function countFragments(F) {
  let rest = 0;
  for (let s = 0; s < F.used; s++) if (F.state[s] === 2) rest += 1;
  return { moving: F.nAwake, resting: rest };
}

// ---------------------------------------------------------------- small maths
function hashCell(ix, iz) { return (Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663)) & MASK; }
function bucket(x, z) { return hashCell(Math.floor(x / CELL), Math.floor(z / CELL)); }

function eulerToQuat(x, y, z) {
  // three.js 'XYZ' order
  const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2);
  const s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
  return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3];
}
function mul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
function rotate(q, x, y, z) {
  const [qx, qy, qz, qw] = q;
  const ix = qw * x + qy * z - qz * y, iy = qw * y + qz * x - qx * z, iz = qw * z + qx * y - qy * x, iw = -qx * x - qy * y - qz * z;
  return [ix * qw + iw * -qx + iy * -qz - iz * -qy, iy * qw + iw * -qy + iz * -qx - ix * -qz, iz * qw + iw * -qz + ix * -qy - iy * -qx];
}
function randomQuat(rnd) {
  // a modest random turn (pieces don't start fully scrambled)
  const ax = rnd() - 0.5, ay = rnd() - 0.5, az = rnd() - 0.5;
  const l = Math.hypot(ax, ay, az) || 1;
  const ang = (rnd() - 0.5) * 1.6;
  const s = Math.sin(ang / 2);
  return [(ax / l) * s, (ay / l) * s, (az / l) * s, Math.cos(ang / 2)];
}
function shade(hex, k) {
  const r = Math.min(255, Math.round(((hex >> 16) & 255) * k));
  const g = Math.min(255, Math.round(((hex >> 8) & 255) * k));
  const b = Math.min(255, Math.round((hex & 255) * k));
  return (r << 16) | (g << 8) | b;
}
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
