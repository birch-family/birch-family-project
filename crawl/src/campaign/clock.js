// The campaign Clock: how many hours are left before the floor collapses. Every choice that
// takes time spends hours here, and the Clock reports what that crossed: a new day (hunger
// and thirst, the recap show, daily cooldowns), a pack milestone, or the collapse itself.
// Hours can be fractions (0.25 = 15 minutes). Pure: no DOM.

export const CLOCK_DEFAULTS = { hours: 150, dayHours: 30 };

const q = (h) => Math.round((Number(h) || 0) * 60) / 60; // keep whole minutes

/** A fresh Clock. marks: [{ id, at (hours elapsed), label }] fire once each. */
export function createClock(opts = {}) {
  const total = opts.hours ?? CLOCK_DEFAULTS.hours;
  return {
    total,
    left: total,
    dayHours: opts.dayHours ?? CLOCK_DEFAULTS.dayHours,
    marks: (opts.marks || []).map((m) => ({ id: m.id, at: m.at, label: m.label ?? m.id })).sort((a, b) => a.at - b.at),
    passed: [],
    log: [],
  };
}

export const elapsed = (clock) => q(clock.total - clock.left);
/** Day 1 is hours 0 up to dayHours. */
export const dayOf = (clock) => Math.floor(elapsed(clock) / clock.dayHours) + 1;
export const collapsed = (clock) => clock.left <= 0;

/**
 * Spend hours. Returns { clock, events } and leaves the input alone. Events, in time order:
 * { type: 'day', day } for each day boundary crossed, { type: 'mark', id, label } for each
 * milestone reached, and { type: 'collapse' } when the time runs out (spending stops there).
 */
export function spend(clock, hours, why = '') {
  const h = q(Math.max(0, hours));
  const from = elapsed(clock);
  const to = q(Math.min(clock.total, from + h));
  const events = [];
  for (let d = Math.floor(from / clock.dayHours) + 1; d * clock.dayHours <= to; d += 1) {
    if (d * clock.dayHours < clock.total) events.push({ type: 'day', day: d + 1, at: d * clock.dayHours });
  }
  const passed = [...clock.passed];
  for (const m of clock.marks) {
    if (!passed.includes(m.id) && m.at > from && m.at <= to) { passed.push(m.id); events.push({ type: 'mark', id: m.id, label: m.label, at: m.at }); }
  }
  events.sort((a, b) => a.at - b.at);
  const left = q(clock.total - to);
  if (left <= 0 && clock.left > 0) events.push({ type: 'collapse', at: clock.total });
  const log = h ? [...clock.log, { from, hours: q(to - from), why }] : clock.log;
  return { clock: { ...clock, left, passed, log }, events };
}

/** What spending would cross, without spending: for showing an option's cost up front. */
export const preview = (clock, hours) => spend(clock, hours).events;

/** "15 min", "2 h", "1 h 30 min". */
export function formatHours(hours) {
  const mins = Math.round((Number(hours) || 0) * 60);
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
