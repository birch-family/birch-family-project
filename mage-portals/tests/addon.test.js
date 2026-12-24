// Mage Portals: the chat reader on made-up lines, and the addon played through a fake WoW.
// Both need Lua 5.1 (apt install lua5.1); without it they say so and skip. CI always has it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DECK_FILES } from '../../game-checks/tools/addon-manifest.mjs';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(app, p), 'utf8').replace(/\r\n/g, '\n');
const lua = ['lua5.1', 'lua'].find((c) => /Lua 5\.1/.test(((r) => `${r.stdout}${r.stderr}`)(spawnSync(c, ['-v'], { encoding: 'utf8' }))));

for (const [name, script, ok] of [
  ['the chat reader understands every line in tests/lines.txt', 'tools/try-parse.lua', /, 0 wrong/],
  ['the addon keeps its rules in a fake WoW', 'tools/sim.lua', /SIM OK/],
]) {
  test(name, (t) => {
    if (!lua) { t.skip('Lua 5.1 is not installed'); return; }
    const r = spawnSync(lua, [script], { cwd: app, encoding: 'utf8' });
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, ok);
  });
}

test('the version agrees, and every file is loaded and reaches the Deck', () => {
  const toc = read('addon/MagePortals/MagePortals.toc');
  assert.equal(/^## Version: (.+)$/m.exec(toc)[1], /^local VERSION = "([\d.]+)"/m.exec(read('addon/MagePortals/MagePortals.lua'))[1]);
  const files = readdirSync(join(app, 'addon/MagePortals')).sort();
  const loaded = toc.split('\n').filter((l) => /\.lua$/.test(l));
  assert.deepEqual(files.filter((f) => f.endsWith('.lua')), [...loaded].sort());
  const deck = DECK_FILES.map((f) => f.path).filter((p) => p.includes('/MagePortals/')).map((p) => p.split('/').pop()).sort();
  assert.deepEqual(deck, files);
});
