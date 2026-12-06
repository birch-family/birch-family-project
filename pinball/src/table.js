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
 * Builds the static and interactive geometry for the requested pinball machine.
 * Playfield space is 480x820; plunger lane is x = 424..468.
 */
export function createTableDefinition(machineId = 'starlight') {
  const machine = getMachineById(machineId);

  const walls = [
    // Outer top dome arch (right plunger top at 468,205 -> top 242,27 -> left 16,205)
    ...buildArcSegments(242, 205, 226, 178, 0, -Math.PI, 28, 5),

    // Right outer wall (plunger lane exterior)
    { x1: 468, y1: 205, x2: 468, y2: 785, r: 5, restitution: 0.45 },
    // Plunger lane floor
    { x1: 424, y1: 785, x2: 468, y2: 785, r: 5, restitution: 0.3 },

    // Plunger inner divider wall (leaves top opening y = 98..195 for ball exit)
    { x1: 424, y1: 195, x2: 424, y2: 785, r: 4, restitution: 0.5 },

    // Left outer wall
    { x1: 16, y1: 205, x2: 16, y2: 675, r: 5, restitution: 0.5 },

    // Bottom left & right apron funnels into the drain
    { x1: 16, y1: 675, x2: 130, y2: 775, r: 5, restitution: 0.4 },
    { x1: 130, y1: 775, x2: 165, y2: 816, r: 5, restitution: 0.35 },
    { x1: 424, y1: 675, x2: 310, y2: 775, r: 5, restitution: 0.4 },
    { x1: 310, y1: 775, x2: 275, y2: 816, r: 5, restitution: 0.35 },

    // Left Outlane / Inlane divider & funnel rail to Left Flipper
    { x1: 56, y1: 560, x2: 56, y2: 668, r: 4, restitution: 0.5 },
    { x1: 56, y1: 668, x2: 124, y2: 711, r: 4, restitution: 0.42 },

    // Right Outlane / Inlane divider & funnel rail to Right Flipper
    { x1: 384, y1: 560, x2: 384, y2: 668, r: 4, restitution: 0.5 },
    { x1: 384, y1: 668, x2: 316, y2: 711, r: 4, restitution: 0.42 },

    // Left Slingshot passive sides
    { x1: 98, y1: 540, x2: 98, y2: 634, r: 4, restitution: 0.55 },
    { x1: 98, y1: 634, x2: 150, y2: 658, r: 4, restitution: 0.55 },

    // Right Slingshot passive sides
    { x1: 342, y1: 540, x2: 342, y2: 634, r: 4, restitution: 0.55 },
    { x1: 342, y1: 634, x2: 290, y2: 658, r: 4, restitution: 0.55 },

    // Top 4 Rollover Lane Fins
    { x1: 132, y1: 112, x2: 132, y2: 154, r: 4, restitution: 0.5 },
    { x1: 176, y1: 104, x2: 176, y2: 154, r: 4, restitution: 0.5 },
    { x1: 220, y1: 102, x2: 220, y2: 154, r: 4, restitution: 0.5 },
    { x1: 264, y1: 104, x2: 264, y2: 154, r: 4, restitution: 0.5 },
    { x1: 308, y1: 112, x2: 308, y2: 154, r: 4, restitution: 0.5 },
  ];

  // Optional left target backing wedge
  if (machine.useLeftDropBank) {
    walls.push(
      { x1: 16, y1: 325, x2: 48, y2: 445, r: 4, restitution: 0.55 },
      { x1: 48, y1: 445, x2: 16, y2: 482, r: 4, restitution: 0.5 }
    );
  }

  // Optional right target backing wedge
  if (machine.useRightTargetBank) {
    walls.push(
      { x1: 424, y1: 325, x2: 392, y2: 445, r: 4, restitution: 0.55 },
      { x1: 392, y1: 445, x2: 424, y2: 482, r: 4, restitution: 0.5 }
    );
  }

  // Optional upper mini-flipper feed rail
  if (machine.upperFlipper && machine.upperFlipper.feedRail) {
    const fr = machine.upperFlipper.feedRail;
    walls.push({ x1: fr.x1, y1: fr.y1, x2: fr.x2, y2: fr.y2, r: 4, restitution: 0.4 });
  }

  const oneWayGates = [
    {
      x1: 424,
      y1: 98,
      x2: 424,
      y2: 195,
      r: 3,
      blockSide: 'left',
    },
  ];

  const posts = [
    { x: 56, y: 560, r: 6, restitution: 0.75, color: machine.theme.accent },
    { x: 384, y: 560, r: 6, restitution: 0.75, color: machine.theme.accent },
    { x: 96, y: 225, r: 8, restitution: 0.85, color: machine.theme.gold },
    { x: 344, y: 225, r: 8, restitution: 0.85, color: machine.theme.gold },
    { x: 98, y: 540, r: 6, restitution: 0.7, color: '#fb7185' },
    { x: 150, y: 658, r: 6, restitution: 0.7, color: '#fb7185' },
    { x: 342, y: 540, r: 6, restitution: 0.7, color: '#fb7185' },
    { x: 290, y: 658, r: 6, restitution: 0.7, color: '#fb7185' },
    ...machine.extraPosts,
  ];

  const kickScale = machine.kickScale || 1.0;
  const slingshots = [
    {
      id: 'sling-left',
      x1: 98,
      y1: 540,
      x2: 150,
      y2: 658,
      r: 5,
      kickSpeed: Math.round(540 * kickScale),
      normalX: 0.915,
      normalY: -0.403,
    },
    {
      id: 'sling-right',
      x1: 342,
      y1: 540,
      x2: 290,
      y2: 658,
      r: 5,
      kickSpeed: Math.round(540 * kickScale),
      normalX: -0.915,
      normalY: -0.403,
    },
  ];

  const bumpers = machine.bumpers.map((b) => ({ ...b }));

  const rollovers = [
    { id: 'star-0', label: machine.laneLabels[0], x: 154, y: 132, r: 14 },
    { id: 'star-1', label: machine.laneLabels[1], x: 198, y: 132, r: 14 },
    { id: 'star-2', label: machine.laneLabels[2], x: 242, y: 132, r: 14 },
    { id: 'star-3', label: machine.laneLabels[3], x: 286, y: 132, r: 14 },
  ];

  const dropTargets = machine.useLeftDropBank
    ? [
        { id: 'drop-0', x1: 19, y1: 336, x2: 27, y2: 366, r: 5 },
        { id: 'drop-1', x1: 29, y1: 373, x2: 37, y2: 403, r: 5 },
        { id: 'drop-2', x1: 39, y1: 410, x2: 47, y2: 440, r: 5 },
      ]
    : [];

  const rightTargets = machine.useRightTargetBank
    ? [
        { id: 'rt-0', x1: 421, y1: 336, x2: 413, y2: 366, r: 5 },
        { id: 'rt-1', x1: 411, y1: 373, x2: 403, y2: 403, r: 5 },
        { id: 'rt-2', x1: 401, y1: 410, x2: 393, y2: 440, r: 5 },
      ]
    : [];

  const spinners = [
    { id: 'spinner-left', x1: 20, y1: 225, x2: 88, y2: 225, cx: 54, cy: 225 },
    { id: 'spinner-right', x1: 352, y1: 225, x2: 420, y2: 225, cx: 386, cy: 225 },
  ];

  const scoop = { ...machine.scoop };

  const flippers = [
    {
      id: 'left',
      side: 'left',
      x: 130,
      y: 715,
      length: 68,
      baseRadius: 11,
      tipRadius: 7,
      restAngle: FLIPPER_REST_ANGLE_LEFT,
      activeAngle: FLIPPER_ACTIVE_ANGLE_LEFT,
    },
    {
      id: 'right',
      side: 'right',
      x: 310,
      y: 715,
      length: 68,
      baseRadius: 11,
      tipRadius: 7,
      restAngle: FLIPPER_REST_ANGLE_RIGHT,
      activeAngle: FLIPPER_ACTIVE_ANGLE_RIGHT,
    },
  ];

  if (machine.upperFlipper) {
    flippers.push({ ...machine.upperFlipper });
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
    flippers,
    plunger: {
      x: 446,
      restY: 740,
      maxPullY: 790,
      laneLeft: 424,
      laneRight: 468,
    },
  };
}
