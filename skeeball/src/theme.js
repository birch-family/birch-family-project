// Look and sound of the boardwalk at dusk. Same shape as the pinball themes, so the shared
// reflections (makeEnvironment) and audio engine can read it.

export const THEME = {
  id: 'boardwalk',
  name: 'Boardwalk Skeeball',
  colors: {
    bg: 0x2a1838,
    primary: '#ff7a59',
    secondary: '#35c9bd',
    accent: '#ff4d6d',
    gold: '#ffc94a',
    cream: '#fff1d6',
    ink: '#2a1838',
    trim: 0xffa14a, // reflection strips
    trim2: 0xff6f91,
    dmd: '#ff6a3d',
  },
  // ring colours, from easy to hard
  rings: { 10: '#f4e3c1', 20: '#35c9bd', 30: '#5aa9ff', 40: '#ff9f45', 50: '#ff4d6d', 100: '#ffd24a', 500: '#c88bff' },
  music: { bpm: 126, root: 53, scale: 'mixolydian', progression: [[0, 'M'], [9, 'M'], [2, 'M'], [7, 'M']], style: 'boardwalk' },
};
