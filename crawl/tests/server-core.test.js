import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { safeJoin, isLoopback, GM_MESSAGE_TYPES, PUBLIC_MESSAGE_TYPES } from '../src/server-core.js';

test('safeJoin keeps requests inside the folder', () => {
  const base = resolve('/srv/content');
  assert.equal(safeJoin(base, 'img/goblin.png'), join(base, 'img', 'goblin.png'));
  assert.equal(safeJoin(base, '../secret.txt'), null);
  assert.equal(safeJoin(base, 'img/../../etc/passwd'), null);
  assert.equal(safeJoin(base, '/etc/passwd'), join(base, 'etc', 'passwd'), 'absolute paths are treated as relative');
  assert.equal(safeJoin(base, '.git/config'), null);
  assert.equal(safeJoin(base, 'img/.hidden.png'), null);
  assert.equal(safeJoin(base, 'a\0b'), null);
});

test('only this machine counts as the GM without a key', () => {
  assert.ok(isLoopback('127.0.0.1'));
  assert.ok(isLoopback('::ffff:127.0.0.1'));
  assert.ok(!isLoopback('192.168.1.20'));
});

test('phones can only send hello, intents and 🐞 marks', () => {
  assert.deepEqual([...PUBLIC_MESSAGE_TYPES].sort(), ['bug', 'hello', 'intent']);
  for (const t of PUBLIC_MESSAGE_TYPES) assert.ok(!GM_MESSAGE_TYPES.has(t));
});
