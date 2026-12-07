// Headless playtest bot: `node pinball/tools/sim.mjs [table] [balls]`
// Plays physics-only balls with a simple flipper bot and reports where balls drain,
// how often shots are made, and whether any ball gets stuck. Used to tune fairness.
import { buildTable } from '../src/engine/tables.js';
import { createWorld, stepWorld, addBallToShooter, setPlunger, releaseHeld, PHYS } from '../src/engine/physics.js';

function mulberry(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function botFlippers(world, bot, rng) {
  for (let i = 0; i < 2; i += 1) {
    const f = world.flippers[i];
    const st = bot[i] || (bot[i] = { hold: 0, wait: -1, cradle: 0 });
    if (st.hold > 0) { st.hold -= PHYS.DT; f.pressed = st.hold > 0; continue; }
    f.pressed = false;
    let want = false;
    for (const b of world.balls) {
      if (b.mode !== 'free') continue;
      const tipX = f.x + Math.cos(f.rest) * f.len;
      const minX = Math.min(f.x, tipX) - 8, maxX = Math.max(f.x, tipX) + 8;
      if (b.x < minX || b.x > maxX || b.y > 175 || b.y < 50) continue;
      const sp = Math.hypot(b.vx, b.vy);
      if (b.vy < -40 || sp < 60) want = true;
    }
    if (want && st.wait < 0) st.wait = rng() * 0.09;
    if (st.wait >= 0) {
      st.wait -= PHYS.DT;
      if (st.wait < 0) { st.hold = 0.12 + rng() * 0.15; f.pressed = true; }
    }
  }
}

/** botFlippers for a board with any number of flipper pairs (each pair judged around its own height). */
export function botBoard(world, bots, rng) {
  for (let k = 0; k < world.flippers.length / 2; k += 1) {
    const dy = world.flippers[k * 2].y - 112;
    const sub = {
      flippers: world.flippers.slice(k * 2, k * 2 + 2).map((f) => ({ ...f, y: f.y - dy, ref: f })),
      balls: world.balls.map((b) => ({ ...b, y: b.y - dy })),
    };
    botFlippers(sub, bots[k] || (bots[k] = []), rng);
    for (const f of sub.flippers) f.ref.pressed = f.pressed;
  }
}

export function runSim(tableId = 'cyber', balls = 200, seed = 7, opts = {}) {
  const rng = mulberry(seed);
  const stats = { balls: 0, drains: { center: 0, left: 0, right: 0 }, stuck: 0, time: 0, events: {}, rampEnter: {}, rampMade: {}, rampFail: {}, captures: 0, kickbacks: 0, stuckAt: [] };
  for (let n = 0; n < balls; n += 1) {
    const world = createWorld(buildTable(tableId));
    world.kickbackLit = opts.kickback ?? false;
    const ball = addBallToShooter(world);
    for (let i = 0; i < 20; i += 1) stepWorld(world);
    setPlunger(world, true);
    const pull = 0.35 + rng() * 0.65;
    for (let i = 0; i < Math.round(pull * 0.9 / PHYS.DT); i += 1) stepWorld(world);
    setPlunger(world, false);
    const bot = [];
    let t = 0, holdT = 0, lastLane = null;
    stats.balls += 1;
    while (t < (opts.maxT || 120)) {
      botFlippers(world, bot, rng);
      stepWorld(world);
      t += PHYS.DT;
      for (const e of world.events) {
        stats.events[e.type] = (stats.events[e.type] || 0) + 1;
        if (e.type === 'rampEnter') stats.rampEnter[e.rampId] = (stats.rampEnter[e.rampId] || 0) + 1;
        if (e.type === 'rampMade') stats.rampMade[e.rampId] = (stats.rampMade[e.rampId] || 0) + 1;
        if (e.type === 'rampFail') stats.rampFail[e.rampId] = (stats.rampFail[e.rampId] || 0) + 1;
        if (e.type === 'capture') { stats.captures += 1; holdT = 0.6; }
        if (e.type === 'kickback') stats.kickbacks += 1;
        if (e.type === 'line' && (e.id === 'outlane-left' || e.id === 'outlane-right')) lastLane = e.id;
        if (e.type === 'drop' && world.drops.every((d) => !d.up)) setTimeout0(world);
      }
      world.events.length = 0;
      if (holdT > 0) {
        holdT -= PHYS.DT;
        if (holdT <= 0) {
          const held = world.balls.find((b) => b.mode === 'held');
          if (held) releaseHeld(world, held, 'vault-return', 500);
          for (const d of world.drops) d.pendingReset = true;
        }
      }
      if (world.balls.length === 0) {
        const where = lastLane === 'outlane-left' ? 'left' : lastLane === 'outlane-right' ? 'right' : 'center';
        stats.drains[where] += 1;
        break;
      }
      const b = world.balls[0];
      if (b.mode === 'free' && b.still > 4 && !(b.y < 200 && world.flippers.some((f) => f.pressed))) {
        stats.stuck += 1;
        stats.stuckAt.push([Math.round(b.x), Math.round(b.y)]);
        break;
      }
      if (b.mode === 'free' && b.x > 490 && b.y < 80 && b.still > 0.5) {
        // fell back into the shooter lane: re-plunge
        setPlunger(world, true);
        for (let i = 0; i < 80; i += 1) stepWorld(world);
        setPlunger(world, false);
        world.events.length = 0;
      }
    }
    stats.time += t;
  }
  stats.avgBallTime = +(stats.time / stats.balls).toFixed(1);
  delete stats.time;
  return stats;
}

function setTimeout0() {}

if (import.meta.url === `file://${process.argv[1]}`) {
  const id = process.argv[2] || 'cyber';
  const n = Number(process.argv[3] || 150);
  const res = runSim(id, n, 11, { kickback: process.argv[4] === 'kb' });
  console.log(JSON.stringify(res, null, 1));
}
