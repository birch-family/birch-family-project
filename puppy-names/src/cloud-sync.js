// Puppy Names adapter over the shared Birch Family Cloud backend (shared/family-cloud.js).
// Uses atomic per-list kv-patch operations so Dad on MacBook and Mom on iPhone can submit
// different lists simultaneously. vault-sync.js decides what to write; the version history lives
// under its own key so nothing that rewrites the vault can erase it.

import {
  createAppCloud,
  isCloudEligible,
  loadFamilyCloudConfig,
  saveFamilyCloudConfig,
  takeFamilyCloudFromHash,
  buildFamilyCloudLink,
} from '../../shared/family-cloud.js';
import { createEmptyState, sanitizeState } from './logic.js';
import { sanitizeEntries } from './history.js';

export {
  isCloudEligible,
  loadFamilyCloudConfig,
  saveFamilyCloudConfig,
  takeFamilyCloudFromHash,
  buildFamilyCloudLink,
};

const VAULT_KEY = 'vault';
const HISTORY_KEY = 'history';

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

    async patchVault(ops) {
      const res = await client.patch(VAULT_KEY, ops, createEmptyState());
      if (!res.ok) return res;
      return { ok: true, state: sanitizeState(res.value) };
    },

    async loadHistory() {
      const res = await client.get(HISTORY_KEY);
      if (!res.ok) return res;
      return { ok: true, entries: sanitizeEntries(res.value?.entries) };
    },

    async patchHistory(ops) {
      const res = await client.patch(HISTORY_KEY, ops, { entries: [] });
      if (!res.ok) return res;
      return { ok: true, entries: sanitizeEntries(res.value?.entries) };
    },

    geminiGenerate: (opts) => client.geminiGenerate(opts),
    geminiTts: (opts) => client.geminiTts(opts),
    testGemini: (opts) => client.testGemini(opts),
  };
}
