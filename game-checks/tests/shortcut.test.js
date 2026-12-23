import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SITE_URL,
  SHORTCUT_FILENAME,
  resolvePageUrl,
  buildDesktopEntry,
  buildLaunchOptions,
  buildDesktopInstallCommand,
  CRASH_LOG_COMMAND,
} from '../src/shortcut.js';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');

test('resolvePageUrl strips ?demo and #hash, keeps live https URLs, and falls back from localhost/file', () => {
  assert.equal(resolvePageUrl('https://birch-family.github.io/birch-family-project/game-checks/?demo#daily'), SITE_URL);
  assert.equal(resolvePageUrl('https://birch-family.github.io/birch-family-project/game-checks/index.html'), SITE_URL);
  assert.equal(resolvePageUrl('https://birch-family.github.io/birch-family-project/game-checks'), SITE_URL);
  assert.equal(resolvePageUrl('http://127.0.0.1:8080/game-checks/'), SITE_URL);
  assert.equal(resolvePageUrl('file:///home/deck/game-checks/index.html'), SITE_URL);
  assert.equal(resolvePageUrl(''), SITE_URL);
  assert.equal(resolvePageUrl('not a url'), SITE_URL);
});

test('buildDesktopEntry writes a Steam-friendly Type=Application .desktop file for Flatpak Firefox kiosk mode', () => {
  const text = buildDesktopEntry({ url: 'https://birch-family.github.io/birch-family-project/game-checks/?demo' });
  assert.ok(!text.includes('\r\n'), 'uses Unix LF line endings');
  assert.ok(text.endsWith('\n'), 'ends with a trailing newline');
  assert.match(text, /^\[Desktop Entry\]\n/);
  assert.match(text, /^Type=Application$/m);
  assert.doesNotMatch(text, /^Type=Link$/m);
  assert.doesNotMatch(text, /^URL=/m);
  assert.match(text, /^Name=Game Checks$/m);
  assert.match(text, /^Terminal=false$/m);
  assert.match(text, /^Icon=org\.mozilla\.firefox$/m);

  const exec = /^Exec=(.+)$/m.exec(text)?.[1];
  assert.ok(exec, 'has an Exec= line');
  assert.ok(!/["']/.test(exec), 'Exec= has no quotes that Steam can mangle on import');
  assert.equal(
    exec,
    `/usr/bin/env -u LD_PRELOAD -u LD_LIBRARY_PATH -u WAYLAND_DISPLAY /usr/bin/flatpak run --nosocket=wayland --socket=x11 --env=MOZ_ENABLE_WAYLAND=0 --device=all --filesystem=/run/udev:ro org.mozilla.firefox --kiosk ${SITE_URL}`,
  );
});

test('buildLaunchOptions is the same command without its program, for a shortcut already in Steam', () => {
  const exec = /^Exec=(.+)$/m.exec(buildDesktopEntry())[1];
  assert.equal(`/usr/bin/env ${buildLaunchOptions()}`, exec);
  assert.doesNotMatch(exec, /--socket=wayland|MOZ_ENABLE_WAYLAND=1/, 'Gaming Mode does not fully support Wayland apps');
  const html = readFileSync(join(app, 'index.html'), 'utf8');
  assert.ok(html.includes('id="copyLaunchOptions"') && html.includes('id="launchOptions"'), 'the page offers it to copy');
});

test('buildDesktopEntry strips newlines and control characters from fields', () => {
  const text = buildDesktopEntry({ name: 'Game Checks\nExec=evil', comment: 'Line1\r\nLine2', icon: 'my-icon\nBad=1' });
  assert.equal(text.match(/^Exec=/gm).length, 1, 'cannot inject a second Exec= line');
  assert.match(text, /^Name=Game Checks Exec=evil$/m);
  assert.match(text, /^Comment=Line1 Line2$/m);
  assert.match(text, /^Icon=my-icon Bad=1$/m);
});

test('buildDesktopInstallCommand writes to ~/Desktop, downloads the app icon, and chmods +x', () => {
  const cmd = buildDesktopInstallCommand();
  assert.ok(!cmd.includes('\n'), 'single-line command safe to paste into Konsole');
  assert.ok(cmd.includes(`"$HOME/Desktop/${SHORTCUT_FILENAME}"`), 'targets ~/Desktop/Game Checks.desktop');
  assert.ok(cmd.includes(`${SITE_URL}icon-192.png`), 'fetches the app icon');
  assert.ok(cmd.includes(`chmod +x "$HOME/Desktop/${SHORTCUT_FILENAME}"`), 'marks the desktop entry executable');
  assert.ok(cmd.includes('org.mozilla.firefox --kiosk'), 'launches Firefox in kiosk mode');
});

test('the checklist page includes the Gaming Mode shortcut button, Desktop command, and Steam launcher artwork downloads', () => {
  const html = readFileSync(join(app, 'index.html'), 'utf8');
  assert.ok(html.includes('id="saveShortcut"'), 'index.html has the Save SteamOS shortcut button');
  assert.ok(html.includes('id="copyShortcutCmd"'), 'index.html has the Copy Desktop command button');
  for (const [rel, dl] of [
    ['art/steam-tall.jpg', 'game-checks-tall-600x900.jpg'],
    ['art/steam-wide.jpg', 'game-checks-wide-920x430.jpg'],
    ['art/steam-hero.jpg', 'game-checks-hero-1920x620.jpg'],
    ['art/steam-logo.png', 'game-checks-logo.png'],
  ]) {
    assert.ok(existsSync(join(app, rel)) && statSync(join(app, rel)).size > 10000, `${rel} exists and is non-empty`);
    assert.ok(html.includes(`href="${rel}" download="${dl}"`), `index.html links ${rel} as downloadable ${dl}`);
  }
});

test('the crash log command prints the lines that matter and copies them, or says how to', (t) => {
  if (process.platform === 'win32') { t.skip('POSIX bash required'); return; }
  const dir = mkdtempSync(join(tmpdir(), 'w60log-'));
  try {
    const bin = (name, body) => writeFileSync(join(dir, name), `#!/bin/bash\n${body}\n`, { mode: 0o755 });
    const run = () => spawnSync('bash', ['-c', CRASH_LOG_COMMAND], { env: { PATH: `${dir}:/usr/bin:/bin` }, encoding: 'utf8' });
    bin('journalctl', 'echo "$*" > "$(dirname "$0")/asked"; echo "kernel: amdgpu \\"ring\\" timeout"; echo "dhcp: boring"; echo "gamescope: 100% bye"');
    bin('busctl', 'printf "%s" "${@: -1}" > "$(dirname "$0")/clip"');
    let r = run();
    assert.equal(r.stderr, '');
    assert.match(readFileSync(join(dir, 'asked'), 'utf8'), /-b -1 /);
    assert.equal(readFileSync(join(dir, 'clip'), 'utf8'), 'kernel: amdgpu "ring" timeout\ngamescope: 100% bye');
    assert.match(r.stdout, /gamescope: 100% bye\n\n>> COPIED/);
    bin('busctl', 'exit 1');
    assert.match(run().stdout, />> Select the text above/);
    bin('journalctl', 'echo "dhcp: boring"');
    assert.match(run().stdout, />> Nothing found/);
    assert.ok(!CRASH_LOG_COMMAND.includes('\n'), 'one line, so pasting it doesn’t run half of it');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
