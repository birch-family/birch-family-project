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

// ------------------------------------------------------------------ the web tunnel (--tunnel)
// Phones that can't reach the Mac over the local network join through a tunnel (Cloudflare, or one
// you run yourself) to a second listener that only lets in holders of tonight's join link.

/** One cookie's value from a Cookie header, or ''. */
export function cookieValue(header, name) {
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}

/** Same string, compared without leaking how much of it matched through timing. */
export function sameSecret(a, b) {
  const x = String(a || '');
  const y = String(b || '');
  if (!x || !y) return false;
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) diff |= (x.charCodeAt(i % x.length) || 0) ^ (y.charCodeAt(i % y.length) || 0);
  return diff === 0;
}

export const JOIN_COOKIE = 'crawl-join';

/**
 * Who may in through the tunnel: { allow: true }, { redirect, cookie } (the join link: set the
 * cookie and go to the same address without ?join=, so it doesn't sit in the address bar or get
 * shared by accident), or { allow: false } (no link: the caller answers "not found").
 */
export function joinGate({ url, cookieHeader, key, secure = true }) {
  const fromLink = url.searchParams.get('join');
  if (fromLink !== null && sameSecret(fromLink, key)) {
    const clean = new URL(url);
    clean.searchParams.delete('join');
    return {
      redirect: `${clean.pathname}${clean.search}`,
      cookie: `${JOIN_COOKIE}=${encodeURIComponent(key)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200${secure ? '; Secure' : ''}`,
    };
  }
  return { allow: sameSecret(cookieValue(cookieHeader, JOIN_COOKIE), key) };
}

/**
 * The tunnel's https://….trycloudflare.com address in cloudflared's output, or null. Not
 * api.trycloudflare.com: that's where cloudflared asks for a tunnel, and it shows up in the error
 * when asking fails ("failed to request quick Tunnel: Post https://api.trycloudflare.com/tunnel…").
 */
export function quickTunnelUrl(text) {
  return String(text || '').match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com(?![\w/.-])/i)?.[0] || null;
}

/** cloudflared's own words when it couldn't get a quick tunnel (its error lines), or ''. */
export function quickTunnelFailure(text) {
  const lines = String(text || '').split('\n');
  const bad = lines.filter((l) => /failed to (request|unmarshal|parse) quick tunnel|\bERR\b|error=|too many requests|429/i.test(l));
  return bad.slice(-4).map((l) => l.trim()).join('\n');
}

/**
 * The messages screens on the tunnel collect by asking (long polling): Cloudflare's quick tunnels
 * don't pass Server-Sent Events through. Numbered, so a screen asks for "everything after N"; only
 * the last `keep` are held. A screen that fell further behind (or just arrived) gets the latest
 * game state instead, which is all a reconnecting screen gets over the live connection too.
 */
export class MessageLog {
  constructor(keep = 300) { this.keep = keep; this.list = []; this.seq = 0; this.lastView = null; }

  push(msg) {
    this.seq += 1;
    this.list.push({ seq: this.seq, msg });
    if (this.list.length > this.keep) this.list.shift();
    if (msg?.type === 'view') this.lastView = msg;
    return this.seq;
  }

  /** { seq, msgs } after `since` (a view followed by a newer one is left out: only the newest state matters). */
  since(since) {
    const first = this.list[0]?.seq ?? this.seq + 1;
    if (!(since >= 0) || since > this.seq || since < first - 1) return { seq: this.seq, msgs: this.lastView ? [this.lastView] : [] };
    const after = this.list.filter((e) => e.seq > since).map((e) => e.msg);
    const lastViewAt = after.map((m) => m?.type).lastIndexOf('view');
    return { seq: this.seq, msgs: after.filter((m, i) => m?.type !== 'view' || i === lastViewAt) };
  }
}
