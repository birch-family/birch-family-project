// The maps: turns the places in floor1.js, floor2.js and floor3.js into floor plans, and works out fog of war, routes,
// what may be waiting in a street, where a boss who walks about has got to, and the real-world clocks.
// Pure: no DOM. Shared by the 24/7 World Host and every player's Dungeon Map view.

import * as floorOne from './floor1.js';
import * as floorTwo from './floor2.js';
import * as floorThree from './floor3.js';

export const FLOOR_ONE_COLLAPSE_DAYS = 6;
export const FLOOR_DAYS = 6; // each floor after the first closes this long after the one above it
export const LAST_FLOOR = 3; // the deepest floor there is to play so far (see FLOORS.md)
export const DAY_MS = 24 * 3600 * 1000;
export const ONLINE_WINDOW_MS = 150 * 1000; // considered online if heartbeated within 2.5 min (pairs with 60s visible-tab heartbeat)
export const SAFEROOM_HP_INTERVAL_MS = 15 * 60 * 1000; // +1 health slot every 15 real min in a saferoom
export const SAFEROOM_MANA_INTERVAL_MS = 10 * 60 * 1000; // +1 mana every 10 real min in a saferoom

// ---------------------------------------------------------------- the floor plan

/** One square of the floor's grid, in map units. Places leave a margin around themselves for the walls. */
export const CELL = { w: 132, h: 112 };
const GAP = { x: 16, y: 17 };

function boxOf(room, [col, row, wide = 1, tall = 1]) {
  if (room.kind === 'street') {
    const [w, h] = room.run === 'h' ? [120, 50] : [98, 62];
    return { x: (col + 0.5) * CELL.w - w / 2, y: (row + 0.5) * CELL.h - h / 2, w, h };
  }
  return { x: col * CELL.w + GAP.x, y: row * CELL.h + GAP.y, w: wide * CELL.w - GAP.x * 2, h: tall * CELL.h - GAP.y * 2 };
}

const exitsOf = new Map();
for (const [a, b] of [...floorOne.LINKS, ...floorTwo.LINKS, ...floorThree.LINKS]) for (const [from, to] of [[a, b], [b, a]]) exitsOf.set(from, [...(exitsOf.get(from) || []), to]);

/** How well things in dangerous places hit: +1 for each step up in danger, each floor down, and for a boss. */
const withAim = (m, tier, floor = 1) => { const aim = tier - 1 + (floor - 1) + (m.boss ? 1 : 0); return aim > 0 ? { ...m, aim } : m; };

function toRoom(place, hood, floor) {
  const at = hood ? [place.at[0] + hood.at[0], place.at[1] + hood.at[1], place.at[2] || 1, place.at[3] || 1] : [...place.at, 1, 1];
  const box = boxOf(place, at);
  return { ...place, floor, mobs: place.mobs.map((m) => withAim(m, hood?.tier || place.tier, floor)), at, box, x: box.x + box.w / 2, y: box.y + box.h / 2, exits: exitsOf.get(place.id) || [], hood: hood?.id || null, ...(place.theme || hood?.theme ? { theme: place.theme || hood.theme } : {}) };
}

const roomsOf = (data, floor) => [...data.HOODS.flatMap((h) => h.places.map((p) => toRoom(p, h, floor))), ...data.STREETS.map((s) => toRoom(s, null, floor))];
/** Each floor there is: its name, the place you arrive in, its neighborhoods and its places. */
export const FLOORS = {
  1: { n: 1, name: 'Floor One', start: 'staircase', rest: 'tutorial-guild', hoods: floorOne.HOODS, wanderers: floorOne.WANDERERS, rooms: roomsOf(floorOne, 1) },
  2: { n: 2, name: 'Floor Two', start: 'arrivals-hall', rest: 'information-desk', hoods: floorTwo.HOODS, wanderers: floorTwo.WANDERERS, rooms: roomsOf(floorTwo, 2) },
  3: { n: 3, name: 'Floor Three', start: 'sky-door', rest: 'registry-hall', hoods: floorThree.HOODS, wanderers: floorThree.WANDERERS, night: floorThree.NIGHT_WANDERERS, rooms: roomsOf(floorThree, 3) },
};
/** Every place on every floor. x and y are its middle, in map units, on its own floor's plan. */
export const WORLD_ROOMS = Object.values(FLOORS).flatMap((f) => f.rooms);
export const ROOM_BY_ID = new Map(WORLD_ROOMS.map((r) => [r.id, r]));
export const HOOD_BY_ID = new Map(Object.values(FLOORS).flatMap((f) => f.hoods).map((h) => [h.id, h]));
/** The floor a place is on. */
export const floorOf = (roomId) => ROOM_BY_ID.get(roomId)?.floor || 1;
export const FLOOR_SIZE = { w: 20 * CELL.w, h: 14 * CELL.h };

/** The ground a neighborhood covers on the map. */
export const hoodBox = (h) => ({ x: h.at[0] * CELL.w, y: h.at[1] * CELL.h, w: 6 * CELL.w, h: 4 * CELL.h });

/** The way between two places, as points from the middle of one wall to the other's: straight if they line up, else one corner. */
function corridor(a, b, first = 'h') {
  const A = a.box; const B = b.box;
  const shared = (p, q, size) => { // the first grid line both of them sit on
    for (let i = 0; i < p[size === 'w' ? 2 : 3]; i += 1) { const v = p[size === 'w' ? 0 : 1] + i; if (v >= q[size === 'w' ? 0 : 1] && v < q[size === 'w' ? 0 : 1] + q[size === 'w' ? 2 : 3]) return v; }
    return null;
  };
  const col = shared(a.at, b.at, 'w');
  if (col !== null) { const x = (col + 0.5) * CELL.w; return A.y < B.y ? [[x, A.y + A.h], [x, B.y]] : [[x, A.y], [x, B.y + B.h]]; }
  const row = shared(a.at, b.at, 'h');
  if (row !== null) { const y = (row + 0.5) * CELL.h; return A.x < B.x ? [[A.x + A.w, y], [B.x, y]] : [[A.x, y], [B.x + B.w, y]]; }
  if (first === 'v') { const y = b.y; const x = a.x; return [[x, B.y > A.y ? A.y + A.h : A.y], [x, y], [B.x > A.x ? B.x : B.x + B.w, y]]; }
  const x = b.x; const y = a.y;
  return [[B.x > A.x ? A.x + A.w : A.x, y], [x, y], [x, B.y > A.y ? B.y : B.y + B.h]];
}
const corridorsOf = (data) => data.LINKS.map(([a, b, first]) => ({ a, b, points: corridor(ROOM_BY_ID.get(a), ROOM_BY_ID.get(b), first) }));
FLOORS[1].corridors = corridorsOf(floorOne);
FLOORS[2].corridors = corridorsOf(floorTwo);
FLOORS[3].corridors = corridorsOf(floorThree);
export const CORRIDORS = Object.values(FLOORS).flatMap((f) => f.corridors);
const corridorKey = (a, b) => (a < b ? `${a} ${b}` : `${b} ${a}`);
const CORRIDOR_BY_ENDS = new Map(CORRIDORS.map((c) => [corridorKey(c.a, c.b), c]));

/** The points a crawler walks through along a path of place ids. */
export function walkLine(ids) {
  const out = [];
  ids.forEach((id, i) => {
    const r = ROOM_BY_ID.get(id);
    if (!r) return;
    const c = i ? CORRIDOR_BY_ENDS.get(corridorKey(ids[i - 1], id)) : null;
    if (c) out.push(...(c.b === id ? c.points : [...c.points].reverse()));
    out.push([r.x, r.y]);
  });
  return out;
}

export const getRoom = (id) => ROOM_BY_ID.get(id) || null;
export const hoodOf = (room) => HOOD_BY_ID.get(room?.hood) || null;

/** A place's name in lines short enough to fit its box on the map. */
export function mapLabel(room) {
  const wide = Math.max(12, Math.floor(room.box.w / 7.2));
  const lines = [];
  for (const word of room.title.replace(/^The /, '').split(' ')) {
    const last = lines.at(-1);
    if (last && `${last} ${word}`.length <= wide) lines[lines.length - 1] = `${last} ${word}`; else lines.push(word);
  }
  return lines;
}

/** The place under a point on the map, or the nearest one within `slack` of it: fingers are bigger than doors. */
export function placeAt(x, y, ids, slack = 0) {
  let best = null; let near = Infinity;
  for (const id of ids) {
    const r = ROOM_BY_ID.get(id);
    if (!r) continue;
    const out = Math.hypot(Math.max(r.box.x - x, 0, x - r.box.x - r.box.w), Math.max(r.box.y - y, 0, y - r.box.y - r.box.h));
    if (out <= slack && out < near) { near = out; best = id; }
  }
  return best;
}

/** A way down to the next floor. Being at any of them when the floor collapses is what counts. */
export const isStairwell = (id) => ROOM_BY_ID.get(id)?.kind === 'stairwell';

export function adjacentRooms(roomId) {
  const r = getRoom(roomId);
  if (!r) return [];
  return (r.exits || []).map((id) => getRoom(id)).filter(Boolean);
}

/** Compass direction label from `fromRoom` to `toRoom` on the floor plan. */
export function directionLabel(fromRoom, toRoom) {
  if (!fromRoom || !toRoom) return '';
  const dx = (toRoom.x || 0) - (fromRoom.x || 0);
  const dy = (toRoom.y || 0) - (fromRoom.y || 0);
  if (Math.abs(dx) < 20 && Math.abs(dy) < 20) return '';
  const ang = Math.atan2(dy, dx) * (180 / Math.PI); // 0 = East, 90 = South, -90 = North
  if (ang >= -22.5 && ang < 22.5) return 'East';
  if (ang >= 22.5 && ang < 67.5) return 'Southeast';
  if (ang >= 67.5 && ang < 112.5) return 'South';
  if (ang >= 112.5 && ang < 157.5) return 'Southwest';
  if (ang >= 157.5 || ang < -157.5) return 'West';
  if (ang >= -157.5 && ang < -112.5) return 'Northwest';
  if (ang >= -112.5 && ang < -67.5) return 'North';
  return 'Northeast';
}

/**
 * The cheapest way from one place to another, as the ids after `fromId`; null if there isn't one.
 * `through(id)` says whether a place may be walked through on the way (the last one needn't pass), and
 * `cost(id)` how much to avoid it.
 */
export function findRoute(fromId, toId, { through = () => true, cost = () => 1 } = {}) {
  if (!ROOM_BY_ID.has(fromId) || !ROOM_BY_ID.has(toId) || fromId === toId) return null;
  const best = new Map([[fromId, 0]]); const from = new Map(); const open = [fromId];
  while (open.length) {
    open.sort((x, y) => best.get(x) - best.get(y));
    const cur = open.shift();
    if (cur === toId) { const path = []; for (let id = toId; id !== fromId; id = from.get(id)) path.unshift(id); return path; }
    if (cur !== fromId && !through(cur)) continue;
    for (const next of ROOM_BY_ID.get(cur).exits) {
      const d = best.get(cur) + (next === toId ? 1 : cost(next));
      if (d >= (best.get(next) ?? Infinity)) continue;
      best.set(next, d); from.set(next, cur);
      if (!open.includes(next)) open.push(next);
    }
  }
  return null;
}

/** Shortest-path next hop from `fromId` toward `toId` (or null if same/unreachable). */
export const shortestNextStep = (fromId, toId) => getRoom(findRoute(fromId, toId)?.[0]);

/** The closest place to `fromId` that passes `test`, not counting where you're standing. */
export function nearestWhere(fromId, test, through = () => true) {
  const seen = new Set([fromId]); const queue = [fromId];
  while (queue.length) {
    const cur = queue.shift();
    if (cur !== fromId && test(cur)) return cur;
    if (cur !== fromId && !through(cur)) continue;
    for (const ex of ROOM_BY_ID.get(cur)?.exits || []) if (!seen.has(ex)) { seen.add(ex); queue.push(ex); }
  }
  return null;
}

/** The bosses of one floor that a crawler has beaten. Ones who walk about count for the floor they walk on. */
const bossFloor = (id) => WORLD_ROOMS.find((r) => r.mobs.some((m) => m.boss && m.id === id))?.floor || ROAMERS.find((r) => r.mob.id === id)?.floor || 0;
export const bossesBeaten = (crawler, floor) => (crawler?.bossLog || []).filter((id) => bossFloor(id) === floor).length;
/** How many more of this floor's bosses a crawler has to beat before the way into here opens for them. */
export const tollDue = (crawler, roomId) => { const r = ROOM_BY_ID.get(roomId); return r?.toll ? Math.max(0, r.toll - bossesBeaten(crawler, r.floor)) : 0; };

const alive = (world, id) => (world?.rooms?.[id]?.mobs || []).filter((m) => !m.down);

/**
 * How a crawler would walk to a place they know about: along ways they (or their party, or a map they've
 * found) know, around anything alive where there's a choice, and never through a boss's locked room or
 * a barrier that won't lift for them.
 * Returns the ids after where they stand, or null if they don't know a way.
 */
export function planRoute(world, playerId, toId, fog = effectiveFog(world, playerId)) {
  const me = world?.crawlers?.[playerId];
  if (!me) return null;
  const known = (id) => fog.discovered.has(id) || fog.charted.has(id);
  if (!known(toId) && !fog.peekable.has(toId)) return null;
  if (tollDue(me, toId)) return null;
  return findRoute(me.roomId, toId, { through: (id) => known(id) && !ROOM_BY_ID.get(id).sealed && !tollDue(me, id), cost: (id) => (ROOM_BY_ID.get(id).boss ? 100 : 1) + (alive(world, id).length ? 8 : 0) });
}

// ---------------------------------------------------------------- what's waiting in the street

export const STREET_QUIET_MS = 30 * 60 * 1000; // after something happens in a street, it stays quiet this long
const hashOf = (s) => { let n = 2166136261; for (const c of String(s)) n = Math.imul(n ^ c.charCodeAt(0), 16777619); n ^= n >>> 15; n = Math.imul(n, 2246822507); return (n ^ (n >>> 13)) >>> 0; };

/**
 * What a crawler runs into as they step into a street: nothing, something that wants a fight, or a bit of
 * dropped gold. Worked out from the world itself rather than rolled, so the player's screen can show the
 * walk at once and always agree with the host about where it stopped.
 */
export function roadEvent(world, crawler, roomId, now = Date.now()) {
  const street = ROOM_BY_ID.get(roomId);
  const rt = world?.rooms?.[roomId];
  if (street?.kind !== 'street' || (Number(rt?.quietUntil) || 0) > now || alive(world, roomId).length) return null;
  const seed = `${world.id}|${crawler.id}|${roomId}|${crawler.trips || 0}`;
  const roll = 1 + (hashOf(seed) % 20); const dark = !!FLOORS[street.floor].night && skyAt(now).night; const late = lastDay(world, street.floor, now);
  if (roll <= (dark ? 9 : 4) + (late ? 3 : 0)) { const pool = dark ? FLOORS[street.floor].night : FLOORS[street.floor].wanderers[street.tier]; return { kind: 'ambush', mob: withAim(pool[hashOf(`${seed}|who`) % pool.length], street.tier, street.floor) }; }
  if (roll >= 19) return { kind: 'find', gold: (street.tier * street.floor + (hashOf(`${seed}|gold`) % 4)) * (dark ? 3 : 1) * (late ? 2 : 1) };
  return null;
}

/** The last real day before a floor closes: everything's on the move, and people drop things. */
export const lastDay = (world, floor, now = Date.now()) => { const left = floorClosesAt(world, floor) - now; return left > 0 && left < DAY_MS; };

// ---------------------------------------------------------------- day and night, on a floor with a sky

const DAY_LIGHT_MS = 80 * 60 * 1000; const DARK_MS = 40 * 60 * 1000;
export const hasSky = (floor) => !!FLOORS[floor]?.night;
/** Is it day or night, and when does that change? In real time, and the same on every device. */
export function skyAt(now = Date.now()) {
  const into = now % (DAY_LIGHT_MS + DARK_MS); const night = into >= DAY_LIGHT_MS;
  return { night, changesAt: now - into + (night ? DAY_LIGHT_MS + DARK_MS : DAY_LIGHT_MS) };
}

// ---------------------------------------------------------------- bosses who walk about

export const ROAM_MS = floorTwo.ROAM_MS;
export const ROAMERS = [[2, floorTwo], [3, floorThree]].flatMap(([floor, data]) => data.ROAMERS.map((r) => ({ ...r, floor, mob: withAim(r.mob, 3, floor) })));
/** The stop a walking boss is due at. Worked out from the clock, so every device agrees without being told. */
export const roamerStop = (roamer, world, now = Date.now()) => roamer.route[(Math.floor(now / ROAM_MS) + hashOf(world?.id || '')) % roamer.route.length];
/** Where a walking boss really is, which is behind time if somebody's fighting him. */
export const roamerRoom = (roamer, world) => roamer.route.find((id) => (world?.rooms?.[id]?.mobs || []).some((m) => m.id === roamer.mob.id)) || null;

// ---------------------------------------------------------------- the clocks

/** Where each floor's closing time is kept in the save. */
export const CLOCKS = { 1: 'collapseAt', 2: 'floorTwoClosesAt', 3: 'floorThreeClosesAt' };
/**
 * When a floor closes. Set when the world is made, and each floor follows the one above it. Only one thing
 * ever moves it: every crawler in the world being at the stairs (see gather in descent.js).
 */
export function floorClosesAt(world, floor = 1) {
  if (floor <= 1) return Number(world?.collapseAt) || 0;
  return Number(world?.[CLOCKS[floor]]) || floorClosesAt(world, floor - 1) + FLOOR_DAYS * DAY_MS;
}
/** The highest floor that hasn't closed yet. */
export function openFloor(world, now = Date.now()) {
  let f = 1; while (f < LAST_FLOOR && now >= floorClosesAt(world, f)) f += 1;
  return f;
}

/** True when a crawler's last heartbeat is within ONLINE_WINDOW_MS. */
export function isCrawlerOnline(crawler, now = Date.now()) {
  return !!crawler && Number.isFinite(crawler.lastSeen) && (now - crawler.lastSeen) <= ONLINE_WINDOW_MS;
}

/**
 * What a crawler knows of the floor:
 *  - `discovered`: Map<roomId, { by, byName, shared }>. Places they've been, plus everywhere anyone in
 *    their party has been.
 *  - `charted`: Set of places known only from a neighborhood map they or their party found: name and
 *    all, but nobody has set foot there.
 *  - `peekable`: Set of places they can only see the door of, next to somewhere they've been.
 */
export function effectiveFog(world, playerId) {
  const me = world?.crawlers?.[playerId];
  const discovered = new Map(); const charted = new Set(); const peekable = new Set();
  if (!me) return { discovered, charted, peekable };
  const party = me.partyId ? world.parties?.[me.partyId] : null;
  const team = [me, ...(Array.isArray(party?.members) ? party.members : []).filter((id) => id !== playerId).map((id) => world.crawlers?.[id]).filter(Boolean)];
  for (const c of team) {
    for (const rid of c.discovered || []) if (ROOM_BY_ID.has(rid) && !discovered.has(rid)) discovered.set(rid, { by: c === me ? playerId : c.id, byName: c.name, shared: c !== me });
  }
  for (const c of team) for (const hid of c.charted || []) for (const p of HOOD_BY_ID.get(hid)?.places || []) if (!discovered.has(p.id)) charted.add(p.id);
  for (const rid of discovered.keys()) {
    for (const ex of ROOM_BY_ID.get(rid).exits) if (!discovered.has(ex) && !charted.has(ex)) peekable.add(ex);
  }
  return { discovered, charted, peekable };
}

/** Format real-world countdown until Floor Collapse (never altered by in-game actions). */
export function formatCollapseCountdown(collapseAt, now = Date.now()) {
  const rem = Math.max(0, Number(collapseAt) - now);
  if (rem <= 0) return { collapsed: true, remainingMs: 0, text: 'FLOOR COLLAPSED', short: '0d 0h' };
  const totalSec = Math.floor(rem / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const text = days > 0 ? `${days}d ${hours}h ${mins}m` : hours > 0 ? `${hours}h ${mins}m ${secs}s` : `${mins}m ${secs}s`;
  return { collapsed: false, remainingMs: rem, days, hours, mins, text, short: `${days}d ${hours}h` };
}
