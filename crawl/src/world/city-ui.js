// The people side of Crawl World: jobs, duels, who you choose to become, the points you spend, and leaving a
// floor together. It only draws and asks; the rules are in jobs.js, duel.js, becoming.js and descent.js.

import { h, btn, stressed } from '../ui.js';
import { FLOORS, LAST_FLOOR, floorOf, getRoom, hasSky, isCrawlerOnline, isStairwell, lastDay, skyAt, tollDue } from './map.js';
import { formatCooldown } from './cooldowns.js';
import { JOBS, activeJobs, jobState, jobsAt, progress, rewardWords } from './jobs.js';
import { STAKES, TURN_MS, duelOf, dueling, foeIn, whyNoDuel } from './duel.js';
import { REGISTRY_ROOM, becomingOf, hasBecome, nextStep, offersFor, pointsLeft } from './becoming.js';
import { musterFor } from './descent.js';
import { skillInText, skillNamed, skillReady } from './skill-use.js';
import { skillBonus } from './ranks.js';

const STATS = [['str', 'Strength'], ['int', 'Intelligence'], ['con', 'Constitution'], ['dex', 'Dexterity'], ['cha', 'Charisma']];
const signed = (n) => (n < 0 ? `−${-n}` : `+${n}`);
const listOf = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] || '');
const living = (world, id) => (world.rooms?.[id]?.mobs || []).filter((m) => !m.down);
/** What's marked on a place on the map: '❗' somebody has a job for you, '❓' they're waiting to hear it's done. */
export function jobMark(me, roomId) {
  const all = jobsAt(roomId).map((j) => jobState(me, j).state);
  return all.includes('ready') ? '❓' : all.includes('new') ? '❗' : '';
}

/** send(action), busy(type), item(id, key) → a link, name(id), walkTo(roomId), sheet() → my sheet, redraw(). */
export function createCity({ send, busy, item, name, walkTo, sheet, redraw }) {
  const pick = { race: '', cls: '', sure: false }; let asking = ''; let stake = 0;

  // ------------------------------------------------------------------ the prompt box
  /** What the words in the prompt box would use, said while they're being typed. */
  function skillHint(text, me, now) {
    const s = sheet(); const owned = (me.inventory || []).map((x) => name(x.itemId));
    const found = String(text || '').trim() ? skillInText(text, s.skills, { owned }) : null; if (!found) return null;
    const r = skillReady(me, found.skill, now); const mod = s.stats.find((x) => x.key === r.stat)?.mod || 0;
    return r.waitMs ? { rest: true, text: `😮‍💨 ${r.name} is resting for ${formatCooldown(r.waitMs)}. You can still try, without its bonus.` }
      : { text: `📈 Uses ${r.name}, Rank ${r.rank}: ${signed(r.bonus + mod)} on the roll${r.restMs ? `, then it rests ${formatCooldown(r.restMs)}` : ''}.` };
  }

  // ------------------------------------------------------------------ jobs
  /** What to do, with the thing to bring as a link to what it is. */
  function words(job, way) {
    const at = way.kind === 'bring' ? way.label.toLowerCase().indexOf(name(way.item).toLowerCase()) : -1; if (at < 0) return stressed(way.label);
    return [way.label.slice(0, at), item(way.item, `job-${job.id}-${way.id}`), way.label.slice(at + name(way.item).length)];
  }
  function wayRow(me, job, way, state) {
    const p = state === 'new' ? null : progress(me, job, way); const pays = h('small', { class: 'muted' }, rewardWords(way.reward));
    return h('li', { class: p?.met ? 'is-met' : '' }, h('span', { class: 'ico', 'aria-hidden': 'true' }, p?.met ? '✅' : way.icon),
      h('div', null, h('span', null, words(job, way), p && p.need > 1 ? h('b', null, ` ${p.have} of ${p.need}`) : null), pays));
  }
  function jobCard(me, job) {
    const { state, way } = jobState(me, job); const pending = busy('world/job');
    if (state === 'done') return h('p', { class: 'small muted wjob-done' }, stressed(`✅ ${job.title}: ${way?.done || 'done.'}`));
    const met = job.ways.filter((w) => progress(me, job, w).met);
    return h('div', { class: `wjob is-${state}` },
      h('b', { class: 'wjob-title' }, `${job.icon} ${job.title}`),
      h('p', { class: 'small' }, state === 'ready' ? `${job.who} looks up. You’ve done it, and it shows.` : stressed(job.ask)),
      h('ul', { class: 'wjob-ways', 'aria-label': 'Ways to do it' }, job.ways.map((w) => wayRow(me, job, w, state))),
      h('div', { class: 'row wrap', style: { gap: '8px' } },
        state === 'new' ? btn(pending ? 'Shaking on it…' : 'Take the job', () => send({ type: 'world/job', jobId: job.id, do: 'take' }), { class: 'primary small', disabled: pending }) : null,
        state === 'new' ? null : met.map((w) => (w.kind === 'bring'
          ? btn(`Hand over the ${name(w.item)}`, () => send({ type: 'world/job', jobId: job.id, do: 'bring', way: w.id }), { class: state === 'ready' ? 'small' : 'primary small', disabled: pending })
          : btn(met.length > 1 ? `Tell ${job.who}: ${w.label}` : `Tell ${job.who} it’s done`, () => send({ type: 'world/job', jobId: job.id, do: 'report', way: w.id }), { class: 'primary small', disabled: pending })))));
  }
  /** Talking somebody round, for a job you've taken, in the room where they are. */
  function talkCards(world, me, now) {
    return activeJobs(me).flatMap((job) => job.ways.filter((w) => w.kind === 'talk' && w.at === me.roomId && !progress(me, job, w).met).map((w) => {
      const s = sheet(); const skill = skillNamed(w.skill, s.skills); const mod = (s.stats.find((x) => x.key === w.stat)?.mod || 0) + (skill ? skillBonus(skill.rank) : 0) + becomingOf(me).talk;
      const chance = Math.max(5, Math.min(95, (21 - (w.dc - mod)) * 5)); const wait = (Number(me.jobs[job.id]?.nextTalkAt) || 0) - now; const alone = !!getRoom(w.at).mobs.length && !living(world, w.at).length;
      return h('div', { class: 'wjob is-talk' }, h('b', { class: 'wjob-title' }, stressed(`💬 ${w.label}`)),
        h('p', { class: 'small' }, `For ${job.who}: ${job.title}. ${w.skill} ${signed(mod)} against ${w.dc}, about ${chance}%.${living(world, w.at).length ? ' If it works, nobody has to fight. If it doesn’t, they get a swing at you.' : ''}`),
        wait > 0 ? h('span', { class: 'pill small', 'data-cd-until': String(now + wait), 'data-cd-prefix': 'Not listening. Try again in ' }, `Not listening. Try again in ${formatCooldown(wait)}`)
          : alone ? h('span', { class: 'muted small' }, 'There’s nobody here just now. They’ll be back.')
            : btn(busy('world/job') ? 'Talking…' : 'Talk to them', () => send({ type: 'world/job', jobId: job.id, do: 'talk', way: w.id }), { class: 'primary small', disabled: busy('world/job') || !!me.pendingRoll }));
    }));
  }
  /** Everything you've promised anybody, wherever you are. */
  function jobList(me) {
    const mine = activeJobs(me).filter((j) => j.room !== me.roomId); if (!mine.length) return null; const floor = floorOf(me.roomId);
    return h('section', { class: 'card wjobs', 'aria-label': 'Your jobs' }, h('h2', { class: 'world-section-title' }, '📋 Your jobs', h('span', { class: 'muted small' }, `${JOBS.filter((j) => jobState(me, j).state === 'done').length} done so far`)),
      h('ul', { class: 'wjobs-list' }, mine.map((job) => {
        const { state } = jobState(me, job); const away = floorOf(job.room) !== floor; const at = getRoom(job.room);
        return h('li', null, h('div', { class: 'wjobs-head' }, h('b', null, `${job.icon} ${job.title}`),
          away ? h('span', { class: 'muted small' }, `Left behind on ${FLOORS[at.floor].name}`) : btn(state === 'ready' ? `❓ Tell ${job.who}` : `Back to ${job.who}`, () => walkTo(job.room), { class: state === 'ready' ? 'primary small' : 'ghost small' })),
          h('ul', { class: 'wjob-ways' }, job.ways.map((w) => wayRow(me, job, w, state))),
          btn('Forget it', () => send({ type: 'world/job', jobId: job.id, do: 'drop' }), { class: 'wjobs-drop ghost small', 'aria-label': `Forget about ${job.title}` }));
      })));
  }

  // ------------------------------------------------------------------ other crawlers, and duels
  /** Everybody standing here, and a way to pick a fight with them. */
  function company(world, me, now) {
    const here = Object.values(world.crawlers || {}).filter((c) => c.id !== me.id && c.roomId === me.roomId); const d = duelOf(world, me.id);
    if (!here.length || d?.on) return null;
    return h('div', { class: 'wcompany' }, h('span', { class: 'small muted' }, 'Here with you:'), here.map((c) => {
      const why = whyNoDuel(world, me, c, now); const open = asking === c.id && !d;
      return h('div', { class: 'wcompany-row' }, h('span', { class: 'pill small' }, h('span', { class: `wdot${isCrawlerOnline(c, now) ? ' on' : ''}`, style: { marginRight: '5px' } }), `${c.name} · Level ${c.level || 1}`, me.partyId && c.partyId === me.partyId ? ' · 🤝' : ''),
        d ? null : why ? (isCrawlerOnline(c, now) ? h('span', { class: 'muted small' }, why) : null) : btn('🤺 Duel', () => { asking = open ? '' : c.id; redraw(); }, { class: 'ghost small', 'aria-expanded': String(open), 'aria-label': `Challenge ${c.name} to a duel` }),
        open && !why ? h('div', { class: 'wduel-ask' }, h('p', { class: 'small' }, `If ${c.name} says yes, you each fight with a full bar of borrowed Health. Nobody gets hurt for real. The winner takes the stake.`),
          h('div', { class: 'row wrap', role: 'group', 'aria-label': 'Stake', style: { gap: '6px' } }, STAKES.map((n) => btn(n ? `${n} Gold` : 'For fun', () => { stake = n; redraw(); }, { class: stake === n ? 'primary small' : 'ghost small', 'aria-pressed': String(stake === n), disabled: n > (Number(me.gold) || 0) || n > (Number(c.gold) || 0) }))),
          btn(busy('world/duel') ? 'Throwing down the glove…' : `Challenge ${c.name}`, () => { asking = ''; send({ type: 'world/duel', do: 'ask', targetId: c.id, stake: stake > Math.min(Number(me.gold) || 0, Number(c.gold) || 0) ? 0 : stake }); }, { class: 'primary small', disabled: busy('world/duel') })) : null);
    }));
  }
  /** A challenge that's waiting for an answer. Shown on every tab, because somebody is standing there waiting. */
  function challenge(world, me, back) {
    const d = duelOf(world, me.id); if (!d) return null;
    if (d.on) return back ? h('div', { class: 'world-invite-banner', role: 'status' }, h('span', null, h('b', null, '🤺 You’re in the middle of a duel.'), d.turn === me.id ? ' It’s your turn.' : ''), btn('Back to it', back, { class: 'primary small' })) : null; const them = world.crawlers[foeIn(d, me.id)]; if (!them) return null; const mine = d.a === me.id;
    return h('div', { class: 'world-invite-banner', role: 'status' },
      h('span', null, h('b', null, mine ? `🤺 Waiting for ${them.name}` : `🤺 ${them.name} challenges you to a duel`), d.stake ? `, for ${d.stake} Gold each.` : ', for the fun of it.', mine ? '' : ' Nobody gets hurt for real.'),
      h('div', { class: 'row', style: { gap: '6px' } },
        mine ? null : btn(busy('world/duel') ? '…' : 'Accept', () => send({ type: 'world/duel', do: 'accept' }), { class: 'primary small', disabled: busy('world/duel') }),
        btn(mine ? 'Take it back' : 'No thanks', () => send({ type: 'world/duel', do: 'decline' }), { class: 'ghost small', disabled: busy('world/duel') })));
  }
  /** A duel in progress, in the shape the fight card understands; null if there isn't one. */
  function duelStage(world, me, foeSheet) {
    const d = dueling(world, me.id); if (!d) return null; const id = foeIn(d, me.id); const them = world.crawlers[id]; if (!them) return null;
    const s = foeSheet(id); const my = d.turn === me.id;
    return { d, them, my, acts: my ? d.acts : 0, hp: d.hp[me.id], maxHp: d.max[me.id], mana: d.mana?.[me.id] || 0, guard: !!d.guard?.[me.id], callAt: d.lastAt + TURN_MS, stake: d.stake,
      mob: { id, name: them.name, hp: d.hp[id], maxHp: d.max[id], evade: 10 + (Number(s.evade) || 0) + (d.guard?.[id] ? 4 : 0), dr: Number(s.armor) || 0, down: false, crawler: them, onGuard: !!d.guard?.[id] } };
  }
  /** What a rival just did to you, as something the dice tray and the arena can show. */
  function blowFrom(world, me) {
    const hits = Object.values(world.crawlers || {}).filter((c) => c.id !== me.id && c.lastRollEvent?.duel && c.lastRollEvent.mobId === me.id); if (!hits.length) return null;
    const c = hits.sort((a, b) => b.lastRollEvent.at - a.lastRollEvent.at)[0]; const ev = c.lastRollEvent;
    return { id: `d-${ev.id}`, at: ev.at, kind: 'retaliation', duel: true, label: `${c.name} attacks`, retaliation: [{ mobId: c.id, mobName: c.name, attackName: ev.weaponName, itemId: ev.itemId, damageType: ev.damageType, mana: ev.mana, hit: ev.hit, hitVal: ev.hitTotal, targetEvade: ev.targetEvade, dealt: ev.dealt, dr: ev.mobDr }] };
  }

  // ------------------------------------------------------------------ becoming somebody
  const canBecome = (me) => !hasBecome(me) && me.roomId === REGISTRY_ROOM;
  function choice(x, on, choose) {
    return h('button', { type: 'button', class: `wbecome-pick${on ? ' on' : ''}`, 'aria-pressed': String(on), onclick: choose },
      h('span', { class: 'wbecome-name' }, h('span', { class: 'ico', 'aria-hidden': 'true' }, x.icon), h('b', null, x.name), x.earned ? h('span', { class: 'pill small' }, 'You earned this') : null),
      h('em', null, x.tag.replace(/\*/g, '')), h('ul', null, x.perks.map((p) => h('li', null, p))), h('small', null, x.why));
  }
  /** Registrar Quill's form: a race, a class, and a line to sign on. */
  function becoming(me) {
    if (!canBecome(me)) return null; const o = offersFor(me); const race = o.races.find((r) => r.id === pick.race); const cls = o.classes.find((r) => r.id === pick.cls); const pending = busy('world/become');
    const set = (k, id) => { pick[k] = pick[k] === id ? '' : id; pick.sure = false; redraw(); };
    return h('section', { class: 'card wbecome', 'aria-label': 'Choose your race and class' },
      h('h2', { class: 'world-section-title' }, '📝 Form 1-A: Who Are You Now?', h('span', { class: 'pill small' }, `${pointsLeft(me)} stat points waiting`)),
      h('p', { class: 'small' }, 'Registrar Quill has read your file. All of it. These are the ones that fit, going by what you’ve actually done. You choose once, and it’s for good. Then you can spend every point you’ve saved.'),
      h('h3', null, '1. Race'), h('div', { class: 'wbecome-grid', role: 'group', 'aria-label': 'Race' }, o.races.map((r) => choice(r, pick.race === r.id, () => set('race', r.id)))),
      h('h3', null, '2. Class'), h('div', { class: 'wbecome-grid', role: 'group', 'aria-label': 'Class' }, o.classes.map((r) => choice(r, pick.cls === r.id, () => set('cls', r.id)))),
      h('div', { class: 'wbecome-sign' }, race && cls
        ? [h('p', null, h('b', null, `${me.name}: ${race.id === 'as-you-are' ? me.race || 'Human' : race.name}, ${cls.name}.`), ' ', stressed(race.id === 'as-you-are' ? cls.text : `${race.text} ${cls.text}`)),
          pick.sure ? h('div', { class: 'row wrap', style: { gap: '8px' } }, btn(pending ? 'Stamping…' : 'Yes. That’s me', () => { send({ type: 'world/become', raceId: race.id, classId: cls.id }); }, { class: 'primary', disabled: pending }), btn('Let me think', () => { pick.sure = false; redraw(); }, { class: 'ghost' }))
            : btn('Sign the form', () => { pick.sure = true; redraw(); }, { class: 'primary' })]
        : h('p', { class: 'muted small' }, race ? 'Now pick a class.' : cls ? 'Now pick a race.' : 'Pick one of each, and the form will do the rest.')));
  }
  /** Who you chose to be, and the points still in your pocket. */
  function growth(me) {
    if (!hasBecome(me)) return null; const left = pointsLeft(me); const s = sheet(); const safe = !!getRoom(me.roomId)?.saferoom; const pending = busy('world/spend-point');
    return h('section', { class: 'card wgrow', 'aria-label': 'Your stats' }, h('h2', { class: 'world-section-title' }, `💪 ${me.race}, ${me.class}`, h('span', { class: `pill small${left ? ' ok' : ''}` }, left ? `${left} points to spend` : 'All points spent')),
      left && !safe ? h('p', { class: 'small' }, 'You can spend points in any safe room.') : null,
      h('ul', { class: 'wgrow-list' }, STATS.map(([k, label]) => {
        const st = s.stats.find((x) => x.key === k); const next = nextStep(st.enhanced ?? 4, k);
        return h('li', null, h('div', null, h('b', null, `${label} ${st.enhanced} `), h('span', { class: 'pill small' }, `${signed(st.mod)} to rolls`), h('p', { class: 'muted small' }, `${next.gives[0].toUpperCase()}${next.gives.slice(1)}. ${next.away} more to the next step up.`)),
          left ? h('div', { class: 'row', style: { gap: '6px' } }, [1, 5].filter((n) => n <= left).map((n) => btn(`+${n}`, () => send({ type: 'world/spend-point', stat: k, n }), { class: 'small', disabled: !safe || pending, 'aria-label': `Put ${n} ${n === 1 ? 'point' : 'points'} into ${label}` }))) : null);
      })));
  }

  // ------------------------------------------------------------------ the floor itself
  /** Everyone is at the stairs, and the clock is running. Shown on every tab. */
  function leaving(world, now) {
    const at = Number(world.muster?.at) || 0; if (!at) return null; const f = Number(world.muster.floor); const next = FLOORS[f + 1]; const soon = at <= now;
    return h('div', { class: 'world-invite-banner wmuster', role: 'status' }, h('span', null, h('b', null, `🚨 Everyone is at the stairs. ${FLOORS[f].name} closes `), soon ? h('b', null, 'any moment now') : h('b', { 'data-cd-until': String(at), 'data-cd-prefix': 'in ' }, `in ${formatCooldown(at - now)}`), `, and ${next.name} begins for all of you. Step away from the stairs to stop it.`));
  }
  /** At the stairs: who's here and who everybody is waiting for. */
  function waiting(world, me) {
    const m = musterFor(world); if (!m || m.floor !== floorOf(me.roomId) || m.total < 2 || world.muster || !(m.ready.length || isStairwell(me.roomId))) return null;
    return h('div', { class: 'wshow-card is-stairs' }, h('b', null, `🚪 ${m.ready.length} of ${m.total} crawlers are ready to go`),
      h('p', { class: 'small' }, `When all of you are at a stairwell, any stairwell, ${FLOORS[m.floor].name} closes early and ${FLOORS[m.floor + 1].name} starts for everyone. Still out there: ${listOf(m.missing.map((c) => c.name))}.`));
  }
  /** Small signs over the room: day or night, the last day, and doors that want bosses first. */
  function signs(world, me, now) {
    const floor = floorOf(me.roomId); const out = [];
    if (hasSky(floor)) { const sky = skyAt(now); out.push(h('span', { class: 'pill small wsky', title: sky.night ? 'Worse things are out in the streets. Some shops are cheaper.' : 'The streets are as safe as they get.' }, sky.night ? '🌙 Night, ' : '☀️ Day, ', h('span', { 'data-cd-until': String(sky.changesAt), 'data-cd-prefix': sky.night ? 'light in ' : 'dark in ' }, `${sky.night ? 'light in ' : 'dark in '}${formatCooldown(sky.changesAt - now)}`))); }
    if (lastDay(world, floor, now)) out.push(h('span', { class: 'pill small wlast', title: 'More monsters in the streets, and they’re carrying twice the gold.' }, '⏰ Last day'));
    return out.length ? h('span', { class: 'wsigns' }, out) : null;
  }
  function doors(me) {
    return (getRoom(me.roomId)?.exits || []).map((id) => [getRoom(id), tollDue(me, id)]).filter(([r, n]) => r && n)
      .map(([r, n]) => h('p', { class: 'small world-shut' }, `🚧 ${r.title} is shut. Beat ${n} more ${n === 1 ? 'boss' : 'bosses'} on this floor, in any neighborhood, and it’ll open.`));
  }

  return {
    skillHint, jobList, company, challenge, duelStage, blowFrom, becoming, growth, leaving, waiting, signs, doors, canBecome,
    /** For the room card: jobs going here, and people to talk round. */
    here: (world, me, now) => [...talkCards(world, me, now), ...jobsAt(me.roomId).filter((j) => jobState(me, j).state !== 'new' || !living(world, me.roomId).length).map((j) => jobCard(me, j))],
    signature: (world, me, now) => [JSON.stringify(me.jobs || ''), JSON.stringify(duelOf(world, me.id) || ''), world.muster?.at || '', me.raceId || '', JSON.stringify(me.spent || ''), skyAt(now).night ? 1 : 0, lastDay(world, floorOf(me.roomId), now) ? 1 : 0, Object.values(world.crawlers || {}).filter((c) => c.roomId === me.roomId).map((c) => `${c.id}${isCrawlerOnline(c, now) ? 1 : 0}`).join(), floorOf(me.roomId) < LAST_FLOOR ? musterFor(world)?.ready.length ?? '' : ''].join('~'),
  };
}
