#!/usr/bin/env node
// How much Firebase download a Foam Blitz match costs when phones fall back to the cloud.
//
// Runs the real host simulation headless (bots plus simulated phone players who move and fire),
// packs a snapshot at the rate the TV sends one through Firebase, and records every event the TV
// would mirror there. Prints sizes and what an hour of play costs against the Spark plan's
// 10 GB/month download allowance. No browser, no network.
//
//   node nerf-gun-fight/tools/measure-net.mjs [--seconds 120] [--humans 4]

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { deflateRawSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const js = (f) => join(here, '..', 'js', f);
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? Number(process.argv[i + 1]) : fallback;
};
const SECONDS = arg('seconds', 120);
const HUMANS = arg('humans', 4);

// The classic (non-module) game scripts expect a browser `window`.
globalThis.window = { NERF: {} };
for (const f of ['constants.js', 'entities.js', 'ai.js']) vm.runInThisContext(readFileSync(js(f), 'utf8'), { filename: f });
const zones = await import(js('zones-core.js'));
window.NERF.ZONES = zones;
const { HostSimulation } = await import(js('host-sim.js'));
const { packWorldSnapshot } = await import(js('net-protocol.js'));

// Deterministic randomness so runs compare.
let seed = 12345;
Math.random = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

const bytes = (s) => Buffer.byteLength(s);
const stats = (list) => {
  const s = [...list].sort((a, b) => a - b);
  const avg = s.reduce((a, b) => a + b, 0) / (s.length || 1);
  return { avg: Math.round(avg), p95: s[Math.floor(s.length * 0.95)] || 0, max: s[s.length - 1] || 0 };
};

// The TV calls broadcastState at 25 Hz and pushes to Firebase only if >= 85 ms passed, so every
// third call: 25 / 3 = 8.33 pushes a second.
const NET_HZ = 25;
const CLOUD_EVERY = 3;
const pushesPerSec = NET_HZ / CLOUD_EVERY;

function run(mode) {
  const events = [];
  const sim = new HostSimulation({
    onTag: (info) => {
      if (info.attacker && info.victim && info.attacker.id !== info.victim.id) {
        events.push({ type: 'tagFeed', text: `${info.attacker.name} tagged ${info.victim.name}!`, attackerId: info.attacker.id, victimId: info.victim.id });
      }
    },
    onSfx: (sfx) => {
      // What tv.js handleSimSfx mirrors to every phone (all of them before; only the cloud subset now).
      if (sfx.sfx === 'bomb' || sfx.sfx === 'pickup' || sfx.sfx === 'hit' || sfx.sfx === 'dash') events.push({ type: 'sfx', ...sfx });
    },
  });
  const humans = Array.from({ length: HUMANS }, (_, i) => ({ id: `p_test${i}`, name: `Kid${i + 1}`, joinedAt: i, teamPref: 'auto' }));
  sim.startMatch({ mode, map: 'livingroom', diff: 'normal', fillBots: true, humans });
  sim.state = 'playing';

  const dt = 1 / 60;
  const snaps = [];
  let netAccum = 0;
  let calls = 0;
  let seq = 0;
  let tap = 0;
  for (let t = 0; t < SECONDS && sim.state === 'playing'; t += dt) {
    for (let i = 0; i < humans.length; i += 1) {
      const a = t * 0.7 + i * 1.7;
      if (Math.random() < 0.02) tap += 1;
      sim.setPlayerInput(humans[i].id, { mx: Math.cos(a), my: Math.sin(a * 1.3), ang: a * 2, fire: Math.random() < 0.6, tap, dash: Math.floor(t / 4), bomb: Math.floor(t / 9), reload: 0, swap: -1, seq: Math.floor(t * 60) });
    }
    sim.step(dt);
    netAccum += dt;
    if (netAccum >= 1 / NET_HZ) {
      netAccum = 0;
      seq += 1;
      calls += 1;
      if (calls % CLOUD_EVERY === 0) snaps.push(JSON.stringify(packWorldSnapshot(sim, seq)));
    }
  }
  const played = snaps.length / pushesPerSec;
  const ev = events.map((e) => JSON.stringify({ ...e, id: 1, t: Date.now() }));
  return {
    mode,
    played,
    raw: stats(snaps.map(bytes)),
    deflated: stats(snaps.map((s) => deflateRawSync(s).length)),
    eventsPerSec: ev.length / played,
    eventBytesPerSec: ev.reduce((a, s) => a + bytes(s), 0) / played,
  };
}

// Firebase's server-sent events wrap each change: `event: put\ndata: {"path":"/state","data":…}\n\n`
const SSE_WRAP = 45;
const INPUT_BYTES = 130; // a phone's input packet as JSON
const INPUTS_PER_SEC = 1000 / 75; // phones send cloud input at most every 75 ms
const MB = 1e6;
const BUDGET_DAY = 10e9 / 30;
const b64 = (n) => Math.ceil(n / 3) * 4;

/**
 * Firebase download for an hour with `cloud` of the HUMANS phones on cloud fallback (the rest on
 * P2P). Old: every phone's /down stream carried the state; the TV got its state writes echoed
 * back; phones got their input writes echoed back; events always went through Firebase.
 * New: only cloud phones stream (deflated) state; no echoes; events only while a phone needs them.
 */
function hourCost(r, cloud) {
  const sec = 3600;
  const stateOld = (r.raw.avg + SSE_WRAP) * pushesPerSec * sec;
  const stateNew = (b64(r.deflated.avg) + 20 + SSE_WRAP) * pushesPerSec * sec;
  const events = (r.eventBytesPerSec + r.eventsPerSec * SSE_WRAP) * sec;
  const inputs = (INPUT_BYTES + SSE_WRAP) * INPUTS_PER_SEC * sec; // what the TV downloads per cloud phone
  const inputEcho = INPUT_BYTES * INPUTS_PER_SEC * sec;
  const old = (cloud ? stateOld * (HUMANS + 1) : 0) + events * HUMANS + cloud * (inputs + inputEcho);
  const now = stateNew * cloud + (cloud ? events * HUMANS : 0) + cloud * inputs;
  return { old, now };
}

console.log(`Foam Blitz cloud-fallback cost (${HUMANS} phone players + bots, ${SECONDS}s per mode, ${pushesPerSec.toFixed(2)} state pushes/s)\n`);
for (const mode of ['squad', 'ffa', 'waves', 'zones']) {
  const r = run(mode);
  console.log(`${mode.padEnd(6)} snapshot ${r.raw.avg} B avg, ${r.raw.p95} B p95, ${r.raw.max} B max; deflated ${r.deflated.avg} B (${b64(r.deflated.avg)} B as base64, ${Math.round((100 * b64(r.deflated.avg)) / r.raw.avg)}%)`);
  console.log(`       events ${r.eventsPerSec.toFixed(1)}/s (${Math.round(r.eventBytesPerSec)} B/s)`);
  for (const cloud of [HUMANS, 1, 0]) {
    const { old, now } = hourCost(r, cloud);
    const label = cloud === HUMANS ? `all ${HUMANS} phones on cloud` : cloud ? `1 of ${HUMANS} phones on cloud` : 'every phone on P2P';
    console.log(`       ${label.padEnd(24)} ${(old / MB).toFixed(0).padStart(4)} MB/hour before -> ${(now / MB).toFixed(0).padStart(4)} MB/hour now (${(now / BUDGET_DAY).toFixed(2)} days of the monthly budget per hour)`);
  }
}
