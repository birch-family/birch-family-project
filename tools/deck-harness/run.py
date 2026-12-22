#!/usr/bin/env python3
"""Deck Firefox harness: walk a page-to-page journey the way Gaming Mode does, and fail on a crash.

Launches Flathub Firefox with the exact Exec= flags from game-checks/src/shortcut.js (plus
--marionette so it can be driven), in --kiosk mode on a 1280x800 X11-only display (Gaming Mode
shows apps through gamescope's Xwayland). Then it presses a link either with a click or with a
virtual Xbox pad (D-pad toward the link, then A), and checks Firefox survived, wrote no crash
dump, reached the expected page and still responds.

  run.py --base http://127.0.0.1:8765/ --journey checks-to-hub --how pad [--exec shortcut|plain]

Prints one JSON result line and exits 0 on pass, 1 on fail.
Not covered: gamescope itself and the Deck's GPU (gamescope can't run without a DRM GPU).
"""
import argparse
import glob
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import time

from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.firefox.service import Service

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
OUT = os.environ.get("DECK_HARNESS_OUT", os.path.join(HERE, ".out"))
GECKODRIVER = os.environ.get("GECKODRIVER", os.path.expanduser("~/.cache/deck-harness/bin/geckodriver"))
FF_DATA = os.path.expanduser("~/.var/app/org.mozilla.firefox")
FIFO = "/tmp/deck-harness-pad.fifo"
FOCUS = ".gp-focus"

HUB_READY = "return !!document.querySelector('main .card-link') && document.readyState === 'complete'"
JOURNEYS = {
    # "← Family Hub" from the checklist (sample progress, so no database is needed).
    "checks-to-hub": {
        "start": "game-checks/?demo",
        "ready": "return !!document.querySelector('a.back') && document.readyState === 'complete'",
        "target": "a.back",
        "arrived": HUB_READY,
        "settle": 8,
    },
    # Refresh on a page that's already the live version must not leave it (window.__stayed survives).
    "checks-refresh": {
        "start": "game-checks/?demo",
        "ready": """
            const b = document.querySelector('#refreshBtn');
            if (!b || document.readyState !== 'complete') return false;
            if (!window.__stayed) { // "Up to date" only shows for a moment, so it's noted when it does
                window.__stayed = true;
                new MutationObserver(() => { if (b.textContent.includes('Up to date')) window.__upToDate = true; })
                    .observe(b, { childList: true, characterData: true, subtree: true });
            }
            return true;""",
        "via": "a.stat[href='#daily']",  # the first card ("Today"): from the others the D-pad skips the button's row
        "target": "#refreshBtn",
        "arrived": "return window.__stayed === true && window.__upToDate === true",
        "settle": 4,
    },
    # There and back again, many times: to the hub by the link, back with the browser's Back, and a
    # reload. With "pad" the controller is awake throughout, so each page is left while it's in use.
    "checks-there-and-back": {
        "start": "game-checks/?demo",
        "ready": "return !!document.querySelector('a.back') && document.readyState === 'complete'",
        "loops": 10,
        "target": "a.back",
        "arrived": HUB_READY,
        "settle": 4,
    },
    # Launching Open Roadster from the hub (3D; software rendering here, so give it time).
    "hub-to-roadster": {
        "start": "",
        "ready": HUB_READY,
        "target": 'a.card-link[href="open-roadster/"]',
        "arrived": "return location.pathname.endsWith('/open-roadster/') && !!document.querySelector('a.chip.hub') && document.readyState === 'complete'",
        "settle": 20,
    },
    # Back to the hub from Open Roadster.
    "roadster-to-hub": {
        "start": "open-roadster/",
        "ready": "return !!document.querySelector('a.chip.hub') && document.readyState === 'complete'",
        "target": "a.chip.hub",
        "arrived": HUB_READY,
        "settle": 8,
    },
    # Launching Pinball from the hub (3D; software rendering here, so give it time).
    "hub-to-pinball": {
        "start": "",
        "ready": HUB_READY,
        "target": 'a.card-link[href="pinball/"]',
        "arrived": "return location.pathname.endsWith('/pinball/') && !!document.querySelector('a.chip.hub') && document.readyState === 'complete'",
        "settle": 20,
    },
    # Back to the hub from Pinball (after 3D table + WebGL load).
    "pinball-to-hub": {
        "start": "pinball/",
        "ready": "return !!document.querySelector('a.chip.hub') && document.readyState === 'complete'",
        "target": "a.chip.hub",
        "arrived": HUB_READY,
        "settle": 8,
    },
}


def shortcut_args():
    """The flatpak command line the Steam shortcut runs, read from shortcut.js (URL left off)."""
    src = open(os.path.join(REPO, "game-checks", "src", "shortcut.js"), encoding="utf-8").read()
    m = re.search(r"`Exec=([^`]*?)\$\{cleanUrl\}`", src)
    if not m:
        sys.exit("could not find the Exec= line in game-checks/src/shortcut.js")
    args = shlex.split(m.group(1))
    if "--kiosk" not in args:
        sys.exit("shortcut Exec= has no --kiosk; update tools/deck-harness/run.py")
    return args


def firefox_cmd(exec_kind, url):
    if exec_kind == "plain":
        args = ["/usr/bin/flatpak", "run", "org.mozilla.firefox", "--kiosk"]
    else:
        args = shortcut_args()
    i = args.index("--kiosk")
    return args[:i] + ["--marionette"] + args[i:] + [url]


def dumps():
    return set(glob.glob(f"{FF_DATA}/**/*.dmp", recursive=True))


def firefox_running():
    ps = subprocess.run(["flatpak", "ps", "--columns=application"], capture_output=True, text=True).stdout
    return "org.mozilla.firefox" in ps


def kill_firefox():
    """Stop Firefox and wait until it is really gone: a launch while the last one is still closing
    just hands the URL to that instance and exits."""
    subprocess.run(["flatpak", "kill", "org.mozilla.firefox"], capture_output=True)
    for _ in range(40):
        if not firefox_running():
            break
        time.sleep(0.5)
    time.sleep(1)
    if not firefox_running():
        # A killed Firefox leaves its profile lock behind. Flatpak restarts PIDs inside the sandbox,
        # so the next launch can think the old PID is alive, hand off to "it" and exit 0.
        for lock in glob.glob(f"{FF_DATA}/**/firefox/*/lock", recursive=True) + glob.glob(f"{FF_DATA}/**/firefox/*/.parentlock", recursive=True):
            try:
                os.remove(lock)
            except OSError:
                pass
        # Test the files on disk, not what an earlier run cached (some pages have no ?v= buster).
        for cache in glob.glob(f"{FF_DATA}/cache/mozilla/firefox/*/cache2"):
            shutil.rmtree(cache, ignore_errors=True)


def js(drv, script, *args):
    try:
        return drv.execute_script(script, *args)
    except Exception:
        return None


def steer_pad(drv, send, target, result, arrived, via=None):
    """Press the D-pad toward the target like a person would, then A. Returns True once pressed.

    Pages read the pad once per drawn frame, and software rendering here can be far slower than
    the Deck's GPU, so each press is held for at least two frames (a Deck press is ~100 ms).
    """
    drv.set_script_timeout(15)
    fps = drv.execute_async_script("""
        const done = arguments[arguments.length - 1]; let n = 0; const t0 = performance.now();
        (function f() { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else done(n * 1000 / (performance.now() - t0)); })();
    """)
    result["fps"] = round(fps or 0, 1)
    hold = min(1.5, max(0.12, 3.0 / max(fps or 1, 1)))
    result["press_hold_s"] = round(hold, 2)
    raw_send = send
    send = lambda c: raw_send(f"{c} {hold:.2f}")
    send("A")  # the first press wakes controller focus without activating anything
    time.sleep(0.6 + hold)
    for presses in range(40):
        state = js(drv, """
            const f = document.querySelector(arguments[0]), t = document.querySelector(arguments[1]);
            if (!t) return {missing: true};
            if (!f) return {none: true};
            if (f === t || f.matches(arguments[1])) return {on: true};
            const a = f.getBoundingClientRect(), b = t.getBoundingClientRect();
            return {dx: (b.left + b.width / 2) - (a.left + a.width / 2), dy: (b.top + b.height / 2) - (a.top + a.height / 2)};
        """, FOCUS, via or target) or {}
        if state.get("missing"):
            result["error"] = f"target {target} not on the page"
            return False
        if state.get("on") and via:
            via = None  # at the waypoint: from here to the target
            continue
        if state.get("on"):
            result["pad_presses"] = presses
            drv.save_screenshot(f"{OUT}/{result['tag']}-2-highlighted.png")
            here = drv.current_url
            # At a few frames per second a press can still slip between reads, so press A again
            # (up to 3 times) if the page hasn't started to change; the count is reported.
            for n in range(1, 4):
                send("A")
                result["a_presses"] = n
                end = time.time() + 6
                while time.time() < end:
                    if js(drv, "return location.href") not in (here, None) or js(drv, arrived):
                        return True
                    time.sleep(0.3)
            return True
        if state.get("none"):
            send("A"); time.sleep(0.6 + hold); continue
        dx, dy = state["dx"], state["dy"]
        send(("DOWN" if dy > 0 else "UP") if abs(dy) > 12 else ("RIGHT" if dx > 0 else "LEFT"))
        time.sleep(0.35 + hold)
    result["error"] = "controller highlight never reached the target"
    return False


def wait_for(drv, script, seconds):
    end = time.time() + seconds
    while time.time() < end:
        if js(drv, script):
            return True
        time.sleep(0.5)
    return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True, help="site root, e.g. http://127.0.0.1:8765/")
    ap.add_argument("--journey", choices=sorted(JOURNEYS), required=True)
    ap.add_argument("--how", choices=["click", "pad"], required=True)
    ap.add_argument("--exec", dest="exec_kind", choices=["shortcut", "plain"], default="shortcut")
    a = ap.parse_args()
    j = JOURNEYS[a.journey]
    tag = f"{a.journey}-{a.how}-{a.exec_kind}"
    os.makedirs(OUT, exist_ok=True)
    url = a.base.rstrip("/") + "/" + j["start"]
    result = {"tag": tag, "pass": False, "cmd": " ".join(firefox_cmd(a.exec_kind, url))}

    kill_firefox()
    before = dumps()
    env = dict(os.environ)
    env.pop("WAYLAND_DISPLAY", None)  # Gaming Mode hands apps an X11 display only
    hidden = []
    rd = env.get("XDG_RUNTIME_DIR", "")
    for name in ("wayland-0", "wayland-0.lock"):  # WSLg leaves a Wayland socket here; hide it
        p = os.path.join(rd, name) if rd else ""
        if p and os.path.lexists(p):
            os.rename(p, p + ".hidden"); hidden.append(p)
    xvfb = None
    if not env.get("DECK_HARNESS_DISPLAY"):
        # X servers need /tmp/.X11-unix to be sticky and world-writable (1777); WSL sometimes
        # recreates it as 777, and then Xvfb can't make its socket.
        xdir_ok = os.path.isdir("/tmp/.X11-unix") and (os.stat("/tmp/.X11-unix").st_mode & 0o7777) == 0o1777
        if not xdir_ok:
            subprocess.run(["sudo", "sh", "-c", "mkdir -p /tmp/.X11-unix && chmod 1777 /tmp/.X11-unix"], check=False)
        xvfb = subprocess.Popen(["Xvfb", ":99", "-screen", "0", "1280x800x24", "-nolisten", "tcp"],
                                stdout=open(f"{OUT}/{tag}-xvfb.log", "w"), stderr=subprocess.STDOUT)
        for _ in range(20):
            if os.path.exists("/tmp/.X11-unix/X99"):
                break
            time.sleep(0.25)
        else:
            result["error"] = "the virtual display (Xvfb :99) did not start; see the -xvfb.log"
            xvfb.terminate()
            for p in hidden:
                os.rename(p + ".hidden", p)
            return result
    env["DISPLAY"] = env.get("DECK_HARNESS_DISPLAY", ":99")

    pad = None
    if a.how == "pad":
        if os.path.exists(FIFO):
            os.remove(FIFO)
        os.mkfifo(FIFO)
        pad = subprocess.Popen(["sudo", "/usr/bin/python3", os.path.join(HERE, "pad.py"), FIFO],
                               stdout=open(f"{OUT}/{tag}-pad.log", "w"), stderr=subprocess.STDOUT)
        time.sleep(1.5)
    send = lambda c: open(FIFO, "w").write(c + "\n")

    ff = subprocess.Popen(firefox_cmd(a.exec_kind, url), env=env, start_new_session=True,
                          stdout=open(f"{OUT}/{tag}-firefox.log", "w"), stderr=subprocess.STDOUT)
    drv = None
    try:
        for _ in range(90):
            if ff.poll() is not None:
                break
            try:
                drv = webdriver.Firefox(service=Service(executable_path=GECKODRIVER,
                                                        service_args=["--connect-existing", "--marionette-port", "2828"]))
                break
            except Exception:
                time.sleep(1)
        if not drv:
            result["error"] = f"Firefox did not start (exit {ff.poll()})"
            return result
        drv.set_script_timeout(10)
        if not wait_for(drv, j["ready"], 45):
            result["error"] = f"start page not ready: {drv.current_url}"
            drv.save_screenshot(f"{OUT}/{tag}-1-start.png")
            return result
        time.sleep(1.5)
        drv.save_screenshot(f"{OUT}/{tag}-1-start.png")

        if j.get("loops"):
            if a.how == "pad":
                for _ in range(3):
                    send("A 0.4")
                    time.sleep(0.6)
                result["pad_awake"] = bool(js(drv, "return !!document.querySelector(arguments[0])", FOCUS))
                if not result["pad_awake"]:
                    result["error"] = "the page never saw the controller"
                    return result
            for n in range(j["loops"]):
                result["loop"] = n + 1
                steps = [
                    ("link", lambda: js(drv, "document.querySelector(arguments[0]).click()", j["target"]), HUB_READY),
                    ("back", drv.back, j["ready"]),
                    ("reload", drv.refresh, j["ready"]),
                ]
                for what, go, there in steps:
                    go()
                    if a.how == "pad":
                        send("DOWN 0.2")  # in use while the page changes
                    if ff.poll() is not None or not wait_for(drv, there, 30):
                        result["error"] = f"stuck or closed after {what}, round {n + 1}"
                        return result
            drv.refresh()  # a fresh page, where the pad run's first press only wakes the highlight
            wait_for(drv, j["ready"], 30)
            time.sleep(1.5)
        if a.how == "click":
            try:
                drv.find_element(By.CSS_SELECTOR, j["target"]).click()
            except Exception as ex:  # e.g. another element covers the link, so a tap would miss it
                result["error"] = "click/tap could not reach the link: " + str(ex).splitlines()[0][:200]
                return result
        elif not steer_pad(drv, send, j["target"], result, j["arrived"], j.get("via")):
            return result

        arrived = False
        end = time.time() + 30
        while time.time() < end and ff.poll() is None:
            if js(drv, j["arrived"]):
                arrived = True
                break
            time.sleep(0.5)
        # Stay a while on the new page: a crash can come after it first paints.
        settle_end = time.time() + j["settle"]
        while arrived and time.time() < settle_end and ff.poll() is None:
            time.sleep(0.5)
        result["firefox_alive"] = ff.poll() is None
        if not result["firefox_alive"]:
            result["error"] = f"Firefox exited ({ff.returncode})"
            return result
        result["end_url"] = drv.current_url
        result["responsive"] = js(drv, "return document.readyState") == "complete"
        drv.save_screenshot(f"{OUT}/{tag}-3-after.png")
        if not arrived:
            result["error"] = f"did not reach the expected page (at {drv.current_url})"
        elif not result["responsive"]:
            result["error"] = "page stopped responding after the navigation"
        elif result["end_url"].startswith("about:"):
            result["error"] = f"tab ended on {result['end_url']}"
        return result
    finally:
        result["new_crash_dumps"] = sorted(os.path.basename(d) for d in dumps() - before)
        if result["new_crash_dumps"] and "error" not in result:
            result["error"] = "Firefox wrote a crash dump"
        result["pass"] = "error" not in result
        try:
            if drv:
                drv.quit()
        except Exception:
            pass
        kill_firefox()
        for p in hidden:
            os.rename(p + ".hidden", p)
        if xvfb:
            xvfb.terminate()
        if pad:
            try:
                send("QUIT")
            except Exception:
                pass
            pad.wait(timeout=5)


if __name__ == "__main__":
    r = main()
    print(json.dumps(r))
    with open(f"{OUT}/{r['tag']}.json", "w") as f:
        json.dump(r, f, indent=1)
    sys.exit(0 if r["pass"] else 1)
