// Lightweight ring-buffer diagnostics logger for Foam Blitz TV & Phone networking.
// Captures Firebase REST calls, SSE stream state, WebRTC handshakes, and lobby transitions
// so real-device playtest issues can be diagnosed in seconds.

export class NetDebugLog {
  constructor(role = 'app', maxEntries = 140) {
    this.role = role;
    this.maxEntries = maxEntries;
    this.entries = [];
    this.listeners = new Set();
    this.startedAt = Date.now();
  }

  add(level, tag, detail = '') {
    const entry = {
      t: Date.now(),
      relMs: Date.now() - this.startedAt,
      role: this.role,
      level, // 'info' | 'warn' | 'err'
      tag,
      detail: typeof detail === 'string' ? detail : JSON.stringify(detail),
    };
    this.entries.push(entry);
    if (this.entries.length > this.maxEntries) {
      this.entries.shift();
    }
    for (const fn of this.listeners) {
      try { fn(entry, this.entries); } catch { /* ignore */ }
    }
    return entry;
  }

  info(tag, detail = '') { return this.add('info', tag, detail); }
  warn(tag, detail = '') { return this.add('warn', tag, detail); }
  err(tag, detail = '') { return this.add('err', tag, detail); }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  formatText(meta = {}) {
    const header = [
      `=== Foam Blitz Debug Log (${this.role}) ===`,
      `Time: ${new Date().toISOString()}`,
      ...Object.entries(meta).map(([k, v]) => `${k}: ${v}`),
      '-------------------------------------------',
    ];
    const lines = this.entries.map((e) => {
      const sec = (e.relMs / 1000).toFixed(2).padStart(7, ' ');
      return `[+${sec}s] [${e.level.toUpperCase()}] ${e.tag}${e.detail ? ` — ${e.detail}` : ''}`;
    });
    return [...header, ...lines].join('\n');
  }
}
