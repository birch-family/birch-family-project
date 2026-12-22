// "How you look": pick skin, hair, build or fur, and see your crawler in 3D wearing what they're wearing.
// One panel for the life of the page; the sheet around it is rebuilt on every update.

import { h } from '../ui.js';
import { LOOKS, crawlerBody, crawlerLook, planFight } from '../arena/plan.js';

const LABEL = { skin: 'Skin', hair: 'Hair', style: 'Hairstyle', build: 'Build', beard: 'Beard', fur: 'Fur', light: 'Markings' };
const fieldsFor = (body) => (body === 'human' ? ['skin', 'hair', 'style', 'build', 'beard'] : ['cat', 'dog', 'goat', 'rat', 'bear', 'bird', 'lizard'].includes(body.replace('-folk', '')) ? ['fur', 'light'] : []);

export function createLookPanel({ onChange }) {
  const canvas = h('canvas', { class: 'warena-canvas', 'aria-hidden': 'true' });
  const stage = h('div', { class: 'warena wlook-stage', role: 'img' }, canvas);
  const picks = h('div', { class: 'wlook-picks' });
  const summary = h('summary', null, '🎨 How you look');
  const el = h('details', { class: 'wlook' }, summary, h('div', { class: 'wlook-body' }, stage, picks));
  let arena = null; let loading = false; let last = null; let shown = ''; let failed = false;

  const draw = () => { if (!arena || !last || !el.open) return;
    const plan = planFight({ ...last, crawlers: [], mobs: [], props: [] });
    plan.fighters[0].spot = [0, 0]; arena.sync({ ...plan, portrait: true }); };
  const breathe = () => arena?.run(el.open && el.isConnected && !document.hidden);
  new ResizeObserver(([e]) => { const r = e.contentRect; if (r.width > 2) arena?.resize(r.width, r.height); breathe(); }).observe(stage);
  document.addEventListener('visibilitychange', breathe);
  el.addEventListener('toggle', async () => {
    if (!el.open) { arena?.dispose(); arena = null; if (!failed) { const c = canvas.cloneNode(); stage.replaceChildren(c); } return; }
    if (arena || loading || failed) return;
    loading = true;
    try {
      const mod = await import('../arena/arena.js');
      if (el.open) { const r = stage.getBoundingClientRect(); arena = mod.createArena(stage.firstChild, { calm: matchMedia('(prefers-reduced-motion: reduce)').matches }); draw(); arena.resize(r.width, r.height); breathe(); }
    } catch (err) { console.warn('No 3D preview here:', err?.message || err); failed = true; stage.hidden = true; }
    loading = false;
  });

  function choices(me) {
    const body = crawlerBody(me.race); const now = crawlerLook(me); const saved = me.look || {};
    const nameOf = (k) => saved[k] || Object.keys(LOOKS[k]).find((n) => LOOKS[k][n] === (k === 'build' ? now.broad : now[k])) || '';
    const fields = fieldsFor(body);
    picks.replaceChildren(...fields.map((k) => h('label', { class: 'wlook-pick' }, h('span', null, LABEL[k]),
      h('select', { onchange: (e) => onChange({ ...Object.fromEntries(fields.map((f) => [f, f === k ? e.target.value : nameOf(f)]).filter(([, v]) => v)) }) },
        nameOf(k) ? null : h('option', { value: '', selected: true }, 'As it comes'),
        Object.keys(LOOKS[k]).map((n) => h('option', { value: n, selected: nameOf(k) === n }, n))))),
    h('p', { class: 'small muted' }, 'Clothes, armor and weapons come from what you have equipped.'));
  }
  return {
    render(args) {
      last = args; stage.setAttribute('aria-label', `${args.me.name} in 3D`);
      const key = JSON.stringify([args.me.id, args.me.race, args.me.look]);
      if (key !== shown) { shown = key; choices(args.me); }
      draw();
      return el;
    },
  };
}
