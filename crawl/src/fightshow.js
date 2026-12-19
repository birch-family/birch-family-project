// The TV's fight show: every moment of a fight, one after another, acted out in the arena
// (arena3d.js) with the words over it. A roll throws real-looking 3D dice, then counts up
// slowly: the die, each bonus, the total, what it needed, then the verdict. A hit swings, a
// number flies off the target and its health drains. A fall is a fall.
//
// Each moment takes as long as showtime.js says (at the GM's pace), the same numbers the game
// uses to know when the TV is done (state.showUntil), so autopilot never races ahead of it.
// While a moment plays, the arena holds the game's newest positions and health until the show
// gets to them; when the queue runs dry everything catches up.
//
// Timers only (setTimeout): the arena's frame loop does the drawing.

import { h, fill } from './ui.js';
import { play } from './sound.js';
import { attackLook } from './icons.js';
import { tallySteps, verdictOf, showsInFight, rollMs, stakesOf, MOMENT_MS, DICE_MS, DIE_MS, STEP_MS, momentSpeed, downSound } from './showtime.js';
import { CRAWLER_COLORS } from './boardview.js';

const SHOW_KINDS = new Set(['encounter', 'boss', 'declare', 'moved', 'roll', 'degree', 'hit', 'miss', 'evaded', 'damage', 'heal', 'down', 'intervened', 'phase', 'encounter-end']);

/**
 * @param {ReturnType<import('./arena3d.js').createArena>} arena
 * @param {HTMLElement} hud the layer over the arena for the words
 * @param {{ getView: () => object, onIdle?: () => void, onBusy?: () => void }} o
 */
export function createFightShow(arena, hud, { getView, onIdle = () => {}, onBusy = () => {} }) {
  const queue = [];
  const seen = new Set();
  let busy = false;
  let timer = 0;
  const timers = new Set();
  const later = (ms, fn) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };

  // the words over the arena, built once
  const caption = h('div', { class: 'ah-caption', 'aria-live': 'polite' });
  const title = h('div', { class: 'ah-title', role: 'status' });
  const tally = h('div', { class: 'ah-tally' });
  const verdict = h('div', { class: 'ah-verdict', role: 'status' });
  const fps = h('div', { class: 'ah-fps', 'aria-hidden': 'true' });
  hud.append(caption, title, tally, verdict, fps);

  let rollNo = 0; // the roll on screen: a timer left over from an earlier one never hides it
  let current = null; // the moment playing: a roll nobody at the table made plays quicker
  let hurry = 1; // a queue far behind plays its moments quicker, the whole moment, never just the wait
  const speed = () => momentSpeed(current, getView()?.fight?.pace) * hurry;
  const name = (id) => {
    const v = getView();
    if (!id) return '';
    if (String(id).startsWith('c:')) return v?.crawlers.find((c) => c.id === id.slice(2))?.name || '';
    return v?.encounter?.monsters.find((m) => m.id === id)?.name || arena.unitName(id) || '';
  };
  const colorOf = (f) => {
    const v = getView();
    const i = v?.crawlers.findIndex((c) => c.id === f.crawlerId) ?? -1;
    return i >= 0 ? CRAWLER_COLORS[i % CRAWLER_COLORS.length] : '#d6262b';
  };

  function show(el, cls, ...content) {
    el.className = `${el.className.split(' ')[0]} ${cls}`.trim();
    fill(el, ...content);
    el.classList.remove('on');
    void el.offsetWidth; // restart the CSS entrance (once per moment, never per frame)
    el.classList.add('on');
  }
  const hide = (el) => el.classList.remove('on');

  function setCaption(text, cls = '') { show(caption, cls, text); }

  // ------------------------------------------------------------------ the moments
  /** Each returns how long it takes at speed 1 (ms); the show scales it by the pace. */
  const MOMENTS = {
    encounter(f) {
      arena.sync(getView(), { apply: true });
      arena.intro();
      play('boss');
      show(title, f.surprise ? 'ambush' : 'fight', h('small', null, f.surprise === 'crawlers' ? 'You get the jump on them' : f.surprise ? 'Ambush!' : 'Roll for it'), h('b', null, f.surprise ? 'AMBUSH!' : 'FIGHT!'), h('span', null, f.label || ''));
      later(3800 / speed(), () => hide(title));
      return MOMENT_MS.encounter;
    },
    boss(f) {
      const v = getView();
      const boss = v?.encounter?.monsters.find((m) => m.boss && m.name.startsWith(f.name)) || v?.encounter?.monsters.find((m) => m.boss);
      if (boss) arena.focus([boss.id]);
      play('boss');
      show(title, 'boss', h('small', null, f.title || 'Boss'), h('b', null, f.name), f.intro ? h('span', null, f.intro) : null);
      later(5600 / speed(), () => { hide(title); arena.focus(null); });
      return MOMENT_MS.boss;
    },
    phase(f) {
      play('turn');
      if (f.phase === 'declare' || f.phase === 'cleanup') arena.clearAims();
      setCaption(`${f.round ? `Round ${f.round} · ` : ''}${f.name}`, 'phase');
      return MOMENT_MS.phase;
    },
    declare(f) {
      // the spotlight on who picked whom: everyone else fades back for a moment
      arena.aim(f.attackerId, f.targetId);
      arena.focus([f.attackerId, f.targetId].filter((x) => x && arena.has(x)));
      play('tick');
      setCaption(`${f.attacker}  ➜  ${f.target} · ${f.attack}`, 'declare');
      later((MOMENT_MS.declare - 300) / speed(), () => arena.focus(null));
      return MOMENT_MS.declare;
    },
    moved(f) {
      arena.moveNow(f.targetId);
      setCaption(f.step ? `${f.name} steps in` : `${f.name} moves${f.toward ? ` toward ${f.toward}` : ''} (${f.ft} ft)`, 'moved');
      return MOMENT_MS.moved;
    },
    roll(f) {
      const sp = speed();
      const steps = tallySteps(f);
      const who = f.crawlerId ? `c:${f.crawlerId}` : f.attackerId;
      // the one acting first (gold ring), then the one it's aimed at (red); an Evade is the
      // attacker's swing being dodged, so the attacker leads
      const pair = f.purpose === 'evade' ? [f.attackerId, who] : [who, f.targetId];
      arena.focus(pair.filter((x) => x && arena.has(x)));
      const st = stakesOf(f, name);
      if (st.to) setCaption(`${st.from}  ➜  ${st.to}`, 'declare');
      const dice = f.faces.map((x, i) => ({ sides: x.sides, value: x.value, color: colorOf(f), dropped: f.kept !== null && f.kept !== undefined && f.kept !== i, glow: f.natural && (f.kept === null || f.kept === undefined || f.kept === i) && x.sides === 20 ? f.natural : null }));
      arena.dice.setSpeed(sp);
      arena.dice.roll(dice);
      play('dice');
      later(1500 / sp, () => play('land'));
      const why = { 'to-hit': '🎯 To hit', evade: '🛡️ Evade', damage: '💥 Damage', check: '🎲 Check', intervene: '🤝 Intervene' }[f.purpose] || '🎲';
      const lines = h('div', { class: 'ah-lines' });
      const running = h('div', { class: 'ah-running' }, '…');
      show(tally, `p-${f.purpose}`, h('div', { class: 'ah-who' }, h('span', { class: 'ah-why' }, why), ' ', f.name, h('small', null, ` · ${f.label}`)), st.text ? h('div', { class: 'ah-for' }, st.text) : null, lines, running);
      const start = DICE_MS + (f.faces.length - 1) * DIE_MS;
      steps.forEach((s, i) => {
        later((start + i * STEP_MS) / sp, () => {
          const line = h('div', { class: `ah-line k-${s.key}${s.ok === true ? ' ok' : s.ok === false ? ' no' : ''}${s.big ? ' big' : ''}` }, h('span', { class: 'l' }, s.label), h('b', null, s.text));
          lines.append(line);
          running.textContent = String(s.value);
          running.className = `ah-running${s.key === 'target' ? (s.ok ? ' ok' : ' no') : ''}${f.natural === 'max' ? ' nat20' : f.natural === 'min' ? ' nat1' : ''}`;
          if (s.key === 'natural' && f.natural) play(f.natural === 'max' ? 'nat20' : 'nat1');
          else play(s.key === 'target' ? (s.ok ? 'reveal' : 'miss') : 'step');
        });
      });
      const mine = ++rollNo;
      later((rollMs(f) - 300) / sp, () => { if (mine === rollNo) { hide(tally); arena.dice.clear(); } });
      return rollMs(f);
    },
    degree(f) {
      // a fight roll's verdict is its hit, miss or dodge (next in the queue); a crawler who came
      // up short can still be helped, so say so in its place
      if (f.purpose === 'to-hit' || f.purpose === 'evade' || f.purpose === 'damage') {
        if (!f.success && f.crawlerId && f.degree !== 'fumble' && f.help !== false) {
          const text = `${f.who} came up short · anyone want to 🤝 Intervene?`;
          setCaption(text, 'intervene');
          later(4000, () => { if (caption.textContent === text) hide(caption); });
        }
        return 0;
      }
      stamp(verdictOf(f));
      return MOMENT_MS.degree;
    },
    hit(f) { return blow(f, 'hit'); },
    miss(f) { return blow(f, 'miss'); },
    evaded(f) { return blow(f, 'evaded'); },
    damage(f) {
      arena.focus([f.targetId].filter((x) => arena.has(x)));
      if (!(f.amount > 0)) {
        play('miss');
        setCaption(`🛡️ ${f.name}'s armor soaked it all${f.rolled ? ` (${f.rolled})` : ''}!`, 'damage');
        later(1800 / speed(), () => arena.focus(null));
        return MOMENT_MS.damage;
      }
      arena.hurtNumber(f.targetId, f.amount, { ms: 1100 / speed() });
      play('hit');
      const soak = f.rolled > f.amount ? f.rolled - f.amount : 0;
      setCaption(`${f.name} takes ${f.amount}${soak ? ` (rolled ${f.rolled}, armor soaked ${soak})` : ''}`, 'damage');
      later(1800 / speed(), () => arena.focus(null));
      return MOMENT_MS.damage;
    },
    heal(f) {
      arena.hurtNumber(f.targetId, f.amount, { heal: true, ms: 900 / speed() });
      play('reveal');
      setCaption(`💚 ${f.name} heals ${f.amount}`, 'heal');
      return MOMENT_MS.heal;
    },
    down(f) {
      arena.fall(f.targetId);
      play(downSound(f));
      stamp({ text: f.monster ? `${f.name} IS DOWN!` : `${f.name} IS DYING`, tone: f.monster ? 'good' : 'bad', small: f.monster ? '' : `${f.rounds} round${f.rounds === 1 ? '' : 's'} to save them` });
      return MOMENT_MS.down;
    },
    intervened(f) {
      play('achievement');
      stamp({ text: `+${f.value}`, tone: 'good', small: `${f.name} jumps in for ${f.for} · now ${f.total}` });
      return MOMENT_MS.intervened;
    },
    'encounter-end'() {
      arena.clearAims();
      arena.focus(null);
      const v = getView();
      const won = (v?.board?.tokens || []).filter((t) => t.kind === 'monster').every((t) => t.down);
      play(won ? 'achievement' : 'announce');
      show(title, won ? 'victory' : 'over', h('b', null, won ? 'VICTORY!' : 'The fight is over'));
      later(2800 / speed(), () => hide(title));
      return MOMENT_MS['encounter-end'];
    },
  };

  function blow(f, outcome) {
    const look = attackLook(f.attack || {});
    const v = verdictOf(f);
    if (f.attackerId && arena.has(f.attackerId) && arena.has(f.targetId)) {
      arena.focus([f.attackerId, f.targetId]);
      play('swoosh');
      const at = arena.attack(f.attackerId, f.targetId, { kind: look.kind, outcome, amount: 0 });
      later(at, () => { play(outcome === 'hit' ? 'hit' : 'miss'); stamp(v); });
    } else stamp(v);
    later(2000 / speed(), () => arena.focus(null));
    return MOMENT_MS[f.kind];
  }

  function stamp(v) {
    if (!v) return;
    show(verdict, `tone-${v.tone}${v.text.length > 12 ? ' long' : ''}`, h('b', null, v.text), v.small ? h('small', null, v.small) : null);
    later(1400 / speed(), () => hide(verdict));
  }

  const GATHER_MS = 300;
  let gathering = 0;
  // a mob's move up the map (not a crawler's, not a Step that comes with a swing)
  const isMobStep = (f) => !!f && f.kind === 'moved' && !f.step && !String(f.targetId || '').startsWith('c:');
  function closeIn(list) {
    for (const x of list) arena.moveNow(x.targetId);
    const names = list.map((x) => x.name);
    setCaption(names.length > 3 ? `${names[0]}, ${names[1]} and ${names.length - 2} more close in` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} close in`, 'moved');
    return MOMENT_MS.moved + 400;
  }

  // ------------------------------------------------------------------ the queue
  function next() {
    if (busy) return;
    const f = queue.shift();
    if (!f) {
      arena.hold(false);
      onIdle();
      later(2500, () => { if (!busy && !queue.length) { hide(caption); arena.focus(null); } });
      return;
    }
    busy = true;
    current = f;
    arena.hold(true);
    let ms = 0;
    // a queue that has fallen far behind (a reconnect, a burst of moves) plays quicker
    hurry = queue.length > 8 ? 3 : queue.length > 4 ? 1.6 : 1;
    // mobs closing in together (autopilot moves them in one beat): one moment for the lot
    const pack = [f];
    while (isMobStep(f) && isMobStep(queue[0])) pack.push(queue.shift());
    try { ms = pack.length > 1 ? closeIn(pack) : MOMENTS[f.kind](f) || 0; } catch (e) { console.warn('fight show', f.kind, e); }
    timer = later(ms / speed(), () => { busy = false; next(); });
  }

  return {
    /** Should the show play this one? */
    // a fight roll's degree comes here too (it plays nothing big), so it never jumps the queue
    wants: (f) => SHOW_KINDS.has(f.kind) && (showsInFight(f) || f.kind === 'degree'),
    push(f) {
      if (!f || seen.has(f.id)) return;
      seen.add(f.id);
      if (seen.size > 500) seen.clear();
      if (!busy && !queue.length) onBusy();
      queue.push(f);
      if (gathering) return;
      // the mobs' moves in one beat come in as separate updates a few ms apart: wait a moment for
      // the rest so they play as one
      if (!busy && isMobStep(f)) { gathering = later(GATHER_MS, () => { gathering = 0; next(); }); return; }
      later(0, next);
    },
    get busy() { return busy || queue.length > 0; },
    fps(text) { fps.textContent = text; },
    reset() {
      for (const t of timers) clearTimeout(t);
      timers.clear();
      clearTimeout(timer);
      clearTimeout(gathering);
      gathering = 0;
      queue.length = 0;
      busy = false;
      for (const el of [caption, title, tally, verdict]) hide(el);
      arena.hold(false);
    },
  };
}
