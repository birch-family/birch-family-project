import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// `firebase deploy --only database` (run from the repo root) publishes firebase-database.rules.json.
// These checks keep it pointed at the family database every app uses, and nowhere else.
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const json = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));

test('firebase.json deploys the combined rules to the family database', () => {
  assert.deepEqual(json('firebase.json'), {
    database: [{ instance: 'rpg-gamemaster-default-rtdb', rules: 'firebase-database.rules.json' }],
  });
  assert.deepEqual(json('.firebaserc'), { projects: { default: 'rpg-gamemaster' } });
  assert.ok(json('firebase-database.rules.json').rules, 'the rules file it deploys exists');
});

test('every app config uses that same database', () => {
  const found = new Set();
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (name.startsWith('.') || name === 'node_modules' || name === 'tests' || name === 'tools') continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(m?js|sh)$/.test(name)) {
        for (const m of readFileSync(p, 'utf8').matchAll(/https:\/\/([a-z0-9-]+)\.firebaseio\.com/g)) found.add(m[1]);
      }
    }
  };
  walk(root);
  found.delete('your-project-default-rtdb'); // placeholder in setup instructions
  assert.deepEqual([...found], ['rpg-gamemaster-default-rtdb']);
});
