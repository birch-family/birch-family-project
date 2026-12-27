// Cuts one spoken list ("Sunny … Hazel … Cookie") into single names, so Act 2 can give each name
// its own moment without asking Gemini for a separate voice clip per name.

const FRAME_SEC = 0.02;
const MIN_GAP_SEC = 0.28; // shorter silences are pauses inside a name ("Rosie … or Rose")
const PAD_SEC = 0.06;

/**
 * Finds the `count` spoken pieces in mono samples. Returns [{ start, end }] in seconds, or null
 * whenever the cuts are not clear-cut: saying the wrong name over a photo is worse than falling
 * back to one clip per name.
 */
export function splitSpokenList(samples, sampleRate, count) {
  if (!samples?.length || !(sampleRate > 0) || !(count >= 1)) return null;
  const frame = Math.max(1, Math.round(sampleRate * FRAME_SEC));
  const frames = Math.floor(samples.length / frame);
  const level = new Float32Array(frames);
  let peak = 0;
  for (let f = 0; f < frames; f += 1) {
    let sum = 0;
    for (let i = f * frame; i < (f + 1) * frame; i += 1) sum += samples[i] * samples[i];
    level[f] = Math.sqrt(sum / frame);
    if (level[f] > peak) peak = level[f];
  }
  if (peak < 0.005) return null;
  const quiet = peak * 0.06;

  let first = 0;
  while (first < frames && level[first] < quiet) first += 1;
  let last = frames - 1;
  while (last > first && level[last] < quiet) last -= 1;

  const gaps = [];
  let from = -1;
  for (let f = first; f <= last; f += 1) {
    if (level[f] < quiet) {
      if (from < 0) from = f;
    } else if (from >= 0) {
      gaps.push({ from, to: f, sec: ((f - from) * frame) / sampleRate });
      from = -1;
    }
  }

  gaps.sort((a, b) => b.sec - a.sec);
  const cuts = gaps.slice(0, count - 1);
  if (cuts.length < count - 1) return null;
  if (cuts.length) {
    const shortest = cuts[cuts.length - 1].sec;
    const nextBest = gaps[count - 1]?.sec || 0;
    if (shortest < MIN_GAP_SEC || nextBest > shortest * 0.65) return null;
  }
  cuts.sort((a, b) => a.from - b.from);

  const toSec = (f) => (f * frame) / sampleRate;
  const total = samples.length / sampleRate;
  const pieces = [];
  let start = first;
  for (const cut of [...cuts, { from: last + 1, to: last + 1 }]) {
    pieces.push({ start: Math.max(0, toSec(start) - PAD_SEC), end: Math.min(total, toSec(cut.from) + PAD_SEC) });
    start = cut.to;
  }
  // A spoken name lasts between a blink and a few seconds; anything else means a bad cut.
  if (pieces.some((p) => p.end - p.start < 0.2 || p.end - p.start > 3.5)) return null;
  return pieces;
}
