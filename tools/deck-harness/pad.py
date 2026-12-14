#!/usr/bin/env python3
"""Virtual Xbox 360-style controller through Linux uinput, so Firefox's Gamepad API sees a real pad
(the same kind of evdev device Steam Input's virtual gamepad is on SteamOS).

Usage (as root): pad.py <fifo>
Reads one command per line from the FIFO: A, B, X, Y, START, UP, DOWN, LEFT, RIGHT, QUIT,
optionally followed by how long to hold it in seconds ("A 0.4"; default 0.12).
"""
import os
import sys
import time

from evdev import AbsInfo, UInput, ecodes as e

CAPS = {
    e.EV_KEY: [e.BTN_SOUTH, e.BTN_EAST, e.BTN_NORTH, e.BTN_WEST, e.BTN_TL, e.BTN_TR,
               e.BTN_SELECT, e.BTN_START, e.BTN_MODE, e.BTN_THUMBL, e.BTN_THUMBR],
    e.EV_ABS: [
        (e.ABS_X, AbsInfo(0, -32768, 32767, 16, 128, 0)),
        (e.ABS_Y, AbsInfo(0, -32768, 32767, 16, 128, 0)),
        (e.ABS_RX, AbsInfo(0, -32768, 32767, 16, 128, 0)),
        (e.ABS_RY, AbsInfo(0, -32768, 32767, 16, 128, 0)),
        (e.ABS_Z, AbsInfo(0, 0, 255, 0, 0, 0)),
        (e.ABS_RZ, AbsInfo(0, 0, 255, 0, 0, 0)),
        (e.ABS_HAT0X, AbsInfo(0, -1, 1, 0, 0, 0)),
        (e.ABS_HAT0Y, AbsInfo(0, -1, 1, 0, 0, 0)),
    ],
}
BUTTONS = {"A": e.BTN_SOUTH, "B": e.BTN_EAST, "X": e.BTN_WEST, "Y": e.BTN_NORTH, "START": e.BTN_START}
DPAD = {"UP": (e.ABS_HAT0Y, -1), "DOWN": (e.ABS_HAT0Y, 1), "LEFT": (e.ABS_HAT0X, -1), "RIGHT": (e.ABS_HAT0X, 1)}


def tap(ui, cmd, hold=0.12):
    if cmd in BUTTONS:
        ui.write(e.EV_KEY, BUTTONS[cmd], 1); ui.syn(); time.sleep(hold)
        ui.write(e.EV_KEY, BUTTONS[cmd], 0); ui.syn()
    elif cmd in DPAD:
        axis, value = DPAD[cmd]
        ui.write(e.EV_ABS, axis, value); ui.syn(); time.sleep(hold)
        ui.write(e.EV_ABS, axis, 0); ui.syn()


def main():
    fifo = sys.argv[1]
    ui = UInput(CAPS, name="Microsoft X-Box 360 pad", vendor=0x045E, product=0x028E, version=0x110, bustype=e.BUS_USB)
    # On a Deck the signed-in user reaches input devices through logind's seat ("uaccess").
    # CI runners and WSL have no seat, so open the new nodes up directly.
    time.sleep(0.5)
    os.chmod(ui.device.path, 0o666)
    sysdir = f"/sys/class/input/{os.path.basename(ui.device.path)}/device"
    for name in os.listdir(sysdir):
        if name.startswith("js"):
            os.chmod(f"/dev/input/{name}", 0o666)
    print("pad ready:", ui.device.path, flush=True)
    try:
        while True:
            with open(fifo) as f:
                for line in f:
                    parts = line.strip().upper().split()
                    if not parts:
                        continue
                    if parts[0] == "QUIT":
                        return
                    hold = float(parts[1]) if len(parts) > 1 else 0.12
                    tap(ui, parts[0], hold)
                    print("pad:", parts[0], hold, flush=True)
    finally:
        ui.close()


if __name__ == "__main__":
    main()
