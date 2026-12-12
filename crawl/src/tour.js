// The phone tour on screen: the "want a tour?" question when a player joins, then a coach card
// for each step (tutorial.js), lighting up the part of the page it's about. No layout reads: the
// lit-up element gets a class, and CSS dims everything around it.

import { h, btn, fill } from './ui.js';
import { tourSteps, shouldOfferTour, TOUR_PREF_KEY, TOUR_ASKED_KEY } from './tutorial.js';

const LOOK = { tv: '📺 Look at the TV', phone: '📱 On your phone', table: '🗣️ At the table' };

const store = (kind) => { try { return kind === 'local' ? localStorage : sessionStorage; } catch { return null; } };
const read = (kind, key) => { try { return store(kind)?.getItem(key) ?? null; } catch { return null; } };
const write = (kind, key, value) => { try { if (value === null) store(kind)?.removeItem(key); else store(kind)?.setItem(key, value); } catch { /* private mode */ } };

/**
 * createTour({ context(), showTab(tab), onChange() }) → { offer(busy), start(), active(), apply() }
 *   context() → the tutorial.js ctx for this game; showTab(tab) switches the phone's tab.
 */
export function createTour({ context, showTab, onChange = () => {} }) {
  const el = h('div', { class: 'tour', role: 'dialog', 'aria-modal': 'false', 'aria-label': 'Phone tour', hidden: true });
  const shade = h('div', { class: 'tour-shade', hidden: true, 'aria-hidden': 'true' });
  document.body.append(shade, el);
  let steps = [];
  let at = -1; // -1: not running; 'ask': asking
  let lit = null;

  function close() {
    at = -1;
    el.hidden = true;
    shade.hidden = true;
    unlight();
    document.body.classList.remove('touring');
    onChange();
  }
  function unlight() { lit?.classList.remove('tour-spot'); lit = null; }

  /** Ask once per visit, unless they said "no, and remember that". */
  function offer(busy = false) {
    if (at !== -1) return;
    if (!shouldOfferTour({ remembered: read('local', TOUR_PREF_KEY), askedThisVisit: read('session', TOUR_ASKED_KEY) === '1', hasCrawler: true, busy })) return;
    write('session', TOUR_ASKED_KEY, '1');
    at = 'ask';
    const remember = h('input', { type: 'checkbox', id: 'tourRemember' });
    fill(el,
      h('div', { class: 'tour-kicker' }, '📘 New to this?'),
      h('h2', null, 'Want a quick tour of your phone?'),
      h('p', null, 'About 3 minutes. It shows you every screen, what the buttons do, and where to look during the game. Great if you’ve never played a tabletop game before.'),
      h('div', { class: 'tour-row' },
        btn('Yes, show me', () => start(), { class: 'primary' }),
        btn('No thanks', () => { if (remember.checked) write('local', TOUR_PREF_KEY, 'no'); close(); })),
      h('label', { class: 'tour-remember', for: 'tourRemember' }, remember, ' Remember my answer (don’t ask again on this phone)'),
    );
    el.hidden = false;
    shade.hidden = false;
    document.body.classList.add('touring');
    onChange();
  }

  function start() {
    steps = tourSteps(context());
    at = 0;
    write('session', TOUR_ASKED_KEY, '1');
    show();
  }

  function show() {
    const s = steps[at];
    if (!s) { close(); return; }
    if (s.tab) showTab(s.tab);
    const last = at === steps.length - 1;
    fill(el,
      h('div', { class: 'tour-kicker' }, h('span', null, `Step ${at + 1} of ${steps.length}`), s.look ? h('span', { class: 'tour-look' }, LOOK[s.look]) : null),
      h('h2', null, s.title),
      demo(s.demo),
      (s.body || []).map((p) => h('p', null, p)),
      s.list?.length ? h('ul', { class: 'tour-list' }, s.list.map(([ico, text]) => h('li', null, h('span', { 'aria-hidden': 'true' }, ico), h('span', null, text)))) : null,
      last ? h('label', { class: 'tour-remember' }, h('input', { type: 'checkbox', onchange: (e) => write('local', TOUR_PREF_KEY, e.target.checked ? 'no' : null) }), ' I’ve got it: don’t offer the tour again on this phone') : null,
      h('div', { class: 'tour-row tour-nav' },
        at > 0 ? btn('← Back', () => { at -= 1; show(); }, { class: 'ghost' }) : null,
        h('span', { class: 'spacer' }),
        last ? null : btn('Skip', close, { class: 'ghost' }),
        btn(last ? '✓ Let’s play' : 'Next →', () => { if (last) close(); else { at += 1; show(); } }, { class: 'primary' })),
    );
    el.hidden = false;
    shade.hidden = false;
    document.body.classList.add('touring');
    el.scrollTop = 0;
    apply();
    onChange();
  }

  /** Light up this step's part of the page (called again after every re-render). */
  function apply() {
    if (typeof at !== 'number' || at < 0) return;
    const sel = steps[at]?.spot;
    const target = sel ? document.querySelector(sel) : null;
    if (target === lit) return;
    unlight();
    if (target) { target.classList.add('tour-spot'); lit = target; }
    shade.classList.toggle('clear', !!target); // the lit-up part does the dimming itself
  }

  return { offer, start, apply, active: () => at !== -1, el };
}

/** Small pictures of things that aren't on screen yet (not buttons: just how they look). */
function demo(kind) {
  if (!kind) return null;
  const fake = (text, cls = '') => h('span', { class: `tour-fake ${cls}` }, text);
  const pics = {
    screens: [h('div', { class: 'tour-tile' }, h('b', null, '📺'), 'TV: the story'), h('div', { class: 'tour-tile' }, h('b', null, '📱'), 'Phone: your moves'), h('div', { class: 'tour-tile' }, h('b', null, '🗣️'), 'Table: talk!')],
    card: [h('div', { class: 'tour-mini' }, h('small', null, '📣 The System'), h('b', null, 'A door creaks open…'), h('span', null, 'Something shuffles in the dark.'), fake('✓ I’m ready', 'primary'))],
    roll: [h('div', { class: 'tour-mini center' }, h('b', { class: 'tour-roll' }, 'ROLL!'), h('span', null, 'Perception check: d20+3'), h('div', { class: 'tour-row' }, fake('🎲 Roll for me'), fake('✋ Real dice')))],
    incoming: [h('div', { class: 'tour-mini' }, h('small', null, 'Coming at you'), h('b', null, '⚔️ Goblin: Rusty Stab'), h('div', { class: 'tour-row' }, fake('🛡️ Evade (1 action)', 'primary'), fake('💪 Take it')))],
    rest: [h('div', { class: 'tour-mini' }, h('small', null, '📺 On the TV'), h('b', null, '⏳ Floor 2 collapses in 5d 12h'), h('span', null, '😴 Short rest? ✓ Rosa ✓ Theo … waiting on Lou'))],
  };
  return pics[kind] ? h('div', { class: 'tour-demo', 'aria-hidden': 'true' }, h('div', { class: 'tour-ex' }, 'Example'), pics[kind]) : null;
}
