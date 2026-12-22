// The parts system. The promise: whatever an item is called, whatever anyone claims about it and whatever
// has been done to it, it can only go where that kind of thing goes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BASES, ELEMENTS, GEAR_BASES, PARTS, STATUSES } from '../src/kit/parts.js';
import { attach, baseOf, buildOf, canEquip, imbue, partBonuses, partsThatFit, strap } from '../src/kit/kit.js';
import { applyEquipSlotRules, attackFromWeapon, effectiveCrawler, handsNeeded, itemStatLine, repairLoadout, sanitizeCustomItem, settleCustomItem, slotOfItem } from '../src/gear.js';
import { createWorld, buildWorldCatalog, reduceWorld, migrateWorld, enforceLoadouts, buildWorldAiRequest, sheetCrawlerFromWorld } from '../src/world/state.js';

const SLOT_CLAIMS = [undefined, 'head', 'torso', 'arms', 'hands', 'legs', 'feet', 'accessories', 'chest', ''];
const HELD = Object.values(BASES).filter((b) => b.slot === 'hands');
const WORN = Object.values(BASES).filter((b) => b.slot && b.slot !== 'hands' && b.words);
/** Every plain word on a base's list ("(?:a|b)" style entries are covered by the ones written out). */
const wordsOf = (b) => b.words.split('|').filter((w) => /^[a-z -]+$/.test(w));
const pick = (list, r) => list[Math.floor(r() * list.length)];
const seeded = (n) => () => { n = (n * 1664525 + 1013904223) % 4294967296; return n / 4294967296; };

test('a shield is held: every word for one, every kind, every slot anyone claims for it', () => {
  let n = 0;
  for (const word of [...wordsOf(BASES.shield), 'bucklers']) for (const name of [`${word}`, `Dented ${word}`, `Enchanted ${word} of the Torso Guardian`, `${word} (chest armor)`, `Vest-Mounted ${word}`]) {
    for (const kind of ['weapon', 'armor', 'misc']) for (const slot of SLOT_CLAIMS) {
      for (const base of [undefined, 'vest', 'jacket', 'helmet']) {
        const made = sanitizeCustomItem({ name, kind, slot, base, dr: 1, text: 'Worn on the torso. Armor for your chest.' });
        assert.equal(slotOfItem(made), 'hands', `${name} / ${kind} / ${slot} / ${base}`);
        assert.equal(handsNeeded(made), 1);
        n += 1;
      }
      if (kind !== 'misc') assert.equal(slotOfItem({ id: 'x', name, kind, slot, equippable: true }), 'hands', `pack: ${name} / ${kind} / ${slot}`);
    }
  }
  assert.ok(n > 1000);
});

test('everything held is held and everything worn is worn, whatever slot is claimed', () => {
  for (const b of HELD) for (const w of wordsOf(b)) for (const slot of SLOT_CLAIMS) {
    const made = sanitizeCustomItem({ name: `Battered ${w}`, kind: 'weapon', slot });
    assert.equal(slotOfItem(made), 'hands', `${w} claimed ${slot}`);
    assert.ok(handsNeeded(made) >= 1);
  }
  for (const b of WORN) for (const w of wordsOf(b)) for (const slot of SLOT_CLAIMS) {
    const made = sanitizeCustomItem({ name: `Battered ${w}`, kind: 'armor', slot, text: 'Hold it in your hands.' });
    assert.equal(slotOfItem(made), b.slot, `${w} claimed ${slot}`);
    assert.equal(handsNeeded(made), 0);
  }
});

test('things you carry are not gear, even when their names sound like it', () => {
  for (const name of ['Shiny bottle-cap stash', 'Shield Polish', 'Sword Oil', 'Hat Box', 'Ring Pile', 'Boot Glue', 'Glove Coupon', 'Bag of helmets', 'Crossbow bolts', 'Shotgun shells', 'Gold Coins', 'Half a stolen sandwich', 'Crumpled page of a robe catalogue']) {
    assert.equal(canEquip({ id: 'x', name, kind: 'misc' }), false, name);
    const made = sanitizeCustomItem({ name, kind: 'misc' });
    assert.equal(canEquip(made), false, `made: ${name} (${made.base})`);
  }
  for (const name of ['Stick of Basic Dynamite', 'Healing Potion', 'Torch of Healing Brew']) assert.equal(canEquip(sanitizeCustomItem({ name, kind: 'consumable' })), false, name);
});

test('every part on every base: it fits only where it belongs, and never moves the item', () => {
  let ok = 0; let no = 0;
  for (const id of GEAR_BASES) {
    const it = { id: 'x', name: `Plain ${id}`, base: id, kind: BASES[id].slot === 'hands' ? 'weapon' : 'armor', equippable: true, text: '1d6 + STR' };
    const slot = slotOfItem(it); const hands = handsNeeded(it);
    for (const part of Object.keys(PARTS)) {
      const res = attach(it, part);
      assert.equal(res.ok, BASES[id].mounts.includes(PARTS[part].mount) && !(part === 'pole' && BASES[id].family === 'pole'), `${part} on ${id}`);
      if (!res.ok) { assert.match(res.error, /won’t go on/); no += 1; continue; }
      ok += 1;
      for (const el of [null, ...Object.keys(ELEMENTS)]) {
        let made = res.item;
        if (el) { const r = imbue(made, el); if (r.ok) made = r.item; }
        const s = strap(made, { id: 'y', name: 'Toaster', kind: 'misc' }); if (s.ok) made = s.item;
        made = JSON.parse(JSON.stringify(made));
        assert.equal(slotOfItem(made), slot, `${made.name} moved`); assert.equal(handsNeeded(made), hands, `${made.name} changed hands`);
        assert.equal(baseOf(made).id, id); assert.ok(made.name.length <= 60 && !/undefined|null/.test(made.name + itemStatLine(made)));
      }
    }
  }
  assert.ok(ok > 150 && no > 500, `${ok} fit, ${no} refused`);
});

test('the obvious ones: a scope goes on a gun and not on a sword, spikes on a bat and not on a gun', () => {
  const gun = { id: 'g', name: 'Handgun', kind: 'weapon', text: '150 ft. 1d8 Piercing.', equippable: true };
  const scoped = attach(gun, 'scope').item;
  assert.equal(scoped.name, 'Scoped Handgun');
  assert.equal(attach(scoped, 'laser').item.name, 'Laser-Sighted Handgun', 'one sight at a time');
  const stats = Object.fromEntries(['str', 'int', 'con', 'dex', 'cha'].map((k) => [k, { mod: 2 }]));
  const [before, after] = [gun, imbue(scoped, 'fire').item].map((x) => attackFromWeapon(x, stats, []));
  assert.equal(after.statMod, before.statMod + 1); assert.equal(after.type, 'fire'); assert.equal(after.damage, before.damage); assert.equal(after.range, 150);
  assert.equal(attach({ id: 's', name: 'Longsword', kind: 'weapon' }, 'scope').ok, false);
  assert.equal(attach(gun, 'spikes').ok, false);
  const bat = attach({ id: 'b', name: 'Baseball bat', kind: 'weapon', text: '1d6 + STR' }, 'nails').item;
  assert.equal(attackFromWeapon(bat, stats, []).damage, '1d6+3');
  assert.equal(imbue({ id: 'h', name: 'Leather Jacket', kind: 'armor' }, 'fire').ok, false);
  const odd = strap(bat, { id: 't', name: 'Toaster', kind: 'misc' }).item;
  assert.equal(odd.name, 'Nail-Studded Baseball bat with Toaster'); assert.equal(baseOf(odd).id, 'bat');
  assert.equal(strap(bat, { id: 'r', name: 'Shotgun', kind: 'weapon' }).ok, false, 'too big');
});

test('piling on parts cannot run away with Floor One', () => {
  for (const id of GEAR_BASES) {
    let it = { id: 'x', name: id, base: id, kind: 'weapon', equippable: true };
    for (let round = 0; round < 3; round += 1) for (const p of Object.keys(PARTS)) { const r = attach(it, p); if (r.ok) it = r.item; }
    const s = strap(it, { id: 'k', name: 'Knife', kind: 'weapon' }); if (s.ok) it = s.item;
    const b = partBonuses(it);
    assert.ok(b.hit <= 1 && b.dmg <= 1 && b.dr <= 1 && b.evade <= 1 && b.range <= 20 && b.open <= 1, `${id}: ${JSON.stringify(b)}`);
    assert.ok(it.parts.length <= BASES[id].mounts.length);
  }
  // Five plated pieces of clothing are still worth DR 1.
  const items = new Map(['Hard hat', 'Kevlar vest', 'Work gloves', 'Greaves', 'Boots'].map((name, i) => { const it = attach({ id: `i${i}`, name, kind: 'armor', equippable: true }, 'plating'); assert.ok(it.ok, name); return [`i${i}`, it.item]; }));
  const def = { armor: 0, evade: 2, stats: {}, inventory: [], attacks: [], skills: [] };
  assert.equal(effectiveCrawler(def, { inventory: [...items.keys()].map((itemId) => ({ itemId, equipped: true })) }, {}, { items }).armor, 1);
});

test('five thousand random wardrobes, equipped and modified at random, are always wearable', () => {
  const r = seeded(7); const words = [...HELD, ...WORN].flatMap(wordsOf);
  for (let run = 0; run < 5000; run += 1) {
    const items = new Map();
    const bag = Array.from({ length: 8 }, (_, i) => { const it = sanitizeCustomItem({ id: `r${i}`, name: `Odd ${pick(words, r)}`, kind: pick(['weapon', 'armor', 'misc'], r), slot: pick(SLOT_CLAIMS, r), base: pick([undefined, ...GEAR_BASES], r), twoHanded: r() < 0.3 }); items.set(it.id, it); return { itemId: it.id, qty: 1, equipped: r() < 0.5 }; });
    const get = (id) => items.get(id);
    repairLoadout(bag, get);
    for (let k = 0; k < 6; k += 1) {
      const id = `r${Math.floor(r() * 8)}`;
      if (r() < 0.4) { const fits = partsThatFit(get(id)); const m = fits.length ? attach(get(id), pick(fits, r)) : { ok: false }; if (m.ok) items.set(id, m.item); }
      applyEquipSlotRules(bag, id, r() < 0.8, get);
      const on = bag.filter((s) => s.equipped).map((s) => get(s.itemId)); const count = {};
      for (const it of on) { const s = slotOfItem(it); count[s] = (count[s] || 0) + (s === 'hands' ? handsNeeded(it) : 1); assert.ok(canEquip(it), it.name); assert.ok(!(baseOf(it).id === 'shield' && s !== 'hands')); }
      for (const [s, n] of Object.entries(count)) assert.ok(n <= (s === 'hands' ? 2 : s === 'accessories' ? 10 : 1), `${s}: ${n} (${on.map((x) => x.name).join(', ')})`);
    }
  }
});

test('an old save with a buckler filed under torso comes back with it in hand', () => {
  const now = Date.now(); const catalog = buildWorldCatalog(); let world = createWorld({ now });
  ({ world } = reduceWorld(world, { type: 'world/register', playerId: 'p', name: 'Old' }, { catalog, now }));
  world.customItems.b = { id: 'b', name: 'Dented Buckler', kind: 'armor', slot: 'torso', custom: true, equippable: true, dr: 1, text: '' };
  world.crawlers.p.inventory = [{ itemId: 'leather-jacket', qty: 1, equipped: true }, { itemId: 'b', qty: 1, equipped: true }, { itemId: 'f1-knife', qty: 1, equipped: true }];
  world = migrateWorld(world, { now }); enforceLoadouts(world, catalog, now);
  assert.equal(world.customItems.b.slot, 'hands');
  assert.deepEqual(world.crawlers.p.inventory.map((s) => s.equipped), [true, true, true], 'jacket, buckler and knife all fit at once');
  assert.deepEqual(settleCustomItem(world.customItems.b), world.customItems.b, 'settling twice changes nothing');
});

// ---------------------------------------------------------------- through the AI GM

function game(inventory = []) {
  const now = Date.now(); const catalog = buildWorldCatalog(); let world = createWorld({ now });
  ({ world } = reduceWorld(world, { type: 'world/register', playerId: 'p', name: 'Tess' }, { catalog, now }));
  Object.assign(world.crawlers.p, { roomId: 'hallway', discovered: ['staircase', 'hallway'], hudUnlocked: true, hp: 200, maxHp: 200 });
  if (inventory.length) world.crawlers.p.inventory = inventory;
  const g = { get w() { return world; }, get me() { return world.crawlers.p; }, now, catalog,
    /** The GM's answer to a roll that has been made. */
    rule(effects, { success = true, degree = 'success', tier = 'risky' } = {}) {
      g.now += 60000; world.aiQueue.push({ id: `q${g.now}`, kind: 'outcome', crawlerId: 'p', roomId: world.crawlers.p.roomId, status: 'pending', success, degree, tier, total: 15, difficulty: 13, aiPlan: { onFail: 'No.' } });
      const res = reduceWorld(world, { type: 'world/ai-apply', queueId: `q${g.now}`, ruling: { decision: 'resolve', allowed: true, title: 'T', narration: 'N', effects }, meta: { source: 'gemini' } }, { catalog, now: g.now, rng: () => 1 });
      assert.ok(res.ok, res.error); world = res.world; return res;
    },
    do(action, rng = () => 1) { g.now += 1000; const res = reduceWorld(world, { playerId: 'p', ...action }, { catalog, now: g.now, rng }); if (res.ok) world = res.world; return res; } };
  return g;
}
const nameOfHeld = (g) => sheetCrawlerFromWorld(g.w, 'p', g.catalog).inventory.filter((i) => i.equipped).map((i) => i.name);

test('winning a roll to modify a weapon changes it in the hand it was in', () => {
  const g = game([{ itemId: 'f1-knife', qty: 2, equipped: true }, { itemId: 'tire-iron', qty: 1, equipped: false }]);
  g.rule([{ type: 'modify-item', itemId: 'f1-knife', part: 'serration', element: 'fire' }]);
  assert.deepEqual(nameOfHeld(g), ['Burning Serrated Knife (Dagger)']);
  assert.equal(g.me.inventory.find((s) => s.itemId === 'f1-knife').qty, 1, 'one of the two was used');
  const atk = sheetCrawlerFromWorld(g.w, 'p', g.catalog).attacks.find((a) => /Serrated/.test(a.name));
  assert.equal(atk.type, 'fire');
  g.rule([{ type: 'modify-item', itemId: 'Heavy Tire Iron', withItemId: 'f1-knife' }]);
  assert.ok(Object.values(g.w.customItems).some((i) => i.strapped?.base === 'knife'));
  assert.equal(g.me.inventory.some((s) => s.itemId === 'f1-knife'), false, 'the second item is used up');
});

test('a modification that makes no sense is refused and costs nothing', () => {
  const g = game([{ itemId: 'longsword', qty: 1, equipped: true }]);
  for (const ef of [{ itemId: 'longsword', part: 'scope' }, { itemId: 'nothing', part: 'nails' }, { itemId: 'longsword', part: 'jetpack' }, { itemId: 'longsword', withItemId: 'longsword' }]) g.rule([{ type: 'modify-item', ...ef }]);
  assert.deepEqual(g.me.inventory, [{ itemId: 'longsword', qty: 1, equipped: true }]);
  g.rule([{ type: 'modify-item', itemId: 'longsword', part: 'serration' }], { success: false });
  assert.deepEqual(g.me.inventory.map((s) => s.itemId), ['longsword'], 'a lost roll changes nothing');
});

test('stunts hurt monsters, within what the roll was worth, and take an action', () => {
  const g = game(); const goblin = () => g.w.rooms.hallway.mobs[0]; g.w.rooms.hallway.mobs[0].hp = 30; g.w.rooms.hallway.mobs[0].maxHp = 30;
  g.rule([{ type: 'hit-foe', mobId: 'goblin-scout', amount: 999, status: 'prone' }, { type: 'scene', prop: 'rubble' }]);
  assert.equal(goblin().hp, 25, 'a risky roll is worth 5 at most');
  assert.ok(goblin().status.prone); assert.equal(g.me.combatActions, 1); assert.equal(g.w.rooms.hallway.props[0].prop, 'rubble');
  assert.equal(g.me.lastRollEvent.kind, 'stunt'); assert.equal(g.me.lastRollEvent.mobId, 'goblin-scout');
  g.rule([{ type: 'hit-foe', mobId: 'goblin-scout', amount: 5 }], { success: false });
  assert.equal(goblin().hp, 25, 'a lost roll hurts nobody'); assert.equal(g.me.combatActions, 2, 'the round ended and a new one began');
  g.rule([{ type: 'hit-foe', amount: 999 }], { tier: 'longshot', degree: 'crit' }); g.rule([{ type: 'hit-foe', amount: 999 }], { tier: 'longshot', degree: 'crit' });
  assert.equal(goblin().down, true); assert.equal(g.me.kills, 1); assert.ok(g.me.xp > 0); assert.equal(g.me.combatRound, 1);
});

test('a stunt that hurts a monster always has to be rolled for', () => {
  const g = game(); g.do({ type: 'world/prompt', text: 'I look at the goblin meaningfully' });
  const q = g.w.aiQueue.at(-1); const hp = g.w.rooms.hallway.mobs[0].hp;
  g.do({ type: 'world/ai-apply', queueId: q.id, ruling: { decision: 'resolve', allowed: true, title: 'T', narration: 'It dies.', effects: [{ type: 'hit-foe', amount: 8 }] }, meta: { source: 'gemini' } });
  assert.equal(g.w.rooms.hallway.mobs[0].hp, hp); assert.equal(g.me.pendingRoll?.kind, 'ai');
});

test('what each condition does, and that it wears off', () => {
  for (const status of Object.keys(STATUSES)) {
    const g = game(); const mob = () => g.w.rooms.hallway.mobs[0]; Object.assign(mob(), { hp: 60, maxHp: 60 });
    g.rule([{ type: 'hit-foe', status }]); assert.ok(mob().status[status], status);
    const hp0 = g.me.hp; g.do({ type: 'world/end-round' }, (sides) => sides);
    const s = STATUSES[status];
    if (s.dot) assert.equal(mob().hp, 60 - s.dot, status);
    if (s.skip) { assert.equal(g.me.hp, hp0, 'a stunned monster does nothing'); g.rule([{ type: 'hit-foe', status }]); assert.ok(!mob().status?.[status], 'and cannot be stunned forever'); }
    for (let i = 0; i < 6; i += 1) g.do({ type: 'world/end-round' });
    assert.ok(!mob().status, `${status} wears off`);
  }
});

test('burning can finish a monster off, and the crawler gets the kill', () => {
  const g = game(); g.w.rooms.hallway.mobs[0].hp = 1; g.rule([{ type: 'hit-foe', status: 'burning' }]); g.do({ type: 'world/end-round' });
  assert.equal(g.w.rooms.hallway.mobs[0].down, true); assert.equal(g.me.kills, 1); assert.equal(g.me.combatActions, 2);
});

test('working on a gun you own is not a long shot; asking for one still is', () => {
  const g = game([{ itemId: 'gun', qty: 1, equipped: true }]); g.catalog.items.set('gun', { id: 'gun', name: 'Shotgun', kind: 'weapon', equippable: true, text: '1d10 Piercing. 30 ft.' });
  g.do({ type: 'world/prompt', text: 'I modify my shotgun, duct-taping a scope to it' }); assert.notEqual(g.w.aiQueue.at(-1).check.tier, 'longshot');
  const h = game(); h.do({ type: 'world/prompt', text: 'I build a shotgun with a scope' }); assert.equal(h.w.aiQueue.at(-1).check.tier, 'longshot');
});

test('the GM is told what each item is and what would fit it, and can only pick from the list', () => {
  const g = game([{ itemId: 'shortbow', qty: 1, equipped: true }, { itemId: 'healing-potion', qty: 1 }]); g.do({ type: 'world/prompt', text: 'I tape a laser pointer to my bow' });
  const req = buildWorldAiRequest(g.w, g.w.aiQueue.at(-1), g.catalog); const ctx = JSON.parse(req.userPrompt);
  const bow = ctx.crawler.gear.find((x) => x.itemId === 'shortbow'); assert.equal(bow.is, 'bow'); assert.ok(bow.partsThatFit.includes('laser') && !bow.partsThatFit.includes('plating'));
  assert.equal(ctx.crawler.gear.find((x) => x.itemId === 'healing-potion').partsThatFit, undefined);
  assert.match(ctx.room.mobsHere[0], /mobId goblin-scout/);
  const p = req.schema.properties.effects.items.properties; assert.deepEqual(p.part.enum, Object.keys(PARTS)); assert.equal(p.item.properties.slot, undefined, 'the GM never says where something is worn');
  assert.equal(buildOf(g.catalog.items.get('shortbow')).base, 'bow');
});

test('a two-hander can be strapped to another two-hander, not to something held in one hand', () => {
  const mk = (base) => ({ id: base, custom: true, name: base, kind: 'weapon', base, equippable: true, attack: { hitStat: 'str', damage: '1d8' } });
  const both = strap(mk('shotgun'), mk('chainsaw'));
  assert.ok(both.ok, both.error); assert.equal(both.item.strapped.base, 'chainsaw');
  assert.equal(strap(mk('handgun'), mk('chainsaw')).ok, false);
  assert.equal(strap(mk('shield'), mk('greatsword')).ok, false);
});
