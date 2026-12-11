import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitForSpeech, rankVoices, chooseVoice, voiceScore, cleanSettings, isMaleVoice, NARRATION_DEFAULTS, speechPlan, wordRanges, estimateChar, audioFileFor, npcAudioFileFor, audioCharAt, audioSyncRate } from '../src/narration.js';

test('read-aloud text is cut into short pieces at sentence ends', () => {
  assert.deepEqual(splitForSpeech(''), []);
  assert.deepEqual(splitForSpeech('  One line.  '), ['One line.']);
  const text = 'The lights flicker. A voice booms across the hall! Nobody moves. Then, slowly, the doors open.';
  const pieces = splitForSpeech(text, 60);
  assert.ok(pieces.every((p) => p.length <= 60), pieces.join(' | '));
  assert.equal(pieces.join(' '), text, 'nothing lost or reordered');
  assert.ok(pieces[0].endsWith('!'), 'a shout keeps its own pause');
});

test('very long sentences break at commas, then between words', () => {
  const long = `${'word '.repeat(30)}and then, after all that, ${'more '.repeat(40)}end.`;
  const pieces = splitForSpeech(long, 100);
  assert.ok(pieces.length > 2);
  assert.ok(pieces.every((p) => p.length <= 100));
  assert.equal(pieces.join(' ').replace(/\s+/g, ' '), long.replace(/\s+/g, ' ').trim());
  assert.ok(splitForSpeech('x'.repeat(250), 100).every((p) => p.length <= 100), 'one unbroken word is still cut');
});

test('quotes stay with their sentence', () => {
  assert.deepEqual(splitForSpeech('She says, "Hello there." Then she smiles.', 30), ['She says, "Hello there."', 'Then she smiles.']);
});

const V = (name, lang = 'en-US', localService = true) => ({ name, lang, localService, voiceURI: `uri:${name}` });

test('the narrator prefers a deep male English voice installed on this computer', () => {
  const voices = [V('Samantha'), V('Daniel', 'en-GB'), V('Zarvox'), V('Google UK English Male', 'en-GB', false), V('Evan (Enhanced)'), V('Thomas', 'fr-FR'), V('Fred'), V('Aaron')];
  const ranked = rankVoices(voices).map((v) => v.name);
  assert.equal(ranked[0], 'Evan (Enhanced)');
  assert.ok(ranked.indexOf('Daniel') < ranked.indexOf('Samantha'), 'male before female');
  assert.ok(!ranked.includes('Zarvox') && !ranked.includes('Fred'), 'no joke voices');
  assert.ok(!ranked.includes('Google UK English Male'), 'no online voices: the text stays in the house');
  assert.ok(!ranked.includes('Thomas'), 'English only');
  assert.equal(voiceScore(V('Tom (Premium)')) > voiceScore(V('Tom (Enhanced)')), true);
});

test('a saved voice is kept while it is installed', () => {
  const voices = [V('Evan (Enhanced)'), V('Daniel', 'en-GB')];
  assert.equal(chooseVoice(voices, 'uri:Daniel').name, 'Daniel');
  assert.equal(chooseVoice(voices, 'uri:Gone').name, 'Evan (Enhanced)');
  assert.equal(chooseVoice([], ''), null);
  assert.ok(isMaleVoice(V('Daniel')));
  assert.ok(!isMaleVoice(V('Samantha')));
});

test('settings are clamped', () => {
  assert.deepEqual(cleanSettings(null), NARRATION_DEFAULTS);
  assert.deepEqual(cleanSettings({ voiceURI: 'x', rate: 9, pitch: -1 }), { voiceURI: 'x', rate: 1.5, pitch: 0.3, showOnTv: true });
});

test('a speech plan keeps the paragraph text and where each spoken piece starts', () => {
  const p = 'The lights flicker.   A voice booms across the hall! Nobody moves. Then, slowly, the doors open.';
  const plan = speechPlan(p, 40);
  assert.equal(plan.text, p.replace(/\s+/g, ' '));
  assert.equal(plan.starts.length, plan.pieces.length);
  plan.pieces.forEach((piece, i) => assert.equal(plan.text.slice(plan.starts[i], plan.starts[i] + piece.length), piece));
});

test('the TV reveals words at the voice pace, never ahead of the piece being spoken', () => {
  assert.deepEqual(wordRanges(' Hi  there, crawler. '), [{ word: 'Hi', start: 1, end: 3 }, { word: 'there,', start: 5, end: 11 }, { word: 'crawler.', start: 12, end: 20 }]);
  assert.equal(estimateChar(10, 0, 1, 100), 10);
  assert.equal(estimateChar(10, 1000, 1, 100), 25);
  assert.equal(estimateChar(10, 1000, 2, 100), 40, 'faster voice, faster words');
  assert.equal(estimateChar(10, 60_000, 1, 50), 50, 'capped at the end of the piece');
  assert.equal(estimateChar(10, -5, 1, 50), 10);
  assert.equal(cleanSettings({ showOnTv: false }).showOnTv, false);
  assert.equal(cleanSettings({}).showOnTv, true);
});

test('recorded audio lookup matches convention files, NPC clips, and explicit overrides', () => {
  const avail = ['closing-time-0.wav', 'food-court-0.mp3', 'food-court-0.wav', 'food-court-1.ogg', 'npc-gary-0.wav'];
  assert.equal(audioFileFor('closing-time', 0, avail), 'audio/closing-time-0.wav');
  assert.equal(audioFileFor('closing-time', 1, avail), null);
  assert.equal(audioFileFor('food-court', 0, avail), 'audio/food-court-0.mp3', 'prefers compressed mp3 over wav');
  assert.equal(audioFileFor('food-court', 1, avail), 'audio/food-court-1.ogg');
  assert.equal(audioFileFor('prologue', 0, avail, ['audio/custom-intro.wav']), 'audio/custom-intro.wav');
  assert.equal(audioFileFor('prologue', 0, []), null);
  assert.equal(npcAudioFileFor('gary', 0, avail), 'audio/npc-gary-0.wav');
  assert.equal(npcAudioFileFor('gary', 1, avail), null);
  assert.equal(npcAudioFileFor('gary', 0, avail, ['audio/custom-gary.wav']), 'audio/custom-gary.wav');
});

test('audio progress maps smoothly to caption character position and sync rate (including Infinity duration)', () => {
  const text = 'Welcome, crawlers. Try to make it entertaining.';
  assert.equal(audioCharAt(text, 0, 10), 0);
  assert.equal(audioCharAt(text, 5, 10), Math.round(text.length / 2));
  assert.equal(audioCharAt(text, 12, 10), text.length);
  // Unknown or Infinity duration falls back to rate-based estimate instead of stalling at 0
  assert.equal(audioCharAt(text, 2, Infinity, 1), 30);
  assert.equal(audioCharAt(text, 2, 0, 1), 30);
  assert.equal(audioSyncRate('a'.repeat(150), Infinity, 0.9), 0.9);
  // 150 chars over 10s = 15 chars/s -> rate 1.0 at 1x playback
  assert.equal(audioSyncRate('a'.repeat(150), 10, 1), 1);
  assert.equal(audioSyncRate('a'.repeat(150), 10, 1.2), 1.2);
  assert.equal(audioSyncRate('a'.repeat(150), 0, 0.9), 0.9);
});
