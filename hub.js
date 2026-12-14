import { createGamepadMenuNav } from './shared/gamepad-nav.js';
import { createPullTracker } from './shared/pull-refresh-core.js';
import { applyVersionPills } from './shared/version.js';

applyVersionPills();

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
  try {
    const here = location.href.split('#')[0];
    const res = await Promise.all([here, ...HUB_FILES].map((u) => fetch(u, { cache: 'reload' })));
    if (!res[0].ok) throw new Error(`hub returned ${res[0].status}`);
    location.reload();
  } catch {
    // offline: keep the page we have rather than reloading into an error screen
    showIndicator('refreshing', 'No connection. Try again in a moment');
    setTimeout(() => {
      showIndicator('idle', 'Pull to refresh');
      refreshBtn.disabled = false;
      refreshBtn.textContent = '↻ Refresh';
      refreshing = false;
    }, 2500);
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
