import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validatePack, applySheetSet, sheetSetsOf, DEFAULT_SHEETS } from '../src/pack.js';
import { createGame } from '../src/state.js';

const demo = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));

/** The demo pack on Floor 2, plus a "Level 1" set that swaps one crawler's sheet. */
function withSet() {
  const p = structuredClone(demo);
  for (const c of p.crawlers) c.floor = 2;
  const low = structuredClone(p.crawlers[0]);
  low.level = 1;
  low.floor = 1;
  low.health = { max: 10, boxes: 10 };
  p.sheetSets = [{ id: 'floor-1', label: 'Level 1 sheets', note: 'Harder.', crawlers: [low] }];
  return p;
}

test('a pack with no sheet sets offers only its own sheets', () => {
  assert.deepEqual(sheetSetsOf(demo).map((s) => s.id), [DEFAULT_SHEETS]);
  assert.equal(applySheetSet(demo, 'floor-1'), demo, 'an unknown set leaves the pack alone');
  assert.equal(applySheetSet(demo, DEFAULT_SHEETS), demo);
});

test('sheet sets are listed after the pack’s own sheets', () => {
  const p = withSet();
  p.sheetsLabel = 'Second Floor sheets';
  assert.deepEqual(sheetSetsOf(p).map((s) => [s.id, s.label]), [[DEFAULT_SHEETS, 'Second Floor sheets'], ['floor-1', 'Level 1 sheets']]);
  assert.equal(sheetSetsOf(p)[1].note, 'Harder.');
});

test('applying a sheet set swaps those crawlers and keeps the rest, in order', () => {
  const p = withSet();
  const q = applySheetSet(p, 'floor-1');
  assert.deepEqual(q.crawlers.map((c) => c.id), p.crawlers.map((c) => c.id));
  assert.equal(q.crawlers[0].level, 1);
  assert.equal(q.crawlers[0].health.max, 10);
  assert.equal(q.crawlers[1], p.crawlers[1]);
  assert.equal(p.crawlers[0].health.max, demo.crawlers[0].health.max, 'the original pack is untouched');
});

test('Level 1 sheets still play on the adventure’s floor', () => {
  const q = applySheetSet(withSet(), 'floor-1');
  assert.equal(q.startFloor, 2, 'the dungeon floor comes from the adventure, not the swapped sheet');
  const game = createGame(q, { sheets: 'floor-1' });
  assert.equal(game.clock.floor, 2);
  assert.equal(game.sheets, 'floor-1');
  assert.equal(game.crawlers[q.crawlers[0].id].hp, 10);
});

test('a new game records the pack’s own sheets by default', () => {
  assert.equal(createGame(demo).sheets, DEFAULT_SHEETS);
});

test('sheet sets are checked like the pack’s crawlers', () => {
  const p = withSet();
  assert.deepEqual(validatePack(p).errors, []);
  p.sheetSets[0].crawlers[0].attacks[0].damage = '1d';
  p.sheetSets[0].crawlers.push({ ...structuredClone(p.crawlers[1]), id: 'stranger' });
  const v = validatePack(p);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.includes('sheet set "floor-1" crawler') && e.includes('damage')), v.errors.join('\n'));
  assert.ok(v.errors.some((e) => e.includes('"stranger"')), v.errors.join('\n'));
  const q = withSet();
  q.sheetSets[0].id = DEFAULT_SHEETS;
  assert.ok(validatePack(q).errors.some((e) => e.includes('needs an id')));
});
