// The floors themselves (floor1.js, floor2.js, map.js): every place is reachable, drawn clear of the others, and safe to save.
import test from 'node:test';
import assert from 'node:assert/strict';

import * as one from '../src/world/floor1.js';
import * as two from '../src/world/floor2.js';
import * as three from '../src/world/floor3.js';
import { FLOORS, LAST_FLOOR, ROAMERS, WORLD_ROOMS, ROOM_BY_ID, FLOOR_SIZE, hoodBox, hoodOf, getRoom, findRoute, mapLabel, placeAt, isStairwell, walkLine, directionLabel } from '../src/world/map.js';
import { WORLD_BASE_ITEMS } from '../src/world/state.js';
import { slotFor } from '../src/kit/kit.js';
import { themeOf } from '../src/arena/plan.js';

const DATA = { 1: one, 2: two, 3: three };
const floors = Object.values(FLOORS);
const segments = (pts) => pts.slice(1).map((q, i) => [pts[i], q]);
const span = ([a, b]) => ({ x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]) });
const unique = (list) => assert.deepEqual(list.filter((x, i) => list.indexOf(x) !== i), []);

for (const F of floors) test(`${F.name} is nine neighborhoods, each with a safe room, a boss and something that maps it`, () => {
  assert.equal(F.hoods.length, 9);
  assert.ok(F.rooms.length >= 80, `${F.rooms.length} places`);
  assert.ok(F.rooms.every((r) => r.floor === F.n));
  assert.deepEqual(getRoom(F.start).mobs, [], 'nobody arrives in a fight');
  assert.ok(getRoom(F.rest).saferoom && F.rooms.includes(getRoom(F.rest)), 'somewhere to be carried back to');
  assert.equal(F.rooms.filter((r) => r.boss === 'floor').length, 1, 'one floor boss');
  for (const h of F.hoods) {
    const rooms = F.rooms.filter((r) => r.hood === h.id);
    assert.ok(rooms.some((r) => r.saferoom), `${h.name} has somewhere to rest`);
    assert.ok(rooms.some((r) => r.mobs.some((m) => m.boss)), `${h.name} has a boss`);
    if (h.tier > 1) assert.ok(rooms.some((r) => r.pois.some((p) => p.charts && !p.check)), `${h.name} has a map to find, with no roll in the way`);
    assert.ok(h.tier >= 1 && h.tier <= 5 && h.blurb);
  }
  assert.ok(F.rooms.filter((r) => isStairwell(r.id)).length >= 3, 'more than one way down');
});

for (const F of floors) test(`${F.name}: every place can be walked to from the entrance, and every door works both ways`, () => {
  for (const r of F.rooms) {
    if (r.id !== F.start) assert.ok(findRoute(F.start, r.id), `${r.id} can be reached`);
    for (const ex of r.exits) assert.ok(getRoom(ex).exits.includes(r.id) && getRoom(ex).floor === F.n, `${r.id} and ${ex}`);
    unique(r.exits);
  }
  // A sealed boss room must not be the only way on.
  for (const r of F.rooms) if (!r.sealed && r.id !== F.start) assert.ok(findRoute(F.start, r.id, { through: (id) => !getRoom(id).sealed }), `${r.id} without passing a sealed room`);
});

for (const F of floors) test(`${F.name}: every way down is behind a neighborhood’s boss, and at least two whole neighborhoods from the start`, () => {
  const stairs = F.rooms.filter((r) => isStairwell(r.id)); const home = getRoom(F.start).hood;
  for (const s of stairs) {
    assert.notEqual(s.hood, home, `${s.id} isn’t where everybody starts`);
    if (s.toll >= 2) continue; // its own door counts bosses, which comes to the same thing
    assert.equal(findRoute(F.start, s.id, { through: (id) => !getRoom(id).boss }), null, `${s.id} is behind a boss`);
    // The fewest neighborhoods anybody can set foot in on the way there: the one they start in, one more, and the one with the stairs.
    let best = Infinity; const seen = new Map(); const queue = [[F.start, new Set([home])]];
    while (queue.length) {
      const [id, been] = queue.shift(); const key = `${id}|${[...been].sort()}`; if (seen.has(key)) continue; seen.set(key, 1);
      if (id === s.id) { best = Math.min(best, been.size); continue; }
      if (been.size >= 3) continue;
      for (const ex of getRoom(id).exits) { const h = getRoom(ex).hood; queue.push([ex, h ? new Set([...been, h]) : been]); }
    }
    const toll = Math.max(0, ...F.rooms.map((r) => r.toll || 0));
    // Streets skirt around neighborhoods, so a street may ask for bosses instead: two bosses is two neighborhoods.
    if (best < 3) assert.equal(findRoute(F.start, s.id, { through: (id) => !getRoom(id).toll }) === null && toll >= 2, true, `${s.id} is only ${best} neighborhoods in and nothing stops you`);
  }
});

test('ids are unique and safe to use as Firebase keys, and names are not shared', () => {
  unique(WORLD_ROOMS.map((r) => r.id));
  unique(floors.flatMap((F) => F.hoods.map((h) => h.id)));
  unique(WORLD_ROOMS.map((r) => r.title));
  unique(WORLD_ROOMS.flatMap((r) => r.pois.map((p) => p.id)));
  unique(WORLD_ROOMS.flatMap((r) => r.mobs.map((m) => m.id)));
  for (const id of [...floors.flatMap((F) => F.hoods.map((h) => h.id)), ...WORLD_ROOMS.flatMap((r) => [r.id, ...r.pois.map((p) => p.id), ...r.mobs.map((m) => m.id)])]) assert.match(id, /^[a-z0-9-]+$/);
});

for (const F of floors) test(`${F.name}: nothing on the map overlaps: rooms, hallways and names all have their own space`, () => {
  for (const r of F.rooms) {
    assert.ok(r.box.x >= 0 && r.box.y >= 0 && r.box.x + r.box.w <= FLOOR_SIZE.w && r.box.y + r.box.h <= FLOOR_SIZE.h, `${r.id} is on the map`);
    if (r.hood) { const b = hoodBox(hoodOf(r)); assert.ok(r.box.x >= b.x && r.box.x + r.box.w <= b.x + b.w && r.box.y >= b.y && r.box.y + r.box.h <= b.y + b.h, `${r.id} is inside its neighborhood`); }
    for (const o of F.rooms) if (r.id < o.id) assert.ok(r.box.x >= o.box.x + o.box.w || o.box.x >= r.box.x + r.box.w || r.box.y >= o.box.y + o.box.h || o.box.y >= r.box.y + r.box.h, `${r.id} and ${o.id} overlap`);
    const lines = mapLabel(r);
    assert.ok(lines.length <= 3, `${r.title} takes ${lines.length} lines`);
    for (const l of lines) assert.ok(l.length * 6.6 <= r.box.w + 4, `“${l}” is wider than ${r.id}`);
  }
  for (const c of F.corridors) {
    for (const s of segments(c.points)) {
      const a = span(s);
      assert.ok(a.x0 === a.x1 || a.y0 === a.y1, `${c.a} to ${c.b} runs straight`);
      for (const r of F.rooms) if (r.id !== c.a && r.id !== c.b) assert.ok(!(a.x1 > r.box.x && a.x0 < r.box.x + r.box.w && a.y1 > r.box.y && a.y0 < r.box.y + r.box.h), `the hallway ${c.a} to ${c.b} runs through ${r.id}`);
    }
  }
  F.corridors.forEach((c, i) => F.corridors.slice(i + 1).forEach((d) => {
    for (const s of segments(c.points)) for (const t of segments(d.points)) { const a = span(s); const b = span(t); assert.ok(!(a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1), `${c.a}–${c.b} crosses ${d.a}–${d.b}`); }
  }));
});

for (const F of floors) test(`${F.name}: a tap finds the place under it, or the nearest one within a finger’s width`, () => {
  const ids = F.rooms.map((r) => r.id);
  for (const r of F.rooms) {
    assert.equal(placeAt(r.x, r.y, ids), r.id);
    assert.equal(placeAt(r.box.x + 1, r.box.y + 1, ids), r.id, 'corners count');
    assert.equal(placeAt(r.box.x - 6, r.y, ids, 14), r.id, 'so does just missing');
  }
  const h = getRoom(F.n === 1 ? 'hallway' : F.start);
  assert.equal(placeAt(h.box.x - 6, h.y, ids), null);
  assert.equal(placeAt(h.x, h.y, ids.filter((id) => id !== h.id), 0), null, 'places you don’t know about can’t be hit');
});

test('the walk drawn on the map starts and ends where the crawler does', () => {
  const path = ['staircase', ...findRoute('staircase', 'penthouse')];
  const line = walkLine(path);
  const a = getRoom('staircase'); const b = getRoom('penthouse');
  assert.deepEqual(line[0], [a.x, a.y]);
  assert.deepEqual(line.at(-1), [b.x, b.y]);
  assert.equal(directionLabel(a, getRoom('hallway')), 'East');
});

test('every reward is a real item worn where it says, and every monster can fight', () => {
  const items = new Map(WORLD_BASE_ITEMS.map((i) => [i.id, i]));
  for (const it of WORLD_BASE_ITEMS) if (it.equippable && it.slot) assert.equal(slotFor(it), it.slot, `${it.name} is worn on ${it.slot}`);
  for (const r of WORLD_ROOMS) {
    for (const p of r.pois) {
      const id = p.reward?.itemId || p.rewardItemId || p.itemId;
      if (id) assert.ok(items.has(id), `${p.id} gives ${id}`);
      if (p.leadsTo) assert.ok(getRoom(p.leadsTo), `${p.id} leads to ${p.leadsTo}`);
    }
  }
  const everyone = [...WORLD_ROOMS.flatMap((r) => r.mobs), ...floors.flatMap((F) => Object.values(F.wanderers).flat()), ...ROAMERS.map((r) => r.mob)];
  for (const m of everyone) assert.ok(m.maxHp > 0 && m.xp > 0 && m.attackName && m.evade > 0 && m.damage, m.id);
  for (const F of floors) {
    for (const s of F.rooms.filter((r) => r.kind === 'street')) assert.ok(F.wanderers[s.tier]?.length, s.id);
    for (const [a, b] of DATA[F.n].LINKS) assert.ok(ROOM_BY_ID.has(a) && ROOM_BY_ID.has(b), `${a} and ${b}`);
  }
});

test('every neighborhood has its own scenery to fight in', () => {
  const themes = floors.flatMap((F) => F.hoods).filter((h) => h.tier > 1 || h.id === 'baggage-claim').map((h) => themeOf(WORLD_ROOMS.find((r) => r.hood === h.id && r.kind === 'danger' && !ROOM_BY_ID.get(r.id).boss)));
  unique(themes);
});

test('a boss who walks about steps through real doors, never into a safe room, and comes back to where he began', () => {
  for (const r of ROAMERS) {
    assert.ok(r.route.length >= 6 && r.mob.boss && r.mob.roams);
    r.route.forEach((id, i) => {
      const next = r.route[(i + 1) % r.route.length];
      assert.ok(getRoom(id).exits.includes(next), `${id} to ${next}`);
      assert.ok(!getRoom(id).saferoom && !getRoom(id).sealed, id);
    });
    unique(r.route);
  }
  assert.equal(LAST_FLOOR, Math.max(...floors.map((F) => F.n)));
});
