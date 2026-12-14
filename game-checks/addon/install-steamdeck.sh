#!/usr/bin/env bash
# Warlock Sixty: Steam Deck setup. In Desktop Mode, open Konsole and paste:
#
#   bash <(curl -fsSL https://birch-family.github.io/birch-family-project/game-checks/addon/install-steamdeck.sh)
#
# It finds WoW Forever (on the Deck or an SD card), installs the Warlock Sixty addon, asks for the checklist's family passcode,
# and sets up a background watcher (plus a listener for the page's "Update the Deck now" button, and a
# warlocksixty://update link handler so that button updates straight away when pressed on the Deck). After that, play in Game Mode as usual: every time WoW saves
# (log out or /reload) your progress goes to the checklist, and addon updates install themselves.
# Safe to run again (to change the passcode or after reinstalling WoW); it reuses the game folder it
# found last time. To only update the addon, run:  ~/.config/warlocksixty/sync.sh update
# No sudo needed.
set -euo pipefail

SITE="https://birch-family.github.io/birch-family-project/game-checks"
DB="https://rpg-gamemaster-default-rtdb.firebaseio.com"
CONF="$HOME/.config/warlocksixty"
UNITS="$HOME/.config/systemd/user"
mkdir -p "$CONF" "$UNITS"
say() { printf '\n\033[1;35m==>\033[0m %s\n' "$*"; }

# ---------- 1. Find WoW Forever ----------
say "Looking for World of Warcraft..."
GAME="${1:-}"
MEDIA="${W60_MEDIA:-/run/media}" # where SteamOS mounts SD cards and USB drives (overridable for tests)
# Run again without a folder: reuse the one from last time, if it's still there.
SAVED="$(cat "$CONF/game-dir" 2>/dev/null || true)"
if [ -z "$GAME" ] && [ -n "$SAVED" ] && [ -d "$SAVED" ]; then GAME="$SAVED"; fi
if [ -z "$GAME" ]; then
  # Home stays on its own drive (-xdev). An SD card is a separate drive mounted under $MEDIA, so that
  # search must cross into it (no -xdev); the depth limit keeps a big Steam library quick to scan.
  mapfile -t FOUND < <({
    find "$HOME" -xdev -type d -path "*World of Warcraft/_*_" -prune 2>/dev/null
    find "$MEDIA" -maxdepth 14 -type d -path "*World of Warcraft/_*_" -prune 2>/dev/null
  } | sort -u)
  for g in "${FOUND[@]}"; do case "$(basename "$g")" in *forever*) GAME="$g";; esac; done
  if [ -z "$GAME" ]; then
    echo "Couldn't find a WoW Forever folder. Game folders found:"
    printf '  %s\n' "${FOUND[@]:-(none)}"
    echo "Run again with the right one in quotes at the end, for example:"
    echo "  bash <(curl -fsSL $SITE/addon/install-steamdeck.sh) \"/path/to/World of Warcraft/_forever_\""
    exit 1
  fi
fi
echo "Using: $GAME"
printf '%s\n' "$GAME" > "$CONF/game-dir"
printf '%s\n' "$SITE" > "$CONF/site"
printf '%s\n' "$DB" > "$CONF/db"

# ---------- 2. Family passcode -> checklist key ----------
say "Type the checklist's family passcode (the one you used on /game-checks/). It won't show as you type."
read -r -s -p "Passcode: " PASS < /dev/tty; echo
KEY="$(PASS="$PASS" python3 -c '
import hashlib, os
p = os.environ["PASS"].strip().lower().encode()
print(hashlib.pbkdf2_hmac("sha256", p, b"birch-game-checks-v1", 150000, dklen=24).hex())')"
unset PASS
if [ "$(curl -fsS -m 20 "$DB/gamechecks/k/$KEY/made.json" || echo error)" = "null" ]; then
  echo "No checklist uses that passcode yet. Open /game-checks/ on your phone, start one with this"
  echo "passcode, then run this again."
  exit 1
fi
umask 077; printf '%s\n' "$KEY" > "$CONF/key"; umask 022
echo "Linked to your checklist."

# ---------- 3. Sync script + addon (from the hub, checksums verified) ----------
say "Installing the addon and sync script..."
curl -fsSL -m 30 -o "$CONF/sync.sh.new" "$SITE/addon/sync.sh"
chmod +x "$CONF/sync.sh.new"; mv -f "$CONF/sync.sh.new" "$CONF/sync.sh"
"$CONF/sync.sh" update
echo "Addon installed in $GAME/Interface/AddOns/WarlockSixty"

# ---------- 4. Background watcher ----------
WATCH=""
for acct in "$GAME"/WTF/Account/*/; do
  [ -d "$acct" ] || continue
  mkdir -p "${acct}SavedVariables"
  WATCH+="PathChanged=${acct}SavedVariables/WarlockSixty.lua"$'\n'
done
cat > "$UNITS/warlocksixty-sync.service" <<UNIT
[Unit]
Description=Warlock Sixty: upload checklist progress and install addon updates

[Service]
Type=oneshot
ExecStart=$CONF/sync.sh auto
UNIT
cat > "$UNITS/warlocksixty-sync.timer" <<UNIT
[Unit]
Description=Warlock Sixty: check for addon updates

[Timer]
OnBootSec=3min
OnUnitActiveSec=6h

[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now warlocksixty-sync.timer >/dev/null
# The "Update the Deck now" listener: sync.sh makes and starts its unit.
"$CONF/sync.sh" status >/dev/null 2>&1 || true
if [ -n "$WATCH" ]; then
  cat > "$UNITS/warlocksixty-sync.path" <<UNIT
[Unit]
Description=Warlock Sixty: watch for new addon data

[Path]
${WATCH}Unit=warlocksixty-sync.service

[Install]
WantedBy=default.target
UNIT
  systemctl --user daemon-reload
  systemctl --user enable --now warlocksixty-sync.path >/dev/null
  "$CONF/sync.sh" upload || true
  say "All set. Play as usual; your checklist updates each time you log out or /reload."
else
  say "Addon installed. WoW hasn't made its account folder yet: log in to the game once,"
  echo "log out, then run this again to switch on automatic uploads."
fi
# ---------- 5. Tidy up the earlier Google Drive version, if it was ever installed ----------
# It linked rclone to Google Drive as "w60drive" (a saved Google sign-in) and may have put
# rclone in ~/.local/bin. Its sync script and watcher had the same names as ours and were
# replaced above.
OLD_RCLONE=""
for r in "$(command -v rclone 2>/dev/null || true)" "$HOME/.local/bin/rclone"; do
  if [ -n "$r" ] && [ -x "$r" ]; then OLD_RCLONE="$r"; break; fi
done
if [ -n "$OLD_RCLONE" ] && "$OLD_RCLONE" listremotes 2>/dev/null | grep -qx "w60drive:"; then
  "$OLD_RCLONE" config delete w60drive && echo "Removed the old Google Drive link (w60drive)."
  # Remove the copy of rclone the old installer downloaded, unless something else still uses it.
  if [ -x "$HOME/.local/bin/rclone" ] && [ -z "$("$HOME/.local/bin/rclone" listremotes 2>/dev/null)" ]; then
    rm -f "$HOME/.local/bin/rclone" && echo "Removed ~/.local/bin/rclone."
  fi
  echo "The old WarlockSixty folder in Google Drive is no longer used; you can delete it in Drive."
fi

echo "In game, type /w60 to check the addon is running."
echo "Status any time: ~/.config/warlocksixty/sync.sh status"
