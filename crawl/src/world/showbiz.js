// What a player can do about being famous: campaign for a fan box and open it, go on a show. Also what
// happens whenever they've been worth watching. Pure: changes the world it's given; the dice come in from outside.
import { getRoom } from './map.js';
import { nextId, pushFeed, pushTicker } from './journal.js';
import { FAN_VOTE_MS, crowd, fameOf, fameRank, fanBoxDue, fanChoices, fanVote, hasFame, perform } from './fame.js';
import { SHOW_BY_ID, inviteDue } from './shows.js';

const no = (error) => ({ ok: false, error });

/** The crowd has just grown: start any vote it opens, and send any invitation it brings. */
export function afterFame(world, c, cha, now) {
  if (!hasFame(c)) return;
  const due = !c.fanBox && fanBoxDue(c);
  if (due) {
    const id = nextId(world, 'fan');
    c.fame.boxes += 1;
    c.fanBox = { id, tier: due.tier, name: due.name, options: fanChoices(c, due.tier, id), opensAt: now + FAN_VOTE_MS, pick: -1, cha, voters: Math.round(c.fame.followers * 0.4) };
    pushFeed(c, { id: nextId(world, 'f'), at: now, kind: 'fame', text: `📣 ${crowd(due.at)} followers! Your fans are voting on what goes in a ${due.name}. Tell them what you want on The Show tab.` });
    pushTicker(world, { id: nextId(world, 't'), at: now, kind: 'milestone', text: `📣 ${c.name} has ${crowd(due.at)} followers: ${fameRank(due.at).name}!` });
  }
  const show = !c.invite && !c.show && inviteDue(c, c.fame.followers);
  if (show) {
    c.invite = { id: show.id, at: now };
    pushFeed(c, { id: nextId(world, 'f'), at: now, kind: 'fame', text: `📬 There’s a letter waiting for you at every safe room: ${show.host} wants you on “${show.name}”.` });
  }
}

/** Play a moment to the audience and return the chips for its line in the feed. Nothing happens on a floor nobody watches. */
export function onAir(world, c, moment, cha, now) {
  if (!hasFame(c)) return [];
  const got = perform(c, moment, now);
  afterFame(world, c, cha, now);
  return [{ k: 'fame', text: `+${crowd(got.views)} views${got.followers ? `, +${crowd(got.followers)} followers` : ''}`, ...(moment.why?.length ? { why: moment.why.join(', ') } : {}) }];
}

/** A crawler leaves the studio before the end. */
export function walkOut(world, c, now) {
  if (!c.show) return;
  const show = SHOW_BY_ID.get(c.show.id);
  c.shows = [...(c.shows || []), { id: c.show.id, score: Number(c.show.score) || 0, at: now, left: true }];
  c.show = null;
  pushFeed(c, { id: nextId(world, 'f'), at: now, kind: 'fame', text: `🚪 You walked out in the middle of ${show?.name || 'the show'}. ${show?.host || 'The host'} filled the time by reading out your mail.` });
}

export function reduceShowbiz(world, me, act, { now, roll, chaMod, statMod, itemName, addItem }) {
  const type = act.type; const safe = !!getRoom(me.roomId)?.saferoom;
  if (!hasFame(me)) return no('Nobody’s watching yet. The cameras come on at Floor Two.');

  if (type === 'world/fan-pick') {
    const box = me.fanBox; const pick = Number(act.pick);
    if (!box) return no('There’s no vote going on.');
    if (box.pick >= 0) return no('You’ve already told them what you want.');
    if (!Number.isInteger(pick) || !box.options[pick]) return no('That isn’t one of the prizes.');
    if (now >= box.opensAt) return no('The vote is over.');
    Object.assign(box, { pick, cha: chaMod });
    pushFeed(me, { id: nextId(world, 'f'), at: now, kind: 'fame', text: `📣 You look into the camera and ask your fans for the ${itemName(box.options[pick])}.` });
    return { ok: true };
  }

  if (type === 'world/fan-open') {
    const box = me.fanBox;
    if (!box) return no('There’s no fan box waiting.');
    const vote = fanVote(box, now);
    if (!vote.done) return no('Your fans are still voting.');
    if (!safe) return no('Boxes can only be opened in a safe room.');
    const id = box.options[vote.winner];
    addItem(id);
    me.fanWon = { itemId: id, at: now };
    me.fanBox = null;
    pushFeed(me, { id: nextId(world, 'f'), at: now, kind: 'loot', text: `🎁 ${crowd(box.voters)} fans have spoken: your ${box.name} holds ${itemName(id)}, with ${vote.pct[vote.winner]}% of the vote.${box.pick >= 0 ? (box.pick === vote.winner ? ' Just what you asked for.' : ' It isn’t what you asked for. They think it’s funnier.') : ''}`, gains: [{ k: 'item', itemId: id, text: itemName(id) }] });
    afterFame(world, me, chaMod, now);
    return { ok: true };
  }

  if (type === 'world/show-start') {
    const show = SHOW_BY_ID.get(me.invite?.id);
    if (!show) return no('Nobody has asked you on just now.');
    if (!safe) return no('The invitation is waiting in your mail, at any safe room.');
    me.show = { id: show.id, q: 0, score: 0 };
    me.invite = null;
    pushFeed(me, { id: nextId(world, 'f'), at: now, kind: 'fame', text: `${show.icon} You’re live on “${show.name}”. ${show.intro}` });
    return { ok: true };
  }

  if (type === 'world/show-answer') {
    const show = SHOW_BY_ID.get(me.show?.id); const q = show?.questions[me.show.q]; const a = q?.answers[Number(act.pick)];
    if (!q) return no('You’re not on a show.');
    if (!a) return no('That isn’t one of your answers.');
    const mod = statMod(a.stat); const r = roll(mod);
    const big = r.natural === 'max'; const flop = r.natural === 'min';
    const won = big || (!flop && r.total >= a.dc);
    const said = `rolled ${r.total} vs ${a.dc} (${a.stat.toUpperCase()})`;
    let gains = [];
    if (won) gains = onAir(world, me, { hype: (big ? 2 : 1) * (2.5 + (a.dc - 10) * 0.45), label: `${show.name}: ${big ? 'a perfect answer' : 'a good answer'}`, style: 'talk' }, chaMod, now);
    else if (flop) {
      const f = me.fame = fameOf(me); const gone = Math.round(f.followers * 0.03);
      f.followers -= gone;
      if (gone) gains = [{ k: 'fame', text: `−${crowd(gone)} followers`, bad: true }];
    }
    me.show = { ...me.show, q: me.show.q + 1, score: me.show.score + (big ? 2 : won ? 1 : flop ? -1 : 0), last: { won, big, flop, text: won ? a.win : a.lose, said } };
    me.lastRollEvent = { id: nextId(world, 're'), at: now, kind: 'check', label: show.name, hitDie: { sides: 20, value: r.face }, hitMod: mod, hitTotal: r.total, targetEvade: a.dc, hit: won, crit: big, fumble: flop, degree: big ? 'crit' : won ? 'success' : flop ? 'major-fail' : 'fail', retaliation: [] };
    pushFeed(me, { id: nextId(world, 'f'), at: now, kind: 'fame', text: `${show.icon} ${a.text.replace(/\.$/, '')}: ${said}. ${won ? a.win : a.lose}`, ...(gains.length ? { gains } : {}) });
    if (me.show.q >= show.questions.length) {
      const { score, last } = me.show;
      me.shows = [...(me.shows || []), { id: show.id, score, at: now }];
      me.show = null; me.lastShow = { id: show.id, score, at: now, last };
      const end = score >= 3 ? [`${show.host} hugs you on the way out. The clip is everywhere.`, 2] : score >= 2 ? [`${show.host} says you must come back, and seems to mean it.`, 1] : score >= 1 ? [`Polite applause. ${show.host} gets your name nearly right.`, 0] : [`${show.host} goes to the break early. You find your own way out.`, 0];
      if (end[1]) me.favor = (Number(me.favor) || 0) + end[1];
      pushFeed(me, { id: nextId(world, 'f'), at: now, kind: 'fame', text: `${show.icon} That’s a wrap. ${end[0]}`, ...(end[1] ? { gains: [{ k: 'favor', text: `+${end[1]} AI Favor` }] } : {}) });
      if (score >= 2) pushTicker(world, { id: nextId(world, 't'), at: now, kind: 'milestone', text: `${show.icon} ${me.name} was a hit on “${show.name}”!` });
      afterFame(world, me, chaMod, now);
    }
    return { ok: true };
  }
  return null;
}
