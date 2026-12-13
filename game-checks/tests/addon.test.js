import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildManifest, DECK_FILES } from '../tools/addon-manifest.mjs';
import { buildData, writLists, placeOf, luaString } from '../tools/addon-data.mjs';
import { ITEMS } from '../src/items.js';
import { CHECKLIST_DB } from '../src/config.js';
import { SALT, ITERATIONS, KEY_LEN, DB_ROOT } from '../src/sync.js';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(app, p), 'utf8');
const lua = read('addon/WarlockSixty/WarlockSixty.lua');
const toc = read('addon/WarlockSixty/WarlockSixty.toc');
const installer = read('addon/install-steamdeck.sh');
const sync = read('addon/sync.sh');

test('addon/version.json is current (run: node game-checks/tools/addon-manifest.mjs)', () => {
  assert.deepEqual(JSON.parse(read('addon/version.json')), buildManifest());
});

test('the addon’s version and interface agree everywhere', () => {
  const version = /^local VERSION = "([\d.]+)"/m.exec(lua)[1];
  const iface = /^local TOC_INTERFACE = (\d+)/m.exec(lua)[1];
  assert.equal(/^## Version: (.+)$/m.exec(toc)[1], version);
  assert.equal(/^## Interface: (\d+)$/m.exec(toc)[1], iface);
  assert.match(toc, /^## SavedVariables: WarlockSixtyDB$/m);
  assert.match(toc, /^WarlockSixty\.lua$/m);
});

test('the Deck installs every file it is meant to, and the installer uses the same database and key recipe', () => {
  assert.deepEqual(DECK_FILES.map((f) => f.path).sort(), [
    'addon/WarlockSixty/Bindings.xml',
    'addon/WarlockSixty/Data.lua',
    'addon/WarlockSixty/JB.lua',
    'addon/WarlockSixty/Shopping.lua',
    'addon/WarlockSixty/WarlockSixty.lua',
    'addon/WarlockSixty/WarlockSixty.toc',
    'addon/sync.sh',
  ]);
  // Every Lua file the game loads is listed in the .toc, and every one of them ships to the Deck.
  const tocFiles = toc.split('\n').map((l) => l.trim()).filter((l) => /\.lua$/.test(l));
  assert.deepEqual(tocFiles, ['Data.lua', 'WarlockSixty.lua', 'Shopping.lua', 'JB.lua']);
  for (const f of tocFiles) assert.ok(DECK_FILES.some((d) => d.path === `addon/WarlockSixty/${f}`), f);
  assert.ok(installer.includes(`DB="${CHECKLIST_DB}"`), 'installer DB matches src/config.js');
  assert.ok(installer.includes(`b"${SALT}", ${ITERATIONS}, dklen=${KEY_LEN / 2}`), 'installer key recipe matches src/sync.js');
  assert.ok(sync.includes(`$DB/${DB_ROOT}/$KEY/game.json`), 'sync.sh uploads where the page reads');
  assert.match(sync, /^SYNC_VERSION="\d+"$/m);
});

test('every key the checklist listens for is one the addon records', () => {
  for (const item of ITEMS) {
    for (const k of item.ev || []) {
      const q = /^q(\d+)$/.exec(k);
      if (q) {
        const id = Number(q[1]);
        assert.ok(id >= 94000 && id < 94500, `${item.id}: ${k} is outside the writ quest range the addon records`);
      } else {
        assert.ok(lua.includes(`"${k}"`), `${item.id}: the addon never records "${k}"`);
      }
    }
  }
});

test('the page’s update command runs the sync script the installer set up; setup finds WoW on an SD card', () => {
  const app = read('src/app.js');
  const update = /const UPDATE = '([^']+)'/.exec(app);
  assert.ok(update, 'src/app.js has an UPDATE command');
  assert.equal(update[1], '~/.config/warlocksixty/sync.sh update; ~/.config/warlocksixty/sync.sh status');
  assert.match(installer, /^CONF="\$HOME\/\.config\/warlocksixty"$/m, 'the installer keeps sync.sh where the update command looks');
  assert.match(sync, /^ {2}update\) update force ;;$/m, 'sync.sh update forces a check');
  assert.match(sync, /^ {2}status\) status ;;$/m);
  // SD cards are separate drives under /run/media: that search must not stop at drive boundaries.
  const media = installer.split('\n').find((l) => /find "\$MEDIA"/.test(l));
  assert.ok(media && !/-xdev/.test(media), 'the SD card search crosses into mounted drives');
  assert.match(installer, /MEDIA="\$\{W60_MEDIA:-\/run\/media\}"/);
  assert.match(installer, /SAVED="\$\(cat "\$CONF\/game-dir"/, 'a re-run reuses the saved game folder');
  const html = read('index.html');
  assert.ok(html.includes('id="copyCmd">Copy update command') && html.includes('id="copyInstall">Copy setup command'));
});

test('Data.lua is current (run: node game-checks/tools/addon-data.mjs)', () => {
  assert.equal(read('addon/WarlockSixty/Data.lua'), buildData());
});

test('every writ run has an Auctionator list: one item name per writ, in checklist order', () => {
  const writs = ITEMS.filter((i) => /^writ-/.test(i.id));
  assert.equal(writs.length, 3);
  for (const i of writs) {
    assert.ok(Array.isArray(i.ah), `${i.id} has ah names`);
    assert.equal(i.ah.length, i.ev.length, `${i.id}: one ah name per writ`);
    assert.equal(i.ah.length, i.w.length, `${i.id}: one ah name per shopping-list line`);
    i.ah.forEach((name, k) => {
      assert.match(name, /^[A-Za-z][\w' -]*[a-z]$/, `${i.id}: "${name}" is a plain item name`);
      assert.ok(i.w[k].startsWith(name), `${i.id}: "${name}" matches line ${k + 1} of the list ("${i.w[k]}")`);
    });
  }
  assert.deepEqual(writLists().map((w) => w.place), ['Gadgetzan', 'Deadwind Pass', 'Blasted Lands']);
  assert.equal(placeOf('Expert writs: Gadgetzan (4)'), 'Gadgetzan');
  assert.equal(luaString('Say "hi" \\o/'), '"Say \\"hi\\" \\\\o/"');
  assert.throws(() => luaString('line\nbreak'));
});

test('the key binding points at the revive button JB.lua makes', () => {
  const xml = read('addon/WarlockSixty/Bindings.xml');
  const jb = read('addon/WarlockSixty/JB.lua');
  const name = /<Binding name="CLICK (\w+):LeftButton" header="(\w+)"/.exec(xml);
  assert.ok(name, 'Bindings.xml has a CLICK binding');
  assert.ok(jb.includes(`CreateFrame("Button", "${name[1]}", UIParent, "SecureActionButtonTemplate")`));
  assert.ok(jb.includes(`BINDING_HEADER_${name[2]} =`));
});

// The simulator plays the addon through a session (writs, kills, a death and revive, the JB menu)
// against a fake WoW API, checks each step and writes the SavedVariables the fixture holds.
// It needs Lua 5.1 (apt install lua5.1). Where that isn't installed, this test says so and skips.
test('addon simulator: revive helper and checklist recording behave, and the fixture is current', (t) => {
  const lua = ['lua5.1', 'lua'].find((cmd) => {
    const v = spawnSync(cmd, ['-v'], { encoding: 'utf8' });
    return !v.error && /Lua 5\.1/.test(`${v.stdout}${v.stderr}`);
  });
  if (!lua) { t.skip('Lua 5.1 is not installed'); return; }
  const dir = mkdtempSync(join(tmpdir(), 'w60-'));
  try {
    const out = join(dir, 'sv.lua');
    const r = spawnSync(lua, ['tools/addon-sim.lua', 'addon/WarlockSixty', out], { cwd: app, encoding: 'utf8' });
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, /SIM OK/);
    assert.equal(readFileSync(out, 'utf8'), read('tests/fixtures/savedvariables.lua'),
      'fixture is stale: run lua5.1 tools/addon-sim.lua addon/WarlockSixty tests/fixtures/savedvariables.lua');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the checklist page shows the published addon version next to the hub version', () => {
  const html = read('index.html');
  const pill = /<span id="addonVer" data-addon-version>([^<]*)<\/span>/.exec(html);
  assert.ok(pill, 'index.html has the Deck addon pill');
  assert.equal(pill[1], `v${buildManifest().addon}`, 'run: update the Deck addon pill in index.html to the new VERSION');
  assert.match(html, /<span class="vp-l">Hub<\/span> <span data-repo-version>/);
});
