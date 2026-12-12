import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getHoldTier,
  createZones,
  stepZones,
  pickBotZoneTarget,
  findZoneAtPoint,
  packZones,
  applyPackedZones,
} from '../js/zones-core.js';
import { KeyPlayTracker } from '../js/announcer-core.js';

const SAMPLE_SPECS = [
  { id: 'A', x: 740, y: 880, r: 125 },
  { id: 'B', x: 1320, y: 880, r: 135 },
  { id: 'C', x: 1900, y: 880, r: 125 },
];

test('hold tiers escalate from 1x to 1.5x at 15s and 2x at 35s', () => {
  assert.deepEqual(getHoldTier(0), { tier: 1, mult: 1.0, label: '1×' });
  assert.deepEqual(getHoldTier(14.9), { tier: 1, mult: 1.0, label: '1×' });
  assert.deepEqual(getHoldTier(15), { tier: 2, mult: 1.5, label: '1.5×' });
  assert.deepEqual(getHoldTier(35), { tier: 3, mult: 2.0, label: '2×' });
});

test('standing in a zone captures it, teammates speed it up, and contesting pauses capture', () => {
  const zones = createZones(SAMPLE_SPECS);
  const blue1 = { id: 'b1', team: 'blue', alive: true, x: 740, y: 880 };
  const blue2 = { id: 'b2', team: 'blue', alive: true, x: 750, y: 880 };
  const orange1 = { id: 'o1', team: 'orange', alive: true, x: 745, y: 885 };

  // Contested: progress stays at 0
  const contestedRes = stepZones(zones, [blue1, orange1], 1.0);
  assert.equal(zones[0].contested, true);
  assert.equal(zones[0].progress, 0);
  assert.equal(contestedRes.events.length, 0);

  // Two blue teammates capture faster than 1 (under 2.6 seconds total)
  let captured = false;
  for (let i = 0; i < 26; i += 1) {
    const r = stepZones(zones, [blue1, blue2], 0.1);
    if (r.events.some((e) => e.type === 'captured' && e.zoneId === 'A' && e.team === 'blue')) {
      captured = true;
    }
  }
  assert.equal(captured, true);
  assert.equal(zones[0].owner, 'blue');
  assert.equal(zones[0].progress, 1);
});

test('longer zone holds award higher point rates and triple-cap adds domination bonus', () => {
  const zones = createZones(SAMPLE_SPECS);
  zones[0].owner = 'blue';
  zones[0].progress = 1;
  zones[0].holdSeconds = 5;

  const r1 = stepZones(zones, [], 1.0);
  assert.ok(Math.abs(r1.blueDelta - 1.0) < 1e-6);

  zones[0].holdSeconds = 20;
  const r2 = stepZones(zones, [], 1.0);
  assert.ok(Math.abs(r2.blueDelta - 1.5) < 1e-6);

  zones[0].holdSeconds = 34.5;
  zones[0].holdTier = 2;
  const r3 = stepZones(zones, [], 1.0);
  assert.ok(Math.abs(r3.blueDelta - 2.0) < 1e-6);
  assert.ok(r3.events.some((e) => e.type === 'fortified' && e.zoneId === 'A'));

  // Triple cap: all 3 owned at tier 1 -> 3 * 1.0 + 1.0 bonus = 4.0 pts/sec
  zones.forEach((z) => { z.owner = 'blue'; z.progress = 1; z.holdSeconds = 1; z.holdTier = 1; });
  const rTriple = stepZones(zones, [], 1.0);
  assert.ok(Math.abs(rTriple.blueDelta - 4.0) < 1e-6);
});

test('enemy standing in an owned zone neutralizes then flips it and resets hold timer', () => {
  const zones = createZones(SAMPLE_SPECS);
  zones[1].owner = 'blue';
  zones[1].progress = 1;
  zones[1].holdSeconds = 40;
  zones[1].holdTier = 3;

  const orange = { id: 'o1', team: 'orange', alive: true, x: 1320, y: 880 };
  const types = [];
  for (let i = 0; i < 80; i += 1) {
    const r = stepZones(zones, [orange], 0.1);
    r.events.forEach((e) => types.push(`${e.type}:${e.zoneId}:${e.team || e.by}`));
  }
  assert.ok(types.includes('neutralized:B:orange'));
  assert.ok(types.includes('captured:B:orange'));
  assert.equal(zones[1].owner, 'orange');
  assert.equal(zones[1].holdTier, 1);
});

test('pickBotZoneTarget defends contested friendly zones and spreads bots across objectives', () => {
  const zones = createZones(SAMPLE_SPECS);
  zones[0].owner = 'blue';
  zones[0].contested = true;
  zones[1].owner = 'orange';
  zones[1].holdTier = 3;
  zones[2].owner = 'orange';

  const bot = { id: 'b1', team: 'blue', alive: true, x: 820, y: 880, aiZoneId: null };
  const target = pickBotZoneTarget(bot, zones, [bot]);
  assert.equal(target.id, 'A'); // Defend nearby contested friendly zone first

  // If 2 allies are already on A and A is safe, bot pushes enemy fortified B
  zones[0].contested = false;
  const ally1 = { id: 'b2', team: 'blue', alive: true, x: 740, y: 880, aiZoneId: 'A' };
  const ally2 = { id: 'b3', team: 'blue', alive: true, x: 760, y: 880, aiZoneId: 'A' };
  const nextTarget = pickBotZoneTarget(bot, zones, [bot, ally1, ally2]);
  assert.equal(nextTarget.id, 'B');
});

test('packZones and applyPackedZones round-trip cleanly and findZoneAtPoint detects zone hits', () => {
  const zones = createZones(SAMPLE_SPECS);
  zones[0].owner = 'blue';
  zones[0].progress = 1;
  zones[0].holdTier = 2;
  zones[1].contested = true;
  zones[1].progress = 0.45;

  const packed = packZones(zones);
  const copy = createZones(SAMPLE_SPECS);
  applyPackedZones(copy, packed);
  assert.equal(copy[0].owner, 'blue');
  assert.equal(copy[0].holdTier, 2);
  assert.equal(copy[1].contested, true);
  assert.equal(copy[1].progress, 0.45);

  assert.equal(findZoneAtPoint(zones, 1330, 890)?.id, 'B');
  assert.equal(findZoneAtPoint(zones, 100, 100), null);

  const kp = new KeyPlayTracker();
  const res = kp.recordTag({
    time: 5,
    attacker: { id: 'p1', name: 'Alex', isHuman: true, x: 1320, y: 880, hp: 80, streak: 1 },
    victim: { id: 'o1', name: 'Bot', isHuman: false, isBoss: false, x: 1340, y: 880 },
    zoneId: 'B',
  });
  assert.equal(res.keyPlay.badge, 'ZONE B DEFENDER');
});
