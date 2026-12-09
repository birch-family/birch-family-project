import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitForSpeech, rankVoices, chooseVoice, voiceScore, cleanSettings, isMaleVoice, NARRATION_DEFAULTS } from '../src/narration.js';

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
  assert.deepEqual(cleanSettings({ voiceURI: 'x', rate: 9, pitch: -1 }), { voiceURI: 'x', rate: 1.5, pitch: 0.3 });
});
