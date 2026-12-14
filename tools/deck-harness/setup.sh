#!/usr/bin/env bash
# One-time setup for the Deck Firefox harness on Ubuntu (GitHub Actions runner or WSL).
# Installs what SteamOS Gaming Mode uses to open the Game Checks shortcut (Flathub Firefox) plus
# what the harness needs to drive it: Xvfb, geckodriver, selenium, and uinput for a virtual pad.
# Safe to run again.
set -euo pipefail

GECKODRIVER_VERSION="${GECKODRIVER_VERSION:-v0.37.1}"
VENV="${DECK_HARNESS_VENV:-$HOME/.cache/deck-harness/venv}"
BIN="${DECK_HARNESS_BIN:-$HOME/.cache/deck-harness/bin}"

export DEBIAN_FRONTEND=noninteractive
sudo apt-get update -qq
sudo apt-get install -y -qq flatpak xvfb python3-venv python3-evdev curl ca-certificates >/dev/null

flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak install --user -y --noninteractive flathub org.mozilla.firefox
flatpak info --user org.mozilla.firefox | grep -E 'Version|Branch' || true

mkdir -p "$BIN"
if ! "$BIN/geckodriver" --version 2>/dev/null | grep -q "${GECKODRIVER_VERSION#v}"; then
  curl -fsSL -o /tmp/geckodriver.tgz \
    "https://github.com/mozilla/geckodriver/releases/download/${GECKODRIVER_VERSION}/geckodriver-${GECKODRIVER_VERSION}-linux64.tar.gz"
  tar -xzf /tmp/geckodriver.tgz -C "$BIN"
fi
"$BIN/geckodriver" --version | head -1

[ -x "$VENV/bin/python" ] || python3 -m venv "$VENV"
"$VENV/bin/pip" install -q "selenium>=4.20,<5"

# Virtual controller support. The module is built in or loadable on GitHub's Ubuntu runners and WSL.
[ -e /dev/uinput ] || sudo modprobe uinput || true
ls -l /dev/uinput
echo "deck-harness setup done"
