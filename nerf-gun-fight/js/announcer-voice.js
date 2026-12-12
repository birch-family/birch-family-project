// Studio pre-recorded male announcer ('fenrir') clip player for Foam Blitz TV Mode.
// Replaces browser speechSynthesis with punchy Gemini TTS broadcast callouts.

export function clipIdForKickoff(mode) {
  if (mode === 'zones') return 'kickoff-zones';
  if (mode === 'waves') return 'kickoff-waves';
  return 'kickoff';
}

export function clipIdForKeyPlay(keyPlay) {
  if (!keyPlay || !keyPlay.badge) return '';
  const b = String(keyPlay.badge).toUpperCase();
  if (b === 'MATCH WINNER') return 'match-winner';
  if (b === 'BOSS DOWN') return 'boss-down';
  if (b === 'TRIPLE TAG') return 'triple-tag';
  if (b === 'DOUBLE TAG') return 'double-tag';
  if (b === 'DART BOMB') return 'dart-bomb';
  if (b === 'MEGA SNIPE') return 'mega-snipe';
  if (b === 'CLUTCH TAG') return 'clutch-tag';
  if (b.startsWith('ZONE ')) return 'zone-defender';
  if (b.includes('STREAK')) return 'streak';
  return '';
}

export function clipIdForZoneEvent(ev) {
  if (!ev || !ev.type) return '';
  if (ev.type === 'captured') {
    const team = ev.team === 'blue' ? 'blue' : ev.team === 'orange' ? 'orange' : '';
    const z = String(ev.zoneId || '').toLowerCase();
    if (team && (z === 'a' || z === 'b' || z === 'c')) return `zone-${team}-${z}`;
  }
  if (ev.type === 'fortified') return 'zone-fortified';
  if (ev.type === 'triple_cap') {
    return ev.team === 'blue' ? 'triple-cap-blue' : ev.team === 'orange' ? 'triple-cap-orange' : '';
  }
  return '';
}

export function clipIdForMatchEnd(result) {
  if (!result) return '';
  if (result.winningTeam === 'blue') return 'blue-wins';
  if (result.winningTeam === 'orange') return 'orange-wins';
  return '';
}

export class AnnouncerVoicePlayer {
  constructor(basePath = 'audio') {
    this.basePath = basePath.replace(/\/+$/, '');
    this.enabled = true;
    this.muted = false;
    this.current = null;
    this.currentPriority = 0;
    this.lastPlayedAt = 0;
    this.cache = new Map();
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    if (!this.enabled) this.stop();
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted) this.stop();
  }

  stop() {
    if (this.current) {
      try {
        this.current.pause();
        this.current.currentTime = 0;
      } catch { /* ignore */ }
      this.current = null;
      this.currentPriority = 0;
    }
  }

  /**
   * Play a recorded announcer clip by id.
   * Higher priority clips (e.g. Play of the Game, Triple Cap, Match Winner) can interrupt
   * routine zone/tag callouts; routine clips respect a brief cooldown so speech never piles up.
   */
  play(clipId, { priority = 1, cooldownMs = 2400 } = {}) {
    if (!clipId || !this.enabled || this.muted || typeof Audio === 'undefined') return false;

    const now = performance.now();
    const isPlaying = this.current && !this.current.paused && !this.current.ended;
    if (isPlaying && priority <= this.currentPriority) return false;
    if (!isPlaying && priority <= 1 && now - this.lastPlayedAt < cooldownMs) return false;

    if (isPlaying) this.stop();

    let audio = this.cache.get(clipId);
    if (!audio) {
      audio = new Audio(`${this.basePath}/${clipId}.wav`);
      audio.preload = 'auto';
      this.cache.set(clipId, audio);
    }

    try {
      audio.currentTime = 0;
      audio.volume = 0.92;
      this.current = audio;
      this.currentPriority = priority;
      this.lastPlayedAt = now;
      audio.onended = () => {
        if (this.current === audio) {
          this.current = null;
          this.currentPriority = 0;
        }
      };
      const p = audio.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
      return true;
    } catch {
      return false;
    }
  }
}
