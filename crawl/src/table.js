// Table tablet: what the party is facing. In a fight, the monsters with health bars; when talking,
// the NPC's portrait and what they just said.

import { connect, deviceId } from './net.js';
import { h, btn, fill, portrait, healthBar, scheduler, keepAwake } from './ui.js';
import { createStage } from './stagefx.js';
import { unlock } from './sound.js';
import { createGamepadMenuNav } from '../../shared/gamepad-nav.js';
import { applyVersionPills } from '../../shared/version.js';

applyVersionPills();
import { startLog, log } from './log.js';
import { roomStatus, toneOf } from './status.js';

startLog('table');
keepAwake(); // the screen stays on while the game is open (awake.js)

const $ = (id) => document.getElementById(id);
const wrapEl = $('wrap');
const startEl = $('start');
let view = null;
const cards = new Map();
// The TV plays the big moments; the table only does boss intros and hit/miss/down callouts.
const stage = createStage($('fx'), { big: true, small: true, onShake: shake });
const TABLE_FX = new Set(['boss', 'hit', 'miss', 'down', 'damage', 'evaded', 'declare']);

const net = connect({
  role: 'table',
  onMessage(msg) {
    if (msg.type === 'view') { view = msg.view; stage.setView(view); render(); noteShowing(); }
    else if (msg.type === 'fx') for (const f of msg.fx) if (TABLE_FX.has(f.kind)) stage.handle(f);
  },
  onStatus(s) { $('startNote').textContent = s === 'online' ? 'Connected. Monsters and NPCs show up here.' : 'Waiting for the GM…'; },
});

// Log what the table shows each time it changes (not every update).
let showing = '';
function noteShowing() {
  const now = `${view.table.mode}|${view.table.npc?.id || ''}|${view.encounter?.label || ''}`;
  if (now === showing) return;
  showing = now;
  log('showing', { mode: view.table.mode, npc: view.table.npc?.id || null, fight: view.encounter?.label || null });
}

// The System's card (autopilot's story steps). With phones at the table, each player taps Ready on
// their own; the table only moves a card on when nobody has a phone (or on purpose, for everyone).
function promptBox(compact = false) {
  const p = view.prompt;
  if (!p) return null;
  const go = () => net.send({ type: 'intent', by: deviceId(), action: { type: 'continue', promptId: p.id } }).catch(() => {});
  const phones = (p.ready?.length || 0) + (p.waiting?.length || 0);
  const tone = toneOf(p);
  const npc = p.tone === 'npc' ? view.table.npc : null;
  return h('div', { class: `table-card tone-${p.tone || 'system'}${compact ? ' compact' : ''}` },
    npc ? portrait(view.assetBase, npc.portrait, npc.name, 'portrait card-face') : null,
    h('div', { class: 'kicker' }, `${tone.icon} ${tone.label}`),
    h('h2', null, p.title),
    p.text ? h('p', { class: 'text' }, p.text) : null,
    p.question ? h('p', null, h('b', null, p.question), p.answer ? ` ${p.answer.map((x) => x.name).join(', ') || 'Nobody'}` : ' (answer on a phone)') : null,
    p.results.length ? h('p', null, p.results.map((x) => `${x.name} ${x.total} ${x.degreeName}`).join(' · ')) : null,
    p.canContinue && phones ? h('p', { class: 'ready-line' }, p.ready.length ? `✓ Ready: ${p.ready.join(', ')}${p.waiting.length ? ` · waiting on ${p.waiting.join(', ')}` : ''}` : 'Talk it over, then everyone taps Ready on their phone.') : null,
    p.canContinue && phones ? btn('Move on for everyone', () => { if (confirm('Move on without waiting for everyone’s Ready?')) go(); }, { class: 'ghost small' }) : null,
    p.canContinue && !phones ? btn('Continue ➜', go, { class: 'primary' }) : null);
}

/** What the game is waiting on, over everything else (the same words as the TV and phones). */
function nowLine() {
  const st = roomStatus(view);
  return st ? h('div', { class: `table-now${st.hot ? ' hot' : ''}`, 'aria-live': 'polite' }, `${st.icon} ${st.text}`) : null;
}

const render = scheduler(() => {
  if (!view) return;
  cards.clear();
  const mode = view.table.mode;
  const enc = view.encounter;
  // a fight is on: the table shows it, whatever else was up
  if (enc) {
    fill(wrapEl,
      nowLine(),
      view.prompt ? promptBox(true) : null,
      h('div', { class: 'table-head' }, h('h1', null, enc.label), h('span', { class: 'phase-pill' }, enc.phaseName), h('span', { class: 'muted' }, enc.round ? `Round ${enc.round}` : 'Ambush!')),
      h('div', { class: 'opps' }, enc.monsters.map((m) => {
        const aims = enc.attacks.filter((a) => a.attackerId === m.id);
        const el = h('div', { class: `opp${m.boss ? ' boss' : ''}${m.down ? ' down' : ''}${aims.length ? ' now' : ''}` },
          portrait(view.assetBase, m.portrait, m.name),
          h('h2', null, m.name),
          m.down ? null : healthBar({ hp: m.hp, max: m.maxHp, label: `${m.name} health` }),
          aims.length && !m.down ? h('div', { class: 'aims' }, aims.map((a) => h('div', null, `⚔️ ${a.attack} → ${a.target}`))) : null,
          m.description ? h('div', { class: 'desc' }, m.description) : null,
          m.effects.length ? h('div', { class: 'effects' }, m.effects.map((e) => h('span', { class: `pill tag-${e.kind}` }, `${e.kind === 'buff' ? '▲' : '▼'} ${e.name}`))) : null,
        );
        cards.set(m.id, el);
        return el;
      })),
    );
  } else if (view.prompt) {
    fill(wrapEl, nowLine(), promptBox());
  } else if (mode === 'npc' && view.table.npc) {
    const npc = view.table.npc;
    fill(wrapEl, nowLine(), h('div', { class: 'npc' },
      portrait(view.assetBase, npc.portrait, npc.name),
      h('div', null,
        h('h2', null, npc.name),
        npc.description ? h('p', { class: 'desc' }, npc.description) : null,
        view.table.line ? h('div', { class: 'speech', role: 'status' }, `“${view.table.line}”`) : null,
      ),
    ));
  } else {
    fill(wrapEl, nowLine(), h('div', { class: 'table-idle' }, h('div', null, h('h2', null, view.scene?.title || view.packTitle), h('p', null, view.autopilot?.on ? '🤖 Autopilot is running the game.' : 'Nothing is trying to kill you. Yet.'))));
  }
});

function shake(targetId) {
  const el = cards.get(targetId);
  if (!el) return;
  el.classList.remove('shake');
  void el.offsetWidth;
  el.classList.add('shake');
}

$('startBtn').addEventListener('click', async () => {
  unlock();
  startEl.hidden = true;
  keepAwake();
  try { await document.documentElement.requestFullscreen?.(); } catch { /* fine */ }
});

createGamepadMenuNav({
  getItems: () => (startEl.hidden ? Array.from(wrapEl.querySelectorAll('button')) : [$('startBtn')]),
  getInitialItem: (items) => items[0] || null,
});
