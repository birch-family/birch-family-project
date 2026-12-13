// Graphics levels and the "Auto" rule that picks between them from the measured frame rate.
// Auto steps DOWN quickly when frames drop and only steps back UP after the higher level proves
// it can hold 60 fps (and never retries a level it already failed). Pure, for node --test.

// shadows: sun shadow map size (0 = none); fx: share of the chips, shards and dust a smash throws;
// aniso: texture filtering for the ground (sharper roads and grass at a glancing angle).
// pieces: what blocks shatter into (fracture.js): how many pieces may lie around (cap), how many
// may be moving at once (awake), and the most one block breaks into (perBlock).
export const TIERS = [
  { id: 'smooth', label: 'Smooth', pixelRatio: 1, far: 300, shadows: 0, fx: 0.4, aniso: 1, pieces: { cap: 1500, awake: 300, perBlock: 8 } },
  { id: 'balanced', label: 'Balanced', pixelRatio: 1.5, far: 460, shadows: 1024, fx: 0.7, aniso: 4, pieces: { cap: 3000, awake: 700, perBlock: 14 } },
  { id: 'sharp', label: 'Sharp', pixelRatio: 2, far: 700, shadows: 2048, fx: 1, aniso: 8, pieces: { cap: 4000, awake: 1200, perBlock: 22 } }, // pixel ratio is capped at the screen's
];

/**
 * Where Auto starts and the highest level it may try, from the browser's user agent. Fire tablets
 * (Silk, KF… models) and old Android start on Smooth and stop at Balanced; everything else starts on
 * Balanced and may reach Sharp. (Core counts aren't used: iPhones and Macs report few cores but
 * have fast graphics.) Auto still steps down within a couple of seconds if frames drop.
 */
export function startLevels(ua = '') {
  const slow = /Silk|KF[A-Z]{2,4}\b|Android [4-7]\./.test(ua);
  return slow ? { start: 0, ceiling: 1 } : { start: 1, ceiling: 2 };
}

export function createAuto(startTier, ceiling = TIERS.length - 1) {
  const a = {
    tier: startTier,
    cap: ceiling, // highest tier Auto may try
    slow: 0, fast: 0, hold: 2, probe: null,
    /** Feed one fps sample per second. Returns true when the tier changed. */
    sample(fps) {
      if (a.hold > 0) { a.hold -= 1; return false; }
      if (a.probe) {
        a.probe.n += 1;
        a.probe.sum += fps;
        if (a.probe.n >= 4) {
          const ok = a.probe.sum / a.probe.n >= 55;
          a.probe = null;
          if (!ok) { a.cap = a.tier - 1; a.tier -= 1; a.hold = 2; return true; }
        }
        return false;
      }
      a.slow = fps < 48 ? a.slow + 1 : 0;
      a.fast = fps >= 57 ? a.fast + 1 : 0;
      if (a.slow >= 2 && a.tier > 0) {
        a.tier -= 1;
        a.cap = Math.min(a.cap, a.tier);
      } else if (a.fast >= 8 && a.tier < a.cap) {
        a.tier += 1;
        a.probe = { n: 0, sum: 0 };
      } else return false;
      a.slow = a.fast = 0;
      a.hold = 2;
      return true;
    },
  };
  return a;
}
