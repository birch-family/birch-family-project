// Skeeball ball physics. Pure module (no DOM) so it runs in node tests and tools.
//
// It keeps the pinball engine's recipe (120 Hz fixed step with substeps, contacts resolved with
// restitution plus capped friction, micro-bounces killed so balls settle, events out) but in full
// 3D, because a skeeball has to leave the lane, fly, and drop into a ring.
//
// Ball modes: free → sunk (dropped in a hole) | gutter (missed everything) | back (too soft, it
// rolled back to the player).

import { clamp } from '../../../pinball/src/engine/geometry.js';
import {
  BALL_R, LANE, LIP, BOARD, WALL_R, WALL_H, HOOD_H, CUPS, FENCES, GUARDS, HOLES, BACKSTOP_Y,
  GATE, BONUS, BONUS_BACKSTOP_Y,
  laneProfile, fencePoints, boardToAlley, alleyToBoard,
} from './alley.js';

export const PHYS = {
  DT: 1 / 120,
  SUBSTEPS: 6,
  G: 8500,
  G_AIR: 5600, // gentler from the hop until it lands, so the ball hangs in the air where you can watch it
  TAP: 0.08, // less charge than this is just a tap: too soft for the hop, so the ball comes back
  TAP_SPEED: 1350,
  SPEED_MIN: 2410, // release speed of the softest real roll / of a full charge
  SPEED_MAX: 3711,
  ROLL_DRAG: 0.05, // share of speed lost per second while rolling
  AIR_DRAG: 0.02,
  MAX_ANGLE: (9 * Math.PI) / 180,
  SPIN: 400, // sideways pull of a fully spun ball on the lane, mm/s²; it bites harder the further it rolls
  SPIN_KICK: 130, // and how fast it breaks sideways when it lands on the board
  OVER_POWER: 1.35, // how far past full the bonus ball's meters go
  OVER_SPIN: 1.8,
  WIND: 360, // sideways push of a full breeze on a ball in the air, mm/s²
  SWAY_RATE: 1.7, // how fast the targets slide, radians per second
  RAIL_BOUNCE: 0.62, // how much sideways speed, and spin, a side rail leaves
  RAIL_SPIN: 0.6,
  SETTLE: 90, // impacts slower than this don't bounce
};

const PROFILE = laneProfile();
const FENCE_SEGS = []; // [u0, v0, u1, v1, height]
for (const f of FENCES) {
  const pts = fencePoints(f);
  for (let i = 0; i < pts.length - 1; i += 1) FENCE_SEGS.push([pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], WALL_H]);
}

for (const [a, b] of GUARDS) FENCE_SEGS.push([...a, ...b, HOOD_H]);

// what is on the board with the bonus hole in the left corner, not there, or in the right corner
const onSide = (s) => ({ ...BONUS, u: BONUS.u * s });
const CUPS_AT = { [-1]: [...CUPS, onSide(-1)], 0: CUPS, 1: [...CUPS, onSide(1)] };
const HOLES_AT = { [-1]: [...HOLES, { ...onSide(-1), r: BONUS.r - WALL_R }], 0: HOLES, 1: [...HOLES, { ...onSide(1), r: BONUS.r - WALL_R }] };

export function createAlley({ rng = Math.random } = {}) {
  return {
    time: 0, ball: null, events: [], rng, nextId: 1,
    wind: 0, // -1..1, positive blows to the right
    swayU: 0, swayV: 0, // how far the targets are asked to slide, mm
    ampU: 0, ampV: 0, swayT: 0, // how far they are sliding now: it eases in and out
    faceU: 0, faceV: 0, // where they are
    gate: false,
    bonus: 0, // -1 or 1: the bonus hole is up, in the left or right corner
  };
}

/** Slide the targets. Runs all the time, ball or no ball, so you can watch and time them. */
export function stepTargets(alley, dt) {
  const k = 1 - Math.exp(-2.2 * dt);
  alley.ampU += (alley.swayU - alley.ampU) * k;
  alley.ampV += (alley.swayV - alley.ampV) * k;
  if (alley.ampU < 0.05 && alley.ampV < 0.05 && !alley.swayU && !alley.swayV) {
    alley.ampU = alley.ampV = alley.faceU = alley.faceV = alley.swayT = 0;
    return;
  }
  alley.swayT += dt * PHYS.SWAY_RATE;
  alley.faceU = alley.ampU * Math.sin(alley.swayT);
  alley.faceV = alley.ampV * Math.sin(alley.swayT * 2); // a lazy figure of eight
}

/** Charge (0..1, or up to OVER_POWER for the bonus ball) → release speed. */
export function releaseSpeed(power) {
  if (power < PHYS.TAP) return PHYS.TAP_SPEED;
  return PHYS.SPEED_MIN + ((PHYS.SPEED_MAX - PHYS.SPEED_MIN) * (Math.min(PHYS.OVER_POWER, power) - PHYS.TAP)) / (1 - PHYS.TAP);
}

/** Sideways pull (mm/s²) on a spinning ball this far down the lane. */
export function spinPull(spin, y) {
  return spin * PHYS.SPIN * (0.35 + 1.3 * clamp(y / LANE.len, 0, 1));
}

/** Roll a new ball. `angle` in radians and `spin` (-1..1), both positive to the right. */
export function rollBall(alley, { power, angle = 0, spin = 0, x = 0, y = 90 }) {
  const v = releaseSpeed(power);
  const b = {
    id: alley.nextId++, mode: 'free',
    x, y, z: BALL_R + 6, px: x, py: y, pz: BALL_R + 6, // where it is, and where it was one step ago (to draw in between)
    vx: Math.sin(angle) * v, vy: Math.cos(angle) * v, vz: -60, spin,
    // where it is touching: 'lane' | 'board' | 'air' (for sound and camera)
    on: 'lane', hopped: false, landed: false, age: 0, still: 0, lastHit: -1, hole: null,
    tap: power < PHYS.TAP, clipped: false, blocked: false, blockedT: 0,
  };
  alley.ball = b;
  alley.events.push({ type: 'roll', power, angle, spin, speed: v });
  return b;
}

const P = {}, Q = {};

/** Push the ball out of a contact at distance d along unit normal n, then bounce it. Returns impact speed. */
function resolve(b, nx, ny, nz, pen, e, mu) {
  b.x += nx * pen; b.y += ny * pen; b.z += nz * pen;
  const vn = b.vx * nx + b.vy * ny + b.vz * nz;
  if (vn >= 0) return 0;
  const jn = -(1 + (-vn < PHYS.SETTLE ? 0 : e)) * vn;
  let tx = b.vx - vn * nx, ty = b.vy - vn * ny, tz = b.vz - vn * nz;
  const vt = Math.hypot(tx, ty, tz);
  const k = vt > 1e-6 ? Math.min(vt, mu * jn) / vt : 0;
  b.vx += jn * nx - tx * k; b.vy += jn * ny - ty * k; b.vz += jn * nz - tz * k;
  return -vn;
}

/** Contact with a point that has thickness `rad`. Returns impact speed, or -1 when not touching. */
function hitPoint(b, x, y, z, rad, e, mu) {
  const dx = b.x - x, dy = b.y - y, dz = b.z - z;
  const min = BALL_R + rad;
  const d2 = dx * dx + dy * dy + dz * dz;
  if (d2 >= min * min || d2 < 1e-9) return -1;
  const d = Math.sqrt(d2);
  return resolve(b, dx / d, dy / d, dz / d, min - d, e, mu);
}

function emitHit(alley, b, mat, impact) {
  if (impact < 110 || alley.time - b.lastHit < 0.04) return;
  b.lastHit = alley.time;
  alley.events.push({ type: 'hit', mat, impact, x: b.x, y: b.y, z: b.z });
}

function finish(alley, b, mode, extra) {
  b.mode = mode;
  b.vx = b.vy = b.vz = 0;
  alley.events.push({ type: mode, x: b.x, y: b.y, z: b.z, ...extra });
}

function laneContacts(alley, b) {
  // side rails
  const lim = LANE.half - BALL_R;
  if (Math.abs(b.x) > lim && b.z < LANE.rail + LIP.z) {
    const s = Math.sign(b.x);
    const imp = resolve(b, -s, 0, 0, Math.abs(b.x) - lim, PHYS.RAIL_BOUNCE, 0.02);
    if (imp > 0) emitHit(alley, b, 'rail', imp);
    b.spin *= PHYS.RAIL_SPIN;
  }
  // floor and hop, side-on
  for (let i = 0; i < PROFILE.length - 1; i += 1) {
    const [ay, az] = PROFILE[i], [by, bz] = PROFILE[i + 1];
    if (b.y < ay - BALL_R || b.y > by + BALL_R) continue;
    const dy = by - ay, dz = bz - az;
    const t = clamp(((b.y - ay) * dy + (b.z - az) * dz) / (dy * dy + dz * dz), 0, 1);
    const imp = hitPoint(b, b.x, ay + dy * t, az + dz * t, 0, 0.25, 0);
    if (imp < 0) continue;
    b.on = 'lane';
    if (imp > 250) emitHit(alley, b, 'wood', imp);
  }
}

/** The gate: a wall with round ends, standing across the middle of the lane. */
function gateContact(alley, b) {
  if (b.z - BALL_R > GATE.h || Math.abs(b.y - GATE.y) > GATE.r + BALL_R) return;
  const dx = b.x - clamp(b.x, -GATE.half, GATE.half), dy = b.y - GATE.y;
  const d = Math.hypot(dx, dy), min = GATE.r + BALL_R;
  if (d >= min || d < 1e-6) return;
  const behind = dy > 0 && b.vy < 0;
  const imp = resolve(b, dx / d, dy / d, 0, min - d, 0.35, 0.05);
  if (imp > 0) emitHit(alley, b, 'gate', imp);
  // rolled back off the hop onto the gate: too soft, so it counts as returned
  if (behind && !b.clipped) finish(alley, b, 'back');
  else {
    b.clipped = true; // slowed by the gate: no second go, even if it then fails to make the hop
    if (b.vy < 0) b.blocked = true;
  }
}

function boardContacts(alley, b) {
  const lim = BOARD.half - BALL_R;
  if (Math.abs(b.x) > lim) {
    const s = Math.sign(b.x);
    emitHit(alley, b, 'net', resolve(b, -s, 0, 0, Math.abs(b.x) - lim, 0.3, 0.05));
  }
  const back = (alley.bonus ? BONUS_BACKSTOP_Y : BACKSTOP_Y) - BALL_R;
  if (b.y > back) emitHit(alley, b, 'net', resolve(b, 0, -1, 0, b.y - back, 0.22, 0.1));

  // everything below is worked out where the targets are now
  const ou = alley.faceU, ov = alley.faceV;
  const p = alleyToBoard(b.x, b.y, b.z, P);
  p.u -= ou; p.v -= ov;
  if (p.h > HOOD_H + WALL_R + BALL_R + 4) return;

  // ring and fence walls: nearest point on each wall's centre line, at up to the wall's height
  const h = clamp(p.h, 0, WALL_H);
  const reach = BALL_R + WALL_R;
  for (const c of CUPS_AT[alley.bonus]) {
    const du = p.u - c.u, dv = p.v - c.v;
    const d = Math.hypot(du, dv);
    if (Math.abs(d - c.r) > reach || d < 1e-6) continue;
    const hood = c.hood && dv > 0;
    const q = boardToAlley(c.u + (du / d) * c.r + ou, c.v + (dv / d) * c.r + ov, hood ? clamp(p.h, 0, c.hood) : h, Q);
    const imp = hitPoint(b, q.x, q.y, q.z, WALL_R, hood ? 0.06 : 0.16, 0.12);
    if (imp > 0) emitHit(alley, b, 'ring', imp);
  }
  for (const s of FENCE_SEGS) {
    const du = s[2] - s[0], dv = s[3] - s[1];
    const t = clamp(((p.u - s[0]) * du + (p.v - s[1]) * dv) / (du * du + dv * dv), 0, 1);
    const cu = s[0] + du * t, cv = s[1] + dv * t;
    if (Math.abs(p.u - cu) > reach || Math.abs(p.v - cv) > reach) continue;
    const q = boardToAlley(cu + ou, cv + ov, clamp(p.h, 0, s[4]), Q);
    const imp = hitPoint(b, q.x, q.y, q.z, WALL_R, 0.26, 0.05);
    if (imp > 0) emitHit(alley, b, 'ring', imp);
  }

  // the board's face, except over a hole, where only the hole's edge can hold the ball up
  const f = alleyToBoard(b.x, b.y, b.z, P);
  const bottom = f.v;
  f.u -= ou; f.v -= ov;
  let hole = null, hd = 0;
  for (const c of HOLES_AT[alley.bonus]) {
    const d = Math.hypot(f.u - c.u, f.v - c.v);
    if (d < c.r) { hole = c; hd = d; break; }
  }
  if (hole) {
    if (f.h < -BALL_R * 0.35) {
      b.hole = hole.id;
      b.sink = Math.hypot(b.vx, b.vy, b.vz); // it keeps falling at this speed, out of sight
      finish(alley, b, 'sunk', { hole: hole.id, points: hole.points });
      return;
    }
    if (hd > 1e-6) {
      const q = boardToAlley(hole.u + ((f.u - hole.u) / hd) * hole.r + ou, hole.v + ((f.v - hole.v) / hd) * hole.r + ov, 0, Q);
      hitPoint(b, q.x, q.y, q.z, 0, 0.2, 0.05);
    }
  } else if (bottom > -BALL_R && f.h < BALL_R) {
    const imp = resolve(b, 0, -BOARD.sin, BOARD.cos, BALL_R - f.h, 0.22, 0.12);
    b.on = 'board';
    if (!b.landed) {
      b.landed = true;
      b.vx += b.spin * PHYS.SPIN_KICK;
      alley.events.push({ type: 'land', impact: imp, x: b.x, y: b.y, z: b.z });
    }
    if (imp > 0) emitHit(alley, b, 'board', imp);
  }
}

function substep(alley, b, dt) {
  b.vz -= (b.hopped && !b.landed ? PHYS.G_AIR : PHYS.G) * dt;
  if (b.on === 'lane' && !b.hopped && b.y < LANE.len) b.vx += spinPull(b.spin, b.y) * dt;
  if (alley.wind && b.hopped && !b.landed) b.vx += alley.wind * PHYS.WIND * dt;
  const drag = 1 - (b.on === 'air' ? PHYS.AIR_DRAG : PHYS.ROLL_DRAG) * dt;
  b.vx *= drag; b.vy *= drag; b.vz *= drag;
  b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
  b.on = 'air';
  if (b.y < LIP.y + BALL_R) laneContacts(alley, b);
  if (alley.gate) gateContact(alley, b);
  if (b.mode !== 'free') return;
  if (b.y > LIP.y) boardContacts(alley, b);
  if (b.mode !== 'free') return;

  if (!b.hopped && b.y > LIP.y) {
    b.hopped = true;
    alley.events.push({ type: 'hop', speed: Math.hypot(b.vx, b.vy, b.vz), x: b.x, y: b.y, z: b.z });
  }
  // not enough speed for the hop: it rolls home, and the player gets it back
  if (!b.hopped && b.vy < 0 && b.y < 60) finish(alley, b, 'back');
  // down the gap between the lip and the board, or off its bottom edge
  else if (b.hopped && b.z < BALL_R * 0.4) finish(alley, b, 'gutter', { points: 0 });
}

export function stepAlley(alley, dt = PHYS.DT) {
  alley.time += dt;
  const b = alley.ball;
  if (!b || b.mode !== 'free') return;
  b.px = b.x; b.py = b.y; b.pz = b.z;
  const sub = dt / PHYS.SUBSTEPS;
  for (let i = 0; i < PHYS.SUBSTEPS && b.mode === 'free'; i += 1) substep(alley, b, sub);
  if (b.mode !== 'free') return;
  b.age += dt;
  if (b.blocked && (b.blockedT += dt) > 0.9) { finish(alley, b, b.tap ? 'back' : 'gutter', { points: 0, blocked: true }); return; }
  // balanced on a wall: a tiny shove, like the buzz of a real machine
  b.still = b.hopped && Math.hypot(b.vx, b.vy, b.vz) < 40 ? b.still + dt : 0;
  if (b.still > 0.35) {
    b.still = 0;
    b.vx += -Math.sign(b.x || 1) * (140 + alley.rng() * 160);
    b.vy += 160 * BOARD.cos;
    b.vz += 160;
  }
  if (b.age > 14) finish(alley, b, 'gutter', { points: 0 });
}
