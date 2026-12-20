import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGame, reduce, indexPack } from '../src/state.js';
import { publicView } from '../src/view.js';
import {
  SHEET_PAGES,
  detectSheetMode,
  healthSlots,
  attackFormula,
  hotlistOf,
  gearSlotsOf,
  notesBySection,
  poseArtFor,
} from '../src/sheet-core.js';

const demoPack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));

test('detectSheetMode respects URL query, stored pref, and wide screens', () => {
  assert.equal(detectSheetMode({ search: '?view=sheet', width: 390 }), 'sheet');
  assert.equal(detectSheetMode({ search: '?view=phone', width: 1440 }), 'phone');
  assert.equal(detectSheetMode({ stored: 'sheet', width: 420 }), 'sheet');
  assert.equal(detectSheetMode({ width: 1280 }), 'sheet');
  assert.equal(detectSheetMode({ width: 390 }), 'phone');
  assert.equal(SHEET_PAGES.length, 6);
});

test('healthSlots splits health into 10 official boxes with full, partial, and empty states', () => {
  const full = healthSlots(20, 20, 10);
  assert.equal(full.length, 10);
  assert.equal(full[0].pct, 10);
  assert.equal(full[9].pct, 100);
  assert.ok(full.every((s) => s.slotMax === 2 && s.state === 'full'));

  const hurt = healthSlots(13, 20, 10);
  assert.equal(hurt[5].state, 'full');
  assert.equal(hurt[6].state, 'partial');
  assert.equal(hurt[6].slotCur, 1);
  assert.equal(hurt[7].state, 'empty');
});

test('attackFormula splits rank + statMod and dice + dmgMod cleanly', () => {
  const slice = attackFormula({ rank: 3, statMod: 2, toHit: '1d20+5', damage: '1d4+2' });
  assert.deepEqual(slice, { rank: 3, statMod: 2, hitTotal: 5, dice: '1d4', dmgMod: 2 });

  const flat = attackFormula({ toHit: '1d20+3', damage: '1d8' });
  assert.equal(flat.rank, null);
  assert.equal(flat.hitTotal, 3);
  assert.equal(flat.dice, '1d8');
  assert.equal(flat.dmgMod, null);
});

test('hotlistOf, gearSlotsOf, and notesBySection match official Page 2 layout', () => {
  const crawler = {
    hotlist: [
      { name: 'Heal (spell)', itemId: 'spell-heal', text: '2 mana. +2 HB slots.' },
      { name: 'Std. Mana Potion', itemId: 'mana-potion', text: 'Full mana.' },
    ],
    inventory: [
      { itemId: 'spell-heal', name: 'Heal', kind: 'spell', qty: 1, equipped: false, heal: { manaCost: 2 }, usable: true },
      { itemId: 'mana-potion', name: 'Mana Potion', kind: 'consumable', qty: 5, equipped: false, usable: true },
      { itemId: 'bell', name: 'Brass bell on a leather collar', kind: 'apparel', slot: 'accessories', qty: 1, equipped: true },
      { itemId: 'bat', name: 'Baseball bat', kind: 'weapon', qty: 1, equipped: true },
    ],
    notes: [
      { title: 'Past Trauma', text: 'Raised to be livestock.' },
      { title: 'Loose Ends', text: 'Protect Miriam.' },
      { title: 'Regrets', text: 'Never told Miriam.' },
      { title: 'Notes', text: 'Animal crawler.' },
    ],
  };

  const hot = hotlistOf(crawler);
  assert.equal(hot.length, 10);
  assert.equal(hot[0].name, 'Heal (spell)');
  assert.equal(hot[1].qty, 5);
  assert.equal(hot[2], null);

  const gear = gearSlotsOf(crawler);
  assert.equal(gear.find((g) => g.id === 'accessories').items[0].itemId, 'bell');
  assert.equal(gear.find((g) => g.id === 'hands').items[0].itemId, 'bat');

  const sec = notesBySection(crawler);
  assert.match(sec.trauma, /livestock/);
  assert.match(sec.looseEnds, /Miriam/);
  assert.match(sec.regrets, /Never told/);
  assert.equal(sec.notes.length, 1);
});

test('poseArtFor dynamically switches poses for buffs like Protective Bubble and hurt state', () => {
  const carl = {
    art: 'img/art/carl.webp',
    portrait: 'img/carl.jpg',
    hp: 20,
    maxHp: 20,
    effects: [],
    poses: { bubble: 'img/art/carl-bubble.webp', hurt: 'img/art/carl-hurt.webp', cast: 'img/art/carl-cast.webp' },
  };
  assert.equal(poseArtFor(carl), 'img/art/carl.webp');
  assert.equal(poseArtFor(carl, { preferPortrait: true }), 'img/carl.jpg');

  const bubbled = { ...carl, effects: [{ name: 'Protective Bubble', kind: 'buff' }] };
  assert.equal(poseArtFor(bubbled), 'img/art/carl-bubble.webp');
  assert.equal(poseArtFor(bubbled, { preferPortrait: true }), 'img/art/carl-bubble.webp');

  const hurt = { ...carl, hp: 4 };
  assert.equal(poseArtFor(hurt), 'img/art/carl-hurt.webp');
  assert.equal(poseArtFor(carl, { fxKind: 'cast' }), 'img/art/carl-cast.webp');
});

test('killing a monster records it onto crawler.kills for Page 5 ledger', () => {
  const idx = indexPack(demoPack);
  let s = createGame(demoPack);
  s = reduce(s, idx, { type: 'set-scene', sceneId: 'food-court' }).state;
  s = reduce(s, idx, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' }).state;
  const mid = Object.keys(s.encounter.monsters)[0];
  s = reduce(s, idx, { type: 'apply-damage', targetId: mid, amount: 999, rollId: null }).state;
  // Direct roll-less apply-damage has no attacker; test via a crawler attack roll
  const mid2 = Object.keys(s.encounter.monsters)[1];
  s = reduce(s, idx, { type: 'phase-set', phase: 'act' }).state;
  s = reduce(s, idx, { type: 'claim', crawlerId: 'theo', by: 'p1' }).state;
  const mPos = s.board['food-court']?.[mid2];
  if (mPos) s = reduce(s, idx, { type: 'move-token', sceneId: 'food-court', tokenId: 'c:theo', col: mPos.col, row: mPos.row + 1 }).state;
  const sub = reduce(s, idx, { type: 'submit', by: 'p1', crawlerId: 'theo', action: { kind: 'attack', attack: 0, targetId: mid2 } });
  assert.equal(sub.error, undefined, sub.error);
  s = sub.state;
  const qid = s.queue[0].id;
  s = reduce(s, idx, { type: 'resolve-queue', queueId: qid }).state;
  const hitRoll = s.rolls.find((r) => r.purpose === 'to-hit');
  s = reduce(s, idx, { type: 'roll-result', by: 'p1', rollId: hitRoll.id, values: [20] }).state;
  s = reduce(s, idx, { type: 'announce-roll', rollId: hitRoll.id, degree: 'crit' }).state;
  const dmgRoll = s.rolls.find((r) => r.purpose === 'damage');
  s = reduce(s, idx, { type: 'roll-result', by: 'p1', rollId: dmgRoll.id, values: [6, 6] }).state;
  s = reduce(s, idx, { type: 'apply-damage', rollId: dmgRoll.id, amount: 99 }).state;

  const v = publicView(s, idx, demoPack);
  const theo = v.crawlers.find((c) => c.id === 'theo');
  assert.equal(theo.kills.length, 1);
  assert.match(theo.kills[0].name, /Goblin/i);
});
