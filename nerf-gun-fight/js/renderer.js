(() => {
  window.NERF = window.NERF || {};

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false });
      this.grassCache = {};
      this.floorCache = {};
      this.shadeCache = new Map();
      this.quality = { strokes: true, shadows: true };

      // Reusable scratch arrays for zero-allocation drawCube3D
      this._bx = new Float64Array(4);
      this._by = new Float64Array(4);
      this._botY = new Float64Array(4);
      this._topY = new Float64Array(4);
      this._queue = [];
    }

    setQuality(preset) {
      if (!preset) return;
      this.quality = {
        strokes: preset.strokes !== false,
        shadows: preset.shadows !== false,
      };
    }

    getGrassPattern(ctx, map) {
      const key = `${map.grassTint || '#3d8b37'}_${map.grassAlt || '#357b30'}`;
      if (this.grassCache[key]) return this.grassCache[key];

      const tile = document.createElement('canvas');
      tile.width = 256;
      tile.height = 256;
      const g = tile.getContext('2d');

      const c1 = map.grassTint || '#3d8b37';
      const c2 = map.grassAlt || '#357b30';

      g.fillStyle = c1;
      g.fillRect(0, 0, 256, 256);

      g.fillStyle = c2;
      g.globalAlpha = 0.42;
      g.fillRect(0, 0, 256, 64);
      g.fillRect(0, 128, 256, 64);
      g.globalAlpha = 1;

      let seed = 1337;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };

      for (let i = 0; i < 45; i++) {
        const x = rand() * 256;
        const y = rand() * 256;
        const r = 8 + rand() * 18;
        g.fillStyle = rand() > 0.5 ? this.shadeHex(c1, 1.1) : this.shadeHex(c2, 0.9);
        g.globalAlpha = 0.25;
        g.beginPath();
        g.ellipse(x, y, r, r * 0.65, rand() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;

      for (let i = 0; i < 180; i++) {
        const x = rand() * 252 + 2;
        const y = rand() * 252 + 2;
        const h = 4 + rand() * 5;
        g.strokeStyle = rand() > 0.4 ? '#65c447' : '#266323';
        g.lineWidth = 1.4;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x - 2, y - h);
        g.moveTo(x + 1, y);
        g.lineTo(x + 2.5, y - h * 0.85);
        g.stroke();
      }

      const pat = ctx.createPattern(tile, 'repeat');
      this.grassCache[key] = pat;
      return pat;
    }

    /** Pre-render static arena grass, chalk lines, fort floors, and pickup pads once per map. */
    getStaticFloor(map, forts, worldW, worldH) {
      const key = `${map.name}_${worldW}_${worldH}`;
      if (this.floorCache[key]) return this.floorCache[key];

      const scale = 0.5;
      const off = document.createElement('canvas');
      off.width = Math.round(worldW * scale);
      off.height = Math.round(worldH * scale);
      const g = off.getContext('2d', { alpha: false });
      g.scale(scale, scale);

      const grassPat = this.getGrassPattern(g, map);
      g.fillStyle = grassPat || map.grassTint || '#3d8b37';
      g.fillRect(0, 0, worldW, worldH);

      if (map.zoneRect) {
        const r = map.zoneRect;
        g.save();
        g.strokeStyle = r.border || '#ffffff';
        g.lineWidth = 4;
        g.globalAlpha = 0.35;
        g.setLineDash([18, 12]);
        this.roundRect(g, r.x, r.y, r.w, r.h, 24);
        g.stroke();
        g.restore();
      }

      g.save();
      g.translate(worldW / 2, worldH / 2);
      g.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      g.lineWidth = 5;
      g.beginPath();
      g.ellipse(0, 0, 125, 100, 0, 0, Math.PI * 2);
      g.stroke();
      g.restore();

      if (forts && forts.length) {
        for (let i = 0; i < forts.length; i++) {
          const ft = forts[i];
          g.fillStyle = '#7c5836';
          g.fillRect(ft.x + 8, ft.y + 8, ft.w - 16, ft.h - 16);
          g.strokeStyle = '#5c3f24';
          g.lineWidth = 2;
          g.beginPath();
          for (let py = ft.y + 24; py < ft.y + ft.h - 12; py += 20) {
            g.moveTo(ft.x + 10, py);
            g.lineTo(ft.x + ft.w - 10, py);
          }
          g.stroke();
        }
      }

      const pads = map.pickupPads || [];
      for (let i = 0; i < pads.length; i++) {
        const p = pads[i];
        g.save();
        g.translate(p.x, p.y);
        g.fillStyle = 'rgba(15, 23, 42, 0.35)';
        g.beginPath();
        g.ellipse(0, 0, 24, 18, 0, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        g.setLineDash([5, 5]);
        g.lineWidth = 2;
        g.stroke();
        g.restore();
      }

      // Arena perimeter fence border baked right into static floor
      g.strokeStyle = '#ff6b00';
      g.lineWidth = 8;
      g.strokeRect(4, 4, worldW - 8, worldH - 8);

      this.floorCache[key] = off;
      return off;
    }

    render(game) {
      const ctx = this.ctx;
      const view = game.view;
      const w = view.cssW;
      const h = view.cssH;
      const { WORLD_W, WORLD_H } = window.NERF.CONSTANTS;

      ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
      ctx.fillStyle = '#0b1120';
      ctx.fillRect(0, 0, w, h);

      if (!game.mapConfig) return;

      const shakeX = game.shake > 0.05 ? (Math.random() - 0.5) * game.shake * 2 : 0;
      const shakeY = game.shake > 0.05 ? (Math.random() - 0.5) * game.shake * 2 : 0;

      // Visible world frustum bounds (+140px margin for 3D roofs/extrusion)
      const pad = 140;
      const minX = game.camX - view.w / 2 - pad;
      const maxX = game.camX + view.w / 2 + pad;
      const minY = game.camY - view.h / 2 - pad;
      const maxY = game.camY + view.h / 2 + pad;

      ctx.save();
      ctx.scale(view.zoom, view.zoom);
      ctx.translate(
        Math.round(view.w / 2 - game.camX + shakeX),
        Math.round(view.h / 2 - game.camY + shakeY)
      );

      this.drawArenaFloor(ctx, game.mapConfig, game.forts, WORLD_W, WORLD_H);
      if (game.zones && game.zones.length) {
        this.drawZonesFloor(ctx, game.zones, game.time);
      }
      this.drawFloorDarts(ctx, game.floorDarts, minX, maxX, minY, maxY);

      // Unified Y-sorted 3D world pass (frustum-culled, reusing queue array)
      const queue = this._queue;
      let qLen = 0;
      const pushQ = (sortY, kind, item) => {
        if (qLen < queue.length) {
          queue[qLen].sortY = sortY;
          queue[qLen].kind = kind;
          queue[qLen].item = item;
        } else {
          queue.push({ sortY, kind, item });
        }
        qLen += 1;
      };

      const obs = game.obstacles;
      for (let i = 0; i < obs.length; i++) {
        const ob = obs[i];
        if (ob.x + ob.w < minX || ob.x > maxX || ob.y + ob.h < minY || ob.y > maxY) continue;
        pushQ(ob.y + ob.h, 'obstacle', ob);
      }

      const pickups = game.pickups;
      for (let i = 0; i < pickups.length; i++) {
        const p = pickups[i];
        if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        pushQ(p.y + 12, 'pickup', p);
      }

      const darts = game.darts;
      for (let i = 0; i < darts.length; i++) {
        const d = darts[i];
        if (d.x < minX || d.x > maxX || d.y < minY || d.y > maxY) continue;
        pushQ(d.y + 4, 'dart', d);
      }

      const bombs = game.bombs;
      for (let i = 0; i < bombs.length; i++) {
        const b = bombs[i];
        if (b.x < minX || b.x > maxX || b.y < minY || b.y > maxY) continue;
        pushQ(b.y + 8, 'bomb', b);
      }

      const fighters = game.fighters;
      for (let i = 0; i < fighters.length; i++) {
        const f = fighters[i];
        if (!f.alive) continue;
        if (f.x < minX || f.x > maxX || f.y < minY || f.y > maxY) continue;
        pushQ(f.y + f.radius * 0.35, 'fighter', f);
      }

      queue.length = qLen;
      queue.sort((a, b) => a.sortY - b.sortY);

      for (let i = 0; i < qLen; i++) {
        const entry = queue[i];
        if (entry.kind === 'obstacle') this.drawObstacle3D(ctx, entry.item);
        else if (entry.kind === 'pickup') this.drawPickup3D(ctx, entry.item, game.time);
        else if (entry.kind === 'dart') this.drawDart3D(ctx, entry.item);
        else if (entry.kind === 'bomb') this.drawBomb3D(ctx, entry.item);
        else if (entry.kind === 'fighter') this.drawFighter3D(ctx, entry.item, game.time);
      }

      this.drawParticles3D(ctx, game.particles, minX, maxX, minY, maxY);
      this.drawFortRoofs(ctx, game.forts, minX, maxX, minY, maxY);
      if (game.zones && game.zones.length) {
        this.drawZoneMarkers(ctx, game.zones, game.time);
      }
      this.drawFighterHUDs(ctx, game.fighters, minX, maxX, minY, maxY);
      this.drawFloatingTexts(ctx, game.floatingTexts, minX, maxX, minY, maxY);

      ctx.restore();

      if (game.state === 'playing' && !game.hidePlayerOverlays) {
        this.drawMinimap(ctx, game);
        this.drawCrosshair(ctx, game);
      }
    }

    drawArenaFloor(ctx, map, forts, worldW, worldH) {
      const floor = this.getStaticFloor(map, forts, worldW, worldH);
      ctx.drawImage(floor, 0, 0, worldW, worldH);
    }

    drawZonesFloor(ctx, zones, time) {
      for (let i = 0; i < zones.length; i += 1) {
        const z = zones[i];
        const pulse = 0.5 + 0.5 * Math.sin(time * (z.contested ? 11 : 3.5) + i);
        const ownerColor = z.owner === 'blue'
          ? '#0095ff'
          : z.owner === 'orange'
            ? '#ff6b00'
            : '#cbd5e1';
        const capColor = z.contested
          ? '#facc15'
          : z.progress > 0
            ? '#38bdf8'
            : z.progress < 0
              ? '#fb923c'
              : '#cbd5e1';

        ctx.save();
        ctx.fillStyle = z.contested
          ? `rgba(250, 204, 21, ${0.14 + pulse * 0.1})`
          : z.owner === 'blue'
            ? `rgba(0, 149, 255, ${0.16 + (z.holdTier || 1) * 0.03})`
            : z.owner === 'orange'
              ? `rgba(255, 107, 0, ${0.16 + (z.holdTier || 1) * 0.03})`
              : 'rgba(226, 232, 240, 0.1)';
        ctx.beginPath();
        ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = ownerColor;
        ctx.globalAlpha = 0.32;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(z.x, z.y, z.r * 0.68, 0, Math.PI * 2);
        ctx.stroke();

        ctx.globalAlpha = z.contested ? 0.92 : 0.72;
        ctx.strokeStyle = z.contested ? '#facc15' : ownerColor;
        ctx.lineWidth = z.contested ? 5 : 3.5;
        ctx.beginPath();
        ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2);
        ctx.stroke();

        const absProg = Math.min(1, Math.abs(z.progress || 0));
        if (absProg > 0.01) {
          ctx.globalAlpha = 0.95;
          ctx.strokeStyle = capColor;
          ctx.lineWidth = 8;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(z.x, z.y, z.r + 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * absProg);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    drawZoneMarkers(ctx, zones, time) {
      for (let i = 0; i < zones.length; i += 1) {
        const z = zones[i];
        const tierLabel = z.holdTier >= 3 ? '2×' : z.holdTier === 2 ? '1.5×' : z.owner ? '1×' : '';
        const bg = z.contested
          ? 'rgba(202, 138, 4, 0.92)'
          : z.owner === 'blue'
            ? 'rgba(2, 132, 199, 0.92)'
            : z.owner === 'orange'
              ? 'rgba(234, 88, 12, 0.92)'
              : 'rgba(15, 23, 42, 0.86)';
        const border = z.contested ? '#fef08a' : 'rgba(255, 255, 255, 0.72)';
        const bob = Math.sin(time * 3 + i) * 2.5;
        const my = z.y - 62 + bob;

        ctx.save();
        ctx.fillStyle = bg;
        ctx.strokeStyle = border;
        ctx.lineWidth = 2.5;
        this.roundRect(ctx, z.x - 24, my - 20, 48, 38, 10);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = '900 20px Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(z.id, z.x, my - 2);

        const sub = z.contested
          ? 'CONTESTED'
          : z.capturingTeam
            ? 'CAPPING'
            : tierLabel;
        if (sub) {
          ctx.font = '800 10px Segoe UI, sans-serif';
          ctx.fillStyle = z.contested ? '#fef08a' : '#e2e8f0';
          ctx.fillText(sub, z.x, my + 28);
        }
        ctx.restore();
      }
    }

    /** Fast 2D foam floor darts (avoids 180+ heavy 3D cubes per frame). */
    drawFloorDarts(ctx, floorDarts, minX, maxX, minY, maxY) {
      if (!floorDarts || !floorDarts.length) return;
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 0; i < floorDarts.length; i++) {
        const d = floorDarts[i];
        if (d.x < minX || d.x > maxX || d.y < minY || d.y > maxY) continue;
        const c = Math.cos(d.angle);
        const s = Math.sin(d.angle);
        const x0 = d.x - c * 5;
        const y0 = d.y - s * 5;
        const x1 = d.x + c * 4;
        const y1 = d.y + s * 4;
        const x2 = d.x + c * 7.5;
        const y2 = d.y + s * 7.5;

        ctx.strokeStyle = d.color;
        ctx.lineWidth = 4.2;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();

        ctx.strokeStyle = d.tipColor;
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
      ctx.restore();
    }

    drawPickup3D(ctx, p, time) {
      const bobZ = 10 + Math.sin(time * 4 + p.x) * 4;
      const spin = time * 1.4;

      if (this.quality.shadows) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
        ctx.beginPath();
        ctx.ellipse(p.x + 2, p.y + 4, 16, 11, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.save();
      ctx.fillStyle = p.color;
      ctx.globalAlpha = 0.25 + Math.sin(time * 6) * 0.08;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 24, 17, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      this.drawCube3D(ctx, p.x, p.y, bobZ, bobZ + 18, 20, 20, spin, p.color);

      const labelY = p.y - (bobZ + 22) * 0.68 - 6;
      ctx.font = 'bold 10px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0f172a';
      ctx.fillText(p.label, p.x + 1, labelY + 1);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(p.label, p.x, labelY);
    }

    drawObstacle3D(ctx, ob) {
      const cx = ob.x + ob.w / 2;
      const cy = ob.y + ob.h / 2;

      if (this.quality.shadows) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.26)';
        ctx.fillRect(ob.x + 7, ob.y + 9, ob.w, ob.h);
      }

      if (ob.type === 'fortwall') {
        const col = ob.wallColor || '#c28e54';
        this.drawCube3D(ctx, cx, cy, 0, 42, ob.w, ob.h, 0, col);
      } else if (ob.type === 'box') {
        this.drawCube3D(ctx, cx, cy, 0, 34, ob.w, ob.h, 0, '#c28e54');
        const lift = 34 * 0.68;
        ctx.fillStyle = '#e7c99d';
        ctx.fillRect(ob.x + ob.w / 2 - 7, ob.y - lift + 2, 14, ob.h - 4);
        if (ob.hp < ob.maxHp * 0.7) {
          ctx.strokeStyle = '#451a03';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(ob.x + 12, ob.y - lift + 14);
          ctx.lineTo(ob.x + ob.w * 0.55, ob.y - lift + ob.h * 0.5);
          ctx.lineTo(ob.x + ob.w - 14, ob.y - lift + ob.h - 18);
          ctx.stroke();
        }
      } else if (ob.type === 'couch') {
        this.drawCube3D(ctx, cx, cy, 0, 16, ob.w, ob.h, 0, '#9a3412');
        if (ob.w > ob.h) {
          this.drawCube3D(ctx, cx, ob.y + 12, 16, 30, ob.w - 4, 22, 0, '#7c2d12');
        } else {
          this.drawCube3D(ctx, ob.x + 12, cy, 16, 30, 22, ob.h - 4, 0, '#7c2d12');
        }
      } else if (ob.type === 'table') {
        this.drawCube3D(ctx, cx, cy, 0, 18, ob.w - 14, ob.h - 14, 0, '#5c2d0c');
        this.drawCube3D(ctx, cx, cy, 18, 25, ob.w, ob.h, 0, '#92400e');
      } else if (ob.type === 'bunker') {
        this.drawCube3D(ctx, cx, cy, 0, 24, ob.w, ob.h, 0, '#0284c7');
        this.drawCube3D(ctx, cx, cy, 24, 31, ob.w - 16, ob.h - 16, 0, '#ff6b00');
      } else {
        const isHedge = ob.label && ob.label.includes('HEDGE');
        if (isHedge) {
          this.drawCube3D(ctx, cx, cy, 0, 32, ob.w, ob.h, 0, '#166534');
          this.drawCube3D(ctx, cx, cy, 32, 40, ob.w - 14, ob.h - 14, 0, '#22c55e');
        } else {
          this.drawCube3D(ctx, cx, cy, 0, 44, ob.w, ob.h, 0, '#334155');
        }
      }

      if (ob.label && ob.type !== 'box' && ob.type !== 'fortwall') {
        const lift = ob.type === 'table' ? 25 * 0.68 : ob.type === 'bunker' ? 31 * 0.68 : ob.type === 'couch' ? 16 * 0.68 : 44 * 0.68;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.font = 'bold 10px Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ob.label, cx, cy - lift);
      }
    }

    drawFortRoofs(ctx, forts, minX, maxX, minY, maxY) {
      if (!forts || !forts.length) return;
      for (let i = 0; i < forts.length; i++) {
        const ft = forts[i];
        if (ft.roofAlpha <= 0.03) continue;
        if (ft.x + ft.w < minX || ft.x > maxX || ft.y + ft.h < minY || ft.y > maxY) continue;

        ctx.save();
        ctx.globalAlpha = ft.roofAlpha;
        const cx = ft.x + ft.w / 2;
        const cy = ft.y + ft.h / 2;
        this.drawCube3D(ctx, cx, cy, 42, 50, ft.w + 8, ft.h + 8, 0, ft.roofColor || '#b45309');

        const lift = 50 * 0.68;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.font = '900 13px Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ft.label, cx, cy - lift);
        ctx.restore();
      }
    }

    drawBomb3D(ctx, b) {
      const arcZ = 16 + Math.sin(b.progress * Math.PI) * 58;
      if (this.quality.shadows) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
        ctx.beginPath();
        ctx.ellipse(b.x, b.y, 10, 7, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      this.drawCube3D(ctx, b.x, b.y, arcZ, arcZ + 14, 14, 14, b.progress * 8, '#ff6b00');
      this.drawCube3D(ctx, b.x, b.y, arcZ + 14, arcZ + 18, 8, 8, b.progress * 8, '#ffd000');
    }

    /** Crisp, high-speed 2D flying foam dart with speed trail (0 drawCube3D calls). */
    drawDart3D(ctx, d) {
      const lift = 18.5 * 0.68;
      const c = Math.cos(d.angle);
      const s = Math.sin(d.angle);
      const halfLen = d.length * 0.5;
      const bodyBackX = d.x - c * halfLen;
      const bodyBackY = d.y - lift - s * halfLen;
      const tipStartX = d.x + c * (halfLen * 0.4);
      const tipStartY = d.y - lift + s * (halfLen * 0.4);
      const tipEndX = d.x + c * halfLen;
      const tipEndY = d.y - lift + s * halfLen;

      ctx.save();
      ctx.lineCap = 'round';
      // Speed trail
      ctx.strokeStyle = d.color;
      ctx.globalAlpha = 0.32;
      ctx.lineWidth = d.radius * 1.25;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y - lift);
      ctx.lineTo(d.x - d.vx * 0.032, d.y - d.vy * 0.032 - lift);
      ctx.stroke();

      // Foam body
      ctx.globalAlpha = 1;
      ctx.strokeStyle = d.color;
      ctx.lineWidth = d.radius * 1.5;
      ctx.beginPath();
      ctx.moveTo(bodyBackX, bodyBackY);
      ctx.lineTo(tipStartX, tipStartY);
      ctx.stroke();

      // Rubber tip
      ctx.strokeStyle = d.tipColor;
      ctx.lineWidth = d.radius * 1.75;
      ctx.beginPath();
      ctx.moveTo(tipStartX, tipStartY);
      ctx.lineTo(tipEndX, tipEndY);
      ctx.stroke();
      ctx.restore();
    }

    shadeHex(hex, factor) {
      if (!hex || hex[0] !== '#' || hex.length !== 7) return hex;
      const q = Math.round(factor * 50);
      const key = `${hex}_${q}`;
      const hit = this.shadeCache.get(key);
      if (hit) return hit;
      const f = q / 50;
      const r = Math.min(255, Math.max(0, Math.round(parseInt(hex.slice(1, 3), 16) * f)));
      const g = Math.min(255, Math.max(0, Math.round(parseInt(hex.slice(3, 5), 16) * f)));
      const b = Math.min(255, Math.max(0, Math.round(parseInt(hex.slice(5, 7), 16) * f)));
      const out = `rgb(${r},${g},${b})`;
      if (this.shadeCache.size < 512) this.shadeCache.set(key, out);
      return out;
    }

    drawCube3D(ctx, cx, cy, z0, z1, w, d, angle, color, opts = null) {
      const extrude = 0.68;
      const hw = w * 0.5;
      const hd = d * 0.5;
      const z0e = z0 * extrude;
      const z1e = z1 * extrude;
      const bx = this._bx;
      const by = this._by;
      const botY = this._botY;
      const topY = this._topY;

      if (angle === 0) {
        bx[0] = cx - hw; by[0] = cy - hd;
        bx[1] = cx + hw; by[1] = cy - hd;
        bx[2] = cx + hw; by[2] = cy + hd;
        bx[3] = cx - hw; by[3] = cy + hd;
      } else {
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);
        const hwC = hw * cosA;
        const hwS = hw * sinA;
        const hdC = hd * cosA;
        const hdS = hd * sinA;
        bx[0] = cx - hwC + hdS; by[0] = cy - hwS - hdC;
        bx[1] = cx + hwC + hdS; by[1] = cy + hwS - hdC;
        bx[2] = cx + hwC - hdS; by[2] = cy + hwS + hdC;
        bx[3] = cx - hwC - hdS; by[3] = cy - hwS + hdC;
      }

      for (let i = 0; i < 4; i++) {
        botY[i] = by[i] - z0e;
        topY[i] = by[i] - z1e;
      }

      const doStroke = this.quality.strokes;
      const strokeCol = (opts && opts.stroke) || 'rgba(15, 23, 42, 0.84)';
      const lxLight = -0.55;
      const lyLight = -0.83;

      for (let i = 0; i < 4; i++) {
        const next = (i + 1) & 3;
        const dx = bx[next] - bx[i];
        const dy = by[next] - by[i];
        const nx = dy;
        const ny = -dx;
        if (ny <= 0.05) continue;

        const len = Math.hypot(nx, ny) || 1;
        const dot = (nx * lxLight + ny * lyLight) / len;
        const shade = 0.62 + (dot + 1) * 0.14;

        ctx.fillStyle = this.shadeHex(color, shade);
        ctx.beginPath();
        ctx.moveTo(bx[i], botY[i]);
        ctx.lineTo(bx[next], botY[next]);
        ctx.lineTo(bx[next], topY[next]);
        ctx.lineTo(bx[i], topY[i]);
        ctx.closePath();
        ctx.fill();

        if (doStroke) {
          ctx.strokeStyle = strokeCol;
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
      }

      ctx.fillStyle = this.shadeHex(color, (opts && opts.topShade) || 1.08);
      ctx.beginPath();
      ctx.moveTo(bx[0], topY[0]);
      ctx.lineTo(bx[1], topY[1]);
      ctx.lineTo(bx[2], topY[2]);
      ctx.lineTo(bx[3], topY[3]);
      ctx.closePath();
      ctx.fill();
      if (doStroke) {
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = 1.3;
        ctx.stroke();
      }
    }

    drawFighter3D(ctx, f, time) {
      const s = f.isBoss ? 1.42 : 1.0;
      const cosA = Math.cos(f.angle);
      const sinA = Math.sin(f.angle);
      const flash = f.hitFlashTimer > 0;

      const toWorld = (lx, ly) => ({
        x: f.x + lx * cosA - ly * sinA,
        y: f.y + lx * sinA + ly * cosA,
      });

      if (f.overdriveTimer > 0) {
        ctx.save();
        ctx.strokeStyle = '#ffd000';
        ctx.lineWidth = 3;
        ctx.globalAlpha = 0.6 + Math.sin(time * 12) * 0.3;
        ctx.beginPath();
        ctx.ellipse(f.x, f.y + 3, f.radius + 9, (f.radius + 9) * 0.72, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else if (f.invulnTimer > 0) {
        ctx.save();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.55;
        ctx.beginPath();
        ctx.ellipse(f.x, f.y + 3, f.radius + 7, (f.radius + 7) * 0.72, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      if (this.quality.shadows) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
        ctx.beginPath();
        ctx.ellipse(f.x + 5, f.y + 6, f.radius * 1.02, f.radius * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      const teamColor = flash ? '#ffffff' : f.color;
      const darkPants = flash ? '#ffffff' : '#1e293b';
      const skinColor = flash ? '#ffffff' : '#fcd38d';
      const visorLens = flash ? '#ffffff' : '#38bdf8';

      // 1) Animated Cube Feet
      const stride = Math.sin(f.walkPhase) * 6 * s;
      const f1 = toWorld(stride, -6 * s);
      const f2 = toWorld(-stride, 6 * s);
      if (f1.y <= f2.y) {
        this.drawCube3D(ctx, f1.x, f1.y, 0, 8 * s, 9 * s, 8 * s, f.angle, darkPants);
        this.drawCube3D(ctx, f2.x, f2.y, 0, 8 * s, 9 * s, 8 * s, f.angle, darkPants);
      } else {
        this.drawCube3D(ctx, f2.x, f2.y, 0, 8 * s, 9 * s, 8 * s, f.angle, darkPants);
        this.drawCube3D(ctx, f1.x, f1.y, 0, 8 * s, 9 * s, 8 * s, f.angle, darkPants);
      }

      // 2) Mid-body: Torso, Vest & Blaster (compact cube count for high FPS!)
      const spec = f.currentWeapon.spec;
      const recoil = (f.recoilOffset || 0) * 0.85;
      const isMinigun = spec.id === 'minigun';

      this.drawCube3D(ctx, f.x, f.y, 8 * s, 23 * s, 14 * s, 21 * s, f.angle, teamColor);
      if (f.shield > 0) {
        const vp = toWorld(2.5 * s, 0);
        this.drawCube3D(ctx, vp.x, vp.y, 11 * s, 21 * s, 12 * s, 17 * s, f.angle, flash ? '#ffffff' : '#38bdf8');
      }

      if (isMinigun) {
        const housing = toWorld(17 * s - recoil, 7 * s);
        const barrel = toWorld(32 * s - recoil, 7 * s);
        const muzzle = toWorld(40 * s - recoil, 7 * s);
        this.drawCube3D(ctx, housing.x, housing.y, 12 * s, 21 * s, 15 * s, 11 * s, f.angle, flash ? '#ffffff' : '#334155');
        this.drawCube3D(ctx, barrel.x, barrel.y, 14.5 * s, 19.5 * s, 17 * s, 7.5 * s, f.angle, flash ? '#ffffff' : '#94a3b8');
        this.drawCube3D(ctx, muzzle.x, muzzle.y, 13.5 * s, 21 * s, 5 * s, 10 * s, f.angle, flash ? '#ffffff' : '#ff6b00');
      } else {
        const bLen = (spec.id === 'mega' ? 28 : spec.id === 'rapid' ? 22 : 20) * s;
        const bThick = (spec.id === 'mega' ? 8 : spec.id === 'scatter' ? 8 : 6) * s;
        const body = toWorld(14 * s + bLen * 0.38 - recoil, 11 * s);
        const tip = toWorld(14 * s + bLen * 0.85 - recoil, 11 * s);
        this.drawCube3D(ctx, body.x, body.y, 14 * s, 21 * s, bLen * 0.8, bThick, f.angle, flash ? '#ffffff' : spec.bodyColor);
        this.drawCube3D(ctx, tip.x, tip.y, 14.5 * s, 20.5 * s, 6 * s, bThick * 1.08, f.angle, flash ? '#ffffff' : spec.accentColor);
      }

      // 3) Cube Head + Visor + Cap
      this.drawCube3D(ctx, f.x, f.y, 23 * s, 38 * s, 16 * s, 16 * s, f.angle, skinColor);
      const visor = toWorld(9 * s, 0);
      this.drawCube3D(ctx, visor.x, visor.y, 28 * s, 32.5 * s, 3 * s, 13 * s, f.angle, visorLens);
      this.drawCube3D(ctx, f.x, f.y, 36 * s, 42 * s, 17.5 * s, 17.5 * s, f.angle, teamColor);
      const brim = toWorld(10.5 * s, 0);
      this.drawCube3D(ctx, brim.x, brim.y, 35 * s, 37.5 * s, 6.5 * s, 15 * s, f.angle, teamColor);

      if (f.isReloading) {
        const prog = 1 - f.reloadTimer / f.reloadDuration;
        ctx.strokeStyle = '#ffd000';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(f.x, f.y - 18 * s, f.radius + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog);
        ctx.stroke();
      }
    }

    drawFighterHUDs(ctx, fighters, minX, maxX, minY, maxY) {
      ctx.save();
      ctx.textAlign = 'center';
      for (let i = 0; i < fighters.length; i++) {
        const f = fighters[i];
        if (!f.alive) continue;
        if (f.x < minX || f.x > maxX || f.y < minY || f.y > maxY) continue;
        const s = f.isBoss ? 1.42 : 1.0;
        const barW = f.isBoss ? 68 : 48;
        const barX = f.x;
        const barY = f.y - 44 * s - 12;

        ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
        ctx.fillRect(barX - barW / 2 - 2, barY - 2, barW + 4, 11);

        const hpRatio = Math.max(0, f.hp / f.maxHp);
        ctx.fillStyle = f.team === 'blue' ? '#22c55e' : f.isPlayer ? '#22c55e' : '#ef4444';
        ctx.fillRect(barX - barW / 2, barY, barW * hpRatio, 5);

        if (f.maxShield > 0 && f.shield > 0) {
          const shRatio = Math.max(0, f.shield / f.maxShield);
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(barX - barW / 2, barY + 6, barW * shRatio, 2.5);
        }

        const isFeatured = f.isPlayer || f.isHuman;
        ctx.font = isFeatured ? 'bold 11px Segoe UI, sans-serif' : '600 10px Segoe UI, sans-serif';
        ctx.fillStyle = f.isPlayer ? '#ffd000' : f.isHuman ? '#fde047' : '#f8fafc';
        const label = f.streak >= 3 ? `🔥 ${f.name}` : f.name;
        ctx.fillText(label, barX, barY - 6);
      }
      ctx.restore();
    }

    /** Fast batched 2D foam particles (avoids 80+ 3D cubes & save/restore per frame). */
    drawParticles3D(ctx, particles, minX, maxX, minY, maxY) {
      if (!particles || !particles.length) return;
      ctx.save();
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) continue;
        const sz = p.size * 1.45;
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - sz * 0.5, p.y - 10 - sz * 0.5, sz, sz);
      }
      ctx.restore();
    }

    drawFloatingTexts(ctx, texts, minX, maxX, minY, maxY) {
      if (!texts || !texts.length) return;
      ctx.save();
      ctx.font = '900 13px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      for (let i = 0; i < texts.length; i++) {
        const t = texts[i];
        if (t.x < minX || t.x > maxX || t.y < minY || t.y > maxY) continue;
        ctx.globalAlpha = Math.max(0, t.life / t.maxLife);
        ctx.fillStyle = '#0f172a';
        ctx.fillText(t.text, t.x + 1, t.y - 23);
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, t.x, t.y - 24);
      }
      ctx.restore();
    }

    drawMinimap(ctx, game) {
      if (game.view.cssW < 860 || document.body.classList.contains('touch')) return;
      const { WORLD_W, WORLD_H } = window.NERF.CONSTANTS;
      const mw = 172;
      const mh = Math.round(mw * (WORLD_H / WORLD_W));
      const mx = 18;
      const my = 18;

      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
      ctx.lineWidth = 2;
      this.roundRect(ctx, mx, my, mw, mh, 10);
      ctx.fill();
      ctx.stroke();

      const sx = mw / WORLD_W;
      const sy = mh / WORLD_H;

      ctx.fillStyle = 'rgba(217, 119, 6, 0.28)';
      for (let i = 0; i < game.forts.length; i++) {
        const ft = game.forts[i];
        ctx.fillRect(mx + ft.x * sx, my + ft.y * sy, ft.w * sx, ft.h * sy);
      }

      if (game.zones && game.zones.length) {
        ctx.font = '900 9px Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let i = 0; i < game.zones.length; i++) {
          const z = game.zones[i];
          const zx = mx + z.x * sx;
          const zy = my + z.y * sy;
          const zr = Math.max(7, z.r * sx);
          const col = z.contested
            ? '#facc15'
            : z.owner === 'blue' ? '#0095ff' : z.owner === 'orange' ? '#ff6b00' : '#94a3b8';
          ctx.fillStyle = z.owner === 'blue'
            ? 'rgba(0, 149, 255, 0.35)'
            : z.owner === 'orange' ? 'rgba(255, 107, 0, 0.35)' : 'rgba(148, 163, 184, 0.28)';
          ctx.beginPath();
          ctx.arc(zx, zy, zr, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.fillText(z.id, zx, zy + 0.5);
        }
      }

      ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
      for (let i = 0; i < game.obstacles.length; i++) {
        const ob = game.obstacles[i];
        ctx.fillRect(mx + ob.x * sx, my + ob.y * sy, ob.w * sx, ob.h * sy);
      }

      ctx.fillStyle = '#ffd000';
      for (let i = 0; i < game.pickups.length; i++) {
        const p = game.pickups[i];
        ctx.fillRect(mx + p.x * sx - 1.5, my + p.y * sy - 1.5, 3, 3);
      }

      for (let i = 0; i < game.fighters.length; i++) {
        const f = game.fighters[i];
        if (!f.alive) continue;
        ctx.fillStyle = f.isPlayer ? '#ffd000' : f.color;
        ctx.beginPath();
        ctx.arc(mx + f.x * sx, my + f.y * sy, f.isPlayer ? 4 : 3, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    drawCrosshair(ctx, game) {
      let mx = game.mouseScreenX;
      let my = game.mouseScreenY;
      const p = game.player;
      if (game.touch && game.touch.active) {
        if (!p || !p.alive) return;
        const s = game.worldToScreen(p.x, p.y);
        const reach = 170 * game.view.zoom;
        mx = s.x + Math.cos(p.angle) * reach;
        my = s.y + Math.sin(p.angle) * reach;
      } else if (game.gamepad && game.gamepad.usingGamepadAim && p && p.alive) {
        const s = game.worldToScreen(p.x, p.y);
        mx = s.x + game.gamepad.aimOffsetX * game.view.zoom;
        my = s.y + game.gamepad.aimOffsetY * game.view.zoom;
      }
      ctx.save();
      ctx.translate(mx, my);
      ctx.strokeStyle = game.player && game.player.isReloading ? '#ffd000' : '#ffffff';
      ctx.lineWidth = 2;

      const r = 10;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(-r - 5, 0);
      ctx.lineTo(-r + 3, 0);
      ctx.moveTo(r - 3, 0);
      ctx.lineTo(r + 5, 0);
      ctx.moveTo(0, -r - 5);
      ctx.lineTo(0, -r + 3);
      ctx.moveTo(0, r - 3);
      ctx.lineTo(0, r + 5);
      ctx.stroke();

      ctx.fillStyle = '#ff6b00';
      ctx.beginPath();
      ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    roundRect(ctx, x, y, w, h, r) {
      const radius = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + radius, y);
      ctx.arcTo(x + w, y, x + w, y + h, radius);
      ctx.arcTo(x + w, y + h, x, y + h, radius);
      ctx.arcTo(x, y + h, x, y, radius);
      ctx.arcTo(x, y, x + w, y, radius);
      ctx.closePath();
    }
  }

  window.NERF.Renderer = Renderer;
})();
