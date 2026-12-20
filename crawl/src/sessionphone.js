// The phone in Session Zero (src/campaign/session.js): join, then take a ready-made crawler or
// build your own, one step at a time, then the opening (the reveal, the announcement, the
// countdown, the stairs, the door). The draft lives on this phone (localStorage) until it's sent;
// the GM's console sees how far each phone has got, and every die is rolled there, so the TV
// shows it.

import { h, btn, portrait, modText, asset } from './ui.js';
import { STAT_NAMES, STAT_KEYS } from './pack.js';
import {
  STEPS, STEP_TITLES, BUILDER_DEFAULTS, ANIMAL_SIZES, customKitSlotsFor, kitsFor, combatChoices, combatLabel, combatFormula, attackFor, previewSheet, draftProblems,
  stagesFor, takenSkills, skillLabel, skillDetail, formatNumber,
} from './campaign/builder.js';

const ALL_STEPS = [...STEPS, 'review'];
const TITLES = { ...STEP_TITLES, review: 'Check and finish' };
const PERSONAL = [
  { key: 'trauma', label: 'Past trauma', hint: 'Something that happened to you, long before tonight.' },
  { key: 'looseEnd', label: 'Loose end', hint: 'Something up there you never got to finish.' },
  { key: 'regret', label: 'Regret', hint: 'Something you wish you had done differently.' },
];
const PRONOUNS = ['she/her', 'he/him', 'they/them'];
const STAT_HELP = {
  str: 'Hitting hard, lifting, climbing',
  int: 'Mana and spells, noticing, knowing',
  con: 'Health: each of your 10 health slots holds your CON mod',
  dex: 'Dodging (your Evade), aiming, sneaking',
  cha: 'Talking your way in or out',
};
const KIND_LABEL = { weapon: '🗡️ Weapons', style: '👊 Hand-to-hand', spell: '✨ Starting spells' };

/**
 * @param {{ send: (a: object) => Promise<any>, me: string, toast: (t: string) => void, rerender: () => void, unlock: () => void }} env
 */
export function createSessionPhone(env) {
  const { send, me, toast, rerender } = env;
  const ui = { step: 'identity', joinName: '', pregen: null, change: false, sheet: false };
  let draft = null;
  let draftKey = '';
  let progressTimer = null;

  // ---------------------------------------------------------------- the draft
  const blank = () => ({ name: '', pronouns: 'they/them', crawlerNumber: '', kind: 'human', species: '', size: '', blurb: '', backgrounds: {}, stats: { method: null, values: {} }, combat: null, personal: { secret: {} }, story: {}, kit: null, custom: {}, applied: {} });
  function loadDraft(v) {
    const key = `crawl-draft:${v.campaign.title}`;
    if (key === draftKey && draft) return;
    draftKey = key;
    try { draft = { ...blank(), ...(JSON.parse(localStorage.getItem(key) || 'null') || {}) }; } catch { draft = blank(); }
    if (draft.step && ALL_STEPS.includes(draft.step)) ui.step = draft.step;
  }
  function saveDraft(cp, { quiet = false } = {}) {
    draft.step = ui.step;
    try { localStorage.setItem(draftKey, JSON.stringify(draft)); } catch { /* private mode: keep it in memory */ }
    clearTimeout(progressTimer);
    progressTimer = setTimeout(() => sendProgress(cp), quiet ? 1200 : 300);
  }
  function sendProgress(cp) {
    if (!cp) return;
    const pv = previewSheet(draft, cp.builder?.tables, cp.builder?.rules);
    const picks = stagesFor(draft, cp.builder?.tables).map((st) => st.options.find((o) => o.id === draft.backgrounds?.[st.id]?.option)?.name).filter(Boolean);
    send({ type: 'campaign/progress', step: ui.step, summary: { name: draft.name, kind: draft.kind, species: draft.species, crawlerNumber: draft.crawlerNumber, stats: draft.stats?.values && Object.keys(draft.stats.values).length === 5 ? draft.stats.values : null, picks, skills: pv.skills.map((s) => s.name) } }).catch(() => {});
  }
  /** Rolls come back from the GM in the view: put each one into the draft once. */
  function applyRolls(cp, mineP) {
    const rolls = mineP?.rolls || {};
    const t = cp.builder?.tables || {};
    let changed = false;
    for (const [key, value] of Object.entries(rolls)) {
      const sig = JSON.stringify(value);
      if (draft.applied[key] === sig) continue;
      draft.applied[key] = sig;
      changed = true;
      if (key === 'number') draft.crawlerNumber = formatNumber(value);
      else if (key === 'stats') draft.stats = { method: 'roll', values: { ...value } };
      else if (key.startsWith('bg:')) {
        const st = stagesFor({ kind: draft.kind }, t).find((x) => x.id === key.slice(3));
        const o = st?.options[value - 1];
        if (o) draft.backgrounds[st.id] = { option: o.id, skills: [], rolled: true };
      } else if (key.startsWith('personal:')) {
        const k = key.slice(9);
        const v = t.personal?.[k]?.[value - 1];
        if (v) { draft.personal[k] = v; draft.personal.rolled = { ...(draft.personal.rolled || {}), [k]: true }; }
      }
    }
    // the GM allowed a reroll: forget what was rolled
    for (const key of Object.keys(draft.applied)) {
      if (rolls[key] !== undefined) continue;
      delete draft.applied[key];
      changed = true;
      if (key === 'stats') draft.stats = { method: null, values: {} };
      if (key.startsWith('bg:') && draft.backgrounds[key.slice(3)]) draft.backgrounds[key.slice(3)].rolled = false;
      if (key.startsWith('personal:') && draft.personal.rolled) draft.personal.rolled[key.slice(9)] = false;
    }
    if (changed) saveDraft(cp, { quiet: true });
  }
  const set = (cp, fn) => { fn(draft); saveDraft(cp); rerender(); };
  const roll = (what, extra = {}) => { env.unlock(); send({ type: 'campaign/roll', what, ...extra }).catch(() => {}); };

  // ---------------------------------------------------------------- shared bits
  const players = (cp) => cp.players || [];
  const meP = (cp) => players(cp).find((p) => p.dev === me) || null;
  const field = (label, input, hint) => h('label', { class: 'sz-field' }, h('span', null, label), input, hint ? h('small', { class: 'muted' }, hint) : null);
  // a textarea's text is its content (a value attribute does nothing there)
  const textIn = (cp, value, onValue, attrs = {}) => h(attrs.rows ? 'textarea' : 'input', {
    ...(attrs.rows ? {} : { type: 'text', value: value ?? '' }), autocomplete: 'off', ...attrs,
    oninput: (e) => { onValue(e.target.value); saveDraft(cp, { quiet: true }); },
    onchange: () => rerender(),
  }, attrs.rows ? value ?? '' : null);
  const chip = (label, on, onclick, attrs = {}) => btn(label, onclick, { class: `sz-chip${on ? ' on' : ''}`, 'aria-pressed': String(!!on), ...attrs });
  const dieBtn = (label, onclick, attrs = {}) => btn(`🎲 ${label}`, onclick, { class: 'sz-roll', ...attrs });
  const statLine = (stats) => STAT_KEYS.map((k) => `${k.toUpperCase()} ${stats[k]}`).join(' · ');

  /** How every player is doing: the party board (also on the TV). */
  function partyBoard(cp, v) {
    const list = players(cp);
    if (!list.length) return null;
    return h('div', { class: 'card sz-party' },
      h('h3', { class: 'display' }, `The party (${list.length})`),
      list.map((p) => {
        const c = p.crawlerId ? v.crawlers.find((x) => x.id === p.crawlerId) : null;
        const what = p.ready && c ? `${c.name}${p.mode === 'pregen' ? ' · ready-made' : ''}` : p.mode === 'build' ? `building · ${TITLES[p.step] || ''}` : p.mode === 'pregen' ? 'choosing a ready-made crawler' : 'just joined';
        return h('div', { class: `sz-member${p.ready ? ' ready' : ''}${p.dev === me ? ' me' : ''}` },
          h('span', { class: 'dot', 'aria-hidden': 'true' }, p.ready ? '✓' : '…'),
          h('span', null, h('b', null, p.name || 'Someone'), p.dev === me ? ' (you)' : '', h('div', { class: 'muted small' }, what)));
      }));
  }

  // ---------------------------------------------------------------- joining
  function joinScreen(cp, v) {
    const safety = cp.safety;
    const veils = new Set(meP(cp)?.veils || ui.veils || []);
    return [
      h('div', { class: 'sz-hero' },
        v.cover ? h('div', { class: 'sz-cover', style: { backgroundImage: `url("${asset(v.assetBase, v.cover)}")` } }) : null,
        h('h1', { class: 'display' }, cp.title),
        cp.blurb ? h('p', null, cp.blurb) : null),
      h('div', { class: 'card' },
        field('What should everyone call you?', h('input', { type: 'text', autocomplete: 'nickname', maxlength: '40', value: ui.joinName, placeholder: 'Your name (not your crawler’s)', oninput: (e) => { ui.joinName = e.target.value; } }), 'Your crawler gets their own name in a minute.')),
      safety ? h('div', { class: 'card sz-safety' },
        h('h3', { class: 'display' }, '⚠️ Before we start'),
        h('p', null, safety.warning),
        safety.veils.length ? [
          h('p', { class: 'muted small' }, 'Tick anything you want kept off-screen. The GM sees the list, never who ticked it.'),
          h('div', { class: 'sz-veils' }, safety.veils.map((x) => h('label', { class: 'sz-check' },
            h('input', { type: 'checkbox', checked: veils.has(x.id), onchange: (e) => { const s = new Set(ui.veils || []); if (e.target.checked) s.add(x.id); else s.delete(x.id); ui.veils = [...s]; } }),
            h('span', null, x.label)))),
        ] : null) : null,
      btn('Join the party ➜', () => {
        env.unlock();
        const name = ui.joinName.trim();
        if (!name) { toast('Type your name first.'); return; }
        send({ type: 'campaign/join', name }).then(() => (ui.veils?.length ? send({ type: 'campaign/veil', veils: ui.veils }) : null)).catch(() => {});
      }, { class: 'primary big-btn' }),
    ];
  }

  function chooseScreen(cp, v) {
    const pv = cp.pregens || [];
    const free = pv.filter((c) => !c.takenBy).length;
    return [
      h('h2', { class: 'display' }, `Hi, ${meP(cp)?.name || 'crawler'}.`),
      h('p', null, 'Everyone needs a crawler: the person you were the night everything ended. Make your own, or take one that’s ready to go.'),
      btn([h('span', { class: 'sz-big-ico', 'aria-hidden': 'true' }, '🛠️'), h('span', null, h('b', null, 'Build your own'), h('div', { class: 'small' }, 'Who you were, what you did, how you fight. Seven short steps, about 20 minutes. Some of it is rolled on the TV.'))],
        () => { send({ type: 'campaign/choose', mode: 'build' }).catch(() => {}); }, { class: 'card sz-choice' }),
      btn([h('span', { class: 'sz-big-ico', 'aria-hidden': 'true' }, '🎭'), h('span', null, h('b', null, 'Take a ready-made crawler'), h('div', { class: 'small' }, `Pick one and you’re ready in a minute. ${free} of ${pv.length} still free.`))],
        () => { send({ type: 'campaign/choose', mode: 'pregen' }).catch(() => {}); }, { class: 'card sz-choice', disabled: !free }),
      partyBoard(cp, v),
    ];
  }

  // ---------------------------------------------------------------- ready-made crawlers
  function pregenScreen(cp, v) {
    return [
      h('div', { class: 'row' }, btn('◀ Back', () => send({ type: 'campaign/choose', mode: null }).catch(() => {}), { class: 'ghost small' })),
      h('h2', { class: 'display' }, 'Pick your crawler'),
      (cp.pregens || []).map((c) => {
        const taken = c.takenBy && c.takenBy !== me;
        const open = ui.pregen === c.id;
        return h('div', { class: `card sz-pregen${taken ? ' taken' : ''}` },
          h('div', { class: 'row' }, portrait(v.assetBase, c.portrait, c.name),
            h('div', { style: { flex: '1', minWidth: '0' } }, h('b', null, c.name), h('div', { class: 'muted small' }, [c.race, c.pronouns, `Lvl ${c.level}`].filter(Boolean).join(' · ')))),
          c.blurb ? h('p', { class: 'small' }, c.blurb) : null,
          h('div', { class: 'sz-statline' }, STAT_KEYS.map((k) => h('span', null, h('small', null, k.toUpperCase()), h('b', null, String(c.stats[k] ?? '?'))))),
          h('p', { class: 'small' }, `❤️ ${c.hp} health · Evade +${c.evade} · ${c.attacks.join(' · ')}`),
          open ? h('p', { class: 'muted small' }, `Skills: ${c.skills.join(', ')}`) : btn('More…', () => { ui.pregen = c.id; rerender(); }, { class: 'ghost small' }),
          btn(taken ? 'Taken' : `Play as ${c.name.split(' ')[0]}`, () => { env.unlock(); send({ type: 'campaign/pick-pregen', pregenId: c.id }).catch(() => {}); }, { class: 'primary', disabled: taken }));
      }),
    ];
  }

  // ---------------------------------------------------------------- building
  function stepNav(cp) {
    const t = cp.builder?.tables;
    const problems = draftProblems(draft, t, cp.builder?.rules);
    const i = ALL_STEPS.indexOf(ui.step);
    return h('nav', { class: 'sz-steps', 'aria-label': 'Steps' }, ALL_STEPS.map((s, n) => btn(String(n + 1), () => { ui.step = s; saveDraft(cp); rerender(); window.scrollTo(0, 0); }, {
      class: `sz-step${s === ui.step ? ' now' : ''}${s !== 'review' && !problems[s]?.length && n < i ? ' done' : ''}`, 'aria-label': `Step ${n + 1}: ${TITLES[s]}`, 'aria-current': s === ui.step ? 'step' : null,
    })));
  }
  function stepFoot(cp) {
    const i = ALL_STEPS.indexOf(ui.step);
    const problems = ui.step === 'review' ? [] : draftProblems(draft, cp.builder?.tables, cp.builder?.rules)[ui.step] || [];
    const to = (n) => { ui.step = ALL_STEPS[n]; saveDraft(cp); rerender(); window.scrollTo(0, 0); };
    return h('div', { class: 'sz-foot' },
      problems.length ? h('p', { class: 'muted small' }, `Still to do: ${problems.join('; ')}.`) : null,
      h('div', { class: 'row' },
        i > 0 ? btn('◀ Back', () => to(i - 1), { class: 'ghost' }) : btn('◀ Back', () => send({ type: 'campaign/choose', mode: null }).catch(() => {}), { class: 'ghost small', title: 'Back to: build or take a ready-made crawler (your draft is kept)' }),
        h('span', { class: 'spacer' }),
        i < ALL_STEPS.length - 1 ? btn(`${TITLES[ALL_STEPS[i + 1]]} ➜`, () => to(i + 1), { class: problems.length ? '' : 'primary' }) : null));
  }

  function identityStep(cp) {
    const animalsOk = cp.allowAnimals;
    const isAnimal = draft.kind === 'animal';
    const rules = { ...BUILDER_DEFAULTS, ...(cp.builder?.rules || {}) };
    const rolled = meP(cp)?.rolls?.number !== undefined;
    return [
      h('p', null, 'Who were you, the night the world ended? Talk it over with the table as you go.'),
      field('Your crawler’s name', textIn(cp, draft.name, (x) => { draft.name = x; }, { maxlength: '40', placeholder: isAnimal ? 'e.g. Princess Donut, Barnaby' : 'First and last name' })),
      h('div', { class: 'sz-field' }, h('span', null, 'Pronouns'),
        h('div', { class: 'sz-chips' }, PRONOUNS.map((p) => chip(p, draft.pronouns === p, () => set(cp, (d) => { d.pronouns = p; }))),
          chip('other…', !PRONOUNS.includes(draft.pronouns), () => set(cp, (d) => { if (PRONOUNS.includes(d.pronouns)) d.pronouns = ''; }))),
        !PRONOUNS.includes(draft.pronouns) ? textIn(cp, draft.pronouns, (x) => { draft.pronouns = x; }, { maxlength: '20', placeholder: 'e.g. xe/xem', 'aria-label': 'Your pronouns' }) : null),
      h('div', { class: 'sz-field' }, h('span', null, 'Crawler number'),
        h('div', { class: 'row' }, textIn(cp, draft.crawlerNumber, (x) => { draft.crawlerNumber = x; }, { inputmode: 'numeric', placeholder: `${formatNumber(rules.crawlerNumber.min)} – ${formatNumber(rules.crawlerNumber.max)}`, 'aria-label': 'Crawler number', disabled: rolled }),
          rolled ? null : dieBtn('Roll it', () => roll('number'))),
        h('small', { class: 'muted' }, 'Everyone who went down gets a number: roughly how many crawlers entered before you.')),
      h('div', { class: 'sz-field' }, h('span', null, 'You are…'),
        h('div', { class: 'sz-chips' },
          chip('🧑 Human', !isAnimal, () => set(cp, (d) => { if (d.kind !== 'human') { d.kind = 'human'; d.backgrounds = {}; d.combat = null; d.kit = null; } })),
          chip('🐾 An animal', isAnimal, () => set(cp, (d) => { if (d.kind !== 'animal') { d.kind = 'animal'; d.backgrounds = {}; d.combat = null; d.kit = null; } }), { disabled: !animalsOk && !isAnimal })),
        isAnimal
          ? h('small', { class: 'muted' }, 'You were always an Earth animal (a pet or tame animal) who went down the stairs and got enhanced to talk. You start with 0 AI Favor.')
          : animalsOk ? null : h('small', { class: 'muted' }, 'Animal crawlers need the GM’s OK (one per party, and they give up AI Favor).')),
      isAnimal ? [
        field('What kind of animal?', textIn(cp, draft.species, (x) => { draft.species = x; }, { maxlength: '30', placeholder: 'e.g. Persian cat, Beagle, Goat' })),
        h('div', { class: 'sz-field' }, h('span', null, 'Size'),
          h('div', { class: 'sz-chips' }, ANIMAL_SIZES.map((s) => chip(`${s.value} · ${s.hint}`, draft.size === s.value, () => set(cp, (d) => { d.size = s.value; })))),
          textIn(cp, draft.size, (x) => { draft.size = x; }, { maxlength: '20', placeholder: 'Or type a size, e.g. Small (2)', 'aria-label': 'Animal size' })),
      ] : null,
      field('Describe your crawler', textIn(cp, draft.blurb, (x) => { draft.blurb = x; }, { rows: '3', maxlength: '280', placeholder: isAnimal ? 'Breed, markings, collar, attitude — what do people notice first?' : 'What do people notice first? What were you wearing, carrying, worrying about?' })),
    ];
  }

  function backgroundsStep(cp) {
    const t = cp.builder?.tables || {};
    const stages = stagesFor(draft, t);
    return [
      h('p', null, `Four parts of your life before the dungeon. For each, choose one (or roll for it on the TV), then pick ${stages[0]?.pick ?? 2} of its three skills.`),
      h('p', { class: 'muted small' }, 'A skill picked twice doesn’t stack: you keep the higher rank and waste the other pick.'),
      stages.map((st) => {
        const pick = draft.backgrounds[st.id] || {};
        const option = st.options.find((o) => o.id === pick.option);
        const need = st.pick ?? 2;
        const taken = takenSkills(draft, t, st.id);
        const sides = st.die ?? st.options.length;
        const rolledHere = !!pick.rolled;
        return h('section', { class: 'card sz-stage' },
          h('div', { class: 'row' }, h('h3', { class: 'display' }, st.label[0].toUpperCase() + st.label.slice(1)), h('span', { class: 'pill' }, `rank ${st.rank}`), h('span', { class: 'spacer' }),
            rolledHere ? h('span', { class: 'muted small' }, '🎲 rolled') : dieBtn(`Roll 1d${sides}`, () => roll(`bg:${st.id}`, { kind: draft.kind }))),
          h('div', { class: 'sz-options' }, st.options.filter((o) => !option || ui.openStage === st.id || o.id === option.id).map((o) => btn([h('small', { class: 'n' }, String(st.options.indexOf(o) + 1)), h('span', null, h('b', null, o.name), h('div', { class: 'muted small' }, o.skills.map((s) => skillLabel(s, t)).join(', ')))],
            () => { ui.openStage = null; if (o.id !== pick.option) set(cp, (d) => { d.backgrounds[st.id] = { option: o.id, skills: [] }; }); else rerender(); },
            { class: `sz-option${o.id === pick.option ? ' on' : ''}`, 'aria-pressed': String(o.id === pick.option), disabled: rolledHere && o.id !== pick.option }))),
          option && !rolledHere && ui.openStage !== st.id ? btn('Choose a different one', () => { ui.openStage = st.id; rerender(); }, { class: 'ghost small' }) : null,
          option ? h('div', { class: 'sz-skillpick' },
            h('p', { class: 'small' }, `${option.name}: pick ${need}.`),
            h('div', { class: 'sz-options' }, option.skills.map((s) => {
              const on = (pick.skills || []).includes(s.name);
              const dup = taken[s.name];
              const dupLabel = dup ? stages.find((x) => x.id === dup)?.label || dup : '';
              const detail = skillDetail(s, t);
              return btn([
                h('span', null,
                  h('b', null, skillLabel(s, t)),
                  dup ? h('span', { class: 'small warn' }, ` · ⚠️ already from ${dupLabel}`) : null,
                  detail ? h('div', { class: 'muted small' }, detail) : null),
                h('span', { class: 'mark', 'aria-hidden': 'true' }, on ? '✓' : ''),
              ], () => set(cp, (d) => {
                const list = new Set(d.backgrounds[st.id].skills || []);
                if (list.has(s.name)) list.delete(s.name); else if (list.size < need) list.add(s.name); else { toast(`Only ${need}: untick one first.`); return; }
                d.backgrounds[st.id].skills = [...list];
              }), { class: `sz-option sz-skill${on ? ' on' : ''}`, 'aria-pressed': String(on) });
            })),
            option.skills.some((s) => taken[s.name]) ? h('p', { class: 'muted small' }, `⚠️ = you already have it from another part of your life.`) : null) : null);
      }),
    ];
  }

  function statsStep(cp) {
    const rules = { ...BUILDER_DEFAULTS, ...(cp.builder?.rules || {}) };
    const st = draft.stats || { method: null, values: {} };
    const rolled = meP(cp)?.rolls?.stats;
    const pv = previewSheet(draft, cp.builder?.tables, cp.builder?.rules);
    const array = [...rules.statArray].sort((a, b) => b - a);
    const pickArray = (k, val) => set(cp, (d) => {
      const vals = { ...(d.stats.values || {}) };
      const other = STAT_KEYS.find((x) => x !== k && vals[x] === val);
      if (other) vals[other] = vals[k]; // swap
      vals[k] = val;
      for (const x of Object.keys(vals)) if (vals[x] === undefined) delete vals[x];
      d.stats = { method: 'array', values: vals };
    });
    return [
      h('p', null, 'Five stats. Choose one way:'),
      rolled ? null : h('div', { class: 'sz-chips' },
        chip(`Standard array (${rules.statArray.join(', ')})`, st.method === 'array', () => set(cp, (d) => { d.stats = { method: 'array', values: {} }; })),
        chip(`Roll 1d${rules.rollSides} each`, st.method === 'roll', () => set(cp, (d) => { d.stats = { method: 'roll', values: {} }; }))),
      st.method === 'roll' && !rolled ? h('div', { class: 'card' },
        h('p', null, `One d${rules.rollSides} per stat, in order (${STAT_KEYS.map((k) => k.toUpperCase()).join(', ')}). 1s are rolled again. Whatever comes up, you keep: there’s no going back to the array.`),
        dieBtn('Roll my stats on the TV', () => { if (confirm('Roll your stats now? You keep what you get.')) roll('stats'); }, { class: 'sz-roll primary' })) : null,
      st.method ? h('div', { class: 'sz-stats' }, STAT_KEYS.map((k) => {
        const val = st.values?.[k];
        const mod = pv.stats?.find((x) => x.key === k)?.mod;
        return h('div', { class: 'sz-stat' },
          h('div', null, h('b', null, `${k.toUpperCase()} `), h('span', { class: 'muted small' }, STAT_NAMES[k]), h('div', { class: 'muted small' }, STAT_HELP[k])),
          st.method === 'array'
            ? h('div', { class: 'sz-vals', role: 'group', 'aria-label': `${STAT_NAMES[k]} value` }, array.map((n) => btn(String(n), () => pickArray(k, n), { class: `sz-val${val === n ? ' on' : ''}`, 'aria-pressed': String(val === n) })))
            : h('b', { class: 'sz-rolled' }, val ?? '—'),
          val !== undefined && mod !== undefined ? h('span', { class: 'pill' }, modText(mod)) : null);
      })) : null,
      rolled ? h('p', { class: 'muted small' }, `🎲 Rolled on the TV: ${statLine(rolled)}.`) : null,
      pv.health ? h('div', { class: 'kv' },
        h('div', null, h('small', null, 'Health'), h('b', null, `${pv.health.max}`), h('small', null, ` ${pv.health.slots} slots × ${pv.health.perSlot}`)),
        h('div', null, h('small', null, 'Mana'), h('b', null, String(pv.mana))),
        h('div', null, h('small', null, 'Evade'), h('b', null, modText(pv.evade))),
        h('div', null, h('small', null, 'Move / Step'), h('b', null, `${pv.move} / ${pv.step} ft`))) : null,
    ];
  }

  function combatStep(cp) {
    const t = cp.builder?.tables || {};
    const rules = cp.builder?.rules;
    const values = draft.stats?.values || {};
    const haveStats = STAT_KEYS.every((k) => Number.isInteger(values[k]));
    const choices = combatChoices(draft, t);
    const unarmed = t.unarmed?.[draft.kind === 'animal' ? 'animal' : 'human'];
    const line = (def) => {
      if (!haveStats) return combatFormula(def);
      const a = attackFor(def, { ...BUILDER_DEFAULTS, ...(rules || {}) }.combatRank, values, rules);
      return `Hit d20${modText(a.rank + a.statMod)} (${String(a.hitStat).toUpperCase()}) · ${a.damage}${a.range ? ` · ${a.range} ft` : ''}${a.mana ? ` · ${a.mana} mana` : ''}`;
    };
    return [
      h('p', null, `Everyone fights with ${unarmed ? combatLabel(unarmed) : 'their hands'} at rank 3. Choose one more way to fight, also at rank 3.`),
      haveStats ? null : h('p', { class: 'muted small' }, 'Set your stats first to see your exact modifiers.'),
      unarmed ? h('div', { class: 'card sz-given' }, h('b', null, `✓ ${combatLabel(unarmed)}`), h('div', { class: 'muted small' }, line(unarmed))) : null,
      ['weapon', 'style', 'spell'].map((kind) => {
        const list = choices.filter((c) => c.kind === kind);
        if (!list.length) return null;
        const head = kind === 'weapon' && draft.kind === 'animal' ? '🐾 Natural attacks' : KIND_LABEL[kind];
        return h('section', null, h('h3', { class: 'display' }, head),
          list.map((c) => btn([
            h('span', null, h('b', null, combatLabel(c)), c.blurb ? h('div', { class: 'muted small' }, c.blurb) : null, c.effect ? h('div', { class: 'small' }, `${c.effect.name}: ${c.effect.notes || ''}`) : null, !c.ok ? h('div', { class: 'small warn' }, c.why) : null),
            h('span', { class: 'small sz-nums' }, line(c)),
          ], () => set(cp, (d) => { d.combat = { id: c.id }; }), { class: `sz-option sz-combat${draft.combat?.id === c.id ? ' on' : ''}`, 'aria-pressed': String(draft.combat?.id === c.id), disabled: !c.ok })));
      }),
      t.grants?.length ? h('p', { class: 'muted small' }, `Everyone also starts with: ${t.grants.filter((g) => g.name).map((g) => `${g.name}${g.notes ? ` (${g.notes.replace(/\.$/, '')})` : ''}`).join('; ')}.`) : null,
    ];
  }

  function personalStep(cp) {
    const t = cp.builder?.tables || {};
    const isAnimal = draft.kind === 'animal';
    const ANIMAL_PH = {
      trauma: 'e.g. Realizing I was owned like property, or left at the shelter',
      looseEnd: 'e.g. Wonder if my human really loved me, or the squirrel that got away',
      regret: 'e.g. Robbed of a blue ribbon, or chewed up the wrong shoe',
    };
    return [
      h('p', null, 'Three things you carried down the stairs. Choose, roll on the TV, or write your own.'),
      isAnimal ? h('p', { class: 'muted small' }, 'The book’s tables are written for humans—pick one if it fits your animal, or choose “Write my own…” below.') : null,
      PERSONAL.map(({ key, label, hint }) => {
        const list = t.personal?.[key] || [];
        if (!list.length) return null;
        const rolled = !!draft.personal.rolled?.[key];
        const cur = draft.personal[key] || '';
        const customOn = !rolled && (ui.customPersonal?.[key] || (cur && !list.includes(cur)));
        return h('section', { class: 'card' },
          h('div', { class: 'row' }, h('h3', { class: 'display' }, label), h('span', { class: 'spacer' }), rolled ? h('span', { class: 'muted small' }, '🎲 rolled') : dieBtn(`Roll 1d${list.length}`, () => { if (ui.customPersonal) ui.customPersonal[key] = false; roll(`personal:${key}`); })),
          h('p', { class: 'muted small' }, hint),
          h('select', { 'aria-label': label, disabled: rolled, onchange: (e) => {
            if (e.target.value === '__custom__') {
              ui.customPersonal = { ...(ui.customPersonal || {}), [key]: true };
              set(cp, (d) => { if (list.includes(d.personal[key])) d.personal[key] = ''; });
            } else {
              if (ui.customPersonal) ui.customPersonal[key] = false;
              set(cp, (d) => { d.personal[key] = e.target.value; });
            }
          } },
            h('option', { value: '' }, 'Choose…'),
            list.map((x, i) => h('option', { value: x, selected: !customOn && cur === x }, `${i + 1}. ${x}`)),
            h('option', { value: '__custom__', selected: customOn }, '✏️ Write my own…')),
          customOn ? textIn(cp, cur, (x) => { draft.personal[key] = x; }, { maxlength: '160', placeholder: isAnimal ? ANIMAL_PH[key] : `Write your own ${label.toLowerCase()}…`, 'aria-label': `Custom ${label}` }) : null,
          h('label', { class: 'sz-check' }, h('input', { type: 'checkbox', checked: !!draft.personal.secret?.[key], onchange: (e) => set(cp, (d) => { d.personal.secret = { ...(d.personal.secret || {}), [key]: e.target.checked }; }) }), h('span', { class: 'small' }, 'Keep this to myself (the GM still knows)')));
      }),
    ];
  }

  function storyStep(cp) {
    const isAnimal = draft.kind === 'animal';
    return [
      h('p', null, 'Say these out loud at the table, then jot down your answers. They help the GM weave you in.'),
      field('Why were you outside when it happened?', textIn(cp, draft.story.outside, (x) => { draft.story.outside = x; }, { rows: '3', maxlength: '280', placeholder: isAnimal ? 'Chasing something? Let out at 2 AM? Carried outside by your human?' : 'Taking out the trash? Walking the dog? Something you shouldn’t have been doing?' })),
      field('How do you know the others?', textIn(cp, draft.story.party, (x) => { draft.story.party = x; }, { rows: '3', maxlength: '280', placeholder: isAnimal ? 'Who was your human? Which crawler gave you the Enhanced Pet Biscuit?' : 'Neighbors, coworkers, family, strangers on the same street…' })),
      h('p', { class: 'muted small' }, 'Both are optional.'),
    ];
  }

  function kitStep(cp) {
    const t = cp.builder?.tables || {};
    const isAnimal = draft.kind === 'animal';
    const slots = customKitSlotsFor(draft);
    const kits = kitsFor(draft, t);
    const choice = (draft.combat && combatChoices(draft, t).find((c) => c.id === draft.combat.id)) || null;
    return [
      h('p', null, isAnimal
        ? 'What you had on you when you went down the stairs (a collar, harness, favorite toy, or nothing fancy).'
        : 'What you had on you. Your weapon comes with your fighting choice; this is the rest.'),
      choice?.items?.length ? h('p', { class: 'muted small' }, `From ${choice.name}: ${choice.items.map((i) => `${i.qty > 1 ? `${i.qty}× ` : ''}${i.itemId.replace(/-/g, ' ')}`).join(', ')}.`) : null,
      kits.map((k) => btn([h('b', null, k.name), k.blurb ? h('div', { class: 'muted small' }, k.blurb) : null], () => set(cp, (d) => { d.kit = k.id; }), { class: `sz-option${draft.kit === k.id ? ' on' : ''}`, 'aria-pressed': String(draft.kit === k.id) })),
      btn([h('b', null, '✏️ Make your own'), h('div', { class: 'muted small' }, isAnimal ? 'Collar/harness (or nothing), one useful thing, and something weird. The GM can say no.' : 'Clothes, one useful thing, and something weird. The GM can say no.')], () => set(cp, (d) => { d.kit = 'custom'; }), { class: `sz-option${draft.kit === 'custom' ? ' on' : ''}`, 'aria-pressed': String(draft.kit === 'custom') }),
      draft.kit === 'custom' ? h('div', { class: 'card' }, slots.map((s) => field(s.label, textIn(cp, draft.custom[s.key], (x) => { draft.custom[s.key] = x; }, { maxlength: '60', placeholder: s.hint })))) : null,
    ];
  }

  /** The sheet as it stands: the review step, and the "so far" peek on every other step. */
  function sheetPeek(cp, full = false) {
    const t = cp.builder?.tables || {};
    const pv = previewSheet(draft, t, cp.builder?.rules);
    const kit = draft.kit === 'custom' ? customKitSlotsFor(draft).map((s) => draft.custom[s.key]).filter(Boolean).join(', ') : kitsFor(draft, t).find((k) => k.id === draft.kit)?.name;
    const body = [
      h('div', { class: 'row' }, h('b', null, pv.name || 'No name yet'), h('span', { class: 'muted small' }, [pv.kind === 'animal' ? pv.species || 'Animal' : 'Human', draft.pronouns, pv.crawlerNumber ? `#${pv.crawlerNumber}` : ''].filter(Boolean).join(' · '))),
      pv.stats ? h('div', { class: 'sz-statline' }, pv.stats.map((s) => h('span', null, h('small', null, s.key.toUpperCase()), h('b', null, String(s.score)), h('small', null, modText(s.mod))))) : null,
      pv.health ? h('p', { class: 'small' }, `❤️ ${pv.health.max} health · 🔷 ${pv.mana} mana · Evade ${modText(pv.evade)} · AI Favor ${pv.aiFavor} · ${pv.size}`) : null,
      pv.attacks.length ? h('p', { class: 'small' }, pv.attacks.map((a) => `${a.name}: d20${modText(a.toHit)}, ${a.damage}`).join(' · ')) : null,
      pv.skills.length ? h('p', { class: 'small' }, `Skills: ${pv.skills.map((s) => `${skillLabel(s, t)} ${s.rank}`).join(', ')}`) : null,
      full && kit ? h('p', { class: 'small' }, `Starting stuff: ${kit}`) : null,
      full ? PERSONAL.map(({ key, label }) => (draft.personal[key] ? h('p', { class: 'small' }, `${label}: ${draft.personal[key]}${draft.personal.secret?.[key] ? ' 🤫' : ''}`) : null)) : null,
    ];
    return full ? h('div', { class: 'card sz-sheet' }, body) : h('details', { class: 'card sz-sheet' }, h('summary', null, '📋 Your sheet so far'), body);
  }

  function reviewStep(cp) {
    const problems = draftProblems(draft, cp.builder?.tables, cp.builder?.rules);
    const open = STEPS.filter((s) => problems[s].length);
    return [
      sheetPeek(cp, true),
      open.length ? h('div', { class: 'card attn' }, h('b', null, 'Not quite done:'),
        h('ul', null, open.map((s) => h('li', null, btn(`${TITLES[s]}: ${problems[s].join('; ')}`, () => { ui.step = s; saveDraft(cp); rerender(); window.scrollTo(0, 0); }, { class: 'linkish' })))))
        : h('p', null, 'All set. When you’re happy, you’re in. You can still change things until the GM reveals the party.'),
      btn('✓ I’m ready', () => {
        env.unlock();
        const { applied, step, ...clean } = draft;
        send({ type: 'campaign/submit', draft: clean }).catch(() => {});
      }, { class: 'primary big-btn', disabled: !!open.length }),
    ];
  }

  function builderScreen(cp) {
    const steps = { identity: identityStep, backgrounds: backgroundsStep, stats: statsStep, combat: combatStep, personal: personalStep, story: storyStep, kit: kitStep, review: reviewStep };
    const i = ALL_STEPS.indexOf(ui.step);
    return [
      stepNav(cp),
      h('div', { class: 'sz-step-head' }, h('small', { class: 'muted' }, `Step ${i + 1} of ${ALL_STEPS.length}`), h('h2', { class: 'display' }, TITLES[ui.step])),
      steps[ui.step](cp),
      ui.step !== 'review' ? sheetPeek(cp) : null,
      stepFoot(cp),
    ];
  }

  // ---------------------------------------------------------------- ready
  function readyScreen(cp, v, c, sheet) {
    const p = meP(cp);
    return [
      h('div', { class: 'card sz-ready' },
        h('div', { class: 'row' }, portrait(v.assetBase, c.portrait, c.name, 'portrait'),
          h('div', null, h('small', { class: 'muted' }, 'You’re in as'), h('h2', { class: 'display' }, c.name), h('div', { class: 'muted small' }, [c.race, c.pronouns, c.crawlerNumber ? `#${c.crawlerNumber}` : ''].filter(Boolean).join(' · ')))),
        h('p', null, 'Waiting for the rest of the party. The GM reveals everyone on the TV when the table’s ready.')),
      partyBoard(cp, v),
      ui.sheet ? sheet(c) : btn('📋 Look at my sheet', () => { ui.sheet = true; rerender(); }, { class: 'ghost' }),
      btn(p?.mode === 'pregen' ? '↩ Pick someone else' : '✏️ Change something', () => {
        ui.sheet = false;
        if (p?.mode === 'pregen') send({ type: 'campaign/choose', mode: 'pregen' }).catch(() => {});
        else { ui.step = 'review'; send({ type: 'campaign/unready' }).catch(() => {}); }
      }, { class: 'ghost small' }),
    ];
  }

  // ---------------------------------------------------------------- the opening
  function continueBtn(cp, phase) {
    const seen = meP(cp)?.seen?.includes(phase);
    const waiting = (cp.notSeen || []).filter((d) => d !== me).map((d) => players(cp).find((p) => p.dev === d)?.name || 'someone');
    return seen
      ? h('p', { class: 'muted small sz-wait' }, waiting.length ? `Waiting for ${waiting.join(', ')}…` : 'Waiting for the GM…')
      : btn('Continue ➜', () => send({ type: 'campaign/seen', phase }).catch(() => {}), { class: 'primary big-btn' });
  }

  function openingScreen(cp, v, c) {
    if (cp.phase === 'reveal') {
      return [
        h('h2', { class: 'display' }, 'Meet the party'),
        h('p', { class: 'muted small' }, 'Look up at the TV.'),
        v.crawlers.filter((x) => !x.absent).map((x) => h('div', { class: `card sz-member-card${x.id === c.id ? ' me' : ''}` },
          h('div', { class: 'row' }, portrait(v.assetBase, x.portrait, x.name),
            h('div', null, h('b', null, x.name), x.id === c.id ? ' (you)' : '', h('div', { class: 'muted small' }, [x.race, x.pronouns, x.crawlerNumber ? `#${x.crawlerNumber}` : ''].filter(Boolean).join(' · ')))),
          x.blurb ? h('p', { class: 'small' }, x.blurb) : null)),
        continueBtn(cp, 'reveal'),
      ];
    }
    if (cp.phase === 'announce' && cp.announcement) {
      return [
        h('div', { class: 'sz-terminal' }, h('div', { class: 'hd' }, cp.announcement.terminal?.header || 'SYSTEM MESSAGE', cp.announcement.terminal?.stamp ? h('span', null, cp.announcement.terminal.stamp) : null),
          cp.announcement.lines.map((l) => h('p', null, l))),
        continueBtn(cp, 'announce'),
      ];
    }
    if (cp.phase === 'countdown') {
      return [
        h('div', { class: 'sz-countdown' }, h('small', null, 'The doors open in'), h('b', { class: 'count-secs', 'data-until': String(cp.countdown.until) }, String(Math.max(0, Math.ceil((cp.countdown.until - Date.now()) / 1000)))), h('small', null, 'seconds')),
        h('p', { class: 'muted small', style: { textAlign: 'center' } }, 'Anything to say to each other? Now’s the time.'),
      ];
    }
    if (cp.phase === 'stairs' && cp.stairs) {
      return [
        h('h2', { class: 'display' }, cp.stairs.title),
        h('div', { class: 'card sz-read' }, cp.stairs.lines.map((l) => h('p', null, l))),
        continueBtn(cp, 'stairs'),
      ];
    }
    if (cp.phase === 'door' && cp.door) {
      const d = cp.door;
      const myVote = d.result?.votes?.[c.id] ?? null;
      const voted = d.voted.includes(c.id);
      return [
        h('h2', { class: 'display sz-question' }, d.question),
        d.text ? h('p', null, d.text) : null,
        d.result ? null : h('p', { class: 'muted small' }, voted ? `You’ve voted. ${d.missing.length ? `Waiting on ${d.missing.length} more.` : ''} You can change it until everyone has.` : 'The party decides together. Vote:'),
        d.options.map((o) => btn([h('b', null, o.label), o.hint ? h('div', { class: 'muted small' }, o.hint) : null, d.result || voted ? h('span', { class: 'pill' }, `${d.counts[o.id] || 0}`) : null],
          () => send({ type: 'campaign/vote', option: o.id }).catch(() => {}), { class: `sz-option sz-vote${myVote === o.id ? ' on' : ''}`, disabled: !!d.result })),
        d.teaser ? h('div', { class: 'card sz-teaser' }, h('h3', { class: 'display' }, d.teaser.title || 'To be continued'), d.teaser.text ? h('p', null, d.teaser.text) : null) : null,
        d.result && d.hasPlay ? h('p', { class: 'muted small sz-wait' }, 'The door swings open… stepping onto Floor One.') : null,
      ];
    }
    return [h('p', { class: 'empty' }, 'Look up at the TV…')];
  }

  // ---------------------------------------------------------------- the screen
  /**
   * The whole screen while Session Zero runs, or null when it's over.
   * @param {object} v the public view (v.campaign from session.js publicCampaign)
   * @param {object|null} c this phone's crawler (view.crawlers), if it has one
   * @param {(c: object) => any} sheet the regular sheet page, for a finished crawler
   */
  function screen(v, c, sheet) {
    const cp = v.campaign;
    if (!cp || cp.phase === 'play') return null;
    const p = meP(cp);
    if (cp.phase !== 'gather') {
      if (!c) return [h('h2', { class: 'display' }, cp.title), h('p', null, 'The party has already set off. Ask the GM to let you in.')];
      return openingScreen(cp, v, c);
    }
    if (!p) return joinScreen(cp, v);
    loadDraft(v);
    if (p.ready && c) return readyScreen(cp, v, c, sheet);
    if (p.mode === 'pregen') return pregenScreen(cp, v);
    if (p.mode === 'build') { applyRolls(cp, p); return builderScreen(cp); }
    return chooseScreen(cp, v);
  }
  /** The top bar's line while Session Zero runs. */
  function topNote(v) {
    const cp = v?.campaign;
    if (!cp || cp.phase === 'play') return null;
    const p = meP(cp);
    if (cp.phase === 'gather') return !p ? 'Join the party' : p.ready ? 'Ready: waiting for the others' : p.mode === 'build' ? `Building: ${TITLES[ui.step]}` : p.mode === 'pregen' ? 'Pick your crawler' : 'Make a crawler';
    return cp.phases.find((x) => x.id === cp.phase)?.title || '';
  }
  return { screen, topNote };
}
