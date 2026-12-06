function smoothstep(t) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

const PRIORITY_KINDS = new Set(['crate_break', 'multiball_launch', 'wizard_mode']);

/**
 * Coordinates smooth, short slow-motion 3D camera cinematics on major table events.
 * Automatically aborts early back to playable view if any active ground ball approaches flippers.
 */
export class CinematicDirector {
  constructor() {
    this.enabled = true;
    this.active = null;
    this.cooldown = 0;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled) {
      this.active = null;
    }
    return this.enabled;
  }

  reset() {
    this.active = null;
    this.cooldown = 0;
  }

  trigger(event) {
    if (!this.enabled || !event) return false;
    const isPriority = PRIORITY_KINDS.has(event.kind);
    if (this.active && !isPriority) return false;
    if (this.cooldown > 0 && !isPriority) return false;

    const specs = {
      ramp_hero: { duration: 1.5, minTimeScale: 0.34, orbitSpan: 0.45, dist: 230, height: 115, fovDelta: -6 },
      crate_break: { duration: 1.75, minTimeScale: 0.24, orbitSpan: 0.55, dist: 200, height: 95, fovDelta: -8 },
      multiball_launch: { duration: 1.85, minTimeScale: 0.25, orbitSpan: 0.6, dist: 240, height: 120, fovDelta: -7 },
      mode_start: { duration: 1.6, minTimeScale: 0.32, orbitSpan: 0.5, dist: 255, height: 130, fovDelta: -5 },
      wizard_mode: { duration: 2.05, minTimeScale: 0.22, orbitSpan: 0.75, dist: 270, height: 140, fovDelta: -9 },
    };

    const spec = specs[event.kind] || specs.mode_start;
    this.active = {
      kind: event.kind,
      ballId: event.ballId || null,
      targetX: event.x ?? 295,
      targetY: event.y ?? 520,
      targetZ: event.z ?? 24,
      title: event.title || '',
      subtext: event.subtext || '',
      elapsed: 0,
      duration: spec.duration,
      minTimeScale: spec.minTimeScale,
      orbitSpan: spec.orbitSpan,
      dist: spec.dist,
      height: spec.height,
      fovDelta: spec.fovDelta,
      sideSign: (event.x ?? 295) > 300 ? -1 : 1,
    };
    this.cooldown = isPriority ? 1.5 : 4.5;
    return true;
  }

  update(realDt, state) {
    const dt = Math.min(realDt, 0.05);
    this.cooldown = Math.max(0, this.cooldown - dt);

    if (!this.enabled || !this.active || !state || state.phase !== 'playing') {
      this.active = null;
      return {
        active: false,
        timeScale: 1.0,
        blend: 0,
        camPos: null,
        lookAt: null,
        fovDelta: 0,
        title: '',
        subtext: '',
        letterbox: 0,
      };
    }

    const c = this.active;

    // Follow moving ball during ramp_hero cinematic
    if (c.ballId) {
      const tracked = state.balls.find((b) => b.id === c.ballId);
      if (tracked) {
        c.targetX = tracked.x;
        c.targetY = tracked.y;
        c.targetZ = tracked.z || 20;
      }
    }

    // Playability safeguard: if any ground ball nears the flippers, exit fast back to normal play!
    const ballNearFlippers = state.balls.some(
      (b) => b.inPlayfield && b.layer === 'ground' && b.y > 760
    );

    if (ballNearFlippers && c.elapsed < c.duration * 0.82) {
      c.elapsed = Math.max(c.elapsed + dt * 4.5, c.duration * 0.82);
    } else {
      c.elapsed += dt;
    }

    if (c.elapsed >= c.duration) {
      this.active = null;
      return {
        active: false,
        timeScale: 1.0,
        blend: 0,
        camPos: null,
        lookAt: null,
        fovDelta: 0,
        title: '',
        subtext: '',
        letterbox: 0,
      };
    }

    const u = c.elapsed / c.duration;
    // Ease in first 22%, hold middle, ease out final 25%
    let blend = 1;
    if (u < 0.22) {
      blend = smoothstep(u / 0.22);
    } else if (u > 0.75) {
      blend = 1 - smoothstep((u - 0.75) / 0.25);
    }

    const timeScale = 1 - blend * (1 - c.minTimeScale);
    const orbitAngle = c.sideSign * (-0.32 + u * c.orbitSpan);

    // Three.js world space: X = tableX - 320, Y = elevation (z), Z = tableY - 560
    const wx = c.targetX - 320;
    const wy = c.targetZ;
    const wz = c.targetY - 560;

    const camX = wx + Math.sin(orbitAngle) * c.dist * 0.85;
    const camY = wy + c.height;
    const camZ = wz + Math.cos(orbitAngle) * c.dist;

    return {
      active: true,
      timeScale,
      blend,
      camPos: { x: camX, y: camY, z: camZ },
      lookAt: { x: wx, y: wy + 8, z: wz - 22 },
      fovDelta: c.fovDelta * blend,
      title: c.title,
      subtext: c.subtext,
      letterbox: blend,
    };
  }
}
