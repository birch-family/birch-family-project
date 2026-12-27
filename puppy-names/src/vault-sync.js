// Three-way sync between this device and the shared vault, with a version-history entry for
// every change.
//
// The vault used to replace a device's lists on every load, and closing a list pushed the whole
// list back. Names typed before the device was connected (or before Submit) silently vanished,
// and a stale device could wipe newer names. Comparing against `base` (the vault as this device
// last saw it) lets us apply only what changed here, and keep what changed elsewhere.

import {
  createEmptyState,
  decodeRawPayload,
  decodeStoragePayload,
  encodeStoragePayload,
  getAllMembers,
  normalizeKey,
  sanitizeState,
} from './logic.js';
import { countUnsaved } from './save-status.js';
import {
  HISTORY_STORAGE_KEY,
  MAX_HISTORY,
  createEntry,
  overflowIds,
  sameNames,
  sanitizeEntries,
} from './history.js';

export const SYNC_BASE_KEY = 'birch-puppy-names-synced-v1';

function mergeNames(base = [], local = [], cloud = []) {
  const keysOf = (arr) => new Set(arr.map(normalizeKey));
  const baseKeys = keysOf(base);
  const localKeys = keysOf(local);
  const cloudKeys = keysOf(cloud);
  return [
    ...cloud.filter((n) => localKeys.has(normalizeKey(n)) || !baseKeys.has(normalizeKey(n))),
    ...local.filter((n) => !cloudKeys.has(normalizeKey(n)) && !baseKeys.has(normalizeKey(n))),
  ];
}

const pick = (base, local, cloud) => (local !== base ? local : cloud);

/** Applies what changed on this device since `base` on top of `cloud`. */
export function mergeVault(base, local, cloud) {
  const has = (state, id) => (state.guests || []).some((g) => g.id === id);
  const removedGuests = cloud.guests.filter((g) => has(base, g.id) && !has(local, g.id));
  const addedGuests = local.guests.filter((g) => !has(base, g.id) && !has(cloud, g.id));
  const guests = [...cloud.guests.filter((g) => !removedGuests.includes(g)), ...addedGuests];

  const lists = {};
  const readyOverrides = {};
  for (const { id } of getAllMembers({ guests })) {
    lists[id] = mergeNames(base.lists[id], local.lists[id], cloud.lists[id]);
    if (pick(Boolean(base.readyOverrides[id]), Boolean(local.readyOverrides[id]), Boolean(cloud.readyOverrides[id]))) {
      readyOverrides[id] = true;
    }
  }

  const state = sanitizeState({
    ...cloud,
    guests,
    lists,
    readyOverrides,
    revealed: pick(base.revealed, local.revealed, cloud.revealed),
    favorites: mergeNames(base.favorites, local.favorites, cloud.favorites),
  });

  const ops = [];
  const changes = [];
  for (const g of removedGuests) {
    ops.push(
      { op: 'array-remove', path: ['guests'], idKey: 'id', idValue: g.id },
      { op: 'delete', path: ['lists', g.id] },
      { op: 'delete', path: ['readyOverrides', g.id] },
    );
    if (cloud.lists[g.id]?.length) changes.push({ member: g, before: cloud.lists[g.id], after: [], kind: 'removed' });
  }
  for (const g of state.guests) {
    if (!has(cloud, g.id)) ops.push({ op: 'array-upsert', path: ['guests'], idKey: 'id', value: g });
  }
  for (const member of getAllMembers(state)) {
    const { id } = member;
    const before = cloud.lists[id] || [];
    const after = state.lists[id];
    if (!sameNames(before, after)) {
      ops.push({ op: 'set', path: ['lists', id], value: after });
      changes.push({ member, before, after });
    }
    if (Boolean(state.readyOverrides[id]) !== Boolean(cloud.readyOverrides[id])) {
      ops.push(state.readyOverrides[id]
        ? { op: 'set', path: ['readyOverrides', id], value: true }
        : { op: 'delete', path: ['readyOverrides', id] });
    }
  }
  if (state.revealed !== cloud.revealed) ops.push({ op: 'set', path: ['revealed'], value: state.revealed });
  if (!sameNames(state.favorites, cloud.favorites)) ops.push({ op: 'set', path: ['favorites'], value: state.favorites });
  return { state, ops, changes };
}

export function createVaultSync({ cloud, getState, setState, storage = null, isExisting = false, device = '', now = Date.now }) {
  const read = (key) => { try { return storage?.getItem(key) ?? null; } catch { return null; } };
  const write = (key, value) => { try { storage?.setItem(key, value); } catch { /* private mode or full */ } };

  // A device upgrading from before `base` existed can't tell synced names from unsynced ones, so
  // it follows the vault (and keeps its own copy in History, see keepReplacedNames).
  let base = decodeStoragePayload(read(SYNC_BASE_KEY)) || (isExisting ? getState() : createEmptyState());
  const setBase = (next) => {
    base = next;
    write(SYNC_BASE_KEY, encodeStoragePayload(next));
  };
  setBase(base);

  let entries = sanitizeEntries(decodeRawPayload(read(HISTORY_STORAGE_KEY)));
  const saveEntries = () => {
    const drop = new Set(overflowIds(entries.filter((e) => !e.pending)));
    entries = entries.filter((e) => !drop.has(e.id));
    write(HISTORY_STORAGE_KEY, encodeStoragePayload(entries));
  };

  let confirmedAt = 0; // when the vault last confirmed `base` during this visit
  const kinds = new Map();
  let lastAt = 0;
  function record(change, { localOnly = false } = {}) {
    lastAt = Math.max(now(), lastAt + 1); // strictly increasing, so entries keep their order
    const entry = createEntry({ ...change, kind: change.kind || 'saved', device, at: lastAt, localOnly });
    if (!localOnly) {
      entry.pending = true;
      kinds.delete(change.member.id);
    }
    entries.push(entry);
    saveEntries();
    return entry.id;
  }

  function keepReplacedNames(current, next) {
    for (const member of getAllMembers(current)) {
      const names = current.lists[member.id] || [];
      const kept = new Set((next.lists[member.id] || []).map(normalizeKey));
      if (names.some((n) => !kept.has(normalizeKey(n)))) {
        record({ member, before: [], after: names, kind: 'replaced' }, { localOnly: true });
      }
    }
  }

  async function flushHistory() {
    const pending = entries.filter((e) => e.pending);
    if (!pending.length) return;
    const res = await cloud.patchHistory(pending.map(({ pending: _flag, ...value }) => (
      { op: 'array-upsert', path: ['entries'], idKey: 'id', value }
    )));
    if (!res.ok) return; // stays pending; the next sync retries
    const sent = new Set(pending.map((e) => e.id));
    for (const e of entries) if (sent.has(e.id)) delete e.pending;
    saveEntries();
    const extra = overflowIds(res.entries, MAX_HISTORY);
    if (extra.length) {
      await cloud.patchHistory(extra.map((id) => ({ op: 'array-remove', path: ['entries'], idKey: 'id', idValue: id })));
    }
  }

  async function syncOnce() {
    const res = await cloud.loadVault();
    if (!res.ok) return res;

    const local = getState();
    const cloudState = res.state || createEmptyState();
    const from = res.exists ? base : createEmptyState();
    const merged = mergeVault(from, local, cloudState);
    let latest = cloudState;

    if (merged.ops.length) {
      // Log first: if the app is closed mid-save, the names being replaced are still on record.
      const logged = [];
      for (const change of merged.changes) {
        const id = change.member.id;
        const mine = local.lists[id] || [];
        // Two people's names were combined, so also keep this device's half on its own.
        const onRecord = entries.some((e) => e.listId === id && sameNames(e.after, mine));
        if (mine.length && !onRecord && !sameNames(mine, change.after) && !sameNames(mine, from.lists[id])) {
          logged.push(record({ member: change.member, before: [], after: mine, kind: 'device' }));
        }
        logged.push(record({ ...change, kind: change.kind || kinds.get(id) }));
      }
      const saved = await cloud.patchVault(merged.ops);
      if (!saved.ok) {
        entries = entries.filter((e) => !logged.includes(e.id));
        saveEntries();
        return saved;
      }
      latest = saved.state;
      kinds.clear();
    }

    // Names typed while the requests were in flight are re-applied on top of the result.
    const current = getState();
    const next = mergeVault(local, current, latest).state;
    keepReplacedNames(current, next);
    setBase(latest);
    confirmedAt = now();
    setState(next);
    await flushHistory();
    return res;
  }

  let running = null;
  let again = false;

  return {
    /** Saves this device's changes and picks up everyone else's. Never rejects on network errors. */
    sync() {
      if (running) {
        again = true;
        return running;
      }
      running = (async () => {
        let res;
        do {
          again = false;
          res = await syncOnce();
        } while (again && res.ok);
        return res;
      })().finally(() => { running = null; });
      return running;
    },
    record,
    /** Labels the next logged change to a list (e.g. 'restored', 'cleared'). */
    tag(listId, kind) { kinds.set(listId, kind); },
    /** Treats `state` as already in step with the vault, so none of it is uploaded as new names. */
    markSynced(state) { setBase(state); },
    localEntries: () => entries,
    /** What the vault has confirmed holding, compared with what is on screen right now. */
    savedState() {
      const local = getState();
      return {
        confirmedAt,
        unsaved: countUnsaved(base, local),
        otherUnsaved: mergeVault(base, local, base).ops.length > 0,
      };
    },
    async loadHistory() {
      const res = await cloud.loadHistory();
      if (!res.ok) return { ...res, entries };
      return { ok: true, entries: sanitizeEntries([...res.entries, ...entries]) };
    },
  };
}
