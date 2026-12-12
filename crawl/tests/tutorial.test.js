import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tourSteps, shouldOfferTour, clockText, TABS } from '../src/tutorial.js';

const rests = [{ label: 'Short rest', hours: 2, what: '+5 health slots, ends Minor Injury' }, { label: 'Long rest', hours: 8, what: 'full health and mana' }];

test('the tour is offered once per visit, never while a roll waits, and never after "remember: no"', () => {
  assert.equal(shouldOfferTour({ hasCrawler: true }), true);
  assert.equal(shouldOfferTour({ hasCrawler: false }), false, 'not before they pick a crawler');
  assert.equal(shouldOfferTour({ hasCrawler: true, askedThisVisit: true }), false);
  assert.equal(shouldOfferTour({ hasCrawler: true, remembered: 'no' }), false);
  assert.equal(shouldOfferTour({ hasCrawler: true, busy: true }), false, 'a roll comes first');
});

test('every step has a title, words, and only real tabs', () => {
  for (const s of tourSteps({ name: 'Rosa', hasMap: true, rests })) {
    assert.ok(s.title, s.id);
    assert.ok((s.body || []).length || (s.list || []).length, `${s.id} says something`);
    if (s.tab) assert.ok(TABS.includes(s.tab), `${s.id}: ${s.tab}`);
    assert.ok(!(s.body || []).some((p) => /undefined|NaN|\[object/.test(p)), `${s.id} has no holes`);
  }
});

test('the tour tells the truth about tonight: the map, autopilot, the rests and the floor clock', () => {
  const noMap = tourSteps({ name: 'Rosa', hasMap: false, rests });
  assert.ok(!noMap.some((s) => s.id === 'map'), 'no map step without a map');
  const withMap = tourSteps({ name: 'Rosa', hasMap: true, rests, autopilot: true, hoursLeft: 152, dayHours: 30, favor: 1, actions: 2 });
  assert.ok(withMap.some((s) => s.id === 'map' && s.tab === 'play'), 'the map step opens Play');
  const text = (steps) => steps.flatMap((s) => [...(s.body || []), ...(s.list || []).map((l) => l[1])]).join(' ');
  assert.match(text(withMap), /autopilot rolls for you/);
  assert.doesNotMatch(text(noMap), /autopilot rolls for you/);
  const rest = withMap.find((s) => s.id === 'rest');
  assert.match(rest.body.join(' '), /5d 2h/);
  assert.match(rest.body.join(' '), /Everyone has to say yes, then the GM decides/);
  assert.deepEqual(rest.list.map((l) => l[1]), ['Short rest (2 hours): +5 health slots, ends Minor Injury', 'Long rest (8 hours): full health and mana']);
  assert.match(text(withMap), /1 Favor\b/);
  assert.equal(withMap[0].title, '👋 Welcome, Rosa!');
  assert.equal(withMap.at(-1).id, 'cheat', 'it ends on where to look, when');
});

test('clock text: days of the floor plus hours', () => {
  assert.equal(clockText(152, 30), '5d 2h');
  assert.equal(clockText(6, 30), '6h');
  assert.equal(clockText(null), '');
});
