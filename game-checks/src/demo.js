// Made-up progress for ?demo previews and tests: a fake character's addon file, written the way
// WoW writes SavedVariables, with times relative to `now` so some things are "today".

/** Serialize a plain object the way WoW writes SavedVariables (tabs, ["key"] = value,). */
export function toLua(v, indent = '') {
  if (v && typeof v === 'object') {
    const inner = indent + '\t';
    const rows = Object.keys(v).sort().map((k) => {
      const key = /^\d+$/.test(k) && Array.isArray(v) ? `[${Number(k) + 1}]` : `["${k}"]`;
      return `${inner}${key} = ${toLua(v[k], inner)},\n`;
    });
    return `{\n${rows.join('')}${indent}}`;
  }
  if (typeof v === 'string') return `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;
  return String(v);
}

export function demoSavedVariables(now = Date.now()) {
  const s = Math.floor(now / 1000);
  const ago = (min) => s - min * 60;
  const DAY_MS = 864e5;
  const resetStart = (t) => {
    const d = new Date(t);
    d.setUTCHours(15, 0, 0, 0);
    if (d.getTime() > t) d.setUTCDate(d.getUTCDate() - 1);
    return d.getTime();
  };
  const dayKey = (daysAgo) => new Date(resetStart(now) - daysAgo * DAY_MS).toISOString().slice(0, 10);
  const today = dayKey(0);
  const db = {
    v: 1,
    // Ticked in the in-game window (including one completed AH craft profit item).
    checks: {
      'ubrs-run': { d: true, a: now - 4 * 6e4 },
      'profit-14156': { d: true, a: now - 30 * 6e4 },
    },
    diag: {
      addon: '1.8.2',
      toc: 16001,
      iface: 16001,
      build: '1.60.1.71346',
      errsFor: '1.8.2',
      errs: {},
      features: 'checklist on, revive on (2 picks)',
      recap: {
        'Demolock - Sample': [
          {
            b: ago(150), e: ago(20), a: 7200, g: 412300, v: 9000, x: 0, l0: 60, l1: 60, deaths: 1,
            drops: [
              { n: 'Truefaith Vestments Pattern', q: 4, c: 1, g: 250000 }, { n: 'Runecloth', q: 1, c: 34, g: 61000 }, { n: 'Righteous Orb', q: 3, c: 1, g: 52000 },
            ],
            dead: [{ n: 'Crypt Fiend', w: 'Stratholme', t: ago(70) }],
            spots: [
              { n: 'Stratholme', s: 4200, g: 340000, x: 0 }, { n: "Tyr's Hand, Eastern Plaguelands", s: 2400, g: 72300, x: 0 }, { n: "Light's Hope Chapel, Eastern Plaguelands", s: 200, g: 0, x: 0 },
            ],
          },
          { b: ago(1600), e: ago(1500), a: 5400, g: 151000, v: 0, x: 0, l0: 60, l1: 60, drops: [], dead: [], spots: [] },
        ],
        'Demohunt - Sample': [
          {
            b: ago(3100), e: ago(3000), a: 5100, g: 9400, v: 3100, x: 21400, l0: 19, l1: 20, deaths: 0,
            drops: [{ n: "Raptor's End", q: 3, c: 1, g: 5200 }], dead: [],
            spots: [{ n: 'The Forgotten Pools, The Barrens', s: 3000, g: 6900, x: 14000 }, { n: 'Camp Taurajo, The Barrens', s: 1500, g: 2500, x: 7400 }],
          },
        ],
      },
      reviews: {
        n: 3, sum: 13.5,
        list: [
          { t: ago(1500), name: 'Sampletank', stars: 5, text: '5 stars', zone: 'Stratholme' },
          { t: ago(60), name: 'Samplepriest', stars: 5, text: '5/5 best cookies', zone: 'Scholomance' },
          { t: ago(55), name: 'Samplerogue', stars: 3.5, text: '3.5 stars / too many chat messages at the start', zone: 'Scholomance' },
          { t: ago(50), name: 'Samplemage', text: 'suggestion: say who needs one', zone: 'Scholomance' },
        ],
      },
      fullScan: 'ran via DBUpdate (REPLICATE_ITEM_LIST_UPDATE)',
    },
    chars: {
      'Demolock - Sample': {
        class: 'WARLOCK',
        level: 60,
        updated: ago(20),
        ev: {
          'q94265': ago(50), 'q94289': ago(49), 'q94313': ago(48), 'q94277': ago(47),
          'kill:drakkisath': ago(90), dungeon: ago(90),
          indemand: ago(60 * 26),
          'has:drakefire': ago(60 * 24 * 20), 'has:crescent': ago(60 * 24 * 9), 'spell:dreadsteed': ago(60 * 24 * 12),
        },
        profits: [
          {
            id: 'profit-15993', itemId: 15993, yield: 1, name: 'Thorium Grenade', prof: 'Engineering',
            profit: 42000, sell: 80000, cost: 34000, demand: 'High demand (~29/day, 5d)',
            ah: ['Thorium Bar 3', 'Dense Blasting Powder 3'], mats: ['Thorium Bar x3', 'Dense Blasting Powder x3'],
          },
          {
            id: 'profit-16040', itemId: 16040, yield: 3, name: 'Arcane Bomb', prof: 'Engineering',
            profit: 41000, sell: 180000, cost: 130000, demand: 'High demand (~14/day, 5d)',
            ah: ['Arcanite Bar 1', 'Thorium Bar 3'], mats: ['Arcanite Bar x1', 'Thorium Bar x3'],
          },
          {
            id: 'profit-10559', itemId: 10559, yield: 1, name: 'Mithril Tube', prof: 'Engineering',
            profit: 23200, sell: 35000, cost: 10000, demand: 'High demand (~16/day, 5d)',
            ah: ['Mithril Bar 3'], mats: ['Mithril Bar x3'],
          },
          {
            id: 'profit-10561', itemId: 10561, yield: 1, name: 'Mithril Casing', prof: 'Engineering',
            profit: 18500, sell: 30000, cost: 10000, demand: 'Active (~13/day, 5d)',
            ah: ['Mithril Bar 3'], mats: ['Mithril Bar x3'],
          },
          {
            id: 'profit-18641', itemId: 18641, yield: 2, name: 'Dense Dynamite', prof: 'Engineering',
            profit: 14500, sell: 42000, cost: 25400, demand: 'High demand (~24/day, 5d)',
            ah: ['Dense Blasting Powder 2', 'Runecloth 3'], mats: ['Dense Blasting Powder x2', 'Runecloth x3'],
          },
          {
            id: 'profit-14156', itemId: 14156, yield: 1, name: 'Runecloth Bag', prof: 'Tailoring',
            profit: 50000, sell: 100000, cost: 45000, demand: 'High demand (~21/day, 5d)',
            ah: ['Runecloth 20', 'Rugged Leather 2'], mats: ['Runecloth x20', 'Rugged Leather x2', 'Rune Thread x1'],
          },
        ],
        ahItems: {
          '15993': { a: 4, s: 2, r: 152000, c: 68000, p: 80000, uq: 1, ub: 1, d: today, n: 'Thorium Grenade' },
          '16040': { a: 2, s: 0, r: 0, c: 0, p: 60000, uq: 0, ub: 0, d: today, n: 'Arcane Bomb' },
          '14156': { a: 1, s: 3, r: 285000, c: 135000, p: 100000, uq: 0, ub: 0, d: today, n: 'Runecloth Bag' },
          '18645': { a: 2, s: 0, r: 0, c: 0, p: 50000, uq: 20, ub: 10000, d: today, n: 'Gnomish Alarm-o-Bot' },
        },
        ahDays: {
          [dayKey(6)]: { s: 180000, m: 310000, n: 4, tn: 'Mithril Tube', tp: 90000 },
          [dayKey(5)]: { s: 420000, m: 260000, n: 3, tn: 'Runecloth Bag', tp: 100000 },
          [dayKey(4)]: { s: 140000, m: 515000, n: 6, tn: 'Arcanite Converter', tp: 225000 },
          [dayKey(3)]: { s: 250000, m: 490000, n: 5, tn: 'Arcane Bomb', tp: 140000 },
          [dayKey(2)]: { s: 310000, m: 640000, n: 8, tn: 'Arcanite Converter', tp: 195000 },
          [dayKey(1)]: { s: 195000, m: 420000, n: 5, tn: 'Thorium Grenade', tp: 130000 },
          [today]:     { s: 203000, m: 437000, n: 5, tn: 'Runecloth Bag', tp: 150000 },
        },
        log: [
          { q: 94277, title: "Craftsman's Writ - Truesilver Rod", npc: 'Spigot Operator Luglunket', t: ago(47) },
          { q: 94313, title: "Craftsman's Writ - White Bandit Mask", npc: 'Vizzklick', t: ago(48) },
        ],
      },
    },
  };
  return `\nWarlockSixtyDB = ${toLua(db)}\n`;
}

export function demoTree(now = Date.now()) {
  return {
    made: now - 864e5 * 30,
    checks: { legacy: { d: true, a: now - 864e5 * 20 }, bg: { d: true, a: now - 6e5 } },
    custom: {
      m0demo0001: { t: 'Farm Major Healing Potions', s: 'weekly', a: now - 864e5 },
      m0demo0002: { t: 'Raid consumables', s: 'once', a: now - 432e5, n: 'Stock up before Hyjal.', ah: ['Major Mana Potion', 'Flask of Supreme Power'] },
    },
    logs: { m0demolog1: { t: 'kernel: made-up line 1\nkernel: made-up line 2', a: now - 36e5, n: 'A sample log' } },
    game: { sv: demoSavedVariables(now), up: now - 6e5, dv: '1' },
  };
}
