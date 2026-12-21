// Master version for the entire Birch Family Project repository (Hub + all apps).
// This is the single source of truth so no app can drift onto a separate version.
// Use `node scripts/bump-version.mjs vX.Y.Z` to update this file and all HTML pills together.

export const REPO_VERSION = 'v0.13.16';

export const REPO_VERSION_BARE = REPO_VERSION.replace(/^v/i, '');

export function formatVersion(v = REPO_VERSION) {
  const clean = String(v || '').trim().replace(/^v/i, '');
  return clean ? `v${clean}` : '';
}

export function bareVersion(v = REPO_VERSION) {
  return String(v || '').trim().replace(/^v/i, '');
}

export function isValidVersion(v) {
  return /^v\d+\.\d+\.\d+$/.test(String(v || ''));
}

/**
 * Syncs every `[data-repo-version]` pill in the given DOM root to the master repo version.
 * Pure/safe in non-DOM environments when `root` is omitted or null.
 */
export function applyVersionPills(root = globalThis.document, version = REPO_VERSION) {
  if (!root || typeof root.querySelectorAll !== 'function') return 0;
  const label = formatVersion(version);
  if (!label) return 0;
  const nodes = root.querySelectorAll('[data-repo-version]');
  let count = 0;
  for (const el of nodes) {
    if (el.textContent !== label) el.textContent = label;
    count += 1;
  }
  return count;
}
