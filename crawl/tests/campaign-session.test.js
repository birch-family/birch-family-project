import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/state.js';
import { indexPack, validatePack } from '../src/pack.js';
import { createCampaign, reduceCampaign, sessionMove, publicCampaign, withRoster, everyoneReady } from '../src/campaign/session.js';
import { campaignPack, draft } from './campaign-fixture.js';

// A Session Zero game the way the GM console runs one: the game state is made from the pack
// with the campaign's roster in, and re-indexed whenever the roster changes.
function setup(pack = campaignPack()) {
  const state = createGame(withRoster(pack, { roster: [], items: [] }));
  state.campaign = createCampaign(pack, { seed: 7 });
  const g = { pack, state, fx: [], errors: [] };
  g.idx = () => indexPack(withRoster(pack, g.state.campaign));
  g.act = (action, now = 1000) => {
    const r = reduceCampaign(g.state, g.idx(), action, now);
    if (r.error) g.errors.push(r.error);
    g.state = r.state;
    g.fx.push(...r.fx);
    return r;
  };
  return g;
}

test('a campaign pack validates with no crawlers of its own', () => {
  const v = validatePack(campaignPack());
  assert.deepEqual(v.errors, []);
  assert.ok(v.ok);
  const bad = campaignPack();
  bad.campaign.opening.announceScene = 'nope';
  assert.match(validatePack(bad).errors.join(), /unknown scene "nope"/);
  const withCrawlers = { ...campaignPack(), crawlers: [{ id: 'x' }] };
  assert.equal(validatePack(withCrawlers).ok, false);
});

test('join, pick a ready-made crawler; a taken one can’t be picked twice', () => {
  const g = setup();
  g.act({ type: 'campaign/join', name: 'Alex', by: 'phone-a' });
  g.act({ type: 'campaign/join', name: 'Bo', by: 'phone-b' });
  g.act({ type: 'campaign/pick-pregen', pregenId: 'pat', by: 'phone-a' });
  assert.deepEqual(g.errors, []);
  assert.equal(g.state.crawlers.pat.claimedBy, 'phone-a');
  assert.equal(g.state.campaign.roster.length, 1);
  const r = g.act({ type: 'campaign/pick-pregen', pregenId: 'pat', by: 'phone-b' });
  assert.match(r.error, /already taken/);
  // switching to another one gives the first back
  g.act({ type: 'campaign/pick-pregen', pregenId: 'sam', by: 'phone-a' });
  assert.equal(g.state.crawlers.pat, undefined);
  assert.deepEqual(g.state.campaign.roster.map((c) => c.id), ['sam']);
  g.act({ type: 'campaign/pick-pregen', pregenId: 'pat', by: 'phone-b' });
  assert.ok(everyoneReady(g.state.campaign));
});

test('build a crawler: rolls happen on the GM side and the sheet joins the roster', () => {
  const g = setup();
  g.act({ type: 'campaign/join', name: 'Alex', by: 'p' });
  g.act({ type: 'campaign/choose', mode: 'build', by: 'p' });
  g.act({ type: 'campaign/roll', what: 'number', by: 'p' });
  const n = g.state.campaign.players.p.rolls.number;
  assert.ok(n >= 500000 && n <= 12900000);
  g.act({ type: 'campaign/roll', what: 'stats', by: 'p' });
  const rolled = g.state.campaign.players.p.rolls.stats;
  assert.equal(Object.keys(rolled).length, 5);
  assert.ok(Object.values(rolled).every((v) => v >= 2 && v <= 6));
  assert.equal(g.fx.filter((f) => f.kind === 'roll' && f.purpose === 'build').length, 5);
  // a second roll needs the GM's OK
  assert.match(g.act({ type: 'campaign/roll', what: 'stats', by: 'p' }).error, /already rolled/);
  // rolled stats can't be swapped for better ones
  const cheat = draft({ crawlerNumber: String(n), stats: { method: 'roll', values: { str: 6, int: 6, con: 6, dex: 6, cha: 6 } } });
  if (Object.values(rolled).some((v) => v !== 6)) assert.match(g.act({ type: 'campaign/submit', draft: cheat, by: 'p' }).error, /ones you rolled/);
  // nor for the standard array once rolled
  assert.match(g.act({ type: 'campaign/submit', draft: draft(), by: 'p' }).error, /those are the ones/);
  g.errors.length = 0;
  g.act({ type: 'campaign/submit', draft: draft({ stats: { method: 'roll', values: rolled }, combat: { id: 'slap' } }), by: 'p' });
  assert.deepEqual(g.errors, []);
  const c = g.state.campaign.roster[0];
  assert.equal(c.id, 'c-pat-example');
  assert.equal(c.name, 'Pat Example');
  assert.equal(g.state.crawlers[c.id].claimedBy, 'p');
  assert.equal(g.state.campaign.players.p.ready, true);
  // the style's weapon box waits to be opened
  assert.equal(g.state.crawlers[c.id].pendingLoot[0].lootBoxId, 'bronze-weapon-box');
  // the next game index knows the crawler, so the fight engine can use it
  assert.ok(g.idx().crawlers.has(c.id));
});

test('a custom kit’s made-up items join the campaign’s items', () => {
  const g = setup();
  g.act({ type: 'campaign/join', by: 'p' });
  g.act({ type: 'campaign/submit', draft: draft({ kit: 'custom', custom: { clothes: 'Pajamas', useful: 'Multitool', weird: 'A rubber duck' } }), by: 'p' });
  assert.deepEqual(g.errors, []);
  assert.deepEqual(g.state.campaign.items.map((i) => i.name), ['Pajamas', 'Multitool', 'A rubber duck']);
  assert.ok(g.idx().items.has('c-pat-example-weird'));
  // unready takes it all back out
  g.act({ type: 'campaign/unready', by: 'p' });
  assert.equal(g.state.campaign.items.length, 0);
  assert.equal(g.state.campaign.roster.length, 0);
});

test('animals need the GM’s OK, and only one per party', () => {
  const g = setup();
  const pet = (name) => draft({ name, kind: 'animal', species: 'Goat', backgrounds: { pup: { option: 'barn', skills: ['Sniffing', 'Running'] } } });
  g.act({ type: 'campaign/join', by: 'a' });
  g.act({ type: 'campaign/join', by: 'b' });
  assert.match(g.act({ type: 'campaign/submit', draft: pet('Billy'), by: 'a' }).error, /GM’s OK/);
  assert.match(g.act({ type: 'campaign/allow-animals', on: true, by: 'a' }).error, /GM-only/);
  g.act({ type: 'campaign/allow-animals', on: true });
  g.errors.length = 0;
  g.act({ type: 'campaign/submit', draft: pet('Billy'), by: 'a' });
  assert.deepEqual(g.errors, []);
  assert.equal(g.state.campaign.roster[0].race, 'Goat');
  assert.match(g.act({ type: 'campaign/submit', draft: pet('Nanny'), by: 'b' }).error, /one animal/);
});

test('two crawlers with the same name get different ids', () => {
  const g = setup();
  g.act({ type: 'campaign/join', by: 'a' });
  g.act({ type: 'campaign/join', by: 'b' });
  g.act({ type: 'campaign/submit', draft: draft(), by: 'a' });
  g.act({ type: 'campaign/submit', draft: draft(), by: 'b' });
  assert.deepEqual(g.state.campaign.roster.map((c) => c.id), ['c-pat-example', 'c-pat-example-2']);
});

test('the opening runs in order; the countdown ends on its own', () => {
  const g = setup();
  assert.match(g.act({ type: 'campaign/next' }).error, /nobody/);
  g.errors.length = 0;
  g.act({ type: 'campaign/join', by: 'a' });
  g.act({ type: 'campaign/join', by: 'b' });
  g.act({ type: 'campaign/pick-pregen', pregenId: 'pat', by: 'a' });
  // b is still building: the GM has to say "go without them"
  assert.match(g.act({ type: 'campaign/next' }).error, /still making/);
  g.errors.length = 0;
  g.act({ type: 'campaign/next', force: true });
  assert.equal(g.state.campaign.phase, 'reveal');
  assert.equal(g.state.campaign.players.b, undefined);
  // no joining once the party's set off
  assert.match(g.act({ type: 'campaign/join', by: 'late' }).error, /set off/);
  g.errors.length = 0;
  g.act({ type: 'campaign/next' });
  assert.equal(g.state.campaign.phase, 'announce');
  assert.equal(g.state.sceneId, 'announce');
  g.act({ type: 'campaign/next' }, 5000);
  assert.equal(g.state.campaign.phase, 'countdown');
  assert.equal(g.state.campaign.countdownUntil, 5000 + 18000);
  const idx = g.idx();
  assert.equal(sessionMove(g.state, idx, { now: 6000 }).acts.length, 0);
  const done = sessionMove(g.state, idx, { now: 23000 });
  assert.deepEqual(done.acts, [{ type: 'campaign/next' }]);
  g.act(done.acts[0], 23000);
  assert.equal(g.state.campaign.phase, 'stairs');
  assert.equal(g.state.sceneId, 'stairs');
  g.act({ type: 'campaign/next' });
  assert.equal(g.state.campaign.phase, 'door');
  assert.match(g.act({ type: 'campaign/next' }).error, /isn’t built yet/);
  assert.equal(g.state.campaign.phase, 'door');
});

test('autopilot: moves on when everyone’s ready, reads the scenes, waits for Continue', () => {
  const g = setup();
  g.act({ type: 'campaign/join', by: 'a' });
  g.act({ type: 'campaign/pick-pregen', pregenId: 'pat', by: 'a' }, 1000);
  let idx = g.idx();
  assert.equal(sessionMove(g.state, idx, { now: 2000 }).acts.length, 0, 'no autopilot, no moves');
  const wait = sessionMove(g.state, idx, { now: 2000, auto: true });
  assert.equal(wait.at, 5000);
  assert.equal(sessionMove(g.state, idx, { now: 5000, auto: true }).acts[0].type, 'campaign/next');
  g.act({ type: 'campaign/next' });
  // reveal: waits for a's Continue
  assert.match(sessionMove(g.state, idx, { now: 6000, auto: true }).why, /Continue/);
  g.act({ type: 'campaign/seen', phase: 'reveal', by: 'a' });
  g.act(sessionMove(g.state, idx, { now: 7000, auto: true }).acts[0]);
  assert.equal(g.state.campaign.phase, 'announce');
  // announce: read it out first
  const read = sessionMove(g.state, idx, { now: 8000, auto: true });
  assert.deepEqual(read.narrate, { sceneId: 'announce', paras: [0, 1] });
  assert.match(sessionMove(g.state, idx, { now: 8000, auto: true, narrating: true }).why, /reading/);
  const after = sessionMove(g.state, idx, { now: 9000, auto: true, read: { announce: true } });
  assert.equal(after.acts.length, 0);
  // a Continue from an older phase does nothing
  g.act({ type: 'campaign/seen', phase: 'reveal', by: 'a' });
  assert.equal(sessionMove(g.state, idx, { now: 9000, auto: true, read: { announce: true } }).acts.length, 0);
  g.act({ type: 'campaign/seen', phase: 'announce', by: 'a' });
  assert.equal(sessionMove(g.state, idx, { now: 9000, auto: true, read: { announce: true } }).acts[0].type, 'campaign/next');
});

test('the door: everyone votes, then the result and the teaser show', () => {
  const g = setup();
  for (const [dev, id] of [['a', 'pat'], ['b', 'sam']]) {
    g.act({ type: 'campaign/join', by: dev });
    g.act({ type: 'campaign/pick-pregen', pregenId: id, by: dev });
  }
  assert.match(g.act({ type: 'campaign/vote', option: 'in', by: 'a' }).error, /nothing to vote/);
  g.act({ type: 'campaign/phase', phase: 'door' });
  g.errors.length = 0;
  g.act({ type: 'campaign/vote', option: 'in', by: 'a' });
  let v = publicCampaign(g.state, g.idx(), g.pack).door;
  assert.deepEqual(v.voted, ['pat']);
  assert.equal(v.result, null);
  assert.equal(v.teaser, null);
  assert.match(g.act({ type: 'campaign/vote', option: 'fly', by: 'b' }).error, /isn’t one of/);
  g.act({ type: 'campaign/vote', option: 'wait', by: 'b' });
  v = publicCampaign(g.state, g.idx(), g.pack).door;
  assert.deepEqual(v.result.counts, { in: 1, wait: 1 });
  assert.equal(v.teaser.title, 'To be continued');
  assert.match(g.act({ type: 'campaign/vote', option: 'in', by: 'b' }).error, /already decided/);
});

test('the public view hides what hasn’t happened yet', () => {
  const g = setup();
  g.act({ type: 'campaign/join', name: 'Alex', by: 'a' });
  let v = publicCampaign(g.state, g.idx(), g.pack);
  assert.equal(v.phase, 'gather');
  assert.equal(v.announcement, null);
  assert.equal(v.stairs, null);
  assert.equal(v.door, null);
  assert.equal(v.pregens.length, 2);
  assert.ok(v.builder.tables.backgrounds.human.length);
  assert.equal(v.safety.veils.length, 2);
  g.act({ type: 'campaign/pick-pregen', pregenId: 'pat', by: 'a' });
  g.act({ type: 'campaign/phase', phase: 'announce' });
  v = publicCampaign(g.state, g.idx(), g.pack);
  assert.deepEqual(v.announcement.lines, ['Attention, everyone.', 'The doors open soon.']);
  assert.equal(v.stairs, null);
  assert.equal(v.builder, null, 'no builder tables once the party has set off');
  assert.deepEqual(v.pregens, []);
});

test('veils: the table sees what was asked for, not who asked', () => {
  const g = setup();
  g.act({ type: 'campaign/join', by: 'a' });
  g.act({ type: 'campaign/join', by: 'b' });
  g.act({ type: 'campaign/veil', veils: ['spiders', 'made-up'], by: 'a' });
  g.act({ type: 'campaign/veil', veils: ['gore', 'spiders'], by: 'b' });
  assert.deepEqual(g.state.campaign.veils, ['gore', 'spiders']);
  assert.deepEqual(g.state.campaign.players.a.veils, ['spiders']);
});

test('anything that isn’t a campaign action goes to the game', () => {
  const g = setup();
  g.act({ type: 'campaign/join', by: 'a' });
  g.act({ type: 'campaign/pick-pregen', pregenId: 'pat', by: 'a' });
  const r = reduceCampaign(g.state, g.idx(), { type: 'hp', targetId: 'c:pat', delta: -3 }, 2000);
  assert.ok(!r.error);
  assert.equal(r.state.crawlers.pat.hp, 17);
});

test('play phase: door steps into Floor One, Crossroads votes spend hours and launch fights, quests and HUD unlock at the guild', () => {
  const pack = campaignPack();
  pack.monsters = [{ id: 'rat', name: 'Tunnel Rat', size: 'Tiny (1)', evade: 11, move: 20, dr: 0, health: { max: 2, boxes: 1 }, attacks: [{ name: 'Bite', difficulty: 12, damage: '1d4+1' }] }];
  pack.npcs = [{ id: 'guide', name: 'Mordecai', description: 'Grumpy guide', lines: ['Stay alive.'] }];
  pack.achievements = [
    { id: 'ach-party', title: 'It’s Party Time!', text: 'You entered together.' },
    { id: 'ach-guild', title: 'Orientation', text: 'Found a Tutorial Guild.', lootBoxId: 'bronze-weapon-box' },
    { id: 'ach-kill', title: 'First Blood', text: 'Killed a mob.' },
  ];
  pack.scenes.push(
    { id: 'hallway', title: 'The Hallway', encounters: [{ id: 'rats', label: 'Rat Ambush', monsters: [{ monsterId: 'rat', count: 1 }] }], beats: [{ text: 'Fork', do: { crossroads: 'fork' } }] },
    { id: 'guild', title: 'Tutorial Guild', saferoom: true, npcs: ['guide'] },
  );
  pack.campaign.hudLock = true;
  pack.campaign.guildScene = 'guild';
  pack.campaign.opening.firstScene = 'hallway';
  pack.campaign.opening.door.options = [
    { id: 'in', label: 'Go in', effects: [{ flag: 'wentIn' }] },
    { id: 'wait', label: 'Wait', cost: { hours: 0.25 }, effects: [{ flag: 'lingered' }] },
  ];
  pack.campaign.clocks = [{ id: 'rumors', label: 'Floor Rumors', segments: 4, tickEvery: 1 }];
  pack.campaign.quests = [
    { id: 'party-time', title: 'It’s Party Time!', achievement: 'ach-party' },
    { id: 'find-guild', title: 'Find a Tutorial Guild', achievement: 'ach-guild' },
    { id: 'kill-mob', title: 'Kill a Mob', achievement: 'ach-kill' },
  ];
  pack.campaign.crossroads = [
    { id: 'fork', kind: 'approach', title: 'Down the Hall', question: 'What do you do?', options: [
      { id: 'fight', label: 'Charge in', cost: { hours: 0.5 }, effects: [{ flag: 'brave' }, { encounter: 'rats', surprise: 'crawlers' }] },
      { id: 'guild', label: 'Head to the Guild', cost: { hours: 1 }, effects: [{ scene: 'guild' }, { guide: 'guide' }] },
    ] },
  ];
  assert.equal(validatePack(pack).ok, true);

  const g = setup(pack);
  g.act({ type: 'campaign/join', name: 'Alex', by: 'a' });
  g.act({ type: 'campaign/pick-pregen', pregenId: 'pat', by: 'a' });
  g.act({ type: 'campaign/join', name: 'Sam', by: 'b' });
  g.act({ type: 'campaign/pick-pregen', pregenId: 'sam', by: 'b' });
  g.act({ type: 'campaign/phase', phase: 'door' });
  g.act({ type: 'campaign/vote', option: 'wait', by: 'a' });
  g.act({ type: 'campaign/vote', option: 'wait', by: 'b' });
  g.act({ type: 'campaign/next' });

  assert.equal(g.state.campaign.phase, 'play');
  assert.equal(g.state.sceneId, 'hallway');
  assert.equal(g.state.campaign.world.flags.lingered, true);
  assert.equal(g.state.clock.hoursLeft, 149.75);
  assert.equal(g.state.campaign.hudUnlocked, false);
  assert.equal(g.state.campaign.quests['party-time'].done, true);

  // open Crossroads: one vote holds, tie holds for GM, GM breaks tie and launches ambush fight
  g.act({ type: 'campaign/crossroads-open', crossroadsId: 'fork', sceneId: 'hallway', beatIndex: 0 });
  assert.ok(publicCampaign(g.state, g.idx(), g.pack).crossroads);
  g.act({ type: 'campaign/vote', option: 'fight', by: 'a' });
  assert.ok(g.state.campaign.crossroads, 'waits for second player');
  g.act({ type: 'campaign/vote', option: 'guild', by: 'b' });
  assert.ok(g.state.campaign.crossroads, 'tie waits for GM when autopilot is off');
  g.act({ type: 'campaign/crossroads-decide', option: 'fight' });
  assert.equal(g.state.campaign.crossroads, null);
  assert.equal(g.state.campaign.world.flags.brave, true);
  assert.equal(g.state.clock.hoursLeft, 149.25);
  assert.ok(g.state.encounter, 'Crossroads launched the ambush fight');
  assert.equal(g.state.encounter.phase, 'surprise');

  // killing the mob auto-completes Kill a Mob
  const mid = Object.keys(g.state.encounter.monsters)[0];
  g.act({ type: 'hp', targetId: mid, delta: -5 });
  assert.equal(g.state.campaign.quests['kill-mob'].done, true);
  g.act({ type: 'encounter-end' });

  // entering the Tutorial Guild unlocks the HUD and awards Find a Tutorial Guild + loot box
  g.act({ type: 'set-scene', sceneId: 'guild' });
  assert.equal(g.state.campaign.hudUnlocked, true);
  assert.equal(g.state.campaign.quests['find-guild'].done, true);
  assert.ok(g.state.crawlers.pat.pendingLoot.some((l) => l.lootBoxId === 'bronze-weapon-box'));
  assert.equal(publicCampaign(g.state, g.idx(), g.pack).hudLocked, false);
});

test('all players clicking Continue during Session Zero dialogue skips narration and advances immediately', () => {
  const g = setup();
  g.act({ type: 'campaign/join', by: 'a' });
  g.act({ type: 'campaign/pick-pregen', pregenId: 'pat', by: 'a' });
  g.act({ type: 'campaign/join', by: 'b' });
  g.act({ type: 'campaign/pick-pregen', pregenId: 'sam', by: 'b' });
  g.act({ type: 'campaign/phase', phase: 'announce' });
  const idx = g.idx();

  // Only one of two players taps Continue while narrator is still mid-dialogue -> keeps reading
  g.act({ type: 'campaign/seen', phase: 'announce', by: 'a' });
  assert.match(sessionMove(g.state, idx, { now: 5000, auto: true, narrating: true }).why, /reading/);
  assert.equal(sessionMove(g.state, idx, { now: 5000, auto: false, narrating: true }).acts.length, 0);

  // Second player taps Continue too -> skips narration and advances immediately (even with auto: false and unread scene)
  g.act({ type: 'campaign/seen', phase: 'announce', by: 'b' });
  const skipAuto = sessionMove(g.state, idx, { now: 5000, auto: true, narrating: true, read: {} });
  assert.equal(skipAuto.acts[0].type, 'campaign/next');
  assert.equal(skipAuto.skipNarration, true);

  const skipManual = sessionMove(g.state, idx, { now: 5000, auto: false, narrating: true, read: {} });
  assert.equal(skipManual.acts[0].type, 'campaign/next');
  assert.equal(skipManual.skipNarration, true);
});
