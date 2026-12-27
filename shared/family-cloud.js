// Shared Birch Family Cloud client for ANY app in birch-family-project.
// Connects to the single reusable Google Apps Script Web App (shared/apps-script/)
// for cross-device namespaced storage + server-side Gemini AI & TTS (zero API keys in browsers!).
//
// Stays strictly offline on localhost / 127.0.0.1 unless ?cloud is set so local smoke tests
// never make external network calls.

export const FAMILY_CLOUD_URL_KEY = 'birch-family-cloud-url';
export const FAMILY_CLOUD_CODE_KEY = 'birch-family-cloud-code';

// Single shared Birch Family Cloud Web App /exec endpoint (no secrets here; GEMINI_API_KEY
// and optional FAMILY_PASSCODE live privately in Apps Script PropertiesService).
export const DEFAULT_FAMILY_CLOUD_URL = 'https://script.google.com/macros/s/AKfycbzX4H-6mEEXUN1lnBZBeO3vFCfQZvgzMjuxJLTX4d0B2ZzfR-IiWd2ZyhdQSVY8uGxJ/exec';

const onLocalHost = () => typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

export function isCloudEligible() {
  if (typeof location === 'undefined') return false;
  if (!onLocalHost()) return true;
  return new URLSearchParams(location.search).has('cloud');
}

export function loadFamilyCloudConfig() {
  let savedUrl = '';
  let passcode = '';
  try {
    savedUrl = (localStorage.getItem(FAMILY_CLOUD_URL_KEY) || '').trim();
    passcode = (localStorage.getItem(FAMILY_CLOUD_CODE_KEY) || '').trim();
  } catch { /* private mode */ }
  return {
    url: savedUrl || DEFAULT_FAMILY_CLOUD_URL,
    passcode,
  };
}

export function saveFamilyCloudConfig({ url, passcode }) {
  try {
    const cleanUrl = String(url || '').trim();
    const cleanCode = String(passcode || '').trim();
    if (cleanUrl && cleanUrl !== DEFAULT_FAMILY_CLOUD_URL) {
      localStorage.setItem(FAMILY_CLOUD_URL_KEY, cleanUrl);
    } else {
      localStorage.removeItem(FAMILY_CLOUD_URL_KEY);
    }
    if (cleanCode) localStorage.setItem(FAMILY_CLOUD_CODE_KEY, cleanCode);
    else localStorage.removeItem(FAMILY_CLOUD_CODE_KEY);
  } catch { /* private mode */ }
}

/**
 * Reads an optional `#code=...` or `#cloud=...` magic-link hash on page load,
 * saves it to localStorage (unlocking ALL Birch Family Hub apps on this browser!),
 * and strips it from the URL bar so it never stays in browser history or screenshots.
 */
export function takeFamilyCloudFromHash() {
  if (typeof location === 'undefined' || !location.hash) return false;
  const hp = new URLSearchParams(location.hash.slice(1));
  const code = hp.get('code');
  const url = hp.get('cloud');
  if (!code && !url) return false;
  const cur = loadFamilyCloudConfig();
  saveFamilyCloudConfig({
    url: url ? decodeURIComponent(url) : cur.url,
    passcode: code !== null ? code : cur.passcode,
  });
  try {
    history.replaceState(null, '', location.pathname + location.search);
  } catch { /* ignore */ }
  return true;
}

export function buildFamilyCloudLink({ origin, pathname, passcode, url }) {
  const base = `${origin}${pathname}`;
  const hp = new URLSearchParams();
  if (passcode) hp.set('code', passcode);
  if (url && url !== DEFAULT_FAMILY_CLOUD_URL) hp.set('cloud', url);
  const qs = hp.toString();
  return qs ? `${base}#${qs}` : base;
}

export function base64ToWavBytes(b64) {
  const s = String(b64 || '').trim();
  if (!s) return null;
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  if (bytes.length < 44 || bytes[0] !== 0x52 || bytes[1] !== 0x49 || bytes[2] !== 0x46 || bytes[3] !== 0x46) return null;
  return bytes;
}

export async function postFamilyCloud(url, payload, { fetchImpl = fetch, timeoutMs = 30000 } = {}) {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) return { ok: false, error: 'Birch Family Cloud URL is not configured.' };
  try {
    const res = await fetchImpl(cleanUrl, {
      method: 'POST',
      // text/plain avoids CORS preflight OPTIONS on Google Apps Script Web Apps
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      redirect: 'follow',
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined,
    });
    const text = await res.text();
    if (!res.ok) return { ok: false, error: `Family Cloud returned HTTP ${res.status}` };
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : { ok: false, error: 'Invalid cloud response.' };
  } catch (e) {
    return { ok: false, error: e?.message || 'Could not reach Birch Family Cloud.' };
  }
}

/**
 * Creates a namespaced cloud client for any app in this repo (e.g. `createAppCloud('puppy-names')`).
 */
export function createAppCloud(appName, { getConfig = loadFamilyCloudConfig, fetchImpl = fetch } = {}) {
  const app = String(appName || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const call = (payload, timeoutMs = 20000) => {
    const cfg = getConfig();
    return postFamilyCloud(cfg.url, { ...payload, passcode: cfg.passcode || '' }, { fetchImpl, timeoutMs });
  };

  return {
    app,
    status: () => call({ action: 'status' }, 15000),
    get: (key = 'state') => call({ action: 'kv-get', app, key }, 15000),
    set: (key = 'state', value = {}) => call({ action: 'kv-set', app, key, value }, 15000),
    patch: (key = 'state', ops = [], defaultValue = {}) => call({ action: 'kv-patch', app, key, ops, defaultValue }, 15000),
    del: (key = 'state') => call({ action: 'kv-delete', app, key }, 15000),
    geminiGenerate: ({ model = 'gemini-4-carbon', systemInstruction = '', userPrompt = '', input, schema = null, fallbacks = null } = {}) =>
      call({ action: 'gemini-generate', model, systemInstruction, userPrompt, input, schema, fallbacks }, 60000),
    geminiTts: async ({ text, voice = 'laomedeia', style = '' } = {}) => {
      const res = await call({ action: 'gemini-tts', text, voice, style }, 30000);
      if (!res.ok) return res;
      const bytes = base64ToWavBytes(res.audioBase64);
      if (!bytes) return { ok: false, error: 'Family Cloud TTS returned invalid audio.' };
      return { ok: true, bytes, model: res.model || 'gemini-3.8-flash-tts' };
    },
    testGemini: async ({ model = 'gemini-4-carbon' } = {}) => {
      const res = await call({ action: 'gemini-test', model }, 25000);
      if (!res.ok) return res;
      let reply = 'Connected!';
      try {
        const clean = String(res.text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
        const parsed = JSON.parse(clean);
        if (parsed?.reply) reply = String(parsed.reply);
      } catch { /* ignore */ }
      return { ok: true, model: res.model || model, reply };
    },
  };
}
