// Multiplayer transport for Foam Blitz Party Mode:
//  - Live Mode: Firebase Realtime Database (REST + SSE, zero CDN/SDK) for lobby,
//    signaling & automatic fallback + WebRTC DataChannels for ~5ms LAN P2P sync.
//  - Demo Mode (when no Firebase RTDB URL is configured or ?demo=1):
//    Same-browser BroadcastChannel so tv.html + play.html tabs work side by side.

import { DB_ROOT_PATH, RTC_CONFIG } from './net-config.js';

function applyTreeMutation(root, path, data, isPatch) {
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 0) {
    if (!isPatch || !root || typeof root !== 'object' || !data || typeof data !== 'object') {
      return data;
    }
    return { ...root, ...data };
  }
  const base = root && typeof root === 'object' ? { ...root } : {};
  let cursor = base;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i];
    cursor[key] = cursor[key] && typeof cursor[key] === 'object' ? { ...cursor[key] } : {};
    cursor = cursor[key];
  }
  const leaf = parts[parts.length - 1];
  if (data === null) {
    delete cursor[leaf];
  } else if (isPatch && cursor[leaf] && typeof cursor[leaf] === 'object' && typeof data === 'object') {
    cursor[leaf] = { ...cursor[leaf], ...data };
  } else {
    cursor[leaf] = data;
  }
  return base;
}

async function fbFetch(url, method = 'GET', body = undefined) {
  const opts = { method, cache: 'no-store' };
  if (body !== undefined) {
    opts.headers = { 'content-type': 'application/json' };
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Firebase HTTP ${res.status}${text ? `: ${text.slice(0, 80)}` : ''}`);
  }
  if (method === 'DELETE') return null;
  return res.json().catch(() => null);
}

/**
 * Subscribe to a Firebase Realtime Database JSON path via native EventSource (SSE).
 * Maintains an up-to-date local copy across `put` and `patch` stream events.
 */
function watchFirebasePath(jsonUrl, onData, onStatus = () => {}) {
  let es = null;
  let closed = false;
  let tree = null;

  const open = () => {
    if (closed) return;
    if (es) {
      try { es.close(); } catch { /* ignore */ }
    }
    es = new EventSource(jsonUrl);
    es.onopen = () => onStatus('online');
    es.onerror = () => onStatus('reconnecting');
    es.addEventListener('put', (e) => {
      try {
        const msg = JSON.parse(e.data);
        tree = applyTreeMutation(tree, msg.path || '/', msg.data, false);
        onData(tree, msg.path || '/', msg.data);
      } catch { /* ignore garbled SSE */ }
    });
    es.addEventListener('patch', (e) => {
      try {
        const msg = JSON.parse(e.data);
        tree = applyTreeMutation(tree, msg.path || '/', msg.data, true);
        onData(tree, msg.path || '/', msg.data);
      } catch { /* ignore garbled SSE */ }
    });
    es.addEventListener('cancel', () => onStatus('denied'));
    es.addEventListener('auth_revoked', () => onStatus('denied'));
  };

  const onVis = () => {
    if (document.visibilityState === 'visible' && !closed && (!es || es.readyState === EventSource.CLOSED)) {
      open();
    }
  };
  document.addEventListener('visibilitychange', onVis);
  open();

  return {
    getValue: () => tree,
    close: () => {
      closed = true;
      document.removeEventListener('visibilitychange', onVis);
      if (es) {
        try { es.close(); } catch { /* ignore */ }
        es = null;
      }
    },
  };
}

function safeSendChannel(ch, obj) {
  if (!ch || ch.readyState !== 'open') return false;
  // Skip stale frames if channel buffer is backed up
  if (ch.bufferedAmount > 65536) return false;
  try {
    ch.send(JSON.stringify(obj));
    return true;
  } catch {
    return false;
  }
}

/**
 * TV Host transport.
 * Manages room creation, player roster, WebRTC P2P connections, and RTDB/BroadcastChannel fallback.
 */
export function createHostTransport({
  roomCode,
  dbUrl = '',
  hostId,
  onPlayersChange = () => {},
  onPlayerInput = () => {},
  onPlayerLinkChange = () => {},
  onStatus = () => {},
}) {
  const mode = dbUrl ? 'firebase' : 'demo';
  const roomUrl = dbUrl ? `${dbUrl}/${DB_ROOT_PATH}/${roomCode}` : '';

  let closed = false;
  let currentMeta = null;
  let playersMap = {};
  const peers = new Map(); // playerId -> { pc, gameCh, ctrlCh, link, rttMs, seenClientIce: Set }
  const watchers = [];
  let lastRtdbStatePush = 0;
  let rtdbStateInFlight = false;
  let eventCounter = 0;

  const notifyPlayers = () => {
    const list = Object.entries(playersMap || {})
      .filter(([, p]) => p && typeof p === 'object' && p.name)
      .map(([id, p]) => {
        const peer = peers.get(id);
        return {
          ...p,
          id,
          link: mode === 'demo' ? 'local' : (peer?.link || 'cloud'),
          rttMs: peer?.rttMs ?? null,
        };
      })
      .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
    onPlayersChange(list);
  };

  // ---------------- DEMO MODE (BroadcastChannel) ----------------
  if (mode === 'demo') {
    const ch = new BroadcastChannel(`foam-blitz-party-${roomCode}`);
    onStatus('demo');

    ch.onmessage = (e) => {
      const msg = e.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'join' && msg.playerId) {
        playersMap[msg.playerId] = {
          ...(playersMap[msg.playerId] || {}),
          ...msg.profile,
          joinedAt: playersMap[msg.playerId]?.joinedAt || Date.now(),
        };
        notifyPlayers();
        if (currentMeta) ch.postMessage({ t: 'meta', meta: currentMeta });
        ch.postMessage({ t: 'players', players: playersMap });
      } else if (msg.t === 'leave' && msg.playerId) {
        delete playersMap[msg.playerId];
        notifyPlayers();
        ch.postMessage({ t: 'players', players: playersMap });
      } else if (msg.t === 'profile' && msg.playerId && playersMap[msg.playerId]) {
        playersMap[msg.playerId] = { ...playersMap[msg.playerId], ...msg.patch };
        notifyPlayers();
        ch.postMessage({ t: 'players', players: playersMap });
      } else if (msg.t === 'input' && msg.playerId) {
        onPlayerInput(msg.playerId, msg.input);
      } else if (msg.t === 'probe') {
        if (currentMeta) ch.postMessage({ t: 'meta', meta: currentMeta });
        ch.postMessage({ t: 'players', players: playersMap });
      }
    };

    return {
      mode,
      async publishMeta(meta) {
        currentMeta = { ...meta, hostId, updatedAt: Date.now() };
        ch.postMessage({ t: 'meta', meta: currentMeta });
      },
      broadcastState(snapshot) {
        ch.postMessage({ t: 'state', state: snapshot });
      },
      async broadcastEvent(evt) {
        ch.postMessage({ t: 'event', event: { ...evt, t: Date.now() } });
      },
      async updatePlayerRoster(playerId, patch) {
        if (!playersMap[playerId]) return;
        playersMap[playerId] = { ...playersMap[playerId], ...patch };
        notifyPlayers();
        ch.postMessage({ t: 'players', players: playersMap });
      },
      async kickPlayer(playerId) {
        delete playersMap[playerId];
        notifyPlayers();
        ch.postMessage({ t: 'players', players: playersMap });
        ch.postMessage({ t: 'event', event: { type: 'kicked', targetId: playerId, t: Date.now() } });
      },
      close() {
        closed = true;
        ch.close();
      },
    };
  }

  // ---------------- FIREBASE RTDB + WEBRTC MODE ----------------
  const startWebRtcForPlayer = async (playerId) => {
    if (closed || peers.has(playerId) || typeof RTCPeerConnection === 'undefined') return;

    const pc = new RTCPeerConnection(RTC_CONFIG);
    const peer = {
      pc,
      gameCh: null,
      ctrlCh: null,
      link: 'cloud',
      rttMs: null,
      answerSet: false,
      seenClientIce: new Set(),
      pingTimer: null,
    };
    peers.set(playerId, peer);

    const setLink = (next) => {
      if (peer.link === next) return;
      peer.link = next;
      onPlayerLinkChange(playerId, next, peer.rttMs);
      notifyPlayers();
    };

    const gameCh = pc.createDataChannel('game', { ordered: false, maxRetransmits: 0 });
    const ctrlCh = pc.createDataChannel('ctrl', { ordered: true });
    peer.gameCh = gameCh;
    peer.ctrlCh = ctrlCh;

    gameCh.onopen = () => setLink('p2p');
    gameCh.onclose = () => setLink('cloud');
    gameCh.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.t === 'input') onPlayerInput(playerId, msg.input);
      } catch { /* ignore */ }
    };

    ctrlCh.onopen = () => {
      setLink('p2p');
      if (currentMeta) safeSendChannel(ctrlCh, { t: 'meta', meta: currentMeta });
      peer.pingTimer = setInterval(() => {
        if (ctrlCh.readyState === 'open') {
          safeSendChannel(ctrlCh, { t: 'ping', ts: performance.now() });
        }
      }, 2500);
    };
    ctrlCh.onclose = () => {
      if (peer.pingTimer) clearInterval(peer.pingTimer);
      setLink('cloud');
    };
    ctrlCh.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.t === 'pong' && typeof msg.ts === 'number') {
          peer.rttMs = Math.max(1, Math.round(performance.now() - msg.ts));
          onPlayerLinkChange(playerId, peer.link, peer.rttMs);
          notifyPlayers();
        } else if (msg.t === 'input') {
          onPlayerInput(playerId, msg.input);
        }
      } catch { /* ignore */ }
    };

    let iceIdx = 0;
    pc.onicecandidate = (e) => {
      if (!e.candidate || closed) return;
      iceIdx += 1;
      fbFetch(`${roomUrl}/rtc/${playerId}/hostIce/c${iceIdx}.json`, 'PUT', e.candidate.toJSON()).catch(() => {});
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected' || pc.connectionState === 'closed') {
        setLink('cloud');
      }
    };

    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await fbFetch(`${roomUrl}/rtc/${playerId}.json`, 'PUT', {
        offer: { type: offer.type, sdp: offer.sdp },
        t: Date.now(),
      });
    } catch {
      setLink('cloud');
    }
  };

  const cleanupPeer = (playerId) => {
    const peer = peers.get(playerId);
    if (!peer) return;
    if (peer.pingTimer) clearInterval(peer.pingTimer);
    try { peer.gameCh?.close(); } catch { /* ignore */ }
    try { peer.ctrlCh?.close(); } catch { /* ignore */ }
    try { peer.pc?.close(); } catch { /* ignore */ }
    peers.delete(playerId);
  };

  // Watch players joining/leaving
  watchers.push(
    watchFirebasePath(
      `${roomUrl}/players.json`,
      (tree) => {
        playersMap = tree && typeof tree === 'object' ? tree : {};
        const activeIds = new Set(Object.keys(playersMap));
        for (const id of activeIds) {
          if (!peers.has(id)) startWebRtcForPlayer(id);
        }
        for (const id of [...peers.keys()]) {
          if (!activeIds.has(id)) cleanupPeer(id);
        }
        notifyPlayers();
      },
      (st) => onStatus(st)
    )
  );

  // Watch WebRTC answers & client ICE candidates
  watchers.push(
    watchFirebasePath(`${roomUrl}/rtc.json`, async (tree) => {
      if (!tree || typeof tree !== 'object') return;
      for (const [playerId, sig] of Object.entries(tree)) {
        const peer = peers.get(playerId);
        if (!peer || !sig || typeof sig !== 'object') continue;
        if (sig.answer && !peer.answerSet) {
          peer.answerSet = true;
          try {
            await peer.pc.setRemoteDescription(new RTCSessionDescription(sig.answer));
          } catch { /* ignore */ }
        }
        if (sig.clientIce && typeof sig.clientIce === 'object') {
          for (const [k, cand] of Object.entries(sig.clientIce)) {
            if (peer.seenClientIce.has(k) || !cand) continue;
            peer.seenClientIce.add(k);
            try {
              await peer.pc.addIceCandidate(new RTCIceCandidate(cand));
            } catch { /* ignore */ }
          }
        }
      }
    })
  );

  // Watch RTDB fallback inputs (used by any phone whose WebRTC channel isn't open)
  watchers.push(
    watchFirebasePath(`${roomUrl}/inputs.json`, (tree) => {
      if (!tree || typeof tree !== 'object') return;
      for (const [playerId, input] of Object.entries(tree)) {
        const peer = peers.get(playerId);
        if (peer && peer.link === 'p2p') continue;
        if (input && typeof input === 'object') onPlayerInput(playerId, input);
      }
    })
  );

  return {
    mode,
    async publishMeta(meta) {
      currentMeta = { ...meta, hostId, updatedAt: Date.now() };
      for (const peer of peers.values()) {
        safeSendChannel(peer.ctrlCh, { t: 'meta', meta: currentMeta });
      }
      await fbFetch(`${roomUrl}/meta.json`, 'PUT', currentMeta);
    },
    broadcastState(snapshot) {
      let needsCloudFallback = false;
      for (const playerId of Object.keys(playersMap)) {
        const peer = peers.get(playerId);
        if (peer && peer.gameCh && peer.gameCh.readyState === 'open') {
          safeSendChannel(peer.gameCh, { t: 'state', state: snapshot });
        } else {
          needsCloudFallback = true;
        }
      }

      if (needsCloudFallback) {
        const now = performance.now();
        if (!rtdbStateInFlight && now - lastRtdbStatePush >= 75) {
          lastRtdbStatePush = now;
          rtdbStateInFlight = true;
          fbFetch(`${roomUrl}/state.json`, 'PUT', snapshot)
            .catch(() => {})
            .finally(() => { rtdbStateInFlight = false; });
        }
      }
    },
    async broadcastEvent(evt) {
      eventCounter += 1;
      const payload = { ...evt, id: eventCounter, t: Date.now() };
      for (const peer of peers.values()) {
        safeSendChannel(peer.ctrlCh, { t: 'event', event: payload });
      }
      // Keep a compact rolling slot in RTDB for cloud-fallback clients
      const slot = `e${eventCounter % 8}`;
      await fbFetch(`${roomUrl}/events/${slot}.json`, 'PUT', payload).catch(() => {});
    },
    async updatePlayerRoster(playerId, patch) {
      if (!playersMap[playerId]) return;
      await fbFetch(`${roomUrl}/players/${playerId}.json`, 'PATCH', patch).catch(() => {});
    },
    async kickPlayer(playerId) {
      cleanupPeer(playerId);
      await fbFetch(`${roomUrl}/players/${playerId}.json`, 'DELETE').catch(() => {});
      await fbFetch(`${roomUrl}/rtc/${playerId}.json`, 'DELETE').catch(() => {});
    },
    close() {
      closed = true;
      for (const w of watchers) w.close();
      for (const id of [...peers.keys()]) cleanupPeer(id);
      if (roomUrl) fbFetch(`${roomUrl}.json`, 'DELETE').catch(() => {});
    },
  };
}

/**
 * Phone / Player Client transport.
 * Connects to a room by 4-letter code, upgrades automatically to WebRTC DataChannel,
 * and falls back seamlessly to Firebase RTDB (or BroadcastChannel in demo mode).
 */
export function createClientTransport({
  roomCode,
  dbUrl = '',
  playerId,
  profile,
  onMeta = () => {},
  onPlayersChange = () => {},
  onState = () => {},
  onEvent = () => {},
  onLinkChange = () => {},
  onStatus = () => {},
}) {
  const mode = dbUrl ? 'firebase' : 'demo';
  const roomUrl = dbUrl ? `${dbUrl}/${DB_ROOT_PATH}/${roomCode}` : '';

  let closed = false;
  let link = mode === 'demo' ? 'local' : 'cloud';
  let pc = null;
  let gameCh = null;
  let ctrlCh = null;
  let offerHandled = false;
  const seenHostIce = new Set();
  const seenEvents = new Set();
  const watchers = [];
  let lastCloudInputAt = 0;
  let cloudInputInFlight = false;

  const emitEvent = (evt) => {
    if (!evt || typeof evt !== 'object') return;
    const key = evt.id ? `${evt.id}:${evt.t}` : `${evt.type}:${evt.t}`;
    if (seenEvents.has(key)) return;
    seenEvents.add(key);
    if (seenEvents.size > 64) {
      const first = seenEvents.values().next().value;
      seenEvents.delete(first);
    }
    onEvent(evt);
  };

  // ---------------- DEMO MODE (BroadcastChannel) ----------------
  if (mode === 'demo') {
    const ch = new BroadcastChannel(`foam-blitz-party-${roomCode}`);
    ch.onmessage = (e) => {
      const msg = e.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'meta') onMeta(msg.meta);
      else if (msg.t === 'players') {
        const list = Object.entries(msg.players || {})
          .map(([id, p]) => ({ ...p, id }))
          .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
        onPlayersChange(list);
      } else if (msg.t === 'state') onState(msg.state);
      else if (msg.t === 'event') emitEvent(msg.event);
    };

    return {
      mode,
      async join() {
        onStatus('demo');
        onLinkChange('local');
        ch.postMessage({ t: 'join', playerId, profile: { ...profile, joinedAt: Date.now() } });
        ch.postMessage({ t: 'probe' });
        return true;
      },
      async updateProfile(patch) {
        ch.postMessage({ t: 'profile', playerId, patch });
      },
      sendInput(input) {
        ch.postMessage({ t: 'input', playerId, input });
      },
      leave() {
        if (closed) return;
        closed = true;
        ch.postMessage({ t: 'leave', playerId });
        ch.close();
      },
    };
  }

  // ---------------- FIREBASE RTDB + WEBRTC MODE ----------------
  const setLink = (next) => {
    if (link === next) return;
    link = next;
    onLinkChange(next);
  };

  const handleOffer = async (offer) => {
    if (closed || offerHandled || typeof RTCPeerConnection === 'undefined') return;
    offerHandled = true;
    pc = new RTCPeerConnection(RTC_CONFIG);

    pc.ondatachannel = (e) => {
      const ch = e.channel;
      if (ch.label === 'game') {
        gameCh = ch;
        ch.onopen = () => setLink('p2p');
        ch.onclose = () => setLink('cloud');
        ch.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data);
            if (msg.t === 'state') onState(msg.state);
          } catch { /* ignore */ }
        };
      } else if (ch.label === 'ctrl') {
        ctrlCh = ch;
        ch.onopen = () => setLink('p2p');
        ch.onclose = () => setLink('cloud');
        ch.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data);
            if (msg.t === 'ping') {
              safeSendChannel(ctrlCh, { t: 'pong', ts: msg.ts });
            } else if (msg.t === 'meta') {
              onMeta(msg.meta);
            } else if (msg.t === 'event') {
              emitEvent(msg.event);
            }
          } catch { /* ignore */ }
        };
      }
    };

    let iceIdx = 0;
    pc.onicecandidate = (e) => {
      if (!e.candidate || closed) return;
      iceIdx += 1;
      fbFetch(`${roomUrl}/rtc/${playerId}/clientIce/c${iceIdx}.json`, 'PUT', e.candidate.toJSON()).catch(() => {});
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected' || pc.connectionState === 'closed') {
        setLink('cloud');
      }
    };

    try {
      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await fbFetch(`${roomUrl}/rtc/${playerId}/answer.json`, 'PUT', {
        type: answer.type,
        sdp: answer.sdp,
      });
    } catch {
      setLink('cloud');
    }
  };

  return {
    mode,
    async join() {
      const meta = await fbFetch(`${roomUrl}/meta.json`, 'GET');
      if (!meta || !meta.hostId) {
        throw new Error(`Room "${roomCode}" was not found. Check the 4-letter code on the TV.`);
      }
      onMeta(meta);

      await fbFetch(`${roomUrl}/players/${playerId}.json`, 'PUT', {
        ...profile,
        joinedAt: Date.now(),
      });

      onStatus('online');
      onLinkChange('cloud');

      watchers.push(
        watchFirebasePath(`${roomUrl}/meta.json`, (tree) => {
          if (tree) onMeta(tree);
        }, onStatus)
      );

      watchers.push(
        watchFirebasePath(`${roomUrl}/players.json`, (tree) => {
          const list = Object.entries(tree || {})
            .filter(([, p]) => p && typeof p === 'object' && p.name)
            .map(([id, p]) => ({ ...p, id }))
            .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
          onPlayersChange(list);
        })
      );

      watchers.push(
        watchFirebasePath(`${roomUrl}/rtc/${playerId}.json`, async (sig) => {
          if (!sig || typeof sig !== 'object') return;
          if (sig.offer && !offerHandled) {
            await handleOffer(sig.offer);
          }
          if (pc && sig.hostIce && typeof sig.hostIce === 'object') {
            for (const [k, cand] of Object.entries(sig.hostIce)) {
              if (seenHostIce.has(k) || !cand) continue;
              seenHostIce.add(k);
              try {
                await pc.addIceCandidate(new RTCIceCandidate(cand));
              } catch { /* ignore */ }
            }
          }
        })
      );

      watchers.push(
        watchFirebasePath(`${roomUrl}/state.json`, (st) => {
          if (link === 'p2p') return;
          if (st && typeof st === 'object') onState(st);
        })
      );

      watchers.push(
        watchFirebasePath(`${roomUrl}/events.json`, (tree) => {
          if (!tree || typeof tree !== 'object') return;
          for (const evt of Object.values(tree)) {
            if (evt && typeof evt === 'object' && evt.t && Date.now() - evt.t < 15000) {
              emitEvent(evt);
            }
          }
        })
      );

      return true;
    },
    async updateProfile(patch) {
      await fbFetch(`${roomUrl}/players/${playerId}.json`, 'PATCH', patch).catch(() => {});
    },
    sendInput(input, urgent = false) {
      if (link === 'p2p' && gameCh && gameCh.readyState === 'open') {
        safeSendChannel(gameCh, { t: 'input', input });
        return;
      }
      const now = performance.now();
      if (!urgent && (cloudInputInFlight || now - lastCloudInputAt < 70)) return;
      lastCloudInputAt = now;
      cloudInputInFlight = true;
      fbFetch(`${roomUrl}/inputs/${playerId}.json`, 'PUT', input)
        .catch(() => {})
        .finally(() => { cloudInputInFlight = false; });
    },
    leave() {
      if (closed) return;
      closed = true;
      for (const w of watchers) w.close();
      try { gameCh?.close(); } catch { /* ignore */ }
      try { ctrlCh?.close(); } catch { /* ignore */ }
      try { pc?.close(); } catch { /* ignore */ }
      if (roomUrl) {
        // Best-effort cleanup on unload
        fbFetch(`${roomUrl}/players/${playerId}.json`, 'DELETE').catch(() => {});
        fbFetch(`${roomUrl}/rtc/${playerId}.json`, 'DELETE').catch(() => {});
        fbFetch(`${roomUrl}/inputs/${playerId}.json`, 'DELETE').catch(() => {});
      }
    },
  };
}
