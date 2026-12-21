// Transport layer for Crawl Persistent World (completely separate from Crawl Night's cloud.js).
// - Local / Sample mode: BroadcastChannel('crawl-world-demo-v1') + localStorage (zero network calls).
// - 24/7 Website mode (github.io or ?cloud): Firebase RTDB via relay.js + seal.js + roomcode.js
//   with automatic 2-hour meta/expires renewal (extends +5.5h per pulse, staying inside the
//   existing 6h Firebase rule cap without requiring any Firebase Console deploy!).

import { newKey, nightKeys, sealMessage, openMessage } from '../seal.js';
import { createRelay, relayChanges } from '../relay.js';
import { isCloud, relayConfig, gmSealKey } from '../cloud-config.js';
import { openGmList, openSealedJson, loadPictures } from '../vault.js';
import {
  generateRoomCode,
  roomCodeKeys,
  sealRoomCodePayload,
  redeemRoomCode,
  normalizeRoomCode,
} from '../roomcode.js';

export const DEMO_CHANNEL = 'crawl-world-demo-v1';
export const HOST_STATE_KEY = 'crawl-world-host-state-v1';
export const HOST_SESSION_KEY = 'crawl-world-host-session-v1';
export const PLAYER_SECRET_KEY = 'crawl-world-player-secret-v1';
export const PLAYER_ID_KEY = 'crawl-world-player-id-v1';
export const DEMO_SNAPSHOT_KEY = 'crawl-world-demo-snapshot-v1';

export const ROOM_TTL_MS = 5.5 * 3600 * 1000; // 5.5h (< 6h Firebase rule limit)
export const RENEW_INTERVAL_MS = 2 * 3600 * 1000; // auto-renew every 2 hours while laptop is on

const lsGet = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
const lsDel = (k) => { try { localStorage.removeItem(k); } catch { /* */ } };

export const worldIsCloud = () => isCloud();

/** Pull #w=<secret> off the URL into localStorage so invite links stay out of screenshots/history. */
export function takeWorldSecretFromHash() {
  const m = /[#&]w=([\w-]+)/.exec(location.hash || '');
  if (m?.[1]) {
    lsSet(PLAYER_SECRET_KEY, m[1]);
    try { history.replaceState(null, '', location.pathname + location.search); } catch { /* */ }
    return m[1];
  }
  return lsGet(PLAYER_SECRET_KEY);
}

export const savedWorldSecret = () => lsGet(PLAYER_SECRET_KEY);
export const saveWorldSecret = (s) => lsSet(PLAYER_SECRET_KEY, s);
export const forgetWorldSecret = () => lsDel(PLAYER_SECRET_KEY);

/** Stable per-browser player ID (overridable via ?pid= for testing multiple players in one browser). */
export function getOrCreatePlayerId() {
  const q = new URLSearchParams(location.search).get('pid');
  if (q && /^[\w-]{2,40}$/.test(q)) return q;
  let id = lsGet(PLAYER_ID_KEY);
  if (!id) {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(6));
    id = 'p-' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    lsSet(PLAYER_ID_KEY, id);
  }
  return id;
}

export function loadSavedHostWorld() {
  try {
    const raw = lsGet(HOST_STATE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveHostWorld(world) {
  try {
    lsSet(HOST_STATE_KEY, JSON.stringify(world));
  } catch { /* quota */ }
}

export function loadHostSession() {
  try {
    const raw = lsGet(HOST_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveHostSession(sess) {
  lsSet(HOST_SESSION_KEY, JSON.stringify(sess));
}

export function clearHostSession() {
  lsDel(HOST_SESSION_KEY);
}

/**
 * Load the best available Floor One pack:
 *  - In Cloud mode with a saved GM seal key: opens the sealed `floor-one` pack + Firebase API key + players' art key.
 *  - Otherwise: loads `demo/pack.json` so Sample mode works with zero setup.
 */
export async function loadWorldPack() {
  if (worldIsCloud() && gmSealKey()) {
    try {
      const gmKey = gmSealKey();
      const gmList = await openGmList(gmKey);
      const packEntry = gmList.packs?.['floor-one'] || gmList.packs?.classic || Object.values(gmList.packs || {})[0];
      if (packEntry) {
        const pack = await openSealedJson(gmKey, packEntry);
        if (gmList.playersKey) {
          loadPictures(gmList.playersKey).catch(() => {});
        }
        return {
          pack,
          assetBase: 'sealed:',
          firebaseApiKey: gmList.firebaseApiKey || '',
          playersKey: gmList.playersKey || '',
          sealed: true,
        };
      }
    } catch { /* fall back to demo pack */ }
  }
  try {
    const res = await fetch('demo/pack.json');
    if (res.ok) {
      return { pack: await res.json(), assetBase: 'demo/', firebaseApiKey: '', playersKey: '', sealed: false };
    }
  } catch { /* offline fallback */ }
  return { pack: null, assetBase: 'demo/', firebaseApiKey: '', playersKey: '', sealed: false };
}

/**
 * Start the 24/7 World Host transport (local BroadcastChannel in Sample mode;
 * encrypted Firebase RTDB with 2-hour auto-renewal in Cloud mode).
 */
export async function startWorldHostTransport({
  firebaseApiKey = '',
  playersKey = '',
  onAction,
  onStatus = () => {},
}) {
  if (!worldIsCloud()) {
    const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(DEMO_CHANNEL) : null;
    const session = {
      mode: 'demo',
      code: 'DEMO',
      secret: 'demo-world',
      inviteUrl: `${location.origin}${location.pathname.replace(/world-host\.html$/, 'world.html')}`,
      expires: Date.now() + 24 * 3600 * 1000,
    };
    let latestSnapshot = null;
    if (bc) {
      bc.onmessage = (e) => {
        const msg = e.data;
        if (!msg || typeof msg !== 'object') return;
        if (msg.kind === 'world/hello' && latestSnapshot) {
          bc.postMessage({ kind: 'world/snapshot', snapshot: latestSnapshot });
        } else if (msg.kind === 'world/action' && msg.action) {
          onAction?.(msg.action);
        }
      };
    }
    onStatus({ state: 'online', mode: 'demo', code: session.code, inviteUrl: session.inviteUrl, nextRenewAt: 0, expires: session.expires });
    return {
      session,
      async publish(snapshot) {
        latestSnapshot = snapshot;
        try { lsSet(DEMO_SNAPSHOT_KEY, JSON.stringify(snapshot)); } catch { /* */ }
        bc?.postMessage({ kind: 'world/snapshot', snapshot });
      },
      async renewNow() { return { ok: true, expires: Date.now() + 24 * 3600 * 1000 }; },
      async close() { bc?.close(); },
    };
  }

  // Cloud 24/7 Website Mode (Firebase RTDB + auto-renewal)
  const cfg = { ...relayConfig(), ...(firebaseApiKey ? { apiKey: firebaseApiKey } : {}) };
  const relay = createRelay(cfg);
  await relay.signIn();

  let sess = loadHostSession();
  if (!sess?.secret || !sess?.code) {
    sess = {
      secret: newKey(32),
      code: generateRoomCode(),
      createdAt: Date.now(),
    };
    saveHostSession(sess);
  }

  const keys = await nightKeys(sess.secret);
  const codeKeys = await roomCodeKeys(sess.code);
  const inviteUrl = `${location.origin}${location.pathname.replace(/world-host\.html$/, 'world.html')}#w=${encodeURIComponent(sess.secret)}`;
  let currentExpires = Date.now() + ROOM_TTL_MS;
  let lastSnapshot = null;
  let publishTimer = null;
  let stopped = false;

  async function writeRoomMeta() {
    const exp = Date.now() + ROOM_TTL_MS;
    const uid = relay.uid;
    await relay.put(`rooms/${keys.room}/meta`, { gm: uid, expires: exp });
    const sealedCode = await sealRoomCodePayload(codeKeys.msgKey, { secret: sess.secret, expires: exp });
    await relay.put(`rooms/${codeKeys.room}/meta`, { gm: uid, expires: exp });
    await relay.put(`rooms/${codeKeys.room}/pub/view`, { c: sealedCode });
    currentExpires = exp;
    onStatus({
      state: 'online',
      mode: 'cloud',
      code: sess.code,
      inviteUrl,
      expires: currentExpires,
      nextRenewAt: Date.now() + RENEW_INTERVAL_MS,
      uid,
    });
    return { ok: true, expires: currentExpires };
  }

  await writeRoomMeta();

  const seenUp = new Set();
  const stopUp = relay.listen(`rooms/${keys.room}/up`, {
    onState(st) {
      onStatus({
        state: st,
        mode: 'cloud',
        code: sess.code,
        inviteUrl,
        expires: currentExpires,
        nextRenewAt: Date.now() + RENEW_INTERVAL_MS,
      });
    },
    async onEvent(kind, ev) {
      const changes = relayChanges(kind, ev.path, ev.data, { flat: true });
      for (const ch of changes) {
        if (!ch.key || !ch.c || seenUp.has(ch.key)) continue;
        seenUp.add(ch.key);
        try {
          const msg = await openMessage(keys.msgKey, ch.c);
          if (msg?.action) onAction?.(msg.action);
        } catch { /* ignore malformed */ }
        relay.remove(`rooms/${keys.room}/up/${ch.key}`).catch(() => {});
      }
    },
  });

  // Auto-renew every 2 hours so the 24/7 laptop stays live across all 6 days!
  const renewTimer = setInterval(() => {
    if (!stopped) writeRoomMeta().catch(() => {});
  }, RENEW_INTERVAL_MS);

  const onVisible = () => {
    if (!stopped && document.visibilityState === 'visible' && (currentExpires - Date.now()) < 3 * 3600 * 1000) {
      writeRoomMeta().catch(() => {});
    }
  };
  document.addEventListener('visibilitychange', onVisible);

  async function flushPublish() {
    if (!lastSnapshot || stopped) return;
    const payload = { ...lastSnapshot, playersKey: playersKey || lastSnapshot.playersKey || '' };
    const sealed = await sealMessage(keys.msgKey, payload);
    await relay.put(`rooms/${keys.room}/pub/view`, { c: sealed });
  }

  return {
    session: { ...sess, mode: 'cloud', inviteUrl, expires: currentExpires },
    async publish(snapshot) {
      lastSnapshot = snapshot;
      clearTimeout(publishTimer);
      publishTimer = setTimeout(() => { flushPublish().catch(() => {}); }, 140);
    },
    async renewNow() { return writeRoomMeta(); },
    async close() {
      stopped = true;
      clearInterval(renewTimer);
      clearTimeout(publishTimer);
      document.removeEventListener('visibilitychange', onVisible);
      stopUp?.();
    },
  };
}

/** Redeem a 4-character World Code against Firebase (or accept 'DEMO' in Sample mode). */
export async function redeemWorldCode(code) {
  const clean = normalizeRoomCode(code);
  if (!worldIsCloud()) {
    if (clean === 'DEMO' || !clean) return { ok: true, secret: 'demo-world', code: 'DEMO' };
    return { ok: true, secret: 'demo-world', code: clean };
  }
  const res = await redeemRoomCode(clean, relayConfig().databaseURL);
  if (res.ok) saveWorldSecret(res.secret);
  return res;
}

/**
 * Connect a Player client (`world.html`) to the 24/7 World Host.
 * Returns `{ sendAction(action), close() }`.
 */
export async function connectWorldPlayer({ secret = '', onSnapshot, onStatus = () => {} }) {
  if (!worldIsCloud()) {
    const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(DEMO_CHANNEL) : null;
    if (bc) {
      bc.onmessage = (e) => {
        if (e.data?.kind === 'world/snapshot' && e.data.snapshot) {
          onStatus({ state: 'online', mode: 'demo' });
          onSnapshot?.(e.data.snapshot);
        }
      };
      bc.postMessage({ kind: 'world/hello' });
    }
    // Load last saved local snapshot immediately if available
    try {
      const raw = lsGet(DEMO_SNAPSHOT_KEY);
      if (raw) onSnapshot?.(JSON.parse(raw));
    } catch { /* */ }
    onStatus({ state: 'online', mode: 'demo' });
    return {
      mode: 'demo',
      async sendAction(action) {
        bc?.postMessage({ kind: 'world/action', action });
      },
      close() { bc?.close(); },
    };
  }

  const s = String(secret || savedWorldSecret() || '').trim();
  if (!s) return null;
  const keys = await nightKeys(s);
  const relay = createRelay(relayConfig());
  let picturesLoaded = false;

  const stop = relay.listen(`rooms/${keys.room}/pub`, {
    onState(st) { onStatus({ state: st, mode: 'cloud' }); },
    async onEvent(kind, ev) {
      const changes = relayChanges(kind, ev.path, ev.data);
      for (const ch of changes) {
        if (ch.gone) { onStatus({ state: 'closed', mode: 'cloud' }); continue; }
        if (ch.key === 'view' && ch.c) {
          try {
            const snap = await openMessage(keys.msgKey, ch.c);
            if (snap?.playersKey && !picturesLoaded) {
              picturesLoaded = true;
              loadPictures(snap.playersKey).then(() => onSnapshot?.(snap)).catch(() => {});
            }
            onSnapshot?.(snap);
          } catch { /* ignore */ }
        }
      }
    },
  });

  return {
    mode: 'cloud',
    async sendAction(action) {
      const c = await sealMessage(keys.msgKey, { action, at: Date.now() });
      await relay.post(`rooms/${keys.room}/up`, { c });
    },
    close() { stop?.(); },
  };
}
