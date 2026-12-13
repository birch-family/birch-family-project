import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lastDaily, lastWeekly, nextDaily, since, autoAt, isDone, untilText, parseSavedVariables, readGame, diagnosticsText } from '../src/model.js';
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
  const dw = ITEMS.find((i) => i.id === 'writ-dw');
  assert.ok(autoAt(gz, g.ev, now) > 0, 'all four Gadgetzan writs are in the demo');
  assert.equal(autoAt(dw, g.ev, now), 0, 'only two of five Deadwind writs are in the demo');
  assert.ok(demoTree(now).game.sv.includes('WarlockSixtyDB'));
});

test('diagnostics text names versions, errors and recent turn-ins', () => {
  const g = readGame(parseSavedVariables(fixture));
  const text = diagnosticsText({ game: g, upload: { up: 1797300100000, dv: '1' }, latest: '1.0.0', now: 1797300200000 });
  assert.match(text, /Addon on Steam Deck: 1\.2\.0/);
  assert.match(text, /interface 16001, addon TOC 16001/);
  assert.match(text, /Addon features: checklist on, revive on \(2 picks\)/);
  assert.match(text, /Gamepad mode: on/);
  assert.match(text, /Spellbook reader: GetSpellTabInfo: 2 spells/);
  assert.match(text, /blocked by WoW: SimulatedProtectedCall\(\) \(last JB action:/);
  assert.match(text, /simulated API change/);
  assert.match(text, /94265 Craftsman's Writ - Goblin Rocket Fuel/);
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
