// The GM's coach: what to do next. Two parts, both worked out from the game state (pure, no DOM):
//
//  sceneGuide: a scene's checklist ("beats") from the pack, with the step that's up now, the
//    book's GM Tips, and what comes after the scene. A beat may carry a "do": a button that does
//    the step (narrate, show someone on the table, send a message, start the fight, award…).
//
//  fightGuide: in a fight, what this step of the round needs before "Next step" (who still has
//    to declare, Evade, roll damage, act), the rules that matter right now (a Boss acts once per
//    crawler, Regeneration, dying counters), and the encounter's own prompts from the pack
//    ("round 3: the mobs retreat", "first mob down: whoever killed it gets marked").
//
// Pack format (all optional):
//   scene.goal   "What this scene is for" (one line)
//   scene.beats  [{ text, tip?, do? }]   do: { narrate: true | [paragraph indexes] } · { npc, line? }
//                · { approach: npcId } (on the map they appear at grid.npcs[npcId] and walk up to the party)
//                · { announce: id } · { fight: encounterId, ambush? } · { achievement: id, pick? }
//                · { loot: id, pick? } (everyone at the table, or pick: the GM ticks who)
//                · { bossIntro: monsterId } · { timer: minutes, label? } · { tv: 'scene'|'map'|'lobby' }
//                · { timer: minutes, race: true, label?, done? } (a countdown the story runs against: play goes
//                  on while it ticks; done is what the TV says once it's out) · { timer: 'off' }
//                · { clock: hours | null } (the floor clock; null takes it off the screens)
//                · { rest: 'short'|'long'|… } · { scene: sceneId } · { sitOut: 'unclaimed' } (crawlers with no phone)
//   scene.tips   [{ title, text }]        the book's GM Tip boxes
//   scene.next   scene id that follows (default: the next scene in the list); "breakMinutes" for the
//                brain break before it
//   effect.fightWarning  "text with {who}": shown while declaring, naming crawlers who have the effect
//   encounter.guide [{ when, text, do? }] when: { round: n } · { fromRound: n } · { downs: n }
//                · { firstDown: true } · { bigHitOn: monsterId } · { phase: step }
//                · { timeUp: true } (a race's countdown has run out: the floor is collapsing) (all must hold)
//                text may use {killer} / {by} (who did it) and {round}. say / sayTitle: what the
//                players are told (autopilot sends it to the TV and phones as a System message).
//                do: { effect: effectId, on: 'killer'|'by'|'all' } · { announce: id } · { achievement: id, on }
//                · { endFight: true }

import { PHASES } from './rules.js';

/** The steps of a scene with the one that's up now. */
export function sceneGuide(state, idx, sceneId) {
  const scene = idx.scenes.get(sceneId);
  if (!scene) return null;
  const done = new Set(state.beats?.[sceneId] || []);
  const beats = (scene.beats || []).map((b, index) => ({ index, text: b.text, tip: b.tip || '', do: b.do || null, done: done.has(index) }));
  const current = beats.find((b) => !b.done) || null;
  const nextId = nextSceneId(idx, sceneId);
  return {
    sceneId,
    goal: scene.goal || '',
    beats,
    current,
    count: beats.length,
    doneCount: beats.filter((b) => b.done).length,
    complete: beats.length > 0 && !current,
    tips: (scene.tips || []).filter((t) => t && (t.title || t.text)),
    next: nextId ? { id: nextId, title: idx.scenes.get(nextId).title } : null,
    breakMinutes: Number(scene.breakMinutes) || 0,
  };
}

/**
 * Which Read aloud paragraphs to narrate now, so nothing is read twice or before its step.
 * A step with do.narrate [i, j] owns those paragraphs. The Read aloud box's 🎙️ Narrate reads the
 * current step's paragraphs if that step narrates; otherwise the unread paragraphs no step owns.
 * `step(i)` tells whether step i's own paragraphs were all read already (it can just be ticked).
 * @returns {{ now: number[], read: number[], owner: (number|null)[], again: boolean, stepRead: (beat) => boolean }}
 */
export function readAloudPlan(state, idx, sceneId) {
  const scene = idx.scenes.get(sceneId);
  const n = scene?.readAloud?.length || 0;
  const read = (state.readAloud?.[sceneId] || []).filter((i) => i < n);
  const done = new Set(read);
  const owner = Array.from({ length: n }, () => null);
  const beats = scene?.beats || [];
  beats.forEach((b, bi) => {
    const d = b.do?.narrate;
    for (const i of Array.isArray(d) ? d : d ? [...owner.keys()] : []) if (i < n && owner[i] === null) owner[i] = bi;
  });
  const paras = (d) => (Array.isArray(d) ? d.filter((i) => i < n) : d ? [...owner.keys()] : []);
  const stepRead = (beat) => { const p = paras(beat?.do?.narrate); return p.length > 0 && p.every((i) => done.has(i)); };
  const g = sceneGuide(state, idx, sceneId);
  const cur = g?.current?.do?.narrate ? paras(g.current.do.narrate).filter((i) => !done.has(i)) : [];
  let now = cur.length ? cur : owner.map((o, i) => (o === null && !done.has(i) ? i : -1)).filter((i) => i >= 0);
  // everything that's due has been read: the button reads it all again, on purpose
  const again = !now.length;
  if (again) now = [...owner.keys()];
  return { now, read, owner, again, stepRead };
}

/** The scene after this one: scene.next, or the next in the list (null at the end). */
export function nextSceneId(idx, sceneId) {
  const scene = idx.scenes.get(sceneId);
  if (!scene || scene.next === null) return null;
  if (scene.next && idx.scenes.has(scene.next)) return scene.next;
  const ids = [...idx.scenes.keys()];
  return ids[ids.indexOf(sceneId) + 1] ?? null;
}

const name = (state, idx, tid) => {
  if (!tid) return 'whoever did it'; // damage typed in by hand doesn't say who
  if (tid.startsWith('c:')) return idx.crawlers.get(tid.slice(2))?.name ?? 'someone';
  return state.encounter?.monsters[tid]?.name ?? 'someone';
};

const list = (names) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** Does an encounter prompt's "when" hold right now? Returns the facts it refers to, or null. */
function matches(when = {}, enc, { timer = null, now = 0 } = {}) {
  const facts = {};
  if (when.timeUp && !(timer?.race && timer.endsAt <= now)) return null;
  if (when.round !== undefined && enc.round !== when.round) return null;
  if (when.fromRound !== undefined && enc.round < when.fromRound) return null;
  if (when.phase !== undefined && enc.phase !== when.phase) return null;
  const downs = enc.downs || [];
  if (when.downs !== undefined && downs.length < when.downs) return null;
  if (when.firstDown) {
    if (!downs.length) return null;
    facts.killer = downs[0].by;
  }
  if (when.bigHitOn !== undefined) {
    const hit = (enc.bigHits || []).find((x) => x.monsterId === when.bigHitOn);
    if (!hit) return null;
    facts.by = hit.by;
  }
  return facts;
}

/**
 * What the GM should do in this step of the fight. Returns null outside a fight, else
 * { phase, round, items: [{ key, text, tone, do? }], ready } where tone is 'do' (needs doing before
 * Next step), 'rule' (a reminder), 'warn' (something urgent) or 'story' (the adventure's own
 * prompt); `ready` says the step's work is done and Next step is safe. Items with a key can be
 * ticked off (state.encounter.ticked) and then stop showing.
 */
export function fightGuide(state, idx, now = Date.now()) {
  const enc = state.encounter;
  if (!enc) return null;
  const items = [];
  const ticked = new Set(enc.ticked || []);
  const push = (item) => { if (!item.key || !ticked.has(item.key)) items.push(item); };
  const present = Object.entries(state.crawlers).filter(([, c]) => !c.absent);
  const standing = present.filter(([, c]) => c.hp > 0);
  const mobs = Object.values(enc.monsters).filter((m) => !m.down && !m.hidden);
  const attacks = enc.attacks || [];
  const rules = idx.rules || {};
  let ready = true;

  // the adventure's own prompts for this fight
  const encDef = enc.encounterId ? idx.scenes.get(enc.sceneId)?.encounters?.find((e) => e.id === enc.encounterId) : null;
  (encDef?.guide || []).forEach((g, i) => {
    const facts = matches(g.when, enc, { timer: state.timer, now });
    if (!facts) return;
    const text = String(g.text || '')
      .replace(/\{killer\}/g, name(state, idx, facts.killer))
      .replace(/\{by\}/g, name(state, idx, facts.by))
      .replace(/\{round\}/g, String(enc.round));
    const target = g.do?.on === 'killer' ? facts.killer : g.do?.on === 'by' ? facts.by : null;
    const fill = (t) => String(t || '').replace(/\{killer\}/g, name(state, idx, facts.killer)).replace(/\{by\}/g, name(state, idx, facts.by)).replace(/\{round\}/g, String(enc.round));
    push({ key: `pack:${i}${g.when?.round === undefined && g.when?.fromRound !== undefined ? `:r${enc.round}` : ''}`, tone: 'story', text, do: g.do ? { ...g.do, targetId: target } : null, say: g.say ? fill(g.say) : '', sayTitle: g.sayTitle || '', walk: g.walk || null });
  });

  // A fight is sized for everyone who isn't sitting out. Crawlers with no phone are companions:
  // autopilot plays them; with it off, the GM does.
  const phones = present.filter(([, c]) => c.claimedBy);
  const noPhone = present.filter(([, c]) => !c.claimedBy);
  if (phones.length && noPhone.length && enc.round <= 1 && !state.autopilot?.on) {
    push({ key: 'no-phone', tone: 'warn', text: `${list(noPhone.map(([cid]) => idx.crawlers.get(cid)?.name))} ${noPhone.length === 1 ? 'has' : 'have'} no phone: ${noPhone.length === 1 ? 'they’re' : 'they’re'} in this fight too, and it was sized for all ${present.length}. Play them for the table, or turn on 🤖 Autopilot and they fight on their own.` });
  }
  if (!mobs.length && Object.keys(enc.monsters).length) {
    push({ tone: 'do', text: 'Every mob is down. Tap End fight, then hand out what the scene gives (see the checklist).', do: { endFight: true } });
  }

  // An effect can carry a warning for the GM while a crawler has it ("every mob goes after {who}").
  if (enc.phase === 'declare' || enc.phase === 'surprise') {
    for (const def of idx.effects.values()) {
      if (!def.fightWarning) continue;
      const who = present.filter(([, c]) => c.effects.some((e) => e.effectId === def.id));
      if (who.length) push({ tone: 'warn', text: def.fightWarning.replaceAll('{who}', list(who.map(([cid]) => idx.crawlers.get(cid)?.name))) });
    }
  }

  switch (enc.phase) {
    case 'surprise': {
      const left = standing.filter(([, c]) => c.actions > 0).map(([cid, c]) => `${idx.crawlers.get(cid)?.name} (${c.actions})`);
      push({ tone: 'rule', text: 'Surprise: the crawlers got the drop on them. Each crawler gets one free action before the mobs do anything.' });
      if (left.length) { ready = false; push({ tone: 'do', text: `Still to act: ${list(left)}. Their actions show up under Player actions on the right.` }); }
      break;
    }
    case 'declare': {
      const declared = new Map();
      for (const a of attacks) declared.set(a.attackerId, (declared.get(a.attackerId) || 0) + 1);
      const crawlersUp = standing.length;
      const waiting = [];
      for (const m of mobs) {
        const def = idx.monsters.get(m.monsterId) || {};
        const n = declared.get(m.id) || 0;
        if (def.boss) {
          // Elites and Bosses: one action per crawler a round (GM Toolkit, Running mobs)
          const want = Math.max(1, present.length);
          push({ tone: 'rule', text: `${m.name} is a Boss: one action per crawler, so ${want} this round (attacks, or a special like Commanding). ${n} declared.` });
          if (n < 1) waiting.push(m.name);
        } else if (!n) waiting.push(m.name);
      }
      if (mobs.some((m) => !idx.monsters.get(m.monsterId)?.boss)) push({ tone: 'rule', text: 'Ordinary mobs get one Move and one attack each. Spread them over the crawlers they can reach: the closest, the biggest threat, or whoever annoyed them.' });
      if (waiting.length) { ready = false; push({ tone: 'do', text: `Pick a target and an attack for ${list(waiting)} (the ⚔️ buttons on each mob below). The phones see what's coming.` }); }
      else if (mobs.length) push({ tone: 'do', text: '✓ Every mob has its attack. Press Next step: the crawlers react.' });
      if (!crawlersUp) push({ tone: 'warn', text: 'Every crawler is down. Heal someone fast, or the fight is lost.' });
      break;
    }
    case 'react': {
      const open = attacks.filter((a) => a.status === 'declared' || a.status === 'evading');
      if (open.length) {
        ready = false;
        const per = new Map();
        for (const a of open) per.set(a.targetId, (per.get(a.targetId) || 0) + 1);
        const noPhone = [...per.keys()].filter((tid) => !state.crawlers[tid.slice(2)]?.claimedBy).map((tid) => name(state, idx, tid));
        push({ tone: 'do', text: `Waiting on ${list([...per].map(([tid, n]) => `${name(state, idx, tid)}${n > 1 ? ` (${n})` : ''}`))}: Evade (costs an action) or take the hit.${noPhone.length ? ` No phone: tap 🛡️ Evade or Takes it for ${list(noPhone)}.` : ''}` });
      } else if (attacks.length) push({ tone: 'do', text: '✓ Everyone has answered. Press Next step: the mobs strike.' });
      else push({ tone: 'do', text: 'No attacks this round. Press Next step.' });
      push({ tone: 'rule', text: 'Now is when Interrupts happen: Evade, Catcher (take a hit for a neighbor), Taunt (pull an attack onto you), Heal, Intervene. Each one uses one of their two actions.', key: `react-rule:${enc.round}` });
      break;
    }
    case 'resolve': {
      const hits = attacks.filter((a) => a.status === 'hit');
      const rolling = attacks.filter((a) => a.status === 'rolling');
      if (hits.length) { ready = false; push({ tone: 'do', text: `Roll damage for ${hits.length} hit${hits.length === 1 ? '' : 's'} (🎲 Roll damage on each, then Apply on the right). Armor and slots are worked out for you.` }); }
      if (rolling.length) { ready = false; push({ tone: 'do', text: `${rolling.length} damage roll${rolling.length === 1 ? '' : 's'} waiting: apply ${rolling.length === 1 ? 'it' : 'them'} on the right.` }); }
      if (!hits.length && !rolling.length) push({ tone: 'do', text: '✓ All damage is in. Press Next step: the crawlers act.' });
      break;
    }
    case 'act': {
      const left = standing.filter(([, c]) => c.actions > 0).map(([cid, c]) => `${idx.crawlers.get(cid)?.name} ${'●'.repeat(c.actions)}`);
      const queued = (state.queue || []).filter((q) => q.status === 'pending' || q.status === 'rolling').length;
      const deciding = (state.rolls || []).filter((r) => r.status === 'waiting' || (r.status === 'done' && !r.decided)).length;
      if (queued) { ready = false; push({ tone: 'do', text: `${queued} action${queued === 1 ? '' : 's'} waiting under Player actions (right). Attacks: 🎲 Roll to hit.` }); }
      if (deciding) { ready = false; push({ tone: 'do', text: `${deciding} roll${deciding === 1 ? '' : 's'} to settle on the right.` }); }
      if (left.length) ready = false;
      if (left.length) push({ tone: queued ? 'rule' : 'do', text: `Actions left: ${list(left)}. Ask each player what they do (attack, cast, move, drink a potion, Look for Clues…).` });
      else if (!queued && !deciding) push({ tone: 'do', text: '✓ Everyone has acted. Press Next step: clean up.' });
      push({ tone: 'rule', text: 'Advantage on an attack: the target is 2+ sizes bigger, the attacker is unseen, or has high ground. Disadvantage: cover, darkness, 2+ sizes smaller, ranged inside a foe’s reach.', key: `adv-rule:${enc.round}` });
      break;
    }
    case 'cleanup': {
      for (const [cid, c] of present) {
        const def = idx.crawlers.get(cid);
        for (const e of c.effects) if (e.roundDamage) push({ tone: 'do', key: `dot:${cid}:${e.id}:${enc.round}`, text: `${def.name}: ${e.name} deals ${e.roundDamage} now (🎲 on the effect).` });
        const dying = c.effects.find((e) => e.effectId === 'dying');
        if (dying && c.hp <= 0) push({ tone: 'warn', text: `${def.name} is dying: ${dying.rounds ?? '?'} round${dying.rounds === 1 ? '' : 's'} left. Heal at least one slot (potion, Heal, First Aid) to save them.` });
        const regen = (def.skills || []).find((k) => /^regeneration$/i.test(k.name) && k.rank > 0);
        if (regen && c.hp > 0 && c.hp < def.health.max) push({ tone: 'do', key: `regen:${cid}:${enc.round}`, text: `${def.name}: Regeneration heals 1 slot (+${Math.max(1, Math.round(def.health.max / (def.health.boxes || 10)))}).`, do: { heal: `c:${cid}`, amount: Math.max(1, Math.round(def.health.max / (def.health.boxes || 10))) } });
      }
      for (const m of mobs) for (const e of m.effects) if (e.roundDamage) push({ tone: 'do', key: `dot:${m.id}:${e.id}:${enc.round}`, text: `${m.name}: ${e.name} deals ${e.roundDamage} now (🎲 on the effect).` });
      if (mobs.length) push({ tone: 'do', text: `Press Next step to start round ${enc.round + 1}.` });
      break;
    }
    default:
      break;
  }
  if (!PHASES.includes(enc.phase) && enc.phase !== 'surprise') ready = false;
  return { phase: enc.phase, round: enc.round, items, ready };
}
