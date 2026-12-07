(() => {
  window.NERF = window.NERF || {};

  class GamepadManager {
    constructor() {
      this.activeIndex = null;
      this.lastInputIndex = null;
      this.connectedName = '';
      this.isDualSense = false;
      this.prevButtons = {};
      this.aimOffsetX = 190;
      this.aimOffsetY = 0;
      this.usingGamepadAim = false;
      this.onConnectionChange = null;

      // Buttons have to be polled, but only once the browser reports a controller.
      this.padCount = 0;
      try {
        for (const p of (navigator.getGamepads && navigator.getGamepads()) || []) if (p) this.padCount += 1;
      } catch (err) { this.padCount = 0; }

      window.addEventListener('gamepadconnected', (e) => {
        this.padCount += 1;
        if (this.activeIndex === null) {
          this._selectPad(e.gamepad);
        }
      });

      window.addEventListener('gamepaddisconnected', (e) => {
        this.padCount = Math.max(0, this.padCount - 1);
        if (this.activeIndex === e.gamepad.index) {
          this.activeIndex = null;
          this.lastInputIndex = null;
          this.connectedName = '';
          this.isDualSense = false;
          this.usingGamepadAim = false;
          if (this.onConnectionChange) this.onConnectionChange(null);
        }
      });
    }

    _selectPad(pad) {
      if (!pad) return;
      this.activeIndex = pad.index;
      this.connectedName = pad.id || 'Game Controller';
      this.isDualSense = /dualsense|054c|wireless controller/i.test(this.connectedName);
      if (this.onConnectionChange) {
        this.onConnectionChange({
          name: this.connectedName,
          isDualSense: this.isDualSense,
          mapping: pad.mapping,
        });
      }
    }

    _padHasActivity(pad) {
      if (!pad || !pad.connected) return false;
      if (pad.axes) {
        for (let i = 0; i < Math.min(4, pad.axes.length); i++) {
          if (Math.abs(pad.axes[i]) > 0.28) return true;
        }
      }
      if (pad.buttons) {
        for (let i = 0; i < pad.buttons.length; i++) {
          const b = pad.buttons[i];
          if (b && (b.pressed || b.value > 0.35)) return true;
        }
      }
      return false;
    }

    getActiveGamepad() {
      if (!this.padCount || !navigator.getGamepads) return null;
      const pads = navigator.getGamepads();
      if (!pads) return null;

      // Always prefer whichever connected gamepad actually has live user input right now!
      for (let i = 0; i < pads.length; i++) {
        const p = pads[i];
        if (this._padHasActivity(p)) {
          if (this.activeIndex !== p.index) {
            this._selectPad(p);
          }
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

      for (let i = 0; i < pads.length; i++) {
        const p = pads[i];
        if (p && p.connected && (p.mapping === 'standard' || p.axes.length >= 4)) {
          this._selectPad(p);
          return p;
        }
      }
      return null;
    }

    _deadzone(val, dz = 0.16) {
      if (Math.abs(val) < dz) return 0;
      return (val - Math.sign(val) * dz) / (1 - dz);
    }

    _readButton(pad, idx) {
      const b = pad.buttons && pad.buttons[idx];
      if (!b) return { pressed: false, value: 0 };
      return { pressed: Boolean(b.pressed || b.value > 0.35), value: b.value || (b.pressed ? 1 : 0) };
    }

    poll() {
      const pad = this.getActiveGamepad();
      if (!pad) return null;

      const isStd = pad.mapping === 'standard';
      let lx = this._deadzone(pad.axes[0] || 0, 0.16);
      let ly = this._deadzone(pad.axes[1] || 0, 0.16);
      const lMag = Math.hypot(lx, ly);
      if (lMag > 0.001) {
        const curved = Math.pow(Math.min(1, lMag), 1.35) / lMag;
        lx *= curved;
        ly *= curved;
      }

      let rx = 0;
      let ry = 0;

      if (isStd) {
        rx = this._deadzone(pad.axes[2] || 0, 0.22);
        ry = this._deadzone(pad.axes[3] || 0, 0.22);
      } else {
        rx = this._deadzone(pad.axes[2] || 0, 0.22);
        ry = this._deadzone(pad.axes[5] !== undefined ? pad.axes[5] : (pad.axes[3] || 0), 0.22);
      }

      const btnMap = isStd
        ? {
            cross: 0,
            circle: 1,
            square: 2,
            triangle: 3,
            l1: 4,
            r1: 5,
            l2: 6,
            r2: 7,
            options: 9,
            dpadUp: 12,
            dpadDown: 13,
            dpadLeft: 14,
            dpadRight: 15,
          }
        : {
            square: 0,
            cross: 1,
            circle: 2,
            triangle: 3,
            l1: 4,
            r1: 5,
            l2: 6,
            r2: 7,
            options: 9,
            dpadUp: 12,
            dpadDown: 13,
            dpadLeft: 14,
            dpadRight: 15,
          };

      const state = {};
      const justPressed = {};

      Object.keys(btnMap).forEach((name) => {
        const res = this._readButton(pad, btnMap[name]);
        state[name] = res.pressed;
        const prev = Boolean(this.prevButtons[name]);
        justPressed[name] = res.pressed && !prev;
        this.prevButtons[name] = res.pressed;
      });

      if (!isStd && pad.axes.length >= 5) {
        const l2Axis = (pad.axes[3] + 1) / 2;
        const r2Axis = (pad.axes[4] + 1) / 2;
        if (r2Axis > 0.35) {
          justPressed.r2 = !this.prevButtons._rawR2;
          state.r2 = true;
          this.prevButtons._rawR2 = true;
        } else {
          this.prevButtons._rawR2 = false;
        }
        if (l2Axis > 0.35) {
          justPressed.l2 = !this.prevButtons._rawL2;
          state.l2 = true;
          this.prevButtons._rawL2 = true;
        } else {
          this.prevButtons._rawL2 = false;
        }
      }

      const aimMag = Math.hypot(rx, ry);
      if (aimMag > 0.18) {
        this.usingGamepadAim = true;
        const ang = Math.atan2(ry, rx);
        const dist = 190;
        this.aimOffsetX = Math.cos(ang) * dist;
        this.aimOffsetY = Math.sin(ang) * dist;
      }

      return {
        pad,
        moveX: lx,
        moveY: ly,
        aimX: rx,
        aimY: ry,
        aimMag,
        state,
        justPressed,
      };
    }

    rumble(strong = 0.3, weak = 0.5, duration = 90) {
      const pad = this.getActiveGamepad();
      if (!pad || !pad.vibrationActuator || !pad.vibrationActuator.playEffect) return;
      pad.vibrationActuator.playEffect('dual-rumble', {
        startDelay: 0,
        duration,
        weakMagnitude: Math.min(1, weak),
        strongMagnitude: Math.min(1, strong),
      }).catch(() => {});
    }
  }

  window.NERF.Gamepad = new GamepadManager();
})();
