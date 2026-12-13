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
    diag: { addon: '1.2.0', toc: 16001, iface: 16001, build: '1.60.1.71346', errsFor: '1.2.0', errs: {}, features: 'checklist on, revive on (2 picks)' },
    chars: {
      'Demolock - Sample': {
        class: 'WARLOCK',
        level: 60,
        updated: ago(20),
        ev: {
          'q94265': ago(50), 'q94289': ago(49), 'q94313': ago(48), 'q94277': ago(47),
          'q94319': ago(30), 'q94337': ago(29),
          'kill:drakkisath': ago(90), dungeon: ago(90),
          indemand: ago(60 * 26),
          'has:drakefire': ago(60 * 24 * 20), 'has:crescent': ago(60 * 24 * 9), 'spell:dreadsteed': ago(60 * 24 * 12),
        },
        log: [
          { q: 94337, title: "Craftsman's Writ - Gnomish Alarm-O-Bot", npc: 'Hastings', t: ago(29) },
          { q: 94319, title: "Craftsman's Writ - Draught of Detect Demon", npc: 'Hastings', t: ago(30) },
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
    custom: { m0demo0001: { t: 'Farm Major Healing Potions', s: 'weekly', a: now - 864e5 } },
    game: { sv: demoSavedVariables(now), up: now - 6e5, dv: '1' },
  };
}
