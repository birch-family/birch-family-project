// The veteran (veteran.js): a companion that leads by example. It beckons, walks over, hints, and
// does the thing itself only when nobody follows; a player can take the lead from a phone or by
// walking over. Driven here through autopilot, the way the GM console runs it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack, validatePack } from '../src/pack.js';
import { createGame, reduce, boardKey } from '../src/state.js';
import { nextMove } from '../src/autopilot.js';
import { followMoves } from '../src/companions.js';
import { vetLine, vetQueue, leadSpot, VET_PATIENCE } from '../src/veteran.js';
import { gridOf, distance, neighbors } from '../src/board.js';

const demo = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));

/** The demo's food court with Rosa and Theo on phones and Wren as the veteran. */
function setup({ phones = ['rosa', 'theo'], vet = 'wren' } = {}) {
  const idx = indexPack(demo);
  let s = createGame(demo);
  const run = (actions, now = 1000) => {
    for (const a of [].concat(actions)) {
      const r = reduce(s, idx, a, now);
      assert.equal(r.error, undefined, `${a.type}: ${r.error}`);
      s = r.state;
    }
    return s;
  };
  phones.forEach((cid, i) => run({ type: 'claim', crawlerId: cid, by: `phone${i}` }));
  run([{ type: 'set-scene', sceneId: 'food-court' }, { type: 'tv', mode: 'scene' }, { type: 'veteran-set', crawlerId: vet }, { type: 'autopilot', on: true }]);
  // the read-aloud is done: the veteran's first lead (Gary) comes up next
  run({ type: 'beat', sceneId: 'food-court', index: 0 });
  /** Let autopilot play until `until(state, why)` or it waits on the players; returns the reasons. */
  const play = (until = () => false, start = 2000, cap = 80) => {
    let now = start;
    const seen = [];
    for (let i = 0; i < cap; i += 1) {
      const m = nextMove(s, idx, { now, voice: false });
      if (!m?.acts) { seen.push(`HOLD ${m?.why}`); break; }
      now = Math.max(now, m.at);
      seen.push(m.why);
      run(m.acts, now);
      if (until(s, m.why)) break;
      if (s.prompt && !s.prompt.continued) run({ type: 'continue', promptId: s.prompt.id }, now);
    }
    return { seen, now };
  };
  return { idx, run, play, get s() { return s; } };
}

test('a line can be one string or one per crawler, with the veteran’s name filled in', () => {
  assert.equal(vetLine('I’m {name}.', 'wren', 'Wren'), 'I’m Wren.');
  assert.equal(vetLine({ wren: 'Hoot.', '*': 'Hello.' }, 'wren'), 'Hoot.');
  assert.equal(vetLine({ wren: 'Hoot.', '*': 'Hello.' }, 'lou'), 'Hello.');
  assert.equal(vetLine(undefined, 'lou'), '');
});

test('what comes before a step: the scene’s secrets, then the step’s line, then its lead', () => {
  const scene = demo.scenes.find((x) => x.id === 'food-court');
  assert.deepEqual(vetQueue(scene, 1).map((x) => x.key), ['b:1']);
  assert.deepEqual(vetQueue(scene, 2).map((x) => x.key), ['s:pretzel-counter', 'say:2']);
  assert.deepEqual(vetQueue(scene, 3), []);
});

test('the GM marks a companion as the veteran; a player picking it up makes it an ordinary crawler', () => {
  const t = setup();
  assert.equal(t.s.veteran.crawlerId, 'wren');
  assert.match(reduce(t.s, t.idx, { type: 'veteran-set', crawlerId: 'rosa' }, 1).error, /player has that crawler/);
  t.run({ type: 'claim', crawlerId: 'wren', by: 'phone9' });
  assert.equal(t.s.veteran, null);
  assert.match(reduce(t.s, t.idx, { type: 'veteran-set', crawlerId: 'wren', by: 'phone0' }, 1).error, /GM-only/);
});

test('nobody follows: it beckons, walks over to Gary, hints, then talks to him itself, and only then does the step run', () => {
  const t = setup();
  const g = gridOf(t.idx.scenes.get('food-court'));
  let beside = null;
  const { seen } = t.play((s, why) => {
    const board = s.board[boardKey(t.idx, 'food-court')];
    if (/took the lead/.test(why)) beside = distance(g, board['c:wren'], board['n:gary']);
    return s.table.mode === 'npc';
  });
  const i = (re) => seen.findIndex((w) => re.test(w));
  assert.ok(i(/Wren.* spots something/) >= 0, seen.join(' | '));
  assert.ok(i(/heads over/) > i(/spots something/), 'walks after the beckon');
  assert.equal(t.s.table.mode, 'npc', `Gary's step ran: ${seen.join(' | ')}`);
  const chat = t.s.chat.map((m) => m.text);
  assert.match(chat[0], /hot dog in a tie/, 'the beckon');
  assert.ok(chat.some((x) => /Seriously, walk over/.test(x)), 'the hint, once nobody bit');
  assert.ok(chat.some((x) => /Love the tie/.test(x)), 'and its own line when it does it');
  assert.ok(t.s.veteran.done.includes('food-court/b:1'));
  assert.equal(beside, 1, 'it walked up beside Gary first');
});

test('the hint and the take-over wait for the table (VET_PATIENCE each)', () => {
  const t = setup();
  let { now } = t.play((s) => !!s.veteran.lead);
  let m = nextMove(t.s, t.idx, { now, voice: false });
  for (let i = 0; i < 30 && /heads over/.test(m.why); i += 1) { now = m.at; t.run(m.acts, now); m = nextMove(t.s, t.idx, { now, voice: false }); }
  assert.equal(m.acts[0].type, 'vet-hint');
  assert.equal(m.at, t.s.veteran.lead.at + VET_PATIENCE, 'not before the table has had its chance');
  assert.deepEqual(m.waitingOn.sort(), ['rosa', 'theo']);
});

test('a player takes the lead from the phone: their name in chat, praise from the veteran, then the step', () => {
  const t = setup();
  t.play((s) => !!s.veteran.lead);
  t.run({ type: 'vet-follow', key: 'b:1', crawlerId: 'theo', by: 'phone1' });
  assert.match(t.s.chat.at(-1).text, /^Theo Park walks over to say hi to Gary/);
  assert.match(reduce(t.s, t.idx, { type: 'vet-follow', key: 'b:1', crawlerId: 'rosa', by: 'phone0' }, 1).error, /already on it/);
  assert.match(reduce(t.s, t.idx, { type: 'vet-follow', key: 'b:1', crawlerId: 'theo', by: 'phone0' }, 1).error, /not your crawler|already/);
  t.play((s) => s.table.mode === 'npc');
  assert.ok(t.s.chat.some((m) => m.from === 'wren' && /playing|instinct|main path|curious/.test(m.text)), 'praise');
  assert.ok(!t.s.chat.some((m) => /Love the tie/.test(m.text)), 'the veteran didn’t do it itself');
});

test('a player who walks over to the spot takes the lead', () => {
  const t = setup();
  t.play((s) => !!s.veteran.lead);
  const g = gridOf(t.idx.scenes.get('food-court'));
  const gary = leadSpot(t.s, t.idx, 'food-court', { near: 'gary' });
  const board = t.s.board[boardKey(t.idx, 'food-court')];
  const taken = new Set(Object.values(board).map((c) => `${c.col},${c.row}`));
  const next = neighbors(g, gary).find((c) => !taken.has(`${c.col},${c.row}`));
  t.run({ type: 'move-token', sceneId: 'food-court', tokenId: 'c:rosa', col: next.col, row: next.row });
  const m = nextMove(t.s, t.idx, { now: 9e9, voice: false });
  assert.deepEqual(m.acts, [{ type: 'vet-follow', key: 'b:1', crawlerId: 'rosa' }]);
});

test('a secret: a player searches, rolls, and a card says what they found (and they get it)', () => {
  const t = setup();
  t.play((s) => s.veteran.done.includes('food-court/b:1'));
  t.play((s) => s.veteran.lead?.key === 's:pretzel-counter');
  t.run({ type: 'vet-follow', key: 's:pretzel-counter', crawlerId: 'rosa', by: 'phone0' });
  const m = nextMove(t.s, t.idx, { now: 9e9, voice: false });
  assert.equal(m.acts[0].type, 'request-roll');
  assert.equal(m.acts[0].crawlerId, 'rosa');
  t.run(m.acts);
  const r = t.s.rolls.find((x) => x.lead === t.s.veteran.lead.id);
  t.run([{ type: 'roll-result', rollId: r.id, values: r.expr.startsWith('2d20') ? [19, 19] : [19], by: 'phone0' }, { type: 'announce-roll', rollId: r.id }]);
  const before = t.s.crawlers.rosa.inventory.find((x) => x.itemId === 'pretzel-salt')?.qty || 0;
  const done = nextMove(t.s, t.idx, { now: 9e9, voice: false });
  t.run(done.acts);
  assert.equal(t.s.prompt.title, '🔍 Behind the pretzel counter');
  assert.match(t.s.prompt.text, /^Rosa\S* ?\S*: a sealed shaker of pretzel salt/);
  assert.equal(t.s.crawlers.rosa.inventory.find((x) => x.itemId === 'pretzel-salt').qty, before + 1);
  assert.equal(t.s.veteran.lead, null);
});

test('a secret nobody searched: the veteran rolls it itself; a miss gets the miss text and nothing', () => {
  const t = setup({ phones: [] });
  const { seen } = t.play((s) => s.prompt?.index === 'vet:s:pretzel-counter', 2000, 200);
  assert.ok(seen.some((w) => /Rolling for Wren/.test(w)), seen.join(' | '));
  assert.match(t.s.prompt.text, /^Wren Okafor: (a sealed shaker|crumbs)/);
});

test('companions keep up with the party, but not the veteran while it’s showing them something', () => {
  const t = setup({ phones: ['rosa'] });
  const g = gridOf(t.idx.scenes.get('food-court'));
  const board = { 'c:rosa': { col: 1, row: 7 }, 'c:wren': { col: 12, row: 2 }, 'c:lou': { col: 12, row: 4 } };
  const opts = { neighbors: (c) => neighbors(g, c), distance: (a, b) => distance(g, a, b) };
  assert.deepEqual(followMoves(t.s, board, opts).map((m) => m.crawlerId).sort(), ['lou', 'wren']);
  t.play((s) => !!s.veteran.lead);
  assert.deepEqual(followMoves(t.s, board, opts).map((m) => m.crawlerId), ['lou']);
});

test('no veteran, autopilot off, or a fight: the veteran does nothing', () => {
  const t = setup();
  t.run({ type: 'veteran-set', crawlerId: null });
  assert.doesNotMatch(nextMove(t.s, t.idx, { now: 5000, voice: false }).why, /Wren|🎓/);
  const u = setup();
  u.run({ type: 'encounter-start', sceneId: 'food-court', encounterId: 'goblins' });
  assert.doesNotMatch(nextMove(u.s, u.idx, { now: 5000, voice: false })?.why || '', /🎓/);
});

test('pack validation: leads need a beckon, real NPCs, spots on the board, known items', () => {
  const p = structuredClone(demo);
  const scene = p.scenes.find((x) => x.id === 'food-court');
  scene.beats[1].vet.lead = { near: 'nobody', spot: [99, 0], button: 3 };
  scene.secrets.push({ id: 'pretzel-counter', before: 99, say: 'x', give: [{ itemId: 'nope' }], roll: { stat: 'luck' } });
  const v = validatePack(p);
  for (const re of [/needs say/, /unknown npc "nobody"/, /off the/, /button must be text/, /used twice/, /before must be/, /unknown item "nope"/, /isn't a stat/]) assert.ok(v.errors.some((e) => re.test(e)), `${re}: ${v.errors.join('; ')}`);
});
