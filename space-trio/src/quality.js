// Graphics levels, and the Auto setting that picks one. Same levels and rules as pinball
// (pinball/src/main.js): Auto steps down when frames drop, and only steps back up if the higher
// level then holds. Pure, so it can be tested.

export const TIERS = [
  { id: 'lite', name: 'Lite', dpr: 1, post: false, levels: 3, samples: 0 },
  { id: 'smooth', name: 'Smooth', dpr: 1, post: true, levels: 3, samples: 0 },
  { id: 'balanced', name: 'Balanced', dpr: 1.5, post: true, levels: 4, samples: 2 },
  { id: 'sharp', name: 'Sharp', dpr: 2, post: true, levels: 5, samples: 4 },
];

export function deviceClass({ userAgent = '', deviceMemory = 4, hardwareConcurrency = 4, maxTouchPoints = 0 } = {}) {
  if (/Silk|KF[A-Z]{2,4}\b|Kindle/.test(userAgent) || deviceMemory <= 2 || hardwareConcurrency <= 2) return 'low';
  return /iPhone|iPad|Android|Mobile/.test(userAgent) || (maxTouchPoints > 1 && /Mac/.test(userAgent)) ? 'medium' : 'high';
}

/** `apply(tier)` is called whenever the level changes. Feed it one fps reading a second. */
export function createQuality(device, choice, apply) {
  const top = { low: 1, medium: 2, high: 3 }[device];
  const q = { choice: 'auto', tier: 0, set, second };
  let cap = top;
  let slow = 0;
  let fast = 0;
  let trial = null; // after a step up: does the new level hold?

  function go(tier) {
    q.tier = tier;
    slow = fast = 0;
    apply(TIERS[tier]);
  }
  function set(next) {
    const fixed = TIERS.findIndex((t) => t.id === next);
    q.choice = fixed < 0 ? 'auto' : next;
    trial = null;
    cap = top;
    go(fixed < 0 ? (device === 'low' ? 0 : 2) : fixed);
  }
  function second(fps) {
    if (q.choice !== 'auto') return;
    if (trial) {
      trial.push(fps);
      if (trial.length < 4) return;
      const held = trial.reduce((a, b) => a + b, 0) / trial.length >= 55;
      trial = null;
      if (!held) { cap = q.tier - 1; go(cap); }
      return;
    }
    slow = fps < 48 ? slow + 1 : 0;
    fast = fps >= 57 ? fast + 1 : 0;
    if (slow >= 2 && q.tier > 0) {
      cap = Math.min(cap, q.tier - 1);
      go(q.tier - 1);
    } else if (fast >= 8 && q.tier < cap) {
      trial = [];
      go(q.tier + 1);
    }
  }
  set(choice);
  return q;
}
