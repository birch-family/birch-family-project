// Pure optimistic UI prediction & in-flight action tracker for Crawl World (crawl/world.html).
// Makes map movement, weapon/gear equips, HUD unlocks, prompts, and party chat feel instant
// (<1ms) while the 24/7 Host processes the encrypted Firebase intent, and shows clear live
// busy/sync feedback for server-rolled RNG actions (combat attacks, checks, searches, loot).
// Pure: no DOM, no network.

import { reduceWorld } from './state.js';
import { getRoom } from './map.js';

/** Deterministic non-RNG actions safe to apply optimistically on the client before Host confirms. */
export const OPTIMISTIC_ACTIONS = new Set([
  'world/move',
  'world/equip',
  'world/unlock-hud',
  'world/prompt',
  'world/party-chat',
]);

export const PENDING_TIMEOUT_MS = 6500;

/** Human-readable status label while an action is syncing with the 24/7 Host. */
export function describePendingAction(action, { attackName = '' } = {}) {
  const t = String(action?.type || '');
  if (t === 'world/move') {
    const dest = getRoom(action.roomId);
    return `Walking to ${dest?.title || 'next room'}…`;
  }
  if (t === 'world/attack') return `Attacking with ${attackName || 'weapon'}…`;
  if (t === 'world/guard') return 'Bracing (+4 Evade)…';
  if (t === 'world/end-round') return 'Ending round…';
  if (t === 'world/search') return 'Inspecting room…';
  if (t === 'world/roll-resolve') return 'Rolling dice…';
  if (t === 'world/open-loot') return 'Opening Loot Box…';
  if (t === 'world/equip') return action.equipped ? 'Equipping gear…' : 'Unequipping gear…';
  if (t === 'world/use-item') return 'Using item…';
  if (t === 'world/spend-favor') return 'Spending AI Favor…';
  if (t === 'world/flee') return 'Disengaging from fight…';
  if (t === 'world/bopca-heal') return 'Ordering Bopca Hot Meal…';
  if (t === 'world/prompt') return 'Sending to AI GM…';
  if (t === 'world/unlock-hud') return 'Initializing Crawler HUD…';
  if (t === 'world/party-chat') return 'Sending party message…';
  if (t === 'world/register') return 'Entering Floor One…';
  return 'Syncing with server…';
}

/**
 * Create a pure optimistic state & pending-intent tracker.
 * Replays deterministic pending actions over the latest authoritative Host snapshot,
 * and drops entries once `serverWorld.seq` advances past their submission sequence or times out.
 */
export function createOptimisticTracker() {
  let serverWorld = null;
  let pending = [];
  let nextReq = 1;

  function computeDisplay(catalog, now) {
    if (!serverWorld) return null;
    let view = serverWorld;
    for (const p of pending) {
      if (!OPTIMISTIC_ACTIONS.has(p.action.type)) continue;
      const res = reduceWorld(view, p.action, { catalog, now: p.startedAt || now });
      if (res.ok && res.world) view = res.world;
    }
    return view;
  }

  function pruneExpired(now) {
    const before = pending.length;
    pending = pending.filter((p) => (now - p.startedAt) < PENDING_TIMEOUT_MS);
    return pending.length !== before;
  }

  return {
    /** Record a newly sent player intent and return `{ reqId, displayWorld, optimistic }`. */
    submit(action, { catalog, now = Date.now(), attackName = '' } = {}) {
      pruneExpired(now);
      const reqId = `req-${nextReq++}`;
      const baseSeq = Number(serverWorld?.seq) || 0;
      const entry = {
        reqId,
        action,
        type: action?.type || '',
        key: action?.roomId || action?.mobId || action?.poiId || action?.boxId || action?.itemId || '',
        label: describePendingAction(action, { attackName }),
        baseSeq,
        startedAt: now,
        optimistic: OPTIMISTIC_ACTIONS.has(action?.type),
      };
      pending.push(entry);
      return {
        reqId,
        entry,
        displayWorld: computeDisplay(catalog, now),
      };
    },

    /** Drop a failed intent (e.g. network error) and return reverted displayWorld. */
    fail(reqId, { catalog, now = Date.now() } = {}) {
      pending = pending.filter((p) => p.reqId !== reqId);
      return computeDisplay(catalog, now);
    },

    /** Reconcile a newly arrived authoritative Host snapshot against in-flight intents. */
    reconcile(nextWorld, { catalog, now = Date.now() } = {}) {
      serverWorld = nextWorld;
      const seq = Number(nextWorld?.seq) || 0;
      pending = pending.filter((p) => {
        if ((now - p.startedAt) >= PENDING_TIMEOUT_MS) return false;
        // Once the server's sequence has advanced past when this intent was sent, clear it
        if (seq > p.baseSeq) return false;
        return true;
      });
      return computeDisplay(catalog, now);
    },

    /** Expire timed-out intents (safe to call on a timer). */
    sweep({ catalog, now = Date.now() } = {}) {
      const changed = pruneExpired(now);
      return { changed, displayWorld: computeDisplay(catalog, now) };
    },

    /** Current display world (serverWorld + deterministic pending intents). */
    displayWorld(catalog, now = Date.now()) {
      return computeDisplay(catalog, now);
    },

    /** True if any intent of `type` (optionally matching `key`) is currently awaiting Host confirmation. */
    isPending(type, key = null) {
      return pending.some((p) => p.type === type && (key === null || p.key === key));
    },

    /** Current list of in-flight intents for status banners. */
    list() {
      return pending.slice();
    },

    /** Clear all pending intents (e.g. sandbox mode or reconnect). */
    clear() {
      pending = [];
    },
  };
}
