// Where the checklist lives: gamechecks/k/<key>/ in the family Firebase database, where <key> is
// worked out from the family passcode on each device (PBKDF2, so guessing passcodes is slow). The
// Steam Deck works out the same key from the same passcode and uploads the addon's saved file.
//
//   gamechecks/k/<key>/made          when the checklist was started (server time)
//   gamechecks/k/<key>/checks/<id>   { d: done, a: when (ms) }      manual ticks and unticks
//   gamechecks/k/<key>/custom/<id>   { t: text, s: section, a: ms }  tasks you added
//   gamechecks/k/<key>/logs/<id>     { t: text, a: ms, n: note }     logs you pasted
//   gamechecks/k/<key>/game          { sv: SavedVariables text, up: server ms, dv: Deck script version }
//   gamechecks/k/<key>/cmd           { update: server ms }   "Update the Deck now" (the Deck listens)
//   gamechecks/k/<key>/deck          { at: server ms, msg, v }  the Deck's answer
//
// Pure module: fetch and EventSource are injected, so it runs (and is tested) under node.

export const DB_ROOT = 'gamechecks/k';
export const KEY_LEN = 48;
export const SALT = 'birch-game-checks-v1';
export const ITERATIONS = 150000;
const SERVER_TIME = Object.freeze({ '.sv': 'timestamp' });

/** Passcodes are forgiving: case and spaces at the ends don't matter. */
export const normalizePasscode = (p) => String(p || '').trim().toLowerCase();

/** The checklist's key for a passcode: PBKDF2-SHA256, 48 hex characters (the Deck script matches it). */
export async function checklistKey(passcode, { subtle = globalThis.crypto?.subtle, iterations = ITERATIONS } = {}) {
  if (!subtle) throw new Error('no-crypto');
  const enc = new TextEncoder();
  const base = await subtle.importKey('raw', enc.encode(normalizePasscode(passcode)), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(SALT), iterations }, base, KEY_LEN * 4);
  return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
}

export const isKey = (k) => new RegExp(`^[a-f0-9]{${KEY_LEN}}$`).test(String(k || ''));
export const isItemId = (id) => /^[a-z0-9-]{1,40}$/.test(String(id || ''));
export const isCustomId = (id) => /^m[a-z0-9]{6,40}$/.test(String(id || ''));
export const SECTIONS = ['once', 'weekly', 'daily'];

export function makeCustomId(now = Date.now(), rng = Math.random) {
  let s = 'm' + now.toString(36);
  while (s.length < 16) s += Math.floor(rng() * 36).toString(36);
  return s;
}

export const MAX_CUSTOM_LIST = 15;

function toStringList(v, maxLen, pattern = null) {
  let raw = [];
  if (typeof v === 'string') raw = v.split(/[\r\n,]+/);
  else if (Array.isArray(v)) raw = v;
  else if (v && typeof v === 'object') {
    raw = Object.keys(v)
      .filter((k) => /^\d+$/.test(k))
      .sort((a, b) => Number(a) - Number(b))
      .map((k) => v[k]);
  }
  const out = [];
  for (const entry of raw) {
    const s = String(entry == null ? '' : entry).replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, maxLen);
    if (!s) continue;
    if (pattern && !pattern.test(s)) continue;
    out.push(s);
    if (out.length >= MAX_CUSTOM_LIST) break;
  }
  return out;
}

/** Parse comma- or newline-separated Auctionator item names (or an array) into up to 15 clean strings. */
export function parseAhList(input) {
  return toStringList(input, 80);
}

/** A custom task as stored; null if it isn't valid. Optional fields: n (note), ah (Auctionator searches), w (sub-list), ev (game event keys). */
export function cleanCustom(c) {
  const t = String((c && c.t) || '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 140);
  if (!t) return null;
  const s = SECTIONS.includes(c.s) ? c.s : 'once';
  const a = Number(c.a) > 0 ? Math.floor(Number(c.a)) : Date.now();
  const out = { t, s, a };
  const n = String((c && c.n) || '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 400);
  if (n) out.n = n;
  const ah = parseAhList(c && c.ah);
  if (ah.length) out.ah = ah;
  const w = toStringList(c && c.w, 140);
  if (w.length) out.w = w;
  const ev = toStringList(c && c.ev, 30, /^[a-z0-9:_-]{1,30}$/);
  if (ev.length) out.ev = ev;
  return out;
}

export const MAX_LOG_CHARS = 20000;
export const MAX_LOGS = 10;

/** A pasted log as stored; null if there's nothing in it. One that's too long keeps its end, where the newest lines are. */
export function cleanLog(l) {
  let t = String((l && l.t) || '').replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ' ').trim();
  if (!t) return null;
  if (t.length > MAX_LOG_CHARS) t = t.slice(-MAX_LOG_CHARS).replace(/^[\udc00-\udfff]/, '');
  const out = { t, a: Number(l.a) > 0 ? Math.floor(Number(l.a)) : Date.now() };
  const n = String(l.n || '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 200);
  if (n) out.n = n;
  return out;
}

/**
 * Apply one Firebase streaming event (put or patch at `path`) to the tree, returning a new tree.
 * Like the database, null deletes and empty objects disappear.
 */
export function applyStream(tree, path, data, isPatch = false) {
  const setAt = (node, keys, value) => {
    if (!keys.length) return value === undefined ? null : value;
    const out = node && typeof node === 'object' ? { ...node } : {};
    const [k, ...rest] = keys;
    const next = setAt(out[k], rest, value);
    if (next === null || (typeof next === 'object' && !Object.keys(next).length)) delete out[k];
    else out[k] = next;
    return Object.keys(out).length ? out : null;
  };
  const parts = String(path || '/').split('/').filter(Boolean);
  let out = tree;
  if (!isPatch) out = setAt(out, parts, data);
  else for (const [k, v] of Object.entries(data || {})) out = setAt(out, [...parts, ...k.split('/').filter(Boolean)], v);
  return out && typeof out === 'object' ? out : {};
}

/** Talks to the database over its REST API; watch() streams every change live. */
export function createStore({ db, key, fetchFn = globalThis.fetch, EventSourceCtor = globalThis.EventSource }) {
  if (!isKey(key)) throw new Error('bad-key');
  const base = `${db}/${DB_ROOT}/${key}`;
  const req = async (path, method = 'GET', body) => {
    const res = await fetchFn(`${base}${path}.json`, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 401 || res.status === 403) throw new Error('denied');
    if (!res.ok) throw new Error(`http-${res.status}`);
    return res.status === 204 ? null : res.json();
  };
  return {
    exists: async () => (await req('/made')) != null,
    create: () => req('/made', 'PUT', SERVER_TIME),
    load: () => req(''),
    setCheck: (id, rec) => {
      if (!isItemId(id) && !isCustomId(id)) throw new Error('bad-id');
      return req(`/checks/${id}`, 'PUT', { d: !!rec.d, a: Math.floor(rec.a) });
    },
    setCustom: (id, c) => {
      const clean = cleanCustom(c);
      if (!isCustomId(id) || !clean) throw new Error('bad-custom');
      return req(`/custom/${id}`, 'PUT', clean);
    },
    deleteCustom: (id) => {
      if (!isCustomId(id)) throw new Error('bad-id');
      return req('', 'PATCH', { [`custom/${id}`]: null, [`checks/${id}`]: null });
    },
    setLog: (id, l) => {
      const clean = cleanLog(l);
      if (!isCustomId(id) || !clean) throw new Error('bad-log');
      return req(`/logs/${id}`, 'PUT', clean);
    },
    deleteLog: (id) => {
      if (!isCustomId(id)) throw new Error('bad-id');
      return req(`/logs/${id}`, 'DELETE');
    },
    /** Ask the Steam Deck to install the latest addon now. Its listener answers in /deck. */
    requestUpdate: () => req('/cmd', 'PUT', { update: SERVER_TIME }),
    /** Calls onTree(tree) with the whole checklist now and after every change; returns stop(). */
    watch(onTree, onStatus = () => {}) {
      if (!EventSourceCtor) { onStatus('no-stream'); return () => {}; }
      let tree = {};
      const es = new EventSourceCtor(`${base}.json`);
      const handle = (isPatch) => (e) => {
        try {
          const { path, data } = JSON.parse(e.data);
          tree = applyStream(tree, path, data, isPatch);
          onTree(tree);
        } catch { /* ignore malformed events */ }
      };
      es.addEventListener('put', handle(false));
      es.addEventListener('patch', handle(true));
      es.addEventListener('cancel', () => onStatus('denied'));
      es.onopen = () => onStatus('live');
      es.onerror = () => onStatus('reconnecting');
      return () => es.close();
    },
  };
}

/** In-memory stand-in with made-up progress, for ?demo previews and tests. */
export function createDemoStore(seed) {
  let tree = JSON.parse(JSON.stringify(seed || {}));
  const subs = new Set();
  const emit = () => subs.forEach((fn) => fn(tree));
  const write = (path, data, isPatch) => { tree = applyStream(tree, path, data, isPatch); emit(); return Promise.resolve(null); };
  return {
    exists: async () => true,
    create: async () => null,
    load: async () => tree,
    setCheck: (id, rec) => write(`/checks/${id}`, { d: !!rec.d, a: Math.floor(rec.a) }),
    setCustom: (id, c) => write(`/custom/${id}`, cleanCustom(c)),
    deleteCustom: (id) => write('/', { [`custom/${id}`]: null, [`checks/${id}`]: null }, true),
    setLog: (id, l) => write(`/logs/${id}`, cleanLog(l)),
    deleteLog: (id) => write(`/logs/${id}`, null),
    // The preview's "Deck" answers after a moment, as a real one would.
    requestUpdate: () => {
      const at = Date.now();
      setTimeout(() => write('/deck', { at: Date.now(), msg: 'Already up to date: addon (preview).', v: '2' }), 1200);
      return write('/cmd', { update: at });
    },
    watch(onTree, onStatus = () => {}) {
      subs.add(onTree);
      queueMicrotask(() => { onStatus('demo'); onTree(tree); });
      return () => subs.delete(onTree);
    },
  };
}
