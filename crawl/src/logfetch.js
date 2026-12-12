// `node crawl/logs.mjs fetch`: bring a website game night's log home. The GM console left it on the
// relay in sealed pieces (nightlog.js); this finds them with the GM key (from the private content
// folder's crawl-keys.json), opens them, appends them to the night's file in the content folder's
// logs/, and then clears them off the relay. Node only.
//
// A piece is written once: the ids taken are remembered in logs/.relay-taken.json before the relay
// is cleared, so a clear that fails (offline) never means the same lines twice.

import { readFileSync, writeFileSync, appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { logKeys, openPiece, takeChunks } from './relaylog.js';

const TAKEN = '.relay-taken.json';

/**
 * { gmKey, logDir, db: database URL, ns?: emulator namespace, doFetch? } →
 * { pieces, files: [names], lines, bad, cleared, message }. Throws when the relay can't be reached.
 */
export async function fetchRelayLogs({ gmKey, logDir, db, ns = '', doFetch = (...a) => globalThis.fetch(...a) }) {
  const { box, key } = await logKeys(gmKey);
  const base = String(db).replace(/\/+$/, '');
  const url = (p, extra = '') => {
    const q = [ns && `ns=${encodeURIComponent(ns)}`, extra].filter(Boolean).join('&');
    return `${base}/logs/${box}${p}.json${q ? `?${q}` : ''}`;
  };
  const call = async (method, u, body) => {
    const r = await doFetch(u, { method, headers: body === undefined ? undefined : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (!r.ok) throw Object.assign(new Error(`the relay said ${r.status}${r.status === 401 || r.status === 403 ? ' (are its rules up to date? paste the output of node nerf-gun-fight/tools/firebase-rules.mjs into the Firebase console)' : ''}`), { status: r.status });
    return r.json();
  };

  const ids = Object.keys((await call('GET', url('', 'shallow=true'))) || {}).sort();
  if (!ids.length) return { pieces: 0, files: [], lines: 0, bad: 0, cleared: 0, message: 'No logs waiting on the relay.' };

  mkdirSync(logDir, { recursive: true });
  let done;
  try { done = new Set(JSON.parse(readFileSync(join(logDir, TAKEN), 'utf8'))); } catch { done = new Set(); }
  const opened = [];
  let bad = 0;
  for (const id of ids) {
    if (done.has(id)) { opened.push({ id, piece: null }); continue; }
    const v = await call('GET', url(`/${id}`));
    try { opened.push({ id, piece: await openPiece(key, v?.c) }); } catch { bad += 1; } // not ours to open: leave it
  }
  const { files, ids: taken } = takeChunks(opened, done);
  let lines = 0;
  for (const [name, list] of Object.entries(files)) {
    if (!list.length) continue;
    appendFileSync(join(logDir, name), `${list.join('\n')}\n`);
    lines += list.length;
  }
  // remember before clearing, then clear
  const remember = new Set([...done, ...taken]);
  writeFileSync(join(logDir, TAKEN), JSON.stringify([...remember]));
  let cleared = 0;
  if (taken.length) {
    try {
      await call('PATCH', url(''), Object.fromEntries(taken.map((id) => [id, null])));
      cleared = taken.length;
      for (const id of taken) remember.delete(id);
      writeFileSync(join(logDir, TAKEN), JSON.stringify([...remember]));
    } catch { /* next fetch clears them, and won't write them again */ }
  }
  const names = Object.keys(files).filter((n) => files[n].length);
  return {
    pieces: taken.length, files: names, lines, bad, cleared,
    message: `${lines} log lines from ${taken.length} piece(s) into ${names.join(', ') || 'no new files'}${bad ? `; ${bad} piece(s) didn't open with this GM key (left on the relay)` : ''}.`,
  };
}
