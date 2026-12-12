// The fight arena's Graphics setting (pure). Auto starts in the middle and steps DOWN as soon as
// frames drop for two seconds in a row; it steps back UP only after eight steady seconds, then
// keeps the higher level only if it holds for four more (and never tries a level it has failed
// to hold again). The same rules as the pinball table's.

export const GFX_LEVELS = [
  { id: 'low', label: 'Low', dpr: 0.75, dust: 0, aa: false },
  { id: 'medium', label: 'Medium', dpr: 1, dust: 60, aa: true },
  { id: 'high', label: 'High', dpr: 1.5, dust: 140, aa: true },
];
export const GFX_CHOICES = [{ id: 'auto', label: 'Auto' }, ...GFX_LEVELS, { id: 'flat', label: 'Flat map (no 3D)' }];

/**
 * @param {{ start?: number, ceiling?: number }} o level indexes
 * @returns {{ level: number, feed: (fps: number) => number }} feed once a second; returns the level
 */
export function createGovernor({ start = 1, ceiling = GFX_LEVELS.length - 1 } = {}) {
  let level = Math.min(start, ceiling);
  let cap = ceiling;
  let slow = 0;
  let fast = 0;
  let probe = null;
  return {
    get level() { return level; },
    feed(fps) {
      if (probe) {
        probe.secs += 1;
        probe.sum += fps;
        if (probe.secs >= 4) {
          if (probe.sum / probe.secs < 55) { cap = level - 1; level -= 1; }
          probe = null;
        }
        return level;
      }
      slow = fps < 48 ? slow + 1 : 0;
      fast = fps >= 57 ? fast + 1 : 0;
      if (slow >= 2 && level > 0) {
        level -= 1;
        cap = Math.min(cap, level);
        slow = 0;
        fast = 0;
      } else if (fast >= 8 && level < cap) {
        level += 1;
        probe = { secs: 0, sum: 0 };
        slow = 0;
        fast = 0;
      }
      return level;
    },
  };
}
