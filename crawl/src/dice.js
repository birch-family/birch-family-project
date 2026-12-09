// Dice expressions like "1d20+6", "2d6", "d10 + 3", "1d4-1", a plain number, or
// "2d20kh1+5" / "2d20kl1+5" (roll two, keep the higher / lower: Advantage / Disadvantage).
// Pure: no DOM. Used by the GM console, the player phones and the tests.

const TERM = /^([+-]?)\s*(?:(\d*)d(\d+)(k[hl]1)?|(\d+))$/i;

/** Parse a dice expression into { dice: [{ count, sides }], mod, keep: 'high' | 'low' | null }. Throws on nonsense. */
export function parseDice(expr) {
  const text = String(expr ?? '').replace(/\s+/g, '').toLowerCase();
  if (!text) throw new Error('empty dice expression');
  const parts = text.match(/[+-]?[^+-]+/g) || [];
  if (parts.join('') !== text) throw new Error(`can't read dice "${expr}"`);
  const dice = [];
  let mod = 0;
  let keep = null;
  for (const part of parts) {
    const m = part.match(TERM);
    if (!m) throw new Error(`can't read dice "${expr}"`);
    const sign = m[1] === '-' ? -1 : 1;
    if (m[3] !== undefined) {
      const count = m[2] === '' ? 1 : Number(m[2]);
      const sides = Number(m[3]);
      if (sign < 0) throw new Error(`subtracting dice isn't supported ("${expr}")`);
      if (count < 1 || count > 40) throw new Error(`roll between 1 and 40 dice ("${expr}")`);
      if (sides < 2 || sides > 100) throw new Error(`dice need 2 to 100 sides ("${expr}")`);
      if (m[4]) {
        if (keep || dice.length || count < 2) throw new Error(`keep-one needs a single group of 2+ dice ("${expr}")`);
        keep = m[4][1] === 'h' ? 'high' : 'low';
        dice.push({ count, sides });
        continue;
      }
      if (keep) throw new Error(`keep-one needs a single group of dice ("${expr}")`);
      const same = dice.find((d) => d.sides === sides);
      if (same) same.count += count;
      else dice.push({ count, sides });
    } else {
      mod += sign * Number(m[5]);
    }
  }
  return { dice, mod, keep };
}

/** "1d20+6" style text for a parsed spec (biggest dice first). */
export function formatDice(spec) {
  const keepTxt = spec.keep === 'high' ? 'kh1' : spec.keep === 'low' ? 'kl1' : '';
  const dice = [...spec.dice].sort((a, b) => b.sides - a.sides).map((d) => `${d.count}d${d.sides}${keepTxt}`).join('+');
  const mod = spec.mod ? `${spec.mod > 0 ? '+' : '-'}${Math.abs(spec.mod)}` : '';
  return (dice || String(spec.mod)) + (dice ? mod : '');
}

/** Add a flat modifier to an expression: withMod('1d20', 6) → '1d20+6'. */
export function withMod(expr, mod) {
  const spec = parseDice(expr);
  return formatDice({ ...spec, mod: spec.mod + (Number(mod) || 0) });
}

/**
 * Advantage / Disadvantage on a single-d20 roll: 'adv' → roll 2d20 keep the higher, 'dis' → keep the lower.
 * Anything else (or an expression that isn't one d20) comes back unchanged.
 */
export function withAdvantage(expr, adv) {
  if (adv !== 'adv' && adv !== 'dis') return expr;
  const spec = parseDice(expr);
  if (spec.keep || spec.dice.length !== 1 || spec.dice[0].count !== 1 || spec.dice[0].sides !== 20) return expr;
  return formatDice({ dice: [{ count: 2, sides: 20 }], mod: spec.mod, keep: adv === 'adv' ? 'high' : 'low' });
}

/** Critical-hit damage: twice as many base dice, same modifier ("1d10+3" → "2d10+3"). */
export function doubleDice(expr) {
  const spec = parseDice(expr);
  return formatDice({ ...spec, dice: spec.dice.map((d) => ({ ...d, count: d.count * 2 })) });
}

/** One entry per physical die, in the order a player would read them: [{ sides }, …]. */
export function dieList(spec) {
  const out = [];
  for (const d of [...spec.dice].sort((a, b) => b.sides - a.sides)) for (let i = 0; i < d.count; i += 1) out.push({ sides: d.sides });
  return out;
}

/** True when the roll has a d20 that can come up a natural 20 or 1 (one d20, or a keep-one pair). */
export function hasD20(expr) {
  try {
    const s = parseDice(expr);
    return s.dice.length === 1 && s.dice[0].sides === 20 && (s.dice[0].count === 1 || !!s.keep);
  } catch { return false; }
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
 * With keep-one, `kept` is the index of the die that counts.
 */
export function scoreFaces(spec, values) {
  const list = dieList(spec);
  if (!Array.isArray(values) || values.length !== list.length) throw new Error(`expected ${list.length} dice, got ${values?.length ?? 0}`);
  const faces = list.map((d, i) => {
    const v = Number(values[i]);
    if (!Number.isInteger(v) || v < 1 || v > d.sides) throw new Error(`a d${d.sides} can't show ${values[i]}`);
    return { sides: d.sides, value: v };
  });
  let kept = null;
  let dieTotal;
  if (spec.keep) {
    kept = 0;
    faces.forEach((f, i) => { if (spec.keep === 'high' ? f.value > faces[kept].value : f.value < faces[kept].value) kept = i; });
    dieTotal = faces[kept].value;
  } else {
    dieTotal = faces.reduce((s, f) => s + f.value, 0);
  }
  const counted = kept === null ? faces : [faces[kept]];
  return { faces, kept, keep: spec.keep || null, mod: spec.mod, total: dieTotal + spec.mod, natural: naturalOf(counted) };
}

/** 'max' / 'min' when the d20 that counts lands on 20 / 1, else null. */
export function naturalOf(faces) {
  if (faces.length !== 1 || faces[0].sides !== 20) return null;
  if (faces[0].value === 20) return 'max';
  if (faces[0].value === 1) return 'min';
  return null;
}
