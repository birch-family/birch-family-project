// Sealing: the encryption that lets the game run from the public website (GitHub Pages) without
// the adventure being public. WebCrypto only (the browser's own, and Node's), so it runs the same
// in crawl/seal.mjs on the GM's Mac, in every browser, and in the tests.
//
//  - Content (pack.json, pictures, clips) is sealed once with two long-lived keys that never go in
//    any repo: the GM key (pack.json and audio: everything, GM notes included) and the players' key
//    (pictures only). crawl/sealed/ on the website holds only the sealed bytes, under names that
//    give nothing away.
//  - A game night has its own random secret, in the QR code after the "#" (browsers never send that
//    part to any server). It names the night's room on the relay and seals every message, so the
//    relay (Firebase) only ever carries bytes it can't read.
//
// AES-256-GCM (a fresh 12-byte IV each time; the tag catches any tampering) and HKDF-SHA-256.

const enc = new TextEncoder();
const dec = new TextDecoder();
const subtle = () => globalThis.crypto.subtle;

/** Bytes → base64url (no padding), and back. */
export function b64u(bytes) {
  let s = '';
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64u(text) {
  const s = String(text || '').replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

/** A new random key (or secret) of `n` bytes, as base64url. */
export const newKey = (n = 32) => b64u(globalThis.crypto.getRandomValues(new Uint8Array(n)));

/** True for a key this module could have made: base64url of 16 or 32 bytes. */
export function looksLikeKey(text, bytes = 32) {
  if (!/^[A-Za-z0-9_-]+$/.test(String(text || ''))) return false;
  try { return unb64u(text).length === bytes; } catch { return false; }
}

const keyCache = new Map();
async function aesKey(keyText) {
  if (!keyCache.has(keyText)) keyCache.set(keyText, subtle().importKey('raw', unb64u(keyText), 'AES-GCM', false, ['encrypt', 'decrypt']));
  return keyCache.get(keyText);
}

/** Seal bytes: [12-byte IV][ciphertext + tag]. */
export async function seal(keyText, bytes) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, await aesKey(keyText), bytes));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv);
  out.set(ct, 12);
  return out;
}

/** Open what seal() made; throws if the key is wrong or a byte was changed. */
export async function open(keyText, sealed) {
  const b = sealed instanceof Uint8Array ? sealed : new Uint8Array(sealed);
  if (b.length < 28) throw new Error('too short to be sealed');
  return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, await aesKey(keyText), b.subarray(12)));
}

export const sealJson = (keyText, obj) => seal(keyText, enc.encode(JSON.stringify(obj)));
export const openJson = async (keyText, sealed) => JSON.parse(dec.decode(await open(keyText, sealed)));

async function hmacHex(keyText, bytes) {
  const k = await subtle().importKey('raw', unb64u(keyText), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await subtle().sign('HMAC', k, bytes))].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/**
 * The public file name for a sealed file: from its path and contents, keyed, so the name tells
 * nothing (not "img/boss.png") but stays the same while the file does (a re-seal only adds what
 * changed).
 */
export async function sealedName(keyText, path, bytes) {
  const sum = new Uint8Array(await subtle().digest('SHA-256', bytes));
  const both = new Uint8Array([...enc.encode(`${path}\0`), ...sum]);
  return (await hmacHex(keyText, both)).slice(0, 32);
}

/** A game night's room name on the relay and its message key, both from the night's secret. */
export async function nightKeys(secret) {
  const ikm = await subtle().importKey('raw', unb64u(secret), 'HKDF', false, ['deriveBits']);
  const bits = async (info, n) => new Uint8Array(await subtle().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('crawl-night/1'), info: enc.encode(info) }, ikm, n * 8));
  return { room: b64u(await bits('room', 18)), msgKey: b64u(await bits('messages', 32)) };
}

async function squeeze(bytes, how) {
  if (typeof CompressionStream === 'undefined') return null;
  const stream = new Blob([bytes]).stream().pipeThrough(how === 'in' ? new CompressionStream('gzip') : new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * A message for the relay: JSON, gzipped when the browser can (a game state shrinks ~10×), sealed
 * with the night's key, as text. "z." = gzipped, "p." = plain.
 */
export async function sealMessage(msgKey, obj) {
  const raw = enc.encode(JSON.stringify(obj));
  const z = raw.length > 512 ? await squeeze(raw, 'in') : null;
  return `${z ? 'z' : 'p'}.${b64u(await seal(msgKey, z || raw))}`;
}

export async function openMessage(msgKey, text) {
  const [kind, body] = String(text || '').split('.');
  if (!body || (kind !== 'z' && kind !== 'p')) throw new Error('not a sealed message');
  const bytes = await open(msgKey, unb64u(body));
  const raw = kind === 'z' ? await squeeze(bytes, 'out') : bytes;
  if (!raw) throw new Error('this browser can’t unzip messages');
  return JSON.parse(dec.decode(raw));
}
