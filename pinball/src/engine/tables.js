// Table layouts. Units: mm. x → right, y → up the table. Ball radius 13.5.
// All three tables share the same proven lower playfield (flippers, slings, lanes, kickback)
// and differ in the upper playfield, toys and rules flavour.
//
// Fairness rules baked into every layout:
//  * Every ramp and the vault return wire end in an INLANE, so the ball rolls to a flipper.
//  * The left orbit lane has a one-way gate that diverts descending balls to the inlane.
//  * The right return lane deflector feeds the right inlane, not the outlane.
//  * Left outlane has a kickback (lit at start of every ball).

import { arcPoints, sampleSpline3 } from './geometry.js';

export const BALL_R = 13.5;
export const TABLE_W = 530;
export const TABLE_H = 1060;
const CX = 250; // centre of the main playfield (shooter lane sits right of x=490)

function mirrorX(x) {
  return 2 * CX - x;
}
function mirrorPts(pts) {
  return pts.map(([x, y]) => [mirrorX(x), y]);
}

function rampPocket(cx, cy, dirX, dirY, width = 62, depth = 58) {
  const l = Math.hypot(dirX, dirY);
  const dx = dirX / l, dy = dirY / l;
  const px = dy, py = -dx; // perpendicular (right-hand side)
  const h = width / 2;
  const a = [cx - px * h, cy - py * h];
  const b = [cx + px * h, cy + py * h];
  const a2 = [a[0] + dx * depth, a[1] + dy * depth];
  const b2 = [b[0] + dx * depth, b[1] + dy * depth];
  return {
    walls: [[a, a2], [b, b2]],
    mouth: { a, b },
    sensor: {
      a: [a[0] + dx * 10, a[1] + dy * 10],
      b: [b[0] + dx * 10, b[1] + dy * 10],
      dir: [dx, dy],
    },
    start: [cx + dx * 10, cy + dy * 10],
  };
}

function sharedLower(t) {
  const W = t.walls;
  // ---- Cabinet outline -------------------------------------------------
  const arc = arcPoints(268, 780, 258, 180, 0, 7);
  W.push({ pts: [[10, -40], [10, 780], ...arc.slice(1), [526, 780], [526, -30], [490, -30]], r: 5, e: 0.45, kind: 'outer' });
  // Shooter lane inner wall
  W.push({ pts: [[490, -30], [490, 762]], r: 4, e: 0.45, kind: 'lane' });

  // ---- Inlane / outlane dividers & flipper guides ----------------------
  const leftGuide = [[152, 133], [50, 216], [50, 328]];
  W.push({ pts: leftGuide, r: 4, e: 0.35, kind: 'guide' });
  W.push({ pts: mirrorPts(leftGuide), r: 4, e: 0.35, kind: 'guide' });
  t.posts.push({ x: 50, y: 333, r: 7, e: 0.7, kind: 'rubber' });
  t.posts.push({ x: 450, y: 333, r: 7, e: 0.7, kind: 'rubber' });

  // ---- Slingshots ------------------------------------------------------
  const slTop = [100, 322], slBL = [100, 232], slBR = [152, 192];
  const mk = (top, bl, br, side) => {
    W.push({ pts: [top, bl, br], r: 5, e: 0.5, kind: 'sling' });
    const fx = br[0] - top[0], fy = br[1] - top[1];
    const fl = Math.hypot(fx, fy);
    let nx = -fy / fl, ny = fx / fl;
    // normal must point toward the playfield centre
    if ((CX - top[0]) * nx < 0) { nx = -nx; ny = -ny; }
    t.slings.push({ id: `sling-${side}`, a: top, b: br, r: 6, n: [nx, ny], tri: [top, bl, br] });
    t.posts.push({ x: top[0], y: top[1], r: 7, e: 0.7, kind: 'rubber' });
    t.posts.push({ x: bl[0], y: bl[1], r: 6, e: 0.6, kind: 'rubber' });
    t.posts.push({ x: br[0], y: br[1], r: 7, e: 0.7, kind: 'rubber' });
  };
  mk(slTop, slBL, slBR, 'left');
  mk([mirrorX(slTop[0]), slTop[1]], [mirrorX(slBL[0]), slBL[1]], [mirrorX(slBR[0]), slBR[1]], 'right');

  // ---- Left orbit lane: entry window + one-way gate to the inlane --------
  t.gates.push({ id: 'gate-left-orbit', a: [52, 384], b: [12, 416], solidSide: 'above' });
  W.push({ pts: [[58, 494], [58, 750]], r: 4, e: 0.4, kind: 'guide' });
  t.posts.push({ x: 58, y: 752, r: 6, e: 0.6, kind: 'metal' });

  // ---- Right return lane: deflector to right inlane ----------------------
  W.push({ pts: [[490, 474], [450, 374]], r: 4, e: 0.3, kind: 'guide' });
  W.push({ pts: [[450, 478], [450, 800], [440, 846]], r: 4, e: 0.35, kind: 'guide' });
  t.posts.push({ x: 440, y: 848, r: 6, e: 0.5, kind: 'metal' });
  // Shooter-lane exit gate: lets the plunged ball out, turns orbiting balls into the return lane
  t.gates.push({ id: 'gate-shooter', a: [490, 764], b: [525, 806], solidSide: 'above' });

  // ---- Top lanes -------------------------------------------------------
  for (const x of [185, 235, 285, 335]) {
    W.push({ pts: [[x, 912], [x, 962]], r: 4, e: 0.45, kind: 'fin' });
  }
  t.rollovers.push(
    { id: 'lane-0', x: 210, y: 935, r: 11 },
    { id: 'lane-1', x: 260, y: 935, r: 11 },
    { id: 'lane-2', x: 310, y: 935, r: 11 },
  );

  // ---- Flippers --------------------------------------------------------
  const deg = Math.PI / 180;
  t.flippers.push(
    { id: 'left', side: 'left', x: 165, y: 112, len: 72, rb: 12.5, rt: 7, rest: -28 * deg, up: 32 * deg },
    { id: 'right', side: 'right', x: 335, y: 112, len: 72, rb: 12.5, rt: 7, rest: Math.PI + 28 * deg, up: Math.PI - 32 * deg },
  );

  // ---- Plunger, kickback, spinner, orbit sensors ------------------------
  t.plunger = { x: 508, restY: 36, travel: 46, laneL: 490, laneR: 526 };
  t.kickback = { id: 'kickback', x: 30, y: 150, r: 18, speed: 2350 };
  t.spinners.push({ id: 'spinner-left', a: [12, 660], b: [56, 660] });
  t.lineSensors.push(
    { id: 'orbit-left-up', a: [12, 710], b: [56, 710], dir: [0, 1] },
    { id: 'return-right-down', a: [452, 640], b: [488, 640], dir: [0, -1] },
    { id: 'shooter-exit', a: [492, 700], b: [524, 700], dir: [0, 1] },
    { id: 'outlane-left', a: [12, 260], b: [48, 260], dir: [0, -1] },
    { id: 'outlane-right', a: [452, 260], b: [488, 260], dir: [0, -1] },
    { id: 'inlane-left', a: [52, 262], b: [98, 262], dir: [0, -1] },
    { id: 'inlane-right', a: [402, 262], b: [448, 262], dir: [0, -1] },
  );
  t.drainY = -30;
}

function addRamp(t, id, pocket, ctrl) {
  for (const w of pocket.walls) t.walls.push({ pts: w, r: 4, e: 0.35, kind: 'ramp' });
  const path = sampleSpline3([[...pocket.start, 0], ...ctrl], 3);
  // crest = highest point along the path
  let crestS = 0, best = -1;
  for (let i = 0; i < path.count; i += 1) {
    const z = path.data[i * 6 + 2];
    if (z > best) { best = z; crestS = i * path.spacing; }
  }
  t.ramps.push({ id, sensor: pocket.sensor, mouth: pocket.mouth, path, crestS, ctrl: [[...pocket.start, 0], ...ctrl] });
}

function vaultPocket(t) {
  // U-shaped vault pocket at the centre; hole captures the ball.
  const arc = arcPoints(250, 700, 45, 180, 0, 6);
  t.walls.push({ pts: [[205, 640], ...arc, [295, 640]], r: 4, e: 0.35, kind: 'vault' });
  t.holes.push({ id: 'vault', x: 250, y: 688, r: 17, captureSpeed: 2600 });
}

function base(id) {
  return {
    id,
    W: TABLE_W,
    H: TABLE_H,
    walls: [],
    posts: [],
    bumpers: [],
    slings: [],
    standups: [],
    drops: [],
    gates: [],
    spinners: [],
    rollovers: [],
    lineSensors: [],
    ramps: [],
    rails: [],
    holes: [],
    movers: [],
    flippers: [],
    lamps: [],
  };
}

function leftRampCtrl(variant) {
  if (variant === 'tall') {
    return [
      [128, 640, 16], [108, 720, 44], [96, 810, 72], [88, 885, 90], [62, 915, 92], [34, 870, 86],
      [28, 760, 72], [28, 600, 54], [32, 470, 34], [50, 380, 14], [72, 310, 2], [75, 270, 0],
    ];
  }
  return [
    [128, 640, 16], [108, 712, 40], [96, 790, 64], [88, 858, 76], [60, 890, 78], [32, 846, 72],
    [28, 740, 62], [28, 590, 48], [32, 468, 30], [50, 380, 13], [72, 310, 2], [75, 270, 0],
  ];
}

function rightRampCtrl(variant) {
  if (variant === 'helix') {
    return [
      [372, 640, 16], [394, 720, 44], [410, 800, 70], [404, 880, 88], [360, 900, 96], [330, 860, 100],
      [356, 820, 102], [420, 860, 98], [462, 840, 88], [472, 720, 70], [470, 580, 52], [466, 460, 32],
      [450, 380, 13], [428, 310, 2], [425, 270, 0],
    ];
  }
  return [
    [372, 640, 16], [392, 712, 40], [404, 790, 64], [414, 858, 76], [442, 890, 78], [468, 846, 72],
    [472, 740, 62], [472, 590, 48], [468, 468, 30], [450, 380, 13], [428, 310, 2], [425, 270, 0],
  ];
}

function standardLamps(t) {
  const L = t.lamps;
  // Shot arrows (rotation in radians, 0 = pointing up the table)
  L.push(
    { id: 'arrow-orbit', shape: 'arrow', x: 84, y: 470, size: 26, rot: 0.55 },
    { id: 'arrow-leftramp', shape: 'arrow', x: 150, y: 522, size: 30, rot: 0.34 },
    { id: 'arrow-vault', shape: 'arrow', x: 250, y: 585, size: 32, rot: 0 },
    { id: 'arrow-rightramp', shape: 'arrow', x: 350, y: 522, size: 30, rot: -0.34 },
    { id: 'arrow-targets', shape: 'arrow', x: 412, y: 520, size: 24, rot: -0.9 },
    { id: 'lock-1', shape: 'circle', x: 228, y: 548, size: 10 },
    { id: 'lock-2', shape: 'circle', x: 272, y: 548, size: 10 },
    { id: 'mission-0', shape: 'diamond', x: 214, y: 458, size: 13 },
    { id: 'mission-1', shape: 'diamond', x: 250, y: 472, size: 13 },
    { id: 'mission-2', shape: 'diamond', x: 286, y: 458, size: 13 },
    { id: 'wizard', shape: 'star', x: 250, y: 420, size: 20 },
    { id: 'bonus-2', shape: 'pill', x: 196, y: 372, size: 12 },
    { id: 'bonus-3', shape: 'pill', x: 232, y: 362, size: 12 },
    { id: 'bonus-4', shape: 'pill', x: 268, y: 362, size: 12 },
    { id: 'bonus-5', shape: 'pill', x: 304, y: 372, size: 12 },
    { id: 'extra-ball', shape: 'circle', x: 250, y: 315, size: 13 },
    { id: 'shoot-again', shape: 'shield', x: 250, y: 46, size: 16 },
    { id: 'kickback', shape: 'triangle', x: 30, y: 196, size: 11 },
    { id: 'lane-0', shape: 'circle', x: 210, y: 900, size: 8 },
    { id: 'lane-1', shape: 'circle', x: 260, y: 900, size: 8 },
    { id: 'lane-2', shape: 'circle', x: 310, y: 900, size: 8 },
    { id: 'inlane-left', shape: 'triangle', x: 75, y: 300, size: 9, rot: Math.PI },
    { id: 'inlane-right', shape: 'triangle', x: 425, y: 300, size: 9, rot: Math.PI },
  );
}

function rightStandups(t) {
  t.standups.push(
    { id: 'target-0', a: [444, 520], b: [444, 552], n: [-1, 0] },
    { id: 'target-1', a: [444, 572], b: [444, 604], n: [-1, 0] },
    { id: 'target-2', a: [444, 624], b: [444, 656], n: [-1, 0] },
  );
}

function dropBank(t) {
  t.drops.push(
    { id: 'drop-0', a: [212, 630], b: [234, 630], n: [0, -1] },
    { id: 'drop-1', a: [239, 630], b: [261, 630], n: [0, -1] },
    { id: 'drop-2', a: [266, 630], b: [288, 630], n: [0, -1] },
  );
}

export function buildCyber() {
  const t = base('cyber');
  sharedLower(t);
  const lp = rampPocket(150, 568, -0.36, 1);
  const rp = rampPocket(350, 568, 0.36, 1);
  addRamp(t, 'ramp-left', lp, leftRampCtrl('std'));
  addRamp(t, 'ramp-right', rp, rightRampCtrl('std'));
  vaultPocket(t);
  dropBank(t);
  rightStandups(t);
  t.bumpers.push(
    { id: 'bumper-0', x: 300, y: 846, r: 21, kick: 1250 },
    { id: 'bumper-1', x: 372, y: 866, r: 21, kick: 1250 },
    { id: 'bumper-2', x: 346, y: 784, r: 21, kick: 1250 },
  );
  t.posts.push({ x: 130, y: 830, r: 9, e: 0.8, kind: 'rubber' });
  standardLamps(t);
  vaultReturn(t);
  return t;
}

export function buildPirate() {
  const t = base('pirate');
  sharedLower(t);
  const lp = rampPocket(150, 568, -0.36, 1);
  const rp = rampPocket(350, 568, 0.36, 1);
  addRamp(t, 'ramp-left', lp, leftRampCtrl('tall'));
  addRamp(t, 'ramp-right', rp, rightRampCtrl('std'));
  vaultPocket(t);
  // Ghost galleon: a moving target patrolling the vault mouth. Hit it 3x to open the vault.
  t.movers.push({ id: 'galleon', y: 624, x0: 250, amp: 34, speed: 1.3, half: 22, r: 6 });
  t.walls.push({ pts: [[205, 640], [205, 628]], r: 4, e: 0.4, kind: 'vault' });
  t.walls.push({ pts: [[295, 640], [295, 628]], r: 4, e: 0.4, kind: 'vault' });
  rightStandups(t);
  t.bumpers.push(
    { id: 'bumper-0', x: 132, y: 808, r: 21, kick: 1250 },
    { id: 'bumper-1', x: 196, y: 846, r: 21, kick: 1250 },
    { id: 'bumper-2', x: 150, y: 740, r: 21, kick: 1250 },
  );
  t.posts.push({ x: 380, y: 830, r: 9, e: 0.8, kind: 'rubber' });
  standardLamps(t);
  vaultReturn(t);
  return t;
}

export function buildLodge() {
  const t = base('lodge');
  sharedLower(t);
  const lp = rampPocket(150, 568, -0.36, 1);
  const rp = rampPocket(350, 568, 0.36, 1);
  addRamp(t, 'ramp-left', lp, leftRampCtrl('std'));
  addRamp(t, 'ramp-right', rp, rightRampCtrl('helix'));
  vaultPocket(t);
  dropBank(t);
  rightStandups(t);
  t.bumpers.push(
    { id: 'bumper-0', x: 190, y: 800, r: 21, kick: 1250 },
    { id: 'bumper-1', x: 262, y: 832, r: 21, kick: 1250 },
    { id: 'bumper-2', x: 334, y: 800, r: 21, kick: 1250 },
  );
  standardLamps(t);
  vaultReturn(t);
  return t;
}

function vaultReturn(t) {
  // Vertical up-kicker lifts the captured ball onto a wire that joins the left ramp's
  // descent and delivers it to the left inlane. Fully controlled: the ball can't drain from it.
  const left = t.ramps.find((r) => r.id === 'ramp-left');
  const joinIdx = left.ctrl.findIndex((p) => p[0] < 40 && p[2] >= 60);
  const tail = left.ctrl.slice(joinIdx);
  const ctrl = [[250, 688, 0], [250, 690, 30], [246, 712, 66], [210, 770, 80], [150, 820, 82], [90, 860, 80], ...tail];
  t.rails.push({ id: 'vault-return', path: sampleSpline3(ctrl, 3), ctrl, minSpeed: 320 });
}

export const TABLE_BUILDERS = { cyber: buildCyber, pirate: buildPirate, lodge: buildLodge };

export function buildTable(id) {
  const fn = TABLE_BUILDERS[id] || buildCyber;
  return fn();
}

// ---------------------------------------------------------------------------------------------
// LEVEL UP wing tables (Cyber Grid). Two mini playfields that unfold beside the main table for
// the bonus window. Each wing is its own physics world in local coordinates (x 0..WING_W); the
// renderer and events place it at `WING_OFFSETS[i]` along x. Wing drains are re-dropped by the
// rules, so nothing on a wing can ever cost the player a ball.
export const WING_W = 380;
export const WING_H = 780;
export const WING_OFFSETS = [-400, 556];
export const WING_DROP = { x: 190, y: 700 };

export function buildWing(side) {
  const t = base(`wing-${side}`);
  t.W = WING_W;
  t.H = WING_H;
  t.wing = side;
  const C = WING_W / 2;
  const mx = (x) => WING_W - x;
  const W = t.walls;
  const arc = arcPoints(C, 560, 182, 180, 0, 8);
  W.push({ pts: [[8, -40], [8, 560], ...arc.slice(1, -1), [372, 560], [372, -40]], r: 5, e: 0.45, kind: 'outer' });
  // flipper guides run straight into the side walls (no outlanes on a bonus wing)
  const g = [[101, 133], [10, 214]];
  W.push({ pts: g, r: 4, e: 0.35, kind: 'guide' });
  W.push({ pts: g.map(([x, y]) => [mx(x), y]), r: 4, e: 0.35, kind: 'guide' });

  const sling = (top, bl, br, id, sgn) => {
    W.push({ pts: [top, bl, br], r: 5, e: 0.5, kind: 'sling' });
    const fx = br[0] - top[0], fy = br[1] - top[1];
    const fl = Math.hypot(fx, fy);
    let nx = -fy / fl, ny = fx / fl;
    if (nx * sgn < 0) { nx = -nx; ny = -ny; }
    t.slings.push({ id, a: top, b: br, r: 6, n: [nx, ny], tri: [top, bl, br] });
    t.posts.push({ x: top[0], y: top[1], r: 7, e: 0.7, kind: 'rubber' });
    t.posts.push({ x: bl[0], y: bl[1], r: 6, e: 0.6, kind: 'rubber' });
    t.posts.push({ x: br[0], y: br[1], r: 7, e: 0.7, kind: 'rubber' });
  };
  sling([54, 300], [54, 238], [96, 204], 'sling-left', 1);
  sling([mx(54), 300], [mx(54), 238], [mx(96), 204], 'sling-right', -1);

  const deg = Math.PI / 180;
  t.flippers.push(
    { id: 'left', side: 'left', x: 114, y: 112, len: 62, rb: 11.5, rt: 6.5, rest: -28 * deg, up: 32 * deg },
    { id: 'right', side: 'right', x: mx(114), y: 112, len: 62, rb: 11.5, rt: 6.5, rest: Math.PI + 28 * deg, up: Math.PI - 32 * deg },
  );
  t.bumpers.push(
    { id: 'bumper-0', x: 118, y: 520, r: 20, kick: 1250 },
    { id: 'bumper-1', x: mx(118), y: 520, r: 20, kick: 1250 },
    { id: 'bumper-2', x: C, y: 600, r: 20, kick: 1250 },
  );
  t.drops.push(
    { id: 'drop-0', a: [154, 380], b: [176, 380], n: [0, -1] },
    { id: 'drop-1', a: [179, 380], b: [201, 380], n: [0, -1] },
    { id: 'drop-2', a: [204, 380], b: [226, 380], n: [0, -1] },
  );
  // stand-up "stars" flush against each side wall
  t.standups.push(
    { id: 'star-0', a: [19, 404], b: [19, 446], n: [1, 0] },
    { id: 'star-1', a: [mx(19), 404], b: [mx(19), 446], n: [-1, 0] },
  );
  // no plunger on a wing: park it far away so the lane tests never match
  t.plunger = { x: -9999, restY: -9999, travel: 0, laneL: 1e6, laneR: 1e6 + 1 };
  t.kickback = null;
  t.drainY = -30;
  return t;
}

// Shared mini-board lower section: flipper pair centred on cx at height y0, guides into the side
// walls (no outlanes), and a pair of slingshots. Used by the LEVEL UP boards.
function miniLower(t, cx, y0, W) {
  const deg = Math.PI / 180;
  const mx = (x) => 2 * cx - x;
  const lx = cx - 76; // left flipper pivot
  const g = [[lx - 13, y0 + 133], [10, y0 + 133 + (lx - 23) * 0.87]];
  t.walls.push({ pts: g, r: 4, e: 0.35, kind: 'guide' });
  t.walls.push({ pts: g.map(([x, y]) => [mx(x), y]).map(([x, y], i) => (i === 1 ? [W - 10, y] : [x, y])), r: 4, e: 0.35, kind: 'guide' });
  const sling = (top, bl, br, id, sgn) => {
    t.walls.push({ pts: [top, bl, br], r: 5, e: 0.5, kind: 'sling' });
    const fx = br[0] - top[0], fy = br[1] - top[1];
    const fl = Math.hypot(fx, fy);
    let nx = -fy / fl, ny = fx / fl;
    if (nx * sgn < 0) { nx = -nx; ny = -ny; }
    t.slings.push({ id, a: top, b: br, r: 6, n: [nx, ny], tri: [top, bl, br] });
    t.posts.push({ x: top[0], y: top[1], r: 7, e: 0.7, kind: 'rubber' });
    t.posts.push({ x: bl[0], y: bl[1], r: 6, e: 0.6, kind: 'rubber' });
    t.posts.push({ x: br[0], y: br[1], r: 7, e: 0.7, kind: 'rubber' });
  };
  const sx = lx - 60;
  sling([sx, y0 + 300], [sx, y0 + 238], [sx + 42, y0 + 204], `sling-left-${y0}`, 1);
  sling([mx(sx), y0 + 300], [mx(sx), y0 + 238], [mx(sx + 42), y0 + 204], `sling-right-${y0}`, -1);
  t.flippers.push(
    { id: `left-${y0}`, side: 'left', x: lx, y: y0 + 112, len: 62, rb: 11.5, rt: 6.5, rest: -28 * deg, up: 32 * deg },
    { id: `right-${y0}`, side: 'right', x: mx(lx), y: y0 + 112, len: 62, rb: 11.5, rt: 6.5, rest: Math.PI + 28 * deg, up: Math.PI - 32 * deg },
  );
}

function noPlunger(t) {
  t.plunger = { x: -9999, restY: -9999, travel: 0, laneL: 1e6, laneR: 1e6 + 1 };
  t.kickback = null;
  t.drainY = -30;
}

// ---- Pirate's Cove LEVEL UP: BROADSIDE --------------------------------------------------------
// An enemy ship's deck rises out of the sea beyond the top of the table. Ramps fire your ball
// across onto it; its drain drops balls back onto the main table's top lanes.
export const DECK_W = 410;
export const DECK_H = 600;
export const DECK_OFFSET = { x: 60, y: 1110 };
export const DECK_LAND = { x: 205, y: 190 };

export function buildDeck() {
  const t = base('deck');
  t.W = DECK_W;
  t.H = DECK_H;
  const C = DECK_W / 2;
  const arc = arcPoints(C, 380, 197, 180, 0, 8);
  t.walls.push({ pts: [[8, -40], [8, 380], ...arc.slice(1, -1), [402, 380], [402, -40]], r: 5, e: 0.45, kind: 'outer' });
  miniLower(t, C, 0, DECK_W);
  // the enemy galleon patrols the deck: 5 hits sinks her
  t.movers.push({ id: 'enemy', y: 420, x0: C, amp: 112, speed: 0.95, half: 30, r: 6 });
  t.bumpers.push(
    { id: 'keg-0', x: 96, y: 500, r: 19, kick: 1200 },
    { id: 'keg-1', x: DECK_W - 96, y: 500, r: 19, kick: 1200 },
  );
  t.standups.push(
    { id: 'port-0', a: [19, 318], b: [19, 362], n: [1, 0] },
    { id: 'port-1', a: [DECK_W - 19, 318], b: [DECK_W - 19, 362], n: [-1, 0] },
  );
  noPlunger(t);
  return t;
}

// ---- Evergreen Lodge LEVEL UP: SUMMIT RUSH ----------------------------------------------------
// Three stacked tiers. Each tier's chairlift scoop lifts the ball to the next; a one-way gate in
// each ledge lets balls fall back down a tier but never climb through it. The top tier has the
// summit hole. Built from per-tier parts so the renderer can raise the mountain tier by tier.
export const SUMMIT_W = 470;
export const SUMMIT_TIER = 490;
export const SUMMIT_OFFSET = { x: 33, y: 0 };
export const SUMMIT_DROP = (tier) => ({ x: SUMMIT_W / 2, y: tier * SUMMIT_TIER + 440 });

function summitTier(k) {
  const t = base(`summit-${k}`);
  const W = SUMMIT_W, C = W / 2, y0 = k * SUMMIT_TIER;
  t.W = W;
  t.yBase = y0;
  t.H = SUMMIT_TIER;
  const top = k === 2;
  // side walls for this tier (the top tier closes with an arc)
  if (top) {
    const arc = arcPoints(C, y0 + 330, 227, 180, 0, 8);
    t.walls.push({ pts: [[8, y0 - 20], [8, y0 + 330], ...arc.slice(1, -1), [W - 8, y0 + 330], [W - 8, y0 - 20]], r: 5, e: 0.45, kind: 'outer' });
  } else {
    t.walls.push({ pts: [[8, y0 - (k ? 20 : 40)], [8, y0 + SUMMIT_TIER - 20]], r: 5, e: 0.45, kind: 'outer' });
    t.walls.push({ pts: [[W - 8, y0 - (k ? 20 : 40)], [W - 8, y0 + SUMMIT_TIER - 20]], r: 5, e: 0.45, kind: 'outer' });
    // V-shaped ledge (this tier's ceiling, the next tier's floor) with a one-way gate in the middle
    const Y = y0 + SUMMIT_TIER - 20;
    t.walls.push({ pts: [[8, Y + 60], [C - 30, Y]], r: 4, e: 0.35, kind: 'ledge' });
    t.walls.push({ pts: [[C + 30, Y], [W - 8, Y + 60]], r: 4, e: 0.35, kind: 'ledge' });
    t.gates.push({ id: `ledge-${k}`, a: [C - 30, Y], b: [C + 30, Y], solidSide: 'below' });
  }
  miniLower(t, C, y0, W);
  const side = k === 1 ? -1 : 1; // lifts alternate sides so the climb zig-zags
  if (top) {
    t.bumpers.push({ id: `bumper-${k}-0`, x: 120, y: y0 + 340, r: 20, kick: 1250 }, { id: `bumper-${k}-1`, x: W - 120, y: y0 + 340, r: 20, kick: 1250 });
    t.holes.push({ id: 'summit', x: C, y: y0 + 420, r: 18, captureSpeed: 2200 });
  } else {
    t.bumpers.push(
      { id: `bumper-${k}-0`, x: C - side * 115, y: y0 + 345, r: 20, kick: 1250 },
      { id: `bumper-${k}-1`, x: C + side * 10, y: y0 + 372, r: 20, kick: 1250 },
    );
    t.holes.push({ id: `lift-${k}`, x: C + side * 138, y: y0 + 392, r: 18, captureSpeed: 2000 });
  }
  t.standups.push(
    { id: `flag-${k}-0`, a: [19, y0 + 312], b: [19, y0 + 352], n: [1, 0] },
    { id: `flag-${k}-1`, a: [W - 19, y0 + 312], b: [W - 19, y0 + 352], n: [-1, 0] },
  );
  return t;
}

export function buildSummit() {
  const parts = [0, 1, 2].map(summitTier);
  const t = base('summit');
  t.W = SUMMIT_W;
  t.H = SUMMIT_TIER * 2 + 580;
  for (const p of parts) {
    for (const key of ['walls', 'posts', 'bumpers', 'slings', 'standups', 'drops', 'gates', 'holes', 'movers', 'flippers']) t[key].push(...p[key]);
  }
  t.parts = parts;
  noPlunger(t);
  return t;
}
