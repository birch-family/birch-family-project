// TV Host & Announcer Mode controller for Foam Blitz Party Multiplayer.
// Manages QR lobby, Firebase RTDB + WebRTC host transport, authoritative simulation,
// dynamic director camera, PiP instant replays, and full-screen Play of the Game.

import { buildQrSvg } from './qr.js';
import { APP_VERSION, resolveDbUrl, saveOverrideDbUrl, DEFAULT_DB_URL } from './net-config.js';
import {
  generateRoomCode,
  normalizeRoomCode,
  generateClientId,
  buildJoinUrl,
  packWorldSnapshot,
} from './net-protocol.js';
import { createHostTransport } from './net-transport.js';
import { NetDebugLog } from './net-debug.js';
import { HostSimulation } from './host-sim.js';
import {
  computeDirectorCamera,
  ReplayRingBuffer,
  ReplayPlayer,
  KeyPlayTracker,
} from './announcer-core.js';
import {
  AnnouncerVoicePlayer,
  clipIdForKickoff,
  clipIdForKeyPlay,
  clipIdForZoneEvent,
  clipIdForMatchEnd,
} from './announcer-voice.js';
import { GraphicsController, computeCanvasScale } from './graphics-core.js';

const { WORLD_W, WORLD_H } = window.NERF.CONSTANTS;

class TvHostApp {
  constructor() {
    this.canvas = document.getElementById('gameCanvas');
    this.pipCanvas = document.getElementById('pipCanvas');
    this.renderer = new window.NERF.Renderer(this.canvas);
    this.pipRenderer = new window.NERF.Renderer(this.pipCanvas);
    this.sound = window.NERF.Sound;

    // Cache all DOM references once (zero DOM queries in rAF!)
    this.dom = {
      tvLobby: document.getElementById('tvLobby'),
      tvHud: document.getElementById('tvHud'),
      tvPodium: document.getElementById('tvPodium'),
      potgChrome: document.getElementById('potgChrome'),
      dbSetupModal: document.getElementById('dbSetupModal'),
      qrMount: document.getElementById('qrMount'),
      lobbyRoomCode: document.getElementById('lobbyRoomCode'),
      hudRoomCode: document.getElementById('hudRoomCode'),
      joinUrlCaption: document.getElementById('joinUrlCaption'),
      openTestPhoneBtn: document.getElementById('openTestPhoneBtn'),
      netStatusPill: document.getElementById('netStatusPill'),
      playerCount: document.getElementById('playerCount'),
      rosterList: document.getElementById('rosterList'),
      rosterHint: document.getElementById('rosterHint'),
      fillBotsToggle: document.getElementById('fillBotsToggle'),
      lobbyVoiceToggle: document.getElementById('lobbyVoiceToggle'),
      tvBlueLabel: document.getElementById('tvBlueLabel'),
      tvOrangeLabel: document.getElementById('tvOrangeLabel'),
      tvBlueScore: document.getElementById('tvBlueScore'),
      tvOrangeScore: document.getElementById('tvOrangeScore'),
      tvModeBadge: document.getElementById('tvModeBadge'),
      tvTimer: document.getElementById('tvTimer'),
      tvZoneBar: document.getElementById('tvZoneBar'),
      tvTagFeed: document.getElementById('tvTagFeed'),
      tvBanner: document.getElementById('tvBanner'),
      tvChyron: document.getElementById('tvChyron'),
      chyronBadge: document.getElementById('chyronBadge'),
      chyronText: document.getElementById('chyronText'),
      camModeBtn: document.getElementById('camModeBtn'),
      tvGfxBtn: document.getElementById('tvGfxBtn'),
      voiceBtn: document.getElementById('voiceBtn'),
      tvMuteBtn: document.getElementById('tvMuteBtn'),
      tvVersionPill: document.getElementById('tvVersionPill'),
      tvFullscreenBtn: document.getElementById('tvFullscreenBtn'),
      tvHudFsBtn: document.getElementById('tvHudFsBtn'),
      pipReplay: document.getElementById('pipReplay'),
      pipBadge: document.getElementById('pipBadge'),
      pipCaption: document.getElementById('pipCaption'),
      pipProgress: document.getElementById('pipProgress'),
      potgBadge: document.getElementById('potgBadge'),
      potgHeadline: document.getElementById('potgHeadline'),
      potgProgress: document.getElementById('potgProgress'),
      podiumBadge: document.getElementById('podiumBadge'),
      podiumTitle: document.getElementById('podiumTitle'),
      podiumSubtitle: document.getElementById('podiumSubtitle'),
      podiumRows: document.getElementById('podiumRows'),
      rewatchPotgBtn: document.getElementById('rewatchPotgBtn'),
      dbUrlInput: document.getElementById('dbUrlInput'),
      debugModal: document.getElementById('debugModal'),
      debugLogBox: document.getElementById('debugLogBox'),
      debugMetaLine: document.getElementById('debugMetaLine'),
    };

    this.debugLog = new NetDebugLog('tv-host');
    this.debugLog.info('version', APP_VERSION);
    if (this.dom.tvVersionPill) this.dom.tvVersionPill.textContent = APP_VERSION;
    window.NERF.debugLog = this.debugLog;

    const params = new URLSearchParams(location.search);
    this.roomCode = normalizeRoomCode(params.get('room') || '') || generateRoomCode();
    this.hostId = generateClientId('host');
    this.dbUrl = resolveDbUrl(location.search);

    this.phase = 'lobby'; // lobby | playing | potg | podium
    this.selectedMode = 'squad';
    this.selectedMap = 'livingroom';
    this.selectedDiff = 'normal';
    this.fillBots = true;
    this.voiceEnabled = true;
    this.cameraMode = 'director'; // director | full

    this.joinedPlayers = [];
    this.lastMatchResult = null;
    this.potgClip = null;
    this.hotspot = null;
    this.cam = { x: WORLD_W / 2, y: WORLD_H / 2, zoom: 0.65 };

    this.sim = new HostSimulation({
      onTag: (info) => this.handleTagEvent(info),
      onBombExplode: (info) => this.handleBombExplode(info),
      onWaveChange: (waveNum) => this.handleWaveChange(waveNum),
      onZoneEvent: (ev) => this.handleZoneEvent(ev),
      onMatchEnd: (result) => this.handleMatchEnd(result),
      onSfx: (sfx) => this.handleSimSfx(sfx),
    });
    this.tvZonePillEls = [];

    this.ringBuffer = new ReplayRingBuffer(120);
    this.pipPlayer = new ReplayPlayer();
    this.potgPlayer = new ReplayPlayer();
    this.keyPlays = new KeyPlayTracker({ pipCooldownSec: 9.0, aftermathDelaySec: 0.48 });
    this.announcer = new AnnouncerVoicePlayer('audio');
    this.gfx = new GraphicsController('auto', 'balanced');
    this.renderer?.setQuality?.(this.gfx.preset);
    this.pipRenderer?.setQuality?.({ strokes: false, shadows: false });

    this.captureAccum = 0;
    this.netStateAccum = 0;
    this.pipRenderToggle = false;
    this.stateSeq = 0;
    this.lastHudSecond = -1;
    this.lastSpeechAt = 0;

    this.transport = null;
    this.resize();
    this.bindUI();
    this.initMenuNav();
    this.connectTransport();

    const stopLoop = () => {
      this._leaving = true;
      if (this._rafId) { cancelAnimationFrame(this._rafId); this._rafId = 0; }
    };
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('beforeunload', () => { stopLoop(); this.transport?.close(); });
    // pagehide is the unload event phones and tablets reliably fire (a page kept in the back/forward
    // cache stays open, so its room stays too).
    window.addEventListener('pagehide', (e) => { stopLoop(); if (!e.persisted) this.transport?.close(); });
    window.addEventListener('pageshow', (e) => {
      if (e && e.persisted && this._leaving) {
        this._leaving = false;
        this.lastTime = performance.now();
        if (!this._rafId) this._rafId = requestAnimationFrame((t) => this.loop(t));
      }
    });
    document.querySelectorAll('a[href]').forEach((a) => {
      a.addEventListener('click', () => { stopLoop(); this.menuNav?.destroy(); this.transport?.close(); });
    });

    this.lastTime = performance.now();
    this._leaving = false;
    this._rafId = requestAnimationFrame((t) => this.loop(t));
  }

  resize() {
    const cssW = Math.max(1, window.innerWidth);
    const cssH = Math.max(1, window.innerHeight);
    const scaled = computeCanvasScale(cssW, cssH, window.devicePixelRatio || 1, this.gfx.level);
    this.canvas.width = scaled.width;
    this.canvas.height = scaled.height;
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    this.view = { dpr: scaled.dpr, cssW, cssH, zoom: this.cam?.zoom || 0.65, w: cssW, h: cssH };

    // Size cached PiP canvas at 1x DPR (320px box looks crisp and avoids 4x overdraw)
    const pipW = Math.min(360, Math.max(220, Math.round(cssW * 0.28)));
    const pipH = Math.round(pipW * 10 / 16);
    this.pipCanvas.width = pipW;
    this.pipCanvas.height = pipH;
    this.pipView = { dpr: 1, cssW: pipW, cssH: pipH, zoom: Math.max(0.58, pipW / 540), w: 0, h: 0 };
    this.pipView.w = pipW / this.pipView.zoom;
    this.pipView.h = pipH / this.pipView.zoom;
  }

  connectTransport() {
    if (this.transport) {
      this.transport.close();
      // The old room is being deleted; a fresh code keeps that delete from racing the new room.
      this.roomCode = generateRoomCode();
    }

    this.transport = createHostTransport({
      roomCode: this.roomCode,
      dbUrl: this.dbUrl,
      hostId: this.hostId,
      log: this.debugLog,
      onPlayersChange: (list) => {
        this.joinedPlayers = list;
        this.renderRoster();
      },
      onPlayerInput: (playerId, input) => {
        this.sim.setPlayerInput(playerId, input);
      },
      onStatus: (status) => this.updateNetStatus(status),
    });

    this.renderQrAndLink();
    this.publishLobbyMeta();
    this.updateNetStatus(this.dbUrl ? 'connecting' : 'demo');
  }

  updateNetStatus(status) {
    const pill = this.dom.netStatusPill;
    if (this.transport?.mode === 'demo') {
      pill.textContent = 'LOCAL DEMO (Same Browser Tabs)';
      pill.className = 'net-pill demo';
      return;
    }
    if (status === 'online') {
      pill.textContent = '● LIVE • Firebase + WebRTC P2P';
      pill.className = 'net-pill live';
    } else if (status === 'denied') {
      pill.textContent = '⚠ Firebase Rules Blocked';
      pill.className = 'net-pill warn';
    } else {
      pill.textContent = 'Connecting to Firebase…';
      pill.className = 'net-pill warn';
    }
  }

  renderQrAndLink() {
    const isDemo = !this.dbUrl;
    const dbOverride = this.dbUrl && this.dbUrl !== DEFAULT_DB_URL ? this.dbUrl : '';
    const joinUrl = buildJoinUrl({
      origin: location.origin,
      pathname: location.pathname,
      roomCode: this.roomCode,
      demo: isDemo,
      dbOverride,
      version: APP_VERSION,
    });
    this.joinUrl = joinUrl;

    this.dom.lobbyRoomCode.textContent = this.roomCode;
    this.dom.hudRoomCode.textContent = this.roomCode;
    this.dom.joinUrlCaption.textContent = joinUrl;
    this.dom.openTestPhoneBtn.href = joinUrl;
    this.dom.qrMount.replaceChildren(buildQrSvg(joinUrl, `Scan to join room ${this.roomCode}`));
  }

  publishLobbyMeta() {
    if (!this.transport) return Promise.resolve();
    return this.transport.publishMeta({
      mode: this.selectedMode,
      map: this.selectedMap,
      diff: this.selectedDiff,
      fillBots: this.fillBots,
      phase: this.phase,
    }).catch((err) => {
      this.debugLog.err('meta-fail', err.message || String(err));
      if (String(err.message || '').includes('401')) {
        this.updateNetStatus('denied');
      }
    });
  }

  bindUI() {
    document.querySelectorAll('#tvModeOptions .pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#tvModeOptions .pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedMode = btn.dataset.mode;
        this.publishLobbyMeta();
      });
    });

    document.querySelectorAll('#tvMapOptions .pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#tvMapOptions .pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedMap = btn.dataset.map;
        this.publishLobbyMeta();
      });
    });

    document.querySelectorAll('#tvDiffOptions .pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#tvDiffOptions .pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedDiff = btn.dataset.diff;
        this.publishLobbyMeta();
      });
    });

    this.dom.fillBotsToggle.addEventListener('click', () => {
      this.fillBots = !this.fillBots;
      this.dom.fillBotsToggle.classList.toggle('active', this.fillBots);
      this.dom.fillBotsToggle.textContent = `🤖 Fill Empty Slots with Bots: ${this.fillBots ? 'ON' : 'OFF'}`;
      this.publishLobbyMeta();
    });

    const syncVoiceUI = () => {
      this.dom.lobbyVoiceToggle.classList.toggle('active', this.voiceEnabled);
      this.dom.lobbyVoiceToggle.textContent = `🎙️ Announcer Voice: ${this.voiceEnabled ? 'ON' : 'OFF'}`;
      this.dom.voiceBtn.textContent = this.voiceEnabled ? '🎙️ VOICE ON' : '🎙️ VOICE OFF';
    };

    this.dom.lobbyVoiceToggle.addEventListener('click', () => {
      this.voiceEnabled = !this.voiceEnabled;
      this.announcer.setEnabled(this.voiceEnabled);
      syncVoiceUI();
    });

    this.dom.voiceBtn.addEventListener('click', () => {
      this.voiceEnabled = !this.voiceEnabled;
      this.announcer.setEnabled(this.voiceEnabled);
      syncVoiceUI();
    });

    this.dom.camModeBtn.addEventListener('click', () => {
      this.cameraMode = this.cameraMode === 'director' ? 'full' : 'director';
      this.dom.camModeBtn.textContent = this.cameraMode === 'director' ? '🎬 AUTO CAM' : '🗺️ FULL ARENA';
    });

    this.dom.tvGfxBtn?.addEventListener('click', () => {
      this.gfx.cycleMode();
      this.renderer?.setQuality?.(this.gfx.preset);
      this.resize();
      this.dom.tvGfxBtn.textContent = this.gfx.badgeText;
      this.debugLog.info('gfx', `mode=${this.gfx.mode} level=${this.gfx.level} buf=${this.canvas.width}x${this.canvas.height}`);
    });

    this.dom.tvMuteBtn.addEventListener('click', () => {
      const muted = this.sound.toggleMute();
      this.announcer.setMuted(muted);
      this.dom.tvMuteBtn.textContent = muted ? '🔇' : '🔊';
    });

    const rootEl = document.documentElement;
    const canFs = Boolean(rootEl.requestFullscreen || rootEl.webkitRequestFullscreen);
    const isFs = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    const syncFsButtons = () => {
      const active = isFs();
      if (this.dom.tvFullscreenBtn) {
        this.dom.tvFullscreenBtn.textContent = active ? '↙ Exit Full' : '⛶ Fullscreen';
      }
      if (this.dom.tvHudFsBtn) {
        this.dom.tvHudFsBtn.textContent = active ? '↙' : '⛶';
      }
    };
    const toggleFullscreen = () => {
      if (isFs()) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) Promise.resolve(exit.call(document)).catch(() => {});
      } else {
        const req = rootEl.requestFullscreen || rootEl.webkitRequestFullscreen;
        if (req) Promise.resolve(req.call(rootEl)).catch(() => {});
      }
    };
    if (!canFs) {
      this.dom.tvFullscreenBtn?.classList.add('hidden');
      this.dom.tvHudFsBtn?.classList.add('hidden');
    } else {
      this.dom.tvFullscreenBtn?.addEventListener('click', toggleFullscreen);
      this.dom.tvHudFsBtn?.addEventListener('click', toggleFullscreen);
      document.addEventListener('fullscreenchange', () => { syncFsButtons(); this.resize(); });
      document.addEventListener('webkitfullscreenchange', () => { syncFsButtons(); this.resize(); });
      syncFsButtons();
    }

    document.getElementById('copyLinkBtn').addEventListener('click', async (e) => {
      try {
        await navigator.clipboard.writeText(this.joinUrl);
        e.currentTarget.textContent = '✓ Copied!';
        setTimeout(() => { e.currentTarget.textContent = '📋 Copy Join Link'; }, 1600);
      } catch {
        e.currentTarget.textContent = this.roomCode;
      }
    });

    document.getElementById('tvStartBtn').addEventListener('click', () => this.startMatch());
    document.getElementById('tvEndBtn').addEventListener('click', () => this.returnToLobby());
    document.getElementById('tvPlayAgainBtn').addEventListener('click', () => this.startMatch());
    document.getElementById('tvBackLobbyBtn').addEventListener('click', () => this.returnToLobby());
    document.getElementById('potgSkipBtn').addEventListener('click', () => this.showPodium());
    this.dom.rewatchPotgBtn.addEventListener('click', () => this.startPlayOfTheGame());

    // Optional Firebase URL setup modal
    document.getElementById('setupDbBtn').addEventListener('click', () => {
      this.dom.dbUrlInput.value = this.dbUrl;
      this.dom.dbSetupModal.classList.remove('hidden');
    });
    document.getElementById('closeDbModalBtn').addEventListener('click', () => {
      this.dom.dbSetupModal.classList.add('hidden');
    });
    document.getElementById('saveDbBtn').addEventListener('click', () => {
      this.dbUrl = saveOverrideDbUrl(this.dom.dbUrlInput.value);
      this.dom.dbSetupModal.classList.add('hidden');
      this.connectTransport();
    });

    const renderDebugModal = () => {
      this.dom.debugMetaLine.textContent = `Room ${this.roomCode} • ${this.transport?.mode || 'demo'} • ${this.joinedPlayers.length} joined • phase=${this.phase}`;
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
    document.getElementById('tvDebugBtn').addEventListener('click', openDebug);
    document.getElementById('tvHudDebugBtn').addEventListener('click', openDebug);
    document.getElementById('closeDebugBtn').addEventListener('click', () => {
      this.dom.debugModal.classList.add('hidden');
    });
    document.getElementById('copyDebugBtn').addEventListener('click', async (e) => {
      const text = this.debugLog.formatText({
        version: APP_VERSION,
        room: this.roomCode,
        mode: this.transport?.mode,
        dbUrl: this.dbUrl || '(demo)',
        players: this.joinedPlayers.map((p) => `${p.name}(${p.link},ready=${Boolean(p.ready)})`).join(', '),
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
  }

  initMenuNav() {
    if (!window.BirchGamepadNav?.createGamepadMenuNav) return;
    this.menuNav = window.BirchGamepadNav.createGamepadMenuNav({
      autoPoll: false,
      isActive: () => this.phase !== 'playing',
      getItems: () => {
        if (!this.dom.dbSetupModal.classList.contains('hidden')) {
          return Array.from(this.dom.dbSetupModal.querySelectorAll('button'));
        }
        if (this.phase === 'lobby') {
          return Array.from(
            this.dom.tvLobby.querySelectorAll('.hub-back-link, .pill, .toggle-chip, #tvStartBtn')
          );
        }
        if (this.phase === 'potg') {
          return [document.getElementById('potgSkipBtn')];
        }
        if (this.phase === 'podium') {
          return Array.from(this.dom.tvPodium.querySelectorAll('button'));
        }
        return [];
      },
      onStart: () => {
        if (this.phase === 'lobby' || this.phase === 'podium') this.startMatch();
      },
    });
  }

  renderRoster() {
    this.dom.playerCount.textContent = String(this.joinedPlayers.length);
    this.dom.rosterList.replaceChildren();

    if (this.joinedPlayers.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'roster-empty';
      empty.textContent = 'Waiting for phones to scan the QR code… (You can also start an all-bot Exhibition match!)';
      this.dom.rosterList.append(empty);
      return;
    }

    for (const p of this.joinedPlayers) {
      const item = document.createElement('div');
      item.className = `roster-item${p.ready ? ' ready' : ''}`;

      const who = document.createElement('div');
      who.className = 'roster-who';

      const sw = document.createElement('span');
      sw.className = 'roster-swatch';
      sw.style.background = p.color || '#0095ff';

      const textWrap = document.createElement('div');
      const nameEl = document.createElement('div');
      nameEl.className = 'roster-name';
      nameEl.textContent = `${p.name}${p.ready ? ' ✓' : ''}`;

      const metaEl = document.createElement('div');
      metaEl.className = 'roster-meta';
      const linkLabel = p.link === 'p2p'
        ? `⚡ P2P${p.rttMs ? ` ${p.rttMs}ms` : ''}`
        : p.link === 'local' ? 'LOCAL TAB' : '☁️ CLOUD';
      const teamText = p.teamPref && p.teamPref !== 'auto' ? p.teamPref.toUpperCase() : 'AUTO';
      metaEl.textContent = `${teamText} • ${linkLabel}`;

      textWrap.append(nameEl, metaEl);
      who.append(sw, textWrap);

      const actions = document.createElement('div');
      actions.className = 'roster-actions';

      const teamBtn = document.createElement('button');
      teamBtn.type = 'button';
      teamBtn.className = 'mini-btn';
      teamBtn.textContent = '⇄';
      teamBtn.setAttribute('aria-label', `Cycle team for ${p.name}`);
      teamBtn.addEventListener('click', () => {
        const order = ['auto', 'blue', 'orange'];
        const next = order[(order.indexOf(p.teamPref || 'auto') + 1) % order.length];
        this.transport?.updatePlayerRoster(p.id, { teamPref: next });
      });

      const kickBtn = document.createElement('button');
      kickBtn.type = 'button';
      kickBtn.className = 'mini-btn';
      kickBtn.textContent = '✕';
      kickBtn.setAttribute('aria-label', `Remove ${p.name}`);
      kickBtn.addEventListener('click', () => this.transport?.kickPlayer(p.id));

      actions.append(teamBtn, kickBtn);
      item.append(who, actions);
      this.dom.rosterList.append(item);
    }
  }

  startMatch() {
    this.sound.ensureContext();
    this.ringBuffer.clear();
    this.keyPlays.reset();
    this.pipPlayer.stop();
    this.potgPlayer.stop();
    this.potgClip = null;
    this.hotspot = null;
    this.dom.tvTagFeed.replaceChildren();
    this.dom.pipReplay.classList.add('hidden');
    this.dom.potgChrome.classList.add('hidden');
    this.dom.tvPodium.classList.add('hidden');
    this.dom.tvLobby.classList.add('hidden');
    this.dom.tvHud.classList.remove('hidden');

    this.sim.startMatch({
      mode: this.selectedMode,
      map: this.selectedMap,
      diff: this.selectedDiff,
      fillBots: this.fillBots,
      humans: this.joinedPlayers,
    });

    this.debugLog.info(
      'match-start',
      `mode=${this.selectedMode} map=${this.selectedMap} humans=${this.joinedPlayers.length} [${this.joinedPlayers.map((p) => p.name).join(', ')}]`
    );

    this.phase = 'playing';
    this.cam = computeDirectorCamera({
      fighters: this.sim.fighters,
      worldW: WORLD_W,
      worldH: WORLD_H,
      viewportW: this.view.cssW,
      viewportH: this.view.cssH,
      cameraMode: this.cameraMode,
    });

    this.publishLobbyMeta().then(() => {
      this.transport?.broadcastEvent({
        type: 'matchStart',
        mode: this.selectedMode,
        map: this.selectedMap,
      });
    });

    this.showBanner(
      this.selectedMode === 'waves'
        ? 'CO-OP WAVE 1 — DEFEND THE FORT!'
        : this.selectedMode === 'zones'
          ? 'ZONE CONTROL — CAPTURE A, B & C!'
          : 'FOAM BLITZ — LIVE!'
    );
    this.buildTvZoneBar();
    this.announce('KICKOFF', `Welcome to ${this.sim.mapConfig.name}! Let the foam darts fly!`, {
      clipId: clipIdForKickoff(this.selectedMode),
      priority: 3,
    });
    this.updateBroadcastScoreboard(true);
  }

  buildTvZoneBar() {
    this.dom.tvZoneBar.replaceChildren();
    this.tvZonePillEls = [];
    if (this.sim.selectedMode !== 'zones' || !this.sim.zones.length) {
      this.dom.tvZoneBar.classList.add('hidden');
      return;
    }
    this.dom.tvZoneBar.classList.remove('hidden');
    this.sim.zones.forEach((z) => {
      const pill = document.createElement('div');
      pill.className = 'zone-pill';
      const lbl = document.createElement('span');
      lbl.textContent = z.id;
      const sub = document.createElement('small');
      pill.append(lbl, sub);
      this.dom.tvZoneBar.append(pill);
      this.tvZonePillEls.push({ pill, sub });
    });
  }

  handleZoneEvent(ev) {
    if (!ev) return;
    const clipId = clipIdForZoneEvent(ev);
    if (ev.type === 'captured') {
      const teamName = ev.team === 'blue' ? 'BLUE SQUAD' : 'ORANGE SQUAD';
      this.sound.playPickup();
      this.hotspot = { x: ev.x, y: ev.y, timer: 1.8, zoomBoost: 1.24 };
      const line = `🚩 ${teamName} captured Zone ${ev.zoneId}!`;
      this.addTagFeed(line);
      this.announce(`ZONE ${ev.zoneId}`, line, { clipId, priority: 1 });
      this.transport?.broadcastEvent({ type: 'tagFeed', text: line });
    } else if (ev.type === 'fortified') {
      const teamName = ev.team === 'blue' ? 'BLUE' : 'ORANGE';
      const line = `🛡️ ${teamName} fortified Zone ${ev.zoneId} to 2× points!`;
      this.addTagFeed(line);
      this.announce('2× FORTIFIED', line, { clipId, priority: 2 });
    } else if (ev.type === 'triple_cap') {
      const teamName = ev.team === 'blue' ? 'BLUE SQUAD' : 'ORANGE SQUAD';
      const line = `⚡ TOTAL DOMINATION! ${teamName} holds A, B & C!`;
      this.sound.playKeyPlay();
      this.showBanner(line);
      this.announce('TRIPLE CAP', line, { clipId, priority: 3 });
      this.transport?.broadcastEvent({ type: 'banner', text: line });
    }
  }

  returnToLobby() {
    this.phase = 'lobby';
    this.sim.state = 'lobby';
    this.pipPlayer.stop();
    this.potgPlayer.stop();
    this.dom.tvHud.classList.add('hidden');
    this.dom.pipReplay.classList.add('hidden');
    this.dom.potgChrome.classList.add('hidden');
    this.dom.tvPodium.classList.add('hidden');
    this.dom.tvLobby.classList.remove('hidden');
    this.publishLobbyMeta();
    this.transport?.broadcastEvent({ type: 'backToLobby' });
  }

  showBanner(text) {
    this.dom.tvBanner.textContent = text;
    this.dom.tvBanner.classList.remove('hidden');
    clearTimeout(this._bannerTimer);
    this._bannerTimer = setTimeout(() => this.dom.tvBanner.classList.add('hidden'), 2200);
  }

  addTagFeed(text) {
    const item = document.createElement('div');
    item.className = 'tag-item';
    item.textContent = text;
    this.dom.tvTagFeed.prepend(item);
    while (this.dom.tvTagFeed.children.length > 5) {
      this.dom.tvTagFeed.removeChild(this.dom.tvTagFeed.lastChild);
    }
    setTimeout(() => {
      if (item.parentNode === this.dom.tvTagFeed) this.dom.tvTagFeed.removeChild(item);
    }, 4500);
  }

  announce(badge, text, opts = {}) {
    this.dom.chyronBadge.textContent = badge;
    this.dom.chyronText.textContent = text;
    this.dom.tvChyron.classList.remove('hidden');
    clearTimeout(this._chyronTimer);
    this._chyronTimer = setTimeout(() => this.dom.tvChyron.classList.add('hidden'), 4400);

    if (opts && opts.clipId) {
      this.announcer.play(opts.clipId, { priority: opts.priority || 1 });
    }
  }

  handleTagEvent(info) {
    const { callout, hotspot, keyPlay } = this.keyPlays.recordTag(info);
    if (hotspot) this.hotspot = hotspot;

    if (info.attacker && info.victim && info.attacker.id !== info.victim.id) {
      const feedLine = `${info.attacker.name} tagged ${info.victim.name}!`;
      this.addTagFeed(feedLine);
      this.transport?.broadcastEvent({
        type: 'tagFeed',
        text: feedLine,
        attackerId: info.attacker.id,
        victimId: info.victim.id,
      });
    }

    if (keyPlay) {
      this.sound.playKeyPlay();
      const clipId = clipIdForKeyPlay(keyPlay);
      this.announce(keyPlay.badge, keyPlay.headline, {
        clipId,
        priority: keyPlay.score >= 100 ? 3 : 2,
      });
      this.transport?.broadcastEvent({
        type: 'keyPlay',
        badge: keyPlay.badge,
        headline: keyPlay.headline,
        attackerId: keyPlay.attackerId,
      });
    } else if (callout && info.attacker?.isHuman) {
      this.announce('TAG', callout);
    }
  }

  handleBombExplode(info) {
    this.hotspot = { x: info.x, y: info.y, timer: 1.5, zoomBoost: 1.28 };
  }

  handleWaveChange(waveNum) {
    const isBossWave = waveNum % 3 === 0;
    const text = `WAVE ${waveNum}${isBossWave ? ' — MEGA BOSS INCOMING!' : ' — INCOMING!'}`;
    this.showBanner(text);
    this.announce(`WAVE ${waveNum}`, text, {
      clipId: isBossWave ? 'boss-incoming' : 'wave-incoming',
      priority: 3,
    });
    this.transport?.broadcastEvent({ type: 'banner', text });
  }

  handleSimSfx(sfx) {
    // Only broadcast high-impact or player-targeted sound cues to avoid chatter
    if (sfx.sfx === 'bomb' || sfx.sfx === 'pickup' || sfx.sfx === 'hit' || sfx.sfx === 'dash') {
      this.transport?.broadcastEvent({ type: 'sfx', ...sfx });
    }
  }

  handleMatchEnd(result) {
    this.lastMatchResult = result;
    this.potgClip = this.keyPlays.finalizePlayOfTheGame(this.ringBuffer, result.title);
    this.publishLobbyMeta();

    this.transport?.broadcastEvent({
      type: 'matchEnd',
      result,
      potgAttacker: this.potgClip?.attackerName || '',
      potgBadge: this.potgClip?.badge || 'PLAY OF THE GAME',
    });

    if (this.potgClip) {
      this.startPlayOfTheGame();
    } else {
      this.showPodium();
    }
  }

  startPlayOfTheGame() {
    if (!this.potgClip) {
      this.showPodium();
      return;
    }
    this.phase = 'potg';
    this.pipPlayer.stop();
    this.dom.pipReplay.classList.add('hidden');
    this.dom.tvHud.classList.add('hidden');
    this.dom.tvPodium.classList.add('hidden');
    this.dom.potgChrome.classList.remove('hidden');

    this.dom.potgBadge.textContent = `🏆 PLAY OF THE GAME • ${this.potgClip.badge || 'HIGHLIGHT'}`;
    this.dom.potgHeadline.textContent = this.potgClip.headline || this.potgClip.attackerName || 'ARENA HIGHLIGHT';
    this.sound.playReplaySting();
    this.announce('PLAY OF THE GAME', this.dom.potgHeadline.textContent, { clipId: 'potg', priority: 4 });
    this.potgPlayer.start(this.potgClip, { speed: 0.4, looping: false });
  }

  showPodium() {
    this.phase = 'podium';
    this.potgPlayer.stop();
    this.dom.potgChrome.classList.add('hidden');
    this.dom.tvHud.classList.add('hidden');
    this.dom.tvPodium.classList.remove('hidden');
    this.dom.rewatchPotgBtn.classList.toggle('hidden', !this.potgClip);

    const res = this.lastMatchResult;
    if (!res) return;
    const winClip = clipIdForMatchEnd(res);
    if (winClip) this.announcer.play(winClip, { priority: 4, cooldownMs: 0 });
    this.dom.podiumBadge.textContent = res.mode === 'waves' ? 'CO-OP SUMMARY' : 'FINAL SCORE';
    this.dom.podiumTitle.textContent = res.title;
    this.dom.podiumSubtitle.textContent = res.subtitle;

    this.dom.podiumRows.replaceChildren();
    res.standings.forEach((row, idx) => {
      const tr = document.createElement('tr');
      if (row.isHuman) tr.className = 'is-human';
      const rank = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : String(idx + 1);
      const cells = [
        rank,
        `${row.name}${row.isHuman ? ' 📱' : ''}`,
        String(row.tags),
        String(row.deaths),
        String(row.damageDealt),
      ];
      cells.forEach((val) => {
        const td = document.createElement('td');
        td.textContent = val;
        tr.append(td);
      });
      this.dom.podiumRows.append(tr);
    });
  }

  updateBroadcastScoreboard(force = false) {
    const secs = Math.max(0, Math.floor(this.sim.matchTimer));
    const bNow = Math.floor(this.sim.blueScore);
    const oNow = Math.floor(this.sim.orangeScore);

    if (this.sim.selectedMode === 'zones' && this.tvZonePillEls.length) {
      for (let i = 0; i < this.sim.zones.length; i += 1) {
        const z = this.sim.zones[i];
        const ref = this.tvZonePillEls[i];
        if (!ref) continue;
        ref.pill.className = `zone-pill${z.contested ? ' contested' : z.owner ? ` ${z.owner}` : ''}`;
        ref.sub.textContent = z.contested ? '!' : z.holdTier >= 3 ? '2×' : z.holdTier === 2 ? '1.5×' : '';
      }
    }

    if (!force && secs === this.lastHudSecond && this.lastBlue === bNow && this.lastOrange === oNow) {
      return;
    }
    this.lastHudSecond = secs;
    this.lastBlue = bNow;
    this.lastOrange = oNow;

    if (this.sim.selectedMode === 'squad') {
      this.dom.tvBlueLabel.textContent = 'BLUE SQUAD';
      this.dom.tvOrangeLabel.textContent = 'ORANGE SQUAD';
      this.dom.tvModeBadge.textContent = `SQUAD • TO ${this.sim.scoreLimit}`;
      this.dom.tvBlueScore.textContent = String(bNow);
      this.dom.tvOrangeScore.textContent = String(oNow);
    } else if (this.sim.selectedMode === 'zones') {
      this.dom.tvBlueLabel.textContent = 'BLUE PTS';
      this.dom.tvOrangeLabel.textContent = 'ORANGE PTS';
      this.dom.tvModeBadge.textContent = `ZONE CONTROL • TO ${this.sim.scoreLimit}`;
      this.dom.tvBlueScore.textContent = String(bNow);
      this.dom.tvOrangeScore.textContent = String(oNow);
    } else if (this.sim.selectedMode === 'ffa') {
      const leader = this.sim.fighters.reduce((best, f) => (!best || f.tags > best.tags ? f : best), null);
      this.dom.tvBlueLabel.textContent = leader ? leader.name.toUpperCase() : 'LEADER';
      this.dom.tvOrangeLabel.textContent = 'TARGET';
      this.dom.tvModeBadge.textContent = 'FREE-FOR-ALL';
      this.dom.tvBlueScore.textContent = String(leader ? leader.tags : 0);
      this.dom.tvOrangeScore.textContent = String(this.sim.scoreLimit);
    } else {
      const remaining = this.sim.fighters.filter((f) => f.team === 'orange' && f.alive).length;
      this.dom.tvBlueLabel.textContent = 'TAGGED';
      this.dom.tvOrangeLabel.textContent = 'FOES LEFT';
      this.dom.tvModeBadge.textContent = `CO-OP WAVE ${this.sim.waveNumber}`;
      this.dom.tvBlueScore.textContent = String(this.sim.blueScore);
      this.dom.tvOrangeScore.textContent = String(remaining);
    }

    const mm = String(Math.floor(secs / 60)).padStart(2, '0');
    const ss = String(secs % 60).padStart(2, '0');
    this.dom.tvTimer.textContent = `${mm}:${ss}`;
  }

  loop(now) {
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;

    if (this.menuNav && this.phase !== 'playing' && document.hasFocus()) {
      this.menuNav.step(now);
    }

    if (this.phase === 'playing') {
      this.sim.step(dt);

      if (this.hotspot) {
        this.hotspot.timer -= dt;
        if (this.hotspot.timer <= 0) this.hotspot = null;
      }

      // Smooth TV Director Camera
      this.cam = computeDirectorCamera({
        fighters: this.sim.fighters,
        worldW: WORLD_W,
        worldH: WORLD_H,
        viewportW: this.view.cssW,
        viewportH: this.view.cssH,
        current: this.cam,
        hotspot: this.hotspot,
        cameraMode: this.cameraMode,
        dt,
      });

      this.view.zoom = this.cam.zoom;
      this.view.w = this.view.cssW / this.cam.zoom;
      this.view.h = this.view.cssH / this.cam.zoom;
      this.sim.view = this.view;
      this.sim.camX = this.cam.x;
      this.sim.camY = this.cam.y;

      // Adaptive FPS & Graphics quality monitor
      const gfxTick = this.gfx.recordFrame(Math.max(0.001, (now - (this._prevRawNow || now)) / 1000));
      this._prevRawNow = now;
      if (gfxTick) {
        if (gfxTick.changed) {
          this.renderer?.setQuality?.(this.gfx.preset);
          this.resize();
          this.debugLog.info('gfx-auto', `fps=${gfxTick.fps} -> ${gfxTick.level} (${this.canvas.width}x${this.canvas.height})`);
        }
        if (this.dom.tvGfxBtn) this.dom.tvGfxBtn.textContent = this.gfx.badgeText;
      }

      // Capture ring buffer at 20 Hz for replays
      this.captureAccum += dt;
      if (this.captureAccum >= 1 / 20) {
        this.captureAccum = 0;
        this.ringBuffer.captureFromGame(this.sim);
      }

      // Check if a Key Play clip is ready for live PiP Instant Replay
      const readyClip = this.keyPlays.pollReplay(this.sim.time, this.ringBuffer);
      if (readyClip) {
        this.sound.playReplaySting();
        this.announcer.play('instant-replay', { priority: 2 });
        this.dom.pipBadge.textContent = readyClip.badge || 'KEY PLAY';
        this.dom.pipCaption.textContent = readyClip.headline || `${readyClip.attackerName} Highlight`;
        this.dom.pipReplay.classList.remove('hidden');
        this.pipPlayer.start(readyClip, { speed: 0.45, looping: false });
      }

      // Broadcast compact snapshot to phones at 25 Hz (WebRTC / Demo)
      this.netStateAccum += dt;
      if (this.netStateAccum >= 1 / 25) {
        this.netStateAccum = 0;
        this.stateSeq += 1;
        this.transport?.broadcastState(packWorldSnapshot(this.sim, this.stateSeq));
      }

      // Render main TV broadcast feed
      this.renderer.render(this.sim);

      // Step & render live PiP Instant Replay at 30fps (half-rate) to keep main TV locked at 60fps
      if (this.pipPlayer.active) {
        const pipState = this.pipPlayer.step(dt);
        if (pipState) {
          this.pipRenderToggle = !this.pipRenderToggle;
          if (this.pipRenderToggle) {
            this.pipRenderer.render({
              ...pipState.frame,
              view: this.pipView,
              camX: pipState.camX,
              camY: pipState.camY,
              shake: 0,
              state: 'playing',
              hidePlayerOverlays: true,
            });
            this.dom.pipProgress.style.width = `${Math.round(pipState.progress * 100)}%`;
          }
        } else {
          this.dom.pipReplay.classList.add('hidden');
        }
      }

      this.updateBroadcastScoreboard();
    } else if (this.phase === 'potg') {
      const st = this.potgPlayer.step(dt);
      if (st) {
        const zoom = Math.max(0.85, Math.min(1.45, this.view.cssW / 920));
        const potgView = {
          dpr: this.view.dpr,
          cssW: this.view.cssW,
          cssH: this.view.cssH,
          zoom,
          w: this.view.cssW / zoom,
          h: this.view.cssH / zoom,
        };
        this.renderer.render({
          ...st.frame,
          view: potgView,
          camX: st.camX,
          camY: st.camY,
          shake: 0,
          state: 'playing',
          hidePlayerOverlays: true,
        });
        this.dom.potgProgress.style.width = `${Math.round(st.progress * 100)}%`;
      } else {
        this.showPodium();
      }
    }

    if (this._leaving) { this._rafId = 0; return; }
    this._rafId = requestAnimationFrame((t) => this.loop(t));
  }
}

window.addEventListener('DOMContentLoaded', () => {
  try {
    window.NERF.tvHost = new TvHostApp();
  } catch (err) {
    console.error('[FoamBlitz TV] Boot failed:', err);
    const pill = document.getElementById('netStatusPill');
    if (pill) {
      pill.textContent = 'Update needed — Reload';
      pill.className = 'net-pill warn';
    }
    const roster = document.getElementById('rosterList');
    if (roster) {
      const box = document.createElement('div');
      box.className = 'error-msg';
      box.textContent = `TV startup error (cached file mismatch?): ${err?.message || err}`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'secondary-btn';
      btn.style.marginTop = '8px';
      btn.textContent = 'Reload Latest Version';
      btn.addEventListener('click', () => {
        const u = new URL(location.href);
        u.searchParams.set('v', Date.now().toString(36));
        location.replace(u.toString());
      });
      roster.replaceChildren(box, btn);
    }
  }
});
