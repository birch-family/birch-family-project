// Crossroads: a choice with lasting effects that the whole party votes on. The majority wins;
// a tie goes to the GM's ruling, or a d20 roll-off when the autopilot runs the night. When the
// winning and the losing options both allow it, the outvoted crawlers can split off and do
// their own thing. The decision (with who disagreed) is kept for the night log and the recap.
// Pure: no DOM.

/** Kinds of Crossroads, so a night can mix them up. */
export const KINDS = ['route', 'approach', 'allegiance', 'expenditure', 'risk', 'personal'];

/**
 * Count votes. voters: the crawler ids who get a say (absent players don't).
 * Returns { counts: { optionId: n }, missing: [voter ids], leaders: [optionIds], tie }.
 */
export function tally(crossroads, votes = {}, voters = []) {
  const ids = (crossroads.options || []).map((o) => o.id);
  const counts = Object.fromEntries(ids.map((id) => [id, 0]));
  for (const v of voters) if (ids.includes(votes[v])) counts[votes[v]] += 1;
  const missing = voters.filter((v) => !ids.includes(votes[v]));
  const top = Math.max(0, ...Object.values(counts));
  const leaders = top ? ids.filter((id) => counts[id] === top) : [];
  return { counts, missing, leaders, tie: leaders.length > 1 };
}

/**
 * Settle a vote once everyone has voted (or the GM closes it). opts.ruling: the GM's pick for
 * a tie; opts.rng: the roll-off when there's no GM. Returns { choice, how, rolls, dissent,
 * canSplit } or null while it can't be settled yet.
 */
export function decide(crossroads, votes, voters, opts = {}) {
  const t = tally(crossroads, votes, voters);
  if (t.missing.length && !opts.close) return null;
  if (!t.leaders.length) return null;
  let choice = t.leaders[0];
  let how = 'majority';
  let rolls = null;
  if (t.tie) {
    if (opts.ruling && t.leaders.includes(opts.ruling)) { choice = opts.ruling; how = 'ruling'; }
    else if (opts.rng) {
      let field = t.leaders;
      rolls = [];
      while (field.length > 1) {
        const round = field.map((id) => ({ id, roll: opts.rng(20) }));
        rolls.push(round);
        const best = Math.max(...round.map((r) => r.roll));
        field = round.filter((r) => r.roll === best).map((r) => r.id);
      }
      choice = field[0];
      how = 'roll-off';
    } else return null;
  }
  const byId = Object.fromEntries(crossroads.options.map((o) => [o.id, o]));
  const dissent = voters.filter((v) => votes[v] && votes[v] !== choice && byId[votes[v]]).map((v) => ({ crawler: v, option: votes[v] }));
  const canSplit = !!byId[choice]?.split && dissent.some((d) => byId[d.option]?.split);
  return { choice, how, rolls, dissent, canSplit };
}

/** The ledger entry for a settled Crossroads. */
export function record(crossroads, decision, hour) {
  return { id: crossroads.id, kind: crossroads.kind ?? null, choice: decision.choice, how: decision.how, dissent: decision.dissent, hour };
}
