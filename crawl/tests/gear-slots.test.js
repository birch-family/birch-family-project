// Where gear goes and how many hands it takes, on every path that can equip something in Crawl
// World: the player's Equip button, items the AI GM makes, and saves from before the rules held.
import test from 'node:test';
import assert from 'node:assert/strict';

import * as gear from '../src/gear.js';
import { gearSlotsOf } from '../src/sheet-core.js';
import * as state from '../src/world/state.js';

const { slotOfItem, isTwoHanded, sanitizeCustomItem, getItemDef } = gear;
const { buildWorldCatalog, createWorld, migrateWorld, reduceWorld, sheetCrawlerFromWorld } = state;

const T0 = 1_800_000_000_000;
const armor = (name, extra = {}) => ({ id: name, name, kind: 'armor', ...extra });
const weapon = (name, extra = {}) => ({ id: name, name, kind: 'weapon', ...extra });

const catalog = buildWorldCatalog({
  items: [
    armor('Buckler', { equippable: true, evade: 1, text: '+1 Evade' }),
    weapon('Carbine', { equippable: true, text: '2-handed. 1d8 Piercing, 100 ft.' }),
  ],
});
const newWorld = () => reduceWorld(createWorld({ now: T0 }), { type: 'world/register', playerId: 'p1', name: 'Testy' }, { catalog, now: T0 }).world;
const give = (world, ...ids) => { for (const itemId of ids) world.crawlers.p1.inventory.push({ itemId, qty: 1, equipped: false }); return world; };
const equip = (world, itemId, equipped = true) => reduceWorld(world, { type: 'world/equip', playerId: 'p1', itemId, equipped }, { catalog, now: T0 + 1000 });
const worn = (world) => world.crawlers.p1.inventory.filter((s) => s.equipped).map((s) => s.itemId).sort();

test('a shield is held in a hand, never worn on the torso', () => {
  for (const name of ['Buckler', 'Trash-Lid Shield', 'Goblin Bucklers', 'Shield of the Torso Guard']) {
    assert.equal(slotOfItem(armor(name)), 'hands', name);
  }
  // …but something merely named after a shield is what its last word says it is
  assert.equal(slotOfItem(armor('Shield Pin')), 'accessories');
});

test('worn gear goes to the slot the book puts it in, not to the torso by default', () => {
  const expected = {
    head: ['Metal Skullcap', 'Top Hat', 'Riot Helmet', 'Faded Bandana', 'Crown of Thorns'],
    torso: ['Leather Jacket', 'Ogrehide Shirt of Thumping', 'Scrubs', 'Security Vest', 'Chainmail', 'Rain gear and a yellow road jacket'],
    arms: ['Work Gloves', 'Iron Bracers'],
    legs: ['Boxer Shorts', 'Boot-cut Jeans', 'Flannel shirt, jeans and boots'],
    feet: ['Garden Crocs', 'Scavenger Boots'],
    accessories: ['Cloak of Mild Drizzle', 'Tattered Cape', 'Utility Belt', 'Bone Talisman', 'Quiver (20 arrows)', 'Union Pin', 'Kneepads of the Mall Guard', 'Toe Ring', 'Pocket Watch', 'Goggles'],
  };
  for (const [slot, names] of Object.entries(expected)) {
    for (const name of names) assert.equal(slotOfItem(armor(name)), slot, name);
  }
});

test('parts of other words do not decide a slot', () => {
  assert.equal(slotOfItem(armor('String Vest')), 'torso', '"ring" in "string"');
  assert.equal(slotOfItem(armor('Chatty Shirt')), 'torso', '"hat" in "chatty"');
});

test('the character sheet files gear in the same slot the rules use', () => {
  const items = ['Buckler', 'Metal Skullcap', 'Utility Belt', 'Work Gloves', 'Leather Jacket', 'Party Mask'].map((n) => armor(n, { equipped: true }));
  const rows = gearSlotsOf({ inventory: items });
  for (const it of items) {
    assert.equal(rows.find((r) => r.items.includes(it)).id, slotOfItem(it), it.name);
  }
});

test('two-handed is recognised however it is written, and for weapons that always need two hands', () => {
  for (const text of ['Two hands. 1d10', 'Two-handed.', 'two handed', '2-handed', '2 handed rifle', 'Needs both hands.', '2H']) {
    assert.equal(isTwoHanded(weapon('Thing', { text })), true, text);
  }
  for (const name of ['2-Handed Carbine', 'Scrap Carbine', 'Hunting Rifle', 'Shotgun', 'Recurve Bow', 'Crossbow', 'Greatsword']) {
    assert.equal(isTwoHanded(weapon(name)), true, name);
  }
  for (const it of [weapon('Longsword'), weapon('Handgun'), weapon('Hand Crossbow', { text: 'One-handed.' }), weapon('Knife', { text: 'Handy. Hands off!' }), armor('Buckler')]) {
    assert.equal(isTwoHanded(it), false, it.name);
  }
});

test('a two-handed carbine cannot be held with a sword or a buckler, whichever comes first', () => {
  for (const other of ['longsword', 'Buckler']) {
    let r = equip(give(newWorld(), 'Carbine', other), 'Carbine');
    assert.deepEqual(worn(r.world), ['Carbine'], 'the starting knife is put away');
    r = equip(r.world, other);
    assert.deepEqual(worn(r.world), [other]);
    assert.match(r.world.crawlers.p1.feed.at(-1).text, /put away.*Carbine/i, 'the player is told what was put away');
    r = equip(r.world, 'Carbine');
    assert.deepEqual(worn(r.world), ['Carbine']);
  }
});

test('sword and buckler together is fine; a third held item replaces the oldest', () => {
  let r = equip(give(newWorld(), 'longsword', 'Buckler'), 'f1-knife', false);
  r = equip(r.world, 'longsword');
  r = equip(r.world, 'Buckler');
  assert.deepEqual(worn(r.world), ['Buckler', 'longsword']);
  r = equip(r.world, 'f1-knife');
  assert.equal(worn(r.world).length, 2);
});

test('potions cannot be equipped', () => {
  const r = equip(newWorld(), 'healing-potion');
  assert.equal(r.ok, false);
});

test('an item the GM makes keeps its real slot and hands, whatever the model claims', () => {
  const buckler = sanitizeCustomItem({ name: 'Hubcap Buckler', kind: 'armor', slot: 'torso' });
  assert.equal(slotOfItem(buckler), 'hands');
  const carbine = sanitizeCustomItem({ name: 'Scrap Carbine', kind: 'weapon', slot: 'accessories', text: 'Kicks like a mule.' });
  assert.equal(slotOfItem(carbine), 'hands');
  assert.equal(isTwoHanded(carbine), true);
  assert.equal(isTwoHanded(sanitizeCustomItem({ name: 'Odd Contraption', kind: 'weapon', twoHanded: true })), true);
});

test('a save that already holds an impossible loadout is repaired, and nothing is lost', () => {
  const world = give(newWorld(), 'Carbine', 'longsword', 'leather-jacket');
  const me = world.crawlers.p1;
  // An old GM-made buckler stored as torso armor, worn with a jacket, a carbine, a sword and a knife
  world.customItems['ai-buckler'] = { id: 'ai-buckler', name: 'Rusty Buckler', kind: 'armor', slot: 'torso', equippable: true, custom: true, text: '' };
  me.inventory.push({ itemId: 'ai-buckler', qty: 1, equipped: true });
  for (const s of me.inventory) if (s.itemId !== 'healing-potion') s.equipped = true;
  const before = me.inventory.map((s) => s.itemId).sort();

  const loaded = migrateWorld(world, { now: T0 + 5000 });
  assert.equal(state.enforceLoadouts(loaded, catalog, T0 + 5000), true);
  const def = (s) => getItemDef(loaded, catalog, s.itemId);
  const held = loaded.crawlers.p1.inventory.filter((s) => s.equipped && slotOfItem(def(s)) === 'hands');
  assert.ok(held.reduce((n, s) => n + (isTwoHanded(def(s)) ? 2 : 1), 0) <= 2);
  assert.equal(loaded.crawlers.p1.inventory.find((s) => s.itemId === 'leather-jacket').equipped, true, 'the jacket stays on');
  assert.deepEqual(loaded.crawlers.p1.inventory.map((s) => s.itemId).sort(), before);
  assert.match(loaded.crawlers.p1.feed.at(-1).text, /put away/i);
  assert.equal(state.enforceLoadouts(loaded, catalog, T0 + 6000), false, 'a legal loadout is left alone');
});

test('gear whose definition has not loaded yet is left alone', () => {
  const world = give(newWorld(), 'sealed-pack-item');
  world.crawlers.p1.inventory.at(-1).equipped = true;
  state.enforceLoadouts(world, catalog, T0);
  assert.equal(world.crawlers.p1.inventory.at(-1).equipped, true);
});

test('any action by a crawler with an impossible loadout puts it right, even without a host reload', () => {
  const world = give(newWorld(), 'Carbine');
  for (const s of world.crawlers.p1.inventory) if (s.itemId !== 'healing-potion') s.equipped = true;
  const r = reduceWorld(world, { type: 'world/heartbeat', playerId: 'p1' }, { catalog, now: T0 + 1000 });
  assert.equal(worn(r.world).length, 1);
  assert.ok(!r.silent, 'the repair is broadcast');
});

test('a starting weapon only attacks while it is in hand', () => {
  const cat = buildWorldCatalog({
    crawlers: [{
      id: 'swordie', name: 'Swordie', stats: {}, health: { max: 20 }, mana: { max: 3 },
      attacks: [{ name: 'Unarmed Combat', rank: 1, statMod: 1, damage: '1d4' }, { name: 'Longsword', rank: 3, statMod: 3, damage: '1d8+3' }],
      inventory: [{ itemId: 'longsword', qty: 1, equipped: true }], skills: [],
    }],
  });
  let world = reduceWorld(createWorld({ now: T0 }), { type: 'world/register', playerId: 'p1', pregenId: 'swordie' }, { catalog: cat, now: T0 }).world;
  world.crawlers.p1.inventory.push({ itemId: 'shortbow', qty: 1, equipped: false });
  const names = (w) => sheetCrawlerFromWorld(w, 'p1', cat).attacks.map((a) => a.name);
  assert.deepEqual(names(world), ['Unarmed Combat', 'Longsword']);
  world = reduceWorld(world, { type: 'world/equip', playerId: 'p1', itemId: 'shortbow', equipped: true }, { catalog: cat, now: T0 + 1 }).world;
  assert.deepEqual(names(world), ['Unarmed Combat', 'Dungeon Shortbow'], 'the sword was put away to hold the bow');
  world = reduceWorld(world, { type: 'world/equip', playerId: 'p1', itemId: 'longsword', equipped: true }, { catalog: cat, now: T0 + 2 }).world;
  assert.deepEqual(names(world), ['Unarmed Combat', 'Longsword']);
});
