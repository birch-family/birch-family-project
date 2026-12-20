import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchCrawlerFromSpeech } from '../src/voice-input.js';

const party = [
  { id: 'carl', name: 'Carl', claimed: true, absent: false },
  { id: 'donut', name: 'Princess Donut', claimed: true, absent: false },
  { id: 'prepotente', name: 'Prepotente', claimed: true, absent: false },
  { id: 'mordecai', name: 'Mordecai', claimed: false, absent: true },
];

test('matchCrawlerFromSpeech detects who is acting from spoken living-room prompts', () => {
  assert.equal(matchCrawlerFromSpeech('Prepotente checks the bookcase for hidden items', party)?.id, 'prepotente');
  assert.equal(matchCrawlerFromSpeech("Hey AI, Donut's going to inspect the glowing sign", party)?.id, 'donut');
  assert.equal(matchCrawlerFromSpeech('Carl kicks open the door', party)?.id, 'carl');
  assert.equal(matchCrawlerFromSpeech('Someone searches the desk', party)?.id, 'carl', 'falls back to first active claimed crawler');
  assert.equal(matchCrawlerFromSpeech('', party), null);
});
