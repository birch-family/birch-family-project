// What just happened, in words the table can read off the TV and talk over. Pure, so the autopilot
// (and its tests) can build the cards that hold the game until everyone taps Ready:
//   roundRecap(state, idx, round)   the end of a fight round: who hit whom, who's hurt, what's next
//   fightRecap(state, idx)          the fight is over: how it went
//   momentCard(d, state, idx, ids)  a story step's moment (an NPC talks, a System message, a reward)
// Each returns { title, text, tone } or null; tone picks the card's look and voice (see narration plan).

/** Story kinds the reducer keeps on the encounter (state.js emit). */
export const STORY_KINDS = new Set(['miss', 'evaded', 'damage', 'down', 'dead', 'heal', 'moved']);

const isCrawler = (tid) => String(tid || '').startsWith('c:');

/** How a mob looks to the players (they never see its numbers). */
export function mobShape(pct) {
  if (pct <= 0) return 'down';
  if (pct <= 25) return 'nearly done';
  if (pct <= 50) return 'badly hurt';
  if (pct < 100) return 'scratched';
  return 'untouched';
}

/** A d20 roll as the table saw it: "🎲 17 ✓", "🎲 21 ✓ (natural 20!)". No Difficulty: that stays hidden. */
export function d20Text(roll, ok) {
  if (!roll) return '';
  const nat = roll.natural === 'max' ? ' (natural 20!)' : roll.natural === 'min' ? ' (natural 1)' : '';
  return `🎲 ${roll.total}${ok === undefined ? '' : ok ? ' ✓' : ' ✗'}${nat}`;
}

/** The dice behind a hit: the to-hit roll or the target's Evade (or "took it"), then the damage roll. */
function diceText(e) {
  const d = e.dice;
  if (!d) return '';
  const parts = [];
  if (d.hit) parts.push(`to hit ${d20Text(d.hit, true)}`);
  else if (d.evade) parts.push(`${e.name}’s Evade ${d20Text(d.evade, d.evade.ok)}`);
  else if (d.tookIt) parts.push(`${e.name} took it`);
  const soaked = (e.rolled ?? e.amount) - e.amount;
  parts.push(`${e.attack?.name || 'damage'} 🎲 ${e.rolled ?? e.amount}${soaked > 0 ? `, ${soaked} soaked` : ''}`);
  return ` — ${parts.join(' · ')}`;
}

/** One line per thing that happened, in order, with the dice that decided it. */
export function storyLines(story) {
  const out = [];
  for (const e of story) {
    if (e.kind === 'damage') out.push(e.attacker ? `💥 ${e.attacker} hit ${e.name}: −${e.amount}${diceText(e)}` : `💥 ${e.name} took ${e.amount}`);
    else if (e.kind === 'miss') out.push(`💨 ${e.attacker} missed ${e.target}${e.roll ? ` — to hit ${d20Text(e.roll, false)}` : ''}`);
    else if (e.kind === 'evaded') out.push(`${e.half ? `🛡️ ${e.name} dove clear of ${e.attacker}: half damage` : `🛡️ ${e.name} dodged ${e.attacker}`}${e.roll ? ` — Evade ${d20Text(e.roll, true)}` : ''}`);
    else if (e.kind === 'down') out.push(isCrawler(e.targetId) ? `🩸 ${e.name} is down and dying!` : `☠️ ${e.name} is down!`);
    else if (e.kind === 'dead') out.push(`⚰️ ${e.name} died.`);
    else if (e.kind === 'heal') out.push(`💚 ${e.name} +${e.amount}`);
    else if (e.kind === 'moved' && e.ft) out.push(`🏃 ${e.name} ${e.step ? 'stepped in' : 'moved'} ${e.ft} ft${e.toward ? ` toward ${e.toward}` : ''}`);
  }
  return out;
}

/** Health of everyone still in it: crawlers by number, mobs by how they look. */
function standing(state, idx) {
  const enc = state.encounter;
  const party = Object.entries(state.crawlers).filter(([, c]) => !c.absent).map(([cid, c]) => {
    const def = idx.crawlers.get(cid);
    return c.hp > 0 ? `${def?.name ?? cid} ${c.hp}/${def?.health?.max ?? '?'}` : `${def?.name ?? cid} down`;
  });
  const mobs = enc ? Object.values(enc.monsters).filter((m) => !m.down && !m.hidden).map((m) => {
    const max = m.maxHp || 1;
    return `${m.name} ${mobShape(Math.round((m.hp / max) * 100))}`;
  }) : [];
  return { party, mobs };
}

export function roundRecap(state, idx, round) {
  const enc = state.encounter;
  if (!enc) return null;
  const lines = storyLines((enc.story || []).filter((e) => e.round === round));
  const { party, mobs } = standing(state, idx);
  const text = [
    lines.length ? lines.join('\n') : 'Nobody landed a blow.',
    `\n❤️ ${party.join(' · ')}`,
    mobs.length ? `👾 ${mobs.join(' · ')}` : '',
    `\nNext: round ${round + 1}. Talk it over (who goes after what, who needs healing), then tap Ready.`,
  ].filter(Boolean).join('\n');
  return { title: round ? `Round ${round}: how it went` : 'The ambush: how it went', text, tone: 'recap', clip: 'sys-round-over' };
}

export function fightRecap(state, idx) {
  const f = state.encounter || state.lastFight;
  if (!f) return null;
  const story = f.story || [];
  const dealt = {};
  const took = {};
  for (const e of story) {
    if (e.kind !== 'damage') continue;
    if (isCrawler(e.targetId)) took[e.name] = (took[e.name] || 0) + e.amount;
    else if (e.attacker) dealt[e.attacker] = (dealt[e.attacker] || 0) + e.amount;
  }
  const kills = (f.downs || []).filter((d) => d.by?.startsWith('c:')).map((d) => idx.crawlers.get(d.by.slice(2))?.name).filter(Boolean);
  const best = Object.entries(dealt).sort((a, b) => b[1] - a[1])[0];
  const lines = [];
  if (best) lines.push(`⚔️ Most damage: ${best[0]} (${best[1]})`);
  if (kills.length) lines.push(`☠️ Took them down: ${[...new Set(kills)].join(', ')}`);
  const hurt = Object.entries(took).map(([n, a]) => `${n} −${a}`);
  if (hurt.length) lines.push(`🩹 Hits taken: ${hurt.join(' · ')}`);
  const { party } = standing(state, idx);
  lines.push(`❤️ ${party.join(' · ')}`);
  lines.push('\nCatch your breath. Check 🎒 You ▸ Gear for anything new, then tap Ready.');
  // a fight started without a name is just labelled "Fight!": don't print "Fight over: Fight!"
  const named = f.label && !/^fight!?$/i.test(f.label.trim());
  return { title: named ? `Fight over: ${f.label}` : 'Fight over', text: lines.join('\n'), tone: 'recap', clip: 'sys-fight-over' };
}

const names = (ids, idx) => {
  const n = (ids || []).map((cid) => idx.crawlers.get(cid)?.name ?? cid);
  return n.length <= 1 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
};

/**
 * The card a story step leaves up so the table can take it in: the NPC's line, the System's
 * message, who earned what. `ids` are who the reward went to. null when the step shows nothing.
 */
export function momentCard(d, state, idx, ids = null) {
  if (!d) return null;
  if (d.npc) {
    const npc = idx.npcs.get(d.npc);
    const line = typeof d.line === 'number' ? npc?.lines?.[d.line] ?? '' : d.line || '';
    if (!npc || !line) return null;
    return { title: `${npc.name}${npc.role ? ` · ${npc.role}` : ''}`, text: `“${line}”`, tone: 'npc', npcId: npc.id };
  }
  if (d.announce) {
    const a = idx.announcements.get(d.announce);
    return a ? { title: a.title || 'The System', text: a.text || '', tone: 'system', clip: `announce-${a.id}` } : null;
  }
  if (d.achievement) {
    const a = idx.achievements.get(d.achievement);
    if (!a || !ids?.length) return null;
    return { title: `★ ${a.title}`, text: [a.text, a.reward ? `Reward: ${a.reward}` : '', `Earned by ${names(ids, idx)}.`].filter(Boolean).join('\n\n'), tone: 'reward', clip: `ach-${a.id}` };
  }
  if (d.loot) {
    const box = idx.lootBoxes.get(d.loot);
    if (!box || !ids?.length) return null;
    return { title: `🎁 ${box.name}`, text: `For ${names(ids, idx)}. Open it in 🎒 You ▸ Gear on your phone: see what's inside together before you move on.`, tone: 'reward', clip: `loot-${box.id}` };
  }
  if (d.bossIntro) {
    const m = idx.monsters.get(d.bossIntro);
    if (!m) return null;
    return { title: `${m.boss?.title || 'Boss'}: ${m.name}`, text: m.boss?.intro || m.description || '', tone: 'boss', clip: `boss-${m.id}` };
  }
  return null;
}
