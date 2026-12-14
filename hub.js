import { createGamepadMenuNav } from './shared/gamepad-nav.js';
import { createPullTracker } from './shared/pull-refresh-core.js';
import { applyVersionPills } from './shared/version.js';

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
  getItems: () => Array.from(document.querySelectorAll('main .card-link, #refreshBtn')),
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

document.querySelectorAll('main .card-link').forEach((link) => {
  link.addEventListener('click', () => nav.destroy());
});
window.addEventListener('pagehide', () => nav.destroy());
window.addEventListener('beforeunload', () => nav.destroy());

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
    nav.destroy();
    const next = new URL(here);
    next.searchParams.set('_r', String(Date.now()));
    setTimeout(() => location.replace(next.toString()), 60);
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
