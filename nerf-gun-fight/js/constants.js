(() => {
  window.NERF = window.NERF || {};

  const WORLD_W = 1920;
  const WORLD_H = 1320;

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
      aiAccuracy: 0.24,
      aiReaction: 0.62,
      aiFireMult: 1.35,
      aiSpeedMult: 0.84,
      aiHpMult: 0.85,
    },
    normal: {
      aiAccuracy: 0.13,
      aiReaction: 0.36,
      aiFireMult: 1.05,
      aiSpeedMult: 0.96,
      aiHpMult: 1.0,
    },
    pro: {
      aiAccuracy: 0.06,
      aiReaction: 0.18,
      aiFireMult: 0.86,
      aiSpeedMult: 1.06,
      aiHpMult: 1.15,
    },
  };

  const MAPS = {
    livingroom: composeMap({
      name: 'Cardboard Fort Lawn',
      grassTint: '#3d8b37',
      grassAlt: '#357b30',
      zoneRect: { x: 460, y: 240, w: 1000, h: 840, border: '#fde047' },
      fortSpecs: [
        {
          id: 'center-fort',
          x: 820,
          y: 520,
          w: 280,
          h: 280,
          doorSize: 96,
          doors: ['top', 'bottom', 'left', 'right'],
          wallType: 'fortwall',
          wallColor: '#c28e54',
          roofColor: '#d97706',
          label: 'COMMAND FORT',
        },
        {
          id: 'west-fort',
          x: 270,
          y: 500,
          w: 210,
          h: 320,
          doorSize: 96,
          doors: ['top', 'bottom', 'right'],
          wallType: 'fortwall',
          wallColor: '#0284c7',
          roofColor: '#0369a1',
          label: 'BLUE FORT',
        },
        {
          id: 'east-fort',
          x: 1440,
          y: 500,
          w: 210,
          h: 320,
          doorSize: 96,
          doors: ['top', 'bottom', 'left'],
          wallType: 'fortwall',
          wallColor: '#ea580c',
          roofColor: '#c2410c',
          label: 'ORANGE FORT',
        },
      ],
      obstacles: [
        // Outdoor couches & picnic tables
        { x: 760, y: 170, w: 400, h: 65, type: 'wall', label: 'HEDGEROW', hp: 9999 },
        { x: 760, y: 1085, w: 400, h: 65, type: 'wall', label: 'HEDGEROW', hp: 9999 },
        // Destructible cardboard cover boxes
        { x: 600, y: 330, w: 92, h: 92, type: 'box', hp: 90 },
        { x: 600, y: 895, w: 92, h: 92, type: 'box', hp: 90 },
        { x: 1228, y: 330, w: 92, h: 92, type: 'box', hp: 90 },
        { x: 1228, y: 895, w: 92, h: 92, type: 'box', hp: 90 },
        // Corner cushion bunkers
        { x: 240, y: 230, w: 125, h: 75, type: 'couch', label: 'SOFA FORT', hp: 9999 },
        { x: 1555, y: 230, w: 125, h: 75, type: 'couch', label: 'SOFA FORT', hp: 9999 },
        { x: 240, y: 1015, w: 125, h: 75, type: 'couch', label: 'SOFA FORT', hp: 9999 },
        { x: 1555, y: 1015, w: 125, h: 75, type: 'couch', label: 'SOFA FORT', hp: 9999 },
      ],
      pickupPads: [
        { x: 960, y: 660 },
        { x: 375, y: 660 },
        { x: 1545, y: 660 },
        { x: 960, y: 370 },
        { x: 960, y: 950 },
        { x: 610, y: 660 },
        { x: 1310, y: 660 },
      ],
    }),
    backyard: composeMap({
      name: 'Backyard Blitz',
      grassTint: '#43963c',
      grassAlt: '#388332',
      zoneRect: { x: 240, y: 180, w: 1440, h: 960, border: '#a3e635' },
      fortSpecs: [
        {
          id: 'treehouse-west',
          x: 240,
          y: 220,
          w: 220,
          h: 220,
          doorSize: 96,
          doors: ['right', 'bottom'],
          wallType: 'fortwall',
          wallColor: '#92400e',
          roofColor: '#15803d',
          label: 'CLUBHOUSE',
        },
        {
          id: 'treehouse-east',
          x: 1460,
          y: 880,
          w: 220,
          h: 220,
          doorSize: 96,
          doors: ['left', 'top'],
          wallType: 'fortwall',
          wallColor: '#92400e',
          roofColor: '#15803d',
          label: 'TREEHOUSE',
        },
        {
          id: 'inflatable-hub',
          x: 840,
          y: 540,
          w: 240,
          h: 240,
          doorSize: 94,
          doors: ['top', 'bottom', 'left', 'right'],
          wallType: 'fortwall',
          wallColor: '#0284c7',
          roofColor: '#ea580c',
          label: 'NERF DOME',
        },
      ],
      obstacles: [
        { x: 520, y: 340, w: 140, h: 75, type: 'bunker', label: 'BARRICADE', hp: 9999 },
        { x: 520, y: 905, w: 140, h: 75, type: 'bunker', label: 'BARRICADE', hp: 9999 },
        { x: 1260, y: 340, w: 140, h: 75, type: 'bunker', label: 'BARRICADE', hp: 9999 },
        { x: 1260, y: 905, w: 140, h: 75, type: 'bunker', label: 'BARRICADE', hp: 9999 },
        { x: 280, y: 600, w: 100, h: 120, type: 'table', label: 'PICNIC', hp: 9999 },
        { x: 1540, y: 600, w: 100, h: 120, type: 'table', label: 'PICNIC', hp: 9999 },
        { x: 915, y: 260, w: 90, h: 90, type: 'box', hp: 100 },
        { x: 915, y: 970, w: 90, h: 90, type: 'box', hp: 100 },
        { x: 670, y: 615, w: 85, h: 90, type: 'box', hp: 85 },
        { x: 1165, y: 615, w: 85, h: 90, type: 'box', hp: 85 },
      ],
      pickupPads: [
        { x: 960, y: 660 },
        { x: 350, y: 330 },
        { x: 1570, y: 990 },
        { x: 960, y: 420 },
        { x: 960, y: 900 },
        { x: 480, y: 660 },
        { x: 1440, y: 660 },
      ],
    }),
    warehouse: composeMap({
      name: 'Turf Compound',
      grassTint: '#367e3b',
      grassAlt: '#2e6c32',
      zoneRect: { x: 180, y: 140, w: 1560, h: 1040, border: '#f59e0b' },
      fortSpecs: [
        {
          id: 'north-bunker',
          x: 820,
          y: 230,
          w: 280,
          h: 210,
          doorSize: 96,
          doors: ['bottom', 'left', 'right'],
          wallType: 'fortwall',
          wallColor: '#475569',
          roofColor: '#334155',
          label: 'NORTH BUNKER',
        },
        {
          id: 'south-bunker',
          x: 820,
          y: 880,
          w: 280,
          h: 210,
          doorSize: 96,
          doors: ['top', 'left', 'right'],
          wallType: 'fortwall',
          wallColor: '#475569',
          roofColor: '#334155',
          label: 'SOUTH BUNKER',
        },
      ],
      obstacles: [
        { x: 460, y: 310, w: 110, h: 110, type: 'wall', label: 'TOWER', hp: 9999 },
        { x: 1350, y: 310, w: 110, h: 110, type: 'wall', label: 'TOWER', hp: 9999 },
        { x: 460, y: 900, w: 110, h: 110, type: 'wall', label: 'TOWER', hp: 9999 },
        { x: 1350, y: 900, w: 110, h: 110, type: 'wall', label: 'TOWER', hp: 9999 },
        { x: 915, y: 615, w: 90, h: 90, type: 'box', hp: 110 },
        { x: 690, y: 615, w: 85, h: 90, type: 'box', hp: 95 },
        { x: 1145, y: 615, w: 85, h: 90, type: 'box', hp: 95 },
        { x: 260, y: 585, w: 85, h: 150, type: 'bunker', label: 'PALLET', hp: 9999 },
        { x: 1575, y: 585, w: 85, h: 150, type: 'bunker', label: 'PALLET', hp: 9999 },
      ],
      pickupPads: [
        { x: 960, y: 335 },
        { x: 960, y: 985 },
        { x: 600, y: 660 },
        { x: 1320, y: 660 },
        { x: 350, y: 200 },
        { x: 1570, y: 1120 },
      ],
    }),
  };

  const BLUE_SPAWNS = [
    { x: 140, y: 400 },
    { x: 140, y: 660 },
    { x: 140, y: 920 },
  ];

  const ORANGE_SPAWNS = [
    { x: 1780, y: 400 },
    { x: 1780, y: 660 },
    { x: 1780, y: 920 },
  ];

  const FFA_SPAWNS = [
    { x: 140, y: 140 },
    { x: 1780, y: 140 },
    { x: 140, y: 1180 },
    { x: 1780, y: 1180 },
    { x: 960, y: 120 },
    { x: 960, y: 1200 },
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
