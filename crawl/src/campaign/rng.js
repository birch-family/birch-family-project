// A small seeded random-number generator for the campaign layer (mulberry32). Every random
// draw a campaign makes (stat rolls, table rolls, which storylet comes up) goes through one of
// these, so "same seed + same choices = same world" can be tested and a save can be replayed.
// The state is one 32-bit number, so it fits in a save. Pure: no DOM.

/** Advance a state; returns { value in [0, 1), state }. */
export function step(state) {
  let t = (state + 0x6d2b79f5) >>> 0;
  let r = Math.imul(t ^ (t >>> 15), t | 1);
  r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
  return { value: ((r ^ (r >>> 14)) >>> 0) / 4294967296, state: t };
}

/** Turn any seed (number or text) into a 32-bit starting state. */
export function seedOf(seed) {
  if (Number.isFinite(seed)) return seed >>> 0;
  let h = 2166136261;
  for (const ch of String(seed ?? '')) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  return h;
}

/**
 * A generator object: rng.int(6) is 1..6, rng.pick(list), rng.weighted(list, (x) => weight),
 * rng.state() to save. It also works as a plain `(sides) => 1..sides` function, the shape
 * dice.js's rollDice expects.
 */
export function createRng(seed = 1) {
  let s = seedOf(seed);
  const next = () => { const o = step(s); s = o.state; return o.value; };
  const int = (sides) => 1 + Math.floor(next() * Math.max(1, Math.floor(sides)));
  const rng = (sides) => int(sides);
  rng.next = next;
  rng.int = int;
  rng.pick = (list) => (list.length ? list[int(list.length) - 1] : undefined);
  rng.weighted = (list, weightOf = (x) => x.weight ?? 1) => {
    const total = list.reduce((n, x) => n + Math.max(0, weightOf(x)), 0);
    if (!(total > 0)) return undefined;
    let r = next() * total;
    for (const x of list) {
      r -= Math.max(0, weightOf(x));
      if (r < 0) return x;
    }
    return list[list.length - 1];
  };
  rng.state = () => s;
  return rng;
}
