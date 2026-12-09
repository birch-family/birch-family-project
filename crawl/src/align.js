// Match what a listener heard (words with times, from crawl/tools/hear.py) to the lines a batch
// recording was meant to say. Pure, so it's tested without audio. crawl/voices.mjs uses it to cut a
// batch between lines (after each line's last word, not at the longest pause) and to keep only
// clips that say their line.

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];

// how a listener writes what people say ("wanna"), as the script would write it
const SPOKEN = { vs: ['versus'], wanna: ['want', 'to'], gonna: ['going', 'to'], gotta: ['got', 'to'], kinda: ['kind', 'of'], lemme: ['let', 'me'] };

/** Lower-case words without punctuation ("Won’t" → "wont", "10" → "ten", "wanna" → "want to"), for comparing. */
export function tokens(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/'/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((w) => SPOKEN[w] || [/^\d+$/.test(w) && Number(w) <= 20 ? NUMBERS[Number(w)] : w]);
}

function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length];
}

/**
 * Same word, allowing a listener’s spelling of a longer word or name ("Marigold" / "Marigald" / "Marygold",
 * "residents" / "residence"): one letter in three may differ, in words of five letters or more.
 */
export const sameWord = (a, b) => a === b || (Math.min(a.length, b.length) >= 5 && editDistance(a, b) <= Math.max(1, Math.floor(Math.max(a.length, b.length) / 3)));

/**
 * Which heard words belong to which line. `lines`: the texts in the order read; `words`:
 * [[word, startSec, endSec], ...]. Returns one entry per line: { start, end } (seconds, from its
 * first to last heard word; null when nothing of it was heard), `heard` (its words, as heard),
 * `errors` (words missing, wrong or extra), `size` (its words in the script) and `score` (1 = every
 * word right; each error takes off its share).
 *
 * The words are lined up with the script by edit distance (the fewest missing, wrong and extra
 * words), so a misheard name doesn't move a boundary; an extra word goes with whichever
 * neighbour it was spoken closer to.
 */
export function alignLines(lines, words) {
  const exp = [];
  lines.forEach((t, li) => tokens(t).forEach((w) => exp.push({ w, li })));
  const got = [];
  for (const [word, start, end] of words) for (const w of tokens(word)) got.push({ w, start, end, word });
  const n = exp.length;
  const m = got.length;
  // cost[i][j]: aligning the first i script words with the first j heard words
  const cost = Array.from({ length: n + 1 }, (_, i) => {
    const r = new Float64Array(m + 1);
    r[0] = i;
    return r;
  });
  for (let j = 0; j <= m; j += 1) cost[0][j] = j;
  // one word written as two ("saferoom" heard as "safe room"), or two as one, is still right
  const split = (i, j) => i >= 1 && j >= 2 && sameWord(exp[i - 1].w, got[j - 2].w + got[j - 1].w);
  const joined = (i, j) => i >= 2 && j >= 1 && exp[i - 2].li === exp[i - 1].li && sameWord(exp[i - 2].w + exp[i - 1].w, got[j - 1].w);
  for (let i = 1; i <= n; i += 1) {
    for (let j = 1; j <= m; j += 1) {
      const sub = cost[i - 1][j - 1] + (sameWord(exp[i - 1].w, got[j - 1].w) ? 0 : 1);
      cost[i][j] = Math.min(sub, cost[i - 1][j] + 1, cost[i][j - 1] + 1, split(i, j) ? cost[i - 1][j - 2] : Infinity, joined(i, j) ? cost[i - 2][j - 1] : Infinity);
    }
  }
  const errors = lines.map(() => 0);
  const owner = new Array(m).fill(-1); // line of each heard word; -1 = extra, decided below
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && cost[i][j] === cost[i - 1][j - 1] + (sameWord(exp[i - 1].w, got[j - 1].w) ? 0 : 1)) {
      if (!sameWord(exp[i - 1].w, got[j - 1].w)) errors[exp[i - 1].li] += 1;
      owner[j - 1] = exp[i - 1].li;
      i -= 1; j -= 1;
    } else if (split(i, j) && cost[i][j] === cost[i - 1][j - 2]) {
      owner[j - 1] = exp[i - 1].li;
      owner[j - 2] = exp[i - 1].li;
      i -= 1; j -= 2;
    } else if (joined(i, j) && cost[i][j] === cost[i - 2][j - 1]) {
      owner[j - 1] = exp[i - 1].li;
      i -= 2; j -= 1;
    } else if (i > 0 && cost[i][j] === cost[i - 1][j] + 1) {
      errors[exp[i - 1].li] += 1; // a script word nobody said
      i -= 1;
    } else {
      j -= 1; // a heard word the script doesn't have
    }
  }
  for (let k = 0; k < m; k += 1) {
    if (owner[k] >= 0) continue;
    let p = k - 1;
    while (p >= 0 && owner[p] < 0) p -= 1;
    let q = k + 1;
    while (q < m && owner[q] < 0) q += 1;
    const before = p >= 0 ? owner[p] : null;
    const after = q < m ? owner[q] : null;
    let li = before ?? after ?? 0;
    if (before !== null && after !== null && before !== after) li = got[k].start - got[p].end <= got[q].start - got[k].end ? before : after;
    owner[k] = li;
    errors[li] += 1;
  }
  return lines.map((t, li) => {
    const mine = got.filter((_, k) => owner[k] === li);
    const size = tokens(t).length || 1;
    return {
      start: mine.length ? Math.min(...mine.map((g) => g.start)) : null,
      end: mine.length ? Math.max(...mine.map((g) => g.end)) : null,
      heard: mine.length ? joinHeard(mine) : '',
      score: Math.max(0, 1 - errors[li] / size),
      errors: errors[li],
      size,
    };
  });
}

// the heard words of a line as one string (a word split into two tokens is listed once)
function joinHeard(mine) {
  const out = [];
  let last = null;
  for (const g of mine) { if (g !== last && g.word !== last?.word) out.push(g.word); last = g; }
  return out.join(' ');
}

/** Whether a line came out right: at most one word in five wrong, missing or extra (one, for a short line). */
export const saysLine = (a) => a.start !== null && a.errors <= Math.max(1, Math.floor(a.size / 5));

/**
 * Where to cut between lines, in seconds: for each boundary, the quiet stretch (from `quiet`:
 * [{ start, end }] seconds) that best covers the gap between one line's last heard word and the
 * next line's first (a little slack either side: the listener's word times are approximate).
 * With no quiet stretch there, a zero-length cut halfway through the gap. Null when a line
 * wasn't heard at all, or two lines' words overlap (nothing to cut between).
 */
export function cutsBetween(aligned, quiet, slack = 0.15) {
  if (aligned.some((a) => a.start === null)) return null;
  const cuts = [];
  for (let b = 0; b + 1 < aligned.length; b += 1) {
    const from = aligned[b].end;
    const to = aligned[b + 1].start;
    if (to < from - slack) return null;
    let best = null;
    let bestOverlap = 0;
    for (const s of quiet) {
      const overlap = Math.min(s.end, to + slack) - Math.max(s.start, from - slack);
      if (overlap > bestOverlap) { bestOverlap = overlap; best = s; }
    }
    const mid = (from + to) / 2;
    cuts.push(best ? { start: Math.max(best.start, from - slack), end: Math.min(best.end, to + slack) } : { start: mid, end: mid });
  }
  return cuts;
}
