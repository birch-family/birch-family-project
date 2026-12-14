// Talks to the other screens.
//  - party mode (served by crawl/server.mjs on the GM's Mac): Server-Sent Events + POST, so phones,
//    the TV and the table tablet on the same Wi-Fi all see the GM console. Through the web tunnel
//    (server.mjs --tunnel) screens ask for news instead (long polling: the request waits on the
//    server until there is some), because Cloudflare's quick tunnels don't pass Server-Sent Events.
//  - website mode (GitHub Pages, see cloud.js): through a relay that only carries sealed messages,
//    in a room that lasts an hour, joined by the QR code.
//  - sample mode (a local static server, as in the tests): a BroadcastChannel, so tabs of ONE
//    browser talk to each other, with the made-up sample adventure.
// Messages: { type: 'view' | 'fx' | 'refused' } from the GM, { type: 'hello' | 'intent' } from anyone.

import { MODE, TRANSPORT } from './mode.js';
import { log } from './log.js';
import { cloudConnect } from './cloud.js';

export { MODE };

const store = () => (MODE === 'demo' ? sessionStorage : localStorage);

/** A random id for this phone/tab, kept across reloads so a player gets their crawler back. */
export function deviceId() {
  const s = store();
  let id = s.getItem('crawl-device');
  if (!id) {
    id = `dev-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
    s.setItem('crawl-device', id);
  }
  return id;
}

/** The GM key from a "gm.html#key=…" link (only needed on a GM device other than the Mac). */
export function gmKey() {
  const m = location.hash.match(/key=([\w-]+)/);
  if (m) sessionStorage.setItem('crawl-gm-key', m[1]);
  return sessionStorage.getItem('crawl-gm-key') || '';
}

/**
 * Connect. onMessage(msg) gets every message from other screens; onStatus('online' | 'offline').
 * Returns { send(msg) → Promise, mode }.
 */
export function connect({ role, onMessage, onStatus = () => {} }) {
  // Log connection changes (not every retry), what this screen asks for, and anything refused.
  let status = '';
  let drops = 0;
  const setStatus = (next) => {
    if (next !== status) {
      if (next === 'offline') drops += 1;
      if (status || next !== 'online') log('net', { status: next, drops }, next === 'offline' ? 'warn' : 'info');
      status = next;
    }
    onStatus(next);
  };
  const me = role === 'gm' ? 'gm' : deviceId();
  const receive = (msg) => {
    if (msg?.type === 'refused' && msg.to === me) log('refused', { error: msg.error }, 'warn');
    onMessage(msg);
  };
  const noteSend = (msg) => {
    if (msg?.type === 'intent') log('intent', { action: msg.action?.type, by: msg.by });
  };
  if (MODE === 'cloud') return cloudConnect({ role, me, receive, setStatus, noteSend });
  if (MODE === 'party') {
    const key = gmKey();
    let es = null;
    const open = () => {
      es = new EventSource('/api/events');
      es.onopen = () => {
        setStatus('online');
        send({ type: 'hello', role, dev: me });
      };
      es.onerror = () => setStatus('offline');
      es.onmessage = (e) => {
        let msg;
        try { msg = JSON.parse(e.data); } catch { log('net-garbled', { size: e.data?.length }, 'warn'); return; }
        receive(msg);
      };
    };
    const send = (msg) => {
      noteSend(msg);
      return fetch('/api/send', { method: 'POST', headers: { 'content-type': 'application/json', 'x-crawl-key': key }, body: JSON.stringify(msg) })
        .then(async (r) => {
          if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
          return true;
        })
        .catch((err) => {
          log('send-failed', { type: msg?.type, action: msg?.action?.type, error: err.message }, 'warn');
          throw err;
        });
    };
    if (TRANSPORT === 'poll') {
      poll({ me, receive, setStatus, hello: () => send({ type: 'hello', role, dev: me }) });
      return { send, mode: MODE };
    }
    open();
    const closeEs = () => { if (es) { es.close(); es = null; } };
    window.addEventListener('pagehide', closeEs);
    window.addEventListener('beforeunload', closeEs);
    // Phones drop the connection when the screen locks; come back as soon as it's visible again.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && es && es.readyState === EventSource.CLOSED) open();
    });
    return { send, mode: MODE };
  }

  const ch = new BroadcastChannel('crawl-demo');
  ch.onmessage = (e) => receive(e.data);
  const send = (msg) => { noteSend(msg); ch.postMessage(msg); return Promise.resolve(true); };
  queueMicrotask(() => { setStatus('online'); send({ type: 'hello', role, dev: me }); });
  return { send, mode: MODE };
}

/**
 * Through the tunnel: ask for everything after the last message seen. The server answers at once
 * when there's news, or after about 25 s with nothing; ask again straight away. A phone that slept
 * gets the latest game state on its next ask (the server keeps only recent messages).
 */
function poll({ me, receive, setStatus, hello }) {
  let since = -1;
  let greeted = false;
  let wake = null;
  const nap = (ms) => new Promise((ok) => { wake = ok; setTimeout(ok, ms); });
  // back on screen after a lock: don't wait out a request that may have stalled while asleep
  let ctl = null;
  let kicked = false;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    kicked = true;
    ctl?.abort();
    wake?.();
  });
  (async () => {
    for (;;) {
      ctl = new AbortController();
      const stall = setTimeout(() => ctl.abort(), 40000);
      try {
        const r = await fetch(`/api/poll?since=${since}&c=${encodeURIComponent(me)}`, { cache: 'no-store', signal: ctl.signal });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const j = await r.json();
        kicked = false;
        setStatus('online');
        if (!greeted) { greeted = true; hello(); }
        since = j.seq;
        for (const m of j.msgs || []) receive(m);
      } catch {
        if (kicked) { kicked = false; continue; } // asked again on purpose, not offline
        setStatus('offline');
        greeted = false; // say hello again once back, as a new live connection would
        await nap(2000);
      } finally { clearTimeout(stall); }
    }
  })();
}

/** Party mode: push the game log to the private repo now. Resolves to { sent, failed, message }. */
export async function sendLogsNow() {
  if (MODE !== 'party') return { failed: true, message: MODE === 'cloud' ? 'On the website the log stays in this browser.' : 'Sample mode keeps no log on disk.' };
  try {
    const key = gmKey();
    const r = await fetch('/api/send-logs', { method: 'POST', headers: key ? { 'x-crawl-key': key } : undefined });
    return r.ok ? r.json() : { failed: true, message: `The server said no (${r.status}).` };
  } catch (e) { return { failed: true, message: `Couldn't reach the server: ${e.message}` }; }
}

/** Party-mode server info (join link for the QR code, whether private content was found). */
export async function serverInfo() {
  if (MODE !== 'party') return null;
  try {
    const key = gmKey();
    const r = await fetch('/api/info', { cache: 'no-store', headers: key ? { 'x-crawl-key': key } : undefined });
    return r.ok ? r.json() : null;
  } catch { return null; }
}
