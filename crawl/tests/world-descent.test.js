// Floor Two: getting there, what levels are for, being watched, and everything that comes of it.
import test from 'node:test';
import assert from 'node:assert/strict';

import { DAY_MS, FLOORS, LAST_FLOOR, ROAMERS, ROAM_MS, WORLD_ROOMS, floorClosesAt, getRoom, roamerRoom, roamerStop } from '../src/world/map.js';
import { WORLD_BASE_ITEMS, applyWorldTimeTick, buildWorldAiRequest, buildWorldCatalog, createWorld, fillRooms, markKey, migrateWorld, reduceWorld, sheetCrawlerFromWorld, slimWorld } from '../src/world/state.js';
import { FAN_MILESTONES, FAN_VOTE_MS, crowd, fameOf, fameRank, fanChoices, fanVote, hypeOf, newFame, perform, watchingNow } from '../src/world/fame.js';
import { FLOOR_TWO_POOLS } from '../src/world/items2.js';
import { ACHIEVEMENTS } from '../src/world/achievements.js';
import { SHOWS } from '../src/world/shows.js';
import { shopStock } from '../src/world/shop.js';
import { savedPoints, xpForLevel } from '../src/world/levels.js';

const T0 = Date.UTC(2026, 9, 1); const MIN = 60_000;
const catalog = buildWorldCatalog();
const items = new Map(WORLD_BASE_ITEMS.map((i) => [i.id, i]));
const act = (w, a, now = T0, rng = (sides) => Math.min(sides, 11)) => reduceWorld(w, { playerId: 'p', ...a, type: `world/${a.type}` }, { catalog, now, rng });
const good = (w, a, now, rng) => { const r = act(w, a, now, rng); assert.ok(r.ok, `${a.type}: ${r.error}`); return r.world; };
/** Firebase forgets empty lists and maps. */
const throughFirebase = (v) => JSON.parse(JSON.stringify(v), (k, x) => (x && typeof x === 'object' && !Object.keys(x).length ? undefined : x));
function start({ at = 'staircase', ids = ['p'], ...more } = {}) {
  let w = createWorld({ now: T0 });
  for (const id of ids) w = reduceWorld(w, { type: 'world/register', playerId: id, name: `Crawler ${id}`, stats: {} }, { catalog, now: T0 }).world;
  Object.assign(w.crawlers.p, { roomId: at, discovered: ['staircase', 'hallway', at], hudUnlocked: true, ...more });
  return w;
}
const downstairs = (more = {}) => { const w = good(start({ at: 'fire-stairs' }), { type: 'descend' }); Object.assign(w.crawlers.p, more); return w; };
const strong = (w) => { w.crawlers.p.attacks = [{ name: 'Big Hit', rank: 3, statMod: 40, damage: '1d4+400' }]; return w; };
const texts = (w) => w.crawlers.p.feed.map((f) => f.text).join('\n');

test('any stairwell on Floor One leads down: full health, a new start, and an audience', () => {
  for (const stairs of WORLD_ROOMS.filter((r) => r.stairs && r.floor !== 2)) {
    const r = act(start({ at: stairs.id, hp: 3, mana: 0, kills: 12, bossLog: ['the-landlord'] }), { type: 'descend' });
    if (stairs.floor === LAST_FLOOR) { assert.equal(r.ok, false, `${stairs.id} is shut`); continue; }
    const c = r.world.crawlers.p;
    assert.equal(c.roomId, 'arrivals-hall');
    assert.equal(c.hp, c.maxHp); assert.equal(c.mana, c.maxMana);
    assert.ok(c.discovered.includes('arrivals-hall') && c.discovered.includes(stairs.id), 'what they knew, they still know');
    assert.ok(c.fame.views > 0 && c.fame.followers < FAN_MILESTONES[0].at);
    assert.ok(c.arrival.clips.length && !c.arrival.fell);
  }
  const no = act(start({ at: 'hallway' }), { type: 'descend' });
  assert.equal(no.ok, false, 'only from the stairs');
});

test('a party stays a party across floors', () => {
  let w = start({ at: 'fire-stairs', ids: ['p', 'q'] });
  w = good(w, { type: 'party-create' });
  const pid = w.crawlers.p.partyId; w.parties[pid].members.push('q'); w.crawlers.q.partyId = pid;
  w = good(w, { type: 'descend' });
  assert.equal(w.crawlers.p.partyId, pid);
  assert.match(w.parties[pid].chat.at(-1).text, /Floor Two/);
});

test('when Floor One closes, the stairs let you down gently and the floor doesn’t', () => {
  const w = start({ at: 'hallway', ids: ['p', 'q'], gold: 101 }); Object.assign(w.crawlers.q, { roomId: 'fire-stairs', gold: 101 });
  const shut = w.collapseAt;
  assert.equal(applyWorldTimeTick(w, shut - 1000), false, 'not a second early');
  assert.equal(w.crawlers.p.roomId, 'hallway');
  assert.equal(applyWorldTimeTick(w, shut), true);
  const { p, q } = w.crawlers;
  assert.deepEqual([p.roomId, q.roomId], ['arrivals-hall', 'arrivals-hall']);
  assert.equal(p.gold, 51); assert.ok(p.hp <= Math.ceil(p.maxHp / 2)); assert.equal(p.fame.followers, 0); assert.ok(p.arrival.fell);
  assert.equal(q.gold, 101); assert.equal(q.hp, q.maxHp); assert.ok(q.fame.followers > 0);
  assert.equal(applyWorldTimeTick(w, shut + 1000), false, 'and only once');
  assert.equal(w.collapseAt, shut);
});

test('joining after Floor One has gone starts you on Floor Two, unharmed', () => {
  let w = createWorld({ now: T0 }); const later = w.collapseAt + DAY_MS;
  w = reduceWorld(w, { type: 'world/register', playerId: 'p', name: 'Late' }, { catalog, now: later }).world;
  const gold = w.crawlers.p.gold; applyWorldTimeTick(w, later + 1000);
  assert.equal(w.crawlers.p.roomId, 'arrivals-hall'); assert.equal(w.crawlers.p.gold, gold); assert.equal(w.crawlers.p.hp, w.crawlers.p.maxHp);
});

test('an old world gets its full six days of Floor Two, and keeps them', () => {
  const old = start(); delete old.floorTwoClosesAt; for (const r of FLOORS[2].rooms) delete old.rooms[r.id];
  const late = old.collapseAt + 3 * DAY_MS;
  const m = migrateWorld(throughFirebase(old), { now: late });
  assert.equal(floorClosesAt(m, 2), late + 6 * DAY_MS);
  assert.equal(floorClosesAt(migrateWorld(m, { now: late + DAY_MS }), 2), late + 6 * DAY_MS, 'loading it again doesn’t add time');
  assert.equal(m.collapseAt, old.collapseAt);
  assert.equal(Object.keys(m.rooms).length, WORLD_ROOMS.length);
  const early = migrateWorld(throughFirebase(old), { now: T0 });
  assert.equal(floorClosesAt(early, 2), old.collapseAt + 6 * DAY_MS);
});

test('if Floor One closed before there was a Floor Two, nobody is punished for it', () => {
  const old = start({ at: 'hallway', gold: 101 }); delete old.floorTwoClosesAt;
  const late = old.collapseAt + 3 * DAY_MS; const m = migrateWorld(throughFirebase(old), { now: late });
  applyWorldTimeTick(m, late + 1000); const c = m.crawlers.p;
  assert.equal(c.roomId, 'arrivals-hall'); assert.equal(c.gold, 101); assert.equal(c.hp, c.maxHp); assert.ok(c.fame.followers > 0 && !c.arrival.fell);
  const w = start({ at: 'hallway', gold: 101 }); const now = w.collapseAt + 1000;
  const fair = migrateWorld(throughFirebase(w), { now }); applyWorldTimeTick(fair, now);
  assert.ok(fair.crawlers.p.arrival.fell, 'a world that had a Floor Two to walk down to still drops them');
});

test('levels save three stat points each, and say so; nothing gets stronger before the Third Floor', () => {
  const w = strong(start({ at: 'hallway', xp: xpForLevel(2) - 1 }));
  w.rooms.hallway.mobs.forEach((m, i) => { m.down = i > 0; });
  const before = sheetCrawlerFromWorld(w, 'p', catalog);
  const n = good(w, { type: 'attack', attackIndex: 0 });
  const after = sheetCrawlerFromWorld(n, 'p', catalog);
  assert.equal(after.level, 2); assert.equal(after.savedPoints, 3);
  assert.deepEqual(after.stats.map((s) => s.mod), before.stats.map((s) => s.mod)); assert.equal(after.maxHp, before.maxHp);
  assert.match(texts(n), /Level 2! 3 stat points saved, 3 in all\. They unlock on the Third Floor/);
  assert.equal(savedPoints({ level: 7 }), 18); assert.equal(savedPoints({}), 0);
});

test('a Glow-Up Biscuit turns later levels into stats at once, and never loses points already saved', () => {
  let w = strong(start({ at: 'hallway', xp: xpForLevel(3), level: 3 }));
  w.crawlers.p.inventory.push({ itemId: 'glow-up-biscuit', qty: 2 });
  const stats = (x) => Object.fromEntries(sheetCrawlerFromWorld(x, 'p', catalog).stats.map((s) => [s.key, s]));
  const was = stats(w);
  w = good(w, { type: 'use-item', itemId: 'glow-up-biscuit' });
  assert.equal(savedPoints(w.crawlers.p), 6);
  assert.equal(act(w, { type: 'use-item', itemId: 'glow-up-biscuit' }).ok, false, 'one is enough');
  w.crawlers.p.xp = xpForLevel(9) - 1; w.crawlers.p.level = 3; w.rooms.hallway.mobs.forEach((m, i) => { m.down = i > 0; });
  w = good(w, { type: 'attack', attackIndex: 0 });
  const got = w.crawlers.p.level - 3; assert.equal(got, 6);
  assert.equal(savedPoints(w.crawlers.p), 6);
  const now = stats(w);
  for (const k of ['str', 'int', 'cha']) { assert.equal(now[k].enhanced, was[k].enhanced + got, k); assert.ok(now[k].mod >= was[k].mod, k); }
  for (const k of ['con', 'dex']) assert.equal(now[k].enhanced, was[k].enhanced, k);
});

test('nobody watches Floor One', () => {
  const w = strong(start({ at: 'hallway' }));
  w.rooms.hallway.mobs.forEach((m, i) => { m.down = i > 0; });
  const n = good(w, { type: 'attack', attackIndex: 0 });
  assert.equal(n.crawlers.p.fame, undefined); assert.ok(!n.crawlers.p.feed.some((f) => f.gains?.some((g) => g.k === 'fame')));
  assert.equal(act(w, { type: 'fan-open' }).ok, false);
});

test('Floor Two pays: gold off the monsters, views for the win, and more for a boss', () => {
  const w = strong(downstairs()); w.crawlers.p.roomId = 'carousel-one';
  const room = Object.keys(w.rooms).find((id) => getRoom(id).hood === 'baggage-claim' && w.rooms[id].mobs.some((m) => !m.boss)); w.crawlers.p.roomId = room;
  const gold = w.crawlers.p.gold; const before = { ...w.crawlers.p.fame };
  const n = good(w, { type: 'attack', attackIndex: 0 }); const hit = n.crawlers.p.feed.find((f) => f.gains?.some((g) => g.k === 'fame'));
  assert.ok(n.crawlers.p.gold > gold); assert.ok(n.crawlers.p.fame.views > before.views && n.crawlers.p.fame.followers > before.followers);
  assert.match(hit.gains.find((g) => g.k === 'fame').text, /views/); assert.ok(hit.gains.some((g) => g.k === 'gold'));
  assert.equal(n.crawlers.p.deeds.fists, 1);
});

test('the audience likes what it hasn’t seen: the same trick, and the same monster, are worth less each time', () => {
  const c = { fame: newFame() }; const worth = [];
  for (let i = 0; i < 6; i += 1) { const h = hypeOf(c, { style: 'blade', foe: `m${i}`, hpLeft: 0.9, tier: 2, cha: 0 }); worth.push(h.hype); perform(c, { ...h, style: 'blade', foe: `m${i}` }, T0 + i * MIN); }
  assert.ok(worth[0] > worth[1] && worth[2] > worth[3] && worth[4] > worth[5] === false || worth[5] <= worth[2], worth.join());
  const fresh = hypeOf(c, { style: 'magic', foe: 'm9', hpLeft: 0.9, tier: 2, cha: 0 }).hype; const again = hypeOf(c, { style: 'magic', foe: 'm0', hpLeft: 0.9, tier: 2, cha: 0 }).hype;
  assert.ok(fresh > worth[5] * 4, `${fresh} against ${worth[5]}`); assert.ok(again < fresh / 2);
  assert.ok(hypeOf(c, { style: 'magic', foe: 'x', hpLeft: 0.1, tier: 2, cha: 0 }).hype > fresh, 'a close call is exciting');
  assert.ok(hypeOf(c, { style: 'magic', foe: 'x', hpLeft: 0.9, tier: 2, cha: 3 }).hype > fresh, 'charm helps');
  // Grinding one room all day gets you almost nowhere.
  const g = { fame: newFame() }; for (let i = 0; i < 200; i += 1) { const h = hypeOf(g, { style: 'blade', foe: 'rat', hpLeft: 0.9, tier: 1, cha: 0 }); perform(g, { ...h, style: 'blade', foe: 'rat' }, T0 + i * MIN); }
  assert.ok(g.fame.followers < 5000, `${g.fame.followers} followers for 200 rats`);
  assert.ok(g.fame.log.length <= 12 && g.fame.acts.length <= 6);
});

test('numbers for a crowd read well, and the crowd drifts off when nothing happens', () => {
  assert.deepEqual([0, 999, 9999, 12345, 100000, 1234567].map(crowd), ['0', '999', '9,999', '12.3K', '100K', '1.2M']);
  assert.equal(fameRank(0).name, 'Unknown'); assert.equal(fameRank(5000).name, 'Rising star'); assert.equal(fameRank(9e9).next, null);
  const c = { fame: newFame() }; perform(c, { hype: 8 }, T0);
  assert.ok(watchingNow(c.fame, T0) > watchingNow(c.fame, T0 + 30 * MIN) * 3);
});

test('a fan box: earned, voted on, campaigned for, and opened once in a safe room', () => {
  let w = strong(downstairs({ roomId: 'carousel-one' })); w.crawlers.p.fame.followers = 999;
  w.crawlers.p.roomId = Object.keys(w.rooms).find((id) => getRoom(id).hood === 'baggage-claim' && w.rooms[id].mobs.some((m) => !m.boss));
  w = good(w, { type: 'attack', attackIndex: 0 });
  const box = w.crawlers.p.fanBox; assert.ok(box, 'a thousand followers open one');
  assert.equal(new Set(box.options).size, 3); for (const id of box.options) assert.ok(items.has(id), id);
  const half = fanVote(box, T0 + FAN_VOTE_MS / 2); assert.equal(half.done, false); assert.equal(half.pct.reduce((a, b) => a + b), 100);
  w = good(w, { type: 'fan-pick', pick: 1 });
  assert.equal(act(w, { type: 'fan-pick', pick: 2 }).ok, false, 'one campaign each');
  assert.equal(act(w, { type: 'fan-open' }, T0 + 5 * MIN).ok, false, 'not before the vote ends');
  const end = T0 + FAN_VOTE_MS + MIN;
  assert.equal(act(w, { type: 'fan-open' }, end).ok, false, 'not out in the open');
  w.crawlers.p.roomId = 'information-desk';
  const vote = fanVote(w.crawlers.p.fanBox, end); const prize = box.options[vote.winner];
  const had = w.crawlers.p.inventory.filter((s) => s.itemId === prize).length;
  w = good(w, { type: 'fan-open' }, end);
  assert.equal(w.crawlers.p.inventory.filter((s) => s.itemId === prize).length, had + 1); assert.equal(w.crawlers.p.fanBox, null);
  assert.equal(act(w, { type: 'fan-open' }, end).ok, false);
});

test('campaigning usually works, more so with charm, and is never certain', () => {
  const wins = (cha) => { let n = 0; for (let i = 0; i < 600; i += 1) n += fanVote({ id: `fan-${i}`, options: ['a', 'b', 'c'], pick: i % 3, cha, opensAt: 0 }, 1).winner === i % 3; return n / 600; };
  assert.ok(wins(0) > 0.7 && wins(4) > wins(-2) && wins(-2) < 1, [wins(-2), wins(0), wins(4)].join());
});

test('every fan box has three real prizes whatever somebody’s style', () => {
  for (const tier of ['bronze', 'silver', 'gold']) for (const style of ['blade', 'haft', 'blunt', 'pole', 'shot', 'magic', 'fists', 'element', 'stunt', 'talk', 'gadget']) for (const own of [[], WORLD_BASE_ITEMS.map((i) => ({ itemId: i.id }))]) {
    const list = fanChoices({ fame: { ...newFame(), kinds: { [style]: 3 } }, inventory: own }, tier, `x${style}`);
    assert.equal(list.length, 3); assert.equal(new Set(list).size, 3, `${tier} ${style}: ${list}`); for (const id of list) assert.ok(items.has(id), `${tier} ${style}: ${id}`);
  }
  for (const [tier, pool] of Object.entries(FLOOR_TWO_POOLS)) for (const id of pool) assert.ok(items.has(id), `${tier}: ${id}`);
});

test('interviews: invited by post, three questions, and it’s over', () => {
  for (const s of SHOWS) { assert.equal(s.questions.length, 3); for (const q of s.questions) { assert.equal(q.answers.length, 3); for (const a of q.answers) assert.ok(['str', 'int', 'con', 'dex', 'cha'].includes(a.stat) && a.dc >= 10 && a.dc <= 17 && a.win && a.lose, a.text); } }
  let w = strong(downstairs()); w.crawlers.p.fame.followers = 900;
  w.crawlers.p.roomId = Object.keys(w.rooms).find((id) => getRoom(id).hood === 'baggage-claim' && w.rooms[id].mobs.some((m) => !m.boss));
  w = good(w, { type: 'attack', attackIndex: 0 });
  assert.equal(w.crawlers.p.invite.id, SHOWS[0].id);
  assert.equal(act(w, { type: 'show-start' }).ok, false, 'letters wait at safe rooms');
  w.crawlers.p.roomId = 'information-desk';
  w = good(w, { type: 'show-start' });
  const fans = w.crawlers.p.fame.followers;
  assert.equal(act(w, { type: 'show-answer', pick: 7 }).ok, false);
  for (let i = 0; i < 3; i += 1) w = good(w, { type: 'show-answer', pick: 0 }, T0 + i, (sides) => Math.min(sides, 19));
  assert.equal(w.crawlers.p.show, null); assert.equal(w.crawlers.p.shows.length, 1); assert.ok(w.crawlers.p.fame.followers > fans);
  assert.equal(act(w, { type: 'show-start' }).ok, false, 'once each');
  // Walking off is allowed, and noticed.
  let v = downstairs({ roomId: 'information-desk', invite: { id: SHOWS[0].id, at: T0 } }); v = good(v, { type: 'show-start' }); v = good(v, { type: 'move', roomId: 'arrivals-hall' });
  assert.equal(v.crawlers.p.show, null); assert.match(texts(v), /walked out/);
});

test('achievements come once each, and an old crawler gets theirs in one line', () => {
  assert.equal(new Set(ACHIEVEMENTS.map((a) => a.id)).size, ACHIEVEMENTS.length);
  let w = strong(start({ at: 'hallway' })); w.rooms.hallway.mobs.forEach((m, i) => { m.down = i > 0; });
  w = good(w, { type: 'attack', attackIndex: 0 });
  assert.ok(w.crawlers.p.achievements.some((a) => a.id === 'first-kill')); const n = w.crawlers.p.achievements.length; const boxes = w.crawlers.p.loot.length;
  w = good(w, { type: 'heartbeat' }, T0 + MIN); assert.equal(w.crawlers.p.achievements.length, n); assert.equal(w.crawlers.p.loot.length, boxes);
  const old = start({ kills: 40, xp: xpForLevel(5), level: 5, gold: 120 }); delete old.crawlers.p.achievements;
  const m = good(migrateWorld(throughFirebase(old), { now: T0 }), { type: 'heartbeat' }, T0 + MIN); const lines = m.crawlers.p.feed.filter((f) => f.kind === 'achievement');
  assert.equal(lines.length, 1); assert.match(lines[0].text, /caught up on its paperwork/); assert.ok(m.crawlers.p.achievements.length >= 4);
});

test('your own notes: pin, unpin, a full notebook, and marks you’d rather not see', () => {
  let w = start({ at: 'hallway' });
  w = good(w, { type: 'pin', text: '  Come back   with a crowbar ' });
  const [p] = w.crawlers.p.pins; assert.equal(p.text, 'Come back with a crowbar'); assert.equal(p.roomId, 'hallway');
  assert.equal(act(w, { type: 'pin', text: p.text }).ok, false, 'not twice'); assert.equal(act(w, { type: 'pin', text: ' ' }).ok, false);
  w = good(w, { type: 'pin', text: 'About the guild', roomId: 'tutorial-guild' }); assert.equal(w.crawlers.p.pins[1].roomId, 'tutorial-guild');
  const ask = JSON.stringify(buildWorldAiRequest(w, { crawlerId: 'p', kind: 'prompt', text: 'hi' }, catalog, { now: T0 })); assert.match(ask, /Come back with a crowbar/);
  w = good(w, { type: 'unpin', pinId: p.id }); assert.equal(w.crawlers.p.pins.length, 1); assert.equal(act(w, { type: 'unpin', pinId: p.id }).ok, false);
  for (let i = 1; i < 30; i += 1) w = good(w, { type: 'pin', text: `note ${i}` }); assert.equal(act(w, { type: 'pin', text: 'one more' }).ok, false);
  w = good(w, { type: 'hide-mark', roomId: 'hallway', text: 'A sign' }); assert.deepEqual(w.crawlers.p.hiddenMarks, [markKey('hallway', 'A sign')]);
  w = good(w, { type: 'hide-mark', roomId: 'hallway', text: 'A sign' }); assert.deepEqual(w.crawlers.p.hiddenMarks, []);
});

test('the AI GM knows which floor it’s on and who’s watching', () => {
  const ask = (w) => JSON.stringify(buildWorldAiRequest(w, { crawlerId: 'p', kind: 'prompt', text: 'hello' }, catalog, { now: T0 }));
  assert.match(ask(start({ at: 'hallway' })), /FLOOR ONE\. Nobody is watching yet/); assert.doesNotMatch(ask(start({ at: 'hallway' })), /knownAs/);
  assert.match(ask(downstairs()), /FLOOR TWO, and it is LIVE/); assert.match(ask(downstairs()), /knownAs/);
});

test('the Ice Cream Man keeps moving, is only ever in one place, and stops for a fight', () => {
  const [ice] = ROAMERS; let w = downstairs(); const seen = new Set();
  for (let i = 0; i < ice.route.length * 2; i += 1) {
    applyWorldTimeTick(w, T0 + i * ROAM_MS);
    w = migrateWorld(throughFirebase(slimWorld(w)), { now: T0 + i * ROAM_MS });
    const where = Object.keys(w.rooms).filter((id) => w.rooms[id].mobs.some((m) => m.id === ice.mob.id));
    assert.deepEqual(where, [roamerStop(ice, w, T0 + i * ROAM_MS)], `stop ${i}`); seen.add(where[0]);
  }
  assert.equal(seen.size, ice.route.length);
  // Fighting him pins him down; walking away lets him go.
  const at = roamerRoom(ice, w); const t = T0 + ice.route.length * 2 * ROAM_MS; Object.assign(w.crawlers.p, { roomId: at, combatActions: 1 });
  applyWorldTimeTick(w, t); assert.equal(roamerRoom(ice, w), at);
  Object.assign(w.crawlers.p, { roomId: 'arrivals-hall', combatActions: 2 }); applyWorldTimeTick(w, t); assert.equal(roamerRoom(ice, w), roamerStop(ice, w, t));
  // Beaten, he's away for as long as any boss, and it counts.
  strong(w); w.crawlers.p.roomId = roamerRoom(ice, w); w = good(w, { type: 'attack', attackIndex: 0, mobId: ice.mob.id }, t);
  assert.ok(w.crawlers.p.bossLog.includes('ice-cream-man')); assert.equal(w.crawlers.p.loot.filter((b) => b.tier === 'gold' && b.floor === 2).length >= 1, true);
  applyWorldTimeTick(w, t + 2 * MIN); assert.ok(w.rooms[roamerRoom(ice, w)].mobs.find((m) => m.id === ice.mob.id).down);
  assert.equal(fillRooms(w).rooms[ice.route[0]].mobs.filter((m) => m.id === ice.mob.id).length <= 1, true);
});

test('Duty Free: the shelves change, prices are real, and the imp has to go first', () => {
  const w = downstairs({ roomId: 'duty-free', gold: 200 }); const { items: stock, changesAt } = shopStock(w, T0);
  assert.ok(stock.length >= 5 && new Set(stock.map((x) => x.itemId)).size === stock.length); for (const x of stock) assert.ok(items.has(x.itemId) && x.price > 0, x.itemId);
  assert.notDeepEqual(shopStock(w, changesAt + 1).items, stock);
  assert.equal(act(w, { type: 'buy', itemId: 'healing-potion' }).ok, false, 'not with the imp at the till');
  for (const m of w.rooms['duty-free'].mobs) m.down = true;
  const n = good(w, { type: 'buy', itemId: 'healing-potion' }); assert.equal(n.crawlers.p.gold, 185);
  assert.equal(act(n, { type: 'buy', itemId: stock.find((x) => x.price > 185)?.itemId || 'crown' }).ok, false);
  assert.equal(act({ ...w, crawlers: { p: { ...w.crawlers.p, roomId: 'arrivals-hall' } } }, { type: 'buy', itemId: 'healing-potion' }).ok, false);
});

test('a crawler on Floor Two survives being saved with their empty lists gone', () => {
  let w = strong(downstairs()); w = migrateWorld(throughFirebase(slimWorld(w)), { now: T0 });
  assert.deepEqual(fameOf(w.crawlers.p).acts, []);
  w.crawlers.p.roomId = Object.keys(w.rooms).find((id) => getRoom(id).hood === 'baggage-claim' && w.rooms[id].mobs.some((m) => !m.boss));
  w = good(w, { type: 'attack', attackIndex: 0 }); assert.equal(w.crawlers.p.fame.acts.length, 1);
  const bad = []; JSON.stringify(w, function walk(k, v) { if (/[.#$[\]/]/.test(k) || v === undefined) bad.push(k); return v; }); assert.deepEqual(bad, [], 'keys Firebase would refuse');
});
