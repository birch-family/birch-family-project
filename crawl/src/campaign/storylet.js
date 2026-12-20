// Storylets: self-contained situations with conditions ("when") and choices ("options").
// A site offers the storylets whose conditions match the world right now, so the order of a
// campaign comes from what the party did, not from a fixed scene list. Pure: no DOM.
//
// Shape (all content lives in the campaign pack):
// { id, where, when, weight, once, read,
//   options: [{ id, label, when, dark, cost: { hours }, check, effects, outcomes: { success, nearMiss, fail, majorFail } }] }
//
// when: { flags: ['a', 'b'] | { a: true, b: false }, notFlags: ['c'], hour: [min, max],
//         clocks: { id: [min, max] }, factions: { id: [min, max] }, counters: { id: [min, max] },
//         ledger: { tag: [min, max] } }   (every listed condition must hold; ranges are inclusive)

import { attitudeScore } from './world.js';

const inRange = (v, r) => (Array.isArray(r) ? (r[0] == null || v >= r[0]) && (r[1] == null || v <= r[1]) : v === r);

/** Does a `when` hold? ctx = { world, hour (elapsed), site }. */
export function conditionsMet(when, ctx) {
  if (!when) return true;
  const { world } = ctx;
  if (Array.isArray(when.flags)) { if (!when.flags.every((f) => world.flags[f])) return false; }
  else if (when.flags) { if (!Object.entries(when.flags).every(([f, want]) => !!world.flags[f] === !!want)) return false; }
  if (when.notFlags && when.notFlags.some((f) => world.flags[f])) return false;
  if (when.hour && !inRange(ctx.hour ?? 0, when.hour)) return false;
  for (const [id, r] of Object.entries(when.clocks || {})) if (!inRange(world.clocks[id]?.filled ?? 0, r)) return false;
  for (const [id, r] of Object.entries(when.factions || {})) if (!inRange(attitudeScore(world, id), r)) return false;
  for (const [id, r] of Object.entries(when.counters || {})) if (!inRange(world.counters[id] ?? 0, r)) return false;
  for (const [id, r] of Object.entries(when.ledger || {})) if (!inRange(world.ledger[id] ?? 0, r)) return false;
  return true;
}

/** Where a storylet belongs: '*' anywhere, 'region' covers 'region/site'. */
export function placeMatches(where, site) {
  if (!where || where === '*') return true;
  if (!site) return false;
  return site === where || site.startsWith(`${where}/`);
}

/** Storylets that can come up here and now. `world.seen` remembers the `once` ones. */
export function eligible(storylets, ctx) {
  return (storylets || []).filter((s) => placeMatches(s.where, ctx.site) && !(s.once && ctx.world.seen?.[s.id]) && conditionsMet(s.when, ctx));
}

/** Pick one eligible storylet by weight (null when none). */
export function draw(storylets, ctx, rng) {
  const list = eligible(storylets, ctx);
  return list.length ? rng.weighted(list, (s) => s.weight ?? 1) : null;
}

/** The options a table may see: conditions met, and dark options only when the table opted in. */
export function optionsFor(storylet, ctx) {
  return (storylet?.options || []).filter((o) => (!o.dark || ctx.settings?.darkOptions) && conditionsMet(o.when, ctx));
}

/** Which outcome list a roll's degree reads from (falling back toward plain fail). */
export function outcomeKey(degree) {
  if (degree === 'crit' || degree === 'amazing' || degree === 'success') return 'success';
  if (degree === 'near') return 'nearMiss';
  if (degree === 'major' || degree === 'fumble') return 'majorFail';
  return 'fail';
}

/**
 * The effects of taking an option: its own effects (always), its time cost, then the outcome
 * for the roll's degree (none for an option without a check). Near misses and major fails
 * fall back to the plain fail outcome when the pack doesn't write their own.
 */
export function resolveOption(option, degree = null) {
  const out = [];
  if (option.cost?.hours) out.push({ hours: option.cost.hours });
  out.push(...(option.effects || []));
  if (option.check && degree) {
    const key = outcomeKey(degree);
    const o = option.outcomes || {};
    const list = o[key] ?? (key === 'success' ? null : o.fail) ?? [];
    out.push(...list);
  } else if (!option.check && option.outcomes?.success) {
    out.push(...option.outcomes.success);
  }
  return out;
}

/** Mark a storylet as seen (for `once`). */
export const markSeen = (world, id) => ({ ...world, seen: { ...world.seen, [id]: (world.seen?.[id] ?? 0) + 1 } });
