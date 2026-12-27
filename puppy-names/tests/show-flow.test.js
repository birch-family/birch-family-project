import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { createDemoState } from '../src/logic.js';
import { buildLocalShowPlan } from '../src/detective.js';
import { loadHostSettings, parseImportedShowScript, saveHostSettings } from '../src/gemini-host.js';
import { clipGroup, createTimeline, nodeCues, readingMs, repeatRemark, splitSentences } from '../src/pacing.js';
import { PHOTOS, PHOTO_MOODS, createPhotoDeck, loadSeenPhotos, markPhotoSeen } from '../src/photos.js';
import { buildScenes } from '../src/scenes.js';
import { splitSpokenList } from '../src/voice-split.js';

const lists = createDemoState().lists;
const demoScenes = () => {
  const plan = buildLocalShowPlan(lists, { seed: 3 });
  return { plan, scenes: buildScenes(plan, createPhotoDeck()) };
};

test('narration splits into sentences without losing a word', () => {
  assert.deepEqual(splitSentences('Get cozy, everyone. Is it "Nut"? Yes!  Good… night'), ['Get cozy, everyone.', 'Is it "Nut"?', 'Yes!', 'Good…', 'night']);
  assert.deepEqual(splitSentences('Version 2.5 stays whole.'), ['Version 2.5 stays whole.']);
  assert.deepEqual(splitSentences(''), []);
});

test('connections appear in order, just before the host says each name', () => {
  const line = 'Here we go. Hazel becomes Hazelnut. Buttercup becomes Butternut.';
  const cues = nodeCues(line, ['Hazel', 'Buttercup']);
  assert.ok(Math.abs(cues[0] - line.indexOf('Hazel') / line.length) < 0.05);
  assert.ok(Math.abs(cues[1] - line.indexOf('Buttercup') / line.length) < 0.05);
  // "Bell" must not trigger on "Bella"; a name with two spellings matches either one
  assert.ok(nodeCues('Bella first. Then Bell.', ['Bell'])[0] > 0.6);
  assert.ok(nodeCues('We met Sunshine.', ['Sunny/Sunshine'])[0] > 0.3);
});

test('connection cues never run backwards or past the end, even for unspoken names', () => {
  const cues = nodeCues('Clover, then Daisy.', ['Daisy', 'Clover', 'Nobody Says This', 'Nor This']);
  for (let i = 1; i < cues.length; i += 1) assert.ok(cues[i] >= cues[i - 1]);
  assert.ok(cues.every((c) => c >= 0 && c < 1));
});

test('a timeline pauses mid-wait, keeps the time left, and cancel drops the rest', async () => {
  let clock = 0;
  let pending = null;
  const t = createTimeline({ now: () => clock, setTimer: (fn, ms) => { pending = { fn, ms }; return 1; }, clearTimer: () => { pending = null; } });
  let finished = false;
  t.wait(1000).then(() => { finished = true; });
  assert.equal(pending.ms, 1000);
  clock = 400;
  t.pause();
  assert.equal(pending, null);
  clock = 90000; // a long talk on the couch
  t.resume();
  assert.equal(pending.ms, 600);
  pending.fn();
  await Promise.resolve();
  assert.equal(finished, true);

  t.wait(1000).then(() => assert.fail('cancelled waits must not finish'));
  t.cancel();
  assert.equal(pending, null);
  assert.equal(t.alive(), false);
});

test('a wait that begins while paused does not start its clock until resumed', () => {
  let armed = 0;
  const t = createTimeline({ setTimer: () => { armed += 1; return 1; }, clearTimer: () => {}, now: () => 0 });
  t.pause();
  t.wait(0);
  assert.equal(armed, 0);
  t.resume();
  assert.equal(armed, 1);
});

// ---- Cutting one voice clip into names
const RATE = 8000;
function speech(...parts) {
  // positive = seconds of tone, negative = seconds of near-silence
  return Float32Array.from(parts.flatMap((sec) => Array.from({ length: Math.round(Math.abs(sec) * RATE) }, (_, i) => (sec > 0 ? 0.4 * Math.sin(i * 0.4) : 0.002 * Math.sin(i)))));
}

test('one spoken list is cut at its long silences, not at pauses inside a name', () => {
  const pieces = splitSpokenList(speech(-0.3, 0.5, -1.2, 0.3, -0.15, 0.4, -1.4, 0.6, -0.5), RATE, 3);
  assert.equal(pieces.length, 3);
  assert.ok(Math.abs(pieces[0].start - 0.24) < 0.05 && Math.abs(pieces[0].end - 0.86) < 0.05);
  assert.ok(Math.abs(pieces[1].end - pieces[1].start - 0.97) < 0.08);
});

test('an unclear voice clip is refused rather than cut in the wrong place', () => {
  assert.equal(splitSpokenList(speech(0.5, -1, 0.5), RATE, 3), null, 'too few silences');
  assert.equal(splitSpokenList(speech(0.5, -0.1, 0.5), RATE, 2), null, 'silence too short');
  assert.equal(splitSpokenList(speech(0.5, -0.6, 0.5, -0.55, 0.5), RATE, 2), null, 'two silences could each be the cut');
  assert.equal(splitSpokenList(speech(-2), RATE, 1), null, 'nothing spoken');
  assert.equal(splitSpokenList(new Float32Array(0), RATE, 2), null);
});

test('voice groups cover every name once', () => {
  const deck = Array.from({ length: 12 }, (_, i) => ({ name: `n${i}` }));
  deck.forEach((item, i) => {
    const { names, position } = clipGroup(deck, i);
    assert.equal(names[position], item.name);
  });
  assert.equal(clipGroup(deck, 11).names.length, 2);
});

// ---- Scenes
test('the show runs clues, then every name on its own, then connections, then goodnight', () => {
  const { plan, scenes } = demoScenes();
  assert.deepEqual([...new Set(scenes.map((s) => s.type))], ['welcome', 'clue', 'intermission', 'names-intro', 'name', 'names-wall', 'connection', 'finale']);
  assert.equal(scenes.filter((s) => s.type === 'name').length, plan.totalEntries);
  assert.ok(scenes.every((s) => s.photo?.src && (s.type === 'name' || s.line)));
});

test('nothing shown in Act 1 contains a real name', () => {
  const { plan, scenes } = demoScenes();
  const act1 = scenes.filter((s) => s.act === 1).map((s) => [s.kicker, s.title, s.line, s.question, s.bridgeLabel, s.photo.alt].join(' ').toLowerCase()).join(' ');
  for (const { name } of plan.paradeDeck) assert.doesNotMatch(act1, new RegExp(`\\b${name.toLowerCase()}\\b`));
});

test('no photo description gives away a sample name (any photo can land in Act 1)', () => {
  const { plan } = demoScenes();
  for (const { name } of plan.paradeDeck) for (const p of PHOTOS) assert.doesNotMatch(p.alt.toLowerCase(), new RegExp(`\\b${name.toLowerCase()}\\b`), p.file);
});

test('Act 1 counts match the names Act 3 reveals', () => {
  const { scenes } = demoScenes();
  const clues = scenes.filter((s) => s.type === 'clue');
  const connections = scenes.filter((s) => s.type === 'connection');
  assert.equal(clues.length, connections.length);
  clues.forEach((clue, i) => assert.equal(clue.count, connections[i].connection.nodes.length));
});

test('a repeated name gets a remark', () => {
  assert.equal(repeatRemark(1), '');
  assert.ok(repeatRemark(2) && repeatRemark(3) && repeatRemark(5).includes('5'));
});

// ---- Photos
test('every photo exists, has a focus point, a description and known moods', () => {
  for (const p of PHOTOS) {
    assert.ok(existsSync(fileURLToPath(p.src)), p.file);
    assert.ok(p.focus.every((n) => n >= 0 && n <= 100) && p.alt.length > 10);
    assert.ok(p.moods.length && p.moods.every((m) => PHOTO_MOODS.includes(m)), p.file);
  }
});

test('a whole family show never uses the same photo twice', () => {
  const names = (n) => Array.from({ length: n }, (_, i) => ({ name: `Pup ${i % 32}`, occurrence: 1 }));
  const connections = Array.from({ length: 8 }, (_, i) => ({ id: `c${i}`, bridgeLabel: 'B', photoMood: PHOTO_MOODS[i % 6] }));
  const clueSlides = [{ title: 'Welcome' }, ...connections.map((c) => ({ connectionId: c.id, photoMood: c.photoMood }))];
  const plan = { clueSlides, paradeDeck: names(50), totalEntries: 50, connections };
  const deck = createPhotoDeck();
  const files = [deck.next('curious'), ...buildScenes(plan, deck).map((s) => s.photo)].map((p) => p.file);
  assert.equal(new Set(files).size, files.length);
});

test('the photo deck deals every photo once before any returns, whatever the mood', () => {
  for (const seen of [[], PHOTOS.slice(0, 30).map((p) => p.file), PHOTOS.map((p) => p.file)]) {
    const deck = createPhotoDeck({ seen });
    const files = PHOTOS.map(() => deck.next('sleepy').file);
    assert.equal(new Set(files).size, PHOTOS.length);
    assert.ok(deck.next('sleepy'));
  }
});

test('the next show starts with photos this device has not seen, then the longest ago', () => {
  const seen = PHOTOS.slice(5).map((p) => p.file);
  const deck = createPhotoDeck({ seen });
  const first = Array.from({ length: 5 }, () => deck.next().file).sort();
  assert.deepEqual(first, PHOTOS.slice(0, 5).map((p) => p.file).sort());
  assert.equal(deck.next().file, seen[0]);
});

test('seen photos are remembered in order, and junk in storage is ignored', () => {
  const saved = new Map();
  globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) };
  try {
    assert.deepEqual(loadSeenPhotos(), []);
    for (const i of [0, 1, 0]) markPhotoSeen(PHOTOS[i]);
    assert.deepEqual(loadSeenPhotos(), [PHOTOS[1].file, PHOTOS[0].file]);
    for (const key of saved.keys()) saved.set(key, '{oops');
    assert.deepEqual(loadSeenPhotos(), []);
  } finally {
    delete globalThis.localStorage;
  }
});

// ---- Script format
test('new script fields are used and scrubbed, and older scripts still play', () => {
  const [real] = Object.values(lists).find((l) => l.length);
  const base = { kind: 'theme', emoji: '🌿', bridgeLabel: 'A', clueTitle: 'B', clueNarration: 'C', walkthroughNarration: 'D', nodes: [{ name: real, hop: 'x' }] };
  const run = (extra, top = {}) => parseImportedShowScript(JSON.stringify({ ...top, connections: [{ ...base, ...extra }] }), lists).plan;

  const now = run({ couchQuestion: `Is it ${real}?`, photoMood: 'sleepy' }, { finaleNarration: 'Night night.' });
  assert.doesNotMatch(now.clueSlides[1].couchQuestion, new RegExp(real, 'i'));
  assert.equal(now.clueSlides[1].photoMood, 'sleepy');
  assert.equal(now.finaleNarration, 'Night night.');

  const old = run({ photoMood: 'explosive' });
  assert.ok(old.clueSlides[1].couchQuestion.length > 5);
  assert.ok(PHOTO_MOODS.includes(old.clueSlides[1].photoMood));
  assert.ok(old.finaleNarration.length > 5);
});

test('reading time is unhurried', () => {
  assert.ok(readingMs('one two three four five six seven eight nine ten') >= 4000);
  assert.equal(readingMs(''), 0);
});

test('voice settings: spoken unless turned off, including for settings saved before the switch', () => {
  const saved = new Map();
  globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) };
  try {
    assert.equal(loadHostSettings().narrate, true);
    saveHostSettings({ model: 'gemini-4-carbon', voice: 'kore', music: true });
    assert.equal(loadHostSettings().narrate, true);
    saveHostSettings({ ...loadHostSettings(), narrate: false });
    assert.equal(loadHostSettings().narrate, false);
    assert.equal(loadHostSettings().voice, 'kore');
  } finally {
    delete globalThis.localStorage;
  }
});
