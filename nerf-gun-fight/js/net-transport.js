// Multiplayer transport for Foam Blitz Party Mode:
//  - Live Mode: Firebase Realtime Database (REST + SSE, zero CDN/SDK) using a clean
//    1-SSE-per-tab split:
//      * TV Host streams ONLY /up.json (players, inputs, client RTC) and writes /down/*
//      * Phone Client streams ONLY /down.json (meta, roster, state, events, host RTC) and writes /up/*
//    This prevents HTTP/1.1 6-connection browser saturation when hosting + testing tabs on one machine,
//    prevents host/client RTC overwrites, and eliminates self-echo bandwidth.
//  - Automatic WebRTC DataChannel upgrade (~5ms LAN P2P) once BOTH game + ctrl channels are open,
//    with seamless automatic Firebase RTDB fallback.
//  - Demo Mode (when no Firebase RTDB URL is configured or ?demo=1): Same-browser BroadcastChannel.

import { DB_ROOT_PATH, RTC_CONFIG } from './net-config.js';

export function applyTreeMutation(root, path, data, isPatch) {
  const parts = String(path || '/').split('/').filter(Boolean);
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

async function fbFetch(url, method = 'GET', body = undefined, log = null, label = '') {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const opts = { method, cache: 'no-store' };
  if (body !== undefined) {
    opts.headers = { 'content-type': 'application/json' };
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(url, opts);
  } catch (err) {
    log?.err('http-net', `${method} ${label || url} failed: ${err.message}`);
    throw err;
  }
  const ms = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0);
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const msg = `HTTP ${res.status} ${method} ${label}${text ? ` (${text.slice(0, 90)})` : ''} [${ms}ms]`;
    log?.err('http-err', msg);
    throw new Error(msg);
  }
  if (label && label !== 'state' && label !== 'input') {
    log?.info('http-ok', `${method} ${label} -> ${res.status} (${ms}ms)`);
  }
  if (method === 'DELETE') return null;
  return res.json().catch(() => null);
}

/**
 * Subscribe to a Firebase Realtime Database JSON path via a single EventSource (SSE).
 * Maintains an up-to-date local tree across `put` and `patch` stream events.
 */
function watchFirebasePath(jsonUrl, onData, onStatus = () => {}, log = null, streamName = 'sse') {
  let es = null;
  let closed = false;
  let tree = null;

  const open = () => {
    if (closed) return;
    if (es) {
      try { es.close(); } catch { /* ignore */ }
    }
    log?.info('sse-open', `Connecting ${streamName}`);
    es = new EventSource(jsonUrl);
    es.onopen = () => {
      log?.info('sse-live', `${streamName} connected`);
      onStatus('online');
    };
    es.onerror = () => {
      log?.warn('sse-err', `${streamName} reconnecting (readyState=${es?.readyState})`);
      onStatus('reconnecting');
    };
    es.addEventListener('put', (e) => {
      try {
        const msg = JSON.parse(e.data);
        tree = applyTreeMutation(tree, msg.path || '/', msg.data, false);
        onData(tree, msg.path || '/', msg.data, 'put');
      } catch { /* ignore garbled SSE */ }
    });
    es.addEventListener('patch', (e) => {
      try {
        const msg = JSON.parse(e.data);
        tree = applyTreeMutation(tree, msg.path || '/', msg.data, true);
        onData(tree, msg.path || '/', msg.data, 'patch');
      } catch { /* ignore garbled SSE */ }
    });
    es.addEventListener('cancel', () => {
      log?.err('sse-denied', `${streamName} cancelled by Firebase Rules`);
      onStatus('denied');
    });
    es.addEventListener('auth_revoked', () => {
      log?.err('sse-denied', `${streamName} auth revoked`);
      onStatus('denied');
    });
  };

  const onVis = () => {
    if (document.visibilityState === 'visible' && !closed && (!es || es.readyState === EventSource.CLOSED)) {
      log?.info('sse-wake', `Re-opening ${streamName} after visibility wake`);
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
 * Uses 1 SSE stream (/up.json) + writes to /down/* + direct WebRTC DataChannels.
 */
export function createHostTransport({
  roomCode,
  dbUrl = '',
  hostId,
  log = null,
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
  const teamOverrides = {}; // host-side team swaps (playerId -> 'auto'|'blue'|'orange')
  const kickedIds = new Set();
  const peers = new Map(); // playerId -> { pc, gameCh, ctrlCh, link, rttMs, answerSet, seenClientIce, pingTimer }
  let upWatcher = null;
  let lastRtdbStatePush = 0;
  let rtdbStateInFlight = false;
  let eventCounter = 0;
  let rosterPushTimer = null;

  log?.info('host-init', `room=${roomCode} mode=${mode} hostId=${hostId}`);

  const buildRosterObject = () => {
    const out = {};
    for (const [id, p] of Object.entries(playersMap || {})) {
      if (!p || typeof p !== 'object' || !p.name || kickedIds.has(id)) continue;
      const peer = peers.get(id);
      out[id] = {
        ...p,
        teamPref: teamOverrides[id] || p.teamPref || 'auto',
        link: mode === 'demo' ? 'local' : (peer?.link || 'cloud'),
        rttMs: peer?.rttMs ?? null,
      };
    }
    return out;
  };

  const notifyPlayers = (syncDownRoster = true) => {
    const rosterObj = buildRosterObject();
    const list = Object.entries(rosterObj)
      .map(([id, p]) => ({ ...p, id }))
      .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
    onPlayersChange(list);

    if (mode === 'firebase' && syncDownRoster && !closed) {
      // Debounce tiny roster mirror updates slightly
      clearTimeout(rosterPushTimer);
      rosterPushTimer = setTimeout(() => {
        if (closed) return;
        const payload = buildRosterObject();
        for (const peer of peers.values()) {
          safeSendChannel(peer.ctrlCh, { t: 'roster', roster: payload });
        }
        fbFetch(`${roomUrl}/down/roster.json`, 'PUT', payload, log, 'down/roster').catch(() => {});
      }, 60);
    }
  };

  // ---------------- DEMO MODE (BroadcastChannel) ----------------
  if (mode === 'demo') {
    const ch = new BroadcastChannel(`foam-blitz-party-${roomCode}`);
    onStatus('demo');

    ch.onmessage = (e) => {
      const msg = e.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'join' && msg.playerId) {
        kickedIds.delete(msg.playerId);
        playersMap[msg.playerId] = {
          ...(playersMap[msg.playerId] || {}),
          ...msg.profile,
          joinedAt: playersMap[msg.playerId]?.joinedAt || Date.now(),
        };
        log?.info('player-join', `${msg.profile?.name || msg.playerId} joined (demo)`);
        notifyPlayers(false);
        if (currentMeta) ch.postMessage({ t: 'meta', meta: currentMeta });
        ch.postMessage({ t: 'roster', roster: buildRosterObject() });
      } else if (msg.t === 'leave' && msg.playerId) {
        delete playersMap[msg.playerId];
        notifyPlayers(false);
        ch.postMessage({ t: 'roster', roster: buildRosterObject() });
      } else if (msg.t === 'profile' && msg.playerId && playersMap[msg.playerId]) {
        playersMap[msg.playerId] = { ...playersMap[msg.playerId], ...msg.patch };
        notifyPlayers(false);
        ch.postMessage({ t: 'roster', roster: buildRosterObject() });
      } else if (msg.t === 'input' && msg.playerId) {
        onPlayerInput(msg.playerId, msg.input);
      } else if (msg.t === 'probe') {
        if (currentMeta) ch.postMessage({ t: 'meta', meta: currentMeta });
        ch.postMessage({ t: 'roster', roster: buildRosterObject() });
      }
    };

    return {
      mode,
      async publishMeta(meta) {
        currentMeta = { ...meta, hostId, updatedAt: Date.now() };
        ch.postMessage({ t: 'meta', meta: currentMeta });
        log?.info('meta-pub', `phase=${meta.phase} mode=${meta.mode} map=${meta.map}`);
      },
      broadcastState(snapshot) {
        ch.postMessage({ t: 'state', state: snapshot });
      },
      async broadcastEvent(evt) {
        ch.postMessage({ t: 'event', event: { ...evt, t: Date.now() } });
      },
      async updatePlayerRoster(playerId, patch) {
        if (!playersMap[playerId]) return;
        if (patch.teamPref) teamOverrides[playerId] = patch.teamPref;
        playersMap[playerId] = { ...playersMap[playerId], ...patch };
        notifyPlayers(false);
        ch.postMessage({ t: 'roster', roster: buildRosterObject() });
      },
      async kickPlayer(playerId) {
        kickedIds.add(playerId);
        delete playersMap[playerId];
        notifyPlayers(false);
        ch.postMessage({ t: 'roster', roster: buildRosterObject() });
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

    log?.info('rtc-start', `Creating WebRTC offer for ${playerId}`);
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

    const recomputeLink = () => {
      const bothOpen = peer.gameCh?.readyState === 'open' && peer.ctrlCh?.readyState === 'open';
      const next = bothOpen ? 'p2p' : 'cloud';
      if (peer.link === next) return;
      peer.link = next;
      log?.info('rtc-link', `${playerId} -> ${next.toUpperCase()}`);
      onPlayerLinkChange(playerId, next, peer.rttMs);
      notifyPlayers(true);
    };

    const gameCh = pc.createDataChannel('game', { ordered: false, maxRetransmits: 0 });
    const ctrlCh = pc.createDataChannel('ctrl', { ordered: true });
    peer.gameCh = gameCh;
    peer.ctrlCh = ctrlCh;

    gameCh.onopen = () => {
      log?.info('rtc-dc', `${playerId} gameCh open`);
      recomputeLink();
    };
    gameCh.onclose = () => recomputeLink();
    gameCh.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.t === 'input') onPlayerInput(playerId, msg.input);
      } catch { /* ignore */ }
    };

    ctrlCh.onopen = () => {
      log?.info('rtc-dc', `${playerId} ctrlCh open`);
      recomputeLink();
      if (currentMeta) safeSendChannel(ctrlCh, { t: 'meta', meta: currentMeta });
      safeSendChannel(ctrlCh, { t: 'roster', roster: buildRosterObject() });
      peer.pingTimer = setInterval(() => {
        if (ctrlCh.readyState === 'open') {
          safeSendChannel(ctrlCh, { t: 'ping', ts: performance.now() });
        }
      }, 2500);
    };
    ctrlCh.onclose = () => {
      if (peer.pingTimer) clearInterval(peer.pingTimer);
      recomputeLink();
    };
    ctrlCh.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.t === 'pong' && typeof msg.ts === 'number') {
          peer.rttMs = Math.max(1, Math.round(performance.now() - msg.ts));
          onPlayerLinkChange(playerId, peer.link, peer.rttMs);
          notifyPlayers(false);
        } else if (msg.t === 'input') {
          onPlayerInput(playerId, msg.input);
        }
      } catch { /* ignore */ }
    };

    let iceIdx = 0;
    pc.onicecandidate = (e) => {
      if (!e.candidate || closed) return;
      iceIdx += 1;
      // Write to separate leaf path under /down/rtc so it can NEVER overwrite offer or client answer!
      fbFetch(`${roomUrl}/down/rtc/${playerId}/ice/c${iceIdx}.json`, 'PUT', e.candidate.toJSON(), log, `hostIce/${playerId}`).catch(() => {});
    };

    pc.onconnectionstatechange = () => {
      log?.info('rtc-state', `${playerId} pc=${pc.connectionState}`);
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected' || pc.connectionState === 'closed') {
        recomputeLink();
      }
    };

    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await fbFetch(
        `${roomUrl}/down/rtc/${playerId}/offer.json`,
        'PUT',
        { type: offer.type, sdp: offer.sdp, t: Date.now() },
        log,
        `offer/${playerId}`
      );
    } catch (err) {
      log?.warn('rtc-offer-fail', `${playerId}: ${err.message}`);
      recomputeLink();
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

  const handleUpTree = async (tree, path) => {
    const up = tree && typeof tree === 'object' ? tree : {};
    const pathRoot = String(path || '/').split('/').filter(Boolean)[0] || '';

    // 1. Players (joins, ready toggles, disconnects)
    if (!pathRoot || pathRoot === 'players') {
      const nextPlayers = up.players && typeof up.players === 'object' ? up.players : {};
      const prevIds = new Set(Object.keys(playersMap));
      playersMap = nextPlayers;
      const activeIds = new Set(Object.keys(playersMap));

      for (const id of activeIds) {
        if (kickedIds.has(id)) continue;
        if (!prevIds.has(id)) {
          log?.info('player-join', `${playersMap[id]?.name || id} joined (${id})`);
        }
        if (!peers.has(id)) startWebRtcForPlayer(id);
      }
      for (const id of [...peers.keys()]) {
        if (!activeIds.has(id)) {
          log?.info('player-left', `${id} left`);
          cleanupPeer(id);
        }
      }
      notifyPlayers(true);
    }

    // 2. Client WebRTC answers & ICE candidates
    if ((!pathRoot || pathRoot === 'rtc') && up.rtc && typeof up.rtc === 'object') {
      for (const [playerId, sig] of Object.entries(up.rtc)) {
        const peer = peers.get(playerId);
        if (!peer || !sig || typeof sig !== 'object') continue;
        if (sig.answer && !peer.answerSet) {
          peer.answerSet = true;
          log?.info('rtc-answer', `Received answer from ${playerId}`);
          try {
            await peer.pc.setRemoteDescription(new RTCSessionDescription(sig.answer));
          } catch (err) {
            log?.warn('rtc-answer-err', `${playerId}: ${err.message}`);
          }
        }
        if (sig.ice && typeof sig.ice === 'object') {
          for (const [k, cand] of Object.entries(sig.ice)) {
            if (peer.seenClientIce.has(k) || !cand) continue;
            peer.seenClientIce.add(k);
            try {
              await peer.pc.addIceCandidate(new RTCIceCandidate(cand));
            } catch { /* ignore late ICE */ }
          }
        }
      }
    }

    // 3. Cloud fallback inputs (only used for players not currently on P2P)
    if ((!pathRoot || pathRoot === 'inputs') && up.inputs && typeof up.inputs === 'object') {
      for (const [playerId, input] of Object.entries(up.inputs)) {
        const peer = peers.get(playerId);
        if (peer && peer.link === 'p2p') continue;
        if (input && typeof input === 'object') onPlayerInput(playerId, input);
      }
    }
  };

  const ensureUpWatcher = () => {
    if (upWatcher || closed) return;
    // SINGLE EventSource for the entire TV host!
    upWatcher = watchFirebasePath(
      `${roomUrl}/up.json`,
      (tree, path) => { handleUpTree(tree, path); },
      (st) => onStatus(st),
      log,
      'host/up'
    );
  };

  return {
    mode,
    async publishMeta(meta) {
      currentMeta = { ...meta, hostId, updatedAt: Date.now() };
      for (const peer of peers.values()) {
        safeSendChannel(peer.ctrlCh, { t: 'meta', meta: currentMeta });
      }
      await fbFetch(`${roomUrl}/down/meta.json`, 'PUT', currentMeta, log, `down/meta (${meta.phase})`);
      // Start streaming /up.json right after the room node is created
      ensureUpWatcher();
    },
    broadcastState(snapshot) {
      let needsCloudFallback = false;
      for (const playerId of Object.keys(playersMap)) {
        if (kickedIds.has(playerId)) continue;
        const peer = peers.get(playerId);
        if (peer && peer.link === 'p2p' && peer.gameCh?.readyState === 'open') {
          safeSendChannel(peer.gameCh, { t: 'state', state: snapshot });
        } else {
          needsCloudFallback = true;
        }
      }

      if (needsCloudFallback) {
        const now = performance.now();
        if (!rtdbStateInFlight && now - lastRtdbStatePush >= 85) {
          lastRtdbStatePush = now;
          rtdbStateInFlight = true;
          fbFetch(`${roomUrl}/down/state.json`, 'PUT', snapshot, log, 'state')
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
      const slot = `e${eventCounter % 8}`;
      await fbFetch(`${roomUrl}/down/events/${slot}.json`, 'PUT', payload, log, `event/${evt.type}`).catch(() => {});
    },
    async updatePlayerRoster(playerId, patch) {
      if (!playersMap[playerId]) return;
      if (patch.teamPref) teamOverrides[playerId] = patch.teamPref;
      notifyPlayers(true);
    },
    async kickPlayer(playerId) {
      kickedIds.add(playerId);
      cleanupPeer(playerId);
      delete playersMap[playerId];
      notifyPlayers(true);
      await fbFetch(`${roomUrl}/up/players/${playerId}.json`, 'DELETE', undefined, log, `kick/${playerId}`).catch(() => {});
      await fbFetch(`${roomUrl}/down/rtc/${playerId}.json`, 'DELETE', undefined, log, `kick-rtc/${playerId}`).catch(() => {});
      await this.broadcastEvent({ type: 'kicked', targetId: playerId });
    },
    close() {
      closed = true;
      clearTimeout(rosterPushTimer);
      upWatcher?.close();
      for (const id of [...peers.keys()]) cleanupPeer(id);
      if (roomUrl) fbFetch(`${roomUrl}.json`, 'DELETE', undefined, log, 'room-cleanup').catch(() => {});
    },
  };
}

/**
 * Phone / Player Client transport.
 * Uses 1 SSE stream (/down.json) + writes to /up/* + direct WebRTC DataChannels.
 */
export function createClientTransport({
  roomCode,
  dbUrl = '',
  playerId,
  profile,
  log = null,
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
  let downWatcher = null;
  let lastCloudInputAt = 0;
  let cloudInputInFlight = false;
  let lastMetaUpdatedAt = 0;

  log?.info('client-init', `room=${roomCode} mode=${mode} playerId=${playerId}`);

  const emitEvent = (evt) => {
    if (!evt || typeof evt !== 'object') return;
    const key = evt.id ? `${evt.id}:${evt.t}` : `${evt.type}:${evt.t}`;
    if (seenEvents.has(key)) return;
    seenEvents.add(key);
    if (seenEvents.size > 64) {
      const first = seenEvents.values().next().value;
      seenEvents.delete(first);
    }
    log?.info('evt-rx', `${evt.type}`);
    onEvent(evt);
  };

  const emitRoster = (rosterObj) => {
    const list = Object.entries(rosterObj || {})
      .filter(([, p]) => p && typeof p === 'object' && p.name)
      .map(([id, p]) => ({ ...p, id }))
      .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
    onPlayersChange(list);
  };

  // ---------------- DEMO MODE (BroadcastChannel) ----------------
  if (mode === 'demo') {
    const ch = new BroadcastChannel(`foam-blitz-party-${roomCode}`);
    ch.onmessage = (e) => {
      const msg = e.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'meta') onMeta(msg.meta);
      else if (msg.t === 'roster') emitRoster(msg.roster);
      else if (msg.t === 'state') onState(msg.state);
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
  const recomputeLink = () => {
    const bothOpen = gameCh?.readyState === 'open' && ctrlCh?.readyState === 'open';
    const next = bothOpen ? 'p2p' : 'cloud';
    if (link === next) return;
    link = next;
    log?.info('rtc-link', `Link -> ${next.toUpperCase()}`);
    onLinkChange(next);
  };

  const handleOffer = async (offer) => {
    if (closed || offerHandled || typeof RTCPeerConnection === 'undefined') return;
    offerHandled = true;
    log?.info('rtc-offer-rx', 'Got host offer, creating answer');
    pc = new RTCPeerConnection(RTC_CONFIG);

    pc.ondatachannel = (e) => {
      const ch = e.channel;
      if (ch.label === 'game') {
        gameCh = ch;
        ch.onopen = () => { log?.info('rtc-dc', 'gameCh open'); recomputeLink(); };
        ch.onclose = () => recomputeLink();
        ch.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data);
            if (msg.t === 'state') onState(msg.state);
          } catch { /* ignore */ }
        };
      } else if (ch.label === 'ctrl') {
        ctrlCh = ch;
        ch.onopen = () => { log?.info('rtc-dc', 'ctrlCh open'); recomputeLink(); };
        ch.onclose = () => recomputeLink();
        ch.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data);
            if (msg.t === 'ping') {
              safeSendChannel(ctrlCh, { t: 'pong', ts: msg.ts });
            } else if (msg.t === 'meta') {
              if (msg.meta && (msg.meta.updatedAt || 0) >= lastMetaUpdatedAt) {
                lastMetaUpdatedAt = msg.meta.updatedAt || 0;
                onMeta(msg.meta);
              }
            } else if (msg.t === 'roster') {
              emitRoster(msg.roster);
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
      fbFetch(`${roomUrl}/up/rtc/${playerId}/ice/c${iceIdx}.json`, 'PUT', e.candidate.toJSON(), log, 'clientIce').catch(() => {});
    };

    pc.onconnectionstatechange = () => {
      log?.info('rtc-state', `pc=${pc.connectionState}`);
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected' || pc.connectionState === 'closed') {
        recomputeLink();
      }
    };

    try {
      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await fbFetch(
        `${roomUrl}/up/rtc/${playerId}/answer.json`,
        'PUT',
        { type: answer.type, sdp: answer.sdp, t: Date.now() },
        log,
        'rtc-answer'
      );
    } catch (err) {
      log?.warn('rtc-ans-fail', err.message);
      recomputeLink();
    }
  };

  const handleDownTree = async (tree, path) => {
    const down = tree && typeof tree === 'object' ? tree : {};
    const pathRoot = String(path || '/').split('/').filter(Boolean)[0] || '';

    if ((!pathRoot || pathRoot === 'meta') && down.meta && typeof down.meta === 'object') {
      if ((down.meta.updatedAt || 0) >= lastMetaUpdatedAt) {
        lastMetaUpdatedAt = down.meta.updatedAt || 0;
        log?.info('meta-rx', `phase=${down.meta.phase} mode=${down.meta.mode}`);
        onMeta(down.meta);
      }
    }

    if ((!pathRoot || pathRoot === 'roster') && down.roster && typeof down.roster === 'object') {
      emitRoster(down.roster);
    }

    if ((!pathRoot || pathRoot === 'state') && link !== 'p2p' && down.state && typeof down.state === 'object') {
      onState(down.state);
    }

    if ((!pathRoot || pathRoot === 'events') && down.events && typeof down.events === 'object') {
      for (const evt of Object.values(down.events)) {
        if (evt && typeof evt === 'object' && evt.t && Date.now() - evt.t < 20000) {
          emitEvent(evt);
        }
      }
    }

    if ((!pathRoot || pathRoot === 'rtc') && down.rtc && down.rtc[playerId]) {
      const sig = down.rtc[playerId];
      if (sig.offer && !offerHandled) {
        await handleOffer(sig.offer);
      }
      if (pc && sig.ice && typeof sig.ice === 'object') {
        for (const [k, cand] of Object.entries(sig.ice)) {
          if (seenHostIce.has(k) || !cand) continue;
          seenHostIce.add(k);
          try {
            await pc.addIceCandidate(new RTCIceCandidate(cand));
          } catch { /* ignore late ICE */ }
        }
      }
    }
  };

  return {
    mode,
    async join() {
      const meta = await fbFetch(`${roomUrl}/down/meta.json`, 'GET', undefined, log, 'check-room');
      if (!meta || !meta.hostId) {
        throw new Error(`Room "${roomCode}" was not found. Check the 4-letter code on the TV.`);
      }
      lastMetaUpdatedAt = meta.updatedAt || 0;
      onMeta(meta);

      await fbFetch(
        `${roomUrl}/up/players/${playerId}.json`,
        'PUT',
        { ...profile, joinedAt: Date.now() },
        log,
        'register-player'
      );

      onStatus('online');
      onLinkChange('cloud');

      // SINGLE EventSource for the entire Phone client!
      downWatcher = watchFirebasePath(
        `${roomUrl}/down.json`,
        (tree, path) => { handleDownTree(tree, path); },
        onStatus,
        log,
        'client/down'
      );

      return true;
    },
    async updateProfile(patch) {
      await fbFetch(`${roomUrl}/up/players/${playerId}.json`, 'PATCH', patch, log, `profile(${Object.keys(patch).join(',')})`);
    },
    sendInput(input, urgent = false) {
      if (link === 'p2p' && gameCh && gameCh.readyState === 'open') {
        safeSendChannel(gameCh, { t: 'input', input });
        return;
      }
      const now = performance.now();
      if (!urgent && (cloudInputInFlight || now - lastCloudInputAt < 75)) return;
      lastCloudInputAt = now;
      cloudInputInFlight = true;
      fbFetch(`${roomUrl}/up/inputs/${playerId}.json`, 'PUT', input, log, 'input')
        .catch(() => {})
        .finally(() => { cloudInputInFlight = false; });
    },
    leave() {
      if (closed) return;
      closed = true;
      downWatcher?.close();
      try { gameCh?.close(); } catch { /* ignore */ }
      try { ctrlCh?.close(); } catch { /* ignore */ }
      try { pc?.close(); } catch { /* ignore */ }
      if (roomUrl) {
        fbFetch(`${roomUrl}/up/players/${playerId}.json`, 'DELETE', undefined, log, 'leave-player').catch(() => {});
        fbFetch(`${roomUrl}/up/rtc/${playerId}.json`, 'DELETE', undefined, log, 'leave-rtc').catch(() => {});
        fbFetch(`${roomUrl}/up/inputs/${playerId}.json`, 'DELETE', undefined, log, 'leave-input').catch(() => {});
      }
    },
  };
}
