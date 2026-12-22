// Floor Three and what came with it: skills in prompts, choosing who to be, jobs, duels, and leaving together.
import test from 'node:test';
import assert from 'node:assert/strict';

import { DAY_MS, FLOORS, FLOOR_DAYS, LAST_FLOOR, WORLD_ROOMS, bossesBeaten, floorClosesAt, floorOf, getRoom, lastDay, openFloor, skyAt, tollDue } from '../src/world/map.js';
import { WORLD_BASE_ITEMS, applyWorldTimeTick, buildWorldAiRequest, buildWorldCatalog, createWorld, migrateWorld, reduceWorld, sheetCrawlerFromWorld } from '../src/world/state.js';
import { MUSTER_MS, musterFor } from '../src/world/descent.js';
import { CLASSES, RACES, REGISTRY_ROOM, becomingOf, hasBecome, offersFor, pointsLeft } from '../src/world/becoming.js';
import { JOBS, TALK_AGAIN_MS, jobState } from '../src/world/jobs.js';
import { ASK_MS, STALE_MS, TURN_MS, duelOf, dueling } from '../src/world/duel.js';
import { skillInText, skillReady } from '../src/world/skill-use.js';
import { skillBonus } from '../src/world/ranks.js';
import { savedPoints } from '../src/world/levels.js';
import { shopStock } from '../src/world/shop.js';
import { STAT_KEYS } from '../src/pack.js';

const T0 = Date.UTC(2026, 9, 1); const MIN = 60_000;
const catalog = buildWorldCatalog();
const act = (w, a, now = T0, rng = (sides) => Math.min(sides, 11)) => reduceWorld(w, { playerId: 'p', ...a, type: `world/${a.type}` }, { catalog, now, rng });
const good = (w, a, now, rng) => { const r = act(w, a, now, rng); assert.ok(r.ok, `${a.type} ${a.do || ''}: ${r.error}`); return r.world; };
const no = (w, a, why, now, rng) => { const r = act(w, a, now, rng); assert.equal(r.ok, false, `${a.type} ${a.do || ''} should have been refused`); if (why) assert.match(r.error, why); return r; };
const SKILLS = [['Engineering', 1, 'int'], ['Tactics', 1, 'int'], ['Good First Impression', 1, 'cha'], ['Persuasion', 1, 'cha'], ['Detect Lies', 3, 'cha'], ['Investigation', 3, 'int'], ['Perception', 3, 'int'], ['Performance', 2, 'cha'], ['Firearms', 4, 'dex', 'Attack']]
  .map(([name, rank, stat, type = 'Unopposed']) => ({ name, rank, stat, type }));
function start({ at = 'staircase', ids = ['p'], now = T0, ...more } = {}) {
  let w = createWorld({ now });
  for (const id of ids) w = reduceWorld(w, { type: 'world/register', playerId: id, name: `Crawler ${id}`, stats: {} }, { catalog, now }).world;
  for (const id of ids) Object.assign(w.crawlers[id], { roomId: at, discovered: ['staircase', 'hallway', at], hudUnlocked: true, skills: structuredClone(SKILLS), lastSeen: now }, structuredClone(more));
  return w;
}
const empty = (w, id) => { for (const m of w.rooms[id].mobs) { m.down = true; m.respawnAt = T0 + 90 * DAY_MS; } return w; };
const texts = (w, id = 'p') => w.crawlers[id].feed.map((f) => f.text).join('\n');

// ------------------------------------------------------------------ skills in prompts
const NAMES = (t, owned) => skillInText(t, SKILLS, { owned })?.skill.name || null;
test('a prompt that uses a skill is heard, named or not', () => {
  for (const [said, want] of [
    ['investigate the room for more loot', 'Investigation'], ['I use my perception to look for traps', 'Perception'],
    ['try engineering again to wire the relay to my carBINE', 'Engineering'], ['I rig up a tripwire from the hose', 'Engineering'],
    ['use tactics to plan our attack', 'Tactics'], ['I flank them while they’re busy', 'Tactics'],
    ['I search the desk drawers', 'Investigation'], ['I listen at the door', 'Perception'], ['can I search the bins?', 'Investigation'],
    ['I convince the goblins to unionize', 'Persuasion'], ['is he lying to me?', 'Detect Lies'], ['is the notary telling the truth', 'Detect Lies'], ['I sing him a lullaby', 'Performance'],
  ]) assert.equal(NAMES(said), want, said);
});
test('talking about a skill, owning a thing named after one, or quoting one doesn’t use it', () => {
  for (const said of ['are you saying engineering is useless', 'why did my perception roll fail?', 'what does tactics do?', 'hello there', 'I punch the baboon', 'are you lying to me?', 'I say “let’s investigate” and leave'])
    assert.equal(NAMES(said), null, said);
  assert.equal(NAMES('I hold up the Googly-Eyed Miracle of Engineering', ['Googly-Eyed Miracle of Engineering']), null);
  assert.equal(skillInText('I investigate', [{ name: 'Tactics', rank: 1 }]), null, 'only skills they have');
});

const asked = (w, text, now = T0) => { const nw = good(w, { type: 'prompt', text }, now); return { w: nw, q: nw.aiQueue.at(-1) }; };
const ruled = (w, q, ruling, now = T0 + 1000) => good(w, { type: 'ai-apply', queueId: q.id, ruling }, now);
test('the GM only told a story: using a skill still gets a roll, with its bonus, and starts its rest', () => {
  const { w, q } = asked(start(), 'I investigate the room for more loot');
  assert.equal(q.skill, 'Investigation');
  const req = JSON.stringify(buildWorldAiRequest(w, q, catalog, { now: T0 }));
  assert.match(req, /skillInUse/);
  const after = ruled(w, q, { decision: 'resolve', allowed: true, narration: 'You find a key taped under the desk.' }); const c = after.crawlers.p;
  assert.equal(c.pendingRoll?.kind, 'ai');
  const mod = sheetCrawlerFromWorld(w, 'p', catalog).stats.find((s) => s.key === 'int').mod;
  assert.match(JSON.stringify(c.pendingRoll), new RegExp(`1d20\\+${mod + skillBonus(3)}`));
  assert.ok(skillReady(c, SKILLS[5], T0 + 1000).waitMs > 0, 'it’s resting');
  assert.ok(!texts(after).includes('taped under the desk'), 'what they’d find isn’t given away before the roll');
  assert.match(JSON.stringify(c.feed), /Investigation Rank 3: \+/);
});
test('the player’s own word for it beats the GM’s, and a GM that spells it differently still counts', () => {
  const a = asked(start(), 'I use tactics to find a better spot');
  const r1 = ruled(a.w, a.q, { decision: 'ask-roll', allowed: true, narration: 'Hm.', roll: { stat: 'dex', skill: 'Perception', difficulty: 12, label: 'Spot it' } });
  assert.ok(skillReady(r1.crawlers.p, SKILLS[1], T0 + 1000).waitMs > 0); assert.equal(skillReady(r1.crawlers.p, SKILLS[6], T0 + 1000).waitMs, 0);
  const b = asked(start(), 'I stare very hard at the wallpaper');
  const r2 = ruled(b.w, b.q, { decision: 'ask-roll', allowed: true, narration: 'Hm.', roll: { stat: 'int', skill: 'perception (rank 3)', difficulty: 12, label: 'Stare' } });
  assert.ok(skillReady(r2.crawlers.p, SKILLS[6], T0 + 1000).waitMs > 0);
});
test('a resting skill gives no bonus, doesn’t start its rest over, and says so', () => {
  const w0 = start(); const first = asked(w0, 'I investigate the room');
  let w = ruled(first.w, first.q, { decision: 'resolve', allowed: true, narration: 'Dust.' });
  w = good(w, { type: 'roll-resolve' }, T0 + 2000);
  for (const q of w.aiQueue.filter((x) => x.status === 'pending')) w = ruled(w, q, { decision: 'resolve', allowed: true, narration: 'Dust again.' }, T0 + 3000);
  const until = { ...w.crawlers.p.skillCooldowns };
  const t = T0 + 90_000; const again = asked(w, 'I investigate the room again', t);
  w = ruled(again.w, again.q, { decision: 'ask-roll', allowed: true, narration: 'Fine.', roll: { stat: 'int', skill: 'Investigation', difficulty: 10, label: 'Again' } }, t + 1000);
  assert.deepEqual(w.crawlers.p.skillCooldowns, until);
  assert.match(JSON.stringify(w.crawlers.p.feed), /Investigation is resting/);
});
test('a plain prompt is still just a prompt', () => {
  const { w, q } = asked(start(), 'I wave at the baboon'); assert.equal(q.skill, undefined);
  const c = ruled(w, q, { decision: 'resolve', allowed: true, narration: 'It waves back.' }).crawlers.p;
  assert.ok(!c.pendingRoll); assert.deepEqual(c.skillCooldowns || {}, {});
});

// ------------------------------------------------------------------ leaving together
test('when everybody is at the stairs the floor closes a minute later, and all go down unhurt', () => {
  let w = start({ at: 'fire-stairs', ids: ['p', 'q'], gold: 80 }); w.crawlers.q.roomId = 'hallway';
  w = good(w, { type: 'heartbeat' }); assert.ok(!w.muster); assert.deepEqual(musterFor(w).missing.map((c) => c.id), ['q']);
  w.crawlers.q.roomId = 'trapdoor-stairs';
  w = good(w, { type: 'heartbeat' }); assert.equal(w.muster.at, T0 + MUSTER_MS);
  assert.equal(applyWorldTimeTick(w, T0 + MUSTER_MS - 1), false);
  assert.equal(applyWorldTimeTick(w, T0 + MUSTER_MS), true); applyWorldTimeTick(w, T0 + MUSTER_MS + 1);
  for (const c of [w.crawlers.p, w.crawlers.q]) { assert.equal(floorOf(c.roomId), 2); assert.equal(c.hp, c.maxHp); assert.equal(c.gold, 80); assert.ok(!c.descents.some((d) => d.fell)); }
  assert.equal(openFloor(w, T0 + MUSTER_MS + 1), 2);
  assert.equal(floorClosesAt(w, 2), T0 + MUSTER_MS + FLOOR_DAYS * DAY_MS, 'Floor Two gets its full time');
});
test('stepping away stops the countdown, and the host can stop waiting for somebody', () => {
  let w = start({ at: 'fire-stairs', ids: ['p', 'q'] });
  w = good(w, { type: 'heartbeat' }); assert.ok(w.muster);
  const back = getRoom('fire-stairs').exits[0]; empty(w, back); w.crawlers.p.discovered.push(back);
  const away = good(w, { type: 'move', roomId: back }); assert.ok(!away.muster);
  w.crawlers.q.roomId = 'hallway'; w.crawlers.q.lastSeen = T0 - DAY_MS; w = good(w, { type: 'heartbeat' }); assert.ok(!w.muster);
  w = good(w, { type: 'excuse', playerId: 'q', on: true }); assert.ok(w.muster, 'nobody left to wait for');
  applyWorldTimeTick(w, T0 + MUSTER_MS); applyWorldTimeTick(w, T0 + MUSTER_MS + 1);
  assert.equal(floorOf(w.crawlers.q.roomId), 2, 'and they aren’t stranded'); assert.ok(!w.crawlers.q.descents.some((d) => d.fell), 'or hurt by it');
});
test('it works on every floor but the last', () => {
  for (let f = 1; f <= LAST_FLOOR; f += 1) {
    const at = WORLD_ROOMS.find((r) => r.floor === f && r.stairs).id; let w = start({ at }); for (let k = 1; k < f; k += 1) w[{ 1: 'collapseAt', 2: 'floorTwoClosesAt' }[k]] = T0 - 1;
    w = good(w, { type: 'heartbeat' }); assert.equal(!!w.muster, f < LAST_FLOOR, `Floor ${f}`);
  }
});
test('stairwells ask for bosses from their own floor', () => {
  for (let f = 1; f <= LAST_FLOOR; f += 1) {
    const paid = WORLD_ROOMS.filter((r) => r.floor === f && r.toll); if (f > 1) assert.ok(paid.length, `Floor ${f} has a toll`);
    for (const r of paid) {
      const ids = WORLD_ROOMS.filter((x) => x.floor === f).flatMap((x) => x.mobs).filter((m) => m.boss).map((m) => m.id); const others = WORLD_ROOMS.filter((x) => x.floor !== f).flatMap((x) => x.mobs).filter((m) => m.boss).map((m) => m.id);
      assert.equal(tollDue({ bossLog: others }, r.id), r.toll); assert.equal(tollDue({ bossLog: ids.slice(0, r.toll) }, r.id), 0); assert.equal(bossesBeaten({ bossLog: others }, f), 0);
    }
  }
});
test('day turns to night and back; the last day is the last day', () => {
  const a = skyAt(T0); const b = skyAt(a.changesAt); assert.notEqual(a.night, b.night); assert.ok(a.changesAt > T0);
  const w = start(); assert.equal(lastDay(w, 1, T0), false); assert.equal(lastDay(w, 1, w.collapseAt - 1000), true); assert.equal(lastDay(w, 1, w.collapseAt + 1), false);
});

// ------------------------------------------------------------------ who to be
const upstairs = (more = {}) => { const w = start({ at: REGISTRY_ROOM, level: 5, xp: 5000, ...more }); w.collapseAt = T0 - 2; w.floorTwoClosesAt = T0 - 1; return w; };
test('nobody chooses before the Registry, and everybody has a choice there', () => {
  no(start({ at: 'tutorial-guild' }), { type: 'become', raceId: 'as-you-are', classId: 'understudy' }, /Floor Three/);
  no(start({ at: 'tutorial-guild' }), { type: 'spend-point', stat: 'str' }, /Floor Three/);
  const o = offersFor(upstairs().crawlers.p); assert.ok(o.races.length >= 5 && o.classes.length >= 4);
  assert.ok(o.races.some((r) => r.id === 'as-you-are')); assert.ok([...o.races, ...o.classes].every((x) => x.name && x.tag && x.perks.length && x.why));
  no(upstairs(), { type: 'become', raceId: 'not-quite-dead', classId: 'understudy' }, /on offer/);
});
test('what’s on offer follows the story', () => {
  const at = (more) => { const o = offersFor(upstairs(more).crawlers.p); return [...o.races, ...o.classes].map((x) => x.id); };
  assert.ok(at({ rescues: 4 }).includes('not-quite-dead')); assert.ok(at({ deeds: { gadget: 9 } }).includes('backyard-engineer'));
  assert.ok(at({ bossLog: ['a', 'b', 'c', 'd', 'e'] }).includes('regicide'));
  const goat = offersFor(upstairs({ race: 'Goat (Boer) — animal crawler' }).crawlers.p).races.map((r) => r.name); assert.ok(goat.includes('Goat, But More So') && goat.includes('Goat-folk'), goat.join());
});
test('every race and class can be chosen, and leaves a crawler who works', () => {
  const everything = { partyId: 'x', rescues: 5, tinkered: true, race: 'Goat', bossLog: ['a', 'b', 'c', 'd', 'e'], deeds: {} };
  const ok = new Set();
  for (const [list, kind] of [[RACES, 'races'], [CLASSES, 'classes']]) for (const x of list) {
    const w = upstairs(everything); const me = w.crawlers.p; const o = offersFor(me, { races: 99, classes: 99 });
    if (!o[kind].some((y) => y.id === x.id)) continue;
    // Straight onto the record, as only the best few are ever offered at once.
    const before = sheetCrawlerFromWorld(w, 'p', catalog); me.raceId = kind === 'races' ? x.id : 'as-you-are'; me.classId = kind === 'classes' ? x.id : 'understudy'; me.wasRace = me.race;
    const s = sheetCrawlerFromWorld(w, 'p', catalog); ok.add(x.id);
    assert.ok(s.maxHp >= 10 && s.stats.every((k) => Number.isFinite(k.mod) && k.enhanced >= 1), x.id); assert.ok(s.attacks.length >= before.attacks.length); assert.ok(pointsLeft(me) >= savedPoints(me));
    good(w, { type: 'spend-point', stat: 'con', n: 2 });
  }
  assert.equal(ok.size, RACES.length + CLASSES.length, 'all of them were tried');
});
test('choosing: once, for good, healed up, and the points can then be spent in a safe room', () => {
  let w = upstairs({ hp: 3 }); const o = offersFor(w.crawlers.p); const pick = { type: 'become', raceId: 'as-you-are', classId: o.classes[0].id };
  const saved = savedPoints(w.crawlers.p); w = good(w, pick); const c = w.crawlers.p;
  assert.ok(hasBecome(c)); assert.equal(c.hp, c.maxHp); assert.equal(pointsLeft(c), saved + 6); no(w, pick, /already/);
  const hp = c.maxHp; w = good(w, { type: 'spend-point', stat: 'con', n: 4 }); assert.ok(w.crawlers.p.maxHp >= hp + 8);
  assert.equal(pointsLeft(w.crawlers.p), saved + 2); no(w, { type: 'spend-point', stat: 'str', n: 30 }, /only have/); no(w, { type: 'spend-point', stat: 'luck' }, /five stats/);
  w.crawlers.p.roomId = WORLD_ROOMS.find((r) => r.floor === 3 && !r.saferoom && !r.mobs.length).id; no(w, { type: 'spend-point', stat: 'str' }, /safe room/);
});
test('points make the numbers they say they make', () => {
  let w = upstairs(); w = good(w, { type: 'become', raceId: 'as-you-are', classId: 'understudy' });
  w.crawlers.p.level = 20; const s = () => sheetCrawlerFromWorld(w, 'p', catalog); const at = (k) => s().stats.find((x) => x.key === k).mod; const was = { str: at('str'), evade: s().evade };
  w = good(w, { type: 'spend-point', stat: 'str', n: 10 }); assert.ok(at('str') > was.str); w = good(w, { type: 'spend-point', stat: 'dex', n: 10 }); assert.ok(s().evade > was.evade);
  assert.equal(STAT_KEYS.reduce((n, k) => n + (w.crawlers.p.spent[k] || 0), 0), 20);
});

// ------------------------------------------------------------------ jobs
const itemIds = new Set(WORLD_BASE_ITEMS.map((i) => i.id));
test('every job is real: its people, its places, its monsters and its things', () => {
  assert.equal(new Set(JOBS.map((j) => j.id)).size, JOBS.length);
  for (const j of JOBS) {
    const at = getRoom(j.room); assert.ok(at, j.id); assert.ok(at.npcs.some((n) => n.includes(j.who.replace(/^The /, ''))), `${j.who} is at ${j.room}`); assert.ok(j.ways.length >= 2);
    const floor = FLOORS[at.floor]; const living = [...floor.rooms.flatMap((r) => r.mobs), ...Object.values(floor.wanderers).flat(), ...(floor.night || [])].map((m) => m.id);
    for (const w of j.ways) {
      const tag = `${j.id}/${w.id}`; assert.ok(w.done && w.mark && (w.reward.gold || w.reward.xp || w.reward.box || w.reward.favor), tag);
      if (w.kind === 'fell') assert.ok(w.mobs.every((m) => living.some((id) => id === m || id.startsWith(`${m}-`))), tag);
      if (w.at) assert.equal(floorOf(w.at), at.floor, tag);
      if (w.kind === 'search') assert.ok(getRoom(w.at).pois.some((p) => p.id === w.poi), tag);
      if (w.kind === 'bring') assert.ok(itemIds.has(w.item), tag);
    }
  }
});
test('every way of doing every job can be done, pays what it says, and pays once', () => {
  for (const j of JOBS) for (const way of j.ways) {
    const tag = `${j.id}/${way.id}`; let w = start({ at: j.room, hp: 500, maxHp: 500 }); empty(w, j.room); if (floorOf(j.room) === 3) { w.collapseAt = T0 - 2; w.floorTwoClosesAt = T0 - 1; }
    no(w, { type: 'job', jobId: j.id, do: 'report' }, /haven’t taken/); w = good(w, { type: 'job', jobId: j.id, do: 'take' });
    let me = w.crawlers.p; const gold = me.gold; const boxes = (me.loot || []).length;
    if (way.kind === 'talk') {
      no(w, { type: 'job', jobId: j.id, do: 'report' }, /isn’t done/); me.roomId = way.at;
      w = good(w, { type: 'job', jobId: j.id, do: 'talk', way: way.id }, T0, () => 1); assert.match(texts(w), /try again/); no(w, { type: 'job', jobId: j.id, do: 'talk', way: way.id }, /Try again/);
      w = good(w, { type: 'job', jobId: j.id, do: 'talk', way: way.id }, T0 + TALK_AGAIN_MS + 1, (s) => s); assert.ok(w.rooms[way.at].mobs.every((m) => m.down), `${tag}: they stood down`);
    } else if (way.kind === 'search') me.searchedPois = [...(me.searchedPois || []), way.poi];
    else if (way.kind === 'bring') { me.inventory = me.inventory.filter((x) => x.itemId !== way.item); no(w, { type: 'job', jobId: j.id, do: 'bring', way: way.id }, /haven’t got enough/); me.inventory.push({ itemId: way.item, qty: way.qty }); }
    else {
      const arena = WORLD_ROOMS.find((r) => r.floor === floorOf(j.room) && !r.saferoom && !r.stairs && r.mobs.length).id;
      for (let k = 0; k < way.n; k += 1) { // a fight with exactly that monster, wherever it's found
        me = w.crawlers.p; me.roomId = arena; me.attacks = [{ name: 'Big Hit', rank: 3, statMod: 60, damage: '1d4+4000' }]; me.combatActions = 2; me.xp = 0;
        w.rooms[arena].mobs = [{ id: `x${k}`, sort: way.mobs[0], leavesAt: T0 + DAY_MS, name: 'It', hp: 5, maxHp: 5, evade: 5, attack: '1d20', damage: '1d4', xp: 5, down: false, attacks: [] }];
        w = good(w, { type: 'attack', mobId: `x${k}`, attackIndex: 0 }); assert.ok(w.rooms[arena].mobs[0].down, tag);
      }
    }
    me = w.crawlers.p; me.roomId = j.room; const had = me.gold; const t = T0 + 20 * MIN;
    if (way.kind !== 'bring') assert.equal(jobState(me, j).state, 'ready', tag);
    w = good(w, { type: 'job', jobId: j.id, do: way.kind === 'bring' ? 'bring' : 'report', way: way.id }, t); me = w.crawlers.p;
    assert.equal(me.gold - had, way.reward.gold || 0, tag); if (way.reward.box) assert.ok(me.loot.length > boxes, tag); assert.ok(gold <= me.gold);
    assert.ok(w.rooms[j.room].storyNotes.includes(way.mark), `${tag} left its mark`); assert.equal(jobState(me, j).way.id, way.id);
    no(w, { type: 'job', jobId: j.id, do: 'report' }, /already done/, t); no(w, { type: 'job', jobId: j.id, do: 'take' }, /already/, t);
  }
});
test('talking a boss down counts as beating it', () => {
  const hit = JOBS.flatMap((j) => j.ways.filter((x) => x.kind === 'talk' && getRoom(x.at).mobs.some((m) => m.boss)).map((x) => [j, x]))[0]; assert.ok(hit, 'at least one boss will listen');
  const [j, way] = hit; let w = good(start({ at: j.room }), { type: 'job', jobId: j.id, do: 'take' }); w.crawlers.p.roomId = way.at;
  w = good(w, { type: 'job', jobId: j.id, do: 'talk', way: way.id }, T0, (s) => s); assert.ok(getRoom(way.at).mobs.filter((m) => m.boss).every((m) => w.crawlers.p.bossLog.includes(m.id)));
});

// ------------------------------------------------------------------ duels
const pair = (more) => empty(start({ at: 'staircase', ids: ['p', 'q'], gold: 100, ...more }), 'staircase');
const total = (w) => w.crawlers.p.gold + w.crawlers.q.gold + Object.values(w.duels || {}).reduce((n, d) => n + (d.on ? d.stake * 2 : 0), 0);
const fight = (stake = 50) => good(good(pair(), { type: 'duel', do: 'ask', targetId: 'q', stake }), { type: 'duel', do: 'accept', playerId: 'q' });
test('a duel needs a yes, and what each can cover', () => {
  let w = good(pair(), { type: 'duel', do: 'ask', targetId: 'q', stake: 50 }); assert.equal(dueling(w, 'p'), null); assert.equal(total(w), 200);
  no(w, { type: 'duel', do: 'accept' }, /up to/); no(w, { type: 'duel', do: 'attack' }, /hasn’t started/);
  w = good(w, { type: 'duel', do: 'decline', playerId: 'q' }); assert.equal(duelOf(w, 'p'), null);
  no(pair({ gold: 20 }), { type: 'duel', do: 'ask', targetId: 'q', stake: 50 }, /haven’t got/); no(pair(), { type: 'duel', do: 'ask', targetId: 'p' }, /somebody else/);
  const far = pair(); far.crawlers.q.roomId = 'hallway'; no(far, { type: 'duel', do: 'ask', targetId: 'q' }, /isn’t here/);
  const gone = pair(); gone.crawlers.q.lastSeen = T0 - DAY_MS; no(gone, { type: 'duel', do: 'ask', targetId: 'q' }, /isn’t around/);
});
test('a duel fought to the end: turns, no real wounds, and the gold adds up', () => {
  let w = fight(); assert.equal(total(w), 200); no(w, { type: 'move', roomId: 'hallway' }, /duel/);
  const hp = { p: w.crawlers.p.hp, q: w.crawlers.q.hp }; let turns = 0; const order = [];
  while (dueling(w, 'p') && turns < 200) { const d = duelOf(w, 'p'); const other = d.turn === 'p' ? 'q' : 'p'; no(w, { type: 'duel', do: 'attack', playerId: other }, /turn/); order.push(d.turn); w = good(w, { type: 'duel', do: turns === 3 ? 'guard' : 'attack', attackIndex: 0, playerId: d.turn }, T0 + turns, (s) => Math.ceil(s * 0.8)); turns += 1; assert.equal(total(w), 200); }
  assert.ok(turns < 200, 'somebody wins'); assert.notEqual(order[0], order[1], 'whoever goes first gets one action'); assert.equal(order[1], order[2]);
  assert.deepEqual({ p: w.crawlers.p.hp, q: w.crawlers.q.hp }, hp); assert.deepEqual([w.crawlers.p.gold, w.crawlers.q.gold].sort((a, b) => a - b), [50, 150]);
  const won = w.crawlers.p.gold === 150 ? 'p' : 'q'; assert.equal(w.crawlers[won].duels.won, 1); assert.deepEqual(Object.keys(w.duels || {}), []);
});
test('yielding pays, silence can be called, and an abandoned duel gives the stakes back', () => {
  let w = good(fight(), { type: 'duel', do: 'yield' }); assert.deepEqual([w.crawlers.p.gold, w.crawlers.q.gold], [50, 150]);
  w = fight(); const d = duelOf(w, 'p'); const waiting = d.turn === 'p' ? 'q' : 'p';
  no(w, { type: 'duel', do: 'claim', playerId: waiting }, /bit longer/, T0 + 1000); const c = good(w, { type: 'duel', do: 'claim', playerId: waiting }, T0 + TURN_MS); assert.equal(c.crawlers[waiting].gold, 150);
  applyWorldTimeTick(w, T0 + STALE_MS); assert.equal(duelOf(w, 'p'), null); assert.deepEqual([w.crawlers.p.gold, w.crawlers.q.gold], [100, 100]);
  const asked2 = good(pair(), { type: 'duel', do: 'ask', targetId: 'q', stake: 0 }); applyWorldTimeTick(asked2, T0 + ASK_MS); assert.equal(duelOf(asked2, 'p'), null);
});

// ------------------------------------------------------------------ the rest
test('the pawnshop is cheaper after dark and has its own shelves', () => {
  const w = start(); let day = T0; if (skyAt(day).night) day = skyAt(day).changesAt; const night = skyAt(day).changesAt;
  const price = (t) => shopStock(w, t, 'the-pawnshop').items[0].price; assert.ok(price(night) < price(day)); assert.ok(shopStock(w, day, 'the-pawnshop', 0.25).items.at(-1).price < shopStock(w, day, 'the-pawnshop').items.at(-1).price);
});
test('a save from before any of this still opens, is told about the stairs once, and plays', () => {
  const old = JSON.parse(JSON.stringify(start({ at: 'maintenance' }))); old.crawlers.p.discovered.push('floor1-stairs');
  for (const k of ['floorThreeClosesAt', 'stairsMoved', 'muster', 'duels', 'shut', 'freeStairs']) delete old[k];
  let w = migrateWorld(old, { now: T0 }); assert.match(texts(w), /relocated/); const told = w.crawlers.p.feed.length; w = migrateWorld(w, { now: T0 }); assert.equal(w.crawlers.p.feed.length, told);
  assert.ok(floorClosesAt(w, 3) > floorClosesAt(w, 2)); assert.deepEqual(becomingOf(w.crawlers.p).attacks, []); good(w, { type: 'prompt', text: 'I investigate' });
});
