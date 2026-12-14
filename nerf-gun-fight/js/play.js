// Phone / Player Client for Foam Blitz Party Multiplayer.
// Gives each player full-screen personal camera & controls (touch twin-stick,
// mouse+keyboard, or PS5 DualSense) while syncing live with the TV host.

import { APP_VERSION, resolveDbUrl } from './net-config.js';
import {
  PLAYER_COLORS,
  normalizeRoomCode,
  sanitizePlayerName,
  generateClientId,
} from './net-protocol.js';
import { createClientTransport } from './net-transport.js';
import { NetDebugLog } from './net-debug.js';
import { createZones, applyPackedZones } from './zones-core.js';
import { GraphicsController, computeCanvasScale } from './graphics-core.js';

const { WORLD_W, WORLD_H, MAPS, BLASTERS } = window.NERF.CONSTANTS;
const { clamp } = window.NERF.PHYSICS;

const NAME_STORAGE_KEY = 'foam-blitz-player-name';

class PhoneClientApp {
  constructor() {
    this.canvas = document.getElementById('gameCanvas');
    this.renderer = new window.NERF.Renderer(this.canvas);
    this.sound = window.NERF.Sound;
    this.gamepad = window.NERF.Gamepad;

    this.dom = {
      joinScreen: document.getElementById('joinScreen'),
      waitScreen: document.getElementById('waitScreen'),
      phoneEndScreen: document.getElementById('phoneEndScreen'),
      hud: document.getElementById('hud'),
      joinError: document.getElementById('joinError'),
      roomInput: document.getElementById('roomInput'),
      nameInput: document.getElementById('nameInput'),
      colorSwatches: document.getElementById('colorSwatches'),
      joinBtn: document.getElementById('joinBtn'),
      waitRoomTag: document.getElementById('waitRoomTag'),
      waitPlayerName: document.getElementById('waitPlayerName'),
      waitMatchInfo: document.getElementById('waitMatchInfo'),
      waitLinkPill: document.getElementById('waitLinkPill'),
      waitRoster: document.getElementById('waitRoster'),
      readyBtn: document.getElementById('readyBtn'),
      phonePadBadge: document.getElementById('phonePadBadge'),
      phonePadStatus: document.getElementById('phonePadStatus'),
      linkBadge: document.getElementById('linkBadge'),
      muteBtn: document.getElementById('muteBtn'),
      tagFeed: document.getElementById('tagFeed'),
      banner: document.getElementById('banner'),
      respawnBanner: document.getElementById('respawnBanner'),
      respawnText: document.getElementById('respawnText'),
      blueLabel: document.getElementById('blueLabel'),
      orangeLabel: document.getElementById('orangeLabel'),
      blueScore: document.getElementById('blueScore'),
      orangeScore: document.getElementById('orangeScore'),
      hudModeBadge: document.getElementById('hudModeBadge'),
      hudTimer: document.getElementById('hudTimer'),
      zoneBar: document.getElementById('zoneBar'),
      hpBar: document.getElementById('hpBar'),
      shieldBar: document.getElementById('shieldBar'),
      hpText: document.getElementById('hpText'),
      shieldText: document.getElementById('shieldText'),
      dashCd: document.getElementById('dashCd'),
      nadeCd: document.getElementById('nadeCd'),
      weaponSlots: document.getElementById('weaponSlots'),
      magAmmo: document.getElementById('magAmmo'),
      reserveAmmo: document.getElementById('reserveAmmo'),
      blasterName: document.getElementById('blasterName'),
      phoneResultBadge: document.getElementById('phoneResultBadge'),
      phoneResultTitle: document.getElementById('phoneResultTitle'),
      phoneResultSub: document.getElementById('phoneResultSub'),
      phoneEndStats: document.getElementById('phoneEndStats'),
      debugModal: document.getElementById('debugModal'),
      debugLogBox: document.getElementById('debugLogBox'),
      debugMetaLine: document.getElementById('debugMetaLine'),
      phoneVersionPill: document.getElementById('phoneVersionPill'),
      phoneWaitFsBtn: document.getElementById('phoneWaitFsBtn'),
      phoneHudFsBtn: document.getElementById('phoneHudFsBtn'),
    };

    this.debugLog = new NetDebugLog('phone-client');
    this.debugLog.info('version', APP_VERSION);
    if (this.dom.phoneVersionPill) this.dom.phoneVersionPill.textContent = APP_VERSION;
    window.NERF.debugLog = this.debugLog;

    const params = new URLSearchParams(location.search);
    this.dbUrl = resolveDbUrl(location.search);
    this.playerId = generateClientId('p');
    this.roomCode = normalizeRoomCode(params.get('room') || '');
    this.teamPref = 'auto';
    this.selectedColor = PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)].hex;
    this.isReady = false;

    this.state = 'join'; // join | lobby | playing | gameover
    this.time = 0;
    this.selectedMode = 'squad';
    this.selectedMap = 'livingroom';
    this.matchTimer = 150;
    this.blueScore = 0;
    this.orangeScore = 0;
    this.scoreLimit = 15;
    this.waveNumber = 1;

    this.mapConfig = MAPS.livingroom;
    this.obstacles = [];
    this.forts = [];
    this.zones = [];
    this.zonePillEls = [];
    this.fighters = [];
    this.fighterMap = new Map();
    this.player = null;
    this.darts = [];
    this.floorDarts = [];
    this.bombs = [];
    this.pickups = [];
    this.particles = [];
    this.floatingTexts = [];
    this.hidePlayerOverlays = false;

    this.camX = WORLD_W / 2;
    this.camY = WORLD_H / 2;
    this.shake = 0;

    // Input state & monotonic edge counters for lossless discrete actions
    this.keys = {};
    this.mouseDown = false;
    this.mouseScreenX = window.innerWidth / 2;
    this.mouseScreenY = window.innerHeight / 2;
    this.padInput = null;
    this.aimAngleLocal = 0;
    this.localWeaponSlot = 0;
    this.tapCount = 0;
    this.dashCount = 0;
    this.bombCount = 0;
    this.reloadCount = 0;
    this.pendingSwap = -1;
    this.pendingBombTarget = null;
    this.inputSeq = 0;
    this.inputSendAccum = 0;

    this.transport = null;
    this.weaponSlotEls = [];
    this.lastBoxSig = '';
    this.hudAccum = 0;
    this.gfx = new GraphicsController('auto', 'balanced');
    this.renderer?.setQuality?.(this.gfx.preset);

    this.resize();
    this.buildJoinUI();
    this.bindEvents();
    if (window.NERF.TouchControls) this.touch = new window.NERF.TouchControls(this);
    this.buildWeaponSlotsUI();

    const stopLoop = () => {
      this._leaving = true;
      if (this._rafId) { cancelAnimationFrame(this._rafId); this._rafId = 0; }
    };
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 150));
    window.addEventListener('beforeunload', () => { stopLoop(); this.transport?.leave(); });
    window.addEventListener('pagehide', (e) => { stopLoop(); if (!e.persisted) this.transport?.leave(); });
    window.addEventListener('pageshow', (e) => {
      if (e && e.persisted && this._leaving) {
        this._leaving = false;
        this.lastTime = performance.now();
        if (!this._rafId) this._rafId = requestAnimationFrame((t) => this.loop(t));
      }
    });
    document.querySelectorAll('a[href]').forEach((a) => {
      a.addEventListener('click', () => { stopLoop(); this.transport?.leave(); });
    });

    this.lastTime = performance.now();
    this._leaving = false;
    this._rafId = requestAnimationFrame((t) => this.loop(t));
  }

  resize() {
    const cssW = Math.max(1, window.innerWidth);
    const cssH = Math.max(1, window.innerHeight);
    const scaled = computeCanvasScale(cssW, cssH, window.devicePixelRatio || 1, this.gfx.level);
    const zoom = Math.max(0.5, Math.min(1, cssW / 1100, cssH / 640));
    this.canvas.width = scaled.width;
    this.canvas.height = scaled.height;
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    this.view = { dpr: scaled.dpr, cssW, cssH, zoom, w: cssW / zoom, h: cssH / zoom };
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

  buildJoinUI() {
    this.dom.roomInput.value = this.roomCode;
    try {
      const savedName = localStorage.getItem(NAME_STORAGE_KEY);
      if (savedName) this.dom.nameInput.value = savedName;
    } catch { /* ignore */ }

    this.dom.colorSwatches.replaceChildren();
    PLAYER_COLORS.forEach((col) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `color-swatch${col.hex === this.selectedColor ? ' active' : ''}`;
      btn.style.background = col.hex;
      btn.setAttribute('aria-label', col.name);
      btn.addEventListener('click', () => {
        this.selectedColor = col.hex;
        this.dom.colorSwatches.querySelectorAll('.color-swatch').forEach((el) => {
          el.classList.toggle('active', el === btn);
        });
      });
      this.dom.colorSwatches.append(btn);
    });
  }

  buildWeaponSlotsUI() {
    this.dom.weaponSlots.replaceChildren();
    this.weaponSlotEls = [];
    BLASTERS.forEach((spec, idx) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `weapon-slot${idx === 0 ? ' active' : ''}`;
      const num = document.createElement('div');
      num.className = 'slot-num';
      num.textContent = `[${spec.slot}]`;
      const name = document.createElement('div');
      name.className = 'slot-name';
      name.textContent = spec.shortName;
      el.append(num, name);
      el.addEventListener('click', () => {
        if (this.state === 'playing') this.switchPlayerWeapon(idx);
      });
      this.dom.weaponSlots.append(el);
      this.weaponSlotEls.push(el);
    });
  }

  bindEvents() {
    this.dom.roomInput.addEventListener('input', () => {
      this.dom.roomInput.value = normalizeRoomCode(this.dom.roomInput.value);
    });

    document.querySelectorAll('#teamPrefOptions .pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#teamPrefOptions .pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.teamPref = btn.dataset.team;
      });
    });

    this.dom.joinBtn.addEventListener('click', () => this.joinRoom());
    this.dom.nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.joinRoom();
    });

    this.dom.readyBtn.addEventListener('click', async () => {
      const nextReady = !this.isReady;
      this.isReady = nextReady;
      this.dom.readyBtn.textContent = nextReady ? '✓ READY! (TAP TO UNREADY)' : 'TAP WHEN READY ✓';
      this.debugLog.info('ready-tap', `ready=${nextReady}`);
      try {
        await this.transport?.updateProfile({ ready: nextReady });
      } catch (err) {
        this.debugLog.err('ready-fail', err.message || String(err));
        this.isReady = !nextReady;
        this.dom.readyBtn.textContent = this.isReady ? '✓ READY! (TAP TO UNREADY)' : 'TAP WHEN READY ✓';
        this.dom.waitMatchInfo.textContent = `Could not sync Ready (${err.message || 'network error'}) — tap again`;
      }
    });

    const renderDebugModal = () => {
      this.dom.debugMetaLine.textContent = `Room ${this.roomCode || '----'} • ${this.playerId} • state=${this.state}`;
      this.dom.debugLogBox.replaceChildren();
      this.debugLog.entries.forEach((e) => {
        const div = document.createElement('div');
        if (e.level === 'warn') div.className = 'debug-line-warn';
        else if (e.level === 'err') div.className = 'debug-line-err';
        const sec = (e.relMs / 1000).toFixed(2).padStart(6, ' ');
        div.textContent = `[+${sec}s] ${e.tag}${e.detail ? `: ${e.detail}` : ''}`;
        this.dom.debugLogBox.append(div);
      });
      this.dom.debugLogBox.scrollTop = this.dom.debugLogBox.scrollHeight;
    };
    const openDebug = () => {
      renderDebugModal();
      this.dom.debugModal.classList.remove('hidden');
    };
    document.getElementById('phoneWaitDebugBtn').addEventListener('click', openDebug);
    document.getElementById('phoneHudDebugBtn').addEventListener('click', openDebug);
    document.getElementById('closeDebugBtn').addEventListener('click', () => {
      this.dom.debugModal.classList.add('hidden');
    });
    document.getElementById('copyDebugBtn').addEventListener('click', async (e) => {
      const text = this.debugLog.formatText({
        version: APP_VERSION,
        room: this.roomCode,
        playerId: this.playerId,
        playerName: this.playerName,
        state: this.state,
        dbUrl: this.dbUrl || '(demo)',
      });
      try {
        await navigator.clipboard.writeText(text);
        e.currentTarget.textContent = '✓ COPIED!';
        setTimeout(() => { e.currentTarget.textContent = '📋 COPY LOG'; }, 1500);
      } catch {
        e.currentTarget.textContent = 'SELECT & COPY ABOVE';
      }
    });
    this.debugLog.subscribe(() => {
      if (!this.dom.debugModal.classList.contains('hidden')) renderDebugModal();
    });

    const leaveAll = () => {
      this.transport?.leave();
      this.transport = null;
      this.state = 'join';
      document.body.classList.remove('playing');
      this.dom.hud.classList.add('hidden');
      this.dom.waitScreen.classList.add('hidden');
      this.dom.phoneEndScreen.classList.add('hidden');
      this.dom.joinScreen.classList.remove('hidden');
    };

    document.getElementById('leaveLobbyBtn').addEventListener('click', leaveAll);
    document.getElementById('leaveMatchBtn').addEventListener('click', leaveAll);
    document.getElementById('phoneLeaveEndBtn').addEventListener('click', leaveAll);

    this.dom.muteBtn.addEventListener('click', () => {
      const muted = this.sound.toggleMute();
      this.dom.muteBtn.textContent = muted ? '🔇' : '🔊';
    });

    const rootEl = document.documentElement;
    const canFs = Boolean(rootEl.requestFullscreen || rootEl.webkitRequestFullscreen);
    const isFs = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    const syncFsButtons = () => {
      const icon = isFs() ? '↙' : '⛶';
      if (this.dom.phoneWaitFsBtn) this.dom.phoneWaitFsBtn.textContent = icon;
      if (this.dom.phoneHudFsBtn) this.dom.phoneHudFsBtn.textContent = icon;
    };
    const toggleFullscreen = () => {
      if (!canFs) {
        const msg = 'iPhone tip: tap Share → Add to Home Screen for fullscreen!';
        if (this.state === 'playing') this.showBanner(msg);
        else this.dom.waitMatchInfo.textContent = msg;
        return;
      }
      if (isFs()) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) Promise.resolve(exit.call(document)).catch(() => {});
      } else {
        const req = rootEl.requestFullscreen || rootEl.webkitRequestFullscreen;
        if (req) Promise.resolve(req.call(rootEl)).catch(() => {});
      }
    };
    this.dom.phoneWaitFsBtn?.addEventListener('click', toggleFullscreen);
    this.dom.phoneHudFsBtn?.addEventListener('click', toggleFullscreen);
    document.addEventListener('fullscreenchange', () => { syncFsButtons(); this.resize(); });
    document.addEventListener('webkitfullscreenchange', () => { syncFsButtons(); this.resize(); });
    syncFsButtons();

    // Desktop keyboard & mouse controls (for laptops / Fire Tablets with keyboards)
    window.addEventListener('keydown', (e) => {
      this.keys[e.code] = true;
      if (this.state !== 'playing') return;
      if (e.code === 'Digit1') this.switchPlayerWeapon(0);
      else if (e.code === 'Digit2') this.switchPlayerWeapon(1);
      else if (e.code === 'Digit3') this.switchPlayerWeapon(2);
      else if (e.code === 'Digit4') this.switchPlayerWeapon(3);
      else if (e.code === 'KeyR') this.requestReload();
      else if (e.code === 'Space' || e.code === 'ShiftLeft') {
        e.preventDefault();
        this.triggerDash();
      } else if (e.code === 'KeyE' || e.code === 'KeyQ') {
        const w = this.screenToWorld(this.mouseScreenX, this.mouseScreenY);
        this.throwDartBomb(this.player, w.x, w.y);
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
    });

    this.canvas.addEventListener('mousemove', (e) => {
      this.mouseScreenX = e.clientX;
      this.mouseScreenY = e.clientY;
      if (this.gamepad && (e.movementX || e.movementY)) {
        this.gamepad.usingGamepadAim = false;
      }
    });

    if (this.gamepad) {
      const syncPadBadge = (info) => {
        if (info) {
          const label = info.isDualSense ? '🎮 PS5' : '🎮 PAD';
          this.dom.phonePadBadge.textContent = label;
          this.dom.phonePadBadge.classList.remove('hidden');
          this.dom.phonePadStatus.classList.remove('hidden');
          this.dom.phonePadStatus.classList.add('connected');
          this.debugLog.info('gamepad', `Connected: ${info.name}`);
        } else {
          this.dom.phonePadBadge.classList.add('hidden');
          this.dom.phonePadStatus.classList.add('hidden');
          this.dom.phonePadStatus.classList.remove('connected');
        }
      };
      this.gamepad.onConnectionChange = syncPadBadge;
      if (this.gamepad.connectedName) {
        syncPadBadge({ name: this.gamepad.connectedName, isDualSense: this.gamepad.isDualSense });
      }
    }

    this.canvas.addEventListener('mousedown', (e) => {
      if (this.state !== 'playing') return;
      this.sound.ensureContext();
      if (e.button === 0) {
        this.mouseDown = true;
        this.tryPlayerShoot();
      } else if (e.button === 2) {
        const w = this.screenToWorld(e.clientX, e.clientY);
        this.throwDartBomb(this.player, w.x, w.y);
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  showJoinError(msg) {
    this.dom.joinError.textContent = msg;
    this.dom.joinError.classList.remove('hidden');
  }

  async joinRoom() {
    this.sound.ensureContext();
    this.dom.joinError.classList.add('hidden');

    const code = normalizeRoomCode(this.dom.roomInput.value);
    if (code.length !== 4) {
      this.showJoinError('Enter the 4-letter Room Code shown on the TV.');
      return;
    }

    const name = sanitizePlayerName(this.dom.nameInput.value, `Nerfer${Math.floor(10 + Math.random() * 89)}`);
    try { localStorage.setItem(NAME_STORAGE_KEY, name); } catch { /* ignore */ }

    this.roomCode = code;
    this.playerName = name;
    this.isReady = false;
    this.dom.joinBtn.disabled = true;
    this.dom.joinBtn.textContent = 'JOINING…';

    this.transport = createClientTransport({
      roomCode: this.roomCode,
      dbUrl: this.dbUrl,
      playerId: this.playerId,
      log: this.debugLog,
      profile: {
        name: this.playerName,
        color: this.selectedColor,
        teamPref: this.teamPref,
        ready: false,
      },
      onMeta: (meta) => this.handleMeta(meta),
      onPlayersChange: (list) => this.renderWaitRoster(list),
      onState: (snap) => this.applyHostSnapshot(snap),
      onEvent: (evt) => this.handleHostEvent(evt),
      onLinkChange: (link) => this.updateLinkUI(link),
    });

    try {
      await this.transport.join();
      this.dom.waitRoomTag.textContent = `ROOM ${this.roomCode}`;
      this.dom.waitPlayerName.textContent = this.playerName;
      this.dom.readyBtn.textContent = 'TAP WHEN READY ✓';
      // Only enter waiting lobby if handleMeta didn't already put us into a live match
      if (this.state === 'join') {
        this.state = 'lobby';
        this.dom.joinScreen.classList.add('hidden');
        this.dom.waitScreen.classList.remove('hidden');
      }
    } catch (err) {
      this.showJoinError(err.message || 'Could not join room. Check the TV screen and try again.');
      this.transport?.leave();
      this.transport = null;
    } finally {
      this.dom.joinBtn.disabled = false;
      this.dom.joinBtn.textContent = 'JOIN LOBBY';
    }
  }

  updateLinkUI(link) {
    const isFast = link === 'p2p' || link === 'local';
    const label = link === 'p2p' ? '⚡ P2P FAST' : link === 'local' ? 'LOCAL TAB' : '☁️ CLOUD';
    this.dom.waitLinkPill.textContent = label;
    this.dom.waitLinkPill.className = `net-pill${isFast ? ' live' : ''}`;
    this.dom.linkBadge.textContent = label;
    this.dom.linkBadge.className = `link-badge${isFast ? ' p2p' : ''}`;
  }

  handleMeta(meta) {
    if (!meta) return;
    this.selectedMode = meta.mode || this.selectedMode;
    this.selectedMap = meta.map || this.selectedMap;
    this.loadMapGeometry(this.selectedMap);

    const modeName = this.selectedMode === 'squad'
      ? 'Squad 3v3'
      : this.selectedMode === 'zones'
        ? 'Zone Control (A/B/C)'
        : this.selectedMode === 'ffa'
          ? 'Free-For-All'
          : 'Co-op Waves';
    const mapName = this.mapConfig?.name || 'Arena';
    this.dom.waitMatchInfo.textContent = `${modeName} • ${mapName}${meta.fillBots ? ' • AI Bots ON' : ''}`;

    if (meta.phase === 'playing' && this.state !== 'playing') {
      this.enterPlayingState();
    } else if (meta.phase === 'lobby' && (this.state === 'playing' || this.state === 'gameover')) {
      this.enterLobbyState();
    }
  }

  loadMapGeometry(mapKey) {
    const cfg = MAPS[mapKey] || MAPS.livingroom;
    const mapChanged = this.mapConfig !== cfg || this.obstacles.length === 0;
    if (mapChanged) {
      this.mapConfig = cfg;
      this.obstacles = cfg.obstacles.map((ob) => ({ ...ob, maxHp: ob.hp }));
      this.forts = (cfg.forts || []).map((ft) => ({ ...ft, roofAlpha: 0.92 }));
    }
    this.syncZoneGeometry();
  }

  syncZoneGeometry() {
    if (this.selectedMode === 'zones') {
      if (!this.zones.length && this.mapConfig?.zones?.length) {
        this.zones = createZones(this.mapConfig.zones);
      }
      if (this.zonePillEls.length !== this.zones.length) {
        this.dom.zoneBar.replaceChildren();
        this.zonePillEls = [];
        this.zones.forEach((z) => {
          const pill = document.createElement('div');
          pill.className = 'zone-pill';
          const lbl = document.createElement('span');
          lbl.textContent = z.id;
          const sub = document.createElement('small');
          pill.append(lbl, sub);
          this.dom.zoneBar.append(pill);
          this.zonePillEls.push({ pill, sub });
        });
      }
      this.dom.zoneBar.classList.remove('hidden');
    } else {
      this.zones = [];
      this.zonePillEls = [];
      this.dom.zoneBar.replaceChildren();
      this.dom.zoneBar.classList.add('hidden');
    }
  }

  enterPlayingState() {
    this.state = 'playing';
    document.body.classList.add('playing');
    this.dom.joinScreen.classList.add('hidden');
    this.dom.waitScreen.classList.add('hidden');
    this.dom.phoneEndScreen.classList.add('hidden');
    this.dom.hud.classList.remove('hidden');
    this.dom.tagFeed.replaceChildren();
    this.resize();
    this.showBanner('BATTLE LIVE!');
  }

  enterLobbyState() {
    this.state = 'lobby';
    this.mouseDown = false;
    document.body.classList.remove('playing');
    this.dom.hud.classList.add('hidden');
    this.dom.phoneEndScreen.classList.add('hidden');
    this.dom.waitScreen.classList.remove('hidden');
  }

  renderWaitRoster(list) {
    this.dom.waitRoster.replaceChildren();
    for (const p of list) {
      const item = document.createElement('div');
      item.className = `roster-item${p.ready ? ' ready' : ''}`;
      const who = document.createElement('div');
      who.className = 'roster-who';
      const sw = document.createElement('span');
      sw.className = 'roster-swatch';
      sw.style.background = p.color || '#0095ff';
      const nm = document.createElement('div');
      nm.className = 'roster-name';
      nm.textContent = `${p.name}${p.id === this.playerId ? ' (You)' : ''}${p.ready ? ' ✓' : ''}`;
      who.append(sw, nm);
      item.append(who);
      this.dom.waitRoster.append(item);
    }
  }

  showBanner(text) {
    this.dom.banner.textContent = text;
    this.dom.banner.classList.remove('hidden');
    clearTimeout(this._bannerTimer);
    this._bannerTimer = setTimeout(() => this.dom.banner.classList.add('hidden'), 2000);
  }

  addTagFeed(text) {
    const item = document.createElement('div');
    item.className = 'tag-item';
    item.textContent = text;
    this.dom.tagFeed.prepend(item);
    while (this.dom.tagFeed.children.length > 4) {
      this.dom.tagFeed.removeChild(this.dom.tagFeed.lastChild);
    }
    setTimeout(() => {
      if (item.parentNode === this.dom.tagFeed) this.dom.tagFeed.removeChild(item);
    }, 4000);
  }

  handleHostEvent(evt) {
    if (!evt) return;
    if (evt.type === 'matchStart') {
      this.selectedMode = evt.mode || this.selectedMode;
      this.selectedMap = evt.map || this.selectedMap;
      this.loadMapGeometry(this.selectedMap);
      this.enterPlayingState();
    } else if (evt.type === 'backToLobby') {
      this.enterLobbyState();
    } else if (evt.type === 'banner' && evt.text) {
      this.showBanner(evt.text);
    } else if (evt.type === 'tagFeed' && evt.text) {
      this.addTagFeed(evt.text);
      if (evt.attackerId === this.playerId) this.sound.playTag(true);
      else if (evt.victimId === this.playerId) this.sound.playTag(false);
    } else if (evt.type === 'keyPlay') {
      if (evt.attackerId === this.playerId) {
        this.sound.playKeyPlay();
        this.showBanner(`★ ${evt.badge} — ON TV REPLAY!`);
      }
    } else if (evt.type === 'sfx') {
      if (evt.sfx === 'bomb') this.sound.playBomb();
      else if (evt.sfx === 'pickup' && evt.playerId === this.playerId) this.sound.playPickup();
      else if (evt.sfx === 'dash' && evt.playerId === this.playerId) this.sound.playDash();
      else if (evt.sfx === 'hit' && (evt.victimId === this.playerId || evt.attackerId === this.playerId)) {
        this.sound.playHit(Boolean(evt.hitShield), 1);
        if (evt.victimId === this.playerId && this.gamepad && this.padInput) {
          this.gamepad.rumble(0.55, 0.6, 120);
        }
      }
    } else if (evt.type === 'matchEnd' && evt.result) {
      this.showMatchEnd(evt.result, evt.potgAttacker);
    } else if (evt.type === 'kicked' && evt.targetId === this.playerId) {
      this.transport?.leave();
      this.state = 'join';
      this.dom.hud.classList.add('hidden');
      this.dom.waitScreen.classList.add('hidden');
      this.dom.joinScreen.classList.remove('hidden');
      this.showJoinError('You were removed from the lobby by the TV host.');
    }
  }

  showMatchEnd(res, potgAttacker) {
    this.state = 'gameover';
    this.mouseDown = false;
    document.body.classList.remove('playing');
    this.dom.hud.classList.add('hidden');
    this.dom.phoneEndScreen.classList.remove('hidden');

    const me = res.standings.find((s) => s.id === this.playerId) || { tags: 0, deaths: 0, damageDealt: 0, dartsScavenged: 0 };
    const isPotg = potgAttacker && potgAttacker === this.playerName;
    this.dom.phoneResultBadge.textContent = isPotg ? '🏆 PLAY OF THE GAME!' : 'MATCH COMPLETE';
    this.dom.phoneResultTitle.textContent = res.title;
    this.dom.phoneResultSub.textContent = res.subtitle;

    this.dom.phoneEndStats.replaceChildren();
    [
      [String(me.tags), 'Rivals Tagged'],
      [String(me.deaths), 'Times Tagged'],
      [String(me.damageDealt), 'Foam Damage'],
      [String(me.dartsScavenged), 'Darts Scavenged'],
    ].forEach(([val, lbl]) => {
      const box = document.createElement('div');
      box.className = 'stat-box';
      const v = document.createElement('div');
      v.className = 'val';
      v.textContent = val;
      const l = document.createElement('div');
      l.className = 'lbl';
      l.textContent = lbl;
      box.append(v, l);
      this.dom.phoneEndStats.append(box);
    });
    this.sound.playVictory(true);
  }

  /** Apply authoritative compact snapshot from the TV host. */
  applyHostSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return;
    this.time = snap.t ?? this.time;
    this.selectedMode = snap.md || this.selectedMode;
    if (snap.mp && snap.mp !== this.selectedMap) {
      this.selectedMap = snap.mp;
      this.loadMapGeometry(snap.mp);
    } else {
      this.syncZoneGeometry();
    }
    if (snap.z && snap.z.length && this.zones.length) {
      applyPackedZones(this.zones, snap.z);
    }
    this.matchTimer = snap.mt ?? this.matchTimer;
    this.blueScore = snap.bs ?? this.blueScore;
    this.orangeScore = snap.os ?? this.orangeScore;
    this.scoreLimit = snap.sl ?? this.scoreLimit;
    this.waveNumber = snap.wn ?? this.waveNumber;

    if (snap.st === 'playing' && this.state === 'lobby') {
      this.enterPlayingState();
    }

    // Reconcile fighters (keeping smooth interpolation targets)
    const seen = new Set();
    const list = [];
    for (let i = 0; i < (snap.f || []).length; i += 1) {
      const sf = snap.f[i];
      seen.add(sf.id);
      let f = this.fighterMap.get(sf.id);
      const spec = BLASTERS[sf.sl] || BLASTERS[0];
      if (!f) {
        f = {
          id: sf.id,
          name: sf.n,
          team: sf.tm,
          color: sf.c,
          isPlayer: sf.id === this.playerId,
          isHuman: Boolean(sf.h),
          isBoss: Boolean(sf.b),
          radius: sf.b ? 28 : 20,
          x: sf.x,
          y: sf.y,
          tx: sf.x,
          ty: sf.y,
          vx: sf.vx,
          vy: sf.vy,
          angle: sf.ang,
          tang: sf.ang,
          hp: sf.hp,
          maxHp: sf.mhp,
          shield: sf.sh,
          maxShield: sf.msh,
          activeSlot: sf.sl,
          weapons: BLASTERS.map((s) => ({ spec: s, mag: s.magSize, reserve: s.startReserve })),
          currentWeapon: { spec, mag: sf.mag, reserve: sf.res },
          isReloading: sf.rl > 0,
          reloadTimer: sf.rl,
          reloadDuration: sf.rld || 1,
          dashCooldown: sf.dc,
          dashMaxCooldown: 2.4,
          bombCooldown: sf.bc,
          bombMaxCooldown: 7.0,
          overdriveTimer: sf.ov,
          invulnTimer: sf.iv,
          hitFlashTimer: sf.hf,
          recoilOffset: sf.rc,
          barrelSpin: sf.bs,
          walkPhase: sf.wp,
          alive: Boolean(sf.a),
          respawnTimer: sf.rt,
          tags: sf.tg,
          deaths: sf.dt,
          damageDealt: sf.dm,
          dartsScavenged: sf.sc,
          streak: sf.st || 0,
          startReload: () => this.requestReload(),
        };
        this.fighterMap.set(sf.id, f);
      } else {
        const wasAlive = f.alive;
        f.name = sf.n;
        f.team = sf.tm;
        f.color = sf.c;
        f.alive = Boolean(sf.a);
        // Snap immediately on respawn
        if (!wasAlive && f.alive) {
          f.x = sf.x;
          f.y = sf.y;
        }
        f.tx = sf.x;
        f.ty = sf.y;
        f.vx = sf.vx;
        f.vy = sf.vy;
        f.tang = sf.ang;
        f.hp = sf.hp;
        f.maxHp = sf.mhp;
        f.shield = sf.sh;
        f.maxShield = sf.msh;
        f.activeSlot = sf.sl;
        f.currentWeapon = { spec, mag: sf.mag, reserve: sf.res };
        f.isReloading = sf.rl > 0;
        f.reloadTimer = sf.rl;
        f.reloadDuration = sf.rld || 1;
        f.dashCooldown = sf.dc;
        f.bombCooldown = sf.bc;
        f.overdriveTimer = sf.ov;
        f.invulnTimer = sf.iv;
        f.hitFlashTimer = sf.hf;
        f.recoilOffset = sf.rc;
        f.barrelSpin = sf.bs;
        f.walkPhase = sf.wp;
        f.respawnTimer = sf.rt;
        f.tags = sf.tg;
        f.deaths = sf.dt;
        f.damageDealt = sf.dm;
        f.dartsScavenged = sf.sc;
        f.streak = sf.st || 0;
      }

      if (f.id === this.playerId) {
        this.player = f;
        this.localWeaponSlot = f.activeSlot;
      }
      list.push(f);
    }

    for (const id of [...this.fighterMap.keys()]) {
      if (!seen.has(id)) this.fighterMap.delete(id);
    }
    this.fighters = list;

    // Darts
    this.darts = (snap.d || []).map((d) => ({
      x: d[0], y: d[1], vx: d[2], vy: d[3], angle: d[4],
      radius: d[5], length: d[6], color: d[7], tipColor: d[8],
    }));

    // Bombs
    this.bombs = (snap.b || []).map((b) => ({ x: b[0], y: b[1], progress: b[2] }));

    // Pickups
    this.pickups = (snap.p || []).map((p) => ({ x: p[0], y: p[1], type: p[2], label: p[3], color: p[4] }));

    // Floor darts
    this.floorDarts = (snap.fd || []).map((fd) => ({
      x: fd[0], y: fd[1], angle: fd[2], color: fd[3], tipColor: fd[4],
    }));

    // Update destructible cardboard box states only when boxes actually change (zero per-snapshot clone churn)
    if (snap.bx && this.mapConfig) {
      let sig = '';
      for (let i = 0; i < snap.bx.length; i += 1) {
        sig += `${snap.bx[i][0]},${snap.bx[i][1]}:${snap.bx[i][2]};`;
      }
      if (sig !== this.lastBoxSig) {
        this.lastBoxSig = sig;
        const boxMap = new Map();
        for (const bx of snap.bx) boxMap.set(`${bx[0]},${bx[1]}`, bx);
        const nextObs = [];
        for (const ob of this.mapConfig.obstacles) {
          if (ob.type !== 'box') {
            nextObs.push(ob);
          } else {
            const live = boxMap.get(`${Math.round(ob.x)},${Math.round(ob.y)}`);
            if (live) nextObs.push({ ...ob, hp: live[2], maxHp: live[3] });
          }
        }
        this.obstacles = nextObs;
      }
    }
  }

  // ---- Input helpers matching TouchControls interface ----
  getPlayerMoveInput() {
    let mx = 0;
    let my = 0;
    if (this.keys.KeyW || this.keys.ArrowUp) my -= 1;
    if (this.keys.KeyS || this.keys.ArrowDown) my += 1;
    if (this.keys.KeyA || this.keys.ArrowLeft) mx -= 1;
    if (this.keys.KeyD || this.keys.ArrowRight) mx += 1;
    if (this.padInput) {
      mx += this.padInput.moveX;
      my += this.padInput.moveY;
    }
    if (this.touch && this.touch.active) {
      mx += this.touch.moveX;
      my += this.touch.moveY;
    }
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    return { x: mx, y: my };
  }

  tryPlayerShoot() {
    this.tapCount += 1;
    if (this.player?.currentWeapon?.spec) {
      this.sound.playShoot(this.player.currentWeapon.spec.sound, 0.7);
    }
    this.flushInput(true);
  }

  triggerDash() {
    this.dashCount += 1;
    this.flushInput(true);
  }

  throwDartBomb(_fighter, tx, ty) {
    this.bombCount += 1;
    this.pendingBombTarget = { x: Math.round(tx), y: Math.round(ty) };
    this.flushInput(true);
  }

  requestReload() {
    this.reloadCount += 1;
    this.sound.playReload();
    this.flushInput(true);
  }

  switchPlayerWeapon(slotIdx) {
    if (slotIdx < 0 || slotIdx >= BLASTERS.length) return;
    this.localWeaponSlot = slotIdx;
    this.pendingSwap = slotIdx;
    this.sound.playReload();
    this.flushInput(true);
  }

  flushInput(urgent = false) {
    if (!this.transport || this.state !== 'playing') return;
    const move = this.getPlayerMoveInput();
    const touchFire = Boolean(this.touch && this.touch.active && (this.touch.firing || this.touch.tapShots > 0));
    const padFire = Boolean(this.padInput && this.padInput.state.r2);
    const firing = touchFire || padFire || this.mouseDown;

    this.inputSeq += 1;
    const packet = {
      mx: Math.round(move.x * 100) / 100,
      my: Math.round(move.y * 100) / 100,
      ang: Math.round(this.aimAngleLocal * 100) / 100,
      fire: firing,
      tap: this.tapCount,
      dash: this.dashCount,
      bomb: this.bombCount,
      reload: this.reloadCount,
      swap: this.pendingSwap,
      seq: this.inputSeq,
    };
    if (this.pendingBombTarget) {
      packet.bombX = this.pendingBombTarget.x;
      packet.bombY = this.pendingBombTarget.y;
      this.pendingBombTarget = null;
    }
    this.pendingSwap = -1;
    this.transport.sendInput(packet, urgent);
  }

  updateHUD() {
    if (!this.player) return;

    if (this.selectedMode === 'squad') {
      this.dom.blueLabel.textContent = 'BLUE';
      this.dom.orangeLabel.textContent = 'ORANGE';
      this.dom.hudModeBadge.textContent = `SQUAD • TO ${this.scoreLimit}`;
      this.dom.blueScore.textContent = String(this.blueScore);
      this.dom.orangeScore.textContent = String(this.orangeScore);
    } else if (this.selectedMode === 'zones') {
      this.dom.blueLabel.textContent = 'BLUE PTS';
      this.dom.orangeLabel.textContent = 'ORANGE PTS';
      this.dom.hudModeBadge.textContent = `ZONES • TO ${this.scoreLimit}`;
      this.dom.blueScore.textContent = String(Math.floor(this.blueScore));
      this.dom.orangeScore.textContent = String(Math.floor(this.orangeScore));
      for (let i = 0; i < this.zones.length; i += 1) {
        const z = this.zones[i];
        const ref = this.zonePillEls[i];
        if (!ref) continue;
        ref.pill.className = `zone-pill${z.contested ? ' contested' : z.owner ? ` ${z.owner}` : ''}`;
        ref.sub.textContent = z.contested ? '!' : z.holdTier >= 3 ? '2×' : z.holdTier === 2 ? '1.5×' : '';
      }
    } else if (this.selectedMode === 'ffa') {
      const leader = Math.max(0, ...this.fighters.map((f) => f.tags));
      this.dom.blueLabel.textContent = 'YOU';
      this.dom.orangeLabel.textContent = 'LEADER';
      this.dom.hudModeBadge.textContent = `FFA • TO ${this.scoreLimit}`;
      this.dom.blueScore.textContent = String(this.player.tags);
      this.dom.orangeScore.textContent = String(leader);
    } else {
      const foes = this.fighters.filter((f) => f.team === 'orange' && f.alive).length;
      this.dom.blueLabel.textContent = 'TAGGED';
      this.dom.orangeLabel.textContent = 'FOES';
      this.dom.hudModeBadge.textContent = `CO-OP WAVE ${this.waveNumber}`;
      this.dom.blueScore.textContent = String(this.blueScore);
      this.dom.orangeScore.textContent = String(foes);
    }

    const secs = Math.max(0, Math.floor(this.matchTimer));
    const mm = String(Math.floor(secs / 60)).padStart(2, '0');
    const ss = String(secs % 60).padStart(2, '0');
    this.dom.hudTimer.textContent = `${mm}:${ss}`;

    const hpPct = Math.max(0, (this.player.hp / Math.max(1, this.player.maxHp)) * 100);
    const shPct = Math.max(0, (this.player.shield / Math.max(1, this.player.maxShield)) * 100);
    this.dom.hpBar.style.width = `${hpPct}%`;
    this.dom.shieldBar.style.width = `${shPct}%`;
    this.dom.hpText.textContent = `${Math.ceil(this.player.hp)} / ${this.player.maxHp}`;
    this.dom.shieldText.textContent = `${Math.ceil(this.player.shield)} / ${this.player.maxShield}`;

    const dashPct = (this.player.dashCooldown / this.player.dashMaxCooldown) * 100;
    const nadePct = (this.player.bombCooldown / this.player.bombMaxCooldown) * 100;
    this.dom.dashCd.style.width = `${Math.max(0, dashPct)}%`;
    this.dom.nadeCd.style.width = `${Math.max(0, nadePct)}%`;

    const cw = this.player.currentWeapon;
    if (cw) {
      this.dom.magAmmo.textContent = this.player.isReloading ? '…' : String(cw.mag);
      this.dom.reserveAmmo.textContent = String(cw.reserve);
      this.dom.blasterName.textContent = cw.spec.name;
    }

    for (let i = 0; i < this.weaponSlotEls.length; i += 1) {
      this.weaponSlotEls[i].classList.toggle('active', i === this.player.activeSlot);
    }

    if (this.touch) this.touch.syncHUD(this.player);

    if (!this.player.alive) {
      this.dom.respawnBanner.classList.remove('hidden');
      this.dom.respawnText.textContent = `Respawning in ${Math.max(1, Math.ceil(this.player.respawnTimer))}s…`;
    } else {
      this.dom.respawnBanner.classList.add('hidden');
    }
  }

  loop(now) {
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    if (this.state === 'lobby' && this.gamepad && this.gamepad.padCount > 0 && document.hasFocus()) {
      const gp = this.gamepad.poll();
      this.padInput = gp;
      if (gp) {
        if (this.dom.phonePadBadge.classList.contains('hidden')) {
          this.dom.phonePadBadge.textContent = this.gamepad.isDualSense ? '🎮 PS5' : '🎮 PAD';
          this.dom.phonePadBadge.classList.remove('hidden');
          this.dom.phonePadStatus.classList.remove('hidden');
          this.dom.phonePadStatus.classList.add('connected');
        }
        if (gp.justPressed.cross) {
          this.dom.readyBtn.click();
        }
      }
    }

    if (this.state === 'playing') {
      // Optional gamepad polling (only active if a controller connected)
      this.padInput = this.gamepad ? this.gamepad.poll() : null;
      if (this.padInput) {
        if (this.dom.phonePadBadge.classList.contains('hidden')) {
          this.dom.phonePadBadge.textContent = this.gamepad.isDualSense ? '🎮 PS5' : '🎮 PAD';
          this.dom.phonePadBadge.classList.remove('hidden');
        }
        const anyPad = Math.hypot(this.padInput.moveX, this.padInput.moveY) > 0.1
          || this.padInput.aimMag > 0.1
          || Object.values(this.padInput.state).some(Boolean);
        if (anyPad) this.gamepad.usingGamepadAim = true;
      }
      if (this.padInput && this.player && this.player.alive) {
        const jp = this.padInput.justPressed;
        if (jp.triangle) this.switchPlayerWeapon((this.localWeaponSlot + 1) % BLASTERS.length);
        else if (jp.l1) this.switchPlayerWeapon((this.localWeaponSlot + BLASTERS.length - 1) % BLASTERS.length);
        else if (jp.dpadUp) this.switchPlayerWeapon(0);
        else if (jp.dpadRight) this.switchPlayerWeapon(1);
        else if (jp.dpadDown) this.switchPlayerWeapon(2);
        else if (jp.dpadLeft) this.switchPlayerWeapon(3);
        if (jp.square) this.requestReload();
        if (jp.circle || jp.r1) this.triggerDash();
        if (jp.l2) {
          this.throwDartBomb(this.player, this.player.x + Math.cos(this.aimAngleLocal) * 280, this.player.y + Math.sin(this.aimAngleLocal) * 280);
        }
        if (jp.r2) {
          this.tryPlayerShoot();
          this.gamepad.rumble(0.18, 0.32, 55);
        }
      }

      // Compute local aim angle immediately so character turns responsively at 60fps
      if (this.player && this.player.alive) {
        const touchAim = this.touch && this.touch.active ? this.touch.aimAngle(this) : null;
        if (touchAim !== null) {
          this.aimAngleLocal = touchAim;
        } else if (this.touch && this.touch.active) {
          // Hold last touch aim
          if (this.touch.tapShots > 0) this.touch.tick(dt);
          if (this.player.angle !== undefined && this.touch.tapShots > 0) {
            this.aimAngleLocal = this.player.angle;
          }
        } else if (this.padInput && this.padInput.aimMag > 0.18) {
          const targetAng = Math.atan2(this.padInput.aimY, this.padInput.aimX);
          let da = targetAng - this.aimAngleLocal;
          while (da > Math.PI) da -= Math.PI * 2;
          while (da < -Math.PI) da += Math.PI * 2;
          const turn = 18 * dt;
          this.aimAngleLocal += Math.abs(da) < turn ? da : Math.sign(da) * turn;
          this.gamepad.aimOffsetX = Math.cos(this.aimAngleLocal) * 190;
          this.gamepad.aimOffsetY = Math.sin(this.aimAngleLocal) * 190;
        } else if (this.gamepad && this.gamepad.usingGamepadAim) {
          // Keep facing last gamepad aim direction when right stick returns to center
          this.gamepad.aimOffsetX = Math.cos(this.aimAngleLocal) * 190;
          this.gamepad.aimOffsetY = Math.sin(this.aimAngleLocal) * 190;
        } else {
          const w = this.screenToWorld(this.mouseScreenX, this.mouseScreenY);
          this.aimAngleLocal = Math.atan2(w.y - this.player.y, w.x - this.player.x);
        }
        this.player.angle = this.aimAngleLocal;
      }

      // Client-side interpolation & gentle local prediction at 60fps
      const lerpK = Math.min(1, dt * 16);
      const localMove = this.getPlayerMoveInput();
      for (let i = 0; i < this.fighters.length; i += 1) {
        const f = this.fighters[i];
        if (!f.alive) continue;
        if (f.id === this.playerId) {
          // Predict local step + reconcile cleanly toward host authority
          const predSpeed = 265 * (f.overdriveTimer > 0 ? 1.22 : 1);
          f.x += localMove.x * predSpeed * dt;
          f.y += localMove.y * predSpeed * dt;
          const err = Math.hypot(f.tx - f.x, f.ty - f.y);
          const blend = err > 110 ? 0.5 : Math.min(1, dt * 14);
          f.x += (f.tx - f.x) * blend;
          f.y += (f.ty - f.y) * blend;
        } else {
          f.x += (f.tx - f.x) * lerpK;
          f.y += (f.ty - f.y) * lerpK;
          let da = f.tang - f.angle;
          while (da > Math.PI) da -= Math.PI * 2;
          while (da < -Math.PI) da += Math.PI * 2;
          f.angle += da * lerpK;
        }
      }

      // Smoothly extrapolate flying darts between snapshots
      for (let i = 0; i < this.darts.length; i += 1) {
        const d = this.darts[i];
        d.x += d.vx * dt;
        d.y += d.vy * dt;
      }

      // Personal fort roof cutaway fade
      if (this.player) {
        for (let i = 0; i < this.forts.length; i += 1) {
          const ft = this.forts[i];
          const inside = this.player.x >= ft.x && this.player.x <= ft.x + ft.w
            && this.player.y >= ft.y && this.player.y <= ft.y + ft.h;
          const targetAlpha = inside ? 0.12 : 0.92;
          ft.roofAlpha += (targetAlpha - ft.roofAlpha) * Math.min(1, dt * 10);
        }

        // Personal full-screen camera centered on your fighter
        const halfW = this.view.w / 2;
        const halfH = this.view.h / 2;
        const targetCamX = clamp(this.player.x, Math.min(halfW, WORLD_W / 2), Math.max(halfW, WORLD_W - halfW));
        const targetCamY = clamp(this.player.y, Math.min(halfH, WORLD_H / 2), Math.max(halfH, WORLD_H - halfH));
        this.camX += (targetCamX - this.camX) * Math.min(1, dt * 12);
        this.camY += (targetCamY - this.camY) * Math.min(1, dt * 12);
      }

      // Adaptive FPS monitor
      const gfxTick = this.gfx.recordFrame(Math.max(0.001, (now - (this._prevRawNow || now)) / 1000));
      this._prevRawNow = now;
      if (gfxTick && gfxTick.changed) {
        this.renderer?.setQuality?.(this.gfx.preset);
        this.resize();
        this.debugLog.info('gfx-auto', `fps=${gfxTick.fps} -> ${gfxTick.level} (${this.canvas.width}x${this.canvas.height})`);
      }

      // Send input packets at 25 Hz
      this.inputSendAccum += dt;
      if (this.inputSendAccum >= 1 / 25) {
        this.inputSendAccum = 0;
        this.flushInput(false);
      }

      this.renderer.render(this);

      // Throttle HUD DOM updates to ~15 Hz to keep mobile Safari layout/style overhead tiny
      this.hudAccum += dt;
      if (this.hudAccum >= 0.066) {
        this.hudAccum = 0;
        this.updateHUD();
      }
    }

    if (this._leaving) { this._rafId = 0; return; }
    this._rafId = requestAnimationFrame((t) => this.loop(t));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  try {
    window.NERF.phoneClient = new PhoneClientApp();
  } catch (err) {
    console.error('[FoamBlitz Phone] Boot failed:', err);
    const errEl = document.getElementById('joinError');
    if (errEl) {
      errEl.classList.remove('hidden');
      errEl.textContent = `Could not start controller (cached version mismatch): ${err?.message || err} `;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mini-btn';
      btn.style.marginLeft = '8px';
      btn.textContent = '↻ Reload Latest';
      btn.addEventListener('click', () => {
        const u = new URL(location.href);
        u.searchParams.set('v', Date.now().toString(36));
        location.replace(u.toString());
      });
      errEl.appendChild(btn);
    }
  }
});
