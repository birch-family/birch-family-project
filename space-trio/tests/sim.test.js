import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_HEARTS, STARS_FOR_TRIO } from '../src/rules.js';
import { IDLE_TO_CPU, ONLINE_FIELD, PLANETS, STEP, addWorm, createGame, fieldFor, hurtShip, isOver, retryPlanet, resizeGame, step } from '../src/sim.js';

const still = () => [0, 1, 2].map(() => ({ x: 0, y: 0, held: true }));
/** A game in the middle of a wave, with nothing on the way unless a test puts it there. */
function quiet(opts) {
  const s = createGame({ ...ONLINE_FIELD, seed: 5, ...opts });
  s.phase = 'wave';
  s.spawnT = s.wormT = s.powerT = 1e9;
  return s;
}
const run = (s, seconds, inputs = still()) => { for (let i = 0; i < seconds / STEP; i++) step(s, inputs); };

function rock(s, x, y, extra = {}) {
  const f = { id: s.nextId++, kind: 'rock', x, y, vx: 0, vy: 0, cruise: 0, r: 38, hp: 50, look: 0, a: 0, spin: 0, t: 0, hurt: 0, dead: false, ahead: null, side: 1, row: 1, tx: x, ty: y, ...extra };
  s.foes.push(f);
  return f;
}

test('shots go straight up, even while the ship slides sideways and with every power', () => {
  for (const power of [1, 2, 3]) {
    const s = quiet();
    s.ships[0].power = power;
    const inputs = still();
    inputs[0].x = 1;
    const first = new Map();
    let shots = 0;
    for (let i = 0; i < 60; i++) {
      step(s, inputs);
      for (const b of s.bullets) {
        if (!first.has(b.id)) { first.set(b.id, { x: b.x, y: b.y }); shots += 1; }
        assert.equal(b.x, first.get(b.id).x);
        assert.ok(b.y <= first.get(b.id).y);
      }
    }
    assert.ok(shots > 3);
  }
});

test('ships stay in the lower half, so the enemies are in front of them', () => {
  const s = quiet();
  run(s, 4, [0, 1, 2].map(() => ({ x: 0, y: -1, held: true })));
  for (const ship of s.ships) assert.ok(ship.y > s.h * 0.5, `${ship.y}`);
});

test('shooting a worm in the middle makes two worms', () => {
  const s = quiet();
  addWorm(s, 7);
  const pieces = [...s.foes];
  s.foes[3].hp = 1;
  s.foes.forEach((f, i) => { f.x = 700 - i * 34; f.y = 200; });
  s.bullets.push({ id: s.nextId++, x: pieces[3].x, y: 205, who: 1, dead: false });
  step(s, still());
  assert.equal(s.foes.length, 6);
  const heads = s.foes.filter((f) => !f.ahead);
  assert.deepEqual(heads, [pieces[0], pieces[4]], 'the piece behind the gap leads the second worm');
  assert.equal(s.ships[1].pops, 1);
  run(s, 1);
  assert.ok(heads.every((f) => Number.isFinite(f.x) && Number.isFinite(f.y)));
});

test('rocks bounce off each other: they part, and the small one moves more', () => {
  const s = quiet();
  const big = rock(s, 380, 200, { vx: 60, r: 44 });
  const small = rock(s, 440, 200, { vx: -120, r: 20 });
  step(s, still());
  assert.ok(big.vx < 60 && big.vx > -60, `big ${big.vx}`);
  assert.ok(small.vx > 60, `small ${small.vx}`);
  assert.ok(small.x - big.x >= (big.r + small.r) * 0.92 - 3);
  assert.ok(s.events.some((e) => e.type === 'bump' && e.size > 0.5));
});

test('a shot shoves a rock back up the screen', () => {
  const s = quiet();
  const f = rock(s, 305, 200, { vy: 100, cruise: 100 });
  s.bullets.push({ id: s.nextId++, x: 305, y: 215, who: 0, dead: false });
  step(s, still());
  assert.ok(f.vy < 80);
  run(s, 3);
  assert.ok(f.vy > 60, 'and then it carries on down');
});

test('friends rescue each other by touching the bubble, and all down means lost', () => {
  const s = quiet();
  const [pink, blue, yellow] = s.ships;
  for (let i = 0; i < MAX_HEARTS; i++) { pink.safe = 0; hurtShip(s, pink); }
  assert.ok(pink.down);
  run(s, 0.5);
  assert.ok(pink.down);
  blue.x = pink.x;
  blue.y = pink.y;
  step(s, still());
  assert.ok(!pink.down);
  assert.equal(blue.rescues, 1);
  pink.down = blue.down = yellow.down = true;
  step(s, still());
  assert.equal(s.phase, 'lost');
  s.ships[2].stars = 9;
  const again = retryPlanet(s);
  assert.equal(again.ships[2].stars, 9);
  assert.ok(again.ships.every((o) => !o.down && o.hearts === MAX_HEARTS));
});

test('the Trio Blast needs a full meter and all three ships together', () => {
  const s = quiet();
  rock(s, 100, 100, { hp: 5 });
  s.trio = STARS_FOR_TRIO;
  s.ships.forEach((o, i) => { o.x = 100 + i * 300; });
  step(s, still());
  assert.equal(s.blast, 0);
  s.ships.forEach((o, i) => { o.x = 350 + i * 60; });
  step(s, still());
  assert.ok(s.blast > 0);
  assert.equal(s.trio, 0);
  assert.ok(!s.foes.some((f) => f.kind === 'rock'));
});

test('the computer flies a ship until somebody does, and takes it back when they stop', () => {
  const s = quiet();
  const none = [0, 1, 2].map(() => ({ x: 0, y: 0, held: false }));
  run(s, 0.5, none);
  assert.ok(s.ships.every((o) => !o.human));
  none[2].x = -1;
  step(s, none);
  assert.deepEqual(s.ships.map((o) => o.human), [false, false, true]);
  none[2].x = 0;
  run(s, IDLE_TO_CPU + 0.1, none);
  assert.ok(!s.ships[2].human);
});

test('the computer can finish the whole game, and nothing ever leaves the number line', () => {
  const s = createGame({ ...fieldFor(1280, 800), top: 90, bottom: 0, seed: 11 });
  let left = 60 * 60 * 25;
  let game = s;
  const seen = new Set();
  while (left-- > 0 && game.phase !== 'won') {
    step(game, null);
    game.events.length = 0;
    seen.add(game.planet);
    if (game.phase === 'lost') game = retryPlanet(game);
    if (left % 200 === 0) for (const f of [...game.foes, ...game.ships]) assert.ok(Number.isFinite(f.x + f.y + (f.vx || 0)));
  }
  assert.equal(game.phase, 'won');
  assert.ok(isOver(game));
  assert.equal(seen.size, PLANETS.length);
});

test('turning a phone keeps everyone on the screen', () => {
  const s = quiet();
  resizeGame(s, 500, 1500, 120, 200);
  for (const o of s.ships) assert.ok(o.x > 0 && o.x < 500 && o.y > 120 && o.y < 1300);
});
