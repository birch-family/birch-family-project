// The campaign's world state: what has happened (flags and counters), what's coming (clocks,
// also called fronts, which fill from time and from the party's choices), who likes the party
// (faction attitudes), and how the party plays (the ledger of tags, which steers loot and the
// recap show). Effects are plain objects from the pack, applied here. Effects this layer can't
// do itself (give an item, start a fight, move to a site…) come back as events for the
// campaign reducer to carry out. Pure: no DOM.

export const ATTITUDES = ['hostile', 'unfriendly', 'neutral', 'friendly', 'allied'];
const NEUTRAL = 2;

/** A fresh world from the pack's campaign definition. */
export function createWorld(def = {}) {
  const clocks = {};
  for (const c of def.clocks || []) {
    clocks[c.id] = { label: c.label ?? c.id, segments: c.segments ?? 6, filled: c.start ?? 0, visible: c.visible !== false, tickEvery: c.tickEvery ?? null, onFill: c.onFill || [], done: false };
  }
  const factions = {};
  for (const f of def.factions || []) factions[f.id] = Math.max(0, Math.min(ATTITUDES.length - 1, NEUTRAL + (f.start ?? 0)));
  return { flags: {}, counters: {}, clocks, factions, ledger: {}, seen: {} };
}

export const hasFlag = (world, id) => !!world.flags[id];
export const attitudeOf = (world, faction) => ATTITUDES[world.factions[faction] ?? NEUTRAL];
/** Attitude as a number: -2 hostile … +2 allied. */
export const attitudeScore = (world, faction) => (world.factions[faction] ?? NEUTRAL) - NEUTRAL;

const clone = (w) => ({ flags: { ...w.flags }, counters: { ...w.counters }, clocks: Object.fromEntries(Object.entries(w.clocks).map(([k, v]) => [k, { ...v }])), factions: { ...w.factions }, ledger: { ...w.ledger }, seen: { ...w.seen } });

const WORLD_KEYS = ['flag', 'unflag', 'counter', 'clock', 'faction', 'ledger', 'reveal'];

/**
 * Apply a list of effects. Returns { world, events } and leaves the input alone.
 * World effects: { flag }, { unflag }, { counter, add }, { clock, add }, { faction, add },
 * { ledger, add }, { reveal } (makes a hidden clock visible). A clock that fills applies its
 * onFill effects once and reports { type: 'clock-filled', id }. Anything else passes through
 * as { type: 'effect', effect } in order, for the caller.
 */
export function applyEffects(world, effects = [], depth = 0) {
  const w = clone(world);
  const events = [];
  for (const e of effects || []) {
    if (!e || typeof e !== 'object') continue;
    if (!WORLD_KEYS.some((k) => k in e)) { events.push({ type: 'effect', effect: e }); continue; }
    if (e.flag) { w.flags[e.flag] = true; events.push({ type: 'flag', id: e.flag }); }
    if (e.unflag) { delete w.flags[e.unflag]; events.push({ type: 'unflag', id: e.unflag }); }
    if (e.counter) w.counters[e.counter] = (w.counters[e.counter] ?? 0) + (e.add ?? 1);
    if (e.ledger) w.ledger[e.ledger] = (w.ledger[e.ledger] ?? 0) + (e.add ?? 1);
    if (e.faction && e.faction in w.factions) {
      const before = w.factions[e.faction];
      w.factions[e.faction] = Math.max(0, Math.min(ATTITUDES.length - 1, before + (e.add ?? 0)));
      if (w.factions[e.faction] !== before) events.push({ type: 'attitude', faction: e.faction, from: ATTITUDES[before], to: ATTITUDES[w.factions[e.faction]] });
    }
    if (e.reveal && w.clocks[e.reveal]) w.clocks[e.reveal].visible = true;
    if (e.clock && w.clocks[e.clock]) {
      const out = fillClock(w, e.clock, e.add ?? 1, depth);
      Object.assign(w, out.world);
      events.push(...out.events);
    }
  }
  return { world: w, events };
}

function fillClock(w, id, add, depth) {
  const c = w.clocks[id];
  if (c.done) return { world: w, events: [] };
  const before = c.filled;
  c.filled = Math.max(0, Math.min(c.segments, c.filled + add));
  const events = c.filled !== before ? [{ type: 'clock', id, from: before, to: c.filled }] : [];
  if (c.filled < c.segments) return { world: w, events };
  c.done = true;
  events.push({ type: 'clock-filled', id });
  if (depth > 8) return { world: w, events }; // a clock that fills a clock that fills… stops here
  const out = applyEffects(w, c.onFill, depth + 1);
  return { world: out.world, events: [...events, ...out.events] };
}

/**
 * Time passing ticks clocks that have `tickEvery` hours set: one segment for each multiple
 * of tickEvery crossed between `from` and `to` hours elapsed.
 */
export function passTime(world, from, to) {
  let w = world;
  const events = [];
  for (const [id, c] of Object.entries(world.clocks)) {
    if (!c.tickEvery || c.done) continue;
    const n = Math.floor(to / c.tickEvery) - Math.floor(from / c.tickEvery);
    if (n <= 0) continue;
    const out = applyEffects(w, [{ clock: id, add: n }]);
    w = out.world;
    events.push(...out.events);
  }
  return { world: w, events };
}

/** The ledger tag the party leans on most (ties go to the tag listed first in `order`). */
export function topTag(world, order = Object.keys(world.ledger)) {
  let best = null;
  for (const t of order) if ((world.ledger[t] ?? 0) > 0 && (best == null || world.ledger[t] > world.ledger[best])) best = t;
  return best;
}
