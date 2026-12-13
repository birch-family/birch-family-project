// Objectives: timed demolition challenges (drive onto a glowing pad to start one) and collectibles
// hidden around the map. Pure logic (no DOM, no three.js): main.js shows what it reports.

export const CHALLENGES = {
  smashathon: { title: 'Smash-a-thon', goal: 'Smash 120 things', stat: 'smashed', target: 120, secs: 45 },
  towers: { title: 'Tower Topple', goal: 'Knock down 3 buildings', stat: 'buildingsDown', target: 3, secs: 90 },
  tallest: { title: 'Topple the Tallest', goal: 'Knock down the glowing tower', kind: 'target', target: 1, secs: 60 },
  warehouses: { title: 'Warehouse Wrecker', goal: 'Knock down 2 buildings', stat: 'buildingsDown', target: 2, secs: 75 },
  traffic: { title: 'Traffic Tumble', goal: 'Wreck 6 cars', stat: 'wrecked', target: 6, secs: 60 },
  balloons: { title: 'Balloon Pop', goal: 'Pop 3 balloons', stat: 'popped', target: 3, secs: 90 },
};

// Finish with at least this share of the clock left for a medal better than bronze.
export const MEDALS = [
  { id: 'gold', left: 0.5, points: 1000 },
  { id: 'silver', left: 0.25, points: 600 },
  { id: 'bronze', left: 0, points: 300 },
];
const MEDAL_RANK = { gold: 3, silver: 2, bronze: 1 };
export const COLLECT_POINTS = 250;
const COLLECT_RADIUS = 3;

/**
 * @param world  from createWorld (pads, collectibles, buildings)
 * @param saved  { medals: { challengeId: 'gold' | 'silver' | 'bronze' }, found: number[] }
 */
export function createMissions(world, saved = {}) {
  return {
    world,
    active: null, // { id, def, left, start, progress, building, pad }
    medals: { ...(saved.medals || {}) },
    found: new Set(saved.found || []),
    blockedPad: -1, // the pad a challenge just ended on: no restart until everyone drives off it
  };
}

export function saveData(m) {
  return { medals: { ...m.medals }, found: [...m.found] };
}

/** Advance one frame. Returns a list of things that happened, for messages and sounds. */
export function updateMissions(m, sim, dt) {
  const out = [];
  const { pads, collectibles } = m.world;

  // collectibles
  for (const c of collectibles) {
    if (m.found.has(c.id)) continue;
    for (const car of sim.cars) {
      if (car.remote) continue; // another player's device counts their stars
      const dx = car.x - c.x, dy = car.y + 0.6 - c.y, dz = car.z - c.z;
      if (dx * dx + dy * dy + dz * dz > COLLECT_RADIUS * COLLECT_RADIUS) continue;
      m.found.add(c.id);
      out.push({ type: 'collect', id: c.id, player: car.id, points: COLLECT_POINTS, found: m.found.size, total: collectibles.length });
      break;
    }
  }

  // pads: start a challenge
  if (m.blockedPad >= 0 && !sim.cars.some((car) => !car.remote && onPad(car, pads[m.blockedPad], 2))) m.blockedPad = -1;
  if (!m.active) {
    pads.forEach((p, idx) => {
      if (m.active || idx === m.blockedPad) return;
      if (sim.cars.some((car) => !car.remote && onPad(car, p, 0))) {
        m.active = startChallenge(m, sim, p, idx);
        out.push({ type: 'start', id: m.active.id, def: m.active.def, building: m.active.building });
      }
    });
    return out;
  }

  // the running challenge
  const a = m.active;
  a.left -= dt;
  const progress = a.def.kind === 'target'
    ? (m.world.buildings[a.building] && m.world.buildings[a.building].collapsed ? 1 : 0)
    : (sim.stats[a.def.stat] || 0) - a.start;
  if (progress !== a.progress) {
    a.progress = progress;
    out.push({ type: 'progress', id: a.id, progress: Math.min(progress, a.def.target), target: a.def.target });
  }
  if (progress >= a.def.target) {
    const medal = MEDALS.find((md) => a.left / a.def.secs >= md.left);
    const best = m.medals[a.id];
    const better = !best || MEDAL_RANK[medal.id] > MEDAL_RANK[best];
    if (better) m.medals[a.id] = medal.id;
    out.push({ type: 'complete', id: a.id, def: a.def, medal: medal.id, points: medal.points, newBest: better });
    endChallenge(m);
  } else if (a.left <= 0) {
    out.push({ type: 'fail', id: a.id, def: a.def, progress, target: a.def.target });
    endChallenge(m);
  }
  return out;
}

export function cancelChallenge(m) {
  if (m.active) endChallenge(m);
}

function endChallenge(m) {
  m.blockedPad = m.active.pad;
  m.active = null;
}

function onPad(car, p, extra) {
  return car.y < 3 && Math.hypot(car.x - p.x, car.z - p.z) < p.r + extra;
}

function startChallenge(m, sim, pad, idx) {
  const def = CHALLENGES[pad.challenge];
  const a = { id: pad.challenge, def, left: def.secs, start: 0, progress: 0, building: -1, pad: idx };
  if (def.kind === 'target') a.building = tallestStanding(m.world, pad.x, pad.z, 260);
  else a.start = sim.stats[def.stat] || 0;
  return a;
}

/** The tallest building still standing within `range` of (x, z). */
export function tallestStanding(world, x, z, range) {
  let best = -1, bestH = -1;
  for (const bd of world.buildings) {
    if (bd.collapsed || Math.hypot(bd.cx - x, bd.cz - z) > range) continue;
    const h = bd.blocks.length / Math.max(1, bd.groundTotal);
    if (h > bestH) { bestH = h; best = bd.id; }
  }
  return best;
}
