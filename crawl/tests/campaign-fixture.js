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
  styles: [
    { id: 'slap', skill: 'Slapfighting', name: 'Slapfighting', die: '1d2', hit: 'dex', dmg: 'str', damageType: 'Bludgeoning', effect: { name: 'Big Slap', notes: 'Add a rank damage die.' }, loot: ['bronze-weapon-box'] },
  ],
  spells: [
    { id: 'zap', skill: 'Static Zap', name: 'Static Zap', die: '1d6', stat: 'int', damageType: 'Shock', range: 30, mana: 1, needs: { int: 4 }, items: [{ itemId: 'blue-soda', qty: 3 }] },
  ],
  grants: [{ name: 'Patch Up', rank: 1, type: 'Passive', notes: 'Self only.' }, { itemId: 'patch-up-spell', qty: 1 }],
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

const sheet = (id, name) => ({
  id, name, race: 'Human', pronouns: 'they/them', level: 1, crawlerNumber: '2,000,001', floor: 1,
  stats: Object.fromEntries(['str', 'int', 'con', 'dex', 'cha'].map((k) => [k, { enhanced: 4, unenhanced: 4, mod: 2 }])),
  health: { max: 20, boxes: 10 }, evade: 2, armor: 0, move: 20, step: 10, aiFavor: 1, size: 'Medium (4)', mana: { max: 4 },
  attacks: [{ name: 'Scrapping', rank: 3, statMod: 2, damage: '1d4+2', effects: 'Bludgeoning damage' }],
  inventory: [{ itemId: 'flashlight', qty: 1 }],
  skills: [{ name: 'Perception', rank: 1, stat: 'int', type: 'Unopposed' }],
});

/** A small campaign pack (crawl-pack/2) around TABLES, for the Session Zero tests. */
export const campaignPack = () => ({
  format: 'crawl-pack/2',
  kind: 'campaign',
  id: 'test-campaign',
  title: 'Test Campaign',
  crawlers: [],
  items: ['frying-pan', 'sling', 'blue-soda', 'patch-up-spell', 'flashlight', 'trail-mix', 'rusty-fork'].map((id) => ({ id, name: id, kind: 'misc', text: '' })),
  lootBoxes: [{ id: 'bronze-weapon-box', name: 'Bronze Weapon Box', tier: 'bronze', items: [{ itemId: 'rusty-fork', qty: 1 }] }],
  scenes: [
    { id: 'announce', title: 'The Announcement', readAloud: ['Attention, everyone.', 'The doors open soon.'] },
    { id: 'stairs', title: 'The Stairs', readAloud: ['A staircase goes down.'] },
  ],
  campaign: {
    floor: 1,
    blurb: 'A test.',
    builder: { tables: TABLES },
    pregens: [sheet('pat', 'Pat Ready'), sheet('sam', 'Sam Ready')],
    safety: { warning: 'Grim stuff ahead.', veils: [{ id: 'spiders', label: 'Spiders' }, { id: 'gore', label: 'Gore' }] },
    opening: {
      announceScene: 'announce',
      countdown: 18,
      stairsScene: 'stairs',
      door: { id: 'door', kind: 'risk', question: 'Go in?', options: [{ id: 'in', label: 'Go in' }, { id: 'wait', label: 'Wait' }], teaser: { title: 'To be continued' } },
    },
  },
});
