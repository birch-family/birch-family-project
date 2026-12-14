// "Update the Deck now": is the Deck behind, and how should a press reach it?
// Pure functions, so the page and the tests share them.
//
// - On the Deck itself (its Firefox, a Linux desktop browser) the page opens warlocksixty://update.
//   The Deck's sync script (v3 and later) registers itself for that link and updates at once.
// - Anywhere else (a phone, or a Deck whose sync script is older) the page writes a request to the
//   family database, which the Deck's listener picks up.

/** The link the Deck's sync script handles (addon/sync.sh, ensure_link). */
export const UPDATE_LINK = 'warlocksixty://update';

/** The first sync script version that handles UPDATE_LINK. */
export const LINK_SYNC_VERSION = 3;

/** Compare dotted versions ("1.10.0" > "1.9.2"). Returns -1, 0 or 1. Missing parts count as 0. */
export function compareVersions(a, b) {
  const pa = String(a ?? '').trim().replace(/^v/i, '').split('.');
  const pb = String(b ?? '').trim().replace(/^v/i, '').split('.');
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = parseInt(pa[i], 10) || 0;
    const y = parseInt(pb[i], 10) || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

/** True only when both versions are known and the published one is newer than the Deck's. */
export function deckNeedsUpdate({ latest, onDeck } = {}) {
  if (!latest || !onDeck) return false;
  return compareVersions(latest, onDeck) > 0;
}

/**
 * Is this page open on the Steam Deck? Its Firefox reports a Linux desktop (X11 or Wayland on
 * x86_64); phones and tablets say Android, iPhone or iPad. Another Linux PC looks the same, but
 * there the link just does nothing, and the bottom button's hint explains the other way.
 */
export function isDeckBrowser(ua) {
  const s = String(ua || '');
  if (/Android|iPhone|iPad|iPod|Mobile|CrOS/i.test(s)) return false;
  return /\b(X11|Wayland)\b/.test(s) && /Linux/.test(s);
}

/**
 * The Deck's sync script version, from what it last told the page: the upload (dv, sent whenever
 * WoW saves) or its last answer to an update request (v), whichever is newer. 0 when unknown.
 */
export function deckSyncVersion(upload, deckAnswer) {
  const n = (v) => {
    const x = parseInt(v, 10);
    return Number.isFinite(x) && x > 0 ? x : 0;
  };
  return Math.max(n(upload && upload.dv), n(deckAnswer && deckAnswer.v));
}

/** 'link' on the Deck once its sync script handles the link; otherwise 'remote'. */
export function updateRoute({ ua, syncVersion } = {}) {
  return isDeckBrowser(ua) && Number(syncVersion) >= LINK_SYNC_VERSION ? 'link' : 'remote';
}
