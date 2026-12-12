(() => {
  window.NERF = window.NERF || {};

  function updateAI(bot, dt, game) {
    const { clamp, dist, hasLineOfSight } = window.NERF.PHYSICS;
    const { WORLD_W, WORLD_H } = window.NERF.CONSTANTS;
    const diff = game.diffConfig;

    if (!bot.alive) return;

    bot.aiStrafeTimer -= dt;
    if (bot.aiStrafeTimer <= 0) {
      bot.aiStrafeDir *= -1;
      bot.aiStrafeTimer = 0.9 + Math.random() * 1.5;
    }

    bot.aiThinkTimer -= dt;
    bot.aiZoneTimer = (bot.aiZoneTimer || 0) - dt;

    // Pick best combat target (fair scoring — no unfair anti-human focus bias)
    let target = null;
    let bestScore = Infinity;
    for (let i = 0; i < game.fighters.length; i += 1) {
      const other = game.fighters[i];
      if (!other.alive || other.id === bot.id) continue;
      if (other.team === bot.team) continue;

      const d = dist(bot.x, bot.y, other.x, other.y);
      const los = hasLineOfSight(bot.x, bot.y, other.x, other.y, game.obstacles);
      // Prefer nearby threats with clear line of sight
      const score = d - (los ? 210 : 0);
      if (score < bestScore) {
        bestScore = score;
        target = other;
      }
    }

    // Human-like reaction delay when acquiring a new enemy target
    const nextTargetId = target ? target.id : null;
    if (nextTargetId !== bot.aiTargetId) {
      bot.aiTargetId = nextTargetId;
      bot.aiAcquireTimer = (diff.aiReaction || 0.38) * (0.75 + Math.random() * 0.5);
    } else if (bot.aiAcquireTimer > 0) {
      bot.aiAcquireTimer -= dt;
    }

    // Burst-and-breathe firing cadence so bots feel lively and beatable
    if (bot.aiPauseTimer > 0) {
      bot.aiPauseTimer -= dt;
      if (bot.aiPauseTimer <= 0) {
        const bMin = diff.aiBurstMin || 0.55;
        const bMax = diff.aiBurstMax || 1.0;
        bot.aiBurstTimer = bMin + Math.random() * (bMax - bMin);
      }
    } else {
      bot.aiBurstTimer -= dt;
      if (bot.aiBurstTimer <= 0) {
        const pMin = diff.aiPauseMin || 0.35;
        const pMax = diff.aiPauseMax || 0.65;
        bot.aiPauseTimer = pMin + Math.random() * (pMax - pMin);
      }
    }

    // Zone Control objective planner (when playing Zone Control mode)
    let objectiveZone = null;
    if (game.zones && game.zones.length > 0 && window.NERF.ZONES?.pickBotZoneTarget) {
      if (bot.aiZoneTimer <= 0 || !bot.aiZoneId) {
        objectiveZone = window.NERF.ZONES.pickBotZoneTarget(bot, game.zones, game.fighters);
        bot.aiZoneId = objectiveZone ? objectiveZone.id : null;
        bot.aiZoneTimer = 0.65 + Math.random() * 0.45;
      } else {
        objectiveZone = game.zones.find((z) => z.id === bot.aiZoneId) || null;
      }
    }

    // Check nearby useful pickups (medkit, armor, overdrive, or ammo if low)
    let wantedPickup = null;
    const w = bot.currentWeapon;
    const lowAmmo = w.mag === 0 && w.reserve < 6;
    const needsHeal = bot.hp < bot.maxHp * 0.5 || bot.shield < 12;

    if (lowAmmo || needsHeal) {
      let bestPickDist = 340;
      for (let i = 0; i < game.pickups.length; i += 1) {
        const p = game.pickups[i];
        const d = dist(bot.x, bot.y, p.x, p.y);
        if (d < bestPickDist) {
          if (p.type === 'medkit' && bot.hp < bot.maxHp * 0.78) {
            bestPickDist = d;
            wantedPickup = p;
          } else if (p.type === 'shield' && bot.shield < bot.maxShield) {
            bestPickDist = d;
            wantedPickup = p;
          } else if (p.type === 'darts' && lowAmmo) {
            bestPickDist = d;
            wantedPickup = p;
          } else if (p.type === 'overdrive') {
            bestPickDist = d;
            wantedPickup = p;
          }
        }
      }
    }

    // Switch weapon if current blaster is totally out of darts
    if (w.mag === 0 && w.reserve === 0) {
      for (let s = 0; s < bot.weapons.length; s += 1) {
        if (bot.weapons[s].mag > 0 || bot.weapons[s].reserve > 0) {
          bot.switchWeapon(s);
          break;
        }
      }
    }

    let moveX = 0;
    let moveY = 0;
    let wantsShoot = false;
    let wantsBomb = false;

    const turnRate = diff.aiTurnRate || 7.2;
    let targetDist = Infinity;
    let targetLOS = false;
    let deltaAngle = 0;

    // Aiming (always track visible combat threat if within engagement range)
    if (target) {
      targetDist = dist(bot.x, bot.y, target.x, target.y);
      targetLOS = hasLineOfSight(bot.x, bot.y, target.x, target.y, game.obstacles);

      // Gentle target leading — intentionally imperfect during dive rolls so dodging pays off
      const leadScale = target.dashTimer > 0 ? 0.15 : 0.65;
      const leadTime = clamp(targetDist / bot.currentWeapon.spec.speed, 0, 0.32) * leadScale;
      const aimX = target.x + target.vx * leadTime;
      const aimY = target.y + target.vy * leadTime;
      const desiredAngle = Math.atan2(aimY - bot.y, aimX - bot.x);

      deltaAngle = desiredAngle - bot.angle;
      while (deltaAngle > Math.PI) deltaAngle -= Math.PI * 2;
      while (deltaAngle < -Math.PI) deltaAngle += Math.PI * 2;
      bot.angle += clamp(deltaAngle, -dt * turnRate, dt * turnRate);

      if (
        targetLOS &&
        bot.aiAcquireTimer <= 0 &&
        bot.aiPauseTimer <= 0 &&
        targetDist < bot.currentWeapon.spec.range * 0.98 &&
        Math.abs(deltaAngle) < 0.32
      ) {
        wantsShoot = true;
      }

      if (bot.dashCooldown <= 0 && bot.hp < 40 && targetDist < 300 && Math.random() < 0.025) {
        game.triggerDash(bot, -Math.cos(bot.angle), -Math.sin(bot.angle));
      }

      if (bot.bombCooldown <= 0 && targetDist > 210 && targetDist < 450 && Math.random() < 0.0075) {
        wantsBomb = true;
      }
    }

    // Movement decision priority: Urgent Pickup -> Zone Objective -> Combat Positioning -> Patrol
    if (wantedPickup) {
      const ang = Math.atan2(wantedPickup.y - bot.y, wantedPickup.x - bot.x);
      moveX = Math.cos(ang);
      moveY = Math.sin(ang);
      if (!target) bot.angle = ang;
    } else if (objectiveZone) {
      const dZone = dist(bot.x, bot.y, objectiveZone.x, objectiveZone.y);
      const angToZone = Math.atan2(objectiveZone.y - bot.y, objectiveZone.x - bot.x);
      const needsCapture = objectiveZone.owner !== bot.team || objectiveZone.contested;

      if (dZone > objectiveZone.r * 0.62) {
        // Hustle toward the zone while gently strafing if trading fire
        moveX = Math.cos(angToZone);
        moveY = Math.sin(angToZone);
        if (target && targetLOS && targetDist < 480) {
          const strafe = bot.aiStrafeDir * 0.45;
          moveX += -Math.sin(angToZone) * strafe;
          moveY += Math.cos(angToZone) * strafe;
        }
      } else if (needsCapture) {
        // Stay inside the circle and strafe smoothly to stay lively while capping
        const orbitAng = angToZone + (Math.PI / 2) * bot.aiStrafeDir;
        moveX = Math.cos(orbitAng) * 0.7 + Math.cos(angToZone) * 0.35;
        moveY = Math.sin(orbitAng) * 0.7 + Math.sin(angToZone) * 0.35;
      } else if (target && targetDist < 540) {
        // Holding a friendly zone with a threat nearby: strafe around perimeter
        const angToTarget = Math.atan2(target.y - bot.y, target.x - bot.x);
        const strafe = bot.aiStrafeDir * 0.8;
        moveX = -Math.sin(angToTarget) * strafe + Math.cos(angToZone) * 0.25;
        moveY = Math.cos(angToTarget) * strafe + Math.sin(angToZone) * 0.25;
      } else {
        // Guard the zone perimeter smoothly
        const orbitAng = angToZone + (Math.PI / 2) * bot.aiStrafeDir;
        moveX = Math.cos(orbitAng) * 0.55;
        moveY = Math.sin(orbitAng) * 0.55;
      }

      if (!target || (!targetLOS && targetDist > 520)) {
        let da = angToZone - bot.angle;
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        bot.angle += clamp(da, -dt * turnRate, dt * turnRate);
      }
    } else if (target) {
      const angToTarget = Math.atan2(target.y - bot.y, target.x - bot.x);
      let idealDist = 350;
      if (bot.currentWeapon.spec.id === 'scatter') idealDist = 195;
      else if (bot.currentWeapon.spec.id === 'mega') idealDist = 560;
      else if (bot.currentWeapon.spec.id === 'rapid') idealDist = 300;
      if (bot.isBoss) idealDist = 285;
      if (bot.isReloading || bot.hp < 32) idealDist += 180;

      const fwd = targetDist > idealDist + 55 ? 1 : targetDist < idealDist - 55 ? -0.75 : 0;
      const strafe = targetLOS ? bot.aiStrafeDir * 0.82 : bot.aiStrafeDir * 0.45;
      moveX = Math.cos(angToTarget) * fwd - Math.sin(angToTarget) * strafe;
      moveY = Math.sin(angToTarget) * fwd + Math.cos(angToTarget) * strafe;
    } else {
      const ang = Math.atan2(WORLD_H / 2 - bot.y, WORLD_W / 2 - bot.x);
      moveX = Math.cos(ang);
      moveY = Math.sin(ang);
      bot.angle = ang;
    }

    // World edge avoidance
    const margin = 95;
    if (bot.x < margin) moveX += 1.2;
    if (bot.x > WORLD_W - margin) moveX -= 1.2;
    if (bot.y < margin) moveY += 1.2;
    if (bot.y > WORLD_H - margin) moveY -= 1.2;

    // Obstacle & fort-wall corner steering so bots flow cleanly through doors
    const moveLen = Math.hypot(moveX, moveY) || 1;
    const probeDist = 52;
    const px = bot.x + (moveX / moveLen) * probeDist;
    const py = bot.y + (moveY / moveLen) * probeDist;
    for (let i = 0; i < game.obstacles.length; i += 1) {
      const ob = game.obstacles[i];
      if (px > ob.x - 20 && px < ob.x + ob.w + 20 && py > ob.y - 20 && py < ob.y + ob.h + 20) {
        const cx = ob.x + ob.w / 2;
        const cy = ob.y + ob.h / 2;
        const awayAng = Math.atan2(bot.y - cy, bot.x - cx);
        // Push away + slide tangentially around wall corners
        moveX += Math.cos(awayAng) * 1.15 - Math.sin(awayAng) * bot.aiStrafeDir * 0.85;
        moveY += Math.sin(awayAng) * 1.15 + Math.cos(awayAng) * bot.aiStrafeDir * 0.85;
      }
    }

    // Apply movement
    const len = Math.hypot(moveX, moveY);
    if (len > 0.01 && bot.dashTimer <= 0) {
      const spd = bot.baseSpeed * diff.aiSpeedMult * (bot.overdriveTimer > 0 ? 1.2 : 1);
      bot.vx = (moveX / len) * spd;
      bot.vy = (moveY / len) * spd;
    } else if (bot.dashTimer <= 0) {
      bot.vx = 0;
      bot.vy = 0;
    }

    if (wantsShoot && bot.fireCooldown <= 0) {
      if (bot.currentWeapon.mag > 0) {
        const inaccuracy = (Math.random() - 0.5) * diff.aiAccuracy * 2;
        game.fireWeapon(bot, bot.angle + inaccuracy, diff.aiFireMult);
      } else {
        bot.startReload();
      }
    }

    if (wantsBomb && target) {
      game.throwDartBomb(bot, target.x, target.y);
    }
  }

  window.NERF.AI = {
    updateAI,
  };
})();
