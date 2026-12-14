import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UPDATE_LINK, LINK_SYNC_VERSION, compareVersions, deckNeedsUpdate, isDeckBrowser, deckSyncVersion, updateRoute } from '../src/deck.js';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');

// User agents as the browsers report them.
const UA = {
  deckFirefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  deckWayland: 'Mozilla/5.0 (Wayland; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  fireTablet: 'Mozilla/5.0 (Linux; Android 11; KFTRWI) AppleWebKit/537.36 (KHTML, like Gecko) Silk/131.3.1 like Chrome/131.0.0.0 Safari/537.36',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  chromebook: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

test('versions compare part by part, not as text', () => {
  assert.equal(compareVersions('1.4.0', '1.3.0'), 1);
  assert.equal(compareVersions('1.10.0', '1.9.2'), 1, '10 is more than 9');
  assert.equal(compareVersions('1.4', '1.4.0'), 0, 'missing parts count as 0');
  assert.equal(compareVersions('v1.4.0', '1.4.0'), 0);
  assert.equal(compareVersions('1.3.9', '1.4.0'), -1);
});

test('the banner shows only when the published addon is newer than the Deck reports', () => {
  assert.equal(deckNeedsUpdate({ latest: '1.4.0', onDeck: '1.3.0' }), true);
  assert.equal(deckNeedsUpdate({ latest: '1.4.0', onDeck: '1.4.0' }), false, 'up to date');
  assert.equal(deckNeedsUpdate({ latest: '1.4.0', onDeck: '1.5.0' }), false, 'the Deck is ahead (a test build)');
  assert.equal(deckNeedsUpdate({ latest: null, onDeck: '1.3.0' }), false, 'published version not loaded yet');
  assert.equal(deckNeedsUpdate({ latest: '1.4.0', onDeck: '' }), false, "the Deck hasn't reported yet");
  assert.equal(deckNeedsUpdate(), false);
});

test("the Deck's Firefox is told apart from phones, tablets and other computers", () => {
  assert.equal(isDeckBrowser(UA.deckFirefox), true);
  assert.equal(isDeckBrowser(UA.deckWayland), true);
  for (const k of ['iphone', 'android', 'fireTablet', 'mac', 'windows', 'chromebook']) assert.equal(isDeckBrowser(UA[k]), false, k);
  assert.equal(isDeckBrowser(''), false);
  assert.equal(isDeckBrowser(undefined), false);
});

test("the Deck's sync version is the newer of its upload and its last answer", () => {
  assert.equal(deckSyncVersion({ dv: '2' }, { v: '3' }), 3, 'updated since WoW last saved');
  assert.equal(deckSyncVersion({ dv: '3' }, null), 3);
  assert.equal(deckSyncVersion(null, null), 0);
  assert.equal(deckSyncVersion({ dv: '' }, { v: 'x' }), 0);
});

test('a press on the Deck opens the link once its sync script handles it; anywhere else it asks remotely', () => {
  assert.equal(UPDATE_LINK, 'warlocksixty://update');
  assert.equal(updateRoute({ ua: UA.deckFirefox, syncVersion: LINK_SYNC_VERSION }), 'link');
  assert.equal(updateRoute({ ua: UA.deckFirefox, syncVersion: 2 }), 'remote', 'older Deck script: no link handler yet');
  assert.equal(updateRoute({ ua: UA.deckFirefox, syncVersion: 0 }), 'remote');
  assert.equal(updateRoute({ ua: UA.iphone, syncVersion: 3 }), 'remote');
  assert.equal(updateRoute({ ua: UA.android, syncVersion: 3 }), 'remote');
  assert.equal(updateRoute(), 'remote');
});

test("the link and the version it needs match the Deck's sync script", () => {
  const sync = readFileSync(join(app, 'addon/sync.sh'), 'utf8');
  assert.match(sync, new RegExp(`^LINK="${UPDATE_LINK}"$`, 'm'));
  assert.equal(Number(/^SYNC_VERSION="(\d+)"$/m.exec(sync)[1]) >= LINK_SYNC_VERSION, true);
});

test('the page has one update banner at the top, with a real button, wired to the same action', () => {
  const html = readFileSync(join(app, 'index.html'), 'utf8');
  const board = html.indexOf('id="board"');
  const banner = html.indexOf('id="deckBanner"');
  assert.ok(banner > board && banner < html.indexOf('class="stats"'), 'first thing on the board');
  assert.match(html, /<button type="button" id="deckBannerBtn"/);
  assert.match(html, /"\.\/src\/deck\.js": "\.\/src\/deck\.js\?v=/, 'deck.js is cache-busted like the other modules');
  const js = readFileSync(join(app, 'src/app.js'), 'utf8');
  assert.match(js, /\$\('updateNow'\)\.addEventListener\('click', askDeckUpdate\)/);
  assert.match(js, /\$\('deckBannerBtn'\)\.addEventListener\('click', askDeckUpdate\)/);
});
