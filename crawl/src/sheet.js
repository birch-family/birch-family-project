// Interactive 6-page official-style Desktop Paper Character Sheet (play.html wide view).
// Faithful to the Renegade Game Studios DCC RPG sheet geometry, with intentional digital hooks:
// clickable Attacks, Hotlist cards, Evade/AI Favor equations, skill check rows, checkable green ✓
// boxes, auto-filled Kills/Guilds, and dynamic pose art in the Portrait frame.

import { STAT_NAMES } from './pack.js';
import { h, btn, asset, modText, healthBar } from './ui.js';
import { slotLabel } from './gear.js';
import {
  SHEET_PAGES, attackFormula, hotlistOf, gearSlotsOf, notesBySection, poseArtFor,
} from './sheet-core.js';
import { skillCooldownKey, statCooldownKey, cooldownRuleForSkill, remainingCooldownMs, formatCooldown } from './world/cooldowns.js';

const STORAGE_PREFIX = 'crawl-sheet-notes:';

function loadLocal(crawlerId) {
  try {
    return JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}${crawlerId}`) || '{}') || {};
  } catch {
    return {};
  }
}

function saveLocal(crawlerId, data) {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${crawlerId}`, JSON.stringify(data));
  } catch { /* private mode */ }
}

/**
 * Render the 6-page Paper Character Sheet binder.
 * callbacks: { onPage, onAttack, onUseItem, onEquip, onGive, onOpenLoot, onEvade, onReroll, onSkillRoll, onStatRoll }
 */
export function renderPaperSheet({ view, crawler: c, page = 'combat', incoming = [], rerollable = null, cooldowns = null, usedSkills = null, now = Date.now(), skillStatus = null, callbacks = {} }) {
  const activePage = SHEET_PAGES.some((p) => p.id === page) ? page : 'combat';
  const notes = loadLocal(c.id);
  const patchNote = (key, val) => {
    const next = { ...loadLocal(c.id), [key]: val };
    saveLocal(c.id, next);
  };
  const cdMap = cooldowns || c.skillCooldowns || {};
  const serverUsed = Array.isArray(usedSkills) ? usedSkills : (Array.isArray(c.usedSkills) ? c.usedSkills : []);
  const checkedSkills = new Set([
    ...(Array.isArray(notes.checkedSkills) ? notes.checkedSkills : []),
    ...serverUsed,
  ]);
  const toggleSkillCheck = (name) => {
    const nextSet = new Set(checkedSkills);
    if (nextSet.has(name)) nextSet.delete(name);
    else nextSet.add(name);
    patchNote('checkedSkills', [...nextSet]);
    callbacks.onRerender?.();
  };

  const tabs = h('nav', { class: 'sheet-tabs', 'aria-label': 'Character sheet pages' },
    SHEET_PAGES.map((p) => btn([
      h('span', { class: 'sheet-tab-num' }, String(p.num)),
      h('span', null, p.label),
    ], () => callbacks.onPage?.(p.id), {
      class: `sheet-tab${activePage === p.id ? ' on' : ''}`,
      'aria-current': activePage === p.id ? 'page' : null,
    })));

  let body;
  if (activePage === 'combat') body = pageCombat({ view, c, incoming, rerollable, cdMap, now, callbacks });
  else if (activePage === 'hotlist') body = pageHotlist({ view, c, notes, patchNote, callbacks });
  else if (activePage === 'skills') body = pageSkills({ c, checkedSkills, toggleSkillCheck, cdMap, now, skillStatus, callbacks });
  else if (activePage === 'inventory') body = pageInventory({ view, c, callbacks });
  else if (activePage === 'dossier') body = pageDossier({ view, c, notes, patchNote });
  else body = pageAbilities({ c, notes, patchNote });

  return h('section', { class: 'dcc-binder', 'aria-label': `${c.name} character sheet` },
    tabs,
    h('article', { class: `dcc-sheet dcc-page-${activePage}` }, body));
}

// ------------------------------------------------------------------ Page 1: Combat & Vitals
function pageCombat({ view, c, incoming, rerollable, cdMap = {}, now = Date.now(), callbacks }) {
  const hudLocked = !!view.campaign?.hudLocked;
  const boxes = Math.max(1, c.boxes || 10);
  const perSlot = c.maxHp ? (c.maxHp % boxes === 0 ? c.maxHp / boxes : Number((c.maxHp / boxes).toFixed(1))) : 0;
  const dexMod = c.stats.find((s) => s.key === 'dex')?.mod ?? 0;
  const evadeBuffs = (c.evade ?? 0) - dexMod + (c.penalty || 0);
  const evadeTotal = (c.evade ?? 0) + (c.penalty || 0);
  const buffs = (c.effects || []).filter((e) => e.kind === 'buff').slice(0, 3);
  const debuffs = (c.effects || []).filter((e) => e.kind !== 'buff');
  const canEvadeNow = incoming.length > 0 && !c.down;
  const portraitSrc = poseArtFor(c, { preferPortrait: true });
  const healItem = (c.inventory || []).find((it) => it.itemId === 'spell-heal' || (it.kind === 'spell' && it.heal));
  const enc = view.encounter;
  const attackPhase = !enc || enc.phase === 'act' || enc.phase === 'surprise';
  const hasFoes = !!enc?.monsters?.some((m) => !m.down);
  const logoSrc = view.packLogo ? asset(view.assetBase, view.packLogo) : '';

  const statRail = h('div', { class: 'dcc-stat-rail' },
    c.stats.map((st) => {
      const fullName = STAT_NAMES[st.key] || st.key.toUpperCase();
      const cdKey = statCooldownKey(st.key);
      const cdRem = remainingCooldownMs(cdMap, cdKey, now);
      const readyAt = cdRem > 0 ? Number(cdMap[cdKey]) : 0;
      return btn([
        h('div', { class: 'dcc-stat-title' }, fullName),
        h('div', { class: 'dcc-stat-pair' },
          h('div', { class: 'dcc-stat-half' },
            h('span', { class: 'ink-val big' }, String(st.enhanced ?? '—')),
            h('small', null, 'Enhanced')),
          h('span', { class: 'dcc-slash', 'aria-hidden': 'true' }, '/'),
          h('div', { class: 'dcc-stat-half' },
            h('span', { class: 'ink-val big' }, String(st.unenhanced ?? '—')),
            h('small', null, 'Unenhanced'))),
        h('div', { class: 'dcc-stat-mod' },
          h('small', null, `${st.key.toUpperCase()} MOD`),
          h('span', { class: 'ink-val' }, modText(st.mod ?? 0))),
        cdRem > 0
          ? h('div', {
              class: 'dcc-cd-pill',
              'data-cd-until': String(readyAt),
              'data-cd-prefix': '⏳ ',
            }, `⏳ ${formatCooldown(cdRem)}`)
          : null,
      ], () => callbacks.onStatRoll?.(st.key), {
        class: `dcc-stat-box${cdRem > 0 ? ' on-cooldown' : ''}`,
        disabled: cdRem > 0,
        title: cdRem > 0
          ? `${fullName} check on cooldown (${formatCooldown(cdRem)} left)`
          : `Roll a ${fullName} check (d20${modText(st.mod ?? 0)})`,
      });
    }));

  const brandEl = logoSrc
    ? h('div', { class: 'dcc-logo-wrap' }, h('img', { class: 'dcc-logo-img', src: logoSrc, alt: view.packTitle || 'Dungeon Crawler Carl RPG' }))
    : h('div', { class: 'dcc-logo-fallback' },
        h('div', { class: 'dcc-logo-fallback-main' }, view.packTitle || 'Crawl Night'),
        h('div', { class: 'dcc-logo-fallback-sub' }, 'CHARACTER SHEET'));

  const header = h('header', { class: 'dcc-p1-head' },
    brandEl,
    h('div', { class: 'dcc-id-grid' },
      idField('Name', c.name, 'wide'),
      idField('Race', c.race || 'Human'),
      idField('Gender/Pronouns', c.pronouns || '—'),
      idField('Level', String(c.level ?? 1), 'narrow'),
      c.xpProgress ? idField('XP', `${c.xpProgress.into} / ${c.xpProgress.need}`, 'narrow') : null,
      idField('Crawler Number', c.crawlerNumber || '—'),
      idField('Class', c.class || '— (chosen on Floor 3)'),
      idField('Floor', String(view.clock?.floor ?? c.floor ?? 1), 'narrow')));

  const hbBar = healthBar({ hp: hudLocked ? c.maxHp : c.hp, max: c.maxHp, text: hudLocked ? 'none' : 'numbers', label: `Health ${c.hp} of ${c.maxHp}` });
  hbBar.classList.add('dcc-hbar');
  hbBar.append(h('span', { class: 'dcc-hbar-ticks', 'aria-hidden': 'true' }));

  const hbStrip = h('div', { class: `dcc-hb-wrap${hudLocked ? ' locked' : ''}` },
    h('div', { class: 'dcc-bar-meta' },
      h('span', { class: 'dcc-sub-label', style: { margin: 0 } }, 'HEALTH'),
      h('span', { class: 'muted small' }, hudLocked ? 'Exact numbers locked' : `${boxes} slots · ${perSlot} HP each`)),
    hbBar,
    h('div', { class: 'dcc-hbar-scale', 'aria-hidden': 'true' },
      h('span', null, '0%'), h('span', null, '25%'), h('span', null, '50%'), h('span', null, '75%'), h('span', null, '100%')),
    hudLocked ? h('div', { class: 'dcc-hud-frost' }, '🔒 Crawler Interface offline — reach a Tutorial Guild to unlock exact HP & Mana') : null);

  const evadeRow = h('div', { class: `dcc-eq-row${canEvadeNow ? ' pulse-attn' : ''}` },
    btn([
      h('span', { class: 'dcc-eq-label' }, 'EVADE'),
      h('span', { class: 'dcc-eq-d20' }, 'd20 +'),
      eqBox(modText(dexMod), 'DEX Mod'),
      h('span', { class: 'dcc-eq-op' }, '+'),
      eqBox(evadeBuffs ? modText(evadeBuffs) : '', 'Buffs'),
      h('span', { class: 'dcc-eq-op' }, '='),
      eqBox(modText(evadeTotal), 'Evade Total', true),
    ], () => { if (canEvadeNow) callbacks.onEvade?.(incoming[0]); else callbacks.onStatRoll?.('dex', 'Evade check'); }, {
      class: 'dcc-eq-btn',
      title: canEvadeNow ? `Click to Evade ${incoming[0].attacker}’s ${incoming[0].attack}!` : `Evade total d20${modText(evadeTotal)}`,
    }),
    eqBox(String(c.move || c.moveFt || 20), 'Move'),
    eqBox(String(c.step || c.stepFt || 10), 'Step'));

  const drRow = h('div', { class: 'dcc-eq-row' },
    h('div', { class: 'dcc-eq-static' },
      h('span', { class: 'dcc-eq-label small-lbl' }, 'DAMAGE RESISTANCE'),
      eqBox(String(c.armor ?? 0), 'Armor'),
      h('span', { class: 'dcc-eq-op' }, '+'),
      eqBox('', 'Buffs'),
      h('span', { class: 'dcc-eq-op' }, '='),
      eqBox(String(c.armor ?? 0), 'DR Total', true)),
    btn([
      h('span', { class: 'ink-val' }, String(c.favor ?? 0)),
      h('small', null, 'AI Favor'),
    ], () => { if (rerollable && c.favor > 0) callbacks.onReroll?.(rerollable); }, {
      class: `dcc-mini-box${rerollable && c.favor > 0 ? ' pulse-gold' : ''}`,
      disabled: !(rerollable && c.favor > 0),
      title: rerollable && c.favor > 0 ? 'Click to spend 1 AI Favor to reroll!' : 'AI Favor points',
    }),
    eqBox(c.size || 'Medium (4)', 'Size'));

  const manaBar = gameMeter({
    cur: hudLocked ? (c.maxMana || 1) : (c.mana ?? 0),
    max: c.maxMana ?? 0,
    cls: 'dcc-mbar',
    text: hudLocked ? '— / —' : `${c.mana ?? 0} / ${c.maxMana ?? 0}`,
    label: `Mana ${c.mana ?? 0} of ${c.maxMana ?? 0}`,
  });

  const manaAndBuffs = h('div', { class: 'dcc-vitals-sub' },
    h('div', { class: 'dcc-mana-block' },
      h('div', { class: 'dcc-sub-label' }, 'Mana'),
      manaBar),
    h('div', { class: 'dcc-debuffs-block' },
      h('div', { class: 'dcc-sub-label' }, 'Debuffs'),
      debuffs.length
        ? h('div', { class: 'dcc-tag-row' }, debuffs.map((e) => h('span', { class: 'pill hot', title: e.text }, `▼ ${e.name}${e.rounds ? ` (${e.rounds}r)` : ''}`)))
        : h('div', { class: 'dcc-blank-line muted small' }, 'None')),
    h('div', { class: 'dcc-buffs-block' },
      h('div', { class: 'dcc-sub-label' }, 'External Buffs (Max 3)'),
      [0, 1, 2].map((i) => h('div', { class: 'dcc-buff-line' },
        h('span', { class: 'dcc-buff-num' }, `${i + 1}.`),
        h('span', { class: 'ink-val small' }, buffs[i] ? `${buffs[i].name}${buffs[i].rounds ? ` (${buffs[i].rounds}r)` : ''}` : '')))));

  const portraitBox = h('figure', { class: 'dcc-portrait-frame' },
    portraitSrc
      ? h('img', { src: asset(view.assetBase, portraitSrc), alt: c.name })
      : h('div', { class: 'dcc-portrait-empty' }, c.name.slice(0, 2).toUpperCase()),
    h('figcaption', null, 'Portrait'));

  // Attacks table (includes attacks + Heal spell row when crawler has Heal, padded to 5 ruled rows)
  const attackRows = (c.attacks || []).map((a) => {
    const f = attackFormula(a);
    const manaNeed = Number(a.mana) || 0;
    const lowMana = manaNeed > 0 && (c.mana ?? 0) < manaNeed;
    const canStrike = hasFoes && attackPhase && c.actions > 0 && !c.down && !lowMana;
    return btn([
      h('span', { class: 'atk-col-name ink-val' }, a.fromItem ? `${a.name} 🎒` : a.name, manaNeed > 0 ? h('span', { class: 'pill small', style: { marginLeft: '6px' } }, `${manaNeed} Mana`) : null),
      h('span', { class: 'atk-col-hit ink-val' }, f.rank !== null && f.statMod !== null ? `${f.rank} + ${f.statMod}` : modText(f.hitTotal)),
      h('span', { class: 'atk-col-dmg ink-val' }, f.dmgMod !== null ? `${f.dice} ${f.dmgMod >= 0 ? '+' : '−'} ${Math.abs(f.dmgMod)}` : f.dice),
      h('span', { class: 'atk-col-fx ink-val small' }, a.effects || (a.range ? `Range ${a.range} ft` : 'Melee')),
    ], () => callbacks.onAttack?.(a.index), {
      class: `dcc-atk-row${canStrike ? ' ready' : ''}`,
      disabled: lowMana,
      title: lowMana ? `Needs ${manaNeed} Mana (you have ${c.mana ?? 0})` : canStrike ? `Attack with ${a.name}` : `${a.name} (${a.toHit}, ${a.damage})${a.fromItem ? ' · equipped gear' : ''}`,
    });
  });

  if (healItem && !c.attacks.some((a) => /heal/i.test(a.name))) {
    const canCast = !hudLocked && !c.down && (!enc || c.actions > 0) && c.mana >= (healItem.heal?.manaCost ?? 2);
    attackRows.push(btn([
      h('span', { class: 'atk-col-name ink-val' }, 'Heal (spell)'),
      h('span', { class: 'atk-col-hit muted' }, '+'),
      h('span', { class: 'atk-col-dmg muted' }, '+'),
      h('span', { class: 'atk-col-fx ink-val small' }, healItem.text || 'Interrupt, self only, 2 mana: restore 2 Health Bar slots.'),
    ], () => callbacks.onUseItem?.(healItem.itemId, `c:${c.id}`), {
      class: `dcc-atk-row${canCast ? ' ready' : ''}`,
      disabled: hudLocked || c.down,
      title: hudLocked ? 'Unlocks at Tutorial Guild' : 'Cast Heal on yourself',
    }));
  }
  while (attackRows.length < 5) {
    attackRows.push(h('div', { class: 'dcc-atk-row blank', 'aria-hidden': 'true' },
      h('span', { class: 'atk-col-name' }),
      h('span', { class: 'atk-col-hit muted' }, '+'),
      h('span', { class: 'atk-col-dmg muted' }, '+'),
      h('span', { class: 'atk-col-fx' })));
  }

  const actionsBadge = enc
    ? h('span', {
        class: `pill${c.actions > 0 && attackPhase ? ' ok' : ''}`,
        style: { marginLeft: 'auto', fontSize: '0.78rem' },
      }, enc.phase === 'surprise'
        ? `⚡ Surprise: ${c.actions}/1 action`
        : `⚡ ${c.actions}/2 actions left (${enc.phaseName || enc.phase})`)
    : null;

  const attacksSection = h('section', { class: 'dcc-attacks' },
    h('div', { class: 'dcc-bar', style: { display: 'flex', alignItems: 'center', gap: '8px' } }, 'ATTACKS', actionsBadge),
    h('div', { class: 'dcc-atk-head' },
      h('span', null, 'Name'),
      h('span', null, h('small', null, 'TO HIT'), h('br'), 'Rank + Stat Mod'),
      h('span', null, h('small', null, 'DAMAGE'), h('br'), 'Dice + Stat Mod'),
      h('span', null, 'Effects')),
    h('div', { class: 'dcc-atk-body' }, attackRows));

  return [
    header,
    h('div', { class: 'dcc-p1-grid' },
      statRail,
      h('div', { class: 'dcc-p1-main' },
        h('div', { class: 'dcc-p1-top' },
          h('div', { class: 'dcc-p1-center' }, hbStrip, evadeRow, drRow, manaAndBuffs),
          portraitBox),
        attacksSection)),
  ];
}

function idField(label, val, cls = '') {
  return h('div', { class: `dcc-id-field ${cls}` },
    h('span', { class: 'dcc-id-lbl' }, label),
    h('span', { class: 'dcc-id-val ink-val' }, val));
}

function eqBox(val, caption, bold = false) {
  return h('span', { class: 'dcc-eq-cell' },
    h('span', { class: `dcc-eq-box ink-val${bold ? ' bold' : ''}` }, val),
    h('small', null, caption));
}

/** Game-style continuous gradient meter matching .hbar with overlaid white-bordered current / max text. */
function gameMeter({ cur = 0, max = 0, cls = '', text = null, label = '' }) {
  const safeMax = Math.max(0, Number(max) || 0);
  const safeCur = Math.max(0, Math.min(safeMax || cur, Number(cur) || 0));
  const pct = safeMax > 0 ? Math.round((safeCur / safeMax) * 100) : 0;
  const shown = text ?? (safeMax > 0 ? `${safeCur} / ${safeMax}` : '—');
  return h('span', {
    class: `hbar ${cls}`.trim(),
    role: 'meter',
    'aria-valuemin': '0',
    'aria-valuemax': String(safeMax),
    'aria-valuenow': String(safeCur),
    'aria-label': label || shown,
    style: { '--hb-empty': `${100 - pct}%` },
  }, h('span', { class: 'hb-empty', 'aria-hidden': 'true' }), h('span', { class: 'hb-text', 'aria-hidden': 'true' }, shown));
}

// ------------------------------------------------------------------ Page 2: Hotlist, Gear & Story
function pageHotlist({ view, c, notes, patchNote, callbacks }) {
  const hudLocked = !!view.campaign?.hudLocked;
  const hotlist = hotlistOf(c);
  const gearSlots = gearSlotsOf(c);
  const story = notesBySection(c);

  const hotGrid = h('section', { class: 'dcc-hotlist' },
    h('div', { class: 'dcc-bar red' }, 'HOTLIST'),
    h('div', { class: 'dcc-hot-grid' },
      hotlist.map((card) => {
        if (!card) return h('div', { class: 'dcc-hot-card empty', 'aria-hidden': 'true' });
        const qtyTxt = card.qty !== null && card.qty > 1 ? ` ×${card.qty}` : '';
        return btn([
          h('b', { class: 'ink-val' }, `${card.name}${qtyTxt}`),
          card.text ? h('div', { class: 'ink-val small' }, card.text) : null,
        ], () => {
          if (Number.isInteger(card.attackIndex)) callbacks.onAttack?.(card.attackIndex);
          else if (card.itemId) callbacks.onUseItem?.(card.itemId, `c:${c.id}`);
        }, {
          class: `dcc-hot-card${card.usable && !card.missing ? ' active' : ''}`,
          disabled: card.missing || (hudLocked && /heal/i.test(card.name)),
          title: card.missing ? 'None left' : `Use ${card.name}`,
        });
      })));

  const gearTable = h('section', { class: 'dcc-gear-slots' },
    h('div', { class: 'dcc-subhead' }, 'GEAR SLOTS/TATTOOS/PATCHES'),
    h('div', { class: 'dcc-gear-table' },
      gearSlots.map((row) => h('div', { class: `dcc-gear-row${row.id === 'accessories' ? ' tall' : ''}` },
        h('div', { class: 'dcc-gear-lbl' }, row.label),
        h('div', { class: 'dcc-gear-vals' },
          row.items.length
            ? row.items.map((it) => btn([
                h('span', { class: 'ink-val' }, it.name),
                it.text ? h('span', { class: 'muted small' }, ` (${it.text})`) : null,
              ], () => callbacks.onEquip?.(it.itemId, false), { class: 'dcc-gear-chip', title: 'Click to unequip' }))
            : null)))));

  const storyCol = h('aside', { class: 'dcc-story-col' },
    storyBox('Popularity', story.popularity || notes.popularity || '', (v) => patchNote('popularity', v), true),
    storyBox('Past Trauma', story.trauma),
    storyBox('Loose Ends', story.looseEnds),
    storyBox('Regrets', story.regrets),
    h('div', { class: 'dcc-story-box notes' },
      h('div', { class: 'dcc-story-lbl' }, 'Notes'),
      story.notes.map((n) => h('p', { class: 'ink-val small', style: { margin: '2px 0' } }, n.title !== 'Notes' ? [h('b', null, `${n.title}: `), n.text] : n.text)),
      h('label', { class: 'dcc-untrained-wrap' },
        h('b', { class: 'small' }, 'Untrained skills tried this session:'),
        h('input', {
          type: 'text',
          class: 'dcc-inline-input ink-val small',
          value: notes.untrained || '',
          placeholder: 'e.g. Lockpicking, Swimming…',
          oninput: (e) => patchNote('untrained', e.target.value),
        }))));

  return [hotGrid, h('div', { class: 'dcc-p2-bottom' }, gearTable, storyCol)];
}

function storyBox(label, text, onEdit = null, editable = false) {
  return h('div', { class: 'dcc-story-box' },
    h('div', { class: 'dcc-story-lbl' }, label),
    editable && onEdit
      ? h('input', { type: 'text', class: 'dcc-inline-input ink-val small', value: text, placeholder: '—', oninput: (e) => onEdit(e.target.value) })
      : h('p', { class: 'ink-val small', style: { margin: '2px 0' } }, text || '—'));
}

// ------------------------------------------------------------------ Page 3: Skills Ledger
/** How close a skill is to its next rank. Crawl World only: the campaign advances skills between sessions. */
function skillBar(name, p) {
  if (!p) return null;
  return h('span', { class: `sk-prog${p.rank >= 10 ? ' master' : p.rank >= 5 ? ' expert' : ''}` },
    h('span', { class: 'sk-prog-track', role: 'progressbar', 'aria-label': `${name}: ${p.text}`, 'aria-valuemin': '0', 'aria-valuemax': String(p.need || 1), 'aria-valuenow': String(p.need ? p.pts : 1) }, h('i', { style: { width: `${p.pct}%` } })),
    h('span', { class: 'sk-prog-text' }, p.text, p.next ? h('em', null, ` · ${p.next}`) : null));
}
function pageSkills({ c, checkedSkills, toggleSkillCheck, cdMap = {}, now = Date.now(), skillStatus = null, callbacks }) {
  const skills = c.skills || [];
  // Crawl World passes skillStatus: there a tap on a skill uses it, so each row says whether it can be.
  const useTag = (k, isPassive, cdRem, readyAt) => {
    if (!skillStatus || isPassive) return null;
    if (skillStatus.using === k.name) return h('span', { class: 'sk-use busy' }, 'Using…');
    if (cdRem > 0) return h('span', { class: 'sk-use wait', 'data-cd-until': String(readyAt), 'data-cd-prefix': '⏳ Ready in ' }, `⏳ Ready in ${formatCooldown(cdRem)}`);
    if (skillStatus.wait || skillStatus.using) return h('span', { class: 'sk-use wait' }, skillStatus.wait || 'Wait');
    return h('span', { class: 'sk-use ready' }, '▶ Use');
  };
  const rows = skills.map((k) => {
    const statText = k.stat ? `${k.stat[0].toUpperCase()}${k.stat.slice(1)} ${modText(k.mod ?? 0)}` : '—';
    const checked = checkedSkills.has(k.name);
    const cdKey = skillCooldownKey(k.name);
    const cdRem = remainingCooldownMs(cdMap, cdKey, now);
    const readyAt = cdRem > 0 ? Number(cdMap[cdKey]) : 0;
    const isPassive = k.check === null || String(k.type || '').toLowerCase() === 'passive';
    const fromFights = !!skillStatus && k.type === 'Attack'; // goes up by hitting things, not by pressing it
    const cdRule = !isPassive ? cooldownRuleForSkill(k.name, k.rank || 1) : null;
    return h('div', { class: `dcc-skill-row${cdRem > 0 ? ' on-cooldown' : ''}` },
      btn([
        h('span', { class: 'sk-name ink-val' },
          k.fromItem ? `${k.name} 🎒` : k.name,
          useTag(k, isPassive || fromFights, cdRem, readyAt),
          cdRem > 0 && !skillStatus
            ? h('span', {
                class: 'dcc-cd-pill',
                style: { marginLeft: '6px' },
                'data-cd-until': String(readyAt),
                'data-cd-prefix': '⏳ CD ',
              }, `⏳ CD ${formatCooldown(cdRem)}`)
            : null),
        h('span', { class: 'sk-rank ink-val' }, String(k.rank ?? 1)),
        h('span', { class: 'sk-stat ink-val' }, statText),
        h('span', { class: 'sk-type ink-val' }, k.type || 'Unopposed'),
        skillBar(k.name, k.progress),
        h('span', { class: 'sk-notes ink-val small' }, k.fromItem && !String(k.notes || '').includes(k.fromItem) ? `${k.notes ? `${k.notes} · ` : ''}From ${k.fromItem}` : (k.notes || '')),
      ], () => callbacks.onSkillRoll?.(k), {
        class: `dcc-skill-btn${cdRem > 0 ? ' on-cooldown' : ''}`,
        disabled: isPassive || fromFights || cdRem > 0 || !!skillStatus?.using || !!skillStatus?.wait,
        title: fromFights ? `${k.name} goes up when you attack with it` : isPassive
          ? `${k.name} (Passive)`
          : cdRem > 0
            ? `${k.name} already used — cooldown ${formatCooldown(cdRem)} remaining`
            : `Try / roll ${k.name} (d20${modText(k.check)})${cdRule ? ` · ${cdRule.label} cooldown` : ''}`,
      }),
      btn(checked ? '✓' : '', () => toggleSkillCheck(k.name), {
        class: `dcc-skill-tick${checked ? ' on' : ''}`,
        'aria-label': `Mark ${k.name} used this session`,
        'aria-pressed': String(checked),
        title: 'Tick when used this session (for skill advancement)',
      }));
  });
  for (const t of c.training || []) {
    rows.push(h('div', { class: 'dcc-skill-row training' }, h('div', { class: 'dcc-skill-btn' },
      h('span', { class: 'sk-name ink-val' }, t.name), h('span', { class: 'sk-rank ink-val' }, t.rank ? String(t.rank) : '—'), h('span', { class: 'sk-stat ink-val' }, ''), h('span', { class: 'sk-type ink-val' }, t.rank ? 'Attack' : 'Learning'),
      skillBar(t.name, t.progress), h('span', { class: 'sk-notes ink-val small' }, t.rank ? 'Goes up when you attack with it' : 'Keep trying it and you’ll learn it')), h('span')));
  }
  while (rows.length < 15) {
    rows.push(h('div', { class: 'dcc-skill-row blank', 'aria-hidden': 'true' },
      h('span', { class: 'dcc-skill-btn' },
        h('span', { class: 'sk-name' }), h('span', { class: 'sk-rank' }), h('span', { class: 'sk-stat' }), h('span', { class: 'sk-type' }), h('span', { class: 'sk-notes' })),
      h('span', { class: 'dcc-skill-tick' })));
  }

  return [
    h('div', { class: 'dcc-bar' }, 'SKILLS'),
    h('div', { class: 'dcc-skill-head' },
      h('span', { class: 'sk-name' }, 'Name'),
      h('span', { class: 'sk-rank' }, 'Rank'),
      h('span', { class: 'sk-stat' }, 'Stat & Mod'),
      h('span', { class: 'sk-type' }, 'Check Type'),
      h('span', { class: 'sk-notes' }, 'Notes & Upgrades'),
      h('span', { class: 'sk-tick-head', title: 'Used this session' }, '✓')),
    h('div', { class: 'dcc-ledger-body' }, rows),
  ];
}

// ------------------------------------------------------------------ Page 4: Inventory Ledger
function pageInventory({ view, c, callbacks }) {
  const hudLocked = !!view.campaign?.hudLocked;
  const lootBanner = c.pendingLoot?.length
    ? h('div', { class: 'dcc-loot-strip' },
        h('b', null, `🎁 Pending Loot Boxes (${c.pendingLoot.length})`),
        h('div', { class: 'row wrap' },
          c.pendingLoot.map((box) => btn(`Open ${box.name}`, () => callbacks.onOpenLoot?.(box.id), {
            class: 'primary small',
            disabled: !view.lootOpens || hudLocked,
            title: !view.lootOpens ? 'Loot boxes open in a saferoom' : hudLocked ? 'Unlock HUD at Tutorial Guild first' : `Open ${box.name}`,
          }))))
    : null;

  const inv = c.inventory || [];
  const rows = inv.map((it) => h('div', { class: 'dcc-inv-row' },
    h('span', { class: 'inv-name ink-val' }, `${it.icon ? `${it.icon} ` : ''}${it.name}${it.equipped ? ' (equipped)' : ''}`,
      it.equippable ? h('span', { class: 'inv-slot' }, slotLabel(it)) : null),
    h('span', { class: 'inv-qty ink-val' }, String(it.qty ?? 1)),
    h('span', { class: 'inv-notes' },
      h('span', { class: 'ink-val small' }, it.text || ''),
      h('span', { class: 'inv-acts' },
        it.usable || it.heal ? btn('Use', () => callbacks.onUseItem?.(it.itemId, `c:${c.id}`), { class: 'ghost small', disabled: hudLocked && !!it.heal }) : null,
        it.equippable ? btn(it.equipped ? 'Unequip' : 'Equip', () => callbacks.onEquip?.(it.itemId, !it.equipped), { class: 'ghost small' }) : null,
        callbacks.onGive ? btn('Give', () => callbacks.onGive(it.itemId), { class: 'ghost small' }) : null))));
  while (rows.length < 15) {
    rows.push(h('div', { class: 'dcc-inv-row blank', 'aria-hidden': 'true' },
      h('span', { class: 'inv-name' }), h('span', { class: 'inv-qty' }), h('span', { class: 'inv-notes' })));
  }

  return [
    h('div', { class: 'dcc-bar' }, 'INVENTORY'),
    lootBanner,
    h('div', { class: 'dcc-inv-head' },
      h('span', { class: 'inv-name' }, 'Item'),
      h('span', { class: 'inv-qty' }, 'Quantity'),
      h('span', { class: 'inv-notes' }, 'Notes')),
    h('div', { class: 'dcc-ledger-body' }, rows),
  ];
}

// ------------------------------------------------------------------ Page 5: Kills, Guilds & Pets
function pageDossier({ view, c, notes, patchNote }) {
  const kills = c.killLog || (Array.isArray(c.kills) ? c.kills : []); // Crawl World keeps the count in `kills`
  const guilds = [];
  if (view.campaign?.guide) guilds.push(`Tutorial Guild · Game Guide: ${view.campaign.guide.name}`);
  if (c.achievements?.length) {
    for (const a of c.achievements.slice(-4)) guilds.push(`★ ${a.title}`);
  }
  const companionBar = (prefix, title) => {
    const cur = Number(notes[`${prefix}Hp`]);
    const max = Number(notes[`${prefix}Max`]);
    const has = Number.isFinite(max) && max > 0;
    const bar = healthBar({ hp: has ? (Number.isFinite(cur) ? cur : max) : 0, max: has ? max : 10, text: has ? 'numbers' : 'none', label: `${title} health` });
    bar.classList.add('dcc-hbar', 'compact');
    if (!has) bar.append(h('span', { class: 'hb-text', 'aria-hidden': 'true' }, '— / —'));
    return h('div', { class: 'dcc-comp-bar' },
      bar,
      h('div', { class: 'dcc-comp-nums' },
        h('input', { type: 'number', min: '0', placeholder: 'Cur', value: notes[`${prefix}Hp`] ?? '', 'aria-label': `${title} current HP`, onchange: (e) => { patchNote(`${prefix}Hp`, e.target.value); } }),
        h('span', { class: 'muted' }, '/'),
        h('input', { type: 'number', min: '0', placeholder: 'Max', value: notes[`${prefix}Max`] ?? '', 'aria-label': `${title} max HP`, onchange: (e) => { patchNote(`${prefix}Max`, e.target.value); } })));
  };

  return h('div', { class: 'dcc-p5-grid' },
    h('div', { class: 'dcc-p5-col' },
      h('div', { class: 'dcc-box-card' },
        h('div', { class: 'dcc-bar' }, 'PET'),
        companionBar('pet', 'Pet'),
        h('textarea', { class: 'dcc-note-area ink-val small', rows: '4', placeholder: 'Pet stats, attacks & special abilities…', oninput: (e) => patchNote('pet', e.target.value) }, notes.pet || '')),
      h('div', { class: 'dcc-box-card' },
        h('div', { class: 'dcc-bar' }, 'MOUNT / VEHICLE'),
        companionBar('mount', 'Mount / Vehicle'),
        h('textarea', { class: 'dcc-note-area ink-val small', rows: '4', placeholder: 'Size, Move, DR, Occupants & Accessories…', oninput: (e) => patchNote('mount', e.target.value) }, notes.mount || ''))),
    h('div', { class: 'dcc-p5-col' },
      h('div', { class: 'dcc-box-card grow' },
        h('div', { class: 'dcc-bar' }, 'IMPORTANT THINGS I’VE KILLED'),
        h('ul', { class: 'dcc-ruled-list' },
          Array.from({ length: Math.max(10, kills.length) }, (_, i) => h('li', { class: 'ink-val small' },
            kills[i] ? `${kills[i].name}${kills[i].scene ? ` (${kills[i].scene})` : ''}` : '')))),
      h('div', { class: 'dcc-box-card' },
        h('div', { class: 'dcc-bar' }, 'CLUBS, SOCIETIES, GUILDS, ETC'),
        h('ul', { class: 'dcc-ruled-list' },
          Array.from({ length: Math.max(5, guilds.length) }, (_, i) => h('li', { class: 'ink-val small' }, guilds[i] || ''))))),
    h('div', { class: 'dcc-p5-col' },
      h('div', { class: 'dcc-box-card grow' },
        h('div', { class: 'dcc-bar' }, 'PERSONAL SPACE'),
        h('div', { class: 'dcc-ps-row' }, h('span', null, 'Tier'), h('input', { type: 'text', class: 'dcc-inline-input ink-val small', value: notes.psTier || '', oninput: (e) => patchNote('psTier', e.target.value) })),
        h('div', { class: 'dcc-ps-row' }, h('span', null, 'Size'), h('input', { type: 'text', class: 'dcc-inline-input ink-val small', value: notes.psSize || '', oninput: (e) => patchNote('psSize', e.target.value) })),
        h('div', { class: 'dcc-ps-row' }, h('span', null, 'Amenities'), h('span', null, '')),
        h('textarea', { class: 'dcc-note-area ink-val small', rows: '7', placeholder: 'Personal space upgrades & amenities…', oninput: (e) => patchNote('psAmenities', e.target.value) }, notes.psAmenities || '')),
      h('div', { class: 'dcc-box-card' },
        h('div', { class: 'dcc-bar' }, 'DEITY'),
        h('textarea', { class: 'dcc-note-area ink-val small', rows: '4', placeholder: 'Patron deity & blessings…', oninput: (e) => patchNote('deity', e.target.value) }, notes.deity || ''))));
}

// ------------------------------------------------------------------ Page 6: Race, Class & Sponsors
function pageAbilities({ c, notes, patchNote }) {
  const isAnimal = /animal|goat|cat|dog|pet/i.test(c.race || '');
  const racialDefault = isAnimal
    ? `${c.race}: Natural attack (Slice Attack / Bite). Can’t wield human weapons; can’t cast spells untrained. Speaks after Enhanced Pet Biscuit.`
    : `${c.race || 'Human'}: Standard crawler traits. Race selection unlocks on Floor 3.`;
  return h('div', { class: 'dcc-p6-grid' },
    h('div', { class: 'dcc-box-card' },
      h('div', { class: 'dcc-bar' }, 'RACIAL ABILITIES'),
      h('p', { class: 'ink-val small', style: { padding: '6px 8px', margin: 0 } }, racialDefault),
      h('textarea', { class: 'dcc-note-area ink-val small', rows: '14', placeholder: 'Additional racial abilities unlocked on Floor 3…', oninput: (e) => patchNote('racial', e.target.value) }, notes.racial || '')),
    h('div', { class: 'dcc-box-card' },
      h('div', { class: 'dcc-bar' }, 'CLASS ABILITIES'),
      h('p', { class: 'ink-val small', style: { padding: '6px 8px', margin: 0 } }, `Class: ${c.class || 'Chosen on Floor 3'}`),
      h('textarea', { class: 'dcc-note-area ink-val small', rows: '14', placeholder: 'Class abilities unlocked on Floor 3…', oninput: (e) => patchNote('classAbil', e.target.value) }, notes.classAbil || '')),
    h('div', { class: 'dcc-p6-sponsors' },
      [1, 2, 3].map((n) => h('div', { class: 'dcc-box-card' },
        h('div', { class: 'dcc-bar' }, 'SPONSOR'),
        h('textarea', { class: 'dcc-note-area ink-val small', rows: '5', placeholder: `Sponsor #${n} notes & gifts…`, oninput: (e) => patchNote(`sponsor${n}`, e.target.value) }, notes[`sponsor${n}`] || '')))));
}
