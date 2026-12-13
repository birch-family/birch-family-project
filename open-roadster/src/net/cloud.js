// Pure helpers for the party's Firebase (cloud fallback) traffic, copied from Foam Blitz
// (nerf-gun-fight/js/net-cloud.js). They keep the Spark plan's 10 GB/month download allowance safe:
//  - writes ask Firebase not to echo the data back (?print=silent);
//  - the cloud copy of the state is deflated + base64 text and capped in size by the rules
//    (open-roadster/firebase-rules.json), as are events and each player's updates;
//  - rooms carry an `alive` heartbeat (server time), so a room abandoned for 2 hours can be
//    reopened by the next host that draws its code, and a host remembers the rooms it opened so it
//    can delete them on its next start even after a crash.
// The size caps below must match the rules; tests/party.test.js checks that they do.

export const UP_J_MAX = 6000; // one player's update (pose, new breaks, feats) as JSON text
export const STATE_Z_MAX = 24000; // deflated + base64 state text
export const STATE_J_MAX = 48000; // plain JSON state text (browsers without CompressionStream)
export const EVENT_J_MAX = 4000;

/** A room is stale when its heartbeat is older than this (the rules use the same number). */
export const STALE_MS = 2 * 3600e3;
/** How often a live TV refreshes its room's heartbeat. */
export const HEARTBEAT_MS = 10 * 60e3;
/** How many of its own rooms a TV remembers for cleanup. */
export const REMEMBER_ROOMS = 6;

/** Firebase's "server time" placeholder: the rules can then trust the heartbeat's clock. */
export const SERVER_TIME = Object.freeze({ '.sv': 'timestamp' });

/** Add ?print=silent to a write so Firebase answers 204 instead of sending the data back. */
export function silentUrl(url) {
  return `${url}${url.includes('?') ? '&' : '?'}print=silent`;
}

/**
 * The list a TV keeps (in localStorage) of rooms it opened: newest first, without duplicates,
 * at most REMEMBER_ROOMS. entry: { code, hostId }.
 */
export function rememberRoom(list, entry) {
  const clean = (Array.isArray(list) ? list : []).filter((r) => r && typeof r.code === 'string' && typeof r.hostId === 'string');
  return [entry, ...clean.filter((r) => r.code !== entry.code)].slice(0, REMEMBER_ROOMS);
}

/**
 * Which remembered rooms to delete now: every one but the room this TV is opening. A room is
 * deleted only if its meta still names the hostId that opened it (see roomIsOurs), so a code
 * another TV has since reused is left alone.
 */
export function roomsToClear(list, currentCode) {
  return (Array.isArray(list) ? list : []).filter((r) => r && r.code !== currentCode);
}

/** True when a room's down/meta/hostId (as read back) is the one this TV wrote. */
export function roomIsOurs(hostIdNow, entry) {
  return typeof hostIdNow === 'string' && hostIdNow === entry?.hostId;
}

/**
 * True when the host should take a guest's update that came through Firebase `/up/inputs`. Those
 * are only ignored while the guest's direct link has really delivered an update recently, so a
 * link that only one side thinks is open (Safari can hand over channels that are already open)
 * can never silently drop a guest's car.
 */
export function shouldAcceptCloudInput(peer, nowMs, p2pFreshMs = 1500) {
  if (!peer || peer.link !== 'p2p') return true;
  if (!peer.lastP2pInputAt) return true;
  return (nowMs - peer.lastP2pInputAt) >= p2pFreshMs;
}

/**
 * True when at least one joined (not kicked) player has no open P2P game channel, so the TV must
 * mirror state and events through Firebase. peers: Map(playerId -> { link, gameCh }).
 */
export function needsCloud(playerIds, peers, kickedIds = new Set()) {
  for (const id of playerIds) {
    if (kickedIds.has(id)) continue;
    const peer = peers.get(id);
    if (!(peer && peer.link === 'p2p' && peer.gameCh?.readyState === 'open')) return true;
  }
  return false;
}

/**
 * True when a cloud state with sequence q should be dropped because a newer one was already
 * shown. A much smaller q means the TV restarted its count, so that one is taken.
 */
export function isStaleSeq(q, lastQ) {
  return Number.isFinite(lastQ) && q <= lastQ && lastQ - q < 100;
}

function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function fromBase64(text) {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

async function pipeThrough(bytes, stream) {
  const piped = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(piped).arrayBuffer());
}

const canDeflate = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';

/** Game snapshot -> what the TV writes to the room's `state`: { q, z } (deflated) or { q, j }. */
export async function encodeCloudState(snapshot) {
  const json = JSON.stringify(snapshot);
  const q = Number.isFinite(snapshot?.seq) ? snapshot.seq : 0;
  if (canDeflate()) {
    try {
      const z = toBase64(await pipeThrough(new TextEncoder().encode(json), new CompressionStream('deflate-raw')));
      return { q, z };
    } catch {
      // fall through to plain text
    }
  }
  return { q, j: json };
}

/** The room's `state` node -> game snapshot (null when unreadable). */
export async function decodeCloudState(node) {
  if (!node || typeof node !== 'object') return null;
  try {
    if (typeof node.z === 'string') {
      if (!canDeflate()) return null;
      const bytes = await pipeThrough(fromBase64(node.z), new DecompressionStream('deflate-raw'));
      return JSON.parse(new TextDecoder().decode(bytes));
    }
    if (typeof node.j === 'string') return JSON.parse(node.j);
  } catch {
    return null;
  }
  return null;
}

/** Event -> { id, t, j } for `down/events/eN` (the rules cap j). null when too big to send. */
export function encodeCloudEvent(evt) {
  const j = JSON.stringify(evt);
  if (j.length > EVENT_J_MAX) return null;
  return { id: evt.id ?? 0, t: evt.t ?? Date.now(), j };
}

/** `down/events/eN` node -> event (null when unreadable). */
export function decodeCloudEvent(node) {
  if (!node || typeof node !== 'object' || typeof node.j !== 'string') return null;
  try {
    const evt = JSON.parse(node.j);
    return evt && typeof evt === 'object' ? evt : null;
  } catch {
    return null;
  }
}
