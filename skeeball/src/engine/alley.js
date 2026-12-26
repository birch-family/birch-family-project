// The skeeball alley's shape. Pure data (no DOM), shared by the physics, the artwork and the 3D model.
//
// Alley coordinates are millimetres: x to the right, y down the lane (away from the player),
// z up from the lane surface. The target board is a tilted plane with its own coordinates:
// u to the right, v up the slope, h straight out from its face.

export const BALL_R = 32;

export const LANE = { len: 2500, half: 300, rail: 70, front: -40 };

// the hop: a quarter-pipe lip that throws the ball up in an arc, to drop onto the board
export const RAMP = { radius: 290, angle: (70 * Math.PI) / 180, steps: 28 };
export const LIP = {
  y: LANE.len + RAMP.radius * Math.sin(RAMP.angle),
  z: RAMP.radius * (1 - Math.cos(RAMP.angle)),
};

const TILT = (38 * Math.PI) / 180;
export const BOARD = {
  y0: LIP.y + 110, z0: -10, tilt: TILT, cos: Math.cos(TILT), sin: Math.sin(TILT),
  half: 345, top: 905,
};

export const WALL_R = 5; // half-thickness of the ring walls
export const WALL_H = 52;
export const HOOD_H = 100; // the padded backs of the 100 cups, and the guards beside them

/** Scoring cups: the hole is the whole inside of the ring. `hood` is a taller, padded back wall. */
export const CUPS = [
  { id: '30', points: 30, u: 0, v: 400, r: 66 },
  { id: '40', points: 40, u: 0, v: 542, r: 62 },
  { id: '50', points: 50, u: 0, v: 688, r: 62, hood: 76 },
  { id: '100L', points: 100, u: -256, v: 796, r: 55, hood: HOOD_H },
  { id: '100R', points: 100, u: 256, v: 796, r: 55, hood: HOOD_H },
];

/** The last ball's gate: a padded bumper that comes up out of the lane, `half` wide either side of the middle. */
export const GATE = { y: 2000, half: 126, r: 30, h: 128 };

/** The bonus hole, on a panel that rises above the board after eight perfect balls. In the right or left corner. */
export const BONUS = { id: 'bonus', points: 500, u: 215, v: 1070, r: 54, hood: HOOD_H, top: 1160 };

/** The two U-shaped fences: a ball caught between them rolls down to the hole at the bottom. */
export const FENCES = [
  { id: '20', points: 20, r: 154, v: 400, arm: 500 },
  { id: '10', points: 10, r: 244, v: 400, arm: 560 },
];
export const DRAINS = FENCES.map((f, i) => {
  const inner = i === 0 ? CUPS[0].r + WALL_R : FENCES[0].r + WALL_R;
  return { id: f.id, points: f.points, u: 0, v: f.v - (f.r - WALL_R + inner) / 2, r: 37 };
});

/** Every hole a ball can drop into. */
export const HOLES = [
  ...CUPS.map((c) => ({ id: c.id, points: c.points, u: c.u, v: c.v, r: c.r - WALL_R })),
  ...DRAINS,
];

/** Fence outline as [u, v] points, left arm → round the bottom → right arm. */
export function fencePoints(f, steps = 40) {
  const pts = [[-f.r, f.arm]];
  for (let i = 0; i <= steps; i += 1) {
    const a = Math.PI + (Math.PI * i) / steps;
    pts.push([Math.cos(a) * f.r, f.v + Math.sin(a) * f.r]);
  }
  pts.push([f.r, f.arm]);
  return pts;
}

/** Angled guards from the side walls to the 100 rings, so no ball can wedge in behind them. */
export const GUARDS = [-1, 1].map((s) => [[s * 262, 851], [s * 345, 905]]);

/** Lane and hop as a side-on outline: [y, z] points from the player's end up to the lip. */
export function laneProfile() {
  const pts = [[LANE.front, 0], [LANE.len, 0]];
  for (let i = 1; i <= RAMP.steps; i += 1) {
    const a = (RAMP.angle * i) / RAMP.steps;
    pts.push([LANE.len + RAMP.radius * Math.sin(a), RAMP.radius * (1 - Math.cos(a))]);
  }
  return pts;
}

/** Board (u, v, h) → alley (x, y, z). */
export function boardToAlley(u, v, h = 0, out = {}) {
  out.x = u;
  out.y = BOARD.y0 + v * BOARD.cos - h * BOARD.sin;
  out.z = BOARD.z0 + v * BOARD.sin + h * BOARD.cos;
  return out;
}

/** Alley (x, y, z) → board (u, v, h). */
export function alleyToBoard(x, y, z, out = {}) {
  const dy = y - BOARD.y0, dz = z - BOARD.z0;
  out.u = x;
  out.v = dy * BOARD.cos + dz * BOARD.sin;
  out.h = -dy * BOARD.sin + dz * BOARD.cos;
  return out;
}

export const BACKSTOP_Y = BOARD.y0 + BOARD.top * BOARD.cos;
export const BONUS_BACKSTOP_Y = BOARD.y0 + BONUS.top * BOARD.cos;
