// The party stands on the map once the game starts, and an NPC walks up to them before talking
// ({ approach: npcId }), instead of the conversation starting out of nowhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack, validatePack } from '../src/pack.js';
import { createGame, reduce, boardKey } from '../src/state.js';
import { nextMove, approachGap, repeatCount, REPEAT_LIMIT } from '../src/autopilot.js';
import { gridOf, distance, stepToward, besideNearest, cellKey, neighbors as neighborsOf } from '../src/board.js';

const demo = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));

/** The demo with its map scene opening on Gary walking up, then talking. */
function approachPack() {
  const p = structuredClone(demo);
  const scene = p.scenes.find((s) => s.id === 'food-court');
  scene.grid.npcs = { gary: [14, 2] };
  scene.beats = [
    { text: 'Gary walks over.', do: { approach: 'gary' } },
    { text: 'Gary talks.', do: { npc: 'gary', line: 'Welcome!' } },
    ...scene.beats,
  ];
  return p;
}

function setup(p = approachPack()) {
  const idx = indexPack(p);
  let s = createGame(p);
  const run = (actions, now = 1000) => {
    for (const a of [].concat(actions)) {
      const r = reduce(s, idx, a, now);
      assert.equal(r.error, undefined, `${a.type}: ${r.error}`);
      s = r.state;
    }
    return s;
  };
  return { p, idx, run, get s() { return s; } };
}

test('board: a step toward the party gets one cell closer; beside-nearest finds the free cell next to them', () => {
  const g = gridOf({ map: 'x', grid: { type: 'hex', cols: 16, width: 1600, height: 900 } });
  const party = [{ col: 2, row: 7 }, { col: 3, row: 7 }];
  const from = { col: 12, row: 3 };
  const step = stepToward(g, from, party, new Set(party.map(cellKey)));
  assert.equal(distance(g, step, party[1]), distance(g, from, party[1]) - 1);
  const beside = besideNearest(g, from, party, new Set([cellKey({ col: 4, row: 7 })]));
  assert.equal(Math.min(...party.map((c) => distance(g, beside, c))), 1);
  assert.notEqual(cellKey(beside), '4,7', 'not a taken cell');
  assert.equal(stepToward(g, { col: 4, row: 7 }, party, new Set(party.map(cellKey))), null, 'already beside them: nowhere closer (their own cells are taken)');
});

test('the game starts on a scene with a map: the party is on it (and a new scene puts them on its map)', () => {
  const t = setup();
  t.run([{ type: 'set-scene', sceneId: 'food-court' }]);
  assert.deepEqual(t.s.board[boardKey(t.idx, 'food-court')] || {}, {}, 'still in the lobby: nobody placed yet');
  t.run([{ type: 'tv', mode: 'scene' }]);
  const board = t.s.board[boardKey(t.idx, 'food-court')];
  assert.equal(Object.keys(board).filter((k) => k.startsWith('c:')).length, t.p.crawlers.length);
  assert.deepEqual(board['c:rosa'], { col: 1, row: 7 }, 'on the scene’s party start cells');
});

test('an NPC appears at its spot and walks up a cell at a time; arrive: straight to the party', () => {
  const t = setup();
  t.run([{ type: 'set-scene', sceneId: 'food-court' }, { type: 'tv', mode: 'scene' }]);
  assert.equal(approachGap(t.s, t.idx, 'food-court', 'gary'), Infinity);
  t.run({ type: 'npc-walk', npcId: 'gary' });
  assert.deepEqual(t.s.board[boardKey(t.idx, 'food-court')]['n:gary'], { col: 14, row: 2 });
  let gap = approachGap(t.s, t.idx, 'food-court', 'gary');
  for (let i = 0; i < 30 && gap > 1; i += 1) {
    t.run({ type: 'npc-walk', npcId: 'gary' });
    const next = approachGap(t.s, t.idx, 'food-court', 'gary');
    assert.equal(next, gap - 1, 'one cell nearer each time');
    gap = next;
  }
  assert.equal(gap, 1);
  t.run({ type: 'npc-walk', npcId: 'gary' });
  assert.equal(approachGap(t.s, t.idx, 'food-court', 'gary'), 1, 'beside them: stays put');
  const u = setup();
  u.run([{ type: 'set-scene', sceneId: 'food-court' }, { type: 'tv', mode: 'scene' }, { type: 'npc-walk', npcId: 'gary', arrive: true }]);
  assert.equal(approachGap(u.s, u.idx, 'food-court', 'gary'), 1, 'the GM’s one tap: there at once');
  const v = setup();
  assert.match(reduce(v.s, v.idx, { type: 'npc-walk', npcId: 'gary', sceneId: 'closing-time' }, 1).error, /no battle map/);
});

test('autopilot: the NPC walks all the way up before the conversation starts', () => {
  const t = setup();
  t.run([{ type: 'set-scene', sceneId: 'food-court' }, { type: 'tv', mode: 'scene' }, { type: 'autopilot', on: true }]);
  let now = 2000;
  const seen = [];
  for (let i = 0; i < 40; i += 1) {
    const m = nextMove(t.s, t.idx, { now, voice: false });
    if (!m?.acts) break;
    now = Math.max(now, m.at);
    seen.push(m.why);
    t.run(m.acts, now);
    if (t.s.table.mode === 'npc') break;
  }
  const appears = seen.findIndex((w) => /Gary.* appears/.test(w));
  const walks = seen.filter((w) => /walks up/.test(w)).length;
  const talks = seen.findIndex((w) => /Gary.* speaks/.test(w));
  assert.ok(appears >= 0 && walks >= 5 && talks > appears, seen.join(' | '));
  assert.ok(seen.slice(appears, talks).some((w) => /is with the party/.test(w)), 'arrives before talking');
  assert.equal(approachGap(t.s, t.idx, 'food-court', 'gary'), 1);
});

test('autopilot: a long walk up is progress, not a loop (the GM console’s repeat guard lets it finish)', () => {
  // the bug: every step was the same move, so a walk of more than a few cells read as "Autopilot got stuck"
  const t = setup();
  t.run([{ type: 'set-scene', sceneId: 'food-court' }, { type: 'tv', mode: 'scene' }, { type: 'autopilot', on: true }]);
  let now = 2000;
  let guard = null;
  let walks = 0;
  for (let i = 0; i < 40 && t.s.table.mode !== 'npc'; i += 1) {
    const m = nextMove(t.s, t.idx, { now, voice: false });
    if (!m?.acts) break;
    now = Math.max(now, m.at);
    guard = repeatCount(guard, m);
    assert.ok(guard.n <= REPEAT_LIMIT, `stuck on: ${m.why}`);
    if (/walks up/.test(m.why)) walks += 1;
    t.run(m.acts, now);
  }
  assert.ok(walks > REPEAT_LIMIT, `a walk longer than the guard's limit (${walks} steps)`);
  assert.equal(t.s.table.mode, 'npc', 'Gary got there and is talking');
  // a walk that can't get any closer is still caught: wall the party in so there's no cell beside them
  const u = setup();
  u.run([{ type: 'set-scene', sceneId: 'food-court' }, { type: 'tv', mode: 'scene' }, { type: 'npc-walk', npcId: 'gary' }, { type: 'autopilot', on: true }]);
  while (approachGap(u.s, u.idx, 'food-court', 'gary') > 2) u.run({ type: 'npc-walk', npcId: 'gary' });
  // two cells off: fill every free cell beside the party with props, so Gary can't get any nearer
  const g = gridOf(u.idx.scenes.get('food-court'));
  const board = u.s.board[boardKey(u.idx, 'food-court')];
  const busy = new Set(Object.values(board).map(cellKey));
  const party = Object.entries(board).filter(([k]) => k.startsWith('c:')).map(([, c]) => c);
  for (const c of party) for (const n of neighborsOf(g, c)) if (!busy.has(cellKey(n))) { board[`x:${cellKey(n)}`] = n; busy.add(cellKey(n)); }
  let blocked = null;
  for (let i = 0; i < REPEAT_LIMIT + 1; i += 1) {
    const m = nextMove(u.s, u.idx, { now: 5000 + i * 1000, voice: false });
    assert.match(m.why, /walks up/);
    blocked = repeatCount(blocked, m);
    u.run(m.acts, 5000 + i * 1000);
  }
  assert.ok(blocked.n > REPEAT_LIMIT, 'no progress: the same move, so the guard hands over');
});

test('autopilot: if a player walks over first, the conversation starts there', () => {
  const t = setup();
  t.run([{ type: 'set-scene', sceneId: 'food-court' }, { type: 'tv', mode: 'scene' }, { type: 'npc-walk', npcId: 'gary' }]);
  // Rosa's token right next to where Gary stands
  t.run({ type: 'move-token', sceneId: 'food-court', tokenId: 'c:rosa', col: 13, row: 2 });
  t.run({ type: 'autopilot', on: true });
  const m = nextMove(t.s, t.idx, { now: 5000, voice: false });
  assert.match(m.why, /is with the party/);
});

test('pack validation: approach and grid.npcs name real NPCs on the board', () => {
  assert.equal(validatePack(approachPack()).ok, true, validatePack(approachPack()).errors.join('; '));
  const p = approachPack();
  p.scenes.find((s) => s.id === 'food-court').grid.npcs = { nobody: [99, 0] };
  p.scenes.find((s) => s.id === 'food-court').beats[0].do.approach = 'nobody';
  const v = validatePack(p);
  assert.ok(v.errors.some((e) => /unknown npc "nobody"/.test(e)) && v.errors.some((e) => /off the/.test(e)) && v.errors.some((e) => /grid.npcs names unknown npc/.test(e)), v.errors.join('; '));
});
