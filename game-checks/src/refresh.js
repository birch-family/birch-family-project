// Hard-refresh & live Hub version check for Game checks.
// In Steam Deck Gaming Mode (--kiosk) and iPhone Home Screen mode, there is no browser reload bar
// or Ctrl+Shift+R, and GitHub Pages caches HTML/JS for 10 minutes (max-age=600). Fetching the page
// and its modules with { cache: 'reload' } before reloading gives a true one-tap hard refresh.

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
 * Re-download the page and its scripts/styles past the browser cache, then reload.
 * Keeps the current page intact (throws) if the network is unreachable.
 */
export async function hardRefresh({
  here,
  files = APP_FILES,
  fetchFn = fetch,
  reload = () => location.reload(),
} = {}) {
  const pageUrl = String(here || '').split('#')[0];
  const targets = pageUrl ? [pageUrl, ...files] : [...files];
  const results = await Promise.all(targets.map((u) => fetchFn(u, { cache: 'reload' })));
  if (!results[0] || !results[0].ok) {
    throw new Error(`page returned ${results[0] ? results[0].status : 'no response'}`);
  }
  reload();
}
