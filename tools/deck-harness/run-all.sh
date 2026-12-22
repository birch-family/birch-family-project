#!/usr/bin/env bash
# Serve this checkout locally and walk every Deck journey with the click and with the controller,
# using the Steam shortcut's own Firefox flags. Exits non-zero if any run fails.
#
#   tools/deck-harness/run-all.sh                 # all journeys
#   tools/deck-harness/run-all.sh checks-to-hub   # just one
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
PY="${DECK_HARNESS_VENV:-$HOME/.cache/deck-harness/venv}/bin/python"
PORT="${DECK_HARNESS_PORT:-8765}"
JOURNEYS=("$@")
[ ${#JOURNEYS[@]} -gt 0 ] || JOURNEYS=(checks-to-hub checks-refresh checks-there-and-back hub-to-roadster roadster-to-hub hub-to-pinball pinball-to-hub)

# Flatpak wants a session bus; CI runners have none, so start one for this run.
if [ -z "${DBUS_SESSION_BUS_ADDRESS:-}" ] && [ -z "${DECK_HARNESS_IN_DBUS:-}" ] && command -v dbus-run-session >/dev/null; then
  export DECK_HARNESS_IN_DBUS=1
  exec dbus-run-session -- bash "$0" "$@"
fi

# A user runtime dir (CI runners and some WSL sessions don't have a usable one).
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
if [ ! -d "$XDG_RUNTIME_DIR" ] || [ ! -w "$XDG_RUNTIME_DIR" ]; then
  sudo mkdir -p "$XDG_RUNTIME_DIR" && sudo chown "$(id -u):$(id -g)" "$XDG_RUNTIME_DIR" && chmod 700 "$XDG_RUNTIME_DIR"
fi

# WSL only (no-op on CI runners).
if [ -d /mnt/wslg ]; then
  # WSLg mounts /tmp/.X11-unix read-only, so Xvfb can't create its socket there. Swap in a normal
  # sticky folder and keep WSLg's own display (:0) linked so Linux windows still show on Windows.
  while findmnt -n /tmp/.X11-unix >/dev/null 2>&1; do sudo umount /tmp/.X11-unix || break; done
  sudo mkdir -p /tmp/.X11-unix && sudo chmod 1777 /tmp/.X11-unix
  [ -e /tmp/.X11-unix/X0 ] || ln -sf /mnt/wslg/.X11-unix/X0 /tmp/.X11-unix/X0 2>/dev/null || true
fi

python3 "$HERE/serve.py" "$PORT" "$REPO" >/dev/null 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
for _ in $(seq 1 20); do curl -fsS -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 0.5; done

fails=0
for j in "${JOURNEYS[@]}"; do
  for how in click pad; do
    if "$PY" "$HERE/run.py" --base "http://127.0.0.1:$PORT/" --journey "$j" --how "$how"; then
      echo "PASS  $j ($how)"
    else
      echo "FAIL  $j ($how)"; fails=$((fails + 1))
    fi
  done
done
echo "deck-harness: $fails failed"
exit $((fails > 0))
