// The GM console's debug log on a website game night (MODE 'cloud'): its own entries and the ones
// every other screen sends up through the room, kept here and left on the relay, sealed with a key
// from the GM key, every few minutes and when game night ends. `node crawl/logs.mjs fetch` brings
// them home to the private repo. Pieces nobody fetched for LOG_KEEP_DAYS are cleared off the relay
// (once per console session), so the free database's storage doesn't fill up. The pure parts
// (sealing, pieces, keys, ages) are in relaylog.js.

import { logKeys, pieces, sealPiece, webLogFile, cleanUp } from './relaylog.js';

const EVERY = 5 * 60e3;          // leave what's new on the relay this often
const KEEP_CHARS = 20_000_000;   // waiting here at most (a relay that keeps saying no): oldest go first

/**
 * night: cloud.js's night api (keepLog). gmKey: the GM's seal key ('' = nowhere to send them).
 * onChange: called after each try, to redraw the Setup tab.
 */
export function createNightLog({ night, gmKey, onChange = () => {}, every = EVERY }) {
  const file = webLogFile(new Date());
  let lines = [];
  let chars = 0;
  let dropped = 0;
  let last = null; // { at, sent, failed, message }
  let saving = null;
  let keys = null;
  let pruned = false;

  const push = (l) => {
    lines.push(l);
    chars += l.length;
    while (chars > KEEP_CHARS && lines.length > 1) { chars -= lines.shift().length; dropped += 1; }
  };

  /** Entries from this console (whole) or from another screen (checked and trimmed first). */
  function add(entries, { fromScreen = false } = {}) {
    for (const e of fromScreen ? cleanUp(entries) : entries || []) {
      try { push(JSON.stringify(e)); } catch { /* a value JSON can't write: skip it */ }
    }
  }

  async function saveNow() {
    if (!gmKey) return { sent: false, failed: true, message: 'This browser has no GM key, so the log can’t be sealed. Open the GM link again.' };
    if (dropped) { push(JSON.stringify({ t: new Date().toISOString(), page: 'gm', lvl: 'warn', ev: 'log-dropped', dropped })); dropped = 0; }
    keys ||= await logKeys(gmKey);
    if (!pruned && night.pruneLogs) {
      pruned = true;
      night.pruneLogs(keys.box).catch(() => { pruned = false; });
    }
    if (!lines.length) return { sent: false, message: 'Nothing new to send.' };
    const take = lines;
    lines = [];
    chars = 0;
    const parts = pieces(take);
    let done = 0;
    try {
      for (const part of parts) {
        await night.keepLog(keys.box, await sealPiece(keys.key, file, part));
        done += 1;
      }
      return { sent: true, message: `Left ${take.length} log lines on the relay, sealed.` };
    } catch (e) {
      // put back what didn't go, ahead of anything newer
      const back = parts.slice(done).flat();
      const newer = lines;
      lines = [];
      chars = 0;
      for (const l of [...back, ...newer]) push(l);
      const denied = e?.status === 401 || e?.status === 403;
      return { sent: false, failed: true, message: denied
        ? 'The relay said no. Is this browser on the GM list, and are the relay’s rules up to date (node nerf-gun-fight/tools/firebase-rules.mjs)?'
        : `Couldn’t reach the relay (${e?.message || e}). It’ll try again.` };
    }
  }

  /** Leave what's new on the relay now. Never throws; one save at a time. */
  function save() {
    saving ||= saveNow()
      .catch((e) => ({ sent: false, failed: true, message: String(e?.message || e) }))
      .then((r) => { last = { at: Date.now(), ...r }; saving = null; onChange(); return r; });
    return saving;
  }

  const timer = setInterval(() => { if (lines.length) save(); }, every);
  timer?.unref?.(); // Node (tests): don't keep the process alive

  return {
    add,
    save,
    status: () => ({ file, waiting: lines.length, saving: !!saving, last }),
  };
}
