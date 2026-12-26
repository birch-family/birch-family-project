// Where devices playing together meet. The database URL is public (like any web endpoint); what can be
// written there is limited by space-trio/firebase-rules.json, pasted into the Firebase console
// (node nerf-gun-fight/tools/firebase-rules.mjs prints the rules for every app in one file).
// Same Firebase project as the other family games. ?demo=1 uses same-browser demo mode instead.

export const DEFAULT_DB_URL = 'https://rpg-gamemaster-default-rtdb.firebaseio.com';
export const DB_ROOT_PATH = 'spacetrio/rooms';

export const RTC_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export function normalizeDbUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let url = raw.trim();
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  url = url.replace(/\/+$/, '');
  try {
    const parsed = new URL(url);
    if (!/\.(firebaseio\.com|firebasedatabase\.app)$/i.test(parsed.hostname)) return '';
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return '';
  }
}

/** '' means demo mode. ?demo=1 forces it; ?db= points at another database. */
export function resolveDbUrl(search = '') {
  const params = new URLSearchParams(search || '');
  if (params.get('demo') === '1') return '';
  return normalizeDbUrl(params.get('db') || '') || normalizeDbUrl(DEFAULT_DB_URL);
}
