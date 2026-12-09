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
 * Cut `data` into `n` pieces at the n-1 longest pauses (never the leading or trailing silence),
 * trimmed to `padSec` of quiet either side. Returns Buffers, or null when there aren't enough pauses.
 */
export function splitLines(data, rate, n, { padSec = 0.1, ...opts } = {}) {
  const spans = silentSpans(data, rate, { ...opts, minSec: 0 }); // every quiet stretch, for the edges
  const min = Math.round(rate * (opts.minSec ?? 0.35)) * 2;
  const inner = spans.filter((s) => s.start > 0 && s.end < data.length && s.end - s.start >= min);
  if (inner.length < n - 1) return null;
  const cuts = [...inner].sort((a, b) => (b.end - b.start) - (a.end - a.start)).slice(0, n - 1).sort((a, b) => a.start - b.start);
  const pad = Math.round(rate * padSec) * 2;
  const lead = spans[0]?.start === 0 ? spans[0].end : 0;
  const tail = spans.at(-1)?.end === data.length ? spans.at(-1).start : data.length;
  const bounds = [lead, ...cuts.flatMap((c) => [c.start, c.end]), tail];
  const out = [];
  for (let i = 0; i < bounds.length; i += 2) {
    const a = Math.max(0, bounds[i] - pad);
    const b = Math.min(data.length, bounds[i + 1] + pad);
    out.push(data.subarray(a - (a % 2), b - (b % 2)));
  }
  return out;
}

/** About how long a line takes to say (15 characters a second), for spotting a bad split. */
export const expectedSec = (text) => Math.max(0.8, String(text).length / 15);
export const plausible = (sec, text) => sec >= 0.4 * expectedSec(text) && sec <= 2.5 * expectedSec(text) + 1;
