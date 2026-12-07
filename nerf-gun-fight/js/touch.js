(() => {
  window.NERF = window.NERF || {};

  // Twin-stick touch controls for phones and tablets.
  //   Left half of the screen: drag anywhere to move (the stick appears under your thumb).
  //   Right half: drag to aim and fire, or tap to shoot at that spot.
  //   Buttons on the right edge: Dive, Bomb, Reload, Swap.
  // Touch mode switches on at the first touch and off again when a real mouse moves.

  const MOVE_RADIUS = 58; // px of thumb travel for full speed
  const AIM_DEADZONE = 16; // px before a right-side drag starts aiming + firing
  const TAP_MS = 260;
  const ASSIST_RAD = 0.2; // aim assist cone
  const ASSIST_RANGE = 760; // world units

  class TouchControls {
    constructor(game) {
      this.game = game;
      this.active = false;
      this.moveX = 0;
      this.moveY = 0;
      this.firing = false;
      this.move = null; // { id, ox, oy }
      this.aim = null; // { id, ox, oy, x, y, t, dragged }
      this.aimAng = null;
      this.tapShots = 0;

      this.build();
      this.bind();

      const coarseOnly = window.matchMedia
        && window.matchMedia('(pointer: coarse)').matches
        && !window.matchMedia('(any-pointer: fine)').matches;
      if (coarseOnly) this.setActive(true);
    }

    build() {
      const layer = document.createElement('div');
      layer.id = 'touchLayer';
      layer.className = 'touch-layer';
      layer.innerHTML = `
        <div class="stick move-stick"><div class="stick-knob"></div></div>
        <div class="stick aim-stick"><div class="stick-knob"></div></div>
        <div class="touch-btns">
          <button type="button" class="tbtn" data-act="swap" aria-label="Switch blaster">⇄<small>SWAP</small></button>
          <button type="button" class="tbtn" data-act="reload" aria-label="Reload">⟳<small>RELOAD</small></button>
          <button type="button" class="tbtn" data-act="bomb" aria-label="Dart bomb">💥<small>BOMB</small><i class="tcd"></i></button>
          <button type="button" class="tbtn big" data-act="dash" aria-label="Dive roll">»<small>DIVE</small><i class="tcd"></i></button>
        </div>
        <div class="rotate-hint">↻ Turn your phone sideways for a wider view</div>`;
      const app = document.getElementById('app');
      app.insertBefore(layer, document.getElementById('hud'));

      this.layer = layer;
      this.moveEl = layer.querySelector('.move-stick');
      this.aimEl = layer.querySelector('.aim-stick');
      this.btns = {};
      layer.querySelectorAll('.tbtn').forEach((b) => {
        this.btns[b.dataset.act] = b;
      });
    }

    bind() {
      // Any touch turns touch mode on; a real mouse moving turns it off.
      window.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'touch' || e.pointerType === 'pen') this.setActive(true);
      }, true);
      window.addEventListener('pointermove', (e) => {
        if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) this.setActive(false);
      });

      const layer = this.layer;
      layer.addEventListener('pointerdown', (e) => this.onDown(e));
      layer.addEventListener('pointermove', (e) => this.onMove(e));
      layer.addEventListener('pointerup', (e) => this.onUp(e));
      layer.addEventListener('pointercancel', (e) => this.onUp(e, true));
      layer.addEventListener('contextmenu', (e) => e.preventDefault());

      Object.values(this.btns).forEach((b) => {
        b.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.press(b.dataset.act);
          b.classList.add('down');
        });
        const up = () => b.classList.remove('down');
        b.addEventListener('pointerup', up);
        b.addEventListener('pointercancel', up);
        b.addEventListener('pointerleave', up);
      });

      // iOS Safari ignores user-scalable=no for pinch gestures; stop them in-game.
      document.addEventListener('gesturestart', (e) => {
        if (this.game.state === 'playing') e.preventDefault();
      });
      // Lost focus (notification, app switch): drop every finger.
      window.addEventListener('blur', () => this.release());
    }

    setActive(on) {
      if (this.active === on) return;
      this.active = on;
      document.body.classList.toggle('touch', on);
      if (!on) this.release();
      if (this.game.resize) this.game.resize();
    }

    release() {
      this.move = null;
      this.aim = null;
      this.moveX = 0;
      this.moveY = 0;
      this.firing = false;
      this.aimAng = null;
      this.moveEl.classList.remove('on');
      this.aimEl.classList.remove('on');
    }

    onDown(e) {
      if (this.game.state !== 'playing') return;
      e.preventDefault();
      this.game.sound.ensureContext();
      const leftSide = e.clientX < window.innerWidth * 0.45;
      if (leftSide && !this.move) {
        this.move = { id: e.pointerId, ox: e.clientX, oy: e.clientY };
        this.placeStick(this.moveEl, e.clientX, e.clientY);
      } else if (!leftSide && !this.aim) {
        this.aim = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY, t: performance.now(), dragged: false };
        this.placeStick(this.aimEl, e.clientX, e.clientY);
      } else {
        return;
      }
      try { this.layer.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    }

    onMove(e) {
      if (this.move && e.pointerId === this.move.id) {
        e.preventDefault();
        let dx = e.clientX - this.move.ox;
        let dy = e.clientY - this.move.oy;
        const d = Math.hypot(dx, dy);
        // Let the base follow the thumb if it drifts far, like most mobile shooters.
        if (d > MOVE_RADIUS * 1.6) {
          const k = (d - MOVE_RADIUS * 1.6) / d;
          this.move.ox += dx * k;
          this.move.oy += dy * k;
          this.placeStick(this.moveEl, this.move.ox, this.move.oy);
          dx = e.clientX - this.move.ox;
          dy = e.clientY - this.move.oy;
        }
        const len = Math.min(1, Math.hypot(dx, dy) / MOVE_RADIUS);
        const ang = Math.atan2(dy, dx);
        const mag = len < 0.12 ? 0 : len;
        this.moveX = Math.cos(ang) * mag;
        this.moveY = Math.sin(ang) * mag;
        this.knob(this.moveEl, Math.cos(ang) * len * MOVE_RADIUS, Math.sin(ang) * len * MOVE_RADIUS);
      } else if (this.aim && e.pointerId === this.aim.id) {
        e.preventDefault();
        this.aim.x = e.clientX;
        this.aim.y = e.clientY;
        const dx = e.clientX - this.aim.ox;
        const dy = e.clientY - this.aim.oy;
        const d = Math.hypot(dx, dy);
        if (d > AIM_DEADZONE) this.aim.dragged = true;
        if (this.aim.dragged) {
          this.aimAng = Math.atan2(dy, dx);
          this.firing = d > AIM_DEADZONE * 0.6;
        }
        const r = Math.min(d, MOVE_RADIUS);
        this.knob(this.aimEl, d ? (dx / d) * r : 0, d ? (dy / d) * r : 0);
      }
    }

    onUp(e, cancelled) {
      if (this.move && e.pointerId === this.move.id) {
        this.move = null;
        this.moveX = 0;
        this.moveY = 0;
        this.moveEl.classList.remove('on');
      } else if (this.aim && e.pointerId === this.aim.id) {
        const quick = performance.now() - this.aim.t < TAP_MS;
        if (!cancelled && !this.aim.dragged && quick) this.tapShoot(this.aim.x, this.aim.y);
        this.aim = null;
        this.firing = false;
        this.aimEl.classList.remove('on');
      }
    }

    // A quick tap on the right side: turn toward that spot and shoot once
    // (a short burst for automatic blasters).
    tapShoot(sx, sy) {
      const g = this.game;
      const p = g.player;
      if (!p || !p.alive) return;
      const w = g.screenToWorld(sx, sy);
      p.angle = this.assist(Math.atan2(w.y - p.y, w.x - p.x));
      this.aimAng = null;
      if (p.currentWeapon.spec.auto) this.tapShots = 0.16;
      else g.tryPlayerShoot();
    }

    // Called by the game each frame: the angle to face, or null to leave it alone.
    aimAngle() {
      if (this.aimAng === null) return null;
      return this.assist(this.aimAng);
    }

    // Gently pull the aim onto an enemy that is already close to the line of fire.
    assist(ang) {
      const g = this.game;
      const p = g.player;
      if (!p) return ang;
      let best = null;
      let bestScore = Infinity;
      for (let i = 0; i < g.fighters.length; i++) {
        const f = g.fighters[i];
        if (f === p || !f.alive || f.team === p.team) continue;
        const dx = f.x - p.x;
        const dy = f.y - p.y;
        const d = Math.hypot(dx, dy);
        if (d > ASSIST_RANGE) continue;
        let da = Math.atan2(dy, dx) - ang;
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        const cone = ASSIST_RAD + Math.min(0.25, (f.radius || 20) / Math.max(d, 1));
        if (Math.abs(da) > cone) continue;
        const score = Math.abs(da) * 400 + d * 0.2;
        if (score < bestScore) {
          bestScore = score;
          best = da;
        }
      }
      return best === null ? ang : ang + best * 0.7;
    }

    // Extra fire for tap bursts on automatic blasters; called once per frame.
    tick(dt) {
      if (this.tapShots > 0) {
        this.tapShots -= dt;
        return true;
      }
      return false;
    }

    press(act) {
      const g = this.game;
      g.sound.ensureContext();
      const p = g.player;
      if (g.state !== 'playing' || !p || !p.alive) return;
      if (act === 'dash') {
        const dir = g.getPlayerMoveInput();
        g.triggerDash(p, dir.x, dir.y);
      } else if (act === 'bomb') {
        const ang = this.aimAng !== null ? this.assist(this.aimAng) : p.angle;
        g.throwDartBomb(p, p.x + Math.cos(ang) * 300, p.y + Math.sin(ang) * 300);
      } else if (act === 'reload') {
        p.startReload(g.sound);
      } else if (act === 'swap') {
        g.switchPlayerWeapon((p.activeSlot + 1) % p.weapons.length);
      }
    }

    // Cooldown fills on the buttons; called from the HUD update.
    syncHUD(p) {
      if (!this.active || !p) return;
      const set = (btn, frac) => {
        const fill = btn.querySelector('.tcd');
        if (fill) fill.style.transform = `scaleY(${Math.max(0, Math.min(1, frac))})`;
        btn.classList.toggle('cooling', frac > 0);
      };
      set(this.btns.dash, p.dashCooldown / p.dashMaxCooldown);
      set(this.btns.bomb, p.bombCooldown / p.bombMaxCooldown);
      const w = p.currentWeapon;
      this.btns.reload.classList.toggle('hot', !p.isReloading && w.mag <= Math.ceil(w.spec.magSize * 0.25) && w.reserve > 0);
    }

    placeStick(el, x, y) {
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      el.classList.add('on');
      this.knob(el, 0, 0);
    }

    knob(el, x, y) {
      el.firstElementChild.style.transform = `translate(${x}px, ${y}px)`;
    }
  }

  window.NERF.TouchControls = TouchControls;
})();
