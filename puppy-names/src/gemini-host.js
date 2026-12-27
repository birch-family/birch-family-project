// Browser-safe Gemini API client & Chat AI Handoff utilities for the Puppy Names Couch Show.
// Uses the current Gemini Interactions REST API (/v1beta/interactions) with:
//   - gemini-4-carbon (default) for deepest creative nickname/theme/wordplay detective work
//   - gemini-3.8-flash-tts (fallback gemini-3.8-flash-lite-tts) for expressive host narration
// Also provides a zero-deploy Copy Anonymous Prompt -> Paste Custom Show Script workflow so
// any frontier chat assistant can author a custom 3-act show live on couch night!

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
export const CUSTOM_SCRIPT_STORAGE = 'puppy-names-custom-script';

export const HOST_MODELS = [
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (Default · Deepest Creative Detective)' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon (Fast Frontier Host)' },
  { id: 'gemini-helium', label: 'Gemini Helium (Fast & Token-Efficient)' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (General Fast)' },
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

const MODEL_FALLBACKS = [
  'gemini-4-carbon',
  'gemini-4-neon',
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
];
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
  const defaults = { model: 'gemini-4-carbon', voice: 'laomedeia', music: true };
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

export function loadSavedCustomScript() {
  try {
    return sessionStorage.getItem(CUSTOM_SCRIPT_STORAGE) || '';
  } catch {
    return '';
  }
}

export function saveCustomScript(text) {
  const clean = String(text || '').trim();
  try {
    if (clean) sessionStorage.setItem(CUSTOM_SCRIPT_STORAGE, clean);
    else sessionStorage.removeItem(CUSTOM_SCRIPT_STORAGE);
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
  const s = String(text || '').trim();
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced) return JSON.parse(fenced[1].trim());
  const firstBrace = s.indexOf('{');
  const lastBrace = s.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return JSON.parse(s.slice(firstBrace, lastBrace + 1));
  }
  return JSON.parse(s);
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

const SYSTEM_PROMPT = `You are the joyful, wildly clever, family-friendly game-show host for a family sitting on the couch choosing a girl dog name for their future Golden Retriever puppy.
You are given anonymous lists (List A, List B, List C, List D, and possibly Special Guest lists List E, List F…). Never guess or mention who owns any list.

Your job is to craft an unforgettable, hilarious 3-act reveal show in JSON:
1. Act 1 (Mystery Clues — STRICT NO SPOILERS!):
   - Dig deep across DIFFERENT anonymous lists and find 5 to 8 awesome connections:
     - "exact": tease exact duplicate matches across lists (how many / if unanimous) WITHOUT naming them! If there are zero exact duplicates, celebrate that every spelling is unique and hype up the nickname & theme bridges!
     - "nickname": look hard for creative nickname overlaps, rhyming nicknames, AND multi-hop nickname wordplay! For example: "Hazel -> Hazelnut -> Nut" and "Buttercup -> Butternut -> Nut" connect through the goofy shared nickname "Little Nut"! Look for playful leaps like that across ANY unexpected names!
     - "theme": discover surprising shared themes across lists (food/bakery, flowers/nature, golden glow, movies/books/pop culture, mythology, cozy autumn, travel/places, gemstones, retro grandma names, spunky sidekicks, etc.).
     - "wordplay": fun phonetic echoes, rhymes, double letters, bouncy endings, or silly two-name combos.
   - CRITICAL RULE FOR ACT 1: In welcomeNarration, clueTitle, clueNarration, and bridgeLabel, NEVER say or include ANY of the actual entered dog names! Only talk about the nicknames, themes, puns, and mystery counts so the family can laugh and guess on the couch!
2. Act 3 (Graphical Connection Walkthrough):
   - In walkthroughNarration and nodes[], DO reveal the real dog names from the lists and explain step-by-step how you drew each connection (e.g., "Hazel becomes Hazelnut — Nut! And Buttercup becomes Butternut — Nut!").
   - Every node.name MUST be an exact name that appeared in the input lists, and node.hop is a short 2–5 word label showing the bridge hop (e.g. "Hazelnut → Nut" or "Picked 3×").
   - Keep every narration punchy and joyful (1–2 crisp spoken sentences that sound amazing read aloud!).`;

/**
 * Builds a complete, ready-to-paste prompt for handing off the anonymous lists to
 * an external frontier chat assistant (like Antigravity) with zero code changes or deploys!
 */
export function buildChatHandoffPrompt(listsMap, { seed = null } = {}) {
  const buckets = buildAnonymousBuckets(listsMap, { seed });
  const totalPicks = buckets.reduce((sum, b) => sum + b.names.length, 0);
  return [
    'Please act as our witty, joyful Golden Retriever Puppy Names Couch Show Detective!',
    `Below are ${buckets.length} ANONYMOUS lists (${totalPicks} total picks). Do NOT reveal or guess who owns any list.`,
    '',
    'Find our best connections across DIFFERENT lists:',
    '1. Exact duplicate overlaps (tease how many without naming them in Act 1)',
    '2. Creative nickname overlaps & multi-hop wordplay leaps (for example: Hazel → Hazelnut → Nut AND Buttercup → Butternut → Nut share "Little Nut"!)',
    '3. Shared themes (food, nature, books/movies, sunshine, cozy vibes, etc.)',
    '4. Fun wordplay / sound patterns',
    '',
    'CRITICAL RULE: In `welcomeNarration`, `clueTitle`, `clueNarration`, `bridgeLabel`, `intermissionPrompt`, and `paradeIntro`, DO NOT mention ANY of the actual entered dog names! Only reveal the real names inside `walkthroughNarration` and `nodes[].name` (which appear in Act 3 after the scrambled parade). Every `nodes[].name` must exactly match a name from the lists below.',
    '',
    'Anonymous lists:',
    JSON.stringify(buckets, null, 2),
    '',
    'Return ONLY a single ```json code block matching this exact schema so I can paste it straight back into the Puppy Names app:',
    '```json',
    JSON.stringify({
      welcomeNarration: '1-2 warm couch-show welcome sentences (NO real dog names!)',
      intermissionPrompt: 'Ask if we are ready to hear all the names scrambled anonymously!',
      paradeIntro: 'Short hype intro before reading the jumbled names',
      paradeOutro: 'Short transition from the jumbled parade to the graphical connection web',
      connections: [
        {
          kind: 'exact | nickname | theme | wordplay',
          emoji: '🥜',
          bridgeLabel: 'Short bridge/theme label (NO real dog names!)',
          clueTitle: 'Fun Act 1 slide headline (NO real dog names!)',
          clueNarration: '1-2 playful spoken Act 1 clue sentences (NO real dog names!)',
          walkthroughNarration: 'Act 3 payoff narration explaining HOW you connected the real names!',
          nodes: [
            { name: 'Exact Name From Lists', hop: 'Short hop e.g. Hazelnut → Nut' },
          ],
        },
      ],
    }, null, 2),
    '```',
  ].join('\n');
}

/**
 * Normalizes a Gemini or Chat-imported JSON show script into our verified ShowPlan shape
 * and enforces strict anti-spoiler sanitization on every Act 1 clue field.
 */
export function compileGeminiShowPlan(raw, listsMap, { seed = null, source = 'gemini' } = {}) {
  const local = buildLocalShowPlan(listsMap, { seed });
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.connections) || !raw.connections.length) {
    return local;
  }

  const validByKey = new Map();
  const allNames = [];
  const activeBuckets = Object.values(listsMap || {}).filter((arr) => Array.isArray(arr) && arr.length > 0);
  const totalLists = Math.max(1, activeBuckets.length);

  for (const bucket of activeBuckets) {
    const seenInBucket = new Set();
    for (const item of bucket) {
      const cleaned = cleanName(item);
      const key = normalizeKey(cleaned);
      if (!cleaned || !key) continue;
      allNames.push(cleaned);
      if (!validByKey.has(key)) validByKey.set(key, { name: cleaned, count: 0 });
      if (!seenInBucket.has(key)) {
        seenInBucket.add(key);
        validByKey.get(key).count += 1;
      }
    }
  }

  const compiledConnections = [];
  raw.connections.slice(0, 8).forEach((c, idx) => {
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
        totalLists,
      });
    }
    if (!nodes.length) return;
    const kind = ['exact', 'nickname', 'theme', 'wordplay'].includes(c.kind) ? c.kind : 'theme';
    compiledConnections.push({
      id: `ai-${idx}-${kind}`,
      kind,
      emoji: String(c.emoji || '✨').slice(0, 4),
      bridgeLabel: sanitizeClueText(String(c.bridgeLabel || 'Connection').slice(0, 42), allNames),
      clueTitle: sanitizeClueText(String(c.clueTitle || 'Mystery Link!').slice(0, 76), allNames),
      clueNarration: sanitizeClueText(String(c.clueNarration || ''), allNames),
      walkthroughNarration: String(c.walkthroughNarration || '').trim(),
      nodes: nodes.slice(0, 6),
    });
  });

  if (!compiledConnections.length) return local;

  const paradeDeck = shuffleAnonymousParade(listsMap, { seed });
  const totalEntries = paradeDeck.length;
  const hostLabel = source === 'chat-import' ? 'Act 1 · Custom AI Show Script' : 'Act 1 · Gemini Mystery Host';

  const clueSlides = [
    {
      id: 'welcome',
      kind: 'welcome',
      emoji: '🐾',
      kicker: hostLabel,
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
    source,
    totalLists,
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

/** Validates and compiles a pasted Chat AI JSON show script. */
export function parseImportedShowScript(rawText, listsMap, { seed = null } = {}) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return { ok: false, error: 'Paste the JSON show script from chat first.' };
  let parsed;
  try {
    parsed = parseJsonLoose(trimmed);
  } catch {
    return { ok: false, error: 'Could not read JSON — make sure you copied the full { ... } block.' };
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.connections) || !parsed.connections.length) {
    return { ok: false, error: 'JSON is missing a "connections" array of clues.' };
  }
  const plan = compileGeminiShowPlan(parsed, listsMap, { seed, source: 'chat-import' });
  if (plan.source !== 'chat-import') {
    return { ok: false, error: 'None of the connection node names matched names currently on your lists.' };
  }
  return {
    ok: true,
    plan,
    connectionCount: plan.connections.length,
    clueCount: plan.clueSlides.length,
  };
}

/**
 * Calls Gemini Interactions API (default gemini-4-carbon) to generate a custom couch show plan.
 * Supports BOTH:
 *  - Server-side Birch Family Cloud proxy (`cloudClient`, zero browser API key needed!)
 *  - Direct browser Gemini API key (`apiKey`, fallback if cloud proxy is not configured)
 */
export async function generateGeminiShowPlan({
  apiKey = '',
  cloudClient = null,
  model = 'gemini-4-carbon',
  listsMap,
  seed = null,
  fetchImpl = fetch,
  timeoutMs = 45000,
}) {
  const buckets = buildAnonymousBuckets(listsMap, { seed });
  const userPrompt = `Here are the ${buckets.length} anonymous family & guest girl dog name lists for our future Golden Retriever puppy:\n${JSON.stringify(buckets, null, 2)}\n\nCreate a joyful, hilarious, deeply creative 3-act reveal show JSON following the schema. Remember: NEVER reveal any actual entered dog names in Act 1 clues!`;

  // Pathway 1: Server-side Birch Family Cloud proxy (no browser API key needed!)
  if (cloudClient) {
    const cloudRes = await cloudClient.geminiGenerate({
      model,
      systemInstruction: SYSTEM_PROMPT,
      userPrompt,
      schema: SHOW_SCHEMA,
      fallbacks: MODEL_FALLBACKS,
    });
    if (cloudRes?.ok && cloudRes.text) {
      try {
        const parsed = parseJsonLoose(cloudRes.text);
        const plan = compileGeminiShowPlan(parsed, listsMap, { seed, source: 'gemini' });
        return { ok: true, plan, model: cloudRes.model || model, viaCloud: true };
      } catch (e) {
        if (!String(apiKey || '').trim()) return { ok: false, error: `Cloud Gemini returned invalid JSON: ${e?.message || e}` };
      }
    } else if (!String(apiKey || '').trim()) {
      return { ok: false, error: cloudRes?.error || 'Could not reach Family Cloud Gemini proxy.' };
    }
  }

  const key = String(apiKey || '').trim();
  if (!key) return { ok: false, error: 'Missing Gemini API key.' };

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
      const plan = compileGeminiShowPlan(parsed, listsMap, { seed, source: 'gemini' });
      return { ok: true, plan, model: m };
    } catch (e) {
      attempts.push(`${m}: ${e?.message || String(e)}`);
    }
  }
  return { ok: false, error: attempts.join(' → ') || 'Could not reach Gemini.' };
}

/**
 * Synthesizes expressive WAV host narration via Gemini 3.8 Flash TTS.
 * Uses Birch Family Cloud server-side proxy when available, or direct browser API key otherwise.
 */
export async function synthesizeGeminiVoice({
  apiKey = '',
  cloudClient = null,
  text,
  voice = 'laomedeia',
  style = '',
  fetchImpl = fetch,
  timeoutMs = 25000,
}) {
  const clean = String(text || '').trim();
  if (!clean) return { ok: false, error: 'Missing text' };

  if (cloudClient) {
    const cloudRes = await cloudClient.geminiTts({ text: clean, voice, style });
    if (cloudRes?.ok && cloudRes.bytes) return { ok: true, bytes: cloudRes.bytes, model: cloudRes.model, viaCloud: true };
    if (!String(apiKey || '').trim()) return { ok: false, error: cloudRes?.error || 'Cloud TTS failed' };
  }

  const key = String(apiKey || '').trim();
  if (!key) return { ok: false, error: 'Missing API key or text' };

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
export async function testGeminiHostKey({ apiKey, model = 'gemini-4-carbon', fetchImpl = fetch }) {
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
