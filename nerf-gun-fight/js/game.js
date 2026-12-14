(() => {
  window.NERF = window.NERF || {};

  class NerfGame {
    constructor() {
      this.canvas = document.getElementById('gameCanvas');
      this.renderer = new window.NERF.Renderer(this.canvas);
      this.sound = window.NERF.Sound;
      this.gamepad = window.NERF.Gamepad;

      this.padInput = null;
      this.gamepad.onConnectionChange = (info) => this.updateGamepadBadge(info);

      this.state = 'menu'; // menu | playing | paused | gameover
      this.selectedMode = 'squad';
      this.selectedMap = 'livingroom';
      this.selectedDiff = 'normal';
      this.inputMode = 'auto'; // auto | controller | mouse
      this.controllerActive = false;

      this.time = 0;
      this.matchTimer = 120;
      this.waveNumber = 1;
      this.waveTransitionTimer = 0;
      this.scoreLimit = 15;
      this.blueScore = 0;
      this.orangeScore = 0;

      this.camX = window.NERF.CONSTANTS.WORLD_W / 2;
      this.camY = window.NERF.CONSTANTS.WORLD_H / 2;
      this.shake = 0;

      this.keys = {};
      this.mouseDown = false;
      this.mouseScreenX = window.innerWidth / 2;
      this.mouseScreenY = window.innerHeight / 2;

      this.mapConfig = null;
      this.diffConfig = null;
      this.obstacles = [];
      this.forts = [];
      this.zones = [];
      this.tripleCapTeam = null;
      this.zoneBarEl = document.getElementById('zoneBar');
      this.zonePillEls = [];
      this.fighters = [];
      this.player = null;
      this.darts = [];
      this.floorDarts = [];
      this.bombs = [];
      this.pickups = [];
      this.particles = [];
      this.floatingTexts = [];
      this.pickupSpawnTimer = 4;

      this.resize();
      this.bindUI();
      this.bindInput();
      this.initMenuNav();
      if (window.NERF.TouchControls) this.touch = new window.NERF.TouchControls(this);
      this._needsIdleRender = true;

      this.lastTime = performance.now();
      this._leaving = false;
      this._rafId = requestAnimationFrame((t) => this.loop(t));
      const stopLoop = () => {
        this._leaving = true;
        if (this._rafId) { cancelAnimationFrame(this._rafId); this._rafId = 0; }
      };
      const teardown = () => {
        stopLoop();
        this.menuNav?.destroy();
        this.sound?.close?.();
      };
      if (window.BirchPageNav && typeof window.BirchPageNav.registerPageCleanup === 'function') {
        window.BirchPageNav.registerPageCleanup(teardown);
      } else {
        window.addEventListener('pagehide', teardown);
        window.addEventListener('beforeunload', teardown);
      }
      window.addEventListener('pageshow', (e) => {
        if (e && e.persisted && this._leaving) {
          this._leaving = false;
          this.lastTime = performance.now();
          if (!this._rafId) this._rafId = requestAnimationFrame((t) => this.loop(t));
        }
      });
    }

    bindUI() {
      // Option pills
      document.querySelectorAll('#modeOptions .pill').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('#modeOptions .pill').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          this.selectedMode = btn.dataset.mode;
        });
      });

      document.querySelectorAll('#mapOptions .pill').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('#mapOptions .pill').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          this.selectedMap = btn.dataset.map;
        });
      });

      document.querySelectorAll('#diffOptions .pill').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('#diffOptions .pill').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          this.selectedDiff = btn.dataset.diff;
        });
      });

      document.querySelectorAll('#inputModeOptions .pill').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.setInputMode(btn.dataset.input);
        });
      });

      document.getElementById('hudPadBadge').addEventListener('click', () => {
        if (this.isControllerOnlyActive()) {
          this.setInputMode('mouse');
        } else {
          this.setInputMode('controller');
        }
      });

      document.getElementById('startBtn').addEventListener('click', () => this.startMatch());
      document.getElementById('resumeBtn').addEventListener('click', () => this.togglePause(false));
      document.getElementById('restartBtn').addEventListener('click', () => this.startMatch());
      document.getElementById('playAgainBtn').addEventListener('click', () => this.startMatch());
      document.getElementById('quitBtn').addEventListener('click', () => this.showMenu());
      document.getElementById('menuBtn').addEventListener('click', () => this.showMenu());

      document.getElementById('pauseBtn').addEventListener('click', () => {
        if (this.state === 'playing' || this.state === 'paused') {
          this.togglePause();
        }
      });

      document.getElementById('muteBtn').addEventListener('click', () => {
        const muted = this.sound.toggleMute();
        document.getElementById('muteBtn').textContent = muted ? '🔇' : '🔊';
      });

      const quickJoinBtn = document.getElementById('quickJoinBtn');
      const quickJoinCode = document.getElementById('quickJoinCode');
      if (quickJoinBtn && quickJoinCode) {
        const goJoin = () => {
          const code = quickJoinCode.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
          const ver = String(window.NERF.VERSION || '').replace(/^v/i, '');
          const qs = new URLSearchParams();
          if (code) qs.set('room', code);
          if (ver) qs.set('v', ver);
          const query = qs.toString();
          const dest = query ? `play.html?${query}` : 'play.html';
          if (window.BirchPageNav && typeof window.BirchPageNav.navigateSafely === 'function') {
            window.BirchPageNav.navigateSafely(dest);
          } else {
            this._leaving = true;
            if (this._rafId) { cancelAnimationFrame(this._rafId); this._rafId = 0; }
            this.menuNav?.destroy();
            this.sound?.close?.();
            setTimeout(() => { location.href = dest; }, 80);
          }
        };
        quickJoinCode.addEventListener('input', () => {
          quickJoinCode.value = quickJoinCode.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
        });
        quickJoinCode.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') goJoin();
        });
        quickJoinBtn.addEventListener('click', goJoin);
      }
    }

    bindInput() {
      window.addEventListener('resize', () => this.resize());

      // Phones: rotating, the URL bar sliding, or switching apps all need care.
      window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 150));
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.state === 'playing') this.togglePause(true);
      });

      window.addEventListener('keydown', (e) => {
        const code = e.code;
        this.keys[code] = true;

        if (code === 'KeyM') {
          const muted = this.sound.toggleMute();
          document.getElementById('muteBtn').textContent = muted ? '🔇' : '🔊';
        }

        if (code === 'Tab' && this.state === 'playing') {
          e.preventDefault();
          this.setInputMode(this.isControllerOnlyActive() ? 'mouse' : 'controller');
          return;
        }

        if (code === 'Escape' || code === 'KeyP') {
          if (this.state === 'playing' || this.state === 'paused') {
            this.togglePause();
          }
          return;
        }

        if (this.state !== 'playing' || !this.player || !this.player.alive) return;

        if (code === 'Digit1') this.switchPlayerWeapon(0);
        else if (code === 'Digit2') this.switchPlayerWeapon(1);
        else if (code === 'Digit3') this.switchPlayerWeapon(2);
        else if (code === 'Digit4') this.switchPlayerWeapon(3);
        else if (code === 'KeyR') this.player.startReload(this.sound);
        else if (code === 'Space' || code === 'ShiftLeft') {
          e.preventDefault();
          const dir = this.getPlayerMoveInput();
          this.triggerDash(this.player, dir.x, dir.y);
        } else if (code === 'KeyE' || code === 'KeyQ') {
          const worldTarget = this.screenToWorld(this.mouseScreenX, this.mouseScreenY);
          this.throwDartBomb(this.player, worldTarget.x, worldTarget.y);
        }
      });

      window.addEventListener('keyup', (e) => {
        this.keys[e.code] = false;
      });

      this.canvas.addEventListener('mousemove', (e) => {
        if (this.state === 'playing' && this.isControllerOnlyActive()) return;
        this.mouseScreenX = e.clientX;
        this.mouseScreenY = e.clientY;
        if (this.gamepad) this.gamepad.usingGamepadAim = false;
      });

      this.canvas.addEventListener('mousedown', (e) => {
        if (this.state !== 'playing') return;
        if (this.isControllerOnlyActive()) return;
        this.sound.ensureContext();
        if (e.button === 0) {
          this.mouseDown = true;
          if (this.player && this.player.alive && !this.player.currentWeapon.spec.auto) {
            this.tryPlayerShoot();
          }
        } else if (e.button === 2) {
          if (this.player && this.player.alive) {
            const worldTarget = this.screenToWorld(e.clientX, e.clientY);
            this.throwDartBomb(this.player, worldTarget.x, worldTarget.y);
          }
        }
      });

      window.addEventListener('mouseup', (e) => {
        if (e.button === 0) this.mouseDown = false;
      });

      this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

      this.canvas.addEventListener('wheel', (e) => {
        if (this.state !== 'playing' || !this.player || !this.player.alive) return;
        if (this.isControllerOnlyActive()) return;
        const delta = e.deltaY > 0 ? 1 : -1;
        const next = (this.player.activeSlot + delta + this.player.weapons.length) % this.player.weapons.length;
        this.switchPlayerWeapon(next);
      }, { passive: true });
    }

    resize() {
      // Size the canvas within a sane pixel budget so 4K/Retina screens stay locked at 60 fps.
      const cssW = Math.max(1, window.innerWidth);
      const cssH = Math.max(1, window.innerHeight);
      let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const maxPixels = 1600000;
      if (cssW * cssH * dpr * dpr > maxPixels) {
        dpr = Math.max(0.65, Math.sqrt(maxPixels / (cssW * cssH)));
      }
      const zoom = Math.max(0.5, Math.min(1, cssW / 1100, cssH / 640));
      this.canvas.width = Math.round(cssW * dpr);
      this.canvas.height = Math.round(cssH * dpr);
      this.canvas.style.width = `${cssW}px`;
      this.canvas.style.height = `${cssH}px`;
      this.view = { dpr, cssW, cssH, zoom, w: cssW / zoom, h: cssH / zoom };
      this._needsIdleRender = true;
    }

    screenToWorld(sx, sy) {
      const v = this.view;
      return {
        x: sx / v.zoom - v.w / 2 + this.camX,
        y: sy / v.zoom - v.h / 2 + this.camY,
      };
    }

    worldToScreen(wx, wy) {
      const v = this.view;
      return {
        x: (wx - this.camX + v.w / 2) * v.zoom,
        y: (wy - this.camY + v.h / 2) * v.zoom,
      };
    }

    setInputMode(mode) {
      this.inputMode = mode;
      document.querySelectorAll('#inputModeOptions .pill').forEach((b) => {
        b.classList.toggle('active', b.dataset.input === mode);
      });
      if (mode === 'controller') {
        this.controllerActive = true;
        this.mouseDown = false;
        if (this.gamepad) this.gamepad.usingGamepadAim = true;
      } else if (mode === 'mouse') {
        this.controllerActive = false;
        if (this.gamepad) this.gamepad.usingGamepadAim = false;
      }
      this.syncCursorAndPadUI();
    }

    isControllerOnlyActive() {
      if (this.inputMode === 'controller') return true;
      if (this.inputMode === 'mouse') return false;
      return this.controllerActive;
    }

    syncCursorAndPadUI() {
      const playing = this.state === 'playing';
      const ctrlOnly = playing && this.isControllerOnlyActive();
      document.body.classList.toggle('playing', playing);
      document.body.classList.toggle('controller-playing', ctrlOnly);

      const hudBadge = document.getElementById('hudPadBadge');
      if (hudBadge) {
        const hasPad = Boolean(this.padInput || (this.gamepad && this.gamepad.connectedName));
        if (hasPad || this.inputMode === 'controller') {
          hudBadge.classList.remove('hidden');
          const isDS = this.gamepad && this.gamepad.isDualSense;
          if (this.isControllerOnlyActive()) {
            hudBadge.textContent = isDS ? '🎮 PS5 LOCKED' : '🎮 PAD LOCKED';
            hudBadge.classList.add('locked');
          } else {
            hudBadge.textContent = '🖱️ MOUSE MODE';
            hudBadge.classList.remove('locked');
          }
        }
      }
    }

    initMenuNav() {
      if (!window.BirchGamepadNav || !window.BirchGamepadNav.createGamepadMenuNav) return;
      this.menuNav = window.BirchGamepadNav.createGamepadMenuNav({
        autoPoll: false,
        isActive: () => this.state !== 'playing',
        getItems: () => {
          if (this.state === 'menu') {
            return Array.from(
              document.querySelectorAll('#startScreen .hub-back-link, #startScreen #hostPartyBtn, #startScreen #quickJoinBtn, #startScreen .pill, #startScreen #startBtn')
            );
          }
          if (this.state === 'paused') {
            return Array.from(document.querySelectorAll('#pauseScreen button'));
          }
          if (this.state === 'gameover') {
            return Array.from(document.querySelectorAll('#gameOverScreen button'));
          }
          return [];
        },
        getInitialItem: (items) => {
          if (this.state === 'menu') {
            return document.querySelector('#modeOptions .pill.active') || items[0] || null;
          }
          if (this.state === 'paused') {
            return document.getElementById('resumeBtn') || items[0] || null;
          }
          if (this.state === 'gameover') {
            return document.getElementById('playAgainBtn') || items[0] || null;
          }
          return items[0] || null;
        },
        wrapRow: true,
        wrapColumn: true,
        onBack: () => {
          if (this.state === 'paused') {
            this.togglePause(false);
          } else if (this.state === 'gameover') {
            this.showMenu();
          }
        },
        onStart: () => {
          if (this.state === 'menu' || this.state === 'gameover') {
            this.startMatch();
          } else if (this.state === 'paused') {
            this.togglePause(false);
          }
        },
        onConnectionChange: (info) => {
          this.updateGamepadBadge(info);
          this.syncCursorAndPadUI();
        },
      });
    }

    showMenu() {
      this.state = 'menu';
      this.syncCursorAndPadUI();
      document.getElementById('hud').classList.add('hidden');
      document.getElementById('pauseScreen').classList.add('hidden');
      document.getElementById('gameOverScreen').classList.add('hidden');
      document.getElementById('startScreen').classList.remove('hidden');
      if (this.menuNav) {
        this.menuNav.consumeCurrentButtons();
        this.menuNav.refresh(true);
      }
    }

    togglePause(forceState) {
      const pauseEl = document.getElementById('pauseScreen');
      const shouldPause = forceState !== undefined ? forceState : this.state === 'playing';
      if (shouldPause && this.state === 'playing') {
        this.state = 'paused';
        this.mouseDown = false;
        pauseEl.classList.remove('hidden');
        if (this.menuNav) {
          this.menuNav.consumeCurrentButtons();
          this.menuNav.refresh(true);
        }
      } else if (!shouldPause && this.state === 'paused') {
        this.state = 'playing';
        pauseEl.classList.add('hidden');
        if (this.menuNav) this.menuNav.clearFocus();
      }
      this.syncCursorAndPadUI();
    }

    startMatch() {
      const { MAPS, DIFFICULTIES, BLUE_SPAWNS, ORANGE_SPAWNS, FFA_SPAWNS, AI_NAMES } = window.NERF.CONSTANTS;
      const { Fighter } = window.NERF.PHYSICS;

      this.sound.ensureContext();
      this.mapConfig = MAPS[this.selectedMap];
      this.diffConfig = DIFFICULTIES[this.selectedDiff];

      // Deep clone obstacles and enterable forts so state resets each match
      this.obstacles = this.mapConfig.obstacles.map((ob) => ({
        ...ob,
        maxHp: ob.hp,
      }));
      this.forts = (this.mapConfig.forts || []).map((ft) => ({ ...ft, roofAlpha: 0.92 }));
      this.zones = this.selectedMode === 'zones' && window.NERF.ZONES
        ? window.NERF.ZONES.createZones(this.mapConfig.zones || [])
        : [];
      this.tripleCapTeam = null;
      this.buildZoneBarUI();

      this.fighters = [];
      this.darts = [];
      this.floorDarts = [];
      this.bombs = [];
      this.pickups = [];
      this.particles = [];
      this.floatingTexts = [];
      document.getElementById('tagFeed').innerHTML = '';

      this.blueScore = 0;
      this.orangeScore = 0;
      this.waveNumber = 1;
      this.waveTransitionTimer = 0;
      this.matchTimer = this.selectedMode === 'waves' ? 0 : this.selectedMode === 'zones' ? 180 : 120;
      this.scoreLimit = this.selectedMode === 'zones'
        ? 200
        : this.selectedMode === 'squad'
          ? 15
          : this.selectedMode === 'ffa'
            ? 10
            : 999;
      this.pickupSpawnTimer = 2.5;

      const shuffledNames = [...AI_NAMES].sort(() => Math.random() - 0.5);

      if (this.selectedMode === 'squad' || this.selectedMode === 'zones') {
        this.player = new Fighter({
          id: 'player',
          name: 'YOU',
          isPlayer: true,
          team: 'blue',
          color: '#0095ff',
          x: BLUE_SPAWNS[1].x,
          y: BLUE_SPAWNS[1].y,
          angle: 0,
        });
        this.fighters.push(this.player);

        // 2 friendly bots
        [0, 2].forEach((spawnIdx, idx) => {
          this.fighters.push(new Fighter({
            id: `ally-${idx}`,
            name: shuffledNames[idx],
            team: 'blue',
            color: '#38bdf8',
            x: BLUE_SPAWNS[spawnIdx].x,
            y: BLUE_SPAWNS[spawnIdx].y,
            startSlot: idx === 0 ? 1 : 2,
            maxHp: Math.round(100 * this.diffConfig.aiHpMult),
          }));
        });

        // 3 enemy bots
        ORANGE_SPAWNS.forEach((sp, idx) => {
          this.fighters.push(new Fighter({
            id: `enemy-${idx}`,
            name: shuffledNames[idx + 2],
            team: 'orange',
            color: '#ff6b00',
            x: sp.x,
            y: sp.y,
            angle: Math.PI,
            startSlot: 1 + (idx % 3),
            maxHp: Math.round(100 * this.diffConfig.aiHpMult),
          }));
        });
      } else if (this.selectedMode === 'ffa') {
        const ffaColors = ['#0095ff', '#ff6b00', '#22c55e', '#e879f9', '#facc15', '#f43f5e'];
        this.player = new Fighter({
          id: 'player',
          name: 'YOU',
          isPlayer: true,
          team: 'ffa-0',
          color: ffaColors[0],
          x: FFA_SPAWNS[0].x,
          y: FFA_SPAWNS[0].y,
        });
        this.fighters.push(this.player);

        for (let i = 1; i < 6; i++) {
          this.fighters.push(new Fighter({
            id: `ffa-${i}`,
            name: shuffledNames[i - 1],
            team: `ffa-${i}`,
            color: ffaColors[i],
            x: FFA_SPAWNS[i].x,
            y: FFA_SPAWNS[i].y,
            startSlot: 1 + (i % 3),
            maxHp: Math.round(100 * this.diffConfig.aiHpMult),
          }));
        }
      } else {
        // Wave Defense
        const { WORLD_W, WORLD_H } = window.NERF.CONSTANTS;
        this.player = new Fighter({
          id: 'player',
          name: 'YOU',
          isPlayer: true,
          team: 'blue',
          color: '#0095ff',
          x: WORLD_W / 2,
          y: WORLD_H / 2,
          maxHp: 120,
          maxShield: 60,
        });
        this.fighters.push(this.player);
        this.spawnWave(1);
      }

      // Seed initial pickups
      this.spawnPickup();
      this.spawnPickup();

      this.buildWeaponSlotsUI();
      this.updateHUD();

      document.getElementById('startScreen').classList.add('hidden');
      document.getElementById('pauseScreen').classList.add('hidden');
      document.getElementById('gameOverScreen').classList.add('hidden');
      document.getElementById('hud').classList.remove('hidden');

      this.camX = this.player.x;
      this.camY = this.player.y;
      this.state = 'playing';
      if (this.gamepad && (this.gamepad.connectedName || this.padInput) && this.inputMode !== 'mouse') {
        this.controllerActive = true;
        this.gamepad.usingGamepadAim = true;
      }
      this.syncCursorAndPadUI();
      this.showBanner(
        this.selectedMode === 'waves'
          ? 'WAVE 1 — DEFEND THE FORT!'
          : this.selectedMode === 'zones'
            ? 'ZONE CONTROL — CAPTURE A, B & C!'
            : 'BLITZ! TAG THE RIVALS!'
      );
    }

    buildZoneBarUI() {
      if (!this.zoneBarEl) return;
      this.zoneBarEl.replaceChildren();
      this.zonePillEls = [];
      if (this.selectedMode !== 'zones' || !this.zones.length) {
        this.zoneBarEl.classList.add('hidden');
        return;
      }
      this.zoneBarEl.classList.remove('hidden');
      this.zones.forEach((z) => {
        const pill = document.createElement('div');
        pill.className = 'zone-pill';
        const lbl = document.createElement('span');
        lbl.textContent = z.id;
        const sub = document.createElement('small');
        sub.textContent = '';
        pill.append(lbl, sub);
        this.zoneBarEl.append(pill);
        this.zonePillEls.push({ pill, sub });
      });
    }

    spawnWave(waveNum) {
      const { ORANGE_SPAWNS, FFA_SPAWNS, AI_NAMES } = window.NERF.CONSTANTS;
      const { Fighter } = window.NERF.PHYSICS;
      const count = 2 + waveNum;
      const hasBoss = waveNum % 3 === 0;

      for (let i = 0; i < count; i++) {
        const sp = i % 2 === 0 ? ORANGE_SPAWNS[i % ORANGE_SPAWNS.length] : FFA_SPAWNS[i % FFA_SPAWNS.length];
        const isBoss = hasBoss && i === 0;
        const bot = new Fighter({
          id: `wave-${waveNum}-${i}`,
          name: isBoss ? `MEGA BOSS W${waveNum}` : AI_NAMES[(waveNum + i) % AI_NAMES.length],
          team: 'orange',
          color: isBoss ? '#dc2626' : '#ff6b00',
          isBoss,
          x: sp.x,
          y: sp.y,
          startSlot: isBoss ? 3 : i % 4,
          maxHp: isBoss ? 260 + waveNum * 25 : Math.round((85 + waveNum * 8) * this.diffConfig.aiHpMult),
          maxShield: isBoss ? 100 : 25,
          baseSpeed: isBoss ? 215 : 250,
        });
        this.fighters.push(bot);
      }
    }

    buildWeaponSlotsUI() {
      const container = document.getElementById('weaponSlots');
      container.innerHTML = '';
      this.player.weapons.forEach((w, idx) => {
        const el = document.createElement('div');
        el.className = 'weapon-slot' + (idx === this.player.activeSlot ? ' active' : '');
        el.innerHTML = `<div class="slot-num">[${w.spec.slot}]</div><div class="slot-name">${w.spec.shortName}</div>`;
        el.addEventListener('click', () => {
          if (this.state === 'playing') this.switchPlayerWeapon(idx);
        });
        container.appendChild(el);
      });
    }

    switchPlayerWeapon(slotIdx) {
      if (this.player.switchWeapon(slotIdx)) {
        this.sound.playReload();
        this.buildWeaponSlotsUI();
      }
    }

    showBanner(text) {
      const el = document.getElementById('banner');
      el.textContent = text;
      el.classList.remove('hidden');
      clearTimeout(this._bannerTimeout);
      this._bannerTimeout = setTimeout(() => el.classList.add('hidden'), 2100);
    }

    addTagFeed(text) {
      const feed = document.getElementById('tagFeed');
      const item = document.createElement('div');
      item.className = 'tag-item';
      item.textContent = text;
      feed.prepend(item);
      while (feed.children.length > 5) {
        feed.removeChild(feed.lastChild);
      }
      setTimeout(() => {
        if (item.parentNode === feed) feed.removeChild(item);
      }, 4500);
    }

    updateGamepadBadge(info) {
      const menuBar = document.getElementById('menuPadStatus');
      const hudBadge = document.getElementById('hudPadBadge');
      if (info) {
        const label = info.isDualSense ? 'PS5 DualSense Connected' : 'Controller Connected';
        const confirmBtn = info.isDualSense ? '✕' : 'A';
        if (menuBar) {
          menuBar.textContent = `🎮 ${label} — D-Pad/Stick Move • ${confirmBtn} Select • Options Launch`;
          menuBar.classList.add('connected');
        }
        if (hudBadge) {
          hudBadge.textContent = info.isDualSense ? '🎮 PS5' : '🎮 PAD';
          hudBadge.classList.remove('hidden');
        }
      } else {
        if (menuBar) {
          menuBar.textContent = '🎮 Controller: Press any button on your PS5 DualSense to activate';
          menuBar.classList.remove('connected');
        }
        if (hudBadge) {
          hudBadge.classList.add('hidden');
        }
      }
    }

    handleGamepadFrame() {
      if (!this.menuNav && window.BirchGamepadNav) {
        this.initMenuNav();
      }

      if (this.state !== 'playing') {
        if (this.menuNav) {
          this.menuNav.step(performance.now());
        }
        // Keep combat gamepad button edge state synced while in menus so buttons
        // pressed to start/resume don't bleed into the first playing frame.
        if (this.gamepad) {
          this.padInput = this.gamepad.poll();
        }
        return;
      }

      if (this.menuNav) {
        this.menuNav.step(performance.now());
      }

      if (!this.gamepad || this.inputMode === 'mouse') {
        this.padInput = null;
        return;
      }
      const gp = this.gamepad.poll();
      this.padInput = gp;
      if (!gp) return;

      const anyInput =
        Math.hypot(gp.moveX, gp.moveY) > 0.1 ||
        gp.aimMag > 0.1 ||
        Object.values(gp.state).some(Boolean);
      if (anyInput && !this.controllerActive) {
        this.controllerActive = true;
        this.mouseDown = false;
        this.gamepad.usingGamepadAim = true;
        this.syncCursorAndPadUI();
      }

      const menuBar = document.getElementById('menuPadStatus');
      if (menuBar && !menuBar.classList.contains('connected')) {
        this.updateGamepadBadge({
          name: gp.pad.id,
          isDualSense: /dualsense|054c|wireless controller/i.test(gp.pad.id || ''),
        });
        this.syncCursorAndPadUI();
      }

      const jp = gp.justPressed;

      if (this.state === 'playing') {
        if (jp.options) {
          this.togglePause(true);
          return;
        }
        if (!this.player || !this.player.alive) return;

        if (jp.triangle) {
          const next = (this.player.activeSlot + 1) % this.player.weapons.length;
          this.switchPlayerWeapon(next);
        } else if (jp.l1) {
          const prev = (this.player.activeSlot + this.player.weapons.length - 1) % this.player.weapons.length;
          this.switchPlayerWeapon(prev);
        } else if (jp.dpadUp) {
          this.switchPlayerWeapon(0);
        } else if (jp.dpadRight) {
          this.switchPlayerWeapon(1);
        } else if (jp.dpadDown) {
          this.switchPlayerWeapon(2);
        } else if (jp.dpadLeft) {
          this.switchPlayerWeapon(3);
        }

        if (jp.square) {
          this.player.startReload(this.sound);
        }
        if (jp.circle || jp.r1) {
          const dir = this.getPlayerMoveInput();
          this.triggerDash(this.player, dir.x, dir.y);
        }
        if (jp.l2) {
          const aimX = this.player.x + Math.cos(this.player.angle) * 280;
          const aimY = this.player.y + Math.sin(this.player.angle) * 280;
          this.throwDartBomb(this.player, aimX, aimY);
        }
        if (jp.r2 && !this.player.currentWeapon.spec.auto) {
          this.tryPlayerShoot();
        }
      }
    }

    getPlayerMoveInput() {
      let mx = 0;
      let my = 0;
      if (this.keys['KeyW'] || this.keys['ArrowUp']) my -= 1;
      if (this.keys['KeyS'] || this.keys['ArrowDown']) my += 1;
      if (this.keys['KeyA'] || this.keys['ArrowLeft']) mx -= 1;
      if (this.keys['KeyD'] || this.keys['ArrowRight']) mx += 1;
      if (this.padInput) {
        mx += this.padInput.moveX;
        my += this.padInput.moveY;
      }
      if (this.touch && this.touch.active) {
        mx += this.touch.moveX;
        my += this.touch.moveY;
      }
      const len = Math.hypot(mx, my);
      if (len > 1) {
        mx /= len;
        my /= len;
      }
      return { x: mx, y: my };
    }

    triggerDash(fighter, dirX, dirY) {
      if (!fighter.alive || fighter.dashCooldown > 0 || fighter.dashTimer > 0) return;
      let dx = dirX;
      let dy = dirY;
      if (Math.hypot(dx, dy) < 0.01) {
        dx = Math.cos(fighter.angle);
        dy = Math.sin(fighter.angle);
      } else {
        const len = Math.hypot(dx, dy);
        dx /= len;
        dy /= len;
      }
      fighter.dashTimer = 0.2;
      fighter.dashCooldown = fighter.dashMaxCooldown;
      fighter.dashVx = dx * 690;
      fighter.dashVy = dy * 690;
      fighter.invulnTimer = Math.max(fighter.invulnTimer, 0.22);

      this.spawnBurst(fighter.x, fighter.y, '#e2e8f0', 8, 90);
      if (fighter.isPlayer) this.sound.playDash();
    }

    tryPlayerShoot() {
      if (!this.player || !this.player.alive) return;
      if (this.player.fireCooldown > 0 || this.player.isReloading) return;

      if (this.player.currentWeapon.mag <= 0) {
        this.player.startReload(this.sound);
        return;
      }
      this.fireWeapon(this.player, this.player.angle, 1);
    }

    fireWeapon(fighter, angle, rateMult = 1) {
      const w = fighter.currentWeapon;
      const spec = w.spec;
      if (w.mag <= 0 || fighter.isReloading) return;

      w.mag -= 1;
      const overdriveScale = fighter.overdriveTimer > 0 ? 0.6 : 1;
      fighter.fireCooldown = spec.fireRate * rateMult * overdriveScale;
      fighter.recoilOffset = spec.recoil;
      if (spec.id === 'minigun') {
        fighter.barrelSpinSpeed = 24;
      }

      const muzzleDist = spec.id === 'minigun' ? fighter.radius + 24 : fighter.radius + 14;
      const latOffset = spec.id === 'minigun' ? 7 : 0;
      const muzzleX = fighter.x + Math.cos(angle) * muzzleDist - Math.sin(angle) * latOffset;
      const muzzleY = fighter.y + Math.sin(angle) * muzzleDist + Math.cos(angle) * latOffset;

      for (let i = 0; i < spec.pellets; i++) {
        const spreadOffset = (Math.random() - 0.5) * spec.spread;
        const shotAngle = angle + spreadOffset;
        this.darts.push({
          ownerId: fighter.id,
          team: fighter.team,
          weaponSlot: fighter.activeSlot,
          x: muzzleX,
          y: muzzleY,
          vx: Math.cos(shotAngle) * spec.speed,
          vy: Math.sin(shotAngle) * spec.speed,
          angle: shotAngle,
          speed: spec.speed,
          damage: spec.damage,
          knockback: spec.knockback,
          pierce: spec.pierce || 0,
          hitIds: new Set(),
          traveled: 0,
          maxRange: spec.range,
          radius: spec.dartRadius,
          length: spec.dartLength,
          color: spec.dartColor,
          tipColor: spec.tipColor,
        });
      }

      // Muzzle puff
      this.spawnBurst(muzzleX, muzzleY, spec.accentColor, 4, 110);

      if (fighter.isPlayer) {
        const maxShake = spec.id === 'minigun' ? 2.2 : 8;
        this.shake = Math.min(maxShake, this.shake + spec.recoil * 0.45);
        this.sound.playShoot(spec.sound, 1);
        if (this.gamepad && this.padInput) {
          const strong = spec.id === 'mega' ? 0.65 : spec.id === 'minigun' ? 0.1 : 0.22;
          const weak = spec.id === 'minigun' ? 0.22 : 0.45;
          this.gamepad.rumble(strong, weak, spec.id === 'minigun' ? 45 : 75);
        }
      } else {
        const d = window.NERF.PHYSICS.dist(fighter.x, fighter.y, this.camX, this.camY);
        if (d < 780) {
          this.sound.playShoot(spec.sound, Math.max(0.15, 0.55 - d / 1600));
        }
      }

      if (w.mag === 0 && w.reserve > 0) {
        fighter.startReload(fighter.isPlayer ? this.sound : null);
      }
    }

    throwDartBomb(fighter, targetX, targetY) {
      if (!fighter.alive || fighter.bombCooldown > 0) return;
      const { clamp, dist } = window.NERF.PHYSICS;
      fighter.bombCooldown = fighter.bombMaxCooldown;

      const ang = Math.atan2(targetY - fighter.y, targetX - fighter.x);
      const d = clamp(dist(fighter.x, fighter.y, targetX, targetY), 90, 420);

      this.bombs.push({
        ownerId: fighter.id,
        team: fighter.team,
        startX: fighter.x,
        startY: fighter.y,
        targetX: fighter.x + Math.cos(ang) * d,
        targetY: fighter.y + Math.sin(ang) * d,
        x: fighter.x,
        y: fighter.y,
        progress: 0,
        duration: 0.55,
      });

      if (fighter.isPlayer) this.sound.playDash();
    }

    explodeBomb(bomb) {
      const { dist } = window.NERF.PHYSICS;
      this.sound.playBomb();
      this.shake = Math.min(12, this.shake + 7);
      this.spawnBurst(bomb.x, bomb.y, '#ff6b00', 22, 260);
      this.spawnBurst(bomb.x, bomb.y, '#ffd000', 14, 190);

      // Blast 12 foam darts radially
      for (let i = 0; i < 12; i++) {
        const ang = (Math.PI * 2 * i) / 12 + (Math.random() - 0.5) * 0.12;
        this.darts.push({
          ownerId: bomb.ownerId,
          team: bomb.team,
          weaponSlot: 0,
          x: bomb.x,
          y: bomb.y,
          vx: Math.cos(ang) * 760,
          vy: Math.sin(ang) * 760,
          angle: ang,
          speed: 760,
          damage: 24,
          knockback: 150,
          pierce: 0,
          hitIds: new Set(),
          traveled: 0,
          maxRange: 340,
          radius: 5.5,
          length: 17,
          color: '#ff6b00',
          tipColor: '#ffd000',
        });
      }

      // Direct splash damage
      const owner = this.fighters.find((f) => f.id === bomb.ownerId);
      for (let i = 0; i < this.fighters.length; i++) {
        const f = this.fighters[i];
        if (!f.alive || f.team === bomb.team) continue;
        const d = dist(bomb.x, bomb.y, f.x, f.y);
        if (d < 120) {
          const dmg = Math.round(45 * (1 - d / 140));
          this.applyDamage(f, dmg, owner, bomb.x, bomb.y, 220);
        }
      }

      // Damage nearby cardboard boxes
      for (let i = this.obstacles.length - 1; i >= 0; i--) {
        const ob = this.obstacles[i];
        if (ob.type !== 'box') continue;
        const cx = ob.x + ob.w / 2;
        const cy = ob.y + ob.h / 2;
        if (dist(bomb.x, bomb.y, cx, cy) < 135) {
          this.damageObstacle(i, 65);
        }
      }
    }

    spawnPickup() {
      const { PICKUP_TYPES } = window.NERF.CONSTANTS;
      const pads = this.mapConfig.pickupPads;
      if (!pads.length || this.pickups.length >= 6) return;

      // Choose unoccupied pad
      const freePads = pads.filter((pad) =>
        !this.pickups.some((p) => Math.hypot(p.x - pad.x, p.y - pad.y) < 35)
      );
      if (!freePads.length) return;
      const pad = freePads[Math.floor(Math.random() * freePads.length)];

      // Weighted random pickup
      const total = PICKUP_TYPES.reduce((s, p) => s + p.weight, 0);
      let roll = Math.random() * total;
      let chosen = PICKUP_TYPES[0];
      for (let i = 0; i < PICKUP_TYPES.length; i++) {
        roll -= PICKUP_TYPES[i].weight;
        if (roll <= 0) {
          chosen = PICKUP_TYPES[i];
          break;
        }
      }

      this.pickups.push({
        x: pad.x,
        y: pad.y,
        type: chosen.type,
        label: chosen.label,
        color: chosen.color,
      });
    }

    spawnFloorDart(dart) {
      if (this.floorDarts.length >= 60) {
        this.floorDarts.shift();
      }
      this.floorDarts.push({
        x: dart.x,
        y: dart.y,
        angle: dart.angle + (Math.random() - 0.5) * 0.6,
        color: dart.color,
        tipColor: dart.tipColor,
        weaponSlot: dart.weaponSlot,
      });
    }

    spawnBurst(x, y, color, count, speed) {
      const cap = Math.min(count, Math.max(0, 80 - this.particles.length));
      for (let i = 0; i < cap; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = (0.3 + Math.random() * 0.7) * speed;
        const life = 0.2 + Math.random() * 0.25;
        this.particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          size: 2.5 + Math.random() * 3.5,
          color,
          life,
          maxLife: life,
        });
      }
    }

    addFloatingText(x, y, text, color = '#ffffff') {
      this.floatingTexts.push({
        x,
        y,
        text,
        color,
        life: 0.85,
        maxLife: 0.85,
      });
    }

    damageObstacle(idx, dmg) {
      const ob = this.obstacles[idx];
      if (!ob || ob.type !== 'box') return;
      ob.hp -= dmg;
      this.spawnBurst(ob.x + ob.w / 2, ob.y + ob.h / 2, '#c28e54', 5, 110);
      if (ob.hp <= 0) {
        this.spawnBurst(ob.x + ob.w / 2, ob.y + ob.h / 2, '#d97706', 18, 210);
        this.addFloatingText(ob.x + ob.w / 2, ob.y + ob.h / 2, 'FORT BUSTED!', '#fbbf24');
        // Drop bonus floor darts
        for (let k = 0; k < 4; k++) {
          if (this.floorDarts.length >= 60) this.floorDarts.shift();
          this.floorDarts.push({
            x: ob.x + ob.w / 2 + (Math.random() - 0.5) * 40,
            y: ob.y + ob.h / 2 + (Math.random() - 0.5) * 40,
            angle: Math.random() * Math.PI * 2,
            color: '#0095ff',
            tipColor: '#ff6b00',
            weaponSlot: 0,
          });
        }
        this.obstacles.splice(idx, 1);
      }
    }

    applyDamage(victim, dmg, attacker, hitX, hitY, knockback = 0) {
      if (!victim.alive || victim.invulnTimer > 0) return;

      let remaining = dmg;
      let hitShield = false;
      if (victim.shield > 0) {
        hitShield = true;
        const absorbed = Math.min(victim.shield, remaining);
        victim.shield -= absorbed;
        remaining -= absorbed;
      }
      victim.hp -= remaining;
      victim.hitFlashTimer = 0.1;

      if (attacker) {
        attacker.damageDealt += dmg;
      }

      // Knockback impulse
      if (knockback > 0) {
        const ang = Math.atan2(victim.y - hitY, victim.x - hitX);
        victim.x += Math.cos(ang) * knockback * 0.06;
        victim.y += Math.sin(ang) * knockback * 0.06;
      }

      if (victim.isPlayer || (attacker && attacker.isPlayer)) {
        this.sound.playHit(hitShield, 1);
      }
      if (victim.isPlayer && this.gamepad && this.padInput) {
        this.gamepad.rumble(0.55, 0.6, 130);
      }

      this.spawnBurst(victim.x, victim.y, hitShield ? '#38bdf8' : '#ff6b00', 6, 130);
      if (attacker && attacker.isPlayer) {
        this.addFloatingText(victim.x, victim.y - 24, `-${dmg}`, hitShield ? '#38bdf8' : '#ffd000');
      }

      if (victim.hp <= 0) {
        victim.hp = 0;
        victim.alive = false;
        victim.deaths += 1;
        victim.respawnTimer = this.selectedMode === 'waves' ? (victim.isPlayer ? 3.5 : 999) : 3.0;

        this.spawnBurst(victim.x, victim.y, victim.color, 24, 240);
        this.addFloatingText(victim.x, victim.y - 16, 'TAGGED!', '#ff6b00');

        if (attacker && attacker.id !== victim.id) {
          attacker.tags += 1;
          this.addTagFeed(`${attacker.name} tagged ${victim.name}!`);
          if (attacker.isPlayer) {
            this.sound.playTag(true);
          } else if (victim.isPlayer) {
            this.sound.playTag(false);
          }
        } else {
          this.addTagFeed(`${victim.name} was tagged out!`);
        }

        // Update scores
        if (this.selectedMode === 'squad') {
          if (victim.team === 'orange') this.blueScore += 1;
          else this.orangeScore += 1;
          if (this.blueScore >= this.scoreLimit || this.orangeScore >= this.scoreLimit) {
            this.endMatch();
          }
        } else if (this.selectedMode === 'ffa') {
          if (attacker) {
            const topScore = Math.max(...this.fighters.map((f) => f.tags));
            this.blueScore = this.player.tags;
            this.orangeScore = topScore;
            if (attacker.tags >= this.scoreLimit) {
              this.endMatch();
            }
          }
        } else if (this.selectedMode === 'waves') {
          if (victim.team === 'orange') {
            this.blueScore += 1;
          } else if (victim.isPlayer) {
            this.endMatch();
          }
        }
      }
    }

    endMatch() {
      this.state = 'gameover';
      this.mouseDown = false;
      this.syncCursorAndPadUI();

      let won = false;
      let title = '';
      let sub = '';

      if (this.selectedMode === 'squad' || this.selectedMode === 'zones') {
        const bVal = Math.floor(this.blueScore);
        const oVal = Math.floor(this.orangeScore);
        won = bVal >= oVal;
        title = won ? 'BLUE SQUAD VICTORY!' : 'ORANGE SQUAD WINS!';
        sub = this.selectedMode === 'zones'
          ? `Zone Points: ${bVal} — ${oVal}`
          : `Final Score: ${bVal} — ${oVal}`;
      } else if (this.selectedMode === 'ffa') {
        const sorted = [...this.fighters].sort((a, b) => b.tags - a.tags);
        const winner = sorted[0];
        won = winner.id === this.player.id;
        title = won ? 'ARENA CHAMPION!' : `${winner.name} WINS!`;
        sub = `Your Tags: ${this.player.tags} • Winner Tags: ${winner.tags}`;
      } else {
        won = false;
        title = `SURVIVED TO WAVE ${this.waveNumber}!`;
        sub = `Total Rivals Tagged: ${this.blueScore}`;
      }

      this.sound.playVictory(won);

      const badge = document.getElementById('resultBadge');
      badge.textContent = won ? 'VICTORY!' : 'MATCH OVER';
      badge.className = 'result-badge' + (won ? '' : ' loss');

      document.getElementById('resultTitle').textContent = title;
      document.getElementById('resultSubtitle').textContent = sub;

      document.getElementById('endStats').innerHTML = `
        <div class="stat-box"><div class="val">${this.player.tags}</div><div class="lbl">Rivals Tagged</div></div>
        <div class="stat-box"><div class="val">${this.player.deaths}</div><div class="lbl">Times Tagged</div></div>
        <div class="stat-box"><div class="val">${this.player.damageDealt}</div><div class="lbl">Foam Damage</div></div>
        <div class="stat-box"><div class="val">${this.player.dartsScavenged}</div><div class="lbl">Darts Scavenged</div></div>
      `;

      document.getElementById('hud').classList.add('hidden');
      document.getElementById('gameOverScreen').classList.remove('hidden');
      if (this.menuNav) {
        this.menuNav.consumeCurrentButtons();
        this.menuNav.refresh(true);
      }
    }

    loop(now) {
      const dt = Math.min(0.05, (now - this.lastTime) / 1000);
      this.lastTime = now;

      this.handleGamepadFrame();

      if (this.state === 'playing') {
        this.update(dt);
        this.renderer.render(this);
      } else if (this._needsIdleRender) {
        this._needsIdleRender = false;
        this.renderer.render(this);
      }
      if (this._leaving) { this._rafId = 0; return; }
      this._rafId = requestAnimationFrame((t) => this.loop(t));
    }

    update(dt) {
      const { WORLD_W, WORLD_H, BLUE_SPAWNS, ORANGE_SPAWNS, FFA_SPAWNS } = window.NERF.CONSTANTS;
      const { clamp, dist, circleRectIntersect, resolveCircleRect } = window.NERF.PHYSICS;

      this.time += dt;
      this.shake = Math.max(0, this.shake - dt * 28);

      // Update enterable fort roof cutaway fade when player is inside
      if (this.player) {
        for (let i = 0; i < this.forts.length; i++) {
          const ft = this.forts[i];
          const inside =
            this.player.x >= ft.x &&
            this.player.x <= ft.x + ft.w &&
            this.player.y >= ft.y &&
            this.player.y <= ft.y + ft.h;
          const targetAlpha = inside ? 0.12 : 0.92;
          ft.roofAlpha += (targetAlpha - ft.roofAlpha) * Math.min(1, dt * 10);
        }
      }

      // Match timer
      if (this.selectedMode === 'waves') {
        this.matchTimer += dt;
      } else {
        this.matchTimer -= dt;
        if (this.matchTimer <= 0) {
          this.matchTimer = 0;
          this.endMatch();
          return;
        }
      }

      // Zone Control capture & hold-time point accumulation
      if (this.selectedMode === 'zones' && this.zones.length && window.NERF.ZONES) {
        const zr = window.NERF.ZONES.stepZones(this.zones, this.fighters, dt);
        this.blueScore = Math.min(this.scoreLimit, this.blueScore + zr.blueDelta);
        this.orangeScore = Math.min(this.scoreLimit, this.orangeScore + zr.orangeDelta);

        for (let e = 0; e < zr.events.length; e += 1) {
          const ev = zr.events[e];
          if (ev.type === 'captured') {
            const teamName = ev.team === 'blue' ? 'BLUE SQUAD' : 'ORANGE SQUAD';
            this.spawnBurst(ev.x, ev.y, ev.team === 'blue' ? '#0095ff' : '#ff6b00', 20, 220);
            this.addFloatingText(ev.x, ev.y - 36, `ZONE ${ev.zoneId} CAPTURED!`, ev.team === 'blue' ? '#38bdf8' : '#fb923c');
            this.addTagFeed(`${teamName} captured Zone ${ev.zoneId}!`);
            this.sound.playPickup();
          } else if (ev.type === 'neutralized') {
            this.addTagFeed(`Zone ${ev.zoneId} neutralized!`);
          } else if (ev.type === 'fortified') {
            this.addFloatingText(ev.x, ev.y - 36, `ZONE ${ev.zoneId} 2× FORTIFIED!`, '#facc15');
            this.addTagFeed(`Zone ${ev.zoneId} reached 2× Fortified points!`);
          }
        }

        const tripleTeam = zr.blueOwnedCount === this.zones.length
          ? 'blue'
          : zr.orangeOwnedCount === this.zones.length
            ? 'orange'
            : null;
        if (tripleTeam && tripleTeam !== this.tripleCapTeam) {
          this.tripleCapTeam = tripleTeam;
          this.showBanner(`${tripleTeam === 'blue' ? 'BLUE' : 'ORANGE'} TRIPLE CAP — +1 PT/S BONUS!`);
          this.sound.playKeyPlay?.();
        } else if (!tripleTeam) {
          this.tripleCapTeam = null;
        }

        if (this.blueScore >= this.scoreLimit || this.orangeScore >= this.scoreLimit) {
          this.endMatch();
          return;
        }
      }

      // Periodic pickups
      this.pickupSpawnTimer -= dt;
      if (this.pickupSpawnTimer <= 0) {
        this.spawnPickup();
        this.pickupSpawnTimer = 5.5;
      }

      // Wave progression check
      if (this.selectedMode === 'waves') {
        const livingEnemies = this.fighters.filter((f) => f.team === 'orange' && f.alive).length;
        if (livingEnemies === 0) {
          this.waveTransitionTimer += dt;
          if (this.waveTransitionTimer >= 2.2) {
            this.waveTransitionTimer = 0;
            this.waveNumber += 1;
            this.fighters = this.fighters.filter((f) => f.isPlayer);
            // Heal player slightly between waves
            this.player.hp = Math.min(this.player.maxHp, this.player.hp + 35);
            this.player.shield = Math.min(this.player.maxShield, this.player.shield + 25);
            this.spawnWave(this.waveNumber);
            this.showBanner(`WAVE ${this.waveNumber}${this.waveNumber % 3 === 0 ? ' — MEGA BOSS!' : '!'}`);
          }
        }
      }

      // Player input
      if (this.player && this.player.alive) {
        const ctrlOnly = this.isControllerOnlyActive();
        const touchAim = this.touch && this.touch.active ? this.touch.aimAngle(this) : null;
        if (touchAim !== null) {
          this.player.angle = touchAim;
        } else if (this.touch && this.touch.active) {
          // Touch mode with no aim finger down: keep facing where we last aimed.
        } else if (this.padInput && this.padInput.aimMag > 0.18) {
          const targetAng = Math.atan2(this.padInput.aimY, this.padInput.aimX);
          let delta = targetAng - this.player.angle;
          while (delta > Math.PI) delta -= Math.PI * 2;
          while (delta < -Math.PI) delta += Math.PI * 2;
          const turnRate = 18 * dt;
          this.player.angle += Math.abs(delta) < turnRate ? delta : Math.sign(delta) * turnRate;
          if (this.gamepad) {
            this.gamepad.aimOffsetX = Math.cos(this.player.angle) * 190;
            this.gamepad.aimOffsetY = Math.sin(this.player.angle) * 190;
          }
        } else if (!ctrlOnly && (!this.gamepad || !this.gamepad.usingGamepadAim)) {
          const worldMouse = this.screenToWorld(this.mouseScreenX, this.mouseScreenY);
          this.player.angle = Math.atan2(worldMouse.y - this.player.y, worldMouse.x - this.player.x);
        }

        if (this.player.dashTimer <= 0) {
          const move = this.getPlayerMoveInput();
          const spd = this.player.baseSpeed * (this.player.overdriveTimer > 0 ? 1.22 : 1);
          this.player.vx = move.x * spd;
          this.player.vy = move.y * spd;
        }

        const triggerHeld = (!ctrlOnly && this.mouseDown) || (this.padInput && this.padInput.state.r2);
        // Touch aiming fires every blaster at its own rate while the aim thumb is down.
        const touchFire = this.touch && this.touch.active && (this.touch.firing || this.touch.tick(dt));
        if (touchFire || (triggerHeld && this.player.currentWeapon.spec.auto)) {
          this.tryPlayerShoot();
        }
      }

      // Update fighters
      for (let i = 0; i < this.fighters.length; i++) {
        const f = this.fighters[i];

        if (!f.alive) {
          if (this.selectedMode !== 'waves' || f.isPlayer) {
            f.respawnTimer -= dt;
            if (f.respawnTimer <= 0) {
              const pool = f.team === 'blue' ? BLUE_SPAWNS : f.team === 'orange' ? ORANGE_SPAWNS : FFA_SPAWNS;
              const sp = pool[Math.floor(Math.random() * pool.length)];
              f.resetForRespawn(sp.x, sp.y);
            }
          }
          continue;
        }

        if (!f.isPlayer) {
          window.NERF.AI.updateAI(f, dt, this);
        }

        // Timers
        f.fireCooldown = Math.max(0, f.fireCooldown - dt);
        f.dashCooldown = Math.max(0, f.dashCooldown - dt);
        f.bombCooldown = Math.max(0, f.bombCooldown - dt);
        f.overdriveTimer = Math.max(0, f.overdriveTimer - dt);
        f.invulnTimer = Math.max(0, f.invulnTimer - dt);
        f.hitFlashTimer = Math.max(0, f.hitFlashTimer - dt);
        f.recoilOffset = Math.max(0, f.recoilOffset - dt * 36);
        if (f.barrelSpinSpeed > 0) {
          f.barrelSpin += f.barrelSpinSpeed * dt;
          f.barrelSpinSpeed = Math.max(0, f.barrelSpinSpeed - dt * 38);
        }

        if (f.isReloading) {
          f.reloadTimer -= dt;
          if (f.reloadTimer <= 0) {
            f.finishReload();
          }
        }

        if (f.dashTimer > 0) {
          f.dashTimer -= dt;
          f.vx = f.dashVx;
          f.vy = f.dashVy;
        }

        f.x += f.vx * dt;
        f.y += f.vy * dt;
        const moveSpeed = Math.hypot(f.vx, f.vy);
        if (moveSpeed > 15) {
          f.walkPhase += dt * (moveSpeed * 0.048);
        }

        // World bounds
        f.x = clamp(f.x, f.radius + 6, WORLD_W - f.radius - 6);
        f.y = clamp(f.y, f.radius + 6, WORLD_H - f.radius - 6);

        // Obstacles collision
        for (let o = 0; o < this.obstacles.length; o++) {
          resolveCircleRect(f, this.obstacles[o]);
        }

        // Scavenge floor darts
        for (let d = this.floorDarts.length - 1; d >= 0; d--) {
          const fd = this.floorDarts[d];
          if (dist(f.x, f.y, fd.x, fd.y) < f.radius + 14) {
            const targetWeapon = f.weapons[fd.weaponSlot] || f.currentWeapon;
            if (targetWeapon.reserve < targetWeapon.spec.maxReserve) {
              targetWeapon.reserve = Math.min(targetWeapon.spec.maxReserve, targetWeapon.reserve + 1);
              f.dartsScavenged += 1;
              this.floorDarts.splice(d, 1);
              if (f.isPlayer) {
                this.sound.playPickup();
              }
            }
          }
        }

        // Pickups
        for (let p = this.pickups.length - 1; p >= 0; p--) {
          const pk = this.pickups[p];
          if (dist(f.x, f.y, pk.x, pk.y) < f.radius + 18) {
            if (pk.type === 'darts') {
              f.weapons.forEach((w) => {
                w.reserve = Math.min(w.spec.maxReserve, w.reserve + Math.ceil(w.spec.magSize * 1.5));
              });
            } else if (pk.type === 'shield') {
              f.shield = f.maxShield;
            } else if (pk.type === 'medkit') {
              f.hp = Math.min(f.maxHp, f.hp + 45);
            } else if (pk.type === 'overdrive') {
              f.overdriveTimer = 7.5;
            }
            if (f.isPlayer) {
              this.sound.playPickup();
              this.addFloatingText(f.x, f.y - 28, pk.label, pk.color);
            }
            this.pickups.splice(p, 1);
          }
        }
      }

      // Fighter-vs-Fighter soft separation
      for (let i = 0; i < this.fighters.length; i++) {
        const a = this.fighters[i];
        if (!a.alive) continue;
        for (let j = i + 1; j < this.fighters.length; j++) {
          const b = this.fighters[j];
          if (!b.alive) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.hypot(dx, dy);
          const minD = a.radius + b.radius;
          if (d > 0 && d < minD) {
            const push = (minD - d) * 0.5;
            const nx = dx / d;
            const ny = dy / d;
            a.x -= nx * push;
            a.y -= ny * push;
            b.x += nx * push;
            b.y += ny * push;
          }
        }
      }

      // Update flying darts
      for (let i = this.darts.length - 1; i >= 0; i--) {
        const d = this.darts[i];
        const stepX = d.vx * dt;
        const stepY = d.vy * dt;
        d.x += stepX;
        d.y += stepY;
        d.traveled += Math.hypot(stepX, stepY);

        let removeDart = false;

        // Arena edges
        if (d.x < 6 || d.x > WORLD_W - 6 || d.y < 6 || d.y > WORLD_H - 6 || d.traveled >= d.maxRange) {
          d.x = clamp(d.x, 12, WORLD_W - 12);
          d.y = clamp(d.y, 12, WORLD_H - 12);
          this.spawnFloorDart(d);
          removeDart = true;
        }

        // Obstacles
        if (!removeDart) {
          for (let o = this.obstacles.length - 1; o >= 0; o--) {
            const ob = this.obstacles[o];
            if (circleRectIntersect(d.x, d.y, d.radius, ob)) {
              this.spawnBurst(d.x, d.y, d.tipColor, 4, 90);
              if (ob.type === 'box') {
                this.damageObstacle(o, d.damage);
              }
              this.spawnFloorDart(d);
              removeDart = true;
              break;
            }
          }
        }

        // Fighter hit check
        if (!removeDart) {
          const owner = this.fighters.find((f) => f.id === d.ownerId);
          for (let fIdx = 0; fIdx < this.fighters.length; fIdx++) {
            const f = this.fighters[fIdx];
            if (!f.alive || f.team === d.team || d.hitIds.has(f.id)) continue;
            if (dist(d.x, d.y, f.x, f.y) < f.radius + d.radius) {
              d.hitIds.add(f.id);
              this.applyDamage(f, d.damage, owner, d.x, d.y, d.knockback);
              if (d.pierce > 0) {
                d.pierce -= 1;
              } else {
                this.spawnFloorDart(d);
                removeDart = true;
                break;
              }
            }
          }
        }

        if (removeDart) {
          this.darts.splice(i, 1);
        }
      }

      // Update Dart Bombs
      for (let i = this.bombs.length - 1; i >= 0; i--) {
        const b = this.bombs[i];
        b.progress += dt / b.duration;
        b.x = b.startX + (b.targetX - b.startX) * Math.min(1, b.progress);
        b.y = b.startY + (b.targetY - b.startY) * Math.min(1, b.progress);
        if (b.progress >= 1) {
          this.explodeBomb(b);
          this.bombs.splice(i, 1);
        }
      }

      // Update Particles
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.92;
        p.vy *= 0.92;
        p.life -= dt;
        if (p.life <= 0) this.particles.splice(i, 1);
      }

      // Update Floating Texts
      for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
        const t = this.floatingTexts[i];
        t.y -= 32 * dt;
        t.life -= dt;
        if (t.life <= 0) this.floatingTexts.splice(i, 1);
      }

      // Smooth camera follow
      if (this.player) {
        const halfW = this.view.w / 2;
        const halfH = this.view.h / 2;
        const targetCamX = clamp(this.player.x, Math.min(halfW, WORLD_W / 2), Math.max(halfW, WORLD_W - halfW));
        const targetCamY = clamp(this.player.y, Math.min(halfH, WORLD_H / 2), Math.max(halfH, WORLD_H - halfH));
        this.camX += (targetCamX - this.camX) * Math.min(1, dt * 10);
        this.camY += (targetCamY - this.camY) * Math.min(1, dt * 10);
      }

      this.updateHUD();
    }

    updateHUD() {
      if (!this.player) return;

      // Top scoreboard
      if (this.selectedMode === 'squad') {
        document.getElementById('blueLabel').textContent = 'BLUE SQUAD';
        document.getElementById('orangeLabel').textContent = 'ORANGE SQUAD';
        document.getElementById('hudModeBadge').textContent = `SQUAD 3v3 • FIRST TO ${this.scoreLimit}`;
        document.getElementById('blueScore').textContent = this.blueScore;
        document.getElementById('orangeScore').textContent = this.orangeScore;
      } else if (this.selectedMode === 'zones') {
        document.getElementById('blueLabel').textContent = 'BLUE PTS';
        document.getElementById('orangeLabel').textContent = 'ORANGE PTS';
        document.getElementById('hudModeBadge').textContent = `ZONE CONTROL • TO ${this.scoreLimit}`;
        document.getElementById('blueScore').textContent = Math.floor(this.blueScore);
        document.getElementById('orangeScore').textContent = Math.floor(this.orangeScore);
        for (let i = 0; i < this.zones.length; i += 1) {
          const z = this.zones[i];
          const ref = this.zonePillEls[i];
          if (!ref) continue;
          ref.pill.className = `zone-pill${z.contested ? ' contested' : z.owner ? ` ${z.owner}` : ''}`;
          ref.sub.textContent = z.contested ? '!' : z.holdTier >= 3 ? '2×' : z.holdTier === 2 ? '1.5×' : '';
        }
      } else if (this.selectedMode === 'ffa') {
        const leader = Math.max(...this.fighters.map((f) => f.tags));
        document.getElementById('blueLabel').textContent = 'YOUR TAGS';
        document.getElementById('orangeLabel').textContent = 'LEADER';
        document.getElementById('hudModeBadge').textContent = `FREE-FOR-ALL • TO ${this.scoreLimit}`;
        document.getElementById('blueScore').textContent = this.player.tags;
        document.getElementById('orangeScore').textContent = leader;
      } else {
        const remaining = this.fighters.filter((f) => f.team === 'orange' && f.alive).length;
        document.getElementById('blueLabel').textContent = 'TAGGED';
        document.getElementById('orangeLabel').textContent = 'FOES LEFT';
        document.getElementById('hudModeBadge').textContent = `WAVE ${this.waveNumber}`;
        document.getElementById('blueScore').textContent = this.blueScore;
        document.getElementById('orangeScore').textContent = remaining;
      }

      const secs = Math.max(0, Math.floor(this.matchTimer));
      const mm = String(Math.floor(secs / 60)).padStart(2, '0');
      const ss = String(secs % 60).padStart(2, '0');
      document.getElementById('hudTimer').textContent = `${mm}:${ss}`;

      // HP & Shield
      const hpPct = Math.max(0, (this.player.hp / this.player.maxHp) * 100);
      const shPct = Math.max(0, (this.player.shield / this.player.maxShield) * 100);
      document.getElementById('hpBar').style.width = `${hpPct}%`;
      document.getElementById('shieldBar').style.width = `${shPct}%`;
      document.getElementById('hpText').textContent = `${Math.ceil(this.player.hp)} / ${this.player.maxHp}`;
      document.getElementById('shieldText').textContent = `${Math.ceil(this.player.shield)} / ${this.player.maxShield}`;

      // Cooldown overlays
      const dashPct = (this.player.dashCooldown / this.player.dashMaxCooldown) * 100;
      const nadePct = (this.player.bombCooldown / this.player.bombMaxCooldown) * 100;
      document.getElementById('dashCd').style.width = `${Math.max(0, dashPct)}%`;
      document.getElementById('nadeCd').style.width = `${Math.max(0, nadePct)}%`;

      // Weapon ammo
      const cw = this.player.currentWeapon;
      document.getElementById('magAmmo').textContent = this.player.isReloading ? '...' : cw.mag;
      document.getElementById('reserveAmmo').textContent = cw.reserve;
      document.getElementById('blasterName').textContent = cw.spec.name;

      if (this.touch) this.touch.syncHUD(this.player);

      const slots = document.querySelectorAll('#weaponSlots .weapon-slot');
      slots.forEach((el, idx) => {
        el.classList.toggle('active', idx === this.player.activeSlot);
      });
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    window.NERF.game = new NerfGame();
  });
})();
