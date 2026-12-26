#!/usr/bin/env node
// Decides which apps `scripts/smoke.mjs` needs to run on a PR, so single-app PRs don't spend
// minutes re-smoking unrelated 3D games. Pure logic exported for tests.
//
// Rules:
//  - Any logic change in `shared/` (anything other than a pure REPO_VERSION line bump in
//    `shared/version.js`), root Hub files (`index.html` beyond version pill, `style.css`, `hub.js`,
//    `thumbs/`), `scripts/smoke.mjs`, `scripts/smoke-scope.mjs`, or `.github/workflows/checks.yml`
//    triggers a full smoke test (prints nothing = all apps).
//  - An HTML file whose diff ONLY changes `data-repo-version` pills or `?v=X.Y.Z` cache-busters
//    (mechanical `scripts/bump-version.mjs` output) does not force unrelated apps to re-smoke.
//  - Any other change inside an app folder adds that app to the smoke filter list.
//  - If no UI/app files changed (docs/CI-only PR), smoke `hub` as a fast sanity check.
//
// Usage: node scripts/smoke-scope.mjs origin/main...HEAD

import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const APP_DIRS = ['pinball', 'nerf-gun-fight', 'wizard-mutations', 'open-roadster', 'space-trio', 'skeeball', 'crawl', 'game-checks'];
// Apps that load another app's code, so a change there has to be tried in both.
const BORROWERS = {
  pinball: ['skeeball', 'space-trio'], // its sound, music, glow and three.js
  crawl: ['skeeball'], // its automatic graphics level (src/gfxauto.js)
};

function normalizeVersionTokens(line, filePath) {
  if (filePath === 'shared/version.js') {
    return line.replace(/export const REPO_VERSION = 'v\d+\.\d+\.\d+';/, "export const REPO_VERSION = 'VER';");
  }
  if (filePath.endsWith('.html')) {
    return line
      .replace(/(<[^>]*\bdata-repo-version\b[^>]*>)v\d+\.\d+\.\d+(<\/[^>]+>)/g, '$1VER$2')
      .replace(/([?&]v=)\d+\.\d+\.\d+/g, '$1VER');
  }
  return line;
}

/** True when every +/- content line in a unified diff is solely a repo version bump. */
export function isVersionBumpOnlyDiff(diffText, filePath) {
  if (filePath !== 'shared/version.js' && !filePath.endsWith('.html')) return false;
  const minus = [];
  const plus = [];
  for (const l of String(diffText || '').split(/\r?\n/)) {
    if (l.startsWith('---') || l.startsWith('+++')) continue;
    if (l.startsWith('-')) minus.push(l.slice(1));
    else if (l.startsWith('+')) plus.push(l.slice(1));
  }
  if (!minus.length || minus.length !== plus.length) return false;
  return minus.every((line, i) => {
    const normA = normalizeVersionTokens(line, filePath);
    const normB = normalizeVersionTokens(plus[i], filePath);
    return normA === normB && normA !== line;
  });
}

/**
 * Compute smoke.mjs filter arguments from changed file paths and an optional diff lookup.
 * Returns `[]` when ALL apps should be smoked, or a non-empty array of app filter names.
 */
export function selectSmokeTargets(changedFiles, getDiff = () => '') {
  const targets = new Set();
  for (const raw of changedFiles || []) {
    const file = String(raw || '').replace(/\\/g, '/').trim();
    if (!file) continue;

    // CI / smoke tooling itself: smoke everything so changes are verified end-to-end.
    if (file === 'scripts/smoke.mjs' || file === 'scripts/smoke-scope.mjs' || file === '.github/workflows/checks.yml') {
      return [];
    }

    // Shared modules: a mechanical REPO_VERSION bump alone does not require smoking unrelated apps,
    // but any other edit in shared/ smokes every app.
    if (file.startsWith('shared/')) {
      if (file === 'shared/version.js' && isVersionBumpOnlyDiff(getDiff(file), file)) continue;
      if (file.startsWith('shared/tests/')) continue;
      return [];
    }

    // Root hub assets/logic
    if (file === 'style.css' || file === 'hub.js' || file.startsWith('thumbs/')) {
      return [];
    }
    if (file === 'index.html') {
      if (isVersionBumpOnlyDiff(getDiff(file), file)) continue;
      return [];
    }

    // App-scoped files
    const top = file.split('/')[0];
    if (APP_DIRS.includes(top)) {
      if (file.endsWith('.html') && isVersionBumpOnlyDiff(getDiff(file), file)) continue;
      if (file.endsWith('.md')) continue;
      targets.add(top);
      if (/\/(src|vendor)\//.test(file)) for (const app of BORROWERS[top] || []) targets.add(app);
    }
  }

  return targets.size ? [...targets].sort() : ['hub'];
}

const isCli = (() => {
  if (!process.argv[1]) return false;
  const a = resolve(fileURLToPath(import.meta.url));
  const b = resolve(process.argv[1]);
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
})();

if (isCli) {
  const range = process.argv[2] || 'origin/main...HEAD';
  let files;
  try {
    files = execFileSync('git', ['diff', '--name-only', range], { encoding: 'utf8' })
      .split(/\r?\n/)
      .filter(Boolean);
  } catch (err) {
    // Fallback safely to all apps if git range is unavailable.
    console.error(`smoke-scope: git diff failed for "${range}" (${err.message}); falling back to all apps`);
    process.exit(0);
  }
  const getDiff = (f) => {
    try {
      return execFileSync('git', ['diff', '-U0', range, '--', f], { encoding: 'utf8' });
    } catch {
      return '';
    }
  };
  const targets = selectSmokeTargets(files, getDiff);
  if (targets.length) process.stdout.write(`${targets.join(' ')}\n`);
}
