(() => {
  window.NERF = window.NERF || {};
  window.NERF.VERSION = 'v0.3.1';

  const WORLD_W = 2640;
  const WORLD_H = 1760;

  function buildFort({ id, x, y, w, h, wallThick = 28, doorSize = 96, doors = ['left', 'right', 'top', 'bottom'], wallType = 'fortwall', label = 'FORT', roofColor = '#b45309', wallColor = '#c28e54' }) {
    const segs = [];
    const t = wallThick;

    // Top wall
    if (doors.includes('top')) {
      const sideW = Math.floor((w - doorSize) / 2);
      segs.push({ x, y, w: sideW, h: t, type: wallType, wallColor, hp: 9999, fortId: id });
      segs.push({ x: x + w - sideW, y, w: sideW, h: t, type: wallType, wallColor, hp: 9999, fortId: id });
    } else {
      segs.push({ x, y, w, h: t, type: wallType, wallColor, hp: 9999, fortId: id });
    }

    // Bottom wall
    if (doors.includes('bottom')) {
      const sideW = Math.floor((w - doorSize) / 2);
      segs.push({ x, y: y + h - t, w: sideW, h: t, type: wallType, wallColor, hp: 9999, fortId: id });
      segs.push({ x: x + w - sideW, y: y + h - t, w: sideW, h: t, type: wallType, wallColor, hp: 9999, fortId: id });
    } else {
      segs.push({ x, y: y + h - t, w, h: t, type: wallType, wallColor, hp: 9999, fortId: id });
    }

    // Left & Right inner span (between top & bottom walls)
    const innerY = y + t;
    const innerH = h - t * 2;
    if (doors.includes('left')) {
      const sideH = Math.floor((innerH - doorSize) / 2);
      if (sideH > 4) {
        segs.push({ x, y: innerY, w: t, h: sideH, type: wallType, wallColor, hp: 9999, fortId: id });
        segs.push({ x, y: innerY + innerH - sideH, w: t, h: sideH, type: wallType, wallColor, hp: 9999, fortId: id });
      }
    } else {
      segs.push({ x, y: innerY, w: t, h: innerH, type: wallType, wallColor, hp: 9999, fortId: id });
    }

    if (doors.includes('right')) {
      const sideH = Math.floor((innerH - doorSize) / 2);
      if (sideH > 4) {
        segs.push({ x: x + w - t, y: innerY, w: t, h: sideH, type: wallType, wallColor, hp: 9999, fortId: id });
        segs.push({ x: x + w - t, y: innerY + innerH - sideH, w: t, h: sideH, type: wallType, wallColor, hp: 9999, fortId: id });
      }
    } else {
      segs.push({ x: x + w - t, y: innerY, w: t, h: innerH, type: wallType, wallColor, hp: 9999, fortId: id });
    }

    return {
      fort: { id, x, y, w, h, label, roofColor, roofAlpha: 1 },
      segments: segs,
    };
  }

  function composeMap(base) {
    const obstacles = [...base.obstacles];
    const forts = [];
    (base.fortSpecs || []).forEach((spec) => {
      const built = buildFort(spec);
      forts.push(built.fort);
      obstacles.push(...built.segments);
    });
    return {
      ...base,
      obstacles,
      forts,
    };
  }

  const BLASTERS = [
    {
      id: 'minigun',
      slot: 1,
      name: 'VULCAN FOAM MINIGUN',
      shortName: 'Minigun',
      damage: 13,
      fireRate: 0.065,
      speed: 1080,
      spread: 0.042,
      pellets: 1,
      magSize: 80,
      startReserve: 160,
      maxReserve: 320,
      reloadTime: 1.75,
      range: 780,
      auto: true,
      knockback: 45,
      dartColor: '#ff6b00',
      tipColor: '#ffd000',
      bodyColor: '#334155',
      accentColor: '#ff6b00',
      dartRadius: 4.5,
      dartLength: 17,
      recoil: 0.8,
      sound: 'minigun',
    },
    {
      id: 'rapid',
      slot: 2,
      name: 'RAPIDSTORM BLASTER',
      shortName: 'Rapid',
      damage: 16,
      fireRate: 0.11,
      speed: 920,
      spread: 0.085,
      pellets: 1,
      magSize: 18,
      startReserve: 54,
      maxReserve: 108,
      reloadTime: 1.55,
      range: 700,
      auto: true,
      knockback: 65,
      dartColor: '#22c55e',
      tipColor: '#ff6b00',
      bodyColor: '#ff6b00',
      accentColor: '#f8fafc',
      dartRadius: 4.5,
      dartLength: 16,
      recoil: 3,
      sound: 'rapid',
    },
    {
      id: 'scatter',
      slot: 3,
      name: 'SCATTERBLAST PUMP',
      shortName: 'Scatter',
      damage: 18,
      fireRate: 0.62,
      speed: 860,
      spread: 0.24,
      pellets: 5,
      magSize: 6,
      startReserve: 24,
      maxReserve: 48,
      reloadTime: 1.45,
      range: 460,
      auto: false,
      knockback: 160,
      dartColor: '#ffd000',
      tipColor: '#ff3d00',
      bodyColor: '#0f766e',
      accentColor: '#ffd000',
      dartRadius: 5,
      dartLength: 15,
      recoil: 8,
      sound: 'scatter',
    },
    {
      id: 'mega',
      slot: 4,
      name: 'MEGALANCE SNIPER',
      shortName: 'Mega',
      damage: 68,
      fireRate: 0.88,
      speed: 1320,
      spread: 0.01,
      pellets: 1,
      magSize: 4,
      startReserve: 12,
      maxReserve: 28,
      reloadTime: 1.75,
      range: 1120,
      auto: false,
      knockback: 260,
      pierce: 1,
      dartColor: '#ef4444',
      tipColor: '#fbbf24',
      bodyColor: '#dc2626',
      accentColor: '#fbbf24',
      dartRadius: 7.5,
      dartLength: 26,
      recoil: 10,
      sound: 'mega',
    },
  ];

  const DIFFICULTIES = {
    casual: {
      aiAccuracy: 0.28,
      aiReaction: 0.65,
      aiFireMult: 1.45,
      aiSpeedMult: 0.82,
      aiHpMult: 0.82,
      aiTurnRate: 5.5,
      aiBurstMin: 0.45,
      aiBurstMax: 0.8,
      aiPauseMin: 0.45,
      aiPauseMax: 0.85,
    },
    normal: {
      aiAccuracy: 0.17,
      aiReaction: 0.42,
      aiFireMult: 1.18,
      aiSpeedMult: 0.93,
      aiHpMult: 0.92,
      aiTurnRate: 7.2,
      aiBurstMin: 0.55,
      aiBurstMax: 1.0,
      aiPauseMin: 0.35,
      aiPauseMax: 0.65,
    },
    pro: {
      aiAccuracy: 0.095,
      aiReaction: 0.24,
      aiFireMult: 0.94,
      aiSpeedMult: 1.02,
      aiHpMult: 1.08,
      aiTurnRate: 9.2,
      aiBurstMin: 0.7,
      aiBurstMax: 1.25,
      aiPauseMin: 0.24,
      aiPauseMax: 0.45,
    },
  };

  const MAPS = {
    livingroom: composeMap({
      name: 'Cardboard Fort Lawn',
      grassTint: '#3d8b37',
      grassAlt: '#357b30',
      zoneRect: { x: 460, y: 240, w: 1720, h: 1280, border: '#fde047' },
      zones: [
        { id: 'A', x: 740, y: 880, r: 125, label: 'ZONE A' },
        { id: 'B', x: 1320, y: 880, r: 138, label: 'ZONE B' },
        { id: 'C', x: 1900, y: 880, r: 125, label: 'ZONE C' },
      ],
      fortSpecs: [
        {
          id: 'center-fort',
          x: 1150,
          y: 710,
          w: 340,
          h: 340,
          doorSize: 112,
          doors: ['top', 'bottom', 'left', 'right'],
          wallType: 'fortwall',
          wallColor: '#c28e54',
          roofColor: '#d97706',
          label: 'COMMAND FORT',
        },
        {
          id: 'west-fort',
          x: 280,
          y: 700,
          w: 220,
          h: 360,
          doorSize: 104,
          doors: ['top', 'bottom', 'right'],
          wallType: 'fortwall',
          wallColor: '#0284c7',
          roofColor: '#0369a1',
          label: 'BLUE FORT',
        },
        {
          id: 'east-fort',
          x: 2140,
          y: 700,
          w: 220,
          h: 360,
          doorSize: 104,
          doors: ['top', 'bottom', 'left'],
          wallType: 'fortwall',
          wallColor: '#ea580c',
          roofColor: '#c2410c',
          label: 'ORANGE FORT',
        },
      ],
      obstacles: [
        // North & South flank hedgerows
        { x: 1040, y: 190, w: 560, h: 68, type: 'wall', label: 'NORTH HEDGE', hp: 9999 },
        { x: 1040, y: 1502, w: 560, h: 68, type: 'wall', label: 'SOUTH HEDGE', hp: 9999 },
        // Mid-lane flanking bunkers
        { x: 670, y: 420, w: 150, h: 74, type: 'bunker', label: 'BARRICADE', hp: 9999 },
        { x: 670, y: 1266, w: 150, h: 74, type: 'bunker', label: 'BARRICADE', hp: 9999 },
        { x: 1820, y: 420, w: 150, h: 74, type: 'bunker', label: 'BARRICADE', hp: 9999 },
        { x: 1820, y: 1266, w: 150, h: 74, type: 'bunker', label: 'BARRICADE', hp: 9999 },
        // Destructible cardboard cover boxes along sightlines
        { x: 960, y: 510, w: 92, h: 92, type: 'box', hp: 95 },
        { x: 960, y: 1158, w: 92, h: 92, type: 'box', hp: 95 },
        { x: 1588, y: 510, w: 92, h: 92, type: 'box', hp: 95 },
        { x: 1588, y: 1158, w: 92, h: 92, type: 'box', hp: 95 },
        { x: 1274, y: 390, w: 92, h: 92, type: 'box', hp: 95 },
        { x: 1274, y: 1278, w: 92, h: 92, type: 'box', hp: 95 },
        // Corner sofa forts
        { x: 260, y: 260, w: 140, h: 78, type: 'couch', label: 'SOFA FORT', hp: 9999 },
        { x: 2240, y: 260, w: 140, h: 78, type: 'couch', label: 'SOFA FORT', hp: 9999 },
        { x: 260, y: 1422, w: 140, h: 78, type: 'couch', label: 'SOFA FORT', hp: 9999 },
        { x: 2240, y: 1422, w: 140, h: 78, type: 'couch', label: 'SOFA FORT', hp: 9999 },
      ],
      pickupPads: [
        { x: 1320, y: 880 },
        { x: 390, y: 880 },
        { x: 2250, y: 880 },
        { x: 1320, y: 295 },
        { x: 1320, y: 1465 },
        { x: 740, y: 620 },
        { x: 1900, y: 620 },
        { x: 740, y: 1140 },
        { x: 1900, y: 1140 },
      ],
    }),
    backyard: composeMap({
      name: 'Backyard Blitz',
      grassTint: '#43963c',
      grassAlt: '#388332',
      zoneRect: { x: 260, y: 200, w: 2120, h: 1360, border: '#a3e635' },
      zones: [
        { id: 'A', x: 780, y: 490, r: 128, label: 'ZONE A' },
        { id: 'B', x: 1320, y: 880, r: 138, label: 'ZONE B' },
        { id: 'C', x: 1860, y: 1270, r: 128, label: 'ZONE C' },
      ],
      fortSpecs: [
        {
          id: 'treehouse-west',
          x: 260,
          y: 240,
          w: 240,
          h: 240,
          doorSize: 102,
          doors: ['right', 'bottom'],
          wallType: 'fortwall',
          wallColor: '#92400e',
          roofColor: '#15803d',
          label: 'CLUBHOUSE',
        },
        {
          id: 'treehouse-east',
          x: 2140,
          y: 1280,
          w: 240,
          h: 240,
          doorSize: 102,
          doors: ['left', 'top'],
          wallType: 'fortwall',
          wallColor: '#92400e',
          roofColor: '#15803d',
          label: 'TREEHOUSE',
        },
        {
          id: 'inflatable-hub',
          x: 1165,
          y: 725,
          w: 310,
          h: 310,
          doorSize: 108,
          doors: ['top', 'bottom', 'left', 'right'],
          wallType: 'fortwall',
          wallColor: '#0284c7',
          roofColor: '#ea580c',
          label: 'NERF DOME',
        },
      ],
      obstacles: [
        { x: 640, y: 1180, w: 160, h: 78, type: 'bunker', label: 'BARRICADE', hp: 9999 },
        { x: 1840, y: 500, w: 160, h: 78, type: 'bunker', label: 'BARRICADE', hp: 9999 },
        { x: 1240, y: 260, w: 160, h: 74, type: 'bunker', label: 'BARRICADE', hp: 9999 },
        { x: 1240, y: 1426, w: 160, h: 74, type: 'bunker', label: 'BARRICADE', hp: 9999 },
        { x: 320, y: 810, w: 110, h: 140, type: 'table', label: 'PICNIC', hp: 9999 },
        { x: 2210, y: 810, w: 110, h: 140, type: 'table', label: 'PICNIC', hp: 9999 },
        { x: 930, y: 835, w: 92, h: 92, type: 'box', hp: 95 },
        { x: 1618, y: 835, w: 92, h: 92, type: 'box', hp: 95 },
        { x: 1020, y: 460, w: 90, h: 90, type: 'box', hp: 90 },
        { x: 1530, y: 1210, w: 90, h: 90, type: 'box', hp: 90 },
        { x: 460, y: 1360, w: 140, h: 78, type: 'couch', label: 'LOUNGER', hp: 9999 },
        { x: 2040, y: 320, w: 140, h: 78, type: 'couch', label: 'LOUNGER', hp: 9999 },
      ],
      pickupPads: [
        { x: 1320, y: 880 },
        { x: 380, y: 360 },
        { x: 2260, y: 1400 },
        { x: 1320, y: 470 },
        { x: 1320, y: 1290 },
        { x: 640, y: 880 },
        { x: 2000, y: 880 },
        { x: 780, y: 1320 },
        { x: 1860, y: 440 },
      ],
    }),
    warehouse: composeMap({
      name: 'Turf Compound',
      grassTint: '#367e3b',
      grassAlt: '#2e6c32',
      zoneRect: { x: 220, y: 160, w: 2200, h: 1440, border: '#f59e0b' },
      zones: [
        { id: 'A', x: 1320, y: 400, r: 128, label: 'ZONE A' },
        { id: 'B', x: 1320, y: 880, r: 132, label: 'ZONE B' },
        { id: 'C', x: 1320, y: 1360, r: 128, label: 'ZONE C' },
      ],
      fortSpecs: [
        {
          id: 'north-bunker',
          x: 1150,
          y: 260,
          w: 340,
          h: 280,
          doorSize: 108,
          doors: ['bottom', 'left', 'right'],
          wallType: 'fortwall',
          wallColor: '#475569',
          roofColor: '#334155',
          label: 'NORTH BUNKER',
        },
        {
          id: 'south-bunker',
          x: 1150,
          y: 1220,
          w: 340,
          h: 280,
          doorSize: 108,
          doors: ['top', 'left', 'right'],
          wallType: 'fortwall',
          wallColor: '#475569',
          roofColor: '#334155',
          label: 'SOUTH BUNKER',
        },
      ],
      obstacles: [
        { x: 620, y: 360, w: 120, h: 120, type: 'wall', label: 'TOWER', hp: 9999 },
        { x: 1900, y: 360, w: 120, h: 120, type: 'wall', label: 'TOWER', hp: 9999 },
        { x: 620, y: 1280, w: 120, h: 120, type: 'wall', label: 'TOWER', hp: 9999 },
        { x: 1900, y: 1280, w: 120, h: 120, type: 'wall', label: 'TOWER', hp: 9999 },
        { x: 960, y: 830, w: 92, h: 100, type: 'box', hp: 100 },
        { x: 1588, y: 830, w: 92, h: 100, type: 'box', hp: 100 },
        { x: 960, y: 580, w: 88, h: 88, type: 'box', hp: 95 },
        { x: 1592, y: 580, w: 88, h: 88, type: 'box', hp: 95 },
        { x: 960, y: 1092, w: 88, h: 88, type: 'box', hp: 95 },
        { x: 1592, y: 1092, w: 88, h: 88, type: 'box', hp: 95 },
        { x: 340, y: 790, w: 94, h: 180, type: 'bunker', label: 'PALLET', hp: 9999 },
        { x: 2206, y: 790, w: 94, h: 180, type: 'bunker', label: 'PALLET', hp: 9999 },
      ],
      pickupPads: [
        { x: 1320, y: 400 },
        { x: 1320, y: 1360 },
        { x: 760, y: 880 },
        { x: 1880, y: 880 },
        { x: 420, y: 280 },
        { x: 2220, y: 1480 },
        { x: 420, y: 1480 },
        { x: 2220, y: 280 },
      ],
    }),
  };

  const BLUE_SPAWNS = [
    { x: 165, y: 520 },
    { x: 165, y: 880 },
    { x: 165, y: 1240 },
  ];

  const ORANGE_SPAWNS = [
    { x: 2475, y: 520 },
    { x: 2475, y: 880 },
    { x: 2475, y: 1240 },
  ];

  const FFA_SPAWNS = [
    { x: 180, y: 180 },
    { x: 2460, y: 180 },
    { x: 180, y: 1580 },
    { x: 2460, y: 1580 },
    { x: 1320, y: 140 },
    { x: 1320, y: 1620 },
  ];

  const PICKUP_TYPES = [
    { type: 'darts', label: '+DARTS', color: '#ff6b00', weight: 45 },
    { type: 'shield', label: '+ARMOR', color: '#38bdf8', weight: 25 },
    { type: 'medkit', label: '+STAMINA', color: '#22c55e', weight: 20 },
    { type: 'overdrive', label: 'RAPID BOOST', color: '#ffd000', weight: 10 },
  ];

  const AI_NAMES = [
    'DartVader', 'FoamNinja', 'BlitzKid', 'TriggerHappy', 'Ricochet',
    'CouchCamper', 'MegaMike', 'SpringLock', 'NerfQueen', 'BunkerBob',
  ];

  window.NERF.CONSTANTS = {
    WORLD_W,
    WORLD_H,
    BLASTERS,
    DIFFICULTIES,
    MAPS,
    BLUE_SPAWNS,
    ORANGE_SPAWNS,
    FFA_SPAWNS,
    PICKUP_TYPES,
    AI_NAMES,
  };
})();
