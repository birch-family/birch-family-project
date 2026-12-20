#!/usr/bin/env node
// Record the adventure's voices with Gemini text-to-speech, into the PRIVATE content folder's audio/.
// The cast (who says what, in which voice) is in src/voices.js; a pack's "voices" can recast it.
//
//   node crawl/voices.mjs                      the plan: every clip, its voice, and which are recorded
//   node crawl/voices.mjs record               record every missing clip
//   node crawl/voices.mjs record --only system only one part of the cast (narrator, system, fight,
//                                              boss, npc, or npc:<id>)
//   node crawl/voices.mjs record --limit 5     at most 5 clips this run (to try a voice first)
//   node crawl/voices.mjs record --force       re-record clips that exist (with --only, just those)
//   node crawl/voices.mjs check                listen to every recorded clip and list any that don't
//                                              say their line (--delete removes them, so record redoes them)
//
// Listening needs crawl/tools/hear.py (pip install faster-whisper; it runs on this computer). With
// it, record cuts each batch after each line's last word and keeps only clips that say their line;
// without it, record cuts at the pauses and checks only each clip's length.
//
// Options: --content <folder> (default ../rpg-gamemaster), --pack <file> (default pack.json, e.g.
// floor-one.json). The API key comes from GEMINI_API_KEY or ~/.config/gemini-api/api-key.txt and
// is never written anywhere. Clips hold the adventure's words, so this refuses to write inside this
// public repo.

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, mkdtempSync, rmSync, unlinkSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir, tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { clipPlan } from './src/voices.js';
import { applyPronunciations, pronunciationStyleHint } from './src/pronounce.js';
import { readWav, wavBytes, splitLines, plausible, cutAt, quietSeconds } from './src/wavsplit.js';
import { alignLines, cutsBetween, saysLine } from './src/align.js';
import { isInside } from './src/server-core.js';

const appDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(appDir, '..');
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const home = (p) => p?.replace(/^~(?=\/|$)/, homedir());
const CONTENT = resolve(home(arg('content', process.env.CRAWL_CONTENT || join(repoRoot, '..', 'rpg-gamemaster'))));
const words = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && !['--force'].includes(args[i - 1])));
const command = words[0] || 'plan';
const only = arg('only', '');
const limit = Number(arg('limit', Infinity));
const force = args.includes('--force');
const del = args.includes('--delete');
let ears = null; // can we listen (crawl/tools/hear.py)? null until tried
const MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'];
const PAUSE = ' <long pause> <long pause> ';

const packName = arg('pack', 'pack.json');
const packFile = join(CONTENT, packName);
if (!existsSync(packFile)) { console.error(`No ${packName} in ${CONTENT}. Use --content <folder> / --pack <file>.`); process.exit(1); }
const pack = JSON.parse(readFileSync(packFile, 'utf8'));
const audioDir = join(CONTENT, 'audio');
const have = new Set(existsSync(audioDir) ? readdirSync(audioDir).map((f) => f.replace(/\.[^.]+$/, '')) : []);
const matches = (c) => !only || c.role === only || (only === 'npc' && c.role.startsWith('npc:'));
const plan = clipPlan(pack).filter(matches);

if (command === 'plan') {
  const by = new Map();
  for (const c of plan) {
    const k = `${c.role} · ${c.voice}`;
    const e = by.get(k) || { n: 0, done: 0, chars: 0 };
    e.n += 1; e.chars += c.text.length; if (have.has(c.stem)) e.done += 1;
    by.set(k, e);
  }
  console.log(`${plan.length} clips for "${pack.title}" (${plan.filter((c) => have.has(c.stem)).length} recorded):\n`);
  for (const [k, e] of by) console.log(`  ${k.padEnd(40)} ${String(e.done).padStart(3)}/${String(e.n).padEnd(3)} recorded · ${e.chars} chars`);
  console.log('\nRecord the missing ones: node crawl/voices.mjs record   (try one part first: --only system --limit 3)');
  process.exit(0);
}
if (command === 'check') {
  // what was heard is kept (by clip and file size) in the content folder, so a second check only
  // listens to clips recorded since; .heard.json is private like the clips (it holds their words)
  const cacheFile = join(CONTENT, '.heard.json');
  const cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : {};
  const clips = plan.filter((c) => existsSync(join(audioDir, `${c.stem}.wav`)));
  const sig = (c) => `${c.stem}:${statSync(join(audioDir, `${c.stem}.wav`)).size}:2`; // :2 = heard without name hints
  const fresh = clips.filter((c) => !cache[sig(c)]);
  console.log(`Listening to ${fresh.length} clip${fresh.length === 1 ? '' : 's'} (${clips.length - fresh.length} heard before; a long paragraph takes several seconds)…`);
  if (fresh.length) {
    const save = () => writeFileSync(cacheFile, JSON.stringify(cache));
    const files = fresh.map((c) => join(audioDir, `${c.stem}.wav`));
    const heard = await hear(files, (k, file, words) => {
      cache[sig(fresh[files.indexOf(file)])] = words;
      if (k % 10 === 0) { save(); console.log(`  ${k}/${fresh.length}`); }
    });
    save();
    if (!heard) process.exit(1);
  }
  const bad = [];
  for (const c of clips) {
    const a = alignLines([c.text], cache[sig(c)] || [])[0];
    if (!saysLine(a)) bad.push({ c, a });
  }
  for (const { c, a } of bad) console.log(`  ✗ ${c.stem} (${c.role}, ${a.errors} word${a.errors === 1 ? '' : 's'} off)\n      script: ${c.text}\n      heard:  ${a.heard || '(nothing)'}`);
  console.log(`${clips.length - bad.length} of ${clips.length} clips say their line.`);
  if (bad.length && del) {
    for (const { c } of bad) unlinkSync(join(audioDir, `${c.stem}.wav`));
    console.log(`Deleted ${bad.length}: node crawl/voices.mjs record   records them again.`);
  } else if (bad.length) console.log('Listen to them, then --delete to have record redo them (a misheard name can be a false alarm).');
  process.exit(0);
}
if (command !== 'record') { console.error(`Unknown command "${command}". Try: plan, record, check.`); process.exit(1); }
if (isInside(audioDir, repoRoot)) { console.error('Refusing to write clips inside the public repo. Point --content at the private folder.'); process.exit(1); }

const key = (process.env.GEMINI_API_KEY || (existsSync(join(homedir(), '.config/gemini-api/api-key.txt')) ? readFileSync(join(homedir(), '.config/gemini-api/api-key.txt'), 'utf8') : '')).trim();
if (!key) { console.error('No Gemini API key: set GEMINI_API_KEY or put it in ~/.config/gemini-api/api-key.txt'); process.exit(1); }
mkdirSync(audioDir, { recursive: true });

const todo = plan.filter((c) => force || !have.has(c.stem)).slice(0, limit);
console.log(`Recording ${todo.length} clip${todo.length === 1 ? '' : 's'} into ${audioDir}`);
// The free tier allows only a few requests a day, so each voice reads its lines in batches with
// long pauses between them, split here. With a listener (tools/hear.py) each cut goes after a
// line's last heard word (src/align.js) and a clip is kept only if it says its line; without one,
// cuts go at the pauses (src/wavsplit.js) and a clip only has to be about the right length. A
// batch that won't split is read again in two halves (not line by line, which would spend a
// request per line); a single line that comes out wrong is recorded on its own.
const groups = new Map();
for (const c of todo) {
  const k = `${c.voice}|${c.style}`;
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(c);
}
const batches = [];
for (const list of groups.values()) {
  let cur = [];
  let chars = 0;
  for (const c of list) {
    if (cur.length && (chars + c.text.length > 2600 || cur.length >= 20)) { batches.push(cur); cur = []; chars = 0; }
    cur.push(c);
    chars += c.text.length;
  }
  if (cur.length) batches.push(cur);
}
let made = 0;
let calls = 0;
const retry = [];
const save = (c, data, rate) => {
  writeFileSync(join(audioDir, `${c.stem}.wav`), wavBytes(data, rate));
  made += 1;
  console.log(`  ✓ ${c.stem} · ${c.voice} · ${(data.length / (rate * 2)).toFixed(1)} s`);
};
let out = false;
while (batches.length) {
  const batch = batches.shift();
  const text = batch.map((c) => c.text).join(PAUSE);
  const wav = await speak({ ...batch[0], text });
  calls += 1;
  if (wav === 'quota') { out = true; console.log('Out of requests for today. Run it again tomorrow: recorded clips are kept.'); break; }
  if (!wav) { console.log(`  ✗ ${batch.map((c) => c.stem).join(', ')}: no audio`); continue; }
  const { rate, data } = readWav(wav);
  const words = (await hearWav(wav, batch)) || null;
  let parts = null;
  let said = null;
  if (words) {
    said = alignLines(batch.map((c) => c.text), words);
    const cuts = batch.length > 1 ? cutsBetween(said, quietSeconds(data, rate)) : [];
    const even = (sec) => Math.round(sec * rate) * 2;
    if (cuts) parts = cutAt(data, rate, cuts.map((c) => ({ start: even(c.start), end: even(c.end) })));
  } else parts = batch.length === 1 ? [data] : splitLines(data, rate, batch.length, { weights: batch.map((c) => c.text.length) });
  if (!parts) {
    const half = Math.ceil(batch.length / 2);
    const lost = said ? batch.filter((_, i) => said[i].start === null).map((c) => c.stem) : [];
    console.log(`  ↻ ${batch.length} lines didn't split cleanly${lost.length ? ` (not heard: ${lost.join(', ')})` : ''}: reading them again in two halves`);
    if (batch.length > 1) batches.unshift(batch.slice(0, half), batch.slice(half));
    else retry.push(batch[0]);
    continue;
  }
  batch.forEach((c, i) => {
    if (said ? saysLine(said[i]) : plausible(parts[i].length / (rate * 2), c.text)) save(c, parts[i], rate);
    else {
      if (said) console.log(`  ✗ ${c.stem}: heard "${said[i].heard}"`);
      retry.push(c);
    }
  });
}
for (const c of out ? [] : retry) {
  const wav = await speak(c);
  calls += 1;
  if (wav === 'quota') { console.log('Out of requests for today. Run it again tomorrow: recorded clips are kept.'); break; }
  if (!wav) { console.log(`  ✗ ${c.stem} (${c.voice}): no audio`); continue; }
  const { rate, data } = readWav(wav);
  const words = await hearWav(wav, [c]);
  const said = words && alignLines([c.text], words)[0];
  if (said && !saysLine(said)) { console.log(`  ✗ ${c.stem} read wrong again (heard "${said.heard}"): left for the next run`); continue; }
  save(c, said ? cutAt(data, rate, [])[0] : data, rate);
}
console.log(`Done: ${made} clip${made === 1 ? '' : 's'} from ${calls} request${calls === 1 ? '' : 's'}. They're private: commit them in the content repo, not this one.`);

// Listening: crawl/tools/hear.py (faster-whisper, on this computer) says which words were spoken
// and when. Null when it isn't installed: the caller falls back to pauses and lengths.
async function hear(files, progress = () => {}) {
  if (ears === false) return null;
  const argv = [join(appDir, 'tools', 'hear.py'), ...files];
  const got = new Map();
  const code = await new Promise((done) => {
    const p = spawn(process.env.PYTHON || 'python3', argv, { stdio: ['ignore', 'pipe', 'pipe'] });
    let buf = '';
    let err = '';
    p.stdout.on('data', (d) => {
      buf += d;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        let j = null;
        try { j = JSON.parse(line); } catch { /* not ours */ }
        if (j?.file) { got.set(j.file, j.words); progress(got.size, j.file, j.words); }
      }
    });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', () => done(-1));
    p.on('close', (c) => { if (c && ears === null) console.log(`  (not listening: ${err.trim().split('\n').pop() || 'python3 not found'}. pip install faster-whisper to check clips by ear.)`); done(c); });
  });
  if (code !== 0) { ears = false; return null; }
  ears = true;
  return files.map((f) => got.get(f) || []);
}
async function hearWav(wav, batch) {
  if (ears === false) return null;
  const dir = mkdtempSync(join(tmpdir(), 'crawl-hear-'));
  try {
    const f = join(dir, 'batch.wav');
    writeFileSync(f, wav);
    return (await hear([f]))?.[0] || null;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

async function speak(c) {
  let capped = 0;
  const spokenText = applyPronunciations(c.text, pack?.pronunciations);
  const pHint = pronunciationStyleHint(c.text, pack?.pronunciations);
  const fullStyle = [c.style, pHint].filter(Boolean).join(' ').trim();
  for (const model of MODELS) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      let res;
      try {
        res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
          method: 'POST',
          signal: AbortSignal.timeout(180000),
          headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            input: [{ type: 'user_input', content: [{ type: 'text', text: spokenText, annotations: [{ type: 'speech_metadata', style: fullStyle }] }] }],
            response_format: { type: 'audio' },
            generation_config: { speech_config: [{ voice: c.voice }] },
          }),
        });
      } catch (e) { console.log(`    ${model}: ${e.message}`); continue; }
      const body = await res.text();
      if (res.status === 429) {
        // a day's cap: try the next model; a per-minute cap: wait a little
        if (/per.?day|daily/i.test(body) || Number(res.headers.get('retry-after')) > 120) { console.log(`    ${model}: out of requests for today`); capped += 1; break; }
        console.log(`    ${model}: busy, waiting 25 s`);
        await new Promise((r) => setTimeout(r, 25000));
        continue;
      }
      if (!res.ok) { console.log(`    ${model}: ${res.status} ${body.slice(0, 200)}`); break; }
      const j = JSON.parse(body);
      const audio = (j.steps || []).filter((x) => x.type === 'model_output').flatMap((x) => x.content || []).filter((x) => x.type === 'audio').pop();
      const buf = audio?.data ? Buffer.from(audio.data, 'base64') : null;
      if (buf && buf.toString('ascii', 0, 4) === 'RIFF') return buf;
      console.log(`    ${model}: no WAV in the answer`);
    }
  }
  return capped === MODELS.length ? 'quota' : null;
}
