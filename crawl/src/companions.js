// Companions: under autopilot, the crawlers nobody picked play themselves. Pure, so it's tested.
//
// In a fight each one, on its turn:
//   1. saves a friend who's down (a healing potion), or heals itself when it's hurt (Heal spell if
//      it has the mana, else a potion);
//   2. otherwise attacks: the attack with the best expected damage, at the weakest mob still up;
//   3. otherwise is done for the round.
// When a mob swings at one, it Evades if it can spare the action (it keeps one to attack with) or
// the hit would hurt (a quarter of its health or more); otherwise it takes it.
// Out of a fight its token tags along beside the nearest player's on the battle map.

import { parseDice } from './dice.js';
import { crawlerTarget } from './state.js';

const HURT = 0.4; // heal yourself at or under this much of your health
const BIG_HIT = 0.25; // an attack worth Evading even with your last action

/** Average of a dice expression ("2d6+3" → 10); 0 if it can't be read. */
export function avgDice(expr) {
  try {
    const s = parseDice(expr);
    return s.dice.reduce((n, d) => n + (d.count * (d.sides + 1)) / 2, 0) + (s.mod || 0);
  } catch { return 0; }
}

const healthOf = (idx, cid, c) => ({ hp: c.hp, max: idx.crawlers.get(cid)?.health?.max || 1 });
const has = (c, itemId) => c.inventory.some((x) => x.itemId === itemId && (x.qty ?? 1) > 0);

/** The usable items a crawler carries that heal: [{ itemId, use }] (spells and potions alike). */
function healers(idx, c) {
  return c.inventory.map((x) => ({ itemId: x.itemId, use: idx.items.get(x.itemId)?.use })).filter((x) => x.use?.healSlots);
}

/**
 * The 'submit' action a companion takes now, with a short reason; or a 'done' (no actions left to
 * use well). Returns { action, why } where action is a reducer action.
 */
export function companionAction(state, idx, cid, rng = () => 1) {
  const c = state.crawlers[cid];
  const def = idx.crawlers.get(cid);
  const enc = state.encounter;
  const done = { action: { type: 'actions', crawlerId: cid, delta: -(c?.actions || 0) }, why: `${def?.name || cid} is done for the round` };
  if (!c || !def || !enc || c.hp <= 0 || c.actions <= 0) return done;
  const submit = (a, why) => ({ action: { type: 'submit', crawlerId: cid, action: a }, why });
  const heal = healers(idx, c);
  const potion = heal.find((x) => !x.use.selfOnly && !x.use.manaCost);
  // 1. a friend who's down (not dead) gets a potion poured down their throat
  const present = Object.entries(state.crawlers).filter(([, x]) => !x.absent);
  const down = present.find(([id, x]) => id !== cid && x.hp <= 0 && x.effects.some((e) => e.effectId === 'dying'));
  if (down && potion) return submit({ kind: 'item', itemId: potion.itemId, targetId: crawlerTarget(down[0]) }, `${def.name} gets a potion into ${idx.crawlers.get(down[0])?.name}`);
  // 2. hurt: heal yourself, the cheapest way that works
  const me = healthOf(idx, cid, c);
  if (me.hp / me.max <= HURT) {
    const spell = heal.find((x) => x.use.manaCost && x.use.manaCost <= c.mana);
    const pick = spell || potion;
    if (pick) return submit({ kind: 'item', itemId: pick.itemId, targetId: crawlerTarget(cid) }, `${def.name} heals up`);
  }
  // 3. attack the weakest mob still standing
  const mobs = Object.values(enc.monsters).filter((m) => !m.down && !m.hidden);
  if (!mobs.length || !(def.attacks || []).length) return done;
  const low = Math.min(...mobs.map((m) => m.hp));
  const weakest = mobs.filter((m) => m.hp === low);
  const target = weakest[(rng(weakest.length) || 1) - 1] || weakest[0];
  const evade = idx.monsters.get(target.monsterId)?.evade ?? 12;
  const score = (a) => {
    // a thrown consumable isn't worth spending on a mook
    if (/\(throw\)/i.test(a.name)) return -1;
    const bonus = (Number(a.rank) || 0) + (Number(a.statMod) || 0);
    const hit = Math.min(0.95, Math.max(0.05, (21 + bonus - evade) / 20));
    return hit * avgDice(a.damage);
  };
  let best = 0;
  def.attacks.forEach((a, i) => { if (score(a) > score(def.attacks[best])) best = i; });
  if (score(def.attacks[best]) < 0) return done;
  return submit({ kind: 'attack', attack: best, targetId: target.id }, `${def.name}: ${def.attacks[best].name} → ${target.name}`);
}

/** Should a companion Evade this incoming attack (true), or take it and keep its action? */
export function companionEvades(state, idx, cid, attack) {
  const c = state.crawlers[cid];
  if (!c || c.hp <= 0) return false;
  if (!attack.free && c.actions <= 0) return false;
  if (attack.free || c.actions >= 2) return true;
  const dmg = avgDice(attack.damage || attack.expr || '') || 0;
  return dmg >= c.hp * BIG_HIT;
}

/**
 * Board moves that keep companions beside the party: for each companion token more than `near`
 * cells from every player token, a move to the free cell next to the nearest player. Returns
 * [{ crawlerId, cell }] (cells are { col, row }); `neighbors(cell)` and `distance(a, b)` come from
 * the board code so this works on hex and square grids alike.
 */
export function followMoves(state, board, { neighbors, distance, near = 2 }) {
  const tok = (cid) => board[crawlerTarget(cid)];
  const present = Object.entries(state.crawlers).filter(([, c]) => !c.absent && c.hp > 0);
  const leaders = present.filter(([cid, c]) => c.claimedBy && tok(cid)).map(([cid]) => tok(cid));
  if (!leaders.length) return [];
  const key = (p) => `${p.col},${p.row}`;
  const taken = new Set(Object.values(board).map(key));
  const out = [];
  for (const [cid, c] of present) {
    if (c.claimedBy || !tok(cid)) continue;
    // the veteran goes its own way while it's showing the party something
    if (state.veteran?.lead && state.veteran.crawlerId === cid) continue;
    const at = tok(cid);
    const lead = leaders.reduce((a, b) => (distance(at, b) < distance(at, a) ? b : a));
    if (distance(at, lead) <= near) continue;
    const free = neighbors(lead).filter((p) => !taken.has(key(p)));
    if (!free.length) continue;
    const cell = free.reduce((a, b) => (distance(at, b) < distance(at, a) ? b : a));
    taken.add(key(cell));
    out.push({ crawlerId: cid, cell });
  }
  return out;
}
