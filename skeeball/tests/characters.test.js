import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { CHARACTERS, characterFor } from '../src/characters.js';

test('every bowler is complete, different, and has a portrait for the chooser', () => {
  assert.ok(CHARACTERS.length >= 5);
  assert.equal(new Set(CHARACTERS.map((c) => c.id)).size, CHARACTERS.length);
  assert.equal(new Set(CHARACTERS.map((c) => c.name)).size, CHARACTERS.length);
  for (const c of CHARACTERS) {
    for (const k of ['line', 'top', 'sleeve', 'collar', 'style']) assert.equal(typeof c[k], 'string', `${c.id}.${k}`);
    for (const k of ['size', 'head', 'legs', 'body', 'arms', 'wide']) assert.ok(c[k] > 0.5 && c[k] < 2, `${c.id}.${k}`);
    for (const k of ['skin', 'hair', 'iris', 'main', 'trim', 'accent', 'pants', ...(c.style === 'ponytail' ? ['hairTip'] : [])]) assert.match(c[k], /^#[0-9a-f]{6}$/, `${c.id}.${k}`);
    assert.equal(c.shoe.length, 3);
    assert.ok(existsSync(new URL(`../cast/${c.id}.jpg`, import.meta.url)), `cast/${c.id}.jpg (run skeeball/tools/portraits.mjs)`);
  }
});

test('the bowler from last time comes back, and an unknown one falls back to the first', () => {
  assert.equal(characterFor('volt').name, 'Volt');
  assert.equal(characterFor(undefined), CHARACTERS[0]);
  assert.equal(characterFor('nobody'), CHARACTERS[0]);
});
