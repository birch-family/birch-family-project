// The debug log on website game nights (MODE 'cloud'), where there's no server on the Mac to write
// it. The pure parts, shared by the GM console (nightlog.js) and `node crawl/logs.mjs fetch`, and
// unit-tested:
//
//  - Phones, the TV and the table send their log entries up to the GM console through the room,
//    sealed like every other message, in pieces small enough for the relay's rules (chunkEntries).
//  - The GM console gathers them with its own and, every few minutes and when game night ends,
//    leaves them on the relay at logs/<box>/<id>: sealed with a key made from the GM key, under a
//    name made from it too (logKeys). The relay only sees noise, and only someone who holds the GM
//    key can find or open them.
//  - `node crawl/logs.mjs fetch` (on the Mac, or in a Claude session with the private content repo)
//    reads them with the GM key from crawl-keys.json, writes them into the content repo's logs
//    folder (takeChunks), clears them off the relay, and sends them to the private crawl-logs branch.

import { sealMessage, openMessage, unb64u, b64u } from './seal.js';
import { cleanBatch, logFileName } from './logcore.js';

const enc = new TextEncoder();

/** Up-message size: the relay's rules take up to 20,000 characters, sealed and in base64. */
export const UP_CHARS = 12_000;
/** One saved piece of the night's log, before sealing (gzip shrinks it a lot). */
export const SAVE_CHARS = 2_000_000;

/** Where the night's log waits on the relay, and the key that seals it, both from the GM key. */
export async function logKeys(gmKey) {
  const subtle = globalThis.crypto.subtle;
  const ikm = await subtle.importKey('raw', unb64u(gmKey), 'HKDF', false, ['deriveBits']);
  const bits = async (info, n) => new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('crawl-logs/1'), info: enc.encode(info) }, ikm, n * 8));
  return { box: b64u(await bits('box', 18)), key: b64u(await bits('key', 32)) };
}

/**
 * Split log entries into lists whose JSON stays under `max` characters. An entry too big on its
 * own (only GM snapshots are, and those never go up) is cut down to a note that it was.
 */
export function chunkEntries(entries, max = UP_CHARS) {
  const out = [];
  let cur = [];
  let size = 2;
  for (const e of entries || []) {
    let s = JSON.stringify(e);
    let item = e;
    if (s.length > max - 2) {
      item = { t: e?.t, page: e?.page, dev: e?.dev, lvl: e?.lvl || 'warn', ev: e?.ev || 'note', cut: `${s.length} characters, too big to send` };
      s = JSON.stringify(item);
    }
    if (cur.length && size + s.length + 1 > max) { out.push(cur); cur = []; size = 2; }
    cur.push(item);
    size += s.length + 1;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Entries a screen sent up, checked and trimmed like the party server does (never trust a phone). */
export const cleanUp = (entries) => cleanBatch({ entries }, { maxEntries: 200 });

/** The log file a website night goes in: like the server's, by when the GM console opened, marked "web". */
export const webLogFile = (date) => logFileName(date).replace(/\.jsonl$/, '-web.jsonl');

/**
 * Lines (JSON text, one entry each) in pieces of at most `max` characters, for saving. Any one line
 * longer than that gets a piece of its own.
 */
export function pieces(lines, max = SAVE_CHARS) {
  const out = [];
  let cur = [];
  let size = 0;
  for (const l of lines) {
    if (cur.length && size + l.length + 1 > max) { out.push(cur); cur = []; size = 0; }
    cur.push(l);
    size += l.length + 1;
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Log pieces nobody fetched are cleared off the relay after this many days (the GM console does it). */
export const LOG_KEEP_DAYS = 30;

const PUSH_CHARS = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';

/** When Firebase made a push id (its first 8 characters are the time in ms, base 64), or NaN. */
export function pushIdTime(id) {
  if (typeof id !== 'string' || id.length < 8) return NaN;
  let t = 0;
  for (let i = 0; i < 8; i += 1) {
    const v = PUSH_CHARS.indexOf(id[i]);
    if (v < 0) return NaN;
    t = t * 64 + v;
  }
  return t;
}

/** The ids of log pieces older than `keepMs` (ids that aren't push ids are left alone). */
export function oldLogIds(ids, now = Date.now(), keepMs = LOG_KEEP_DAYS * 86400e3) {
  return (ids || []).filter((id) => {
    const t = pushIdTime(id);
    return Number.isFinite(t) && now - t > keepMs;
  });
}

/** Seal one piece of the log for the relay: { file, lines } → text. */
export const sealPiece = (key, file, lines) => sealMessage(key, { v: 1, file, lines });

/** Open one, or throw. */
export async function openPiece(key, text) {
  const p = await openMessage(key, text);
  if (p?.v !== 1 || typeof p.file !== 'string' || !Array.isArray(p.lines)) throw new Error('not a log piece');
  if (!/^crawl-[\w-]+\.jsonl$/.test(p.file)) throw new Error(`odd file name "${p.file}"`);
  return p;
}

/**
 * Opened pieces → what to write: { files: { name: lines[] } in the order they were saved, ids: the
 * relay ids that are now safe to clear }. Pieces already taken before (`done`, ids) are skipped, so
 * fetching twice never writes a line twice.
 */
export function takeChunks(opened, done = new Set()) {
  const files = {};
  const ids = [];
  for (const { id, piece } of [...opened].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    ids.push(id);
    if (done.has(id)) continue;
    (files[piece.file] ||= []).push(...piece.lines.filter((l) => typeof l === 'string' && l));
  }
  return { files, ids };
}
