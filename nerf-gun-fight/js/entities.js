(() => {
  window.NERF = window.NERF || {};

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function dist(ax, ay, bx, by) {
    return Math.hypot(bx - ax, by - ay);
  }

  function circleRectIntersect(cx, cy, r, rect) {
    const closestX = clamp(cx, rect.x, rect.x + rect.w);
    const closestY = clamp(cy, rect.y, rect.y + rect.h);
    const dx = cx - closestX;
    const dy = cy - closestY;
    return dx * dx + dy * dy < r * r;
  }

  function resolveCircleRect(entity, rect) {
    const closestX = clamp(entity.x, rect.x, rect.x + rect.w);
    const closestY = clamp(entity.y, rect.y, rect.y + rect.h);
    let dx = entity.x - closestX;
    let dy = entity.y - closestY;
    const d2 = dx * dx + dy * dy;

    if (d2 >= entity.radius * entity.radius) return false;

    if (d2 > 0.0001) {
      const d = Math.sqrt(d2);
      const overlap = entity.radius - d;
      entity.x += (dx / d) * overlap;
      entity.y += (dy / d) * overlap;
    } else {
      // Center is inside rect; push out via nearest edge
      const leftPen = entity.x - rect.x;
      const rightPen = rect.x + rect.w - entity.x;
      const topPen = entity.y - rect.y;
      const bottomPen = rect.y + rect.h - entity.y;
      const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);
      if (minPen === leftPen) entity.x = rect.x - entity.radius;
      else if (minPen === rightPen) entity.x = rect.x + rect.w + entity.radius;
      else if (minPen === topPen) entity.y = rect.y - entity.radius;
      else entity.y = rect.y + rect.h + entity.radius;
    }
    return true;
  }

  // Analytical slab segment-vs-AABB intersection (O(1) instead of step-sampling).
  function segmentIntersectsRect(x1, y1, x2, y2, rect) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    let tmin = 0;
    let tmax = 1;

    if (Math.abs(dx) < 1e-8) {
      if (x1 < rect.x || x1 > rect.x + rect.w) return false;
    } else {
      const invD = 1 / dx;
      let t1 = (rect.x - x1) * invD;
      let t2 = (rect.x + rect.w - x1) * invD;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return false;
    }

    if (Math.abs(dy) < 1e-8) {
      if (y1 < rect.y || y1 > rect.y + rect.h) return false;
    } else {
      const invD = 1 / dy;
      let t1 = (rect.y - y1) * invD;
      let t2 = (rect.y + rect.h - y1) * invD;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return false;
    }

    return tmax >= 0 && tmin <= 1;
  }

  function hasLineOfSight(x1, y1, x2, y2, obstacles) {
    for (let i = 0; i < obstacles.length; i++) {
      if (segmentIntersectsRect(x1, y1, x2, y2, obstacles[i])) {
        return false;
      }
    }
    return true;
  }

  class Fighter {
    constructor(opts) {
      const { BLASTERS } = window.NERF.CONSTANTS;
      this.id = opts.id;
      this.name = opts.name;
      this.isPlayer = Boolean(opts.isPlayer);
      this.isHuman = Boolean(opts.isHuman || opts.isPlayer);
      this.team = opts.team;
      this.color = opts.color;
      this.isBoss = Boolean(opts.isBoss);

      this.x = opts.x;
      this.y = opts.y;
      this.vx = 0;
      this.vy = 0;
      this.radius = this.isBoss ? 28 : 20;
      this.angle = opts.angle || 0;

      this.maxHp = opts.maxHp || 100;
      this.hp = this.maxHp;
      this.maxShield = opts.maxShield !== undefined ? opts.maxShield : 50;
      this.shield = this.maxShield;
      this.baseSpeed = opts.baseSpeed || 265;

      this.weapons = BLASTERS.map((spec) => ({
        spec,
        mag: spec.magSize,
        reserve: spec.startReserve,
      }));
      this.activeSlot = opts.startSlot || 0;

      this.fireCooldown = 0;
      this.isReloading = false;
      this.reloadTimer = 0;
      this.reloadDuration = 1;

      this.dashCooldown = 0;
      this.dashMaxCooldown = 2.4;
      this.dashTimer = 0;
      this.dashVx = 0;
      this.dashVy = 0;

      this.bombCooldown = 0;
      this.bombMaxCooldown = 7.0;

      this.overdriveTimer = 0;
      this.invulnTimer = 1.2;
      this.hitFlashTimer = 0;
      this.recoilOffset = 0;
      this.barrelSpin = 0;
      this.barrelSpinSpeed = 0;
      this.walkPhase = Math.random() * Math.PI * 2;

      this.alive = true;
      this.respawnTimer = 0;
      this.tags = 0;
      this.deaths = 0;
      this.damageDealt = 0;
      this.dartsScavenged = 0;
      this.streak = 0;

      // AI state
      this.aiRole = opts.aiRole || 'scout';
      this.aiStrafeDir = Math.random() < 0.5 ? 1 : -1;
      this.aiStrafeTimer = 1 + Math.random() * 1.5;
      this.aiTargetId = null;
      this.aiThinkTimer = Math.random() * 0.3;
      this.aiZoneId = null;
      this.aiZoneTimer = Math.random() * 0.4;
      this.aiAcquireTimer = 0.25;
      this.aiBurstTimer = 0.7;
      this.aiPauseTimer = 0;
    }

    get currentWeapon() {
      return this.weapons[this.activeSlot];
    }

    switchWeapon(slotIdx) {
      if (slotIdx < 0 || slotIdx >= this.weapons.length || slotIdx === this.activeSlot) return false;
      this.activeSlot = slotIdx;
      this.isReloading = false;
      this.reloadTimer = 0;
      this.fireCooldown = Math.min(this.fireCooldown, 0.12);
      return true;
    }

    startReload(soundEngine) {
      const w = this.currentWeapon;
      if (this.isReloading || !this.alive) return false;
      if (w.mag >= w.spec.magSize || w.reserve <= 0) return false;
      this.isReloading = true;
      this.reloadDuration = w.spec.reloadTime * (this.overdriveTimer > 0 ? 0.65 : 1);
      this.reloadTimer = this.reloadDuration;
      if (this.isPlayer && soundEngine) {
        soundEngine.playReload();
      }
      return true;
    }

    finishReload() {
      const w = this.currentWeapon;
      const needed = w.spec.magSize - w.mag;
      const take = Math.min(needed, w.reserve);
      w.mag += take;
      w.reserve -= take;
      this.isReloading = false;
      this.reloadTimer = 0;
    }

    resetForRespawn(x, y) {
      this.x = x;
      this.y = y;
      this.vx = 0;
      this.vy = 0;
      this.hp = this.maxHp;
      this.shield = this.maxShield;
      this.alive = true;
      this.isReloading = false;
      this.reloadTimer = 0;
      this.dashTimer = 0;
      this.invulnTimer = 1.6;
      this.overdriveTimer = 0;
      this.streak = 0;
      this.weapons.forEach((w) => {
        w.mag = w.spec.magSize;
        w.reserve = Math.max(w.reserve, Math.ceil(w.spec.startReserve * 0.75));
      });
    }
  }

  window.NERF.PHYSICS = {
    clamp,
    dist,
    circleRectIntersect,
    resolveCircleRect,
    segmentIntersectsRect,
    hasLineOfSight,
    Fighter,
  };
})();
