// Graphics levels and the "Auto" rule that picks between them from the measured frame rate.
// Auto steps DOWN quickly when frames drop and only steps back UP after the higher level proves
// it can hold 60 fps (and never retries a level it already failed). Pure, for node --test.

export const TIERS = [
  { id: 'smooth', label: 'Smooth', pixelRatio: 0.65, far: 300 },
  { id: 'balanced', label: 'Balanced', pixelRatio: 1, far: 460 },
  { id: 'sharp', label: 'Sharp', pixelRatio: 2, far: 700 }, // pixel ratio is capped at the screen's
];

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
