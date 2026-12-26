// What the host sends the other devices about 20 times a second, and how they turn it back into a
// moving picture. Pure (no DOM, no network). The host's game is the only real one: a guest shows
// the last two snapshots blended together, plus its own ship moved at once so the joystick feels live.

import { fly, tilt } from './sim.js';

const KINDS = ['rock', 'pebble', 'saucer', 'dart', 'worm'];
const PICKUPS = ['star', 'heart', 'power', 'bomb'];
const PHASES = ['intro', 'wave', 'warn', 'boss', 'clear', 'lost', 'won'];
const R = Math.round;

/**
 * extra: { seq, game (counts up with every new game), paused, events: recent ones, numbered }.
 * Events are repeated in a few snapshots, because the direct link may lose one.
 */
export function pack(s, { seq, game = 0, paused = false, events = [] }) {
  const b = s.boss;
  return {
    seq, g: game, pz: paused ? 1 : 0,
    p: s.planet, ph: PHASES.indexOf(s.phase), t: R(s.time * 100), tr: s.trio, bl: R(s.blast * 100),
    s: s.ships.map((o) => [R(o.x), R(o.y), R(o.vx), (o.human ? 1 : 0) + (o.down ? 2 : 0) + (o.safe > 0 ? 4 : 0) + (o.bomb ? 8 : 0), o.hearts, o.stars, o.rescues]),
    f: s.foes.map((f) => [f.id, KINDS.indexOf(f.kind), f.look, R(f.x), R(f.y), R(tilt(f) * 100), (f.hurt > 0 ? 1 : 0) + (f.ahead ? 2 : 0)]),
    b: s.bullets.map((o) => [o.id, R(o.x), R(o.y), o.who]),
    m: s.bombs.map((o) => [o.id, R(o.x), R(o.y), o.who]),
    h: s.shots.map((o) => [o.id, R(o.x), R(o.y)]),
    k: s.pickups.map((o) => [o.id, R(o.x), R(o.y), PICKUPS.indexOf(o.kind), R(o.t * 100)]),
    o: b ? [R(b.x), R(b.y), b.kind, R((b.hp / b.max) * 1000), b.hurt > 0.05 ? 1 : 0, R(b.sway * 100)] : 0,
    e: events.map((e) => [e.n, e.type, R(e.x), R(e.y), e.who, R(e.size * 10), KINDS.indexOf(e.kind), e.look || 0]),
  };
}

const lerp = (a, b, k) => a + (b - a) * k;

/** Collects snapshots on a guest and keeps `view`, a game state that scene.js and the score bar can read. */
export function createMirror(field) {
  const view = {
    ...field, time: 0, planet: 0, phase: 'intro', trio: 0, blast: 0, boss: null, events: [],
    ships: [0, 1, 2].map((id) => ({ id, x: field.w * (0.25 + 0.25 * id), y: field.h * 0.8, vx: 0, vy: 0, fromX: 0, fromY: 0, toX: 0, toY: 0, human: false, down: false, safe: 0, bomb: false, hearts: 3, stars: 0, rescues: 0 })),
    foes: [], bullets: [], bombs: [], booms: [], shots: [], pickups: [],
  };
  let seq = -1;
  let game = -1;
  let lastEvent = -1;
  let arrived = 0;
  let gap = 60; // ms between snapshots lately
  let shownTime = 0;

  function follow(list, rows, fresh, make) {
    const old = new Map();
    if (!fresh) for (const o of list) old.set(o.id, o);
    return rows.map((row) => {
      const o = make(row);
      const was = old.get(o.id);
      o.fromX = was ? was.x : o.x;
      o.fromY = was ? was.y : o.y;
      o.toX = o.x;
      o.toY = o.y;
      o.x = o.fromX;
      o.y = o.fromY;
      return o;
    });
  }

  /** Take in a snapshot. Returns false if it's older than one already shown. */
  function push(m, now) {
    if (!m || !Array.isArray(m.s) || !Array.isArray(m.f)) return false;
    if (m.seq <= seq && seq - m.seq < 200) return false;
    const fresh = m.g !== game || seq < 0;
    if (fresh) lastEvent = -1;
    gap = fresh ? 60 : Math.min(300, Math.max(35, gap + (now - arrived - gap) * 0.15));
    seq = m.seq;
    game = m.g;
    arrived = now;
    view.planet = m.p;
    view.phase = PHASES[m.ph] || 'wave';
    shownTime = m.t / 100;
    view.trio = m.tr;
    view.blast = m.bl / 100;
    view.paused = !!m.pz;
    m.s.forEach((row, i) => {
      const o = view.ships[i];
      if (!o) return;
      o.fromX = fresh ? row[0] : o.x;
      o.fromY = fresh ? row[1] : o.y;
      [o.toX, o.toY, o.toVx] = row;
      o.human = !!(row[3] & 1);
      o.down = !!(row[3] & 2);
      o.safe = row[3] & 4 ? 1 : 0;
      o.bomb = !!(row[3] & 8);
      [, , , , o.hearts, o.stars, o.rescues] = row;
    });
    view.foes = follow(view.foes, m.f, fresh, (r) => ({ id: r[0], kind: KINDS[r[1]], look: r[2], x: r[3], y: r[4], turn: r[5] / 100, hurt: r[6] & 1, ahead: !!(r[6] & 2) }));
    view.bullets = follow(view.bullets, m.b, fresh, (r) => ({ id: r[0], x: r[1], y: r[2], who: r[3] }));
    view.bombs = follow(view.bombs, m.m || [], fresh, (r) => ({ id: r[0], x: r[1], y: r[2], who: r[3] }));
    view.shots = follow(view.shots, m.h, fresh, (r) => ({ id: r[0], x: r[1], y: r[2] }));
    view.pickups = follow(view.pickups, m.k, fresh, (r) => ({ id: r[0], x: r[1], y: r[2], kind: PICKUPS[r[3]], t: r[4] / 100 }));
    if (m.o) {
      const was = view.boss;
      const [x, y, kind, hp, hurt, sway] = m.o;
      view.boss = { x: was ? was.x : x, y: was ? was.y : y, fromX: was ? was.x : x, fromY: was ? was.y : y, toX: x, toY: y, kind, hp, max: 1000, hurt, sway: sway / 100 };
    } else view.boss = null;
    for (const [n, type, x, y, who, size, kind, look] of m.e || []) {
      if (n <= lastEvent) continue;
      lastEvent = n;
      view.events.push({ type, x, y, who, size: size / 10, kind: KINDS[kind] || '', look: look || 0 });
    }
    return true;
  }

  function glide(o, k) {
    o.x = lerp(o.fromX, o.toX, k);
    o.y = lerp(o.fromY, o.toY, k);
  }

  /** Move everything to where it should be shown now. `me` is this device's own ship, or -1. */
  function show(now, dt, me, stick) {
    // A little past the end, to cover a late snapshot. Never before the start: a frame's time can be
    // older than the snapshot it draws, and going backwards would grow with every one after it.
    const k = Math.max(0, Math.min(1.3, (now - arrived) / gap));
    view.time = shownTime + (view.paused ? 0 : Math.min(0.5, (now - arrived) / 1000));
    for (const list of [view.foes, view.bullets, view.bombs, view.shots, view.pickups]) for (const o of list) glide(o, k);
    if (view.boss) glide(view.boss, k);
    for (const o of view.ships) {
      if (o.id !== me || o.down || view.paused || !stick) { glide(o, k); o.vx = o.toVx || 0; continue; }
      // its own ship answers the joystick straight away, and leans back to where the host has it
      fly(view, o, stick.x, stick.y, undefined, dt);
      const pull = 1 - Math.exp(-(Math.hypot(o.toX - o.x, o.toY - o.y) > 160 ? 14 : 3.5) * dt);
      o.x += (o.toX - o.x) * pull;
      o.y += (o.toY - o.y) * pull;
    }
    return view;
  }

  return { push, show, view, get arrived() { return arrived; }, get started() { return seq >= 0; } };
}
