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
  const db = {
    v: 1,
    // Ticked in the in-game window.
    checks: { shards: { d: true, a: now - 4 * 6e4 } },
    diag: { addon: '1.6.3', toc: 16001, iface: 16001, build: '1.60.1.71346', errsFor: '1.6.3', errs: {}, features: 'checklist on, revive on (2 picks)' },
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
    game: { sv: demoSavedVariables(now), up: now - 6e5, dv: '1' },
  };
}
