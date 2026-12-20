import { createGamepadMenuNav } from './shared/gamepad-nav.js';
import { navigateSafely, registerPageCleanup } from './shared/page-nav.js';
import { createPullTracker } from './shared/pull-refresh-core.js';
import { applyVersionPills } from './shared/version.js';
import { FIREBASE, isCloud } from './crawl/src/cloud-config.js';
import {
  checkLiveBeacon,
  redeemRoomCode,
  normalizeRoomCode,
  isValidRoomCode,
  formatMinutesLeft,
  joinUrlForRole,
} from './crawl/src/roomcode.js';

applyVersionPills();

// Clean any temporary cache-buster param left by a one-tap hard refresh.
try {
  const u = new URL(location.href);
  if (u.searchParams.has('_r')) {
    u.searchParams.delete('_r');
    const qs = u.searchParams.toString();
    history.replaceState(null, '', `${u.origin}${u.pathname}${qs ? `?${qs}` : ''}${u.hash}`);
  }
} catch { /* ignore */ }

const padBadge = document.getElementById('hubPadBadge');

const nav = createGamepadMenuNav({
  getItems: () => Array.from(document.querySelectorAll('main .card-link:not([hidden]):not(:disabled), #refreshBtn')),
  getInitialItem: (items) => items.find((el) => el.classList.contains('card-link')) || items[0] || null,
  wrapRow: true,
  wrapColumn: true,
  onConnectionChange: (info) => {
    if (!padBadge) return;
    if (info) {
      const btnHint = info.isDualSense ? '✕' : 'A';
      padBadge.textContent = `🎮 ${info.isDualSense ? 'PS5' : 'Controller'} · Move & ${btnHint} Open`;
      padBadge.classList.remove('hidden');
    } else {
      padBadge.classList.add('hidden');
    }
  },
});

registerPageCleanup(() => nav.destroy());

// ---------------------------------------------------------------- refresh (Home Screen app)
// Opened from the Home Screen, the hub has no reload button and iOS may keep showing an old copy.
// Refresh re-downloads the hub's files past the browser cache, then reloads.
const isApp =
  matchMedia('(display-mode: standalone)').matches ||
  matchMedia('(display-mode: fullscreen)').matches ||
  navigator.standalone === true;
document.documentElement.classList.toggle('is-app', isApp);

const refreshBtn = document.getElementById('refreshBtn');
const indicator = document.getElementById('pullIndicator');
const pullText = document.getElementById('pullText');
const HUB_FILES = ['./index.html', './hub.js', './style.css', './shared/gamepad-nav.js', './shared/gamepad-nav-core.js', './shared/pull-refresh-core.js', './shared/version.js'];
let refreshing = false;

function showIndicator(state, text, distance = 0) {
  indicator.classList.toggle('pulling', state === 'pulling' || state === 'armed');
  indicator.classList.toggle('armed', state === 'armed');
  indicator.classList.toggle('refreshing', state === 'refreshing');
  indicator.style.transform = state === 'pulling' || state === 'armed' ? `translate(-50%, ${distance - 40}px)` : '';
  if (text) pullText.textContent = text;
}

async function refreshHub() {
  if (refreshing) return;
  refreshing = true;
  refreshBtn.disabled = true;
  refreshBtn.textContent = '↻ Refreshing…';
  showIndicator('refreshing', 'Getting the latest…');
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ac ? setTimeout(() => ac.abort(), 6000) : null;
  try {
    const here = location.href.split('#')[0];
    const opt = ac ? { cache: 'reload', signal: ac.signal } : { cache: 'reload' };
    const res = await fetch(here, opt);
    if (!res.ok) throw new Error(`hub returned ${res.status}`);
    const next = new URL(here);
    next.searchParams.set('_r', String(Date.now()));
    navigateSafely(next.toString(), { replace: true });
  } catch {
    // offline: keep the page we have rather than reloading into an error screen
    showIndicator('refreshing', 'No connection. Try again in a moment');
    setTimeout(() => {
      showIndicator('idle', 'Pull to refresh');
      refreshBtn.disabled = false;
      refreshBtn.textContent = '↻ Refresh';
      refreshing = false;
    }, 2500);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

if (refreshBtn) refreshBtn.addEventListener('click', refreshHub);

if (isApp && indicator) {
  const pull = createPullTracker({ trigger: 70, max: 110 });
  window.addEventListener('touchstart', (e) => {
    if (refreshing || e.touches.length !== 1) { pull.cancel(); return; }
    pull.start(e.touches[0].clientY, window.scrollY <= 0);
  }, { passive: true });
  window.addEventListener('touchmove', (e) => {
    if (e.touches.length !== 1) { pull.cancel(); showIndicator('idle'); return; }
    const r = pull.move(e.touches[0].clientY);
    if (!r.pulling) { if (!refreshing) showIndicator('idle'); return; }
    e.preventDefault(); // hold the page still while the indicator follows the finger
    showIndicator(r.armed ? 'armed' : 'pulling', r.armed ? 'Release to refresh' : 'Pull to refresh', r.distance);
  }, { passive: false });
  const end = () => {
    if (pull.end()) refreshHub();
    else if (!refreshing) showIndicator('idle', 'Pull to refresh');
  };
  window.addEventListener('touchend', end);
  window.addEventListener('touchcancel', () => { pull.cancel(); if (!refreshing) showIndicator('idle', 'Pull to refresh'); });
}

// ---------------------------------------------------------------- Crawl Night live game card + 4-char join modal
const crawlLiveCard = document.getElementById('crawlLiveCard');
const crawlLiveTag = document.getElementById('crawlLiveTag');
const crawlLiveHeading = document.getElementById('crawlLiveHeading');
const crawlLiveDesc = document.getElementById('crawlLiveDesc');
const crawlBannerKicker = document.getElementById('crawlBannerKicker');
const crawlBannerSub = document.getElementById('crawlBannerSub');
const crawlJoinModal = document.getElementById('crawlJoinModal');
const crawlJoinClose = document.getElementById('crawlJoinClose');
const crawlCodeForm = document.getElementById('crawlCodeForm');
const crawlCodeInput = document.getElementById('crawlCodeInput');
const crawlCodeSubmit = document.getElementById('crawlCodeSubmit');
const crawlCodeError = document.getElementById('crawlCodeError');
const crawlJoinStepCode = document.getElementById('crawlJoinStepCode');
const crawlJoinStepRole = document.getElementById('crawlJoinStepRole');
const crawlJoinFound = document.getElementById('crawlJoinFound');
const crawlJoinTv = document.getElementById('crawlJoinTv');
const crawlJoinPlayer = document.getElementById('crawlJoinPlayer');
const crawlJoinSheet = document.getElementById('crawlJoinSheet');
const crawlJoinPhone = document.getElementById('crawlJoinPhone');
const crawlJoinBack = document.getElementById('crawlJoinBack');

const hubParams = new URLSearchParams(location.search);
const crawlDemoLive = hubParams.get('crawlLive') === 'demo';

function setCrawlLiveUI({ live, expires = 0 }) {
  if (!crawlLiveCard) return;
  const isLive = !!live;
  crawlLiveCard.disabled = !isLive;
  crawlLiveCard.setAttribute('aria-disabled', String(!isLive));
  crawlLiveCard.classList.toggle('card-crawl-offline', !isLive);
  if (crawlLiveTag) {
    crawlLiveTag.classList.toggle('tag-live', isLive);
    crawlLiveTag.classList.toggle('tag-offline', !isLive);
    const left = isLive && expires ? formatMinutesLeft(expires) : '';
    crawlLiveTag.textContent = isLive ? (left ? `● LIVE · ${left}` : '● LIVE NOW') : 'Offline';
  }
  if (crawlBannerKicker) crawlBannerKicker.textContent = isLive ? 'DUNGEON CRAWL · LIVE SESSION' : 'DUNGEON CRAWL · TABLETOP RPG';
  if (crawlBannerSub) crawlBannerSub.textContent = isLive ? 'Enter 4-character room code to join' : 'Waiting for GM to open a session';
  if (crawlLiveHeading) crawlLiveHeading.textContent = isLive ? 'Crawl Night — Game Open!' : 'Crawl Night';
  if (crawlLiveDesc) {
    crawlLiveDesc.innerHTML = isLive
      ? 'A dungeon crawl is live right now. Tap here, enter the 4-character code from the GM screen, and join as <strong>TV</strong> or <strong>Player</strong>.'
      : 'No game session is open right now. When the Game Master starts a game night, this card lights up so you can enter the 4-character code and join as <strong>TV</strong> or <strong>Player</strong>.';
  }
}

async function pollCrawlLive() {
  if (crawlDemoLive) {
    setCrawlLiveUI({ live: true, expires: Date.now() + 54 * 60000 });
    return;
  }
  // Only query Firebase on GitHub Pages or when ?cloud is explicitly set (keeps local smoke tests offline-clean)
  if (!isCloud()) return;
  const st = await checkLiveBeacon(FIREBASE.databaseURL);
  setCrawlLiveUI(st);
}

function showCodeStep() {
  if (crawlJoinStepCode) crawlJoinStepCode.hidden = false;
  if (crawlJoinStepRole) crawlJoinStepRole.hidden = true;
  if (crawlCodeError) { crawlCodeError.hidden = true; crawlCodeError.textContent = ''; }
  if (crawlCodeInput) { crawlCodeInput.value = ''; setTimeout(() => crawlCodeInput.focus(), 30); }
}

function showRoleStep(code, secret) {
  if (crawlJoinStepCode) crawlJoinStepCode.hidden = true;
  if (crawlJoinStepRole) crawlJoinStepRole.hidden = false;
  if (crawlJoinFound) crawlJoinFound.textContent = `✓ Room ${code} unlocked! Choose how this screen is joining:`;
  if (crawlJoinTv) crawlJoinTv.href = joinUrlForRole('tv', secret);
  if (crawlJoinPlayer) crawlJoinPlayer.href = joinUrlForRole('player', secret);
  if (crawlJoinSheet) crawlJoinSheet.href = joinUrlForRole('sheet', secret);
  if (crawlJoinPhone) crawlJoinPhone.href = joinUrlForRole('phone', secret);
}

function openCrawlModal() {
  if (!crawlJoinModal || crawlLiveCard?.disabled) return;
  crawlJoinModal.hidden = false;
  showCodeStep();
}

function closeCrawlModal() {
  if (!crawlJoinModal) return;
  crawlJoinModal.hidden = true;
  crawlLiveCard?.focus();
}

if (crawlLiveCard) crawlLiveCard.addEventListener('click', openCrawlModal);
if (crawlJoinClose) crawlJoinClose.addEventListener('click', closeCrawlModal);
if (crawlJoinBack) crawlJoinBack.addEventListener('click', showCodeStep);
if (crawlJoinModal) {
  crawlJoinModal.addEventListener('click', (e) => { if (e.target === crawlJoinModal) closeCrawlModal(); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !crawlJoinModal.hidden) closeCrawlModal(); });
}

if (crawlCodeInput) {
  crawlCodeInput.addEventListener('input', () => {
    const clean = normalizeRoomCode(crawlCodeInput.value);
    if (crawlCodeInput.value !== clean) crawlCodeInput.value = clean;
    if (crawlCodeError) crawlCodeError.hidden = true;
  });
}

if (crawlCodeForm) {
  crawlCodeForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = normalizeRoomCode(crawlCodeInput?.value || '');
    if (crawlCodeInput) crawlCodeInput.value = code;
    if (!isValidRoomCode(code)) {
      if (crawlCodeError) {
        crawlCodeError.textContent = 'Enter a 4-character code (A–Z and 2–9, no O/0 or I/1/L).';
        crawlCodeError.hidden = false;
      }
      return;
    }
    if (crawlCodeSubmit) { crawlCodeSubmit.disabled = true; crawlCodeSubmit.textContent = 'Checking…'; }
    try {
      const res = crawlDemoLive
        ? (code === 'K7MP' ? { ok: true, code, secret: 'demo-secret-token' } : { ok: false, error: `No open game found for code ${code}. (Demo code: K7MP)` })
        : await redeemRoomCode(code, FIREBASE.databaseURL);
      if (res.ok) {
        showRoleStep(res.code || code, res.secret);
      } else if (crawlCodeError) {
        crawlCodeError.textContent = res.error || 'That code didn’t match an open game.';
        crawlCodeError.hidden = false;
      }
    } finally {
      if (crawlCodeSubmit) { crawlCodeSubmit.disabled = false; crawlCodeSubmit.textContent = 'Unlock Game'; }
    }
  });
}

pollCrawlLive();
if (isCloud()) {
  const pollId = setInterval(() => { if (!document.hidden) pollCrawlLive(); }, 60_000);
  registerPageCleanup(() => clearInterval(pollId));
}
