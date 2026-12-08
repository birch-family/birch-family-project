// Table tablet: what the party is facing. In a fight, the monsters with health bars; when talking,
// the NPC's portrait and what they just said.

import { connect } from './net.js';
import { h, fill, portrait, healthBar, scheduler, keepAwake } from './ui.js';
import { createStage } from './stagefx.js';
import { unlock } from './sound.js';
import { createGamepadMenuNav } from '../../shared/gamepad-nav.js';

const $ = (id) => document.getElementById(id);
const wrapEl = $('wrap');
const startEl = $('start');
let view = null;
const cards = new Map();
// The TV plays the big moments; the table only does boss intros and hit/miss/down callouts.
const stage = createStage($('fx'), { big: true, small: true, onShake: shake });
const TABLE_FX = new Set(['boss', 'hit', 'miss', 'down', 'damage']);

connect({
  role: 'table',
  onMessage(msg) {
    if (msg.type === 'view') { view = msg.view; stage.setView(view); render(); }
    else if (msg.type === 'fx') for (const f of msg.fx) if (TABLE_FX.has(f.kind)) stage.handle(f);
  },
  onStatus(s) { $('startNote').textContent = s === 'online' ? 'Connected. Monsters and NPCs show up here.' : 'Waiting for the GM…'; },
});

const render = scheduler(() => {
  if (!view) return;
  cards.clear();
  const mode = view.table.mode;
  const enc = view.encounter;
  if (mode === 'encounter' && enc) {
    fill(wrapEl,
      h('div', { class: 'table-head' }, h('h1', null, enc.label), h('span', { class: 'muted' }, `Round ${enc.round}`)),
      h('div', { class: 'opps' }, enc.monsters.map((m) => {
        const el = h('div', { class: `opp${m.boss ? ' boss' : ''}${m.down ? ' down' : ''}${enc.turnId === m.id ? ' now' : ''}` },
          portrait(view.assetBase, m.portrait, m.name),
          h('h2', null, m.name),
          m.down ? null : healthBar(m.hpPct, 10, `${m.name} health`),
          m.description ? h('div', { class: 'desc' }, m.description) : null,
          m.buffs.length || m.debuffs.length ? h('div', { class: 'effects' }, m.buffs.map((b) => h('span', { class: 'pill tag-buff' }, `▲ ${b}`)), m.debuffs.map((b) => h('span', { class: 'pill tag-debuff' }, `▼ ${b}`))) : null,
        );
        cards.set(m.id, el);
        return el;
      })),
    );
  } else if (mode === 'npc' && view.table.npc) {
    const npc = view.table.npc;
    fill(wrapEl, h('div', { class: 'npc' },
      portrait(view.assetBase, npc.portrait, npc.name),
      h('div', null,
        h('h2', null, npc.name),
        npc.description ? h('p', { class: 'desc' }, npc.description) : null,
        view.table.line ? h('div', { class: 'speech', role: 'status' }, `“${view.table.line}”`) : null,
      ),
    ));
  } else {
    fill(wrapEl, h('div', { class: 'table-idle' }, h('div', null, h('h2', null, view.scene?.title || view.packTitle), h('p', null, 'Nothing is trying to kill you. Yet.'))));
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
  getItems: () => (startEl.hidden ? [] : [$('startBtn')]),
  getInitialItem: (items) => items[0] || null,
});
