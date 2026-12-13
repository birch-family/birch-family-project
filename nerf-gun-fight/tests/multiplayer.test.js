import test from 'node:test';
import assert from 'node:assert/strict';

import {
  generateRoomCode,
  normalizeRoomCode,
  sanitizePlayerName,
  buildJoinUrl,
  buildMatchRoster,
  packWorldSnapshot,
  sanitizeInputPacket,
} from '../js/net-protocol.js';
import { APP_VERSION, normalizeDbUrl } from '../js/net-config.js';
import { REPO_VERSION } from '../../shared/version.js';
import { NetDebugLog } from '../js/net-debug.js';
import { applyTreeMutation } from '../js/net-transport.js';
import {
  clipIdForKickoff,
  clipIdForKeyPlay,
  clipIdForZoneEvent,
  clipIdForMatchEnd,
} from '../js/announcer-voice.js';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeDirectorCamera,
  ReplayRingBuffer,
  ReplayPlayer,
  KeyPlayTracker,
} from '../js/announcer-core.js';

test('room code generation and normalization', () => {
  const code = generateRoomCode(() => 0);
  assert.equal(code.length, 4);
  assert.match(code, /^[A-Z0-9]{4}$/);
  assert.equal(normalizeRoomCode(' ab-9z!extra '), 'AB9Z');
  assert.equal(sanitizePlayerName('   Blaze   Kid   '), 'Blaze Kid');
  assert.equal(sanitizePlayerName('   ', 'Fallback'), 'Fallback');
});

test('Firebase RTDB URL normalization and app version', () => {
  assert.equal(APP_VERSION, REPO_VERSION);
  assert.equal(
    normalizeDbUrl('https://my-family-rtdb.firebaseio.com/'),
    'https://my-family-rtdb.firebaseio.com'
  );
  assert.equal(
    normalizeDbUrl('my-app-default-rtdb.europe-west1.firebasedatabase.app'),
    'https://my-app-default-rtdb.europe-west1.firebasedatabase.app'
  );
  assert.equal(normalizeDbUrl('https://example.com'), '');
  assert.equal(normalizeDbUrl(''), '');
});

test('join URL builder handles live, override, and demo modes', () => {
  const live = buildJoinUrl({
    origin: 'https://birch-family.github.io',
    pathname: '/birch-family-project/nerf-gun-fight/tv.html',
    roomCode: 'k7m2',
  });
  assert.equal(live, 'https://birch-family.github.io/birch-family-project/nerf-gun-fight/play.html?room=K7M2');

  const demo = buildJoinUrl({
    origin: 'http://127.0.0.1:8080',
    pathname: '/nerf-gun-fight/tv.html',
    roomCode: 'abcd',
    demo: true,
    version: 'v0.3.1',
  });
  assert.equal(demo, 'http://127.0.0.1:8080/nerf-gun-fight/play.html?room=ABCD&demo=1&v=0.3.1');
});

test('buildMatchRoster balances Squad 3v3 and fills empty slots with bots', () => {
  const humans = [
    { id: 'p1', name: 'Alex', teamPref: 'blue', joinedAt: 1 },
    { id: 'p2', name: 'Sam', teamPref: 'auto', joinedAt: 2 },
  ];
  const filled = buildMatchRoster({ mode: 'squad', humans, fillBots: true });
  const blue = filled.filter((s) => s.team === 'blue');
  const orange = filled.filter((s) => s.team === 'orange');
  assert.equal(blue.length, 3);
  assert.equal(orange.length, 3);
  assert.equal(filled.find((s) => s.id === 'p1').team, 'blue');
  assert.equal(filled.find((s) => s.id === 'p2').team, 'orange');

  const noBots = buildMatchRoster({ mode: 'squad', humans, fillBots: false });
  assert.equal(noBots.length, 2);
});

test('buildMatchRoster places all humans together in Co-op Waves and separately in FFA', () => {
  const humans = [
    { id: 'p1', name: 'Alex', color: '#0095ff', joinedAt: 1 },
    { id: 'p2', name: 'Sam', color: '#22c55e', joinedAt: 2 },
  ];

  const coop = buildMatchRoster({ mode: 'waves', humans, fillBots: true });
  assert.equal(coop.length, 2);
  assert.ok(coop.every((s) => s.team === 'blue' && s.isHuman));

  const exhibition = buildMatchRoster({ mode: 'waves', humans: [], fillBots: true });
  assert.equal(exhibition.length, 2);
  assert.ok(exhibition.every((s) => s.team === 'blue' && !s.isHuman));

  const ffa = buildMatchRoster({ mode: 'ffa', humans, fillBots: true });
  assert.equal(ffa.length, 6);
  assert.equal(new Set(ffa.map((s) => s.team)).size, 6);
});

test('sanitizeInputPacket clamps diagonal movement and invalid values', () => {
  const clean = sanitizeInputPacket({ mx: 3, my: 4, ang: 1.5, fire: 1, dash: 2, swap: 3 });
  assert.ok(Math.abs(Math.hypot(clean.mx, clean.my) - 1) < 1e-6);
  assert.equal(clean.fire, true);
  assert.equal(clean.dash, 2);
  assert.equal(clean.swap, 3);

  const bad = sanitizeInputPacket({ mx: NaN, my: Infinity, ang: 'nope' });
  assert.equal(bad.mx, 0);
  assert.equal(bad.my, 0);
  assert.equal(bad.ang, 0);
});

test('packWorldSnapshot compacts fighters, darts, bombs, pickups, and destructible boxes', () => {
  const fakeGame = {
    time: 12.345,
    state: 'playing',
    selectedMode: 'squad',
    selectedMap: 'livingroom',
    matchTimer: 99.8,
    blueScore: 4,
    orangeScore: 3,
    scoreLimit: 15,
    waveNumber: 1,
    fighters: [
      {
        id: 'p1', name: 'Alex', team: 'blue', color: '#0095ff', isHuman: true, isBoss: false,
        alive: true, x: 100.24, y: 200.78, vx: 120, vy: -40, angle: 0.555,
        hp: 88.2, maxHp: 100, shield: 20, maxShield: 50, activeSlot: 0,
        currentWeapon: { mag: 60, reserve: 140 }, isReloading: false, reloadTimer: 0, reloadDuration: 1,
        dashCooldown: 0.4, bombCooldown: 2.1, overdriveTimer: 0, invulnTimer: 0, hitFlashTimer: 0,
        recoilOffset: 1.2, barrelSpin: 0.5, walkPhase: 1.2, respawnTimer: 0,
        tags: 3, deaths: 1, damageDealt: 320.4, dartsScavenged: 5, streak: 2,
      },
    ],
    darts: [{ x: 150, y: 210, vx: 900, vy: 0, angle: 0, radius: 4.5, length: 17, color: '#ff6b00', tipColor: '#ffd000' }],
    bombs: [{ x: 300, y: 400, progress: 0.5 }],
    pickups: [{ x: 960, y: 660, type: 'shield', label: '+ARMOR', color: '#38bdf8' }],
    obstacles: [
      { x: 10, y: 20, w: 50, h: 50, type: 'wall', hp: 9999, maxHp: 9999 },
      { x: 600, y: 330, w: 92, h: 92, type: 'box', hp: 45, maxHp: 90 },
    ],
    floorDarts: [{ x: 50, y: 60, angle: 0.2, color: '#ff6b00', tipColor: '#ffd000' }],
  };

  const snap = packWorldSnapshot(fakeGame, 7);
  assert.equal(snap.seq, 7);
  assert.equal(snap.f.length, 1);
  assert.equal(snap.f[0].id, 'p1');
  assert.equal(snap.f[0].st, 2);
  assert.equal(snap.d.length, 1);
  assert.equal(snap.bx.length, 1);
  assert.deepEqual(snap.bx[0], [600, 330, 45, 90]);
});

test('computeDirectorCamera fits arena in full mode and zooms onto hotspots in director mode', () => {
  const full = computeDirectorCamera({
    fighters: [{ alive: true, isHuman: true, x: 300, y: 300 }],
    worldW: 1920,
    worldH: 1320,
    viewportW: 1280,
    viewportH: 720,
    cameraMode: 'full',
  });
  assert.equal(full.x, 960);
  assert.equal(full.y, 660);

  const zoomed = computeDirectorCamera({
    fighters: [{ alive: true, isHuman: true, x: 900, y: 600 }],
    worldW: 1920,
    worldH: 1320,
    viewportW: 1280,
    viewportH: 720,
    hotspot: { x: 900, y: 600, timer: 2.0, zoomBoost: 1.35 },
    cameraMode: 'director',
  });
  assert.ok(zoomed.zoom > full.zoom);
});

test('ReplayRingBuffer wraps cleanly and ReplayPlayer advances in slow motion', () => {
  const buf = new ReplayRingBuffer(12);
  for (let i = 0; i < 20; i += 1) {
    buf.push({ time: i * 0.2, fighters: [{ id: 'p1', alive: true, x: 100 + i * 20, y: 300 }] });
  }
  const all = buf.getAllChronological();
  assert.equal(all.length, 12);
  assert.ok(all[0].time < all[all.length - 1].time);

  const clip = buf.extractClip({ focusFighterId: 'p1', focusX: 400, focusY: 300, badge: 'DOUBLE TAG' }, 1.0);
  assert.ok(clip && clip.frames.length >= 2);

  const player = new ReplayPlayer();
  player.start(clip, { speed: 0.5, looping: false });
  assert.equal(player.active, true);
  const s1 = player.step(0.4);
  assert.ok(s1 && s1.progress > 0 && s1.progress < 1);
  // Step past end
  const sEnd = player.step(10);
  assert.equal(sEnd, null);
  assert.equal(player.active, false);
});

test('KeyPlayTracker detects Double Tag, Mega Snipe, Dart Bomb, and selects Play of the Game', () => {
  const tracker = new KeyPlayTracker({ pipCooldownSec: 8, aftermathDelaySec: 0.5 });
  const buf = new ReplayRingBuffer(60);
  for (let i = 0; i < 30; i += 1) {
    buf.push({ time: i * 0.1, fighters: [] });
  }

  const alex = { id: 'p1', name: 'Alex', isHuman: true, x: 200, y: 400, hp: 90, streak: 1 };
  const bot1 = { id: 'b1', name: 'DartVader', isHuman: false, isBoss: false, x: 800, y: 400 };
  const bot2 = { id: 'b2', name: 'FoamNinja', isHuman: false, isBoss: false, x: 320, y: 420 };

  // Long-range MegaLance snipe triggers a Key Play
  const r1 = tracker.recordTag({ time: 1.0, attacker: alex, victim: bot1, weaponId: 'mega', distance: 600 });
  assert.equal(r1.keyPlay.badge, 'MEGA SNIPE');

  // Second tag within 4.5s upgrades to DOUBLE TAG (higher score)
  alex.streak = 2;
  const r2 = tracker.recordTag({ time: 2.0, attacker: alex, victim: bot2, weaponId: 'rapid', distance: 150 });
  assert.equal(r2.keyPlay.badge, 'DOUBLE TAG');

  // Aftermath delay completes -> PiP clip extracted
  const pipClip = tracker.pollReplay(2.6, buf);
  assert.ok(pipClip);
  assert.equal(pipClip.badge, 'DOUBLE TAG');

  // Play of the Game returns the highest-scoring highlight
  const potg = tracker.finalizePlayOfTheGame(buf, 'BLUE WINS');
  assert.ok(potg);
  assert.equal(potg.badge, 'DOUBLE TAG');
});

test('applyTreeMutation handles nested Firebase SSE put, patch, and delete cleanly', () => {
  let tree = applyTreeMutation(null, '/', { players: { p1: { name: 'Alex', ready: false } } }, false);
  tree = applyTreeMutation(tree, '/players/p1', { ready: true }, true);
  assert.equal(tree.players.p1.name, 'Alex');
  assert.equal(tree.players.p1.ready, true);

  tree = applyTreeMutation(tree, '/players/p2', { name: 'Sam', ready: false }, false);
  assert.equal(Object.keys(tree.players).length, 2);

  tree = applyTreeMutation(tree, '/players/p1', null, false);
  assert.equal(tree.players.p1, undefined);
  assert.equal(tree.players.p2.name, 'Sam');
});

test('NetDebugLog keeps bounded ring entries and formats copyable diagnostics', () => {
  const log = new NetDebugLog('tv-host', 3);
  log.info('a', 'one');
  log.warn('b', 'two');
  log.err('c', 'three');
  log.info('d', 'four');
  assert.equal(log.entries.length, 3);
  assert.equal(log.entries[0].tag, 'b');
  const text = log.formatText({ room: 'ABCD' });
  assert.match(text, /room: ABCD/);
  assert.match(text, /\[ERR\] c — three/);
});

test('announcer voice clip mapping covers key plays, zones, kickoffs, and valid WAV files exist', () => {
  assert.equal(clipIdForKickoff('zones'), 'kickoff-zones');
  assert.equal(clipIdForKickoff('waves'), 'kickoff-waves');
  assert.equal(clipIdForKickoff('squad'), 'kickoff');

  assert.equal(clipIdForKeyPlay({ badge: 'DOUBLE TAG' }), 'double-tag');
  assert.equal(clipIdForKeyPlay({ badge: 'MEGA SNIPE' }), 'mega-snipe');
  assert.equal(clipIdForKeyPlay({ badge: 'ZONE B DEFENDER' }), 'zone-defender');
  assert.equal(clipIdForKeyPlay({ badge: '4x STREAK' }), 'streak');

  assert.equal(clipIdForZoneEvent({ type: 'captured', team: 'blue', zoneId: 'B' }), 'zone-blue-b');
  assert.equal(clipIdForZoneEvent({ type: 'triple_cap', team: 'orange' }), 'triple-cap-orange');
  assert.equal(clipIdForZoneEvent({ type: 'fortified' }), 'zone-fortified');

  assert.equal(clipIdForMatchEnd({ winningTeam: 'blue' }), 'blue-wins');
  assert.equal(clipIdForMatchEnd({ winningTeam: 'orange' }), 'orange-wins');

  // Verify core studio WAV clips are present with valid RIFF headers
  const audioDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'audio');
  for (const id of ['kickoff', 'kickoff-zones', 'double-tag', 'mega-snipe', 'zone-blue-b', 'potg', 'instant-replay', 'blue-wins']) {
    const file = join(audioDir, `${id}.wav`);
    assert.equal(existsSync(file), true, `missing ${id}.wav`);
    const header = readFileSync(file).subarray(0, 4).toString('ascii');
    assert.equal(header, 'RIFF', `${id}.wav should have a RIFF WAV header`);
  }
});

test('all HTML pages, scripts, CSS, and importmaps stay version-synced to prevent browser cache skew', () => {
  const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
  const bareVer = APP_VERSION.replace(/^v/i, '');
  const expectedQs = `?v=${bareVer}`;

  // zones-bridge.js sets window.NERF.VERSION from the master shared/version.js
  const bridgeSrc = readFileSync(join(appDir, 'js', 'zones-bridge.js'), 'utf8');
  assert.match(bridgeSrc, /from\s+['"]\.\.\/\.\.\/shared\/version\.js['"]/);
  assert.match(bridgeSrc, /window\.NERF\.VERSION\s*=\s*REPO_VERSION/);

  // Helper to collect transitive relative JS imports starting from a js/<entry>
  const collectImports = (entryRel, seen = new Set()) => {
    const src = readFileSync(join(appDir, entryRel), 'utf8');
    for (const m of src.matchAll(/from\s+['"](\.\/[^'"]+\.js)['"]/g)) {
      const modKey = `./js/${m[1].slice(2)}`;
      if (!seen.has(modKey)) {
        seen.add(modKey);
        collectImports(`js/${m[1].slice(2)}`, seen);
      }
    }
    return seen;
  };

  for (const [page, entryModules] of [
    ['index.html', ['js/zones-bridge.js']],
    ['tv.html', ['js/tv.js', 'js/zones-bridge.js']],
    ['play.html', ['js/play.js']],
  ]) {
    const html = readFileSync(join(appDir, page), 'utf8');

    // Version pill matches APP_VERSION
    assert.ok(
      html.includes(`>${APP_VERSION}<`),
      `${page} is missing version pill text ${APP_VERSION}`
    );

    // Every local stylesheet & script inside nerf-gun-fight/ carries ?v=<bareVer>
    for (const m of html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)) {
      if (m[1].startsWith('../') || m[1].startsWith('http')) continue;
      assert.ok(m[1].endsWith(expectedQs), `${page} stylesheet ${m[1]} must end with ${expectedQs}`);
    }
    for (const m of html.matchAll(/<script[^>]+src="([^"]+)"/g)) {
      if (m[1].startsWith('../') || m[1].startsWith('http')) continue;
      assert.ok(m[1].endsWith(expectedQs), `${page} script ${m[1]} must end with ${expectedQs}`);
    }

    // Importmap covers shared/version.js and every transitive ES module imported by this page's entry modules
    const mapMatch = html.match(/<script\s+type="importmap">\s*([\s\S]*?)\s*<\/script>/);
    assert.ok(mapMatch, `${page} must include a <script type="importmap">`);
    const importMap = JSON.parse(mapMatch[1]);
    assert.equal(
      importMap.imports?.['../shared/version.js'],
      `../shared/version.js${expectedQs}`,
      `${page} importmap must map ../shared/version.js -> ../shared/version.js${expectedQs}`
    );
    for (const entry of entryModules) {
      for (const modKey of collectImports(entry)) {
        assert.equal(
          importMap.imports?.[modKey],
          `${modKey}${expectedQs}`,
          `${page} importmap must map ${modKey} -> ${modKey}${expectedQs}`
        );
      }
    }
  }

  // Player page clearly identifies itself as a player controller rather than an ambiguous Back link
  const playHtml = readFileSync(join(appDir, 'play.html'), 'utf8');
  assert.ok(playHtml.includes('player-role-badge'), 'play.html should show a clear player role badge');
  assert.ok(!playHtml.includes('&larr; Back</a>'), 'play.html should not have an ambiguous Back link into Solo/Host menu');
});
