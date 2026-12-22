// Puts the 3D arena in the fight card. The canvas lives here for as long as the page does: the card around it
// is rebuilt on every update, and this moves into the new one. The 3D code loads the first time there's a
// fight, and if it can't run, the card simply does without it.

import { h, btn } from '../ui.js';
import { planFight, beatsFor } from '../arena/plan.js';
import { registerPageCleanup } from '../../../shared/page-nav.js';

const KEY = 'crawl-world-arena';

export function createArenaView({ onToggle = () => {} } = {}) {
  let wanted = (() => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } })();
  let state = 'idle'; // idle, loading, ready, failed
  let arena = null; let plan = null; let held = false; let seen = null; let me = null; let inView = false;
  const canvas = h('canvas', { class: 'warena-canvas', 'aria-hidden': 'true' });
  const tagLayer = h('div', { class: 'warena-layer' }); const floatLayer = h('div', { class: 'warena-layer', 'aria-hidden': 'true' });
  const wait = h('div', { class: 'warena-wait' }, 'Setting the stage…');
  const el = h('div', { class: 'warena', role: 'img', 'aria-label': 'The fight' }, canvas, tagLayer, floatLayer, wait);

  function onTags(list) {
    const done = [];
    const items = list.map((t) => ({ ...t })).sort((a, b) => b.y - a.y);
    for (const t of items) { // keep names off each other and inside the frame
      t.x = Math.max(58, Math.min(box.w - 58, t.x)); t.y = Math.max(30, t.y);
      for (const o of done) if (Math.abs(o.x - t.x) < 112 && Math.abs(o.y - t.y) < 30) t.y = o.y - 30;
      if (t.y < 28) { t.y = 28; for (const o of done) if (Math.abs(o.x - t.x) < 112 && Math.abs(o.y - t.y) < 30) { t.x = Math.max(58, Math.min(box.w - 58, o.x + (t.side === 'foe' ? 114 : -114))); if (Math.abs(o.x - t.x) < 112) o.x = t.x + (t.side === 'foe' ? -114 : 114); } }
      done.push(t);
    }
    tagLayer.replaceChildren(...done.map((t) => h('div', { class: `warena-tag ${t.side}${t.me ? ' me' : ''}`, style: { transform: `translate(${Math.round(t.x)}px, ${Math.round(t.y)}px) translate(-50%, -100%)` } },
      h('span', { class: 'warena-name' }, t.name, t.status.length ? ` ${t.status.map((s) => ICON[s] || '').join('')}` : ''),
      h('span', { class: 'warena-hp' }, h('i', { style: { width: `${Math.max(0, Math.min(100, (t.hp / Math.max(1, t.maxHp)) * 100))}%` } })))));
  }
  function onFloat({ at, text, kind, late = 0 }) {
    setTimeout(() => {
      const f = h('div', { class: `warena-float ${kind}`, style: { left: `${Math.round(Math.max(44, Math.min(box.w - 44, at.x)))}px`, top: `${Math.round(Math.max(34, at.y))}px` } }, text);
      f.addEventListener('animationend', () => f.remove());
      floatLayer.append(f);
      while (floatLayer.children.length > 8) floatLayer.firstChild.remove();
    }, late);
  }
  let ICON = {}; let box = { w: 320, h: 200 };

  async function load() {
    if (state !== 'idle') return;
    state = 'loading';
    try {
      const [mod, parts] = await Promise.all([import('../arena/arena.js'), import('../kit/parts.js')]);
      ICON = Object.fromEntries(Object.entries(parts.STATUSES).map(([k, s]) => [k, s.icon]));
      arena = mod.createArena(canvas, { calm: matchMedia('(prefers-reduced-motion: reduce)').matches, onFloat, onTags });
      new ResizeObserver(([e]) => { const r = e.contentRect; if (r.width < 2) return; box = { w: r.width, h: r.height }; arena?.resize(r.width, r.height); }).observe(el);
      new IntersectionObserver((list) => { inView = list[list.length - 1].isIntersecting; breathe(); }).observe(el);
      document.addEventListener('visibilitychange', breathe);
      canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fail(); });
      registerPageCleanup(() => arena?.dispose());
      state = 'ready'; wait.remove();
      if (plan) arena.sync(plan);
    } catch (err) {
      console.warn('The 3D arena can’t run here:', err?.message || err);
      fail();
    }
  }
  function fail() { state = 'failed'; arena = null; el.remove(); onToggle(); }
  const breathe = () => arena?.run(inView && !document.hidden && wanted);
  const show = () => { if (arena && plan && !held) arena.sync(plan); };

  /** The latest state of the fight. `hold` keeps it off the screen while the dice are still in the air. */
  function update({ me: my, crawlers, mobs, room, props, resolve }, { hold = false } = {}) {
    if (!wanted || state === 'failed') return;
    me = my.id;
    plan = planFight({ me: my, crawlers, mobs, room, props, resolve }); held = hold;
    const foes = plan.fighters.filter((f) => f.side === 'foe').map((f) => f.name);
    el.setAttribute('aria-label', foes.length ? `${my.name} fighting ${foes.join(' and ')}` : `${my.name}, victorious`);
    load();
    // party mates' rolls: act out each one once, whoever's screen this is
    const first = !seen; seen = seen || new Map();
    for (const c of crawlers) {
      const ev = c.lastRollEvent; if (c.id === my.id || !ev?.id) continue;
      const fresh = seen.has(c.id) && seen.get(c.id) !== ev.id; seen.set(c.id, ev.id);
      if (fresh && !first) { act(ev, 'verdict', resolve, c.id); act(ev, 'retaliation', resolve, c.id); }
    }
    show();
  }
  /** Act out a roll. */
  function act(ev, phase, resolve, who = me) {
    if (state !== 'ready' || !wanted || !arena) return;
    arena.play(beatsFor(ev, who, { phase, item: ev.itemId ? resolve?.(ev.itemId) : null }));
  }
  function release() { held = false; show(); }

  const toggle = () => btn(wanted ? '🎬 3D on' : '🎬 3D off', () => { wanted = !wanted; try { localStorage.setItem(KEY, wanted ? '1' : '0'); } catch { /* */ } breathe(); onToggle(); }, { class: 'ghost small', 'aria-pressed': String(wanted), title: 'Show fights in 3D' });
  return { el, update, act, release, toggle, shown: () => wanted && state !== 'failed', works: () => state !== 'failed', stats: () => arena?.stats() || { state } };
}
