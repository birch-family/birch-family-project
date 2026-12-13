import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UP_J_MAX, STATE_Z_MAX, STATE_J_MAX, STALE_MS } from '../src/net/cloud.js';
import { DB_ROOT_PATH } from '../src/net/config.js';
import { combinedRules } from '../../nerf-gun-fight/tools/firebase-rules.mjs';
import { createOutbox, createFeats, packPose, MAX_PARTY, generateClientId } from '../src/party.js';

const here = dirname(fileURLToPath(import.meta.url));
const own = JSON.parse(readFileSync(join(here, '..', 'firebase-rules.json'), 'utf8')).rules;
const room = own.roadster.rooms.$roomId;

test('the rooms live where the game looks for them', () => {
  assert.equal(DB_ROOT_PATH, 'roadster/rooms');
});

test('size caps and the stale age match firebase-rules.json', () => {
  assert.match(room.up.inputs.$playerId.j['.validate'], new RegExp(`length <= ${UP_J_MAX}\\b`));
  assert.match(room.state.z['.validate'], new RegExp(`length <= ${STATE_Z_MAX}\\b`));
  assert.match(room.state.j['.validate'], new RegExp(`length <= ${STATE_J_MAX}\\b`));
  assert.match(room['.write'], new RegExp(`now - ${STALE_MS}\\b`));
});

test('a worst-case player update fits the rules cap', () => {
  const out = createOutbox();
  const flat = [];
  for (let i = 0; i < 200; i++) flat.push(123456, -123.45, 67.89, -101.23);
  out.add(flat);
  const feats = createFeats();
  for (let i = 0; i < 9; i++) feats.add('x'.repeat(60), 99999);
  const car = { x: -1234.567, y: 123.456, z: -1234.567, yaw: -3.14159, pitch: -1.2345, roll: -1.2345, vx: -99.99, vy: -99.99, vz: -99.99, grounded: true, boost: 1, jet: 1 };
  const j = JSON.stringify({ p: packPose(car), s: 9999999, b: out.unacked(), a: 9999999, f: feats.list });
  assert.ok(j.length <= UP_J_MAX, `${j.length} > ${UP_J_MAX}`);
});

test('the party order fits the meta cap', () => {
  const ids = Array.from({ length: MAX_PARTY }, () => generateClientId());
  const order = ids.join(',');
  const cap = Number(room.down.meta.order['.validate'].match(/length <= (\d+)/)[1]);
  assert.ok(order.length <= cap);
  for (const id of ids) assert.match(id, /^[a-zA-Z0-9_-]{3,32}$/);
});

test('firebase-database.rules.json at the repo root is the complete, current rule set', () => {
  const committed = JSON.parse(readFileSync(join(here, '..', '..', 'firebase-database.rules.json'), 'utf8'));
  assert.deepEqual(committed, combinedRules(), 'run: node nerf-gun-fight/tools/firebase-rules.mjs firebase-database.rules.json');
  assert.deepEqual(committed.rules.roadster, own.roadster);
});
