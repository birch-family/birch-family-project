import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClock, spend, preview, elapsed, dayOf, collapsed, formatHours } from '../src/campaign/clock.js';
import { createWorld, applyEffects, passTime, attitudeOf, attitudeScore, topTag } from '../src/campaign/world.js';
import { conditionsMet, eligible, draw, optionsFor, resolveOption, outcomeKey, placeMatches, markSeen } from '../src/campaign/storylet.js';
import { createRng, seedOf } from '../src/campaign/rng.js';
import { WORLD, STORYLETS } from './campaign-fixture.js';

test('the Clock spends hours and reports days, marks and the collapse', () => {
  let c = createClock({ hours: 150, dayHours: 30, marks: [{ id: 'final-day', at: 120 }] });
  assert.equal(dayOf(c), 1);
  let out = spend(c, 0.25, 'lockpicking');
  assert.equal(out.clock.left, 149.75);
  assert.deepEqual(out.events, []);
  assert.equal(c.left, 150, 'the input is left alone');
  c = out.clock;
  out = spend(c, 61, 'long walk');
  assert.deepEqual(out.events.map((e) => [e.type, e.day]), [['day', 2], ['day', 3]]);
  c = out.clock;
  assert.equal(dayOf(c), 3);
  assert.equal(elapsed(c), 61.25);
  out = spend(c, 60);
  assert.deepEqual(out.events.map((e) => e.type + (e.id ? `:${e.id}` : '') + `@${e.at}`), ['day@90', 'day@120', 'mark:final-day@120'], 'in time order');
  assert.deepEqual(spend(out.clock, 1).events, [], 'a mark fires once');
  out = spend(out.clock, 500);
  assert.equal(out.clock.left, 0);
  assert.equal(collapsed(out.clock), true);
  assert.deepEqual(out.events.map((e) => e.type), ['collapse'], 'no "day 6": the floor is gone');
  assert.deepEqual(spend(out.clock, 1).events, [], 'it only collapses once');
  assert.deepEqual(preview(createClock(), 30).map((e) => e.type), ['day']);
  assert.equal(c.log.length, 2);
  assert.equal(formatHours(0.25), '15 min');
  assert.equal(formatHours(2), '2 h');
  assert.equal(formatHours(1.5), '1 h 30 min');
});

test('world effects: flags, counters, ledger, faction attitudes', () => {
  const w0 = createWorld(WORLD);
  assert.equal(attitudeOf(w0, 'gnomes'), 'neutral');
  assert.equal(attitudeOf(w0, 'rats'), 'unfriendly');
  const { world, events } = applyEffects(w0, [
    { flag: 'met' }, { counter: 'favors', add: 2 }, { ledger: 'sneaky' }, { ledger: 'sneaky' }, { ledger: 'loud' },
    { faction: 'gnomes', add: 5 }, { faction: 'rats', add: -1 }, { gold: 10 }, { unflag: 'nope' },
  ]);
  assert.equal(world.flags.met, true);
  assert.equal(world.counters.favors, 2);
  assert.equal(attitudeOf(world, 'gnomes'), 'allied', 'clamped at the top');
  assert.equal(attitudeScore(world, 'rats'), -2);
  assert.equal(topTag(world), 'sneaky');
  assert.deepEqual(events.find((e) => e.type === 'effect'), { type: 'effect', effect: { gold: 10 } }, 'non-world effects pass through');
  assert.deepEqual(w0.flags, {}, 'the input is left alone');
});

test('clocks fill from choices and from time, and fire their onFill once', () => {
  let w = createWorld(WORLD);
  let out = applyEffects(w, [{ clock: 'hunt', add: 1 }]);
  assert.equal(out.world.clocks.hunt.filled, 1);
  out = passTime(out.world, 0, 13);
  assert.equal(out.world.clocks.hunt.filled, 3, 'two 6-hour ticks');
  out = passTime(out.world, 13, 18);
  assert.equal(out.world.clocks.hunt.filled, 4);
  assert.equal(out.world.flags.hunterArrives, true);
  assert.deepEqual(out.events.map((e) => e.type), ['clock', 'clock-filled', 'flag', 'effect']);
  assert.deepEqual(out.events.at(-1).effect, { encounter: 'hunter' });
  w = out.world;
  out = applyEffects(w, [{ clock: 'hunt', add: 1 }]);
  assert.deepEqual(out.events, [], 'a filled clock is done');
  assert.equal(createWorld(WORLD).clocks.secret.visible, false);
  assert.equal(applyEffects(createWorld(WORLD), [{ reveal: 'secret' }]).world.clocks.secret.visible, true);
});

test('a clock that fills another clock chains, and a loop stops', () => {
  const def = { clocks: [{ id: 'a', segments: 1, onFill: [{ clock: 'b' }] }, { id: 'b', segments: 1, onFill: [{ flag: 'chained' }] }] };
  const out = applyEffects(createWorld(def), [{ clock: 'a' }]);
  assert.equal(out.world.flags.chained, true);
  const loop = { clocks: [{ id: 'x', segments: 1, onFill: [{ clock: 'x' }] }] };
  assert.doesNotThrow(() => applyEffects(createWorld(loop), [{ clock: 'x' }]));
});

test('storylet conditions: flags, notFlags, hour, clocks, factions, counters', () => {
  const world = createWorld(WORLD);
  assert.equal(conditionsMet({ flags: ['a'] }, { world }), false);
  assert.equal(conditionsMet({ flags: { a: false } }, { world }), true);
  const w = applyEffects(world, [{ flag: 'a' }, { counter: 'n', add: 3 }]).world;
  assert.equal(conditionsMet({ flags: ['a'], counters: { n: [3, 3] } }, { world: w }), true);
  assert.equal(conditionsMet({ notFlags: ['a'] }, { world: w }), false);
  assert.equal(conditionsMet({ hour: [100, null] }, { world, hour: 99 }), false);
  assert.equal(conditionsMet({ hour: [100, null] }, { world, hour: 100 }), true);
  assert.equal(conditionsMet({ clocks: { hunt: [0, 1] } }, { world }), true);
  assert.equal(conditionsMet({ factions: { rats: [null, -1] } }, { world }), true);
  assert.equal(placeMatches('town', 'town/market'), true);
  assert.equal(placeMatches('town', 'townhall'), false);
  assert.equal(placeMatches('*', null), true);
});

test('which storylets come up depends on what the party has done', () => {
  let world = createWorld(WORLD);
  const ids = (ctx) => eligible(STORYLETS, ctx).map((s) => s.id);
  assert.deepEqual(ids({ world, site: 'town', hour: 0 }), ['gate', 'one-time', 'rats-angry']);
  assert.deepEqual(ids({ world, site: 'town/market', hour: 0 }), ['gate', 'one-time', 'rats-angry'], 'market needs the gate open');
  world = applyEffects(world, [{ flag: 'gateOpen' }, { flag: 'ratsPaid' }]).world;
  world = markSeen(world, 'one-time');
  assert.deepEqual(ids({ world, site: 'town/market', hour: 120 }), ['gate', 'market', 'late']);
  // Weighted draws are repeatable from a seed.
  const a = Array.from({ length: 5 }, ((r) => () => draw(STORYLETS, { world, site: 'town/market', hour: 120 }, r).id)(createRng(7)));
  const b = Array.from({ length: 5 }, ((r) => () => draw(STORYLETS, { world, site: 'town/market', hour: 120 }, r).id)(createRng(7)));
  assert.deepEqual(a, b);
  assert.equal(draw(STORYLETS, { world, site: 'nowhere', hour: 0 }, createRng(1)), null);
});

test('options: conditions, and dark options only for tables that opted in', () => {
  const gate = STORYLETS[0];
  const world = createWorld(WORLD);
  assert.deepEqual(optionsFor(gate, { world }).map((o) => o.id), ['pick', 'smash']);
  const friendly = applyEffects(world, [{ faction: 'gnomes', add: 1 }]).world;
  assert.deepEqual(optionsFor(gate, { world: friendly }).map((o) => o.id), ['pick', 'smash', 'bribe']);
  assert.deepEqual(optionsFor(gate, { world, settings: { darkOptions: true } }).map((o) => o.id), ['pick', 'smash', 'cruel']);
});

test('resolving an option: cost, its own effects, then the outcome for the degree', () => {
  const [pick, smash] = STORYLETS[0].options;
  assert.deepEqual(resolveOption(pick, 'success'), [{ hours: 0.25 }, { flag: 'gateOpen' }]);
  assert.deepEqual(resolveOption(pick, 'near'), [{ hours: 0.25 }, { clock: 'hunt', add: 1 }], 'no near-miss list: falls back to fail');
  assert.deepEqual(resolveOption(pick, 'fumble'), [{ hours: 0.25 }, { flag: 'lockJammed' }]);
  assert.deepEqual(resolveOption(smash), [{ ledger: 'loud' }, { flag: 'gateOpen' }]);
  assert.equal(outcomeKey('amazing'), 'success');
  assert.equal(outcomeKey('major'), 'majorFail');
  assert.equal(outcomeKey('fail'), 'fail');
});

test('the seeded generator is repeatable and in range', () => {
  const r1 = createRng('night-1');
  const r2 = createRng('night-1');
  const a = Array.from({ length: 50 }, () => r1.int(20));
  assert.deepEqual(a, Array.from({ length: 50 }, () => r2.int(20)));
  assert.ok(a.every((v) => v >= 1 && v <= 20));
  assert.ok(new Set(a).size > 10, 'not stuck');
  const saved = createRng(seedOf(r1.state()));
  assert.equal(saved.int(1000), r1.int(1000), 'a saved state resumes the same sequence');
  assert.equal(createRng(3).weighted([{ weight: 0 }, { weight: 0 }]), undefined);
  assert.equal(createRng(3).pick([]), undefined);
});
