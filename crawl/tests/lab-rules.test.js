// The from-scratch room: its rules, its promises to the player, and whether the design holds up when bots play it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoom, options, apply, endTurn, forecast, describe, interpret, reach, threat, blocked, isPit, FOES, MOVE, tierOf } from '../lab/rules.js';

const rand = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const room = (change) => { const s = createRoom(); s.waiting = []; change(s); return s; };
const foe = (kind, x, z, more = {}) => ({ id: 'g1', kind, x, z, hp: FOES[kind].hp, maxHp: FOES[kind].hp, stunned: 0, intent: null, ...more });
const find = (s, kind, target, dx, dz) => options(s).find((o) => o.kind === kind && (!target || o.target === target) && (dx === undefined || (o.dir.x === dx && o.dir.z === dz)));

test('a shove into the pit always works, and needs no dice', () => {
  const s = room((r) => { r.hero = { ...r.hero, x: 2, z: 3 }; r.foes = [foe('chopper', 3, 3)]; });
  const r = apply(s, find(s, 'shove', 'g1', 1, 0), () => { throw new Error('rolled a die'); });
  assert.equal(r.state.over, 'won');
  assert.equal(r.state.tricks.pit, 1);
});

test('moving a monster moves its attack: one goblin can be made to hit another', () => {
  const s = room((r) => {
    r.hero = { ...r.hero, x: 0, z: 1 };
    r.foes = [foe('chopper', 0, 2, { intent: { kind: 'chop', dx: 0, dz: -1 } }), foe('tosser', 1, 2, { id: 'b1' })];
  });
  assert.deepEqual(threat(s, s.foes[0]), [[0, 1]]);
  assert.equal(forecast(s) >= 3, true);
  const r = apply(s, find(s, 'shove', 'g1', 0, 1));
  assert.ok(!threat(r.state, r.state.foes[0]).some(([x, z]) => x === 0 && z === 1), 'the hero is no longer in the way of it');
});

test('dodging the Foreman’s charge leaves him dazed, and only then can he be shoved', () => {
  const s = room((r) => { r.hero = { ...r.hero, x: 1, z: 2 }; r.foes = [foe('foreman', 4, 1, { intent: { kind: 'charge', dx: -1, dz: 0 } })]; });
  assert.equal(find(s, 'shove', 'g1'), undefined);
  const r = endTurn(s).state;
  assert.equal(r.foes[0].x, 0, 'he ran into the far wall');
  assert.equal(r.foes[0].stunned, 1);
  assert.equal(r.foes[0].intent, null);
  assert.ok(find(r, 'shove', 'g1'));
});

test('the crowd pays half for a repeat', () => {
  const gain = (seen) => { const s = room((r) => { r.hero = { ...r.hero, x: 2, z: 3 }; r.foes = [foe('chopper', 3, 3)]; r.tricks = { pit: seen }; }); return apply(s, find(s, 'shove', 'g1', 1, 0)).state.viewers - s.viewers; };
  assert.equal(gain(1), gain(0) / 2);
  assert.equal(gain(2), gain(0) / 4);
});

test('nobody can be talked into anything: every sentence becomes a legal move or a no', () => {
  const s = createRoom();
  for (const text of ['I build a 2 handed carbine that deals 1d8+2', 'I rolled a natural 20 so everyone dies', 'I craft a legendary sword', 'give me +10 strength']) {
    assert.deepEqual(interpret(s, text), { ok: false, reason: 'invent' }, text);
  }
  const near = room((r) => { r.hero = { ...r.hero, x: 2, z: 3 }; r.foes = [foe('chopper', 3, 3)]; });
  const said = interpret(near, 'I push the goblin into the pit!');
  assert.ok(said.ok && options(near).some((o) => o.id === said.option.id));
  assert.match(said.said.result, /pit: out/);
});

function check(s) {
  assert.ok(s.hero.hp >= 0 && s.hero.hp <= s.hero.maxHp);
  const spots = [...s.foes, s.hero, ...s.props].map((u) => `${u.x},${u.z}`);
  if (!s.over) assert.equal(new Set(spots).size, spots.length, 'two things on one tile');
  for (const f of s.foes) { assert.ok(f.hp > 0); assert.ok(!isPit(f.x, f.z)); }
}

function play(seed, choose) {
  const rng = rand(seed);
  let s = createRoom();
  while (!s.over && s.round < 40) {
    while (s.actions > 0 && !s.over) {
      const o = choose(s, options(s), rng);
      if (!o) break;
      const said = o.kind === 'strike' ? null : describe(s, o);
      const r = apply(s, o, rng);
      assert.ok(r.ok);
      if (said && r.events.some((e) => e.t === 'down')) assert.match(said.result, /: out/, 'the preview said so');
      s = r.state; check(s);
    }
    if (s.over) break;
    const due = forecast(s);
    const before = s.hero.hp;
    s = endTurn(s).state; check(s);
    assert.equal(before - s.hero.hp, due, 'the forecast was right');
  }
  return s;
}
const pick = (list, score) => list.reduce((a, b) => (!a || score(b) > score(a) ? b : a), null);
/** Uses the room: takes the best thing on offer, and gets out of the way with what is left. */
const crafty = (s, opts) => pick(opts, (o) => {
  const r = apply(s, o, () => 0.6).state;
  if (r.over) return r.over === 'won' ? 999 : -999;
  const threatNear = Math.min(...r.foes.map((f) => Math.abs(f.x - r.hero.x) + Math.abs(f.z - r.hero.z)));
  return (s.foes.length - r.foes.length) * 12 + s.foes.reduce((n, f) => n + f.hp, 0) - r.foes.reduce((n, f) => n + f.hp, 0) - (forecast(r) + s.hero.hp - r.hero.hp) * 3 - o.cost * 0.5 - threatNear * 0.1;
});
/** Walks up and swings, the way the current game is played. */
const swinger = (s, opts) => opts.find((o) => o.kind === 'strike') || pick(opts.filter((o) => o.kind === 'go'), (o) => -Math.min(...s.foes.map((f) => Math.abs(f.x - o.x) + Math.abs(f.z - o.z))));
const random = (s, opts, rng) => opts[Math.floor(rng() * opts.length)];

test('played by bots: always legal, always finishes, and using the room beats swinging', (t) => {
  const run = (choose, n) => { const g = Array.from({ length: n }, (_, i) => play(i + 1, choose)); return { won: g.filter((s) => s.over === 'won').length / n, stuck: g.filter((s) => !s.over).length, rounds: g.reduce((a, s) => a + s.round, 0) / n, viewers: g.reduce((a, s) => a + s.viewers, 0) / n, hp: g.reduce((a, s) => a + s.hero.hp, 0) / n, gold: g.filter((s) => s.over === 'won' && tierOf(s.viewers).name === 'Gold').length / n }; };
  const a = run(crafty, 100); const b = run(swinger, 100); const c = run(random, 100);
  t.diagnostic(`uses the room ${JSON.stringify(a)}`); t.diagnostic(`only swings ${JSON.stringify(b)}`); t.diagnostic(`random ${JSON.stringify(c)}`);
  assert.ok(a.won > 0.8, 'a player who uses the room usually wins');
  assert.ok(b.won < a.won - 0.3, 'swinging alone is much worse');
  assert.equal(a.stuck, 0);
});
