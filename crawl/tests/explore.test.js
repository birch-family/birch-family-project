// After a scene's story, a map with a way out (grid.exits) lets the party explore, rest and sort
// their gear; they go on when a player walks through the door, not when the game decides.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack, validatePack } from '../src/pack.js';
import { createGame, reduce } from '../src/state.js';
import { publicView } from '../src/view.js';
import { nextMove } from '../src/autopilot.js';
import { myStatus, roomStatus } from '../src/status.js';

const pack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));
const DOOR = [[15, 4], [15, 5]];
pack.scenes.find((s) => s.id === 'food-court').grid.exits = [{ to: 'boss', label: 'the service door', cells: DOOR }];
const idx = indexPack(pack);

function run(state, actions, now = 1000) {
  let s = state;
  for (const a of actions) {
    const r = reduce(s, idx, a, now);
    assert.equal(r.error, undefined, `${a.type}: ${r.error}`);
    s = r.state;
  }
  return s;
}

/** Rosa on a phone (p1), the rest companions; the food court's story all done. */
function done(phone = true) {
  const scene = idx.scenes.get('food-court');
  return run(createGame(pack), [
    ...(phone ? [{ type: 'claim', crawlerId: 'rosa', by: 'p1' }] : []),
    { type: 'autopilot', on: true },
    { type: 'tv', mode: 'scene' },
    { type: 'set-scene', sceneId: 'food-court' },
    ...scene.beats.map((_, index) => ({ type: 'beat', sceneId: 'food-court', index })),
  ]);
}
/** Do autopilot's next move; Rosa taps Ready on any card. */
function go(s, now) {
  const m = nextMove(s, idx, { now, voice: false });
  if (m?.acts) return { s: run(s, m.acts, Math.max(now, m.at ?? now)), m };
  if (s.prompt && !s.prompt.continued) return { s: run(s, [{ type: 'continue', promptId: s.prompt.id, by: 'p1' }], now), m };
  return { s, m };
}

test('the pack with a door is valid, and a bad door is caught', () => {
  assert.deepEqual(validatePack(pack).errors, []);
  const bad = structuredClone(pack);
  bad.scenes.find((s) => s.id === 'food-court').grid.exits = [{ to: 'nowhere', cells: [[99, 0]] }];
  const errs = validatePack(bad).errors.join('\n');
  assert.match(errs, /unknown scene "nowhere"/);
  assert.match(errs, /cell \[99,0\] is off the board or rock/);
});

test('after the break the party explores; the game waits until a player walks out the door', () => {
  let s = done();
  let now = 5000;
  let m;
  // the brain break, then Ready
  ({ s, m } = go(s, now));
  assert.equal(s.prompt?.index, 'break', m.why);
  ({ s } = go(s, (now += 1000)));
  ({ s, m } = go(s, (now += 1000)));
  assert.ok(!m.acts.some((a) => a.type === 'set-scene'), 'no jump to the next scene');
  assert.equal(s.exploring, 'food-court');
  assert.equal(s.tv.mode, 'map');
  assert.equal(s.prompt?.index, 'explore');
  assert.match(s.prompt.text, /walk through the service door/);
  // the phones and TV know where the door is
  const v = publicView(s, idx, pack);
  assert.deepEqual(v.explore.exits[0].cells, DOOR.map(([col, row]) => ({ col, row })));
  // the card clears on Ready; then it just waits, however long
  ({ s } = go(s, (now += 1000)));
  ({ s } = go(s, (now += 1000)));
  assert.equal(s.prompt, null);
  for (let k = 0; k < 3; k += 1) {
    m = nextMove(s, idx, { now: (now += 600000), voice: false });
    assert.equal(m.acts, undefined, 'still exploring');
    assert.match(m.why, /Exploring .*walk through the service door/);
  }
  const vv = publicView(s, idx, pack);
  assert.equal(myStatus(vv, vv.crawlers.find((c) => c.id === 'rosa')).tab, 'map');
  assert.match(roomStatus(vv).text, /walk through the service door \(on to /);
  // a companion standing in the doorway doesn't take everyone through
  const key = Object.keys(s.board).find((k) => s.board[k]['c:rosa']);
  s = structuredClone(s);
  s.board[key]['c:theo'] = { col: 15, row: 4 };
  const c = nextMove(s, idx, { now: (now += 1000), voice: false });
  assert.ok(!(c.acts || []).some((a) => a.type === 'set-scene'), c.why);
  // Rosa walks there (a move the autopilot accepts), and everyone goes on
  s.board[key]['c:theo'] = { col: 12, row: 4 };
  s = run(s, [{ type: 'move-token', tokenId: 'c:rosa', col: 15, row: 5, by: 'p1' }], now);
  // the move is accepted, the companions catch up, and through the door they all go
  const whys = [];
  for (let k = 0; k < 12 && s.sceneId === 'food-court'; k += 1) { ({ s, m } = go(s, (now += 3000))); whys.push(m?.why); }
  assert.ok(m.acts.some((a) => a.type === 'set-scene' && a.sceneId === 'boss'), whys.join(' | '));
  assert.match(m.why, /Rosa Vega goes through the service door/);
  assert.equal(s.sceneId, 'boss');
  assert.equal(s.exploring, null);
});

test('with nobody on a phone there is nobody to walk: the game moves on as before', () => {
  let s = done(false);
  let now = 5000;
  let m;
  ({ s, m } = go(s, now));
  for (let k = 0; k < 6 && s.sceneId === 'food-court'; k += 1) ({ s, m } = go(s, (now += 400000)));
  assert.equal(s.sceneId, 'boss', m?.why);
});
