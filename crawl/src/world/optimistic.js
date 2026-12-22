// Pure optimistic UI prediction & in-flight action tracker for Crawl World (crawl/world.html).
// Makes map movement, weapon/gear equips, HUD unlocks, prompts, and party chat feel instant
// (<1ms) while the 24/7 Host processes the encrypted Firebase intent, and shows clear live
// busy/sync feedback for server-rolled RNG actions (combat attacks, checks, searches, loot).
// Pure: no DOM, no network.

import { reduceWorld, isEngaged } from './state.js';
import { getRoom } from './map.js';

/** Deterministic non-RNG actions safe to apply optimistically on the client before Host confirms. */
export const OPTIMISTIC_ACTIONS = new Set([
  'world/move',
  'world/equip',
  'world/unlock-hud',
  'world/prompt',
  'world/party-chat',
  'world/pin',
  'world/unpin',
  'world/hide-mark',
  'world/fan-pick',
]);

export const PENDING_TIMEOUT_MS = 12000;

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
  if (t === 'world/use-skill') return action.skillName ? `Using ${action.skillName}…` : 'Rolling check…';
  if (t === 'world/set-pin') return 'Saving PIN…';
  if (t === 'world/prompt') return 'Sending to AI GM…';
  if (t === 'world/unlock-hud') return 'Initializing Crawler HUD…';
  if (t === 'world/party-chat') return 'Sending party message…';
  if (t === 'world/register') return 'Entering the dungeon…';
  if (t === 'world/descend') return 'Taking the stairs…';
  if (t === 'world/pin') return 'Pinning to your notes…';
  if (t === 'world/unpin') return 'Unpinning…';
  if (t === 'world/hide-mark') return 'Tidying up…';
  if (t === 'world/fan-pick') return 'Asking your fans…';
  if (t === 'world/fan-open') return 'Opening your fan box…';
  if (t === 'world/show-start') return 'Finding your seat…';
  if (t === 'world/show-answer') return 'Answering…';
  if (t === 'world/buy') return 'Paying at the till…';
  if (t === 'world/job') return { take: 'Shaking on it…', talk: 'Talking them round…', bring: 'Handing it over…', report: 'Telling them the news…' }[action.do] || 'Seeing to it…';
  if (t === 'world/duel') return { ask: 'Throwing down the glove…', attack: 'Lunging…', guard: 'Going on guard…', yield: 'Yielding…' }[action.do] || 'Saluting…';
  if (t === 'world/become') return 'Stamping the form…';
  if (t === 'world/spend-point') return 'Growing…';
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
      // Don't fake optimistic room move if disengaging mid-combat will roll a server parting strike!
      // (Changing gear mid-fight can end the round, so that waits for the host too.)
      if (p.action.type === 'world/move' || p.action.type === 'world/equip') {
        const me = view?.crawlers?.[p.action.playerId];
        if (me && isEngaged(view, me) && (p.action.type === 'world/equip' || !me.combatGuard)) continue;
      }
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
    /** Record a newly sent player intent and return `{ reqId, action, entry, displayWorld }`. */
    submit(action, { catalog, now = Date.now(), attackName = '' } = {}) {
      pruneExpired(now);
      const pidTag = String(action?.playerId || 'p').slice(-6).replace(/[^a-zA-Z0-9-]/g, '');
      const reqId = action?.reqId || `r-${pidTag}-${now.toString(36)}-${nextReq++}`;
      const actionWithId = { ...action, reqId };
      const baseSeq = Number(serverWorld?.seq) || 0;
      const entry = {
        reqId,
        action: actionWithId,
        type: actionWithId?.type || '',
        key: actionWithId?.roomId || actionWithId?.mobId || actionWithId?.poiId || actionWithId?.boxId || actionWithId?.itemId || '',
        label: describePendingAction(actionWithId, { attackName }),
        baseSeq,
        startedAt: now,
        optimistic: OPTIMISTIC_ACTIONS.has(actionWithId?.type),
      };
      pending.push(entry);
      return {
        reqId,
        action: actionWithId,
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
      if (!nextWorld) return computeDisplay(catalog, now);
      // Guard against stale / out-of-order snapshots (allow full reset when world.id changes!)
      if (serverWorld && serverWorld.id && nextWorld.id === serverWorld.id) {
        const prevSeq = Number(serverWorld.seq) || 0;
        const nextSeq = Number(nextWorld.seq) || 0;
        if (nextSeq < prevSeq) {
          return computeDisplay(catalog, now);
        }
      } else if (serverWorld && nextWorld.id && serverWorld.id && nextWorld.id !== serverWorld.id) {
        // World was reset to a brand-new 6-day run: discard old-world pending actions
        pending = [];
      }
      serverWorld = nextWorld;
      const seq = Number(nextWorld?.seq) || 0;
      const hasAckMap = !!nextWorld?.ackedReqs && typeof nextWorld.ackedReqs === 'object';
      pending = pending.filter((p) => {
        if ((now - p.startedAt) >= PENDING_TIMEOUT_MS) return false;
        const pid = p.action?.playerId;
        if (pid && nextWorld.refusals?.[pid]?.reqId === p.reqId) return false; // the host said no
        if (hasAckMap && pid && Array.isArray(nextWorld.ackedReqs[pid]) && nextWorld.ackedReqs[pid].includes(p.reqId)) {
          return false;
        }
        // Fallback if server doesn't emit ackedReqs yet (e.g., rolling upgrade):
        if (!hasAckMap) {
          if (seq > p.baseSeq) return false;
        } else if (p.type === 'world/register' && pid && nextWorld.crawlers?.[pid]) {
          return false;
        } else if (!p.optimistic && seq > p.baseSeq && (now - p.startedAt) > 2500) {
          return false;
        }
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
