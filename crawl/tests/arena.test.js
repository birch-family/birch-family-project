import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monsterLook, figureHeight, BODIES } from '../src/look.js';
import { worldOf, floorSize, frameFight, facing } from '../src/arenalayout.js';
import { createGovernor, GFX_LEVELS } from '../src/gfxauto.js';

test('a monster with no look gets one from its name and description', () => {
  assert.equal(monsterLook({ name: 'Pretzel Goblin', description: 'Small and twisted.' }).body, 'goblin');
  assert.equal(monsterLook({ name: 'Battle Ape', description: 'A brown-furred brute.' }).body, 'ape');
  assert.equal(monsterLook({ name: 'Battle Ape', description: 'A brown-furred brute.' }).fur, '#7a5233');
  assert.equal(monsterLook({ name: 'Ooze', description: 'It drips.' }).body, 'blob');
  assert.equal(monsterLook({ name: 'Bat swarm' }).body, 'flyer');
  assert.equal(monsterLook({ name: 'Mystery' }).body, 'humanoid');
  assert.deepEqual(monsterLook({ name: 'Thug', description: 'Swings a club. Wears a hat.' }).extras, ['hat', 'club']);
});

test('a pack look wins over the guesses; bad values fall back', () => {
  const L = monsterLook({ name: 'Goblin', description: 'red', look: { body: 'blob', skin: '#123456', eyes: 'not a colour', extras: ['crown', 'laser'] } });
  assert.equal(L.body, 'blob');
  assert.equal(L.skin, '#123456');
  assert.match(L.eyes, /^#/);
  assert.deepEqual(L.extras, ['crown']);
  assert.ok(BODIES.includes(monsterLook({ look: { body: 'dragon' } }).body));
});

test('bosses stand taller and wear a crown unless their look says otherwise', () => {
  const boss = monsterLook({ name: 'King', boss: true });
  assert.ok(boss.height > monsterLook({ name: 'King' }).height);
  assert.ok(boss.extras.includes('crown'));
  assert.deepEqual(monsterLook({ name: 'King', boss: true, look: { extras: [] } }).extras, []);
  assert.ok(figureHeight('Huge') > figureHeight('Large (5)'));
  assert.ok(figureHeight('Large (5)') > figureHeight(undefined));
  assert.ok(figureHeight('small') < figureHeight('medium'));
});

test('the arena lays the battle map flat, one unit per cell, centred', () => {
  const grid = { width: 1920, height: 1080, cell: 96 };
  assert.deepEqual(worldOf(grid, 960, 540), { x: 0, z: 0 });
  assert.deepEqual(worldOf(grid, 960 + 96, 540 - 192), { x: 1, z: -2 });
  assert.deepEqual(floorSize(grid), { w: 20, d: 11.25 });
});

test('the camera frames everyone in the fight, further back when they are spread out', () => {
  const close = frameFight([{ x: 0, z: 0 }, { x: 1, z: 0 }]);
  const wide = frameFight([{ x: -8, z: 0 }, { x: 8, z: 3 }]);
  assert.equal(wide.x, 0);
  assert.equal(wide.z, 1.5);
  assert.ok(wide.dist > close.dist);
  assert.ok(frameFight([]).dist > 0);
});

test('figures face the other side', () => {
  assert.equal(facing({ x: 5 }, [{ x: 0 }, { x: 1 }]), -1);
  assert.equal(facing({ x: -5 }, [{ x: 0 }]), 1);
});

test('Auto graphics steps down after two slow seconds and only climbs after holding steady', () => {
  const g = createGovernor({ start: 1 });
  assert.equal(g.feed(40), 1);
  assert.equal(g.feed(40), 0, 'two slow seconds: down a level');
  for (let i = 0; i < 7; i += 1) assert.equal(g.feed(60), 0);
  assert.equal(g.feed(60), 0, 'never back past a level it failed to hold');
  const h = createGovernor({ start: 1 });
  for (let i = 0; i < 7; i += 1) h.feed(60);
  assert.equal(h.feed(60), 2, 'eight steady seconds: try the next level up');
  h.feed(50); h.feed(50); h.feed(50);
  assert.equal(h.feed(50), 1, 'it did not hold: back down');
  for (let i = 0; i < 20; i += 1) h.feed(60);
  assert.equal(h.level, 1, 'and it does not try again');
  assert.equal(GFX_LEVELS.length, 3);
});

test('the pack checker warns about a look it can not use', async () => {
  const { validatePack } = await import('../src/pack.js');
  const { readFileSync } = await import('node:fs');
  const pack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));
  assert.deepEqual(validatePack(pack).warnings.filter((w) => /look/.test(w)), []);
  pack.monsters[0].look = { body: 'dragon', fur: 'brown', extras: ['laser'] };
  const w = validatePack(pack).warnings.filter((x) => /look/.test(x));
  assert.equal(w.length, 3);
  pack.monsters[0].look = 'big';
  assert.ok(validatePack(pack).errors.some((e) => /look must be an object/.test(e)));
});
