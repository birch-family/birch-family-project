// Pull-to-refresh gesture logic, without the DOM, so it can be unit-tested.
// The page feeds it touch positions; it says how far the indicator should be pulled and
// whether letting go should refresh.

/**
 * @param {{ trigger?: number, max?: number, resistance?: number }} opts
 *   trigger: pulled distance (px, after resistance) needed to refresh on release
 *   max: the indicator never travels further than this
 *   resistance: share of finger travel the indicator follows (feels like a rubber band)
 */
export function createPullTracker({ trigger = 70, max = 110, resistance = 0.5 } = {}) {
  let startY = null;
  let distance = 0;
  return {
    /** Finger down. Only starts a pull when the page is scrolled to the very top. */
    start(y, atTop) {
      startY = atTop ? y : null;
      distance = 0;
    },
    /** Finger moved. Returns { pulling, distance, armed }. */
    move(y) {
      if (startY === null) return { pulling: false, distance: 0, armed: false };
      const dy = y - startY;
      if (dy <= 0) {
        // pushing up first means a normal scroll, not a pull
        if (distance === 0) startY = null;
        distance = 0;
        return { pulling: false, distance: 0, armed: false };
      }
      distance = Math.min(max, dy * resistance);
      return { pulling: true, distance, armed: distance >= trigger };
    },
    /** Finger up. Returns true if the page should refresh. */
    end() {
      const go = startY !== null && distance >= trigger;
      startY = null;
      distance = 0;
      return go;
    },
    cancel() {
      startY = null;
      distance = 0;
    },
  };
}
