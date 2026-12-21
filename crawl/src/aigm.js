// AI Game Master (Hybrid Autopilot): lets Gemini adjudicate unexpected player prompts, request
// real DCC skill/stat rolls, and narrate tailored outcomes with strict mechanical guardrails.
// Pure helpers + browser-safe REST client (POST /v1beta/interactions). API key stays strictly
// in the GM browser's localStorage and is never stored in game state or sent to phones.

import { STAT_KEYS, STAT_NAMES } from './pack.js';
import { difficultyFor, degreeName, slotSize } from './rules.js';
import { withMod } from './dice.js';
import { castFor } from './voices.js';
import { applyPronunciations, pronunciationStyleHint } from './pronounce.js';
import { getItemDef, effectiveCrawler, sanitizeCustomItem } from './gear.js';

export const AI_GM_MODELS = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Recommended · Fast & Sharp)' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon (Frontier Storytelling · Paid)' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (Deepest Reasoning · Paid)' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (Budget · Free & Paid)' },
];

/** Official Gemini API standard rates per 1M tokens (USD, output includes thinking tokens). */
export const AI_MODEL_PRICING = {
  'gemini-3.5-flash-lite': { inPerM: 0.50, outPerM: 2.50 },
  'gemini-3.6-flash': { inPerM: 1.00, outPerM: 5.00 },
  'gemini-3.8-flash': { inPerM: 1.50, outPerM: 7.50 },
  'gemini-4-hydrogen': { inPerM: 1.50, outPerM: 7.50 },
  'gemini-4-neon': { inPerM: 3.00, outPerM: 15.00 },
  'gemini-4-carbon': { inPerM: 4.00, outPerM: 20.00 },
};

/** Extract token counts from a Gemini Interactions REST response (handles both usage schemas). */
export function parseInteractionsUsage(j) {
  const u = j?.usage || j?.usageMetadata || j?.usage_metadata || null;
  if (!u || typeof u !== 'object') return null;
  const inputTokens = Number(u.total_input_tokens ?? u.input_tokens ?? u.promptTokenCount ?? 0) || 0;
  const thoughtTokens = Number(u.total_thought_tokens ?? u.thought_tokens ?? u.thoughtsTokenCount ?? 0) || 0;
  const rawOut = Number(u.total_output_tokens ?? u.output_tokens ?? u.candidatesTokenCount ?? 0) || 0;
  // Interactions API bills thinking tokens at the output rate; avoid double-counting if already included
  const outputTokens = u.total_output_tokens !== undefined ? rawOut : rawOut + thoughtTokens;
  const totalTokens = Number(u.total_tokens ?? u.totalTokenCount ?? (inputTokens + outputTokens)) || (inputTokens + outputTokens);
  return { inputTokens, outputTokens, thoughtTokens, totalTokens };
}

/** Estimate USD cost for a Gemini call from its model ID and parsed token usage. */
export function estimateAiCostUsd(model, usage) {
  if (!usage) return 0;
  const rate = AI_MODEL_PRICING[model] || AI_MODEL_PRICING['gemini-4-hydrogen'];
  const inCost = ((Number(usage.inputTokens) || 0) / 1_000_000) * rate.inPerM;
  const outCost = ((Number(usage.outputTokens) || 0) / 1_000_000) * rate.outPerM;
  return Number((inCost + outCost).toFixed(6));
}

export const AI_TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'];

export const AI_GM_DEFAULTS = {
  enabled: false,
  mode: 'copilot', // 'copilot' (draft & tap Approve) | 'auto' (runs hands-off with Autopilot)
  model: 'gemini-3.8-flash',
  liveVoice: true,
};

const INTERACTIONS_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const BLOCKED_RARITIES = new Set(['gold', 'legendary', 'celestial', 'mythic']);

export function cleanAiSettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const model = AI_GM_MODELS.some((m) => m.id === r.model) ? r.model : AI_GM_DEFAULTS.model;
  return {
    enabled: !!r.enabled,
    mode: r.mode === 'auto' ? 'auto' : 'copilot',
    model,
    liveVoice: r.liveVoice !== undefined ? !!r.liveVoice : AI_GM_DEFAULTS.liveVoice,
  };
}

/**
 * Find the next table moment that needs AI GM judgment, or null if deterministic Autopilot / UI
 * should continue normally.
 *   1. A settled custom roll that the AI GM requested (r.status === 'done' && r.decided && r.aiPlan)
 *   2. A pending freeform player prompt (q.status === 'pending' && q.action.kind === 'other')
 */
export function aiTarget(state, idx, { handledRolls = new Set(), heldQueueIds = new Set() } = {}) {
  if (!state || !idx) return null;
  for (const r of state.rolls || []) {
    if (r.status === 'done' && r.decided && r.aiPlan && !handledRolls.has(r.id)) {
      return {
        kind: 'outcome',
        key: `r:${r.id}`,
        rollId: r.id,
        crawlerId: r.crawlerId || null,
        label: r.label || 'Custom roll',
        total: r.total,
        difficulty: r.difficulty ?? null,
        degree: r.degree || null,
        degreeName: r.degree ? degreeName(r.degree, idx.rules) : null,
        natural: r.result?.natural || null,
        bonuses: (r.bonuses || []).map((b) => ({ label: b.label, value: b.value })),
        aiPlan: r.aiPlan,
      };
    }
  }
  for (const q of state.queue || []) {
    if (q.status === 'pending' && q.action?.kind === 'other' && !heldQueueIds.has(q.id)) {
      return {
        kind: 'prompt',
        key: `q:${q.id}`,
        queueId: q.id,
        crawlerId: q.crawlerId,
        text: String(q.action.text || q.summary || '').trim(),
        suggestedRoll: q.action.roll || null,
        inFight: !!q.inFight,
      };
    }
  }
  return null;
}

/** Compact JSON snapshot of the table for Gemini (no secret keys, token-lean). */
export function buildAiContext(state, idx, pack, target) {
  const scene = state.sceneId ? idx.scenes.get(state.sceneId) : null;
  const floor = state.clock?.floor ?? 1;
  const safeItems = (pack?.items || [])
    .filter((it) => !BLOCKED_RARITIES.has(String(it.rarity || '').toLowerCase()))
    .slice(0, 40)
    .map((it) => ({ id: it.id, name: it.name, kind: it.kind || 'misc' }));
  const party = Object.entries(state.crawlers || {})
    .filter(([, c]) => !c.absent)
    .map(([cid, c]) => {
      const def = idx.crawlers.get(cid);
      const eff = def ? effectiveCrawler(def, c, state, idx) : null;
      return {
        id: cid,
        name: def?.name || cid,
        race: def?.race || '',
        hp: c.hp,
        maxHp: def?.health?.max ?? 10,
        mana: c.mana,
        favor: c.favor,
        effects: (c.effects || []).map((e) => e.name),
        stats: Object.fromEntries(STAT_KEYS.map((k) => [k, eff?.stats?.[k]?.mod ?? def?.stats?.[k]?.mod ?? 0])),
        skills: (eff?.skills || def?.skills || []).slice(0, 14).map((s) => `${s.name} (rank ${s.rank}, ${s.stat || 'passive'})`),
        items: (c.inventory || []).slice(0, 12).map((sl) => `${getItemDef(state, idx, sl.itemId)?.name || sl.itemId}${sl.equipped ? ' [equipped]' : ''}${sl.qty > 1 ? ` ×${sl.qty}` : ''}`),
      };
    });
  const npcsHere = (scene?.npcs || [])
    .map((id) => idx.npcs.get(id))
    .filter(Boolean)
    .map((n) => ({ id: n.id, name: n.name, description: n.description || '' }));
  const enc = state.encounter
    ? {
        label: state.encounter.label,
        round: state.encounter.round,
        phase: state.encounter.phase,
        monsters: Object.values(state.encounter.monsters || {}).map((m) => ({
          id: m.id, monsterId: m.monsterId, name: m.name, hp: m.hp, maxHp: m.maxHp, down: !!m.down,
        })),
      }
    : null;
  const cp = state.campaign
    ? {
        phase: state.campaign.phase,
        guide: state.campaign.guide || null,
        hudLocked: !!(idx.campaign?.hudLock && !state.campaign.hudUnlocked),
        flags: Object.keys(state.campaign.world?.flags || {}),
        quests: (idx.campaign?.quests || []).map((q) => ({ id: q.id, title: q.title, done: !!state.campaign.quests?.[q.id] })),
        crossroadsIds: (idx.campaign?.crossroads || []).map((c) => c.id),
      }
    : null;

  return {
    adventure: { title: pack?.title || 'Crawl Night', floor, hoursLeft: state.clock?.hoursLeft ?? null },
    scene: scene
      ? {
          id: scene.id,
          title: scene.title,
          goal: scene.goal || '',
          saferoom: !!scene.saferoom,
          readAloud: (scene.readAloud || []).slice(0, 3),
          gmNotes: (scene.gmNotes || []).slice(0, 4),
          encounters: (scene.encounters || []).map((e) => ({ id: e.id, label: e.label || e.id })),
          pois: (scene.pois || []).map((p) => ({ id: p.id, label: p.label })),
        }
      : null,
    npcsHere,
    encounter: enc,
    campaign: cp,
    party,
    validIds: {
      itemIds: safeItems.map((x) => x.id),
      npcIds: [...idx.npcs.keys()],
      encounterIds: (scene?.encounters || []).map((e) => e.id),
      sceneIds: (pack?.scenes || []).map((s) => s.id),
      crossroadsIds: (idx.campaign?.crossroads || []).map((c) => c.id),
    },
    recentLog: (state.log || []).slice(-10).map((l) => l.text),
    target,
  };
}

const EFFECT_ITEM_SCHEMA = {
  type: 'object',
  properties: {
    type: {
      type: 'string',
      enum: ['hp', 'favor', 'give-item', 'create-item', 'effect-add', 'spend-hours', 'flag', 'encounter-start', 'crossroads-open', 'set-scene'],
    },
    targetId: { type: 'string', description: 'Crawler id (e.g. "c:<crawlerId>") or monster id (e.g. "m1") for hp/effect-add.' },
    crawlerId: { type: 'string', description: 'Crawler id (without c:) for favor/give-item/create-item.' },
    delta: { type: 'number', description: 'HP change, favor delta (-1..1), or hours spent (0.25..1).' },
    itemId: { type: 'string', description: 'Valid itemId from validIds.itemIds.' },
    qty: { type: 'integer' },
    name: { type: 'string', description: 'Short name for effect-add or create-item.' },
    kind: { type: 'string', enum: ['buff', 'debuff', 'weapon', 'armor', 'consumable', 'misc'] },
    rarity: { type: 'string', enum: ['common', 'uncommon', 'rare'] },
    icon: { type: 'string' },
    text: { type: 'string' },
    dr: { type: 'integer' },
    evade: { type: 'integer' },
    damage: { type: 'string', description: 'Weapon damage for create-item, e.g. "1d4 + STR" or "1d6".' },
    hitStat: { type: 'string', enum: ['str', 'int', 'con', 'dex', 'cha'] },
    damageType: { type: 'string' },
    statBonusKey: { type: 'string', enum: ['str', 'int', 'con', 'dex', 'cha'] },
    statBonusVal: { type: 'integer' },
    grantSkillName: { type: 'string' },
    grantSkillStat: { type: 'string', enum: ['str', 'int', 'con', 'dex', 'cha'] },
    adv: { type: 'string', enum: ['adv', 'dis'] },
    rounds: { type: 'integer' },
    flag: { type: 'string', description: 'Campaign flag key for flag effect.' },
    encounterId: { type: 'string', description: 'Valid encounterId from validIds.encounterIds.' },
    surprise: { type: 'string', enum: ['crawlers', 'mobs', ''] },
    crossroadsId: { type: 'string', description: 'Valid crossroadsId from validIds.crossroadsIds.' },
    sceneId: { type: 'string', description: 'Valid sceneId from validIds.sceneIds.' },
  },
  required: ['type'],
};

export const PROMPT_SCHEMA = {
  type: 'object',
  properties: {
    decision: { type: 'string', enum: ['roll', 'resolve'] },
    speaker: { type: 'string', enum: ['system', 'narrator', 'npc'] },
    npcId: { type: 'string' },
    title: { type: 'string' },
    narration: { type: 'string' },
    gmNote: { type: 'string' },
    roll: {
      type: 'object',
      properties: {
        skill: { type: 'string' },
        stat: { type: 'string', enum: ['str', 'int', 'con', 'dex', 'cha'] },
        difficulty: { type: 'integer' },
        adv: { type: 'string', enum: ['adv', 'dis', ''] },
        label: { type: 'string' },
        onSuccess: { type: 'string' },
        onFail: { type: 'string' },
      },
      required: ['stat', 'difficulty', 'label', 'onSuccess', 'onFail'],
    },
    effects: { type: 'array', items: EFFECT_ITEM_SCHEMA },
  },
  required: ['decision', 'speaker', 'title', 'narration', 'gmNote'],
};

export const OUTCOME_SCHEMA = {
  type: 'object',
  properties: {
    speaker: { type: 'string', enum: ['system', 'narrator', 'npc'] },
    npcId: { type: 'string' },
    title: { type: 'string' },
    narration: { type: 'string' },
    gmNote: { type: 'string' },
    effects: { type: 'array', items: EFFECT_ITEM_SCHEMA },
  },
  required: ['speaker', 'title', 'narration', 'gmNote'],
};

const SYSTEM_INSTRUCTION = [
  'You are the Game Master and darkly funny Dungeon AI host for Crawl Night (Dungeon Crawler Carl tabletop RPG).',
  'Players are around a family TV + phones. Keep TV narration punchy, vivid, and 1 to 3 short sentences (under 320 chars) so it reads aloud cleanly.',
  'DCC Floor One rules: checks roll 1d20 + skill rank + stat mod vs Difficulty (10 easy, 12 standard, 14 hard, 16 very hard). Natural 20 or beat by 5+ = Major Success; Natural 1 or miss by 5+ = Major Fail.',
  'Never break the story or soft-lock the party. Say "yes, and…" or "roll for it" when an outcome is uncertain or dramatic; resolve directly without a roll if it is trivial, purely dialogue with an NPC, or obviously impossible.',
  'If the player speaks to an NPC present in npcsHere, set speaker="npc" and npcId to that NPC id and answer in character.',
  'Only use IDs that appear verbatim in validIds or party/encounter. For custom improvised loot (like a hidden dagger or quirky magic trinket found during a search), use type="create-item" with modest Floor-appropriate stats (1d4–1d8 weapon, optional +1 stat/DR/evade, optional Rank 1 skill). Keep mechanical effects fair and modest for Floor One.',
  'Return valid JSON matching the requested schema only.',
].join('\n');

export function buildAiRequest(state, idx, pack, target) {
  const ctx = buildAiContext(state, idx, pack, target);
  const actor = target.crawlerId ? (idx.crawlers.get(target.crawlerId)?.name || target.crawlerId) : 'A crawler';
  const prompt = target.kind === 'prompt'
    ? [
        `Player prompt from ${actor} (id: "${target.crawlerId}"): "${target.text}"`,
        target.suggestedRoll ? `Player suggested rolling: ${JSON.stringify(target.suggestedRoll)}` : 'Player did not pick a specific roll.',
        'Decide whether this needs a skill/stat roll ("decision": "roll") or resolves right away ("decision": "resolve").',
        'If "roll", fill the "roll" object with the best stat (and matching skill name if applicable), Floor-appropriate difficulty (10-16), short label, and concise onSuccess/onFail stakes. Give a short setup narration.',
        'If "resolve", narrate what happens and include any fair mechanical effects.',
        `Table state JSON:\n${JSON.stringify(ctx)}`,
      ].join('\n\n')
    : [
        `Custom roll settled for ${actor} (id: "${target.crawlerId}"):`,
        `Original player prompt: "${target.aiPlan?.promptText || target.label}"`,
        `Roll: "${target.label}" → total ${target.total}${Number.isFinite(target.difficulty) ? ` vs Difficulty ${target.difficulty}` : ''} → ${target.degreeName || target.degree || 'done'}${target.natural === 'max' ? ' (NATURAL 20!)' : target.natural === 'min' ? ' (NATURAL 1!)' : ''}.`,
        target.bonuses?.length ? `Bonuses/Intervenes: ${target.bonuses.map((b) => `${b.label} +${b.value}`).join(', ')}` : '',
        `Planned stakes — On success: ${target.aiPlan?.onSuccess || 'succeeds'} | On fail: ${target.aiPlan?.onFail || 'fails with a snag'}`,
        'Narrate the vivid outcome in 1-3 punchy sentences and emit fair mechanical effects matching the degree of success/failure so the story keeps moving forward.',
        `Table state JSON:\n${JSON.stringify(ctx)}`,
      ].filter(Boolean).join('\n\n');

  return {
    systemInstruction: SYSTEM_INSTRUCTION,
    userPrompt: prompt,
    schema: target.kind === 'prompt' ? PROMPT_SCHEMA : OUTCOME_SCHEMA,
  };
}

/**
 * Validate and compile Gemini's JSON ruling into safe, whitelisted Crawl Night reducer actions.
 * Pure: enforces Floor 1 safety caps so the LLM can never corrupt state or insta-kill a crawler.
 */
export function compileAiRuling(raw, target, state, idx) {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'AI returned an empty ruling' };
  const warnings = [];
  const actions = [];
  const floor = state.clock?.floor ?? 1;
  const rules = idx.rules;
  const str = (v, n) => String(v ?? '').trim().slice(0, n);
  const cid = target.crawlerId && state.crawlers?.[target.crawlerId] ? target.crawlerId : null;
  const cDef = cid ? idx.crawlers.get(cid) : null;

  const speakerRaw = ['system', 'narrator', 'npc'].includes(raw.speaker) ? raw.speaker : 'system';
  const npcId = speakerRaw === 'npc' && raw.npcId && idx.npcs.has(raw.npcId) ? raw.npcId : null;
  const speaker = npcId ? 'npc' : (speakerRaw === 'npc' ? 'system' : speakerRaw);
  const npcDef = npcId ? idx.npcs.get(npcId) : null;
  const title = str(raw.title || (npcDef ? npcDef.name : '🤖 The System AI'), 70) || '🤖 The System AI';
  const narration = str(raw.narration, 420);
  const gmNote = str(raw.gmNote, 240);

  if (target.kind === 'prompt' && raw.decision === 'roll' && raw.roll && cid && cDef) {
    const eff = effectiveCrawler(cDef, state.crawlers[cid], state, idx);
    const rSpec = raw.roll;
    const skillName = str(rSpec.skill, 50);
    const matchedSkill = skillName ? (eff.skills || []).find((k) => k.name.toLowerCase() === skillName.toLowerCase()) : null;
    const statKey = STAT_KEYS.includes(rSpec.stat) ? rSpec.stat : (matchedSkill?.stat || 'dex');
    const statMod = eff.stats?.[statKey]?.mod ?? 0;
    const expr = matchedSkill?.stat
      ? withMod('1d20', (matchedSkill.rank || 0) + statMod)
      : withMod('1d20', statMod);
    const untrained = !!skillName && !matchedSkill?.stat;
    const rawDiff = Number(rSpec.difficulty);
    const fallbackDiff = difficultyFor(matchedSkill ? 'unopposed' : 'stat', floor, 0, rules.difficultyBase);
    const difficulty = Number.isFinite(rawDiff) ? Math.max(8, Math.min(18, Math.round(rawDiff))) : fallbackDiff;
    const adv = rSpec.adv === 'adv' ? (untrained ? null : 'adv') : (rSpec.adv === 'dis' || untrained ? 'dis' : null);
    const label = str(rSpec.label || `${matchedSkill?.name || STAT_NAMES[statKey] || 'Check'}: ${target.text}`, 80);

    if (narration) {
      if (npcId) actions.push({ type: 'table', mode: 'npc', npcId, line: narration });
      actions.push({ type: 'announce', title, text: narration });
    }
    actions.push({
      type: 'request-roll',
      crawlerId: cid,
      queueId: target.queueId,
      label,
      expr,
      difficulty,
      adv,
      statCheck: !matchedSkill,
      aiPlan: {
        promptText: str(target.text, 240),
        onSuccess: str(rSpec.onSuccess || 'It works!', 180),
        onFail: str(rSpec.onFail || 'It goes sideways.', 180),
      },
    });
    return {
      ok: true,
      decision: 'roll',
      title,
      narration,
      speaker,
      npcId,
      gmNote,
      rollInfo: { label, expr, difficulty, adv, onSuccess: str(rSpec.onSuccess, 180), onFail: str(rSpec.onFail, 180) },
      summary: `Roll ${expr} vs ${difficulty} (${label})`,
      actions,
      warnings,
    };
  }

  // Otherwise resolve directly (prompt -> resolve, or outcome -> resolve)
  if (narration) {
    if (npcId) actions.push({ type: 'table', mode: 'npc', npcId, line: narration });
    actions.push({ type: 'announce', title, text: narration });
  }

  const effects = Array.isArray(raw.effects) ? raw.effects : [];
  let applied = 0;
  const pushMech = (a) => { actions.push(a); applied += 1; };
  for (const ef of effects) {
    if (applied >= 5) break;
    if (!ef || typeof ef !== 'object') continue;
    switch (ef.type) {
      case 'hp': {
        const tid = str(ef.targetId, 40) || (cid ? `c:${cid}` : '');
        const delta = Math.round(Number(ef.delta) || 0);
        if (!tid || !delta) break;
        if (tid.startsWith('c:')) {
          const tcid = tid.slice(2);
          const live = state.crawlers?.[tcid];
          const def = idx.crawlers.get(tcid);
          if (!live || !def) { warnings.push(`Skipped unknown crawler ${tid}`); break; }
          const slot = slotSize(def.health.max, def.health.boxes ?? 10);
          const cap = Math.max(1, slot * 2);
          let clamped = Math.max(-cap, Math.min(cap, delta));
          // Guardrail: an improvised stunt/hazard never drops a standing crawler to 0 HP
          if (clamped < 0 && live.hp > 1 && live.hp + clamped < 1) {
            clamped = -(live.hp - 1);
            warnings.push('Capped hazard damage so crawler stays above 0 HP');
          }
          if (clamped) pushMech({ type: 'hp', targetId: tid, delta: clamped });
        } else if (state.encounter?.monsters?.[tid]) {
          const m = state.encounter.monsters[tid];
          if (m.down) break;
          const cap = Math.max(2, Math.ceil((m.maxHp || 4) * 0.75));
          const clamped = Math.max(-cap, Math.min(cap, delta));
          if (clamped) pushMech({ type: 'hp', targetId: tid, delta: clamped });
        } else warnings.push(`Skipped unknown hp target ${tid}`);
        break;
      }
      case 'favor': {
        const tcid = (ef.crawlerId && state.crawlers?.[ef.crawlerId] ? ef.crawlerId : cid);
        const delta = Math.max(-1, Math.min(1, Math.round(Number(ef.delta) || 0)));
        if (tcid && delta) pushMech({ type: 'favor', crawlerId: tcid, delta });
        break;
      }
      case 'give-item': {
        const tcid = (ef.crawlerId && state.crawlers?.[ef.crawlerId] ? ef.crawlerId : cid);
        const item = ef.itemId && getItemDef(state, idx, ef.itemId);
        if (!tcid || !item) { warnings.push(`Skipped unknown item ${ef.itemId}`); break; }
        if (BLOCKED_RARITIES.has(String(item.rarity || '').toLowerCase())) {
          warnings.push(`Blocked high-tier item ${item.id} on Floor ${floor}`);
          break;
        }
        const qty = Math.max(1, Math.min(2, Math.round(Number(ef.qty) || 1)));
        pushMech({ type: 'give-item', crawlerId: tcid, itemId: item.id, qty });
        break;
      }
      case 'create-item': {
        const tcid = (ef.crawlerId && state.crawlers?.[ef.crawlerId] ? ef.crawlerId : cid);
        if (!tcid || !ef.name) { warnings.push('Skipped incomplete custom item'); break; }
        const statMods = STAT_KEYS.includes(ef.statBonusKey) && Number(ef.statBonusVal) > 0
          ? { [ef.statBonusKey]: Number(ef.statBonusVal) }
          : undefined;
        const grantsSkills = ef.grantSkillName
          ? [{ name: ef.grantSkillName, rank: 1, stat: STAT_KEYS.includes(ef.grantSkillStat) ? ef.grantSkillStat : 'dex' }]
          : undefined;
        const clean = sanitizeCustomItem({
          name: ef.name,
          kind: ef.kind,
          rarity: ef.rarity,
          icon: ef.icon,
          text: ef.text,
          dr: ef.dr,
          evade: ef.evade,
          damage: ef.damage,
          hitStat: ef.hitStat,
          damageType: ef.damageType,
          statMods,
          grantsSkills,
        }, { floor });
        if (!clean) { warnings.push('Skipped invalid custom item'); break; }
        const qty = Math.max(1, Math.min(2, Math.round(Number(ef.qty) || 1)));
        pushMech({ type: 'create-item', crawlerId: tcid, item: clean, qty });
        break;
      }
      case 'effect-add': {
        const tid = str(ef.targetId, 40) || (cid ? `c:${cid}` : '');
        const valid = (tid.startsWith('c:') && !!state.crawlers?.[tid.slice(2)]) || !!state.encounter?.monsters?.[tid];
        const name = str(ef.name, 50);
        if (!valid || !name) break;
        const act = {
          type: 'effect-add',
          targetId: tid,
          name,
          kind: ef.kind === 'buff' ? 'buff' : 'debuff',
          text: str(ef.text, 160),
          rounds: Math.max(1, Math.min(3, Math.round(Number(ef.rounds) || 2))),
        };
        if (ef.adv === 'adv' || ef.adv === 'dis') act.adv = ef.adv;
        pushMech(act);
        break;
      }
      case 'spend-hours': {
        const hrs = Number(ef.delta);
        if (!Number.isFinite(hrs) || hrs <= 0) break;
        const clamped = Math.max(0.25, Math.min(1, Math.round(hrs * 4) / 4));
        if (state.campaign) pushMech({ type: 'campaign/spend-hours', hours: clamped, reason: title });
        else pushMech({ type: 'clock', delta: -Math.max(1, Math.round(clamped)) });
        break;
      }
      case 'flag': {
        const key = str(ef.flag, 50).replace(/[^a-zA-Z0-9._-]/g, '');
        if (state.campaign && key) pushMech({ type: 'campaign/set-flag', flag: key, value: true });
        break;
      }
      case 'encounter-start': {
        const scene = state.sceneId ? idx.scenes.get(state.sceneId) : null;
        const encDef = scene?.encounters?.find((e) => e.id === ef.encounterId);
        if (!state.encounter && encDef) {
          pushMech({
            type: 'encounter-start',
            sceneId: scene.id,
            encounterId: encDef.id,
            surprise: ef.surprise === 'crawlers' || ef.surprise === 'mobs' ? ef.surprise : undefined,
          });
        } else warnings.push(`Skipped encounter ${ef.encounterId}`);
        break;
      }
      case 'crossroads-open': {
        if (state.campaign && !state.campaign.crossroads && (idx.campaign?.crossroads || []).some((x) => x.id === ef.crossroadsId)) {
          pushMech({ type: 'campaign/crossroads-open', id: ef.crossroadsId });
        } else warnings.push(`Skipped crossroads ${ef.crossroadsId}`);
        break;
      }
      case 'set-scene': {
        if (ef.sceneId && idx.scenes.has(ef.sceneId) && ef.sceneId !== state.sceneId) {
          pushMech({ type: 'set-scene', sceneId: ef.sceneId });
        }
        break;
      }
      default:
        break;
    }
  }

  if (target.kind === 'prompt' && target.queueId) {
    actions.push({ type: 'finish-queue', queueId: target.queueId, note: `AI GM: ${title}` });
  }

  return {
    ok: true,
    decision: 'resolve',
    title,
    narration,
    speaker,
    npcId,
    gmNote,
    summary: narration ? `${title}: ${narration.slice(0, 90)}` : title,
    actions,
    warnings,
  };
}

/** Pick the Gemini TTS voice & character style for an improvised AI GM line. */
export function aiVoiceFor(pack, { speaker = 'system', npcId = null } = {}) {
  const cast = castFor(pack);
  if (speaker === 'npc' && npcId && cast.npcs?.[npcId]) return cast.npcs[npcId];
  if (speaker === 'narrator' && cast.narrator) return cast.narrator;
  return cast.system;
}

/** Extract the final text string from a Gemini Interactions REST response. */
export function parseInteractionsText(j) {
  if (!j || typeof j !== 'object') return '';
  const steps = Array.isArray(j.steps) ? j.steps : [];
  const texts = steps
    .filter((s) => s?.type === 'model_output')
    .flatMap((s) => s.content || [])
    .filter((c) => c?.type === 'text' && typeof c.text === 'string')
    .map((c) => c.text);
  if (texts.length) return texts.join('\n').trim();
  const outputs = Array.isArray(j.outputs) ? j.outputs : [];
  const legacy = outputs.filter((o) => typeof o?.text === 'string').map((o) => o.text);
  return legacy.join('\n').trim();
}

/** Extract base64 WAV audio bytes from a Gemini Interactions TTS REST response. */
export function parseInteractionsAudio(j) {
  if (!j || typeof j !== 'object') return null;
  const steps = Array.isArray(j.steps) ? j.steps : [];
  const audio = steps
    .filter((s) => s?.type === 'model_output')
    .flatMap((s) => s.content || [])
    .filter((c) => c?.type === 'audio' && typeof c.data === 'string')
    .pop();
  if (!audio?.data) return null;
  const bin = atob(audio.data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  if (bytes.length < 44 || bytes[0] !== 0x52 || bytes[1] !== 0x49 || bytes[2] !== 0x46 || bytes[3] !== 0x46) return null;
  return bytes;
}

function parseJsonLoose(text) {
  const s = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  return JSON.parse(s);
}

/** Extract a readable message from Gemini REST error bodies (supports both `{ error }` and `[{ error }]`). */
export function extractApiErrorMessage(body, status) {
  let msg = `HTTP ${status}`;
  try {
    const parsed = JSON.parse(body);
    const obj = Array.isArray(parsed) ? parsed[0] : parsed;
    msg = obj?.error?.message || obj?.message || msg;
  } catch { /* plain text */ }
  return msg;
}

const FALLBACK_CHAIN = ['gemini-4-hydrogen', 'gemini-4-neon', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'];

/** Call Gemini Interactions API for a structured JSON GM ruling (with resilient 429/503 fallback chain). */
export async function callGeminiAiGm({ apiKey, model = AI_GM_DEFAULTS.model, systemInstruction, userPrompt, schema, fetchImpl = fetch, timeoutMs = 25000 }) {
  const key = String(apiKey || '').trim();
  if (!key) return { ok: false, error: 'Missing Gemini API key (paste it in Setup).' };
  const tries = [model, ...FALLBACK_CHAIN.filter((m) => m !== model)];
  const attempts = [];
  let lastStatus = 0;
  for (const m of tries) {
    try {
      const res = await fetchImpl(INTERACTIONS_URL, {
        method: 'POST',
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined,
        headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: m,
          system_instruction: systemInstruction,
          input: userPrompt,
          response_format: { type: 'text', mime_type: 'application/json', schema },
        }),
      });
      const body = await res.text();
      if (!res.ok) {
        const msg = extractApiErrorMessage(body, res.status);
        attempts.push(`${m}: ${msg}`);
        lastStatus = res.status;
        if ((res.status === 429 || res.status === 503) && m !== tries.at(-1)) continue;
        return { ok: false, error: attempts.join(' → '), status: res.status, retryable: res.status === 429 || res.status === 503 };
      }
      const rawJson = JSON.parse(body);
      const parsed = parseJsonLoose(parseInteractionsText(rawJson));
      const usage = parseInteractionsUsage(rawJson);
      const costUsd = estimateAiCostUsd(m, usage);
      return { ok: true, data: parsed, model: m, fallback: m !== model, usage, costUsd };
    } catch (e) {
      attempts.push(`${m}: ${e?.message || String(e)}`);
      lastStatus = 503;
    }
  }
  return { ok: false, error: attempts.join(' → ') || 'No response', status: lastStatus, retryable: lastStatus === 429 || lastStatus === 503 };
}

/** Synthesize a single improvised GM/NPC line into a WAV Uint8Array using Gemini Live TTS. */
export async function callGeminiLiveTts({ apiKey, text, voice = 'laomedeia', style = '', pronunciations = null, fetchImpl = fetch, timeoutMs = 25000 }) {
  const key = String(apiKey || '').trim();
  const clean = String(text || '').trim();
  if (!key || !clean) return { ok: false, error: 'Missing key or text' };
  const spoken = applyPronunciations(clean, pronunciations);
  const hint = pronunciationStyleHint(clean, pronunciations);
  const fullStyle = [style, hint].filter(Boolean).join(' ').trim();
  let lastErr = 'TTS failed';
  for (const m of AI_TTS_MODELS) {
    try {
      const res = await fetchImpl(INTERACTIONS_URL, {
        method: 'POST',
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined,
        headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: m,
          input: [{ type: 'user_input', content: [{ type: 'text', text: spoken, annotations: fullStyle ? [{ type: 'speech_metadata', style: fullStyle }] : undefined }] }],
          response_format: { type: 'audio', mime_type: 'audio/wav', sample_rate: 16000 },
          generation_config: { speech_config: [{ voice }] },
        }),
      });
      const body = await res.text();
      if (!res.ok) {
        const msg = extractApiErrorMessage(body, res.status);
        lastErr = `${m}: ${msg}`;
        if ((res.status === 429 || res.status === 503) && m !== AI_TTS_MODELS.at(-1)) continue;
        return { ok: false, error: lastErr };
      }
      const bytes = parseInteractionsAudio(JSON.parse(body));
      if (bytes) return { ok: true, bytes, model: m };
      lastErr = `${m}: no WAV audio returned`;
    } catch (e) {
      lastErr = `${m}: ${e?.message || String(e)}`;
    }
  }
  return { ok: false, error: lastErr };
}

/** Lightweight key & tier verification for the Setup tab's "Test key" button. */
export async function testGeminiKey({ apiKey, model = AI_GM_DEFAULTS.model, fetchImpl = fetch }) {
  const r = await callGeminiAiGm({
    apiKey,
    model,
    systemInstruction: 'Return JSON only.',
    userPrompt: 'Say a 5-word welcome to Floor One.',
    schema: { type: 'object', properties: { reply: { type: 'string' } }, required: ['reply'] },
    fetchImpl,
    timeoutMs: 15000,
  });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, model: r.model, fallback: r.fallback, reply: String(r.data?.reply || 'Ready!') };
}

/** Browser + Node safe Uint8Array -> base64 encoder. */
export function bytesToBase64(bytes) {
  if (!bytes || !bytes.length) return '';
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

/** Browser + Node safe base64 -> Uint8Array decoder. */
export function base64ToBytes(b64) {
  const s = String(b64 || '').trim();
  if (!s) return new Uint8Array(0);
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(s, 'base64'));
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function parseWavPcm(wavBytes) {
  if (!wavBytes || wavBytes.length < 44) return null;
  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  if (view.getUint32(0, false) !== 0x52494646 || view.getUint32(8, false) !== 0x57415645) return null;

  let fmtAudioFormat = 1;
  let fmtChannels = 1;
  let fmtRate = 24000;
  let fmtBits = 16;
  let dataOffset = -1;
  let dataSize = 0;
  let off = 12;
  while (off + 8 <= wavBytes.length) {
    const id = view.getUint32(off, false);
    const len = view.getUint32(off + 4, true);
    if (id === 0x666d7420 && off + 24 <= wavBytes.length) { // 'fmt '
      fmtAudioFormat = view.getUint16(off + 8, true) || 1;
      fmtChannels = Math.max(1, view.getUint16(off + 10, true));
      fmtRate = Math.max(8000, view.getUint32(off + 12, true));
      fmtBits = view.getUint16(off + 22, true) || 16;
    } else if (id === 0x64617461) { // 'data'
      dataOffset = off + 8;
      dataSize = len === 0 || len === 0xffffffff
        ? wavBytes.length - dataOffset
        : Math.min(len, wavBytes.length - dataOffset);
      break;
    }
    off += 8 + len + (len & 1);
  }
  if (dataOffset < 0 || dataSize <= 0) return null;
  if (fmtAudioFormat !== 1 && fmtAudioFormat !== 3) return null;

  const bytesPerSample = Math.max(1, fmtBits >> 3);
  const frameStride = fmtChannels * bytesPerSample;
  const srcFrames = Math.floor(dataSize / frameStride);
  if (!srcFrames) return null;

  return { view, fmtAudioFormat, fmtChannels, fmtRate, fmtBits, dataOffset, bytesPerSample, frameStride, srcFrames };
}

function readMonoSample(parsed, wavBytes, frameIdx) {
  const { view, fmtAudioFormat, fmtChannels, fmtBits, dataOffset, bytesPerSample, frameStride } = parsed;
  let sum = 0;
  const base = dataOffset + frameIdx * frameStride;
  for (let ch = 0; ch < fmtChannels; ch += 1) {
    const p = base + ch * bytesPerSample;
    if (fmtAudioFormat === 3 && fmtBits === 32 && p + 3 < wavBytes.length) {
      sum += view.getFloat32(p, true);
    } else if (fmtBits === 16 && p + 1 < wavBytes.length) {
      sum += view.getInt16(p, true) / 32768;
    } else if (fmtBits === 8 && p < wavBytes.length) {
      sum += (wavBytes[p] - 128) / 128;
    }
  }
  return Math.max(-1, Math.min(1, sum / fmtChannels));
}

function buildPcm16Wav(pcmBytes, sampleRate) {
  const dataLen = pcmBytes.length;
  const out = new Uint8Array(44 + dataLen);
  const ov = new DataView(out.buffer);
  const writeStr = (pos, s) => { for (let i = 0; i < s.length; i += 1) out[pos + i] = s.charCodeAt(i); };
  writeStr(0, 'RIFF');
  ov.setUint32(4, 36 + dataLen, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  ov.setUint32(16, 16, true);
  ov.setUint16(20, 1, true); // PCM
  ov.setUint16(22, 1, true); // mono
  ov.setUint32(24, sampleRate, true);
  ov.setUint32(28, sampleRate * 2, true); // byte rate (mono 16-bit)
  ov.setUint16(32, 2, true); // block align
  ov.setUint16(34, 16, true); // 16-bit signed little-endian PCM
  writeStr(36, 'data');
  ov.setUint32(40, dataLen, true);
  out.set(pcmBytes, 44);
  return out;
}

/**
 * Resample any PCM WAV to crisp anti-aliased mono 16-bit PCM at `targetRate` (default 16 kHz)
 * with EXACT 1.000× speed preservation (never time-compresses / never speeds up!).
 * Pure: no DOM/AudioContext needed.
 */
function resampleToMono16Pcm(wavBytes, targetRate = 16000) {
  const parsed = parseWavPcm(wavBytes);
  if (!parsed) return null;
  const outRate = Math.min(parsed.fmtRate, Math.max(8000, Math.round(targetRate)));
  const ratio = parsed.fmtRate / outRate; // ALWAYS exact sample-rate ratio -> 1.000x playback speed!
  const outFrames = Math.max(1, Math.floor(parsed.srcFrames / ratio));
  const pcm = new Uint8Array(outFrames * 2);
  const pv = new DataView(pcm.buffer);

  for (let i = 0; i < outFrames; i += 1) {
    const s0 = Math.floor(i * ratio);
    const s1 = Math.min(parsed.srcFrames, Math.max(s0 + 1, Math.floor((i + 1) * ratio)));
    let acc = 0;
    for (let s = s0; s < s1; s += 1) acc += readMonoSample(parsed, wavBytes, s);
    const avg = acc / (s1 - s0);
    const int16 = Math.max(-32768, Math.min(32767, Math.round(avg * 32767)));
    pv.setInt16(i * 2, int16, true);
  }
  const durationSec = Number((outFrames / outRate).toFixed(2));
  return { pcm, sampleRate: outRate, durationSec };
}

/**
 * Pack a Gemini Live TTS WAV into 1+ crisp 16-bit mono PCM chunks (each safely below Firebase's
 * 200 KB `pub/ev/$id` rule) so clips of ANY length play at exact 1.000× speed with zero chipmunk
 * distortion and zero 8-bit hiss!
 */
export function packWavForRelayChunks(wavBytes, { targetRate = 16000, maxChunkBytes = 120000, maxChunks = 12 } = {}) {
  const res = resampleToMono16Pcm(wavBytes, targetRate);
  if (!res) return null;
  // Ensure chunk boundary stays 2-byte aligned for 16-bit PCM samples
  const stride = Math.max(4000, maxChunkBytes - (maxChunkBytes % 2));
  const chunks = [];
  for (let off = 0; off < res.pcm.length && chunks.length < maxChunks; off += stride) {
    const slice = res.pcm.subarray(off, Math.min(res.pcm.length, off + stride));
    chunks.push(bytesToBase64(slice));
  }
  return {
    sampleRate: res.sampleRate,
    bits: 16,
    durationSec: res.durationSec,
    totalBytes: res.pcm.length,
    chunks,
    mime: 'audio/wav',
  };
}

/** Reassemble relay PCM chunks back into a complete standard 16-bit mono RIFF WAV Uint8Array. */
export function unpackWavFromRelayChunks(chunksB64, sampleRate = 16000) {
  if (!Array.isArray(chunksB64) || !chunksB64.length) return null;
  const parts = chunksB64.map((c) => base64ToBytes(c));
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  if (!total) return null;
  const pcm = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    pcm.set(p, off);
    off += p.length;
  }
  return buildPcm16Wav(pcm, Math.max(8000, Number(sampleRate) || 16000));
}

/**
 * Downsample a Gemini Live TTS WAV into a single compact anti-aliased mono 16-bit PCM WAV
 * guaranteed to keep exact 1.000× playback speed (if longer than `maxBytes`, trims cleanly at
 * 1.000× speed instead of speeding up into chipmunk pitch!).
 */
export function downsampleWavForRelay(wavBytes, { maxBytes = 125000 } = {}) {
  const parsed = parseWavPcm(wavBytes);
  if (!parsed) return null;
  const srcDurationSec = parsed.srcFrames / parsed.fmtRate;
  const maxDataBytes = Math.max(4000, maxBytes - 44);
  const candidates = [16000, 12000, 10000, 8000];
  let outRate = 8000;
  for (const r of candidates) {
    if (r <= parsed.fmtRate && Math.ceil(srcDurationSec * r) * 2 <= maxDataBytes) {
      outRate = r;
      break;
    }
  }
  const res = resampleToMono16Pcm(wavBytes, outRate);
  if (!res) return null;
  const maxAligned = maxDataBytes - (maxDataBytes % 2);
  const pcm = res.pcm.length > maxAligned ? res.pcm.subarray(0, maxAligned) : res.pcm;
  const wav = buildPcm16Wav(pcm, res.sampleRate);
  const durationSec = Number(((pcm.length / 2) / res.sampleRate).toFixed(2));
  return { bytes: wav, sampleRate: res.sampleRate, durationSec, mime: 'audio/wav' };
}
