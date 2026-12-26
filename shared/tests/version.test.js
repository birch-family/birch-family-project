import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  REPO_VERSION,
  REPO_VERSION_BARE,
  formatVersion,
  bareVersion,
  isValidVersion,
  applyVersionPills,
} from '../version.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const APP_PAGES = [
  'index.html',
  'nerf-gun-fight/index.html',
  'nerf-gun-fight/tv.html',
  'nerf-gun-fight/play.html',
  'pinball/index.html',
  'open-roadster/index.html',
  'skeeball/index.html',
  'space-trio/index.html',
  'wizard-mutations/index.html',
  'crawl/index.html',
  'crawl/gm.html',
  'crawl/play.html',
  'crawl/tv.html',
  'crawl/world.html',
  'crawl/world-host.html',
  'game-checks/index.html',
];

test('master REPO_VERSION format helpers work cleanly', () => {
  assert.equal(isValidVersion(REPO_VERSION), true, `REPO_VERSION "${REPO_VERSION}" must match vX.Y.Z`);
  assert.equal(REPO_VERSION_BARE, REPO_VERSION.slice(1));
  assert.equal(formatVersion('0.4.0'), 'v0.4.0');
  assert.equal(formatVersion('V1.2.3'), 'v1.2.3');
  assert.equal(formatVersion(''), '');
  assert.equal(bareVersion('v0.4.0'), '0.4.0');
  assert.equal(isValidVersion('v0.4.0'), true);
  assert.equal(isValidVersion('0.4.0'), false);
  assert.equal(isValidVersion('v0.4'), false);
});

test('applyVersionPills hydrates every [data-repo-version] element and handles missing DOM safely', () => {
  assert.equal(applyVersionPills(null), 0);
  const el1 = { textContent: 'v0.0.0' };
  const el2 = { textContent: REPO_VERSION };
  const fakeDoc = {
    querySelectorAll(sel) {
      assert.equal(sel, '[data-repo-version]');
      return [el1, el2];
    },
  };
  const updated = applyVersionPills(fakeDoc);
  assert.equal(updated, 2);
  assert.equal(el1.textContent, REPO_VERSION);
  assert.equal(el2.textContent, REPO_VERSION);
});

test('hub and every app page show the single master REPO_VERSION pill', () => {
  for (const rel of APP_PAGES) {
    const html = readFileSync(join(root, rel), 'utf8');
    const matches = [...html.matchAll(/<[^>]*\bdata-repo-version\b[^>]*>([^<]*)<\/[^>]+>/g)];
    assert.ok(matches.length >= 1, `${rel} must contain a [data-repo-version] pill`);
    for (const m of matches) {
      assert.equal(
        m[1].trim(),
        REPO_VERSION,
        `${rel} version pill shows "${m[1].trim()}" instead of master ${REPO_VERSION}`,
      );
    }
  }
});

test('no app defines a disjointed second version string', () => {
  const netConfig = readFileSync(join(root, 'nerf-gun-fight', 'js', 'net-config.js'), 'utf8');
  assert.match(netConfig, /from\s+['"]\.\.\/\.\.\/shared\/version\.js['"]/, 'net-config.js must import master version from shared/version.js');
  assert.doesNotMatch(netConfig, /APP_VERSION\s*=\s*['"]v?\d+\.\d+/, 'net-config.js must not hardcode a separate APP_VERSION string');

  const constantsSrc = readFileSync(join(root, 'nerf-gun-fight', 'js', 'constants.js'), 'utf8');
  assert.doesNotMatch(constantsSrc, /NERF\.VERSION\s*=\s*['"]v?\d+\.\d+/, 'constants.js must not hardcode a separate NERF.VERSION string');

  const hubJs = readFileSync(join(root, 'hub.js'), 'utf8');
  assert.match(hubJs, /shared\/version\.js/, 'hub.js must import and refresh shared/version.js');
});
