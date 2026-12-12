// Authoritative multiplayer simulation for Foam Blitz TV Host.
// Reuses window.NERF.CONSTANTS, PHYSICS, AI, and Sound while supporting
// N simultaneous human phone players + optional AI bots + Key Play event hooks.

import { buildMatchRoster, sanitizeInputPacket } from './net-protocol.js';
import {
  ZONE_SCORE_LIMIT,
  ZONE_MATCH_SECONDS,
  createZones,
  stepZones,
  findZoneAtPoint,
} from './zones-core.js';

export class HostSimulation {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.state = 'lobby'; // lobby | playing | gameover
    this.selectedMode = 'squad';
    this.selectedMap = 'livingroom';
    this.selectedDiff = 'normal';
    this.fillBots = true;

    this.time = 0;
    this.matchTimer = 150;
    this.waveNumber = 1;
    this.waveTransitionTimer = 0;
    this.scoreLimit = 15;
    this.blueScore = 0;
    this.orangeScore = 0;

    this.mapConfig = null;
    this.diffConfig = null;
    this.obstacles = [];
    this.forts = [];
    this.zones = [];
    this.tripleCapTeam = null;
    this.fighters = [];
    this.darts = [];
    this.floorDarts = [];
    this.bombs = [];
    this.pickups = [];
    this.particles = [];
    this.floatingTexts = [];
    this.pickupSpawnTimer = 3.0;
    this.shake = 0;
    this.hidePlayerOverlays = true;

    this.humanInputs = new Map(); // playerId -> { latest, lastTap, lastDash, lastBomb, lastReload, lastSwap }
  }

  /** Receive a sanitized input packet from a remote phone player. */
  setPlayerInput(playerId, rawInput) {
    const clean = sanitizeInputPacket(rawInput);
    let rec = this.humanInputs.get(playerId);
    if (!rec) {
      rec = {
        latest: clean,
        lastTap: clean.tap,
        lastDash: clean.dash,
        lastBomb: clean.bomb,
        lastReload: clean.reload,
        pendingTap: false,
        pendingDash: false,
        pendingBomb: null,
        pendingReload: false,
        pendingSwap: -1,
      };
      this.humanInputs.set(playerId, rec);
      return;
    }

    if (clean.tap > rec.lastTap) {
      rec.lastTap = clean.tap;
      rec.pendingTap = true;
    }
    if (clean.dash > rec.lastDash) {
      rec.lastDash = clean.dash;
      rec.pendingDash = true;
    }
    if (clean.bomb > rec.lastBomb) {
      rec.lastBomb = clean.bomb;
      rec.pendingBomb = { x: clean.bombX, y: clean.bombY };
    }
    if (clean.reload > rec.lastReload) {
      rec.lastReload = clean.reload;
      rec.pendingReload = true;
    }
    if (clean.swap >= 0) {
      rec.pendingSwap = clean.swap;
    }
    rec.latest = clean;
  }

  startMatch({ mode, map, diff, fillBots, humans = [] }) {
    const { MAPS, DIFFICULTIES, BLUE_SPAWNS, ORANGE_SPAWNS, FFA_SPAWNS, AI_NAMES } = window.NERF.CONSTANTS;
    const { Fighter } = window.NERF.PHYSICS;

    this.selectedMode = mode || 'squad';
    this.selectedMap = map || 'livingroom';
    this.selectedDiff = diff || 'normal';
    this.fillBots = fillBots !== false;

    this.mapConfig = MAPS[this.selectedMap] || MAPS.livingroom;
    this.diffConfig = DIFFICULTIES[this.selectedDiff] || DIFFICULTIES.normal;

    this.obstacles = this.mapConfig.obstacles.map((ob) => ({ ...ob, maxHp: ob.hp }));
    this.forts = (this.mapConfig.forts || []).map((ft) => ({ ...ft, roofAlpha: 0.72 }));
    this.zones = this.selectedMode === 'zones' ? createZones(this.mapConfig.zones || []) : [];
    this.tripleCapTeam = null;

    this.fighters = [];
    this.darts = [];
    this.floorDarts = [];
    this.bombs = [];
    this.pickups = [];
    this.particles = [];
    this.floatingTexts = [];
    this.humanInputs.clear();

    this.time = 0;
    this.blueScore = 0;
    this.orangeScore = 0;
    this.waveNumber = 1;
    this.waveTransitionTimer = 0;
    this.matchTimer = this.selectedMode === 'waves'
      ? 0
      : this.selectedMode === 'zones'
        ? ZONE_MATCH_SECONDS
        : 150;
    this.scoreLimit = this.selectedMode === 'zones'
      ? ZONE_SCORE_LIMIT
      : this.selectedMode === 'squad'
        ? 15
        : this.selectedMode === 'ffa'
          ? 10
          : 999;
    this.pickupSpawnTimer = 2.5;
    this.shake = 0;

    const { WORLD_W, WORLD_H } = window.NERF.CONSTANTS;
    const shuffledAI = [...AI_NAMES].sort(() => Math.random() - 0.5);
    const roster = buildMatchRoster({
      mode: this.selectedMode,
      humans,
      fillBots: this.fillBots,
      aiNames: shuffledAI,
    });

    let blueIdx = 0;
    let orangeIdx = 0;
    roster.forEach((slot, idx) => {
      let sp;
      let startAngle = 0;
      if (this.selectedMode === 'squad' || this.selectedMode === 'zones') {
        if (slot.team === 'blue') {
          sp = BLUE_SPAWNS[blueIdx % BLUE_SPAWNS.length];
          blueIdx += 1;
          startAngle = 0;
        } else {
          sp = ORANGE_SPAWNS[orangeIdx % ORANGE_SPAWNS.length];
          orangeIdx += 1;
          startAngle = Math.PI;
        }
      } else if (this.selectedMode === 'ffa') {
        sp = FFA_SPAWNS[idx % FFA_SPAWNS.length];
        startAngle = Math.atan2(WORLD_H / 2 - sp.y, WORLD_W / 2 - sp.x);
      } else {
        // Co-op Waves: spread blue squad around the center fort
        const ang = (Math.PI * 2 * idx) / Math.max(1, roster.length);
        sp = { x: WORLD_W / 2 + Math.cos(ang) * 75, y: WORLD_H / 2 + Math.sin(ang) * 75 };
        startAngle = ang;
      }

      const fighter = new Fighter({
        id: slot.id,
        name: slot.name,
        isPlayer: false,
        isHuman: slot.isHuman,
        team: slot.team,
        color: slot.color,
        x: sp.x,
        y: sp.y,
        angle: startAngle,
        startSlot: slot.isHuman ? 0 : (slot.startSlot ?? (idx % 3)),
        maxHp: slot.isHuman
          ? (this.selectedMode === 'waves' ? 120 : 100)
          : Math.round(100 * this.diffConfig.aiHpMult),
        maxShield: slot.isHuman && this.selectedMode === 'waves' ? 60 : 50,
      });
      this.fighters.push(fighter);
    });

    if (this.selectedMode === 'waves') {
      this.spawnWave(1);
    }

    this.spawnPickup();
    this.spawnPickup();
    this.state = 'playing';
  }

  spawnWave(waveNum) {
    const { ORANGE_SPAWNS, FFA_SPAWNS, AI_NAMES } = window.NERF.CONSTANTS;
    const { Fighter } = window.NERF.PHYSICS;
    const humanCount = Math.max(1, this.fighters.filter((f) => f.team === 'blue').length);
    const count = 2 + waveNum + Math.floor((humanCount - 1) * 0.9);
    const hasBoss = waveNum % 3 === 0;

    for (let i = 0; i < count; i += 1) {
      const sp = i % 2 === 0 ? ORANGE_SPAWNS[i % ORANGE_SPAWNS.length] : FFA_SPAWNS[i % FFA_SPAWNS.length];
      const isBoss = hasBoss && i === 0;
      const bot = new Fighter({
        id: `wave-${waveNum}-${i}`,
        name: isBoss ? `MEGA BOSS W${waveNum}` : AI_NAMES[(waveNum + i) % AI_NAMES.length],
        team: 'orange',
        color: isBoss ? '#dc2626' : '#ff6b00',
        isBoss,
        isHuman: false,
        x: sp.x,
        y: sp.y,
        startSlot: isBoss ? 3 : i % 4,
        maxHp: isBoss ? 260 + waveNum * 35 : Math.round((85 + waveNum * 8) * this.diffConfig.aiHpMult),
        maxShield: isBoss ? 100 : 25,
        baseSpeed: isBoss ? 215 : 250,
      });
      this.fighters.push(bot);
    }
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
    if (fighter.isHuman) this.callbacks.onSfx?.({ sfx: 'dash', playerId: fighter.id });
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

    for (let i = 0; i < spec.pellets; i += 1) {
      const spreadOffset = (Math.random() - 0.5) * spec.spread;
      const shotAngle = angle + spreadOffset;
      this.darts.push({
        ownerId: fighter.id,
        team: fighter.team,
        weaponSlot: fighter.activeSlot,
        weaponId: spec.id,
        originX: fighter.x,
        originY: fighter.y,
        isBomb: false,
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

    this.spawnBurst(muzzleX, muzzleY, spec.accentColor, 4, 110);
    if (fighter.isHuman) {
      window.NERF.Sound?.playShoot(spec.sound, 0.55);
      this.callbacks.onSfx?.({ sfx: 'shoot', kind: spec.sound, playerId: fighter.id });
    } else if (Math.random() < 0.35) {
      window.NERF.Sound?.playShoot(spec.sound, 0.22);
    }

    if (w.mag === 0 && w.reserve > 0) {
      fighter.startReload(null);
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
    if (fighter.isHuman) this.callbacks.onSfx?.({ sfx: 'dash', playerId: fighter.id });
  }

  explodeBomb(bomb) {
    const { dist } = window.NERF.PHYSICS;
    window.NERF.Sound?.playBomb();
    this.shake = Math.min(10, this.shake + 6);
    this.spawnBurst(bomb.x, bomb.y, '#ff6b00', 22, 260);
    this.spawnBurst(bomb.x, bomb.y, '#ffd000', 14, 190);
    this.callbacks.onBombExplode?.({ x: bomb.x, y: bomb.y, ownerId: bomb.ownerId });
    this.callbacks.onSfx?.({ sfx: 'bomb' });

    for (let i = 0; i < 12; i += 1) {
      const ang = (Math.PI * 2 * i) / 12 + (Math.random() - 0.5) * 0.12;
      this.darts.push({
        ownerId: bomb.ownerId,
        team: bomb.team,
        weaponSlot: 0,
        weaponId: 'bomb',
        originX: bomb.x,
        originY: bomb.y,
        isBomb: true,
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

    const owner = this.fighters.find((f) => f.id === bomb.ownerId);
    for (let i = 0; i < this.fighters.length; i += 1) {
      const f = this.fighters[i];
      if (!f.alive || f.team === bomb.team) continue;
      const d = dist(bomb.x, bomb.y, f.x, f.y);
      if (d < 120) {
        const dmg = Math.round(45 * (1 - d / 140));
        this.applyDamage(f, dmg, owner, bomb.x, bomb.y, 220, { weaponId: 'bomb', isBomb: true, distance: d });
      }
    }

    for (let i = this.obstacles.length - 1; i >= 0; i -= 1) {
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

    const freePads = pads.filter((pad) =>
      !this.pickups.some((p) => Math.hypot(p.x - pad.x, p.y - pad.y) < 35)
    );
    if (!freePads.length) return;
    const pad = freePads[Math.floor(Math.random() * freePads.length)];

    const total = PICKUP_TYPES.reduce((s, p) => s + p.weight, 0);
    let roll = Math.random() * total;
    let chosen = PICKUP_TYPES[0];
    for (let i = 0; i < PICKUP_TYPES.length; i += 1) {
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
    if (this.floorDarts.length >= 60) this.floorDarts.shift();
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
    for (let i = 0; i < cap; i += 1) {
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
    this.floatingTexts.push({ x, y, text, color, life: 0.85, maxLife: 0.85 });
  }

  damageObstacle(idx, dmg) {
    const ob = this.obstacles[idx];
    if (!ob || ob.type !== 'box') return;
    ob.hp -= dmg;
    this.spawnBurst(ob.x + ob.w / 2, ob.y + ob.h / 2, '#c28e54', 5, 110);
    if (ob.hp <= 0) {
      this.spawnBurst(ob.x + ob.w / 2, ob.y + ob.h / 2, '#d97706', 18, 210);
      this.addFloatingText(ob.x + ob.w / 2, ob.y + ob.h / 2, 'FORT BUSTED!', '#fbbf24');
      for (let k = 0; k < 4; k += 1) {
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

  applyDamage(victim, dmg, attacker, hitX, hitY, knockback = 0, meta = {}) {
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

    if (attacker) attacker.damageDealt += dmg;

    if (knockback > 0) {
      const ang = Math.atan2(victim.y - hitY, victim.x - hitX);
      victim.x += Math.cos(ang) * knockback * 0.06;
      victim.y += Math.sin(ang) * knockback * 0.06;
    }

    if (victim.isHuman || attacker?.isHuman) {
      this.callbacks.onSfx?.({
        sfx: 'hit',
        hitShield,
        victimId: victim.id,
        attackerId: attacker?.id,
      });
    }

    this.spawnBurst(victim.x, victim.y, hitShield ? '#38bdf8' : '#ff6b00', 6, 130);
    if (attacker?.isHuman) {
      this.addFloatingText(victim.x, victim.y - 24, `-${dmg}`, hitShield ? '#38bdf8' : '#ffd000');
    }

    if (victim.hp <= 0) {
      victim.hp = 0;
      victim.alive = false;
      victim.deaths += 1;
      victim.streak = 0;
      victim.respawnTimer = this.selectedMode === 'waves'
        ? (victim.team === 'blue' ? 4.5 : 999)
        : 3.0;

      this.spawnBurst(victim.x, victim.y, victim.color, 24, 240);
      this.addFloatingText(victim.x, victim.y - 16, 'TAGGED!', '#ff6b00');

      let isMatchWinning = false;

      if (attacker && attacker.id !== victim.id) {
        attacker.tags += 1;
        attacker.streak = (attacker.streak || 0) + 1;
      }

      if (this.selectedMode === 'squad') {
        if (victim.team === 'orange') this.blueScore += 1;
        else this.orangeScore += 1;
        if (this.blueScore >= this.scoreLimit || this.orangeScore >= this.scoreLimit) {
          isMatchWinning = true;
        }
      } else if (this.selectedMode === 'ffa') {
        if (attacker) {
          const topScore = Math.max(...this.fighters.map((f) => f.tags));
          this.blueScore = topScore;
          this.orangeScore = this.scoreLimit;
          if (attacker.tags >= this.scoreLimit) {
            isMatchWinning = true;
          }
        }
      } else if (this.selectedMode === 'waves') {
        if (victim.team === 'orange') {
          this.blueScore += 1;
        } else {
          // Co-op Wave Defense ends only if ALL blue squad fighters are down at once
          const anyBlueAlive = this.fighters.some((f) => f.team === 'blue' && f.alive);
          if (!anyBlueAlive) {
            isMatchWinning = true;
          }
        }
      }

      window.NERF.Sound?.playTag(Boolean(attacker?.isHuman));
      const zoneHit = this.selectedMode === 'zones'
        ? (findZoneAtPoint(this.zones, victim.x, victim.y) || findZoneAtPoint(this.zones, attacker?.x ?? -999, attacker?.y ?? -999))
        : null;
      this.callbacks.onTag?.({
        time: this.time,
        attacker,
        victim,
        weaponId: meta.weaponId || '',
        distance: meta.distance || 0,
        isBomb: Boolean(meta.isBomb),
        isMatchWinning,
        zoneId: zoneHit ? zoneHit.id : '',
      });

      if (isMatchWinning) {
        this.finishMatch();
      }
    }
  }

  finishMatch() {
    if (this.state === 'gameover') return;
    this.state = 'gameover';

    const standings = [...this.fighters]
      .sort((a, b) => (b.tags - a.tags) || (b.damageDealt - a.damageDealt))
      .map((f) => ({
        id: f.id,
        name: f.name,
        team: f.team,
        color: f.color,
        isHuman: Boolean(f.isHuman),
        tags: f.tags,
        deaths: f.deaths,
        damageDealt: Math.round(f.damageDealt),
        dartsScavenged: f.dartsScavenged,
      }));

    let title = 'MATCH COMPLETE!';
    let subtitle = '';
    let winningTeam = '';

    if (this.selectedMode === 'squad' || this.selectedMode === 'zones') {
      const bVal = Math.floor(this.blueScore);
      const oVal = Math.floor(this.orangeScore);
      if (bVal > oVal) {
        title = 'BLUE SQUAD WINS!';
        winningTeam = 'blue';
      } else if (oVal > bVal) {
        title = 'ORANGE SQUAD WINS!';
        winningTeam = 'orange';
      } else {
        title = 'DEADLOCK DRAW!';
      }
      subtitle = this.selectedMode === 'zones'
        ? `Zone Points: BLUE ${bVal} — ${oVal} ORANGE`
        : `Final Score: BLUE ${bVal} — ${oVal} ORANGE`;
    } else if (this.selectedMode === 'ffa') {
      const winner = standings[0];
      title = winner ? `${winner.name.toUpperCase()} WINS!` : 'MATCH OVER!';
      subtitle = winner ? `${winner.tags} Tags • ${winner.damageDealt} Foam Damage` : '';
      winningTeam = winner?.id || '';
    } else {
      title = `SURVIVED TO WAVE ${this.waveNumber}!`;
      subtitle = `Squad Tagged ${this.blueScore} Rivals`;
    }

    window.NERF.Sound?.playVictory(true);
    this.callbacks.onMatchEnd?.({
      mode: this.selectedMode,
      title,
      subtitle,
      winningTeam,
      blueScore: this.blueScore,
      orangeScore: this.orangeScore,
      waveNumber: this.waveNumber,
      standings,
    });
  }

  step(dt) {
    if (this.state !== 'playing') return;
    const { WORLD_W, WORLD_H, BLUE_SPAWNS, ORANGE_SPAWNS, FFA_SPAWNS } = window.NERF.CONSTANTS;
    const { clamp, dist, circleRectIntersect, resolveCircleRect } = window.NERF.PHYSICS;

    this.time += dt;
    this.shake = Math.max(0, this.shake - dt * 28);

    // Fade fort roofs on TV whenever any fighter is inside so audience sees indoor fights
    for (let i = 0; i < this.forts.length; i += 1) {
      const ft = this.forts[i];
      let occupied = false;
      for (let j = 0; j < this.fighters.length; j += 1) {
        const f = this.fighters[j];
        if (!f.alive) continue;
        if (f.x >= ft.x && f.x <= ft.x + ft.w && f.y >= ft.y && f.y <= ft.y + ft.h) {
          occupied = true;
          break;
        }
      }
      const targetAlpha = occupied ? 0.16 : 0.78;
      ft.roofAlpha += (targetAlpha - ft.roofAlpha) * Math.min(1, dt * 8);
    }

    // Match timer
    if (this.selectedMode === 'waves') {
      this.matchTimer += dt;
    } else {
      this.matchTimer -= dt;
      if (this.matchTimer <= 0) {
        this.matchTimer = 0;
        this.finishMatch();
        return;
      }
    }

    // Periodic pickups
    this.pickupSpawnTimer -= dt;
    if (this.pickupSpawnTimer <= 0) {
      this.spawnPickup();
      this.pickupSpawnTimer = 5.0;
    }

    // Zone Control capture & hold-time point accumulation
    if (this.selectedMode === 'zones' && this.zones.length > 0) {
      const zr = stepZones(this.zones, this.fighters, dt);
      this.blueScore = Math.min(this.scoreLimit, this.blueScore + zr.blueDelta);
      this.orangeScore = Math.min(this.scoreLimit, this.orangeScore + zr.orangeDelta);

      for (let e = 0; e < zr.events.length; e += 1) {
        const ev = zr.events[e];
        if (ev.type === 'captured') {
          this.spawnBurst(ev.x, ev.y, ev.team === 'blue' ? '#0095ff' : '#ff6b00', 20, 220);
          this.addFloatingText(ev.x, ev.y - 36, `ZONE ${ev.zoneId} CAPTURED!`, ev.team === 'blue' ? '#38bdf8' : '#fb923c');
        } else if (ev.type === 'fortified') {
          this.addFloatingText(ev.x, ev.y - 36, `ZONE ${ev.zoneId} 2× FORTIFIED!`, '#facc15');
        }
        this.callbacks.onZoneEvent?.(ev);
      }

      const tripleTeam = zr.blueOwnedCount === this.zones.length
        ? 'blue'
        : zr.orangeOwnedCount === this.zones.length
          ? 'orange'
          : null;
      if (tripleTeam && tripleTeam !== this.tripleCapTeam) {
        this.tripleCapTeam = tripleTeam;
        this.callbacks.onZoneEvent?.({ type: 'triple_cap', team: tripleTeam, x: WORLD_W / 2, y: WORLD_H / 2 });
      } else if (!tripleTeam) {
        this.tripleCapTeam = null;
      }

      if (this.blueScore >= this.scoreLimit || this.orangeScore >= this.scoreLimit) {
        this.finishMatch();
        return;
      }
    }

    // Co-op wave progression
    if (this.selectedMode === 'waves') {
      const livingEnemies = this.fighters.filter((f) => f.team === 'orange' && f.alive).length;
      if (livingEnemies === 0) {
        this.waveTransitionTimer += dt;
        if (this.waveTransitionTimer >= 2.2) {
          this.waveTransitionTimer = 0;
          this.waveNumber += 1;
          this.fighters = this.fighters.filter((f) => f.team === 'blue');
          // Heal & revive teammates between waves
          this.fighters.forEach((f, idx) => {
            if (!f.alive) {
              f.resetForRespawn(WORLD_W / 2 + (idx - 1) * 45, WORLD_H / 2);
            } else {
              f.hp = Math.min(f.maxHp, f.hp + 45);
              f.shield = Math.min(f.maxShield, f.shield + 35);
            }
          });
          this.spawnWave(this.waveNumber);
          this.callbacks.onWaveChange?.(this.waveNumber);
        }
      }
    }

    // Update fighters (human phone inputs + AI bots)
    for (let i = 0; i < this.fighters.length; i += 1) {
      const f = this.fighters[i];

      if (!f.alive) {
        if (this.selectedMode !== 'waves' || f.team === 'blue') {
          f.respawnTimer -= dt;
          if (f.respawnTimer <= 0) {
            const pool = f.team === 'blue' ? BLUE_SPAWNS : f.team === 'orange' ? ORANGE_SPAWNS : FFA_SPAWNS;
            const sp = pool[Math.floor(Math.random() * pool.length)];
            f.resetForRespawn(sp.x, sp.y);
          }
        }
        continue;
      }

      if (f.isHuman) {
        this._applyHumanInput(f);
      } else {
        window.NERF.AI.updateAI(f, dt, this);
      }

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
        if (f.reloadTimer <= 0) f.finishReload();
      }

      if (f.dashTimer > 0) {
        f.dashTimer -= dt;
        f.vx = f.dashVx;
        f.vy = f.dashVy;
      }

      f.x += f.vx * dt;
      f.y += f.vy * dt;
      const moveSpeed = Math.hypot(f.vx, f.vy);
      if (moveSpeed > 15) f.walkPhase += dt * (moveSpeed * 0.048);

      f.x = clamp(f.x, f.radius + 6, WORLD_W - f.radius - 6);
      f.y = clamp(f.y, f.radius + 6, WORLD_H - f.radius - 6);

      for (let o = 0; o < this.obstacles.length; o += 1) {
        resolveCircleRect(f, this.obstacles[o]);
      }

      // Scavenge floor darts
      for (let d = this.floorDarts.length - 1; d >= 0; d -= 1) {
        const fd = this.floorDarts[d];
        if (dist(f.x, f.y, fd.x, fd.y) < f.radius + 14) {
          const targetWeapon = f.weapons[fd.weaponSlot] || f.currentWeapon;
          if (targetWeapon.reserve < targetWeapon.spec.maxReserve) {
            targetWeapon.reserve = Math.min(targetWeapon.spec.maxReserve, targetWeapon.reserve + 1);
            f.dartsScavenged += 1;
            this.floorDarts.splice(d, 1);
            if (f.isHuman) this.callbacks.onSfx?.({ sfx: 'pickup', playerId: f.id });
          }
        }
      }

      // Pickups
      for (let p = this.pickups.length - 1; p >= 0; p -= 1) {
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
          this.addFloatingText(f.x, f.y - 28, pk.label, pk.color);
          if (f.isHuman) this.callbacks.onSfx?.({ sfx: 'pickup', playerId: f.id });
          this.pickups.splice(p, 1);
        }
      }
    }

    // Fighter soft separation
    for (let i = 0; i < this.fighters.length; i += 1) {
      const a = this.fighters[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.fighters.length; j += 1) {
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

    // Flying darts
    for (let i = this.darts.length - 1; i >= 0; i -= 1) {
      const d = this.darts[i];
      const stepX = d.vx * dt;
      const stepY = d.vy * dt;
      d.x += stepX;
      d.y += stepY;
      d.traveled += Math.hypot(stepX, stepY);

      let removeDart = false;
      if (d.x < 6 || d.x > WORLD_W - 6 || d.y < 6 || d.y > WORLD_H - 6 || d.traveled >= d.maxRange) {
        d.x = clamp(d.x, 12, WORLD_W - 12);
        d.y = clamp(d.y, 12, WORLD_H - 12);
        this.spawnFloorDart(d);
        removeDart = true;
      }

      if (!removeDart) {
        for (let o = this.obstacles.length - 1; o >= 0; o -= 1) {
          const ob = this.obstacles[o];
          if (circleRectIntersect(d.x, d.y, d.radius, ob)) {
            this.spawnBurst(d.x, d.y, d.tipColor, 4, 90);
            if (ob.type === 'box') this.damageObstacle(o, d.damage);
            this.spawnFloorDart(d);
            removeDart = true;
            break;
          }
        }
      }

      if (!removeDart) {
        const owner = this.fighters.find((f) => f.id === d.ownerId);
        for (let fIdx = 0; fIdx < this.fighters.length; fIdx += 1) {
          const f = this.fighters[fIdx];
          if (!f.alive || f.team === d.team || d.hitIds.has(f.id)) continue;
          if (dist(d.x, d.y, f.x, f.y) < f.radius + d.radius) {
            d.hitIds.add(f.id);
            const shotDist = dist(d.originX ?? d.x, d.originY ?? d.y, f.x, f.y);
            this.applyDamage(f, d.damage, owner, d.x, d.y, d.knockback, {
              weaponId: d.weaponId,
              isBomb: d.isBomb,
              distance: shotDist,
            });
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

      if (removeDart) this.darts.splice(i, 1);
    }

    // Dart bombs
    for (let i = this.bombs.length - 1; i >= 0; i -= 1) {
      const b = this.bombs[i];
      b.progress += dt / b.duration;
      b.x = b.startX + (b.targetX - b.startX) * Math.min(1, b.progress);
      b.y = b.startY + (b.targetY - b.startY) * Math.min(1, b.progress);
      if (b.progress >= 1) {
        this.explodeBomb(b);
        this.bombs.splice(i, 1);
      }
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy *= 0.92;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }

    // Floating texts
    for (let i = this.floatingTexts.length - 1; i >= 0; i -= 1) {
      const t = this.floatingTexts[i];
      t.y -= 32 * dt;
      t.life -= dt;
      if (t.life <= 0) this.floatingTexts.splice(i, 1);
    }
  }

  _applyHumanInput(fighter) {
    const rec = this.humanInputs.get(fighter.id);
    if (!rec) {
      fighter.vx = 0;
      fighter.vy = 0;
      return;
    }

    const inp = rec.latest;
    fighter.angle = inp.ang;

    if (rec.pendingSwap >= 0) {
      if (fighter.switchWeapon(rec.pendingSwap)) {
        this.callbacks.onSfx?.({ sfx: 'reload', playerId: fighter.id });
      }
      rec.pendingSwap = -1;
    }
    if (rec.pendingReload) {
      rec.pendingReload = false;
      if (fighter.startReload(null)) {
        this.callbacks.onSfx?.({ sfx: 'reload', playerId: fighter.id });
      }
    }
    if (rec.pendingDash) {
      rec.pendingDash = false;
      this.triggerDash(fighter, inp.mx, inp.my);
    }
    if (rec.pendingBomb) {
      const b = rec.pendingBomb;
      rec.pendingBomb = null;
      const tx = b.x !== null ? b.x : fighter.x + Math.cos(fighter.angle) * 300;
      const ty = b.y !== null ? b.y : fighter.y + Math.sin(fighter.angle) * 300;
      this.throwDartBomb(fighter, tx, ty);
    }

    if (fighter.dashTimer <= 0) {
      const spd = fighter.baseSpeed * (fighter.overdriveTimer > 0 ? 1.22 : 1);
      fighter.vx = inp.mx * spd;
      fighter.vy = inp.my * spd;
    }

    const wantsShoot = inp.fire || rec.pendingTap;
    if (wantsShoot && fighter.fireCooldown <= 0 && !fighter.isReloading) {
      rec.pendingTap = false;
      if (fighter.currentWeapon.mag <= 0) {
        fighter.startReload(null);
      } else {
        this.fireWeapon(fighter, fighter.angle, 1);
      }
    } else if (rec.pendingTap && fighter.fireCooldown > 0) {
      // Keep tap buffered until cooldown clears unless weapon is reloading
      if (fighter.isReloading) rec.pendingTap = false;
    }
  }
}
