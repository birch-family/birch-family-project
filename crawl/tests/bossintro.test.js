// A boss intro carries what the monster looks like, so the TV can draw it (as the fight arena
// will) when the pack has no picture of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';

const fresh = () => JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));

test('the boss intro carries the monster’s look, size and description', () => {
  const pack = fresh();
  const boss = pack.monsters.find((m) => m.boss);
  boss.look = { body: 'ape', cloth: '#ff7fb0', extras: ['visor', 'club'] };
  boss.size = 'Large';
  const r = reduce(createGame(pack), indexPack(pack), { type: 'boss-intro', monsterId: boss.id }, 1000);
  assert.equal(r.error, undefined);
  const f = r.fx.find((x) => x.kind === 'boss');
  assert.deepEqual(f.look, boss.look);
  assert.equal(f.size, 'Large');
  assert.equal(f.description, boss.description || '');
});

test('a boss with no look in the pack sends none, and the TV works it out from the words', () => {
  const pack = fresh();
  const boss = pack.monsters.find((m) => m.boss);
  delete boss.look;
  const r = reduce(createGame(pack), indexPack(pack), { type: 'boss-intro', monsterId: boss.id }, 1000);
  const f = r.fx.find((x) => x.kind === 'boss');
  assert.equal(f.look, null);
  assert.equal(f.name, boss.name);
});
