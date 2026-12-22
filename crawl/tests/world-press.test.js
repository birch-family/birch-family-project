// Pressing things in Crawl World: a press must not be lost to a redraw, or to the button moving away.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPressGuard } from '../src/world/press-guard.js';

function setup() {
  let draws = 0; let jobs = []; let now = 0;
  const g = createPressGuard(() => { draws += 1; }, { later: (f, ms) => { const j = { f, at: now + ms }; jobs.push(j); return j; }, cancel: (j) => { jobs = jobs.filter((q) => q !== j); } });
  return { g, draws: () => draws, wait(ms) { now += ms; for (const j of jobs.filter((q) => q.at <= now)) { jobs = jobs.filter((q) => q !== j); j.f(); } } };
}

test('with nothing pressed, the page draws at once', () => {
  const { g, draws } = setup(); g.request(); g.request(); assert.equal(draws(), 2);
});

test('a redraw waits for the click, then happens once', () => {
  const { g, draws, wait } = setup();
  g.down(); g.request(); g.request(); wait(150); assert.equal(draws(), 0, 'the button is still there to be clicked');
  g.up(); wait(20); assert.equal(draws(), 0); g.click(); wait(0); assert.equal(draws(), 1);
});

test('what the click does shows immediately', () => {
  const { g, draws, wait } = setup();
  g.down(); g.request(); g.up(); g.click(); g.request(); assert.equal(draws(), 1); wait(500); assert.equal(draws(), 1, 'and not twice');
});

test('a press that turns into a scroll, or never ends, cannot freeze the page', () => {
  const a = setup(); a.g.down(); a.g.request(); a.g.up(); a.wait(80); assert.equal(a.draws(), 1);
  const b = setup(); b.g.down(); b.g.request(); b.wait(2500); assert.equal(b.draws(), 1); b.g.request(); assert.equal(b.draws(), 2);
});

test('a pressed map room stays where it is', () => {
  // style.css shrinks any pressed button with `transform`, and a map room is held in place by its transform.
  const css = readFileSync(new URL('../world.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(([, sel]) => sel.includes('.wmap-node') && sel.includes(':active'));
  assert.ok(rule, 'map rooms need their own pressed style');
  assert.match(rule[1], /:not\(:disabled\)/, 'as specific as the one it replaces');
  assert.match(rule[2], /transform:\s*translate\(-50%, -50%\)/);
});
