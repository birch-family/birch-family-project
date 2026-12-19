// How long the TV takes to show a fight's moments, and what a roll's slow tally says, step by
// step (pure: no DOM). The TV's fight show (fightshow.js) plays from these numbers, and the game
// (state.js) uses the same numbers to note when the TV will be done (`showUntil`), so autopilot
// waits for the show instead of racing ahead of it.
//
// The GM picks the pace on the Setup tab: 🐢 Slow-mo (every die and bonus one at a time, the
// default), ▶ Normal, ⏩ Quick.

export const FIGHT_PACES = [
  { id: 'slow', label: '🐢 Slow-mo', speed: 1, text: 'Every die, bonus and result lands one at a time.' },
  { id: 'normal', label: '▶ Normal', speed: 1.6, text: 'The same show, a bit quicker.' },
  { id: 'quick', label: '⏩ Quick', speed: 2.6, text: 'Short and snappy, for a long fight.' },
];
export const DEFAULT_PACE = 'slow';
export const paceSpeed = (id) => (FIGHT_PACES.find((p) => p.id === id) || FIGHT_PACES[0]).speed;

/** One step of a roll's tally, at speed 1 (slow-mo). */
export const STEP_MS = 750;
/** The dice in the air before the first step, at speed 1 (one die; each extra adds DIE_MS). */
export const DICE_MS = 2400;
export const DIE_MS = 260;
/** How long the finished tally stays up before the next moment. */
export const HOLD_MS = 1300;

/** How long each kind of moment takes, at speed 1. A roll is worked out from its tally. */
export const MOMENT_MS = {
  encounter: 5200,
  boss: 6500,
  declare: 2300,
  moved: 1600,
  degree: 1500,
  hit: 2400,
  miss: 2400,
  evaded: 2400,
  damage: 2600,
  heal: 1700,
  down: 2800,
  intervened: 1500,
  phase: 1300,
  'encounter-end': 3200,
};

const FIGHT_ROLLS = new Set(['to-hit', 'evade', 'damage', 'intervene']);
const sign = (n) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);

/** The number a roll needs to reach (its Difficulty, or the Evade it's aiming at), or null. */
export const needOf = (f) => (f.purpose !== 'damage' && f.purpose !== 'intervene' && Number.isFinite(f.need) ? f.need : null);

/**
 * Whether a roll was enough, or null if it isn't measured against anything: what the game said
 * (`made`), else worked out from the number it needed (a natural 20 always makes it, a natural 1
 * never does).
 */
export function madeOf(f, total = f.total) {
  if (typeof f.made === 'boolean' && (f.purpose === 'to-hit' || f.purpose === 'evade' || needOf(f) !== null)) return f.made;
  const need = needOf(f);
  if (need === null || !Number.isFinite(total)) return null;
  if (f.natural === 'max') return true;
  if (f.natural === 'min') return false;
  return total >= need;
}

/**
 * A roll's tally, one line at a time: the dice, then each bonus, then the total, then what it
 * needed and whether it got there (when it was measured against a number). `value` is the
 * running total after the step.
 * @param {object} f a 'roll' fx
 * @returns {{ key: string, label: string, text: string, value: number, ok?: boolean, big?: boolean }[]}
 */
export function tallySteps(f) {
  const faces = f.faces || [];
  const steps = [];
  let value;
  if (f.kept !== null && f.kept !== undefined && faces.length > 1) {
    value = faces[f.kept].value;
    const high = faces[f.kept].value >= Math.max(...faces.map((x) => x.value));
    steps.push({ key: 'keep', label: high ? 'Advantage: the higher die counts' : 'Disadvantage: the lower die counts', text: `${faces.map((x) => x.value).join(' & ')} → ${value}`, value });
  } else if (faces.length === 1) {
    value = faces[0].value;
    steps.push({ key: 'natural', label: f.natural === 'max' ? `Natural ${value}!` : f.natural === 'min' ? 'Natural 1…' : `The d${faces[0].sides}`, text: String(value), value, big: !!f.natural });
  } else if (faces.length > 1) {
    value = faces.reduce((n, x) => n + x.value, 0);
    steps.push({ key: 'dice', label: 'The dice', text: `${faces.map((x) => x.value).join(' + ')} = ${value}`, value });
  } else value = 0;
  if (f.mod) {
    value += f.mod;
    const what = { 'to-hit': 'attack', evade: 'Evade', damage: 'damage', intervene: 'help' }[f.purpose];
    steps.push({ key: 'mod', label: f.mod > 0 ? `${what ? `${what[0].toUpperCase()}${what.slice(1)} bonus` : 'Bonus'}` : 'Penalty', text: sign(f.mod), value });
  }
  for (const b of f.bonuses || []) {
    if (!b.value) continue;
    value += b.value;
    steps.push({ key: 'bonus', label: b.label || 'Bonus', text: sign(b.value), value });
  }
  const total = Number.isFinite(f.total) ? f.total : value;
  if (steps.length > 1 || total !== value) steps.push({ key: 'total', label: f.purpose === 'damage' ? 'Damage' : 'Total', text: String(total), value: total, big: true });
  else if (f.purpose === 'damage') steps[steps.length - 1] = { ...steps[steps.length - 1], label: 'Damage', big: true };
  const target = madeOf(f, total);
  if (target !== null) {
    // the number it needed, so the table can check the verdict for itself
    const need = needOf(f);
    // short, to fit the tally's column: the line above it already says who it's aimed at
    const label = need === null ? (f.purpose === 'to-hit' ? `To hit${f.vs ? ` ${f.vs}` : ''}` : f.purpose === 'evade' ? `To dodge${f.vs ? ` ${f.vs}` : ''}` : 'Needed') : `Needs ${need}`;
    let text = target ? 'Enough!' : 'Not enough';
    if (need !== null) {
      const plain = total >= need;
      // a natural 20 always works and a natural 1 never does, whatever the total says
      if (plain !== target) text = target ? 'Natural 20 ✓' : 'Natural 1 ✗';
      else text = `${total} ${plain ? '≥' : '<'} ${need} ${target ? '✓' : '✗'}`;
    }
    steps.push({ key: 'target', label, text, value: total, ok: target });
  }
  return steps;
}

/**
 * What a roll is about, in one line the whole table can follow: who's acting on whom, and what
 * the roll decides. `name(id)` turns a token id into a name.
 */
export function stakesOf(f, name = () => '') {
  const target = f.vs || name(f.targetId) || '';
  const attacker = name(f.attackerId) || '';
  const need = needOf(f);
  const enough = need === null ? 'enough' : `${need} or more`;
  if (f.purpose === 'to-hit') return { from: f.name, to: target, text: `${f.name} attacks ${target || 'the target'}: ${enough} and it's a hit, then damage` };
  if (f.purpose === 'evade') return { from: attacker || target, to: f.name, text: `${f.name} tries to dodge ${attacker || target || 'the attack'}: ${enough} and it misses` };
  if (f.purpose === 'check' && need !== null) return { from: f.name, to: '', text: `${f.name} needs ${need} or more` };
  if (f.purpose === 'damage') return { from: attacker || f.name, to: name(f.targetId), text: `How hard it hits ${name(f.targetId) || 'them'}: armor soaks some` };
  if (f.purpose === 'intervene') return { from: f.name, to: '', text: `${f.name} jumps in: this adds to their roll` };
  return { from: f.name, to: '', text: '' };
}

/** The big word a fight moment ends on: HIT!, MISS, DODGED… or a check's degree. */
export function verdictOf(f) {
  if (f.kind === 'hit') return { text: f.degree === 'crit' ? 'CRITICAL HIT!' : f.degree === 'amazing' ? 'AMAZING HIT!' : 'HIT!', tone: 'good' };
  if (f.kind === 'miss') return { text: f.degree === 'fumble' ? 'CRITICAL FAIL' : f.degree === 'major' ? 'MISSED BADLY' : 'MISS', tone: 'bad' };
  if (f.kind === 'evaded') return { text: f.half ? 'HALF DAMAGE' : 'DODGED!', tone: 'good' };
  if (f.kind === 'degree') return { text: String(f.name || '').toUpperCase(), tone: f.success ? 'good' : 'bad' };
  return null;
}

/** How long the dice and tally of one roll take, at speed 1. */
export function rollMs(f) {
  const dice = Math.max(1, (f.faces || []).length);
  return DICE_MS + (dice - 1) * DIE_MS + tallySteps(f).length * STEP_MS + HOLD_MS;
}

/** Which moments the TV plays as part of the fight show. */
export function showsInFight(f) {
  if (f.kind === 'roll') return FIGHT_ROLLS.has(f.purpose) || f.purpose === 'check';
  if (f.kind === 'phase') return !f.quiet;
  // a fight roll's hit, miss or dodge has its own moment; a check's degree is the verdict
  if (f.kind === 'degree') return f.purpose !== 'to-hit' && f.purpose !== 'evade' && f.purpose !== 'damage';
  // a blow armor soaked completely still gets its moment ("armor soaked it all")
  if (f.kind === 'damage') return f.amount > 0 || f.rolled > 0;
  return f.kind in MOMENT_MS;
}

/** The most the game waits on the TV at once (ms): past this the TV's show is behind and hurries. */
export function showCapMs(pace = DEFAULT_PACE) { return Math.round(SHOW_CAP_MS / paceSpeed(pace)); }
const SHOW_CAP_MS = 18000;

/**
 * How long the TV takes to show these moments at this pace (ms). Moments it doesn't play add
 * nothing.
 */
export function showMs(fx, pace = DEFAULT_PACE) {
  let ms = 0;
  for (const f of fx || []) {
    if (!showsInFight(f)) continue;
    ms += (f.kind === 'roll' ? rollMs(f) : MOMENT_MS[f.kind] || 0) / momentSpeed(f, pace);
  }
  return Math.round(ms);
}

/**
 * How fast one moment plays: the pace, except that in Slow-mo a roll nobody at the table made (a
 * companion's or a monster's, rolled by the GM or autopilot) plays at Normal speed. The players'
 * own rolls keep the full slow motion; everyone else's don't keep them waiting.
 */
export function momentSpeed(f, pace = DEFAULT_PACE) {
  const sp = paceSpeed(pace);
  return f?.kind === 'roll' && !f.byPlayer ? Math.max(sp, OTHERS_SPEED) : sp;
}
const OTHERS_SPEED = 1.6;

const BABOON_RE = /\b(baboon|kong|ape|chimp|gorilla|monkey)s?\b/i;

/** Which sound plays when someone goes down: primate shriek + gory splat + fanfare for baboons/apes,
 *  gory splat + fanfare for other monsters, and the ominous drop for a downed crawler. */
export function downSound(f) {
  if (!f?.monster) return 'down';
  return BABOON_RE.test(String(f.name || '')) ? 'baboon-kill' : 'monster-kill';
}
