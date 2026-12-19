// Synthetic campaign tables for the campaign-layer tests. Made-up names only: the real
// tables live in the private, sealed campaign pack.

const opt = (id, name, skills) => ({ id, name, skills: skills.map(([n, stat]) => ({ name: n, stat })) });

export const TABLES = {
  backgrounds: {
    human: [
      { id: 'early', label: 'early years', rank: 1, pick: 2, options: [
        opt('paper-route', 'Paper Route Kid', [['Running', 'dex'], ['Perception', 'int'], ['Climbing', 'str']]),
        opt('chess-club', 'Chess Club', [['Tactics', 'int'], ['Perception', 'int'], ['Bluffing', 'cha']]),
      ] },
      { id: 'teens', label: 'teen years', rank: 1, pick: 2, options: [
        opt('band-camp', 'Band Camp', [['Performance', 'cha'], ['Endurance', 'con'], ['Bluffing', 'cha']]),
      ] },
      { id: 'job', label: 'job', rank: 3, pick: 2, options: [
        opt('night-guard', 'Night Guard', [['Perception', 'int'], ['Sling', 'dex'], ['Endurance', 'con']]),
        opt('baker', 'Baker', [['Repair', 'int'], ['Endurance', 'con'], ['Haggling', 'cha']]),
      ] },
      { id: 'pastime', label: 'pastime', rank: 2, pick: 2, options: [
        opt('kayaking', 'Kayaking', [['Swimming', 'str'], ['Climbing', 'str'], ['Endurance', 'con']]),
      ] },
    ],
    animal: [
      { id: 'pup', label: 'puppyhood', rank: 1, pick: 2, options: [opt('barn', 'Barn Born', [['Sniffing', 'int'], ['Running', 'dex'], ['Hiding', 'dex']])] },
    ],
  },
  skills: {
    Perception: { type: 'Unopposed' },
    Bluffing: { type: 'Opposed' },
    Endurance: { type: 'Unopposed' },
    Sling: { type: 'Evade' },
  },
  unarmed: {
    human: { skill: 'Scrapping', name: 'Scrapping', die: '1d4', stat: 'str', damageType: 'Bludgeoning' },
    animal: { skill: 'Nip', name: 'Nip', die: '1d4', stat: 'str', damageType: 'Piercing' },
  },
  weapons: [
    { id: 'pan', skill: 'Pan', name: 'Frying Pan (Pan)', die: '1d6', stat: 'str', damageType: 'Bludgeoning', items: [{ itemId: 'frying-pan', equipped: true }] },
    { id: 'sling', skill: 'Sling', name: 'Sling', die: '1d4', stat: 'dex', damageType: 'Bludgeoning', range: 60, items: [{ itemId: 'sling', equipped: true }] },
  ],
  spells: [
    { id: 'zap', skill: 'Static Zap', name: 'Static Zap', die: '1d6', stat: 'int', damageType: 'Shock', range: 30, mana: 1, needs: { int: 4 }, items: [{ itemId: 'blue-soda', qty: 3 }] },
  ],
  grants: [{ name: 'Patch Up', rank: 1, type: 'Passive', notes: 'Self only.' }],
  personal: {
    trauma: ['Lost in a corn maze'],
    looseEnd: ['Left the oven on'],
    regret: ['Never learned to whistle'],
  },
  kits: [
    { id: 'camper', name: 'Camper', items: [{ itemId: 'flashlight', qty: 1 }, { itemId: 'trail-mix', qty: 2 }] },
  ],
};

/** A finished human draft. */
export const draft = (over = {}) => ({
  name: 'Pat Example',
  pronouns: 'they/them',
  crawlerNumber: '1,234,567',
  kind: 'human',
  backgrounds: {
    early: { option: 'paper-route', skills: ['Running', 'Perception'] },
    teens: { option: 'band-camp', skills: ['Performance', 'Endurance'] },
    job: { option: 'baker', skills: ['Repair', 'Endurance'] },
    pastime: { option: 'kayaking', skills: ['Swimming', 'Climbing'] },
  },
  combat: { id: 'pan' },
  stats: { method: 'array', values: { str: 5, int: 3, con: 6, dex: 4, cha: 2 } },
  personal: { trauma: 'Lost in a corn maze', looseEnd: 'Left the oven on', regret: 'Never learned to whistle' },
  kit: 'camper',
  ...over,
});

export const WORLD = {
  clocks: [
    { id: 'hunt', label: 'The hunter closes in', segments: 4, tickEvery: 6, onFill: [{ flag: 'hunterArrives' }, { encounter: 'hunter' }] },
    { id: 'secret', label: 'Rumors', segments: 2, visible: false },
  ],
  factions: [{ id: 'gnomes' }, { id: 'rats', start: -1 }],
};

export const STORYLETS = [
  { id: 'gate', where: 'town', weight: 1, read: 'A locked gate.', options: [
    { id: 'pick', label: 'Pick the lock', cost: { hours: 0.25 }, check: { skill: ['Lockpicking'], type: 'unopposed' },
      outcomes: { success: [{ flag: 'gateOpen' }], fail: [{ clock: 'hunt', add: 1 }], majorFail: [{ flag: 'lockJammed' }] } },
    { id: 'smash', label: 'Smash it', effects: [{ ledger: 'loud' }], outcomes: { success: [{ flag: 'gateOpen' }] } },
    { id: 'bribe', label: 'Bribe the gnome', when: { factions: { gnomes: [1, 2] } }, effects: [{ gold: -5 }, { flag: 'gateOpen' }] },
    { id: 'cruel', label: 'Something cruel', dark: true, effects: [{ ledger: 'cruel' }, { faction: 'gnomes', add: -2 }] },
  ] },
  { id: 'market', where: 'town/market', weight: 3, when: { flags: ['gateOpen'] }, options: [] },
  { id: 'one-time', where: '*', once: true, weight: 1, options: [] },
  { id: 'late', where: 'town', when: { hour: [100, null] }, options: [] },
  { id: 'rats-angry', where: 'town', when: { factions: { rats: [null, -1] }, notFlags: ['ratsPaid'] }, options: [] },
];
