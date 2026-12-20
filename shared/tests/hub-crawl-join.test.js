import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

test('Birch Family Hub shows Crawl Night card grayed/disabled until live, with 4-char join modal for TV and Player', () => {
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  assert.match(html, /id="crawlLiveCard"[^>]*disabled/, 'Hub Crawl Night card starts disabled/unclickable until a game night is live');
  assert.match(html, /class="[^"]*card-crawl-offline[^"]*"[^>]*id="crawlLiveCard"/, 'Hub Crawl Night card starts with offline gray styling');
  assert.match(html, /id="crawlJoinModal"[^>]*hidden/, 'Join modal stays hidden until opened');
  assert.match(html, /id="crawlCodeInput"[^>]*maxlength="4"/, 'Room code input accepts 4 characters');
  assert.match(html, /id="crawlJoinTv"/, 'Join modal offers TV choice');
  assert.match(html, /id="crawlJoinPlayer"/, 'Join modal offers Player choice');

  const hubJs = readFileSync(join(root, 'hub.js'), 'utf8');
  assert.match(hubJs, /checkLiveBeacon/, 'hub.js checks the live Crawl Night beacon');
  assert.match(hubJs, /redeemRoomCode/, 'hub.js redeems 4-character room codes');
  assert.match(hubJs, /if\s*\(!isCloud\(\)\)\s*return;/, 'hub.js skips remote Firebase polling on localhost smoke loads');
});
