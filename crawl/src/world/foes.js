// What can happen to a monster besides losing Health: burning, stunned, knocked down… Pure.
// The list and its numbers are in kit/parts.js. `mob.status` is { burning: turnsLeft, … }.

import { ELEMENTS, STATUSES } from '../kit/parts.js';

export const statusesOf = (mob) => Object.keys(mob?.status || {}).filter((s) => STATUSES[s] && mob.status[s] > 0);
const sum = (mob, key) => statusesOf(mob).reduce((n, s) => n + (STATUSES[s][key] || 0), 0);

/** What an attack has to beat right now. */
export const foeEvade = (mob) => Math.max(5, (Number(mob?.evade) || 10) + sum(mob, 'evade'));
export const foeHitMod = (mob) => sum(mob, 'hit');

/** Put a status on a monster. One that has just been stunned can't be stunned again straight away. Returns whether it took. */
export function afflict(mob, status) {
  const s = STATUSES[status];
  if (!mob || mob.down || !s) return false;
  if (s.skip && mob.shookOff > 0) return false;
  mob.status = { ...(mob.status || {}), [status]: Math.max(s.turns, mob.status?.[status] || 0) };
  return true;
}

/** The status a hit with this damage type leaves: it takes a hit that beats Evade by 5, or a critical. */
export function statusFromHit(type, { margin = 0, crit = false } = {}) {
  const el = ELEMENTS[String(type || '').toLowerCase()];
  if (!el) return null;
  return crit || (!el.critOnly && margin >= 5) ? el.status : null;
}

/** The start of a monster's turn: what it suffers, and whether it gets to act. Changes `mob`. */
export function beginFoeTurn(mob) {
  const on = statusesOf(mob);
  const dot = sum(mob, 'dot');
  const skip = on.some((s) => STATUSES[s].skip);
  return { on, dot, skip, hit: foeHitMod(mob) };
}

/** The end of its turn: everything wears down by one. */
export function endFoeTurn(mob) {
  const wasStunned = statusesOf(mob).some((s) => STATUSES[s].skip);
  const next = {};
  for (const s of statusesOf(mob)) if (mob.status[s] > 1) next[s] = mob.status[s] - 1;
  if (Object.keys(next).length) mob.status = next; else delete mob.status;
  if (wasStunned) mob.shookOff = 2;
  else if (mob.shookOff > 0) mob.shookOff -= 1;
}

export const statusTags = (mob) => statusesOf(mob).map((s) => `${STATUSES[s].icon} ${STATUSES[s].label}`);
