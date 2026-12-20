// The TV's roll show for every roll outside a fight (a story card's check, a chase leg, a CON
// save, a trap's damage): the same 3D dice and slow tally the fight show plays in the arena
// (fightshow.js), over whatever the TV is showing, one roll at a time. The table watches the dice
// land, the bonuses count up, then the verdict, and knows what the roll was for.
//
// Timers only (setTimeout); the dice tray draws only while dice move (dice3d.js).

import { h, fill } from './ui.js';
import { play } from './sound.js';
import { tallySteps, verdictOf, rollMs, momentSpeed, DICE_MS, DIE_MS, STEP_MS } from './showtime.js';
import { CRAWLER_COLORS } from './boardview.js';

const WHY = { 'to-hit': '🎯 To hit', evade: '🛡️ Evade', damage: '💥 Damage', check: '🎲 Check', intervene: '🤝 Intervene', build: '🛠️ Making a crawler' };

/**
 * @param {HTMLElement} layer the stage overlay (gets the arena-hud classes, so it looks the same)
 * @param {{ getView: () => object, makeTray?: (el: HTMLElement) => ({ roll: (dice) => void, clear?: () => void } | null), onBusy?: (on: boolean) => void }} o
 *   onBusy: true as a roll starts, false once the last one (and its verdict) is over: the TV moves
 *   the story card out of the way meanwhile, so the tally never lands on top of its text
 */
export function createRollShow(layer, { getView, makeTray = () => null, onBusy = () => {} }) {
  layer.classList.add('arena-hud', 'roll-hud');
  const shade = h('div', { class: 'rh-shade' });
  const trayEl = h('div', { class: 'rh-tray' });
  const tally = h('div', { class: 'ah-tally' });
  const verdict = h('div', { class: 'ah-verdict', role: 'status' });
  layer.append(shade, trayEl, tally, verdict);
  let tray = null; // made the first time a roll plays (WebGL only when it’s needed)
  const queue = [];
  const seen = new Set();
  let busy = false;
  let showing = false; // between the first roll of a run and the end of the last
  let endTimer = null;
  // each roll and verdict on screen has a number: a timer left over from an earlier one never
  // hides or clears the one showing now
  let rollNo = 0;
  let verdictNo = 0;
  // a verdict comes a moment after its roll (its own event): the card stays back that long, so it
  // doesn't pop up in between
  const LINGER_MS = 3000;
  const CARD_FADE_MS = 350; // style.css .tv-card's opacity transition, and a beat
  const later = (ms, fn) => setTimeout(fn, ms);

  // `content` replaces what's inside; with none (the shade, the dice tray) the element keeps its
  // children: the tray's canvas lives in there
  function show(el, cls, ...content) {
    el.className = `${el.className.split(' ')[0]} ${cls}`.trim();
    if (content.length) fill(el, ...content);
    el.classList.remove('on');
    requestAnimationFrame(() => el.classList.add('on'));
  }
  const hide = (el) => el.classList.remove('on');
  const colorOf = (f) => {
    const i = getView()?.crawlers.findIndex((c) => c.id === f.crawlerId) ?? -1;
    return i >= 0 ? CRAWLER_COLORS[i % CRAWLER_COLORS.length] : '#d6262b';
  };

  function playRoll(f, hurry = 1) {
    const sp = momentSpeed(f, getView()?.fight?.pace) * hurry;
    const mine = ++rollNo;
    if (!tray) tray = makeTray(trayEl); // null until the dice module has loaded (then the tally plays alone)
    const steps = tallySteps(f);
    show(shade, '');
    if (tray) {
      tray.roll(f.faces.map((x, i) => ({ sides: x.sides, value: x.value, color: colorOf(f), dropped: f.kept !== null && f.kept !== undefined && f.kept !== i, glow: f.natural && (f.kept === null || f.kept === undefined || f.kept === i) && x.sides === 20 ? f.natural : null })));
      show(trayEl, '');
    }
    play('dice');
    later(1500 / sp, () => play('land'));
    // why this roll: the card it's for ("Leg 1: Jump the junk"), who's rolling, and what for
    const card = getView()?.prompt;
    const lines = h('div', { class: 'ah-lines' });
    const running = h('div', { class: 'ah-running' }, '…');
    show(tally, `p-${f.purpose}`,
      h('div', { class: 'ah-who' }, h('span', { class: 'ah-why' }, WHY[f.purpose] || '🎲'), ' ', f.name, h('small', null, ` · ${f.label}`)),
      card?.title && card.rolling?.includes?.(f.name) ? h('div', { class: 'ah-for' }, `for “${card.title}”`) : null,
      lines, running);
    const start = (tray ? DICE_MS : 600) + (f.faces.length - 1) * DIE_MS;
    steps.forEach((s, i) => {
      later((start + i * STEP_MS) / sp, () => {
        if (mine !== rollNo) return;
        lines.append(h('div', { class: `ah-line k-${s.key}${s.ok === true ? ' ok' : s.ok === false ? ' no' : ''}${s.big ? ' big' : ''}` }, h('span', { class: 'l' }, s.label), h('b', null, s.text)));
        running.textContent = String(s.value);
        running.className = `ah-running${s.key === 'target' ? (s.ok ? ' ok' : ' no') : ''}${f.natural === 'max' ? ' nat20' : f.natural === 'min' ? ' nat1' : ''}`;
        if (s.key === 'natural' && f.natural) play(f.natural === 'max' ? 'nat20' : 'nat1');
        else play('step');
      });
    });
    const ms = (rollMs(f) - (tray ? 0 : DICE_MS - 600)) / sp;
    later(ms - 300, () => { if (mine === rollNo) { hide(tally); hide(trayEl); tray?.clear?.(); } });
    return ms;
  }

  /** A check's verdict (the degree): the big word, then what it means. */
  function playDegree(f, hurry = 1) {
    const v = verdictOf(f);
    const mine = ++verdictNo;
    show(verdict, `tone-${v.tone}${v.text.length > 12 ? ' long' : ''}`, h('b', null, v.text), h('small', null, f.success ? `${f.who} · ${f.label}` : f.crawlerId && f.degree !== 'fumble' && f.help !== false ? `${f.who} came up short · anyone want to 🤝 Intervene?` : `${f.who} · ${f.label}`));
    play(f.degree === 'crit' ? 'nat20' : f.degree === 'fumble' ? 'nat1' : f.success ? 'achievement' : 'miss');
    later(1800 / hurry, () => { if (mine === verdictNo) hide(verdict); });
    return 2000 / hurry;
  }

  function next() {
    if (busy) return;
    const f = queue.shift();
    if (!f) {
      hide(shade);
      clearTimeout(endTimer);
      if (showing) endTimer = later(LINGER_MS, () => { if (showing && !busy && !queue.length) { showing = false; onBusy(false); } });
      return;
    }
    busy = true;
    clearTimeout(endTimer);
    // the first of a run waits for the card to finish stepping back (its 0.3 s fade): never both at once
    const wait = showing ? 0 : CARD_FADE_MS;
    if (!showing) { showing = true; onBusy(true); }
    const go = () => {
      let ms = 0;
      // a long backlog (a reconnect) plays quicker, the whole roll at once so each one still
      // finishes before the next; a chase leg (everyone rolling together) plays at its own pace
      const hurry = queue.length > 12 ? 2 : queue.length > 8 ? 1.3 : 1;
      try { ms = f.kind === 'roll' ? playRoll(f, hurry) : playDegree(f, hurry); } catch (e) { console.warn('roll show', e); }
      later(ms, () => { busy = false; next(); });
    };
    if (wait) later(wait, go); else go();
  }

  return {
    /** Rolls and their verdicts outside a fight (a fight's hit/miss/dodge has its own moment). */
    wants: (f) => f.kind === 'roll' || (f.kind === 'degree' && f.purpose !== 'to-hit' && f.purpose !== 'evade' && f.purpose !== 'damage'),
    push(f) {
      if (!f || seen.has(f.id)) return;
      seen.add(f.id);
      if (seen.size > 300) seen.clear();
      queue.push(f);
      next();
    },
  };
}
