#!/usr/bin/env node
// End-to-end Playwright UX flow verifier for Foam Blitz (index -> TV -> Open Phone Tab -> Join -> Ready -> Launch).
// Verifies version sync (?v= cache-busting on every CSS/JS/ES-module request), zero console errors,
// auto-filled room code + color swatches, lobby ready sync, and live TV + Phone gameplay handoff.
//
// Usage: node nerf-gun-fight/tools/verify-party-flow.mjs [--screenshots <dir>]

import http from 'node:http';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { APP_VERSION } from '../js/net-config.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const bareVer = APP_VERSION.replace(/^v/i, '');
const ssIdx = process.argv.indexOf('--screenshots');
const shotDir = ssIdx >= 0 ? process.argv[ssIdx + 1] : '';
if (shotDir) mkdirSync(shotDir, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wav': 'audio/wav',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      let fp = join(root, urlPath === '/' ? 'index.html' : urlPath);
      if (existsSync(fp) && statSync(fp).isDirectory()) fp = join(fp, 'index.html');
      if (existsSync(fp) && statSync(fp).isFile()) {
        res.writeHead(200, { 'Content-Type': MIME[extname(fp)] || 'application/octet-stream' });
        res.end(readFileSync(fp));
      } else {
        res.writeHead(404);
        res.end('Not Found');
      }
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function attachAuditors(page, label) {
  const errors = [];
  const unversioned = [];
  page.on('pageerror', (e) => errors.push(`${label} pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${label} console.error: ${m.text()}`);
  });
  page.on('request', (req) => {
    const u = new URL(req.url());
    if (
      u.pathname.startsWith('/nerf-gun-fight/') &&
      (u.pathname.endsWith('.js') || u.pathname.endsWith('.css'))
    ) {
      if (u.searchParams.get('v') !== bareVer) {
        unversioned.push(`${label}: ${u.pathname}${u.search}`);
      }
    }
  });
  return { errors, unversioned };
}

async function main() {
  const server = await startServer();
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}/nerf-gun-fight`;
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });

  try {
    // 1. Verify Solo / Menu page (index.html)
    const idxPage = await context.newPage();
    const idxAudit = attachAuditors(idxPage, 'index');
    await idxPage.goto(`${base}/index.html?v=${bareVer}`, { waitUntil: 'load' });
    const idxVer = (await idxPage.textContent('.version-pill')).trim();
    assert.equal(idxVer, APP_VERSION, 'index.html version pill mismatch');
    const hostHref = await idxPage.getAttribute('#hostPartyBtn', 'href');
    assert.equal(hostHref, `tv.html?v=${bareVer}`, 'HOST TV PARTY link must carry version query');
    assert.deepEqual(idxAudit.errors, [], `index.html errors: ${idxAudit.errors.join('; ')}`);
    assert.deepEqual(idxAudit.unversioned, [], `index.html unversioned assets: ${idxAudit.unversioned.join(', ')}`);
    if (shotDir) await idxPage.screenshot({ path: join(shotDir, 'e2e-1-index.png') });
    await idxPage.close();

    // 2. Open TV Host page (tv.html in demo mode)
    const tvPage = await context.newPage();
    const tvAudit = attachAuditors(tvPage, 'tv');
    await tvPage.goto(`${base}/tv.html?demo=1&v=${bareVer}`, { waitUntil: 'load' });
    await tvPage.waitForFunction(() => /^[A-Z0-9]{4}$/.test((document.getElementById('lobbyRoomCode')?.textContent || '').trim()));
    const roomCode = (await tvPage.textContent('#lobbyRoomCode')).trim();
    const tvVer = (await tvPage.textContent('#tvVersionPill')).trim();
    assert.equal(tvVer, APP_VERSION, 'tv.html version pill mismatch');
    assert.ok((await tvPage.locator('#qrMount svg').count()) === 1, 'QR SVG missing on TV lobby');
    const phoneBtnHref = await tvPage.getAttribute('#openTestPhoneBtn', 'href');
    assert.ok(phoneBtnHref.includes(`room=${roomCode}`), 'Open Phone Tab link missing room code');
    assert.ok(phoneBtnHref.includes(`v=${bareVer}`), 'Open Phone Tab link missing version cache-buster');

    // 3. Click "Open Phone Tab" from TV lobby -> verify real popup opens cleanly
    const [phonePage] = await Promise.all([
      context.waitForEvent('page'),
      tvPage.click('#openTestPhoneBtn'),
    ]);
    await phonePage.setViewportSize({ width: 420, height: 840 });
    const phoneAudit = attachAuditors(phonePage, 'phone');
    await phonePage.waitForLoadState('load');
    await phonePage.waitForSelector('#colorSwatches button');

    const phoneVer = (await phonePage.textContent('#phoneVersionPill')).trim();
    assert.equal(phoneVer, APP_VERSION, 'play.html version pill must match TV version');
    const autoRoom = await phonePage.inputValue('#roomInput');
    assert.equal(autoRoom, roomCode, 'play.html must auto-fill room code from URL');
    const swatchCount = await phonePage.locator('#colorSwatches button').count();
    assert.equal(swatchCount, 8, 'play.html must render 8 fighter color swatches');
    assert.ok((await phonePage.locator('.player-role-badge').count()) === 1, 'play.html must show Player Controller badge');
    if (shotDir) await phonePage.screenshot({ path: join(shotDir, 'e2e-2-phone-join.png') });

    // 4. Phone joins lobby -> TV roster sees player
    await phonePage.fill('#nameInput', 'TestBlazer');
    await phonePage.locator('#colorSwatches button').nth(2).click();
    await phonePage.click('#joinBtn');
    await phonePage.waitForSelector('#waitScreen:not(.hidden)');
    await tvPage.waitForFunction(() => (document.getElementById('rosterList')?.textContent || '').includes('TestBlazer'));

    // 5. Phone taps Ready -> TV roster shows .roster-item.ready with ✓
    await phonePage.click('#readyBtn');
    await tvPage.waitForFunction(() => {
      const readyRow = document.querySelector('#rosterList .roster-item.ready');
      return Boolean(readyRow && readyRow.textContent.includes('TestBlazer') && readyRow.textContent.includes('✓'));
    });
    if (shotDir) await tvPage.screenshot({ path: join(shotDir, 'e2e-3-tv-lobby-ready.png') });

    // 6. TV selects Zone Control & launches match -> BOTH TV and Phone enter live gameplay
    await tvPage.click('#tvModeOptions [data-mode=zones]');
    await tvPage.click('#tvStartBtn');
    await tvPage.waitForSelector('#tvHud:not(.hidden)');
    await phonePage.waitForSelector('#hud:not(.hidden)');
    await tvPage.waitForTimeout(1800);

    const tvGfx = (await tvPage.textContent('#tvGfxBtn')).trim();
    const phoneHp = (await phonePage.textContent('#hpText')).trim();
    assert.match(tvGfx, /FPS/, 'TV FPS/Graphics pill should be active');
    assert.match(phoneHp, /\d+\s*\/\s*\d+/, 'Phone HUD should display live stamina/HP');

    if (shotDir) {
      await tvPage.screenshot({ path: join(shotDir, 'e2e-4-tv-live.png') });
      await phonePage.screenshot({ path: join(shotDir, 'e2e-5-phone-live.png') });
    }

    assert.deepEqual(tvAudit.errors, [], `TV errors: ${tvAudit.errors.join('; ')}`);
    assert.deepEqual(tvAudit.unversioned, [], `TV unversioned assets: ${tvAudit.unversioned.join(', ')}`);
    assert.deepEqual(phoneAudit.errors, [], `Phone errors: ${phoneAudit.errors.join('; ')}`);
    assert.deepEqual(phoneAudit.unversioned, [], `Phone unversioned assets: ${phoneAudit.unversioned.join(', ')}`);

    console.log(`✓ E2E Party Flow PASSED (${APP_VERSION}, room=${roomCode}, swatches=${swatchCount}, tvGfx="${tvGfx}", phoneHp="${phoneHp}")`);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((err) => {
  console.error('✗ E2E Party Flow FAILED:', err);
  process.exit(1);
});
