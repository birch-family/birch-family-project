function smoothstep(t) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

const HERO_PRIORITY_KINDS = new Set(['perfect_launch', 'crate_break', 'multiball_launch', 'wizard_mode']);

/**
 * Coordinates:
 * 1. Launch Minigame 3D zoom-in & time-freeze during pullback + red/yellow/green aiming.
 * 2. Tier-1 Short Punchy Micro-Moments (0.60–0.85s, NO letterbox bars, NO caption banner).
 * 3. Tier-2 Hero Showcases (1.45–2.05s, letterbox + title caption) for major milestones.
 */
export class CinematicDirector {
  constructor() {
    this.enabled = true;
    this.active = null;
    this.cooldown = 0;
    this.launchBlend = 0;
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
    this.launchBlend = 0;
  }

  trigger(event) {
    if (!this.enabled || !event) return false;
    const isHero = HERO_PRIORITY_KINDS.has(event.kind);
    if (this.active && !isHero) return false;
    if (this.cooldown > 0 && !isHero) return false;

    const specs = {
      // Tier-1 Short Punchy 3D Micro-Moments (no letterbox, no banner!)
      kickback_save: { duration: 0.72, minTimeScale: 0.36, orbitSpan: 0.25, dist: 230, height: 115, fovDelta: -5, micro: true },
      spinner_rip: { duration: 0.62, minTimeScale: 0.42, orbitSpan: 0.28, dist: 235, height: 120, fovDelta: -5, micro: true },
      upper_deck_drop: { duration: 0.85, minTimeScale: 0.42, orbitSpan: 0.32, dist: 245, height: 145, fovDelta: -5, micro: true },
      toy_smash: { duration: 0.6, minTimeScale: 0.44, orbitSpan: 0.24, dist: 240, height: 120, fovDelta: -4, micro: true },

      // Tier-2 Hero Showcases (letterbox + title banner)
      perfect_launch: { duration: 1.45, minTimeScale: 0.35, orbitSpan: 0.4, dist: 225, height: 112, fovDelta: -7, micro: false },
      ramp_hero: { duration: 1.35, minTimeScale: 0.36, orbitSpan: 0.42, dist: 230, height: 115, fovDelta: -6, micro: false },
      crate_break: { duration: 1.75, minTimeScale: 0.24, orbitSpan: 0.55, dist: 200, height: 95, fovDelta: -8, micro: false },
      multiball_launch: { duration: 1.85, minTimeScale: 0.25, orbitSpan: 0.6, dist: 240, height: 120, fovDelta: -7, micro: false },
      mode_start: { duration: 1.5, minTimeScale: 0.32, orbitSpan: 0.48, dist: 255, height: 130, fovDelta: -5, micro: false },
      wizard_mode: { duration: 2.05, minTimeScale: 0.22, orbitSpan: 0.75, dist: 270, height: 140, fovDelta: -9, micro: false },
    };

    const spec = specs[event.kind] || specs.toy_smash;
    this.active = {
      kind: event.kind,
      micro: spec.micro,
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
    this.cooldown = spec.micro ? 3.2 : isHero ? 1.5 : 4.2;
    return true;
  }

  update(realDt, state) {
    const dt = Math.min(realDt, 0.05);
    this.cooldown = Math.max(0, this.cooldown - dt);

    // 1. Launch Minigame Zoom-In & Time-Freeze (always active during pullback & aiming!)
    const inLaunchZoom =
      state &&
      state.phase === 'playing' &&
      state.launch &&
      (state.launch.phase === 'pullback' || state.launch.phase === 'aiming');

    if (inLaunchZoom) {
      this.active = null;
      this.launchBlend = Math.min(1, this.launchBlend + dt * 2.2);
      const b = smoothstep(this.launchBlend);
      return {
        active: true,
        isLaunchZoom: true,
        micro: true,
        timeScale: 0, // Freeze table time while aiming red-yellow-green bar!
        blend: b,
        camPos: { x: 185, y: 175, z: 735 },
        lookAt: { x: 270, y: 12, z: 475 },
        fovDelta: -6 * b,
        title: '',
        subtext: '',
        letterbox: 0,
        showCaption: false,
      };
    }

    // Smooth pullback from launch camera if no hero celebration immediately took over
    if (this.launchBlend > 0 && !this.active) {
      this.launchBlend = Math.max(0, this.launchBlend - dt * 3.0);
      if (this.launchBlend > 0.01) {
        const b = smoothstep(this.launchBlend);
        return {
          active: true,
          isLaunchZoom: true,
          micro: true,
          timeScale: 1.0,
          blend: b,
          camPos: { x: 185, y: 175, z: 735 },
          lookAt: { x: 270, y: 12, z: 475 },
          fovDelta: -6 * b,
          title: '',
          subtext: '',
          letterbox: 0,
          showCaption: false,
        };
      }
    } else if (this.active) {
      this.launchBlend = 0;
    }

    if (!this.enabled || !this.active || !state || state.phase !== 'playing') {
      this.active = null;
      return {
        active: false,
        isLaunchZoom: false,
        micro: false,
        timeScale: 1.0,
        blend: 0,
        camPos: null,
        lookAt: null,
        fovDelta: 0,
        title: '',
        subtext: '',
        letterbox: 0,
        showCaption: false,
      };
    }

    const c = this.active;

    if (c.ballId) {
      const tracked = state.balls.find((b) => b.id === c.ballId);
      if (tracked) {
        c.targetX = tracked.x;
        c.targetY = tracked.y;
        c.targetZ = tracked.z || 18;
      }
    }

    // Playability safeguard: if any ground ball approaches flippers, exit fast to 1.0x playable view!
    const ballNearFlippers = state.balls.some(
      (b) => b.inPlayfield && b.layer === 'ground' && b.y > 760
    );

    if (ballNearFlippers && c.elapsed < c.duration * 0.82) {
      c.elapsed = Math.max(c.elapsed + dt * 4.8, c.duration * 0.82);
    } else {
      c.elapsed += dt;
    }

    if (c.elapsed >= c.duration) {
      this.active = null;
      return {
        active: false,
        isLaunchZoom: false,
        micro: false,
        timeScale: 1.0,
        blend: 0,
        camPos: null,
        lookAt: null,
        fovDelta: 0,
        title: '',
        subtext: '',
        letterbox: 0,
        showCaption: false,
      };
    }

    const u = c.elapsed / c.duration;
    let blend = 1;
    if (u < 0.22) {
      blend = smoothstep(u / 0.22);
    } else if (u > 0.72) {
      blend = 1 - smoothstep((u - 0.72) / 0.28);
    }

    const timeScale = 1 - blend * (1 - c.minTimeScale);
    const orbitAngle = c.sideSign * (-0.28 + u * c.orbitSpan);

    const wx = c.targetX - 320;
    const wy = c.targetZ;
    const wz = c.targetY - 560;

    const camX = wx + Math.sin(orbitAngle) * c.dist * 0.85;
    const camY = wy + c.height;
    const camZ = wz + Math.cos(orbitAngle) * c.dist;

    return {
      active: true,
      isLaunchZoom: false,
      micro: c.micro,
      timeScale,
      blend,
      camPos: { x: camX, y: camY, z: camZ },
      lookAt: { x: wx, y: wy + 8, z: wz - 20 },
      fovDelta: c.fovDelta * blend,
      title: c.micro ? '' : c.title,
      subtext: c.micro ? '' : c.subtext,
      letterbox: c.micro ? 0 : blend,
      showCaption: !c.micro,
    };
  }
}
