// The roll screen. Every time a roll is needed the player chooses, right there:
//   🎲 "Roll for me"      → the phone rolls (fair, crypto-random), shows the tumble, sends it
//   ✋ "I'll roll real dice" → tap the face each real die shows, check the total, send it
// The choice they made last time is marked, but both are always one tap away.
// Used by the player phones and by the GM console (for monster rolls).

import { h, btn, fill } from './ui.js';
import { parseDice, dieList, rollDice, scoreFaces } from './dice.js';
import { play } from './sound.js';

const PREF_KEY = 'crawl-roll-pref';
const pref = () => { try { return localStorage.getItem(PREF_KEY) || ''; } catch { return ''; } };
const savePref = (v) => { try { localStorage.setItem(PREF_KEY, v); } catch { /* private mode */ } };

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
export function createRollPad({ label, expr, who = '', onSend, compact = false }) {
  const spec = parseDice(expr);
  const dice = dieList(spec);
  const el = h('div', { class: `rollpad${compact ? ' compact' : ''}` });
  let values = [];
  let timer = null;
  let sent = false;

  const header = () => [
    who ? h('p', { class: 'rp-who' }, who) : null,
    h('p', { class: 'rp-label' }, label),
    h('p', { class: 'rp-expr', 'aria-label': `Roll ${expr}` }, prettyDice(expr)),
    spec.keep ? h('p', { class: `rp-adv ${spec.keep}` }, spec.keep === 'high' ? '▲ Advantage: roll two d20s, the higher one counts' : '▼ Disadvantage: roll two d20s, the lower one counts') : null,
  ];

  function choose() {
    const last = pref();
    const tag = (kind) => (last === kind ? h('span', { class: 'rp-last' }, 'last time') : null);
    fill(el,
      header(),
      h('div', { class: 'rp-choices' },
        btn([h('span', { class: 'rp-ico', 'aria-hidden': 'true' }, '🎲'), h('b', null, 'Roll for me'), h('small', null, dice.length ? 'The screen rolls' : 'No dice needed'), tag('digital')], digital, { class: 'rp-choice rp-digital' }),
        dice.length ? btn([h('span', { class: 'rp-ico', 'aria-hidden': 'true' }, '✋'), h('b', null, "I'll roll real dice"), h('small', null, 'Then tap what they show'), tag('physical')], () => { savePref('physical'); values = []; physical(); }, { class: 'rp-choice rp-physical' }) : null,
      ),
    );
  }

  function digital() {
    savePref('digital');
    const result = rollDice(spec);
    play('dice');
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
        send(result.faces.map((f) => f.value), false);
      }
    }, 70);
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

  choose();
  return { el, destroy: () => { if (timer) clearInterval(timer); } };
}
