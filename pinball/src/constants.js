export const TABLE_WIDTH = 640;
export const TABLE_HEIGHT = 1120;

export const BALL_RADIUS = 11;
export const GRAVITY = 900; // px/s^2 along playfield slope
export const MAX_BALL_SPEED = 1860;
export const AIR_DRAG = 0.9995; // per physics tick (120Hz)

export const FIXED_DT = 1 / 120;
export const SUBSTEPS = 8; // 960Hz collision resolution — zero tunneling or pinch jitter

export const PLUNGER_MIN_SPEED = 680;
export const PLUNGER_MAX_SPEED = 1640;

export const FLIPPER_REST_ANGLE_LEFT = 0.45;
export const FLIPPER_ACTIVE_ANGLE_LEFT = -0.55;
export const FLIPPER_REST_ANGLE_RIGHT = Math.PI - 0.45;
export const FLIPPER_ACTIVE_ANGLE_RIGHT = Math.PI + 0.55;
export const FLIPPER_SPEED_UP = 38.0; // rad/s — authentic ~26ms solenoid snap!
export const FLIPPER_SPEED_DOWN = 20.0; // rad/s — crisp return

export const BALL_SAVER_DURATION = 10.0; // seconds after launch
export const NUDGE_IMPULSE_X = 120;
export const NUDGE_IMPULSE_Y = -100;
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
  BASH_TOY_HIT: 1500,
  BASH_TOY_BREAK: 6000,
  DISC_SPIN: 400,
  KICKBACK_SAVE: 1000,
  WIZARD_MODE: 30000,
  PERFECT_LAUNCH: 5000,
  GREAT_LAUNCH: 2000,
  UPPER_DECK_BUMPER: 1000,
  UPPER_DECK_EXIT: 1500,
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
