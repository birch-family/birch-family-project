// Browser-safe Gemini API client for the Golden Puppy Names Couch Show.
// Uses the current Gemini Interactions REST API (/v1beta/interactions) with:
//   - gemini-helium (default) for creative nickname/theme/wordplay detective scripting
//   - gemini-3.8-flash-tts (fallback gemini-3.8-flash-lite-tts) for expressive host narration
// API keys stay strictly in this browser's localStorage and are never committed or sent elsewhere.

import {
  buildAnonymousBuckets,
  buildLocalShowPlan,
  sanitizeClueText,
  shuffleAnonymousParade,
} from './detective.js';
import { cleanName, normalizeKey } from './logic.js';

const INTERACTIONS_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';

export const GEMINI_KEY_STORAGE = 'puppy-names-gemini-key';
const CRAWL_SHARED_KEY_STORAGE = 'crawl-ai-gm-key';
export const GEMINI_SETTINGS_STORAGE = 'puppy-names-host-settings';

export const HOST_MODELS = [
  { id: 'gemini-helium', label: 'Gemini Helium (Recommended · Fast & Clever)' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon (Extra Witty Show Host)' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Fast General)' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Budget)' },
];

export const HOST_VOICES = [
  {
    id: 'laomedeia',
    label: 'Laomedeia · Bright Game-Show Host',
    style: 'Warm, playful, enthusiastic family game-show host speaking to parents and kids on the couch about naming their future golden retriever puppy. Upbeat, cozy, witty, with gentle suspense before each clue.',
  },
  {
    id: 'kore',
    label: 'Kore · Warm Cozy Storyteller',
    style: 'Warm, cheerful, friendly storyteller hosting a fun family reveal night on the couch. Expressive, clear, joyful, and natural.',
  },
  {
    id: 'puck',
    label: 'Puck · Playful & Witty Sidekick',
    style: 'Playful, light-hearted, cheeky family party host who loves clever wordplay and dog puns. Energetic and fun for kids and parents.',
  },
  {
    id: 'algenib',
    label: 'Algenib · Classic TV Announcer',
    style: 'Warm, theatrical, smiling television host guiding a family through a suspenseful puppy-name reveal show with playful dramatic beats.',
  },
];

const MODEL_FALLBACKS = ['gemini-helium', 'gemini-4-hydrogen', 'gemini-4-neon', 'gemini-3.5-flash-lite'];
const TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'];

export function loadSavedGeminiKey() {
  try {
    return (
      localStorage.getItem(GEMINI_KEY_STORAGE) ||
      localStorage.getItem(CRAWL_SHARED_KEY_STORAGE) ||
      ''
    ).trim();
  } catch {
    return '';
  }
}

export function saveGeminiKey(key) {
  const clean = String(key || '').trim();
  try {
    if (clean) localStorage.setItem(GEMINI_KEY_STORAGE, clean);
    else localStorage.removeItem(GEMINI_KEY_STORAGE);
  } catch { /* ignore private mode */ }
}

export function loadHostSettings() {
  const defaults = { model: 'gemini-helium', voice: 'laomedeia', music: true };
  try {
    const raw = JSON.parse(localStorage.getItem(GEMINI_SETTINGS_STORAGE) || 'null');
    if (!raw || typeof raw !== 'object') return defaults;
    return {
      model: HOST_MODELS.some((m) => m.id === raw.model) ? raw.model : defaults.model,
      voice: HOST_VOICES.some((v) => v.id === raw.voice) ? raw.voice : defaults.voice,
      music: raw.music !== undefined ? Boolean(raw.music) : true,
    };
  } catch {
    return defaults;
  }
}

export function saveHostSettings(next) {
  try {
    localStorage.setItem(GEMINI_SETTINGS_STORAGE, JSON.stringify(next));
  } catch { /* ignore */ }
}

export function voiceSpecFor(voiceId) {
  return HOST_VOICES.find((v) => v.id === voiceId) || HOST_VOICES[0];
}

export function parseInteractionsText(j) {
  if (!j || typeof j !== 'object') return '';
  const steps = Array.isArray(j.steps) ? j.steps : [];
  const texts = steps
    .filter((s) => s?.type === 'model_output')
    .flatMap((s) => s.content || [])
    .filter((c) => c?.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text);
  if (texts.length) return texts.join('\n').trim();
  const outputs = Array.isArray(j.outputs) ? j.outputs : [];
  return outputs.filter((o) => typeof o?.text === 'string').map((o) => o.text).join('\n').trim();
}

export function parseInteractionsAudio(j) {
  if (!j || typeof j !== 'object') return null;
  const steps = Array.isArray(j.steps) ? j.steps : [];
  const audio = steps
    .filter((s) => s?.type === 'model_output')
    .flatMap((s) => s.content || [])
    .filter((c) => c?.type === 'audio' && typeof c.data === 'string')
    .pop();
  if (!audio?.data) return null;
  const bin = atob(audio.data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  // Check RIFF WAV header
  if (bytes.length < 44 || bytes[0] !== 0x52 || bytes[1] !== 0x49 || bytes[2] !== 0x46 || bytes[3] !== 0x46) return null;
  return bytes;
}

function extractApiError(body, status) {
  let msg = `HTTP ${status}`;
  try {
    const parsed = JSON.parse(body);
    const obj = Array.isArray(parsed) ? parsed[0] : parsed;
    msg = obj?.error?.message || obj?.message || msg;
  } catch { /* plain text */ }
  return msg;
}

function parseJsonLoose(text) {
  const clean = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  return JSON.parse(clean);
}

const SHOW_SCHEMA = {
  type: 'object',
  properties: {
    welcomeNarration: { type: 'string' },
    intermissionPrompt: { type: 'string' },
    paradeIntro: { type: 'string' },
    paradeOutro: { type: 'string' },
    connections: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['exact', 'nickname', 'theme', 'wordplay'] },
          emoji: { type: 'string' },
          bridgeLabel: { type: 'string' },
          clueTitle: { type: 'string' },
          clueNarration: { type: 'string' },
          walkthroughNarration: { type: 'string' },
          nodes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                hop: { type: 'string' },
              },
              required: ['name', 'hop'],
            },
          },
        },
        required: ['kind', 'emoji', 'bridgeLabel', 'clueTitle', 'clueNarration', 'walkthroughNarration', 'nodes'],
      },
    },
  },
  required: ['welcomeNarration', 'intermissionPrompt', 'paradeIntro', 'paradeOutro', 'connections'],
};

const SYSTEM_PROMPT = `You are the joyful, witty, family-friendly game-show host for a family sitting on the couch choosing a girl dog name for their future Golden Retriever puppy.
You are given 4 anonymous lists (List A, List B, List C, List D). Never guess or mention who owns any list.

Your job is to create a hilarious, heartwarming 3-act reveal show in JSON:
1. Act 1 (Clues — STRICT NO SPOILERS!):
   - Find 4 to 7 fun connections across DIFFERENT anonymous lists:
     - "exact": tease whether there are exact duplicate matches across lists (how many, if any) WITHOUT naming them!
     - "nickname": creative nickname overlaps or multi-hop nickname wordplay! For example: "Hazel -> Hazelnut -> Nut" and "Buttercup -> Butternut -> Nut" share the goofy nickname bridge "Little Nut"! Look hard for clever nickname chains, rhyming nicknames, or shared short forms!
     - "theme": shared themes across lists (e.g., Sweet Bakery, Sunlit Flowers, Cozy Autumn, Woodland, Golden Sunshine, Storybook Royalty, Fruits, etc.).
     - "wordplay": fun phonetic patterns, double letters, bouncy endings, or silly pairs.
   - CRITICAL RULE FOR ACT 1: In welcomeNarration, clueTitle, clueNarration, and bridgeLabel, NEVER say or include ANY of the actual entered dog names! Only talk about the nicknames, themes, puns, and mystery counts so the family can guess on the couch!
2. Act 3 (Graphical Connection Walkthrough):
   - In walkthroughNarration and nodes[], DO reveal the real dog names from the lists and explain step-by-step how you drew the connection (e.g. "Hazel -> Hazelnut -> Nut").
   - Every node.name MUST be an exact name that appeared in the input lists, and node.hop is a short 2–5 word label showing the bridge hop (e.g. "Hazelnut → Nut" or "Picked 3×").
   - Keep every narration concise (1–2 crisp spoken sentences, warm and fun to hear aloud!).`;

/**
 * Normalizes a Gemini JSON response into our verified ShowPlan shape and runs
 * strict anti-spoiler sanitization on every Act 1 clue field.
 */
export function compileGeminiShowPlan(raw, listsMap, { seed = null } = {}) {
  const local = buildLocalShowPlan(listsMap, { seed });
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.connections) || !raw.connections.length) {
    return local;
  }

  // Build map of valid entered names & counts
  const validByKey = new Map();
  const allNames = [];
  for (const bucket of Object.values(listsMap || {})) {
    for (const item of bucket || []) {
      const cleaned = cleanName(item);
      const key = normalizeKey(cleaned);
      if (!cleaned || !key) continue;
      allNames.push(cleaned);
      if (!validByKey.has(key)) validByKey.set(key, { name: cleaned, count: 0 });
    }
  }
  for (const listArr of Object.values(listsMap || {})) {
    const seen = new Set();
    for (const item of listArr || []) {
      const k = normalizeKey(item);
      if (k && !seen.has(k) && validByKey.has(k)) {
        seen.add(k);
        validByKey.get(k).count += 1;
      }
    }
  }

  const compiledConnections = [];
  raw.connections.slice(0, 7).forEach((c, idx) => {
    const nodes = [];
    const seenNodes = new Set();
    for (const n of Array.isArray(c.nodes) ? c.nodes : []) {
      const k = normalizeKey(n?.name);
      const match = validByKey.get(k);
      if (!match || seenNodes.has(k)) continue;
      seenNodes.add(k);
      nodes.push({
        name: match.name,
        hop: cleanName(n?.hop || c.bridgeLabel || 'Match').slice(0, 34),
        count: match.count,
      });
    }
    if (!nodes.length) return;
    const kind = ['exact', 'nickname', 'theme', 'wordplay'].includes(c.kind) ? c.kind : 'theme';
    compiledConnections.push({
      id: `gem-${idx}-${kind}`,
      kind,
      emoji: String(c.emoji || '✨').slice(0, 4),
      bridgeLabel: sanitizeClueText(String(c.bridgeLabel || 'Connection').slice(0, 40), allNames),
      clueTitle: sanitizeClueText(String(c.clueTitle || 'Mystery Link!').slice(0, 72), allNames),
      clueNarration: sanitizeClueText(String(c.clueNarration || ''), allNames),
      walkthroughNarration: String(c.walkthroughNarration || '').trim(),
      nodes: nodes.slice(0, 6),
    });
  });

  if (!compiledConnections.length) return local;

  const paradeDeck = shuffleAnonymousParade(listsMap, { seed });
  const totalEntries = paradeDeck.length;

  const clueSlides = [
    {
      id: 'welcome',
      kind: 'welcome',
      emoji: '🐾',
      kicker: 'Act 1 · Gemini Mystery Host',
      title: 'Welcome to the Golden Puppy Name Show!',
      narration: sanitizeClueText(raw.welcomeNarration || local.clueSlides[0].narration, allNames),
      mysteryCount: totalEntries,
      bridgeLabel: `${totalEntries} Secret Picks Locked`,
      connectionId: null,
    },
    ...compiledConnections.map((conn, idx) => ({
      id: `clue-${conn.id}`,
      kind: conn.kind,
      emoji: conn.emoji,
      kicker: `Clue ${idx + 1} of ${compiledConnections.length} · ${conn.kind === 'nickname' ? 'Nickname Link' : conn.kind === 'theme' ? 'Shared Theme' : conn.kind === 'wordplay' ? 'Word Fun' : 'Mystery Check'}`,
      title: conn.clueTitle,
      narration: conn.clueNarration,
      mysteryCount: conn.nodes.length,
      bridgeLabel: conn.bridgeLabel,
      connectionId: conn.id,
    })),
  ];

  return {
    source: 'gemini',
    totalEntries,
    uniqueCount: validByKey.size,
    intermissionPrompt: sanitizeClueText(raw.intermissionPrompt || local.intermissionPrompt, allNames),
    paradeIntro: sanitizeClueText(raw.paradeIntro || local.paradeIntro, allNames),
    paradeOutro: String(raw.paradeOutro || local.paradeOutro).trim(),
    clueSlides,
    paradeDeck,
    connections: compiledConnections,
  };
}

/** Calls Gemini Interactions API to generate a custom family couch show plan. */
export async function generateGeminiShowPlan({
  apiKey,
  model = 'gemini-helium',
  listsMap,
  seed = null,
  fetchImpl = fetch,
  timeoutMs = 30000,
}) {
  const key = String(apiKey || '').trim();
  if (!key) return { ok: false, error: 'Missing Gemini API key.' };

  const buckets = buildAnonymousBuckets(listsMap, { seed });
  const userPrompt = `Here are the ${buckets.length} anonymous family girl dog name lists for our future Golden Retriever puppy:\n${JSON.stringify(buckets, null, 2)}\n\nCreate a joyful, hilarious 3-act reveal show JSON following the schema. Remember: NEVER reveal any actual entered dog names in Act 1 clues!`;

  const tries = [model, ...MODEL_FALLBACKS.filter((m) => m !== model)];
  const attempts = [];

  for (const m of tries) {
    try {
      const res = await fetchImpl(INTERACTIONS_URL, {
        method: 'POST',
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined,
        headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: m,
          system_instruction: SYSTEM_PROMPT,
          input: userPrompt,
          response_format: { type: 'text', mime_type: 'application/json', schema: SHOW_SCHEMA },
        }),
      });
      const body = await res.text();
      if (!res.ok) {
        const msg = extractApiError(body, res.status);
        attempts.push(`${m}: ${msg}`);
        if ((res.status === 429 || res.status === 503 || res.status === 404) && m !== tries.at(-1)) continue;
        return { ok: false, error: attempts.join(' → ') };
      }
      const rawJson = JSON.parse(body);
      const parsed = parseJsonLoose(parseInteractionsText(rawJson));
      const plan = compileGeminiShowPlan(parsed, listsMap, { seed });
      return { ok: true, plan, model: m };
    } catch (e) {
      attempts.push(`${m}: ${e?.message || String(e)}`);
    }
  }
  return { ok: false, error: attempts.join(' → ') || 'Could not reach Gemini.' };
}

/** Synthesizes expressive WAV host narration via Gemini 3.8 Flash TTS. */
export async function synthesizeGeminiVoice({
  apiKey,
  text,
  voice = 'laomedeia',
  style = '',
  fetchImpl = fetch,
  timeoutMs = 25000,
}) {
  const key = String(apiKey || '').trim();
  const clean = String(text || '').trim();
  if (!key || !clean) return { ok: false, error: 'Missing API key or text' };

  let lastErr = 'TTS failed';
  for (const m of TTS_MODELS) {
    try {
      const res = await fetchImpl(INTERACTIONS_URL, {
        method: 'POST',
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined,
        headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: m,
          input: [
            {
              type: 'user_input',
              content: [
                {
                  type: 'text',
                  text: clean,
                  annotations: style ? [{ type: 'speech_metadata', style }] : undefined,
                },
              ],
            },
          ],
          response_format: { type: 'audio' },
          generation_config: { speech_config: [{ voice }] },
        }),
      });
      const body = await res.text();
      if (!res.ok) {
        lastErr = `${m}: ${extractApiError(body, res.status)}`;
        if ((res.status === 429 || res.status === 503) && m !== TTS_MODELS.at(-1)) continue;
        return { ok: false, error: lastErr };
      }
      const bytes = parseInteractionsAudio(JSON.parse(body));
      if (bytes) return { ok: true, bytes, model: m };
      lastErr = `${m}: no audio returned`;
    } catch (e) {
      lastErr = `${m}: ${e?.message || String(e)}`;
    }
  }
  return { ok: false, error: lastErr };
}

/** Quick API key verification for the Host Setup drawer. */
export async function testGeminiHostKey({ apiKey, model = 'gemini-helium', fetchImpl = fetch }) {
  const key = String(apiKey || '').trim();
  if (!key) return { ok: false, error: 'Paste a Gemini API key first.' };
  const tries = [model, ...MODEL_FALLBACKS.filter((m) => m !== model)];
  let lastErr = 'Unable to connect.';
  for (const m of tries) {
    try {
      const res = await fetchImpl(INTERACTIONS_URL, {
        method: 'POST',
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined,
        headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: m,
          input: 'Say a cheerful 6-word welcome for a golden retriever puppy naming show.',
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: { type: 'object', properties: { reply: { type: 'string' } }, required: ['reply'] },
          },
        }),
      });
      const body = await res.text();
      if (!res.ok) {
        lastErr = `${m}: ${extractApiError(body, res.status)}`;
        if ((res.status === 429 || res.status === 503 || res.status === 404) && m !== tries.at(-1)) continue;
        return { ok: false, error: lastErr };
      }
      const parsed = parseJsonLoose(parseInteractionsText(JSON.parse(body)));
      return { ok: true, model: m, reply: String(parsed?.reply || 'Ready for the show!') };
    } catch (e) {
      lastErr = `${m}: ${e?.message || String(e)}`;
    }
  }
  return { ok: false, error: lastErr };
}
