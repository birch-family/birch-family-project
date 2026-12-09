// Small pure helpers for crawl/server.mjs, kept separate so they can be unit-tested.

import { resolve, sep } from 'node:path';

/** Messages only the GM console may send (state for everyone, show effects, refusals, the narrator's words). */
export const GM_MESSAGE_TYPES = new Set(['view', 'fx', 'refused', 'narration']);
/** Messages any screen may send: "I'm here", a player's request, and a 🐞 "something's wrong" mark. */
export const PUBLIC_MESSAGE_TYPES = new Set(['hello', 'intent', 'bug']);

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

/**
 * Where the debug log files go: --logs <folder> if given; otherwise a logs/ folder inside the
 * private content folder (it's a private repo, so logs can be pushed there for fixing bugs);
 * otherwise crawl/logs in this repo, which .gitignore keeps out of the public repo.
 */
export function logDirFor({ override, contentFound, content, appDir }) {
  if (override) return resolve(override);
  return contentFound ? resolve(content, 'logs') : resolve(appDir, 'logs');
}

/** True if `dir` is `root` or inside it (used to refuse pushing logs into the public repo). */
export function isInside(dir, root) {
  const d = resolve(dir);
  const r = resolve(root);
  return d === r || d.startsWith(r + sep);
}
