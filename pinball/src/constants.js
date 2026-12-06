export const TABLE_WIDTH = 480;
export const TABLE_HEIGHT = 820;

export const BALL_RADIUS = 11;
export const GRAVITY = 780; // px/s^2 along playfield slope
export const MAX_BALL_SPEED = 1480;
export const AIR_DRAG = 0.9992; // per physics tick (120Hz)

export const FIXED_DT = 1 / 120;
export const SUBSTEPS = 4;

export const PLUNGER_MIN_SPEED = 520;
export const PLUNGER_MAX_SPEED = 1340;

export const FLIPPER_REST_ANGLE_LEFT = 0.47; // ~27 deg down-right
export const FLIPPER_ACTIVE_ANGLE_LEFT = -0.52; // ~-30 deg up-right
export const FLIPPER_REST_ANGLE_RIGHT = Math.PI - 0.47;
export const FLIPPER_ACTIVE_ANGLE_RIGHT = Math.PI + 0.52;
export const FLIPPER_SPEED_UP = 22.0; // rad/s
export const FLIPPER_SPEED_DOWN = 14.0; // rad/s

export const BALL_SAVER_DURATION = 10.0; // seconds after launch
export const NUDGE_IMPULSE_X = 115;
export const NUDGE_IMPULSE_Y = -95;
export const NUDGE_DECAY = 0.65; // per second
export const TILT_WARNING_THRESHOLD = 2.0;
export const TILT_LOCK_THRESHOLD = 3.0;

export const SCORES = {
  BUMPER: 250,
  SLINGSHOT: 150,
  ROLLOVER_NEW: 500,
  ROLLOVER_LIT: 150,
  STAR_COMPLETE: 5000,
  DROP_TARGET: 600,
  DROP_BANK_COMPLETE: 4000,
  RIGHT_TARGET: 500,
  RIGHT_BANK_COMPLETE: 3500,
  SPINNER_TICK: 120,
  SCOOP_HIT: 2000,
  SCOOP_MULTIBALL: 7500,
  RAMP_BASE: 2000,
  RAMP_COMBO: 4000,
  MOVING_TARGET: 1200,
  SKILL_SHOT: 3000,
  EXTRA_BALL_SCORE: 50000,
};

export const HIGH_SCORE_STORAGE_KEY = 'starlight_pinball_highscores_v1';
export const DEFAULT_HIGH_SCORES = [
  { initials: 'JBB', score: 65000 },
  { initials: 'STR', score: 42000 },
  { initials: 'ARC', score: 28000 },
  { initials: 'FAM', score: 15000 },
  { initials: 'PIN', score: 8000 },
];
