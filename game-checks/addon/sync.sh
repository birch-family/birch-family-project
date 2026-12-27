#!/usr/bin/env bash
# Warlock Sixty sync for the Steam Deck (installed by install-steamdeck.sh into
# ~/.config/warlocksixty/). It runs by itself, and nothing polls:
#   - when WoW saves the addon's file (log out or /reload): uploads it to the family checklist,
#     then, once WoW has closed, writes the page's ticks into that file for the next login
#   - a few minutes after boot and every 6 hours: installs any newer addon (and a newer copy of
#     this script) published on the Birch hub
#   - when "Update the Deck now" is pressed on the checklist page: the same update, right away.
#     A listener holds one idle connection to the family database for this; it uses no CPU while
#     it waits, and Firebase only sends a tiny keep-alive every 30 seconds. It reconnects by
#     itself within seconds after a dropped connection or the Deck waking from sleep.
#   - with each of these: sends WoW's own crash reports (its Errors folder) that are new to the page's
#     Saved logs, shortened and without account, character and computer names. The newest 4 are kept there.
# Manual use:  ~/.config/warlocksixty/sync.sh [upload|update|status|board|crashes]
# Log: ~/.config/warlocksixty/sync.log
set -u
SYNC_VERSION="9"
CONF="$HOME/.config/warlocksixty"
SITE="$(cat "$CONF/site" 2>/dev/null || echo https://birch-family.github.io/birch-family-project/game-checks)"
DB="$(cat "$CONF/db" 2>/dev/null)"
KEY="$(cat "$CONF/key" 2>/dev/null)"
GAME="$(cat "$CONF/game-dir" 2>/dev/null)"
ROOT="$DB/gamechecks/k/$KEY"
UPDATE_MSG=""
UPDATE_CHANGED=0
BOARD_MSG=""
CRASH_MSG=""
CRASH_NEW=0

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

# Read the addon version actually installed on disk (even before WoW reloads and saves it).
installed_addon() {
  sed -n 's/^##[[:space:]]*Version:[[:space:]]*//p' "$GAME/Interface/AddOns/WarlockSixty/WarlockSixty.toc" 2>/dev/null | tr -d '\r' | head -n1
}

# The database takes 60,000 characters at most, and WoW's file outgrows that, so this sends only what
# the checklist page reads (readGame in src/model.js), without the indentation. "uploaded" has the
# time of the file sent last, and the version of this script that sent it: a new one sends it again.
upload() {
  local f
  f="$(newest_saved)"
  [ -n "$f" ] || { log "upload: no saved file yet"; return 0; }
  if [ "$(cat "$CONF/uploaded" 2>/dev/null)" = "$SYNC_VERSION" ] && [ ! "$f" -nt "$CONF/uploaded" ]; then return 0; fi
  if python3 - "$f" "$SYNC_VERSION" 2>>"$CONF/sync.log" <<'PY' | curl -fsS -m 30 -X PUT --data-binary @- "$ROOT/game.json" >/dev/null
import json, re, sys
LIMIT = 60000
DB_KEYS = ("v", "checks", "diag")
CHAR_KEYS = ("class", "updated", "ev", "log", "mooncloth", "profits", "ahItems", "ahDays")
TOKEN = re.compile(r'\s+|--[^\n]*|("(?:\\.|[^"\\])*"|[{}\[\]=,;]|[^\s{}\[\]=,;"]+)', re.S)

def tokens(s, at):
    while at < len(s):
        m = TOKEN.match(s, at)
        if not m: raise ValueError("unreadable at %d" % at)
        at = m.end()
        if m.group(1): yield m.group(1)

def read(tok, t):
    # Tables become dicts; keys and plain values stay as WoW wrote them.
    if t != "{": return t
    out, n, t = {}, 1, next(tok)
    while t != "}":
        if t == "[":
            k = next(tok)
            if next(tok) != "]" or next(tok) != "=": raise ValueError("bad key")
            out[k] = read(tok, next(tok))
        else:
            out[str(n)] = read(tok, t)
            n += 1
        t = next(tok)
        if t in ",;": t = next(tok)
    return out

def lua(v):
    if not isinstance(v, dict): return v
    return "{" + ",".join("[%s]=%s" % (k, lua(x)) for k, x in v.items()) + "}"

pick = lambda t, keys: {'"%s"' % k: t['"%s"' % k] for k in keys if '"%s"' % k in t}
size = lambda s: len(s.encode("utf-16-le")) // 2  # how the database counts

def compact(text):
    start = re.search(r"^WarlockSixtyDB\s*=", text, re.M)
    tok = tokens(text, start.end())
    db = read(tok, next(tok))
    out = pick(db, DB_KEYS)
    chars = [(k, pick(c, CHAR_KEYS)) for k, c in db.get('"chars"', {}).items() if isinstance(c, dict)]
    # The one the page follows first: a Warlock, else any, the last one played.
    chars.sort(key=lambda kc: (kc[1].get('"class"') == '"WARLOCK"', float(kc[1].get('"updated"', 0))), reverse=True)
    def text_now():
        out['"chars"'] = dict(chars)
        return "WarlockSixtyDB = " + lua(out) + "\n"
    # Still too long: leave out whole parts, the least needed first, never half of one.
    while size(text_now()) > LIMIT and len(chars) > 1: chars.pop()
    for part in ("log", "ahItems", "ahDays", "profits"):
        if size(text_now()) > LIMIT and chars and chars[0][1].pop('"%s"' % part, None) is not None:
            print("upload: too long, left out " + part, file=sys.stderr)
    return text_now()

text = open(sys.argv[1], encoding="utf-8", errors="replace").read()
try:
    text = compact(text)
except Exception as e:
    print("upload: couldn't shorten the file (%r), sending it as it is" % e, file=sys.stderr)
print(json.dumps({"sv": text[:LIMIT], "up": {".sv": "timestamp"}, "dv": sys.argv[2]}))
PY
  then
    printf '%s\n' "$SYNC_VERSION" > "$CONF/uploaded"
    touch -r "$f" "$CONF/uploaded"
    log "upload: ok ($(wc -c < "$f") bytes from $f)"
  else
    log "upload: FAILED (offline, or the checklist's database rules aren't published?)"
    return 1
  fi
}

# WoW writes a report when it crashes: a .txt in its Errors folder, or in a folder of its own there. New ones from
# the last two weeks go to the page's Saved logs, the oldest of the newest 3 first. Sets CRASH_MSG for the page.
# "crashes-sent" lists what was sent, so nothing goes twice (also not after you delete it on the page).
crashes() {
  local tmp id file sent="$CONF/crashes-sent" n=0 found old
  CRASH_MSG=""
  CRASH_NEW=0
  [ -n "$GAME" ] && [ -d "$GAME" ] && [ -n "$KEY" ] || return 0
  touch "$sent"
  tmp="$(mktemp -d)"
  python3 - "$GAME" "$sent" "$tmp" > "$tmp/plan" 2>>"$CONF/sync.log" <<'PY'
import hashlib, json, os, re, sys, time
game, sent_file, tmp = sys.argv[1:4]
LIMIT = 19000
sent = set(open(sent_file).read().split())
found = []
for top in os.listdir(game):
    root = os.path.join(game, top)
    if top.lower() != "errors" or not os.path.isdir(root): continue
    for name in os.listdir(root):
        p = os.path.join(root, name)
        inside = [os.path.join(p, f) for f in os.listdir(p)] if os.path.isdir(p) else [p]
        for f in inside:
            if f.lower().endswith(".txt") and os.path.isfile(f) and time.time() - os.path.getmtime(f) < 14 * 86400:
                found.append((os.path.getmtime(f), f))
found.sort()
print("found\t%d" % len(found))

HIDE = [
    (re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+"), "[email]"),
    (re.compile(r"\b\d{1,3}(?:\.\d{1,3}){3}\b(?=:\d|\s*$)", re.M), "[address]"),
    (re.compile(r"(?i)((?:users|home)[\\/]+)[^\\/\s\"]+"), r"\1[name]"),
    (re.compile(r"(?i)(wtf[\\/]+account[\\/]+)[^\r\n\"]+"), r"\1[left out]"),
    (re.compile(r"\bPlayer-\d+-[0-9A-Fa-f]+"), "Player-[left out]"),
    (re.compile(r"\b[^\W\d_]\w{1,15}#\d{4,}"), "[battletag]"),
    (re.compile(r"(?im)^([^\S\n]*[<\[\"]?[^\S\n]*(?:computer|user|account|realm|server|character|player|local ?player|battle ?(?:tag|net)|guild|host)[ _]?(?:name|id|guid|tag)?[>\]\"]?[^\S\n]*[:=>])[^\n]+"), r"\1 [left out]"),
]
HEX = re.compile(r"(?:\b[0-9A-Fa-f]{2}[ -]){8}")
TELLS = re.compile(r"(?i)addon|plater|warlocksixty|mageportals|\blua\b|zone|gx|adapter|driver|vulkan|d3d|dxvk|memory|error|exception|build")

def short(text):
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[\x00-\x08\x0b-\x1f\x7f]", " ", text)
    for pat, by in HIDE: text = pat.sub(by, text)
    lines = [l.rstrip()[:600] for l in text.split("\n") if not HEX.search(l)]
    text = re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()
    if len(text) <= LIMIT: return text
    head, rest = text[:12000], text[12000:]
    tells = "\n".join(l[:300] for l in rest.split("\n") if TELLS.search(l))
    return head + "\n[...]\n" + tells[:LIMIT - 12010]

for at, f in found[-3:]:
    key = "mcrash" + hashlib.sha1((os.path.relpath(f, game) + str(int(at))).encode("utf-8", "replace")).hexdigest()[:12]
    if key in sent: continue
    raw = open(f, "rb").read(4000000)
    text = short(raw.decode("utf-16" if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8-sig", "replace"))
    if not text:
        text = "WoW left this report empty. In its folder: " + ", ".join(sorted(os.listdir(os.path.dirname(f)))[:20])
    first = re.search(r"(?im)^.*(?:error\s*#\s*\d+|exception).*$", text)
    note = re.sub(r"\s+", " ", "WoW crash report from the Deck" + (": " + first.group(0) if first else "")).strip()[:180]
    json.dump({"t": text[:LIMIT], "a": int(at * 1000), "n": note}, open(os.path.join(tmp, key), "w"))
    print(key + "\t" + os.path.join(tmp, key))
PY
  found="$(sed -n 's/^found\t//p' "$tmp/plan")"
  while IFS=$'\t' read -r id file; do
    [ -f "$file" ] || continue
    if curl -fsS -m 30 -X PUT --data-binary "@$file" "$ROOT/logs/$id.json" >/dev/null 2>>"$CONF/sync.log"; then
      printf '%s\n' "$id" >> "$sent"
      n=$((n + 1))
      # Room for the logs you paste: the one before the newest 4 goes.
      old="$(tail -n 5 "$sent" | head -n 1)"
      if [ "$(wc -l < "$sent")" -gt 4 ]; then curl -fsS -m 30 -X DELETE "$ROOT/logs/$old.json" >/dev/null 2>&1; fi
    else
      log "crashes: couldn't send $id"
      CRASH_MSG="Couldn't send a WoW crash report."
    fi
  done < "$tmp/plan"
  rm -rf "$tmp"
  CRASH_NEW="$n"
  if [ "$n" -gt 0 ]; then
    CRASH_MSG="Sent $n WoW crash report$([ "$n" -gt 1 ] && echo s)."
    log "crashes: sent $n"
  elif [ -z "$CRASH_MSG" ]; then
    if [ "${found:-0}" -gt 0 ]; then CRASH_MSG="No new WoW crash reports."; else CRASH_MSG="No WoW crash reports found."; fi
  fi
}

# Write the page's ticks and tasks into AddOns/WarlockSixty/Board.lua immediately (safe even while
# WoW is running: WoW never overwrites AddOns/ files, so a plain /reload picks them up). When WoW
# is closed, also update WarlockSixtyBoard in SavedVariables/WarlockSixty.lua as a fallback.
board() {
  local f sv_arg board_lua running tmp out
  BOARD_MSG=""
  f="$(newest_saved)"
  running=0
  if wow_running; then running=1; fi
  sv_arg=""
  if [ "$running" -eq 0 ] && [ -n "$f" ]; then sv_arg="$f"; fi
  board_lua=""
  if [ -n "$GAME" ]; then board_lua="$GAME/Interface/AddOns/WarlockSixty/Board.lua"; fi
  if [ -z "$sv_arg" ] && [ -z "$board_lua" ]; then BOARD_MSG="Board: game folder not configured yet."; return 0; fi
  tmp="$(mktemp -d)"
  if ! curl -fsS -m 30 -o "$tmp/checks.json" "$ROOT/checks.json" || ! curl -fsS -m 30 -o "$tmp/custom.json" "$ROOT/custom.json"; then
    log "board: couldn't read the checklist (offline?)"; BOARD_MSG="Board: couldn't reach Firebase."; rm -rf "$tmp"; return 1
  fi
  out="$(python3 - "$sv_arg" "$board_lua" "$tmp/checks.json" "$tmp/custom.json" <<'PY'
import json, os, re, sys, tempfile
sv, board_lua, checks_file, custom_file = sys.argv[1:5]

def load(path):
    try:
        v = json.load(open(path, encoding="utf-8"))
    except Exception:
        return {}
    return v if isinstance(v, dict) else {}

ITEM, CUSTOM, EV = re.compile(r"^[a-z0-9-]{1,40}$"), re.compile(r"^m[a-z0-9]{6,40}$"), re.compile(r"^[a-z0-9:_-]{1,30}$")
num = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)
clean_str = lambda s, n: re.sub(r"[\x00-\x1f\x7f]", " ", s).strip()[:n]
def str_list(v, limit, maxlen, pat=None):
    if isinstance(v, list):
        raw = v
    elif isinstance(v, dict):
        raw = [v[k] for k in sorted((k for k in v if k.isdigit()), key=int)]
    else:
        return []
    out = []
    for entry in raw:
        if not isinstance(entry, str): continue
        s = clean_str(entry, maxlen)
        if not s or (pat and not pat.match(s)): continue
        out.append(s)
        if len(out) >= limit: break
    return out
checks = {}
for k, v in load(checks_file).items():
    if (ITEM.match(k) or CUSTOM.match(k)) and isinstance(v, dict) and isinstance(v.get("d"), bool) and num(v.get("a")) and v["a"] > 0:
        checks[k] = {"d": v["d"], "a": int(v["a"])}
custom = {}
for k, v in load(custom_file).items():
    if CUSTOM.match(k) and isinstance(v, dict) and isinstance(v.get("t"), str) and v.get("s") in ("once", "weekly", "daily"):
        title = clean_str(v["t"], 140)
        if not title: continue
        entry = {"t": title, "s": v["s"], "a": int(v["a"]) if num(v.get("a")) else 0}
        if isinstance(v.get("n"), str):
            note = clean_str(v["n"], 400)
            if note: entry["n"] = note
        ah = str_list(v.get("ah"), 15, 80)
        if ah: entry["ah"] = ah
        w = str_list(v.get("w"), 15, 140)
        if w: entry["w"] = w
        ev = str_list(v.get("ev"), 15, 30, EV)
        if ev: entry["ev"] = ev
        custom[k] = entry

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
    if isinstance(v, list): return "{ " + ", ".join(lua_str(x) for x in v) + " }"
    inner = ind + "\t"
    return "{\n" + "".join("%s[%s] = %s,\n" % (inner, lua_str(k), lua(v[k], inner)) for k in sorted(v)) + ind + "}"

table_lua = lua({"checks": checks, "custom": custom})
changed_any = False

if board_lua:
    addon_src = (
        "-- Synced checklist ticks and custom tasks from the web app (written by sync.sh).\n"
        "local _, ns = ...\n"
        "ns = ns or {}\n"
        "ns.boardLoaded = true\n"
        "ns.board = " + table_lua + "\n"
    )
    os.makedirs(os.path.dirname(board_lua), exist_ok=True)
    old_addon = open(board_lua, encoding="utf-8", errors="replace").read() if os.path.exists(board_lua) else ""
    if addon_src != old_addon:
        fd, tmp_b = tempfile.mkstemp(dir=os.path.dirname(board_lua), prefix=".Board.")
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(addon_src)
        os.chmod(tmp_b, 0o644)
        os.replace(tmp_b, board_lua)
        changed_any = True

if sv and os.path.exists(sv):
    block = "WarlockSixtyBoard = " + table_lua + "\n"
    text = open(sv, encoding="utf-8", errors="surrogateescape").read()
    # Drop the board WoW saved back (or one written earlier), then add the new one at the end.
    # Anchor `^\}[ \t]*$` so 0-indent WoW Forever SavedVariables (`},` at column 0) aren't truncated.
    rest = re.sub(r"(?ms)^WarlockSixtyBoard = (?:nil|\{.*?^\}[ \t]*$)[ \t]*\r?\n?", "", text)
    new = rest.rstrip("\n") + "\n" + block
    if new != text:
        fd, tmp_s = tempfile.mkstemp(dir=os.path.dirname(sv), prefix=".WarlockSixty.")
        with os.fdopen(fd, "w", encoding="utf-8", errors="surrogateescape") as fh:
            fh.write(new)
        os.chmod(tmp_s, os.stat(sv).st_mode & 0o777)
        os.replace(tmp_s, sv)
        changed_any = True

if changed_any:
    print("saved %d ticks, %d tasks" % (len(checks), len(custom)))
else:
    print("same (%d ticks, %d tasks)" % (len(checks), len(custom)))
PY
)"
  rm -rf "$tmp"
  case "$out" in
    saved*)
      [ "$running" -eq 0 ] && [ -n "$f" ] && touch -r "$f" "$CONF/uploaded" 2>/dev/null || true
      log "board: $out"
      if [ "$running" -eq 1 ]; then
        BOARD_MSG="Board: $out (/reload in WoW)."
      else
        BOARD_MSG="Board: $out."
      fi
      ;;
    same*) BOARD_MSG="Board: up to date ($out)." ;;
    *) log "board: FAILED ($out)"; BOARD_MSG="Board: failed ($out)."; return 1 ;;
  esac
}

# Sync Board.lua immediately (even while WoW is running), and if WoW is open also update
# SavedVariables once WoW exits so older sessions pick it up too.
board_soon() {
  board || true
  if ! wow_running; then return 0; fi
  command -v systemd-run >/dev/null 2>&1 || return 0
  systemctl --user stop warlocksixty-board.service >/dev/null 2>&1 || true
  systemd-run --user --quiet --collect --unit=warlocksixty-board "$CONF/sync.sh" board-wait >/dev/null 2>&1 || true
}

board_wait() {
  local i
  for i in $(seq 100); do
    sleep 3
    if ! wow_running; then board; return; fi
  done
}

# Install whatever version.json on the hub lists, when its sha256 differs from what's here.
# Sets UPDATE_MSG to a one-line result for the checklist page.
update() {
  local force="${1:-}" stamp="$CONF/update-checked" tmp addon
  UPDATE_MSG=""
  UPDATE_CHANGED=0
  if [ -z "$force" ] && [ -f "$stamp" ] && [ -n "$(find "$stamp" -mmin -300 2>/dev/null)" ]; then return 0; fi
  touch "$stamp"
  tmp="$(mktemp -d)"
  if ! curl -fsS -m 30 -H "Cache-Control: no-cache" -o "$tmp/version.json" "$SITE/addon/version.json?t=$(date +%s)"; then
    log "update: couldn't reach $SITE"; UPDATE_MSG="Couldn't reach the Birch hub. Is the Deck online?"; rm -rf "$tmp"; return 1
  fi
  addon="$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["addon"])' "$tmp/version.json" 2>/dev/null)"
  python3 - "$tmp/version.json" "$GAME" "$CONF" > "$tmp/plan" <<'PY'
import hashlib, json, os, sys
manifest, game, conf = sys.argv[1:4]
for f in json.load(open(manifest))["files"]:
    if f["to"] == "addon":
        dest = os.path.join(game, "Interface", "AddOns", f["path"].split("addon/", 1)[1])
        # Board.lua is written live by sync.sh; only install the starter stub if missing.
        if f["path"].endswith("/Board.lua") and os.path.exists(dest):
            continue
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
  UPDATE_CHANGED="$changed"
  if [ "$changed" -gt 0 ]; then
    log "update: $changed file(s) updated to addon $addon"
    UPDATE_MSG="Installed addon $addon ($changed file$([ "$changed" -gt 1 ] && echo s)). Restart WoW if it's running."
  else
    UPDATE_MSG="Already up to date: addon $addon."
  fi
  rm -rf "$tmp"
  return 0
}

# Tell the checklist page how an "Update the Deck now" (or installed addon version) went.
report() {
  if python3 - "$1" "$SYNC_VERSION" <<'PY' | curl -fsS -m 30 -X PUT --data-binary @- "$ROOT/deck.json" >/dev/null
import json, sys
print(json.dumps({"at": {".sv": "timestamp"}, "msg": sys.argv[1][:200], "v": sys.argv[2]}))
PY
  then
    local inst
    inst="$(installed_addon)"
    if [ -n "$inst" ]; then printf '%s\n' "$inst" > "$CONF/reported-addon"; fi
  else
    log "report: couldn't reach the checklist"
    return 1
  fi
}

# Report the on-disk TOC version whenever it changes (e.g. after a background or Konsole update),
# so the checklist page doesn't stay stuck on the unloading /reload session's old SavedVariables.
report_installed_if_changed() {
  local inst prev
  inst="$(installed_addon)"
  [ -n "$inst" ] || return 0
  prev="$(cat "$CONF/reported-addon" 2>/dev/null || true)"
  if [ "$inst" != "$prev" ]; then
    report "Deck addon $inst is installed." || true
  fi
}

remote_update() {
  local before after msg inst
  before="$(sha256sum "$CONF/sync.sh" 2>/dev/null)"
  log "update: asked for from the checklist page"
  # Answer straight away, so the page can show the Deck heard the button.
  inst="$(installed_addon)"
  report "Got it: checking the Birch hub for updates.${inst:+ Deck addon $inst is installed.}" || true
  update force
  board_soon
  ensure_units
  msg="${UPDATE_MSG:-Checked for updates.}"
  [ -n "$BOARD_MSG" ] && msg="$msg $BOARD_MSG"
  crashes || true
  [ -n "$CRASH_MSG" ] && msg="$msg $CRASH_MSG"
  report "$msg"
  after="$(sha256sum "$CONF/sync.sh" 2>/dev/null)"
  # A new sync script: restart the listener so it runs the new one (this ends this run too).
  if [ "$before" != "$after" ] && command -v systemctl >/dev/null 2>&1; then
    systemctl --user try-restart --no-block warlocksixty-listen.service >/dev/null 2>&1 || true
  fi
}

# Hold one idle streaming connection to the checklist's "update now" request (Firebase sends
# keep-alives every 30 seconds) and run remote-update when it changes. When the connection drops
# it reconnects by itself within a second or two (backing off to every 30 seconds while the Deck
# is offline), and when the Deck wakes from sleep it drops the dead connection within a few
# seconds instead of waiting it out. A press made while it was disconnected is acted on as soon
# as it reconnects. It exits only if the database refuses it; systemd then starts it again.
listen() {
  [ -n "$KEY" ] && [ -n "$DB" ] || { log "listen: not set up"; sleep 600; return 1; }
  # Populate Board.lua right away on listener start (e.g. immediately after upgrading from sync v5).
  [ -n "$GAME" ] && [ -d "$GAME/Interface/AddOns/WarlockSixty" ] && board >/dev/null 2>&1 || true
  # Send WoW's file again if a new version of this script would send it differently.
  [ -n "$GAME" ] && upload >/dev/null 2>&1 || true
  # The first time (this script just arrived) the page hears how it went, also when there's nothing to send.
  local first=0
  [ -f "$CONF/crashes-sent" ] || first=1
  crashes >/dev/null 2>&1 || true
  if [ "$CRASH_NEW" -gt 0 ] || { [ "$first" -eq 1 ] && [ -n "$CRASH_MSG" ]; }; then
    report "Deck addon $(installed_addon) is installed. $CRASH_MSG" || true
  fi
  python3 - "$ROOT/cmd.json" "$CONF/cmd-seen" "$CONF/sync.sh" <<'PY'
import http.client, json, socket, subprocess, sys, threading, time
from urllib.parse import urljoin, urlsplit
url, seen_file, script = sys.argv[1:4]
try:
    seen = float(open(seen_file).read().strip())
except Exception:
    seen = None  # first start: note what's there, don't act on an old request

class Refused(Exception):
    pass

def asleep():
    # Seconds the Deck has spent suspended since boot: the boot clock counts sleep, the
    # monotonic clock (which socket timeouts use) doesn't.
    try:
        return time.clock_gettime(time.CLOCK_BOOTTIME) - time.monotonic()
    except Exception:
        return 0.0

def connect(target):
    for _ in range(5):
        u = urlsplit(target)
        cls = http.client.HTTPSConnection if u.scheme == "https" else http.client.HTTPConnection
        conn = cls(u.hostname, u.port, timeout=75)
        conn.request("GET", (u.path or "/") + ("?" + u.query if u.query else ""),
                     headers={"Accept": "text/event-stream"})
        sock = conn.sock
        resp = conn.getresponse()
        location = resp.getheader("Location")
        if resp.status in (301, 302, 303, 307, 308) and location:
            conn.close()
            target = urljoin(target, location)
            continue
        if resp.status in (401, 403):
            raise Refused()
        if resp.status != 200:
            conn.close()
            raise OSError("HTTP %d" % resp.status)
        return sock, resp
    raise OSError("too many redirects")

def wake_watch(sock, done):
    slept = asleep()
    while not done.wait(2):
        if asleep() - slept > 3:  # the Deck slept: this connection is dead, drop it now
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except Exception:
                pass
            return

def stream(resp):
    global seen
    heard = False
    event = None
    for raw in resp:
        line = raw.decode("utf-8", "replace").strip()
        if line.startswith("event:"):
            event = line[6:].strip()
            if event in ("cancel", "auth_revoked"):
                raise Refused()
            heard = True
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
        fresh = seen is not None and value > seen
        if seen is None or value > seen:
            seen = value
            # Noted before acting, so a restart in the middle of the update doesn't repeat it.
            open(seen_file, "w").write(str(value))
        if fresh:
            subprocess.run(["bash", script, "remote-update"])
    return heard

delay = 1
while True:
    done = threading.Event()
    heard = False
    try:
        sock, resp = connect(url)
        threading.Thread(target=wake_watch, args=(sock, done), daemon=True).start()
        heard = stream(resp)
    except Refused:
        sys.exit(1)
    except Exception:
        pass
    finally:
        done.set()
    delay = 1 if heard else min(delay * 2, 30)
    time.sleep(delay)
PY
}

# The listener is a systemd user service. This script makes or refreshes its unit, so a Deck set
# up before it existed gets it with its next update.
ensure_units() {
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
  echo "Last log lines:"
  tail -n 10 "$CONF/sync.log" 2>/dev/null
}

case "${1:-auto}" in
  upload) upload; crashes; report_installed_if_changed ;;
  crashes) crashes; echo "$CRASH_MSG" ;;
  update) update force; ensure_units; [ -n "$UPDATE_MSG" ] && { echo "$UPDATE_MSG"; report "$UPDATE_MSG" || true; } ;;
  status) status ;;
  board) board ;;
  board-wait) board_wait ;;
  remote-update) remote_update ;;
  listen) listen ;;
  auto) sleep 3; upload; crashes; board_soon; update; ensure_units; if [ "$UPDATE_CHANGED" -gt 0 ]; then report "$UPDATE_MSG"; else report_installed_if_changed; fi ;;
  *) echo "usage: $0 [upload|update|status|board|crashes]"; exit 2 ;;
esac
