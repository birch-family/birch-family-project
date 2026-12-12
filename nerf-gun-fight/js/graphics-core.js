// Pure adaptive graphics quality & resolution scaler for Foam Blitz.
// Keeps 2D canvas pixel budgets sane on 4K/Retina TVs and Fire Tablets so FPS stays locked at 60.

export const QUALITY_LEVELS = ['smooth', 'balanced', 'sharp'];

export const QUALITY_PRESETS = {
  smooth: {
    id: 'smooth',
    label: 'SMOOTH',
    maxPixels: 921600, // ~1280x720
    maxDpr: 1.0,
    strokes: false,
    shadows: false,
  },
  balanced: {
    id: 'balanced',
    label: 'BALANCED',
    maxPixels: 1440000, // ~1600x900
    maxDpr: 1.25,
    strokes: true,
    shadows: true,
  },
  sharp: {
    id: 'sharp',
    label: 'SHARP',
    maxPixels: 2073600, // ~1920x1080
    maxDpr: 1.75,
    strokes: true,
    shadows: true,
  },
};

/**
 * Compute capped canvas backing-store dimensions so HiDPI/4K screens never allocate
 * an 8.3M-pixel 2D canvas that stalls software/integrated GPU rasterization.
 */
export function computeCanvasScale(cssW, cssH, deviceDpr = 1, levelId = 'balanced') {
  const preset = QUALITY_PRESETS[levelId] || QUALITY_PRESETS.balanced;
  const safeW = Math.max(1, cssW);
  const safeH = Math.max(1, cssH);
  let dpr = Math.min(Math.max(0.5, deviceDpr || 1), preset.maxDpr);

  const area = safeW * safeH * dpr * dpr;
  if (area > preset.maxPixels) {
    dpr = Math.max(0.5, Math.sqrt(preset.maxPixels / (safeW * safeH)));
  }

  return {
    dpr,
    width: Math.max(1, Math.round(safeW * dpr)),
    height: Math.max(1, Math.round(safeH * dpr)),
    preset,
  };
}

/**
 * Rolling FPS monitor + Auto graphics quality controller.
 * Steps down promptly when frames drop (<45 fps) and only steps up once higher
 * headroom holds steadily (>=57 fps for 6s).
 */
export class GraphicsController {
  constructor(initialMode = 'auto', initialLevel = 'balanced') {
    this.mode = initialMode; // 'auto' | 'smooth' | 'balanced' | 'sharp'
    this.level = initialMode === 'auto' ? initialLevel : initialMode;
    this.fps = 60;
    this.sampleFrames = 0;
    this.sampleTime = 0;
    this.lowStreak = 0;
    this.highStreak = 0;
  }

  setMode(mode) {
    if (mode !== 'auto' && !QUALITY_PRESETS[mode]) return false;
    this.mode = mode;
    if (mode !== 'auto') this.level = mode;
    this.lowStreak = 0;
    this.highStreak = 0;
    return true;
  }

  cycleMode() {
    const order = ['auto', 'smooth', 'balanced', 'sharp'];
    const next = order[(order.indexOf(this.mode) + 1) % order.length];
    this.setMode(next);
    return next;
  }

  get preset() {
    return QUALITY_PRESETS[this.level] || QUALITY_PRESETS.balanced;
  }

  get badgeText() {
    const fpsStr = `${Math.round(this.fps)} FPS`;
    if (this.mode === 'auto') return `${fpsStr} • AUTO (${this.preset.label})`;
    return `${fpsStr} • ${this.preset.label}`;
  }

  /**
   * Feed frame delta in seconds. Returns `{ changed, fps, level }` when a 1s sample completes.
   */
  recordFrame(dtSec) {
    this.sampleFrames += 1;
    this.sampleTime += dtSec;
    if (this.sampleTime < 1.0) return null;

    const measured = this.sampleFrames / this.sampleTime;
    this.fps = Math.round(measured);
    this.sampleFrames = 0;
    this.sampleTime = 0;

    let changed = false;
    if (this.mode === 'auto') {
      const idx = QUALITY_LEVELS.indexOf(this.level);
      if (measured < 45) {
        this.lowStreak += 1;
        this.highStreak = 0;
        if (this.lowStreak >= 1 && idx > 0) {
          this.level = QUALITY_LEVELS[idx - 1];
          this.lowStreak = 0;
          changed = true;
        }
      } else if (measured >= 57) {
        this.highStreak += 1;
        this.lowStreak = 0;
        if (this.highStreak >= 6 && idx < QUALITY_LEVELS.length - 1) {
          this.level = QUALITY_LEVELS[idx + 1];
          this.highStreak = 0;
          changed = true;
        }
      } else {
        this.lowStreak = 0;
        this.highStreak = 0;
      }
    }

    return { changed, fps: this.fps, level: this.level };
  }
}
