// Small pure helpers for crawl/server.mjs, kept separate so they can be unit-tested.

import { resolve, sep } from 'node:path';

/** Messages only the GM console may send (state for everyone, show effects, refusals). */
export const GM_MESSAGE_TYPES = new Set(['view', 'fx', 'refused']);
/** Messages any screen may send: "I'm here" and a player's request. */
export const PUBLIC_MESSAGE_TYPES = new Set(['hello', 'intent']);

/** Join a request path onto a folder, or null if it would escape the folder ("../", absolute paths, NUL). */
export function safeJoin(base, rel) {
  if (typeof rel !== 'string' || rel.includes('\0')) return null;
  const root = resolve(base);
  const full = resolve(root, '.' + sep + rel);
  if (full !== root && !full.startsWith(root + sep)) return null;
  // no hidden files or folders (.git, .env …)
  if (rel.split(/[\\/]/).some((part) => part.startsWith('.'))) return null;
  return full;
}

/** True for this machine's own addresses (the GM's Mac). */
export function isLoopback(addr) {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}
