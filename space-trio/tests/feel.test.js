import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFeel } from '../src/feel.js';
import { BOMB_KEYS, KEYS, pickShipForPad, stickMove } from '../src/input.js';
import { createQuality, deviceClass } from '../src/quality.js';

test('a boss popping freezes, then slows, then the game runs at full speed again', () => {
  const f = createFeel();
  f.hit('bossPop');
  assert.equal(f.tick(0.016), 0);
  assert.ok(f.trauma > 0.9 && f.flash > 0.5);
  const speeds = new Set();
  for (let i = 0; i < 200; i++) speeds.add(f.tick(0.016));
  assert.deepEqual([...speeds], [0, 0.3, 1]);
  assert.equal(f.trauma + f.flash + f.fringe, 0);
});

test('"reduce motion" means no shaking', () => {
  const f = createFeel();
  f.calm = true;
  f.hit('trio');
  assert.equal(f.trauma + f.fringe, 0);
  assert.ok(f.flash < 0.3);
});

test('Auto graphics step down when it stutters and only stay up if the higher level holds', () => {
  const log = [];
  const q = createQuality('high', 'auto', (t) => log.push(t.id));
  const seconds = (fps, n) => { for (let i = 0; i < n; i++) q.second(fps); };
  assert.deepEqual(log, ['balanced']);
  seconds(60, 8); // try the next one up
  seconds(40, 4); // it doesn't hold
  assert.deepEqual(log, ['balanced', 'sharp', 'balanced']);
  seconds(60, 40); // and isn't tried again
  assert.equal(log.length, 3);
  seconds(30, 10);
  assert.equal(log.at(-1), 'lite');
  q.set('sharp');
  seconds(20, 10);
  assert.equal(log.at(-1), 'sharp', 'a level somebody chose is left alone');
});

test('a Fire tablet starts on the lightest graphics', () => {
  const device = deviceClass({ userAgent: 'Mozilla/5.0 (Linux; Android 11; KFTRWI) Silk/120', hardwareConcurrency: 8 });
  assert.equal(device, 'low');
  assert.equal(createQuality(device, 'auto', () => {}).tier, 0);
  assert.equal(deviceClass({ userAgent: 'Mozilla/5.0 (iPhone)' }), 'medium');
});

test('joysticks: small wobbles are ignored, and a long push is a full push', () => {
  assert.deepEqual(stickMove(2, 2, 40), { x: 0, y: 0 });
  assert.deepEqual(stickMove(400, 0, 40), { x: 1, y: 0 });
  assert.equal(stickMove(20, 0, 40).x, 0.5);
});

test('controllers take the ships nobody is flying, pink first; a fourth gets none', () => {
  const ships = [0, 1, 2].map((id) => ({ id, human: false }));
  assert.equal(pickShipForPad(ships, new Map()), 0);
  ships[0].human = true;
  assert.equal(pickShipForPad(ships, new Map()), 1);
  assert.equal(pickShipForPad(ships, new Map([[0, 0], [1, 1], [2, 2]])), -1);
});

test('each player has four keys of their own', () => {
  assert.equal(Object.keys(KEYS).length, 12);
  for (const ship of [0, 1, 2]) assert.deepEqual(Object.values(KEYS).filter((k) => k[0] === ship).map((k) => k[1]).sort(), ['down', 'left', 'right', 'up']);
  for (const [code, ship] of Object.entries(BOMB_KEYS)) assert.ok(!KEYS[code] && ship >= 0 && ship < 3, code);
  assert.deepEqual(new Set(Object.values(BOMB_KEYS)), new Set([0, 1, 2]));
});
