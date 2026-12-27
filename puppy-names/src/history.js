// Version history for Puppy Names lists: a pure, append-only change log.
// Each entry keeps the list's names before AND after a change, so any earlier version can be
// restored even if the change was made by an older copy of the app that kept no log.

import { cleanName, normalizeKey, MAX_NAMES, MAX_NAME_LEN } from './logic.js';

export const HISTORY_STORAGE_KEY = 'birch-puppy-names-history-v1';
export const MAX_HISTORY = 80;

let idCounter = 0;

export function describeDevice({ userAgent = '', touchPoints = 0, standalone = false } = {}) {
  let name = 'Unknown device';
  if (/iPhone/.test(userAgent)) name = 'iPhone';
  else if (/iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)) name = 'iPad';
  else if (/Silk|\bKF[A-Z]{2,}/.test(userAgent)) name = 'Fire Tablet';
  else if (/Android/.test(userAgent)) name = 'Android';
  else if (/Macintosh/.test(userAgent)) name = 'Mac';
  else if (/Windows/.test(userAgent)) name = 'Windows PC';
  return standalone ? `${name} (Home Screen app)` : name;
}

export function createEntry({ kind, member, before = [], after = [], device = '', at = Date.now(), localOnly = false }) {
  idCounter += 1;
  const entry = {
    id: `${at.toString(36)}-${idCounter}-${Math.random().toString(36).slice(2, 8)}`,
    at,
    kind,
    listId: member.id,
    label: member.label,
    device,
    before: [...before],
    after: [...after],
  };
  if (member.isGuest) entry.guest = { ...member };
  if (localOnly) entry.localOnly = true;
  return entry;
}

function sanitizeNames(raw) {
  return (Array.isArray(raw) ? raw : [])
    .map((n) => cleanName(n).slice(0, MAX_NAME_LEN))
    .filter((n) => normalizeKey(n))
    .slice(0, MAX_NAMES);
}

export function sanitizeEntries(raw) {
  const seen = new Set();
  const out = [];
  for (const e of Array.isArray(raw) ? raw : []) {
    const at = Number(e?.at);
    if (!e?.id || !e.listId || !Number.isFinite(at) || seen.has(e.id)) continue;
    seen.add(e.id);
    out.push({
      ...e,
      at,
      label: cleanName(e.label) || String(e.listId),
      device: cleanName(e.device),
      before: sanitizeNames(e.before),
      after: sanitizeNames(e.after),
    });
  }
  return out;
}

export function sameNames(a = [], b = []) {
  if (a.length !== b.length) return false;
  const keys = new Set(a.map(normalizeKey));
  return b.every((n) => keys.has(normalizeKey(n)));
}

/** Newest-first restorable versions, for one list or (listId null) for every list. */
export function buildVersions(rawEntries, listId = null) {
  const sorted = sanitizeEntries(rawEntries)
    .filter((e) => !listId || e.listId === listId)
    .sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));

  const versions = [];
  const shared = sorted.filter((e) => !e.localOnly);
  for (const e of sorted) {
    const base = { listId: e.listId, label: e.label, guest: e.guest || null, at: e.at, device: e.device };
    if (e.localOnly) {
      // Only worth showing when no shared version already holds these names.
      const known = shared.some((o) => o.listId === e.listId && (sameNames(o.after, e.after) || sameNames(o.before, e.after)));
      if (!known) versions.push({ ...base, key: e.id, kind: e.kind, names: e.after });
      continue;
    }
    versions.push({ ...base, key: e.id, kind: e.kind, names: e.after });
    const older = shared.find((o) => o.listId === e.listId && o !== e && sorted.indexOf(o) > sorted.indexOf(e));
    if (e.before.length && !(older && sameNames(older.after, e.before))) {
      versions.push({ ...base, key: `${e.id}:before`, kind: 'before', names: e.before });
    }
  }
  return versions;
}

/** Ids of the oldest entries beyond the cap, so the shared log can't grow without limit. */
export function overflowIds(entries, max = MAX_HISTORY) {
  return [...entries].sort((a, b) => b.at - a.at).slice(max).map((e) => e.id);
}
