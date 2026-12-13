#!/usr/bin/env bash
# Warlock Sixty sync for the Steam Deck (installed by install-steamdeck.sh into
# ~/.config/warlocksixty/). It runs by itself:
#   - when WoW saves the addon's file (log out or /reload): uploads it to the family checklist
#   - a few minutes after boot and every 6 hours: installs any newer addon (and a newer copy of
#     this script) published on the Birch hub
# Manual use:  ~/.config/warlocksixty/sync.sh [upload|update|status]
# Log: ~/.config/warlocksixty/sync.log
set -u
SYNC_VERSION="1"
CONF="$HOME/.config/warlocksixty"
SITE="$(cat "$CONF/site" 2>/dev/null || echo https://birch-family.github.io/birch-family-project/game-checks)"
DB="$(cat "$CONF/db" 2>/dev/null)"
KEY="$(cat "$CONF/key" 2>/dev/null)"
GAME="$(cat "$CONF/game-dir" 2>/dev/null)"

log() {
  printf '%s %s\n' "$(date '+%F %T')" "$*" >> "$CONF/sync.log"
  tail -n 300 "$CONF/sync.log" > "$CONF/sync.log.tmp" 2>/dev/null && mv "$CONF/sync.log.tmp" "$CONF/sync.log"
}

newest_saved() {
  ls -t "$GAME"/WTF/Account/*/SavedVariables/WarlockSixty.lua 2>/dev/null | head -n1
}

upload() {
  local f
  f="$(newest_saved)"
  [ -n "$f" ] || { log "upload: no saved file yet"; return 0; }
  if [ -f "$CONF/uploaded" ] && [ ! "$f" -nt "$CONF/uploaded" ]; then return 0; fi
  if python3 - "$f" "$SYNC_VERSION" <<'PY' | curl -fsS -m 30 -X PUT --data-binary @- "$DB/gamechecks/k/$KEY/game.json" >/dev/null
import json, sys
text = open(sys.argv[1], encoding="utf-8", errors="replace").read()
print(json.dumps({"sv": text[:60000], "up": {".sv": "timestamp"}, "dv": sys.argv[2]}))
PY
  then
    touch -r "$f" "$CONF/uploaded"
    log "upload: ok ($(wc -c < "$f") bytes from $f)"
  else
    log "upload: FAILED (offline, or the checklist's database rules aren't published?)"
    return 1
  fi
}

# Install whatever version.json on the hub lists, when its sha256 differs from what's here.
update() {
  local force="${1:-}" stamp="$CONF/update-checked" tmp
  if [ -z "$force" ] && [ -f "$stamp" ] && [ -n "$(find "$stamp" -mmin -300 2>/dev/null)" ]; then return 0; fi
  touch "$stamp"
  tmp="$(mktemp -d)"
  if ! curl -fsS -m 30 -o "$tmp/version.json" "$SITE/addon/version.json"; then
    log "update: couldn't reach $SITE"; rm -rf "$tmp"; return 1
  fi
  python3 - "$tmp/version.json" "$GAME" "$CONF" > "$tmp/plan" <<'PY'
import hashlib, json, os, sys
manifest, game, conf = sys.argv[1:4]
for f in json.load(open(manifest))["files"]:
    if f["to"] == "addon":
        dest = os.path.join(game, "Interface", "AddOns", f["path"].split("addon/", 1)[1])
    elif f["to"] == "sync":
        dest = os.path.join(conf, "sync.sh")
    else:
        continue
    have = hashlib.sha256(open(dest, "rb").read()).hexdigest() if os.path.exists(dest) else ""
    if have != f["sha256"]:
        print("\t".join([f["path"], f["sha256"], dest]))
PY
  local changed=0 path sha dest
  while IFS=$'\t' read -r path sha dest; do
    [ -n "$path" ] || continue
    if ! curl -fsS -m 30 -o "$tmp/file" "$SITE/$path"; then log "update: download failed: $path"; rm -rf "$tmp"; return 1; fi
    if [ "$(sha256sum "$tmp/file" | cut -d' ' -f1)" != "$sha" ]; then
      log "update: checksum mismatch for $path (site mid-deploy?), will retry later"; rm -f "$stamp"; rm -rf "$tmp"; return 1
    fi
    mkdir -p "$(dirname "$dest")"
    case "$dest" in *.sh) chmod +x "$tmp/file";; esac
    mv -f "$tmp/file" "$dest"
    changed=$((changed + 1))
    log "update: installed $path"
  done < "$tmp/plan"
  [ "$changed" -gt 0 ] && log "update: $changed file(s) updated to addon $(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["addon"])' "$tmp/version.json")"
  rm -rf "$tmp"
  return 0
}

status() {
  echo "Sync script v$SYNC_VERSION"
  echo "Game folder: $GAME"
  echo "Saved file:  $(newest_saved || true)"
  echo "Last log lines:"
  tail -n 10 "$CONF/sync.log" 2>/dev/null
}

case "${1:-auto}" in
  upload) upload ;;
  update) update force ;;
  status) status ;;
  auto) sleep 3; upload; update ;;
  *) echo "usage: $0 [upload|update|status]"; exit 2 ;;
esac
