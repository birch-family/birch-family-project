// The Show in Crawl World: the tab about being watched, and the cards that go with it (the way down, the
// reel you arrive to, letters, interviews, fan boxes, Duty Free). It only draws and asks; the rules are in
// fame.js, showbiz.js, descent.js and shop.js.

import { h, btn, stressed } from '../ui.js';
import { FLOORS, LAST_FLOOR, floorClosesAt, floorOf, formatCollapseCountdown, getRoom, isStairwell } from './map.js';
import { formatCooldown } from './cooldowns.js';
import { FAN_MILESTONES, STYLES, crowd, fameOf, fameRank, fanVote, hasFame, watchingNow } from './fame.js';
import { ACHIEVEMENTS, ACHIEVEMENT_BY_ID } from './achievements.js';
import { SHOW_BY_ID, SHOWS } from './shows.js';
import { highlightReel } from './descent.js';
import { isShop, shopStock } from './shop.js';
import { becomingOf, hasBecome } from './becoming.js';
import { GROWTH_STATS, POINTS_PER_LEVEL, savedPoints } from './levels.js';

const STAT = { str: 'Strength', int: 'Intelligence', con: 'Constitution', dex: 'Dexterity', cha: 'Charisma' };
const signed = (n) => (n < 0 ? `−${-n}` : `+${n}`);
const tile = (label, value, more = '') => h('div', { class: 'wshow-tile' }, h('small', null, label), h('b', null, value), more ? h('span', { class: 'muted small' }, more) : null);
const styleName = (k) => STYLES[k]?.[1] || k;
const styleIcon = (k) => STYLES[k]?.[0] || '🎬';

/** What's different about a floor, for somebody about to step onto it. */
const ARRIVE = {
  2: 'The cameras come on. From there, people are watching.',
  3: 'It’s a whole city, under a sky. You choose a race and a class there, and spend every stat point you’ve saved.',
};

/** send(action), busy(type), item(id) → an item's link, name(id), stat(key) → its modifier, redraw(). */
export function createShow({ send, busy, item, name, stat, redraw }) {
  let sure = false; let sureAt = ''; // whether the stairs have been asked about, and which

  // ------------------------------------------------------------------ the way down
  function wayDown(world, me, now) {
    const floor = FLOORS[floorOf(me.roomId)]; const closes = formatCollapseCountdown(floorClosesAt(world, floor.n), now);
    if (floor.n >= LAST_FLOOR) return h('div', { class: 'wshow-card is-stairs' }, h('b', null, '⬇️ This is a way down, and it’s shut'), h('p', { class: 'small' }, `It opens when ${floor.name} closes${closes.collapsed ? '' : `, in ${closes.text}`}. Until then it’s a safe place to rest. The floor below is still being built.`));
    const mates = Object.values(world.crawlers || {}).filter((c) => c.id !== me.id && me.partyId && c.partyId === me.partyId && floorOf(c.roomId) === floor.n).map((c) => c.name);
    const next = FLOORS[floor.n + 1];
    return h('div', { class: 'wshow-card is-stairs' },
      h('b', null, `⬇️ The stairs to ${next.name}`),
      h('ul', { class: 'small' },
        h('li', null, 'You arrive with full health and Mana, and keep everything you carry.'),
        h('li', null, ARRIVE[next.n]),
        h('li', null, `You can’t come back up.${mates.length ? ` ${mates.join(' and ')} ${mates.length === 1 ? 'is' : 'are'} still on this floor, but you’ll stay in the same party.` : ''}`),
        closes.collapsed ? null : h('li', null, `${floor.name} closes in ${closes.text}. Anyone who isn’t at the stairs by then falls, and loses half their gold and health.`)),
      h('div', { class: 'row wrap', style: { gap: '8px' } }, 
        [btn(busy('world/descend') ? 'Going down…' : 'Yes, go down', () => { sure = false; send({ type: 'world/descend' }); }, { class: 'primary', disabled: busy('world/descend') }), btn('Not yet', () => { sure = false; redraw(); }, { class: 'ghost' })]));
  }

  /** The card you land to. It goes away once the crawler has moved on, or an hour later. */
  function arrival(me, now) {
    const a = me.arrival;
    if (!a || me.roomId !== FLOORS[a.floor]?.start || now - a.at > 3_600_000) return null;
    return h('div', { class: 'wshow-card is-reel' },
      h('b', null, a.fell ? '🕳️ You fell' : '🎞️ Your Floor One highlight reel is playing'),
      a.fell ? h('p', { class: 'small' }, `The floor went before you did. It cost you half your health${a.lost ? ` and ${a.lost} Gold` : ''}, and nobody made a reel. You start with no followers. Give them a reason.`)
        : [h('ul', { class: 'wreel' }, (a.clips || []).map((c) => h('li', null, `${c.icon} ${c.text}`))), h('p', { class: 'small' }, h('b', null, `${crowd(a.views)} views, ${crowd(a.followers)} new followers.`), ' They like what they haven’t seen before: new weapons, wild ideas, close calls and bosses. Winning the same way again and again sends them to sleep.')]);
  }

  // ------------------------------------------------------------------ letters, interviews, fan boxes
  function interview(me) {
    const safe = !!getRoom(me.roomId)?.saferoom;
    const live = SHOW_BY_ID.get(me.show?.id); const letter = SHOW_BY_ID.get(me.invite?.id);
    if (live) {
      const q = live.questions[me.show.q]; const last = me.show.last;
      return h('div', { class: 'wshow-card is-live', 'aria-live': 'polite' },
        h('div', { class: 'wshow-live' }, h('span', { class: 'wshow-onair' }, '● LIVE'), h('b', null, `${live.icon} ${live.name}`), h('span', { class: 'muted small' }, `Question ${me.show.q + 1} of ${live.questions.length}`)),
        h('p', { class: `small${last ? (last.won ? ' good' : ' bad') : ''}` }, last ? `${last.text} (${last.said})` : live.intro),
        h('p', { class: 'wshow-q' }, `${live.host}: ${q.q}`),
        h('div', { class: 'wshow-answers' }, q.answers.map((a, i) => btn(h('span', null, h('b', null, a.text), h('small', null, `${STAT[a.stat]} ${signed(stat(a.stat))}, needs ${a.dc}${a.dc >= 16 ? ' · bold' : ''}`)), () => send({ type: 'world/show-answer', pick: i }), { disabled: busy('world/show-answer') }))),
        h('p', { class: 'muted small' }, 'Harder answers win over more people. Walk away and you’re off the show.'));
    }
    if (letter) return h('div', { class: 'wshow-card' }, h('b', null, `📬 A letter from ${letter.host}, of “${letter.name}”`), h('p', { class: 'small' }, `“${letter.invite}”`),
      safe ? btn(busy('world/show-start') ? 'Straightening your collar…' : 'Go on the show', () => send({ type: 'world/show-start' }), { class: 'primary small', disabled: busy('world/show-start') }) : h('p', { class: 'muted small' }, 'You can go on from any safe room. There’s no hurry.'));
    return null;
  }

  function fanBox(me, now) {
    const box = me.fanBox; if (!box) return null;
    const vote = fanVote(box, now); const safe = !!getRoom(me.roomId)?.saferoom; const chosen = box.pick >= 0;
    return h('div', { class: 'wshow-card' },
      h('b', null, `🎁 ${box.name}`),
      h('p', { class: 'small' }, vote.done ? `The votes are in: ${crowd(vote.votes)} of them.` : ['Your fans are voting on what goes inside. ', chosen ? 'You’ve told them what you want.' : 'Pick one to campaign for it. It helps, but they don’t always listen.']),
      h('ul', { class: 'wvote' }, box.options.map((id, i) => h('li', { class: `${vote.done && vote.winner === i ? 'is-won' : ''}${box.pick === i ? ' is-mine' : ''}` },
        h('span', { class: 'wvote-name' }, item(id, `fan${i}`), box.pick === i ? h('small', null, ' your pick') : null),
        h('span', { class: 'wvote-bar', role: 'img', 'aria-label': `${vote.pct[i]}% of the vote` }, h('i', { style: { width: `${vote.pct[i]}%` } })),
        h('span', { class: 'wvote-pct' }, `${vote.pct[i]}%`),
        !vote.done && !chosen ? btn('Ask for it', () => send({ type: 'world/fan-pick', pick: i }), { class: 'ghost small', 'aria-label': `Ask your fans for the ${name(id)}` }) : null))),
      vote.done ? (safe ? btn(busy('world/fan-open') ? 'Opening…' : 'Open it', () => send({ type: 'world/fan-open' }), { class: 'primary small', disabled: busy('world/fan-open') }) : h('p', { class: 'muted small' }, 'It’s waiting for you. Boxes only open in a safe room.'))
        : h('p', { class: 'muted small' }, 'Voting ends in ', h('b', { 'data-cd-until': String(box.opensAt), 'data-cd-prefix': '' }, formatCooldown(box.opensAt - now))));
  }

  function shop(world, me, now) {
    if (!isShop(me.roomId) || (world.rooms?.[me.roomId]?.mobs || []).some((m) => !m.down)) return null;
    const { items, changesAt, dark, nightly } = shopStock(world, now, me.roomId, becomingOf(me).cut); const gold = Number(me.gold) || 0;
    return h('div', { class: 'wshow-card' }, h('b', null, '🛍️ On the shelves'), h('ul', { class: 'wshop' }, items.map((x, i) => h('li', null, item(x.itemId, `shop${i}`), btn(`${x.price} Gold`, () => send({ type: 'world/buy', itemId: x.itemId }), { class: gold >= x.price ? 'primary small' : 'ghost small', disabled: gold < x.price || busy('world/buy'), 'aria-label': `Buy the ${name(x.itemId)} for ${x.price} Gold` })))),
      h('p', { class: 'muted small' }, `You have ${gold} Gold. New stock in ${formatCooldown(changesAt - now)}.${dark ? ' 🌙 Night prices: a quarter off.' : nightly ? ' Everything’s a quarter off after dark.' : ''}`));
  }

  // ------------------------------------------------------------------ the tab
  function points(me) {
    const n = savedPoints(me); const level = Number(me.level) || 1;
    return h('section', { class: 'card' }, h('h2', { class: 'world-section-title' }, '🔒 What your levels are worth', h('span', { class: 'pill small' }, `${n} points saved`)),
      h('p', { class: 'small' }, `Every level gives you ${POINTS_PER_LEVEL} stat points. As in the books, they stay locked until the Third Floor, when you choose a race and class and spend them all. You’re Level ${level}, so you have ${n} waiting.${floorOf(me.roomId) >= 3 ? ' That’s here: see Registrar Quill, in the Hall of Identities.' : ''}`),
      h('p', { class: 'small' }, me.growth ? `🍪 You’ve eaten a Glow-Up Biscuit, so each new level adds +1 to ${GROWTH_STATS.map((k) => STAT[k]).join(', ')} right away instead. So far: +${Number(me.growth.levels) || 0}.` : 'Until then you get stronger from gear, from using your skills, and from what you find. There’s a rumor of a biscuit on Floor Two that makes levels count straight away.'));
  }

  function trophies(me) {
    const have = [...(me.achievements || [])].reverse().map((a) => ({ ...a, ...ACHIEVEMENT_BY_ID.get(a.id) })).filter((a) => a.name);
    return h('section', { class: 'card' }, h('h2', { class: 'world-section-title' }, '🏆 Achievements', h('span', { class: 'muted small' }, `${have.length} of ${ACHIEVEMENTS.length}`)),
      have.length ? h('ul', { class: 'wtrophies' }, have.map((a) => h('li', null, h('span', { class: 'ico' }, a.icon), h('div', null, h('b', null, a.name), h('p', { class: 'small' }, stressed(a.text)))))) : h('p', { class: 'muted small' }, 'None yet. The System hands them out for things you didn’t know it was counting.'));
  }

  function offAir(me) {
    const reel = highlightReel(me);
    return h('section', { class: 'card' }, h('h2', { class: 'world-section-title' }, '📺 The cameras are off'),
      h('p', { class: 'small' }, 'Nobody can watch Floor One. The viewers come in on Floor Two, and the first thing they see is a reel of your best bits from up here.'),
      h('h3', null, '🎞️ Your reel so far'), h('ul', { class: 'wreel' }, reel.clips.map((c) => h('li', null, `${c.icon} ${c.text}`))),
      h('p', { class: 'small' }, 'If you went down now it would get ', h('b', null, `${crowd(reel.views)} views and ${crowd(reel.followers)} followers`), '. Bosses, new places and achievements make it better.'));
  }

  function onAirCard(me, now) {
    const f = fameOf(me); const rank = fameRank(f.followers); const kinds = Object.entries(f.kinds).sort((a, b) => b[1] - a[1]);
    const same = f.acts.length >= 3 && f.acts.slice(-3).every((a) => a === f.acts.at(-1)); const untried = Object.keys(STYLES).filter((k) => !f.kinds[k]);
    return h('section', { class: 'card' }, h('h2', { class: 'world-section-title' }, '📺 You’re on the air', h('span', { class: 'pill small' }, `★ ${rank.name}`)),
      h('div', { class: 'wshow-tiles' }, tile('Watching now', crowd(watchingNow(f, now))), tile('Followers', crowd(f.followers), 'come back every time'), tile('Favorites', crowd(f.favorites), 'you’re their number one'), tile('Views', crowd(f.views), 'all time')),
      rank.next ? h('div', { class: 'wshow-next' }, h('div', { class: 'world-xp-track', role: 'progressbar', 'aria-label': `Followers toward ${rank.next.name}`, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(rank.next.pct) }, h('div', { class: 'world-xp-fill', style: { width: `${rank.next.pct}%` } })), h('span', { class: 'small' }, `${crowd(rank.next.at)} followers makes you “${rank.next.name}” and wins a ${FAN_MILESTONES.find((m) => m.at === rank.next.at)?.name || 'box'}`)) : null,
      h('h3', null, '🎭 Your act'),
      f.acts.length ? h('p', { class: 'wacts', role: 'img', 'aria-label': `Your last wins: ${f.acts.map(styleName).join(', ')}` }, f.acts.map((a) => h('span', { title: styleName(a) }, styleIcon(a)))) : null,
      h('p', { class: 'small' }, !f.acts.length ? 'They’re waiting to see what you do. Every new way of winning gets a big reaction the first time.'
        : same ? h('b', { class: 'bad' }, `That’s ${styleName(f.acts.at(-1)).toLowerCase()} every time lately, and they’re getting bored. `) : new Set(f.acts).size > 1 ? 'A good mix. They don’t know what’s coming next. ' : 'A good start. Now show them something different. ',
        untried.length && f.acts.length ? `They’ve never seen you win with: ${untried.slice(0, 4).map((k) => styleName(k).toLowerCase()).join(', ')}.` : ''),
      kinds.length ? h('div', { class: 'wf-chips' }, kinds.map(([k, n]) => h('span', { class: 'wf-chip' }, `${styleIcon(k)} ${styleName(k)} ×${n}`))) : null,
      f.log.length ? [h('h3', null, '🎬 Latest moments'), h('ul', { class: 'wmoments' }, [...f.log].reverse().slice(0, 6).map((m) => h('li', null, h('span', null, m.label, m.why ? h('small', { class: 'muted' }, ` ${m.why}`) : null), h('b', null, `+${crowd(m.views)}`))))] : null);
  }

  function offers(me, now) {
    const f = fameOf(me); const nextShow = SHOWS.find((s) => !(me.shows || []).some((x) => x.id === s.id) && s.id !== me.invite?.id && s.id !== me.show?.id); const nextBox = FAN_MILESTONES[f.boxes];
    const cards = [interview(me), fanBox(me, now)].filter(Boolean);
    return h('section', { class: 'card' }, h('h2', { class: 'world-section-title' }, '🎁 What it gets you'), cards.length ? h('div', { class: 'wshow-cards' }, cards) : null,
      me.fanWon ? h('p', { class: 'small' }, '🎁 Your last Fan Box held ', item(me.fanWon.itemId, 'fanwon'), '.') : null,
      h('ul', { class: 'small wshow-soon' }, nextBox ? h('li', null, `${crowd(nextBox.at)} followers: a ${nextBox.name}, filled by your fans`) : null, nextShow ? h('li', null, `${crowd(nextShow.at)} followers: an invitation from ${nextShow.host} to “${nextShow.name}”`) : null, h('li', null, 'Sponsors start much later, on Floor Four. They’ll have been watching.')),
      h('p', { class: 'muted small' }, 'Being famous gets you prizes and invitations. It never makes you hit harder.'));
  }

  return {
    /** For the room on the map tab: whatever of this belongs where the crawler is standing. */
    here(world, me, now) {
      const safe = !!getRoom(me.roomId)?.saferoom; const chips = []; const letter = SHOW_BY_ID.get(me.invite?.id); const box = me.fanBox;
      if (sureAt !== me.roomId) { sure = false; sureAt = me.roomId; }
      const stairs = isStairwell(me.roomId); const down = stairs && floorOf(me.roomId) < LAST_FLOOR;
      if (stairs) chips.push({ stairs: true, open: sure, label: down ? `⬇️ The stairs to ${FLOORS[floorOf(me.roomId) + 1].name}` : '⬇️ The way down is shut', small: down ? 'Go down' : 'Why?', go: () => { sure = !sure; redraw(); } });
      if (safe && letter && !me.show) chips.push({ tab: true, label: `📬 A letter from ${letter.host}`, small: 'Read it' });
      if (safe && box) { const done = fanVote(box, now).done; if (done || box.pick < 0) chips.push({ tab: true, label: `🎁 ${box.name}`, small: done ? 'The votes are in. Open it' : 'Your fans are voting. Have a say' }); }
      return { chips, cards: [arrival(me, now), me.show ? interview(me) : null, shop(world, me, now), stairs && sure ? wayDown(world, me, now) : null].filter(Boolean) };
    },
    tab: (me, now) => h('div', { class: 'world-grid-equal' }, h('div', { class: 'wshow-col' }, hasFame(me) ? onAirCard(me, now) : offAir(me), hasFame(me) ? offers(me, now) : null), h('div', { class: 'wshow-col' }, hasBecome(me) ? null : points(me), trophies(me))),
    /** Something on the tab wants the player: a letter, a vote to sway, a box to open. */
    calls: (me, now) => (me.invite ? 1 : 0) + (me.fanBox && (me.fanBox.pick < 0 || fanVote(me.fanBox, now).done) ? 1 : 0),
    signature: (me) => [me.fame?.views, me.fame?.followers, me.fanBox?.id, me.fanBox?.pick, me.invite?.id, me.show?.id, me.show?.q, (me.achievements || []).length, me.arrival?.at, me.growth?.levels ?? '', (me.descents || []).length].join('~'),
  };
}
