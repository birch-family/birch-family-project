import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { castFor, clipPlan, DEFAULT_CAST, SYSTEM_LINES } from '../src/voices.js';
import { readWav, wavBytes, silentSpans, splitLines, plausible } from '../src/wavsplit.js';
import { momentCard, roundRecap } from '../src/recap.js';
import { indexPack } from '../src/pack.js';
import { createGame } from '../src/state.js';

const pack = JSON.parse(readFileSync(new URL('../demo/pack.json', import.meta.url), 'utf8'));

test('the cast: a voice per part, a different one for each NPC, and the pack can recast', () => {
  const cast = castFor(pack);
  assert.equal(cast.narrator.voice, DEFAULT_CAST.narrator.voice);
  const npcVoices = Object.values(cast.npcs).map((x) => x.voice);
  assert.equal(new Set(npcVoices).size, npcVoices.length, 'no two NPCs share a voice');
  for (const v of npcVoices) assert.ok(![cast.narrator, cast.system, cast.fight, cast.boss].some((c) => c.voice === v), 'NPCs never sound like the System');
  const re = castFor({ ...pack, voices: { system: { voice: 'zephyr' }, npcs: { [pack.npcs[0].id]: { voice: 'kore', style: 'Grumpy.' } } } });
  assert.equal(re.system.voice, 'zephyr');
  assert.equal(re.system.style, DEFAULT_CAST.system.style, 'style kept when only the voice changes');
  assert.deepEqual(re.npcs[pack.npcs[0].id], { voice: 'kore', style: 'Grumpy.' });
});

test('every clip has a file name the game looks for', () => {
  const plan = clipPlan(pack);
  const stems = plan.map((c) => c.stem);
  assert.equal(new Set(stems).size, stems.length, 'no clip twice');
  const s = pack.scenes.find((x) => x.readAloud?.length);
  assert.ok(stems.includes(`${s.id}-0`));
  assert.ok(stems.includes(`announce-${pack.announcements[0].id}`));
  assert.ok(stems.includes(`ach-${pack.achievements[0].id}`));
  assert.ok(stems.includes(`loot-${pack.lootBoxes[0].id}`));
  for (const k of Object.keys(SYSTEM_LINES)) assert.ok(stems.includes(k));
  // the cards autopilot puts up name the same clips
  const idx = indexPack(pack);
  const st = createGame(pack);
  assert.equal(momentCard({ announce: pack.announcements[0].id }, st, idx).clip, `announce-${pack.announcements[0].id}`);
  assert.equal(momentCard({ achievement: pack.achievements[0].id }, st, idx, ['rosa']).clip, `ach-${pack.achievements[0].id}`);
  assert.equal(momentCard({ loot: pack.lootBoxes[0].id }, st, idx, ['rosa']).clip, `loot-${pack.lootBoxes[0].id}`);
});

// a tone, `sec` long, at 24 kHz
const tone = (sec, amp = 8000) => { const b = Buffer.alloc(Math.round(24000 * sec) * 2); for (let i = 0; i < b.length / 2; i += 1) b.writeInt16LE(Math.round(amp * Math.sin(i / 5)), i * 2); return b; };
const hush = (sec) => Buffer.alloc(Math.round(24000 * sec) * 2);

test('a batch recording splits into one clip per line at the long pauses', () => {
  const data = Buffer.concat([hush(0.3), tone(1.2), hush(1.0), tone(0.6), hush(0.15), tone(0.5), hush(0.9), tone(2), hush(0.4)]);
  const wav = wavBytes(data);
  const back = readWav(wav);
  assert.equal(back.rate, 24000);
  assert.equal(back.data.length, data.length);
  assert.equal(silentSpans(back.data, 24000).length, 3, 'the 0.15 s breath (and the short lead-in) is not a pause');
  const parts = splitLines(back.data, 24000, 3);
  assert.equal(parts.length, 3);
  const secs = parts.map((p) => p.length / 48000);
  assert.ok(Math.abs(secs[0] - 1.4) < 0.05, `first line ${secs[0]}`);
  assert.ok(Math.abs(secs[1] - 1.45) < 0.05, `second line keeps its breath ${secs[1]}`);
  assert.ok(Math.abs(secs[2] - 2.2) < 0.05, `last line ${secs[2]}`);
  assert.equal(splitLines(back.data, 24000, 6), null, 'not enough pauses: no guessing');
  assert.equal(plausible(1.4, 'A line of about twenty.'), true);
  assert.equal(plausible(0.2, 'A much longer line that would take a few seconds to say out loud.'), false);
});

test('recaps and fight stingers name their clips', () => {
  const idx = indexPack(pack);
  let s = createGame(pack);
  s = { ...s, encounter: { label: 'x', round: 1, monsters: {}, story: [] } };
  assert.equal(roundRecap(s, idx, 1).clip, 'sys-round-over');
});
