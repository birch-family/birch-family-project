// The relay for game night on the website: Firebase's Realtime Database, through its plain web
// (REST) interface: no Firebase code, nothing loaded from anyone else's server. It only ever holds
// sealed messages (see seal.js), in a room named after the night's secret; the database's rules
// (crawl/firebase-rules.json) close the room when its time is up.
//
// Players need no account: knowing the room is what lets them in. The GM signs in anonymously
// (Firebase gives this browser an id, remembered here) and that id has to be on the GM list in the
// Firebase console, so a stranger can't open rooms on the family's database.

const AUTH_KEY = 'crawl-fb-auth';

/**
 * cfg: { databaseURL, ns?, apiKey?, authHost? } (ns and authHost: the local emulators, for tests).
 * deps (tests): { fetch, EventSource, storage }.
 */
export function createRelay(cfg, deps = {}) {
  const doFetch = deps.fetch || ((...a) => globalThis.fetch(...a));
  const ES = deps.EventSource || globalThis.EventSource;
  const storage = deps.storage || globalThis.localStorage;
  const db = String(cfg.databaseURL || '').replace(/\/+$/, '');
  const authBase = cfg.authHost ? `${cfg.authHost}/identitytoolkit.googleapis.com/v1` : 'https://identitytoolkit.googleapis.com/v1';
  const tokenBase = cfg.authHost ? `${cfg.authHost}/securetoken.googleapis.com/v1` : 'https://securetoken.googleapis.com/v1';
  let apiKey = cfg.apiKey || '';
  let auth = null;
  try { auth = JSON.parse(storage?.getItem(AUTH_KEY) || 'null'); } catch { auth = null; }
  let signingIn = null;

  async function postJson(url, body, form = false) {
    const r = await doFetch(url, form
      ? { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body }
      : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j?.error?.message || `sign-in failed (${r.status})`), { status: r.status });
    return j;
  }

  /** A fresh sign-in token for the GM (refreshed a few minutes before Firebase's hour runs out). */
  async function token(force = false) {
    if (!apiKey) return '';
    if (!force && auth?.id && auth.exp > Date.now() + 120000) return auth.id;
    if (!signingIn) {
      signingIn = (async () => {
        let next = null;
        if (auth?.refresh) {
          try {
            const j = await postJson(`${tokenBase}/token?key=${apiKey}`, `grant_type=refresh_token&refresh_token=${encodeURIComponent(auth.refresh)}`, true);
            next = { uid: j.user_id, id: j.id_token, refresh: j.refresh_token, exp: Date.now() + Number(j.expires_in || 3600) * 1000 };
          } catch (e) { if (e.status !== 400) throw e; } // 400: that sign-in is gone; make a new one
        }
        if (!next) {
          const j = await postJson(`${authBase}/accounts:signUp?key=${apiKey}`, { returnSecureToken: true });
          next = { uid: j.localId, id: j.idToken, refresh: j.refreshToken, exp: Date.now() + Number(j.expiresIn || 3600) * 1000 };
        }
        auth = next;
        try { storage?.setItem(AUTH_KEY, JSON.stringify(auth)); } catch { /* private browsing */ }
        return auth.id;
      })().finally(() => { signingIn = null; });
    }
    return signingIn;
  }

  async function url(path, query = '') {
    const tok = await token();
    const q = [tok ? `auth=${tok}` : '', cfg.ns ? `ns=${encodeURIComponent(cfg.ns)}` : '', query].filter(Boolean).join('&');
    return `${db}/${path}.json${q ? `?${q}` : ''}`;
  }

  // PUT, PATCH and DELETE replies aren't used, and Firebase would otherwise send the written data
  // back, which counts against the free plan's download allowance (a sealed game state is several
  // KB). POST stays as it is: its reply is just the new key, which send() needs.
  async function call(method, path, body, query = '') {
    const silent = method === 'PUT' || method === 'PATCH' || method === 'DELETE';
    const q = [query, silent ? 'print=silent' : ''].filter(Boolean).join('&');
    for (let attempt = 0; ; attempt += 1) {
      const r = await doFetch(await url(path, q), { method, headers: body === undefined ? undefined : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
      if (r.status === 401 && apiKey && attempt === 0) { await token(true); continue; }
      const j = await r.json().catch(() => null);
      if (!r.ok) throw Object.assign(new Error(j?.error || `the relay said ${r.status}`), { status: r.status });
      return j;
    }
  }

  /**
   * Follow a path live. onEvent('put' | 'patch', { path, data }); onState('online' | 'offline' |
   * 'closed'). 'closed' = the rules say no (the room's time ran out, or it was ended). Returns stop().
   */
  function listen(path, { onEvent, onState = () => {} }) {
    let es = null;
    let stopped = false;
    let retry = null;
    let renew = null;
    let retried = false;
    const close = () => { es?.close(); es = null; clearTimeout(renew); };
    const again = (ms) => { close(); clearTimeout(retry); if (!stopped) retry = setTimeout(start, ms); };
    async function start() {
      if (stopped) return;
      let u;
      try { u = await url(path); } catch { onState('offline'); again(5000); return; }
      if (stopped) return;
      es = new ES(u);
      // the sign-in in the address lasts an hour: reconnect with a new one before it runs out
      if (auth?.exp && apiKey) renew = setTimeout(() => again(0), Math.max(60000, auth.exp - Date.now() - 300000));
      const data = (e) => { try { return JSON.parse(e.data); } catch { return null; } };
      es.addEventListener('put', (e) => { retried = false; onState('online'); const d = data(e); if (d) onEvent('put', d); });
      es.addEventListener('patch', (e) => { const d = data(e); if (d) onEvent('patch', d); });
      es.addEventListener('keep-alive', () => onState('online'));
      es.addEventListener('cancel', () => { close(); stopped = true; onState('closed'); });
      es.addEventListener('auth_revoked', () => { token(true).catch(() => {}).finally(() => again(0)); });
      es.onerror = () => {
        close();
        // the rules said no (the room's time is up, or it's gone), or just the network?
        doFetch(u.replace('.json?', '.json?shallow=true&').replace(/\.json$/, '.json?shallow=true'))
          .then((r) => {
            const denied = r.status === 401 || r.status === 403;
            if (denied && apiKey && !retried) { retried = true; token(true).catch(() => {}).finally(() => again(0)); return; } // an old sign-in?
            if (denied) { stopped = true; onState('closed'); } else { onState('offline'); again(3000); }
          })
          .catch(() => { onState('offline'); again(3000); });
      };
    }
    start();
    return () => { stopped = true; clearTimeout(retry); close(); };
  }

  return {
    get uid() { return auth?.uid || ''; },
    get signedIn() { return !!auth?.id; },
    setApiKey(k) { apiKey = k || ''; },
    signIn: () => token(),
    get: (p) => call('GET', p),
    /** Just the child keys of a path (Firebase's shallow read: no values downloaded). */
    keys: async (p) => Object.keys((await call('GET', p, undefined, 'shallow=true')) || {}),
    put: (p, v) => call('PUT', p, v),
    post: (p, v) => call('POST', p, v),
    patch: (p, v) => call('PATCH', p, v),
    remove: (p) => call('DELETE', p),
    listen,
  };
}

const byKey = (o) => Object.entries(o && typeof o === 'object' ? o : {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
const textAt = (segs, v, depth) => (segs.length === depth ? v?.c : segs.length === depth + 1 && segs[depth] === 'c' ? v : null);

/**
 * What a live event on a room's pub/ (or up/) path carries, as a list in order:
 *   { key: 'view' | 'ev/<id>' | '<id>', c, initial }   a sealed message (initial: was there already)
 *   { gone: true }                                      the whole path was deleted (the night ended)
 * `kind` 'put' replaces what's at `path`; 'patch' merges children (keys may hold "/"). `flat` is for
 * up/, whose children are the messages themselves.
 */
export function relayChanges(kind, path, data, { flat = false } = {}) {
  const base = String(path || '/').split('/').filter(Boolean);
  const items = kind === 'patch' ? byKey(data).map(([k, v]) => [[...base, ...k.split('/').filter(Boolean)], v]) : [[base, data]];
  const out = [];
  for (const [segs, v] of items) {
    if (!segs.length) {
      if (v === null || v === undefined) { out.push({ gone: true }); continue; }
      if (flat) { for (const [id, m] of byKey(v)) if (typeof m?.c === 'string') out.push({ key: id, c: m.c, initial: true }); continue; }
      if (typeof v.view?.c === 'string') out.push({ key: 'view', c: v.view.c, initial: true });
      for (const [id, m] of byKey(v.ev)) if (typeof m?.c === 'string') out.push({ key: `ev/${id}`, c: m.c, initial: true });
      continue;
    }
    if (flat) {
      const c = textAt(segs, v, 1);
      if (typeof c === 'string') out.push({ key: segs[0], c });
      continue;
    }
    if (segs[0] === 'view') {
      const c = textAt(segs, v, 1);
      if (typeof c === 'string') out.push({ key: 'view', c });
    } else if (segs[0] === 'ev' && segs.length === 1) {
      for (const [id, m] of byKey(v)) if (typeof m?.c === 'string') out.push({ key: `ev/${id}`, c: m.c });
    } else if (segs[0] === 'ev') {
      const c = textAt(segs, v, 2);
      if (typeof c === 'string') out.push({ key: `ev/${segs[1]}`, c });
    }
  }
  return out;
}
