// TV: the world. Scene art or map, the party's health along the bottom, turn order in a fight,
// the join QR code in the lobby, and every big show moment.

import { connect, MODE } from './net.js';
import { h, fill, asset, portrait, healthBar, manaPips, scheduler, countdown, keepAwake } from './ui.js';
import { qrSvg } from './qr.js';
import { createStage } from './stagefx.js';
import { createBoardView } from './boardview.js';
import { unlock } from './sound.js';
import { createGamepadMenuNav } from '../../shared/gamepad-nav.js';
import { startLog, log } from './log.js';

startLog('tv');

const $ = (id) => document.getElementById(id);
const bgEl = $('bg');
const tvEl = bgEl.parentElement;
const titleEl = $('title');
const subEl = $('subtitle');
const timerEl = $('timer');
const clockEl = $('clock');
const midEl = $('mid');
const orderEl = $('order');
const partyEl = $('party');
const startEl = $('start');
const boardEl = $('board');
const boardView = createBoardView(boardEl, { label: 'Battle map with everyone\'s position' });

let view = null;
let lastQr = '';
let lastBg = '';
const cards = new Map();
const stage = createStage($('fx'), { onShake: shake });

connect({
  role: 'tv',
  onMessage(msg) {
    if (msg.type === 'view') { view = msg.view; stage.setView(view); render(); noteShowing(); }
    else if (msg.type === 'fx') for (const f of msg.fx) stage.handle(f);
  },
  onStatus(s) { $('startNote').textContent = s === 'online' ? 'TV screen · connected' : 'TV screen · waiting for the GM…'; },
});

// Log what the TV shows each time it changes (not every update), so "the TV showed the wrong
// thing" can be checked against what the GM did.
let showing = '';
function noteShowing() {
  const now = `${view.tv.mode}|${view.scene?.id || ''}|${view.board ? `${view.board.tokens.length} tokens` : 'no board'}|${view.encounter ? 'fight' : ''}`;
  if (now === showing) return;
  showing = now;
  log('showing', { mode: view.tv.mode, scene: view.scene?.id, board: view.board ? view.board.tokens.length : null, fight: view.encounter?.label || null });
}

const render = scheduler(() => {
  if (!view) return;
  const mode = view.tv.mode;
  const scene = view.scene;
  // A gridded map is drawn as a board with tokens; a plain map is just the background.
  const onBoard = mode === 'map' && !!view.board;
  const img = onBoard ? '' : mode === 'map' ? scene?.map : mode === 'scene' ? scene?.image : '';
  const bgKey = `${mode}|${img}`;
  if (bgKey !== lastBg) {
    lastBg = bgKey;
    bgEl.style.backgroundImage = img ? `url("${asset(view.assetBase, img)}")` : '';
    bgEl.classList.toggle('map', mode === 'map');
    tvEl.classList.toggle('map-mode', mode === 'map');
  }
  boardEl.hidden = !onBoard;
  if (onBoard) boardView.update(view.board, scene.map, view.assetBase);
  titleEl.textContent = mode === 'lobby' ? view.packTitle : scene?.title || view.packTitle;
  subEl.textContent = mode === 'lobby' ? '' : scene?.subtitle || '';

  if (mode === 'lobby') renderLobby();
  else { fill(midEl); lastQr = ''; }

  const enc = view.encounter;
  fill(orderEl, enc ? [
    h('div', { class: 'tv-steps' }, h('span', { class: 'tv-round' }, enc.round ? `Round ${enc.round}` : 'Ambush'), enc.phases.map((p) => h('span', { class: p.key === enc.phase ? 'now' : '' }, p.name))),
    enc.attacks.length ? h('div', { class: 'tv-attacks' }, enc.attacks.map((a) => h('span', { class: `atk ${a.status}` }, `${a.attacker} → ${a.target}`, h('small', null, ATTACK_STATUS[a.status] ?? ''))) ) : null,
  ] : null);

  cards.clear();
  fill(partyEl, view.crawlers.filter((c) => !c.absent).map((c) => {
    const isNow = !!enc && (enc.phase === 'act' || enc.phase === 'surprise') && c.actions > 0 && !c.down;
    const el = h('div', { class: `tv-crawler${isNow ? ' now' : ''}${c.down ? ' down' : ''}` },
      portrait(view.assetBase, c.portrait, c.name),
      h('div', { class: 'info' },
        h('b', null, c.name),
        healthBar(c.maxHp ? c.hp / c.maxHp : 0, c.boxes, `${c.name} health`),
        h('div', { class: 'meta' }, manaPips(c.mana, c.maxMana), enc ? h('span', { class: 'acts' }, '●'.repeat(c.actions)) : null, ' ', c.claimed ? '' : mode === 'lobby' ? 'not joined yet' : '', c.down ? (c.dying ? ` ☠ dying: ${c.dying}` : ' ☠') : '', c.effects.length ? ` ${c.effects.map((e) => `${e.kind === 'buff' ? '▲' : '▼'} ${e.name}`).join(' ')}` : '')),
    );
    cards.set(`c:${c.id}`, el);
    return el;
  }));
  renderTimer();
  renderClock();
});

const ATTACK_STATUS = { declared: '…', evading: '🎲', evaded: '🛡️', hit: '💥', rolling: '💥', done: '💥' };

function renderClock() {
  const c = view?.clock;
  if (!c || c.hoursLeft === null || c.hoursLeft === undefined) { clockEl.hidden = true; return; }
  clockEl.hidden = false;
  const day = c.dayHours || 24;
  const d = Math.floor(c.hoursLeft / day);
  fill(clockEl, h('small', null, `Floor ${c.floor} collapses in`), `${d ? `${d}d ` : ''}${c.hoursLeft % day}h`);
}

function renderLobby() {
  const url = MODE === 'party' && view.joinUrl ? view.joinUrl : '';
  if (url && url === lastQr && midEl.firstChild) { updateJoined(); return; }
  lastQr = url;
  fill(midEl, h('div', { class: 'lobby' },
    url ? h('div', { class: 'qr' }, qrSvg(url)) : h('div', { class: 'qr', style: { color: '#111', textAlign: 'center', fontSize: '1.4vw' } }, 'Sample mode', h('br'), 'Open play.html in another tab of this browser'),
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
