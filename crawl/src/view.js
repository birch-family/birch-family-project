// What the TV, the table tablet and the phones are allowed to see. The GM console broadcasts
// publicView(state) after every change; it never contains GM notes, read-aloud text, monster
// stats, Difficulties or anything the players haven't been shown yet. Pure: no DOM.

import { describeTarget, toHitExpr, evadeExpr, effectPenalty } from './state.js';
import { STAT_KEYS } from './pack.js';
import { PHASES, phaseName, degreeName, isSuccess } from './rules.js';
import { hasD20 } from './dice.js';

const publicEffect = (e) => ({ id: e.id, name: e.name, kind: e.kind, text: e.text || '', rounds: e.rounds ?? null });

export function publicView(state, idx, pack) {
  const scene = state.sceneId ? idx.scenes.get(state.sceneId) : null;
  const npc = state.table.npcId ? idx.npcs.get(state.table.npcId) : null;
  const rules = idx.rules;

  const crawlers = pack.crawlers.map((def) => {
    const live = state.crawlers[def.id];
    const pen = effectPenalty(live.effects);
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
      evadeExpr: evadeExpr(idx, def, pen),
      armor: def.armor ?? 0,
      move: def.move ?? '',
      step: def.step ?? '',
      aiFavor: def.aiFavor ?? '',
      favor: live.favor,
      size: def.size || '',
      hp: live.hp,
      maxHp: def.health.max,
      boxes: def.health.boxes ?? 10,
      mana: live.mana,
      maxMana: def.mana?.max ?? 0,
      penalty: pen,
      effects: live.effects.map(publicEffect),
      actions: live.actions,
      attacks: (def.attacks || []).map((a, i) => ({ index: i, name: a.name, toHit: toHitExpr(idx, a, pen), damage: a.damage, effects: a.effects || '' })),
      skills: (def.skills || []).map((k) => {
        const mod = k.stat ? def.stats?.[k.stat]?.mod ?? 0 : 0;
        return { name: k.name, rank: k.rank, stat: k.stat || '', mod, check: k.stat ? k.rank + mod + pen : null, type: k.type || (k.stat ? '' : 'Passive'), notes: k.notes || '' };
      }),
      notes: (def.notes || []).map((n) => ({ title: n.title, text: n.text })),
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
      dying: live.effects.find((e) => e.effectId === 'dying')?.rounds ?? null,
    };
  });

  let encounter = null;
  if (state.encounter) {
    const enc = state.encounter;
    encounter = {
      label: enc.label,
      round: enc.round,
      phase: enc.phase,
      phaseName: phaseName(enc.phase, rules),
      phases: (enc.phase === 'surprise' ? ['surprise', ...PHASES] : PHASES).map((p) => ({ key: p, name: phaseName(p, rules) })),
      monsters: Object.values(enc.monsters)
        .filter((m) => !m.hidden)
        .map((m) => {
          const def = idx.monsters.get(m.monsterId) || {};
          // Players see a health bar, not the monster's exact numbers.
          return { id: m.id, name: m.name, portrait: def.portrait || '', description: def.description || '', boss: !!def.boss, hpPct: m.maxHp ? m.hp / m.maxHp : 0, boxes: def.health?.boxes ?? 10, down: m.down, effects: m.effects.map(publicEffect) };
        }),
      // Mob attacks this round. The Difficulty stays with the GM.
      attacks: enc.attacks.map((a) => ({
        id: a.id,
        attackerId: a.attackerId,
        attacker: describeTarget(state, idx, a.attackerId)?.name ?? '?',
        attack: a.attackName,
        targetId: a.targetId,
        target: describeTarget(state, idx, a.targetId)?.name ?? '?',
        status: a.status,
        result: a.result,
        area: a.area,
        free: a.free && a.tries === 0,
        retry: a.status === 'hit' && !!a.freeFailed && a.tries === 1,
      })),
    };
  }

  const crawlerRolls = state.rolls.filter((r) => r.crawlerId);
  return {
    rev: state.rev,
    packTitle: pack.title,
    tiers: idx.tiers,
    clock: { floor: state.clock.floor, hoursLeft: state.clock.hoursLeft, dayHours: rules.dayHours },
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
    rolls: crawlerRolls
      .filter((r) => r.status === 'waiting')
      .map((r) => ({ id: r.id, crawlerId: r.crawlerId, label: r.label, expr: r.expr, purpose: r.purpose, rerolled: r.rerolled })),
    // Finished rolls the GM hasn't settled yet: the roller may spend AI Favor before the
    // announcement; after a failed announcement the others may Intervene.
    openRolls: crawlerRolls
      .filter((r) => r.status === 'done' && !r.decided && r.purpose !== 'damage')
      .map((r) => ({
        id: r.id,
        crawlerId: r.crawlerId,
        label: r.label,
        total: r.total,
        natural: r.result?.natural ?? null,
        announced: r.announced,
        degree: r.announced ? r.degree : null,
        degreeName: r.announced ? degreeName(r.degree, rules) : '',
        success: r.announced ? isSuccess(r.degree) : null,
        canFavor: !r.announced && !r.rerolled && hasD20(r.expr) && r.result?.natural !== 'min',
        window: r.window,
        intervening: !!r.intervening,
      })),
    feed: state.feed.slice(-10),
    reference: (pack.reference || []).filter((r) => r.audience !== 'gm').map((r) => ({ id: r.id, title: r.title, body: r.body || [] })),
  };
}
