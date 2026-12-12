// The phones' Chat tab: everything said at the table, in order, so a player who missed a line
// (two characters talking over each other, a card going by mid-roll) can scroll back to it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';
import { publicView } from '../src/view.js';
import { newLines, appendSaid, mergeHeard, SAID_MAX } from '../src/transcript.js';

const pack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));

function setup() {
  const idx = indexPack(pack);
  let s = createGame(pack);
  let now = 1000;
  const run = (actions) => {
    for (const a of [].concat(actions)) {
      now += 1000;
      const r = reduce(s, idx, a, now);
      assert.equal(r.error, undefined, `${a.type}: ${r.error}`);
      s = r.state;
    }
    return s;
  };
  return { idx, run, get s() { return s; } };
}
const said = (s) => s.said.map((e) => [e.kind, e.who ?? e.title, e.text]);

test('what an NPC, the veteran, the System, the GM and the story cards say goes into the transcript, in order', () => {
  const t = setup();
  t.run([
    { type: 'claim', crawlerId: 'rosa', by: 'p1' },
    { type: 'veteran-set', crawlerId: 'theo', text: 'Stick with me.' },
    { type: 'table', mode: 'npc', npcId: 'gary', line: 'Welcome to the food court!' },
    { type: 'vet-say', text: 'He’s nervous. Ask him about the freezer.' },
    { type: 'announce', title: 'Attention, crawlers', text: 'The floor closes in one hour.' },
    { type: 'prompt', title: 'The freezer', text: 'Frost creeps under the door.', question: 'Who opens it?' },
    { type: 'prompt-set', reveal: 'It swings open on a wall of ice.' },
    { type: 'table', mode: 'npc', npcId: 'gary', line: 'Careful in there.' },
  ]);
  assert.deepEqual(said(t.s), [
    ['vet', 'theo', 'Stick with me.'],
    ['npc', 'gary', 'Welcome to the food court!'],
    ['vet', 'theo', 'He’s nervous. Ask him about the freezer.'],
    ['system', 'Attention, crawlers', 'The floor closes in one hour.'],
    ['card', 'The freezer', 'Frost creeps under the door.\n\n❓ Who opens it?'],
    ['card', 'The freezer', 'It swings open on a wall of ice.'],
    ['npc', 'gary', 'Careful in there.'],
  ]);
  assert.equal(new Set(t.s.said.map((e) => e.id)).size, t.s.said.length, 'every line has its own id');
  assert.ok(t.s.said.every((e, i) => i === 0 || e.t >= t.s.said[i - 1].t), 'in time order');
});

test('nothing twice: the same line again, or a change that says nothing, adds no line', () => {
  const t = setup();
  t.run({ type: 'table', mode: 'npc', npcId: 'gary', line: 'Hot dogs!' });
  const n = t.s.said.length;
  t.run([{ type: 'table', mode: 'npc', npcId: 'gary', line: 'Hot dogs!' }, { type: 'tv', mode: 'scene' }, { type: 'table', mode: 'idle' }]);
  assert.equal(t.s.said.length, n);
  t.run({ type: 'table', mode: 'npc', npcId: 'gary', line: 'Hot dogs!' });
  assert.equal(t.s.said.length, n, 'back to the same line after going idle: still one copy (it was the last thing said)');
});

test('System messages are caught even once the old feed is full and rolling over', () => {
  const t = setup();
  for (let i = 0; i < 35; i += 1) t.run({ type: 'announce', title: `Message ${i}`, text: `Number ${i}` });
  assert.equal(t.s.said.length, 35);
  assert.deepEqual(said(t.s).at(-1), ['system', 'Message 34', 'Number 34']);
});

test('the game keeps the last SAID_MAX lines; the phone view sends the last 40 with names and pictures', () => {
  const t = setup();
  t.run({ type: 'claim', crawlerId: 'rosa', by: 'p1' });
  for (let i = 0; i < SAID_MAX + 5; i += 1) t.run({ type: 'table', mode: 'npc', npcId: 'gary', line: `Line ${i}` });
  assert.equal(t.s.said.length, SAID_MAX);
  assert.equal(t.s.said.at(-1).text, `Line ${SAID_MAX + 4}`);
  const v = publicView(t.s, t.idx, pack);
  assert.equal(v.said.length, 40);
  assert.equal(v.said.at(-1).name, 'Gary the Hot Dog');
  assert.equal(v.said.at(-1).portrait, 'img/gary.svg');
});

test('a phone keeps its own longer copy: lines the game dropped stay, nothing twice, a new game’s reused ids still count', () => {
  const a = { id: 'w1.0', t: 100, kind: 'npc', who: 'gary', text: 'one' };
  const b = { id: 'w2.0', t: 200, kind: 'npc', who: 'gary', text: 'two' };
  const c = { id: 'w3.0', t: 300, kind: 'npc', who: 'gary', text: 'three' };
  let heard = mergeHeard([], [a, b]);
  assert.deepEqual(heard.map((e) => e.text), ['one', 'two']);
  assert.equal(mergeHeard(heard, [a, b]), heard, 'nothing new: the same list (no redraw)');
  heard = mergeHeard(heard, [b, c]); // the game dropped "one"
  assert.deepEqual(heard.map((e) => e.text), ['one', 'two', 'three']);
  heard = mergeHeard(heard, [{ ...a, t: 900, text: 'new game' }]);
  assert.equal(heard.at(-1).text, 'new game', 'the same id from a new game is a new line');
  assert.equal(mergeHeard(heard, [{ id: 'x', t: 1000, kind: 'system', text: 'last' }], 3).length, 3, 'capped');
});

test('newLines and appendSaid on their own: a card question, an empty card, a veteran line on a phone', () => {
  const base = createGame(pack);
  const next = { ...base, prompt: { id: 'p1', title: 'Hmm', text: '', question: 'Left or right?' } };
  assert.deepEqual(newLines(base, next), [{ kind: 'card', title: 'Hmm', text: '❓ Left or right?', tone: null }]);
  assert.deepEqual(appendSaid([], [], 3, 50), [], 'nothing said: unchanged');
  const out = appendSaid([], [{ kind: 'npc', who: 'gary', text: 'hi' }], 7, 50);
  assert.deepEqual(out, [{ id: 'w7.0', t: 50, kind: 'npc', who: 'gary', text: 'hi' }]);
});
