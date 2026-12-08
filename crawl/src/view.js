// What the TV, the table tablet and the phones are allowed to see. The GM console broadcasts
// publicView(state) after every change; it never contains GM notes, read-aloud text, monster
// stats or anything the players haven't been shown yet. Pure: no DOM.

import { describeTarget, currentTurnId, toHitExpr } from './state.js';
import { STAT_KEYS } from './pack.js';

export function publicView(state, idx, pack) {
  const scene = state.sceneId ? idx.scenes.get(state.sceneId) : null;
  const npc = state.table.npcId ? idx.npcs.get(state.table.npcId) : null;
  const turnId = currentTurnId(state);

  const crawlers = pack.crawlers.map((def) => {
    const live = state.crawlers[def.id];
    return {
      id: def.id,
      name: def.name,
      race: def.race || '',
      pronouns: def.pronouns || '',
      level: def.level ?? 1,
      crawlerNumber: def.crawlerNumber || '',
      class: def.class || '',
      floor: def.floor ?? 1,
      portrait: def.portrait || '',
      blurb: def.blurb || '',
      stats: STAT_KEYS.map((k) => ({ key: k, ...(def.stats?.[k] || {}) })),
      evade: def.evade ?? 0,
      armor: def.armor ?? 0,
      move: def.move ?? '',
      step: def.step ?? '',
      aiFavor: def.aiFavor ?? '',
      size: def.size || '',
      hp: live.hp,
      maxHp: def.health.max,
      boxes: def.health.boxes ?? 10,
      mana: live.mana,
      maxMana: def.mana?.max ?? 0,
      buffs: live.buffs,
      debuffs: live.debuffs,
      attacks: (def.attacks || []).map((a, i) => ({ index: i, name: a.name, toHit: toHitExpr(idx, a), damage: a.damage, effects: a.effects || '' })),
      inventory: live.inventory.map((slot) => {
        const it = idx.items.get(slot.itemId) || {};
        return { itemId: slot.itemId, qty: slot.qty, equipped: slot.equipped, name: it.name || slot.itemId, kind: it.kind || 'misc', rarity: it.rarity || '', icon: it.icon || '', text: it.text || '', equippable: !!it.equippable, usable: !!it.usable };
      }),
      achievements: live.achievements,
      pendingLoot: live.pendingLoot.map((p) => {
        const box = idx.lootBoxes.get(p.lootBoxId) || {};
        return { id: p.id, name: box.name || 'Loot box', tier: box.tier || 'bronze' };
      }),
      claimed: !!live.claimedBy,
      claimedBy: live.claimedBy,
      absent: live.absent,
      down: live.hp <= 0,
    };
  });

  let encounter = null;
  if (state.encounter) {
    const enc = state.encounter;
    encounter = {
      label: enc.label,
      round: enc.round,
      turnId,
      order: enc.order
        .filter((tid) => !enc.monsters[tid]?.hidden)
        .map((tid) => {
          const t = describeTarget(state, idx, tid);
          return t ? { id: tid, kind: t.kind, name: t.name, down: t.down } : null;
        })
        .filter(Boolean),
      monsters: Object.values(enc.monsters)
        .filter((m) => !m.hidden)
        .map((m) => {
          const def = idx.monsters.get(m.monsterId) || {};
          // Players see a health bar, not the monster's exact numbers.
          return { id: m.id, name: m.name, portrait: def.portrait || '', description: def.description || '', boss: !!def.boss, hpPct: m.maxHp ? m.hp / m.maxHp : 0, down: m.down, buffs: m.buffs, debuffs: m.debuffs };
        }),
    };
  }

  return {
    rev: state.rev,
    packTitle: pack.title,
    tiers: idx.tiers,
    scene: scene ? { id: scene.id, title: scene.title, subtitle: scene.subtitle || '', image: scene.image || '', map: scene.map || '' } : null,
    tv: state.tv,
    table: {
      mode: state.table.mode,
      npc: npc ? { id: npc.id, name: npc.name, portrait: npc.portrait || '', description: npc.description || '' } : null,
      line: state.table.line || '',
    },
    timer: state.timer,
    crawlers,
    encounter,
    queue: state.queue.map((q) => ({ id: q.id, crawlerId: q.crawlerId, summary: q.summary, status: q.status })),
    rolls: state.rolls
      .filter((r) => r.status === 'waiting' && r.crawlerId)
      .map((r) => ({ id: r.id, crawlerId: r.crawlerId, label: r.label, expr: r.expr, purpose: r.purpose })),
    feed: state.feed.slice(-10),
  };
}
