// Per-table presentation + rules flavour. Shared by rules, renderer, audio and UI.

export const THEMES = {
  cyber: {
    id: 'cyber',
    name: 'Cyber Grid 2099',
    short: 'CYBER GRID',
    tagline: 'Neon megacity heist. Crack the data vault, chain the skyway ramps, overload the grid.',
    vault: 'DATA VAULT',
    toy: 'core',
    laneLabels: ['N', 'E', 'O'],
    multiball: 'GRID LOCK MULTIBALL',
    wizard: 'LEVEL UP',
    levelUp: 'wings', // completing the missions unlocks the LEVEL UP table expansion (see levelup.js)
    jackpot: 'JACKPOT',
    missions: [
      { name: 'DATA HEIST', type: 'ramps', goal: 3, desc: 'Shoot 3 ramps' },
      { name: 'FIREWALL', type: 'bumpers', goal: 12, desc: 'Hack 12 pop bumpers' },
      { name: 'NEON CHASE', type: 'orbits', goal: 2, desc: 'Loop the left orbit twice' },
    ],
    colors: {
      bg: 0x05040f,
      fieldA: '#0a0820',
      fieldB: '#130a33',
      line: '#2a1f5e',
      primary: '#22d3ee',
      secondary: '#e879f9',
      accent: '#f43f5e',
      gold: '#fbbf24',
      wall: 0x141230,
      trim: 0x22d3ee,
      trim2: 0xe879f9,
      rubber: 0xf8fafc,
      flipper: 0xf8fafc,
      flipperRubber: 0xe879f9,
      ramp: 0x22d3ee,
      ramp2: 0xe879f9,
      bumperCap: 0x22d3ee,
      bumperSkirt: 0xe879f9,
      dmd: '#ff8a3d',
    },
    lampColors: {
      'arrow-orbit': '#22d3ee', 'arrow-leftramp': '#22d3ee', 'arrow-vault': '#fbbf24', 'arrow-rightramp': '#e879f9', 'arrow-targets': '#f43f5e',
      default: '#e879f9',
    },
    music: { bpm: 112, root: 57, scale: 'minor', progression: [[0, 'm'], [8, 'M'], [3, 'M'], [10, 'M']], style: 'synthwave' },
  },
  pirate: {
    id: 'pirate',
    name: "Pirate's Cove",
    short: "PIRATE'S COVE",
    tagline: 'Sink the ghost galleon, raid the cursed treasure vault, and ride the tall-mast ramp.',
    vault: 'TREASURE VAULT',
    toy: 'chest',
    laneLabels: ['G', 'O', 'L'],
    multiball: 'PLUNDER MULTIBALL',
    wizard: 'BROADSIDE',
    levelUp: 'broadside', // an enemy deck rises beyond the table: fire ramps across and sink her
    jackpot: 'DOUBLOONS',
    missions: [
      { name: 'CANNON FRENZY', type: 'ramps', goal: 3, desc: 'Fire 3 ramp cannons' },
      { name: 'KRAKEN', type: 'bumpers', goal: 12, desc: 'Wrestle 12 pop bumpers' },
      { name: 'MAELSTROM', type: 'orbits', goal: 2, desc: 'Sail the left orbit twice' },
    ],
    colors: {
      bg: 0x020c10,
      fieldA: '#062530',
      fieldB: '#0b3a44',
      line: '#14555e',
      primary: '#2dd4bf',
      secondary: '#f59e0b',
      accent: '#fb7185',
      gold: '#fcd34d',
      wall: 0x2a1a10,
      trim: 0xf59e0b,
      trim2: 0x2dd4bf,
      rubber: 0x111111,
      flipper: 0xfef3c7,
      flipperRubber: 0xb91c1c,
      ramp: 0xf59e0b,
      ramp2: 0x2dd4bf,
      bumperCap: 0xf59e0b,
      bumperSkirt: 0x2dd4bf,
      dmd: '#ffb347',
    },
    lampColors: {
      'arrow-orbit': '#2dd4bf', 'arrow-leftramp': '#f59e0b', 'arrow-vault': '#fcd34d', 'arrow-rightramp': '#2dd4bf', 'arrow-targets': '#fb7185',
      default: '#f59e0b',
    },
    music: { bpm: 104, root: 50, scale: 'minor', progression: [[0, 'm'], [10, 'M'], [8, 'M'], [7, 'M']], style: 'shanty' },
  },
  lodge: {
    id: 'lodge',
    name: 'Evergreen Lodge',
    short: 'EVERGREEN LODGE',
    tagline: 'Alpine cabin adventure. Ride the summit helix, crack the supply crate, beat the blizzard.',
    vault: 'SUPPLY CRATE',
    toy: 'cabin',
    laneLabels: ['S', 'K', 'I'],
    multiball: 'AVALANCHE MULTIBALL',
    wizard: 'THE SUMMIT',
    levelUp: 'summit', // the table sinks and a three-tier mountain rises in its place
    jackpot: 'JACKPOT',
    missions: [
      { name: 'SUMMIT RUSH', type: 'ramps', goal: 3, desc: 'Climb 3 ramps' },
      { name: 'SNOWSTORM', type: 'bumpers', goal: 12, desc: 'Weather 12 pop bumpers' },
      { name: 'SKI PATROL', type: 'orbits', goal: 2, desc: 'Run the left orbit twice' },
    ],
    colors: {
      bg: 0x050b08,
      fieldA: '#0e2a1c',
      fieldB: '#17402a',
      line: '#24563a',
      primary: '#4ade80',
      secondary: '#f97316',
      accent: '#38bdf8',
      gold: '#facc15',
      wall: 0x3b2414,
      trim: 0xf97316,
      trim2: 0x4ade80,
      rubber: 0xf8fafc,
      flipper: 0xf8fafc,
      flipperRubber: 0x16a34a,
      ramp: 0x38bdf8,
      ramp2: 0xf97316,
      bumperCap: 0xf97316,
      bumperSkirt: 0x4ade80,
      dmd: '#ffa94d',
    },
    lampColors: {
      'arrow-orbit': '#38bdf8', 'arrow-leftramp': '#4ade80', 'arrow-vault': '#facc15', 'arrow-rightramp': '#f97316', 'arrow-targets': '#38bdf8',
      default: '#4ade80',
    },
    music: { bpm: 96, root: 55, scale: 'major', progression: [[0, 'M'], [9, 'm'], [5, 'M'], [7, 'M']], style: 'folk' },
  },
};

export const TABLE_ORDER = ['cyber', 'pirate', 'lodge'];

export function lampColor(theme, id) {
  if (theme.lampColors[id]) return theme.lampColors[id];
  if (id.startsWith('lock')) return theme.colors.gold;
  if (id.startsWith('mission')) return theme.colors.accent;
  if (id.startsWith('bonus')) return theme.colors.secondary;
  if (id.startsWith('lane')) return theme.colors.primary;
  if (id === 'shoot-again') return theme.colors.accent;
  if (id === 'kickback') return theme.colors.gold;
  if (id === 'wizard') return theme.colors.gold;
  if (id === 'extra-ball') return theme.colors.gold;
  if (id.startsWith('inlane')) return theme.colors.primary;
  return theme.lampColors.default;
}
