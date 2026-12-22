// Transport layer for Crawl Persistent World (completely separate from Crawl Night's cloud.js).
// - Local / Sample mode: BroadcastChannel('crawl-world-demo-v1') + localStorage (zero network calls).
// - 24/7 Website mode (github.io or ?cloud): Firebase RTDB via relay.js + seal.js + roomcode.js
//   with automatic 45-minute meta/expires renewal (+5.5h per pulse, print=silent -> 0 download bytes!),
//   manual Close/Reopen World controls, Host-only GitHub Pages version polling, and encrypted
//   multi-player debug log shipping compatible with `node crawl/logs.mjs fetch`.

import { newKey, nightKeys, sealMessage, openMessage } from '../seal.js';
import { createRelay, relayChanges } from '../relay.js';
import { isCloud, relayConfig, gmSealKey } from '../cloud-config.js';
import { openGmList, openSealedJson, loadPictures } from '../vault.js';
import {
  LIVE_BEACON_ROOM,
  generateRoomCode,
  roomCodeKeys,
  sealRoomCodePayload,
  redeemRoomCode,
  normalizeRoomCode,
} from '../roomcode.js';

export const DEMO_CHANNEL = 'crawl-world-demo-v1';
export const HOST_STATE_KEY = 'crawl-world-host-state-v1';
export const HOST_BLUEPRINTS_KEY = 'crawl-world-blueprints-v1';
export const HOST_SESSION_KEY = 'crawl-world-host-session-v1';
export const PLAYER_SECRET_KEY = 'crawl-world-player-secret-v1';
export const PLAYER_ID_KEY = 'crawl-world-player-id-v1';
export const DEMO_SNAPSHOT_KEY = 'crawl-world-demo-snapshot-v1';
export const DEMO_CATALOG_KEY = 'crawl-world-demo-catalog-v1';

export const ROOM_TTL_MS = 5.5 * 3600 * 1000; // 5.5h (< 6h Firebase rule limit)
export const RENEW_INTERVAL_MS = 45 * 60 * 1000; // auto-renew every 45 min (0 download bytes via print=silent)
export const VERSION_POLL_MS = 10 * 60 * 1000; // Host checks GitHub Pages version.js every 10 min (~500B static file)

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

/** Stable per-browser player ID (also accepts ?pid= from Cross-Device QR/Resume link and persists it!). */
export function getOrCreatePlayerId() {
  const url = new URL(location.href);
  const q = url.searchParams.get('pid');
  if (q && /^[\w-]{2,40}$/.test(q)) {
    lsSet(PLAYER_ID_KEY, q);
    try {
      url.searchParams.delete('pid');
      history.replaceState(null, '', url.pathname + url.search + url.hash);
    } catch { /* */ }
    return q;
  }
  let id = lsGet(PLAYER_ID_KEY);
  if (!id) {
    id = generateNewPlayerId();
    lsSet(PLAYER_ID_KEY, id);
  }
  return id;
}

export function generateNewPlayerId() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(6));
  return 'p-' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function setSavedPlayerId(id) {
  const clean = String(id || '').trim();
  if (/^[\w-]{2,40}$/.test(clean)) {
    lsSet(PLAYER_ID_KEY, clean);
    return clean;
  }
  return '';
}

export function resetToNewPlayerId() {
  const next = generateNewPlayerId();
  lsSet(PLAYER_ID_KEY, next);
  return next;
}

export function loadSavedBlueprints() {
  try {
    const raw = lsGet(HOST_BLUEPRINTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveBlueprints(list) {
  try {
    if (Array.isArray(list)) lsSet(HOST_BLUEPRINTS_KEY, JSON.stringify(list.slice(0, 24)));
  } catch { /* quota */ }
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
 * Check GitHub Pages for a newly deployed `shared/version.js` (Host-only, ~500 bytes, zero Firebase usage).
 * Returns 'vX.Y.Z' or '' if offline/unavailable.
 */
export async function fetchLatestRepoVersion({ fetchImpl = fetch } = {}) {
  try {
    const res = await fetchImpl(`../shared/version.js?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return '';
    const txt = await res.text();
    const m = /REPO_VERSION\s*=\s*['"](v\d+\.\d+\.\d+)['"]/.exec(txt);
    return m ? m[1] : '';
  } catch {
    return '';
  }
}

/** Extract Firebase API key & players' art key from a decrypted gm.bin manifest (see crawl/seal.mjs). */
export function extractGmManifestKeys(gmList) {
  return {
    firebaseApiKey: gmList?.firebase?.apiKey || gmList?.firebaseApiKey || '',
    playersKey: gmList?.players || gmList?.playersKey || '',
    packEntry: gmList?.packs?.['floor-one'] || gmList?.packs?.classic || gmList?.pack || Object.values(gmList?.packs || {})[0] || null,
  };
}

/**
 * Load the best available Floor One pack:
 *  - In Cloud mode with a saved GM seal key: opens the sealed `floor-one` pack + Firebase API key + players' art key.
 *  - Otherwise: loads `demo/pack.json` so Sample mode works with zero setup.
 */
export async function loadWorldPack() {
  if (worldIsCloud()) {
    const gmKey = gmSealKey();
    if (!gmKey) {
      return {
        pack: null,
        assetBase: 'demo/',
        firebaseApiKey: '',
        playersKey: '',
        gmKey: '',
        sealed: false,
        gmMissing: true,
      };
    }
    try {
      const gmList = await openGmList(gmKey);
      const { firebaseApiKey, playersKey, packEntry } = extractGmManifestKeys(gmList);
      if (packEntry) {
        const pack = await openSealedJson(gmKey, packEntry);
        if (playersKey) {
          loadPictures(playersKey).catch(() => {});
        }
        return {
          pack,
          assetBase: 'sealed:',
          firebaseApiKey,
          playersKey,
          gmKey,
          sealed: true,
          gmMissing: false,
        };
      }
    } catch { /* fall back to demo pack */ }
  }
  try {
    const res = await fetch('demo/pack.json');
    if (res.ok) {
      return { pack: await res.json(), assetBase: 'demo/', firebaseApiKey: '', playersKey: '', gmKey: '', sealed: false, gmMissing: false };
    }
  } catch { /* offline fallback */ }
  return { pack: null, assetBase: 'demo/', firebaseApiKey: '', playersKey: '', gmKey: '', sealed: false, gmMissing: false };
}

/**
 * Start the 24/7 World Host transport (local BroadcastChannel in Sample mode;
 * encrypted Firebase RTDB with 45-min auto-renewal, Close/Reopen, and player log intake in Cloud mode).
 */
export async function startWorldHostTransport({
  firebaseApiKey = '',
  playersKey = '',
  getCollapseAt = () => 0,
  onAction,
  onLogs = () => {},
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
    let latestCatalog = null;
    let closed = false;
    if (bc) {
      bc.onmessage = (e) => {
        const msg = e.data;
        if (!msg || typeof msg !== 'object' || closed) return;
        if (msg.kind === 'world/hello') {
          if (latestCatalog) bc.postMessage({ kind: 'world/catalog', catalog: latestCatalog });
          if (latestSnapshot) bc.postMessage({ kind: 'world/snapshot', snapshot: latestSnapshot });
        } else if (msg.kind === 'world/action' && msg.action) {
          onAction?.(msg.action);
        } else if (msg.kind === 'world/logs' && Array.isArray(msg.entries)) {
          onLogs(msg.entries);
        }
      };
    }
    const report = (state) => onStatus({ state, closed, mode: 'demo', code: session.code, inviteUrl: session.inviteUrl, nextRenewAt: 0, expires: session.expires });
    report('online');
    return {
      session,
      async publishCatalog(catPayload) {
        if (closed) return;
        latestCatalog = catPayload;
        try { lsSet(DEMO_CATALOG_KEY, JSON.stringify(catPayload)); } catch { /* */ }
        bc?.postMessage({ kind: 'world/catalog', catalog: catPayload });
      },
      async publishTts(clip) {
        if (closed || !clip) return;
        bc?.postMessage({ kind: 'world/tts', clip });
      },
      async publishStory(page) {
        if (closed || !page) return;
        bc?.postMessage({ kind: 'world/story', page });
      },
      async publish(snapshot) {
        if (closed) return;
        latestSnapshot = snapshot;
        try { lsSet(DEMO_SNAPSHOT_KEY, JSON.stringify(snapshot)); } catch { /* */ }
        bc?.postMessage({ kind: 'world/snapshot', snapshot });
      },
      async renewNow() { return { ok: true, expires: Date.now() + 24 * 3600 * 1000 }; },
      async closeWorld() { closed = true; report('closed'); },
      async reopenWorld() {
        closed = false;
        report('online');
        if (latestCatalog) bc?.postMessage({ kind: 'world/catalog', catalog: latestCatalog });
        if (latestSnapshot) bc?.postMessage({ kind: 'world/snapshot', snapshot: latestSnapshot });
      },
      async keepLog() { /* demo mode uses local download */ },
      async close() { bc?.close(); },
    };
  }

  // Cloud 24/7 Website Mode (Firebase RTDB + 45-min silent auto-renewal)
  const cfg = { ...relayConfig(), ...(firebaseApiKey ? { apiKey: firebaseApiKey } : {}) };
  if (!cfg.apiKey) {
    throw new Error('Missing Firebase web key in this browser. Open your saved GM link (gm.html#gm=…) once in this browser, then reload world-host.html.');
  }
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
  let lastCatalog = null;
  let publishTimer = null;
  let lastPublishAt = 0;
  let publishing = false;
  let publishDirty = false;
  let stopUp = null;
  let stopped = false;
  let manuallyClosed = false;

  const report = (state) => onStatus({
    state,
    closed: manuallyClosed,
    mode: 'cloud',
    code: sess.code,
    inviteUrl,
    expires: currentExpires,
    nextRenewAt: manuallyClosed ? 0 : Date.now() + RENEW_INTERVAL_MS,
    uid: relay.uid,
  });

  async function writeRoomMeta() {
    if (manuallyClosed || stopped) return { ok: false };
    const exp = Date.now() + ROOM_TTL_MS;
    const uid = relay.uid;
    await relay.put(`rooms/${keys.room}/meta`, { gm: uid, expires: exp });
    const sealedCode = await sealRoomCodePayload(codeKeys.msgKey, { secret: sess.secret, expires: exp, mode: 'world' });
    await relay.put(`rooms/${codeKeys.room}/meta`, { gm: uid, expires: exp });
    await relay.put(`rooms/${codeKeys.room}/pub/view`, { c: sealedCode });
    // Flip the shared Birch Family Hub live card ON (mode: 'world', zero secrets)
    const beaconBody = JSON.stringify({ live: true, mode: 'world', expires: exp, collapseAt: Number(getCollapseAt?.()) || 0 });
    await relay.put(`rooms/${LIVE_BEACON_ROOM}/meta`, { gm: uid, expires: exp }).catch(() => {});
    await relay.put(`rooms/${LIVE_BEACON_ROOM}/pub/view`, { c: beaconBody }).catch(() => {});
    currentExpires = exp;
    report('online');
    return { ok: true, expires: currentExpires };
  }

  function startListeningUp() {
    stopUp?.();
    const seenUp = new Set();
    stopUp = relay.listen(`rooms/${keys.room}/up`, {
      onState(st) { if (!manuallyClosed) report(st); },
      async onEvent(kind, ev) {
        const changes = relayChanges(kind, ev.path, ev.data, { flat: true });
        for (const ch of changes) {
          if (!ch.key || !ch.c || seenUp.has(ch.key)) continue;
          seenUp.add(ch.key);
          try {
            const msg = await openMessage(keys.msgKey, ch.c);
            if (msg?.action) onAction?.(msg.action);
            if (Array.isArray(msg?.logs) && msg.logs.length) onLogs(msg.logs);
          } catch { /* ignore malformed */ }
          relay.remove(`rooms/${keys.room}/up/${ch.key}`).catch(() => {});
        }
      },
    });
  }

  await writeRoomMeta();
  startListeningUp();

  // Auto-renew every 45 min (PUT with print=silent -> 0 download bytes!)
  const renewTimer = setInterval(() => {
    if (!stopped && !manuallyClosed) writeRoomMeta().catch(() => {});
  }, RENEW_INTERVAL_MS);

  const renewIfNeeded = () => {
    if (!stopped && !manuallyClosed && (currentExpires - Date.now()) < 4.5 * 3600 * 1000) {
      writeRoomMeta().catch(() => {});
    }
  };
  const onVisible = () => { if (document.visibilityState === 'visible') renewIfNeeded(); };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', renewIfNeeded);

  async function flushCatalog() {
    if (!lastCatalog || stopped || manuallyClosed) return;
    const sealed = await sealMessage(keys.msgKey, { ...lastCatalog, playersKey: playersKey || lastCatalog.playersKey || '' });
    await relay.put(`rooms/${keys.room}/pub/ev/catalog`, { c: sealed });
  }

  async function flushPublish() {
    if (!lastSnapshot || stopped || manuallyClosed) return;
    if (publishing) {
      publishDirty = true;
      return;
    }
    publishing = true;
    try {
      do {
        publishDirty = false;
        if (!lastSnapshot || stopped || manuallyClosed) break;
        const snap = lastSnapshot;
        const payload = { ...snap, playersKey: playersKey || snap.playersKey || '' };
        const sealed = await sealMessage(keys.msgKey, payload);
        await relay.put(`rooms/${keys.room}/pub/view`, { c: sealed });
      } while (publishDirty && !stopped && !manuallyClosed);
    } finally {
      publishing = false;
    }
  }

  return {
    session: { ...sess, mode: 'cloud', inviteUrl, expires: currentExpires },
    async publishCatalog(catPayload) {
      lastCatalog = catPayload;
      if (manuallyClosed) return;
      await flushCatalog().catch(() => {});
    },
    async publishTts(clip) {
      if (stopped || manuallyClosed || !clip) return;
      if (Array.isArray(clip.chunks) && clip.chunks.length) {
        const count = Math.min(12, clip.chunks.length);
        for (let i = 0; i < count; i += 1) {
          const sealedChunk = await sealMessage(keys.msgKey, { id: clip.id, idx: i, data: clip.chunks[i] });
          if (sealedChunk.length >= 195000) return;
          await relay.put(`rooms/${keys.room}/pub/ev/tts-${i}`, { c: sealedChunk });
        }
        const manifest = {
          id: clip.id,
          crawlerId: clip.crawlerId || null,
          title: clip.title || '',
          sampleRate: clip.sampleRate || 16000,
          bits: clip.bits || 16,
          mime: clip.mime || 'audio/wav',
          chunkCount: count,
          at: clip.at || Date.now(),
        };
        const sealedManifest = await sealMessage(keys.msgKey, manifest);
        if (sealedManifest.length < 195000) {
          await relay.put(`rooms/${keys.room}/pub/ev/tts`, { c: sealedManifest }).catch(() => {});
        }
        return;
      }
      const sealed = await sealMessage(keys.msgKey, clip);
      if (sealed.length >= 195000) return; // keep safely below Firebase 200 KB pub/ev/$id rule
      await relay.put(`rooms/${keys.room}/pub/ev/tts`, { c: sealed }).catch(() => {});
    },
    /** A page of someone's story, which they asked for. Kept under the relay's 200 KB limit by sending fewer entries. */
    async publishStory(page) {
      if (stopped || manuallyClosed || !/^[\w-]{1,48}$/.test(String(page?.crawlerId || ''))) return;
      let part = page;
      let sealed = await sealMessage(keys.msgKey, part);
      while (sealed.length >= 195000 && part.entries.length > 1) {
        part = { ...part, entries: part.entries.slice(Math.ceil(part.entries.length / 2)), more: true };
        sealed = await sealMessage(keys.msgKey, part);
      }
      if (sealed.length < 195000) await relay.put(`rooms/${keys.room}/pub/ev/story-${page.crawlerId}`, { c: sealed }).catch(() => {});
    },
    async publish(snapshot) {
      lastSnapshot = snapshot;
      if (manuallyClosed) return;
      clearTimeout(publishTimer);
      const elapsed = Date.now() - lastPublishAt;
      if (elapsed >= 90) {
        lastPublishAt = Date.now();
        flushPublish().catch(() => {});
      } else {
        publishTimer = setTimeout(() => {
          lastPublishAt = Date.now();
          flushPublish().catch(() => {});
        }, 45);
      }
    },
    async renewNow() { return writeRoomMeta(); },
    async closeWorld() {
      manuallyClosed = true;
      clearTimeout(publishTimer);
      stopUp?.();
      stopUp = null;
      await relay.remove(`rooms/${keys.room}/pub`).catch(() => {});
      await relay.remove(`rooms/${codeKeys.room}/pub`).catch(() => {});
      await relay.remove(`rooms/${LIVE_BEACON_ROOM}/pub`).catch(() => {});
      await relay.put(`rooms/${keys.room}/meta`, { gm: relay.uid, expires: Date.now() - 1000 }).catch(() => {});
      await relay.put(`rooms/${codeKeys.room}/meta`, { gm: relay.uid, expires: Date.now() - 1000 }).catch(() => {});
      await relay.put(`rooms/${LIVE_BEACON_ROOM}/meta`, { gm: relay.uid, expires: Date.now() - 1000 }).catch(() => {});
      report('closed');
    },
    async reopenWorld() {
      manuallyClosed = false;
      await writeRoomMeta();
      startListeningUp();
      await flushCatalog();
      await flushPublish();
    },
    async keepLog(box, sealedPiece) {
      await relay.post(`logs/${box}`, { c: sealedPiece });
    },
    async close() {
      stopped = true;
      clearInterval(renewTimer);
      clearTimeout(publishTimer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', renewIfNeeded);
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
 * Returns `{ sendAction(action), sendLogs(entries), close() }`.
 */
export async function connectWorldPlayer({ secret = '', onSnapshot, onCatalog = () => {}, onTts = () => {}, onStory = () => {}, onAssetsReady = () => {}, onStatus = () => {} }) {
  if (!worldIsCloud()) {
    const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(DEMO_CHANNEL) : null;
    if (bc) {
      bc.onmessage = (e) => {
        if (e.data?.kind === 'world/catalog' && e.data.catalog) {
          onCatalog(e.data.catalog);
        } else if (e.data?.kind === 'world/tts' && e.data.clip) {
          onTts(e.data.clip);
        } else if (e.data?.kind === 'world/story' && e.data.page) {
          onStory(e.data.page);
        } else if (e.data?.kind === 'world/snapshot' && e.data.snapshot) {
          onStatus({ state: 'online', mode: 'demo' });
          onSnapshot?.(e.data.snapshot);
        }
      };
      bc.postMessage({ kind: 'world/hello' });
    }
    try {
      const rawCat = lsGet(DEMO_CATALOG_KEY);
      if (rawCat) onCatalog(JSON.parse(rawCat));
    } catch { /* */ }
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
      async sendLogs(entries) {
        if (Array.isArray(entries) && entries.length) bc?.postMessage({ kind: 'world/logs', entries });
      },
      close() { bc?.close(); },
    };
  }

  const s = String(secret || savedWorldSecret() || '').trim();
  if (!s) return null;
  const keys = await nightKeys(s);
  const relay = createRelay(relayConfig());
  let picturesLoaded = false;
  const ttsChunks = new Map(); // clipId -> Map<idx, b64>

  function ensurePictures(playersKey) {
    if (!playersKey || picturesLoaded) return;
    picturesLoaded = true;
    // Never replay a stale snapshot or catalog when pictures finish loading — just refresh art!
    loadPictures(playersKey).then(() => onAssetsReady()).catch(() => {});
  }

  const stop = relay.listen(`rooms/${keys.room}/pub`, {
    onState(st) { onStatus({ state: st, mode: 'cloud' }); },
    async onEvent(kind, ev) {
      const changes = relayChanges(kind, ev.path, ev.data);
      for (const ch of changes) {
        if (ch.gone) { onStatus({ state: 'closed', mode: 'cloud' }); continue; }
        if (ch.key === 'ev/catalog' && ch.c) {
          try {
            const cat = await openMessage(keys.msgKey, ch.c);
            ensurePictures(cat?.playersKey);
            onCatalog(cat);
          } catch { /* ignore */ }
        } else if (ch.key?.startsWith('ev/tts-') && ch.c && !ch.initial) {
          try {
            const part = await openMessage(keys.msgKey, ch.c);
            if (part?.id && Number.isInteger(part.idx) && typeof part.data === 'string') {
              let bag = ttsChunks.get(part.id);
              if (!bag) {
                if (ttsChunks.size > 4) ttsChunks.clear();
                bag = new Map();
                ttsChunks.set(part.id, bag);
              }
              bag.set(part.idx, part.data);
            }
          } catch { /* ignore */ }
        } else if (ch.key === 'ev/tts' && ch.c && !ch.initial) {
          try {
            const clip = await openMessage(keys.msgKey, ch.c);
            if (clip?.chunkCount > 0 && clip.id) {
              const bag = ttsChunks.get(clip.id) || new Map();
              const ordered = [];
              for (let i = 0; i < clip.chunkCount; i += 1) {
                let d = bag.get(i);
                if (!d) {
                  const raw = await relay.get(`rooms/${keys.room}/pub/ev/tts-${i}`).catch(() => null);
                  if (raw?.c) {
                    const part = await openMessage(keys.msgKey, raw.c).catch(() => null);
                    if (part?.id === clip.id && typeof part.data === 'string') d = part.data;
                  }
                }
                if (!d) break;
                ordered.push(d);
              }
              ttsChunks.delete(clip.id);
              if (ordered.length === clip.chunkCount) {
                onTts({ ...clip, chunks: ordered });
              }
            } else if (clip?.b64) {
              onTts(clip);
            }
          } catch { /* ignore */ }
        } else if (ch.key?.startsWith('ev/story-') && ch.c && !ch.initial) {
          try { onStory(await openMessage(keys.msgKey, ch.c)); } catch { /* ignore */ }
        } else if (ch.key === 'view' && ch.c) {
          try {
            const snap = await openMessage(keys.msgKey, ch.c);
            ensurePictures(snap?.playersKey);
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
      try {
        await relay.post(`rooms/${keys.room}/up`, { c });
      } catch (err) {
        // Single fast automatic retry for brief Wi-Fi / TLS blips so a click never silently drops
        await new Promise((r) => setTimeout(r, 250));
        await relay.post(`rooms/${keys.room}/up`, { c });
      }
    },
    async sendLogs(entries) {
      if (!Array.isArray(entries) || !entries.length) return;
      const c = await sealMessage(keys.msgKey, { logs: entries.slice(0, 40), at: Date.now() });
      await relay.post(`rooms/${keys.room}/up`, { c });
    },
    close() { stop?.(); },
  };
}
