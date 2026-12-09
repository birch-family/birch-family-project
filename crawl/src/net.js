// Talks to the other screens.
//  - party mode (served by crawl/server.mjs on the GM's Mac): Server-Sent Events + POST, so phones,
//    the TV and the table tablet on the same Wi-Fi all see the GM console.
//  - sample mode (a local static server, as in the tests): a BroadcastChannel, so tabs of ONE
//    browser talk to each other, with the made-up sample adventure. On GitHub Pages the app doesn't
//    run at all (see mode.js).
// Messages: { type: 'view' | 'fx' | 'refused' } from the GM, { type: 'hello' | 'intent' } from anyone.

import { MODE } from './mode.js';

export { MODE };

const store = () => (MODE === 'party' ? localStorage : sessionStorage);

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
function gmKey() {
  const m = location.hash.match(/key=([\w-]+)/);
  if (m) sessionStorage.setItem('crawl-gm-key', m[1]);
  return sessionStorage.getItem('crawl-gm-key') || '';
}

/**
 * Connect. onMessage(msg) gets every message from other screens; onStatus('online' | 'offline').
 * Returns { send(msg) → Promise, mode }.
 */
export function connect({ role, onMessage, onStatus = () => {} }) {
  if (MODE === 'party') {
    const key = gmKey();
    let es = null;
    const open = () => {
      es = new EventSource('/api/events');
      es.onopen = () => {
        onStatus('online');
        send({ type: 'hello', role });
      };
      es.onerror = () => onStatus('offline');
      es.onmessage = (e) => {
        try { onMessage(JSON.parse(e.data)); } catch { /* ignore a garbled line */ }
      };
    };
    const send = (msg) =>
      fetch('/api/send', { method: 'POST', headers: { 'content-type': 'application/json', 'x-crawl-key': key }, body: JSON.stringify(msg) })
        .then(async (r) => {
          if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
          return true;
        });
    open();
    // Phones drop the connection when the screen locks; come back as soon as it's visible again.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && es && es.readyState === EventSource.CLOSED) open();
    });
    return { send, mode: MODE };
  }

  const ch = new BroadcastChannel('crawl-demo');
  ch.onmessage = (e) => onMessage(e.data);
  const send = (msg) => { ch.postMessage(msg); return Promise.resolve(true); };
  queueMicrotask(() => { onStatus('online'); send({ type: 'hello', role }); });
  return { send, mode: MODE };
}

/** Party-mode server info (join link for the QR code, whether private content was found). */
export async function serverInfo() {
  if (MODE !== 'party') return null;
  try {
    const r = await fetch('/api/info', { cache: 'no-store' });
    return r.ok ? r.json() : null;
  } catch { return null; }
}
