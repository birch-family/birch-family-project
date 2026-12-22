// One room of Crawl World, rebuilt from scratch: the rules. Pure: no DOM, no 3D, no clock.
//
// The idea in three lines:
//   1. Weapons gamble, the room is certain. A wrench needs a d20; a shove into a pit always works.
//   2. Monsters show their next move. What they threaten lands on whoever is standing there.
//   3. The crowd pays for variety. The same trick twice is worth half, so there is nothing to farm.
//
// apply(state, option, rng) returns { state, events }. The view plays the events back; previews and
// the forecast run the same function on the same state, so what the screen promises is what happens.

export const W = 9;
export const D = 7;
export const DIRS = [{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 }];
export const MOVE = 3;
export const MAX_HP = 12;
export const PIT = [[4, 3], [5, 3]];
export const WATER = [[5, 5], [6, 5], [7, 5], [6, 4], [7, 4], [7, 6]];
export const JET = [[2, 1], [2, 2], [2, 3], [2, 4]];
export const RACK_FALL = [[7, 1], [7, 2], [7, 3]];
export const DOOR = { x: 4, z: 0 };
export const STRIKE = { bonus: 4, dice: 4, plus: 1 };

export const FOES = {
  chopper: { name: 'Goblin Chopper', hp: 6, evade: 12, damage: 3, move: 3 },
  tosser: { name: 'Goblin Bomber', hp: 4, evade: 11, damage: 2, move: 2 },
  foreman: { name: 'The Foreman', hp: 12, evade: 13, damage: 4, move: 3 },
};

/** What each way of finishing a monster is called, and what the crowd thinks of it the first time. */
export const STYLE = {
  strike: { name: 'Clean hit', viewers: 300 },
  wall: { name: 'Wall slam', viewers: 700 },
  steam: { name: 'Steamed', viewers: 900 },
  crush: { name: 'Shelved', viewers: 1000 },
  blast: { name: 'Barrel blast', viewers: 1000 },
  zap: { name: 'Bath time', viewers: 1200 },
  pit: { name: 'Mind the gap', viewers: 1200 },
  friendly: { name: 'Friendly fire', viewers: 1500 },
};
export const TIERS = [{ name: 'Bronze', at: 0 }, { name: 'Silver', at: 3600 }, { name: 'Gold', at: 4800 }];

const has = (list, x, z) => list.some(([a, b]) => a === x && b === z);
export const inside = (x, z) => x >= 0 && z >= 0 && x < W && z < D;
export const isPit = (x, z) => has(PIT, x, z);
export const isWater = (x, z) => has(WATER, x, z);
const clone = (s) => JSON.parse(JSON.stringify(s));
const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.z - b.z);

export function createRoom() {
  const foe = (id, kind, x, z) => ({ id, kind, x, z, hp: FOES[kind].hp, maxHp: FOES[kind].hp, stunned: 0, intent: null });
  const s = {
    round: 1,
    actions: 2,
    over: null,
    hero: { id: 'hero', x: 0, z: 3, hp: MAX_HP, maxHp: MAX_HP },
    foes: [foe('g1', 'chopper', 4, 1), foe('g2', 'chopper', 5, 4), foe('b1', 'tosser', 8, 4)],
    waiting: [{ round: 3, id: 'f1', kind: 'foreman' }],
    props: [
      { id: 'valve', kind: 'valve', x: 2, z: 0, ready: 0 },
      { id: 'rack', kind: 'rack', x: 7, z: 0, used: false },
      { id: 'cable', kind: 'cable', x: 8, z: 3, used: false },
      { id: 'barrel1', kind: 'barrel', x: 1, z: 4 },
      { id: 'barrel2', kind: 'barrel', x: 6, z: 2 },
    ],
    rubble: [],
    live: 0,
    viewers: 1200,
    tricks: {},
    kills: 0,
  };
  const ctx = { s, ev: [] };
  for (const f of s.foes) plan(ctx, f);
  return s;
}

export const foeAt = (s, x, z) => s.foes.find((f) => f.x === x && f.z === z) || null;
export const propAt = (s, x, z) => s.props.find((p) => p.x === x && p.z === z) || null;
const heroAt = (s, x, z) => s.hero.x === x && s.hero.z === z;
/** Something solid is here (not counting people). */
const solid = (s, x, z) => !inside(x, z) || !!propAt(s, x, z) || has(s.rubble, x, z);
export const blocked = (s, x, z) => solid(s, x, z) || !!foeAt(s, x, z) || heroAt(s, x, z);

/** Every tile somebody could walk to, with the way there. Pits and live water are never walked into. */
export function reach(s, from, steps) {
  const seen = new Map([[`${from.x},${from.z}`, { x: from.x, z: from.z, path: [] }]]);
  let edge = [seen.values().next().value];
  for (let i = 0; i < steps; i += 1) {
    const next = [];
    for (const t of edge) for (const d of DIRS) {
      const x = t.x + d.x; const z = t.z + d.z; const k = `${x},${z}`;
      if (seen.has(k) || blocked(s, x, z) || isPit(x, z) || (s.live && isWater(x, z))) continue;
      const n = { x, z, path: [...t.path, [x, z]] };
      seen.set(k, n);
      next.push(n);
    }
    edge = next;
  }
  return [...seen.values()];
}

// ------------------------------------------------------------------ getting hurt, moved and finished
function hurt(ctx, who, amount, how, by = 'hero') {
  const { s, ev } = ctx;
  if (who.hp <= 0) return;
  who.hp = Math.max(0, who.hp - amount);
  ev.push({ t: 'hurt', id: who.id, amount, how, hp: who.hp, x: who.x, z: who.z });
  if (who.hp > 0) return;
  if (who.id === 'hero') { s.over = 'lost'; ev.push({ t: 'lost', how }); return; }
  finish(ctx, who, by === 'hero' ? how : 'friendly');
}

function finish(ctx, foe, trick) {
  const { s, ev } = ctx;
  s.foes = s.foes.filter((f) => f !== foe);
  s.kills += 1;
  ctx.downed = (ctx.downed || 0) + 1;
  const seen = s.tricks[trick] || 0;
  s.tricks[trick] = seen + 1;
  const gain = Math.round(STYLE[trick].viewers / 2 ** seen) * (ctx.downed > 1 ? 2 : 1);
  s.viewers += gain;
  ev.push({ t: 'down', id: foe.id, x: foe.x, z: foe.z, trick, gain, repeat: seen, combo: ctx.downed });
  if (!s.foes.length && !s.waiting.length && !s.over) { s.over = 'won'; ev.push({ t: 'won' }); }
}

/** Push somebody along. They stop against whatever they meet, and it hurts both. */
function push(ctx, who, d, tiles, by = 'hero') {
  const { s, ev } = ctx;
  for (let i = 0; i < tiles && who.hp > 0; i += 1) {
    const x = who.x + d.x; const z = who.z + d.z;
    if (blocked(s, x, z)) {
      const other = foeAt(s, x, z) || (heroAt(s, x, z) ? s.hero : null);
      const barrel = propAt(s, x, z);
      ev.push({ t: 'bump', id: who.id, x, z });
      hurt(ctx, who, 2, 'wall', by);
      if (other) hurt(ctx, other, 2, 'wall', by);
      if (barrel?.kind === 'barrel') explode(ctx, barrel, by);
      return;
    }
    who.x = x; who.z = z;
    ev.push({ t: 'slide', id: who.id, x, z });
    if (isPit(x, z)) {
      if (who.id === 'hero') { // you catch the edge: it hurts, and you climb out where you came from
        ev.push({ t: 'edge', id: who.id });
        who.x = x - d.x; who.z = z - d.z;
        hurt(ctx, who, 3, 'pit', by);
      } else { who.hp = 0; finish(ctx, who, 'pit'); }
      return;
    }
    if (s.live && isWater(x, z)) zap(ctx, who, by);
  }
}

function zap(ctx, who, by) {
  if (who.id !== 'hero') who.stunned = 1;
  hurt(ctx, who, who.id === 'hero' ? 3 : 4, 'zap', by);
}

function explode(ctx, barrel, by) {
  const { s, ev } = ctx;
  if (!s.props.includes(barrel)) return;
  s.props = s.props.filter((p) => p !== barrel);
  ev.push({ t: 'blast', id: barrel.id, x: barrel.x, z: barrel.z });
  const near = [...s.foes, s.hero].filter((u) => Math.max(Math.abs(u.x - barrel.x), Math.abs(u.z - barrel.z)) <= 1);
  for (const u of near) hurt(ctx, u, u.id === 'hero' ? 3 : 4, 'blast', by);
  for (const p of s.props.filter((q) => q.kind === 'barrel' && dist(q, barrel) <= 2)) explode(ctx, p, by);
}

/** Damage to whatever stands on these tiles, barrels included. */
function sweep(ctx, tiles, amount, how, by, shove = null) {
  const { s } = ctx;
  for (const [x, z] of tiles) {
    const u = foeAt(s, x, z) || (heroAt(s, x, z) ? s.hero : null);
    if (u) { hurt(ctx, u, amount, how, by); if (shove && u.hp > 0) push(ctx, u, shove, 1, by); }
    const p = propAt(s, x, z);
    if (p?.kind === 'barrel') explode(ctx, p, by);
  }
}

// ------------------------------------------------------------------ what the player can do
const beside = (p) => DIRS.map((d) => ({ x: p.x + d.x, z: p.z + d.z, d: { x: -d.x, z: -d.z } }));

/** Everything the player can do now: { id, kind, target, path, cost, dir }. Walking there is included. */
export function options(s) {
  if (s.over || s.actions < 1) return [];
  const tiles = reach(s, s.hero, MOVE);
  const out = [];
  for (const t of tiles) if (t.path.length) out.push({ id: `go:${t.x},${t.z}`, kind: 'go', path: t.path, cost: 1, target: null, x: t.x, z: t.z });
  const stand = (p, ok = () => true) => beside(p).filter(ok)
    .map((b) => ({ ...b, from: tiles.find((t) => t.x === b.x && t.z === b.z) }))
    .filter((b) => b.from && (b.from.path.length ? 2 : 1) <= s.actions);
  const add = (kind, target, b) => out.push({ id: `${kind}:${target.id}:${b.d.x},${b.d.z}`, kind, target: target.id, path: b.from.path, cost: b.from.path.length ? 2 : 1, dir: b.d, x: b.x, z: b.z });
  const nearest = (list) => list.sort((a, b) => a.from.path.length - b.from.path.length)[0];
  for (const f of s.foes) {
    const spots = stand(f);
    if (spots.length) add('strike', f, nearest([...spots]));
    if (f.kind !== 'foreman' || f.stunned) for (const b of spots) add('shove', f, b);
  }
  for (const p of s.props) {
    if (p.kind === 'barrel') for (const b of stand(p)) { if (!solid(s, p.x + b.d.x, p.z + b.d.z)) add('kick', p, b); }
    const jetFree = (b) => !has(JET, b.x, b.z) && !has(RACK_FALL, b.x, b.z);
    if (p.kind === 'valve' && !p.ready) { const b = nearest(stand(p, jetFree)); if (b) add('steam', p, b); }
    if (p.kind === 'rack' && !p.used) { const b = nearest(stand(p, jetFree)); if (b) add('topple', p, b); }
    if (p.kind === 'cable' && !p.used) { const b = nearest(stand(p, (q) => !isWater(q.x, q.z))); if (b) add('cut', p, b); }
  }
  return out;
}

const ACT = {
  go() {},
  strike(ctx, o, rng) {
    const f = ctx.s.foes.find((q) => q.id === o.target);
    const die = rng(20);
    const hit = die === 20 || (die > 1 && die + STRIKE.bonus >= FOES[f.kind].evade);
    ctx.ev.push({ t: 'strike', id: f.id, die, hit, crit: die === 20, need: FOES[f.kind].evade - STRIKE.bonus });
    if (hit) hurt(ctx, f, (rng(STRIKE.dice) + STRIKE.plus) * (die === 20 ? 2 : 1), 'strike');
  },
  shove(ctx, o) {
    const f = ctx.s.foes.find((q) => q.id === o.target);
    ctx.ev.push({ t: 'shove', id: f.id, dir: o.dir });
    push(ctx, f, o.dir, 2);
  },
  kick(ctx, o) {
    const { s, ev } = ctx;
    const p = s.props.find((q) => q.id === o.target);
    ev.push({ t: 'kick', id: p.id, dir: o.dir });
    for (;;) {
      const x = p.x + o.dir.x; const z = p.z + o.dir.z;
      if (blocked(s, x, z)) { ev.push({ t: 'roll', id: p.id, x: p.x, z: p.z }); explode(ctx, p, 'hero'); return; }
      p.x = x; p.z = z;
      if (isPit(x, z)) { ev.push({ t: 'roll', id: p.id, x, z }, { t: 'sink', id: p.id }); s.props = s.props.filter((q) => q !== p); return; }
    }
  },
  steam(ctx, o) {
    ctx.s.props.find((q) => q.id === o.target).ready = 3;
    ctx.ev.push({ t: 'steam' });
    sweep(ctx, [...JET].reverse(), 3, 'steam', 'hero', { x: 0, z: 1 });
  },
  topple(ctx, o) {
    const p = ctx.s.props.find((q) => q.id === o.target);
    p.used = true;
    ctx.ev.push({ t: 'topple' });
    sweep(ctx, RACK_FALL, 6, 'crush', 'hero');
    ctx.s.rubble = RACK_FALL.filter(([x, z]) => !foeAt(ctx.s, x, z) && !heroAt(ctx.s, x, z)).slice(0, 2).map((t) => [...t]);
  },
  cut(ctx, o) {
    const { s, ev } = ctx;
    s.props.find((q) => q.id === o.target).used = true;
    s.live = 2;
    ev.push({ t: 'cut' });
    for (const u of [...s.foes, s.hero]) if (isWater(u.x, u.z)) zap(ctx, u, 'hero');
  },
};

const d20 = (rng) => (n) => 1 + Math.floor(rng() * n);

/** Do one option. `rng` is a 0..1 function; only the wrench uses it. */
export function apply(prev, o, rng = Math.random) {
  if (!options(prev).some((q) => q.id === o.id)) return { state: prev, events: [], ok: false };
  const s = clone(prev);
  const ctx = { s, ev: [] };
  if (o.path.length) {
    ctx.ev.push({ t: 'walk', id: 'hero', path: o.path });
    [s.hero.x, s.hero.z] = o.path[o.path.length - 1];
  }
  s.actions -= o.cost;
  ACT[o.kind](ctx, o, d20(rng));
  return { state: s, events: ctx.ev, ok: true };
}

// ------------------------------------------------------------------ the monsters
/** The tiles a monster's plan lands on right now. Plans are aimed from where it stands, so moving it moves them. */
export function threat(s, f) {
  const i = f.intent;
  if (!i || f.stunned) return [];
  if (i.kind === 'chop') return inside(f.x + i.dx, f.z + i.dz) ? [[f.x + i.dx, f.z + i.dz]] : [];
  if (i.kind === 'bomb') return [[i.x, i.z], ...DIRS.map((d) => [i.x + d.x, i.z + d.z])].filter(([x, z]) => inside(x, z));
  const out = [];
  for (let x = f.x + i.dx, z = f.z + i.dz; !solid(s, x, z); x += i.dx, z += i.dz) { out.push([x, z]); if (isPit(x, z)) break; }
  return out;
}

function plan(ctx, f) {
  const { s, ev } = ctx;
  const h = s.hero;
  f.intent = null;
  if (f.stunned) return;
  const spots = reach(s, f, FOES[f.kind].move);
  const clearLine = (t) => {
    if (t.x !== h.x && t.z !== h.z) return null;
    const d = { dx: Math.sign(h.x - t.x), dz: Math.sign(h.z - t.z) };
    for (let x = t.x + d.dx, z = t.z + d.dz; !(x === h.x && z === h.z); x += d.dx, z += d.dz) if (solid(s, x, z) || isPit(x, z)) return null;
    return d;
  };
  const danger = (t) => (isWater(t.x, t.z) ? 0.2 : 0);
  let score;
  if (f.kind === 'chopper') score = (t) => -Math.abs(dist(t, h) - 1) - danger(t) - t.path.length * 0.05;
  if (f.kind === 'tosser') score = (t) => -Math.abs(dist(t, h) - 4) - danger(t) - t.path.length * 0.05;
  if (f.kind === 'foreman') score = (t) => (clearLine(t) ? 6 : 0) - Math.abs(dist(t, h) - 3) - t.path.length * 0.05;
  const best = spots.reduce((a, b) => (score(b) > score(a) + 1e-9 ? b : a));
  if (best.path.length) { f.x = best.x; f.z = best.z; ev.push({ t: 'walk', id: f.id, path: best.path }); }
  if (f.kind === 'chopper' && dist(f, h) === 1) f.intent = { kind: 'chop', dx: h.x - f.x, dz: h.z - f.z };
  if (f.kind === 'tosser' && dist(f, h) <= 7) f.intent = { kind: 'bomb', x: h.x, z: h.z };
  if (f.kind === 'foreman') { const d = clearLine(f); if (d) f.intent = { kind: 'charge', ...d }; }
  ev.push({ t: 'intent', id: f.id });
}

function carryOut(ctx, f) {
  const { s, ev } = ctx;
  const i = f.intent;
  if (f.stunned) { f.intent = null; ev.push({ t: 'dazed', id: f.id }); return; }
  if (!i) return;
  const dmg = FOES[f.kind].damage;
  if (i.kind === 'chop') { ev.push({ t: 'chop', id: f.id, x: f.x + i.dx, z: f.z + i.dz }); sweep(ctx, threat(s, f), dmg, 'chop', f.id); }
  if (i.kind === 'bomb') { ev.push({ t: 'bomb', id: f.id, x: i.x, z: i.z }); sweep(ctx, threat(s, f), dmg, 'bomb', f.id); }
  if (i.kind === 'charge') {
    ev.push({ t: 'charge', id: f.id });
    for (;;) {
      const x = f.x + i.dx; const z = f.z + i.dz;
      const u = foeAt(s, x, z) || (heroAt(s, x, z) ? s.hero : null);
      if (u) {
        hurt(ctx, u, dmg, 'charge', f.id);
        if (u.hp > 0) push(ctx, u, { x: i.dx, z: i.dz }, 1, f.id);
        break;
      }
      if (isPit(x, z)) { f.x = x; f.z = z; f.hp = 0; ev.push({ t: 'slide', id: f.id, x, z }); finish(ctx, f, 'pit'); break; }
      if (solid(s, x, z)) {
        ev.push({ t: 'crash', id: f.id, x, z });
        f.stunned = 2; // it sits out its next plan, so there is a whole turn to use it
        const p = propAt(s, x, z);
        hurt(ctx, f, 2, 'wall');
        if (p?.kind === 'barrel') explode(ctx, p, 'hero');
        break;
      }
      f.x = x; f.z = z;
      ev.push({ t: 'slide', id: f.id, x, z, fast: true });
      if (s.live && isWater(x, z)) { zap(ctx, f, 'hero'); break; }
    }
  }
}

/** The monsters' turn: carry out what they showed, then move and show the next thing. No dice, so it can be forecast. */
export function endTurn(prev) {
  if (prev.over) return { state: prev, events: [], ok: false };
  const s = clone(prev);
  const ctx = { s, ev: [{ t: 'foes' }] };
  for (const f of [...s.foes]) if (s.foes.includes(f) && !s.over) carryOut(ctx, f);
  ctx.downed = 0;
  if (!s.over) {
    s.round += 1;
    s.live = Math.max(0, s.live - 1);
    for (const p of s.props) if (p.ready) p.ready -= 1;
    for (const w of s.waiting.filter((q) => q.round <= s.round)) {
      const spot = [DOOR, { x: 3, z: 0 }, { x: 5, z: 0 }].find((t) => !blocked(s, t.x, t.z));
      if (!spot) continue;
      s.waiting = s.waiting.filter((q) => q !== w);
      s.foes.push({ id: w.id, kind: w.kind, ...spot, hp: FOES[w.kind].hp, maxHp: FOES[w.kind].hp, stunned: 0, intent: null });
      ctx.ev.push({ t: 'enter', id: w.id, kind: w.kind, ...spot });
    }
    for (const f of s.foes) { if (f.stunned) f.stunned -= 1; plan(ctx, f); }
    s.actions = 2;
    ctx.ev.push({ t: 'yours', round: s.round });
  }
  return { state: s, events: ctx.ev, ok: true };
}

/** Health the player will lose if they end the turn now. */
export const forecast = (s) => (s.over ? 0 : s.hero.hp - endTurn(s).state.hero.hp);

export const hitChance = (f) => Math.round(((20 - Math.max(2, FOES[f.kind].evade - STRIKE.bonus) + 1) / 20) * 100);

const HOW = { wall: 'slams into something', steam: 'gets steamed', crush: 'gets crushed', blast: 'gets blown up', zap: 'gets electrocuted', pit: 'falls in the pit' };
/** What an option will do, in words, worked out by doing it. */
export function describe(s, o) {
  const label = {
    go: 'Walk here', strike: 'Swing the wrench', shove: 'Shove', kick: 'Kick the barrel', steam: 'Open the steam valve', topple: 'Pull the shelf down', cut: 'Cut the cable',
  }[o.kind];
  if (o.kind === 'strike') {
    const f = s.foes.find((q) => q.id === o.target);
    return { label, result: `${hitChance(f)}% to hit, ${1 + STRIKE.plus}–${STRIKE.dice + STRIKE.plus} damage`, worth: 1, sure: false };
  }
  const r = apply(s, o);
  const name = (id) => (id === 'hero' ? 'you' : FOES[s.foes.find((f) => f.id === id).kind].name);
  const parts = [];
  let worth = 0;
  const lost = new Map();
  for (const e of r.events) if (e.t === 'hurt') { const v = lost.get(e.id) || { n: 0 }; v.n += e.amount; v.how = e.how; lost.set(e.id, v); }
  const downs = new Set(r.events.filter((e) => e.t === 'down').map((e) => e.id));
  for (const id of downs) { const e = r.events.find((q) => q.t === 'down' && q.id === id); parts.push(`${name(id)} ${HOW[e.trick] || 'goes down'}: out`); worth += 10; }
  for (const [id, v] of lost) {
    if (downs.has(id)) continue;
    parts.push(id === 'hero' ? `you lose ${v.n}` : `${name(id)} loses ${v.n}`);
    worth += id === 'hero' ? -v.n * 2 : v.n;
  }
  const saved = forecast(s) - (r.state.over ? 0 : forecast(r.state));
  if (o.kind !== 'go' && saved > 0 && r.state.hero.hp > 0) { parts.push(`spares you ${saved}`); worth += saved; }
  if (!parts.length) parts.push(o.kind === 'go' ? 'no harm done' : o.kind === 'shove' ? 'moves them back' : 'hits nobody');
  return { label, result: parts.join(', '), worth, sure: true };
}

// ------------------------------------------------------------------ saying it instead of tapping it
const VERBS = [
  ['shove', /\b(shove|push|bump|tackle|throw|knock|bodycheck|ram)\b/],
  ['kick', /\b(kick|roll|barrel|explo\w*|blow|boom)\b/],
  ['steam', /\b(steam|valve|pipe|burn|scald|boil)\b/],
  ['topple', /\b(shelf|shelves|rack|topple|tip|pull|crush|drop)\b/],
  ['cut', /\b(cable|wire|cut|electr\w*|shock|zap|spark|water|puddle)\b/],
  ['strike', /\b(hit|strike|swing|smash|wrench|attack|whack|bash|fight)\b/],
];
const INVENT = /\b(gun|rifle|carbine|pistol|cannon|laser|bazooka|grenade|sword|armou?r|build|craft|invent|summon|spell|legendary|natural 20|nat 20|i win|kill (them )?all|everyone)\b|\+\d+/;

/**
 * Turn a sentence into something this room allows. This stands in for the AI: its whole job is to pick
 * from `options`, so there is nothing it could be talked into giving away.
 */
export function interpret(s, text) {
  const t = ` ${String(text || '').toLowerCase()} `;
  const opts = options(s).filter((o) => o.kind !== 'go').map((o) => ({ o, d: describe(s, o) }));
  const kinds = VERBS.filter(([, re]) => re.test(t)).map(([k]) => k);
  const wantsPit = /\b(pit|hole|grate|gap|edge)\b/.test(t);
  const who = /\b(foreman|boss|big)\b/.test(t) ? 'foreman' : /\b(bomber|bomb|thrower)\b/.test(t) ? 'tosser' : /\b(chopper|cleaver)\b/.test(t) ? 'chopper' : null;
  let pool = opts.filter(({ o }) => kinds.includes(o.kind));
  if (wantsPit && !kinds.length) pool = opts.filter(({ o }) => o.kind === 'shove');
  if (who) { const only = pool.filter(({ o }) => s.foes.find((f) => f.id === o.target)?.kind === who || !o.target.match(/^[gbf]\d/)); if (only.length) pool = only; }
  if (wantsPit) { const pit = pool.filter(({ d }) => /pit/.test(d.result)); if (pit.length) pool = pit; }
  const best = pool.sort((a, b) => b.d.worth - a.d.worth || a.o.cost - b.o.cost)[0];
  if (INVENT.test(t) && !best) return { ok: false, reason: 'invent' };
  if (!best) return { ok: false, reason: kinds.length ? 'reach' : 'unclear' };
  return { ok: true, option: best.o, said: best.d, trimmed: INVENT.test(t) };
}

export const tierOf = (viewers) => [...TIERS].reverse().find((t) => viewers >= t.at);
