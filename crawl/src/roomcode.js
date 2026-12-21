// Short 4-character room codes & live game-night beacon for Crawl Night Website mode.
// Uses the existing Firebase RTDB rooms/$room/pub/view rules (no extra rule deploy needed):
//   - Code dropbox: HKDF(code) -> 24-char room ID + 32-byte AES-GCM key sealing { s: secret, expires }.
//   - Live beacon: fixed 25-char room ID holding ONLY { live: true, expires } (zero secrets or codes)
//     so the Birch Family Hub can show a "Crawl Night — Game Open!" card while time is loaded.
// Pure: WebCrypto + fetch only (no DOM).

import { b64u, sealMessage, openMessage } from './seal.js';

/** 31 unambiguous characters (no 0/O, 1/I/L): 31^4 = 923,521 codes. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 4;

/** Fixed 25-char beacon room ID (satisfies Firebase rules: 20 <= len <= 64). */
export const LIVE_BEACON_ROOM = 'crawl-live-game-beacon-01';

const enc = new TextEncoder();
const subtle = () => globalThis.crypto.subtle;

/** Normalize user input to uppercase alphanumerics (fixing common 0->O? No: strips invalid chars). */
export function normalizeRoomCode(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
}

/** True when `code` is a valid 4-character code from CODE_ALPHABET. */
export function isValidRoomCode(code) {
  const clean = normalizeRoomCode(code);
  if (clean.length !== CODE_LENGTH) return false;
  for (const ch of clean) if (!CODE_ALPHABET.includes(ch)) return false;
  return true;
}

/** Generate a fresh cryptographically random 4-character room code. */
export function generateRoomCode(randBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n))) {
  const bytes = randBytes(CODE_LENGTH);
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

/**
 * Derive a 24-character Firebase room ID and 32-byte AES-256-GCM key from a 4-character code.
 * Room ID is 24 base64url chars (18 bytes), satisfying Firebase rules ($room.length >= 20 && <= 64).
 */
export async function roomCodeKeys(code) {
  const clean = normalizeRoomCode(code);
  if (!isValidRoomCode(clean)) throw new Error('Enter a valid 4-character code');
  const ikm = await subtle().importKey('raw', enc.encode(`crawl-code:${clean}`), 'HKDF', false, ['deriveBits']);
  const bits = async (info, n) => new Uint8Array(await subtle().deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('crawl-room-code/1'), info: enc.encode(info) },
    ikm,
    n * 8,
  ));
  return {
    code: clean,
    room: b64u(await bits('room', 18)),
    msgKey: b64u(await bits('messages', 32)),
  };
}

/** Seal a night or persistent-world secret payload for storage in rooms/<codeRoom>/pub/view. */
export async function sealRoomCodePayload(msgKey, { secret, expires, mode = 'night' }) {
  return sealMessage(msgKey, { s: secret, expires, mode: mode === 'world' ? 'world' : 'night' });
}

/** Human-friendly remaining time label (e.g. "54m left", "1h 20m left", or "5d 23h left"). */
export function formatMinutesLeft(expires, now = Date.now()) {
  const mins = Math.max(0, Math.round((Number(expires) - now) / 60000));
  if (mins <= 0) return 'ending soon';
  if (mins >= 1440) {
    const days = Math.floor(mins / 1440);
    const hrs = Math.floor((mins % 1440) / 60);
    return `${days}d ${hrs}h left`;
  }
  if (mins >= 60) return `${Math.floor(mins / 60)}h ${mins % 60}m left`;
  return `${mins}m left`;
}

/**
 * Check whether the GM currently has Crawl Night or Crawl World open.
 * Reads ONLY { live: true, mode, expires, collapseAt? } — contains zero secrets, room codes, or campaign data.
 */
export async function checkLiveBeacon(dbUrl, { fetchImpl = fetch, now = Date.now(), timeoutMs = 4500 } = {}) {
  const base = String(dbUrl || '').replace(/\/+$/, '');
  if (!base) return { live: false, expires: 0, mode: 'night', collapseAt: 0 };
  try {
    const res = await fetchImpl(`${base}/rooms/${LIVE_BEACON_ROOM}/pub/view.json`, {
      cache: 'no-store',
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined,
    });
    if (!res.ok) return { live: false, expires: 0, mode: 'night', collapseAt: 0 };
    const data = await res.json().catch(() => null);
    if (!data || typeof data.c !== 'string') return { live: false, expires: 0, mode: 'night', collapseAt: 0 };
    const parsed = JSON.parse(data.c);
    if (parsed?.live && Number(parsed.expires) > now) {
      return {
        live: true,
        expires: Number(parsed.expires),
        mode: parsed.mode === 'world' ? 'world' : 'night',
        collapseAt: Number(parsed.collapseAt) || 0,
      };
    }
  } catch { /* offline or no open game */ }
  return { live: false, expires: 0, mode: 'night', collapseAt: 0 };
}

/**
 * Look up a 4-character room code against the relay and decrypt tonight's night secret.
 * Returns { ok: true, secret, expires } or { ok: false, error }.
 */
export async function redeemRoomCode(code, dbUrl, { fetchImpl = fetch, now = Date.now(), timeoutMs = 8000 } = {}) {
  const clean = normalizeRoomCode(code);
  if (!isValidRoomCode(clean)) {
    return { ok: false, error: 'Enter a 4-character code (letters A–Z and numbers 2–9, no O/0 or I/1/L).' };
  }
  const base = String(dbUrl || '').replace(/\/+$/, '');
  if (!base) return { ok: false, error: 'Relay address is not configured.' };
  try {
    const { room, msgKey } = await roomCodeKeys(clean);
    const res = await fetchImpl(`${base}/rooms/${room}/pub/view.json`, {
      cache: 'no-store',
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined,
    });
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      return { ok: false, error: `No open game found for code ${clean}. Check the 4-character code on the GM screen.` };
    }
    if (!res.ok) return { ok: false, error: `Couldn’t reach the game server (HTTP ${res.status}).` };
    const data = await res.json().catch(() => null);
    if (!data || typeof data.c !== 'string') {
      return { ok: false, error: `No open game found for code ${clean}.` };
    }
    const opened = await openMessage(msgKey, data.c);
    if (!opened?.s) return { ok: false, error: `Code ${clean} didn’t unlock a valid game room.` };
    if (Number(opened.expires) && Number(opened.expires) <= now) {
      return { ok: false, error: `Game ${clean} has expired. Ask the GM to add time or start a new game.` };
    }
    return {
      ok: true,
      code: clean,
      secret: opened.s,
      expires: Number(opened.expires) || 0,
      mode: opened.mode === 'world' ? 'world' : 'night',
    };
  } catch (e) {
    return { ok: false, error: e?.name === 'TimeoutError' ? 'Timed out reaching the game server. Try again.' : `Couldn’t join with code ${clean}.` };
  }
}

/** Build the destination URL for TV, Player, or Persistent World given a verified secret. */
export function joinUrlForRole(role, secret, { basePath = 'crawl/' } = {}) {
  const prefix = String(basePath || '');
  const s = encodeURIComponent(String(secret || ''));
  if (role === 'world') return `${prefix}world.html#w=${s}`;
  if (role === 'tv') return `${prefix}tv.html#s=${s}`;
  if (role === 'sheet') return `${prefix}play.html?view=sheet#s=${s}`;
  if (role === 'phone') return `${prefix}play.html?view=phone#s=${s}`;
  return `${prefix}play.html#s=${s}`;
}
