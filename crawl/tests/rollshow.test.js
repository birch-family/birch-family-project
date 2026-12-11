// The TV roll show (rollshow.js) with a tiny stand-in DOM: the 3D dice tray's canvas must survive
// every roll (it once got emptied out each time the tray was shown, so the TV showed no dice).
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

class FakeNode {}
class FakeEl extends FakeNode {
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

const { createRollShow } = await import('../src/rollshow.js');

const roll = (id) => ({ kind: 'roll', id, crawlerId: 'a', name: 'Tester', label: 'DEX check', purpose: 'check', faces: [{ sides: 20, value: 14 }], kept: null, natural: null, mod: 3, bonuses: [], total: 17 });

test('the roll show keeps the dice tray’s canvas and rolls it, roll after roll', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const layer = new FakeEl('div');
    const rolled = [];
    let made = 0;
    const show = createRollShow(layer, {
      getView: () => ({ crawlers: [{ id: 'a' }], prompt: { title: 'Leg 1', rolling: ['Tester'] } }),
      makeTray: (el) => { made += 1; const canvas = new FakeEl('canvas'); el.append(canvas); return { roll: (d) => rolled.push(d) }; },
    });
    const tray = layer.children.find((c) => c.className.includes('rh-tray'));
    assert.ok(tray, 'a tray box');
    show.push(roll('r1'));
    mock.timers.tick(400); // the card steps back first
    assert.equal(made, 1);
    assert.equal(rolled.length, 1);
    assert.equal(rolled[0][0].value, 14);
    assert.ok(tray.children.some((c) => c.tag === 'canvas'), 'the canvas is still in the tray while the dice roll');
    assert.ok(tray.classList.contains('on'), 'the tray is showing');
    mock.timers.tick(20000);
    show.push(roll('r2'));
    mock.timers.tick(400);
    assert.equal(made, 1, 'one tray, made once');
    assert.equal(rolled.length, 2);
    assert.ok(tray.children.some((c) => c.tag === 'canvas'), 'still there on the next roll');
    const tally = layer.children.find((c) => c.className.includes('ah-tally'));
    mock.timers.tick(5000);
    const text = JSON.stringify(tally.children, (k, v) => (k === 'style' ? undefined : v));
    assert.match(text, /Leg 1/, 'says what the roll is for');
    assert.match(text, /17/, 'counts up to the total');
  } finally { mock.timers.reset(); }
});

// The roll's tally used to land on top of the story card it was for, the two texts over each
// other. Now the card steps back while a roll (and its verdict) plays, and comes back after.
test('the card steps back while a roll plays and comes back once it is over', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const busy = [];
    const layer = new FakeEl('div');
    const show = createRollShow(layer, { getView: () => ({ crawlers: [{ id: 'a' }] }), onBusy: (on) => busy.push(on) });
    const tally = layer.children.find((c) => c.className.includes('ah-tally'));
    show.push(roll('r1'));
    show.push({ kind: 'degree', id: 'd1', purpose: 'check', degree: 'success', success: true, who: 'Tester', label: 'DEX check' });
    mock.timers.tick(1);
    assert.deepEqual(busy, [true], 'the card steps back as the dice roll');
    assert.ok(!tally.classList.contains('on'), 'and the tally waits until it has (never both at once)');
    mock.timers.tick(400);
    assert.ok(tally.classList.contains('on'), 'then the tally comes up');
    for (let k = 0; k < 30; k += 1) mock.timers.tick(1000);
    assert.deepEqual(busy, [true, false], 'and comes back once, after the verdict');
  } finally { mock.timers.reset(); }
});

// The verdict comes a moment after its roll (a separate event): the card used to pop back up in
// between, then step back again for the verdict.
test('the card stays back between a roll and the verdict that follows it', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const busy = [];
    const layer = new FakeEl('div');
    const show = createRollShow(layer, { getView: () => ({ crawlers: [{ id: 'a' }] }), onBusy: (on) => busy.push(on) });
    const shade = layer.children.find((c) => c.className.includes('rh-shade'));
    show.push(roll('r1'));
    mock.timers.tick(1);
    for (let k = 0; k < 80 && shade.classList.contains('on'); k += 1) mock.timers.tick(250); // the roll plays out
    assert.ok(!shade.classList.contains('on'), 'the roll is over');
    mock.timers.tick(1000); // its verdict comes a second later
    show.push({ kind: 'degree', id: 'd1', purpose: 'check', degree: 'success', success: true, who: 'Tester', label: 'DEX check' });
    for (let k = 0; k < 10; k += 1) mock.timers.tick(1000);
    assert.deepEqual(busy, [true, false], 'one step back, one return');
  } finally { mock.timers.reset(); }
});
