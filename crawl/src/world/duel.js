// Duels: one crawler against another, when both say yes. Pure: the engine hands in its dice.
//
// Nobody is really hurt. Each fights with a full bar of borrowed Health and Mana, so a duel can't be used to
// finish someone off, and the only thing that can be lost is the stake both agreed to. They take turns, two
// actions each, and whoever goes first only gets one. Somebody who stops answering can't hold the other up.
import { getRoom, isCrawlerOnline } from './map.js';
import { nextId, pushFeed, pushTicker } from './journal.js';

export const STAKES = [0, 10, 50, 200];
export const ASK_MS = 2 * 60 * 1000; // a challenge nobody answers goes away
export const TURN_MS = 75 * 1000; // after this long, whoever's waiting can call it
export const STALE_MS = 6 * 60 * 1000; // and after this long it's off, with the stakes returned

const all = (world) => Object.values(world?.duels || {}).filter((d) => d?.id && d.a && d.b);
/** The duel this crawler is in, or has been asked to or asked for. */
export const duelOf = (world, id) => all(world).find((d) => d.a === id || d.b === id) || null;
export const dueling = (world, id) => { const d = duelOf(world, id); return d?.on ? d : null; };
export const foeIn = (d, id) => (d.a === id ? d.b : d.a);
const gold = (c) => Number(c?.gold) || 0;
const living = (world, roomId) => (world.rooms?.[roomId]?.mobs || []).some((m) => !m.down);

/** Why these two can't duel right now, or ''. */
export function whyNoDuel(world, me, them, now) {
  if (!me || !them || me.id === them.id) return 'Pick somebody else.';
  if (me.roomId !== them.roomId) return `${them.name} isn’t here.`;
  if (!isCrawlerOnline(them, now)) return `${them.name} isn’t around just now.`;
  if (living(world, me.roomId)) return 'Not while something in here wants to eat you both.';
  if (duelOf(world, me.id)) return 'You’ve got one on the go already.';
  if (duelOf(world, them.id)) return `${them.name} is busy with somebody else.`;
  return '';
}

const drop = (world, d) => { const duels = { ...world.duels }; delete duels[d.id]; world.duels = duels; };
const both = (world, d) => [world.crawlers[d.a], world.crawlers[d.b]];

/** Call it off, with nobody the worse for it. */
function callOff(world, d, now, text) {
  for (const c of both(world, d)) { if (!c) continue; if (d.on && d.stake) c.gold = gold(c) + d.stake; pushFeed(c, { id: nextId(world, 'f'), at: now, kind: 'duel', text }); }
  drop(world, d);
}

/** Challenges nobody answered, and duels somebody walked away from. Returns true if anything changed. */
export function tidyDuels(world, now) {
  let changed = false;
  for (const d of all(world)) {
    const [a, b] = both(world, d); const apart = !a || !b || a.roomId !== b.roomId;
    if (d.on ? !apart && now - d.lastAt < STALE_MS : !apart && now - d.at < ASK_MS) continue;
    callOff(world, d, now, d.on ? '🤺 The duel is off. Nobody won, and nobody lost anything.' : `🤺 The challenge between ${a?.name || 'somebody'} and ${b?.name || 'somebody'} came to nothing.`); changed = true;
  }
  return changed;
}

/**
 * world/duel: { do: 'ask' | 'accept' | 'decline' | 'attack' | 'guard' | 'yield' | 'claim', targetId, stake, attackIndex, hitFace }.
 * tools: { now, sheet(id), d20(mod), strike(attack, face) → a rolled attack, onWin(winner, loser) }
 */
export function reduceDuel(world, me, act, tools) {
  const { now } = tools; const no = (error) => ({ ok: false, error }); const what = String(act.do || '');
  const say = (c, text, gains) => pushFeed(c, { id: nextId(world, 'f'), at: now, kind: 'duel', text, ...(gains?.length ? { gains } : {}) });

  if (what === 'ask') {
    const them = world.crawlers?.[String(act.targetId || '')]; const why = whyNoDuel(world, me, them, now); if (why) return no(why);
    const stake = STAKES.includes(Number(act.stake)) ? Number(act.stake) : 0;
    if (gold(me) < stake) return no(`You haven’t got ${stake} Gold to put up.`);
    if (gold(them) < stake) return no(`${them.name} hasn’t got ${stake} Gold to put up.`);
    const id = nextId(world, 'duel');
    world.duels = { ...(world.duels || {}), [id]: { id, a: me.id, b: them.id, roomId: me.roomId, stake, on: false, at: now, lastAt: now } };
    say(me, `🤺 You challenge ${them.name} to a duel${stake ? ` for ${stake} Gold` : ', for the fun of it'}.`);
    say(them, `🤺 ${me.name} challenges you to a duel${stake ? ` for ${stake} Gold` : ', for the fun of it'}! Nobody gets hurt for real. Say yes or no.`);
    return { ok: true };
  }
  const d = duelOf(world, me.id); if (!d) return no('You’re not in a duel.');
  const them = world.crawlers[foeIn(d, me.id)];
  if (!d.on) {
    if (what === 'decline' || what === 'yield') { callOff(world, d, now, `🤺 ${me.name} ${d.a === me.id ? 'takes back the challenge' : 'says no to the duel'}. Very sensible.`); return { ok: true }; }
    if (what !== 'accept') return no('The duel hasn’t started yet.');
    if (d.b !== me.id) return no(`It’s up to ${them.name} now.`);
    if (me.roomId !== them.roomId || living(world, me.roomId)) return no('Not here, and not now.');
    if (gold(me) < d.stake || gold(them) < d.stake) return no('One of you can’t cover the stake any more.');
    for (const c of [me, them]) c.gold = gold(c) - d.stake;
    const A = tools.sheet(them.id); const B = tools.sheet(me.id); const dex = (s) => s.stats.find((x) => x.key === 'dex')?.mod || 0;
    const ra = tools.d20(dex(A)); const rb = tools.d20(dex(B)); const first = ra >= rb ? them : me;
    world.duels = { ...world.duels, [d.id]: { ...d, on: true, at: now, lastAt: now, turn: first.id, acts: 1, round: 1, hp: { [d.a]: A.maxHp, [d.b]: B.maxHp }, max: { [d.a]: A.maxHp, [d.b]: B.maxHp }, mana: { [d.a]: A.maxMana, [d.b]: B.maxMana } } };
    for (const c of [me, them]) say(c, `🤺 The duel is on: ${them.name} against ${me.name}${d.stake ? `, winner takes ${d.stake * 2} Gold` : ''}. ${first.name} is quicker (${ra} to ${rb}) and goes first, with one action.`);
    pushTicker(world, { id: nextId(world, 't'), at: now, kind: 'milestone', text: `🤺 ${them.name} and ${me.name} are dueling in ${getRoom(me.roomId)?.title}!` });
    return { ok: true };
  }

  const win = (winner, loser, how) => {
    winner.gold = gold(winner) + d.stake * 2;
    winner.duels = { won: (Number(winner.duels?.won) || 0) + 1, lost: Number(winner.duels?.lost) || 0 };
    loser.duels = { won: Number(loser.duels?.won) || 0, lost: (Number(loser.duels?.lost) || 0) + 1 };
    const extra = how.fought ? tools.onWin(winner, loser) : [];
    say(winner, `🏆 ${how.text} You win the duel with ${loser.name}!`, [...(d.stake ? [{ k: 'gold', text: `+${d.stake} Gold` }] : []), ...extra]);
    say(loser, `🤺 ${how.text} ${winner.name} wins. ${how.fought ? 'You’re not hurt. Your pride will need a minute.' : ''}`.trim(), d.stake ? [{ k: 'gold', text: `−${d.stake} Gold`, bad: true }] : []);
    pushTicker(world, { id: nextId(world, 't'), at: now, kind: 'milestone', text: `🏆 ${winner.name} beat ${loser.name} in a duel${d.stake ? ` for ${d.stake} Gold` : ''}!` });
    drop(world, d);
    return { ok: true, over: winner.id };
  };
  if (what === 'yield') return win(them, me, { text: `${me.name} yields.`, fought: false });
  if (what === 'claim') {
    if (d.turn === me.id) return no('It’s your turn.');
    if (now - d.lastAt < TURN_MS) return no('Give them a bit longer.');
    return win(me, them, { text: `${them.name} stopped answering.`, fought: false });
  }
  if (d.turn !== me.id) return no(`It’s ${them.name}’s turn.`);
  const save = (more) => { world.duels = { ...world.duels, [d.id]: { ...d, ...more, lastAt: now } }; };
  /** Use up an action, and pass the turn when they're gone. The next one's guard ends as their turn begins. */
  const spend = (more = {}) => {
    const acts = d.acts - 1; if (acts > 0) { save({ ...more, acts }); return; }
    const guard = { ...(more.guard || d.guard || {}) }; delete guard[them.id];
    save({ ...more, guard, turn: them.id, acts: 2, round: d.round + (them.id === d.a ? 1 : 0) });
  };
  if (what === 'guard') {
    if (d.guard?.[me.id]) return no('You’re already on guard.');
    spend({ guard: { ...(d.guard || {}), [me.id]: true } });
    me.lastRollEvent = { id: nextId(world, 're'), at: now, kind: 'guard', label: 'On guard (+4 Evade)', retaliation: [] };
    for (const c of [me, them]) say(c, `🛡️ ${c === me ? 'You go' : `${me.name} goes`} on guard: +4 Evade until ${c === me ? 'your' : 'their'} next turn.`);
    return { ok: true };
  }
  if (what === 'attack') {
    const mine = tools.sheet(me.id); const theirs = tools.sheet(them.id);
    const atk = mine.attacks[Math.max(0, Math.min(mine.attacks.length - 1, Number(act.attackIndex) || 0))]; if (!atk) return no('You’ve nothing to attack with.');
    const mana = Math.max(0, Math.round(Number(atk.mana) || 0));
    if (mana > (Number(d.mana?.[me.id]) || 0)) return no(`Not enough Mana for ${atk.name}: you have ${Number(d.mana?.[me.id]) || 0} left in this duel.`);
    const evade = 10 + (Number(theirs.evade) || 0) + (d.guard?.[them.id] ? 4 : 0);
    const r = tools.strike(atk, act.hitFace); const hit = r.crit || (!r.fumble && r.total >= evade);
    const dr = Number(theirs.armor) || 0; const dealt = hit ? Math.max(1, r.damage(r.crit) - dr) : 0;
    const left = Math.max(0, d.hp[them.id] - dealt);
    me.lastRollEvent = { id: nextId(world, 're'), at: now, kind: 'attack', duel: true, weaponName: atk.name, ...(atk.fromItem ? { itemId: atk.fromItem } : {}), damageType: String(atk.type || '').toLowerCase(), mana, mobId: them.id, mobName: them.name, hitDie: r.die, hitMod: r.mod, hitTotal: r.total, targetEvade: evade, hit, crit: r.crit, fumble: r.fumble, dmgDice: r.dice || [], dmgMod: r.dmgMod || 0, dmgTotal: r.dmgTotal || 0, mobDr: dr, dealt, killed: left <= 0, xpGain: 0, mobHpAfter: left, mobMaxHp: d.max[them.id], retaliation: [] };
    const line = hit ? `${atk.name} hits (${r.total} vs ${evade}) for ${dealt}${r.crit ? ', a critical hit' : ''}. ${them.name} has ${left} of ${d.max[them.id]} left.` : `${atk.name} misses (${r.total} vs ${evade}).`;
    if (left <= 0) return win(me, them, { text: `${me.name}’s ${atk.name} lands (${r.total} vs ${evade}) for ${dealt}, and that’s the match.`, fought: true });
    spend({ hp: { ...d.hp, [them.id]: left }, mana: { ...(d.mana || {}), [me.id]: (Number(d.mana?.[me.id]) || 0) - mana } });
    say(me, `⚔️ ${line}`); say(them, `⚔️ ${me.name}’s ${line}`);
    return { ok: true };
  }
  return no('That’s not a move.');
}
