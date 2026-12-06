/**
 * Gamepad manager supporting PS5 DualSense and standard gamepads.
 * - L2 / R2 (triggers) and L1 / R1 (bumpers): Left & Right Flippers
 * - Cross (X), D-Pad Down, or Stick Down: Pull & Release Plunger
 * - D-Pad Up or Triangle: Nudge Table
 * - D-Pad Left / Right on Start screen: Switch between the 10 Pinball Machines
 * - Options / Start: Pause / Resume
 */
export class PinballGamepad {
  constructor() {
    this.activeIndex = null;
    this.lastInputIndex = null;
    this.connectedName = '';
    this.isDualSense = false;
    this.prevButtons = {};

    if (typeof window !== 'undefined') {
      window.addEventListener('gamepadconnected', (e) => {
        if (this.activeIndex === null) {
          this._selectPad(e.gamepad);
        }
      });
      window.addEventListener('gamepaddisconnected', (e) => {
        if (this.activeIndex === e.gamepad.index) {
          this.activeIndex = null;
          this.lastInputIndex = null;
          this.connectedName = '';
          this.isDualSense = false;
        }
      });
    }
  }

  _selectPad(pad) {
    if (!pad) return;
    this.activeIndex = pad.index;
    this.connectedName = pad.id || 'Controller';
    this.isDualSense = /dualsense|054c|wireless controller|ps5/i.test(this.connectedName);
  }

  _padHasActivity(pad) {
    if (!pad || !pad.connected) return false;
    if (pad.axes) {
      for (let i = 0; i < Math.min(4, pad.axes.length); i += 1) {
        if (Math.abs(pad.axes[i]) > 0.28) return true;
      }
    }
    if (pad.buttons) {
      for (let i = 0; i < pad.buttons.length; i += 1) {
        const b = pad.buttons[i];
        if (b && (b.pressed || b.value > 0.25)) return true;
      }
    }
    return false;
  }

  _getActivePad() {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    if (!pads) return null;

    // Prefer whichever connected pad currently has live button/axis input
    for (let i = 0; i < pads.length; i += 1) {
      const p = pads[i];
      if (this._padHasActivity(p)) {
        if (this.activeIndex !== p.index) this._selectPad(p);
        this.lastInputIndex = p.index;
        return p;
      }
    }

    if (this.lastInputIndex !== null && pads[this.lastInputIndex] && pads[this.lastInputIndex].connected) {
      return pads[this.lastInputIndex];
    }
    if (this.activeIndex !== null && pads[this.activeIndex] && pads[this.activeIndex].connected) {
      return pads[this.activeIndex];
    }

    for (let i = 0; i < pads.length; i += 1) {
      const p = pads[i];
      if (p && p.connected && (p.mapping === 'standard' || (p.axes && p.axes.length >= 4))) {
        this._selectPad(p);
        return p;
      }
    }
    return null;
  }

  _readButton(pad, idx, threshold = 0.2) {
    const b = pad.buttons && pad.buttons[idx];
    if (!b) return false;
    return Boolean(b.pressed || b.value > threshold);
  }

  _justPressed(key, isDown) {
    const prev = Boolean(this.prevButtons[key]);
    this.prevButtons[key] = isDown;
    return isDown && !prev;
  }

  poll() {
    const pad = this._getActivePad();
    if (!pad) {
      return {
        connected: false,
        isDualSense: false,
        name: '',
        left: false,
        right: false,
        plunger: false,
        nudgeJustPressed: false,
        nudgeDirX: 0,
        pauseJustPressed: false,
        startJustPressed: false,
        prevTableJustPressed: false,
        nextTableJustPressed: false,
      };
    }

    const isStd = pad.mapping === 'standard';

    // L2 (6) and R2 (7) triggers + L1 (4) / R1 (5) bumpers
    let l2 = this._readButton(pad, 6, 0.18);
    let r2 = this._readButton(pad, 7, 0.18);

    // Fallback for raw non-standard DualSense axis trigger mapping
    if (!isStd && pad.axes && pad.axes.length >= 5) {
      const l2Axis = (pad.axes[3] + 1) / 2;
      const r2Axis = (pad.axes[4] + 1) / 2;
      if (l2Axis > 0.22) l2 = true;
      if (r2Axis > 0.22) r2 = true;
    }

    const l1 = this._readButton(pad, 4);
    const r1 = this._readButton(pad, 5);

    const crossIdx = isStd ? 0 : 1;
    const circleIdx = isStd ? 1 : 2;
    const triangleIdx = 3;

    const cross = this._readButton(pad, crossIdx);
    const circle = this._readButton(pad, circleIdx);
    const triangle = this._readButton(pad, triangleIdx);
    const dpadUp = this._readButton(pad, 12);
    const dpadDown = this._readButton(pad, 13);
    const dpadLeft = this._readButton(pad, 14);
    const dpadRight = this._readButton(pad, 15);
    const options = this._readButton(pad, 9);

    const stickDown =
      (pad.axes && pad.axes[1] > 0.5) ||
      (isStd && pad.axes && pad.axes[3] > 0.5);

    const plunger = cross || circle || dpadDown || stickDown;

    const nudgeUp = this._justPressed('nudgeUp', dpadUp || triangle);
    const nudgeLeft = this._justPressed('nudgeLeft', dpadLeft);
    const nudgeRight = this._justPressed('nudgeRight', dpadRight);

    const pauseJustPressed = this._justPressed('options', options);
    const startJustPressed = this._justPressed('start', cross || options);
    const prevTableJustPressed = this._justPressed('prevTable', dpadLeft || l1);
    const nextTableJustPressed = this._justPressed('nextTable', dpadRight || r1);

    let nudgeDirX = 0;
    if (nudgeLeft) nudgeDirX = -1;
    else if (nudgeRight) nudgeDirX = 1;

    return {
      connected: true,
      isDualSense: this.isDualSense,
      name: this.connectedName,
      left: l2 || l1,
      right: r2 || r1,
      plunger,
      nudgeJustPressed: nudgeUp || nudgeLeft || nudgeRight,
      nudgeDirX,
      pauseJustPressed,
      startJustPressed,
      prevTableJustPressed,
      nextTableJustPressed,
    };
  }
}
