// TV: the world. Scene art or map, the party's health along the bottom, turn order in a fight,
// the join QR code in the lobby, and every big show moment.

import { connect, MODE } from './net.js';
import { h, fill, asset, portrait, healthBar, manaPips, scheduler, countdown, keepAwake } from './ui.js';
import { qrSvg } from './qr.js';
import { createStage } from './stagefx.js';
import { unlock } from './sound.js';
import { createGamepadMenuNav } from '../../shared/gamepad-nav.js';

const $ = (id) => document.getElementById(id);
const bgEl = $('bg');
const titleEl = $('title');
const subEl = $('subtitle');
const timerEl = $('timer');
const midEl = $('mid');
const orderEl = $('order');
const partyEl = $('party');
const startEl = $('start');

let view = null;
let lastQr = '';
let lastBg = '';
const cards = new Map();
const stage = createStage($('fx'), { onShake: shake });

connect({
  role: 'tv',
  onMessage(msg) {
    if (msg.type === 'view') { view = msg.view; stage.setView(view); render(); }
    else if (msg.type === 'fx') for (const f of msg.fx) stage.handle(f);
  },
  onStatus(s) { $('startNote').textContent = s === 'online' ? 'TV screen · connected' : 'TV screen · waiting for the GM…'; },
});

const render = scheduler(() => {
  if (!view) return;
  const mode = view.tv.mode;
  const scene = view.scene;
  const img = mode === 'map' ? scene?.map : mode === 'scene' ? scene?.image : '';
  const bgKey = `${mode}|${img}`;
  if (bgKey !== lastBg) {
    lastBg = bgKey;
    bgEl.style.backgroundImage = img ? `url("${asset(view.assetBase, img)}")` : '';
    bgEl.classList.toggle('map', mode === 'map');
  }
  titleEl.textContent = mode === 'lobby' ? view.packTitle : scene?.title || view.packTitle;
  subEl.textContent = mode === 'lobby' ? '' : scene?.subtitle || '';

  if (mode === 'lobby') renderLobby();
  else { fill(midEl); lastQr = ''; }

  const enc = view.encounter;
  fill(orderEl, enc ? [h('span', { class: 'tv-round' }, `Round ${enc.round}`), enc.order.map((o) => h('span', { class: `${o.id === enc.turnId ? 'now' : ''} ${o.down ? 'down' : ''} ${o.kind}` }, o.name))] : null);

  cards.clear();
  fill(partyEl, view.crawlers.filter((c) => !c.absent).map((c) => {
    const isNow = enc?.turnId === `c:${c.id}`;
    const el = h('div', { class: `tv-crawler${isNow ? ' now' : ''}${c.down ? ' down' : ''}` },
      portrait(view.assetBase, c.portrait, c.name),
      h('div', { class: 'info' },
        h('b', null, c.name),
        healthBar(c.maxHp ? c.hp / c.maxHp : 0, c.boxes, `${c.name} health`),
        h('div', { class: 'meta' }, manaPips(c.mana, c.maxMana), ' ', c.claimed ? '' : mode === 'lobby' ? 'not joined yet' : '', c.debuffs.length ? ` ▼ ${c.debuffs.join(', ')}` : '')),
    );
    cards.set(`c:${c.id}`, el);
    return el;
  }));
  renderTimer();
});

function renderLobby() {
  const url = MODE === 'party' && view.joinUrl ? view.joinUrl : '';
  if (url && url === lastQr && midEl.firstChild) { updateJoined(); return; }
  lastQr = url;
  fill(midEl, h('div', { class: 'lobby' },
    url ? h('div', { class: 'qr' }, qrSvg(url)) : h('div', { class: 'qr', style: { color: '#111', textAlign: 'center', fontSize: '1.4vw' } }, 'Demo mode', h('br'), 'Open play.html in another tab of this browser'),
    h('div', null,
      h('h2', null, 'Join the crawl'),
      h('p', { class: 'steps' }, '1. Get on the Wi-Fi. 2. Scan the code. 3. Pick your crawler.'),
      url ? h('p', { class: 'url' }, url) : null,
      h('div', { class: 'joined', id: 'joined' }),
    ),
  ));
  updateJoined();
}

function updateJoined() {
  const el = document.getElementById('joined');
  if (!el) return;
  fill(el, view.crawlers.filter((c) => !c.absent).map((c) => h('span', { class: c.claimed ? 'in' : '' }, `${c.claimed ? '✓ ' : ''}${c.name}`)));
}

let timerIv = null;
function renderTimer() {
  const t = view?.timer;
  timerEl.hidden = !t;
  if (!t) { clearInterval(timerIv); timerIv = null; return; }
  const paint = () => fill(timerEl, h('small', null, t.label), countdown(t.endsAt));
  paint();
  if (!timerIv) timerIv = setInterval(() => (view?.timer ? fill(timerEl, h('small', null, view.timer.label), countdown(view.timer.endsAt)) : renderTimer()), 1000);
}

function shake(targetId) {
  const el = cards.get(targetId);
  if (!el) return;
  el.classList.remove('shake');
  void el.offsetWidth; // restart the animation (on an event, not per frame)
  el.classList.add('shake');
}

$('startBtn').addEventListener('click', async () => {
  unlock();
  startEl.hidden = true;
  keepAwake();
  try { await document.documentElement.requestFullscreen?.(); } catch { /* not allowed: fine */ }
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && startEl.hidden) keepAwake(); });

createGamepadMenuNav({
  getItems: () => (startEl.hidden ? [] : [$('startBtn')]),
  getInitialItem: (items) => items[0] || null,
});
