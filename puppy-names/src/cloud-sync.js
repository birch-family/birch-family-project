// Puppy Names adapter over the shared Birch Family Cloud backend (shared/family-cloud.js).
// Uses atomic per-list kv-patch operations so Dad on MacBook and Mom on iPhone can submit
// simultaneously without overwriting each other!

import {
  createAppCloud,
  isCloudEligible,
  loadFamilyCloudConfig,
  saveFamilyCloudConfig,
  takeFamilyCloudFromHash,
  buildFamilyCloudLink,
} from '../../shared/family-cloud.js';
import { createEmptyState, sanitizeState } from './logic.js';

export {
  isCloudEligible,
  loadFamilyCloudConfig,
  saveFamilyCloudConfig,
  takeFamilyCloudFromHash,
  buildFamilyCloudLink,
};

const VAULT_KEY = 'vault';

export function createPuppyCloud({ getConfig = loadFamilyCloudConfig, fetchImpl = fetch } = {}) {
  const client = createAppCloud('puppy-names', { getConfig, fetchImpl });

  return {
    status: () => client.status(),

    async loadVault() {
      const res = await client.get(VAULT_KEY);
      if (!res.ok) return res;
      return {
        ok: true,
        exists: Boolean(res.exists),
        state: res.exists && res.value ? sanitizeState(res.value) : null,
        rev: Number(res.rev || 0),
        updatedAt: Number(res.updatedAt || 0),
        hasGeminiKey: Boolean(res.hasGeminiKey),
        requiresPasscode: Boolean(res.requiresPasscode),
      };
    },

    async saveList(listId, names, readyOverride = false) {
      const ops = [
        { op: 'set', path: ['lists', listId], value: names },
        readyOverride && names.length >= 1
          ? { op: 'set', path: ['readyOverrides', listId], value: true }
          : { op: 'delete', path: ['readyOverrides', listId] },
      ];
      const res = await client.patch(VAULT_KEY, ops, createEmptyState());
      if (!res.ok) return res;
      return { ok: true, state: sanitizeState(res.value), rev: Number(res.rev || 0), updatedAt: Number(res.updatedAt || 0) };
    },

    async addGuest(guest) {
      const ops = [
        { op: 'array-upsert', path: ['guests'], idKey: 'id', value: guest },
        { op: 'set', path: ['lists', guest.id], value: [] },
      ];
      const res = await client.patch(VAULT_KEY, ops, createEmptyState());
      if (!res.ok) return res;
      return { ok: true, state: sanitizeState(res.value), rev: Number(res.rev || 0), updatedAt: Number(res.updatedAt || 0) };
    },

    async removeGuest(guestId) {
      const ops = [
        { op: 'array-remove', path: ['guests'], idKey: 'id', idValue: guestId },
        { op: 'delete', path: ['lists', guestId] },
        { op: 'delete', path: ['readyOverrides', guestId] },
      ];
      const res = await client.patch(VAULT_KEY, ops, createEmptyState());
      if (!res.ok) return res;
      return { ok: true, state: sanitizeState(res.value), rev: Number(res.rev || 0), updatedAt: Number(res.updatedAt || 0) };
    },

    async saveFullState(state) {
      const res = await client.set(VAULT_KEY, state);
      if (!res.ok) return res;
      return { ok: true, state: sanitizeState(res.value), rev: Number(res.rev || 0), updatedAt: Number(res.updatedAt || 0) };
    },

    geminiGenerate: (opts) => client.geminiGenerate(opts),
    geminiTts: (opts) => client.geminiTts(opts),
    testGemini: (opts) => client.testGemini(opts),
  };
}
