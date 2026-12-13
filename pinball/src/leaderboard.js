// High scores: this device's list, plus (once joined) the shared family leaderboard in the
// family's Firebase Realtime Database (the same one Foam Blitz and Open Roadster use). Works
// offline: a score is always saved on the device first and uploaded the next time a sync
// succeeds, and each entry carries an id so a retried upload can never be counted twice.
//
// Where the family board lives: pinball/fam/<key>/, where <key> is worked out from the family
// passcode on each device (PBKDF2, so guessing passcodes is slow). The database lets anyone read
// or add to a board whose key they know, but never list the boards, change a score or delete one
// (pinball/firebase-rules.json). The passcode itself is never stored or sent anywhere.
//
//   pinball/fam/<key>/made                    when the board was started (server time)
//   pinball/fam/<key>/s/<table>/<entry id>    { n: 'ABC', s: 1234560, d: <date>, st: { … } }
//
// Pure module: storage and fetch are injected, so it runs (and is tested) under node.

const TOP = 10;
/** How many waiting scores go up in one request. */
const BATCH = 20;
/** Firebase's "server time" placeholder: the rules can then trust the board's start time. */
const SERVER_TIME = Object.freeze({ '.sv': 'timestamp' });
/** Highest score the database accepts (the rules use the same number). */
export const MAX_SCORE = 5e9;
/** Length of a family board key (hex); the rules check it. */
export const KEY_LEN = 48;
export const DB_ROOT = 'pinball/fam';

export function makeId(rng = Math.random) {
  let s = Date.now().toString(36);
  while (s.length < 20) s += Math.floor(rng() * 36).toString(36);
  return s;
}

export function cleanName(name) {
  return String(name || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'AAA';
}

export function sortScores(list) {
  return list.slice().sort((a, b) => b.score - a.score || (a.date || 0) - (b.date || 0));
}

/** Family board ∪ this device's not-yet-uploaded scores, de-duplicated by entry id. */
export function mergeBoards(remote = [], pending = []) {
  const seen = new Set();
  const out = [];
  for (const e of [...remote, ...pending]) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    out.push(e);
  }
  return sortScores(out).slice(0, TOP);
}

/** Passcodes are forgiving: case and spaces at the ends don't matter. */
export const normalizePasscode = (p) => String(p || '').trim().toLowerCase();

/**
 * The family board's key for a passcode: PBKDF2-SHA256, 48 hex characters. Deliberately slow
 * (a fraction of a second, once per device) so passcodes can't be guessed quickly.
 */
export async function familyKey(passcode, { subtle = globalThis.crypto?.subtle, iterations = 150000 } = {}) {
  if (!subtle) throw new Error('no-crypto');
  const enc = new TextEncoder();
  const base = await subtle.importKey('raw', enc.encode(normalizePasscode(passcode)), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('birch-arcade-pinball-v1'), iterations }, base, KEY_LEN * 4);
  return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** A device entry as it is stored in the database (short field names keep downloads small). */
export function toRecord(e) {
  const r = { n: cleanName(e.name), s: Math.min(MAX_SCORE, Math.floor(e.score)), d: Math.floor(e.date) };
  if (e.stats && typeof e.stats === 'object') {
    const st = {};
    for (const k of ['ramps', 'jackpots', 'levelUps']) if (Number.isFinite(e.stats[k])) st[k] = e.stats[k];
    if (Object.keys(st).length) r.st = st;
  }
  return r;
}

/** One table's records from the database → sorted entries. Anything malformed is skipped. */
export function fromRecords(obj) {
  const out = [];
  if (obj && typeof obj === 'object') {
    for (const [id, r] of Object.entries(obj)) {
      if (!r || typeof r.n !== 'string' || !Number.isFinite(r.s)) continue;
      out.push({ id, name: r.n, score: r.s, date: Number(r.d) || 0 });
    }
  }
  return sortScores(out).slice(0, TOP);
}

export function createLeaderboard({
  dbUrl = '', root = DB_ROOT, boards = [], storage, fetchFn, prefix,
  rng = Math.random, now = () => Date.now(), timeoutMs = 9000, deriveKey = familyKey,
}) {
  const key = (k) => `${prefix}-${k}`;
  const read = (k, d) => {
    try { return JSON.parse(storage.getItem(key(k)) || 'null') ?? d; } catch { return d; }
  };
  const write = (k, v) => { try { storage.setItem(key(k), JSON.stringify(v)); } catch { /* storage full / private mode */ } };

  // local scores: { [board]: [{ id, name, score, date, synced }] } (older saves have no id yet)
  const local = read('scores', {});
  for (const b of Object.keys(local)) {
    for (const e of local[b]) if (!e.id) e.id = makeId(rng);
  }
  write('scores', local);
  let family = read('family', null); // { key }
  if (family && !(typeof family.key === 'string' && family.key.length === KEY_LEN)) family = null;
  let remote = read('remote', null); // { boards, at }
  let status = family && dbUrl ? 'stale' : 'local';
  let syncing = null;

  const pending = (board) => (local[board] || []).filter((e) => !e.synced);
  const allPending = () => Object.keys(local).flatMap((b) => pending(b).map((e) => ({ ...e, board: b })));
  const boardUrl = (k, path, query = '') => `${dbUrl}/${root}/${k}/${path}.json${query}`;

  /** One REST call. Resolves { status, data }; throws only when the network fails. */
  async function call(method, url, body) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await fetchFn(url, {
        method,
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl?.signal,
      });
      let data = null;
      if (res.status !== 204) {
        try { data = await res.json(); } catch { data = null; }
      }
      return { status: res.status, data };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  const ok = (r) => r.status >= 200 && r.status < 300;
  const denied = (r) => r.status === 401 || r.status === 403;

  function applyBoards(lists) {
    remote = { boards: lists, at: now() };
    write('remote', remote);
    // anything the database now lists is uploaded
    for (const b of Object.keys(local)) {
      const ids = new Set((lists[b] || []).map((e) => e.id));
      for (const e of local[b]) if (ids.has(e.id)) e.synced = true;
    }
    write('scores', local);
  }

  const api = {
    get available() { return !!dbUrl; },
    get connected() { return !!(dbUrl && family); },
    get status() { return status; },
    get syncedAt() { return remote?.at || 0; },

    /** Top scores for a board: the family board when connected, otherwise this device. */
    top(board, n = TOP) {
      if (api.connected && remote?.boards) return mergeBoards(remote.boards[board] || [], pending(board)).slice(0, n);
      return sortScores(local[board] || []).slice(0, n);
    },

    /** Would this score make the list currently shown? */
    qualifies(board, score) {
      if (score <= 0) return false;
      const list = api.top(board, TOP);
      return list.length < TOP || score > list[list.length - 1].score;
    },

    /** Save on this device right away; upload happens in sync(). Returns the new entry. */
    add(board, name, score, stats) {
      const e = { id: makeId(rng), name: cleanName(name), score: Math.floor(score), date: now(), synced: false };
      if (stats) e.stats = stats;
      const list = sortScores([...(local[board] || []), e]);
      // keep this device's top scores, plus anything still waiting to upload
      local[board] = list.filter((x, i) => i < TOP || !x.synced);
      write('scores', local);
      return e;
    },

    /**
     * Join the family board for this passcode and remember it on this device. When no board uses
     * the passcode yet, answers { ok: false, error: 'no-board' } unless create is set, which
     * starts one (so a typo doesn't quietly start a second, empty board).
     */
    async connect(passcode, { create = false } = {}) {
      if (!dbUrl) return { ok: false, error: 'not-available' };
      if (!normalizePasscode(passcode)) return { ok: false, error: 'no-board' };
      let k;
      try {
        k = await deriveKey(passcode);
      } catch {
        return { ok: false, error: 'no-crypto' };
      }
      try {
        const r = await call('GET', boardUrl(k, 'made'));
        if (denied(r)) return { ok: false, error: 'not-configured' };
        if (!ok(r)) return { ok: false, error: 'error' };
        if (r.data == null) {
          if (!create) return { ok: false, error: 'no-board' };
          const w = await call('PUT', boardUrl(k, 'made', '?print=silent'), SERVER_TIME);
          if (denied(w)) return { ok: false, error: 'not-configured' };
          if (!ok(w)) return { ok: false, error: 'error' };
        }
      } catch {
        return { ok: false, error: 'offline' };
      }
      family = { key: k };
      write('family', family);
      await api.sync();
      return { ok: true };
    },

    disconnect() {
      family = null;
      remote = null;
      storage.removeItem(key('family'));
      storage.removeItem(key('remote'));
      status = 'local';
    },

    /** Upload waiting scores, then refresh the family board. Never throws. */
    sync() {
      if (!api.connected) return Promise.resolve(status);
      if (syncing) return syncing;
      const k = family.key;
      syncing = (async () => {
        try {
          const todo = allPending().filter((e) => boards.includes(e.board)).slice(0, BATCH);
          if (todo.length) {
            // one atomic multi-path write; re-sending an entry that is already there is allowed
            const patch = {};
            for (const e of todo) patch[`${e.board}/${e.id}`] = toRecord(e);
            const w = await call('PATCH', boardUrl(k, 's', '?print=silent'), patch);
            if (denied(w)) {
              // the board is gone (or the rules changed): ask the family to rejoin
              status = 'bad-passcode';
              return status;
            }
            if (!ok(w)) {
              status = 'error';
              return status;
            }
            const sent = new Set(todo.map((e) => e.id));
            for (const b of Object.keys(local)) for (const e of local[b]) if (sent.has(e.id)) e.synced = true;
            write('scores', local);
          }
          const q = `?orderBy=${encodeURIComponent('"s"')}&limitToLast=${TOP}`;
          const reads = await Promise.all(boards.map((b) => call('GET', boardUrl(k, `s/${b}`, q))));
          if (reads.some(denied)) {
            status = 'bad-passcode';
          } else if (!reads.every(ok)) {
            status = 'error';
          } else {
            applyBoards(Object.fromEntries(boards.map((b, i) => [b, fromRecords(reads[i].data)])));
            status = allPending().some((e) => boards.includes(e.board)) ? 'stale' : 'synced';
          }
        } catch {
          status = 'offline';
        } finally {
          syncing = null;
        }
        return status;
      })();
      return syncing;
    },
  };
  return api;
}

/**
 * In-memory stand-in for the Firebase REST API, seeded with made-up scores, so the shared board
 * can be previewed and tested without the real database (open pinball/?lb=demo, passcode "demo").
 * It enforces the same things the rules do: no listing boards, no changing or deleting a score,
 * scores only on a board that has been started.
 */
export function demoServer({ passcode = 'demo', latency = 250, boards = ['cyber', 'pirate', 'lodge'], deriveKey = familyKey } = {}) {
  const db = {}; // key -> { made, s: { board: { id: record } } }
  const ready = (async () => {
    const k = await deriveKey(passcode);
    const names = ['ACE', 'ZAP', 'MAX', 'JET', 'SKY', 'BOO', 'KIT', 'RIO'];
    const s = {};
    let n = 0;
    for (const b of boards) {
      s[b] = {};
      for (let i = 0; i < 6; i += 1) {
        n += 1;
        s[b][`demo${String(n).padStart(8, '0')}`] = { n: names[(n * 3) % names.length], s: Math.round((9 - i) * 410000 + n * 7310), d: 1.7e12 + n * 1e6 };
      }
    }
    db[k] = { made: 1.7e12, s };
  })();
  const reply = (status, data) => ({ ok: status < 300, status, json: async () => data });
  const valid = (id, b, r) => /^[A-Za-z0-9_-]{8,40}$/.test(id) && /^[a-z][a-z0-9]{1,15}$/.test(b) && r
    && /^[A-Z0-9]{1,3}$/.test(r.n) && Number.isFinite(r.s) && r.s > 0 && r.s <= MAX_SCORE && Number.isFinite(r.d);
  return async (u, opts = {}) => {
    await ready;
    await new Promise((r) => setTimeout(r, latency));
    const url = new URL(u);
    const m = url.pathname.match(/^\/pinball\/fam\/([a-f0-9]{48})\/(made|s|s\/([a-z0-9]+))\.json$/);
    if (!m) return reply(401, { error: 'Permission denied' });
    const [, k, what, b] = m;
    const fam = db[k];
    const method = opts.method || 'GET';
    if (what === 'made') {
      if (method === 'GET') return reply(200, fam ? fam.made : null);
      if (method === 'PUT' && !fam) { db[k] = { made: Date.now(), s: {} }; return reply(204); }
      return reply(401, { error: 'Permission denied' });
    }
    if (b && method === 'GET') {
      const rows = Object.entries(fam?.s[b] || {}).sort((x, y) => x[1].s - y[1].s);
      const lim = Number(url.searchParams.get('limitToLast')) || rows.length;
      return reply(200, rows.length ? Object.fromEntries(rows.slice(-lim)) : null);
    }
    if (what === 's' && method === 'PATCH' && fam) {
      const patch = JSON.parse(opts.body);
      // all or nothing, like Firebase
      for (const [path, r] of Object.entries(patch)) {
        const [pb, id] = path.split('/');
        const had = fam.s[pb]?.[id];
        if (!valid(id, pb, r) || (had && (had.n !== r.n || had.s !== r.s || had.d !== r.d))) return reply(401, { error: 'Permission denied' });
      }
      for (const [path, r] of Object.entries(patch)) {
        const [pb, id] = path.split('/');
        (fam.s[pb] ||= {})[id] = r;
      }
      return reply(204);
    }
    return reply(401, { error: 'Permission denied' });
  };
}
