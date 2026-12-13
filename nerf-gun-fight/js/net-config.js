// Firebase Realtime Database configuration for Foam Blitz Party Mode.
//
// Set DEFAULT_DB_URL to your Firebase Realtime Database root URL, for example:
//   'https://your-project-default-rtdb.firebaseio.com'
//
// This URL is public (just like a web endpoint); security is enforced by the
// rules in nerf-gun-fight/firebase-rules.json pasted into the Firebase Console.
// No API keys or secrets are required because Foam Blitz uses Firebase RTDB's
// built-in REST + Server-Sent Events endpoints plus WebRTC DataChannels.
//
// Leave DEFAULT_DB_URL empty to default to Same-Browser Demo Mode (BroadcastChannel).

export { REPO_VERSION as APP_VERSION } from '../../shared/version.js';

export const DEFAULT_DB_URL = 'https://rpg-gamemaster-default-rtdb.firebaseio.com';

export const DB_ROOT_PATH = 'nerf/rooms';

export const RTC_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

const STORAGE_KEY = 'foam-blitz-rtdb-url';

export function normalizeDbUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let url = raw.trim();
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  url = url.replace(/\/+$/, '');
  try {
    const parsed = new URL(url);
    if (!/\.(firebaseio\.com|firebasedatabase\.app)$/i.test(parsed.hostname)) {
      return '';
    }
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return '';
  }
}

export function resolveDbUrl(search = '') {
  if (search) {
    const params = new URLSearchParams(search);
    if (params.get('demo') === '1') return '';
    const fromQuery = normalizeDbUrl(params.get('db') || '');
    if (fromQuery) return fromQuery;
  }
  const fromConfig = normalizeDbUrl(DEFAULT_DB_URL);
  if (fromConfig) return fromConfig;
  try {
    return normalizeDbUrl(localStorage.getItem(STORAGE_KEY) || '');
  } catch {
    return '';
  }
}

export function saveOverrideDbUrl(raw) {
  const clean = normalizeDbUrl(raw);
  try {
    if (clean) localStorage.setItem(STORAGE_KEY, clean);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors in private browsing.
  }
  return clean;
}
