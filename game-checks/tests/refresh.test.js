import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO_VERSION, REPO_VERSION_BARE } from '../../shared/version.js';
import { APP_FILES, parseRepoVersion, compareVersions, checkLiveVersion, hardRefresh } from '../src/refresh.js';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');

test('parseRepoVersion and compareVersions handle semver strings accurately', () => {
  assert.equal(parseRepoVersion("export const REPO_VERSION = 'v0.6.1';\n"), 'v0.6.1');
  assert.equal(parseRepoVersion('export const REPO_VERSION = "v1.10.2";'), 'v1.10.2');
  assert.equal(parseRepoVersion('something else'), '');

  assert.ok(compareVersions('v0.6.1', 'v0.6.0') > 0);
  assert.ok(compareVersions('v0.10.0', 'v0.6.9') > 0);
  assert.ok(compareVersions('v1.0.0', 'v0.99.99') > 0);
  assert.equal(compareVersions('v0.6.1', 'v0.6.1'), 0);
  assert.ok(compareVersions('v0.6.0', 'v0.6.1') < 0);
  assert.equal(compareVersions('bad', 'v0.6.0'), 0);
});

test('checkLiveVersion reports only a strictly newer live version and swallows errors', async () => {
  const fetchNewer = async (url, opt) => {
    assert.equal(opt.cache, 'no-store');
    return { ok: true, text: async () => "export const REPO_VERSION = 'v0.6.2';" };
  };
  assert.equal(await checkLiveVersion({ current: 'v0.6.1', fetchFn: fetchNewer }), 'v0.6.2');
  assert.equal(await checkLiveVersion({ current: 'v0.6.2', fetchFn: fetchNewer }), '');
  assert.equal(await checkLiveVersion({ current: 'v0.7.0', fetchFn: fetchNewer }), '');
  assert.equal(await checkLiveVersion({ current: 'v0.6.1', fetchFn: async () => { throw new Error('offline'); } }), '');
});

test('hardRefresh fetches every file with cache: reload before reloading, and stays put if offline', async () => {
  const calls = [];
  let reloaded = 0;
  await hardRefresh({
    here: 'https://birch-family.github.io/birch-family-project/game-checks/#daily',
    files: ['./index.html', '../shared/version.js'],
    fetchFn: async (url, opt) => {
      calls.push([url, opt.cache]);
      return { ok: true, status: 200 };
    },
    reload: () => { reloaded += 1; },
  });
  assert.deepEqual(calls, [
    ['https://birch-family.github.io/birch-family-project/game-checks/', 'reload'],
    ['./index.html', 'reload'],
    ['../shared/version.js', 'reload'],
  ]);
  assert.equal(reloaded, 1);

  reloaded = 0;
  await assert.rejects(
    hardRefresh({
      here: 'https://birch-family.github.io/birch-family-project/game-checks/',
      files: ['./index.html'],
      fetchFn: async () => ({ ok: false, status: 503 }),
      reload: () => { reloaded += 1; },
    }),
    /503/,
  );
  assert.equal(reloaded, 0, 'does not reload into an error page when unreachable');
});

test('every file in APP_FILES exists on disk and game-checks/index.html cache-busts shared/version.js', () => {
  for (const rel of APP_FILES) {
    assert.ok(existsSync(join(app, rel)), `APP_FILES entry exists: ${rel}`);
  }
  const html = readFileSync(join(app, 'index.html'), 'utf8');
  assert.ok(html.includes('id="refreshBtn"'), 'index.html has the Refresh button');
  assert.ok(html.includes('id="pullIndicator"'), 'index.html has the pull-to-refresh indicator');
  assert.ok(
    html.includes(`"../shared/version.js": "../shared/version.js?v=${REPO_VERSION_BARE}"`),
    `importmap cache-busts shared/version.js to ${REPO_VERSION}`,
  );
});
