// SteamOS / Steam Deck Gaming Mode shortcut builder.
// A browser URL link creates a KDE Type=Link .desktop file (URL=..., no Exec=), which opens in
// Desktop Mode but fails when added to Steam. A Type=Application .desktop file that launches
// SteamOS's Flatpak Firefox in --kiosk mode works both on the Desktop and fullscreen in Gaming Mode.

export const SITE_URL = 'https://birch-family.github.io/birch-family-project/game-checks/';
export const SHORTCUT_FILENAME = 'Game Checks.desktop';
export const SHORTCUT_NAME = 'Game Checks';
export const SHORTCUT_COMMENT = 'Level 60 Warlock checklist (fullscreen in Steam Gaming Mode)';

const cleanLine = (s) => String(s ?? '').replace(/[\r\n\x00-\x1f\x7f]+/g, ' ').trim();

/** Return a clean https:// URL for this checklist (no ?demo or #hash; falls back to SITE_URL on localhost/file). */
export function resolvePageUrl(href) {
  if (!href) return SITE_URL;
  try {
    const u = new URL(String(href));
    if (u.protocol !== 'https:') return SITE_URL;
    let path = u.pathname.replace(/\/index\.html$/, '/');
    if (!path.endsWith('/')) path += '/';
    const out = `${u.origin}${path}`;
    if (/[\s"'`\\<>]/.test(out)) return SITE_URL;
    return out;
  } catch {
    return SITE_URL;
  }
}

/**
 * Build a freedesktop.org Type=Application .desktop file for SteamOS.
 * - Uses /usr/bin/env -u LD_PRELOAD -u LD_LIBRARY_PATH so Steam's runtime variables don't clash
 *   with Flatpak Firefox when launched from Gaming Mode.
 * - Runs Firefox through X11, not Wayland. Gaming Mode's gamescope doesn't fully support Wayland apps
 *   (Mozilla bug 1867714), which is the best lead for Firefox freezing there when a page changes. Not
 *   proven: up to v0.24.1 the shortcut asked for Wayland, and that froze.
 * - Passes --device=all --filesystem=/run/udev:ro so Flatpak Firefox can see the Steam Deck
 *   controller (and Xbox/PS5 pads) through the Web Gamepad API without a separate flatpak override.
 * - Keeps Exec= free of quotes and embedded spaces so Steam's "Add to Steam" parses it cleanly.
 */
export function buildDesktopEntry({
  url = SITE_URL,
  name = SHORTCUT_NAME,
  comment = SHORTCUT_COMMENT,
  icon = 'org.mozilla.firefox',
} = {}) {
  const cleanUrl = resolvePageUrl(url);
  const cleanName = cleanLine(name) || SHORTCUT_NAME;
  const cleanComment = cleanLine(comment) || SHORTCUT_COMMENT;
  const cleanIcon = cleanLine(icon) || 'org.mozilla.firefox';
  return [
    '[Desktop Entry]',
    'Version=1.0',
    'Type=Application',
    `Name=${cleanName}`,
    `Comment=${cleanComment}`,
    `Exec=/usr/bin/env -u LD_PRELOAD -u LD_LIBRARY_PATH -u WAYLAND_DISPLAY /usr/bin/flatpak run --nosocket=wayland --socket=x11 --env=MOZ_ENABLE_WAYLAND=0 --device=all --filesystem=/run/udev:ro org.mozilla.firefox --kiosk ${cleanUrl}`,
    `Icon=${cleanIcon}`,
    'Terminal=false',
    'Categories=Game;Utility;',
    '',
  ].join('\n');
}

/** What goes in Steam's Launch Options for a shortcut added before: Steam keeps its own copy (Target: /usr/bin/env). */
export function buildLaunchOptions({ url = SITE_URL } = {}) {
  return /^Exec=\/usr\/bin\/env (.+)$/m.exec(buildDesktopEntry({ url }))[1];
}

/**
 * One-line Konsole command that saves the shortcut straight to ~/Desktop/Game Checks.desktop,
 * marks it executable, and downloads the checklist's own icon for Steam and Desktop Mode.
 */
export function buildDesktopInstallCommand({ url = SITE_URL, name = SHORTCUT_NAME } = {}) {
  const cleanUrl = resolvePageUrl(url);
  const iconUrl = `${cleanUrl}icon-192.png`;
  const [head, tail] = buildDesktopEntry({ url: cleanUrl, name, icon: '__ICON__' }).split('__ICON__');
  const escPrintf = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "'\\''").replace(/\n/g, '\\n');
  return [
    'mkdir -p "$HOME/Desktop" "$HOME/.local/share/icons"',
    'ICON="org.mozilla.firefox"',
    `{ curl -fsSL -m 15 -o "$HOME/.local/share/icons/game-checks.png" "${iconUrl}" 2>/dev/null && ICON="$HOME/.local/share/icons/game-checks.png" || true; }`,
    `printf '%b%s%b' '${escPrintf(head)}' "$ICON" '${escPrintf(tail)}' > "$HOME/Desktop/${SHORTCUT_FILENAME}"`,
    `chmod +x "$HOME/Desktop/${SHORTCUT_FILENAME}"`,
    `echo "Saved $HOME/Desktop/${SHORTCUT_FILENAME} — right-click it and pick Add to Steam."`,
  ].join(' && ');
}

/**
 * Konsole command for after a freeze: prints what the graphics, Gaming Mode and Firefox logged last in the run
 * before this one, and puts it on the clipboard (KDE's Klipper, over busctl, which every SteamOS has).
 */
export const CRASH_LOG_COMMAND = [
  `L="$(journalctl -b -1 --no-pager -n 5000 | grep -iE 'amdgpu|gpu|gamescope|xwayland|firefox|flatpak|out of memory|oom|hung|panic' | tail -n 80)"`,
  'printf "%s\\n\\n" "$L"',
  'if [ -z "$L" ]; then echo ">> Nothing found in that log."',
  'elif busctl --user call org.kde.klipper /klipper org.kde.klipper.klipper setClipboardContents s "$L" >/dev/null 2>&1',
  'then echo ">> COPIED. Now paste it into Saved logs."',
  'else echo ">> Select the text above, then press Ctrl+Shift+C."',
  'fi',
].join('; ');

/** Trigger a browser download of Game Checks.desktop. */
export function downloadDesktopShortcut({ url, name, comment, doc = document, urlApi = URL } = {}) {
  const cleanUrl = resolvePageUrl(url);
  const content = buildDesktopEntry({ url: cleanUrl, name, comment });
  const blob = new Blob([content], { type: 'application/x-desktop;charset=utf-8' });
  const href = urlApi.createObjectURL(blob);
  const a = doc.createElement('a');
  a.href = href;
  a.download = SHORTCUT_FILENAME;
  a.style.display = 'none';
  doc.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => urlApi.revokeObjectURL(href), 1500);
  return { filename: SHORTCUT_FILENAME, content, url: cleanUrl };
}
