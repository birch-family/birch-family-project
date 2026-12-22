// Beat-by-Beat Combat Stage + Lazy 3D Tumbling Dice Tray for Crawl World (crawl/world.html).
// Reuses `crawl/src/dice3d.js` (`createDiceTray`, zero idle WebGL draw calls!) to toss real 3D
// d20 & damage dice that land on the exact faces rolled by the server, followed by a dramatic
// Hit/Crit/Miss/SPLAT verdict banner and a paced Enemy Retaliation beat so fights feel awesome!

import { h, btn, healthBar } from '../ui.js';
import { play as playSfx } from '../sound.js';
import { computeItemEffect } from './state.js';
import { degreeWord } from './feed-format.js';
import { foeEvade, statusTags } from './foes.js';
import { formatCooldown } from './cooldowns.js';
import { ELEMENTS, STATUSES } from '../kit/parts.js';
import { createArenaView } from './arena-view.js';

let dice3dModPromise = null;
function loadDice3d() {
  if (!dice3dModPromise) {
    dice3dModPromise = import('../dice3d.js').catch(() => null);
  }
  return dice3dModPromise;
}

const MOB_ICON = (name = '') => {
  const s = name.toLowerCase();
  if (/baboon/.test(s)) return '🐒';
  if (/goblin/.test(s)) return '👺';
  if (/rat|scatter/.test(s)) return '🐀';
  if (/slime|ooze/.test(s)) return '🧪';
  return '👹';
};

/**
 * Create a persistent Fight Stage + Full-Viewport 3D Tabletop Dice Overlay controller.
 * The 3D WebGL canvas mounts once over the full viewport (`position: fixed; inset: 0; pointer-events: none`)
 * so dice roll dramatically right across the game board like physical dice on a table — never clipped
 * inside a tiny embedded box, and with 0 idle GPU draw calls when settled!
 */
export function createWorldFightStage({ onRerender, sfxEnabled = () => true }) {
  // Full-viewport fixed transparent overlay mounted directly on document.body (always exact viewport size!)
  const overlayEl = h('div', { class: 'wdice-overlay', 'aria-hidden': 'true' });
  const canvasHost = h('div', { class: 'wdice-canvas-host' });
  const toastHost = h('div', { class: 'wdice-toast-host' });
  overlayEl.append(canvasHost, toastHost);
  if (typeof document !== 'undefined' && document.body) {
    document.body.append(overlayEl);
  }

  let tray = null;
  let trayReady = false;
  let lastPlayedId = null;
  let activeEvent = null;
  let phase = 'idle'; // 'idle' | 'rolling' | 'verdict' | 'retaliation'
  let timers = [];
  let lingerUntil = 0;
  let heldSince = 0;
  let waitingStunt = null;
  let reading = false; // the dice have landed and are being read; the blow comes next
  let resolveItem = () => null;
  const arena = createArenaView({ onToggle: () => onRerender() });
  const HOLD_MAX_MS = 7000; // never hide a hit for longer than this, whatever happens to the dice

  function clearTimers() {
    for (const id of timers) clearTimeout(id);
    timers = [];
  }

  function beep(kind) {
    if (sfxEnabled()) playSfx(kind);
  }

  function updateOverlayToast(headline = '', subline = '', cls = '') {
    toastHost.replaceChildren();
    if (!headline) return;
    toastHost.append(h('div', { class: `wdice-toast ${cls}`.trim() },
      h('div', { class: 'wdice-toast-title' }, headline),
      subline ? h('div', { class: 'wdice-toast-sub' }, subline) : null));
  }

  function hideOverlay() {
    overlayEl.classList.remove('active'); // `landed` stays until the next roll, or the dice flash back up as this fades
    tray?.clear?.();
    updateOverlayToast();
  }

  async function ensureTray() {
    if (trayReady) return tray;
    const mod = await loadDice3d();
    trayReady = true;
    if (mod?.createDiceTray) {
      // Full-screen tabletop camera framing (near: 1.05, lift: 0.25) so dice bounce & settle dead-center in full view!
      tray = mod.createDiceTray(canvasHost, { speed: 1.25, near: 1.05, lift: 0.25, maxDpr: 2 });
    }
    return tray;
  }

  const afflicted = (ev) => (ev.status && STATUSES[ev.status] ? ` · ${STATUSES[ev.status].icon} ${STATUSES[ev.status].label}` : '');

  function describeEvent(ev, currentPhase) {
    let headline = '';
    let subline = '';
    let cls = 'wfight-verdict';
    if (currentPhase === 'rolling') {
      headline = ev.kind === 'check' ? `🎲 Rolling ${ev.label}…` : `🎲 Rolling ${ev.weaponName}…`;
      subline = ev.openingShot ? `🏹 Opening Shot (+${ev.openingBonus || 2} accuracy)!` : 'Dice rolling across the board…';
      cls += ' rolling';
    } else if (ev.kind === 'attack') {
      const dieText = ev.hitDie ? `d${ev.hitDie.sides}(${ev.hitDie.value})${ev.hitMod >= 0 ? `+${ev.hitMod}` : ev.hitMod} = ${ev.hitTotal}` : String(ev.hitTotal);
      if (ev.killed && ev.duel) {
        headline = `🏆 That’s the match! You beat ${ev.mobName}`;
        subline = `${ev.weaponName}: ${dieText} vs Evade ${ev.targetEvade} · ${ev.dealt} damage${ev.crit ? ', a critical hit' : ''}. Nobody’s hurt. Mostly.`;
        cls += ' kill';
      } else if (ev.killed) {
        headline = `💀 SPLAT! ${ev.mobName} Obliterated! (+${ev.xpGain || 15} XP)`;
        subline = `${ev.weaponName}: ${dieText} vs Evade ${ev.targetEvade} · Dealt ${ev.dealt} damage${ev.crit ? ' (CRITICAL HIT!)' : ''}!`;
        cls += ' kill';
      } else if (ev.crit) {
        headline = `💥 CRITICAL HIT! −${ev.dealt} HP!`;
        subline = `${ev.weaponName}: Natural 20 (${dieText}) · Doubled dice dealt ${ev.dealt} dmg (${ev.mobHpAfter}/${ev.mobMaxHp} HP left)${afflicted(ev)}`;
        cls += ' crit';
      } else if (ev.hit) {
        headline = `⚔️ HIT! −${ev.dealt} HP to ${ev.mobName}`;
        subline = `${ev.weaponName}: ${dieText} vs Evade ${ev.targetEvade}${ev.openingShot ? ` (Opening Shot +${ev.openingBonus || 2})` : ''} · ${ev.mobHpAfter}/${ev.mobMaxHp} HP left${afflicted(ev)}`;
        cls += ' hit';
      } else {
        headline = ev.fumble ? `💥 CRITICAL MISS! (Natural 1)` : `💨 MISSED ${ev.mobName}!`;
        subline = `${ev.weaponName}: ${dieText} vs Evade ${ev.targetEvade}`;
        cls += ' miss';
      }
    } else if (ev.kind === 'check') {
      const dieText = ev.hitDie ? `d${ev.hitDie.sides}(${ev.hitDie.value})${ev.hitMod >= 0 ? `+${ev.hitMod}` : ev.hitMod} = ${ev.hitTotal}` : String(ev.hitTotal);
      headline = ev.hit ? `✨ ${ev.label}: ${degreeWord(ev.degree || 'success').toUpperCase()}!` : `❌ ${ev.label}: ${degreeWord(ev.degree || 'fail').toUpperCase()}`;
      subline = ev.needNat20 ? `${dieText} · needed a natural 20` : `${dieText} vs DC ${ev.targetEvade}`;
      cls += ev.hit ? ' hit' : ' miss';
    } else if (ev.kind === 'stunt') {
      headline = ev.killed ? `💀 ${ev.label}: ${ev.mobName} is finished!` : ev.hit ? `🎬 ${ev.label}` : `💨 ${ev.label}: no luck`;
      subline = ev.dealt ? `${ev.dealt}${ELEMENTS[ev.damageType] ? ` ${ev.damageType}` : ''} damage to ${ev.mobName}${ev.killed ? '' : ` · ${ev.mobHpAfter}/${ev.mobMaxHp} HP left`}${afflicted(ev)}`
        : ev.status && ev.mobName ? `${ev.mobName}: ${STATUSES[ev.status]?.label || ev.status}` : 'It cost an action.';
      cls += ev.killed ? ' kill' : ev.hit ? ' hit' : ' miss';
    } else if (ev.kind === 'guard') {
      headline = '🛡️ Guard Raised (+4 Evade)';
      subline = 'Bracing for incoming attacks until end of round.';
      cls += ' hit';
    } else if (ev.kind === 'flee') {
      headline = `🏃 ${ev.label}`;
      subline = 'Disengaged from combat.';
      cls += ' miss';
    }
    return { headline, subline, cls };
  }

  /** Trigger the full-screen 3D tumbling dice + paced beat-by-beat reveal when a new server `lastRollEvent` arrives. */
  function observeRollEvent(ev, { initial = false } = {}) {
    if (!ev?.id) return;
    if (lastPlayedId === null && initial) {
      lastPlayedId = ev.id;
      return;
    }
    if (ev.id === lastPlayedId) return;
    // The Game Master can rule on a stunt before its dice have landed. Let them land first.
    if (ev.kind === 'stunt' && phase === 'rolling' && Date.now() - heldSince < HOLD_MAX_MS) {
      if (waitingStunt?.id !== ev.id) { waitingStunt = ev; const retry = () => { if (waitingStunt?.id !== ev.id) return; if (phase === 'rolling' && Date.now() - heldSince < HOLD_MAX_MS) { setTimeout(retry, 300); return; } waitingStunt = null; observeRollEvent(ev); onRerender(); }; setTimeout(retry, 300); }
      return;
    }
    waitingStunt = null;
    reading = false;
    lastPlayedId = ev.id;
    clearTimers();

    activeEvent = ev;
    heldSince = Date.now();
    lingerUntil = Date.now() + (ev.killed ? 4600 : 3800);

    const diceToRoll = [];
    if (ev.hitDie?.sides && ev.hitDie?.value) {
      diceToRoll.push({
        sides: ev.hitDie.sides,
        value: ev.hitDie.value,
        color: '#d6262b',
        glow: ev.crit ? 'max' : (ev.fumble ? 'min' : null),
      });
    }
    if (ev.hit && Array.isArray(ev.dmgDice)) {
      for (const d of ev.dmgDice) {
        if (d?.sides && d?.value) {
          diceToRoll.push({ sides: d.sides, value: d.value, color: '#ff8a1f' });
        }
      }
    }

    if (diceToRoll.length) {
      phase = 'rolling';
      timers.push(setTimeout(onRerender, HOLD_MAX_MS + 50));
      beep('dice');
      overlayEl.classList.remove('landed');
      overlayEl.classList.add('active');
      const r0 = describeEvent(ev, 'rolling');
      updateOverlayToast(r0.headline, r0.subline, r0.cls);

      const finishLanding = () => {
        if (activeEvent?.id !== ev.id || phase !== 'rolling') return;
        phase = 'verdict';
        beep('land');
        if (ev.kind === 'attack') {
          if (ev.killed && ev.duel) beep('nat20');
          else if (ev.killed) beep(/baboon/i.test(ev.mobName || '') ? 'baboon-kill' : 'monster-kill');
          else if (ev.crit) beep('nat20');
          else if (ev.fumble) beep('nat1');
          else if (ev.hit) beep('hit');
          else beep('miss');
        } else if (ev.kind === 'check') {
          beep(ev.crit ? 'nat20' : (ev.fumble ? 'nat1' : (ev.hit ? 'loot' : 'miss')));
        }
        // With the arena up, the dice are read first and then clear out of the way of the blow.
        const read = arena.shown() && arena.el.isConnected ? 750 : 0;
        reading = read > 0;
        if (read) timers.push(setTimeout(() => { reading = false; if (activeEvent?.id !== ev.id) return; overlayEl.classList.add('landed'); arena.act(ev, 'verdict', resolveItem); onRerender(); }, read));
        else arena.act(ev, 'verdict', resolveItem);
        const rv = describeEvent(ev, 'verdict');
        updateOverlayToast(rv.headline, rv.subline, rv.cls);
        onRerender();

        // Beat 3: If enemy retaliated at end of round, reveal counter-strike after a dramatic pause!
        if (Array.isArray(ev.retaliation) && ev.retaliation.length) {
          timers.push(setTimeout(() => {
            if (activeEvent?.id !== ev.id) return;
            phase = 'retaliation';
            const gotHit = ev.retaliation.some((r) => r.hit);
            beep(gotHit ? 'hit' : 'step');
            arena.act(ev, 'retaliation', resolveItem);
            onRerender();
          }, read + 950));
        }

        // Linger 2.6s AFTER the dice have actually landed so players always see the settled numbers clearly!
        const holdMs = (ev.killed ? 3200 : 2600) + read;
        lingerUntil = Date.now() + holdMs + 1500;
        timers.push(setTimeout(() => {
          if (activeEvent?.id !== ev.id) return;
          hideOverlay();
          onRerender();
        }, holdMs));
      };

      ensureTray().then((t) => {
        if (activeEvent?.id !== ev.id) return;
        if (t) {
          t.roll(diceToRoll).then(finishLanding).catch(finishLanding);
        } else {
          timers.push(setTimeout(finishLanding, 900));
        }
      }).catch(() => {
        timers.push(setTimeout(finishLanding, 900));
      });
    } else if (ev.kind === 'stunt') {
      hideOverlay();
      phase = 'verdict';
      beep(ev.killed ? 'monster-kill' : ev.dealt ? 'hit' : ev.hit ? 'loot' : 'miss');
      arena.act(ev, 'verdict', resolveItem);
      if (ev.retaliation?.length) {
        timers.push(setTimeout(() => {
          if (activeEvent?.id !== ev.id) return;
          phase = 'retaliation';
          beep(ev.retaliation.some((r) => r.hit) ? 'hit' : 'step');
          arena.act(ev, 'retaliation', resolveItem);
          onRerender();
        }, 1500));
      }
      timers.push(setTimeout(onRerender, 6000));
    } else if (Array.isArray(ev.retaliation) && ev.retaliation.length) {
      hideOverlay();
      phase = 'retaliation';
      arena.act(ev, 'verdict', resolveItem);
      arena.act(ev, 'retaliation', resolveItem);
      const gotHit = ev.retaliation.some((r) => r.hit);
      beep(gotHit ? 'hit' : 'step');
      timers.push(setTimeout(onRerender, 3900));
    } else {
      hideOverlay();
      phase = 'verdict';
      arena.act(ev, 'verdict', resolveItem);
    }
  }

  function renderVerdictBanner() {
    if (!activeEvent || Date.now() > lingerUntil + 2000) return null;
    const ev = activeEvent;
    const { headline, subline, cls } = describeEvent(ev, phase);

    const retBeat = phase === 'retaliation' && Array.isArray(ev.retaliation) && ev.retaliation.length
      ? h('div', { class: 'wfight-retaliation' },
          h('div', { class: 'wfight-ret-head' }, ev.kind === 'retaliation' ? `${ev.duel ? '🤺' : '👹'} ${ev.label}` : '👹 Enemy Counter-Strike (End of Round)'),
          ev.retaliation.map((r) => h('div', { class: `wfight-ret-line${r.hit ? ' dmg' : ' evade'}` },
            r.hit
              ? `💢 ${r.mobName} hits with ${r.attackName} (${r.hitVal} vs ${r.targetEvade}) for −${r.dealt} HP${r.dr ? ` (${r.dr} DR blocked)` : ''}${r.extracted ? ' — 🚨 Extracted to Safe Room!' : ''}`
              : r.felled ? `🔥 ${r.mobName} took ${r.dot} damage and went down before it could act!`
              : r.skipped ? `💫 ${r.mobName} lost its turn${r.dot ? ` and took ${r.dot} damage` : ''}.`
              : `🛡️ You EVADED ${r.mobName}’s ${r.attackName} (${r.hitVal} vs ${r.targetEvade})!`)))
      : null;

    return h('div', { class: 'wfight-stage-fx' },
      headline ? h('div', { class: cls, role: 'status' },
        h('div', { class: 'wfight-verdict-title' }, headline),
        subline ? h('div', { class: 'wfight-verdict-sub' }, subline) : null) : null,
      retBeat);
  }

  /** Render standalone 3D Roll Showcase when outside combat (e.g. POI inspect / AI GM check). */
  function renderOutOfCombatRoll() {
    if (!activeEvent || Date.now() > lingerUntil) return null;
    return renderVerdictBanner();
  }

  /**
   * Render the full interactive Fight Stage card when living mobs are present
   * (or briefly while celebrating a SPLAT victory!).
   */
  function renderFightStage({
    fight,
    me,
    sheet,
    rtMobs,
    selectedAttackIdx,
    autoRoll,
    physicalTargetMobId,
    combatBusy,
    optimistic,
    onSelectAttack,
    onAttack,
    onOpenPhysicalPad,
    onCancelPhysicalPad,
    onGuard,
    onEndRound,
    onUseItem,
    onSpendFavor,
    onFlee,
    duel = null, // { acts, my, hp, maxHp, mana, callAt, stake, them, onYield, onClaim, claimText }: another crawler, not a monster
  }) {
    // A foe's health drops when the blow lands, not while the dice that decide it are still rolling.
    const shownHp = (mob) => ((phase === 'rolling' || reading) && activeEvent?.mobId === mob.id && activeEvent.dealt > 0 ? Math.min(mob.maxHp, activeEvent.mobHpAfter + activeEvent.dealt) : mob.hp);
    // The room is only cleared once the dice that cleared it have landed.
    const finishing = !rtMobs.length && !!activeEvent && Date.now() < lingerUntil && (activeEvent.killed || activeEvent.retaliation?.some((r) => r.felled));
    if (!rtMobs.length && !finishing) return null;
    const celebratingKill = finishing && phase !== 'rolling';
    resolveItem = fight.resolve;
    if (arena.shown()) arena.update(fight, { hold: reading || phase === 'rolling' || holdsDamage() });

    const safeIdx = Math.max(0, Math.min(Math.max(0, sheet.attacks.length - 1), selectedAttackIdx));
    const activeAtk = sheet.attacks[safeIdx] || { name: 'Unarmed Strike', toHit: '1d20+2', damage: '1d4+2' };
    const openingReady = !sheet.firstStrikeUsed && Number(activeAtk.range) >= 10;

    // Surface quick usable healing/mana items & Heal spell right in the fight bar!
    const quickItems = (sheet.inventory || []).filter((it) => {
      const ef = computeItemEffect(it, me);
      if (!ef.usable || !ef.isQuickInterrupt) return false;
      if (ef.isSpell && !me.hudUnlocked) return false;
      return true;
    }).slice(0, 3);

    const actionPips = [];
    const totalPips = Math.max(2, sheet.actions);
    for (let i = 0; i < totalPips; i += 1) {
      actionPips.push(h('span', { class: `wfight-pip${i < sheet.actions ? ' on' : ''}`, 'aria-hidden': 'true' }));
    }

    const duelBar = duel ? h('div', { class: 'wduel-me' },
      h('div', { class: 'row wrap', style: { gap: '8px', alignItems: 'baseline' } }, h('b', null, 'You'), h('span', { class: 'muted small' }, `${duel.hp}/${duel.maxHp} borrowed Health · ${duel.mana} Mana${duel.stake ? ` · winner takes ${duel.stake * 2} Gold` : ''}`)),
      healthBar({ hp: duel.hp, max: duel.maxHp, label: 'Your health in this duel' })) : null;
    const atkPicker = sheet.attacks.length > 1
      ? (sheet.attacks.length <= 4
          ? h('div', { class: 'world-weapon-bar', role: 'group', 'aria-label': 'Choose attack weapon' },
              h('span', { class: 'small muted' }, 'Weapon:'),
              sheet.attacks.map((a, idx) => btn(
                `${a.name} (${a.toHit} · ${a.damage}${a.mana ? ` · ${a.mana}M` : ''})`,
                () => onSelectAttack(idx, a.name),
                { class: `world-wep-pill${safeIdx === idx ? ' on' : ''}`, 'aria-pressed': String(safeIdx === idx) },
              )))
          : h('div', { class: 'row', style: { alignItems: 'center', gap: '8px' } },
              h('span', { class: 'small muted' }, 'Weapon:'),
              h('select', {
                'aria-label': 'Choose attack weapon',
                onchange: (e) => {
                  const i = Number(e.target.value) || 0;
                  onSelectAttack(i, sheet.attacks[i]?.name || '');
                },
                style: { minHeight: '34px', padding: '4px 8px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text)' },
              }, sheet.attacks.map((a, idx) => h('option', { value: String(idx), selected: safeIdx === idx }, `${a.name} (${a.toHit}, ${a.damage}${a.mana ? `, ${a.mana} Mana` : ''})`)))))
      : null;

    // Inline physical d20 entry pad when Auto-Roll is OFF and player tapped Attack
    let physicalPad = null;
    if (physicalTargetMobId && !autoRoll) {
      const targetMob = rtMobs.find((m) => m.id === physicalTargetMobId) || rtMobs[0];
      if (targetMob) {
        const dieIn = h('input', {
          type: 'number',
          min: '1',
          max: '20',
          placeholder: '1–20',
          'aria-label': 'Physical d20 attack die face',
          style: { width: '76px', minHeight: '36px', padding: '4px 8px', borderRadius: '8px', border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text)' },
        });
        physicalPad = h('form', {
          class: 'wfight-phys-pad',
          onsubmit: (e) => {
            e.preventDefault();
            const v = Number(dieIn.value);
            if (Number.isInteger(v) && v >= 1 && v <= 20) {
              onAttack(targetMob.id, safeIdx, activeAtk.name, v);
            }
          },
        },
          h('div', { class: 'small' },
            h('b', null, `🎲 Physical d20 Roll — ${activeAtk.name} vs ${targetMob.name}`),
            h('span', { class: 'muted' }, ` (${activeAtk.toHit}${openingReady ? ` +${2 + (Number(activeAtk.open) || 0)} Opening Shot` : ''} vs Evade ${foeEvade(targetMob)})`)),
          h('div', { class: 'row wrap', style: { gap: '6px', alignItems: 'center', marginTop: '6px' } },
            dieIn,
            h('button', { type: 'submit', class: 'primary small' }, 'Submit Roll'),
            btn('🎲 Roll 3D Instead', () => onAttack(targetMob.id, safeIdx, activeAtk.name, null), { class: 'ghost small' }),
            btn('Cancel', onCancelPhysicalPad, { class: 'ghost small' })));
      }
    }

    return h('section', { class: `wfight-card${celebratingKill ? ' victory' : ''}${arena.shown() ? ' has-arena' : ''}` },
      h('div', { class: 'wfight-head' },
        h('div', { class: 'row wrap', style: { gap: '8px', alignItems: 'center' } },
          h('span', { class: 'wfight-badge' }, celebratingKill ? (activeEvent.duel ? '🏆 DUEL WON!' : '🏆 ROOM CLEARED!') : `${duel ? '🤺 DUEL' : '⚔️ COMBAT'} · Round ${sheet.combatRound || 1}`),
          duel ? h('span', { class: `pill small${duel.my ? ' ok' : ''}` }, duel.my ? 'Your turn' : `${duel.them.name}’s turn`) : null,
          !finishing && !(duel && !duel.my)
            ? h('span', { class: 'wfight-pips', title: `${sheet.actions} actions remaining this round` },
                ...actionPips,
                h('span', { class: 'small', style: { marginLeft: '4px', fontWeight: '700' } }, `${sheet.actions} act`))
            : null,
          sheet.guarded ? h('span', { class: 'pill ok small' }, '🛡️ Guarded (+4 Evade)') : null,
          openingReady ? h('span', { class: 'pill ok small', title: 'Your first ranged or reach attack in a room is more accurate' }, `🏹 Opening Shot +${2 + (Number(activeAtk.open) || 0)}`) : null),
        h('div', { class: 'row', style: { gap: '8px', alignItems: 'center' } }, h('span', { class: 'muted small' }, autoRoll ? '🎲 3D Auto-Roll' : '🎲 Physical Dice'), arena.works() ? arena.toggle() : null)),

      arena.shown() ? arena.el : null,
      renderVerdictBanner(),

      !finishing ? [
        duelBar,
        atkPicker,
        h('div', { class: 'world-action-list', style: { margin: '8px 0' } },
          rtMobs.map((mob) => {
            const attackingThis = optimistic.isPending('world/attack', mob.id);
            return h('div', { class: 'wfight-mob-card' },
              h('div', { class: 'wfight-mob-ava', 'aria-hidden': 'true' }, mob.crawler ? '🤺' : MOB_ICON(mob.name)),
              h('div', { style: { flex: '1 1 160px', minWidth: 0 } },
                h('div', { class: 'row wrap', style: { gap: '6px', alignItems: 'baseline' } },
                  h('b', null, mob.name),
                  h('span', { class: 'muted small' }, `Evade ${foeEvade(mob)}${mob.dr ? ` · DR ${mob.dr}` : ''} · ${shownHp(mob)}/${mob.maxHp} HP`),
                  ...statusTags(mob).map((t) => h('span', { class: 'pill small wfight-status' }, t))),
                h('div', { style: { marginTop: '5px' } }, healthBar({ hp: shownHp(mob), max: mob.maxHp, label: `${mob.name} health` }))),
              btn(
                attackingThis ? `⚔️ Swinging…` : `⚔️ Attack (${activeAtk.name})`,
                () => {
                  if (!autoRoll) onOpenPhysicalPad(mob.id);
                  else onAttack(mob.id, safeIdx, activeAtk.name, null);
                },
                { class: 'primary small', disabled: sheet.actions < 1 || combatBusy },
              ));
          })),
        physicalPad,
        h('div', { class: 'wfight-tactics' },
          btn(optimistic.isPending('world/guard') ? '🛡️ Guarding…' : '🛡️ Guard (+4 Evade)', onGuard, { class: 'ghost small', disabled: sheet.actions < 1 || combatBusy || (!!duel && sheet.guarded) }),
          ...quickItems.map((it) => {
            const ef = computeItemEffect(it, me);
            const freeTag = !sheet.quickItemUsedThisRound ? 'Free' : '1 act';
            const disabled = combatBusy
              || (sheet.quickItemUsedThisRound && sheet.actions < 1)
              || (ef.manaCost > 0 && me.mana < ef.manaCost);
            const lbl = ef.isSpell
              ? `💚 Heal (+${ef.healHp} HP · ${ef.manaCost}M · ${freeTag})`
              : `${it.icon || '🧪'} ${it.name}${it.qty > 1 ? ` ×${it.qty}` : ''} (${ef.healHp > 0 ? `+${ef.healHp} HP` : 'Full Mana'} · ${freeTag})`;
            return btn(lbl, () => onUseItem(it.itemId), { class: 'ghost small', disabled });
          }),
          sheet.favor > 0 && !sheet.favorUsedThisRound
            ? btn(`⭐ Spend AI Favor (+1 Action · ${sheet.favor} left)`, onSpendFavor, { class: 'ghost small', disabled: combatBusy })
            : null,
          ...(duel ? [duel.my ? null : duel.callAt > duel.now ? h('span', { class: 'pill small', 'data-cd-until': String(duel.callAt), 'data-cd-prefix': 'If they go quiet you can call it in ' }, `If they go quiet you can call it in ${formatCooldown(duel.callAt - duel.now)}`) : btn('⏰ They’ve gone quiet: claim the win', duel.onClaim, { class: 'primary small', disabled: combatBusy }),
            btn('🏳️ Yield', duel.onYield, { class: 'ghost small', disabled: combatBusy })] : [btn(optimistic.isPending('world/end-round') ? '⏭️ Ending…' : '⏭️ End Round', onEndRound, { class: 'ghost small', disabled: combatBusy }),
          btn('🏃 Flee', onFlee, { class: 'ghost small', disabled: combatBusy })])),
      ] : null);
  }

  /** The dice are still telling the story of a hit the server has already counted. */
  const holdsDamage = () => (phase === 'rolling' || phase === 'verdict')
    && !!activeEvent?.retaliation?.length && Date.now() - heldSince < HOLD_MAX_MS;
  /** Dice in the air, or a counter-strike still to come: a bad moment to throw the next roll. */
  const busy = () => Date.now() - heldSince < HOLD_MAX_MS && (phase === 'rolling' || holdsDamage());

  /** Would this feed line give away a roll that is still in the air? */
  const spoils = (f) => phase === 'rolling' && Date.now() - heldSince < HOLD_MAX_MS && Number(f?.at) >= Number(activeEvent?.at);

  return { arenaStats: () => arena.stats(), observeRollEvent, renderFightStage, renderOutOfCombatRoll, holdsDamage, busy, spoils };
}
