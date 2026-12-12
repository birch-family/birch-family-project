// A race against the clock (do.timer with race: true): the floor is collapsing, and the countdown
// runs on the TV while the story goes on. Unlike a break's timer, nothing waits for it to run out.
// When it does, a fight prompt with when.timeUp plays (the floor falls in under everyone).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';
import { nextMove, doActions } from '../src/autopilot.js';
import { fightGuide } from '../src/guide.js';

const fresh = () => JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));

function game(pack, setup = []) {
  const idx = indexPack(pack);
  let s = createGame(pack);
  const run = (acts, now) => { for (const a of [].concat(acts)) { const r = reduce(s, idx, a, now); assert.equal(r.error, undefined, `${a.type}: ${r.error}`); s = r.state; } };
  run(setup, 1000);
  return { idx, run, get s() { return s; } };
}

test('a race timer keeps its label and what it says once it has run out; a plain timer does not race', () => {
  const g = game(fresh());
  g.run({ type: 'timer', minutes: 15, label: 'Floor collapses in', race: true, done: 'The floor is collapsing!' }, 5000);
  assert.deepEqual(g.s.timer, { endsAt: 5000 + 15 * 60000, label: 'Floor collapses in', race: true, done: 'The floor is collapsing!' });
  g.run({ type: 'timer', minutes: 10, label: 'Brain break' }, 6000);
  assert.equal(g.s.timer.race, undefined);
  g.run({ type: 'timer', clear: true }, 7000);
  assert.equal(g.s.timer, null);
});

test('doActions starts a race, and "off" takes it off the TV', () => {
  const g = game(fresh());
  assert.deepEqual(doActions({ timer: 15, race: true, label: 'Floor collapses in', done: 'Collapsing!' }, g.s, g.idx),
    [{ type: 'timer', minutes: 15, label: 'Floor collapses in', race: true, done: 'Collapsing!' }]);
  assert.deepEqual(doActions({ timer: 'off' }, g.s, g.idx), [], 'nothing to take off');
  g.run({ type: 'timer', minutes: 15, race: true }, 1000);
  assert.deepEqual(doActions({ timer: 'off' }, g.s, g.idx), [{ type: 'timer', clear: true }]);
});

test('the story goes on while the race timer runs (a break would sit out its timer)', () => {
  const pack = fresh();
  const scene = pack.scenes.find((s) => s.id === 'food-court');
  scene.beats = [
    { text: 'The clock starts', do: { timer: 15, race: true, label: 'Floor collapses in' } },
    { text: 'Run', auto: { title: 'Run!', text: 'Go go go.' } },
  ];
  delete scene.grid.exits;
  const g = game(pack, [{ type: 'autopilot', on: true }, { type: 'tv', mode: 'scene' }, { type: 'set-scene', sceneId: 'food-court' }]);
  let now = 2000;
  for (let k = 0; k < 10 && g.s.prompt?.index !== 1; k += 1) {
    const m = nextMove(g.s, g.idx, { now, voice: false });
    if (m.acts) { now = Math.max(now, m.at ?? now); g.run(m.acts, now); } else now = Math.max(now + 1000, m.at ?? 0);
  }
  assert.equal(g.s.prompt?.index, 1, 'the next card is up');
  assert.ok(g.s.timer?.race, 'with the countdown still running');
  assert.ok(now < 2000 + 60_000, `within seconds, not after the countdown (${Math.round((now - 2000) / 1000)} s)`);
});

test('a race is not a break: the scene before it keeps its brain break', () => {
  const pack = fresh();
  const fc = pack.scenes.find((s) => s.id === 'food-court');
  fc.beats = [{ text: 'Done', auto: { title: 'The end of it', text: 'That’s that.' } }];
  delete fc.grid.exits;
  const after = pack.scenes[pack.scenes.indexOf(fc) + 1];
  after.beats.unshift({ text: 'The clock starts', do: { timer: 15, race: true } });
  const g = game(pack, [{ type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'autopilot', on: true }, { type: 'tv', mode: 'scene' }, { type: 'set-scene', sceneId: 'food-court' }]);
  let now = 2000;
  const titles = [];
  for (let k = 0; k < 12 && !titles.includes('Brain break'); k += 1) {
    const m = nextMove(g.s, g.idx, { now, voice: false });
    if (m.acts) { now = Math.max(now, m.at ?? now); g.run(m.acts, now); } else now = Math.max(now + 1000, m.at ?? 0);
    if (g.s.prompt && !titles.includes(g.s.prompt.title)) titles.push(g.s.prompt.title);
    if (g.s.prompt && !g.s.prompt.continued && g.s.prompt.canContinue !== false) g.run({ type: 'continue', promptId: g.s.prompt.id, by: 'p1' }, now);
  }
  assert.ok(titles.includes('Brain break'), `the brain break still comes (cards: ${titles.join(', ')})`);
});

test('a fight prompt with when.timeUp shows only once the race has run out, and puts its effect on everyone standing', () => {
  const pack = fresh();
  const scene = pack.scenes.find((s) => s.id === 'food-court');
  const enc = scene.encounters.find((e) => e.id === 'goblins');
  enc.guide = [{ when: { timeUp: true }, text: 'The floor is falling in!', say: 'The floor is falling in!', do: { effect: 'bleeding', on: 'all' } }];
  const g = game(pack, [
    { type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'claim', crawlerId: 'theo', by: 'p2' },
    { type: 'set-scene', sceneId: 'food-court' }, { type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' },
    { type: 'timer', minutes: 10, race: true, label: 'Floor collapses in' },
  ]);
  const story = (now) => fightGuide(g.s, g.idx, now).items.filter((i) => i.tone === 'story');
  assert.equal(story(1000 + 5 * 60000).length, 0, 'not while the clock still runs');
  const [it] = story(1000 + 11 * 60000);
  assert.equal(it?.text, 'The floor is falling in!', 'once it has run out');
  const acts = doActions(it.do, g.s, g.idx);
  const present = Object.entries(g.s.crawlers).filter(([, c]) => !c.absent && c.hp > 0).map(([cid]) => `c:${cid}`);
  assert.deepEqual(acts.map((a) => a.targetId).sort(), present.sort(), 'on every crawler standing');
  assert.ok(acts.every((a) => a.type === 'effect-add' && a.effectId === 'bleeding'));
  // a plain (break) timer running out is not a race
  g.run({ type: 'timer', minutes: 10, label: 'Brain break' }, 1000);
  assert.equal(story(1000 + 11 * 60000).length, 0, 'a break timer never sets it off');
});

test('do.clock sets the floor clock, and null takes it off the screens (the floor is gone)', () => {
  const g = game(fresh());
  assert.notEqual(g.s.clock.hoursLeft, null, 'the demo floor has a clock');
  assert.deepEqual(doActions({ clock: null }, g.s, g.idx), [{ type: 'clock', hoursLeft: null }]);
  g.run(doActions({ clock: null }, g.s, g.idx), 2000);
  assert.equal(g.s.clock.hoursLeft, null);
  g.run(doActions({ clock: 12 }, g.s, g.idx), 3000);
  assert.equal(g.s.clock.hoursLeft, 12);
});
