// A break step (do.timer with a card: "Everyone taps ✓ I'm ready when you're back"): once everyone
// is back and taps Ready, the game goes on and the timer leaves the TV. It used to sit out the
// whole timer anyway, with the TV saying "Your call" and nothing happening for ten minutes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';
import { nextMove } from '../src/autopilot.js';

const pack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));
const scene = pack.scenes.find((s) => s.id === 'food-court');
scene.beats = [
  { text: 'Break', do: { timer: 10, label: 'Break' }, auto: { title: 'Intermission', text: 'Ten minutes. Everyone taps ✓ I’m ready when you’re back.' } },
  { text: 'Next', auto: { title: 'Back to it', text: 'On with the night.' } },
];
delete scene.grid.exits;
const idx = indexPack(pack);

function play(phones) {
  let s = createGame(pack);
  const run = (acts, now) => { for (const a of acts) { const r = reduce(s, idx, a, now); assert.equal(r.error, undefined, `${a.type}: ${r.error}`); s = r.state; } };
  run([...(phones ? [{ type: 'claim', crawlerId: 'rosa', by: 'p1' }] : []), { type: 'autopilot', on: true }, { type: 'tv', mode: 'scene' }, { type: 'set-scene', sceneId: 'food-court' }], 1000);
  let now = 2000;
  let m = nextMove(s, idx, { now, voice: false });
  run(m.acts, now);
  assert.ok(s.timer, 'the break timer is on the TV');
  if (phones) run([{ type: 'continue', promptId: s.prompt.id, by: 'p1' }], (now += 30_000));
  // play on until the next card, counting how long it took
  for (let k = 0; k < 20 && s.prompt?.index !== 1; k += 1) {
    m = nextMove(s, idx, { now, voice: false });
    if (m.acts) { now = Math.max(now, m.at ?? now); run(m.acts, now); } else now = Math.max(now + 1000, m.at ?? 0);
    if (!phones && s.prompt && !s.prompt.continued && s.prompt.index === 0 && m.why?.startsWith('Waiting')) now += 60_000;
  }
  return { s, now };
}

test('with phones, Ready ends the break: the next step comes on and the timer goes', () => {
  const { s, now } = play(true);
  assert.equal(s.prompt?.index, 1);
  assert.ok(now < 2000 + 3 * 60_000, `the game went on within a minute or so of Ready (${Math.round((now - 2000) / 1000)} s)`);
  assert.equal(s.timer, null, 'and the timer is off the TV');
});

// Two breaks in a row: a scene's brain break, then a next scene that opens with a break of its own
// (the intermission). One break is enough: the game goes straight on to the next scene's.
test('no brain break before a scene that opens with its own break', () => {
  const p2 = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));
  const fc = p2.scenes.find((s) => s.id === 'food-court');
  fc.beats = [{ text: 'Done', auto: { title: 'The end of it', text: 'That’s that.' } }];
  delete fc.grid.exits;
  assert.ok(fc.breakMinutes > 0, 'the demo food court has a brain break after it');
  const after = p2.scenes[p2.scenes.indexOf(fc) + 1];
  after.beats.unshift({ text: 'Break', do: { timer: 10, label: 'Break' }, auto: { title: 'Intermission', text: 'Ten minutes.' } });
  const ix = indexPack(p2);
  let s = createGame(p2);
  const run = (acts, now) => { for (const a of [].concat(acts)) { const r = reduce(s, ix, a, now); assert.equal(r.error, undefined, `${a.type}: ${r.error}`); s = r.state; } };
  run([{ type: 'claim', crawlerId: 'rosa', by: 'p1' }, { type: 'autopilot', on: true }, { type: 'tv', mode: 'scene' }, { type: 'set-scene', sceneId: 'food-court' }], 1000);
  let now = 2000;
  const titles = [];
  for (let k = 0; k < 30 && s.sceneId === 'food-court'; k += 1) {
    const m = nextMove(s, ix, { now, voice: false });
    if (m.acts) { now = Math.max(now, m.at ?? now); run(m.acts, now); } else now = Math.max(now + 1000, m.at ?? 0);
    if (s.prompt && !titles.includes(s.prompt.title)) titles.push(s.prompt.title);
    if (s.prompt && !s.prompt.continued && s.prompt.canContinue !== false) run({ type: 'continue', promptId: s.prompt.id, by: 'p1' }, now);
  }
  assert.equal(s.sceneId, after.id, 'on to the next scene');
  assert.ok(!titles.includes('Brain break'), `no brain break first (cards: ${titles.join(', ')})`);
});
