// The TV's fight show (fightshow.js) with a stand-in DOM and arena: mobs that close in together
// play as one moment, not one caption each.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

class FakeNode {}
class FakeEl extends FakeNode {
  get offsetWidth() { return 0; }
  constructor(tag) { super(); this.tag = tag; this.children = []; this.className = ''; this.attrs = {}; this.style = { setProperty() {} }; this.dataset = {}; this.textContent = ''; }
  get classList() {
    const self = this;
    const list = () => self.className.split(' ').filter(Boolean);
    return {
      add: (...c) => { self.className = [...new Set([...list(), ...c])].join(' '); },
      remove: (...c) => { self.className = list().filter((x) => !c.includes(x)).join(' '); },
      contains: (c) => list().includes(c),
    };
  }
  append(...c) { this.children.push(...c); }
  replaceChildren(...c) { this.children = [...c]; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener() {}
}
globalThis.Node = FakeNode;
globalThis.document = { createElement: (t) => new FakeEl(t), createTextNode: (t) => Object.assign(new FakeNode(), { text: t }) };
globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
globalThis.window = globalThis;

const { createFightShow } = await import('../src/fightshow.js');

function arenaStub() {
  const moved = [];
  const noop = () => {};
  return { moved, moveNow: (id) => moved.push(id), focus: noop, has: () => true, dice: noop, hurtNumber: noop, fall: noop, clearAims: noop, attack: noop, hold: noop, unitName: () => '', sync: noop, intro: noop, aim: noop };
}
const step = (id, n) => ({ kind: 'moved', id: `mv${n}`, targetId: id, name: `Goblin ${n}`, ft: 20, toward: 'Theo' });

test('mobs closing in together play as one moment', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const arena = arenaStub();
    const hud = new FakeEl('div');
    const show = createFightShow(arena, hud, { getView: () => ({ crawlers: [], encounter: { monsters: [] } }) });
    const caption = hud.children.find((c) => c.className.includes('ah-caption'));
    // they come in as separate updates a few ms apart (autopilot sends each move on its own)
    for (let n = 1; n <= 5; n += 1) { show.push(step(`m${n}`, n)); mock.timers.tick(30); }
    mock.timers.tick(400);
    assert.deepEqual(arena.moved, ['m1', 'm2', 'm3', 'm4', 'm5'], 'all five step up at once');
    assert.match(JSON.stringify(caption.children), /Goblin 1, Goblin 2 and 3 more close in/);
    mock.timers.tick(2500);
    assert.equal(show.busy, false, 'in one beat, not five');
  } finally { mock.timers.reset(); }
});

test('a crawler’s move and a Step with a swing keep their own moments', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const arena = arenaStub();
    const show = createFightShow(arena, new FakeEl('div'), { getView: () => ({ crawlers: [], encounter: { monsters: [] } }) });
    show.push(step('m1', 1));
    show.push({ ...step('c:theo', 2), name: 'Theo' });
    mock.timers.tick(400);
    assert.deepEqual(arena.moved, ['m1'], 'the crawler waits its turn');
  } finally { mock.timers.reset(); }
});
