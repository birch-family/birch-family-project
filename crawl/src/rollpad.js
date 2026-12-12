// The roll screen. Every time a roll is needed the player chooses, right there:
//   🎲 "Roll for me"      → the phone rolls (fair, crypto-random), shows the tumble, sends it
//   ✋ "I'll roll real dice" → tap the face each real die shows, check the total, send it
// The choice they made last time is marked, but both are always one tap away.
// On a player's phone (autoOption) there's also 🎲 "Always roll for me": from then on every roll
// rolls itself after a short beat, and each auto roll shows "Auto-roll is on" with a Turn off button.
// Used by the player phones and by the GM console (for monster rolls).

import { h, btn, fill } from './ui.js';
import { parseDice, dieList, rollDice, scoreFaces } from './dice.js';
import { play } from './sound.js';
import { tallySteps, madeOf, DICE_MS, DIE_MS, STEP_MS } from './showtime.js';

// The 3D dice (dice3d.js, with three.js) are fetched once, when a screen first expects a roll;
// until they arrive (or without WebGL) "Roll for me" shows the flat tumbling numbers.
let dice3d = null;
export function preloadDice() {
  if (dice3d !== null) return;
  dice3d = import('./dice3d.js').then((m) => { dice3d = m.canDraw3d() ? m : false; }).catch(() => { dice3d = false; });
}
/** How fast the phone's dice and tally go (the TV's slow-mo is 1). */
const PAD_SPEED = 1.4;

const PREF_KEY = 'crawl-roll-pref';
const pref = () => { try { return localStorage.getItem(PREF_KEY) || ''; } catch { return ''; } };
const savePref = (v) => { try { localStorage.setItem(PREF_KEY, v); } catch { /* private mode */ } };
const AUTO_KEY = 'crawl-auto-roll';
/** Does this phone roll every roll by itself? */
export const autoRoll = () => { try { return localStorage.getItem(AUTO_KEY) === 'on'; } catch { return false; } };
export function setAutoRoll(on) { try { if (on) localStorage.setItem(AUTO_KEY, 'on'); else localStorage.removeItem(AUTO_KEY); } catch { /* private mode */ } }
/** How long an auto roll waits, so the player sees what's being rolled (and can stop it). */
export const AUTO_ROLL_DELAY_MS = 1500;

/** "1d20+5" → "d20 + 5", "2d6" → "2d6", "2d20kh1+5" → "best of 2d20 + 5". */
export function prettyDice(expr) {
  return String(expr)
    .replace(/\b(\d+)d(\d+)kh1/g, 'best of $1d$2')
    .replace(/\b(\d+)d(\d+)kl1/g, 'worst of $1d$2')
    .replace(/\b1d/g, 'd')
    .replace(/([+-])/g, ' $1 ');
}

/**
 * Build a roll pad. onSend(values, physical) → Promise; resolve to finish, reject to show the error.
 * Returns { el, destroy }.
 */
export function createRollPad({ label, expr, who = '', onSend, compact = false, autoOption = false, onAutoChange = () => {}, purpose = 'check', color = '', need = null }) {
  const spec = parseDice(expr);
  const dice = dieList(spec);
  const el = h('div', { class: `rollpad${compact ? ' compact' : ''}` });
  let values = [];
  let timer = null;
  let autoTimer = null;
  let sent = false;
  let tray = null;
  let showUntil = 0; // when the 3D dice and their tally will have finished
  const steps = [];
  const turnOff = () => { setAutoRoll(false); onAutoChange(false); };

  const header = () => [
    who ? h('p', { class: 'rp-who' }, who) : null,
    h('p', { class: 'rp-label' }, label),
    h('p', { class: 'rp-expr', 'aria-label': `Roll ${expr}` }, prettyDice(expr)),
    Number.isFinite(need) ? h('p', { class: 'rp-need' }, `🎯 You need ${need} or more`) : null,
    spec.keep ? h('p', { class: `rp-adv ${spec.keep}` }, spec.keep === 'high' ? '▲ Advantage: roll two d20s, the higher one counts' : '▼ Disadvantage: roll two d20s, the lower one counts') : null,
  ];

  function choose() {
    const last = pref();
    const tag = (kind) => (last === kind ? h('span', { class: 'rp-last' }, 'last time') : null);
    fill(el,
      header(),
      h('div', { class: 'rp-choices' },
        btn([h('span', { class: 'rp-ico', 'aria-hidden': 'true' }, '🎲'), h('b', null, 'Roll for me'), h('small', null, dice.length ? 'The screen rolls' : 'No dice needed'), tag('digital')], () => digital(), { class: 'rp-choice rp-digital' }),
        dice.length ? btn([h('span', { class: 'rp-ico', 'aria-hidden': 'true' }, '✋'), h('b', null, "I'll roll real dice"), h('small', null, 'Then tap what they show'), tag('physical')], () => { savePref('physical'); values = []; physical(); }, { class: 'rp-choice rp-physical' }) : null,
      ),
      autoOption && dice.length ? btn([h('span', { class: 'rp-box', 'aria-hidden': 'true' }), h('span', null, h('b', null, 'Always roll for me'), h('small', null, 'Every roll rolls itself. You can turn it off any time.'))], () => { setAutoRoll(true); onAutoChange(true); digital(true); }, { class: 'rp-auto-toggle', role: 'switch', 'aria-checked': 'false' }) : null,
    );
  }

  /** The bar every auto roll shows, so turning it off is always one tap away. */
  function autoBar() {
    const bar = h('div', { class: 'rp-auto-bar' });
    const on = () => fill(bar, h('span', null, '🎲 ', h('b', null, 'Auto-roll is on')), btn('Turn off', () => { turnOff(); off(); }, { class: 'rp-small', role: 'switch', 'aria-checked': 'true', 'aria-label': 'Turn off auto-roll' }));
    const off = () => fill(bar, h('span', null, 'Auto-roll is off. Next time you choose.'), btn('Undo', () => { setAutoRoll(true); onAutoChange(true); on(); }, { class: 'rp-small' }));
    on();
    return bar;
  }

  /** Auto-roll: show what's being rolled for a beat, then roll. Either button stops it. */
  function autoStart() {
    fill(el,
      header(),
      h('p', { class: 'rp-step' }, h('b', null, '🎲 Rolling for you…')),
      h('div', { class: 'rp-auto-bar' },
        h('span', null, '🎲 ', h('b', null, 'Auto-roll is on')),
        btn('✋ Let me roll this one', () => { clearTimeout(autoTimer); autoTimer = null; choose(); }, { class: 'rp-small' }),
        btn('Turn off', () => { clearTimeout(autoTimer); autoTimer = null; turnOff(); choose(); }, { class: 'rp-small', role: 'switch', 'aria-checked': 'true', 'aria-label': 'Turn off auto-roll' }),
      ),
    );
    autoTimer = setTimeout(() => { autoTimer = null; digital(true); }, AUTO_ROLL_DELAY_MS);
  }

  function digital(auto = false) {
    savePref('digital');
    const result = rollDice(spec);
    play('dice');
    if (dice3d && dice3d.createDiceTray && dice.length) { rolled3d(result, auto); return; }
    const faces = dice.map((d) => h('span', { class: `die d${d.sides} tumbling` }, h('span', { class: 'die-num' }, '?'), h('span', { class: 'die-sides' }, `d${d.sides}`)));
    fill(el, header(), h('div', { class: 'rp-dice' }, faces), h('p', { class: 'rp-total' }, ' '));
    let n = 0;
    timer = setInterval(() => {
      n += 1;
      faces.forEach((f, i) => { f.firstChild.textContent = String(1 + Math.floor(Math.random() * dice[i].sides)); });
      if (n >= 9) {
        clearInterval(timer);
        timer = null;
        faces.forEach((f, i) => { f.classList.remove('tumbling'); f.firstChild.textContent = String(result.faces[i].value); if (result.kept !== null && result.kept !== i) f.classList.add('dropped'); });
        showResult(result, false, faces);
        if (auto) el.append(autoBar());
        send(result.faces.map((f) => f.value), false);
      }
    }, 70);
  }

  /** "Roll for me" with 3D dice: they tumble and land on the roll, then it counts up a line at a time.
   *  The roll is sent straight away, so the TV throws its dice at the same moment. */
  function rolled3d(result, auto) {
    const box = h('div', { class: 'rp-tray', 'aria-hidden': 'true' });
    const lines = h('div', { class: 'rp-lines', 'aria-live': 'polite' });
    const total = h('p', { class: 'rp-total' }, h('b', null, ' '));
    fill(el, header(), box, lines, total);
    tray = dice3d.createDiceTray(box, { speed: PAD_SPEED });
    if (!tray) { dice3d = false; digital(auto); return; }
    const faces = result.faces.map((f, i) => ({ sides: f.sides, value: f.value, color: color || undefined, dropped: result.kept !== null && result.kept !== i, glow: f.sides === 20 && result.natural && (result.kept === null || result.kept === i) ? result.natural : null }));
    tray.roll(faces);
    const list = tallySteps({ faces: result.faces, kept: result.kept, mod: result.mod, total: result.total, natural: result.natural, purpose, need });
    const start = (DICE_MS + (faces.length - 1) * DIE_MS) / PAD_SPEED;
    list.forEach((st, i) => {
      steps.push(setTimeout(() => {
        lines.append(h('div', { class: `rp-line${st.big ? ' big' : ''}${st.key === 'target' ? (st.ok ? ' ok' : ' no') : ''}` }, h('span', null, st.label), h('b', null, st.text)));
        fill(total, h('b', null, String(st.value)));
        if (st.key === 'natural' && result.natural) play(result.natural === 'max' ? 'nat20' : 'nat1'); else play('step');
      }, start + (i * STEP_MS) / PAD_SPEED));
    });
    showUntil = Date.now() + start + (list.length * STEP_MS) / PAD_SPEED;
    steps.push(setTimeout(() => {
      el.append(h('p', { class: 'rp-note' }, '🎲 Rolled on screen'));
      if (auto) el.append(autoBar());
    }, showUntil - Date.now()));
    send(result.faces.map((f) => f.value), false);
  }

  function physical() {
    const i = values.length;
    if (i >= dice.length) { review(); return; }
    const d = dice[i];
    const grid = h('div', { class: `rp-faces${d.sides > 12 ? ' many' : ''}` });
    if (d.sides <= 30) {
      for (let v = 1; v <= d.sides; v += 1) grid.append(btn(String(v), () => { values.push(v); physical(); }, { class: 'rp-face', 'aria-label': `${v} on the d${d.sides}` }));
    } else {
      const input = h('input', { type: 'number', inputmode: 'numeric', min: '1', max: String(d.sides), class: 'rp-number', 'aria-label': `What does the d${d.sides} show?` });
      grid.append(input, btn('OK', () => { const v = Number(input.value); if (v >= 1 && v <= d.sides) { values.push(v); physical(); } else input.focus(); }, { class: 'rp-face' }));
    }
    fill(el,
      header(),
      h('p', { class: 'rp-step' }, dice.length > 1 ? `Die ${i + 1} of ${dice.length}: ` : '', h('b', null, `tap the number on your d${d.sides}`)),
      values.length ? h('p', { class: 'rp-sofar' }, `So far: ${values.join(' + ')}`) : null,
      grid,
      h('div', { class: 'rp-row' },
        btn('← Back', () => { if (values.length) { values.pop(); physical(); } else choose(); }, { class: 'rp-small' }),
      ),
    );
  }

  function review() {
    let result;
    try { result = scoreFaces(spec, values); } catch { values = []; physical(); return; }
    showResult(result, true);
    el.append(h('div', { class: 'rp-row' },
      btn('Fix it', () => { values = []; physical(); }, { class: 'rp-small' }),
      btn('Send to GM', () => send(values, true), { class: 'rp-send' }),
    ));
  }

  /** Whether the roll reached the number it needed, with both numbers so you can check it. */
  function verdict(result) {
    const ok = madeOf({ purpose, need, natural: result.natural }, result.total);
    if (ok === null) return null;
    const nat = ok !== result.total >= need;
    return h('p', { class: `rp-verdict ${ok ? 'ok' : 'no'}` }, nat ? (ok ? 'Natural 20: it works anyway!' : 'Natural 1: it fails anyway') : `${result.total} ${ok ? '≥' : '<'} ${need} ${ok ? '✓ Enough!' : '✗ Not enough'}`);
  }
  function showResult(result, isPhysical, dieEls) {
    const parts = result.faces.map((f) => String(f.value));
    const modTxt = result.mod ? ` ${result.mod > 0 ? '+' : '−'} ${Math.abs(result.mod)}` : '';
    const math = result.kept !== null ? `${result.keep === 'high' ? 'best' : 'worst'} of ${parts.join(' & ')}${modTxt}` : `${parts.join(' + ')}${modTxt}`;
    const nat = result.natural === 'max' ? h('p', { class: 'rp-nat max' }, 'NATURAL 20!') : result.natural === 'min' ? h('p', { class: 'rp-nat min' }, 'Natural 1…') : null;
    if (result.natural) play(result.natural === 'max' ? 'nat20' : 'nat1');
    fill(el,
      header(),
      dieEls ? h('div', { class: 'rp-dice' }, dieEls) : h('div', { class: 'rp-dice' }, result.faces.map((f, i) => h('span', { class: `die d${f.sides}${result.kept !== null && result.kept !== i ? ' dropped' : ''}` }, h('span', { class: 'die-num' }, String(f.value)), h('span', { class: 'die-sides' }, `d${f.sides}`)))),
      h('p', { class: 'rp-total' }, h('span', { class: 'rp-math' }, `${math} =`), h('b', null, String(result.total))),
      nat,
      verdict(result),
      isPhysical ? h('p', { class: 'rp-note' }, '✋ Real dice') : h('p', { class: 'rp-note' }, '🎲 Rolled on screen'),
    );
  }

  function send(vals, isPhysical) {
    if (sent) return;
    sent = true;
    const status = h('p', { class: 'rp-status' }, 'Sending…');
    el.querySelector('.rp-row')?.remove();
    el.append(status);
    Promise.resolve(onSend(vals, isPhysical)).then(
      () => { status.textContent = 'Sent ✓'; status.classList.add('ok'); },
      (e) => {
        sent = false;
        status.textContent = `Didn't send: ${e?.message || 'no connection'}. `;
        status.append(btn('Try again', () => { status.remove(); send(vals, isPhysical); }, { class: 'rp-small' }));
      },
    );
  }

  if (autoOption && dice.length && autoRoll()) autoStart(); else choose();
  return {
    el,
    auto: () => autoOption && autoRoll(),
    /** ms until the dice and the tally have finished showing (0 when done). */
    showing: () => Math.max(0, showUntil - Date.now()),
    destroy: () => { if (timer) clearInterval(timer); if (autoTimer) clearTimeout(autoTimer); for (const t of steps) clearTimeout(t); tray?.destroy(); },
  };
}
