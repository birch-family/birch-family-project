// Dice expressions like "1d20+6", "2d6", "d10 + 3", "1d4-1" or a plain number.
// Pure: no DOM. Used by the GM console, the player phones and the tests.

const TERM = /^([+-]?)\s*(?:(\d*)d(\d+)|(\d+))$/i;

/** Parse a dice expression into { dice: [{ count, sides }], mod }. Throws on nonsense. */
export function parseDice(expr) {
  const text = String(expr ?? '').replace(/\s+/g, '').toLowerCase();
  if (!text) throw new Error('empty dice expression');
  const parts = text.match(/[+-]?[^+-]+/g) || [];
  if (parts.join('') !== text) throw new Error(`can't read dice "${expr}"`);
  const dice = [];
  let mod = 0;
  for (const part of parts) {
    const m = part.match(TERM);
    if (!m) throw new Error(`can't read dice "${expr}"`);
    const sign = m[1] === '-' ? -1 : 1;
    if (m[3] !== undefined) {
      const count = m[2] === '' ? 1 : Number(m[2]);
      const sides = Number(m[3]);
      if (sign < 0) throw new Error(`subtracting dice isn't supported ("${expr}")`);
      if (count < 1 || count > 20) throw new Error(`roll between 1 and 20 dice ("${expr}")`);
      if (sides < 2 || sides > 100) throw new Error(`dice need 2 to 100 sides ("${expr}")`);
      const same = dice.find((d) => d.sides === sides);
      if (same) same.count += count;
      else dice.push({ count, sides });
    } else {
      mod += sign * Number(m[4]);
    }
  }
  return { dice, mod };
}

/** "1d20+6" style text for a parsed spec (biggest dice first). */
export function formatDice(spec) {
  const dice = [...spec.dice].sort((a, b) => b.sides - a.sides).map((d) => `${d.count}d${d.sides}`).join('+');
  const mod = spec.mod ? `${spec.mod > 0 ? '+' : '-'}${Math.abs(spec.mod)}` : '';
  return (dice || String(spec.mod)) + (dice ? mod : '');
}

/** Add a flat modifier to an expression: withMod('1d20', 6) → '1d20+6'. */
export function withMod(expr, mod) {
  const spec = parseDice(expr);
  return formatDice({ dice: spec.dice, mod: spec.mod + (Number(mod) || 0) });
}

/** One entry per physical die, in the order a player would read them: [{ sides }, …]. */
export function dieList(spec) {
  const out = [];
  for (const d of [...spec.dice].sort((a, b) => b.sides - a.sides)) for (let i = 0; i < d.count; i += 1) out.push({ sides: d.sides });
  return out;
}

/** A fair whole number from 1 to `sides` (rejection sampling, so no die face is favored). */
export function secureRandomInt(sides) {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / sides) * sides;
  for (;;) {
    globalThis.crypto.getRandomValues(buf);
    if (buf[0] < limit) return (buf[0] % sides) + 1;
  }
}

/** Roll every die. `rng(sides)` returns 1..sides (injectable for tests). */
export function rollDice(spec, rng = secureRandomInt) {
  const values = dieList(spec).map((d) => rng(d.sides));
  return scoreFaces(spec, values);
}

/**
 * Score dice the player rolled by hand: `values` has one face per die, in dieList order.
 * Throws if a face is impossible (e.g. 21 on a d20) so a mistyped number never reaches the GM.
 */
export function scoreFaces(spec, values) {
  const list = dieList(spec);
  if (!Array.isArray(values) || values.length !== list.length) throw new Error(`expected ${list.length} dice, got ${values?.length ?? 0}`);
  const faces = list.map((d, i) => {
    const v = Number(values[i]);
    if (!Number.isInteger(v) || v < 1 || v > d.sides) throw new Error(`a d${d.sides} can't show ${values[i]}`);
    return { sides: d.sides, value: v };
  });
  const total = faces.reduce((s, f) => s + f.value, 0) + spec.mod;
  return { faces, mod: spec.mod, total, natural: naturalOf(faces) };
}

/** 'max' / 'min' when a single d20 lands on 20 / 1 (for the show, not a rule), else null. */
export function naturalOf(faces) {
  if (faces.length !== 1 || faces[0].sides !== 20) return null;
  if (faces[0].value === 20) return 'max';
  if (faces[0].value === 1) return 'min';
  return null;
}
