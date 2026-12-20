// Show effects for the TV and the table tablet. Big moments (announcements, achievements, loot
// reveals, boss intros) play one at a time from a queue; small ones (roll cards, callouts, the
// ticker) play right away. Timers only (setTimeout/setInterval): no per-frame work.

import { h, portrait, asset } from './ui.js';
import { play } from './sound.js';
import { downSound } from './showtime.js';
import { attackLook } from './icons.js';
import { monsterLook } from './look.js';

const BIG = new Set(['announce', 'achievement', 'loot-open', 'boss', 'rest-denied']);

export function createStage(layer, { big = true, small = true, onShake = () => {} } = {}) {
  const queue = [];
  let busy = false;
  let activeAnnounceCancel = null;
  const seen = new Set();
  const rolls = h('div', { class: 'fx-rolls', 'aria-live': 'polite' });
  const ticker = h('div', { class: 'fx-ticker', 'aria-live': 'polite' });
  layer.append(rolls, ticker);
  let view = null;

  const later = (ms, fn) => setTimeout(fn, ms);

  function next() {
    if (busy || !queue.length) return;
    busy = true;
    const f = queue.shift();
    const done = () => { busy = false; next(); };
    try { BIG_FX[f.kind](f, done); } catch { done(); }
  }

  function tick(text) {
    const el = h('div', null, text);
    ticker.append(el);
    while (ticker.children.length > 4) ticker.firstChild.remove();
    later(6000, () => el.remove());
  }

  let lastCallout = null;
  function callout(text, cls = '', sub = '') {
    lastCallout?.remove(); // one at a time, so two quick callouts never pile up
    const el = h('div', { class: `fx-callout ${cls}${String(text).length > 12 ? ' long' : ''}` }, text, sub ? h('small', null, sub) : null);
    lastCallout = el;
    layer.append(el);
    later(1700, () => el.remove());
  }

  // A blow, shown as attacker → weapon → target: hit (with the damage), miss, or dodged. One at a
  // time from a short queue, so a run of mob attacks plays out in order. CSS animations only
  // (transform and opacity): nothing runs per frame here.
  const clashes = [];
  const afterClashes = []; // callouts held until the blows on screen have played
  let clashing = false;
  function who(id) {
    if (!view || !id) return null;
    if (id.startsWith('c:')) { const c = view.crawlers.find((x) => x.id === id.slice(2)); return c ? { name: c.name, portrait: c.portrait, art: c.art || '' } : null; }
    const m = view.encounter?.monsters.find((x) => x.id === id);
    return m ? { name: m.name, portrait: m.portrait } : null;
  }
  function clash(f, outcome) {
    const a = who(f.attackerId);
    const b = who(f.targetId);
    if (!a || !b) return false;
    clashes.push({ f, outcome, a, b });
    if (clashes.length > 4) clashes.shift();
    nextClash();
    return true;
  }
  function nextClash() {
    if (clashing || !clashes.length) return;
    clashing = true;
    const { f, outcome, a, b } = clashes.shift();
    const look = attackLook(f.attack || {});
    const us = String(f.attackerId).startsWith('c:');
    const big = outcome === 'hit' && f.amount >= 8;
    // a crawler with a full-body picture shows it from the waist up; everyone else, their portrait
    const face = (x) => (x.art ? h('span', { class: 'bust' }, h('img', { src: asset(view?.assetBase || '', x.art), alt: '', decoding: 'sync' })) : portrait(view?.assetBase || '', x.portrait, x.name));
    const el = h('div', { class: `fx-clash k-${look.kind} ${outcome} ${us ? 'us' : 'them'}${big ? ' big' : ''}`, role: 'status' },
      h('div', { class: 'side a' }, face(a), h('b', null, a.name)),
      h('div', { class: 'lane', 'aria-hidden': 'true' }, h('span', { class: 'weapon' }, h('i', null, look.icon)), outcome === 'hit' ? h('span', { class: 'burst' }, '💥') : null),
      h('div', { class: 'side b' }, face(b), h('b', null, b.name), h('span', { class: 'num' }, outcome === 'hit' ? `−${f.amount}` : outcome === 'evaded' ? (f.half ? 'HALF' : 'DODGED') : 'MISS'),
        outcome === 'hit' && f.rolled > f.amount ? h('small', { class: 'soak' }, `rolled ${f.rolled} · armor soaked ${f.rolled - f.amount}`) : null),
      h('div', { class: 'cap' }, `${a.name} · ${f.attack?.name || 'attack'} → ${b.name}`));
    layer.append(el);
    later(520, () => { play(outcome === 'hit' ? 'hit' : 'miss'); if (outcome === 'hit') onShake(f.targetId); });
    later(2300, () => { el.remove(); clashing = false; nextClash(); if (!clashing) while (afterClashes.length) afterClashes.shift()(); });
  }

  const BIG_FX = {
    'rest-denied'(f, done) { BIG_FX.announce({ ...f, title: '😴 No rest', text: f.text }, done); },
    announce(f, done) {
      play('announce');
      const textEl = h('p', null);
      const cursor = h('span', { class: 'cursor' }, ' ');
      const el = h('div', { class: 'fx-announce', role: 'alert' }, h('div', { class: 'box' }, h('div', { class: 'kicker' }, '◆ System message ◆'), h('h2', null, f.title), h('div', null, textEl, cursor)));
      layer.append(el);
      const text = f.text || '';
      let i = 0;
      let holdTimer = null;
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        clearInterval(iv);
        clearTimeout(holdTimer);
        if (activeAnnounceCancel === finish) activeAnnounceCancel = null;
        el.remove();
        done();
      };
      activeAnnounceCancel = finish;
      const iv = setInterval(() => {
        i = Math.min(text.length, i + 2);
        textEl.textContent = text.slice(0, i);
        if (i % 6 === 0) play('tick');
        if (i >= text.length) {
          clearInterval(iv);
          holdTimer = later(Math.max(4500, text.length * 25), finish);
        }
      }, 32);
    },
    achievement(f, done) {
      play('achievement');
      // it has its own card on screen already (autopilot): the fanfare, not a second copy on top
      if (f.carded) { done(); return; }
      const el = h('div', { class: 'fx-achievement', role: 'alert' },
        h('div', { class: 'kicker' }, '★ New achievement! ★'),
        h('h2', null, f.title),
        h('p', { class: 'names' }, f.names.join(' · ')),
        f.text ? h('p', null, f.text) : null,
        f.reward ? h('p', { class: 'reward' }, `Reward: ${f.reward}`) : null);
      layer.append(el);
      later(8500, () => { el.remove(); done(); });
    },
    'loot-open'(f, done) {
      const color = view?.tiers?.[f.tier]?.color || '#f2c94c';
      play('loot');
      const items = h('div', { class: 'items' });
      const boxEl = h('div', { class: 'box', 'aria-hidden': 'true' }, '🎁');
      const el = h('div', { class: 'fx-loot', style: { '--tier': color }, role: 'alert' }, boxEl, h('h2', null, f.box), h('div', { class: 'who' }, `${f.name} opens it…`), items);
      layer.append(el);
      later(1700, () => {
        el.classList.add('opened');
        play('reveal');
        later(350, () => boxEl.remove());
        if (!f.items.length) items.append(h('div', { class: 'item' }, h('b', null, 'Nothing!'), 'The box was empty. The audience loved that.'));
        f.items.forEach((it, i) => items.append(h('div', { class: 'item', style: { animationDelay: `${0.2 + i * 0.25}s` } }, h('b', null, it.name), it.qty > 1 ? `×${it.qty}` : '')));
      });
      later(7500, () => { el.remove(); done(); });
    },
    boss(f, done) {
      const show = (face) => {
        play('boss');
        const intro = String(f.intro || '');
        const el = h('div', { class: `fx-boss${intro.length > 160 ? ' long' : ''}`, role: 'alert' }, h('div', null,
          face,
          h('div', { class: 'kicker' }, f.title || 'Boss'),
          h('h2', null, f.name),
          intro ? h('p', null, intro) : null));
        layer.append(el);
        later(7000, () => { el.remove(); done(); });
      };
      if (f.portrait) { show(portrait(view?.assetBase || '', f.portrait, f.name)); return; }
      // no picture in the pack: paint the monster as the arena draws it (a fraction of a second),
      // then show the intro, so its animation doesn't stutter while the parts are painted
      import('./puppet.js').then(({ puppetPicture }) => {
        const cv = puppetPicture(monsterLook({ name: f.name, description: f.description, look: f.look, size: f.size, boss: true }), 512);
        cv.className = 'portrait puppet';
        cv.setAttribute('aria-hidden', 'true');
        return cv;
      }).catch(() => portrait('', '', f.name)).then(show);
    },
  };

  const ROLL_WHY = { 'to-hit': '🎯 To hit', evade: '🛡️ Evade', damage: '💥 Damage', check: '🎲 Check', intervene: '🤝 Intervene' };
  const SMALL_FX = {
    roll(f) {
      // what the roll is for, in big letters: a table watching dice fly wants to know why
      const why = ROLL_WHY[f.purpose];
      const el = h('div', { class: `fx-roll${f.natural ? ` ${f.natural}` : ''}${why ? ` p-${f.purpose}` : ''}` },
        why ? h('div', { class: 'why' }, why) : null,
        h('div', { class: 'lbl' }, String(f.label || '').startsWith(f.name) ? f.label : `${f.name} · ${f.label}`),
        h('div', { class: 'tot' }, String(f.total), h('small', null, `${f.kept !== null && f.kept !== undefined ? `${f.faces.map((x) => x.value).join('/')} → ${f.faces[f.kept].value}` : f.faces.map((x) => x.value).join('+')}${f.mod ? (f.mod > 0 ? `+${f.mod}` : f.mod) : ''} ${f.physical ? '✋ real dice' : '🎲'}${f.rerolled ? ' · AI Favor' : ''}`)));
      rolls.prepend(el);
      while (rolls.children.length > 3) rolls.lastChild.remove();
      play(f.natural === 'max' ? 'nat20' : f.natural === 'min' ? 'nat1' : 'dice');
      if (f.natural === 'max') callout('Natural 20!', '', f.name);
      later(7000, () => el.remove());
    },
    hit(f) { play(f.degree === 'crit' ? 'nat20' : 'hit'); callout(f.degree === 'crit' ? 'Critical hit!' : f.degree === 'amazing' ? 'Amazing hit!' : 'Hit!', '', `${f.attacker} → ${f.target}`); onShake(f.targetId); },
    miss(f) {
      if (f.degree === 'fumble' || f.degree === 'major') { play(f.degree === 'fumble' ? 'nat1' : 'miss'); callout(f.degree === 'fumble' ? 'Critical fail!' : 'Missed badly!', 'miss', `${f.attacker} → ${f.target}`); }
      if (!clash(f, 'miss') && f.degree !== 'fumble' && f.degree !== 'major') { play('miss'); callout('Miss!', 'miss', `${f.attacker} → ${f.target}`); }
    },
    evaded(f) { if (!clash(f, 'evaded')) { play('miss'); callout(f.half ? 'Half damage!' : 'Evaded!', 'miss', `${f.name} vs ${f.attacker}`); } },
    evading(f) { tick(`🛡️ ${f.name} tries to evade ${f.attacker || 'the attack'}`); },
    declare(f) { play('tick'); tick(`⚔️ ${f.attacker} → ${f.target}: ${f.attack}`); },
    degree(f) {
      // hits and evades get their own callout right after; everything else shows the degree
      if (f.success && (f.purpose === 'to-hit' || f.purpose === 'evade')) return;
      if (f.degree === 'crit') play('nat20');
      else if (f.degree === 'fumble') play('nat1');
      else play(f.success ? 'achievement' : 'miss');
      const intervene = !f.success && f.degree !== 'fumble' && f.crawlerId && f.help !== false;
      callout(f.name, f.success ? `degree ${f.degree}` : `miss degree ${f.degree}`, intervene ? `${f.who} · anyone want to Intervene?` : `${f.who} · ${f.label}`);
    },
    phase(f) { if (f.quiet) return; play('turn'); callout(f.name, 'phase', f.round ? `Round ${f.round}` : 'Before the fight'); },
    favor(f) { play('reveal'); callout('AI Favor!', '', `${f.name} rerolls`); },
    intervening(f) { tick(`🤝 ${f.name} jumps in to help ${f.for}`); },
    intervened(f) { play('achievement'); callout(`+${f.value}`, '', `${f.name} intervenes for ${f.for}`); },
    damage(f) {
      if (f.amount > 0 && clash(f, 'hit')) return;
      onShake(f.targetId);
      tick(`💥 ${f.name} takes ${f.amount}`);
    },
    heal(f) { tick(`💚 ${f.name} heals ${f.amount}`); },
    down(f) {
      // the killing blow's own card comes first (it arrives just after this): the callout waits
      // for the blows on screen to finish instead of showing behind them
      const show = () => { play(downSound(f)); callout(`${f.name}`, 'down', f.monster ? 'is down!' : `is dying! ${f.rounds} round${f.rounds === 1 ? '' : 's'} to save them`); onShake(f.targetId); };
      later(60, () => (clashing ? afterClashes.push(show) : show()));
    },
    dead(f) { play('down'); callout(`${f.name}`, 'down', 'has died.'); },
    effect(f) { tick(`${f.effectKind === 'buff' ? '▲' : '▼'} ${f.name}: ${f.effect}`); },
    rest(f) { tick(`😴 ${f.label}: ${f.hours} hour${f.hours === 1 ? '' : 's'} pass`); },
    'rest-vote'(f) { play('ping'); tick(`😴 ${f.name} wants a ${f.label}. Vote on your phones!`); },
    'rest-vote-failed'(f) { tick(`😴 No rest: ${f.reason}`); },
    'rest-asks-gm'(f) { tick(`😴 Everyone wants a ${f.label}. Over to the GM…`); },
    'rest-start'(f) { play('reveal'); callout('😴 Resting', '', `${f.label}: ${f.hours} hour${f.hours === 1 ? '' : 's'}`); },
    'rest-interrupted'(f) { play('boss'); callout('Rest over!', 'down', `${f.reason}${f.done ? ` (${f.done} h slept)` : ''}`); },
    gave(f) { tick(`🤝 ${f.from} gave ${f.qty > 1 ? `${f.qty}× ` : ''}${f.item} to ${f.to}`); },
    away(f) { tick(f.away ? `🚶 ${f.name} stepped away` : `👋 ${f.name} is back`); },
    'takeover-done'(f) { tick(`📱 ${f.name} is on another phone now`); },
    encounter(f) { play('boss'); callout(f.surprise ? 'Ambush!' : 'Fight!', '', f.label); },
    'encounter-end'() { tick('🏁 The fight is over'); },
    joined(f) { play('ping'); tick(`📱 ${f.name} has entered the dungeon`); },
    'loot-given'(f) { play('ping'); tick(`🎁 ${f.name} received a ${f.box}!`); },
  };

  return {
    setView(v) { view = v; },
    handle(f) {
      if (!f || seen.has(f.id)) return;
      seen.add(f.id);
      if (seen.size > 500) seen.clear();
      if (BIG.has(f.kind)) {
        if (big) {
          queue.push(f);
          if (f.kind === 'announce' && activeAnnounceCancel) activeAnnounceCancel();
          else next();
        }
      }
      else if (small && SMALL_FX[f.kind]) SMALL_FX[f.kind](f);
    },
  };
}
