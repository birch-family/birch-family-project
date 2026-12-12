import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokens, sameWord, alignLines, cutsBetween, saysLine } from '../src/align.js';
import { cutAt, quietSeconds, wavBytes, readWav } from '../src/wavsplit.js';

// what a listener reports: words with start and end seconds, `gap` s apart, `per` s each
function spoken(text, at, per = 0.3, gap = 0.05) {
  const out = [];
  let t = at;
  for (const w of text.split(' ')) { out.push([w, t, t + per]); t += per + gap; }
  return out;
}

test('words are compared without case, punctuation or apostrophes, and small numbers match their words', () => {
  assert.deepEqual(tokens('Won’t wait, crawlers! 10 seconds.'), ['wont', 'wait', 'crawlers', 'ten', 'seconds']);
  assert.ok(sameWord('marigold', 'marigald'), 'a listener’s spelling of a name still matches');
  assert.ok(!sameWord('heal', 'deal'), 'short words must match exactly');
});

test('heard words go to the line they belong to, and the cut goes in the gap between lines', () => {
  const lines = ['Keep moving, crawlers.', 'Not in the middle of a fight!', 'Rest is on the house.'];
  // line 2 has a long dramatic pause inside it; the gaps between lines are shorter
  const words = [...spoken('Keep moving crawlers.', 0.2), ...spoken('Not in the middle', 2.0), ...spoken('of a fight!', 5.0), ...spoken('Rest is on the house.', 7.0)];
  const a = alignLines(lines, words);
  assert.deepEqual(a.map((x) => x.score), [1, 1, 1]);
  assert.ok(a.every(saysLine));
  assert.equal(a[1].heard, 'Not in the middle of a fight!');
  const quiet = [{ start: 1.2, end: 1.95 }, { start: 3.4, end: 4.95 }, { start: 6.1, end: 6.95 }];
  const cuts = cutsBetween(a, quiet);
  assert.deepEqual(cuts.map((c) => c.start), [1.2, 6.1], 'the dramatic pause (the longest) is not a cut');
});

test('a misread line is caught: missing, wrong and extra words count against it, a misheard name doesn’t', () => {
  const lines = ['Did anyone hit the boss with a thrown ball?', 'There’s no time for that. Keep moving.'];
  const ok = alignLines(lines, [...spoken('Did anyone hit the bos with a thrown ball?', 0), ...spoken("There's no time for that. Keep moving.", 4)]);
  assert.ok(ok.every(saysLine), 'one misheard word in nine is fine');
  const bad = alignLines(lines, [...spoken('Did anyone hit the boss?', 0), ...spoken("There's no time for that. Keep moving. Keep moving.", 4)]);
  assert.equal(bad[0].errors, 4, 'four words never said');
  assert.ok(!saysLine(bad[0]));
  assert.equal(bad[1].errors, 2, 'two extra words');
  assert.ok(!saysLine(bad[1]), 'nine words, two too many');
  // a neighbour's words that bled into a clip are extra words for that line
  const bled = alignLines(['Keep moving, crawlers.'], spoken('Keep moving, crawlers. Not in the middle', 0));
  assert.ok(!saysLine(bled[0]));
});

test('a line nobody heard means no cuts (the batch is read again), not a guess', () => {
  const a = alignLines(['Keep moving, crawlers.', 'Not in the middle of a fight!', 'Rest is on the house.'], [...spoken('Keep moving, crawlers.', 0), ...spoken('Rest is on the house.', 3)]);
  assert.equal(a[1].start, null);
  assert.ok(!saysLine(a[1]));
  assert.equal(cutsBetween(a, []), null);
});

test('cutting at given times keeps each line and drops the silence around the batch', () => {
  const tone = (sec) => { const b = Buffer.alloc(Math.round(24000 * sec) * 2); for (let i = 0; i < b.length / 2; i += 1) b.writeInt16LE(Math.round(8000 * Math.sin(i / 5)), i * 2); return b; };
  const hush = (sec) => Buffer.alloc(Math.round(24000 * sec) * 2);
  const { data } = readWav(wavBytes(Buffer.concat([hush(0.5), tone(1), hush(0.8), tone(2), hush(0.5)])));
  const quiet = quietSeconds(data, 24000);
  assert.equal(quiet.length, 3);
  const b = (s) => Math.round(s * 24000) * 2;
  const parts = cutAt(data, 24000, [{ start: b(1.5), end: b(2.3) }]).map((p) => p.length / 48000);
  assert.ok(Math.abs(parts[0] - 1.2) < 0.03, `line 1 with padding ${parts[0]}`);
  assert.ok(Math.abs(parts[1] - 2.2) < 0.03, `line 2 with padding ${parts[1]}`);
  const tight = cutAt(data, 24000, [{ start: b(2.0), end: b(2.0) }]).map((p) => p.length / 48000);
  assert.ok(Math.abs(tight[0] - 1.6) < 0.03, `a cut with no pause adds no padding past it ${tight[0]}`);
  assert.equal(cutAt(data, 24000, []).length, 1, 'no cuts: one clip, trimmed');
});

test('a word written as two (or two as one), "vs" and close spellings still match', () => {
  const [a] = alignLines(['The saferoom is right there! Climbing vs 17.'], spoken('The safe room is right there! Climbing versus seventeen.', 0));
  assert.equal(a.errors, 0);
  const [b] = alignLines(['Keep the safe room close.'], spoken('Keep the saferoom close.', 0));
  assert.equal(b.errors, 0);
  assert.ok(sameWord('residents', 'residence'));
  assert.ok(sameWord('marigold', 'marygold'), 'two letters off in eight');
  const [c] = alignLines(['Want to do the honors?'], spoken('Wanna do the honors?', 0));
  assert.equal(c.errors, 0, 'wanna = want to');
});
