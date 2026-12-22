import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPO_VERSION, REPO_VERSION_BARE } from '../../shared/version.js';
import { APP_FILES, parseRepoVersion, compareVersions, checkLiveVersion, hardRefresh, refreshInPlace, cacheBustUrl, stripRefreshParam } from '../src/refresh.js';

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

test('refreshInPlace gets fresh data without leaving the page, and asks for a reload only for a newer version', async () => {
  const serve = (v) => async (url, opt) => {
    assert.equal(opt.cache, 'no-store');
    return { ok: true, status: 200, text: async () => `export const REPO_VERSION = '${v}';` };
  };
  let loads = 0;
  const loadData = async () => { loads += 1; };
  assert.equal(await refreshInPlace({ current: 'v0.6.1', fetchFn: serve('v0.6.1'), loadData }), 'current');
  assert.equal(await refreshInPlace({ current: 'v0.6.2', fetchFn: serve('v0.6.1'), loadData }), 'current', 'an older cached copy is no update');
  assert.equal(loads, 2);
  assert.equal(await refreshInPlace({ current: 'v0.6.1', fetchFn: serve('v0.6.2'), loadData }), 'update');
  assert.equal(loads, 2, 'the reload brings the data');
  assert.equal(await refreshInPlace({ current: 'v0.6.1', fetchFn: serve('v0.6.1') }), 'current', 'fine before a passcode is entered');

  await assert.rejects(refreshInPlace({ current: 'v0.6.1', fetchFn: async () => ({ ok: false, status: 503 }), loadData }), /503/);
  await assert.rejects(refreshInPlace({ current: 'v0.6.1', fetchFn: serve('v0.6.1'), loadData: async () => { throw new Error('offline'); } }), /offline/);
  await assert.rejects(refreshInPlace({ current: 'v0.6.1', fetchFn: () => new Promise(() => {}), timeoutMs: 10 }), /timed out/);

  const appSrc = readFileSync(join(app, 'src', 'app.js'), 'utf8');
  const body = appSrc.slice(appSrc.indexOf('async function doHardRefresh'), appSrc.indexOf("refreshBtn.addEventListener('click', doHardRefresh)"));
  assert.ok(body.indexOf("how === 'current'") > 0 && body.indexOf("how === 'current'") < body.indexOf('hardRefresh({'), 'Refresh leaves the page only after refreshInPlace asked for it');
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

test('hardRefresh runs beforeReload before reload, stays put if offline, and handles cache-bust URLs', async () => {
  const order = [];
  await hardRefresh({
    here: 'https://birch-family.github.io/birch-family-project/game-checks/',
    files: [],
    fetchFn: async () => { order.push('fetch'); return { ok: true, status: 200 }; },
    beforeReload: () => { order.push('beforeReload'); },
    reloadDelayMs: 5,
    reload: () => { order.push('reload'); },
  });
  assert.deepEqual(order, ['fetch', 'beforeReload', 'reload']);

  let toreDown = 0;
  await assert.rejects(
    hardRefresh({
      here: 'https://birch-family.github.io/birch-family-project/game-checks/',
      files: [],
      fetchFn: async () => { throw new Error('offline'); },
      beforeReload: () => { toreDown += 1; },
      reload: () => { toreDown += 1; },
    }),
    /no response/,
  );
  assert.equal(toreDown, 0, 'does not tear down live watchers or reload when offline');

  const busted = cacheBustUrl('https://birch-family.github.io/birch-family-project/game-checks/?demo#daily', 12345);
  assert.equal(busted, 'https://birch-family.github.io/birch-family-project/game-checks/?demo=&_r=12345');
  assert.equal(stripRefreshParam(busted), 'https://birch-family.github.io/birch-family-project/game-checks/?demo');
  assert.equal(stripRefreshParam('https://birch-family.github.io/birch-family-project/game-checks/?_r=12345'), 'https://birch-family.github.io/birch-family-project/game-checks/');
  assert.equal(stripRefreshParam('https://birch-family.github.io/birch-family-project/game-checks/'), '');

  // Verify app.js tears down EventSource + gamepad-nav before every hard refresh and sign-out.
  const appSrc = readFileSync(join(app, 'src', 'app.js'), 'utf8');
  assert.match(appSrc, /beforeReload:\s*cleanupBeforeLeave/, 'doHardRefresh tears down EventSource + gamepad-nav before reloading');
  assert.match(appSrc, /location\.replace\(nextUrl\)/, 'doHardRefresh uses clean URL navigation instead of location.reload()');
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
