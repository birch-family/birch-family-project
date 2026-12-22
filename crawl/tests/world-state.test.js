import test from 'node:test';
import assert from 'node:assert/strict';

import {
  FLOOR_ONE_COLLAPSE_DAYS,
  DAY_MS,
  ONLINE_WINDOW_MS,
  SAFEROOM_HP_INTERVAL_MS,
  SAFEROOM_MANA_INTERVAL_MS,
  getRoom,
  directionLabel,
  shortestNextStep,
  effectiveFog,
  formatCollapseCountdown,
  isCrawlerOnline,
} from '../src/world/map.js';
import {
  BOPCA_MEAL_COST,
  createWorld,
  migrateWorld,
  reduceWorld,
  buildWorldCatalog,
  buildWorldAiRequest,
  sheetCrawlerFromWorld,
  worldRosterSummary,
  applyWorldTimeTick,
  safeRoomHealStatus,
  computeItemEffect,
  formatDigitalItemText,
} from '../src/world/state.js';
import {
  AI_GM_MODELS,
  parseInteractionsUsage,
  estimateAiCostUsd,
  extractApiErrorMessage,
  callGeminiAiGm,
  downsampleWavForRelay,
  packWavForRelayChunks,
  unpackWavFromRelayChunks,
  bytesToBase64,
} from '../src/aigm.js';
import { extractGmManifestKeys } from '../src/world/net.js';
import { createOptimisticTracker, describePendingAction } from '../src/world/optimistic.js';
import {
  POI_RETRY_COOLDOWN_MS,
  AI_PROMPT_COOLDOWN_MS,
  cooldownRuleForSkill,
  activeCooldownList,
  formatCooldown,
} from '../src/world/cooldowns.js';

const T0 = 1_800_000_000_000;
const fixedRng = (val) => (sides) => Math.max(1, Math.min(sides, val));

test('Floor One persistent world initializes a 6-day real-world collapse timer that gameplay actions NEVER push forward', () => {
  const catalog = buildWorldCatalog();
  let world = createWorld({ now: T0 });
  assert.equal(world.collapseAt, T0 + FLOOR_ONE_COLLAPSE_DAYS * DAY_MS);

  // Register Prepotente and move through rooms, search, fight, and prompt AI GM
  let r = reduceWorld(world, { type: 'world/register', playerId: 'p1', pregenId: 'prepotente' }, { catalog, now: T0 + 1000 });
  assert.equal(r.ok, true);
  world = r.world;
  assert.equal(world.collapseAt, T0 + 6 * DAY_MS);

  r = reduceWorld(world, { type: 'world/move', playerId: 'p1', roomId: 'hallway' }, { catalog, now: T0 + 2000 });
  assert.equal(r.ok, true);
  world = r.world;

  r = reduceWorld(world, { type: 'world/attack', playerId: 'p1', attackIndex: 0 }, { catalog, now: T0 + 3000, rng: fixedRng(15) });
  assert.equal(r.ok, true);
  world = r.world;

  // Even an AI GM ruling trying to slip in `spend-hours` or `advance-clock` is blocked!
  r = reduceWorld(world, { type: 'world/prompt', playerId: 'p1', text: 'I wait around for 10 hours' }, { catalog, now: T0 + 4000 });
  world = r.world;
  const qId = world.aiQueue[0].id;
  r = reduceWorld(world, {
    type: 'world/ai-apply',
    queueId: qId,
    crawlerId: 'p1',
    ruling: {
      decision: 'resolve',
      title: 'Dungeon AI',
      narration: 'Time waits for no goat.',
      effects: [
        { type: 'spend-hours', amount: 12 },
        { type: 'advance-clock', amount: 24 },
      ],
    },
  }, { catalog, now: T0 + 5000 });
  assert.equal(r.ok, true);
  assert.equal(r.warnings.length, 2, 'Both clock-altering effects must be blocked');
  assert.equal(r.world.collapseAt, T0 + 6 * DAY_MS, 'collapseAt must remain immutable');

  // Countdown formatting works accurately
  const cd = formatCollapseCountdown(r.world.collapseAt, T0 + DAY_MS + 3600_000);
  assert.equal(cd.collapsed, false);
  assert.equal(cd.days, 4);
  assert.equal(cd.hours, 23);
});

test('Party formation automatically shares Fog-of-War map discoveries, live positions, and party chat', () => {
  const catalog = buildWorldCatalog();
  let world = createWorld({ now: T0 });
  world = reduceWorld(world, { type: 'world/register', playerId: 'p1', pregenId: 'prepotente' }, { catalog, now: T0 }).world;
  world = reduceWorld(world, { type: 'world/register', playerId: 'p2', pregenId: 'carl' }, { catalog, now: T0 }).world;

  // Prepotente explores hallway -> bookstore
  world = reduceWorld(world, { type: 'world/move', playerId: 'p1', roomId: 'hallway' }, { catalog, now: T0 + 1000 }).world;
  world = reduceWorld(world, { type: 'world/move', playerId: 'p1', roomId: 'bookstore' }, { catalog, now: T0 + 2000 }).world;

  // Before partying, Carl only sees staircase (and hallway as peekable)
  const carlBefore = effectiveFog(world, 'p2');
  assert.equal(carlBefore.discovered.has('bookstore'), false);
  assert.equal(carlBefore.peekable.has('hallway'), true);

  // Prepotente invites Carl; Carl accepts
  world = reduceWorld(world, { type: 'world/party-invite', playerId: 'p1', targetId: 'p2' }, { catalog, now: T0 + 3000 }).world;
  assert.equal(world.crawlers.p2.pendingInvites.length, 1);
  const partyId = world.crawlers.p2.pendingInvites[0].partyId;
  world = reduceWorld(world, { type: 'world/party-accept', playerId: 'p2', partyId }, { catalog, now: T0 + 4000 }).world;

  // Now Carl IMMEDIATELY sees Bookstore & Hallway as shared from Prepotente!
  const carlAfter = effectiveFog(world, 'p2');
  assert.equal(carlAfter.discovered.has('bookstore'), true);
  assert.equal(carlAfter.discovered.get('bookstore').shared, true);
  assert.equal(carlAfter.discovered.get('bookstore').byName, 'Prepotente');

  // Carl explores hallway -> tutorial-guild; Prepotente immediately sees Tutorial Guild mapped by Carl!
  world = reduceWorld(world, { type: 'world/move', playerId: 'p2', roomId: 'hallway' }, { catalog, now: T0 + 5000 }).world;
  world = reduceWorld(world, { type: 'world/move', playerId: 'p2', roomId: 'tutorial-guild' }, { catalog, now: T0 + 6000 }).world;
  const prepFog = effectiveFog(world, 'p1');
  assert.equal(prepFog.discovered.has('tutorial-guild'), true);
  assert.equal(prepFog.discovered.get('tutorial-guild').shared, true);
  assert.equal(prepFog.discovered.get('tutorial-guild').byName, 'Carl');

  // Party chat records the automatic map-sharing notification and direct player messages
  const party = world.parties[partyId];
  assert.ok(party.chat.some((m) => m.kind === 'map' && m.text.includes('Tutorial Guild')));

  world = reduceWorld(world, { type: 'world/party-chat', playerId: 'p1', text: 'Meet me by the bookstore!' }, { catalog, now: T0 + 7000 }).world;
  assert.ok(world.parties[partyId].chat.some((m) => m.kind === 'chat' && m.text === 'Meet me by the bookstore!'));

  // Online presence checks
  assert.equal(isCrawlerOnline(world.crawlers.p1, T0 + 7000), true);
  assert.equal(isCrawlerOnline(world.crawlers.p1, T0 + 7000 + ONLINE_WINDOW_MS + 1000), false);

  // Roster shows teammate room location when partied
  const rosterForCarl = worldRosterSummary(world, 'p2', T0 + 7000);
  const prepEntry = rosterForCarl.find((x) => x.id === 'p1');
  assert.equal(prepEntry.sameParty, true);
  assert.equal(prepEntry.roomId, 'bookstore');
});

test('Safe Room passively heals HP & Mana over real-world minutes without advancing collapse', () => {
  const catalog = buildWorldCatalog();
  let world = createWorld({ now: T0 });
  world = reduceWorld(world, { type: 'world/register', playerId: 'p1', pregenId: 'prepotente' }, { catalog, now: T0 }).world;
  world = reduceWorld(world, { type: 'world/move', playerId: 'p1', roomId: 'hallway' }, { catalog, now: T0 + 1000 }).world;
  world = reduceWorld(world, { type: 'world/move', playerId: 'p1', roomId: 'tutorial-guild' }, { catalog, now: T0 + 2000 }).world;

  // Manually injure & drain mana inside the Tutorial Guild saferoom
  world.crawlers.p1.hp = 10;
  world.crawlers.p1.mana = 2;
  world.crawlers.p1.lastHealAt = T0 + 2000;
  world.crawlers.p1.lastManaAt = T0 + 2000;

  // 30 real minutes pass -> +2 health slots (+4 HP for 20 max / 10 boxes) and +3 mana
  const later = T0 + 2000 + 2 * SAFEROOM_HP_INTERVAL_MS;
  assert.equal(later - (T0 + 2000), 3 * SAFEROOM_MANA_INTERVAL_MS);
  const r = reduceWorld(world, { type: 'world/heartbeat', playerId: 'p1' }, { catalog, now: later });
  assert.equal(r.world.crawlers.p1.hp, 14);
  assert.equal(r.world.crawlers.p1.mana, 5);
  assert.equal(r.world.collapseAt, T0 + 6 * DAY_MS);
});

test('AI GM create-item and dynamic equip update live paper-sheet attacks & DR', () => {
  const catalog = buildWorldCatalog();
  let world = createWorld({ now: T0 });
  world = reduceWorld(world, { type: 'world/register', playerId: 'p1', pregenId: 'prepotente' }, { catalog, now: T0 }).world;

  const beforeSheet = sheetCrawlerFromWorld(world, 'p1', catalog);
  assert.equal(beforeSheet.attacks.some((a) => a.name.includes('Bookcase Dagger')), false);

  world = reduceWorld(world, { type: 'world/prompt', playerId: 'p1', text: 'Search the bookcase' }, { catalog, now: T0 + 1000 }).world;
  // A find has to be rolled for before the GM can hand it over (world-referee.test.js covers the rest).
  world = reduceWorld(world, {
    type: 'world/ai-apply',
    queueId: world.aiQueue[0].id,
    crawlerId: 'p1',
    ruling: { decision: 'ask-roll', title: 'Hidden Cache', narration: 'Something rattles.', roll: { stat: 'int', skill: 'Perception', difficulty: 13, label: 'Search the bookcase' } },
  }, { catalog, now: T0 + 1500 }).world;
  world = reduceWorld(world, { type: 'world/roll-resolve', playerId: 'p1', faces: [19] }, { catalog, now: T0 + 1800 }).world;
  const qId = world.aiQueue.at(-1).id;
  world = reduceWorld(world, {
    type: 'world/ai-apply',
    queueId: qId,
    crawlerId: 'p1',
    ruling: {
      decision: 'resolve',
      title: 'Hidden Cache',
      narration: 'You uncover a gleaming dagger tucked behind a dusty ledger!',
      effects: [
        {
          type: 'create-item',
          item: {
            name: 'Bookcase Dagger',
            kind: 'weapon',
            slot: 'hands',
            rarity: 'uncommon',
            damage: '1d4 + DEX',
            hitStat: 'dex',
            damageType: 'piercing',
          },
        },
      ],
    },
  }, { catalog, now: T0 + 2000 }).world;

  const createdId = Object.keys(world.customItems)[0];
  assert.ok(createdId, 'Custom item should be minted');
  world = reduceWorld(world, { type: 'world/equip', playerId: 'p1', itemId: createdId, equipped: true }, { catalog, now: T0 + 3000 }).world;

  const afterSheet = sheetCrawlerFromWorld(world, 'p1', catalog);
  assert.equal(afterSheet.attacks.some((a) => a.name === 'Bookcase Dagger'), true, 'Equipped custom weapon appears on Paper Sheet Page 1');
});

test('Floor One is gone once 6 real days elapse, and exploring stops for good when the last floor closes', () => {
  const catalog = buildWorldCatalog();
  let world = createWorld({ now: T0 });
  world = reduceWorld(world, { type: 'world/register', playerId: 'p1', pregenId: 'carl' }, { catalog, now: T0 }).world;

  const afterCollapse = T0 + 6 * DAY_MS + 1000;
  const res = reduceWorld(world, { type: 'world/move', playerId: 'p1', roomId: 'hallway' }, { catalog, now: afterCollapse });
  assert.equal(res.ok, false, 'there is no way back up');
  const beat = reduceWorld(world, { type: 'world/heartbeat', playerId: 'p1' }, { catalog, now: afterCollapse });
  assert.equal(beat.world.crawlers.p1.roomId, 'arrivals-hall', 'they fell');
  const end = reduceWorld(beat.world, { type: 'world/move', playerId: 'p1', roomId: 'information-desk' }, { catalog, now: T0 + 18 * DAY_MS + 1000 });
  assert.equal(end.ok, false);
  assert.match(end.error, /collapsed/i);
});

test('MMO room combat gives 2 actions per round before mobs retaliate, and deducts spell attack mana', () => {
  const catalog = buildWorldCatalog();
  let world = createWorld({ now: T0 });
  world = reduceWorld(world, { type: 'world/register', playerId: 'p1', pregenId: 'prepotente' }, { catalog, now: T0 }).world;
  // Give Prepotente a 1-mana spell attack like Dirt Clod
  world.crawlers.p1.attacks.push({ name: 'Dirt Clod (spell)', rank: 3, statMod: 3, damage: '1d2+3', mana: 1, effects: '1 mana' });
  world = reduceWorld(world, { type: 'world/move', playerId: 'p1', roomId: 'hallway' }, { catalog, now: T0 + 1000 }).world;

  const startHp = world.crawlers.p1.hp;
  const startMana = world.crawlers.p1.mana;
  assert.equal(world.crawlers.p1.combatActions, 2);

  // Action 1: cast Dirt Clod (misses on low roll, spends 1 mana and 1 action — mob does NOT retaliate yet!)
  let r = reduceWorld(world, { type: 'world/attack', playerId: 'p1', attackIndex: 2 }, { catalog, now: T0 + 2000, rng: fixedRng(2) });
  assert.equal(r.ok, true);
  assert.equal(r.world.crawlers.p1.mana, startMana - 1, 'Spell attack must spend mana');
  assert.equal(r.world.crawlers.p1.combatActions, 1, 'Should have 1 action left in the 2-action round');
  assert.equal(r.world.crawlers.p1.hp, startHp, 'Mob should not retaliate until 2 actions are spent');

  // Action 2: Guard (+4 Evade) finishes the 2-action round -> mob retaliates -> actions refresh to 2!
  r = reduceWorld(r.world, { type: 'world/guard', playerId: 'p1' }, { catalog, now: T0 + 3000, rng: fixedRng(5) });
  assert.equal(r.ok, true);
  assert.equal(r.world.crawlers.p1.combatActions, 2, 'Actions refresh to 2 after end-of-round retaliation');
  assert.equal(r.world.crawlers.p1.combatGuard, false);

  // Zero mana blocks spell attack
  r.world.crawlers.p1.mana = 0;
  const blocked = reduceWorld(r.world, { type: 'world/attack', playerId: 'p1', attackIndex: 2 }, { catalog, now: T0 + 4000, rng: fixedRng(15) });
  assert.equal(blocked.ok, false);
  assert.match(blocked.error, /not enough mana/i);
});

test('migrateWorld preserves progress & collapseAt while filling missing fields from future patches', () => {
  const legacySave = {
    id: 'w-legacy',
    startedAt: T0,
    collapseAt: T0 + 6 * DAY_MS,
    crawlers: {
      p1: { id: 'p1', name: 'Prepotente', roomId: 'bookstore', hp: 14, maxHp: 20, mana: 5, maxMana: 6, discovered: ['staircase', 'hallway', 'bookstore'] },
    },
    rooms: { hallway: { mobs: [] } }, // missing newer rooms
  };
  const upgraded = migrateWorld(legacySave, { now: T0 + 50_000 });
  assert.equal(upgraded.collapseAt, T0 + 6 * DAY_MS, 'Original 6-day collapseAt preserved');
  assert.equal(upgraded.crawlers.p1.roomId, 'bookstore', 'Player room preserved');
  assert.equal(upgraded.crawlers.p1.hp, 14, 'Player HP preserved');
  assert.equal(upgraded.crawlers.p1.combatActions, 2, 'New combatActions field populated');
  assert.ok(upgraded.rooms['floor1-stairs'], 'Missing rooms backfilled automatically');
});

test('Quiet heartbeats & idle time ticks avoid redundant Firebase broadcasts (6-day quota protection)', () => {
  const catalog = buildWorldCatalog();
  let world = createWorld({ now: T0 });
  world = reduceWorld(world, { type: 'world/register', playerId: 'p1', pregenId: 'carl' }, { catalog, now: T0 }).world;

  // Idle time tick when full HP/Mana & no dead mobs returns false (no broadcast!)
  assert.equal(applyWorldTimeTick(world, T0 + 60_000), false);

  // Heartbeat while already online & nothing healed -> silent: true (0 Firebase egress!)
  const hb1 = reduceWorld(world, { type: 'world/heartbeat', playerId: 'p1' }, { catalog, now: T0 + 60_000 });
  assert.equal(hb1.ok, true);
  assert.equal(hb1.silent, true);

  // Heartbeat after returning from offline (> ONLINE_WINDOW_MS) -> silent: false (broadcasts green online dot!)
  const hb2 = reduceWorld(hb1.world, { type: 'world/heartbeat', playerId: 'p1' }, { catalog, now: T0 + 60_000 + ONLINE_WINDOW_MS + 5000 });
  assert.equal(hb2.ok, true);
  assert.equal(hb2.silent, false);
});

test('Persistent AI GM memory includes recentHistory, party chat, searched POIs, room-note consequences, and spend math', () => {
  const catalog = buildWorldCatalog();
  let world = createWorld({ now: T0 });
  world = reduceWorld(world, { type: 'world/register', playerId: 'p1', pregenId: 'prepotente' }, { catalog, now: T0 }).world;
  world = reduceWorld(world, { type: 'world/party-create', playerId: 'p1', name: 'Goat Squad' }, { catalog, now: T0 + 500 }).world;
  world = reduceWorld(world, { type: 'world/party-chat', playerId: 'p1', text: 'Checking the bookstore next!' }, { catalog, now: T0 + 600 }).world;
  world = reduceWorld(world, { type: 'world/move', playerId: 'p1', roomId: 'hallway' }, { catalog, now: T0 + 1000 }).world;
  world = reduceWorld(world, { type: 'world/move', playerId: 'p1', roomId: 'bookstore' }, { catalog, now: T0 + 2000 }).world;

  // Apply an AI ruling that leaves a lasting room-note in the Bookstore
  world = reduceWorld(world, { type: 'world/prompt', playerId: 'p1', text: 'Pry open the secret shelf' }, { catalog, now: T0 + 3000 }).world;
  const q1 = world.aiQueue[0];
  world = reduceWorld(world, {
    type: 'world/ai-apply',
    queueId: q1.id,
    crawlerId: 'p1',
    ruling: {
      decision: 'resolve',
      title: 'Secret Shelf',
      narration: 'The mahogany shelf swings wide with a loud crack!',
      effects: [{ type: 'room-note', text: 'The mahogany bookcase hangs open on broken brass hinges.' }],
    },
  }, { catalog, now: T0 + 4000 }).world;

  assert.ok(world.rooms.bookstore.storyNotes.some((n) => n.includes('mahogany bookcase')));

  // Next prompt in the same room (after prompt cooldown) carries full persistent memory!
  world = reduceWorld(world, { type: 'world/prompt', playerId: 'p1', text: 'Look inside the gap behind it' }, { catalog, now: T0 + 20000 }).world;
  const req = buildWorldAiRequest(world, world.aiQueue[1], catalog, { now: T0 + 20000 });
  const ctx = JSON.parse(req.userPrompt);
  assert.ok(ctx.room.roomStoryNotes.some((n) => n.includes('mahogany bookcase')), 'roomStoryNotes passed to AI GM');
  assert.match(JSON.stringify(ctx.talks.latest), /Pry open the secret shelf.*Secret Shelf.*loud crack/, 'the last exchange is passed whole, both sides');
  assert.ok(ctx.recentPartyChat.some((c) => c.includes('Checking the bookstore next!')), 'recentPartyChat passed to AI GM');
  assert.match(ctx.worldClock.collapseTimeLeft, /5d 23h/);

  // Model list includes Hydrogen & Neon, and usage cost estimator calculates accurately
  assert.ok(AI_GM_MODELS.some((m) => m.id === 'gemini-4-hydrogen'));
  assert.ok(AI_GM_MODELS.some((m) => m.id === 'gemini-4-neon'));
  const usage = parseInteractionsUsage({ usage: { total_input_tokens: 2000, total_output_tokens: 1000, total_thought_tokens: 400 } });
  assert.equal(usage.inputTokens, 2000);
  assert.equal(usage.outputTokens, 1000);
  assert.equal(estimateAiCostUsd('gemini-4-hydrogen', usage), 0.0105);
  assert.equal(estimateAiCostUsd('gemini-4-neon', usage), 0.021);
});

test('buildWorldCatalog loads pack.campaign.pregens (prioritizing Prepotente/Carl/Donut) and sceneImages', () => {
  const cat = buildWorldCatalog({
    title: 'Floor One',
    cover: 'img/scenes/floor-one-cover.jpg',
    scenes: [{ id: 'hallway', image: 'img/scenes/f1-hallway.jpg' }],
    crawlers: [],
    campaign: {
      pregens: [
        { id: 'brandon', name: 'Brandon', portrait: 'img/brandon.jpg' },
        { id: 'prepotente', name: 'Prepotente', portrait: 'img/prepotente.jpg' },
      ],
    },
  });
  assert.equal(cat.pregens[0].id, 'prepotente');
  assert.equal(cat.pregens[0].portrait, 'img/prepotente.jpg');
  assert.equal(cat.sceneImages.hallway, 'img/scenes/f1-hallway.jpg');
  assert.equal(cat.sceneImages.cover, 'img/scenes/floor-one-cover.jpg');
});

test('extractGmManifestKeys reads exact seal.mjs gm.bin fields (firebase.apiKey & players)', () => {
  const gmBin = {
    v: 1,
    pack: { f: 'classic-hash' },
    packs: { 'floor-one': { f: 'f1-hash' } },
    players: 'players-art-key-123',
    firebase: { apiKey: 'AIzaTestKey456' },
  };
  const out = extractGmManifestKeys(gmBin);
  assert.equal(out.firebaseApiKey, 'AIzaTestKey456');
  assert.equal(out.playersKey, 'players-art-key-123');
  assert.deepEqual(out.packEntry, { f: 'f1-hash' });
});

test('extractApiErrorMessage unwraps array errors, callGeminiAiGm falls back across models, and world/ai-dismiss clears stale prompts', async () => {
  const arrBody = JSON.stringify([{ error: { code: 400, message: 'API key not valid. Please pass a valid API key.' } }]);
  assert.equal(extractApiErrorMessage(arrBody, 400), 'API key not valid. Please pass a valid API key.');

  // Simulate 503 on hydrogen, neon & 3.6-flash, succeeding on 3.8-flash
  const tried = [];
  const res = await callGeminiAiGm({
    apiKey: 'AIzaFakeTestKey1234567890',
    model: 'gemini-4-hydrogen',
    systemInstruction: 'Return JSON',
    userPrompt: 'test',
    schema: { type: 'object' },
    fetchImpl: async (_url, init) => {
      const m = JSON.parse(init.body).model;
      tried.push(m);
      if (m === 'gemini-4-hydrogen' || m === 'gemini-4-neon' || m === 'gemini-3.6-flash') {
        return { ok: false, status: 503, text: async () => JSON.stringify([{ error: { message: 'High demand' } }]) };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          steps: [{ type: 'model_output', content: [{ type: 'text', text: '{"decision":"resolve","title":"OK","narration":"Hi"}' }] }],
        }),
      };
    },
  });
  assert.equal(res.ok, true);
  assert.deepEqual(tried, ['gemini-4-hydrogen', 'gemini-4-neon', 'gemini-3.6-flash', 'gemini-3.8-flash']);
  assert.equal(res.model, 'gemini-3.8-flash');

  // Dismissing a queued prompt marks it dismissed cleanly, and resolving stores a full resolution summary
  const catalog = buildWorldCatalog();
  let world = createWorld({ now: T0 });
  world = reduceWorld(world, { type: 'world/register', playerId: 'p1', pregenId: 'prepotente' }, { catalog, now: T0 }).world;
  world = reduceWorld(world, { type: 'world/prompt', playerId: 'p1', text: 'stale prompt' }, { catalog, now: T0 + 1000 }).world;
  const qid = world.aiQueue[0].id;
  const dis = reduceWorld(world, { type: 'world/ai-dismiss', queueId: qid }, { catalog, now: T0 + 2000 });
  assert.equal(dis.ok, true);
  assert.equal(dis.world.aiQueue[0].status, 'dismissed');

  // Resolving a prompt records full GM/Gemini resolution metadata & effects summary on the queue entry
  world = reduceWorld(dis.world, { type: 'world/prompt', playerId: 'p1', text: 'Ask Mordecai about safe rooms' }, { catalog, now: T0 + 3000 }).world;
  const q2 = world.aiQueue[1].id;
  const applied = reduceWorld(world, {
    type: 'world/ai-apply',
    queueId: q2,
    crawlerId: 'p1',
    meta: { source: 'gemini', model: 'gemini-4-hydrogen' },
    ruling: {
      decision: 'resolve',
      title: 'Mordecai',
      narration: 'Keep your head down and check the supply locker.',
      effects: [{ type: 'favor', delta: 1 }, { type: 'room-note', text: 'Mordecai warned Prepotente about goblins.' }],
    },
  }, { catalog, now: T0 + 4000 });
  assert.equal(applied.ok, true);
  assert.match(applied.note, /gemini-4-hydrogen/);
  const rec = applied.world.aiQueue[1].resolution;
  assert.equal(rec.source, 'gemini');
  assert.equal(rec.model, 'gemini-4-hydrogen');
  assert.equal(rec.title, 'Mordecai');
  assert.match(rec.narration, /supply locker/);
  assert.ok(rec.effectsSummary.some((s) => /AI Favor/.test(s)));
  assert.ok(rec.effectsSummary.some((s) => /Room Note/.test(s)));
});

test('Full 7-step Crawl World Character Builder (Human & Animal), Hand-to-Hand Damage Effect choice, Bronze Weapon Box & Tutorial Guild HUD unlock', () => {
  const catalog = buildWorldCatalog();
  let world = createWorld({ now: T0 });

  // 1. Human crawler with early Class, Hand-to-Hand Style choosing secondary Damage Effect ("Powerful Strike"), and Custom Kit
  const humanDraft = {
    name: 'Samira Voss',
    pronouns: 'she/her',
    crawlerNumber: '4,105,222',
    kind: 'human',
    earlyClass: 'Brawler / Scrapper',
    avatarColor: '#b91c1c',
    blurb: 'Night-shift mechanic in grease-stained coveralls.',
    backgrounds: {
      childhood: { option: 'street-kid', skills: ['Streetwise', 'Perception'] },
      adolescence: { option: 'athlete-teen', skills: ['Running', 'Endurance'] },
      career: { option: 'medic-pro', skills: ['First Aid', 'Detect Lies'] },
      hobby: { option: 'camper-hobby', skills: ['Survival', 'Tracking'] },
    },
    stats: { method: 'array', values: { str: 5, int: 4, con: 6, dex: 3, cha: 2 } },
    combat: { id: 'pugilism', effectName: 'Powerful Strike' },
    personal: {
      trauma: 'A terrible accident',
      looseEnd: 'Made a promise I might not fulfill',
      regret: 'Stayed quiet when I shouldn’t have',
      secret: { trauma: true },
    },
    story: { outside: 'Fixing a generator on the roof.', party: 'Knows nobody yet.' },
    kit: 'custom',
    custom: { clothes: 'Grease-stained coveralls', useful: 'Multi-tool', weird: 'Lucky lug nut' },
  };

  const regH = reduceWorld(world, { type: 'world/register', playerId: 'p-samira', draft: humanDraft }, { catalog, now: T0 });
  assert.equal(regH.ok, true);
  world = regH.world;
  const samira = world.crawlers['p-samira'];
  assert.equal(samira.name, 'Samira Voss');
  assert.equal(samira.class, 'Brawler / Scrapper');
  assert.equal(samira.maxHp, 30); // CON 6 -> +3 mod × 10 slots = 30 HP
  assert.equal(samira.maxMana, 4); // INT score = 4
  assert.equal(samira.hudUnlocked, false);
  assert.ok(samira.skills.some((s) => s.name === 'Powerful Strike' && s.rank === 3));
  assert.ok(samira.loot.some((b) => b.weaponBox)); // Bronze Weapon Box granted by Pugilism!
  assert.ok(world.customItems['p-samira-clothes']); // Custom kit registered!

  // AI GM context includes early Class & backstory hooks
  world = reduceWorld(world, { type: 'world/prompt', playerId: 'p-samira', text: 'Inspect the walls' }, { catalog, now: T0 + 1000 }).world;
  const aiReq = buildWorldAiRequest(world, world.aiQueue[0], catalog, { now: T0 + 1000 });
  const aiCtx = JSON.parse(aiReq.userPrompt);
  assert.equal(aiCtx.crawler.class, 'Brawler / Scrapper');
  assert.ok(aiCtx.crawler.backstory.some((b) => /generator on the roof/.test(b)));

  // Move staircase -> hallway -> tutorial-guild unlocks HUD & lets Bronze Weapon Box open
  world = reduceWorld(world, { type: 'world/move', playerId: 'p-samira', roomId: 'hallway' }, { catalog, now: T0 + 2000 }).world;
  assert.equal(world.crawlers['p-samira'].hudUnlocked, false);
  world = reduceWorld(world, { type: 'world/move', playerId: 'p-samira', roomId: 'tutorial-guild' }, { catalog, now: T0 + 3000 }).world;
  assert.equal(world.crawlers['p-samira'].hudUnlocked, true);
  const boxId = world.crawlers['p-samira'].loot[0].id;
  const opened = reduceWorld(world, { type: 'world/open-loot', playerId: 'p-samira', boxId }, { catalog, now: T0 + 4000 });
  assert.equal(opened.ok, true);
  assert.equal(opened.world.crawlers['p-samira'].loot.length, 0);

  // 2. Enhanced Earth Animal crawler with Starting Spell (INT 6) + 5 Mana Potions + 0 AI Favor
  const animalDraft = {
    name: 'Barnaby',
    pronouns: 'he/him',
    crawlerNumber: '4,109,001',
    kind: 'animal',
    species: 'Enhanced Goat',
    size: 'Medium (4)',
    earlyClass: 'Arcane Dabbler',
    backgrounds: {
      youth: { option: 'house-kit', skills: ['Persuasion', 'Perception'] },
      training: { option: 'clever-pet', skills: ['Investigation', 'Dodge'] },
      adult: { option: 'guard-pet', skills: ['Catcher', 'Taunt'] },
      quirk: { option: 'curious-pet', skills: ['Intimidate', 'First Aid'] },
    },
    stats: { method: 'array', values: { str: 3, int: 6, con: 5, dex: 4, cha: 2 } },
    combat: { id: 'dirt-clod' },
    personal: {
      trauma: 'A terrible accident',
      looseEnd: 'Never finished my big project',
      regret: 'Trusted the wrong people',
    },
    story: { outside: 'Eating prize roses on the lawn.' },
    kit: 'show-animal',
  };
  const regA = reduceWorld(opened.world, { type: 'world/register', playerId: 'p-barnaby', draft: animalDraft }, { catalog, now: T0 + 5000 });
  assert.equal(regA.ok, true);
  const barnaby = regA.world.crawlers['p-barnaby'];
  assert.equal(barnaby.race, 'Enhanced Goat');
  assert.equal(barnaby.favor, 0); // Animals start with 0 AI Favor
  assert.equal(barnaby.maxMana, 6);
  assert.ok(barnaby.attacks.some((a) => a.name === 'Slice Attack'));
  assert.ok(barnaby.attacks.some((a) => a.name === 'Dirt Clod'));
  assert.ok(barnaby.inventory.some((i) => i.itemId === 'mana-potion' && i.qty >= 5));
});

test('Safe Room heal countdown & feed tick registration + downsampleWavForRelay compacts 24kHz WAV under Firebase limit', () => {
  const catalog = buildWorldCatalog();
  let world = createWorld({ now: T0 });
  world = reduceWorld(world, { type: 'world/register', playerId: 'p1', pregenId: 'prepotente' }, { catalog, now: T0 }).world;
  world = reduceWorld(world, { type: 'world/move', playerId: 'p1', roomId: 'hallway' }, { catalog, now: T0 + 1000 }).world;
  world = reduceWorld(world, { type: 'world/move', playerId: 'p1', roomId: 'tutorial-guild' }, { catalog, now: T0 + 2000 }).world;
  world.crawlers.p1.hp = 14;
  world.crawlers.p1.mana = 3;

  // 5 minutes into safe room rest: 10m 00s left for HP (15m interval), 5m 00s left for Mana (10m interval)
  const st = safeRoomHealStatus(world.crawlers.p1, T0 + 2000 + 5 * 60 * 1000);
  assert.equal(st.inSafeRoom, true);
  assert.equal(st.hpPerTick, 2);
  assert.equal(st.hpIntervalMin, 15);
  assert.equal(st.hpCountdown, '10m 00s');
  assert.equal(st.manaCountdown, '5m 00s');

  // After 15 minutes: HP & Mana ticks fire AND register visibly in the crawler's feed
  const changed = applyWorldTimeTick(world, T0 + 2000 + SAFEROOM_HP_INTERVAL_MS);
  assert.equal(changed, true);
  assert.equal(world.crawlers.p1.hp, 16);
  assert.equal(world.crawlers.p1.mana, 4);
  const healEntry = world.crawlers.p1.feed.at(-1);
  assert.equal(healEntry.kind, 'heal');
  assert.match(healEntry.text, /\+2 HP/);
  assert.match(healEntry.text, /\+1 Mana/);

  // Build a synthetic 5-second 24 kHz 16-bit mono WAV (240,044 bytes -> way over 200 KB) and compact it for Firebase
  const samples = 24000 * 5;
  const wav = new Uint8Array(44 + samples * 2);
  const dv = new DataView(wav.buffer);
  const wStr = (p, s) => { for (let i = 0; i < s.length; i += 1) wav[p + i] = s.charCodeAt(i); };
  wStr(0, 'RIFF'); dv.setUint32(4, 36 + samples * 2, true); wStr(8, 'WAVE');
  wStr(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, 24000, true); dv.setUint32(28, 48000, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  wStr(36, 'data'); dv.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i += 1) dv.setInt16(44 + i * 2, Math.round(Math.sin(i * 0.1) * 12000), true);

  const compact = downsampleWavForRelay(wav, { maxBytes: 125000 });
  assert.ok(compact);
  assert.equal(compact.mime, 'audio/wav');
  assert.ok(compact.bytes.length <= 125000);
  assert.equal(String.fromCharCode(...compact.bytes.slice(0, 4)), 'RIFF');
  assert.ok(bytesToBase64(compact.bytes).length < 180000);
});

test('createOptimisticTracker applies instant optimistic move/equip, tracks in-flight attacks, reconciles on server seq, and rolls back on failure', () => {
  const catalog = buildWorldCatalog();
  let serverWorld = createWorld({ now: T0 });
  serverWorld = reduceWorld(serverWorld, { type: 'world/register', playerId: 'p1', pregenId: 'prepotente' }, { catalog, now: T0 }).world;
  const tracker = createOptimisticTracker();
  tracker.reconcile(serverWorld, { catalog, now: T0 });

  // Optimistic move immediately updates displayWorld roomId before Host responds!
  const subMove = tracker.submit({ type: 'world/move', playerId: 'p1', roomId: 'hallway' }, { catalog, now: T0 + 100 });
  assert.equal(subMove.displayWorld.crawlers.p1.roomId, 'hallway');
  assert.equal(tracker.isPending('world/move', 'hallway'), true);
  assert.match(subMove.entry.label, /Lichen-Lit Hallway/);

  // Unrelated seq bump (another crawler registers!) must NOT prematurely snap p1 back to staircase!
  const unrelatedSnap = reduceWorld(serverWorld, { type: 'world/register', playerId: 'p2', pregenId: 'carl' }, { catalog, now: T0 + 200 }).world;
  const afterUnrelated = tracker.reconcile(unrelatedSnap, { catalog, now: T0 + 220 });
  assert.equal(afterUnrelated.crawlers.p1.roomId, 'hallway', 'in-flight move must stay applied across unrelated server events');
  assert.equal(tracker.isPending('world/move', 'hallway'), true);

  // Stale out-of-order snapshot (older seq) must be ignored instead of snapping back!
  const afterStale = tracker.reconcile(serverWorld, { catalog, now: T0 + 250 });
  assert.equal(afterStale.crawlers.p1.roomId, 'hallway');

  // Reconciling with an updated serverWorld carrying p1's acknowledged reqId clears the pending move cleanly
  const hostAfterMove = reduceWorld(unrelatedSnap, subMove.action, { catalog, now: T0 + 300 }).world;
  assert.ok(hostAfterMove.ackedReqs.p1.includes(subMove.reqId));
  const reconciled = tracker.reconcile(hostAfterMove, { catalog, now: T0 + 350 });
  assert.equal(reconciled.crawlers.p1.roomId, 'hallway');
  assert.equal(tracker.list().length, 0);

  // Even AFTER confirmation, a delayed stale snapshot from earlier (seq < hostAfterMove.seq) must NEVER revert p1 to staircase!
  const afterLateStale = tracker.reconcile(serverWorld, { catalog, now: T0 + 380 });
  assert.equal(afterLateStale.crawlers.p1.roomId, 'hallway');

  // RNG action (world/attack) does NOT fake mob damage locally, but marks busy & describes weapon
  const mobId = hostAfterMove.rooms.hallway.mobs[0].id;
  const mobHpBefore = hostAfterMove.rooms.hallway.mobs[0].hp;
  const subAtk = tracker.submit({ type: 'world/attack', playerId: 'p1', mobId, attackIndex: 1 }, { catalog, now: T0 + 400, attackName: 'Deafening Scream' });
  assert.equal(subAtk.displayWorld.rooms.hallway.mobs[0].hp, mobHpBefore);
  assert.equal(tracker.isPending('world/attack', mobId), true);
  assert.equal(describePendingAction({ type: 'world/attack' }, { attackName: 'Deafening Scream' }), 'Attacking with Deafening Scream…');

  // Network failure cleanly removes pending intent & reverts optimistic state
  tracker.fail(subAtk.reqId, { catalog, now: T0 + 500 });
  assert.equal(tracker.isPending('world/attack', mobId), false);
});

test('Sealed use.healSlots/manaFull/spell-heal Free Quick Action, Opening Shot, Physical d20, AI Favor, Flee, Bopca Meal & Map Path Guidance', () => {
  const catalog = buildWorldCatalog({
    title: 'Floor One',
    items: [
      { id: 'healing-potion', name: 'Healing Potion', kind: 'consumable', usable: true, use: { healSlots: 5 }, text: 'Heal 5 health slots.' },
      { id: 'mana-potion', name: 'Mana Potion', kind: 'consumable', usable: true, use: { manaFull: true }, text: 'Full mana.' },
      { id: 'spell-heal', name: 'Heal (spell)', kind: 'spell', usable: true, use: { healSlots: 2, manaCost: 2, selfOnly: true }, text: 'Heal 2 health slots.' },
    ],
  });

  // Map direction & shortest-path guidance when clicking non-adjacent rooms
  assert.equal(shortestNextStep('hallway', 'bounty-alcove')?.id, 'tutorial-guild');
  assert.equal(directionLabel(getRoom('hallway'), getRoom('bookstore')), 'East');
  assert.equal(directionLabel(getRoom('hallway'), getRoom('food-stall')), 'South');

  let world = createWorld({ now: T0 });
  world = reduceWorld(world, { type: 'world/register', playerId: 'p1', pregenId: 'prepotente' }, { catalog, now: T0 }).world;
  world = reduceWorld(world, { type: 'world/move', playerId: 'p1', roomId: 'hallway' }, { catalog, now: T0 + 1000 }).world;
  world = reduceWorld(world, { type: 'world/move', playerId: 'p1', roomId: 'tutorial-guild' }, { catalog, now: T0 + 2000 }).world;
  // Give 30 HP crawler Healing Potion, Mana Potion, Heal spell, and Shortbow
  const me0 = world.crawlers.p1;
  me0.maxHp = 30;
  me0.hp = 10;
  me0.mana = 2;
  me0.maxMana = 6;
  me0.favor = 1;
  me0.inventory.push({ itemId: 'spell-heal', qty: 1, equipped: false });
  me0.inventory.push({ itemId: 'shortbow', qty: 1, equipped: true });

  // Digital text translates 5 health slots -> 50% HP (+15 HP) for a 30 HP crawler!
  const potDef = catalog.items.get('healing-potion');
  assert.equal(computeItemEffect(potDef, me0).healHp, 15);
  assert.match(formatDigitalItemText(potDef, me0), /50% HP \(\+15 HP\)/);

  // Move back into hallway (with living Goblin Scavenger) to test combat mechanics
  world = reduceWorld(world, { type: 'world/move', playerId: 'p1', roomId: 'hallway' }, { catalog, now: T0 + 3000 }).world;

  // Cast Heal (spell) in combat: heals 20% (+6 HP), costs 2 Mana, does NOT delete spell, Free Quick Action (still 2 actions!)
  const castHeal = reduceWorld(world, { type: 'world/use-item', playerId: 'p1', itemId: 'spell-heal' }, { catalog, now: T0 + 3100 });
  assert.equal(castHeal.ok, true);
  assert.equal(castHeal.world.crawlers.p1.hp, 16);
  assert.equal(castHeal.world.crawlers.p1.mana, 0);
  assert.equal(castHeal.world.crawlers.p1.combatActions, 2); // Free Quick Action!
  assert.ok(castHeal.world.crawlers.p1.inventory.some((x) => x.itemId === 'spell-heal')); // Spell NOT consumed!

  // Drink Mana Potion -> refills 100% Mana (to 6/6)
  const useMana = reduceWorld(castHeal.world, { type: 'world/use-item', playerId: 'p1', itemId: 'mana-potion' }, { catalog, now: T0 + 3200 });
  assert.equal(useMana.ok, true);
  assert.equal(useMana.world.crawlers.p1.mana, 6);

  // Spend 1 AI Favor -> +1 extra action this round!
  const fav = reduceWorld(useMana.world, { type: 'world/spend-favor', playerId: 'p1' }, { catalog, now: T0 + 3300 });
  assert.equal(fav.ok, true);
  assert.equal(fav.world.crawlers.p1.favor, 0);
  assert.equal(fav.world.crawlers.p1.combatActions, useMana.world.crawlers.p1.combatActions + 1);

  // Physical d20 Attack with Shortbow -> triggers Opening Shot (+2) and structured lastRollEvent with hitDie + dmgDice!
  const sheet = sheetCrawlerFromWorld(fav.world, 'p1', catalog);
  const bowIdx = sheet.attacks.findIndex((a) => /shortbow/i.test(a.name));
  assert.ok(bowIdx >= 0);
  const atk = reduceWorld(fav.world, { type: 'world/attack', playerId: 'p1', attackIndex: bowIdx, hitFace: 20 }, { catalog, now: T0 + 3400, rng: () => 4 });
  assert.equal(atk.ok, true);
  const ev = atk.world.crawlers.p1.lastRollEvent;
  assert.equal(ev.kind, 'attack');
  assert.equal(ev.hitDie.value, 20);
  assert.equal(ev.crit, true);
  assert.equal(ev.openingShot, true);
  assert.ok(ev.dmgDice.length >= 1);

  // Safe Room Bopca Bartender quick heal (5 Gold -> +50% HP & +50% Mana)
  world = reduceWorld(atk.world, { type: 'world/move', playerId: 'p1', roomId: 'tutorial-guild' }, { catalog, now: T0 + 4000 }).world;
  world.crawlers.p1.hp = 10;
  world.crawlers.p1.mana = 1;
  const goldBefore = world.crawlers.p1.gold;
  const meal = reduceWorld(world, { type: 'world/bopca-heal', playerId: 'p1' }, { catalog, now: T0 + 4100 });
  assert.equal(meal.ok, true);
  assert.equal(meal.world.crawlers.p1.gold, goldBefore - BOPCA_MEAL_COST);
  assert.equal(meal.world.crawlers.p1.hp, 25); // 10 + 15 (50% of 30)
  assert.equal(meal.world.crawlers.p1.mana, 4); // 1 + 3 (50% of 6)
});

test('Gemini Live TTS relay packing preserves exact 1.000x pitch & duration on 30-second audio (zero chipmunk speed-up)', () => {
  // Synthesize a 30-second 24 kHz 16-bit mono 440 Hz sine wave WAV (like a long Mordecai / Dungeon AI monologue)
  const srcRate = 24000;
  const durationSec = 30;
  const freqHz = 440;
  const srcFrames = srcRate * durationSec;
  const wav = new Uint8Array(44 + srcFrames * 2);
  const dv = new DataView(wav.buffer);
  const writeStr = (pos, s) => { for (let i = 0; i < s.length; i += 1) wav[pos + i] = s.charCodeAt(i); };
  writeStr(0, 'RIFF');
  dv.setUint32(4, 36 + srcFrames * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, srcRate, true);
  dv.setUint32(28, srcRate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  writeStr(36, 'data');
  dv.setUint32(40, srcFrames * 2, true);
  for (let i = 0; i < srcFrames; i += 1) {
    const v = Math.round(Math.sin(2 * Math.PI * freqHz * (i / srcRate)) * 20000);
    dv.setInt16(44 + i * 2, v, true);
  }

  // Multi-chunk 16 kHz 16-bit relay packing keeps ALL 30.00 seconds at exact 1.000x speed!
  const packed = packWavForRelayChunks(wav, { targetRate: 16000, maxChunkBytes: 120000 });
  assert.ok(packed);
  assert.equal(packed.sampleRate, 16000);
  assert.equal(packed.bits, 16);
  assert.equal(packed.durationSec, 30);
  assert.ok(packed.chunks.length === 8);
  for (const ch of packed.chunks) {
    assert.ok(ch.length < 170000, 'each chunk stays safely under Firebase 200 KB pub/ev/$id rule');
  }

  // Reassembled WAV has exact 16 kHz 16-bit header, 30.00s duration, and exact 440 Hz pitch (measured via zero-crossings!)
  const rebuilt = unpackWavFromRelayChunks(packed.chunks, packed.sampleRate);
  assert.ok(rebuilt);
  const rv = new DataView(rebuilt.buffer);
  const outRate = rv.getUint32(24, true);
  const outBits = rv.getUint16(34, true);
  const outDataBytes = rv.getUint32(40, true);
  assert.equal(outRate, 16000);
  assert.equal(outBits, 16);
  assert.equal(outDataBytes / 2 / outRate, 30);

  // Count rising zero-crossings in the first 1 second -> must match 440 Hz within ±2 Hz (NOT 880 Hz chipmunk!)
  let crossings = 0;
  let prev = rv.getInt16(44, true);
  for (let i = 1; i < outRate; i += 1) {
    const cur = rv.getInt16(44 + i * 2, true);
    if (prev <= 0 && cur > 0) crossings += 1;
    prev = cur;
  }
  assert.ok(Math.abs(crossings - freqHz) <= 2, `Expected ~${freqHz} Hz pitch, got ${crossings} Hz`);

  // Single-buffer downsampleWavForRelay also preserves exact 440 Hz pitch (never compresses time!)
  const single = downsampleWavForRelay(wav, { maxBytes: 125000 });
  assert.ok(single);
  const sv = new DataView(single.bytes.buffer);
  const sRate = sv.getUint32(24, true);
  let sCrossings = 0;
  let sPrev = sv.getInt16(44, true);
  for (let i = 1; i < sRate; i += 1) {
    const cur = sv.getInt16(44 + i * 2, true);
    if (sPrev <= 0 && cur > 0) sCrossings += 1;
    sPrev = cur;
  }
  assert.ok(Math.abs(sCrossings - freqHz) <= 2, `Single WAV pitch must remain ~${freqHz} Hz, got ${sCrossings} Hz`);
});

test('Anti-exploit cooldowns: POI retry lockout + AI Favor bypass, skill cooldowns & First Aid, combat disengage parting strike, prompt spam & potion waste guards', () => {
  const catalog = buildWorldCatalog();
  let world = createWorld({ now: T0 });
  world = reduceWorld(world, { type: 'world/register', playerId: 'p1', pregenId: 'prepotente' }, { catalog, now: T0 }).world;
  world = reduceWorld(world, { type: 'world/move', playerId: 'p1', roomId: 'hallway' }, { catalog, now: T0 + 1000 }).world;
  world = reduceWorld(world, { type: 'world/move', playerId: 'p1', roomId: 'bookstore' }, { catalog, now: T0 + 2000 }).world;

  // 1. Full-HP Healing Potion guard: refuses without consuming potion!
  const qtyBefore = world.crawlers.p1.inventory.find((x) => x.itemId === 'healing-potion')?.qty;
  const fullUse = reduceWorld(world, { type: 'world/use-item', playerId: 'p1', itemId: 'healing-potion' }, { catalog, now: T0 + 2500 });
  assert.equal(fullUse.ok, false);
  assert.match(fullUse.error, /already at full Health/i);
  assert.equal(world.crawlers.p1.inventory.find((x) => x.itemId === 'healing-potion')?.qty, qtyBefore);

  // 2. Failed POI search triggers 30-min cooldown (stops infinite bookcase re-rolling!)
  world = reduceWorld(world, { type: 'world/search', playerId: 'p1', poiId: 'hollow-bookcase' }, { catalog, now: T0 + 3000 }).world;
  assert.ok(world.crawlers.p1.pendingRoll);
  // Trying to send an AI prompt while a roll is pending is blocked!
  const blockedPrompt = reduceWorld(world, { type: 'world/prompt', playerId: 'p1', text: 'Check something else' }, { catalog, now: T0 + 3100 });
  assert.equal(blockedPrompt.ok, false);
  // Fail the bookcase check (roll 1)
  world = reduceWorld(world, { type: 'world/roll-resolve', playerId: 'p1', faces: [1] }, { catalog, now: T0 + 3200 }).world;
  assert.ok(world.crawlers.p1.poiCooldowns['hollow-bookcase'] === T0 + 3200 + POI_RETRY_COOLDOWN_MS);
  // Free immediate retry is blocked!
  const retryBlocked = reduceWorld(world, { type: 'world/search', playerId: 'p1', poiId: 'hollow-bookcase' }, { catalog, now: T0 + 5000 });
  assert.equal(retryBlocked.ok, false);
  assert.match(retryBlocked.error, /retry in/i);
  // Spending 1 AI Favor bypasses cooldown cleanly!
  const favorBefore = world.crawlers.p1.favor;
  const retryFavor = reduceWorld(world, { type: 'world/search', playerId: 'p1', poiId: 'hollow-bookcase', spendFavor: true }, { catalog, now: T0 + 6000 });
  assert.equal(retryFavor.ok, true);
  assert.equal(retryFavor.world.crawlers.p1.favor, favorBefore - 1);
  world = reduceWorld(retryFavor.world, { type: 'world/roll-resolve', playerId: 'p1', faces: [20] }, { catalog, now: T0 + 6500 }).world;
  assert.ok(world.crawlers.p1.searchedPois.includes('hollow-bookcase'));

  // 3. Skill cooldowns: Perception locks for 10m & ticks usedSkills; Rank 5 Powerful Strike drops 30h -> 10h
  assert.equal(cooldownRuleForSkill('Powerful Strike', 1).ms, 30 * 3600 * 1000);
  assert.equal(cooldownRuleForSkill('Powerful Strike', 5).ms, 10 * 3600 * 1000);
  const usePerc = reduceWorld(world, { type: 'world/use-skill', playerId: 'p1', skillName: 'Perception' }, { catalog, now: T0 + 10000 });
  assert.equal(usePerc.ok, true);
  world = usePerc.world;
  assert.ok(world.crawlers.p1.usedSkills.includes('Perception'));
  assert.ok(activeCooldownList(world.crawlers.p1, T0 + 11000).some((c) => c.label === 'Perception'));
  // Dismiss pending AI queue item and verify Perception STILL stays locked on 10m cooldown!
  world = reduceWorld(world, { type: 'world/ai-dismiss', queueId: world.aiQueue.at(-1).id }, { catalog, now: T0 + 12000 }).world;
  const spamPerc = reduceWorld(world, { type: 'world/use-skill', playerId: 'p1', skillName: 'Perception' }, { catalog, now: T0 + 13000 });
  assert.equal(spamPerc.ok, false);
  assert.match(spamPerc.error, /cooldown/i);

  // 4. AI prompt spacing cooldown (15s) blocks rapid spam
  world = reduceWorld(world, { type: 'world/prompt', playerId: 'p1', text: 'First prompt' }, { catalog, now: T0 + 20000 }).world;
  world = reduceWorld(world, { type: 'world/ai-apply', queueId: world.aiQueue.at(-1).id, crawlerId: 'p1', ruling: { decision: 'resolve', title: 'AI', narration: 'Noted.' } }, { catalog, now: T0 + 22000 }).world;
  const spamPrompt = reduceWorld(world, { type: 'world/prompt', playerId: 'p1', text: 'Fast spam' }, { catalog, now: T0 + 23000 });
  assert.equal(spamPrompt.ok, false);
  const okPrompt = reduceWorld(world, { type: 'world/prompt', playerId: 'p1', text: 'Thoughtful action' }, { catalog, now: T0 + 20000 + AI_PROMPT_COOLDOWN_MS + 100 });
  assert.equal(okPrompt.ok, true);
  // Second prompt while first is still pending is blocked!
  const dupPrompt = reduceWorld(okPrompt.world, { type: 'world/prompt', playerId: 'p1', text: 'Second prompt' }, { catalog, now: T0 + 55000 });
  assert.equal(dupPrompt.ok, false);
  world = reduceWorld(okPrompt.world, { type: 'world/ai-dismiss', queueId: okPrompt.world.aiQueue.at(-1).id }, { catalog, now: T0 + 56000 }).world;

  // 5. First Aid resolves mechanically (heals HP without AI queue call) and sets 15m cooldown
  world.crawlers.p1.hp = 10;
  world.crawlers.p1.skills.push({ name: 'First Aid', rank: 1, stat: 'int', type: 'Unopposed' }); // only skills a crawler has can be used
  const fa = reduceWorld(world, { type: 'world/use-skill', playerId: 'p1', skillName: 'First Aid' }, { catalog, now: T0 + 60000, rng: fixedRng(15) });
  assert.equal(fa.ok, true);
  assert.ok(fa.world.crawlers.p1.hp > 10);
  assert.equal(formatCooldown(65000), '1m 05s');
  world = fa.world;

  // 6. Mid-combat world/move anti-cheese: attacking a mob then walking out without Guard triggers a parting strike!
  const hpBeforeMove = world.crawlers.p1.hp;
  world = reduceWorld(world, { type: 'world/attack', playerId: 'p1', attackIndex: 0 }, { catalog, now: T0 + 70000, rng: fixedRng(2) }).world; // miss, still 1 action left
  const walkOut = reduceWorld(world, { type: 'world/move', playerId: 'p1', roomId: 'hallway' }, { catalog, now: T0 + 71000, rng: fixedRng(19) }); // mob hits parting strike!
  assert.equal(walkOut.ok, true);
  assert.equal(walkOut.world.crawlers.p1.roomId, 'hallway');
  assert.ok(walkOut.world.crawlers.p1.hp < hpBeforeMove, 'Walking out mid-combat without Guarding must suffer a parting strike');
});

test('Cross-device 4-digit PIN + Custom Crawler Blueprints (Play As-Is, survive world/reset & delete)', () => {
  const catalog = buildWorldCatalog();
  let world = createWorld({ now: T0 });
  const draft = {
    name: 'Jaybles',
    pronouns: 'he/him',
    kind: 'human',
    earlyClass: 'Dungeon Scout / Rogue',
    avatarColor: '#1d4ed8',
    blurb: 'Sharp-eyed floor scout.',
    crawlerNumber: '4,102,999',
    pin: '2468',
    backgrounds: {
      childhood: { option: 'street-kid', skills: ['Streetwise', 'Perception'] },
      adolescence: { option: 'athlete-teen', skills: ['Running', 'Endurance'] },
      career: { option: 'investigator-pro', skills: ['Investigation', 'Tactics'] },
      hobby: { option: 'camper-hobby', skills: ['Survival', 'Tracking'] },
    },
    stats: { method: 'array', values: { str: 5, int: 6, con: 4, dex: 3, cha: 2 } },
    combat: { id: 'bow', weaponLabel: 'Birch Recurve' },
    personal: { trauma: 'Fear of the dark', looseEnd: 'Never sent that letter', regret: 'Stayed quiet when I shouldn’t have', secret: {} },
    story: { outside: 'Walking the dog in the rain.', party: 'Looking for allies.' },
    kit: 'outdoorsy',
    custom: {},
  };

  // Register custom crawler -> automatically saves blueprint (with PIN stripped!) & sets crawler PIN
  const r1 = reduceWorld(world, { type: 'world/register', playerId: 'p-jb', draft }, { catalog, now: T0 });
  assert.equal(r1.ok, true);
  world = r1.world;
  assert.equal(world.crawlers['p-jb'].pin, '2468');
  assert.equal(world.blueprints.length, 1);
  assert.equal(world.blueprints[0].name, 'Jaybles');
  assert.equal(world.blueprints[0].draft.pin, undefined, 'Blueprint must never leak personal PIN');

  // Update & clear PIN via world/set-pin
  assert.equal(reduceWorld(world, { type: 'world/set-pin', playerId: 'p-jb', pin: '12' }, { catalog, now: T0 + 500 }).ok, false);
  world = reduceWorld(world, { type: 'world/set-pin', playerId: 'p-jb', pin: '9876' }, { catalog, now: T0 + 600 }).world;
  assert.equal(world.crawlers['p-jb'].pin, '9876');

  // Reset 6-day world -> preserves saved Custom Crawler Blueprints!
  world = reduceWorld(world, { type: 'world/reset' }, { catalog, now: T0 + 1000 }).world;
  assert.equal(Object.keys(world.crawlers).length, 0);
  assert.equal(world.blueprints.length, 1);

  // Another player joins using that Blueprint As-Is with a custom name!
  const bpId = world.blueprints[0].id;
  const r2 = reduceWorld(world, { type: 'world/register', playerId: 'p-friend', blueprintId: bpId, name: 'Jaybles Jr' }, { catalog, now: T0 + 2000 });
  assert.equal(r2.ok, true);
  assert.equal(r2.world.crawlers['p-friend'].name, 'Jaybles Jr');
  assert.ok(r2.world.crawlers['p-friend'].skills.some((s) => s.name === 'Perception'));
  assert.ok(r2.world.crawlers['p-friend'].attacks.some((a) => /Birch Recurve|Bow/i.test(a.name)));

  // Host can delete a blueprint cleanly
  const rDel = reduceWorld(r2.world, { type: 'world/delete-blueprint', blueprintId: bpId }, { catalog, now: T0 + 3000 });
  assert.equal(rDel.ok, true);
  assert.equal(rDel.world.blueprints.length, 0);
});
