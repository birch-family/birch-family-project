// Full 7-Step Book Character Creation Wizard for Crawl World (crawl/world.html).
// Uses the official Crawlers & Customization arithmetic & tables from `campaign/builder.js`
// (and the sealed Floor One pack in Cloud mode), adapted for self-paced browser play with
// local dice rolls, clear rules context, Rank 5 upgrade previews, Hand-to-Hand Damage Effect
// selection, Human & Enhanced Earth Animal support, and optional Floor 1-2 early Class flavor.

import { h, btn, modText } from '../ui.js';
import { STAT_NAMES, STAT_KEYS } from '../pack.js';
import { play as playSfx } from '../sound.js';
import {
  STEPS,
  STEP_TITLES,
  BUILDER_DEFAULTS,
  ANIMAL_SIZES,
  customKitSlotsFor,
  kitsFor,
  combatChoices,
  combatLabel,
  combatFormula,
  attackFor,
  previewSheet,
  draftProblems,
  stagesFor,
  takenSkills,
  skillLabel,
  skillDetail,
  skillUpgrade5,
  rollStats,
  rollCrawlerNumber,
  formatNumber,
} from '../campaign/builder.js';

const DRAFT_STORAGE_KEY = 'crawl-world-char-draft-v1';
const ALL_STEPS = [...STEPS, 'review'];
const TITLES = { ...STEP_TITLES, review: 'Review & Enter Floor One' };

const PRONOUNS = ['she/her', 'he/him', 'they/them'];
const ANIMAL_EXAMPLES = ['Enhanced Goat', 'Persian Cat', 'Beagle', 'Raccoon', 'Wolf', 'Crow'];

const EARLY_CLASSES = [
  { id: '', name: 'Not yet assigned (Book Default — Floor 3)', blurb: 'Stay true to the novels: enter as an unassigned Crawler and let your choices define you.' },
  { id: 'Brawler / Scrapper', name: 'Brawler / Scrapper', blurb: 'Up-close street fighter who wades into hallway brawls and hits first.' },
  { id: 'Dungeon Scout / Rogue', name: 'Dungeon Scout / Rogue', blurb: 'Quiet explorer, trap-spotter, and ambush specialist who stays two steps ahead.' },
  { id: 'Arcane Dabbler', name: 'Arcane Dabbler', blurb: 'Early spellcaster bending dungeon Mana and flashy effects to survive.' },
  { id: 'Field Medic / Survivalist', name: 'Field Medic / Survivalist', blurb: 'Keeps the party patched up, supplied, and breathing when things go sideways.' },
  { id: 'Tactician / Team Captain', name: 'Tactician / Team Captain', blurb: 'Reads the room, calls plays, and turns chaotic ambushes into clean wins.' },
  { id: "Showrunner's Darling", name: "Showrunner's Darling", blurb: 'Plays to the Syndicate cameras with bold stunts, flair, and high drama.' },
  { id: 'Tinkerer / Sapper', name: 'Tinkerer / Sapper', blurb: 'Salvages dungeon junk, rigs contraptions, and solves problems with explosives.' },
];

const AVATAR_COLORS = [
  { id: '#b91c1c', label: 'Crimson' },
  { id: '#7c3aed', label: 'Royal Purple' },
  { id: '#1d4ed8', label: 'Cobalt' },
  { id: '#0f766e', label: 'Teal' },
  { id: '#b45309', label: 'Amber' },
  { id: '#374151', label: 'Slate' },
];

const STAT_HELP = {
  str: 'Melee to-hit & damage, lifting, climbing, jumping, intimidating.',
  int: 'Max Mana (= INT score!), spells (INT 4+ unlocks Starting Spells!), perception & investigation.',
  con: 'Total Health = CON mod × 10 (each of your 10 Health Bar slots equals your CON mod).',
  dex: 'Your Evade modifier, ranged weapon accuracy, stealth & dodging.',
  cha: 'Persuasion, deception, streetwise rumors, animal handling & winning over Syndicate viewers.',
};

const PERSONAL_FIELDS = [
  {
    key: 'trauma',
    label: 'Past Trauma',
    tableNote: 'Table 11 · 1d12',
    hint: 'Something heavy that happened long before the Collapse. The 24/7 AI GM can echo it in dungeon illusions or tense room moments.',
    animalPh: 'e.g. Realizing I was owned like property, or left at the shelter',
  },
  {
    key: 'looseEnd',
    label: 'Loose End',
    tableNote: 'Table 12 · 1d12',
    hint: 'Unfinished business from Earth you never got to settle — great fuel for character motivation and Safe Room conversations.',
    animalPh: 'e.g. Wonder if my human survived, or the squirrel that got away',
  },
  {
    key: 'regret',
    label: 'Regret',
    tableNote: 'Table 13 · 1d12',
    hint: 'A choice you still wish you could undo. Facing a regret in Floor One often catches the Dungeon AI’s eye for bonus AI Favor.',
    animalPh: 'e.g. Robbed of a blue ribbon, or chewed up the wrong shoe',
  },
];

const WEAPON_CATEGORY_ORDER = ['Natural', 'Bashing', 'Edged', 'Ranged', 'Reach'];

const localRng = (sides) => Math.floor(Math.random() * sides) + 1;

function blankDraft() {
  return {
    step: 'identity',
    name: '',
    pronouns: 'they/them',
    crawlerNumber: '',
    kind: 'human',
    species: '',
    size: '',
    earlyClass: '',
    earlyRace: '',
    avatarColor: '#7c3aed',
    blurb: '',
    backgrounds: {},
    stats: { method: null, values: {} },
    combat: null,
    personal: { secret: {} },
    story: {},
    kit: null,
    custom: {},
    pin: '',
  };
}

/**
 * Create a self-contained Crawl World 7-step Character Creation controller.
 * @param {{ onSubmit: (draft: object) => void, onCancel: () => void, rerender: () => void, sfxEnabled?: () => boolean }} env
 */
export function createWorldBuilder(env) {
  const { onSubmit, onCancel, rerender, sfxEnabled = () => true } = env;
  const ui = {
    openStage: null,
    customClass: false,
    customPersonal: {},
    notice: '',
  };

  let draft = (() => {
    try {
      const saved = JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY) || 'null');
      if (saved && typeof saved === 'object') return { ...blankDraft(), ...saved };
    } catch { /* private mode */ }
    return blankDraft();
  })();

  if (!ALL_STEPS.includes(draft.step)) draft.step = 'identity';

  function save() {
    try { localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft)); } catch { /* */ }
  }

  function clearSavedDraft() {
    draft = blankDraft();
    ui.openStage = null;
    ui.customClass = false;
    ui.customPersonal = {};
    ui.notice = '';
    try { localStorage.removeItem(DRAFT_STORAGE_KEY); } catch { /* */ }
  }

  function beep(kind) {
    if (sfxEnabled()) playSfx(kind);
  }

  function mutate(fn, { redraw = true } = {}) {
    fn(draft);
    save();
    if (redraw) rerender();
  }

  function goStep(stepId) {
    draft.step = stepId;
    ui.notice = '';
    save();
    rerender();
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch { /* */ }
  }

  const field = (label, input, hint) => h('label', { class: 'wb-field' },
    h('span', { class: 'wb-label' }, label),
    input,
    hint ? h('small', { class: 'muted' }, hint) : null);

  const textIn = (value, onValue, attrs = {}) => h(attrs.rows ? 'textarea' : 'input', {
    ...(attrs.rows ? {} : { type: 'text', value: value ?? '' }),
    autocomplete: 'off',
    ...attrs,
    oninput: (e) => { onValue(e.target.value); save(); },
  }, attrs.rows ? value ?? '' : null);

  const chip = (label, on, onclick, attrs = {}) => btn(label, onclick, {
    class: `wb-chip${on ? ' on' : ''}`,
    'aria-pressed': String(!!on),
    ...attrs,
  });

  // ------------------------------------------------------------------ Step Nav & Progress
  function renderStepNav(tables, rules) {
    const problems = draftProblems(draft, tables, rules);
    const curIdx = ALL_STEPS.indexOf(draft.step);
    return h('nav', { class: 'wb-steps', 'aria-label': 'Character creation steps' },
      ALL_STEPS.map((s, idx) => {
        const done = s !== 'review' && !problems[s]?.length;
        const active = s === draft.step;
        return btn([
          h('span', { class: 'wb-step-num' }, done && !active ? '✓' : String(idx + 1)),
          h('span', { class: 'wb-step-lbl' }, s === 'review' ? 'Review' : TITLES[s]),
        ], () => goStep(s), {
          class: `wb-step${active ? ' now' : ''}${done ? ' done' : ''}`,
          'aria-current': active ? 'step' : null,
          title: `Step ${idx + 1}: ${TITLES[s]}`,
        });
      }));
  }

  // ------------------------------------------------------------------ Live Sheet Peek
  function renderSheetPeek(tables, rules, full = false) {
    const pv = previewSheet(draft, tables, rules);
    const kind = draft.kind === 'animal' ? 'animal' : 'human';
    const raceDisplay = (draft.earlyRace || '').trim() || (kind === 'animal' ? (draft.species || 'Enhanced Animal') : 'Human');
    const classDisplay = (draft.earlyClass || '').trim() || 'Not yet assigned (Floor 3)';
    const choice = combatChoices(draft, tables).find((c) => c.id === draft.combat?.id);
    const chosenEffect = choice?.effectOptions?.length
      ? (choice.effectOptions.find((e) => e.name === draft.combat?.effectName) || choice.effectOptions[0])
      : choice?.effect;
    const kitName = draft.kit === 'custom'
      ? customKitSlotsFor(draft).map((s) => draft.custom?.[s.key]).filter(Boolean).join(', ')
      : kitsFor(draft, tables).find((k) => k.id === draft.kit)?.name;

    const body = [
      h('div', { class: 'row wrap', style: { gap: '8px', alignItems: 'center', marginBottom: '8px' } },
        h('span', { class: 'wb-ava-dot', style: { background: draft.avatarColor || '#7c3aed' } }, (pv.name || '?').slice(0, 2).toUpperCase()),
        h('div', null,
          h('b', null, pv.name || 'Unnamed Crawler'),
          h('div', { class: 'muted small' }, [raceDisplay, classDisplay, draft.pronouns, pv.crawlerNumber ? `#${pv.crawlerNumber}` : ''].filter(Boolean).join(' · ')))),
      pv.stats
        ? h('div', { class: 'wb-stat-strip' }, pv.stats.map((s) => h('div', { class: 'wb-stat-pill' },
            h('small', null, s.key.toUpperCase()),
            h('b', null, String(s.score)),
            h('span', { class: 'muted small' }, modText(s.mod)))))
        : h('p', { class: 'muted small', style: { margin: '4px 0' } }, 'Stats not set yet — derived Health, Mana & Evade appear once you finish Step 3.'),
      pv.health
        ? h('div', { class: 'row wrap', style: { gap: '6px', margin: '8px 0' } },
            h('span', { class: 'pill small' }, `❤️ ${pv.health.max} HP (${pv.health.slots} × ${pv.health.perSlot})`),
            h('span', { class: 'pill small' }, `🔷 ${pv.mana} Mana`),
            h('span', { class: 'pill small' }, `🛡️ Evade ${modText(pv.evade)}`),
            h('span', { class: 'pill small' }, `⭐ AI Favor ${pv.aiFavor}`),
            pv.size ? h('span', { class: 'pill small' }, `📏 ${pv.size}`) : null)
        : null,
      pv.attacks.length
        ? h('p', { class: 'small', style: { margin: '6px 0' } },
            h('b', null, 'Attacks: '),
            pv.attacks.map((a, idx) => {
              const customWep = idx === 1 && choice?.kind === 'weapon' && (draft.combat?.weaponLabel || '').trim();
              const nm = customWep && customWep.toLowerCase() !== a.name.toLowerCase() ? `${customWep} (${a.name})` : a.name;
              return `${nm} (d20${modText(a.toHit)}, ${a.damage})`;
            }).join(' · '))
        : null,
      chosenEffect
        ? h('p', { class: 'small', style: { margin: '4px 0' } }, h('b', null, `Style Effect: `), `${chosenEffect.name} (Rank 3)`)
        : null,
      pv.skills.length
        ? h('p', { class: 'small', style: { margin: '6px 0' } },
            h('b', null, `Skills (${pv.skills.length}): `),
            pv.skills.map((s) => `${skillLabel(s, tables)} R${s.rank}`).join(', '))
        : null,
      full && kitName
        ? h('p', { class: 'small', style: { margin: '6px 0' } }, h('b', null, 'Starting Kit: '), kitName)
        : null,
      full && choice?.loot?.length
        ? h('p', { class: 'small', style: { margin: '4px 0' } }, h('b', null, 'Bonus Safe Room Loot: '), '🎁 Bronze Weapon Box (opens once you reach The Tutorial Guild!)')
        : null,
      full
        ? PERSONAL_FIELDS.map((pf) => (draft.personal?.[pf.key]
            ? h('p', { class: 'small', style: { margin: '4px 0' } },
                h('b', null, `${pf.label}: `),
                draft.personal[pf.key],
                draft.personal?.secret?.[pf.key] ? ' 🤫 (private)' : '')
            : null))
        : null,
      full && (draft.story?.outside || draft.story?.party)
        ? h('div', { class: 'small muted', style: { marginTop: '6px' } },
            draft.story.outside ? h('div', null, h('b', null, 'Why outside: '), draft.story.outside) : null,
            draft.story.party ? h('div', null, h('b', null, 'Party tie: '), draft.story.party) : null)
        : null,
    ];

    if (full) return h('div', { class: 'wb-preview-card' }, body);
    return h('details', { class: 'wb-peek' },
      h('summary', null, `📋 Live Sheet Preview${pv.name ? ` · ${pv.name}` : ''}${pv.skills.length ? ` · ${pv.skills.length} skills` : ''}`),
      h('div', { style: { marginTop: '10px' } }, body));
  }

  // ------------------------------------------------------------------ Step 1: Identity, Species & Class
  function renderIdentityStep(rules) {
    const isAnimal = draft.kind === 'animal';
    const knownClassIds = EARLY_CLASSES.map((c) => c.id);
    const isCustomClass = ui.customClass || (draft.earlyClass && !knownClassIds.includes(draft.earlyClass));

    return [
      h('p', { class: 'muted' }, 'Who were you the night the Earth collapsed and the glowing staircases appeared? Take your time — every choice shows up on your interactive paper sheet and informs the 24/7 AI Game Master.'),

      h('div', { class: 'wb-grid-2' },
        field('Crawler Name', textIn(draft.name, (x) => { draft.name = x; }, {
          maxlength: '40',
          placeholder: isAnimal ? 'e.g. Prepotente, Princess Donut, Barnaby' : 'e.g. Carl, Yolanda, Alex Rivera',
        }), 'What the System AI announces when you enter Floor One.'),
        h('div', { class: 'wb-field' },
          h('span', { class: 'wb-label' }, 'Crawler Number'),
          h('div', { class: 'row', style: { gap: '8px' } },
            textIn(draft.crawlerNumber, (x) => { draft.crawlerNumber = x; }, {
              inputmode: 'numeric',
              placeholder: `${formatNumber(rules.crawlerNumber.min)} – ${formatNumber(rules.crawlerNumber.max)}`,
              'aria-label': 'Crawler number',
              style: { flex: '1 1 140px' },
            }),
            btn('🎲 Roll Number', () => {
              beep('dice');
              mutate((d) => { d.crawlerNumber = formatNumber(rollCrawlerNumber(localRng, rules)); });
            }, { class: 'ghost small' })),
          h('small', { class: 'muted' }, 'Roughly how many crawlers entered the World Dungeon before you (500,000 – 12,900,000).'))),

      h('div', { class: 'wb-field' },
        h('span', { class: 'wb-label' }, 'Pronouns'),
        h('div', { class: 'wb-chips' },
          PRONOUNS.map((p) => chip(p, draft.pronouns === p, () => mutate((d) => { d.pronouns = p; }))),
          chip('Other…', !PRONOUNS.includes(draft.pronouns), () => mutate((d) => { if (PRONOUNS.includes(d.pronouns)) d.pronouns = ''; }))),
        !PRONOUNS.includes(draft.pronouns)
          ? textIn(draft.pronouns, (x) => { draft.pronouns = x; }, { maxlength: '20', placeholder: 'e.g. xe/xem', 'aria-label': 'Custom pronouns' })
          : null),

      h('div', { class: 'wb-field' },
        h('span', { class: 'wb-label' }, 'Species / Origin (Human or Enhanced Earth Animal)'),
        h('div', { class: 'wb-grid-2' },
          btn([
            h('div', { class: 'wb-card-title' }, '🧑 Human Crawler'),
            h('div', { class: 'muted small' }, 'Starts with 1 AI Favor, Unarmed Combat (STR) Rank 3, Medium (4) size, and Human Background tables (Childhood, Adolescence, Career, Hobby).'),
          ], () => mutate((d) => {
            if (d.kind !== 'human') {
              d.kind = 'human';
              d.backgrounds = {};
              d.combat = null;
              d.kit = null;
              d.species = '';
              d.size = '';
            }
          }), { class: `wb-choice-card${!isAnimal ? ' on' : ''}`, 'aria-pressed': String(!isAnimal) }),
          btn([
            h('div', { class: 'wb-card-title' }, '🐾 Enhanced Earth Animal'),
            h('div', { class: 'muted small' }, 'A pet or tame animal enhanced by the dungeon to speak & fight! Uses Animal Backgrounds (Youth, Training, Adult Life, Quirk), Slice Attack (DEX) Rank 3, custom Size (Table 10), and starts with 0 AI Favor.'),
          ], () => mutate((d) => {
            if (d.kind !== 'animal') {
              d.kind = 'animal';
              d.backgrounds = {};
              d.combat = null;
              d.kit = null;
              if (!d.size) d.size = 'Small (2)';
            }
          }), { class: `wb-choice-card${isAnimal ? ' on' : ''}`, 'aria-pressed': String(isAnimal) }))),

      isAnimal
        ? h('div', { class: 'wb-callout' },
            field('What kind of animal are you?', textIn(draft.species, (x) => { draft.species = x; }, {
              maxlength: '36',
              placeholder: 'e.g. Enhanced Goat, Persian Cat, Beagle, Raccoon',
            }), 'Quick picks:'),
            h('div', { class: 'wb-chips', style: { marginBottom: '10px' } },
              ANIMAL_EXAMPLES.map((ex) => chip(ex, draft.species === ex, () => mutate((d) => { d.species = ex; })))),
            h('div', { class: 'wb-field' },
              h('span', { class: 'wb-label' }, 'Animal Size (Book Table 10)'),
              h('div', { class: 'wb-chips' },
                ANIMAL_SIZES.map((s) => chip(`${s.value} · ${s.hint}`, draft.size === s.value, () => mutate((d) => { d.size = s.value; }))))))
        : null,

      h('div', { class: 'wb-callout' },
        h('div', { class: 'wb-label', style: { marginBottom: '4px' } }, '✨ Floor 1–2 Starting Class / Archetype (Crawl World Early Option)'),
        h('p', { class: 'muted small', style: { margin: '0 0 8px' } }, 'In the novels, official Class Selection happens on Floor 3. Since Crawl World covers Floors 1–2, you can stay Book Default OR pick an early archetype now — it prints on your sheet and guides how the 24/7 AI GM frames your moments!'),
        h('div', { class: 'wb-grid-2' },
          EARLY_CLASSES.map((c) => btn([
            h('b', { class: 'small' }, c.name),
            h('div', { class: 'muted small' }, c.blurb),
          ], () => {
            ui.customClass = false;
            mutate((d) => { d.earlyClass = c.id; });
          }, { class: `wb-mini-card${!isCustomClass && (draft.earlyClass || '') === c.id ? ' on' : ''}`, 'aria-pressed': String(!isCustomClass && (draft.earlyClass || '') === c.id) })),
          btn([
            h('b', { class: 'small' }, '✏️ Custom Class / Title'),
            h('div', { class: 'muted small' }, 'Invent your own Floor 1–2 archetype label.'),
          ], () => {
            ui.customClass = true;
            if (knownClassIds.includes(draft.earlyClass || '')) draft.earlyClass = '';
            save();
            rerender();
          }, { class: `wb-mini-card${isCustomClass ? ' on' : ''}`, 'aria-pressed': String(isCustomClass) })),
        isCustomClass
          ? h('div', { style: { marginTop: '8px' } },
              textIn(draft.earlyClass, (x) => { draft.earlyClass = x; }, { maxlength: '42', placeholder: 'e.g. Chaos Alchemist, Rogue Barista, Goat Paladin', 'aria-label': 'Custom starting class' }))
          : null),

      h('div', { class: 'wb-field' },
        h('span', { class: 'wb-label' }, 'Map Token Color'),
        h('div', { class: 'wb-chips' },
          AVATAR_COLORS.map((c) => btn([
            h('span', { class: 'wb-swatch', style: { background: c.id } }),
            c.label,
          ], () => mutate((d) => { d.avatarColor = c.id; }), { class: `wb-chip${draft.avatarColor === c.id ? ' on' : ''}`, 'aria-pressed': String(draft.avatarColor === c.id) })))),

      field('Appearance & First Impression (Optional)', textIn(draft.blurb, (x) => { draft.blurb = x; }, {
        rows: '2',
        maxlength: '260',
        placeholder: isAnimal
          ? 'Breed, coat, collar, attitude — what do other crawlers notice first?'
          : 'What were you wearing when the stairs opened? What vibe do you give off?',
      }), 'Shown on your crawler card and shared with the AI GM.'),
    ];
  }

  // ------------------------------------------------------------------ Step 2: Backgrounds (4 Stages)
  function renderBackgroundsStep(tables) {
    const stages = stagesFor(draft, tables);
    return [
      h('p', { class: 'muted' }, 'In Crawlers & Customization, the System evaluates four chapters of your life before the dungeon. For each chapter, choose an option (or roll 1d12 / 1d6!), then pick 2 of its 3 skills.'),
      h('div', { class: 'wb-callout small' },
        h('b', null, '💡 Pro Tip — Rank Weight & No Double-Dipping: '),
        'Your ', h('b', null, 'Career / Adult Life'), ' grants ', h('b', null, 'Rank 3'), ' skills (your strongest!), ',
        h('b', null, 'Hobby / Quirk'), ' grants ', h('b', null, 'Rank 2'), ', and early years grant ', h('b', null, 'Rank 1'),
        '. Picking the same skill twice does NOT stack — you keep only the higher rank, so avoid ⚠️ duplicates!'),
      stages.map((st, idx) => {
        const pick = draft.backgrounds?.[st.id] || {};
        const option = st.options.find((o) => o.id === pick.option);
        const need = st.pick ?? 2;
        const taken = takenSkills(draft, tables, st.id);
        const sides = st.die ?? st.options.length;
        const stageTitle = `${idx + 1}. ${st.label[0].toUpperCase() + st.label.slice(1)}`;
        const showAll = !option || ui.openStage === st.id;

        return h('section', { class: 'wb-stage-card' },
          h('div', { class: 'row wrap', style: { alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '6px' } },
            h('div', { class: 'row wrap', style: { alignItems: 'center', gap: '8px' } },
              h('h3', { style: { margin: 0, fontSize: '1.02rem' } }, stageTitle),
              h('span', { class: `pill small${st.rank >= 3 ? ' ok' : ''}` }, `Rank ${st.rank}`),
              option && (pick.skills || []).length === need ? h('span', { class: 'pill ok small' }, '✓ Done') : null),
            h('div', { class: 'row', style: { gap: '6px' } },
              option && !showAll
                ? btn('Change Background', () => { ui.openStage = st.id; rerender(); }, { class: 'ghost small' })
                : null,
              btn(`🎲 Roll 1d${sides}`, () => {
                beep('dice');
                const roll = localRng(sides);
                const chosen = st.options[(roll - 1) % st.options.length];
                ui.openStage = null;
                mutate((d) => { d.backgrounds[st.id] = { option: chosen.id, skills: [], rolled: roll }; });
              }, { class: 'ghost small' }))),
          st.hint ? h('p', { class: 'muted small', style: { margin: '0 0 8px' } }, st.hint) : null,
          pick.rolled ? h('p', { class: 'small', style: { margin: '0 0 8px', color: 'var(--accent)' } }, `🎲 Rolled ${pick.rolled} → ${option?.name || ''}`) : null,

          showAll
            ? h('div', { class: 'wb-option-grid' }, st.options.map((o, oIdx) => btn([
                h('div', { class: 'row', style: { gap: '6px', alignItems: 'baseline' } },
                  h('span', { class: 'wb-num-tag' }, String(oIdx + 1)),
                  h('b', null, o.name)),
                h('div', { class: 'muted small', style: { marginTop: '3px' } }, o.skills.map((s) => skillLabel(s, tables)).join(' · ')),
              ], () => {
                ui.openStage = null;
                mutate((d) => {
                  if (d.backgrounds?.[st.id]?.option !== o.id) {
                    d.backgrounds[st.id] = { option: o.id, skills: [] };
                  }
                });
              }, { class: `wb-opt-btn${o.id === pick.option ? ' on' : ''}`, 'aria-pressed': String(o.id === pick.option) })))
            : null,

          option
            ? h('div', { class: 'wb-skill-box' },
                h('div', { class: 'small', style: { marginBottom: '6px' } },
                  h('b', null, `${option.name}`),
                  ` — choose `,
                  h('b', null, `${need} of 3`),
                  ` skills (at Rank ${st.rank}): `,
                  h('span', { class: 'muted' }, `${(pick.skills || []).length}/${need} picked`)),
                h('div', { class: 'wb-skill-list' }, option.skills.map((s) => {
                  const selected = (pick.skills || []).includes(s.name);
                  const dupStageId = taken[s.name];
                  const dupLabel = dupStageId ? stages.find((x) => x.id === dupStageId)?.label || dupStageId : '';
                  const detail = skillDetail(s, tables);
                  const up5 = skillUpgrade5(s, tables);
                  return btn([
                    h('div', { style: { flex: '1 1 auto' } },
                      h('div', { class: 'row wrap', style: { gap: '6px', alignItems: 'center' } },
                        h('b', null, skillLabel(s, tables)),
                        dupStageId ? h('span', { class: 'wb-warn-tag' }, `⚠️ Already in ${dupLabel} (won’t stack)`) : null),
                      detail ? h('div', { class: 'muted small', style: { marginTop: '2px' } }, detail) : null,
                      up5 ? h('div', { class: 'wb-r5-note' }, `⬆️ Rank 5: ${up5}`) : null),
                    h('span', { class: 'wb-check-mark', 'aria-hidden': 'true' }, selected ? '✓' : '+'),
                  ], () => {
                    mutate((d) => {
                      const list = new Set(d.backgrounds[st.id]?.skills || []);
                      if (list.has(s.name)) list.delete(s.name);
                      else if (list.size < need) list.add(s.name);
                      else { ui.notice = `Pick only ${need} skills from ${option.name} — tap an existing skill to swap it.`; return; }
                      ui.notice = '';
                      d.backgrounds[st.id].skills = [...list];
                    });
                  }, { class: `wb-skill-btn${selected ? ' on' : ''}`, 'aria-pressed': String(selected) });
                })))
            : null);
      }),
    ];
  }

  // ------------------------------------------------------------------ Step 3: Stats (Table 9 Guide)
  function renderStatsStep(tables, rules) {
    const st = draft.stats || { method: null, values: {} };
    const pv = previewSheet(draft, tables, rules);
    const arrayDesc = [...rules.statArray].sort((a, b) => b - a);
    const intVal = st.values?.int ?? 0;

    const pickArrayVal = (statKey, val) => mutate((d) => {
      const vals = { ...(d.stats?.values || {}) };
      const other = STAT_KEYS.find((x) => x !== statKey && vals[x] === val);
      if (other) vals[other] = vals[statKey];
      vals[statKey] = val;
      for (const x of Object.keys(vals)) if (vals[x] === undefined) delete vals[x];
      d.stats = { method: 'array', values: vals };
    });

    return [
      h('p', { class: 'muted' }, 'Assign your five core Dungeon Crawler Carl stats. We do Stats right before Combat so you can see exact attack modifiers and whether you qualify for Starting Spells (INT 4+).'),
      h('div', { class: 'wb-callout small' },
        h('b', null, '📖 Book Table 9 — How DCC Stat Modifiers Work:'),
        h('div', { class: 'row wrap', style: { gap: '8px', marginTop: '6px' } },
          h('span', { class: 'pill small' }, 'Score 1–2 → +1 mod'),
          h('span', { class: 'pill small' }, 'Score 3–5 → +2 mod'),
          h('span', { class: 'pill ok small' }, 'Score 6–9 → +3 mod')),
        h('div', { class: 'muted', style: { marginTop: '6px' } },
          '• Putting ', h('b', null, '6 in CON'), ' jumps you from 20 HP → ', h('b', null, '30 HP'), ' (10 slots × +3 mod). ',
          '• Putting ', h('b', null, '4+ in INT'), ' unlocks ', h('b', null, 'Starting Spells'), ' and sets your Max Mana directly (= INT score).')),

      h('div', { class: 'wb-grid-2' },
        btn([
          h('div', { class: 'wb-card-title' }, `📊 Standard Array (${rules.statArray.join(', ')})`),
          h('div', { class: 'muted small' }, 'Assign 6, 5, 4, 3, and 2 once each in any order. Reliable, balanced, zero bad luck.'),
        ], () => mutate((d) => {
          if (d.stats?.method !== 'array') d.stats = { method: 'array', values: {} };
        }), { class: `wb-choice-card${st.method === 'array' ? ' on' : ''}`, 'aria-pressed': String(st.method === 'array') }),
        btn([
          h('div', { class: 'wb-card-title' }, `🎲 Leave It to Chance (Roll 1d${rules.rollSides} Each)`),
          h('div', { class: 'muted small' }, 'Roll 1d6 in order (STR → INT → CON → DEX → CHA), automatically rerolling 1s (so every stat is 2–6). High risk, high glory!'),
        ], () => {
          if (st.method === 'roll' && Object.keys(st.values || {}).length === 5) return;
          beep('dice');
          mutate((d) => { d.stats = { method: 'roll', values: rollStats(localRng, rules) }; });
        }, { class: `wb-choice-card${st.method === 'roll' ? ' on' : ''}`, 'aria-pressed': String(st.method === 'roll') })),

      st.method === 'roll'
        ? h('div', { class: 'row wrap', style: { gap: '8px', alignItems: 'center' } },
            h('span', { class: 'small muted' }, 'Rolled 1d6 per stat (1s rerolled). Want to roll fresh or switch to Standard Array?'),
            btn('🎲 Reroll Stats', () => {
              beep('dice');
              mutate((d) => { d.stats = { method: 'roll', values: rollStats(localRng, rules) }; });
            }, { class: 'ghost small' }))
        : null,

      st.method
        ? h('div', { class: 'wb-stat-rows' }, STAT_KEYS.map((k) => {
            const val = st.values?.[k];
            const mod = pv.stats?.find((x) => x.key === k)?.mod;
            return h('div', { class: 'wb-stat-row' },
              h('div', { style: { flex: '1 1 220px' } },
                h('div', null,
                  h('b', null, `${k.toUpperCase()} — ${STAT_NAMES[k]}`),
                  val !== undefined && mod !== undefined ? h('span', { class: 'pill ok small', style: { marginLeft: '8px' } }, `Mod ${modText(mod)}`) : null),
                h('div', { class: 'muted small' }, STAT_HELP[k])),
              st.method === 'array'
                ? h('div', { class: 'wb-val-group', role: 'group', 'aria-label': `${STAT_NAMES[k]} score` },
                    arrayDesc.map((n) => btn(String(n), () => pickArrayVal(k, n), {
                      class: `wb-val-btn${val === n ? ' on' : ''}`,
                      'aria-pressed': String(val === n),
                    })))
                : h('div', { class: 'wb-rolled-num' }, String(val ?? '—')));
          }))
        : null,

      pv.health
        ? h('div', { class: 'wb-derived-grid' },
            h('div', { class: 'wb-derived-box' }, h('small', { class: 'muted' }, 'TOTAL HEALTH'), h('b', null, `${pv.health.max} HP`), h('small', { class: 'muted' }, `${pv.health.slots} slots × ${pv.health.perSlot} (CON mod)`)),
            h('div', { class: 'wb-derived-box' }, h('small', { class: 'muted' }, 'MAX MANA'), h('b', null, String(pv.mana)), h('small', { class: 'muted' }, intVal >= 4 ? '✓ Starting Spells unlocked!' : 'Need INT 4+ for Starting Spells')),
            h('div', { class: 'wb-derived-box' }, h('small', { class: 'muted' }, 'EVADE'), h('b', null, modText(pv.evade)), h('small', { class: 'muted' }, 'Interrupt roll: d20 + DEX mod')),
            h('div', { class: 'wb-derived-box' }, h('small', { class: 'muted' }, 'MOVE / STEP'), h('b', null, `${pv.move} / ${pv.step} ft`), h('small', { class: 'muted' }, `AI Favor: ${pv.aiFavor}`)))
        : null,
    ];
  }

  // ------------------------------------------------------------------ Step 4: Combat Choice
  function renderCombatStep(tables, rules) {
    const values = draft.stats?.values || {};
    const haveStats = STAT_KEYS.every((k) => Number.isInteger(values[k]));
    const choices = combatChoices(draft, tables);
    const isAnimal = draft.kind === 'animal';
    const unarmed = tables?.unarmed?.[isAnimal ? 'animal' : 'human'];
    const selectedChoice = choices.find((c) => c.id === draft.combat?.id) || null;

    const formulaLine = (def) => {
      if (!haveStats) return combatFormula(def);
      const a = attackFor(def, rules.combatRank, values, rules);
      return `Hit d20${modText(a.rank + a.statMod)} (${String(a.hitStat).toUpperCase()}) · ${a.damage}${a.range ? ` · ${a.range} ft` : ''}${a.mana ? ` · ${a.mana} Mana` : ''}`;
    };

    const renderCombatCard = (c) => {
      const active = draft.combat?.id === c.id;
      const badges = [];
      if (c.hands === 2) badges.push('👐 2-Handed');
      if (c.range) badges.push(`🎯 ${c.range} ft`);
      if (c.mana) badges.push(`🔷 ${c.mana} Mana + 5 Mana Potions`);
      if (c.loot?.length) badges.push('🎁 +Bronze Weapon Box');
      if (c.aiFavor) badges.push(`⭐ AI Favor ${c.aiFavor}`);
      if (c.reload) badges.push(`🔄 ${c.reload}`);

      return h('div', { class: `wb-combat-wrap${active ? ' on' : ''}` },
        btn([
          h('div', { style: { flex: '1 1 240px' } },
            h('div', { class: 'row wrap', style: { gap: '6px', alignItems: 'center' } },
              h('b', null, combatLabel(c)),
              !c.ok ? h('span', { class: 'wb-warn-tag' }, `🔒 ${c.why}`) : null),
            c.blurb ? h('div', { class: 'muted small', style: { marginTop: '3px' } }, c.blurb) : null,
            badges.length
              ? h('div', { class: 'row wrap', style: { gap: '4px', marginTop: '5px' } },
                  badges.map((b) => h('span', { class: 'pill small' }, b)))
              : null,
            c.upgrade5 ? h('div', { class: 'wb-r5-note' }, `⬆️ Rank 5 Upgrade: ${c.upgrade5}`) : null),
          h('div', { class: 'wb-combat-nums' }, formulaLine(c)),
        ], () => {
          mutate((d) => {
            const defaultEf = c.effectOptions?.[0]?.name || c.effect?.name || '';
            d.combat = {
              id: c.id,
              effectName: d.combat?.id === c.id ? (d.combat?.effectName || defaultEf) : defaultEf,
              weaponLabel: d.combat?.id === c.id ? (d.combat?.weaponLabel || '') : '',
            };
          });
        }, { class: `wb-combat-btn${active ? ' on' : ''}`, 'aria-pressed': String(active), disabled: !c.ok }),

        // If selected Hand-to-Hand Style has 2 official Damage Effect choices, let the player pick!
        active && Array.isArray(c.effectOptions) && c.effectOptions.length
          ? h('div', { class: 'wb-sub-picker' },
              h('div', { class: 'small', style: { marginBottom: '6px' } },
                h('b', null, `👊 Choose Your ${c.name} Signature Damage Effect (Rank 3):`),
                ' ',
                h('span', { class: 'muted' }, 'Declare before rolling your attack; triggers on a hit!')),
              h('div', { class: 'wb-grid-2' }, c.effectOptions.map((ef) => {
                const on = (draft.combat?.effectName || c.effectOptions[0].name) === ef.name;
                return btn([
                  h('b', { class: 'small' }, ef.name),
                  h('div', { class: 'muted small' }, ef.notes),
                ], () => mutate((d) => { d.combat = { ...(d.combat || { id: c.id }), effectName: ef.name }; }),
                { class: `wb-mini-card${on ? ' on' : ''}`, 'aria-pressed': String(on) });
              })))
          : null,

        // If selected Weapon, offer optional custom weapon reskin (C&C p. 12: "Tire Iron (Club)")
        active && c.kind === 'weapon' && !isAnimal
          ? h('div', { class: 'wb-sub-picker' },
              field(`Optional: Give your ${c.name} a personal flavor name (C&C p. 12)`, textIn(draft.combat?.weaponLabel || '', (x) => {
                draft.combat = { ...(draft.combat || { id: c.id }), weaponLabel: x };
              }, { maxlength: '36', placeholder: `e.g. Tire Iron, Baseball Bat, Chef’s Knife → prints as “Name (${c.name})”` })))
          : null);
    };

    const weapons = choices.filter((c) => c.kind === 'weapon');
    const styles = choices.filter((c) => c.kind === 'style');
    const spells = choices.filter((c) => c.kind === 'spell');

    // Group weapons by category (Natural / Bashing / Edged / Ranged / Reach)
    const groupedWeapons = [];
    for (const cat of WEAPON_CATEGORY_ORDER) {
      const list = weapons.filter((w) => (w.category || (isAnimal ? 'Natural' : 'Bashing')) === cat);
      if (list.length) groupedWeapons.push({ cat, list });
    }
    const otherWeps = weapons.filter((w) => !WEAPON_CATEGORY_ORDER.includes(w.category || (isAnimal ? 'Natural' : 'Bashing')));
    if (otherWeps.length) groupedWeapons.push({ cat: 'Other Weapons', list: otherWeps });

    return [
      h('p', { class: 'muted' }, `Every crawler automatically starts with ${unarmed ? combatLabel(unarmed) : 'Unarmed Combat'} at Rank 3 AND the Heal spell (Rank 1). Now choose your signature starting combat specialty — also at Rank 3!`),
      !haveStats ? h('div', { class: 'wb-callout small' }, '💡 Tip: Finish Step 3 (Stats) first to see your exact d20 to-hit bonuses and unlock Starting Spells (INT 4+).') : null,
      h('div', { class: 'wb-callout small' },
        h('div', null, h('b', null, `✓ Automatic Baseline: ${unarmed ? combatLabel(unarmed) : 'Unarmed Combat'} (Rank 3)`), unarmed ? ` — ${formulaLine(unarmed)}` : ''),
        h('div', { class: 'muted', style: { marginTop: '3px' } }, '✓ Plus Heal (Rank 1 Spell, Interrupt): heals 2 Health slots (20% HP) — unlocks once you initialize your HUD at the Tutorial Guild!'),
        h('div', { class: 'muted', style: { marginTop: '3px' } }, '⭐ AI Favor tag: using a low-damage weapon/style for most of a 3+ round fight earns bonus AI Favor from the Dungeon AI.')),

      ...groupedWeapons.map(({ cat, list }) => h('section', { class: 'wb-combat-group' },
        h('h3', { class: 'wb-group-title' }, cat === 'Natural' ? '🐾 Natural Attacks' : `🗡️ Weapons — ${cat}`),
        list.map(renderCombatCard))),

      styles.length
        ? h('section', { class: 'wb-combat-group' },
            h('h3', { class: 'wb-group-title' }, '👊 Hand-to-Hand Fighting Styles (+ Signature Damage Effect & Bronze Weapon Box)'),
            styles.map(renderCombatCard))
        : null,

      spells.length
        ? h('section', { class: 'wb-combat-group' },
            h('h3', { class: 'wb-group-title' }, '✨ Starting Attack Spells (Requires INT 4+ · Includes 5× Standard Mana Potions)'),
            spells.map(renderCombatCard))
        : null,

      selectedChoice ? h('p', { class: 'small', style: { color: '#22c55e', fontWeight: '700' } }, `✓ Selected combat specialty: ${selectedChoice.name}`) : null,
    ];
  }

  // ------------------------------------------------------------------ Step 5: Personal Hooks
  function renderPersonalStep(tables) {
    const isAnimal = draft.kind === 'animal';
    return [
      h('p', { class: 'muted' }, 'Every crawler carries emotional baggage down the stairs (Tables 11–13). Pick from the book tables, roll 1d12, or write your own — the 24/7 AI Game Master reads these hooks and weaves them into your Floor One story!'),
      isAnimal ? h('p', { class: 'muted small' }, 'The book’s tables were written for humans — pick any that fit your animal, or choose “✏️ Write my own…” for an animal-specific hook!') : null,
      PERSONAL_FIELDS.map((pf) => {
        const list = tables?.personal?.[pf.key] || [];
        if (!list.length) return null;
        const cur = draft.personal?.[pf.key] || '';
        const customOn = !!ui.customPersonal[pf.key] || (!!cur && !list.includes(cur));
        return h('section', { class: 'wb-stage-card' },
          h('div', { class: 'row wrap', style: { alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '4px' } },
            h('div', { class: 'row', style: { gap: '8px', alignItems: 'center' } },
              h('h3', { style: { margin: 0, fontSize: '1.02rem' } }, pf.label),
              h('span', { class: 'pill small' }, pf.tableNote)),
            btn(`🎲 Roll 1d${list.length}`, () => {
              beep('dice');
              const roll = localRng(list.length);
              ui.customPersonal[pf.key] = false;
              mutate((d) => { d.personal = { ...(d.personal || {}), [pf.key]: list[(roll - 1) % list.length] }; });
            }, { class: 'ghost small' })),
          h('p', { class: 'muted small', style: { margin: '0 0 8px' } }, pf.hint),
          h('select', {
            'aria-label': pf.label,
            class: 'wb-select',
            onchange: (e) => {
              if (e.target.value === '__custom__') {
                ui.customPersonal[pf.key] = true;
                mutate((d) => {
                  d.personal = { ...(d.personal || {}) };
                  if (list.includes(d.personal[pf.key])) d.personal[pf.key] = '';
                });
              } else {
                ui.customPersonal[pf.key] = false;
                mutate((d) => { d.personal = { ...(d.personal || {}), [pf.key]: e.target.value }; });
              }
            },
          },
            h('option', { value: '' }, `Choose ${pf.label.toLowerCase()}…`),
            list.map((x, idx) => h('option', { value: x, selected: !customOn && cur === x }, `${idx + 1}. ${x}`)),
            h('option', { value: '__custom__', selected: customOn }, '✏️ Write my own…')),
          customOn
            ? h('div', { style: { marginTop: '8px' } },
                textIn(cur, (x) => { draft.personal = { ...(draft.personal || {}), [pf.key]: x }; }, {
                  maxlength: '160',
                  placeholder: isAnimal ? pf.animalPh : `Write your own ${pf.label.toLowerCase()}…`,
                  'aria-label': `Custom ${pf.label}`,
                }))
            : null,
          h('label', { class: 'wb-check-row' },
            h('input', {
              type: 'checkbox',
              checked: !!draft.personal?.secret?.[pf.key],
              onchange: (e) => mutate((d) => {
                d.personal = { ...(d.personal || {}), secret: { ...(d.personal?.secret || {}), [pf.key]: e.target.checked } };
              }),
            }),
            h('span', { class: 'small muted' }, '🤫 Keep private from other players (only you & the AI GM know)')));
      }),
    ];
  }

  // ------------------------------------------------------------------ Step 6: The Night It Happened
  function renderStoryStep() {
    const isAnimal = draft.kind === 'animal';
    return [
      h('p', { class: 'muted' }, 'When the Syndicate collapsed every roof on Earth at 2:23 AM, only people (and animals) who happened to be outside survived long enough to find a staircase. Jot down a sentence or two — both are optional, and the AI GM loves referencing them!'),
      field('Why were you outside when the world ended?', textIn(draft.story?.outside || '', (x) => {
        draft.story = { ...(draft.story || {}), outside: x };
      }, {
        rows: '3',
        maxlength: '280',
        placeholder: isAnimal
          ? 'Chasing a raccoon into the yard? Carried outside in your human’s arms? Snuck out the porch door?'
          : 'Walking your cat in boxers and Crocs? Working the night shift? Taking out the trash?',
      })),
      field('How do you know the other crawlers (if at all)?', textIn(draft.story?.party || '', (x) => {
        draft.story = { ...(draft.story || {}), party: x };
      }, {
        rows: '3',
        maxlength: '280',
        placeholder: isAnimal
          ? 'Who was your human? How did you end up with an Enhanced Pet Biscuit?'
          : 'Same apartment building, coworkers, friends on a late-night walk, or total strangers…',
      })),
    ];
  }

  // ------------------------------------------------------------------ Step 7: Starting Kit
  function renderKitStep(tables) {
    const isAnimal = draft.kind === 'animal';
    const slots = customKitSlotsFor(draft);
    const kits = kitsFor(draft, tables);
    const choice = combatChoices(draft, tables).find((c) => c.id === draft.combat?.id) || null;

    return [
      h('p', { class: 'muted' }, isAnimal
        ? 'Pick what you had on you when you ran down the stairs — a collar/harness, a favorite toy, or invent your own!'
        : 'Your weapon (or spells + Mana Potions, or Bronze Weapon Box) already comes from Step 4. Now choose the clothes and pocket junk you entered Floor One with!'),

      choice && (choice.items?.length || choice.loot?.length)
        ? h('div', { class: 'wb-callout small' },
            h('b', null, `✓ Already Included from ${choice.name}: `),
            [
              ...(choice.items || []).map((i) => `${i.qty > 1 ? `${i.qty}× ` : ''}${String(i.itemId || '').replace(/^f1-/, '').replace(/-/g, ' ')}`),
              ...(choice.loot || []).map(() => '🎁 Bronze Weapon Box (opens in your first Safe Room)'),
            ].join(', '))
        : null,

      h('div', { class: 'wb-grid-2' },
        kits.map((k) => btn([
          h('div', { class: 'wb-card-title' }, k.name),
          k.blurb ? h('div', { class: 'muted small' }, k.blurb) : null,
        ], () => mutate((d) => { d.kit = k.id; }), {
          class: `wb-choice-card${draft.kit === k.id ? ' on' : ''}`,
          'aria-pressed': String(draft.kit === k.id),
        })),
        btn([
          h('div', { class: 'wb-card-title' }, '✏️ Custom Kit (Make Your Own)'),
          h('div', { class: 'muted small' }, isAnimal
            ? 'Write your own collar/harness (or “Just fur”), one useful item, and one weird item.'
            : 'Write your own clothes, one useful item, and whatever weird stuff was in your pockets!'),
        ], () => mutate((d) => { d.kit = 'custom'; }), {
          class: `wb-choice-card${draft.kit === 'custom' ? ' on' : ''}`,
          'aria-pressed': String(draft.kit === 'custom'),
        })),

      draft.kit === 'custom'
        ? h('div', { class: 'wb-stage-card', style: { marginTop: '10px' } },
            h('h3', { style: { margin: '0 0 8px', fontSize: '1rem' } }, '✏️ Your Custom Starting Stuff'),
            slots.map((s) => field(s.label, textIn(draft.custom?.[s.key] || '', (x) => {
              draft.custom = { ...(draft.custom || {}), [s.key]: x };
            }, { maxlength: '64', placeholder: s.hint }))))
        : null,
    ];
  }

  // ------------------------------------------------------------------ Step 8: Review & Submit
  function renderReviewStep(tables, rules) {
    const problems = draftProblems(draft, tables, rules);
    const open = STEPS.filter((s) => problems[s]?.length);
    return [
      h('p', { class: 'muted' }, 'Review your finished Level 1 crawler before descending into the Entry Stairwell. Your exact HP & Mana readout will start frosted offline until you reach Mordecai in the Tutorial Guild!'),
      renderSheetPeek(tables, rules, true),
      open.length
        ? h('div', { class: 'wb-callout warn' },
            h('b', null, 'Still needed before entering Floor One:'),
            h('ul', { style: { margin: '6px 0 0', paddingLeft: '18px' } },
              open.map((s) => h('li', { style: { marginBottom: '4px' } },
                btn(`${TITLES[s]}: ${problems[s].join('; ')} →`, () => goStep(s), { class: 'ghost small' })))))
        : h('div', { class: 'wb-callout ok' },
            h('b', null, '✓ Everything is complete!'),
            ' Ready to hear the Announcement and step down into Floor One?'),
      h('div', { class: 'wb-pin-row' },
        h('label', { class: 'wb-field', style: { maxWidth: '280px' } },
          h('span', { class: 'wb-label' }, '🔐 Optional 4-Digit Cross-Device PIN'),
          h('input', {
            type: 'text',
            inputmode: 'numeric',
            maxlength: '4',
            autocomplete: 'off',
            value: draft.pin || '',
            placeholder: 'e.g. 1234 (optional)',
            'aria-label': 'Optional 4-digit resume PIN',
            oninput: (e) => {
              const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
              e.target.value = digits;
              mutate((d) => { d.pin = digits; }, { redraw: false });
            },
          }),
          h('small', { class: 'muted' }, 'Protects your crawler when resuming on another phone or laptop (leave blank for 1-tap resume).'))),
      h('div', { class: 'row wrap', style: { gap: '10px', marginTop: '12px' } },
        btn('🗝️ Enter Floor One with This Crawler →', () => {
          if (open.length) return;
          beep('announce');
          const { step, ...cleanDraft } = draft;
          clearSavedDraft();
          onSubmit(cleanDraft);
        }, { class: 'primary', disabled: !!open.length, style: { minHeight: '44px', padding: '10px 18px', fontSize: '1rem' } }),
        btn('🗑️ Start Fresh Draft', () => {
          if (confirm('Clear your current character draft and start over?')) {
            clearSavedDraft();
            rerender();
          }
        }, { class: 'ghost small' })),
    ];
  }

  // ------------------------------------------------------------------ Main Render
  function render(builderSpec) {
    const tables = builderSpec?.tables || {};
    const rules = { ...BUILDER_DEFAULTS, ...(builderSpec?.rules || {}), allowAnimals: true };
    const idx = ALL_STEPS.indexOf(draft.step);
    const problems = draft.step === 'review' ? [] : (draftProblems(draft, tables, rules)[draft.step] || []);

    let body = null;
    if (draft.step === 'identity') body = renderIdentityStep(rules);
    else if (draft.step === 'backgrounds') body = renderBackgroundsStep(tables);
    else if (draft.step === 'stats') body = renderStatsStep(tables, rules);
    else if (draft.step === 'combat') body = renderCombatStep(tables, rules);
    else if (draft.step === 'personal') body = renderPersonalStep(tables);
    else if (draft.step === 'story') body = renderStoryStep();
    else if (draft.step === 'kit') body = renderKitStep(tables);
    else body = renderReviewStep(tables, rules);

    return h('section', { class: 'card wb-shell' },
      h('div', { class: 'row wrap', style: { alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '10px' } },
        btn('◀ Back to Ready-Made Crawlers', onCancel, { class: 'ghost small' }),
        h('span', { class: 'pill small' }, `Step ${idx + 1} of ${ALL_STEPS.length} · Draft Auto-Saved`)),
      renderStepNav(tables, rules),
      h('h1', { class: 'wb-title' }, `${idx + 1}. ${TITLES[draft.step]}`),
      ui.notice ? h('div', { class: 'wb-callout warn small', role: 'status' }, ui.notice) : null,
      h('div', { class: 'wb-step-body' }, body),
      draft.step !== 'review' ? renderSheetPeek(tables, rules, false) : null,
      h('div', { class: 'wb-foot' },
        problems.length ? h('div', { class: 'muted small' }, `To complete this step: ${problems.join('; ')}.`) : h('div', { class: 'small', style: { color: '#22c55e', fontWeight: '700' } }, draft.step === 'review' ? '' : '✓ Step complete!'),
        h('div', { class: 'row wrap', style: { gap: '8px', justifyContent: 'space-between', width: '100%' } },
          idx > 0
            ? btn(`◀ ${TITLES[ALL_STEPS[idx - 1]]}`, () => goStep(ALL_STEPS[idx - 1]), { class: 'ghost' })
            : btn('◀ Ready-Made Crawlers', onCancel, { class: 'ghost' }),
          idx < ALL_STEPS.length - 1
            ? btn(`Next: ${TITLES[ALL_STEPS[idx + 1]]} ➜`, () => goStep(ALL_STEPS[idx + 1]), { class: problems.length ? 'ghost' : 'primary' })
            : null)));
  }

  function loadDraft(sourceDraft, { fromName = '' } = {}) {
    if (!sourceDraft || typeof sourceDraft !== 'object') return;
    const copied = JSON.parse(JSON.stringify(sourceDraft));
    draft = {
      ...blankDraft(),
      ...copied,
      step: 'identity',
      crawlerNumber: '',
      pin: '',
      name: copied.name ? `${copied.name} (Copy)` : '',
    };
    ui.openStage = null;
    ui.customClass = false;
    ui.customPersonal = {};
    ui.notice = `🧬 Cloned from "${fromName || copied.name || 'Custom Blueprint'}" — tweak any step you like, or jump straight to Review!`;
    save();
  }

  return {
    render,
    loadDraft,
    hasSavedDraft: () => Boolean(draft.name || Object.keys(draft.backgrounds || {}).length),
  };
}
