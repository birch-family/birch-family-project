// The bowlers you can pick. Pure data: src/render/guy.js builds each one from its entry here, so a
// new character is a new entry (and a portrait: node skeeball/tools/portraits.mjs).
//
// size: overall. head: head size on top of that. legs, body, arms: how long each is. wide: chest and shoulders.
// top: which painting wraps the chest (paintTop in render/art.js). sleeve: short, long or wide.

export const CHARACTERS = [
  {
    id: 'ace', name: 'Ace', line: 'League champ since forever',
    size: 1.02, head: 1.46, legs: 0.88, body: 0.94, arms: 0.95, wide: 1, skin: '#eab088', hair: '#3a231a', style: 'short', cap: '#d8434f', iris: '#5b3a1e', brow: 0.1, stubble: 0.35,
    top: 'bowling', main: '#14807d', trim: '#f3e6cb', accent: '#d8434f', sleeve: 'short', collar: 'open',
    pants: '#2c4268', turnup: '#7f97bb', shoe: ['#b92f42', '#f1e6d2', '#c79a62'],
  },
  {
    id: 'milo', name: 'Milo', line: 'Rolls first, thinks later',
    size: 0.98, head: 1.74, legs: 0.72, body: 0.76, arms: 0.8, wide: 0.86, skin: '#f8c6a2', hair: '#5a3420', style: 'hooded', iris: '#7a4a1c', brow: 0.05, freckles: true,
    top: 'hoodie', main: '#5cc46a', trim: '#fff1d6', accent: '#ffb52e', sleeve: 'long', cuff: '#3f9a50', collar: 'hood',
    pants: '#4a5166', turnup: null, shoe: ['#ffb52e', '#fff1d6', '#f4f0e6'],
  },
  {
    id: 'suki', name: 'Suki', line: 'Never spills her lemonade',
    size: 0.98, head: 1.66, legs: 0.82, body: 0.76, arms: 0.82, wide: 0.78, skin: '#fccdae', hair: '#c2307e', hairTip: '#7b3fe0', style: 'ponytail', iris: '#6a3fb8', brow: 0.16, lashes: true,
    top: 'waves', main: '#22305f', trim: '#ff8a5c', accent: '#ffc94a', sleeve: 'wide', cuff: '#ff8a5c', collar: 'wrap', sash: '#ffc94a', band: '#fff1d6',
    pants: '#5570c4', turnup: null, shoe: ['#ff8a5c', '#22305f', '#fff1d6'],
  },
  {
    id: 'volt', name: 'Volt', line: 'Wins every staring contest',
    size: 0.98, head: 1.7, legs: 0.72, body: 0.76, arms: 0.8, wide: 0.9, skin: '#d69a6b', hair: '#ffd93b', style: 'spikes', iris: '#1fa3c9', brow: 0.42, marks: '#2ad4e8',
    top: 'bolt', main: '#3a3f73', trim: '#ffd93b', accent: '#2ad4e8', sleeve: 'short', collar: 'wrap', sash: '#2ad4e8', wraps: '#efe6d8',
    pants: '#23264a', turnup: null, baggy: 1.16, boots: '#5a3a2c', shoe: ['#5a3a2c', '#6d4835', '#2f1f1a'],
  },
  {
    id: 'jet', name: 'Jet', line: 'Built the cape. And the wind',
    size: 0.98, head: 1.74, legs: 0.72, body: 0.76, arms: 0.8, wide: 0.88, skin: '#a26d4c', hair: '#23161a', style: 'swoop', iris: '#3f9c5a', brow: 0, goggles: '#ffb52e',
    top: 'explorer', main: '#e9ddc4', trim: '#8a4b2a', accent: '#3f8f8a', sleeve: 'long', sleeveColor: '#e9ddc4', cuff: '#8a4b2a', collar: 'scarf', scarf: '#3f8f8a', cape: '#c43a3f', sash: '#8a4b2a',
    pants: '#3d5a80', turnup: null, boots: '#a5602f', gloves: '#8a4b2a', shoe: ['#8a4b2a', '#a5602f', '#3a2418'],
  },
];

/** The entry for an id, or the first one if it isn't there (an old save, say). */
export const characterFor = (id) => CHARACTERS.find((c) => c.id === id) || CHARACTERS[0];
