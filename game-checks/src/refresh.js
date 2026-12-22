// Hard-refresh & live Hub version check for Game checks.
// In Steam Deck Gaming Mode (--kiosk) and iPhone Home Screen mode, there is no browser reload bar
// or Ctrl+Shift+R, and GitHub Pages caches HTML/JS for 10 minutes (max-age=600). Fetching the page
// and its modules with { cache: 'reload' } before reloading gives a true one-tap hard refresh.
//
// Leaving a page is when Firefox freezes in the Steam Deck's Gaming Mode (cause not known yet: it happens on
// links, Back and reload alike). So Refresh leaves the page only when a newer version is live; otherwise it
// gets the latest data and stays (refreshInPlace).

export const APP_FILES = [
  './index.html',
  './style.css',
  './src/app.js',
  './src/config.js',
  './src/demo.js',
  './src/items.js',
  './src/model.js',
  './src/refresh.js',
  './src/shortcut.js',
  './src/sync.js',
  '../shared/version.js',
  '../shared/gamepad-nav.js',
  '../shared/gamepad-nav-core.js',
  '../shared/pull-refresh-core.js',
];

/** Extract REPO_VERSION (e.g. "v0.6.1") from shared/version.js source text, or "" if absent. */
export function parseRepoVersion(src) {
  const m = /export\s+const\s+REPO_VERSION\s*=\s*['"](v\d+\.\d+\.\d+)['"]/.exec(String(src || ''));
  return m ? m[1] : '';
}

/** Compare two "vX.Y.Z" strings numerically: > 0 when a > b, < 0 when a < b, 0 when equal/invalid. */
export function compareVersions(a, b) {
  const pa = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(a || '').trim());
  const pb = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(b || '').trim());
  if (!pa || !pb) return 0;
  for (let i = 1; i <= 3; i += 1) {
    const diff = Number(pa[i]) - Number(pb[i]);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** Check whether a strictly newer Hub version is live on GitHub Pages. Returns the newer version or "". */
export async function checkLiveVersion({ current, url = '../shared/version.js', fetchFn = fetch } = {}) {
  try {
    const res = await fetchFn(url, { cache: 'no-store' });
    if (!res || !res.ok) return '';
    const live = parseRepoVersion(await res.text());
    return live && compareVersions(live, current) > 0 ? live : '';
  } catch {
    return '';
  }
}

/**
 * What the Refresh button does when it can: checks which version is live and, if this page already is that
 * version, loads the latest data without leaving the page.
 * Resolves to 'update' (a newer version is live: the caller has to reload) or 'current' (data is fresh).
 * Throws when the hub or the database can't be reached in time.
 */
export async function refreshInPlace({
  current, loadData = null, url = '../shared/version.js', fetchFn = fetch, timeoutMs = 6000,
} = {}) {
  let timer = null;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timed out')), timeoutMs); });
  const work = async () => {
    const res = await fetchFn(url, { cache: 'no-store' });
    if (!res || !res.ok) throw new Error(`version check returned ${res ? res.status : 'no response'}`);
    const live = parseRepoVersion(await res.text());
    if (live && compareVersions(live, current) > 0) return 'update';
    if (typeof loadData === 'function') await loadData();
    return 'current';
  };
  try {
    return await Promise.race([work(), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Add or update a `_r=<stamp>` cache-busting query param and drop any hash. */
export function cacheBustUrl(here, stamp = Date.now()) {
  const u = new URL(String(here || ''));
  u.hash = '';
  u.searchParams.set('_r', String(stamp));
  return u.toString();
}

/** Remove the temporary `_r` refresh param from a URL, or return '' if not present. */
export function stripRefreshParam(here) {
  try {
    const u = new URL(String(here || ''));
    if (!u.searchParams.has('_r')) return '';
    u.searchParams.delete('_r');
    const qs = u.searchParams.toString().replace(/=(?=&|$)/g, '');
    return `${u.origin}${u.pathname}${qs ? `?${qs}` : ''}${u.hash}`;
  } catch {
    return '';
  }
}

/**
 * Re-download the page past the browser cache, run `beforeReload` (to close EventSource /
 * stop gamepad polling so SteamOS Flatpak Firefox never freezes on unload), then navigate.
 * Keeps the current page intact (throws) if the network is unreachable or times out.
 */
export async function hardRefresh({
  here,
  files = APP_FILES,
  fetchFn = fetch,
  beforeReload = null,
  reloadDelayMs = 0,
  timeoutMs = 6000,
  reload = () => location.reload(),
} = {}) {
  const pageUrl = String(here || '').split('#')[0];
  const targets = pageUrl ? [pageUrl, ...files] : [...files];
  const ac = typeof AbortController === 'function' && timeoutMs > 0 ? new AbortController() : null;
  const timer = ac ? setTimeout(() => ac.abort(), timeoutMs) : null;
  const opt = ac ? { cache: 'reload', signal: ac.signal } : { cache: 'reload' };
  let results;
  try {
    results = await Promise.allSettled(targets.map((u) => fetchFn(u, opt)));
  } finally {
    if (timer) clearTimeout(timer);
  }
  const first = results[0];
  if (!first || first.status !== 'fulfilled' || !first.value || !first.value.ok) {
    const status = first && first.status === 'fulfilled' && first.value ? first.value.status : 'no response';
    throw new Error(`page returned ${status}`);
  }
  if (typeof beforeReload === 'function') beforeReload();
  if (reloadDelayMs > 0) await new Promise((r) => setTimeout(r, reloadDelayMs));
  reload();
}
