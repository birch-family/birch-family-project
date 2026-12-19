// "What's happening now", in one line, from the public view: the TV and table show it for the
// room, and each phone shows its own version ("Your move", "Tap Ready", "Waiting on Rosa").
// Pure (no DOM), so it's tested and every screen says the same thing.
//
// roomStatus(view)       → { icon, text, hot }       for the TV and the table
// myStatus(view, crawler) → { icon, text, hot, tab } for a phone (hot: it's on you; tab: where to look)

import { distance } from './board.js';

export const names = (list) => (list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);

/** The kicker over a card, by its tone (autopilot sets it; the GM's own cards have none). */
export const TONE = {
  narrator: { icon: '📖', label: 'The story' },
  npc: { icon: '💬', label: 'Someone’s talking' },
  system: { icon: '📣', label: 'The System' },
  reward: { icon: '🏆', label: 'Reward' },
  recap: { icon: '⚔️', label: 'How it went' },
  boss: { icon: '👑', label: 'Boss' },
};
export const toneOf = (p) => TONE[p?.tone] || TONE.system;

function nameOf(view, cid) {
  return view.crawlers.find((c) => c.id === cid)?.name ?? 'someone';
}

/** Crawlers who still have actions this round (on the field and able). */
/** Free to look around: where the way on is. */
export function exploreText(ex) {
  const e = ex.exits;
  return e.length === 1
    ? `Explore. When you’re ready, walk through ${e[0].label}${e[0].title ? ` (on to ${e[0].title})` : ''}`
    : `Explore. When you’re ready, walk through ${names(e.map((x) => x.label))}`;
}

/** Free roam, in a line: where to meet, and who's ready to move on. */
export function roamText(roam) {
  const ready = roam.leave?.length ? ` · ${names(roam.leave.map((x) => x.name))} ${roam.leave.length === 1 ? 'is' : 'are'} ready to move on` : '';
  return `${roam.label ? `Free roam: look around, then meet at ${roam.label}` : 'Free roam: look around, then tap Let’s move on'}${ready}`;
}

/** The points of interest a phone can see: all of them, but a hidden one only once its token is near. */
export function visiblePois(view, c, sight = 3) {
  const b = view?.board;
  if (!b?.pois?.length) return [];
  const me = c && b.tokens.find((t) => t.id === `c:${c.id}`);
  return b.pois.filter((p) => !p.hidden || p.searched.length || (me && distance(b.grid, me, p) <= sight));
}

/** The points of interest this crawler can search right now: open, not tried yet, next to their token. */
export function searchable(view, c) {
  const b = view?.board;
  const me = c && b?.tokens.find((t) => t.id === `c:${c.id}`);
  if (!me || view.encounter) return [];
  return (b.pois || []).filter((p) => p.open && !p.searched.includes(c.id) && distance(b.grid, me, p) <= 1);
}

export function stillToAct(view) {
  return view.crawlers.filter((c) => !c.absent && !c.down && c.actions > 0);
}

export function roomStatus(view) {
  if (!view) return null;
  const enc = view.encounter;
  const p = view.prompt;
  const r = view.rest;
  if (r?.resting) return { icon: '😴', text: `Resting: hour ${Math.min(r.resting.done + 1, r.resting.hours)} of ${r.resting.hours}`, hot: false };
  if (r?.vote) return { icon: '😴', text: r.vote.status === 'gm' ? 'Everyone wants to rest. The GM is deciding…' : `Rest vote: ${r.vote.votes.filter((v) => !v.yes).map((v) => v.name).join(', ') || 'nobody'} still to vote`, hot: true };
  const cr = view.campaign?.crossroads;
  if (cr) return { icon: '🧭', text: cr.missing?.length ? `Crossroads: ${names(cr.missing.map((cid) => nameOf(view, cid)))} still deciding` : cr.tie ? 'Crossroads tied: over to the GM' : 'Crossroads settled…', hot: true };
  const rolls = view.rolls || [];
  if (rolls.length) return { icon: '🎲', text: `Waiting on ${names([...new Set(rolls.map((x) => nameOf(view, x.crawlerId)))])} to roll`, hot: true };
  if (p && !p.continued) {
    if (p.question && !p.answer) return { icon: '❓', text: `Answer on any phone: ${p.question}`, hot: true };
    if (p.picking) return { icon: '🎭', text: 'Pick your role for this leg on your phone', hot: true };
    if (p.canContinue) return { icon: '✓', text: p.waiting?.length ? `Talk it over, then tap Ready · waiting on ${names(p.waiting)}` : 'Tap Ready on your phone', hot: false };
    return { icon: '⏳', text: 'The System is working it out…', hot: false };
  }
  if (enc) {
    if (enc.phase === 'act' || enc.phase === 'surprise') {
      const left = stillToAct(view);
      return left.length
        ? { icon: '⚔️', text: `Your move: ${left.map((c) => `${c.name} (${c.actions})`).join(' · ')}`, hot: true }
        : { icon: '⚔️', text: 'Everyone has acted', hot: false };
    }
    if (enc.phase === 'declare') return { icon: '👾', text: 'The monsters pick their targets…', hot: false };
    if (enc.phase === 'react') {
      const open = enc.attacks.filter((a) => a.status === 'declared' || a.retry);
      return open.length
        ? { icon: '🛡️', text: `${names([...new Set(open.map((a) => a.target))])}: Evade or take the hit`, hot: true }
        : { icon: '🛡️', text: 'The dodges are being rolled…', hot: false };
    }
    if (enc.phase === 'resolve') return { icon: '💥', text: 'The hits land…', hot: false };
    if (enc.phase === 'cleanup') return { icon: '⏱️', text: 'End of the round', hot: false };
  }
  const vl = view.veteran?.lead;
  if (vl) return vl.by ? { icon: '🔍', text: `${vl.by} is on it…`, hot: false } : { icon: '🎓', text: `${view.veteran.name} has spotted something: follow their lead (${vl.button})`, hot: false };
  const queued = (view.queue || []).filter((q) => q.status !== 'done');
  if (queued.length) return { icon: '⏳', text: `The GM is working out what ${names([...new Set(queued.map((q) => nameOf(view, q.crawlerId)))])} did`, hot: false };
  if (view.roam) return { icon: '🧭', text: roamText(view.roam), hot: false };
  if (view.explore) return { icon: '🚪', text: exploreText(view.explore), hot: false };
  // autopilot runs the story: between its steps nothing waits on the players
  if (view.autopilot?.on) return { icon: '⏭️', text: 'On to what happens next…', hot: false };
  return { icon: '🧭', text: 'Your call: talk it over, then say what you do on a phone (💬 Other)', hot: false };
}

export function myStatus(view, c) {
  if (!view || !c) return null;
  const enc = view.encounter;
  const p = view.prompt;
  const r = view.rest;
  if (c.away) return { icon: '💤', text: 'You’ve stepped away. Tap “I’m back” when you are.', hot: true, tab: 'turn' };
  if (c.down) return { icon: '☠️', text: c.dying ? `You’re dying: ${c.dying} round${c.dying === 1 ? '' : 's'} for a friend to heal you` : 'You’re down. Talk to the GM.', hot: true, tab: 'turn' };
  if ((view.rolls || []).some((x) => x.crawlerId === c.id)) return { icon: '🎲', text: 'Roll! Your dice are waiting.', hot: true, tab: 'turn' };
  const cr = view.campaign?.crossroads;
  if (cr) {
    const myVote = cr.votes?.[c.id];
    return myVote
      ? { icon: '🧭', text: cr.missing?.length ? `You voted · waiting on ${names(cr.missing.map((cid) => nameOf(view, cid)))}` : 'Crossroads tied · waiting on the GM', hot: false, tab: 'turn' }
      : { icon: '🧭', text: `Crossroads: ${cr.question}`, hot: true, tab: 'turn' };
  }
  if (r?.vote && r.vote.status === 'voting' && r.vote.votes.some((v) => v.id === c.id && !v.yes)) return { icon: '😴', text: 'Vote: does the party rest?', hot: true, tab: 'turn' };
  if (r?.resting) return { icon: '😴', text: 'Resting…', hot: false, tab: 'turn' };
  if (enc?.phase === 'react' && enc.attacks.some((a) => a.targetId === `c:${c.id}` && (a.status === 'declared' || a.retry))) return { icon: '🛡️', text: 'You’re being attacked! Evade or take it.', hot: true, tab: 'turn' };
  if (p && !p.continued) {
    if (p.question && !p.answer) return { icon: '❓', text: 'Answer the card’s question (anyone can)', hot: true, tab: 'turn' };
    if (p.picking) {
      const on = (p.stations || []).find((x) => x.crew.some((m) => m.id === c.id));
      return on ? { icon: '🎭', text: `You’re on ${on.label}. Waiting on the others`, hot: false, tab: 'turn' } : { icon: '🎭', text: 'Pick your role for this leg', hot: true, tab: 'turn' };
    }
    if (p.canContinue && !(p.readyIds || []).includes(c.id)) return { icon: '✓', text: 'Read the card, talk it over, then tap Ready', hot: true, tab: 'turn' };
    if (p.canContinue) return { icon: '✓', text: p.waiting?.length ? `You’re ready · waiting on ${names(p.waiting)}` : 'Everyone’s ready', hot: false, tab: 'turn' };
    return { icon: '⏳', text: 'The System is working it out…', hot: false, tab: 'turn' };
  }
  if (enc && (enc.phase === 'act' || enc.phase === 'surprise')) {
    // autopilot plays the picks once everyone's is in (quickest first)
    const locked = view.autopilot?.on && (view.queue || []).some((q) => q.crawlerId === c.id && q.inFight && q.status === 'pending');
    if (locked) return { icon: '🔒', text: 'Your pick is locked in. Once everyone has picked, the picks play out, quickest (DEX) first.', hot: false, tab: 'turn' };
    if (c.actions > 0) return { icon: '⚔️', text: `Your move: ${c.actions} action${c.actions === 1 ? '' : 's'}. Pick one below.`, hot: true, tab: 'turn' };
    const left = stillToAct(view).filter((x) => x.id !== c.id);
    return { icon: '⏳', text: left.length ? `Done for this round. Waiting on ${names(left.map((x) => x.name))}` : 'Done for this round', hot: false, tab: 'turn' };
  }
  if (enc) return roomStatus(view);
  if ((view.queue || []).some((q) => q.crawlerId === c.id && q.status !== 'done')) return { icon: '⏳', text: 'The GM is working out what you did…', hot: false, tab: 'turn' };
  const vl = view.veteran?.lead;
  if (vl && !vl.by) return { icon: '🎓', text: `${view.veteran.name} is beckoning: ${vl.button}?`, hot: false, tab: 'turn' };
  if (vl?.by) return { icon: '🔍', text: vl.byId === c.id ? 'You’re on it…' : `${vl.by} is on it…`, hot: false, tab: 'turn' };
  const near = searchable(view, c);
  if (near.length) return { icon: '🔍', text: `You can search the ${near[0].label.toLowerCase()}`, hot: true, tab: 'map' };
  if (view.roam) return { icon: '🧭', text: roamText(view.roam), hot: false, tab: 'map' };
  if (view.explore) return { icon: '🚪', text: exploreText(view.explore), hot: false, tab: 'map' };
  if (view.autopilot?.on) return { icon: '⏭️', text: 'On to what happens next: your next card is on its way', hot: false, tab: 'turn' };
  return { icon: '🧭', text: 'Your call. Talk it over, then tell the GM what you do below.', hot: false, tab: 'turn' };
}
