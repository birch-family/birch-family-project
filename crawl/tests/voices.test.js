import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { castFor, clipPlan, DEFAULT_CAST, SYSTEM_LINES, lineStem, isTemplate, STOCK_LINES } from '../src/voices.js';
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

test('a dramatic pause inside a line doesn’t steal the cut from the real gap between lines', () => {
  // line 1 (short) · gap 1.1 s · line 2 (long, with a 1.4 s dramatic pause early on) · gap 1.1 s · line 3
  const data = Buffer.concat([hush(0.3), tone(1.5), hush(1.1), tone(1.0), hush(1.4), tone(5.0), hush(1.1), tone(2.0), hush(0.3)]);
  const weights = [22, 90, 30]; // characters: about 1.5 s, 6 s and 2 s of talking
  const naive = splitLines(data, 24000, 3).map((p) => p.length / 48000);
  assert.ok(naive[1] < 1.5, `the longest pauses alone cut line 2 short (${naive[1].toFixed(2)} s)`);
  const parts = splitLines(data, 24000, 3, { weights }).map((p) => p.length / 48000);
  assert.ok(Math.abs(parts[0] - 1.7) < 0.1, `line 1 ${parts[0]}`);
  assert.ok(Math.abs(parts[1] - 7.6) < 0.1, `line 2 keeps its dramatic pause ${parts[1]}`);
  assert.ok(Math.abs(parts[2] - 2.2) < 0.1, `line 3 ${parts[2]}`);
  assert.equal(plausible(4.9, 'x'.repeat(156)), false, '32 characters a second: words went missing');
});

test('recaps and fight stingers name their clips', () => {
  const idx = indexPack(pack);
  let s = createGame(pack);
  s = { ...s, encounter: { label: 'x', round: 1, monsters: {}, story: [] } };
  assert.equal(roundRecap(s, idx, 1).clip, 'sys-round-over');
});

test('a line’s clip is named from who says it and its words, the same wherever it appears', () => {
  const a = lineStem('system', 'Keep moving, crawlers.');
  assert.match(a, /^line-system-[0-9a-f]{8}$/);
  assert.equal(lineStem('system', '  Keep   moving,\ncrawlers. '), a, 'spacing doesn’t matter');
  assert.notEqual(lineStem('system', 'Keep moving, crawlers!'), a, 'different words, different clip');
  assert.notEqual(lineStem('rosa-npc', 'Keep moving, crawlers.'), a, 'someone else saying it is another clip');
  assert.match(lineStem('Odd Id!', 'x'), /^line-odd-id--[0-9a-f]{8}$/, 'file-name safe');
  assert.ok(isTemplate('{killer} gets it') && !isTemplate('No braces here'));
});

test('cards, mid-fight messages, rest answers and nudges are in the plan, in the right voice, once', () => {
  const p = structuredClone(pack);
  const s = p.scenes[0];
  const npc = p.npcs[0];
  s.beats = [
    { text: 'GM step', auto: { title: 'A card', text: 'The door creaks open.', ask: 'Who goes first?', reveal: [{ min: 10, text: 'It was a trap.' }] } },
    { text: 'Read', do: { narrate: [0] }, auto: { text: 'Read-aloud fallback' } },
    { text: 'Chase', auto: { cases: [{ ground: 3, text: 'You catch up.' }, { text: 'They get away.' }] } },
    { text: 'Named', auto: { text: '{killer} takes a bow.' } },
  ];
  s.encounters = [{ id: 'e1', label: 'Fight', monsters: [], guide: [{ when: {}, say: 'Retreat!' }] }, { id: 'e2', label: 'Again', monsters: [], guide: [{ when: {}, say: 'Retreat!' }] }];
  s.nudges = [{ when: 'quiet', title: 'Nudge', text: '…the exit is that way.' }, { when: 'any', npc: npc.id, line: 'Hurry up!' }];
  s.rest = { allow: 'no', say: 'No naps here.' };
  const plan = clipPlan(p);
  const by = (who, t) => plan.find((c) => c.stem === lineStem(who, t));
  for (const t of ['The door creaks open.', 'Who goes first?', 'It was a trap.', 'You catch up.', 'They get away.', 'Retreat!', '…the exit is that way.', 'No naps here.', ...STOCK_LINES]) {
    const c = by('system', t);
    assert.ok(c, `"${t}" is recorded`);
    assert.equal(c.role, 'system');
  }
  assert.equal(plan.filter((c) => c.text === 'Retreat!').length, 1, 'the same words in two fights: one clip');
  assert.equal(by(npc.id, 'Hurry up!')?.role, `npc:${npc.id}`, 'an NPC’s nudge in the NPC’s voice');
  assert.equal(by(npc.id, 'Hurry up!').voice, castFor(p).npcs[npc.id].voice);
  assert.ok(!plan.some((c) => c.text === 'Read-aloud fallback'), 'read-aloud steps are the narrator’s paragraphs');
  assert.ok(!plan.some((c) => c.text.includes('{killer}')), 'lines filled in at play time are skipped');
});

test('the stock System lines are still what the game says', () => {
  const src = ['state.js', 'group.js', 'gm.js'].map((f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')).join('\n');
  for (const t of STOCK_LINES) assert.ok(src.includes(`'${t}'`), `"${t}" is in the code`);
});
