// Space Trio's rules, with no DOM: three ships (pink, blue, yellow) on one team, shooting straight up
// at the worms, aliens and rocks, with a boss on each of five planets. main.js calls step() at a fixed 60 Hz and
// drains state.events for sounds and sparks; scene.js reads the state and never changes it.
//
// Distances are in field units. The field always covers about the same area whatever the screen's
// shape (see fieldFor), so a phone held upright and a laptop get the same amount of space.

import { steer } from './pilot.js';
import { COLORS, MAX_HEARTS, STARS_FOR_TRIO } from './rules.js';

export const STEP = 1 / 60;
export const RESCUE_HEARTS = 2;
export const SHIP_R = 17; // what gets hit; the picture is bigger, so near misses miss
export const GRAB_R = 46; // picking things up and rescuing are generous
export const TRIO_REACH = 190; // all three ships this close together set off the Trio Blast
export const IDLE_TO_CPU = 10; // seconds without input before the computer takes a ship over
export const WAVE_SECONDS = 38;
export const BOMB_R = 215; // how far a bomb's explosion reaches
export const BOOM_SECONDS = 0.3; // how long it takes to get there

// crowd: the most aliens and rocks at once. worms: how many come at a time, each `worm` pieces long.
export const PLANETS = [
  { name: 'Moon Rocks', boss: 'Crater Chomper', hp: 130, rocks: 5, saucers: 4, darts: 0, gap: 1, crowd: 7, worms: 1, worm: 7 },
  { name: 'Slime Planet', boss: 'Captain Slime', hp: 210, rocks: 3, saucers: 5, darts: 3, gap: 0.9, crowd: 9, worms: 1, worm: 9 },
  { name: 'Ice World', boss: 'Frosty Blob', hp: 290, rocks: 4, saucers: 4, darts: 4, gap: 0.8, crowd: 10, worms: 2, worm: 8 },
  { name: 'Lava Land', boss: 'Magma Mouth', hp: 370, rocks: 4, saucers: 4, darts: 5, gap: 0.7, crowd: 12, worms: 2, worm: 9 },
  { name: 'Planet Zorp', boss: 'King Zorp', hp: 480, rocks: 3, saucers: 6, darts: 5, gap: 0.6, crowd: 13, worms: 2, worm: 11 },
];

const SHIP_SPEED = 480;
const FIRE_GAP = 0.2;
const CPU_FIRE_GAP = 0.32; // people should be the stars of the show
const BULLET_SPEED = 880;
const BOMB_SPEED = 620;
const BOMB_RANGE = 540; // goes off here if it hasn't hit anything
const FIELD_AREA = 1000000; // bigger is more zoomed out
const PUSH = 1500; // shove from one shot; big rocks feel it less
const BOUNCE = 0.9; // the same springiness pinball's steel balls have
const WORM_GAP = 34; // between one piece of a worm and the next
const WORM_SPEED = 150;

/** Field size for a screen: same area everywhere, same shape as the screen. */
export function fieldFor(pxW, pxH) {
  const w = Math.max(1, pxW);
  const h = Math.max(1, pxH);
  const scale = Math.sqrt((w * h) / FIELD_AREA);
  return { w: w / scale, h: h / scale, scale };
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// mulberry32: small seeded random numbers, so tests can replay a game exactly
function random(s) {
  s.seed = (s.seed + 0x6d2b79f5) | 0;
  let t = Math.imul(s.seed ^ (s.seed >>> 15), 1 | s.seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const between = (s, lo, hi) => lo + random(s) * (hi - lo);

function newShip(id) {
  return {
    id, x: 0, y: 0, vx: 0, vy: 0,
    human: false, idle: 0,
    hearts: MAX_HEARTS, down: false, safe: 0, fire: id * 0.06, power: 1,
    bomb: false, wantBomb: false, // carrying one; the computer pilot wants to use it
    stars: 0, pops: 0, rescues: 0,
    ix: 0, iy: 0, // which way the computer pilot wants to go
  };
}

/** Online, everyone looks at the same square of space, so it suits a phone and a laptop alike. */
export const ONLINE_FIELD = { w: 940, h: 940, top: 0, bottom: 0 };

/** A new game. `top` and `bottom` are how much of the field the score bar and joysticks cover. */
export function createGame({ w = 1095, h = 685, top = 90, bottom = 0, seed = 1, planet = 0 } = {}) {
  const s = {
    w, h, top, bottom, seed: seed | 0, time: 0,
    planet, phase: 'intro', phaseT: 0,
    ships: COLORS.map((_, i) => newShip(i)),
    bullets: [], shots: [], foes: [], pickups: [], bombs: [], booms: [], boss: null,
    trio: 0, blast: 0,
    spawnT: 0.5, wormT: 3, powerT: 9, bombT: 4,
    events: [],
    nextId: 1, // everything that flies has a number, so another device can follow it
  };
  s.ships.forEach((ship, i) => { ship.x = w * (0.25 + 0.25 * i); ship.y = floor(s) - 70; });
  return s;
}

/** Start the current planet over after everyone went down. Stars and who's playing stay. */
export function retryPlanet(s) {
  const next = createGame({ w: s.w, h: s.h, top: s.top, bottom: s.bottom, seed: s.seed, planet: s.planet });
  next.nextId = s.nextId;
  next.ships.forEach((ship, i) => {
    const old = s.ships[i];
    Object.assign(ship, { human: old.human, stars: old.stars, pops: old.pops, rescues: old.rescues });
  });
  return next;
}

export function resizeGame(s, w, h, top, bottom = 0) {
  const kx = w / s.w;
  const ky = h / s.h;
  const move = (o) => { o.x *= kx; o.y *= ky; };
  s.ships.forEach(move);
  for (const list of [s.bullets, s.shots, s.foes, s.pickups, s.bombs, s.booms]) list.forEach(move);
  for (const f of s.foes) { f.tx *= kx; f.ty *= ky; }
  if (s.boss) move(s.boss);
  Object.assign(s, { w, h, top, bottom });
  for (const ship of s.ships) keepIn(s, ship);
}

export const isOver = (s) => s.phase === 'lost' || s.phase === 'won';

function emit(s, type, x = 0, y = 0, who = -1, size = 1, kind = '', look = 0) {
  s.events.push({ type, x, y, who, size, kind, look });
}

function setPhase(s, phase) {
  s.phase = phase;
  s.phaseT = 0;
  emit(s, phase);
}

// tall fields are longer to cross, so things fall a little faster in them
const fall = (s) => clamp(s.h / 850, 0.75, 1.35);

// Enemies mostly keep to the top half of the space between the score bar and the joysticks. Ships go anywhere.
export const floor = (s) => s.h - s.bottom;
const middle = (s, k) => s.top + (floor(s) - s.top) * k;

function keepIn(s, ship) {
  ship.x = clamp(ship.x, 34, s.w - 34);
  ship.y = clamp(ship.y, s.top + 46, floor(s) - 78); // room for its flame and name tag
}

/**
 * Advance one tick. `inputs[i]` is { x, y, held, bomb }: a joystick direction from -1 to 1, whether a
 * finger is on the joystick (someone holding still is still playing), and whether the bomb button was
 * just pressed. This sets `bomb` back to false once it has been dealt with.
 */
export function step(s, inputs, dt = STEP) {
  if (isOver(s)) return;
  s.time += dt;
  s.phaseT += dt;
  if (s.blast > 0) s.blast = Math.max(0, s.blast - dt);
  for (const ship of s.ships) moveShip(s, ship, inputs && inputs[ship.id], dt);
  runPhase(s, dt);
  moveBullets(s, dt);
  moveFoes(s, dt);
  bounceAll(s);
  if (s.boss) moveBoss(s, s.boss, dt);
  moveBombs(s, dt);
  moveBooms(s, dt);
  moveShots(s, dt);
  movePickups(s, dt);
  rescue(s);
  tryTrioBlast(s);
  if (s.phase !== 'clear' && s.ships.every((ship) => ship.down)) setPhase(s, 'lost');
}

function moveShip(s, ship, input, dt) {
  const active = !!input && (input.held || input.bomb || input.x !== 0 || input.y !== 0);
  const drop = active ? !!input.bomb : ship.wantBomb;
  if (active) input.bomb = false;
  ship.wantBomb = false;
  if (active) {
    if (!ship.human) emit(s, 'join', ship.x, ship.y, ship.id);
    ship.human = true;
    ship.idle = 0;
  } else if (ship.human) {
    ship.idle += dt;
    if (ship.idle >= IDLE_TO_CPU) ship.human = false;
  }
  ship.safe = Math.max(0, ship.safe - dt);

  if (ship.down) {
    // a bubble drifts around in the ships' half, where friends can reach it
    ship.vx = Math.sin(s.time * 0.9 + ship.id * 2) * 40;
    ship.vy = (middle(s, 0.78) - ship.y) * 0.8;
    ship.x += ship.vx * dt;
    ship.y += ship.vy * dt;
    keepIn(s, ship);
    return;
  }

  let x = 0;
  let y = 0;
  let speed = SHIP_SPEED;
  if (ship.human) {
    if (input) { x = input.x; y = input.y; }
  } else {
    steer(s, ship);
    x = ship.ix;
    y = ship.iy;
    speed *= 0.8;
  }
  fly(s, ship, x, y, speed, dt);
  if (drop && ship.bomb && s.phase !== 'intro' && s.phase !== 'clear') launch(s, ship);

  ship.fire -= dt;
  if (ship.fire <= 0 && (s.phase === 'wave' || s.phase === 'boss' || s.foes.length)) {
    ship.fire = ship.human ? FIRE_GAP : CPU_FIRE_GAP;
    if (ship.human) emit(s, 'fire', ship.x, ship.y - 34, ship.id);
    if (ship.power !== 2) addBullet(s, ship, 0);
    if (ship.power === 2) { addBullet(s, ship, -11); addBullet(s, ship, 11); }
    if (ship.power === 3) { addBullet(s, ship, -22); addBullet(s, ship, 22); }
  }
}

/** Move a ship the way its joystick points. Also used by a guest's screen to show its own ship at once. */
export function fly(s, ship, x, y, speed = SHIP_SPEED, dt = STEP) {
  const k = 1 / Math.max(1, Math.hypot(x, y));
  const ease = 1 - Math.exp(-14 * dt);
  ship.vx += (x * k * speed - ship.vx) * ease;
  ship.vy += (y * k * speed - ship.vy) * ease;
  ship.x += ship.vx * dt;
  ship.y += ship.vy * dt;
  keepIn(s, ship);
}

function addBullet(s, ship, dx) {
  s.bullets.push({ id: s.nextId++, x: ship.x + dx, y: ship.y - 34, who: ship.id, dead: false });
}

// ---- what happens when ----

function runPhase(s, dt) {
  const p = PLANETS[s.planet];
  if (s.phase === 'intro' && s.phaseT >= 2.6) setPhase(s, 'wave');
  else if (s.phase === 'wave') {
    s.spawnT -= dt;
    s.wormT -= dt;
    if (s.spawnT <= 0) {
      s.spawnT = p.gap * between(s, 0.7, 1.3) * (1.25 - 0.4 * (s.phaseT / WAVE_SECONDS));
      if (s.foes.reduce((n, f) => n + (f.kind === 'worm' ? 0 : 1), 0) < p.crowd) spawnRandom(s, p);
    }
    if (s.wormT <= 0) {
      s.wormT = 12;
      const from = random(s) < 0.5 ? -1 : 1;
      for (let i = 0; i < p.worms; i++) addWorm(s, p.worm, i ? -from : from, i * 80);
    }
    if (s.phaseT >= WAVE_SECONDS) setPhase(s, 'warn');
  } else if (s.phase === 'warn' && s.phaseT >= 2.4) {
    s.boss = {
      x: s.w / 2, y: s.top - 130, r: 78, hp: p.hp, max: p.hp, hurt: 0,
      kind: s.planet, attack: 2, turn: 0, spin: 0, sway: 0,
    };
    setPhase(s, 'boss');
  } else if (s.phase === 'clear' && s.phaseT >= 3.4) {
    if (s.planet + 1 >= PLANETS.length) setPhase(s, 'won');
    else {
      s.planet += 1;
      s.spawnT = 0.5;
      s.wormT = 3;
      setPhase(s, 'intro');
    }
  }
  if (s.phase === 'wave' || s.phase === 'boss') {
    s.powerT -= dt;
    if (s.powerT <= 0) {
      s.powerT = 11;
      addPickup(s, needsHeart(s) ? 'heart' : 'power', between(s, 80, s.w - 80), s.top);
    }
    s.bombT -= dt;
    if (s.bombT <= 0) {
      s.bombT = between(s, 9, 13);
      const waiting = s.pickups.some((p) => p.kind === 'bomb');
      if (!waiting && s.ships.some((ship) => !ship.bomb)) addPickup(s, 'bomb', between(s, 80, s.w - 80), s.top);
    }
  }
}

const needsHeart = (s) => s.ships.some((ship) => !ship.down && ship.hearts === 1);

const FOES = { rock: { r: 40, hp: 4 }, pebble: { r: 22, hp: 1 }, saucer: { r: 32, hp: 3 }, dart: { r: 23, hp: 2 }, worm: { r: 22, hp: 2 } };

function addFoe(s, kind, x, y, extra) {
  const f = {
    id: s.nextId++, kind, x, y, vx: 0, vy: 0, r: FOES[kind].r, hp: FOES[kind].hp, hurt: 0,
    a: random(s) * 6.28, spin: between(s, -1.4, 1.4), look: Math.floor(random(s) * 3),
    t: 0, fire: between(s, 1.2, 3), dead: false,
    tx: x, ty: y, // where a flier is heading; for a worm's head, ty is the row it's snaking along
    diving: false,
    ahead: null, side: 1, row: 1, // worms: the piece in front (none for a head), and which way it goes
  };
  if (kind === 'rock' || kind === 'pebble') {
    f.cruise = between(s, 90, 165) * fall(s) * (1 + s.planet * 0.06);
    f.vy = f.cruise;
    f.vx = between(s, -35, 35);
  }
  if (extra) Object.assign(f, extra);
  s.foes.push(f);
  return f;
}

function spawnRandom(s, p) {
  let pick = random(s) * (p.rocks + p.saucers + p.darts);
  // not on top of a ship that's flying up by the edge they come in from
  let x = between(s, 70, s.w - 70);
  for (let i = 0; i < 6 && s.ships.some((o) => !o.down && o.y < s.top + 220 && Math.abs(o.x - x) < 130); i++) x = between(s, 70, s.w - 70);
  if ((pick -= p.rocks) < 0) addFoe(s, random(s) < 0.6 ? 'rock' : 'pebble', x, s.top - 60);
  else {
    const f = addFoe(s, (pick -= p.saucers) < 0 ? 'saucer' : 'dart', x, s.top - 60);
    newSpot(s, f);
  }
}

/** A worm crawls in from one side: a head, then pieces that each follow the one ahead. */
export function addWorm(s, length, from = -1, lower = 0) {
  const y = s.top + 70 + lower;
  const look = Math.floor(random(s) * 3);
  let ahead = null;
  for (let i = 0; i < length; i++) {
    const x = from < 0 ? -30 - i * WORM_GAP : s.w + 30 + i * WORM_GAP;
    ahead = addFoe(s, 'worm', x, y, { ahead, side: -from, ty: y, look });
  }
}

// ---- things that fly ----

function compact(list) {
  let n = 0;
  for (let i = 0; i < list.length; i++) if (!list[i].dead) list[n++] = list[i];
  list.length = n;
}

function moveBullets(s, dt) {
  for (const b of s.bullets) {
    b.y -= BULLET_SPEED * dt; // always straight up
    if (b.y < s.top - 30) { b.dead = true; continue; }
    const boss = s.boss;
    if (boss && Math.hypot(b.x - boss.x, b.y - boss.y) < boss.r + 6) {
      b.dead = true;
      hurtBoss(s, 1);
      emit(s, 'tick', b.x, b.y, b.who);
      continue;
    }
    for (const f of s.foes) {
      if (f.dead || Math.abs(b.x - f.x) > f.r + 6 || Math.abs(b.y - f.y) > f.r + 12) continue;
      b.dead = true;
      if (f.kind !== 'worm') f.vy -= PUSH / f.r; // shots shove what they hit back up the screen
      hurtFoe(s, f, 1, b.who);
      break;
    }
  }
  compact(s.bullets);
}

function hurtFoe(s, f, damage, who) {
  f.hp -= damage;
  f.hurt = 0.1;
  if (f.hp > 0) { emit(s, 'tick', f.x, f.y, who); return; }
  f.dead = true;
  if (who >= 0) s.ships[who].pops += 1;
  emit(s, 'pop', f.x, f.y, who, f.r / 30, f.kind, f.look);
  if (f.kind !== 'worm' || random(s) < 0.5) addPickup(s, 'star', f.x, f.y);
  if (f.kind === 'saucer') addPickup(s, 'star', f.x + 24, f.y - 10);
  if (f.kind === 'worm') splitWorm(s, f);
  if (f.kind === 'rock') {
    addFoe(s, 'pebble', f.x - 18, f.y, { vx: -75 });
    addFoe(s, 'pebble', f.x + 18, f.y, { vx: 75 });
  }
}

// Rocks and aliens knock into each other like pinball's balls do (pinball/src/engine/physics.js,
// ballBall), except that a big rock pushes a small one further than it gets pushed itself.
function bounceAll(s) {
  const list = s.foes;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (a.kind === 'worm') continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (b.kind === 'worm') continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const reach = (a.r + b.r) * 0.92;
      const d2 = dx * dx + dy * dy;
      if (d2 >= reach * reach || d2 < 1e-6) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d;
      const ny = dy / d;
      const ma = a.r * a.r;
      const mb = b.r * b.r;
      const shareA = mb / (ma + mb);
      const overlap = reach - d;
      a.x -= nx * overlap * shareA;
      a.y -= ny * overlap * shareA;
      b.x += nx * overlap * (1 - shareA);
      b.y += ny * overlap * (1 - shareA);
      const closing = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (closing >= 0) continue;
      const kick = -(1 + BOUNCE) * closing;
      a.vx -= kick * shareA * nx;
      a.vy -= kick * shareA * ny;
      b.vx += kick * (1 - shareA) * nx;
      b.vy += kick * (1 - shareA) * ny;
      const twist = (kick / 200) * (dx > 0 ? 1 : -1);
      a.spin = clamp(a.spin - twist * shareA, -5, 5);
      b.spin = clamp(b.spin + twist * (1 - shareA), -5, 5);
      if (-closing > 60) emit(s, 'bump', a.x + nx * a.r, a.y + ny * a.r, -1, -closing / 200);
    }
  }
}

// Lose a piece and the ones behind it carry on as a new worm, with the next piece as the head.
function splitWorm(s, gone) {
  for (const f of s.foes) {
    if (f.ahead !== gone) continue;
    f.ahead = null;
    f.side = gone.side;
    f.row = gone.row;
    f.t = 0;
    f.ty = f.y;
  }
}

function moveWorm(s, f, dt) {
  if (f.ahead) { // stay one gap behind the piece in front
    const dx = f.x - f.ahead.x;
    const dy = f.y - f.ahead.y;
    const d = Math.hypot(dx, dy) || 1;
    f.x = f.ahead.x + (dx / d) * WORM_GAP;
    f.y = f.ahead.y + (dy / d) * WORM_GAP;
    f.side = f.ahead.side;
    f.row = f.ahead.row;
    return;
  }
  const speed = WORM_SPEED * (1 + s.planet * 0.08);
  f.x += f.side * speed * dt;
  if ((f.side > 0 && f.x > s.w - 40) || (f.side < 0 && f.x < 40)) {
    f.side = -f.side; // turn around at the edge, one row down (or back up from the lowest row)
    if (f.ty + 60 > middle(s, 0.5)) f.row = -1;
    else if (f.ty - 60 < s.top + 40) f.row = 1;
    f.ty += 60 * f.row;
  }
  const want = f.ty + Math.sin(f.t * 3.2) * 30;
  f.y += clamp(want - f.y, -speed * dt, speed * dt);
}

function newSpot(s, f) {
  f.tx = between(s, 60, s.w - 60);
  f.ty = between(s, s.top + 45, middle(s, 0.5));
}

function moveFlier(s, f, dt) {
  const k = 1 + s.planet * 0.07;
  if (f.diving) {
    // a dart swoops at a ship, leaves off the bottom and comes back at the top
    const target = nearestShip(s, f.x, f.y);
    if (target && f.y < target.y - 60) f.vx = clamp(f.vx + clamp((target.x - f.x) * 2, -220, 220) * dt, -150, 150);
    f.vy = Math.min(f.vy + 420 * dt, 300 * fall(s) * k);
    if (f.y > s.h + 60) { f.y = s.top - 60; f.diving = false; f.fire = between(s, 3, 6); newSpot(s, f); }
  } else {
    const dx = f.tx - f.x;
    const dy = f.ty - f.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d < 40) newSpot(s, f);
    const speed = (f.kind === 'dart' ? 170 : 105) * k;
    f.vx += ((dx / d) * speed - f.vx) * Math.min(1, dt * 2.5);
    f.vy += ((dy / d) * speed - f.vy) * Math.min(1, dt * 2.5);
    f.fire -= dt;
    if (f.fire <= 0 && f.y > s.top) {
      if (f.kind === 'dart') f.diving = true;
      else {
        f.fire = between(s, 2.6, 4.2) - s.planet * 0.2;
        shootAt(s, f.x, f.y + 18, 190 + s.planet * 12);
      }
    }
  }
  f.x += f.vx * dt;
  f.y += f.vy * dt;
}

/** How far a foe's picture is turned. */
export function tilt(f) {
  if (f.turn !== undefined) return f.turn; // on a guest's screen: the host has worked it out
  if (f.kind === 'worm') return f.ahead ? 0 : f.side * 0.15;
  if (f.kind === 'dart') return -f.vx * 0.003;
  if (f.kind === 'saucer') return Math.sin(f.t * 3) * 0.12;
  return f.a;
}

function moveFoes(s, dt) {
  // a worm's pieces are in order in the list, so each one follows where the piece ahead is now
  for (const f of s.foes) {
    f.t += dt;
    f.hurt = Math.max(0, f.hurt - dt);
    if (f.kind === 'worm') moveWorm(s, f, dt);
    else if (f.kind === 'saucer' || f.kind === 'dart') moveFlier(s, f, dt);
    else {
      f.a += f.spin * dt;
      f.vy += (f.cruise - f.vy) * Math.min(1, dt * 1.1); // drifts back to its own speed after a knock
      if (f.y < s.top - 70) f.vy = Math.max(f.vy, 40);
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      if ((f.x < f.r && f.vx < 0) || (f.x > s.w - f.r && f.vx > 0)) f.vx = -f.vx;
      if (f.y > s.h + 80) { f.dead = true; continue; }
    }
    for (const ship of s.ships) {
      if (Math.hypot(ship.x - f.x, ship.y - f.y) > f.r * 0.85 + SHIP_R) continue;
      if (hurtShip(s, ship)) {
        f.hp -= 3;
        f.hurt = 0.1;
        if (f.hp <= 0) {
          f.dead = true;
          if (f.kind === 'worm') splitWorm(s, f);
          emit(s, 'pop', f.x, f.y, ship.id, f.r / 30, f.kind, f.look);
        }
      }
      break;
    }
  }
  compact(s.foes);
}

function nearestShip(s, x, y, able = null) {
  let best = null;
  let bestD = Infinity;
  for (const ship of s.ships) {
    if (ship.down || (able && !able(ship))) continue;
    const d = Math.hypot(ship.x - x, ship.y - y);
    if (d < bestD) { bestD = d; best = ship; }
  }
  return best;
}

function addShot(s, x, y, angle, speed) {
  const v = speed * fall(s);
  s.shots.push({ id: s.nextId++, x, y, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, dead: false });
}

function shootAt(s, x, y, speed, turn = 0) {
  const t = nearestShip(s, x, y);
  if (t) addShot(s, x, y, Math.atan2(t.y - y, t.x - x) + turn, speed);
}

function moveBoss(s, b, dt) {
  const p = b.kind;
  b.hurt = Math.max(0, b.hurt - dt);
  b.sway += dt * (0.5 + p * 0.07);
  b.y += (s.top + 105 - b.y) * Math.min(1, dt * 1.6);
  b.x = s.w / 2 + Math.sin(b.sway) * (s.w / 2 - 120);
  b.attack -= dt;
  if (b.attack <= 0) {
    b.turn += 1;
    b.attack = 2 - p * 0.13;
    const ring = (p >= 2 && b.turn % 3 === 0) || (p === 0 && b.turn % 4 === 0);
    if (p >= 1 && b.turn % 4 === 1) {
      for (const side of [-1, 1]) addFoe(s, p === 3 ? 'pebble' : 'dart', b.x + side * 70, b.y + 20, p === 3 ? null : { diving: true });
    } else if (ring) {
      const n = 9 + p;
      b.spin += 0.3;
      for (let i = 0; i < n; i++) addShot(s, b.x, b.y, b.spin + (i / n) * Math.PI * 2, 165);
    } else {
      const half = p === 0 ? 1 : p < 4 ? 1.5 : 2;
      for (let i = -half; i <= half; i++) shootAt(s, b.x, b.y + 40, 215 + p * 10, i * 0.24);
    }
    emit(s, 'bossShot', b.x, b.y);
  }
  if (b.y < s.top + 80) return; // still arriving: a ship up here gets time to move
  for (const ship of s.ships) {
    if (Math.hypot(ship.x - b.x, ship.y - b.y) < b.r + SHIP_R) hurtShip(s, ship);
  }
}

function hurtBoss(s, damage) {
  const b = s.boss;
  b.hp -= damage;
  b.hurt = 0.08;
  if (b.hp > 0) return;
  emit(s, 'bossPop', b.x, b.y, -1, 4);
  s.boss = null;
  for (const f of s.foes) { f.dead = true; emit(s, 'pop', f.x, f.y, -1, 1, f.kind, f.look); }
  compact(s.foes);
  s.shots.length = 0;
  // friends come back with every heart for the next planet
  for (const ship of s.ships) {
    if (ship.down) emit(s, 'rescue', ship.x, ship.y, ship.id);
    ship.down = false;
    ship.hearts = MAX_HEARTS;
    ship.safe = 3;
  }
  for (let i = 0; i < 12; i++) addPickup(s, 'star', b.x + between(s, -110, 110), b.y + between(s, -50, 50));
  setPhase(s, 'clear');
}

function moveShots(s, dt) {
  for (const b of s.shots) {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.x < -20 || b.x > s.w + 20 || b.y < -20 || b.y > s.h + 20) { b.dead = true; continue; }
    for (const ship of s.ships) {
      if (Math.hypot(ship.x - b.x, ship.y - b.y) < SHIP_R + 8 && hurtShip(s, ship)) { b.dead = true; break; }
    }
  }
  compact(s.shots);
}

/** Take a heart off a ship. Returns false if it can't be hurt right now. */
export function hurtShip(s, ship) {
  if (ship.down || ship.safe > 0 || s.phase === 'clear') return false;
  ship.hearts -= 1;
  ship.safe = 2;
  if (ship.hearts > 0) emit(s, 'hurt', ship.x, ship.y, ship.id);
  else {
    ship.down = true;
    ship.power = 1;
    emit(s, 'down', ship.x, ship.y, ship.id, 2);
  }
  return true;
}

// ---- bombs: one charge, straight up, and everything in a big circle pops ----

function launch(s, ship) {
  ship.bomb = false;
  s.bombs.push({ id: s.nextId++, x: ship.x, y: ship.y - 40, who: ship.id, left: BOMB_RANGE, dead: false });
  emit(s, 'bomb', ship.x, ship.y - 40, ship.id);
}

function moveBombs(s, dt) {
  for (const b of s.bombs) {
    b.y -= BOMB_SPEED * dt;
    b.left -= BOMB_SPEED * dt;
    const hit = b.left <= 0 || b.y < s.top + 50
      || (s.boss && Math.hypot(b.x - s.boss.x, b.y - s.boss.y) < s.boss.r + 16)
      || s.foes.some((f) => Math.hypot(b.x - f.x, b.y - f.y) < f.r + 16);
    if (!hit) continue;
    b.dead = true;
    s.booms.push({ id: b.id, x: b.x, y: b.y, who: b.who, t: 0, boss: false, dead: false });
    emit(s, 'boom', b.x, b.y, b.who, BOMB_R / 100);
  }
  compact(s.bombs);
}

// The blast spreads outward, so things go off one after another, near ones first.
function moveBooms(s, dt) {
  for (const b of s.booms) {
    b.t += dt;
    const reach = BOMB_R * Math.sqrt(Math.min(1, b.t / BOOM_SECONDS));
    const inside = (o, r) => Math.hypot(o.x - b.x, o.y - b.y) < reach + r;
    const count = s.foes.length;
    for (let i = 0; i < count; i++) if (!s.foes[i].dead && inside(s.foes[i], s.foes[i].r * 0.5)) hurtFoe(s, s.foes[i], 9, b.who);
    compact(s.foes);
    for (const shot of s.shots) if (inside(shot, 0)) shot.dead = true;
    if (s.boss && !b.boss && inside(s.boss, s.boss.r)) { b.boss = true; hurtBoss(s, 26); }
    if (b.t >= BOOM_SECONDS) b.dead = true;
  }
  compact(s.booms);
}

// ---- helping each other ----

function rescue(s) {
  for (const lost of s.ships) {
    if (!lost.down) continue;
    for (const friend of s.ships) {
      if (friend.down || Math.hypot(friend.x - lost.x, friend.y - lost.y) > GRAB_R + 24) continue;
      lost.down = false;
      lost.hearts = RESCUE_HEARTS;
      lost.safe = 2.5;
      friend.rescues += 1;
      emit(s, 'rescue', lost.x, lost.y, lost.id);
      break;
    }
  }
}

export const trioReady = (s) => s.trio >= STARS_FOR_TRIO;

function tryTrioBlast(s) {
  if (!trioReady(s) || (s.phase !== 'wave' && s.phase !== 'boss')) return;
  const [a, b, c] = s.ships;
  if (a.down || b.down || c.down) return;
  const apart = Math.max(Math.hypot(a.x - b.x, a.y - b.y), Math.hypot(b.x - c.x, b.y - c.y), Math.hypot(a.x - c.x, a.y - c.y));
  if (apart > TRIO_REACH) return;
  s.trio = 0;
  s.blast = 1.4;
  s.shots.length = 0;
  for (const ship of s.ships) ship.safe = Math.max(ship.safe, 2.4);
  emit(s, 'trio', (a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, -1, 4);
  const foes = s.foes.length; // not the pebbles this blast knocks loose
  for (let i = 0; i < foes; i++) hurtFoe(s, s.foes[i], 9, -1);
  compact(s.foes);
  if (s.boss) hurtBoss(s, 45);
}

// ---- things to grab ----

function addPickup(s, kind, x, y) {
  s.pickups.push({ id: s.nextId++, kind, x: clamp(x, 30, s.w - 30), y, t: 0, dead: false });
}

function movePickups(s, dt) {
  // one bomb each, so a full ship leaves it for a friend; people come before the computer
  const wanted = s.ships.some((o) => o.human && !o.down && !o.bomb);
  const canCarry = (o) => !o.bomb && (o.human || !wanted);
  for (const p of s.pickups) {
    p.t += dt;
    p.y += (p.kind === 'star' ? 105 : 85) * fall(s) * dt;
    if (p.y > s.h + 40) { p.dead = true; continue; }
    const ship = nearestShip(s, p.x, p.y, p.kind === 'bomb' ? canCarry : null);
    if (!ship) continue;
    const dx = ship.x - p.x;
    const dy = ship.y - p.y;
    const d = Math.hypot(dx, dy);
    if (d < GRAB_R) { p.dead = true; collect(s, ship, p); continue; }
    if (d < 125) { p.x += (dx / d) * 330 * dt; p.y += (dy / d) * 330 * dt; }
  }
  compact(s.pickups);
}

function collect(s, ship, p) {
  if (p.kind === 'star') {
    ship.stars += 1;
    if (s.trio < STARS_FOR_TRIO) {
      s.trio += 1;
      if (trioReady(s)) emit(s, 'trioReady');
    }
  } else if (p.kind === 'bomb') ship.bomb = true;
  else if (p.kind === 'heart') ship.hearts = Math.min(MAX_HEARTS, ship.hearts + 1);
  else ship.power = Math.min(3, ship.power + 1);
  emit(s, p.kind === 'bomb' ? 'gotBomb' : p.kind, p.x, p.y, ship.id);
}
