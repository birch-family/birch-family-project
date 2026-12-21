// The header's Health, Mana and Gold. These elements stay put between renders, so a hit can be shown
// as the bar really draining, with what caused it, instead of a number that quietly changed.

import { h } from '../ui.js';
import { hurtText } from './feed-format.js';

const HURT_SHOW_MS = 7000;
const pctOf = (v, max) => (max > 0 ? Math.max(0, Math.min(100, (v / max) * 100)) : 0);

function makeBar(kind, label, icon) {
  const empty = h('span', { class: 'hb-empty', 'aria-hidden': 'true' });
  const ghost = h('span', { class: 'whud-ghost', 'aria-hidden': 'true' });
  const text = h('span', { class: 'hb-text', 'aria-hidden': 'true' });
  const bar = h('span', { class: `hbar whud-bar whud-${kind}`, role: 'meter', 'aria-label': label, 'aria-valuemin': '0' }, empty, ghost, text);
  const el = h('div', { class: 'whud-meter' }, h('span', { class: 'whud-icon', 'aria-hidden': 'true' }, icon), bar);
  let shown = null;
  return {
    el,
    /** Returns how much it changed by, or 0 the first time. */
    set(value, max, showNumbers) {
      const to = pctOf(value, max);
      const from = shown ? pctOf(shown.value, max) : to;
      const change = shown ? value - shown.value : 0;
      shown = { value, max };
      empty.style.width = `${100 - to}%`;
      text.textContent = showNumbers ? `${value} / ${max}` : '';
      bar.setAttribute('aria-valuemax', String(showNumbers ? max : 100));
      bar.setAttribute('aria-valuenow', String(showNumbers ? value : Math.round(to)));
      bar.setAttribute('aria-valuetext', showNumbers ? `${value} of ${max}` : `about ${Math.round(to / 10) * 10}%`);
      bar.classList.toggle('low', to <= 30);
      if (from > to) {
        // The lost part stays lit for a beat, then drains down to the new level.
        ghost.getAnimations?.().forEach((a) => a.cancel());
        ghost.animate?.([
          { left: `${to}%`, width: `${from - to}%`, opacity: 1, offset: 0 },
          { left: `${to}%`, width: `${from - to}%`, opacity: 1, offset: 0.4 },
          { left: `${to}%`, width: '0%', opacity: 1, offset: 1 },
        ], { duration: 1500, easing: 'ease-in-out' });
      }
      return change;
    },
    reset() { shown = null; },
  };
}

export function createHud(root, { onPain = () => {} } = {}) {
  const name = h('b', { class: 'whud-name' });
  const hp = makeBar('hp', 'Health', '❤️');
  const mp = makeBar('mp', 'Mana', '🔷');
  const gold = h('span', { class: 'whud-gold' });
  const pop = h('span', { class: 'whud-pop', 'aria-hidden': 'true' });
  const cause = h('div', { class: 'whud-cause', role: 'status' });
  hp.el.append(pop);
  root.replaceChildren(name, hp.el, mp.el, gold, cause);
  const edge = h('div', { class: 'whud-edge', 'aria-hidden': 'true' });
  document.body.append(edge);

  let who = '';
  let lastHurtId;
  let timer = 0;

  const restart = (el, cls) => { el.classList.remove(...['hurt', 'healed']); void el.offsetWidth; el.classList.add(cls); };

  function showCause(text, amount) {
    cause.replaceChildren(h('b', { class: 'whud-amount' }, `−${amount} HP`), ` ${text}`);
    root.classList.add('hit');
    clearTimeout(timer);
    timer = setTimeout(() => { root.classList.remove('hit'); cause.replaceChildren(); }, HURT_SHOW_MS);
  }

  return {
    hide() { root.hidden = true; },
    /** `hold` keeps a hit back until the fight on screen gets to it. */
    update({ id, me, gold: coins, hold = false }) {
      root.hidden = false;
      if (id !== who) { who = id; hp.reset(); mp.reset(); lastHurtId = undefined; }
      if (hold) return;
      name.textContent = me.name;
      const numbers = !!me.hudUnlocked;
      const change = hp.set(me.hp, me.maxHp, numbers);
      mp.set(me.mana, me.maxMana, numbers);
      mp.el.hidden = !me.maxMana;
      gold.textContent = `💰 ${coins}`;
      gold.setAttribute('aria-label', `${coins} Gold`);

      const hit = me.lastHurt;
      const fresh = !!hit?.id && lastHurtId !== undefined && hit.id !== lastHurtId;
      lastHurtId = hit?.id || null;
      if (fresh || change < 0) {
        const amount = fresh ? hit.amount : -change;
        pop.textContent = `−${amount}`;
        restart(pop, 'hurt');
        restart(edge, 'hurt');
        showCause(fresh ? hurtText(hit) : 'You took damage', amount);
        onPain(amount);
      } else if (change > 0) {
        pop.textContent = `+${change}`;
        restart(pop, 'healed');
      }
    },
  };
}
