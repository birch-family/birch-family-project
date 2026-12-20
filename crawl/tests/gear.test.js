import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { indexPack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';
import { publicView } from '../src/view.js';
import { effectiveCrawler, applyEquipSlotRules, sanitizeCustomItem } from '../src/gear.js';

const demoPack = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'demo', 'pack.json'), 'utf8'));

test('equipping a new dagger adds a clickable Attack row, updates stats/DR/Evade, and grants skills cleanly', () => {
  const idx = indexPack(demoPack);
  let state = createGame(demoPack);
  const rosaDef = idx.crawlers.get('rosa');

  // Create & give a custom magic dagger via reducer (the exact bookcase-search AI GM flow!)
  const customDagger = sanitizeCustomItem({
    name: "Librarian's Hollow-Spine Dirk",
    kind: 'weapon',
    rarity: 'uncommon',
    text: 'DEX to hit. 1d4 + STR Piercing. +1 DEX, grants Backstab (Rank 1).',
    statMods: { dex: 1 },
    attack: { hitStat: 'dex', damage: '1d4 + STR', type: 'piercing' },
    grantsSkills: [{ name: 'Backstab', rank: 1, stat: 'dex', notes: '+1d4 from stealth' }],
  }, { floor: 1 });

  let r = reduce(state, idx, { type: 'create-item', crawlerId: 'rosa', item: customDagger });
  assert.equal(r.error, undefined);
  state = r.state;

  // Before equipping: base attacks/evade/skills unchanged
  let v = publicView(state, idx, demoPack);
  let rosa = v.crawlers.find((c) => c.id === 'rosa');
  assert.equal(rosa.attacks.some((a) => a.name.includes('Hollow-Spine')), false);
  assert.equal(rosa.skills.some((k) => k.name === 'Backstab'), false);
  const baseEvade = rosa.evade;
  const baseDex = rosa.stats.find((s) => s.key === 'dex').enhanced;

  // Equip the dagger!
  r = reduce(state, idx, { type: 'equip', crawlerId: 'rosa', itemId: customDagger.id, equipped: true });
  assert.equal(r.error, undefined);
  state = r.state;

  v = publicView(state, idx, demoPack);
  rosa = v.crawlers.find((c) => c.id === 'rosa');
  const dirkAtk = rosa.attacks.find((a) => a.name === customDagger.name);
  assert.ok(dirkAtk, 'equipped dagger automatically appears in Page 1 ATTACKS');
  assert.equal(dirkAtk.fromItem, customDagger.id);
  assert.equal(rosa.stats.find((s) => s.key === 'dex').enhanced, baseDex + 1, 'Enhanced DEX increased');
  assert.equal(rosa.stats.find((s) => s.key === 'dex').unenhanced, rosaDef.stats.dex.unenhanced, 'Unenhanced DEX stays untouched');
  assert.ok(rosa.evade > baseEvade, 'Evade updates from DEX bonus');
  const backstab = rosa.skills.find((k) => k.name === 'Backstab');
  assert.ok(backstab, 'gear-granted Backstab skill appears on Page 3 Skills');
  assert.equal(backstab.fromItem, customDagger.name);

  // Unequip -> cleanly removes attack, skill, and bonus
  r = reduce(state, idx, { type: 'equip', crawlerId: 'rosa', itemId: customDagger.id, equipped: false });
  state = r.state;
  v = publicView(state, idx, demoPack);
  rosa = v.crawlers.find((c) => c.id === 'rosa');
  assert.equal(rosa.attacks.some((a) => a.name === customDagger.name), false);
  assert.equal(rosa.skills.some((k) => k.name === 'Backstab'), false);
  assert.equal(rosa.evade, baseEvade);
});

test('slot rules swap single-slot armor and enforce two-handed vs one-handed limits', () => {
  const defs = {
    jacketA: { id: 'jacketA', name: 'Leather Jacket', kind: 'armor', slot: 'torso' },
    jacketB: { id: 'jacketB', name: 'Chain Shirt', kind: 'armor', slot: 'torso' },
    maul: { id: 'maul', name: 'Maul', kind: 'weapon', text: 'Two hands. 1d10 + STR.' },
    dagger: { id: 'dagger', name: 'Dagger', kind: 'weapon', text: '1d4 + STR.' },
    hatchet: { id: 'hatchet', name: 'Hatchet', kind: 'weapon', text: '1d6 + STR.' },
    club: { id: 'club', name: 'Club', kind: 'weapon', text: '1d6 + STR.' },
  };
  const resolve = (id) => defs[id];
  const inv = Object.keys(defs).map((id) => ({ itemId: id, qty: 1, equipped: id === 'jacketA' || id === 'maul' }));

  // Equipping jacketB swaps out jacketA
  const r1 = applyEquipSlotRules(inv, 'jacketB', true, resolve);
  assert.equal(r1.ok, true);
  assert.deepEqual(r1.unequipped, ['jacketA']);
  assert.equal(inv.find((x) => x.itemId === 'jacketA').equipped, false);
  assert.equal(inv.find((x) => x.itemId === 'jacketB').equipped, true);

  // Equipping one-handed dagger unequips two-handed maul
  const r2 = applyEquipSlotRules(inv, 'dagger', true, resolve);
  assert.deepEqual(r2.unequipped, ['maul']);
  // Can dual-wield dagger + hatchet
  const r3 = applyEquipSlotRules(inv, 'hatchet', true, resolve);
  assert.deepEqual(r3.unequipped, []);
  // Equipping a 3rd one-handed weapon swaps out the oldest held weapon
  const r4 = applyEquipSlotRules(inv, 'club', true, resolve);
  assert.equal(r4.unequipped.length, 1);
});

test('sanitizeCustomItem enforces Floor 1 balance caps', () => {
  const capped = sanitizeCustomItem({
    name: 'Godslayer Mega Sword',
    kind: 'weapon',
    rarity: 'legendary',
    dr: 99,
    statMods: { str: 20, dex: 15 },
    attack: { damage: '10d12 + 50', hitStat: 'str', type: 'slashing' },
    grantsSkills: [{ name: 'Obliterate', rank: 10, stat: 'str' }],
  }, { floor: 1 });
  assert.equal(capped.rarity, 'uncommon');
  assert.equal(capped.dr, 1);
  assert.deepEqual(capped.statMods, { str: 1 });
  assert.equal(capped.attack.damage, '1d4 + STR');
  assert.equal(capped.grantsSkills[0].rank, 1);
});

test('effectiveCrawler recalculates DR when armor with DR text is equipped or removed', () => {
  const idx = indexPack(demoPack);
  const state = createGame(demoPack);
  state.customItems = {
    'leather-jacket': { id: 'leather-jacket', name: 'Leather Jacket', kind: 'armor', text: 'DR 1.', equippable: true },
  };
  const theo = state.crawlers.theo;
  theo.inventory.push({ itemId: 'leather-jacket', qty: 1, equipped: true });
  const eff = effectiveCrawler(idx.crawlers.get('theo'), theo, state, idx);
  assert.equal(eff.armor, (idx.crawlers.get('theo').armor ?? 0) + 1);
});
