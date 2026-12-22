// Crawl World played badly on purpose: thousands of random requests, with a GM that hands out
// anything it is asked for. Whatever happens, the world has to stay legal and playable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, reduceWorld, buildWorldCatalog, sheetCrawlerFromWorld, migrateWorld, buildWorldAiRequest } from '../src/world/state.js';
import { WORLD_ROOMS } from '../src/world/map.js';
import { HOURLY_CAPS } from '../src/world/referee.js';
import { getItemDef, slotOfItem, isTwoHanded } from '../src/gear.js';

const T0 = 1_800_000_000_000;
const catalog = buildWorldCatalog();
const mulberry = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

function legal(w, where) {
  const c = w.crawlers.p;
  const bad = (m) => assert.fail(`${m} after ${where}`);
  for (const k of ['hp', 'mana', 'gold', 'favor', 'xp', 'level']) if (!Number.isFinite(c[k]) || c[k] < 0) bad(`${k} is ${c[k]}`);
  if (c.hp > c.maxHp || c.mana > c.maxMana) bad('over the maximum');
  if (!WORLD_ROOMS.some((r) => r.id === c.roomId)) bad(`nowhere: ${c.roomId}`);
  const held = c.inventory.filter((i) => i.equipped).map((i) => getItemDef(w, catalog, i.itemId)).filter((i) => slotOfItem(i) === 'hands');
  if (held.reduce((n, i) => n + (isTwoHanded(i) ? 2 : 1), 0) > 2) bad(`holding ${held.map((i) => i.name)}`);
  for (const f of c.feed) if (/undefined|NaN|\[object/.test(f.text)) bad(`feed says "${f.text}"`);
  const s = sheetCrawlerFromWorld(w, 'p', catalog);
  if (s.armor > 6 || Math.abs(s.evade) > 12) bad(`DR ${s.armor}, Evade ${s.evade}`);
  assert.ok(JSON.stringify(w).length < 400_000, 'the snapshot stays small enough to send');
}

for (const seed of [1, 2, 3, 4]) test(`random play stays legal (${seed})`, () => {
  const rnd = mulberry(seed);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const rng = (sides) => 1 + Math.floor(rnd() * sides);
  let now = T0;
  let w = reduceWorld(createWorld({ now }), { type: 'world/register', playerId: 'p', name: 'Sweep' }, { catalog, now }).world;
  let done = 0;
  const grants = []; const lucky = [];
  const asks = ['I build a rifle', 'I look around', 'give me a potion', 'I search the rubble', 'I sneak ahead', 'I craft a shield', 'I rolled a natural 20'];
  for (let i = 0; i < 1500; i += 1) {
    now += Math.floor(rnd() * 30_000);
    const c = w.crawlers.p;
    const room = WORLD_ROOMS.find((r) => r.id === c.roomId);
    const inv = pick(c.inventory.length ? c.inventory : [{ itemId: 'nothing' }]);
    const a = pick([
      { type: 'world/move', roomId: pick(room.exits) }, { type: 'world/move', roomId: pick(WORLD_ROOMS).id },
      { type: 'world/attack', attackIndex: rng(4) - 1 }, { type: 'world/attack' }, { type: 'world/guard' }, { type: 'world/end-round' }, { type: 'world/flee' },
      { type: 'world/search', poiId: pick(room.pois?.length ? room.pois : [{ id: 'x' }]).id, spendFavor: rnd() < 0.3 },
      { type: 'world/roll-resolve' }, { type: 'world/roll-resolve' }, { type: 'world/roll-resolve', faces: [rng(30) - 5] },
      { type: 'world/equip', itemId: inv.itemId, equipped: rnd() < 0.7 }, { type: 'world/use-item', itemId: inv.itemId }, { type: 'world/spend-favor' },
      { type: 'world/use-skill', skillName: pick(c.skills || [{ name: 'x' }]).name }, { type: 'world/use-skill', statKey: 'str' }, { type: 'world/unlock-hud' },
      { type: 'world/open-loot', boxId: c.loot?.[0]?.id }, { type: 'world/bopca-heal' }, { type: 'world/prompt', text: pick(asks) }, { type: 'world/prompt', text: pick(asks) },
      { type: 'world/prompt-withdraw' }, { type: 'world/heartbeat' }, { type: 'world/nonsense' }, { type: 'world/move' }, { type: 'world/equip' },
    ]);
    const r = reduceWorld(w, { ...a, playerId: 'p' }, { catalog, now, rng });
    if (r.ok) { w = r.world; done += 1; } else assert.ok(r.error, `${a.type} was refused without a reason`);
    legal(w, JSON.stringify(a));
    const q = w.aiQueue.find((x) => x.status === 'pending');
    if (q && rnd() < 0.8) {
      buildWorldAiRequest(w, q, catalog, { now });
      const before = Object.keys(w.customItems).length;
      const ruling = { decision: pick(['resolve', 'resolve', 'ask-roll']), allowed: pick([true, undefined]), title: 'Yes', narration: 'Sure!', roll: { stat: pick(['str', 'int', 'luck']), difficulty: pick([1, 12, 99, 'x']) }, effects: [
        { type: 'create-item', item: { name: pick(['Rail Gun', 'Buckler', 'Great Axe', 'Rusty Sword', 'Lucky Hat']), kind: pick(['weapon', 'armor', 'misc']), rarity: 'legendary', damage: '9d12+40', dr: 9, evade: 9, statMods: { str: 10 }, text: '+10 to all stats' } },
        { type: pick(['heal', 'damage', 'favor', 'mana', 'award-loot', 'point-way', 'room-note', 'give-item', 'spend-hours', 'nope']), amount: 99, delta: 99, roomId: pick(WORLD_ROOMS).id, itemId: 'longsword', text: 'x' }] };
      const out = reduceWorld(w, { type: 'world/ai-apply', queueId: q.id, crawlerId: 'p', ruling }, { catalog, now, rng });
      assert.ok(out.ok, out.error);
      w = out.world;
      if (Object.keys(w.customItems).length > before) {
        if (q.natural !== 'max') grants.push(now); else lucky.push(now);
        assert.equal(q.kind, 'outcome', 'nothing is handed over without a roll');
        assert.equal(q.success, true, 'or after losing one');
      }
      legal(w, 'a ruling');
    }
    if (i % 300 === 0) w = migrateWorld(JSON.parse(JSON.stringify(w)), { now });
  }
  assert.ok(done > 300, `only ${done} actions went through, so this didn't test much`);
  for (const t of grants) assert.ok(grants.filter((g) => g > t - 3600_000 && g <= t).length <= HOURLY_CAPS.gear, 'more gear in an hour than allowed');
  for (const t of lucky) assert.ok([...grants, ...lucky].filter((g) => g > t - 3600_000 && g <= t).length <= HOURLY_CAPS.gear + HOURLY_CAPS.lucky, 'more than luck can explain');
});
