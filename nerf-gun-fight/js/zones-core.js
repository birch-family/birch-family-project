// Pure Zone Control (Domination A / B / C) engine and bot objective planner.
// Zero DOM dependencies — shared by Solo (via zones-bridge.js), TV Host, Phone Client, and unit tests.

export const ZONE_SCORE_LIMIT = 200;
export const ZONE_MATCH_SECONDS = 180;

// Capture tuning: ~3.5s solo from neutral to owned, faster with teammates
const BASE_CAPTURE_RATE = 0.285;
const EXTRA_TEAMMATE_BONUS = 0.45;
const MAX_CAPTURE_MULT = 1.8;
const IDLE_DECAY_RATE = 0.12;

/**
 * Escalating point rate based on continuous hold duration:
 *  - 0–15s:  1.0 pt/sec (Tier 1)
 *  - 15–35s: 1.5 pt/sec (Tier 2 — Locked In)
 *  - 35s+:   2.0 pt/sec (Tier 3 — Fortified)
 */
export function getHoldTier(holdSeconds = 0) {
  if (holdSeconds >= 35) return { tier: 3, mult: 2.0, label: '2×' };
  if (holdSeconds >= 15) return { tier: 2, mult: 1.5, label: '1.5×' };
  return { tier: 1, mult: 1.0, label: '1×' };
}

/** Create fresh mutable zone states from a map's `zones` config. */
export function createZones(zoneSpecs = []) {
  return zoneSpecs.map((spec) => ({
    id: spec.id,
    label: spec.label || `ZONE ${spec.id}`,
    x: spec.x,
    y: spec.y,
    r: spec.r || 125,
    owner: null, // null | 'blue' | 'orange'
    progress: 0, // -1 (full orange) .. 0 (neutral) .. +1 (full blue)
    contested: false,
    capturingTeam: null,
    blueCount: 0,
    orangeCount: 0,
    holdSeconds: 0,
    holdTier: 1,
  }));
}

/**
 * Advance all zones by `dt` seconds given current fighters.
 * Returns `{ blueDelta, orangeDelta, events }` so the caller can add points
 * and fire HUD/Announcer callouts.
 */
export function stepZones(zones, fighters, dt) {
  let blueDelta = 0;
  let orangeDelta = 0;
  const events = [];

  let blueOwnedCount = 0;
  let orangeOwnedCount = 0;

  for (let i = 0; i < zones.length; i += 1) {
    const z = zones[i];
    let blueIn = 0;
    let orangeIn = 0;

    for (let j = 0; j < fighters.length; j += 1) {
      const f = fighters[j];
      if (!f || !f.alive) continue;
      if (Math.hypot(f.x - z.x, f.y - z.y) <= z.r) {
        if (f.team === 'blue') blueIn += 1;
        else if (f.team === 'orange') orangeIn += 1;
      }
    }

    z.blueCount = blueIn;
    z.orangeCount = orangeIn;
    z.contested = blueIn > 0 && orangeIn > 0;
    z.capturingTeam = null;

    if (!z.contested) {
      if (blueIn > 0) {
        const mult = Math.min(MAX_CAPTURE_MULT, 1 + (blueIn - 1) * EXTRA_TEAMMATE_BONUS);
        if (z.progress < 1) {
          z.capturingTeam = 'blue';
          const prev = z.progress;
          z.progress = Math.min(1, z.progress + BASE_CAPTURE_RATE * mult * dt);
          if (z.owner === 'orange' && prev < 0 && z.progress >= 0) {
            z.owner = null;
            z.holdSeconds = 0;
            z.holdTier = 1;
            events.push({ type: 'neutralized', zoneId: z.id, by: 'blue', x: z.x, y: z.y });
          }
          if (z.progress >= 1 && z.owner !== 'blue') {
            z.owner = 'blue';
            z.holdSeconds = 0;
            z.holdTier = 1;
            events.push({ type: 'captured', zoneId: z.id, team: 'blue', x: z.x, y: z.y });
          }
        }
      } else if (orangeIn > 0) {
        const mult = Math.min(MAX_CAPTURE_MULT, 1 + (orangeIn - 1) * EXTRA_TEAMMATE_BONUS);
        if (z.progress > -1) {
          z.capturingTeam = 'orange';
          const prev = z.progress;
          z.progress = Math.max(-1, z.progress - BASE_CAPTURE_RATE * mult * dt);
          if (z.owner === 'blue' && prev > 0 && z.progress <= 0) {
            z.owner = null;
            z.holdSeconds = 0;
            z.holdTier = 1;
            events.push({ type: 'neutralized', zoneId: z.id, by: 'orange', x: z.x, y: z.y });
          }
          if (z.progress <= -1 && z.owner !== 'orange') {
            z.owner = 'orange';
            z.holdSeconds = 0;
            z.holdTier = 1;
            events.push({ type: 'captured', zoneId: z.id, team: 'orange', x: z.x, y: z.y });
          }
        }
      } else {
        // Empty zone: settle back toward owner (or neutral if unowned)
        const rest = z.owner === 'blue' ? 1 : z.owner === 'orange' ? -1 : 0;
        if (z.progress < rest) z.progress = Math.min(rest, z.progress + IDLE_DECAY_RATE * dt);
        else if (z.progress > rest) z.progress = Math.max(rest, z.progress - IDLE_DECAY_RATE * dt);
      }
    }

    // Score accumulation & escalating hold multiplier
    if (z.owner === 'blue') {
      blueOwnedCount += 1;
      if (!z.contested) z.holdSeconds += dt;
      const tierInfo = getHoldTier(z.holdSeconds);
      if (tierInfo.tier > z.holdTier) {
        z.holdTier = tierInfo.tier;
        if (tierInfo.tier === 3) {
          events.push({ type: 'fortified', zoneId: z.id, team: 'blue', x: z.x, y: z.y });
        }
      }
      blueDelta += tierInfo.mult * dt;
    } else if (z.owner === 'orange') {
      orangeOwnedCount += 1;
      if (!z.contested) z.holdSeconds += dt;
      const tierInfo = getHoldTier(z.holdSeconds);
      if (tierInfo.tier > z.holdTier) {
        z.holdTier = tierInfo.tier;
        if (tierInfo.tier === 3) {
          events.push({ type: 'fortified', zoneId: z.id, team: 'orange', x: z.x, y: z.y });
        }
      }
      orangeDelta += tierInfo.mult * dt;
    } else {
      z.holdSeconds = 0;
      z.holdTier = 1;
    }
  }

  // Triple-Cap domination bonus (+1.0 pt/sec while holding all 3 zones)
  if (zones.length >= 3 && blueOwnedCount === zones.length) {
    blueDelta += 1.0 * dt;
  } else if (zones.length >= 3 && orangeOwnedCount === zones.length) {
    orangeDelta += 1.0 * dt;
  }

  return {
    blueDelta,
    orangeDelta,
    blueOwnedCount,
    orangeOwnedCount,
    events,
  };
}

/**
 * Choose the best tactical zone for an AI bot to push or defend.
 * Balances teamwork and fun pacing without stacking every bot on one spot.
 */
export function pickBotZoneTarget(bot, zones, fighters) {
  if (!zones || zones.length === 0) return null;
  const team = bot.team;
  const enemy = team === 'blue' ? 'orange' : 'blue';

  // Count how many living teammates are already targeting or inside each zone
  const allyCommit = new Map();
  for (let i = 0; i < fighters.length; i += 1) {
    const other = fighters[i];
    if (!other || !other.alive || other.id === bot.id || other.team !== team) continue;
    for (let zIdx = 0; zIdx < zones.length; zIdx += 1) {
      const z = zones[zIdx];
      const inZone = Math.hypot(other.x - z.x, other.y - z.y) <= z.r * 1.25;
      if (inZone || other.aiZoneId === z.id) {
        allyCommit.set(z.id, (allyCommit.get(z.id) || 0) + 1);
      }
    }
  }

  let bestZone = null;
  let bestScore = -Infinity;

  for (let i = 0; i < zones.length; i += 1) {
    const z = zones[i];
    const d = Math.hypot(z.x - bot.x, z.y - bot.y);
    const committed = allyCommit.get(z.id) || 0;
    let score = 0;

    if (z.owner === null) {
      score += 130; // Unclaimed zone is high value
    } else if (z.owner === enemy) {
      // Prioritize breaking fortified enemy zones!
      score += 120 + (z.holdTier - 1) * 32;
    } else {
      // Friendly zone: only defend if contested or an enemy is actively capping it
      if (z.contested || z.capturingTeam === enemy) {
        score += 145;
      } else {
        score += 20; // Mostly leave safe zones to push objectives
      }
    }

    if (z.contested) score += 28;
    // Slight preference to finish a zone we're already close to or inside
    if (d <= z.r * 1.1 && z.owner !== team) score += 55;
    // Spread bots across A/B/C instead of death-balling 3 bots onto one circle
    score -= committed * 44;
    // Distance weighting
    score -= d * 0.055;
    // Sticky bias so bots don't flip-flop every frame
    if (bot.aiZoneId === z.id) score += 22;

    if (score > bestScore) {
      bestScore = score;
      bestZone = z;
    }
  }

  return bestZone;
}

/** Check if a coordinate lies inside any active zone (for Key Play Zone Breaker detection). */
export function findZoneAtPoint(zones, x, y, pad = 28) {
  if (!zones || !zones.length) return null;
  for (let i = 0; i < zones.length; i += 1) {
    const z = zones[i];
    if (Math.hypot(x - z.x, y - z.y) <= z.r + pad) return z;
  }
  return null;
}

/** Pack zones into a tiny network array for 30Hz host snapshots. */
export function packZones(zones = []) {
  return zones.map((z) => [
    z.id,
    z.owner === 'blue' ? 1 : z.owner === 'orange' ? -1 : 0,
    Math.round(z.progress * 100) / 100,
    z.contested ? 1 : 0,
    z.holdTier || 1,
    z.capturingTeam === 'blue' ? 1 : z.capturingTeam === 'orange' ? -1 : 0,
  ]);
}

/** Merge compact network zone array back into client zone objects. */
export function applyPackedZones(zones, packed) {
  if (!zones || !packed) return;
  for (let i = 0; i < packed.length; i += 1) {
    const row = packed[i];
    const z = zones.find((item) => item.id === row[0]);
    if (!z) continue;
    z.owner = row[1] === 1 ? 'blue' : row[1] === -1 ? 'orange' : null;
    z.progress = row[2] || 0;
    z.contested = Boolean(row[3]);
    z.holdTier = row[4] || 1;
    z.capturingTeam = row[5] === 1 ? 'blue' : row[5] === -1 ? 'orange' : null;
  }
}
