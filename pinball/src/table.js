import {
  FLIPPER_ACTIVE_ANGLE_LEFT,
  FLIPPER_ACTIVE_ANGLE_RIGHT,
  FLIPPER_REST_ANGLE_LEFT,
  FLIPPER_REST_ANGLE_RIGHT,
} from './constants.js';
import { getMachineById } from './machines.js';

/**
 * Generates points along an elliptical dome arc from startAngle to endAngle.
 */
function buildArcSegments(cx, cy, rx, ry, startAngle, endAngle, steps, thickness = 4) {
  const segments = [];
  let prevX = cx + rx * Math.cos(startAngle);
  let prevY = cy + ry * Math.sin(startAngle);
  for (let i = 1; i <= steps; i += 1) {
    const t = startAngle + ((endAngle - startAngle) * i) / steps;
    const x = cx + rx * Math.cos(t);
    const y = cy + ry * Math.sin(t);
    segments.push({ x1: prevX, y1: prevY, x2: x, y2: y, r: thickness, restitution: 0.55 });
    prevX = x;
    prevY = y;
  }
  return segments;
}

/**
 * Evaluates a Catmull-Rom 3D spline at parameter u in [0, 1] across control points.
 */
function evalCatmullRom3D(pts, u) {
  const n = pts.length;
  if (n === 0) return { x: 0, y: 0, z: 0 };
  if (n === 1 || u <= 0) return { x: pts[0].x, y: pts[0].y, z: pts[0].z || 0 };
  if (u >= 1) {
    const last = pts[n - 1];
    return { x: last.x, y: last.y, z: last.z || 0 };
  }

  const scaled = u * (n - 1);
  const idx = Math.min(n - 2, Math.floor(scaled));
  const t = scaled - idx;
  const t2 = t * t;
  const t3 = t2 * t;

  const p0 = pts[Math.max(0, idx - 1)];
  const p1 = pts[idx];
  const p2 = pts[idx + 1];
  const p3 = pts[Math.min(n - 1, idx + 2)];

  const interp = (a, b, c, d) =>
    0.5 *
    (2 * b +
      (-a + c) * t +
      (2 * a - 5 * b + 4 * c - d) * t2 +
      (-a + 3 * b - 3 * c + d) * t3);

  return {
    x: interp(p0.x, p1.x, p2.x, p3.x),
    y: interp(p0.y, p1.y, p2.y, p3.y),
    z: Math.max(0, interp(p0.z || 0, p1.z || 0, p2.z || 0, p3.z || 0)),
  };
}

function buildRampMetrics(rampDef) {
  // Pre-sample smooth Catmull-Rom spline into 64 dense arc-length samples so physics
  // follows the EXACT same smooth curve as the 3D Three.js TubeGeometry wireforms!
  const sampleCount = 64;
  const samples = [];
  for (let i = 0; i <= sampleCount; i += 1) {
    samples.push(evalCatmullRom3D(rampDef.path, i / sampleCount));
  }

  const segLengths = [];
  let totalLength = 0;
  for (let i = 0; i < samples.length - 1; i += 1) {
    const dz = samples[i + 1].z - samples[i].z;
    const len = Math.hypot(samples[i + 1].x - samples[i].x, samples[i + 1].y - samples[i].y, dz);
    segLengths.push(len);
    totalLength += len;
  }
  return { ...rampDef, samples, segLengths, totalLength };
}

/**
 * Builds the widebody 640x1120 static and interactive geometry for a pinball machine.
 * Playfield width is x = 8..582 (center cx = 295); plunger lane is x = 582..628.
 */
export function createTableDefinition(machineId = 'cybergrid') {
  const machine = getMachineById(machineId);

  const walls = [
    // Outer top dome arch (628,250 -> 318,30 -> 8,250)
    ...buildArcSegments(318, 250, 310, 220, 0, -Math.PI, 36, 5),

    // Right outer plunger wall & floor
    { x1: 628, y1: 250, x2: 628, y2: 1082, r: 5, restitution: 0.45 },
    { x1: 582, y1: 1082, x2: 628, y2: 1082, r: 5, restitution: 0.3 },

    // Plunger inner divider wall (top opening y = 134..240)
    { x1: 582, y1: 240, x2: 582, y2: 1082, r: 4, restitution: 0.5 },

    // Left outer wall
    { x1: 8, y1: 250, x2: 8, y2: 915, r: 5, restitution: 0.5 },

    // Bottom left & right apron funnels into drain
    { x1: 8, y1: 915, x2: 185, y2: 1055, r: 5, restitution: 0.4 },
    { x1: 185, y1: 1055, x2: 235, y2: 1112, r: 5, restitution: 0.35 },
    { x1: 582, y1: 915, x2: 405, y2: 1055, r: 5, restitution: 0.4 },
    { x1: 405, y1: 1055, x2: 355, y2: 1112, r: 5, restitution: 0.35 },

    // Left Outlane / Inlane divider & TANGENT funnel rail flush with Left Flipper top edge!
    // Left flipper pivot (196, 985, r=12) top-left tangent point is ~(201, 974).
    // Ending rail at (192, 978, r=4) puts its top surface flush at y=974 — zero seam step!
    { x1: 56, y1: 775, x2: 56, y2: 904, r: 4, restitution: 0.48 },
    { x1: 56, y1: 904, x2: 192, y2: 978, r: 4, restitution: 0.35 },

    // Right Outlane / Inlane divider & TANGENT funnel rail flush with Right Flipper top edge!
    { x1: 534, y1: 775, x2: 534, y2: 904, r: 4, restitution: 0.48 },
    { x1: 534, y1: 904, x2: 398, y2: 978, r: 4, restitution: 0.35 },

    // Left Slingshot passive sides (angled cleanly with no pinch pocket)
    { x1: 106, y1: 755, x2: 106, y2: 876, r: 4, restitution: 0.55 },
    { x1: 106, y1: 876, x2: 176, y2: 913, r: 4, restitution: 0.55 },

    // Right Slingshot passive sides
    { x1: 484, y1: 755, x2: 484, y2: 876, r: 4, restitution: 0.55 },
    { x1: 484, y1: 876, x2: 414, y2: 913, r: 4, restitution: 0.55 },

    // Top 4 Rollover Lane Fins (centered around cx = 295)
    { x1: 199, y1: 120, x2: 199, y2: 170, r: 4, restitution: 0.5 },
    { x1: 247, y1: 116, x2: 247, y2: 170, r: 4, restitution: 0.5 },
    { x1: 295, y1: 114, x2: 295, y2: 170, r: 4, restitution: 0.5 },
    { x1: 343, y1: 116, x2: 343, y2: 170, r: 4, restitution: 0.5 },
    { x1: 391, y1: 120, x2: 391, y2: 170, r: 4, restitution: 0.5 },
  ];

  if (machine.useLeftDropBank) {
    walls.push(
      { x1: 8, y1: 430, x2: 44, y2: 575, r: 4, restitution: 0.55 },
      { x1: 44, y1: 575, x2: 8, y2: 618, r: 4, restitution: 0.5 }
    );
  }

  if (machine.useRightTargetBank) {
    walls.push(
      { x1: 582, y1: 430, x2: 546, y2: 575, r: 4, restitution: 0.55 },
      { x1: 546, y1: 575, x2: 582, y2: 618, r: 4, restitution: 0.5 }
    );
  }

  // Closed triangular housing behind upper flipper: eliminates acute underside ball trap!
  if (machine.upperFlipper) {
    if (machine.upperFlipper.feedRail) {
      const fr = machine.upperFlipper.feedRail;
      walls.push({ x1: fr.x1, y1: fr.y1, x2: fr.x2, y2: fr.y2, r: 4, restitution: 0.38 });
    }
    if (machine.upperFlipper.guardRail) {
      const gr = machine.upperFlipper.guardRail;
      walls.push({ x1: gr.x1, y1: gr.y1, x2: gr.x2, y2: gr.y2, r: 4, restitution: 0.52 });
    }
  }

  const oneWayGates = [
    { x1: 582, y1: 134, x2: 582, y2: 240, r: 3, blockSide: 'left' },
  ];

  const posts = [
    { x: 56, y: 775, r: 7, restitution: 0.75, color: machine.theme.accent },
    { x: 534, y: 775, r: 7, restitution: 0.75, color: machine.theme.accent },
    { x: 106, y: 285, r: 9, restitution: 0.85, color: machine.theme.gold },
    { x: 484, y: 285, r: 9, restitution: 0.85, color: machine.theme.gold },
    { x: 106, y: 755, r: 7, restitution: 0.7, color: '#fb7185' },
    { x: 176, y: 913, r: 7, restitution: 0.7, color: '#fb7185' },
    { x: 484, y: 755, r: 7, restitution: 0.7, color: '#fb7185' },
    { x: 414, y: 913, r: 7, restitution: 0.7, color: '#fb7185' },
    ...machine.extraPosts,
  ];

  const kickScale = machine.kickScale || 1.0;
  const slingshots = [
    {
      id: 'sling-left',
      x1: 106,
      y1: 755,
      x2: 176,
      y2: 913,
      r: 5,
      kickSpeed: Math.round(640 * kickScale),
      normalX: 0.913,
      normalY: -0.408,
    },
    {
      id: 'sling-right',
      x1: 484,
      y1: 755,
      x2: 414,
      y2: 913,
      r: 5,
      kickSpeed: Math.round(640 * kickScale),
      normalX: -0.913,
      normalY: -0.408,
    },
  ];

  const bumpers = machine.bumpers.map((b) => ({ ...b }));

  const rollovers = [
    { id: 'star-0', label: machine.laneLabels[0], x: 223, y: 148, r: 15 },
    { id: 'star-1', label: machine.laneLabels[1], x: 271, y: 148, r: 15 },
    { id: 'star-2', label: machine.laneLabels[2], x: 319, y: 148, r: 15 },
    { id: 'star-3', label: machine.laneLabels[3], x: 367, y: 148, r: 15 },
  ];

  const dropTargets = machine.useLeftDropBank
    ? [
        { id: 'drop-0', x1: 11, y1: 444, x2: 20, y2: 480, r: 5 },
        { id: 'drop-1', x1: 23, y1: 487, x2: 32, y2: 523, r: 5 },
        { id: 'drop-2', x1: 35, y1: 530, x2: 43, y2: 566, r: 5 },
      ]
    : [];

  const rightTargets = machine.useRightTargetBank
    ? [
        { id: 'rt-0', x1: 579, y1: 444, x2: 570, y2: 480, r: 5 },
        { id: 'rt-1', x1: 567, y1: 487, x2: 558, y2: 523, r: 5 },
        { id: 'rt-2', x1: 555, y1: 530, x2: 547, y2: 566, r: 5 },
      ]
    : [];

  const spinners = [
    { id: 'spinner-left', x1: 12, y1: 285, x2: 94, y2: 285, cx: 53, cy: 285 },
    { id: 'spinner-right', x1: 496, y1: 285, x2: 578, y2: 285, cx: 537, cy: 285 },
  ];

  const scoop = { ...machine.scoop };
  const ramps = (machine.ramps || []).map(buildRampMetrics);
  const movingTarget = machine.movingTarget ? { ...machine.movingTarget } : null;
  const bashToy = machine.bashToy ? { ...machine.bashToy } : null;
  const spinnerDisc = machine.spinnerDisc ? { ...machine.spinnerDisc } : null;
  const landmark = machine.landmark ? { ...machine.landmark } : null;
  const upperDeck = machine.upperDeck
    ? {
        ...machine.upperDeck,
        bumpers: machine.upperDeck.bumpers.map((b) => ({ ...b })),
        returnRamp: buildRampMetrics({
          id: 'upper-return',
          name: `${machine.upperDeck.name} RETURN`,
          color: machine.upperDeck.color,
          speed: 620,
          exitVx: 18,
          exitVy: 240,
          path: machine.upperDeck.returnPath,
        }),
      }
    : null;

  const flippers = [
    {
      id: 'left',
      side: 'left',
      x: 196,
      y: 985,
      length: 78,
      baseRadius: 12,
      tipRadius: 7,
      restAngle: FLIPPER_REST_ANGLE_LEFT,
      activeAngle: FLIPPER_ACTIVE_ANGLE_LEFT,
    },
    {
      id: 'right',
      side: 'right',
      x: 394,
      y: 985,
      length: 78,
      baseRadius: 12,
      tipRadius: 7,
      restAngle: FLIPPER_REST_ANGLE_RIGHT,
      activeAngle: FLIPPER_ACTIVE_ANGLE_RIGHT,
    },
  ];

  if (machine.upperFlipper) {
    flippers.push({ ...machine.upperFlipper });
  }

  for (const w of walls) {
    w.minX = Math.min(w.x1, w.x2) - w.r;
    w.maxX = Math.max(w.x1, w.x2) + w.r;
    w.minY = Math.min(w.y1, w.y2) - w.r;
    w.maxY = Math.max(w.y1, w.y2) + w.r;
  }

  return {
    machine,
    walls,
    oneWayGates,
    posts,
    slingshots,
    bumpers,
    rollovers,
    dropTargets,
    rightTargets,
    spinners,
    scoop,
    ramps,
    movingTarget,
    bashToy,
    spinnerDisc,
    landmark,
    upperDeck,
    centerPost: { x: 295, y: 1044, r: 10, restitution: 0.78 },
    kickback: { x: 32, y: 875, r: 22 },
    flippers,
    plunger: {
      x: 605,
      restY: 1030,
      maxPullY: 1084,
      laneLeft: 582,
      laneRight: 628,
    },
  };
}
