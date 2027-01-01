import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lastDaily, lastWeekly, nextDaily, dailyKey, since, autoAt, isDone, untilText, parseSavedVariables, readGame, diagnosticsText, pickRec, validRec, compareSemver, deckReportedAddon, deckVersionState, deckBusy, deckRequestState, moonclothState, formatCopper, itemAhMetrics, profitSummary, undercutItems, formatUndercut, recapView, reviewView, playedText } from '../src/model.js';
import { ITEMS, SECS, GROUPS, DEFAULT_DONE } from '../src/items.js';
import { demoSavedVariables, demoTree } from '../src/demo.js';

const here = dirname(fileURLToPath(import.meta.url));
const iso = (s) => Date.parse(s);
const fixture = readFileSync(join(here, 'fixtures', 'savedvariables.lua'), 'utf8');

test('daily reset is 15:00 UTC (7 AM Pacific in winter)', () => {
  assert.equal(lastDaily(iso('2026-12-11T16:20:00Z')), iso('2026-12-11T15:00:00Z'));
  assert.equal(lastDaily(iso('2026-12-11T14:59:59Z')), iso('2026-12-10T15:00:00Z'));
  assert.equal(lastDaily(iso('2026-12-11T15:00:00Z')), iso('2026-12-11T15:00:00Z'));
  assert.equal(nextDaily(iso('2026-12-11T16:20:00Z')), iso('2026-12-12T15:00:00Z'));
  assert.equal(new Date(lastDaily(iso('2026-12-11T16:20:00Z'))).toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles' }), '7:00:00 AM');
});

test('weekly reset is Tuesday 15:00 UTC', () => {
  assert.equal(lastWeekly(iso('2026-12-15T14:59:00Z')), iso('2026-12-08T15:00:00Z'));
  assert.equal(lastWeekly(iso('2026-12-15T15:00:00Z')), iso('2026-12-15T15:00:00Z'));
  assert.equal(lastWeekly(iso('2026-12-13T03:00:00Z')), iso('2026-12-08T15:00:00Z'));
});

test('a game record counts only inside the item’s period, and needs every key', () => {
  const now = iso('2026-12-11T20:00:00Z');
  const s = Math.floor(iso('2026-12-11T16:00:00Z') / 1000);
  const yesterday = Math.floor(iso('2026-12-11T10:00:00Z') / 1000);
  const writ = { id: 'x', s: 'daily', ev: ['q1', 'q2'] };
  assert.equal(autoAt(writ, { q1: s }, now), 0);
  assert.equal(autoAt(writ, { q1: s, q2: yesterday }, now), 0);
  assert.equal(autoAt(writ, { q1: s, q2: s + 60 }, now), (s + 60) * 1000);
  assert.ok(autoAt({ id: 'y', s: 'once', ev: ['k'] }, { k: 1000 }, now) > 0);
  assert.equal(since({ s: 'once' }, now), 0);
});

test('a newer manual tick or untick beats the game; an older one loses', () => {
  const now = iso('2026-12-11T20:00:00Z');
  const item = { id: 'ubrs-run', s: 'daily', ev: ['kill:drakkisath'] };
  const kill = { 'kill:drakkisath': Math.floor(iso('2026-12-11T18:00:00Z') / 1000) };
  assert.equal(isDone(item, undefined, kill, now), true);
  assert.equal(isDone(item, { d: false, a: iso('2026-12-11T19:00:00Z') }, kill, now), false);
  assert.equal(isDone(item, { d: false, a: iso('2026-12-11T17:00:00Z') }, kill, now), true);
  assert.equal(isDone(item, { d: true, a: iso('2026-12-11T16:00:00Z') }, {}, now), true);
  assert.equal(isDone(item, { d: true, a: iso('2026-12-10T16:00:00Z') }, {}, now), false, 'yesterday’s manual tick has reset');
});

test('untilText', () => {
  assert.equal(untilText(5 * 6e4), '5m');
  assert.equal(untilText(125 * 6e4), '2h 5m');
  assert.equal(untilText((2 * 1440 + 180) * 6e4), '2d 3h');
});

test('parses SavedVariables exactly as the addon simulator wrote them', () => {
  const db = parseSavedVariables(fixture);
  const c = db.chars['Testlock - Forever'];
  assert.equal(c.class, 'WARLOCK');
  assert.equal(c.ev.q94265, 1797300000);
  assert.equal(c.log[1].title, 'In Demand - Blackrock Legal Records');
  assert.equal(db.diag.iface, 16001);
  // The simulator records two problems on purpose: a broken game API and a call WoW blocked.
  const errs = Object.keys(db.diag.errs).sort();
  assert.equal(errs.length, 2);
  assert.match(errs[0], /^QUEST_TURNED_IN: simulated API change$/);
  assert.match(errs[1], /^blocked by WoW: SimulatedProtectedCall\(\)/);
  assert.equal(db.diag.gamepad, '1');
});

test('parser reads \\ddd byte escapes as UTF-8, as Lua does', () => {
  const db = parseSavedVariables('X = { ["t"] = "59\\226\\128\\14760 \\195\\1515 \\65", }', 'X');
  assert.equal(db.t, '59–60 ×5 A');
});

test('parser handles escapes, numeric keys, booleans, nil and comments', () => {
  const src = '-- saved\nWarlockSixtyDB = {\n\t["s"] = "a \\"quoted\\" \\\\ line\\nnext \\065",\n\t[1] = true,\n\t[2] = false,\n\t["n"] = nil,\n\t["f"] = -1.5e2,\n\tplain = 3,\n}\n';
  const db = parseSavedVariables(src);
  assert.equal(db.s, 'a "quoted" \\ line\nnext A');
  assert.equal(db[1], true);
  assert.equal(db[2], false);
  assert.equal(db.n, null);
  assert.equal(db.f, -150);
  assert.equal(db.plain, 3);
  assert.throws(() => parseSavedVariables('OtherDB = {}'));
  assert.throws(() => parseSavedVariables('WarlockSixtyDB = { ["a"] = '));
});

test('the page shows the Warlock, not the Hunter alt (whose route stays in game)', () => {
  const db = parseSavedVariables(readFileSync(new URL('./fixtures/savedvariables.lua', import.meta.url), 'utf8'));
  assert.equal(db.chars['Testhunt - Forever'].class, 'HUNTER');
  db.chars['Testhunt - Forever'].updated = Number.MAX_SAFE_INTEGER; // even when played last
  const g = readGame(db);
  assert.equal(g.name, 'Testlock');
  assert.equal(g.ev['spell:tamebeast'], undefined);
});

test('readGame follows the most recently played Warlock', () => {
  const db = {
    chars: {
      'Alt - R': { class: 'MAGE', updated: 900, ev: { bg: 5 } },
      'Old - R': { class: 'WARLOCK', updated: 100, ev: { bg: 1 } },
      'Main - R': { class: 'WARLOCK', updated: 500, ev: { bg: 2, bad: 'x' } },
    },
    diag: { addon: '1.0.0' },
  };
  const g = readGame(db);
  assert.equal(g.name, 'Main');
  assert.deepEqual(g.ev, { bg: 2 });
  assert.equal(g.diag.addon, '1.0.0');
  assert.equal(readGame({ chars: {} }), null);
});

test('demo data round-trips through the parser and ticks writs done today', () => {
  const now = iso('2026-12-11T22:00:00Z');
  const g = readGame(parseSavedVariables(demoSavedVariables(now)));
  assert.equal(g.name, 'Demolock');
  const gz = ITEMS.find((i) => i.id === 'writ-gz');
  assert.ok(autoAt(gz, g.ev, now) > 0, 'all four Gadgetzan writs are in the demo');
  const oneShort = { ...g.ev };
  delete oneShort.q94313;
  assert.equal(autoAt(gz, oneShort, now), 0, 'one writ short of four: not done yet');
  assert.ok(demoTree(now).game.sv.includes('WarlockSixtyDB'));
});

test('diagnostics text names versions, errors and recent turn-ins', () => {
  const g = readGame(parseSavedVariables(fixture));
  const text = diagnosticsText({ game: g, upload: { up: 1797300100000, dv: '1' }, latest: '1.0.0', now: 1797300200000 });
  // The fixture is written by the simulator, so it carries the addon's current VERSION.
  const addonVersion = /^local VERSION = "([\d.]+)"/m.exec(readFileSync(new URL('../addon/WarlockSixty/WarlockSixty.lua', import.meta.url), 'utf8'))[1];
  assert.ok(text.includes(`Addon on Steam Deck: ${addonVersion}`), `diagnostics name addon ${addonVersion}`);
  assert.match(text, /interface 16001, addon TOC 16001/);
  assert.match(text, /Addon features: checklist on, revive on \(2 picks\), loot tracking off/);
  assert.match(text, /Gamepad mode: on/);
  assert.match(text, /Spellbook reader: GetSpellTabInfo: 2 spells/);
  assert.match(text, /Spellstone button: Major Spellstone \(item 13603\) x1: click applies it/);
  assert.match(text, /Food box: no caster Well Fed food in bags/);
  assert.match(text, /Main-hand enchant: enchant 2628: Wizard Oil box \(remembered\)/);
  assert.doesNotMatch(text, /Hunter buffs bar/, 'no Hunter line until a Hunter logs in');
  assert.match(text, /Camp buffs: Loom \[1229741\] covers spirit: Spirit increased by 32\./, 'the camp buffs seen and what they covered');
  g.diag = { ...g.diag, hunterBar: 'ammo 250 (Sharp Arrow); food no Well Fed food; pet none out' };
  assert.match(diagnosticsText({ game: g, upload: null, latest: '1.0.0', now: 0 }),
    /Hunter buffs bar: ammo 250 \(Sharp Arrow\); food no Well Fed food; pet none out/);
  assert.doesNotMatch(text, /Mage buffs bar/, 'no Mage line until a Mage logs in');
  g.diag = { ...g.diag, mageBar: 'intellect on, armor Frost Armor; minimap offers Find Herbs on' };
  assert.match(diagnosticsText({ game: g, upload: null, latest: '1.0.0', now: 0 }), /Mage buffs bar: intellect on, armor Frost Armor; minimap offers Find Herbs on/);
  g.diag = { ...g.diag, dots: 'tracking herb; showing: beam' };
  assert.match(diagnosticsText({ game: g, upload: null, latest: '1.0.0', now: 0 }), /Dot beacons: tracking herb; showing: beam/);
  g.diag = { ...g.diag, hunt: '3 icons drawn, 1 alarms (last: Mazzranache); hunting 1' };
  assert.match(diagnosticsText({ game: g, upload: null, latest: '1.0.0', now: 0 }), /Hunt: 3 icons drawn, 1 alarms \(last: Mazzranache\); hunting 1/);
  assert.match(text, /Lua errors seen in game.*\n  - 3x Blizzard_X\.lua:1: oops/, 'what the addon recorded comes through');
  g.diag = { ...g.diag, portals: 'v0.1.1, auto on\nRUN 12-24: traveller in org\n  +4 channel 5: came through', portalsFit: '60 px clear' };
  assert.match(diagnosticsText({ game: g, upload: null, latest: '1.0.0', now: 0 }), /Mage Portals button: 60 px clear[^]*\nMage Portals:\n  v0\.1\.1, auto on\n  RUN 12-24: traveller in org\n    \+4 channel 5: came through\n/, 'the Mage Portals log');
  g.diag = { ...g.diag, luaErrs: undefined, redErrs: undefined };
  assert.doesNotMatch(diagnosticsText({ game: g, upload: null, latest: '1.0.0', now: 0 }), /Lua errors seen|Red messages/, 'no lists without any');
  g.diag = { ...g.diag, luaErrs: [{ msg: 'Blizzard_X.lua:1: oops', n: 40 }], redErrs: { 1: { msg: 'Too far away.', n: 3 } } };
  assert.match(diagnosticsText({ game: g, upload: null, latest: '1.0.0', now: 0 }), /Lua errors seen in game.*\n  - 40x Blizzard_X\.lua:1: oops\nRed messages seen in game:\n  - 3x Too far away\./);
  g.diag = { ...g.diag, luaErrs: [{ msg: 'new', n: 1, s: 'X.lua:5: in f' }], before: { v: '1.18.1', errs: { a: { n: 2, msg: 'old one' } }, luaErrs: { 1: { msg: 'old lua', n: 7 } } } };
  const kept = diagnosticsText({ game: g, upload: null, latest: '1.0.0', now: 0 });
  assert.match(kept, /- 1x new\n {6}at X\.lua:5: in f/, 'where an error came from');
  assert.match(kept, /Addon errors in 1\.18\.1, before this update:\n  - 2x old one\nLua errors in 1\.18\.1:\n  - 7x old lua/, 'an update keeps the last version\'s errors');
  g.diag = { ...g.diag, before: undefined };
  g.diag = { ...g.diag, aim: '30-35 yd: off 40, then 4' };
  assert.match(diagnosticsText({ game: g, upload: null, latest: '1.0.0', now: 0 }), /Loot arrow, degrees off when looted: 30-35 yd: off 40, then 4/);
  g.diag = { ...g.diag, groupLoot: 'loot method 3; 4x event yes, asked true/false, faced no: refused' };
  assert.match(diagnosticsText({ game: g, upload: null, latest: '1.0.0', now: 0 }), /Loot in a group: loot method 3; 4x event yes, asked true\/false, faced no: refused/);
  g.diag = { ...g.diag, interact: '4 changes; last object: Serpentbloom, cursor pickup' };
  assert.match(diagnosticsText({ game: g, upload: null, latest: '1.0.0', now: 0 }), /Interact target: 4 changes; last object: Serpentbloom, cursor pickup/);
  g.diag = { ...g.diag, disenchant: '7 bag slots looked at, 4 faded (Enchanting 75)', pointer: '20:14 pointer on the lowest of 3 items, level 22', petProbe: 'GetPetHappiness=nil; family Cat' };
  g.diag = { ...g.diag, sold: "2 of 3, 1s 80c; didn't sell: Worn Boots" };
  assert.match(diagnosticsText({ game: g, upload: null, latest: '1.0.0', now: 0 }), /Sold at a vendor: 2 of 3, 1s 80c; didn't sell: Worn Boots/);
  g.diag = { ...g.diag, rumble: 'on; 2 sent, last rare; controller 0; felt: yes', flags: [{ t: 1797300100, v: '1.25.0', s: 'Me: Testhunt\nWhere: The Barrens' }] };
  assert.match(diagnosticsText({ game: g, upload: null, latest: '1.0.0', now: 0 }), /Rumble: on; 2 sent[^]*Flagged in game \(newest first\):\n  - 2026-12-1\dT[\d:.]+Z \(addon 1\.25\.0\)\n {6}Me: Testhunt\n {6}Where: The Barrens/);
  const more = diagnosticsText({ game: g, upload: null, latest: '1.0.0', now: 0 });
  assert.match(more, /Disenchant bag fade: 7 bag slots looked at, 4 faded \(Enchanting 75\)/);
  assert.match(more, /Disenchant pointer, last tries: 20:14 pointer on the lowest of 3 items, level 22/);
  assert.match(more, /Pet happiness sources: GetPetHappiness=nil; family Cat/);
  g.diag = { ...g.diag, questRead: '2 open objectives via C_QuestLog: 1 kill, 1 collect, 0 tame, 0 other', nearby: '9 mobs came near, 7 quest mobs, 5 sounds', questLoot: 'Kodo Horn from Barrens Kodo (loot source)', plates: '41 yd (raised from 20)' };
  const quest = diagnosticsText({ game: g, upload: null, latest: '1.0.0', now: 0 });
  assert.match(quest, /Quest log read: 2 open objectives via C_QuestLog: 1 kill, 1 collect/);
  assert.match(quest, /Nearby quest mobs: 9 mobs came near, 7 quest mobs, 5 sounds/);
  assert.match(quest, /Last quest item looted: Kodo Horn from Barrens Kodo \(loot source\)/);
  assert.match(quest, /Nameplate range: 41 yd \(raised from 20\)/);
  assert.match(text, /blocked by WoW: SimulatedProtectedCall\(\) \(last JB action:/);
  assert.match(text, /simulated API change/);
  assert.match(text, /94265 Craftsman's Writ - Goblin Rocket Fuel/);
});

test('the newest tick wins, whether made on a device or in the in-game window', () => {
  assert.deepEqual(pickRec({ d: true, a: 5 }, { d: false, a: 9 }, false), { d: false, a: 9 });
  assert.deepEqual(pickRec({ d: true, a: 9 }, { d: false, a: 5 }, false), { d: true, a: 9 });
  assert.deepEqual(pickRec(undefined, undefined, true), { d: true, a: 1 }, 'the starting default');
  assert.equal(pickRec(undefined, undefined, false), undefined);
  assert.deepEqual(pickRec({ d: 'yes', a: 9 }, { d: true, a: 3 }), { d: true, a: 3 }, 'a malformed record is ignored');
  assert.equal(validRec({ d: true, a: 0 }), undefined);
});

test('ticks made in the in-game window come through the upload', () => {
  const g = readGame(parseSavedVariables(fixture));
  // The simulator ticked "fieldhonor" and unticked "dungeon" and "bg" in the window.
  assert.equal(g.checks.fieldhonor.d, true);
  assert.equal(g.checks.dungeon.d, false);
  assert.equal(g.checks.bg.d, false);
  assert.ok(g.checks.fieldhonor.a > 1e12, 'milliseconds, like the page');
  // The board the Deck wrote for the game sits after WarlockSixtyDB and doesn't confuse the parser.
  assert.match(fixture, /^WarlockSixtyBoard = \{/m);
  const board = parseSavedVariables(fixture, 'WarlockSixtyBoard');
  assert.equal(board.custom.m0sim00001.t, 'Farm Major Healing Potions');
  assert.equal(board.custom.m0sim00002.ah[1], 'Wicked Leather Bracers');
  assert.match(diagnosticsText({ game: g, upload: null, latest: '1.4.0', now: 0 }), /Ticks made in game: 3/);
});

test('compareSemver, deckReportedAddon and deckVersionState accurately reconcile Deck disk vs WoW save', () => {
  assert.equal(compareSemver('1.6.4', '1.6.5'), -1);
  assert.equal(compareSemver('1.6.10', '1.6.4'), 1);
  assert.equal(compareSemver('v1.6.5', '1.6.5'), 0);
  assert.equal(compareSemver('bad', '1.6.5'), null);

  assert.equal(deckReportedAddon({ msg: 'Already up to date: addon 1.6.4. Board: waiting for WoW to close.' }), '1.6.4');
  assert.equal(deckReportedAddon({ msg: 'Installed addon 1.6.5 (2 files). Restart WoW if it\'s running.' }), '1.6.5');
  assert.equal(deckReportedAddon({ msg: 'Deck addon 1.6.5 is installed.' }), '1.6.5');
  assert.equal(deckReportedAddon({ msg: 'Couldn\'t reach the Birch hub. Is the Deck online?' }), '');

  // Regression: WoW /reload saves the unloading 1.6.1 session even after sync.sh installed 1.6.4.
  const at164 = deckVersionState({
    latest: '1.6.4',
    game: { diag: { addon: '1.6.1' } },
    deckAnswer: { at: 1000, msg: 'Already up to date: addon 1.6.4. Board: waiting for WoW to close.' },
  });
  assert.equal(at164.installed, '1.6.4');
  assert.equal(at164.needsUpdate, false);
  assert.equal(at164.upToDate, true);
  assert.equal(at164.reloadPending, true);

  // When 1.6.5 is published while the Deck has 1.6.4 on disk and 1.6.1 in SavedVariables, report 1.6.4 (not 1.6.1) and flag update needed.
  const behind = deckVersionState({
    latest: '1.6.5',
    game: { diag: { addon: '1.6.1' } },
    deckAnswer: { at: 1000, msg: 'Already up to date: addon 1.6.4.' },
  });
  assert.equal(behind.installed, '1.6.4');
  assert.equal(behind.needsUpdate, true);
  assert.equal(behind.upToDate, false);

  // If WoW already saved a newer version than an older deckAnswer, prefer the newer WoW save.
  const newerSave = deckVersionState({
    latest: '1.6.5',
    game: { diag: { addon: '1.6.5' } },
    deckAnswer: { at: 1000, msg: 'Installed addon 1.6.2 (1 file).' },
  });
  assert.equal(newerSave.installed, '1.6.5');
  assert.equal(newerSave.needsUpdate, false);
  assert.equal(newerSave.upToDate, true);
  assert.equal(newerSave.reloadPending, false);

  // Diagnostics notes both when disk is ahead of last WoW save.
  const diag = diagnosticsText({
    game: { name: 'Demolock', updated: 100, diag: { addon: '1.6.1' }, checks: {}, ev: {}, log: [] },
    upload: { up: 100000, dv: '6' },
    latest: '1.6.5',
    deckAnswer: { at: 200000, msg: 'Installed addon 1.6.4 (2 files).' },
    now: 300000,
  });
  assert.match(diag, /Addon on Steam Deck: 1\.6\.4 \(last WoW save: 1\.6\.1\)/);
});

test('moonclothState hides when >4h left, pops up with heads-up within 4h, and shows ready at 0', () => {
  const now = iso('2026-12-14T12:00:00Z');
  const nowS = Math.floor(now / 1000);
  assert.equal(moonclothState(null, now).status, 'unknown');
  const onCd = moonclothState({ known: true, readyAt: nowS + 2 * 86400 + 3600 }, now);
  assert.equal(onCd.status, 'on-cd');
  assert.equal(onCd.done, true);
  assert.match(onCd.label, /2d 1h/);
  const soon = moonclothState({ known: true, readyAt: nowS + 2 * 3600 + 15 * 60 }, now);
  assert.equal(soon.status, 'soon');
  assert.equal(soon.done, false);
  assert.match(soon.label, /Heads up: ready in 2h 15m/);
  const ready = moonclothState({ known: true, readyAt: nowS - 60 }, now);
  assert.equal(ready.status, 'ready');
  assert.equal(ready.done, false);
  assert.match(ready.label, /Ready to craft/);
  assert.equal(formatCopper(48500), '4g 85s');
  assert.equal(formatCopper(30000), '3g');
  assert.equal(formatCopper(8500), '85s');
  assert.equal(formatCopper(45), '45c');
});

test('dailyKey, itemAhMetrics, undercutItems, and profitSummary align with 15:00 UTC reset and fixture data', () => {
  assert.equal(dailyKey(iso('2026-12-14T16:00:00Z')), '2026-12-14');
  assert.equal(dailyKey(iso('2026-12-14T14:59:59Z')), '2026-12-13');
  assert.equal(dailyKey(iso('2026-03-01T15:00:00Z')), '2026-03-01');
  assert.equal(dailyKey(iso('2024-02-29T16:00:00Z')), '2024-02-29');

  // Parse the simulator's saved fixture and verify AH ledger + undercut parsing end-to-end
  const g = readGame(parseSavedVariables(fixture));
  assert.equal(g.profits.length, 3);
  assert.equal(g.profits[0].id, 'profit-15993');
  assert.equal(g.profits[0].itemId, 15993);

  const simDayMs = iso('2026-12-14T20:00:00Z');
  const nextDayMs = iso('2026-12-15T16:00:00Z');
  const mGren = itemAhMetrics(g.ahItems, 15993, simDayMs);
  assert.equal(mGren.active, 2);
  assert.equal(mGren.sold, 1);
  assert.equal(mGren.rev, 192000);
  assert.equal(mGren.cost, 36000);
  assert.equal(mGren.profit, 156000);
  assert.equal(mGren.undercutQty, 1);
  assert.equal(mGren.undercutBy, 1);

  // After daily reset, active auctions & undercut flags persist while today's sold/rev/profit reset to 0
  const mGrenNext = itemAhMetrics(g.ahItems, 15993, nextDayMs);
  assert.equal(mGrenNext.active, 2);
  assert.equal(mGrenNext.sold, 0);
  assert.equal(mGrenNext.profit, 0);
  assert.equal(mGrenNext.undercutQty, 1);
  assert.equal(mGrenNext.undercutBy, 1);

  // Undercut items sorted by impact (20 Alarm-o-Bots * 1g beats 1 Thorium Grenade * 1c)
  const ucs = undercutItems(g.ahItems);
  assert.equal(ucs.length, 2);
  assert.equal(ucs[0].name, 'Gnomish Alarm-o-Bot');
  assert.equal(ucs[0].undercutQty, 20);
  assert.equal(ucs[0].undercutBy, 10000);
  assert.equal(ucs[0].lowestPrice, 40000);
  assert.equal(formatUndercut(ucs[0].undercutQty, ucs[0].undercutBy), '20 items (-1g)');
  assert.equal(formatUndercut(ucs[1].undercutQty, ucs[1].undercutBy), '1 item (-1c)');
  assert.equal(formatUndercut(0, 10000), '-1g');
  // Excluding profit-list item IDs leaves only non-profit-list undercut items for the top banner
  const otherUcs = undercutItems(g.ahItems, new Set([15993, 14156]));
  assert.equal(otherUcs.length, 1);
  assert.equal(otherUcs[0].name, 'Gnomish Alarm-o-Bot');

  // Profit summary aggregates today, 7d, and all tracked days (including negative net days and top contributor)
  const sum = profitSummary([
    { day: '2026-12-12', spent: 400000, made: 150000, profit: -250000, sold: 2, topName: 'Runecloth Bag', topProfit: 50000 },
    { day: '2026-12-13', spent: 100000, made: 500000, profit: 400000, sold: 5, topName: 'Arcanite Converter', topProfit: 240000 },
    { day: '2026-12-14', spent: 35000, made: 287000, profit: 252000, sold: 2, topName: 'Thorium Grenade', topProfit: 156000 },
  ], simDayMs);
  assert.equal(sum.todayKey, '2026-12-14');
  assert.equal(sum.today.profit, 252000);
  assert.equal(sum.today.topName, 'Thorium Grenade');
  assert.equal(sum.today.topProfit, 156000);
  assert.equal(sum.all.spent, 535000);
  assert.equal(sum.all.made, 937000);
  assert.equal(sum.all.profit, 402000);
  assert.equal(sum.all.sold, 9);

  // Fixture ahDays exposes persisted top profit contributor for the simulated day
  assert.equal(g.ahDays.length, 1);
  assert.equal(g.ahDays[0].topName, 'Thorium Grenade');
  assert.equal(g.ahDays[0].topProfit, 156000);

  // Demo data includes 6 profit items (5 open + 1 checked), undercut flags, and 7 days of daily history with top contributors
  const dg = readGame(parseSavedVariables(demoSavedVariables(simDayMs)));
  assert.equal(dg.profits.length, 6);
  assert.equal(dg.ahDays.length, 7);
  assert.equal(dg.ahDays[4].topName, 'Arcanite Converter');
  assert.equal(undercutItems(dg.ahItems).length, 2);
});

test('every item is well formed', () => {
  const ids = new Set();
  for (const i of ITEMS) {
    assert.match(i.id, /^[a-z0-9-]{1,40}$/, `${i.id}: ids must fit the database rules`);
    assert.ok(!ids.has(i.id), `duplicate id ${i.id}`);
    ids.add(i.id);
    assert.ok(SECS.some((s) => s.id === i.s), `${i.id}: unknown section`);
    if (i.s === 'once') assert.ok(Number.isInteger(i.g) && i.g >= 0 && i.g < GROUPS.length, `${i.id}: needs a group`);
    if (i.w && i.ev && i.ev.length > 1) assert.equal(i.w.length, i.ev.length, `${i.id}: one list entry per ev key`);
  }
  for (const id of Object.keys(DEFAULT_DONE)) assert.ok(ids.has(id), `DEFAULT_DONE names unknown item ${id}`);
});

test('"Update the Deck now": the page tells asking, working, done, stalled and silent apart', () => {
  const ask = 1_000_000;
  const gotIt = { at: ask + 800, msg: 'Got it: checking the Birch hub for updates. Deck addon 1.10.0 is installed.' };
  const result = { at: ask + 6000, msg: 'Installed addon 1.10.1 (2 files). Restart WoW if it\'s running.' };
  assert.equal(deckBusy(gotIt), true);
  assert.equal(deckBusy(result), false);
  assert.equal(deckBusy(null), false);
  // The "Got it" still says which addon is on disk, so the version pill doesn't flicker.
  assert.equal(deckReportedAddon(gotIt), '1.10.0');
  assert.equal(deckRequestState({ ask: 0, deckAnswer: result, now: ask }), '');
  assert.equal(deckRequestState({ ask, deckAnswer: { at: ask - 5000, msg: 'old' }, now: ask + 500 }), 'asking');
  assert.equal(deckRequestState({ ask, deckAnswer: null, now: ask + 91000 }), 'silent');
  assert.equal(deckRequestState({ ask, deckAnswer: gotIt, now: ask + 1000 }), 'working');
  assert.equal(deckRequestState({ ask, deckAnswer: gotIt, now: ask + 95000 }), 'working', 'heard it: no "no answer yet" at 90 s');
  assert.equal(deckRequestState({ ask, deckAnswer: gotIt, now: gotIt.at + 121000 }), 'stalled');
  assert.equal(deckRequestState({ ask, deckAnswer: result, now: ask + 7000 }), 'done');
});

test('play sessions from the addon are ready to show', () => {
  assert.equal(playedText(2400), '40m');
  assert.equal(playedText(7500), '2h 05m');
  assert.deepEqual(recapView(undefined), []);
  const view = recapView(readGame(parseSavedVariables(demoSavedVariables(Date.UTC(2026, 11, 14, 20)))).diag.recap);
  assert.deepEqual(view.map((c) => c.name), ['Demolock', 'Demohunt'], 'last played first');
  const [s, before] = view[0].sessions;
  assert.equal(s.goldHour, 206150);
  assert.equal(s.xp, 0);
  assert.equal(s.spots[0].name, 'Stratholme');
  assert.equal(s.spots[2].goldHour, null, 'no rate from a few minutes');
  assert.deepEqual(s.killers, [{ name: 'Crypt Fiend', where: 'Stratholme' }]);
  assert.ok(before.end < s.end);
  // broken or empty saves
  const odd = recapView({ 'A - X': { 1: { a: 30 }, 2: 'x' }, 'B - X': [{ a: 3600, e: 5, g: 'no', dead: [{ n: '?' }] }] });
  assert.equal(odd.length, 1, 'a session of under a minute is left out');
  assert.equal(odd[0].sessions[0].gold, 0);
  assert.equal(odd[0].sessions[0].deaths, 1);
  assert.match(odd[0].sessions[0].killers[0].name, /couldn't see/);
});

test('Healthstone reviews: the average counts every rating, newest first, feedback without stars is listed', () => {
  assert.equal(reviewView(undefined), null);
  assert.equal(reviewView({ n: 0, sum: 0, list: {} }), null);
  const v = reviewView(readGame(parseSavedVariables(demoSavedVariables(Date.UTC(2026, 11, 14, 20)))).diag.reviews);
  assert.equal(v.rated, 3);
  assert.equal(v.average, 4.5);
  assert.deepEqual(v.list.map((r) => r.stars), [null, 3.5, 5, 5]);
  assert.match(v.list[1].text, /too many chat messages/);
  // broken saves
  const odd = reviewView({ n: 'x', list: { 1: { stars: 'x' }, 2: 'y', 3: { stars: 9, t: 5 } } });
  assert.equal(odd.average, null);
  assert.deepEqual(odd.list.map((r) => r.stars), [5, null]);
});
