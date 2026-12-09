// Split one recorded WAV (several lines read with long pauses between them) into one clip per line.
// Pure (Buffers in, Buffers out), so it's tested without a microphone or an API. Used by
// crawl/voices.mjs: the free Gemini tier allows few requests a day, so each voice reads all its
// lines in one go and the pauses are found here.

/** { rate, channels, bits, data } from a RIFF WAV (16-bit PCM); throws if it isn't one. */
export function readWav(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a WAV file');
  let p = 12;
  let fmt = null;
  while (p + 8 <= buf.length) {
    const id = buf.toString('ascii', p, p + 4);
    let size = buf.readUInt32LE(p + 4);
    const body = p + 8;
    if (id === 'fmt ') fmt = { channels: buf.readUInt16LE(body + 2), rate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14) };
    if (id === 'data') {
      if (!fmt) throw new Error('WAV data before its format');
      if (size === 0 || body + size > buf.length) size = buf.length - body; // streamed: size unknown
      return { ...fmt, data: buf.subarray(body, body + size) };
    }
    p = body + size + (size % 2);
  }
  throw new Error('WAV has no data');
}

/** A 16-bit PCM WAV with a correct 44-byte header. */
export function wavBytes(data, rate = 24000, channels = 1) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'ascii');
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVE', 8, 'ascii');
  h.write('fmt ', 12, 'ascii');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * channels * 2, 28);
  h.writeUInt16LE(channels * 2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'ascii');
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

/** Quiet stretches: [{ start, end }] in bytes, at least `minSec` long. 20 ms windows, RMS under `threshold`. */
export function silentSpans(data, rate, { threshold = 250, minSec = 0.35 } = {}) {
  const win = Math.round(rate * 0.02) * 2;
  const spans = [];
  let from = null;
  for (let i = 0; i + win <= data.length; i += win) {
    let sum = 0;
    for (let j = i; j < i + win; j += 2) { const v = data.readInt16LE(j); sum += v * v; }
    const quiet = Math.sqrt(sum / (win / 2)) < threshold;
    if (quiet && from === null) from = i;
    if (!quiet && from !== null) { spans.push({ start: from, end: i }); from = null; }
  }
  if (from !== null) spans.push({ start: from, end: data.length });
  const min = Math.round(rate * minSec) * 2;
  return spans.filter((s) => s.end - s.start >= min);
}

/**
 * Cut `data` into `n` pieces at n-1 pauses (never the leading or trailing silence), trimmed to
 * `padSec` of quiet either side. Returns Buffers, or null when there aren't enough pauses.
 *
 * Without `weights` the cuts are the n-1 longest pauses. With `weights` (each line's length in
 * characters) a pause also has to sit about where that line should end: a long dramatic pause in
 * the middle of a line no longer beats the real gap between two lines a few seconds away.
 */
export function splitLines(data, rate, n, { padSec = 0.1, weights = null, ...opts } = {}) {
  const spans = silentSpans(data, rate, { ...opts, minSec: 0 }); // every quiet stretch, for the edges
  const min = Math.round(rate * (opts.minSec ?? 0.35)) * 2;
  const inner = spans.filter((s) => s.start > 0 && s.end < data.length && s.end - s.start >= min);
  if (inner.length < n - 1) return null;
  const leadAt = spans[0]?.start === 0 ? spans[0].end : 0;
  const tailAt = spans.at(-1)?.end === data.length ? spans.at(-1).start : data.length;
  const cuts = weights?.length === n && n > 1
    ? pickCuts(inner, weights, leadAt, tailAt, rate * 2)
    : [...inner].sort((a, b) => (b.end - b.start) - (a.end - a.start)).slice(0, n - 1).sort((a, b) => a.start - b.start);
  if (!cuts) return null;
  return cutAt(data, rate, cuts, { padSec, spans });
}

/**
 * Cut `data` at the given pauses ([{ start, end }] in bytes, in order; a pause may have no length),
 * dropping the leading and trailing silence; each piece keeps `padSec` of quiet either side.
 */
export function cutAt(data, rate, cuts, { padSec = 0.1, spans = silentSpans(data, rate, { minSec: 0 }) } = {}) {
  const pad = Math.round(rate * padSec) * 2;
  const lead = spans[0]?.start === 0 ? spans[0].end : 0;
  const tail = spans.at(-1)?.end === data.length ? spans.at(-1).start : data.length;
  const bounds = [lead, ...cuts.flatMap((c) => [c.start, c.end]), tail];
  const out = [];
  for (let i = 0; i < bounds.length; i += 2) {
    // a cut with no pause (start === end) gets no padding into the neighbouring line
    const a = Math.max(0, bounds[i] - (i > 0 && bounds[i] === bounds[i - 1] ? 0 : pad));
    const b = Math.min(data.length, bounds[i + 1] + (bounds[i + 1] === bounds[i + 2] ? 0 : pad));
    out.push(data.subarray(a - (a % 2), b - (b % 2)));
  }
  return out;
}

/** Quiet stretches in seconds (for crawl/src/align.js), every one at least `minSec` long. */
export const quietSeconds = (data, rate, minSec = 0.08) =>
  silentSpans(data, rate, { minSec }).map((s) => ({ start: s.start / (rate * 2), end: s.end / (rate * 2) }));

/**
 * The n-1 pauses (in order) that score best: each pause's length in seconds, less a quarter of a
 * second for every second it sits from where its line should end (the lines' share of the talking
 * time, by characters, with the pauses already chosen taken out). Dynamic programming, so the best
 * set is found, not just the best pause at each step.
 */
function pickCuts(inner, weights, lead, tail, bytesPerSec) {
  const k = weights.length - 1;
  const m = inner.length;
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const pauses = inner.map((s) => (s.end - s.start) / bytesPerSec);
  const starts = inner.map((s) => s.start / bytesPerSec);
  // speaking time is the whole minus the n-1 boundary pauses; estimate those as the longest pauses
  const gaps = [...pauses].sort((x, y) => y - x).slice(0, k).reduce((x, y) => x + y, 0);
  const talk = Math.max(0.1, (tail - lead) / bytesPerSec - gaps);
  // where boundary b's pause should start: the talking so far, plus the pauses before it
  const expected = [];
  let w = 0;
  for (let b = 0; b < k; b += 1) { w += weights[b]; expected.push(lead / bytesPerSec + (w / total) * talk + b * (gaps / k)); }
  const score = (b, j) => pauses[j] - 0.25 * Math.abs(starts[j] - expected[b]);
  // best[b][j]: best total with boundary b at pause j
  const best = Array.from({ length: k }, () => new Array(m).fill(-Infinity));
  const from = Array.from({ length: k }, () => new Array(m).fill(-1));
  for (let j = 0; j < m; j += 1) best[0][j] = score(0, j);
  for (let b = 1; b < k; b += 1) {
    let run = -Infinity;
    let runAt = -1;
    for (let j = 1; j < m; j += 1) {
      if (best[b - 1][j - 1] > run) { run = best[b - 1][j - 1]; runAt = j - 1; }
      if (runAt >= 0) { best[b][j] = run + score(b, j); from[b][j] = runAt; }
    }
  }
  let j = -1;
  let top = -Infinity;
  for (let x = 0; x < m; x += 1) if (best[k - 1][x] > top) { top = best[k - 1][x]; j = x; }
  if (j < 0 || top === -Infinity) return null;
  const picked = [];
  for (let b = k - 1; b >= 0; b -= 1) { picked.unshift(inner[j]); j = from[b][j]; }
  return picked;
}

/** About how long a line takes to say (15 characters a second), for spotting a bad split. */
export const expectedSec = (text) => Math.max(0.8, String(text).length / 15);
// a clip faster than ~25 characters a second lost words to its neighbour; much slower, it gained some
export const plausible = (sec, text) => sec >= 0.6 * expectedSec(text) && sec <= 2.2 * expectedSec(text) + 1;
