#!/usr/bin/env bash
# Warlock Sixty sync for the Steam Deck (installed by install-steamdeck.sh into
# ~/.config/warlocksixty/). It runs by itself, and nothing polls:
#   - when WoW saves the addon's file (log out or /reload): uploads it to the family checklist,
#     then, once WoW has closed, writes the page's ticks into that file for the next login
#   - a few minutes after boot and every 6 hours: installs any newer addon (and a newer copy of
#     this script) published on the Birch hub
#   - when "Update the Deck now" is pressed on the checklist page: the same update, right away.
#     A listener holds one idle connection to the family database for this; it uses no CPU while
#     it waits, and Firebase only sends a tiny keep-alive every 30 seconds.
#   - when that button is pressed on the Deck itself: the page opens warlocksixty://update, which
#     this script registers as a link handler (a hidden .desktop file), and the same update runs
#     here at once, without the round trip through the family database.
# Manual use:  ~/.config/warlocksixty/sync.sh [upload|update|status|board]
# Log: ~/.config/warlocksixty/sync.log
set -u
SYNC_VERSION="3"
CONF="$HOME/.config/warlocksixty"
SITE="$(cat "$CONF/site" 2>/dev/null || echo https://birch-family.github.io/birch-family-project/game-checks)"
DB="$(cat "$CONF/db" 2>/dev/null)"
KEY="$(cat "$CONF/key" 2>/dev/null)"
GAME="$(cat "$CONF/game-dir" 2>/dev/null)"
ROOT="$DB/gamechecks/k/$KEY"
UPDATE_MSG=""

log() {
  printf '%s %s\n' "$(date '+%F %T')" "$*" >> "$CONF/sync.log"
  tail -n 300 "$CONF/sync.log" > "$CONF/sync.log.tmp" 2>/dev/null && mv "$CONF/sync.log.tmp" "$CONF/sync.log"
}

newest_saved() {
  ls -t "$GAME"/WTF/Account/*/SavedVariables/WarlockSixty.lua 2>/dev/null | head -n1
}

# Is WoW running? (Under Proton its command line names the Windows .exe.)
wow_running() {
  pgrep -fi 'wow[a-z_-]*\.exe' >/dev/null 2>&1
}

upload() {
  local f
  f="$(newest_saved)"
  [ -n "$f" ] || { log "upload: no saved file yet"; return 0; }
  if [ -f "$CONF/uploaded" ] && [ ! "$f" -nt "$CONF/uploaded" ]; then return 0; fi
  if python3 - "$f" "$SYNC_VERSION" <<'PY' | curl -fsS -m 30 -X PUT --data-binary @- "$ROOT/game.json" >/dev/null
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

# Write the page's ticks and tasks into the addon's saved file as WarlockSixtyBoard, which the
# addon reads at the next login. Only while WoW is closed: WoW rewrites the file when it saves.
board() {
  local f tmp out
  f="$(newest_saved)"
  [ -n "$f" ] || return 0
  if wow_running; then log "board: WoW is running; the page's ticks wait until it closes"; return 0; fi
  tmp="$(mktemp -d)"
  if ! curl -fsS -m 30 -o "$tmp/checks.json" "$ROOT/checks.json" || ! curl -fsS -m 30 -o "$tmp/custom.json" "$ROOT/custom.json"; then
    log "board: couldn't read the checklist (offline?)"; rm -rf "$tmp"; return 1
  fi
  out="$(python3 - "$f" "$tmp/checks.json" "$tmp/custom.json" <<'PY'
import json, os, re, sys, tempfile
sv, checks_file, custom_file = sys.argv[1:4]

def load(path):
    try:
        v = json.load(open(path, encoding="utf-8"))
    except Exception:
        return {}
    return v if isinstance(v, dict) else {}

ITEM, CUSTOM = re.compile(r"^[a-z0-9-]{1,40}$"), re.compile(r"^m[a-z0-9]{6,40}$")
num = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)
checks = {}
for k, v in load(checks_file).items():
    if (ITEM.match(k) or CUSTOM.match(k)) and isinstance(v, dict) and isinstance(v.get("d"), bool) and num(v.get("a")) and v["a"] > 0:
        checks[k] = {"d": v["d"], "a": int(v["a"])}
custom = {}
for k, v in load(custom_file).items():
    if CUSTOM.match(k) and isinstance(v, dict) and isinstance(v.get("t"), str) and v.get("s") in ("once", "weekly", "daily"):
        custom[k] = {"t": v["t"][:140], "s": v["s"], "a": int(v["a"]) if num(v.get("a")) else 0}

def lua_str(s):
    out = []
    for b in s.encode("utf-8"):
        if b == 0x22: out.append('\\"')
        elif b == 0x5C: out.append("\\\\")
        elif 32 <= b < 127: out.append(chr(b))
        else: out.append("\\%03d" % b)
    return '"' + "".join(out) + '"'

def lua(v, ind=""):
    if isinstance(v, bool): return "true" if v else "false"
    if isinstance(v, int): return str(v)
    if isinstance(v, str): return lua_str(v)
    inner = ind + "\t"
    return "{\n" + "".join("%s[%s] = %s,\n" % (inner, lua_str(k), lua(v[k], inner)) for k in sorted(v)) + ind + "}"

block = "WarlockSixtyBoard = " + lua({"checks": checks, "custom": custom}) + "\n"
text = open(sv, encoding="utf-8", errors="surrogateescape").read()
# Drop the board WoW saved back (or one written earlier), then add the new one at the end.
rest = re.sub(r"(?ms)^WarlockSixtyBoard = (?:nil|\{.*?^\})[ \t]*\n?", "", text)
new = rest.rstrip("\n") + "\n" + block
if new == text:
    print("same")
    sys.exit(0)
fd, tmp = tempfile.mkstemp(dir=os.path.dirname(sv), prefix=".WarlockSixty.")
with os.fdopen(fd, "w", encoding="utf-8", errors="surrogateescape") as fh:
    fh.write(new)
os.chmod(tmp, os.stat(sv).st_mode & 0o777)
os.replace(tmp, sv)
print("saved %d ticks, %d tasks" % (len(checks), len(custom)))
PY
)"
  rm -rf "$tmp"
  case "$out" in
    saved*) log "board: $out for the next login" ;;
    same) ;;
    *) log "board: FAILED ($out)"; return 1 ;;
  esac
}

# After a save: write the board now if WoW has closed; otherwise check every 10 seconds for up to
# 3 minutes (a quit), in the background so uploads aren't held up. A /reload just times out, and
# the next save tries again.
board_soon() {
  if ! wow_running; then board; return; fi
  command -v systemd-run >/dev/null 2>&1 || return 0
  systemd-run --user --quiet --collect --unit=warlocksixty-board "$CONF/sync.sh" board-wait >/dev/null 2>&1 || true
}

board_wait() {
  local i
  for i in $(seq 18); do
    sleep 10
    if ! wow_running; then board; return; fi
  done
}

# Install whatever version.json on the hub lists, when its sha256 differs from what's here.
# Sets UPDATE_MSG to a one-line result for the checklist page.
update() {
  local force="${1:-}" stamp="$CONF/update-checked" tmp addon
  if [ -z "$force" ] && [ -f "$stamp" ] && [ -n "$(find "$stamp" -mmin -300 2>/dev/null)" ]; then return 0; fi
  touch "$stamp"
  tmp="$(mktemp -d)"
  if ! curl -fsS -m 30 -o "$tmp/version.json" "$SITE/addon/version.json"; then
    log "update: couldn't reach $SITE"; UPDATE_MSG="Couldn't reach the Birch hub. Is the Deck online?"; rm -rf "$tmp"; return 1
  fi
  addon="$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["addon"])' "$tmp/version.json" 2>/dev/null)"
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
    if ! curl -fsS -m 30 -o "$tmp/file" "$SITE/$path"; then
      log "update: download failed: $path"; UPDATE_MSG="Download failed ($path). Try again in a minute."; rm -rf "$tmp"; return 1
    fi
    if [ "$(sha256sum "$tmp/file" | cut -d' ' -f1)" != "$sha" ]; then
      log "update: checksum mismatch for $path (site mid-deploy?), will retry later"
      UPDATE_MSG="The hub is mid-publish. Try again in a minute."; rm -f "$stamp"; rm -rf "$tmp"; return 1
    fi
    mkdir -p "$(dirname "$dest")"
    case "$dest" in *.sh) chmod +x "$tmp/file";; esac
    mv -f "$tmp/file" "$dest"
    changed=$((changed + 1))
    log "update: installed $path"
  done < "$tmp/plan"
  if [ "$changed" -gt 0 ]; then
    log "update: $changed file(s) updated to addon $addon"
    UPDATE_MSG="Installed addon $addon ($changed file$([ "$changed" -gt 1 ] && echo s)). Restart WoW if it's running."
  else
    UPDATE_MSG="Already up to date: addon $addon."
  fi
  rm -rf "$tmp"
  return 0
}

# Tell the checklist page how an "Update the Deck now" went.
report() {
  python3 - "$1" "$SYNC_VERSION" <<'PY' | curl -fsS -m 30 -X PUT --data-binary @- "$ROOT/deck.json" >/dev/null || log "report: couldn't reach the checklist"
import json, sys
print(json.dumps({"at": {".sv": "timestamp"}, "msg": sys.argv[1][:200], "v": sys.argv[2]}))
PY
}

remote_update() {
  local before after
  # One update at a time: the listener and a link pressed on the Deck could ask together.
  if command -v flock >/dev/null 2>&1; then
    exec 9>"$CONF/update.lock"
    flock -w 120 9 || { log "update: another update is still running"; return 1; }
  fi
  before="$(sha256sum "$CONF/sync.sh" 2>/dev/null)"
  log "update: asked for from the checklist page${1:+ ($1)}"
  update force
  ensure_units
  report "${UPDATE_MSG:-Checked for updates.}"
  after="$(sha256sum "$CONF/sync.sh" 2>/dev/null)"
  # A new sync script: restart the listener so it runs the new one (this ends this run too).
  if [ "$before" != "$after" ] && command -v systemctl >/dev/null 2>&1; then
    systemctl --user try-restart --no-block warlocksixty-listen.service >/dev/null 2>&1 || true
  fi
}

# Hold one idle streaming connection to the checklist's "update now" request (Firebase sends
# keep-alives every 30 seconds) and run remote-update when it changes. Exits on any network
# trouble; systemd starts it again 2 minutes later.
listen() {
  [ -n "$KEY" ] && [ -n "$DB" ] || { log "listen: not set up"; sleep 600; return 1; }
  python3 - "$ROOT/cmd.json" "$CONF/cmd-seen" "$CONF/sync.sh" <<'PY'
import json, subprocess, sys, urllib.request
url, seen_file, script = sys.argv[1:4]
try:
    seen = float(open(seen_file).read().strip())
except Exception:
    seen = None  # first start: note what's there, don't act on an old request
req = urllib.request.Request(url, headers={"Accept": "text/event-stream"})
with urllib.request.urlopen(req, timeout=90) as resp:
    event = None
    for raw in resp:
        line = raw.decode("utf-8", "replace").strip()
        if line.startswith("event:"):
            event = line[6:].strip()
            if event in ("cancel", "auth_revoked"):
                sys.exit(1)
            continue
        if not line.startswith("data:") or event not in ("put", "patch"):
            continue
        msg = json.loads(line[5:])
        path, data = msg.get("path"), msg.get("data")
        if path == "/" and isinstance(data, dict):
            value = data.get("update")
        elif path == "/update":
            value = data
        else:
            continue
        if not isinstance(value, (int, float)) or isinstance(value, bool):
            continue
        if seen is not None and value > seen:
            subprocess.run(["bash", script, "remote-update"])
        seen = value
        open(seen_file, "w").write(str(value))
PY
}

# "Update the Deck now" pressed on the Deck itself: the page opens warlocksixty://update. Only that
# exact link does anything, and it only ever runs the usual update (from the hub, checksums
# verified); nothing in the link is passed on. Firefox asks before it opens the link.
LINK="warlocksixty://update"
open_link() {
  case "${1:-}" in
    "$LINK"|"$LINK/") ;;
    *) log "link: ignored ${1:-(none)}"; return 2 ;;
  esac
  remote_update "on the Deck"
  if command -v notify-send >/dev/null 2>&1; then
    notify-send -a "Warlock Sixty" "Warlock Sixty" "${UPDATE_MSG:-Checked for updates.}" >/dev/null 2>&1 || true
  fi
}

# Register this script as the handler for warlocksixty:// links (a hidden .desktop file), so a Deck
# set up before it existed gets it with its next update. Rewritten only when it changes.
ensure_link() {
  local apps="${XDG_DATA_HOME:-$HOME/.local/share}/applications" file entry
  file="$apps/warlocksixty-update.desktop"
  entry="[Desktop Entry]
Type=Application
Name=Warlock Sixty: update the addon
Comment=Runs when \"Update the Deck now\" is pressed on the checklist page on this Deck
Exec=$CONF/sync.sh open-link %u
Terminal=false
NoDisplay=true
MimeType=x-scheme-handler/warlocksixty;"
  mkdir -p "$apps"
  if [ "$(cat "$file" 2>/dev/null)" != "$entry" ]; then
    printf '%s\n' "$entry" > "$file"
    command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$apps" >/dev/null 2>&1
    log "link: warlocksixty:// handler registered"
  fi
  if command -v xdg-mime >/dev/null 2>&1 \
    && [ "$(xdg-mime query default x-scheme-handler/warlocksixty 2>/dev/null)" != "warlocksixty-update.desktop" ]; then
    xdg-mime default warlocksixty-update.desktop x-scheme-handler/warlocksixty >/dev/null 2>&1 || true
  fi
}

# The listener is a systemd user service. This script makes or refreshes its unit, so a Deck set
# up before it existed gets it with its next update. The link handler comes along with it.
ensure_units() {
  ensure_link
  command -v systemctl >/dev/null 2>&1 || return 0
  local units="$HOME/.config/systemd/user" unit
  unit="[Unit]
Description=Warlock Sixty: wait for \"Update the Deck now\" on the checklist page
StartLimitIntervalSec=0

[Service]
ExecStart=$CONF/sync.sh listen
Restart=always
RestartSec=120
Nice=10

[Install]
WantedBy=default.target"
  mkdir -p "$units"
  if [ "$(cat "$units/warlocksixty-listen.service" 2>/dev/null)" != "$unit" ]; then
    printf '%s\n' "$unit" > "$units/warlocksixty-listen.service"
    systemctl --user daemon-reload >/dev/null 2>&1
    systemctl --user enable --now warlocksixty-listen.service >/dev/null 2>&1 && log "listen: switched on"
  fi
}

status() {
  ensure_units
  echo "Sync script v$SYNC_VERSION"
  echo "Game folder: $GAME"
  echo "Saved file:  $(newest_saved || true)"
  if command -v systemctl >/dev/null 2>&1; then
    echo "Update-now listener: $(systemctl --user is-active warlocksixty-listen.service 2>/dev/null)"
  fi
  if command -v xdg-mime >/dev/null 2>&1; then
    echo "Update link on this Deck: $(xdg-mime query default x-scheme-handler/warlocksixty 2>/dev/null || echo none)"
  fi
  echo "Last log lines:"
  tail -n 10 "$CONF/sync.log" 2>/dev/null
}

case "${1:-auto}" in
  upload) upload ;;
  update) update force; ensure_units; [ -n "$UPDATE_MSG" ] && echo "$UPDATE_MSG" ;;
  status) status ;;
  board) board ;;
  board-wait) board_wait ;;
  remote-update) remote_update ;;
  open-link) open_link "${2:-}" ;;
  listen) listen ;;
  auto) sleep 3; upload; board_soon; update; ensure_units ;;
  *) echo "usage: $0 [upload|update|status|board]"; exit 2 ;;
esac
