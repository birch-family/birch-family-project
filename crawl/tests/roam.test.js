// Your own spot on the map (src/roam.js): points of interest only the finder learns about, free
// roam that doesn't wait on everyone's Ready, and roles on a chase leg (the players pick, the
// companions fill the rest, every role's roll counts for the party).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexPack, validatePack } from '../src/pack.js';
import { createGame, reduce, boardKey } from '../src/state.js';
import { publicView } from '../src/view.js';
import { nextMove } from '../src/autopilot.js';
import { scoreOf } from '../src/chase.js';
import { gridOf } from '../src/board.js';
import { roomStatus, myStatus, visiblePois, searchable } from '../src/status.js';
import { placeOnStations, stationResults, stationsOf, roamDue, ROAM_LEAVE_MS } from '../src/roam.js';

const base = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));

function makePack(beats) {
  const pack = structuredClone(base);
  const scene = pack.scenes.find((s) => s.id === 'food-court');
  delete scene.grid.exits;
  scene.pois = [
    { id: 'cart', spot: [5, 7], label: 'Pretzel cart', find: 'A spare key taped under the counter.', give: [{ itemId: 'flashlight' }] },
    { id: 'vent', spot: [10, 7], label: 'Air vent', hidden: true, once: false, roll: { skill: 'Perception', stat: 'int', difficulty: 12 }, find: 'Fresh scratches: something big went this way.', miss: 'Just dust.' },
    { id: 'late', spot: [12, 7], label: 'Mop closet', from: 1, find: 'A mop.' },
  ];
  if (beats) scene.beats = beats;
  return pack;
}

function setup(pack, { claims = { rosa: 'p1' }, autopilot = false } = {}) {
  const idx = indexPack(pack);
  const fx = [];
  let s = createGame(pack);
  const run = (acts, now = 1000) => {
    for (const a of [].concat(acts)) {
      const r = reduce(s, idx, a, now);
      assert.equal(r.error, undefined, `${a.type}: ${r.error}`);
      s = r.state;
      fx.push(...r.fx);
    }
  };
  const tryIt = (a, now = 1000) => { const r = reduce(s, idx, a, now); if (!r.error) { s = r.state; fx.push(...r.fx); } return r.error; };
  run([...Object.entries(claims).map(([cid, by]) => ({ type: 'claim', crawlerId: cid, by })), { type: 'tv', mode: 'scene' }, { type: 'set-scene', sceneId: 'food-court' }, ...(autopilot ? [{ type: 'autopilot', on: true }] : [])]);
  const place = (cid, col, row) => run({ type: 'move-token', tokenId: `c:${cid}`, col, row });
  return { idx, fx, run, tryIt, place, get s() { return s; }, key: boardKey(idx, 'food-court') };
}

test('the pack format for points of interest, free roam and roles is checked', () => {
  const pack = makePack();
  pack.scenes.find((s) => s.id === 'food-court').beats.push({ text: 'roam', do: { roam: { gate: [[14, 7]], label: 'the exit' } } });
  assert.deepEqual(validatePack(pack).errors, []);
  const bad = makePack();
  const sc = bad.scenes.find((s) => s.id === 'food-court');
  sc.pois.push({ id: 'cart', spot: [99, 7], give: [{ itemId: 'no-such-thing' }] });
  sc.beats.push({ text: 'roam', do: { roam: { gate: [[99, 1]] } } }, { text: 'leg', auto: { title: 'Leg', text: 'Run', stations: [{ id: 'a', label: 'A', skill: 'Running' }] } });
  const errs = validatePack(bad).errors.join('\n');
  assert.match(errs, /point of interest "cart" appears twice/);
  assert.match(errs, /point of interest "cart": spot \[99,7\] is off the map/);
  assert.match(errs, /unknown item "no-such-thing"/);
  assert.match(errs, /roam gate \[99,1\] is off the map/);
  assert.match(errs, /stations: a leg needs at least two roles/);
});

test('searching a point of interest: only from next to it, and what you find is yours to tell', () => {
  const t = setup(makePack(), { claims: { rosa: 'p1', theo: 'p2' } });
  t.place('rosa', 2, 7);
  assert.equal(t.tryIt({ type: 'poi-search', crawlerId: 'rosa', poiId: 'cart', by: 'p1' }), 'Walk over to it first');
  t.place('rosa', 4, 7);
  assert.equal(t.tryIt({ type: 'poi-search', crawlerId: 'rosa', poiId: 'cart', by: 'p2' }), 'not your crawler');
  t.run({ type: 'poi-search', crawlerId: 'rosa', poiId: 'cart', by: 'p1' });
  // the flashlight is Rosa's; everyone reads that she searched the cart, not what was there
  assert.ok(t.s.crawlers.rosa.inventory.some((x) => x.itemId === 'flashlight'));
  const said = t.s.chat.map((m) => m.text).join('\n');
  assert.match(said, /Rosa.* searches the pretzel cart/);
  assert.doesNotMatch(said, /spare key/);
  const v = publicView(t.s, t.idx, makePack());
  const mine = v.finds.filter((f) => f.crawlerId === 'rosa');
  assert.equal(mine.length, 1);
  assert.equal(mine[0].text, 'A spare key taped under the counter.');
  assert.deepEqual(mine[0].items, ['Heavy flashlight']);
  assert.equal(v.board.pois.find((p) => p.id === 'cart').open, false, 'one search takes it');
  // someone else can't search it again; Rosa tells the party
  t.place('theo', 6, 7);
  assert.equal(t.tryIt({ type: 'poi-search', crawlerId: 'theo', poiId: 'cart', by: 'p2' }), 'Someone already searched it');
  assert.equal(t.tryIt({ type: 'poi-share', searchId: mine[0].id, by: 'p2' }), 'that’s not your find');
  t.run({ type: 'poi-share', searchId: mine[0].id, by: 'p1' });
  assert.match(t.s.chat.at(-1).text, /spare key/);
  assert.equal(t.s.chat.at(-1).tone, 'find');
});

test('a search with a roll: the check decides it, and a point anyone can search is once each', () => {
  const t = setup(makePack(), { claims: { rosa: 'p1', theo: 'p2' } });
  t.place('theo', 9, 7);
  t.run({ type: 'poi-search', crawlerId: 'theo', poiId: 'vent', by: 'p2' });
  const r = t.s.rolls.find((x) => x.crawlerId === 'theo' && x.status === 'waiting');
  assert.ok(r, 'Theo rolls Perception');
  assert.equal(r.difficulty, 12);
  assert.match(r.label, /Perception: Air vent/);
  assert.equal(publicView(t.s, t.idx, makePack()).finds[0].status, 'rolling');
  t.run([{ type: 'roll-result', rollId: r.id, values: [15], by: 'p2' }, { type: 'announce-roll', rollId: r.id, degree: 'success' }]);
  let f = publicView(t.s, t.idx, makePack()).finds.find((x) => x.crawlerId === 'theo');
  assert.equal(f.ok, true);
  assert.match(f.text, /scratches/);
  assert.equal(t.tryIt({ type: 'poi-search', crawlerId: 'theo', poiId: 'vent', by: 'p2' }), 'You already searched it');
  // Rosa can search it too (once: false); she misses
  t.place('rosa', 11, 7);
  t.run({ type: 'poi-search', crawlerId: 'rosa', poiId: 'vent', by: 'p1' });
  const r2 = t.s.rolls.find((x) => x.crawlerId === 'rosa' && x.status === 'waiting');
  assert.match(r2.expr, /^2d20kl1/, 'untrained: the stat at Disadvantage');
  t.run([{ type: 'roll-result', rollId: r2.id, values: [2, 3], by: 'p1' }, { type: 'announce-roll', rollId: r2.id, degree: 'fail', final: true }]);
  f = publicView(t.s, t.idx, makePack()).finds.find((x) => x.crawlerId === 'rosa');
  assert.equal(f.ok, false);
  assert.equal(f.text, 'Just dust.');
});

test('points of interest come and go with the story, and none in a fight', () => {
  const t = setup(makePack(), { claims: { rosa: 'p1' } });
  const ids = () => publicView(t.s, t.idx, makePack()).board.pois.map((p) => p.id);
  assert.deepEqual(ids(), ['cart', 'vent'], 'the mop closet is there from step 2');
  assert.equal(publicView(t.s, t.idx, makePack()).board.pois.find((p) => p.id === 'vent').hidden, true);
  t.run({ type: 'beat', sceneId: 'food-court', index: 1 });
  assert.deepEqual(ids(), ['cart', 'vent', 'late']);
  t.place('rosa', 4, 7);
  t.run({ type: 'encounter-start', sceneId: 'food-court', encounterId: base.scenes.find((x) => x.id === 'food-court').encounters[0].id });
  assert.equal(t.tryIt({ type: 'poi-search', crawlerId: 'rosa', poiId: 'cart', by: 'p1' }), 'Not now');
});

test('free roam: phones move without asking, "Let’s move on" gives the others time, and it ends the step', () => {
  const t = setup(makePack(), { claims: { rosa: 'p1', theo: 'p2' } });
  t.place('rosa', 2, 7);
  // out of free roam (and out of a fight) a phone's move is a request the GM accepts
  t.run({ type: 'move-token', tokenId: 'c:rosa', col: 3, row: 7, by: 'p1' });
  assert.ok(t.s.proposals.rosa);
  t.run({ type: 'roam', sceneId: 'food-court', index: 2, gate: [[14, 7]], label: 'the exit' }, 2000);
  assert.deepEqual(t.s.proposals, {}, 'starting free roam clears the requests');
  t.run({ type: 'move-token', tokenId: 'c:rosa', col: 6, row: 7, by: 'p1' }, 2100);
  assert.deepEqual(t.s.board[t.key]['c:rosa'], { col: 6, row: 7 });
  const v = publicView(t.s, t.idx, makePack());
  assert.equal(v.roam.label, 'the exit');
  assert.equal(v.roam.gate.length, 1);
  t.run({ type: 'roam-leave', crawlerId: 'rosa', by: 'p1' }, 3000);
  assert.equal(t.s.roam.leaveAt, 3000 + ROAM_LEAVE_MS, 'the others get time to finish up');
  t.run({ type: 'roam-leave', crawlerId: 'theo', by: 'p2' }, 4000);
  assert.equal(t.s.roam.leaveAt, 4000, 'everyone agrees: now');
  t.run({ type: 'roam-end' }, 4100);
  assert.equal(t.s.roam, null);
  assert.ok(t.s.beats['food-court'].includes(2), 'the roam step is done');
});

test('free roam ends when everyone reaches the gate', () => {
  const pack = makePack();
  const t = setup(pack, { claims: { rosa: 'p1', theo: 'p2' } });
  t.run({ type: 'roam', sceneId: 'food-court', index: 0, gate: [[14, 7]] }, 1000);
  const g = gridOf(t.idx.scenes.get('food-court'));
  t.place('rosa', 13, 7);
  t.place('theo', 2, 7);
  assert.equal(roamDue(t.s, g, t.s.board[t.key], ['rosa', 'theo'], 5000).end, null);
  t.place('theo', 14, 6);
  assert.deepEqual(roamDue(t.s, g, t.s.board[t.key], ['rosa', 'theo'], 5000), { end: 'gate', at: 5000 });
  assert.equal(roamDue(t.s, g, t.s.board[t.key], [], 5000).end, 'nobody');
});

test('autopilot opens free roam, waits on nobody’s Ready, and moves on at the gate', () => {
  const pack = makePack([
    { text: 'Look around', do: { roam: { gate: [[14, 7]], label: 'the exit' } }, auto: { title: 'Free roam', text: 'Split up and look around.' } },
    { text: 'Next', auto: { title: 'Next', text: 'On we go.' } },
  ]);
  const t = setup(pack, { claims: { rosa: 'p1' }, autopilot: true });
  let now = 2000;
  const go = () => { const m = nextMove(t.s, t.idx, { now, voice: false }); if (m?.acts) { now = Math.max(now, m.at ?? now); t.run(m.acts, now); } return m; };
  for (let i = 0; i < 6 && !t.s.roam; i += 1) go();
  assert.ok(t.s.roam, 'free roam is open');
  assert.equal(t.s.roam.text, 'Split up and look around.');
  assert.equal(t.s.prompt, null, 'no card to tap Ready on');
  const m = nextMove(t.s, t.idx, { now: now + 60000, voice: false });
  assert.equal(m.at, null, 'it waits');
  assert.match(m.why, /Free roam/);
  t.place('rosa', 13, 7);
  for (let i = 0; i < 4 && t.s.roam; i += 1) { now += 1000; go(); }
  assert.equal(t.s.roam, null);
  assert.ok(t.s.beats['food-court'].includes(0));
});

test('with nobody on a phone, a roam step is skipped', () => {
  const pack = makePack([{ text: 'Look around', do: { roam: {} } }, { text: 'Next', auto: { title: 'Next', text: 'On.' } }]);
  const t = setup(pack, { claims: {}, autopilot: true });
  const m = nextMove(t.s, t.idx, { now: 5000, voice: false });
  assert.match(m.why, /nobody on a phone/);
});

const STATIONS = [
  { id: 'brace', label: '🛡️ Brace the door', skill: 'Climbing', stat: 'str', difficulty: 12, fail: { ground: -1, damage: { expr: '1d4', label: 'Crushed' } }, empty: { ground: -1, text: 'the junk piles up' } },
  { id: 'clear', label: '🧹 Clear the way', skill: 'Tinkering', stat: 'int', difficulty: 12, success: { ground: 1, text: 'the way is clear' } },
  { id: 'rear', label: '👀 Watch the rear', skill: 'Perception', stat: 'int', difficulty: 12, empty: { ground: -1, damage: { expr: '1d6', label: 'Bitten' } } },
];
const defsOf = (pack) => { const idx = indexPack(pack); return (cid) => idx.crawlers.get(cid); };

test('roles: the players pick first, then the companions fill the empty roles, best at it first', () => {
  const st = stationsOf({ stations: STATIONS });
  const defs = defsOf(base);
  // Rosa picked the door; Theo (Tinkering 3) clears the way, the next best takes the rear,
  // and the one left over joins the role it's best at
  const add = placeOnStations(st, { rosa: 'brace' }, defs, { fill: ['theo', 'lou', 'wren'] });
  assert.equal(add.theo, 'clear');
  assert.ok(['rear', 'brace', 'clear'].includes(add.lou) && ['rear', 'brace', 'clear'].includes(add.wren));
  assert.ok(Object.values(add).includes('rear'), 'no role left empty');
  assert.equal(Object.keys(add).length, 3, 'every companion has a job');
  // a player who never picked gets their best empty role
  const late = placeOnStations(st, { theo: 'clear' }, defs, { must: ['rosa'] });
  assert.equal(late.rosa, 'brace', 'Rosa climbs');
});

test('how each role went counts for everyone, and a role nobody took costs', () => {
  const st = stationsOf({ stations: STATIONS });
  const results = [
    { crawlerId: 'rosa', total: 9, degree: 'fail', success: false },
    { crawlerId: 'theo', total: 16, degree: 'success', success: true },
  ];
  const r = stationResults(st, { rosa: 'brace', theo: 'clear' }, results, ['rosa', 'theo']);
  assert.deepEqual(r.outcome, { brace: { result: 'fail', by: 'rosa' }, clear: { result: 'success', by: 'theo' }, rear: { result: 'empty', by: null } });
  assert.equal(r.adjust, -1, 'brace −1, clear +1, rear −1');
  assert.deepEqual(r.damage.map((d) => [d.label, d.to]), [['Crushed', ['rosa']], ['Bitten', ['rosa', 'theo']]]);
  assert.match(r.lines.join('\n'), /Watch the rear: Nobody/);
});

test('autopilot runs a leg with roles: it waits for the player’s pick, the companions fill in, everyone rolls their role', () => {
  const pack = makePack([
    { text: 'Leg 1', auto: { title: 'Leg 1', text: 'The cart is coming apart!', stations: STATIONS, score: { ground: [0] }, showScore: true } },
    { text: 'After', auto: { title: 'After', text: 'Phew.' } },
  ]);
  const t = setup(pack, { claims: { rosa: 'p1' }, autopilot: true });
  let now = 2000;
  const go = () => { const m = nextMove(t.s, t.idx, { now, voice: false, rng: () => 10 }); if (m?.acts) { now = Math.max(now, m.at ?? now) + 1; t.run(m.acts, now); } return m; };
  go();
  assert.ok(t.s.prompt.stations, 'the card offers the roles');
  let v = publicView(t.s, t.idx, pack);
  assert.equal(v.prompt.picking, true);
  assert.deepEqual(v.prompt.stations.map((x) => x.check), ['Climbing', 'Tinkering', 'Perception']);
  const m = nextMove(t.s, t.idx, { now: now + 1000, voice: false });
  assert.match(m.why, /Waiting for Rosa.* to pick a role/);
  assert.deepEqual(m.waitingOn, ['rosa']);
  t.run({ type: 'station-pick', crawlerId: 'rosa', stationId: 'brace', by: 'p1' }, now);
  go();
  assert.equal(t.s.prompt.rolled, true);
  assert.equal(t.s.prompt.picks.rosa, 'brace', 'Rosa’s pick stands');
  assert.equal(Object.keys(t.s.prompt.picks).length, 4, 'the three companions took the rest');
  assert.ok(Object.values(t.s.prompt.picks).includes('rear') && Object.values(t.s.prompt.picks).includes('clear'));
  assert.equal(t.tryIt({ type: 'station-pick', crawlerId: 'rosa', stationId: 'rear', by: 'p1' }), 'too late: the rolls are under way');
  const asked = t.s.rolls.filter((r) => r.status === 'waiting');
  assert.equal(asked.length, 4, 'everyone rolls their own role');
  assert.match(asked.find((r) => r.crawlerId === 'rosa').label, /Brace the door: Climbing/);
  // Rosa rolls high; the companions roll 10s; everything settles
  const rr = asked.find((r) => r.crawlerId === 'rosa');
  t.run({ type: 'roll-result', rollId: rr.id, values: [18], by: 'p1' }, now);
  for (let i = 0; i < 40 && !t.s.prompt?.after; i += 1) go();
  assert.ok(t.s.prompt.after, 'how it went is on the card');
  v = publicView(t.s, t.idx, pack);
  assert.equal(v.prompt.stations.find((x) => x.id === 'brace').result, 'success');
  assert.match(v.prompt.text, /Brace the door: Rosa/);
  assert.match(v.prompt.text, /Ground/);
  // the roles' Ground counts in the chase score
  const sc = scoreOf(t.s, 'food-court', { ground: [0] });
  const adj = t.s.prompt.adjust;
  assert.equal(typeof adj, 'number');
  const rosaDeg = t.s.prompt.results.find((x) => x.crawlerId === 'rosa').degree;
  assert.equal(sc.by.rosa, { crit: 2, amazing: 2, success: 1, near: 0, fail: -1, major: -2 }[rosaDeg] + adj);
});

test('what each phone is told: search what you are next to, hidden spots show up close, free roam, pick a role', () => {
  const pack = makePack();
  const t = setup(pack, { claims: { rosa: 'p1', theo: 'p2' } });
  t.place('rosa', 4, 7);
  t.place('theo', 1, 1);
  let v = publicView(t.s, t.idx, pack);
  const me = (cid) => v.crawlers.find((c) => c.id === cid);
  assert.deepEqual(searchable(v, me('rosa')).map((p) => p.id), ['cart']);
  assert.deepEqual(searchable(v, me('theo')), []);
  assert.match(myStatus(v, me('rosa')).text, /You can search the pretzel cart/);
  assert.equal(myStatus(v, me('rosa')).tab, 'map');
  // the hidden vent: Rosa is 6 away, so she can't see it; at 2 away she can
  assert.ok(!visiblePois(v, me('rosa')).some((p) => p.id === 'vent'));
  t.place('rosa', 8, 7);
  v = publicView(t.s, t.idx, pack);
  assert.ok(visiblePois(v, me('rosa')).some((p) => p.id === 'vent'));
  assert.ok(!visiblePois(v, me('theo')).some((p) => p.id === 'vent'), 'Theo is across the room');
  // free roam: everyone is told where to meet, and who's ready
  t.run([{ type: 'roam', sceneId: 'food-court', gate: [[14, 7]], label: 'the exit' }, { type: 'roam-leave', crawlerId: 'theo', by: 'p2' }], 2000);
  v = publicView(t.s, t.idx, pack);
  assert.match(roomStatus(v).text, /meet at the exit · Theo.* is ready to move on/);
  assert.match(myStatus(v, me('theo')).text, /Free roam/);
  // a leg with roles: the one who hasn't picked is told to
  t.run([{ type: 'roam-end' }, { type: 'prompt', title: 'Leg', text: 'Go!', stations: STATIONS }], 3000);
  t.run({ type: 'station-pick', crawlerId: 'rosa', stationId: 'brace', by: 'p1' }, 3100);
  v = publicView(t.s, t.idx, pack);
  assert.match(roomStatus(v).text, /Pick your role/);
  assert.match(myStatus(v, me('rosa')).text, /You’re on .*Brace the door/);
  assert.equal(myStatus(v, me('theo')).hot, true);
  assert.match(myStatus(v, me('theo')).text, /Pick your role/);
});
