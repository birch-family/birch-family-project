// Game physics: the Roadster, smashable blocks + debris, and traffic. Pure JS (no DOM, no three.js)
// so it runs the same in the browser and under `node --test`.
//
// Deliberately arcade: the car is two circles in plan view plus a height, blocks are boxes, debris
// are boxes that fly, bounce and go to sleep. Every number worth tuning lives in tuning.js.

import { TUNING as T, MATERIALS, POINTS } from './tuning.js';
import { CELL, LANE, ROADS, SPACING, cellKey, mulberry32, rampHeight } from './world.js';
import { createFragments, shatter, stepFragments, clearFragments, restTop } from './fracture.js';
import { rubbleKind, rubbleColor } from './rubble.js';
import { styleOf, houseIds } from './styles.js';

const DX = [1, 0, -1, 0];
const DZ = [0, 1, 0, -1];
const YAW = [Math.PI / 2, 0, -Math.PI / 2, Math.PI];
const ROAD_MAX = ROADS * SPACING;

export function createSim(world, seed = 1, players = 1) {
  const sim = {
    world,
    rnd: mulberry32(seed),
    cars: [],
    actor: -1, // which player caused what's happening right now (gets the points), -1 = nobody
    traffic: [],
    balloons: [],
    debris: [], // moving pieces (indexes into world.blocks)
    broken: [], // every broken piece, moving or asleep
    rubble: new Map(), // resting pieces by hash cell, so falling ones can pile up on them
    dirty: [], // pieces that went to sleep this frame (renderer writes their final pose once)
    events: [], // { type, x, y, z, power } for sound, shake and messages; the caller clears it
    score: 0,
    stats: { smashed: 0, wrecked: 0, buildingsDown: 0, topSpeed: 0, bestAir: 0, popped: 0 },
    time: 0,
    infiniteFuel: false,
    q: 0,
    // Online party: set to [] to collect this device's own breaks (flat: index, vx, vy, vz, ...),
    // which are sent to the other players; theirs come back through applyRemoteBreak.
    breakLog: null,
    quiet: false, // applying another player's break: no points, stats or smash events here
    // pieces chunky blocks shatter into (fracture.js); stepped at half the physics rate
    frags: createFragments(4000, seed + 7),
    fragTick: 0,
    fragEnv: null,
  };
  sim.fragEnv = {
    gravity: T.gravity,
    groundAt: (x, z) => rampHeight(world, x, z),
    forBlocksNear: (x, z, r, fn) => forBlocksNear(sim, x, z, r, fn),
    kickers: [],
  };
  // single-player code (and the tests) can keep saying sim.car
  Object.defineProperty(sim, 'car', { get: () => sim.cars[0] });
  setPlayers(sim, players);
  for (let i = 0; i < T.trafficCount; i++) sim.traffic.push(spawnTraffic(sim, createTraffic(i)));
  for (let i = 0; i < (world.balloonSpots || []).length; i++) sim.balloons.push(spawnBalloon(sim, { id: i }, world.balloonSpots[i]));
  return sim;
}

export function createCar(spawn, id = 0) {
  return {
    id, x: spawn.x, y: 0, z: spawn.z, vx: 0, vy: 0, vz: 0, yaw: spawn.yaw,
    grounded: true, fuel: T.fuelMax, fuelLock: false,
    jet: 0, boost: 0, // 0..1 how hard each thruster is firing (for flames and sound)
    pitch: 0, roll: 0, airTime: 0, wheelSpin: 0, speed: 0, score: 0,
  };
}

/** Where player `i` starts: player 2 a lane over from player 1, then rows further back. */
export function spawnFor(world, i) {
  const s = world.spawn;
  if (i === 0) return s;
  return { x: s.x + (i % 2) * 2 * LANE, z: s.z - Math.floor(i / 2) * 9, yaw: s.yaw };
}

/**
 * Another player's car in an online party: drawn, bumped into and dodged by traffic, but moved
 * by the network (its own device simulates it), never by this sim.
 */
export function addRemoteCar(sim) {
  const c = createCar(spawnFor(sim.world, sim.cars.length), sim.cars.length);
  c.remote = true;
  sim.cars.push(c);
  return c;
}

/** Apply a break another player's device made (block index + how fast it flew off). */
export function applyRemoteBreak(sim, index, vx, vy, vz) {
  const b = sim.world.blocks[index];
  if (!b || !b.alive) return false;
  sim.quiet = true;
  sim.actor = -1;
  breakBlock(sim, b, vx, vy, vz);
  sim.quiet = false;
  return true;
}

/** 1 or 2 players. New cars start at their spawn; scores of remaining players are kept. */
export function setPlayers(sim, n) {
  while (sim.cars.length < n) sim.cars.push(createCar(spawnFor(sim.world, sim.cars.length), sim.cars.length));
  sim.cars.length = n;
}

export function resetCar(sim, i = 0) {
  const { score, slot } = sim.cars[i];
  // in an online party a car starts at its own place in the line-up (its slot)
  Object.assign(sim.cars[i], createCar(spawnFor(sim.world, slot ?? i), i), { score, slot });
}

/** Put the car back on its wheels where it is (or at spawn if it's stuck out of bounds). */
export function recoverCar(sim, i = 0) {
  const c = sim.cars[i];
  c.vx = c.vy = c.vz = 0;
  c.pitch = c.roll = 0;
  c.y = Math.max(c.y, supportHeight(sim, c.x, c.z, Infinity));
}

/** Put every block back where it was built, clear the rubble and restart the traffic. */
export function rebuildWorld(sim) {
  for (const b of sim.world.blocks) {
    b.x = b.x0; b.y = b.y0; b.z = b.z0;
    b.rx = b.ry = b.rz = 0;
    b.vx = b.vy = b.vz = b.wx = b.wy = b.wz = 0;
    b.alive = true; b.active = false; b.delay = 0; b.sleepT = 0; b.cell = -1; b.gone = false; b.crumbled = false;
  }
  clearFragments(sim.frags);
  for (const bd of sim.world.buildings) { bd.groundAlive = bd.groundTotal; bd.collapsed = false; }
  sim.debris.length = 0;
  sim.broken.length = 0;
  sim.dirty.length = 0;
  sim.rubble.clear();
  for (const t of sim.traffic) spawnTraffic(sim, t, sim.cars);
  for (const b of sim.balloons) spawnBalloon(sim, b, sim.world.balloonSpots[b.id]);
}

/** Points go to the player who caused them (and always to the team total). */
export function addPoints(sim, pts) {
  sim.score += pts;
  if (sim.actor >= 0 && sim.cars[sim.actor]) sim.cars[sim.actor].score += pts;
}

// ---------------------------------------------------------------- one fixed step
/** `inputs`: one input object per player (a single object is fine for one player). */
export function step(sim, inputs, dt = T.dt) {
  sim.time += dt;
  const list = Array.isArray(inputs) ? inputs : [inputs];
  for (const c of sim.cars) {
    if (c.remote) continue;
    sim.actor = c.id;
    stepCar(sim, c, list[c.id] || NO_INPUT, dt);
  }
  if (sim.cars.length > 1) collidePlayers(sim);
  sim.actor = -1;
  stepTraffic(sim, dt);
  stepBalloons(sim, dt);
  sim.actor = -1;
  stepDebris(sim, dt);
  sim.fragTick ^= 1;
  if (sim.fragTick) {
    gatherKickers(sim);
    stepFragments(sim.frags, dt * 2, sim.fragEnv);
  }
}
const NO_INPUT = {};

// Everything that ploughs through broken pieces: each Roadster (front and back), and traffic.
const kickPool = [];
function gatherKickers(sim) {
  const list = sim.fragEnv.kickers;
  list.length = 0;
  if (sim.frags.nAwake === 0 && sim.frags.used === 0) return;
  let n = 0;
  const take = () => {
    if (!kickPool[n]) kickPool[n] = { x: 0, z: 0, y: 0, h: 0, vx: 0, vz: 0, r: 0, mass: 0, car: null, onKick: null };
    return kickPool[n++];
  };
  for (const c of sim.cars) {
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    for (const side of [1, -1]) {
      const k = take();
      k.x = c.x + fx * T.carCircleOffset * side; k.z = c.z + fz * T.carCircleOffset * side;
      k.y = c.y; k.h = T.carHeight; k.vx = c.vx; k.vz = c.vz; k.r = T.carRadius; k.mass = T.carMass;
      k.car = c;
      // only this device's own cars feel the drag (another player's device moves theirs)
      k.onKick = c.remote ? null : slowCar;
      list.push(k);
    }
  }
  for (const t of sim.traffic) {
    const k = take();
    k.x = t.x; k.z = t.z; k.y = t.y; k.h = 1.4; k.vx = t.vx; k.vz = t.vz; k.r = T.trafficRadius; k.mass = T.trafficMass;
    k.car = null; k.onKick = null;
    list.push(k);
  }
}
function slowCar(share) {
  // `this` is the kicker
  const c = this.car;
  const k = 1 - Math.min(0.03, share);
  c.vx *= k; c.vz *= k;
}

// Roadsters bump off each other (nobody gets hurt: they're invincible). A remote car is moved by
// its own device, so only the local car takes the push (the other device does the same).
function collidePlayers(sim) {
  const cars = sim.cars;
  for (let i = 0; i < cars.length; i++) {
    for (let k = i + 1; k < cars.length; k++) bumpCars(sim, cars[i], cars[k]);
  }
}
function bumpCars(sim, a, b) {
  if (a.remote && b.remote) return;
  if (Math.abs(a.y - b.y) > T.carHeight) return;
  let nx = b.x - a.x, nz = b.z - a.z;
  const d = Math.hypot(nx, nz);
  const minD = 2 * T.carRadius + 0.6;
  if (d >= minD || d < 1e-6) return;
  nx /= d; nz /= d;
  const share = a.remote || b.remote ? 1 : 0.5; // one local car takes the whole push
  const pen = (minD - d) * share;
  if (!a.remote) { a.x -= nx * pen; a.z -= nz * pen; }
  if (!b.remote) { b.x += nx * pen; b.z += nz * pen; }
  const closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
  if (closing <= 0) return;
  const j = closing * (1 + 0.4) * share;
  if (!a.remote) { a.vx -= j * nx; a.vz -= j * nz; }
  if (!b.remote) { b.vx += j * nx; b.vz += j * nz; }
  if (closing > 3) sim.events.push({ type: 'bump', x: (a.x + b.x) / 2, y: a.y, z: (a.z + b.z) / 2, power: closing, player: a.remote ? b.id : b.remote ? a.id : -1 });
}

// ---------------------------------------------------------------- the Roadster
function stepCar(sim, c, inp, dt) {
  const throttle = clamp(inp.throttle || 0, 0, 1);
  const brake = clamp(inp.brake || 0, 0, 1);
  const steer = clamp(inp.steer || 0, -1, 1);

  // thrusters + fuel
  if (sim.infiniteFuel) c.fuel = T.fuelMax;
  if (c.fuelLock && c.fuel >= T.fuelRelock) c.fuelLock = false;
  const canThrust = !c.fuelLock && c.fuel > 0;
  const jetting = !!inp.jet && canThrust;
  const boosting = !!inp.boost && canThrust;
  c.jet = approach(c.jet, jetting ? 1 : 0, dt * 8);
  c.boost = approach(c.boost, boosting ? 1 : 0, dt * 8);
  if (jetting) c.fuel -= T.jetDrain * dt;
  if (boosting) c.fuel -= T.boostDrain * dt;
  if (!jetting && !boosting) c.fuel += (c.grounded ? T.fuelRegenGround : T.fuelRegenAir) * dt;
  if (c.fuel <= 0) { c.fuel = 0; c.fuelLock = true; }
  c.fuel = Math.min(c.fuel, T.fuelMax);

  let fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
  let vf = c.vx * fx + c.vz * fz;

  // steering (turn right = yaw decreases; reversing flips it like a real car)
  if (c.grounded) {
    const s = Math.abs(vf);
    const factor = Math.min(1, s / T.steerFullSpeed) / (1 + s / T.steerHighSpeed);
    c.yaw -= steer * T.yawRate * factor * Math.sign(vf || 1) * dt;
  } else {
    c.yaw -= steer * T.airYawRate * dt;
  }
  fx = Math.sin(c.yaw); fz = Math.cos(c.yaw);
  const rx = -fz, rz = fx;
  vf = c.vx * fx + c.vz * fz;
  let vl = c.vx * rx + c.vz * rz;

  const top = T.topSpeed;
  if (c.grounded) {
    if (throttle > 0 && vf < top) vf += throttle * T.accel * (1 - 0.6 * Math.max(0, vf) / top) * dt;
    if (brake > 0) {
      if (vf > 0.5) vf -= brake * T.brakeDecel * dt;
      else if (vf > -T.reverseSpeed) vf -= brake * T.reverseAccel * dt;
    }
    if (!throttle && !brake && !boosting) vf = approach(vf, 0, T.coastDecel * dt);
    vf -= (vf * T.rollDrag + T.aeroDrag * vf * Math.abs(vf)) * dt;
    const grip = inp.handbrake ? T.handbrakeGrip : T.grip;
    const nvl = vl * Math.exp(-grip * dt);
    vf += Math.sign(vf) * Math.abs(vl - nvl) * T.gripConvert;
    vl = nvl;
    if (inp.handbrake) vf = approach(vf, 0, 6 * dt);
  } else {
    if (throttle > 0 && vf < top) vf += throttle * T.airThrottle * dt;
    const nvl = vl * Math.exp(-T.airGrip * dt);
    vf += Math.sign(vf || 1) * Math.abs(vl - nvl) * 0.8;
    vl = nvl;
    vf -= vf * T.airDrag * dt;
  }
  if (boosting && vf < T.boostTopSpeed) vf += T.boostAccel * dt;
  if (!boosting && vf > top) vf -= (vf - top) * T.overSpeedDecay * dt;

  c.vx = fx * vf + rx * vl;
  c.vz = fz * vf + rz * vl;

  // vertical
  if (c.grounded && jetting) {
    c.vy = Math.max(c.vy, T.jetLaunch);
    c.grounded = false;
  }
  if (!c.grounded) {
    c.vy -= T.gravity * dt;
    if (jetting && c.vy < T.jetMaxClimb) c.vy += T.jetAccel * dt;
  }

  // move horizontally, then resolve what we hit
  const px = c.x, pz = c.z;
  c.x += c.vx * dt;
  c.z += c.vz * dt;
  const yLo = c.y, yHi = c.y + T.carHeight;
  for (const o of [T.carCircleOffset, -T.carCircleOffset]) {
    collideCircleBlocks(sim, c, c.x + fx * o, c.z + fz * o, T.carRadius, yLo, yHi, T.carMass, true);
  }
  collideCarTraffic(sim, c, fx, fz);
  kickDebris(sim, c);
  // ramp sides / tall ends are walls
  if (rampHeight(sim.world, c.x, c.z) > c.y + T.stepUp) {
    c.x = px; c.z = pz;
    c.vx *= -0.2; c.vz *= -0.2;
    sim.events.push({ type: 'bump', x: c.x, y: c.y, z: c.z, power: 3, player: c.id });
  }
  keepInBounds(sim, c);

  // vertical: follow the ground / land / fall
  const prevY = c.y;
  if (!c.grounded) c.y += c.vy * dt;
  const sup = supportHeight(sim, c.x, c.z, Math.max(prevY, c.y) + T.stepUp);
  if (c.grounded) {
    const drop = c.y - sup;
    if (drop < 0) {
      // climbing a ramp or a kerb: vertical speed carries over so the ramp's end launches us
      c.vy = (sup - c.y) / dt;
      c.y = sup;
    } else if (drop > Math.abs(vf) * dt * 0.6 + 0.05) {
      c.grounded = false; // drove off an edge (or the end of a ramp)
      if (c.vy > 0) c.vy *= T.rampLaunch;
    } else {
      c.y = sup;
      c.vy = 0; // stuck to the ground
    }
  } else if (c.y <= sup) {
    if (c.vy < -T.poundSpeed && groundPound(sim, c)) {
      // smashed through a roof: keep falling
    } else {
      land(sim, c, sup);
    }
  }
  if (!c.grounded) c.airTime += dt;

  // looks
  c.speed = Math.hypot(c.vx, c.vz);
  c.wheelSpin += (vf / 0.36) * dt;
  const slope = c.grounded ? Math.atan2(rampHeight(sim.world, c.x + fx, c.z + fz) - rampHeight(sim.world, c.x - fx, c.z - fz), 2) : 0;
  const targetPitch = c.grounded ? slope : clamp(Math.atan2(c.vy, Math.max(4, c.speed)) * 0.7, -0.6, 0.6);
  c.pitch = approach(c.pitch, targetPitch, dt * 3);
  const targetRoll = c.grounded ? clamp(steer * Math.min(1, c.speed / 30) * 0.06 + vl * 0.01, -0.15, 0.15) : steer * 0.3;
  c.roll = approach(c.roll, targetRoll, dt * 2);
  if (c.speed > sim.stats.topSpeed) sim.stats.topSpeed = c.speed;
}

function land(sim, c, sup) {
  const impact = -c.vy;
  c.y = sup;
  c.vy = 0;
  c.grounded = true;
  if (impact > 6) sim.events.push({ type: 'land', x: c.x, y: c.y, z: c.z, power: impact, player: c.id });
  if (c.airTime > 1.5) {
    const pts = Math.round(c.airTime * POINTS.airPerSec);
    addPoints(sim, pts);
    sim.events.push({ type: 'air', x: c.x, y: c.y, z: c.z, power: c.airTime, points: pts, player: c.id });
  }
  if (c.airTime > sim.stats.bestAir) sim.stats.bestAir = c.airTime;
  c.airTime = 0;
}

/** Landing hard on a roof breaks the blocks under the car. Returns true if anything broke. */
function groundPound(sim, c) {
  let any = false;
  forBlocksNear(sim, c.x, c.z, 2.2, (b) => {
    const top = b.y + b.hy;
    if (top > c.y + T.stepUp || top < c.y - 2) return;
    if (Math.abs(b.x - c.x) > b.hx + 1.5 || Math.abs(b.z - c.z) > b.hz + 1.5) return;
    if (-c.vy < b.strength) return;
    breakBlock(sim, b, c.vx * 0.3, c.vy * 0.5, c.vz * 0.3);
    c.vy *= 1 - (b.mass / (T.carMass + b.mass)) * 0.5;
    any = true;
  });
  return any;
}

/** Highest surface under (x, z) that is no higher than `maxTop` (ramps and unbroken block tops). */
export function supportHeight(sim, x, z, maxTop) {
  let h = rampHeight(sim.world, x, z);
  forBlocksNear(sim, x, z, 0, (b) => {
    const top = b.y + b.hy;
    if (top > h && top <= maxTop && Math.abs(x - b.x) <= b.hx && Math.abs(z - b.z) <= b.hz) h = top;
  });
  return h;
}

/** True if (x, y, z) is inside an unbroken block (used to keep the camera out of buildings). */
export function solidAt(sim, x, y, z) {
  let hit = false;
  forBlocksNear(sim, x, z, 0, (b) => {
    if (!hit && Math.abs(x - b.x) < b.hx + 0.3 && Math.abs(z - b.z) < b.hz + 0.3 && Math.abs(y - b.y) < b.hy + 0.3) hit = true;
  });
  return hit;
}

function keepInBounds(sim, c) {
  const B = sim.world.bounds;
  if (c.x > B) { c.x = B; c.vx = -Math.abs(c.vx) * 0.3; }
  if (c.x < -B) { c.x = -B; c.vx = Math.abs(c.vx) * 0.3; }
  if (c.z > B) { c.z = B; c.vz = -Math.abs(c.vz) * 0.3; }
  if (c.z < -B) { c.z = -B; c.vz = Math.abs(c.vz) * 0.3; }
}

// ---------------------------------------------------------------- blocks
/** Visit each unbroken block whose hash cells touch the square around (x, z), once. */
function forBlocksNear(sim, x, z, r, fn) {
  const { hash, blocks } = sim.world;
  const q = ++sim.q;
  const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r) / CELL);
  const z0 = Math.floor((z - r) / CELL), z1 = Math.floor((z + r) / CELL);
  for (let ix = x0; ix <= x1; ix++) {
    for (let iz = z0; iz <= z1; iz++) {
      const list = hash.get(cellKey(ix, iz));
      if (!list) continue;
      for (let n = 0; n < list.length; n++) {
        const b = blocks[list[n]];
        if (!b.alive || b.q === q) continue;
        b.q = q;
        fn(b);
      }
    }
  }
}

/**
 * Push a moving circle (a car's front or back, or a wreck) out of blocks, or smash the blocks
 * if it hits them hard enough. `body` has x, z, vx, vy, vz; the circle sits at (cx, cz).
 */
export function collideCircleBlocks(sim, body, cx, cz, r, yLo, yHi, mass, isPlayer) {
  forBlocksNear(sim, cx, cz, r, (b) => {
    const top = b.y + b.hy;
    const bottom = b.y - b.hy;
    if (top <= yLo + T.stepUp || bottom >= yHi) return; // under us (we drive on it) or above us
    const px = clamp(cx, b.x - b.hx, b.x + b.hx);
    const pz = clamp(cz, b.z - b.hz, b.z + b.hz);
    let nx = cx - px, nz = cz - pz;
    let d = Math.hypot(nx, nz);
    if (d >= r) return;
    let pen;
    if (d > 1e-6) {
      nx /= d; nz /= d;
      pen = r - d;
    } else {
      // centre inside the box: push out the short way
      const ox = b.hx - Math.abs(cx - b.x), oz = b.hz - Math.abs(cz - b.z);
      if (ox < oz) { nx = Math.sign(cx - b.x) || 1; nz = 0; pen = ox + r; }
      else { nx = 0; nz = Math.sign(cz - b.z) || 1; pen = oz + r; }
    }
    const vn = body.vx * nx + body.vz * nz; // < 0 when moving into the block
    if (-vn >= b.strength) {
      // smash it: the block takes some of our momentum with it
      const share = (b.mass / (mass + b.mass)) * T.breakDrag;
      breakBlock(sim, b, body.vx * (1 + sim.rnd() * 0.3), Math.abs(vn) * 0.15 + 1 + sim.rnd() * 3, body.vz * (1 + sim.rnd() * 0.3));
      body.vx -= vn * nx * share * 1.0 + body.vx * share * 0.3;
      body.vz -= vn * nz * share * 1.0 + body.vz * share * 0.3;
      if (isPlayer) sim.events.push({ type: 'smash', x: b.x, y: b.y, z: b.z, power: -vn, mat: b.mat, player: sim.actor });
    } else {
      body.x += nx * pen;
      body.z += nz * pen;
      if (vn < 0) {
        body.vx -= (1 + T.restitution) * vn * nx;
        body.vz -= (1 + T.restitution) * vn * nz;
        // scrape
        body.vx *= 0.97; body.vz *= 0.97;
        if (isPlayer && -vn > 2) sim.events.push({ type: 'bump', x: px, y: b.y, z: pz, power: -vn, player: sim.actor });
      }
    }
  });
}

/** Turn a block into flying debris. Blocks resting on it start to fall; buildings may collapse. */
export function breakBlock(sim, b, vx, vy, vz, delay = 0) {
  if (!b.alive) return;
  shatterKind(sim, b);
  // first-hand breaks are shared in an online party; what falls because of them follows by itself
  if (sim.breakLog && !sim.quiet && !cascading) sim.breakLog.push(b.i, round2(vx), round2(vy), round2(vz));
  b.alive = false;
  b.vx = vx; b.vy = vy; b.vz = vz;
  // a chunky block hit first-hand shatters on the spot; one that loses its support falls whole
  // and shatters when it lands (stepDebris)
  if (!cascading && delay <= 0 && shatterBlock(sim, b, vx, vy, vz, Math.hypot(vx, vy, vz))) {
    // (gone: drawn as its pieces from now on)
  } else {
    b.active = true;
    const spin = 2 + Math.hypot(vx, vz) * 0.15;
    b.wx = (sim.rnd() - 0.5) * spin; b.wy = (sim.rnd() - 0.5) * spin; b.wz = (sim.rnd() - 0.5) * spin;
    b.delay = delay;
    b.sleepT = 0;
    sim.debris.push(b);
    sim.broken.push(b);
  }
  if (!sim.quiet) {
    sim.stats.smashed += 1;
    addPoints(sim, pointsFor(b));
    if (b.building >= 0) sim.world.buildings[b.building].lastHitBy = sim.actor;
  }
  if (sim.debris.length > T.maxActiveDebris) forceSleep(sim, sim.debris.shift());

  cascading += 1;
  // whatever rested on this block now falls
  let a = b.above;
  let k = 0;
  while (a >= 0) {
    const up = sim.world.blocks[a];
    if (!up.alive) break;
    k += 1;
    breakBlockLoose(sim, up, delay + 0.06 * k); // bottom first, so the column crumbles down
    a = up.above;
  }

  if (b.building >= 0) {
    const bd = sim.world.buildings[b.building];
    if (b.floor === 0) bd.groundAlive -= 1;
    if (!bd.collapsed && bd.groundAlive <= bd.groundTotal * T.collapseRatio) collapseBuilding(sim, bd);
  }
  cascading -= 1;
}
let cascading = 0; // > 0 while breakBlock is knocking down what rested on a block

/** What a block shatters into ('stone' | 'wood' | 'metal', or null: it stays whole). Worked out once. */
function shatterKind(sim, b) {
  if (b.fk === undefined) {
    if (!sim.houses) sim.houses = houseIds(sim.world);
    b.fk = rubbleKind(b, styleOf(b, sim.houses));
    b.fcol = b.fk ? rubbleColor(b, b.fk) : 0;
  }
  return b.fk;
}

/** Turn block b into flying pieces. False if it doesn't shatter (or there's no room for pieces). */
function shatterBlock(sim, b, vx, vy, vz, impact) {
  const kind = shatterKind(sim, b);
  if (!kind) return false;
  if (!shatter(sim.frags, b, kind, b.fcol, vx, vy, vz, impact)) return false;
  b.active = false;
  b.gone = true;
  sim.dirty.push(b); // the renderer hides it
  return true;
}
const round2 = (v) => Math.round(v * 100) / 100;

// a block that loses its support: falls with a little wobble, no extra score burst
function breakBlockLoose(sim, b, delay) {
  breakBlock(sim, b, (sim.rnd() - 0.5) * 1.5, 0, (sim.rnd() - 0.5) * 1.5, delay);
}

function collapseBuilding(sim, bd) {
  bd.collapsed = true;
  if (sim.quiet) {
    // another player's building: the dust shows here, the points are theirs
    sim.events.push({ type: 'collapse', x: bd.cx, y: 0, z: bd.cz, power: bd.blocks.length, points: 0, player: -1, building: bd.id, remote: true });
  } else {
    sim.stats.buildingsDown += 1;
    addPoints(sim, POINTS.buildingDown);
    sim.events.push({ type: 'collapse', x: bd.cx, y: 0, z: bd.cz, power: bd.blocks.length, points: POINTS.buildingDown, player: sim.actor, building: bd.id });
  }
  for (const idx of bd.blocks) {
    const b = sim.world.blocks[idx];
    if (!b.alive) continue;
    const ox = b.x - bd.cx, oz = b.z - bd.cz;
    const d = Math.hypot(ox, oz) || 1;
    // floors go one after another, top a little later, leaning outwards
    breakBlock(sim, b, (ox / d) * (0.5 + sim.rnd() * 1.5), 0, (oz / d) * (0.5 + sim.rnd() * 1.5), b.floor * 0.06 + sim.rnd() * 0.15);
  }
}

function pointsFor(b) {
  return MATERIALS[b.mat] ? MATERIALS[b.mat].points : 1;
}

// ---------------------------------------------------------------- debris
function stepDebris(sim, dt) {
  const list = sim.debris;
  for (let i = list.length - 1; i >= 0; i--) {
    const d = list[i];
    if (d.delay > 0) { d.delay -= dt; continue; }
    // a chunky storey crumbles the moment it starts to fall (if there's room for more pieces;
    // otherwise it falls whole and bursts where it lands, below)
    if (d.fk && !d.crumbled) {
      d.crumbled = true;
      if (shatterBlock(sim, d, d.vx, d.vy, d.vz, 1)) { list.splice(i, 1); continue; }
    }
    d.vy -= T.gravity * dt;
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.z += d.vz * dt;
    d.rx += d.wx * dt; d.ry += d.wy * dt; d.rz += d.wz * dt;

    let resting = false;
    // the ground (and ramps)
    const g = rampHeight(sim.world, d.x, d.z);
    const half = Math.min(d.hx, d.hy, d.hz);
    const bottomHalf = d.hy * 0.6 + half * 0.4; // rough: rotated boxes sit a bit lower than upright ones
    // a chunky piece bursts into pieces the moment it lands on anything (ground, a roof, a pile)
    if (d.fk !== null && d.vy <= 0) {
      const under = Math.max(g, restTop(sim.frags, d.x, d.z, Math.max(d.hx, d.hz) * 0.8), supportHeight(sim, d.x, d.z, d.y));
      if (d.y - bottomHalf <= under + 0.05 && shatterBlock(sim, d, d.vx, Math.min(3, -d.vy * 0.2), d.vz, Math.hypot(d.vx, d.vy, d.vz))) {
        list.splice(i, 1);
        continue;
      }
    }
    if (d.y - bottomHalf < g) {
      d.y = g + bottomHalf;
      if (d.vy < 0) d.vy = -d.vy * T.debrisBounce;
      if (d.vy < 1) { d.vy = 0; resting = true; }
      d.vx *= Math.pow(T.debrisFriction, dt * 10);
      d.vz *= Math.pow(T.debrisFriction, dt * 10);
      d.wx *= 0.9; d.wy *= 0.9; d.wz *= 0.9;
    }
    // resting rubble: falling pieces pile up on it instead of sinking through
    if (d.vy < 0) {
      const top = rubbleTop(sim, d);
      if (top > -Infinity && d.y - bottomHalf < top && d.y > top - 0.5) {
        d.y = top + bottomHalf;
        d.vy = -d.vy * T.debrisBounce;
        if (d.vy < 1) { d.vy = 0; resting = true; }
        d.vx *= 0.9; d.vz *= 0.9;
      }
    }
    // unbroken blocks (land on roofs, bounce off walls)
    forBlocksNear(sim, d.x, d.z, Math.max(d.hx, d.hz), (b) => {
      const ox = d.hx * 0.8 + b.hx - Math.abs(d.x - b.x);
      const oy = bottomHalf + b.hy - Math.abs(d.y - b.y);
      const oz = d.hz * 0.8 + b.hz - Math.abs(d.z - b.z);
      if (ox <= 0 || oy <= 0 || oz <= 0) return;
      if (oy <= ox && oy <= oz) {
        const s = Math.sign(d.y - b.y) || 1;
        d.y += s * oy;
        if (d.vy * s < 0) d.vy = -d.vy * T.debrisBounce;
        if (s > 0 && Math.abs(d.vy) < 1) { d.vy = 0; resting = true; d.vx *= 0.95; d.vz *= 0.95; }
      } else if (ox <= oz) {
        const s = Math.sign(d.x - b.x) || 1;
        d.x += s * ox;
        if (d.vx * s < 0) d.vx = -d.vx * T.debrisBounce;
      } else {
        const s = Math.sign(d.z - b.z) || 1;
        d.z += s * oz;
        if (d.vz * s < 0) d.vz = -d.vz * T.debrisBounce;
      }
    });
    if (Math.abs(d.x) > sim.world.bounds + 40 || Math.abs(d.z) > sim.world.bounds + 40) resting = true;

    if (resting && d.vx * d.vx + d.vz * d.vz < 0.6) {
      d.sleepT += dt;
      if (d.sleepT > 0.5) {
        list.splice(i, 1);
        sleepDebris(sim, d);
      }
    } else {
      d.sleepT = 0;
    }
  }
}

function sleepDebris(sim, d) {
  d.active = false;
  d.vx = d.vy = d.vz = 0;
  d.wx = d.wy = d.wz = 0;
  // settle flat on whichever face is nearest
  const q = Math.PI / 2;
  d.rx = Math.round(d.rx / q) * q;
  d.rz = Math.round(d.rz / q) * q;
  const k = cellKey(Math.floor(d.x / CELL), Math.floor(d.z / CELL));
  let list = sim.rubble.get(k);
  if (!list) sim.rubble.set(k, (list = []));
  list.push(d);
  d.cell = k;
  sim.dirty.push(d);
}

// Too many pieces moving at once: the oldest drops straight to the ground and rests.
function forceSleep(sim, d) {
  d.y = rampHeight(sim.world, d.x, d.z) + d.hy;
  d.delay = 0;
  sleepDebris(sim, d);
}

function wake(sim, d) {
  d.active = true;
  d.sleepT = 0;
  const list = sim.rubble.get(d.cell);
  if (list) {
    const i = list.indexOf(d);
    if (i >= 0) list.splice(i, 1);
    // pieces resting on this one fall too
    for (let n = list.length - 1; n >= 0; n--) {
      const o = list[n];
      if (o.y > d.y && Math.abs(o.x - d.x) < o.hx + d.hx && Math.abs(o.z - d.z) < o.hz + d.hz) {
        list.splice(n, 1);
        o.active = true;
        o.sleepT = 0;
        sim.debris.push(o);
      }
    }
  }
  d.cell = -1;
  sim.debris.push(d);
  if (sim.debris.length > T.maxActiveDebris) forceSleep(sim, sim.debris.shift());
}

/** Top of the highest resting piece under falling piece `d` (or -Infinity). */
function rubbleTop(sim, d) {
  let top = -Infinity;
  const x0 = Math.floor((d.x - 2) / CELL), x1 = Math.floor((d.x + 2) / CELL);
  const z0 = Math.floor((d.z - 2) / CELL), z1 = Math.floor((d.z + 2) / CELL);
  for (let ix = x0; ix <= x1; ix++) {
    for (let iz = z0; iz <= z1; iz++) {
      const list = sim.rubble.get(cellKey(ix, iz));
      if (!list) continue;
      for (const o of list) {
        if (Math.abs(o.x - d.x) > (o.hx + d.hx) * 0.7 || Math.abs(o.z - d.z) > (o.hz + d.hz) * 0.7) continue;
        const t = o.y + Math.min(o.hx, o.hy, o.hz);
        if (t > top) top = t;
      }
    }
  }
  return top;
}

/** The car shoves debris it drives into (and wakes it up). */
function kickDebris(sim, c) {
  const list = sim.broken;
  const reach = T.carCircleOffset + T.carRadius + 0.5;
  const speed = Math.hypot(c.vx, c.vz);
  for (let i = 0; i < list.length; i++) {
    const d = list[i];
    if (d.delay > 0 || d.gone) continue;
    const dx = d.x - c.x, dz = d.z - c.z;
    if (dx * dx + dz * dz > (reach + d.hx) * (reach + d.hx)) continue;
    if (d.y - d.hy > c.y + T.carHeight || d.y + d.hy < c.y) continue;
    const rel = (c.vx - d.vx) * dx + (c.vz - d.vz) * dz;
    if (rel <= 0) continue; // already moving away from us
    const dist = Math.hypot(dx, dz) || 1;
    const k = T.debrisKick * (0.8 + sim.rnd() * 0.4);
    d.vx = c.vx * k + (dx / dist) * 2;
    d.vz = c.vz * k + (dz / dist) * 2;
    d.vy = Math.max(d.vy, 1.5 + speed * 0.12 * sim.rnd());
    d.wx += (sim.rnd() - 0.5) * 4; d.wz += (sim.rnd() - 0.5) * 4;
    d.sleepT = 0;
    if (!d.active) wake(sim, d);
    const share = d.mass / (T.carMass + d.mass) * 0.25;
    c.vx -= c.vx * share; c.vz -= c.vz * share;
  }
}

// ---------------------------------------------------------------- traffic
function createTraffic(i) {
  return {
    id: i, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, roll: 0,
    wy: 0, wp: 0, wr: 0, dir: 0, speed: 0, cruise: 12, nextDir: 0,
    ix: 0, iz: 0, wrecked: false, settled: 0, grounded: true,
    color: i,
  };
}

const roadIndexAhead = (v, sign) => (sign > 0 ? Math.floor(v / SPACING) + 1 : Math.ceil(v / SPACING) - 1);
const laneOffset = (dir) => [LANE, -LANE, -LANE, LANE][dir]; // cross offset of the lane for each direction

function spawnTraffic(sim, t, awayFrom = null) {
  const r = sim.rnd;
  for (let tries = 0; tries < 20; tries++) {
    t.dir = Math.floor(r() * 4);
    const road = (Math.floor(r() * (2 * ROADS + 1)) - ROADS) * SPACING;
    const along = (Math.floor(r() * (2 * ROADS)) - ROADS + 0.3 + r() * 0.4) * SPACING;
    if (DX[t.dir]) { t.x = along; t.z = road + laneOffset(t.dir); }
    else { t.z = along; t.x = road + laneOffset(t.dir); }
    const away = !awayFrom ? [] : Array.isArray(awayFrom) ? awayFrom : [awayFrom];
    if (away.every((a) => Math.hypot(t.x - a.x, t.z - a.z) > 160)) break;
  }
  t.y = 0; t.vy = 0; t.pitch = 0; t.roll = 0; t.wrecked = false; t.settled = 0; t.grounded = true; t.lastHitBy = -1;
  t.wy = t.wp = t.wr = 0;
  t.cruise = T.trafficSpeedMin + r() * (T.trafficSpeedMax - T.trafficSpeedMin);
  t.speed = t.cruise;
  t.yaw = YAW[t.dir];
  planNextIntersection(sim, t);
  return t;
}

// Pick the next intersection along our direction: one block on from the intersection we just used
// (`fromIntersection`), or, right after spawning, the first one ahead.
function planNextIntersection(sim, t, fromIntersection = false) {
  if (fromIntersection) {
    t.ix += DX[t.dir] * SPACING;
    t.iz += DZ[t.dir] * SPACING;
  } else {
    const along = DX[t.dir] ? t.x : t.z;
    const cross = roadIndexAhead(along, DX[t.dir] + DZ[t.dir]) * SPACING;
    if (DX[t.dir]) { t.ix = cross; t.iz = Math.round((t.z - laneOffset(t.dir)) / SPACING) * SPACING; }
    else { t.iz = cross; t.ix = Math.round((t.x - laneOffset(t.dir)) / SPACING) * SPACING; }
  }
  // choose where to go there: straight, left or right, never off the map, never a U-turn
  const options = [];
  for (const d of [t.dir, (t.dir + 1) % 4, (t.dir + 3) % 4]) {
    const nx = t.ix + DX[d] * SPACING, nz = t.iz + DZ[d] * SPACING;
    if (Math.abs(nx) <= ROAD_MAX && Math.abs(nz) <= ROAD_MAX) options.push(d);
  }
  if (!options.length) options.push((t.dir + 2) % 4);
  // straight a bit more often than turning
  const weights = options.map((d) => (d === t.dir ? 2 : 1));
  let pickN = sim.rnd() * weights.reduce((a, b) => a + b, 0);
  t.nextDir = options[0];
  for (let k = 0; k < options.length; k++) { pickN -= weights[k]; if (pickN <= 0) { t.nextDir = options[k]; break; } }
}

function stepTraffic(sim, dt) {
  for (const t of sim.traffic) {
    if (t.wrecked) { stepWreck(sim, t, dt); continue; }
    // slow for anything in our lane just ahead (the player or another car)
    const fx = DX[t.dir], fz = DZ[t.dir];
    let target = t.cruise;
    const ahead = (ox, oz, oy) => {
      const dx = ox - t.x, dz = oz - t.z;
      const along = dx * fx + dz * fz;
      const side = Math.abs(dx * -fz + dz * fx);
      return along > 0 && along < 14 && side < 2.6 && Math.abs(oy - t.y) < 3 ? along : Infinity;
    };
    let gap = Infinity;
    for (const c of sim.cars) gap = Math.min(gap, ahead(c.x, c.z, c.y));
    for (const o of sim.traffic) if (o !== t && !o.wrecked) gap = Math.min(gap, ahead(o.x, o.z, o.y));
    if (gap < 14) target = gap < 6 ? 0 : t.cruise * ((gap - 6) / 8);
    t.speed = approach(t.speed, target, (target < t.speed ? 20 : 5) * dt);
    t.x += fx * t.speed * dt;
    t.z += fz * t.speed * dt;
    t.vx = fx * t.speed; t.vz = fz * t.speed; t.vy = 0;

    // reached the turn point?
    const nd = t.nextDir;
    const s = fx ? t.x * fx : t.z * fz;
    let sTurn;
    if (nd === t.dir) sTurn = fx ? t.ix * fx : t.iz * fz;
    else if (fx) sTurn = (t.ix + laneOffset(nd)) * fx; // new lane runs along z at x = ix + offset
    else sTurn = (t.iz + laneOffset(nd)) * fz;
    if (s >= sTurn) {
      if (nd !== t.dir) {
        if (fx) t.x = t.ix + laneOffset(nd); else t.z = t.iz + laneOffset(nd);
        t.dir = nd;
      }
      planNextIntersection(sim, t, true);
    }
    // ease the heading round corners (looks only)
    t.yaw = approachAngle(t.yaw, YAW[t.dir], dt * 7);
  }
}

function stepWreck(sim, t, dt) {
  sim.actor = t.lastHitBy ?? -1; // what this wreck smashes counts for whoever wrecked it
  t.vy -= T.gravity * dt;
  t.x += t.vx * dt;
  t.y += t.vy * dt;
  t.z += t.vz * dt;
  t.yaw += t.wy * dt; t.pitch += t.wp * dt; t.roll += t.wr * dt;
  const g = rampHeight(sim.world, t.x, t.z);
  t.grounded = false;
  if (t.y <= g) {
    t.y = g;
    if (t.vy < 0) t.vy = -t.vy * 0.3;
    if (t.vy < 1.5) t.vy = 0;
    t.grounded = true;
    const f = Math.exp(-2.5 * dt);
    t.vx *= f; t.vz *= f;
    t.wy *= f; t.wp *= f; t.wr *= f;
  }
  const speed = Math.hypot(t.vx, t.vz);
  if (speed > 1) collideCircleBlocks(sim, t, t.x, t.z, T.trafficRadius * 0.8, t.y, t.y + 1.4, T.trafficMass, false);
  // a flying wreck can wreck other traffic (chain reactions)
  if (speed > T.wreckSpeed) {
    for (const o of sim.traffic) if (o !== t) collideCars(sim, t, T.trafficMass, t.x, t.z, T.trafficRadius, o, 1, false);
  }
  keepInBounds(sim, t);
  if (t.grounded && speed < 0.5 && Math.abs(t.vy) < 0.5) {
    t.settled += dt;
    // come to rest flat: wheels down or on its roof, whichever is closer
    const q = Math.PI;
    t.roll = approach(t.roll, Math.round(t.roll / q) * q, dt * 2);
    t.pitch = approach(t.pitch, Math.round(t.pitch / q) * q, dt * 2);
    t.wy = t.wp = t.wr = 0;
    if (t.settled > T.wreckRespawnSecs && nearestCar(sim, t.x, t.z) > 150) spawnTraffic(sim, t, sim.cars);
  } else {
    t.settled = 0;
  }
}

function collideCarTraffic(sim, c, fx, fz) {
  for (const t of sim.traffic) {
    const dx = t.x - c.x, dz = t.z - c.z;
    if (dx * dx + dz * dz > 49) continue;
    for (const o of [T.carCircleOffset, -T.carCircleOffset]) {
      collideCars(sim, c, T.carMass, c.x + fx * o, c.z + fz * o, T.carRadius, t, T.playerImpactScale, true);
    }
  }
}

/**
 * A moving body (the player, or a flying wreck) with a circle at (cx, cz) against car `t`.
 * `selfScale` softens how much speed the mover loses (the player keeps most of theirs).
 */
function collideCars(sim, a, massA, cx, cz, ra, t, selfScale, isPlayer) {
  if (Math.abs(a.y - t.y) > 1.6) return;
  let nx = t.x - cx, nz = t.z - cz;
  const d = Math.hypot(nx, nz);
  const minD = ra + T.trafficRadius;
  if (d >= minD || d < 1e-6) return;
  nx /= d; nz /= d;
  const pen = minD - d;
  const mA = massA, mB = T.trafficMass;
  // separate (the lighter one moves more)
  a.x -= nx * pen * (mB / (mA + mB));
  a.z -= nz * pen * (mB / (mA + mB));
  t.x += nx * pen * (mA / (mA + mB));
  t.z += nz * pen * (mA / (mA + mB));
  const closing = (a.vx - t.vx) * nx + (a.vz - t.vz) * nz;
  if (closing <= 0) return;
  const j = (1 + 0.3) * closing / (1 / mA + 1 / mB);
  a.vx -= (j / mA) * nx * selfScale;
  a.vz -= (j / mA) * nz * selfScale;
  if (!t.wrecked && closing < T.wreckSpeed) {
    t.speed = Math.max(0, t.speed - closing); // a nudge: it just slows down
    return;
  }
  t.vx += (j / mB) * nx;
  t.vz += (j / mB) * nz;
  const launch = Math.min(T.maxLaunch, closing * T.launchUp);
  t.vy = Math.max(t.vy, launch);
  const spin = closing * 0.15;
  t.wy += (sim.rnd() - 0.5) * spin;
  t.wp += (sim.rnd() - 0.5) * spin;
  t.wr += (sim.rnd() - 0.5) * spin * 1.5;
  if (!t.wrecked) {
    t.wrecked = true;
    t.settled = 0;
    t.lastHitBy = sim.actor;
    sim.stats.wrecked += 1;
    addPoints(sim, POINTS.carWreck);
    sim.events.push({ type: 'wreck', x: t.x, y: t.y, z: t.z, power: closing, points: POINTS.carWreck, byPlayer: isPlayer, player: sim.actor });
  } else if (isPlayer) {
    sim.events.push({ type: 'bump', x: t.x, y: t.y, z: t.z, power: closing, player: sim.actor });
  }
}

// ---------------------------------------------------------------- balloons
// Hot-air balloons drift slowly over the map. Fly into one to pop it.
function spawnBalloon(sim, b, spot) {
  b.x = spot.x; b.z = spot.z; b.y = spot.y;
  b.home = spot;
  b.phase = sim.rnd() * Math.PI * 2;
  b.alive = true;
  b.respawn = 0;
  b.color = b.id;
  return b;
}

function stepBalloons(sim, dt) {
  for (const b of sim.balloons) {
    if (!b.alive) {
      b.respawn -= dt;
      if (b.respawn <= 0 && nearestCar(sim, b.home.x, b.home.z) > 120) spawnBalloon(sim, b, b.home);
      continue;
    }
    // a slow lazy circle around its home spot, bobbing up and down
    b.phase += dt * 0.05;
    b.x = b.home.x + Math.cos(b.phase) * 40;
    b.z = b.home.z + Math.sin(b.phase) * 40;
    b.y = b.home.y + Math.sin(b.phase * 7) * 3;
    for (const c of sim.cars) {
      if (c.remote) continue; // their device pops it for them
      const dx = c.x - b.x, dy = c.y + 0.6 - b.y, dz = c.z - b.z;
      if (dx * dx + dy * dy + dz * dz > (T.balloonRadius + 1.5) ** 2) continue;
      b.alive = false;
      b.respawn = T.balloonRespawnSecs;
      sim.actor = c.id;
      sim.stats.popped = (sim.stats.popped || 0) + 1;
      addPoints(sim, POINTS.balloon);
      sim.events.push({ type: 'pop', x: b.x, y: b.y, z: b.z, power: 10, points: POINTS.balloon, player: c.id, balloon: b.id });
      c.vy *= 0.6; // a soft bounce, not a wall
      break;
    }
  }
}

/** Distance from (x, z) to the closest player. */
export function nearestCar(sim, x, z) {
  let d = Infinity;
  for (const c of sim.cars) d = Math.min(d, Math.hypot(c.x - x, c.z - z));
  return d;
}

// ---------------------------------------------------------------- helpers
export function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
export function approach(v, target, maxStep) {
  if (v < target) return Math.min(target, v + maxStep);
  return Math.max(target, v - maxStep);
}
function approachAngle(a, target, maxStep) {
  let d = target - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + clamp(d, -maxStep, maxStep);
}
