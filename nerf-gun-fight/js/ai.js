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
      bot.aiStrafeTimer = 0.8 + Math.random() * 1.4;
    }

    bot.aiThinkTimer -= dt;

    // Pick best target
    let target = null;
    let bestScore = Infinity;
    for (let i = 0; i < game.fighters.length; i++) {
      const other = game.fighters[i];
      if (!other.alive || other.id === bot.id) continue;
      if (other.team === bot.team) continue;

      const d = dist(bot.x, bot.y, other.x, other.y);
      const los = hasLineOfSight(bot.x, bot.y, other.x, other.y, game.obstacles);
      const score = d - (los ? 220 : 0) - (other.isPlayer ? 40 : 0);
      if (score < bestScore) {
        bestScore = score;
        target = other;
      }
    }

    // Check nearby useful pickups (shield, medkit, overdrive, or ammo if low)
    let wantedPickup = null;
    const w = bot.currentWeapon;
    const lowAmmo = w.mag === 0 && w.reserve < 6;
    const needsHeal = bot.hp < bot.maxHp * 0.55 || bot.shield < 15;

    if (lowAmmo || needsHeal) {
      let bestPickDist = 360;
      for (let i = 0; i < game.pickups.length; i++) {
        const p = game.pickups[i];
        const d = dist(bot.x, bot.y, p.x, p.y);
        if (d < bestPickDist) {
          if (p.type === 'medkit' && bot.hp < bot.maxHp * 0.8) {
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

    // Switch weapon smartly based on range if current mag is empty & no reserve
    if (w.mag === 0 && w.reserve === 0) {
      for (let s = 0; s < bot.weapons.length; s++) {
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

    if (wantedPickup) {
      const ang = Math.atan2(wantedPickup.y - bot.y, wantedPickup.x - bot.x);
      moveX = Math.cos(ang);
      moveY = Math.sin(ang);
    } else if (target) {
      const d = dist(bot.x, bot.y, target.x, target.y);
      const angToTarget = Math.atan2(target.y - bot.y, target.x - bot.x);
      const hasLOS = hasLineOfSight(bot.x, bot.y, target.x, target.y, game.obstacles);

      // Lead target slightly based on dart speed
      const leadTime = clamp(d / bot.currentWeapon.spec.speed, 0, 0.45);
      const aimX = target.x + target.vx * leadTime;
      const aimY = target.y + target.vy * leadTime;
      const desiredAngle = Math.atan2(aimY - bot.y, aimX - bot.x);

      // Smoothly turn towards desired angle
      let deltaAngle = desiredAngle - bot.angle;
      while (deltaAngle > Math.PI) deltaAngle -= Math.PI * 2;
      while (deltaAngle < -Math.PI) deltaAngle += Math.PI * 2;
      bot.angle += clamp(deltaAngle, -dt * 9, dt * 9);

      // Preferred combat distance per blaster
      let idealDist = 340;
      if (bot.currentWeapon.spec.id === 'scatter') idealDist = 185;
      else if (bot.currentWeapon.spec.id === 'mega') idealDist = 540;
      else if (bot.currentWeapon.spec.id === 'rapid') idealDist = 290;

      if (bot.isBoss) idealDist = 280;

      // Retreat slightly if reloading or low HP
      if (bot.isReloading || bot.hp < 32) {
        idealDist += 180;
      }

      const fwd = d > idealDist + 55 ? 1 : d < idealDist - 55 ? -0.8 : 0;
      const strafe = hasLOS ? bot.aiStrafeDir * 0.85 : bot.aiStrafeDir * 0.45;

      moveX = Math.cos(angToTarget) * fwd - Math.sin(angToTarget) * strafe;
      moveY = Math.sin(angToTarget) * fwd + Math.cos(angToTarget) * strafe;

      // Avoid walls / world edges
      const margin = 90;
      if (bot.x < margin) moveX += 1.2;
      if (bot.x > WORLD_W - margin) moveX -= 1.2;
      if (bot.y < margin) moveY += 1.2;
      if (bot.y > WORLD_H - margin) moveY -= 1.2;

      // Obstacle avoidance nudge
      const probeDist = 48;
      const px = bot.x + moveX * probeDist;
      const py = bot.y + moveY * probeDist;
      for (let i = 0; i < game.obstacles.length; i++) {
        const ob = game.obstacles[i];
        if (px > ob.x - 18 && px < ob.x + ob.w + 18 && py > ob.y - 18 && py < ob.y + ob.h + 18) {
          const cx = ob.x + ob.w / 2;
          const cy = ob.y + ob.h / 2;
          const awayAng = Math.atan2(bot.y - cy, bot.x - cx);
          moveX += Math.cos(awayAng) * 1.4;
          moveY += Math.sin(awayAng) * 1.4;
        }
      }

      // Shooting decision
      if (hasLOS && d < bot.currentWeapon.spec.range * 1.05 && Math.abs(deltaAngle) < 0.35) {
        wantsShoot = true;
      }

      // Dive roll when under close fire or low HP
      if (bot.dashCooldown <= 0 && bot.hp < 45 && d < 320 && Math.random() < 0.04) {
        game.triggerDash(bot, moveX, moveY);
      }

      // Throw Dart Bomb occasionally if target is clustered or behind cover
      if (bot.bombCooldown <= 0 && d > 190 && d < 480 && Math.random() < 0.012) {
        wantsBomb = true;
      }
    } else {
      // Patrol center
      const ang = Math.atan2(WORLD_H / 2 - bot.y, WORLD_W / 2 - bot.x);
      moveX = Math.cos(ang);
      moveY = Math.sin(ang);
      bot.angle = ang;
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

    if (wantsBomb) {
      game.throwDartBomb(bot, target.x, target.y);
    }
  }

  window.NERF.AI = {
    updateAI,
  };
})();
