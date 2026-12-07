// High scores: this device's list, plus (once connected) the shared family leaderboard served by
// the Apps Script web app in pinball/apps-script. Works offline: a score is always saved on the
// device first and uploaded the next time a sync succeeds, and each entry carries an id so a
// retried upload can never be counted twice.
//
// Pure module: storage and fetch are injected, so it runs (and is tested) under node.

const TOP = 10;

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

export function createLeaderboard({ game = 'pinball', url = '', storage, fetchFn, prefix, rng = Math.random, now = () => Date.now(), timeoutMs = 9000 }) {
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
  let family = read('family', null); // { passcode }
  let remote = read('remote', null); // { boards, at }
  let status = family && url ? 'stale' : 'local';
  let syncing = null;

  const pending = (board) => (local[board] || []).filter((e) => !e.synced);
  const allPending = () => Object.keys(local).flatMap((b) => pending(b).map((e) => ({ ...e, board: b })));

  async function call(method, params) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      let res;
      if (method === 'GET') {
        const q = new URLSearchParams(params).toString();
        res = await fetchFn(`${url}${url.includes('?') ? '&' : '?'}${q}`, { method: 'GET', signal: ctrl?.signal });
      } else {
        // text/plain keeps this a "simple" request: no CORS preflight, which Apps Script can't answer
        res = await fetchFn(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(params), signal: ctrl?.signal });
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function applyBoards(boards) {
    remote = { boards, at: now() };
    write('remote', remote);
    // anything the server now lists, or that couldn't make its top 10 anyway, is uploaded
    for (const b of Object.keys(local)) {
      const ids = new Set((boards[b] || []).map((e) => e.id));
      for (const e of local[b]) if (ids.has(e.id)) e.synced = true;
    }
    write('scores', local);
  }

  const api = {
    get available() { return !!url; },
    get connected() { return !!(url && family); },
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

    /** Check a passcode against the server and remember it on this device. */
    async connect(passcode) {
      if (!url) return { ok: false, error: 'not-available' };
      let r;
      try {
        r = await call('GET', { action: 'ping', passcode });
      } catch {
        return { ok: false, error: 'offline' };
      }
      if (!r.ok) return r;
      family = { passcode };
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
      syncing = (async () => {
        try {
          const todo = allPending();
          let r;
          if (todo.length) {
            const entries = todo.slice(0, 20).map(({ id, board, name, score, date, stats }) => ({ id, board, name, score, date, stats }));
            r = await call('POST', { action: 'submit', game, passcode: family.passcode, entries });
            if (r.ok) {
              // the server keeps only valid entries; mark everything we sent as handled
              const sent = new Set(entries.map((e) => e.id));
              for (const b of Object.keys(local)) for (const e of local[b]) if (sent.has(e.id)) e.synced = true;
              write('scores', local);
            }
          } else {
            r = await call('GET', { action: 'top', game, passcode: family.passcode });
          }
          if (r.ok) {
            applyBoards(r.boards || {});
            status = allPending().length ? 'stale' : 'synced';
          } else {
            status = r.error === 'bad-passcode' ? 'bad-passcode' : 'error';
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
 * In-memory stand-in for the Apps Script endpoint, seeded with made-up scores, so the shared
 * board can be previewed and tested without a real Google Sheet (open pinball/?lb=demo).
 * Passcode: "demo".
 */
export function demoServer({ passcode = 'demo', latency = 250, boards = ['cyber', 'pirate', 'lodge'] } = {}) {
  const names = ['ACE', 'ZAP', 'MAX', 'JET', 'SKY', 'BOO', 'KIT', 'RIO'];
  const rows = [];
  let n = 0;
  for (const b of boards) {
    for (let k = 0; k < 6; k += 1) {
      n += 1;
      rows.push({ id: `demo${String(n).padStart(8, '0')}`, board: b, name: names[(n * 3) % names.length], score: Math.round((9 - k) * 410000 + n * 7310), date: 1.7e12 + n * 1e6 });
    }
  }
  const json = (o) => ({ ok: true, status: 200, json: async () => o });
  const top = () => Object.fromEntries(boards.map((b) => [b, sortScores(rows.filter((r) => r.board === b)).slice(0, TOP).map(({ board, ...r }) => r)]));
  return async (u, opts = {}) => {
    await new Promise((r) => setTimeout(r, latency));
    let req;
    if (opts.method === 'POST') req = JSON.parse(opts.body);
    else req = Object.fromEntries(new URL(u, 'https://x.invalid').searchParams);
    if (req.passcode !== passcode) return json({ ok: false, error: 'bad-passcode' });
    if (req.action === 'ping') return json({ ok: true });
    if (req.action === 'submit') {
      let accepted = 0;
      for (const e of req.entries || []) {
        if (rows.some((r) => r.id === e.id) || !boards.includes(e.board) || !(e.score > 0)) continue;
        rows.push({ id: e.id, board: e.board, name: cleanName(e.name), score: e.score, date: e.date });
        accepted += 1;
      }
      return json({ ok: true, accepted, boards: top() });
    }
    return json({ ok: true, boards: top() });
  };
}
