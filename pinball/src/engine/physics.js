// Deterministic 2.5D pinball physics. Pure module (no DOM) so it runs in node tests and sims.
//
// Ball "custody" modes:
//   free  – rolling on the playfield, fully simulated
//   rail  – riding a ramp / wireform (1-D motion along a 3-D path)
//   held  – captured in the vault, waiting for the rules to release it
// Cinematics are only allowed when no ball is 'free' — see game.js / director.js.

import { BALL_R } from './tables.js';
import { samplePath } from './geometry.js';

export const PHYS = {
  DT: 1 / 120,
  SUBSTEPS: 5,
  G_TABLE: 1550, // mm/s² down the playfield
  G_Z: 6000, // vertical gravity for ramps
  MAX_SPEED: 4200,
  FLIP_UP_SPEED: 30, // rad/s
  FLIP_DOWN_SPEED: 17,
  FLIP_E: 0.32,
  PLUNGER_MIN: 900,
  PLUNGER_MAX: 3000,
  RAIL_FRICTION: 90,
  RAIL_DRAG: 0.0017,
  NUDGE_VX: 150,
  NUDGE_VY: 120,
};

const CELL = 40;
const tmp = {};

// Uniform grid over the table's extents (boards of any size: the main table, LEVEL UP boards).
function buildGrid(items) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const it of items) {
    for (const [x, y] of [[it.ax ?? it.x, it.ay ?? it.y], [it.bx ?? it.x, it.by ?? it.y]]) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
  }
  const GX0 = Math.floor(x0 - 60), GY0 = Math.floor(y0 - 60);
  const GW = Math.ceil((x1 + 60 - GX0) / CELL), GH = Math.ceil((y1 + 60 - GY0) / CELL);
  const cells = new Array(GW * GH);
  cells.GX0 = GX0; cells.GY0 = GY0; cells.GW = GW; cells.GH = GH;
  for (let i = 0; i < cells.length; i += 1) cells[i] = [];
  for (const it of items) {
    const pad = (it.r || 0) + BALL_R + 2;
    const x0 = Math.min(it.ax ?? it.x, it.bx ?? it.x) - pad;
    const x1 = Math.max(it.ax ?? it.x, it.bx ?? it.x) + pad;
    const y0 = Math.min(it.ay ?? it.y, it.by ?? it.y) - pad;
    const y1 = Math.max(it.ay ?? it.y, it.by ?? it.y) + pad;
    const cx0 = Math.max(0, Math.floor((x0 - GX0) / CELL));
    const cx1 = Math.min(GW - 1, Math.floor((x1 - GX0) / CELL));
    const cy0 = Math.max(0, Math.floor((y0 - GY0) / CELL));
    const cy1 = Math.min(GH - 1, Math.floor((y1 - GY0) / CELL));
    for (let cy = cy0; cy <= cy1; cy += 1) {
      for (let cx = cx0; cx <= cx1; cx += 1) cells[cy * GW + cx].push(it);
    }
  }
  return cells;
}

function gridQuery(cells, x, y) {
  const cx = Math.floor((x - cells.GX0) / CELL);
  const cy = Math.floor((y - cells.GY0) / CELL);
  if (cx < 0 || cy < 0 || cx >= cells.GW || cy >= cells.GH) return EMPTY;
  return cells[cy * cells.GW + cx];
}
const EMPTY = [];

export function createWorld(table) {
  const statics = [];
  for (const w of table.walls) {
    for (let i = 0; i < w.pts.length - 1; i += 1) {
      const [ax, ay] = w.pts[i];
      const [bx, by] = w.pts[i + 1];
      statics.push({ type: 'seg', ax, ay, bx, by, r: w.r, e: w.e, mat: w.kind === 'sling' || w.kind === 'guide' ? 'plastic' : 'metal' });
    }
  }
  for (const p of table.posts) {
    statics.push({ type: 'circle', x: p.x, y: p.y, r: p.r, e: p.e, mat: p.kind === 'rubber' ? 'rubber' : 'metal' });
  }

  const world = {
    table,
    time: 0,
    balls: [],
    events: [],
    nextBallId: 1,
    grid: buildGrid(statics),
    statics,
    flippers: table.flippers.map((f) => ({ ...f, angle: f.rest, omega: 0, pressed: false })),
    bumpers: table.bumpers.map((b) => ({ ...b, cooldown: 0, flash: 0 })),
    slings: table.slings.map((s) => ({ ...s, cooldown: 0, flash: 0 })),
    standups: table.standups.map((s) => ({ ...s, cooldown: 0, flash: 0 })),
    drops: table.drops.map((d) => ({ ...d, up: true, pendingReset: false, anim: 0 })),
    gates: table.gates.map((g) => ({ ...g, swing: 0 })),
    spinners: table.spinners.map((s) => ({ ...s, angle: 0, omega: 0, acc: 0 })),
    movers: table.movers.map((m) => ({ ...m, x: m.x0, vx: 0, cooldown: 0, flash: 0, frozen: false, down: false, sink: 0 })),
    plunger: { ...table.plunger, pull: 0, pulling: false, tipY: table.plunger.restY, kick: 0 },
    kickbackLit: true,
    tilted: false,
    rng: Math.random,
    nudgeShake: 0,
  };
  for (const g of world.gates) {
    // solid side normal: unit normal of (a→b) facing the 'above' side (positive y)
    const dx = g.b[0] - g.a[0], dy = g.b[1] - g.a[1];
    const l = Math.hypot(dx, dy);
    let nx = -dy / l, ny = dx / l;
    if (ny < 0) { nx = -nx; ny = -ny; }
    // 'below' gates are solid from underneath: they let balls fall through but not climb back
    if (g.solidSide === 'below') { nx = -nx; ny = -ny; }
    g.nx = nx; g.ny = ny;
  }
  return world;
}

export function addBall(world, x, y, vx = 0, vy = 0) {
  const ball = {
    id: world.nextBallId++,
    x, y, z: 0, vx, vy,
    px: x, py: y,
    mode: 'free',
    rail: null,
    holdId: null,
    inside: new Set(),
    lastHit: 0,
    still: 0,
    spin: 0,
  };
  world.balls.push(ball);
  return ball;
}

export function addBallToShooter(world) {
  const p = world.plunger;
  return addBall(world, p.x, p.tipY + BALL_R + 0.5, 0, 0);
}

export function ballInShooterLane(world, ball) {
  return ball.mode === 'free' && ball.x > world.plunger.laneL && ball.y < 740;
}

function emit(world, ev) {
  world.events.push(ev);
}

function clampSpeed(b) {
  const s2 = b.vx * b.vx + b.vy * b.vy;
  if (s2 > PHYS.MAX_SPEED * PHYS.MAX_SPEED) {
    const k = PHYS.MAX_SPEED / Math.sqrt(s2);
    b.vx *= k; b.vy *= k;
  }
}

// Generic capsule collision. Returns impact speed (>=0) or -1 when not touching.
function collideCapsule(b, ax, ay, bx, by, rad, e, mu, svx = 0, svy = 0) {
  const dx = bx - ax, dy = by - ay;
  const L2 = dx * dx + dy * dy;
  let t = L2 > 0 ? ((b.x - ax) * dx + (b.y - ay) * dy) / L2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const cx = ax + dx * t, cy = ay + dy * t;
  return resolveAgainstPoint(b, cx, cy, rad, e, mu, svx, svy, dx, dy);
}

function resolveAgainstPoint(b, cx, cy, rad, e, mu, svx, svy, fdx = 1, fdy = 0) {
  let nx = b.x - cx, ny = b.y - cy;
  const minD = BALL_R + rad;
  const d2 = nx * nx + ny * ny;
  if (d2 >= minD * minD) return -1;
  let d = Math.sqrt(d2);
  if (d < 1e-6) {
    // degenerate: use segment normal
    const l = Math.hypot(fdx, fdy) || 1;
    nx = -fdy / l; ny = fdx / l; d = 0;
  } else {
    nx /= d; ny /= d;
  }
  const pen = minD - d;
  b.x += nx * pen; b.y += ny * pen;
  const rvx = b.vx - svx, rvy = b.vy - svy;
  const vn = rvx * nx + rvy * ny;
  tmp.nx = nx; tmp.ny = ny;
  if (vn >= 0) return 0;
  const tx = -ny, ty = nx;
  const vt = rvx * tx + rvy * ty;
  const ee = -vn < 45 ? 0 : e; // kill micro-bounces so balls settle instead of jittering
  const jn = -(1 + ee) * vn;
  let dvt = -vt;
  const maxF = mu * jn;
  if (dvt > maxF) dvt = maxF; else if (dvt < -maxF) dvt = -maxF;
  b.vx += jn * nx + dvt * tx;
  b.vy += jn * ny + dvt * ty;
  return -vn;
}

function hitEvent(world, b, impact, mat) {
  if (impact < 90) return;
  if (world.time - b.lastHit < 0.035) return;
  b.lastHit = world.time;
  emit(world, { type: 'hit', mat, impact, x: b.x, y: b.y });
}

// ---------------------------------------------------------------------------
function updateFlippers(world, dt) {
  for (const f of world.flippers) {
    const pressed = f.pressed && !world.tilted;
    const target = pressed ? f.up : f.rest;
    const diff = target - f.angle;
    const speed = pressed ? PHYS.FLIP_UP_SPEED : PHYS.FLIP_DOWN_SPEED;
    const step = speed * dt;
    if (Math.abs(diff) <= step) {
      f.omega = diff / dt;
      f.angle = target;
      if (Math.abs(diff) < 1e-9) f.omega = 0;
    } else {
      f.angle += Math.sign(diff) * step;
      f.omega = Math.sign(diff) * speed;
    }
  }
}

function collideFlipper(world, b, f) {
  const ca = Math.cos(f.angle), sa = Math.sin(f.angle);
  const tx = f.x + ca * f.len, ty = f.y + sa * f.len;
  const dx = tx - f.x, dy = ty - f.y;
  let t = ((b.x - f.x) * dx + (b.y - f.y) * dy) / (f.len * f.len);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const cx = f.x + dx * t, cy = f.y + dy * t;
  const rad = f.rb + (f.rt - f.rb) * t;
  const ddx = b.x - cx, ddy = b.y - cy;
  const minD = BALL_R + rad;
  if (ddx * ddx + ddy * ddy >= minD * minD) return;
  // surface velocity at contact point
  const d = Math.hypot(ddx, ddy) || 1;
  const qx = cx + (ddx / d) * rad, qy = cy + (ddy / d) * rad;
  const svx = -f.omega * (qy - f.y);
  const svy = f.omega * (qx - f.x);
  const impact = resolveAgainstPoint(b, cx, cy, rad, PHYS.FLIP_E, 0.08, svx, svy, dx, dy);
  if (impact > 0) {
    // flipper moving into ball also pushes the ball out of the (swept) bat
    if (impact > 160) hitEvent(world, b, impact, 'flipper');
  }
}

function plungerLaunchSpeed(pull) {
  return PHYS.PLUNGER_MIN + (PHYS.PLUNGER_MAX - PHYS.PLUNGER_MIN) * Math.pow(pull, 1.15);
}

export function setPlunger(world, pulling) {
  const p = world.plunger;
  if (pulling && !p.pulling) {
    p.pulling = true;
    emit(world, { type: 'plungerPull' });
  } else if (!pulling && p.pulling) {
    p.pulling = false;
    const pull = p.pull;
    p.pull = 0;
    p.kick = 0.08;
    p.tipY = p.restY;
    let launched = false;
    for (const b of world.balls) {
      if (b.mode === 'free' && b.x > p.laneL && b.y - BALL_R <= p.tipY + 8) {
        b.vy = plungerLaunchSpeed(pull);
        b.vx = 0;
        b.y = p.restY + BALL_R + 2.5;
        launched = true;
        emit(world, { type: 'launch', power: pull, ballId: b.id });
      }
    }
    emit(world, { type: 'plungerRelease', power: pull, launched });
  }
}

export function autoLaunch(world, power = 0.82) {
  const p = world.plunger;
  for (const b of world.balls) {
    if (b.mode === 'free' && b.x > p.laneL && b.y - BALL_R <= p.tipY + 8) {
      b.vy = plungerLaunchSpeed(power);
      b.vx = 0;
      p.kick = 0.08;
      emit(world, { type: 'launch', power, ballId: b.id, auto: true });
      emit(world, { type: 'plungerRelease', power, launched: true, auto: true });
      return true;
    }
  }
  return false;
}

export function nudge(world, dirX) {
  for (const b of world.balls) {
    if (b.mode !== 'free') continue;
    b.vx += dirX * PHYS.NUDGE_VX;
    b.vy += PHYS.NUDGE_VY;
  }
  world.nudgeShake = 1;
  emit(world, { type: 'nudge', dir: dirX });
}

export function resetDrops(world) {
  for (const d of world.drops) {
    d.pendingReset = true;
  }
}

export function releaseHeld(world, ball, railId, speed = 600) {
  const rail = world.table.rails.find((r) => r.id === railId);
  ball.mode = 'rail';
  ball.holdId = null;
  ball.rail = { path: rail.path, kind: 'return', id: rail.id, s: 0, v: speed, minSpeed: rail.minSpeed, crested: true };
  emit(world, { type: 'eject', railId, ballId: ball.id });
}

// ---------------------------------------------------------------------------
function stepRail(world, b, dt) {
  const r = b.rail;
  const p = samplePath(r.path, r.s, tmp);
  let a = -PHYS.G_Z * p.tz - PHYS.G_TABLE * p.ty;
  a -= Math.sign(r.v) * PHYS.RAIL_FRICTION + r.v * Math.abs(r.v) * PHYS.RAIL_DRAG;
  r.v += a * dt;
  if (r.kind === 'return' && r.v < r.minSpeed) r.v = r.minSpeed;
  const prevS = r.s;
  r.s += r.v * dt;
  if (r.kind === 'ramp' && !r.crested && prevS < r.crestS && r.s >= r.crestS) {
    r.crested = true;
    emit(world, { type: 'rampMade', rampId: r.id, ballId: b.id, speed: r.v });
  }
  if (r.s <= 0 && r.v < 0) {
    // rolled back out of the ramp
    const q = samplePath(r.path, 0, tmp);
    b.mode = 'free';
    b.x = q.x; b.y = q.y; b.z = 0;
    const sp = Math.abs(r.v);
    b.vx = -q.tx * sp; b.vy = -q.ty * sp;
    b.rail = null;
    emit(world, { type: 'rampFail', rampId: r.id, ballId: b.id });
    return;
  }
  if (r.s >= r.path.length) {
    const q = samplePath(r.path, r.path.length, tmp);
    const h = Math.hypot(q.tx, q.ty) || 1;
    b.mode = 'free';
    b.x = q.x; b.y = q.y; b.z = 0;
    b.vx = (q.tx / h) * r.v; b.vy = (q.ty / h) * r.v;
    b.px = b.x; b.py = b.y;
    b.rail = null;
    emit(world, { type: 'railExit', railId: r.id, ballId: b.id, x: b.x, y: b.y });
    return;
  }
  const q = samplePath(r.path, r.s, tmp);
  b.x = q.x; b.y = q.y; b.z = q.z;
  b.vx = q.tx * r.v; b.vy = q.ty * r.v; // for renderer/audio
  b.railSpeed = r.v;
}

function crossed(px, py, x, y, s) {
  // returns true if the ball centre crossed segment s moving along s.dir
  const ax = s.a[0], ay = s.a[1], bx = s.b[0], by = s.b[1];
  const ex = bx - ax, ey = by - ay;
  const c0 = ex * (py - ay) - ey * (px - ax);
  const c1 = ex * (y - ay) - ey * (x - ax);
  if ((c0 > 0) === (c1 > 0) || c0 === c1) return false;
  const u = c0 / (c0 - c1);
  const ix = px + (x - px) * u, iy = py + (y - py) * u;
  const L2 = ex * ex + ey * ey;
  const t = ((ix - ax) * ex + (iy - ay) * ey) / L2;
  if (t < -0.05 || t > 1.05) return false;
  if (s.dir) {
    return (x - px) * s.dir[0] + (y - py) * s.dir[1] > 0;
  }
  return true;
}

function stepFreeBall(world, b, dt) {
  const T = world.table;
  b.px = b.x; b.py = b.y;
  b.vy -= PHYS.G_TABLE * dt;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.z = 0;

  // static walls & posts
  const cands = gridQuery(world.grid, b.x, b.y);
  for (let i = 0; i < cands.length; i += 1) {
    const s = cands[i];
    let imp;
    if (s.type === 'seg') imp = collideCapsule(b, s.ax, s.ay, s.bx, s.by, s.r, s.e, 0.06);
    else imp = resolveAgainstPoint(b, s.x, s.y, s.r, s.e, 0.06, 0, 0);
    if (imp > 0) hitEvent(world, b, imp, s.mat);
  }

  // plunger tip
  const p = world.plunger;
  if (b.x > p.laneL) {
    const imp = collideCapsule(b, p.laneL + 2, p.tipY, p.laneR - 2, p.tipY, 2, 0.15, 0.2);
    if (imp > 120) hitEvent(world, b, imp, 'metal');
  }

  // bumpers
  for (const bu of world.bumpers) {
    const dx = b.x - bu.x, dy = b.y - bu.y;
    const minD = BALL_R + bu.r;
    if (dx * dx + dy * dy >= minD * minD) continue;
    const imp = resolveAgainstPoint(b, bu.x, bu.y, bu.r, 0.6, 0.05, 0, 0);
    if (bu.cooldown <= 0 && !world.tilted && imp >= 0) {
      const nx = tmp.nx, ny = tmp.ny;
      const vn = b.vx * nx + b.vy * ny;
      const add = Math.max(0, bu.kick * (0.94 + world.rng() * 0.12) - vn);
      b.vx += nx * add; b.vy += ny * add;
      bu.cooldown = 0.07;
      bu.flash = 1;
      emit(world, { type: 'bumper', id: bu.id, x: bu.x, y: bu.y });
    }
  }

  // slingshots
  for (const sl of world.slings) {
    const imp = collideCapsule(b, sl.a[0], sl.a[1], sl.b[0], sl.b[1], sl.r, 0.55, 0.05);
    if (imp < 0) continue;
    if (imp > 70 && sl.cooldown <= 0 && !world.tilted) {
      const [nx, ny] = sl.n;
      // solenoid impulse on top of the rubber rebound, with a little coil-to-coil variance
      const j = world.rng();
      const kick = 640 + j * 160;
      const ang = (world.rng() - 0.5) * 0.16;
      const kx = nx * Math.cos(ang) - ny * Math.sin(ang), ky = nx * Math.sin(ang) + ny * Math.cos(ang);
      b.vx += kx * kick; b.vy += ky * kick;
      sl.cooldown = 0.12;
      sl.flash = 1;
      emit(world, { type: 'sling', id: sl.id, x: b.x, y: b.y });
    } else if (imp > 0) hitEvent(world, b, imp, 'rubber');
  }

  // standup targets
  for (const st of world.standups) {
    const imp = collideCapsule(b, st.a[0], st.a[1], st.b[0], st.b[1], 5, 0.45, 0.05);
    if (imp > 70 && st.cooldown <= 0) {
      st.cooldown = 0.25;
      st.flash = 1;
      emit(world, { type: 'standup', id: st.id, impact: imp, x: b.x, y: b.y });
    }
  }

  // drop targets
  for (const d of world.drops) {
    if (!d.up) continue;
    const imp = collideCapsule(b, d.a[0], d.a[1], d.b[0], d.b[1], 5, 0.4, 0.05);
    if (imp > 60 && !world.tilted) {
      d.up = false;
      emit(world, { type: 'drop', id: d.id, impact: imp, x: b.x, y: b.y });
    } else if (imp > 0) hitEvent(world, b, imp, 'plastic');
  }

  // movers (moving target segment)
  for (const m of world.movers) {
    if (m.down) continue;
    const imp = collideCapsule(b, m.x - m.half, m.y, m.x + m.half, m.y, m.r, 0.5, 0.05, m.vx, 0);
    if (imp > 60 && m.cooldown <= 0) {
      m.cooldown = 0.35;
      m.flash = 1;
      emit(world, { type: 'mover', id: m.id, impact: imp, x: b.x, y: b.y });
    }
  }

  // one-way gates
  for (const g of world.gates) {
    const d = (b.x - g.a[0]) * g.nx + (b.y - g.a[1]) * g.ny;
    if (d > 0) {
      const imp = collideCapsule(b, g.a[0], g.a[1], g.b[0], g.b[1], 2.5, 0.3, 0.05);
      if (imp > 0) hitEvent(world, b, imp, 'metal');
    } else if (d > -BALL_R - 3) {
      // passing underneath: swing the flap
      const ex = g.b[0] - g.a[0], ey = g.b[1] - g.a[1];
      const t = ((b.x - g.a[0]) * ex + (b.y - g.a[1]) * ey) / (ex * ex + ey * ey);
      if (t > -0.1 && t < 1.1) {
        const sp = Math.hypot(b.vx, b.vy);
        if (g.swing < 0.3 && sp > 200) emit(world, { type: 'gate', id: g.id });
        g.swing = Math.max(g.swing, Math.min(1, sp / 1500));
      }
    }
  }

  // flippers
  for (const f of world.flippers) collideFlipper(world, b, f);

  clampSpeed(b);
}

function sensors(world, b) {
  const T = world.table;
  // rollovers (circle enter)
  for (const r of T.rollovers) {
    const inside = (b.x - r.x) ** 2 + (b.y - r.y) ** 2 < r.r * r.r;
    const key = r.id;
    if (inside && !b.inside.has(key)) {
      b.inside.add(key);
      emit(world, { type: 'rollover', id: r.id, x: r.x, y: r.y });
    } else if (!inside && b.inside.has(key)) b.inside.delete(key);
  }
  // spinners
  for (const s of world.spinners) {
    if (crossed(b.px, b.py, b.x, b.y, s)) {
      const sp = Math.abs(b.vy);
      s.omega = Math.sign(b.vy || 1) * Math.min(90, sp / 22);
      emit(world, { type: 'spinnerHit', id: s.id, speed: sp });
    }
  }
  for (const s of T.lineSensors) {
    if (crossed(b.px, b.py, b.x, b.y, s)) emit(world, { type: 'line', id: s.id, ballId: b.id, x: b.x, y: b.y });
  }
  // ramps: entering the mouth hands the ball to its rail
  for (const r of T.ramps) {
    if (crossed(b.px, b.py, b.x, b.y, r.sensor)) {
      const v = b.vx * r.sensor.dir[0] + b.vy * r.sensor.dir[1];
      b.mode = 'rail';
      b.rail = { path: r.path, kind: 'ramp', id: r.id, s: 0, v: Math.max(60, v * 0.94), crestS: r.crestS, crested: false };
      emit(world, { type: 'rampEnter', rampId: r.id, ballId: b.id, speed: v });
      return;
    }
  }
  // kickback
  const kb = T.kickback;
  if (kb && world.kickbackLit && !world.tilted) {
    if ((b.x - kb.x) ** 2 + (b.y - kb.y) ** 2 < kb.r * kb.r && b.vy < 0) {
      b.x = kb.x; b.vx = 0; b.vy = kb.speed;
      world.kickbackLit = false;
      emit(world, { type: 'kickback', ballId: b.id, x: kb.x, y: kb.y });
    }
  }
  // holes
  for (const h of T.holes) {
    const d2 = (b.x - h.x) ** 2 + (b.y - h.y) ** 2;
    if (d2 < h.r * h.r) {
      const sp = Math.hypot(b.vx, b.vy);
      if (sp < h.captureSpeed) {
        b.mode = 'held';
        b.holdId = h.id;
        b.x = h.x; b.y = h.y; b.vx = 0; b.vy = 0;
        emit(world, { type: 'capture', holeId: h.id, ballId: b.id, speed: sp });
        return;
      }
    }
  }
  // drain
  if (b.y < T.drainY) {
    b.mode = 'drained';
    emit(world, { type: 'drain', ballId: b.id, x: b.x });
  }
}

function ballBall(world) {
  const bs = world.balls;
  for (let i = 0; i < bs.length; i += 1) {
    const a = bs[i];
    if (a.mode !== 'free') continue;
    for (let j = i + 1; j < bs.length; j += 1) {
      const c = bs[j];
      if (c.mode !== 'free') continue;
      const dx = c.x - a.x, dy = c.y - a.y;
      const d2 = dx * dx + dy * dy;
      const minD = BALL_R * 2;
      if (d2 >= minD * minD || d2 < 1e-9) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d, ny = dy / d;
      const pen = (minD - d) / 2;
      a.x -= nx * pen; a.y -= ny * pen;
      c.x += nx * pen; c.y += ny * pen;
      const rv = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
      if (rv < 0) {
        const j2 = -(1 + 0.9) * rv / 2;
        a.vx -= j2 * nx; a.vy -= j2 * ny;
        c.vx += j2 * nx; c.vy += j2 * ny;
        if (-rv > 120) emit(world, { type: 'hit', mat: 'ball', impact: -rv, x: a.x, y: a.y });
      }
    }
  }
}

function updateParts(world, dt) {
  for (const bu of world.bumpers) { bu.cooldown -= dt; bu.flash = Math.max(0, bu.flash - dt * 6); }
  for (const s of world.slings) { s.cooldown -= dt; s.flash = Math.max(0, s.flash - dt * 7); }
  for (const s of world.standups) { s.cooldown -= dt; s.flash = Math.max(0, s.flash - dt * 4); }
  for (const g of world.gates) g.swing = Math.max(0, g.swing - dt * 2.2);
  for (const d of world.drops) {
    d.anim += ((d.up ? 0 : 1) - d.anim) * Math.min(1, dt * 30);
    if (d.pendingReset) {
      const blocked = world.balls.some((b) => b.mode === 'free' && Math.hypot(b.x - (d.a[0] + d.b[0]) / 2, b.y - d.a[1]) < BALL_R + 10);
      if (!blocked) {
        const wasDown = !d.up;
        d.up = true;
        d.pendingReset = false;
        if (wasDown) emit(world, { type: 'dropReset', id: d.id });
      }
    }
  }
  for (const s of world.spinners) {
    const prev = s.acc;
    s.angle += s.omega * dt;
    s.acc += Math.abs(s.omega) * dt;
    s.omega *= Math.pow(0.18, dt);
    if (Math.abs(s.omega) < 0.6) s.omega = 0;
    if (Math.floor(s.acc / Math.PI) !== Math.floor(prev / Math.PI)) emit(world, { type: 'spin', id: s.id });
  }
  for (const m of world.movers) {
    m.cooldown -= dt;
    m.flash = Math.max(0, m.flash - dt * 4);
    m.sink += ((m.down ? 1 : 0) - m.sink) * Math.min(1, dt * 6);
    if (!m.frozen) {
      const nx = m.x0 + Math.sin(world.time * m.speed) * m.amp;
      m.vx = (nx - m.x) / dt;
      m.x = nx;
    } else m.vx = 0;
  }
  const p = world.plunger;
  if (p.pulling) p.pull = Math.min(1, p.pull + dt / 0.9);
  p.kick = Math.max(0, p.kick - dt);
  p.tipY = p.restY - p.pull * p.travel;
  world.nudgeShake = Math.max(0, world.nudgeShake - dt * 4);
}

/** Advance the world by one fixed step (PHYS.DT) using PHYS.SUBSTEPS substeps. */
export function stepWorld(world, dt = PHYS.DT) {
  const sub = PHYS.SUBSTEPS;
  const h = dt / sub;
  for (let k = 0; k < sub; k += 1) {
    world.time += h;
    updateFlippers(world, h);
    updateParts(world, h);
    for (const b of world.balls) {
      if (b.mode === 'free') {
        stepFreeBall(world, b, h);
        sensors(world, b);
      } else if (b.mode === 'rail') {
        stepRail(world, b, h);
      }
    }
    ballBall(world);
  }
  // stuck detection (free balls not resting on a raised flipper)
  for (const b of world.balls) {
    if (b.mode !== 'free') { b.still = 0; continue; }
    const sp = Math.hypot(b.vx, b.vy);
    if (sp < 25) b.still += dt; else b.still = 0;
    // cabinet vibration: a ball perfectly balanced on a post/peak never stays there forever
    if (b.still > 0.5 && b.y > 220 && b.x < world.plunger.laneL) {
      b.vx += (world.rng() - 0.5) * 60;
    }
  }
  world.balls = world.balls.filter((b) => b.mode !== 'drained');
}

/** Exact sim-time for a ball currently on a rail to leave it (integrates the same ODE). */
export function predictRailExit(ball, maxT = 6) {
  if (!ball || ball.mode !== 'rail') return 0;
  const r = { ...ball.rail };
  const h = PHYS.DT / PHYS.SUBSTEPS;
  let t = 0;
  const q = {};
  while (t < maxT) {
    const p = samplePath(r.path, r.s, q);
    let a = -PHYS.G_Z * p.tz - PHYS.G_TABLE * p.ty;
    a -= Math.sign(r.v) * PHYS.RAIL_FRICTION + r.v * Math.abs(r.v) * PHYS.RAIL_DRAG;
    r.v += a * h;
    if (r.kind === 'return' && r.v < r.minSpeed) r.v = r.minSpeed;
    r.s += r.v * h;
    t += h;
    if (r.s <= 0 || r.s >= r.path.length) return t;
  }
  return maxT;
}

export function freeBallCount(world) {
  let n = 0;
  for (const b of world.balls) if (b.mode === 'free') n += 1;
  return n;
}
