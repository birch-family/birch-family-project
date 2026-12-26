import test from 'node:test';
import assert from 'node:assert/strict';
import { isVersionBumpOnlyDiff, selectSmokeTargets } from '../smoke-scope.mjs';

const pillDiff = (from, to) => `@@ -1 +1 @@\n-  <span data-repo-version>${from}</span>\n+  <span data-repo-version>${to}</span>\n`;
const queryDiff = (from, to) => `@@ -1 +1 @@\n-  <script src="app.js?v=${from}"></script>\n+  <script src="app.js?v=${to}"></script>\n`;
const verDiff = (from, to) => `@@ -5 +5 @@\n-export const REPO_VERSION = '${from}';\n+export const REPO_VERSION = '${to}';\n`;

test('isVersionBumpOnlyDiff recognizes mechanical bump-version.mjs edits and rejects logic edits', () => {
  assert.equal(isVersionBumpOnlyDiff(verDiff('v0.6.1', 'v0.6.2'), 'shared/version.js'), true);
  assert.equal(isVersionBumpOnlyDiff(`${verDiff('v0.6.1', 'v0.6.2')}+export const FOO = 1;\n`, 'shared/version.js'), false);
  assert.equal(isVersionBumpOnlyDiff(pillDiff('v0.6.1', 'v0.6.2'), 'pinball/index.html'), true);
  assert.equal(isVersionBumpOnlyDiff(queryDiff('0.6.1', '0.6.2'), 'nerf-gun-fight/index.html'), true);
  assert.equal(isVersionBumpOnlyDiff(`${pillDiff('v0.6.1', 'v0.6.2')}+<button>New</button>\n`, 'pinball/index.html'), false);
  assert.equal(isVersionBumpOnlyDiff('@@ -1 +1 @@\n-  <script src="app.js?v=0.6.1"></script>\n+  <script src="other.js?v=0.6.2"></script>\n', 'pinball/index.html'), false);
  assert.equal(isVersionBumpOnlyDiff('@@ -1 +1 @@\n+  <script src="new.js?v=0.6.2"></script>\n', 'pinball/index.html'), false);
  assert.equal(isVersionBumpOnlyDiff('', 'pinball/index.html'), false);
});

test('selectSmokeTargets scopes single-app PRs with version bumps strictly to the changed app', () => {
  const files = [
    'shared/version.js',
    'index.html',
    'pinball/index.html',
    'open-roadster/index.html',
    'game-checks/index.html',
    'game-checks/src/app.js',
  ];
  const diffs = {
    'shared/version.js': verDiff('v0.6.1', 'v0.6.2'),
    'index.html': pillDiff('v0.6.1', 'v0.6.2'),
    'pinball/index.html': pillDiff('v0.6.1', 'v0.6.2'),
    'open-roadster/index.html': pillDiff('v0.6.1', 'v0.6.2'),
    'game-checks/index.html': `${pillDiff('v0.6.1', 'v0.6.2')}+<button id="x">Hi</button>\n`,
  };
  assert.deepEqual(selectSmokeTargets(files, (f) => diffs[f] || ''), ['game-checks']);
});

test('selectSmokeTargets runs all apps when shared logic, root hub, or smoke CI files change', () => {
  assert.deepEqual(selectSmokeTargets(['shared/gamepad-nav-core.js']), []);
  assert.deepEqual(selectSmokeTargets(['hub.js']), []);
  assert.deepEqual(selectSmokeTargets(['style.css']), []);
  assert.deepEqual(selectSmokeTargets(['scripts/smoke.mjs']), []);
  assert.deepEqual(selectSmokeTargets(['.github/workflows/checks.yml']), []);
  assert.deepEqual(selectSmokeTargets(['index.html'], () => '@@ -1 +1 @@\n+<h1>Changed</h1>\n'), []);
  assert.deepEqual(selectSmokeTargets(['shared/version.js'], () => '@@ -1 +1 @@\n+export function x() {}\n'), []);
});

test('selectSmokeTargets runs hub sanity check on docs-only PRs and supports multi-app PRs', () => {
  assert.deepEqual(selectSmokeTargets(['AGENTS.md', 'game-checks/README.md']), ['hub']);
  assert.deepEqual(selectSmokeTargets(['game-checks/src/app.js', 'open-roadster/src/main.js']), ['game-checks', 'open-roadster']);
});

test('changing pinball or crawl code also smokes the games that borrow it', () => {
  assert.deepEqual(selectSmokeTargets(['pinball/src/audio/audio.js']), ['pinball', 'skeeball', 'space-trio']);
  assert.deepEqual(selectSmokeTargets(['crawl/src/gfxauto.js']), ['crawl', 'skeeball']);
  assert.deepEqual(selectSmokeTargets(['skeeball/src/main.js']), ['skeeball']);
  assert.deepEqual(selectSmokeTargets(['pinball/styles.css']), ['pinball']);
  assert.deepEqual(selectSmokeTargets(['space-trio/src/sim.js']), ['space-trio']);
});
