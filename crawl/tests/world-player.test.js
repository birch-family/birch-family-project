// The player page's pure parts: the voice line, and how a feed line is broken into pieces that stand out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createVoiceQueue } from '../src/world/voice-queue.js';
import { buildNameIndex, segmentFeedText, degreeWord, hurtText } from '../src/world/feed-format.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
/** A speaker that logs what it plays and ends each clip when told to. */
function speaker({ how = () => 'ended' } = {}) {
  const log = [];
  const ends = [];
  const play = (clip) => {
    log.push(`play ${clip.id}`);
    return { done: new Promise((r) => ends.push(() => r(how(clip)))), stop: () => log.push(`stop ${clip.id}`) };
  };
  return { log, play, end: async () => { ends.shift()?.(); await tick(); await tick(); } };
}

test('voice clips wait their turn instead of cutting each other off', async () => {
  const s = speaker();
  const q = createVoiceQueue({ play: s.play });
  q.add({ id: 'a' }); q.add({ id: 'b' }); q.add({ id: 'c' });
  await tick();
  assert.deepEqual(s.log, ['play a'], 'b does not start, or stop a');
  assert.equal(q.add({ id: 'b' }), false, 'the relay repeating a clip does not play it twice');
  await s.end();
  await s.end();
  assert.deepEqual(s.log, ['play a', 'play b', 'play c']);
  await s.end();
  assert.equal(q.state().playing, null);
  q.replay();
  await tick();
  assert.equal(s.log.at(-1), 'play c');
});

test('the voice line survives a broken clip, a long backlog, and being muted', async () => {
  const s = speaker();
  const q = createVoiceQueue({ play: (c) => { if (c.id === 'bad') throw new Error('nope'); return s.play(c); }, maxWaiting: 2 });
  q.add({ id: 'bad' });
  for (const id of ['1', '2', '3', '4']) q.add({ id });
  await tick(); await tick();
  assert.equal(s.log[0], 'play 3', 'the oldest waiting lines are dropped, not the newest');
  q.stop();
  assert.equal(s.log.at(-1), 'stop 3');
  await s.end();
  assert.deepEqual(q.state(), { playing: null, waiting: 0, blocked: false }, 'muting also clears what was waiting');
});

test('a clip the browser blocked plays, first, once the player taps', async () => {
  let allowed = false;
  const s = speaker({ how: () => (allowed ? 'ended' : 'blocked') });
  const q = createVoiceQueue({ play: s.play });
  q.add({ id: 'a' }); q.add({ id: 'b' });
  await tick(); await s.end();
  assert.deepEqual([q.state().blocked, q.state().waiting], [true, 2]);
  allowed = true;
  q.resume();
  await tick(); await s.end();
  assert.deepEqual(s.log, ['play a', 'play a', 'play b']);
});

const names = buildNameIndex([
  { type: 'item', id: 'sword', name: 'Longsword' }, { type: 'item', id: 'keen', name: 'Keen Longsword' },
  { type: 'item', id: 'torch', name: 'Torch' }, { type: 'item', id: 'plus', name: 'Rope (50 ft)' }, { type: 'place', id: 'hall', name: 'The Lichen-Lit Hallway' },
]);
const marks = (t) => segmentFeedText(t, names).filter((s) => s.t !== 'text').map((s) => [s.t, s.text]);

test('items, places, damage, healing, rewards and directions stand out', () => {
  assert.deepEqual(marks('Opened Bronze Box — found Keen Longsword + 12 Gold!'), [['item', 'Keen Longsword'], ['gold', '+ 12 Gold']]);
  assert.deepEqual(marks('Goblin Scavenger hits you with Rusty Shiv for 5 damage (6 − 1 DR)'), [['damage', '5 damage']]);
  assert.deepEqual(marks('💚 Safe Room Rest: +4 HP · +1 Mana'), [['heal', '+4 HP'], ['mana', '+1 Mana']]);
  assert.deepEqual(marks('Entered The Lichen-Lit Hallway.'), [['place', 'The Lichen-Lit Hallway']]);
  assert.deepEqual(marks('🎲 Search: rolled 17 vs DC 13 (success)! You find a Rope (50 ft).'), [['roll', 'rolled 17 vs DC 13 (success)'], ['item', 'Rope (50 ft)']]);
  assert.deepEqual(marks('Scratching to the east. The left tunnel is colder.'), [['dir', 'to the east'], ['dir', 'left tunnel']]);
  assert.deepEqual(marks('Torches line the walls. You were right, and you left the coat at rest.'), [], 'only whole names, and only real directions');
});

test('a feed line always reads exactly as it was written', () => {
  for (const t of ['', 'plain', 'Keen Longsword', '−5 HP −5 HP', '🎲 rolled 3 vs DC 12 (fail) + 5 Gold, 2 Favor <b>x</b>']) {
    assert.equal(segmentFeedText(t, names).map((s) => s.text).join(''), t);
    assert.equal(segmentFeedText(t).map((s) => s.text).join(''), t);
  }
});

test('results and hits are said in plain words', () => {
  assert.equal(degreeWord('major'), 'failed badly', 'the rules call a bad failure "major"');
  assert.equal(hurtText({ by: [{ name: 'Rat', attack: 'Bite' }, { name: 'Goblin', attack: 'Shiv' }] }), 'Rat hit you with Bite, then Goblin hit you with Shiv');
  assert.match(hurtText({ by: [], extracted: true }), /You took damage.*Safe Room/);
});

test('every color name world.css uses is defined', () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const css = read('world.css');
  const defined = new Set([...(css + read('style.css')).matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const missing = [...new Set([...css.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]))].filter((n) => !defined.has(n));
  assert.deepEqual(missing, []);
});
