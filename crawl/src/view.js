// What the TV, the table tablet and the phones are allowed to see. The GM console broadcasts
// publicView(state) after every change; it never contains GM notes, read-aloud text, monster
// stats, Difficulties or anything the players haven't been shown yet. Pure: no DOM.

import { describeTarget, toHitExpr, evadeExpr, effectPenalty, boardKey, lootOpensHere } from './state.js';
import { getItemDef, effectiveCrawler } from './gear.js';
import { STAT_KEYS } from './pack.js';
import { PHASES, phaseName, degreeName, isSuccess } from './rules.js';
import { hasD20 } from './dice.js';
import { gridOf, center, tokenScale, initials } from './board.js';
import { playerDeadlines } from './autopilot.js';
import { voters, readyState, describeRest, TAKEOVER_MS } from './group.js';
import { evadeAdvice } from './advice.js';
import { publicVeteran } from './veteran.js';
import { moveActionFt, stepFt } from './range.js';
import { poisOf, poiOpen, searchesOf, poiTaken } from './roam.js';

/** The number a roll needs to reach (its Difficulty), or null: damage and help have none. */
const needOf = (r) => (r.purpose !== 'damage' && r.purpose !== 'intervene' && Number.isFinite(r.difficulty) ? r.difficulty : null);
const publicEffect = (e) => ({ id: e.id, name: e.name, kind: e.kind, text: e.text || '', rounds: e.rounds ?? null });

/** The phone's "worth evading?" line for an attack aimed at a crawler, or null. */
function incomingAdvice(state, idx, a) {
  const cid = a.targetId?.startsWith('c:') ? a.targetId.slice(2) : null;
  const live = cid && state.crawlers[cid];
  const def = cid && idx.crawlers.get(cid);
  const m = state.encounter?.monsters[a.attackerId];
  const atk = m && idx.monsters.get(m.monsterId)?.attacks?.[a.attack];
  if (!live || !def || !atk) return null;
  const eff = effectiveCrawler(def, live, state, idx);
  return evadeAdvice({
    evadeMod: (eff.evade ?? 0) + effectPenalty(live.effects), difficulty: a.difficulty, damage: atk.damage, area: a.area,
    free: a.free && a.tries === 0, hp: live.hp, floor: state.clock?.floor ?? 1, bigMargin: idx.rules.bigMargin,
  });
}

export function publicView(state, idx, pack) {
  const scene = state.sceneId ? idx.scenes.get(state.sceneId) : null;
  const npc = state.table.npcId ? idx.npcs.get(state.table.npcId) : null;
  const rules = idx.rules;

  const crawlers = pack.crawlers.map((def) => {
    const live = state.crawlers[def.id];
    const pen = effectPenalty(live.effects);
    const eff = effectiveCrawler(def, live, state, idx);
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
      art: def.art || '', // full-body picture for the TV's story stage
      poses: def.poses || null,
      hotlist: def.hotlist || null,
      blurb: def.blurb || '',
      stats: STAT_KEYS.map((k) => ({ key: k, ...(eff.stats?.[k] || def.stats?.[k] || {}) })),
      evade: eff.evade ?? 0,
      evadeExpr: evadeExpr(idx, { ...def, evade: eff.evade }, pen),
      armor: eff.armor ?? 0,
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
      attacks: (eff.attacks || []).map((a, i) => ({ index: i, name: a.name, rank: a.rank ?? null, statMod: a.statMod ?? null, mana: a.mana ?? null, toHit: toHitExpr(idx, a, pen), damage: a.damage, effects: a.effects || '', type: a.type || null, icon: a.icon || null, range: a.range ?? null, fromItem: a.fromItem || null, fromItemName: a.fromItemName || null })),
      moveFt: moveActionFt(def),
      stepFt: stepFt(def),
      skills: (eff.skills || []).map((k) => {
        const mod = k.stat ? eff.stats?.[k.stat]?.mod ?? 0 : 0;
        return { name: k.name, rank: k.rank, stat: k.stat || '', mod, check: k.stat ? k.rank + mod + pen : null, type: k.type || (k.stat ? '' : 'Passive'), notes: k.notes || '', fromItem: k.fromItem || null };
      }),
      notes: (def.notes || []).map((n) => ({ title: n.title, text: n.text })),
      inventory: live.inventory.map((slot) => {
        const it = getItemDef(state, idx, slot.itemId) || {};
        return { itemId: slot.itemId, qty: slot.qty, equipped: slot.equipped, name: it.name || slot.itemId, kind: it.kind || 'misc', slot: it.slot || '', rarity: it.rarity || '', icon: it.icon || '', text: it.text || '', equippable: !!it.equippable, usable: !!it.usable, custom: !!it.custom, twoHanded: !!it.twoHanded, heal: it.use?.healSlots ? { manaCost: it.use.manaCost || 0 } : null };
      }),
      achievements: live.achievements,
      kills: live.kills || [],
      pendingLoot: live.pendingLoot.map((p) => {
        const box = idx.lootBoxes.get(p.lootBoxId) || {};
        return { id: p.id, name: box.name || 'Loot box', tier: box.tier || 'bronze' };
      }),
      claimed: !!live.claimedBy,
      claimedBy: live.claimedBy,
      absent: live.absent,
      away: !!live.away,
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
          // Its health and its Evade (the number to hit it) are on show, like a crawler's, so
          // everyone can follow the fight and check a hit or a miss.
          return { id: m.id, name: m.name, hp: Math.max(0, m.hp), maxHp: m.maxHp, evade: Number.isFinite(def.evade) ? def.evade : null, portrait: def.portrait || '', description: def.description || '', look: def.look || null, size: def.size ?? null, boss: !!def.boss, hpPct: m.maxHp ? m.hp / m.maxHp : 0, boxes: def.health?.boxes ?? 10, down: m.down, effects: m.effects.map(publicEffect) };
        }),
      // Mob attacks this round, with the number an Evade needs.
      attacks: enc.attacks.map((a) => ({
        id: a.id,
        need: Number.isFinite(a.difficulty) ? a.difficulty : null,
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
        // Evade or take it, and the odds in words
        advice: a.status === 'declared' ? incomingAdvice(state, idx, a) : null,
      })),
    };
  }

  // The battle map: every token on the current scene's board, in map pixels.
  let board = null;
  const grid = gridOf(scene);
  if (grid) {
    const tokens = [];
    const crawlerIndex = new Map(pack.crawlers.map((c, i) => [c.id, i]));
    for (const [tokenId, cell] of Object.entries(state.board?.[boardKey(idx, scene.id)] || {})) {
      let t = null;
      if (tokenId.startsWith('c:')) {
        const cid = tokenId.slice(2);
        const def = idx.crawlers.get(cid);
        const live = state.crawlers[cid];
        if (!def || !live || live.absent) continue;
        t = { kind: 'crawler', crawlerId: cid, name: def.name, portrait: def.portrait || '', scale: tokenScale(def.size), down: live.hp <= 0, color: crawlerIndex.get(cid) };
      } else if (tokenId.startsWith('n:')) {
        const npc = idx.npcs.get(tokenId.slice(2));
        if (!npc) continue;
        t = { kind: 'npc', name: npc.name, portrait: npc.portrait || '', scale: tokenScale(npc.size), down: false };
      } else if (tokenId.startsWith('q:')) {
        // a chase's quarry or pursuer (chase.js): a monster running on the map, not in a fight
        const def = idx.monsters.get(tokenId.slice(2).split(':')[0]);
        if (!def) continue;
        t = { kind: 'monster', name: def.name, portrait: def.portrait || '', scale: tokenScale(def.size), down: false, boss: false };
      } else {
        const m = state.encounter?.monsters[tokenId];
        if (!m || m.hidden) continue;
        const def = idx.monsters.get(m.monsterId) || {};
        t = { kind: 'monster', name: m.name, portrait: def.portrait || '', scale: tokenScale(def.size), down: m.down, boss: !!def.boss };
      }
      tokens.push({ id: tokenId, label: initials(t.name), col: cell.col, row: cell.row, ...center(grid, cell), ...t });
    }
    const proposals = [];
    for (const [cid, p] of Object.entries(state.proposals || {})) {
      const def = idx.crawlers.get(cid);
      if (!def || p.sceneId !== scene.id || state.crawlers[cid]?.absent) continue;
      proposals.push({ crawlerId: cid, tokenId: `c:${cid}`, name: def.name, col: p.col, row: p.row, ...center(grid, p), color: crawlerIndex.get(cid) });
    }
    // points of interest (roam.js): where they are and whether they're still there to search. A
    // hidden one is sent too: each phone shows it only once its token is close (the TV never does
    // until it's been searched).
    const pois = poisOf(scene).filter((x) => poiOpen(state, scene.id, x) || searchesOf(state, scene.id, x.id).length).map((x) => ({
      id: x.id, label: x.label, icon: x.icon, button: x.button, col: x.col, row: x.row, ...center(grid, x), hidden: x.hidden,
      open: poiOpen(state, scene.id, x) && !poiTaken(state, scene.id, x), searched: searchesOf(state, scene.id, x.id).map((y) => y.crawlerId),
    }));
    board = { pois, proposals, approval: state.moveApproval || 'auto', grid: { type: grid.type, cols: grid.cols, rows: grid.rows, width: grid.width, height: grid.height, cell: grid.cell, r: grid.r, feet: grid.feet, ...(grid.mask ? { mask: grid.mask } : {}) }, tokens };
  }

  const crawlerRolls = state.rolls.filter((r) => r.crawlerId);
  return {
    rev: state.rev,
    packTitle: pack.title,
    packLogo: pack.logo || '',
    cover: pack.cover || '',
    tiers: idx.tiers,
    clock: { floor: state.clock.floor, hoursLeft: state.clock.hoursLeft, dayHours: rules.dayHours },
    scene: scene ? { id: scene.id, title: scene.title, subtitle: scene.subtitle || '', image: scene.image || '', map: scene.map || '' } : null,
    lootOpens: lootOpensHere(idx, state.sceneId),
    tv: state.tv,
    board,
    // a chase is running on the map: the TV keeps the board up through its cards
    chase: !!(state.chase && scene && state.chase.sceneId === scene.id && grid),
    // a story step's stage directions played (tokens walked, something went off): the TV keeps the
    // map up while that step's card is on
    staging: !!(state.staging && scene && grid && state.staging.sceneId === scene.id && (!state.prompt || (state.prompt.sceneId === scene.id && state.prompt.index === state.staging.index))),
    // free to look around until someone walks out a door (autopilot moves the party on then)
    explore: state.exploring && scene && state.exploring === scene.id && grid?.exits?.length
      ? { exits: grid.exits.map((e) => ({ to: e.to, title: idx.scenes.get(e.to)?.title || '', label: e.label, cells: e.cells })) }
      : null,
    // free roam (roam.js): no Ready to wait on; meet at the gate, or tap "Let's move on"
    roam: state.roam && scene && state.roam.sceneId === scene.id ? {
      title: state.roam.title, text: state.roam.text, label: state.roam.label, until: state.roam.until, leaveAt: state.roam.leaveAt,
      gate: grid ? state.roam.gate.map((c) => ({ col: c.col, row: c.row, ...center(grid, c) })) : [],
      leave: Object.keys(state.roam.leave || {}).map((cid) => ({ id: cid, name: idx.crawlers.get(cid)?.name ?? cid })),
    } : null,
    // what each crawler found at a point of interest: each phone shows its own crawler's only
    // (a finder may tell the party; until then the others only know they searched)
    finds: publicFinds(state, idx),
    table: {
      mode: state.table.mode,
      npc: npc ? { id: npc.id, name: npc.name, portrait: npc.portrait || '', description: npc.description || '' } : null,
      line: state.table.line || '',
    },
    timer: state.timer,
    crawlers,
    encounter,
    queue: state.queue.map((q) => ({ id: q.id, crawlerId: q.crawlerId, summary: q.summary, status: q.status, inFight: !!q.inFight })),
    rolls: crawlerRolls
      .filter((r) => r.status === 'waiting')
      .map((r) => ({ id: r.id, crawlerId: r.crawlerId, label: r.label, expr: r.expr, purpose: r.purpose, rerolled: r.rerolled, need: needOf(r) })),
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
        need: needOf(r),
        announced: r.announced,
        degree: r.announced ? r.degree : null,
        degreeName: r.announced ? degreeName(r.degree, rules) : '',
        success: r.announced ? isSuccess(r.degree) : null,
        canFavor: !r.announced && !r.rerolled && hasD20(r.expr) && r.result?.natural !== 'min',
        window: r.window,
        intervening: !!r.intervening,
      })),
    // the veteran companion (veteran.js)
    veteran: publicVeteran(state, idx),
    // what's been said, for the phones' Chat tab (transcript.js): who said it, with their picture
    said: (state.said || []).slice(-40).map((e) => {
      const def = e.kind === 'npc' ? idx.npcs.get(e.who) : e.who ? idx.crawlers.get(e.who) : null;
      return { ...e, name: def?.name ?? '', portrait: def?.portrait ?? '' };
    }),
    // Autopilot (never its handoff notes: those are for the GM) and the card it puts up.
    autopilot: { on: !!state.autopilot?.on, deadlines: playerDeadlines(state) },
    // how slowly the TV plays a fight (showtime.js), and when it'll be done with what's happened so far
    fight: { pace: state.fightPace || 'slow', showUntil: state.encounter ? state.showUntil || 0 : 0 },
    prompt: publicPrompt(state, idx),
    rest: publicRest(state, idx),
    // phones asking to take over a crawler someone else holds (the holder's phone answers)
    takeovers: Object.entries(state.takeovers || {}).map(([cid, t]) => ({ crawlerId: cid, by: t.by, until: t.at + TAKEOVER_MS })),
    actionsPerRound: rules.actionsPerRound,
    reference: (pack.reference || []).filter((r) => r.audience !== 'gm').map((r) => ({ id: r.id, title: r.title, body: r.body || [] })),
  };
}

/** Every crawler's finds, newest first: [{ id, crawlerId, label, title, ok, text, items, status, shared }]. */
function publicFinds(state, idx) {
  return (state.searches || []).slice(-30).reverse().map((x) => {
    const poi = poisOf(idx.scenes.get(x.sceneId)).find((p) => p.id === x.poiId);
    const done = x.status === 'done';
    const items = done && x.ok && poi ? [...poi.give.map((g) => `${g.qty > 1 ? `${g.qty}× ` : ''}${idx.items.get(g.itemId)?.name ?? g.itemId}`), ...(poi.loot ? [idx.lootBoxes.get(poi.loot)?.name ?? 'a loot box'] : []), ...(poi.refill ? ['full mana'] : [])] : [];
    return {
      id: x.id, crawlerId: x.crawlerId, sceneId: x.sceneId, label: poi?.label ?? '', title: poi?.title ?? '', status: x.status, ok: x.ok, shared: !!x.shared,
      text: done ? (x.ok ? poi?.find : poi?.miss) || (x.ok ? 'You found something.' : 'Nothing here… this time.') : '', items,
    };
  });
}

/** Resting: the rests on offer (what each does), a vote under way, a rest in progress. */
function publicRest(state, idx) {
  const rules = idx.rules;
  const effects = [...idx.effects.values()];
  const name = (cid) => idx.crawlers.get(cid)?.name ?? cid;
  const v = state.restVote;
  const r = state.resting;
  return {
    options: Object.entries(rules.rests || {}).map(([kind, x]) => ({ kind, label: x.label || kind, hours: x.hours || 0, what: describeRest(x, kind, effects) })),
    vote: v ? {
      id: v.id, kind: v.kind, label: rules.rests[v.kind]?.label || v.kind, hours: rules.rests[v.kind]?.hours || 0, by: v.by, byName: name(v.by), status: v.status, until: v.until,
      votes: voters(state).map((cid) => ({ id: cid, name: name(cid), yes: !!v.votes[cid] })),
    } : null,
    resting: r ? { kind: r.kind, label: r.label, hours: r.hours, done: r.done, nextAt: r.nextAt } : null, // never the GM's plan
    cooldownUntil: state.restCooldownUntil || 0,
  };
}

/** The card on the TV and phones (autopilot's story steps): text, a question, the rolls it asked for. */
function publicPrompt(state, idx) {
  const p = state.prompt;
  if (!p) return null;
  const nameOf = (cid) => (cid === 'gm' ? 'the GM' : cid === 'table' ? 'the table' : idx.crawlers.get(cid)?.name ?? '');
  const open = state.rolls.filter((r) => r.promptId === p.id && (r.status === 'waiting' || !r.decided));
  const rolling = open.filter((r) => r.crawlerId).map((r) => r.crawlerId);
  // the System still working it out: rolls not sent yet, damage or more story still to come
  const working = (p.awaitRolls && !p.rolled && (!p.question || !!p.answer)) || (p.awaitAfter && !p.after) || open.some((r) => !r.crawlerId);
  return {
    id: p.id,
    title: p.title,
    text: p.text,
    tone: p.tone || null,
    question: p.question,
    multi: p.multi,
    answer: p.answer ? p.answer.map((cid) => ({ id: cid, name: nameOf(cid) })) : null,
    answeredBy: p.answeredBy ? nameOf(p.answeredBy) : '',
    results: (p.results || []).map((x) => ({ crawlerId: x.crawlerId, name: nameOf(x.crawlerId), total: x.total, degreeName: degreeName(x.degree, idx.rules), success: x.success })),
    rolling: rolling.map(nameOf),
    continued: p.continued,
    // Ready taps: the card moves on when every phone is ready (or the table / GM moves it on)
    ready: readyState(state, p).ready.map(nameOf),
    readyIds: Object.keys(p.ready || {}),
    waiting: readyState(state, p).waiting.map(nameOf),
    changeable: !!p.answer && !p.rolled && !p.continued && !state.rolls.some((r) => r.promptId === p.id),
    continuedBy: p.continuedBy ? nameOf(p.continuedBy) : '',
    canContinue: !p.continued && (!p.question || !!p.answer) && !rolling.length && !working,
    // a chase leg's roles (roam.js): who's on each, and how each went once the rolls are in
    stations: p.stations ? p.stations.map((x) => ({ ...x, crew: Object.entries(p.picks || {}).filter(([, id]) => id === x.id).map(([cid]) => ({ id: cid, name: nameOf(cid) })), result: p.outcome?.[x.id]?.result || null })) : null,
    picking: !!p.stations && !p.rolled,
  };
}
