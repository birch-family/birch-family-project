(() => {
  window.NERF = window.NERF || {};

  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.grassCache = {};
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

      // Base grass
      g.fillStyle = c1;
      g.fillRect(0, 0, 256, 256);

      // Subtle mowed lawn stripes
      g.fillStyle = c2;
      g.globalAlpha = 0.42;
      g.fillRect(0, 0, 256, 64);
      g.fillRect(0, 128, 256, 64);
      g.globalAlpha = 1;

      // Deterministic pseudo-random turf patches & grass tufts
      let seed = 1337;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };

      // Organic turf blotches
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

      // Crisp grass blade tufts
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

    render(game) {
      const ctx = this.ctx;
      const view = game.view;
      const w = view.cssW;
      const h = view.cssH;
      const { WORLD_W, WORLD_H } = window.NERF.CONSTANTS;

      // Everything below draws in CSS pixels; the canvas itself is DPR-sized.
      ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
      ctx.fillStyle = '#0b1120';
      ctx.fillRect(0, 0, w, h);

      if (!game.mapConfig) return;

      ctx.save();
      const shakeX = (Math.random() - 0.5) * game.shake * 2;
      const shakeY = (Math.random() - 0.5) * game.shake * 2;
      ctx.scale(view.zoom, view.zoom);
      ctx.translate(
        Math.round(view.w / 2 - game.camX + shakeX),
        Math.round(view.h / 2 - game.camY + shakeY)
      );

      this.drawArenaFloor(ctx, game.mapConfig, game.forts, WORLD_W, WORLD_H);
      if (game.zones && game.zones.length) {
        this.drawZonesFloor(ctx, game.zones, game.time);
      }
      this.drawPickupPads(ctx, game.mapConfig.pickupPads);
      this.drawFloorDarts(ctx, game.floorDarts);

      // Unified Y-sorted 3D world pass
      const queue = [];

      for (let i = 0; i < game.obstacles.length; i++) {
        const ob = game.obstacles[i];
        queue.push({ sortY: ob.y + ob.h, kind: 'obstacle', item: ob });
      }

      for (let i = 0; i < game.pickups.length; i++) {
        const p = game.pickups[i];
        queue.push({ sortY: p.y + 12, kind: 'pickup', item: p });
      }

      for (let i = 0; i < game.darts.length; i++) {
        const d = game.darts[i];
        queue.push({ sortY: d.y + 4, kind: 'dart', item: d });
      }

      for (let i = 0; i < game.bombs.length; i++) {
        const b = game.bombs[i];
        queue.push({ sortY: b.y + 8, kind: 'bomb', item: b });
      }

      for (let i = 0; i < game.fighters.length; i++) {
        const f = game.fighters[i];
        if (!f.alive) continue;
        queue.push({ sortY: f.y + f.radius * 0.35, kind: 'fighter', item: f });
      }

      queue.sort((a, b) => a.sortY - b.sortY);

      for (let i = 0; i < queue.length; i++) {
        const entry = queue[i];
        if (entry.kind === 'obstacle') this.drawObstacle3D(ctx, entry.item);
        else if (entry.kind === 'pickup') this.drawPickup3D(ctx, entry.item, game.time);
        else if (entry.kind === 'dart') this.drawDart3D(ctx, entry.item);
        else if (entry.kind === 'bomb') this.drawBomb3D(ctx, entry.item);
        else if (entry.kind === 'fighter') this.drawFighter3D(ctx, entry.item, game.time);
      }

      this.drawParticles3D(ctx, game.particles);
      this.drawFortRoofs(ctx, game.forts);
      if (game.zones && game.zones.length) {
        this.drawZoneMarkers(ctx, game.zones, game.time);
      }
      this.drawFighterHUDs(ctx, game.fighters);
      this.drawFloatingTexts(ctx, game.floatingTexts);

      // 3D Arena perimeter fence border
      ctx.strokeStyle = '#ff6b00';
      ctx.lineWidth = 8;
      ctx.strokeRect(0, 0, WORLD_W, WORLD_H);

      ctx.restore();

      if (game.state === 'playing' && !game.hidePlayerOverlays) {
        this.drawMinimap(ctx, game);
        this.drawCrosshair(ctx, game);
      }
    }

    drawArenaFloor(ctx, map, forts, worldW, worldH) {
      const grassPat = this.getGrassPattern(ctx, map);
      ctx.fillStyle = grassPat || map.grassTint || '#3d8b37';
      ctx.fillRect(0, 0, worldW, worldH);

      // Arena field boundary chalk lines on the grass
      if (map.zoneRect) {
        const r = map.zoneRect;
        ctx.save();
        ctx.strokeStyle = r.border || '#ffffff';
        ctx.lineWidth = 4;
        ctx.globalAlpha = 0.35;
        ctx.setLineDash([18, 12]);
        this.roundRect(ctx, r.x, r.y, r.w, r.h, 24);
        ctx.stroke();
        ctx.restore();
      }

      // Center turf ring
      ctx.save();
      ctx.translate(worldW / 2, worldH / 2);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.ellipse(0, 0, 125, 100, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Interior floors for enterable forts
      if (forts && forts.length) {
        for (let i = 0; i < forts.length; i++) {
          const ft = forts[i];
          ctx.save();
          ctx.fillStyle = '#7c5836';
          ctx.fillRect(ft.x + 8, ft.y + 8, ft.w - 16, ft.h - 16);
          ctx.strokeStyle = '#5c3f24';
          ctx.lineWidth = 2;
          for (let py = ft.y + 24; py < ft.y + ft.h - 12; py += 20) {
            ctx.beginPath();
            ctx.moveTo(ft.x + 10, py);
            ctx.lineTo(ft.x + ft.w - 10, py);
            ctx.stroke();
          }
          ctx.restore();
        }
      }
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
        // Soft turf tint inside zone circle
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

        // Subtle inner tactical ring
        ctx.strokeStyle = ownerColor;
        ctx.globalAlpha = 0.32;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(z.x, z.y, z.r * 0.68, 0, Math.PI * 2);
        ctx.stroke();

        // Dashed outer boundary ring
        ctx.globalAlpha = z.contested ? 0.92 : 0.7;
        ctx.strokeStyle = z.contested ? '#facc15' : ownerColor;
        ctx.lineWidth = z.contested ? 5 : 3.5;
        ctx.setLineDash([14, 9]);
        ctx.lineDashOffset = -time * (z.capturingTeam || z.contested ? 36 : 10);
        ctx.beginPath();
        ctx.arc(z.x, z.y, z.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Radial capture progress arc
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
        // Hex / rounded emblem above zone center (readable even above fort roofs)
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

    drawPickupPads(ctx, pads) {
      for (let i = 0; i < pads.length; i++) {
        const p = pads[i];
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
        ctx.beginPath();
        ctx.ellipse(0, 0, 24, 18, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.setLineDash([5, 5]);
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }
    }

    drawFloorDarts(ctx, floorDarts) {
      for (let i = 0; i < floorDarts.length; i++) {
        const d = floorDarts[i];
        // Tiny 3D foam cylinder/cube lying in the grass
        this.drawCube3D(ctx, d.x, d.y, 0, 3.5, 10, 4.5, d.angle, d.color, { stroke: 'rgba(15,23,42,0.55)' });
        const tx = d.x + Math.cos(d.angle) * 6;
        const ty = d.y + Math.sin(d.angle) * 6;
        this.drawCube3D(ctx, tx, ty, 0, 4, 4, 5, d.angle, d.tipColor, { stroke: 'rgba(15,23,42,0.55)' });
      }
    }

    drawPickup3D(ctx, p, time) {
      const bobZ = 10 + Math.sin(time * 4 + p.x) * 4;
      const spin = time * 1.4;

      // Ground shadow & glow ring
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
      ctx.beginPath();
      ctx.ellipse(p.x + 2, p.y + 4, 16, 11, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = p.color;
      ctx.globalAlpha = 0.25 + Math.sin(time * 6) * 0.08;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, 24, 17, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Rotating 3D supply crate cube
      this.drawCube3D(ctx, p.x, p.y, bobZ, bobZ + 18, 20, 20, spin, p.color);

      // Floating label above 3D crate
      ctx.save();
      const labelY = p.y - (bobZ + 22) * 0.68 - 6;
      ctx.font = 'bold 10px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0f172a';
      ctx.fillText(p.label, p.x + 1, labelY + 1);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(p.label, p.x, labelY);
      ctx.restore();
    }

    drawObstacle3D(ctx, ob) {
      const cx = ob.x + ob.w / 2;
      const cy = ob.y + ob.h / 2;

      // Ground shadow
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
      this.roundRect(ctx, ob.x + 7, ob.y + 9, ob.w, ob.h, 8);
      ctx.fill();
      ctx.restore();

      if (ob.type === 'fortwall') {
        const col = ob.wallColor || '#c28e54';
        this.drawCube3D(ctx, cx, cy, 0, 42, ob.w, ob.h, 0, col);
      } else if (ob.type === 'box') {
        this.drawCube3D(ctx, cx, cy, 0, 34, ob.w, ob.h, 0, '#c28e54');
        // Packing tape & damage cracks on top face (lifted by 34 * 0.68)
        const lift = 34 * 0.68;
        ctx.save();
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
        ctx.restore();
      } else if (ob.type === 'couch') {
        // 3D Couch base + tall backrest
        this.drawCube3D(ctx, cx, cy, 0, 16, ob.w, ob.h, 0, '#9a3412');
        if (ob.w > ob.h) {
          this.drawCube3D(ctx, cx, ob.y + 12, 16, 30, ob.w - 4, 22, 0, '#7c2d12');
        } else {
          this.drawCube3D(ctx, ob.x + 12, cy, 16, 30, 22, ob.h - 4, 0, '#7c2d12');
        }
      } else if (ob.type === 'table') {
        // 4 3D legs + wooden tabletop
        const lx1 = ob.x + 12;
        const lx2 = ob.x + ob.w - 12;
        const ly1 = ob.y + 12;
        const ly2 = ob.y + ob.h - 12;
        this.drawCube3D(ctx, lx1, ly1, 0, 18, 12, 12, 0, '#5c2d0c');
        this.drawCube3D(ctx, lx2, ly1, 0, 18, 12, 12, 0, '#5c2d0c');
        this.drawCube3D(ctx, lx1, ly2, 0, 18, 12, 12, 0, '#5c2d0c');
        this.drawCube3D(ctx, lx2, ly2, 0, 18, 12, 12, 0, '#5c2d0c');
        this.drawCube3D(ctx, cx, cy, 18, 25, ob.w, ob.h, 0, '#92400e');
      } else if (ob.type === 'bunker') {
        this.drawCube3D(ctx, cx, cy, 0, 24, ob.w, ob.h, 0, '#0284c7');
        this.drawCube3D(ctx, cx, cy, 24, 31, ob.w - 16, ob.h - 16, 0, '#ff6b00');
      } else {
        // Tall Hedgerow or Tower
        const isHedge = ob.label === 'HEDGEROW';
        if (isHedge) {
          this.drawCube3D(ctx, cx, cy, 0, 32, ob.w, ob.h, 0, '#166534');
          this.drawCube3D(ctx, cx, cy, 32, 40, ob.w - 14, ob.h - 14, 0, '#22c55e');
        } else {
          this.drawCube3D(ctx, cx, cy, 0, 44, ob.w, ob.h, 0, '#334155');
        }
      }

      if (ob.label && ob.type !== 'box' && ob.type !== 'fortwall') {
        const lift = ob.type === 'table' ? 25 * 0.68 : ob.type === 'bunker' ? 31 * 0.68 : ob.type === 'couch' ? 16 * 0.68 : 44 * 0.68;
        ctx.save();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.font = 'bold 10px Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ob.label, cx, cy - lift);
        ctx.restore();
      }
    }

    drawFortRoofs(ctx, forts) {
      if (!forts || !forts.length) return;
      for (let i = 0; i < forts.length; i++) {
        const ft = forts[i];
        if (ft.roofAlpha <= 0.03) continue;

        ctx.save();
        ctx.globalAlpha = ft.roofAlpha;
        const cx = ft.x + ft.w / 2;
        const cy = ft.y + ft.h / 2;
        // 3D Fort Canopy / Roof sitting atop the 42u fort walls
        this.drawCube3D(ctx, cx, cy, 42, 50, ft.w + 8, ft.h + 8, 0, ft.roofColor || '#b45309');

        // Roof label on top
        const lift = 50 * 0.68;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.font = '900 13px Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ft.label, cx, cy - lift);

        if (ft.roofAlpha > 0.5) {
          ctx.font = 'bold 10px Segoe UI, sans-serif';
          ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
          ctx.fillText('WALK IN THROUGH DOORS', cx, cy - lift + 16);
        }
        ctx.restore();
      }
    }

    drawBomb3D(ctx, b) {
      const arcZ = 16 + Math.sin(b.progress * Math.PI) * 58;
      // Ground shadow
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
      ctx.beginPath();
      ctx.ellipse(b.x, b.y, 10, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      this.drawCube3D(ctx, b.x, b.y, arcZ, arcZ + 14, 14, 14, b.progress * 8, '#ff6b00');
      this.drawCube3D(ctx, b.x, b.y, arcZ + 14, arcZ + 18, 8, 8, b.progress * 8, '#ffd000');
    }

    drawDart3D(ctx, d) {
      const z0 = 16;
      const z1 = 21;

      // Ground shadow beneath flying 3D dart
      ctx.save();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.lineWidth = d.radius * 1.1;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(d.x - Math.cos(d.angle) * 6, d.y - Math.sin(d.angle) * 6);
      ctx.lineTo(d.x + Math.cos(d.angle) * 6, d.y + Math.sin(d.angle) * 6);
      ctx.stroke();

      // Speed trail at dart Z height
      ctx.strokeStyle = d.color;
      ctx.globalAlpha = 0.32;
      ctx.lineWidth = d.radius * 1.3;
      const lift = ((z0 + z1) * 0.5) * 0.68;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y - lift);
      ctx.lineTo(d.x - d.vx * 0.032, d.y - d.vy * 0.032 - lift);
      ctx.stroke();
      ctx.restore();

      // 3D foam dart body + rubber tip
      const bodyLen = d.length * 0.7;
      const tipLen = d.length * 0.3;
      const bx = d.x - Math.cos(d.angle) * (tipLen * 0.5);
      const by = d.y - Math.sin(d.angle) * (tipLen * 0.5);
      const tx = d.x + Math.cos(d.angle) * (bodyLen * 0.5);
      const ty = d.y + Math.sin(d.angle) * (bodyLen * 0.5);

      this.drawCube3D(ctx, bx, by, z0, z1, bodyLen, d.radius * 1.5, d.angle, d.color, { stroke: 'rgba(15,23,42,0.7)' });
      this.drawCube3D(ctx, tx, ty, z0 - 0.5, z1 + 0.5, tipLen, d.radius * 1.7, d.angle, d.tipColor, { stroke: 'rgba(15,23,42,0.7)' });
    }

    shadeHex(hex, factor) {
      if (!hex || hex[0] !== '#' || hex.length !== 7) return hex;
      const r = Math.min(255, Math.max(0, Math.round(parseInt(hex.slice(1, 3), 16) * factor)));
      const g = Math.min(255, Math.max(0, Math.round(parseInt(hex.slice(3, 5), 16) * factor)));
      const b = Math.min(255, Math.max(0, Math.round(parseInt(hex.slice(5, 7), 16) * factor)));
      return `rgb(${r},${g},${b})`;
    }

    drawCube3D(ctx, cx, cy, z0, z1, w, d, angle, color, opts = {}) {
      const extrude = 0.68;
      const hw = w / 2;
      const hd = d / 2;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);

      const corners = [
        [-hw, -hd],
        [hw, -hd],
        [hw, hd],
        [-hw, hd],
      ];

      const basePts = new Array(4);
      const botPts = new Array(4);
      const topPts = new Array(4);

      for (let i = 0; i < 4; i++) {
        const lx = corners[i][0];
        const ly = corners[i][1];
        const wx = cx + lx * cosA - ly * sinA;
        const wy = cy + lx * sinA + ly * cosA;
        basePts[i] = { x: wx, y: wy };
        botPts[i] = { x: wx, y: wy - z0 * extrude };
        topPts[i] = { x: wx, y: wy - z1 * extrude };
      }

      const strokeCol = opts.stroke || 'rgba(15, 23, 42, 0.88)';
      const lxLight = -0.55;
      const lyLight = -0.83;

      // Visible vertical side faces
      for (let i = 0; i < 4; i++) {
        const next = (i + 1) % 4;
        const dx = basePts[next].x - basePts[i].x;
        const dy = basePts[next].y - basePts[i].y;
        const nx = dy;
        const ny = -dx;
        if (ny <= 0.05) continue;

        const len = Math.hypot(nx, ny) || 1;
        const dot = (nx * lxLight + ny * lyLight) / len;
        const shade = 0.62 + (dot + 1) * 0.14;

        ctx.fillStyle = this.shadeHex(color, shade);
        ctx.beginPath();
        ctx.moveTo(botPts[i].x, botPts[i].y);
        ctx.lineTo(botPts[next].x, botPts[next].y);
        ctx.lineTo(topPts[next].x, topPts[next].y);
        ctx.lineTo(topPts[i].x, topPts[i].y);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }

      // Top face
      ctx.fillStyle = this.shadeHex(color, opts.topShade || 1.08);
      ctx.beginPath();
      ctx.moveTo(topPts[0].x, topPts[0].y);
      ctx.lineTo(topPts[1].x, topPts[1].y);
      ctx.lineTo(topPts[2].x, topPts[2].y);
      ctx.lineTo(topPts[3].x, topPts[3].y);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 1.35;
      ctx.stroke();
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

      ctx.save();

      // Overdrive / Invuln aura on grass
      if (f.overdriveTimer > 0) {
        ctx.strokeStyle = '#ffd000';
        ctx.lineWidth = 3;
        ctx.globalAlpha = 0.6 + Math.sin(time * 12) * 0.3;
        ctx.beginPath();
        ctx.ellipse(f.x, f.y + 3, f.radius + 9, (f.radius + 9) * 0.72, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      } else if (f.invulnTimer > 0) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.55;
        ctx.beginPath();
        ctx.ellipse(f.x, f.y + 3, f.radius + 7, (f.radius + 7) * 0.72, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Ground shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
      ctx.beginPath();
      ctx.ellipse(f.x + 5, f.y + 6, f.radius * 1.02, f.radius * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();

      const teamColor = flash ? '#ffffff' : f.color;
      const darkPants = flash ? '#ffffff' : '#1e293b';
      const skinColor = flash ? '#ffffff' : '#fcd38d';
      const visorFrame = flash ? '#ffffff' : '#0f172a';
      const visorLens = flash ? '#ffffff' : '#38bdf8';

      // 1) Animated Cube Feet
      const stride = Math.sin(f.walkPhase) * 6 * s;
      const feet = [
        { pos: toWorld(stride, -6 * s), z0: 0, z1: 8 * s, w: 9 * s, d: 8 * s, col: darkPants },
        { pos: toWorld(-stride, 6 * s), z0: 0, z1: 8 * s, w: 9 * s, d: 8 * s, col: darkPants },
      ].sort((a, b) => a.pos.y - b.pos.y);

      feet.forEach((ft) => {
        this.drawCube3D(ctx, ft.pos.x, ft.pos.y, ft.z0, ft.z1, ft.w, ft.d, f.angle, ft.col);
      });

      // 2) Mid-body: Cube Torso, Armor Vest, Arms & 3D Blaster
      const midParts = [];
      const torsoPos = toWorld(0, 0);
      midParts.push({ pos: torsoPos, z0: 8 * s, z1: 23 * s, w: 14 * s, d: 21 * s, col: teamColor });

      if (f.shield > 0) {
        const vestPos = toWorld(2.5 * s, 0);
        midParts.push({ pos: vestPos, z0: 11 * s, z1: 21 * s, w: 12 * s, d: 17 * s, col: flash ? '#ffffff' : '#38bdf8' });
      }

      const spec = f.currentWeapon.spec;
      const isMinigun = spec.id === 'minigun';
      const leftArmPos = isMinigun
        ? toWorld(12 * s, -6 * s)
        : toWorld(4 * s - stride * 0.35, -14.5 * s);
      midParts.push({ pos: leftArmPos, z0: 11 * s, z1: 21 * s, w: 9 * s, d: 7 * s, col: teamColor });

      const recoil = (f.recoilOffset || 0) * 0.85;
      const rightArmPos = isMinigun
        ? toWorld(7 * s - recoil * 0.4, 13 * s)
        : toWorld(6 * s - recoil * 0.5, 14 * s);
      midParts.push({ pos: rightArmPos, z0: 11 * s, z1: 21 * s, w: 10 * s, d: 7 * s, col: teamColor });

      if (isMinigun) {
        // Heavy underslung Vulcan Foam Minigun: ammo drum, housing, 4 spinning rotary barrels, muzzle clamp
        midParts.push({
          pos: toWorld(14 * s - recoil, 11 * s),
          z0: 9 * s,
          z1: 16 * s,
          w: 11 * s,
          d: 10 * s,
          col: flash ? '#ffffff' : '#ff6b00',
        });
        midParts.push({
          pos: toWorld(17 * s - recoil, 7 * s),
          z0: 13 * s,
          z1: 22 * s,
          w: 15 * s,
          d: 11 * s,
          col: flash ? '#ffffff' : '#334155',
        });

        const spin = f.barrelSpin || 0;
        for (let b = 0; b < 4; b++) {
          const ang = spin + (b * Math.PI) / 2;
          const offLat = Math.cos(ang) * 3.1 * s;
          const offZ = Math.sin(ang) * 3.1 * s;
          midParts.push({
            pos: toWorld(31 * s - recoil, 7 * s + offLat),
            z0: (16 + offZ) * s,
            z1: (18.8 + offZ) * s,
            w: 18 * s,
            d: 2.8 * s,
            col: flash ? '#ffffff' : (b % 2 === 0 ? '#94a3b8' : '#64748b'),
          });
        }

        midParts.push({
          pos: toWorld(39 * s - recoil, 7 * s),
          z0: 13.5 * s,
          z1: 21.5 * s,
          w: 5 * s,
          d: 10.5 * s,
          col: flash ? '#ffffff' : '#ff6b00',
        });
      } else {
        const bLen = (spec.id === 'mega' ? 28 : spec.id === 'rapid' ? 22 : 20) * s;
        const bThick = (spec.id === 'mega' ? 8 : spec.id === 'scatter' ? 8 : 6) * s;
        midParts.push({
          pos: toWorld(14 * s + bLen * 0.38 - recoil, 11 * s),
          z0: 14 * s,
          z1: 21 * s,
          w: bLen * 0.8,
          d: bThick,
          col: flash ? '#ffffff' : spec.bodyColor,
        });
        midParts.push({
          pos: toWorld(14 * s + bLen * 0.85 - recoil, 11 * s),
          z0: 14.5 * s,
          z1: 20.5 * s,
          w: 6 * s,
          d: bThick * 1.08,
          col: flash ? '#ffffff' : spec.accentColor,
        });

        if (spec.id === 'rapid') {
          midParts.push({
            pos: toWorld(19 * s - recoil, 15.5 * s),
            z0: 12 * s,
            z1: 18 * s,
            w: 7 * s,
            d: 7 * s,
            col: '#ff6b00',
          });
        }
      }

      midParts.sort((a, b) => (a.pos.y - b.pos.y) || (a.z0 - b.z0));
      midParts.forEach((p) => {
        this.drawCube3D(ctx, p.pos.x, p.pos.y, p.z0, p.z1, p.w, p.d, f.angle, p.col);
      });

      // 3) Cube Head + Visor Goggles
      const headPos = toWorld(0, 0);
      const headParts = [
        { pos: headPos, z0: 23 * s, z1: 38 * s, w: 16 * s, d: 16 * s, col: skinColor },
        { pos: toWorld(8.2 * s, 0), z0: 27.5 * s, z1: 33 * s, w: 3 * s, d: 14 * s, col: visorFrame },
        { pos: toWorld(9.2 * s, 0), z0: 28.5 * s, z1: 32 * s, w: 2.2 * s, d: 11 * s, col: visorLens },
      ].sort((a, b) => (a.pos.y - b.pos.y) || (a.z0 - b.z0));

      headParts.forEach((hp) => {
        this.drawCube3D(ctx, hp.pos.x, hp.pos.y, hp.z0, hp.z1, hp.w, hp.d, f.angle, hp.col);
      });

      // 4) Team Cube Cap + Brim
      const capParts = [
        { pos: headPos, z0: 36 * s, z1: 42 * s, w: 17.5 * s, d: 17.5 * s, col: teamColor },
        { pos: toWorld(10.5 * s, 0), z0: 35 * s, z1: 37.5 * s, w: 6.5 * s, d: 15 * s, col: teamColor },
      ].sort((a, b) => (a.pos.y - b.pos.y) || (a.z0 - b.z0));

      capParts.forEach((cp) => {
        this.drawCube3D(ctx, cp.pos.x, cp.pos.y, cp.z0, cp.z1, cp.w, cp.d, f.angle, cp.col);
      });

      if (f.isReloading) {
        const prog = 1 - f.reloadTimer / f.reloadDuration;
        ctx.strokeStyle = '#ffd000';
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(f.x, f.y - 18 * s, f.radius + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog);
        ctx.stroke();
      }

      ctx.restore();
    }

    drawFighterHUDs(ctx, fighters) {
      for (let i = 0; i < fighters.length; i++) {
        const f = fighters[i];
        if (!f.alive) continue;
        const s = f.isBoss ? 1.42 : 1.0;
        const barW = f.isBoss ? 68 : 48;
        const barX = f.x;
        const barY = f.y - 44 * s - 12;

        ctx.save();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
        this.roundRect(ctx, barX - barW / 2 - 2, barY - 2, barW + 4, 11, 4);
        ctx.fill();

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
        ctx.textAlign = 'center';
        ctx.fillStyle = f.isPlayer ? '#ffd000' : f.isHuman ? '#fde047' : '#f8fafc';
        const label = f.streak >= 3 ? `🔥 ${f.name}` : f.name;
        ctx.fillText(label, barX, barY - 6);
        ctx.restore();
      }
    }

    drawParticles3D(ctx, particles) {
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const sz = p.size * 1.4;
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        this.drawCube3D(ctx, p.x, p.y, 10, 10 + sz, sz, sz, p.life * 6, p.color, { stroke: 'rgba(15,23,42,0.5)' });
        ctx.restore();
      }
    }

    drawFloatingTexts(ctx, texts) {
      for (let i = 0; i < texts.length; i++) {
        const t = texts[i];
        ctx.save();
        ctx.globalAlpha = Math.max(0, t.life / t.maxLife);
        ctx.font = '900 13px Segoe UI, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#0f172a';
        ctx.fillText(t.text, t.x + 1, t.y - 24 + 1);
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, t.x, t.y - 24);
        ctx.restore();
      }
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

      // Fort interiors on minimap
      ctx.fillStyle = 'rgba(217, 119, 6, 0.28)';
      for (let i = 0; i < game.forts.length; i++) {
        const ft = game.forts[i];
        ctx.fillRect(mx + ft.x * sx, my + ft.y * sy, ft.w * sx, ft.h * sy);
      }

      // Control zones on minimap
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

      // Obstacles
      ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
      for (let i = 0; i < game.obstacles.length; i++) {
        const ob = game.obstacles[i];
        ctx.fillRect(mx + ob.x * sx, my + ob.y * sy, ob.w * sx, ob.h * sy);
      }

      // Pickups
      ctx.fillStyle = '#ffd000';
      for (let i = 0; i < game.pickups.length; i++) {
        const p = game.pickups[i];
        ctx.fillRect(mx + p.x * sx - 1.5, my + p.y * sy - 1.5, 3, 3);
      }

      // Fighters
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
