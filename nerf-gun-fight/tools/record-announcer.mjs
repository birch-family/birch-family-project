#!/usr/bin/env node
// Record Foam Blitz TV Announcer clips in minimal Free-Tier Gemini TTS API calls.
// Uses a high-energy male sports announcer voice ('fenrir') batched with explicit
// <long pause> markers and split locally into valid 24 kHz RIFF WAV files.
//
// Usage:
//   node nerf-gun-fight/tools/record-announcer.mjs           (record missing clips)
//   node nerf-gun-fight/tools/record-announcer.mjs --force   (re-record all clips)

import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir, tmpdir } from 'node:os';
import { spawn } from 'node:child_process';

const toolsDir = dirname(fileURLToPath(import.meta.url));
const appDir = join(toolsDir, '..');
const repoRoot = join(appDir, '..');
const audioDir = join(appDir, 'audio');
const force = process.argv.includes('--force');

const VOICE = 'fenrir';
const STYLE = 'An excitable, high-energy male esports and arena sports announcer calling a live Nerf foam blaster match on TV: bold, crisp, punchy stadium energy with clear enunciation.';
const MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'];
const PAUSE = ' <long pause> <long pause> ';

export const ANNOUNCER_LINES = [
  { id: 'kickoff', text: 'Welcome to Foam Blitz! Let the foam darts fly!' },
  { id: 'kickoff-zones', text: 'Zone Control is live! Capture A, B, and C!' },
  { id: 'kickoff-waves', text: 'Co-op Wave Defense! Hold the fort together!' },
  { id: 'double-tag', text: 'Double tag! Back-to-back foam fury!' },
  { id: 'triple-tag', text: 'Triple tag! Somebody stop them!' },
  { id: 'mega-snipe', text: 'Bullseye! MegaLance snipe from downtown!' },
  { id: 'dart-bomb', text: 'Kaboom! Dart bomb devastation!' },
  { id: 'clutch-tag', text: 'Clutch survival! Still standing and gets the tag!' },
  { id: 'streak', text: 'On fire! Unstoppable foam streak!' },
  { id: 'zone-defender', text: 'Denied! Huge zone defense right on the point!' },
  { id: 'boss-down', text: 'Boss down! The Mega Boss has been eliminated!' },
  { id: 'match-winner', text: 'Match point! What a finish!' },
  { id: 'instant-replay', text: 'Check this out on the instant replay!' },
  { id: 'potg', text: 'And now, your Play of the Game!' },
  { id: 'zone-blue-a', text: 'Blue squad captures Zone A!' },
  { id: 'zone-blue-b', text: 'Blue squad locks down Zone B!' },
  { id: 'zone-blue-c', text: 'Blue squad takes Zone C!' },
  { id: 'zone-orange-a', text: 'Orange squad captures Zone A!' },
  { id: 'zone-orange-b', text: 'Orange squad locks down Zone B!' },
  { id: 'zone-orange-c', text: 'Orange squad takes Zone C!' },
  { id: 'zone-fortified', text: 'Zone fortified! Double points online!' },
  { id: 'triple-cap-blue', text: 'Total domination! Blue squad holds all three zones!' },
  { id: 'triple-cap-orange', text: 'Total domination! Orange squad holds all three zones!' },
  { id: 'blue-wins', text: 'Blue squad takes the victory!' },
  { id: 'orange-wins', text: 'Orange squad wins the match!' },
  { id: 'wave-incoming', text: 'Next wave incoming! Reload your blasters!' },
  { id: 'boss-incoming', text: 'Warning! Mega Boss entering the arena!' },
];

function readWav(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF') throw new Error('Not a RIFF WAV');
  let offset = 12;
  let rate = 24000;
  let data = null;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const sz = buf.readUInt32LE(offset + 4);
    if (id === 'fmt ') rate = buf.readUInt32LE(offset + 12);
    else if (id === 'data') { data = buf.subarray(offset + 8, offset + 8 + sz); break; }
    offset += 8 + sz + (sz % 2);
  }
  if (!data) throw new Error('No data chunk in WAV');
  return { rate, data };
}

function makeWav(pcm, rate = 24000) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function windowRms(pcm, startSample, count) {
  let sum = 0;
  const end = Math.min(pcm.length / 2, startSample + count);
  const n = Math.max(1, end - startSample);
  for (let i = startSample; i < end; i += 1) {
    const v = pcm.readInt16LE(i * 2);
    sum += v * v;
  }
  return Math.sqrt(sum / n);
}

function trimSilence(pcm, rate, padMs = 100) {
  const win = Math.round(rate * 0.02);
  const totalSamples = Math.floor(pcm.length / 2);
  let first = 0;
  let last = totalSamples;
  for (let s = 0; s < totalSamples; s += win) {
    if (windowRms(pcm, s, win) >= 240) { first = s; break; }
  }
  for (let s = totalSamples - win; s >= first; s -= win) {
    if (windowRms(pcm, s, win) >= 240) { last = Math.min(totalSamples, s + win); break; }
  }
  const pad = Math.round((rate * padMs) / 1000);
  const a = Math.max(0, first - pad);
  const b = Math.min(totalSamples, last + pad);
  return pcm.subarray(a * 2, b * 2);
}

/** Find silent spans (in sample indices) and pick the N-1 best boundaries weighted by expected character share. */
function splitBySilence(pcm, rate, lines) {
  const n = lines.length;
  if (n <= 1) return [trimSilence(pcm, rate)];

  const win = Math.round(rate * 0.02); // 20ms windows
  const totalSamples = Math.floor(pcm.length / 2);
  const spans = [];
  let inSilent = false;
  let spanStart = 0;

  for (let s = 0; s < totalSamples; s += win) {
    const rms = windowRms(pcm, s, win);
    if (rms < 260) {
      if (!inSilent) { inSilent = true; spanStart = s; }
    } else if (inSilent) {
      inSilent = false;
      const lenSec = (s - spanStart) / rate;
      if (spanStart > rate * 0.3 && s < totalSamples - rate * 0.3 && lenSec >= 0.45) {
        spans.push({ start: spanStart, end: s, mid: Math.floor((spanStart + s) / 2), lenSec });
      }
    }
  }

  if (spans.length < n - 1) return null;

  // Dynamic programming / greedy selection combining pause length + expected position by text share
  const totalChars = lines.reduce((acc, l) => acc + l.text.length, 0);
  const expectedFracs = [];
  let cum = 0;
  for (let i = 0; i < n - 1; i += 1) {
    cum += lines[i].text.length;
    expectedFracs.push(cum / totalChars);
  }

  // Pick N-1 strictly increasing spans maximizing pause length while staying close to expected fraction
  const K = n - 1;
  const M = spans.length;
  const dp = Array.from({ length: K + 1 }, () => new Float64Array(M + 1).fill(-1e9));
  const back = Array.from({ length: K + 1 }, () => new Int32Array(M + 1).fill(-1));
  for (let j = 0; j <= M; j += 1) dp[0][j] = 0;

  for (let i = 1; i <= K; i += 1) {
    const expFrac = expectedFracs[i - 1];
    for (let j = i; j <= M; j += 1) {
      const sp = spans[j - 1];
      const frac = sp.mid / totalSamples;
      const posPenalty = Math.abs(frac - expFrac) * 6.0;
      const spanScore = Math.min(sp.lenSec, 3.0) * 2.2 - posPenalty;
      for (let p = i - 1; p < j; p += 1) {
        const cand = dp[i - 1][p] + spanScore;
        if (cand > dp[i][j]) {
          dp[i][j] = cand;
          back[i][j] = p;
        }
      }
    }
  }

  let bestJ = K;
  for (let j = K; j <= M; j += 1) {
    if (dp[K][j] > dp[K][bestJ]) bestJ = j;
  }

  const chosen = [];
  let curJ = bestJ;
  for (let i = K; i >= 1; i -= 1) {
    chosen.unshift(spans[curJ - 1]);
    curJ = back[i][curJ];
  }

  const slices = [];
  let prevSample = 0;
  for (const sp of chosen) {
    slices.push(trimSilence(pcm.subarray(prevSample * 2, sp.mid * 2), rate));
    prevSample = sp.mid;
  }
  slices.push(trimSilence(pcm.subarray(prevSample * 2), rate));
  return slices;
}

async function hearWithWhisper(wavBuf) {
  const hearScript = join(repoRoot, 'crawl', 'tools', 'hear.py');
  if (!existsSync(hearScript)) return null;
  const dir = mkdtempSync(join(tmpdir(), 'nerf-hear-'));
  const file = join(dir, 'batch.wav');
  writeFileSync(file, wavBuf);
  try {
    const py = process.env.PYTHON || 'python';
    return await new Promise((resolve) => {
      const proc = spawn(py, [hearScript, file], { stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      proc.stdout.on('data', (d) => { out += d; });
      proc.on('error', () => resolve(null));
      proc.on('close', (code) => {
        if (code !== 0) { resolve(null); return; }
        for (const line of out.split('\n')) {
          try {
            const j = JSON.parse(line);
            if (j?.words) { resolve(j.words); return; }
          } catch { /* ignore */ }
        }
        resolve(null);
      });
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function speakBatch(key, text) {
  for (const model of MODELS) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      let res;
      try {
        res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
          method: 'POST',
          signal: AbortSignal.timeout(120000),
          headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            input: [{ type: 'user_input', content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style: STYLE }] }] }],
            response_format: { type: 'audio' },
            generation_config: { speech_config: [{ voice: VOICE }] },
          }),
        });
      } catch (e) {
        console.log(`  ${model}: ${e.message}`);
        continue;
      }
      const body = await res.text();
      if (res.status === 429) {
        if (/per.?day|daily/i.test(body) || Number(res.headers.get('retry-after')) > 120) {
          console.log(`  ${model}: daily quota reached, failing over`);
          break;
        }
        console.log(`  ${model}: rate limited, waiting 22s...`);
        await new Promise((r) => setTimeout(r, 22000));
        continue;
      }
      if (!res.ok) {
        console.log(`  ${model}: HTTP ${res.status} ${body.slice(0, 180)}`);
        break;
      }
      const j = JSON.parse(body);
      const audio = (j.steps || [])
        .filter((x) => x.type === 'model_output')
        .flatMap((x) => x.content || [])
        .filter((x) => x.type === 'audio')
        .pop();
      const buf = audio?.data ? Buffer.from(audio.data, 'base64') : null;
      if (buf && buf.toString('ascii', 0, 4) === 'RIFF') return buf;
    }
  }
  return null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const key = (
    process.env.GEMINI_API_KEY ||
    (existsSync(join(homedir(), '.config/gemini-api/api-key.txt'))
      ? readFileSync(join(homedir(), '.config/gemini-api/api-key.txt'), 'utf8')
      : '')
  ).trim();
  if (!key) {
    console.error('No Gemini API key found in GEMINI_API_KEY or ~/.config/gemini-api/api-key.txt');
    process.exit(1);
  }

  mkdirSync(audioDir, { recursive: true });
  const todo = ANNOUNCER_LINES.filter((c) => force || !existsSync(join(audioDir, `${c.id}.wav`)));
  if (!todo.length) {
    console.log(`All ${ANNOUNCER_LINES.length} announcer clips already exist in ${audioDir}`);
    process.exit(0);
  }

  // Batch up to 14 lines per API call (2 calls total for all 27 clips!)
  const batches = [];
  for (let i = 0; i < todo.length; i += 14) {
    batches.push(todo.slice(i, i + 14));
  }

  console.log(`Recording ${todo.length} Foam Blitz announcer clips (voice: ${VOICE}) in ${batches.length} batched API call(s)...`);

  let alignMod = null;
  let wavSplitMod = null;
  try {
    alignMod = await import('../../crawl/src/align.js');
    wavSplitMod = await import('../../crawl/src/wavsplit.js');
  } catch { /* fallback to built-in silence splitter */ }

  let saved = 0;
  let calls = 0;

  while (batches.length) {
    const batch = batches.shift();
    const text = batch.map((c) => c.text).join(PAUSE);
    const wav = await speakBatch(key, text);
    calls += 1;
    if (!wav) {
      console.error(`  ✗ Batch failed (${batch.map((c) => c.id).join(', ')})`);
      continue;
    }

    const { rate, data } = readWav(wav);
    let parts = null;

    // Prefer exact word-aligned cuts via faster-whisper if installed
    if (alignMod && wavSplitMod) {
      const words = await hearWithWhisper(wav);
      if (words && words.length) {
        const said = alignMod.alignLines(batch.map((c) => c.text), words);
        const cuts = batch.length > 1 ? alignMod.cutsBetween(said, wavSplitMod.quietSeconds(data, rate)) : [];
        if (cuts) {
          const even = (sec) => Math.round(sec * rate) * 2;
          parts = wavSplitMod.cutAt(data, rate, cuts.map((c) => ({ start: even(c.start), end: even(c.end) })));
          console.log(`  (aligned ${batch.length} clips via Whisper)`);
        }
      }
    }

    if (!parts) {
      parts = splitBySilence(data, rate, batch);
      if (parts) console.log(`  (split ${batch.length} clips via silence spans)`);
    }

    if (!parts || parts.length !== batch.length) {
      if (batch.length > 1) {
        const mid = Math.ceil(batch.length / 2);
        console.log(`  ↻ Re-batching ${batch.length} lines into two halves for clean split`);
        batches.unshift(batch.slice(0, mid), batch.slice(mid));
      } else {
        console.error(`  ✗ Could not extract single clip: ${batch[0].id}`);
      }
      continue;
    }

    batch.forEach((c, idx) => {
      const pcm = parts[idx];
      const dur = pcm.length / (rate * 2);
      const expected = Math.max(1.0, c.text.length / 15);
      const ok = dur >= Math.max(0.65, expected * 0.35) && dur <= Math.max(5.5, expected * 2.8);
      if (!ok) {
        console.log(`  ⚠ ${c.id}: unusual duration ${dur.toFixed(2)}s (expected ~${expected.toFixed(1)}s) — still saving, verify by ear`);
      }
      writeFileSync(join(audioDir, `${c.id}.wav`), makeWav(pcm, rate));
      saved += 1;
      console.log(`  ✓ ${c.id}.wav (${dur.toFixed(2)}s) — "${c.text}"`);
    });
  }

  console.log(`\nDone: saved ${saved}/${todo.length} clips in ${calls} API call(s) -> ${audioDir}`);
}
