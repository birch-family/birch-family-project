// Getting around the big floor: whole routes in one go, what stops you, what you know, and old saves.
import test from 'node:test';
import assert from 'node:assert/strict';

import { FLOORS, WORLD_ROOMS, STREET_QUIET_MS, effectiveFog, findRoute, getRoom, planRoute, roadEvent } from '../src/world/map.js';
import { BOSS_RESPAWN_MS, applyWorldTimeTick, buildWorldCatalog, createWorld, fillRooms, lockedInBy, migrateWorld, reduceWorld, slimWorld } from '../src/world/state.js';
import { createOptimisticTracker } from '../src/world/optimistic.js';

const T0 = Date.UTC(2026, 9, 1);
const catalog = buildWorldCatalog();
const OLD_ROOMS = ['staircase', 'hallway', 'tutorial-guild', 'bookstore', 'food-stall', 'bounty-alcove', 'maintenance', 'saferoom-14', 'baboon-den', 'floor1-stairs'];
const ALL = WORLD_ROOMS.map((r) => r.id);
const act = (w, a, now = T0, rng) => reduceWorld(w, { playerId: 'p', ...a }, { catalog, now, rng });
function setup({ at = 'hallway', knows = ALL, calm = true, names = ['p'] } = {}) {
  let w = createWorld({ now: T0 });
  for (const id of names) w = reduceWorld(w, { type: 'world/register', playerId: id, name: `Crawler ${id}` }, { catalog, now: T0 }).world;
  Object.assign(w.crawlers.p, { roomId: at, discovered: [...knows], hudUnlocked: true });
  if (calm) { for (const r of Object.values(w.rooms)) for (const m of r.mobs) { m.down = true; m.hp = 0; m.respawnAt = T0 + 1e9; } for (const r of WORLD_ROOMS) if (r.kind === 'street') w.rooms[r.id].quietUntil = T0 + 1e9; }
  return w;
}
const stand = (w, roomId, mobId) => { const m = w.rooms[roomId].mobs.find((x) => !mobId || x.id === mobId); m.down = false; m.hp = m.maxHp; m.respawnAt = 0; return m; };

test('one tap walks the whole way across the floor', () => {
  const w = setup();
  const r = act(w, { type: 'world/move', roomId: 'cart-corral', reqId: 'r1' });
  assert.ok(r.ok, r.error);
  const me = r.world.crawlers.p;
  assert.equal(me.roomId, 'cart-corral');
  assert.equal(me.trip.id, 'r1');
  assert.equal(me.trip.path[0], 'hallway');
  assert.equal(me.trip.path.at(-1), 'cart-corral');
  assert.ok(me.trip.path.length > 2);
  me.trip.path.slice(1).forEach((id, i) => assert.ok(getRoom(me.trip.path[i]).exits.includes(id), 'every step is through a door'));
  assert.equal(me.trip.stop, undefined);
});

test('you can only walk where you know a way', () => {
  const w = setup({ knows: ['staircase', 'hallway'] });
  assert.ok(act(w, { type: 'world/move', roomId: 'bookstore' }).ok, 'the door next to you, even unexplored');
  const far = act(w, { type: 'world/move', roomId: 'penthouse' });
  assert.equal(far.ok, false);
  assert.match(far.error, /don’t know a way/);
  assert.equal(far.world.crawlers.p.roomId, 'hallway');
});

test('something alive in the way stops you there, and routes go round it when they can', () => {
  const w = setup({ at: 'staircase' });
  stand(w, 'hallway'); // the only way out of the entrance
  const r = act(w, { type: 'world/move', roomId: 'cart-corral' });
  const me = r.world.crawlers.p;
  assert.equal(me.roomId, 'hallway');
  assert.equal(me.trip.stop, 'blocked');
  assert.equal(me.trip.to, 'cart-corral');
  assert.match(me.feed.map((f) => f.text).join('\n'), /in the way/);

  const w2 = setup({ at: 'hallway' });
  const quick = planRoute(w2, 'p', 'saferoom-14');
  stand(w2, quick[0]);
  const round = planRoute(w2, 'p', 'saferoom-14');
  assert.ok(!round.includes(quick[0]), `${round} avoids ${quick[0]}`);
});

test('a route never goes through a sealed room or picks a boss when there is another way', () => {
  const w = setup(); w.crawlers.p.bossLog = ['night-butcher', 'the-shusher'];
  assert.equal(planRoute(w, 'p', 'arrivals-hall'), null, 'the stairs aren’t a hallway');
  for (const r of FLOORS[1].rooms) {
    if (r.id === 'hallway') continue;
    const path = planRoute(w, 'p', r.id);
    assert.ok(path, r.id);
    for (const id of path.slice(0, -1)) {
      assert.ok(!getRoom(id).sealed, `${r.id} by way of ${id}`);
      if (getRoom(id).boss) assert.equal(findRoute('hallway', r.id, { through: (x) => !getRoom(x).boss }), null, `${r.id} by way of the boss in ${id}`);
    }
  }
});

test('streets: the player’s screen and the host always agree on what steps out', () => {
  const seen = { ambush: 0, find: 0, none: 0 };
  for (let trips = 0; trips < 400; trips += 1) {
    const w = setup(); w.rooms['drip-alley'].quietUntil = 0; w.crawlers.p.trips = trips;
    const met = roadEvent(w, w.crawlers.p, 'drip-alley', T0);
    assert.deepEqual(roadEvent(JSON.parse(JSON.stringify(w)), w.crawlers.p, 'drip-alley', T0 + 900), met);
    seen[met?.kind || 'none'] += 1;
  }
  assert.ok(seen.ambush > 40 && seen.ambush < 130, `${seen.ambush} ambushes in 400 walks`);
  assert.ok(seen.find > 15 && seen.find < 70, `${seen.find} finds in 400 walks`);
});

test('an ambush stops the walk in the street, then leaves it quiet, and clears off by itself', () => {
  let w = setup({ at: 'maintenance' }); const next = getRoom('drip-alley').exits.find((x) => x !== 'maintenance');
  w.rooms['drip-alley'].quietUntil = 0;
  while (roadEvent(w, w.crawlers.p, 'drip-alley', T0)?.kind !== 'ambush') w.crawlers.p.trips = (w.crawlers.p.trips || 0) + 1;
  const r = act(w, { type: 'world/move', roomId: next });
  const me = r.world.crawlers.p;
  assert.equal(me.roomId, 'drip-alley');
  assert.equal(me.trip.stop, 'ambush');
  const mob = r.world.rooms['drip-alley'].mobs[0];
  assert.ok(mob && !mob.down && mob.hp > 0 && mob.id);
  assert.equal(roadEvent(r.world, me, 'drip-alley', T0 + 60e3), null);

  // It waits while someone is there, and goes once they've left and its time is up.
  const left = JSON.parse(JSON.stringify(r.world));
  const watched = applyWorldTimeTick(left, T0 + STREET_QUIET_MS + 1000);
  assert.equal((watched.world || left).rooms['drip-alley'].mobs.length, 1);
  left.crawlers.p.roomId = 'hallway';
  const gone = applyWorldTimeTick(left, T0 + STREET_QUIET_MS + 2000);
  assert.equal((gone.world || left).rooms['drip-alley'].mobs.length, 0);
});

test('the tap shows at once and the host’s answer doesn’t change it', () => {
  const w = setup(); const t = createOptimisticTracker();
  t.setServerWorld?.(w, catalog, T0);
  const move = { type: 'world/move', playerId: 'p', roomId: 'cart-corral', reqId: 'r9' };
  const guess = reduceWorld(w, move, { catalog, now: T0 }).world.crawlers.p;
  const host = reduceWorld(migrateWorld(w, { now: T0 }), move, { catalog, now: T0 + 700 }).world.crawlers.p;
  assert.deepEqual(guess.trip, host.trip);
  assert.equal(guess.roomId, host.roomId);
});

test('a neighborhood map shows every place in it, to the whole party', () => {
  let w = setup({ at: 'cart-corral', knows: ['hallway', 'cart-corral'], names: ['p', 'q'] });
  const party = act(w, { type: 'world/party-invite', toId: 'q', targetId: 'q' });
  w = party.ok ? party.world : w;
  const r = act(w, { type: 'world/search', roomId: 'cart-corral', poiId: 'store-directory' });
  assert.ok(r.ok, r.error);
  const me = r.world.crawlers.p;
  assert.deepEqual(me.charted, ['cold-aisle']);
  const fog = effectiveFog(r.world, 'p');
  for (const room of WORLD_ROOMS.filter((x) => x.hood === 'cold-aisle')) assert.ok(fog.discovered.has(room.id) || fog.charted.has(room.id), room.id);
  assert.ok(planRoute(r.world, 'p', 'night-freezer'), 'and somewhere on it can be walked to');

  const both = JSON.parse(JSON.stringify(r.world));
  both.parties = { t: { id: 't', members: ['p', 'q'], chat: [] } }; both.crawlers.p.partyId = 't'; both.crawlers.q.partyId = 't';
  assert.ok(effectiveFog(both, 'q').charted.has('night-freezer'));
});

test('the penthouse door locks until somebody wins', () => {
  const w = setup({ at: 'penthouse' });
  const out = getRoom('penthouse').exits[0];
  stand(w, 'penthouse');
  assert.match(lockedInBy(w, w.crawlers.p), /locked/);
  for (const type of ['world/move', 'world/flee']) { const r = act(w, { type, roomId: out }); assert.equal(r.ok, false); assert.match(r.error, /locked/); }
  w.rooms.penthouse.mobs.forEach((m) => { m.down = true; });
  assert.ok(act(w, { type: 'world/move', roomId: out }).ok);
});

test('a boss drops better loot and the neighborhood map, and stays down for hours', () => {
  const w = setup({ at: 'night-freezer', knows: ['hallway', 'night-freezer'] });
  const boss = stand(w, 'night-freezer'); boss.hp = 1;
  let r = { world: w };
  for (let i = 0; i < 30 && !r.world.rooms['night-freezer'].mobs.find((m) => m.id === boss.id).down; i += 1) {
    r.world.crawlers.p.combatActions = 2; r.world.crawlers.p.wounds = 0;
    r = act(r.world, { type: 'world/attack', mobId: boss.id, targetId: boss.id, attackName: r.world.crawlers.p.attacks?.[0]?.name }, T0, (sides) => sides);
    if (!r.ok) break;
    if (r.world.crawlers.p.pendingRoll) r = act(r.world, { type: 'world/roll-resolve' }, T0, (sides) => sides);
  }
  const dead = r.world.rooms['night-freezer'].mobs.find((m) => m.id === boss.id);
  assert.ok(dead.down, r.error || 'the boss went down');
  assert.equal(dead.respawnAt, T0 + BOSS_RESPAWN_MS);
  assert.ok(r.world.crawlers.p.loot.some((b) => b.tier === 'silver'));
  assert.ok(r.world.crawlers.p.charted.includes('cold-aisle'));
});

test('any stairwell gets you off the floor', () => {
  for (const id of ['fire-stairs', 'performers-ramp', 'trapdoor-stairs']) {
    const w = setup({ at: getRoom(id).exits[0] });
    w.crawlers.p.bossLog = ['night-butcher', 'the-shusher'];
    assert.equal(act(w, { type: 'world/move', roomId: id }).world.crawlers.p.survived, true, id);
  }
});

test('untouched rooms are left out of what the host sends, and put back exactly', () => {
  const w = createWorld({ now: T0 });
  const { world } = act(w, { type: 'world/register', name: 'Slim' });
  world.rooms.hallway.mobs[0].hp -= 2;
  const slim = JSON.parse(JSON.stringify(slimWorld(world)));
  assert.ok(Object.keys(slim.rooms).length < 5, `${Object.keys(slim.rooms)}`);
  assert.deepEqual(fillRooms(slim).rooms, world.rooms);
  assert.ok(JSON.stringify(slim).length < JSON.stringify(world).length / 2);
});

test('a save from the ten-room floor opens with everything in place', () => {
  let w = createWorld({ now: T0 });
  w = act(w, { type: 'world/register', name: 'Old Timer' }).world;
  const c = w.crawlers.p;
  Object.assign(c, { roomId: 'baboon-den', discovered: OLD_ROOMS.slice(), gold: 137, xp: 420, kills: 12, hudUnlocked: true, wounds: 3, hints: { bookstore: 'x' }, searchedPois: ['starter-locker'], look: { hair: 'auburn' } });
  c.inventory.push({ itemId: 'longsword', qty: 1, equipped: true });
  for (const k of ['charted', 'trips', 'trip']) delete c[k];
  w.rooms = Object.fromEntries(OLD_ROOMS.map((id) => [id, w.rooms[id]]));
  w.rooms['baboon-den'].mobs[0].hp = 4;
  w.rooms['baboon-den'].storyNotes = ['The chandelier is on the floor.'];
  const old = JSON.parse(JSON.stringify(w));

  const m = migrateWorld(old, { now: T0 + 1000 });
  const me = m.crawlers.p;
  for (const k of ['roomId', 'gold', 'xp', 'kills', 'wounds', 'inventory', 'discovered', 'searchedPois', 'hints', 'look', 'name']) assert.deepEqual(me[k], old.crawlers.p[k], k);
  assert.equal(m.collapseAt, old.collapseAt);
  assert.equal(m.rooms['baboon-den'].mobs[0].hp, 4);
  assert.deepEqual(m.rooms['baboon-den'].storyNotes, ['The chandelier is on the floor.']);
  assert.equal(Object.keys(m.rooms).length, WORLD_ROOMS.length);
  assert.deepEqual(migrateWorld(m, { now: T0 + 1000 }), m, 'loading it twice changes nothing more');
  // Every place they had is still there, and still joined up.
  for (const id of OLD_ROOMS) if (id !== me.roomId) assert.ok(planRoute(m, 'p', id), id);
  // Nothing the database would refuse.
  const walk = (v, at) => { assert.notEqual(v, undefined, at); if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { assert.doesNotMatch(k, /[.#$[\]/]/, `${at}.${k}`); walk(x, `${at}.${k}`); } };
  walk(slimWorld(act(m, { type: 'world/move', roomId: 'saferoom-14' }, T0 + 2000).world), 'world');
});
