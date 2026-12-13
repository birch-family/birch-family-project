#!/usr/bin/env bash
# Warlock Sixty: Steam Deck setup. In Desktop Mode, open Konsole and paste:
#
#   bash <(curl -fsSL https://birch-family.github.io/birch-family-project/game-checks/addon/install-steamdeck.sh)
#
# It finds WoW Forever, installs the Warlock Sixty addon, asks for the checklist's family passcode,
# and sets up a background watcher. After that, play in Game Mode as usual: every time WoW saves
# (log out or /reload) your progress goes to the checklist, and addon updates install themselves.
# Safe to run again (to change the passcode or after reinstalling WoW). No sudo needed.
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
if [ -z "$GAME" ]; then
  mapfile -t FOUND < <(find "$HOME" /run/media -xdev -type d -path "*World of Warcraft/_*_" -prune 2>/dev/null | sort)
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
echo "In game, type /w60 to check the addon is running."
echo "Status any time: ~/.config/warlocksixty/sync.sh status"
