// Pure TV Announcer Mode engine:
//  - Dynamic Broadcast Director Camera
//  - Key Play Detector & Play-by-Play Commentary Generator
//  - O(1) Rolling Replay Ring Buffer + Slow-Mo Replay Player (PiP & Play of the Game)

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * Compute smooth broadcast camera center (x, y) and zoom for the TV screen.
 * Keeps the whole action readable while smoothly zooming into hot firefights.
 */
export function computeDirectorCamera({
  fighters = [],
  worldW = 2640,
  worldH = 1760,
  viewportW = 1280,
  viewportH = 720,
  current = null,
  hotspot = null,
  cameraMode = 'director', // 'director' | 'full'
  dt = 0.016,
}) {
  const pad = 70;
  const fullZoom = Math.min(viewportW / (worldW + pad), viewportH / (worldH + pad));
  const fullCam = { x: worldW / 2, y: worldH / 2, zoom: fullZoom };

  if (cameraMode === 'full') {
    if (!current) return fullCam;
    const k = Math.min(1, dt * 6);
    return {
      x: current.x + (fullCam.x - current.x) * k,
      y: current.y + (fullCam.y - current.y) * k,
      zoom: current.zoom + (fullCam.zoom - current.zoom) * k,
    };
  }

  let targetX = worldW / 2;
  let targetY = worldH / 2;
  let targetZoom = fullZoom;

  const alive = fighters.filter((f) => f && f.alive);
  if (hotspot && hotspot.timer > 0) {
    // Smooth broadcast punch-in on a recent exciting firefight or explosion
    targetX = hotspot.x;
    targetY = hotspot.y;
    targetZoom = clamp(fullZoom * (hotspot.zoomBoost || 1.32), fullZoom, fullZoom * 1.48);
  } else if (alive.length > 0) {
    // Prefer framing all human players; if only 1 human or exhibition, frame all fighters
    const humans = alive.filter((f) => f.isHuman);
    const group = humans.length >= 2 ? humans : alive;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < group.length; i += 1) {
      const f = group[i];
      if (f.x < minX) minX = f.x;
      if (f.x > maxX) maxX = f.x;
      if (f.y < minY) minY = f.y;
      if (f.y > maxY) maxY = f.y;
    }

    const spanW = Math.max(540, maxX - minX + 380);
    const spanH = Math.max(380, maxY - minY + 320);
    const fitZoom = Math.min(viewportW / spanW, viewportH / spanH);
    // Stay between full-arena view and a comfortable 1.35x dynamic zoom
    targetZoom = clamp(fitZoom, fullZoom, fullZoom * 1.35);
    targetX = (minX + maxX) / 2;
    targetY = (minY + maxY) / 2;
  }

  // Clamp camera center so the TV doesn't pan far into empty void outside the arena
  const halfViewW = viewportW / (2 * targetZoom);
  const halfViewH = viewportH / (2 * targetZoom);
  if (halfViewW * 2 >= worldW) {
    targetX = worldW / 2;
  } else {
    targetX = clamp(targetX, halfViewW - 24, worldW - halfViewW + 24);
  }
  if (halfViewH * 2 >= worldH) {
    targetY = worldH / 2;
  } else {
    targetY = clamp(targetY, halfViewH - 24, worldH - halfViewH + 24);
  }

  if (!current) return { x: targetX, y: targetY, zoom: targetZoom };

  const posK = Math.min(1, dt * 4.5);
  const zoomK = Math.min(1, dt * 3.0);
  return {
    x: current.x + (targetX - current.x) * posK,
    y: current.y + (targetY - current.y) * posK,
    zoom: current.zoom + (targetZoom - current.zoom) * zoomK,
  };
}

/**
 * Lightweight fixed-size circular buffer storing render-ready game frames
 * for instant replays and post-match Play of the Game.
 */
export class ReplayRingBuffer {
  constructor(capacity = 180) {
    this.capacity = Math.max(10, capacity);
    this.frames = new Array(this.capacity);
    this.head = 0;
    this.size = 0;
  }

  clear() {
    this.head = 0;
    this.size = 0;
  }

  push(frame) {
    this.frames[this.head] = frame;
    this.head = (this.head + 1) % this.capacity;
    if (this.size < this.capacity) this.size += 1;
  }

  /** Capture a compact renderable frame directly from the host game instance. */
  captureFromGame(game) {
    const fighters = [];
    for (let i = 0; i < game.fighters.length; i += 1) {
      const f = game.fighters[i];
      fighters.push({
        id: f.id,
        name: f.name,
        team: f.team,
        color: f.color,
        isBoss: f.isBoss,
        isPlayer: false,
        isHuman: Boolean(f.isHuman),
        alive: f.alive,
        x: f.x,
        y: f.y,
        radius: f.radius,
        angle: f.angle,
        hp: f.hp,
        maxHp: f.maxHp,
        shield: f.shield,
        maxShield: f.maxShield,
        activeSlot: f.activeSlot,
        currentWeapon: { spec: f.currentWeapon.spec },
        overdriveTimer: f.overdriveTimer,
        invulnTimer: f.invulnTimer,
        hitFlashTimer: f.hitFlashTimer,
        recoilOffset: f.recoilOffset,
        barrelSpin: f.barrelSpin,
        walkPhase: f.walkPhase,
        isReloading: f.isReloading,
        reloadTimer: f.reloadTimer,
        reloadDuration: f.reloadDuration,
      });
    }

    const darts = [];
    for (let i = 0; i < game.darts.length; i += 1) {
      const d = game.darts[i];
      darts.push({
        x: d.x,
        y: d.y,
        vx: d.vx,
        vy: d.vy,
        angle: d.angle,
        radius: d.radius,
        length: d.length,
        color: d.color,
        tipColor: d.tipColor,
      });
    }

    const bombs = [];
    for (let i = 0; i < game.bombs.length; i += 1) {
      const b = game.bombs[i];
      bombs.push({ x: b.x, y: b.y, progress: b.progress });
    }

    const pickups = [];
    for (let i = 0; i < game.pickups.length; i += 1) {
      const p = game.pickups[i];
      pickups.push({ x: p.x, y: p.y, type: p.type, label: p.label, color: p.color });
    }

    const particles = [];
    const pCap = Math.min(game.particles.length, 60);
    for (let i = 0; i < pCap; i += 1) {
      const p = game.particles[i];
      particles.push({ x: p.x, y: p.y, size: p.size, color: p.color, life: p.life, maxLife: p.maxLife });
    }

    const floatingTexts = [];
    for (let i = 0; i < game.floatingTexts.length; i += 1) {
      const ft = game.floatingTexts[i];
      floatingTexts.push({ x: ft.x, y: ft.y, text: ft.text, color: ft.color, life: ft.life, maxLife: ft.maxLife });
    }

    const obstacles = [];
    for (let i = 0; i < game.obstacles.length; i += 1) {
      const ob = game.obstacles[i];
      obstacles.push({
        x: ob.x,
        y: ob.y,
        w: ob.w,
        h: ob.h,
        type: ob.type,
        wallColor: ob.wallColor,
        label: ob.label,
        hp: ob.hp,
        maxHp: ob.maxHp,
      });
    }

    const forts = [];
    for (let i = 0; i < game.forts.length; i += 1) {
      const ft = game.forts[i];
      forts.push({ ...ft, roofAlpha: 0.35 });
    }

    const zones = [];
    if (game.zones && game.zones.length) {
      for (let i = 0; i < game.zones.length; i += 1) {
        const z = game.zones[i];
        zones.push({ ...z });
      }
    }

    this.push({
      time: game.time,
      mapConfig: game.mapConfig,
      fighters,
      darts,
      bombs,
      pickups,
      particles,
      floatingTexts,
      obstacles,
      forts,
      zones,
      floorDarts: [],
    });
  }

  /** Return all stored frames in chronological order. */
  getAllChronological() {
    const out = [];
    if (this.size === 0) return out;
    const start = (this.head - this.size + this.capacity) % this.capacity;
    for (let i = 0; i < this.size; i += 1) {
      out.push(this.frames[(start + i) % this.capacity]);
    }
    return out;
  }

  /** Extract a chronological clip spanning the last `durationSec` seconds. */
  extractClip(meta = {}, durationSec = 3.2) {
    const all = this.getAllChronological();
    if (!all.length) return null;
    const endTime = all[all.length - 1].time;
    const minTime = endTime - durationSec;
    const frames = all.filter((f) => f.time >= minTime);
    if (frames.length < 2) return null;
    return {
      ...meta,
      startTime: frames[0].time,
      endTime: frames[frames.length - 1].time,
      duration: Math.max(0.1, frames[frames.length - 1].time - frames[0].time),
      frames,
    };
  }
}

/**
 * Slow-motion clip playback cursor with smooth focus tracking for PiP or Full-Screen POTG.
 */
export class ReplayPlayer {
  constructor() {
    this.clip = null;
    this.elapsed = 0;
    this.speed = 0.45;
    this.looping = false;
    this.camX = 1320;
    this.camY = 880;
  }

  start(clip, { speed = 0.45, looping = false } = {}) {
    this.clip = clip;
    this.elapsed = 0;
    this.speed = speed;
    this.looping = looping;
    this.camX = clip?.focusX ?? 1320;
    this.camY = clip?.focusY ?? 880;
  }

  stop() {
    this.clip = null;
    this.elapsed = 0;
  }

  get active() {
    return Boolean(this.clip && this.clip.frames && this.clip.frames.length >= 2);
  }

  get progress() {
    if (!this.active) return 0;
    return clamp(this.elapsed / this.clip.duration, 0, 1);
  }

  step(dt) {
    if (!this.active) return null;
    this.elapsed += dt * this.speed;
    if (this.elapsed >= this.clip.duration) {
      if (this.looping) {
        this.elapsed = this.elapsed % this.clip.duration;
      } else {
        this.stop();
        return null;
      }
    }

    const frames = this.clip.frames;
    const targetTime = this.clip.startTime + this.elapsed;

    // Locate frame closest to targetTime
    let idx = frames.length - 1;
    for (let i = 0; i < frames.length; i += 1) {
      if (frames[i].time >= targetTime) {
        idx = i;
        break;
      }
    }
    const frame = frames[idx];

    // Gently track focal fighter if alive in this frame, else hold impact coords
    let desiredX = this.clip.focusX ?? 960;
    let desiredY = this.clip.focusY ?? 660;
    if (this.clip.focusFighterId) {
      const f = frame.fighters.find((item) => item.id === this.clip.focusFighterId && item.alive);
      if (f) {
        desiredX = f.x * 0.65 + desiredX * 0.35;
        desiredY = f.y * 0.65 + desiredY * 0.35;
      }
    }
    const follow = Math.min(1, dt * 8);
    this.camX += (desiredX - this.camX) * follow;
    this.camY += (desiredY - this.camY) * follow;

    return {
      frame,
      camX: this.camX,
      camY: this.camY,
      progress: this.progress,
      clip: this.clip,
    };
  }
}

/**
 * Evaluates combat events for Key Plays, generates energetic play-by-play lines,
 * queues PiP instant replays (after a short aftermath delay), and tracks the Play of the Game.
 */
export class KeyPlayTracker {
  constructor({ pipCooldownSec = 9.0, aftermathDelaySec = 0.5 } = {}) {
    this.pipCooldownSec = pipCooldownSec;
    this.aftermathDelaySec = aftermathDelaySec;
    this.reset();
  }

  reset() {
    this.recentTagsByAttacker = new Map();
    this.lastPipTime = -999;
    this.pending = null;
    this.bestClip = null;
    this.highlights = [];
  }

  /**
   * Evaluate a tag event. Returns `{ callout, hotspot, keyPlay }` where
   * `callout` is always a broadcast commentary line (when noteworthy) and
   * `keyPlay` describes a replay-worthy highlight if one triggered.
   */
  recordTag({
    time,
    attacker,
    victim,
    weaponId = '',
    distance = 0,
    isBomb = false,
    isMatchWinning = false,
    zoneId = '',
  }) {
    if (!attacker || !victim || attacker.id === victim.id) {
      return { callout: null, hotspot: null, keyPlay: null };
    }

    const hist = this.recentTagsByAttacker.get(attacker.id) || [];
    const windowHist = hist.filter((t) => time - t <= 4.5);
    windowHist.push(time);
    this.recentTagsByAttacker.set(attacker.id, windowHist);

    const multiCount = windowHist.length;
    const streak = attacker.streak || 1;
    const humanBonus = attacker.isHuman ? 14 : 0;

    let badge = '';
    let score = 0;
    let headline = '';

    if (isMatchWinning) {
      badge = 'MATCH WINNER';
      score = 120 + humanBonus;
      headline = `🏆 MATCH POINT! ${attacker.name} seals it by tagging ${victim.name}!`;
    } else if (victim.isBoss) {
      badge = 'BOSS DOWN';
      score = 108 + humanBonus;
      headline = `💥 BOSS DEFEATED! ${attacker.name} brings down ${victim.name}!`;
    } else if (multiCount >= 3) {
      badge = 'TRIPLE TAG';
      score = 110 + humanBonus;
      headline = `🔥 TRIPLE TAG! ${attacker.name} is tearing up the arena!`;
    } else if (multiCount === 2) {
      badge = 'DOUBLE TAG';
      score = 88 + humanBonus;
      headline = `⚡ DOUBLE TAG by ${attacker.name}! Back-to-back foam fury!`;
    } else if (isBomb) {
      badge = 'DART BOMB';
      score = 84 + humanBonus;
      headline = `💣 BOOM! ${attacker.name}'s Dart Bomb blasts ${victim.name}!`;
    } else if (weaponId === 'mega' && distance >= 440) {
      badge = 'MEGA SNIPE';
      score = 82 + humanBonus;
      headline = `🎯 DOWNTOWN SNIPE! ${attacker.name} tags ${victim.name} from ${Math.round(distance / 10)}m!`;
    } else if (zoneId) {
      badge = `ZONE ${zoneId} DEFENDER`;
      score = 79 + humanBonus;
      headline = `🚩 ZONE ${zoneId} CLASH! ${attacker.name} clears ${victim.name} off the point!`;
    } else if (attacker.hp > 0 && attacker.hp <= 24) {
      badge = 'CLUTCH TAG';
      score = 76 + humanBonus;
      headline = `🛡️ CLUTCH SURVIVAL! ${attacker.name} tags ${victim.name} with ${Math.ceil(attacker.hp)} HP left!`;
    } else if (streak >= 4 && streak % 2 === 0) {
      badge = `${streak}x STREAK`;
      score = 72 + streak * 3 + humanBonus;
      headline = `🚀 ${attacker.name} is ON FIRE with a ${streak}-tag streak!`;
    }

    const focusX = (attacker.x + victim.x) / 2;
    const focusY = (attacker.y + victim.y) / 2;
    const hotspot = {
      x: focusX,
      y: focusY,
      timer: score >= 75 ? 2.4 : 1.4,
      zoomBoost: score >= 85 ? 1.38 : 1.24,
    };

    const callout = headline || `${attacker.name} tags ${victim.name}!`;
    let keyPlay = null;

    if (score >= 70) {
      keyPlay = {
        badge,
        score,
        headline,
        attackerId: attacker.id,
        attackerName: attacker.name,
        victimName: victim.name,
        focusFighterId: attacker.id,
        focusX,
        focusY,
        isMatchWinning,
        captureAt: isMatchWinning ? time + 0.15 : time + this.aftermathDelaySec,
        wantPip: !isMatchWinning && (time - this.lastPipTime >= this.pipCooldownSec || score >= 105),
      };

      // Replace pending capture if this play is even bigger
      if (!this.pending || keyPlay.score >= this.pending.score) {
        this.pending = keyPlay;
      }
    }

    return { callout, hotspot, keyPlay };
  }

  /**
   * Call once per tick on the TV host. When a pending Key Play's aftermath delay
   * finishes, extracts the clip from the ring buffer, updates Play of the Game,
   * and returns the clip if it should play in the live PiP box.
   */
  pollReplay(time, ringBuffer) {
    if (!this.pending || time < this.pending.captureAt) return null;
    const kp = this.pending;
    this.pending = null;

    const clip = ringBuffer.extractClip(kp, 3.3);
    if (!clip) return null;

    this.highlights.push(clip);
    if (!this.bestClip || clip.score >= this.bestClip.score) {
      this.bestClip = clip;
    }

    if (kp.wantPip) {
      this.lastPipTime = time;
      return clip;
    }
    return null;
  }

  /** Force-capture any pending highlight (or fallback final 3s) for Play of the Game. */
  finalizePlayOfTheGame(ringBuffer, fallbackTitle = 'FINAL MOMENTS') {
    if (this.pending) {
      const clip = ringBuffer.extractClip(this.pending, 3.3);
      this.pending = null;
      if (clip && (!this.bestClip || clip.score >= this.bestClip.score)) {
        this.bestClip = clip;
      }
    }
    if (this.bestClip) return this.bestClip;
    return ringBuffer.extractClip({
      badge: 'PLAY OF THE GAME',
      score: 50,
      headline: fallbackTitle,
      attackerName: 'ARENA HIGHLIGHTS',
      focusX: 1320,
      focusY: 880,
    }, 3.2);
  }
}
