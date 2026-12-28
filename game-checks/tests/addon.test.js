import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync, existsSync, mkdtempSync, mkdirSync, rmSync, chmodSync, statSync, utimesSync } from 'node:fs';
import { spawnSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildManifest, DECK_FILES } from '../tools/addon-manifest.mjs';
import { buildData, ahListName, luaString } from '../tools/addon-data.mjs';
import { ITEMS } from '../src/items.js';
import { CHECKLIST_DB } from '../src/config.js';
import { lastDaily, lastWeekly, isDone, parseSavedVariables, readGame } from '../src/model.js';
import { cleanLog, isCustomId, SALT, ITERATIONS, KEY_LEN, DB_ROOT } from '../src/sync.js';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(app, p), 'utf8').replace(/\r\n/g, '\n');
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
  assert.match(toc, /^## SavedVariables: WarlockSixtyDB, WarlockSixtyBoard$/m);
  assert.match(toc, /^WarlockSixty\.lua$/m);
});

test('the Deck installs every file it is meant to, and the installer uses the same database and key recipe', () => {
  assert.deepEqual(DECK_FILES.map((f) => f.path).sort(), [
    'addon/WarlockSixty/Bindings.xml',
    'addon/WarlockSixty/Board.lua',
    'addon/WarlockSixty/Checklist.lua',
    'addon/WarlockSixty/Data.lua',
    'addon/WarlockSixty/Disenchant.lua',
    'addon/WarlockSixty/Hunt.lua',
    'addon/WarlockSixty/Hunter.lua',
    'addon/WarlockSixty/JB.lua',
    'addon/WarlockSixty/Places.lua',
    'addon/WarlockSixty/Dots.lua',
    'addon/WarlockSixty/RaidBuffs.lua',
    'addon/WarlockSixty/Stones.lua',
    'addon/WarlockSixty/Rares.lua',
    'addon/WarlockSixty/Recap.lua',
    'addon/WarlockSixty/Rules.lua',
    'addon/WarlockSixty/Shopping.lua',
    'addon/WarlockSixty/Tools.lua',
    'addon/WarlockSixty/WarlockSixty.lua',
    'addon/WarlockSixty/WarlockSixty.toc',
    'addon/WarlockSixty/Worth.lua',
    'addon/sync.sh',
    // Mage Portals, the family's other addon (mage-portals/tests checks the list is complete)
    '../mage-portals/addon/MagePortals/Bindings.xml',
    '../mage-portals/addon/MagePortals/Arrows.lua',
    '../mage-portals/addon/MagePortals/Board.lua',
    '../mage-portals/addon/MagePortals/Log.lua',
    '../mage-portals/addon/MagePortals/MagePortals.lua',
    '../mage-portals/addon/MagePortals/MagePortals.toc',
    '../mage-portals/addon/MagePortals/Parse.lua',
    '../mage-portals/addon/MagePortals/Tip.lua',
    '../mage-portals/addon/MagePortals/Window.lua',
  ].sort());
  // Every Lua file the game loads is listed in the .toc, and every one of them ships to the Deck.
  const tocFiles = toc.split('\n').map((l) => l.trim()).filter((l) => /\.lua$/.test(l));
  assert.deepEqual(tocFiles, ['Data.lua', 'Board.lua', 'Rules.lua', 'Disenchant.lua', 'WarlockSixty.lua', 'Hunter.lua', 'Rares.lua', 'Hunt.lua', 'Shopping.lua', 'Checklist.lua', 'RaidBuffs.lua', 'Stones.lua', 'Tools.lua', 'Worth.lua', 'Places.lua', 'Dots.lua', 'Recap.lua', 'JB.lua']);
  for (const f of tocFiles) assert.ok(DECK_FILES.some((d) => d.path === `addon/WarlockSixty/${f}`), f);
  assert.ok(installer.includes(`DB="${CHECKLIST_DB}"`), 'installer DB matches src/config.js');
  assert.ok(installer.includes(`b"${SALT}", ${ITERATIONS}, dklen=${KEY_LEN / 2}`), 'installer key recipe matches src/sync.js');
  assert.ok(sync.includes(`ROOT="$DB/${DB_ROOT}/$KEY"`) && sync.includes('"$ROOT/game.json"'), 'sync.sh uploads where the page reads');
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
  assert.match(sync, /^ {2}update\) update force;/m, 'sync.sh update forces a check');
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

test('writ runs are one-time, and each has an Auctionator list: one item name per writ, in checklist order', () => {
  const writs = ITEMS.filter((i) => /^writ-/.test(i.id));
  assert.deepEqual(writs.map((i) => i.id), ['writ-gz', 'writ-dw', 'writ-bl']);
  for (const i of writs) {
    assert.equal(i.s, 'once', `${i.id}: writs can only be turned in once per character`);
    assert.ok(Array.isArray(i.ah), `${i.id} has ah names`);
    assert.equal(i.ah.length, i.ev.length, `${i.id}: one ah name per writ`);
  }
  assert.equal(new Set(writs.flatMap((i) => i.ev)).size, writs.reduce((n, i) => n + i.ev.length, 0), 'no writ quest is in two runs');
});

test('any item with Auctionator searches gets its own list, made from the checklist data', () => {
  const withAh = ITEMS.filter((i) => i.ah);
  assert.ok(withAh.length >= 3);
  for (const i of withAh) {
    assert.ok(i.ah.length > 0, `${i.id}: at least one search`);
    i.ah.forEach((name, k) => {
      assert.match(name, /^[A-Za-z][\w' -]*[a-z]$/, `${i.id}: "${name}" is a plain item name`);
      if (i.w) assert.ok(i.w[k].startsWith(name), `${i.id}: "${name}" matches line ${k + 1} of the list ("${i.w[k]}")`);
    });
    if (i.w) assert.equal(i.ah.length, i.w.length, `${i.id}: one ah name per shopping-list line`);
  }
  const names = withAh.map((i) => ahListName(i.t));
  assert.equal(new Set(names).size, names.length, 'no two items make the same Auctionator list');
  assert.equal(ahListName('Expert writs: Gadgetzan (4)'), 'JB: Expert writs: Gadgetzan');
  assert.equal(ahListName('Raid consumables'), 'JB: Raid consumables');
  // A new item with ah needs nothing else: Data.lua carries its searches and list name, and
  // Checklist.lua gives every such item the button. No per-item table to keep in step.
  const data = buildData({ items: [{ id: 'pots', s: 'weekly', t: 'Raid consumables', ah: ['Major Mana Potion', 'Flask of Supreme Power'] }] });
  assert.match(data, /\{ id = "pots", s = "weekly", t = "Raid consumables", ah = \{ "Major Mana Potion", "Flask of Supreme Power" \}, ahn = "JB: Raid consumables" \}/);
  assert.doesNotMatch(buildData(), /WRITS/, 'no separate writ table');
  const checklist = read('addon/WarlockSixty/Checklist.lua');
  assert.match(checklist, /if hasList\(item\) or item\.prof then\s+r\.ah = CreateFrame/, 'the button comes from the item data (and every profession row has one)');
  assert.match(checklist, /if done then r\.ah:Hide\(\)/, 'and goes once the item is done');
  assert.equal(luaString('Say "hi" \\o/'), '"Say \\"hi\\" \\\\o/"');
  assert.equal(luaString('59–60'), '"59\\226\\128\\14760"', 'non-ASCII goes in as UTF-8 bytes');
  assert.throws(() => luaString('line\nbreak'));
});

test('the key bindings point at the revive button and the checklist window', () => {
  const xml = read('addon/WarlockSixty/Bindings.xml');
  const jb = read('addon/WarlockSixty/JB.lua');
  assert.match(xml, /<Binding name="JBCHECKLIST">JBChecklist_Toggle\(\)<\/Binding>/);
  assert.match(read('addon/WarlockSixty/Checklist.lua'), /^function JBChecklist_Toggle\(\)/m);
  assert.match(jb, /^BINDING_NAME_JBCHECKLIST = /m);
  assert.match(xml, /<Binding name="JBHUNTTARGET">JBHunt_Target\(\)<\/Binding>/);
  assert.match(read('addon/WarlockSixty/Hunt.lua'), /^function JBHunt_Target\(\)/m);
  assert.match(read('addon/WarlockSixty/Hunt.lua'), /^BINDING_NAME_JBHUNTTARGET = /m);
  const name = /<Binding name="CLICK (\w+):LeftButton" header="(\w+)"/.exec(xml);
  assert.ok(name, 'Bindings.xml has a CLICK binding');
  assert.ok(jb.includes(`CreateFrame("Button", "${name[1]}", UIParent, "SecureActionButtonTemplate")`));
  assert.ok(jb.includes(`BINDING_HEADER_${name[2]} =`));
});

const luaCmd = () => ['lua5.1', 'lua'].find((cmd) => {
  const v = spawnSync(cmd, ['-v'], { encoding: 'utf8' });
  return !v.error && /Lua 5\.1/.test(`${v.stdout}${v.stderr}`);
});

// The in-game window must agree with the page on every reset and every tick.
test('the addon’s Rules.lua matches the page’s model.js (resets, game records, ticks)', (t) => {
  const lua = luaCmd();
  if (!lua) { t.skip('Lua 5.1 is not installed'); return; }
  const start = Date.parse('2026-12-01T00:00:00Z') / 1000;
  const times = [];
  for (let k = 0; k < 400; k++) times.push(start + k * 4357); // every ~73 minutes for 20 days
  times.push(Date.parse('2026-12-15T15:00:00Z') / 1000, Date.parse('2026-12-15T14:59:59Z') / 1000);
  const items = [{ id: 'd', s: 'daily', ev: ['x', 'y'] }, { id: 'w', s: 'weekly', ev: ['x'] }, { id: 'o', s: 'once', ev: ['y'] }, { id: 'm', s: 'daily' }];
  const cases = [];
  for (const now of times) {
    for (const [n, item] of items.entries()) {
      const ev = { x: now - ((n + 1) * 9000), y: now - 86400 * (n % 2) - 600 };
      const rec = n === 3 ? { d: true, a: (now - 3600) * 1000 } : (n === 1 ? { d: false, a: (now - 4000) * 1000 } : undefined);
      cases.push({ now, item, ev, rec });
    }
  }
  const script = [
    'local ns = {}',
    `assert(loadfile(${JSON.stringify(join(app, 'addon/WarlockSixty/Rules.lua'))}))("x", ns)`,
    'local R = ns.rules',
    ...cases.map(({ now, item, ev, rec }) => `print(R.lastDaily(${now}), R.lastWeekly(${now}), R.isDone({ s = "${item.s}"${item.ev ? `, ev = { ${item.ev.map((k) => `"${k}"`).join(', ')} }` : ''} }, ${rec ? `{ d = ${rec.d}, a = ${rec.a} }` : 'nil'}, { x = ${ev.x}, y = ${ev.y} }, ${now}))`),
  ].join('\n');
  const r = spawnSync(lua, ['-'], { input: script, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.replace(/\r\n/g, '\n').trim().split('\n');
  assert.equal(lines.length, cases.length);
  cases.forEach(({ now, item, ev, rec }, k) => {
    const want = `${lastDaily(now * 1000) / 1000}\t${lastWeekly(now * 1000) / 1000}\t${isDone(item, rec, ev, now * 1000)}`;
    assert.equal(lines[k], want, `case ${k} at ${new Date(now * 1000).toISOString()} (${item.s})`);
  });
});

// The Deck's sync script, run for real in a scratch home with stand-ins for curl and pgrep.
function fakeDeck() {
  const dir = mkdtempSync(join(tmpdir(), 'w60deck-'));
  const conf = join(dir, 'home/.config/warlocksixty');
  const saved = join(dir, 'game/WTF/Account/ACC/SavedVariables');
  mkdirSync(conf, { recursive: true });
  mkdirSync(saved, { recursive: true });
  mkdirSync(join(dir, 'bin'));
  mkdirSync(join(dir, 'srv'));
  writeFileSync(join(conf, 'sync.sh'), sync);
  writeFileSync(join(conf, 'game-dir'), `${join(dir, 'game')}\n`);
  writeFileSync(join(conf, 'key'), 'a'.repeat(48));
  writeFileSync(join(conf, 'db'), 'https://db.invalid\n');
  writeFileSync(join(dir, 'bin/curl'), `#!/bin/bash
out=""; url=""; put=""; data=""
while [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift;; -X) put="$2"; shift;; --data-binary) data="\${2#@}"; shift;; http*) url="$1";; esac; shift; done
b="$(basename "\${url%%\\?*}")"
if [ "$put" = DELETE ]; then echo "$b" >> "${dir}/srv/deleted"; exit 0; fi
if [ -n "$put" ]; then [ "$data" = - ] || exec < "$data"; tee "${dir}/srv/put-$b" >> "${dir}/srv/puts-$b"; echo >> "${dir}/srv/puts-$b"; exit 0; fi
f="${dir}/srv/$b"; [ -f "$f" ] || exit 22
if [ -n "$out" ]; then cp "$f" "$out"; else cat "$f"; fi
`);
  writeFileSync(join(dir, 'bin/pgrep'), `#!/bin/bash\n[ -f "${dir}/wow-running" ]\n`);
  chmodSync(join(dir, 'bin/curl'), 0o755);
  chmodSync(join(dir, 'bin/pgrep'), 0o755);
  const sv = join(saved, 'WarlockSixty.lua');
  writeFileSync(sv, read('tests/fixtures/savedvariables.lua'));
  const env = { PATH: `${join(dir, 'bin')}:/usr/bin:/bin`, HOME: join(dir, 'home'), NO_PROXY: '*', no_proxy: '*' };
  const run = (...args) => spawnSync('bash', [join(conf, 'sync.sh'), ...args], { env, encoding: 'utf8' });
  return { dir, conf, sv, env, run };
}

const hasDeckShell = () => process.platform !== 'win32'
  && spawnSync('python3', ['--version']).status === 0
  && spawnSync('bash', ['--version']).status === 0;

test('a saved file longer than the database takes still arrives whole, with all the page reads', (t) => {
  if (!hasDeckShell()) { t.skip('POSIX bash + python3 required'); return; }
  const d = fakeDeck();
  try {
    const sent = () => JSON.parse(readFileSync(join(d.dir, 'srv/put-game.json'), 'utf8')).sv;
    const small = read('tests/fixtures/savedvariables.lua');
    assert.equal(d.run('upload').status, 0);
    assert.deepEqual(readGame(parseSavedVariables(sent())), readGame(parseSavedVariables(small)), 'nothing the page reads is left out');

    // What only the addon reads grows (item names here); the tricky bits of WoW's format stay right.
    const names = Array.from({ length: 3000 }, (_, i) => `["${i}"] = "Item \\"${i}\\" { – ] \\\\",`).join('\n');
    const big = small.replaceAll('["class"] =', `["itemNames2"] = {\n${names}\n},\n["class"] =`)
      .replace('["diag"] = {', '["diag"] = {\n["food2"] = "a \\"}\\" – b\\\\",\n["camp2"] = "-- no comment",\n["list"] = {\n"x", -- [1]\n2.5, -- [2]\n},');
    assert.ok(big.length > 60000 && big !== small);
    writeFileSync(d.sv, big);
    utimesSync(d.sv, new Date(Date.now() + 5000), new Date(Date.now() + 5000));
    assert.equal(d.run('upload').status, 0);
    assert.ok(sent().length < 60000, `${sent().length} characters`);
    const got = parseSavedVariables(sent());
    assert.deepEqual(readGame(got), readGame(parseSavedVariables(big)));
    assert.equal(got.diag.food2, 'a "}" – b\\');
    assert.deepEqual(got.diag.list, { 1: 'x', 2: 2.5 });

    // Too long even so: whole parts go, and what's left can still be read.
    const long = Array.from({ length: 1500 }, (_, i) => `[${i + 100}] = { ["q"] = ${i}, ["t"] = 1797300471, ["title"] = "A quest with a name" },`).join('\n');
    writeFileSync(d.sv, big.replaceAll('["log"] = {', `["log"] = {\n${long}`));
    utimesSync(d.sv, new Date(Date.now() + 9000), new Date(Date.now() + 9000));
    assert.equal(d.run('upload').status, 0);
    assert.ok(sent().length < 60000);
    const g = readGame(parseSavedVariables(sent()));
    assert.equal(g.log.length, 0);
    assert.ok(g.profits.length && Object.keys(g.ev).length, 'the rest is there');
    assert.match(readFileSync(join(d.conf, 'sync.log'), 'utf8'), /too long, left out log/);

    // Sent once, and again only when a new sync script takes over.
    const puts = () => readFileSync(join(d.dir, 'srv/puts-game.json'), 'utf8').split('\n').filter((l) => l.trim()).length;
    const n = puts();
    d.run('upload');
    assert.equal(puts(), n, 'the same file isn’t sent twice');
    const { atime, mtime } = statSync(d.sv);
    writeFileSync(join(d.conf, 'uploaded'), ''); // as version 7 left it
    utimesSync(join(d.conf, 'uploaded'), atime, mtime);
    d.run('upload');
    assert.equal(puts(), n + 1, 'the new script sends it again');
  } finally {
    rmSync(d.dir, { recursive: true, force: true });
  }
});

test('the Deck sends WoW’s crash reports to Saved logs once, short and without names', (t) => {
  if (!hasDeckShell()) { t.skip('POSIX bash + python3 required'); return; }
  const d = fakeDeck();
  try {
    const sent = () => readdirSync(join(d.dir, 'srv')).filter((f) => /^put-mcrash/.test(f)).map((f) => ({ id: f.slice(4, -5), ...JSON.parse(readFileSync(join(d.dir, 'srv', f), 'utf8')) }));
    assert.match(d.run('crashes').stdout, /No WoW crash reports found/);
    const errors = join(d.dir, 'game/Errors');
    mkdirSync(join(errors, '2026-12-27 18.01.02'), { recursive: true });
    const report = [
      'World of Warcraft: Forever (build 71619)', 'Exe:      C:\\users\\steamuser\\Wow.exe', 'Computer Name: my-deck', 'Realm: Somerealm', 'Account: 12345#1', 'Player Name: Testlock', 'Contact: someone@example.com Birchy#12345 Player-4-00AB12CD',
      'ERROR #132 (0x85100084) Fatal exception!', 'Exception: 0xC0000005 (ACCESS_VIOLATION) at 0033:00007FF6A1B2C3D4', 'The instruction at "0x00007FF6A1B2C3D4" referenced memory at "0x0000000000000000".', 'Zone: The Barrow Deeps',
      ...Array.from({ length: 900 }, (_, i) => `00007FF6A1B2${i} C3 48 8B 05 11 22 33 44 55 66 ........`),
      ...Array.from({ length: 900 }, (_, i) => `DBG-MODULE<module${i}.dll> 0x00007FF6 loaded from the system folder`),
      'AddOns loaded: Plater, WarlockSixty, MagePortals',
    ].join('\r\n');
    const file = join(errors, '2026-12-27 18.01.02', 'Crash.txt');
    writeFileSync(file, report);
    writeFileSync(join(errors, 'old.txt'), 'ERROR #1');
    utimesSync(join(errors, 'old.txt'), new Date(Date.now() - 20 * 864e5), new Date(Date.now() - 20 * 864e5));
    assert.match(d.run('crashes').stdout, /Sent 1 WoW crash report\./, 'one from weeks ago stays');
    const [log] = sent();
    assert.ok(isCustomId(log.id), log.id);
    assert.deepEqual(cleanLog(log), { t: log.t, a: log.a, n: log.n }, 'as the page and the database take it');
    assert.equal(log.a, Math.floor(statSync(file).mtimeMs), 'the time of the crash');
    assert.match(log.n, /^WoW crash report from the Deck: ERROR #132/);
    for (const keep of ['0xC0000005', 'referenced memory at "0x0000000000000000"', 'Zone: The Barrow Deeps', 'AddOns loaded: Plater, WarlockSixty', 'build 71619']) assert.ok(log.t.includes(keep), keep);
    for (const name of ['steamuser', 'my-deck', 'Somerealm', '12345', 'Testlock', 'someone@', 'Birchy', '00AB12CD', 'C3 48 8B']) assert.ok(!log.t.includes(name), name);

    rmSync(join(d.dir, 'srv', `put-${log.id}.json`));
    assert.match(d.run('crashes').stdout, /No new WoW crash reports/);
    assert.equal(sent().length, 0, 'not twice');

    // WoW can leave an empty report; more crashes push the oldest out.
    for (let i = 1; i <= 4; i++) {
      mkdirSync(join(errors, `c${i}`));
      writeFileSync(join(errors, `c${i}`, 'crash.txt'), i === 1 ? '' : `ERROR #134 number ${i}`);
      writeFileSync(join(errors, `c${i}`, 'info.dmp'), 'x');
      utimesSync(join(errors, `c${i}`, 'crash.txt'), new Date(Date.now() + i * 1000), new Date(Date.now() + i * 1000));
      assert.match(d.run('upload').stderr + d.run('crashes').stdout, /No new WoW crash reports/, 'sent along when WoW saves');
    }
    assert.equal(sent().length, 4);
    assert.ok(sent().some((l) => l.t === 'WoW left this report empty. In its folder: crash.txt, info.dmp'));
    assert.deepEqual(readFileSync(join(d.dir, 'srv/deleted'), 'utf8').trim().split('\n'), [`${log.id}.json`], 'the page keeps the newest 4');
  } finally {
    rmSync(d.dir, { recursive: true, force: true });
  }
});

test('the Deck writes the page’s ticks into the saved file for the next login, only while WoW is closed', (t) => {
  if (!hasDeckShell()) { t.skip('POSIX bash + python3 required'); return; }
  const d = fakeDeck();
  try {
    writeFileSync(join(d.dir, 'srv/checks.json'), JSON.stringify({ bg: { d: true, a: 1797300000000 }, 'BAD ID': { d: true, a: 1 }, ah: { d: 'x', a: 5 } }));
    writeFileSync(join(d.dir, 'srv/custom.json'), JSON.stringify({
      m0abc1234: { t: 'Farm "Major" – ×5 \\o/', s: 'weekly', a: 7 },
      m0ah00001: { t: 'Plaguelands writs (2)', s: 'once', a: 8, n: 'Ride WPL to EPL', ah: ['Gift of Arthas', 'Sniper Scope'], w: ['Gift of Arthas: Adon', 'Sniper Scope: WPL'], ev: ['q94320', 'q94341'] },
      mzz: { t: 'bad id', s: 'daily', a: 1 },
    }));
    const before = read('tests/fixtures/savedvariables.lua');
    writeFileSync(join(d.dir, 'wow-running'), '');
    d.run('board');
    assert.equal(readFileSync(d.sv, 'utf8'), before, 'SavedVariables is untouched while WoW is running');
    const boardLuaPath = join(d.dir, 'game/Interface/AddOns/WarlockSixty/Board.lua');
    const boardLua = readFileSync(boardLuaPath, 'utf8');
    assert.match(boardLua, /ns\.boardLoaded = true/, 'Board.lua is written immediately even while WoW is running');
    assert.match(boardLua, /Plaguelands writs \(2\)/, 'custom AH tasks are written to Board.lua while WoW is running');
    const lua = luaCmd();
    if (lua) {
      const rb = spawnSync(lua, ['-e', `local ns = {}; assert(loadfile(${JSON.stringify(boardLuaPath)}))("x", ns); print(ns.board.custom.m0ah00001.t, ns.board.checks.bg.d)`], { encoding: 'utf8' });
      assert.equal(rb.status, 0, rb.stderr);
      assert.equal(rb.stdout.trim(), 'Plaguelands writs (2)\ttrue', 'Board.lua is valid Lua loaded directly by WoW on /reload');
    }
    rmSync(join(d.dir, 'wow-running'));
    const mode = statSync(d.sv).mode;
    assert.equal(d.run('board').status, 0);
    const after = readFileSync(d.sv, 'utf8');
    const board = parseSavedVariables(after, 'WarlockSixtyBoard');
    assert.deepEqual(board.checks, { bg: { d: true, a: 1797300000000 } }, 'only well-formed ticks');
    assert.deepEqual(board.custom, {
      m0abc1234: { t: 'Farm "Major" – ×5 \\o/', s: 'weekly', a: 7 },
      m0ah00001: {
        t: 'Plaguelands writs (2)', s: 'once', a: 8, n: 'Ride WPL to EPL',
        ah: { 1: 'Gift of Arthas', 2: 'Sniper Scope' },
        w: { 1: 'Gift of Arthas: Adon', 2: 'Sniper Scope: WPL' },
        ev: { 1: 'q94320', 2: 'q94341' },
      },
    }, 'tasks, text and optional AH lists intact');
    assert.equal(after.match(/^WarlockSixtyBoard = /gm).length, 1, 'the old board is replaced, not added to');
    assert.deepEqual(Object.keys(parseSavedVariables(after).chars).sort(), ['Testhunt - Forever', 'Testlock - Forever'], 'WarlockSixtyDB untouched');
    assert.equal(statSync(d.sv).mode, mode, 'file permissions kept');
    const mtime = statSync(d.sv).mtimeMs;
    d.run('board');
    assert.equal(statSync(d.sv).mtimeMs, mtime, 'no change, no write (so the file watcher can\'t loop)');
    if (lua) {
      const r = spawnSync(lua, ['-e', `dofile(${JSON.stringify(d.sv)}); print(WarlockSixtyBoard.custom.m0abc1234.t, WarlockSixtyDB.v)`], { encoding: 'utf8' });
      assert.equal(r.stdout.trim(), 'Farm "Major" – ×5 \\o/\t1', 'WoW (Lua) reads it back exactly');
    }
    // Also verify 0-indent SavedVariables (how WoW Forever writes WarlockSixty.lua, with `},` at column 0).
    writeFileSync(d.sv, 'WarlockSixtyDB = {\n["v"] = 1,\n}\nWarlockSixtyBoard = {\n["custom"] = {\n},\n["checks"] = {\n},\n}\n');
    assert.equal(d.run('board').status, 0);
    const flatAfter = readFileSync(d.sv, 'utf8');
    assert.equal(flatAfter.match(/^WarlockSixtyBoard = /gm).length, 1, '0-indent old board is replaced cleanly');
    assert.doesNotMatch(flatAfter, /^,\s*$/m, 'no orphaned comma left behind from 0-indent nested braces');
    if (lua) {
      const r2 = spawnSync(lua, ['-e', `dofile(${JSON.stringify(d.sv)}); print(WarlockSixtyBoard.custom.m0ah00001.t, WarlockSixtyDB.v)`], { encoding: 'utf8' });
      assert.equal(r2.status, 0, r2.stderr);
      assert.equal(r2.stdout.trim(), 'Plaguelands writs (2)\t1', '0-indent SavedVariables remains valid Lua after board sync');
    }
  } finally {
    rmSync(d.dir, { recursive: true, force: true });
  }
});

// Run the listener until `ready()` holds (or 15 s pass), then stop it and everything it started.
async function runListener(d, ready) {
  const p = spawn('bash', [join(d.conf, 'sync.sh'), 'listen'], { env: d.env, stdio: 'ignore', detached: true });
  const exited = new Promise((r) => p.on('exit', (code) => r(code)));
  const until = Date.now() + 15000;
  let stillRunning = true;
  p.on('exit', () => { stillRunning = false; });
  while (Date.now() < until && stillRunning && !ready()) await new Promise((r) => setTimeout(r, 100));
  const ok = ready();
  const running = stillRunning; // before it's stopped below
  if (running) try { process.kill(-p.pid, 'SIGKILL'); } catch { /* already gone */ }
  await exited;
  return { ok, stillRunning: running };
}

test('a listener started by the sync script that brought crash reports sends the ones already there, and says so once', async (t) => {
  if (!hasDeckShell()) { t.skip('POSIX bash + python3 required'); return; }
  const d = fakeDeck();
  try {
    const addonDir = join(d.dir, 'game/Interface/AddOns/WarlockSixty');
    mkdirSync(addonDir, { recursive: true });
    writeFileSync(join(addonDir, 'WarlockSixty.toc'), '## Version: 9.9.8\n');
    mkdirSync(join(d.dir, 'game/Errors'));
    writeFileSync(join(d.dir, 'game/Errors/a Crash.txt'), 'ERROR #132 one');
    writeFileSync(join(d.dir, 'game/Errors/b Crash.txt'), 'ERROR #132 two');
    const puts = join(d.dir, 'srv/puts-deck.json');
    // (there, and written to the end: it's empty for a moment first)
    const written = () => { try { return !!JSON.parse(readFileSync(puts, 'utf8')); } catch { return false; } };
    assert.ok((await runListener(d, written)).ok, 'it reported');
    assert.equal(JSON.parse(readFileSync(puts, 'utf8')).msg, 'Deck addon 9.9.8 is installed. Sent 2 WoW crash reports.');
    assert.equal(readdirSync(join(d.dir, 'srv')).filter((f) => /^put-mcrash/.test(f)).length, 2);
  } finally {
    rmSync(d.dir, { recursive: true, force: true });
  }
});

test('"Update the Deck now": the Deck acts on a new request once, not on an old one, answers at once, then with the result', async (t) => {
  if (!hasDeckShell()) { t.skip('POSIX bash + python3 required'); return; }
  const d = fakeDeck();
  let connections = 0;
  const server = createServer((req, res) => {
    connections += 1;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    // The first connection carries the press and then drops (as Firebase or the Wi-Fi might);
    // the listener reconnects and must not act on the same press again.
    const events = connections === 1 ? [
      'event: put\ndata: {"path":"/","data":{"update":100}}\n\n', // already there when it connects
      'event: keep-alive\ndata: null\n\n',
      'event: put\ndata: {"path":"/update","data":200}\n\n', // pressed
      'event: put\ndata: {"path":"/update","data":200}\n\n', // the same press again
    ] : ['event: put\ndata: {"path":"/","data":{"update":200}}\n\n'];
    let k = 0;
    const next = () => {
      if (k < events.length) { res.write(events[k++]); setTimeout(next, 100); } else if (connections === 1) res.end();
    };
    next();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    writeFileSync(join(d.conf, 'db'), `http://127.0.0.1:${server.address().port}\n`);
    writeFileSync(join(d.dir, 'srv/version.json'), JSON.stringify({ addon: '9.9.9', files: [] }));
    const addonDir = join(d.dir, 'game/Interface/AddOns/WarlockSixty');
    mkdirSync(addonDir, { recursive: true });
    writeFileSync(join(addonDir, 'WarlockSixty.toc'), '## Interface: 16001\n## Version: 9.9.8\n');
    const puts = join(d.dir, 'srv/puts-deck.json');
    writeFileSync(join(d.conf, 'crashes-sent'), ''); // not this script's first start (that one tells about crash reports, see below)
    const run = await runListener(d, () => connections >= 2 && existsSync(puts) && /Already up to date/.test(readFileSync(puts, 'utf8')));
    assert.ok(run.stillRunning, 'the listener keeps running after the connection drops');
    assert.ok(run.ok, `it reconnected (${connections} connections) and answered`);
    assert.equal(readFileSync(join(d.conf, 'cmd-seen'), 'utf8'), '200');
    assert.ok(existsSync(join(d.dir, 'srv/put-game.json')), 'a listener started by a new sync script sends the saved file again by itself');
    const answers = readFileSync(puts, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
    assert.equal(answers.length, 2, 'one "Got it", then one result');
    assert.equal(answers[0].v, '9');
    assert.equal(answers[0].msg, 'Got it: checking the Birch hub for updates. Deck addon 9.9.8 is installed.');
    assert.match(answers[1].msg, /^Already up to date: addon 9\.9\.9\./);
    const asked = readFileSync(join(d.conf, 'sync.log'), 'utf8').match(/asked for from the checklist page/g) || [];
    assert.equal(asked.length, 1, 'one press, one update, even across a reconnect');
    // Uploading also reports the on-disk .toc version whenever it changes (even if SavedVariables is older).
    writeFileSync(join(addonDir, 'WarlockSixty.toc'), '## Interface: 16001\n## Version: 9.9.9\n');
    rmSync(join(d.dir, 'srv/put-deck.json'));
    assert.equal(d.run('upload').status, 0);
    const reported = JSON.parse(readFileSync(join(d.dir, 'srv/put-deck.json'), 'utf8'));
    assert.equal(reported.msg, 'Deck addon 9.9.9 is installed.');
  } finally {
    server.close();
    rmSync(d.dir, { recursive: true, force: true });
  }
});

test('"Update the Deck now": a press made while the Deck was offline is acted on when it reconnects', async (t) => {
  if (!hasDeckShell()) { t.skip('POSIX bash + python3 required'); return; }
  const d = fakeDeck();
  let connections = 0;
  const server = createServer((req, res) => {
    connections += 1;
    if (connections === 2) { req.socket.destroy(); return; } // offline for a moment
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const value = connections === 1 ? 100 : 300; // pressed while it couldn't connect
    res.write(`event: put\ndata: {"path":"/","data":{"update":${value}}}\n\n`);
    if (connections === 1) setTimeout(() => res.end(), 100);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    writeFileSync(join(d.conf, 'db'), `http://127.0.0.1:${server.address().port}\n`);
    writeFileSync(join(d.dir, 'srv/version.json'), JSON.stringify({ addon: '9.9.9', files: [] }));
    const puts = join(d.dir, 'srv/puts-deck.json');
    const run = await runListener(d, () => existsSync(puts) && /Already up to date/.test(readFileSync(puts, 'utf8')));
    assert.ok(run.ok, `it retried after a failed connection and acted on the press (${connections} connections)`);
    assert.equal(readFileSync(join(d.conf, 'cmd-seen'), 'utf8'), '300');
  } finally {
    server.close();
    rmSync(d.dir, { recursive: true, force: true });
  }
});

// The simulator plays the addon through a session (writs, kills, a death and revive, the JB menu)
// against a fake WoW API, checks each step and writes the SavedVariables the fixture holds.
// It needs Lua 5.1 (apt install lua5.1). Where that isn't installed, this test says so and skips.
test('addon simulator: revive helper and checklist recording behave, and the fixture is current', (t) => {
  const lua = luaCmd();
  if (!lua) { t.skip('Lua 5.1 is not installed'); return; }
  const dir = mkdtempSync(join(tmpdir(), 'w60-'));
  try {
    const out = join(dir, 'sv.lua');
    const r = spawnSync(lua, ['tools/addon-sim.lua', 'addon/WarlockSixty', out], { cwd: app, encoding: 'utf8' });
    assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, /SIM OK/);
    assert.equal(readFileSync(out, 'utf8').replace(/\r\n/g, '\n'), read('tests/fixtures/savedvariables.lua'),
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
  assert.match(html, /id="deckBanner"[\s\S]*id="updateNowTop"/, 'top conditional update banner includes Update the Deck now');
});
